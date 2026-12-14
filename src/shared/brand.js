// 品牌识别：根据商品 URL 域名判断品牌（新增站点时在此登记）
'use strict';

const BRANDS = [
  { re: /(^|\.)lululemon\.(com|ca)$/i, name: 'lululemon' },
  { re: /(^|\.)arcteryx\.com$/i, name: "Arc'teryx" },
  { re: /(^|\.)patagonia\.(ca|com)$/i, name: 'Patagonia' },
  { re: /(^|\.)houseofcb\.com$/i, name: 'House of CB' },
  { re: /(^|\.)ck\.com$/i, name: 'Calvin Klein' },
  { re: /(^|\.)amazon\.(com|ca|co\.uk)$/i, name: 'Amazon' },
];

// 返回品牌名；未登记站点回退为主域名首段（首字母大写）
function detectBrand(url) {
  if (!url) return null;
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
  for (const b of BRANDS) {
    if (b.re.test(host)) return b.name;
  }
  const first = host.split('.').find((s) => s && s !== 'www');
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : null;
}

module.exports = { detectBrand };
