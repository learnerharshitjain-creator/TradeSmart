"""
Virtual F&O Trading Platform - Database Layer
SQLite with WAL mode for fast concurrent reads and ACID transactional integrity.
Configured for Single-User Dedicated Access: harshit / @harshit1234
"""
import sqlite3
import os
import json
from datetime import datetime, date, timedelta
from typing import Dict, Any, List, Optional, Tuple

DB_FILE = os.getenv("DB_PATH", "trading.db")
PRIMARY_USER = "HARSHIT"
PRIMARY_PASSWORD = "@harshit1234"
DEFAULT_CAPITAL = 10000000.0

def get_db_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_FILE, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    # Enable WAL mode for high performance
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    return conn

def init_db(default_capital: float = DEFAULT_CAPITAL, default_pin: str = "123456"):
    conn = get_db_connection()
    cursor = conn.cursor()

    # 1. Accounts Table (Single-User Personal Account)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS account (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        username TEXT DEFAULT 'HARSHIT',
        password TEXT DEFAULT '@harshit1234',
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
        cursor.execute("ALTER TABLE account ADD COLUMN username TEXT DEFAULT 'HARSHIT'")
    except Exception:
        pass
    try:
        cursor.execute("ALTER TABLE account ADD COLUMN password TEXT DEFAULT '@harshit1234'")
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

    # 7. Terminal State Persistence
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS terminal_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    """)

    # 8. User Accounts Table (Dedicated Single User)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS user_accounts (
        username TEXT PRIMARY KEY,
        password TEXT NOT NULL DEFAULT '@harshit1234',
        pin TEXT NOT NULL DEFAULT '123456',
        starting_capital REAL NOT NULL DEFAULT 10000000.0,
        available_cash REAL NOT NULL DEFAULT 10000000.0,
        used_margin REAL NOT NULL DEFAULT 0.0,
        realized_pnl REAL NOT NULL DEFAULT 0.0,
        is_circuit_locked INTEGER NOT NULL DEFAULT 0,
        circuit_reason TEXT DEFAULT '',
        circuit_locked_at TEXT DEFAULT '',
        plan TEXT DEFAULT 'LIFETIME',
        subscription_expires_at TEXT DEFAULT 'PERMANENT',
        is_subscription_active INTEGER DEFAULT 1,
        status TEXT DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    """)

    # 9. Broker Config
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS user_broker_config (
        username TEXT PRIMARY KEY,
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

    # 10. Multi-Tenant Terminal State V2
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS terminal_state_v2 (
        username TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (username, key)
    );
    """)

    # 11. Algo Setups & Runtime State
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS algo_configs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'STOPPED',
        config_json TEXT NOT NULL DEFAULT '{}',
        state_json TEXT NOT NULL DEFAULT '{}',
        daily_pnl REAL NOT NULL DEFAULT 0.0,
        daily_trades INTEGER NOT NULL DEFAULT 0,
        last_signal TEXT DEFAULT '',
        updated_at TEXT NOT NULL
    );
    """)

    # 12. Algo Execution & Signal Logs
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS algo_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        setup_id TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        level TEXT NOT NULL DEFAULT 'INFO',
        message TEXT NOT NULL,
        meta_json TEXT DEFAULT '{}'
    );
    """)

    # 13. Trade Journal (Complete Entry-to-Exit Audit Record)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS trade_journal (
        id TEXT PRIMARY KEY,
        setup_id TEXT NOT NULL DEFAULT 'manual',
        setup_name TEXT NOT NULL DEFAULT 'Manual',
        symbol TEXT NOT NULL,
        exchange TEXT NOT NULL DEFAULT 'BFO',
        side TEXT NOT NULL,
        qty INTEGER NOT NULL,
        lots INTEGER NOT NULL DEFAULT 1,
        entry_price REAL NOT NULL,
        exit_price REAL DEFAULT 0.0,
        initial_sl REAL DEFAULT 0.0,
        final_sl REAL DEFAULT 0.0,
        target_price REAL DEFAULT 0.0,
        entry_time TEXT NOT NULL,
        exit_time TEXT DEFAULT '',
        entry_reason TEXT DEFAULT '',
        exit_reason TEXT DEFAULT '',
        gross_pnl REAL DEFAULT 0.0,
        charges REAL DEFAULT 0.0,
        net_pnl REAL DEFAULT 0.0,
        status TEXT NOT NULL DEFAULT 'OPEN'
    );
    """)

    # Safe migrations for Zerodha Kite Connect columns on broker tables
    for tbl in ("broker_config", "user_broker_config"):
        for col, ctype in (
            ("zerodha_api_key", "TEXT DEFAULT ''"),
            ("zerodha_api_secret", "TEXT DEFAULT ''"),
            ("zerodha_access_token", "TEXT DEFAULT ''"),
            ("zerodha_token_date", "TEXT DEFAULT ''"),
        ):
            try:
                cursor.execute(f"ALTER TABLE {tbl} ADD COLUMN {col} {ctype}")
            except Exception:
                pass

    now_iso = datetime.utcnow().isoformat()

    # 1. Update/Ensure Account table (id=1) has HARSHIT credentials
    cursor.execute("SELECT * FROM account WHERE id = 1")
    legacy_acc = cursor.fetchone()
    if not legacy_acc:
        cursor.execute("""
        INSERT INTO account (id, username, password, pin, starting_capital, available_cash, used_margin, realized_pnl, is_circuit_locked, created_at, updated_at)
        VALUES (1, 'HARSHIT', '@harshit1234', ?, ?, ?, 0.0, 0.0, 0, ?, ?)
        """, (default_pin, default_capital, default_capital, now_iso, now_iso))
        cursor.execute("""
        INSERT INTO ledger (timestamp, particulars, voucher_type, debit, credit, running_balance, reference_id)
        VALUES (?, 'Opening Virtual Capital Allocation', 'DEPOSIT', 0.0, ?, ?, 'INIT-VIRTUAL')
        """, (now_iso, default_capital, default_capital))
    else:
        cursor.execute("""
        UPDATE account
        SET username = 'HARSHIT', password = '@harshit1234', updated_at = ?
        WHERE id = 1
        """, (now_iso,))

    # 2. Enforce Single User in user_accounts: Remove all other users except HARSHIT
    cursor.execute("DELETE FROM user_accounts WHERE username != 'HARSHIT'")

    # Ensure HARSHIT exists in user_accounts with active lifetime status
    cursor.execute("SELECT * FROM user_accounts WHERE username = 'HARSHIT'")
    harshit_acc = cursor.fetchone()
    if not harshit_acc:
        cursor.execute("""
        INSERT INTO user_accounts (
            username, password, pin, starting_capital, available_cash,
            used_margin, realized_pnl, is_circuit_locked, created_at, updated_at,
            plan, subscription_expires_at, is_subscription_active, status
        ) VALUES ('HARSHIT', '@harshit1234', '123456', ?, ?, 0.0, 0.0, 0, ?, ?, 'LIFETIME', 'PERMANENT', 1, 'ACTIVE')
        """, (default_capital, default_capital, now_iso, now_iso))
    else:
        cursor.execute("""
        UPDATE user_accounts
        SET password = '@harshit1234', plan = 'LIFETIME', subscription_expires_at = 'PERMANENT',
            is_subscription_active = 1, status = 'ACTIVE', updated_at = ?
        WHERE username = 'HARSHIT'
        """, (now_iso,))

    # 3. Clean up other users in user_broker_config and ensure HARSHIT entry
    cursor.execute("SELECT * FROM broker_config WHERE id = 1")
    legacy_broker = cursor.fetchone()

    cursor.execute("DELETE FROM user_broker_config WHERE username != 'HARSHIT'")
    cursor.execute("SELECT username FROM user_broker_config WHERE username = 'HARSHIT'")
    if not cursor.fetchone():
        cursor.execute("""
        INSERT INTO user_broker_config (
            username, active_broker, angel_api_key, angel_client_id, angel_mpin, angel_totp_secret,
            fyers_app_id, fyers_access_token, fyers_secret_key, is_active, last_connected_at
        ) VALUES ('HARSHIT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            legacy_broker["active_broker"] if legacy_broker else "angelone",
            legacy_broker["angel_api_key"] if legacy_broker else "",
            legacy_broker["angel_client_id"] if legacy_broker else "",
            legacy_broker["angel_mpin"] if legacy_broker else "",
            legacy_broker["angel_totp_secret"] if legacy_broker else "",
            legacy_broker["fyers_app_id"] if legacy_broker else "",
            legacy_broker["fyers_access_token"] if legacy_broker else "",
            legacy_broker["fyers_secret_key"] if legacy_broker else "",
            legacy_broker["is_active"] if legacy_broker else 0,
            now_iso
        ))

    # 4. Clean up other users in terminal_state_v2
    cursor.execute("DELETE FROM terminal_state_v2 WHERE username != 'HARSHIT'")

    # Ensure smartapi_config & broker_config row 1 exist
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

def get_account_state(username: str = PRIMARY_USER) -> Dict[str, Any]:
    u = PRIMARY_USER
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM user_accounts WHERE username = ?", (u,))
    row = cursor.fetchone()
    if not row:
        cursor.execute("SELECT * FROM account WHERE id = 1")
        row = cursor.fetchone()
    acc = dict(row or {})
    conn.close()
    return acc

def reset_account_capital(username: str = PRIMARY_USER, new_capital: float = DEFAULT_CAPITAL) -> Dict[str, Any]:
    u = PRIMARY_USER
    conn = get_db_connection()
    cursor = conn.cursor()
    now_iso = datetime.utcnow().isoformat()
    cursor.execute("""
    UPDATE user_accounts
    SET starting_capital = ?,
        available_cash = ?,
        used_margin = 0.0,
        realized_pnl = 0.0,
        is_circuit_locked = 0,
        circuit_reason = '',
        updated_at = ?
    WHERE username = ?
    """, (new_capital, new_capital, now_iso, u))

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

    # Also clear positions & orders
    cursor.execute("DELETE FROM terminal_state_v2 WHERE username = ? AND key IN ('positions', 'orders')", (u,))
    cursor.execute("DELETE FROM terminal_state WHERE key IN ('positions', 'orders')")

    conn.commit()
    conn.close()
    return get_account_state(u)

def update_account_pin(username: str = PRIMARY_USER, new_pin: str = "123456") -> bool:
    u = PRIMARY_USER
    conn = get_db_connection()
    cursor = conn.cursor()
    now_iso = datetime.utcnow().isoformat()
    cursor.execute("UPDATE user_accounts SET pin = ?, updated_at = ? WHERE username = ?", (new_pin, now_iso, u))
    cursor.execute("UPDATE account SET pin = ?, updated_at = ? WHERE id = 1", (new_pin, now_iso))
    conn.commit()
    conn.close()
    return True

def verify_account_pin(username: str = PRIMARY_USER, input_pin: str = "123456") -> bool:
    acc = get_account_state(PRIMARY_USER)
    return acc.get("pin") == str(input_pin)

def verify_user_credentials(username: str, password: str) -> bool:
    res = verify_or_create_user(username, password)
    return res is not None

def verify_or_create_user(username: str, password: str) -> Optional[Dict[str, Any]]:
    """
    Strict single-user authentication: Only HARSHIT with @harshit1234 can login.
    No other users are allowed or registered.
    """
    u = (username or "").strip().upper()
    p = (password or "").strip()
    if u != PRIMARY_USER or p != PRIMARY_PASSWORD:
        return None

    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM user_accounts WHERE username = ?", (PRIMARY_USER,))
    row = cursor.fetchone()
    conn.close()

    cap = row["starting_capital"] if row else DEFAULT_CAPITAL
    return {
        "username": "HARSHIT",
        "name": "Harshit",
        "capital": cap,
        "plan": "LIFETIME",
        "status": "ACTIVE",
        "is_new": False
    }

def update_user_credentials(username: str, old_password: str, new_username: Optional[str], new_password: Optional[str]) -> bool:
    """Updates password for single user."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT password FROM user_accounts WHERE username = 'HARSHIT'")
    row = cursor.fetchone()
    current_pass = (row["password"] if row else PRIMARY_PASSWORD).strip()
    if old_password.strip() != current_pass:
        conn.close()
        return False

    now_iso = datetime.utcnow().isoformat()
    if new_password:
        cursor.execute("UPDATE user_accounts SET password = ?, updated_at = ? WHERE username = 'HARSHIT'", (new_password.strip(), now_iso))
        cursor.execute("UPDATE account SET password = ?, updated_at = ? WHERE id = 1", (new_password.strip(), now_iso))

    conn.commit()
    conn.close()
    return True

def get_user_profile(username: str = PRIMARY_USER) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT username, starting_capital, available_cash FROM user_accounts WHERE username = 'HARSHIT'", ())
    row = cursor.fetchone()
    conn.close()
    if row:
        return {
            "username": "HARSHIT",
            "name": "Harshit",
            "capital": row["starting_capital"]
        }
    return {
        "username": "HARSHIT",
        "name": "Harshit",
        "capital": DEFAULT_CAPITAL
    }

def check_user_active_status(username: str) -> Tuple[bool, str]:
    """Single-user terminal: Harshit is always active with Lifetime Access."""
    u = (username or "").strip().upper()
    if u == PRIMARY_USER:
        return True, "Single User Lifetime Access"
    return False, "Access Denied: Terminal restricted to harshit."

def deactivate_user(username: str) -> bool:
    return False

def activate_user(username: str, plan: str = "LIFETIME", days: int = 3650) -> bool:
    return True

def create_user_manually(username: str, password: str, pin: str = "123456", plan: str = "LIFETIME", days: int = 3650, starting_capital: float = DEFAULT_CAPITAL) -> Dict[str, Any]:
    return {"status": "error", "message": "Multi-user creation is disabled in single-user mode."}

def delete_user_account(username: str) -> bool:
    return False

def update_user_subscription(username: str, plan: str = "LIFETIME", days: int = 3650) -> bool:
    return True

def get_all_user_accounts() -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT username, password, status, plan, is_subscription_active, subscription_expires_at, starting_capital, available_cash, created_at FROM user_accounts")
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows

def clear_all_trade_data(username: str = PRIMARY_USER, capital: float = DEFAULT_CAPITAL) -> Dict[str, Any]:
    """Wipes all positions, orders, and ledger to start completely fresh."""
    conn = get_db_connection()
    cursor = conn.cursor()
    now_iso = datetime.utcnow().isoformat()
    cursor.execute("DELETE FROM terminal_state_v2 WHERE username = 'HARSHIT'")
    cursor.execute("DELETE FROM terminal_state")
    cursor.execute("DELETE FROM orders")
    cursor.execute("DELETE FROM positions")
    cursor.execute("DELETE FROM ledger")
    cursor.execute("""
    UPDATE user_accounts
    SET starting_capital = ?,
        available_cash = ?,
        used_margin = 0.0,
        realized_pnl = 0.0,
        is_circuit_locked = 0,
        circuit_reason = '',
        updated_at = ?
    WHERE username = 'HARSHIT'
    """, (capital, capital, now_iso))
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
    VALUES (?, 'Opening Virtual Capital Allocation', 'DEPOSIT', 0.0, ?, ?, 'INIT-VIRTUAL')
    """, (now_iso, capital, capital))
    conn.commit()
    conn.close()
    return {"status": "success", "message": "All trades, positions, and orders wiped clean for Harshit."}

def get_broker_config(username: str = PRIMARY_USER) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM user_broker_config WHERE username = 'HARSHIT'")
    row = cursor.fetchone()
    if not row:
        cursor.execute("SELECT * FROM broker_config WHERE id = 1")
        row = cursor.fetchone()
    res = dict(row or {})
    conn.close()
    return res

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
    username: str = PRIMARY_USER,
    active_broker: Optional[str] = None,
    angel_api_key: Optional[str] = None,
    angel_client_id: Optional[str] = None,
    angel_mpin: Optional[str] = None,
    angel_totp_secret: Optional[str] = None,
    fyers_app_id: Optional[str] = None,
    fyers_access_token: Optional[str] = None,
    fyers_secret_key: Optional[str] = None,
    zerodha_api_key: Optional[str] = None,
    zerodha_api_secret: Optional[str] = None,
    zerodha_access_token: Optional[str] = None,
    zerodha_token_date: Optional[str] = None,
    is_active: Optional[int] = None
) -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM user_broker_config WHERE username = 'HARSHIT'")
    row = cursor.fetchone()
    current = dict(row or {})

    updated = {
        "username": "HARSHIT",
        "active_broker": active_broker if active_broker is not None else current.get("active_broker", "angelone"),
        "angel_api_key": angel_api_key if angel_api_key is not None else current.get("angel_api_key", ""),
        "angel_client_id": angel_client_id if angel_client_id is not None else current.get("angel_client_id", ""),
        "angel_mpin": angel_mpin if angel_mpin is not None else current.get("angel_mpin", ""),
        "angel_totp_secret": angel_totp_secret if angel_totp_secret is not None else current.get("angel_totp_secret", ""),
        "fyers_app_id": fyers_app_id if fyers_app_id is not None else current.get("fyers_app_id", ""),
        "fyers_access_token": fyers_access_token if fyers_access_token is not None else current.get("fyers_access_token", ""),
        "fyers_secret_key": fyers_secret_key if fyers_secret_key is not None else current.get("fyers_secret_key", ""),
        "zerodha_api_key": zerodha_api_key if zerodha_api_key is not None else current.get("zerodha_api_key", ""),
        "zerodha_api_secret": zerodha_api_secret if zerodha_api_secret is not None else current.get("zerodha_api_secret", ""),
        "zerodha_access_token": zerodha_access_token if zerodha_access_token is not None else current.get("zerodha_access_token", ""),
        "zerodha_token_date": zerodha_token_date if zerodha_token_date is not None else current.get("zerodha_token_date", ""),
        "is_active": is_active if is_active is not None else current.get("is_active", 0),
        "last_connected_at": datetime.utcnow().isoformat()
    }

    cursor.execute("""
    INSERT INTO user_broker_config (
        username, active_broker, angel_api_key, angel_client_id, angel_mpin, angel_totp_secret,
        fyers_app_id, fyers_access_token, fyers_secret_key,
        zerodha_api_key, zerodha_api_secret, zerodha_access_token, zerodha_token_date,
        is_active, last_connected_at
    ) VALUES (:username, :active_broker, :angel_api_key, :angel_client_id, :angel_mpin, :angel_totp_secret,
              :fyers_app_id, :fyers_access_token, :fyers_secret_key,
              :zerodha_api_key, :zerodha_api_secret, :zerodha_access_token, :zerodha_token_date,
              :is_active, :last_connected_at)
    ON CONFLICT(username) DO UPDATE SET
        active_broker = excluded.active_broker,
        angel_api_key = excluded.angel_api_key,
        angel_client_id = excluded.angel_client_id,
        angel_mpin = excluded.angel_mpin,
        angel_totp_secret = excluded.angel_totp_secret,
        fyers_app_id = excluded.fyers_app_id,
        fyers_access_token = excluded.fyers_access_token,
        fyers_secret_key = excluded.fyers_secret_key,
        zerodha_api_key = excluded.zerodha_api_key,
        zerodha_api_secret = excluded.zerodha_api_secret,
        zerodha_access_token = excluded.zerodha_access_token,
        zerodha_token_date = excluded.zerodha_token_date,
        is_active = excluded.is_active,
        last_connected_at = excluded.last_connected_at;
    """, updated)

    # Keep legacy tables in sync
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
        zerodha_api_key = :zerodha_api_key,
        zerodha_api_secret = :zerodha_api_secret,
        zerodha_access_token = :zerodha_access_token,
        zerodha_token_date = :zerodha_token_date,
        is_active = :is_active,
        last_connected_at = :last_connected_at
    WHERE id = 1
    """, updated)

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
    if updated["zerodha_api_key"]: env_vars["ZERODHA_API_KEY"] = updated["zerodha_api_key"]
    if updated["zerodha_api_secret"]: env_vars["ZERODHA_API_SECRET"] = updated["zerodha_api_secret"]
    if updated["zerodha_access_token"]: env_vars["ZERODHA_ACCESS_TOKEN"] = updated["zerodha_access_token"]
    if updated["active_broker"]: env_vars["ACTIVE_BROKER"] = updated["active_broker"]

    if env_vars:
        try:
            update_env_file(env_vars)
        except Exception:
            pass

    return updated

def save_terminal_state(state: Dict[str, Any], username: str = PRIMARY_USER):
    """Saves terminal state into SQLite for HARSHIT."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS terminal_state_v2 (
        username TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (username, key)
    );
    """)
    now_iso = datetime.utcnow().isoformat()
    for k, v in state.items():
        if k == "username":
            continue
        val_str = json.dumps(v)
        cursor.execute("""
        INSERT INTO terminal_state_v2 (username, key, value, updated_at)
        VALUES ('HARSHIT', ?, ?, ?)
        ON CONFLICT(username, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        """, (k, val_str, now_iso))

        # Also keep legacy single-user table updated
        cursor.execute("""
        INSERT INTO terminal_state (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        """, (k, val_str, now_iso))

    conn.commit()
    conn.close()

def get_terminal_state(username: str = PRIMARY_USER) -> Dict[str, Any]:
    """Retrieves full synchronized terminal state for HARSHIT from SQLite."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS terminal_state_v2 (
        username TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (username, key)
    );
    """)
    cursor.execute("SELECT key, value FROM terminal_state_v2 WHERE username = 'HARSHIT'")
    rows = cursor.fetchall()

    if not rows:
        cursor.execute("SELECT key, value FROM terminal_state")
        rows = cursor.fetchall()

    conn.close()
    result = {}
    for r in rows:
        try:
            result[r["key"]] = json.loads(r["value"])
        except Exception:
            result[r["key"]] = r["value"]
    return result

def clear_terminal_state(username: str = PRIMARY_USER):
    """Wipes terminal state from SQLite."""
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM terminal_state_v2 WHERE username = 'HARSHIT'")
    cursor.execute("DELETE FROM terminal_state")
    conn.commit()
    conn.close()


# =====================================================================
# Algo Configs, Algo Logs, Trade Journal & Cloud Backup / Sync Helpers
# =====================================================================

def get_algo_configs() -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM algo_configs ORDER BY id ASC")
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    for r in rows:
        try:
            r["config"] = json.loads(r.get("config_json") or "{}")
        except Exception:
            r["config"] = {}
        try:
            r["state"] = json.loads(r.get("state_json") or "{}")
        except Exception:
            r["state"] = {}
    return rows


def get_algo_config(setup_id: str) -> Optional[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM algo_configs WHERE id = ?", (setup_id,))
    row = cursor.fetchone()
    conn.close()
    if not row:
        return None
    r = dict(row)
    try:
        r["config"] = json.loads(r.get("config_json") or "{}")
    except Exception:
        r["config"] = {}
    try:
        r["state"] = json.loads(r.get("state_json") or "{}")
    except Exception:
        r["state"] = {}
    return r


def upsert_algo_config(
    setup_id: str,
    name: str,
    enabled: Optional[int] = None,
    status: Optional[str] = None,
    config: Optional[Dict[str, Any]] = None,
    state: Optional[Dict[str, Any]] = None,
    daily_pnl: Optional[float] = None,
    daily_trades: Optional[int] = None,
    last_signal: Optional[str] = None,
) -> Dict[str, Any]:
    existing = get_algo_config(setup_id) or {}
    now_iso = datetime.utcnow().isoformat()
    row = {
        "id": setup_id,
        "name": name or existing.get("name", setup_id),
        "enabled": enabled if enabled is not None else existing.get("enabled", 0),
        "status": status if status is not None else existing.get("status", "STOPPED"),
        "config_json": json.dumps(config if config is not None else existing.get("config", {})),
        "state_json": json.dumps(state if state is not None else existing.get("state", {})),
        "daily_pnl": float(daily_pnl if daily_pnl is not None else existing.get("daily_pnl", 0.0)),
        "daily_trades": int(daily_trades if daily_trades is not None else existing.get("daily_trades", 0)),
        "last_signal": last_signal if last_signal is not None else existing.get("last_signal", ""),
        "updated_at": now_iso,
    }
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
    INSERT INTO algo_configs (id, name, enabled, status, config_json, state_json, daily_pnl, daily_trades, last_signal, updated_at)
    VALUES (:id, :name, :enabled, :status, :config_json, :state_json, :daily_pnl, :daily_trades, :last_signal, :updated_at)
    ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        enabled = excluded.enabled,
        status = excluded.status,
        config_json = excluded.config_json,
        state_json = excluded.state_json,
        daily_pnl = excluded.daily_pnl,
        daily_trades = excluded.daily_trades,
        last_signal = excluded.last_signal,
        updated_at = excluded.updated_at
    """, row)
    conn.commit()
    conn.close()
    schedule_cloud_sync()
    return get_algo_config(setup_id) or row


def add_algo_log(setup_id: str, level: str, message: str, meta: Optional[Dict[str, Any]] = None):
    now_iso = datetime.utcnow().isoformat()
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute(
        "INSERT INTO algo_logs (setup_id, timestamp, level, message, meta_json) VALUES (?, ?, ?, ?, ?)",
        (setup_id, now_iso, (level or "INFO").upper(), message, json.dumps(meta or {}))
    )
    # Keep latest 1000 logs per setup to avoid unbounded DB growth
    cursor.execute(
        "DELETE FROM algo_logs WHERE id NOT IN (SELECT id FROM algo_logs ORDER BY id DESC LIMIT 1000)"
    )
    conn.commit()
    conn.close()


def get_algo_logs(setup_id: Optional[str] = None, limit: int = 150) -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    if setup_id:
        cursor.execute(
            "SELECT * FROM algo_logs WHERE setup_id = ? ORDER BY id DESC LIMIT ?",
            (setup_id, limit)
        )
    else:
        cursor.execute("SELECT * FROM algo_logs ORDER BY id DESC LIMIT ?", (limit,))
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows


def record_trade_entry(
    trade_id: str,
    setup_id: str,
    setup_name: str,
    symbol: str,
    exchange: str,
    side: str,
    qty: int,
    lots: int,
    entry_price: float,
    initial_sl: float,
    target_price: float,
    entry_reason: str,
    entry_time: Optional[str] = None,
) -> Dict[str, Any]:
    now_iso = entry_time or datetime.utcnow().isoformat()
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("""
    INSERT OR REPLACE INTO trade_journal (
        id, setup_id, setup_name, symbol, exchange, side, qty, lots,
        entry_price, exit_price, initial_sl, final_sl, target_price,
        entry_time, exit_time, entry_reason, exit_reason,
        gross_pnl, charges, net_pnl, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0.0, ?, ?, ?, ?, '', ?, '', 0.0, 0.0, 0.0, 'OPEN')
    """, (
        trade_id, setup_id, setup_name, symbol, exchange, side.upper(), int(qty), int(lots),
        float(entry_price), float(initial_sl), float(initial_sl), float(target_price),
        now_iso, entry_reason
    ))
    conn.commit()
    conn.close()
    schedule_cloud_sync()
    return {"id": trade_id, "status": "OPEN"}


def update_trade_sl(trade_id: str, new_sl: float):
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("UPDATE trade_journal SET final_sl = ? WHERE id = ? AND status = 'OPEN'", (float(new_sl), trade_id))
    conn.commit()
    conn.close()


def record_trade_exit(
    trade_id: str,
    exit_price: float,
    exit_reason: str,
    charges: float = 0.0,
    final_sl: Optional[float] = None,
    exit_time: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    now_iso = exit_time or datetime.utcnow().isoformat()
    conn = get_db_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM trade_journal WHERE id = ?", (trade_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        return None
    t = dict(row)
    entry_p = float(t["entry_price"])
    qty = int(t["qty"])
    side = t["side"].upper()
    if side == "SELL":
        gross_pnl = (entry_p - float(exit_price)) * qty
    else:
        gross_pnl = (float(exit_price) - entry_p) * qty
    net_pnl = gross_pnl - float(charges)
    sl_val = float(final_sl) if final_sl is not None else float(t["final_sl"])

    cursor.execute("""
    UPDATE trade_journal
    SET exit_price = ?, final_sl = ?, exit_time = ?, exit_reason = ?,
        gross_pnl = ?, charges = ?, net_pnl = ?, status = 'CLOSED'
    WHERE id = ?
    """, (
        round(float(exit_price), 2), round(sl_val, 2), now_iso, exit_reason,
        round(gross_pnl, 2), round(float(charges), 2), round(net_pnl, 2), trade_id
    ))
    conn.commit()
    cursor.execute("SELECT * FROM trade_journal WHERE id = ?", (trade_id,))
    updated = dict(cursor.fetchone())
    conn.close()
    schedule_cloud_sync()
    return updated


def get_trade_journal(setup_id: Optional[str] = None, limit: int = 500) -> List[Dict[str, Any]]:
    conn = get_db_connection()
    cursor = conn.cursor()
    if setup_id and setup_id != "ALL":
        cursor.execute(
            "SELECT * FROM trade_journal WHERE setup_id = ? ORDER BY entry_time DESC LIMIT ?",
            (setup_id, limit)
        )
    else:
        cursor.execute("SELECT * FROM trade_journal ORDER BY entry_time DESC LIMIT ?", (limit,))
    rows = [dict(r) for r in cursor.fetchall()]
    conn.close()
    return rows


def export_full_backup() -> Dict[str, Any]:
    conn = get_db_connection()
    cursor = conn.cursor()
    data: Dict[str, Any] = {"exported_at": datetime.utcnow().isoformat()}
    for tbl in ("account", "orders", "positions", "ledger", "algo_configs", "trade_journal"):
        try:
            cursor.execute(f"SELECT * FROM {tbl}")
            data[tbl] = [dict(r) for r in cursor.fetchall()]
        except Exception:
            data[tbl] = []
    conn.close()
    return data


def import_full_backup(payload: Dict[str, Any]) -> bool:
    if not isinstance(payload, dict):
        return False
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        for tbl in ("orders", "positions", "ledger", "algo_configs", "trade_journal"):
            rows = payload.get(tbl)
            if not isinstance(rows, list) or not rows:
                continue
            cursor.execute(f"DELETE FROM {tbl}")
            cols = list(rows[0].keys())
            placeholders = ", ".join(["?"] * len(cols))
            col_list = ", ".join(cols)
            for r in rows:
                cursor.execute(
                    f"INSERT OR REPLACE INTO {tbl} ({col_list}) VALUES ({placeholders})",
                    tuple(r.get(c) for c in cols)
                )
        acc_rows = payload.get("account")
        if isinstance(acc_rows, list) and acc_rows:
            a = acc_rows[0]
            cursor.execute("""
            UPDATE account
            SET available_cash = ?, used_margin = ?, realized_pnl = ?, updated_at = ?
            WHERE id = 1
            """, (
                float(a.get("available_cash", DEFAULT_CAPITAL)),
                float(a.get("used_margin", 0.0)),
                float(a.get("realized_pnl", 0.0)),
                datetime.utcnow().isoformat()
            ))
        conn.commit()
        return True
    except Exception:
        conn.rollback()
        return False
    finally:
        conn.close()


_sync_lock = None
_sync_timer = None


def _sync_to_postgres_now():
    db_url = os.getenv("DATABASE_URL", "").strip()
    if not db_url:
        return
    try:
        import psycopg2
        snap = json.dumps(export_full_backup())
        pg = psycopg2.connect(db_url, connect_timeout=10)
        cur = pg.cursor()
        cur.execute("""
        CREATE TABLE IF NOT EXISTS tradesmart_backups (
            id TEXT PRIMARY KEY,
            snapshot_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        """)
        cur.execute("""
        INSERT INTO tradesmart_backups (id, snapshot_json, updated_at)
        VALUES ('HARSHIT', %s, %s)
        ON CONFLICT (id) DO UPDATE SET snapshot_json = EXCLUDED.snapshot_json, updated_at = EXCLUDED.updated_at;
        """, (snap, datetime.utcnow().isoformat()))
        pg.commit()
        cur.close()
        pg.close()
    except Exception as e:
        print(f"[DB SYNC] Postgres backup skipped/failed: {e}")


def schedule_cloud_sync():
    """Debounced background sync to PostgreSQL when DATABASE_URL is configured."""
    if not os.getenv("DATABASE_URL", "").strip():
        return
    import threading
    global _sync_lock, _sync_timer
    if _sync_lock is None:
        _sync_lock = threading.Lock()
    with _sync_lock:
        if _sync_timer is not None:
            _sync_timer.cancel()
        _sync_timer = threading.Timer(2.0, _sync_to_postgres_now)
        _sync_timer.daemon = True
        _sync_timer.start()


def restore_snapshot_from_postgres_if_empty():
    """On cold start (e.g. Render free tier), restore trade records from Postgres if local SQLite is fresh."""
    db_url = os.getenv("DATABASE_URL", "").strip()
    if not db_url:
        return
    try:
        conn = get_db_connection()
        cur_sq = conn.cursor()
        cur_sq.execute("SELECT COUNT(*) FROM orders")
        ord_cnt = cur_sq.fetchone()[0]
        cur_sq.execute("SELECT COUNT(*) FROM trade_journal")
        trd_cnt = cur_sq.fetchone()[0]
        conn.close()
        if ord_cnt > 0 or trd_cnt > 0:
            return

        import psycopg2
        pg = psycopg2.connect(db_url, connect_timeout=10)
        cur = pg.cursor()
        cur.execute("SELECT snapshot_json FROM tradesmart_backups WHERE id = 'HARSHIT'")
        row = cur.fetchone()
        cur.close()
        pg.close()
        if row and row[0]:
            payload = json.loads(row[0])
            if import_full_backup(payload):
                print("[DB SYNC] Restored TradeSmart records from PostgreSQL cloud backup.")
    except Exception as e:
        print(f"[DB SYNC] Postgres restore skipped: {e}")
