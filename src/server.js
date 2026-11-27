// WatchCat 服务入口（静态托管 + REST API，见 docs/02-技术方案.md）
'use strict';

const express = require('express');
const path = require('path');
const api = require('./api');
const scheduler = require('./scheduler');

const app = express();
const PORT = Number(process.env.WATCHCAT_PORT || 3000);
const ROOT = path.join(__dirname, '..');

app.use(express.json());
app.use('/api', api);
app.use('/thumbnails', express.static(path.join(ROOT, 'data', 'thumbnails')));
app.use(express.static(path.join(ROOT, 'web')));

const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`🐱 WatchCat 服务已启动: http://127.0.0.1:${PORT}`);
  scheduler.start();
});

// 端口被占用（例如开机自启的实例与手动启动的实例同时运行）→ 安静退出，避免互相干扰
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log('端口已被占用（可能已有 WatchCat 实例在运行），本实例退出');
    process.exit(0);
  }
  throw e;
});
