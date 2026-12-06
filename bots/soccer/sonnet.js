// Sonnet 5.5 · 机甲足球
// 核心思路：
// 1. 踢球只要球进 31 内即生效且方向任意，所以前锋的任务是"抢先摸到球"（含墙反弹的球路预测），摸到就出脚。
// 2. 射门：对一组球门落点，沿球路估算每个对手能否及时赶到，取空档余量最大者；自家半场无空档则大脚打向边路。
// 3. 双机甲分工：预计最先到球者为前锋（带迟滞防抖）；另一台为后卫，站在球与自家球门连线上，
//    球进入我方 450 线内即上前拦截解围并冲刺。
// 4. 无随机、无搜索，每次调用 O(小常数)。
function predict(b, k) {
  let x = b.x, y = b.y, vx = b.vx, vy = b.vy;
  for (let i = 0; i < k; i++) {
    x += vx; y += vy; vx *= 0.986; vy *= 0.986;
    if (y < 9) { y = 9; vy = -vy * 0.82; }
    if (y > 591) { y = 591; vy = -vy * 0.82; }
    if (x < 9 && (y < 215 || y > 385)) { x = 9; vx = -vx * 0.82; }
    if (x > 991 && (y < 215 || y > 385)) { x = 991; vx = -vx * 0.82; }
  }
  return { x, y };
}
function eta(p, b, maxK) {
  let x = b.x, y = b.y, vx = b.vx, vy = b.vy;
  for (let k = 0; k <= maxK; k++) {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d <= 5.2 * k + 22) return { k, x, y };
    x += vx; y += vy; vx *= 0.986; vy *= 0.986;
    if (y < 9) { y = 9; vy = -vy * 0.82; }
    if (y > 591) { y = 591; vy = -vy * 0.82; }
    if (x < 9 && (y < 215 || y > 385)) { x = 9; vx = -vx * 0.82; }
    if (x > 991 && (y < 215 || y > 385)) { x = 991; vx = -vx * 0.82; }
  }
  return { k: maxK + 1, x, y };
}
function margin(b, gy, en, v0) {
  const dx = 1012 - b.x, dy = gy - b.y, L = Math.hypot(dx, dy) || 1;
  let m = 1e9;
  for (let s = 30; s < L; s += 25) {
    const px = b.x + dx * s / L, py = b.y + dy * s / L;
    const t = s / (v0 * 0.9);
    for (const e of en) {
      const d = Math.hypot(px - e.x, py - e.y) - (5.0 * t + 24);
      if (d < m) m = d;
    }
  }
  return m;
}
function bestShot(b, en, v0) {
  let best = 300, bm = -1e9;
  for (let gy = 224; gy <= 376; gy += 13) {
    const m = margin(b, gy, en, v0) - Math.abs(gy - 300) * 0.04;
    if (m > bm) { bm = m; best = gy; }
  }
  return { angle: Math.atan2(best - b.y, 1012 - b.x), m: bm, gy: best };
}

// 球若朝自家球门飞来，返回它越过 x=gx 时的 {y, k}
function crossing(b, gx) {
  let x = b.x, y = b.y, vx = b.vx, vy = b.vy;
  if (vx > -0.5) return null;
  for (let k = 1; k < 70; k++) {
    x += vx; y += vy; vx *= 0.986; vy *= 0.986;
    if (y < 9) { y = 9; vy = -vy * 0.82; }
    if (y > 591) { y = 591; vy = -vy * 0.82; }
    if (x <= gx) return { y, k };
    if (x < 9 && (y < 215 || y > 385)) return null;
  }
  return null;
}
function act(state, memory) {
  const b = state.ball, me = state.me, en = state.enemy;
  if (state.paused > 0) return me.map(() => ({ move: { x: 0, y: 0 } }));
  const REACH = 30;
  const es = me.map((p) => eta(p, b, 60));
  let st = es[0].k < es[1].k ? 0 : es[1].k < es[0].k ? 1 : (Math.hypot(b.x - me[0].x, b.y - me[0].y) <= Math.hypot(b.x - me[1].x, b.y - me[1].y) ? 0 : 1);
  if (memory.st !== undefined && Math.abs(es[0].k - es[1].k) < 4) st = memory.st;
  memory.st = st;

  return me.map((p, i) => {
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    let kick;
    if (d <= REACH) {
      if (i === st || b.x > 300) {
        const sh = bestShot(b, en, 19);
        if (b.x > 420 || sh.m > 0) kick = { angle: sh.angle, power: 1 };
        else {
          const ty = b.y < 300 ? 40 : 560;
          kick = { angle: Math.atan2(ty - b.y, 700 - b.x), power: 1 };
        }
      } else {
        const ty = b.y < 300 ? 40 : 560;
        kick = { angle: Math.atan2(ty - b.y, 700 - b.x), power: 1 };
      }
    }
    if (i === st) {
      const e = es[i];
      const dash = p.dashCooldown === 0 && d > 140 && d < 450 && e.x > p.x - 40;
      return { move: { x: e.x - p.x, y: e.y - p.y }, kick, dash };
    }
    const gd = Math.hypot(b.x, b.y - 300) || 1;
    const stand = Math.min(150, gd * 0.5);
    let tx = Math.max(40, (b.x / gd) * stand), ty = 300 + ((b.y - 300) / gd) * stand;
    const threat = b.x < 450 || b.vx < -3;
    let go = 1 / 8;
    const e = es[i];
    if (threat && e.x < 450) { tx = e.x; ty = e.y; go = 1; }
    const dash = threat && p.dashCooldown === 0 && d > 120 && b.x < 350;
    return { move: { x: (tx - p.x) * go, y: (ty - p.y) * go }, kick, dash };
  });
}
