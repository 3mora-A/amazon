import { analyzeChart, answerQuestion, scanWatchlist } from "./analyst.js";
import { computeIndicators } from "./indicators.js";

const STARTING_CASH = 100_000;
const STORE_KEY = "paper-trading-ai-v1";
const WATCH_KEY = "paper-trading-ai-watchlist-v1";
const DEFAULT_WATCHLIST = ["AAPL", "MSFT", "NVDA", "AMZN", "TSLA", "BTC-USD", "ETH-USD"];

const state = {
  watchlist: loadWatchlist(),
  selected: loadWatchlist()[0] || "AAPL",
  range: "6mo",
  quotes: [],
  charts: {},
  analyses: {},
  chat: [],
  portfolio: loadPortfolio(),
};

const els = {
  watchlist: document.getElementById("watchlist"),
  searchForm: document.getElementById("search-form"),
  searchInput: document.getElementById("search-input"),
  searchResults: document.getElementById("search-results"),
  symbolTitle: document.getElementById("symbol-title"),
  symbolMeta: document.getElementById("symbol-meta"),
  symbolPrice: document.getElementById("symbol-price"),
  symbolChange: document.getElementById("symbol-change"),
  rangeRow: document.getElementById("range-row"),
  canvas: document.getElementById("price-chart"),
  indicatorStrip: document.getElementById("indicator-strip"),
  signalPill: document.getElementById("signal-pill"),
  signalScore: document.getElementById("signal-score"),
  analysisHeadline: document.getElementById("analysis-headline"),
  analysisReasons: document.getElementById("analysis-reasons"),
  qtyInput: document.getElementById("qty-input"),
  buyBtn: document.getElementById("buy-btn"),
  sellBtn: document.getElementById("sell-btn"),
  ticketSymbol: document.getElementById("ticket-symbol"),
  ticketMsg: document.getElementById("ticket-msg"),
  chatLog: document.getElementById("chat-log"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
  positionsView: document.getElementById("positions-view"),
  historyView: document.getElementById("history-view"),
  scanBtn: document.getElementById("scan-btn"),
  resetBtn: document.getElementById("reset-btn"),
  statEquity: document.getElementById("stat-equity"),
  statCash: document.getElementById("stat-cash"),
  statPnl: document.getElementById("stat-pnl"),
};

function loadPortfolio() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return freshPortfolio();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.cash !== "number") return freshPortfolio();
    return parsed;
  } catch {
    return freshPortfolio();
  }
}

function freshPortfolio() {
  return {
    startingCash: STARTING_CASH,
    cash: STARTING_CASH,
    positions: [],
    history: [],
  };
}

function savePortfolio() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state.portfolio));
}

function loadWatchlist() {
  try {
    const raw = localStorage.getItem(WATCH_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.length && parsed.every((item) => typeof item === "string")) {
      return parsed;
    }
  } catch {
    /* use defaults */
  }
  return [...DEFAULT_WATCHLIST];
}

function saveWatchlist() {
  localStorage.setItem(WATCH_KEY, JSON.stringify(state.watchlist));
}

function money(value, currency = "USD") {
  if (value == null || Number.isNaN(value)) return "—";
  const amount = Math.abs(value) < 0.005 ? 0 : value;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function signedMoney(value, currency = "USD") {
  if (value == null || Number.isNaN(value)) return "—";
  const amount = Math.abs(value) < 0.005 ? 0 : value;
  const formatted = money(Math.abs(amount), currency);
  if (amount > 0) return `+${formatted}`;
  if (amount < 0) return `-${formatted}`;
  return formatted;
}

function pct(value) {
  if (value == null || Number.isNaN(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function clsChange(value) {
  if (value > 0) return "up";
  if (value < 0) return "down";
  return "";
}

function intervalFor(range) {
  if (range === "1d") return "5m";
  if (range === "5d") return "15m";
  return "1d";
}

async function api(path) {
  const response = await fetch(path);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function quoteMap() {
  return Object.fromEntries(state.quotes.map((quote) => [quote.symbol, quote]));
}

function markPrice(symbol) {
  const quote = quoteMap()[symbol];
  if (quote?.price != null) return quote.price;
  const chart = state.charts[symbol];
  return chart?.price ?? chart?.candles?.at(-1)?.c ?? null;
}

function portfolioSnapshot() {
  const positions = state.portfolio.positions.map((pos) => {
    const price = markPrice(pos.symbol) ?? pos.avg;
    const market = price * pos.qty;
    const pnl = (price - pos.avg) * pos.qty;
    return { ...pos, price, market, pnl };
  });
  const marketValue = positions.reduce((sum, pos) => sum + pos.market, 0);
  return {
    ...state.portfolio,
    positions,
    equity: state.portfolio.cash + marketValue,
  };
}

function renderHeader() {
  const snap = portfolioSnapshot();
  const pnl = snap.equity - snap.startingCash;
  els.statEquity.textContent = money(snap.equity);
  els.statCash.textContent = money(snap.cash);
  const safePnl = Math.abs(pnl) < 0.005 ? 0 : pnl;
  els.statPnl.textContent = `${signedMoney(safePnl)} (${pct((safePnl / snap.startingCash) * 100)})`;
  els.statPnl.className = clsChange(safePnl);
}

function renderWatchlist() {
  const quotes = quoteMap();
  els.watchlist.innerHTML = state.watchlist
    .map((symbol) => {
      const quote = quotes[symbol] || {};
      const analysis = state.analyses[symbol];
      const change = quote.changePercent;
      return `<li>
        <button type="button" data-symbol="${symbol}" class="${symbol === state.selected ? "active" : ""}">
          <span class="watch-name">${symbol}</span>
          <span class="watch-price">${quote.price != null ? money(quote.price, quote.currency) : "…"}</span>
          <span class="watch-meta">${analysis ? analysis.signal : quote.name || "Loading"}</span>
          <span class="watch-change ${clsChange(change)}">${pct(change)}</span>
        </button>
      </li>`;
    })
    .join("");
}

function renderChart(chart) {
  const canvas = els.canvas;
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || 900;
  const height = canvas.clientHeight || 380;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const candles = chart?.candles || [];
  if (candles.length < 2) {
    ctx.fillStyle = "#8ea0b5";
    ctx.fillText("No chart data", 16, 24);
    return;
  }

  const pad = { l: 12, r: 64, t: 16, b: 28 };
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  const highs = candles.map((c) => c.h);
  const lows = candles.map((c) => c.l);
  const overlay = computeIndicators(candles);
  const sma20 = overlay.sma20;
  const sma50 = overlay.sma50;
  const extras = [...sma20, ...sma50].filter((value) => value != null);
  const max = Math.max(...highs, ...extras);
  const min = Math.min(...lows, ...extras);
  const span = max - min || 1;
  const x = (i) => pad.l + (i + 0.5) * (plotW / candles.length);
  const y = (price) => pad.t + ((max - price) / span) * plotH;
  const candleW = Math.max(2, (plotW / candles.length) * 0.62);

  ctx.strokeStyle = "#243244";
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i += 1) {
    const gy = pad.t + (plotH / 3) * i;
    ctx.beginPath();
    ctx.moveTo(pad.l, gy);
    ctx.lineTo(width - pad.r, gy);
    ctx.stroke();
    const price = max - (span / 3) * i;
    ctx.fillStyle = "#8ea0b5";
    ctx.font = "11px sans-serif";
    ctx.fillText(price.toFixed(price >= 100 ? 2 : 4), width - pad.r + 6, gy + 4);
  }

  candles.forEach((candle, i) => {
    const up = candle.c >= candle.o;
    ctx.strokeStyle = up ? "#3dd68c" : "#ff6b7a";
    ctx.fillStyle = up ? "#3dd68c" : "#ff6b7a";
    ctx.beginPath();
    ctx.moveTo(x(i), y(candle.h));
    ctx.lineTo(x(i), y(candle.l));
    ctx.stroke();
    const top = y(Math.max(candle.o, candle.c));
    const body = Math.max(1, Math.abs(y(candle.o) - y(candle.c)));
    ctx.fillRect(x(i) - candleW / 2, top, candleW, body);
  });

  function drawLine(series, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let started = false;
    series.forEach((value, i) => {
      if (value == null) return;
      if (!started) {
        ctx.moveTo(x(i), y(value));
        started = true;
      } else {
        ctx.lineTo(x(i), y(value));
      }
    });
    ctx.stroke();
  }

  drawLine(sma20, "#6cb6ff");
  drawLine(sma50, "#f0c14b");

  ctx.fillStyle = "#8ea0b5";
  ctx.font = "11px sans-serif";
  const labelIdx = [0, Math.floor((candles.length - 1) / 2), candles.length - 1];
  const intraday = candles.length > 2 && candles[1].t - candles[0].t < 20 * 60 * 60 * 1000;
  labelIdx.forEach((i) => {
    const stamp = new Date(candles[i].t);
    const label = intraday
      ? stamp.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
      : stamp.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    ctx.fillText(label, Math.max(pad.l, x(i) - 18), height - 8);
  });
}

function renderSelected() {
  const chart = state.charts[state.selected];
  const analysis = state.analyses[state.selected];
  els.ticketSymbol.textContent = state.selected;
  if (!chart) {
    els.symbolTitle.textContent = state.selected;
    els.symbolMeta.textContent = "Loading market data…";
    return;
  }

  els.symbolTitle.textContent = `${chart.symbol} · ${chart.name}`;
  els.symbolMeta.textContent = `${chart.exchange || chart.instrumentType || "Market"} · ${chart.currency}`;
  els.symbolPrice.textContent = money(chart.price, chart.currency);
  const live = quoteMap()[state.selected];
  const change = live?.change ?? chart.change;
  const changePercent = live?.changePercent ?? chart.changePercent;
  els.symbolChange.textContent = `${signedMoney(change, chart.currency)} (${pct(changePercent)})`;
  els.symbolChange.className = clsChange(changePercent);

  const m = analysis?.metrics || {};
  els.indicatorStrip.innerHTML = [
    ["RSI 14", m.rsi != null ? m.rsi.toFixed(1) : "—"],
    ["SMA 20", m.sma20 != null ? money(m.sma20, chart.currency) : "—"],
    ["SMA 50", m.sma50 != null ? money(m.sma50, chart.currency) : "—"],
    ["ATR %", m.atrPct != null ? `${m.atrPct.toFixed(2)}%` : "—"],
  ]
    .map(([label, value]) => `<div><span>${label}</span><b>${value}</b></div>`)
    .join("");

  if (analysis) {
    els.signalPill.textContent = analysis.signal;
    els.signalPill.className = `signal-pill ${analysis.tone}`;
    els.signalScore.textContent = `Score ${analysis.score} · confidence ${analysis.confidence}%`;
    els.analysisHeadline.textContent = analysis.headline;
    const liveChange = quoteMap()[state.selected]?.changePercent ?? chart.changePercent;
    const reasons = analysis.reasons.map((item) =>
      item.startsWith("Last session change") && liveChange != null
        ? `Last session change is ${pct(liveChange)}.`
        : item,
    );
    els.analysisReasons.innerHTML = [...reasons, ...analysis.risks]
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join("");
  }

  renderChart(chart);
}

function renderBlotter() {
  const snap = portfolioSnapshot();
  if (!snap.positions.length) {
    els.positionsView.innerHTML = `<p class="empty">No open paper positions. Buy a symbol to start.</p>`;
  } else {
    els.positionsView.innerHTML = `<table>
      <thead><tr><th>Symbol</th><th>Qty</th><th>Avg</th><th>Last</th><th>Market</th><th>P&amp;L</th></tr></thead>
      <tbody>
        ${snap.positions
          .map(
            (pos) => `<tr>
              <td>${escapeHtml(pos.symbol)}</td>
              <td>${pos.qty}</td>
              <td>${money(pos.avg)}</td>
              <td>${money(pos.price)}</td>
              <td>${money(pos.market)}</td>
              <td class="${clsChange(pos.pnl)}">${money(pos.pnl)}</td>
            </tr>`,
          )
          .join("")}
      </tbody>
    </table>`;
  }

  if (!state.portfolio.history.length) {
    els.historyView.innerHTML = `<p class="empty">No paper trades yet.</p>`;
  } else {
    els.historyView.innerHTML = `<table>
      <thead><tr><th>Time</th><th>Side</th><th>Symbol</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead>
      <tbody>
        ${state.portfolio.history
          .slice()
          .reverse()
          .map(
            (trade) => `<tr>
              <td>${new Date(trade.t).toLocaleString()}</td>
              <td class="${trade.side === "buy" ? "up" : "down"}">${trade.side}</td>
              <td>${escapeHtml(trade.symbol)}</td>
              <td>${trade.qty}</td>
              <td>${money(trade.price)}</td>
              <td>${money(trade.total)}</td>
            </tr>`,
          )
          .join("")}
      </tbody>
    </table>`;
  }
}

function renderChat() {
  els.chatLog.innerHTML = state.chat
    .map((item) => `<div class="bubble ${item.role}">${escapeHtml(item.text)}</div>`)
    .join("");
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

function renderAll() {
  renderHeader();
  renderWatchlist();
  renderSelected();
  renderBlotter();
  renderChat();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function pushChat(role, text) {
  state.chat.push({ role, text });
  if (state.chat.length > 40) state.chat.shift();
  renderChat();
}

async function loadQuotes() {
  const data = await api(`/api/quotes?symbols=${encodeURIComponent(state.watchlist.join(","))}`);
  state.quotes = data.quotes;
}

async function loadChart(symbol, range = state.range) {
  const interval = intervalFor(range);
  const chart = await api(`/api/chart?symbol=${encodeURIComponent(symbol)}&range=${range}&interval=${interval}`);
  state.charts[symbol] = chart;
  const daily =
    range === "6mo" && interval === "1d"
      ? chart
      : await api(`/api/chart?symbol=${encodeURIComponent(symbol)}&range=6mo&interval=1d`);
  state.analyses[symbol] = analyzeChart(daily);
  return chart;
}

async function refreshWatchlistAnalyses() {
  await Promise.all(
    state.watchlist.map(async (symbol) => {
      try {
        const chart = await api(`/api/chart?symbol=${encodeURIComponent(symbol)}&range=6mo&interval=1d`);
        state.analyses[symbol] = analyzeChart(chart);
        if (symbol === state.selected) await loadChart(symbol, state.range);
      } catch (error) {
        state.analyses[symbol] = {
          symbol,
          signal: "Hold",
          tone: "hold",
          score: 0,
          confidence: 0,
          headline: error.message,
          reasons: [error.message],
          risks: [],
          metrics: {},
        };
      }
    }),
  );
}

async function selectSymbol(symbol) {
  const previous = state.selected;
  state.selected = symbol;
  renderAll();
  try {
    await loadChart(symbol, state.range);
    renderAll();
    return true;
  } catch (error) {
    state.selected = previous;
    els.ticketMsg.textContent = error.message;
    renderAll();
    return false;
  }
}

function placeOrder(side) {
  const qty = Number(els.qtyInput.value);
  const price = markPrice(state.selected);
  els.ticketMsg.textContent = "";
  if (!Number.isFinite(qty) || qty <= 0) {
    els.ticketMsg.textContent = "Enter a quantity greater than zero.";
    return;
  }
  if (price == null) {
    els.ticketMsg.textContent = "No live price yet.";
    return;
  }

  const total = qty * price;
  const positions = state.portfolio.positions;
  const existing = positions.find((pos) => pos.symbol === state.selected);

  if (side === "buy") {
    if (total > state.portfolio.cash + 1e-8) {
      els.ticketMsg.textContent = "Not enough paper cash for that order.";
      return;
    }
    state.portfolio.cash -= total;
    if (existing) {
      const newQty = existing.qty + qty;
      existing.avg = (existing.avg * existing.qty + total) / newQty;
      existing.qty = newQty;
    } else {
      positions.push({ symbol: state.selected, qty, avg: price });
    }
  } else {
    if (!existing || existing.qty + 1e-10 < qty) {
      els.ticketMsg.textContent = "You do not hold enough paper shares to sell.";
      return;
    }
    state.portfolio.cash += total;
    existing.qty -= qty;
    if (existing.qty <= 1e-10) {
      state.portfolio.positions = positions.filter((pos) => pos.symbol !== state.selected);
    }
  }

  state.portfolio.history.push({
    t: Date.now(),
    side,
    symbol: state.selected,
    qty,
    price,
    total,
  });
  savePortfolio();
  els.ticketMsg.textContent = `${side === "buy" ? "Bought" : "Sold"} ${qty} ${state.selected} at ${money(price)}.`;
  renderAll();
}

async function addSymbol(symbol) {
  const next = symbol.trim().toUpperCase();
  if (!next) return;
  els.searchResults.hidden = true;
  els.searchInput.value = "";
  const already = state.watchlist.includes(next);
  if (!already) state.watchlist.push(next);
  const ok = await selectSymbol(next);
  if (!ok) {
    if (!already) state.watchlist = state.watchlist.filter((item) => item !== next);
    saveWatchlist();
    els.ticketMsg.textContent = `Could not add ${next}. Try a listed ticker such as AAPL or BTC-USD.`;
    renderAll();
    return;
  }
  saveWatchlist();
  loadQuotes().then(renderAll).catch(() => {});
  refreshWatchlistAnalyses().then(renderAll).catch(() => {});
}

els.watchlist.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-symbol]");
  if (button) selectSymbol(button.dataset.symbol);
});

els.rangeRow.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-range]");
  if (!button) return;
  state.range = button.dataset.range;
  [...els.rangeRow.querySelectorAll("button")].forEach((item) => item.classList.toggle("active", item === button));
  await selectSymbol(state.selected);
});

els.searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = els.searchInput.value.trim();
  if (!query) return;
  try {
    const data = await api(`/api/search?q=${encodeURIComponent(query)}`);
    if (!data.results.length) {
      els.searchResults.hidden = false;
      els.searchResults.innerHTML = `<li><button type="button" disabled>No matching symbols</button></li>`;
      return;
    }
    els.searchResults.hidden = false;
    els.searchResults.innerHTML = data.results
      .map(
        (item) => `<li><button type="button" data-add="${escapeHtml(item.symbol)}">${escapeHtml(item.symbol)} · ${escapeHtml(item.name)}</button></li>`,
      )
      .join("");
  } catch {
    els.searchResults.hidden = false;
    els.searchResults.innerHTML = `<li><button type="button" disabled>Search is unavailable right now</button></li>`;
  }
});

els.searchResults.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-add]");
  if (button) addSymbol(button.dataset.add);
});

els.buyBtn.addEventListener("click", () => placeOrder("buy"));
els.sellBtn.addEventListener("click", () => placeOrder("sell"));

els.chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = els.chatInput.value.trim();
  if (!text) return;
  pushChat("user", text);
  els.chatInput.value = "";
  const reply = answerQuestion(text, {
    analyses: Object.values(state.analyses),
    selected: state.analyses[state.selected],
    portfolio: portfolioSnapshot(),
    quotes: state.quotes,
  });
  pushChat("ai", reply);
});

els.scanBtn.addEventListener("click", () => {
  const ranked = scanWatchlist(Object.values(state.analyses).filter((item) => item.score != null));
  if (!ranked.length) {
    pushChat("ai", "The watchlist scan is still loading.");
    return;
  }
  const lines = ranked.map((item) => `${item.symbol}: ${item.signal} (${item.score})`).join(" · ");
  pushChat("ai", `Watchlist scan — ${lines}. Paper trading only, not financial advice.`);
});

els.resetBtn.addEventListener("click", () => {
  if (!window.confirm("Reset the paper account to $100,000 and clear trades?")) return;
  state.portfolio = freshPortfolio();
  savePortfolio();
  els.ticketMsg.textContent = "Paper account reset to $100,000.";
  renderAll();
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item === tab));
    const showPositions = tab.dataset.tab === "positions";
    els.positionsView.hidden = !showPositions;
    els.historyView.hidden = showPositions;
  });
});

window.addEventListener("resize", () => {
  const chart = state.charts[state.selected];
  if (chart) renderChart(chart);
});

async function boot() {
  pushChat("ai", "I can analyze a symbol, scan the watchlist, or review your paper portfolio. Virtual cash only.");
  renderAll();
  try {
    await loadQuotes();
    await refreshWatchlistAnalyses();
    await loadChart(state.selected, state.range);
    renderAll();
  } catch (error) {
    els.symbolMeta.textContent = error.message;
    pushChat("ai", `Market data error: ${error.message}`);
  }
  setInterval(async () => {
    try {
      await loadQuotes();
      renderHeader();
      renderWatchlist();
      renderBlotter();
    } catch {
      /* keep last quotes */
    }
  }, 60_000);
}

boot();
