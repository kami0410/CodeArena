// 小工具：建 DOM、请求、提示、弹窗、格式化、图标、纹章。
const SVGNS = 'http://www.w3.org/2000/svg';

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

export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'href') el.setAttribute('href', v);
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function icon(name, cls = '') {
  return s('svg', { class: `i ${cls}`, viewBox: '0 0 24 24' }, s('use', { href: `#i-${name}` }));
}

// 挂载前缀：整合进角斗场后城邦争霸在 /city/ 下，单独运行时在根目录
export const BASE = location.pathname.startsWith('/city') ? '/city' : '';

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path.startsWith('/') ? BASE + path : path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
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

export function modal(title, build) {
  const back = h('div', { class: 'modal-back' });
  const box = h('div', { class: 'modal panel' });
  const body = h('div', { class: 'mb' });
  const close = () => { back.remove(); window.removeEventListener('keydown', esc); window.removeEventListener('hashchange', close); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  box.append(h('div', { class: 'mh' }, h('span', { class: 'h2' }, title), h('span', { class: 'spacer' }), h('button', { class: 'icon-btn', onclick: close, title: '关闭' }, icon('close'))), body);
  back.append(box);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  window.addEventListener('keydown', esc);
  window.addEventListener('hashchange', close);
  build(body, close);
  document.body.append(back);
  return close;
}

export function fmtNum(n) {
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
  const sec = (Date.now() - ts) / 1000;
  if (sec < 60) return '刚刚';
  if (sec < 3600) return `${Math.floor(sec / 60)} 分钟前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} 小时前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtMs(ms) {
  if (!ms) return '';
  return ms < 10000 ? `${(ms / 1000).toFixed(1)} 秒` : `${Math.round(ms / 1000)} 秒`;
}

// 纹章：盾形 + 城邦色底 + 一种几何纹（山形、斜带、十字、交叉）+ 一颗星
const ORDINARY = {
  chevron: 'M4 19 L12 10 L20 19 L20 15.4 L12 6.4 L4 15.4 Z',
  bend: 'M2 4.5 L5 2 L22 19 L22 23 Z',
  cross: 'M10 2 H14 V11 H22 V15 H14 V27 H10 V15 H2 V11 H10 Z',
  saltire: 'M2 4 L5 2 L12 10.6 L19 2 L22 4 L14.4 13 L22 22.5 L19 25 L12 15.6 L5 25 L2 22.5 L9.6 13 Z',
  pale: 'M9.5 2 H14.5 V27 H9.5 Z',
  fess: 'M2 10.5 H22 V15.5 H2 Z',
};
export function shield(city, size = 28) {
  const id = `sh-${city.id}-${Math.random().toString(36).slice(2, 7)}`;
  const outline = 'M2 2 H22 V12 C22 19 17 23.5 12 26 C7 23.5 2 19 2 12 Z';
  return s('svg', { class: 'shield', width: size, height: Math.round(size * 28 / 24), viewBox: '0 0 24 28' },
    s('defs', {}, s('clipPath', { id }, s('path', { d: outline }))),
    s('path', { d: outline, fill: city.color }),
    s('g', { 'clip-path': `url(#${id})` },
      s('path', { d: ORDINARY[city.crest] || ORDINARY.chevron, fill: '#f4ead2', opacity: 0.92 }),
      s('path', { d: 'M2 2 H22 V8 H2 Z', fill: 'rgba(0,0,0,0.16)' }),
    ),
    s('path', { d: outline, fill: 'none', stroke: '#e9c97a', 'stroke-width': 1.3 }),
    s('path', { d: 'M12 3.4 l0.9 1.9 2.1.2-1.6 1.4.5 2.1L12 7.9 10.1 9l.5-2.1L9 5.5l2.1-.2z', fill: '#f9e7b6' }),
  );
}

