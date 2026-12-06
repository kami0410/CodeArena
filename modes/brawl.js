// 毒沼乱斗：四条灵蛇同场混战，活到最后的赢。原创的四人变体（基本移动规则和贪吃蛇对决一致）。
// 地图 25×25，四个出生点、食物都按中心旋转 90° 对称。每 tick 四条蛇同时移动：
//   移动 → 扣血 → 吃食物 → 结算死亡（出界、饿死、撞身体、正面相撞）→ 毒雾收缩 → 刷新食物。
// 名次：先死的排后面；同一回合死的按长度排；时间到还活着的按长度、血量排。
import { makeRng } from './util.js';

const N = 25;
const PLAYERS = 4;
const MAX_TICKS = 600;
const START_LEN = 3;
const HAZARD_START = 120, HAZARD_EVERY = 25, HAZARD_MAX = 8, HAZARD_DMG = 15;
const POINTS = [5, 3, 1, 0];
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
const ROT_DIR = { up: 'right', right: 'down', down: 'left', left: 'up' };

const rot = (x, y) => [N - 1 - y, x]; // 绕中心顺时针转 90°
const orbit = (x, y) => { const out = [[x, y]]; for (let k = 0; k < 3; k++) out.push(rot(...out[out.length - 1])); return out; };
const inHazard = (x, y, inset) => inset > 0 && (x < inset || y < inset || x >= N - inset || y >= N - inset);

function spawnFood(world, rng, tries = 60) {
  const occ = new Set();
  for (const s of world.snakes) if (s.alive) for (const [x, y] of s.body) occ.add(y * N + x);
  for (const [x, y] of world.food) occ.add(y * N + x);
  for (let k = 0; k < tries; k++) {
    const x = rng.int(0, N - 1), y = rng.int(0, N - 1);
    const pts = orbit(x, y);
    if (new Set(pts.map(([a, b]) => b * N + a)).size < 4) continue; // 中心格
    if (pts.some(([a, b]) => occ.has(b * N + a) || inHazard(a, b, world.hazard + 1))) continue;
    if (pts.some(([a, b]) => world.snakes.some((s) => s.alive && Math.abs(s.body[0][0] - a) + Math.abs(s.body[0][1] - b) <= 1))) continue;
    world.food.push(...pts);
    return true;
  }
  return false;
}

function create(seed) {
  const rng = makeRng(seed);
  const sx = rng.int(3, 6), sy = rng.int(3, 7);
  const starts = orbit(sx, sy);
  let dir = 'right';
  const snakes = starts.map(([x, y]) => {
    const s = { body: Array.from({ length: START_LEN }, () => [x, y]), health: 100, dir, alive: true };
    dir = ROT_DIR[dir];
    return s;
  });
  const world = {
    tick: 0, rng, snakes, food: [], hazard: 0, events: [],
    stats: snakes.map(() => ({ eaten: 0, maxLen: START_LEN, hazardTicks: 0, invalid: 0, kills: 0, cause: '', by: null })),
    deathTick: snakes.map(() => null),
    deathLen: snakes.map(() => 0),
  };
  // 开局：每条蛇面前一颗（四份对称），再随机一组
  const [fx, fy] = [sx + 2, sy];
  world.food.push(...orbit(fx, fy));
  spawnFood(world, rng);
  return world;
}

function parseDir(a) {
  const d = typeof a === 'string' ? a : a && typeof a === 'object' ? a.dir : null;
  return DIRS[d] ? d : null;
}

function step(world, actions) {
  world.tick++;
  const { snakes, events, stats } = world;
  // 1. 移动
  snakes.forEach((s, i) => {
    if (!s.alive) return;
    let d = parseDir(actions[i]);
    if (!d) { stats[i].invalid++; d = s.dir; }
    if (d === OPP[s.dir] && (s.body[1][0] !== s.body[0][0] || s.body[1][1] !== s.body[0][1])) d = s.dir;
    s.dir = d;
    const [hx, hy] = s.body[0];
    s.body.unshift([hx + DIRS[d][0], hy + DIRS[d][1]]);
    s.body.pop();
    s.health -= 1;
    const [nx, ny] = s.body[0];
    if (inHazard(nx, ny, world.hazard) && nx >= 0 && ny >= 0 && nx < N && ny < N) { s.health -= HAZARD_DMG; stats[i].hazardTicks++; }
  });
  // 2. 吃食物
  snakes.forEach((s, i) => {
    if (!s.alive) return;
    const [x, y] = s.body[0];
    const k = world.food.findIndex((f) => f[0] === x && f[1] === y);
    if (k < 0) return;
    world.food.splice(k, 1);
    s.health = 100;
    const t = s.body[s.body.length - 1];
    s.body.push([t[0], t[1]]);
    stats[i].eaten++;
    stats[i].maxLen = Math.max(stats[i].maxLen, s.body.length);
    events.push({ type: 'eat', who: i, x, y, len: s.body.length });
  });
  // 3. 死亡
  const dead = snakes.map(() => null), by = snakes.map(() => null);
  snakes.forEach((s, i) => {
    if (!s.alive) return;
    const [x, y] = s.body[0];
    if (x < 0 || y < 0 || x >= N || y >= N) { dead[i] = '撞墙'; return; }
    if (s.health <= 0) { dead[i] = inHazard(x, y, world.hazard) ? '被毒雾吞没' : '饿死'; return; }
    for (let j = 0; j < snakes.length; j++) {
      const o = snakes[j];
      if (!o.alive) continue;
      for (let k = 1; k < o.body.length; k++) {
        if (o.body[k][0] === x && o.body[k][1] === y) { dead[i] = j === i ? '咬到自己' : '撞上别人的身体'; if (j !== i) by[i] = j; return; }
      }
    }
  });
  // 正面相撞：同一格里的蛇头，最长且唯一的活下来
  const heads = new Map();
  snakes.forEach((s, i) => {
    if (!s.alive || dead[i]) return;
    const k = s.body[0][1] * N + s.body[0][0];
    (heads.get(k) || heads.set(k, []).get(k)).push(i);
  });
  for (const group of heads.values()) {
    if (group.length < 2) continue;
    const lens = group.map((i) => snakes[i].body.length);
    const top = Math.max(...lens);
    const winners = group.filter((i) => snakes[i].body.length === top);
    for (const i of group) {
      if (winners.length === 1 && i === winners[0]) continue;
      dead[i] = winners.length === 1 ? '正面相撞（更短）' : '正面相撞（同长）';
      if (winners.length === 1) by[i] = winners[0];
    }
  }
  snakes.forEach((s, i) => {
    if (!dead[i]) return;
    s.alive = false;
    world.deathTick[i] = world.tick;
    world.deathLen[i] = s.body.length;
    stats[i].cause = dead[i];
    stats[i].by = by[i];
    if (by[i] != null) stats[by[i]].kills++;
    events.push({ type: 'death', who: i, cause: dead[i], by: by[i], x: s.body[0][0], y: s.body[0][1], len: s.body.length, left: snakes.filter((o) => o.alive).length });
  });
  // 4. 毒雾
  if (world.tick >= HAZARD_START && (world.tick - HAZARD_START) % HAZARD_EVERY === 0 && world.hazard < HAZARD_MAX) {
    world.hazard++;
    events.push({ type: 'hazard', inset: world.hazard });
  }
  // 5. 食物
  if (world.food.length < 4) spawnFood(world, world.rng);
  else if (world.food.length < 16 && world.rng.chance(0.15)) spawnFood(world, world.rng);
}

function snakeObs(s, id) {
  return { id, body: s.body.map(([x, y]) => [x, y]), head: [s.body[0][0], s.body[0][1]], length: s.body.length, health: Math.max(0, s.health), dir: s.dir, alive: s.alive };
}

function observe(world, i) {
  const grid = Array.from({ length: N }, () => new Array(N).fill(0));
  world.snakes.forEach((s, k) => {
    if (!s.alive) return;
    for (const [x, y] of s.body) if (x >= 0 && y >= 0 && x < N && y < N) grid[y][x] = k === i ? 1 : 2;
  });
  for (const [x, y] of world.food) if (!grid[y][x]) grid[y][x] = 3;
  return {
    tick: world.tick, maxTicks: MAX_TICKS, width: N, height: N, players: PLAYERS,
    me: snakeObs(world.snakes[i], i),
    enemies: world.snakes.map((s, k) => (k !== i && s.alive ? snakeObs(s, k) : null)).filter(Boolean),
    alive: world.snakes.filter((s) => s.alive).length,
    food: world.food.map(([x, y]) => [x, y]),
    hazard: world.hazard, hazardDamage: HAZARD_DMG,
    nextHazardTick: world.hazard >= HAZARD_MAX ? null : world.tick < HAZARD_START ? HAZARD_START : HAZARD_START + Math.ceil((world.tick - HAZARD_START + 1) / HAZARD_EVERY) * HAZARD_EVERY,
    grid,
  };
}

const isOver = (world) => world.tick >= MAX_TICKS || world.snakes.filter((s) => s.alive).length <= 1;

// 名次（1 起），并列同名次
function places(world) {
  const key = (i) => {
    const s = world.snakes[i];
    return s.alive ? [1e9, s.body.length, Math.max(0, s.health)] : [world.deathTick[i], world.deathLen[i], 0];
  };
  const cmp = (a, b) => { const ka = key(a), kb = key(b); for (let k = 0; k < 3; k++) if (ka[k] !== kb[k]) return kb[k] - ka[k]; return 0; };
  const order = world.snakes.map((_, i) => i).sort(cmp);
  const out = new Array(world.snakes.length);
  order.forEach((i, r) => { out[i] = r > 0 && cmp(order[r - 1], i) === 0 ? out[order[r - 1]] : r + 1; });
  return out;
}

function result(world) {
  const pl = places(world);
  const firsts = pl.map((p, i) => (p === 1 ? i : -1)).filter((i) => i >= 0);
  const alive = world.snakes.filter((s) => s.alive).length;
  const winner = firsts.length === 1 ? firsts[0] : -1;
  const reason = winner < 0 ? 'draw' : alive === 1 ? 'ko' : 'timeout';
  return {
    winner, reason, ticks: world.tick, players: PLAYERS,
    places: pl, points: pl.map((p) => POINTS[p - 1] ?? 0),
    scores: world.snakes.map((s, i) => (s.alive ? s.body.length : world.deathLen[i])),
    stats: world.stats.map((s, k) => ({ ...s, place: pl[k], length: world.snakes[k].body.length, health: Math.max(0, world.snakes[k].health), alive: world.snakes[k].alive })),
  };
}

function snapshot(world) {
  return {
    t: world.tick,
    s: world.snakes.map((s) => [s.alive ? 1 : 0, Math.max(0, s.health), ...s.body.flat()]),
    f: world.food.flat(),
    z: world.hazard,
  };
}

const header = () => ({ gw: N, gh: N, hazardMax: HAZARD_MAX, players: PLAYERS });

function report(res, i) {
  const s = res.stats[i];
  const parts = [`第 ${s.place} 名（共 ${PLAYERS} 人），最终长度 ${s.length}，吃到 ${s.eaten} 个食物，最长 ${s.maxLen}，逼死对手 ${s.kills} 次`];
  if (s.cause) parts.push(`你的死因：${s.cause}${s.by != null ? `（${s.by} 号）` : ''}`);
  if (s.hazardTicks) parts.push(`在毒雾里待了 ${s.hazardTicks} 回合`);
  if (s.invalid) parts.push(`有 ${s.invalid} 次返回了无效方向（按原方向继续）`);
  return parts.join('；');
}

const docs = `## 毒沼乱斗 规则（四人混战）
- 网格 ${N}×${N}，(0,0) 在左上角，x 向右、y 向下。每秒 10 回合，最多 ${MAX_TICKS} 回合。
- 四条蛇，编号 0–3，开局长度 3（三节叠在同一格），血量 100。出生点和食物都按中心旋转 90° 对称。
- 每回合四条蛇同时选一个方向，蛇头前进一格、尾巴收一格：
  1. 移动；每回合扣 1 点血。返回无效方向或"掉头"时按原方向继续。
  2. 蛇头吃到食物：血量回满 100，长度 +1（尾巴下一回合不动）。
  3. 死亡：蛇头出界、血量 ≤ 0、蛇头撞到任何蛇的身体（不含蛇头）。
     几个蛇头撞进同一格：最长的那条（必须唯一）活下来，其余都死；一样长则全死。
  4. 第 ${HAZARD_START} 回合起，每 ${HAZARD_EVERY} 回合毒雾从四边向内收缩一格（最多 ${HAZARD_MAX} 格）。蛇头在毒雾里每回合额外扣 ${HAZARD_DMG} 点血。
  5. 场上食物少于 4 个时立刻刷新一组（4 个）；否则每回合有 15% 概率再刷一组（最多 16 个）。
- 只剩一条蛇（或没有蛇）时结束；${MAX_TICKS} 回合到时也结束。
- 名次：越晚死越靠前；同一回合死的比长度；时间到还活着的比长度、再比血量。
- 积分：第 1 名 5 分，第 2 名 3 分，第 3 名 1 分，第 4 名 0 分。

## state 结构
{
  tick, maxTicks: ${MAX_TICKS}, width: ${N}, height: ${N}, players: 4,
  me:      { id, body: [[x,y], ...]（第一个是蛇头）, head: [x,y], length, health, dir, alive },
  enemies: [ 同上，只有还活着的对手 ],
  alive:   还活着的蛇数,
  food: [[x,y], ...],
  hazard: 毒雾厚度 n（x<n 或 y<n 或 x>=${N}-n 或 y>=${N}-n 是毒雾）, hazardDamage: ${HAZARD_DMG}, nextHazardTick,
  grid: grid[y][x]：0 空，1 你的身体，2 别人的身体，3 食物
}

## 返回的动作
'up' | 'down' | 'left' | 'right'，也可以返回 { dir: 'up' }。

## 最简单的例子
function act(state, memory) {
  const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const [hx, hy] = state.me.head;
  const safe = (x, y) => x >= 0 && y >= 0 && x < state.width && y < state.height && (state.grid[y][x] === 0 || state.grid[y][x] === 3);
  let best = state.me.dir, bestD = Infinity;
  for (const d in D) {
    const x = hx + D[d][0], y = hy + D[d][1];
    if (!safe(x, y)) continue;
    const dist = Math.min(...state.food.map(([fx, fy]) => Math.abs(fx - x) + Math.abs(fy - y)), 99);
    if (dist < bestD) { bestD = dist; best = d; }
  }
  return best;
}`;

export default {
  id: 'brawl',
  name: '毒沼乱斗',
  tagline: '四人混战 · 活到最后',
  description: '四条灵蛇同场混战，毒雾一圈圈收紧。抢食、借刀、躲开正面对撞，活到最后的才是沼泽之主。',
  tickRate: 10,
  maxTicks: MAX_TICKS,
  players: PLAYERS,
  create, step, observe, isOver, result, snapshot, header, report, docs,
};
