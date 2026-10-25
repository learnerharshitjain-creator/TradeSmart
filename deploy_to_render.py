"""
Automated Render Cloud Deployment Utility for TradeSmart
Connects to Render REST API and deploys TradeSmart automatically.
"""

import sys
import time
import json
import urllib.request
import urllib.error

API_BASE = "https://api.render.com/v1"
REPO_URL = "https://github.com/learnerharshitjain-creator/TradeSmart"

def make_request(endpoint: str, api_key: str, method: str = "GET", data: dict = None):
    url = f"{API_BASE}{endpoint}"
    headers = {
        "Authorization": f"Bearer {api_key.strip()}",
        "Accept": "application/json",
        "Content-Type": "application/json"
    }
    body = json.dumps(data).encode("utf-8") if data else None
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req) as resp:
            content = resp.read().decode("utf-8")
            return json.loads(content) if content else {}
    except urllib.error.HTTPError as e:
        err_msg = e.read().decode("utf-8")
        print(f" [!] Render API Error ({e.code}): {err_msg}")
        return None
    except Exception as e:
        print(f" [!] Request failed: {e}")
        return None

def deploy_tradesmart(api_key: str):
    print("=" * 66)
    print("        Deploying TradeSmart to Render Cloud (Singapore)        ")
    print("=" * 66)
    
    # 1. Fetch Owner ID
    print(" [*] Authenticating with Render API...")
    owners = make_request("/owners", api_key)
    if not owners:
        print(" [!] Could not retrieve user account. Check if API Key is valid.")
        return False
    
    owner = owners[0].get("owner", {})
    owner_id = owner.get("id")
    owner_name = owner.get("name") or owner.get("email")
    print(f" [✓] Authenticated as: {owner_name} (ID: {owner_id})")

    # 2. Check if service already exists
    print(" [*] Checking existing services...")
    services = make_request(f"/services?name=tradesmart-terminal", api_key) or []
    existing_srv = None
    for s in services:
        srv_data = s.get("service", {})
        if srv_data.get("name") == "tradesmart-terminal":
            existing_srv = srv_data
            break

    if existing_srv:
        srv_id = existing_srv.get("id")
        live_url = existing_srv.get("serviceDetails", {}).get("url")
        print(f" [✓] Existing service found: {srv_id}")
        print(f" [*] Triggering fresh deploy of main branch...")
        deploy_res = make_request(f"/services/{srv_id}/deploys", api_key, method="POST", data={"clearCache": "clear"})
        if deploy_res:
            print(f" [✓] Deployment triggered successfully!")
            print(f"\n [★] Your Live Cloud URL: {live_url}")
            return live_url
    else:
        # 3. Create new service
        print(" [*] Creating new Web Service on Render (Free Docker in Singapore)...")
        payload = {
            "type": "web_service",
            "name": "tradesmart-terminal",
            "ownerId": owner_id,
            "repo": REPO_URL,
            "branch": "main",
            "autoDeploy": "yes",
            "serviceDetails": {
                "env": "docker",
                "plan": "free",
                "region": "singapore"
            }
        }
        res = make_request("/services", api_key, method="POST", data=payload)
        if not res:
            print(" [!] Failed to create service. Make sure Render has access to your GitHub account.")
            return False

        srv_data = res.get("service", {})
        srv_id = srv_data.get("id")
        live_url = srv_data.get("serviceDetails", {}).get("url") or f"https://tradesmart-terminal.onrender.com"
        print(f" [✓] Web service created! (Service ID: {srv_id})")
        print(f"\n [★] Your Live Cloud URL: {live_url}")
        return live_url

if __name__ == "__main__":
    if len(sys.argv) > 1:
        key = sys.argv[1].strip()
    else:
        key = input("Enter your Render API Key (from dashboard.render.com/u/settings#api-keys): ").strip()
    
    if key:
        deploy_tradesmart(key)
    else:
        print("[!] No API key provided.")
