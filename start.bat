@echo off
title EduSphere Smart Display & Smart Bell Server
cd /d "%~dp0"

set PORT=3000
set HOST=0.0.0.0
set TZ=Asia/Bishkek

echo ============================================================
echo   Starting EduSphere Smart Display ^& Smart Bell...
echo   Admin Panel: http://localhost:3000/admin
echo   Displays:    /display/1, /display/2, /display/3
echo   Audio:       /audio/1, /audio/2
echo ============================================================
echo.

:loop
node dist-server/index.js
echo [WARN] Server exited with code %errorlevel%. Restarting in 5 seconds...
timeout /t 5 /nobreak >nul
goto loop
