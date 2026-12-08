import { api, h, modal, toast } from '../ui.js';
import { view } from '../core.js';
import { wdlBar } from './opus.js';

// —— 群英殿：每个模型一张人物卡，试炼场（写代码）+ 群岛争霸（当城主）两条线 ——
const pct = (x) => `${Math.round(x * 100)}%`;
const WIN_NAME = { conquest: '武功', arcane: '飞升', renown: '来朝', council: '盟主', faith: '传教', trade: '商路', score: '史书' };
// 人物纹章：按名字算出的六角徽记（颜色、纹样、首字），不用任何图片
function hashStr(t) { let x = 2166136261; for (const ch of t) { x ^= ch.codePointAt(0); x = Math.imul(x, 16777619); } return x >>> 0; }
function sigil(name, color) {
  const hs = hashStr(name), hue = hs % 360, col = color || `hsl(${hue} 70% 62%)`;
  const ch = [...name.replace(/^(claude|gpt|gemini|deepseek|qwen|glm|grok)[-\s]*/i, (m) => m)][0]?.toUpperCase() || '?';
  const rays = 6 + (hs >> 9) % 7, rot = (hs >> 4) % 60, pat = (hs >> 13) % 3;
  const ray = Array.from({ length: rays }, (_, i) => { const a = ((i / rays) * 360 + rot) * Math.PI / 180; return `<line x1="${(50 + Math.cos(a) * 30).toFixed(1)}" y1="${(50 + Math.sin(a) * 30).toFixed(1)}" x2="${(50 + Math.cos(a) * 40).toFixed(1)}" y2="${(50 + Math.sin(a) * 40).toFixed(1)}"/>`; }).join('');
  const hex = (r) => Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * Math.PI * 2 - Math.PI / 2; return `${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`; }).join(' ');
  const inner = pat === 0 ? `<circle cx="50" cy="50" r="24" class="sg-ring"/>` : pat === 1 ? `<polygon points="${hex(25)}" class="sg-ring" transform="rotate(30 50 50)"/>` : `<rect x="32" y="32" width="36" height="36" class="sg-ring" transform="rotate(45 50 50)"/>`;
  const el = h('div', { class: 'sigil', style: `--sc:${col}` });
  el.innerHTML = `<svg viewBox="0 0 100 100"><defs><linearGradient id="sg${hs}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2734"/><stop offset="1" stop-color="#0e0c12"/></linearGradient></defs>
    <polygon points="${hex(46)}" fill="url(#sg${hs})" class="sg-frame"/><g class="sg-rays">${ray}</g>${inner}
    <text x="50" y="50" class="sg-ch" dominant-baseline="central" text-anchor="middle">${ch.replace(/[<&>]/g, '')}</text></svg>`;
  return el;
}

const FILTERS = [['all', '全部'], ['both', '两线都有'], ['arena', '试炼场'], ['city', '群岛争霸'], ['bots', '含内置']];

export async function legendsPage() {
  let data = await api('/api/legends');
  let filter = 'all';
  const grid = h('div', { class: 'legend-grid' });
  const filterBar = h('div', { class: 'legend-filter' });

  const visible = (c) => {
    const isBot = c.kind !== 'llm';
    if (filter === 'bots') return true;
    if (isBot) return false;
    if (filter === 'both') return c.lines === 2;
    if (filter === 'arena') return !!c.arena;
    if (filter === 'city') return !!c.city;
    return true;
  };

  const lineArena = (a) => !a ? h('div', { class: 'line none' }, '还没在试炼场写过代码') : h('div', { class: 'line' },
    h('h4', {}, '试炼场', h('em', {}, a.rating)),
    wdlBar(a.w, a.d, a.l),
    h('div', { class: 'row' }, h('span', {}, '胜平负'), h('b', {}, `${a.w}-${a.d}-${a.l}`)),
    h('div', { class: 'row' }, h('span', {}, '胜率'), h('b', {}, pct(a.winRate))),
    h('div', { class: 'row' }, h('span', {}, '赛季 · 冠军'), h('b', {}, `${a.seasons} · ${a.titles}`)),
    h('div', { class: 'modes-mini' }, a.modes.slice(0, 4).map((m) => h('span', { title: `${m.w} 胜 ${m.d} 平 ${m.l} 负` }, `${m.name} ${pct(m.winRate)}`))));

  const lineCity = (c) => !c ? h('div', { class: 'line none' }, '还没在群岛争霸当过城主') : h('div', { class: 'line' },
    h('h4', {}, '群岛争霸', h('em', {}, c.rating)),
    h('div', { class: 'row' }, h('span', {}, '对局 · 夺魁'), h('b', {}, `${c.games} · ${c.wins}`)),
    h('div', { class: 'row' }, h('span', {}, '夺魁率'), h('b', {}, pct(c.winRate))),
    h('div', { class: 'row' }, h('span', {}, '平均名次分'), h('b', {}, c.avgNorm.toFixed(2))),
    h('div', { class: 'modes-mini' }, Object.entries(c.winTypes).map(([t, n]) => h('span', {}, `${WIN_NAME[t] || t} ×${n}`))));

  const render = () => {
    filterBar.replaceChildren(...FILTERS.map(([id, label]) => h('button', { class: `chip-btn ${filter === id ? 'on' : ''}`, style: filter === id ? 'color:var(--gold-2);border-color:var(--gold-line)' : '', onclick: () => { filter = id; render(); } }, label)));
    const cards = data.cards.filter(visible);
    grid.replaceChildren(...(cards.length ? cards.map((c, i) => h('div', { class: `legend panel tilt${i < 3 ? ` podium p${i + 1}` : ''}`, style: `${c.color ? `--c:${c.color};` : ''}--d:${Math.min(i, 12) * 50}ms` },
      h('div', { class: 'top' },
        h('div', { class: 'rank' }, String(i + 1).padStart(2, '0')),
        sigil(c.alias || c.label || '?', c.color),
        h('div', { class: 'who' },
          h('b', {}, c.alias || c.label),
          h('div', { class: 'sub' }, c.kind === 'llm' ? (c.alias ? c.label : c.model || c.label) : c.kind === 'bot' ? '试炼场内置程序' : '规则型城主'),
          c.motto ? h('div', { class: 'motto' }, `“${c.motto}”`) : null),
        h('div', { class: 'ovr', title: c.lines === 2 ? '两条线评分的平均' : '只有一条线的评分' }, h('div', { class: 'v' }, c.overall), h('div', { class: 'k' }, c.lines === 2 ? '综合' : '单线'))),
      c.titles.length ? h('div', { class: 'titles' }, c.titles.map((t) => h('span', {}, t))) : null,
      h('div', { class: 'lines' }, lineArena(c.arena), lineCity(c.city)),
      c.kind === 'llm' ? h('button', { class: 'chip-btn edit', onclick: () => edit(c) }, '改称呼') : null))
      : [h('div', { class: 'panel empty' }, data.cards.length ? '这个筛选下没有人物。' : '还没有战绩。在试炼场打一个赛季、或在群岛争霸打完一局，这里就会出现人物卡。')]));
  };

  const edit = (c) => modal((box, close) => {
    const alias = h('input', { type: 'text', value: c.alias || '', maxlength: 16, placeholder: c.label });
    const motto = h('input', { type: 'text', value: c.motto || '', maxlength: 40, placeholder: '一句座右铭（可空）' });
    const color = h('input', { type: 'color', value: c.color || '#e8b84a' });
    box.append(h('h3', {}, `${c.label} 的人物档案`),
      h('div', { class: 'desc' }, '只影响群英殿里的显示，战绩按模型名归并，不受影响。'),
      h('label', { class: 'field' }, '称呼', alias),
      h('label', { class: 'field' }, '座右铭', motto),
      h('label', { class: 'field' }, '代表色', color),
      h('div', { class: 'foot' },
        h('button', { class: 'btn ghost', onclick: close }, '取消'),
        h('button', { class: 'btn primary', onclick: async () => {
          try {
            await api(`/api/profiles/${encodeURIComponent(c.key)}`, { method: 'POST', body: { alias: alias.value, motto: motto.value, color: color.value } });
            data = await api('/api/legends');
            render(); close(); toast('已保存', 'ok');
          } catch (e) { toast(e.message, 'err'); }
        } }, '保存')));
  });

  const t = data.totals;
  const lordBox = h('div');
  api('/api/trials').then((tr) => {
    if (!lordBox.isConnected || !tr?.achievements) return;
    const ach = tr.achievements;
    const clearedStages = Object.values(tr.trials || {}).flat().filter((s) => s.cleared).length;
    const totalStages = Object.values(tr.trials || {}).flat().length;
    const clearedScen = (tr.scenarios || []).filter((s) => s.cleared).length;
    const totalScen = (tr.scenarios || []).length;
    const streak = tr.daily?.progress?.streak || 0;
    const titles = (ach.titles || []).slice(0, 6);
    lordBox.replaceChildren(h('div', { class: 'panel', style: 'margin-bottom:18px;padding:16px 20px;display:flex;flex-wrap:wrap;gap:16px;align-items:center;border-color:var(--gold-line,rgba(232,184,74,.35))' },
      h('div', { style: 'min-width:180px' },
        h('div', { class: 'eyebrow', style: 'font-size:11px' }, 'MY ASHEN RECORD'),
        h('div', { style: 'font-size:18px;font-weight:700;margin-top:2px' }, '真人领主生涯档案')),
      h('div', { class: 'row', style: 'gap:18px;flex-wrap:wrap;font-size:13px' },
        h('span', {}, '试炼闯关 ', h('b', {}, `${clearedStages}/${totalStages}`)),
        h('span', {}, '剧本通关 ', h('b', {}, `${clearedScen}/${totalScen}`)),
        h('span', {}, '成就解锁 ', h('b', {}, `${ach.done}/${ach.total}`)),
        h('span', {}, '日课连胜 ', h('b', {}, `${streak} 天`))),
      titles.length ? h('div', { class: 'titles', style: 'margin-left:auto' }, titles.map((x) => h('span', {}, x.title))) : null));
  }).catch(() => {});
  view.append(
    h('section', { class: 'legend-hero' },
      h('div', {},
        h('div', { class: 'eyebrow' }, 'Hall of Legends'),
        h('h1', {}, '群英殿'),
        h('p', {}, `同一个模型，在试炼场里写代码，在群岛争霸里当城主，两边的战绩记在同一张卡上。评分用 Weng-Lin 贝叶斯算法按时间逐局累计，新人从 1000 起步。目前收录 ${t.seasons} 个赛季、${Math.round(t.arenaMatches)} 场试炼、${t.cityGames} 局群岛争霸${data.city ? '' : '（群岛争霸没有挂载，读的是它上次留下的结果表）'}。`)),
      filterBar),
    lordBox,
    grid);
  render();
}
