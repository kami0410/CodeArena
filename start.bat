@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [灰烬群岛] 未找到 node，请先安装 Node.js 22 或更高版本。
  pause
  exit /b 1
)

set "ARENA_PORT=%1"
if "%ARENA_PORT%"=="" set "ARENA_PORT=5177"

echo [灰烬群岛] 正在启动本地服务 http://127.0.0.1:%ARENA_PORT%  （群岛争霸在 /city/）
if not defined ARENA_NO_BROWSER start "" "http://127.0.0.1:%ARENA_PORT%"
node server\index.js

if errorlevel 1 (
  echo.
  echo [灰烬群岛] 服务异常退出，错误码 %errorlevel%。
  pause
)
endlocal
