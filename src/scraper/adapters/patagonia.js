// Patagonia 加拿大区适配器（Salesforce Commerce Cloud / Demandware 架构）
// 数据源：① 页面 JSON-LD（1 个 ProductGroup + 每个颜色 1 个 Product，含颜色名/SKU/价格/颜色级库存）
//        ② Product-VariationAttributes 接口 HTML（尺码 × 有货颜色代码矩阵，一次请求全量）
'use strict';

const { parseOgMeta } = require('./generic');

// JSON-LD 可能嵌套数组（Patagonia 是 [{...}, {...}]）
function flattenLd(ld) {
  const out = [];
  const walk = (x) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') out.push(x);
  };
  walk(ld || []);
  return out;
}

// 解析 VariationAttributes HTML：颜色映射 + 尺码×有货颜色矩阵
function parseAttributesHtml(html) {
  const colors = new Map(); // code → name
  const liRe = /<li[^>]*data-attr-color="([^"]+)"[^>]*>([\s\S]*?)<\/li>/g;
  let m;
  while ((m = liRe.exec(html))) {
    const nameM = /aria-label="color ([^"]+)"/.exec(m[2]);
    colors.set(m[1], nameM ? nameM[1] : m[1]);
  }
  const sizes = []; // [{size, stockCodes:[]}]
  const lblRe = /<label[^>]*for="size-([^"]+)"[^>]*>/g;
  while ((m = lblRe.exec(html))) {
    const tag = m[0];
    const stockM = /data-product-stock="([^"]*)"/.exec(tag);
    let stock = [];
    if (stockM) {
      try {
        stock = JSON.parse(stockM[1].replace(/&quot;/g, '"'));
        if (!Array.isArray(stock)) stock = [];
      } catch { stock = []; }
    }
    sizes.push({ size: m[1], stockCodes: stock });
  }
  return { colors, sizes };
}

// 解析 Patagonia 商品；attributesHtml 为空时返回 null（无尺码数据）
// raw: { ld, og, title }
function parse(raw, attributesHtml) {
  if (!attributesHtml) return null;
  const nodes = flattenLd(raw.ld);
  const pg = nodes.find((n) => n && n['@type'] === 'ProductGroup');
  const products = nodes.filter((n) => n && n['@type'] === 'Product');
  const og = parseOgMeta(raw.og);

  // 颜色 code → { name, priceCents, currency }（来自每个颜色的 Product JSON-LD）
  const byCode = new Map();
  for (const p of products) {
    const sku = String(p.sku || '');
    const codeM = /-([A-Z0-9]{2,})$/.exec(sku);
    if (!codeM) continue;
    const code = codeM[1];
    const offers = Array.isArray(p.offers) ? p.offers[0] : p.offers;
    byCode.set(code, {
      name: p.color || code,
      priceCents: offers && offers.price !== undefined ? Math.round(Number(offers.price) * 100) : null,
      currency: (offers && offers.priceCurrency) || null,
    });
  }

  const { colors, sizes } = parseAttributesHtml(attributesHtml);
  if (sizes.length === 0) return null;

  // 颜色名称以后端接口为准（JSON-LD 兜底）
  const colorList = [];
  for (const [code, name] of colors.entries()) {
    const info = byCode.get(code) || {};
    colorList.push({ code, name: name || info.name || code, priceCents: info.priceCents ?? null, currency: info.currency || null });
  }
  // JSON-LD 里有、接口里没有的颜色也补上
  for (const [code, info] of byCode.entries()) {
    if (!colors.has(code)) colorList.push({ code, name: info.name, priceCents: info.priceCents, currency: info.currency });
  }

  const skus = [];
  for (const sz of sizes) {
    for (const c of colorList) {
      const stock = Array.isArray(sz.stockCodes) ? sz.stockCodes : [];
      skus.push({
        externalId: `${c.code}_${sz.size}`,
        name: `${c.name} / ${sz.size}`,
        color: c.name,
        size: sz.size,
        priceCents: c.priceCents,
        inStock: stock.includes(c.code) ? 1 : 0,
        currency: c.currency,
      });
    }
  }

  const name = (pg && pg.name) || og.name || raw.title || null;
  const imageUrl = (pg && (Array.isArray(pg.image) ? pg.image[0] : pg.image)) || og.imageUrl || null;
  const currency = colorList.find((c) => c.currency)?.currency || null;

  return { name, imageUrl, skus, currency };
}

module.exports = { parse, parseAttributesHtml, flattenLd };
