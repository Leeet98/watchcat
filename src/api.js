// REST API（M2：ping/summary/手动商品 CRUD/设置；后续里程碑扩展）
'use strict';

const express = require('express');
const db = require('./db/db');
const config = require('./config');
const { MONITOR_MODES, CAT_STATES } = require('./shared/constants');

const router = express.Router();
const now = () => Date.now();

// ---------- 基础 ----------
router.get('/ping', (req, res) => {
  res.json({ ok: true, name: 'WatchCat', time: now() });
});

// ---------- 汇总（前端每 3–5 秒轮询） ----------
router.get('/summary', (req, res) => {
  const products = db
    .prepare('SELECT * FROM products WHERE enabled = 1 ORDER BY id DESC')
    .all()
    .map((p) => ({
      ...p,
      skus: db
        .prepare('SELECT * FROM skus WHERE product_id = ? AND enabled = 1 ORDER BY id ASC')
        .all(p.id),
    }));
  res.json({
    products,
    settings: config.getSettings(),
    next_check_at: null, // M5 调度实现后填充
  });
});

// ---------- 商品（手动添加，M2） ----------
router.post('/products', (req, res) => {
  const { name, url, skus } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: '商品名称不能为空' });
  }
  if (!Array.isArray(skus) || skus.length === 0) {
    return res.status(400).json({ error: '请至少添加一个规格' });
  }
  const t = now();
  const insertProduct = db.prepare(
    `INSERT INTO products(url, name, manual, created_at, updated_at)
     VALUES(?, ?, 1, ?, ?)`
  );
  let info;
  try {
    info = insertProduct.run(url && url.trim() ? url.trim() : null, name.trim(), t, t);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      return res.status(409).json({ error: '这个链接已经添加过了' });
    }
    throw e;
  }
  const productId = info.lastInsertRowid;
  const insertSku = db.prepare(
    `INSERT INTO skus(product_id, name, color, size, in_stock, current_price_cents, last_price_cents,
                      monitor_mode, state, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const s of skus) {
    const color = String(s.color || '').trim();
    const size = String(s.size || '').trim();
    const inStock = s.in_stock ? 1 : 0;
    const priceCents = Math.max(0, Math.round(Number(s.price) * 100) || 0);
    const mode =
      s.monitor_mode === MONITOR_MODES.IN_STOCK ? MONITOR_MODES.IN_STOCK : MONITOR_MODES.PRICE_DROP;
    const state = inStock ? CAT_STATES.NORMAL : CAT_STATES.SLEEPING;
    const skuName = [color, size].filter(Boolean).join(' / ') || '默认规格';
    insertSku.run(
      productId, skuName, color || null, size || null, inStock, priceCents, priceCents,
      mode, state, t, t
    );
  }
  res.json({ ok: true, id: productId });
});

router.delete('/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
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

// ---------- 设置 ----------
router.get('/settings', (req, res) => {
  res.json(config.getSettings());
});

router.put('/settings', (req, res) => {
  const body = req.body || {};
  for (const [k, v] of Object.entries(body)) {
    config.setSetting(k, v);
  }
  res.json({ ok: true, settings: config.getSettings() });
});

module.exports = router;
