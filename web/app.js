// WatchCat 前端入口（M2：手动增删商品 + 卡片渲染 + 猫咪聚合状态）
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
    const v = CAT_VISUAL[state] || CAT_VISUAL.normal;
    $('#cat-corner-emoji').textContent = v.emoji;
    $('#cat-corner-text').textContent = v.text;
  }

  // ---------- 渲染 ----------
  function render() {
    const products = (summary && summary.products) || [];
    $('#empty-state').classList.toggle('hidden', products.length > 0);
    $('#cards').classList.toggle('hidden', products.length === 0);

    const cards = $('#cards');
    cards.textContent = '';
    for (const p of products) cards.appendChild(buildCard(p));

    // 底栏
    const next = summary && summary.next_check_at
      ? new Date(summary.next_check_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
      : '—';
    $('#footer-next').textContent = `${S.footerNextCheck} ${next}`;
    $('#footer-summary').textContent = `${S.footerSummary} ${products.length} ${S.footerMonitors}`;

    updateCat(aggregateCat(products));
  }

  function buildCard(p) {
    const card = el('div', 'card');

    // 头部：缩略图 + 标题 + 徽章
    const head = el('div', 'card-head');
    const thumb = el('div', 'card-thumb');
    thumb.textContent = '🐈';
    const titleWrap = el('div');
    titleWrap.appendChild(el('div', 'card-title', p.name || '未命名商品'));
    const badges = el('div', 'card-badges');
    if (p.region_code) {
      const r = el('span', 'badge badge-region', regionLabel(p.region_code, p.currency));
      badges.appendChild(r);
    }
    if (p.manual) badges.appendChild(el('span', 'badge badge-manual', S.manualBadge));
    titleWrap.appendChild(badges);
    head.append(thumb, titleWrap);
    card.appendChild(head);

    // SKU 列表
    const skuWrap = el('div', 'card-skus');
    for (const s of p.skus || []) skuWrap.appendChild(buildSkuRow(s, p));
    card.appendChild(skuWrap);

    // 底部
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
    const name = el('span', 'sku-name', s.name || '默认规格');
    const price = el('span', 'sku-price');
    price.appendChild(document.createTextNode(formatPrice(s.current_price_cents, p.currency)));
    if (s.current_price_cents !== null && s.last_price_cents !== null && s.current_price_cents !== s.last_price_cents) {
      const arr = el('span', s.current_price_cents < s.last_price_cents ? 'arrow-down' : 'arrow-up',
        s.current_price_cents < s.last_price_cents ? ' ↓' : ' ↑');
      price.appendChild(arr);
    }
    const stock = el('span', `stock-badge ${s.in_stock ? 'in' : 'out'}`, s.in_stock ? S.inStock : S.outOfStock);
    const mode = el('span', `mode-chip ${s.monitor_mode === 'price_drop' ? 'price' : ''}`,
      s.monitor_mode === 'in_stock' ? S.modeInStock : S.modePriceDrop);
    row.append(name, price, stock, mode);
    return row;
  }

  function regionLabel(code, currency) {
    const names = { CA: '🇨🇦 加拿大区', US: '🇺🇸 美区', GB: '🇬🇧 英国区', CN: '🇨🇳 中国区' };
    const name = names[code] || `🌐 ${code}`;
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
    $('#url-input').focus();
  }
  function closeModal() {
    modal.classList.add('hidden');
    $('#m-error').textContent = '';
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

  // ---------- URL 识别标签页（M3） ----------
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
      renderRecognizeResult(box, data, url);
    } catch {
      box.textContent = '';
      box.appendChild(el('div', 'recognize-error', S.recognizeError));
    }
  });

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
    const regionText = data.region && (data.region.code || data.region.currency)
      ? regionLabel(data.region.code, data.region.currency)
      : S.regionUnknown;
    badges.appendChild(el('span', 'badge badge-region', regionText));
    if (data.redirected) badges.appendChild(el('span', 'badge badge-manual', `⚠️ ${S.vpnWarning}`));
    info.appendChild(badges);
    head.appendChild(info);
    preview.appendChild(head);

    if (data.warnings && data.warnings.length) {
      preview.appendChild(el('div', 'recognize-note', `⚠️ ${data.warnings.join('；')}`));
    }

    const hint = el('div', 'recognize-note', S.skuSelectHint);
    preview.appendChild(hint);

    const rows = [];
    for (const s of data.skus || []) {
      const row = el('div', 'recog-row');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = true;
      const priceText = s.priceCents !== null && s.priceCents !== undefined
        ? formatPrice(s.priceCents, data.region && data.region.currency)
        : '';
      row.appendChild(cb);
      row.appendChild(el('span', 'sku-name', s.name || '默认规格'));
      row.appendChild(el('span', null, priceText));
      const mode = el('select');
      const m1 = el('option'); m1.value = 'price_drop'; m1.textContent = S.modePriceDrop;
      const m2 = el('option'); m2.value = 'in_stock'; m2.textContent = S.modeInStock;
      mode.append(m1, m2);
      row.appendChild(mode);
      preview.appendChild(row);
      rows.push({ row, cb, mode, sku: s });
    }

    const actions = el('div', 'recog-actions');
    const saveBtn = el('button', 'btn btn-primary', S.save);
    saveBtn.addEventListener('click', async () => {
      const picked = rows.filter((r) => r.cb.checked).map((r) => ({
        external_id: r.sku.externalId,
        name: r.sku.name,
        color: r.sku.color,
        size: r.sku.size,
        price: r.sku.priceCents !== null && r.sku.priceCents !== undefined ? r.sku.priceCents / 100 : null,
        in_stock: r.sku.inStock ? 1 : 0,
        monitor_mode: r.mode.value,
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
    cancelBtn.addEventListener('click', () => { box.textContent = ''; });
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
    const mode = el('select', 'sku-mode');
    const m1 = el('option'); m1.value = 'price_drop'; m1.textContent = S.modePriceDrop;
    const m2 = el('option'); m2.value = 'in_stock'; m2.textContent = S.modeInStock;
    mode.append(m1, m2);
    const rm = el('button', 'btn-remove', '×'); rm.type = 'button';
    rm.addEventListener('click', () => row.remove());
    row.append(color, size, price, stockWrap, mode, rm);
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
    const skus = [];
    for (const row of skuList.querySelectorAll('.sku-form-row')) {
      const color = row.querySelector('.sku-color').value.trim();
      const size = row.querySelector('.sku-size').value.trim();
      const priceText = row.querySelector('.sku-price').value.trim();
      const inStock = row.querySelector('.sku-stock').checked;
      const mode = row.querySelector('.sku-mode').value;
      if (!color && !size) continue; // 空行跳过
      let price = null;
      if (priceText) {
        price = Number(priceText);
        if (!Number.isFinite(price) || price < 0) { errBox.textContent = S.priceInvalid; return; }
      }
      skus.push({ color, size, price, in_stock: inStock, monitor_mode: mode });
    }
    if (skus.length === 0) { errBox.textContent = S.needSku; return; }
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, url: $('#m-url').value.trim(), skus }),
      });
      const data = await res.json();
      if (!res.ok) { errBox.textContent = data.error || '保存失败'; return; }
      closeModal();
      refresh();
    } catch {
      errBox.textContent = '保存失败，请检查服务是否运行';
    }
  });

  // ---------- 猫咪角落 ----------
  $('#cat-corner').addEventListener('click', () => updateCat(aggregateCat((summary && summary.products) || [])));
})();
