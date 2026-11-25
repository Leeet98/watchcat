// WatchCat 前端入口（M1：文案渲染 + 服务状态轮询；后续里程碑扩展）
'use strict';

(function () {
  const S = window.STRINGS;

  // 渲染 data-s 文案
  document.querySelectorAll('[data-s]').forEach((el) => {
    const key = el.getAttribute('data-s');
    if (S[key]) el.textContent = S[key];
  });

  // 顶部按钮（M1 占位，M2 起接功能）
  const addBtn = document.getElementById('btn-add');
  const emptyAddBtn = document.querySelector('[data-act="add"]');
  [addBtn, emptyAddBtn].forEach((b) => {
    if (b) b.addEventListener('click', () => console.log('添加监控（M2 实现）'));
  });
  document.getElementById('btn-check-now').addEventListener('click', () => {
    console.log('立即检查（M6 实现）');
  });
  document.getElementById('btn-settings').addEventListener('click', () => {
    console.log('设置（M2 实现）');
  });

  // 猫咪角落
  document.getElementById('cat-corner-text').textContent = S.catNormal;
  document.getElementById('cat-corner').addEventListener('click', () => {
    console.log('点击安抚猫咪');
  });

  // 服务状态轮询（每 5 秒）
  const dot = document.getElementById('server-dot');
  const statusEl = document.getElementById('server-status');
  async function pingServer() {
    try {
      const res = await fetch('/api/ping');
      if (res.ok) {
        dot.className = 'dot ok';
        statusEl.textContent = S.serverOk;
      } else {
        dot.className = 'dot down';
        statusEl.textContent = S.serverDown;
      }
    } catch {
      dot.className = 'dot down';
      statusEl.textContent = S.serverDown;
    }
  }
  pingServer();
  setInterval(pingServer, 5000);
})();
