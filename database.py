"""
Virtual F&O Trading Platform - Database Layer
SQLite with WAL mode for fast concurrent reads and ACID transactional integrity.
"""
import sqlite3
import os
import json
from datetime import datetime
from typing import Dict, Any, List, Optional

DB_FILE = os.getenv("DB_PATH", "trading.db")

def get_db_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_FILE, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    # Enable WAL mode for high performance
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    return conn

def init_db(default_capital: float = 10000000.0, default_pin: str = "123456"):
    conn = get_db_connection()
    cursor = conn.cursor()

    # 1. Accounts Table (Single-User Personal Account)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS account (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        username TEXT DEFAULT 'TRADER1',
        password TEXT DEFAULT 'trade123',
        pin TEXT NOT NULL DEFAULT '123456',
        starting_capital REAL NOT NULL,
        available_cash REAL NOT NULL,
        used_margin REAL NOT NULL DEFAULT 0.0,
        realized_pnl REAL NOT NULL DEFAULT 0.0,
        is_circuit_locked INTEGER NOT NULL DEFAULT 0,
        circuit_reason TEXT DEFAULT '',
        circuit_locked_at TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    """)

    # Ensure username and password columns exist if table was previously created
    try:
        cursor.execute("ALTER TABLE account ADD COLUMN username TEXT DEFAULT 'TRADER1'")
    except Exception:
        pass
    try:
        cursor.execute("ALTER TABLE account ADD COLUMN password TEXT DEFAULT 'trade123'")
    except Exception:
        pass

    # 2. Orders Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        exchange TEXT NOT NULL DEFAULT 'NFO',
        transaction_type TEXT NOT NULL, /* BUY or SELL */
        order_type TEXT NOT NULL,       /* MARKET or LIMIT */
        product TEXT NOT NULL,          /* MIS or NRML */
        quantity INTEGER NOT NULL,
        price REAL NOT NULL,
        trigger_price REAL DEFAULT 0.0,
        stop_loss REAL DEFAULT 0.0,
        average_price REAL DEFAULT 0.0,
        status TEXT NOT NULL,           /* COMPLETE, REJECTED, OPEN, CANCELLED */
        status_message TEXT DEFAULT '',
        strategy_tag TEXT DEFAULT 'General',
        placed_at TEXT NOT NULL,
        completed_at TEXT DEFAULT ''
    );
    """)

    # 3. Open Positions Table
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS positions (
        id TEXT PRIMARY KEY,            /* e.g., NIFTY24800CE_MIS */
        symbol TEXT NOT NULL,
        exchange TEXT NOT NULL DEFAULT 'NFO',
        product TEXT NOT NULL,          /* MIS or NRML */
        quantity INTEGER NOT NULL,      /* Positive for Long, Negative for Short */
        buy_avg_price REAL NOT NULL DEFAULT 0.0,
        sell_avg_price REAL NOT NULL DEFAULT 0.0,
        last_price REAL NOT NULL DEFAULT 0.0,
        unrealized_pnl REAL NOT NULL DEFAULT 0.0,
        realized_pnl REAL NOT NULL DEFAULT 0.0,
        strategy_tag TEXT DEFAULT 'General',
        lot_size INTEGER NOT NULL DEFAULT 25,
        updated_at TEXT NOT NULL
    );
    """)

    # 4. Financial Ledger (Zerodha Console Style)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp TEXT NOT NULL,
        particulars TEXT NOT NULL,
        voucher_type TEXT NOT NULL,     /* DEPOSIT, TRADE_EXPENSE, TRADE_CREDIT, REALIZED_PNL, CHARGES */
        debit REAL NOT NULL DEFAULT 0.0,
        credit REAL NOT NULL DEFAULT 0.0,
        running_balance REAL NOT NULL,
        reference_id TEXT DEFAULT ''
    );
    """)

    # 5. SmartAPI Credentials Storage
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS smartapi_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        api_key TEXT DEFAULT '',
        client_id TEXT DEFAULT '',
        pin TEXT DEFAULT '',
        totp_secret TEXT DEFAULT '',
        is_active INTEGER DEFAULT 0,
        last_connected_at TEXT DEFAULT ''
    );
    """)

    # 6. Unified Broker Config (Angel One & Fyers)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS broker_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        active_broker TEXT DEFAULT 'angelone',
        angel_api_key TEXT DEFAULT '',
        angel_client_id TEXT DEFAULT '',
        angel_mpin TEXT DEFAULT '',
        angel_totp_secret TEXT DEFAULT '',
        fyers_app_id TEXT DEFAULT '',
        fyers_access_token TEXT DEFAULT '',
        fyers_secret_key TEXT DEFAULT '',
        is_active INTEGER DEFAULT 0,
        last_connected_at TEXT DEFAULT ''
    );
    """)

    # Seed initial account if not existing
    cursor.execute("SELECT id FROM account WHERE id = 1")
    row = cursor.fetchone()
    now_iso = datetime.utcnow().isoformat()

    if not row:
        cursor.execute("""
        INSERT INTO account (id, pin, starting_capital, available_cash, used_margin, realized_pnl, is_circuit_locked, created_at, updated_at)
        VALUES (1, ?, ?, ?, 0.0, 0.0, 0, ?, ?)
        """, (default_pin, default_capital, default_capital, now_iso, now_iso))

        # Initial capital credit into Ledger
        cursor.execute("""
        INSERT INTO ledger (timestamp, particulars, voucher_type, debit, credit, running_balance, reference_id)
        VALUES (?, 'Opening Virtual Capital Allocation', 'DEPOSIT', 0.0, ?, ?, 'INIT-VIRTUAL')
        """, (now_iso, default_capital, default_capital))

    cursor.execute("SELECT id FROM smartapi_config WHERE id = 1")
    if not cursor.fetchone():
        cursor.execute("""
        INSERT INTO smartapi_config (id, api_key, client_id, pin, totp_secret, is_active)
        VALUES (1, '', '', '', '', 0)
        """)

    cursor.execute("SELECT id FROM broker_config WHERE id = 1")
    if not cursor.fetchone():
        cursor.execute("""
        INSERT INTO broker_config (id, active_broker, angel_api_key, angel_client_id, angel_mpin, angel_totp_secret, fyers_app_id, fyers_access_token, fyers_secret_key, is_active)
        VALUES (1, 'angelone', '', '', '', '', '', '', '', 0)
        """)

    conn.commit()
    conn.close()

def get_account_state() -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM account WHERE id = 1")
    acc = dict(cursor.fetchone() or {})
    conn.close()
    return acc

def reset_account_capital(new_capital: float) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    now_iso = datetime.utcnow().isoformat()
    cursor.execute("""
    UPDATE account
    SET starting_capital = ?,
        available_cash = ?,
        used_margin = 0.0,
        realized_pnl = 0.0,
        is_circuit_locked = 0,
        circuit_reason = '',
        updated_at = ?
    WHERE id = 1
    """, (new_capital, new_capital, now_iso))

    # Delete existing open positions and clear orders
    cursor.execute("DELETE FROM positions")
    cursor.execute("DELETE FROM orders")

    # Add ledger entry
    cursor.execute("""
    INSERT INTO ledger (timestamp, particulars, voucher_type, debit, credit, running_balance, reference_id)
    VALUES (?, 'Capital Reset / Adjustment', 'DEPOSIT', 0.0, ?, ?, 'RESET')
    """, (now_iso, new_capital, new_capital))

    conn.commit()
    conn.close()
    return get_account_state()

def update_account_pin(new_pin: str) -> bool:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("UPDATE account SET pin = ?, updated_at = ? WHERE id = 1", (new_pin, datetime.utcnow().isoformat()))
    conn.commit()
    conn.close()
    return True

def verify_account_pin(input_pin: str) -> bool:
    acc = get_account_state()
    return acc.get("pin") == str(input_pin)

def verify_user_credentials(username: str, password: str) -> bool:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT username, password FROM account WHERE id = 1")
    row = dict(cursor.fetchone() or {})
    conn.close()
    valid_user = (row.get("username") or "TRADER1").strip().upper()
    valid_pass = (row.get("password") or "trade123").strip()
    return username.strip().upper() == valid_user and password.strip() == valid_pass

def update_user_credentials(old_password: str, new_username: Optional[str], new_password: Optional[str]) -> bool:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT password FROM account WHERE id = 1")
    row = dict(cursor.fetchone() or {})
    current_pass = (row.get("password") or "trade123").strip()
    if old_password.strip() != current_pass:
        conn.close()
        return False

    now_iso = datetime.utcnow().isoformat()
    if new_username and new_password:
        cursor.execute("UPDATE account SET username = ?, password = ?, updated_at = ? WHERE id = 1",
                       (new_username.strip().upper(), new_password.strip(), now_iso))
    elif new_password:
        cursor.execute("UPDATE account SET password = ?, updated_at = ? WHERE id = 1",
                       (new_password.strip(), now_iso))
    elif new_username:
        cursor.execute("UPDATE account SET username = ?, updated_at = ? WHERE id = 1",
                       (new_username.strip().upper(), now_iso))

    conn.commit()
    conn.close()
    return True

def get_user_profile() -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT username, starting_capital, available_cash FROM account WHERE id = 1")
    row = dict(cursor.fetchone() or {})
    conn.close()
    return {
        "username": row.get("username") or "TRADER1",
        "name": "Trader Desk",
        "capital": row.get("starting_capital", 10000000.0)
    }

def clear_all_trade_data(capital: float = 10000000.0) -> Dict[str, Any]:
    """Wipes all positions, orders, and ledger to start completely clean."""
    conn = get_db_connection()
    cursor = conn.cursor()
    now_iso = datetime.utcnow().isoformat()
    cursor.execute("DELETE FROM positions")
    cursor.execute("DELETE FROM orders")
    cursor.execute("DELETE FROM ledger")
    cursor.execute("""
    UPDATE account
    SET starting_capital = ?,
        available_cash = ?,
        used_margin = 0.0,
        realized_pnl = 0.0,
        is_circuit_locked = 0,
        circuit_reason = '',
        updated_at = ?
    WHERE id = 1
    """, (capital, capital, now_iso))
    cursor.execute("""
    INSERT INTO ledger (timestamp, particulars, voucher_type, debit, credit, running_balance, reference_id)
    VALUES (?, 'Account Data Cleared / Capital Reset', 'DEPOSIT', 0.0, ?, ?, 'FRESH-START')
    """, (now_iso, capital, capital))
    conn.commit()
    conn.close()
    return {"status": "success", "message": "All trades, positions, and orders wiped clean."}

def get_broker_config() -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM broker_config WHERE id = 1")
    row = dict(cursor.fetchone() or {})
    conn.close()
    return row

def update_env_file(key_vals: Dict[str, str], env_path: str = ".env"):
    """Persists credentials into local .env file so they reload on next launch."""
    lines = []
    if os.path.isfile(env_path):
        with open(env_path, "r", encoding="utf-8") as f:
            lines = f.readlines()

    existing_keys = set()
    new_lines = []
    for line in lines:
        stripped = line.strip()
        if "=" in stripped and not stripped.startswith("#"):
            k = stripped.split("=", 1)[0].strip()
            existing_keys.add(k)
            if k in key_vals:
                new_lines.append(f"{k}={key_vals[k]}\n")
            else:
                new_lines.append(line)
        else:
            new_lines.append(line)

    for k, v in key_vals.items():
        if k not in existing_keys:
            new_lines.append(f"{k}={v}\n")

    with open(env_path, "w", encoding="utf-8") as f:
        f.writelines(new_lines)

    for k, v in key_vals.items():
        os.environ[k] = str(v)

def save_broker_config(
    active_broker: Optional[str] = None,
    angel_api_key: Optional[str] = None,
    angel_client_id: Optional[str] = None,
    angel_mpin: Optional[str] = None,
    angel_totp_secret: Optional[str] = None,
    fyers_app_id: Optional[str] = None,
    fyers_access_token: Optional[str] = None,
    fyers_secret_key: Optional[str] = None,
    is_active: Optional[int] = None
) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM broker_config WHERE id = 1")
    current = dict(cursor.fetchone() or {})

    updated = {
        "active_broker": active_broker if active_broker is not None else current.get("active_broker", "angelone"),
        "angel_api_key": angel_api_key if angel_api_key is not None else current.get("angel_api_key", ""),
        "angel_client_id": angel_client_id if angel_client_id is not None else current.get("angel_client_id", ""),
        "angel_mpin": angel_mpin if angel_mpin is not None else current.get("angel_mpin", ""),
        "angel_totp_secret": angel_totp_secret if angel_totp_secret is not None else current.get("angel_totp_secret", ""),
        "fyers_app_id": fyers_app_id if fyers_app_id is not None else current.get("fyers_app_id", ""),
        "fyers_access_token": fyers_access_token if fyers_access_token is not None else current.get("fyers_access_token", ""),
        "fyers_secret_key": fyers_secret_key if fyers_secret_key is not None else current.get("fyers_secret_key", ""),
        "is_active": is_active if is_active is not None else current.get("is_active", 0),
        "last_connected_at": datetime.utcnow().isoformat()
    }

    cursor.execute("""
    UPDATE broker_config
    SET active_broker = :active_broker,
        angel_api_key = :angel_api_key,
        angel_client_id = :angel_client_id,
        angel_mpin = :angel_mpin,
        angel_totp_secret = :angel_totp_secret,
        fyers_app_id = :fyers_app_id,
        fyers_access_token = :fyers_access_token,
        fyers_secret_key = :fyers_secret_key,
        is_active = :is_active,
        last_connected_at = :last_connected_at
    WHERE id = 1
    """, updated)

    # Also keep legacy smartapi_config in sync
    cursor.execute("""
    UPDATE smartapi_config
    SET api_key = ?, client_id = ?, pin = ?, totp_secret = ?, is_active = ?, last_connected_at = ?
    WHERE id = 1
    """, (
        updated["angel_api_key"],
        updated["angel_client_id"],
        updated["angel_mpin"],
        updated["angel_totp_secret"],
        updated["is_active"],
        updated["last_connected_at"]
    ))

    conn.commit()
    conn.close()

    # Sync to .env
    env_vars = {}
    if updated["angel_api_key"]: env_vars["ANGEL_API_KEY"] = updated["angel_api_key"]
    if updated["angel_client_id"]: env_vars["ANGEL_CLIENT_ID"] = updated["angel_client_id"]
    if updated["angel_mpin"]: env_vars["ANGEL_MPIN"] = updated["angel_mpin"]
    if updated["angel_totp_secret"]: env_vars["ANGEL_TOTP_SECRET"] = updated["angel_totp_secret"]
    if updated["fyers_app_id"]: env_vars["FYERS_APP_ID"] = updated["fyers_app_id"]
    if updated["fyers_access_token"]: env_vars["FYERS_ACCESS_TOKEN"] = updated["fyers_access_token"]
    if updated["fyers_secret_key"]: env_vars["FYERS_SECRET_KEY"] = updated["fyers_secret_key"]
    if updated["active_broker"]: env_vars["ACTIVE_BROKER"] = updated["active_broker"]

    if env_vars:
        update_env_file(env_vars)

    return updated

