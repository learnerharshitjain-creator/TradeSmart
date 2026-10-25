import React, { useState, useMemo } from 'react';
import { PositionItem } from '../../types/trading';
import { StrategyLeg } from '../../utils/payoffEngine';
import {
  TrendingUp,
  TrendingDown,
  ExternalLink,
  Layers,
  XCircle,
  Plus,
  FolderPlus,
  CheckSquare,
  Square,
  ChevronRight,
  Info,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';

export interface PositionGroup {
  id: string;
  title: string;
  positionIds: string[];
}

interface SensibullPositionsProps {
  positions: PositionItem[];
  availableQuotes: Record<string, any>;
  onExitPosition: (symbol: string, product: string) => void;
  onExitGroup: (positionIds: string[]) => void;
  onOpenInBuilder: (legs: StrategyLeg[]) => void;
  groups: PositionGroup[];
  onSaveGroups: (groups: PositionGroup[]) => void;
}

export const SensibullPositions: React.FC<SensibullPositionsProps> = ({
  positions,
  availableQuotes,
  onExitPosition,
  onExitGroup,
  onOpenInBuilder,
  groups,
  onSaveGroups,
}) => {
  const [activeMode, setActiveMode] = useState<'positions' | 'groups'>('groups');
  const [selectedGroupIndex, setSelectedGroupIndex] = useState<number>(0);
  const [selectedPositionIds, setSelectedPositionIds] = useState<string[]>([]);
  const [newGroupModalOpen, setNewGroupModalOpen] = useState<boolean>(false);
  const [newGroupName, setNewGroupName] = useState<string>('');

  // 1. Filter live open positions
  const openPositions = useMemo(() => {
    return positions.filter(p => p.quantity !== 0 && p.status !== 'CLOSED');
  }, [positions]);

  // 2. Build Effective Groups so that EVERY SINGLE OPEN POSITION is organized and visible
  const effectiveGroups: PositionGroup[] = useMemo(() => {
    const result: PositionGroup[] = [];

    // Always provide an "All Open Positions" setup first so user can view all trades together
    if (openPositions.length > 0) {
      result.push({
        id: 'GROUP-ALL',
        title: `All Positions (${openPositions.length} Legs)`,
        positionIds: openPositions.map(p => p.id || `${p.symbol}_${p.product}`),
      });
    }

    const assignedIds = new Set<string>();

    // Include custom user groups that have at least one active open position
    if (groups && groups.length > 0) {
      groups.forEach(g => {
        const matching = openPositions.filter(p => {
          const pid = p.id || `${p.symbol}_${p.product}`;
          return g.positionIds.includes(pid) || g.positionIds.includes(p.id) || g.positionIds.includes(p.symbol);
        });
        if (matching.length > 0) {
          result.push({
            id: g.id,
            title: g.title,
            positionIds: matching.map(p => p.id || `${p.symbol}_${p.product}`),
          });
          matching.forEach(p => assignedIds.add(p.id || `${p.symbol}_${p.product}`));
        }
      });
    }

    // Group any remaining positions by Strategy Tag or Underlying
    const remaining = openPositions.filter(
      p => !assignedIds.has(p.id || `${p.symbol}_${p.product}`)
    );

    const tagMap = new Map<string, PositionItem[]>();
    remaining.forEach(p => {
      const tag = (p.strategyTag && p.strategyTag.trim()) || p.underlying || p.symbol.split(/\s+/)[0] || 'General';
      if (!tagMap.has(tag)) tagMap.set(tag, []);
      tagMap.get(tag)!.push(p);
    });

    tagMap.forEach((posList, tag) => {
      result.push({
        id: `GROUP-${tag.replace(/\s+/g, '_')}`,
        title: `${tag} (${posList.length} Leg${posList.length > 1 ? 's' : ''})`,
        positionIds: posList.map(p => p.id || `${p.symbol}_${p.product}`),
      });
    });

    return result;
  }, [groups, openPositions]);

  // Total summary calculations
  const totalSummary = useMemo(() => {
    let totalPnl = 0;
    let bookedPnl = 0;
    let unbookedPnl = 0;

    openPositions.forEach(p => {
      unbookedPnl += (p.unrealizedPnl || 0);
      bookedPnl += (p.realizedPnl || 0);
      totalPnl += (p.unrealizedPnl || 0) + (p.realizedPnl || 0);
    });

    return { totalPnl, bookedPnl, unbookedPnl };
  }, [openPositions]);

  // Current active group (safe index bounds)
  const safeIndex = selectedGroupIndex >= effectiveGroups.length ? 0 : selectedGroupIndex;
  const activeGroup = effectiveGroups[safeIndex] || null;

  // Positions belonging to the active group (or all open positions if in 'positions' mode)
  const activeGroupPositions = useMemo(() => {
    if (activeMode === 'positions') {
      return openPositions;
    }
    if (!activeGroup) return openPositions;
    return openPositions.filter(p => {
      const pid = p.id || `${p.symbol}_${p.product}`;
      return activeGroup.positionIds.includes(pid);
    });
  }, [activeMode, activeGroup, openPositions]);

  // Active group aggregated metrics
  const activeGroupMetrics = useMemo(() => {
    let groupPnl = 0;
    let groupBooked = 0;
    let groupUnbooked = 0;

    activeGroupPositions.forEach(p => {
      groupUnbooked += (p.unrealizedPnl || 0);
      groupBooked += (p.realizedPnl || 0);
      groupPnl += (p.unrealizedPnl || 0) + (p.realizedPnl || 0);
    });

    return {
      groupPnl,
      groupBooked,
      groupUnbooked,
    };
  }, [activeGroupPositions]);

  // Toggle selection of position checkboxes
  const handleToggleSelectPosition = (pid: string) => {
    setSelectedPositionIds(prev =>
      prev.includes(pid) ? prev.filter(id => id !== pid) : [...prev, pid]
    );
  };

  // Select all visible positions
  const handleToggleSelectAll = () => {
    if (selectedPositionIds.length === activeGroupPositions.length) {
      setSelectedPositionIds([]);
    } else {
      setSelectedPositionIds(activeGroupPositions.map(p => p.id || `${p.symbol}_${p.product}`));
    }
  };

  // Create new Clubbed Group from selected positions
  const handleCreateClubbedGroup = () => {
    if (selectedPositionIds.length === 0) return;
    const title = newGroupName.trim() || `Option Strategy (${selectedPositionIds.length} Legs)`;
    const newGrp: PositionGroup = {
      id: `GRP-${Date.now()}`,
      title,
      positionIds: selectedPositionIds,
    };
    const updated = [...groups, newGrp];
    onSaveGroups(updated);
    setSelectedPositionIds([]);
    setNewGroupName('');
    setNewGroupModalOpen(false);
  };

  // Convert positions into StrategyLegs and open in Strategy Builder
  const handleOpenInBuilder = () => {
    const targetPositions = selectedPositionIds.length > 0
      ? openPositions.filter(p => selectedPositionIds.includes(p.id || `${p.symbol}_${p.product}`))
      : activeGroupPositions;

    if (!targetPositions || targetPositions.length === 0) return;

    const legs: StrategyLeg[] = targetPositions.map(p => {
      const parts = p.symbol.split(/\s+/);
      const underlying = p.underlying || parts[0] || 'HAL';
      let optionType: 'CE' | 'PE' | 'FUT' = 'FUT';
      let strike = 0;

      if (p.symbol.includes('CE')) {
        optionType = 'CE';
        const m = p.symbol.match(/(\d+)\s*CE/);
        if (m) strike = Number(m[1]);
      } else if (p.symbol.includes('PE')) {
        optionType = 'PE';
        const m = p.symbol.match(/(\d+)\s*PE/);
        if (m) strike = Number(m[1]);
      }

      let expiry = '27 Oct';
      const expMatch = p.symbol.match(/(\d{2})([A-Za-z]{3})/);
      if (expMatch) {
        const monthMap: Record<string, string> = {
          JAN: 'Jan', FEB: 'Feb', MAR: 'Mar', APR: 'Apr', MAY: 'May', JUN: 'Jun',
          JUL: 'Jul', AUG: 'Aug', SEP: 'Sep', OCT: 'Oct', NOV: 'Nov', DEC: 'Dec',
        };
        const mStr = monthMap[expMatch[2].toUpperCase()] || expMatch[2];
        expiry = `${expMatch[1]} ${mStr}`;
      }

      return {
        id: `LEG-${p.id || p.symbol}`,
        symbol: p.symbol,
        underlying,
        strike: strike || (p.lastPrice || 4725),
        optionType,
        transactionType: p.quantity > 0 ? 'BUY' : 'SELL',
        quantity: Math.abs(p.quantity),
        lotSize: p.lotSize || 150,
        price: p.quantity > 0 ? (p.buyAvgPrice || p.lastPrice) : (p.sellAvgPrice || p.lastPrice),
        currentPrice: p.lastPrice || 0,
        expiry,
        isExistingPosition: true,
      };
    });

    onOpenInBuilder(legs);
  };

  // Exit all positions in active view
  const handleExitActivePositions = () => {
    const idsToExit = activeGroupPositions.map(p => p.id || `${p.symbol}_${p.product}`);
    if (idsToExit.length > 0) {
      onExitGroup(idsToExit);
    }
  };

  const activeTitle = activeMode === 'positions'
    ? `All Open Positions (${openPositions.length} Legs)`
    : (activeGroup?.title || `All Open Positions (${openPositions.length} Legs)`);

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-10 select-none">
      
      {/* Top Banner & Multi-Select Clubbing Action Bar */}
      {selectedPositionIds.length >= 2 && (
        <div className="bg-sky-50 border border-sky-300 rounded-xl p-3 flex items-center justify-between shadow-xs animate-in fade-in duration-150">
          <div className="flex items-center gap-2">
            <CheckSquare className="w-5 h-5 text-[#0284c7]" />
            <span className="text-xs font-bold text-slate-800">
              {selectedPositionIds.length} Positions Selected
            </span>
            <span className="text-xs text-slate-500">
              (Club ATM Sell + OTM Buy into a single setup with combined payoff)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleOpenInBuilder}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-xs cursor-pointer transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Analyse Selected in Builder</span>
            </button>
            <button
              onClick={() => setNewGroupModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold rounded-lg shadow-xs cursor-pointer transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Club into Single Setup</span>
            </button>
          </div>
        </div>
      )}

      {/* Main 3-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        
        {/* LEFT COLUMN: Summary & Setup Selector (3.5 Cols) */}
        <div className="lg:col-span-3 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            
            {/* View Mode Toggle: Positions vs Groups */}
            <div className="p-3 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
              <button
                onClick={() => setActiveMode('positions')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer text-center ${
                  activeMode === 'positions'
                    ? 'bg-white shadow-xs text-[#0284c7] border border-slate-200'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Positions ({openPositions.length})
              </button>
              <button
                onClick={() => setActiveMode('groups')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer text-center ${
                  activeMode === 'groups'
                    ? 'bg-white shadow-xs text-[#0284c7] border border-slate-200'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Groups ({effectiveGroups.length})
              </button>
            </div>

            {/* Total P&L Metrics Block */}
            <div className="p-4 border-b border-slate-100 space-y-2">
              <div>
                <span className="text-[10px] text-slate-500 font-bold block">Total P&L</span>
                <span
                  className={`text-xl font-extrabold tabular-nums ${
                    totalSummary.totalPnl >= 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {totalSummary.totalPnl >= 0 ? '+' : ''}₹{totalSummary.totalPnl.toLocaleString('en-IN')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-slate-100">
                <div>
                  <span className="text-[10px] text-slate-400 font-medium block">Booked P&L</span>
                  <span className="font-bold text-slate-700 tabular-nums">
                    ₹{totalSummary.bookedPnl.toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-medium block">Unbooked P&L</span>
                  <span
                    className={`font-bold tabular-nums ${
                      totalSummary.unbookedPnl >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    ₹{totalSummary.unbookedPnl.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            {/* Setups / Groups List */}
            <div className="p-2 space-y-1 max-h-[380px] overflow-y-auto">
              <span className="px-2 py-1 text-[10px] text-slate-400 font-bold block uppercase tracking-wider">
                {activeMode === 'positions' ? 'Select Setup View' : `Active Setups (${effectiveGroups.length})`}
              </span>

              {effectiveGroups.map((grp, idx) => {
                const isSelected = activeMode === 'groups' && idx === safeIndex;
                const posInGrp = openPositions.filter(p =>
                  grp.positionIds.includes(p.id || `${p.symbol}_${p.product}`)
                );
                const grpPnl = posInGrp.reduce(
                  (sum, p) => sum + (p.unrealizedPnl || 0) + (p.realizedPnl || 0),
                  0
                );

                return (
                  <button
                    key={grp.id}
                    onClick={() => {
                      setSelectedGroupIndex(idx);
                      setActiveMode('groups');
                    }}
                    className={`w-full p-2.5 rounded-lg text-left transition-all flex items-center justify-between cursor-pointer border ${
                      isSelected
                        ? 'bg-sky-50/80 border-[#0284c7] shadow-xs'
                        : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-xs text-slate-800 leading-tight">
                        {grp.title}
                      </div>
                      <span className="text-[10px] text-slate-400 font-medium block mt-0.5">
                        {posInGrp.length} position{posInGrp.length > 1 ? 's' : ''}
                      </span>
                    </div>

                    <div className="text-right">
                      <span
                        className={`text-xs font-black tabular-nums block ${
                          grpPnl >= 0 ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {grpPnl >= 0 ? '+' : ''}₹{grpPnl.toLocaleString('en-IN')}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 ml-auto" />
                    </div>
                  </button>
                );
              })}

              {effectiveGroups.length === 0 && (
                <div className="p-4 text-center text-xs text-slate-400">
                  No open positions found.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* CENTER COLUMN: Setup Positions Table (6.5 Cols) */}
        <div className="lg:col-span-6 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            
            {/* Header: Title & Aggregated P&L */}
            <div className="p-4 border-b border-slate-100 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">
                    {activeTitle}
                  </h3>
                  <span className="text-xs text-slate-500 font-medium">
                    {activeGroupPositions.length} Legs in this setup
                  </span>
                </div>

                <div className="text-right">
                  <span className="text-[10px] text-slate-500 font-bold block">Combined Net P&L</span>
                  <span
                    className={`text-lg font-black tabular-nums ${
                      activeGroupMetrics.groupPnl >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {activeGroupMetrics.groupPnl >= 0 ? '+' : ''}₹{activeGroupMetrics.groupPnl.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {/* Sub Metrics */}
              <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-slate-200">
                <div>
                  <span className="text-[10px] text-slate-400 font-medium block">Unbooked P&L</span>
                  <span
                    className={`font-bold tabular-nums ${
                      activeGroupMetrics.groupUnbooked >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    ₹{activeGroupMetrics.groupUnbooked.toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-medium block">Booked P&L</span>
                  <span className="font-bold text-slate-700 tabular-nums">
                    ₹{activeGroupMetrics.groupBooked.toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-medium block">Status</span>
                  <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded text-[10px]">
                    Active Live
                  </span>
                </div>
              </div>
            </div>

            {/* Positions Table */}
            <div className="overflow-x-auto text-xs max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-slate-100 z-10">
                  <tr className="text-slate-600 text-[11px] font-bold border-b border-slate-200">
                    <th className="py-2.5 px-3 w-8">
                      <input
                        type="checkbox"
                        checked={
                          activeGroupPositions.length > 0 &&
                          selectedPositionIds.length === activeGroupPositions.length
                        }
                        onChange={handleToggleSelectAll}
                        className="rounded border-slate-300 text-[#0284c7] focus:ring-0 cursor-pointer"
                        title="Select All"
                      />
                    </th>
                    <th className="py-2.5 px-3">Instrument</th>
                    <th className="py-2.5 px-2 text-right">Qty</th>
                    <th className="py-2.5 px-2 text-right">Avg</th>
                    <th className="py-2.5 px-2 text-right">LTP</th>
                    <th className="py-2.5 px-3 text-right">P&L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {activeGroupPositions.map(pos => {
                    const pid = pos.id || `${pos.symbol}_${pos.product}`;
                    const isSelected = selectedPositionIds.includes(pid);
                    const isBuy = pos.quantity > 0;
                    const pnl = (pos.unrealizedPnl || 0) + (pos.realizedPnl || 0);

                    return (
                      <tr key={pid} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2 px-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectPosition(pid)}
                            className="rounded border-slate-300 text-[#0284c7] focus:ring-0 cursor-pointer"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 text-[9px] font-black rounded ${
                                isBuy ? 'bg-blue-100 text-blue-800' : 'bg-red-100 text-red-800'
                              }`}
                            >
                              {isBuy ? 'BUY' : 'SELL'}
                            </span>
                            <span className="font-extrabold text-slate-800">
                              {pos.symbol}
                            </span>
                            <span className="text-[10px] text-slate-400 bg-slate-100 px-1 rounded font-medium">
                              {pos.product}
                            </span>
                            {pos.strategyTag && (
                              <span className="text-[9px] text-[#0284c7] bg-sky-50 px-1.5 py-0.5 rounded font-semibold border border-sky-200">
                                {pos.strategyTag}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums font-bold text-slate-700">
                          {Math.abs(pos.quantity)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-slate-600">
                          ₹{(isBuy ? pos.buyAvgPrice : pos.sellAvgPrice).toFixed(2)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums font-bold text-slate-800">
                          ₹{pos.lastPrice.toFixed(2)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right tabular-nums font-black ${
                            pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {pnl >= 0 ? '+' : ''}₹{pnl.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    );
                  })}

                  {activeGroupPositions.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        No positions inside this setup.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Action Card (2.5 Cols) */}
        <div className="lg:col-span-3 space-y-3">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3 text-xs">
            <span className="font-extrabold text-xs text-slate-900 block border-b border-slate-100 pb-2">
              Setup Actions
            </span>

            {/* BIG BLUE BUTTON: Analyse / Open in Builder */}
            <button
              onClick={handleOpenInBuilder}
              disabled={activeGroupPositions.length === 0}
              className="w-full py-2.5 px-3 bg-[#0284c7] hover:bg-[#0369a1] disabled:bg-slate-200 text-white font-extrabold rounded-lg shadow-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-[0.99]"
            >
              <ExternalLink className="w-4 h-4" />
              <span>
                {selectedPositionIds.length > 0
                  ? `Analyse ${selectedPositionIds.length} Selected in Builder`
                  : 'Analyse / Adjust in Builder'}
              </span>
            </button>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Opens this exact live setup in the Strategy Builder to view payoff and add adjustments.
            </p>

            {/* Exit Setup Button */}
            <button
              onClick={handleExitActivePositions}
              disabled={activeGroupPositions.length === 0}
              className="w-full py-2 px-3 border border-rose-300 text-rose-600 hover:bg-rose-50 font-bold rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <XCircle className="w-4 h-4" />
              <span>Exit Setup ({activeGroupPositions.length} Legs)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Club Setup Modal */}
      {newGroupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-2xs p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-300 w-full max-w-sm p-4 space-y-3">
            <h4 className="font-bold text-sm text-slate-900">Name Your Strategy Setup</h4>
            <p className="text-xs text-slate-500">
              Clubbing {selectedPositionIds.length} selected positions into a single setup with combined P&L and 1-click square-off.
            </p>
            <input
              type="text"
              placeholder="e.g. HAL Bear Call Spread"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              className="w-full text-xs font-bold p-2 border border-slate-300 rounded-lg outline-none focus:border-[#0284c7]"
              autoFocus
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setNewGroupModalOpen(false)}
                className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateClubbedGroup}
                className="px-3.5 py-1.5 bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold rounded-lg shadow-xs"
              >
                Save Setup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
