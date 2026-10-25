@echo off
title TradeSmart Pro - Render Cloud User & License Manager
cd /d "C:\Users\TRADERDESK12E\Desktop\TradeSmart"

set "PYTHON_EXE=python"
if exist "%LOCALAPPDATA%\Python\pythoncore-3.15-64\python.exe" (
    set "PYTHON_EXE=%LOCALAPPDATA%\Python\pythoncore-3.15-64\python.exe"
)

"%PYTHON_EXE%" admin_license_tool.py
pause
