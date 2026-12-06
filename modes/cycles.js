// 光轨对决：网格上的光轨摩托，撞到任何轨迹即出局，有 3 次跃迁。
import { makeRng, r1 } from './util.js';

const GW = 60, GH = 40, MAX_TICKS = 1500, JUMPS = 3;
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };

function create(seed) {
  const rng = makeRng(seed);
  const grid = new Int8Array(GW * GH);
  const spawns = [[8, 20], [GW - 1 - 8, GH - 1 - 20]];
  const nearSpawn = (x, y) => spawns.some(([sx, sy]) => Math.abs(sx - x) + Math.abs(sy - y) < 7 || (Math.abs(sy - y) <= 1 && Math.abs(sx - x) < 14));
  const n = rng.int(5, 9);
  for (let k = 0; k < n; k++) {
    const len = rng.int(3, 10);
    const horiz = rng.chance(0.5);
    const x0 = rng.int(3, GW / 2 - 2), y0 = rng.int(3, GH - 4);
    const cells = [];
    for (let i = 0; i < len; i++) {
      const x = horiz ? x0 + i : x0, y = horiz ? y0 : y0 + i;
      if (x <= 0 || y <= 0 || x >= GW - 1 || y >= GH - 1) break;
      cells.push([x, y]);
    }
    if (cells.some(([x, y]) => nearSpawn(x, y) || nearSpawn(GW - 1 - x, GH - 1 - y))) continue;
    for (const [x, y] of cells) {
      grid[y * GW + x] = 1;
      grid[(GH - 1 - y) * GW + (GW - 1 - x)] = 1;
    }
  }
  const obstacles = [];
  for (let i = 0; i < grid.length; i++) if (grid[i] === 1) obstacles.push([i % GW, Math.floor(i / GW)]);
  const players = [
    { id: 0, x: spawns[0][0], y: spawns[0][1], dir: 'right', jumps: JUMPS, alive: true, len: 1, stats: { length: 1, jumps: 0, deathTick: null, deathCause: null, turns: 0 } },
    { id: 1, x: spawns[1][0], y: spawns[1][1], dir: 'left', jumps: JUMPS, alive: true, len: 1, stats: { length: 1, jumps: 0, deathTick: null, deathCause: null, turns: 0 } },
  ];
  for (const p of players) grid[p.y * GW + p.x] = 2 + p.id;
  return { tick: 0, grid, players, obstacles, events: [], lastJump: [0, 0] };
}

function step(world, actions) {
  world.tick++;
  const { grid, players, events } = world;
  const moves = players.map((p, i) => {
    if (!p.alive) return null;
    const a = actions[i];
    let dir = p.dir, jump = false;
    if (typeof a === 'string') dir = a;
    else if (a && typeof a === 'object') {
      if (typeof a.dir === 'string') dir = a.dir;
      jump = a.jump === true;
    }
    if (!DIRS[dir] || dir === OPP[p.dir]) dir = p.dir;
    if (jump && p.jumps <= 0) jump = false;
    const n = jump ? 2 : 1;
    const [dx, dy] = DIRS[dir];
    return { dir, jump, x: p.x + dx * n, y: p.y + dy * n };
  });
  const cause = [null, null];
  moves.forEach((m, i) => {
    if (!m) return;
    if (m.x < 0 || m.y < 0 || m.x >= GW || m.y >= GH) { cause[i] = '撞上边界'; return; }
    const c = grid[m.y * GW + m.x];
    if (c === 1) cause[i] = '撞上障碍';
    else if (c === 2 + i) cause[i] = '撞上自己的轨迹';
    else if (c >= 2) cause[i] = '撞上对手的轨迹';
  });
  if (moves[0] && moves[1] && moves[0].x === moves[1].x && moves[0].y === moves[1].y) {
    cause[0] = cause[0] || '迎头相撞';
    cause[1] = cause[1] || '迎头相撞';
  }
  world.lastJump = [0, 0];
  players.forEach((p, i) => {
    const m = moves[i];
    if (!m) return;
    if (m.dir !== p.dir) p.stats.turns++;
    p.dir = m.dir;
    if (cause[i]) {
      p.alive = false;
      p.stats.deathTick = world.tick;
      p.stats.deathCause = cause[i];
      const cx = Math.max(0, Math.min(GW - 1, m.x)), cy = Math.max(0, Math.min(GH - 1, m.y));
      events.push({ type: 'crash', who: i, x: cx, y: cy, fromX: p.x, fromY: p.y, cause: cause[i] });
      return;
    }
    if (m.jump) {
      p.jumps--;
      p.stats.jumps++;
      world.lastJump[i] = 1;
      events.push({ type: 'jump', who: i, x: m.x, y: m.y, fromX: p.x, fromY: p.y });
    }
    p.x = m.x; p.y = m.y;
    grid[p.y * GW + p.x] = 2 + i;
    p.len++;
    p.stats.length = p.len;
  });
}

function observe(world, i) {
  const rows = new Array(GH);
  const g = world.grid;
  for (let y = 0; y < GH; y++) {
    const row = new Array(GW);
    for (let x = 0; x < GW; x++) {
      const c = g[y * GW + x];
      row[x] = c === 0 ? 0 : c === 1 ? 1 : c - 2 === i ? 2 : 3;
    }
    rows[y] = row;
  }
  const v = (p) => ({ x: p.x, y: p.y, dir: p.dir, jumps: p.jumps, alive: p.alive, length: p.len });
  return { tick: world.tick, maxTicks: MAX_TICKS, width: GW, height: GH, grid: rows, me: v(world.players[i]), enemy: v(world.players[1 - i]) };
}

function isOver(world) {
  return world.tick >= MAX_TICKS || world.players.some((p) => !p.alive);
}

function result(world) {
  const [a, b] = world.players;
  let winner = -1, reason = 'draw';
  if (a.alive && !b.alive) { winner = 0; reason = 'ko'; }
  else if (!a.alive && b.alive) { winner = 1; reason = 'ko'; }
  else if (a.alive && b.alive) reason = 'timeout';
  return { winner, reason, ticks: world.tick, scores: [a.len, b.len], stats: world.players.map((p) => ({ ...p.stats, jumpsLeft: p.jumps })) };
}

function snapshot(world) {
  return { t: world.tick, h: world.players.map((p, i) => [p.x, p.y, p.alive ? 1 : 0, world.lastJump[i], p.jumps]) };
}

function header(world) {
  return { gw: GW, gh: GH, obstacles: world.obstacles };
}

function report(res, i) {
  const s = res.stats[i], o = res.stats[1 - i];
  const parts = [`轨迹长度 ${s.length}，转向 ${s.turns} 次，使用跃迁 ${s.jumps} 次`];
  if (s.deathCause) parts.push(`第 ${s.deathTick} tick ${s.deathCause}`);
  else parts.push('存活到最后');
  if (o.deathCause) parts.push(`对手第 ${o.deathTick} tick ${o.deathCause}`);
  return parts.join('；');
}

const docs = `## 光轨对决 规则
- 网格 60 列 × 40 行，坐标 (x, y)，x 向右 0..59，y 向下 0..39。
- 每秒 12 tick。双方同时行动：每 tick 沿当前方向前进 1 格，经过的格子永久变成自己的光轨墙。
- 撞上边界、障碍、任何光轨（包括自己的），就出局。双方在同一 tick 冲进同一格是迎头相撞，双双出局。
- 一方出局另一方存活就获胜；同一 tick 双双出局为平局；1500 tick 仍都活着为平局。
- 不能直接掉头：返回与当前方向相反的方向会被忽略（保持原方向）。
- 跃迁：每局 3 次。跃迁时这一 tick 前进 2 格，中间那格被跳过（可以跳过墙或光轨，那格也不会留下光轨），只要落点是空格就安全。
- 出生点：一方在 (8, 20) 朝右，另一方在 (51, 19) 朝左。障碍关于场地中心对称。

## state 结构
{
  tick, maxTicks, width: 60, height: 40,
  grid: grid[y][x]，0 空地，1 障碍，2 你的光轨（含你的车头），3 对手的光轨（含对手车头），
  me:    { x, y, dir, jumps, alive, length },   // dir 是 'up' | 'down' | 'left' | 'right'
  enemy: { 同上 }
}

## 返回的动作
可以直接返回方向字符串 'up' | 'down' | 'left' | 'right'，
或者返回对象 { dir: 'left', jump: true } 来使用跃迁。返回其他东西则保持原方向。

## 最简单的例子
function act(state, memory) {
  const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const free = (x, y) => x >= 0 && y >= 0 && x < state.width && y < state.height && state.grid[y][x] === 0;
  const me = state.me;
  for (const d of [me.dir, 'up', 'right', 'down', 'left']) {
    const [dx, dy] = D[d];
    if (free(me.x + dx, me.y + dy)) return d;
  }
  return me.dir;
}`;

export default {
  id: 'cycles',
  name: '光轨对决',
  tagline: '圈地封锁 · 空间计算',
  description: '两台光轨摩托在网格上疾驰，身后留下光墙。谁先无路可走谁出局，3 次跃迁可以飞越光墙。',
  tickRate: 12,
  maxTicks: MAX_TICKS,
  create, step, observe, isOver, result, snapshot, header, report, docs,
};
