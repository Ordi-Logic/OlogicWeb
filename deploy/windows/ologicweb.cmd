@echo off
rem Raccourcis du menu Démarrer : ologicweb.cmd journaux | jeton | mot-de-passe | sauvegarde
chcp 65001 >nul
rem Les données sont réservées aux administrateurs : demande l'élévation au besoin.
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath '%~f0' -ArgumentList '%~1'"
  exit /b
)
set "APP=%~dp0.."
set "DATA=%ProgramData%\OlogicWeb"
if "%~1"=="journaux" goto journaux
if "%~1"=="jeton" goto jeton
if "%~1"=="mot-de-passe" goto motdepasse
if "%~1"=="sauvegarde" goto sauvegarde
echo Utilisation : ologicweb.cmd journaux ^| jeton ^| mot-de-passe ^| sauvegarde
goto fin

:journaux
explorer "%DATA%\logs"
exit /b

:jeton
echo Le jeton change à chaque démarrage tant que l'installation n'est pas faite.
powershell -NoProfile -Command "[Console]::OutputEncoding = [Text.Encoding]::UTF8; (Select-String -Encoding UTF8 -LiteralPath (Join-Path $env:DATA 'logs\OlogicWeb.out.log') -Pattern 'Jeton d' | Select-Object -Last 1).Line"
goto fin

:motdepasse
set /p "COURRIEL=Courriel du compte : "
net stop OlogicWeb
"%APP%\node.exe" --env-file="%DATA%\.env" "%APP%\apps\server\dist\reset-password.js" --email "%COURRIEL%"
net start OlogicWeb
goto fin

:sauvegarde
net stop OlogicWeb
"%APP%\node.exe" --env-file="%DATA%\.env" "%APP%\apps\server\dist\backup-cli.js" backup
net start OlogicWeb

:fin
pause
