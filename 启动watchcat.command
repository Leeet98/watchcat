#!/bin/bash
# WatchCat 启动脚本：双击运行（服务未运行时后台拉起，并打开浏览器页面）
cd "$(dirname "$0")" || exit 1
mkdir -p data
PORT=3000

if curl -s --max-time 2 "http://127.0.0.1:${PORT}/api/ping" | grep -q '"ok"'; then
  echo "🐱 WatchCat 服务已在运行"
else
  echo "🐱 正在启动 WatchCat 服务..."
  nohup node src/server.js >> data/server.log 2>&1 &
  echo "服务已后台启动，日志见 data/server.log"
fi

sleep 1
open "http://127.0.0.1:${PORT}"
