// 外壳：启动、实时事件、路由。各页面在 pages/ 下，公共状态和小工具在 core.js。
import './gfx.js'; // 最先加载：画质档位写到 <html> 上
import { initBackdrop } from './backdrop.js';
import { openGfx } from './gfx-ui.js';
import { initPolish, playIntro } from './polish.js';
import { api, h, initSpotlight, skeleton, toast } from './ui.js';
import { emit, enter, renderPills, store, view } from './core.js';
import { home } from './pages/home.js';
import { importPage } from './pages/import.js';
import { modelLists, openSettings, openUsage } from './llm-ui.js';
import { newSeason } from './pages/new-season.js';
import { opusPage } from './pages/opus.js';
import { legendsPage } from './pages/legends.js';
import { trialsPage } from './pages/trials.js';
import { brawlPage } from './pages/brawl.js';
import { playPage } from './pages/play.js';
import { quickPage } from './pages/quick.js';
import { seasonPage } from './pages/season.js';
import { seasonsPage } from './pages/seasons.js';
import { watchPage } from './pages/watch.js';

// —— 启动 ——
async function boot() {
  playIntro();
  initBackdrop();
  initPolish();
  document.getElementById('gfx-pill').onclick = openGfx;
  store.state = await api('/api/state');
  store.seasons = store.state.seasons;
  store.config = store.state.config;
  store.usage = store.state.usage;
  store.providers = store.state.providers || [];
  // 群岛争霸没挂载（单独的城邦服务占着存档）时，切换条里的入口变灰
  if (!store.state.city) { const a = document.querySelector('[data-realm=city]'); a.classList.add('off'); a.title = '群岛争霸没有挂载：它的存档正被单独的城邦争霸服务使用'; }
  renderPills();
  connectEvents();
  // 滑块的金色进度条：用 --fill 记录当前比例（新插入的滑块也同步一次）
  const syncRange = (el) => el.style.setProperty('--fill', `${((el.value - (el.min || 0)) / ((el.max || 100) - (el.min || 0))) * 100}%`);
  document.addEventListener('input', (e) => { if (e.target.type === 'range') syncRange(e.target); });
  let rangeRaf = 0;
  new MutationObserver(() => {
    if (rangeRaf) return;
    rangeRaf = requestAnimationFrame(() => { rangeRaf = 0; document.querySelectorAll('input[type=range]').forEach(syncRange); });
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('hashchange', route);
  window.addEventListener('resize', () => moveNavInd());
  initSpotlight();
  document.getElementById('llm-pill').onclick = openSettings;
  document.getElementById('usage-pill').onclick = openUsage;
  route();
  if (!store.config.usable) setTimeout(() => toast('还没有配置 API Key：点右上角填写后就能开赛季。不填也能看内置机器人的演示和快速对战。'), 600);
}

function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('season', (e) => {
    const s = JSON.parse(e.data);
    const i = store.seasons.findIndex((x) => x.id === s.id);
    if (i >= 0) store.seasons[i] = s; else store.seasons.unshift(s);
    emit('season', s);
  });
  es.addEventListener('season-deleted', (e) => {
    const d = JSON.parse(e.data);
    store.seasons = store.seasons.filter((x) => x.id !== d.id);
    emit('season-deleted', d);
  });
  es.addEventListener('log', (e) => emit('log', JSON.parse(e.data)));
  es.addEventListener('usage', (e) => { store.usage = JSON.parse(e.data).total; renderPills(); });
  es.addEventListener('config', (e) => { store.config = JSON.parse(e.data); renderPills(); });
  es.addEventListener('providers', (e) => { store.providers = JSON.parse(e.data); modelLists.clear(); renderPills(); });
  es.addEventListener('hello', (e) => { const d = JSON.parse(e.data); store.config = d.config; store.usage = d.usage; renderPills(); });
  es.addEventListener('llm', (e) => {
    const d = JSON.parse(e.data);
    if (d.cooldownMs) toast(`「${d.name || '接口'}」限流，自动退避 ${Math.round(d.cooldownMs / 1000)} 秒，并发降到 ${d.limit}`, 'err');
  });
}

// —— 路由 ——
let cleanup = null;
let routeToken = 0;
async function route() {
  try { cleanup?.(); } catch {}
  cleanup = null;
  view.replaceChildren();
  view.className = '';
  window.scrollTo(0, 0);
  const hash = location.hash || '#/';
  const [path, qs] = hash.slice(1).split('?');
  const q = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  const nav = parts[0] === 'season' ? 'seasons' : parts[0] || 'home';
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === nav));
  const realm = nav === 'legends' ? 'legends' : 'arena';
  document.querySelectorAll('[data-realm]').forEach((a) => a.classList.toggle('on', a.dataset.realm === realm));
  document.querySelector('.nav')?.classList.toggle('dim', realm !== 'arena');
  moveNavInd();
  const token = ++routeToken;
  const sk = setTimeout(() => { if (token === routeToken && !view.children.length) view.append(skeleton()); }, 140);
  try {
    if (!parts.length) cleanup = await home();
    else if (parts[0] === 'new') cleanup = await newSeason(q);
    else if (parts[0] === 'seasons') cleanup = await seasonsPage();
    else if (parts[0] === 'season') cleanup = await seasonPage(parts[1]);
    else if (parts[0] === 'watch') cleanup = await watchPage(parts[1], q);
    else if (parts[0] === 'quick') cleanup = await quickPage(q);
    else if (parts[0] === 'play') cleanup = await playPage(q);
    else if (parts[0] === 'opus') cleanup = await opusPage();
    else if (parts[0] === 'import') cleanup = await importPage(q);
    else if (parts[0] === 'legends') cleanup = await legendsPage();
    else if (parts[0] === 'trials') cleanup = await trialsPage();
    else if (parts[0] === 'brawl') cleanup = await brawlPage(q);
    else view.append(h('div', { class: 'empty' }, '页面不存在'));
  } catch (e) {
    view.append(h('div', { class: 'panel empty' }, `出错了：${e.message}`));
  }
  clearTimeout(sk);
  if (token !== routeToken) return; // 加载期间又切了页面
  view.querySelector(':scope > .skeleton')?.remove();
  enter();
}

// 导航下划线：一根金条滑到当前选中的链接下面
function moveNavInd() {
  const nav = document.querySelector('.nav');
  if (!nav) return;
  let ind = nav.querySelector('.nav-ind');
  if (!ind) { ind = h('i', { class: 'nav-ind' }); nav.append(ind); }
  const a = nav.querySelector('a.active');
  ind.style.opacity = a ? '1' : '0';
  if (a) { ind.style.transform = `translateX(${a.offsetLeft + 14}px)`; ind.style.width = `${a.offsetWidth - 28}px`; }
  if (!ind.classList.contains('ready')) requestAnimationFrame(() => ind.classList.add('ready'));
}

boot().catch((e) => { view.append(h('div', { class: 'panel empty' }, `无法连接本地服务：${e.message}`)); });
