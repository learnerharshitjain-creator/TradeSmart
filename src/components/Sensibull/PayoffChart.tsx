import React, { useState, useMemo, useRef } from 'react';
import { PayoffPoint } from '../../utils/payoffEngine';

interface PayoffChartProps {
  data: PayoffPoint[];
  currentSpot: number;
  daysToExpiry: number;
  targetDaysElapsed: number;
  onTargetDaysChange: (days: number) => void;
  projectedProfitAtSpot?: number;
  strikes?: number[];
  height?: number;
}

export const PayoffChart: React.FC<PayoffChartProps> = ({
  data,
  currentSpot,
  daysToExpiry,
  targetDaysElapsed,
  onTargetDaysChange,
  projectedProfitAtSpot = 82,
  strikes = [4800, 4900],
  height = 380,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Coordinate bounds with Sensibull-matched round 5000 intervals
  const { minX, maxX, minY, maxY, yTicks } = useMemo(() => {
    if (!data || data.length === 0) {
      return { minX: 4300, maxX: 5100, minY: -15000, maxY: 6000, yTicks: [5000, 0, -5000, -10000] };
    }
    const minX = data[0].underlyingPrice;
    const maxX = data[data.length - 1].underlyingPrice;

    let minVal = 0;
    let maxVal = 0;
    data.forEach((d) => {
      if (d.expiryPnl < minVal) minVal = d.expiryPnl;
      if (d.expiryPnl > maxVal) maxVal = d.expiryPnl;
      if (d.targetPnl < minVal) minVal = d.targetPnl;
      if (d.targetPnl > maxVal) maxVal = d.targetPnl;
    });

    const topCeil = Math.max(maxVal > 0 ? maxVal * 1.3 : 4000, 4000);
    const bottomFloor = Math.min(minVal < 0 ? minVal * 1.15 : -8000, -8000);

    // Dynamic clean round ticks that always include 0
    const span = topCeil - bottomFloor;
    const rawStep = span / 5;
    let step = 5000;
    if (rawStep < 1500) step = 1000;
    else if (rawStep < 3500) step = 2500;
    else if (rawStep < 7500) step = 5000;
    else step = 10000;

    const ticks: number[] = [0];
    for (let t = step; t <= topCeil; t += step) ticks.unshift(t);
    for (let t = -step; t >= bottomFloor; t -= step) ticks.push(t);

    return {
      minX,
      maxX,
      minY: bottomFloor,
      maxY: topCeil,
      yTicks: ticks,
    };
  }, [data]);

  const padding = { top: 35, right: 35, bottom: 45, left: 65 };
  const chartWidth = 780;
  const chartHeight = height;

  const innerWidth = chartWidth - padding.left - padding.right;
  const innerHeight = chartHeight - padding.top - padding.bottom;

  const scaleX = (x: number) => {
    if (maxX === minX) return padding.left;
    return padding.left + ((x - minX) / (maxX - minX)) * innerWidth;
  };

  const scaleY = (y: number) => {
    if (maxY === minY) return padding.top + innerHeight / 2;
    return padding.top + innerHeight - ((y - minY) / (maxY - minY)) * innerHeight;
  };

  const zeroY = scaleY(0);
  const spotX = scaleX(currentSpot);

  // Expiry Line Path
  const expiryPath = useMemo(() => {
    if (!data || data.length === 0) return '';
    return data.reduce((acc, pt, i) => {
      const x = scaleX(pt.underlyingPrice);
      const y = scaleY(pt.expiryPnl);
      return i === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
    }, '');
  }, [data, minX, maxX, minY, maxY]);

  // Target / Today Line Path
  const targetPath = useMemo(() => {
    if (!data || data.length === 0) return '';
    return data.reduce((acc, pt, i) => {
      const x = scaleX(pt.underlyingPrice);
      const y = scaleY(pt.targetPnl);
      return i === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
    }, '');
  }, [data, minX, maxX, minY, maxY]);

  // Profit Area Polygon (Above 0)
  const profitAreaPath = useMemo(() => {
    if (!data || data.length === 0) return '';
    const pointsAbove = data.filter(d => d.expiryPnl >= 0);
    if (pointsAbove.length === 0) return '';
    const firstX = scaleX(pointsAbove[0].underlyingPrice);
    const lastX = scaleX(pointsAbove[pointsAbove.length - 1].underlyingPrice);
    const lineSegment = pointsAbove.map(pt => `${scaleX(pt.underlyingPrice)} ${scaleY(pt.expiryPnl)}`).join(' L ');
    return `M ${firstX} ${zeroY} L ${lineSegment} L ${lastX} ${zeroY} Z`;
  }, [data, minX, maxX, minY, maxY, zeroY]);

  // Loss Area Polygon (Below 0)
  const lossAreaPath = useMemo(() => {
    if (!data || data.length === 0) return '';
    const pointsBelow = data.filter(d => d.expiryPnl <= 0);
    if (pointsBelow.length === 0) return '';
    const firstX = scaleX(pointsBelow[0].underlyingPrice);
    const lastX = scaleX(pointsBelow[pointsBelow.length - 1].underlyingPrice);
    const lineSegment = pointsBelow.map(pt => `${scaleX(pt.underlyingPrice)} ${scaleY(pt.expiryPnl)}`).join(' L ');
    return `M ${firstX} ${zeroY} L ${lineSegment} L ${lastX} ${zeroY} Z`;
  }, [data, minX, maxX, minY, maxY, zeroY]);

  // X-axis uniform strike marks (adaptive step)
  const xTicks = useMemo(() => {
    if (!data || data.length === 0) return [];
    const ticks: number[] = [];
    const span = maxX - minX;
    const step = span > 8000 ? 500 : span > 3000 ? 200 : span > 800 ? 100 : 50;
    const start = Math.ceil(minX / step) * step;
    for (let x = start; x <= maxX; x += step) {
      ticks.push(x);
    }
    return ticks;
  }, [minX, maxX]);

  // Zero-crossing percentage for gradient transition
  const zeroPercent = useMemo(() => {
    return Math.max(0, Math.min(100, (zeroY / chartHeight) * 100));
  }, [zeroY, chartHeight]);

  // Hover & Touch detection
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!data || data.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * chartWidth;
    const clampedX = Math.max(padding.left, Math.min(padding.left + innerWidth, svgX));
    const approxPrice = minX + ((clampedX - padding.left) / innerWidth) * (maxX - minX);

    let bestIdx = 0;
    let bestDist = Infinity;
    data.forEach((d, idx) => {
      const dist = Math.abs(d.underlyingPrice - approxPrice);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });
    setHoverIdx(bestIdx);
  };

  const handleTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    if (!data || data.length === 0 || !e.touches || e.touches.length === 0) return;
    const touch = e.touches[0];
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((touch.clientX - rect.left) / rect.width) * chartWidth;
    const clampedX = Math.max(padding.left, Math.min(padding.left + innerWidth, svgX));
    const approxPrice = minX + ((clampedX - padding.left) / innerWidth) * (maxX - minX);

    let bestIdx = 0;
    let bestDist = Infinity;
    data.forEach((d, idx) => {
      const dist = Math.abs(d.underlyingPrice - approxPrice);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });
    setHoverIdx(bestIdx);
  };

  const hoverPt = hoverIdx !== null && data ? data[hoverIdx] : null;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs select-none">
      
      {/* Sensibull Top Nav: Tabs & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2 pb-2.5 border-b border-slate-100">
        
        {/* Left: Payoff Graph / Payoff Table Toggle */}
        <div className="flex items-center gap-2">
          <button className="px-3 py-1 bg-blue-50 text-[#0284c7] font-bold text-xs rounded border border-blue-200">
            Payoff Graph
          </button>
          <span className="text-xs text-slate-400 font-medium">Payoff Table</span>
        </div>

        {/* Center: Sensibull Color Legend */}
        <div className="flex items-center gap-4 text-xs font-semibold">
          <div className="flex items-center gap-1.5 text-[#059669]">
            <span className="w-3.5 h-1 bg-[#059669] rounded-full" />
            <span>On Expiry</span>
          </div>
          <div className="flex items-center gap-1.5 text-[#0284c7]">
            <span className="w-3.5 h-1 bg-[#0284c7] rounded-full" />
            <span>On Target Date</span>
          </div>
        </div>

        {/* Target Date Slider */}
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-50 px-2.5 py-1 rounded border border-slate-200">
          <span className="text-slate-500 text-[11px]">Target Date:</span>
          <input
            type="range"
            min={0}
            max={Math.max(1, daysToExpiry)}
            value={targetDaysElapsed}
            onChange={(e) => onTargetDaysChange(Number(e.target.value))}
            className="w-20 h-1.5 bg-slate-300 rounded appearance-none cursor-pointer accent-[#0284c7]"
          />
          <span className="font-bold text-[#0284c7] tabular-nums text-[11px]">
            {targetDaysElapsed === 0 ? 'Today (T+0)' : `+${targetDaysElapsed}d`}
          </span>
        </div>
      </div>

      {/* SVG Payoff Chart */}
      <div className="w-full relative overflow-hidden" ref={containerRef}>
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full h-auto cursor-crosshair touch-none"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          onTouchStart={handleTouchMove}
          onTouchMove={handleTouchMove}
          onTouchEnd={() => setHoverIdx(null)}
        >
          <defs>
            {/* Profit Hatch Pattern (Sensibull Style) */}
            <pattern id="profitHatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="#10b981" strokeWidth="1" strokeOpacity="0.25" />
            </pattern>
            {/* Loss Hatch Pattern (Sensibull Style) */}
            <pattern id="lossHatch" width="8" height="8" patternTransform="rotate(-45 0 0)" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="8" stroke="#ef4444" strokeWidth="1" strokeOpacity="0.22" />
            </pattern>

            {/* Sensibull Dual Expiry Gradient: Green in Profit Zone (y < zeroY), Red in Loss Zone (y > zeroY) */}
            <linearGradient id="sensibullExpiryGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#059669" />
              <stop offset={`${zeroPercent}%`} stopColor="#059669" />
              <stop offset={`${zeroPercent + 0.1}%`} stopColor="#ef4444" />
              <stop offset="100%" stopColor="#ef4444" />
            </linearGradient>
          </defs>

          {/* Shaded Profit Hatch Zone */}
          {profitAreaPath && (
            <>
              <path d={profitAreaPath} fill="rgba(16, 185, 129, 0.10)" />
              <path d={profitAreaPath} fill="url(#profitHatch)" />
            </>
          )}

          {/* Shaded Loss Hatch Zone */}
          {lossAreaPath && (
            <>
              <path d={lossAreaPath} fill="rgba(239, 68, 68, 0.08)" />
              <path d={lossAreaPath} fill="url(#lossHatch)" />
            </>
          )}

          {/* Zero Axis Line */}
          <line
            x1={padding.left}
            y1={zeroY}
            x2={padding.left + innerWidth}
            y2={zeroY}
            stroke="#cbd5e1"
            strokeWidth="1.2"
            strokeDasharray="4 3"
          />

          {/* Horizontal Grid lines for round ticks */}
          {yTicks.map((tick) => {
            const y = scaleY(tick);
            return (
              <g key={tick}>
                <line
                  x1={padding.left}
                  y1={y}
                  x2={padding.left + innerWidth}
                  y2={y}
                  stroke="#f1f5f9"
                  strokeWidth="1"
                />
                <text
                  x={padding.left - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize="10"
                  fill="#64748b"
                  fontWeight="600"
                  className="tabular-nums"
                >
                  {tick.toLocaleString('en-IN')}
                </text>
              </g>
            );
          })}

          {/* X Axis Labels (Round Strikes: 4500, 4600, 4700, 4800, 4900) */}
          {xTicks.map((xVal) => {
            const x = scaleX(xVal);
            if (x < padding.left + 5 || x > padding.left + innerWidth - 5) return null;
            return (
              <text
                key={xVal}
                x={x}
                y={padding.top + innerHeight + 18}
                textAnchor="middle"
                fontSize="10"
                fill="#64748b"
                fontWeight="500"
                className="tabular-nums"
              >
                {xVal.toLocaleString('en-IN')}
              </text>
            );
          })}

          {/* Vertical Dotted Lines at Strategy Strikes (e.g. 4800, 4900) */}
          {strikes.map((stk) => {
            const x = scaleX(stk);
            if (x < padding.left || x > padding.left + innerWidth) return null;
            return (
              <line
                key={`strike-${stk}`}
                x1={x}
                y1={padding.top}
                x2={x}
                y2={padding.top + innerHeight}
                stroke="#cbd5e1"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            );
          })}

          {/* Spot Price Vertical Line & Sensibull Pill Marker */}
          {spotX >= padding.left && spotX <= padding.left + innerWidth && (
            <g>
              <line
                x1={spotX}
                y1={padding.top + 16}
                x2={spotX}
                y2={padding.top + innerHeight}
                stroke="#10b981"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />
              {/* Sensibull Top Current Price Badge */}
              <rect
                x={spotX - 52}
                y={padding.top - 8}
                width={104}
                height={20}
                fill="#ffffff"
                stroke="#cbd5e1"
                strokeWidth="1"
                rx="4"
              />
              <text
                x={spotX}
                y={padding.top + 5}
                textAnchor="middle"
                fill="#0f172a"
                fontSize="9.5"
                fontWeight="bold"
                className="tabular-nums"
              >
                Current price: {currentSpot.toFixed(2)}
              </text>
            </g>
          )}

          {/* Expiry Line (Green in Profit Zone, Red in Loss Zone - Sensibull Exact Style) */}
          {expiryPath && (
            <path
              d={expiryPath}
              fill="none"
              stroke="url(#sensibullExpiryGrad)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Today / Target Date Curve (Deep Sky Blue Curve) */}
          {targetPath && (
            <path
              d={targetPath}
              fill="none"
              stroke="#0284c7"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Hover Crosshair & Indicators */}
          {hoverPt && (
            <g>
              <line
                x1={scaleX(hoverPt.underlyingPrice)}
                y1={padding.top}
                x2={scaleX(hoverPt.underlyingPrice)}
                y2={padding.top + innerHeight}
                stroke="#0284c7"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
              <circle
                cx={scaleX(hoverPt.underlyingPrice)}
                cy={scaleY(hoverPt.expiryPnl)}
                r="4"
                fill={hoverPt.expiryPnl >= 0 ? '#10b981' : '#ef4444'}
                stroke="#ffffff"
                strokeWidth="2"
              />
              <circle
                cx={scaleX(hoverPt.underlyingPrice)}
                cy={scaleY(hoverPt.targetPnl)}
                r="3.5"
                fill="#0284c7"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </g>
          )}
        </svg>

        {/* Sensibull Projected Profit Badge at Spot */}
        <div className="flex justify-center -mt-2">
          <div className="bg-[#059669] text-white text-[11px] font-bold px-3 py-1 rounded shadow-xs inline-flex items-center gap-1.5 cursor-default">
            <span>Projected profit:</span>
            <span className="tabular-nums font-black">
              {projectedProfitAtSpot >= 0 ? '+' : ''}{projectedProfitAtSpot}
            </span>
            <span className="opacity-95 font-medium">(+0.22%)</span>
          </div>
        </div>

        {/* Hover Tooltip Box */}
        {hoverPt && (
          <div
            className="absolute top-2 pointer-events-none bg-slate-900/95 backdrop-blur-xs text-white p-2.5 rounded-lg shadow-xl text-xs space-y-1 z-20"
            style={{
              left: `${Math.min(80, Math.max(15, (scaleX(hoverPt.underlyingPrice) / chartWidth) * 100))}%`,
              transform: 'translateX(-50%)',
            }}
          >
            <div className="font-extrabold text-[11px] text-slate-300 border-b border-slate-700 pb-1">
              Price: <span className="text-white">₹{hoverPt.underlyingPrice.toFixed(1)}</span>
            </div>
            <div className="flex items-center justify-between gap-3 text-[11px]">
              <span className="text-emerald-400 font-bold">On Expiry:</span>
              <span
                className={`font-black tabular-nums ${
                  hoverPt.expiryPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {hoverPt.expiryPnl >= 0 ? '+' : ''}₹{hoverPt.expiryPnl.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-[11px]">
              <span className="text-sky-400 font-bold">On Target Date:</span>
              <span
                className={`font-black tabular-nums ${
                  hoverPt.targetPnl >= 0 ? 'text-sky-400' : 'text-rose-400'
                }`}
              >
                {hoverPt.targetPnl >= 0 ? '+' : ''}₹{hoverPt.targetPnl.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
