@echo off
rem Mini bench launcher: serves app\ on http://127.0.0.1:8770/ and opens it as a normal tab.
rem (Port 8765 belongs to another local tool; never use it.)
setlocal
cd /d "%~dp0"
set "PY=%USERPROFILE%\miniconda3\python.exe"
if not exist "%PY%" set "PY=python"

curl.exe -s -f -o nul --max-time 2 http://127.0.0.1:8770/index.html
if errorlevel 1 (
  start "mini bench server - port 8770 (close to stop)" /min "%PY%" -m http.server 8770 --bind 127.0.0.1 -d app
  timeout /t 2 /nobreak >nul
)
start "" "http://127.0.0.1:8770/"
endlocal
