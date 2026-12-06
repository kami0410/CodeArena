// 神经进化（OpenAI-ES，对称采样 + 排名归一化）：训练策略网络的全部权重，目标是在对局里赢 Opus。
// 用法：node neuroevo.mjs <mode> <ni> <nh> <no> <gens> <seedsPerCand> [startNet]
import fs from 'node:fs';
import { duel, ffa, close } from './pool.mjs';
import { build } from './build.mjs';
const [mode, NI, NH, NO, GENS, S, startNet] = process.argv.slice(2);
const ni = +NI, nh = +NH, no = +NO;
const TPL = process.env.TPL || mode;
const OPP = (process.env.OPP || 'opus').split(',');
const CA = process.env.HOME + '/work/' + (process.env.CA || 'ci');
const oppFile = (id) => (fs.existsSync(`${CA}/bots/${mode}/${id}.js`) ? `${CA}/bots/${mode}/${id}.js` : `${process.env.HOME}/work/pool/${mode}/${id}.js`);
const opps = Object.fromEntries([...new Set(OPP)].map((id) => [id, { name: id, code: fs.readFileSync(oppFile(id), 'utf8') }]));
const D = nh * ni + nh + no * nh + no;
const TAG = process.env.TAG || mode; const LOG = `ne-${TAG}.log`, CK = `ne-${TAG}.json`;
const POP = +(process.env.POP || 8), SIG = +(process.env.SIGMA || 0.1), LR = +(process.env.LR || 0.05);
let st = fs.existsSync(CK) && !startNet ? JSON.parse(fs.readFileSync(CK, 'utf8')) : { gen: 0, theta: new Array(D).fill(0), m: new Array(D).fill(0), v: new Array(D).fill(0) };
if (startNet) { const n = JSON.parse(fs.readFileSync(startNet, 'utf8')); st.theta = [...n.w1, ...n.b1, ...n.w2, ...n.b2]; }
const toNet = (th) => { let o = 0; const take = (k) => th.slice(o, (o += k)).map((x) => +x.toFixed(4)); return { ni, nh, no, w1: take(nh * ni), b1: take(nh), w2: take(no * nh), b2: take(no) }; };
const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };
const fitOf = (s) => mode === 'brawl' ? s.margin / 2.25 + s.w / s.games : (s.w - s.l) / s.games + Math.tanh(s.margin / (+process.env.MSCALE || 1000)) * 0.5;
async function evalNet(th, seeds) {
  const code = build(TPL, {}, JSON.stringify(toNet(th)));
  const parts = await Promise.all(seeds.map((seed, i) => (mode === 'brawl' ? ffa : duel)(mode, { name: 'super', code }, opps[OPP[i % OPP.length]], [seed], 1000)));
  const s = { w: 0, d: 0, l: 0, margin: 0, games: 0 };
  for (const x of parts) { s.w += x.w; s.d += x.d; s.l += x.l; s.margin += x.margin * x.games; s.games += x.games; }
  s.margin /= s.games; return s;
}
for (; st.gen < +GENS; st.gen++) {
  const t0 = Date.now();
  const seeds = Array.from({ length: +S }, () => (Math.random() * 1e9) | 0);
  const eps = Array.from({ length: POP / 2 }, () => Array.from({ length: D }, gauss));
  const cands = [st.theta.slice()];
  for (const e of eps) { cands.push(st.theta.map((t, i) => t + SIG * e[i])); cands.push(st.theta.map((t, i) => t - SIG * e[i])); }
  const res = await Promise.all(cands.map((c) => evalNet(c, seeds)));
  const f = res.map(fitOf);
  // 排名归一化（只对扰动样本）
  const pf = f.slice(1), order = pf.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const rk = new Array(pf.length); order.forEach(([, i], r) => { rk[i] = r / (pf.length - 1) - 0.5; });
  const g = new Array(D).fill(0);
  eps.forEach((e, j) => { const w = rk[2 * j] - rk[2 * j + 1]; for (let i = 0; i < D; i++) g[i] += w * e[i]; });
  for (let i = 0; i < D; i++) {
    const gi = g[i] / (POP * SIG) - 0.002 * st.theta[i];
    st.m[i] = 0.9 * st.m[i] + 0.1 * gi; st.v[i] = 0.999 * st.v[i] + 0.001 * gi * gi;
    st.theta[i] += LR * (st.m[i] / (1 - 0.9 ** (st.gen + 1))) / (Math.sqrt(st.v[i] / (1 - 0.999 ** (st.gen + 1))) + 1e-8);
  }
  const c0 = res[0];
  const line = `gen ${st.gen} ${((Date.now() - t0) / 60000).toFixed(1)}min center ${c0.w}-${c0.d}-${c0.l} m${c0.margin.toFixed(0)} | pop ${res.slice(1).map((s) => `${s.w}-${s.l}`).join(' ')} | |θ| ${Math.hypot(...st.theta).toFixed(2)}`;
  console.log(line); fs.appendFileSync(LOG, line + '\n');
  fs.writeFileSync(CK, JSON.stringify(st));
  fs.writeFileSync(`data/${TAG}-policy.json`, JSON.stringify(toNet(st.theta)));
}
close();
