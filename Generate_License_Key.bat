@echo off
title TradeSmart Pro - Admin License & Web Account Manager
cd /d "C:\Users\TRADERDESK12E\Desktop\TradeSmart"

set "NODE_PATH=%LOCALAPPDATA%\Microsoft\WinGet\Packages\OpenJS.NodeJS.LTS_Microsoft.Winget.Source_8wekyb3d8bbwe\node-v24.20.0-win-x64"
if exist "%NODE_PATH%" set "PATH=%NODE_PATH%;%PATH%"

set "PYTHON_EXE=python"
if exist "%LOCALAPPDATA%\Python\pythoncore-3.15-64\python.exe" (
    set "PYTHON_EXE=%LOCALAPPDATA%\Python\pythoncore-3.15-64\python.exe"
)

"%PYTHON_EXE%" admin_license_tool.py
pause
