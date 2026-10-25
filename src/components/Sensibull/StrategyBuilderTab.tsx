import React, { useState, useMemo, useEffect } from 'react';
import {
  StrategyLeg,
  generateStrategyPayoff,
  calculateStrategyMetrics,
  generateOptionChain,
  getStrikeStep,
  getExpiryCodeForSymbol,
} from '../../utils/payoffEngine';
import { FNO_STOCKS, INDICES_META } from '../../utils/fnoStocks';
import { PayoffChart } from './PayoffChart';
import {
  Plus,
  Trash2,
  Layers,
  ArrowRight,
  RotateCcw,
  Search,
  CheckSquare,
  Square,
  HelpCircle,
  Sliders,
  ChevronDown,
  Info,
  Settings,
  X,
  Calendar,
  Check,
} from 'lucide-react';

interface StrategyBuilderTabProps {
  initialLegs?: StrategyLeg[];
  availableQuotes: Record<string, any>;
  onExecuteTrades: (legsToExecute: StrategyLeg[], groupTitle?: string) => void;
  onNavigateToPositions?: () => void;
}

// Fallbacks for India: Stocks are MONTHLY ONLY; Indices have weekly + monthly
const DEFAULT_STOCK_EXPIRIES = ['27 Oct', '26 Nov', '31 Dec'];
const DEFAULT_INDEX_EXPIRIES = ['24 Oct', '31 Oct', '07 Nov', '28 Nov', '26 Dec'];

export const StrategyBuilderTab: React.FC<StrategyBuilderTabProps> = ({
  initialLegs = [],
  availableQuotes,
  onExecuteTrades,
  onNavigateToPositions,
}) => {
  const [selectedUnderlying, setSelectedUnderlying] = useState<string>('HAL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [isOptionChainDrawerOpen, setIsOptionChainDrawerOpen] = useState<boolean>(false);

  // Active Strategy Legs
  const [legs, setLegs] = useState<StrategyLeg[]>(() => {
    if (initialLegs && initialLegs.length > 0) return initialLegs;
    // Default initial Bear Call Spread on HAL (matching user's exact Sensibull screenshot)
    return [
      {
        id: 'LEG-HAL-4800-CE-SELL',
        symbol: 'HAL 27OCT 4800 CE',
        underlying: 'HAL',
        strike: 4800,
        optionType: 'CE',
        transactionType: 'SELL',
        quantity: 150,
        lotSize: 150,
        price: 22.00,
        currentPrice: 22.00,
        expiry: '27 Oct',
        isExistingPosition: false,
      },
      {
        id: 'LEG-HAL-4900-CE-BUY',
        symbol: 'HAL 27OCT 4900 CE',
        underlying: 'HAL',
        strike: 4900,
        optionType: 'CE',
        transactionType: 'BUY',
        quantity: 150,
        lotSize: 150,
        price: 8.40,
        currentPrice: 8.40,
        expiry: '27 Oct',
        isExistingPosition: false,
      },
    ];
  });

  const [availableExpiries, setAvailableExpiries] = useState<string[]>(DEFAULT_STOCK_EXPIRIES);
  const [selectedExpiry, setSelectedExpiry] = useState<string>('27 Oct');
  const [targetDaysElapsed, setTargetDaysElapsed] = useState<number>(0);

  // Is the current underlying an index or a stock?
  const isCurrentIndex = useMemo(() => {
    return Boolean(INDICES_META[selectedUnderlying.toUpperCase()]);
  }, [selectedUnderlying]);

  // Underlying metadata
  const underlyingMeta = useMemo(() => {
    const upper = selectedUnderlying.toUpperCase();
    if (INDICES_META[upper]) {
      const idx = INDICES_META[upper];
      return { symbol: idx.symbol, name: idx.name, lotSize: idx.lotSize, defaultSpot: idx.basePrice, isIndex: true };
    }
    const foundStock = FNO_STOCKS.find(s => s.symbol.toUpperCase() === upper);
    if (foundStock) {
      return { symbol: foundStock.symbol, name: foundStock.name || foundStock.symbol, lotSize: foundStock.lotSize, defaultSpot: foundStock.basePrice || 4725, isIndex: false };
    }
    return { symbol: upper, name: upper, lotSize: 150, defaultSpot: 4725, isIndex: false };
  }, [selectedUnderlying]);

  // Fetch real dynamic expiries from backend for this underlying
  useEffect(() => {
    let isCancelled = false;

    // Immediately set appropriate clean fallback (Monthly for stocks, Weekly for indices)
    const fallback = isCurrentIndex ? DEFAULT_INDEX_EXPIRIES : DEFAULT_STOCK_EXPIRIES;
    setAvailableExpiries(fallback);
    setSelectedExpiry(fallback[0]);

    // Fetch live from backend
    fetch(`/api/instruments/expiries?symbol=${encodeURIComponent(selectedUnderlying)}`)
      .then(res => {
        if (!res.ok) throw new Error('Failed to fetch expiries');
        return res.json();
      })
      .then(data => {
        if (!isCancelled && data.expiries && data.expiries.length > 0) {
          setAvailableExpiries(data.expiries);
          if (!data.expiries.includes(selectedExpiry)) {
            setSelectedExpiry(data.expiries[0]);
          }
        }
      })
      .catch(() => {
        // Fallback already set cleanly
      });

    return () => {
      isCancelled = true;
    };
  }, [selectedUnderlying, isCurrentIndex]);

  // Sync initial legs if passed from parent
  useEffect(() => {
    if (initialLegs && initialLegs.length > 0) {
      setLegs(initialLegs);
      if (initialLegs[0]?.underlying) {
        setSelectedUnderlying(initialLegs[0].underlying);
      }
      if (initialLegs[0]?.expiry) {
        setSelectedExpiry(initialLegs[0].expiry);
      }
    }
  }, [initialLegs]);

  // Current spot price from live quotes or fallback default
  const { spotPrice, changePercent } = useMemo(() => {
    const quote = availableQuotes[selectedUnderlying] || availableQuotes[`${selectedUnderlying}-EQ`];
    if (quote && (quote.last_price || quote.ltp)) {
      const price = Number(quote.last_price || quote.ltp);
      const chg = quote.change_percent !== undefined ? Number(quote.change_percent) : -3.08;
      return { spotPrice: price, changePercent: chg };
    }
    return { spotPrice: underlyingMeta.defaultSpot, changePercent: -3.08 };
  }, [selectedUnderlying, availableQuotes, underlyingMeta]);

  // Option Chain Rows
  const optionChainRows = useMemo(() => {
    return generateOptionChain(
      selectedUnderlying,
      spotPrice,
      selectedExpiry,
      availableQuotes,
      13
    );
  }, [selectedUnderlying, spotPrice, selectedExpiry, availableQuotes]);

  // Toggle or Add Leg from Option Chain with instantaneous Payoff Update
  const handleToggleOptionChainLeg = (
    symbol: string,
    strike: number,
    optionType: 'CE' | 'PE',
    action: 'BUY' | 'SELL',
    price: number
  ) => {
    setLegs(prev => {
      const existingIdx = prev.findIndex(
        l => l.strike === strike && l.optionType === optionType
      );

      if (existingIdx >= 0) {
        const existing = prev[existingIdx];
        if (existing.transactionType === action) {
          // Clicking same action removes the leg
          return prev.filter((_, idx) => idx !== existingIdx);
        } else {
          // Toggle to opposite action (BUY <-> SELL)
          return prev.map((l, idx) =>
            idx === existingIdx ? { ...l, transactionType: action } : l
          );
        }
      }

      // Add new leg
      const newLeg: StrategyLeg = {
        id: `LEG-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        symbol,
        underlying: selectedUnderlying,
        strike,
        optionType,
        transactionType: action,
        quantity: underlyingMeta.lotSize,
        lotSize: underlyingMeta.lotSize,
        price,
        currentPrice: price,
        expiry: selectedExpiry,
        isExistingPosition: false,
      };

      return [...prev, newLeg];
    });
  };

  // Remove leg
  const handleRemoveLeg = (id: string) => {
    setLegs(prev => prev.filter(l => l.id !== id));
  };

  // Shift strike of single leg
  const handleShiftStrike = (id: string, deltaSteps: number) => {
    const step = getStrikeStep(selectedUnderlying);
    setLegs(prev =>
      prev.map(leg => {
        if (leg.id !== id) return leg;
        const newStrike = leg.strike + deltaSteps * step;
        const expCode = getExpiryCodeForSymbol(leg.expiry);
        const newSymbol = `${selectedUnderlying} ${expCode} ${newStrike} ${leg.optionType}`;
        const newQuote = availableQuotes[newSymbol] || {};
        const newPrice = newQuote.last_price || newQuote.ltp || leg.price;
        return {
          ...leg,
          strike: newStrike,
          symbol: newSymbol,
          price: newPrice,
          currentPrice: newPrice,
        };
      })
    );
  };

  // Global Shift: Moves ALL legs up/down simultaneously
  const handleGlobalShift = (deltaSteps: number) => {
    const step = getStrikeStep(selectedUnderlying);
    setLegs(prev =>
      prev.map(leg => {
        const newStrike = leg.strike + deltaSteps * step;
        const expCode = getExpiryCodeForSymbol(leg.expiry);
        const newSymbol = `${selectedUnderlying} ${expCode} ${newStrike} ${leg.optionType}`;
        const newQuote = availableQuotes[newSymbol] || {};
        const newPrice = newQuote.last_price || newQuote.ltp || leg.price;
        return {
          ...leg,
          strike: newStrike,
          symbol: newSymbol,
          price: newPrice,
          currentPrice: newPrice,
        };
      })
    );
  };

  // Global Width: Widens or narrows spread by shifting the outer leg
  const handleGlobalWidth = (deltaSteps: number) => {
    if (legs.length < 2) return;
    const step = getStrikeStep(selectedUnderlying);
    const sorted = [...legs].sort((a, b) => a.strike - b.strike);
    const outerLeg = sorted[sorted.length - 1];
    setLegs(prev =>
      prev.map(leg => {
        if (leg.id !== outerLeg.id) return leg;
        const newStrike = Math.max(sorted[0].strike + step, leg.strike + deltaSteps * step);
        const expCode = getExpiryCodeForSymbol(leg.expiry);
        const newSymbol = `${selectedUnderlying} ${expCode} ${newStrike} ${leg.optionType}`;
        const newQuote = availableQuotes[newSymbol] || {};
        const newPrice = newQuote.last_price || newQuote.ltp || leg.price;
        return {
          ...leg,
          strike: newStrike,
          symbol: newSymbol,
          price: newPrice,
          currentPrice: newPrice,
        };
      })
    );
  };

  // Toggle Buy/Sell action
  const handleToggleAction = (id: string) => {
    setLegs(prev =>
      prev.map(leg => {
        if (leg.id !== id) return leg;
        return {
          ...leg,
          transactionType: leg.transactionType === 'BUY' ? 'SELL' : 'BUY',
        };
      })
    );
  };

  // Change Option Type (CE / PE)
  const handleTypeChange = (id: string, newType: 'CE' | 'PE') => {
    setLegs(prev =>
      prev.map(leg => {
        if (leg.id !== id) return leg;
        const expCode = getExpiryCodeForSymbol(leg.expiry);
        const newSymbol = `${selectedUnderlying} ${expCode} ${leg.strike} ${newType}`;
        return {
          ...leg,
          optionType: newType,
          symbol: newSymbol,
        };
      })
    );
  };

  // Change Expiry of a Leg
  const handleLegExpiryChange = (id: string, newExpiry: string) => {
    setLegs(prev =>
      prev.map(leg => {
        if (leg.id !== id) return leg;
        const expCode = getExpiryCodeForSymbol(newExpiry);
        const newSymbol = `${selectedUnderlying} ${expCode} ${leg.strike} ${leg.optionType}`;
        return {
          ...leg,
          expiry: newExpiry,
          symbol: newSymbol,
        };
      })
    );
  };

  // Adjust Lots
  const handleLotChange = (id: string, lots: number) => {
    const safeLots = Math.max(1, lots);
    setLegs(prev =>
      prev.map(leg => {
        if (leg.id !== id) return leg;
        return {
          ...leg,
          quantity: safeLots * leg.lotSize,
        };
      })
    );
  };

  // Adjust Price
  const handlePriceChange = (id: string, newPrice: number) => {
    const safePrice = Math.max(0.05, newPrice);
    setLegs(prev =>
      prev.map(leg => {
        if (leg.id !== id) return leg;
        return {
          ...leg,
          price: safePrice,
          currentPrice: safePrice,
        };
      })
    );
  };

  // Filtered search list
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toUpperCase();
    const matches: { symbol: string; name: string; lotSize: number }[] = [];
    Object.keys(INDICES_META).forEach(sym => {
      if (sym.includes(q)) matches.push(INDICES_META[sym]);
    });
    FNO_STOCKS.forEach(s => {
      if (s.symbol.toUpperCase().includes(q) || (s.name && s.name.toUpperCase().includes(q))) {
        matches.push(s);
      }
    });
    return matches.slice(0, 10);
  }, [searchQuery]);

  // Strategy Metrics & Payoff Calculation (Updates Realtime)
  const metrics = useMemo(() => {
    return calculateStrategyMetrics(legs, spotPrice);
  }, [legs, spotPrice]);

  const activeStrikes = useMemo(() => {
    return legs.map(l => l.strike);
  }, [legs]);

  const payoffPoints = useMemo(() => {
    return generateStrategyPayoff(legs, spotPrice, 5, targetDaysElapsed, 0.10, 120);
  }, [legs, spotPrice, targetDaysElapsed]);

  const hasNewAdjustments = legs.some(l => !l.isExistingPosition);
  const hasExistingPositions = legs.some(l => l.isExistingPosition);

  // Execute trades
  const handleExecute = () => {
    const legsToTrade = hasExistingPositions
      ? legs.filter(l => !l.isExistingPosition)
      : legs;

    if (legsToTrade.length === 0) return;

    const groupTitle = `${selectedUnderlying} Setup (${legs.length} Legs)`;
    onExecuteTrades(legsToTrade, groupTitle);
  };

  return (
    <div className="space-y-3 max-w-[1440px] mx-auto pb-10 select-none">
      
      {/* 1. TOP BAR: Search & Live Price Bar */}
      <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-4">
        
        {/* Left: Search & Active Stock Display */}
        <div className="flex items-center gap-3">
          
          {/* Search Box with Autocomplete (Wider & User-Friendly) */}
          <div className="relative">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-300 hover:border-slate-400 focus-within:border-[#0284c7] focus-within:bg-white rounded-lg px-3 py-2 transition-all w-72 md:w-84 lg:w-96">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                placeholder="Search stock / index (e.g. HAL, RELIANCE, NIFTY)..."
                value={searchQuery}
                onFocus={() => setIsSearchOpen(true)}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs font-bold text-slate-900 bg-transparent outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setIsSearchOpen(false);
                  }}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Search Dropdown Results */}
            {isSearchOpen && searchResults.length > 0 && (
              <div className="absolute top-full left-0 mt-1 w-full bg-white rounded-xl shadow-xl border border-slate-200 py-1 z-50 max-h-64 overflow-y-auto divide-y divide-slate-100">
                {searchResults.map((item) => (
                  <button
                    key={item.symbol}
                    onClick={() => {
                      setSelectedUnderlying(item.symbol);
                      setSearchQuery('');
                      setIsSearchOpen(false);
                      const step = (item as any).strikeStep || getStrikeStep(item.symbol);
                      const itemSpot = (item as any).basePrice || (availableQuotes[item.symbol]?.ltp) || (availableQuotes[`${item.symbol}-EQ`]?.ltp) || 1000;
                      const base = Math.round(itemSpot / step) * step;
                      const isIdx = Boolean(INDICES_META[item.symbol.toUpperCase()]);
                      const defaultExp = isIdx ? '24 Oct' : '27 Oct';
                      setSelectedExpiry(defaultExp);
                      setLegs([
                        {
                          id: `LEG-${Date.now()}-1`,
                          symbol: `${item.symbol} 27OCT ${base} CE`,
                          underlying: item.symbol,
                          strike: base,
                          optionType: 'CE',
                          transactionType: 'SELL',
                          quantity: item.lotSize,
                          lotSize: item.lotSize,
                          price: 22.0,
                          currentPrice: 22.0,
                          expiry: defaultExp,
                        },
                        {
                          id: `LEG-${Date.now()}-2`,
                          symbol: `${item.symbol} 27OCT ${base + step} CE`,
                          underlying: item.symbol,
                          strike: base + step,
                          optionType: 'CE',
                          transactionType: 'BUY',
                          quantity: item.lotSize,
                          lotSize: item.lotSize,
                          price: 8.4,
                          currentPrice: 8.4,
                          expiry: defaultExp,
                        },
                      ]);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-50 flex items-center justify-between text-xs cursor-pointer"
                  >
                    <div>
                      <span className="font-extrabold text-slate-900">{item.symbol}</span>
                      <span className="text-[10px] text-slate-500 ml-2">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-slate-500 font-semibold">
                        ₹{(item as any).basePrice ? (item as any).basePrice.toLocaleString('en-IN') : ''}
                      </span>
                      <span className="text-[10px] text-slate-600 font-bold bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                        Lot {item.lotSize}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Live Spot & Percentage Badge */}
          <div className="flex items-center gap-2 pl-3 border-l border-slate-200">
            <span className="text-sm font-black text-slate-900 tracking-tight">
              {selectedUnderlying}
            </span>
            <span className="text-sm font-black text-slate-900 tabular-nums">
              ₹{spotPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span
              className={`text-xs font-black tabular-nums px-1.5 py-0.5 rounded ${
                changePercent >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
              }`}
            >
              {changePercent >= 0 ? `+${changePercent.toFixed(2)}%` : `${changePercent.toFixed(2)}%`}
            </span>
            <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
              Lot {underlyingMeta.lotSize}
            </span>
          </div>

          {/* Top Bar Expiry Dropdown Switcher */}
          <div className="flex items-center gap-1.5 pl-3 border-l border-slate-200">
            <span className="text-xs font-bold text-slate-500">Expiry:</span>
            <select
              value={selectedExpiry}
              onChange={(e) => {
                const newExp = e.target.value;
                setSelectedExpiry(newExp);
                const expCode = getExpiryCodeForSymbol(newExp);
                setLegs(prev =>
                  prev.map(leg => ({
                    ...leg,
                    expiry: newExp,
                    symbol: `${selectedUnderlying} ${expCode} ${leg.strike} ${leg.optionType}`,
                  }))
                );
              }}
              className="bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-md px-2.5 py-1 text-xs font-bold text-slate-800 outline-none cursor-pointer"
            >
              {availableExpiries.map((exp) => (
                <option key={exp} value={exp}>
                  {exp}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Right Action: Toggle Option Chain Strike Picker */}
        <div>
          <button
            onClick={() => setIsOptionChainDrawerOpen(prev => !prev)}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-black rounded-lg shadow-xs transition-colors cursor-pointer ${
              isOptionChainDrawerOpen
                ? 'bg-slate-800 text-white hover:bg-slate-900'
                : 'bg-[#0284c7] hover:bg-[#0369a1] text-white'
            }`}
          >
            {isOptionChainDrawerOpen ? (
              <>
                <Check className="w-4 h-4" />
                <span>Done (Review & Trade)</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>+ Add Strike (Option Chain)</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 2. SUMMARY METRICS BAR (Updates Realtime as Strikes are Selected) */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-xs">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
          
          {/* Max Profit */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <span className="text-[10px] text-slate-500 font-bold block flex items-center gap-1">
              Max Profit <HelpCircle className="w-2.5 h-2.5 text-slate-400" />
            </span>
            <span className="text-sm font-black text-[#059669] tabular-nums mt-0.5 block">
              {metrics.maxProfitFormatted}
            </span>
          </div>

          {/* Max Loss */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <span className="text-[10px] text-slate-500 font-bold block flex items-center gap-1">
              Max Loss <HelpCircle className="w-2.5 h-2.5 text-slate-400" />
            </span>
            <span className="text-sm font-black text-rose-600 tabular-nums mt-0.5 block">
              {metrics.maxLossFormatted}
            </span>
          </div>

          {/* Breakeven */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <span className="text-[10px] text-slate-500 font-bold block flex items-center gap-1">
              Breakeven <HelpCircle className="w-2.5 h-2.5 text-slate-400" />
            </span>
            <span className="text-xs font-black text-slate-900 tabular-nums mt-0.5 block truncate" title={metrics.breakevenSummary}>
              {metrics.breakevenSummary}
            </span>
          </div>

          {/* POP */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <span className="text-[10px] text-slate-500 font-bold block flex items-center gap-1">
              POP <HelpCircle className="w-2.5 h-2.5 text-slate-400" />
            </span>
            <span className="text-xs font-black text-slate-800 tabular-nums mt-0.5 block">
              {metrics.pop}%
            </span>
          </div>

          {/* Reward / Risk */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <span className="text-[10px] text-slate-500 font-bold block flex items-center gap-1">
              Reward / Risk <HelpCircle className="w-2.5 h-2.5 text-slate-400" />
            </span>
            <span className="text-xs font-black text-slate-800 tabular-nums mt-0.5 block">
              {metrics.rewardRiskRatio !== null ? `1/x ${metrics.rewardRiskRatio}` : 'N/A'}
            </span>
          </div>

          {/* Funds Needed */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <span className="text-[10px] text-slate-500 font-bold block flex items-center gap-1">
              Funds Needed <HelpCircle className="w-2.5 h-2.5 text-slate-400" />
            </span>
            <span className="text-xs font-black text-slate-900 tabular-nums mt-0.5 block">
              ₹{metrics.fundsNeeded.toLocaleString('en-IN')}
            </span>
          </div>

          {/* Margin Needed */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <span className="text-[10px] text-slate-500 font-bold block flex items-center gap-1">
              Margin Needed <HelpCircle className="w-2.5 h-2.5 text-slate-400" />
            </span>
            <span className="text-xs font-black text-slate-900 tabular-nums mt-0.5 block">
              ₹{metrics.marginNeeded.toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      </div>

      {/* 3. MAIN WORKSPACE: Left Panel (Legs / Side-by-Side Option Chain) & Right Live Payoff Graph */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        
        {/* LEFT PANE (5 Cols): Side-by-Side Option Chain Drawer OR Active Legs Table */}
        <div className="lg:col-span-5 space-y-3">
          
          {isOptionChainDrawerOpen ? (
            /* --- INLINE OPTION CHAIN STRIKE PICKER (Sensibull Side-by-Side Style) --- */
            <div className="bg-white rounded-xl border border-slate-300 overflow-hidden shadow-md animate-in fade-in duration-150">
              
              {/* Option Chain Drawer Header */}
              <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-black text-xs text-slate-900">
                      {selectedUnderlying} Option Chain
                    </span>
                    <span className="text-[10px] font-bold text-slate-600 bg-slate-200 px-1.5 py-0.5 rounded">
                      Spot ₹{spotPrice.toFixed(0)}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-500">
                    Click +B / +S to pick strikes. Payoff updates live on right.
                  </span>
                </div>

                {/* Expiry Selector & Close */}
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1 bg-white border border-slate-300 rounded px-2 py-0.5 text-xs">
                    <Calendar className="w-3 h-3 text-slate-500" />
                    <select
                      value={selectedExpiry}
                      onChange={(e) => setSelectedExpiry(e.target.value)}
                      className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer"
                    >
                      {availableExpiries.map((exp) => (
                        <option key={exp} value={exp}>{exp}</option>
                      ))}
                    </select>
                  </div>

                  <button
                    onClick={() => setIsOptionChainDrawerOpen(false)}
                    className="p-1 text-slate-400 hover:text-slate-800 rounded transition-colors cursor-pointer"
                    title="Close and view legs"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Option Chain Table */}
              <div className="max-h-[380px] overflow-y-auto text-xs">
                <table className="w-full border-collapse">
                  <thead className="sticky top-0 bg-slate-100 z-10 border-b border-slate-300 text-[10px] font-black text-slate-600">
                    <tr>
                      <th className="py-1.5 px-2 text-left">CALL LTP</th>
                      <th className="py-1.5 px-1 text-center">CALL ACTION</th>
                      <th className="py-1.5 px-2 text-center bg-slate-200/80 text-slate-800">STRIKE</th>
                      <th className="py-1.5 px-1 text-center">PUT ACTION</th>
                      <th className="py-1.5 px-2 text-right">PUT LTP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {optionChainRows.map((r) => {
                      const isAtm = r.isAtm;

                      // Check if CE or PE is currently selected in legs
                      const activeCallLeg = legs.find(
                        l => l.strike === r.strike && l.optionType === 'CE'
                      );
                      const activePutLeg = legs.find(
                        l => l.strike === r.strike && l.optionType === 'PE'
                      );

                      return (
                        <tr
                          key={r.strike}
                          className={`hover:bg-sky-50/40 transition-colors ${
                            isAtm ? 'bg-amber-50/80 font-bold border-y border-amber-300' : ''
                          }`}
                        >
                          {/* Call LTP */}
                          <td className="py-1.5 px-2 text-left tabular-nums text-slate-800 font-bold text-xs">
                            ₹{r.callLtp.toFixed(1)}
                          </td>

                          {/* Call Actions (+B / +S) */}
                          <td className="py-1.5 px-1 text-center">
                            <div className="inline-flex gap-1 items-center">
                              <button
                                onClick={() =>
                                  handleToggleOptionChainLeg(r.callSymbol, r.strike, 'CE', 'BUY', r.callLtp)
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-black transition-colors cursor-pointer ${
                                  activeCallLeg && activeCallLeg.transactionType === 'BUY'
                                    ? 'bg-[#0284c7] text-white shadow-xs'
                                    : 'bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white border border-blue-200'
                                }`}
                                title="Buy Call"
                              >
                                {activeCallLeg && activeCallLeg.transactionType === 'BUY' ? '✓ B' : '+B'}
                              </button>
                              <button
                                onClick={() =>
                                  handleToggleOptionChainLeg(r.callSymbol, r.strike, 'CE', 'SELL', r.callLtp)
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-black transition-colors cursor-pointer ${
                                  activeCallLeg && activeCallLeg.transactionType === 'SELL'
                                    ? 'bg-red-500 text-white shadow-xs'
                                    : 'bg-red-50 text-red-700 hover:bg-red-600 hover:text-white border border-red-200'
                                }`}
                                title="Sell Call"
                              >
                                {activeCallLeg && activeCallLeg.transactionType === 'SELL' ? '✓ S' : '+S'}
                              </button>
                            </div>
                          </td>

                          {/* Strike (ATM Highlighted) */}
                          <td
                            className={`py-1.5 px-2 text-center tabular-nums text-xs font-black ${
                              isAtm ? 'bg-amber-100 text-amber-900' : 'bg-slate-100/60 text-slate-900'
                            }`}
                          >
                            {r.strike}
                            {isAtm && <span className="ml-0.5 text-[8.5px] text-amber-800 font-bold">ATM</span>}
                          </td>

                          {/* Put Actions (+B / +S) */}
                          <td className="py-1.5 px-1 text-center">
                            <div className="inline-flex gap-1 items-center">
                              <button
                                onClick={() =>
                                  handleToggleOptionChainLeg(r.putSymbol, r.strike, 'PE', 'BUY', r.putLtp)
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-black transition-colors cursor-pointer ${
                                  activePutLeg && activePutLeg.transactionType === 'BUY'
                                    ? 'bg-[#0284c7] text-white shadow-xs'
                                    : 'bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white border border-blue-200'
                                }`}
                                title="Buy Put"
                              >
                                {activePutLeg && activePutLeg.transactionType === 'BUY' ? '✓ B' : '+B'}
                              </button>
                              <button
                                onClick={() =>
                                  handleToggleOptionChainLeg(r.putSymbol, r.strike, 'PE', 'SELL', r.putLtp)
                                }
                                className={`px-2 py-0.5 rounded text-[10px] font-black transition-colors cursor-pointer ${
                                  activePutLeg && activePutLeg.transactionType === 'SELL'
                                    ? 'bg-red-500 text-white shadow-xs'
                                    : 'bg-red-50 text-red-700 hover:bg-red-600 hover:text-white border border-red-200'
                                }`}
                                title="Sell Put"
                              >
                                {activePutLeg && activePutLeg.transactionType === 'SELL' ? '✓ S' : '+S'}
                              </button>
                            </div>
                          </td>

                          {/* Put LTP */}
                          <td className="py-1.5 px-2 text-right tabular-nums text-slate-800 font-bold text-xs">
                            ₹{r.putLtp.toFixed(1)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Bottom Drawer Actions */}
              <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
                <div className="text-slate-700 font-bold">
                  <span>{legs.length} leg{legs.length === 1 ? '' : 's'} selected</span>
                </div>

                <div className="flex items-center gap-2">
                  {legs.length > 0 && (
                    <button
                      onClick={() => setLegs([])}
                      className="px-2.5 py-1 text-rose-600 hover:text-rose-800 font-bold text-xs transition-colors cursor-pointer"
                    >
                      Clear All
                    </button>
                  )}
                  <button
                    onClick={() => setIsOptionChainDrawerOpen(false)}
                    className="px-3.5 py-1.5 bg-[#0284c7] hover:bg-[#0369a1] text-white font-extrabold text-xs rounded-lg shadow-xs cursor-pointer transition-colors"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* --- ACTIVE STRATEGY LEGS TABLE WORKSPACE --- */
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              
              {/* Strategy Header */}
              <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckSquare className="w-4 h-4 text-[#0284c7]" />
                  <span className="font-black text-xs text-slate-900">
                    {metrics.displayTitle}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setLegs(prev => [...prev])}
                    className="text-[11px] font-bold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
                  >
                    Reset Prices
                  </button>
                  <button
                    onClick={() => setLegs([])}
                    className="text-[11px] font-bold text-rose-600 hover:text-rose-800 transition-colors cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              {/* Legs Table Column Headers */}
              <div className="grid grid-cols-12 text-[10px] font-black text-slate-500 uppercase bg-slate-100/80 px-3 py-1.5 border-b border-slate-200">
                <span className="col-span-1">B/S</span>
                <span className="col-span-2">Expiry</span>
                <span className="col-span-3 text-center">Strike</span>
                <span className="col-span-2 text-center">Type</span>
                <span className="col-span-2 text-center">Lots</span>
                <span className="col-span-2 text-right">Price</span>
              </div>

              {/* Legs Rows */}
              {legs.length === 0 ? (
                <div className="p-8 text-center text-slate-400 space-y-3">
                  <div className="w-10 h-10 bg-sky-50 text-[#0284c7] rounded-xl mx-auto flex items-center justify-center font-bold">
                    <Layers className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-800 text-sm">No Active Legs</h4>
                    <p className="text-xs text-slate-500 mt-1">
                      Click <strong>"+ Add Strike"</strong> to pick legs from option chain.
                    </p>
                  </div>
                  <button
                    onClick={() => setIsOptionChainDrawerOpen(true)}
                    className="px-4 py-1.5 bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
                  >
                    Open Option Chain
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[350px] overflow-y-auto">
                  {legs.map((leg) => {
                    const isBuy = leg.transactionType === 'BUY';
                    const lots = Math.max(1, Math.round(leg.quantity / leg.lotSize));

                    return (
                      <div
                        key={leg.id}
                        className="grid grid-cols-12 items-center px-3 py-2.5 hover:bg-slate-50/80 transition-colors text-xs"
                      >
                        {/* B/S Button */}
                        <div className="col-span-1">
                          <button
                            onClick={() => handleToggleAction(leg.id)}
                            className={`w-5 h-5 rounded text-[10px] font-black cursor-pointer flex items-center justify-center transition-all ${
                              isBuy
                                ? 'bg-[#0284c7] hover:bg-[#0369a1] text-white shadow-xs'
                                : 'bg-red-500 hover:bg-red-600 text-white shadow-xs'
                            }`}
                            title={`Click to switch to ${isBuy ? 'SELL' : 'BUY'}`}
                          >
                            {isBuy ? 'B' : 'S'}
                          </button>
                        </div>

                        {/* Expiry Dropdown */}
                        <div className="col-span-2">
                          <select
                            value={leg.expiry}
                            onChange={(e) => handleLegExpiryChange(leg.id, e.target.value)}
                            className="w-full text-[11px] font-bold text-slate-700 bg-transparent outline-none cursor-pointer"
                          >
                            {availableExpiries.map((exp) => (
                              <option key={exp} value={exp}>{exp}</option>
                            ))}
                          </select>
                        </div>

                        {/* Strike Stepper [-] Strike [+] */}
                        <div className="col-span-3 flex items-center justify-center gap-1">
                          <button
                            onClick={() => handleShiftStrike(leg.id, -1)}
                            className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs flex items-center justify-center cursor-pointer transition-colors"
                            title="Shift strike down"
                          >
                            -
                          </button>
                          <span className="font-extrabold text-slate-900 tabular-nums px-1">
                            {leg.strike}
                          </span>
                          <button
                            onClick={() => handleShiftStrike(leg.id, 1)}
                            className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs flex items-center justify-center cursor-pointer transition-colors"
                            title="Shift strike up"
                          >
                            +
                          </button>
                        </div>

                        {/* Option Type CE/PE */}
                        <div className="col-span-2 text-center">
                          <select
                            value={leg.optionType}
                            onChange={(e) => handleTypeChange(leg.id, e.target.value as 'CE' | 'PE')}
                            className="text-[11px] font-black text-slate-800 bg-transparent outline-none cursor-pointer"
                          >
                            <option value="CE">CE</option>
                            <option value="PE">PE</option>
                          </select>
                        </div>

                        {/* Lots */}
                        <div className="col-span-2 flex items-center justify-center">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={lots}
                            onChange={(e) => handleLotChange(leg.id, Number(e.target.value))}
                            className="w-10 text-center py-0.5 text-xs font-black border border-slate-200 rounded text-slate-800 outline-none"
                          />
                        </div>

                        {/* Price & Delete */}
                        <div className="col-span-2 flex items-center justify-end gap-1.5">
                          <input
                            type="number"
                            step={0.05}
                            value={leg.price}
                            onChange={(e) => handlePriceChange(leg.id, Number(e.target.value))}
                            className="w-12 text-right py-0.5 text-xs font-black text-slate-900 border border-transparent hover:border-slate-300 focus:border-[#0284c7] rounded outline-none"
                          />
                          <button
                            onClick={() => handleRemoveLeg(leg.id)}
                            className="text-slate-300 hover:text-rose-600 transition-colors cursor-pointer p-0.5"
                            title="Delete leg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Sensibull Adjusters Bar: Shift [-] [+], Width [-] [+], Price Get / Premium Get */}
              <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2.5">
                
                {/* Steppers */}
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  
                  {/* Shift */}
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-500 text-[11px]">Shift</span>
                    <div className="inline-flex rounded border border-slate-300 bg-white shadow-2xs overflow-hidden">
                      <button
                        onClick={() => handleGlobalShift(-1)}
                        className="px-2 py-0.5 hover:bg-slate-100 font-black cursor-pointer text-slate-700"
                        title="Shift all strikes down"
                      >
                        -
                      </button>
                      <button
                        onClick={() => handleGlobalShift(1)}
                        className="px-2 py-0.5 hover:bg-slate-100 font-black cursor-pointer text-slate-700 border-l border-slate-300"
                        title="Shift all strikes up"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Width */}
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-500 text-[11px]">Width</span>
                    <div className="inline-flex rounded border border-slate-300 bg-white shadow-2xs overflow-hidden">
                      <button
                        onClick={() => handleGlobalWidth(-1)}
                        className="px-2 py-0.5 hover:bg-slate-100 font-black cursor-pointer text-slate-700"
                        title="Narrow spread width"
                      >
                        -
                      </button>
                      <button
                        onClick={() => handleGlobalWidth(1)}
                        className="px-2 py-0.5 hover:bg-slate-100 font-black cursor-pointer text-slate-700 border-l border-slate-300"
                        title="Widen spread width"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Price Get / Premium Get */}
                  <div className="flex items-center gap-3 text-xs font-extrabold">
                    <span className="text-slate-700">
                      {metrics.isCredit ? 'Price Get ' : 'Price Pay '}
                      <strong className="text-slate-900">{metrics.priceGet}</strong>
                    </span>
                    <span className="text-slate-700">
                      {metrics.isCredit ? 'Premium Get ' : 'Premium Pay '}
                      <strong className="text-[#059669]">
                        ₹{Math.abs(metrics.netPremium).toLocaleString('en-IN')}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Action Buttons: Add/Edit & Trade All */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => setIsOptionChainDrawerOpen(true)}
                    className="flex-1 py-2 px-3 bg-white hover:bg-slate-100 border border-slate-300 font-bold text-xs text-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer text-center"
                  >
                    Add / Edit Strikes
                  </button>

                  <button
                    onClick={handleExecute}
                    disabled={legs.length === 0}
                    className="flex-1 py-2 px-3 bg-[#0284c7] hover:bg-[#0369a1] disabled:bg-slate-300 text-white font-extrabold text-xs rounded-lg shadow-xs transition-all cursor-pointer text-center active:scale-[0.99]"
                  >
                    Trade All (1-Click)
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT PANE (7 Cols): Realtime Updating Payoff Graph */}
        <div className="lg:col-span-7">
          <PayoffChart
            data={payoffPoints}
            currentSpot={spotPrice}
            daysToExpiry={5}
            targetDaysElapsed={targetDaysElapsed}
            onTargetDaysChange={setTargetDaysElapsed}
            projectedProfitAtSpot={metrics.projectedProfitAtSpot}
            strikes={activeStrikes}
            height={380}
          />
        </div>
      </div>
    </div>
  );
};
