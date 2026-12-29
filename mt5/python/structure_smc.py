"""Elliott Wave, SMC, and ICT-style structure votes (rule-based heuristics)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

import numpy as np

from strategies import StrategyVote


@dataclass(frozen=True)
class Swing:
    index: int
    price: float
    kind: str  # "high" or "low"


def _swings(high: np.ndarray, low: np.ndarray, half: int = 3) -> list[Swing]:
    points: list[Swing] = []
    for i in range(half, len(high) - half):
        window_h = high[i - half : i + half + 1]
        window_l = low[i - half : i + half + 1]
        if high[i] >= np.max(window_h):
            points.append(Swing(i, float(high[i]), "high"))
        if low[i] <= np.min(window_l):
            points.append(Swing(i, float(low[i]), "low"))
    points.sort(key=lambda s: s.index)
    merged: list[Swing] = []
    for pt in points:
        if merged and merged[-1].kind == pt.kind:
            if pt.kind == "high" and pt.price >= merged[-1].price:
                merged[-1] = pt
            elif pt.kind == "low" and pt.price <= merged[-1].price:
                merged[-1] = pt
        else:
            merged.append(pt)
    return merged


def append_elliott_smc_ict_votes(
    votes: list[StrategyVote],
    open_: np.ndarray,
    high: np.ndarray,
    low: np.ndarray,
    close: np.ndarray,
    bar_time_unix: int | None = None,
) -> None:
    i1 = -2
    close1 = close[i1]
    high1 = high[i1]
    low1 = low[i1]

    def add(name: str, vote: int, reason: str) -> None:
        votes.append(StrategyVote(name, vote, reason))

    if len(close) < 80:
        add("Structure data", 0, "Not enough bars for Elliott / SMC / ICT")
        return

    swings = _swings(high, low)
    if len(swings) < 4:
        add("Market structure", 0, "Too few swing points")
    else:
        recent = [s for s in swings if s.index <= len(close) + i1 - 1][-6:]
        last_highs = [s for s in recent if s.kind == "high"]
        last_lows = [s for s in recent if s.kind == "low"]
        if len(last_highs) >= 2 and len(last_lows) >= 2:
            hh = last_highs[-1].price > last_highs[-2].price
            hl = last_lows[-1].price > last_lows[-2].price
            lh = last_highs[-1].price < last_highs[-2].price
            ll = last_lows[-1].price < last_lows[-2].price
            if hh and hl:
                add("SMC structure (BOS)", 1, "Higher high and higher low — bullish structure")
            elif lh and ll:
                add("SMC structure (BOS)", -1, "Lower high and lower low — bearish structure")
            else:
                add("SMC structure (BOS)", 0, "Swing structure is mixed")
        else:
            add("SMC structure (BOS)", 0, "Need more swing highs/lows")

    last_highs = [s for s in swings if s.kind == "high" and s.index < len(close) + i1]
    last_lows = [s for s in swings if s.kind == "low" and s.index < len(close) + i1]
    if not last_highs or not last_lows:
        add("ICT CHoCH / BOS", 0, "Need swing highs and lows for structure shift")
    else:
        sh = last_highs[-1].price
        sl = last_lows[-1].price
        if close1 > sh:
            add("ICT CHoCH / BOS", 1, "Close broke above the last swing high")
        elif close1 < sl:
            add("ICT CHoCH / BOS", -1, "Close broke below the last swing low")
        elif len(last_highs) >= 2 and high1 > last_highs[-2].price and close1 < last_highs[-2].price:
            add("ICT CHoCH / BOS", -1, "Swept buy-side liquidity then closed back below the high")
        elif len(last_lows) >= 2 and low1 < last_lows[-2].price and close1 > last_lows[-2].price:
            add("ICT CHoCH / BOS", 1, "Swept sell-side liquidity then closed back above the low")
        else:
            add("ICT CHoCH / BOS", 0, "No clear break or shift on the last closed bar")

    look = 60
    seg_h = high[-look - 2 : i1]
    seg_l = low[-look - 2 : i1]
    range_high = float(np.max(seg_h))
    range_low = float(np.min(seg_l))
    eq = (range_high + range_low) / 2.0
    if range_high > range_low:
        if close1 < eq:
            add("SMC premium / discount", 1, "Price is in discount below equilibrium — buy zone bias")
        elif close1 > eq:
            add("SMC premium / discount", -1, "Price is in premium above equilibrium — sell zone bias")
        else:
            add("SMC premium / discount", 0, "Price is at equilibrium")
    else:
        add("SMC premium / discount", 0, "Range is too flat")

    fvg_buy = fvg_sell = False
    for j in range(len(close) - 5, len(close) - 2):
        if j < 2:
            continue
        if low[j] > high[j - 2]:
            if low1 <= low[j] and close1 >= high[j - 2]:
                fvg_buy = True
        if high[j] < low[j - 2]:
            if high1 >= high[j] and close1 <= low[j - 2]:
                fvg_sell = True
    if fvg_buy:
        add("SMC fair value gap", 1, "Bullish FVG overlap — price reacting in the gap")
    elif fvg_sell:
        add("SMC fair value gap", -1, "Bearish FVG overlap — price reacting in the gap")
    else:
        add("SMC fair value gap", 0, "No active FVG reaction on the last bar")

    ob_buy = ob_sell = False
    for j in range(len(close) - 25, len(close) - 2):
        if j < 1:
            continue
        body_prev = close[j - 1] - open_[j - 1]
        body_now = close[j] - open_[j]
        move = close[j] - open_[j - 1]
        if body_prev < 0 and move > (high[j] - low[j]) * 0.6:
            if low1 <= max(open_[j - 1], close[j - 1]) and close1 > open_[j - 1]:
                ob_buy = True
        if body_prev > 0 and move < -(high[j] - low[j]) * 0.6:
            if high1 >= min(open_[j - 1], close[j - 1]) and close1 < open_[j - 1]:
                ob_sell = True
    if ob_buy:
        add("SMC order block", 1, "Bullish order block mitigated and held")
    elif ob_sell:
        add("SMC order block", -1, "Bearish order block mitigated and held")
    else:
        add("SMC order block", 0, "No order-block reaction")

    if len(swings) >= 5:
        tail = swings[-5:]
        ups = sum(1 for k in range(1, len(tail)) if tail[k].price > tail[k - 1].price)
        downs = sum(1 for k in range(1, len(tail)) if tail[k].price < tail[k - 1].price)
        if tail[0].kind == "low" and ups >= 3:
            add("Elliott impulse", 1, "Five-swing pattern looks like an upward impulse")
        elif tail[0].kind == "high" and downs >= 3:
            add("Elliott impulse", -1, "Five-swing pattern looks like a downward impulse")
        else:
            add("Elliott impulse", 0, "No clean five-wave impulse")
    else:
        add("Elliott impulse", 0, "Not enough swings for Elliott count")

    if len(swings) >= 4:
        a, b = swings[-4], swings[-3]
        c = swings[-2]
        span = abs(b.price - a.price)
        if span > 0:
            retrace = abs(c.price - b.price) / span
            if a.kind == "low" and b.kind == "high" and c.kind == "low" and 0.38 <= retrace <= 0.618:
                add("Elliott ABC correction", 1, "ABC-style pullback finished near the 38–62% zone — long bias")
            elif a.kind == "high" and b.kind == "low" and c.kind == "high" and 0.38 <= retrace <= 0.618:
                add("Elliott ABC correction", -1, "ABC-style pullback finished near the 38–62% zone — short bias")
            else:
                add("Elliott ABC correction", 0, "No ABC completion at Fib retrace")
        else:
            add("Elliott ABC correction", 0, "Swing span too small")
    else:
        add("Elliott ABC correction", 0, "Not enough swings")

    if len(swings) >= 3:
        leg_start, leg_end = swings[-3], swings[-2]
        leg = leg_end.price - leg_start.price
        if abs(leg) > 0:
            pullback = (close1 - leg_end.price) / leg
            if leg > 0 and -0.79 <= pullback <= -0.62:
                add("ICT optimal trade entry (OTE)", 1, "Long OTE in the 62–79% retrace of the last bullish leg")
            elif leg < 0 and 0.62 <= pullback <= 0.79:
                add("ICT optimal trade entry (OTE)", -1, "Short OTE in the 62–79% retrace of the last bearish leg")
            else:
                add("ICT optimal trade entry (OTE)", 0, "Price is outside the OTE pocket")
        else:
            add("ICT optimal trade entry (OTE)", 0, "Last leg too small")
    else:
        add("ICT optimal trade entry (OTE)", 0, "Need more swings for OTE")

    if bar_time_unix:
        dt = datetime.fromtimestamp(bar_time_unix, tz=timezone.utc)
        hour = dt.hour
        london = 7 <= hour < 11
        ny = 12 <= hour < 16
        if london or ny:
            bias = 1 if close1 > close[i1 - 5] else -1 if close1 < close[i1 - 5] else 0
            if bias > 0:
                add("ICT kill zone", 1, "London/NY kill zone (UTC) with short-term bullish delivery")
            elif bias < 0:
                add("ICT kill zone", -1, "London/NY kill zone (UTC) with short-term bearish delivery")
            else:
                add("ICT kill zone", 0, "Inside kill zone but direction is flat")
        else:
            add("ICT kill zone", 0, "Outside London/NY kill zone (UTC hours 07–11 and 12–16)")
    else:
        add("ICT kill zone", 0, "Bar time not available for session filter")