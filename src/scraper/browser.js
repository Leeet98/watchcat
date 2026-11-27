// 浏览器管理：以「纯真 Chrome」方式启动（无任何自动化标记），通过 CDP 连接控制
// 原因：Playwright 默认启动方式带 --enable-automation 等标记，被 Akamai 等反爬识别（实测 lululemon 拦截）
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');
const config = require('../config');

const ROOT = path.join(__dirname, '..', '..');
const USER_DATA_DIR = path.join(ROOT, 'data', 'browser-data');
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
    '--window-size=1280,800',
    // 关键：不用 --headless（headless 被 Akamai 识别，实测拦截），
    // 改用 --no-startup-window：进程等同真实浏览器（无自动化痕迹）但不弹窗口
    // 调试模式（设置里开启）时去掉该参数，即可看到浏览器窗口
  ];
  if (!settings.headful_debug) args.push('--no-startup-window');

  const proc = spawn(CHROME_APP, args, { stdio: 'ignore', detached: true });
  proc.unref(); // 不阻塞进程退出

  const port = await readDevToolsPort(portFile);
  return chromium.connectOverCDP(`http://127.0.0.1:${port}`);
}

function getBrowser() {
  if (!browserPromise) browserPromise = launchChrome();
  return browserPromise;
}

// 默认持久化上下文（cookie 跨检查累积）
async function getContext() {
  const browser = await getBrowser();
  return browser.contexts()[0];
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

module.exports = { getBrowser, getContext, newPage };
