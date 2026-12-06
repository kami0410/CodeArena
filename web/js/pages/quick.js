import { ago, api, h, toast } from '../ui.js';
import { elTile, openPicker, pickerItems } from '../picker.js';
import { go, modeName, store, view } from '../core.js';

// —— 快速对战 ——

export async function quickPage(q) {
  const modes = store.state.modes;
  const st = { mode: modes.some((m) => m.id === q.get('mode')) ? q.get('mode') : modes[0].id, a: q.get('a') || 'builtin:veteran', b: q.get('b') || 'builtin:opus', items: [] };
  const modeSel = h('select', {}, modes.map((m) => h('option', { value: m.id, selected: m.id === st.mode }, m.name)));
  const aBtn = h('button', { class: 'slot-pick' }), bBtn = h('button', { class: 'slot-pick' });
  const seedIn = h('input', { type: 'text', placeholder: '留空随机' });
  const find = (ref) => st.items.find((it) => it.ref === ref);
  const renderSlot = (btn, ref) => {
    const it = find(ref);
    btn.style.setProperty('--c', it?.color || '#8d97aa');
    btn.replaceChildren(it ? elTile(it) : h('div', { class: 'el-empty' }),
      h('div', { class: 'slot-meta' }, h('b', {}, it?.name || '未选择'),
        h('span', {}, !it ? '' : it.season ? [`第 ${it.gen} 代`, it.model, it.season].filter((x) => x && x !== '第 null 代').join(' · ') : it.group === 'claude' ? 'Claude 擂主 · 手写程序，不进化' : '基准陪练')),
      h('span', { class: 'slot-caret' }, '更换'));
  };
  const renderSlots = () => { renderSlot(aBtn, st.a); renderSlot(bBtn, st.b); };
  const fill = async () => {
    st.items = pickerItems(st.mode, await api(`/api/fighters?mode=${st.mode}`));
    if (!find(st.a)) st.a = find('builtin:veteran') ? 'builtin:veteran' : st.items[0]?.ref;
    if (!find(st.b)) st.b = find('builtin:opus') ? 'builtin:opus' : st.items[1]?.ref;
    renderSlots();
  };
  const choose = (slot) => openPicker({
    title: `选择 ${slot === 'a' ? '1' : '2'} 号位 · ${modeName(st.mode)}`, items: st.items,
    current: st[slot], other: st[slot === 'a' ? 'b' : 'a'], otherTag: slot === 'a' ? '2 号位' : '1 号位',
    onPick: (ref) => { st[slot] = ref; renderSlots(); },
  });
  aBtn.onclick = () => choose('a');
  bBtn.onclick = () => choose('b');
  const swapBtn = h('button', { class: 'quick-vs', title: '交换位置', onclick: () => { [st.a, st.b] = [st.b, st.a]; renderSlots(); } }, 'VS', h('small', {}, '⇄ 交换'));
  modeSel.onchange = () => { st.mode = modeSel.value; fill(); };
  const btn = h('button', { class: 'btn primary big' }, '开打');
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const m = await api('/api/match', { method: 'POST', body: { mode: st.mode, a: st.a, b: st.b, seed: seedIn.value.trim() || null } });
      go(`#/watch/${m.replayId}`);
    } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
  };
  await fill();
  const recent = h('div', { class: 'recent' });
  const quick = (await api('/api/state')).quick;
  recent.replaceChildren(...(quick.length ? quick.slice(0, 20).map((x) => h('div', { class: 'recent-row spot', onclick: () => go(`#/watch/${x.replayId}`) },
    h('span', { class: 'faint' }, modeName(x.mode)),
    h('span', {}, h('b', { style: x.winner === 0 ? 'color:var(--green)' : '' }, x.a), h('span', { class: 'faint' }, '  vs  '), h('b', { style: x.winner === 1 ? 'color:var(--green)' : '' }, x.b)),
    h('span', { class: 'faint' }, `${x.scores.join(' : ')} · ${ago(x.time)}`))) : [h('div', { class: 'faint' }, '还没有记录')]));
  view.append(
    h('div', { class: 'section-title', style: 'margin-top:4px' }, h('h2', {}, '快速对战'), h('span', { class: 'sub' }, '任选两个程序打一局，不消耗大模型额度'), h('a', { class: 'right btn small ghost', href: '#/brawl' }, '四人乱斗 →'), h('a', { class: 'btn small ghost', href: `#/play?mode=${st.mode}&opp=${encodeURIComponent(st.b)}` }, '我想亲自上场 →')),
    h('div', { class: 'panel panel-pad stack' },
      h('label', { class: 'field', style: 'max-width:320px' }, '模式', modeSel),
      h('div', { class: 'quick-grid' }, h('div', { class: 'field' }, '1 号位', aBtn), swapBtn, h('div', { class: 'field' }, '2 号位', bBtn)),
      h('div', { class: 'row', style: 'align-items:end' }, h('label', { class: 'field', style: 'max-width:220px' }, '地图种子', seedIn), h('div', { class: 'grow' }), btn)),
    h('div', { class: 'section-title' }, h('h2', {}, '最近的快速对战')), recent);
  return null;
}
