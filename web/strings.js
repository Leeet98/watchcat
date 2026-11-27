// WatchCat 全部中文 UI 文案（规范见 docs/03-设计规范.md：页面代码不得硬编码文案）
'use strict';

window.STRINGS = {
  appName: 'WatchCat 看门猫',
  // 顶栏
  addMonitor: '添加监控',
  checkNow: '立即检查',
  settings: '设置',
  // 空状态
  emptyTitle: '还没有监控任何商品',
  emptyHint: '点「添加监控」，把商品交给 Mochi 盯着吧',
  // 底栏
  footerNextCheck: '下次检查',
  footerSummary: '共',
  footerMonitors: '个商品',
  // 检查状态
  checkNowStart: 'Mochi 开始检查啦',
  checkNowBusy: 'Mochi 正在检查中',
  checkingText: 'Mochi 检查中…',
  // 服务状态
  serverOk: '服务运行中',
  serverDown: '服务未连接',
  // 猫咪
  catNormal: 'Mochi 待命中',
  catSleeping: 'Mochi 睡觉中 zzZ',
  catAlerting: 'Mochi 醒啦！喵！',
  // 添加监控弹窗
  addTitle: '添加监控',
  step1Mode: '第 1 步 · 选提醒方式',
  modePriceDesc: '只需看颜色（所有尺码一个价），有降价就通知',
  modeInStockDesc: '精确到颜色 × 尺码，补货就通知',
  step2Url: '第 2 步 · 粘贴商品链接并识别',
  urlPlaceholder: '粘贴商品链接，如 https://shop.lululemon.com/en-ca/p/…',
  recognize: '识别',
  recognizing: 'Mochi 抓取中…',
  needUrl: '请先粘贴商品链接',
  recognizeError: '识别失败，请检查链接是否正确',
  blockedMsg: 'Mochi 被网站拦住了，稍等几分钟再重试吧',
  recognizePreviewTitle: '识别结果',
  regionUnknown: '区域未知',
  vpnWarning: '页面跳转到了其他域名，请检查代理区域',
  priceListHint: '勾选要监控的颜色（降价模式下尺码同价，按颜色看即可）',
  stockListHint: '勾选要监控的规格（颜色 × 尺码）',
  cachedNote: '使用最近一次识别结果，未重新抓取',
  modePriceDrop: '降价提醒',
  modeInStock: '有货提醒',
  // 表单
  save: '保存',
  cancel: '取消',
  needSku: '请至少勾选一个规格',
  // 卡片
  manualBadge: '手动',
  inStock: '有货',
  outOfStock: '无货',
  lastCheck: '上次检查',
  neverChecked: '尚未检查',
  skuCount: '个规格',
  openPage: '打开网页',
  edit: '编辑',
  delete: '删除',
  confirmDelete: '确定删除这个商品吗？',
  // 通知类
  notifRestockTitle: '有货啦！',
  notifPriceDropTitle: '降价啦！',
};
