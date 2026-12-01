@echo off
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  start "GIF Server" /min py -3 server.py
) else (
  where python >nul 2>nul
  if not errorlevel 1 (
    start "GIF Server" /min python server.py
  ) else (
    where node >nul 2>nul
    if not errorlevel 1 (
      start "GIF Server" /min node server.js
    ) else (
      echo Python 또는 Node.js 설치가 필요합니다.
      pause
      exit /b 1
    )
  )
)
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:8765"
