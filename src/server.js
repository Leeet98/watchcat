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

app.listen(PORT, '127.0.0.1', () => {
  console.log(`🐱 WatchCat 服务已启动: http://127.0.0.1:${PORT}`);
  scheduler.start();
});
