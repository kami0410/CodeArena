import { api, ago, h } from '../ui.js';
import { go, view } from '../core.js';

// —— 闯关与成就：每座试炼场一串关卡，依次击败内置机器人；成就从全部战绩里现算 ——
const OPP = {
  'builtin:rookie': { name: '新兵', color: '#8d97aa' },
  'builtin:veteran': { name: '老兵', color: '#e0b46a' },
  'builtin:haiku': { name: 'Haiku 5.5', color: '#ff9ecf' },
  'builtin:sonnet': { name: 'Sonnet 5.5', color: '#b5e655' },
  'builtin:opus': { name: 'Opus 5.5', color: '#ff7a59' },
};

export async function trialsPage() {
  const data = await api('/api/trials');
  const { trials, venueNames, achievements: A, scenarios = [], city = false, daily = null } = data;
  let focus = null; // `${mode}|${index}`：展开剧情的关卡

  const root = h('div');
  view.append(root);

  function stageNode(m, s, i, n) {
    const o = OPP[s.opp] || { name: s.opp, color: '#888' };
    const key = `${m}|${i}`;
    const state = s.cleared ? 'cleared' : s.unlocked ? 'open' : 'locked';
    return h('button', {
      type: 'button', class: `tstage ${state}${focus === key ? ' focus' : ''}`, style: `--c:${o.color}`,
      title: s.unlocked ? s.story : '先通过上一关',
      onclick: () => { focus = focus === key ? null : key; draw(); },
    },
    h('span', { class: 'tnum' }, s.cleared ? '✓' : String(i + 1)),
    h('span', { class: 'trank' }, s.rank),
    h('span', { class: 'topp' }, o.name),
    i < n - 1 ? h('i', { class: 'tlink' }) : null);
  }

  function venue(m) {
    const st = trials[m];
    const cleared = st.filter((s) => s.cleared).length;
    const fi = focus?.startsWith(`${m}|`) ? Number(focus.split('|')[1]) : st.findIndex((s) => !s.cleared && s.unlocked);
    const cur = st[fi];
    const detail = cur ? h('div', { class: 'tdetail' },
      h('div', { class: 'tstory' }, cur.unlocked ? cur.story : '这一关还锁着：先通过上一关。'),
      h('div', { class: 'trow' },
        h('span', { class: 'faint' }, cur.cleared ? `已于${ago(cur.at)}通过 · 共挑战 ${cur.tries} 次` : cur.tries ? `已挑战 ${cur.tries} 次` : '还没挑战过'),
        h('span', { class: 'spacer' }),
        cur.replayId ? h('button', { class: 'btn small ghost', onclick: () => go(`#/watch/${cur.replayId}`) }, '看过关录像') : null,
        cur.unlocked ? h('button', { class: `btn small${cur.cleared ? '' : ' primary'}`, onclick: () => go(`#/play?mode=${m}&opp=${encodeURIComponent(cur.opp)}&side=0&speed=1`) }, cur.cleared ? '再打一次' : '挑战') : null))
      : h('div', { class: 'tdetail' }, h('div', { class: 'tstory' }, `${venueNames[m]}已全部通关。`));
    return h('div', { class: `panel tvenue${cleared === st.length ? ' done' : ''}`, 'data-mode': m },
      h('div', { class: 'thead' }, h('b', {}, venueNames[m]), h('span', { class: 'faint' }, `${cleared} / ${st.length}`)),
      h('div', { class: 'tladder' }, st.map((s, i) => stageNode(m, s, i, st.length))),
      detail);
  }

  async function startScenario(sc, btn) {
    btn.disabled = true;
    try {
      const { id } = await api('/city/api/games', { method: 'POST', body: { scenario: sc.id, name: '亲自执政' } });
      location.href = `/city/#/g/${id}`;
    } catch (e) { btn.disabled = false; alert(e.message); }
  }

  function scenario(sc, i) {
    const stars = '★'.repeat(sc.level) + '☆'.repeat(Math.max(0, 5 - sc.level));
    const meta = `${sc.players} 城 · ${sc.years ? `${sc.years} 年` : '无尽'} · 难度 ${stars}`;
    return h('div', { class: `panel tvenue tscn${sc.cleared ? ' done' : ''}`, 'data-n': String(i + 1) },
      h('div', { class: 'thead' }, h('b', {}, `第 ${i + 1} 关 · ${sc.name}`), h('span', { class: 'faint' }, sc.cleared ? '✓ 已通关' : sc.tries ? `挑战 ${sc.tries} 次` : '未挑战')),
      h('div', { class: 'faint', style: 'font-size:12px' }, meta),
      h('div', { class: 'tdetail' },
        h('div', { class: 'tstory' }, sc.intro),
        h('div', { class: 'tgoal' }, '目标：', sc.goalText),
        h('div', { class: 'trow' },
          h('span', { class: 'faint' }, sc.cleared ? `${ago(sc.at)}通关` : '你坐金狮城（A 座）'),
          h('span', { class: 'spacer' }),
          sc.gameId ? h('button', { class: 'btn small ghost', onclick: () => { location.href = `/city/#/g/${sc.gameId}`; } }, '看通关史书') : null,
          city ? h('button', { class: `btn small${sc.cleared ? '' : ' primary'}`, onclick: (e) => startScenario(sc, e.currentTarget) }, sc.cleared ? '再来一局' : '开局') : null)));
  }

  function ach(a) {
    const p = a.progress && !a.done ? h('div', { class: 'aprog' }, h('i', { style: `width:${(a.progress[0] / Math.max(1, a.progress[1])) * 100}%` }), h('span', {}, `${a.progress[0]}/${a.progress[1]}`)) : null;
    return h('div', { class: `ach${a.done ? ' done' : ''}` },
      h('div', { class: 'aico' }, a.done ? '★' : '☆'),
      h('div', { class: 'abody' },
        h('b', {}, a.name, a.title ? h('span', { class: 'atitle' }, `称号：${a.title}`) : null),
        h('span', { class: 'adesc' }, a.desc),
        a.done && a.at ? h('span', { class: 'faint', style: 'font-size:11.5px' }, `${ago(a.at)}达成`) : p));
  }

  function dailyCard() {
    const t = daily.today, o = OPP[t.opp] || { name: t.opp, color: '#888' }, P = daily.progress;
    return h('div', { class: 'panel tdaily' },
      h('div', { class: 'thead' }, h('b', {}, `今日挑战 · ${t.date} ${t.weekday}`), h('span', { class: 'faint' }, t.won ? '✓ 今天已过关' : t.tries ? `今天挑战 ${t.tries} 次` : '今天还没挑战')),
      h('div', { class: 'trow', style: 'flex-wrap:wrap;gap:10px' },
        h('span', { class: 'chip gold' }, venueNames[t.mode] || t.mode),
        h('span', { class: 'chip', style: `color:${o.color}` }, `对手 ${o.name}`),
        h('span', { class: 'chip' }, `你是 P${t.side + 1}`),
        h('span', { class: 'faint' }, `所有人同一张地图（种子 ${t.seed}），标准速度获胜才算过关`),
        h('span', { class: 'spacer' }),
        t.replayId ? h('button', { class: 'btn small ghost', onclick: () => go(`#/watch/${t.replayId}`) }, '看过关录像') : null,
        h('button', { class: `btn small${t.won ? '' : ' primary'}`, onclick: () => go(`#/play?daily=${t.date}`) }, t.won ? '再打一次' : '开始挑战')),
      h('div', { class: 'tweek' }, daily.days.slice().reverse().map((d) => h('span', { class: `tday${d.won ? ' won' : d.tries ? ' tried' : ''}${d.date === t.date ? ' today' : ''}`, title: `${d.date} ${venueNames[d.mode] || d.mode} · ${(OPP[d.opp] || {}).name || d.opp}${d.won ? ' · 已过关' : d.tries ? ` · 挑战 ${d.tries} 次` : ''}` }, d.weekday.slice(1)))),
      h('div', { class: 'faint', style: 'font-size:12.5px' }, `当前连胜 ${P.streak} 天 · 最长连胜 ${P.bestStreak} 天 · 累计过关 ${P.wins} 天`));
  }

  function draw() {
    const groups = [['arena', '试炼场'], ['city', '群岛争霸']];
    root.replaceChildren(
      daily ? h('div', { class: 'section-title', style: 'margin-top:4px' }, h('h2', {}, '每日挑战'), h('span', { class: 'sub' }, '每天一题：试炼场、对手、地图都定好了，周一最简单，周末最难')) : null,
      daily ? dailyCard() : null,
      h('div', { class: 'section-title' }, h('h2', {}, '闯关'), h('span', { class: 'sub' }, '亲自上场，从新兵一路打到擂主。以标准速度获胜才算过关，以前赢过的也算数')),
      h('div', { class: 'tgrid' }, Object.keys(trials).map(venue)),
      scenarios.length ? h('div', { class: 'section-title' }, h('h2', {}, '城邦剧本'), h('span', { class: 'sub' }, `亲自执政，在设定好的残局里完成目标 · 已通关 ${scenarios.filter((x) => x.cleared).length} / ${scenarios.length}`)) : null,
      scenarios.length ? h('div', { class: 'tgrid' }, scenarios.map(scenario)) : null,
      h('div', { class: 'section-title' }, h('h2', {}, '成就'), h('span', { class: 'sub' }, `已达成 ${A.done} / ${A.total}`),
        A.titles.length ? h('span', { class: 'tlist' }, '已得称号：', A.titles.map((t) => h('span', { class: 'chip gold' }, t.title))) : null),
      ...groups.map(([g, label]) => h('div', { class: 'stack', style: 'gap:8px;margin-bottom:18px' },
        h('div', { class: 'faint', style: 'font-size:13px;letter-spacing:.1em' }, label),
        h('div', { class: 'ach-grid' }, A.list.filter((a) => a.group === g).sort((a, b) => b.done - a.done).map(ach)))));
  }
  draw();
}
