// Opus 5.5 · 贪吃蛇对决
// 思路（参考 Battlesnake 社区强队的常见做法）：
// 1. 同时移动按"偏执"处理：我先选，对手知道我的选择后选最坏的那步 → max-min 博弈树，
//    alpha-beta 剪枝 + 迭代加深，在时间预算内能搜多深搜多深。
// 2. 搜索里完整模拟规则：尾巴让位、吃食物后尾巴停一回合、血量、毒雾、正面对撞比长度。
// 3. 局面评估 = 双源同步 BFS 的地盘（Voronoi）差，BFS 知道每节身体几回合后让开；
//    再加长度差（决定对撞胜负）、被困惩罚、饥饿与找食物、毒雾。
// 4. 必输时选死得最晚的那步，或者退回较浅一层还没被证明必输的选择。
function act(state, memory) {
  const T0 = Date.now(), BUDGET = 14;
  const W = state.width, H = state.height, N = W * H;
  const me = state.me, en = state.enemy;
  const Z = state.hazard, HD = state.hazardDamage || 15;
  const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0], NAMES = ['up', 'down', 'left', 'right'];

  const hz = new Uint8Array(N);
  if (Z > 0) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < Z || y < Z || x >= W - Z || y >= H - Z) hz[y * W + x] = 1;
  const food0 = new Uint8Array(N);
  for (const [x, y] of state.food) food0[y * W + x] = 1;
  const cellsOf = (s) => s.body.map(([x, y]) => y * W + x);

  const root = { a: cellsOf(me), b: cellsOf(en), ha: me.health, hb: en.health, food: food0 };
  if (!en.alive) root.b = [];

  const step1 = (c, d) => {
    const x = (c % W) + DX[d], y = ((c / W) | 0) + DY[d];
    return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x;
  };
  const hits = (c, body, from, to) => {
    for (let k = from; k < to; k++) if (body[k] === c) return true;
    return false;
  };
  const dupTail = (b) => b.length >= 2 && b[b.length - 1] === b[b.length - 2];

  // 一条蛇可选的方向：去掉掉头和必死（出界、撞上走完这步还在的身体）
  function moves(self, other) {
    const out = [];
    if (!self.length) return out;
    const h = self[0], neck = self.length > 1 ? self[1] : -2;
    const selfTo = self.length - (dupTail(self) ? 0 : 1);
    for (let d = 0; d < 4; d++) {
      const c = step1(h, d);
      if (c === neck && neck !== h) continue;
      if (c < 0) continue;
      if (hits(c, self, 1, selfTo)) continue;
      if (other.length && hits(c, other, 0, other.length - 1)) continue;
      out.push(d);
    }
    if (!out.length) {
      // 怎么走都死：留一个不掉头的方向，让搜索给出"死"的结果
      for (let d = 0; d < 4; d++) if (step1(h, d) !== neck || neck === h) { out.push(d); break; }
    }
    return out;
  }

  // 双方同时走一步，返回新局面（dead: 0 都活, 1 我死, 2 对手死, 3 都死）
  function apply(nd, ma, mb) {
    const A = nd.a, B = nd.b;
    const na = step1(A[0], ma), nb = step1(B[0], mb);
    const A2 = [na]; for (let k = 0; k < A.length - 1; k++) A2.push(A[k]);
    const B2 = [nb]; for (let k = 0; k < B.length - 1; k++) B2.push(B[k]);
    let ha = nd.ha - 1, hb = nd.hb - 1;
    if (na >= 0 && hz[na]) ha -= HD;
    if (nb >= 0 && hz[nb]) hb -= HD;
    let food = nd.food;
    if (na >= 0 && food[na]) { food = food.slice(); food[na] = 0; ha = 100; A2.push(A2[A2.length - 1]); }
    if (nb >= 0 && food[nb]) { if (food === nd.food) food = food.slice(); food[nb] = 0; hb = 100; B2.push(B2[B2.length - 1]); }
    let deadA = na < 0 || ha <= 0 || hits(na, A2, 1, A2.length) || hits(na, B2, 1, B2.length);
    let deadB = nb < 0 || hb <= 0 || hits(nb, B2, 1, B2.length) || hits(nb, A2, 1, A2.length);
    if (!deadA && !deadB && na === nb) {
      if (A2.length > B2.length) deadB = true;
      else if (B2.length > A2.length) deadA = true;
      else deadA = deadB = true;
    }
    return { a: A2, b: B2, ha, hb, food, dead: (deadA ? 1 : 0) | (deadB ? 2 : 0) };
  }

  // ---------- 评估：时间感知的双源 Voronoi ----------
  const freeAt = new Int16Array(N), own = new Uint8Array(N), stamp = new Int16Array(N);
  let qa = new Int32Array(N), qb = new Int32Array(N), qa2 = new Int32Array(N), qb2 = new Int32Array(N);
  function evaluate(nd) {
    const A = nd.a, B = nd.b, la = A.length, lb = B.length;
    freeAt.fill(0); own.fill(0); stamp.fill(0);
    for (let k = 0; k < la; k++) { const f = la - k; if (f > freeAt[A[k]]) freeAt[A[k]] = f; }
    for (let k = 0; k < lb; k++) { const f = lb - k; if (f > freeAt[B[k]]) freeAt[B[k]] = f; }
    let na = 1, nb = 1;
    qa[0] = A[0]; qb[0] = B[0];
    own[A[0]] = 1; own[B[0]] = 2;
    let ca = 0, cb = 0, fa = -1, fb = -1, t = 0;
    while ((na || nb) && t < 60) {
      t++;
      let ma = 0, mb = 0;
      for (let i = 0; i < na; i++) {
        const c = qa[i];
        if (own[c] === 3) continue;
        const x = c % W, y = (c / W) | 0;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], ny = y + DY[d];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const n = ny * W + nx;
          if (own[n] || freeAt[n] > t) continue;
          own[n] = 1; stamp[n] = t; qa2[ma++] = n;
        }
      }
      for (let i = 0; i < nb; i++) {
        const c = qb[i];
        if (own[c] === 3) continue;
        const x = c % W, y = (c / W) | 0;
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d], ny = y + DY[d];
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const n = ny * W + nx;
          if (freeAt[n] > t) continue;
          if (own[n] === 1 && stamp[n] === t) { own[n] = 3; continue; } // 同时到达：谁也不算
          if (own[n]) continue;
          own[n] = 2; stamp[n] = t; qb2[mb++] = n;
        }
      }
      for (let i = 0; i < ma; i++) {
        const n = qa2[i];
        if (own[n] !== 1) continue;
        ca += hz[n] ? 0.3 : 1;
        if (fa < 0 && nd.food[n]) fa = t;
      }
      for (let i = 0; i < mb; i++) {
        const n = qb2[i];
        cb += hz[n] ? 0.3 : 1;
        if (fb < 0 && nd.food[n]) fb = t;
      }
      let tmp = qa; qa = qa2; qa2 = tmp; na = ma;
      tmp = qb; qb = qb2; qb2 = tmp; nb = mb;
    }
    let s = (ca - cb) * 8;
    const ld = la - lb;
    const near = Math.max(-5, Math.min(5, ld));
    s += near * 45 + (ld - near) * 8;
    if (ca < la) s -= 3000 + (la - ca) * 120;
    if (cb < lb) s += 3000 + (lb - cb) * 120;
    // 饥饿
    if (fa < 0) { if (nd.ha < 35) s -= (35 - nd.ha) * 60; }
    else {
      if (nd.ha <= fa) s -= 20000;
      s -= fa * (nd.ha < 40 ? 14 : la <= lb + 2 ? 7 : 2);
    }
    if (fb >= 0 && nd.hb <= fb) s += 6000;
    if (hz[A[0]]) s -= 40;
    if (hz[B[0]]) s += 40;
    s += (nd.ha - nd.hb) * 0.2;
    return s;
  }

  // ---------- 搜索 ----------
  const WIN = 1e6;
  let deadline = T0 + BUDGET, aborted = false, nodes = 0;
  function terminal(dead, depth) {
    if (dead === 3) return -2e5;
    if (dead === 1) return -WIN - depth * 1000;
    return WIN + depth * 1000;
  }
  function maxNode(nd, depth, alpha, beta) {
    if (depth === 0) return evaluate(nd);
    if ((++nodes & 63) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    const ms = moves(nd.a, nd.b);
    let best = -Infinity;
    for (const m of ms) {
      const v = minNode(nd, m, depth, alpha, beta);
      if (aborted) return 0;
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }
  function minNode(nd, m, depth, alpha, beta) {
    const es = nd.b.length ? moves(nd.b, nd.a) : [0];
    let best = Infinity;
    for (const e of es) {
      const ch = apply(nd, m, e);
      const v = ch.dead ? terminal(ch.dead, depth) : maxNode(ch, depth - 1, alpha, beta);
      if (aborted) return 0;
      if (v < best) best = v;
      if (best < beta) beta = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  let rootMoves = moves(root.a, root.b);
  if (!rootMoves.length) return me.dir;
  if (rootMoves.length === 1 || !en.alive) return NAMES[rootMoves[0]];
  let bestMove = rootMoves[0], fallback = null;
  for (let depth = 1; depth <= 14; depth++) {
    let alpha = -Infinity, cur = -1, curVal = -Infinity;
    const vals = [];
    for (const m of rootMoves) {
      const v = minNode(root, m, depth, alpha, Infinity);
      if (aborted) break;
      vals.push([m, v]);
      if (v > curVal) { curVal = v; cur = m; }
      if (v > alpha) alpha = v;
    }
    if (aborted) break;
    if (curVal <= -WIN) {
      // 这一层看来步步都输：用上一层还没被证明必输的选择，或者死得最晚的那步
      if (fallback === null) bestMove = cur;
      break;
    }
    bestMove = cur;
    fallback = cur;
    if (curVal >= WIN) break;
    // 下一层按这一层的结果排序
    rootMoves = vals.sort((x, y) => y[1] - x[1]).map((x) => x[0]);
    if (Date.now() - T0 > BUDGET * 0.4) break;
  }
  return NAMES[bestMove];
}
