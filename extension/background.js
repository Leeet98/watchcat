// WatchCat 助手：长轮询领取抓取任务，在最小化窗口的后台标签页执行并回传数据
// MV3 后台脚本会被 Chrome 回收 → 用「长轮询 fetch 保持活跃 + alarm 定时唤醒兜底」
'use strict';

const SERVER = 'http://127.0.0.1:3000';
const WAIT_PATH = '/api/ext/wait';

let scraperWindowId = null;
let running = false;

// 专用最小化窗口（用户无感；标签页都开在这里）
async function getScraperWindow() {
  if (scraperWindowId !== null) {
    try {
      await chrome.windows.get(scraperWindowId);
      return scraperWindowId;
    } catch { /* 窗口被关闭了 */ }
  }
  const win = await chrome.windows.create({ state: 'minimized', focused: false });
  scraperWindowId = win.id;
  return win.id;
}

// 在页面上下文提取数据
function extractPage() {
  const ld = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try { ld.push(JSON.parse(s.textContent)); } catch { /* 坏 JSON 忽略 */ }
  });
  const og = {};
  document.querySelectorAll('meta[property^="og:"]').forEach((m) => {
    og[m.getAttribute('property')] = m.getAttribute('content');
  });
  return { ld, og, title: document.title };
}

// 在页面上下文抓取缩略图（带真实会话 cookie，绕过图片 CDN 的访问限制）
async function fetchImage(url) {
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size > 2 * 1024 * 1024) return null;
    return await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => resolve(null);
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function runJob(job) {
  let data = { finalUrl: job.url, ld: [], og: {}, title: '', imageData: null, error: null };
  try {
    const winId = await getScraperWindow();
    const tab = await chrome.tabs.create({ url: job.url, windowId: winId, active: false });
    // 等待页面加载完成（60 秒兜底）
    await new Promise((resolve) => {
      const listener = (tabId, info) => {
        if (tabId === tab.id && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(resolve, 60000);
    });
    await new Promise((r) => setTimeout(r, 4000)); // 等客户端注入的 JSON-LD
    const r = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractPage });
    data = { ...data, ...(r[0] && r[0].result) };
    data.finalUrl = (tab.url && tab.url.startsWith('http')) ? tab.url : job.url;
    if (job.allowImages && data.og && data.og['og:image']) {
      const img = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: fetchImage,
        args: [data.og['og:image']],
      });
      data.imageData = (img && img[0] && img[0].result) || null;
    }
    await chrome.tabs.remove(tab.id).catch(() => {});
  } catch (e) {
    data.error = String(e.message || e);
  }
  try {
    await fetch(`${SERVER}/api/ext/result`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: job.jobId, data }),
    });
  } catch { /* 服务未启动 */ }
}

// 长轮询主循环：fetch 挂起期间保持后台活跃；任务到达即时领取
// 每次 fetch 带 30 秒超时（服务重启/挂起时也能恢复，不会永久卡住）
async function loop() {
  if (running) return;
  running = true;
  while (true) {
    try {
      const res = await fetch(`${SERVER}${WAIT_PATH}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(30000),
      });
      if (res.status === 200) {
        const job = await res.json();
        await runJob(job);
      }
    } catch { /* 服务未启动/重启中，歇几秒再试 */ }
    await new Promise((r) => setTimeout(r, 3000));
  }
}

// 兜底唤醒：后台被 Chrome 回收后由 alarm 拉起（每分钟检查）
try {
  chrome.alarms.create('keepalive', { periodInMinutes: 1 });
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === 'keepalive') loop();
  });
} catch { /* alarms 不可用则忽略 */ }

chrome.runtime.onInstalled.addListener(loop);
chrome.runtime.onStartup.addListener(loop);
loop();
