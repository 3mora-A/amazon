"""Multi-strategy vote board (classic indicators + Elliott / SMC / ICT)."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from indicators import (
    adx_di,
    atr,
    bollinger,
    cci,
    ema,
    ichimoku,
    macd,
    rsi,
    sma,
    stochastic,
)


@dataclass(frozen=True)
class StrategyVote:
    name: str
    vote: int
    reason: str


@dataclass(frozen=True)
class AnalyzerConfig:
    ema_fast: int = 20
    ema_slow: int = 50
    sma_regime: int = 200
    rsi_period: int = 14
    macd_fast: int = 12
    macd_slow: int = 26
    macd_signal: int = 9
    bb_period: int = 20
    bb_dev: float = 2.0
    stoch_k: int = 5
    stoch_d: int = 3
    stoch_slow: int = 3
    adx_period: int = 14
    cci_period: int = 20
    atr_period: int = 14
    donchian_period: int = 20
    roc_period: int = 10
    min_votes: int = 6


def _closed_index() -> int:
    return -2


def analyze_strategies(
    open_: np.ndarray,
    high: np.ndarray,
    low: np.ndarray,
    close: np.ndarray,
    higher_close: float,
    higher_ema: float,
    prev_day_high: float,
    prev_day_low: float,
    config: AnalyzerConfig | None = None,
    bar_time_unix: int | None = None,
) -> list[StrategyVote]:
    cfg = config or AnalyzerConfig()
    votes: list[StrategyVote] = []

    need = max(cfg.sma_regime + 5, cfg.donchian_period + 5, cfg.roc_period + 5)
    if len(close) < need:
        return [StrategyVote("Data", 0, "Waiting for enough XAUUSD history")]

    i1 = _closed_index()
    i2 = i1 - 1

    ema_fast = ema(close, cfg.ema_fast)
    ema_slow = ema(close, cfg.ema_slow)
    sma_regime = sma(close, cfg.sma_regime)
    rsi_v = rsi(close, cfg.rsi_period)
    macd_main, macd_signal = macd(close, cfg.macd_fast, cfg.macd_slow, cfg.macd_signal)
    bb_upper, _, bb_lower = bollinger(close, cfg.bb_period, cfg.bb_dev)
    stoch_main, stoch_signal = stochastic(
        high, low, close, cfg.stoch_k, cfg.stoch_d, cfg.stoch_slow
    )
    adx_v, plus_di, minus_di = adx_di(high, low, close, cfg.adx_period)
    cci_v = cci(high, low, close, cfg.cci_period)
    atr_v = atr(high, low, close, cfg.atr_period)
    tenkan, kijun = ichimoku(high, low)

    close1 = close[i1]
    close2 = close[i2]
    high1 = high[i1]
    low1 = low[i1]
    open1 = open_[i1]

    def add(name: str, vote: int, reason: str) -> None:
        votes.append(StrategyVote(name, vote, reason))

    if ema_fast[i1] > ema_slow[i1] and close1 > ema_fast[i1]:
        add("EMA trend", 1, "Price is above EMA20 and EMA20 is above EMA50")
    elif ema_fast[i1] < ema_slow[i1] and close1 < ema_fast[i1]:
        add("EMA trend", -1, "Price is below EMA20 and EMA20 is below EMA50")
    else:
        add("EMA trend", 0, "EMA stack is mixed")

    if close1 > sma_regime[i1]:
        add("SMA 200 regime", 1, "Price is above the 200 SMA")
    elif close1 < sma_regime[i1]:
        add("SMA 200 regime", -1, "Price is below the 200 SMA")
    else:
        add("SMA 200 regime", 0, "Price is sitting on the 200 SMA")

    if rsi_v[i1] < 30.0:
        add("RSI reversion", 1, "RSI is oversold below 30")
    elif rsi_v[i1] > 70.0:
        add("RSI reversion", -1, "RSI is overbought above 70")
    else:
        add("RSI reversion", 0, "RSI is not stretched")

    if rsi_v[i1] > 55.0 and rsi_v[i1] > rsi_v[i2]:
        add("RSI momentum", 1, "RSI is rising above 55")
    elif rsi_v[i1] < 45.0 and rsi_v[i1] < rsi_v[i2]:
        add("RSI momentum", -1, "RSI is falling below 45")
    else:
        add("RSI momentum", 0, "RSI momentum is flat")

    if macd_main[i2] <= macd_signal[i2] and macd_main[i1] > macd_signal[i1]:
        add("MACD cross", 1, "MACD crossed above its signal line")
    elif macd_main[i2] >= macd_signal[i2] and macd_main[i1] < macd_signal[i1]:
        add("MACD cross", -1, "MACD crossed below its signal line")
    elif macd_main[i1] > macd_signal[i1]:
        add("MACD cross", 1, "MACD is holding above the signal line")
    elif macd_main[i1] < macd_signal[i1]:
        add("MACD cross", -1, "MACD is holding below the signal line")
    else:
        add("MACD cross", 0, "MACD is flat against the signal line")

    hist1 = macd_main[i1] - macd_signal[i1]
    hist2 = macd_main[i2] - macd_signal[i2]
    if hist1 > 0.0 and hist1 > hist2:
        add("MACD impulse", 1, "MACD histogram is positive and expanding")
    elif hist1 < 0.0 and hist1 < hist2:
        add("MACD impulse", -1, "MACD histogram is negative and expanding")
    else:
        add("MACD impulse", 0, "MACD histogram is fading")

    if close1 < bb_lower[i1]:
        add("Bollinger reversion", 1, "Close is below the lower Bollinger Band")
    elif close1 > bb_upper[i1]:
        add("Bollinger reversion", -1, "Close is above the upper Bollinger Band")
    else:
        add("Bollinger reversion", 0, "Price is inside the Bollinger Bands")

    width2 = bb_upper[i2] - bb_lower[i2]
    width5 = bb_upper[i1 - 3] - bb_lower[i1 - 3]
    squeezed = width2 < width5 * 0.75
    if squeezed and close1 > bb_upper[i1]:
        add("Squeeze breakout", 1, "Bands were tight and price broke the upper band")
    elif squeezed and close1 < bb_lower[i1]:
        add("Squeeze breakout", -1, "Bands were tight and price broke the lower band")
    else:
        add("Squeeze breakout", 0, "No squeeze breakout on the last closed bar")

    if (
        stoch_main[i2] <= stoch_signal[i2]
        and stoch_main[i1] > stoch_signal[i1]
        and stoch_main[i1] < 30.0
    ):
        add("Stochastic", 1, "Stochastic crossed up from oversold")
    elif (
        stoch_main[i2] >= stoch_signal[i2]
        and stoch_main[i1] < stoch_signal[i1]
        and stoch_main[i1] > 70.0
    ):
        add("Stochastic", -1, "Stochastic crossed down from overbought")
    elif stoch_main[i1] > stoch_signal[i1] and stoch_main[i1] > 50.0:
        add("Stochastic", 1, "Stochastic is above its signal and above 50")
    elif stoch_main[i1] < stoch_signal[i1] and stoch_main[i1] < 50.0:
        add("Stochastic", -1, "Stochastic is below its signal and below 50")
    else:
        add("Stochastic", 0, "Stochastic has no clean edge")

    if adx_v[i1] >= 22.0 and plus_di[i1] > minus_di[i1]:
        add("ADX trend", 1, "ADX shows a trend and +DI is above -DI")
    elif adx_v[i1] >= 22.0 and minus_di[i1] > plus_di[i1]:
        add("ADX trend", -1, "ADX shows a trend and -DI is above +DI")
    else:
        add("ADX trend", 0, "ADX is too weak to trust a trend")

    if cci_v[i1] < -100.0:
        add("CCI", 1, "CCI is below -100")
    elif cci_v[i1] > 100.0:
        add("CCI", -1, "CCI is above +100")
    elif cci_v[i1] > 0.0 and cci_v[i1] > cci_v[i2]:
        add("CCI", 1, "CCI is positive and rising")
    elif cci_v[i1] < 0.0 and cci_v[i1] < cci_v[i2]:
        add("CCI", -1, "CCI is negative and falling")
    else:
        add("CCI", 0, "CCI is near zero")

    channel = slice(i1 - cfg.donchian_period - 1, i1 - 1)
    don_high = float(np.max(high[channel]))
    don_low = float(np.min(low[channel]))
    if close1 > don_high:
        add("Donchian breakout", 1, "Close broke the 20-bar high")
    elif close1 < don_low:
        add("Donchian breakout", -1, "Close broke the 20-bar low")
    else:
        add("Donchian breakout", 0, "Price is inside the 20-bar range")

    roc_base = close[i1 - cfg.roc_period]
    roc = 0.0 if roc_base == 0.0 else (close1 - roc_base) / roc_base * 100.0
    if roc > 0.35:
        add("Momentum ROC", 1, "10-bar rate of change is positive")
    elif roc < -0.35:
        add("Momentum ROC", -1, "10-bar rate of change is negative")
    else:
        add("Momentum ROC", 0, "Rate of change is small")

    if tenkan[i1] > kijun[i1] and close1 > kijun[i1]:
        add("Ichimoku", 1, "Tenkan is above Kijun and price is above Kijun")
    elif tenkan[i1] < kijun[i1] and close1 < kijun[i1]:
        add("Ichimoku", -1, "Tenkan is below Kijun and price is below Kijun")
    else:
        add("Ichimoku", 0, "Ichimoku lines are mixed")

    if higher_close <= 0.0 or higher_ema <= 0.0 or np.isnan(higher_ema):
        add("Higher TF trend", 0, "Higher timeframe history is not ready")
    elif higher_close > higher_ema:
        add("Higher TF trend", 1, "Higher timeframe close is above its EMA50")
    elif higher_close < higher_ema:
        add("Higher TF trend", -1, "Higher timeframe close is below its EMA50")
    else:
        add("Higher TF trend", 0, "Higher timeframe is undecided")

    if atr_v[i1] > atr_v[i1 - 2] * 1.15 and close1 > close2 and close1 > open1:
        add("ATR expansion", 1, "Volatility expanded on a bullish bar")
    elif atr_v[i1] > atr_v[i1 - 2] * 1.15 and close1 < close2 and close1 < open1:
        add("ATR expansion", -1, "Volatility expanded on a bearish bar")
    else:
        add("ATR expansion", 0, "No volatility expansion with direction")

    if prev_day_high <= 0.0 or prev_day_low <= 0.0:
        add("Daily break", 0, "Daily history is not ready")
    elif close1 > prev_day_high:
        add("Daily break", 1, "Price closed above yesterday's high")
    elif close1 < prev_day_low:
        add("Daily break", -1, "Price closed below yesterday's low")
    elif low1 <= prev_day_low and close1 > prev_day_low:
        add("Daily break", 1, "Price rejected yesterday's low")
    elif high1 >= prev_day_high and close1 < prev_day_high:
        add("Daily break", -1, "Price rejected yesterday's high")
    else:
        add("Daily break", 0, "Price is inside yesterday's range")

    if (
        ema_fast[i1] > ema_slow[i1]
        and close1 < ema_fast[i1]
        and close1 > ema_slow[i1]
        and rsi_v[i1] < 45.0
    ):
        add("Trend pullback", 1, "Uptrend pullback toward EMA50 with soft RSI")
    elif (
        ema_fast[i1] < ema_slow[i1]
        and close1 > ema_fast[i1]
        and close1 < ema_slow[i1]
        and rsi_v[i1] > 55.0
    ):
        add("Trend pullback", -1, "Downtrend pullback toward EMA50 with firm RSI")
    else:
        add("Trend pullback", 0, "No clean pullback entry")

    from structure_smc import append_elliott_smc_ict_votes

    append_elliott_smc_ict_votes(votes, open_, high, low, close, bar_time_unix)
    return votes


def tally(votes: list[StrategyVote]) -> tuple[int, int, int, int]:
    buy = sum(1 for v in votes if v.vote > 0)
    sell = sum(1 for v in votes if v.vote < 0)
    wait = sum(1 for v in votes if v.vote == 0)
    return buy, sell, wait, buy - sell


def consensus(buy: int, sell: int, score: int, min_votes: int = 6) -> str:
    if buy >= min_votes and score >= 3:
        return "BUY"
    if sell >= min_votes and score <= -3:
        return "SELL"
    return "WAIT"


def format_board(
    symbol: str,
    timeframe: str,
    votes: list[StrategyVote],
    buy: int,
    sell: int,
    wait: int,
    score: int,
    decision: str,
) -> str:
    lines = [
        "XAUUSD multi-strategy analyzer (Python + MT5)",
        f"Symbol: {symbol}   TF: {timeframe}",
        f"Consensus: {decision}   score {score}   BUY {buy} / SELL {sell} / WAIT {wait}",
        "----------------------------------------",
    ]
    label = {1: "BUY", -1: "SELL", 0: "WAIT"}
    for vote in votes:
        lines.append(f"{label[vote.vote]}  {vote.name}  -  {vote.reason}")
    lines.append("----------------------------------------")
    lines.append("Educational analysis. Not financial advice.")
    return "\n".join(lines)