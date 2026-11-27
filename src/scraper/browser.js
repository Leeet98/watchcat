// 浏览器管理：以「纯真 Chrome」方式启动（无任何自动化标记），通过 CDP 连接控制
// 原因：Playwright 默认启动方式带 --enable-automation 等标记，被 Akamai 等反爬识别（实测 lululemon 拦截）
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');
const config = require('../config');

const ROOT = path.join(__dirname, '..', '..');
// v2：早期版本未加窗口偏移参数，可能产生可见窗口的残留实例；换新目录与旧实例彻底切割
const USER_DATA_DIR = path.join(ROOT, 'data', 'browser-data-v2');
const CHROME_APP = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

let browserPromise = null;

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Chrome 启动后会在 user-data-dir 下写 DevToolsActivePort 文件（第一行端口、第二行 ws 路径）
async function readDevToolsPort(portFile) {
  for (let i = 0; i < 150; i++) {
    try {
      const content = fs.readFileSync(portFile, 'utf8').trim();
      const port = content.split('\n')[0];
      if (port) return Number(port);
    } catch { /* 还没写好，继续等 */ }
    await delay(100);
  }
  throw new Error('Chrome 启动超时');
}

async function launchChrome() {
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  const portFile = path.join(USER_DATA_DIR, 'DevToolsActivePort');

  // 1) 优先复用已存活的实例（Chrome 单实例机制：同目录第二次启动会秒退，所以不能重复 spawn）
  try {
    const content = fs.readFileSync(portFile, 'utf8').trim();
    const port = Number(content.split('\n')[0]);
    if (port) {
      const existing = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      return existing; // 复用成功（cookie 会话也保留）
    }
  } catch { /* 无存活实例，走新建流程 */ }

  // 2) 新建：先清目录（若目录被残留实例的旧锁占用，新建会被秒退），再 spawn
  fs.rmSync(USER_DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(USER_DATA_DIR, '.watchcat-marker'), String(Date.now()));

  const settings = config.getSettings();
  const args = [
    `--user-data-dir=${USER_DATA_DIR}`,
    '--remote-debugging-port=0', // 随机端口，读取 DevToolsActivePort 获取
    '--no-first-run',
    '--no-default-browser-check',
    // 关键：不用 --headless（headless 被 Akamai 识别，实测拦截）；
    // --no-startup-window 只挡初始窗口，新标签页仍会冒窗 →
    // 再把窗口挪到屏幕外（-32000,-32000），进程等同真实浏览器且全程不可见
    '--no-startup-window',
    '--window-size=800,600',
    '--window-position=-32000,-32000',
    // 抑制各种弹窗/气泡（后台监控时绝不允许打扰用户）
    '--noerrdialogs',
    '--disable-session-crashed-bubble',
    '--disable-infobars',
    '--hide-crash-restore-bubble',
  ];
  // 调试模式（设置里开启）时恢复正常窗口位置，便于人工观察
  if (settings.headful_debug) {
    args.splice(args.indexOf('--window-position=-32000,-32000'), 1, '--window-position=100,100');
  }

  const proc = spawn(CHROME_APP, args, { stdio: 'ignore', detached: true });
  proc.unref(); // 不阻塞进程退出

  const port = await readDevToolsPort(portFile);
  return chromium.connectOverCDP(`http://127.0.0.1:${port}`);
}

function getBrowser() {
  if (!browserPromise) browserPromise = launchChrome();
  return browserPromise;
}

// 每次操作创建独立隐身上下文（cookie 不共享）
// 实测结论：共享会话连续访问会被 Akamai 拦截；独立隐身会话 3/3 通过
// 目标站商品页无需登录，独立会话没有代价；持久默认上下文保留给未来登录场景
async function newSession({ allowImages = true } = {}) {
  let browser;
  let context;
  let page;
  try {
    browser = await getBrowser();
    context = await browser.newContext();
    page = await context.newPage();
  } catch {
    // 浏览器进程已死/连接失效 → 重置缓存，重新启动 Chrome 再试一次
    browserPromise = null;
    browser = await getBrowser();
    context = await browser.newContext();
    page = await context.newPage();
  }
  if (!allowImages) {
    await page.route('**/*', (route) => {
      const type = route.request().resourceType();
      if (['image', 'font', 'media'].includes(type)) return route.abort();
      return route.continue();
    });
  }
  return { context, page };
}

// 服务被终止时优雅关闭浏览器，避免下次启动出现「Chrome 未正常关闭」恢复气泡
async function shutdown() {
  try {
    if (browserPromise) {
      const b = await browserPromise;
      await b.close().catch(() => {});
    }
  } catch { /* 忽略 */ }
}
process.once('SIGTERM', () => shutdown().then(() => process.exit(0)));
process.once('SIGINT', () => shutdown().then(() => process.exit(0)));

module.exports = { getBrowser, newSession };
