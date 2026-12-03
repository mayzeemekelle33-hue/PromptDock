@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "node_modules" (
  echo [PromptDock] 首次运行，正在安装依赖...
  set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
  call npm install
)

if not exist "dist\index.html" (
  echo [PromptDock] 正在构建前端与本地服务...
  call npm run build
) else if not exist "dist-server\server.cjs" (
  echo [PromptDock] 正在构建本地服务...
  call npm run build:server
)

echo [PromptDock] 正在启动桌面快捷工作台（全局快捷键 Alt+Space，最小化将常驻托盘）...
powershell -NoProfile -NonInteractive -WindowStyle Hidden -Command "Start-Process -FilePath '.\node_modules\.bin\electron.cmd' -ArgumentList '.' -WorkingDirectory '%~dp0' -WindowStyle Hidden"
exit /b 0
