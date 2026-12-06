// 遗迹迷雾：双方各带 4 名斥候，在被迷雾笼罩的古城废墟里争夺 8 座遗迹，占着遗迹每回合得分。
// 原创规则（迷雾争夺类玩法，思路受资源/迷雾类 AI 比赛启发，未使用任何第三方代码）。每 tick 一个回合：
//   下令（移动 / 原地 / 照明弹）→ 撞向敌人的变成攻击 → 同时移动（冲突的都不动）→ 结算伤害、阵亡 → 复活、营地治疗 → 遗迹易主 → 计分。
import { makeRng } from './util.js';

const W = 26, H = 16, CELL = 30;
const MAX_TICKS = 300;
const SCOUTS = 4;
const HP = 3;
const RESPAWN = 20;          // 阵亡后多少回合在营地复活
const HEAL_EVERY = 5;        // 站在自己营地上每 5 回合回 1 血
const VISION = 4;            // 视野半径（欧氏距离）
const BASE_VISION = 3;
const FLARE_COOLDOWN = 40, FLARE_TICKS = 3;
const RELICS = 8;
const DIRS = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };

const idx = (x, y) => y * W + x;
const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
const mirror = (x, y) => [W - 1 - x, H - 1 - y];

function generate(rng) {
  const wall = new Array(W * H).fill(0);
  const by = rng.int(3, H - 4);
  const bases = [[1, by], mirror(1, by)];
  const near = (x, y, pts, r) => pts.some(([px, py]) => Math.abs(px - x) + Math.abs(py - y) <= r);
  // 遗迹：正中一对（挨着中心、互为镜像），其余三对对称
  const cx = W / 2 - 1, cy = H / 2 - 1 - rng.int(0, 2);
  const relics = [[cx, cy], mirror(cx, cy)];
  let guard = 0;
  while (relics.length < RELICS && guard++ < 500) {
    const x = rng.int(4, Math.floor(W / 2) - 2), y = rng.int(1, H - 2);
    if (near(x, y, relics, 4) || near(x, y, bases, 5)) continue;
    const m = mirror(x, y);
    if (near(m[0], m[1], relics, 4)) continue;
    relics.push([x, y], m);
  }
  // 断墙：成段出现，对称；不压遗迹、不堵营地
  const keep = (x, y) => near(x, y, relics, 1) || near(x, y, bases, 2);
  for (let k = rng.int(9, 13); k > 0; k--) {
    let x = rng.int(2, W - 3), y = rng.int(0, H - 1);
    const len = rng.int(2, 5), d = rng.pick(['N', 'S', 'W', 'E']);
    for (let s = 0; s < len; s++) {
      if (inside(x, y) && !keep(x, y)) {
        const [mx, my] = mirror(x, y);
        if (!keep(mx, my)) { wall[idx(x, y)] = 1; wall[idx(mx, my)] = 1; }
      }
      x += DIRS[d][0]; y += DIRS[d][1];
    }
  }
  // 保证连通：从营地 BFS，到不了的遗迹就把路上的墙拆掉（对称地拆）
  const reach = () => {
    const seen = new Uint8Array(W * H), q = [idx(...bases[0])];
    seen[q[0]] = 1;
    for (let h = 0; h < q.length; h++) {
      const k = q[h], x = k % W, y = (k / W) | 0;
      for (const [dx, dy] of Object.values(DIRS)) {
        const nx = x + dx, ny = y + dy;
        if (inside(nx, ny) && !wall[idx(nx, ny)] && !seen[idx(nx, ny)]) { seen[idx(nx, ny)] = 1; q.push(idx(nx, ny)); }
      }
    }
    return seen;
  };
  for (let pass = 0; pass < 20; pass++) {
    const seen = reach();
    const lost = [...relics, bases[1]].find(([x, y]) => !seen[idx(x, y)]);
    if (!lost) break;
    // 从这个点朝营地方向直线拆墙
    let [x, y] = lost;
    while (!seen[idx(x, y)]) {
      if (wall[idx(x, y)]) { wall[idx(x, y)] = 0; const [mx, my] = mirror(x, y); wall[idx(mx, my)] = 0; }
      if (x !== bases[0][0]) x += x > bases[0][0] ? -1 : 1; else y += y > bases[0][1] ? -1 : 1;
    }
  }
  return { wall, bases, relics: relics.map(([x, y]) => idx(x, y)) };
}

function create(seed) {
  const rng = makeRng(seed);
  const g = generate(rng);
  const world = {
    tick: 0, ...g,
    owner: g.relics.map(() => -1),
    scores: [0, 0],
    units: [], flareCd: [0, 0], flareLeft: [0, 0],
    events: [],
    stats: [0, 1].map(() => ({ captures: 0, kills: 0, deaths: 0, hits: 0, flares: 0, invalid: 0, held: 0 })),
  };
  for (let o = 0; o < 2; o++) {
    const [bx, by] = g.bases[o];
    const spots = [[bx, by], [bx, by - 1], [bx, by + 1], [bx + (o ? -1 : 1), by]];
    for (let k = 0; k < SCOUTS; k++) {
      const [x, y] = spots[k];
      world.units.push({ id: o * 10 + k + 1, owner: o, x, y, hp: HP, dead: 0 });
    }
  }
  return world;
}

function parseAction(a) {
  const moves = new Map();
  let flare = false;
  if (a && typeof a === 'object') {
    flare = !!a.flare;
    const m = Array.isArray(a) ? a : a.moves;
    if (Array.isArray(m)) { for (const x of m) if (x && x.id != null) moves.set(Number(x.id), String(x.move ?? x.dir ?? '').toUpperCase()); }
    else if (m && typeof m === 'object') for (const [k, v] of Object.entries(m)) moves.set(Number(k), String(v).toUpperCase());
  }
  return { moves, flare };
}

// 一方当前看得见的格子
function visibility(world, o) {
  const vis = new Uint8Array(W * H);
  if (world.flareLeft[o] > 0) { vis.fill(1); return vis; }
  const eyes = world.units.filter((u) => u.owner === o && !u.dead).map((u) => [u.x, u.y, VISION]);
  eyes.push([...world.bases[o], BASE_VISION]);
  for (const [ex, ey, r] of eyes) {
    for (let y = Math.max(0, ey - r); y <= Math.min(H - 1, ey + r); y++) {
      for (let x = Math.max(0, ex - r); x <= Math.min(W - 1, ex + r); x++) {
        if ((x - ex) ** 2 + (y - ey) ** 2 <= r * r) vis[idx(x, y)] = 1;
      }
    }
  }
  return vis;
}

function step(world, actions) {
  world.tick++;
  const { events, stats } = world;
  const acts = [parseAction(actions[0]), parseAction(actions[1])];
  // 照明弹
  for (let o = 0; o < 2; o++) {
    if (world.flareLeft[o] > 0) world.flareLeft[o]--;
    if (world.flareCd[o] > 0) world.flareCd[o]--;
    if (!acts[o].flare) continue;
    if (world.flareCd[o] > 0) { stats[o].invalid++; continue; }
    world.flareCd[o] = FLARE_COOLDOWN;
    world.flareLeft[o] = FLARE_TICKS;
    stats[o].flares++;
    events.push({ type: 'flare', who: o });
  }
  const live = world.units.filter((u) => !u.dead);
  const at = new Map(live.map((u) => [idx(u.x, u.y), u]));
  // 1. 意图：撞向敌人 = 攻击（原地不动）；撞墙出界 = 原地
  const hits = new Map();
  const movers = [];
  for (const u of live) {
    const cmd = acts[u.owner].moves.get(u.id) || 'X';
    const d = DIRS[cmd];
    if (!d) { if (cmd !== 'X' && cmd !== '') stats[u.owner].invalid++; continue; }
    const nx = u.x + d[0], ny = u.y + d[1];
    if (!inside(nx, ny) || world.wall[idx(nx, ny)]) { stats[u.owner].invalid++; continue; }
    const t = at.get(idx(nx, ny));
    if (t && t.owner !== u.owner) {
      hits.set(t, (hits.get(t) || 0) + 1);
      stats[u.owner].hits++;
      events.push({ type: 'hit', who: u.owner, x: t.x, y: t.y, fx: u.x, fy: u.y });
      continue;
    }
    movers.push({ u, nx, ny });
  }
  // 2. 同时移动：目标格被原地不动的单位占着、被两个以上单位争、或两人互换位置，都不动；反复到稳定
  let moving = movers.slice();
  for (let changed = true; changed;) {
    changed = false;
    const goingFrom = new Set(moving.map((m) => idx(m.u.x, m.u.y)));
    const count = new Map();
    for (const m of moving) { const k = idx(m.nx, m.ny); count.set(k, (count.get(k) || 0) + 1); }
    const swap = new Map(moving.map((m) => [`${idx(m.u.x, m.u.y)}>${idx(m.nx, m.ny)}`, true]));
    const keep = moving.filter((m) => {
      const k = idx(m.nx, m.ny);
      if (count.get(k) > 1) return false;
      if (at.has(k) && !goingFrom.has(k)) return false;
      if (swap.has(`${k}>${idx(m.u.x, m.u.y)}`)) return false;
      return true;
    });
    if (keep.length !== moving.length) { moving = keep; changed = true; }
  }
  for (const m of moving) { m.u.x = m.nx; m.u.y = m.ny; }
  // 3. 伤害与阵亡
  for (const [u, n] of hits) {
    u.hp -= n;
    if (u.hp <= 0) {
      u.dead = RESPAWN; u.hp = 0;
      stats[u.owner].deaths++;
      stats[1 - u.owner].kills++;
      events.push({ type: 'kill', who: 1 - u.owner, x: u.x, y: u.y });
    }
  }
  // 4. 复活与营地治疗
  for (const u of world.units) {
    if (u.dead) {
      if (u.dead === RESPAWN && hits.has(u)) continue; // 本回合刚阵亡
      u.dead--;
      if (!u.dead) {
        const [bx, by] = world.bases[u.owner];
        const occ = new Set(world.units.filter((v) => !v.dead && v !== u).map((v) => idx(v.x, v.y)));
        const spot = [[bx, by], [bx, by - 1], [bx, by + 1], [bx + (u.owner ? -1 : 1), by], [bx + (u.owner ? -1 : 1), by - 1], [bx + (u.owner ? -1 : 1), by + 1]]
          .find(([x, y]) => inside(x, y) && !world.wall[idx(x, y)] && !occ.has(idx(x, y)));
        if (spot) { u.x = spot[0]; u.y = spot[1]; u.hp = HP; events.push({ type: 'respawn', who: u.owner, x: u.x, y: u.y }); } else u.dead = 1;
      }
      continue;
    }
    const [bx, by] = world.bases[u.owner];
    if (u.x === bx && u.y === by && u.hp < HP && world.tick % HEAL_EVERY === 0) u.hp++;
  }
  // 5. 遗迹易主：遗迹格和上下左右四格里只有一方的人，就归这一方
  world.relics.forEach((k, i) => {
    const rx = k % W, ry = (k / W) | 0;
    const near = [0, 0];
    for (const u of world.units) if (!u.dead && Math.abs(u.x - rx) + Math.abs(u.y - ry) <= 1) near[u.owner]++;
    const side = near[0] && !near[1] ? 0 : near[1] && !near[0] ? 1 : -1;
    if (side >= 0 && world.owner[i] !== side) {
      events.push({ type: 'capture', who: side, prev: world.owner[i], x: rx, y: ry, relic: i });
      world.owner[i] = side;
      stats[side].captures++;
    }
  });
  // 6. 计分
  for (const o of world.owner) if (o >= 0) { world.scores[o]++; stats[o].held++; }
}

function side(world, o, vis) {
  return world.units.filter((u) => u.owner === o && (vis ? !u.dead && vis[idx(u.x, u.y)] : true))
    .map((u) => (vis ? { id: u.id, x: u.x, y: u.y, hp: u.hp } : { id: u.id, x: u.x, y: u.y, hp: u.hp, dead: u.dead > 0, respawnIn: u.dead }));
}

function observe(world, i) {
  const rows = (arr) => Array.from({ length: H }, (_, y) => Array.from(arr.slice(y * W, y * W + W)));
  const vis = visibility(world, i);
  return {
    tick: world.tick, maxTicks: MAX_TICKS, width: W, height: H,
    walls: world._wallRows || (world._wallRows = rows(world.wall)),
    visible: rows(vis),
    relics: world.relics.map((k, r) => ({ x: k % W, y: (k / W) | 0, owner: world.owner[r] === -1 ? null : world.owner[r] === i ? 'me' : 'enemy' })),
    score: { me: world.scores[i], enemy: world.scores[1 - i] },
    me: { base: { x: world.bases[i][0], y: world.bases[i][1] }, units: side(world, i, null), flareReady: world.flareCd[i] === 0, flareCooldown: world.flareCd[i] },
    enemy: { base: { x: world.bases[1 - i][0], y: world.bases[1 - i][1] }, units: side(world, 1 - i, vis) },
    rules: { hp: HP, respawn: RESPAWN, healEvery: HEAL_EVERY, vision: VISION, baseVision: BASE_VISION, flareCooldown: FLARE_COOLDOWN, flareTicks: FLARE_TICKS },
  };
}

const isOver = (world) => world.tick >= MAX_TICKS;

function result(world) {
  const s = world.scores;
  const winner = s[0] === s[1] ? -1 : s[0] > s[1] ? 0 : 1;
  return {
    winner, reason: winner === -1 ? 'draw' : 'timeout', ticks: world.tick, scores: s.slice(),
    stats: world.stats.map((x, o) => ({ ...x, score: s[o], relics: world.owner.filter((v) => v === o).length })),
  };
}

// 帧：单位、遗迹归属、比分、照明弹；双方此刻的视野（观战时可以切换）
function snapshot(world) {
  const pack = (v) => { let s = ''; for (let k = 0; k < v.length; k += 4) s += ((v[k] | (v[k + 1] << 1) | (v[k + 2] << 2) | (v[k + 3] << 3)) || 0).toString(16); return s; };
  return {
    t: world.tick,
    u: world.units.map((u) => [u.id, u.owner, u.x, u.y, u.hp, u.dead]),
    r: world.owner.slice(),
    s: world.scores.slice(),
    fl: world.flareLeft.slice(),
    v: [pack(visibility(world, 0)), pack(visibility(world, 1))],
  };
}

function header(world) {
  return { w: W, h: H, cell: CELL, walls: world.wall.flatMap((v, i) => (v ? [i] : [])), relics: world.relics, bases: world.bases, hp: HP };
}

function report(res, i) {
  const s = res.stats[i], o = res.stats[1 - i];
  const parts = [`终局得分 ${s.score}（对手 ${o.score}），结束时手里 ${s.relics} 座遗迹（对手 ${o.relics} 座）`];
  parts.push(`夺取遗迹 ${s.captures} 次；击倒 ${s.kills} 人、阵亡 ${s.deaths} 次；命中 ${s.hits} 次；照明弹 ${s.flares} 发`);
  if (s.invalid) parts.push(`有 ${s.invalid} 条命令无效（撞墙、出界、照明弹还在冷却等），按原地不动处理`);
  parts.push(`对手夺取 ${o.captures} 次、击倒 ${o.kills} 人`);
  return parts.join('；');
}

const docs = `## 遗迹迷雾 规则
- 场地 ${W}×${H} 的网格，关于中心点对称。有断墙格（不能进入），散落着 ${RELICS} 座遗迹（位置公开）。
- 双方各有一座营地和 ${SCOUTS} 名斥候（每人 ${HP} 点血）。每秒 8 回合，共 ${MAX_TICKS} 回合。
- 迷雾：你只能看见自己活着的斥候周围 ${VISION} 格（欧氏距离）和营地周围 ${BASE_VISION} 格之内的敌人。地形、遗迹位置和归属、双方比分是公开的。
- 每回合顺序：
  1. 双方同时给每名斥候下令：N / S / W / E 移动一格（y 向下增大，N 是 y−1）或 X 原地不动；可以同时发照明弹（flare: true）。
     撞墙、出界、不认识的命令按原地不动处理。
  2. 照明弹：发出后本回合起 ${FLARE_TICKS} 回合内看见整张地图；冷却 ${FLARE_COOLDOWN} 回合。
  3. 攻击：朝敌方斥候所在的格子移动 = 打它 1 点血，自己留在原地。几个人同时打同一个人伤害叠加。看不见的敌人也能打中（如果你猜对了它在哪）。
  4. 移动：所有不攻击的移动同时进行。目标格被原地不动的单位占着、两人以上抢同一格、两人互换位置，这些人都不动。
  5. 血量归零即阵亡，${RESPAWN} 回合后在自己营地复活（满血）。站在自己营地格上每 ${HEAL_EVERY} 回合回 1 血。
  6. 遗迹易主：某座遗迹的格子和上下左右四格里只有一方的斥候，它就归这一方（离开后仍然归你，直到对方来占）。
  7. 计分：每座归你的遗迹每回合给你 1 分。
- ${MAX_TICKS} 回合结束时比分高者胜，相同为平局。

## state 结构
{
  tick, maxTicks: ${MAX_TICKS}, width: ${W}, height: ${H},
  walls:   walls[y][x] = 1 表示断墙,
  visible: visible[y][x] = 1 表示你此刻看得见这一格,
  relics:  [ { x, y, owner: 'me' | 'enemy' | null } ],
  score:   { me, enemy },
  me:    { base: { x, y }, units: [ { id, x, y, hp, dead, respawnIn } ], flareReady, flareCooldown },
  enemy: { base: { x, y }, units: [ { id, x, y, hp } ] },   // 只有看得见的敌人
  rules: { hp, respawn, healEvery, vision, baseVision, flareCooldown, flareTicks }
}
斥候 id 整局不变。看不见的敌人不会出现在 enemy.units 里，可以用 memory 记上次在哪看见的。

## 返回的动作
{ moves: { 斥候id: 'N' | 'S' | 'W' | 'E' | 'X', ... }, flare: true | false }
没写到的斥候原地不动。

## 最简单的例子
function act(state, memory) {
  const moves = {};
  for (const u of state.me.units) {
    if (u.dead) continue;
    const foe = state.enemy.units.find((e) => Math.abs(e.x - u.x) + Math.abs(e.y - u.y) === 1);
    if (foe) { moves[u.id] = foe.x > u.x ? 'E' : foe.x < u.x ? 'W' : foe.y > u.y ? 'S' : 'N'; continue; }
    const r = state.relics.filter((r) => r.owner !== 'me').sort((a, b) => (Math.abs(a.x - u.x) + Math.abs(a.y - u.y)) - (Math.abs(b.x - u.x) + Math.abs(b.y - u.y)))[0];
    if (!r) { moves[u.id] = 'X'; continue; }
    moves[u.id] = r.x > u.x ? 'E' : r.x < u.x ? 'W' : r.y > u.y ? 'S' : r.y < u.y ? 'N' : 'X';
  }
  return { moves, flare: state.me.flareReady && state.tick % 60 === 59 };
}`;

export default {
  id: 'relic',
  name: '遗迹迷雾',
  tagline: '迷雾侦察 · 小队协同',
  description: '四名斥候在迷雾笼罩的废墟里争夺八座遗迹，占着就持续得分。只看得见身边的敌人，照明弹能短暂照亮全图。比的是侦察、分兵和集火。',
  tickRate: 8,
  maxTicks: MAX_TICKS,
  create, step, observe, isOver, result, snapshot, header, report, docs,
};
