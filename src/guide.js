// 极简 Markdown → HTML（只服务 docs/用户指南.md，覆盖标题/列表/表格/引用/代码/粗体/行内代码/链接）
'use strict';

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function inline(s) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}

function renderMarkdown(md) {
  const lines = md.split('\n');
  let html = '';
  let i = 0;
  let listOpen = false;
  let quoteOpen = false;
  let codeOpen = false;
  let codeBuf = [];

  const closeList = () => { if (listOpen) { html += '</ul>'; listOpen = false; } };
  const closeQuote = () => { if (quoteOpen) { html += '</blockquote>'; quoteOpen = false; } };
  const closeAll = () => { closeList(); closeQuote(); };

  while (i < lines.length) {
    const line = lines[i];

    // 代码块
    if (/^```/.test(line)) {
      if (codeOpen) {
        html += `<pre>${esc(codeBuf.join('\n'))}</pre>`;
        codeOpen = false;
        codeBuf = [];
      } else {
        closeAll();
        codeOpen = true;
      }
      i++;
      continue;
    }
    if (codeOpen) { codeBuf.push(line); i++; continue; }

    // 表格
    if (/^\|.*\|/.test(line)) {
      closeAll();
      let rows = [];
      while (i < lines.length && /^\|.*\|/.test(lines[i])) { rows.push(lines[i]); i++; }
      if (rows.length >= 2 && /^\|[\s:|-]+\|$/.test(rows[1])) {
        const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        html += '<table><thead><tr>' + cells(rows[0]).map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>';
        for (const r of rows.slice(2)) html += '<tr>' + cells(r).map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>';
        html += '</tbody></table>';
      }
      continue;
    }

    // 标题
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      closeAll();
      const level = h[1].length;
      html += `<h${level}>${inline(h[2])}</h${level}>`;
      i++;
      continue;
    }

    // 引用
    const q = line.match(/^>\s?(.*)$/);
    if (q) {
      closeList();
      if (!quoteOpen) { html += '<blockquote>'; quoteOpen = true; }
      html += `<p>${inline(q[1])}</p>`;
      i++;
      continue;
    }

    // 列表
    const li = line.match(/^[-*]\s+(.*)$/);
    if (li) {
      closeQuote();
      if (!listOpen) { html += '<ul>'; listOpen = true; }
      html += `<li>${inline(li[1])}</li>`;
      i++;
      continue;
    }

    // 空行
    if (!line.trim()) { closeAll(); i++; continue; }

    // 普通段落
    closeAll();
    html += `<p>${inline(line)}</p>`;
    i++;
  }
  closeAll();
  if (codeOpen) html += `<pre>${esc(codeBuf.join('\n'))}</pre>`;
  return html;
}

module.exports = { renderMarkdown };
