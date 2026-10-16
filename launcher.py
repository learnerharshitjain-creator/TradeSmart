import os
import sys
import time
import socket
import subprocess
import webbrowser
import urllib.request

PROJ_DIR = os.path.dirname(os.path.abspath(__file__))
PORT = 8000
HOST = "127.0.0.1"
URL = f"http://{HOST}:{PORT}"

CHROME_PATHS = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]

def is_port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex((HOST, port)) == 0

def kill_port(port: int):
    """Frees up port 8000 if an old TradeSmart or zombie process is holding it."""
    try:
        cmd = f'cmd /c "for /f \\"tokens=5\\" %a in (\'netstat -aon ^| findstr /r \\":{port}.*LISTENING\\"\' ) do taskkill /f /pid %a >nul 2>&1"'
        subprocess.run(cmd, shell=True, capture_output=True)
        time.sleep(1)
    except Exception:
        pass

def wait_for_server(timeout_sec: float = 15.0) -> bool:
    start = time.time()
    while time.time() - start < timeout_sec:
        try:
            with urllib.request.urlopen(f"{URL}/api/live/status", timeout=1) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.5)
    return False

def open_desktop_window():
    # Try Chrome in App Mode (frameless native window look)
    for p in CHROME_PATHS:
        if os.path.isfile(p):
            profile_dir = os.path.expandvars(r"%LOCALAPPDATA%\TradeSmart\DesktopProfile")
            os.makedirs(profile_dir, exist_ok=True)
            try:
                subprocess.Popen([
                    p,
                    f"--app={URL}",
                    f"--user-data-dir={profile_dir}",
                    "--no-first-run",
                    "--disable-default-apps"
                ])
                return "Dedicated App Window"
            except Exception:
                pass
    # Fallback to default browser
    webbrowser.open(URL)
    return "Default Web Browser"

def main():
    os.chdir(PROJ_DIR)

    # Ensure Node & Python in PATH
    node_dir = os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WinGet\Packages\OpenJS.NodeJS.LTS_Microsoft.Winget.Source_8wekyb3d8bbwe\node-v24.20.0-win-x64")
    if os.path.isdir(node_dir) and node_dir not in os.environ.get("PATH", ""):
        os.environ["PATH"] = node_dir + os.pathsep + os.environ["PATH"]

    print("=" * 66)
    print("        TradeSmart - Virtual F&O Trading Terminal (Desktop)       ")
    print("=" * 66)
    print(" Initializing environment and services...")

    # Build frontend if dist is missing
    dist_index = os.path.join(PROJ_DIR, "dist", "index.html")
    if not os.path.isfile(dist_index):
        print(" [!] Frontend bundle not found. Building with Vite...")
        subprocess.run(["npm.cmd", "run", "build"], cwd=PROJ_DIR, shell=True)

    # Clean port if occupied
    if is_port_in_use(PORT):
        print(f" [*] Port {PORT} is busy. Freeing port...")
        kill_port(PORT)

    # Launch FastAPI Server
    print(" [*] Starting TradeSmart FastAPI backend & UI engine...")
    server_process = subprocess.Popen(
        [sys.executable, "app.py"],
        cwd=PROJ_DIR
    )

    if not wait_for_server():
        print(" [ERROR] Failed to start TradeSmart server. Please check logs.")
        server_process.terminate()
        input(" Press Enter to exit...")
        return

    # Open UI
    mode_str = open_desktop_window()

    print("\n" + "=" * 66)
    print(f" [✓] Status:           ACTIVE AND RUNNING")
    print(f" [✓] Terminal URL:     {URL}")
    print(f" [✓] Window Mode:      {mode_str}")
    print(f" [✓] Default PIN:      123456")
    print(f" [✓] Default Capital:  ₹1,00,00,000 (1 Crore INR)")
    print(f" [✓] MIS Cutoff:       03:10 PM IST")
    print(f" [✓] Auto Square-Off:  03:15 PM IST")
    print("=" * 66)
    print(" TradeSmart is running. Keep this window open.")
    print(" To stop TradeSmart, press Ctrl+C or close this window.")
    print("=" * 66 + "\n")

    try:
        while True:
            time.sleep(1)
            if server_process.poll() is not None:
                print(" Server process exited unexpectedly.")
                break
    except KeyboardInterrupt:
        print("\n Shutting down TradeSmart...")
    finally:
        server_process.terminate()
        try:
            server_process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            server_process.kill()
        print(" [✓] TradeSmart stopped cleanly. Goodbye!\n")

if __name__ == "__main__":
    main()
