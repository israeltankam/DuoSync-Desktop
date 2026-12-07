@echo off
setlocal
cd /d "%~dp0"
node scripts/configurer-telechargements.mjs
if errorlevel 1 (echo Configuration non modifiee.&pause&exit /b 1)
echo Republiez le site avec INSTALLER.bat option 2.
pause
