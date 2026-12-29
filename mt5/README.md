# XAUUSD multi-strategy analyzer for MetaTrader 5

This is an MT5 Expert Advisor for gold. It reads the XAUUSD chart, scores 18 strategies, and prints a BUY / SELL / WAIT consensus on the chart.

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

The consensus needs at least 6 agreeing votes and a score of +3 or -3.

## Notes

- Attach it to a gold symbol such as `XAUUSD`.
- Test on a demo account first.
- This is educational analysis, not financial advice.
