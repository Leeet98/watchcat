// WatchCat 共享常量（主进程与前端共用约定，见 docs/02-技术方案.md）
'use strict';

// 监控类型
const MONITOR_TYPES = {
  PRODUCT: 'product', // 单品监控
  LISTING: 'listing', // 打折区监控
};

// 打折区范围
const LISTING_SCOPES = {
  SALE_SECTION: 'sale_section', // 特价区（官方 We Made Too Much）
  WOMEN_ALL: 'women_all', // 女装全品类
};

// SKU 监控模式（v1 只有有货提醒，字段预留后续模式）
const MONITOR_MODES = {
  IN_STOCK: 'in_stock',
};

// 猫咪状态
const CAT_STATES = {
  NORMAL: 'normal',
  SLEEPING: 'sleeping',
  ALERTING: 'alerting',
};

// 检查结果状态
const CHECK_STATUS = {
  OK: 'ok',
  CHANGED: 'changed',
  BLOCKED: 'blocked',
  ERROR: 'error',
};

// 通知类型
const NOTIFICATION_TYPES = {
  RESTOCK: 'restock', // 补货
  NEW_LISTING_ITEM: 'new_listing_item', // 打折区上新
  LISTING_PRICE_DROP: 'listing_price_drop', // 打折区二次降价
};

// 默认设置（见 docs/02-技术方案.md）
const DEFAULT_SETTINGS = {
  check_interval_minutes: 5, // 默认 5 分钟
  launch_at_login: false,
  sound_enabled: true,
  notify_enabled: true,
  bark_key: '',
  headful_debug: false,
};

module.exports = {
  MONITOR_TYPES,
  LISTING_SCOPES,
  MONITOR_MODES,
  CAT_STATES,
  CHECK_STATUS,
  NOTIFICATION_TYPES,
  DEFAULT_SETTINGS,
};
