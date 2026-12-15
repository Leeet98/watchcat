// WatchCat 服务入口（静态托管 + REST API，见 docs/02-技术方案.md）
'use strict';

const fs = require('fs');
const express = require('express');
const path = require('path');
const api = require('./api');
const scheduler = require('./scheduler');
const extBridge = require('./ext-bridge');
const { renderMarkdown } = require('./guide');

const app = express();
const PORT = Number(process.env.WATCHCAT_PORT || 3000);
const ROOT = path.join(__dirname, '..');

// 请求体上限调大：部分商品页（如多规格 lululemon）JSON-LD 可达数百 KB
app.use(express.json({ limit: '5mb' }));
app.use('/api', api);
app.use('/api/ext', extBridge.router);
app.use('/thumbnails', express.static(path.join(ROOT, 'data', 'thumbnails')));

// 用户指南（网页版，方便非技术用户阅读）
app.get('/guide', (req, res) => {
  try {
    const md = fs.readFileSync(path.join(ROOT, 'docs', '用户指南.md'), 'utf8');
    res.send(`<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
<title>WatchCat 用户指南</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg"><style>
body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#F5F7FA;color:#4A5568;max-width:760px;margin:0 auto;padding:24px;}
h1{font-size:26px} h2{font-size:20px;margin-top:28px;border-bottom:2px solid #BBDEFB;padding-bottom:6px} h3{font-size:16px;margin-top:20px}
p,li{line-height:1.7} table{border-collapse:collapse;width:100%;margin:10px 0} th,td{border:1px solid #BBDEFB;padding:8px 10px;text-align:left;font-size:14px} th{background:#E3F2FD}
blockquote{border-left:3px solid #64B5F6;margin:10px 0;padding:6px 14px;background:#fff;color:#718096}
code{background:#E3F2FD;padding:1px 5px;border-radius:4px;font-size:13px} pre{background:#fff;border:1px solid #BBDEFB;border-radius:8px;padding:12px;overflow-x:auto}
a{color:#64B5F6}
</style></head><body>${renderMarkdown(md)}</body></html>`);
  } catch (e) {
    res.status(500).send('指南加载失败：' + e.message);
  }
});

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
