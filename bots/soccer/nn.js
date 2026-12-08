// 神经网络超级机器人 · 机甲足球
// 在 Opus 5.5 前向推演模型基础上加入 10→8→9 策略网络，实时调节进攻/防守/传射/冲刺 9 个核心评估旋钮；全零权重时与 Opus 5.5 完全一致。
const NET = {"ni":10,"nh":8,"no":9,"w1":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"b1":[0,0,0,0,0,0,0,0],"w2":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],"b2":[0,0,0,0,0,0,0,0,0]};
const KNOB = new Float64Array(9);
function policy(f){ if(!NET){ KNOB.fill(0); return; } const {ni,nh,no,w1,b1,w2,b2}=NET, h=new Float64Array(nh); for(let j=0;j<nh;j++){ let a=b1[j]; for(let i=0;i<ni;i++) a+=w1[j*ni+i]*f[i]; h[j]=Math.tanh(a); } for(let k=0;k<no;k++){ let a=b2[k]; for(let j=0;j<nh;j++) a+=w2[k*nh+j]*h[j]; KNOB[k]=Math.tanh(a); } }
// Opus 5.5 · 机甲足球（前向模型 + 策略推演）
// 思路参考 CodinGame「Coders Strike Back / Fantastic Bits」顶尖 bot：先写出与裁判逐条一致的物理，
// 再在每个 tick 里把多套方案往后推演，挑结局最好的那套。
// 1. 物理：机甲惯性与冲刺、踢球结算（同时触球取平均）、机甲互推、带球碰撞、球的摩擦/反弹/进门，照搬规则。
// 2. 候选：能踢球时，先只算球路粗筛几十个方向（直射、借上下边墙反弹射门、传球、解围、轻推），
//    留下最好的几脚；不能踢时，枚举两台机甲的分工（抢球 / 守门 / 接应）和要不要冲刺。
// 3. 推演：每个候选往后模拟 48 tick，对手按"一人抢球射门、一人守门"的通用模型行动；
//    进球、失球直接计分，否则看球的位置、双方谁先碰到球、门前有没有人。
// 4. 计时：超过预算就停，用已经推演过的最好方案。暂停期间顺手预热。

const W = 1000, H = 600, GT = 210, GB = 390, PR = 16, BR = 9, PS = 5.5, ACC = 0.35, DM = 1.7, DT = 10, DCD = 90;
const REACH = 31, KP = 19, KCD = 8, FR = 0.986, BMAX = 24, WB = 0.82;
const HZ = 44, PN = 72, BUDGET = 7, HARD = 11;
let COARSE = false; // 推演内部用粗粒度射门搜索，省时间
let T0 = 0;
const GYS = [232, 266, 300, 334, 368];
const LAG = new Float64Array(80);
for (let k = 0; k < 80; k++) LAG[k] = 1.86 * (1 - Math.pow(0.65, k));
const PLAN_C = 0, PLAN_K = 1, PLAN_S = 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

// 球走一步；返回 1 = 我方进球（球进右门），-1 = 失球
function ballStep(b) {
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > BMAX) { b.vx *= BMAX / sp; b.vy *= BMAX / sp; }
  b.x += b.vx; b.y += b.vy; b.vx *= FR; b.vy *= FR;
  if (b.y < BR) { b.y = BR; b.vy = Math.abs(b.vy) * WB; }
  if (b.y > H - BR) { b.y = H - BR; b.vy = -Math.abs(b.vy) * WB; }
  const mouth = b.y > GT + BR * 0.5 && b.y < GB - BR * 0.5;
  let g = 0;
  if (b.x < BR) { if (mouth) { if (b.x < -BR) g = -1; } else { b.x = BR; b.vx = Math.abs(b.vx) * WB; } }
  if (b.x > W - BR) { if (mouth) { if (b.x > W + BR) g = 1; } else { b.x = W - BR; b.vx = -Math.abs(b.vx) * WB; } }
  if (b.x < 0 || b.x > W) b.y = clamp(b.y, GT + BR, GB - BR);
  return g;
}

// —— 球路 ——
function newPath() { return { x: new Float64Array(PN + 1), y: new Float64Array(PN + 1), n: PN, goal: 0 }; }
const TB = { x: 0, y: 0, vx: 0, vy: 0 };
function predict(x, y, vx, vy, P) {
  TB.x = x; TB.y = y; TB.vx = vx; TB.vy = vy;
  P.x[0] = x; P.y[0] = y; P.n = PN; P.goal = 0;
  for (let k = 1; k <= PN; k++) {
    const g = ballStep(TB);
    P.x[k] = TB.x; P.y[k] = TB.y;
    if (g) { P.n = k; P.goal = g; break; }
  }
  return P;
}

// 机甲最早第几 tick 能踢到球（第 k tick 移动完时，球还在 path[off+k-1]）
function reachK(p, P, off, slack) {
  const sp = PS * slack;
  const last = P.goal ? P.n - 1 : P.n;
  const lim = Math.min(64, last - off + 1);
  for (let k = 1; k <= lim; k++) {
    const i = off + k - 1;
    const dx = P.x[i] - p.x, dy = P.y[i] - p.y, d = Math.hypot(dx, dy);
    const need = d - (REACH - 2);
    if (need <= 0) return k;
    const va = (p.vx * dx + p.vy * dy) / d;
    let travel = sp * k - (sp - va) * LAG[k];
    if (p.dl > 0) travel += Math.min(p.dl, k) * sp * (DM - 1);
    if (travel >= need) return k;
  }
  return 99;
}

// —— 模拟状态 ——
function newState() {
  const mk = (dir) => ({ x: 0, y: 0, vx: 0, vy: 0, kcd: 0, dcd: 0, dl: 0, dir });
  return { b: { x: 0, y: 0, vx: 0, vy: 0 }, ps: [mk(1), mk(1), mk(-1), mk(-1)], P: newPath(), off: -1, est: 2 };
}
function copyState(d, s) {
  d.b.x = s.b.x; d.b.y = s.b.y; d.b.vx = s.b.vx; d.b.vy = s.b.vy;
  for (let i = 0; i < 4; i++) {
    const a = d.ps[i], b = s.ps[i];
    a.x = b.x; a.y = b.y; a.vx = b.vx; a.vy = b.vy; a.kcd = b.kcd; a.dcd = b.dcd; a.dl = b.dl;
  }
  d.off = -1; d.est = s.est;
}
function ensurePath(S) {
  if (S.off < 0 || (S.P.goal === 0 && S.off > PN - 64)) { predict(S.b.x, S.b.y, S.b.vx, S.b.vy, S.P); S.off = 0; }
}

const KB = [];
function step(S, cmd) {
  const b = S.b, ps = S.ps;
  let nk = 0;
  for (let i = 0; i < 4; i++) {
    const p = ps[i], c = cmd[i];
    let mx = c.mx, my = c.my;
    const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    if (c.dash && p.dcd === 0) { p.dl = DT; p.dcd = DCD; }
    const sp = p.dl > 0 ? PS * DM : PS;
    p.vx += (mx * sp - p.vx) * ACC; p.vy += (my * sp - p.vy) * ACC;
    p.x = clamp(p.x + p.vx, PR, W - PR); p.y = clamp(p.y + p.vy, PR, H - PR);
    if (p.kcd > 0) p.kcd--;
    if (p.dcd > 0) p.dcd--;
    if (p.dl > 0) p.dl--;
    if (c.ka !== null && p.kcd === 0) {
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d <= REACH) { KB[nk * 2] = d; KB[nk * 2 + 1] = i; nk++; }
    }
  }
  let touched = false;
  if (nk) {
    let d0 = Infinity;
    for (let k = 0; k < nk; k++) if (KB[k * 2] < d0) d0 = KB[k * 2];
    let vx = 0, vy = 0, n = 0;
    for (let k = 0; k < nk; k++) {
      if (KB[k * 2] - d0 >= 1.5) continue;
      const i = KB[k * 2 + 1], p = ps[i], c = cmd[i];
      vx += Math.cos(c.ka) * KP * c.kp + p.vx * 0.3;
      vy += Math.sin(c.ka) * KP * c.kp + p.vy * 0.3;
      p.kcd = KCD;
      n++;
    }
    b.vx = vx / n; b.vy = vy / n;
    touched = true;
  }
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const a = ps[i], q = ps[j];
      const dx = q.x - a.x, dy = q.y - a.y, d = Math.hypot(dx, dy);
      if (d < PR * 2 && d > 1e-6) {
        const push = (PR * 2 - d) / 2, ux = (dx / d) * push, uy = (dy / d) * push;
        a.x -= ux; a.y -= uy; q.x += ux; q.y += uy;
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    const p = ps[i];
    const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy);
    if (d < PR + BR && d > 1e-6) {
      const nx = dx / d, ny = dy / d;
      b.x = p.x + nx * (PR + BR); b.y = p.y + ny * (PR + BR);
      const vn = (p.vx - b.vx) * nx + (p.vy - b.vy) * ny;
      if (vn > 0) { b.vx += nx * vn * 1.2; b.vy += ny * vn * 1.2; }
      touched = true;
    }
  }
  const g = ballStep(b);
  if (touched) S.off = -1; else S.off++;
  return g;
}

// —— 行为模型（dir=1 我方向右攻，dir=-1 对方向左攻）——
function nearBall(S, p) { return Math.abs(S.b.x - p.x) < REACH + 14 && Math.abs(S.b.y - p.y) < REACH + 14; }

function baseKick(S, dir) {
  const b = S.b, gx = dir > 0 ? W + 10 : -10, o = dir > 0 ? 2 : 0;
  const A = S.ps[o], B = S.ps[o + 1];
  let best = 300, bc = -1;
  for (const gy of GYS) {
    const cl = Math.min(segDist(A.x, A.y, b.x, b.y, gx, gy), segDist(B.x, B.y, b.x, b.y, gx, gy)) - Math.abs(gy - 300) * 0.05;
    if (cl > bc) { bc = cl; best = gy; }
  }
  if ((dir > 0 ? b.x > 400 : b.x < 600) || bc > 40) return Math.atan2(best - b.y, gx - b.x);
  return Math.atan2((b.y < 300 ? 70 : 530) - b.y, (dir > 0 ? 640 : 360) - b.x);
}

// 最优射门：直射和借上下边墙反弹，选对方最晚才能碰到（或根本碰不到）的一脚
const SP = newPath();
function smartShot(S, p) {
  const b = S.b, dir = p.dir, gx = dir > 0 ? W + 12 : -12, o = dir > 0 ? 2 : 0;
  const vx0 = p.vx * 0.3, vy0 = p.vy * 0.3;
  let best = -1e9, ba = 0;
  const gstep = COARSE ? 49.2 : 24.6, mN = 3;
  for (let gy = GT + 16; gy <= GB - 16; gy += gstep) {
    for (let m = 0; m < mN; m++) {
      const ty = m === 0 ? gy : m === 1 ? -gy : 2 * H - gy;
      const a = Math.atan2(ty - b.y, gx - b.x);
      const P = predict(b.x, b.y, Math.cos(a) * KP + vx0, Math.sin(a) * KP + vy0, SP);
      if (P.goal !== dir) continue;
      const r = Math.min(reachK(S.ps[o], P, 0, 1), reachK(S.ps[o + 1], P, 0, 1));
      const sc = Math.min(r - P.n, 6) * 10 - P.n * 0.3;
      if (sc > best) { best = sc; ba = a; }
    }
  }
  return best > -1e9 && (best > -60 || (dir > 0 ? b.x > 500 : b.x < 500)) ? ba : baseKick(S, dir);
}

function chase(S, p, c) {
  const k = reachK(p, S.P, S.off, 1);
  let tx, ty;
  if (k >= 99) { tx = S.b.x; ty = S.b.y; } else { const i = S.off + k - 1; tx = S.P.x[i]; ty = S.P.y[i]; }
  c.mx = tx - p.dir * 7 - p.x; c.my = ty - p.y;
  c.dash = false; c.kp = 1;
  c.ka = p.kcd <= 1 && Math.hypot(S.b.x - p.x, S.b.y - p.y) <= 38 ? smartShot(S, p) : null;
}

function keep(S, p, c) {
  const b = S.b, P = S.P, off = S.off, dir = p.dir;
  const gx = dir > 0 ? 0 : W;
  c.dash = false; c.kp = 1;
  c.ka = p.kcd <= 1 && Math.hypot(b.x - p.x, b.y - p.y) <= 38 ? Math.atan2((b.y < 300 ? 60 : 540) - b.y, (dir > 0 ? 720 : 280) - b.x) : null;
  if (P.goal === -dir) {
    for (let k = 1; off + k - 1 < P.n; k++) {
      const i = off + k - 1;
      const d = Math.hypot(P.x[i] - p.x, P.y[i] - p.y) - (REACH - 8);
      if (d <= PS * (k - 0.6)) { c.mx = P.x[i] - p.x; c.my = P.y[i] - p.y; c.dash = p.dcd === 0 && d > 20; return; }
    }
    c.mx = gx + dir * 18 - p.x; c.my = clamp(P.y[P.n], GT + 10, GB - 10) - p.y; c.dash = p.dcd === 0;
    return;
  }
  const dx = b.x - gx, dy = b.y - 300, dl = Math.hypot(dx, dy) || 1;
  if (Math.abs(dx) < 180) {
    const o = dir > 0 ? 2 : 0;
    const mine = reachK(p, P, off, 1), theirs = Math.min(reachK(S.ps[o], P, off, 1), reachK(S.ps[o + 1], P, off, 1));
    if (mine <= theirs + 1) { const ka = c.ka; chase(S, p, c); c.ka = ka; return; }
  }
  const st = Math.min(70, dl * 0.3);
  let tx = gx + (dx / dl) * st;
  tx = dir > 0 ? Math.max(22, tx) : Math.min(W - 22, tx);
  const ty = clamp(300 + (dy / dl) * st, GT + 4, GB - 4);
  c.mx = tx - p.x; c.my = ty - p.y;
  if (Math.abs(c.mx) + Math.abs(c.my) < 8) { c.mx *= 0.15; c.my *= 0.15; }
}

function support(S, p, c) {
  const b = S.b, dir = p.dir;
  const tx = dir > 0 ? clamp(b.x - 170, 260, 760) : clamp(b.x + 170, 240, 740);
  const ty = b.y < 300 ? Math.min(H - 80, b.y + 170) : Math.max(80, b.y - 170);
  c.mx = tx - p.x; c.my = ty - p.y;
  c.dash = false; c.kp = 1;
  c.ka = p.kcd <= 1 && Math.hypot(b.x - p.x, b.y - p.y) <= 38 ? smartShot(S, p) : null;
}

function myCmd(S, i, plan, c) {
  const p = S.ps[i];
  if (plan === PLAN_C) chase(S, p, c);
  else if (plan === PLAN_K) keep(S, p, c);
  else support(S, p, c);
}

// 对手：离球近的抢球射门（冲刺追远球），另一台守门
function enemyCmds(S, cmd) {
  const b = S.b, e0 = S.ps[2], e1 = S.ps[3];
  const d0 = Math.hypot(b.x - e0.x, b.y - e0.y), d1 = Math.hypot(b.x - e1.x, b.y - e1.y);
  let st = d0 <= d1 ? 2 : 3;
  if (Math.abs(d0 - d1) < 50) st = S.est;
  S.est = st;
  const ps = S.ps[st], dd = st === 2 ? d0 : d1;
  chase(S, ps, cmd[st]);
  cmd[st].dash = ps.dcd === 0 && dd > 160 && dd < 420;
  keep(S, S.ps[5 - st], cmd[5 - st]);
}

// —— 局面评估 ——
const EP = newPath();
function evalEnd(S) {
  const b = S.b, P = predict(b.x, b.y, b.vx, b.vy, EP);
  let rm = 99, re = 99;
  for (let i = 0; i < 2; i++) rm = Math.min(rm, reachK(S.ps[i], P, 0, 1));
  for (let i = 2; i < 4; i++) re = Math.min(re, reachK(S.ps[i], P, 0, 1));
  let v = b.x * (2.2 * (1 + 0.6 * KNOB[0])) + clamp(re - rm, -20, 20) * (35 * (1 + 0.6 * KNOB[1]));
  if (re < rm) {
    const k = Math.min(re, P.n), gd = Math.hypot(P.x[k], P.y[k] - 300);
    v -= Math.max(0, 520 - gd) * (3 * (1 + 0.6 * KNOB[2]));
  } else if (rm < 99) {
    const k = Math.min(rm, P.n), gd = Math.hypot(W - P.x[k], P.y[k] - 300);
    v += Math.max(0, 520 - gd) * (2 * (1 + 0.6 * KNOB[3]));
  }
  if (P.goal === 1 && re >= P.n - 1) v += 7000;
  if (P.goal === -1 && rm >= P.n - 1) v -= 7000;
  let cover = Infinity;
  for (let i = 0; i < 2; i++) {
    const p = S.ps[i];
    if (p.x < b.x) cover = Math.min(cover, segDist(p.x, p.y, 0, 300, b.x, b.y));
  }
  const back = 1 - b.x / W;
  v -= (cover === Infinity ? 200 + 300 * back : Math.min(cover, 200) * 0.8 * back) * (1 + 0.6 * KNOB[4]);
  return v;
}

// —— 推演 ——
const R = newState();
const CMD = [0, 1, 2, 3].map(() => ({ mx: 0, my: 0, dash: false, ka: null, kp: 1 }));
function rollout(S0, plan0, plan1, first, rec) {
  copyState(R, S0);
  COARSE = true;
  const v = rolloutInner(plan0, plan1, first, rec);
  COARSE = false;
  return v;
}
function rolloutInner(plan0, plan1, first, rec) {
  for (let t = 1; t <= HZ; t++) {
    ensurePath(R);
    myCmd(R, 0, plan0, CMD[0]);
    myCmd(R, 1, plan1, CMD[1]);
    if (CMD[0].ka !== null && CMD[1].ka !== null) {
      const b = R.b;
      if (Math.hypot(b.x - R.ps[0].x, b.y - R.ps[0].y) <= Math.hypot(b.x - R.ps[1].x, b.y - R.ps[1].y)) CMD[1].ka = null; else CMD[0].ka = null;
    }
    if (t === 1) {
      if (first.kicker >= 0) {
        CMD[first.kicker].ka = first.ka; CMD[first.kicker].kp = first.kp;
        CMD[1 - first.kicker].ka = null;
      } else if (first.noKick) { CMD[0].ka = null; CMD[1].ka = null; }
      if (first.dash0) CMD[0].dash = true;
      if (first.dash1) CMD[1].dash = true;
      if (rec) for (let i = 0; i < 2; i++) rec[i] = { mx: CMD[i].mx, my: CMD[i].my, dash: CMD[i].dash, ka: CMD[i].ka, kp: CMD[i].kp };
    }
    enemyCmds(R, CMD);
    const g = step(R, CMD);
    if (g) return g > 0 ? 20000 - t * 40 : -20000 + t * 40;
    if (Date.now() - T0 > HARD) return null;
  }
  return evalEnd(R);
}

// 只看球路的快速踢球评估，用来粗筛
const QP = newPath();
function quickKick(S, i, vx0, vy0, a, pw) {
  const b = S.b;
  const P = predict(b.x, b.y, Math.cos(a) * KP * pw + vx0 * 0.3, Math.sin(a) * KP * pw + vy0 * 0.3, QP);
  if (P.goal === -1) return -1e5;
  const ke = Math.min(reachK(S.ps[2], P, 0, 1.05), reachK(S.ps[3], P, 0, 1.05));
  if (P.goal === 1) {
    const m = ke - P.n;
    if (m >= 0) return 1e5 - P.n * 10;
    if (m > -5) return 6000 + m * 700;
  }
  const km = reachK(S.ps[1 - i], P, 0, 1);
  const first = Math.min(ke, km);
  const k = first >= 99 ? P.n : Math.min(first, P.n);
  const bx = P.x[k], by = P.y[k];
  const mid = 1 - Math.abs(by - 300) / 300;
  if (km < ke - 2) return 2000 * (1 + 0.5 * KNOB[5]) + bx * 1.2 + mid * 60;
  let v = bx * 0.8 - (ke >= 99 ? 0 : 400) + Math.min(ke, 50) * 4;
  if (bx < 260) v -= (260 - bx) * (3 * (1 + 0.6 * KNOB[6])) * (0.5 + mid);
  return v;
}

const S0 = newState();
const TMP = { mx: 0, my: 0, dash: false, ka: null, kp: 1 };

function act(s, memory) {
  const t0 = Date.now();
  T0 = t0;
  const me = s.me, en = s.enemy, b = s.ball;
  const dm = Math.min(Math.hypot(b.x - me[0].x, b.y - me[0].y), Math.hypot(b.x - me[1].x, b.y - me[1].y));
  const de = Math.min(Math.hypot(b.x - en[0].x, b.y - en[0].y), Math.hypot(b.x - en[1].x, b.y - en[1].y));
  policy([b.x/500-1, b.y/300-1, b.vx/20, b.vy/20, ((s.score?.[0]||0)-(s.score?.[1]||0))/3, 1-s.tick/(s.maxTicks||2400), (me[0].x+me[1].x)/1000-1, (en[0].x+en[1].x)/1000-1, (me[0].dashCooldown===0?0.5:0)+(me[1].dashCooldown===0?0.5:0), (dm-de)/500]);

  // 记录对手冲刺（速度明显超过常速 = 正在冲刺）
  memory.ed = memory.ed || [-999, -999];
  for (let j = 0; j < 2; j++) {
    const v = Math.hypot(en[j].vx, en[j].vy);
    if (v > PS * 1.08 && s.tick - memory.ed[j] > 12) memory.ed[j] = s.tick;
  }

  S0.b.x = b.x; S0.b.y = b.y; S0.b.vx = b.vx; S0.b.vy = b.vy;
  for (let i = 0; i < 2; i++) {
    const p = S0.ps[i], o = me[i];
    p.x = o.x; p.y = o.y; p.vx = o.vx; p.vy = o.vy; p.kcd = o.kickCooldown; p.dcd = o.dashCooldown; p.dl = Math.max(0, o.dashCooldown - 80);
  }
  for (let j = 0; j < 2; j++) {
    const p = S0.ps[2 + j], o = en[j], since = s.tick - memory.ed[j];
    p.x = o.x; p.y = o.y; p.vx = o.vx; p.vy = o.vy; p.kcd = 0; p.dcd = Math.max(0, DCD - since); p.dl = Math.max(0, DT - since);
  }
  {
    const d0 = Math.hypot(b.x - en[0].x, b.y - en[0].y), d1 = Math.hypot(b.x - en[1].x, b.y - en[1].y);
    let st = d0 <= d1 ? 2 : 3;
    if (memory.est && Math.abs(d0 - d1) < 50) st = memory.est;
    memory.est = st;
    S0.est = st;
  }
  S0.off = -1;
  ensurePath(S0);

  if (s.paused > 0) {
    // 暂停时动作无效：拿来预热 JIT
    let n = 0;
    while (Date.now() - t0 < 6 && n < 40) { rollout(S0, n % 3, (n + 1) % 3, { kicker: -1 }, null); n++; }
    memory.plan = null;
    return me.map(() => ({ move: { x: 0, y: 0 } }));
  }

  // —— 生成候选 ——
  const cands = [];
  const kickers = [];
  for (let i = 0; i < 2; i++) {
    const p = S0.ps[i];
    if (p.kcd > 1) continue;
    chase(S0, p, TMP);
    let mx = TMP.mx, my = TMP.my;
    const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    const sp = p.dl > 0 ? PS * DM : PS;
    const nvx = p.vx + (mx * sp - p.vx) * ACC, nvy = p.vy + (my * sp - p.vy) * ACC;
    const nx = clamp(p.x + nvx, PR, W - PR), ny = clamp(p.y + nvy, PR, H - PR);
    if (Math.hypot(b.x - nx, b.y - ny) <= REACH - 0.5) kickers.push({ i, nvx, nvy });
  }
  for (const kk of kickers) {
    const opts = [];
    const add = (a, pw) => opts.push({ a, pw, v: quickKick(S0, kk.i, kk.nvx, kk.nvy, a, pw) });
    for (let gy = GT + 14; gy <= GB - 14; gy += 19) {
      add(Math.atan2(gy - b.y, 1012 - b.x), 1);
      add(Math.atan2(-gy - b.y, 1012 - b.x), 1);
      add(Math.atan2(2 * H - gy - b.y, 1012 - b.x), 1);
    }
    for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2 - Math.PI; add(a, 1); add(a, 0.5); }
    opts.sort((x, y) => y.v - x.v);
    const pick = [];
    for (const o of opts) {
      if (pick.length >= 6) break;
      if (pick.some((q) => Math.abs(q.a - o.a) < 0.05 && q.pw === o.pw)) continue;
      pick.push(o);
    }
    pick.push({ a: smartShot(S0, S0.ps[kk.i]), pw: 1 });
    for (const o of pick) {
      for (const other of [PLAN_K, PLAN_S, PLAN_C]) {
        const plans = kk.i === 0 ? [PLAN_C, other] : [other, PLAN_C];
        cands.push({ plans, first: { kicker: kk.i, ka: o.a, kp: o.pw }, pri: o.v });
      }
    }
    for (const other of [PLAN_K, PLAN_S]) {
      const plans = kk.i === 0 ? [PLAN_C, other] : [other, PLAN_C];
      cands.push({ plans, first: { kicker: -1, noKick: true }, pri: -50 });
    }
  }
  const combos = [[PLAN_C, PLAN_K], [PLAN_K, PLAN_C], [PLAN_C, PLAN_S], [PLAN_S, PLAN_C], [PLAN_C, PLAN_C]];
  for (const plans of combos) {
    const dashOpts = [[false, false]];
    for (let i = 0; i < 2; i++) {
      if (plans[i] !== PLAN_C || S0.ps[i].dcd > 0) continue;
      const d = Math.hypot(b.x - me[i].x, b.y - me[i].y);
      if (d > 50) dashOpts.push(i === 0 ? [true, false] : [false, true]);
    }
    for (const [d0, d1] of dashOpts) cands.push({ plans, first: { kicker: -1, dash0: d0, dash1: d1 }, pri: d0 || d1 ? -200 : -100 });
  }
  // 上一 tick 的分工优先推演，保证超时也有稳定的选择
  const prev = memory.plan;
  for (const c of cands) if (prev && c.plans[0] === prev[0] && c.plans[1] === prev[1]) c.pri += 1e6;
  cands.sort((x, y) => y.pri - x.pri);

  let best = null;
  for (const c of cands) {
    if (best && Date.now() - t0 > BUDGET) break;
    const rec = [null, null];
    let v = rollout(S0, c.plans[0], c.plans[1], c.first, rec);
    if (v === null) { if (!best && rec[0]) best = { v: -1e9, c, rec }; break; }
    if (prev && c.plans[0] === prev[0] && c.plans[1] === prev[1]) v += 150 * (1 + 0.8 * KNOB[7]); if (c.first.dash0 || c.first.dash1) v += 80 * KNOB[8];
    if (!best || v > best.v) best = { v, c, rec };
  }
  if (!best) { const r = [null, null]; rollout(S0, PLAN_C, PLAN_K, { kicker: -1 }, r); best = { v: 0, c: { plans: [PLAN_C, PLAN_K], first: {} }, rec: r }; }
  memory.plan = best.c.plans;
  memory.dbg = { v: Math.round(best.v), plans: best.c.plans.join(''), first: best.c.first, n: cands.length, kickers: kickers.map((k) => k.i), ms: Date.now() - t0 };
  return best.rec.map((r) => ({
    move: { x: r.mx, y: r.my },
    kick: r.ka === null ? undefined : { angle: r.ka, power: r.kp },
    dash: r.dash,
  }));
}
