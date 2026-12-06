import { ago, api, h, highlight, modal, toast } from '../ui.js';
import { go, modeById, modeName, store, view } from '../core.js';
import { shortModel } from '../llm-ui.js';

// —— Opus 擂台 ——
export async function showBotCode(modeId, botId, title) {
  const code = await api(`/api/bots/${modeId}/${botId}`);
  modal((box, close) => {
    box.style.width = 'min(920px, calc(100vw - 32px))';
    box.append(h('h3', {}, title), h('div', { class: 'desc' }, `${code.split('\n').length} 行 · 每次调用限时 30 毫秒`),
      h('pre', { class: 'code', style: 'max-height:62vh;border-radius:10px;border:1px solid var(--line)', html: highlight(code) }),
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, '关闭')));
  });
}

export function wdlBar(w, d, l) {
  const n = w + d + l;
  if (!n) return h('div', { class: 'wdl none' });
  return h('div', { class: 'wdl' }, h('i', { class: 'w', style: `flex:${w}` }), h('i', { class: 'd', style: `flex:${d}` }), h('i', { class: 'l', style: `flex:${l}` }));
}

export async function opusPage() {
  const data = await api('/api/opus');
  const modes = store.state.modes;
  const rows = data.modes.filter((r) => modeById(r.mode));
  const ai = rows.reduce((a, r) => ({ w: a.w + r.vsAI.w, d: a.d + r.vsAI.d, l: a.l + r.vsAI.l }), { w: 0, d: 0, l: 0 });
  const aiN = ai.w + ai.d + ai.l;
  const games = rows.reduce((a, r) => a + r.games, 0);
  const bench = data.bench?.modes || {};
  const benchAll = Object.values(bench).reduce((a, r) => { for (const k of ['veteran', 'rookie']) if (r[k]) { a.w += r[k].w; a.d += r[k].d; a.l += r[k].l; } return a; }, { w: 0, d: 0, l: 0 });
  const upsets = rows.flatMap((r) => r.upsets.map((u) => ({ ...u, mode: r.mode }))).sort((a, b) => (b.time || 0) - (a.time || 0));
  const challengers = rows.flatMap((r) => r.challengers.map((c) => ({ ...c, mode: r.mode })))
    .sort((a, b) => (b.w * 3 + b.d) - (a.w * 3 + a.d) || (a.l - b.l)).slice(0, 12);

  view.append(h('section', { class: 'opus-hero panel' },
    h('div', { class: 'opus-intro' },
      h('div', { class: 'eyebrow' }, 'The Champion'),
      h('h1', {}, 'Opus 5.5 擂台'),
      h('p', {}, `${modes.length} 种对战，每种都有一份 Claude Opus 5.5 亲手写的冠军程序：推演、搜索、对手建模，全部压在 30 毫秒以内。AI 选手只要在赛季里赢下它一局，就会被记进下面的「爆冷」名单。`),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => go('#/new') }, '开赛季挑战擂主'),
        h('button', { class: 'btn', onclick: () => go('#/quick?b=builtin:opus') }, '快速对战'))),
    h('div', { class: 'record beam' },
      h('div', { class: 'k' }, '对 AI 选手'),
      h('div', { class: 'big' }, h('b', { class: 'w' }, ai.w), h('i', {}, '–'), h('b', { class: 'd' }, ai.d), h('i', {}, '–'), h('b', { class: 'l' }, ai.l)),
      h('div', { class: 'lbl' }, h('span', {}, '胜'), h('span', {}, '平'), h('span', {}, '负')),
      wdlBar(ai.w, ai.d, ai.l),
      h('div', { class: 'facts' },
        h('div', {}, h('b', {}, aiN ? `${Math.round((ai.w / aiN) * 100)}%` : '—'), h('span', {}, '胜率')),
        h('div', {}, h('b', {}, games), h('span', {}, '场正式对局')),
        h('div', {}, h('b', {}, upsets.length), h('span', {}, '次爆冷'))),
      data.bench ? h('div', { class: 'bench-note' }, `出厂测试 ${benchAll.w}–${benchAll.d}–${benchAll.l}（对老兵、新兵，${ago(data.bench.updatedAt)}）`) : null)));

  view.append(h('div', { class: 'section-title' }, h('h2', {}, '分项战绩'), h('span', { class: 'sub' }, '正式对局 = 赛季循环赛 + 快速对战')));
  view.append(h('div', { class: 'champ-grid' }, rows.map((r, k) => {
    const m = modeById(r.mode);
    const b = bench[r.mode];
    const n = r.vsAI.w + r.vsAI.d + r.vsAI.l;
    return h('div', { class: 'champ-card panel spot' },
      h('div', { class: 'head' }, h('span', { class: 'idx' }, String(k + 1).padStart(2, '0')), h('div', {}, h('b', {}, m.name), h('small', {}, m.tagline))),
      h('div', { class: 'line' },
        h('span', { class: 'k' }, '对 AI'),
        n ? h('span', { class: 'v' }, h('b', { class: 'w' }, r.vsAI.w), ' – ', h('b', { class: 'd' }, r.vsAI.d), ' – ', h('b', { class: 'l' }, r.vsAI.l)) : h('span', { class: 'v faint' }, '还没有 AI 挑战过')),
      wdlBar(r.vsAI.w, r.vsAI.d, r.vsAI.l),
      b ? h('div', { class: 'bench' },
        h('span', {}, '出厂测试'),
        b.veteran ? h('span', {}, `老兵 ${b.veteran.w}–${b.veteran.d}–${b.veteran.l}`) : null,
        b.rookie ? h('span', {}, `新兵 ${b.rookie.w}–${b.rookie.d}–${b.rookie.l}`) : null,
        h('span', { class: 'faint' }, `最慢 ${Math.max(b.veteran?.slowestMs || 0, b.rookie?.slowestMs || 0)}ms`)) : null,
      h('div', { class: 'actions' },
        h('button', { class: 'btn small', onclick: () => showBotCode(r.mode, 'opus', `Opus 5.5 · ${m.name}`).catch((e) => toast(e.message, 'err')) }, '看代码'),
        h('button', { class: 'btn small ghost', onclick: () => go(`#/quick?mode=${r.mode}&a=builtin:veteran&b=builtin:opus`) }, '老兵 vs Opus'),
        h('button', { class: 'btn small ghost', onclick: () => go(`#/new?mode=${r.mode}`) }, '开赛季')));
  })));

  view.append(...familySection(data, rows));

  view.append(h('div', { class: 'section-title' }, h('h2', {}, '最强挑战者'), h('span', { class: 'sub' }, '按对 Opus 的积分排序（胜 3 平 1）')));
  view.append(challengers.length
    ? h('div', { class: 'panel challengers' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, h('th', {}, '选手'), h('th', {}, '模型'), h('th', {}, '模式'), h('th', {}, '赛季'), h('th', { class: 'num' }, '胜'), h('th', { class: 'num' }, '平'), h('th', { class: 'num' }, '负'))),
      h('tbody', {}, challengers.map((c) => h('tr', { onclick: () => go(`#/season/${c.seasonId}`) },
        h('td', {}, h('span', { class: 'fchip' }, h('i', { class: 'swatch', style: `background:${c.color};color:${c.color}` }), c.name)),
        h('td', { class: 'mono faint' }, shortModel(c.model) || '默认'),
        h('td', {}, modeName(c.mode)),
        h('td', { class: 'faint' }, c.seasonTitle),
        h('td', { class: 'num w' }, c.w), h('td', { class: 'num' }, c.d), h('td', { class: 'num l' }, c.l))))))
    : h('div', { class: 'panel empty' }, '还没有 AI 选手和 Opus 交过手。开赛季时勾上「Opus 5.5」擂主即可。'));

  view.append(h('div', { class: 'section-title' }, h('h2', {}, '爆冷时刻'), h('span', { class: 'sub' }, 'AI 选手赢下 Opus 的对局')));
  view.append(upsets.length
    ? h('div', { class: 'upsets' }, upsets.map((u) => h('a', { class: 'upset panel spot', href: `#/watch/${u.replayId}` },
      h('i', { class: 'swatch', style: `background:${u.color || 'var(--gold)'};color:${u.color || 'var(--gold)'}` }),
      h('div', {}, h('b', {}, u.name), h('span', { class: 'faint' }, [modeName(u.mode), u.seasonTitle, u.gen ? `第 ${u.gen} 代` : null, u.model ? shortModel(u.model) : null].filter(Boolean).join(' · '))),
      h('span', { class: 'score mono' }, u.scores.join(' : ')),
      h('span', { class: 'go' }, '看回放 →'))))
    : h('div', { class: 'panel empty' }, '还没有 AI 赢过 Opus。'));
}

// Claude 同门：Opus / Sonnet / Haiku 各自独立写的程序，出厂对打 + 正式对局里 Opus 对它们的战绩
export const FAMILY = ['opus', 'sonnet', 'haiku'];
export function familySection(data, rows) {
  const metas = Object.fromEntries((data.builtins || store.state.builtins).map((b) => [b.id, b]));
  const fam = FAMILY.filter((id) => metas[id]);
  const nm = (id) => metas[id]?.name || id;
  const tag = (id) => h('span', { class: 'fam-tag', style: `--c:${metas[id]?.color || '#999'}` }, nm(id).replace(' 5.5', ''));
  const head = [h('div', { class: 'section-title' }, h('h2', {}, 'Claude 同门'), h('span', { class: 'sub' }, 'Sonnet 5.5、Haiku 5.5 各自由子代理独立写成，没看过 Opus 的代码'))];
  // 正式对局（赛季 + 快速对战）里 Opus 对同门的总战绩
  const live = Object.fromEntries(fam.slice(1).map((id) => [id, rows.reduce((a, r) => { const x = r.family?.[id]; if (x) { a.w += x.w; a.d += x.d; a.l += x.l; } return a; }, { w: 0, d: 0, l: 0 })]));
  const liveLine = fam.slice(1).filter((id) => live[id].w + live[id].d + live[id].l).map((id) => `对 ${nm(id)} ${live[id].w}–${live[id].d}–${live[id].l}`);
  const fm = data.family?.modes;
  if (!fm) return [...head, h('div', { class: 'panel empty' }, '还没跑同门出厂测试：在项目目录运行 node scripts/bench-claude.js')];
  const pairs = [];
  for (let i = 0; i < fam.length; i++) for (let j = i + 1; j < fam.length; j++) pairs.push([fam[i], fam[j]]);
  const rec = (x) => (x ? `${x.w}–${x.d}–${x.l}` : '—');
  const cell = (modeId, a, b) => {
    const x = fm[modeId]?.pairs?.[`${a}-${b}`];
    if (!x) return h('td', { class: 'faint' }, '—');
    const lead = x.w > x.l ? a : x.l > x.w ? b : null;
    return h('td', { class: 'fam-cell', title: `点击：${nm(a)} vs ${nm(b)} 快速对战`, onclick: () => go(`#/quick?mode=${modeId}&a=builtin:${b}&b=builtin:${a}`) },
      h('div', { class: 'fam-rec' }, h('b', { class: 'w' }, x.w), '–', h('b', { class: 'd' }, x.d), '–', h('b', { class: 'l' }, x.l), lead ? h('span', { class: 'fam-lead', style: `color:${metas[lead].color}` }, `${nm(lead).replace(' 5.5', '')} 占优`) : h('span', { class: 'fam-lead faint' }, '平分秋色')),
      wdlBar(x.w, x.d, x.l));
  };
  return [...head, h('div', { class: 'panel challengers fam' },
    liveLine.length ? h('div', { class: 'fam-live' }, h('span', { class: 'faint' }, 'Opus 正式对局'), liveLine.join(' · ')) : null,
    h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, h('th', {}, '模式'), pairs.map(([a, b]) => h('th', {}, tag(a), h('span', { class: 'faint' }, ' 对 '), tag(b))), h('th', {}, '各自打老兵'), h('th', {}, '代码'))),
      h('tbody', {}, rows.map((r) => {
        const solo = fm[r.mode]?.solo || {};
        return h('tr', { class: 'fam-row' },
          h('td', {}, h('b', {}, modeName(r.mode))),
          pairs.map(([a, b]) => cell(r.mode, a, b)),
          h('td', { class: 'fam-solo' }, fam.filter((id) => solo[id]).map((id) => h('div', {}, tag(id), h('span', { class: 'mono' }, rec(solo[id].veteran)), h('span', { class: 'faint' }, ` ${solo[id].veteran?.slowestMs ?? '-'}ms`)))),
          h('td', {}, h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, fam.slice(1).filter((id) => metas[id]?.modes?.includes(r.mode)).map((id) =>
            h('button', { class: 'btn small ghost', onclick: (e) => { e.stopPropagation(); showBotCode(r.mode, id, `${nm(id)} · ${modeName(r.mode)}`).catch((er) => toast(er.message, 'err')); } }, nm(id).replace(' 5.5', ''))))));
      }))),
    h('div', { class: 'fam-foot faint' }, `出厂测试：每个种子正反位各一局，共 ${data.family.seeds * 2} 局一组 · ${ago(data.family.updatedAt)}`))];
}
