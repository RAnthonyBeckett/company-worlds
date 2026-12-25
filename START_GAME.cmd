@echo off
cd /d "%~dp0"
title Game host
where node >nul 2>nul
if errorlevel 1 (
  echo This game needs Node.js version 24 or newer. Get it from nodejs.org, install it, then start this file again.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Your Node.js is too old. This game needs version 24 or newer from nodejs.org.
  pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning src/main.ts
pause
