// Chrome 扩展通道：用「用户真实浏览器」（带信任档案）抓取页面
// 扩展轮询领取任务 → 在最小化窗口的后台标签页加载 → 回传 JSON-LD/OG/缩略图
'use strict';

const express = require('express');

const router = express.Router();
const queue = [];
const pending = new Map(); // jobId → job
let lastSeen = 0;

// 扩展心跳
router.post('/ping', (req, res) => {
  lastSeen = Date.now();
  res.json({ ok: true });
});

// 扩展领取任务
router.get('/job', (req, res) => {
  const job = queue.shift();
  if (!job) return res.status(204).end();
  pending.set(job.jobId, job);
  res.json({ jobId: job.jobId, url: job.url, allowImages: job.allowImages });
});

// 扩展回传结果
router.post('/result', (req, res) => {
  const { jobId, data } = req.body || {};
  const job = pending.get(jobId);
  if (job) {
    pending.delete(jobId);
    clearTimeout(job.timer);
    job.resolve(data || {});
  }
  res.json({ ok: true });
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
      resolve(null);
    }, 75000);
    queue.push(job);
  });
}

module.exports = { router, extAvailable, extFetch };
