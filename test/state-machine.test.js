// 状态机纯函数测试（补货/降价/涨价静默/合并）
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { evaluateSku, mapScrapedToStored, mergeEvents } = require('../src/state-machine');
const { NOTIFICATION_TYPES, MONITOR_MODES } = require('../src/shared/constants');

// ---------- evaluateSku：有货提醒 ----------
test('有货提醒：缺货→有货 → 触发补货', () => {
  const r = evaluateSku(
    { in_stock: 0, last_price_cents: 12800, monitor_mode: MONITOR_MODES.IN_STOCK },
    { inStock: true, priceCents: 12800 }
  );
  assert.strictEqual(r.state, 'alerting');
  assert.strictEqual(r.event.type, NOTIFICATION_TYPES.RESTOCK);
});

test('有货提醒：有货→缺货 → 静默睡觉', () => {
  const r = evaluateSku(
    { in_stock: 1, last_price_cents: 12800, monitor_mode: MONITOR_MODES.IN_STOCK },
    { inStock: false, priceCents: 12800 }
  );
  assert.strictEqual(r.state, 'sleeping');
  assert.strictEqual(r.event, null);
});

test('有货提醒：有货→有货 → 正常无事件', () => {
  const r = evaluateSku(
    { in_stock: 1, last_price_cents: 12800, monitor_mode: MONITOR_MODES.IN_STOCK },
    { inStock: true, priceCents: 12800 }
  );
  assert.strictEqual(r.state, 'normal');
  assert.strictEqual(r.event, null);
});

// ---------- evaluateSku：降价提醒 ----------
test('降价提醒：价格创新低 → 触发降价', () => {
  const r = evaluateSku(
    { in_stock: 1, last_price_cents: 14800, monitor_mode: MONITOR_MODES.PRICE_DROP },
    { inStock: true, priceCents: 12800 }
  );
  assert.strictEqual(r.state, 'alerting');
  assert.strictEqual(r.event.type, NOTIFICATION_TYPES.PRICE_DROP);
  assert.strictEqual(r.event.oldValue, 14800);
  assert.strictEqual(r.event.newValue, 12800);
});

test('降价提醒：价格持平 → 无事件', () => {
  const r = evaluateSku(
    { in_stock: 1, last_price_cents: 14800, monitor_mode: MONITOR_MODES.PRICE_DROP },
    { inStock: true, priceCents: 14800 }
  );
  assert.strictEqual(r.state, 'normal');
  assert.strictEqual(r.event, null);
});

test('降价提醒：涨价 → 静默（基线由调用方更新）', () => {
  const r = evaluateSku(
    { in_stock: 1, last_price_cents: 12800, monitor_mode: MONITOR_MODES.PRICE_DROP },
    { inStock: true, priceCents: 14800 }
  );
  assert.strictEqual(r.state, 'normal');
  assert.strictEqual(r.event, null);
});

test('降价提醒：缺货 → 睡觉且不触发降价', () => {
  const r = evaluateSku(
    { in_stock: 1, last_price_cents: 14800, monitor_mode: MONITOR_MODES.PRICE_DROP },
    { inStock: false, priceCents: 9800 }
  );
  assert.strictEqual(r.state, 'sleeping');
  assert.strictEqual(r.event, null);
});

test('降价提醒：缺货→有货且价格低于基线 → 触发降价（补货附带降价）', () => {
  const r = evaluateSku(
    { in_stock: 0, last_price_cents: 14800, monitor_mode: MONITOR_MODES.PRICE_DROP },
    { inStock: true, priceCents: 9800 }
  );
  assert.strictEqual(r.state, 'alerting');
  assert.strictEqual(r.event.type, NOTIFICATION_TYPES.PRICE_DROP);
});

// ---------- mapScrapedToStored ----------
test('降价模式：按颜色合并（任一只码有货即有货，取最低价）', () => {
  const scraped = [
    { color: 'Black', size: 'M', priceCents: 14800, inStock: true },
    { color: 'Black', size: 'L', priceCents: 12800, inStock: false },
    { color: 'White', size: 'M', priceCents: 14800, inStock: false },
  ];
  const stored = [{ id: 1, color: 'Black', size: null }, { id: 2, color: 'White', size: null }];
  const r = mapScrapedToStored(scraped, stored, MONITOR_MODES.PRICE_DROP);
  assert.strictEqual(r[0].inStock, true);
  assert.strictEqual(r[0].priceCents, 12800); // 取最低价
  assert.strictEqual(r[1].inStock, false);
});

test('有货模式：按颜色+尺码精确匹配', () => {
  const scraped = [
    { color: 'Black', size: 'M', priceCents: 14800, inStock: true },
    { color: 'Black', size: 'L', priceCents: 14800, inStock: false },
  ];
  const stored = [
    { id: 1, color: 'Black', size: 'M' },
    { id: 2, color: 'Black', size: 'L' },
    { id: 3, color: 'Black', size: 'XL' }, // 页面没有 → 视为缺货
  ];
  const r = mapScrapedToStored(scraped, stored, MONITOR_MODES.IN_STOCK);
  assert.deepStrictEqual(r.map((x) => x.inStock), [true, false, false]);
});

// ---------- mergeEvents ----------
test('同商品多规格降价合并为一条通知（前 3 个 + 还有 N 个）', () => {
  const events = [
    { skuName: 'Black / M', type: NOTIFICATION_TYPES.PRICE_DROP, oldValue: 14800, newValue: 12800 },
    { skuName: 'White / M', type: NOTIFICATION_TYPES.PRICE_DROP, oldValue: 14800, newValue: 12800 },
    { skuName: 'White / L', type: NOTIFICATION_TYPES.PRICE_DROP, oldValue: 14800, newValue: 11800 },
    { skuName: 'Grey / M', type: NOTIFICATION_TYPES.PRICE_DROP, oldValue: 14800, newValue: 13800 },
  ];
  const r = mergeEvents(events, 'Scuba 卫衣', 'CAD');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].title, '降价啦！');
  assert.match(r[0].body, /Scuba 卫衣/);
  assert.match(r[0].body, /CA\$148\.00 → CA\$128\.00/);
  assert.match(r[0].body, /\+还有 1 个规格/);
});

test('补货与降价同时发生 → 两条通知分开', () => {
  const events = [
    { skuName: 'Black / M', type: NOTIFICATION_TYPES.RESTOCK, oldValue: null, newValue: null },
    { skuName: 'White', type: NOTIFICATION_TYPES.PRICE_DROP, oldValue: 10000, newValue: 8000 },
  ];
  const r = mergeEvents(events, '商品', 'USD');
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].title, '有货啦！');
  assert.strictEqual(r[1].title, '降价啦！');
});
