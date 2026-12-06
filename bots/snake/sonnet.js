// Sonnet 5.5 · 贪吃蛇对决
// 核心思路：把引擎规则原样复刻成内部模拟器，对「我方 4 向 × 对手 4 向」的同时行动做
// 迭代加深的极小极大搜索（最大化我方最坏结果，带剪枝，Date.now() 控制 ~11ms 预算）。
// 叶子评估：双蛇同时 BFS 的地盘（尾巴会让开所以按"腾出时间"判通行；正面相撞归更长者）
// + 地盘内食物按距离加权 + 长度差 + 饥饿/毒雾惩罚；搜索里死亡/获胜是终局大分。
// 完全确定性，不使用随机数。
function act(state, memory) {
  const W = state.width, H = state.height, N = W * H;
  const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0];
  const NAMES = ['up', 'down', 'left', 'right'];
  const NB = new Int16Array(N * 4).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k], ny = y + DY[k];
      if (nx >= 0 && ny >= 0 && nx < W && ny < H) NB[(y * W + x) * 4 + k] = ny * W + nx;
    }
  const toCells = (s) => s.body.map(([x, y]) => y * W + x);
  const dirIdx = (d) => NAMES.indexOf(d);
  const t0 = Date.now();
  const BUDGET = 7;
  let deadline = t0 + BUDGET;
  let nodes = 0;
  const TIMEOUT = {};

  const hazardAt = (c, z) => z > 0 && (() => { const x = c % W, y = (c / W) | 0; return x < z || y < z || x >= W - z || y >= H - z; })();
  const hzMask = (z) => { const m = new Uint8Array(N); if (z > 0) for (let c = 0; c < N; c++) m[c] = hazardAt(c, z) ? 1 : 0; return m; };
  const hzCache = [];
  const hz = (z) => hzCache[z] || (hzCache[z] = hzMask(z));

  // 状态：{ a:[我身体], b:[敌身体], ha, hb 血量, f:[食物格], t:tick, z:毒雾 }
  function stepSim(s, ma, mb) {
    const t = s.t + 1;
    const z = s.z, H0 = hz(z);
    const A = s.a, B = s.b;
    const hA = NB[A[0] * 4 + ma], hB = NB[B[0] * 4 + mb];
    let dA = hA < 0, dB = hB < 0;
    let ha = s.ha - 1, hb = s.hb - 1;
    if (!dA && H0[hA]) ha -= 15;
    if (!dB && H0[hB]) hb -= 15;
    const la = A.length, lb = B.length;
    const na = new Array(la), nb = new Array(lb);
    na[0] = hA; for (let i = 1; i < la; i++) na[i] = A[i - 1];
    nb[0] = hB; for (let i = 1; i < lb; i++) nb[i] = B[i - 1];
    let food = s.f;
    if (!dA) { const k = food.indexOf(hA); if (k >= 0) { food = food.slice(); food.splice(k, 1); ha = 100; na.push(na[la - 1]); } }
    if (!dB) { const k = food.indexOf(hB); if (k >= 0) { if (food === s.f) food = food.slice(); food.splice(k, 1); hb = 100; nb.push(nb[lb - 1]); } }
    if (!dA) {
      if (ha <= 0) dA = true;
      else {
        for (let i = 1; i < na.length; i++) if (na[i] === hA) { dA = true; break; }
        if (!dA) for (let i = 1; i < nb.length; i++) if (nb[i] === hA) { dA = true; break; }
      }
    }
    if (!dB) {
      if (hb <= 0) dB = true;
      else {
        for (let i = 1; i < nb.length; i++) if (nb[i] === hB) { dB = true; break; }
        if (!dB) for (let i = 1; i < na.length; i++) if (na[i] === hB) { dB = true; break; }
      }
    }
    if (!dA && !dB && hA === hB) {
      if (na.length > nb.length) dB = true;
      else if (nb.length > na.length) dA = true;
      else { dA = true; dB = true; }
    }
    let z2 = z;
    if (t >= 150 && (t - 150) % 30 === 0 && z < 6) z2 = z + 1;
    return { a: na, b: nb, ha, hb, f: food, t, z: z2, dA, dB };
  }

  // ---------- 评估 ----------
  const tf = new Int16Array(N), own = new Uint8Array(N), dst = new Int16Array(N);
  const qa = new Int16Array(N), qb = new Int16Array(N), qa2 = new Int16Array(N), qb2 = new Int16Array(N);
  function evaluate(s) {
    tf.fill(0); own.fill(0);
    const A = s.a, B = s.b, la = A.length, lb = B.length;
    for (let i = 0; i < la; i++) { const v = la - i; if (tf[A[i]] < v) tf[A[i]] = v; }
    for (let i = 0; i < lb; i++) { const v = lb - i; if (tf[B[i]] < v) tf[B[i]] = v; }
    let fa = qa, fb = qb, ga = qa2, gb = qb2, na = 1, nb = 1, ca = 1, cb = 1;
    fa[0] = A[0]; fb[0] = B[0];
    own[A[0]] = 1; own[B[0]] = 2;
    if (A[0] === B[0]) own[A[0]] = 3;
    let tie = la > lb ? 1 : lb > la ? 2 : 3;
    let d = 0;
    const H0 = hz(s.z);
    let myT = 0, enT = 0, myRaw = 1;
    const foodSet = new Map();
    let sc = 0;
    let minFoodMe = 999, minFoodEn = 999;
    for (const c of s.f) foodSet.set(c, 1);
    while (na > 0 || nb > 0) {
      d++;
      let ma = 0, mb = 0;
      for (let i = 0; i < na; i++) {
        const c = fa[i];
        for (let k = 0; k < 4; k++) {
          const n = NB[c * 4 + k];
          if (n < 0 || own[n] || tf[n] > d) continue;
          own[n] = 1; dst[n] = d; ga[ma++] = n;
        }
      }
      for (let i = 0; i < nb; i++) {
        const c = fb[i];
        for (let k = 0; k < 4; k++) {
          const n = NB[c * 4 + k];
          if (n < 0 || tf[n] > d) continue;
          if (own[n] === 0) { own[n] = 2; dst[n] = d; gb[mb++] = n; }
          else if (own[n] === 1 && dst[n] === d) { own[n] = tie; if (tie === 2) gb[mb++] = n; }
        }
      }
      let t1 = fa; fa = ga; ga = t1; t1 = fb; fb = gb; gb = t1;
      na = ma; nb = mb;
    }
    // 统计
    for (let c = 0; c < N; c++) {
      const o = own[c];
      if (!o) continue;
      const w = H0[c] ? 0.4 : 1;
      if (o === 1) { myT += w; if (foodSet.has(c)) { sc += 28 / (1 + dst[c] * 0.35); if (dst[c] < minFoodMe) minFoodMe = dst[c]; } }
      else if (o === 2) { enT += w; if (foodSet.has(c)) { sc -= 14 / (1 + dst[c] * 0.35); if (dst[c] < minFoodEn) minFoodEn = dst[c]; } }
      else if (foodSet.has(c)) { if (dst[c] < minFoodMe) minFoodMe = dst[c]; }
    }
    sc += (myT - enT) * 9;
    sc += (la - lb) * 140;
    if (myT < la + 2) sc -= (la + 2 - myT) * 60;
    if (enT < lb + 2) sc += (lb + 2 - enT) * 40;
    // 饥饿
    if (minFoodMe < 999) { if (s.ha <= minFoodMe + 1) sc -= 4000; else if (s.ha < 30) sc -= (30 - s.ha) * 8; }
    else if (s.ha < 60) sc -= (60 - s.ha) * 15;
    if (minFoodEn < 999 ? s.hb <= minFoodEn : false) sc += 800;
    if (H0[A[0]]) sc -= 120;
    // 对头：我更长时靠近对手压制，更短时远离
    const ax = A[0] % W, ay = (A[0] / W) | 0, bx = B[0] % W, by = (B[0] / W) | 0;
    const hd = Math.abs(ax - bx) + Math.abs(ay - by);
    if (la > lb) sc -= Math.min(hd, 10) * 6; else if (la < lb) sc += Math.min(hd, 6) * 8;
    // 中心偏好（轻）
    sc -= (Math.abs(ax - (W - 1) / 2) + Math.abs(ay - (H - 1) / 2)) * 1.5;
    return sc;
  }

  // ---------- 搜索 ----------
  function legal(head, prevNeck, len) {
    const r = [];
    for (let k = 0; k < 4; k++) {
      const n = NB[head * 4 + k];
      if (n < 0) continue;
      if (len > 1 && n === prevNeck) continue;
      r.push(k);
    }
    return r;
  }
  function value(s, depth, alpha, beta) {
    if ((++nodes & 31) === 0 && Date.now() > deadline) throw TIMEOUT;
    if (depth === 0) return evaluate(s);
    const A = s.a, B = s.b;
    const ma = legal(A[0], A.length > 1 ? A[1] : -1, A.length);
    const mb = legal(B[0], B.length > 1 ? B[1] : -1, B.length);
    if (!ma.length && !mb.length) return -300;
    if (!ma.length) return -1e5 - depth * 50;
    let best = -Infinity;
    for (const a of ma) {
      let worst = Infinity;
      const ms = mb.length ? mb : [-1];
      for (const b of ms) {
        let v;
        if (b < 0) v = 1e5 + depth * 50;
        else {
          const c = stepSim(s, a, b);
          if (c.dA && c.dB) v = -300;
          else if (c.dA) v = -1e5 - depth * 50;
          else if (c.dB) v = 1e5 + depth * 50;
          else v = value(c, depth - 1, Math.max(alpha, best), worst < beta ? worst : beta);
        }
        if (v < worst) worst = v;
        if (worst <= Math.max(alpha, best)) break;
      }
      if (worst > best) best = worst;
      if (best >= beta) break;
    }
    return best;
  }

  const me = state.me, en = state.enemy;
  const root = { a: toCells(me), b: toCells(en), ha: me.health, hb: en.health, f: state.food.map(([x, y]) => y * W + x), t: state.tick, z: state.hazard };
  const myMoves = legal(root.a[0], root.a.length > 1 ? root.a[1] : -1, root.a.length);
  if (!myMoves.length) return me.dir;
  let order = myMoves.slice();
  if (memory.last !== undefined) { const i = order.indexOf(memory.last); if (i > 0) { order.splice(i, 1); order.unshift(memory.last); } }
  let bestMove = order[0];
  if (en.alive === false) deadline = t0 + 5;
  const enMoves = en.alive ? legal(root.b[0], root.b.length > 1 ? root.b[1] : -1, root.b.length) : [];

  for (let depth = 1; depth <= 14; depth++) {
    try {
      let bm = -1, bv = -Infinity;
      const scores = [];
      for (const a of order) {
        let worst = Infinity;
        for (const b of enMoves.length ? enMoves : [-1]) {
          let v;
          if (b < 0) v = evaluate({ ...root, a: root.a, b: root.b });
          else {
            const c = stepSim(root, a, b);
            if (c.dA && c.dB) v = -300;
            else if (c.dA) v = -1e5 - depth * 50;
            else if (c.dB) v = 1e5 + depth * 50;
            else v = depth === 1 ? evaluate(c) : value(c, depth - 1, bv, worst < Infinity ? worst : Infinity);
          }
          if (v < worst) worst = v;
          if (worst <= bv) break;
        }
        scores.push([a, worst]);
        if (worst > bv) { bv = worst; bm = a; }
      }
      bestMove = bm >= 0 ? bm : bestMove;
      scores.sort((p, q) => q[1] - p[1]);
      order = scores.map((p) => p[0]);
      if (Math.abs(bv) > 5e4 && depth >= 4) break;
    } catch (e) {
      if (e !== TIMEOUT) throw e;
      break;
    }
  }
  memory.last = bestMove;
  return NAMES[bestMove];
}
