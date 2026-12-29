import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT) || 4173;
const YAHOO_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const SYMBOL_RE = /^[A-Za-z0-9.\-^=]{1,20}$/;
const RANGES = new Set(["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y"]);
const INTERVALS = new Set(["5m", "15m", "60m", "1h", "1d", "1wk"]);

const cache = new Map();
const CACHE_MS = 45_000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function send(res, status, body, headers = {}) {
  const payload = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": typeof body === "object" && !Buffer.isBuffer(body) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(payload);
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function cached(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_MS) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function store(key, value) {
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 300) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
}

async function yahoo(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": YAHOO_UA,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Yahoo ${response.status}: ${text.slice(0, 180)}`);
  }
  return response.json();
}

function normalizeChart(symbol, payload) {
  const result = payload?.chart?.result?.[0];
  if (!result) {
    const reason = payload?.chart?.error?.description || "No chart data";
    throw new Error(reason);
  }
  const quote = result.indicators?.quote?.[0] || {};
  const timestamps = result.timestamp || [];
  const candles = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const open = quote.open?.[i];
    const high = quote.high?.[i];
    const low = quote.low?.[i];
    const close = quote.close?.[i];
    const volume = quote.volume?.[i];
    if ([open, high, low, close].some((value) => value == null || Number.isNaN(value))) continue;
    candles.push({
      t: timestamps[i] * 1000,
      o: open,
      h: high,
      l: low,
      c: close,
      v: volume || 0,
    });
  }
  const meta = result.meta || {};
  const last = candles.at(-1);
  const price = meta.regularMarketPrice ?? last?.c ?? null;
  const changePercent = meta.regularMarketChangePercent ?? meta.fulldayChangePercent ?? null;
  const previousClose =
    price != null && changePercent != null ? price / (1 + changePercent / 100) : meta.previousClose ?? null;
  const change = price != null && previousClose != null ? price - previousClose : meta.fulldayChange ?? null;

  return {
    symbol: meta.symbol || symbol,
    name: meta.shortName || meta.longName || meta.symbol || symbol,
    currency: meta.currency || "USD",
    exchange: meta.fullExchangeName || meta.exchangeName || "",
    instrumentType: meta.instrumentType || "",
    timezone: meta.exchangeTimezoneName || "",
    price,
    previousClose,
    change,
    changePercent,
    marketTime: meta.regularMarketTime ? meta.regularMarketTime * 1000 : last?.t ?? null,
    candles,
  };
}

async function getChart(symbol, range, interval) {
  const key = `chart:${symbol}:${range}:${interval}`;
  const hit = cached(key);
  if (hit) return hit;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}&includePrePost=false`;
  const payload = await yahoo(url);
  const chart = normalizeChart(symbol, payload);
  store(key, chart);
  return chart;
}

async function getQuotes(symbols) {
  const quotes = await Promise.all(
    symbols.map(async (symbol) => {
      try {
        const chart = await getChart(symbol, "5d", "1d");
        return {
          symbol: chart.symbol,
          name: chart.name,
          price: chart.price,
          change: chart.change,
          changePercent: chart.changePercent,
          currency: chart.currency,
          marketTime: chart.marketTime,
        };
      } catch (error) {
        return { symbol, error: error.message };
      }
    }),
  );
  return quotes;
}

async function searchSymbols(query) {
  const key = `search:${query.toLowerCase()}`;
  const hit = cached(key);
  if (hit) return hit;
  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=8&newsCount=0`;
  const payload = await yahoo(url);
  const quotes = (payload.quotes || [])
    .filter((item) => item.symbol && ["EQUITY", "ETF", "CRYPTOCURRENCY", "INDEX"].includes(item.quoteType))
    .slice(0, 8)
    .map((item) => ({
      symbol: item.symbol,
      name: item.shortname || item.longname || item.symbol,
      type: item.quoteType,
      exchange: item.exchDisp || item.exchange || "",
    }));
  store(key, quotes);
  return quotes;
}

function safePublicPath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const relative = decoded === "/" ? "/index.html" : decoded;
  const resolved = path.normalize(path.join(PUBLIC_DIR, relative));
  if (!resolved.startsWith(PUBLIC_DIR)) return null;
  return resolved;
}

async function handleApi(req, res, url) {
  try {
    if (url.pathname === "/api/health") {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (url.pathname === "/api/chart") {
      const symbol = (url.searchParams.get("symbol") || "").trim().toUpperCase();
      const range = url.searchParams.get("range") || "6mo";
      const interval = url.searchParams.get("interval") || (range === "1d" ? "5m" : range === "5d" ? "15m" : "1d");
      if (!SYMBOL_RE.test(symbol)) {
        sendJson(res, 400, { error: "Invalid symbol" });
        return;
      }
      if (!RANGES.has(range) || !INTERVALS.has(interval)) {
        sendJson(res, 400, { error: "Invalid range or interval" });
        return;
      }
      const chart = await getChart(symbol, range, interval);
      sendJson(res, 200, chart);
      return;
    }

    if (url.pathname === "/api/quotes") {
      const raw = url.searchParams.get("symbols") || "";
      const symbols = [...new Set(raw.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean))];
      if (!symbols.length || symbols.length > 20 || symbols.some((symbol) => !SYMBOL_RE.test(symbol))) {
        sendJson(res, 400, { error: "Provide 1 to 20 valid symbols" });
        return;
      }
      sendJson(res, 200, { quotes: await getQuotes(symbols) });
      return;
    }

    if (url.pathname === "/api/search") {
      const query = (url.searchParams.get("q") || "").trim();
      if (query.length < 1 || query.length > 40) {
        sendJson(res, 400, { error: "Search query must be 1 to 40 characters" });
        return;
      }
      sendJson(res, 200, { results: await searchSymbols(query) });
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    const message = error.message || "Market data request failed";
    const missing = /no data found|not found|no chart data|delisted/i.test(message);
    sendJson(res, missing ? 404 : 502, {
      error: missing ? "No market data for that symbol" : "Market data request failed",
    });
  }
}

function serveStatic(req, res, url) {
  const filePath = safePublicPath(url.pathname);
  if (!filePath) {
    send(res, 403, "Forbidden");
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      send(res, 404, "Not found");
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname.startsWith("/api/")) {
    await handleApi(req, res, url);
    return;
  }
  serveStatic(req, res, url);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Paper Trading AI running at http://localhost:${PORT}`);
});
