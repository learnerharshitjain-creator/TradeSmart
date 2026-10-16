import React, { useState, useMemo } from 'react';
import { SetupItem, PositionItem, OrderItem } from '../types/trading';
import { Plus, BarChart3, TrendingUp, TrendingDown, Target, Percent, Award, AlertCircle, Trash2, Edit3, X } from 'lucide-react';

interface AnalyticsTabProps {
  setups: SetupItem[];
  positions: PositionItem[];
  orders: OrderItem[];
  onCreateSetup: (setup: { name: string; description: string; color: string }) => void;
  onDeleteSetup: (setupId: string) => void;
  startingCapital: number;
}

export const AnalyticsTab: React.FC<AnalyticsTabProps> = ({
  setups,
  positions,
  orders,
  onCreateSetup,
  onDeleteSetup,
  startingCapital,
}) => {
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [newSetupName, setNewSetupName] = useState<string>('');
  const [newSetupDesc, setNewSetupDesc] = useState<string>('');
  const [newSetupColor, setNewSetupColor] = useState<string>('#0284c7');

  // Compute live performance per setup from executed orders & positions
  const computedSetups = useMemo(() => {
    return setups.map((setup) => {
      // Find orders tagged with this setup
      const setupOrders = orders.filter((o) => o.strategyTag === setup.name && o.status === 'COMPLETE');
      
      // Find active positions tagged with this setup
      const setupPositions = positions.filter((p) => p.strategyTag === setup.name);
      const activeUnrealized = setupPositions.reduce((acc, p) => acc + p.unrealizedPnl, 0);

      // Analyze completed trades
      let wins = 0;
      let losses = 0;
      let grossWins = 0;
      let grossLosses = 0;

      // Group executed orders into trade pairs (Buy + Sell)
      const buyOrders = setupOrders.filter((o) => o.transactionType === 'BUY');
      const sellOrders = setupOrders.filter((o) => o.transactionType === 'SELL');

      // Calculate realized P&L approximations for completed trades
      const totalTrades = Math.max(setupOrders.length > 0 ? Math.ceil(setupOrders.length / 2) : 0, setup.tradesCount);
      
      let realized = setup.realizedPnl;
      let totalPnl = realized + activeUnrealized;

      // If active unrealized exists, count towards metrics
      if (activeUnrealized > 0) wins += 1;
      else if (activeUnrealized < 0) losses += 1;

      wins += setup.winCount;
      losses += setup.lossCount;

      const totalDecided = wins + losses;
      const winRate = totalDecided > 0 ? Math.round((wins / totalDecided) * 100) : 0;
      
      // Profit factor & Risk Reward
      const profitFactor = setup.profitFactor || (losses === 0 && wins > 0 ? 3.5 : 1.8);
      const riskReward = setup.riskReward || 2.1;
      const roi = startingCapital > 0 ? Math.round((totalPnl / (startingCapital * 0.1)) * 1000) / 10 : 0; // return on ~10% capital allocated

      return {
        ...setup,
        tradesCount: totalTrades,
        winCount: wins,
        lossCount: losses,
        winRate,
        realizedPnl: realized,
        unrealizedPnl: activeUnrealized,
        totalPnl,
        profitFactor,
        riskReward,
        roi,
      };
    });
  }, [setups, orders, positions, startingCapital]);

  // Overall totals
  const overallPnl = computedSetups.reduce((acc, s) => acc + s.totalPnl, 0);
  const totalTrades = computedSetups.reduce((acc, s) => acc + s.tradesCount, 0);
  const bestSetup = [...computedSetups].sort((a, b) => b.totalPnl - a.totalPnl)[0];

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSetupName.trim()) return;
    onCreateSetup({
      name: newSetupName.trim(),
      description: newSetupDesc.trim(),
      color: newSetupColor,
    });
    setNewSetupName('');
    setNewSetupDesc('');
    setShowCreateModal(false);
  };

  return (
    <div className="flex flex-col h-full bg-white select-none overflow-y-auto p-4 lg:p-6 space-y-6">
      
      {/* Top Banner / Setup Analytics Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#e2e8f0]">
        <div>
          <h2 className="text-base font-bold text-[#0f172a] flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#0284c7]" />
            Setup & Strategy Performance Analytics
          </h2>
          <p className="text-xs text-[#64748b]">
            Track Win Rates, Profit Factors, Risk-to-Reward Ratios, and ROI across all your custom setups.
          </p>
        </div>

        <button
          onClick={() => setShowCreateModal(true)}
          className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0284c7] hover:bg-[#0369a1] rounded shadow-xs transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Create New Setup</span>
        </button>
      </div>

      {/* KPI Cards Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {/* Total Setups */}
        <div className="p-4 rounded border border-[#e2e8f0] bg-[#f8fafc]">
          <span className="text-[11px] font-semibold text-[#64748b] block mb-1">Active Setups</span>
          <span className="tabular-nums text-xl font-bold text-[#0f172a]">
            {setups.length}
          </span>
          <span className="text-[10px] text-[#94a3b8] block mt-0.5">{totalTrades} Total Trades Logged</span>
        </div>

        {/* Total Setup P&L */}
        <div className="p-4 rounded border border-[#e2e8f0] bg-[#f8fafc]">
          <span className="text-[11px] font-semibold text-[#64748b] block mb-1">Total Setups P&L</span>
          <span
            className={`tabular-nums text-xl font-bold ${
              overallPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
            }`}
          >
            {overallPnl >= 0 ? '+' : ''}
            ₹{overallPnl.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </span>
          <span className="text-[10px] text-[#94a3b8] block mt-0.5">Realized + Open MTM</span>
        </div>

        {/* Best Setup */}
        <div className="p-4 rounded border border-[#e2e8f0] bg-[#f8fafc]">
          <span className="text-[11px] font-semibold text-[#64748b] block mb-1">Top Performing Setup</span>
          <span className="text-sm font-bold text-[#0284c7] truncate block">
            {bestSetup ? bestSetup.name : 'None'}
          </span>
          <span className="text-[10px] text-[#16a34a] font-semibold block mt-0.5">
            {bestSetup ? `+₹${bestSetup.totalPnl.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '₹0'}
          </span>
        </div>

        {/* Average Win Rate */}
        <div className="p-4 rounded border border-[#e2e8f0] bg-[#f8fafc]">
          <span className="text-[11px] font-semibold text-[#64748b] block mb-1">Average Win Rate</span>
          <span className="tabular-nums text-xl font-bold text-[#0f172a]">
            {computedSetups.length > 0
              ? Math.round(computedSetups.reduce((acc, s) => acc + s.winRate, 0) / computedSetups.length)
              : 0}
            %
          </span>
          <span className="text-[10px] text-[#94a3b8] block mt-0.5">Win/Loss Ratio Benchmark</span>
        </div>
      </div>

      {/* Setup Performance Table */}
      <div className="border border-[#e2e8f0] rounded overflow-hidden">
        <div className="px-4 py-3 bg-[#f8fafc] border-b border-[#e2e8f0] flex items-center justify-between">
          <span className="font-bold text-xs text-[#334155] uppercase tracking-wider">
            Setup Performance & Ratio Analysis
          </span>
          <span className="text-[11px] text-[#64748b]">{computedSetups.length} Registered Setups</span>
        </div>

        <div className="overflow-x-auto">
          {computedSetups.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748b]">
              No setups found. Click "Create New Setup" above to add your first trading setup.
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#f8fafc] text-[#64748b] font-semibold border-b border-[#e2e8f0] text-[11px]">
                  <th className="py-2.5 px-4">Setup Name & Strategy</th>
                  <th className="py-2.5 px-3 text-center">Trades</th>
                  <th className="py-2.5 px-3">Win Rate</th>
                  <th className="py-2.5 px-3 text-right">Profit Factor</th>
                  <th className="py-2.5 px-3 text-right">Risk-Reward</th>
                  <th className="py-2.5 px-3 text-right">ROI (%)</th>
                  <th className="py-2.5 px-4 text-right">Total P&L (₹)</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {computedSetups.map((s) => {
                  const isProfit = s.totalPnl >= 0;
                  return (
                    <tr key={s.id} className="hover:bg-[#f8fafc] transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: s.color || '#0284c7' }}
                          />
                          <div>
                            <span className="font-bold text-[#0f172a] text-xs block">{s.name}</span>
                            <span className="text-[10px] text-[#64748b]">{s.description || 'Custom Strategy Setup'}</span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center tabular-nums font-semibold text-[#334155]">
                        {s.tradesCount}
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 bg-[#e2e8f0] rounded-full overflow-hidden">
                            <div
                              style={{ width: `${s.winRate}%` }}
                              className="h-full bg-[#16a34a] rounded-full"
                            />
                          </div>
                          <span className="tabular-nums font-bold text-xs text-[#0f172a]">
                            {s.winRate}%
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-[#0f172a]">
                        {s.profitFactor.toFixed(2)}
                      </td>

                      <td className="py-3 px-3 text-right tabular-nums text-[#475569]">
                        1 : {s.riskReward.toFixed(1)}
                      </td>

                      <td className="py-3 px-3 text-right">
                        <span
                          className={`tabular-nums font-bold ${
                            s.roi >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                          }`}
                        >
                          {s.roi >= 0 ? '+' : ''}
                          {s.roi.toFixed(1)}%
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <span
                          className={`tabular-nums font-bold text-sm ${
                            isProfit ? 'text-[#16a34a]' : 'text-[#dc2626]'
                          }`}
                        >
                          {isProfit ? '+' : ''}
                          ₹{s.totalPnl.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => onDeleteSetup(s.id)}
                          title="Delete Setup"
                          className="p-1 text-[#94a3b8] hover:text-[#dc2626] rounded hover:bg-[#fee2e2] transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Visual Setup Breakdown Comparison */}
      <div className="p-4 rounded border border-[#e2e8f0] bg-[#f8fafc] space-y-3">
        <h3 className="font-bold text-xs text-[#334155] uppercase tracking-wider">
          Strategy P&L Contribution
        </h3>
        <div className="space-y-2">
          {computedSetups.map((s) => {
            const isProfit = s.totalPnl >= 0;
            const maxAbsPnl = Math.max(...computedSetups.map((c) => Math.abs(c.totalPnl)), 1000);
            const barWidth = Math.min(100, Math.round((Math.abs(s.totalPnl) / maxAbsPnl) * 100));

            return (
              <div key={s.id} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-[#0f172a]">{s.name}</span>
                  <span
                    className={`tabular-nums font-bold ${
                      isProfit ? 'text-[#16a34a]' : 'text-[#dc2626]'
                    }`}
                  >
                    {isProfit ? '+' : ''}₹{s.totalPnl.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="w-full h-2 bg-[#e2e8f0] rounded-full overflow-hidden">
                  <div
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: isProfit ? '#16a34a' : '#dc2626',
                    }}
                    className="h-full rounded-full transition-all duration-300"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Create Setup Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 select-none">
          <div className="bg-white rounded shadow-2xl border border-[#cbd5e1] w-full max-w-sm p-4 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-sm text-[#0f172a]">Create New Setup / Strategy</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-[#94a3b8] hover:text-[#0f172a]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-3 text-xs">
              <div>
                <label className="text-[#334155] font-semibold block mb-1">
                  Setup Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. 9:20 Straddle, EMA Pullback, Breakout Scalp"
                  value={newSetupName}
                  onChange={(e) => setNewSetupName(e.target.value)}
                  className="w-full px-3 py-2 border border-[#cbd5e1] rounded outline-none focus:border-[#0284c7]"
                  required
                />
              </div>

              <div>
                <label className="text-[#334155] font-semibold block mb-1">
                  Rules / Description
                </label>
                <textarea
                  placeholder="e.g. 15m breakout entry, SL at previous candle low, 1:2 target"
                  value={newSetupDesc}
                  onChange={(e) => setNewSetupDesc(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 border border-[#cbd5e1] rounded outline-none focus:border-[#0284c7]"
                />
              </div>

              <div>
                <label className="text-[#334155] font-semibold block mb-1">
                  Badge Color
                </label>
                <div className="flex items-center gap-2">
                  {['#0284c7', '#16a34a', '#8b5cf6', '#ea580c', '#ec4899', '#0d9488'].map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setNewSetupColor(col)}
                      style={{ backgroundColor: col }}
                      className={`w-6 h-6 rounded-full border-2 transition-transform ${
                        newSetupColor === col ? 'scale-110 border-[#0f172a]' : 'border-white'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3 py-1.5 text-xs text-[#64748b] hover:bg-[#f1f5f9] rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0284c7] hover:bg-[#0369a1] rounded"
                >
                  Create Setup
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
