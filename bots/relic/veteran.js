// 老兵：BFS 绕墙走；按距离把斥候分配到不同的遗迹（不归我的优先），守住遗迹就站在遗迹格上；
// 看得见的敌人在身边就打，残血（1 血）回营地养伤；每 50 回合或手里遗迹被抢时发一次照明弹。
function act(state, memory) {
  const Wd = state.width, Ht = state.height, N = Wd * Ht, Wl = state.walls;
  const DIRS = [['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]];
  const ok = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Ht && !Wl[y][x];
  const bfs = (sx, sy) => {
    const d = new Int16Array(N).fill(-1), q = [sy * Wd + sx];
    d[q[0]] = 0;
    for (let h = 0; h < q.length; h++) {
      const k = q[h], x = k % Wd, y = (k / Wd) | 0;
      for (const [, dx, dy] of DIRS) { const nx = x + dx, ny = y + dy; if (ok(nx, ny) && d[ny * Wd + nx] < 0) { d[ny * Wd + nx] = d[k] + 1; q.push(ny * Wd + nx); } }
    }
    return d;
  };
  const fields = new Map();
  const field = (x, y) => { const k = y * Wd + x; if (!fields.has(k)) fields.set(k, bfs(x, y)); return fields.get(k); };
  const units = state.me.units.filter((u) => !u.dead);
  const moves = {}, taken = new Set(units.map((u) => u.y * Wd + u.x));
  const stepTo = (u, tx, ty) => {
    const f = field(tx, ty), k = u.y * Wd + u.x;
    let best = null;
    for (const [d, dx, dy] of DIRS) {
      const nx = u.x + dx, ny = u.y + dy, nk = ny * Wd + nx;
      if (!ok(nx, ny) || f[nk] < 0 || f[nk] >= f[k] || taken.has(nk)) continue;
      if (!best || f[nk] < best[0]) best = [f[nk], d, nk];
    }
    if (best) { taken.delete(k); taken.add(best[2]); return best[1]; }
    return 'X';
  };
  const foes = state.enemy.units;
  const adjFoe = (u) => foes.filter((e) => Math.abs(e.x - u.x) + Math.abs(e.y - u.y) === 1).sort((a, b) => a.hp - b.hp)[0];
  const dirTo = (u, e) => (e.x > u.x ? 'E' : e.x < u.x ? 'W' : e.y > u.y ? 'S' : 'N');
  // 分配：每个遗迹最多一人，按（距离 + 已归我则 +12）贪心
  const want = [];
  for (const u of units) for (let i = 0; i < state.relics.length; i++) {
    const r = state.relics[i], d = field(r.x, r.y)[u.y * Wd + u.x];
    if (d < 0) continue;
    want.push({ u, i, cost: d + (r.owner === 'me' ? 12 : 0) });
  }
  want.sort((a, b) => a.cost - b.cost);
  const job = new Map(), used = new Set();
  for (const w of want) if (!job.has(w.u.id) && !used.has(w.i)) { job.set(w.u.id, w.i); used.add(w.i); }
  for (const u of units) {
    const e = adjFoe(u);
    if (e && u.hp >= 2) { moves[u.id] = dirTo(u, e); continue; }
    if (u.hp === 1 && foes.length) { moves[u.id] = stepTo(u, state.me.base.x, state.me.base.y); continue; }
    if (u.hp < state.rules.hp && u.x === state.me.base.x && u.y === state.me.base.y && !foes.length) { moves[u.id] = 'X'; continue; }
    const i = job.get(u.id);
    if (i == null) { moves[u.id] = 'X'; continue; }
    const r = state.relics[i];
    moves[u.id] = r.x === u.x && r.y === u.y ? 'X' : stepTo(u, r.x, r.y);
  }
  const mine = state.relics.filter((r) => r.owner === 'me').length;
  const lost = memory.mine != null && mine < memory.mine;
  memory.mine = mine;
  const flare = state.me.flareReady && (lost || state.tick % 50 === 0);
  return { moves, flare };
}
