// WatchCat 助手：长轮询领取抓取任务，在最小化窗口的后台标签页执行并回传数据
// MV3 后台脚本会被 Chrome 回收 → 用「长轮询 fetch 保持活跃 + alarm 定时唤醒兜底」
'use strict';

const SERVER = 'http://127.0.0.1:3000';
const WAIT_PATH = '/api/ext/wait';

// 启动标记（排查重复实例：服务端日志会出现多行启动记录）
try {
  fetch(`${SERVER}/api/ext/log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ msg: `助手启动 v0.2.0 · ${new Date().toLocaleTimeString('zh-CN')}` }),
  }).catch(() => {});
} catch { /* 忽略 */ }

let scraperWindowId = null;
let running = false;

// 进度日志回传服务端（诊断用）
function log(msg) {
  try {
    fetch(`${SERVER}/api/ext/log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msg: String(msg).slice(0, 300) }),
    }).catch(() => {});
  } catch { /* 忽略 */ }
}

// 抓取窗口策略：
// 1) 优先用用户当前未最小化的普通窗口（后台标签页全速渲染、不抢焦点；
//    最小化窗口会被 Chrome 严重降速，实测页面加载 >3 分钟导致任务超时）
// 2) 没有普通窗口时，复用/创建一个专用窗口（id 存 storage，重启后不重复建）
// 返回值带 own: true 表示是专用窗口（任务结束后要整个关掉，避免窗口堆积）
async function getScraperWindow() {
  try {
    const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
    const normal = wins.find((w) => !w.minimized);
    if (normal && normal.id) return { id: normal.id, own: false };
  } catch { /* 忽略 */ }

  // 复用之前建的专用窗口（id 持久化在 storage，扩展后台重启后仍有效）
  try {
    const stored = await chrome.storage.local.get('scraperWindowId');
    const wid = stored.scraperWindowId;
    if (wid !== undefined) {
      try {
        await chrome.windows.get(wid);
        return { id: wid, own: true };
      } catch { /* 窗口已被关掉 */ }
    }
  } catch { /* 忽略 */ }

  const win = await chrome.windows.create({ state: 'minimized', focused: false });
  try { await chrome.storage.local.set({ scraperWindowId: win.id }); } catch { /* 忽略 */ }
  return { id: win.id, own: true };
}

// 清理遗留空窗口：只关「所有标签页都是空白/新标签页」且「未聚焦」的窗口
// （不依赖 minimized 标志——Chrome 有时不返回该字段；也绝不碰用户正在看的窗口）
async function cleanupOrphanWindows() {
  try {
    const wins = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
    for (const w of wins) {
      if (!w.id || w.focused) continue;
      const tabs = w.tabs || [];
      if (tabs.length === 0) continue;
      const allBlank = tabs.every((t) => {
        const u = String(t.url || t.pendingUrl || '');
        return u === '' || u === 'about:blank' || u.startsWith('chrome://newtab');
      });
      if (allBlank) {
        await chrome.windows.remove(w.id).catch(() => {});
      }
    }
  } catch { /* 忽略 */ }
}
cleanupOrphanWindows();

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
  const h1 = document.querySelector('h1');
  return { ld, og, h1: h1 ? h1.textContent.trim() : '', title: document.title };
}

// 选购按钮状态（诊断：对比数据层 availability 与实际可购性）
function extractPicker() {
  const sel = 'button, [role="button"], [aria-label*="size" i], [data-testid*="size" i]';
  const btns = [...document.querySelectorAll(sel)]
    .map((b) => ({
      tag: b.tagName,
      t: (b.textContent || '').trim().slice(0, 12),
      disabled: Boolean(b.disabled),
      ariaDisabled: b.getAttribute('aria-disabled'),
      ariaLabel: (b.getAttribute('aria-label') || '').slice(0, 70),
      testid: (b.getAttribute('data-testid') || '').slice(0, 70),
      cls: String(b.className || '').slice(0, 70),
    }))
    .filter((x) => x.t || x.ariaLabel || x.testid)
    .slice(0, 80);
  const colors = [...document.querySelectorAll(
    '[aria-label*="colour" i], [aria-label*="color" i], [data-testid*="color" i], [data-testid*="swatch" i], [data-testid*="colour" i]'
  )].slice(0, 12).map((e) => ({
    label: (e.getAttribute('aria-label') || e.getAttribute('data-testid') || '').slice(0, 70),
    pressed: e.getAttribute('aria-pressed'),
    cls: String(e.className || '').slice(0, 70),
  }));
  return { btns, colors };
}

async function runJob(job) {
  let data = { finalUrl: job.url, ld: [], og: {}, title: '', error: null };
  let winInfo = null;
  let tabId = null;
  // 诊断任务：列出所有窗口与标签页
  if (job.listWindows) {
    try {
      const wins = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
      data.windows = wins.map((w) => ({
        id: w.id,
        minimized: w.minimized,
        focused: w.focused,
        tabs: (w.tabs || []).map((t) => ({
          id: t.id,
          url: String(t.url || t.pendingUrl || '').slice(0, 120),
          title: String(t.title || '').slice(0, 60),
          active: t.active,
        })),
      }));
    } catch (e) {
      data.error = String(e.message || e);
    }
    await fetch(`${SERVER}/api/ext/result`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: job.jobId, data }),
    }).catch(() => {});
    return;
  }
  try {
    log(`任务开始 ${job.jobId} → ${job.url.slice(0, 80)}`);
    winInfo = await getScraperWindow();
    log('窗口就绪: ' + winInfo.id + (winInfo.own ? '（专用）' : '（用户窗口）'));
    const tab = await chrome.tabs.create({ url: job.url, windowId: winInfo.id, active: false });
    tabId = tab.id;
    log('标签页已创建: ' + tab.id);
    // 等待数据就绪：每 3 秒探测（chrome.tabs.get + executeScript 都是活跃事件，
    // 防 Chrome 回收后台；不等整页完全加载，JSON-LD 一出现就提取，平均更快）
    let preExtracted = null;
    await new Promise((resolve) => {
      const started = Date.now();
      let completeAt = null;
      const check = async () => {
        let ready = false;
        try {
          const t = await chrome.tabs.get(tab.id);
          if (t.status === 'complete' && completeAt === null) completeAt = Date.now();
        } catch { return resolve(); }
        // 轮询探测 JSON-LD（complete 前后都探：部分页面数据注入比 complete 晚）
        // 支持嵌套数组（部分站点 JSON-LD 是 [{...}] 形式）
        try {
          const r = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractPage });
          const d = r[0] && r[0].result;
          const hasProduct = (ld) => {
            for (const x of ld || []) {
              if (Array.isArray(x)) { if (hasProduct(x)) return true; continue; }
              if (x && ['Product', 'ProductGroup', 'ProductModel'].includes(x['@type'])) return true;
            }
            return false;
          };
          if (d && hasProduct(d.ld)) {
            ready = true;
            preExtracted = d;
          }
        } catch { /* 页面尚未就绪 */ }
        if (ready) return resolve();
        const now = Date.now();
        if (completeAt !== null && now - completeAt > 15000) return resolve(); // complete 后再等 15 秒
        if (now - started > 60000) return resolve(); // 总时长 60 秒兜底
        setTimeout(check, 3000);
      };
      check();
    });
    log('数据就绪');
    if (!preExtracted) {
      await new Promise((r) => setTimeout(r, 2000)); // 兜底：数据未提前拿到时再等一下
      const r = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractPage });
      preExtracted = r[0] && r[0].result;
    }
    log('页面数据已提取');
    data = { ...data, ...preExtracted };
    // Patagonia（Demandware）：额外抓取变体属性接口 HTML（含尺码×颜色库存矩阵）
    // 轮询重试：购买区组件（data-attributes-url）渲染晚于 JSON-LD，需要等它出现
    try {
      const host = new URL(data.finalUrl || job.url).hostname;
      if (/(^|\.)patagonia\.(ca|com)$/.test(host)) {
        const started = Date.now();
        while (Date.now() - started < 20000) {
          const pr = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: async () => {
              const el = document.querySelector('[data-attributes-url]');
              if (!el) return null;
              try {
                const res = await fetch(el.getAttribute('data-attributes-url'), { credentials: 'include' });
                return res.ok ? await res.text() : null;
              } catch { return null; }
            },
          });
          const html = (pr[0] && pr[0].result) || null;
          if (html && html.length > 1000) {
            data.attributesHtml = html;
            break;
          }
          await new Promise((r) => setTimeout(r, 2500));
        }
        log('Patagonia 属性接口: ' + (data.attributesHtml ? data.attributesHtml.length + ' 字符' : 'null'));
      }
    } catch { /* 忽略 */ }
    if (job.picker) {
      // 第二遍探测：选购按钮是 JS 渲染的，比 JSON-LD 出现晚 → 轮询等它出现（最多 20 秒）
      await new Promise((resolve) => {
        const started = Date.now();
        const check = async () => {
          try {
            const pr = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractPicker });
            const d = pr[0] && pr[0].result;
            if (d && (d.btns || []).length > 0) {
              data.picker = d;
              return resolve();
            }
          } catch { /* 页面未就绪 */ }
          if (Date.now() - started > 20000) return resolve();
          setTimeout(check, 3000);
        };
        check();
      });
    }
    data.finalUrl = (tab.url && tab.url.startsWith('http')) ? tab.url : job.url;
    // 缩略图：由服务端根据 og:image URL 直接下载（页面内 fetch 会被 CORS 拦，实测服务端直连可行）
  } catch (e) {
    log('任务出错: ' + String(e && e.message || e));
    data.error = String(e.message || e);
  } finally {
    // 清理：关掉标签页；如果是我们自己的专用窗口，整个窗口一并关掉（避免窗口堆积）
    if (tabId !== null) await chrome.tabs.remove(tabId).catch(() => {});
    if (winInfo && winInfo.own) {
      await chrome.windows.remove(winInfo.id).catch(() => {});
      try { await chrome.storage.local.remove('scraperWindowId'); } catch { /* 忽略 */ }
    }
    // 每个任务结束后顺带清理遗留空白窗口（双保险，防止任何情况下堆积）
    cleanupOrphanWindows();
    log('标签页已关闭');
  }
  try {
    await fetch(`${SERVER}/api/ext/result`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: job.jobId, data }),
    });
    log('结果已回传');
  } catch (e) {
    log('结果回传失败: ' + String(e && e.message || e));
  }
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
