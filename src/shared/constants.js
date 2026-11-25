// WatchCat 共享常量（主进程与前端共用约定，见 docs/02-技术方案.md）
'use strict';

// SKU 监控模式（v1：每个 SKU 二选一）
const MONITOR_MODES = {
  PRICE_DROP: 'price_drop', // 降价提醒（默认）
  IN_STOCK: 'in_stock', // 有货提醒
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
  PRICE_DROP: 'price_drop', // 降价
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
  MONITOR_MODES,
  CAT_STATES,
  CHECK_STATUS,
  NOTIFICATION_TYPES,
  DEFAULT_SETTINGS,
};
