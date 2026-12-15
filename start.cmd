@echo off
cd /d "%~dp0"
set "PATH=%CD%\.venv\Scripts;%PATH%"
if not exist dist\index.html (
  npm.exe run build || exit /b 1
)
.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8765
