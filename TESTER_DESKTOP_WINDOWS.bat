@echo off
setlocal
cd /d "%~dp0desktop"
call npm install --no-audit --no-fund
if errorlevel 1 (pause&exit /b 1)
call node_modules\.bin\electron.cmd ..\tests\browser-desktop-200.cjs
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" echo Le test reel Electron a echoue.
pause
exit /b %RESULT%
