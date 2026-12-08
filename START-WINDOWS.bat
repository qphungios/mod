@echo off
title OGBHAGWAN - local
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Python not found. Install Python 3.9+ from python.org
  echo   and tick "Add python.exe to PATH" during setup.
  echo.
  pause
  exit /b 1
)
start "" http://127.0.0.1:8080
python app.py
pause
