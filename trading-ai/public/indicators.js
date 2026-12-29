export function sma(values, period) {
  const out = Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i += 1) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rsi(values, period = 14) {
  const out = Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const delta = values[i] - values[i - 1];
    if (delta >= 0) gain += delta;
    else loss -= delta;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i += 1) {
    const delta = values[i] - values[i - 1];
    const up = delta > 0 ? delta : 0;
    const down = delta < 0 ? -delta : 0;
    gain = (gain * (period - 1) + up) / period;
    loss = (loss * (period - 1) + down) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function macd(values, fast = 12, slow = 26, signalPeriod = 9) {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const line = values.map((_, i) => (fastEma[i] != null && slowEma[i] != null ? fastEma[i] - slowEma[i] : null));
  const compact = line.filter((value) => value != null);
  const signalCompact = ema(compact, signalPeriod);
  const signal = Array(values.length).fill(null);
  let seen = 0;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] == null) continue;
    signal[i] = signalCompact[seen];
    seen += 1;
  }
  const hist = line.map((value, i) => (value != null && signal[i] != null ? value - signal[i] : null));
  return { line, signal, hist };
}

export function bollinger(values, period = 20, mult = 2) {
  const mid = sma(values, period);
  const upper = Array(values.length).fill(null);
  const lower = Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i += 1) {
    const slice = values.slice(i - period + 1, i + 1);
    const mean = mid[i];
    const variance = slice.reduce((sum, value) => sum + (value - mean) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
  }
  return { mid, upper, lower };
}

export function atr(candles, period = 14) {
  const out = Array(candles.length).fill(null);
  if (candles.length <= period) return out;
  const ranges = candles.map((candle, i) => {
    if (i === 0) return candle.h - candle.l;
    const prevClose = candles[i - 1].c;
    return Math.max(candle.h - candle.l, Math.abs(candle.h - prevClose), Math.abs(candle.l - prevClose));
  });
  let prev = ranges.slice(1, period + 1).reduce((sum, value) => sum + value, 0) / period;
  out[period] = prev;
  for (let i = period + 1; i < ranges.length; i += 1) {
    prev = (prev * (period - 1) + ranges[i]) / period;
    out[i] = prev;
  }
  return out;
}

export function lastDefined(series) {
  for (let i = series.length - 1; i >= 0; i -= 1) {
    if (series[i] != null) return { index: i, value: series[i] };
  }
  return { index: -1, value: null };
}

export function computeIndicators(candles) {
  const closes = candles.map((candle) => candle.c);
  const volumes = candles.map((candle) => candle.v);
  return {
    closes,
    sma20: sma(closes, 20),
    sma50: sma(closes, 50),
    ema12: ema(closes, 12),
    ema26: ema(closes, 26),
    rsi14: rsi(closes, 14),
    macd: macd(closes),
    bands: bollinger(closes, 20, 2),
    atr14: atr(candles, 14),
    volSma20: sma(volumes, 20),
  };
}
