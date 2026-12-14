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

// products 表 SQL（v2：新增 monitor_mode 商品级模式，同一 URL 不同模式可重复添加）
const PRODUCTS_SQL = `
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT,
  name TEXT,
  thumbnail_path TEXT,
  adapter TEXT,
  site TEXT,
  region_code TEXT,
  currency TEXT,
  brand TEXT,
  manual INTEGER DEFAULT 0,
  monitor_mode TEXT NOT NULL DEFAULT 'price_drop',
  enabled INTEGER DEFAULT 1,
  last_check_status TEXT,
  last_checked_at INTEGER,
  last_error TEXT,
  backoff_until INTEGER,
  last_promo_text TEXT DEFAULT '',
  created_at INTEGER,
  updated_at INTEGER,
  UNIQUE(url, monitor_mode)
);`;

const OTHER_TABLES_SQL = `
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
  body TEXT,
  details TEXT,
  fired_at INTEGER
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

// 迁移：老版本 products 表无 monitor_mode 列 → 重建（保留数据）
const oldCols = db.prepare("SELECT name FROM pragma_table_info('products')").all().map((r) => r.name);
const needsRebuild = oldCols.length > 0 && !oldCols.includes('monitor_mode');

db.exec(PRODUCTS_SQL);
db.exec(OTHER_TABLES_SQL);

if (needsRebuild) {
  // 清掉上次迁移失败可能留下的 products_old
  db.exec("DROP TABLE IF EXISTS products_old");
  db.exec('PRAGMA foreign_keys = OFF');
  const fkOn = db.pragma('foreign_keys', { simple: true });
  if (fkOn) {
    // 关不掉外键约束（异常情况）：放弃重建唯一索引，仅加列，保数据保可用优先
    db.exec('PRAGMA foreign_keys = ON');
    try {
      db.exec("ALTER TABLE products ADD COLUMN monitor_mode TEXT NOT NULL DEFAULT 'price_drop'");
    } catch { /* 列已存在 */ }
  } else {
    const tx = db.transaction(() => {
      db.exec('ALTER TABLE products RENAME TO products_old');
      db.exec(PRODUCTS_SQL);
      db.exec(`
        INSERT INTO products(id, url, name, thumbnail_path, adapter, site, region_code, currency,
                             manual, monitor_mode, enabled, last_check_status, last_checked_at,
                             last_error, backoff_until, last_promo_text, created_at, updated_at)
        SELECT id, url, name, thumbnail_path, adapter, site, region_code, currency,
               manual, 'price_drop', enabled, last_check_status, last_checked_at,
               last_error, backoff_until, last_promo_text, created_at, updated_at
        FROM products_old
      `);
      db.exec('DROP TABLE products_old');
    });
    tx();
    db.exec('PRAGMA foreign_keys = ON');
  }
}

module.exports = db;
