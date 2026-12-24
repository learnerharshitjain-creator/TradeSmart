import React, { useState, useRef, useEffect } from 'react';
import { MarketQuote, LicenseInfo } from '../types/trading';
import { Volume2, VolumeX, Lock, Activity, BarChart3, Clock, FastForward, User, KeyRound, Trash2, LogOut, ChevronDown, ShieldCheck, Sparkles, Layers, Cpu } from 'lucide-react';

interface HeaderProps {
  niftyQuote?: MarketQuote;
  bankNiftyQuote?: MarketQuote;
  sensexQuote?: MarketQuote;
  activeTab: 'positions' | 'orders' | 'funds' | 'ledger' | 'setups' | 'builder' | 'algos' | 'watchlist';
  setActiveTab: (tab: 'positions' | 'orders' | 'funds' | 'ledger' | 'setups' | 'builder' | 'algos' | 'watchlist') => void;
  openOrdersCount: number;
  openPositionsCount: number;
  availableCash: number;
  soundEnabled: boolean;
  toggleSound: () => void;
  onLockTerminal: () => void;
  onOpenSmartAPI: () => void;
  smartApiConnected: boolean;
  feedLabel?: string;
  simulatedTimeStr: string;
  isAfter310: boolean;
  isAfter315: boolean;
  onSimulateTimeJump: (target: 'normal' | '3:09' | '3:10' | '3:15') => void;
  username?: string;
  onOpenChangeCredentials?: () => void;
  onClearAllData?: () => void;
  license?: LicenseInfo | null;
  onOpenLicense?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  niftyQuote,
  bankNiftyQuote,
  sensexQuote,
  activeTab,
  setActiveTab,
  openOrdersCount,
  openPositionsCount,
  availableCash,
  soundEnabled,
  toggleSound,
  onLockTerminal,
  onOpenSmartAPI,
  smartApiConnected,
  feedLabel,
  simulatedTimeStr,
  isAfter310,
  isAfter315,
  onSimulateTimeJump,
  username = 'HARSHIT',
  onOpenChangeCredentials,
  onClearAllData,
  license,
  onOpenLicense,
}) => {
  const [isProfileOpen, setIsProfileOpen] = useState<boolean>(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  // Close profile dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);
  return (
    <header className="sticky top-0 z-40 bg-white border-b border-[#eeeeee] select-none">
      <div className="flex items-center justify-between h-12 px-3 sm:px-5">
        
        {/* Left: Kite-style Brand Mark & Pinned Indices */}
        <div className="flex items-center gap-4 lg:gap-6 shrink-0">
          
          {/* TradeSmart Kite-style Logo */}
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-[#ff5722] rounded-sm flex items-center justify-center text-white">
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                <polyline points="16 7 22 7 22 13" />
              </svg>
            </div>
            <span className="font-bold text-sm tracking-tight text-[#444444] leading-none">
              Trade<span className="text-[#ff5722]">Smart</span>
            </span>
          </div>

          {/* Pinned NIFTY 50 & SENSEX (Kite top-left index strip) */}
          <div className="hidden lg:flex items-center gap-4 pl-4 border-l border-[#eeeeee]">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] font-medium text-[#666666]">NIFTY 50</span>
              <span className={`tabular-nums text-xs font-semibold ${(niftyQuote?.change || 0) >= 0 ? 'text-[#4caf50]' : 'text-[#df514c]'}`}>
                {niftyQuote ? niftyQuote.ltp.toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '—'}
              </span>
              <span className={`tabular-nums text-[10px] ${(niftyQuote?.change || 0) >= 0 ? 'text-[#4caf50]' : 'text-[#df514c]'}`}>
                {niftyQuote ? `${niftyQuote.change >= 0 ? '+' : ''}${niftyQuote.change.toFixed(2)}` : ''}
              </span>
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] font-medium text-[#666666]">SENSEX</span>
              <span className={`tabular-nums text-xs font-semibold ${(sensexQuote?.change || 0) >= 0 ? 'text-[#4caf50]' : 'text-[#df514c]'}`}>
                {sensexQuote ? sensexQuote.ltp.toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '—'}
              </span>
              <span className={`tabular-nums text-[10px] ${(sensexQuote?.change || 0) >= 0 ? 'text-[#4caf50]' : 'text-[#df514c]'}`}>
                {sensexQuote ? `${sensexQuote.change >= 0 ? '+' : ''}${sensexQuote.change.toFixed(2)}` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Center-Right: Clean Kite-style Underline Navigation */}
        <nav className="hidden md:flex flex-1 min-w-0 mx-4 items-center justify-end gap-1 lg:gap-2 overflow-x-auto scrollbar-none h-12">
          <button
            onClick={() => setActiveTab('algos')}
            className={`px-2.5 h-12 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 border-b-2 cursor-pointer ${
              activeTab === 'algos'
                ? 'text-[#ff5722] border-[#ff5722] font-semibold'
                : 'text-[#666666] border-transparent hover:text-[#ff5722]'
            }`}
          >
            <span>Algos</span>
          </button>

          <button
            onClick={() => setActiveTab('orders')}
            className={`px-2.5 h-12 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 border-b-2 cursor-pointer ${
              activeTab === 'orders'
                ? 'text-[#ff5722] border-[#ff5722] font-semibold'
                : 'text-[#666666] border-transparent hover:text-[#ff5722]'
            }`}
          >
            <span>Orders</span>
            {openOrdersCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0 text-[10px] rounded-full bg-[#ff5722] text-white">
                {openOrdersCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('positions')}
            className={`px-2.5 h-12 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 border-b-2 cursor-pointer ${
              activeTab === 'positions'
                ? 'text-[#ff5722] border-[#ff5722] font-semibold'
                : 'text-[#666666] border-transparent hover:text-[#ff5722]'
            }`}
          >
            <span>Positions</span>
            {openPositionsCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0 text-[10px] rounded-full bg-[#387ed1] text-white">
                {openPositionsCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('builder')}
            className={`px-2.5 h-12 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 border-b-2 cursor-pointer ${
              activeTab === 'builder'
                ? 'text-[#ff5722] border-[#ff5722] font-semibold'
                : 'text-[#666666] border-transparent hover:text-[#ff5722]'
            }`}
          >
            <span>Builder</span>
          </button>

          <button
            onClick={() => setActiveTab('funds')}
            className={`px-2.5 h-12 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center border-b-2 cursor-pointer ${
              activeTab === 'funds'
                ? 'text-[#ff5722] border-[#ff5722] font-semibold'
                : 'text-[#666666] border-transparent hover:text-[#ff5722]'
            }`}
          >
            Funds
          </button>

          <button
            onClick={() => setActiveTab('setups')}
            className={`px-2.5 h-12 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center border-b-2 cursor-pointer ${
              activeTab === 'setups'
                ? 'text-[#ff5722] border-[#ff5722] font-semibold'
                : 'text-[#666666] border-transparent hover:text-[#ff5722]'
            }`}
          >
            Analytics
          </button>

          <button
            onClick={() => setActiveTab('ledger')}
            className={`px-2.5 h-12 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center border-b-2 cursor-pointer ${
              activeTab === 'ledger'
                ? 'text-[#ff5722] border-[#ff5722] font-semibold'
                : 'text-[#666666] border-transparent hover:text-[#ff5722]'
            }`}
          >
            Ledger
          </button>
        </nav>

        {/* Right: Market Clock, SmartAPI, Sound, Margin & Lock */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          
          {/* Real Exchange Clock */}
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 bg-[#f8fafc] border border-[#cbd5e1] rounded text-xs">
            <Clock className="w-3.5 h-3.5 text-[#16a34a]" />
            <span className="tabular-nums font-semibold text-[#0f172a] text-[11px]">
              {simulatedTimeStr}
            </span>
          </div>

          {/* Broker API Live Status */}
          <button
            onClick={onOpenSmartAPI}
            title="Configure Broker API (Angel One / Fyers)"
            className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1 text-xs bg-[#f8fafc] hover:bg-[#f1f5f9] border border-[#cbd5e1] rounded transition-colors cursor-pointer"
          >
            <span className={`w-2 h-2 rounded-full ${smartApiConnected ? 'bg-[#16a34a] animate-pulse' : 'bg-[#eab308]'}`} />
            <span className="text-[11px] font-bold text-[#0f172a] hidden sm:inline">
              {smartApiConnected ? (feedLabel || 'Broker · Live') : 'Broker API'}
            </span>
            <span className="text-[11px] font-bold text-[#0f172a] sm:hidden">
              {smartApiConnected ? 'Live' : 'API'}
            </span>
          </button>

          {/* Sound Toggle (Tablet & Desktop) */}
          <button
            onClick={toggleSound}
            title={soundEnabled ? 'Order sound active' : 'Sound muted'}
            className="hidden sm:flex p-1.5 text-[#64748b] hover:text-[#0f172a] hover:bg-[#f1f5f9] rounded transition-colors"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#0284c7]" />
            ) : (
              <VolumeX className="w-4 h-4 text-[#94a3b8]" />
            )}
          </button>

          {/* Available Margin */}
          <div className="hidden lg:flex flex-col items-end gap-0.5 px-1">
            <span className="text-[9px] text-[#64748b] font-medium leading-none">Margin</span>
            <span className="tabular-nums text-xs font-bold text-[#0f172a] leading-none">
              ₹{(availableCash / 100000).toLocaleString('en-IN', { maximumFractionDigits: 1 })}L
            </span>
          </div>

          {/* User Profile Dropdown & Lock */}
          <div className="relative" ref={profileMenuRef}>
            <button
              onClick={() => setIsProfileOpen(!isProfileOpen)}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#0f172a] bg-[#f8fafc] hover:bg-[#f1f5f9] border border-[#cbd5e1] rounded transition-colors cursor-pointer"
            >
              <div className="w-5 h-5 rounded-full bg-[#0284c7] text-white flex items-center justify-center text-[10px] font-bold">
                {username ? username.slice(0, 1).toUpperCase() : 'U'}
              </div>
              <span className="max-w-[70px] truncate">{username}</span>
              <ChevronDown className="w-3 h-3 text-[#64748b]" />
            </button>

            {isProfileOpen && (
              <div className="absolute right-0 top-11 w-56 bg-white border border-[#cbd5e1] rounded-lg shadow-xl py-1 z-50 text-xs animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3.5 py-2 border-b border-[#f1f5f9]">
                  <span className="text-[10px] text-[#64748b] block font-medium">Logged in as</span>
                  <span className="font-bold text-sm text-[#0f172a]">{username}</span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#16a34a] font-semibold mt-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a]" /> Active Session
                  </span>
                </div>

                <button
                  onClick={() => {
                    setIsProfileOpen(false);
                    onOpenChangeCredentials?.();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[#334155] hover:bg-[#f8fafc] transition-colors text-left cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 text-[#0284c7]" />
                  <span>Change Password</span>
                </button>

                <div className="border-t border-[#f1f5f9] my-1" />

                <button
                  onClick={() => {
                    setIsProfileOpen(false);
                    onLockTerminal();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[#dc2626] hover:bg-red-50 transition-colors text-left font-semibold cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Logout / Lock Terminal</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
