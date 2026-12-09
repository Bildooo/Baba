@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  BARA - zaloha databaze z Turso
echo.
if not exist node_modules (
  echo  Instaluji zavislosti...
  call npm install
  if errorlevel 1 (
    echo  Instalace selhala. Zkontrolujte Node.js a pripojeni k internetu.
    pause
    exit /b 1
  )
)
node scripts\backup-from-turso.js
if errorlevel 1 (
  echo.
  echo  Zaloha selhala. Zkontrolujte .env - TURSO_DATABASE_URL, TURSO_AUTH_TOKEN
  echo  a pripojeni k internetu.
) else (
  echo.
  echo  Hotovo. Pokud je slozka zaloh v Google Disku, Drive ji sam nahraje.
)
echo.
if "%~1"=="--quiet" exit /b 0
pause
