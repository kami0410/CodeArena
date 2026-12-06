// 轮换座位系列赛：排表、名次、系列榜。纯函数，Node（服务端、sim.js）和浏览器通用。
//
// 一组 K 位参赛者打 R 轮，每轮 K 局。同一轮的 K 局用同一个种子（同一张地图、同一副灾异牌），
// 第 j 局把参赛者整体轮转 j 格：座位 i 坐参赛者 (i + j) % K。于是每一轮里每位参赛者在每个座位上恰好坐一次，
// 座位差和地图运气一起抵消。换轮才换种子。

// 第 r 轮的种子（r 从 1 开始）
export function roundSeed(seed, r) {
  return `${seed}-r${r}`;
}

// 返回 [{ round, rotation, seed, order }]，order[i] = 坐在第 i 个座位上的参赛者下标
export function rotationSchedule(k, rounds, seed) {
  const out = [];
  for (let r = 1; r <= rounds; r++) {
    for (let j = 0; j < k; j++) {
      out.push({ round: r, rotation: j, seed: roundSeed(seed, r), order: Array.from({ length: k }, (_, i) => (i + j) % k) });
    }
  }
  return out;
}

// 终局名次：赢家第一；其余活着的按得分（同分比声望，再比座位）；出局的排在最后，越晚出局越靠前。
// 返回城邦 id 的数组，下标就是名次（0 = 第一名）
export function placeOrder(state) {
  const C = (id) => state.cities[id];
  const w = state.winner?.id || null;
  const rest = state.ids.filter((id) => id !== w);
  rest.sort((a, b) => {
    const ea = C(a).alive ? Infinity : C(a).eliminatedYear ?? 0;
    const eb = C(b).alive ? Infinity : C(b).eliminatedYear ?? 0;
    if (ea !== eb) return eb - ea;
    return C(b).score - C(a).score || C(b).prestige - C(a).prestige || state.ids.indexOf(a) - state.ids.indexOf(b);
  });
  return w ? [w, ...rest] : rest;
}

// 名次分：n 人局第 1 名 n−1 分，最后一名 0 分
export const placePoints = (place, n) => Math.max(0, n - 1 - place);

// 系列榜 / 战绩卡共用的聚合。results 的每一项：
//   { players, winnerType, endYear, seats: [{ seat, key, label, score, place, won, rejects?, fails?, calls?, cost?, completion?, ms?, overflow?, years? }] }
// keyOf(seat) 决定按什么归并（系列赛按参赛者下标，战绩卡按模型）。
// 排序：胜局 → 平均名次分（归一到 0–1，可以跨人数比较）→ 平均得分
export function standings(results, keyOf = (s) => s.key) {
  const rows = new Map();
  for (const r of results) {
    const n = r.players || r.seats.length;
    for (const s of r.seats) {
      const key = keyOf(s);
      if (key == null) continue;
      const row = rows.get(key) || {
        key, label: s.label, kind: s.kind, games: 0, wins: 0, points: 0, norm: 0, score: 0,
        winTypes: {}, bySeat: {}, places: [], rejects: 0, fails: 0, calls: 0, cost: 0, completion: 0, ms: 0, overflow: 0, years: 0, vs: {},
      };
      rows.set(key, row);
      row.games++;
      row.score += s.score;
      const pts = placePoints(s.place, n);
      row.points += pts;
      row.norm += n > 1 ? pts / (n - 1) : 1;
      row.places.push(s.place);
      if (s.won) {
        row.wins++;
        row.winTypes[r.winnerType] = (row.winTypes[r.winnerType] || 0) + 1;
      }
      const b = (row.bySeat[s.seat] ||= { games: 0, wins: 0, score: 0 });
      b.games++; b.score += s.score; if (s.won) b.wins++;
      for (const k of ['rejects', 'fails', 'calls', 'cost', 'completion', 'ms', 'overflow', 'years']) row[k] += Number(s[k]) || 0;
      // 对手战绩：和同局每位对手比名次
      for (const o of r.seats) {
        if (o === s) continue;
        const ok = keyOf(o);
        if (ok == null || ok === key) continue;
        const v = (row.vs[ok] ||= { label: o.label, kind: o.kind, games: 0, ahead: 0 });
        v.games++;
        if (s.place < o.place) v.ahead++;
      }
    }
  }
  const out = [...rows.values()].map((x) => ({
    ...x,
    winRate: x.games ? x.wins / x.games : 0,
    avgPoints: x.games ? x.points / x.games : 0,
    avgNorm: x.games ? x.norm / x.games : 0,
    avgScore: x.games ? x.score / x.games : 0,
  }));
  out.sort((a, b) => b.wins - a.wins || b.avgNorm - a.avgNorm || b.avgScore - a.avgScore || String(a.key).localeCompare(String(b.key)));
  return out;
}
