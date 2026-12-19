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
  let stockOnlyMarkdown = true; // 有货模式：只看特价（低于原价）的规格

  // ---------- 提醒方式（第 1 步前置选择，商品级） ----------
  function getMode() {
    const checked = document.querySelector('input[name="monitor-mode"]:checked');
    return (checked && checked.value) || 'price_drop';
  }
  function syncModeUI() {
    // 若已有识别结果，按新模式重渲染规格列表（无需重新抓取）
    if (lastRecog && !$('#recognize-result').querySelector('.recognize-loading')) {
      renderRecognizeResult($('#recognize-result'), lastRecog.data, lastRecog.url);
    }
  }
  document.querySelectorAll('input[name="monitor-mode"]').forEach((r) => {
    r.addEventListener('change', syncModeUI);
  });

  // ---------- 猫咪聚合状态（只看监控中的商品） ----------
  function aggregateCat(products) {
    let sleeping = false;
    for (const p of products) {
      if (!p.enabled) continue;
      for (const s of p.skus || []) {
        if (s.state === 'alerting' && (!s.alert_until || s.alert_until > Date.now())) return 'alerting';
        if (s.state === 'sleeping') sleeping = true;
      }
    }
    return sleeping ? 'sleeping' : 'normal';
  }
  const CAT_VISUAL = {
    normal: { img: 'cat-normal.svg', text: S.catNormal },
    sleeping: { img: 'cat-sleeping.svg', text: S.catSleeping },
    alerting: { img: 'cat-alerting.svg', text: S.catAlerting },
  };
  function updateCat(state) {
    const corner = $('#cat-corner');
    corner.querySelectorAll('.cat-zzz, .cat-bubble').forEach((n) => n.remove());
    const v = CAT_VISUAL[state] || CAT_VISUAL.normal;
    $('#cat-corner-img').src = v.img;
    $('#cat-corner-text').textContent = v.text;
    if (state === 'sleeping') {
      corner.appendChild(el('span', 'cat-zzz', 'z z Z'));
    } else if (state === 'alerting') {
      corner.appendChild(el('span', 'cat-bubble', '喵!'));
    }
  }

  // ---------- 渲染 ----------
  // 品牌主色（贴合各品牌调性）：lululemon 品牌红 / Arc'teryx 黑 / Patagonia 高饱和蓝（favicon 底色）/ 其余用主题蓝
  const BRAND_COLORS = {
    lululemon: '#D31334',
    "Arc'teryx": '#1A1A1A',
    Patagonia: '#0E4C92',
    'House of CB': '#7B2D3B',
    'Calvin Klein': '#111111',
    Amazon: '#FF9900',
  };
  function brandColor(brand) {
    return BRAND_COLORS[brand] || 'var(--accent)';
  }

  function render() {
    const products = (summary && summary.products) || [];
    $('#empty-state').classList.toggle('hidden', products.length > 0);
    $('#cards').classList.toggle('hidden', products.length === 0);

    const cards = $('#cards');
    cards.textContent = '';
    for (const p of products) cards.appendChild(buildCard(p));

    // 总监控状态：全部监控中 / 部分监控中 / 全部已暂停
    const total = products.length;
    const enabledCount = products.filter((p) => p.enabled).length;
    let statusText = '';
    if (total > 0) {
      if (enabledCount === total) statusText = `● ${S.statusAllOn}（${total}）`;
      else if (enabledCount === 0) statusText = `⏸ ${S.statusAllOff}`;
      else statusText = `◐ ${S.statusPartial}（${enabledCount}/${total}）`;
    }
    $('#footer-status').textContent = statusText;
    $('#btn-pause-all').disabled = enabledCount === 0;
    $('#btn-resume-all').disabled = enabledCount === total;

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
    if (p.brand) card.style.setProperty('--brand-color', brandColor(p.brand));
    if (!p.enabled) card.classList.add('paused');

    // 顶层一行：品牌标识 + 监控状态
    const brandRow = el('div', 'card-brand-row');
    if (p.brand) {
      brandRow.appendChild(el('span', 'brand-dot'));
      brandRow.appendChild(el('span', 'card-brand-name', p.brand));
    }
    const statusChip = el('span', `card-status ${p.enabled ? 'on' : 'off'}`,
      p.enabled ? `● ${S.statusOn}` : `⏸ ${S.statusPaused}`);
    brandRow.appendChild(el('span', 'spacer'));
    brandRow.appendChild(statusChip);
    card.appendChild(brandRow);

    const head = el('div', 'card-head');
    const thumb = el('div', 'card-thumb');
    if (p.thumbnail_path) {
      const img = el('img');
      img.src = `/thumbnails/${p.thumbnail_path}`;
      thumb.appendChild(img);
    } else {
      const img = el('img', 'thumb-cat-img');
      img.src = 'cat-normal.svg';
      img.alt = 'Mochi';
      thumb.appendChild(img);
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
    if (p.last_check_status === 'blocked') {
      foot.appendChild(el('span', 'check-status', S.statusBlocked));
    } else if (p.last_check_status === 'error') {
      foot.appendChild(el('span', 'check-status', S.statusError));
    }
    foot.appendChild(el('span', 'spacer'));
    const toggleBtn = el('button', 'btn btn-sm', p.enabled ? S.pauseOne : S.resumeOne);
    toggleBtn.addEventListener('click', async () => {
      try {
        await fetch(`/api/products/${p.id}/enabled`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: !p.enabled }),
        });
        refresh();
      } catch { /* 下轮轮询重试 */ }
    });
    foot.appendChild(toggleBtn);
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

  // 尺码逻辑排序：字母码 XS→XL，数字码按数值，未知放最后
  const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
  function sizeOrder(sz) {
    if (!sz) return 500;
    const i = SIZE_ORDER.indexOf(String(sz).toUpperCase());
    if (i >= 0) return i;
    const n = Number(sz);
    if (!Number.isNaN(n)) return 100 + n;
    return 900;
  }
  function sortSkuRows(rows) {
    return rows.sort((a, b) => {
      const ca = String(a.color || '').toLowerCase();
      const cb = String(b.color || '').toLowerCase();
      if (ca !== cb) return ca.localeCompare(cb);
      return sizeOrder(a.size) - sizeOrder(b.size);
    });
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
  function openModal() {
    modal.classList.remove('hidden');
    syncModeUI();
    $('#url-input').focus();
  }
  function closeModal() {
    modal.classList.add('hidden');
    $('#recognize-result').textContent = '';
    lastRecog = null;
  }
  $('#btn-add').addEventListener('click', openModal);
  document.querySelector('[data-act="add"]').addEventListener('click', openModal);
  $('#modal-close').addEventListener('click', closeModal);
  document.querySelectorAll('[data-act="close"]').forEach((b) => b.addEventListener('click', closeModal));
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

  // ---------- URL 识别 ----------
  async function recognizeFlow(force) {
    const url = $('#url-input').value.trim();
    const box = $('#recognize-result');
    box.textContent = '';
    if (!url) {
      box.appendChild(el('div', 'recognize-error', S.needUrl));
      return;
    }
    const loading = el('div', 'recognize-loading');
    const loadingCat = el('img', 'loading-cat');
    loadingCat.src = 'cat-normal.svg';
    loading.append(loadingCat, document.createTextNode(S.recognizing));
    box.appendChild(loading);
    try {
      const res = await fetch('/api/recognize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, force: Boolean(force) }),
      });
      const data = await res.json();
      lastRecog = { data, url };
      renderRecognizeResult(box, data, url);
    } catch {
      box.textContent = '';
      box.appendChild(el('div', 'recognize-error', S.recognizeError));
    }
  }
  $('#btn-recognize').addEventListener('click', () => recognizeFlow(false));
  $('#btn-force').addEventListener('click', () => recognizeFlow(true));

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
      const img = el('img', 'thumb-cat-img');
      img.src = 'cat-normal.svg';
      img.alt = 'Mochi';
      thumb.appendChild(img);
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
      // 过滤无货颜色（用户要求：降价模式只看有货的）
      const total = rows.length;
      rows = rows.filter((r) => r.inStock);
      if (rows.length === 0) {
        preview.appendChild(el('div', 'recognize-note', `😿 ${S.allOutOfStock}`));
      } else if (rows.length < total) {
        preview.appendChild(el('div', 'recognize-note', `🐾 ${S.filteredOosNote}`));
      }
    } else {
      // 有货模式：默认只蹲「特价 + 无货」；可取消勾选看全部无货尺码
      // 特价判定：价格低于同商品最高价（最高价 = 原价参考；数据无单独原价字段）
      const prices = (data.skus || []).map((s) => s.priceCents).filter((p) => p !== null && p !== undefined);
      const maxPrice = prices.length ? Math.max(...prices) : null;

      // 「只看特价」开关
      const filterRow = el('label', 'recog-row recog-select-all');
      const filterCb = el('input'); filterCb.type = 'checkbox'; filterCb.checked = stockOnlyMarkdown;
      filterCb.addEventListener('change', () => {
        stockOnlyMarkdown = filterCb.checked;
        if (lastRecog) renderRecognizeResult($('#recognize-result'), lastRecog.data, lastRecog.url);
      });
      filterRow.append(filterCb, el('span', 'sku-name', S.onlyMarkdown));
      preview.appendChild(filterRow);

      let hidden = 0;
      rows = (data.skus || [])
        .map((s) => ({
          name: [s.color, s.size].filter(Boolean).join(' / ') || s.name || '默认规格',
          external_id: s.externalId,
          color: s.color,
          size: s.size,
          priceCents: s.priceCents,
          inStock: s.inStock,
        }))
        .filter((r) => {
          const markdown = maxPrice !== null && r.priceCents !== null && r.priceCents < maxPrice;
          const keep = !r.inStock && (!stockOnlyMarkdown || markdown);
          if (!keep) hidden++;
          return keep;
        });
      if (rows.length === 0) {
        preview.appendChild(el('div', 'recognize-note', `🐾 ${S.noOosMarkdown}`));
      } else if (hidden > 0 && stockOnlyMarkdown) {
        preview.appendChild(el('div', 'recognize-note', `🐾 ${S.stockFilterNote.replace('N', hidden)}`));
      }
    }
    rows = sortSkuRows(rows); // 颜色字母序 + 尺码逻辑序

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
    // 全选/全不选（放在列表最上方）
    if (rows.length > 1) {
      const allRow = el('div', 'recog-row recog-select-all');
      const allCb = el('input'); allCb.type = 'checkbox'; allCb.checked = true;
      allRow.appendChild(allCb);
      allRow.appendChild(el('span', 'sku-name', S.selectAll));
      preview.insertBefore(allRow, rowEls[0].row);
      const syncAll = () => {
        allCb.checked = rowEls.every((x) => x.cb.checked);
      };
      allCb.addEventListener('change', () => {
        for (const x of rowEls) x.cb.checked = allCb.checked;
      });
      for (const x of rowEls) x.cb.addEventListener('change', syncAll);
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

  // ---------- 设置弹窗（M8） ----------
  const settingsModal = $('#settings-modal');
  function openSettings() {
    if (summary && summary.settings) {
      $('#s-interval').value = String(summary.settings.check_interval_minutes || 5);
      $('#s-autostart').checked = Boolean(summary.settings.launch_at_login);
      $('#s-notify').checked = summary.settings.notify_enabled !== false;
      $('#s-sound').checked = summary.settings.sound_enabled !== false;
      $('#s-debug').checked = Boolean(summary.settings.headful_debug);
      $('#s-bark-key').value = summary.settings.bark_key || '';
      $('#s-data-dir').textContent = summary.settings.data_dir || '';
    }
    $('#s-result').textContent = '';
    $('#s-push-result').textContent = '';
    settingsModal.classList.remove('hidden');
  }
  function closeSettings() {
    settingsModal.classList.add('hidden');
  }
  $('#btn-settings').addEventListener('click', openSettings);
  $('#settings-close').addEventListener('click', closeSettings);
  document.querySelectorAll('[data-act="settings-close"]').forEach((b) => b.addEventListener('click', closeSettings));
  settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) closeSettings(); });

  $('#btn-save-settings').addEventListener('click', async () => {
    const body = {
      check_interval_minutes: Number($('#s-interval').value),
      launch_at_login: $('#s-autostart').checked,
      notify_enabled: $('#s-notify').checked,
      sound_enabled: $('#s-sound').checked,
      headful_debug: $('#s-debug').checked,
      bark_key: $('#s-bark-key').value.trim(),
    };
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json();
      $('#s-result').textContent = res.ok ? S.sSaved : d.error || S.sSaveFail;
      if (res.ok) refresh();
    } catch {
      $('#s-result').textContent = S.sSaveFail;
    }
  });

  $('#btn-test-push').addEventListener('click', async () => {
    $('#s-push-result').textContent = '';
    try {
      const res = await fetch('/api/test-push', { method: 'POST' });
      const d = await res.json();
      $('#s-push-result').textContent = d.ok ? S.sTestPushOk : S.sTestPushFail;
    } catch {
      $('#s-push-result').textContent = S.sTestPushFail;
    }
  });

  $('#btn-stop-service').addEventListener('click', async () => {
    if (!confirm(S.sStopConfirm)) return;
    try {
      await fetch('/api/stop', { method: 'POST' });
    } catch { /* 服务已停止 */ }
    $('#s-result').textContent = S.sStopped;
  });

  // ---------- 全部暂停 / 全部开启 ----------
  async function bulkToggle(action) {
    try {
      await fetch(`/api/products/${action}`, { method: 'POST' });
      refresh();
    } catch { /* 忽略 */ }
  }
  $('#btn-pause-all').addEventListener('click', () => bulkToggle('pause-all'));
  $('#btn-resume-all').addEventListener('click', () => bulkToggle('resume-all'));

  // ---------- 帮助 ----------
  $('#btn-help').addEventListener('click', () => window.open('/guide', '_blank'));

  // ---------- 通知记录（最近 50 条） ----------
  const notifModal = $('#notif-modal');
  async function openNotifHistory() {
    notifModal.classList.remove('hidden');
    const list = $('#notif-list');
    list.textContent = '';
    try {
      const res = await fetch('/api/notifications?limit=50');
      const data = await res.json();
      const items = data.notifications || [];
      if (items.length === 0) {
        list.appendChild(el('div', 'notif-empty', S.notifHistoryEmpty));
        return;
      }
      for (const n of items) list.appendChild(buildNotifItem(n));
    } catch {
      list.appendChild(el('div', 'notif-empty', '加载失败，请检查服务'));
    }
  }
  function buildNotifItem(n) {
    const row = el('div', 'notif-item');
    const isPrice = n.type === 'price_drop';
    row.appendChild(el('span', `notif-badge ${isPrice ? 'price' : 'restock'}`,
      isPrice ? S.notifPriceDropLabel : S.notifRestockLabel));
    const body = el('div', 'notif-body');
    const productLine = el('div', 'notif-product');
    if (n.brand) productLine.appendChild(el('span', 'notif-brand', n.brand));
    productLine.appendChild(document.createTextNode(n.product_name || '商品'));
    // 区域徽章（历史记录里标明是哪个区的商品）
    productLine.appendChild(el('span', 'notif-region', regionLabel(n.region_code, null)));
    body.appendChild(productLine);

    if (Array.isArray(n.details) && n.details.length > 0) {
      // 完整明细：逐个 SKU 展示颜色/尺码（降价附 旧价→新价）
      const list = el('div', 'notif-sku-list');
      for (const it of n.details) {
        let line = `· ${it.skuName || '默认规格'}`;
        if (isPrice && it.oldValue !== null && it.oldValue !== undefined && it.newValue !== null && it.newValue !== undefined) {
          line += `　${formatPrice(it.oldValue, n.currency)} → ${formatPrice(it.newValue, n.currency)}`;
        }
        list.appendChild(el('div', 'notif-detail', line));
      }
      body.appendChild(list);
    } else {
      // 老数据：显示保存的正文或价格变化
      let detail = n.body || '';
      if (!detail && isPrice && n.old_value !== null && n.new_value !== null) {
        detail = `${formatPrice(Number(n.old_value), n.currency)} → ${formatPrice(Number(n.new_value), n.currency)}`;
      }
      if (detail) body.appendChild(el('div', 'notif-detail', detail));
    }
    row.appendChild(body);
    const t = new Date(n.fired_at);
    row.appendChild(el('span', 'notif-time',
      t.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })));
    return row;
  }
  $('#btn-notifs').addEventListener('click', openNotifHistory);
  $('#notif-close').addEventListener('click', () => notifModal.classList.add('hidden'));
  notifModal.addEventListener('click', (e) => { if (e.target === notifModal) notifModal.classList.add('hidden'); });

  // ---------- 立即检查 ----------
  $('#btn-check-now').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/check-now', { method: 'POST' });
      const d = await res.json();
      const msg = d.running ? (d.queued ? S.checkNowQueued : S.checkNowBusy) : S.checkNowStart;
      $('#footer-next').textContent = `${S.footerNextCheck} ${msg}`;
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
