import React, { useState } from 'react';
import { OrderItem } from '../types/trading';
import { CheckCircle2, XCircle, Clock, Ban, Filter, AlertCircle } from 'lucide-react';

interface OrdersTabProps {
  orders: OrderItem[];
  onCancelOrder?: (orderId: string) => void;
}

export const OrdersTab: React.FC<OrdersTabProps> = ({ orders, onCancelOrder }) => {
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  const filteredOrders = filterStatus === 'ALL'
    ? orders
    : orders.filter((o) => o.status === filterStatus);

  const openOrdersCount = orders.filter((o) => o.status === 'OPEN').length;

  return (
    <div className="flex flex-col h-full bg-white select-none">
      
      {/* Subheader Filters */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#e5e5e5] bg-[#fafafa]">
        <div className="flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-[#387ed1]" />
          <span className="text-xs font-semibold text-[#555]">Filter:</span>
          {[
            { key: 'ALL', label: `All (${orders.length})` },
            { key: 'OPEN', label: `Pending / Open (${openOrdersCount})` },
            { key: 'COMPLETE', label: 'Executed' },
            { key: 'REJECTED', label: 'Rejected' },
            { key: 'CANCELLED', label: 'Cancelled' },
          ].map((status) => (
            <button
              key={status.key}
              onClick={() => setFilterStatus(status.key)}
              className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                filterStatus === status.key
                  ? 'bg-[#0284c7] text-white shadow-2xs'
                  : 'bg-white text-[#64748b] hover:bg-[#f1f5f9] border border-[#cbd5e1]'
              }`}
            >
              {status.label}
            </button>
          ))}
        </div>
      </div>

      {/* Orders Table */}
      <div className="flex-1 overflow-x-auto overflow-y-auto">
        {filteredOrders.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center text-[#888]">
            <Clock className="w-10 h-10 text-[#d0d0d0] mb-2 stroke-1" />
            <p className="text-sm font-semibold text-[#555]">No orders found</p>
            <p className="text-xs text-[#999] mt-1">
              Limit pending orders, executions, and risk-rejected orders will appear here.
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#f8f9fa] text-[#666] font-semibold border-b border-[#e5e5e5] text-[11px]">
                <th className="py-2.5 px-4">Time</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Instrument</th>
                <th className="py-2.5 px-3">Product</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3 text-right">Price (₹)</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-4">Notes / Execution Status</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f0f0f0]">
              {filteredOrders.map((order) => {
                const isBuy = order.transactionType === 'BUY';
                return (
                  <tr key={order.id} className="hover:bg-[#f9fbfd] transition-colors">
                    <td className="py-3 px-4 tabular-nums text-[#666] text-[11px]">
                      {new Date(order.placedAt).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>

                    <td className="py-3 px-3">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          isBuy ? 'bg-[#e8f1fb] text-[#387ed1]' : 'bg-[#fdeee9] text-[#ff5722]'
                        }`}
                      >
                        {order.transactionType}
                      </span>
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex flex-col">
                        <span className="font-semibold text-[#333]">{order.symbol}</span>
                        <span className="text-[10px] text-[#888]">{order.strategyTag}</span>
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <span className="text-[11px] font-medium text-[#555]">{order.product}</span>
                    </td>

                    <td className="py-3 px-3 text-right tabular-nums font-semibold text-[#333]">
                      {order.quantity}
                    </td>

                    <td className="py-3 px-3 text-right tabular-nums text-[#444]">
                      {order.price.toFixed(2)}
                    </td>

                    <td className="py-3 px-3">
                      {order.status === 'COMPLETE' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#16a34a]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          COMPLETE
                        </span>
                      )}
                      {order.status === 'REJECTED' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#dc2626]">
                          <XCircle className="w-3.5 h-3.5" />
                          REJECTED
                        </span>
                      )}
                      {order.status === 'OPEN' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#ea580c] px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200">
                          <Clock className="w-3.5 h-3.5 animate-pulse" />
                          OPEN / PENDING
                        </span>
                      )}
                      {order.status === 'CANCELLED' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748b]">
                          <Ban className="w-3.5 h-3.5" />
                          CANCELLED
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-[#666] text-[11px] max-w-xs">
                      {order.statusMessage || (order.status === 'OPEN' ? `Waiting for LTP to hit ₹${order.price.toFixed(2)}` : 'Executed')}
                    </td>

                    <td className="py-3 px-3 text-right">
                      {order.status === 'OPEN' && (
                        <button
                          onClick={() => onCancelOrder?.(order.id)}
                          className="px-2.5 py-1 text-[11px] font-bold text-red-600 hover:text-white bg-red-50 hover:bg-red-600 border border-red-200 rounded transition-all cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
