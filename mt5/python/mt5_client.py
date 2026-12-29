"""Connect to a running MetaTrader 5 terminal and run the XAUUSD analyzer."""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

import MetaTrader5 as mt5
import numpy as np

from indicators import ema
from strategies import (
    AnalyzerConfig,
    analyze_strategies,
    consensus,
    format_board,
    tally,
)

# M15 and H1 mirror the EA defaults.
TIMEFRAME_SIGNAL = mt5.TIMEFRAME_M15
TIMEFRAME_HIGHER = mt5.TIMEFRAME_H1
TIMEFRAME_D1 = mt5.TIMEFRAME_D1

GOLD_CANDIDATES = ("XAUUSD", "XAUUSDm", "XAUUSD.", "GOLD", "GOLDm")


def connect(terminal_path: str | None = None) -> None:
    path = terminal_path or os.environ.get("MT5_PATH")
    if path:
        ok = mt5.initialize(path=path)
    else:
        ok = mt5.initialize()
    if not ok:
        raise RuntimeError(f"MT5 initialize failed: {mt5.last_error()}")

    login = os.environ.get("MT5_LOGIN")
    password = os.environ.get("MT5_PASSWORD")
    server = os.environ.get("MT5_SERVER")
    if login and password and server:
        if not mt5.login(int(login), password=password, server=server):
            raise RuntimeError(f"MT5 login failed: {mt5.last_error()}")


def disconnect() -> None:
    mt5.shutdown()


def resolve_gold_symbol(preferred: str | None = None) -> str:
    if preferred:
        mt5.symbol_select(preferred, True)
        if mt5.symbol_info(preferred) is not None:
            return preferred
        raise RuntimeError(f"Symbol not found in Market Watch: {preferred}")

    for name in GOLD_CANDIDATES:
        mt5.symbol_select(name, True)
        if mt5.symbol_info(name) is not None:
            return name

    for info in mt5.symbols_get() or []:
        upper = info.name.upper()
        if "XAU" in upper or "GOLD" in upper:
            mt5.symbol_select(info.name, True)
            return info.name

    raise RuntimeError("No gold symbol found. Add XAUUSD to Market Watch in MT5.")


def _rates_arrays(symbol: str, timeframe: int, count: int):
    rates = mt5.copy_rates_from_pos(symbol, timeframe, 0, count)
    if rates is None or len(rates) < count // 2:
        raise RuntimeError(f"Not enough {symbol} history: {mt5.last_error()}")
    return (
        rates["open"].astype(float),
        rates["high"].astype(float),
        rates["low"].astype(float),
        rates["close"].astype(float),
    )


def run_analysis(symbol: str, config: AnalyzerConfig | None = None) -> str:
    cfg = config or AnalyzerConfig()
    need = max(cfg.sma_regime + 10, 220)
    rates = mt5.copy_rates_from_pos(symbol, TIMEFRAME_SIGNAL, 0, need)
    if rates is None or len(rates) < need // 2:
        raise RuntimeError(f"Not enough {symbol} history: {mt5.last_error()}")
    open_ = rates["open"].astype(float)
    high = rates["high"].astype(float)
    low = rates["low"].astype(float)
    close = rates["close"].astype(float)
    bar_time = int(rates[-2]["time"])

    h_open, h_high, h_low, h_close = _rates_arrays(symbol, TIMEFRAME_HIGHER, 120)
    higher_close = float(h_close[-2])
    higher_ema_series = ema(h_close, cfg.ema_slow)
    higher_ema = float(higher_ema_series[-2])

    daily = mt5.copy_rates_from_pos(symbol, TIMEFRAME_D1, 0, 5)
    prev_day_high = prev_day_low = 0.0
    if daily is not None and len(daily) >= 2:
        prev_day_high = float(daily[-2]["high"])
        prev_day_low = float(daily[-2]["low"])

    votes = analyze_strategies(
        open_,
        high,
        low,
        close,
        higher_close,
        higher_ema,
        prev_day_high,
        prev_day_low,
        cfg,
        bar_time,
    )
    buy, sell, wait, score = tally(votes)
    decision = consensus(buy, sell, score, cfg.min_votes)
    return format_board(symbol, "M15", votes, buy, sell, wait, score, decision)


def print_account_snapshot() -> None:
    info = mt5.account_info()
    if info is None:
        print("Account: (not available)")
        return
    print(
        f"Account {info.login} @ {info.server} | "
        f"balance {info.balance:.2f} {info.currency} | "
        f"equity {info.equity:.2f}"
    )


def watch(symbol: str, interval_sec: float = 5.0) -> None:
    last_bar = 0
    print_account_snapshot()
    while True:
        rates = mt5.copy_rates_from_pos(symbol, TIMEFRAME_SIGNAL, 0, 2)
        if rates is not None and len(rates) >= 1:
            bar_time = int(rates[-1]["time"])
            board = run_analysis(symbol)
            if bar_time != last_bar:
                print("\n" + board + "\n")
                last_bar = bar_time
            else:
                print(".", end="", flush=True)
        time.sleep(interval_sec)


def main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(description="XAUUSD analyzer through MetaTrader 5")
    parser.add_argument("--symbol", help="Gold symbol name (default: auto-detect)")
    parser.add_argument("--path", help="Path to terminal64.exe (or set MT5_PATH)")
    parser.add_argument(
        "--watch",
        action="store_true",
        help="Re-print the board when a new M15 bar opens",
    )
    parser.add_argument("--interval", type=float, default=5.0, help="Poll seconds in watch mode")
    args = parser.parse_args(argv)

    if sys.platform not in ("win32", "darwin"):
        print(
            "The MetaTrader5 Python package talks to a local MT5 terminal on Windows or macOS.\n"
            "Run this script on the machine where MT5 is installed and logged in.",
            file=sys.stderr,
        )

    try:
        connect(args.path)
        symbol = resolve_gold_symbol(args.symbol)
        tick = mt5.symbol_info_tick(symbol)
        if tick:
            print(f"Connected. {symbol} bid {tick.bid:.2f} ask {tick.ask:.2f}")
        if args.watch:
            watch(symbol, args.interval)
        else:
            print_account_snapshot()
            print()
            print(run_analysis(symbol))
        return 0
    except KeyboardInterrupt:
        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    finally:
        disconnect()


if __name__ == "__main__":
    raise SystemExit(main())