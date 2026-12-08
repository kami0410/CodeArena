// 试炼场神经网络统一多核进化训练脚本（零依赖，OpenAI-ES 对称采样 + 秩归一化 + Adam + 留出验证门禁）。
// 支持全部内置 const NET = {...} 的模式：planets / crystal / relic / bomb / cycles / snake / tank。
// 用法：
//   node scripts/train-nn.js <模式> [--gens=15] [--pop=20] [--seeds=4] [--sigma=0.06] [--lr=0.02] [--opps=opus,sonnet] [--val=12] [--apply]
//   例：node scripts/train-nn.js planets --gens=15 --pop=20 --seeds=4 --apply
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPARRING } from './sparring.js';

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), '..');
const WEIGHT_KEYS = ['w1', 'b1', 'w2', 'b2', 'w3', 'b3'];

function parseNet(src) {
  const m = src.match(/^const NET = (\{[^\n]+\});/m);
  if (!m) throw new Error('找不到单行 const NET = {...};');
  const net = JSON.parse(m[1]);
  const keys = WEIGHT_KEYS.filter((k) => Array.isArray(net[k]));
  const flat = [];
  for (const k of keys) for (const v of net[k]) flat.push(v);
  return { net, keys, flat: Float64Array.from(flat), line: m[0] };
}

function buildSource(src, line, net, keys, flat) {
  const next = { ...net };
  let off = 0;
  for (const k of keys) {
    const n = net[k].length;
    const arr = new Array(n);
    for (let i = 0; i < n; i++) arr[i] = Math.round(flat[off + i] * 1e4) / 1e4;
    next[k] = arr;
    off += n;
  }
  return src.replace(line, `const NET = ${JSON.stringify(next)};`);
}

async function worker() {
  const { simulate } = await import('../server/simulate.js');
  const { modeId, template, line, net, keys, opps, jobs, timeoutMs } = workerData;
  const results = [];
  for (const job of jobs) {
    const code = buildSource(template, line, net, keys, job.vec);
    let score = 0, wins = 0, draws = 0, losses = 0, bad = 0, slowest = 0;
    for (const seed of job.seeds) {
      for (const oppCode of opps) {
        for (const swap of [false, true]) {
          const { result, botReports } = simulate({
            fast: true, modeId, record: false, timeoutMs,
            bots: swap ? [{ name: 'opp', code: oppCode }, { name: 'cand', code }] : [{ name: 'cand', code }, { name: 'opp', code: oppCode }],
            seed,
          });
          const me = swap ? 1 : 0;
          const r = botReports[me];
          slowest = Math.max(slowest, r.slowestMs);
          if (r.errors || r.timeouts || r.compileError) { bad++; score -= 2; continue; }
          if (result.winner === me) { wins++; score += 1; }
          else if (result.winner === -1) { draws++; score += 0.25; }
          else { losses++; score -= 1; }
        }
      }
    }
    const n = job.seeds.length * opps.length * 2;
    results.push({ id: job.id, fit: score / Math.max(1, n), wins, draws, losses, bad, slowest });
  }
  parentPort.postMessage(results);
}

async function evalParallel(pool, jobs, shared) {
  const buckets = Array.from({ length: Math.min(pool, jobs.length) }, () => []);
  jobs.forEach((j, i) => buckets[i % buckets.length].push(j));
  const out = await Promise.all(buckets.map((b) => new Promise((res, rej) => {
    const w = new Worker(SELF, { workerData: { ...shared, jobs: b } });
    w.on('message', res);
    w.on('error', rej);
  })));
  return out.flat();
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

async function main() {
  const argv = process.argv.slice(2);
  const modeId = argv.find((a) => !a.startsWith('--'));
  if (!modeId) { console.error('用法：node scripts/train-nn.js <模式> [--gens=15] [--pop=16] [--seeds=4] [--sigma=0.06] [--lr=0.02] [--opps=opus,sonnet] [--val=12] [--apply]'); process.exit(1); }
  const opt = (k, d) => (argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
  const GENS = Number(opt('gens', 15));
  const POP = Number(opt('pop', 16)); // 对称采样对数：每代实际评估 2 * POP 个候选
  const SEEDS = Number(opt('seeds', 4));
  const SIGMA = Number(opt('sigma', 0.06));
  const LR = Number(opt('lr', 0.02));
  const WD = Number(opt('wd', 1e-3));
  const VAL_SEEDS = Number(opt('val', 12));
  const APPLY = argv.includes('--apply');
  const CPUS = Number(opt('workers', Math.max(1, os.cpus().length - 2)));

  const botPath = path.join(ROOT, 'bots', modeId, 'nn.js');
  const template = fs.readFileSync(botPath, 'utf8');
  const { net, keys, flat: baseVec, line } = parseNet(template);
  const D = baseVec.length;

  const rawOpps = opt('opps', 'opus,sonnet,veteran').split(',');
  const oppNames = [], oppCodes = [];
  for (const o of rawOpps) {
    if (o.startsWith('spar:') && SPARRING[o.slice(5)]) { oppNames.push(o); oppCodes.push(SPARRING[o.slice(5)]); }
    else if (fs.existsSync(path.join(ROOT, 'bots', modeId, `${o}.js`))) { oppNames.push(o); oppCodes.push(fs.readFileSync(path.join(ROOT, 'bots', modeId, `${o}.js`), 'utf8')); }
  }
  const opusCode = fs.readFileSync(path.join(ROOT, 'bots', modeId, 'opus.js'), 'utf8');
  const shared = { modeId, template, line, net, keys, opps: oppCodes, timeoutMs: 30 };

  const valSeeds = Array.from({ length: VAL_SEEDS }, (_, i) => 91000 + i * 7919);
  const evalHeldOut = async (vec) => {
    const [vsOpus, vsOrig] = await Promise.all([
      evalParallel(CPUS, valSeeds.map((s, i) => ({ id: i, vec, seeds: [s] })), { ...shared, opps: [opusCode] }),
      evalParallel(CPUS, valSeeds.map((s, i) => ({ id: i, vec, seeds: [s] })), { ...shared, opps: [template] }),
    ]);
    const sum = (xs) => xs.reduce((a, b) => ({ w: a.w + b.wins, d: a.d + b.draws, l: a.l + b.losses, bad: a.bad + b.bad, slowest: Math.max(a.slowest, b.slowest) }), { w: 0, d: 0, l: 0, bad: 0, slowest: 0 });
    return { opus: sum(vsOpus), orig: sum(vsOrig) };
  };

  console.log(`模式=${modeId}  参数=${D}  CPU=${CPUS} 核  对手池=[${oppNames.join(',')}]  代数=${GENS}  每代=${POP * 2} 候选 × ${SEEDS * oppCodes.length * 2} 局`);
  const t00 = Date.now();
  const baseVal = await evalHeldOut(baseVec);
  console.log(`基线（留出 ${VAL_SEEDS * 2} 局）：vs Opus ${baseVal.opus.w}胜/${baseVal.opus.d}平/${baseVal.opus.l}负（最慢 ${baseVal.opus.slowest}ms）`);

  const theta = Float64Array.from(baseVec);
  const m = new Float64Array(D), v = new Float64Array(D);
  const B1 = 0.9, B2 = 0.999, EPS = 1e-8;
  const rng = mulberry32(Number(opt('seed', 20261208)));
  const gauss = () => Math.sqrt(-2 * Math.log(rng() || 1e-9)) * Math.cos(2 * Math.PI * rng());

  let bestVec = Float64Array.from(baseVec);
  let bestScore = baseVal.opus.w - baseVal.opus.l;

  for (let gen = 1; gen <= GENS; gen++) {
    const tg = Date.now();
    const seeds = Array.from({ length: SEEDS }, (_, i) => 10000 + gen * 997 + i * 7919);
    const epsList = [];
    const jobs = [];
    for (let p = 0; p < POP; p++) {
      const eps = new Float64Array(D);
      for (let i = 0; i < D; i++) eps[i] = gauss();
      epsList.push(eps);
      const plus = new Float64Array(D), minus = new Float64Array(D);
      for (let i = 0; i < D; i++) { plus[i] = theta[i] + SIGMA * eps[i]; minus[i] = theta[i] - SIGMA * eps[i]; }
      jobs.push({ id: p * 2, vec: plus, seeds }, { id: p * 2 + 1, vec: minus, seeds });
    }
    const res = await evalParallel(CPUS, jobs, shared);
    res.sort((a, b) => a.id - b.id);
    // 秩归一化（Centered Rank Shaping）：抗噪声、稳定梯度尺度
    const order = res.map((r, i) => ({ i, f: r.fit })).sort((a, b) => a.f - b.f);
    const shaped = new Float64Array(res.length);
    order.forEach((x, rank) => { shaped[x.i] = rank / (res.length - 1) - 0.5; });

    const grad = new Float64Array(D);
    for (let p = 0; p < POP; p++) {
      const diff = shaped[p * 2] - shaped[p * 2 + 1];
      const eps = epsList[p];
      for (let i = 0; i < D; i++) grad[i] += diff * eps[i];
    }
    const scale = 1 / (2 * POP * SIGMA);
    const cos = 0.2 + 0.8 * 0.5 * (1 + Math.cos(Math.PI * (gen - 1) / Math.max(1, GENS)));
    const lr = LR * cos * Math.sqrt(1 - B2 ** gen) / (1 - B1 ** gen);
    for (let i = 0; i < D; i++) {
      const gi = -grad[i] * scale + WD * theta[i];
      m[i] = B1 * m[i] + (1 - B1) * gi;
      v[i] = B2 * v[i] + (1 - B2) * gi * gi;
      theta[i] -= lr * m[i] / (Math.sqrt(v[i]) + EPS);
    }
    const avgFit = res.reduce((a, b) => a + b.fit, 0) / res.length;
    const maxFit = Math.max(...res.map((r) => r.fit));
    let valNote = '';
    if (gen % 5 === 0 || gen === GENS) {
      const ev = await evalHeldOut(theta);
      const sc = (ev.opus.w - ev.opus.l) + 0.5 * (ev.orig.w - ev.orig.l);
      const beat = ev.opus.bad === 0 && ev.orig.bad === 0 && (ev.opus.w - ev.opus.l) >= (baseVal.opus.w - baseVal.opus.l) && sc > bestScore;
      if (beat) { bestScore = sc; bestVec = Float64Array.from(theta); }
      valNote = `  | 留出 vsOpus ${ev.opus.w}-${ev.opus.d}-${ev.opus.l} vs原NN ${ev.orig.w}-${ev.orig.d}-${ev.orig.l}${beat ? ' ★' : ''}`;
    }
    console.log(`第 ${String(gen).padStart(2)}/${GENS} 代  均分 ${avgFit.toFixed(3)}  最高 ${maxFit.toFixed(3)}  ${((Date.now() - tg) / 1000).toFixed(1)}s${valNote}`);
  }

  const finalVal = await evalHeldOut(bestVec);
  const improved = finalVal.opus.bad === 0 && finalVal.orig.bad === 0 &&
    ((finalVal.opus.w - finalVal.opus.l) > (baseVal.opus.w - baseVal.opus.l) ||
     ((finalVal.opus.w - finalVal.opus.l) === (baseVal.opus.w - baseVal.opus.l) && finalVal.orig.w > finalVal.orig.l));
  console.log(`\n终局留出验证（总耗时 ${((Date.now() - t00) / 1000).toFixed(1)}s）：`);
  console.log(`  原版 NN vs Opus: ${baseVal.opus.w}胜 ${baseVal.opus.d}平 ${baseVal.opus.l}负`);
  console.log(`  最优 NN vs Opus: ${finalVal.opus.w}胜 ${finalVal.opus.d}平 ${finalVal.opus.l}负  |  最优 NN vs 原版 NN: ${finalVal.orig.w}胜 ${finalVal.orig.d}平 ${finalVal.orig.l}负  出错=${finalVal.opus.bad + finalVal.orig.bad}`);
  if (improved && APPLY) {
    fs.writeFileSync(botPath, buildSource(template, line, net, keys, bestVec));
    console.log(`✓ 留出门禁通过，已写回 ${botPath}`);
  } else if (improved) {
    console.log('✓ 留出门禁通过！（当前未加 --apply，未覆盖文件）');
  } else {
    console.log('× 未在留出集上稳定超过原版，保留原权重。');
  }
}

if (isMainThread) main();
else worker();
