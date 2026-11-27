// 通用适配器：JSON-LD + Open Graph 兜底（适配器接口见 docs/02-技术方案.md）
// parseJsonLd / parseOgMeta 为纯函数，便于单元测试
'use strict';

function findProduct(node) {
  if (!node || typeof node !== 'object') return null;
  if (node['@type'] === 'Product') return node;
  if (Array.isArray(node['@graph'])) {
    for (const g of node['@graph']) {
      if (g && g['@type'] === 'Product') return g;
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
function parseJsonLd(ldArray) {
  if (!Array.isArray(ldArray)) return null;
  for (const node of ldArray) {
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
    if (offers) {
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
