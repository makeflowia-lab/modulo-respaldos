@echo off
cd /d "%~dp0"
title Respaldos - no cierres esta ventana
start "" /b cmd /c "%SystemRoot%\System32\ping.exe -n 3 127.0.0.1 >nul & start http://127.0.0.1:4335/"
node --no-warnings servidor.mjs
pause
