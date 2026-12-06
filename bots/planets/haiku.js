// Haiku 5.5 · 星域争霸
// 核心思路：
// 1. 对每颗星球做前向模拟：逐回合产兵，并把已在飞行的舰队按到港时间结算战斗，得到它未来每回合的归属与兵力。
// 2. 己方星球可派兵力 = 未来所有回合都守得住的最小兵力；出兵前后都用模拟校验，不因为出兵而丢星。
// 3. 对每个需要处理的目标（中立星、敌星、快守不住的己星），二分求出"到港时能拿下并守住"的最小兵力，
//    按 产量 × 归属系数 / (兵力 + 4 × 航程 + 4) 打分（远处目标明显扣分），贪心地一支一支下令，每派一支就重算受影响的星球。
// 4. 用 Date.now() 控制每回合的时间预算（约 12 毫秒）；不用随机数，结果完全确定。

const H_MAX = 32;        // 最远看多少回合（最远航程约 30 回合）
const BUDGET_MS = 5;     // 单次 act 的软时限（远低于 20 毫秒的目标）
const MAX_ROUNDS = 14;  // 每回合最多下几支舰队的贪心轮数（上限 30 条命令，这里更保守）

function act(state, memory) {
  const t0 = Date.now();
  const P = state.planets;
  const T = state.turns;
  const N = P.length;
  const remaining = state.maxTicks - state.tick;
  const H = Math.min(H_MAX, remaining);
  if (H < 1 || !P.length) return [];

  // 到港舰队按"几回合后到达"归入桶；Am = 己方到达量，Ae = 敌方到达量
  const Am = [], Ae = [];
  for (let i = 0; i < N; i++) { Am.push(new Array(H + 1).fill(0)); Ae.push(new Array(H + 1).fill(0)); }
  for (const f of state.fleets) {
    const k = Math.max(1, f.turnsLeft);
    if (k > H) continue;
    if (f.owner === 1) Am[f.to][k] += f.ships;
    else if (f.owner === 2) Ae[f.to][k] += f.ships;
  }
  const ships = P.map((p) => p.ships);     // 当前驻军（已扣除本回合已下的出兵）
  const owner = P.map((p) => p.owner);     // 1 己方 / 2 敌方 / 0 中立（这里 0 即 owner===0；见下方说明）

  // 引擎里中立 owner 为 0（rel 之后），己方为 1，敌方为 2；产兵只发生在 owner !== 0 的星球上。
  // 前向模拟一颗星球：第 k 步 = 先产兵（有主星）→ 再结算该步到港的部队。
  function timeline(i) {
    const o = new Array(H + 1), s = new Array(H + 1);
    let ow = owner[i], sh = ships[i];
    o[0] = ow; s[0] = sh;
    const g = P[i].growth;
    const am = Am[i], ae = Ae[i];
    for (let k = 1; k <= H; k++) {
      if (ow !== 0) sh += g;
      const mi = am[k], ei = ae[k];
      if (mi > 0 || ei > 0) {
        // 三方力量：己方、敌方、守军（守军的阵营就是星球当前归属）
        const vM = (ow === 1 ? sh : 0) + mi;
        const vE = (ow === 2 ? sh : 0) + ei;
        const vN = ow === 0 ? sh : 0;
        let win = 1, wv = vM;
        if (vE > wv) { win = 2; wv = vE; }
        if (vN > wv) { win = 0; wv = vN; }
        let sec = 0;
        if (win !== 1 && vM > sec) sec = vM;
        if (win !== 2 && vE > sec) sec = vE;
        if (win !== 0 && vN > sec) sec = vN;
        if (wv > sec) { ow = win; sh = wv - sec; }
        else sh = 0; // 平手：归属不变，守军清零
      }
      o[k] = ow; s[k] = sh;
    }
    return { o, s };
  }

  // 己方星球可外派的最大兵力：所有回合都仍归己方，且驻军不为负
  function maxSend(i, tl) {
    let m = Infinity;
    for (let k = 0; k <= H; k++) {
      if (tl.o[k] !== 1) return 0;
      if (tl.s[k] < m) m = tl.s[k];
    }
    return Math.max(0, Math.floor(m));
  }

  // 在 d 回合到达 n 艘己方舰队后，星球是否从到港起一直归己方
  function holds(i, d, n) {
    Am[i][d] += n;
    const tl = timeline(i);
    Am[i][d] -= n;
    for (let k = d; k <= H; k++) if (tl.o[k] !== 1) return false;
    return true;
  }

  const orders = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (Date.now() - t0 > BUDGET_MS) break;

    // 可派兵力
    const avail = new Array(N).fill(0);
    const mine = [];
    for (let i = 0; i < N; i++) {
      if (owner[i] !== 1) continue;
      mine.push(i);
      avail[i] = maxSend(i, timeline(i));
    }
    if (!mine.length) break;

    let best = null;
    for (let t = 0; t < N; t++) {
      const p = P[t];
      // 己方星球：只处理快守不住的（未来某回合会被夺走）
      if (owner[t] === 1) {
        const tl = timeline(t);
        let safe = true;
        for (let k = 1; k <= H; k++) if (tl.o[k] !== 1) { safe = false; break; }
        if (safe) continue;
      }
      const g = p.growth;
      const factor = owner[t] === 1 ? 2 : owner[t] === 2 ? 1.5 : 1;
      if (Date.now() - t0 > BUDGET_MS) break;
      for (const s of mine) {
        if (s === t || avail[s] < 1) continue;
        const d = T[s][t];
        if (d < 1 || d > H || d >= remaining) continue;
        const life = remaining - d;
        // 已有的到港兵力就能守住，则不必再派；用全部可派兵力也拿不下则跳过
        if (holds(t, d, 0)) continue;
        if (!holds(t, d, avail[s])) continue;
        // 二分求最小增援兵力
        let lo = 1, hi = avail[s];
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (holds(t, d, mid)) hi = mid; else lo = mid + 1;
        }
        const n = lo;
        const score = (g * factor) / (n + 4 * d + 4);
        if (!best || score > best.score) best = { score, s, t, d, n };
      }
    }
    if (!best) break;
    orders.push({ from: best.s, to: best.t, ships: best.n });
    ships[best.s] -= best.n;
    Am[best.t][best.d] += best.n;
  }
  return orders;
}
