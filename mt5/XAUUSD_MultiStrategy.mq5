//+------------------------------------------------------------------+
//| XAUUSD_MultiStrategy.mq5                                         |
//| Multi-strategy analyzer for gold on MetaTrader 5.                |
//| Default mode is analysis only. Trading stays off until enabled.  |
//+------------------------------------------------------------------+
#property copyright "XAUUSD Multi-Strategy"
#property version   "1.00"
#property description "Analyzes XAUUSD with many strategies and prints a consensus."

#include <Trade/Trade.mqh>

input group "Market"
input bool            InpGoldOnly          = true;          // Restrict to gold symbols
input ENUM_TIMEFRAMES InpSignalTF          = PERIOD_M15;    // Strategy timeframe
input ENUM_TIMEFRAMES InpHigherTF          = PERIOD_H1;     // Higher-timeframe filter

input group "Analysis"
input int             InpMinVotes          = 6;             // Votes needed for a trade bias
input bool            InpShowComment       = true;          // Draw the strategy board on the chart

input group "Trading"
input bool            InpEnableTrading     = false;         // Place orders (off by default)
input double          InpLots              = 0.01;          // Lot size
input int             InpMagic             = 260829;        // Magic number
input int             InpDeviationPoints   = 30;            // Max slippage in points
input double          InpAtrSlMult         = 1.8;           // Stop loss = ATR * this
input double          InpAtrTpMult         = 2.7;           // Take profit = ATR * this

input group "Strategy settings"
input int             InpEmaFast           = 20;
input int             InpEmaSlow           = 50;
input int             InpSmaRegime         = 200;
input int             InpRsiPeriod         = 14;
input int             InpMacdFast          = 12;
input int             InpMacdSlow          = 26;
input int             InpMacdSignal        = 9;
input int             InpBbPeriod          = 20;
input double          InpBbDev             = 2.0;
input int             InpStochK            = 5;
input int             InpStochD            = 3;
input int             InpStochSlow         = 3;
input int             InpAdxPeriod         = 14;
input int             InpCciPeriod         = 20;
input int             InpAtrPeriod         = 14;
input int             InpDonchianPeriod    = 20;
input int             InpRocPeriod         = 10;

CTrade trade;

int hEmaFast = INVALID_HANDLE;
int hEmaSlow = INVALID_HANDLE;
int hSmaRegime = INVALID_HANDLE;
int hRsi = INVALID_HANDLE;
int hMacd = INVALID_HANDLE;
int hBands = INVALID_HANDLE;
int hStoch = INVALID_HANDLE;
int hAdx = INVALID_HANDLE;
int hCci = INVALID_HANDLE;
int hAtr = INVALID_HANDLE;
int hEmaHigher = INVALID_HANDLE;
int hIchimoku = INVALID_HANDLE;

datetime g_lastBar = 0;

struct StrategyVote
  {
   string            name;
   int               vote;     // +1 buy, -1 sell, 0 wait
   string            reason;
  };

//+------------------------------------------------------------------+
bool IsGoldSymbol()
  {
   string symbol = _Symbol;
   StringToUpper(symbol);
   return (StringFind(symbol, "XAU") >= 0 || StringFind(symbol, "GOLD") >= 0);
  }

//+------------------------------------------------------------------+
bool CopyOne(const int handle, const int buffer, const int start, const int count, double &out[])
  {
   ArraySetAsSeries(out, true);
   return (CopyBuffer(handle, buffer, start, count, out) == count);
  }

//+------------------------------------------------------------------+
void AddVote(StrategyVote &votes[], const string name, const int vote, const string reason)
  {
   int n = ArraySize(votes);
   ArrayResize(votes, n + 1);
   votes[n].name = name;
   votes[n].vote = vote;
   votes[n].reason = reason;
  }

//+------------------------------------------------------------------+
string VoteText(const int vote)
  {
   if(vote > 0) return "BUY";
   if(vote < 0) return "SELL";
   return "WAIT";
  }

//+------------------------------------------------------------------+
bool LoadMarket(MqlRates &rates[], double &emaFast[], double &emaSlow[], double &smaRegime[],
                double &rsi[], double &macdMain[], double &macdSignal[],
                double &bbUpper[], double &bbLower[],
                double &stochMain[], double &stochSignal[],
                double &adx[], double &plusDi[], double &minusDi[],
                double &cci[], double &atr[], double &emaHigher[],
                double &tenkan[], double &kijun[])
  {
   int needBars = 80;
   if(InpDonchianPeriod + 5 > needBars) needBars = InpDonchianPeriod + 5;
   if(InpRocPeriod + 5 > needBars) needBars = InpRocPeriod + 5;
   if(InpSmaRegime + 5 > needBars) needBars = InpSmaRegime + 5;

   ArraySetAsSeries(rates, true);
   if(CopyRates(_Symbol, InpSignalTF, 0, needBars, rates) < needBars)
      return false;

   if(!CopyOne(hEmaFast, 0, 0, 5, emaFast)) return false;
   if(!CopyOne(hEmaSlow, 0, 0, 5, emaSlow)) return false;
   if(!CopyOne(hSmaRegime, 0, 0, 3, smaRegime)) return false;
   if(!CopyOne(hRsi, 0, 0, 5, rsi)) return false;
   if(!CopyOne(hMacd, 0, 0, 5, macdMain)) return false;
   if(!CopyOne(hMacd, 1, 0, 5, macdSignal)) return false;
   if(!CopyOne(hBands, 1, 0, 5, bbUpper)) return false;
   if(!CopyOne(hBands, 2, 0, 5, bbLower)) return false;
   if(!CopyOne(hStoch, 0, 0, 5, stochMain)) return false;
   if(!CopyOne(hStoch, 1, 0, 5, stochSignal)) return false;
   if(!CopyOne(hAdx, 0, 0, 5, adx)) return false;
   if(!CopyOne(hAdx, 1, 0, 5, plusDi)) return false;
   if(!CopyOne(hAdx, 2, 0, 5, minusDi)) return false;
   if(!CopyOne(hCci, 0, 0, 5, cci)) return false;
   if(!CopyOne(hAtr, 0, 0, 5, atr)) return false;
   if(!CopyOne(hEmaHigher, 0, 0, 3, emaHigher)) return false;
   if(!CopyOne(hIchimoku, 0, 0, 3, tenkan)) return false;
   if(!CopyOne(hIchimoku, 1, 0, 3, kijun)) return false;
   return true;
  }

//+------------------------------------------------------------------+
void AnalyzeStrategies(StrategyVote &votes[])
  {
   ArrayResize(votes, 0);

   MqlRates rates[];
   double emaFast[], emaSlow[], smaRegime[], rsi[], macdMain[], macdSignal[];
   double bbUpper[], bbLower[], stochMain[], stochSignal[];
   double adx[], plusDi[], minusDi[], cci[], atr[], emaHigher[], tenkan[], kijun[];

   if(!LoadMarket(rates, emaFast, emaSlow, smaRegime, rsi, macdMain, macdSignal,
                  bbUpper, bbLower, stochMain, stochSignal,
                  adx, plusDi, minusDi, cci, atr, emaHigher, tenkan, kijun))
     {
      AddVote(votes, "Data", 0, "Waiting for enough XAUUSD history");
      return;
     }

   double close1 = rates[1].close;
   double close2 = rates[2].close;
   double high1 = rates[1].high;
   double low1 = rates[1].low;

   // 1. EMA trend
   if(emaFast[1] > emaSlow[1] && close1 > emaFast[1])
      AddVote(votes, "EMA trend", 1, "Price is above EMA20 and EMA20 is above EMA50");
   else if(emaFast[1] < emaSlow[1] && close1 < emaFast[1])
      AddVote(votes, "EMA trend", -1, "Price is below EMA20 and EMA20 is below EMA50");
   else
      AddVote(votes, "EMA trend", 0, "EMA stack is mixed");

   // 2. 200 SMA regime
   if(close1 > smaRegime[1])
      AddVote(votes, "SMA 200 regime", 1, "Price is above the 200 SMA");
   else if(close1 < smaRegime[1])
      AddVote(votes, "SMA 200 regime", -1, "Price is below the 200 SMA");
   else
      AddVote(votes, "SMA 200 regime", 0, "Price is sitting on the 200 SMA");

   // 3. RSI mean reversion
   if(rsi[1] < 30.0)
      AddVote(votes, "RSI reversion", 1, "RSI is oversold below 30");
   else if(rsi[1] > 70.0)
      AddVote(votes, "RSI reversion", -1, "RSI is overbought above 70");
   else
      AddVote(votes, "RSI reversion", 0, "RSI is not stretched");

   // 4. RSI momentum
   if(rsi[1] > 55.0 && rsi[1] > rsi[2])
      AddVote(votes, "RSI momentum", 1, "RSI is rising above 55");
   else if(rsi[1] < 45.0 && rsi[1] < rsi[2])
      AddVote(votes, "RSI momentum", -1, "RSI is falling below 45");
   else
      AddVote(votes, "RSI momentum", 0, "RSI momentum is flat");

   // 5. MACD cross
   if(macdMain[2] <= macdSignal[2] && macdMain[1] > macdSignal[1])
      AddVote(votes, "MACD cross", 1, "MACD crossed above its signal line");
   else if(macdMain[2] >= macdSignal[2] && macdMain[1] < macdSignal[1])
      AddVote(votes, "MACD cross", -1, "MACD crossed below its signal line");
   else if(macdMain[1] > macdSignal[1])
      AddVote(votes, "MACD cross", 1, "MACD is holding above the signal line");
   else if(macdMain[1] < macdSignal[1])
      AddVote(votes, "MACD cross", -1, "MACD is holding below the signal line");
   else
      AddVote(votes, "MACD cross", 0, "MACD is flat against the signal line");

   // 6. MACD histogram impulse
   double hist1 = macdMain[1] - macdSignal[1];
   double hist2 = macdMain[2] - macdSignal[2];
   if(hist1 > 0.0 && hist1 > hist2)
      AddVote(votes, "MACD impulse", 1, "MACD histogram is positive and expanding");
   else if(hist1 < 0.0 && hist1 < hist2)
      AddVote(votes, "MACD impulse", -1, "MACD histogram is negative and expanding");
   else
      AddVote(votes, "MACD impulse", 0, "MACD histogram is fading");

   // 7. Bollinger reversion
   if(close1 < bbLower[1])
      AddVote(votes, "Bollinger reversion", 1, "Close is below the lower Bollinger Band");
   else if(close1 > bbUpper[1])
      AddVote(votes, "Bollinger reversion", -1, "Close is above the upper Bollinger Band");
   else
      AddVote(votes, "Bollinger reversion", 0, "Price is inside the Bollinger Bands");

   // 8. Bollinger squeeze breakout
   double width2 = bbUpper[2] - bbLower[2];
   double width5 = bbUpper[4] - bbLower[4];
   bool squeezed = (width2 < width5 * 0.75);
   if(squeezed && close1 > bbUpper[1])
      AddVote(votes, "Squeeze breakout", 1, "Bands were tight and price broke the upper band");
   else if(squeezed && close1 < bbLower[1])
      AddVote(votes, "Squeeze breakout", -1, "Bands were tight and price broke the lower band");
   else
      AddVote(votes, "Squeeze breakout", 0, "No squeeze breakout on the last closed bar");

   // 9. Stochastic
   if(stochMain[2] <= stochSignal[2] && stochMain[1] > stochSignal[1] && stochMain[1] < 30.0)
      AddVote(votes, "Stochastic", 1, "Stochastic crossed up from oversold");
   else if(stochMain[2] >= stochSignal[2] && stochMain[1] < stochSignal[1] && stochMain[1] > 70.0)
      AddVote(votes, "Stochastic", -1, "Stochastic crossed down from overbought");
   else if(stochMain[1] > stochSignal[1] && stochMain[1] > 50.0)
      AddVote(votes, "Stochastic", 1, "Stochastic is above its signal and above 50");
   else if(stochMain[1] < stochSignal[1] && stochMain[1] < 50.0)
      AddVote(votes, "Stochastic", -1, "Stochastic is below its signal and below 50");
   else
      AddVote(votes, "Stochastic", 0, "Stochastic has no clean edge");

   // 10. ADX / DI trend
   if(adx[1] >= 22.0 && plusDi[1] > minusDi[1])
      AddVote(votes, "ADX trend", 1, "ADX shows a trend and +DI is above -DI");
   else if(adx[1] >= 22.0 && minusDi[1] > plusDi[1])
      AddVote(votes, "ADX trend", -1, "ADX shows a trend and -DI is above +DI");
   else
      AddVote(votes, "ADX trend", 0, "ADX is too weak to trust a trend");

   // 11. CCI
   if(cci[1] < -100.0)
      AddVote(votes, "CCI", 1, "CCI is below -100");
   else if(cci[1] > 100.0)
      AddVote(votes, "CCI", -1, "CCI is above +100");
   else if(cci[1] > 0.0 && cci[1] > cci[2])
      AddVote(votes, "CCI", 1, "CCI is positive and rising");
   else if(cci[1] < 0.0 && cci[1] < cci[2])
      AddVote(votes, "CCI", -1, "CCI is negative and falling");
   else
      AddVote(votes, "CCI", 0, "CCI is near zero");

   // 12. Donchian breakout
   double donHigh = rates[2].high;
   double donLow = rates[2].low;
   for(int i = 2; i <= InpDonchianPeriod + 1; i++)
     {
      if(rates[i].high > donHigh) donHigh = rates[i].high;
      if(rates[i].low < donLow) donLow = rates[i].low;
     }
   if(close1 > donHigh)
      AddVote(votes, "Donchian breakout", 1, "Close broke the 20-bar high");
   else if(close1 < donLow)
      AddVote(votes, "Donchian breakout", -1, "Close broke the 20-bar low");
   else
      AddVote(votes, "Donchian breakout", 0, "Price is inside the 20-bar range");

   // 13. Rate of change
   double roc = 0.0;
   if(rates[1 + InpRocPeriod].close != 0.0)
      roc = (close1 - rates[1 + InpRocPeriod].close) / rates[1 + InpRocPeriod].close * 100.0;
   if(roc > 0.35)
      AddVote(votes, "Momentum ROC", 1, "10-bar rate of change is positive");
   else if(roc < -0.35)
      AddVote(votes, "Momentum ROC", -1, "10-bar rate of change is negative");
   else
      AddVote(votes, "Momentum ROC", 0, "Rate of change is small");

   // 14. Ichimoku tenkan / kijun
   if(tenkan[1] > kijun[1] && close1 > kijun[1])
      AddVote(votes, "Ichimoku", 1, "Tenkan is above Kijun and price is above Kijun");
   else if(tenkan[1] < kijun[1] && close1 < kijun[1])
      AddVote(votes, "Ichimoku", -1, "Tenkan is below Kijun and price is below Kijun");
   else
      AddVote(votes, "Ichimoku", 0, "Ichimoku lines are mixed");

   // 15. Higher timeframe EMA
   double higherClose = iClose(_Symbol, InpHigherTF, 1);
   if(higherClose <= 0.0 || emaHigher[1] <= 0.0)
      AddVote(votes, "Higher TF trend", 0, "Higher timeframe history is not ready");
   else if(higherClose > emaHigher[1])
      AddVote(votes, "Higher TF trend", 1, "Higher timeframe close is above its EMA50");
   else if(higherClose < emaHigher[1])
      AddVote(votes, "Higher TF trend", -1, "Higher timeframe close is below its EMA50");
   else
      AddVote(votes, "Higher TF trend", 0, "Higher timeframe is undecided");

   // 16. ATR expansion with candle direction
   if(atr[1] > atr[3] * 1.15 && close1 > close2 && close1 > rates[1].open)
      AddVote(votes, "ATR expansion", 1, "Volatility expanded on a bullish bar");
   else if(atr[1] > atr[3] * 1.15 && close1 < close2 && close1 < rates[1].open)
      AddVote(votes, "ATR expansion", -1, "Volatility expanded on a bearish bar");
   else
      AddVote(votes, "ATR expansion", 0, "No volatility expansion with direction");

   // 17. Previous day high / low
   double prevHigh = iHigh(_Symbol, PERIOD_D1, 1);
   double prevLow = iLow(_Symbol, PERIOD_D1, 1);
   if(prevHigh <= 0.0 || prevLow <= 0.0)
      AddVote(votes, "Daily break", 0, "Daily history is not ready");
   else if(close1 > prevHigh)
      AddVote(votes, "Daily break", 1, "Price closed above yesterday's high");
   else if(close1 < prevLow)
      AddVote(votes, "Daily break", -1, "Price closed below yesterday's low");
   else if(low1 <= prevLow && close1 > prevLow)
      AddVote(votes, "Daily break", 1, "Price rejected yesterday's low");
   else if(high1 >= prevHigh && close1 < prevHigh)
      AddVote(votes, "Daily break", -1, "Price rejected yesterday's high");
   else
      AddVote(votes, "Daily break", 0, "Price is inside yesterday's range");

   // 18. Pullback in trend
   if(emaFast[1] > emaSlow[1] && close1 < emaFast[1] && close1 > emaSlow[1] && rsi[1] < 45.0)
      AddVote(votes, "Trend pullback", 1, "Uptrend pullback toward EMA50 with soft RSI");
   else if(emaFast[1] < emaSlow[1] && close1 > emaFast[1] && close1 < emaSlow[1] && rsi[1] > 55.0)
      AddVote(votes, "Trend pullback", -1, "Downtrend pullback toward EMA50 with firm RSI");
   else
      AddVote(votes, "Trend pullback", 0, "No clean pullback entry");
  }

//+------------------------------------------------------------------+
void Tally(const StrategyVote &votes[], int &buyVotes, int &sellVotes, int &waitVotes, int &score)
  {
   buyVotes = 0;
   sellVotes = 0;
   waitVotes = 0;
   for(int i = 0; i < ArraySize(votes); i++)
     {
      if(votes[i].vote > 0) buyVotes++;
      else if(votes[i].vote < 0) sellVotes++;
      else waitVotes++;
     }
   score = buyVotes - sellVotes;
  }

//+------------------------------------------------------------------+
string ConsensusText(const int buyVotes, const int sellVotes, const int score)
  {
   if(buyVotes >= InpMinVotes && score >= 3) return "BUY";
   if(sellVotes >= InpMinVotes && score <= -3) return "SELL";
   return "WAIT";
  }

//+------------------------------------------------------------------+
void DrawBoard(const StrategyVote &votes[], const int buyVotes, const int sellVotes,
               const int waitVotes, const int score, const string consensus)
  {
   if(!InpShowComment)
     {
      Comment("");
      return;
     }

   string text = "XAUUSD multi-strategy analyzer\n";
   text += "Symbol: " + _Symbol + "   TF: " + EnumToString(InpSignalTF) + "\n";
   text += "Consensus: " + consensus + "   score " + IntegerToString(score) +
           "   BUY " + IntegerToString(buyVotes) +
           " / SELL " + IntegerToString(sellVotes) +
           " / WAIT " + IntegerToString(waitVotes) + "\n";
   text += "Trading: " + (InpEnableTrading ? "ON" : "OFF (analysis only)") + "\n";
   text += "----------------------------------------\n";

   for(int i = 0; i < ArraySize(votes); i++)
     {
      text += VoteText(votes[i].vote) + "  " + votes[i].name + "  -  " + votes[i].reason + "\n";
     }

   text += "----------------------------------------\n";
   text += "Educational analysis. Not financial advice.";
   Comment(text);
  }

//+------------------------------------------------------------------+
bool HasOpenPosition()
  {
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) == _Symbol &&
         PositionGetInteger(POSITION_MAGIC) == InpMagic)
         return true;
     }
   return false;
  }

//+------------------------------------------------------------------+
void MaybeTrade(const string consensus)
  {
   if(!InpEnableTrading) return;
   if(consensus != "BUY" && consensus != "SELL") return;
   if(HasOpenPosition()) return;

   double atr[];
   if(!CopyOne(hAtr, 0, 1, 1, atr) || atr[0] <= 0.0) return;

   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   int digits = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   double point = SymbolInfoDouble(_Symbol, SYMBOL_POINT);
   int stopsLevel = (int)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL);
   double minStop = stopsLevel * point;
   double slDist = MathMax(atr[0] * InpAtrSlMult, minStop);
   double tpDist = MathMax(atr[0] * InpAtrTpMult, minStop);

   double minLot = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxLot = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double stepLot = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   double lots = InpLots;
   if(stepLot > 0.0)
      lots = MathFloor(lots / stepLot) * stepLot;
   if(lots < minLot) lots = minLot;
   if(lots > maxLot) lots = maxLot;
   lots = NormalizeDouble(lots, 2);

   if(consensus == "BUY")
     {
      double sl = NormalizeDouble(ask - slDist, digits);
      double tp = NormalizeDouble(ask + tpDist, digits);
      if(!trade.Buy(lots, _Symbol, ask, sl, tp, "XAUUSD multi-strategy buy"))
         Print("Buy failed: ", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
     }
   else
     {
      double sl = NormalizeDouble(bid + slDist, digits);
      double tp = NormalizeDouble(bid - tpDist, digits);
      if(!trade.Sell(lots, _Symbol, bid, sl, tp, "XAUUSD multi-strategy sell"))
         Print("Sell failed: ", trade.ResultRetcode(), " ", trade.ResultRetcodeDescription());
     }
  }

//+------------------------------------------------------------------+
int OnInit()
  {
   if(InpGoldOnly && !IsGoldSymbol())
     {
      Print("Attach this EA to an XAUUSD / gold chart. Current symbol: ", _Symbol);
      return INIT_FAILED;
     }

   trade.SetExpertMagicNumber(InpMagic);
   trade.SetDeviationInPoints(InpDeviationPoints);

   hEmaFast   = iMA(_Symbol, InpSignalTF, InpEmaFast, 0, MODE_EMA, PRICE_CLOSE);
   hEmaSlow   = iMA(_Symbol, InpSignalTF, InpEmaSlow, 0, MODE_EMA, PRICE_CLOSE);
   hSmaRegime = iMA(_Symbol, InpSignalTF, InpSmaRegime, 0, MODE_SMA, PRICE_CLOSE);
   hRsi       = iRSI(_Symbol, InpSignalTF, InpRsiPeriod, PRICE_CLOSE);
   hMacd      = iMACD(_Symbol, InpSignalTF, InpMacdFast, InpMacdSlow, InpMacdSignal, PRICE_CLOSE);
   hBands     = iBands(_Symbol, InpSignalTF, InpBbPeriod, 0, InpBbDev, PRICE_CLOSE);
   hStoch     = iStochastic(_Symbol, InpSignalTF, InpStochK, InpStochD, InpStochSlow, MODE_SMA, STO_LOWHIGH);
   hAdx       = iADX(_Symbol, InpSignalTF, InpAdxPeriod);
   hCci       = iCCI(_Symbol, InpSignalTF, InpCciPeriod, PRICE_TYPICAL);
   hAtr       = iATR(_Symbol, InpSignalTF, InpAtrPeriod);
   hEmaHigher = iMA(_Symbol, InpHigherTF, InpEmaSlow, 0, MODE_EMA, PRICE_CLOSE);
   hIchimoku  = iIchimoku(_Symbol, InpSignalTF, 9, 26, 52);

   if(hEmaFast == INVALID_HANDLE || hEmaSlow == INVALID_HANDLE || hSmaRegime == INVALID_HANDLE ||
      hRsi == INVALID_HANDLE || hMacd == INVALID_HANDLE || hBands == INVALID_HANDLE ||
      hStoch == INVALID_HANDLE || hAdx == INVALID_HANDLE || hCci == INVALID_HANDLE ||
      hAtr == INVALID_HANDLE || hEmaHigher == INVALID_HANDLE || hIchimoku == INVALID_HANDLE)
     {
      Print("Failed to create indicator handles. Error: ", GetLastError());
      return INIT_FAILED;
     }

   Print("XAUUSD multi-strategy analyzer started. Trading is ", InpEnableTrading ? "ON" : "OFF");
   return INIT_SUCCEEDED;
  }

//+------------------------------------------------------------------+
void OnDeinit(const int reason)
  {
   IndicatorRelease(hEmaFast);
   IndicatorRelease(hEmaSlow);
   IndicatorRelease(hSmaRegime);
   IndicatorRelease(hRsi);
   IndicatorRelease(hMacd);
   IndicatorRelease(hBands);
   IndicatorRelease(hStoch);
   IndicatorRelease(hAdx);
   IndicatorRelease(hCci);
   IndicatorRelease(hAtr);
   IndicatorRelease(hEmaHigher);
   IndicatorRelease(hIchimoku);
   Comment("");
  }

//+------------------------------------------------------------------+
void OnTick()
  {
   StrategyVote votes[];
   AnalyzeStrategies(votes);

   int buyVotes = 0, sellVotes = 0, waitVotes = 0, score = 0;
   Tally(votes, buyVotes, sellVotes, waitVotes, score);
   string consensus = ConsensusText(buyVotes, sellVotes, score);
   DrawBoard(votes, buyVotes, sellVotes, waitVotes, score, consensus);

   datetime barTime = iTime(_Symbol, InpSignalTF, 0);
   if(barTime == 0 || barTime == g_lastBar)
      return;

   bool firstBar = (g_lastBar == 0);
   g_lastBar = barTime;
   if(firstBar)
      return;

   Print("XAUUSD consensus ", consensus, " score ", score,
         " BUY ", buyVotes, " SELL ", sellVotes, " WAIT ", waitVotes);
   MaybeTrade(consensus);
  }
//+------------------------------------------------------------------+
