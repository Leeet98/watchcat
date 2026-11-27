// WatchCat 数据库（SQLite WAL，结构见 docs/02-技术方案.md）
'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'data');
const DB_PATH = path.join(DATA_DIR, 'watchcat.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// 迁移：CREATE TABLE IF NOT EXISTS 幂等执行
db.exec(`
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT UNIQUE,
  name TEXT,
  thumbnail_path TEXT,
  adapter TEXT,
  site TEXT,
  region_code TEXT,
  currency TEXT,
  manual INTEGER DEFAULT 0,
  enabled INTEGER DEFAULT 1,
  last_check_status TEXT,
  last_checked_at INTEGER,
  last_error TEXT,
  backoff_until INTEGER,
  last_promo_text TEXT DEFAULT '',
  created_at INTEGER,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS skus (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  external_id TEXT,
  name TEXT,
  color TEXT,
  size TEXT,
  in_stock INTEGER DEFAULT 0,
  current_price_cents INTEGER,
  last_price_cents INTEGER,
  monitor_mode TEXT NOT NULL DEFAULT 'price_drop',
  state TEXT NOT NULL DEFAULT 'normal',
  alert_until INTEGER,
  enabled INTEGER DEFAULT 1,
  created_at INTEGER,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku_id INTEGER NOT NULL REFERENCES skus(id) ON DELETE CASCADE,
  price_cents INTEGER,
  in_stock INTEGER,
  checked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_price_history_sku ON price_history(sku_id, checked_at);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku_id INTEGER REFERENCES skus(id) ON DELETE SET NULL,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  fired_at INTEGER
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`);

module.exports = db;
