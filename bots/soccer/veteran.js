// 老兵：前锋预判拦截球，挑一条没被挡住的射门路线起脚；后卫站在球和自家球门之间，
// 球朝自家球门来时上前拦截并解围到边路。
function predictBall(b, k, fr) {
  let x = b.x, y = b.y, vx = b.vx, vy = b.vy;
  for (let i = 0; i < k; i++) {
    x += vx; y += vy; vx *= fr; vy *= fr;
    if (y < 9) { y = 9; vy = -vy * 0.82; }
    if (y > 591) { y = 591; vy = -vy * 0.82; }
    if (x < 9 && (y < 215 || y > 385)) { x = 9; vx = -vx * 0.82; }
    if (x > 991 && (y < 215 || y > 385)) { x = 991; vx = -vx * 0.82; }
  }
  return { x, y };
}

// 点到线段距离
function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

function intercept(p, b, R) {
  for (let k = 0; k <= 45; k++) {
    const f = predictBall(b, k, R.ballFriction);
    if (Math.hypot(f.x - p.x, f.y - p.y) <= R.playerSpeed * k * 0.9 + R.kickReach - 4) return f;
  }
  return predictBall(b, 45, R.ballFriction);
}

function bestShot(b, en) {
  let best = null, bestClear = -1;
  for (const gy of [235, 265, 300, 335, 365]) {
    const clearance = Math.min(...en.map((e) => segDist(e.x, e.y, b.x, b.y, 1010, gy)));
    const score = clearance - Math.abs(gy - 300) * 0.05;
    if (score > bestClear) { bestClear = score; best = gy; }
  }
  return { angle: Math.atan2(best - b.y, 1010 - b.x), clear: bestClear };
}

function act(state, memory) {
  const b = state.ball, me = state.me, en = state.enemy, R = state.rules;
  const reach = R.kickReach - 1;
  if (state.paused > 0) return me.map(() => ({ move: { x: 0, y: 0 } }));

  const eta = me.map((p) => Math.hypot(b.x - p.x, b.y - p.y));
  let striker = eta[0] <= eta[1] ? 0 : 1;
  if (memory.striker !== undefined && Math.abs(eta[0] - eta[1]) < 50) striker = memory.striker;
  memory.striker = striker;

  return me.map((p, i) => {
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (i === striker) {
      const f = intercept(p, b, R);
      let kick;
      if (d <= reach) {
        const shot = bestShot(b, en);
        if (b.x > 380 || shot.clear > 40) kick = { angle: shot.angle, power: 1 };
        else kick = { angle: Math.atan2((b.y < 300 ? 70 : 530) - b.y, 640 - b.x), power: 1 }; // 自家半场先往边路大脚
      }
      const dash = p.dashCooldown === 0 && d > 160 && d < 420;
      return { move: { x: f.x - p.x, y: f.y - p.y }, kick, dash };
    }
    // 后卫
    const toGoal = Math.hypot(b.x, b.y - 300);
    const stand = Math.min(160, toGoal * 0.45);
    let tx = Math.max(36, (b.x / (toGoal || 1)) * stand);
    let ty = 300 + ((b.y - 300) / (toGoal || 1)) * stand;
    const threat = b.vx < -2 || b.x < 300;
    if (threat && b.x < 420) {
      const f = intercept(p, b, R);
      if (f.x < 420) { tx = f.x; ty = f.y; }
    }
    let kick;
    if (d <= reach) kick = { angle: Math.atan2((b.y < 300 ? 60 : 540) - b.y, 720 - b.x), power: 1 };
    const scale = threat ? 1 : 1 / 10;
    return { move: { x: (tx - p.x) * scale, y: (ty - p.y) * scale }, kick, dash: threat && d > 120 && p.dashCooldown === 0 };
  });
}
