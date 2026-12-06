#!/usr/bin/env bash
# 代码角斗场启动脚本：./start.sh [端口]
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "[CodeArena] 未找到 node，请先安装 Node.js 22 或更高版本。" >&2
  exit 1
fi

export ARENA_PORT="${1:-5177}"
echo "[CodeArena] 正在启动本地服务 http://127.0.0.1:${ARENA_PORT}"
exec node server/index.js
