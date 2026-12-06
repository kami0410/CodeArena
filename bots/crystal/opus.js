// Opus 5.5 · 灵晶采集
// 思路：
// 1. 距离全用 BFS（绕礁石的真实步数）：到己方卸货点（母港 + 前哨）一张图，每艘艇各一张图。
// 2. 选矿按"每回合收益"打分：模拟在目标格连续采到装满要几回合（每次取 ceil(c/4)），
//    收益 / (去程 + 采集回合 + 回程)。脚下这一格这回合能采的量不低于最好目标的每回合收益就原地采。
//    涨潮前能赶到的灵脉格按涨潮后的量算。每格只派一艘艇，避免扎堆。
// 3. 回港：装到 90 以上，或剩余回合不够回港（按排队人数留余量）。终局前所有带货的艇按距离排队回港，
//    母港一回合只进一艘，靠预约表错开，不在港口互撞。
// 4. 造艇：按"剩余可采灵晶 / 双方艇数"和剩余回合估算一艘新艇还能不能回本，最多 12 艘（再多港口就堵了，实测更差）；前哨：离卸货点远（≥9 步）、
//    周围 4 步内灵晶多（≥1400）、库存够、剩余回合多时，把站在矿区中心的那艘改成前哨。
// 5. 碰撞：先定原地不动的，再让其余的按偏好走，空格就走、和自己人互换也行、被挡就等，保证自己人不相撞；
//    带货时不进敌艇下一回合够得着的格子。自己空船、敌方满载且它回港的路只有一条时，顶上去同归于尽，
//    货物洒在原地归我们捡（只在我方艇数不少于对方时做）。
function act(state, memory) {
  const T0 = Date.now();
  const Wd = state.width, Ht = state.height, N = Wd * Ht, C = state.crystal, Wl = state.walls;
  const me = state.me, en = state.enemy, RU = state.rules;
  const R = state.maxTicks - state.tick;
  const DIRS = [['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]];
  const ok = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Ht && !Wl[y][x];
  const cellOf = (k) => C[(k / Wd) | 0][k % Wd];
  const bfs = (srcs) => {
    const d = new Int16Array(N).fill(-1), q = new Int32Array(N);
    let h = 0, t = 0;
    for (const k of srcs) if (d[k] < 0) { d[k] = 0; q[t++] = k; }
    while (h < t) {
      const k = q[h++], x = k % Wd, y = (k / Wd) | 0;
      for (const [, dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!ok(nx, ny)) continue;
        const nk = ny * Wd + nx;
        if (d[nk] < 0) { d[nk] = d[k] + 1; q[t++] = nk; }
      }
    }
    return d;
  };
  const K = (o) => o.y * Wd + o.x;
  const baseK = K(me.base);
  const depotKs = [baseK, ...me.outposts.map(K)];
  const isDepot = (k) => depotKs.includes(k);
  const home = bfs(depotKs);
  const enDepots = [K(en.base), ...en.outposts.map(K)];
  const enHome = bfs(enDepots);

  // 敌艇下一回合够得着的格子
  const enReach = new Set();
  for (const e of en.ships) {
    enReach.add(K(e));
    for (const [, dx, dy] of DIRS) if (ok(e.x + dx, e.y + dy)) enReach.add((e.y + dy) * Wd + e.x + dx);
  }

  // 涨潮：赶得上下一次涨潮的灵脉及四邻，按涨后的量算
  const tideBonus = new Map();
  if (state.nextTide != null) {
    for (const v of state.veins) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = v.x + dx, y = v.y + dy;
      if (ok(x, y)) tideBonus.set(y * Wd + x, (tideBonus.get(y * Wd + x) || 0) + RU.tideGain);
    }
  }
  const tideIn = state.nextTide != null ? state.nextTide - state.tick : 1e9;

  // 在一格连续采到装满（或采 8 回合）的收益与回合数
  const fillCache = memory.fill || (memory.fill = new Map());
  const fill = (c, room) => {
    const key = c * 128 + room;
    const hit = fillCache.get(key);
    if (hit) return hit;
    const c0 = c, r0 = room;
    let g = 0, m = 0;
    while (room > 0 && c > 0 && m < 8) {
      const t = Math.min(room, c, Math.max(1, Math.ceil(c / 4)));
      g += t; c -= t; room -= t; m++;
    }
    const out = [g, Math.max(1, m)];
    if (fillCache.size < 40000) fillCache.set(c0 * 128 + r0, out);
    return out;
  };

  const ships = [...me.ships].sort((a, b) => b.cargo - a.cargo);
  const claimed = new Set();
  const plan = new Map();
  const returning = ships.filter((s) => s.cargo > 0).length;
  const margin = 2 + Math.floor(returning / 3);
  let outpostUsed = false;
  let remain = 0;
  for (let y = 0; y < Ht; y++) for (let x = 0; x < Wd; x++) if (C[y][x] >= 12) remain += C[y][x];

  for (const s of ships) {
    const k = K(s), hd = home[k] < 0 ? 99 : home[k];
    const room = RU.cargo - s.cargo;
    // 终局：回港时间到了
    if (s.cargo > 0 && hd + margin >= R) { plan.set(s.id, { goal: 'home' }); continue; }
    if (s.cargo >= 90) { plan.set(s.id, { goal: 'home' }); continue; }
    // 前哨
    if (!outpostUsed && R > 70 && hd >= 9 && me.outposts.length < RU.maxOutposts && me.bank >= RU.outpostCost + (me.ships.length < 6 ? RU.shipCost : 0) && !isDepot(k)) {
      let around = 0;
      const sx = s.x, sy = s.y;
      for (let y = Math.max(0, sy - 4); y <= Math.min(Ht - 1, sy + 4); y++) for (let x = Math.max(0, sx - 4); x <= Math.min(Wd - 1, sx + 4); x++) if (Math.abs(x - sx) + Math.abs(y - sy) <= 4) around += C[y][x];
      if (around >= 1400) { outpostUsed = true; plan.set(s.id, { goal: 'outpost' }); continue; }
    }
    // 撞敌方满载艇
    if (s.cargo <= 5 && me.ships.length >= en.ships.length && R > 15) {
      let ram = null;
      for (const e of en.ships) {
        if (e.cargo < 70 || Math.abs(e.x - s.x) + Math.abs(e.y - s.y) > 2) continue;
        const ek = K(e);
        if (enDepots.includes(ek)) continue;
        const nexts = [];
        for (const [, dx, dy] of DIRS) { const nx = e.x + dx, ny = e.y + dy; if (ok(nx, ny) && enHome[ny * Wd + nx] >= 0 && enHome[ny * Wd + nx] < enHome[ek]) nexts.push(ny * Wd + nx); }
        if (nexts.length !== 1) continue;
        const p = nexts[0];
        if (Math.abs((p % Wd) - s.x) + Math.abs(((p / Wd) | 0) - s.y) === 1 && !isDepot(p)) { ram = p; break; }
      }
      if (ram != null) { plan.set(s.id, { goal: 'ram', target: ram }); continue; }
    }
    // 时间预算：快到 18 毫秒时，剩下的艇简化处理（有货回港、没货原地采）
    if (Date.now() - T0 > 18) { plan.set(s.id, { goal: s.cargo >= 50 ? 'home' : 'stay' }); if (s.cargo < 50) claimed.add(k); continue; }
    const d = bfs([k]);
    let best = -1, bv = 0;
    for (let i = 0; i < N; i++) {
      if (d[i] < 0 || home[i] < 0 || claimed.has(i)) continue;
      let c = cellOf(i);
      if (tideBonus.has(i) && d[i] >= tideIn) c = Math.min(255, c + tideBonus.get(i));
      if (c < 8) continue;
      if (d[i] + home[i] + 2 > R) continue;
      const [g, m] = fill(c, room);
      const v = g / (d[i] + m + home[i] * (s.cargo + g >= 90 ? 1 : 0.4) + 1);
      if (v > bv) { bv = v; best = i; }
    }
    const here = cellOf(k);
    const hereTake = Math.min(room, here, Math.max(1, Math.ceil(here / 4)));
    if (here > 0 && !claimed.has(k) && hereTake >= Math.max(3, bv * 1.15)) { claimed.add(k); plan.set(s.id, { goal: 'stay' }); continue; }
    if (best < 0 || (s.cargo >= 60 && bv < 4)) { plan.set(s.id, { goal: s.cargo ? 'home' : 'stay' }); continue; }
    claimed.add(best);
    plan.set(s.id, { goal: 'go', field: bfs([best]) });
  }

  // —— 走位：预约表，自己人绝不相撞 ——
  const reserved = new Set(), moves = {};
  for (const s of ships) {
    const g = plan.get(s.id).goal;
    if (g === 'stay') { reserved.add(K(s)); moves[s.id] = 'X'; }
    if (g === 'outpost') moves[s.id] = 'O';
  }
  const pending = ships.filter((s) => !['stay', 'outpost'].includes(plan.get(s.id).goal))
    .sort((a, b) => isDepot(K(b)) - isDepot(K(a)) || b.cargo - a.cargo);
  const at = new Map(pending.map((s) => [K(s), s]));
  const prefs = new Map();
  for (const s of pending) {
    const p = plan.get(s.id), k = K(s);
    const cands = [];
    if (p.goal === 'ram') {
      const dir = DIRS.find(([, dx, dy]) => (s.y + dy) * Wd + s.x + dx === p.target);
      if (dir) cands.push([-1, dir[0], p.target]);
    } else {
      const field = p.goal === 'home' ? home : p.field;
      for (const [dir, dx, dy] of DIRS) {
        const nx = s.x + dx, ny = s.y + dy;
        if (!ok(nx, ny)) continue;
        const nk = ny * Wd + nx;
        if (field[nk] < 0 || field[nk] > field[k]) continue;
        if (s.cargo >= 30 && enReach.has(nk) && !isDepot(nk)) continue;
        // 同样近时，优先走灵晶少的格子（富格留着采），回港时优先走空格
        cands.push([field[nk] - field[k] + cellOf(nk) / 1000, dir, nk]);
      }
      cands.sort((a, b) => a[0] - b[0]);
    }
    prefs.set(s, cands);
  }
  const done = new Set();
  const settle = (s, dir, nk) => { moves[s.id] = dir; reserved.add(nk); done.add(s); if (at.get(K(s)) === s) at.delete(K(s)); };
  for (let round = 0, progress = true; progress && round < 16; round++) {
    progress = false;
    for (const s of pending) {
      if (done.has(s)) continue;
      const k = K(s);
      for (const [, dir, nk] of prefs.get(s)) {
        if (reserved.has(nk)) continue;
        const t = at.get(nk);
        if (t && t !== s) {
          const tp = prefs.get(t)?.[0];
          if (!done.has(t) && tp && tp[2] === k && !reserved.has(k)) { settle(s, dir, nk); settle(t, tp[1], k); progress = true; }
          break;
        }
        settle(s, dir, nk); progress = true; break;
      }
    }
  }
  for (const s of pending) if (!done.has(s)) { moves[s.id] = 'X'; reserved.add(K(s)); }

  // —— 造艇：新艇还能回本才造 ——
  const ships2 = me.ships.length + en.ships.length;
  const perShip = remain / Math.max(1, ships2 + 1);
  const worth = R > 60 && perShip > 260 && R * 9 > RU.shipCost * 1.6;
  const build = worth && me.ships.length < Math.min(RU.maxShips, 12) && me.bank >= RU.shipCost + (outpostUsed ? RU.outpostCost : 0) && !reserved.has(baseK);
  return { moves, build };
}
