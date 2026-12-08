@echo off
title NL2SQL Backend Server
echo Starting the NL2SQL Backend Server...
echo This window will stay open to keep the backend running.
cd /d "%~dp0"
node backend/server.js
echo.
echo Server stopped.
pause
