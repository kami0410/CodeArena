// 爆破迷宫：网格放炸弹，炸箱子拿强化，90 秒后缩圈。
import { makeRng } from './util.js';

const GW = 15, GH = 13;
const FUSE = 20, FIRE_TICKS = 4, START_RANGE = 2, MAX_RANGE = 8, MAX_BOMBS = 6;
const SD_START = 720, SD_EVERY = 2, MAX_TICKS = 1200;
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const POWER_TYPES = ['range', 'bomb'];

function spiral() {
  const out = [];
  let x0 = 1, y0 = 1, x1 = GW - 2, y1 = GH - 2;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) out.push([x, y0]);
    for (let y = y0 + 1; y <= y1; y++) out.push([x1, y]);
    if (y0 < y1) for (let x = x1 - 1; x >= x0; x--) out.push([x, y1]);
    if (x0 < x1) for (let y = y1 - 1; y > y0; y--) out.push([x0, y]);
    x0++; y0++; x1--; y1--;
  }
  return out;
}
const SPIRAL = spiral();

function create(seed) {
  const rng = makeRng(seed);
  const grid = new Int8Array(GW * GH);
  const hidden = new Map();
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      if (x === 0 || y === 0 || x === GW - 1 || y === GH - 1 || (x % 2 === 0 && y % 2 === 0)) grid[y * GW + x] = 1;
    }
  }
  const safe = new Set(['1,1', '2,1', '1,2', '3,1', '1,3']);
  for (let y = 1; y < GH - 1; y++) {
    for (let x = 1; x < GW - 1; x++) {
      const mx = GW - 1 - x, my = GH - 1 - y;
      if (y * GW + x > my * GW + mx) continue; // 只处理一半，另一半镜像
      if (grid[y * GW + x] !== 0) continue;
      if (safe.has(`${x},${y}`) || safe.has(`${mx},${my}`)) continue;
      if (!rng.chance(0.66)) continue;
      grid[y * GW + x] = 2;
      grid[my * GW + mx] = 2;
      if (rng.chance(0.38)) {
        const t = rng.pick(POWER_TYPES);
        hidden.set(y * GW + x, t);
        hidden.set(my * GW + mx, t);
      }
    }
  }
  const mk = (id, x, y) => ({ id, x, y, alive: true, maxBombs: 1, range: START_RANGE, stats: { bombs: 0, crates: 0, powerups: 0, deathTick: null, deathCause: null, kills: 0 } });
  return {
    tick: 0, grid, hidden, events: [],
    players: [mk(0, 1, 1), mk(1, GW - 2, GH - 2)],
    bombs: [], fire: [], powerups: [], sdIndex: 0,
  };
}

const idx = (x, y) => y * GW + x;

function bombAt(world, x, y) {
  return world.bombs.find((b) => b.x === x && b.y === y);
}

function explode(world, first) {
  const { grid, events } = world;
  const queue = [first];
  first.exploding = true;
  while (queue.length) {
    const b = queue.shift();
    const cells = [[b.x, b.y]];
    for (const [dx, dy] of Object.values(DIRS)) {
      for (let r = 1; r <= b.range; r++) {
        const x = b.x + dx * r, y = b.y + dy * r;
        const c = grid[idx(x, y)];
        if (c === 1) break;
        cells.push([x, y]);
        if (c === 2) break;
        const other = bombAt(world, x, y);
        if (other && !other.exploding) { other.exploding = true; queue.push(other); }
      }
    }
    for (const [x, y] of cells) {
      if (grid[idx(x, y)] === 2) {
        grid[idx(x, y)] = 0;
        world.players[b.owner].stats.crates++;
        const t = world.hidden.get(idx(x, y));
        events.push({ type: 'crate', x, y, reveal: t || null });
        if (t) { world.powerups.push({ x, y, type: t, fresh: true }); world.hidden.delete(idx(x, y)); }
      } else {
        // 火焰烧掉地上旧的强化道具（刚炸出来的不会被这次火焰烧掉）
        const pi = world.powerups.findIndex((p) => p.x === x && p.y === y && !p.fresh);
        if (pi >= 0) { events.push({ type: 'burnPowerup', x, y }); world.powerups.splice(pi, 1); }
      }
      const existing = world.fire.find((f) => f.x === x && f.y === y);
      if (existing) { existing.ttl = FIRE_TICKS; existing.owner = b.owner; }
      else world.fire.push({ x, y, ttl: FIRE_TICKS, owner: b.owner });
    }
    events.push({ type: 'explode', x: b.x, y: b.y, owner: b.owner, cells });
  }
  world.bombs = world.bombs.filter((b) => !b.exploding);
}

function kill(world, p, cause, killer) {
  if (!p.alive) return;
  p.alive = false;
  p.stats.deathTick = world.tick;
  p.stats.deathCause = cause;
  if (killer !== undefined && killer !== p.id) world.players[killer].stats.kills++;
  world.events.push({ type: 'death', who: p.id, x: p.x, y: p.y, cause });
}

function step(world, actions) {
  world.tick++;
  const { grid, events, players } = world;
  for (const p of world.powerups) p.fresh = false;

  // 1. 放炸弹，再移动
  for (const p of players) {
    if (!p.alive) continue;
    const a = actions[p.id] && typeof actions[p.id] === 'object' ? actions[p.id] : (typeof actions[p.id] === 'string' ? { move: actions[p.id] } : {});
    if (a.bomb === true) {
      const mine = world.bombs.filter((b) => b.owner === p.id).length;
      if (mine < p.maxBombs && !bombAt(world, p.x, p.y)) {
        world.bombs.push({ x: p.x, y: p.y, fuse: FUSE, range: p.range, owner: p.id });
        p.stats.bombs++;
        events.push({ type: 'bomb', who: p.id, x: p.x, y: p.y });
      }
    }
    const d = DIRS[a.move];
    if (d) {
      const nx = p.x + d[0], ny = p.y + d[1];
      if (grid[idx(nx, ny)] === 0 && !bombAt(world, nx, ny)) { p.x = nx; p.y = ny; }
    }
  }

  // 2. 火焰衰减
  for (const f of world.fire) f.ttl--;
  world.fire = world.fire.filter((f) => f.ttl > 0);

  // 3. 引信与爆炸
  for (const b of world.bombs) b.fuse--;
  let next;
  while ((next = world.bombs.find((b) => b.fuse <= 0 && !b.exploding))) explode(world, next);

  // 4. 缩圈
  if (world.tick >= SD_START && (world.tick - SD_START) % SD_EVERY === 0 && world.sdIndex < SPIRAL.length) {
    let placed = false;
    while (!placed && world.sdIndex < SPIRAL.length) {
      const [x, y] = SPIRAL[world.sdIndex++];
      if (grid[idx(x, y)] === 1) continue;
      grid[idx(x, y)] = 1;
      world.hidden.delete(idx(x, y));
      world.bombs = world.bombs.filter((b) => !(b.x === x && b.y === y));
      world.powerups = world.powerups.filter((u) => !(u.x === x && u.y === y));
      world.fire = world.fire.filter((f) => !(f.x === x && f.y === y));
      events.push({ type: 'closeIn', x, y });
      for (const p of players) if (p.alive && p.x === x && p.y === y) kill(world, p, '被缩圈压扁');
      placed = true;
    }
  }

  // 5. 火焰伤害
  for (const p of players) {
    if (!p.alive) continue;
    const f = world.fire.find((q) => q.x === p.x && q.y === p.y);
    if (f) kill(world, p, f.owner === p.id ? '被自己的炸弹炸死' : '被对手的炸弹炸死', f.owner);
  }

  // 6. 拾取
  for (const p of players) {
    if (!p.alive) continue;
    const i = world.powerups.findIndex((u) => u.x === p.x && u.y === p.y);
    if (i < 0) continue;
    const u = world.powerups[i];
    if (u.type === 'range') p.range = Math.min(MAX_RANGE, p.range + 1);
    else p.maxBombs = Math.min(MAX_BOMBS, p.maxBombs + 1);
    p.stats.powerups++;
    world.powerups.splice(i, 1);
    events.push({ type: 'powerup', who: p.id, x: p.x, y: p.y, kind: u.type });
  }
}

function observe(world, i) {
  const rows = [];
  for (let y = 0; y < GH; y++) {
    const row = [];
    for (let x = 0; x < GW; x++) row.push(world.grid[idx(x, y)]);
    rows.push(row);
  }
  const v = (p) => ({
    x: p.x, y: p.y, alive: p.alive, range: p.range, maxBombs: p.maxBombs,
    bombsLeft: p.maxBombs - world.bombs.filter((b) => b.owner === p.id).length,
  });
  const nextIdx = world.sdIndex < SPIRAL.length ? SPIRAL[world.sdIndex] : null;
  return {
    tick: world.tick, maxTicks: MAX_TICKS, width: GW, height: GH,
    grid: rows,
    bombs: world.bombs.map((b) => ({ x: b.x, y: b.y, fuse: b.fuse, range: b.range, mine: b.owner === i })),
    fire: world.fire.map((f) => ({ x: f.x, y: f.y, ttl: f.ttl })),
    powerups: world.powerups.map((u) => ({ x: u.x, y: u.y, type: u.type })),
    me: v(world.players[i]),
    enemy: v(world.players[1 - i]),
    suddenDeath: { startsAt: SD_START, every: SD_EVERY, started: world.tick >= SD_START, next: nextIdx ? { x: nextIdx[0], y: nextIdx[1] } : null },
    rules: { fuse: FUSE, fireTicks: FIRE_TICKS, maxRange: MAX_RANGE, maxBombs: MAX_BOMBS },
  };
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
  return {
    winner, reason, ticks: world.tick,
    scores: [a.stats.crates, b.stats.crates],
    stats: world.players.map((p) => ({ ...p.stats, range: p.range, maxBombs: p.maxBombs })),
  };
}

function snapshot(world) {
  let g = '';
  for (let i = 0; i < world.grid.length; i++) g += world.grid[i];
  return {
    t: world.tick, g,
    p: world.players.map((p) => [p.x, p.y, p.alive ? 1 : 0, p.range, p.maxBombs]),
    b: world.bombs.map((b) => [b.x, b.y, b.fuse, b.owner]),
    f: world.fire.map((f) => [f.x, f.y, f.owner, f.ttl]),
    u: world.powerups.map((u) => [u.x, u.y, u.type === 'range' ? 0 : 1]),
  };
}

function header() {
  return { gw: GW, gh: GH, fuse: FUSE, sdStart: SD_START };
}

function report(res, i) {
  const s = res.stats[i], o = res.stats[1 - i];
  const parts = [`放炸弹 ${s.bombs} 个，炸开箱子 ${s.crates} 个，拿到强化 ${s.powerups} 个（最终火力 ${s.range}、炸弹数 ${s.maxBombs}）`];
  if (s.deathCause) parts.push(`第 ${s.deathTick} tick ${s.deathCause}`);
  else parts.push('存活到最后');
  if (o.deathCause) parts.push(`对手第 ${o.deathTick} tick ${o.deathCause}`);
  return parts.join('；');
}

const docs = `## 爆破迷宫 规则
- 网格 15 列 × 13 行，坐标 (x, y)，x 向右 0..14，y 向下 0..12。四周和所有 x、y 都是偶数的格子是不可破坏的石柱。
- 其余格子随机分布可炸开的木箱（关于中心对称）。约 38% 的木箱里藏着强化道具，炸开后掉在原地。
- 每秒 8 tick。每 tick 先处理放炸弹，再处理移动：一次最多走 1 格，不能走进石柱、木箱、炸弹所在格（站在自己刚放的炸弹上可以离开）。两名玩家可以重叠。
- 炸弹：引信 20 tick。爆炸火焰向上下左右延伸"火力"格，遇到石柱停止；遇到木箱会炸掉木箱并停在那里；火焰碰到别的炸弹会引发连锁爆炸。
- 火焰持续 4 tick，期间站在火焰格里（包括走进去）就会被炸死。自己的炸弹也会炸死自己。
- 初始：火力 2，同时最多 1 个炸弹。强化 range 让火力 +1（上限 8），强化 bomb 让同时可放炸弹数 +1（上限 6）。火焰会烧掉地上已有的强化道具。
- 第 720 tick（90 秒）起开始缩圈：每 2 tick 沿顺时针螺旋从外圈向内把一个格子变成石柱，被压到就死。
- 一方死亡另一方存活即获胜；同一 tick 双双死亡为平局；1200 tick 双方都活着为平局。
- 出生点：一方在 (1, 1)，另一方在 (13, 11)。

## state 结构
{
  tick, maxTicks, width: 15, height: 13,
  grid: grid[y][x]，0 空地，1 石柱，2 木箱（炸弹、火焰、道具另外列出）,
  bombs:    [ { x, y, fuse, range, mine } ],   // fuse 为剩余 tick 数，到 0 时爆炸
  fire:     [ { x, y, ttl } ],                 // 正在燃烧的格子
  powerups: [ { x, y, type } ],                // type: 'range' | 'bomb'
  me:    { x, y, alive, range, maxBombs, bombsLeft },
  enemy: { 同上 },
  suddenDeath: { startsAt, every, started, next: { x, y } | null },  // next 是下一个将被封死的格子
  rules: { fuse, fireTicks, maxRange, maxBombs }
}

## 返回的动作
{ move: 'up' | 'down' | 'left' | 'right' | 'stay', bomb: true/false }
bomb 为 true 时先在你当前所站的格子放炸弹，然后再执行 move。也可以只返回方向字符串。

## 最简单的例子（会乱跑，偶尔放炸弹并逃开）
function act(state, memory) {
  const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const me = state.me;
  const ok = (x, y) => state.grid[y][x] === 0 && !state.bombs.some(b => b.x === x && b.y === y);
  const opts = Object.keys(D).filter(d => ok(me.x + D[d][0], me.y + D[d][1]));
  const nearCrate = Object.values(D).some(([dx, dy]) => state.grid[me.y + dy][me.x + dx] === 2);
  const move = opts.length ? opts[(state.tick >> 2) % opts.length] : 'stay';
  return { move, bomb: nearCrate && me.bombsLeft > 0 && opts.length > 0 };
}`;

export default {
  id: 'bomb',
  name: '爆破迷宫',
  tagline: '引信计时 · 封路围杀',
  description: '在石柱迷宫里放炸弹、炸木箱、抢强化。火焰连锁、自爆风险和 90 秒后的缩圈逼人决战。',
  tickRate: 8,
  maxTicks: MAX_TICKS,
  create, step, observe, isOver, result, snapshot, header, report, docs,
};
