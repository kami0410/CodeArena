@echo off
rem 重启灰烬群岛 · AI角斗场（5177，含 /city/ 群岛争霸）。参数原样传给 restart.ps1：all / city，可加 -NoResume
chcp 65001 >nul
cd /d "%~dp0"
where pwsh >nul 2>nul
if errorlevel 1 (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0restart.ps1" %*
) else (
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0restart.ps1" %*
)
echo.
echo 完成。这个窗口 5 秒后自动关闭。
timeout /t 5 >nul
