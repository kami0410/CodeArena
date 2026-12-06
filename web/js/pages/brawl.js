import { ago, api, h, toast } from '../ui.js';
import { elTile, openPicker, pickerItems } from '../picker.js';
import { go, store, view } from '../core.js';

// —— 四人乱斗：四个程序同场混战，按名次给分 ——
const MEDAL = ['#ffd36b', '#d9e2ef', '#e0995a', '#7d8597'];

export async function brawlPage(q) {
  const modes = store.state.ffa || [];
  if (!modes.length) { view.append(h('div', { class: 'panel panel-pad' }, '这个版本还没有乱斗模式')); return null; }
  const mode = modes.find((m) => m.id === q.get('mode')) || modes[0];
  const n = mode.players;
  const st = { seats: ['builtin:opus', 'builtin:veteran', 'builtin:veteran', 'builtin:rookie'].slice(0, n), items: [] };
  const find = (ref) => st.items.find((it) => it.ref === ref);
  const btns = st.seats.map(() => h('button', { class: 'slot-pick' }));
  const renderSlots = () => btns.forEach((btn, k) => {
    const it = find(st.seats[k]);
    btn.style.setProperty('--c', it?.color || '#8d97aa');
    btn.replaceChildren(it ? elTile(it) : h('div', { class: 'el-empty' }),
      h('div', { class: 'slot-meta' }, h('b', {}, it?.name || '未选择'), h('span', {}, it ? (it.group === 'claude' ? 'Claude 擂主' : it.group === 'base' ? '基准陪练' : it.season || '') : '')),
      h('span', { class: 'slot-caret' }, '更换'));
  });
  st.items = pickerItems(mode.id, await api(`/api/fighters?mode=${mode.id}`));
  st.seats = st.seats.map((ref) => (find(ref) ? ref : st.items[0]?.ref));
  renderSlots();
  btns.forEach((btn, k) => {
    btn.onclick = () => openPicker({
      title: `选择 ${k + 1} 号位 · ${mode.name}`, items: st.items, current: st.seats[k],
      onPick: (ref) => { st.seats[k] = ref; renderSlots(); },
    });
  });
  const seedIn = h('input', { type: 'text', placeholder: '留空随机' });
  const go1 = h('button', { class: 'btn primary big' }, '开打');
  const runOne = async () => api('/api/brawl', { method: 'POST', body: { mode: mode.id, bots: st.seats, seed: seedIn.value.trim() || null } });
  go1.onclick = async () => {
    go1.disabled = true;
    try { const r = await runOne(); go(`#/watch/${r.replayId}`); } catch (e) { toast(e.message, 'err'); go1.disabled = false; }
  };
  // 连打十局：轮换座位，看谁的总积分高（座位轮换抵消出生点的差别）
  const series = h('button', { class: 'btn' }, '连打 10 局');
  const seriesOut = h('div', { class: 'brawl-series' });
  series.onclick = async () => {
    series.disabled = true; go1.disabled = true;
    const base = st.seats.slice(), tally = new Map();
    for (let g = 0; g < 10; g++) {
      seriesOut.replaceChildren(h('div', { class: 'faint' }, `第 ${g + 1} / 10 局进行中…`));
      const rot = base.map((_, k) => base[(k + g) % n]);
      try {
        const r = await api('/api/brawl', { method: 'POST', body: { mode: mode.id, bots: rot } });
        r.players.forEach((p, k) => {
          const key = rot[k];
          const t = tally.get(key) || { ref: key, name: find(key)?.name || p.name, color: find(key)?.color || p.color, pts: 0, wins: 0, games: 0 };
          t.pts += p.points; t.games++; if (p.place === 1) t.wins++;
          tally.set(key, t);
        });
      } catch (e) { toast(e.message, 'err'); break; }
    }
    const rows = [...tally.values()].sort((a, b) => b.pts - a.pts);
    seriesOut.replaceChildren(h('div', { class: 'brawl-table' }, ...rows.map((t, i) => h('div', { class: 'brawl-trow', style: `--pc:${t.color}` },
      h('b', { style: `color:${MEDAL[i] || '#888'}` }, String(i + 1)), h('span', {}, t.name), h('em', {}, `${t.pts} 分 · 第一 ${t.wins} 次 / ${t.games} 局`)))));
    series.disabled = false; go1.disabled = false;
    loadRecent();
  };
  const recent = h('div', { class: 'recent' });
  const loadRecent = async () => {
    const list = await api('/api/brawl');
    recent.replaceChildren(...(list.length ? list.slice(0, 20).map((x) => h('div', { class: 'recent-row spot brawl-row', onclick: () => go(`#/watch/${x.replayId}`) },
      h('span', { class: 'brawl-chips' }, ...x.players.slice().sort((a, b) => a.place - b.place).map((p) => h('span', { class: 'brawl-chip', style: `--pc:${p.color}` }, h('i', {}, String(p.place)), p.name))),
      h('span', { class: 'faint' }, `${x.ticks} 回合 · ${ago(x.time)}`))) : [h('div', { class: 'faint' }, '还没有乱斗记录')]));
  };
  await loadRecent();
  view.append(
    h('div', { class: 'section-title', style: 'margin-top:4px' }, h('h2', {}, `四人乱斗 · ${mode.name}`), h('span', { class: 'sub' }, mode.tagline)),
    h('div', { class: 'panel panel-pad stack' },
      h('div', { class: 'faint' }, mode.lore || mode.description),
      h('div', { class: 'brawl-grid' }, ...btns.map((b, k) => h('div', { class: 'field' }, `${k + 1} 号位`, b))),
      h('div', { class: 'faint', style: 'font-size:12px' }, '名次积分：第一 5 分、第二 3 分、第三 1 分、第四 0 分。越晚出局名次越高，同时出局比长度。'),
      h('div', { class: 'row', style: 'align-items:end' }, h('label', { class: 'field', style: 'max-width:220px' }, '地图种子', seedIn), h('div', { class: 'grow' }), series, go1),
      seriesOut),
    h('div', { class: 'section-title' }, h('h2', {}, '最近的乱斗')), recent);
  return null;
}
