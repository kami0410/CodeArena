// Opus 5.5 · 坦克对决 v2
// 1. 闪避：精确模拟未来 14 tick 内所有子弹（含反弹）的轨迹，对 18 种"保持动作"方案逐一推演走位，
//    选不中弹且战术分最高的一种。车身尽量与对手连线垂直，随时能横向躲。
// 2. 覆盖式瞄准：把对手接下来可能做的 11 种机动（含"照现在这样继续"）都推演出来，
//    再按引擎规则逐子步模拟自己的子弹（含反弹），挑"能打中最多种机动"的角度开火。
//    炮塔先转再开火发生在同一 tick，所以只要目标角在 ±0.26 内就能精确命中这个角度。
// 3. 对手速度用最近 6 tick 的位移平滑；对手卡墙来回抖时不会被瞬时速度骗去打空气。
// 4. 补给控制：自己算补给刷新倒计时，提前卡位；满血也去吃，让对手回不了血。
// 5. 按血量差调整距离：领先时拉开并躲在墙后，落后时贴身强攻。

const W = 1000, H = 640, R = 18, SPEED = 6.5, TURN = 0.16, BSPD = 20, HIT = 22, HZ = 14;
const EH = 46;          // 对手机动推演的 tick 数（更远的子弹按打不中算）
const FIRE_P = 0.4;     // 覆盖率达到这个比例才开火
const MUZZLE = R + 8;

function wrap(a) {
  a %= 2 * Math.PI;
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
function inRect(x, y, w) { return x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h; }
// 1 像素精度的障碍表（墙坐标是整数时可用），子弹推演里的碰墙判断变成 O(1)
let G = null;
function buildGrid(walls) {
  if (!walls.every((w) => Number.isInteger(w.x) && Number.isInteger(w.y) && Number.isInteger(w.w) && Number.isInteger(w.h))) return null;
  const g = new Uint8Array((W + 1) * (H + 1));
  for (const w of walls) {
    const x1 = Math.min(W, w.x + w.w - 1), y1 = Math.min(H, w.y + w.h - 1);
    for (let y = Math.max(0, w.y); y <= y1; y++) g.fill(1, y * (W + 1) + Math.max(0, w.x), y * (W + 1) + x1 + 1);
  }
  return g;
}
function blocked(walls, x, y) {
  if (x < 0 || x > W || y < 0 || y > H) return true;
  if (G) return G[(y | 0) * (W + 1) + (x | 0)] === 1;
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

// 坦克保持同一组动作 ticks 步后的路径（boostLeft 由 boostCooldown 反推：冲刺开始时两者分别是 10 和 100）
function simTank(walls, t0, throttle, steer, boost, ticks) {
  const t = { x: t0.x, y: t0.y, a: t0.angle };
  let boostLeft = t0.boosting ? Math.max(1, t0.boostCooldown - 90) : 0;
  if (boost && t0.boostCooldown === 0) boostLeft = 10;
  const path = new Float64Array(ticks * 2);
  for (let k = 0; k < ticks; k++) {
    t.a += steer * TURN;
    const sp = throttle * (throttle < 0 ? 0.6 : 1) * SPEED * (boostLeft > 0 ? 2.1 : 1);
    t.x += Math.cos(t.a) * sp;
    t.y += Math.sin(t.a) * sp;
    resolve(walls, t);
    if (boostLeft > 0) boostLeft--;
    path[2 * k] = t.x; path[2 * k + 1] = t.y;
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

// 所有可反弹的面：{ v: 竖直面?, c: 坐标, lo, hi, side: 子弹从哪一侧来 }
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

// —— 对手建模 ——
// 平滑速度：最近 6 tick 的净位移 / 6。对手来回抖（净位移远小于路程）时只信净位移。
function enemyVel(e, hist) {
  const n = hist.length / 2;
  if (n < 4) return { vx: e.vx, vy: e.vy, jitter: false };
  const k = Math.min(6, n - 1);
  const x0 = hist[2 * (n - 1 - k)], y0 = hist[2 * (n - 1 - k) + 1];
  let path = 0;
  for (let i = n - k; i < n; i++) path += Math.hypot(hist[2 * i] - hist[2 * i - 2], hist[2 * i + 1] - hist[2 * i - 1]);
  const net = Math.hypot(e.x - x0, e.y - y0);
  const avx = (e.x - x0) / k, avy = (e.y - y0) / k;
  if (path > 6 && net < path * 0.6) return { vx: avx, vy: avy, jitter: true };
  return { vx: e.vx * 0.7 + avx * 0.3, vy: e.vy * 0.7 + avy * 0.3, jitter: false };
}

// 对手接下来可能的机动：9 种保持动作 + "照现在这样继续"（权重高）+ 冲刺。
// 对手来回抖时，"继续"换成按平滑速度缓慢漂移。
function enemyTrajs(walls, e, est) {
  const list = [];
  for (const th of [1, 0, -1]) for (const st of [-1, 0, 1]) list.push({ th, st, boost: false, w: 1 });
  if (!est.jitter) list.push({ th: est.th, st: est.st, boost: false, w: 3 });
  if (e.boostCooldown === 0) list.push({ th: 1, st: est.st, boost: true, w: 0.6 });
  let tw = 0, minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
  for (const m of list) m.p = simTank(walls, e, m.th, m.st, m.boost, EH).path;
  if (est.jitter) {
    const p = new Float64Array(EH * 2), t = { x: e.x, y: e.y };
    for (let k = 0; k < EH; k++) { t.x += est.vx; t.y += est.vy; resolve(walls, t); p[2 * k] = t.x; p[2 * k + 1] = t.y; }
    list.push({ p, w: 2 });
  }
  for (const m of list) {
    tw += m.w;
    for (let i = 0; i < m.p.length; i += 2) {
      const x = m.p[i], y = m.p[i + 1];
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
  }
  return { list, tw, minx: minx - 22, maxx: maxx + 22, miny: miny - 22, maxy: maxy + 22 };
}

// 飞得越久越难打中（对手有时间变招），远距离命中按比例打折
const decay = (k) => (k <= 10 ? 1 : Math.max(0.2, 1 - (k - 10) * 0.035));

// 按引擎规则模拟一发子弹：返回能命中的机动权重比例（按飞行时间打折）；反弹后可能打到自己则返回 -1
function evalShot(walls, ox, oy, a, T, myPath, off) {
  const ca = Math.cos(a), sa = Math.sin(a);
  let x = ox + ca * MUZZLE, y = oy + sa * MUZZLE;
  if (blocked(walls, x, y)) return -1;
  let vx = ca * BSPD, vy = sa * BSPD, bn = 1, bounced = false, life = 70;
  const L = T.list, hit = new Uint8Array(L.length);
  let got = 0, raw = 0;
  for (let k = 0; k + off < EH; k++) {
    if (--life <= 0) break;
    let dead = false;
    for (let s = 0; s < 2; s++) {
      const nx = x + vx / 2, ny = y + vy / 2;
      if (blocked(walls, nx, ny)) {
        if (bn > 0) {
          let fx = blocked(walls, nx, y), fy = blocked(walls, x, ny);
          if (!fx && !fy) fx = fy = true;
          if (fx) vx = -vx;
          if (fy) vy = -vy;
          bn = 0; bounced = true;
        } else dead = true;
        break;
      }
      x = nx; y = ny;
      const ki = 2 * (k + off);
      if (x > T.minx && x < T.maxx && y > T.miny && y < T.maxy) {
        for (let j = 0; j < L.length; j++) {
          if (hit[j]) continue;
          const dx = L[j].p[ki] - x, dy = L[j].p[ki + 1] - y;
          if (dx * dx + dy * dy < 21 * 21) { hit[j] = 1; got += L[j].w * decay(k); raw += L[j].w; }
        }
      }
      if (bounced && myPath) {
        const mk = Math.min(k + off, myPath.length / 2 - 1);
        const dx = myPath[2 * mk] - x, dy = myPath[2 * mk + 1] - y;
        if (dx * dx + dy * dy < 34 * 34 && raw < T.tw * 0.85) return -1;
      }
    }
    if (dead) break;
  }
  return got / T.tw;
}

function lead(me, e, v, len) {
  const t = Math.max(0, (len - MUZZLE) / BSPD);
  return { x: clamp(e.x + v.vx * t, R, W - R), y: clamp(e.y + v.vy * t, R, H - R) };
}

// 解析解：直射拦截点，或经一面墙反弹一次的弹道（用来提前转炮塔）
function aimSolution(s, walls, memory, v) {
  const me = s.me, e = s.enemy;
  let T = { x: e.x, y: e.y };
  for (let i = 0; i < 5; i++) T = lead(me, e, v, Math.hypot(T.x - me.x, T.y - me.y));
  if (clearPath(walls, me.x, me.y, T.x, T.y, 3) && clearPath(walls, me.x, me.y, e.x, e.y, 3)) {
    return { angle: Math.atan2(T.y - me.y, T.x - me.x), len: Math.hypot(T.x - me.x, T.y - me.y), kind: 'direct' };
  }
  memory.faces = memory.faces || faces(walls);
  let best = null;
  for (const f of memory.faces) {
    let len = Math.hypot(e.x - me.x, e.y - me.y), sol = null;
    for (let it = 0; it < 3; it++) {
      const P = lead(me, e, v, len);
      const c = f.c + f.side * 5;
      const gs = f.v ? me.x - c : me.y - c, ts = f.v ? P.x - c : P.y - c;
      if (gs * f.side <= 0 || ts * f.side <= 0) { sol = null; break; }
      let bx, by;
      if (f.v) { const mx = 2 * c - P.x; const u = (c - me.x) / (mx - me.x); bx = c; by = me.y + (P.y - me.y) * u; if (by < f.lo + 3 || by > f.hi - 3) { sol = null; break; } }
      else { const my = 2 * c - P.y; const u = (c - me.y) / (my - me.y); by = c; bx = me.x + (P.x - me.x) * u; if (bx < f.lo + 3 || bx > f.hi - 3) { sol = null; break; } }
      len = Math.hypot(bx - me.x, by - me.y) + Math.hypot(P.x - bx, P.y - by);
      sol = { bx, by, P, len };
    }
    if (!sol || sol.len > 900) continue;
    if (!clearPath(walls, me.x, me.y, sol.bx, sol.by, 2) || !clearPath(walls, sol.bx, sol.by, sol.P.x, sol.P.y, 2)) continue;
    if (!best || sol.len < best.len) best = { angle: Math.atan2(sol.by - me.y, sol.bx - me.x), len: sol.len, kind: 'bank' };
  }
  return best;
}

// —— 导航场：20px 粗网格，可通行 = 离墙和边界至少 R+2；从"目标格"做多源 BFS ——
const NC = 20, NW = Math.ceil(W / NC), NH = Math.ceil(H / NC);
function passGrid(walls) {
  const g = new Uint8Array(NW * NH), m = R + 2;
  for (let j = 0; j < NH; j++) for (let i = 0; i < NW; i++) {
    const x = i * NC + NC / 2, y = j * NC + NC / 2;
    let ok = x >= m && y >= m && x <= W - m && y <= H - m;
    for (let k = 0; ok && k < walls.length; k++) {
      const w = walls[k];
      if (x > w.x - m && x < w.x + w.w + m && y > w.y - m && y < w.y + w.h + m) ok = false;
    }
    g[j * NW + i] = ok ? 1 : 0;
  }
  return g;
}
function navField(walls, pass, ex, ey, band, wantLos) {
  const dist = new Int16Array(NW * NH).fill(-1), q = new Int32Array(NW * NH);
  let t = 0;
  for (let c = 0; c < NW * NH; c++) {
    if (!pass[c]) continue;
    const x = (c % NW) * NC + NC / 2, y = ((c / NW) | 0) * NC + NC / 2;
    const d = Math.hypot(ex - x, ey - y);
    if (d < band[0] - 20 || d > band[1] + 20) continue;
    if (clearPath(walls, x, y, ex, ey, 6) !== wantLos) continue;
    dist[c] = 0; q[t++] = c;
  }
  if (!t) return null;
  let h = 0;
  while (h < t) {
    const c = q[h++], i = c % NW, j = (c / NW) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= NW || nj >= NH) continue;
      const n = nj * NW + ni;
      if (!pass[n] || dist[n] >= 0) continue;
      if (di && dj && (!pass[j * NW + ni] || !pass[nj * NW + i])) continue; // 不切墙角
      dist[n] = dist[c] + 1; q[t++] = n;
    }
  }
  return dist;
}

function act(s, memory) {
  const me = s.me, e = s.enemy, walls = s.walls;
  if (!me.alive) return null;
  if (memory.grid === undefined) memory.grid = buildGrid(walls);
  G = memory.grid;

  // —— 观测历史：对手位置、车身角，补给刷新倒计时 ——
  const hist = memory.eh || (memory.eh = []);
  hist.push(e.x, e.y);
  if (hist.length > 24) hist.splice(0, 2);
  const ev = enemyVel(e, hist);
  const estSt = memory.pea == null ? 0 : clamp(wrap(e.angle - memory.pea) / TURN, -1, 1);
  memory.pea = e.angle;
  const fwd = e.vx * Math.cos(e.angle) + e.vy * Math.sin(e.angle);
  const estTh = ev.jitter ? 0 : clamp(fwd >= 0 ? fwd / SPEED : fwd / (SPEED * 0.6), -1, 1);
  if (memory.pkNext == null) memory.pkNext = 120;
  if (s.pickups.length) memory.pkNext = s.tick;
  else if (memory.pkWas) memory.pkNext = s.tick + 200;
  memory.pkWas = s.pickups.length > 0;

  // —— 战术目标 ——
  const hpDiff = me.hp - e.hp, timeLeft = s.maxTicks - s.tick;
  let band = [180, 290], wantLos = me.gunCooldown <= 6;
  if (!e.alive) { band = [0, 2000]; wantLos = false; }
  else if (hpDiff >= 18 && timeLeft < 520) { band = [380, 1200]; wantLos = false; }
  else if (hpDiff >= 36) { band = [240, 400]; }
  else if (hpDiff <= -18) { band = [110, 210]; wantLos = true; }
  else if (ev.jitter) { band = [90, 200]; wantLos = true; }

  // 补给：自己回血 + 不让对手回血
  const pk = s.pickups[0];
  const gainMe = Math.min(25, 100 - me.hp), deny = e.alive ? Math.min(25, 100 - e.hp) : 0;
  const value = gainMe + deny * 0.8;
  let pkW = 0, pkR = 0;
  if (value > 0) {
    if (pk) pkW = value * 0.05;
    else {
      const r = memory.pkNext - s.tick;
      if (r < 80) { pkW = value * 0.03; pkR = Math.max(40, r * SPEED - 20); }
    }
  }
  const ex = e.x + ev.vx * 6, ey = e.y + ev.vy * 6;
  // 导航场：只在"想打却长时间没有视线"时启用（对手躲在墙后），平时的走位不受影响
  if (!memory.pass) memory.pass = passGrid(walls);
  memory.noLos = e.alive && !clearPath(walls, me.x, me.y, e.x, e.y, 6) ? (memory.noLos || 0) + 1 : 0;
  const stuck = wantLos && memory.noLos > 90;
  if (stuck && (!memory.nav || s.tick - memory.navT >= 4 || memory.navLos !== wantLos)) {
    memory.nav = navField(walls, memory.pass, ex, ey, band, wantLos);
    memory.navT = s.tick; memory.navLos = wantLos;
  }
  const nav = stuck ? memory.nav : null;
  const navAt = (x, y) => {
    const i = clamp((x / NC) | 0, 0, NW - 1), j = clamp((y / NC) | 0, 0, NH - 1);
    const d = nav[j * NW + i];
    return d < 0 ? 40 : d;
  };
  const navHere = nav ? navAt(me.x, me.y) : 0;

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
    if (pkW) sc -= Math.max(0, Math.hypot(500 - x, 320 - y) - pkR) * pkW;
    // 离目标区还远时，沿导航场的下降方向走（能绕过挡住视线的墙）
    if (navHere > 1) sc -= navAt(x, y) * 6;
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
        const r = simTank(walls, me, throttle, steer, boost, HZ);
        const dg = danger(r.path, trajs);
        const mid = HZ / 2;
        let sc = strat(r.x, r.y, r.a) * 0.7 + strat(r.path[2 * mid], r.path[2 * mid + 1], r.a) * 0.3;
        sc -= dg * 90;
        if (boost) sc -= 14;
        if (memory.last && memory.last[0] === throttle && memory.last[1] === steer) sc += 3;
        if (!best || sc > best.sc) best = { sc, throttle, steer, boost, path: r.path };
      }
    }
  }
  memory.last = [best.throttle, best.steer];

  // —— 瞄准与开火 ——
  let aim = Math.atan2(e.y - me.y, e.x - me.x), fire = false;
  if (e.alive) {
    const sol = aimSolution(s, walls, memory, ev);
    if (sol) aim = sol.angle;
    const gcd = me.gunCooldown;
    if (gcd <= 4) {
      const T = enemyTrajs(walls, e, { th: estTh, st: estSt, jitter: ev.jitter, vx: ev.vx, vy: ev.vy });
      const myPath = best.path;
      if (gcd === 0) {
        // 这一 tick 炮塔能转到 ±0.26 内任意角度，然后从移动后的位置开火
        const ox = myPath[0], oy = myPath[1];
        const N = 26, ps = new Float64Array(2 * N + 1);
        for (let i = -N; i <= N; i++) ps[i + N] = evalShot(walls, ox, oy, me.turret + i * 0.01, T, myPath, 0);
        let bi = -1, bv = -1;
        for (let i = 0; i <= 2 * N; i++) {
          if (ps[i] < 0) continue;
          const sm = ps[i] * 0.6 + (Math.max(0, ps[i - 1] ?? 0) + Math.max(0, ps[i + 1] ?? 0)) * 0.2;
          if (sm > bv) { bv = sm; bi = i; }
        }
        if (bi >= 0 && ps[bi] >= FIRE_P) { aim = me.turret + (bi - N) * 0.01; fire = true; }
        memory.dbg = { p: bi >= 0 ? +ps[bi].toFixed(2) : -1, sol: sol?.kind || '' };
      }
      if (!fire) {
        // 炮还在冷却（或这一 tick 没好角度）：在全向粗搜最好的角度，提前把炮塔转过去
        // 第 off 个 tick 开火：子弹从"再走 off+1 步"后的位置出膛，对手轨迹从下标 off 对齐
        const off = Math.max(1, gcd);
        const ok = Math.min(off, myPath.length / 2 - 1);
        const ox = myPath[2 * ok], oy = myPath[2 * ok + 1];
        let ba = null, bp = 0.12;
        for (let a = -Math.PI; a < Math.PI; a += 0.03) {
          const p = evalShot(walls, ox, oy, a, T, myPath, off);
          if (p > bp + 0.02) { bp = p; ba = a; }
          else if (ba !== null && p >= bp - 0.02 && Math.abs(wrap(a - me.turret)) < Math.abs(wrap(ba - me.turret))) ba = a; // 差不多好时选炮塔少转的
        }
        if (ba !== null) aim = ba;
      }
    }
  }
  return { throttle: best.throttle, steer: best.steer, boost: best.boost, aim, fire };
}
