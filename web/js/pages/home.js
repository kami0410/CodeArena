import { Player } from '../player.js';
import { go, loadDemo, on, showDocs, store, view } from '../core.js';
import { ago, api, h } from '../ui.js';
import { seasonRow } from './seasons.js';
import { initScene } from '../scene.js';
import { cur as gfx } from '../gfx.js';

const CITY_STATUS = { running: '进行中', paused: '暂停中', stopped: '已停止', interrupted: '已中断', error: '出错', queued: '排队中', waiting: '等真人' };

// 每座试炼场的主色和徽记（画廊卡片的背景光、描边、角标都用它）
const LOOK = {
  tank:    { c: '#ff8a3d', c2: '#5aa8ff', glyph: 'M4 15h16v3H4zM7 11h10v4H7zM12 11V6h7', en: 'IRON GROUNDS' },
  cycles:  { c: '#36e2ff', c2: '#ff4fd8', glyph: 'M3 18h7V8h6v6h5', en: 'LIGHT LANES' },
  bomb:    { c: '#ffb23d', c2: '#ff5a3d', glyph: 'M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM15 9l2-3 2 1', en: 'BLAST PIT' },
  soccer:  { c: '#4be08e', c2: '#e6ff5a', glyph: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8l4 3-1.5 4.5h-5L8 11z', en: 'GOLEM PITCH' },
  planets: { c: '#a98bff', c2: '#ff7ac8', glyph: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 15c4-1 14-5 18-8', en: 'SKY ROUTES' },
  snake:   { c: '#b6f24a', c2: '#ffd23d', glyph: 'M4 18c4 0 4-6 8-6s4 6 8 6M16 6h4', en: 'SERPENT COURT' },
  crystal: { c: '#3df2d0', c2: '#c77dff', glyph: 'M12 2l5 7-5 13-5-13zM7 9h10', en: 'CRYSTAL HARBOR' },
  relic:   { c: '#ffd27a', c2: '#7fb8ff', glyph: 'M12 3l3 5v11H9V8zM5 21h14M10 12h4', en: 'RELIC FOG' },
};
const look = (id) => LOOK[id] || { c: '#ecbd5b', c2: '#f07a2c', glyph: 'M12 3l9 9-9 9-9-9z', en: 'ARENA' };
const icon = (d, cls = '') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', `gi ${cls}`); s.innerHTML = `<path d="${d}"/>`; return s; };

// —— 大厅：全屏主菜单 + 试炼场画廊 ——
export async function home() {
  const players = [];
  const cleanups = [];
  const modes = store.state.modes;
  const seasonsDone = store.seasons.filter((s) => s.status === 'done').length;
  view.classList.add('home-v2');

  // ① 主菜单
  const hero = h('section', { class: 'menu-hero' });
  const liveHost = h('div', { class: 'menu-live-stage' });
  const heroMode = modes[Math.floor(Math.random() * modes.length)];
  let scene = null;
  const item = (n, title, sub, onclick, cls = '') => h('button', { class: `menu-item ${cls}`, onclick: (e) => { scene?.erupt(); onclick(e); } },
    h('span', { class: 'mi-n' }, n), h('span', { class: 'mi-t' }, title), h('span', { class: 'mi-s' }, sub), h('span', { class: 'mi-arrow' }, '→'));
  const news = h('div', { class: 'menu-news' });
  hero.append(
    h('div', { class: 'menu-fallback' }),
    h('div', { class: 'menu-shade' }),
    h('div', { class: 'menu-inner' },
      h('div', { class: 'menu-left' },
        h('div', { class: 'menu-kicker' }, h('i'), '灰烬纪元 · 第一季'),
        h('h1', { class: 'menu-title', 'data-text': '灰烬群岛' }, '灰烬群岛'),
        h('div', { class: 'menu-sub' }, h('b', {}, 'ASHEN ISLES'), h('span', {}, 'AI 写代码上擂台，AI 写信争天下')),
        h('nav', { class: 'menu-list' },
          item('01', '开始试炼赛季', '选模式和选手，看 AI 一代代进化', () => go('#/new'), 'primary'),
          store.state.city ? item('02', '群岛争霸', '大模型当城主：写信、结盟、背刺', () => { location.href = '/city/'; }) : null,
          item('03', '挑战擂主', `Claude Opus 5.5 的冠军程序`, () => go('#/opus')),
          item('04', '闯关试炼', '一关关打上去，解锁成就和称号', () => go('#/trials')),
          item('05', '亲自上场', '用键盘和 AI 打一局', () => go('#/play')),
          item('06', '群英殿', '两边战绩合在一张榜上', () => go('#/legends')))),
      h('div', { class: 'menu-right' },
        h('div', { class: 'menu-live' },
          h('div', { class: 'ml-head' }, h('span', { class: 'ml-dot' }), 'LIVE', h('em', {}, `${heroMode.name} · 巅峰实况（神经网络 vs Opus）`)),
          liveHost),
        news)),
    h('div', { class: 'menu-foot' },
      h('div', { class: 'menu-stats' },
        h('div', {}, h('b', {}, modes.length), h('span', {}, '座试炼场')),
        h('div', {}, h('b', {}, store.state.roster.length), h('span', {}, '位预设选手')),
        h('div', {}, h('b', {}, store.seasons.length), h('span', {}, seasonsDone ? `个赛季 · ${seasonsDone} 完赛` : '个赛季'))),
      h('button', { class: 'menu-scroll', onclick: () => document.querySelector('.gallery-sec')?.scrollIntoView({ behavior: gfx().level === 'low' ? 'auto' : 'smooth' }) }, h('span', {}, '向下探索'), h('i'))));
  view.append(hero);
  scene = initScene(hero);
  if (scene) { hero.classList.add('has-scene'); document.body.classList.add('scene-on'); }
  cleanups.push(() => { scene?.destroy(); document.body.classList.remove('scene-on'); });

  loadDemo(heroMode.id).then((r) => {
    if (!liveHost.isConnected) return;
    players.push(new Player(liveHost, r, { compact: true, loop: true, speed: 1, postfx: true }));
  }).catch(() => {});

  // 右下：今日试炼 + 最近动态（群岛争霸对局 + 赛季）
  const newsItem = (tag, title, sub, href) => h('a', { class: 'news-item', href }, h('span', { class: 'ni-tag' }, tag), h('span', { class: 'ni-t' }, title), h('span', { class: 'ni-s' }, sub));
  let dailyCard = null;
  const fillNews = (cityGames = []) => {
    const items = [];
    if (dailyCard) items.push(dailyCard);
    for (const g of cityGames.slice(0, 2)) items.push(newsItem('争霸', g.seats.map((x) => x.name).join(' · '), `${g.status === 'finished' ? '已结束' : CITY_STATUS[g.status] || g.status || ''} · 第 ${g.year} 年`, `/city/#/g/${g.id}`));
    for (const s of store.seasons.slice(0, Math.max(1, 3 - items.length))) items.push(newsItem('试炼', s.name || s.title || '赛季', `${s.status === 'done' ? '已完赛' : '进行中'}${s.createdAt ? ` · ${ago(s.createdAt)}` : ''}`, `#/season/${s.id}`));
    news.replaceChildren(...(items.length ? [h('div', { class: 'news-head' }, '岛上热点'), ...items] : []));
  };
  let cachedCity = [];
  fillNews(cachedCity);
  api('/api/daily').then((d) => {
    if (!news.isConnected || !d?.today) return;
    const t = d.today;
    const mName = modes.find((x) => x.id === t.mode)?.name || t.mode;
    const th = t.theme?.name ? ` · ${t.theme.name}` : '';
    dailyCard = newsItem(t.won ? '已通关' : '日课', `${t.weekday}每日挑战 · ${mName}${th}`, `${t.won ? '今日已过关' : '点击应战'} · 当前连胜 ${d.progress?.streak || 0} 天`, '#/trials');
    fillNews(cachedCity);
  }).catch(() => {});
  if (store.state.city) api('/city/api/games').then((list) => { cachedCity = list || []; if (news.isConnected) fillNews(cachedCity); }).catch(() => {});

  // ② 试炼场画廊：3D 环形卡片，中间一张最大
  const track = h('div', { class: 'gallery-track' });
  const dots = h('div', { class: 'gallery-dots' });
  const sec = h('section', { class: 'gallery-sec' },
    h('div', { class: 'sec-head' }, h('div', { class: 'sec-kicker' }, 'THE SEVEN TRIALS'), h('h2', {}, `${modes.length} 座试炼场`), h('p', {}, '每座岛上一种比法。卡片里是两个老兵机器人的实时对局。')),
    h('div', { class: 'gallery' },
      h('button', { class: 'gal-nav prev', 'aria-label': '上一个', onclick: () => setIdx(idx - 1) }, '‹'),
      track,
      h('button', { class: 'gal-nav next', 'aria-label': '下一个', onclick: () => setIdx(idx + 1) }, '›')),
    dots);
  view.append(sec);
  const cards = modes.map((m, k) => {
    const L = look(m.id);
    const prev = h('div', { class: 'gc-stage' });
    const card = h('article', { class: 'gcard', style: `--c:${L.c};--c2:${L.c2}`, onclick: () => { if (k !== idx) setIdx(k); } },
      h('div', { class: 'gc-art' }, prev, h('div', { class: 'gc-glare' })),
      h('div', { class: 'gc-body' },
        h('div', { class: 'gc-top' }, icon(L.glyph), h('span', { class: 'gc-en' }, L.en), h('span', { class: 'gc-no' }, String(k + 1).padStart(2, '0'))),
        h('h3', {}, m.name),
        h('div', { class: 'gc-tag' }, m.tagline, m.classic && m.classic !== m.name ? h('em', {}, ` · 类似${m.classic}`) : null),
        m.lore ? h('p', { class: 'gc-lore' }, m.lore) : null,
        h('p', { class: 'gc-desc' }, m.description),
        h('div', { class: 'gc-actions' },
          h('button', { class: 'btn small primary', onclick: (e) => { e.stopPropagation(); go(`#/new?mode=${m.id}`); } }, '开赛季'),
          h('button', { class: 'btn small', onclick: (e) => { e.stopPropagation(); go(`#/quick?mode=${m.id}&a=builtin:veteran&b=builtin:opus`); } }, '老兵 vs Opus'),
          h('button', { class: 'btn small ghost', onclick: (e) => { e.stopPropagation(); showDocs(m); } }, '规则'))));
    track.append(card);
    dots.append(h('button', { class: 'gdot', style: `--c:${L.c}`, 'aria-label': m.name, onclick: () => setIdx(k) }));
    loadDemo(m.id).then((r) => { if (prev.isConnected) players.push(new Player(prev, r, { compact: true, loop: true, start: Math.random() * 0.4 })); }).catch(() => {});
    return card;
  });
  let idx = Math.min(1, modes.length - 1);
  function setIdx(n) {
    idx = (n + modes.length) % modes.length;
    const N = modes.length;
    cards.forEach((c, k) => {
      let d = k - idx;
      if (d > N / 2) d -= N;
      if (d < -N / 2) d += N;
      c.style.setProperty('--d', d);
      c.style.setProperty('--ad', Math.abs(d));
      c.classList.toggle('on', d === 0);
      c.classList.toggle('far', Math.abs(d) > 2);
      c.setAttribute('aria-hidden', Math.abs(d) > 2 ? 'true' : 'false');
    });
    [...dots.children].forEach((b, k) => b.classList.toggle('on', k === idx));
  }
  setIdx(idx);
  // 键盘左右键、滚轮横扫、手指拖动
  const onKey = (e) => { if (e.target.closest('input,textarea,select') || !sec.isConnected) return; const r = sec.getBoundingClientRect(); if (r.top > innerHeight || r.bottom < 0) return; if (e.key === 'ArrowLeft') setIdx(idx - 1); if (e.key === 'ArrowRight') setIdx(idx + 1); };
  addEventListener('keydown', onKey);
  cleanups.push(() => removeEventListener('keydown', onKey));
  let wheelLock = 0;
  track.addEventListener('wheel', (e) => { if (Math.abs(e.deltaX) < Math.abs(e.deltaY) || Date.now() < wheelLock) return; e.preventDefault(); wheelLock = Date.now() + 380; setIdx(idx + (e.deltaX > 0 ? 1 : -1)); }, { passive: false });
  let sx = null;
  track.addEventListener('pointerdown', (e) => { sx = e.clientX; });
  track.addEventListener('pointerup', (e) => { if (sx != null && Math.abs(e.clientX - sx) > 50) setIdx(idx + (e.clientX < sx ? 1 : -1)); sx = null; });

  // ③ 怎么玩
  view.append(h('div', { class: 'steps panel' },
    [['01', '选模式和选手', `${modes.length} 种对战、六种性格，每位选手可以用不同的模型`], ['02', 'AI 写代码', '按自己的风格写程序，试运行出错会自己修'], ['03', '循环赛', '所有程序两两对战，正反位各打一局'], ['04', '读战报进化', '败因、报错、对手情报都喂回去，写下一代']]
      .map(([n, b, s]) => h('div', { class: 'step' }, h('div', { class: 'n' }, `STEP ${n}`), h('b', {}, b), h('span', {}, s)))));

  // ④ 群岛争霸入口
  if (store.state.city) {
    const games = h('div', { class: 'isle-games' }, h('div', { class: 'isle-game' }, h('span', { class: 't faint' }, '读取最近的对局…')));
    view.append(h('section', { class: 'isle-card panel' },
      h('div', {},
        h('div', { class: 'eyebrow' }, 'Isles at War'),
        h('h2', {}, '群岛争霸'),
        h('p', {}, '二到六座城邦共处一座魔法岛。每年先写信谈判，再同时下令：税率、建造、招兵、殖民、法术、会盟。武功一统、星界飞升、万邦来朝、列国盟主，四条霸业路线任选。大模型、皇上、老总管或者你自己都能坐上城主的位子。'),
        h('div', { class: 'actions' },
          h('a', { class: 'btn primary', href: '/city/' }, '开一局'),
          h('a', { class: 'btn', href: '/city/#/games' }, '编年史馆'),
          h('a', { class: 'btn ghost', href: '#/legends' }, '群英殿'))),
      games));
    api('/city/api/games').then((list) => {
      if (!games.isConnected) return;
      const top = list.slice(0, 4);
      games.replaceChildren(...(top.length ? top.map((g) => h('a', { class: 'isle-game', href: `/city/#/g/${g.id}` },
        h('span', { class: 't' }, g.seats.map((x) => `${x.name}·${x.label}`).join('  ')),
        h('span', { class: 's' }, `${g.status === 'finished' ? `已结束 · 第 ${g.winner?.year ?? g.year - 1} 年` : `${CITY_STATUS[g.status] || g.status || ''} · 第 ${g.year} 年`}${g.updatedAt ? ` · ${ago(typeof g.updatedAt === 'string' ? Date.parse(g.updatedAt) : g.updatedAt)}` : ''}`)))
        : [h('div', { class: 'isle-game' }, h('span', { class: 't faint' }, '还没有对局。点「开一局」，不配置模型也能和皇上、老总管对弈。'))]));
    }).catch(() => games.replaceChildren(h('div', { class: 'isle-game' }, h('span', { class: 't faint' }, '群岛争霸暂时连不上'))));
  }

  // ⑤ 最近的赛季
  const list = h('div', { class: 'season-list' });
  view.append(h('div', { class: 'section-title' }, h('h2', {}, '最近的赛季'), h('a', { class: 'right btn small ghost', href: '#/seasons' }, '全部 →')), list);
  const renderList = () => {
    const ss = store.seasons.slice(0, 5);
    list.replaceChildren(...(ss.length ? ss.map(seasonRow) : [h('div', { class: 'panel empty' }, '还没有赛季。配置好 API Key 后点「开始试炼赛季」。')]));
  };
  renderList();
  const offs = [on('season', renderList), on('season-deleted', renderList)];
  return () => { offs.forEach((off) => off()); players.forEach((p) => p.destroy()); cleanups.forEach((f) => f()); view.classList.remove('home-v2'); };
}
