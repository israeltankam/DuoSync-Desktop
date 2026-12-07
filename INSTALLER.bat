@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
title DuoSync - Assistant Windows
:MENU
cls
echo.
echo    ================================================
echo       DuoSync  -  Installation ^& gestion Windows
 echo    ================================================
echo.
echo    1. Premiere installation ^& deploiement Cloudflare
 echo    2. Mettre a jour le site deja deploye
 echo    3. Tester DuoSync sur cet ordinateur
 echo    4. Configurer la connexion vocale TURN (recommande)
 echo    5. Ouvrir le guide d'installation
 echo    6. Ouvrir le guide utilisateur
 echo    7. Afficher le code createur
 echo    8. Quitter
 echo    9. Configurer les liens de telechargement Desktop
 echo    10. Ouvrir le guide Desktop
 echo.
set /p CHOIX=    Votre choix [1-10] : 
if "%CHOIX%"=="1" goto FIRST
if "%CHOIX%"=="2" goto DEPLOY
if "%CHOIX%"=="3" goto DEV
if "%CHOIX%"=="4" goto TURN
if "%CHOIX%"=="5" (start "" "%~dp0docs\INSTALLATION_WINDOWS.html" & goto MENU)
if "%CHOIX%"=="6" (start "" "%~dp0docs\GUIDE_UTILISATEUR.html" & goto MENU)
if "%CHOIX%"=="7" goto SHOW_PIN
if "%CHOIX%"=="8" exit /b 0
if "%CHOIX%"=="9" (call CONFIGURER_TELECHARGEMENTS.bat & goto MENU)
if "%CHOIX%"=="10" (start "" "%~dp0public\desktop.html" & goto MENU)
goto MENU

:PREREQ
where node >nul 2>&1
if errorlevel 1 (
  echo [IMPORTANT] Node.js n'est pas installe.
  echo Installation via winget si disponible...
  where winget >nul 2>&1
  if errorlevel 1 (
    echo Installez Node.js LTS depuis https://nodejs.org puis relancez INSTALLER.bat
    pause
    exit /b 1
  )
  winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  echo Fermez ce terminal et relancez INSTALLER.bat pour actualiser le PATH.
  pause
  exit /b 1
)
where npm >nul 2>&1
if errorlevel 1 (
  echo npm est introuvable. Reinstallez Node.js LTS.
  pause
  exit /b 1
)
exit /b 0

:CODE_PIN
if not exist "CODE_CREATEUR.txt" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$b=New-Object byte[] 12; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ([BitConverter]::ToString($b)).Replace('-','').ToLower()" > "CODE_CREATEUR.txt"
)
set /p CREATOR_PIN=<"CODE_CREATEUR.txt"
if "%CREATOR_PIN%"=="" (
  echo Erreur de generation du code createur.
  pause
  exit /b 1
)
>".dev.vars" echo CREATOR_PIN=%CREATOR_PIN%
exit /b 0

:FIRST
cls
echo == Premiere installation DuoSync ==
call :PREREQ
if errorlevel 1 goto MENU
call :CODE_PIN
if errorlevel 1 goto MENU
echo.
echo Installation de Wrangler et des dependances necessaires...
call npm install
if errorlevel 1 goto FAIL
echo.
echo Connexion a Cloudflare dans votre navigateur...
call npx wrangler login
if errorlevel 1 goto FAIL
echo.
echo Publication du site et du serveur...
call npx wrangler deploy
if errorlevel 1 goto FAIL
echo.
echo Installation du secret code createur dans Cloudflare...
type "CODE_CREATEUR.txt" | call npx wrangler secret put CREATOR_PIN
if errorlevel 1 goto FAIL
echo.
echo =====================================================
echo    DuoSync deploye ! L'URL .workers.dev est affichee
 echo    dans la sortie de Wrangler ci-dessus.
 echo.
echo    Le code CREATEUR est conserve dans CODE_CREATEUR.txt
 echo    Ne partagez pas ce fichier et ne le publiez pas.
 echo.
echo    Pour DuoSync Desktop :
 echo       publier les applications avec GitHub Actions
 echo       puis configurer les liens avec l option 9
 echo =====================================================
echo.
pause
goto MENU

:DEPLOY
cls
echo == Mise a jour DuoSync ==
call :PREREQ
if errorlevel 1 goto MENU
if not exist node_modules call npm install
call npx wrangler deploy
if errorlevel 1 goto FAIL
echo Mise a jour terminee. Rechargez le site (Ctrl+F5). Les applications Desktop se telechargent depuis le site.
pause
goto MENU

:DEV
cls
echo == Test local DuoSync ==
call :PREREQ
if errorlevel 1 goto MENU
call :CODE_PIN
if errorlevel 1 goto MENU
if not exist node_modules call npm install
echo Ouvrez http://localhost:8787 apres le demarrage.
echo Les tests vocaux sur LAN peuvent necessiter HTTPS. Ctrl+C pour arreter.
call npx wrangler dev
pause
goto MENU


:TURN
cls
echo == Activation et diagnostic de la voix TURN ==
echo.
echo   Cette version ne cherche plus de bouton Create dans Realtime.
echo   La cle est creee directement par l API Cloudflare.
 echo   Compatible avec les reponses Cloudflare result.key ET result.secret.
echo   Si besoin, un jeton temporaire Realtime Edit sera demande.
echo.
call :PREREQ
if errorlevel 1 goto MENU
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\CONFIGURER_TURN.ps1"
if errorlevel 1 (
  echo.
  echo La configuration a echoue. Le mode vocal direct STUN reste utilisable.
)
pause
goto MENU

:SHOW_PIN
if exist "CODE_CREATEUR.txt" (echo.&echo Votre code createur :&type "CODE_CREATEUR.txt") else (echo Code absent. Lancez REINITIALISER_CODE_CREATEUR.bat.)
pause
goto MENU

:FAIL
echo.
echo Une operation a echoue. Regardez les messages ci-dessus.
echo Voir docs\INSTALLATION_WINDOWS.html pour les solutions.
pause
goto MENU
