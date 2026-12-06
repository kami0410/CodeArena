// 星域争霸：星球产兵、派舰队占领，规则参照 Google AI Challenge 的 Planet Wars。
// 每 tick 是一个回合：下令出发 → 舰队前进 → 己方星球产兵 → 到港交战。
import { makeRng } from './util.js';

const W = 1000, H = 640;
const SPEED = 40;          // 舰队每回合飞行的像素数（航程 = ceil(距离 / 40) 回合）
const MAX_TICKS = 400;
const MAX_ORDERS = 30;

function genPlanets(rng) {
  const planets = [];
  const ok = (x, y, r) => planets.every((p) => Math.hypot(p.x - x, p.y - y) > p.r + r + 34) && Math.hypot(W / 2 - x, H / 2 - y) > r + 30;
  // 中心可能有一颗大星（自对称）
  if (rng.chance(0.6)) planets.push({ x: W / 2, y: H / 2, g: rng.int(3, 5), ships: rng.int(30, 70) });
  planets[0] && (planets[0].r = 14 + planets[0].g * 4);
  // 双方母星：左半边随机，右半边中心对称
  const hx = rng.int(70, 170), hy = rng.int(90, H - 90);
  planets.push({ x: hx, y: hy, g: 5, ships: 100, r: 34, home: 0 }, { x: W - hx, y: H - hy, g: 5, ships: 100, r: 34, home: 1 });
  const pairs = rng.int(8, 11);
  let tries = 0;
  while (planets.length < pairs * 2 + 3 && tries < 2000) {
    tries++;
    const g = rng.int(1, 5), r = 12 + g * 4;
    const x = rng.int(40, W / 2 + 120), y = rng.int(40, H - 40);
    if (!ok(x, y, r) || !ok(W - x, H - y, r) || Math.hypot(W - 2 * x, H - 2 * y) < r * 2 + 34) continue;
    const ships = rng.int(3, 8 + g * 10);
    planets.push({ x, y, g, ships, r }, { x: W - x, y: H - y, g, ships, r });
  }
  return planets.map((p, id) => ({ id, x: Math.round(p.x), y: Math.round(p.y), growth: p.g, radius: p.r, owner: p.home ?? -1, ships: p.ships }));
}

function create(seed) {
  const rng = makeRng(seed);
  const planets = genPlanets(rng);
  const n = planets.length;
  const turns = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => (a === b ? 0 : Math.ceil(Math.hypot(planets[a].x - planets[b].x, planets[a].y - planets[b].y) / SPEED))));
  const stat = () => ({ sent: 0, fleets: 0, captures: 0, lost: 0, peakPlanets: 1, invalid: 0 });
  const homes = [0, 1].map((k) => planets.find((p) => p.owner === k).id);
  return { tick: 0, planets, turns, homes, fleets: [], nextFleet: 1, events: [], stats: [stat(), stat()], eliminated: [null, null] };
}

function parseOrders(a) {
  if (Array.isArray(a)) return a;
  if (a && typeof a === 'object' && Array.isArray(a.orders)) return a.orders;
  return [];
}

function step(world, actions) {
  world.tick++;
  const { planets, turns, events } = world;
  // 1. 出发
  for (let i = 0; i < 2; i++) {
    const orders = parseOrders(actions[i]).slice(0, MAX_ORDERS);
    for (const o of orders) {
      const from = planets[o?.from], to = planets[o?.to];
      const ships = Math.floor(Number(o?.ships));
      if (!from || !to || from === to || from.owner !== i || !(ships >= 1) || ships > from.ships) { world.stats[i].invalid++; continue; }
      from.ships -= ships;
      world.fleets.push({ id: world.nextFleet++, owner: i, ships, from: from.id, to: to.id, total: turns[from.id][to.id], left: turns[from.id][to.id] });
      world.stats[i].sent += ships;
      world.stats[i].fleets++;
      if (ships >= 60) events.push({ type: 'launch', who: i, from: from.id, to: to.id, ships });
    }
  }
  // 2. 前进
  for (const f of world.fleets) f.left--;
  // 3. 产兵
  for (const p of planets) if (p.owner >= 0) p.ships += p.growth;
  // 4. 到港交战（同一回合到达同一星球的部队一起结算）
  const arriving = new Map();
  world.fleets = world.fleets.filter((f) => {
    if (f.left > 0) return true;
    if (!arriving.has(f.to)) arriving.set(f.to, []);
    arriving.get(f.to).push(f);
    return false;
  });
  for (const [pid, fl] of arriving) {
    const p = planets[pid];
    const force = new Map([[p.owner, p.ships]]);
    for (const f of fl) force.set(f.owner, (force.get(f.owner) || 0) + f.ships);
    const sorted = [...force.entries()].sort((a, b) => b[1] - a[1]);
    const before = p.owner;
    const total = sorted.reduce((s, x) => s + x[1], 0);
    if (sorted.length === 1) { p.owner = sorted[0][0]; p.ships = sorted[0][1]; }
    else {
      const [first, second] = sorted;
      if (first[1] > second[1]) { p.owner = first[0]; p.ships = first[1] - second[1]; }
      else p.ships = 0; // 平手：归属不变，守军清零
      for (const [o, n] of sorted) if (o >= 0) world.stats[o].lost += n - (o === p.owner ? p.ships : 0);
      events.push({ type: 'battle', planet: pid, size: total - p.ships });
    }
    if (p.owner !== before) {
      if (p.owner >= 0) world.stats[p.owner].captures++;
      events.push({ type: 'capture', planet: pid, who: p.owner, prev: before });
    }
  }
  for (let i = 0; i < 2; i++) {
    const n = planets.filter((p) => p.owner === i).length;
    world.stats[i].peakPlanets = Math.max(world.stats[i].peakPlanets, n);
    if (world.eliminated[i] === null && !n && !world.fleets.some((f) => f.owner === i)) {
      world.eliminated[i] = world.tick;
      events.push({ type: 'eliminated', who: i });
    }
  }
}

function totals(world, i) {
  let ships = 0, planets = 0, growth = 0;
  for (const p of world.planets) if (p.owner === i) { ships += p.ships; planets++; growth += p.growth; }
  for (const f of world.fleets) if (f.owner === i) ships += f.ships;
  return { ships, planets, growth };
}

function observe(world, i) {
  const rel = (o) => (o === i ? 1 : o === -1 ? 0 : 2);
  return {
    tick: world.tick, maxTicks: MAX_TICKS,
    planets: world.planets.map((p) => ({ id: p.id, x: p.x, y: p.y, growth: p.growth, owner: rel(p.owner), ships: p.ships })),
    fleets: world.fleets.map((f) => ({ owner: rel(f.owner), ships: f.ships, from: f.from, to: f.to, turnsLeft: f.left, totalTurns: f.total })),
    turns: world.turns,
    me: totals(world, i), enemy: totals(world, 1 - i),
  };
}

function isOver(world) {
  return world.tick >= MAX_TICKS || world.eliminated.some((x) => x !== null);
}

function result(world) {
  const t = [totals(world, 0), totals(world, 1)];
  let winner = -1, reason = 'draw';
  const [e0, e1] = world.eliminated;
  if (e0 !== null && e1 === null) { winner = 1; reason = 'ko'; }
  else if (e1 !== null && e0 === null) { winner = 0; reason = 'ko'; }
  else if (e0 === null && e1 === null) {
    reason = 'timeout';
    if (t[0].ships !== t[1].ships) winner = t[0].ships > t[1].ships ? 0 : 1;
  }
  return { winner, reason, ticks: world.tick, scores: [t[0].ships, t[1].ships], stats: world.stats.map((s, k) => ({ ...s, ...t[k] })) };
}

function snapshot(world) {
  return {
    t: world.tick,
    p: world.planets.map((p) => [p.owner, p.ships]),
    f: world.fleets.map((f) => [f.id, f.owner, f.ships, f.from, f.to, f.total, f.left]),
  };
}

function header(world) {
  return { w: W, h: H, homes: world.homes, planets: world.planets.map((p) => [p.x, p.y, p.growth, p.radius]) };
}

function report(res, i) {
  const s = res.stats[i], o = res.stats[1 - i];
  const parts = [`结束时 ${s.planets} 颗星球、总兵力 ${s.ships}（对手 ${o.planets} 颗、${o.ships}）`];
  parts.push(`派出舰队 ${s.fleets} 支共 ${s.sent} 艘，占领 ${s.captures} 次，战损 ${s.lost} 艘；最多同时拥有 ${s.peakPlanets} 颗星球`);
  if (s.invalid) parts.push(`有 ${s.invalid} 条命令无效被忽略（出发星不是你的、兵不够、目标非法等）`);
  parts.push(`对手占领 ${o.captures} 次，战损 ${o.lost} 艘`);
  return parts.join('；');
}

const docs = `## 星域争霸 规则（参照 Planet Wars）
- 场地 1000×640，散布 20 颗左右星球，关于场地中心对称。每颗星球有产量 growth（1~5）和驻军 ships。
- 双方各有一颗母星（产量 5，驻军 100），其余是中立星球（有中立守军，不产兵）。
- 每 tick 是一个回合，每秒 8 回合，最多 400 回合。回合顺序：
  1. 双方同时下令：从自己的星球派出舰队飞往任意其他星球（兵力立刻从出发星扣除）。
  2. 所有舰队前进一回合。航程 = ceil(两星距离 / 40) 回合，state.turns[a][b] 直接给出。飞行中不能改道。
  3. 所有非中立星球驻军 += growth。
  4. 到港交战：同一回合到达同一星球的所有部队（含星球守军）按阵营合并，兵力最多的一方获胜，剩余兵力 = 第一名 − 第二名，
     星球归获胜方；如果第一名和第二名一样多，星球归属不变、守军变 0。
- 一方失去所有星球且没有舰队在飞，即被消灭，判负。400 回合结束时比总兵力（星球驻军 + 飞行中舰队），多者胜，相同为平局。
- 每回合最多 30 条命令；兵力必须是 1 到出发星当前驻军之间的整数，非法命令会被忽略。

## state 结构
{
  tick, maxTicks: 400,
  planets: [ { id, x, y, growth, owner, ships } ],   // owner：1 = 你，2 = 对手，0 = 中立
  fleets:  [ { owner, ships, from, to, turnsLeft, totalTurns } ],   // owner 同上；turnsLeft 回合后到达
  turns:   turns[a][b] = 从星球 a 飞到星球 b 需要的回合数,
  me:    { ships, planets, growth },   // 你的总兵力、星球数、总产量
  enemy: { ships, planets, growth }
}

## 返回的动作
返回命令数组：[ { from: 星球id, to: 星球id, ships: 整数 }, ... ]，不派兵就返回 []。

## 最简单的例子
function act(state, memory) {
  const mine = state.planets.filter((p) => p.owner === 1);
  const others = state.planets.filter((p) => p.owner !== 1);
  if (!mine.length || !others.length || state.tick % 5) return [];
  const src = mine.reduce((a, b) => (b.ships > a.ships ? b : a));
  const target = others.reduce((a, b) => (b.ships + state.turns[src.id][b.id] < a.ships + state.turns[src.id][a.id] ? b : a));
  if (src.ships > target.ships + 5) return [{ from: src.id, to: target.id, ships: target.ships + 5 }];
  return [];
}`;

export default {
  id: 'planets',
  name: '星域争霸',
  tagline: '经济扩张 · 兵力调度',
  description: '星球自动产兵，派舰队抢占中立星、偷袭对手。先算清楚兵力和航程，再决定扩张还是进攻。',
  tickRate: 8,
  maxTicks: MAX_TICKS,
  create, step, observe, isOver, result, snapshot, header, report, docs,
};
