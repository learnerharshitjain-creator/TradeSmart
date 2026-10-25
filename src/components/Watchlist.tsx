import React, { useState, useMemo, useEffect, useRef } from 'react';
import { MarketQuote, MarketSegment } from '../types/trading';
import { Search, Plus, Trash2, BarChart2, TrendingUp, TrendingDown, X, Filter } from 'lucide-react';
import { parseCustomFnoQueries } from '../utils/fnoStocks';

interface WatchlistProps {
  quotes: MarketQuote[];
  onOpenOrderModal: (quote: MarketQuote, side: 'BUY' | 'SELL') => void;
  onOpenDepthModal: (quote: MarketQuote) => void;
  onAddToWatchlist: (instrument: Omit<MarketQuote, 'ltp' | 'change' | 'pchange' | 'open' | 'high' | 'low' | 'close' | 'volume'>) => void;
  onRemoveFromWatchlist: (symbol: string) => void;
  allAvailableInstruments: Omit<MarketQuote, 'ltp' | 'change' | 'pchange' | 'open' | 'high' | 'low' | 'close' | 'volume'>[];
}

export const Watchlist: React.FC<WatchlistProps> = ({
  quotes,
  onOpenOrderModal,
  onOpenDepthModal,
  onAddToWatchlist,
  onRemoveFromWatchlist,
  allAvailableInstruments,
}) => {
  // Watchlist 1 vs Watchlist 2 active tab
  const [activeWatchlistTab, setActiveWatchlistTab] = useState<'1' | '2'>(() => {
    return (localStorage.getItem('tradesmart_active_wl_tab') as '1' | '2') || '1';
  });

  // Symbols assigned to Watchlist 2 (stored in localStorage)
  const [wl2Symbols, setWl2Symbols] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('tradesmart_wl2_symbols');
      return saved ? new Set(JSON.parse(saved)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });

  const saveWl2Symbols = (newSet: Set<string>) => {
    setWl2Symbols(newSet);
    localStorage.setItem('tradesmart_wl2_symbols', JSON.stringify(Array.from(newSet)));
  };

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showSearchResults, setShowSearchResults] = useState<boolean>(false);
  const [backendResults, setBackendResults] = useState<any[]>([]);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setShowSearchResults(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Asynchronously query live Angel One scrip master (81,000+ real F&O contracts and cash equities)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setBackendResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/instruments/search?q=${encodeURIComponent(q)}&limit=35`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.results)) {
            setBackendResults(data.results);
          }
        }
      } catch {
        // Fallback to local
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Search filter prioritizing real Angel One scrip master contracts
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toUpperCase().trim();
    const combined: any[] = [];

    // 1. PRIMARY: Real Angel One master contracts from backend search
    backendResults.forEach((b) => {
      combined.push({
        symbol: b.symbol,
        rawSymbol: b.rawSymbol || b.symbol,
        name: b.name || b.symbol,
        lotSize: b.lotSize || 1,
        type: b.type || 'FUT',
        exchange: b.exchange || 'NSE',
        segment: b.segment || 'NSE_FO',
        underlying: b.underlying || b.name,
        strike: b.strike,
        expiry: b.expiry,
        prevClose: b.prevClose || 1000.0,
      });
    });

    // 2. Custom parser matches
    const customMatches = parseCustomFnoQueries(searchQuery);
    customMatches.forEach((m) => {
      if (!combined.some((c) => c.symbol === m.symbol || (m.rawSymbol && c.rawSymbol === m.rawSymbol))) {
        combined.push(m);
      }
    });

    // 3. Local matches
    const localMatches = allAvailableInstruments
      .filter((inst) =>
        inst.symbol.toUpperCase().includes(q) ||
        (inst.name && inst.name.toUpperCase().includes(q)) ||
        inst.underlying.toUpperCase().includes(q)
      )
      .slice(0, 30);

    localMatches.forEach((m) => {
      if (!combined.some((c) => c.symbol === m.symbol)) {
        combined.push(m);
      }
    });

    return combined.slice(0, 50);
  }, [searchQuery, allAvailableInstruments, backendResults]);

  // Partition quotes into Watchlist 1 and Watchlist 2
  const wl1Quotes = useMemo(() => {
    return quotes.filter((q) => !wl2Symbols.has(q.symbol));
  }, [quotes, wl2Symbols]);

  const wl2Quotes = useMemo(() => {
    return quotes.filter((q) => wl2Symbols.has(q.symbol));
  }, [quotes, wl2Symbols]);

  const displayedQuotes = activeWatchlistTab === '1' ? wl1Quotes : wl2Quotes;

  // Existing symbols set with whitespace & rawSymbol normalization
  const currentSymbols = useMemo(() => {
    const set = new Set<string>();
    quotes.forEach((q) => {
      set.add(q.symbol);
      set.add(q.symbol.replace(/\s+/g, ''));
      if ((q as any).rawSymbol) set.add((q as any).rawSymbol);
    });
    return set;
  }, [quotes]);

  const handleSelectItem = (e: React.MouseEvent, item: any) => {
    e.preventDefault();
    e.stopPropagation();

    if (activeWatchlistTab === '2') {
      const next = new Set(wl2Symbols);
      next.add(item.symbol);
      saveWl2Symbols(next);
    } else {
      if (wl2Symbols.has(item.symbol)) {
        const next = new Set(wl2Symbols);
        next.delete(item.symbol);
        saveWl2Symbols(next);
      }
    }

    onAddToWatchlist(item);
    setSearchQuery('');
    setShowSearchResults(false);
  };

  const handleRemoveItem = (symbol: string) => {
    if (wl2Symbols.has(symbol)) {
      const next = new Set(wl2Symbols);
      next.delete(symbol);
      saveWl2Symbols(next);
    }
    onRemoveFromWatchlist(symbol);
  };

  return (
    <div className="flex flex-col h-full bg-white select-none w-full">
      
      {/* Search Input Bar */}
      <div className="p-3 border-b border-[#f1f5f9] relative" ref={searchContainerRef}>
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-[#94a3b8] absolute left-3 pointer-events-none" />
          <input
            type="text"
            placeholder="Search NIFTY, BANKNIFTY, Options, 210+ Stocks (e.g. 23150 CE, HAL, RELIANCE)..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowSearchResults(true);
            }}
            onFocus={() => setShowSearchResults(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchResults.length > 0) {
                e.preventDefault();
                handleSelectItem(e as any, searchResults[0]);
              } else if (e.key === 'Escape') {
                setShowSearchResults(false);
              }
            }}
            className="w-full pl-9 pr-8 py-2 text-xs bg-[#f8fafc] hover:bg-[#f1f5f9] focus:bg-white border border-[#cbd5e1] focus:border-[#0284c7] rounded outline-none transition-colors"
          />
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery('');
                setShowSearchResults(false);
              }}
              className="absolute right-2.5 text-[#94a3b8] hover:text-[#475569] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Autocomplete Dropdown */}
        {showSearchResults && searchResults.length > 0 && (
          <div className="absolute left-3 right-3 top-13 bg-white border border-[#cbd5e1] shadow-2xl rounded z-50 max-h-80 overflow-y-auto divide-y divide-[#f1f5f9]">
            {searchResults.map((item) => {
              const stripped = item.symbol.replace(/\s+/g, '');
              const alreadyAdded =
                currentSymbols.has(item.symbol) ||
                currentSymbols.has(stripped) ||
                (item.rawSymbol && currentSymbols.has(item.rawSymbol));
              const typeColor =
                item.type === 'FUT' ? 'bg-blue-50 text-[#0284c7] border-blue-200' :
                item.type === 'CE' ? 'bg-emerald-50 text-[#16a34a] border-emerald-200' :
                item.type === 'PE' ? 'bg-amber-50 text-[#d97706] border-amber-200' :
                'bg-purple-50 text-[#7c3aed] border-purple-200';

              return (
                <div
                  key={item.symbol}
                  onClick={(e) => handleSelectItem(e, item)}
                  className="flex items-center justify-between p-2.5 hover:bg-[#f1f5f9] transition-colors cursor-pointer group"
                >
                  <div className="flex flex-col">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[#0f172a] group-hover:text-[#0284c7] transition-colors">{item.symbol}</span>
                      <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${typeColor}`}>
                        {item.type}
                      </span>
                      <span className="text-[9px] font-bold px-1 rounded bg-[#e2e8f0] text-[#475569]">
                        {item.exchange}
                      </span>
                    </div>
                    <span className="text-[10px] text-[#64748b]">
                      {item.name || item.underlying} · Lot: {item.lotSize}
                    </span>
                  </div>
                  {alreadyAdded ? (
                    <span className="text-[10px] text-[#16a34a] font-bold px-2 py-0.5 bg-emerald-50 rounded border border-emerald-200">Added</span>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => handleSelectItem(e, item)}
                      className="px-2.5 py-1 text-[11px] font-bold text-white bg-[#0284c7] hover:bg-[#0369a1] rounded flex items-center gap-1 active:scale-95 transition-all cursor-pointer shadow-2xs"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add to WL{activeWatchlistTab}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Simple Watchlist 1 and Watchlist 2 Switcher Tabs (Replaces complex All Contracts/Indices/F&O filter) */}
      <div className="flex items-center px-3 py-1.5 bg-[#f8fafc] border-b border-[#e2e8f0]">
        <div className="flex items-center gap-1.5 bg-slate-200/80 p-0.5 rounded-lg w-full text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setActiveWatchlistTab('1');
              localStorage.setItem('tradesmart_active_wl_tab', '1');
            }}
            className={`flex-1 py-1 rounded-md transition-all text-center cursor-pointer ${
              activeWatchlistTab === '1'
                ? 'bg-white text-[#0284c7] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Watchlist 1 ({wl1Quotes.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveWatchlistTab('2');
              localStorage.setItem('tradesmart_active_wl_tab', '2');
            }}
            className={`flex-1 py-1 rounded-md transition-all text-center cursor-pointer ${
              activeWatchlistTab === '2'
                ? 'bg-white text-[#0284c7] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Watchlist 2 ({wl2Quotes.length})
          </button>
        </div>
      </div>

      {/* Watchlist Instrument Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#f1f5f9]">
        {displayedQuotes.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-[#64748b] h-64">
            <div className="w-10 h-10 rounded-full bg-blue-50 text-[#0284c7] flex items-center justify-center mb-2">
              <Search className="w-5 h-5" />
            </div>
            <p className="text-xs font-bold text-[#0f172a]">Watchlist {activeWatchlistTab} is empty</p>
            <p className="text-[11px] text-[#64748b] mt-1 max-w-[220px]">
              Search any of 210+ F&O stocks (HAL, RELIANCE, TCS) or Index strikes above to add contracts to Watchlist {activeWatchlistTab}.
            </p>
          </div>
        ) : (
          displayedQuotes.map((quote) => {
            const isPositive = quote.change >= 0;
            return (
              <div
                key={quote.symbol}
                className={`group relative flex items-center justify-between px-3.5 py-2.5 hover:bg-[#f8fafc] transition-colors ${
                  quote.flash === 'up' ? 'flash-up' : quote.flash === 'down' ? 'flash-down' : ''
                }`}
              >
                {/* Left: Contract symbol & exchange badge */}
                <div className="flex flex-col min-w-0 pr-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[#0f172a] truncate">{quote.symbol}</span>
                    <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-[#e2e8f0] text-[#475569]">
                      {quote.exchange}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#64748b] truncate">
                    Lot: {quote.lotSize} · {quote.type}
                  </span>
                </div>

                {/* Right: LTP & Change */}
                <div className="flex flex-col items-end shrink-0 group-hover:opacity-0 transition-opacity">
                  <span
                    className={`tabular-nums text-xs font-bold ${
                      isPositive ? 'text-[#16a34a]' : 'text-[#dc2626]'
                    }`}
                  >
                    ₹{quote.ltp.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                  <div className="flex items-center gap-1">
                    <span
                      className={`tabular-nums text-[10px] font-medium ${
                        isPositive ? 'text-[#16a34a]' : 'text-[#dc2626]'
                      }`}
                    >
                      {isPositive ? '+' : ''}
                      {quote.change.toFixed(2)} ({isPositive ? '+' : ''}
                      {quote.pchange.toFixed(2)}%)
                    </span>
                  </div>
                </div>

                {/* Mobile Direct Action Buttons (Always accessible on touchscreens) */}
                <div className="flex md:hidden items-center gap-1.5 pl-2 shrink-0">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenOrderModal(quote, 'BUY');
                    }}
                    className="px-2.5 py-1 text-xs font-black text-white bg-[#0284c7] active:bg-[#0369a1] rounded cursor-pointer shadow-xs"
                  >
                    B
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenOrderModal(quote, 'SELL');
                    }}
                    className="px-2.5 py-1 text-xs font-black text-white bg-[#ea580c] active:bg-[#c2410c] rounded cursor-pointer shadow-xs"
                  >
                    S
                  </button>
                </div>

                {/* Desktop Hover Action Buttons */}
                <div className="absolute right-3 top-1/2 -translate-y-1/2 hidden md:group-hover:flex items-center gap-1.5 bg-[#f8fafc] pl-2 z-10">
                  <button
                    onClick={() => onOpenOrderModal(quote, 'BUY')}
                    className="px-2 py-0.5 text-xs font-bold text-white bg-[#0284c7] hover:bg-[#0369a1] rounded cursor-pointer transition-colors"
                  >
                    B
                  </button>
                  <button
                    onClick={() => onOpenOrderModal(quote, 'SELL')}
                    className="px-2 py-0.5 text-xs font-bold text-white bg-[#ea580c] hover:bg-[#c2410c] rounded cursor-pointer transition-colors"
                  >
                    S
                  </button>
                  <button
                    onClick={() => onOpenDepthModal(quote)}
                    className="p-1 text-[#64748b] hover:text-[#0f172a] hover:bg-[#e2e8f0] rounded cursor-pointer transition-colors"
                    title="Market Depth"
                  >
                    <BarChart2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleRemoveItem(quote.symbol)}
                    className="p-1 text-[#64748b] hover:text-[#dc2626] hover:bg-red-50 rounded cursor-pointer transition-colors"
                    title="Remove from watchlist"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Watchlist Footer */}
      <div className="p-2 border-t border-[#f1f5f9] text-[11px] text-[#94a3b8] flex items-center justify-between px-3">
        <span>Watchlist {activeWatchlistTab}</span>
        <span>{displayedQuotes.length} / 50 Items</span>
      </div>
    </div>
  );
};
