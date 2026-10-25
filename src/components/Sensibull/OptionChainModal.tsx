import React, { useState } from 'react';
import { OptionChainRow } from '../../utils/payoffEngine';
import { X, Check, Search, Calendar, ChevronDown, Layers } from 'lucide-react';

interface OptionChainModalProps {
  isOpen: boolean;
  onClose: () => void;
  underlying: string;
  spotPrice: number;
  rows: OptionChainRow[];
  selectedExpiry: string;
  availableExpiries: string[];
  onSelectExpiry: (exp: string) => void;
  onAddLeg: (leg: {
    symbol: string;
    strike: number;
    optionType: 'CE' | 'PE';
    transactionType: 'BUY' | 'SELL';
    price: number;
    expiry: string;
  }) => void;
  lotSize: number;
}

export const OptionChainModal: React.FC<OptionChainModalProps> = ({
  isOpen,
  onClose,
  underlying,
  spotPrice,
  rows,
  selectedExpiry,
  availableExpiries,
  onSelectExpiry,
  onAddLeg,
  lotSize,
}) => {
  const [selectedLots, setSelectedLots] = useState<number>(1);
  const [addedCount, setAddedCount] = useState<number>(0);

  if (!isOpen) return null;

  const handleLegClick = (
    symbol: string,
    strike: number,
    optionType: 'CE' | 'PE',
    transactionType: 'BUY' | 'SELL',
    price: number
  ) => {
    onAddLeg({
      symbol,
      strike,
      optionType,
      transactionType,
      price,
      expiry: selectedExpiry,
    });
    setAddedCount(prev => prev + 1);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 select-none">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-150">
        
        {/* Top Header */}
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-sky-100 text-[#0284c7] flex items-center justify-center font-bold">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-base text-slate-900 leading-tight">
                  {underlying} Option Chain
                </h3>
                <span className="text-xs font-bold text-slate-600 bg-slate-200 px-2 py-0.5 rounded">
                  Spot: ₹{spotPrice.toLocaleString('en-IN', { minimumFractionDigits: 1 })}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Click +B (Buy) or +S (Sell) to add legs to your strategy
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Expiry Selector */}
            <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <select
                value={selectedExpiry}
                onChange={(e) => onSelectExpiry(e.target.value)}
                className="font-bold text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                {availableExpiries.map((exp) => (
                  <option key={exp} value={exp}>{exp}</option>
                ))}
              </select>
            </div>

            <button
              onClick={onClose}
              className="text-slate-400 hover:text-slate-800 p-1 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Option Chain Table */}
        <div className="overflow-y-auto flex-1 p-2 text-xs">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-600 text-[11px] font-bold border-b border-slate-300">
                <th className="py-2 px-3 text-left">CALL LTP</th>
                <th className="py-2 px-2 text-center">CALL ACTION</th>
                <th className="py-2 px-4 text-center bg-slate-200 text-slate-800">STRIKE</th>
                <th className="py-2 px-2 text-center">PUT ACTION</th>
                <th className="py-2 px-3 text-right">PUT LTP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {rows.map((r) => {
                const isAtm = r.isAtm;
                return (
                  <tr
                    key={r.strike}
                    className={`hover:bg-sky-50/50 transition-colors ${
                      isAtm ? 'bg-amber-50 font-bold border-y-2 border-amber-300' : ''
                    }`}
                  >
                    {/* Call LTP */}
                    <td className="py-2 px-3 text-left tabular-nums text-slate-800 font-bold">
                      ₹{r.callLtp.toFixed(2)}
                    </td>

                    {/* Call Actions */}
                    <td className="py-2 px-2 text-center">
                      <div className="inline-flex gap-1">
                        <button
                          onClick={() => handleLegClick(r.callSymbol, r.strike, 'CE', 'BUY', r.callLtp)}
                          className="px-2 py-0.5 rounded text-[11px] font-extrabold bg-blue-100 text-blue-700 hover:bg-blue-600 hover:text-white transition-colors cursor-pointer"
                          title="Buy Call"
                        >
                          +B
                        </button>
                        <button
                          onClick={() => handleLegClick(r.callSymbol, r.strike, 'CE', 'SELL', r.callLtp)}
                          className="px-2 py-0.5 rounded text-[11px] font-extrabold bg-red-100 text-red-700 hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
                          title="Sell Call"
                        >
                          +S
                        </button>
                      </div>
                    </td>

                    {/* Strike */}
                    <td
                      className={`py-2 px-4 text-center tabular-nums text-sm font-extrabold ${
                        isAtm ? 'bg-amber-200 text-amber-900' : 'bg-slate-100 text-slate-900'
                      }`}
                    >
                      {r.strike}
                      {isAtm && <span className="ml-1 text-[9px] text-amber-800 font-black">ATM</span>}
                    </td>

                    {/* Put Actions */}
                    <td className="py-2 px-2 text-center">
                      <div className="inline-flex gap-1">
                        <button
                          onClick={() => handleLegClick(r.putSymbol, r.strike, 'PE', 'BUY', r.putLtp)}
                          className="px-2 py-0.5 rounded text-[11px] font-extrabold bg-blue-100 text-blue-700 hover:bg-blue-600 hover:text-white transition-colors cursor-pointer"
                          title="Buy Put"
                        >
                          +B
                        </button>
                        <button
                          onClick={() => handleLegClick(r.putSymbol, r.strike, 'PE', 'SELL', r.putLtp)}
                          className="px-2 py-0.5 rounded text-[11px] font-extrabold bg-red-100 text-red-700 hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
                          title="Sell Put"
                        >
                          +S
                        </button>
                      </div>
                    </td>

                    {/* Put LTP */}
                    <td className="py-2 px-3 text-right tabular-nums text-slate-800 font-bold">
                      ₹{r.putLtp.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
          <div className="text-slate-600 font-medium">
            {addedCount > 0 ? (
              <span className="text-emerald-700 font-bold">
                ✓ {addedCount} leg{addedCount > 1 ? 's' : ''} added to builder!
              </span>
            ) : (
              <span>Lot Size: <strong>{lotSize} Qty</strong></span>
            )}
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-[#0284c7] hover:bg-[#0369a1] text-white font-bold rounded-lg transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
