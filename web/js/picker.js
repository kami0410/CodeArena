import { ago, h, modal } from './ui.js';
import { on, store } from './core.js';

// —— 选手面板：像元素周期表 ——
// 行（周期）是赛季，越新越靠上；列（族）是同名选手，同一个选手在不同赛季上下对齐；
// 格子里是该选手在这个赛季的最新一代。最上面一行是擂主和陪练，外部导入的放在最下面单独一行。
export const symOf = (name) => {
  const s = String(name || '?').trim();
  if (/^[㐀-鿿]/.test(s)) return s[0];
  const w = s.replace(/[^A-Za-z0-9]/g, '');
  if (!w) return s[0] || '?';
  return w[0].toUpperCase() + (/[A-Za-z]/.test(w[1] || '') ? w[1].toLowerCase() : '');
};

export function pickerItems(modeId, list) {
  const items = store.state.builtins.filter((b) => !b.modes || b.modes.includes(modeId)).map((b) => ({
    ref: `builtin:${b.id}`, name: b.name, color: b.color, group: b.kind === 'claude' || b.kind === 'nn' ? 'claude' : 'base',
    model: b.kind === 'claude' ? 'Claude' : b.kind === 'nn' ? '神经网络' : '手写', desc: b.desc || '',
  }));
  for (const f of list) {
    const [kind, sid, g] = f.ref.split(':');
    const season = kind === 'season';
    items.push({
      ref: f.ref, color: f.color, createdAt: f.createdAt,
      name: f.name || f.label.split(' · ')[0].replace(/（[^（）]*）$/, ''),
      model: f.model ?? (f.label.match(/（([^（）]+)）$/)?.[1] || ''),
      gen: f.gen ?? (season ? Number(g) + 1 : null),
      group: season ? 'season' : 'import', seasonId: season ? f.seasonId || sid : null, season: f.season,
    });
  }
  return items;
}

export function elTile(it, { on, tag, onclick } = {}) {
  return h(onclick ? 'button' : 'div', {
    class: `el${on ? ' on' : ''}`, style: `--c:${it.color || '#8d97aa'}`, onclick,
    title: [it.name, it.gen ? `第 ${it.gen} 代` : '', it.model, it.season || it.desc].filter(Boolean).join(' · '),
  },
  h('span', { class: 'el-n' }, it.gen ?? ''),
  h('span', { class: 'el-sym' }, symOf(it.name)),
  h('span', { class: 'el-name' }, it.name),
  h('span', { class: 'el-sub' }, it.model || ''),
  tag ? h('span', { class: 'el-tag' }, tag) : null);
}

export function openPicker({ title, items, current, other, otherTag, onPick }) {
  modal((box, close) => {
    box.classList.add('picker');
    const q = h('input', { type: 'search', class: 'picker-q', placeholder: '搜选手、模型或赛季', autocomplete: 'off' });
    const body = h('div', { class: 'picker-body' });
    let first = null;
    const pick = (it) => { onPick(it.ref); close(); };
    const tile = (it) => {
      first ||= it;
      return elTile(it, { on: it.ref === current, tag: it.ref === other ? otherTag : null, onclick: () => pick(it) });
    };
    const render = () => {
      first = null;
      const kw = q.value.trim().toLowerCase();
      const vis = items.filter((it) => !kw || [it.name, it.model, it.season, it.desc].some((x) => String(x || '').toLowerCase().includes(kw)));
      const parts = [];
      const top = [['claude', 'Claude 擂主'], ['base', '基准陪练']].map(([g, label]) => [label, vis.filter((it) => it.group === g)]).filter(([, xs]) => xs.length);
      if (top.length) parts.push(h('div', { class: 'picker-top' }, top.map(([label, xs]) => h('div', {}, h('div', { class: 'picker-lbl' }, label), h('div', { class: 'picker-row' }, xs.map(tile))))));
      const seasonItems = vis.filter((it) => it.group === 'season');
      if (seasonItems.length) {
        const rows = [];
        for (const it of seasonItems) { // 列表已按时间新→旧排好
          let r = rows.find((x) => x.id === it.seasonId);
          if (!r) rows.push((r = { id: it.seasonId, title: it.season, at: it.createdAt, cells: new Map() }));
          r.cells.set(it.name, it);
        }
        const cols = [...new Set(seasonItems.map((it) => it.name))];
        parts.push(h('div', { class: 'picker-lbl' }, `AI 选手 · ${rows.length} 个赛季 · 每格是该赛季最新一代`),
          h('div', { class: 'ptable-wrap' }, h('div', { class: 'ptable', style: `grid-template-columns: var(--plw) repeat(${cols.length}, 76px)` },
            h('div', { class: 'pl ph-corner' }),
            cols.map((c) => h('div', { class: 'ph', title: c }, c)),
            rows.flatMap((r) => [
              h('div', { class: 'pl' }, h('b', { title: r.title }, r.title), h('span', {}, ago(r.at))),
              ...cols.map((c) => (r.cells.has(c) ? tile(r.cells.get(c)) : h('div', { class: 'el-empty' }))),
            ]))));
      }
      const imp = vis.filter((it) => it.group === 'import');
      if (imp.length) parts.push(h('div', { class: 'picker-imports' }, h('div', { class: 'picker-lbl' }, '外部导入'), h('div', { class: 'picker-row wrap' }, imp.map(tile))));
      if (!parts.length) parts.push(h('div', { class: 'empty faint' }, kw ? '没有匹配的选手' : '这个模式还没有选手'));
      body.replaceChildren(...parts);
    };
    q.addEventListener('input', render);
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && first) pick(first); });
    box.append(h('div', { class: 'picker-head' }, h('h3', {}, title), q), body,
      h('div', { class: 'foot' }, h('span', { class: 'faint grow', style: 'font-size:12px' }, '回车选第一个匹配的 · Esc 关闭'), h('button', { class: 'btn', onclick: close }, '关闭')));
    render();
    setTimeout(() => q.focus(), 30);
  });
}
