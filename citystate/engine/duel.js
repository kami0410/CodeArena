// 试炼场冠军：每座城邦有一名冠军（内置程序），开启「决斗裁决」或「群雄纪元」时才有。
// 决斗裁决（可选规则）：两座城邦开战时，双方各派一名「试炼场冠军」（内置程序）在某座试炼场决斗，
// 胜者一方本年这一仗的战力 ×DUEL.mult。真正的决斗由服务端在 worker 里跑（server/duels.js），
// 结果作为输入交给 resolveYear；没有服务端时（模拟脚本、自检）用这里的确定性估算代替。
import { rng } from './rng.js';
import { alive, adjacentTo, has } from './state.js';
import { MODE_SKINS } from '../../shared/world.js';

export const DUEL = {
  mult: 1.3,          // 胜方战力倍数
  prestige: 2,        // 胜方声望
  modes: ['tank', 'cycles', 'bomb', 'planets', 'snake'], // 足球一局太慢，不进决斗池
};

// 冠军档次：越往后越强
export const CHAMPS = ['rookie', 'veteran', 'haiku', 'sonnet', 'opus'];
export const CHAMP_NAME = { rookie: '新兵', veteran: '老兵', haiku: 'Haiku 5.5', sonnet: 'Sonnet 5.5', opus: 'Opus 5.5' };
const BOT_CHAMP = { rookie: 'rookie', steward: 'veteran', emperor: 'opus' };

// 席位 → 冠军：模型席位按模型名对上同名内置程序，规则型城主按强弱，真人可以自己挑（默认老兵）
export function championOf(seat) {
  if (!seat) return 'veteran';
  if (seat.champion && CHAMPS.includes(seat.champion)) return seat.champion;
  if (seat.kind === 'bot') return BOT_CHAMP[seat.bot] || 'veteran';
  if (seat.kind === 'llm') {
    const m = String(seat.model || '').toLowerCase();
    for (const k of ['opus', 'sonnet', 'haiku']) if (m.includes(k)) return k;
    return 'veteran';
  }
  return 'veteran';
}

// 群雄纪元（可选规则）：每 4 年的第 3 年（3、7、11……）举办一届试炼大会，冠军两两对决（循环赛），按名次发奖。
// 建「工坊」能让本城冠军升一档。
export const ERA = {
  every: 4, offset: 3,
  prize: [{ gold: 20, prestige: 6 }, { gold: 10, prestige: 3 }, { gold: 5, prestige: 1 }],
  points: { w: 3, d: 1, l: 0 },
};

// 本城实际出战的冠军：基础冠军，建了工坊再升一档（最高 Opus）
export function champOf(state, id) {
  const base = state.champs?.[id] || 'veteran';
  const c = state.cities[id];
  const up = c && has(c, 'workshop') ? 1 : 0;
  return CHAMPS[Math.min(CHAMPS.length - 1, CHAMPS.indexOf(base) + up)];
}
export const champTier = (state, id) => CHAMPS.indexOf(champOf(state, id));

export const duelModeName = (m) => MODE_SKINS[m]?.name || m;
export const duelKey = (a, d) => `${a}>${d}`;

// 今年可能发生的决斗：进攻方打的是另一座活着的城邦的相邻领地（真正是否开战由 resolve 再筛一遍，多算的没关系）
export function duelPairs(state, decisions) {
  if (!state.duel) return [];
  const out = [], seen = new Set();
  for (const id of alive(state)) {
    const adj = new Set(adjacentTo(state, id));
    for (const a of decisions[id]?.attacks || []) {
      const reg = state.regions[a.region];
      const D = reg?.owner;
      if (!D || D === id || !state.cities[D]?.alive || !adj.has(a.region)) continue;
      const k = duelKey(id, D);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ a: id, d: D, mode: duelMode(state, id, D) });
    }
  }
  return out;
}

export function duelMode(state, a, d) {
  return rng(state.seed, 'duel-mode', state.year, a, d).pick(DUEL.modes);
}

// 没有真决斗时的确定性估算：档次每差一级，胜率差 12 个百分点
export function estimateDuel(state, a, d) {
  const win = estimateMatch(state, a, d, 'duel') === a;
  return { winner: win ? a : d, mode: duelMode(state, a, d), estimated: true };
}

// 估算一场冠军对决：档次每差一级，胜率差 12 个百分点；不会平局
export function estimateMatch(state, a, b, tag) {
  const p = Math.max(0.1, Math.min(0.9, 0.5 + 0.12 * (champTier(state, a) - champTier(state, b))));
  return rng(state.seed, tag, state.year, a, b).next() < p ? a : b;
}

// —— 群雄纪元：试炼大会 ——
export const isTourneyYear = (state, year = state.year) => !!state.era && year % ERA.every === ERA.offset % ERA.every;
export function nextTourney(state) {
  if (!state.era) return null;
  for (let y = state.year; y < state.year + ERA.every + 1; y++) if (isTourneyYear(state, y)) return y;
  return null;
}
// 本届赛程：在场城邦循环赛，所有场次同一座试炼场
export function tourneyPlan(state) {
  if (!isTourneyYear(state)) return null;
  const ids = alive(state);
  if (ids.length < 2) return null;
  const mode = rng(state.seed, 'tourney-mode', state.year).pick(DUEL.modes);
  const pairs = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) pairs.push([ids[i], ids[j]]);
  return { mode, pairs };
}
// matches：服务端真打的结果 { 'A|B': { winner: 'A'|'B'|null, replayId } }；缺的场次按估算补上
export function scoreTourney(state, plan, matches = {}) {
  const table = Object.fromEntries(plan.pairs.flat().map((id) => [id, { id, pts: 0, w: 0, d: 0, l: 0 }]));
  const games = [];
  for (const [a, b] of plan.pairs) {
    const m = matches[`${a}|${b}`];
    const real = m && (m.winner === a || m.winner === b || m.winner === null);
    const winner = real ? m.winner : estimateMatch(state, a, b, 'tourney');
    games.push({ a, b, winner, replayId: real ? m.replayId || null : null, estimated: !real });
    if (winner === null) { table[a].d++; table[b].d++; table[a].pts += ERA.points.d; table[b].pts += ERA.points.d; }
    else { const l = winner === a ? b : a; table[winner].w++; table[l].l++; table[winner].pts += ERA.points.w; }
  }
  const tie = (id) => rng(state.seed, 'tourney-tie', state.year, id).next();
  const rank = Object.values(table).sort((x, y) => y.pts - x.pts || champTier(state, y.id) - champTier(state, x.id) || tie(x.id) - tie(y.id));
  return { mode: plan.mode, rank, games };
}

// 开启决斗裁决 / 群雄纪元：按席位定好每城的基础冠军，存进 state（存档、回放、报告都能看到）
export function enableChampions(state, seats, { duel = false, era = false } = {}) {
  if (!duel && !era) return state;
  state.champs = Object.fromEntries(state.ids.map((id, i) => [id, championOf(seats?.[i])]));
  if (duel) state.duel = true;
  if (era) state.era = true;
  return state;
}
