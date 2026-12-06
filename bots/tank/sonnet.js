// Sonnet 5.5 · 坦克对决
// 核心思路：每 tick 做滚动时域规划——枚举“两段式”操纵序列（含冲刺），用与引擎一致的
// 规则推演自己的轨迹（墙面滑动、转向、倒车），并逐子步推演所有会伤到我的子弹（含反弹）。
// 除真实子弹外，还假想“对手此刻按线性预判开火”的虚拟炮弹，选出能躲开它们、
// 同时保持视线/中距离/抢补给的方案；炮塔独立瞄准，用迭代拦截点 + 对手速度预判，
// 并按我下一 tick 的真实出膛位置开火。
const W = 1000, HH = 640, R = 18, SPEED = 6.5, TURN = 0.16, TT = 0.26;
const HIT = R + 4, BS = 20, H = 28;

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

const ACT1 = [];
(function () {
  const th = [1, 0, -1], st = [0, 1, -1];
  for (const t of th) for (const s of st) ACT1.push([t, s, 0]);
  for (const t of [1, -1]) for (const s of st) ACT1.push([t, s, 1]);
})();
const ACT2 = [[1, 0], [1, 1], [1, -1], [-1, 0], [0, 0]];

function act(state, memory) {
  const t0 = Date.now();
  const me = state.me, e = state.enemy, walls = state.walls;
  if (!me.alive) return {};
  if (memory.seed === undefined) memory.seed = 12345;
  const rnd = () => { memory.seed = (memory.seed * 1103515245 + 12345) & 0x7fffffff; return memory.seed / 0x7fffffff; };

  const blocked = (x, y) => {
    if (x < 0 || x > W || y < 0 || y > HH) return true;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h) return true;
    }
    return false;
  };
  const clear = (x1, y1, x2, y2, pad) => {
    for (let i = 0; i < walls.length; i++) if (segHitsRect(x1, y1, x2, y2, walls[i], pad)) return false;
    return true;
  };
  const resolve = (p) => {
    for (let i = 0; i < walls.length; i++) {
      const rc = walls[i];
      const nx = Math.min(Math.max(p.x, rc.x), rc.x + rc.w), ny = Math.min(Math.max(p.y, rc.y), rc.y + rc.h);
      const dx = p.x - nx, dy = p.y - ny, d2 = dx * dx + dy * dy;
      if (d2 >= R * R) continue;
      if (d2 > 1e-6) { const d = Math.sqrt(d2); p.x = nx + dx / d * R; p.y = ny + dy / d * R; }
      else {
        const l = p.x - rc.x, r = rc.x + rc.w - p.x, u = p.y - rc.y, b = rc.y + rc.h - p.y, m = Math.min(l, r, u, b);
        if (m === l) p.x = rc.x - R; else if (m === r) p.x = rc.x + rc.w + R; else if (m === u) p.y = rc.y - R; else p.y = rc.y + rc.h + R;
      }
    }
    p.x = Math.min(Math.max(p.x, R), W - R);
    p.y = Math.min(Math.max(p.y, R), HH - R);
  };

  // ---------- 子弹推演（逐子步，与引擎一致） ----------
  const bul = [];
  for (const b of state.bullets) {
    if (b.mine && b.bouncesLeft > 0 && false) continue;
    let x = b.x, y = b.y, vx = b.vx, vy = b.vy, life = b.life, bn = b.bouncesLeft;
    let hostile = !b.mine || b.bouncesLeft <= 0;
    const px = new Float32Array(H * 2 + 2), py = new Float32Array(H * 2 + 2), ok = new Uint8Array(H * 2 + 2);
    let dead = false;
    for (let k = 1; k <= H && !dead; k++) {
      life--;
      if (life <= 0) break;
      for (let s = 0; s < 2; s++) {
        const nx = x + vx / 2, ny = y + vy / 2;
        const idx = k * 2 + s;
        if (blocked(nx, ny)) {
          if (bn > 0) {
            let fx = blocked(nx, y), fy = blocked(x, ny);
            if (!fx && !fy) fx = fy = true;
            if (fx) vx = -vx;
            if (fy) vy = -vy;
            bn--;
            hostile = true;
          } else dead = true;
          // 这一子步及以后不检查
          break;
        }
        x = nx; y = ny;
        px[idx] = x; py[idx] = y; ok[idx] = hostile ? 1 : 0;
      }
    }
    bul.push({ px, py, ok });
  }

  // ---------- 虚拟敌方射击（线性预判） ----------
  const ex = e.x, ey = e.y;
  const eAlive = e.alive;
  const tmpToMe = wrap(Math.atan2(me.y - ey, me.x - ex) - e.turret);
  let sMin = Math.max(e.gunCooldown + 1, 1 + Math.ceil(Math.max(0, Math.abs(tmpToMe) - 0.12) / TT));
  const shotTimes = [];
  if (eAlive) {
    for (let s = sMin, c = 0; s <= 14 && c < 6; s += 2, c++) shotTimes.push(s);
    for (let s = sMin + 14; s <= 20; s += 4) shotTimes.push(s);
  }

  // ---------- 补给 ----------
  const pk = state.pickups[0];
  let pkW = 0;
  if (pk) {
    const dm = Math.hypot(pk.x - me.x, pk.y - me.y), de = Math.hypot(pk.x - ex, pk.y - ey);
    pkW = me.hp <= 75 ? 1 : me.hp < 100 ? 0.5 : 0.1;
    if (e.hp < me.hp - 30 && me.hp > 60) pkW *= 0.5;
    if (de + 100 < dm && me.hp > 50) pkW *= 0.3;
  }
  const pickupSoon = !pk && state.tick > 80 && state.tick < 125;

  const mv0 = Math.max(0, me.boostCooldown - 90);
  const lead = me.hp > e.hp + 20;

  let best = null, bestScore = -1e18, bestFirst = null;
  const P = { x: 0, y: 0, a: 0 };
  const xs = new Float64Array(H + 2), ys = new Float64Array(H + 2);
  const N1 = 6;
  const prev = memory.prev;

  const evalPlan = (a1, a2) => {
    P.x = me.x; P.y = me.y; P.a = me.angle;
    xs[0] = me.x; ys[0] = me.y;
    xs[-0] = me.x;
    let boostLeft = mv0;
    let bst = a1[2] === 1 && me.boostCooldown === 0;
    if (bst) boostLeft = 10;
    let pen = 0;
    // 首个速度
    for (let k = 1; k <= H; k++) {
      const a = k <= N1 ? a1 : a2;
      P.a += a[1] * TURN;
      const mult = boostLeft > 0 ? 2.1 : 1;
      const sp = a[0] * (a[0] < 0 ? 0.6 : 1) * SPEED * mult;
      P.x += Math.cos(P.a) * sp; P.y += Math.sin(P.a) * sp;
      resolve(P);
      if (boostLeft > 0) boostLeft--;
      xs[k] = P.x; ys[k] = P.y;
      // 真实子弹
      for (let bi = 0; bi < bul.length; bi++) {
        const B = bul[bi];
        for (let s = 0; s < 2; s++) {
          const idx = k * 2 + s;
          if (!B.ok[idx]) continue;
          const dx = B.px[idx] - P.x, dy = B.py[idx] - P.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < HIT * HIT) { pen += 3000 + (H - k) * 20; }
          else if (d2 < (HIT + 7) * (HIT + 7)) pen += 120;
        }
      }
    }
    // 虚拟射击
    for (let si = 0; si < shotTimes.length; si++) {
      const s = shotTimes[si];
      const kx = xs[s - 1], ky = ys[s - 1];
      let vx, vy;
      if (s === 1) { vx = me.vx; vy = me.vy; }
      else if (s === 2) { vx = xs[1] - xs[0]; vy = ys[1] - ys[0]; }
      else { vx = xs[s - 1] - xs[s - 2]; vy = ys[s - 1] - ys[s - 2]; }
      let n = Math.hypot(kx - ex, ky - ey) / BS;
      for (let i = 0; i < 4; i++) { const tx = kx + vx * n, ty = ky + vy * n; n = Math.hypot(tx - ex, ty - ey) / BS; }
      const tx = kx + vx * n, ty = ky + vy * n;
      const al = Math.atan2(ty - ey, tx - ex);
      const ux = Math.cos(al), uy = Math.sin(al);
      const sx = ex + ux * 26, sy = ey + uy * 26;
      const w = (s <= sMin + 4 ? 1 : 0.6) * (s > 16 ? 0.7 : 1);
      for (let m = 0; m < 50; m++) {
        const k = s + m;
        if (k > H) break;
        let hit = false;
        for (let h = 0; h < 2; h++) {
          const d = BS * m + 10 * (h + 1);
          const bx = sx + ux * d, by = sy + uy * d;
          const dx = bx - xs[k], dy = by - ys[k];
          if (dx * dx + dy * dy < (HIT + 2) * (HIT + 2)) { hit = true; break; }
        }
        if (hit) {
          if (clear(sx, sy, xs[k], ys[k], 0)) pen += 260 * w;
          break;
        }
      }
    }
    // 位置评价
    let sc = -pen;
    const f = xs[H], g = ys[H];
    const m8x = xs[8], m8y = ys[8];
    const dE = Math.hypot(f - ex, g - ey);
    const dE8 = Math.hypot(m8x - ex, m8y - ey);
    const pref = 330;
    sc -= Math.abs(dE - pref) * 0.12 + Math.abs(dE8 - pref) * 0.12;
    // 视线
    if (eAlive) {
      if (clear(m8x, m8y, ex, ey, 6)) sc += 22;
      if (clear(xs[16], ys[16], ex, ey, 6)) sc += 14;
    }
    // 补给
    if (pk && pkW > 0) {
      const dp = Math.hypot(xs[H] - pk.x, ys[H] - pk.y), dp8 = Math.hypot(xs[10] - pk.x, ys[10] - pk.y);
      sc -= (dp + dp8) * 0.12 * pkW;
      if (dp8 < 30) sc += 60 * pkW;
    } else if (pickupSoon) {
      sc -= Math.hypot(xs[H] - 500, ys[H] - 320) * 0.04;
    }
    // 远离边缘/死角
    const edge = Math.min(f, W - f, g, HH - g);
    if (edge < 60) sc -= (60 - edge) * 0.5;
    const edge8 = Math.min(m8x, W - m8x, m8y, HH - m8y);
    if (edge8 < 50) sc -= (50 - edge8) * 0.4;
    // 惯性：偏好延续上一回合的选择，抑制抖动
    if (prev && a1[0] === prev[0] && a1[1] === prev[1]) sc += 3;
    sc += rnd() * 1.5;
    return sc;
  };

  const cands = [];
  for (const a1 of ACT1) for (const a2 of ACT2) cands.push([a1, a2]);
  // 优先评估延续上一方案的候选
  if (prev) cands.sort((p, q) => ((q[0][0] === prev[0] && q[0][1] === prev[1]) ? 1 : 0) - ((p[0][0] === prev[0] && p[0][1] === prev[1]) ? 1 : 0));
  let cnt = 0;
  for (const c of cands) {
    if (cnt++ > 0 && Date.now() - t0 > 6) break; // 每个候选都看表，不再隔一个才看
    const sc = evalPlan(c[0], c[1]);
    if (sc > bestScore) { bestScore = sc; best = c; }
  }
  const a1 = best[0];
  memory.prev = [a1[0], a1[1]];

  // ---------- 我的下一步位置，用于瞄准 ----------
  const nb = { x: me.x, y: me.y };
  let ang = me.angle + a1[1] * TURN;
  const bl = (a1[2] === 1 && me.boostCooldown === 0) || mv0 > 0 ? 2.1 : 1;
  const sp1 = a1[0] * (a1[0] < 0 ? 0.6 : 1) * SPEED * bl;
  nb.x += Math.cos(ang) * sp1; nb.y += Math.sin(ang) * sp1;
  resolve(nb);

  let aim = me.turret, fire = false;
  if (eAlive) {
    // 敌人速度估计：用观测速度并与上一帧平滑
    const evx = e.vx, evy = e.vy;
    let n = Math.hypot(ex - nb.x, ey - nb.y) / BS;
    let tx = ex, ty = ey;
    for (let i = 0; i < 6; i++) {
      tx = ex + evx * (n + 1); ty = ey + evy * (n + 1);
      tx = Math.min(Math.max(tx, R), W - R); ty = Math.min(Math.max(ty, R), HH - R);
      n = Math.hypot(tx - nb.x, ty - nb.y) / BS;
    }
    aim = Math.atan2(ty - nb.y, tx - nb.x);
    const diff = Math.abs(wrap(aim - me.turret));
    const sx = nb.x + Math.cos(aim) * 26, sy = nb.y + Math.sin(aim) * 26;
    const los = clear(nb.x, nb.y, tx, ty, 3) && clear(nb.x, nb.y, ex, ey, 3) && !blocked(sx, sy);
    fire = me.gunCooldown === 0 && diff <= TT && los;
  }

  return { throttle: a1[0], steer: a1[1], aim, fire, boost: a1[2] === 1 && me.boostCooldown === 0 };
}
