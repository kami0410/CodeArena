import { LiveMatch, loadEngine } from '../live.js';
import { ago, api, h } from '../ui.js';
import { controlsInfo } from '../controls.js';
import { elTile, openPicker, pickerItems } from '../picker.js';
import { enter, go, modeName, on, store, view } from '../core.js';

// —— 亲自上场：人用键盘鼠标打 AI 写的程序 ——
export const LIVE_SPEEDS = [[0.6, '慢', '0.6 倍速，适合上手'], [1, '标准', '和正式比赛一样快'], [1.4, '快', '1.4 倍速']];
export function humanColor(opp) {
  const rgb = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = m ? parseInt(m[1], 16) : 0x808080; return [n >> 16, (n >> 8) & 255, n & 255]; };
  const far = (a, b) => { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) > 140; };
  return ['#ffd166', '#7fe3ff', '#ffffff'].find((c) => far(c, opp)) || '#ffffff';
}
export const keyRows = (help) => help.map(([k, d]) => h('div', { class: 'key-row' }, h('span', {}, k.split(' ').map((x) => h('kbd', {}, x))), h('em', {}, d)));
export const seg = (opts, cur, onpick) => h('div', { class: 'seg' }, opts.map(([v, label, title]) => h('button', { type: 'button', class: v === cur ? 'on' : '', title: title || '', onclick: () => onpick(v) }, label)));

export async function playPage(q) {
  const modes = store.state.modes;
  const st = {
    mode: modes.some((m) => m.id === q.get('mode')) ? q.get('mode') : modes[0].id,
    opp: q.get('opp') || 'builtin:opus',
    side: q.get('side') === '1' ? 1 : 0,
    speed: LIVE_SPEEDS.some(([v]) => v === Number(q.get('speed'))) ? Number(q.get('speed')) : 1,
    items: [], live: null, daily: null,
  };
  // 每日挑战：模式、对手、边、种子都由当天题目定
  if (q.get('daily')) {
    try {
      const D = await api('/api/daily');
      const d = D.days.find((x) => x.date === q.get('daily'));
      if (d) Object.assign(st, { daily: d, mode: d.mode, opp: d.opp, side: d.side, speed: 1 });
    } catch { /* 拿不到题目就当普通对局 */ }
  }
  const root = h('div');
  view.append(root);
  const stop = () => { st.live?.destroy(); st.live = null; };
  const syncUrl = () => st.daily ? null : history.replaceState(null, '', `#/play?mode=${st.mode}&opp=${encodeURIComponent(st.opp)}&side=${st.side}&speed=${st.speed}`);

  async function setup() {
    stop();
    view.className = '';
    syncUrl();
    st.items = pickerItems(st.mode, await api(`/api/fighters?mode=${st.mode}`));
    if (!st.items.some((it) => it.ref === st.opp)) st.opp = st.items.some((it) => it.ref === 'builtin:opus') ? 'builtin:opus' : st.items[0]?.ref;
    const opp = st.items.find((it) => it.ref === st.opp);
    const info = controlsInfo(st.mode);
    const oppBtn = h('button', { class: 'slot-pick', style: `--c:${opp?.color || '#8d97aa'}`, onclick: () => openPicker({
      title: `选择对手 · ${modeName(st.mode)}`, items: st.items, current: st.opp, other: null, otherTag: '',
      onPick: (ref) => { st.opp = ref; setup(); },
    }) }, opp ? elTile(opp) : h('div', { class: 'el-empty' }),
      h('div', { class: 'slot-meta' }, h('b', {}, opp?.name || '未选择'), h('span', {}, !opp ? '' : opp.season ? [`第 ${opp.gen} 代`, opp.model, opp.season].filter(Boolean).join(' · ') : opp.group === 'claude' ? 'Claude 擂主 · 手写程序' : opp.group === 'import' ? '外部导入' : '基准陪练')),
      h('span', { class: 'slot-caret' }, '更换'));
    const goBtn = h('button', { class: 'btn primary big', onclick: () => match() }, '上场');
    const games = (await api('/api/human')).filter((x) => x.mode === st.mode);
    const byOpp = new Map();
    for (const x of games) {
      const r = byOpp.get(x.opp) || { name: x.oppName, color: x.oppColor, ref: x.opp, w: 0, d: 0, l: 0 };
      r[x.res]++;
      byOpp.set(x.opp, r);
    }
    const recordRows = [...byOpp.values()].sort((a, b) => b.w + b.d + b.l - (a.w + a.d + a.l));
    root.replaceChildren(
      h('div', { class: 'section-title', style: 'margin-top:4px' }, h('h2', {}, '亲自上场'), h('span', { class: 'sub' }, '你来操控，对手是 AI 写的程序；裁判程序和正式比赛是同一份'), h('span', { class: 'spacer' }), h('a', { class: 'btn small', href: '#/trials' }, '闯关与成就 →')),
      h('div', { class: 'panel panel-pad stack' },
        h('div', { class: 'field' }, '模式', h('div', { class: 'mode-pick' }, modes.map((m) => h('button', { type: 'button', class: `spot${m.id === st.mode ? ' on' : ''}`, onclick: () => { st.mode = m.id; setup(); } }, h('b', {}, m.name), h('span', {}, m.tagline))))),
        h('div', { class: 'play-grid' },
          h('div', { class: 'field' }, '对手', oppBtn),
          h('div', { class: 'field' }, '你的位置', seg([[0, '1 号位'], [1, '2 号位']], st.side, (v) => { st.side = v; setup(); })),
          h('div', { class: 'field' }, '速度', seg(LIVE_SPEEDS, st.speed, (v) => { st.speed = v; setup(); }))),
        h('div', { class: 'play-keys' }, h('div', { class: 'key-list' }, keyRows(info.help)), h('div', { class: 'faint', style: 'font-size:12.5px' }, info.tip, st.mode === 'soccer' ? '。每队两台机甲，你没控制的那台由老兵程序操作。' : '')),
        h('div', { class: 'row', style: 'align-items:center' }, h('div', { class: 'faint grow', style: 'font-size:12.5px' }, '对手程序在浏览器里跑，同样按 30 毫秒限时；它算不完的那一回合就原地不动。'), goBtn)),
      h('div', { class: 'section-title' }, h('h2', {}, '你的战绩'), h('span', { class: 'sub' }, modeName(st.mode))),
      recordRows.length
        ? h('div', { class: 'panel human-rec' },
          recordRows.map((r) => h('div', { class: 'human-row spot', onclick: () => { st.opp = r.ref; setup(); } },
            h('b', { style: `color:${r.color || 'var(--text)'}` }, r.name),
            h('span', { class: 'mono' }, `${r.w} 胜 ${r.d} 平 ${r.l} 负`),
            h('span', { class: 'faint' }, `胜率 ${Math.round((r.w / Math.max(1, r.w + r.d + r.l)) * 100)}%`))),
          h('div', { class: 'human-recent' }, games.slice(0, 8).map((x) => h('a', { class: `human-game ${x.res}`, href: `#/watch/${x.replayId}` },
            h('i', {}, { w: '胜', d: '平', l: '负' }[x.res]), h('span', {}, x.oppName), h('span', { class: 'faint' }, `${x.scores.join(' : ')} · ${ago(x.time)}`)))))
        : h('div', { class: 'panel empty' }, '还没打过。选个对手上场试试——建议先从老兵、慢速开始。'));
    enter();
  }

  async function match() {
    stop();
    view.className = 'wide';
    const seed = st.daily ? st.daily.seed : Math.floor(Math.random() * 1e9);
    const [engine, opp, mate] = await Promise.all([
      loadEngine(st.mode),
      api(`/api/fighter?mode=${st.mode}&ref=${encodeURIComponent(st.opp)}`),
      st.mode === 'soccer' ? api('/api/fighter?mode=soccer&ref=builtin:veteran') : null,
    ]);
    const players = [];
    players[st.side] = { name: '你', color: humanColor(opp.color), ref: 'human' };
    players[1 - st.side] = { name: opp.name, color: opp.color, ref: opp.ref };
    const info = controlsInfo(st.mode);
    const stageHost = h('div');
    const side = h('div', { class: 'panel info-list' },
      h('div', { class: 'k' }, st.daily ? `每日挑战 · ${st.daily.date} · ${modeName(st.mode)}` : modeName(st.mode)),
      h('div', { class: 'vs-card' }, players.map((p, k) => h('div', { class: 'who', style: `color:${p.color}` },
        h('span', { class: 'row', style: 'gap:8px' }, h('i', { class: 'swatch', style: `background:${p.color}` }), p.name), h('span', { class: 'slot' }, k === 0 ? 'P1' : 'P2')))),
      h('dl', { class: 'kv' }, h('dt', {}, '速度'), h('dd', {}, LIVE_SPEEDS.find(([v]) => v === st.speed)[1]), h('dt', {}, '地图种子'), h('dd', { class: 'mono' }, seed)),
      h('div', { class: 'key-list compact' }, keyRows(info.help)),
      h('div', { class: 'row', style: 'flex-wrap:wrap' },
        h('button', { class: 'btn small', onclick: () => match() }, '重新开始'),
        h('button', { class: 'btn small ghost', onclick: () => (st.daily ? go('#/trials') : setup()) }, '退出')));
    root.replaceChildren(h('div', { class: 'watch-grid' }, stageHost, side));
    document.activeElement?.blur?.();
    const live = new LiveMatch(stageHost, {
      modeId: st.mode, engine, seed, me: st.side, players, botCode: opp.code, mateCode: mate?.code, speed: st.speed,
      onEnd: async (r, replay) => {
        if (st.live !== live) return;
        const won = r.winner === st.side, draw = r.winner === -1;
        const color = draw ? '#cfd8f5' : players[r.winner].color;
        const reason = live.renderer.reasonText?.(r) || { ko: '击败对手', timeout: '时间到，按成绩判定', draw: '平局' }[r.reason] || '';
        const replayBtn = h('button', { class: 'btn small', disabled: true }, '看回放');
        const note = h('div', { class: 'faint', style: 'font-size:12px' }, '正在存档…');
        live.showOutcome([
          h('div', { class: 'big', style: `color:${color};text-shadow:0 0 30px ${color}` }, draw ? '平局' : won ? '你赢了！' : `${opp.name} 胜`),
          h('div', { class: 'sub' }, `${reason} · ${r.scores[st.side]} : ${r.scores[1 - st.side]}`),
          note,
          h('div', { class: 'row', style: 'gap:8px;justify-content:center;flex-wrap:wrap' },
            h('button', { class: 'btn small primary', onclick: () => match() }, '再来一局'),
            st.daily ? null : h('button', { class: 'btn small', onclick: () => { st.side = 1 - st.side; syncUrl(); match(); } }, '换边再来'),
            replayBtn,
            h('button', { class: 'btn small ghost', onclick: () => (st.daily ? go('#/trials') : setup()) }, '返回')),
        ]);
        try {
          const e = await api('/api/human', { method: 'POST', body: { mode: st.mode, opp: st.opp, side: st.side, speed: st.speed, replay, daily: st.daily?.date } });
          note.textContent = e.daily ? (e.res === 'w' ? '每日挑战过关！已记入战绩' : '已记入每日挑战的尝试') : '已存进你的战绩';
          replayBtn.disabled = false;
          replayBtn.onclick = () => go(`#/watch/${e.replayId}`);
        } catch (err) { note.textContent = `存档失败：${err.message}`; }
      },
    });
    st.live = live;
    live.stage.focus({ preventScroll: true });
    live.stage.scrollIntoView({ block: 'nearest' });
  }

  if (st.daily) await match(); else await setup();
  return stop;
}
