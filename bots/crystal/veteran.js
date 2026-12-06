// 老兵：用 BFS 算到每个卸货点的真实距离；每艘艇挑"收益 / (去程 + 回程)"最高、别人没认领的矿格；
// 装满或时间快到就沿距离图回港。走之前先预约下一格，避免自己人相撞，带货时不贴着敌艇走。
function act(state, memory) {
  const Wd = state.width, Ht = state.height, N = Wd * Ht, C = state.crystal, Wl = state.walls;
  const me = state.me, R = state.maxTicks - state.tick;
  const DIRS = [['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]];
  const ok = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Ht && !Wl[y][x];
  function bfs(srcs) {
    const d = new Int16Array(N).fill(-1), q = new Int32Array(N);
    let h = 0, t = 0;
    for (const [x, y] of srcs) { const k = y * Wd + x; if (d[k] < 0) { d[k] = 0; q[t++] = k; } }
    while (h < t) {
      const k = q[h++], x = k % Wd, y = (k / Wd) | 0;
      for (const [, dx, dy] of DIRS) { const nx = x + dx, ny = y + dy; if (!ok(nx, ny)) continue; const nk = ny * Wd + nx; if (d[nk] < 0) { d[nk] = d[k] + 1; q[t++] = nk; } }
    }
    return d;
  }
  const depots = [[me.base.x, me.base.y], ...me.outposts.map((o) => [o.x, o.y])];
  const home = bfs(depots);
  const enemyNear = new Set();
  for (const e of state.enemy.ships) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) enemyNear.add((e.y + dy) * Wd + (e.x + dx));
  const claimed = new Set(), plan = new Map();
  const ships = [...me.ships].sort((a, b) => b.cargo - a.cargo);
  for (const s of ships) {
    const k = s.y * Wd + s.x;
    const hd = home[k] < 0 ? 99 : home[k];
    if (s.cargo >= 90 || (s.cargo > 0 && hd + 2 >= R)) { plan.set(s.id, { goal: 'home' }); continue; }
    if (C[s.y][s.x] >= 24 && !claimed.has(k)) { claimed.add(k); plan.set(s.id, { goal: 'stay' }); continue; }
    const d = bfs([[s.x, s.y]]);
    let best = -1, bv = 0;
    for (let i = 0; i < N; i++) {
      const c = C[(i / Wd) | 0][i % Wd];
      if (c < 20 || d[i] < 0 || claimed.has(i) || home[i] < 0) continue;
      if (d[i] + home[i] + 2 > R) continue;
      const v = Math.min(c * 0.75, 100 - s.cargo) / (d[i] + home[i] * 0.5 + 3);
      if (v > bv) { bv = v; best = i; }
    }
    if (best < 0) { plan.set(s.id, { goal: s.cargo ? 'home' : 'stay' }); continue; }
    claimed.add(best);
    plan.set(s.id, { goal: 'go', target: best, dist: bfs([[best % Wd, (best / Wd) | 0]]) });
  }
  // 预约：先定原地不动的；其余每艘按"离目标更近"的方向排好候选，反复几轮：
  // 目标格空着就走；被自己人占着、而那艘正好想换到我这格就互换（规则里互换不算相撞）；都不行就原地等。
  const reserved = new Set(), moves = {};
  for (const s of ships) if (plan.get(s.id).goal === 'stay') { reserved.add(s.y * Wd + s.x); moves[s.id] = 'X'; }
  const isDepot = (k) => depots.some(([x, y]) => y * Wd + x === k);
  const pending = ships.filter((s) => plan.get(s.id).goal !== 'stay').sort((a, b) => isDepot(b.y * Wd + b.x) - isDepot(a.y * Wd + a.x));
  const at = new Map(pending.map((s) => [s.y * Wd + s.x, s]));
  const prefs = new Map();
  for (const s of pending) {
    const p = plan.get(s.id), k = s.y * Wd + s.x;
    const field = p.goal === 'home' ? home : p.dist;
    const cands = [];
    for (const [dir, dx, dy] of DIRS) {
      const nx = s.x + dx, ny = s.y + dy;
      if (!ok(nx, ny)) continue;
      const nk = ny * Wd + nx;
      if (field[nk] < 0 || field[nk] > field[k]) continue;
      if (s.cargo >= 40 && enemyNear.has(nk) && !isDepot(nk)) continue;
      cands.push([field[nk] - field[k], dir, nk]);
    }
    cands.sort((a, b) => a[0] - b[0]);
    prefs.set(s, cands);
  }
  const done = new Set();
  const settle = (s, dir, nk) => { moves[s.id] = dir; reserved.add(nk); done.add(s); if (at.get(s.y * Wd + s.x) === s) at.delete(s.y * Wd + s.x); };
  for (let round = 0, progress = true; progress && round < 12; round++) {
    progress = false;
    for (const s of pending) {
      if (done.has(s)) continue;
      const k = s.y * Wd + s.x;
      for (const [, dir, nk] of prefs.get(s)) {
        if (reserved.has(nk)) continue;
        const t = at.get(nk);
        if (t && t !== s) {
          const tp = prefs.get(t)?.[0];
          if (!done.has(t) && tp && tp[2] === k && !reserved.has(k)) { settle(s, dir, nk); settle(t, tp[1], k); progress = true; }
          break; // 前面有自己人挡着，这轮先等它
        }
        settle(s, dir, nk); progress = true; break;
      }
    }
  }
  for (const s of pending) if (!done.has(s)) { moves[s.id] = 'X'; reserved.add(s.y * Wd + s.x); }
  // 造艇放在最后：母港这一格这回合没有自己人落脚才造（新艇出在母港，和落脚的会相撞）
  const build = me.bank >= state.rules.shipCost && me.ships.length < 10 && R > 90 && !reserved.has(me.base.y * Wd + me.base.x);
  return { moves, build };
}
