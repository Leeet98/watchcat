// 状态机：补货/降价触发判定 + 同商品事件合并（规则见 docs/01-需求.md 与 docs/02-技术方案.md）
// 上半部分是纯函数（可单测），下半部分对接数据库
'use strict';

const db = require('./db/db');
const { CAT_STATES, NOTIFICATION_TYPES, MONITOR_MODES } = require('./shared/constants');

const ALERT_DURATION = 60 * 1000; // alerting 60 秒后自动衰减
const MAX_LISTED = 3; // 通知里最多列前 3 个规格

// ---------- 纯函数 ----------

// 单个 SKU 的转移判定
// prev: { in_stock, last_price_cents, monitor_mode }
// cur: { inStock, priceCents }
// 返回 { state, event }；event = null 或 { type: 'restock'|'price_drop', oldValue, newValue }
function evaluateSku(prev, cur) {
  const mode = prev.monitor_mode;
  if (mode === MONITOR_MODES.IN_STOCK) {
    if (!prev.in_stock && cur.inStock) {
      return { state: CAT_STATES.ALERTING, event: { type: NOTIFICATION_TYPES.RESTOCK, oldValue: null, newValue: null } };
    }
    return { state: cur.inStock ? CAT_STATES.NORMAL : CAT_STATES.SLEEPING, event: null };
  }
  // price_drop（降价提醒）
  if (!cur.inStock) {
    return { state: CAT_STATES.SLEEPING, event: null };
  }
  const baseline = prev.last_price_cents;
  if (baseline !== null && cur.priceCents !== null && cur.priceCents < baseline) {
    return {
      state: CAT_STATES.ALERTING,
      event: { type: NOTIFICATION_TYPES.PRICE_DROP, oldValue: baseline, newValue: cur.priceCents },
    };
  }
  return { state: CAT_STATES.NORMAL, event: null };
}

// 把抓取结果映射到已存储的 SKU
// scraped: [{color,size,priceCents,inStock}]；stored: [{id,color,size}]
// mode: price_drop → 按颜色合并（取同颜色最低价，任一只码有货即有货）；in_stock → 按颜色+尺码精确匹配
function mapScrapedToStored(scraped, stored, mode) {
  const norm = (s) => String(s || '').trim().toLowerCase();
  if (mode === MONITOR_MODES.IN_STOCK) {
    const index = new Map();
    for (const s of scraped) {
      index.set(`${norm(s.color)}|${norm(s.size)}`, s);
    }
    return stored.map((st) => {
      const hit = index.get(`${norm(st.color)}|${norm(st.size)}`);
      return {
        sku: st,
        inStock: hit ? Boolean(hit.inStock) : false,
        priceCents: hit ? hit.priceCents : null,
      };
    });
  }
  // price_drop：按颜色合并
  const byColor = new Map();
  for (const s of scraped) {
    const key = norm(s.color);
    const cur = byColor.get(key);
    if (!cur) {
      byColor.set(key, { inStock: Boolean(s.inStock), priceCents: s.priceCents });
    } else {
      cur.inStock = cur.inStock || Boolean(s.inStock);
      if (s.priceCents !== null && (cur.priceCents === null || s.priceCents < cur.priceCents)) {
        cur.priceCents = s.priceCents;
      }
    }
  }
  return stored.map((st) => {
    const hit = byColor.get(norm(st.color));
    return {
      sku: st,
      inStock: hit ? hit.inStock : false,
      priceCents: hit ? hit.priceCents : null,
    };
  });
}

// 区域中文名（通知内容用）
const REGION_NAMES = { CA: '🇨🇦 加拿大区', US: '🇺🇸 美区', GB: '🇬🇧 英国区', CN: '🇨🇳 中国区' };
function regionName(code) {
  return REGION_NAMES[code] || (code ? `🌐 ${code}` : '');
}

// 合并同商品同类事件为一条通知
// events: [{skuName, type, oldValue, newValue}]
// 返回 [{type, title, body}]
function mergeEvents(events, productName, currency, regionCode, brand) {
  const region = regionName(regionCode);
  const named = brand ? `${brand} · ${productName}` : productName;
  const subject = region ? `${named}（${region}）` : named;
  const byType = new Map();
  for (const ev of events) {
    if (!byType.has(ev.type)) byType.set(ev.type, []);
    byType.get(ev.type).push(ev);
  }
  const out = [];
  for (const [type, list] of byType) {
    const sym = { CAD: 'CA$', USD: 'US$', GBP: '£', EUR: '€' }[currency] || '$';
    const fmt = (cents) => `${sym}${(cents / 100).toFixed(2)}`;
    const shown = list.slice(0, MAX_LISTED).map((ev) => {
      if (type === NOTIFICATION_TYPES.PRICE_DROP) {
        return `${ev.skuName} ${fmt(ev.oldValue)} → ${fmt(ev.newValue)}`;
      }
      return ev.skuName;
    });
    const more = list.length > MAX_LISTED ? `（+还有 ${list.length - MAX_LISTED} 个规格）` : '';
    const title = type === NOTIFICATION_TYPES.RESTOCK ? '有货啦！' : '降价啦！';
    const body = `${subject}：${shown.join('、')}${more}`;
    out.push({
      type, title, body,
      oldValue: list[0].oldValue,
      newValue: list[0].newValue,
      // 完整触发明细（颜色/尺码 + 价格变化），用于通知历史展示
      items: list.map((x) => ({ skuName: x.skuName, oldValue: x.oldValue, newValue: x.newValue })),
    });
  }
  return out;
}

// ---------- 数据库对接 ----------

// 应用一轮检查结果：更新 SKU 状态与价格，返回合并后的通知事件列表
// product: DB 行；result: scrapeProduct 的返回 { skus: [...] }
function applyCheckResult(product, result) {
  const stored = db.prepare('SELECT * FROM skus WHERE product_id = ? AND enabled = 1').all(product.id);
  const mapped = mapScrapedToStored(result.skus || [], stored, product.monitor_mode);
  const events = [];
  const now = Date.now();

  const updSku = db.prepare(`
    UPDATE skus SET in_stock = ?, current_price_cents = ?, last_price_cents = ?, state = ?, alert_until = ?, updated_at = ?
    WHERE id = ?
  `);

  for (const m of mapped) {
    const prev = m.sku;
    const { state, event } = evaluateSku(prev, { inStock: m.inStock, priceCents: m.priceCents });
    // 降价基线：每次观察到价格就更新（降价触发通知；涨价/持平静默更新基线）
    let baseline = prev.last_price_cents;
    if (product.monitor_mode === MONITOR_MODES.PRICE_DROP && m.priceCents !== null) {
      baseline = m.priceCents;
    }
    updSku.run(
      m.inStock ? 1 : 0,
      m.priceCents === null ? prev.current_price_cents : m.priceCents,
      baseline === null ? prev.last_price_cents : baseline,
      state,
      state === CAT_STATES.ALERTING ? now + ALERT_DURATION : null,
      now,
      prev.id
    );
    // 写入价格历史
    db.prepare('INSERT INTO price_history(sku_id, price_cents, in_stock, checked_at) VALUES(?,?,?,?)').run(
      prev.id, m.priceCents, m.inStock ? 1 : 0, now
    );
    if (event) {
      events.push({ skuId: prev.id, skuName: prev.name, type: event.type, oldValue: event.oldValue, newValue: event.newValue });
    }
  }

  return mergeEvents(events, product.name, product.currency, product.region_code, product.brand);
}

// 确认提醒：该商品所有 alerting SKU 回到 normal/sleeping
function acknowledge(productId) {
  const skus = db.prepare('SELECT * FROM skus WHERE product_id = ? AND state = ?').all(productId, CAT_STATES.ALERTING);
  const upd = db.prepare('UPDATE skus SET state = ?, alert_until = NULL, updated_at = ? WHERE id = ?');
  const now = Date.now();
  for (const s of skus) {
    upd.run(s.in_stock ? CAT_STATES.NORMAL : CAT_STATES.SLEEPING, now, s.id);
  }
  return skus.length;
}

module.exports = {
  // 纯函数（测试用）
  evaluateSku,
  mapScrapedToStored,
  mergeEvents,
  // DB 操作
  applyCheckResult,
  acknowledge,
};
