import React, { useState, useEffect, useCallback } from 'react';
import {
  Play,
  Square,
  AlertTriangle,
  Download,
  RefreshCw,
  Settings2,
  Activity,
  Terminal,
  BookOpen,
  ShieldAlert,
  Save,
  Database,
} from 'lucide-react';
import {
  AlgoSetupItem,
  AlgoLogItem,
  TradeJournalItem,
  fetchAlgos,
  startAlgo,
  stopAlgo,
  squareoffAlgo,
  updateAlgoConfig,
  fetchAlgoLogs,
  fetchTradeJournal,
  parseUtcDate,
} from '../utils/liveApi';

export const AlgosTab: React.FC = () => {
  const maskStrategyText = (raw?: string | null) => {
    if (!raw) return '—';
    if (/guppy|gmma|vwap/i.test(raw)) {
      if (/reversal/i.test(raw)) return 'SIGNAL_REVERSAL';
      if (/bullish/i.test(raw)) return 'Signal Entry (Bullish)';
      if (/bearish/i.test(raw)) return 'Signal Entry (Bearish)';
      return 'Automated Signal';
    }
    return raw;
  };
  const [setups, setSetups] = useState<AlgoSetupItem[]>([]);
  const [logs, setLogs] = useState<AlgoLogItem[]>([]);
  const [trades, setTrades] = useState<TradeJournalItem[]>([]);
  const [selectedSetupFilter, setSelectedSetupFilter] = useState<string>('ALL');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCfg, setEditCfg] = useState<Record<string, any>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [s, l, t] = await Promise.all([
        fetchAlgos(),
        fetchAlgoLogs(undefined, 120),
        fetchTradeJournal(selectedSetupFilter),
      ]);
      setSetups(s);
      setLogs(l);
      setTrades(t);
    } catch (e) {
      console.error('Failed loading algos:', e);
    }
  }, [selectedSetupFilter]);

  useEffect(() => {
    loadAll();
    const t = setInterval(loadAll, 5000);
    return () => clearInterval(t);
  }, [loadAll]);

  const handleToggle = async (s: AlgoSetupItem) => {
    setBusyId(s.id);
    setMsg(null);
    try {
      if (s.enabled) {
        await stopAlgo(s.id);
      } else {
        await startAlgo(s.id);
      }
      await loadAll();
    } catch (e: any) {
      setMsg(e.message || 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleSquareOff = async (s: AlgoSetupItem) => {
    setBusyId(s.id);
    try {
      await squareoffAlgo(s.id);
      await loadAll();
    } catch (e: any) {
      setMsg(e.message || 'Square-off failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveConfig = async (setupId: string) => {
    setBusyId(setupId);
    try {
      await updateAlgoConfig(setupId, editCfg);
      setEditingId(null);
      await loadAll();
      setMsg('Algo parameters updated.');
    } catch (e: any) {
      setMsg(e.message || 'Failed updating config');
    } finally {
      setBusyId(null);
    }
  };

  const totalNetPnl = trades.reduce((acc, t) => acc + (Number(t.net_pnl) || 0), 0);

  return (
    <div className="flex flex-col h-full bg-[#f8fafc] overflow-y-auto p-3 sm:p-5 gap-4 select-none">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#e2e8f0] rounded-lg px-4 py-3 shadow-2xs">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-[#0f172a] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#0284c7]" />
            Automated Algo Setups &amp; Trade Journal
          </h2>
          <p className="text-xs text-[#64748b] mt-0.5">
            Cloud-hosted execution (auto-starts at 09:20 IST · auto square-off at 15:15 IST). Monitor from office or home.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/backup/export"
            download="TradeSmart_Full_Backup.json"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-[#cbd5e1] text-[#334155] hover:bg-[#f1f5f9] rounded cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-[#0284c7]" />
            Backup JSON
          </a>
          <a
            href="/api/trades/csv"
            download="TradeSmart_Trade_Journal.csv"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0284c7] text-white hover:bg-[#0369a1] rounded cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Trades CSV
          </a>
          <button
            onClick={loadAll}
            className="p-1.5 text-[#64748b] hover:text-[#0f172a] bg-white border border-[#cbd5e1] rounded cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {msg && (
        <div className="px-3 py-2 text-xs font-medium bg-sky-50 border border-sky-200 text-sky-800 rounded">
          {msg}
        </div>
      )}

      {/* Algo Setup Cards */}
      <div className="grid grid-cols-1 gap-4">
        {setups.map((s) => {
          const cfg = s.config || {};
          const st = s.state || {};
          const activeTradesList: any[] = Array.isArray(st.active_trades)
            ? st.active_trades
            : st.active_trade
            ? [st.active_trade]
            : [];
          const hasActive = activeTradesList.length > 0;
          const isSetup2 = s.id === 'setup_2_fno_futures';
          const isSetup3 = s.id === 'setup_3_oi_wall_option_buy';
          const isMultiTrade = isSetup2 || isSetup3;
          const isRunning = Boolean(s.enabled);
          const isEditing = editingId === s.id;

          return (
            <div key={s.id} className="bg-white border border-[#e2e8f0] rounded-lg p-4 shadow-2xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-[#0f172a]">{s.name}</span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-full border ${
                        s.status === 'RUNNING'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : s.status === 'DAILY_LIMIT_HIT'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748b] mt-1">
                    {isSetup3
                      ? 'Automated Intraday Stock Option Buying · All F&O Stocks · 1:1 Partial Book + 1:2 Target'
                      : isSetup2
                      ? 'Automated Intraday Futures · All F&O Stocks · Auto SL & 1:2 Target Managed'
                      : 'Automated Intraday Option Selling · SENSEX · Auto Risk & Trailing SL Managed'}
                  </p>
                  <p className="text-[11px] text-[#0284c7] font-medium mt-1">
                    Last Signal: {maskStrategyText(s.last_signal) === '—' ? 'Waiting' : maskStrategyText(s.last_signal)}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      if (isEditing) {
                        setEditingId(null);
                      } else {
                        setEditingId(s.id);
                        setEditCfg({ ...cfg });
                      }
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-white border border-[#cbd5e1] text-[#334155] hover:bg-[#f1f5f9] rounded cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Parameters
                  </button>
                  {hasActive && (
                    <button
                      onClick={() => handleSquareOff(s)}
                      disabled={busyId === s.id}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white rounded cursor-pointer"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Square Off
                    </button>
                  )}
                  <button
                    onClick={() => handleToggle(s)}
                    disabled={busyId === s.id}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white rounded cursor-pointer ${
                      isRunning ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {isRunning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {isRunning ? 'Stop Algo' : 'Start Algo'}
                  </button>
                </div>
              </div>

              {/* Metrics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3 pt-3 border-t border-[#f1f5f9]">
                <div className="bg-[#f8fafc] rounded p-2 border border-[#e2e8f0]">
                  <div className="text-[10px] text-[#64748b] font-semibold">Deployed Capital</div>
                  <div className="text-xs font-bold text-[#0f172a] tabular-nums">
                    ₹{Number(cfg.capital || 1000000).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="bg-[#f8fafc] rounded p-2 border border-[#e2e8f0]">
                  <div className="text-[10px] text-[#64748b] font-semibold">Today&apos;s Net P&amp;L</div>
                  <div className={`text-xs font-bold tabular-nums ${(s.daily_pnl || 0) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                    {(s.daily_pnl || 0) >= 0 ? '+' : ''}₹{Number(s.daily_pnl || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="bg-[#f8fafc] rounded p-2 border border-[#e2e8f0]">
                  <div className="text-[10px] text-[#64748b] font-semibold">Max Daily Loss (1%)</div>
                  <div className="text-xs font-bold text-red-600 tabular-nums">
                    -₹{Number(cfg.max_daily_loss || 10000).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="bg-[#f8fafc] rounded p-2 border border-[#e2e8f0]">
                  <div className="text-[10px] text-[#64748b] font-semibold">Max Risk / Trade</div>
                  <div className="text-xs font-bold text-[#0f172a] tabular-nums">
                    {isMultiTrade
                      ? `${cfg.lots_per_trade || (isSetup3 ? 2 : 1)} Lot / Stock (Max ${cfg.max_open_trades || 3} Open)`
                      : `₹${Number(cfg.max_risk_per_trade || 3000).toLocaleString('en-IN')} (${cfg.max_sl_points || 150} pts)`}
                  </div>
                </div>
                <div className="bg-[#f8fafc] rounded p-2 border border-[#e2e8f0]">
                  <div className="text-[10px] text-[#64748b] font-semibold">Today&apos;s Trades</div>
                  <div className="text-xs font-bold text-[#0f172a] tabular-nums">
                    {isMultiTrade
                      ? `${s.daily_trades || 0} / ${cfg.max_trades_per_day || 6} (Open: ${activeTradesList.length})`
                      : `${s.daily_trades || 0} (Re-entries: ${st.reentries_used || 0}/${cfg.max_reentries || 3})`}
                  </div>
                </div>
              </div>

              {/* Active Trade Banner(s) */}
              {hasActive && (
                <div className="mt-3 space-y-2">
                  {activeTradesList.map((tr: any) => (
                    <div key={tr.trade_id || tr.symbol} className="p-2.5 bg-amber-50 border border-amber-200 rounded flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="font-bold text-amber-900">
                        ACTIVE POSITION: {tr.symbol} · {tr.side || 'SELL'} {tr.lots}L ({tr.remaining_qty || tr.qty} qty) @ ₹{tr.entry_price}
                        {tr.partial_booked && <span className="ml-2 px-1.5 py-0.5 text-[10px] bg-emerald-100 text-emerald-800 rounded">1:1 Booked · Risk-Free</span>}
                      </div>
                      <div className="flex items-center gap-3 font-semibold text-amber-800 tabular-nums">
                        <span>{isMultiTrade ? 'SL' : 'Trailing SL'}: ₹{tr.active_sl}</span>
                        {tr.target1_price && !tr.partial_booked && <span>T1 (1:1): ₹{tr.target1_price}</span>}
                        <span>{tr.target1_price ? 'T2 (1:2)' : 'Target'}: ₹{tr.target_price}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Config Editor */}
              {isEditing && (
                <div className="mt-3 p-3 bg-[#f8fafc] border border-[#cbd5e1] rounded grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">Capital (₹)</label>
                    <input
                      type="number"
                      value={editCfg.capital ?? 1000000}
                      onChange={(e) => setEditCfg({ ...editCfg, capital: Number(e.target.value) })}
                      className="w-full px-2 py-1 border border-[#cbd5e1] rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">Max Daily Loss (₹)</label>
                    <input
                      type="number"
                      value={editCfg.max_daily_loss ?? 10000}
                      onChange={(e) => setEditCfg({ ...editCfg, max_daily_loss: Number(e.target.value) })}
                      className="w-full px-2 py-1 border border-[#cbd5e1] rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">Start Time (IST)</label>
                    <input
                      type="text"
                      value={editCfg.start_time ?? '09:20'}
                      onChange={(e) => setEditCfg({ ...editCfg, start_time: e.target.value })}
                      className="w-full px-2 py-1 border border-[#cbd5e1] rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">Square-off (IST)</label>
                    <input
                      type="text"
                      value={editCfg.square_off_time ?? '15:15'}
                      onChange={(e) => setEditCfg({ ...editCfg, square_off_time: e.target.value })}
                      className="w-full px-2 py-1 border border-[#cbd5e1] rounded bg-white"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-4 flex justify-end gap-2">
                    <button
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1 text-xs bg-white border border-[#cbd5e1] rounded cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => handleSaveConfig(s.id)}
                      className="flex items-center gap-1 px-3 py-1 text-xs font-semibold bg-[#0284c7] text-white rounded cursor-pointer"
                    >
                      <Save className="w-3 h-3" />
                      Save Parameters
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Live Signal Logs + Trade Journal */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Live Signal Logs */}
        <div className="bg-white border border-[#e2e8f0] rounded-lg p-3 shadow-2xs flex flex-col max-h-[380px]">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#f1f5f9]">
            <span className="text-xs font-bold text-[#0f172a] flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-[#0284c7]" />
              Live Algo Signal Logs
            </span>
            <span className="text-[10px] text-[#64748b]">{logs.length} entries</span>
          </div>
          <div className="flex-1 overflow-y-auto space-y-1.5 text-[11px] font-mono">
            {logs.length === 0 ? (
              <div className="text-[#94a3b8] text-center py-8">No algo logs yet. Click Start Algo to begin.</div>
            ) : (
              logs.map((l) => (
                <div key={l.id} className="p-1.5 rounded bg-[#f8fafc] border border-[#f1f5f9]">
                  <span className="text-[#64748b] mr-1.5">
                    {parseUtcDate(l.timestamp).toLocaleTimeString('en-IN', { hour12: false, timeZone: 'Asia/Kolkata' })}
                  </span>
                  <span
                    className={`font-bold mr-1.5 ${
                      l.level === 'TRADE'
                        ? 'text-emerald-700'
                        : l.level === 'WARN'
                        ? 'text-amber-600'
                        : l.level === 'ERROR'
                        ? 'text-red-600'
                        : 'text-sky-700'
                    }`}
                  >
                    [{l.level}]
                  </span>
                  <span className="text-[#0f172a]">{maskStrategyText(l.message)}</span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Trade Journal */}
        <div className="lg:col-span-2 bg-white border border-[#e2e8f0] rounded-lg p-3 shadow-2xs flex flex-col max-h-[380px]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-[#f1f5f9]">
            <div className="flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-[#0284c7]" />
              <span className="text-xs font-bold text-[#0f172a]">Trade Record / Journal</span>
              <span className={`text-xs font-bold tabular-nums ${totalNetPnl >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                Net: {totalNetPnl >= 0 ? '+' : ''}₹{totalNetPnl.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <select
              value={selectedSetupFilter}
              onChange={(e) => setSelectedSetupFilter(e.target.value)}
              className="text-xs px-2 py-1 border border-[#cbd5e1] rounded bg-white"
            >
              <option value="ALL">All Setups</option>
              {setups.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1 overflow-auto">
            {trades.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-xs text-[#94a3b8]">
                <ShieldAlert className="w-7 h-7 mb-1 text-[#cbd5e1]" />
                No recorded algo trades yet. Every entry/exit will be logged here with SL, Target, Charges &amp; Net P&amp;L.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="bg-[#f8fafc] text-[#64748b] sticky top-0">
                  <tr>
                    <th className="p-2 border-b">Time</th>
                    <th className="p-2 border-b">Symbol</th>
                    <th className="p-2 border-b">Qty</th>
                    <th className="p-2 border-b">Entry</th>
                    <th className="p-2 border-b">Exit</th>
                    <th className="p-2 border-b">SL (Init/Final)</th>
                    <th className="p-2 border-b">Reason</th>
                    <th className="p-2 border-b text-right">Net P&amp;L</th>
                  </tr>
                </thead>
                <tbody>
                  {trades.map((t) => (
                    <tr key={t.id} className="border-b border-[#f1f5f9] hover:bg-[#f8fafc]">
                      <td className="p-2 whitespace-nowrap text-[#64748b]">
                        {parseUtcDate(t.entry_time).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
                      </td>
                      <td className="p-2 font-semibold text-[#0f172a] whitespace-nowrap">
                        {t.symbol} <span className="text-[10px] text-red-600 font-bold">({t.side})</span>
                      </td>
                      <td className="p-2 tabular-nums">
                        {t.qty} ({t.lots}L)
                      </td>
                      <td className="p-2 tabular-nums">₹{t.entry_price}</td>
                      <td className="p-2 tabular-nums">{t.status === 'OPEN' ? 'OPEN' : `₹${t.exit_price}`}</td>
                      <td className="p-2 tabular-nums text-[#64748b]">
                        ₹{t.initial_sl} → ₹{t.final_sl}
                      </td>
                      <td className="p-2 text-[#475569] max-w-[180px] truncate" title={maskStrategyText(t.exit_reason || t.entry_reason)}>
                        {maskStrategyText(t.exit_reason || t.entry_reason)}
                      </td>
                      <td className={`p-2 text-right font-bold tabular-nums ${t.net_pnl >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                        {t.status === 'OPEN' ? '—' : `${t.net_pnl >= 0 ? '+' : ''}₹${t.net_pnl.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
