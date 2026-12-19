// 调度器：定时检查循环（默认 5 分钟 + 抖动 ±20% + 顺序执行 + 错误退避 + 唤醒即查）
// 设计见 docs/02-技术方案.md
'use strict';

const db = require('./db/db');
const config = require('./config');
const scraper = require('./scraper');
const notifier = require('./notifier');
const { applyCheckResult } = require('./state-machine');
const { CHECK_STATUS } = require('./shared/constants');

let nextCheckAt = null;
let running = false;
let stopped = false;
const consecutiveFails = new Map(); // productId → 连续失败次数

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function intervalMs() {
  return (config.getSettings().check_interval_minutes || 5) * 60 * 1000;
}

function getNextCheckAt() {
  return nextCheckAt;
}

function isRunning() {
  return running;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 错误/被拦截：指数退避
// 普通错误：间隔的 1/2/4 倍（上限 4×间隔）
// 被拦截（反爬）：2 小时起步、翻倍至 24 小时——Akamai 封禁按小时~天计，期间猛撞只会续期
function recordFailure(p, status, msg) {
  const n = (consecutiveFails.get(p.id) || 0) + 1;
  consecutiveFails.set(p.id, n);
  let backoff;
  if (status === CHECK_STATUS.BLOCKED) {
    backoff = Math.min(2 * 60 * 60 * 1000 * 2 ** (n - 1), 24 * 60 * 60 * 1000);
  } else {
    backoff = intervalMs() * Math.min(2 ** (n - 1), 4);
  }
  db.prepare(
    'UPDATE products SET last_check_status = ?, last_error = ?, backoff_until = ?, last_checked_at = ?, updated_at = ? WHERE id = ?'
  ).run(status, msg, Date.now() + backoff, Date.now(), Date.now(), p.id);
}

async function checkProduct(p) {
  const now = Date.now();
  if (p.backoff_until && p.backoff_until > now) return; // 退避中，跳过本轮
  let result;
  try {
    result = await scraper.scrapeProduct(p.url);
  } catch (e) {
    recordFailure(p, CHECK_STATUS.ERROR, e.message);
    return;
  }
  if (!result.ok || !Array.isArray(result.skus) || result.skus.length === 0) {
    // 空规格同样按失败处理：防止把「解析失败」误判成「全部缺货」
    recordFailure(
      p,
      result.blocked ? CHECK_STATUS.BLOCKED : CHECK_STATUS.ERROR,
      result.reason || result.error || '页面解析失败（未获取到规格）'
    );
    return;
  }

  consecutiveFails.delete(p.id);
  // 状态机：更新 SKU、价格历史，返回合并后的事件
  let events;
  try {
    events = applyCheckResult(p, result);
  } catch (e) {
    recordFailure(p, CHECK_STATUS.ERROR, e.message);
    return;
  }
  db.prepare(
    'UPDATE products SET last_check_status = ?, last_checked_at = ?, last_error = NULL, backoff_until = NULL, updated_at = ? WHERE id = ?'
  ).run(events.length ? CHECK_STATUS.CHANGED : CHECK_STATUS.OK, Date.now(), Date.now(), p.id);

  // 触发通知（每个合并事件一条：系统通知 + meow + Bark + 写历史）
  for (const ev of events) {
    db.prepare(
      'INSERT INTO notifications(product_id, type, old_value, new_value, body, details, fired_at) VALUES(?,?,?,?,?,?,?)'
    ).run(
      p.id, ev.type, ev.oldValue, ev.newValue, ev.body || null,
      Array.isArray(ev.items) ? JSON.stringify(ev.items) : null,
      Date.now()
    );
    notifier.fire({ title: `WatchCat · ${ev.title}`, body: ev.body }).catch(() => {});
  }
}

// 一轮检查：全部启用的 URL 商品，打乱顺序、顺序执行、商品间随机停 1–3 秒
let rerunRequested = false;
async function checkAll() {
  if (running) {
    rerunRequested = true; // 忙时排队：本轮结束后自动再跑一轮
    return { ok: true, running: true, queued: true };
  }
  running = true;
  try {
    const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
    // 打乱后按站点分组：同站检查集中在相邻位置，并拉开间隔（防同站连发被风控识别）
    const products = shuffle(
      db.prepare('SELECT * FROM products WHERE enabled = 1 AND manual = 0 AND url IS NOT NULL').all()
    ).sort((a, b) => hostOf(a.url).localeCompare(hostOf(b.url)));
    let prevHost = null;
    for (const p of products) {
      if (stopped) break;
      const host = hostOf(p.url);
      if (host && host === prevHost) {
        await sleep(45000 + Math.random() * 45000); // 同站点连发：间隔 45–90 秒
      }
      await checkProduct(p);
      prevHost = host;
      await sleep(1000 + Math.random() * 2000);
    }
    nextCheckAt = Date.now() + intervalMs();
  } finally {
    running = false;
    if (rerunRequested) {
      rerunRequested = false;
      setTimeout(() => checkAll().catch((e) => console.error(e.message)), 1500);
    }
  }
  return { ok: true, running: false };
}

// 单独检查一个商品（新添加商品立即首查用）
async function checkProductById(id) {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!p || !p.url || p.manual) return;
  await checkProduct(p);
  if (!running) nextCheckAt = Date.now() + intervalMs();
}

// 分片睡眠：检测 Mac 休眠唤醒（时间跳变）→ 立即补查
async function sleepWithWakeDetection(deadline) {
  while (!stopped && Date.now() < deadline) {
    const before = Date.now();
    await sleep(Math.min(30000, deadline - Date.now()));
    if (Date.now() - before > 90000) {
      // 系统休眠了一段时间，唤醒 → 立即检查
      await checkAll();
      return true;
    }
  }
  return false;
}

async function loop() {
  while (!stopped) {
    await checkAll();
    // 轮间隔 + ±20% 抖动
    const jitter = intervalMs() * (0.8 + Math.random() * 0.4);
    const woke = await sleepWithWakeDetection(Date.now() + jitter);
    if (woke) nextCheckAt = Date.now() + intervalMs();
  }
}

function start() {
  // 启动 ~10 秒后首查
  setTimeout(() => {
    checkAll().catch((e) => console.error('首查失败:', e.message));
  }, 10000);
  loop().catch((e) => console.error('调度循环异常:', e.message));
}

function stop() {
  stopped = true;
}

module.exports = { start, stop, checkAll, checkProductById, getNextCheckAt, isRunning };
