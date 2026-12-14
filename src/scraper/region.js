// 区域/货币识别（规则见 docs/01-需求.md：绝不改写 URL，只识别）
'use strict';

// 主机名 → 区域默认值；最终 URL 覆盖粘贴 URL 的回退
const HOST_REGION = {
  'shop.lululemon.com': { code: 'CA', currency: 'CAD' },
  'lululemon.ca': { code: 'CA', currency: 'CAD' },
  'app.houseofcb.com': { code: 'GB', currency: 'GBP' },
  'houseofcb.com': { code: 'GB', currency: 'GBP' },
  'ck.com': { code: 'US', currency: 'USD' },
  'arcteryx.com': { code: 'CA', currency: 'CAD' },
  'www.arcteryx.com': { code: 'CA', currency: 'CAD' },
  'patagonia.ca': { code: 'CA', currency: 'CAD' },
  'patagonia.com': { code: 'US', currency: 'USD' },
  'amazon.ca': { code: 'CA', currency: 'CAD' },
  'amazon.com': { code: 'US', currency: 'USD' },
  'amazon.co.uk': { code: 'GB', currency: 'GBP' },
};

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// pastedUrl：用户粘贴的原 URL；finalUrl：页面加载后的实际 URL（跟随网站自身跳转）
// pageCurrency：页面 JSON-LD 里的 priceCurrency（权威，优先于主机名默认）
function detectRegion(pastedUrl, finalUrl, pageCurrency) {
  const pastedHost = hostOf(pastedUrl);
  const finalHost = hostOf(finalUrl);
  const base = HOST_REGION[finalHost] || HOST_REGION[pastedHost] || null;
  const region = base ? { ...base } : { code: null, currency: null };
  if (pageCurrency) region.currency = pageCurrency;
  return {
    region,
    redirected: Boolean(pastedHost && finalHost && pastedHost !== finalHost),
    pastedHost,
    finalHost,
  };
}

module.exports = { HOST_REGION, hostOf, detectRegion };
