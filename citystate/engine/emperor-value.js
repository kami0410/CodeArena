// 皇上的"眼光"：给局面打分（这座城最后赢的概率）。
// 一个很小的神经网络（输入 → 隐层 tanh → sigmoid），权重由 scripts/emperor-selfplay.js 自我对弈收集数据、
// scripts/emperor-fit.js 训练得出，存在 emperor-weights.js。思路借鉴 AlphaZero/TD-Gammon 的"价值网络"（只借思路，代码自写）。
// 只用公开情报：自己的数据是精确的，别家的金币/法力/兵力只用报告里的区间中值。
import { alive, owned, arcaneLevel, has, economy, treatiesOf, dominantCreed, victoryOn } from './state.js';
import { WIN } from './constants.js';
import { W } from './emperor-weights.js';

const mid = (v, step) => Math.floor(v / step) * step + (step - 1) / 2;

function cityStats(state, x, exact) {
  const c = state.cities[x];
  const e = economy(state, x);
  const tr = exact ? c.troops : mid(c.troops, 10);
  return {
    asc: (c.ascension || 0) / WIN.ascension,
    gate: has(c, 'gate') ? 1 : 0,
    lib: has(c, 'library') ? 1 : 0,
    lv: arcaneLevel(c) / 3,
    manaInc: e.mana / 10,
    resInc: e.research / 10,
    mana: (exact ? c.mana : mid(c.mana, 10)) / 30,
    gold: Math.min(3, (exact ? c.gold : mid(c.gold, 25)) / 200),
    troops: tr / 30,
    pop: c.pop / 25,
    regs: owned(state, x).length / 12,
    prestige: (c.prestige || 0) / 100,
    seals: (c.seals || 0) / WIN.seals,
    dragon: c.dragon ? 1 : 0,
    stab: c.stability / 100,
    score: c.score,
    kin: tr > 0 ? Math.min(1, (c.dragonkin || 0) / Math.max(1, tr)) : 0,
    sanctum: has(c, 'sanctum') ? 1 : 0,
    emporium: has(c, 'emporium') ? 1 : 0,
  };
}

export const FEATURE_NAMES = [];
export function features(state, id) {
  const live = alive(state);
  const ids = live.filter((x) => x !== id);
  const me = cityStats(state, id, true);
  const rs = ids.map((x) => cityStats(state, x, false));
  const best = (k) => (rs.length ? Math.max(...rs.map((r) => r[k])) : 0);
  const sum = me.score + rs.reduce((n, r) => n + r.score, 0) || 1;
  const keys = ['asc', 'gate', 'lib', 'lv', 'manaInc', 'resInc', 'mana', 'gold', 'troops', 'pop', 'regs', 'prestige', 'seals', 'dragon', 'stab'];
  const f = [];
  for (const k of keys) f.push(me[k]);
  for (const k of keys) f.push(me[k] - best(k));
  f.push(me.score / sum, rs.filter((r) => r.score > me.score).length / Math.max(1, rs.length));
  f.push(Math.min(2, state.year / 40), 1 / (ids.length + 1));
  f.push(treatiesOf(state, id, 'peace').length / Math.max(1, ids.length), treatiesOf(state, id, 'pact').length / Math.max(1, ids.length));
  // 扩展特征（37–46）：龙裔比例、圣堂与传教进度、万商港、本局霸业开关（兼容旧 36 维权重）
  const creeds = {};
  for (const x of live) { const d = dominantCreed(state, x); if (d) creeds[d] = (creeds[d] || 0) + 1; }
  const denom = Math.max(1, ids.length);
  const myFaith = (creeds[id] || 0) / denom;
  const rivalFaith = ids.length ? Math.max(...ids.map((x) => (creeds[x] || 0) / denom)) : 0;
  f.push(
    me.kin, best('kin'), me.sanctum, myFaith, rivalFaith, me.emporium,
    victoryOn(state, 'arcane') ? 1 : 0, victoryOn(state, 'conquest') ? 1 : 0,
    victoryOn(state, 'faith') ? 1 : 0, victoryOn(state, 'trade') ? 1 : 0,
  );
  if (!FEATURE_NAMES.length) FEATURE_NAMES.push(...keys, ...keys.map((k) => `Δ${k}`), 'share', 'behind', 'year', 'invN', 'peace', 'pact', 'kin', 'rKin', 'sanctum', 'faith', 'rFaith', 'emporium', 'onArc', 'onConq', 'onFaith', 'onTrade');
  return f;
}

export function forward(w, f) {
  const h = w.b1.slice();
  const n = Math.min(f.length, w.w1[0].length);
  for (let j = 0; j < h.length; j++) {
    let s = h[j];
    const row = w.w1[j];
    for (let i = 0; i < n; i++) s += row[i] * f[i];
    h[j] = Math.tanh(s);
  }
  let o = w.b2;
  for (let j = 0; j < h.length; j++) o += w.w2[j] * h[j];
  return { h, p: 1 / (1 + Math.exp(-o)) };
}

export const hasNet = () => !!W;
export function value(state, id) {
  if (!state.cities[id]?.alive) return 0;
  if (state.over) return state.winner?.id === id ? 1 : 0;
  if (!W) return 0.5;
  return forward(W, features(state, id)).p;
}
