// 小工具：建 DOM、请求、提示、弹窗、格式化、代码高亮。

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.append(c);
    else el.append(document.createTextNode(String(c)));
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data?.error || `请求失败 ${res.status}`);
  return data;
}

export function toast(text, kind = '') {
  const el = h('div', { class: `toast ${kind}` }, text);
  document.getElementById('toasts').append(el);
  setTimeout(() => { el.style.transition = '0.3s'; el.style.opacity = '0'; }, 3800);
  setTimeout(() => el.remove(), 4200);
}

export function modal(build, onClose) {
  const back = h('div', { class: 'modal-back' });
  const box = h('div', { class: 'modal panel' });
  back.append(box);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    back.remove(); window.removeEventListener('keydown', esc); window.removeEventListener('hashchange', close);
    onClose?.();
  };
  const esc = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.modal-back')].pop() === back) close(); }; // 叠了几层只关最上面那层
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  window.addEventListener('keydown', esc);
  window.addEventListener('hashchange', close); // 切页面（含浏览器后退）时顺手关掉弹窗
  build(box, close);
  document.body.append(back);
  return close;
}

// 确认框：返回 Promise<boolean>。不用浏览器自带的 confirm，样式统一，也不会卡住页面。Esc / 点背景 = 取消。
export function confirmBox(title, text, { ok = '确定', danger = false } = {}) {
  return new Promise((resolve) => {
    let answer = false;
    modal((box, close) => {
      box.append(h('h3', {}, title), h('div', { class: 'desc' }, text),
        h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, '取消'),
          h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => { answer = true; close(); } }, ok)));
    }, () => resolve(answer));
  });
}

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// 数字从 0 滚到目标值（保留前后缀和小数位，例如 "$0.15"、"约 336.5K"、"100%"）。每个元素只滚一次。
export function countUp(root, selector, ms = 900) {
  if (reduceMotion()) return;
  for (const el of root.querySelectorAll(selector)) {
    if (el.dataset.counted) continue;
    el.dataset.counted = '1';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode()) && !/\d/.test(node.nodeValue));
    if (!node) continue;
    const text = node.nodeValue, m = text.match(/\d+(?:\.\d+)?/);
    const to = parseFloat(m[0]);
    if (!(to > 0)) continue;
    const dec = (m[0].split('.')[1] || '').length;
    const pre = text.slice(0, m.index), post = text.slice(m.index + m[0].length);
    const t0 = performance.now();
    const step = (t) => {
      if (!node.isConnected) return;
      const p = Math.min(1, (t - t0) / ms);
      node.nodeValue = pre + (to * (1 - Math.pow(1 - p, 4))).toFixed(dec) + post;
      if (p < 1) requestAnimationFrame(step);
    };
    node.nodeValue = pre + (0).toFixed(dec) + post;
    requestAnimationFrame(step);
  }
}

// 聚光卡片：把鼠标在 .spot 元素里的位置写进 --mx / --my（每帧最多一次）
export function initSpotlight() {
  let raf = 0, last = null;
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    last = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const el = last.target.closest?.('.spot');
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${last.clientX - r.left}px`);
      el.style.setProperty('--my', `${last.clientY - r.top}px`);
    });
  }, { passive: true });
}

export function skeleton() {
  return h('div', { class: 'skeleton', 'aria-hidden': 'true' },
    h('i', { class: 'sk sk-title' }),
    h('div', { class: 'sk-grid' }, h('i', { class: 'sk sk-block' }), h('i', { class: 'sk sk-block' })));
}

export function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export function fmtNum(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

export function fmtCost(c) {
  if (!c) return '$0';
  if (c < 0.01) return `$${c.toFixed(4)}`;
  return `$${c.toFixed(2)}`;
}

export function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function timeOfDay(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const KW = /\b(function|const|let|var|return|if|else|for|while|of|in|new|break|continue|true|false|null|undefined|typeof|switch|case|default|do|class|this)\b/;

// 很简单的 JS 高亮（逐行，够看就行）
export function highlight(code) {
  const tokenRe = /(\/\/.*$)|(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_$][\w$]*\b)(?=\s*\()|(\b[A-Za-z_$][\w$]*\b)/gm;
  return code.split('\n').map((line) => {
    let out = '', last = 0, m;
    tokenRe.lastIndex = 0;
    while ((m = tokenRe.exec(line))) {
      out += esc(line.slice(last, m.index));
      const t = esc(m[0]);
      if (m[1] || m[2]) out += `<span class="tk-c">${t}</span>`;
      else if (m[3]) out += `<span class="tk-s">${t}</span>`;
      else if (m[4]) out += `<span class="tk-n">${t}</span>`;
      else if (m[5]) out += KW.test(m[5]) ? `<span class="tk-k">${t}</span>` : `<span class="tk-f">${t}</span>`;
      else if (m[6] && KW.test(m[6]) && m[6].length === m[0].length) out += `<span class="tk-k">${t}</span>`;
      else out += t;
      last = m.index + m[0].length;
    }
    out += esc(line.slice(last));
    return `<span class="ln">${out || ' '}</span>`;
  }).join('');
}
