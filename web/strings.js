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
  // 服务状态
  serverOk: '服务运行中',
  serverDown: '服务未连接',
  // 猫咪
  catNormal: 'Mochi 待命中',
  catSleeping: 'Mochi 睡觉中 zzZ',
  catAlerting: 'Mochi 醒啦！喵！',
  // 添加监控弹窗
  addTitle: '添加监控',
  tabUrl: 'URL 识别',
  tabManual: '手动添加',
  urlPlaceholder: '粘贴商品链接，如 https://shop.lululemon.com/en-ca/p/…',
  urlHint: '粘贴后点击「识别」，Mochi 会去抓取商品名称、缩略图和全部规格',
  recognize: '识别',
  recognizing: 'Mochi 抓取中…',
  needUrl: '请先粘贴商品链接',
  recognizeError: '识别失败，请检查链接是否正确',
  blockedMsg: 'Mochi 被网站拦住了，暂时抓不到。试试「手动添加」吧',
  recognizePreviewTitle: '识别结果',
  regionUnknown: '区域未知',
  vpnWarning: '页面跳转到了其他域名，请检查代理区域',
  skuSelectHint: '勾选要监控的规格（默认全选）',
  fName: '商品名称',
  fNamePlaceholder: '如 Scuba Evolve 全拉链连帽衫',
  fUrl: '商品链接（可选）',
  fUrlPlaceholder: '粘贴商品页面链接，方便「打开网页」',
  fColor: '颜色',
  fColorPlaceholder: '如 黑色',
  fSize: '尺码',
  fSizePlaceholder: '如 M',
  fPrice: '价格',
  fInStock: '有货',
  fMode: '提醒方式',
  modePriceDrop: '降价提醒',
  modeInStock: '有货提醒',
  addSku: '＋ 添加规格',
  save: '保存',
  cancel: '取消',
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
  // 表单校验
  needName: '请填写商品名称',
  needSku: '请至少添加一个规格',
  priceInvalid: '价格格式不对，示例：128 或 128.00',
  // 通知类（M5 起使用）
  notifRestockTitle: '有货啦！',
  notifPriceDropTitle: '降价啦！',
};
