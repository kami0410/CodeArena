// 老兵：预判瞄准、只在有视线时开火、躲子弹、低血抢补给、保持中距离绕圈。
const R = 18;

function wrap(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

function segHitsRect(x1, y1, x2, y2, r, pad) {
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

function clear(state, x1, y1, x2, y2, pad) {
  return !state.walls.some((w) => segHitsRect(x1, y1, x2, y2, w, pad));
}

function solidAt(state, x, y, m) {
  if (x < m || y < m || x > state.arena.w - m || y > state.arena.h - m) return true;
  return state.walls.some((w) => x > w.x - m && x < w.x + w.w + m && y > w.y - m && y < w.y + w.h + m);
}

function act(state, memory) {
  const me = state.me, e = state.enemy, S = state.rules.bulletSpeed;
  if (!me.alive) return null;
  memory.t = (memory.t || 0) + 1;
  const dist = Math.hypot(e.x - me.x, e.y - me.y);

  // 预判瞄准
  let tx = e.x, ty = e.y;
  for (let i = 0; i < 4; i++) {
    const t = Math.hypot(tx - me.x, ty - me.y) / S;
    tx = e.x + e.vx * t; ty = e.y + e.vy * t;
  }
  const aim = Math.atan2(ty - me.y, tx - me.x);
  const los = e.alive && clear(state, me.x, me.y, tx, ty, 5) && clear(state, me.x, me.y, e.x, e.y, 5);
  const aimed = Math.abs(wrap(aim - me.turret)) < Math.max(0.05, 14 / Math.max(dist, 1));

  // 躲子弹
  let want = null, urgent = false;
  for (const b of state.bullets) {
    if (b.mine && b.bouncesLeft > 0) continue;
    const vv = b.vx * b.vx + b.vy * b.vy || 1;
    const t = ((me.x - b.x) * b.vx + (me.y - b.y) * b.vy) / vv;
    if (t < 0 || t > 18) continue;
    const cx = b.x + b.vx * t - me.x, cy = b.y + b.vy * t - me.y;
    const miss = Math.hypot(cx, cy);
    if (miss > R + 14 || !clear(state, b.x, b.y, me.x, me.y, 0)) continue;
    want = miss > 2 ? Math.atan2(-cy, -cx) : Math.atan2(b.vy, b.vx) + Math.PI / 2;
    urgent = t < 9;
    break;
  }

  if (want === null) {
    const pk = state.pickups[0];
    if (pk && me.hp <= 75 && Math.hypot(pk.x - me.x, pk.y - me.y) < Math.hypot(pk.x - e.x, pk.y - e.y) + 120) {
      want = Math.atan2(pk.y - me.y, pk.x - me.x);
    } else if (!los || dist > 380) {
      want = Math.atan2(e.y - me.y, e.x - me.x);
    } else if (dist < 200) {
      want = Math.atan2(me.y - e.y, me.x - e.x);
    } else {
      if (memory.t % 70 === 0) memory.side = -(memory.side || 1);
      want = Math.atan2(e.y - me.y, e.x - me.x) + (memory.side || 1) * Math.PI / 2;
    }
  }

  // 避墙：在想去的方向附近找一个前方不撞墙的方向
  const m = R + 6;
  let best = want;
  for (const off of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.2, -2.2, Math.PI]) {
    const a = want + off;
    if (!solidAt(state, me.x + Math.cos(a) * 26, me.y + Math.sin(a) * 26, m) &&
        !solidAt(state, me.x + Math.cos(a) * 52, me.y + Math.sin(a) * 52, m)) { best = a; break; }
  }
  let diff = wrap(best - me.angle), throttle = 1;
  if (Math.abs(diff) > 2.2) { diff = wrap(best + Math.PI - me.angle); throttle = -1; }
  else if (Math.abs(diff) > 0.9) throttle = 0.25;

  return {
    throttle,
    steer: Math.max(-1, Math.min(1, diff * 4)),
    aim,
    fire: los && aimed && me.gunCooldown === 0,
    boost: urgent && me.boostCooldown === 0,
  };
}
