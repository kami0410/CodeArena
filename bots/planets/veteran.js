// 老兵：扣掉飞来的敌军后算出每颗星的可用兵力；对每个目标估算到达时需要多少兵
// （敌星要加上航程内的产兵），按 产量 / (所需兵力 + 航程×2) 挑最划算的目标；
// 自己的星快守不住时，就近调兵增援。终局不打回不了本的中立星。
function act(state, memory) {
  const P = state.planets, T = state.turns;
  const mine = P.filter((p) => p.owner === 1);
  if (!mine.length) return [];
  const inMy = P.map(() => 0), inEn = P.map(() => 0);
  for (const f of state.fleets) (f.owner === 1 ? inMy : inEn)[f.to] += f.ships;
  const avail = {};
  for (const p of mine) avail[p.id] = Math.max(0, Math.min(p.ships, p.ships + inMy[p.id] - inEn[p.id] - 1));
  const orders = [];
  const send = (from, to, n) => {
    n = Math.floor(n);
    if (n < 1) return;
    orders.push({ from, to, ships: n });
    avail[from] -= n;
    inMy[to] += n;
  };
  // 增援
  for (const p of mine) {
    const deficit = inEn[p.id] - p.ships - inMy[p.id];
    if (deficit < 0) continue;
    let need = deficit + 1;
    const helpers = mine.filter((q) => q.id !== p.id && avail[q.id] > 0).sort((a, b) => T[a.id][p.id] - T[b.id][p.id]);
    for (const q of helpers) {
      if (need <= 0) break;
      const k = Math.min(avail[q.id], need);
      send(q.id, p.id, k);
      need -= k;
    }
  }
  // 进攻 / 扩张
  const remaining = state.maxTicks - state.tick;
  for (let round = 0; round < 6; round++) {
    let best = null;
    for (const t of P) {
      if (t.owner === 1) continue;
      for (const s of mine) {
        const a = avail[s.id];
        if (a <= 0) continue;
        const d = T[s.id][t.id];
        if (d >= remaining) continue;
        let need = t.ships + 1 + inEn[t.id] - inMy[t.id];
        if (t.owner === 2) need += t.growth * d;
        if (need <= 0 || need > a) continue;
        if (t.owner === 0 && t.growth * (remaining - d) < need) continue;
        const score = (t.growth * (t.owner === 2 ? 1.5 : 1)) / (need + d * 2);
        if (!best || score > best.score) best = { score, s: s.id, t: t.id, need };
      }
    }
    if (!best) break;
    send(best.s, best.t, best.need);
  }
  return orders;
}
