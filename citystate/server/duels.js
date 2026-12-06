// 决斗裁决：在角斗场的 worker 里真打一场，回放存进角斗场回放库（/#/watch/<id> 可看）
import { duelPairs, duelKey, champOf } from '../engine/duel.js';
import { rng } from '../engine/rng.js';

let arena = null;
async function loadArena() {
  if (arena !== null) return arena;
  try {
    const [match, roster, store] = await Promise.all([import('../../server/match.js'), import('../../server/roster.js'), import('../../server/store.js')]);
    arena = { runMatch: match.runMatch, builtinBot: roster.builtinBot, hasBuiltin: roster.hasBuiltin, saveReplay: store.saveReplay };
  } catch (e) {
    console.warn('[duel] 角斗场模块加载失败，改用估算：', e.message);
    arena = false;
  }
  return arena;
}

// 返回 { 'A>D': { winner, mode, score, replayId } }；某场失败就不写，resolve 会退回估算
export async function runDuels(state, decisions) {
  const pairs = duelPairs(state, decisions);
  if (!pairs.length) return {};
  const A = await loadArena();
  if (!A) return {};
  const out = {};
  await Promise.all(pairs.map(async ({ a, d, mode }) => {
    const r = await play(A, state, mode, a, d, 'duel-seed', { duel: { year: state.year, a, d } });
    // 平局：守方占地利
    if (r) out[duelKey(a, d)] = { winner: r.w === 0 ? a : d, mode, score: r.scores, replayId: r.replayId };
  }));
  return out;
}

// 群雄纪元：一届试炼大会的循环赛。返回 { matches: { 'A|B': { winner, replayId } } }
export async function runTourney(state, plan) {
  const A = await loadArena();
  if (!A) return null;
  const matches = {};
  await Promise.all(plan.pairs.map(async ([a, b]) => {
    const r = await play(A, state, plan.mode, a, b, 'tourney-seed', { tourney: { year: state.year, a, b } });
    if (r) matches[`${a}|${b}`] = { winner: r.w === 0 ? a : r.w === 1 ? b : null, replayId: r.replayId };
  }));
  return { matches };
}

async function play(A, state, mode, a, d, tag, extra) {
  try {
    const ca = champOf(state, a), cd = champOf(state, d);
    if (!A.hasBuiltin(mode, ca) || !A.hasBuiltin(mode, cd)) return null;
    const ba = { ...A.builtinBot(mode, ca), name: `${state.cities[a].name} · ${A.builtinBot(mode, ca).name}`, color: state.cities[a].color || '#ffcf5a' };
    const bd = { ...A.builtinBot(mode, cd), name: `${state.cities[d].name} · ${A.builtinBot(mode, cd).name}`, color: state.cities[d].color || '#7fe3ff' };
    if (ba.color === bd.color) bd.color = '#7fe3ff';
    const seed = rng(state.seed, tag, state.year, a, d).int(1, 1e9);
    const r = await A.runMatch({ modeId: mode, bots: [ba, bd], seed, record: true }, { wallTimeoutMs: 90000 });
    let replayId = null;
    try { replayId = A.saveReplay({ ...r.replay, ...extra }); } catch { /* 存不下就不给录像 */ }
    return { w: r.result.winner, scores: r.result.scores, replayId };
  } catch (e) {
    console.warn(`[${tag}]`, a, d, e.message);
    return null;
  }
}
