// 浏览器管理：驱动本机 Chrome（已实测可用，见 docs/02-技术方案.md）
'use strict';

const path = require('path');
const { chromium } = require('playwright');
const config = require('../config');

const ROOT = path.join(__dirname, '..', '..');
const USER_DATA_DIR = path.join(ROOT, 'data', 'browser-data');

// headless 模式默认 UA 带 "HeadlessChrome" 标记（Akamai 一看就拦），必须伪装成正常 Chrome
// 注意：Chrome 大版本更新后记得同步这里（当前 157）
const REAL_CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';

let contextPromise = null;

// 单持久化上下文：cookie 跨检查累积（最诚实的指纹）
function getContext() {
  if (contextPromise) return contextPromise;
  contextPromise = (async () => {
    const settings = config.getSettings();
    const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
      channel: 'chrome',
      headless: !settings.headful_debug, // 调试模式可在设置里打开（显示窗口）
      userAgent: REAL_CHROME_UA,
      viewport: { width: 1280, height: 800 },
      locale: 'en-US', // v1 固定 en-US（目标站均为英文站；区域由 IP/VPN 决定）
      args: ['--disable-blink-features=AutomationControlled'],
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });
    return context;
  })();
  return contextPromise;
}

// 打开页面
// allowImages: true = 识别用（放行图片，要抓缩略图）；false = 监控检查用（屏蔽图片/字体/媒体提速）
async function newPage({ allowImages = true } = {}) {
  const context = await getContext();
  const page = await context.newPage();
  if (!allowImages) {
    await page.route('**/*', (route) => {
      const type = route.request().resourceType();
      if (['image', 'font', 'media'].includes(type)) return route.abort();
      return route.continue();
    });
  }
  return page;
}

module.exports = { getContext, newPage };
