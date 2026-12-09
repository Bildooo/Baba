@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  Naplanovani kazdodenni zalohy BARA
echo  Zaloha se spusti kazdy den ve 20:00; pokud pocitac neni zapnuty,
echo  provede se pri nejblizsi mozne prilezitosti po zapnuti.
echo.
if not exist ".env" (
  echo  Pozor: soubor .env neexistuje. Zaloha bez nastaveni Turso nebude fungovat.
  echo  Vytvorte .env podle .env.example.
  echo.
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\schedule-backup.ps1"
if errorlevel 1 (
  echo.
  echo  Naplanovani selhalo. Zkuste soubor spustit pravym tlacitkem jako spravce.
) else (
  echo.
  echo  Hotovo. Ukol "BARA zaloha" je vytvoreny.
  echo  Zruseni: schtasks /Delete /TN "BARA zaloha" /F
)
pause
