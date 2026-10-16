import React, { useState } from 'react';
import { AccountFunds } from '../types/trading';
import { Wallet, ShieldCheck, RefreshCw, CheckCircle2, Clock, Cloud } from 'lucide-react';

interface FundsTabProps {
  funds: AccountFunds;
  onResetCapital: (newCapital: number) => void;
  onOpenNetlify?: () => void;
}

export const FundsTab: React.FC<FundsTabProps> = ({
  funds,
  onResetCapital,
}) => {
  const [customCapitalInput, setCustomCapitalInput] = useState<string>('10000000');
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);

  const handleReset = (amount: number) => {
    onResetCapital(amount);
    setShowResetConfirm(false);
  };

  const isNetPositive = funds.netPnl >= 0;

  return (
    <div className="flex flex-col h-full bg-white select-none overflow-y-auto p-4 lg:p-6 space-y-6">
      
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-[#f8fafc] border border-[#e2e8f0] rounded">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded bg-[#e0f2fe] flex items-center justify-center text-[#0284c7]">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#0f172a]">Trading Capital & Margin Account (₹1.00 Cr Balance)</h2>
            <p className="text-xs text-[#64748b]">
              Dynamic SPAN & Exposure engine supporting multi-segment spread hedging across NSE, BSE, and MCX.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowResetConfirm(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#475569] hover:text-[#0f172a] bg-white border border-[#cbd5e1] hover:bg-[#f1f5f9] rounded transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reset Capital / Account</span>
          </button>
        </div>
      </div>

      {/* Main Funds Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        
        {/* Available Margin Card */}
        <div className="border border-[#e2e8f0] rounded overflow-hidden">
          <div className="px-4 py-3 bg-[#f8fafc] border-b border-[#e2e8f0] flex items-center justify-between">
            <span className="font-bold text-xs text-[#334155] uppercase tracking-wider">Trading Margins & Balance</span>
            <span className="text-[11px] font-semibold text-[#0284c7]">NSE · BSE · MCX</span>
          </div>

          <div className="p-4 space-y-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#64748b]">Available Cash Margin</span>
              <span className="tabular-nums text-base font-bold text-[#0f172a]">
                ₹{funds.availableCash.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#f1f5f9]">
              <span className="text-[#64748b]">Used Margin (Hedged Net)</span>
              <span className="tabular-nums font-semibold text-[#dc2626]">
                ₹{funds.usedMargin.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div className="flex items-center justify-between pl-3 text-[11px] text-[#94a3b8]">
              <span>Gross Standalone Margin</span>
              <span className="tabular-nums">
                ₹{funds.grossMargin.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>

            {funds.hedgeDiscount > 0 && (
              <div className="flex items-center justify-between pl-3 text-[11px] text-[#16a34a]">
                <span className="flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3 h-3" />
                  Portfolio Hedge Margin Benefit
                </span>
                <span className="tabular-nums font-bold">
                  -₹{funds.hedgeDiscount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-[#f1f5f9]">
              <span className="text-[#64748b]">Realized P&L</span>
              <span
                className={`tabular-nums font-semibold ${
                  funds.realizedPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                }`}
              >
                {funds.realizedPnl >= 0 ? '+' : ''}
                ₹{funds.realizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[#64748b]">Unrealized MTM P&L</span>
              <span
                className={`tabular-nums font-semibold ${
                  funds.unrealizedPnl >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                }`}
              >
                {funds.unrealizedPnl >= 0 ? '+' : ''}
                ₹{funds.unrealizedPnl.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[#e2e8f0] font-bold text-sm">
              <span className="text-[#0f172a]">Total Net P&L</span>
              <span
                className={`tabular-nums ${
                  isNetPositive ? 'text-[#16a34a]' : 'text-[#dc2626]'
                }`}
              >
                {isNetPositive ? '+' : ''}
                ₹{funds.netPnl.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>

        {/* Capital Allocation & Presets */}
        <div className="border border-[#e2e8f0] rounded overflow-hidden">
          <div className="px-4 py-3 bg-[#f8fafc] border-b border-[#e2e8f0]">
            <span className="font-bold text-xs text-[#334155] uppercase tracking-wider">Account Allocation & Rules</span>
          </div>

          <div className="p-4 space-y-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#64748b]">Current Starting Capital</span>
              <span className="tabular-nums font-bold text-[#0f172a]">
                ₹{funds.startingCapital.toLocaleString('en-IN', { minimumFractionDigits: 2 })} (₹1.00 Cr)
              </span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#f1f5f9]">
              <div className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#ea580c]" />
                <span className="text-[#0f172a] font-semibold">MIS Order Cutoff Time</span>
              </div>
              <span className="tabular-nums font-bold text-[#ea580c]">
                03:10 PM IST
              </span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#f1f5f9]">
              <div className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#dc2626]" />
                <span className="text-[#0f172a] font-semibold">Broker MIS Auto Square-Off</span>
              </div>
              <span className="tabular-nums font-bold text-[#dc2626]">
                03:15 PM IST
              </span>
            </div>

            <div className="pt-3 border-t border-[#e2e8f0] space-y-2">
              <span className="text-xs font-semibold text-[#475569] block">Quick Capital Presets:</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleReset(10000000)}
                  className="px-3 py-2 text-xs font-semibold bg-[#f0f9ff] text-[#0284c7] hover:bg-[#e0f2fe] border border-[#0284c7]/20 rounded transition-colors"
                >
                  ₹1,00,00,000 (1 Crore - Default)
                </button>
                <button
                  onClick={() => handleReset(50000000)}
                  className="px-3 py-2 text-xs font-semibold bg-[#f0f9ff] text-[#0284c7] hover:bg-[#e0f2fe] border border-[#0284c7]/20 rounded transition-colors"
                >
                  ₹5,00,00,000 (5 Crores)
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Capital Reset Confirmation Modal */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 select-none">
          <div className="bg-white rounded shadow-2xl border border-[#cbd5e1] w-full max-w-sm p-4 space-y-4">
            <h3 className="font-bold text-sm text-[#0f172a]">Reset Virtual Capital</h3>
            <p className="text-xs text-[#64748b]">
              This will update your capital balance, square off all open positions, and refresh your ledger.
            </p>

            <div>
              <label className="text-xs font-semibold text-[#334155] block mb-1">
                Enter Capital (₹):
              </label>
              <input
                type="number"
                value={customCapitalInput}
                onChange={(e) => setCustomCapitalInput(e.target.value)}
                className="w-full px-3 py-2 border border-[#cbd5e1] rounded text-xs font-semibold tabular-nums"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                onClick={() => setShowResetConfirm(false)}
                className="px-3 py-1.5 text-xs text-[#64748b] hover:bg-[#f1f5f9] rounded"
              >
                Cancel
              </button>
              <button
                onClick={() => handleReset(parseFloat(customCapitalInput) || 10000000)}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#dc2626] hover:bg-[#b91c1c] rounded"
              >
                Reset Capital
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
