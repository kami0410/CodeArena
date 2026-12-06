// 轮换座位系列赛：议事厅里的系列赛设置、系列页（系列榜、对局矩阵、座位表）、编年史馆里的系列卡。
import { h, api, toast, icon, shield, modal, fmtCost, fmtNum, ago } from './ui.js';
import { bus, meta, statusBadge, victoryName, VICTORY_ICON } from './app.js';

export const KIND_NAME = { llm: '大模型', steward: '老总管', emperor: '皇上', rookie: '见习城主', human: '亲自执政' };
const pct = (x) => `${Math.round(x * 100)}%`;
const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);

// —— 议事厅：系列赛的额外设置 ——
// st.rounds、st.concurrency 存在开局设置里；changed() 让议事厅重新估价
export function seriesSettings(st, players, changed) {
  st.rounds = Math.max(1, Math.min(10, Number(st.rounds) || 1));
  st.concurrency = st.concurrency === 2 ? 2 : 1;
  const games = () => st.rounds * players();
  const label = h('b', { class: 'num' }, String(st.rounds));
  const total = h('span', { class: 'dim' });
  const drawTotal = () => { total.textContent = `轮 · 共 ${games()} 局`; };
  drawTotal();
  const conc = h('div', { class: 'seg' });
  const drawConc = () => conc.replaceChildren(...[[1, '一局一局打'], [2, '两局同时打']].map(([k, t]) => h('button', { class: st.concurrency === k ? 'on' : '', onclick: () => { st.concurrency = k; drawConc(); changed(); } }, t)));
  drawConc();
  const box = h('div', { class: 'field series-box' },
    h('label', { class: 'field' },
      h('span', { class: 'row' }, '轮数', h('span', { class: 'spacer' }), label, total),
      h('input', { type: 'range', min: 1, max: 10, value: st.rounds, oninput: (e) => { st.rounds = Number(e.target.value); label.textContent = st.rounds; drawTotal(); changed(); } })),
    h('div', { class: 'row' }, '并发', h('span', { class: 'spacer' }), conc),
    h('div', { class: 'hint', style: 'line-height:1.7' }, '每一轮的几局用同一个种子（同一张地图、同一副灾异牌），每位参赛者在每个座位上各坐一次，座位差和地图运气一起抵消。换轮才换种子。花费上限算在整个系列上；某局停下（余额不足、出错、你手动停）时整个系列暂停，点“继续”从那局接着打。'),
  );
  box.refresh = drawTotal;
  return box;
}

export function seriesEstimate(e) {
  const per = `每局 ${e.perGame.calls} 次调用、约 ${fmtCost(e.perGame.cost)}${e.endless ? `（无尽模式按 ${e.years} 年估）` : ''}。`;
  return [
    h('div', {}, h('div', { class: 'k' }, '局数'), h('div', { class: 'v' }, `${e.games} 局`)),
    h('div', {}, h('div', { class: 'k' }, '预计花费'), h('div', { class: 'v gold' }, fmtCost(e.cost))),
    h('div', {}, h('div', { class: 'k' }, '模型调用'), h('div', { class: 'v' }, `${fmtNum(e.calls)} 次`)),
    h('div', {}, h('div', { class: 'k' }, '花费上限'), h('div', { class: 'v' }, e.budget ? fmtCost(e.budget) : '不限')),
    h('div', { class: 'note' }, e.calls ? `${e.players} 位参赛者 × ${e.rounds} 轮。${per}最坏情况（每次都写满上限）约 ${fmtCost(e.worst)}。${e.budget ? `整个系列花到 ${fmtCost(e.budget)} 会自动暂停。` : '建议设一个花费上限。'}` : '没有模型参赛者，不花钱。规则型城主之间的系列赛几秒钟就能打完。'),
  ];
}

// —— 编年史馆：系列卡 ——
export function seriesCard(s) {
  const badge = statusBadge({ status: s.status === 'running' ? 'running' : s.status, live: null, year: 0 });
  // 系列的状态文字和单局不同，换掉徽章里的文字
  const text = { running: `进行中 · 第 ${s.done + 1}/${s.total} 局`, finished: '已打完', stopped: '已暂停', interrupted: '服务重启时中断', error: '出错' }[s.status];
  if (text) badge.lastChild.textContent = text;
  return h('a', { class: 'gcard scard', href: `#/s/${s.id}` },
    h('div', { class: 'top' }, badge, h('span', { class: 'spacer' }), h('span', { class: 'when' }, ago(s.createdAt))),
    h('div', { class: 'gtitle' }, icon('crown'), h('div', {},
      h('b', {}, '轮换座位系列赛'),
      h('div', { class: 'gsub' }, s.leader ? `${s.leader.label} ${s.status === 'finished' ? '夺魁' : '领先'} · ${s.leader.wins} 胜` : '还没有打完的局'))),
    h('div', { class: 'row wrap', style: 'gap:6px' }, s.contestants.map((c) => h('span', { class: `chip${c.kind === 'llm' ? ' gold' : ''}` }, c.label))),
    h('div', { class: 'progress' }, h('i', { style: `width:${s.total ? (s.done / s.total) * 100 : 0}%` })),
    h('div', { class: 'row dim gfoot' }, `${s.players} 人 × ${s.rounds} 轮 = ${s.total} 局 · ${s.endless ? '无尽' : `${s.years} 年`} · 种子 ${s.seed}`, h('span', { class: 'spacer' }), s.cost ? fmtCost(s.cost) : ''),
  );
}

// —— 系列页 ——
export async function seriesPage(view, id) {
  const M = await meta();
  const T = M.tables;
  const page = h('div', { class: 'page' });
  view.append(page);
  let S = await api(`/api/series/${id}`);

  const head = h('div', { class: 'ghead' });
  const err = h('div');
  const standBox = h('div', { class: 'panel pad' });
  const gridBox = h('div', { class: 'panel pad' });
  const seatBox = h('div', { class: 'panel pad' });
  page.append(head, err,
    h('div', { class: 'divider-title' }, h('span', {}, '系列榜')), standBox,
    h('div', { class: 'divider-title' }, h('span', {}, '对局')), gridBox,
    h('div', { class: 'divider-title' }, h('span', {}, '各座位得分')), seatBox);

  const seatCity = (i) => S.seats[i];
  const contestant = (x, seatId) => S.contestants[x.order[S.seats.findIndex((c) => c.id === seatId)]];

  function draw() {
    const live = S.status === 'running';
    const btns = [];
    if (live) btns.push(h('button', { class: 'btn danger sm', onclick: () => confirmBox('暂停系列赛？', '正在进行的那局会停在当前年份，之后点“继续”从那里接着打。', '暂停', async () => { await api(`/api/series/${id}/stop`, { method: 'POST' }); toast('已暂停'); }) }, icon('pause', 'sm'), '暂停'));
    else if (S.status !== 'finished') btns.push(h('button', { class: 'btn gold sm', onclick: () => resume() }, icon('play', 'sm'), `从第 ${S.done + 1} 局继续`));
    if (!live) btns.push(h('button', { class: 'btn ghost sm', onclick: () => confirmBox('删除这个系列赛？', `系列里的 ${S.schedule.filter((x) => x.gameId).length} 局对局存档也会一起删掉，无法恢复。`, '删除', async () => { await api(`/api/series/${id}`, { method: 'DELETE' }); location.hash = '#/games'; }) }, '删除'));
    const vics = (S.config.victories || []).map((v) => h('span', { class: 'chip', title: T.VICTORIES[v].name, style: 'padding:0 7px' }, icon(VICTORY_ICON[v], 'sm')));
    const badge = statusBadge({ status: S.status, live: null, year: 0 });
    const text = { running: `进行中 · 第 ${Math.min(S.done + 1, S.total)}/${S.total} 局`, finished: '已打完', stopped: '已暂停', interrupted: '服务重启时中断', error: '出错' }[S.status];
    if (text) badge.lastChild.textContent = text;
    head.replaceChildren(
      h('div', { class: 'yr' }, '系列赛', h('small', {}, `${S.players} 人 × ${S.rounds} 轮 = ${S.total} 局`)),
      badge,
      h('div', { class: 'meta' },
        h('span', { class: 'chip', title: '每一轮用「种子-r轮数」，同一轮的几局地图和灾异牌完全相同' }, icon('dice', 'sm'), S.seed),
        h('span', { class: 'chip' }, S.endless ? '无尽模式' : `每局 ${S.years} 年`),
        h('span', { class: 'chip' }, `温度 ${S.config.temperature} · 输出上限 ${S.config.maxTokens}`),
        vics.length ? h('span', { class: 'row', style: 'gap:3px', title: '启用的霸业' }, ...vics) : null,
        h('span', { class: 'chip gold' }, `已花 ${fmtCost(S.cost)}${S.budget != null ? ` / 上限 ${fmtCost(S.budget)}` : ''}`),
        S.concurrency === 2 ? h('span', { class: 'chip' }, '两局同时打') : null,
      ),
      h('span', { class: 'spacer' }),
      ...btns,
    );
    err.replaceChildren(...(S.error ? [h('div', { class: 'errline' }, S.error)] : []));
    drawStandings();
    drawGrid();
    drawSeats();
  }

  function drawStandings() {
    const rows = S.standings;
    const n = S.players;
    standBox.replaceChildren(h('div', { class: 'tblwrap' }, h('table', { class: 'stbl' },
      h('thead', {}, h('tr', {},
        h('th', {}, '#'), h('th', { class: 'l' }, '参赛者'), h('th', {}, '局数'), h('th', {}, '胜局'),
        h('th', { title: `每局按名次给分：第 1 名 ${n - 1} 分 … 最后一名 0 分` }, '平均名次分'),
        h('th', {}, '平均得分'), h('th', { class: 'l' }, '胜法'),
        h('th', { title: '被驳回的指令条数（每年平均）' }, '驳回 / 年'), h('th', {}, '花费'))),
      h('tbody', {}, rows.map((r, i) => h('tr', { class: i === 0 && r.wins ? 'top' : '' },
        h('td', { class: 'rk' }, i + 1),
        h('td', { class: 'l' }, h('b', {}, r.label), KIND_NAME[r.kind] !== r.label ? h('small', {}, KIND_NAME[r.kind] || r.kind) : null),
        h('td', {}, r.games),
        h('td', { class: 'big' }, r.wins),
        h('td', {}, r.games ? r.avgPoints.toFixed(2) : '—'),
        h('td', {}, r.games ? f1(r.avgScore) : '—'),
        h('td', { class: 'l' }, Object.entries(r.winTypes || {}).map(([t, k]) => h('span', { class: 'chip', style: 'margin-right:4px' }, icon(VICTORY_ICON[t] || 'crown', 'sm'), `${victoryName(T, t)} ${k}`))),
        h('td', {}, r.years ? f1(r.rejects / r.years) : '—'),
        h('td', {}, r.cost ? fmtCost(r.cost) : '—'),
      ))),
    )), h('div', { class: 'hint', style: 'margin-top:10px' }, '排名依次比：胜局 → 平均名次分 → 平均得分。只算打完的局。'));
  }

  function drawGrid() {
    const K = S.players;
    const cols = Array.from({ length: K }, (_, j) => j);
    const rounds = Array.from({ length: S.rounds }, (_, r) => r + 1);
    gridBox.replaceChildren(h('div', { class: 'tblwrap' }, h('table', { class: 'stbl sgrid' },
      h('thead', {}, h('tr', {}, h('th', { class: 'l' }, '轮'), cols.map((j) => h('th', { class: 'l' }, `第 ${j + 1} 局`)))),
      h('tbody', {}, rounds.map((r) => h('tr', {},
        h('td', { class: 'l rk' }, `第 ${r} 轮`, h('small', {}, `${S.seed}-r${r}`)),
        cols.map((j) => {
          const x = S.schedule.find((y) => y.round === r && y.rotation === j);
          return h('td', { class: 'l' }, cell(x));
        }),
      ))),
    )), h('div', { class: 'hint', style: 'margin-top:10px' }, '同一行的几局是同一张地图；每一列把参赛者整体换一个座位。点格子看那一局的回放。'));
  }

  function cell(x) {
    const g = x.game;
    const lineup = h('div', { class: 'lineup' }, S.seats.map((c, i) => h('span', { title: `${c.name}（${c.id} 座）：${S.contestants[x.order[i]].label}` }, shield(c, 13), S.contestants[x.order[i]].label.split('/').pop())));
    if (!x.gameId || !g) return h('div', { class: 'gcell pending' }, h('div', { class: 'dim' }, '未开始'), lineup);
    let top;
    if (g.status === 'finished' && g.winner) {
      const c = contestant(x, g.winner.id);
      top = h('div', { class: 'row', style: 'gap:6px' }, icon(VICTORY_ICON[g.winner.type] || 'crown', 'sm'), h('b', {}, c?.label || g.winner.id), h('span', { class: 'dim' }, `${victoryName(T, g.winner.type)} · 第 ${g.winner.year} 年`));
    } else {
      const map = { running: `进行中 · 第 ${g.year} 年`, waiting: `进行中 · 第 ${g.year} 年`, paused: '网络暂停，稍后自动续跑', stopped: '已停止', interrupted: '中断', error: '出错', finished: '已结束' };
      top = h('div', { class: `row ${g.status === 'running' ? 'live' : 'dim'}`, style: 'gap:6px' }, map[g.status] || g.status);
    }
    return h('a', { class: `gcell ${g.status}`, href: `#/g/${x.gameId}` }, top, lineup);
  }

  function drawSeats() {
    const rows = S.standings.slice().sort((a, b) => a.index - b.index);
    seatBox.replaceChildren(h('div', { class: 'tblwrap' }, h('table', { class: 'stbl' },
      h('thead', {}, h('tr', {}, h('th', { class: 'l' }, '参赛者'), S.seats.map((c) => h('th', {}, h('span', { class: 'row', style: 'gap:5px;justify-content:flex-end' }, shield(c, 14), `${c.name}`))))),
      h('tbody', {}, rows.map((r) => h('tr', {},
        h('td', { class: 'l' }, h('b', {}, r.label)),
        S.seats.map((c) => {
          const b = r.bySeat?.[c.id];
          return h('td', { title: b ? `${b.games} 局，胜 ${b.wins}` : '' }, b ? `${f1(b.score / b.games)}${b.wins ? ` · ${b.wins} 胜` : ''}` : '—');
        }),
      ))),
    )), h('div', { class: 'hint', style: 'margin-top:10px' }, '每格是这位参赛者坐在那个座位上的平均得分。一轮打完后每人每座都坐过一次，同一行各列差不多说明座位差已经抵消。'));
  }

  async function resume(body = {}) {
    try {
      await api(`/api/series/${id}/resume`, { method: 'POST', body });
      toast('系列赛继续');
      await reload();
    } catch (e) {
      if (/花费上限/.test(e.message) || (S.budget != null && S.cost >= S.budget)) raiseBudget();
      else toast(e.message, 'bad');
    }
  }
  function raiseBudget() {
    modal('调高系列花费上限', (body, close) => {
      const inp = h('input', { type: 'number', step: 0.1, min: 0, value: String(Math.ceil((Math.max(S.cost, S.budget || 0) + 0.5) * 10) / 10), style: 'width:120px' });
      body.append(
        h('p', { class: 'muted', style: 'margin:4px 0 12px;line-height:1.7' }, `这个系列已经花了 ${fmtCost(S.cost)}${S.budget != null ? `，上限 ${fmtCost(S.budget)}` : ''}。设一个新的上限再继续（留空 = 不限）。`),
        h('div', { class: 'row' }, '新上限（美元）', inp, h('span', { class: 'spacer' }),
          h('button', { class: 'btn ghost', onclick: close }, '算了'),
          h('button', { class: 'btn gold', onclick: async () => { close(); await resume({ budget: inp.value }); } }, '继续')));
    });
  }
  function confirmBox(title, text, ok, fn) {
    modal(title, (body, close) => {
      body.append(h('p', { class: 'muted', style: 'margin:4px 0 14px;line-height:1.7' }, text),
        h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn ghost', onclick: close }, '算了'),
          h('button', { class: 'btn danger', onclick: async () => { close(); try { await fn(); } catch (e) { toast(e.message, 'bad'); } } }, ok)));
    });
  }

  async function reload() {
    S = await api(`/api/series/${id}`);
    draw();
  }
  let timer = null;
  const soon = () => { if (!timer) timer = setTimeout(() => { timer = null; reload().catch(() => {}); }, 600); };
  const onSeries = (e) => { if (e.detail.id === id) soon(); };
  const onGame = (e) => { if (e.detail.summary?.series?.id === id) soon(); };
  bus.addEventListener('series', onSeries);
  bus.addEventListener('year', onGame);
  bus.addEventListener('game', onGame);
  draw();
  return () => {
    clearTimeout(timer);
    bus.removeEventListener('series', onSeries);
    bus.removeEventListener('year', onGame);
    bus.removeEventListener('game', onGame);
  };
}
