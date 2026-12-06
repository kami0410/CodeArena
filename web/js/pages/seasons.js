import { STATUS, go, modeName, on, store, view } from '../core.js';
import { ago, fmtCost, h } from '../ui.js';
import { deleteSeasonFlow } from './season.js';

export function seasonRow(s) {
  const pct = s.status === 'done' ? 100 : Math.round(((s.gensDone + (s.current?.total ? s.current.done / s.current.total / 2 : 0)) / s.config.generations) * 100);
  return h('div', { class: 'season-row panel spot', onclick: () => go(`#/season/${s.id}`) },
    h('div', {},
      h('div', { class: 'row' }, h('span', { class: 'title' }, s.title), h('span', { class: `chip ${s.status}` }, STATUS[s.status] || s.status),
        s.status !== 'running' && s.status !== 'queued' ? h('button', { class: 'row-del btn small ghost', title: '删除这个赛季', onclick: (e) => { e.stopPropagation(); deleteSeasonFlow(s); } }, '删除') : null),
      h('div', { class: 'meta' }, h('span', {}, modeName(s.mode)), h('span', {}, `${s.gensDone}/${s.config.generations} 代`), h('span', {}, ago(s.createdAt)), s.usage?.cost ? h('span', {}, `花费 ${fmtCost(s.usage.cost)}`) : null, s.current?.phase && s.status === 'running' ? h('span', { style: 'color:var(--cyan)' }, s.current.phase) : null),
      h('div', { class: 'fighters' }, s.fighters.map((f) => h('span', { class: `fchip${f.out ? ' out' : ''}`, title: f.out ? '已踢出' : '' }, h('i', { class: 'swatch', style: `background:${f.color};color:${f.color}` }), f.name))),
      h('div', { class: 'progress', style: 'margin-top:10px' }, h('i', { style: `width:${pct}%` }))),
    h('div', { class: 'lead' },
      s.leader ? [h('div', { class: 'k' }, s.status === 'done' ? '冠军' : '领先'), h('div', { class: 'who', style: `color:${s.leader.color}` }, s.leader.name), h('div', { class: 'pts' }, `${s.leader.pts}`, h('small', { class: 'faint', style: 'font-size:12px;font-family:var(--font)' }, ' 分'))] : h('span', { class: 'faint' }, '—')));
}

export async function seasonsPage() {
  const list = h('div', { class: 'season-list' });
  view.append(h('div', { class: 'section-title', style: 'margin-top:6px' }, h('h2', {}, '全部赛季'), h('span', { class: 'sub' }, `${store.seasons.length} 个`), h('a', { class: 'btn small right', href: '/api/export', download: true, title: '所有赛季里每位 AI 选手最新一代的代码，按模式和赛季分目录' }, '导出全部代码'), h('button', { class: 'btn small primary', onclick: () => go('#/new') }, '新赛季')), list);
  const render = () => list.replaceChildren(...(store.seasons.length ? store.seasons.map(seasonRow) : [h('div', { class: 'panel empty' }, '还没有赛季')]));
  render();
  const off1 = on('season', render);
  const off2 = on('season-deleted', render);
  return () => { off1(); off2(); };
}
