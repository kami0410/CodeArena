// Sonnet 5.5 · 星域争霸
// 核心思路：
// 1) 按"已知在途舰队"对每颗星精确前推时间线（产兵→到港结算，与引擎同序），得到各回合的归属与驻军。
// 2) 防守：时间线显示会失守的己方星，就近调兵并保证在失守前到达；可外派兵力 = 时间线上的最小驻军。
// 3) 进攻/扩张：对每个 (出发星, 目标) 二分求"到达后能稳稳拿下"的最小兵力（含敌人刚占下中立星后补刀），
//    按 收益(产量×剩余回合，敌星翻倍) / (兵力+航程) 贪心排序，每回合多次下令。
// 4) 终局不发回不了本的远征；超时比总兵力，所以保守保兵。
const PR = /*PR*/{ resBase: 0, resG: 0, resNear: 9, margE: 0.5, margN: 0, contest: 1, dw: 3 }/*PR*/;
function act(state, memory) {
  const P = state.planets, T = state.turns, N = P.length;
  const tick = state.tick, remaining = state.maxTicks - tick;
  let anyMine = false;
  for (const p of P) if (p.owner === 1) { anyMine = true; break; }
  if (!anyMine) return [];
  let H = 4;
  for (const f of state.fleets) if (f.turnsLeft > H) H = f.turnsLeft;
  H = Math.min(remaining, H + 10);
  if (H < 1) return [];
  const mineAll = P.filter((p) => p.owner === 1);
  let baseOwn = [];

  // 到港表：A1[pid][k] 我方到达量，A2 敌方到达量
  const A1 = P.map(() => new Array(H + 1).fill(0)), A2 = P.map(() => new Array(H + 1).fill(0));
  const add = (to, t, o, n) => { if (t <= H) (o === 1 ? A1 : A2)[to][t] += n; };
  for (const f of state.fleets) add(f.to, f.turnsLeft, f.owner, f.ships);

  const sOwn = new Array(H + 1), sSh = new Array(H + 1);
  // 前推；结果写入 sOwn/sSh。extraT>0 时叠加一支我方舰队。
  function sim(p, a1, a2, extraT, extraN) {
    let o = p.owner, s = p.ships;
    sOwn[0] = o; sSh[0] = s;
    for (let k = 1; k <= H; k++) {
      if (o !== 0) s += p.growth;
      let m = a1[k], e = a2[k];
      if (k === extraT) m += extraN;
      if (m || e) {
        let g1 = m, g2 = e, g0 = 0;
        if (o === 1) g1 += s; else if (o === 2) g2 += s; else g0 = s;
        // 参与阵营：驻军阵营 + 有兵到达的阵营
        const has1 = o === 1 || m > 0, has2 = o === 2 || e > 0, has0 = o === 0;
        let n = (has1 ? 1 : 0) + (has2 ? 1 : 0) + (has0 ? 1 : 0);
        if (n === 1) { s = g1 + g2 + g0; }
        else {
          // 三方：取最大与次大
          const f = [];
          if (has1) f.push([1, g1]);
          if (has2) f.push([2, g2]);
          if (has0) f.push([0, g0]);
          // 保持引擎的并列规则：驻军阵营排最前
          f.sort((x, y) => y[1] - x[1] || (x[0] === o ? -1 : y[0] === o ? 1 : 0));
          if (f[0][1] > f[1][1]) { o = f[0][0]; s = f[0][1] - f[1][1]; } else s = 0;
        }
      }
      sOwn[k] = o; sSh[k] = s;
    }
  }
  const stable = () => { for (let k = 1; k <= H; k++) if (sOwn[k] !== 1) return false; return true; };

  const minSh = new Array(N).fill(0), firstLoss = new Array(N).fill(-1), holdAll = new Array(N).fill(false);
  const avail = new Array(N).fill(0);
  const reserve = new Array(N).fill(0);
  const enemyPl = P.filter((p) => p.owner === 2);
  for (const p of mineAll) { let de = 99; for (const e of enemyPl) if (T[e.id][p.id] < de) de = T[e.id][p.id]; reserve[p.id] = de <= PR.resNear ? Math.round(PR.resBase + PR.resG * p.growth) : 0; }
  function refresh(i) {
    const p = P[i];
    sim(p, A1[i], A2[i], 0, 0);
    let m = p.ships, loss = -1;
    for (let k = 1; k <= H; k++) { if (sOwn[k] !== 1 && loss < 0) loss = k; if (sSh[k] < m) m = sSh[k]; }
    firstLoss[i] = p.owner === 1 ? loss : -1;
    holdAll[i] = p.owner === 1 && loss < 0;
    minSh[i] = m;
    avail[i] = p.owner === 1 && loss < 0 ? Math.max(0, Math.min(p.ships, m - reserve[i])) : 0;
  }
  for (const p of P) refresh(p.id);

  const nearEn = P.map((t) => { let m = 99; for (const e of enemyPl) if (T[e.id][t.id] < m) m = T[e.id][t.id]; return m; });
  const orders = [];
  function send(from, to, n) {
    n = Math.floor(n);
    if (n < 1) return;
    orders.push({ from, to, ships: n });
    P[from].ships -= n;
    add(to, T[from][to], 1, n);
    refresh(from);
    refresh(to);
  }

  // ---- 防守 ----
  for (const p of mineAll) {
    const k0 = firstLoss[p.id];
    if (k0 < 0) continue;
    const helpers = mineAll.filter((q) => q.id !== p.id && avail[q.id] > 0 && T[q.id][p.id] <= k0).sort((a, b) => T[a.id][p.id] - T[b.id][p.id]);
    const a1 = A1[p.id].slice();
    const okWith = () => { sim(p, a1, A2[p.id], 0, 0); return stable(); };
    const used = [];
    let good = false;
    for (const q of helpers) {
      const t = T[q.id][p.id];
      a1[t] += avail[q.id];
      used.push([q.id, t, avail[q.id]]);
      if (okWith()) { good = true; break; }
    }
    if (!good) continue;
    const u = used[used.length - 1];
    let lo = 1, hi = u[2];
    a1[u[1]] -= u[2];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      a1[u[1]] += mid;
      const ok = okWith();
      a1[u[1]] -= mid;
      if (ok) hi = mid; else lo = mid + 1;
    }
    u[2] = lo;
    for (const [q, , n] of used) send(q, p.id, n);
  }

  // ---- 进攻 / 扩张 ----
  for (let round = 0; round < 8; round++) {
    let best = null;
    for (const t of P) {
      if (holdAll[t.id]) continue;
      refreshBase(t);
      for (const s of mineAll) {
        if (s.id === t.id) continue;
        const a = avail[s.id];
        if (a <= 0) continue;
        const d = T[s.id][t.id];
        if (d > H || d >= remaining) continue;
        const ownAtArr = baseOwn[d];
        if (ownAtArr === 1) continue;
        const ok = (n) => { sim(t, A1[t.id], A2[t.id], d, n); return sOwn[H] === 1; };
        if (!ok(a)) continue;
        let lo = 1, hi = a;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (ok(mid)) hi = mid; else lo = mid + 1; }
        let n = lo;
        if (ownAtArr === 2) n = Math.min(a, Math.ceil(n * (1 + PR.margE)) + 1);
        else if (PR.margN && nearEn[t.id] <= d) n = Math.min(a, Math.ceil(n * (1 + PR.margN)) + 1);
        let gain = t.growth * (remaining - d);
        if (ownAtArr === 2) gain *= 2;
        if (ownAtArr === 0 && gain < n) continue;
        const score = gain / (n + d * PR.dw + 2);
        if (!best || score > best.score) best = { score, s: s.id, t: t.id, n };
      }
    }
    if (!best || orders.length >= 28) break;
    send(best.s, best.t, best.n);
  }
  return orders;

  function refreshBase(t) {
    sim(t, A1[t.id], A2[t.id], 0, 0);
    baseOwn = sOwn.slice();
  }
}
