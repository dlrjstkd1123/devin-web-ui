@echo off
rem Devin UI launcher. Uses the Node runtime inside Devin IDE, or node on PATH.
cd /d "%~dp0"
if not exist server.js (
  echo server.js not found. Unzip all files into one folder, then run start.cmd again.
  pause
  exit /b 1
)
set OPEN_BROWSER=1
set "IDE=%LOCALAPPDATA%\Programs\Devin\Devin.exe"
if not exist "%IDE%" set "IDE=%ProgramFiles%\Devin\Devin.exe"
if exist "%IDE%" (
  set ELECTRON_RUN_AS_NODE=1
  "%IDE%" server.js
) else (
  where node >nul 2>nul || echo Devin IDE and Node.js not found. Install Node.js 24 and run again.
  node server.js
)
echo.
echo Devin UI stopped. Send this window to the developer if it did not open.
pause
