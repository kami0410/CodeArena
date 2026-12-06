// Opus 5.5 · 遗迹迷雾
// 思路：
// 1. 遗迹一旦占下，人走了也还是我的，直到对方单独站进去——所以不站岗，占完就去下一座，只在敌人逼近时回防。
// 2. 记忆：看见过的敌人记下位置和时间，16 回合内当作"大概还在那"，用来估计每座遗迹附近的敌情。
// 3. 分配：每名斥候算到每座遗迹的真实步数（BFS 绕墙），代价 = 步数 + 敌情 × 3 − 6（对方的遗迹优先抢）（已经归我的、附近又没敌人的不去）；
//    有敌情的遗迹允许派两人（以多打少），其余每座一人，贪心配对。
// 4. 交战：身边的敌人按血量从低到高集火；自己 1 血、身边的敌人血更多又没有队友帮忙时后撤；
//    移动时不走进"敌人比我方多"的格子（按 2 格内的人数估）。
// 5. 回营养伤：1 血且附近有敌人才回去；最后 25 回合不回营，全员抢点。
// 6. 照明弹：有遗迹刚被抢、或者 12 回合没看见任何敌人且冷却好了时发。
function act(state, memory) {
  const Wd = state.width, Ht = state.height, N = Wd * Ht, Wl = state.walls;
  const DIRS = [['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]];
  const ok = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Ht && !Wl[y][x];
  const left = state.maxTicks - state.tick;
  const bfs = (sx, sy) => {
    const d = new Int16Array(N).fill(-1), q = new Int32Array(N);
    let h = 0, t = 0;
    d[sy * Wd + sx] = 0; q[t++] = sy * Wd + sx;
    while (h < t) {
      const k = q[h++], x = k % Wd, y = (k / Wd) | 0;
      for (const [, dx, dy] of DIRS) { const nx = x + dx, ny = y + dy; if (ok(nx, ny) && d[ny * Wd + nx] < 0) { d[ny * Wd + nx] = d[k] + 1; q[t++] = ny * Wd + nx; } }
    }
    return d;
  };
  const fields = new Map();
  const field = (x, y) => { const k = y * Wd + x; let f = fields.get(k); if (!f) { f = bfs(x, y); fields.set(k, f); } return f; };
  const man = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  // —— 记忆敌人 ——
  memory.seen ||= {};
  for (const e of state.enemy.units) memory.seen[e.id] = { x: e.x, y: e.y, hp: e.hp, t: state.tick };
  for (const [id, s] of Object.entries(memory.seen)) {
    if (state.tick - s.t > 16) delete memory.seen[id];
    else if (state.visible[s.y][s.x] && !state.enemy.units.some((e) => String(e.id) === id)) delete memory.seen[id]; // 看得见那格却没人：走了
  }
  const threats = Object.values(memory.seen);
  if (state.enemy.units.length) memory.lastSeen = state.tick;

  const units = state.me.units.filter((u) => !u.dead);
  const foes = state.enemy.units;
  const enemyNear = (p, r) => threats.filter((e) => man(e, p) <= r).length;
  const allyNear = (p, r) => units.filter((u) => man(u, p) <= r).length;

  // —— 分配目标 ——
  const relics = state.relics.map((r, i) => ({ ...r, i, heat: enemyNear(r, 3), guard: enemyNear(r, 1) }));
  const want = [];
  for (const u of units) {
    const f = field(u.x, u.y);
    for (const r of relics) {
      const d = f[r.y * Wd + r.x];
      if (d < 0) continue;
      if (r.owner === 'me' && !r.heat) continue;
      let cost = d + r.heat * 3 + (r.owner === 'enemy' ? -6 : 0);
      if (left < d) continue; // 赶不到了
      want.push({ u, r, cost });
    }
  }
  want.sort((a, b) => a.cost - b.cost);
  const job = new Map(), load = new Map();
  for (const w of want) {
    if (job.has(w.u.id)) continue;
    const cap = w.r.guard ? 2 : w.r.heat ? 2 : 1;
    if ((load.get(w.r.i) || 0) >= cap) continue;
    job.set(w.u.id, w.r);
    load.set(w.r.i, (load.get(w.r.i) || 0) + 1);
  }

  // —— 下令 ——
  const moves = {};
  const occupied = new Set(units.map((u) => u.y * Wd + u.x));
  const foeAt = new Map(foes.map((e) => [e.y * Wd + e.x, e]));
  const dirTo = (u, e) => (e.x > u.x ? 'E' : e.x < u.x ? 'W' : e.y > u.y ? 'S' : 'N');
  const unsafe = (x, y, me) => enemyNear({ x, y }, 2) > allyNear({ x, y }, 2) - (me ? 0 : 1) + 0 && enemyNear({ x, y }, 1) > 0;
  const step = (u, tx, ty, careful) => {
    const f = field(tx, ty), k = u.y * Wd + u.x;
    let best = null;
    for (const [d, dx, dy] of DIRS) {
      const nx = u.x + dx, ny = u.y + dy, nk = ny * Wd + nx;
      if (!ok(nx, ny) || f[nk] < 0 || occupied.has(nk) || foeAt.has(nk)) continue;
      let c = f[nk] - f[k];
      if (c > 0) continue;
      if (careful && unsafe(nx, ny, true)) c += 3;
      if (!best || c < best[0] || (c === best[0] && f[nk] < best[2])) best = [c, d, f[nk], nk];
    }
    if (!best) return 'X';
    occupied.delete(k); occupied.add(best[3]);
    return best[1];
  };
  // 集火：先排出每个看得见的相邻敌人能被几个人打到
  const hitters = new Map();
  for (const u of units) for (const e of foes) if (man(u, e) === 1) (hitters.get(e) || hitters.set(e, []).get(e)).push(u);
  const order = units.slice().sort((a, b) => a.hp - b.hp);
  for (const u of order) {
    const adj = foes.filter((e) => man(u, e) === 1);
    if (adj.length) {
      const target = adj.slice().sort((a, b) => a.hp - b.hp || (hitters.get(b).length - hitters.get(a).length))[0];
      const helpers = hitters.get(target).length;
      if (u.hp === 1 && target.hp > helpers && left > 25) {
        moves[u.id] = step(u, state.me.base.x, state.me.base.y, false);
        continue;
      }
      moves[u.id] = dirTo(u, target);
      continue;
    }
    const home = field(state.me.base.x, state.me.base.y)[u.y * Wd + u.x];
    if (u.hp === 1 && left > 25 + home) { moves[u.id] = step(u, state.me.base.x, state.me.base.y, true); continue; }
    if (u.hp < state.rules.hp && home === 0 && left > 30) { moves[u.id] = 'X'; continue; }
    const r = job.get(u.id);
    if (r) {
      if (r.x === u.x && r.y === u.y) { moves[u.id] = 'X'; continue; }
      // 敌人守着的遗迹：等队友到 2 格内再一起压上去
      if (r.guard && man(u, r) <= 3) {
        const mate = units.find((v) => v !== u && job.get(v.id) === r);
        if (mate && man(mate, r) > man(u, r) + 1) { moves[u.id] = 'X'; continue; }
      }
      moves[u.id] = step(u, r.x, r.y, true);
      continue;
    }
    // 没活干：去追离我方遗迹最近的已知敌人（以多打少），否则去离敌营最近的我方遗迹附近待命
    const prey = threats.filter((e) => relics.some((rr) => rr.owner === 'me' && man(rr, e) <= 3)).sort((a, b) => man(a, u) - man(b, u))[0];
    if (prey && allyNear(prey, 3) >= enemyNear(prey, 2)) { moves[u.id] = step(u, prey.x, prey.y, false); continue; }
    const eb = state.enemy.base;
    const post = relics.filter((rr) => rr.owner === 'me').sort((a, b) => man(a, eb) - man(b, eb))[0];
    const posted = new Set([...job.values()].map((x) => x.i));
    const post2 = relics.filter((rr) => rr.owner === 'me' && !posted.has(rr.i) && !units.some((v) => v !== u && v.x === rr.x && v.y === rr.y)).sort((a, b) => man(a, eb) - man(b, eb))[0] || post;
    if (post2) posted.add(post2.i);
    moves[u.id] = post2 && man(post2, u) > 0 ? step(u, post2.x, post2.y, true) : 'X';
  }

  // —— 照明弹 ——
  const mine = state.relics.filter((r) => r.owner === 'me').length;
  const lost = memory.mine != null && mine < memory.mine;
  memory.mine = mine;
  const blind = state.tick - (memory.lastSeen ?? 0) >= 12;
  const flare = state.me.flareReady && state.tick > 10 && (lost || blind);
  return { moves, flare };
}
