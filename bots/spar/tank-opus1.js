// Opus 5.5 · 坦克对决
// 1. 闪避：精确模拟未来 14 tick 内所有子弹（含反弹）的轨迹，对 18 种"保持动作"方案逐一推演走位，
//    选不中弹且战术分最高的一种。
// 2. 车身尽量与对手连线垂直，任何时候都能横向躲避；炮塔独立瞄准。
// 3. 瞄准：先求直射拦截点；被墙挡住时枚举所有墙面与边界做镜像，找"弹一次就命中"的弹道。
// 4. 开火前模拟自己的子弹，确认反弹后不会打回自己。
// 5. 按血量差调整距离：领先时拉开并躲在墙后，落后时贴身强攻；低血量抢补给。

const W = 1000, H = 640, R = 18, SPEED = 6.5, TURN = 0.16, BSPD = 20, HIT = 22, HZ = 14;

function wrap(a) {
  a %= 2 * Math.PI;
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
function inRect(x, y, w) { return x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h; }
function blocked(walls, x, y) {
  if (x < 0 || x > W || y < 0 || y > H) return true;
  for (let i = 0; i < walls.length; i++) if (inRect(x, y, walls[i])) return true;
  return false;
}
function segRect(x1, y1, x2, y2, r, pad) {
  const minx = r.x - pad, maxx = r.x + r.w + pad, miny = r.y - pad, maxy = r.y + r.h + pad;
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const p = [-dx, dx, -dy, dy], q = [x1 - minx, maxx - x1, y1 - miny, maxy - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue; }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}
function clearPath(walls, x1, y1, x2, y2, pad) {
  if (x2 < 0 || x2 > W || y2 < 0 || y2 > H) return false;
  for (let i = 0; i < walls.length; i++) if (segRect(x1, y1, x2, y2, walls[i], pad)) return false;
  return true;
}
function resolve(walls, t) {
  for (const rc of walls) {
    const nx = Math.max(rc.x, Math.min(rc.x + rc.w, t.x)), ny = Math.max(rc.y, Math.min(rc.y + rc.h, t.y));
    const dx = t.x - nx, dy = t.y - ny, d2 = dx * dx + dy * dy;
    if (d2 >= R * R) continue;
    if (d2 > 1e-6) { const d = Math.sqrt(d2); t.x = nx + (dx / d) * R; t.y = ny + (dy / d) * R; }
    else {
      const l = t.x - rc.x, r = rc.x + rc.w - t.x, u = t.y - rc.y, b = rc.y + rc.h - t.y, m = Math.min(l, r, u, b);
      if (m === l) t.x = rc.x - R; else if (m === r) t.x = rc.x + rc.w + R; else if (m === u) t.y = rc.y - R; else t.y = rc.y + rc.h + R;
    }
  }
  t.x = Math.max(R, Math.min(W - R, t.x));
  t.y = Math.max(R, Math.min(H - R, t.y));
}

// 子弹未来轨迹：每个 tick 两个子步的坐标（只记录能伤到我的部分）
function simBullet(walls, b, ticks) {
  let x = b.x, y = b.y, vx = b.vx, vy = b.vy, bn = b.bouncesLeft, life = b.life;
  let bounced = bn === 0;
  const res = [];
  for (let k = 0; k < ticks; k++) {
    life--;
    if (life <= 0) break;
    const pts = [];
    let dead = false;
    for (let s = 0; s < 2; s++) {
      const nx = x + vx / 2, ny = y + vy / 2;
      if (blocked(walls, nx, ny)) {
        if (bn > 0) {
          let fx = blocked(walls, nx, y), fy = blocked(walls, x, ny);
          if (!fx && !fy) fx = fy = true;
          if (fx) vx = -vx;
          if (fy) vy = -vy;
          bn--; bounced = true;
        } else dead = true;
        break;
      }
      x = nx; y = ny;
      if (!b.mine || bounced) pts.push(x, y);
    }
    res.push(pts);
    if (dead) break;
  }
  return res;
}

function simMe(walls, me, throttle, steer, boost, ticks) {
  const t = { x: me.x, y: me.y, a: me.angle };
  let boostLeft = me.boosting ? Math.max(1, me.boostCooldown - 90) : 0;
  if (boost && me.boostCooldown === 0) boostLeft = 10;
  const path = [];
  for (let k = 0; k < ticks; k++) {
    t.a += steer * TURN;
    const sp = throttle * (throttle < 0 ? 0.6 : 1) * SPEED * (boostLeft > 0 ? 2.1 : 1);
    t.x += Math.cos(t.a) * sp;
    t.y += Math.sin(t.a) * sp;
    resolve(walls, t);
    if (boostLeft > 0) boostLeft--;
    path.push(t.x, t.y);
  }
  return { path, x: t.x, y: t.y, a: t.a };
}

function danger(path, trajs) {
  let d = 0;
  for (const tr of trajs) {
    const n = Math.min(tr.length, path.length / 2);
    outer: for (let k = 0; k < n; k++) {
      const px = path[2 * k], py = path[2 * k + 1], pts = tr[k];
      for (let j = 0; j < pts.length; j += 2) {
        const dx = pts[j] - px, dy = pts[j + 1] - py;
        if (dx * dx + dy * dy < (HIT + 3) * (HIT + 3)) { d += HZ + 8 - k; break outer; }
      }
    }
  }
  return d;
}

// 所有可反弹的面：{ v: 竖直面?, c: 坐标, lo, hi, side: 子弹从哪一侧来（-1 小于 c，+1 大于 c） }
function faces(walls) {
  const out = [
    { v: true, c: 0, lo: 0, hi: H, side: 1 }, { v: true, c: W, lo: 0, hi: H, side: -1 },
    { v: false, c: 0, lo: 0, hi: W, side: 1 }, { v: false, c: H, lo: 0, hi: W, side: -1 },
  ];
  for (const w of walls) {
    out.push({ v: true, c: w.x, lo: w.y, hi: w.y + w.h, side: -1 });
    out.push({ v: true, c: w.x + w.w, lo: w.y, hi: w.y + w.h, side: 1 });
    out.push({ v: false, c: w.y, lo: w.x, hi: w.x + w.w, side: -1 });
    out.push({ v: false, c: w.y + w.h, lo: w.x, hi: w.x + w.w, side: 1 });
  }
  return out;
}

function lead(me, e, len) {
  const t = Math.max(0, (len - (R + 8)) / BSPD);
  return { x: Math.max(R, Math.min(W - R, e.x + e.vx * t)), y: Math.max(R, Math.min(H - R, e.y + e.vy * t)) };
}

function aimSolution(s, walls, memory) {
  const me = s.me, e = s.enemy;
  // 直射
  let T = { x: e.x, y: e.y };
  for (let i = 0; i < 5; i++) T = lead(me, e, Math.hypot(T.x - me.x, T.y - me.y));
  if (clearPath(walls, me.x, me.y, T.x, T.y, 3) && clearPath(walls, me.x, me.y, e.x, e.y, 3)) {
    return { angle: Math.atan2(T.y - me.y, T.x - me.x), len: Math.hypot(T.x - me.x, T.y - me.y), kind: 'direct' };
  }
  // 一次反弹
  memory.faces = memory.faces || faces(walls);
  let best = null;
  for (const f of memory.faces) {
    let len = Math.hypot(e.x - me.x, e.y - me.y), sol = null;
    for (let it = 0; it < 3; it++) {
      const P = lead(me, e, len);
      const c = f.c + f.side * 5; // 实际反弹点比墙面提前约半个子步
      const gs = f.v ? me.x - c : me.y - c, ts = f.v ? P.x - c : P.y - c;
      if (gs * f.side <= 0 || ts * f.side <= 0) { sol = null; break; }
      let bx, by;
      if (f.v) { const mx = 2 * c - P.x; const u = (c - me.x) / (mx - me.x); bx = c; by = me.y + (P.y - me.y) * u; if (by < f.lo + 3 || by > f.hi - 3) { sol = null; break; } }
      else { const my = 2 * c - P.y; const u = (c - me.y) / (my - me.y); by = c; bx = me.x + (P.x - me.x) * u; if (bx < f.lo + 3 || bx > f.hi - 3) { sol = null; break; } }
      len = Math.hypot(bx - me.x, by - me.y) + Math.hypot(P.x - bx, P.y - by);
      sol = { bx, by, P, len };
    }
    if (!sol || sol.len > 1250) continue;
    if (!clearPath(walls, me.x, me.y, sol.bx, sol.by, 2) || !clearPath(walls, sol.bx, sol.by, sol.P.x, sol.P.y, 2)) continue;
    if (!best || sol.len < best.len) best = { angle: Math.atan2(sol.by - me.y, sol.bx - me.x), len: sol.len, kind: 'bank' };
  }
  return best;
}

// 开火前推演：子弹先打中对手就好；反弹后若经过我未来的位置就不打
function shotSafe(s, walls, angle) {
  const me = s.me, e = s.enemy;
  let x = me.x + Math.cos(angle) * (R + 8), y = me.y + Math.sin(angle) * (R + 8);
  if (blocked(walls, x, y)) return false;
  let vx = Math.cos(angle) * BSPD, vy = Math.sin(angle) * BSPD, bn = 1, bounced = false;
  for (let k = 1; k < 70; k++) {
    for (let st = 0; st < 2; st++) {
      const nx = x + vx / 2, ny = y + vy / 2;
      if (blocked(walls, nx, ny)) {
        if (bn === 0) return true;
        let fx = blocked(walls, nx, y), fy = blocked(walls, x, ny);
        if (!fx && !fy) fx = fy = true;
        if (fx) vx = -vx;
        if (fy) vy = -vy;
        bn = 0; bounced = true;
        break;
      }
      x = nx; y = ny;
      const ex = e.x + e.vx * k, ey = e.y + e.vy * k;
      if ((ex - x) ** 2 + (ey - y) ** 2 < HIT * HIT) return true;
      if (bounced) {
        const mx = me.x + me.vx * Math.min(k, 10), my = me.y + me.vy * Math.min(k, 10);
        if ((mx - x) ** 2 + (my - y) ** 2 < 46 * 46) return false;
      }
    }
  }
  return true;
}

function act(s, memory) {
  const me = s.me, e = s.enemy, walls = s.walls;
  if (!me.alive) return null;
  memory.tick = s.tick;

  // —— 战术目标 ——
  const hpDiff = me.hp - e.hp, timeLeft = s.maxTicks - s.tick;
  let band = [190, 300], wantLos = me.gunCooldown <= 6;
  if (!e.alive) { band = [0, 2000]; wantLos = false; }
  else if (hpDiff >= 18 && timeLeft < 520) { band = [380, 1200]; wantLos = false; }
  else if (hpDiff >= 36) { band = [260, 420]; }
  else if (hpDiff <= -18) { band = [110, 220]; wantLos = true; }
  const pk = s.pickups[0];
  let pickupW = 0;
  if (pk) {
    const dm = Math.hypot(pk.x - me.x, pk.y - me.y), de = Math.hypot(pk.x - e.x, pk.y - e.y);
    if (me.hp <= 82 && dm < de + 140) pickupW = 1.1;
    else if (e.hp <= 80 && dm < de + 40 && me.hp < 100) pickupW = 0.6;
  }
  const ex = e.x + e.vx * 6, ey = e.y + e.vy * 6;

  function strat(x, y, a) {
    const d = Math.hypot(ex - x, ey - y);
    let sc = 0;
    if (d < band[0]) sc -= (band[0] - d) * 0.6; else if (d > band[1]) sc -= (d - band[1]) * 0.35;
    const los = clearPath(walls, x, y, ex, ey, 6);
    sc += wantLos ? (los ? 26 : -12) : (los ? -24 : 14);
    sc += 24 * Math.abs(Math.sin(a - Math.atan2(ey - y, ex - x)));
    const m = R + 10;
    if (x < m || x > W - m || y < m || y > H - m) sc -= 16;
    for (const w of walls) if (x > w.x - m && x < w.x + w.w + m && y > w.y - m && y < w.y + w.h + m) { sc -= 7; break; }
    if (pk && pickupW) sc -= Math.hypot(pk.x - x, pk.y - y) * pickupW;
    // 对手炮口正对的位置要避开
    if (e.alive && e.gunCooldown < 10 && los) {
      const ta = Math.atan2(y - e.y, x - e.x);
      if (Math.abs(wrap(ta - e.turret)) < 0.12) sc -= 20;
    }
    return sc;
  }

  // —— 闪避 + 走位：推演 18 种保持动作 ——
  const trajs = s.bullets.map((b) => simBullet(walls, b, HZ));
  let best = null;
  for (const throttle of [1, 0, -1]) {
    for (const steer of [-1, 0, 1]) {
      for (const boost of me.boostCooldown === 0 ? [false, true] : [false]) {
        const r = simMe(walls, me, throttle, steer, boost, HZ);
        const dg = danger(r.path, trajs);
        const mid = HZ / 2;
        let sc = strat(r.x, r.y, r.a) * 0.7 + strat(r.path[2 * mid], r.path[2 * mid + 1], r.a) * 0.3;
        sc -= dg * 90;
        if (boost) sc -= 14;
        if (memory.last && memory.last[0] === throttle && memory.last[1] === steer) sc += 3;
        if (!best || sc > best.sc) best = { sc, throttle, steer, boost };
      }
    }
  }
  memory.last = [best.throttle, best.steer];

  // —— 瞄准与开火 ——
  let aim = Math.atan2(e.y - me.y, e.x - me.x), fire = false;
  if (e.alive) {
    const sol = aimSolution(s, walls, memory);
    if (sol) {
      aim = sol.angle;
      const tol = Math.max(0.015, Math.atan2(sol.kind === 'direct' ? 11 : 7, sol.len));
      if (me.gunCooldown === 0 && Math.abs(wrap(aim - me.turret)) < tol && shotSafe(s, walls, me.turret)) fire = true;
    }
  }
  return { throttle: best.throttle, steer: best.steer, boost: best.boost, aim, fire };
}
