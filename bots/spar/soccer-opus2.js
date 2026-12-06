// Opus 5.5 · 机甲足球
// 1. 能踢球时，对几十个方向（直射、借上下边墙反弹的射门、传球、解围）精确模拟球路，
//    并计算双方每台机甲最早哪一 tick 能碰到球，选价值最高的一脚。
// 2. 没有好的射门、对手也不逼抢时，不急着踢，绕到球后方带球推进，近了再射。
// 3. 前锋按"谁最早能截到球"分配；另一台在本方半场或有射门威胁时当门将，预判来球线路封堵，
//    否则在前锋斜后方接应。

const W = 1000, H = 600, GT = 210, GB = 390, PR = 16, BR = 9, PS = 5.5, REACH = 31, KP = 19;
const FR = 0.986, BMAX = 24, WB = 0.82;

function simBall(x, y, vx, vy, ticks) {
  const path = [];
  let goal = 0, goalTick = -1;
  for (let k = 1; k <= ticks; k++) {
    const sp = Math.hypot(vx, vy);
    if (sp > BMAX) { vx *= BMAX / sp; vy *= BMAX / sp; }
    x += vx; y += vy; vx *= FR; vy *= FR;
    if (y < BR) { y = BR; vy = Math.abs(vy) * WB; }
    if (y > H - BR) { y = H - BR; vy = -Math.abs(vy) * WB; }
    const mouth = y > GT + 4.5 && y < GB - 4.5;
    if (x < BR) { if (mouth) { if (x < -BR) { goal = -1; goalTick = k; path.push(x, y); break; } } else { x = BR; vx = Math.abs(vx) * WB; } }
    if (x > W - BR) { if (mouth) { if (x > W + BR) { goal = 1; goalTick = k; path.push(x, y); break; } } else { x = W - BR; vx = -Math.abs(vx) * WB; } }
    path.push(x, y);
    if (Math.abs(vx) + Math.abs(vy) < 0.08) { for (let j = k + 1; j <= ticks; j++) path.push(x, y); break; }
  }
  return { path, goal, goalTick };
}

function reachTick(p, path, maxK, slack) {
  const n = Math.min(maxK, path.length / 2);
  for (let k = 1; k <= n; k++) {
    const bx = path[2 * k - 2], by = path[2 * k - 1];
    const dx = bx - p.x, dy = by - p.y, dist = Math.hypot(dx, dy);
    const head = (p.vx * dx + p.vy * dy) / (dist || 1);
    if (dist - (REACH - 3) <= Math.max(0, PS * slack * (k - 1.4) + head * 1.2)) return k;
  }
  return Infinity;
}

function evalKick(s, kicker, mate, angle, power) {
  const b = s.ball;
  const vx = Math.cos(angle) * KP * power + kicker.vx * 0.3, vy = Math.sin(angle) * KP * power + kicker.vy * 0.3;
  const r = simBall(b.x, b.y, vx, vy, 70);
  let ke = Infinity;
  for (const e of s.enemy) ke = Math.min(ke, reachTick(e, r.path, 70, 1.0));
  if (r.goal === -1) return -100000;
  if (r.goal === 1) {
    const margin = ke - r.goalTick;
    if (margin >= 0) return 100000 - r.goalTick * 10;
    if (margin > -5) return 6000 + margin * 700; // 门将得拼尽全力才可能扑到
  }
  const km = mate ? reachTick(mate, r.path, 70, 1.0) : Infinity;
  const first = Math.min(ke, km);
  const k = first === Infinity ? r.path.length / 2 : first;
  const bx = r.path[2 * k - 2] ?? b.x, by = r.path[2 * k - 1] ?? b.y;
  const mid = 1 - Math.abs(by - 300) / 300;
  if (km < ke - 2) return 2000 + bx * 1.2 + mid * 60;
  let v = bx * 0.8 - (ke === Infinity ? 0 : 400) + Math.min(ke, 50) * 4;
  if (bx < 260) v -= (260 - bx) * 3 * (0.5 + mid);
  return v;
}

function bestKick(s, kicker, mate) {
  const b = s.ball;
  const shots = [], passes = [];
  for (let gy = GT + 16; gy <= GB - 16; gy += 18) {
    shots.push(Math.atan2(gy - b.y, 1012 - b.x));
    shots.push(Math.atan2(-gy - b.y, 1012 - b.x));
    shots.push(Math.atan2(2 * H - gy - b.y, 1012 - b.x));
  }
  for (let k = 0; k < 20; k++) passes.push((k / 20) * Math.PI * 2 - Math.PI);
  let best = null;
  const tryK = (a, p) => { const v = evalKick(s, kicker, mate, a, p); if (!best || v > best.v) best = { v, angle: a, power: p }; };
  for (const a of shots) tryK(a, 1);
  if (!best || best.v < 6000) for (const a of passes) { tryK(a, 1); tryK(a, 0.55); }
  return best;
}

function act(s, memory) {
  const me = s.me, en = s.enemy, b = s.ball;
  if (s.paused > 0) return me.map(() => ({ move: { x: 0, y: 0 } }));

  const ballPath = simBall(b.x, b.y, b.vx, b.vy, 90);
  const myReach = me.map((p) => reachTick(p, ballPath.path, 90, 1.0));
  const enReach = Math.min(...en.map((e) => reachTick(e, ballPath.path, 90, 1.05)));
  const enDist = Math.min(...en.map((e) => Math.hypot(e.x - b.x, e.y - b.y)));

  let striker = myReach[0] <= myReach[1] ? 0 : 1;
  if (memory.striker !== undefined && Math.abs(myReach[0] - myReach[1]) <= 3) striker = memory.striker;
  memory.striker = striker;

  // 射门目标：离对方最靠后的机甲更远的一侧
  const keeper = en.reduce((a, e) => (e.x > a.x ? e : a), en[0]);
  const aimY = keeper.y < 300 ? 350 : 250;

  const threat = ballPath.goal === -1 || (b.x < 420 && enReach < myReach[striker]);
  const out = [];
  for (let i = 0; i < 2; i++) {
    const p = me[i], mate = me[1 - i];
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    let kick, tx, ty, dash = false;

    if (i === striker) {
      if (d <= REACH - 1 && p.kickCooldown === 0) {
        const k = bestKick(s, p, mate);
        const pressure = enDist < 80;
        if (k && (k.v >= 6000 || pressure || b.x < 320)) kick = { angle: k.angle, power: k.power };
      }
      const ux0 = 1000 - b.x, uy0 = aimY - b.y, ul = Math.hypot(ux0, uy0) || 1;
      const ux = ux0 / ul, uy = uy0 / ul;
      const along = (p.x - b.x) * ux + (p.y - b.y) * uy; // 负：我在球后方
      const lat = (p.x - b.x) * -uy + (p.y - b.y) * ux;
      if (d < 70 && !kick) {
        // 带球：在后方且对准就往前顶，否则绕到后方
        if (along < -8 && Math.abs(lat) < 14) { tx = b.x + ux * 30; ty = b.y + uy * 30; }
        else if (along < -8) { tx = b.x - ux * 28; ty = b.y - uy * 28; }
        else { const sg = lat >= 0 ? 1 : -1; tx = b.x - ux * 30 - uy * 36 * sg; ty = b.y - uy * 30 + ux * 36 * sg; }
      } else {
        const k = Math.min(myReach[i], ballPath.path.length / 2);
        if (!Number.isFinite(k)) { tx = b.x; ty = b.y; }
        else { tx = ballPath.path[2 * k - 2] - ux * 12; ty = ballPath.path[2 * k - 1] - uy * 12; }
        dash = p.dashCooldown === 0 && enReach <= myReach[i] + 4 && d > 90 && d < 420;
      }
    } else if (threat || b.x < 520) {
      // 门将
      if (d <= REACH - 1 && p.kickCooldown === 0) {
        const k = bestKick(s, p, mate);
        if (k) kick = { angle: k.angle, power: k.power };
      }
      if (ballPath.goal === -1) {
        let tk = null;
        for (let k = 1; k <= ballPath.goalTick; k++) {
          const bx = ballPath.path[2 * k - 2], by = ballPath.path[2 * k - 1];
          if (Math.hypot(bx - p.x, by - p.y) - (REACH - 8) <= PS * (k - 1)) { tk = [bx, by]; break; }
        }
        if (tk) { tx = tk[0]; ty = tk[1]; }
        else { tx = 20; ty = Math.max(GT, Math.min(GB, ballPath.path[ballPath.path.length - 1])); }
        dash = p.dashCooldown === 0;
      } else {
        const dx = b.x, dy = b.y - 300, dl = Math.hypot(dx, dy) || 1;
        const stand = Math.min(110, dl * 0.38);
        tx = Math.max(24, (dx / dl) * stand);
        ty = Math.max(GT - 30, Math.min(GB + 30, 300 + (dy / dl) * stand));
        if (b.x < 230 && myReach[i] < enReach) { tx = b.x - 14; ty = b.y; }
      }
    } else {
      // 接应：在球斜后方，准备抢第二落点
      if (d <= REACH - 1 && p.kickCooldown === 0) {
        const k = bestKick(s, p, mate);
        if (k && k.v > 1000) kick = { angle: k.angle, power: k.power };
      }
      tx = Math.max(320, Math.min(820, b.x - 150));
      ty = b.y < 300 ? Math.min(H - 70, b.y + 160) : Math.max(70, b.y - 160);
    }
    const mv = { x: tx - p.x, y: ty - p.y };
    const ml = Math.hypot(mv.x, mv.y);
    if (ml < 8) { mv.x /= 8; mv.y /= 8; }
    out.push({ move: mv, kick, dash });
  }
  return out;
}
