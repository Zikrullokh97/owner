@echo off
title EduSphere Smart Display & Smart Bell - Installer
echo ============================================================
echo   EduSphere Smart Display ^& Smart Bell - Windows Installer
echo   Gafur Gulyam General Secondary School (Kyrgyzstan)
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed!
    echo Please install Node.js LTS (v22.13+ or v24+) from https://nodejs.org/
    pause
    exit /b 1
)

echo [1/4] Checking Node.js version...
node -v

echo [2/4] Installing dependencies...
call npm install
if %errorlevel% neq 0 (
    echo [ERROR] npm install failed!
    pause
    exit /b 1
)

echo [3/4] Building frontend and backend...
call npm run build
if %errorlevel% neq 0 (
    echo [ERROR] Build failed!
    pause
    exit /b 1
)

echo [4/4] Configuring Windows Firewall for TCP Port 3000 (requires Admin)...
netsh advfirewall firewall show rule name="EduSphere Port 3000" >nul 2>nul
if %errorlevel% neq 0 (
    netsh advfirewall firewall add rule name="EduSphere Port 3000" dir=in action=allow protocol=TCP localport=3000 >nul 2>nul
    if %errorlevel% equ 0 (
        echo Firewall rule added for port 3000.
    ) else (
        echo [WARN] Run install.bat as Administrator to auto-add the firewall rule, or open port 3000 manually.
    )
) else (
    echo Firewall rule already exists.
)

echo.
echo ============================================================
echo   Installation complete! Run start.bat to launch the server.
echo ============================================================
pause
