@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo [城邦争霸] 未找到 node，请先安装 Node.js 22 或更高版本。
  pause
  exit /b 1
)

if not "%1"=="" set "CITYSTATE_PORT=%1"
if "%CITYSTATE_PORT%"=="" set "CITYSTATE_PORT=5178"
if "%CODEARENA_HOME%"=="" set "CODEARENA_HOME=%cd%"

echo [城邦争霸] 模型接入读取自 %CODEARENA_HOME%
echo [城邦争霸] 正在启动 http://127.0.0.1:%CITYSTATE_PORT%
if not defined ARENA_NO_BROWSER start "" "http://127.0.0.1:%CITYSTATE_PORT%"
node citystate\server\index.js

if errorlevel 1 (
  echo.
  echo [城邦争霸] 服务异常退出，错误码 %errorlevel%。
  pause
)
endlocal
