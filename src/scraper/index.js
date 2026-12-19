// 抓取编排（通道优先级：用户真实浏览器扩展 → 隐形 Chrome 兜底）
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { newSession } = require('./browser');
const { detectRegion } = require('./region');
const { detectBlocked, blockedFromRaw } = require('./blocked');
const extBridge = require('../ext-bridge');
const generic = require('./adapters/generic');
const patagonia = require('./adapters/patagonia');

const ROOT = path.join(__dirname, '..', '..');
const THUMB_DIR = path.join(ROOT, 'data', 'thumbnails');

// 站点适配器选择（后续迭代扩展）
function pickAdapter(url) {
  return { site: 'generic', fetchProduct: generic.fetchProduct };
}

// ---------- 缩略图 ----------
function saveImageBuffer(buf) {
  try {
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    const name = `${crypto.createHash('md5').update(buf).digest('hex')}.jpg`;
    fs.writeFileSync(path.join(THUMB_DIR, name), buf);
    return name;
  } catch {
    return null;
  }
}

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

// 服务端直连下载图片（带 UA+Referer；实测 lululemon 图片 CDN 可行）
async function downloadImageFromUrl(imageUrl, referer) {
  const name = `${crypto.createHash('md5').update(imageUrl).digest('hex')}.jpg`;
  const filePath = path.join(THUMB_DIR, name);
  try {
    if (fs.existsSync(filePath)) return name;
    const res = await fetch(imageUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
        Referer: referer || '',
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 5 * 1024 * 1024) return null;
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    fs.writeFileSync(filePath, buf);
    return name;
  } catch {
    return null;
  }
}

// ---------- 反爬节奏控制 ----------
const CACHE_TTL = 30 * 60 * 1000;
const cache = new Map(); // url → { result, at }
let lastFetchAt = 0;
const MIN_GAP = 8000;
let queue = Promise.resolve();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 页面加载（扩展通道优先） ----------
async function loadAndCheck(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000);
  return detectBlocked(page);
}

// 打开商品页；返回 session：
//   { ext: true, raw }（扩展通道） | { context, page }（隐形 Chrome 通道） | { blocked, reason }
async function openProductPage(url, allowImages) {
  // 1) 优先：用户真实浏览器扩展（信任档案，Akamai 放行；不弹窗）
  let extOk = extBridge.extAvailable();
  if (!extOk) {
    // 扩展最近在线过（如刚重连/服务刚重启）→ 等它回来，最长 15 秒
    for (let i = 0; i < 15 && !extOk; i++) {
      await sleep(1000);
      extOk = extBridge.extAvailable();
    }
  }
  console.log('[scraper] 扩展可用:', extOk);
  if (extOk) {
    const isEmpty = (raw) =>
      !raw || raw.error || (Array.isArray(raw.ld) && raw.ld.length === 0);
    let raw = await extBridge.extFetch(url, { allowImages });
    // 先查被拦截：Access Denied 页（ld 为空）直接判定 blocked——不再重试/回退（避免撞风控）
    if (raw && !raw.error) {
      const b1 = blockedFromRaw({ title: raw.title, finalUrl: raw.finalUrl });
      if (b1.blocked) return { blocked: true, reason: b1.reason };
    }
    if (isEmpty(raw)) {
      // 任务超时/失败/页面数据未就绪（如数据注入慢）→ 重试一次
      raw = await extBridge.extFetch(url, { allowImages });
    }
    if (raw && !raw.error) {
      const b2 = blockedFromRaw({ title: raw.title, finalUrl: raw.finalUrl });
      if (b2.blocked) return { blocked: true, reason: b2.reason };
      if (!(Array.isArray(raw.ld) && raw.ld.length === 0)) return { ext: true, raw };
    }
    // 扩展两次都失败/返回空 → 回退隐形 Chrome
  }
  // 2) 兜底：隐形 Chrome（无窗口真实浏览器进程）
  let session = await newSession({ allowImages });
  let blocked = await loadAndCheck(session.page, url);
  if (blocked.blocked) {
    await session.context.close().catch(() => {});
    await sleep(3000);
    session = await newSession({ allowImages });
    blocked = await loadAndCheck(session.page, url);
    if (blocked.blocked) {
      await session.context.close().catch(() => {});
      return { blocked: true, reason: blocked.reason };
    }
  }
  return session;
}

// 扩展通道解析（站点专属适配器优先，再落到 generic）
function parseExtRaw(url, raw) {
  // Patagonia：尺码×颜色矩阵来自变体属性接口 HTML
  if (raw.attributesHtml) {
    const pata = patagonia.parse({ ld: raw.ld, og: raw.og, title: raw.title }, raw.attributesHtml);
    if (pata && pata.skus.length > 0) {
      const regionInfo = detectRegion(url, raw.finalUrl, pata.currency);
      return {
        ...pata,
        warnings: [],
        region: regionInfo.region,
        redirected: regionInfo.redirected,
        finalUrl: raw.finalUrl,
        adapter: 'patagonia',
      };
    }
  }
  const parsed = parseRaw(raw.ld, raw.og, raw.title, raw.h1);
  const regionInfo = detectRegion(url, raw.finalUrl, parsed.currency);
  return { ...parsed, region: regionInfo.region, redirected: regionInfo.redirected, finalUrl: raw.finalUrl };
}

function parseRaw(ld, og, title, h1) {
  const p = generic.parseJsonLd(ld) || {};
  const o = generic.parseOgMeta(og);
  return {
    name: p.name || o.name || h1 || title || null,
    imageUrl: p.imageUrl || o.imageUrl || null,
    skus: p.skus || [],
    currency: p.currency || null,
    warnings: (p.skus || []).length ? [] : ['未能识别规格（该站点可能需专属适配器）'],
  };
}

// ---------- 识别（用户点「识别」按钮） ----------
async function doRecognize(url) {
  const session = await openProductPage(url, true);
  if (session.blocked) return { ok: false, blocked: true, reason: session.reason };
  try {
    if (session.ext) {
      const r = parseExtRaw(url, session.raw);
      const referer = (() => { try { return new URL(r.finalUrl).origin + '/'; } catch { return ''; } })();
      const thumbnail = r.imageUrl ? await downloadImageFromUrl(r.imageUrl, referer) : null;
      return {
        ok: true, name: r.name, thumbnail, skus: r.skus, adapter: 'generic',
        region: r.region, redirected: r.redirected, finalUrl: r.finalUrl, warnings: r.warnings,
        channel: 'extension',
      };
    }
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
      ok: true, name: result.name, thumbnail, skus: result.skus || [], adapter: adapter.site,
      region: regionInfo.region, redirected: regionInfo.redirected, finalUrl,
      warnings: result.warnings || [], channel: 'chrome',
    };
  } finally {
    if (!session.ext) await session.context.close().catch(() => {});
  }
}

// ---------- 监控检查抓取（不放行图片） ----------
async function doScrape(url) {
  const session = await openProductPage(url, false);
  if (session.blocked) return { ok: false, blocked: true, reason: session.reason };
  try {
    if (session.ext) {
      const r = parseExtRaw(url, session.raw);
      return { ok: true, name: r.name, skus: r.skus, currency: r.region.currency, redirected: r.redirected, warnings: r.warnings };
    }
    const page = session.page;
    const finalUrl = page.url();
    const adapter = pickAdapter(url);
    const result = await adapter.fetchProduct({ page, url });
    const regionInfo = detectRegion(url, finalUrl, result.currency);
    return {
      ok: true, name: result.name, skus: result.skus || [],
      currency: regionInfo.region.currency, redirected: regionInfo.redirected,
      warnings: result.warnings || [],
    };
  } finally {
    if (!session.ext) await session.context.close().catch(() => {});
  }
}

// ---------- 对外接口（带节奏控制） ----------
function enqueue(task) {
  const run = queue.then(async () => {
    const wait = MIN_GAP - (Date.now() - lastFetchAt);
    if (wait > 0) await sleep(wait);
    const result = await task();
    lastFetchAt = Date.now();
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

// 结果可用性校验：有名称且有规格才算成功（空结果不许缓存、按失败处理）
function usable(result) {
  return Boolean(result && result.ok && result.name && Array.isArray(result.skus) && result.skus.length > 0);
}

// 识别（30 分钟缓存；force = 强制刷新，绕过缓存）
async function recognize(url, { force = false } = {}) {
  if (!force) {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < CACHE_TTL) {
      return { ...hit.result, cached: true };
    }
  }
  const result = await enqueue(() => doRecognize(url));
  if (usable(result)) cache.set(url, { result, at: Date.now() });
  if (result.ok && !usable(result)) {
    return { ok: false, error: '未能识别到商品信息，请稍后重试' };
  }
  return result;
}

// 监控检查（不走缓存）
function scrapeProduct(url) {
  return enqueue(() => doScrape(url));
}

module.exports = { recognize, scrapeProduct };
