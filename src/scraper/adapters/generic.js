// 通用适配器：JSON-LD + Open Graph 兜底（适配器接口见 docs/02-技术方案.md）
// parseJsonLd / parseOgMeta 为纯函数，便于单元测试
'use strict';

const PRODUCT_TYPES = ['Product', 'ProductGroup', 'ProductModel'];

function findProduct(node) {
  if (!node || typeof node !== 'object') return null;
  if (PRODUCT_TYPES.includes(node['@type'])) return node;
  if (Array.isArray(node['@graph'])) {
    for (const g of node['@graph']) {
      if (g && PRODUCT_TYPES.includes(g['@type'])) return g;
    }
  }
  return null;
}

function toCents(price) {
  const n = Number(price);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

// 从 JSON-LD 数组解析商品（返回 null 表示没有可用数据）
// 兼容嵌套数组（部分站点 JSON-LD 是 [{...}] 形式）
function parseJsonLd(ldArray) {
  if (!Array.isArray(ldArray)) return null;
  const flat = [];
  const walk = (x) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') flat.push(x);
  };
  walk(ldArray);
  for (const node of flat) {
    const product = findProduct(node);
    if (!product) continue;
    const name = typeof product.name === 'string' ? product.name : null;
    const imageUrl = Array.isArray(product.image)
      ? product.image[0]
      : typeof product.image === 'string'
        ? product.image
        : null;
    const offers = product.offers;
    const skus = [];
    let currency = null;

    // ProductGroup（多规格商品）：hasVariant 里的每个变体 = 一个 SKU
    const variants = Array.isArray(product.hasVariant) ? product.hasVariant : [];
    for (const v of variants) {
      if (!v || typeof v !== 'object') continue;
      const vOffers = Array.isArray(v.offers) ? v.offers[0] : v.offers;
      const priceCents = vOffers ? toCents(vOffers.price) : null;
      if (vOffers && vOffers.priceCurrency) currency = vOffers.priceCurrency;
      const color = v.color || null;
      const size = v.size || null;
      const vName = v.name || [color, size].filter(Boolean).join(' / ') || '默认规格';
      const availability = vOffers ? String(vOffers.availability || '') : '';
      skus.push({
        externalId: v.sku || null,
        name: vName, color, size, priceCents,
        inStock: vOffers ? (/instock/i.test(availability) ? 1 : 0) : 1,
        currency,
      });
    }

    if (offers && skus.length === 0) {
      const list = Array.isArray(offers) ? offers : [offers];
      for (const o of list) {
        if (!o || typeof o !== 'object') continue;
        if (o.priceCurrency) currency = o.priceCurrency;
        if (o['@type'] === 'AggregateOffer') {
          const priceCents = toCents(o.lowPrice ?? o.price);
          if (priceCents !== null) {
            skus.push({
              externalId: o.sku || null, name: '默认规格', color: null, size: null,
              priceCents, inStock: 1, currency,
            });
          }
          continue;
        }
        const priceCents = toCents(o.price);
        if (priceCents === null) continue;
        const item = (o.itemOffered && typeof o.itemOffered === 'object') ? o.itemOffered : {};
        const color = item.color || null;
        const size = item.size || null;
        const name2 = [color, size].filter(Boolean).join(' / ') || o.name || item.name || '默认规格';
        const availability = String(o.availability || '');
        const inStock = /instock/i.test(availability) ? 1 : 0;
        skus.push({ externalId: o.sku || null, name: name2, color, size, priceCents, inStock, currency });
      }
    }
    if (!name && !imageUrl && skus.length === 0) continue;
    return { name, imageUrl, skus, currency };
  }
  return null;
}

function parseOgMeta(og) {
  if (!og || typeof og !== 'object') return { name: null, imageUrl: null };
  return {
    name: og['og:title'] || null,
    imageUrl: og['og:image'] || null,
  };
}

async function fetchProduct({ page }) {
  const raw = await page.evaluate(() => {
    const ld = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
      try { ld.push(JSON.parse(s.textContent)); } catch { /* 忽略坏 JSON */ }
    });
    const og = {};
    document.querySelectorAll('meta[property^="og:"]').forEach((m) => {
      og[m.getAttribute('property')] = m.getAttribute('content');
    });
    return { ld, og, title: document.title };
  });

  // Patagonia：尺码×颜色库存矩阵来自变体属性接口（页面内 fetch 带会话）
  try {
    const host = new URL(page.url()).hostname;
    if (/(^|\.)patagonia\.(ca|com)$/.test(host)) {
      const attrs = await page.evaluate(async () => {
        const el = document.querySelector('[data-attributes-url]');
        if (!el) return null;
        try {
          const res = await fetch(el.getAttribute('data-attributes-url'), { credentials: 'include' });
          return res.ok ? await res.text() : null;
        } catch { return null; }
      });
      if (attrs) {
        const patagonia = require('./patagonia'); // 延迟引入避免循环依赖
        const pata = patagonia.parse(raw, attrs);
        if (pata && pata.skus.length > 0) {
          return { name: pata.name, imageUrl: pata.imageUrl, skus: pata.skus, currency: pata.currency, promos: [], warnings: [] };
        }
      }
    }
  } catch { /* 落回通用解析 */ }
  const parsed = parseJsonLd(raw.ld) || {};
  const ogParsed = parseOgMeta(raw.og);
  return {
    name: parsed.name || ogParsed.name || raw.title || null,
    imageUrl: parsed.imageUrl || ogParsed.imageUrl || null,
    skus: parsed.skus || [],
    currency: parsed.currency || null,
    promos: [],
    warnings: (parsed.skus || []).length ? [] : ['未能识别规格（该站点可能需专属适配器）'],
  };
}

module.exports = { fetchProduct, parseJsonLd, parseOgMeta };
