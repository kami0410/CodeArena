import { api, countUp, fmtCost, h, modal, toast } from './ui.js';
import { shortModel } from './llm-ui.js';

export const view = document.getElementById('view');
export const store = { state: null, seasons: [], config: null, usage: null, providers: [] };
export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => { const f = (e) => fn(e.detail); bus.addEventListener(type, f); return () => bus.removeEventListener(type, f); };

export const STATUS = { running: '进行中', done: '已结束', failed: '出错', stopped: '已停止', interrupted: '已中断', queued: '排队中' };
export const modeById = (id) => store.state?.modes.find((m) => m.id === id) || store.state?.ffa?.find((m) => m.id === id);
export const modeName = (id) => modeById(id)?.name || id;

export function renderPills() {
  const c = store.config, u = store.usage;
  const llm = document.getElementById('llm-pill');
  const usableN = store.providers.filter((p) => p.usable).length;
  llm.className = `pill ${usableN ? 'ok' : ''}`;
  llm.querySelector('.label').textContent = !usableN ? '未配置 API Key' : store.providers.length > 1 ? `${store.providers.length} 个接入` : shortModel(c.model);
  const up = document.getElementById('usage-pill');
  if (u) up.innerHTML = `今日 <span class="num">${fmtCost(u.today.cost)}</span> · 累计 <span class="num">${fmtCost(u.cost)}</span>`;
}

export const go = (hash) => { location.hash = hash; };

// 入场：给顶层区块和卡片列表的子元素编号，CSS 按编号依次延迟浮上来；数字从 0 滚到目标值
export const STAGGER = '.modes, .champ-grid, .season-list, .import-rows, .upsets, .recent, .steps, .season-grid > .stack';
export const TICKERS = '.hero-facts b, .record .big b, .record .facts b, .stat .v, .import-stats b, .champ-card .line .v, .season-row .pts, table.standings .pts';
export function enter() {
  for (const g of [view, ...view.querySelectorAll(STAGGER)]) [...g.children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 10)));
  view.classList.add('enter');
  countUp(view, TICKERS);
}

export function stat(k, v) {
  return h('div', { class: 'stat' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v));
}

// —— 回放缓存 ——
export const replayCache = new Map();
export async function loadReplay(id) {
  if (!replayCache.has(id)) replayCache.set(id, api(`/api/replays/${id}`));
  return replayCache.get(id);
}
export const demoCache = new Map();
export function loadDemo(mode) {
  if (!demoCache.has(mode)) demoCache.set(mode, api(`/api/demo/${mode}`).then((r) => (typeof r === 'string' ? JSON.parse(r) : r)));
  return demoCache.get(mode);
}

export function copyText(text, what = '已复制') {
  navigator.clipboard.writeText(text).then(() => toast(what, 'ok')).catch(() => toast('复制失败，请手动选中复制', 'err'));
}

export async function showDocs(m) {
  const text = await api(`/api/modes/${m.id}/docs`);
  modal((box, close) => {
    box.style.width = 'min(820px, calc(100vw - 32px))';
    box.append(h('h3', {}, `${m.name} · 规则与接口`), h('div', { class: 'desc' }, '这就是发给 AI 选手的说明，一字不差。'),
      h('pre', { class: 'code', style: 'white-space:pre-wrap;border-radius:10px;border:1px solid var(--line)' }, text),
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, '关闭')));
  });
}
