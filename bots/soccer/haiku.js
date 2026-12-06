// Haiku 5.5 · 机甲足球
// 核心思路：
// 1. 用与引擎一致的物理前推球路（摩擦、墙面反弹、门口判定），算出每台机甲最快能拦到球的时刻；
//    谁先到谁当前锋，换人有滞后，避免两人来回抢位。
// 2. 能踢到球时，枚举 81 个方向 × 2 档力度，每个方向都前推一遍球路再打分：
//    直接进对方球门最优；其次是射门（看对方能否在途中截住）；再次是传给跑到空档的队友；
//    其余按推进距离打分，惩罚会被对方截走或会飞向己方球门的踢法。
// 3. 无球队友：球在对方半场时去空档接应；球在己方半场时回防，站在球与己方球门之间，
//    球朝己门来时抢先拦截并踢到边路解围。
// 4. 只有远距离追球时才冲刺；全部计算都是固定次数的循环，单次调用通常只需 1–2 毫秒。

const W = 1000, H = 600, GT = 210, GB = 390;
const PR = 16, BR = 9, REACH = 31, PSPD = 5.5, FRIC = 0.986, BMAX = 24, WB = 0.82;
const KV = 19, PAS = 0.3;
const TM = 48; // 前推步数上限

const BX = new Float64Array(TM + 1), BY = new Float64Array(TM + 1);
const KX = new Float64Array(TM + 1), KY = new Float64Array(TM + 1);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// 前推球路（与引擎同样的顺序：限速、移动、摩擦、墙面、门口）。结果写入 xs/ys。
// 返回 { n: 有效步数, goal: 1 进对方门 / -1 进己方门 / 0 没进 }
function roll(xs, ys, x, y, vx, vy) {
  let goal = 0, n = TM;
  for (let t = 1; t <= TM; t++) {
    const sp = Math.hypot(vx, vy);
    if (sp > BMAX) { vx *= BMAX / sp; vy *= BMAX / sp; }
    x += vx; y += vy; vx *= FRIC; vy *= FRIC;
    if (y < BR) { y = BR; vy = Math.abs(vy) * WB; }
    else if (y > H - BR) { y = H - BR; vy = -Math.abs(vy) * WB; }
    const mouth = y > GT + BR * 0.5 && y < GB - BR * 0.5;
    if (x < BR) {
      if (mouth) { if (x < -BR) goal = -1; }
      else { x = BR; vx = Math.abs(vx) * WB; }
    } else if (x > W - BR) {
      if (mouth) { if (x > W + BR) goal = 1; }
      else { x = W - BR; vx = -Math.abs(vx) * WB; }
    }
    xs[t] = x; ys[t] = y;
    if (goal) { n = t; break; }
  }
  return { n, goal };
}

// 对手截球余量：对每个对手、每一步，球所在点与对手的距离 - 接触半径 - 对手能跑的距离。
// 负数表示对手有机会在球经过时碰到球。
function contest(en, xs, ys, n) {
  let m = 1e9;
  for (const e of en) {
    for (let t = 2; t <= n; t += 2) {
      const v = Math.hypot(e.x - xs[t], e.y - ys[t]) - (PR + BR) - PSPD * 0.9 * t;
      if (v < m) m = v;
    }
  }
  return m;
}

// 球路离某人最近的距离
function passDist(q, xs, ys, n) {
  let best = 1e9;
  for (let t = 1; t <= n; t++) {
    const d = Math.hypot(q.x - xs[t], q.y - ys[t]);
    if (d < best) best = d;
  }
  return best;
}

// 机甲拦到球的最快时刻（基于无人踢球的球路）
function intercept(p, N) {
  for (let k = 1; k <= N; k++) {
    if (Math.hypot(BX[k] - p.x, BY[k] - p.y) <= PSPD * k * 0.8 + 22) return { k, x: BX[k], y: BY[k] };
  }
  return { k: N + 1, x: BX[N], y: BY[N] };
}

// 在所有候选踢法里挑最好的一个
function bestKick(p, mate, en, b) {
  const cands = [];
  for (let i = 0; i < 24; i++) cands.push((i * Math.PI) / 12);
  for (const gy of [240, 265, 300, 335, 360]) cands.push(Math.atan2(gy - b.y, W - b.x));
  cands.push(Math.atan2(mate.y - b.y, mate.x - b.x));

  let best = { ang: 0, pow: 1, s: -1e9 };
  for (const pow of [1, 0.5]) {
    for (const ang of cands) {
      const vx = Math.cos(ang) * KV * pow + p.vx * PAS;
      const vy = Math.sin(ang) * KV * pow + p.vy * PAS;
      const r = roll(KX, KY, b.x, b.y, vx, vy);
      const endX = KX[r.n];
      let s;
      if (r.goal === 1) {
        const blk = contest(en, KX, KY, r.n);
        s = 900 + Math.min(blk, 80);
      } else if (r.goal === -1) {
        s = -1000;
      } else {
        const blk = contest(en, KX, KY, r.n);
        s = (endX - b.x) * 0.5;
        if (blk < 0) s += blk * 2;
        if (mate.x > b.x + 40 && passDist(mate, KX, KY, r.n) < 30) s += 220 + (mate.x - b.x) * 0.3;
        if (endX < 200) s -= 150;
      }
      if (s > best.s) best = { ang, pow, s };
    }
  }
  return best;
}

// 球不在边线/底线附近时才绕到球后方接近（贴边时绕不过去，会卡住）
function ballInside(q) {
  return q.x > 60 && q.x < 940 && q.y > 60 && q.y < 540;
}

function go(p, tx, ty, slow) {
  // 目标点夹在场内：球贴边时"站到球后方"的点可能在场外
  tx = clamp(tx, PR, W - PR); ty = clamp(ty, PR, H - PR);
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  if (d < 1e-6) return { x: 0, y: 0 };
  const m = Math.min(1, d / slow);
  return { x: (dx / d) * m, y: (dy / d) * m };
}

function act(state, memory) {
  const b = state.ball, me = state.me, en = state.enemy;
  if (state.paused > 0) return me.map(() => ({ move: { x: 0, y: 0 } }));

  // 无人踢球时的球路
  const N = roll(BX, BY, b.x, b.y, b.vx, b.vy).n;
  const ic = me.map((p) => intercept(p, N));
  const dist = me.map((p) => Math.hypot(b.x - p.x, b.y - p.y));

  // 当前锋：谁先拦到球；换人有滞后
  let s = ic[0].k <= ic[1].k ? 0 : 1;
  if (memory.s !== undefined && Math.abs(ic[0].k - ic[1].k) < 6) s = memory.s;
  memory.s = s;

  const out = [];
  for (let i = 0; i < 2; i++) {
    const p = me[i], mate = me[1 - i];
    const inReach = dist[i] <= REACH - 2;
    const canKick = inReach && p.kickCooldown === 0;
    let kick, tx, ty, slow = 30, dash = false;

    if (i === s) {
      // 前锋
      if (canKick) {
        const k = bestKick(p, mate, en, b);
        kick = { angle: k.ang, power: k.pow };
      }
      const ang = kick ? kick.angle : Math.atan2(300 - b.y, W - b.x);
      if (inReach) {
        // 贴着球从身后推：推的方向就是踢的方向（没踢时朝球门方向）
        tx = b.x - Math.cos(ang) * 6;
        ty = b.y - Math.sin(ang) * 6;
        slow = 12;
      } else {
        // 从球的后方（推的反方向）上前，碰到球时把它推向前方；对手贴着球时直接冲过去抢
        const off = ballInside(ic[i]) ? 22 : 0;
        const gd = Math.atan2(300 - ic[i].y, W - ic[i].x);
        tx = ic[i].x - Math.cos(gd) * off;
        ty = ic[i].y - Math.sin(gd) * off;
        dash = p.dashCooldown === 0 && dist[i] > 140;
      }
    } else {
      // 后卫 / 接应
      if (b.x < 420 && ic[i].x < 320 && dist[s] > 90) {
        // 球往己方门口来：去拦截，能踢到就解围
        const ang = Math.atan2(300 - ic[i].y, W - ic[i].x);
        const off = ballInside(ic[i]) ? 22 : 0;
        tx = ic[i].x - Math.cos(ang) * off; ty = ic[i].y - Math.sin(ang) * off;
        if (canKick) {
          const k = bestKick(p, mate, en, b);
          kick = { angle: k.ang, power: k.pow };
        }
        dash = p.dashCooldown === 0 && dist[i] > 140;
      } else if (b.x < 420) {
        // 站在球和己方球门之间
        const gx = 30, gy = 300;
        tx = clamp(gx + (b.x - gx) * 0.45, 40, 280);
        ty = clamp(gy + (b.y - gy) * 0.45, 200, 400);
      } else {
        // 球在进攻：到空档接应，别挡住前锋的线路
        tx = clamp(b.x + 150, 300, 860);
        ty = b.y < 300 ? 470 : 130;
      }
    }

    const m = go(p, tx, ty, slow);
    const act = { move: m };
    if (kick) act.kick = kick;
    if (dash) act.dash = true;
    out.push(act);
  }
  return out;
}
