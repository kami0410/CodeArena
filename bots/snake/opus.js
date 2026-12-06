// Opus 5.5 · 贪吃蛇对决
// 思路（参考 Battlesnake 社区强队的常见做法）：
// 1. 同时移动按"偏执"处理：我先选，对手知道我的选择后选最坏的那步 → max-min 博弈树，
//    alpha-beta 剪枝 + 迭代加深，在时间预算内能搜多深搜多深。
// 2. 搜索里完整模拟规则：尾巴让位、吃食物后尾巴停一回合、血量、正面对撞比长度；
//    毒雾按时间表收缩，搜索每一步用"那一回合"的毒雾；同时踩到食物时按裁判顺序谁先吃。
// 3. 局面评估 = 双源同步 BFS 的地盘（Voronoi）差，BFS 知道每节身体几回合后让开，
//    同时到达的格子归更长的一方；毒雾里和快进毒雾的地盘打折。
// 4. 饥饿：根节点从所有食物反向算"走到最近食物要花多少血"（毒雾格更贵），
//    血不够走到就是死局；地盘里没有食物也能顺着它找，争抢中的食物同样算数。
// 5. 后期血量直接算分（毒雾开始后对手血少就是优势），再加长度差、被困惩罚。
// 6. 必输时选死得最晚的那步，或者退回较浅一层还没被证明必输的选择。
function act(state, memory) {
  const T0 = Date.now(), BUDGET = 12;
  const W = state.width, H = state.height, N = W * H;
  const me = state.me, en = state.enemy;
  const Z = state.hazard, HD = state.hazardDamage || 15;
  const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0], NAMES = ['up', 'down', 'left', 'right'];

  // 毒雾会按时间表从边缘收缩：搜索里每一步都用"那一回合"的毒雾，评估时看十几回合后的毒雾
  const NH = state.nextHazardTick ?? null, HE = 30, HM = 6, TNOW = state.tick || 0;
  const masks = [];
  const maskOf = (z) => {
    if (masks[z]) return masks[z];
    const m = new Uint8Array(N);
    if (z > 0) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < z || y < z || x >= W - z || y >= H - z) m[y * W + x] = 1;
    return (masks[z] = m);
  };
  const zAt = (t) => (NH == null || t < NH ? Z : Math.min(HM, Z + 1 + Math.floor((t - NH) / HE)));
  const hz = maskOf(Z);
  const food0 = new Uint8Array(N);
  for (const [x, y] of state.food) food0[y * W + x] = 1;
  const step1 = (c, d) => {
    const x = (c % W) + DX[d], y = ((c / W) | 0) + DY[d];
    return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x;
  };
  const cellsOf = (s) => s.body.map(([x, y]) => y * W + x);

  // 每格到最近食物要花多少血（毒雾里一步 1+毒雾伤害）：地盘里没有食物时，靠它给搜索指方向
  const foodCost = new Int32Array(N).fill(-1);
  {
    const blocked = new Uint8Array(N);
    const ba = cellsOf(me), bb = en.alive ? cellsOf(en) : [];
    for (let k = 1; k < ba.length - 2; k++) blocked[ba[k]] = 1;
    for (let k = 0; k < bb.length - 2; k++) blocked[bb[k]] = 1;
    const buckets = [];
    for (const [x, y] of state.food) (buckets[0] ||= []).push(y * W + x);
    for (let d = 0; d < buckets.length; d++) {
      const bk = buckets[d];
      if (!bk) continue;
      for (const c of bk) {
        if (foodCost[c] >= 0) continue;
        foodCost[c] = d;
        if (blocked[c]) continue;
        for (let k = 0; k < 4; k++) {
          const n = step1(c, k);
          if (n < 0 || foodCost[n] >= 0) continue;
          const nd2 = d + 1 + (hz[n] ? HD : 0);
          (buckets[nd2] ||= []).push(n);
        }
      }
    }
  }
  // 引擎按选手编号先后结算吃食物：同一颗食物被两个蛇头同时踩到，0 号先吃、变长，对撞时赢。
  // 开局 0 号在左半边，第一回合记下自己的编号。
  if (memory.first == null) memory.first = me.body[0][0] < W / 2;
  const ME_FIRST = !!memory.first;
  const root = { a: cellsOf(me), b: cellsOf(en), ha: me.health, hb: en.health, food: food0, t: TNOW, z: Z };
  if (!en.alive) root.b = [];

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
    const hzm = maskOf(nd.z);
    if (na >= 0 && hzm[na]) ha -= HD;
    if (nb >= 0 && hzm[nb]) hb -= HD;
    let food = nd.food;
    if (!ME_FIRST && nb >= 0 && food[nb]) { food = food.slice(); food[nb] = 0; hb = 100; B2.push(B2[B2.length - 1]); }
    if (na >= 0 && food[na]) { if (food === nd.food) food = food.slice(); food[na] = 0; ha = 100; A2.push(A2[A2.length - 1]); }
    if (ME_FIRST && nb >= 0 && food[nb]) { if (food === nd.food) food = food.slice(); food[nb] = 0; hb = 100; B2.push(B2[B2.length - 1]); }
    let deadA = na < 0 || ha <= 0 || hits(na, A2, 1, A2.length) || hits(na, B2, 1, B2.length);
    let deadB = nb < 0 || hb <= 0 || hits(nb, B2, 1, B2.length) || hits(nb, A2, 1, A2.length);
    if (!deadA && !deadB && na === nb) {
      if (A2.length > B2.length) deadB = true;
      else if (B2.length > A2.length) deadA = true;
      else deadA = deadB = true;
    }
    const t2 = nd.t + 1;
    return { a: A2, b: B2, ha, hb, food, t: t2, z: zAt(t2), dead: (deadA ? 1 : 0) | (deadB ? 2 : 0) };
  }

  // ---------- 评估：时间感知的双源 Voronoi ----------
  const freeAt = new Int16Array(N), own = new Uint8Array(N), stamp = new Int16Array(N);
  let qa = new Int32Array(N), qb = new Int32Array(N), qa2 = new Int32Array(N), qb2 = new Int32Array(N);
  function evaluate(nd) {
    const A = nd.a, B = nd.b, la = A.length, lb = B.length;
    const hzNow = maskOf(nd.z), hzF = maskOf(zAt(nd.t + 12));
    freeAt.fill(0); own.fill(0); stamp.fill(0);
    for (let k = 0; k < la; k++) { const f = la - k; if (f > freeAt[A[k]]) freeAt[A[k]] = f; }
    for (let k = 0; k < lb; k++) { const f = lb - k; if (f > freeAt[B[k]]) freeAt[B[k]] = f; }
    let na = 1, nb = 1;
    qa[0] = A[0]; qb[0] = B[0];
    own[A[0]] = 1; own[B[0]] = 2;
    let ca = 0, cb = 0, fa = -1, fb = -1, fc = -1, t = 0;
    while ((na || nb) && t < 60) {
      t++;
      let ma = 0, mb = 0;
      for (let i = 0; i < na; i++) {
        const c = qa[i];
        if (own[c] !== 1) continue;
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
          if (own[n] === 1 && stamp[n] === t) {
            // 同时到达的格子：按对撞规则归更长的一方；一样长谁也不算
            if (la > lb) continue;
            if (lb > la) { own[n] = 2; qb2[mb++] = n; continue; }
            own[n] = 3; if (fc < 0 && nd.food[n]) fc = t; continue;
          } // 同时到达：谁也不算
          if (own[n]) continue;
          own[n] = 2; stamp[n] = t; qb2[mb++] = n;
        }
      }
      for (let i = 0; i < ma; i++) {
        const n = qa2[i];
        if (own[n] !== 1) continue;
        ca += hzF[n] ? (hzNow[n] ? 0.05 : 0.3) : 1;
        if (fa < 0 && nd.food[n]) fa = t;
      }
      for (let i = 0; i < mb; i++) {
        const n = qb2[i];
        cb += hzF[n] ? (hzNow[n] ? 0.05 : 0.3) : 1;
        if (fb < 0 && nd.food[n]) fb = t;
      }
      let tmp = qa; qa = qa2; qa2 = tmp; na = ma;
      tmp = qb; qb = qb2; qb2 = tmp; nb = mb;
    }
    let s = (ca - cb) * 5;
    const ld = la - lb;
    const near = Math.max(-6, Math.min(6, ld));
    s += near * 160 + (ld - near) * 50;
    if (ca < la) s -= 3000 + (la - ca) * 120;
    if (cb < lb) s += 3000 + (lb - cb) * 120;
    // 饥饿与找食物：距离封顶，保证"吃到"永远比"守在食物旁边"更划算
    let fe = fa;
    if (fc >= 0 && (fe < 0 || fc + 2 < fe)) fe = fc + 2; // 和对手同时到的食物也算，打个折
    const fd = foodCost[A[0]];                           // 不看地盘，按血量算到最近食物的代价
    if (fd >= 0 && nd.ha <= fd) s -= 20000 + (fd - nd.ha) * 50; // 怎么走都来不及吃到
    else {
      const slack = fd >= 0 ? nd.ha - fd : nd.ha - 40;         // 吃到最近一颗后还剩多少血
      const hungry = slack < (nd.z >= 1 ? 50 : 30) || nd.ha < 40;
      if (fe >= 0 && nd.ha > fe) s -= Math.min(fe, 12) * (hungry ? 14 : ld <= 3 ? 9 : 3);
      else if (hungry) s -= Math.max(0, 30 - slack) * 40 + (fd >= 0 ? Math.min(fd, 40) * 14 : 600);
      else if (ld <= 3) s -= 120 + (fd >= 0 ? Math.min(fd, 12) * 3 : 0);
    }
    if (fb >= 0 && nd.hb <= fb) s += 6000;
    // 站在毒雾里每回合额外掉 15 血；快被毒雾盖住的地方也要早点离开
    if (hzNow[A[0]]) s -= 120 + (100 - nd.ha) * 4; else if (hzF[A[0]]) s -= 50;
    if (hzNow[B[0]]) s += 120 + (100 - nd.hb) * 4; else if (hzF[B[0]]) s += 50;
    // 毒雾起来以后双方都在挨饿，血量多的一方熬得久：血量差的分量随之加重
    s += (nd.ha - nd.hb) * (nd.z >= 1 || nd.t >= 120 ? 2.5 : 0.3);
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
    if ((++nodes & 31) === 0 && Date.now() > deadline) { aborted = true; return 0; }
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
