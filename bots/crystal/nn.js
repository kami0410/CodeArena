// 神经网络超级机器人 · 灵晶采集
// 在 Opus 5.5 擂主程序的基础上，由 Claude 设计并在云端训练：策略网络实时调整手写策略的 9 个关键阈值
// 网络：10 个全局局势特征 → 8 → 9 个旋钮（169 个参数）
// 训练：神经进化（OpenAI-ES，对称采样）30 代、约 2200 局和 Opus 的对局，全零权重时与 Opus 完全一致
// 对 Opus 5.5：60 局 51 胜 9 负
// 推理是手写的纯 JS 矩阵乘法，零依赖；以下保留原 Opus 程序的注释。

// 神经网络 · 原版 Opus 5.5 · 灵晶采集
// 思路：
// 1. 距离全用 BFS（绕礁石的真实步数）：到己方卸货点（母港 + 前哨）一张图，每艘艇各一张图。
// 2. 选矿按"每回合收益"打分：模拟在目标格连续采到装满要几回合（每次取 ceil(c/4)），
//    收益 / (去程 + 采集回合 + 回程)。脚下这一格这回合能采的量不低于最好目标的每回合收益就原地采。
//    涨潮前能赶到的灵脉格按涨潮后的量算。每格只派一艘艇，避免扎堆。
// 3. 回港：装到 90 以上，或剩余回合不够回港（按排队人数留余量）。终局前所有带货的艇按距离排队回港，
//    母港一回合只进一艘，靠预约表错开，不在港口互撞。
// 4. 造艇：按"剩余可采灵晶 / 双方艇数"和剩余回合估算一艘新艇还能不能回本，最多 12 艘（再多港口就堵了，实测更差）；前哨：离卸货点远（≥9 步）、
//    周围 4 步内灵晶多（≥1400）、库存够、剩余回合多时，把站在矿区中心的那艘改成前哨。
// 5. 碰撞：先定原地不动的，再让其余的按偏好走，空格就走、和自己人互换也行、被挡就等，保证自己人不相撞；
//    带货时不进敌艇下一回合够得着的格子。自己空船、敌方满载且它回港的路只有一条时，顶上去同归于尽，
//    货物洒在原地归我们捡（只在我方艇数不少于对方时做）。
const NET = {"ni":10,"nh":8,"no":9,"w1":[0.024,0.0635,-0.1555,0.6522,0.4225,0.0826,0.3631,-0.2879,0.1165,0.3363,-0.0844,-0.0583,0.3786,-0.0421,0.0277,-0.5585,0.219,0.289,-0.0799,0.1287,-0.0283,-0.1471,-0.0769,-0.0007,-0.1032,-0.3362,0.0548,0.6256,-0.083,-0.2563,-0.075,-0.3703,0.223,0.1305,0.3942,0.2783,-0.2168,-0.129,0.3497,0.2308,0.1533,-0.1134,-0.1167,0.5086,-0.5423,-0.9097,0.0602,-0.5738,0.2529,0.1052,0.2725,-0.194,0.1282,0.0883,0.381,-0.5557,0.0483,0.298,-0.1766,0.2094,0.2801,0.0272,0.2431,0.2543,0.4022,0.4169,0.4752,-0.2909,0.1005,-0.3727,0.0435,-0.1492,0.0457,0.5046,-0.5977,-0.0291,-0.2985,-0.4793,0.0277,0.1525],"b1":[0.2562,0.1951,0.5033,-0.3023,-0.1603,0.368,-0.1134,0.1057],"w2":[-0.2091,-0.0419,0.5077,0.3264,0.0259,-0.3586,-0.1373,0.0386,-0.1139,0.2204,0.102,-0.0342,0.2434,0.1089,-0.1053,0.0198,-0.2923,0.3136,0.4851,-0.4758,0.0886,0.4059,-0.0017,0.2024,0.1794,0.4283,0.1281,-0.0677,0.0631,0.1495,-0.352,0.3753,0.6834,-0.1816,-0.0008,-0.0184,0.0374,0.2382,0.131,-0.569,0.214,0.0277,-0.1359,0.3426,-0.6624,-0.4614,0.4369,0.1422,0.4014,0.5246,-0.0475,0.417,-0.2259,0.2971,0.2105,-0.3736,-0.8044,-0.2954,-0.6004,-0.0675,-0.4017,-0.2185,-0.4212,0.0073,-0.4747,-0.2695,0.178,0.0382,-0.0278,0.3548,0.2736,-0.163],"b2":[0.0006,-0.3613,-0.9689,0.5022,0.2051,0.6031,0.44,-0.2757,-0.4409]};
// —— 策略网络（神经进化训练的小 MLP，纯 JS 推理）——
// 输入 10 个全局局势特征（剩余回合、双方艇数、库存差、剩余灵晶、前哨……），
// 输出 9 个 [-1,1] 的"旋钮"，实时调整手写策略里的关键阈值（回港货量、造艇门槛、前哨条件、撞船条件……）。
// 权重用进化策略（OpenAI-ES）在和 Opus 的大量对局里训练；全零权重时行为与 Opus 完全一致。
function policy(f) {
  const out = new Float64Array(9);
  if (!NET) return out;
  const { ni, nh, no, w1, b1, w2, b2 } = NET, h = new Float64Array(nh);
  for (let j = 0; j < nh; j++) { let a = b1[j]; for (let i = 0; i < ni; i++) a += w1[j * ni + i] * f[i]; h[j] = Math.tanh(a); }
  for (let k = 0; k < no; k++) { let a = b2[k]; for (let j = 0; j < nh; j++) a += w2[k * nh + j] * h[j]; out[k] = Math.tanh(a); }
  return out;
}
function act(state, memory) {
  const T0 = Date.now();
  const Wd = state.width, Ht = state.height, N = Wd * Ht, C = state.crystal, Wl = state.walls;
  const me = state.me, en = state.enemy, RU = state.rules;
  const R = state.maxTicks - state.tick;
  const DIRS = [['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]];
  const ok = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Ht && !Wl[y][x];
  const cellOf = (k) => C[(k / Wd) | 0][k % Wd];
  const bfs = (srcs) => {
    const d = new Int16Array(N).fill(-1), q = new Int32Array(N);
    let h = 0, t = 0;
    for (const k of srcs) if (d[k] < 0) { d[k] = 0; q[t++] = k; }
    while (h < t) {
      const k = q[h++], x = k % Wd, y = (k / Wd) | 0;
      for (const [, dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!ok(nx, ny)) continue;
        const nk = ny * Wd + nx;
        if (d[nk] < 0) { d[nk] = d[k] + 1; q[t++] = nk; }
      }
    }
    return d;
  };
  const K = (o) => o.y * Wd + o.x;
  const baseK = K(me.base);
  const depotKs = [baseK, ...me.outposts.map(K)];
  const isDepot = (k) => depotKs.includes(k);
  const home = bfs(depotKs);
  const enDepots = [K(en.base), ...en.outposts.map(K)];
  const enHome = bfs(enDepots);

  // 敌艇下一回合够得着的格子
  const enReach = new Set();
  for (const e of en.ships) {
    enReach.add(K(e));
    for (const [, dx, dy] of DIRS) if (ok(e.x + dx, e.y + dy)) enReach.add((e.y + dy) * Wd + e.x + dx);
  }

  // 涨潮：赶得上下一次涨潮的灵脉及四邻，按涨后的量算
  const tideBonus = new Map();
  if (state.nextTide != null) {
    for (const v of state.veins) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = v.x + dx, y = v.y + dy;
      if (ok(x, y)) tideBonus.set(y * Wd + x, (tideBonus.get(y * Wd + x) || 0) + RU.tideGain);
    }
  }
  const tideIn = state.nextTide != null ? state.nextTide - state.tick : 1e9;

  // 在一格连续采到装满（或采 8 回合）的收益与回合数
  const fillCache = memory.fill || (memory.fill = new Map());
  const fill = (c, room) => {
    const key = c * 128 + room;
    const hit = fillCache.get(key);
    if (hit) return hit;
    const c0 = c, r0 = room;
    let g = 0, m = 0;
    while (room > 0 && c > 0 && m < 8) {
      const t = Math.min(room, c, Math.max(1, Math.ceil(c / 4)));
      g += t; c -= t; room -= t; m++;
    }
    const out = [g, Math.max(1, m)];
    if (fillCache.size < 40000) fillCache.set(c0 * 128 + r0, out);
    return out;
  };

  let remain0 = 0;
  for (let y = 0; y < Ht; y++) for (let x = 0; x < Wd; x++) if (C[y][x] >= 12) remain0 += C[y][x];
  const KN = policy([R / state.maxTicks, me.ships.length / 12, en.ships.length / 12, (me.bank - en.bank) / 3000, me.bank / 3000,
    remain0 / 20000, me.outposts.length / 2, en.outposts.length / 2, tideIn < 20 ? 1 : 0, 1]);
  const RET = 90 + 8 * KN[0], OUT_AROUND = 1400 * Math.exp(0.5 * KN[1]), OUT_DIST = 9 + 3 * KN[2], PER_SHIP = 260 * Math.exp(0.6 * KN[3]);
  const MAXS = Math.round(12 + 3 * KN[4]), STAYF = 1.15 * Math.exp(0.3 * KN[5]), HOMEW = 0.4 + 0.3 * KN[6], RAMC = 70 + 20 * KN[7], AVOIDC = 30 + 25 * KN[8];
  const ships = [...me.ships].sort((a, b) => b.cargo - a.cargo);
  const claimed = new Set();
  const plan = new Map();
  const returning = ships.filter((s) => s.cargo > 0).length;
  const margin = 2 + Math.floor(returning / 3);
  let outpostUsed = false;
  let remain = 0;
  for (let y = 0; y < Ht; y++) for (let x = 0; x < Wd; x++) if (C[y][x] >= 12) remain += C[y][x];

  for (const s of ships) {
    const k = K(s), hd = home[k] < 0 ? 99 : home[k];
    const room = RU.cargo - s.cargo;
    // 终局：回港时间到了
    if (s.cargo > 0 && hd + margin >= R) { plan.set(s.id, { goal: 'home' }); continue; }
    if (s.cargo >= RET) { plan.set(s.id, { goal: 'home' }); continue; }
    // 前哨
    if (!outpostUsed && R > 70 && hd >= OUT_DIST && me.outposts.length < RU.maxOutposts && me.bank >= RU.outpostCost + (me.ships.length < 6 ? RU.shipCost : 0) && !isDepot(k)) {
      let around = 0;
      const sx = s.x, sy = s.y;
      for (let y = Math.max(0, sy - 4); y <= Math.min(Ht - 1, sy + 4); y++) for (let x = Math.max(0, sx - 4); x <= Math.min(Wd - 1, sx + 4); x++) if (Math.abs(x - sx) + Math.abs(y - sy) <= 4) around += C[y][x];
      if (around >= OUT_AROUND) { outpostUsed = true; plan.set(s.id, { goal: 'outpost' }); continue; }
    }
    // 撞敌方满载艇
    if (s.cargo <= 5 && me.ships.length >= en.ships.length && R > 15) {
      let ram = null;
      for (const e of en.ships) {
        if (e.cargo < RAMC || Math.abs(e.x - s.x) + Math.abs(e.y - s.y) > 2) continue;
        const ek = K(e);
        if (enDepots.includes(ek)) continue;
        const nexts = [];
        for (const [, dx, dy] of DIRS) { const nx = e.x + dx, ny = e.y + dy; if (ok(nx, ny) && enHome[ny * Wd + nx] >= 0 && enHome[ny * Wd + nx] < enHome[ek]) nexts.push(ny * Wd + nx); }
        if (nexts.length !== 1) continue;
        const p = nexts[0];
        if (Math.abs((p % Wd) - s.x) + Math.abs(((p / Wd) | 0) - s.y) === 1 && !isDepot(p)) { ram = p; break; }
      }
      if (ram != null) { plan.set(s.id, { goal: 'ram', target: ram }); continue; }
    }
    // 时间预算：快到 18 毫秒时，剩下的艇简化处理（有货回港、没货原地采）
    if (Date.now() - T0 > 18) { plan.set(s.id, { goal: s.cargo >= 50 ? 'home' : 'stay' }); if (s.cargo < 50) claimed.add(k); continue; }
    const d = bfs([k]);
    let best = -1, bv = 0;
    for (let i = 0; i < N; i++) {
      if (d[i] < 0 || home[i] < 0 || claimed.has(i)) continue;
      let c = cellOf(i);
      if (tideBonus.has(i) && d[i] >= tideIn) c = Math.min(255, c + tideBonus.get(i));
      if (c < 8) continue;
      if (d[i] + home[i] + 2 > R) continue;
      const [g, m] = fill(c, room);
      const v = g / (d[i] + m + home[i] * (s.cargo + g >= RET ? 1 : HOMEW) + 1);
      if (v > bv) { bv = v; best = i; }
    }
    const here = cellOf(k);
    const hereTake = Math.min(room, here, Math.max(1, Math.ceil(here / 4)));
    if (here > 0 && !claimed.has(k) && hereTake >= Math.max(3, bv * STAYF)) { claimed.add(k); plan.set(s.id, { goal: 'stay' }); continue; }
    if (best < 0 || (s.cargo >= 60 && bv < 4)) { plan.set(s.id, { goal: s.cargo ? 'home' : 'stay' }); continue; }
    claimed.add(best);
    plan.set(s.id, { goal: 'go', field: bfs([best]) });
  }

  // —— 走位：预约表，自己人绝不相撞 ——
  const reserved = new Set(), moves = {};
  for (const s of ships) {
    const g = plan.get(s.id).goal;
    if (g === 'stay') { reserved.add(K(s)); moves[s.id] = 'X'; }
    if (g === 'outpost') moves[s.id] = 'O';
  }
  const pending = ships.filter((s) => !['stay', 'outpost'].includes(plan.get(s.id).goal))
    .sort((a, b) => isDepot(K(b)) - isDepot(K(a)) || b.cargo - a.cargo);
  const at = new Map(pending.map((s) => [K(s), s]));
  const prefs = new Map();
  for (const s of pending) {
    const p = plan.get(s.id), k = K(s);
    const cands = [];
    if (p.goal === 'ram') {
      const dir = DIRS.find(([, dx, dy]) => (s.y + dy) * Wd + s.x + dx === p.target);
      if (dir) cands.push([-1, dir[0], p.target]);
    } else {
      const field = p.goal === 'home' ? home : p.field;
      for (const [dir, dx, dy] of DIRS) {
        const nx = s.x + dx, ny = s.y + dy;
        if (!ok(nx, ny)) continue;
        const nk = ny * Wd + nx;
        if (field[nk] < 0 || field[nk] > field[k]) continue;
        if (s.cargo >= AVOIDC && enReach.has(nk) && !isDepot(nk)) continue;
        // 同样近时，优先走灵晶少的格子（富格留着采），回港时优先走空格
        cands.push([field[nk] - field[k] + cellOf(nk) / 1000, dir, nk]);
      }
      cands.sort((a, b) => a[0] - b[0]);
    }
    prefs.set(s, cands);
  }
  const done = new Set();
  const settle = (s, dir, nk) => { moves[s.id] = dir; reserved.add(nk); done.add(s); if (at.get(K(s)) === s) at.delete(K(s)); };
  for (let round = 0, progress = true; progress && round < 16; round++) {
    progress = false;
    for (const s of pending) {
      if (done.has(s)) continue;
      const k = K(s);
      for (const [, dir, nk] of prefs.get(s)) {
        if (reserved.has(nk)) continue;
        const t = at.get(nk);
        if (t && t !== s) {
          const tp = prefs.get(t)?.[0];
          if (!done.has(t) && tp && tp[2] === k && !reserved.has(k)) { settle(s, dir, nk); settle(t, tp[1], k); progress = true; }
          break;
        }
        settle(s, dir, nk); progress = true; break;
      }
    }
  }
  for (const s of pending) if (!done.has(s)) { moves[s.id] = 'X'; reserved.add(K(s)); }

  // —— 造艇：新艇还能回本才造 ——
  const ships2 = me.ships.length + en.ships.length;
  const perShip = remain / Math.max(1, ships2 + 1);
  const worth = R > 60 && perShip > PER_SHIP && R * 9 > RU.shipCost * 1.6;
  const build = worth && me.ships.length < Math.min(RU.maxShips, MAXS) && me.bank >= RU.shipCost + (outpostUsed ? RU.outpostCost : 0) && !reserved.has(baseK);
  return { moves, build };
}
