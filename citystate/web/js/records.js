// 城主榜（原名群英谱；跨两条线的人物卡在试炼场的群英殿）：每位城主（每个模型、每种规则型城主）一张战绩卡，汇总所有打完的对局。
import { h, api, icon, fmtCost, fmtNum, fmtMs } from './ui.js';
import { bus, meta, victoryName, VICTORY_ICON } from './app.js';
import { KIND_NAME } from './series.js';

const pct = (x) => `${Math.round(x * 100)}%`;
const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);

export async function recordsPage(view) {
  const M = await meta();
  const T = M.tables;
  let f = { scope: 'all', players: '', mode: '' };
  try { f = { ...f, ...JSON.parse(localStorage.getItem('cs.records') || '{}') }; } catch {}
  const page = h('div', { class: 'page' });
  view.append(page);
  const filters = h('div', { class: 'row wrap rfilters' });
  const info = h('div', { class: 'hint', style: 'margin:10px 0 16px;line-height:1.7' });
  const box = h('div', { class: 'cards rcards' });
  page.append(
    h('div', { class: 'row', style: 'margin-bottom:6px' }, h('h1', { class: 'h1' }, '城主榜'), h('span', { class: 'spacer' }), h('a', { class: 'btn gold', href: '#/' }, '开系列赛')),
    filters, info, box,
  );

  const seg = (key, opts) => h('div', { class: 'seg' }, opts.map(([v, t]) => h('button', { class: String(f[key]) === String(v) ? 'on' : '', onclick: () => { f[key] = v; try { localStorage.setItem('cs.records', JSON.stringify(f)); } catch {} draw(); } }, t)));

  async function draw() {
    filters.replaceChildren(
      seg('scope', [['all', '全部对局'], ['series', '只算系列赛']]),
      seg('players', [['', '不限人数'], [2, '2 人'], [3, '3 人'], [4, '4 人']]),
      seg('mode', [['', '不限模式'], ['timed', '限年'], ['endless', '无尽']]),
    );
    const q = new URLSearchParams({ scope: f.scope, ...(f.players ? { players: f.players } : {}), ...(f.mode ? { mode: f.mode } : {}) });
    const d = await api(`/api/records?${q}`);
    info.textContent = `${d.games} 局（共 ${d.totalGames} 局打完的对局，其中 ${d.seriesGames} 局属于系列赛）。只统计打完的局，中途停掉的不算。`
      + (f.scope === 'all' ? '单局有座位差，正式比较请切到「只算系列赛」。' : '系列赛里每位参赛者在每个座位上坐的次数一样，座位差已经抵消。')
      + '同一个模型不分接入合并。排名依次比：名次分（第一名 100、最后一名 0）→ 胜率 → 平均得分；不到 5 局的排在后面。';
    box.replaceChildren(...(d.rows.length ? d.rows.map((r, i) => card(r, i)) : [h('div', { class: 'empty' }, f.scope === 'series' ? '还没有打完的系列赛。在议事厅选「系列赛」开一组吧。' : '还没有打完的对局。')]));
  }

  function card(r, i) {
    const llm = r.kind === 'llm';
    const few = r.games < 5;
    const stat = (k, v, title) => h('div', { title }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v));
    const vs = r.vs.slice(0, 5).map((v) => h('div', { class: 'vsr' },
      h('span', { class: 'nm' }, `对 ${v.label}`),
      h('span', { class: 'bar' }, h('i', { style: `width:${(v.ahead / v.games) * 100}%` })),
      h('span', { class: 'n' }, `${v.ahead}/${v.games}`)));
    return h('div', { class: `rcard${i === 0 && r.games ? ' first' : ''}` },
      h('div', { class: 'rtop' },
        h('span', { class: 'rk' }, i + 1),
        h('div', { class: 'who' }, h('b', { title: r.key }, r.label), h('div', { class: 'row', style: 'gap:6px' },
          llm || KIND_NAME[r.kind] !== r.label ? h('span', { class: `chip${llm ? ' gold' : ''}` }, KIND_NAME[r.kind] || r.kind) : h('span', { class: 'chip' }, '规则型'),
          few ? h('span', { class: 'chip', title: '不到 5 局，数字波动很大' }, '样本少') : null)),
        h('span', { class: 'spacer' }),
        h('div', { class: 'wr' }, h('div', { class: 'v' }, pct(r.winRate)), h('div', { class: 'k' }, `胜率 · ${r.wins}/${r.games}`)),
      ),
      h('div', { class: 'rstats' },
        stat('对局', r.games),
        stat('名次分', Math.round(r.avgNorm * 100), '每局按名次给分，第一名 100、最后一名 0，跨人数可比'),
        stat('平均得分', f1(r.avgScore)),
        stat('驳回 / 年', r.years ? f1(r.rejects / r.years) : '—', '被驳回的指令条数，按在场年数平均'),
      ),
      Object.keys(r.winTypes).length ? h('div', { class: 'row wrap', style: 'gap:5px' }, Object.entries(r.winTypes).sort((a, b) => b[1] - a[1]).map(([t, k]) => h('span', { class: 'chip' }, icon(VICTORY_ICON[t] || 'crown', 'sm'), `${victoryName(T, t)} ${k}`))) : h('div', { class: 'dim', style: 'font-size:12.5px' }, '还没赢过'),
      vs.length ? h('div', { class: 'vs' }, h('div', { class: 'k' }, '名次领先对手的局数'), ...vs) : null,
      llm ? h('div', { class: 'rstats sm' },
        stat('每局花费', r.games ? fmtCost(r.cost / r.games) : '—'),
        stat('失败率', r.calls + r.fails ? pct(r.fails / (r.calls + r.fails)) : '—', '模型调用失败（含重试）占全部调用的比例'),
        stat('每次输出', r.calls ? fmtNum(r.completion / r.calls) : '—', '每次调用平均输出 token（推理模型的思考也算）'),
        stat('写满上限', r.overflow, '思考写满输出上限、没给出指令的次数'),
        stat('平均耗时', r.calls ? fmtMs(r.ms / r.calls) || '—' : '—'),
      ) : null,
    );
  }

  await draw();
  const on = (e) => { if (e.detail.summary?.status === 'finished') draw().catch(() => {}); };
  bus.addEventListener('game', on);
  return () => bus.removeEventListener('game', on);
}
