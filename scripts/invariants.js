// 角斗场各模式规则引擎的不变式检查：随机动作（合法的 + 乱七八糟的 JSON）大量对局，逐 tick 核对。
// 用法：node scripts/invariants.js [每模式局数=40] [--mode=snake]
// 检查项：
//   1. 每步 tick 恰好 +1，tick 到 maxTicks 时 isOver 一定为真（所以对局必在 maxTicks 步内结束）
//   2. 同种子 + 同动作序列 → 每一帧快照完全相同（确定性）
//   3. 任意 JSON 动作都不会让引擎抛异常，快照里不出现 NaN / Infinity
//   4. observe 不改动世界
//   5. 结果合法：winner 是 -1 或某个座位，scores 有限，result.ticks = world.tick
//   6. 贪吃蛇、光轮：两边做互为镜像的动作时，局面始终中心对称（引擎不偏袒任何一方）
import { MODES } from '../modes/index.js';
import { makeRng } from '../modes/util.js';
import { createTable } from '../shared/rating.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const GAMES = Number(args[0] || 40);
const only = (process.argv.find((a) => a.startsWith('--mode=')) || '').slice(7);

const DIRS = ['up', 'down', 'left', 'right'];
const MIR = { up: 'down', down: 'up', left: 'right', right: 'left' };
function junk(R) {
  return R.pick([null, 0, -1, 1e9, -1e9, 'x', '', [], {}, true, false, 3.7, [null], { a: 1 }, 'up', { dir: 'sideways' }, [{ from: -1, to: 999, ships: 1e9 }]]);
}
// 网格类模式：大多数时候挑一个下一格是空的方向，让对局能打到后期（毒雾、收缩都覆盖到）
const D4 = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
function safeDir(R, obs, okCell) {
  const head = obs.me?.head || (obs.me && [obs.me.x, obs.me.y]);
  if (!head || !obs.grid) return R.pick(DIRS);
  const ok = DIRS.filter((d) => { const x = head[0] + D4[d][0], y = head[1] + D4[d][1]; return y >= 0 && y < obs.grid.length && x >= 0 && x < obs.grid[0].length && okCell(obs.grid[y][x]); });
  return ok.length && R.chance(0.9) ? R.pick(ok) : R.pick(DIRS);
}
// 每个模式"像样的"随机动作
const GEN = {
  tank: (R) => ({ throttle: R.range(-1.5, 1.5), steer: R.range(-1.5, 1.5), aim: R.range(-10, 10), fire: R.chance(0.3), boost: R.chance(0.1) }),
  cycles: (R, obs) => (R.chance(0.05) ? { dir: R.pick(DIRS), jump: true } : safeDir(R, obs, (v) => v === 0)),
  bomb: (R) => ({ move: R.pick([...DIRS, 'stay']), bomb: R.chance(0.15) }),
  soccer: (R) => [0, 1].map(() => ({ move: { x: R.range(-2, 2), y: R.range(-2, 2) }, kick: R.chance(0.3) ? { angle: R.range(-4, 4), power: R.range(-1, 2) } : R.chance(0.5), dash: R.chance(0.05) })),
  planets: (R, obs) => {
    const ps = obs.planets || [];
    return Array.from({ length: R.int(0, 3) }, () => ({ from: R.pick(ps)?.id ?? 0, to: R.pick(ps)?.id ?? 0, ships: R.int(-5, 200) }));
  },
  snake: (R, obs) => safeDir(R, obs, (v) => v === 0 || v === 3),
  brawl: (R, obs) => safeDir(R, obs, (v) => v === 0 || v === 3),
  crystal: (R, obs) => ({ moves: Object.fromEntries((obs.me?.ships || []).map((s) => [s.id, R.pick(['N', 'S', 'W', 'E', 'X', 'O', 'Q'])])), build: R.chance(0.2) }),
  relic: (R, obs) => ({ moves: Object.fromEntries((obs.me?.units || []).map((u) => [u.id, R.pick(['N', 'S', 'W', 'E', 'X'])])), flare: R.chance(0.1) }),
};

const fails = [];
let checks = 0;
const inv = (ok, name, ctx) => { checks++; if (!ok) fails.push({ name, ...ctx }); };
function finiteDeep(v) {
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(finiteDeep);
  if (v && typeof v === 'object') return Object.values(v).every(finiteDeep);
  return true;
}
// 下划线开头的是缓存（比如墙的行数组），不算世界状态
const worldJson = (w) => JSON.stringify(w, (k, v) => (k === 'rng' || k.startsWith('_') || typeof v === 'function' ? undefined : v instanceof Set ? [...v] : v));

function players(mode, world) {
  return world.snakes?.length || world.players?.length || 2;
}

// 跑一局，actions 由种子决定；返回每帧快照串
function run(mode, seed, actSeed, check) {
  const world = mode.create(seed);
  const n = mode.id === 'brawl' ? 4 : 2;
  const R = makeRng(actSeed);
  const frames = [];
  let guard = 0;
  while (!mode.isOver(world) && guard++ < mode.maxTicks + 5) {
    const obs = [];
    for (let i = 0; i < n; i++) {
      const before = check ? worldJson(world) : null;
      obs.push(JSON.parse(JSON.stringify(mode.observe(world, i))));
      if (check) inv(worldJson(world) === before, 'observe 不改动世界', { mode: mode.id, seed, actSeed, tick: world.tick });
    }
    const actions = obs.map((o) => (R.chance(0.05) ? junk(R) : JSON.parse(JSON.stringify(GEN[mode.id](R, o)))));
    const t0 = world.tick;
    mode.step(world, actions);
    // 快照每 tick 只取一次（宝石矿脉的快照是增量的，取过就清空）
    const snap = mode.snapshot(world);
    if (check) {
      inv(world.tick === t0 + 1, '每步 tick 恰好 +1', { mode: mode.id, seed, actSeed, tick: world.tick });
      inv(finiteDeep(snap), '快照里没有 NaN / Infinity', { mode: mode.id, seed, actSeed, tick: world.tick });
      if (mode.id === 'planets' && world.planets) {
        for (const p of world.planets) inv(p.ships >= 0, '星域争霸：星球兵力非负', { mode: mode.id, seed, tick: world.tick, ships: p.ships });
        for (const f of world.fleets || []) inv(f.ships > 0, '星域争霸：舰队兵力为正', { mode: mode.id, seed, tick: world.tick, ships: f.ships });
      }
      if (mode.id === 'soccer' && world.score) {
        inv(world.score.every((x) => Number.isInteger(x) && x >= 0), '足球：比分为非负整数', { mode: mode.id, seed, tick: world.tick, score: world.score });
      }
      if (mode.id === 'tank' && world.tanks) {
        for (const tk of world.tanks) inv(tk.hp >= 0, '坦克：生命值非负', { mode: mode.id, seed, tick: world.tick, hp: tk.hp });
      }
    }
    frames.push(JSON.stringify(snap));
    if (world.tick >= mode.maxTicks && check) inv(mode.isOver(world), 'tick 到上限时对局一定结束', { mode: mode.id, seed, tick: world.tick });
  }
  if (check) {
    inv(mode.isOver(world) && world.tick <= mode.maxTicks, `对局在 maxTicks(${mode.maxTicks}) 内结束`, { mode: mode.id, seed, actSeed, tick: world.tick });
    const res = mode.result(world);
    inv(Number.isInteger(res.winner) && res.winner >= -1 && res.winner < n, 'winner 合法', { mode: mode.id, seed, winner: res.winner });
    inv(finiteDeep(res.scores || []), 'scores 有限', { mode: mode.id, seed });
    inv(res.ticks === world.tick, 'result.ticks 等于实际步数', { mode: mode.id, seed });
  }
  return frames;
}

// 镜像对称：p1 永远做 p0 动作的镜像，检查局面一直中心对称
const MIRROR = {
  snake: { W: 24, H: 16, snap: (s) => s.s.map((x) => x.slice(2)) },
  cycles: null, // 光轮的起点不是中心对称的就跳过（下面会自动检测）
};
function mirrorRun(mode, seed, actSeed) {
  const world = mode.create(seed);
  const R = makeRng(actSeed);
  const W = MIRROR.snake.W, H = MIRROR.snake.H;
  const sym = () => {
    const [a, b] = world.snakes;
    if (a.alive !== b.alive || a.health !== b.health || a.body.length !== b.body.length) return false;
    return a.body.every(([x, y], k) => b.body[k][0] === W - 1 - x && b.body[k][1] === H - 1 - y);
  };
  while (!mode.isOver(world)) {
    const d = GEN.snake(R, JSON.parse(JSON.stringify(mode.observe(world, 0))));
    mode.step(world, [d, MIR[d]]);
    if (!sym()) return world.tick;
  }
  return null;
}

// 光轮：同样的镜像检验（含跃迁）
function mirrorCycles(mode, seed, actSeed) {
  const world = mode.create(seed);
  const R = makeRng(actSeed);
  const W = 60, H = 40;
  const sym = () => {
    const [a, b] = world.players;
    if (a.alive !== b.alive || a.jumps !== b.jumps || b.x !== W - 1 - a.x || b.y !== H - 1 - a.y) return false;
    for (let i = 0; i < W * H; i++) {
      const v = world.grid[i], u = world.grid[W * H - 1 - i];
      if ((v === 1) !== (u === 1) || (v === 2) !== (u === 3) || (v === 3) !== (u === 2)) return false;
    }
    return true;
  };
  if (!sym()) return 0;
  while (!mode.isOver(world)) {
    const a = GEN.cycles(R, JSON.parse(JSON.stringify(mode.observe(world, 0))));
    const m = typeof a === 'string' ? MIR[a] : { dir: MIR[a.dir], jump: a.jump };
    mode.step(world, [a, m]);
    if (!sym()) return world.tick;
  }
  return null;
}

const t0 = Date.now();
for (const mode of Object.values(MODES)) {
  if (only && mode.id !== only) continue;
  if (!GEN[mode.id]) { console.log(`跳过 ${mode.id}（没有动作生成器）`); continue; }
  const tm = Date.now();
  for (let g = 0; g < GAMES; g++) {
    const seed = 1000 + g * 7919, actSeed = 77 + g;
    try {
      const a = run(mode, seed, actSeed, true);
      if (g % 4 === 0) {
        const b = run(mode, seed, actSeed, false);
        inv(a.length === b.length && a.every((f, i) => f === b[i]), '同种子同动作，每帧完全相同（确定性）', { mode: mode.id, seed, actSeed });
      }
    } catch (e) {
      inv(false, '任意动作都不让引擎抛异常', { mode: mode.id, seed, actSeed, err: String(e.stack).split('\n').slice(0, 3).join(' | ') });
    }
    if (mode.id === 'cycles') {
      const t = mirrorCycles(mode, seed, actSeed);
      inv(t === null, '光轮：镜像动作下局面始终对称', { mode: mode.id, seed, actSeed, tick: t });
    }
    if (mode.id === 'snake') {
      const t = mirrorRun(mode, seed, actSeed);
      inv(t === null, '贪吃蛇：镜像动作下局面始终对称', { mode: mode.id, seed, actSeed, tick: t });
    }
  }
  console.log(`${mode.id}：${GAMES} 局，${((Date.now() - tm) / 1000).toFixed(1)} 秒`);
}
// A7：Weng-Lin 贝叶斯评分不变式（有限性、σ>0、σ单调不增、顺序无关、胜者涨分）
{
  const R = makeRng(20261208);
  for (let t = 0; t < 100; t++) {
    const t1 = createTable(), t2 = createTable();
    const k = R.int(2, 6);
    const names = Array.from({ length: k }, (_, i) => `P${i}`);
    const entries = names.map((key) => ({ key, rank: R.int(1, k) }));
    const shuf = entries.slice().sort(() => R.next() - 0.5);
    t1.rate(entries); t2.rate(shuf);
    for (const key of names) {
      const a = t1.display(key), b = t2.display(key);
      inv(Number.isFinite(a.mu) && Number.isFinite(a.sigma) && a.sigma > 0, 'Weng-Lin：μ/σ 有限且 σ > 0', { mode: 'rating', t, key, a });
      inv(a.sigma <= 25 / 3 + 1e-6, 'Weng-Lin：σ 单调不增', { mode: 'rating', t, key, a });
      inv(Math.abs(a.mu - b.mu) < 1e-9 && Math.abs(a.sigma - b.sigma) < 1e-9, 'Weng-Lin：结果与输入顺序无关', { mode: 'rating', t, key, a, b });
    }
    const eq = createTable();
    eq.rate([{ key: 'W', rank: 1 }, { key: 'L', rank: 2 }]);
    inv(eq.display('W').mu > eq.display('L').mu, 'Weng-Lin：同分起跑胜者 μ 高于败者', { mode: 'rating', t });
  }
}
console.log(`共 ${checks} 次检查，用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
if (!fails.length) { console.log('全部不变式成立'); process.exit(0); }
const by = {};
for (const f of fails) (by[`${f.mode}：${f.name}`] ||= []).push(f);
for (const [n, l] of Object.entries(by)) console.log(`✗ ${n}（${l.length} 次）。第一个反例：${JSON.stringify(l[0])}`);
process.exit(1);
