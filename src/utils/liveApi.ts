import { MarketQuote, MarketDepth } from '../types/trading';

// Empty base = same origin (Vite dev proxy / Render serves both). Set VITE_API_URL if the backend is elsewhere.
const BASE: string = (import.meta as any).env?.VITE_API_URL || '';

export interface LiveSnapshot {
  connected: boolean;
  broker?: 'angelone' | 'fyers' | 'zerodha';
  error: string | null;
  last_update: number;
  age_seconds: number | null;
  market_open: Record<string, boolean>;
  quotes: MarketQuote[];
  depth: Record<string, MarketDepth>;
}

export interface BrokerConfigResponse {
  active_broker: 'angelone' | 'fyers' | 'zerodha';
  angelone: {
    api_key: string;
    masked_api_key: string;
    client_id: string;
    mpin: string;
    totp_secret: string;
    has_api_key: boolean;
    has_client_id: boolean;
    has_mpin: boolean;
    has_totp: boolean;
  };
  fyers: {
    app_id: string;
    access_token: string;
    masked_access_token: string;
    secret_key: string;
    has_app_id: boolean;
    has_access_token: boolean;
    has_secret_key: boolean;
  };
  zerodha?: {
    api_key: string;
    masked_api_key: string;
    api_secret: string;
    access_token: string;
    token_date: string;
    has_api_key: boolean;
    has_api_secret: boolean;
    has_access_token: boolean;
  };
}

export function getActiveUser(): string {
  try {
    return localStorage.getItem('tradesmart_username') || 'HARSHIT';
  } catch {
    return 'HARSHIT';
  }
}

export async function getBrokerConfig(username?: string): Promise<BrokerConfigResponse> {
  const u = username || getActiveUser();
  const r = await fetch(`${BASE}/api/broker/config?username=${encodeURIComponent(u)}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
  return r.json();
}

export async function saveBrokerConfig(data: Record<string, any> & { broker: string; set_active?: boolean; username?: string }): Promise<void> {
  const u = data.username || getActiveUser();
  const r = await fetch(`${BASE}/api/broker/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, username: u }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
}

export async function connectBroker(broker: 'angelone' | 'fyers' | 'zerodha', creds?: Record<string, string>, username?: string): Promise<{ instruments: number; broker: string }> {
  const u = username || getActiveUser();
  const r = await fetch(`${BASE}/api/broker/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ broker, username: u, ...(creds || {}) }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
  return r.json();
}

export async function getZerodhaLoginUrl(): Promise<string> {
  const r = await fetch(`${BASE}/api/broker/zerodha/login-url`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
  const d = await r.json();
  return d.login_url;
}

export async function exchangeZerodhaRequestToken(request_token: string, api_key?: string, api_secret?: string): Promise<void> {
  const r = await fetch(`${BASE}/api/broker/zerodha/exchange-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request_token, api_key, api_secret }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
}

export async function disconnectBroker(username?: string): Promise<void> {
  const u = username || getActiveUser();
  await fetch(`${BASE}/api/broker/disconnect?username=${encodeURIComponent(u)}`, { method: 'POST' }).catch(() => undefined);
}

export async function liveConnect(broker?: 'angelone' | 'fyers' | 'zerodha', username?: string): Promise<{ instruments: number; broker?: string }> {
  const u = username || getActiveUser();
  const r = await fetch(`${BASE}/api/live/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ broker, username: u }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
  return r.json();
}

export async function liveQuotes(username?: string): Promise<LiveSnapshot> {
  const u = username || getActiveUser();
  const r = await fetch(`${BASE}/api/live/quotes?username=${encodeURIComponent(u)}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
  return r.json();
}

export async function liveSubscribe(symbols: string[], username?: string): Promise<void> {
  const u = username || getActiveUser();
  await fetch(`${BASE}/api/live/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbols, username: u }),
  }).catch(() => undefined);
}

// -------------------------------------------------------------
// Real-Time Persistent WebSocket Stream (Zero-Delay Render Native)
// -------------------------------------------------------------
export function connectLiveWebSocket(
  onUpdate: (snap: LiveSnapshot) => void,
  username?: string
): () => void {
  const u = username || getActiveUser();
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.host;
  const wsUrl = `${protocol}//${host}/api/live/ws?username=${encodeURIComponent(u)}`;

  let ws: WebSocket | null = null;
  let isClosedManually = false;
  let retryTimer: any = null;

  function connect() {
    if (isClosedManually) return;
    try {
      ws = new WebSocket(wsUrl);
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data && data.quotes) {
            onUpdate(data);
          }
        } catch {}
      };
      ws.onclose = () => {
        if (!isClosedManually) {
          retryTimer = setTimeout(connect, 1500);
        }
      };
      ws.onerror = () => {
        ws?.close();
      };
    } catch {
      retryTimer = setTimeout(connect, 2000);
    }
  }

  connect();

  return () => {
    isClosedManually = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (ws) ws.close();
  };
}



// -------------------------------------------------------------
// Algo Manager & Trade Journal APIs
// -------------------------------------------------------------
export interface AlgoSetupItem {
  id: string;
  name: string;
  enabled: number;
  status: string;
  config: Record<string, any>;
  state: Record<string, any>;
  daily_pnl: number;
  daily_trades: number;
  last_signal: string;
  updated_at: string;
}

export interface AlgoLogItem {
  id: number;
  setup_id: string;
  timestamp: string;
  level: string;
  message: string;
}

export interface TradeJournalItem {
  id: string;
  setup_id: string;
  setup_name: string;
  symbol: string;
  exchange: string;
  side: string;
  qty: number;
  lots: number;
  entry_price: number;
  exit_price: number;
  initial_sl: number;
  final_sl: number;
  target_price: number;
  entry_time: string;
  exit_time: string;
  entry_reason: string;
  exit_reason: string;
  gross_pnl: number;
  charges: number;
  net_pnl: number;
  status: string;
}

export async function fetchAlgos(): Promise<AlgoSetupItem[]> {
  const r = await fetch(`${BASE}/api/algo/list`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  return d.setups || [];
}

export async function startAlgo(setupId: string): Promise<AlgoSetupItem> {
  const r = await fetch(`${BASE}/api/algo/${encodeURIComponent(setupId)}/start`, { method: 'POST' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
  return (await r.json()).setup;
}

export async function stopAlgo(setupId: string): Promise<AlgoSetupItem> {
  const r = await fetch(`${BASE}/api/algo/${encodeURIComponent(setupId)}/stop`, { method: 'POST' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
  return (await r.json()).setup;
}

export async function squareoffAlgo(setupId: string): Promise<AlgoSetupItem> {
  const r = await fetch(`${BASE}/api/algo/${encodeURIComponent(setupId)}/squareoff`, { method: 'POST' });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
  return (await r.json()).setup;
}

export async function updateAlgoConfig(setupId: string, cfg: Record<string, any>): Promise<AlgoSetupItem> {
  const r = await fetch(`${BASE}/api/algo/${encodeURIComponent(setupId)}/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cfg),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `HTTP ${r.status}`);
  return (await r.json()).setup;
}

export async function fetchAlgoLogs(setupId?: string, limit = 100): Promise<AlgoLogItem[]> {
  const qs = setupId ? `?setup_id=${encodeURIComponent(setupId)}&limit=${limit}` : `?limit=${limit}`;
  const r = await fetch(`${BASE}/api/algo/logs${qs}`);
  if (!r.ok) return [];
  return (await r.json()).logs || [];
}

export async function fetchTradeJournal(setupId?: string): Promise<TradeJournalItem[]> {
  const qs = setupId && setupId !== 'ALL' ? `?setup_id=${encodeURIComponent(setupId)}` : '';
  const r = await fetch(`${BASE}/api/trades${qs}`);
  if (!r.ok) return [];
  return (await r.json()).trades || [];
}

/**
 * Backend stores UTC ISO strings (often without trailing 'Z').
 * Normalize naive ISO strings as UTC so browser displays exact IST.
 */
export function parseUtcDate(ts: string): Date {
  if (!ts) return new Date(NaN);
  const s = ts.trim();
  const hasTz = s.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(s);
  return new Date(hasTz || !s.includes('T') ? s : `${s}Z`);
}
