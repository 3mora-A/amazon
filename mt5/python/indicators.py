"""Indicator helpers aligned with the MT5 EA settings."""

from __future__ import annotations

import numpy as np


def ema(values: np.ndarray, period: int) -> np.ndarray:
    out = np.full(values.shape, np.nan, dtype=float)
    if period <= 0 or len(values) < period:
        return out
    alpha = 2.0 / (period + 1.0)
    out[period - 1] = np.mean(values[:period])
    for i in range(period, len(values)):
        out[i] = alpha * values[i] + (1.0 - alpha) * out[i - 1]
    return out


def sma(values: np.ndarray, period: int) -> np.ndarray:
    out = np.full(values.shape, np.nan, dtype=float)
    if period <= 0 or len(values) < period:
        return out
    kernel = np.ones(period) / period
    out[period - 1 :] = np.convolve(values, kernel, mode="valid")
    return out


def rsi(close: np.ndarray, period: int = 14) -> np.ndarray:
    out = np.full(close.shape, np.nan, dtype=float)
    if len(close) < period + 1:
        return out
    delta = np.diff(close)
    gain = np.where(delta > 0, delta, 0.0)
    loss = np.where(delta < 0, -delta, 0.0)
    avg_gain = np.mean(gain[:period])
    avg_loss = np.mean(loss[:period])
    out[period] = 100.0 if avg_loss == 0 else 100.0 - (100.0 / (1.0 + avg_gain / avg_loss))
    for i in range(period + 1, len(close)):
        avg_gain = (avg_gain * (period - 1) + gain[i - 1]) / period
        avg_loss = (avg_loss * (period - 1) + loss[i - 1]) / period
        if avg_loss == 0:
            out[i] = 100.0
        else:
            rs = avg_gain / avg_loss
            out[i] = 100.0 - (100.0 / (1.0 + rs))
    return out


def macd(close: np.ndarray, fast: int = 12, slow: int = 26, signal: int = 9):
    fast_ema = ema(close, fast)
    slow_ema = ema(close, slow)
    line = fast_ema - slow_ema
    sig = ema(np.nan_to_num(line, nan=0.0), signal)
    sig[np.isnan(line)] = np.nan
    return line, sig


def bollinger(close: np.ndarray, period: int = 20, dev: float = 2.0):
    mid = sma(close, period)
    std = np.full(close.shape, np.nan, dtype=float)
    for i in range(period - 1, len(close)):
        window = close[i - period + 1 : i + 1]
        std[i] = np.std(window, ddof=0)
    upper = mid + dev * std
    lower = mid - dev * std
    return upper, mid, lower


def stochastic(
    high: np.ndarray,
    low: np.ndarray,
    close: np.ndarray,
    k_period: int = 5,
    d_period: int = 3,
    slow: int = 3,
):
    raw_k = np.full(close.shape, np.nan, dtype=float)
    for i in range(k_period - 1, len(close)):
        hh = np.max(high[i - k_period + 1 : i + 1])
        ll = np.min(low[i - k_period + 1 : i + 1])
        if hh == ll:
            raw_k[i] = 50.0
        else:
            raw_k[i] = 100.0 * (close[i] - ll) / (hh - ll)
    main = sma(raw_k, slow)
    signal = sma(main, d_period)
    return main, signal


def true_range(high: np.ndarray, low: np.ndarray, close: np.ndarray) -> np.ndarray:
    tr = np.full(close.shape, np.nan, dtype=float)
    tr[0] = high[0] - low[0]
    for i in range(1, len(close)):
        tr[i] = max(
            high[i] - low[i],
            abs(high[i] - close[i - 1]),
            abs(low[i] - close[i - 1]),
        )
    return tr


def atr(high: np.ndarray, low: np.ndarray, close: np.ndarray, period: int = 14) -> np.ndarray:
    tr = true_range(high, low, close)
    out = np.full(close.shape, np.nan, dtype=float)
    if len(close) < period:
        return out
    out[period - 1] = np.mean(tr[:period])
    for i in range(period, len(close)):
        out[i] = (out[i - 1] * (period - 1) + tr[i]) / period
    return out


def adx_di(high: np.ndarray, low: np.ndarray, close: np.ndarray, period: int = 14):
    length = len(close)
    plus_dm = np.zeros(length)
    minus_dm = np.zeros(length)
    tr = true_range(high, low, close)
    for i in range(1, length):
        up = high[i] - high[i - 1]
        down = low[i - 1] - low[i]
        plus_dm[i] = up if up > down and up > 0 else 0.0
        minus_dm[i] = down if down > up and down > 0 else 0.0

    atr_w = np.full(length, np.nan)
    plus_di = np.full(length, np.nan)
    minus_di = np.full(length, np.nan)
    adx = np.full(length, np.nan)
    if length < period + 1:
        return adx, plus_di, minus_di

    atr_w[period] = np.sum(tr[1 : period + 1])
    p_dm = np.sum(plus_dm[1 : period + 1])
    m_dm = np.sum(minus_dm[1 : period + 1])
    for i in range(period + 1, length):
        atr_w[i] = atr_w[i - 1] - (atr_w[i - 1] / period) + tr[i]
        p_dm = p_dm - (p_dm / period) + plus_dm[i]
        m_dm = m_dm - (m_dm / period) + minus_dm[i]
        if atr_w[i] == 0:
            continue
        plus_di[i] = 100.0 * p_dm / atr_w[i]
        minus_di[i] = 100.0 * m_dm / atr_w[i]
        denom = plus_di[i] + minus_di[i]
        dx = 0.0 if denom == 0 else 100.0 * abs(plus_di[i] - minus_di[i]) / denom
        if np.isnan(adx[i - 1]):
            adx[i] = dx
        else:
            adx[i] = (adx[i - 1] * (period - 1) + dx) / period
    return adx, plus_di, minus_di


def cci(high: np.ndarray, low: np.ndarray, close: np.ndarray, period: int = 20) -> np.ndarray:
    tp = (high + low + close) / 3.0
    out = np.full(close.shape, np.nan, dtype=float)
    for i in range(period - 1, len(close)):
        window = tp[i - period + 1 : i + 1]
        mean = np.mean(window)
        mad = np.mean(np.abs(window - mean))
        if mad == 0:
            out[i] = 0.0
        else:
            out[i] = (tp[i] - mean) / (0.015 * mad)
    return out


def ichimoku(high: np.ndarray, low: np.ndarray, tenkan: int = 9, kijun: int = 26):
    ten = np.full(len(high), np.nan, dtype=float)
    kij = np.full(len(high), np.nan, dtype=float)
    for i in range(tenkan - 1, len(high)):
        hh = np.max(high[i - tenkan + 1 : i + 1])
        ll = np.min(low[i - tenkan + 1 : i + 1])
        ten[i] = (hh + ll) / 2.0
    for i in range(kijun - 1, len(high)):
        hh = np.max(high[i - kijun + 1 : i + 1])
        ll = np.min(low[i - kijun + 1 : i + 1])
        kij[i] = (hh + ll) / 2.0
    return ten, kij