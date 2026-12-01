@echo off
rem ===========================================================================
rem Responsibility: Windows wrapper that delegates to start_tunnel_comfyui.ps1 (pwsh if present, else powershell).
rem ===========================================================================
setlocal
cd /d "%~dp0"

where pwsh.exe >nul 2>nul
if %errorlevel%==0 (
    pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_tunnel_comfyui.ps1" %*
) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_tunnel_comfyui.ps1" %*
)

echo.
echo Tunnel window closed. Press Ctrl+C in the tunnel window to stop it.
timeout /t 5 /nobreak >nul
endlocal
