// Weng-Lin 贝叶斯评分（Bradley-Terry 全配对版，和 OpenSkill 同一套算法），零依赖。
// 支持一对一和多人名次（城邦 2–6 城一局），平局按 0.5 算。
// 参考：Weng & Lin, "A Bayesian Approximation Method for Online Ranking", JMLR 2011, Algorithm 1。
// 显示分 = 1000 + 40 × (μ − 3σ)：新人从 1000 起步（μ=25、σ=25/3 时 μ−3σ=0），越打越确定、越强越高。

export const MU = 25;
export const SIGMA = 25 / 3;
const BETA = SIGMA / 2;
const KAPPA = 1e-4;

export function createTable() {
  const players = new Map(); // key → { mu, sigma, games }
  const get = (key) => {
    let p = players.get(key);
    if (!p) { p = { mu: MU, sigma: SIGMA, games: 0 }; players.set(key, p); }
    return p;
  };

  // entries: [{ key, rank }]，rank 越小越好，相同为平局。同一个 key 在一局里出现多次时只取最好的名次。
  function rate(entries) {
    const best = new Map();
    for (const e of entries) {
      if (e.key == null) continue;
      if (!best.has(e.key) || e.rank < best.get(e.key)) best.set(e.key, e.rank);
    }
    if (best.size < 2) return;
    const list = [...best].map(([key, rank]) => ({ key, rank, p: get(key) }));
    const upd = list.map((i) => {
      let omega = 0, delta = 0;
      const s2 = i.p.sigma ** 2;
      for (const q of list) {
        if (q === i) continue;
        const c = Math.sqrt(s2 + q.p.sigma ** 2 + 2 * BETA ** 2);
        const pIq = 1 / (1 + Math.exp((q.p.mu - i.p.mu) / c));
        const score = i.rank < q.rank ? 1 : i.rank === q.rank ? 0.5 : 0;
        omega += (s2 / c) * (score - pIq);
        const gamma = i.p.sigma / c;
        delta += gamma * (s2 / (c * c)) * pIq * (1 - pIq);
      }
      return { mu: i.p.mu + omega, sigma: Math.sqrt(s2 * Math.max(1 - delta, KAPPA)) };
    });
    list.forEach((i, k) => { i.p.mu = upd[k].mu; i.p.sigma = upd[k].sigma; i.p.games++; });
  }

  const display = (key) => {
    const p = players.get(key);
    return p ? { rating: Math.round(1000 + 40 * (p.mu - 3 * p.sigma)), mu: +p.mu.toFixed(2), sigma: +p.sigma.toFixed(2), games: p.games } : null;
  };
  return { rate, display, keys: () => [...players.keys()] };
}
