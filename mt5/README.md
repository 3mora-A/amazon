# XAUUSD multi-strategy analyzer for MetaTrader 5

This is an MT5 Expert Advisor for gold. It reads the XAUUSD chart, scores classic indicators plus **Elliott Wave**, **SMC**, and **ICT** structure rules, and prints a BUY / SELL / WAIT consensus on the chart.

Trading is **off** by default. The EA analyzes only until you set `InpEnableTrading` to true. Compile it in MetaEditor on Windows or macOS. This Linux workspace cannot run MetaTrader 5.

## Install

1. Open MetaTrader 5.
2. Click **File → Open Data Folder**.
3. Copy `XAUUSD_MultiStrategy.mq5` into `MQL5/Experts`.
4. Open MetaEditor, compile the file, and confirm there are 0 errors.
5. In MT5, open an **XAUUSD** chart, preferably M15.
6. Drag **XAUUSD_MultiStrategy** onto the chart.
7. Leave **Algo Trading** off if you only want the analysis board.

## Strategies

1. EMA 20/50 trend
2. SMA 200 regime
3. RSI mean reversion
4. RSI momentum
5. MACD cross
6. MACD histogram impulse
7. Bollinger reversion
8. Bollinger squeeze breakout
9. Stochastic
10. ADX / DI trend
11. CCI
12. Donchian 20-bar breakout
13. Rate-of-change momentum
14. Ichimoku Tenkan / Kijun
15. Higher-timeframe EMA trend
16. ATR expansion
17. Previous-day high / low
18. Trend pullback

**Elliott / SMC / ICT (added votes)**

19. SMC structure (BOS) — swing highs/lows  
20. ICT CHoCH / BOS — break or liquidity sweep  
21. SMC premium / discount — equilibrium of recent range  
22. SMC fair value gap (FVG)  
23. SMC order block  
24. Elliott impulse — swing alignment  
25. Elliott ABC correction — 38–62% retrace  
26. ICT optimal trade entry (OTE) — 62–79% retrace  
27. ICT kill zone — London/NY session bias (UTC)

The consensus needs at least 6 agreeing votes and a score of +3 or -3.

Structure rules are **automated heuristics** (not manual wave counting). Use them together with the indicator votes, not alone.

## Python bridge (same analyzer logic)

Use this when you want Python to talk to your **running MT5 app** (official `MetaTrader5` package). It pulls XAUUSD candles from the terminal and prints the same 18-strategy board as the EA.

**Requirements:** Windows or macOS, MetaTrader 5 installed, terminal open and logged in (demo is fine).

```bash
cd mt5/python
pip install -r requirements.txt
python mt5_client.py
```

Optional environment variables:

| Variable | Purpose |
|---|---|
| `MT5_PATH` | Path to `terminal64.exe` if auto-detect fails |
| `MT5_LOGIN` | Account number (only if the terminal is not already logged in) |
| `MT5_PASSWORD` | Account password |
| `MT5_SERVER` | Broker server name |

Examples:

```bash
python mt5_client.py --symbol XAUUSD
python mt5_client.py --watch
```

Analysis only — this Python script does not send orders.

## Notes

- Attach it to a gold symbol such as `XAUUSD`.
- Test on a demo account first.
- This is educational analysis, not financial advice.
