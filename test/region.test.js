// region.js 单元测试
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { detectRegion, hostOf } = require('../src/scraper/region');

test('hostOf 去掉 www 前缀', () => {
  assert.strictEqual(hostOf('https://www.ck.com/en/abc'), 'ck.com');
  assert.strictEqual(hostOf('https://shop.lululemon.com/en-ca/p/x'), 'shop.lululemon.com');
});

test('lululemon 加拿大区', () => {
  const r = detectRegion(
    'https://shop.lululemon.com/en-ca/p/scuba/lopmi7nqah',
    'https://shop.lululemon.com/en-ca/p/scuba/lopmi7nqah',
    null
  );
  assert.strictEqual(r.region.code, 'CA');
  assert.strictEqual(r.region.currency, 'CAD');
  assert.strictEqual(r.redirected, false);
});

test('站点自身跳转（lululemon.ca → shop.lululemon.com）不算区域问题', () => {
  const r = detectRegion(
    'https://lululemon.ca/p/x',
    'https://shop.lululemon.com/en-ca/p/x',
    null
  );
  assert.strictEqual(r.redirected, true);
  assert.strictEqual(r.region.code, 'CA'); // 最终域名命中表
});

test('ck.com 被按 IP 跳到 calvinklein.cn → 回退粘贴域名区域 + 标记跳转', () => {
  const r = detectRegion(
    'https://www.ck.com/en/p/abc',
    'https://www.calvinklein.cn/p/abc',
    null
  );
  assert.strictEqual(r.redirected, true);
  assert.strictEqual(r.region.code, 'US'); // 回退用户粘贴的 ck.com
  assert.strictEqual(r.region.currency, 'USD');
});

test('页面 priceCurrency 优先于主机名默认', () => {
  const r = detectRegion(
    'https://app.houseofcb.com/p/x',
    'https://app.houseofcb.com/p/x',
    'USD'
  );
  assert.strictEqual(r.region.code, 'GB');
  assert.strictEqual(r.region.currency, 'USD'); // 页面说 USD 就 USD
});

test('未知站点 → 区域未知（不报错）', () => {
  const r = detectRegion('https://example.com/p/x', 'https://example.com/p/x', 'EUR');
  assert.strictEqual(r.region.code, null);
  assert.strictEqual(r.region.currency, 'EUR');
});
