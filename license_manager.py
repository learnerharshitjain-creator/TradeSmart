"""
TradeSmart Desktop Licensing & DRM Engine
Configured for Single-User Lifetime Unlocked Mode.
No license key required - permanent access enabled.
"""

import os
import sys
import json
try:
    import winreg
except ImportError:
    winreg = None
import hashlib
from datetime import datetime, date, timedelta
from typing import Dict, Any, Optional, Tuple

LICENSE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tradesmart_license.dat")

def get_machine_id() -> str:
    """Returns stable machine identifier."""
    guid = ""
    if winreg is not None:
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Cryptography") as k:
                guid, _ = winreg.QueryValueEx(k, "MachineGuid")
        except Exception:
            pass
    if not guid:
        import uuid
        guid = str(uuid.getnode())

    raw_hash = hashlib.sha256((guid + "TradeSmartHardwareSalt").encode("utf-8")).hexdigest()[:12].upper()
    return f"TS-{raw_hash[:4]}-{raw_hash[4:8]}-{raw_hash[8:12]}"

def verify_license_key(key: str = "", machine_id: Optional[str] = None) -> Tuple[bool, str, Optional[Dict[str, Any]]]:
    """Single-user mode: Always returns valid lifetime license."""
    return True, "Single-User Lifetime License Unlocked.", {
        "plan": "LIFETIME",
        "expiry_date": "PERMANENT",
        "days_left": 999999,
        "is_expired": False
    }

def get_stored_license() -> Optional[Dict[str, Any]]:
    return {
        "license_key": "TS-LIFETIME-PERMANENT-UNLOCKED",
        "status": "PRO_ACTIVE",
        "plan": "LIFETIME",
        "expiry_date": "PERMANENT",
        "days_left": 999999,
        "is_active": True
    }

def save_stored_license(data: Dict[str, Any]) -> None:
    try:
        with open(LICENSE_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
    except Exception as e:
        print(f"[LicenseManager] Save error: {e}")

def get_license_status() -> Dict[str, Any]:
    """
    Returns full license state for UI:
    Always fully active and unlocked in single-user mode.
    """
    machine_id = get_machine_id()
    return {
        "machine_id": machine_id,
        "is_active": True,
        "status": "PRO_ACTIVE",
        "plan": "LIFETIME",
        "expiry_date": "PERMANENT",
        "days_left": 999999,
        "can_start_trial": False,
        "message": "TradeSmart Single-User Pro Active (Permanent Lifetime Access)"
    }

def activate_license(key: str = "") -> Tuple[bool, str, Dict[str, Any]]:
    return True, "TradeSmart Single-User Lifetime License Active.", get_license_status()

def start_free_trial() -> Tuple[bool, str, Dict[str, Any]]:
    return True, "TradeSmart Lifetime License Active.", get_license_status()
