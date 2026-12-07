@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (echo Installez Node.js LTS.&pause&exit /b 1)
call npm run check
if errorlevel 1 (echo Echec des tests.&pause&exit /b 1)
echo Tests locaux termines. Les tests ne certifient pas Crunchyroll ni les applications empaquetees.
pause
