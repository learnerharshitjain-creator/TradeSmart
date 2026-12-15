"""
TradeSmart Algo Engine & Setup 1: Directional Intraday Option selling_Sensex
===========================================================================
Runs in-process on the FastAPI server (cloud-hosted on Render), evaluates live
3-min & 1-min candles from the active broker feed (Zerodha Kite or Angel One),
and routes paper orders + full trade journal records into TradeSmart's DB.
"""

from __future__ import annotations

import math
import threading
import time
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from database import (
    add_algo_log,
    get_account_state,
    get_algo_config,
    get_algo_configs,
    get_broker_config,
    get_db_connection,
    record_trade_entry,
    record_trade_exit,
    schedule_cloud_sync,
    update_trade_sl,
    upsert_algo_config,
)
from engine import evaluate_portfolio_margin_and_hedging

IST = ZoneInfo("Asia/Kolkata")

SETUP_1_ID = "setup_1_sensex_guppy"
SETUP_1_NAME = "Directional Intraday Option selling_Sensex"

SETUP_2_ID = "setup_2_fno_futures"
SETUP_2_NAME = "F&O Stocks Intraday Futures"

SETUP_3_ID = "setup_3_oi_wall_option_buy"
SETUP_3_NAME = "F&O Stock Option Buying (Intraday)"

FAST_EMAS = [3, 5, 8, 10, 12, 15]
SLOW_EMAS = [30, 35, 40, 45, 50, 60]

DEFAULT_SETUP_1_CONFIG: Dict[str, Any] = {
    "capital": 1000000.0,
    "max_daily_loss": 10000.0,
    "max_risk_per_trade": 3000.0,
    "lot_size": 20,
    "strike_step": 100,
    "otm_strikes": 3,
    "vwap_sl_buffer": 15.0,
    "max_sl_points": 150.0,
    "two_lot_sl_threshold": 75.0,
    "low_premium_threshold": 200.0,
    "start_time": "09:20",
    "last_entry_time": "15:05",
    "square_off_time": "15:15",
    "allow_reentry": True,
    "max_reentries": 3,
}

DEFAULT_SETUP_2_CONFIG: Dict[str, Any] = {
    "capital": 1000000.0,
    "max_daily_loss": 10000.0,
    "max_risk_per_trade": 5000.0,
    "lots_per_trade": 1,
    "max_open_trades": 3,
    "max_trades_per_day": 6,
    "ema_period": 200,
    "rr_ratio": 2.0,
    "start_time": "09:18",
    "last_entry_time": "15:00",
    "square_off_time": "15:15",
}

DEFAULT_SETUP_3_CONFIG: Dict[str, Any] = {
    "capital": 1000000.0,
    "max_daily_loss": 10000.0,
    "max_risk_per_trade": 5000.0,
    "lots_per_trade": 2,
    "max_open_trades": 3,
    "max_trades_per_day": 6,
    "oi_ema_period": 5,
    "rr_ratio": 2.0,
    "start_time": "09:20",
    "last_entry_time": "15:00",
    "square_off_time": "15:15",
}


def now_ist() -> datetime:
    return datetime.now(IST)


def _hhmm_to_minutes(hhmm: str) -> int:
    parts = hhmm.strip().split(":")
    return int(parts[0]) * 60 + int(parts[1])


def calc_option_charges(buy_val: float, sell_val: float) -> float:
    """Realistic BSE/NSE Options intraday charges (Rs 20/order + STT + exchange + SEBI + stamp + GST)."""
    turnover = buy_val + sell_val
    brok = 40.0
    stt = sell_val * 0.001  # 0.1% on option sell value
    exch = turnover * 0.00035
    sebi = turnover * 0.000001
    stamp = buy_val * 0.00003
    gst = 0.18 * (brok + exch + sebi)
    return round(brok + stt + exch + sebi + stamp + gst, 2)


def calc_futures_charges(buy_val: float, sell_val: float) -> float:
    """Realistic NSE Stock Futures intraday charges (Rs 20/order + STT + exchange + SEBI + stamp + GST)."""
    turnover = buy_val + sell_val
    brok = 40.0
    stt = sell_val * 0.0002  # 0.02% on futures sell value
    exch = turnover * 0.0000188
    sebi = turnover * 0.000001
    stamp = buy_val * 0.00002
    gst = 0.18 * (brok + exch + sebi)
    return round(brok + stt + exch + sebi + stamp + gst, 2)


def compute_ema_series(values: List[float], period: int) -> List[float]:
    if not values:
        return []
    k = 2.0 / (period + 1)
    emas = [values[0]]
    for v in values[1:]:
        emas.append(v * k + emas[-1] * (1.0 - k))
    return emas


def compute_gmma_states(closes: List[float]) -> Tuple[str, str]:
    """
    Returns (prev_state, curr_state) on closed candles.
    State is 'BULL' if all 6 fast EMAs > all 6 slow EMAs,
             'BEAR' if all 6 fast EMAs < all 6 slow EMAs,
             'NEUTRAL' otherwise.
    """
    if len(closes) < 62:
        return ("NEUTRAL", "NEUTRAL")

    fast_series = [compute_ema_series(closes, p) for p in FAST_EMAS]
    slow_series = [compute_ema_series(closes, p) for p in SLOW_EMAS]

    def state_at(idx: int) -> str:
        f_vals = [s[idx] for s in fast_series]
        s_vals = [s[idx] for s in slow_series]
        if min(f_vals) > max(s_vals):
            return "BULL"
        if max(f_vals) < min(s_vals):
            return "BEAR"
        return "NEUTRAL"

    return (state_at(-2), state_at(-1))


def compute_intraday_vwap(candles_1m: List[Dict[str, Any]], target_date_str: Optional[str] = None) -> Optional[float]:
    """Computes today's intraday VWAP from 1-min candles."""
    if not candles_1m:
        return None
    d_str = target_date_str or now_ist().date().isoformat()
    todays = [c for c in candles_1m if str(c.get("time", "")).startswith(d_str)]
    if not todays:
        todays = candles_1m[-30:]

    cum_pv = 0.0
    cum_v = 0.0
    for c in todays:
        vol = float(c.get("volume") or 0)
        if vol <= 0:
            continue
        tp = (float(c["high"]) + float(c["low"]) + float(c["close"])) / 3.0
        cum_pv += tp * vol
        cum_v += vol

    if cum_v <= 0:
        return None
    return round(cum_pv / cum_v, 2)


def compute_intraday_vwap_series_and_sd(
    candles: List[Dict[str, Any]],
    target_date_str: Optional[str] = None,
) -> Tuple[List[float], float]:
    """Returns (per-candle intraday VWAP list for today's candles, 1-sigma VWAP std dev at latest bar)."""
    if not candles:
        return ([], 0.0)
    d_str = target_date_str or now_ist().date().isoformat()
    todays = [c for c in candles if str(c.get("time", "")).startswith(d_str)]
    if not todays:
        return ([], 0.0)

    vwaps: List[float] = []
    tps: List[float] = []
    vols: List[float] = []
    cum_pv = 0.0
    cum_v = 0.0
    for c in todays:
        vol = float(c.get("volume") or 0)
        tp = (float(c["high"]) + float(c["low"]) + float(c["close"])) / 3.0
        if vol > 0:
            cum_pv += tp * vol
            cum_v += vol
        vw = (cum_pv / cum_v) if cum_v > 0 else tp
        vwaps.append(vw)
        tps.append(tp)
        vols.append(max(vol, 0.0))

    if cum_v <= 0:
        return (vwaps, 0.0)

    last_vw = vwaps[-1]
    var = sum(v * ((tp - last_vw) ** 2) for tp, v in zip(tps, vols) if v > 0) / cum_v
    sd_1 = round(math.sqrt(max(var, 0.0)), 2)
    return (vwaps, sd_1)


def execute_algo_paper_order(
    symbol: str,
    exchange: str,
    transaction_type: str,
    quantity: int,
    price: float,
    strategy_tag: str,
    lot_size: int = 20,
    reason: str = "",
) -> Dict[str, Any]:
    """Places a paper order directly into SQLite orders, positions, account, and ledger."""
    account = get_account_state()
    now_iso = datetime.utcnow().isoformat()
    order_id = f"ALG-{int(time.time() * 1000)}"
    tx = transaction_type.upper()
    exec_price = round(float(price), 2)

    conn = get_db_connection()
    cursor = conn.cursor()

    cursor.execute("""
    INSERT INTO orders (id, symbol, exchange, transaction_type, order_type, product, quantity, price, average_price, status, status_message, strategy_tag, placed_at, completed_at)
    VALUES (?, ?, ?, ?, 'MARKET', 'MIS', ?, ?, ?, 'COMPLETE', ?, ?, ?, ?)
    """, (
        order_id, symbol, exchange, tx, quantity, exec_price, exec_price,
        reason or "Algo Market Execution", strategy_tag, now_iso, now_iso
    ))

    pos_id = f"{symbol}_MIS"
    cursor.execute("SELECT * FROM positions WHERE id = ?", (pos_id,))
    existing_pos = cursor.fetchone()
    signed_qty = quantity if tx == "BUY" else -quantity
    realized_delta = 0.0

    if not existing_pos:
        cursor.execute("""
        INSERT INTO positions (id, symbol, exchange, product, quantity, buy_avg_price, sell_avg_price, last_price, strategy_tag, lot_size, updated_at)
        VALUES (?, ?, ?, 'MIS', ?, ?, ?, ?, ?, ?, ?)
        """, (
            pos_id, symbol, exchange, signed_qty,
            exec_price if signed_qty > 0 else 0.0,
            exec_price if signed_qty < 0 else 0.0,
            exec_price, strategy_tag, lot_size, now_iso
        ))
    else:
        curr_qty = existing_pos["quantity"]
        new_qty = curr_qty + signed_qty
        if curr_qty > 0 and signed_qty < 0:
            close_qty = min(curr_qty, abs(signed_qty))
            realized_delta += (exec_price - existing_pos["buy_avg_price"]) * close_qty
        elif curr_qty < 0 and signed_qty > 0:
            close_qty = min(abs(curr_qty), signed_qty)
            realized_delta += (existing_pos["sell_avg_price"] - exec_price) * close_qty

        if new_qty == 0:
            cursor.execute("DELETE FROM positions WHERE id = ?", (pos_id,))
        else:
            buy_avg = existing_pos["buy_avg_price"]
            sell_avg = existing_pos["sell_avg_price"]
            if curr_qty > 0 and signed_qty > 0:
                buy_avg = round(((buy_avg * curr_qty) + (exec_price * signed_qty)) / new_qty, 2)
            elif curr_qty < 0 and signed_qty < 0:
                sell_avg = round(((sell_avg * abs(curr_qty)) + (exec_price * abs(signed_qty))) / abs(new_qty), 2)
            cursor.execute("""
            UPDATE positions
            SET quantity = ?, buy_avg_price = ?, sell_avg_price = ?, last_price = ?, updated_at = ?
            WHERE id = ?
            """, (new_qty, buy_avg, sell_avg, exec_price, now_iso, pos_id))

    cursor.execute("SELECT * FROM positions WHERE quantity != 0")
    all_pos = [dict(p) for p in cursor.fetchall()]
    margin_info = evaluate_portfolio_margin_and_hedging(all_pos)

    new_realized = account.get("realized_pnl", 0.0) + realized_delta
    new_avail_cash = account.get("starting_capital", 10000000.0) + new_realized - margin_info["total_margin"]

    cursor.execute("""
    UPDATE account SET available_cash = ?, used_margin = ?, realized_pnl = ?, updated_at = ? WHERE id = 1
    """, (new_avail_cash, margin_info["total_margin"], new_realized, now_iso))

    particulars = f"[ALGO] {symbol} ({tx} {quantity} @ {exec_price}) · {reason}"
    trade_val = exec_price * quantity
    cursor.execute("""
    INSERT INTO ledger (timestamp, particulars, voucher_type, debit, credit, running_balance, reference_id)
    VALUES (?, ?, 'TRADE', ?, ?, ?, ?)
    """, (
        now_iso, particulars,
        trade_val if tx == "BUY" else 0.0,
        trade_val if tx == "SELL" else 0.0,
        new_avail_cash, order_id
    ))

    conn.commit()
    conn.close()
    schedule_cloud_sync()
    return {"order_id": order_id, "price": exec_price, "realized_delta": realized_delta}


class AlgoManager:
    """Manages automated algo setups on the TradeSmart server."""

    def __init__(self, live_feed_getter):
        self._get_feed = live_feed_getter
        self._lock = threading.Lock()
        self._thread: Optional[threading.Thread] = None
        self._scanner_thread: Optional[threading.Thread] = None
        self._setup3_thread: Optional[threading.Thread] = None
        self._stop_event = threading.Event()
        self._last_eval_ts = 0.0
        self._setup2_history: Dict[str, List[Dict[str, Any]]] = {}
        self._oi_history: Dict[str, List[float]] = {}
        self.ensure_default_setups()

    def ensure_default_setups(self) -> None:
        if not get_algo_config(SETUP_1_ID):
            upsert_algo_config(
                setup_id=SETUP_1_ID,
                name=SETUP_1_NAME,
                enabled=0,
                status="STOPPED",
                config=DEFAULT_SETUP_1_CONFIG,
                state={
                    "active_trade": None,
                    "bias_3m": "NEUTRAL",
                    "bias_1m": "NEUTRAL",
                    "pending_reentry_bias": None,
                    "reentries_used": 0,
                    "trade_date": now_ist().date().isoformat(),
                },
                daily_pnl=0.0,
                daily_trades=0,
                last_signal="Initialized · Ready to deploy",
            )
        if not get_algo_config(SETUP_2_ID):
            upsert_algo_config(
                setup_id=SETUP_2_ID,
                name=SETUP_2_NAME,
                enabled=0,
                status="STOPPED",
                config=DEFAULT_SETUP_2_CONFIG,
                state={
                    "active_trades": [],
                    "traded_candles": {},
                    "last_scan_at": None,
                    "scanned_count": 0,
                    "trade_date": now_ist().date().isoformat(),
                },
                daily_pnl=0.0,
                daily_trades=0,
                last_signal="Initialized · Ready to deploy",
            )
        if not get_algo_config(SETUP_3_ID):
            upsert_algo_config(
                setup_id=SETUP_3_ID,
                name=SETUP_3_NAME,
                enabled=0,
                status="STOPPED",
                config=DEFAULT_SETUP_3_CONFIG,
                state={
                    "active_trades": [],
                    "traded_candles": {},
                    "last_scan_at": None,
                    "scanned_count": 0,
                    "trade_date": now_ist().date().isoformat(),
                },
                daily_pnl=0.0,
                daily_trades=0,
                last_signal="Initialized · Ready to deploy",
            )

    def start_background_loop(self) -> None:
        self._stop_event.clear()
        if not (self._thread and self._thread.is_alive()):
            self._thread = threading.Thread(target=self._run_loop, daemon=True)
            self._thread.start()
        if not (self._scanner_thread and self._scanner_thread.is_alive()):
            self._scanner_thread = threading.Thread(target=self._run_setup_2_scanner, daemon=True)
            self._scanner_thread.start()
        if not (self._setup3_thread and self._setup3_thread.is_alive()):
            self._setup3_thread = threading.Thread(target=self._run_setup_3_scanner, daemon=True)
            self._setup3_thread.start()

    def start_setup(self, setup_id: str) -> Dict[str, Any]:
        cfg = get_algo_config(setup_id)
        if not cfg:
            raise ValueError(f"Unknown setup: {setup_id}")
        updated = upsert_algo_config(
            setup_id=setup_id,
            name=cfg["name"],
            enabled=1,
            status="RUNNING",
            last_signal="Started by user · Waiting for market/signal",
        )
        add_algo_log(setup_id, "INFO", f"Setup '{cfg['name']}' STARTED")
        self.start_background_loop()
        return updated

    def stop_setup(self, setup_id: str) -> Dict[str, Any]:
        cfg = get_algo_config(setup_id)
        if not cfg:
            raise ValueError(f"Unknown setup: {setup_id}")
        updated = upsert_algo_config(
            setup_id=setup_id,
            name=cfg["name"],
            enabled=0,
            status="STOPPED",
            last_signal="Stopped by user",
        )
        add_algo_log(setup_id, "WARN", f"Setup '{cfg['name']}' STOPPED")
        return updated

    def square_off_setup(self, setup_id: str, reason: str = "MANUAL_SQUAREOFF") -> Dict[str, Any]:
        cfg = get_algo_config(setup_id)
        if not cfg:
            raise ValueError(f"Unknown setup: {setup_id}")
        state = cfg.get("state") or {}
        feed = self._get_feed("HARSHIT")
        if setup_id == SETUP_2_ID:
            for trade in list(state.get("active_trades") or []):
                q = feed.quotes.get(trade["symbol"], {})
                exit_p = float(q.get("ltp") or trade["entry_price"])
                cfg = get_algo_config(setup_id) or cfg
                self._close_setup_2_trade(cfg, trade["trade_id"], exit_p, reason)
            return get_algo_config(setup_id) or cfg
        if setup_id == SETUP_3_ID:
            for trade in list(state.get("active_trades") or []):
                q = feed.quotes.get(trade["symbol"], {})
                exit_p = float(q.get("ltp") or trade["entry_price"])
                cfg = get_algo_config(setup_id) or cfg
                self._close_setup_3_trade(cfg, trade["trade_id"], exit_p, reason)
            return get_algo_config(setup_id) or cfg

        trade = state.get("active_trade")
        if trade:
            q = feed.quotes.get(trade["symbol"], {})
            exit_p = float(q.get("ltp") or trade["entry_price"])
            self._close_active_trade(cfg, exit_p, reason)
        return get_algo_config(setup_id) or cfg

    def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.tick_once()
            except Exception as e:
                add_algo_log(SETUP_1_ID, "ERROR", f"Algo loop error: {e}")
            time.sleep(8)

    def tick_once(self) -> None:
        """Runs one evaluation cycle across all enabled setups."""
        self._last_eval_ts = time.time()
        for cfg in get_algo_configs():
            if not cfg.get("enabled"):
                continue
            if cfg["id"] == SETUP_1_ID:
                self._tick_setup_1(cfg)
            elif cfg["id"] == SETUP_2_ID:
                self._tick_setup_2(cfg)
            elif cfg["id"] == SETUP_3_ID:
                self._tick_setup_3(cfg)

    def _reset_daily_if_new_day(self, cfg: Dict[str, Any], today_str: str) -> Dict[str, Any]:
        state = cfg.get("state") or {}
        if state.get("trade_date") != today_str:
            state["trade_date"] = today_str
            state["pending_reentry_bias"] = None
            state["reentries_used"] = 0
            state["last_3m_candle_time"] = None
            state["last_1m_candle_time"] = None
            cfg = upsert_algo_config(
                setup_id=cfg["id"],
                name=cfg["name"],
                status="RUNNING" if cfg.get("enabled") else "STOPPED",
                state=state,
                daily_pnl=0.0,
                daily_trades=0,
                last_signal=f"New trading day {today_str} · Daily counters reset",
            )
        return cfg

    def _close_active_trade(self, cfg: Dict[str, Any], exit_price: float, reason: str) -> None:
        state = cfg.get("state") or {}
        trade = state.get("active_trade")
        if not trade:
            return
        sym = trade["symbol"]
        qty = int(trade["qty"])
        entry_p = float(trade["entry_price"])
        res = execute_algo_paper_order(
            symbol=sym,
            exchange=trade.get("exchange", "BFO"),
            transaction_type="BUY",  # Closing short option position
            quantity=qty,
            price=exit_price,
            strategy_tag=cfg["name"],
            lot_size=int(trade.get("lot_size", 20)),
            reason=reason,
        )
        sell_val = entry_p * qty
        buy_val = exit_price * qty
        charges = calc_option_charges(buy_val, sell_val)
        journal = record_trade_exit(
            trade_id=trade["trade_id"],
            exit_price=exit_price,
            exit_reason=reason,
            charges=charges,
            final_sl=trade["active_sl"],
        )
        net_pnl = float((journal or {}).get("net_pnl") or ((entry_p - exit_price) * qty - charges))
        new_daily_pnl = round(float(cfg.get("daily_pnl") or 0.0) + net_pnl, 2)

        state["active_trade"] = None
        if reason in ("GUPPY_1M_REVERSAL", "SIGNAL_REVERSAL"):
            state["pending_reentry_bias"] = trade["bias"]
        else:
            state["pending_reentry_bias"] = None

        max_loss = float((cfg.get("config") or {}).get("max_daily_loss", 10000.0))
        new_status = "DAILY_LIMIT_HIT" if new_daily_pnl <= -abs(max_loss) else cfg["status"]
        new_enabled = 0 if new_daily_pnl <= -abs(max_loss) else cfg["enabled"]

        upsert_algo_config(
            setup_id=cfg["id"],
            name=cfg["name"],
            enabled=new_enabled,
            status=new_status,
            state=state,
            daily_pnl=new_daily_pnl,
            last_signal=f"Exited {sym} @ {exit_price} ({reason}) · Net P&L: ₹{net_pnl:+,.2f}",
        )
        add_algo_log(
            cfg["id"],
            "TRADE",
            f"EXIT BUY {qty} {sym} @ ₹{exit_price} | Reason: {reason} | Net P&L: ₹{net_pnl:+,.2f}",
            {"trade_id": trade["trade_id"], "net_pnl": net_pnl, "order_id": res["order_id"]},
        )
        if new_daily_pnl <= -abs(max_loss):
            add_algo_log(cfg["id"], "WARN", f"Daily max loss ₹{max_loss:,.0f} breached (P&L ₹{new_daily_pnl:,.2f}). Setup paused for today.")

    def _tick_setup_1(self, cfg: Dict[str, Any]) -> None:
        now = now_ist()
        if now.weekday() >= 5:
            return
        today_str = now.date().isoformat()
        cfg = self._reset_daily_if_new_day(cfg, today_str)
        c = {**DEFAULT_SETUP_1_CONFIG, **(cfg.get("config") or {})}
        state = cfg.get("state") or {}

        mins_now = now.hour * 60 + now.minute
        start_m = _hhmm_to_minutes(c["start_time"])
        last_entry_m = _hhmm_to_minutes(c["last_entry_time"])
        sq_m = _hhmm_to_minutes(c["square_off_time"])

        if mins_now < start_m:
            return

        feed = self._get_feed("HARSHIT")
        if not feed.connected:
            try:
                bcfg = get_broker_config("HARSHIT")
                if (bcfg.get("active_broker") or "angelone") == "angelone":
                    feed.connect("angelone")
                    add_algo_log(cfg["id"], "INFO", "Auto-connected Angel One SmartAPI via TOTP for 9:20 AM session")
            except Exception as e:
                add_algo_log(cfg["id"], "WARN", f"Waiting for Angel One feed connection: {e}")
            if not feed.connected:
                return

        # Daily loss guard
        if float(cfg.get("daily_pnl") or 0.0) <= -abs(float(c["max_daily_loss"])):
            upsert_algo_config(
                setup_id=cfg["id"], name=cfg["name"], enabled=0, status="DAILY_LIMIT_HIT",
                last_signal="Daily 1% loss limit (₹10,000) reached — paused for today"
            )
            return

        # 1. Square-off check at 15:15 IST
        active_trade = state.get("active_trade")
        if mins_now >= sq_m:
            if active_trade:
                q = feed.quotes.get(active_trade["symbol"], {})
                exit_p = float(q.get("ltp") or active_trade["entry_price"])
                self._close_active_trade(cfg, exit_p, "MIS_AUTO_SQUAREOFF_1515")
            return

        # 2. Fetch SENSEX 3m & 1m candles for Guppy signals
        candles_3m = feed.get_historical_candles("SENSEX", interval="3m", days=3)
        candles_1m = feed.get_historical_candles("SENSEX", interval="1m", days=2)
        if len(candles_3m) < 65 or len(candles_1m) < 65:
            return

        closes_3m = [x["close"] for x in candles_3m[:-1]]  # Closed 3m candles
        closes_1m = [x["close"] for x in candles_1m[:-1]]  # Closed 1m candles
        prev_3m, curr_3m = compute_gmma_states(closes_3m)
        prev_1m, curr_1m = compute_gmma_states(closes_1m)

        state["bias_3m"] = curr_3m
        state["bias_1m"] = curr_1m
        spot = float((feed.quotes.get("SENSEX") or {}).get("ltp") or candles_1m[-1]["close"])

        # 3. Manage Active Trade (Trailing 1m VWAP + 15 SL, Target, 1m Guppy Exit)
        if active_trade:
            sym = active_trade["symbol"]
            opt_q = feed.quotes.get(sym, {})
            opt_ltp = float(opt_q.get("ltp") or 0.0)
            opt_1m = feed.get_historical_candles(sym, interval="1m", days=1)
            if opt_ltp <= 0 and opt_1m:
                opt_ltp = float(opt_1m[-1]["close"])

            if opt_1m:
                live_vwap = compute_intraday_vwap(opt_1m, today_str)
                if live_vwap is not None:
                    trailed_sl = round(live_vwap + float(c["vwap_sl_buffer"]), 2)
                    if trailed_sl < float(active_trade["active_sl"]):
                        active_trade["active_sl"] = trailed_sl
                        update_trade_sl(active_trade["trade_id"], trailed_sl)
                        add_algo_log(cfg["id"], "INFO", f"Trailing SL tightened to ₹{trailed_sl}")

            if opt_ltp > 0:
                if opt_ltp >= float(active_trade["active_sl"]):
                    self._close_active_trade(cfg, opt_ltp, "TRAILING_SL_HIT")
                    return
                if opt_ltp <= float(active_trade["target_price"]):
                    self._close_active_trade(cfg, opt_ltp, "TARGET_HIT")
                    return

            # Signal reversal exit
            if active_trade["bias"] == "BULL" and prev_1m != "BEAR" and curr_1m == "BEAR":
                self._close_active_trade(cfg, opt_ltp or active_trade["entry_price"], "SIGNAL_REVERSAL")
                return
            if active_trade["bias"] == "BEAR" and prev_1m != "BULL" and curr_1m == "BULL":
                self._close_active_trade(cfg, opt_ltp or active_trade["entry_price"], "SIGNAL_REVERSAL")
                return

            state["active_trade"] = active_trade
            upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state)
            return

        # 4. Entry Evaluation (No Active Trade)
        if mins_now >= last_entry_m:
            return

        signal_bias: Optional[str] = None
        entry_reason = ""
        last_3m_time = str(candles_3m[-2].get("time", ""))

        # Primary signal crossover
        pending_3m_time: Optional[str] = None
        if state.get("last_3m_candle_time") != last_3m_time:
            if prev_3m != "BULL" and curr_3m == "BULL":
                signal_bias = "BULL"
                entry_reason = f"Signal Entry (Bullish) @ {spot:.2f}"
                pending_3m_time = last_3m_time
                state["reentries_used"] = 0
                state["pending_reentry_bias"] = None
            elif prev_3m != "BEAR" and curr_3m == "BEAR":
                signal_bias = "BEAR"
                entry_reason = f"Signal Entry (Bearish) @ {spot:.2f}"
                pending_3m_time = last_3m_time
                state["reentries_used"] = 0
                state["pending_reentry_bias"] = None

        # Re-entry (if trend still aligned & within max_reentries)
        pending_re = state.get("pending_reentry_bias")
        if (
            not signal_bias
            and c.get("allow_reentry", True)
            and pending_re
            and int(state.get("reentries_used", 0)) < int(c.get("max_reentries", 3))
        ):
            if pending_re == "BULL" and curr_3m == "BULL" and prev_1m != "BULL" and curr_1m == "BULL":
                signal_bias = "BULL"
                entry_reason = f"Re-entry Signal (Bullish) @ {spot:.2f}"
                state["reentries_used"] = int(state.get("reentries_used", 0)) + 1
                state["pending_reentry_bias"] = None
            elif pending_re == "BEAR" and curr_3m == "BEAR" and prev_1m != "BEAR" and curr_1m == "BEAR":
                signal_bias = "BEAR"
                entry_reason = f"Re-entry Signal (Bearish) @ {spot:.2f}"
                state["reentries_used"] = int(state.get("reentries_used", 0)) + 1
                state["pending_reentry_bias"] = None

        if not signal_bias:
            upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state)
            return

        # Select 3 strikes OTM option
        step = int(c["strike_step"])
        atm = int(round(spot / step) * step)
        offset = int(c["otm_strikes"]) * step
        opt_type = "PE" if signal_bias == "BULL" else "CE"
        strike = atm - offset if signal_bias == "BULL" else atm + offset

        meta = feed.resolve_option_contract("SENSEX", strike, opt_type)
        if not meta:
            add_algo_log(cfg["id"], "WARN", f"Skipped {signal_bias}: Could not resolve SENSEX {strike} {opt_type}")
            upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state)
            return

        opt_sym = meta["symbol"]
        cd_rem = getattr(feed, "_candle_cooldown_until", 0.0) - time.time()
        if cd_rem > 0:
            time.sleep(min(cd_rem + 1.0, 22.0))

        opt_1m = feed.get_historical_candles(opt_sym, interval="1m", days=1, meta_override=meta)
        if not opt_1m:
            time.sleep(2.0)
            opt_1m = feed.get_historical_candles(opt_sym, interval="1m", days=1, meta_override=meta)

        vwap = compute_intraday_vwap(opt_1m, today_str)
        opt_ltp = float((feed.quotes.get(opt_sym) or {}).get("ltp") or (opt_1m[-1]["close"] if opt_1m else 0.0))

        if vwap is None or opt_ltp <= 0:
            # Do NOT lock out last_3m_candle_time on transient missing data so next 8s tick retries
            add_algo_log(cfg["id"], "WARN", f"Skipped {opt_sym}: Missing quote or candle data (will retry)")
            upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state)
            return

        if pending_3m_time:
            state["last_3m_candle_time"] = pending_3m_time

        # Rule: Option entry filter
        if opt_ltp >= vwap:
            add_algo_log(cfg["id"], "INFO", f"Skipped {opt_sym}: Entry filter not met")
            upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state, last_signal=f"Skipped {opt_sym} (filter not met)")
            return

        initial_sl = round(vwap + float(c["vwap_sl_buffer"]), 2)
        sl_pts = round(initial_sl - opt_ltp, 2)
        if sl_pts > float(c["max_sl_points"]):
            add_algo_log(cfg["id"], "INFO", f"Skipped {opt_sym}: SL {sl_pts:.1f} pts > max {c['max_sl_points']} pts")
            upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state, last_signal=f"Skipped {opt_sym} (SL > {c['max_sl_points']:.0f} pts)")
            return

        # Dynamic lot sizing: <= 75 pts SL -> 2 lots (40 qty), else 1 lot (20 qty)
        lot_size = int(meta.get("lot") or c["lot_size"])
        lots = 2 if sl_pts <= float(c["two_lot_sl_threshold"]) else 1
        qty = lots * lot_size

        # Target rule: < 200 -> 50% decay; >= 200 -> 2x SL points
        if opt_ltp < float(c["low_premium_threshold"]):
            target_price = round(opt_ltp * 0.50, 2)
        else:
            target_price = round(max(opt_ltp - 2.0 * sl_pts, 5.0), 2)

        res = execute_algo_paper_order(
            symbol=opt_sym,
            exchange=meta.get("exch", "BFO"),
            transaction_type="SELL",
            quantity=qty,
            price=opt_ltp,
            strategy_tag=cfg["name"],
            lot_size=lot_size,
            reason=entry_reason,
        )
        trade_id = res["order_id"]
        record_trade_entry(
            trade_id=trade_id,
            setup_id=cfg["id"],
            setup_name=cfg["name"],
            symbol=opt_sym,
            exchange=meta.get("exch", "BFO"),
            side="SELL",
            qty=qty,
            lots=lots,
            entry_price=opt_ltp,
            initial_sl=initial_sl,
            target_price=target_price,
            entry_reason=entry_reason,
        )

        state["active_trade"] = {
            "trade_id": trade_id,
            "symbol": opt_sym,
            "exchange": meta.get("exch", "BFO"),
            "bias": signal_bias,
            "qty": qty,
            "lots": lots,
            "lot_size": lot_size,
            "entry_price": opt_ltp,
            "initial_sl": initial_sl,
            "active_sl": initial_sl,
            "target_price": target_price,
            "entry_time": now.isoformat(),
        }
        daily_trades = int(cfg.get("daily_trades") or 0) + 1
        upsert_algo_config(
            setup_id=cfg["id"],
            name=cfg["name"],
            state=state,
            daily_trades=daily_trades,
            last_signal=f"SELL {lots}L {opt_sym} @ ₹{opt_ltp} | SL ₹{initial_sl} | Tgt ₹{target_price}",
        )
        add_algo_log(
            cfg["id"],
            "TRADE",
            f"ENTRY SELL {lots}L ({qty}) {opt_sym} @ ₹{opt_ltp} | SL ₹{initial_sl} ({sl_pts:.1f} pts) | Target ₹{target_price} | {entry_reason}",
            {"trade_id": trade_id, "vwap": vwap},
        )

    # ------------------------------------------------------------------
    # Setup 2: F&O Stocks Intraday Futures (3m 200-EMA Crossover)
    # ------------------------------------------------------------------
    def _reset_daily_setup_2(self, cfg: Dict[str, Any], today_str: str) -> Dict[str, Any]:
        state = cfg.get("state") or {}
        if state.get("trade_date") != today_str:
            state["trade_date"] = today_str
            state["traded_candles"] = {}
            state["scanned_count"] = 0
            cfg = upsert_algo_config(
                setup_id=cfg["id"],
                name=cfg["name"],
                status="RUNNING" if cfg.get("enabled") else "STOPPED",
                state=state,
                daily_pnl=0.0,
                daily_trades=0,
                last_signal=f"New trading day {today_str} · Daily counters reset",
            )
        return cfg

    def _close_setup_2_trade(self, cfg: Dict[str, Any], trade_id: str, exit_price: float, reason: str) -> None:
        state = cfg.get("state") or {}
        trades = list(state.get("active_trades") or [])
        trade = next((t for t in trades if t.get("trade_id") == trade_id), None)
        if not trade:
            return

        sym = trade["symbol"]
        qty = int(trade["qty"])
        entry_p = float(trade["entry_price"])
        side = str(trade.get("side") or "BUY").upper()
        exit_tx = "SELL" if side == "BUY" else "BUY"

        res = execute_algo_paper_order(
            symbol=sym,
            exchange=trade.get("exchange", "NFO"),
            transaction_type=exit_tx,
            quantity=qty,
            price=exit_price,
            strategy_tag=cfg["name"],
            lot_size=int(trade.get("lot_size", 1)),
            reason=reason,
        )
        buy_val = entry_p * qty if side == "BUY" else exit_price * qty
        sell_val = exit_price * qty if side == "BUY" else entry_p * qty
        charges = calc_futures_charges(buy_val, sell_val)
        journal = record_trade_exit(
            trade_id=trade_id,
            exit_price=exit_price,
            exit_reason=reason,
            charges=charges,
            final_sl=float(trade["active_sl"]),
        )
        gross = (exit_price - entry_p) * qty if side == "BUY" else (entry_p - exit_price) * qty
        net_pnl = float((journal or {}).get("net_pnl") or (gross - charges))
        new_daily_pnl = round(float(cfg.get("daily_pnl") or 0.0) + net_pnl, 2)

        state["active_trades"] = [t for t in trades if t.get("trade_id") != trade_id]
        max_loss = float((cfg.get("config") or {}).get("max_daily_loss", 10000.0))
        new_status = "DAILY_LIMIT_HIT" if new_daily_pnl <= -abs(max_loss) else cfg["status"]
        new_enabled = 0 if new_daily_pnl <= -abs(max_loss) else cfg["enabled"]

        upsert_algo_config(
            setup_id=cfg["id"],
            name=cfg["name"],
            enabled=new_enabled,
            status=new_status,
            state=state,
            daily_pnl=new_daily_pnl,
            last_signal=f"Exited {sym} @ ₹{exit_price} ({reason}) · Net P&L: ₹{net_pnl:+,.2f}",
        )
        add_algo_log(
            cfg["id"],
            "TRADE",
            f"EXIT {exit_tx} {qty} {sym} @ ₹{exit_price} | Reason: {reason} | Net P&L: ₹{net_pnl:+,.2f}",
            {"trade_id": trade_id, "net_pnl": net_pnl, "order_id": res["order_id"]},
        )
        if new_daily_pnl <= -abs(max_loss):
            add_algo_log(cfg["id"], "WARN", f"Daily max loss ₹{max_loss:,.0f} breached (P&L ₹{new_daily_pnl:,.2f}). Setup paused for today.")

    def _tick_setup_2(self, cfg: Dict[str, Any]) -> None:
        now = now_ist()
        if now.weekday() >= 5:
            return
        today_str = now.date().isoformat()
        cfg = self._reset_daily_setup_2(cfg, today_str)
        c = {**DEFAULT_SETUP_2_CONFIG, **(cfg.get("config") or {})}
        state = cfg.get("state") or {}

        mins_now = now.hour * 60 + now.minute
        start_m = _hhmm_to_minutes(c["start_time"])
        sq_m = _hhmm_to_minutes(c["square_off_time"])
        if mins_now < start_m:
            return

        feed = self._get_feed("HARSHIT")
        if not feed.connected:
            try:
                bcfg = get_broker_config("HARSHIT")
                if (bcfg.get("active_broker") or "angelone") == "angelone":
                    feed.connect("angelone")
                    add_algo_log(cfg["id"], "INFO", "Auto-connected Angel One SmartAPI via TOTP")
            except Exception as e:
                add_algo_log(cfg["id"], "WARN", f"Waiting for Angel One feed connection: {e}")
            if not feed.connected:
                return

        if float(cfg.get("daily_pnl") or 0.0) <= -abs(float(c["max_daily_loss"])):
            upsert_algo_config(
                setup_id=cfg["id"], name=cfg["name"], enabled=0, status="DAILY_LIMIT_HIT",
                last_signal="Daily loss limit reached — paused for today"
            )
            return

        active_trades = list(state.get("active_trades") or [])
        if not active_trades:
            return

        # Ensure active Futures symbols are subscribed for live LTP
        missing_subs = [t["symbol"] for t in active_trades if t["symbol"] not in feed.universe]
        if missing_subs:
            try:
                feed.subscribe(missing_subs)
            except Exception:
                pass

        # 15:15 Auto square-off
        if mins_now >= sq_m:
            for t in active_trades:
                q = feed.quotes.get(t["symbol"], {})
                exit_p = float(q.get("ltp") or t["entry_price"])
                cfg = get_algo_config(cfg["id"]) or cfg
                self._close_setup_2_trade(cfg, t["trade_id"], exit_p, "MIS_AUTO_SQUAREOFF_1515")
            return

        # Monitor SL & 1:2 Target using live quotes
        for t in active_trades:
            sym = t["symbol"]
            ltp = float((feed.quotes.get(sym) or {}).get("ltp") or 0.0)
            if ltp <= 0:
                continue
            side = str(t.get("side") or "BUY").upper()
            sl = float(t["active_sl"])
            tgt = float(t["target_price"])
            if side == "BUY":
                if ltp <= sl:
                    cfg = get_algo_config(cfg["id"]) or cfg
                    self._close_setup_2_trade(cfg, t["trade_id"], ltp, "SL_HIT")
                elif ltp >= tgt:
                    cfg = get_algo_config(cfg["id"]) or cfg
                    self._close_setup_2_trade(cfg, t["trade_id"], ltp, "TARGET_HIT")
            else:
                if ltp >= sl:
                    cfg = get_algo_config(cfg["id"]) or cfg
                    self._close_setup_2_trade(cfg, t["trade_id"], ltp, "SL_HIT")
                elif ltp <= tgt:
                    cfg = get_algo_config(cfg["id"]) or cfg
                    self._close_setup_2_trade(cfg, t["trade_id"], ltp, "TARGET_HIT")

    def _run_setup_2_scanner(self) -> None:
        """Dedicated background scanner for Setup 2 across all F&O Futures."""
        while not self._stop_event.is_set():
            try:
                cfg = get_algo_config(SETUP_2_ID)
                if cfg and cfg.get("enabled"):
                    self._scan_setup_2_once(cfg)
            except Exception as e:
                add_algo_log(SETUP_2_ID, "ERROR", f"Scanner error: {e}")
            time.sleep(10)

    def _scan_setup_2_once(self, cfg: Dict[str, Any]) -> None:
        now = now_ist()
        if now.weekday() >= 5:
            return
        c = {**DEFAULT_SETUP_2_CONFIG, **(cfg.get("config") or {})}
        mins_now = now.hour * 60 + now.minute
        start_m = _hhmm_to_minutes(c["start_time"])
        last_entry_m = _hhmm_to_minutes(c["last_entry_time"])
        if mins_now < start_m or mins_now >= last_entry_m:
            return

        feed = self._get_feed("HARSHIT")
        if not feed.connected:
            return

        state = cfg.get("state") or {}
        active_trades = list(state.get("active_trades") or [])
        if len(active_trades) >= int(c["max_open_trades"]):
            return
        if int(cfg.get("daily_trades") or 0) >= int(c["max_trades_per_day"]):
            return

        fno_list = feed.get_fno_futures_universe()
        if not fno_list:
            return

        ema_period = int(c.get("ema_period", 200))
        rr_ratio = float(c.get("rr_ratio", 2.0))
        lots = int(c.get("lots_per_trade", 1))
        scanned = 0
        valid_candles = 0

        for meta in fno_list:
            if self._stop_event.is_set():
                return
            now = now_ist()
            if (now.hour * 60 + now.minute) >= last_entry_m:
                break

            # Refresh config & persist progress periodically
            if scanned > 0 and scanned % 25 == 0:
                cfg = get_algo_config(SETUP_2_ID) or cfg
                if not cfg.get("enabled"):
                    return
                state = cfg.get("state") or {}
                state["last_scan_at"] = now_ist().isoformat()
                state["scanned_count"] = scanned
                state["valid_candles"] = valid_candles
                upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state)
                active_trades = list(state.get("active_trades") or [])
                if len(active_trades) >= int(c["max_open_trades"]) or int(cfg.get("daily_trades") or 0) >= int(c["max_trades_per_day"]):
                    return

            # Respect candle API cooldown instead of silently returning empty lists
            cd_rem = getattr(feed, "_candle_cooldown_until", 0.0) - time.time()
            if cd_rem > 0:
                time.sleep(min(cd_rem + 1.0, 22.0))

            sym = meta["symbol"]
            scanned += 1
            if any(t.get("symbol") == sym for t in active_trades):
                continue

            # Use NSE Cash (-EQ) chart for signal detection as requested
            eq_sym = meta.get("eq_symbol")
            eq_tok = meta.get("eq_token")
            if eq_sym and eq_tok:
                chart_meta = {"symbol": eq_sym, "token": eq_tok, "exch": "NSE"}
                chart_sym = eq_sym
            else:
                chart_meta = meta
                chart_sym = sym

            cached_hist = self._setup2_history.get(chart_sym)
            if not cached_hist:
                candles = feed.get_historical_candles(chart_sym, interval="3m", days=20, meta_override=chart_meta)
                if not candles:
                    candles = feed.get_historical_candles(chart_sym, interval="3m", days=15, meta_override=chart_meta)
                if candles:
                    self._setup2_history[chart_sym] = candles[-2000:]
            else:
                recent = feed.get_historical_candles(chart_sym, interval="3m", days=1, meta_override=chart_meta)
                if recent:
                    by_t = {x["time"]: x for x in cached_hist}
                    for x in recent:
                        by_t[x["time"]] = x
                    candles = [by_t[t] for t in sorted(by_t.keys())][-2000:]
                    self._setup2_history[chart_sym] = candles
                else:
                    candles = cached_hist

            if len(candles) < ema_period + 5:
                continue

            now_dt = now_ist()
            closed = []
            for c_row in candles:
                try:
                    c_dt = datetime.fromisoformat(str(c_row.get("time", "")))
                    if c_dt.tzinfo is None:
                        c_dt = c_dt.replace(tzinfo=IST)
                    if c_dt + timedelta(minutes=3) <= now_dt:
                        closed.append(c_row)
                except Exception:
                    continue

            if len(closed) < ema_period + 3:
                continue
            valid_candles += 1

            closes = [float(x["close"]) for x in closed]
            emas = compute_ema_series(closes, ema_period)

            # Evaluate strictly the latest closed 3-min candle (closed within last 4.5 min)
            traded_candles = state.get("traded_candles") or {}
            side: Optional[str] = None
            sl_pts = 0.0
            signal_candle_time = ""
            c_close = closes[-1]
            p_close = closes[-2]
            c_ema = emas[-1]
            p_ema = emas[-2]
            p_candle = closed[-2]
            cand_time = str(closed[-1].get("time", ""))

            try:
                last_c_dt = datetime.fromisoformat(cand_time)
                if last_c_dt.tzinfo is None:
                    last_c_dt = last_c_dt.replace(tzinfo=IST)
                is_recent = (now_dt - (last_c_dt + timedelta(minutes=3))).total_seconds() <= 270
            except Exception:
                is_recent = True

            if is_recent and traded_candles.get(sym) != cand_time:
                p_low = float(p_candle["low"])
                p_high = float(p_candle["high"])
                if p_close <= p_ema and c_close > c_ema and p_low < p_ema:
                    pts = round(c_close - p_low, 2)
                    if pts > 0:
                        side = "BUY"
                        sl_pts = pts
                        signal_candle_time = cand_time
                elif p_close >= p_ema and c_close < c_ema and p_high > p_ema:
                    pts = round(p_high - c_close, 2)
                    if pts > 0:
                        side = "SELL"
                        sl_pts = pts
                        signal_candle_time = cand_time

            if not side or sl_pts <= 0:
                continue

            # Subscribe Futures contract so we get live LTP for execution and SL/Target tracking
            try:
                feed.subscribe([sym])
            except Exception:
                pass

            live_ltp = float((feed.quotes.get(sym) or {}).get("ltp") or 0.0)
            if live_ltp <= 0:
                fut_candles = feed.get_historical_candles(sym, interval="3m", days=1, meta_override=meta)
                live_ltp = float(fut_candles[-1]["close"]) if fut_candles else closes[-1]

            if side == "BUY":
                sl_price = round(live_ltp - sl_pts, 2)
                target_price = round(live_ltp + rr_ratio * sl_pts, 2)
                entry_reason = f"Signal Entry (Long) @ ₹{live_ltp}"
            else:
                sl_price = round(live_ltp + sl_pts, 2)
                target_price = round(live_ltp - rr_ratio * sl_pts, 2)
                entry_reason = f"Signal Entry (Short) @ ₹{live_ltp}"

            lot_size = int(meta.get("lot") or 1)
            qty = lots * lot_size

            # Re-fetch latest cfg right before placing order
            cfg = get_algo_config(SETUP_2_ID) or cfg
            if not cfg.get("enabled"):
                return
            state = cfg.get("state") or {}
            active_trades = list(state.get("active_trades") or [])
            if len(active_trades) >= int(c["max_open_trades"]):
                return

            res = execute_algo_paper_order(
                symbol=sym,
                exchange="NFO",
                transaction_type=side,
                quantity=qty,
                price=live_ltp,
                strategy_tag=cfg["name"],
                lot_size=lot_size,
                reason=entry_reason,
            )
            trade_id = res["order_id"]
            record_trade_entry(
                trade_id=trade_id,
                setup_id=cfg["id"],
                setup_name=cfg["name"],
                symbol=sym,
                exchange="NFO",
                side=side,
                qty=qty,
                lots=lots,
                entry_price=live_ltp,
                initial_sl=sl_price,
                target_price=target_price,
                entry_reason=entry_reason,
            )

            active_trades.append({
                "trade_id": trade_id,
                "symbol": sym,
                "exchange": "NFO",
                "side": side,
                "qty": qty,
                "lots": lots,
                "lot_size": lot_size,
                "entry_price": live_ltp,
                "initial_sl": sl_price,
                "active_sl": sl_price,
                "target_price": target_price,
                "entry_time": now.isoformat(),
            })
            traded_candles[sym] = signal_candle_time
            state["active_trades"] = active_trades
            state["traded_candles"] = traded_candles
            state["last_scan_at"] = now.isoformat()
            state["scanned_count"] = scanned
            daily_trades = int(cfg.get("daily_trades") or 0) + 1

            upsert_algo_config(
                setup_id=cfg["id"],
                name=cfg["name"],
                state=state,
                daily_trades=daily_trades,
                last_signal=f"{side} {lots}L {sym} @ ₹{live_ltp} | SL ₹{sl_price} | Tgt ₹{target_price}",
            )
            add_algo_log(
                cfg["id"],
                "TRADE",
                f"ENTRY {side} {lots}L ({qty}) {sym} @ ₹{live_ltp} | SL ₹{sl_price} ({sl_pts:.1f} pts) | Target ₹{target_price} | {entry_reason}",
                {"trade_id": trade_id},
            )

        # Update scan progress
        cfg = get_algo_config(SETUP_2_ID) or cfg
        state = cfg.get("state") or {}
        state["last_scan_at"] = now_ist().isoformat()
        state["scanned_count"] = scanned
        state["valid_candles"] = valid_candles
        upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state)
        add_algo_log(cfg["id"], "INFO", f"Scan cycle complete: {valid_candles}/{scanned} F&O Cash charts evaluated")

    # ------------------------------------------------------------------
    # Setup 3: F&O Stock Option Buying (OI Wall Breakout + VWAP + 1-SD + 1:1 Partial Book)
    # ------------------------------------------------------------------
    def _reset_daily_setup_3(self, cfg: Dict[str, Any], today_str: str) -> Dict[str, Any]:
        state = cfg.get("state") or {}
        if state.get("trade_date") != today_str:
            state["trade_date"] = today_str
            state["traded_candles"] = {}
            state["scanned_count"] = 0
            self._oi_history.clear()
            cfg = upsert_algo_config(
                setup_id=cfg["id"],
                name=cfg["name"],
                status="RUNNING" if cfg.get("enabled") else "STOPPED",
                state=state,
                daily_pnl=0.0,
                daily_trades=0,
                last_signal=f"New trading day {today_str} · Daily counters reset",
            )
        return cfg

    def _partial_book_setup_3_trade(self, cfg: Dict[str, Any], trade_id: str, exit_price: float) -> None:
        """Books 1st lot at 1:1 target so the remaining 2nd lot becomes risk-free."""
        state = cfg.get("state") or {}
        trades = list(state.get("active_trades") or [])
        trade = next((t for t in trades if t.get("trade_id") == trade_id), None)
        if not trade or trade.get("partial_booked"):
            return

        sym = trade["symbol"]
        lot_size = int(trade.get("lot_size") or 1)
        rem_qty = int(trade.get("remaining_qty") or trade["qty"])
        if rem_qty <= lot_size:
            return

        book_qty = lot_size
        entry_p = float(trade["entry_price"])
        execute_algo_paper_order(
            symbol=sym,
            exchange=trade.get("exchange", "NFO"),
            transaction_type="SELL",
            quantity=book_qty,
            price=exit_price,
            strategy_tag=cfg["name"],
            lot_size=lot_size,
            reason="PARTIAL_BOOK_1_TO_1",
        )
        gross_1 = (exit_price - entry_p) * book_qty
        trade["partial_booked"] = True
        trade["partial_exit_price"] = round(exit_price, 2)
        trade["partial_pnl"] = round(gross_1, 2)
        trade["remaining_qty"] = rem_qty - book_qty

        state["active_trades"] = trades
        upsert_algo_config(
            setup_id=cfg["id"],
            name=cfg["name"],
            state=state,
            last_signal=f"Booked 1L {sym} @ ₹{exit_price} (1:1) · 2nd Lot Risk-Free",
        )
        add_algo_log(
            cfg["id"],
            "TRADE",
            f"PARTIAL BOOK 1L ({book_qty}) {sym} @ ₹{exit_price} (1:1) | 2nd Lot now Risk-Free (SL ₹{trade['active_sl']}, Tgt ₹{trade['target_price']})",
            {"trade_id": trade_id, "partial_pnl": gross_1},
        )

    def _close_setup_3_trade(self, cfg: Dict[str, Any], trade_id: str, exit_price: float, reason: str) -> None:
        state = cfg.get("state") or {}
        trades = list(state.get("active_trades") or [])
        trade = next((t for t in trades if t.get("trade_id") == trade_id), None)
        if not trade:
            return

        sym = trade["symbol"]
        rem_qty = int(trade.get("remaining_qty") or trade["qty"])
        total_qty = int(trade["qty"])
        entry_p = float(trade["entry_price"])
        lot_size = int(trade.get("lot_size") or 1)

        res = execute_algo_paper_order(
            symbol=sym,
            exchange=trade.get("exchange", "NFO"),
            transaction_type="SELL",
            quantity=rem_qty,
            price=exit_price,
            strategy_tag=cfg["name"],
            lot_size=lot_size,
            reason=reason,
        )

        partial_pnl = float(trade.get("partial_pnl") or 0.0)
        partial_exit_p = float(trade.get("partial_exit_price") or exit_price)
        rem_gross = (exit_price - entry_p) * rem_qty
        total_gross = partial_pnl + rem_gross
        avg_exit = round(
            ((partial_exit_p * (total_qty - rem_qty)) + (exit_price * rem_qty)) / max(1, total_qty),
            2,
        )
        buy_val = entry_p * total_qty
        sell_val = avg_exit * total_qty
        charges = calc_option_charges(buy_val, sell_val)

        record_trade_exit(
            trade_id=trade_id,
            exit_price=avg_exit,
            exit_reason=reason,
            charges=charges,
            final_sl=float(trade["active_sl"]),
        )
        net_pnl = round(total_gross - charges, 2)
        # Update trade_journal net_pnl to exact combined 2-lot net_pnl
        try:
            conn = get_db_connection()
            conn.execute(
                "UPDATE trade_journal SET gross_pnl = ?, net_pnl = ? WHERE trade_id = ?",
                (round(total_gross, 2), net_pnl, trade_id),
            )
            conn.commit()
            conn.close()
        except Exception:
            pass

        new_daily_pnl = round(float(cfg.get("daily_pnl") or 0.0) + net_pnl, 2)
        state["active_trades"] = [t for t in trades if t.get("trade_id") != trade_id]
        max_loss = float((cfg.get("config") or {}).get("max_daily_loss", 10000.0))
        new_status = "DAILY_LIMIT_HIT" if new_daily_pnl <= -abs(max_loss) else cfg["status"]
        new_enabled = 0 if new_daily_pnl <= -abs(max_loss) else cfg["enabled"]

        upsert_algo_config(
            setup_id=cfg["id"],
            name=cfg["name"],
            enabled=new_enabled,
            status=new_status,
            state=state,
            daily_pnl=new_daily_pnl,
            last_signal=f"Exited {sym} @ ₹{avg_exit} ({reason}) · Net P&L: ₹{net_pnl:+,.2f}",
        )
        add_algo_log(
            cfg["id"],
            "TRADE",
            f"EXIT SELL {rem_qty} {sym} @ ₹{exit_price} | Reason: {reason} | Net P&L: ₹{net_pnl:+,.2f}",
            {"trade_id": trade_id, "net_pnl": net_pnl, "order_id": res["order_id"]},
        )
        if new_daily_pnl <= -abs(max_loss):
            add_algo_log(cfg["id"], "WARN", f"Daily max loss ₹{max_loss:,.0f} breached (P&L ₹{new_daily_pnl:,.2f}). Setup paused for today.")

    def _tick_setup_3(self, cfg: Dict[str, Any]) -> None:
        now = now_ist()
        if now.weekday() >= 5:
            return
        today_str = now.date().isoformat()
        cfg = self._reset_daily_setup_3(cfg, today_str)
        c = {**DEFAULT_SETUP_3_CONFIG, **(cfg.get("config") or {})}
        state = cfg.get("state") or {}

        mins_now = now.hour * 60 + now.minute
        start_m = _hhmm_to_minutes(c["start_time"])
        sq_m = _hhmm_to_minutes(c["square_off_time"])
        if mins_now < start_m:
            return

        feed = self._get_feed("HARSHIT")
        if not feed.connected:
            try:
                bcfg = get_broker_config("HARSHIT")
                if (bcfg.get("active_broker") or "angelone") == "angelone":
                    feed.connect("angelone")
                    add_algo_log(cfg["id"], "INFO", "Auto-connected Angel One SmartAPI via TOTP")
            except Exception as e:
                add_algo_log(cfg["id"], "WARN", f"Waiting for Angel One feed connection: {e}")
            if not feed.connected:
                return

        if float(cfg.get("daily_pnl") or 0.0) <= -abs(float(c["max_daily_loss"])):
            upsert_algo_config(
                setup_id=cfg["id"], name=cfg["name"], enabled=0, status="DAILY_LIMIT_HIT",
                last_signal="Daily loss limit reached — paused for today"
            )
            return

        active_trades = list(state.get("active_trades") or [])
        if not active_trades:
            return

        missing_subs = [t["symbol"] for t in active_trades if t["symbol"] not in feed.universe]
        if missing_subs:
            try:
                feed.subscribe(missing_subs)
            except Exception:
                pass

        if mins_now >= sq_m:
            for t in active_trades:
                q = feed.quotes.get(t["symbol"], {})
                exit_p = float(q.get("ltp") or t["entry_price"])
                cfg = get_algo_config(cfg["id"]) or cfg
                self._close_setup_3_trade(cfg, t["trade_id"], exit_p, "MIS_AUTO_SQUAREOFF_1515")
            return

        for t in active_trades:
            sym = t["symbol"]
            ltp = float((feed.quotes.get(sym) or {}).get("ltp") or 0.0)
            if ltp <= 0:
                continue
            sl = float(t["active_sl"])
            t1 = float(t.get("target1_price") or t["target_price"])
            t2 = float(t["target_price"])

            if ltp <= sl:
                cfg = get_algo_config(cfg["id"]) or cfg
                self._close_setup_3_trade(cfg, t["trade_id"], ltp, "SL_HIT")
                continue

            if not t.get("partial_booked") and ltp >= t1 and int(t.get("remaining_qty") or t["qty"]) > int(t.get("lot_size") or 1):
                cfg = get_algo_config(cfg["id"]) or cfg
                self._partial_book_setup_3_trade(cfg, t["trade_id"], ltp)
                cfg = get_algo_config(cfg["id"]) or cfg

            if ltp >= t2:
                cfg = get_algo_config(cfg["id"]) or cfg
                self._close_setup_3_trade(cfg, t["trade_id"], ltp, "TARGET_HIT")

    def _run_setup_3_scanner(self) -> None:
        """Dedicated background scanner for Setup 3 across F&O stocks."""
        while not self._stop_event.is_set():
            try:
                cfg = get_algo_config(SETUP_3_ID)
                if cfg and cfg.get("enabled"):
                    self._scan_setup_3_once(cfg)
            except Exception as e:
                add_algo_log(SETUP_3_ID, "ERROR", f"Scanner error: {e}")
            time.sleep(12)

    def _scan_setup_3_once(self, cfg: Dict[str, Any]) -> None:
        now = now_ist()
        if now.weekday() >= 5:
            return
        c = {**DEFAULT_SETUP_3_CONFIG, **(cfg.get("config") or {})}
        mins_now = now.hour * 60 + now.minute
        start_m = _hhmm_to_minutes(c["start_time"])
        last_entry_m = _hhmm_to_minutes(c["last_entry_time"])
        if mins_now < start_m or mins_now >= last_entry_m:
            return

        feed = self._get_feed("HARSHIT")
        if not feed.connected:
            return

        state = cfg.get("state") or {}
        active_trades = list(state.get("active_trades") or [])
        if len(active_trades) >= int(c["max_open_trades"]):
            return
        if int(cfg.get("daily_trades") or 0) >= int(c["max_trades_per_day"]):
            return

        fno_list = feed.get_fno_futures_universe()
        eq_items = [
            {"exch": "NSE", "token": m["eq_token"], "symbol": m["eq_symbol"], "underlying": m["underlying"]}
            for m in fno_list if m.get("eq_token") and m.get("eq_symbol")
        ]
        if not eq_items:
            return

        spot_raw = feed.fetch_quotes_raw(eq_items)
        today_str = now.date().isoformat()
        oi_ema_period = int(c.get("oi_ema_period", 5))
        rr_ratio = float(c.get("rr_ratio", 2.0))
        lots = int(c.get("lots_per_trade", 2))
        scanned = 0
        breakouts = 0

        for item in eq_items:
            if self._stop_event.is_set():
                return
            now = now_ist()
            if (now.hour * 60 + now.minute) >= last_entry_m:
                break

            if scanned > 0 and scanned % 25 == 0:
                cfg = get_algo_config(SETUP_3_ID) or cfg
                if not cfg.get("enabled"):
                    return
                state = cfg.get("state") or {}
                state["last_scan_at"] = now.isoformat()
                state["scanned_count"] = scanned
                upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state)
                active_trades = list(state.get("active_trades") or [])
                if len(active_trades) >= int(c["max_open_trades"]) or int(cfg.get("daily_trades") or 0) >= int(c["max_trades_per_day"]):
                    return

            scanned += 1
            und = item["underlying"]
            sq = spot_raw.get(str(item["token"]))
            spot_ltp = float((sq or {}).get("ltp") or 0.0)
            if spot_ltp <= 0:
                continue

            chain = feed.get_stock_option_strikes(und, spot_ltp, strikes_each_side=8)
            if not chain:
                continue

            opt_raw = feed.fetch_quotes_raw(chain)
            if not opt_raw:
                continue

            # Find Highest CE OI strike (CE Wall) and Highest PE OI strike (PE Wall)
            ce_wall: Optional[Dict[str, Any]] = None
            pe_wall: Optional[Dict[str, Any]] = None
            max_ce_oi = -1.0
            max_pe_oi = -1.0
            for oc in chain:
                fq = opt_raw.get(str(oc["token"]))
                if not fq:
                    continue
                oi = float(fq.get("opnInterest") or 0.0)
                ltp = float(fq.get("ltp") or 0.0)
                oc["_oi"] = oi
                oc["_ltp"] = ltp
                if oc["type"] == "CE" and oi > max_ce_oi:
                    max_ce_oi = oi
                    ce_wall = oc
                elif oc["type"] == "PE" and oi > max_pe_oi:
                    max_pe_oi = oi
                    pe_wall = oc

            # Record live OI series for both walls so EMA(OI) builds continuously from 09:20
            for wall in (ce_wall, pe_wall):
                if wall and wall.get("_oi", 0.0) > 0:
                    hist = self._oi_history.setdefault(wall["symbol"], [])
                    hist.append(wall["_oi"])
                    if len(hist) > 120:
                        self._oi_history[wall["symbol"]] = hist[-120:]

            # Check Spot Breakout across CE Wall (Bullish -> Buy CE) or PE Wall (Bearish -> Buy PE)
            candidates: List[Dict[str, Any]] = []
            if ce_wall and max_ce_oi > 0 and spot_ltp > float(ce_wall["strike"]):
                candidates.append(ce_wall)
            if pe_wall and max_pe_oi > 0 and spot_ltp < float(pe_wall["strike"]):
                candidates.append(pe_wall)

            for opt_meta in candidates:
                opt_sym = opt_meta["symbol"]
                if any(t.get("symbol") == opt_sym for t in active_trades):
                    continue
                breakouts += 1

                # Hybrid OI unwinding confirmation:
                # Use OI < EMA(OI) once >= 5 readings exist, else fallback to Current OI < Previous OI
                oi_series = self._oi_history.get(opt_sym, [])
                if len(oi_series) >= oi_ema_period:
                    oi_emas = compute_ema_series(oi_series, oi_ema_period)
                    oi_unwinding = oi_series[-1] < oi_emas[-1]
                elif len(oi_series) >= 2:
                    oi_unwinding = oi_series[-1] < oi_series[-2]
                else:
                    oi_unwinding = False

                if not oi_unwinding:
                    continue

                # Fetch 3m Option candles only for confirmed breakout + unwinding candidates
                cd_rem = getattr(feed, "_candle_cooldown_until", 0.0) - time.time()
                if cd_rem > 0:
                    time.sleep(min(cd_rem + 1.0, 22.0))

                opt_candles = feed.get_historical_candles(opt_sym, interval="3m", days=1, meta_override=opt_meta)
                if not opt_candles:
                    continue

                now_dt = now_ist()
                closed = []
                for c_row in opt_candles:
                    try:
                        c_dt = datetime.fromisoformat(str(c_row.get("time", "")))
                        if c_dt.tzinfo is None:
                            c_dt = c_dt.replace(tzinfo=IST)
                        if c_dt + timedelta(minutes=3) <= now_dt and str(c_row.get("time", "")).startswith(today_str):
                            closed.append(c_row)
                    except Exception:
                        continue

                if len(closed) < 3:
                    continue

                vwaps, sd_1 = compute_intraday_vwap_series_and_sd(closed, today_str)
                if len(vwaps) < 2 or sd_1 <= 0:
                    continue

                c_close = float(closed[-1]["close"])
                p_close = float(closed[-2]["close"])
                c_vwap = vwaps[-1]
                p_vwap = vwaps[-2]
                cand_time = str(closed[-1].get("time", ""))

                traded_candles = state.get("traded_candles") or {}
                if traded_candles.get(opt_sym) == cand_time:
                    continue

                # Entry right on 3m close above VWAP
                if not (p_close <= p_vwap and c_close > c_vwap):
                    continue

                try:
                    feed.subscribe([opt_sym])
                except Exception:
                    pass

                live_ltp = float((feed.quotes.get(opt_sym) or {}).get("ltp") or opt_meta.get("_ltp") or c_close)
                if live_ltp <= 0:
                    live_ltp = c_close

                sl_price = round(max(c_vwap - sd_1, 0.05), 2)
                sl_pts = round(live_ltp - sl_price, 2)
                if sl_pts <= 0:
                    continue

                target1_price = round(live_ltp + sl_pts, 2)
                target2_price = round(live_ltp + rr_ratio * sl_pts, 2)
                lot_size = int(opt_meta.get("lot") or 1)
                qty = lots * lot_size

                cfg = get_algo_config(SETUP_3_ID) or cfg
                if not cfg.get("enabled"):
                    return
                state = cfg.get("state") or {}
                active_trades = list(state.get("active_trades") or [])
                if len(active_trades) >= int(c["max_open_trades"]):
                    return

                entry_reason = f"Signal Entry ({opt_meta['type']}) @ ₹{live_ltp}"
                res = execute_algo_paper_order(
                    symbol=opt_sym,
                    exchange="NFO",
                    transaction_type="BUY",
                    quantity=qty,
                    price=live_ltp,
                    strategy_tag=cfg["name"],
                    lot_size=lot_size,
                    reason=entry_reason,
                )
                trade_id = res["order_id"]
                record_trade_entry(
                    trade_id=trade_id,
                    setup_id=cfg["id"],
                    setup_name=cfg["name"],
                    symbol=opt_sym,
                    exchange="NFO",
                    side="BUY",
                    qty=qty,
                    lots=lots,
                    entry_price=live_ltp,
                    initial_sl=sl_price,
                    target_price=target2_price,
                    entry_reason=entry_reason,
                )

                active_trades.append({
                    "trade_id": trade_id,
                    "symbol": opt_sym,
                    "exchange": "NFO",
                    "side": "BUY",
                    "qty": qty,
                    "remaining_qty": qty,
                    "lots": lots,
                    "lot_size": lot_size,
                    "entry_price": live_ltp,
                    "initial_sl": sl_price,
                    "active_sl": sl_price,
                    "target1_price": target1_price,
                    "target_price": target2_price,
                    "partial_booked": False,
                    "partial_pnl": 0.0,
                    "entry_time": now.isoformat(),
                })
                traded_candles[opt_sym] = cand_time
                state["active_trades"] = active_trades
                state["traded_candles"] = traded_candles
                state["last_scan_at"] = now.isoformat()
                state["scanned_count"] = scanned
                daily_trades = int(cfg.get("daily_trades") or 0) + 1

                upsert_algo_config(
                    setup_id=cfg["id"],
                    name=cfg["name"],
                    state=state,
                    daily_trades=daily_trades,
                    last_signal=f"BUY {lots}L {opt_sym} @ ₹{live_ltp} | SL ₹{sl_price} | T1 ₹{target1_price} | T2 ₹{target2_price}",
                )
                add_algo_log(
                    cfg["id"],
                    "TRADE",
                    f"ENTRY BUY {lots}L ({qty}) {opt_sym} @ ₹{live_ltp} | SL ₹{sl_price} ({sl_pts:.1f} pts) | T1 ₹{target1_price} (1:1) | T2 ₹{target2_price} (1:2)",
                    {"trade_id": trade_id},
                )

        cfg = get_algo_config(SETUP_3_ID) or cfg
        state = cfg.get("state") or {}
        state["last_scan_at"] = now_ist().isoformat()
        state["scanned_count"] = scanned
        state["breakouts"] = breakouts
        upsert_algo_config(setup_id=cfg["id"], name=cfg["name"], state=state)
        add_algo_log(cfg["id"], "INFO", f"Scan cycle complete: {scanned} F&O stocks checked ({breakouts} breakout candidates)")
