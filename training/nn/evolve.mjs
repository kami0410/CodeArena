// 进化策略调参：(μ/μ_w, λ)-ES，对手池里对打，同一代用同一批种子（公共随机数降噪）
// 用法：node evolve.mjs <mode> <gens> <seedsPerCand> [startJson]
import fs from 'node:fs';
import { duel, close } from './pool.mjs';
import { build } from './build.mjs';
const [mode, GENS = 20, S = 8, start] = process.argv.slice(2);
const { SPACE, DEFAULT, clampP } = await import(`./${mode}-params.mjs`);
const TPL = mode;
const OPP = (process.env.OPP || 'opus,opus,sonnet,opus,haiku,opus').split(',');
const bot = (id) => ({ name: id, code: fs.readFileSync(`${process.env.HOME}/work/ca/bots/${mode}/${id}.js`, 'utf8') });
const opps = Object.fromEntries([...new Set(OPP)].map((id) => [id, bot(id)]));
const keys = Object.keys(SPACE).filter((k) => SPACE[k][1] !== SPACE[k][2]);
const LAMBDA = +(process.env.LAMBDA || 8), MU = LAMBDA / 2;
const wts = Array.from({ length: MU }, (_, i) => Math.log(MU + 0.5) - Math.log(i + 1)); const ws = wts.reduce((a, b) => a + b); for (let i = 0; i < MU; i++) wts[i] /= ws;
const LOG = `evo-${mode}.log`, CK = `evo-${mode}.json`;
let st = fs.existsSync(CK) && !start ? JSON.parse(fs.readFileSync(CK, 'utf8')) : null;
// 归一化到 [0,1]
const norm = (p) => keys.map((k) => (p[k] - SPACE[k][1]) / (SPACE[k][2] - SPACE[k][1]));
const denorm = (z) => clampP({ ...DEFAULT, ...Object.fromEntries(keys.map((k, i) => [k, SPACE[k][1] + Math.min(1, Math.max(0, z[i])) * (SPACE[k][2] - SPACE[k][1])])) });
if (!st) st = { gen: 0, mean: norm(clampP({ ...DEFAULT, ...(start ? JSON.parse(start) : {}) })), sigma: +(process.env.SIGMA || 0.12), history: [] };
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const fit = (s) => (s.w - s.l) / s.games + s.margin / (mode === 'tank' ? 60 : 8) - (s.toA + s.errA) * 0.05;
async function evalCand(p, seeds) {
  const code = build(TPL, p);
  const parts = await Promise.all(seeds.map((seed, i) => duel(mode, { name: 'super', code }, opps[OPP[i % OPP.length]], [seed], +(process.env.TMO || 1000))));
  const s = { w: 0, d: 0, l: 0, margin: 0, games: 0, toA: 0, errA: 0 };
  for (const x of parts) { s.w += x.w; s.d += x.d; s.l += x.l; s.margin += x.margin * x.games; s.games += x.games; s.toA += x.toA; s.errA += x.errA; }
  s.margin /= s.games; return s;
}
for (; st.gen < +GENS; st.gen++) {
  const t0 = Date.now();
  const seeds = Array.from({ length: +S }, () => (Math.random() * 1e9) | 0);
  const cands = [];
  for (let i = 0; i < LAMBDA; i++) {
    const z = i === 0 ? st.mean.slice() : st.mean.map((m) => m + st.sigma * gauss()); // 第 0 个是当前均值本身，作参照
    cands.push({ z: z.map((v) => Math.min(1, Math.max(0, v))) });
  }
  const res = await Promise.all(cands.map((c) => evalCand(denorm(c.z), seeds)));
  res.forEach((s, i) => { cands[i].s = s; cands[i].f = fit(s); });
  const ranked = cands.slice().sort((a, b) => b.f - a.f);
  st.mean = st.mean.map((_, j) => ranked.slice(0, MU).reduce((acc, c, i) => acc + wts[i] * c.z[j], 0));
  st.sigma = Math.max(0.03, st.sigma * 0.96);
  const line = `gen ${st.gen} ${((Date.now() - t0) / 60000).toFixed(1)}min sigma ${st.sigma.toFixed(3)} mean-cand ${cands[0].s.w}-${cands[0].s.d}-${cands[0].s.l} m${cands[0].s.margin.toFixed(1)} | best ${ranked[0].s.w}-${ranked[0].s.d}-${ranked[0].s.l} m${ranked[0].s.margin.toFixed(1)} | all ${cands.map((c) => c.f.toFixed(2)).join(' ')}`;
  console.log(line); fs.appendFileSync(LOG, line + '\n');
  st.history.push({ gen: st.gen, mean0: cands[0].s, best: ranked[0].s });
  st.params = denorm(st.mean);
  fs.writeFileSync(CK, JSON.stringify(st));
}
console.log(JSON.stringify(denorm(st.mean)));
close();
