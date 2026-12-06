// Haiku 5.5 · 坦克对决
// 核心思路：
// 1. 弹道预演：把场上每颗子弹按引擎规则（每 tick 两个子步、墙面反弹一次、寿命）逐步推演，得到它未来的位置轨迹；
//    自己的子弹只有在反弹之后才会打到自己，轨迹里同样标注。
// 2. 走位：对「转向 × 油门 × 冲刺」共 40 组动作（5 转向 × 4 油门 × 冲刺有无），每组向前滚动 18 tick（转向、速度、墙体推挤与引擎一致），
//    检查与各子弹轨迹的距离，再叠加墙距、与敌人的距离带、视线、补给包、敌方炮口线等代价，取最小者。每 tick 重算。
// 3. 瞄准：对 72 个方向各发射一颗模拟子弹（允许一次反弹），按敌人匀速运动预判命中时间，
//    取最优解所在命中窗口的中心角度；炮塔能在本 tick 转到位时开火。反弹后会打到自己的解直接丢弃。
// 4. 冲刺只用来躲避迫近的子弹，且只在冷却结束时使用。全程确定性：无随机数、无时钟，搜索量固定。

const __core = (function () {
const W = 1000, H = 640, R = 18, HIT = 22;
const SPEED = 6.5, REV = 0.6, TURN = 0.16, TURRET = 0.26, MULT = 2.1, BOOST_T = 10;
const BULLET_LIFE = 70, MUZZLE = R + 8;
const TAU = Math.PI * 2;
const hyp = (a, b) => Math.sqrt(a * a + b * b);
const HORIZON = 18;
const STEERS = [-1, -0.5, 0, 0.5, 1];
const THROTTLES = [1, 0.4, 0, -0.5];
const AIM_N = 72;

function wrap(a) {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
}

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

function inWall(walls, x, y) {
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h) return true;
  }
  return false;
}

// 子弹视角：边界外或墙内都算阻挡
function solid(walls, x, y) {
  return x < 0 || x > W || y < 0 || y > H || inWall(walls, x, y);
}

// 与引擎 resolveWalls 一致的坦克位置修正
function resolve(walls, p) {
  for (let i = 0; i < walls.length; i++) {
    const rc = walls[i];
    const nx = clamp(p.x, rc.x, rc.x + rc.w), ny = clamp(p.y, rc.y, rc.y + rc.h);
    const dx = p.x - nx, dy = p.y - ny, d2 = dx * dx + dy * dy;
    if (d2 >= R * R) continue;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      p.x = nx + (dx / d) * R;
      p.y = ny + (dy / d) * R;
    } else {
      const l = p.x - rc.x, r = rc.x + rc.w - p.x, u = p.y - rc.y, b = rc.y + rc.h - p.y;
      const m = Math.min(l, r, u, b);
      if (m === l) p.x = rc.x - R;
      else if (m === r) p.x = rc.x + rc.w + R;
      else if (m === u) p.y = rc.y - R;
      else p.y = rc.y + rc.h + R;
    }
  }
  p.x = clamp(p.x, R, W - R);
  p.y = clamp(p.y, R, H - R);
}

// 坦克圆心到最近障碍（含边界）的净距离
function clearance(walls, x, y) {
  let m = Math.min(x, W - x, y, H - y);
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const dx = Math.max(w.x - x, 0, x - (w.x + w.w));
    const dy = Math.max(w.y - y, 0, y - (w.y + w.h));
    const d2 = dx * dx + dy * dy;
    if (d2 < m * m) m = Math.sqrt(d2);
  }
  return m - R;
}

function lineClear(walls, x1, y1, x2, y2) {
  for (let i = 1; i < 16; i++) {
    const t = i / 16;
    if (inWall(walls, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
  }
  return true;
}

// 推演一颗子弹的未来轨迹。out.x/out.y 记录每个子步位置（下标 2j+s 对应第 j+1 个 tick 的第 s 个子步），
// out.v 标记此时它能否打到坦克（敌方子弹恒为 1；自己的子弹只有反弹后才为 1）。
function trackBullet(walls, b, speed, T, mine, out) {
  let x = b.x, y = b.y;
  const sp = hyp(b.vx, b.vy) || 1;
  let vx = (b.vx / sp) * speed, vy = (b.vy / sp) * speed;
  let bounces = b.bounces, life = b.life;
  let bounced = bounces === 0;
  let n = 0;
  const rec = () => {
    out.x[n] = x; out.y[n] = y; out.v[n] = !mine || bounced ? 1 : 0; n++;
  };
  for (let j = 0; j < T; j++) {
    life--;
    if (life <= 0) break;
    for (let s = 0; s < 2; s++) {
      const nx = x + vx / 2, ny = y + vy / 2;
      if (solid(walls, nx, ny)) {
        if (bounces > 0) {
          let fx = solid(walls, nx, y), fy = solid(walls, x, ny);
          if (!fx && !fy) fx = fy = true;
          if (fx) vx = -vx;
          if (fy) vy = -vy;
          bounces--;
          bounced = true;
          rec();
          if (s === 0) rec();
          break;
        }
        out.n = n;
        return;
      }
      x = nx; y = ny;
      rec();
    }
  }
  out.n = n;
}

// 从炮口沿 ang 发射一颗己方子弹，允许一次反弹，对敌人做匀速预判。
// 返回 {tau, bounced}；打到自己返回 "self"；没有命中返回 null。
function shotSim(walls, muzzleX, muzzleY, ang, speed, me, e) {
  const x0 = muzzleX + Math.cos(ang) * MUZZLE, y0 = muzzleY + Math.sin(ang) * MUZZLE;
  if (solid(walls, x0, y0)) return null;
  let x = x0, y = y0;
  let vx = Math.cos(ang) * speed, vy = Math.sin(ang) * speed;
  let bounces = 1, bounced = false;
  for (let j = 0; j < BULLET_LIFE - 1; j++) {
    for (let s = 0; s < 2; s++) {
      const nx = x + vx / 2, ny = y + vy / 2;
      if (solid(walls, nx, ny)) {
        if (bounces > 0) {
          let fx = solid(walls, nx, y), fy = solid(walls, x, ny);
          if (!fx && !fy) fx = fy = true;
          if (fx) vx = -vx;
          if (fy) vy = -vy;
          bounces--;
          bounced = true;
          break;
        }
        return null;
      }
      x = nx; y = ny;
      const tau = j + (s + 1) / 2;
      if (hyp(x - (e.x + e.vx * tau), y - (e.y + e.vy * tau)) < HIT) return { tau, bounced };
      if (bounced && hyp(x - me.x, y - me.y) < HIT) return 'self';
    }
  }
  return null;
}

// 预分配缓冲，避免每 tick 反复分配（减少 GC 尖峰）
const AIM_TAU = new Array(AIM_N).fill(0);
const AIM_BNC = new Array(AIM_N).fill(0);
const AIM_ANG = new Array(AIM_N).fill(0);
const TRACK_POOL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map(() => ({
  x: new Array(HORIZON * 2).fill(0), y: new Array(HORIZON * 2).fill(0), v: new Array(HORIZON * 2).fill(0), n: 0,
}));

// 在 AIM_N 个方向中找命中解，取最优解附近命中窗口的中心
function solveAim(walls, mx, my, me, e, turret) {
  const taus = AIM_TAU, bnc = AIM_BNC, angs = AIM_ANG;
  for (let i = 0; i < AIM_N; i++) {
    const ang = -Math.PI + (i * TAU) / AIM_N;
    angs[i] = ang;
    const r = shotSim(walls, mx, my, ang, 20, me, e);
    if (r && r !== 'self') { taus[i] = r.tau; bnc[i] = r.bounced ? 1 : 0; } else taus[i] = -1;
  }
  let bi = -1, bs = Infinity;
  for (let i = 0; i < AIM_N; i++) {
    if (taus[i] < 0) continue;
    const sc = taus[i] + (bnc[i] ? 10 : 0) + Math.abs(wrap(angs[i] - turret)) * 3;
    if (sc < bs) { bs = sc; bi = i; }
  }
  if (bi < 0) return null;
  let up = 0, down = 0;
  while (up < AIM_N / 2 - 1 && taus[(bi + up + 1) % AIM_N] >= 0) up++;
  while (down < AIM_N / 2 - 1 && taus[(bi - down - 1 + AIM_N) % AIM_N] >= 0) down++;
  const ci = (bi + Math.round((up - down) / 2) + AIM_N) % AIM_N;
  let ang = angs[ci];
  const check = shotSim(walls, mx, my, ang, 20, me, e);
  if (!check || check === 'self') {
    ang = angs[bi];
    return { ang, tau: taus[bi], bounced: !!bnc[bi] };
  }
  return { ang, tau: check.tau, bounced: check.bounced };
}

function act(state, memory) {
  const me = state.me, e = state.enemy, walls = state.walls;
  if (!me.alive || !e.alive) return { throttle: 0, steer: 0, fire: false, boost: false };

  // 1. 敌方与己方危险子弹的轨迹
  const speed = state.rules.bulletSpeed;
  const tracks = [];
  for (let bi = 0; bi < state.bullets.length && bi < TRACK_POOL.length; bi++) {
    const b = state.bullets[bi];
    const tr = TRACK_POOL[bi];
    tr.n = 0;
    trackBullet(walls, { x: b.x, y: b.y, vx: b.vx, vy: b.vy, bounces: b.bouncesLeft, life: b.life }, speed, HORIZON, b.mine, tr);
    if (tr.n > 0) tracks.push(tr);
  }

  // 2. 走位：滚动推演所有动作组合，取代价最小者
  let remBoost = 0;
  if (me.boosting) remBoost = memory.boostTick != null ? Math.max(0, BOOST_T - (state.tick - memory.boostTick)) : 5;
  const dEnemy = hyp(e.x - me.x, e.y - me.y);
  let D = 320;
  if (me.hp > e.hp + 15) D = 230;
  else if (me.hp < e.hp - 15) D = 420;
  const pk = state.pickups && state.pickups[0];
  const wPk = pk ? (me.hp <= 50 ? 0.12 : me.hp < 100 ? 0.04 : 0) : 0;
  const boostOk = me.boostCooldown === 0;
  let bestCost = Infinity, best = null;
  const P = { x: 0, y: 0 };
  for (let bi = 0; bi < (boostOk ? 2 : 1); bi++) {
    const boostC = bi === 1;
    for (const th of THROTTLES) {
      for (const st of STEERS) {
        let x = me.x, y = me.y, a = me.angle, cost = 0;
        let fx = 0, fy = 0;
        for (let k = 1; k <= HORIZON; k++) {
          a += st * TURN;
          const mult = k <= (boostC ? BOOST_T : remBoost) ? MULT : 1;
          const sp = th * (th < 0 ? REV : 1) * SPEED * mult;
          P.x = x + Math.cos(a) * sp;
          P.y = y + Math.sin(a) * sp;
          resolve(walls, P);
          x = P.x; y = P.y;
          if (k === 1) { fx = x; fy = y; }
          const q0 = 2 * (k - 1);
          for (let ti = 0; ti < tracks.length; ti++) {
            const tr = tracks[ti];
            for (let q = q0; q <= q0 + 1 && q < tr.n; q++) {
              if (!tr.v[q]) continue;
              const ddx = tr.x[q] - x, ddy = tr.y[q] - y, d2 = ddx * ddx + ddy * ddy;
              if (d2 < (HIT + 2) * (HIT + 2)) cost += 400;
              else if (d2 < (HIT + 16) * (HIT + 16)) cost += 4;
            }
          }
          if (k % 6 === 0) {
            const cl = clearance(walls, x, y);
            if (cl < 40) cost += (40 - cl) * 0.25 * 6;
          }
        }
        const de = hyp(x - e.x, y - e.y);
        cost += Math.abs(de - D) * 0.03;
        if (!lineClear(walls, x, y, e.x, e.y)) cost += 5;
        if (pk) cost += hyp(x - pk.x, y - pk.y) * wPk;
        if (e.gunCooldown <= 2 && lineClear(walls, x, y, e.x, e.y) &&
            Math.abs(wrap(Math.atan2(y - e.y, x - e.x) - e.turret)) < 0.12) cost += 6;
        if (boostC) cost += 3;
        if (Math.abs(th) < 0.3) cost += 0.8;
        if (cost < bestCost) {
          bestCost = cost;
          best = { throttle: th, steer: st, boost: boostC, fx, fy };
        }
      }
    }
  }

  // 3. 瞄准：从下一 tick 的炮口位置求解
  const shot = solveAim(walls, best.fx, best.fy, { x: best.fx, y: best.fy, vx: 0, vy: 0 }, e, me.turret);
  let aim = me.turret, fire = false;
  if (shot) {
    aim = shot.ang;
    const diff = wrap(shot.ang - me.turret);
    if (me.gunCooldown === 0 && shot.tau <= 60 && Math.abs(diff) <= TURRET) fire = true;
  }
  if (best.boost) memory.boostTick = state.tick;
  return { throttle: best.throttle, steer: best.steer, aim, fire, boost: best.boost };
}
  return act;
})();

function act(state, memory) {
  return __core(state, memory);
}
