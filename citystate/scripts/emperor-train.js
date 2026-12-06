// 皇上自动调参训练：进化策略。在模拟器里让"候选皇上"一对三打基准皇上，赢得多的参数留下。
//   node citystate/scripts/emperor-train.js [代数=30] [每代每个候选局数=80] [--pop=8] [--base=emperor4] [--seats=4] [--out=文件]
// 每一代所有候选（含当前最优）用同一批种子比赛（公平比较），种子每代换新，免得只会背题。
// 训练完在 et* 种子上验证，打印可直接贴进 engine/emperor.js 的 TUNE。
// 多核：worker_threads，每个 worker 自己加载一份 emperor.js，所以 tune() 互不干扰。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

// 每个参数：[下限, 上限, 是否整数]
const SPACE = {
  taxFloor: [30, 60, 1], claimBase: [10, 20, 1], troopBase: [6, 16, 1], troopCap: [10, 26, 1], troopPerPop: [0.3, 1.0, 0],
  borderShare: [0.4, 1.0, 0], wardAt: [10, 60, 1], festArcane: [5, 40, 1], festScore: [10, 60, 1], acaGate: [6, 30, 1],
  acaMax: [30, 80, 1], warChest: [120, 600, 1], sealBase: [5, 60, 1], cancelEta: [1, 6, 1], claimMul: [0.8, 2.6, 0],
  bindEta: [2, 9, 1], preyRatio: [0.4, 0.9, 0],
};

async function worker() {
  const { createState } = await import('../engine/state.js');
  const { playYear } = await import('../engine/turn.js');
  const { emperor, tune } = await import('../engine/emperor.js');
  const { BOTS } = await import('../engine/steward.js');
  const { VICTORY_ORDER } = await import('../engine/constants.js');
  const base0 = { ...tune({}) };
  const baseAgent = async (kind) => {
    if (kind === 'emperor') return BOTS.emperor.agent;
    const n = kind.replace('emperor', '');
    return (await import('./old-emperor.js')).oldEmperor(n); // 旧版皇上快照，从 git 历史取出
  };
  parentPort.on('message', async (job) => {
    tune({ ...base0, ...job.params });
    const opp = await baseAgent(job.base);
    let wins = 0, score = 0, games = 0;
    for (const seed of job.seeds) {
      for (let k = 0; k < job.seats; k++) {
        const kinds = Array.from({ length: job.seats }, (_, i) => (i === k ? 'me' : 'opp'));
        let { state } = createState({ seed, years: null, players: job.seats, endless: true, victories: VICTORY_ORDER });
        const agents = Object.fromEntries(state.ids.map((id, i) => [id, kinds[i] === 'me' ? emperor : opp]));
        let prev = null;
        while (!state.over && state.year < 80) { const r = playYear(state, agents, prev); state = r.state; prev = r.record; }
        const me = state.ids[k];
        if (state.winner?.id === me) wins++;
        const all = state.ids.map((id) => state.cities[id].score);
        score += state.cities[me].score / Math.max(1, Math.max(...all));
        games++;
      }
    }
    parentPort.postMessage({ id: job.id, wins, score, games });
  });
}

function mutate(p, sigma, rnd) {
  const q = { ...p };
  for (const [k, [lo, hi, int]] of Object.entries(SPACE)) {
    if (rnd() > 0.5) continue; // 每次只动一半参数
    const g = Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
    let v = q[k] + g * sigma * (hi - lo);
    v = Math.max(lo, Math.min(hi, v));
    q[k] = int ? Math.round(v) : Math.round(v * 100) / 100;
  }
  return q;
}

async function main() {
  const argv = process.argv.slice(2);
  const pos = argv.filter((a) => !a.startsWith('--'));
  const opt = (k, d) => (argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
  const gens = Number(pos[0] || 30), perCand = Number(pos[1] || 80), pop = Number(opt('pop', 8));
  const base = opt('base', 'emperor4'), seats = Number(opt('seats', 4));
  const out = opt('out', '');
  const seedsPer = Math.max(1, Math.round(perCand / seats));
  const { tune } = await import('../engine/emperor.js');
  let best = Object.fromEntries(Object.keys(SPACE).map((k) => [k, tune({})[k]]));
  const n = Math.max(1, Math.min(os.cpus().length, pop + 1));
  const workers = Array.from({ length: n }, () => new Worker(SELF, { workerData: { worker: true } }));
  let jid = 0;
  const pending = new Map();
  for (const w of workers) w.on('message', (m) => { pending.get(m.id)(m); pending.delete(m.id); });
  // 把一个候选的种子切成 n 份并行跑，再合起来
  const evalOne = async (params, seeds) => {
    const parts = Array.from({ length: n }, (_, i) => seeds.filter((_, j) => j % n === i)).filter((x) => x.length);
    const rs = await Promise.all(parts.map((ss, i) => new Promise((res) => { const id = jid++; pending.set(id, res); workers[i % n].postMessage({ id, params, seeds: ss, base, seats }); })));
    const t = rs.reduce((a, r) => ({ wins: a.wins + r.wins, score: a.score + r.score, games: a.games + r.games }), { wins: 0, score: 0, games: 0 });
    return { ...t, fit: t.wins / t.games + 0.2 * (t.score / t.games) };
  };
  let s0 = 12345;
  const rnd = () => { s0 = (s0 * 1103515245 + 12345) % 2147483648; return s0 / 2147483648; };
  let sigma = 0.15;
  const t0 = Date.now();
  for (let g = 0; g < gens; g++) {
    const seeds = Array.from({ length: seedsPer }, (_, i) => `tr${g}_${i}`);
    const cands = [best, ...Array.from({ length: pop }, () => mutate(best, sigma, rnd))];
    const res = [];
    for (const c of cands) res.push(await evalOne(c, seeds));
    let bi = 0;
    for (let i = 1; i < res.length; i++) if (res[i].fit > res[bi].fit) bi = i;
    const moved = bi !== 0;
    if (moved) best = cands[bi];
    sigma = moved ? Math.min(0.3, sigma * 1.1) : Math.max(0.04, sigma * 0.85);
    console.log(`第 ${g + 1} 代 ${((Date.now() - t0) / 1000).toFixed(0)}s：现最优 ${(res[0].wins / res[0].games * 100).toFixed(0)}%，本代最好 ${(res[bi].wins / res[bi].games * 100).toFixed(0)}%${moved ? ' ← 换上' : ''}，σ=${sigma.toFixed(3)}`);
    if (out) fs.writeFileSync(out, JSON.stringify({ gen: g + 1, best }, null, 2));
  }
  // 验证：没见过的种子，对比默认参数
  const vseeds = Array.from({ length: 40 }, (_, i) => `et${i}`);
  const dflt = await evalOne(Object.fromEntries(Object.keys(SPACE).map((k) => [k, tune({})[k]])), vseeds);
  const tuned = await evalOne(best, vseeds);
  console.log(`验证（${tuned.games} 局，一对三 ${base}，公平线 ${(100 / seats).toFixed(0)}%）：默认参数 ${(dflt.wins / dflt.games * 100).toFixed(1)}% → 训练后 ${(tuned.wins / tuned.games * 100).toFixed(1)}%`);
  console.log('TUNE =', JSON.stringify(best));
  for (const w of workers) w.terminate();
}

if (isMainThread) main();
else if (workerData?.worker) worker();
