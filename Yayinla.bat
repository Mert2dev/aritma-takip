@echo off
chcp 65001 >nul
rem Çift tıklayınca yeni sürümü derleyip güncelleme klasörüne koyar.
cd /d "%~dp0"
call npm run yayinla -- %*
echo.
pause
