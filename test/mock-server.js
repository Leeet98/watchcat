// Mock 商品站：可切换内嵌状态（价格/库存）的假商品页，用于确定性复现监控触发
// 用法: node test/mock-server.js [port=3111]
// 状态读写: GET /admin/state | POST /admin/state {colors:{Black:{price:148,sizes:{M:true,L:false}}}}
'use strict';

const http = require('http');

const PORT = Number(process.argv[2] || 3111);

let state = {
  name: 'Mock 卫衣',
  colors: {
    Black: { price: 148, sizes: { M: true, L: true } },
    White: { price: 148, sizes: { M: true, L: false } },
  },
};

function buildPage() {
  const variants = [];
  let idx = 1;
  for (const [color, c] of Object.entries(state.colors)) {
    for (const [size, inStock] of Object.entries(c.sizes)) {
      variants.push({
        '@type': 'Product',
        name: `${state.name} - ${color} - ${size}`,
        color,
        size,
        sku: `mock-${idx++}`,
        offers: {
          '@type': 'Offer',
          price: String(c.price),
          priceCurrency: 'CAD',
          availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        },
      });
    }
  }
  const jsonLd = {
    '@context': 'https://schema.org/',
    '@type': 'ProductGroup',
    name: state.name,
    image: '',
    hasVariant: variants,
  };
  return `<!DOCTYPE html><html><head><title>${state.name}</title>
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head>
<body><h1>${state.name}</h1></body></html>`;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/admin/state') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          state = JSON.parse(body);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch {
          res.writeHead(400);
          res.end(JSON.stringify({ error: 'bad json' }));
        }
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(state));
    return;
  }
  if (url.pathname.startsWith('/p/')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(buildPage());
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock 商品站: http://127.0.0.1:${PORT}/p/mock1`);
});
