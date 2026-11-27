// 通知：macOS 系统通知（osascript）+ meow 声音（afplay）+ Bark 手机推送
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const config = require('./config');

const ROOT = path.join(__dirname, '..');
const MEOW_PATH = path.join(ROOT, 'assets', 'sounds', 'meow.wav');

// 测试环境抑制真实通知/声音（集成测试用）
const TEST_MODE = process.env.WATCHCAT_NO_NOTIFY === '1';

function notifyLocal(title, body) {
  return new Promise((resolve) => {
    if (TEST_MODE) return resolve();
    if (!config.getSettings().notify_enabled) return resolve();
    execFile(
      '/usr/bin/osascript',
      ['-e', `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}`],
      () => resolve() // 通知失败不影响流程
    );
  });
}

function playMeow() {
  if (TEST_MODE) return;
  if (!config.getSettings().sound_enabled) return;
  if (!fs.existsSync(MEOW_PATH)) return;
  execFile('/usr/bin/afplay', [MEOW_PATH], () => {});
}

// 返回 true/false 供「测试推送」反馈结果
async function pushBark(title, body) {
  const key = config.getSettings().bark_key;
  if (!key || TEST_MODE) return false;
  try {
    const url = `https://api.day.app/${encodeURIComponent(key)}/${encodeURIComponent(title)}/${encodeURIComponent(body)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    return res.ok;
  } catch (e) {
    console.log('Bark 推送失败（静默降级）:', e.message);
    return false;
  }
}

// 统一触发：系统通知 + meow + Bark（各渠道失败互不影响）
async function fire({ title, body }) {
  if (TEST_MODE) {
    console.log('[测试] 通知:', title, '|', body);
    return;
  }
  await notifyLocal(title, body);
  playMeow();
  await pushBark(title, body);
}

module.exports = { fire, notifyLocal, playMeow, pushBark };
