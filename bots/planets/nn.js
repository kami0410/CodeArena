// 神经网络超级机器人 · 星域争霸
// 在 Opus 5.5 擂主程序的基础上，由 Claude 设计并在云端训练：策略网络实时调整手写策略的 9 个关键旋钮
// 网络：10 个全局局势特征 → 8 → 9 个旋钮（169 个参数）
// 训练：神经进化（OpenAI-ES，对称采样）70 代，对手为 Opus；全零权重时与 Opus 完全一致
// 对 Opus 5.5：新种子 100 局 74 胜 2 平 24 负；对其他模型的程序 60 局全胜（Opus 本身也全胜）
// 推理是手写的纯 JS 矩阵乘法，零依赖；以下保留原 Opus 程序的注释。

// 神经网络 · 原版 Opus 5.5 · 星域争霸
// 思路（参考 2010 Google AI Challenge Planet Wars 前几名公开的做法）：
// 1. 精确推演：按规则把每颗星未来 HZ 回合的归属与兵力算出来（含所有在飞舰队）。
// 2. 可用兵力：某颗星在推演里一直是我的，它能抽走的兵 = 未来最低驻军；
//    再扣掉"敌人现在全力来打"时守住所需的预备队（考虑我方邻星能赶来支援）。
// 3. 防守优先：推演里会丢的星，算出在丢失那一回合前补多少兵能守住，就近调兵。
// 4. 进攻 / 扩张统一用"净收益"打分：对目标做带我方新舰队的推演，
//    收益 = 推演末尾该星对（我 − 敌）兵力差的改变 − 派出的兵，
//    天然包含：敌星是对等交换 + 产量翻转，中立星要付守军，回本不了的不打。
//    敌人正在打的中立星，安排在敌军到达后一回合到达——白捡（狙击）。
// 5. 拿下后守不住的中立星（敌方兵力能更快压过来）打折。
// 6. 后方用不上的兵，沿着离敌人更近的己方星一跳一跳往前线送。
const NET = {"ni":10,"nh":8,"no":9,"w1":[0.2054,0.3754,0.2502,-0.0012,0.4155,0.1458,0.2853,0.3076,-0.3079,-0.0383,0.3027,-0.5188,0.6771,0.41,0.444,0.746,0.5672,-0.1618,0.0788,0.2447,0.2883,0.1573,0.5892,0.0238,-0.5313,-0.5212,-0.8507,-0.1451,0.0987,0.1962,-0.0452,-0.2166,-0.354,0.1474,0.3352,-0.2886,-0.6003,-0.0486,0.2699,0.3844,-0.3304,0.301,0.1854,-0.3355,-0.38,-0.0783,-0.5104,0.2198,0.103,-0.2392,0.5337,0.0123,0.4687,-0.2215,0.1933,0.2305,-0.1767,0.591,0.3896,-0.7459,-0.3399,-0.057,0.5118,0.113,-0.1819,-0.9001,-0.5751,-0.3498,0.2379,0.1142,0.2479,-0.1052,-0.3833,0.2548,0.3186,0.2815,0.0571,-0.0698,-0.4066,0.6571],"b1":[-0.9837,0.1803,0.4223,0.0909,-0.709,0.3845,0.5935,-0.1155],"w2":[0.2792,-0.0063,0.3686,0.1038,0.3181,-0.6559,0.1899,0.7423,0.0969,-0.0847,-0.2006,0.1468,-0.3381,0.1716,0.531,-0.7306,-0.2577,0.0017,0.7851,0.0118,-0.6867,0.0615,-0.2287,0.0057,0.4895,0.198,-0.1769,0.2317,0.2765,-0.0819,1.0079,0.3395,0.1616,0.476,0.4665,0.0059,0.6081,0.6218,0.242,0.0158,0.0634,-0.0941,-0.1294,-0.831,0.4607,0.1746,0.1862,0.592,0.3383,0.4715,-0.6069,-0.4932,0.3709,0.2321,-0.3169,-0.3582,-0.0519,0.4189,0.3659,-0.1472,0.9032,-0.3944,0.1651,-0.5042,0.3476,-0.3328,0.2488,0.3137,-0.0692,-0.3745,-0.2837,0.0023],"b2":[-0.3204,-0.0001,0.2943,0.1363,-0.005,0.1894,0.4085,-0.3353,-0.9135]};
// —— 策略网络（神经进化训练的小 MLP，纯 JS 推理）——
// 输入 10 个局势特征（剩余回合、兵力占比、产量占比、星球数、在飞舰队……），输出 9 个 [-1,1] 的"旋钮"，
// 实时调整手写策略的关键参数（视野外产量折算、预备队比例、进攻打分里的成本与航程惩罚、守不住时的折扣、前送条件……）。
// 权重用进化策略（OpenAI-ES）在和 Opus 的对局里训练；全零权重时行为与 Opus 完全一致。
function policy(f) {
  const out = new Float64Array(9);
  if (!NET) return out;
  const { ni, nh, no, w1, b1, w2, b2 } = NET, h = new Float64Array(nh);
  for (let j = 0; j < nh; j++) { let a = b1[j]; for (let i = 0; i < ni; i++) a += w1[j * ni + i] * f[i]; h[j] = Math.tanh(a); }
  for (let k = 0; k < no; k++) { let a = b2[k]; for (let j = 0; j < nh; j++) a += w2[k * nh + j] * h[j]; out[k] = Math.tanh(a); }
  return out;
}
function act(state, memory) {
  const P = state.planets, F = state.fleets, TT = state.turns, n = P.length;
  const R = state.maxTicks - state.tick;
  if (R <= 0) return [];
  const mineIds = [], enIds = [];
  for (const p of P) {
    if (p.owner === 1) mineIds.push(p.id);
    else if (p.owner === 2) enIds.push(p.id);
  }
  if (!mineIds.length) return [];

  let maxD = 1;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (TT[a][b] > maxD) maxD = TT[a][b];
  let ms0 = 0, es0 = 0, mg0 = 0, eg0 = 0, mf0 = 0, ef0 = 0;
  for (const p of P) { if (p.owner === 1) { ms0 += p.ships; mg0 += p.growth; } else if (p.owner === 2) { es0 += p.ships; eg0 += p.growth; } }
  for (const fl of F) { if (fl.owner === 1) mf0 += fl.ships; else if (fl.owner === 2) ef0 += fl.ships; }
  const KN = policy([R / state.maxTicks, (ms0 + mf0) / Math.max(1, ms0 + mf0 + es0 + ef0), mg0 / Math.max(1, mg0 + eg0), mineIds.length / n, enIds.length / n,
    mf0 / Math.max(1, ms0 + mf0), ef0 / Math.max(1, es0 + ef0), Math.min(maxD, 30) / 30, state.tick < 30 ? 1 : 0, 1]);
  const EXTF = 0.6 * Math.exp(0.6 * KN[0]), HZX = Math.round(12 + 6 * KN[1]), COSTK = 6 * Math.exp(0.8 * KN[2]), TPEN = 0.04 * Math.exp(0.8 * KN[3]);
  const UNSAFEF = 0.5 + 0.4 * KN[4], REINF = 0.75 * Math.exp(0.4 * KN[5]), SAFEWIN = 10 + Math.round(5 * KN[6]), FWDSLACK = 3 + Math.round(2 * KN[7]), RESF = Math.exp(0.5 * KN[8]);
  const HZ = Math.max(1, Math.min(R, maxD + HZX));
  const L = HZ + 1;
  const EXT = Math.min(R - HZ, 50) * EXTF; // 视野外的产量只算一部分

  const AM = new Int32Array(n * L), AE = new Int32Array(n * L);
  for (const f of F) {
    if (f.turnsLeft < 1 || f.turnsLeft > HZ) continue;
    (f.owner === 1 ? AM : AE)[f.to * L + f.turnsLeft] += f.ships;
  }

  // ---------- 单星推演 ----------
  const so = new Int8Array(L), ss = new Int32Array(L), add = new Int32Array(L), addE = new Int32Array(L);
  function sim(id, s0, useAdd) {
    const g = P[id].growth, b = id * L;
    let o = P[id].owner, s = s0;
    so[0] = o; ss[0] = s;
    for (let k = 1; k < L; k++) {
      if (o !== 0) s += g;
      const m = AM[b + k] + (useAdd ? add[k] : 0), e = AE[b + k] + (useAdd ? addE[k] : 0);
      if (m || e) {
        // 参战方：星球主人（带守军）+ 到达的各方
        let a0 = -1, a1 = -1, a2 = -1; // -1 表示不在场
        if (o === 0) a0 = s; else if (o === 1) a1 = s; else a2 = s;
        if (m) a1 = (a1 < 0 ? 0 : a1) + m;
        if (e) a2 = (a2 < 0 ? 0 : a2) + e;
        // 找第一、第二
        let bo = -1, bf = -1, sf = -1;
        if (a0 >= 0) { bo = 0; bf = a0; }
        if (a1 >= 0) { if (a1 > bf) { sf = bf; bo = 1; bf = a1; } else if (a1 > sf) sf = a1; }
        if (a2 >= 0) { if (a2 > bf) { sf = bf; bo = 2; bf = a2; } else if (a2 > sf) sf = a2; }
        if (sf < 0) { o = bo; s = bf; }
        else if (bf > sf) { o = bo; s = bf - sf; }
        else s = 0; // 平手：归属不变
      }
      so[k] = o; ss[k] = s;
    }
  }
  const endVal = (id) => {
    const o = so[HZ];
    if (o === 1) return ss[HZ] + P[id].growth * EXT;
    if (o === 2) return -(ss[HZ] + P[id].growth * EXT);
    return 0;
  };

  // ---------- 基线推演、可用兵力 ----------
  const baseS = new Int32Array(n * L);
  const avail0 = new Int32Array(n), avail = new Int32Array(n), lostAt = new Int32Array(n);
  for (const id of mineIds) {
    sim(id, P[id].ships, false);
    let mn = P[id].ships, lost = 0;
    for (let k = 0; k <= HZ; k++) {
      baseS[id * L + k] = ss[k];
      if (!lost && k && so[k] !== 1) lost = k;
      if (!lost && ss[k] < mn) mn = ss[k];
    }
    lostAt[id] = lost;
    avail0[id] = lost ? 0 : Math.max(0, Math.min(P[id].ships, mn));
  }
  // 预备队：最强的那颗敌星此刻全力来打，我这颗星 + 能赶到的邻星支援，能否守住
  // （不把所有敌星加起来：那样一落后就会永远不敢动）
  const KR = Math.min(HZ, maxD + 2);
  const margin = new Float64Array(n);
  for (const id of mineIds) {
    if (lostAt[id]) { margin[id] = -1; continue; }
    let mg = avail0[id];
    for (let k = 1; k <= KR; k++) {
      let strike = 0;
      for (const e of enIds) {
        const d = TT[e][id];
        if (d <= k) strike = Math.max(strike, P[e].ships + P[e].growth * (k - d));
      }
      if (!strike) continue;
      let sup = 0;
      for (const m of mineIds) {
        if (m === id || lostAt[m]) continue;
        const d = TT[m][id] + 1;
        if (d <= k) sup += avail0[m] + P[m].growth * (k - d);
      }
      const v = baseS[id * L + k] + sup - strike * RESF;
      if (v < mg) mg = v;
    }
    margin[id] = mg;
    avail[id] = Math.max(0, Math.min(avail0[id], Math.floor(mg)));
  }

  const orders = [];
  const shipsNow = new Int32Array(n);
  for (const p of P) shipsNow[p.id] = p.ships;
  const send = (from, to, k) => {
    k = Math.floor(k);
    if (k < 1 || orders.length >= 30) return false;
    orders.push({ from, to, ships: k });
    shipsNow[from] -= k;
    avail0[from] = Math.max(0, avail0[from] - k);
    avail[from] = Math.max(0, Math.min(avail[from] - k, avail0[from]));
    const d = TT[from][to];
    if (d <= HZ) AM[to * L + d] += k;
    return true;
  };

  // ---------- 防守 ----------
  const threatened = mineIds.filter((id) => lostAt[id]).sort((a, b) => P[b].growth - P[a].growth || lostAt[a] - lostAt[b]);
  for (const id of threatened) {
    const kL = lostAt[id];
    const helpers = mineIds.filter((q) => q !== id && !lostAt[q] && avail0[q] > 0 && TT[q][id] <= kL).sort((a, b) => TT[a][id] - TT[b][id]);
    let cap = 0;
    for (const q of helpers) cap += avail0[q];
    if (!cap) continue;
    const holds = (x) => {
      add.fill(0); addE.fill(0); add[kL] = x;
      sim(id, P[id].ships, true);
      for (let k = kL; k <= HZ; k++) if (so[k] !== 1) return false;
      return true;
    };
    if (!holds(cap)) continue; // 救不回来：留着守军对等消耗，之后再找机会反抢
    let lo = 1, hi = cap;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (holds(mid)) hi = mid; else lo = mid + 1; }
    let need = lo;
    for (const q of helpers) {
      if (need <= 0) break;
      const k = Math.min(avail0[q], need);
      if (send(q, id, k)) need -= k;
    }
    lostAt[id] = 0;
  }

  // ---------- 进攻 / 扩张 ----------
  function enemyStrike(id, k) {
    let s = 0;
    for (const e of enIds) {
      const d = TT[e][id];
      if (d <= k) s += P[e].ships + P[e].growth * (k - d);
    }
    return s;
  }
  function tryAlloc(id, set, need, nearFirst) {
    const alloc = [];
    let left = need;
    const order = nearFirst ? set : set.slice().reverse();
    for (const q of order) {
      if (left <= 0) break;
      const k = Math.min(avail[q], left);
      if (k > 0) { alloc.push([q, k]); left -= k; }
    }
    if (left > 0) return null;
    add.fill(0);
    for (const [q, k] of alloc) add[TT[q][id]] += k;
    sim(id, P[id].ships, true);
    return so[HZ] === 1 ? alloc : null;
  }
  // 敌人看到我的舰队后，能在 T 回合内调来增援的兵力（按 75% 估）
  function reinf(id, T) {
    let s = 0;
    for (const e of enIds) {
      if (e === id) continue;
      const d = TT[e][id] + 1;
      if (d <= T) s += P[e].ships + P[e].growth * (T - d);
    }
    return Math.floor(s * REINF);
  }
  function evalPlan(id, set, sum, T, baseVal, enemyHeld) {
    // 目标在我到达前一直是敌人的：假设对方会把来得及的兵都调过来守
    addE.fill(0);
    if (enemyHeld) addE[T] = reinf(id, T);
    const ok = (x) => { add.fill(0); add[T] = x; sim(id, P[id].ships, true); return so[HZ] === 1; };
    if (!ok(sum)) return null;
    let lo = 1, hi = sum;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (ok(mid)) hi = mid; else lo = mid + 1; }
    let need = lo, alloc = null;
    for (let tries = 0; tries < 4 && !alloc; tries++) {
      alloc = tryAlloc(id, set, need, true) || tryAlloc(id, set, need, false);
      if (!alloc) { if (need >= sum) return null; need = Math.min(sum, Math.ceil(need * 1.2) + 2); }
    }
    if (!alloc) return null;
    // so/ss 现在是带这份分配的推演
    let delta = endVal(id) - baseVal - need;
    // 拿下的时刻、拿下前是不是中立
    let tc = HZ;
    while (tc > 0 && so[tc - 1] === 1) tc--;
    const wasNeutral = tc > 0 ? so[tc - 1] === 0 : P[id].owner === 0;
    // 拿下后的 10 回合里，敌人能调来的兵（各星现有 + 产兵）和我能调来的兵比一比
    if (tc <= HZ && enIds.length) {
      for (const [q, k] of alloc) shipsNow[q] -= k;
      let unsafe = false;
      const kEnd = Math.min(HZ, tc + SAFEWIN);
      for (let k = tc; k <= kEnd && !unsafe; k++) {
        const strike = enemyStrike(id, k);
        if (!strike) continue;
        let mineK = so[k] === 1 ? ss[k] : 0;
        for (const m of mineIds) {
          if (m === id) continue;
          const d = TT[m][id] + 1;
          if (d <= k) mineK += Math.max(0, shipsNow[m]) + P[m].growth * (k - d);
        }
        if (strike > mineK) unsafe = true;
      }
      for (const [q, k] of alloc) shipsNow[q] += k;
      if (unsafe) {
        if (wasNeutral) return null; // 白送：敌人更快、兵更多，拿下也会被抢走
        delta *= UNSAFEF;
      }
    }
    if (delta <= 0) return null;
    return { id, alloc, need, delta, score: delta / (need + COSTK) / (1 + TPEN * T) };
  }

  const done = new Uint8Array(n);
  for (let iter = 0; iter < 7 && orders.length < 28; iter++) {
    let best = null;
    for (let id = 0; id < n; id++) {
      if (done[id]) continue;
      const p = P[id];
      sim(id, p.ships, false);
      if (so[HZ] === 1) continue; // 推演里已经是我的
      const baseVal = endVal(id);
      const baseOwn = so.slice();
      let lastE = 0;
      for (let k = 1; k <= HZ; k++) if (AE[id * L + k]) lastE = k;
      const srcs = [];
      for (const q of mineIds) if (q !== id && avail[q] > 0 && TT[q][id] <= HZ) srcs.push(q);
      if (!srcs.length) continue;
      srcs.sort((a, b) => TT[a][id] - TT[b][id]);
      if (srcs.length > 7) srcs.length = 7;
      const lows = [1];
      if (lastE && p.owner === 0) lows.push(lastE + 1);
      for (const lo of lows) {
        const set = [];
        let sum = 0;
        for (let j = 0; j < srcs.length; j++) {
          const q = srcs[j], d = TT[q][id];
          if (d < lo) continue;
          set.push(q); sum += avail[q];
          if (j + 1 < srcs.length && TT[srcs[j + 1]][id] === d) continue;
          const plan = evalPlan(id, set, sum, d, baseVal, baseOwn[d - 1] === 2);
          if (plan && (!best || plan.score > best.score)) best = plan;
        }
      }
    }
    if (!best) break;
    for (const [q, k] of best.alloc) send(q, best.id, k);
    done[best.id] = 1;
  }

  // ---------- 后方兵力前送 ----------
  if (enIds.length && R > 6) {
    const de = new Int32Array(n);
    for (const id of mineIds) {
      let m = 1e9;
      for (const e of enIds) if (TT[id][e] < m) m = TT[id][e];
      de[id] = m;
    }
    for (const q of mineIds) {
      if (avail[q] < 3 || lostAt[q]) continue;
      let hop = -1;
      for (const r of mineIds) {
        if (r === q || lostAt[r] || de[r] >= de[q]) continue;
        if (TT[q][r] + de[r] > de[q] + FWDSLACK) continue; // 不顺路
        if (hop < 0 || TT[q][r] < TT[q][hop] || (TT[q][r] === TT[q][hop] && de[r] < de[hop])) hop = r;
      }
      if (hop >= 0 && TT[q][hop] < R) send(q, hop, avail[q]);
    }
  }
  return orders;
}
