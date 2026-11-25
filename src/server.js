// WatchCat 服务入口（M1：静态托管 + ping；后续里程碑在此挂载 API）
'use strict';

const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.WATCHCAT_PORT || 3000);
const ROOT = path.join(__dirname, '..');

app.use(express.json());
app.use(express.static(path.join(ROOT, 'web')));

app.get('/api/ping', (req, res) => {
  res.json({ ok: true, name: 'WatchCat', time: Date.now() });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`🐱 WatchCat 服务已启动: http://127.0.0.1:${PORT}`);
});
