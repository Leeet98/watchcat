// 抓取编排：识别商品 URL（M3：generic 适配器；M4 起按站点挂专属适配器）
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { newPage } = require('./browser');
const { detectRegion } = require('./region');
const { detectBlocked } = require('./blocked');
const generic = require('./adapters/generic');

const ROOT = path.join(__dirname, '..', '..');
const THUMB_DIR = path.join(ROOT, 'data', 'thumbnails');

// 站点适配器选择（M4 扩展：lululemon/houseofcb/ck）
function pickAdapter(url) {
  return { site: 'generic', fetchProduct: generic.fetchProduct };
}

// 在浏览器上下文内下载缩略图（保持会话 cookie），存 data/thumbnails/
async function downloadThumbnail(context, imageUrl) {
  try {
    const res = await context.request.get(imageUrl, { timeout: 15000 });
    if (!res.ok()) return null;
    const buf = await res.body();
    if (!buf || !buf.length || buf.length > 5 * 1024 * 1024) return null;
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    const name = `${crypto.createHash('md5').update(imageUrl).digest('hex')}.jpg`;
    fs.writeFileSync(path.join(THUMB_DIR, name), buf);
    return name;
  } catch {
    return null;
  }
}

// 识别商品 URL → { ok, name, thumbnail, skus, adapter, region, redirected, warnings }
async function recognize(url) {
  const page = await newPage({ allowImages: true });
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(4000); // 等待客户端注入的 JSON-LD / 嵌入 JSON 出现

    const blocked = await detectBlocked(page);
    if (blocked.blocked) {
      return { ok: false, blocked: true, reason: blocked.reason };
    }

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
    await page.close().catch(() => {});
  }
}

module.exports = { recognize };
