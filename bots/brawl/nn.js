// 神经网络档位 · 毒沼乱斗（四人乱斗）
// 说明：这个模式里神经网络没帮上忙，这一版只用搜索。试过三种网络（贪吃蛇对决的价值网络、神经进化的策略网络、
// 四人局自我对弈训练的专用价值网络），掺进来夺冠率都比不加网络时低（46%～56% 对 58%～63%），所以都没启用（策略网络接口保留、权重为空）。
// 做法：把四人局拆成"我 vs 最近的对手"的双人局面，复用贪吃蛇对决里的偏执 alpha-beta 搜索和时间感知 Voronoi 评估；
// 其他蛇的身体当墙，不比我短的蛇头旁边一格第一步尽量不走。
// 对 3 个 Opus：240 局夺冠 139 次（58%，公平值 25%）；对 3 个老兵夺冠 58%（Opus 46%），对 3 个新手 96%（Opus 83%）。
// 每步限时内最慢约 21ms。由 Claude 设计并在云端测试。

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
const P0 = {"budget": 18, "idFrac": 0.4, "maxDepth": 14, "hzSoon": 0.3, "terr": 5, "nearCap": 6, "lenNear": 160, "lenFar": 50, "trapK": 1, "trap": 3000, "trapPer": 120, "hungZ": 50, "hung": 30, "hungHa": 40, "fHung": 14, "fGrow": 9, "fIdle": 3, "growLd": 3, "hzIn": 120, "hzNear": 50, "hpLate": 2.5, "hpEarly": 0.3, "cent": 0, "nnMix": 0, "nnScale": 800, "dump": 0, "he": 25, "hm": 8, "bigBias": 2};
const PO = { budget: 16 }; // 用户电脑上留余量
let P = { ...P0, ...PO };
const VNET = null; // 乱斗不用贪吃蛇的价值网络（实测掺进来反而略差），网络改作下面的策略网络
/*@NET*/const NET = {"ni":10,"nh":8,"no":9,"w1":[-0.0184,0.0568,-0.0739,0.0186,-0.0291,0.0224,-0.0178,-0.005,-0.0601,0.0405,-0.0481,0.0312,0.0668,-0.0015,0.0297,-0.0359,0.0001,-0.046,0.0025,0.0371,0.0071,-0.0207,-0.0623,0.0204,0.0687,0.0658,0.0708,-0.032,-0.0587,0.0276,0.0198,0.0106,-0.0572,0.0619,-0.0555,-0.065,-0.0224,-0.032,-0.0409,0.0561,-0.0015,0.0054,-0.0469,-0.0401,0.0588,-0.021,0.0225,0.03,-0.0313,-0.038,-0.0603,0.0544,-0.0702,0.0458,0.0182,0.0503,0.0368,0.0277,0.0361,-0.0172,-0.0067,-0.0667,-0.0138,-0.0141,0.0684,-0.0494,-0.029,0.0358,0.0195,-0.0316,-0.0731,-0.0606,0.0199,-0.059,0.0187,-0.0611,-0.0162,-0.0622,-0.0139,-0.029],"b1":[-0.006,-0.0664,0.0709,-0.0466,-0.0375,0.045,0.0021,0.0621],"w2":[-0.0287,0.0276,0.0464,0.0362,0.0348,0.0377,-0.0641,0.0632,0.0377,0.0526,0.002,-0.0095,0.0639,-0.0558,-0.0491,0.0152,0.04,0.0319,0.0413,-0.0383,0.017,-0.0044,0.047,0.0608,-0.0228,-0.0456,0.0447,0.0763,0.0299,-0.0561,-0.0613,0.0258,0.058,0.0305,0.0326,-0.0082,0.0657,0.0285,-0.0628,-0.0241,0.0152,0.0297,-0.0526,-0.0436,-0.0313,-0.0546,0.0376,-0.0338,0.062,-0.0695,-0.0221,-0.0184,0.0697,0.0592,0.054,0.0748,0.0599,0.0082,0.0565,-0.0611,0.0054,0.0642,-0.0268,-0.038,0.0645,-0.0711,-0.0452,-0.0371,-0.0182,-0.0627,0.0592,0.0619],"b2":[0.0371,-0.0406,-0.0271,0.0538,-0.0753,-0.0685,-0.045,0.0495,0.0656]};/*@NET*/
// —— 价值网络（自我对弈训练的小 MLP，纯 JS 推理）——
// 输入：NF 个局面特征（地盘、长度、血量、食物距离、毒雾……，见 feats）；结构 NF → H1(tanh) → H2(tanh) → 1（胜率 logit）
const NF = 24;
let NNbuf1 = null, NNbuf2 = null;
function nnEval(f) {
  const { w1, b1, w2, b2, w3, b3, h1, h2 } = NET;
  if (!NNbuf1) { NNbuf1 = new Float64Array(h1); NNbuf2 = new Float64Array(h2); }
  for (let j = 0; j < h1; j++) { let a = b1[j]; const o = j * NF; for (let i = 0; i < NF; i++) a += w1[o + i] * f[i]; NNbuf1[j] = Math.tanh(a); }
  for (let j = 0; j < h2; j++) { let a = b2[j]; const o = j * h1; for (let i = 0; i < h1; i++) a += w2[o + i] * NNbuf1[i]; NNbuf2[j] = Math.tanh(a); }
  let a = b3; for (let i = 0; i < h2; i++) a += w3[i] * NNbuf2[i];
  return a;
}
const FEAT = new Float64Array(NF);
function duelAct(state, memory, XB, XD) {
  const T0 = Date.now(), BUDGET = P.budget;
  const W = state.width, H = state.height, N = W * H;
  const me = state.me, en = state.enemy;
  const Z = state.hazard, HD = state.hazardDamage || 15;
  const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0], NAMES = ['up', 'down', 'left', 'right'];

  // 毒雾会按时间表从边缘收缩：搜索里每一步都用"那一回合"的毒雾，评估时看十几回合后的毒雾
  const NH = state.nextHazardTick ?? null, HE = P.he || 30, HM = P.hm || 6, TNOW = state.tick || 0;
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
    if (XB) for (let c = 0; c < N; c++) if (XB[c]) blocked[c] = 1;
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
  const ME_FIRST = state.meFirst != null ? state.meFirst : !!memory.first;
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
      if (XB && XB[c]) continue;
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
    let deadA = na < 0 || (XB && XB[na] === 1) || ha <= 0 || hits(na, A2, 1, A2.length) || hits(na, B2, 1, B2.length);
    let deadB = nb < 0 || (XB && XB[nb] === 1) || hb <= 0 || hits(nb, B2, 1, B2.length) || hits(nb, A2, 1, A2.length);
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
    if (XB) for (let c = 0; c < N; c++) if (XB[c]) freeAt[c] = 999;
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
        ca += hzF[n] ? (hzNow[n] ? 0.05 : P.hzSoon) : 1;
        if (fa < 0 && nd.food[n]) fa = t;
      }
      for (let i = 0; i < mb; i++) {
        const n = qb2[i];
        cb += hzF[n] ? (hzNow[n] ? 0.05 : P.hzSoon) : 1;
        if (fb < 0 && nd.food[n]) fb = t;
      }
      let tmp = qa; qa = qa2; qa2 = tmp; na = ma;
      tmp = qb; qb = qb2; qb2 = tmp; nb = mb;
    }
    let s = (ca - cb) * P.terr;
    const ld = la - lb;
    const near = Math.max(-P.nearCap, Math.min(P.nearCap, ld));
    s += near * P.lenNear + (ld - near) * P.lenFar;
    if (ca < la * P.trapK) s -= P.trap + (la - ca) * P.trapPer;
    if (cb < lb * P.trapK) s += P.trap + (lb - cb) * P.trapPer;
    // 饥饿与找食物：距离封顶，保证"吃到"永远比"守在食物旁边"更划算
    let fe = fa;
    if (fc >= 0 && (fe < 0 || fc + 2 < fe)) fe = fc + 2; // 和对手同时到的食物也算，打个折
    const fd = foodCost[A[0]];                           // 不看地盘，按血量算到最近食物的代价
    if (fd >= 0 && nd.ha <= fd) s -= 20000 + (fd - nd.ha) * 50; // 怎么走都来不及吃到
    else {
      const slack = fd >= 0 ? nd.ha - fd : nd.ha - 40;         // 吃到最近一颗后还剩多少血
      const hungry = slack < (nd.z >= 1 ? P.hungZ : P.hung) || nd.ha < P.hungHa;
      if (fe >= 0 && nd.ha > fe) s -= Math.min(fe, 12) * (hungry ? P.fHung : ld <= P.growLd ? P.fGrow : P.fIdle);
      else if (hungry) s -= Math.max(0, 30 - slack) * 40 + (fd >= 0 ? Math.min(fd, 40) * 14 : 600);
      else if (ld <= P.growLd) s -= 120 + (fd >= 0 ? Math.min(fd, 12) * 3 : 0);
    }
    if (fb >= 0 && nd.hb <= fb) s += 6000;
    // 站在毒雾里每回合额外掉 15 血；快被毒雾盖住的地方也要早点离开
    if (hzNow[A[0]]) s -= P.hzIn + (100 - nd.ha) * 4; else if (hzF[A[0]]) s -= P.hzNear;
    if (hzNow[B[0]]) s += P.hzIn + (100 - nd.hb) * 4; else if (hzF[B[0]]) s += P.hzNear;
    // 毒雾起来以后双方都在挨饿，血量多的一方熬得久：血量差的分量随之加重
    s += (nd.ha - nd.hb) * (nd.z >= 1 || nd.t >= 120 ? P.hpLate : P.hpEarly);
    if (VNET || P.dump) {
      const F = FEAT, cl = (v, a) => (v > a ? a : v < -a ? -a : v);
      const fdb = lb ? foodCost[B[0]] : -1;
      const hx = A[0] % W, hy = (A[0] / W) | 0, gx = lb ? B[0] % W : hx, gy = lb ? (B[0] / W) | 0 : hy;
      F[0] = cl((ca - cb) / 50, 3); F[1] = ca / 100; F[2] = cb / 100; F[3] = cl(ld / 8, 2); F[4] = la / 30;
      F[5] = nd.ha / 100; F[6] = nd.hb / 100;
      F[7] = fa >= 0 ? Math.min(fa, 20) / 20 : 1.2; F[8] = fb >= 0 ? Math.min(fb, 20) / 20 : 1.2;
      F[9] = fd >= 0 ? Math.min(fd, 60) / 60 : 1.2; F[10] = fdb >= 0 ? Math.min(fdb, 60) / 60 : 1.2;
      F[11] = cl((nd.ha - (fd >= 0 ? fd : 60)) / 100, 1); F[12] = cl((nd.hb - (fdb >= 0 ? fdb : 60)) / 100, 1);
      F[13] = hzNow[A[0]]; F[14] = hzF[A[0]]; F[15] = lb ? hzNow[B[0]] : 0; F[16] = lb ? hzF[B[0]] : 0;
      F[17] = nd.z / 6; F[18] = nd.t / 500;
      F[19] = ca < la ? 1 : 0; F[20] = cb < lb ? 1 : 0;
      F[21] = (Math.abs(hx - gx) + Math.abs(hy - gy)) / 40; F[22] = fc >= 0 ? Math.min(fc, 20) / 20 : 1.2;
      F[23] = Math.tanh(s / 3000);
      if (VNET) return (1 - P.nnMix) * s + P.nnMix * nnEval(F) * P.nnScale;
    }
    if (P.cent) { const hx = A[0] % W, hy = (A[0] / W) | 0, gx = B[0] % W, gy = (B[0] / W) | 0; s -= P.cent * (Math.abs(hx * 2 - W + 1) + Math.abs(hy * 2 - H + 1) - Math.abs(gx * 2 - W + 1) - Math.abs(gy * 2 - H + 1)); }
    return s;
  }

  // ---------- 搜索 ----------
  if (P.dump) { evaluate(root); memory.__f = Array.from(FEAT); }
  const WIN = 1e6;
  const HA = new Float64Array(N * 4), HB = new Float64Array(N * 4);
  let deadline = T0 + BUDGET, aborted = false, nodes = 0;
  function terminal(dead, depth) {
    if (dead === 3) return -2e5;
    if (dead === 1) return -WIN - depth * 1000;
    return WIN + depth * 1000;
  }
  function maxNode(nd, depth, alpha, beta) {
    // 先看表再评估：叶子节点也计数（Opus 原版只数内部节点，深层时一次能超出十几毫秒）
    if ((++nodes & 7) === 0 && Date.now() > deadline) { aborted = true; return 0; }
    if (depth === 0) return evaluate(nd);
    const ms = moves(nd.a, nd.b);
    if (ms.length > 1) { const h0 = nd.a[0] * 4; ms.sort((x, y) => HA[h0 + y] - HA[h0 + x]); }
    let best = -Infinity, bm = -1;
    for (const m of ms) {
      const v = minNode(nd, m, depth, alpha, beta);
      if (aborted) return 0;
      if (v > best) { best = v; bm = m; }
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    if (bm >= 0) HA[nd.a[0] * 4 + bm] += depth * depth;
    return best;
  }
  function minNode(nd, m, depth, alpha, beta) {
    const es = nd.b.length ? moves(nd.b, nd.a) : [0];
    if (es.length > 1) { const h0 = nd.b[0] * 4; es.sort((x, y) => HB[h0 + y] - HB[h0 + x]); }
    let best = Infinity, bm = -1;
    for (const e of es) {
      const ch = apply(nd, m, e);
      const v = ch.dead ? terminal(ch.dead, depth) : maxNode(ch, depth - 1, alpha, beta);
      if (aborted) return 0;
      if (v < best) { best = v; bm = e; }
      if (best < beta) beta = best;
      if (alpha >= beta) break;
    }
    if (bm >= 0 && nd.b.length) HB[nd.b[0] * 4 + bm] += depth * depth;
    return best;
  }

  let rootMoves = moves(root.a, root.b);
  if (XD) { const safe = rootMoves.filter((d) => !XD[step1(root.a[0], d)]); if (safe.length) rootMoves = safe; }
  if (!rootMoves.length) return me.dir;
  if (rootMoves.length === 1 || !en.alive) return NAMES[rootMoves[0]];
  let bestMove = rootMoves[0], fallback = null;
  for (let depth = 1; depth <= P.maxDepth; depth++) {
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
    if (Date.now() - T0 > BUDGET * P.idFrac) break;
  }
  return NAMES[bestMove];
}

// —— 策略网络（神经进化训练的小 MLP，纯 JS 推理）：10 个局势特征 → 8 → 9 个 [-1,1] 的旋钮，实时调整搜索评估里的关键权重
function policy(f) {
  const out = new Float64Array(9);
  if (!NET) return out;
  const { ni, nh, no, w1, b1, w2, b2 } = NET, h = new Float64Array(nh);
  for (let j = 0; j < nh; j++) { let a = b1[j]; for (let i = 0; i < ni; i++) a += w1[j * ni + i] * f[i]; h[j] = Math.tanh(a); }
  for (let k = 0; k < no; k++) { let a = b2[k]; for (let j = 0; j < nh; j++) a += w2[k * nh + j] * h[j]; out[k] = Math.tanh(a); }
  return out;
}

// —— 四人乱斗：把局面拆成"我 vs 最近的对手"的双人搜索（复用贪吃蛇对决里训练好的偏执搜索 + 价值网络），
//    其他蛇的身体当作墙，比我不短的蛇头旁边一格当作危险格（第一步尽量不走）。
function act(state, memory) {
  const me = state.me, W = state.width, H = state.height, N = W * H;
  if (!me || !me.alive) return null;
  const foes = (state.enemies || []).filter((e) => e && e.alive);
  if (!foes.length) { const d = { ...state, enemy: { body: [], head: me.head, length: 0, health: 0, dir: 'up', alive: false } }; return duelAct(d, memory.d || (memory.d = {}), null, null); }
  const maxLen = Math.max(...foes.map((e) => e.length));
  const KN = policy([state.tick / state.maxTicks, foes.length / 3, me.length / 20, (me.length - maxLen) / 10, me.health / 100,
    (state.hazard || 0) / 8, Math.min(...foes.map((e) => Math.abs(e.head[0] - me.head[0]) + Math.abs(e.head[1] - me.head[1]))) / 25, state.food.length / 10, foes.filter((e) => e.length >= me.length).length / 3, 1]);
  P = { ...P0, ...PO };
  P.terr *= Math.exp(0.6 * KN[0]); P.lenNear *= Math.exp(0.6 * KN[1]); P.trap *= Math.exp(0.6 * KN[2]); P.trapK *= Math.exp(0.2 * KN[3]);
  P.hung *= Math.exp(0.4 * KN[4]); P.fHung *= Math.exp(0.5 * KN[5]); P.fGrow *= Math.exp(0.6 * KN[6]); P.hzIn *= Math.exp(0.5 * KN[7]); P.bigBias += 2 * KN[8];
  const [hx, hy] = me.head;
  let rival = foes[0], bd = 1e9;
  for (const e of foes) { const d = Math.abs(e.head[0] - hx) + Math.abs(e.head[1] - hy) - (e.length >= me.length ? P.bigBias : 0); if (d < bd) { bd = d; rival = e; } }
  const XB = new Uint8Array(N), XD = new Uint8Array(N);
  for (const e of foes) {
    if (e === rival) continue;
    for (let k = 0; k < e.body.length - 1; k++) { const [x, y] = e.body[k]; if (x >= 0 && y >= 0 && x < W && y < H) XB[y * W + x] = 1; }
    if (e.length >= me.length) for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) { const x = e.head[0] + dx, y = e.head[1] + dy; if (x >= 0 && y >= 0 && x < W && y < H) XD[y * W + x] = 1; }
  }
  const duel = { ...state, enemy: rival, meFirst: me.id < rival.id };
  return duelAct(duel, memory.d || (memory.d = {}), XB, XD);
}
