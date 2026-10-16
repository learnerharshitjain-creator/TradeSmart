import React, { useState, useMemo } from 'react';
import { PositionItem, MarketQuote, PositionGroup } from '../types/trading';
import { Layers, LogOut, CheckCircle2, LayoutGrid, List, Check, ArrowUpRight, ArrowDownRight, Wallet, Activity, DollarSign } from 'lucide-react';

interface PositionsTabProps {
  positions: PositionItem[];
  quotesMap: Record<string, MarketQuote>;
  onExitPosition: (positionId: string, percentage: number) => void;
  onExitAllPositions: () => void;
  onExitGroupPositions: (positionIds: string[]) => void;
  unrealizedPnl: number;
  realizedPnl: number;
  totalNetPnl: number;
}

export const PositionsTab: React.FC<PositionsTabProps> = ({
  positions,
  quotesMap,
  onExitPosition,
  onExitAllPositions,
  onExitGroupPositions,
  unrealizedPnl,
  realizedPnl,
  totalNetPnl,
}) => {
  const [selectedTag, setSelectedTag] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'CLOSED'>('ALL');
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('grouped');
  const [partialExitTarget, setPartialExitTarget] = useState<PositionItem | null>(null);
  const [selectedPercent, setSelectedPercent] = useState<number>(100);

  // Available setup tags
  const tags = Array.from(new Set(positions.map((p) => p.strategyTag || 'General')));

  // Filter positions by Setup Tag AND by Status (Open / Closed / All)
  const filteredPositions = useMemo(() => {
    return positions.filter((p) => {
      const matchesTag = selectedTag === 'ALL' || (p.strategyTag || 'General') === selectedTag;
      const isClosed = p.quantity === 0 || p.status === 'CLOSED';
      if (!matchesTag) return false;
      if (statusFilter === 'OPEN') return !isClosed;
      if (statusFilter === 'CLOSED') return isClosed;
      return true;
    });
  }, [positions, selectedTag, statusFilter]);

  const openCount = useMemo(() => positions.filter((p) => p.quantity !== 0 && p.status !== 'CLOSED').length, [positions]);
  const closedCount = useMemo(() => positions.filter((p) => p.quantity === 0 || p.status === 'CLOSED').length, [positions]);

  // Group positions by Underlying + Setup (e.g. RELIANCE + Protective Put)
  const groupedPositions = useMemo(() => {
    const groupsMap: Record<string, PositionGroup> = {};

    filteredPositions.forEach((pos) => {
      const quote = quotesMap[pos.symbol];
      const ltp = quote ? quote.ltp : pos.lastPrice;
      const isClosed = pos.quantity === 0 || pos.status === 'CLOSED';
      const isLong = pos.quantity > 0;
      const entryPrice = isLong ? pos.buyAvgPrice : pos.sellAvgPrice;

      const legPnl = isClosed
        ? 0
        : isLong
        ? (ltp - entryPrice) * pos.quantity
        : (entryPrice - ltp) * Math.abs(pos.quantity);

      const groupKey = `${pos.underlying}_${pos.strategyTag || 'General'}`;

      if (!groupsMap[groupKey]) {
        groupsMap[groupKey] = {
          key: groupKey,
          title: `${pos.underlying} · ${pos.strategyTag || 'General'}`,
          underlying: pos.underlying,
          strategyTag: pos.strategyTag || 'General',
          positions: [],
          totalUnrealizedPnl: 0,
          totalRealizedPnl: 0,
          standaloneMargin: 0,
          hedgedMargin: 0,
          marginBenefit: 0,
          netQty: 0,
        };
      }

      groupsMap[groupKey].positions.push(pos);
      groupsMap[groupKey].totalUnrealizedPnl += legPnl;
      groupsMap[groupKey].totalRealizedPnl += pos.realizedPnl || 0;
      groupsMap[groupKey].netQty += pos.quantity;

      // Standalone margin per open leg only
      if (!isClosed) {
        const baseSpan = pos.underlying === 'NIFTY 50' ? 115000 : (pos.underlying === 'BANK NIFTY' ? 125000 : 140000);
        const isOptionBuy = (pos.symbol.includes('CE') || pos.symbol.includes('PE')) && pos.quantity > 0;
        const legMargin = isOptionBuy ? (pos.buyAvgPrice * pos.quantity) : (baseSpan * (Math.abs(pos.quantity) / (pos.lotSize || 25)));
        groupsMap[groupKey].standaloneMargin += legMargin;
      }
    });

    // Compute Hedge Margin Benefit for each group
    Object.values(groupsMap).forEach((grp) => {
      const openLegs = grp.positions.filter((p) => p.quantity !== 0 && p.status !== 'CLOSED');
      if (openLegs.length <= 1) {
        grp.hedgedMargin = grp.standaloneMargin;
        grp.marginBenefit = 0;
        return;
      }

      const hasFutures = openLegs.some((p) => p.symbol.includes('FUT'));
      const hasPuts = openLegs.some((p) => p.symbol.includes('PE') && p.quantity > 0);
      const hasCalls = openLegs.some((p) => p.symbol.includes('CE') && p.quantity > 0);
      const hasShortOptions = openLegs.some((p) => p.quantity < 0);

      let discountRatio = 0;
      if (hasFutures && hasPuts) {
        discountRatio = 0.70;
      } else if (hasCalls && hasShortOptions) {
        discountRatio = 0.65;
      } else if (hasPuts && hasShortOptions) {
        discountRatio = 0.65;
      } else if (openLegs.length > 1) {
        discountRatio = 0.50;
      }

      grp.marginBenefit = Math.round(grp.standaloneMargin * discountRatio);
      grp.hedgedMargin = Math.round(grp.standaloneMargin - grp.marginBenefit);
    });

    return Object.values(groupsMap);
  }, [filteredPositions, quotesMap]);

  return (
    <div className="flex flex-col h-full bg-white select-none">
      
      {/* Top Metric Cards: Booked Profit / Unrealized MTM / Total Net P&L */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 border-b border-[#e2e8f0] bg-[#f8fafc]">
        {/* 1. Booked Profit (Realized P&L) */}
        <div className="bg-white border border-[#e2e8f0] rounded-lg p-3 shadow-2xs flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#64748b]">
              <CheckCircle2 className="w-4 h-4 text-[#16a34a]" />
              <span>Booked Profit (Realized P&L)</span>
            </div>
            <div className={`text-lg font-extrabold tabular-nums mt-1 ${realizedPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
              {realizedPnl >= 0 ? '+' : ''}₹{realizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <span className="text-[10px] text-[#94a3b8]">
              {closedCount} closed/booked trade{closedCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className={`p-2 rounded-full ${realizedPnl >= 0 ? 'bg-green-50 text-[#16a34a]' : 'bg-red-50 text-[#dc2626]'}`}>
            <DollarSign className="w-5 h-5" />
          </div>
        </div>

        {/* 2. Current MTM (Unrealized P&L) */}
        <div className="bg-white border border-[#e2e8f0] rounded-lg p-3 shadow-2xs flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#64748b]">
              <Activity className="w-4 h-4 text-[#0284c7]" />
              <span>Unrealized MTM (Open P&L)</span>
            </div>
            <div className={`text-lg font-extrabold tabular-nums mt-1 ${unrealizedPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
              {unrealizedPnl >= 0 ? '+' : ''}₹{unrealizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <span className="text-[10px] text-[#94a3b8]">
              {openCount} active open position{openCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className={`p-2 rounded-full ${unrealizedPnl >= 0 ? 'bg-green-50 text-[#16a34a]' : 'bg-red-50 text-[#dc2626]'}`}>
            {unrealizedPnl >= 0 ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownRight className="w-5 h-5" />}
          </div>
        </div>

        {/* 3. Total Net P&L */}
        <div className="bg-white border border-[#e2e8f0] rounded-lg p-3 shadow-2xs flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#64748b]">
              <Wallet className="w-4 h-4 text-[#7c3aed]" />
              <span>Total Portfolio P&L</span>
            </div>
            <div className={`text-lg font-extrabold tabular-nums mt-1 ${totalNetPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
              {totalNetPnl >= 0 ? '+' : ''}₹{totalNetPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <span className="text-[10px] text-[#94a3b8]">
              Realized + Unrealized combined
            </span>
          </div>
          <div className={`p-2 rounded-full ${totalNetPnl >= 0 ? 'bg-green-50 text-[#16a34a]' : 'bg-red-50 text-[#dc2626]'}`}>
            <Wallet className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Subheader with Status Filter (Open/Closed/All), Setups Filter, View Mode, and Exit All */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-[#e2e8f0] bg-[#f8fafc]">
        {/* Status Filter Tabs (Open / Closed / All) */}
        <div className="flex items-center gap-1 bg-[#e2e8f0] rounded p-0.5 text-xs font-semibold">
          <button
            onClick={() => setStatusFilter('ALL')}
            className={`px-3 py-1 rounded transition-colors ${
              statusFilter === 'ALL' ? 'bg-white text-[#0f172a] shadow-xs' : 'text-[#64748b] hover:text-[#0f172a]'
            }`}
          >
            All ({positions.length})
          </button>
          <button
            onClick={() => setStatusFilter('OPEN')}
            className={`px-3 py-1 rounded transition-colors flex items-center gap-1.5 ${
              statusFilter === 'OPEN' ? 'bg-white text-[#0284c7] shadow-xs' : 'text-[#64748b] hover:text-[#0f172a]'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-[#0284c7]" />
            <span>Open ({openCount})</span>
          </button>
          <button
            onClick={() => setStatusFilter('CLOSED')}
            className={`px-3 py-1 rounded transition-colors flex items-center gap-1.5 ${
              statusFilter === 'CLOSED' ? 'bg-white text-[#16a34a] shadow-xs' : 'text-[#64748b] hover:text-[#0f172a]'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-[#16a34a]" />
            <span>Closed / Booked ({closedCount})</span>
          </button>
        </div>

        {/* Setups Tag Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <span className="text-xs font-semibold text-[#64748b] flex items-center gap-1 shrink-0">
            <Layers className="w-3.5 h-3.5 text-[#0284c7]" />
            Setups:
          </span>
          <button
            onClick={() => setSelectedTag('ALL')}
            className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors shrink-0 ${
              selectedTag === 'ALL'
                ? 'bg-[#0284c7] text-white shadow-2xs'
                : 'bg-white text-[#475569] hover:bg-[#f1f5f9] border border-[#cbd5e1]'
            }`}
          >
            All
          </button>
          {tags.map((tag) => (
            <button
              key={tag}
              onClick={() => setSelectedTag(tag)}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors shrink-0 ${
                selectedTag === tag
                  ? 'bg-[#0284c7] text-white shadow-2xs'
                  : 'bg-white text-[#475569] hover:bg-[#f1f5f9] border border-[#cbd5e1]'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>

        {/* Right Actions: View Mode & Exit All */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#e2e8f0] rounded p-0.5 text-xs">
            <button
              onClick={() => setViewMode('grouped')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded transition-colors font-semibold ${
                viewMode === 'grouped' ? 'bg-white text-[#0284c7] shadow-xs' : 'text-[#64748b]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Grouped Spreads</span>
            </button>
            <button
              onClick={() => setViewMode('flat')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded transition-colors font-semibold ${
                viewMode === 'flat' ? 'bg-white text-[#0284c7] shadow-xs' : 'text-[#64748b]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Flat Table</span>
            </button>
          </div>

          {openCount > 0 && (
            <button
              onClick={onExitAllPositions}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#dc2626] hover:bg-[#b91c1c] rounded shadow-2xs transition-colors shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Exit All Positions</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Positions Viewport */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {filteredPositions.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center text-[#94a3b8]">
            <Layers className="w-12 h-12 text-[#cbd5e1] mb-2 stroke-1" />
            <p className="text-sm font-semibold text-[#475569]">
              {statusFilter === 'CLOSED' ? 'No closed positions booked yet' : 'No open positions'}
            </p>
            <p className="text-xs text-[#64748b] mt-1 max-w-sm">
              {statusFilter === 'CLOSED'
                ? 'When you square off an open trade, its booked profit will appear here.'
                : 'Place orders from the Watchlist to start trading. Open positions calculate live SPAN margin benefits.'}
            </p>
          </div>
        ) : viewMode === 'grouped' ? (
          /* Grouped Spreads View */
          <div className="space-y-4">
            {groupedPositions.map((group) => {
              const isGroupProfit = group.totalUnrealizedPnl >= 0;
              const hasOpenPositions = group.positions.some((p) => p.quantity !== 0 && p.status !== 'CLOSED');

              return (
                <div
                  key={group.key}
                  className="border border-[#e2e8f0] rounded-lg overflow-hidden bg-white shadow-xs hover:border-[#cbd5e1] transition-colors"
                >
                  {/* Group Header Card */}
                  <div className="px-4 py-3 bg-[#f8fafc] border-b border-[#e2e8f0] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className={`w-2.5 h-2.5 rounded-full ${hasOpenPositions ? 'bg-[#0284c7]' : 'bg-[#16a34a]'}`} />
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-sm text-[#0f172a]">{group.underlying}</h3>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#e0f2fe] text-[#0284c7]">
                            {group.strategyTag}
                          </span>
                          <span className="text-[11px] text-[#64748b]">
                            · {group.positions.length} Legs ({hasOpenPositions ? 'Active' : 'Closed'})
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      {/* Margin Benefit Saved Badge */}
                      {group.marginBenefit > 0 && hasOpenPositions && (
                        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-green-50 border border-green-200 rounded text-xs text-[#166534]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#16a34a]" />
                          <span className="font-medium">Margin Saved:</span>
                          <span className="font-bold tabular-nums">
                            ₹{group.marginBenefit.toLocaleString('en-IN')}
                          </span>
                        </div>
                      )}

                      {/* Group Realized Booked P&L */}
                      {group.totalRealizedPnl !== 0 && (
                        <div className="text-right">
                          <span className="text-[10px] text-[#64748b] block">Booked P&L</span>
                          <span
                            className={`tabular-nums text-xs font-bold ${
                              group.totalRealizedPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                            }`}
                          >
                            {group.totalRealizedPnl >= 0 ? '+' : ''}
                            ₹{group.totalRealizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      )}

                      {/* Group Net MTM */}
                      {hasOpenPositions && (
                        <div className="text-right">
                          <span className="text-[10px] text-[#64748b] block">Open MTM</span>
                          <span
                            className={`tabular-nums text-sm font-extrabold ${
                              isGroupProfit ? 'text-[#16a34a]' : 'text-[#dc2626]'
                            }`}
                          >
                            {isGroupProfit ? '+' : ''}
                            ₹{group.totalUnrealizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      )}

                      {/* Exit Entire Group Button (only if open positions exist) */}
                      {hasOpenPositions && (
                        <button
                          onClick={() => onExitGroupPositions(group.positions.filter((p) => p.quantity !== 0 && p.status !== 'CLOSED').map((p) => p.id))}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#dc2626] hover:bg-[#b91c1c] rounded shadow-2xs transition-colors shrink-0"
                        >
                          Square Off Spread
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Individual Legs Table inside Group */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="text-[#64748b] font-medium border-b border-[#f1f5f9] text-[11px] bg-white">
                          <th className="py-2 px-4">Instrument Leg</th>
                          <th className="py-2 px-3">Product</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Side & Qty</th>
                          <th className="py-2 px-3 text-right">Avg Entry</th>
                          <th className="py-2 px-3 text-right">Exit / LTP</th>
                          <th className="py-2 px-3 text-right">Booked P&L</th>
                          <th className="py-2 px-3 text-right">Unrealized MTM</th>
                          <th className="py-2 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f8fafc]">
                        {group.positions.map((pos) => {
                          const quote = quotesMap[pos.symbol];
                          const ltp = quote ? quote.ltp : pos.lastPrice;
                          const isClosed = pos.quantity === 0 || pos.status === 'CLOSED';
                          const isLong = pos.quantity > 0;
                          const entryPrice = isLong ? pos.buyAvgPrice : (pos.sellAvgPrice || pos.buyAvgPrice);
                          const legPnl = isClosed
                            ? 0
                            : isLong
                            ? (ltp - entryPrice) * pos.quantity
                            : (entryPrice - ltp) * Math.abs(pos.quantity);

                          return (
                            <tr key={pos.id} className={`hover:bg-[#f8fafc] transition-colors ${isClosed ? 'bg-[#fcfdfd]' : ''}`}>
                              <td className="py-2.5 px-4 font-semibold text-[#0f172a]">
                                {pos.symbol}
                              </td>

                              <td className="py-2.5 px-3">
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#e2e8f0] text-[#334155]">
                                  {pos.product}
                                </span>
                              </td>

                              <td className="py-2.5 px-3">
                                {isClosed ? (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-[#475569] border border-slate-300">
                                    CLOSED
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-[#166534] border border-emerald-200 flex items-center gap-1 w-max">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a] animate-pulse" />
                                    OPEN
                                  </span>
                                )}
                              </td>

                              <td className="py-2.5 px-3">
                                {isClosed ? (
                                  <span className="tabular-nums font-medium text-[#94a3b8]">0 Qty</span>
                                ) : (
                                  <span
                                    className={`tabular-nums font-bold ${
                                      isLong ? 'text-[#0284c7]' : 'text-[#ea580c]'
                                    }`}
                                  >
                                    {isLong ? `BUY +${pos.quantity}` : `SELL ${pos.quantity}`}
                                  </span>
                                )}
                              </td>

                              <td className="py-2.5 px-3 text-right tabular-nums text-[#475569]">
                                ₹{entryPrice.toFixed(2)}
                              </td>

                              <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#0f172a]">
                                ₹{(isClosed ? (pos.exitPrice || pos.lastPrice) : ltp).toFixed(2)}
                              </td>

                              {/* Booked Profit Column */}
                              <td className="py-2.5 px-3 text-right">
                                {(pos.realizedPnl || 0) !== 0 ? (
                                  <span
                                    className={`tabular-nums font-bold ${
                                      pos.realizedPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                                    }`}
                                  >
                                    {pos.realizedPnl >= 0 ? '+' : ''}
                                    ₹{pos.realizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                ) : (
                                  <span className="text-[#94a3b8] tabular-nums">₹0.00</span>
                                )}
                              </td>

                              {/* Unrealized MTM Column */}
                              <td className="py-2.5 px-3 text-right">
                                {!isClosed ? (
                                  <span
                                    className={`tabular-nums font-bold ${
                                      legPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                                    }`}
                                  >
                                    {legPnl >= 0 ? '+' : ''}
                                    ₹{legPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                ) : (
                                  <span className="text-[#94a3b8] tabular-nums">—</span>
                                )}
                              </td>

                              <td className="py-2.5 px-4 text-right">
                                {!isClosed ? (
                                  <button
                                    onClick={() => {
                                      setPartialExitTarget(pos);
                                      setSelectedPercent(100);
                                    }}
                                    className="px-2 py-0.5 text-[11px] font-semibold text-[#dc2626] hover:bg-red-50 border border-red-200 rounded transition-colors"
                                  >
                                    Square Off
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#16a34a]">
                                    <Check className="w-3 h-3" /> Booked
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Flat Table View */
          <div className="border border-[#e2e8f0] rounded overflow-hidden">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#f8fafc] text-[#64748b] font-semibold border-b border-[#e2e8f0] text-[11px]">
                  <th className="py-2.5 px-4">Instrument</th>
                  <th className="py-2.5 px-3">Product</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Qty</th>
                  <th className="py-2.5 px-3 text-right">Avg. Entry (₹)</th>
                  <th className="py-2.5 px-3 text-right">Exit / LTP (₹)</th>
                  <th className="py-2.5 px-3 text-right">Booked P&L (₹)</th>
                  <th className="py-2.5 px-3 text-right">Open MTM (₹)</th>
                  <th className="py-2.5 px-3">Setup</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {filteredPositions.map((pos) => {
                  const quote = quotesMap[pos.symbol];
                  const ltp = quote ? quote.ltp : pos.lastPrice;
                  const isClosed = pos.quantity === 0 || pos.status === 'CLOSED';
                  const isLong = pos.quantity > 0;
                  const entryPrice = isLong ? pos.buyAvgPrice : (pos.sellAvgPrice || pos.buyAvgPrice);
                  const mtmPnl = isClosed
                    ? 0
                    : isLong
                    ? (ltp - entryPrice) * pos.quantity
                    : (entryPrice - ltp) * Math.abs(pos.quantity);

                  return (
                    <tr key={pos.id} className={`hover:bg-[#f8fafc] transition-colors ${isClosed ? 'bg-[#fcfdfd]' : ''}`}>
                      <td className="py-3 px-4 font-semibold text-[#0f172a]">{pos.symbol}</td>
                      <td className="py-3 px-3">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#e2e8f0] text-[#334155]">
                          {pos.product}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        {isClosed ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-[#475569] border border-slate-300">
                            CLOSED
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-[#166534] border border-emerald-200 flex items-center gap-1 w-max">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a] animate-pulse" />
                            OPEN
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {isClosed ? (
                          <span className="tabular-nums font-medium text-[#94a3b8]">0</span>
                        ) : (
                          <span className={`tabular-nums font-semibold ${isLong ? 'text-[#0284c7]' : 'text-[#ea580c]'}`}>
                            {isLong ? `+${pos.quantity}` : pos.quantity}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[#475569]">{entryPrice.toFixed(2)}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-[#0f172a]">
                        {(isClosed ? (pos.exitPrice || pos.lastPrice) : ltp).toFixed(2)}
                      </td>
                      {/* Booked Profit */}
                      <td className="py-3 px-3 text-right">
                        {(pos.realizedPnl || 0) !== 0 ? (
                          <span className={`tabular-nums font-bold ${pos.realizedPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
                            {pos.realizedPnl >= 0 ? '+' : ''}₹{pos.realizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-[#94a3b8] tabular-nums">₹0.00</span>
                        )}
                      </td>
                      {/* Open MTM */}
                      <td className="py-3 px-3 text-right">
                        {!isClosed ? (
                          <span className={`tabular-nums font-bold ${mtmPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
                            {mtmPnl >= 0 ? '+' : ''}₹{mtmPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-[#94a3b8] tabular-nums">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span className="text-[11px] px-2 py-0.5 rounded bg-[#f1f5f9] text-[#475569]">
                          {pos.strategyTag || 'General'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {!isClosed ? (
                          <button
                            onClick={() => {
                              setPartialExitTarget(pos);
                              setSelectedPercent(100);
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold text-[#dc2626] hover:bg-red-50 border border-red-200 rounded"
                          >
                            Square Off
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#16a34a]">
                            <Check className="w-3 h-3" /> Booked
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Positions Bottom Total Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-3 border-t border-[#e2e8f0] bg-[#f8fafc]">
        <div className="flex items-center gap-6 text-xs">
          <div>
            <span className="text-[#64748b] block text-[11px]">Open Positions</span>
            <span className="font-bold text-[#0f172a]">{openCount}</span>
          </div>
          <div>
            <span className="text-[#64748b] block text-[11px]">Closed Positions</span>
            <span className="font-bold text-[#16a34a]">{closedCount}</span>
          </div>
          <div>
            <span className="text-[#64748b] block text-[11px]">Active Spreads</span>
            <span className="font-bold text-[#0284c7]">{groupedPositions.length}</span>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div>
            <span className="text-[11px] text-[#64748b] block text-right">Booked Realized P&L</span>
            <span className={`tabular-nums text-sm font-bold ${realizedPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
              {realizedPnl >= 0 ? '+' : ''}₹{realizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-[#64748b] block text-right">Open MTM</span>
            <span className={`tabular-nums text-sm font-bold ${unrealizedPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
              {unrealizedPnl >= 0 ? '+' : ''}₹{unrealizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="border-l pl-4 border-[#cbd5e1]">
            <span className="text-[11px] font-semibold text-[#475569] block text-right">Total Net P&L:</span>
            <span className={`tabular-nums text-base font-extrabold ${totalNetPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}`}>
              {totalNetPnl >= 0 ? '+' : ''}₹{totalNetPnl.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>
      </div>

      {/* Partial Quantity Exit Modal */}
      {partialExitTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 select-none">
          <div className="bg-white rounded shadow-xl border border-[#cbd5e1] w-full max-w-sm p-4 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <div>
                <h3 className="font-bold text-sm text-[#0f172a]">Square Off Leg</h3>
                <span className="text-xs text-[#64748b]">{partialExitTarget.symbol}</span>
              </div>
              <button
                onClick={() => setPartialExitTarget(null)}
                className="text-[#94a3b8] hover:text-[#0f172a]"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-[#64748b]">Select exit percentage:</p>

            <div className="grid grid-cols-4 gap-2">
              {[25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  onClick={() => setSelectedPercent(pct)}
                  className={`py-2 text-xs font-semibold rounded border transition-colors ${
                    selectedPercent === pct
                      ? 'bg-[#0284c7] text-white border-[#0284c7]'
                      : 'bg-[#f8fafc] text-[#475569] border-[#cbd5e1] hover:bg-[#f1f5f9]'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>

            <div className="text-xs text-[#475569] bg-[#f8fafc] p-2.5 rounded">
              Closing Quantity:{' '}
              <span className="tabular-nums font-bold text-[#0f172a]">
                {Math.max(
                  partialExitTarget.lotSize,
                  Math.round(
                    (Math.abs(partialExitTarget.quantity) * (selectedPercent / 100)) /
                      partialExitTarget.lotSize
                  ) * partialExitTarget.lotSize
                )}{' '}
                Qty
              </span>{' '}
              of {Math.abs(partialExitTarget.quantity)}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                onClick={() => setPartialExitTarget(null)}
                className="px-3 py-1.5 text-xs text-[#64748b] hover:bg-[#f1f5f9] rounded"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onExitPosition(partialExitTarget.id, selectedPercent);
                  setPartialExitTarget(null);
                }}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#dc2626] hover:bg-[#b91c1c] rounded"
              >
                Confirm Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
