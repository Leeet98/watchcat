// 设置读写（存储于 SQLite settings 表，缺省值见 shared/constants.js）
'use strict';

const db = require('./db/db');
const { DEFAULT_SETTINGS } = require('./shared/constants');

function getSettings() {
  const s = { ...DEFAULT_SETTINGS };
  for (const row of db.prepare('SELECT key, value FROM settings').all()) {
    try {
      s[row.key] = JSON.parse(row.value);
    } catch {
      s[row.key] = row.value;
    }
  }
  return s;
}

function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, JSON.stringify(value));
}

module.exports = { getSettings, setSetting };
