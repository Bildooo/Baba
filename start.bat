@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  BARA - sklad a vydej materialu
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
echo  Spoustim server na http://localhost:3000 ...
echo.
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:3000'"
node server.js
echo.
echo Server byl ukoncen.
pause
