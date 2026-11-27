// generic 适配器纯函数解析测试（JSON-LD / OG）
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parseJsonLd, parseOgMeta } = require('../src/scraper/adapters/generic');

test('JSON-LD Product + 多个变体 offer（颜色/尺码/价格/库存）', () => {
  const ld = [{
    '@type': 'Product',
    name: 'Scuba 卫衣',
    image: ['https://x/img1.jpg'],
    offers: [
      {
        '@type': 'Offer', sku: 's1', price: '128.00', priceCurrency: 'CAD',
        availability: 'https://schema.org/InStock',
        itemOffered: { '@type': 'Product', color: '黑色', size: 'M' },
      },
      {
        '@type': 'Offer', sku: 's2', price: 128, priceCurrency: 'CAD',
        availability: 'https://schema.org/OutOfStock',
        itemOffered: { '@type': 'Product', color: '黑色', size: 'L' },
      },
    ],
  }];
  const r = parseJsonLd(ld);
  assert.strictEqual(r.name, 'Scuba 卫衣');
  assert.strictEqual(r.imageUrl, 'https://x/img1.jpg');
  assert.strictEqual(r.currency, 'CAD');
  assert.strictEqual(r.skus.length, 2);
  assert.deepStrictEqual(r.skus[0], {
    externalId: 's1', name: '黑色 / M', color: '黑色', size: 'M',
    priceCents: 12800, inStock: 1, currency: 'CAD',
  });
  assert.strictEqual(r.skus[1].inStock, 0);
});

test('JSON-LD AggregateOffer → 默认规格', () => {
  const ld = [{
    '@type': 'Product',
    name: '连衣裙',
    offers: { '@type': 'AggregateOffer', lowPrice: '89.50', priceCurrency: 'GBP' },
  }];
  const r = parseJsonLd(ld);
  assert.strictEqual(r.skus.length, 1);
  assert.strictEqual(r.skus[0].name, '默认规格');
  assert.strictEqual(r.skus[0].priceCents, 8950);
  assert.strictEqual(r.skus[0].inStock, 1);
});

test('JSON-LD @graph 包裹', () => {
  const ld = [{ '@context': 'x', '@graph': [{ '@type': 'Product', name: '裤子', offers: [] }] }];
  const r = parseJsonLd(ld);
  assert.strictEqual(r.name, '裤子');
});

test('无 JSON-LD → null', () => {
  assert.strictEqual(parseJsonLd([]), null);
  assert.strictEqual(parseJsonLd([{ '@type': 'WebPage', name: 'x' }]), null);
});

test('OG 解析', () => {
  const r = parseOgMeta({ 'og:title': '标题', 'og:image': 'https://x/p.jpg' });
  assert.strictEqual(r.name, '标题');
  assert.strictEqual(r.imageUrl, 'https://x/p.jpg');
});

test('价格转分：小数与负数', () => {
  const ld = [{
    '@type': 'Product', name: 'x',
    offers: [{ '@type': 'Offer', price: '0.5' }, { '@type': 'Offer', price: '-5' }],
  }];
  const r = parseJsonLd(ld);
  assert.strictEqual(r.skus.length, 1); // 负数被丢弃
  assert.strictEqual(r.skus[0].priceCents, 50);
});
