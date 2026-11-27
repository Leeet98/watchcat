// WatchCat 前端入口（M3+M4：模式前置选择 + URL 识别 + 手动添加 + 卡片渲染）
'use strict';

(function () {
  const S = window.STRINGS;

  // ---------- 工具 ----------
  const $ = (sel) => document.querySelector(sel);
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function formatPrice(cents, currency) {
    if (cents === null || cents === undefined) return '—';
    const sym = { CAD: 'CA$', USD: 'US$', GBP: '£', EUR: '€' }[currency] || '$';
    return `${sym}${(cents / 100).toFixed(2)}`;
  }

  // ---------- 文案渲染 ----------
  document.querySelectorAll('[data-s]').forEach((n) => {
    n.textContent = S[n.getAttribute('data-s')] || '';
  });
  document.querySelectorAll('[data-s-placeholder]').forEach((n) => {
    n.placeholder = S[n.getAttribute('data-s-placeholder')] || '';
  });

  // ---------- 状态 ----------
  let summary = null;
  let lastRecog = null; // 最近一次识别结果（切模式时重渲染）

  // ---------- 提醒方式（第 1 步前置选择，商品级） ----------
  function getMode() {
    const checked = document.querySelector('input[name="monitor-mode"]:checked');
    return (checked && checked.value) || 'price_drop';
  }
  function syncModeUI() {
    const mode = getMode();
    $('#modal').classList.toggle('mode-price', mode === 'price_drop');
    // 若已有识别结果，按新模式重渲染规格列表
    if (lastRecog && !$('#recognize-result').querySelector('.recognize-loading')) {
      renderRecognizeResult($('#recognize-result'), lastRecog.data, lastRecog.url);
    }
  }
  document.querySelectorAll('input[name="monitor-mode"]').forEach((r) => {
    r.addEventListener('change', syncModeUI);
  });

  // ---------- 猫咪聚合状态 ----------
  function aggregateCat(products) {
    let sleeping = false;
    for (const p of products) {
      for (const s of p.skus || []) {
        if (s.state === 'alerting' && (!s.alert_until || s.alert_until > Date.now())) return 'alerting';
        if (s.state === 'sleeping') sleeping = true;
      }
    }
    return sleeping ? 'sleeping' : 'normal';
  }
  const CAT_VISUAL = {
    normal: { emoji: '🐈', text: S.catNormal },
    sleeping: { emoji: '😴', text: S.catSleeping },
    alerting: { emoji: '😸', text: S.catAlerting },
  };
  function updateCat(state) {
    const corner = $('#cat-corner');
    corner.querySelectorAll('.cat-zzz, .cat-bubble').forEach((n) => n.remove());
    const v = CAT_VISUAL[state] || CAT_VISUAL.normal;
    $('#cat-corner-emoji').textContent = v.emoji;
    $('#cat-corner-text').textContent = v.text;
    if (state === 'sleeping') {
      corner.appendChild(el('span', 'cat-zzz', 'z z Z'));
    } else if (state === 'alerting') {
      corner.appendChild(el('span', 'cat-bubble', '喵!'));
    }
  }

  // ---------- 渲染 ----------
  function render() {
    const products = (summary && summary.products) || [];
    $('#empty-state').classList.toggle('hidden', products.length > 0);
    $('#cards').classList.toggle('hidden', products.length === 0);

    const cards = $('#cards');
    cards.textContent = '';
    for (const p of products) cards.appendChild(buildCard(p));

    let next;
    if (summary && summary.checking) {
      next = S.checkingText;
    } else {
      next = summary && summary.next_check_at
        ? new Date(summary.next_check_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
        : '—';
    }
    $('#footer-next').textContent = `${S.footerNextCheck} ${next}`;
    $('#footer-summary').textContent = `${S.footerSummary} ${products.length} ${S.footerMonitors}`;

    updateCat(aggregateCat(products));
  }

  function buildCard(p) {
    const card = el('div', 'card');

    const head = el('div', 'card-head');
    const thumb = el('div', 'card-thumb');
    if (p.thumbnail_path) {
      const img = el('img');
      img.src = `/thumbnails/${p.thumbnail_path}`;
      thumb.appendChild(img);
    } else {
      thumb.textContent = '🐈';
    }
    const titleWrap = el('div');
    titleWrap.appendChild(el('div', 'card-title', p.name || '未命名商品'));
    const badges = el('div', 'card-badges');
    if (p.region_code || p.currency) {
      badges.appendChild(el('span', 'badge badge-region', regionLabel(p.region_code, p.currency)));
    }
    if (p.manual) badges.appendChild(el('span', 'badge badge-manual', S.manualBadge));
    badges.appendChild(el('span', `mode-chip ${p.monitor_mode === 'price_drop' ? 'price' : ''}`,
      p.monitor_mode === 'in_stock' ? S.modeInStock : S.modePriceDrop));
    titleWrap.appendChild(badges);
    head.append(thumb, titleWrap);
    card.appendChild(head);

    const skuWrap = el('div', 'card-skus');
    for (const s of p.skus || []) skuWrap.appendChild(buildSkuRow(s, p));
    card.appendChild(skuWrap);

    const foot = el('div', 'card-foot');
    const lastChecked = p.last_checked_at
      ? new Date(p.last_checked_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : S.neverChecked;
    foot.appendChild(el('span', null, `${S.lastCheck} ${lastChecked}`));
    foot.appendChild(el('span', 'spacer'));
    if (p.url) {
      const openBtn = el('button', 'btn btn-sm', S.openPage);
      openBtn.addEventListener('click', () => window.open(p.url, '_blank'));
      foot.appendChild(openBtn);
    }
    const delBtn = el('button', 'btn btn-sm btn-danger', S.delete);
    delBtn.addEventListener('click', async () => {
      if (!confirm(S.confirmDelete)) return;
      try {
        await fetch(`/api/products/${p.id}`, { method: 'DELETE' });
        refresh();
      } catch { /* 下轮轮询重试 */ }
    });
    foot.appendChild(delBtn);
    card.appendChild(foot);

    return card;
  }

  function buildSkuRow(s, p) {
    const row = el('div', 'sku-row');
    row.appendChild(el('span', 'sku-name', s.name || '默认规格'));
    if (p.monitor_mode === 'price_drop') {
      const price = el('span', 'sku-price');
      price.appendChild(document.createTextNode(formatPrice(s.current_price_cents, p.currency)));
      if (s.current_price_cents !== null && s.last_price_cents !== null && s.current_price_cents !== s.last_price_cents) {
        price.appendChild(el('span', s.current_price_cents < s.last_price_cents ? 'arrow-down' : 'arrow-up',
          s.current_price_cents < s.last_price_cents ? ' ↓' : ' ↑'));
      }
      row.appendChild(price);
    } else {
      row.appendChild(el('span', `stock-badge ${s.in_stock ? 'in' : 'out'}`, s.in_stock ? S.inStock : S.outOfStock));
      row.appendChild(el('span', null, formatPrice(s.current_price_cents, p.currency)));
    }
    return row;
  }

  function regionLabel(code, currency) {
    const names = { CA: '🇨🇦 加拿大区', US: '🇺🇸 美区', GB: '🇬🇧 英国区', CN: '🇨🇳 中国区' };
    const name = names[code] || (code ? `🌐 ${code}` : S.regionUnknown);
    return currency ? `${name} · ${currency}` : name;
  }

  // ---------- 轮询 ----------
  async function refresh() {
    try {
      const res = await fetch('/api/summary');
      if (!res.ok) throw new Error('bad status');
      summary = await res.json();
      $('#server-dot').className = 'dot ok';
      $('#server-status').textContent = S.serverOk;
      render();
    } catch {
      $('#server-dot').className = 'dot down';
      $('#server-status').textContent = S.serverDown;
    }
  }
  refresh();
  setInterval(refresh, 4000);

  // ---------- 弹窗 ----------
  const modal = $('#modal');
  function openModal(tab) {
    modal.classList.remove('hidden');
    switchTab(tab || 'url');
    syncModeUI();
    $('#url-input').focus();
  }
  function closeModal() {
    modal.classList.add('hidden');
    $('#m-error').textContent = '';
    $('#recognize-result').textContent = '';
    lastRecog = null;
    resetManualForm();
  }
  function switchTab(tab) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== tab));
  }
  $('#btn-add').addEventListener('click', () => openModal('url'));
  document.querySelector('[data-act="add"]').addEventListener('click', () => openModal('url'));
  $('#modal-close').addEventListener('click', closeModal);
  document.querySelectorAll('[data-act="close"]').forEach((b) => b.addEventListener('click', closeModal));
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

  // ---------- URL 识别 ----------
  $('#btn-recognize').addEventListener('click', async () => {
    const url = $('#url-input').value.trim();
    const box = $('#recognize-result');
    box.textContent = '';
    if (!url) {
      box.appendChild(el('div', 'recognize-error', S.needUrl));
      return;
    }
    box.appendChild(el('div', 'recognize-loading', '🐈 ' + S.recognizing));
    try {
      const res = await fetch('/api/recognize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      lastRecog = { data, url };
      renderRecognizeResult(box, data, url);
    } catch {
      box.textContent = '';
      box.appendChild(el('div', 'recognize-error', S.recognizeError));
    }
  });

  // 按当前提醒方式渲染识别结果：降价=按颜色（尺码同价）；有货=颜色×尺码
  function renderRecognizeResult(box, data, url) {
    box.textContent = '';
    if (!data.ok) {
      if (data.blocked) {
        box.appendChild(el('div', 'recognize-error', `😿 ${S.blockedMsg}（${data.reason}）`));
      } else {
        box.appendChild(el('div', 'recognize-error', `😿 ${data.error || S.recognizeError}`));
      }
      return;
    }

    const mode = getMode();
    const preview = el('div', 'recog-preview');
    const head = el('div', 'recog-head');
    const thumb = el('div', 'recog-thumb');
    if (data.thumbnail) {
      const img = el('img');
      img.src = `/thumbnails/${data.thumbnail}`;
      thumb.appendChild(img);
    } else {
      thumb.textContent = '🐈';
    }
    head.appendChild(thumb);
    const info = el('div');
    info.appendChild(el('div', 'recog-name', data.name || '（未识别到名称）'));
    const badges = el('div', 'card-badges');
    badges.appendChild(el('span', 'badge badge-region', regionLabel(data.region && data.region.code, data.region && data.region.currency)));
    if (data.redirected) badges.appendChild(el('span', 'badge badge-manual', `⚠️ ${S.vpnWarning}`));
    info.appendChild(badges);
    head.appendChild(info);
    preview.appendChild(head);

    if (data.cached) {
      preview.appendChild(el('div', 'recognize-note', `⚡ ${S.cachedNote}`));
    }
    if (data.warnings && data.warnings.length) {
      preview.appendChild(el('div', 'recognize-note', `⚠️ ${data.warnings.join('；')}`));
    }

    preview.appendChild(el('div', 'recognize-note', mode === 'price_drop' ? S.priceListHint : S.stockListHint));

    // 组装展示行（降价模式按颜色去重）
    let rows;
    if (mode === 'price_drop') {
      const byColor = new Map();
      for (const s of data.skus || []) {
        const color = s.color || s.name || '默认颜色';
        if (!byColor.has(color)) {
          byColor.set(color, {
            color,
            priceCents: s.priceCents,
            inStock: s.inStock ? 1 : 0,
            externalId: s.externalId || color,
          });
        } else if (s.inStock && !byColor.get(color).inStock) {
          byColor.get(color).inStock = 1; // 颜色下任一只码有货即可
        }
      }
      rows = [...byColor.values()].map((c) => ({ name: c.color, external_id: c.externalId, color: c.color, size: null, priceCents: c.priceCents, inStock: c.inStock }));
    } else {
      rows = (data.skus || []).map((s) => ({
        name: [s.color, s.size].filter(Boolean).join(' / ') || s.name || '默认规格',
        external_id: s.externalId,
        color: s.color,
        size: s.size,
        priceCents: s.priceCents,
        inStock: s.inStock,
      }));
    }

    const rowEls = [];
    for (const r of rows) {
      const row = el('div', 'recog-row');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = true;
      row.appendChild(cb);
      row.appendChild(el('span', 'sku-name', r.name));
      if (mode === 'price_drop') {
        row.appendChild(el('span', null, formatPrice(r.priceCents, data.region && data.region.currency)));
      } else {
        row.appendChild(el('span', `stock-badge ${r.inStock ? 'in' : 'out'}`, r.inStock ? S.inStock : S.outOfStock));
        row.appendChild(el('span', null, formatPrice(r.priceCents, data.region && data.region.currency)));
      }
      preview.appendChild(row);
      rowEls.push({ row, cb, r });
    }

    const actions = el('div', 'recog-actions');
    const saveBtn = el('button', 'btn btn-primary', S.save);
    saveBtn.addEventListener('click', async () => {
      const picked = rowEls.filter((x) => x.cb.checked).map((x) => ({
        external_id: x.r.external_id,
        color: x.r.color,
        size: x.r.size,
        price: x.r.priceCents !== null && x.r.priceCents !== undefined ? x.r.priceCents / 100 : null,
        in_stock: x.r.inStock ? 1 : 0,
      }));
      if (picked.length === 0) {
        box.insertBefore(el('div', 'recognize-error', S.needSku), preview);
        return;
      }
      try {
        const res = await fetch('/api/products', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: data.name || url,
            url,
            manual: 0,
            adapter: data.adapter,
            region_code: data.region ? data.region.code : null,
            currency: data.region ? data.region.currency : null,
            thumbnail_path: data.thumbnail,
            monitor_mode: mode,
            skus: picked,
          }),
        });
        const r2 = await res.json();
        if (!res.ok) {
          box.insertBefore(el('div', 'recognize-error', r2.error || S.recognizeError), preview);
          return;
        }
        closeModal();
        refresh();
      } catch {
        box.insertBefore(el('div', 'recognize-error', S.recognizeError), preview);
      }
    });
    const cancelBtn = el('button', 'btn', S.cancel);
    cancelBtn.addEventListener('click', () => { box.textContent = ''; lastRecog = null; });
    actions.append(saveBtn, cancelBtn);
    preview.appendChild(actions);
    box.appendChild(preview);
  }

  // ---------- 手动添加表单 ----------
  const skuList = $('#m-skus');
  function makeSkuRow() {
    const row = el('div', 'sku-form-row');
    const color = el('input', 'sku-color'); color.type = 'text'; color.placeholder = S.fColorPlaceholder;
    const size = el('input', 'sku-size'); size.type = 'text'; size.placeholder = S.fSizePlaceholder;
    const price = el('input', 'sku-price'); price.type = 'text'; price.placeholder = S.fPrice;
    const stockWrap = el('label', 'f-instock');
    const stock = el('input', 'sku-stock'); stock.type = 'checkbox'; stock.checked = true;
    stockWrap.append(stock, document.createTextNode(S.fInStock));
    const rm = el('button', 'btn-remove', '×'); rm.type = 'button';
    rm.addEventListener('click', () => row.remove());
    row.append(color, size, price, stockWrap, rm);
    return row;
  }
  function resetManualForm() {
    $('#m-name').value = '';
    $('#m-url').value = '';
    skuList.textContent = '';
    skuList.appendChild(makeSkuRow());
  }
  $('#btn-add-sku').addEventListener('click', () => skuList.appendChild(makeSkuRow()));
  resetManualForm();

  $('#m-save').addEventListener('click', async () => {
    const errBox = $('#m-error');
    errBox.textContent = '';
    const name = $('#m-name').value.trim();
    if (!name) { errBox.textContent = S.needName; return; }
    const mode = getMode();
    const skus = [];
    for (const row of skuList.querySelectorAll('.sku-form-row')) {
      const color = row.querySelector('.sku-color').value.trim();
      const size = row.querySelector('.sku-size').value.trim();
      const priceText = row.querySelector('.sku-price').value.trim();
      const inStock = row.querySelector('.sku-stock').checked;
      if (!color && !size) continue; // 空行跳过
      let price = null;
      if (priceText) {
        price = Number(priceText);
        if (!Number.isFinite(price) || price < 0) { errBox.textContent = S.priceInvalid; return; }
      }
      skus.push({ color, size, price, in_stock: inStock });
    }
    if (skus.length === 0) { errBox.textContent = S.needSku; return; }
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, url: $('#m-url').value.trim(), skus, monitor_mode: mode }),
      });
      const data = await res.json();
      if (!res.ok) { errBox.textContent = data.error || '保存失败'; return; }
      closeModal();
      refresh();
    } catch {
      errBox.textContent = '保存失败，请检查服务是否运行';
    }
  });

  // ---------- 立即检查 ----------
  $('#btn-check-now').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/check-now', { method: 'POST' });
      const d = await res.json();
      $('#footer-next').textContent = `${S.footerNextCheck} ${d.running ? S.checkNowBusy : S.checkNowStart}`;
      setTimeout(refresh, 2500);
    } catch { /* 服务离线时轮询会提示 */ }
  });

  // ---------- 猫咪角落（点击安抚 Mochi = 确认提醒） ----------
  $('#cat-corner').addEventListener('click', async () => {
    try {
      await fetch('/api/ack-alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      refresh();
    } catch { /* 忽略 */ }
  });
})();
