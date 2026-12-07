@echo off
setlocal
cd /d "%~dp0desktop"
call npm install --no-audit --no-fund
if errorlevel 1 (pause&exit /b 1)
call npm run build:win
if errorlevel 1 (pause&exit /b 1)
echo Fichier : desktop\dist\DuoSync-Windows-x64.exe
pause
