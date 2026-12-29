import { computeIndicators, lastDefined } from "./indicators.js";

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function pct(value) {
  if (value == null || Number.isNaN(value)) return "n/a";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function money(value, currency = "USD") {
  if (value == null || Number.isNaN(value)) return "n/a";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function signalFromScore(score) {
  if (score >= 45) return "Strong buy";
  if (score >= 18) return "Buy";
  if (score <= -45) return "Strong sell";
  if (score <= -18) return "Sell";
  return "Hold";
}

function toneFromSignal(signal) {
  if (signal.includes("buy")) return "buy";
  if (signal.includes("sell")) return "sell";
  return "hold";
}

export function analyzeChart(chart) {
  const candles = chart.candles || [];
  if (candles.length < 30) {
    return {
      symbol: chart.symbol,
      signal: "Hold",
      tone: "hold",
      score: 0,
      confidence: 20,
      headline: "Not enough price history to score this symbol yet.",
      reasons: ["Need at least 30 candles before the indicators stabilize."],
      risks: ["Thin history makes any signal unreliable."],
      metrics: {},
    };
  }

  const ind = computeIndicators(candles);
  const close = candles.at(-1).c;
  const sma20 = lastDefined(ind.sma20).value;
  const sma50 = lastDefined(ind.sma50).value;
  const rsi = lastDefined(ind.rsi14).value;
  const macdLine = lastDefined(ind.macd.line).value;
  const macdSignal = lastDefined(ind.macd.signal).value;
  const macdHist = lastDefined(ind.macd.hist).value;
  const definedHist = ind.macd.hist.filter((value) => value != null);
  const prevHist = definedHist.length > 1 ? definedHist.at(-2) : null;
  const atr = lastDefined(ind.atr14).value;
  const upper = lastDefined(ind.bands.upper).value;
  const lower = lastDefined(ind.bands.lower).value;
  const vol = candles.at(-1).v;
  const volAvg = lastDefined(ind.volSma20).value;
  const lookback = Math.min(20, candles.length - 1);
  const momentum = ((close - candles.at(-1 - lookback).c) / candles.at(-1 - lookback).c) * 100;
  const atrPct = atr && close ? (atr / close) * 100 : null;

  let score = 0;
  const reasons = [];
  const risks = [];

  if (sma20 != null && sma50 != null) {
    if (close > sma20 && sma20 > sma50) {
      score += 22;
      reasons.push(`Price is above the 20-day average, and the 20-day average is above the 50-day average. That is a constructive uptrend.`);
    } else if (close < sma20 && sma20 < sma50) {
      score -= 22;
      reasons.push(`Price is below the 20-day average, and the 20-day average is below the 50-day average. That is a weak downtrend.`);
    } else if (close > sma50) {
      score += 8;
      reasons.push(`Price is holding above the 50-day average, but the shorter trend is mixed.`);
    } else {
      score -= 8;
      reasons.push(`Price is below the 50-day average, so the intermediate trend is still heavy.`);
    }
  }

  if (rsi != null) {
    if (rsi < 30) {
      score += 16;
      reasons.push(`RSI is ${rsi.toFixed(1)}, which is oversold. A bounce is possible if selling pressure fades.`);
    } else if (rsi > 70) {
      score -= 16;
      reasons.push(`RSI is ${rsi.toFixed(1)}, which is overbought. Chasing strength here has a higher pullback risk.`);
    } else if (rsi >= 55) {
      score += 8;
      reasons.push(`RSI is ${rsi.toFixed(1)}. Momentum is positive without being stretched.`);
    } else if (rsi <= 45) {
      score -= 8;
      reasons.push(`RSI is ${rsi.toFixed(1)}. Momentum is soft.`);
    } else {
      reasons.push(`RSI is ${rsi.toFixed(1)}, near the middle of its range.`);
    }
  }

  if (macdLine != null && macdSignal != null && macdHist != null) {
    if (macdHist > 0 && macdLine > macdSignal) {
      score += 14;
      reasons.push(`MACD is above its signal line, so upside momentum is in control.`);
    } else if (macdHist < 0 && macdLine < macdSignal) {
      score -= 14;
      reasons.push(`MACD is below its signal line, so downside momentum is in control.`);
    }
    if (prevHist != null && macdHist > 0 && prevHist <= 0) {
      score += 8;
      reasons.push(`MACD just crossed up through the signal line.`);
    } else if (prevHist != null && macdHist < 0 && prevHist >= 0) {
      score -= 8;
      reasons.push(`MACD just crossed down through the signal line.`);
    }
  }

  if (momentum > 6) {
    score += 10;
    reasons.push(`The last ${lookback} sessions are up ${pct(momentum)}.`);
  } else if (momentum < -6) {
    score -= 10;
    reasons.push(`The last ${lookback} sessions are down ${pct(momentum)}.`);
  }

  if (upper != null && lower != null) {
    if (close > upper) {
      score -= 6;
      risks.push(`Price is riding above the upper Bollinger Band, which often cools off.`);
    } else if (close < lower) {
      score += 6;
      reasons.push(`Price is below the lower Bollinger Band, a stretched downside reading.`);
    }
  }

  if (volAvg && vol > volAvg * 1.6) {
    reasons.push(`Volume is ${(vol / volAvg).toFixed(1)}x its 20-day average, so the latest move has participation.`);
    score += score >= 0 ? 4 : -4;
  }

  if (atrPct != null && atrPct > 4) {
    risks.push(`Average true range is ${atrPct.toFixed(1)}% of price. Position size should stay small.`);
  } else if (atrPct != null) {
    risks.push(`Average true range is ${atrPct.toFixed(1)}% of price.`);
  }

  if (chart.changePercent != null) {
    reasons.push(`Last session change is ${pct(chart.changePercent)}.`);
  }

  score = clamp(Math.round(score), -100, 100);
  const signal = signalFromScore(score);
  const confidence = clamp(38 + Math.abs(score) * 0.55 + Math.min(candles.length, 120) / 8, 35, 92);
  const stop = atr ? (score >= 0 ? close - 2 * atr : close + 2 * atr) : null;
  const target = atr ? (score >= 0 ? close + 3 * atr : close - 3 * atr) : null;

  const headline =
    signal === "Hold"
      ? `${chart.symbol} is mixed. The indicators do not agree on a clear paper-trade edge.`
      : `${chart.symbol} scores ${signal.toLowerCase()} on trend, momentum, and volatility.`;

  return {
    symbol: chart.symbol,
    name: chart.name,
    signal,
    tone: toneFromSignal(signal),
    score,
    confidence: Math.round(confidence),
    headline,
    reasons: reasons.slice(0, 6),
    risks: risks.slice(0, 4),
    metrics: {
      price: close,
      rsi,
      sma20,
      sma50,
      macdHist,
      atr,
      atrPct,
      momentum,
      stop,
      target,
      currency: chart.currency || "USD",
    },
  };
}

export function formatAnalysis(analysis) {
  const m = analysis.metrics || {};
  const lines = [
    analysis.headline,
    `Signal: ${analysis.signal} · score ${analysis.score} · confidence ${analysis.confidence}%.`,
    `Last price ${money(m.price, m.currency)}. RSI ${m.rsi != null ? m.rsi.toFixed(1) : "n/a"}.`,
  ];
  if (m.stop != null && m.target != null) {
    lines.push(`Paper risk markers: stop ${money(m.stop, m.currency)}, stretch target ${money(m.target, m.currency)}.`);
  }
  lines.push(...analysis.reasons);
  if (analysis.risks.length) lines.push(`Risk: ${analysis.risks[0]}`);
  lines.push("This is paper-trading research, not financial advice.");
  return lines.join(" ");
}

export function scanWatchlist(analyses) {
  return [...analyses].sort((a, b) => b.score - a.score);
}

export function answerQuestion(question, context) {
  const text = question.trim();
  const lower = text.toLowerCase();
  const { analyses, selected, portfolio, quotes } = context;

  if (!text) {
    return "Ask me to analyze a symbol, scan the watchlist, or review the paper portfolio.";
  }

  if (/^(hi|hello|hey|help|what can you do)\b/.test(lower) || /(weather|joke|who are you)/.test(lower)) {
    return "I can analyze a symbol, scan the watchlist, or review the paper portfolio. Try “analyze NVDA”, “scan watchlist”, or “portfolio”. Virtual cash only, not financial advice.";
  }

  if (/(portfolio|p&l|pnl|positions|cash|balance)/.test(lower)) {
    const equity = portfolio.equity;
    const pnl = equity - portfolio.startingCash;
    const pnlPct = (pnl / portfolio.startingCash) * 100;
    const open = portfolio.positions.length
      ? portfolio.positions
          .map((pos) => `${pos.symbol} ${pos.qty} @ ${money(pos.avg)}`)
          .join("; ")
      : "no open positions";
    return `Paper equity is ${money(equity)}. Cash is ${money(portfolio.cash)}. Open P&L is ${money(pnl)} (${pct(pnlPct)}). Positions: ${open}. This account uses virtual money only.`;
  }

  if (/(scan|watchlist|best|rank|opportunit)/.test(lower)) {
    if (!analyses.length) return "The watchlist is still loading. Try the scan again in a moment.";
    const ranked = scanWatchlist(analyses);
    const top = ranked.slice(0, 3).map((item) => `${item.symbol} ${item.signal} (${item.score})`);
    const weak = ranked.slice(-2).map((item) => `${item.symbol} ${item.signal} (${item.score})`);
    return `Watchlist scan: strongest ${top.join(", ")}. Weakest ${weak.join(", ")}. Open a symbol to see the full reasoning. Paper trading only.`;
  }

  const symbolMatch = text.toUpperCase().match(/\b[A-Z]{1,5}(?:-USD)?\b/);
  const asked = symbolMatch?.[0];
  const analysis =
    (asked && analyses.find((item) => item.symbol === asked || item.symbol === `${asked}-USD`)) ||
    selected;

  if (!analysis) {
    return "Pick a symbol from the watchlist, then ask me to analyze it.";
  }

  if (/(buy|sell|should i|what do you think|analyze|analysis|outlook|signal)/.test(lower) || asked) {
    return formatAnalysis(analysis);
  }

  if (!/(price|quote|last|trading)/.test(lower)) {
    return "I can analyze a symbol, scan the watchlist, or review the paper portfolio. Try “analyze NVDA”, “scan watchlist”, or “portfolio”.";
  }

  const quote = quotes.find((item) => item.symbol === analysis.symbol);
  if (quote?.price != null) {
    return `${analysis.symbol} last traded at ${money(quote.price, quote.currency)} (${pct(quote.changePercent)}). ${formatAnalysis(analysis)}`;
  }

  return formatAnalysis(analysis);
}
