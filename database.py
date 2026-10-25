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
        "is_active": is_active if is_active is not None else current.get("is_active", 0),
        "last_connected_at": datetime.utcnow().isoformat()
    }

    cursor.execute("""
    INSERT INTO user_broker_config (
        username, active_broker, angel_api_key, angel_client_id, angel_mpin, angel_totp_secret,
        fyers_app_id, fyers_access_token, fyers_secret_key, is_active, last_connected_at
    ) VALUES (:username, :active_broker, :angel_api_key, :angel_client_id, :angel_mpin, :angel_totp_secret,
              :fyers_app_id, :fyers_access_token, :fyers_secret_key, :is_active, :last_connected_at)
    ON CONFLICT(username) DO UPDATE SET
        active_broker = excluded.active_broker,
        angel_api_key = excluded.angel_api_key,
        angel_client_id = excluded.angel_client_id,
        angel_mpin = excluded.angel_mpin,
        angel_totp_secret = excluded.angel_totp_secret,
        fyers_app_id = excluded.fyers_app_id,
        fyers_access_token = excluded.fyers_access_token,
        fyers_secret_key = excluded.fyers_secret_key,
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
