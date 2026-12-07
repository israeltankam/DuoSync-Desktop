@echo off
setlocal
cd /d "%~dp0desktop"
where node >nul 2>&1
if errorlevel 1 (echo Installez Node.js LTS.&pause&exit /b 1)
if not exist node_modules\electron call npm install --no-audit --no-fund
if errorlevel 1 (pause&exit /b 1)
call npm start
pause
