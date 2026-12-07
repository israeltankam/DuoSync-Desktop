@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
if not exist "wrangler.jsonc" (echo Placez ce fichier dans le dossier DuoSync existant.&pause&exit /b 1)
where node >nul 2>&1
if errorlevel 1 (echo Node.js est introuvable.&pause&exit /b 1)
echo Cette operation change uniquement le code de CREATION de nouvelles salles.
echo Les liens existants restent valides. Ne lancez pas pendant une seance.
choice /c ON /n /m "Confirmer la reinitialisation du code Cloudflare ? [O/N] "
if errorlevel 2 exit /b 0
set "TMPPIN=%TEMP%\duosync-pin-%RANDOM%-%RANDOM%.txt"
node -e "require('fs').writeFileSync(process.argv[1],require('crypto').randomBytes(12).toString('hex')+'\r\n',{flag:'wx'})" "%TMPPIN%"
if errorlevel 1 (echo Echec de generation.&pause&exit /b 1)
call npx wrangler secret put CREATOR_PIN < "%TMPPIN%"
if errorlevel 1 (del /q "%TMPPIN%" & echo Echec Cloudflare : ancien fichier conserve. & pause & exit /b 1)
copy /y "%TMPPIN%" "CODE_CREATEUR.txt" >nul
if errorlevel 1 (echo Echec de copie locale. Le nouveau code est dans %TMPPIN%. Conservez-le en prive.&pause&exit /b 1)
del /q "%TMPPIN%"
echo Nouveau code enregistre dans CODE_CREATEUR.txt. Ne le publiez pas.
echo Utilisez l'option 7 de INSTALLER.bat pour le consulter.
pause
