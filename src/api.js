// REST API（M2：ping/summary/手动商品 CRUD/设置；后续里程碑扩展）
'use strict';

const express = require('express');
const path = require('path');
const db = require('./db/db');
const config = require('./config');
const scraper = require('./scraper');
const scheduler = require('./scheduler');
const autostart = require('./autostart');
const notifier = require('./notifier');
const { detectBrand } = require('./shared/brand');
const { acknowledge } = require('./state-machine');
const { MONITOR_MODES, CAT_STATES } = require('./shared/constants');

const router = express.Router();
const now = () => Date.now();

// ---------- 基础 ----------
router.get('/ping', (req, res) => {
  res.json({ ok: true, name: 'WatchCat', time: now() });
});

// ---------- 汇总（前端每 3–5 秒轮询） ----------
router.get('/summary', (req, res) => {
  // 返回全部商品（含已暂停 enabled=0 的，前端展示开启/暂停状态）
  const products = db
    .prepare('SELECT * FROM products ORDER BY id DESC')
    .all()
    .map((p) => ({
      ...p,
      skus: db
        .prepare('SELECT * FROM skus WHERE product_id = ? AND enabled = 1 ORDER BY id ASC')
        .all(p.id),
    }));
  res.json({
    products,
    settings: { ...config.getSettings(), data_dir: path.join(__dirname, '..', 'data') },
    next_check_at: scheduler.getNextCheckAt(),
    checking: scheduler.isRunning(),
  });
});

// ---------- 商品（手动添加 + URL 识别结果保存） ----------
// 提醒方式在商品级前置选择（降价提醒=按颜色，有货提醒=按颜色×尺码），所有 SKU 同模式
router.post('/products', (req, res) => {
  const { name, url, skus, manual, adapter, region_code, currency, thumbnail_path, monitor_mode } =
    req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: '商品名称不能为空' });
  }
  if (!Array.isArray(skus) || skus.length === 0) {
    return res.status(400).json({ error: '请至少添加一个规格' });
  }
  const mode =
    monitor_mode === MONITOR_MODES.IN_STOCK ? MONITOR_MODES.IN_STOCK : MONITOR_MODES.PRICE_DROP;
  const t = now();
  const insertProduct = db.prepare(
    `INSERT INTO products(url, name, thumbnail_path, adapter, site, region_code, currency, brand, manual, monitor_mode, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  let info;
  try {
    info = insertProduct.run(
      url && url.trim() ? url.trim() : null,
      name.trim(),
      thumbnail_path || null,
      adapter || null,
      adapter || null,
      region_code || null,
      currency || null,
      detectBrand(url),
      manual ? 1 : 0,
      mode,
      t, t
    );
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      return res.status(409).json({ error: '这个链接已经添加过了（同一种提醒方式）' });
    }
    throw e;
  }
  const productId = info.lastInsertRowid;
  // URL 商品：添加后立即单独首查（不等下一轮，尽早拿到实时数据）
  if (!manual) {
    setTimeout(() => {
      scheduler.checkProductById(productId).catch((e) => console.error('新商品首查失败:', e.message));
    }, 2000);
  }
  const insertSku = db.prepare(
    `INSERT INTO skus(product_id, external_id, name, color, size, in_stock, current_price_cents, last_price_cents,
                      monitor_mode, state, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const s of skus) {
    const color = String(s.color || '').trim();
    const size = String(s.size || '').trim();
    const inStock = s.in_stock ? 1 : 0;
    const priceCents = Math.max(0, Math.round(Number(s.price) * 100) || 0);
    const state = inStock ? CAT_STATES.NORMAL : CAT_STATES.SLEEPING;
    // 显示名只保留规格本身（颜色/尺码），不带商品名
    const skuName = [color, size].filter(Boolean).join(' / ') || s.name || '默认规格';
    insertSku.run(
      productId, s.external_id || null, skuName, color || null, size || null,
      inStock, priceCents, priceCents, mode, state, t, t
    );
  }
  res.json({ ok: true, id: productId });
});

// ---------- URL 识别（M3） ----------
function friendlyError(e) {
  const msg = String(e.message || '');
  if (/net::ERR_/.test(msg)) {
    return '网络连接失败：请确认 Clash 代理已开启，并选择了该网站对应区域的节点';
  }
  if (/Timeout|timeout/i.test(msg)) {
    return '网页加载超时：可能是网络慢或该网站限制了访问';
  }
  return msg;
}

router.post('/recognize', async (req, res) => {
  const url = ((req.body && req.body.url) || '').trim();
  if (!url) return res.status(400).json({ error: '请先粘贴商品链接' });
  if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: '链接格式不对，需要以 http:// 或 https:// 开头' });
  try {
    const r = await scraper.recognize(url, { force: Boolean(req.body && req.body.force) });
    if (!r.ok && r.error) r.error = friendlyError({ message: r.error });
    res.json(r);
  } catch (e) {
    res.json({ ok: false, error: friendlyError(e) });
  }
});

router.delete('/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// 单个商品 开启/暂停 监控
router.put('/products/:id/enabled', (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: '商品不存在' });
  const enabled = (req.body && req.body.enabled) ? 1 : 0;
  db.prepare('UPDATE products SET enabled = ?, updated_at = ? WHERE id = ?').run(enabled, now(), id);
  res.json({ ok: true, enabled });
});

// 全部暂停 / 全部开启
router.post('/products/pause-all', (req, res) => {
  const r = db.prepare('UPDATE products SET enabled = 0, updated_at = ?').run(now());
  res.json({ ok: true, changed: r.changes });
});

router.post('/products/resume-all', (req, res) => {
  const r = db.prepare('UPDATE products SET enabled = 1, updated_at = ?').run(now());
  res.json({ ok: true, changed: r.changes });
});

// 编辑商品基础信息（名称/链接）
router.put('/products/:id', (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: '商品不存在' });
  const { name, url } = req.body || {};
  db.prepare('UPDATE products SET name = ?, url = ?, updated_at = ? WHERE id = ?').run(
    name && name.trim() ? name.trim() : p.name,
    url !== undefined ? (url && url.trim() ? url.trim() : null) : p.url,
    now(), id
  );
  res.json({ ok: true });
});

// 更新单个 SKU（库存/价格/提醒方式；触发判定在 M5 状态机接入）
router.put('/skus/:id', (req, res) => {
  const id = Number(req.params.id);
  const s = db.prepare('SELECT * FROM skus WHERE id = ?').get(id);
  if (!s) return res.status(404).json({ error: '规格不存在' });
  const { in_stock, price, monitor_mode } = req.body || {};
  const inStock = in_stock === undefined ? s.in_stock : in_stock ? 1 : 0;
  const priceCents =
    price === undefined
      ? s.current_price_cents
      : Math.max(0, Math.round(Number(price) * 100) || 0);
  const mode =
    monitor_mode === MONITOR_MODES.IN_STOCK
      ? MONITOR_MODES.IN_STOCK
      : monitor_mode === MONITOR_MODES.PRICE_DROP
        ? MONITOR_MODES.PRICE_DROP
        : s.monitor_mode;
  // 状态跟随库存（无提醒时的简单映射；M5 起由状态机接管）
  const state = s.state === CAT_STATES.ALERTING ? s.state : inStock ? CAT_STATES.NORMAL : CAT_STATES.SLEEPING;
  db.prepare(
    'UPDATE skus SET in_stock = ?, current_price_cents = ?, last_price_cents = CASE WHEN ? < last_price_cents THEN ? ELSE last_price_cents END, monitor_mode = ?, state = ?, updated_at = ? WHERE id = ?'
  ).run(inStock, priceCents, priceCents, priceCents, mode, state, now(), id);
  res.json({ ok: true });
});

// ---------- 通知记录（最近 N 条，默认 50） ----------
router.get('/notifications', (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const rows = db.prepare(`
    SELECT n.id, n.type, n.old_value, n.new_value, n.body, n.details, n.fired_at,
           p.name AS product_name, p.currency, p.region_code, p.brand, p.thumbnail_path
    FROM notifications n
    JOIN products p ON p.id = n.product_id
    ORDER BY n.id DESC
    LIMIT ?
  `).all(limit).map((r) => {
    let details = null;
    try { details = r.details ? JSON.parse(r.details) : null; } catch { /* 忽略坏数据 */ }
    return { ...r, details };
  });
  res.json({ notifications: rows });
});

// ---------- 监控控制（M5） ----------
router.post('/check-now', (req, res) => {
  if (scheduler.isRunning()) {
    return res.json({ ok: true, running: true }); // 已在检查中，不重复触发
  }
  scheduler.checkAll().catch((e) => console.error('手动检查失败:', e.message));
  res.json({ ok: true, started: true });
});

router.post('/ack-alert', (req, res) => {
  const productId = Number((req.body || {}).product_id);
  if (productId) {
    acknowledge(productId);
  } else {
    for (const p of db.prepare('SELECT id FROM products').all()) acknowledge(p.id);
  }
  res.json({ ok: true });
});

// ---------- 设置（M8） ----------
router.get('/settings', (req, res) => {
  res.json({
    ...config.getSettings(),
    data_dir: path.join(__dirname, '..', 'data'),
  });
});

router.put('/settings', (req, res) => {
  const body = req.body || {};
  for (const [k, v] of Object.entries(body)) {
    if (k === 'launch_at_login') continue; // 自启单独处理（要同步 LaunchAgent）
    config.setSetting(k, v);
  }
  if ('launch_at_login' in body) {
    const want = Boolean(body.launch_at_login);
    try {
      if (want) autostart.install();
      else autostart.uninstall();
      config.setSetting('launch_at_login', want);
    } catch (e) {
      return res.status(500).json({ ok: false, error: `开机自启设置失败：${e.message}` });
    }
  }
  res.json({ ok: true, settings: config.getSettings() });
});

router.post('/test-push', async (req, res) => {
  const ok = await notifier.pushBark('🐱 WatchCat · 测试推送', 'Mochi 上岗啦！喵～');
  res.json({ ok });
});

router.post('/stop', (req, res) => {
  res.json({ ok: true, stopping: true });
  setTimeout(() => process.exit(0), 300);
});

module.exports = router;
