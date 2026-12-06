// 灵晶采集：双方各有一座母港和几艘采集艇，在网格上抢采灵晶、运回入库，比终局库存。
// 原创规则（资源采集类玩法）。每 tick 一个回合：
//   下令（移动 / 原地采集 / 建前哨）→ 母港造艇 → 同时移动 → 相撞的全毁、货物洒落 → 原地的采集 → 回港卸货 → 灵脉涨潮。
import { makeRng } from './util.js';

const W = 32, H = 20, CELL = 30;
const MAX_TICKS = 300;
const CARGO = 100;          // 每艘艇最多装多少
const SHIP_COST = 150;      // 造一艘艇
const OUTPOST_COST = 250;   // 把一艘艇改成前哨（可以卸货的据点）
const START_BANK = 200;
const START_SHIPS = 2;
const MAX_SHIPS = 16;
const MAX_OUTPOSTS = 3;
const MAX_CELL = 255;
const TIDE_EVERY = 60, TIDE_GAIN = 40;
const DIRS = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };

const idx = (x, y) => y * W + x;
const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
const mirror = (x, y) => [W - 1 - x, H - 1 - y];

function generate(rng) {
  const crystal = new Array(W * H).fill(0);
  const wall = new Array(W * H).fill(0);
  // 母港：左半边随机，右边中心对称
  const bx = rng.int(3, 6), by = rng.int(4, H - 5);
  const bases = [[bx, by], mirror(bx, by)];
  const nearBase = (x, y) => bases.some(([px, py]) => Math.abs(px - x) <= 2 && Math.abs(py - y) <= 2);
  // 礁石：成团出现，对称
  const clusters = rng.int(7, 10);
  for (let k = 0; k < clusters; k++) {
    let x = rng.int(1, W - 2), y = rng.int(1, H - 2);
    const len = rng.int(2, 6);
    for (let s = 0; s < len; s++) {
      if (inside(x, y) && !nearBase(x, y)) {
        const [mx, my] = mirror(x, y);
        wall[idx(x, y)] = 1; wall[idx(mx, my)] = 1;
      }
      const d = rng.pick(['N', 'S', 'W', 'E']);
      x += DIRS[d][0]; y += DIRS[d][1];
    }
  }
  // 灵晶：几团矿脉（高斯团）叠在一层薄薄的底子上，对称
  const blobs = [];
  for (let k = 0; k < rng.int(5, 7); k++) blobs.push({ x: rng.range(2, W - 3), y: rng.range(1, H - 2), r: rng.range(1.6, 3.4), a: rng.range(90, 220) });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [mx, my] = mirror(x, y);
      if (idx(x, y) > idx(mx, my)) continue;
      let v = rng.int(0, 14);
      for (const b of blobs) {
        const d1 = (x - b.x) ** 2 + (y - b.y) ** 2, d2 = (mx - b.x) ** 2 + (my - b.y) ** 2;
        v += b.a * Math.exp(-d1 / (2 * b.r * b.r)) + b.a * Math.exp(-d2 / (2 * b.r * b.r));
      }
      v = Math.min(MAX_CELL, Math.round(v));
      crystal[idx(x, y)] = v; crystal[idx(mx, my)] = v;
    }
  }
  // 母港四周的近矿薄一点，免得开局原地挖就够
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (nearBase(x, y)) crystal[idx(x, y)] = Math.min(crystal[idx(x, y)], 12);
  for (let i = 0; i < W * H; i++) if (wall[i]) crystal[i] = 0;
  // 灵脉：六对会涨潮的格子，挑矿多、不是礁石、离母港不近的
  const cand = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) if (!wall[idx(x, y)] && !nearBase(x, y)) cand.push([x, y]);
  const veins = [];
  for (let k = 0; k < 6 && cand.length; k++) {
    const [x, y] = cand.splice(rng.int(0, cand.length - 1), 1)[0];
    const [mx, my] = mirror(x, y);
    if (wall[idx(mx, my)]) continue;
    veins.push(idx(x, y), idx(mx, my));
  }
  return { crystal, wall, bases, veins };
}

function create(seed) {
  const rng = makeRng(seed);
  const g = generate(rng);
  const world = {
    tick: 0, ...g, init: g.crystal.slice(),
    banks: [START_BANK, START_BANK],
    ships: [], nextShip: 1,
    outposts: [], // { x, y, owner }
    events: [], changed: new Set(),
    stats: [0, 1].map(() => ({ mined: 0, delivered: 0, built: 0, lost: 0, outposts: 0, invalid: 0, peakShips: START_SHIPS })),
    eliminated: [null, null],
  };
  for (let o = 0; o < 2; o++) {
    const [x, y] = g.bases[o];
    const spots = [[x, y - 1], [x, y + 1]].map(([sx, sy]) => (o ? [sx, sy] : [sx, sy]));
    for (let k = 0; k < START_SHIPS; k++) {
      const [sx, sy] = spots[k] && inside(...spots[k]) && !g.wall[idx(...spots[k])] ? spots[k] : [x, y];
      world.ships.push({ id: world.nextShip++, owner: o, x: sx, y: sy, cargo: 0 });
    }
  }
  return world;
}

function parseAction(a) {
  const moves = new Map();
  let build = false;
  if (a && typeof a === 'object') {
    build = !!a.build;
    const m = Array.isArray(a) ? a : a.moves;
    if (Array.isArray(m)) { for (const x of m) if (x && x.id != null) moves.set(Number(x.id), String(x.move ?? x.dir ?? '').toUpperCase()); }
    else if (m && typeof m === 'object') for (const [k, v] of Object.entries(m)) moves.set(Number(k), String(v).toUpperCase());
  }
  return { moves, build };
}

const depotAt = (world, owner, x, y) => (world.bases[owner][0] === x && world.bases[owner][1] === y) || world.outposts.some((o) => o.owner === owner && o.x === x && o.y === y);

function setCell(world, i, v) {
  if (world.crystal[i] !== v) { world.crystal[i] = v; world.changed.add(i); }
}

function step(world, actions) {
  world.tick++;
  const { events, stats } = world;
  const acts = [parseAction(actions[0]), parseAction(actions[1])];
  const staying = new Set();
  // 1. 下令：建前哨的先结算（艇变成据点，不再参与移动）
  for (const s of world.ships) {
    const cmd = acts[s.owner].moves.get(s.id) || 'X';
    if (cmd === 'O') {
      const ok = world.banks[s.owner] >= OUTPOST_COST && world.outposts.filter((o) => o.owner === s.owner).length < MAX_OUTPOSTS
        && !world.outposts.some((o) => o.x === s.x && o.y === s.y) && !world.bases.some(([bx, by]) => bx === s.x && by === s.y);
      if (ok) {
        world.banks[s.owner] -= OUTPOST_COST;
        world.banks[s.owner] += s.cargo;
        stats[s.owner].delivered += s.cargo;
        world.outposts.push({ x: s.x, y: s.y, owner: s.owner });
        stats[s.owner].outposts++;
        s.dead = true;
        events.push({ type: 'outpost', who: s.owner, x: s.x, y: s.y });
        continue;
      }
      stats[s.owner].invalid++;
      staying.add(s);
      continue;
    }
    const d = DIRS[cmd];
    if (!d) { if (cmd !== 'X' && cmd !== '') stats[s.owner].invalid++; staying.add(s); continue; }
    const nx = s.x + d[0], ny = s.y + d[1];
    if (!inside(nx, ny) || world.wall[idx(nx, ny)]) { stats[s.owner].invalid++; staying.add(s); continue; }
    s.nx = nx; s.ny = ny;
  }
  world.ships = world.ships.filter((s) => !s.dead);
  // 2. 造艇：新艇出现在母港，这一回合原地不动
  for (let o = 0; o < 2; o++) {
    if (!acts[o].build) continue;
    const mine = world.ships.filter((s) => s.owner === o).length;
    if (world.banks[o] < SHIP_COST || mine >= MAX_SHIPS) { stats[o].invalid++; continue; }
    world.banks[o] -= SHIP_COST;
    const [bx, by] = world.bases[o];
    const s = { id: world.nextShip++, owner: o, x: bx, y: by, cargo: 0, fresh: true };
    world.ships.push(s);
    staying.add(s);
    stats[o].built++;
    events.push({ type: 'build', who: o, x: bx, y: by });
  }
  // 3. 同时移动
  for (const s of world.ships) {
    if (s.nx != null) { s.x = s.nx; s.y = s.ny; delete s.nx; delete s.ny; }
  }
  // 4. 相撞：同一格里两艘以上，全部损毁，货物洒在那一格
  const byCell = new Map();
  for (const s of world.ships) { const k = idx(s.x, s.y); (byCell.get(k) || byCell.set(k, []).get(k)).push(s); }
  for (const [k, list] of byCell) {
    if (list.length < 2) continue;
    let spill = 0;
    for (const s of list) { spill += s.cargo; s.dead = true; stats[s.owner].lost++; }
    setCell(world, k, Math.min(MAX_CELL, world.crystal[k] + spill));
    events.push({ type: 'crash', x: k % W, y: Math.floor(k / W), owners: list.map((s) => s.owner), spill });
  }
  world.ships = world.ships.filter((s) => !s.dead);
  // 5. 原地不动的采集：取这一格的四分之一（至少 1），装满为止
  for (const s of world.ships) {
    if (!staying.has(s) || s.fresh) continue;
    const k = idx(s.x, s.y), c = world.crystal[k];
    const room = CARGO - s.cargo;
    if (c <= 0 || room <= 0) continue;
    const take = Math.min(room, c, Math.max(1, Math.ceil(c / 4)));
    s.cargo += take;
    setCell(world, k, c - take);
    stats[s.owner].mined += take;
  }
  for (const s of world.ships) delete s.fresh;
  // 6. 停在自己母港或前哨上的自动卸货
  for (const s of world.ships) {
    if (s.cargo > 0 && depotAt(world, s.owner, s.x, s.y)) {
      world.banks[s.owner] += s.cargo;
      stats[s.owner].delivered += s.cargo;
      if (s.cargo >= 60) events.push({ type: 'unload', who: s.owner, x: s.x, y: s.y, amount: s.cargo });
      s.cargo = 0;
    }
  }
  // 7. 灵脉涨潮：每 60 回合，灵脉格和它四邻各涨 40
  if (world.tick % TIDE_EVERY === 0 && world.tick < MAX_TICKS) {
    for (const v of world.veins) {
      const vx = v % W, vy = Math.floor(v / W);
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = vx + dx, y = vy + dy;
        if (!inside(x, y) || world.wall[idx(x, y)]) continue;
        setCell(world, idx(x, y), Math.min(MAX_CELL, world.crystal[idx(x, y)] + TIDE_GAIN));
      }
    }
    events.push({ type: 'tide' });
  }
  // 8. 没艇又造不起艇的一方出局
  for (let o = 0; o < 2; o++) {
    const n = world.ships.filter((s) => s.owner === o).length;
    stats[o].peakShips = Math.max(stats[o].peakShips, n);
    if (world.eliminated[o] === null && !n && world.banks[o] < SHIP_COST) {
      world.eliminated[o] = world.tick;
      events.push({ type: 'eliminated', who: o });
    }
  }
}

function side(world, o) {
  return {
    bank: world.banks[o],
    base: { x: world.bases[o][0], y: world.bases[o][1] },
    outposts: world.outposts.filter((p) => p.owner === o).map((p) => ({ x: p.x, y: p.y })),
    ships: world.ships.filter((s) => s.owner === o).map((s) => ({ id: s.id, x: s.x, y: s.y, cargo: s.cargo })),
  };
}

function observe(world, i) {
  const rows = (arr) => Array.from({ length: H }, (_, y) => arr.slice(y * W, y * W + W));
  return {
    tick: world.tick, maxTicks: MAX_TICKS, width: W, height: H,
    crystal: rows(world.crystal),
    walls: world._wallRows || (world._wallRows = rows(world.wall)),
    veins: world.veins.map((v) => ({ x: v % W, y: Math.floor(v / W) })),
    nextTide: world.tick < MAX_TICKS ? (Math.floor(world.tick / TIDE_EVERY) + 1) * TIDE_EVERY : null,
    me: side(world, i), enemy: side(world, 1 - i),
    rules: { cargo: CARGO, shipCost: SHIP_COST, outpostCost: OUTPOST_COST, maxShips: MAX_SHIPS, maxOutposts: MAX_OUTPOSTS, tideEvery: TIDE_EVERY, tideGain: TIDE_GAIN },
  };
}

function isOver(world) {
  // 一方出局后另一方照样采到终局（出局方库存可能还领先）；两边都出局就提前结束
  return world.tick >= MAX_TICKS || (world.eliminated[0] !== null && world.eliminated[1] !== null);
}

function result(world) {
  const b = world.banks;
  let winner = -1, reason = 'draw';
  if (b[0] !== b[1]) {
    winner = b[0] > b[1] ? 0 : 1;
    reason = world.eliminated[1 - winner] !== null ? 'ko' : 'timeout';
  }
  return {
    winner, reason, ticks: world.tick, scores: [b[0], b[1]],
    stats: world.stats.map((s, o) => ({ ...s, bank: b[o], ships: world.ships.filter((x) => x.owner === o).length })),
  };
}

// 帧：库存、艇、前哨；格子只记变化（每 20 回合一个完整关键帧，方便跳转）
function snapshot(world) {
  const f = {
    t: world.tick,
    b: world.banks.slice(),
    s: world.ships.map((s) => [s.id, s.owner, s.x, s.y, s.cargo]),
    o: world.outposts.map((p) => [p.x, p.y, p.owner]),
  };
  if (world.tick % 20 === 0) f.c = world.crystal.slice();
  else if (world.changed.size) f.d = [...world.changed].map((i) => [i, world.crystal[i]]);
  world.changed.clear();
  return f;
}

function header(world) {
  return { w: W, h: H, cell: CELL, walls: world.wall.flatMap((v, i) => (v ? [i] : [])), veins: world.veins, bases: world.bases, init: world.init, cargo: CARGO, tideEvery: TIDE_EVERY };
}

function report(res, i) {
  const s = res.stats[i], o = res.stats[1 - i];
  const parts = [`终局库存 ${s.bank}（对手 ${o.bank}）`];
  parts.push(`采集 ${s.mined}、入库 ${s.delivered}；造艇 ${s.built} 艘，最多同时 ${s.peakShips} 艘，结束时还剩 ${s.ships} 艘`);
  if (s.lost) parts.push(`相撞损失 ${s.lost} 艘（货物洒在原地）`);
  if (s.outposts) parts.push(`建了 ${s.outposts} 座前哨`);
  if (s.invalid) parts.push(`有 ${s.invalid} 条命令无效（撞礁石或出界、钱不够造艇或建前哨、前哨位置不合法等），按原地不动处理`);
  parts.push(`对手采集 ${o.mined}、造艇 ${o.built} 艘、损失 ${o.lost} 艘、前哨 ${o.outposts} 座`);
  return parts.join('；');
}

const docs = `## 灵晶采集 规则
- 场地 ${W}×${H} 的网格，关于中心点对称。有礁石格（不能进入）和灵晶格（每格 0~${MAX_CELL} 单位）。
- 双方各有一座母港（固定格子），开局库存 ${START_BANK}、${START_SHIPS} 艘采集艇。每艇最多装 ${CARGO}。
- 每 tick 一个回合，每秒 10 回合，最多 ${MAX_TICKS} 回合。回合顺序：
  1. 双方同时给每艘艇下令：N / S / W / E 移动一格（y 向下增大，N 是 y−1），X 原地不动，O 把这艘艇改建成前哨。
     撞礁石、出界、不认识的命令都按原地不动处理。
  2. 建前哨：花 ${OUTPOST_COST} 库存，艇消失、货物直接入库，这一格变成你的前哨（以后也能卸货）。每方最多 ${MAX_OUTPOSTS} 座，不能建在母港或已有前哨上。
  3. 造艇：返回 build: true 且库存 ≥ ${SHIP_COST}，就花 ${SHIP_COST} 在母港造一艘新艇（这一回合原地不动、不采集）。每方最多 ${MAX_SHIPS} 艘。
  4. 所有艇同时移动。
  5. 相撞：移动后同一格里有两艘及以上的艇（不分敌我，包括刚造出来的），全部损毁，它们的货物洒在那一格变回灵晶。
     只看移动后的位置，两艘艇互换位置不算相撞。
  6. 采集：这一回合原地不动（X 或无效命令）的艇，从脚下这一格取走 ceil(格子灵晶 / 4)（至少 1，不超过剩余装载量）。
  7. 卸货：停在自己母港或前哨上的艇，货物自动全部入库。
  8. 灵脉涨潮：第 ${TIDE_EVERY}、${TIDE_EVERY * 2}、${TIDE_EVERY * 3}、${TIDE_EVERY * 4} 回合结束时，每个灵脉格和它上下左右四格各涨 ${TIDE_GAIN}（上限 ${MAX_CELL}，礁石除外）。
- 一方没有艇、库存又不够造艇，即出局（库存保留，另一方照常采到终局）；两方都出局时比赛提前结束。
- ${MAX_TICKS} 回合结束时比库存（艇上没卸的货不算），多者胜，相同为平局。
- 敌方艇可以开进你的母港。母港格上有敌艇时你造艇会和它相撞，双双损毁。

## state 结构
{
  tick, maxTicks: ${MAX_TICKS}, width: ${W}, height: ${H},
  crystal: crystal[y][x] = 这一格的灵晶,          // ${H} 行 × ${W} 列
  walls:   walls[y][x] = 1 表示礁石,
  veins:   [ { x, y } ],                          // 灵脉格（会涨潮）
  nextTide: 下一次涨潮的回合（没有了是 null）,
  me:    { bank, base: { x, y }, outposts: [ { x, y } ], ships: [ { id, x, y, cargo } ] },
  enemy: { bank, base: { x, y }, outposts: [ { x, y } ], ships: [ { id, x, y, cargo } ] },
  rules: { cargo, shipCost, outpostCost, maxShips, maxOutposts, tideEvery, tideGain }
}
艇的 id 整局不变，可以用 memory 记每艘艇的任务。

## 返回的动作
{ moves: { 艇id: 'N' | 'S' | 'W' | 'E' | 'X' | 'O', ... }, build: true | false }
没写到的艇原地不动。也可以写成 { moves: [ { id, move }, ... ], build }。

## 最简单的例子
function act(state, memory) {
  const me = state.me, moves = {};
  for (const s of me.ships) {
    const home = me.base;
    if (s.cargo >= 80) { moves[s.id] = s.x < home.x ? 'E' : s.x > home.x ? 'W' : s.y < home.y ? 'S' : s.y > home.y ? 'N' : 'X'; continue; }
    if (state.crystal[s.y][s.x] >= 20) { moves[s.id] = 'X'; continue; }
    moves[s.id] = ['N', 'S', 'W', 'E'][(s.id + state.tick) % 4];
  }
  return { moves, build: me.bank >= state.rules.shipCost && me.ships.length < 6 && state.tick < 200 };
}`;

export default {
  id: 'crystal',
  name: '灵晶采集',
  tagline: '资源调度 · 路径规划',
  description: '采集艇在网格上抢采灵晶、运回母港入库，库存可以再造艇、建前哨。相撞全毁，货物洒地；灵脉定时涨潮。比的是谁的物流更高效。',
  tickRate: 10,
  maxTicks: MAX_TICKS,
  create, step, observe, isOver, result, snapshot, header, report, docs,
};
