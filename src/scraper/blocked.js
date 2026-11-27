// 反爬拦截检测（验证码 / Access Denied 常见标记）
'use strict';

// 纯数据版（扩展通道用：只有标题与最终 URL）
function blockedFromRaw({ title, finalUrl }) {
  const t = String(title || '').toLowerCase();
  const u = String(finalUrl || '');
  if (/robot check|access denied|attention required|unusual traffic/i.test(t)) {
    return { blocked: true, reason: '反爬拦截' };
  }
  if (/captcha/i.test(u)) {
    return { blocked: true, reason: '验证码' };
  }
  return { blocked: false };
}

async function detectBlocked(page) {
  try {
    const title = ((await page.title()) || '').toLowerCase();
    const url = page.url();
    if (await page.$('#captchacharacters')) {
      return { blocked: true, reason: '验证码' };
    }
    if (await page.$('form#captcha-form')) {
      return { blocked: true, reason: '验证码' };
    }
    if (/robot check|access denied|attention required|unusual traffic/i.test(title)) {
      return { blocked: true, reason: '反爬拦截' };
    }
    if (/captcha/i.test(url)) {
      return { blocked: true, reason: '验证码' };
    }
    return { blocked: false };
  } catch {
    return { blocked: false };
  }
}

module.exports = { detectBlocked, blockedFromRaw };
