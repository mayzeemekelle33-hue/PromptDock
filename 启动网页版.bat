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

echo [PromptDock] 正在启动本地 Web 服务 http://127.0.0.1:3721 ...
set NODE_USE_ENV_PROXY=1
set NO_PROXY=127.0.0.1,localhost
node dist-server/server.cjs --open
