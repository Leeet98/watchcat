// Chrome 扩展通道：用「用户真实浏览器」（带信任档案）抓取页面
// 扩展轮询领取任务 → 在最小化窗口的后台标签页加载 → 回传 JSON-LD/OG/缩略图
'use strict';

const express = require('express');

const router = express.Router();
const queue = [];
const pending = new Map(); // jobId → job
let lastSeen = 0;
console.log('[ext] 模块加载, 队列实例标识:', queue.length === 0 ? 'fresh' : 'reused');

// 临时诊断日志（排查扩展连接问题用）
router.use((req, res, next) => {
  console.log('[ext]', req.method, req.path, '| from', req.ip);
  next();
});

// 扩展心跳
router.post('/ping', (req, res) => {
  lastSeen = Date.now();
  res.json({ ok: true });
});

// 扩展进度日志（诊断）
router.post('/log', (req, res) => {
  console.log('[ext-log]', (req.body && req.body.msg) || '(空)');
  res.json({ ok: true });
});

// 扩展长轮询：25 秒内无任务返回 204（保持扩展后台活跃，任务到达即时响应）
router.get('/wait', (req, res) => {
  lastSeen = Date.now();
  const job = queue.shift();
  if (job) {
    pending.set(job.jobId, job);
    console.log('[ext] 任务领取:', job.jobId);
    return res.json({ jobId: job.jobId, url: job.url, allowImages: job.allowImages });
  }
  let done = false;
  const timer = setTimeout(() => {
    if (!done) { done = true; res.status(204).end(); }
  }, 25000);
  const check = setInterval(() => {
    if (done) return clearInterval(check);
    const j = queue.shift();
    if (j) {
      done = true;
      clearTimeout(timer);
      clearInterval(check);
      pending.set(j.jobId, j);
      res.json({ jobId: j.jobId, url: j.url, allowImages: j.allowImages });
    }
  }, 500);
  // 注意：必须用 res.on('close')（响应/连接真正关闭时触发）；
  // req.on('close') 在请求体接收完毕即触发（GET 请求瞬间触发），会把挂起逻辑立即杀死
  res.on('close', () => {
    if (!done) { done = true; clearTimeout(timer); clearInterval(check); }
  });
});

// 扩展领取任务（保留：短轮询备用）
router.get('/job', (req, res) => {
  lastSeen = Date.now();
  const job = queue.shift();
  if (!job) return res.status(204).end();
  pending.set(job.jobId, job);
  res.json({ jobId: job.jobId, url: job.url, allowImages: job.allowImages });
});

// 扩展回传结果
router.post('/result', (req, res) => {
  const { jobId, data } = req.body || {};
  if (data) {
    console.log('[ext] result og keys:', Object.keys(data.og || {}).join(',').slice(0, 120) || '(无)',
      '| imageData:', data.imageData ? `${data.imageData.length} 字符` : 'null',
      '| ld 数:', (data.ld || []).length, '| error:', data.error || '-');
  }
  const job = pending.get(jobId);
  if (job) {
    pending.delete(jobId);
    clearTimeout(job.timer);
    job.resolve(data || {});
  }
  res.json({ ok: true });
});

// 临时探测：直接返回扩展抓取的原始数据（诊断用）
router.post('/debug-raw', async (req, res) => {
  const url = (req.body && req.body.url) || '';
  if (!url) return res.status(400).json({ error: 'no url' });
  const raw = await extFetch(url, { allowImages: false });
  res.json(raw || { error: 'ext 超时/不可用' });
});

// 扩展最近 60 秒内有心跳 = 可用
function extAvailable() {
  return Date.now() - lastSeen < 60000;
}

// 请求扩展抓取页面；返回 raw { finalUrl, ld, og, title, imageData, error } 或 null（超时/不可用）
function extFetch(url, opts = {}) {
  return new Promise((resolve) => {
    const jobId = `j${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const job = { jobId, url, allowImages: Boolean(opts.allowImages), resolve };
    job.timer = setTimeout(() => {
      pending.delete(jobId);
      const i = queue.indexOf(job);
      if (i >= 0) queue.splice(i, 1);
      console.log('[ext] 任务超时:', jobId);
      resolve(null);
    }, 120000);
    queue.push(job);
    console.log('[ext] 任务入队:', jobId, '| 队列长度:', queue.length);
  });
}

module.exports = { router, extAvailable, extFetch };
