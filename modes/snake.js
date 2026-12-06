// 贪吃蛇对决：规则参照 Battlesnake 的标准对局，加上从边缘收缩的毒雾。
// 每 tick 双方同时移动一格：移动 → 扣血 → 吃食物 → 结算死亡 → 刷新食物。
import { makeRng } from './util.js';

const GW = 24, GH = 16;
const MAX_TICKS = 500;
const START_LEN = 3;
const HAZARD_START = 150, HAZARD_EVERY = 30, HAZARD_MAX = 6, HAZARD_DMG = 15;
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };

const inHazard = (x, y, inset) => inset > 0 && (x < inset || y < inset || x >= GW - inset || y >= GH - inset);

function spawnFood(world, rng, tries = 60) {
  const occ = new Set();
  for (const s of world.snakes) if (s.alive) for (const [x, y] of s.body) occ.add(y * GW + x);
  for (const [x, y] of world.food) occ.add(y * GW + x);
  for (let k = 0; k < tries; k++) {
    const x = rng.int(0, GW - 1), y = rng.int(0, GH - 1);
    const mx = GW - 1 - x, my = GH - 1 - y;
    if (x === mx && y === my) continue;
    if (occ.has(y * GW + x) || occ.has(my * GW + mx)) continue;
    if (inHazard(x, y, world.hazard + 1)) continue;
    // 不刷在蛇头旁边
    if (world.snakes.some((s) => s.alive && Math.abs(s.body[0][0] - x) + Math.abs(s.body[0][1] - y) <= 1)) continue;
    if (world.snakes.some((s) => s.alive && Math.abs(s.body[0][0] - mx) + Math.abs(s.body[0][1] - my) <= 1)) continue;
    world.food.push([x, y], [mx, my]);
    return true;
  }
  return false;
}

function create(seed) {
  const rng = makeRng(seed);
  const sx = rng.int(3, 6), sy = rng.int(3, GH - 4);
  const mk = (x, y, dir) => ({ body: Array.from({ length: START_LEN }, () => [x, y]), health: 100, dir, alive: true });
  const world = {
    tick: 0, rng,
    snakes: [mk(sx, sy, 'right'), mk(GW - 1 - sx, GH - 1 - sy, 'left')],
    food: [], hazard: 0, events: [],
    stats: [0, 1].map(() => ({ eaten: 0, maxLen: START_LEN, hazardTicks: 0, invalid: 0, cause: '' })),
    deathTick: [null, null],
  };
  // 开局：每条蛇面前一颗，场地中间一对
  const [a, b] = world.snakes;
  world.food.push([a.body[0][0] + 2, a.body[0][1] - 1 < 0 ? 1 : a.body[0][1] - 1]);
  world.food.push([GW - 1 - world.food[0][0], GH - 1 - world.food[0][1]]);
  void b;
  spawnFood(world, rng);
  return world;
}

function parseDir(a, cur) {
  const d = typeof a === 'string' ? a : a && typeof a === 'object' ? a.dir : null;
  if (!DIRS[d]) return null;
  return d;
}

function step(world, actions) {
  world.tick++;
  const { snakes, events } = world;
  // 1. 移动
  snakes.forEach((s, i) => {
    if (!s.alive) return;
    let d = parseDir(actions[i], s.dir);
    if (!d) { world.stats[i].invalid++; d = s.dir; }
    // 掉头等于撞自己脖子，按"继续原方向"处理
    if (d === OPP[s.dir] && (s.body[1][0] !== s.body[0][0] || s.body[1][1] !== s.body[0][1])) d = s.dir;
    s.dir = d;
    const [hx, hy] = s.body[0];
    s.body.unshift([hx + DIRS[d][0], hy + DIRS[d][1]]);
    s.body.pop();
    s.health -= 1;
    const [nx, ny] = s.body[0];
    if (inHazard(nx, ny, world.hazard) && nx >= 0 && ny >= 0 && nx < GW && ny < GH) {
      s.health -= HAZARD_DMG;
      world.stats[i].hazardTicks++;
    }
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
    world.stats[i].eaten++;
    world.stats[i].maxLen = Math.max(world.stats[i].maxLen, s.body.length);
    events.push({ type: 'eat', who: i, x, y, len: s.body.length });
  });
  // 3. 死亡
  const dead = [null, null];
  snakes.forEach((s, i) => {
    if (!s.alive) return;
    const [x, y] = s.body[0];
    if (x < 0 || y < 0 || x >= GW || y >= GH) { dead[i] = '撞墙'; return; }
    if (s.health <= 0) { dead[i] = inHazard(x, y, world.hazard) ? '被毒雾吞没' : '饿死'; return; }
    for (let j = 0; j < 2; j++) {
      const o = snakes[j];
      if (!o.alive) continue;
      for (let k = 1; k < o.body.length; k++) {
        if (o.body[k][0] === x && o.body[k][1] === y) { dead[i] = j === i ? '咬到自己' : '撞上对手身体'; return; }
      }
    }
  });
  const [a, b] = snakes;
  if (a.alive && b.alive && !dead[0] && !dead[1] && a.body[0][0] === b.body[0][0] && a.body[0][1] === b.body[0][1]) {
    if (a.body.length > b.body.length) dead[1] = '正面相撞（更短）';
    else if (b.body.length > a.body.length) dead[0] = '正面相撞（更短）';
    else { dead[0] = '正面相撞（同长）'; dead[1] = '正面相撞（同长）'; }
  }
  for (let i = 0; i < 2; i++) {
    if (!dead[i]) continue;
    const s = snakes[i];
    s.alive = false;
    world.deathTick[i] = world.tick;
    world.stats[i].cause = dead[i];
    events.push({ type: 'death', who: i, cause: dead[i], x: s.body[0][0], y: s.body[0][1], len: s.body.length });
  }
  // 4. 毒雾收缩
  if (world.tick >= HAZARD_START && (world.tick - HAZARD_START) % HAZARD_EVERY === 0 && world.hazard < HAZARD_MAX) {
    world.hazard++;
    events.push({ type: 'hazard', inset: world.hazard });
  }
  // 5. 食物
  if (world.food.length < 2) spawnFood(world, world.rng);
  else if (world.food.length < 8 && world.rng.chance(0.12)) spawnFood(world, world.rng);
}

function snakeObs(s, alive) {
  return { body: s.body.map(([x, y]) => [x, y]), head: [s.body[0][0], s.body[0][1]], length: s.body.length, health: Math.max(0, s.health), dir: s.dir, alive };
}

function observe(world, i) {
  const grid = Array.from({ length: GH }, () => new Array(GW).fill(0));
  world.snakes.forEach((s, k) => {
    if (!s.alive) return;
    for (const [x, y] of s.body) if (x >= 0 && y >= 0 && x < GW && y < GH) grid[y][x] = k === i ? 1 : 2;
  });
  for (const [x, y] of world.food) if (!grid[y][x]) grid[y][x] = 3;
  const me = world.snakes[i], en = world.snakes[1 - i];
  return {
    tick: world.tick, maxTicks: MAX_TICKS, width: GW, height: GH,
    me: snakeObs(me, me.alive), enemy: snakeObs(en, en.alive),
    food: world.food.map(([x, y]) => [x, y]),
    hazard: world.hazard, hazardDamage: HAZARD_DMG,
    nextHazardTick: world.hazard >= HAZARD_MAX ? null : world.tick < HAZARD_START ? HAZARD_START : HAZARD_START + Math.ceil((world.tick - HAZARD_START + 1) / HAZARD_EVERY) * HAZARD_EVERY,
    grid,
  };
}

function isOver(world) {
  return world.tick >= MAX_TICKS || world.snakes.some((s) => !s.alive);
}

function result(world) {
  const [a, b] = world.snakes;
  let winner = -1, reason = 'draw';
  if (a.alive && !b.alive) { winner = 0; reason = 'ko'; }
  else if (b.alive && !a.alive) { winner = 1; reason = 'ko'; }
  else if (a.alive && b.alive) {
    reason = 'timeout';
    if (a.body.length !== b.body.length) winner = a.body.length > b.body.length ? 0 : 1;
    else if (a.health !== b.health) winner = a.health > b.health ? 0 : 1;
  }
  return { winner, reason, ticks: world.tick, scores: [a.body.length, b.body.length], stats: world.stats.map((s, k) => ({ ...s, length: world.snakes[k].body.length, health: Math.max(0, world.snakes[k].health) })) };
}

function snapshot(world) {
  return {
    t: world.tick,
    s: world.snakes.map((s) => [s.alive ? 1 : 0, Math.max(0, s.health), ...s.body.flat()]),
    f: world.food.flat(),
    z: world.hazard,
  };
}

function header() {
  return { gw: GW, gh: GH, hazardMax: HAZARD_MAX };
}

function report(res, i) {
  const s = res.stats[i], o = res.stats[1 - i];
  const parts = [`最终长度 ${s.length}（对手 ${o.length}），吃到 ${s.eaten} 个食物，最长 ${s.maxLen}`];
  if (s.cause) parts.push(`你的死因：${s.cause}`);
  if (o.cause) parts.push(`对手死因：${o.cause}`);
  if (s.hazardTicks) parts.push(`在毒雾里待了 ${s.hazardTicks} 回合`);
  if (s.invalid) parts.push(`有 ${s.invalid} 次返回了无效方向（按原方向继续）`);
  return parts.join('；');
}

const docs = `## 贪吃蛇对决 规则（参照 Battlesnake）
- 网格 24×16，(0,0) 在左上角，x 向右、y 向下。每秒 10 回合，最多 500 回合。
- 双方各一条蛇，开局长度 3（三节叠在同一格），血量 100。地图关于中心点对称。
- 每回合双方同时选一个方向，蛇头前进一格、尾巴收一格。规则顺序：
  1. 移动；每回合扣 1 点血。返回无效方向或"掉头"时按原方向继续。
  2. 蛇头吃到食物：血量回满 100，长度 +1（尾巴下一回合不动）。
  3. 死亡判定：蛇头出界、血量 ≤ 0、蛇头撞到任何蛇的身体（包括自己，但不含蛇头）→ 死亡。
     两个蛇头撞进同一格：更短的死；一样长则同归于尽。
     注意：尾巴这一回合会让开，所以可以跟着尾巴走（除非对方刚吃到食物，尾巴不动）。
  4. 第 150 回合起，每 30 回合毒雾从四边向内收缩一格（最多 6 格）。蛇头在毒雾里每回合额外扣 15 点血。
  5. 场上食物少于 2 个时立刻刷新一对；否则每回合有 12% 概率再刷一对（最多 8 个）。
- 一方死亡另一方存活即获胜；同时死亡为平局。500 回合到时比长度，长度相同比血量。

## state 结构
{
  tick, maxTicks: 500, width: 24, height: 16,
  me:    { body: [[x,y], ...]（第一个是蛇头）, head: [x,y], length, health, dir, alive },
  enemy: { 同上 },
  food: [[x,y], ...],
  hazard: 当前毒雾厚度 n（x<n 或 y<n 或 x>=24-n 或 y>=16-n 的格子是毒雾）,
  hazardDamage: 15, nextHazardTick: 下一次收缩的回合（不再收缩时为 null）,
  grid: grid[y][x]：0 空，1 你的身体，2 对手身体，3 食物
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
  id: 'snake',
  name: '贪吃蛇对决',
  tagline: '抢食 · 围堵 · 正面对撞',
  description: '两条蛇同时移动，长的才能赢下正面对撞。抢食物、算地盘、把对手逼进死角，毒雾还会从四边慢慢收拢。',
  tickRate: 10,
  maxTicks: MAX_TICKS,
  create, step, observe, isOver, result, snapshot, header, report, docs,
};
