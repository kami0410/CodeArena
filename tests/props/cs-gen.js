// 城邦争霸的随机局面生成器：随机人数、霸业开关、无尽与否，先让老总管/见习城主打几年，再随机改库存、建筑、条约、议案。
// M 是按目标代码树加载的模块（见 run.js），这样同一个生成器也能跑在修复前的旧代码上。
export const SEAT_IDS = ['A', 'B', 'C', 'D', 'E', 'F'];
const BUILD_POOL = ['granary', 'market', 'barracks', 'walls', 'tower', 'library', 'harbor'];

export function csState(s, M, { minPlayers = 2, maxPlayers = 6, warm = 10, victories = null, rich = false } = {}) {
  const { createState } = M.state;
  const { BOTS } = M.steward;
  const { playYear } = M.turn;
  const ALL = M.constants.VICTORY_ORDER;
  const n = s.int(minPlayers, maxPlayers);
  const endless = s.bool(0.3);
  const vic = victories ? victories(s, ALL) : (() => { const v = ALL.filter(() => !s.bool(0.25)); return v.length ? v : [ALL[0]]; })();
  const seed = `p${s.int(0, 99999)}`;
  let { state } = createState({ seed, years: endless ? null : s.int(8, 30), players: n, endless, victories: vic });
  const kinds = state.ids.map(() => s.pick(['steward', 'rookie']));
  const agents = Object.fromEntries(state.ids.map((id, i) => [id, BOTS[kinds[i]].agent]));
  let prev = null;
  const W = s.int(0, warm);
  for (let y = 0; y < W && !state.over && (state.endless || state.year < state.years); y++) {
    const r = playYear(state, agents, prev);
    state = r.state; prev = r.record;
  }
  if (state.over) state = { ...state, over: false, winner: null };
  // 随机扰动：让各种分支都有机会走到
  for (const id of state.ids) {
    const c = state.cities[id];
    if (!c.alive) continue;
    const boost = rich ? 1 : s.int(0, 1);
    c.gold += s.int(0, boost ? 900 : 60);
    c.mana += s.int(0, boost ? 120 : 10);
    c.research += s.int(0, 60);
    c.food = Math.max(0, c.food + s.signed(-40, 80));
    c.troops += s.int(0, 60);
    c.stability = Math.max(0, Math.min(100, c.stability + s.signed(-40, 30)));
    for (const b of BUILD_POOL) if (s.bool(0.25) && !c.buildings.includes(b)) c.buildings.push(b);
    if (s.bool(0.15) && c.buildings.includes('tower') && c.buildings.includes('library') && !c.buildings.includes('gate')) {
      c.buildings.push('gate');
      c.ascension = s.int(0, M.constants.WIN.ascension - 1);
    }
  }
  const live = state.ids.filter((id) => state.cities[id].alive);
  for (let k = s.int(0, 4); k > 0; k--) {
    const a = s.pick(live), b = s.pick(live);
    if (a === b) continue;
    const type = s.pick(['pact', 'peace', 'alliance']);
    if (!state.treaties.some((t) => t.type === type && ((t.a === a && t.b === b) || (t.a === b && t.b === a)))) state.treaties.push({ type, a, b, since: Math.max(1, state.year - 1) });
  }
  if (s.bool(0.15)) (state.edicts ||= []).push({ type: 'truce', target: null, from: state.year, until: state.year + 1, id: 'M0', year: state.year - 1, by: live[0] });
  for (const id of state.ids) state.cities[id].score = M.state.scoreOf(state, id).total;
  return { state, prev, me: s.pick(live), kinds, W };
}

// 外加一份"局面摘要"，失败时打印比整份状态好读
export function csBrief(v) {
  const st = v.state;
  return {
    seed: st.seed, year: st.year, n: st.n, endless: st.endless, victories: st.victories, me: v.me,
    treaties: st.treaties.map((t) => `${t.type}:${t.a}-${t.b}`), edicts: (st.edicts || []).map((e) => `${e.type}${e.from}-${e.until}`),
    cities: Object.fromEntries(st.ids.map((id) => { const c = st.cities[id]; return [id, `g${c.gold} f${c.food} m${c.mana} r${c.research} t${c.troops} asc${c.ascension} [${c.buildings.join(',')}]${c.alive ? '' : ' 亡'}`]; })),
  };
}
