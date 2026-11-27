// 抓取编排：识别商品 URL（M3：generic 适配器；M4 起按站点挂专属适配器）
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { newSession } = require('./browser');
const { detectRegion } = require('./region');
const { detectBlocked } = require('./blocked');
const generic = require('./adapters/generic');

const ROOT = path.join(__dirname, '..', '..');
const THUMB_DIR = path.join(ROOT, 'data', 'thumbnails');

// 站点适配器选择（M4 扩展：lululemon/houseofcb/ck）
function pickAdapter(url) {
  return { site: 'generic', fetchProduct: generic.fetchProduct };
}

// 在浏览器上下文内下载缩略图（保持会话），存 data/thumbnails/（已存在则跳过）
async function downloadThumbnail(context, imageUrl) {
  const name = `${crypto.createHash('md5').update(imageUrl).digest('hex')}.jpg`;
  const filePath = path.join(THUMB_DIR, name);
  try {
    if (fs.existsSync(filePath)) return name;
    const res = await context.request.get(imageUrl, { timeout: 15000 });
    if (!res.ok()) return null;
    const buf = await res.body();
    if (!buf || !buf.length || buf.length > 5 * 1024 * 1024) return null;
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    fs.writeFileSync(filePath, buf);
    return name;
  } catch {
    return null;
  }
}

// 加载页面并等待数据注入；返回被拦截状态
async function loadAndCheck(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000); // 等待客户端注入的 JSON-LD / 嵌入 JSON 出现
  return detectBlocked(page);
}

// ---------- 反爬节奏控制 ----------
// 实测：短时间连续抓取会触发 Akamai 拦截 → 识别结果缓存 30 分钟 + 两次抓取最小间隔 8 秒
const CACHE_TTL = 30 * 60 * 1000;
const cache = new Map(); // url → { result, at }
let lastFetchAt = 0;
const MIN_GAP = 8000;
let queue = Promise.resolve();

// 打开商品页（含被拦自动换新会话重试一次）；返回 session 或 { blocked, reason }
async function openProductPage(url, allowImages) {
  let session = await newSession({ allowImages });
  let blocked = await loadAndCheck(session.page, url);
  if (blocked.blocked) {
    await session.context.close().catch(() => {});
    await new Promise((r) => setTimeout(r, 3000));
    session = await newSession({ allowImages });
    blocked = await loadAndCheck(session.page, url);
    if (blocked.blocked) {
      await session.context.close().catch(() => {});
      return { blocked: true, reason: blocked.reason };
    }
  }
  return session;
}

async function doRecognize(url) {
  const session = await openProductPage(url, true);
  if (session.blocked) return { ok: false, blocked: true, reason: session.reason };
  try {
    const page = session.page;
    const finalUrl = page.url();
    const adapter = pickAdapter(url);
    let result;
    try {
      result = await adapter.fetchProduct({ page, url });
    } catch (e) {
      return { ok: false, error: `解析页面失败：${e.message}` };
    }

    const regionInfo = detectRegion(url, finalUrl, result.currency);
    const thumbnail = result.imageUrl ? await downloadThumbnail(page.context(), result.imageUrl) : null;

    return {
      ok: true,
      name: result.name,
      thumbnail,
      skus: result.skus || [],
      adapter: adapter.site,
      region: regionInfo.region,
      redirected: regionInfo.redirected,
      finalUrl,
      warnings: result.warnings || [],
    };
  } finally {
    await session.context.close().catch(() => {});
  }
}

// 监控检查用抓取（不放行图片，不下载缩略图；M5）
async function doScrape(url) {
  const session = await openProductPage(url, false);
  if (session.blocked) return { ok: false, blocked: true, reason: session.reason };
  try {
    const page = session.page;
    const finalUrl = page.url();
    const adapter = pickAdapter(url);
    const result = await adapter.fetchProduct({ page, url });
    const regionInfo = detectRegion(url, finalUrl, result.currency);
    return {
      ok: true,
      name: result.name,
      skus: result.skus || [],
      currency: regionInfo.region.currency,
      redirected: regionInfo.redirected,
      warnings: result.warnings || [],
    };
  } finally {
    await session.context.close().catch(() => {});
  }
}

// 识别商品 URL → { ok, ... }（带缓存与最小间隔控制）
async function recognize(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_TTL) {
    return { ...hit.result, cached: true };
  }
  const task = queue.then(async () => {
    const wait = MIN_GAP - (Date.now() - lastFetchAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const result = await doRecognize(url);
    lastFetchAt = Date.now();
    if (result.ok) cache.set(url, { result, at: Date.now() });
    return result;
  });
  queue = task.catch(() => {});
  return task;
}

// 监控检查抓取（不走识别缓存，保证数据新鲜；同样受最小间隔限制）
function scrapeProduct(url) {
  const task = queue.then(async () => {
    const wait = MIN_GAP - (Date.now() - lastFetchAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const result = await doScrape(url);
    lastFetchAt = Date.now();
    return result;
  });
  queue = task.catch(() => {});
  return task;
}

module.exports = { recognize, scrapeProduct };
