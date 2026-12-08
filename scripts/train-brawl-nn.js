// 毒沼乱斗（brawl · 四人 FFA）专属多核神经进化脚本（OpenAI-ES + AlphaStar 风格混合对手池 + 4 角落轮换 + 留出门禁）。
// 针对 bots/brawl/nn.js 中的 10→8→9 策略网络（169 参数，初始全零即等同原无网络版）。
// 用法：
//   node scripts/train-brawl-nn.js [--gens=12] [--pop=12] [--seeds=4] [--sigma=0.08] [--lr=0.025] [--val=16] [--apply]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPARRING } from './sparring.js';

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), '..');
const SHAPE = { ni: 10, nh: 8, no: 9 };
const WEIGHT_KEYS = ['w1', 'b1', 'w2', 'b2'];
const SIZES = { w1: 90 - 10, b1: 8, w2: 72, b2: 9 }; // 80 + 8 + 72 + 9 = 169
const PLACE_SCORE = [0, 1.0, 0.2, -0.4, -0.8];

function parseBrawlNet(src) {
  const m = src.match(/\/\*@NET\*\/const NET = (null|\{[^\n]+\});\/\*@NET\*\//);
  if (!m) throw new Error('在 bots/brawl/nn.js 中找不到 /*@NET*/const NET = ...;/*@NET*/');
  const net = m[1] === 'null'
    ? { ...SHAPE, w1: Array(SIZES.w1).fill(0), b1: Array(SIZES.b1).fill(0), w2: Array(SIZES.w2).fill(0), b2: Array(SIZES.b2).fill(0) }
    : JSON.parse(m[1]);
  const flat = [];
  for (const k of WEIGHT_KEYS) for (const v of net[k]) flat.push(v);
  return { net, flat: Float64Array.from(flat), line: m[0], wasNull: m[1] === 'null' };
}

function buildSource(src, line, net, flat) {
  const next = { ...net };
  let off = 0;
  for (const k of WEIGHT_KEYS) {
    const n = net[k].length;
    const arr = new Array(n);
    for (let i = 0; i < n; i++) arr[i] = Math.round(flat[off + i] * 1e4) / 1e4;
    next[k] = arr;
    off += n;
  }
  return src.replace(line, `/*@NET*/const NET = ${JSON.stringify(next)};/*@NET*/`);
}

async function worker() {
  const { simulate } = await import('../server/simulate.js');
  const { template, line, net, pods, jobs, timeoutMs } = workerData;
  const results = [];
  for (const job of jobs) {
    const code = job.rawCode || buildSource(template, line, net, job.vec);
    let score = 0, firsts = 0, top2 = 0, bad = 0, slowest = 0, games = 0;
    for (const seed of job.seeds) {
      for (const pod of pods) {
        const seat = (seed + games) % 4;
        const bots = [];
        let oi = 0;
        for (let k = 0; k < 4; k++) bots.push(k === seat ? { name: 'cand', code } : { name: `opp${oi}`, code: pod[oi++] });
        const { result, botReports } = simulate({ fast: true, modeId: 'brawl', record: false, timeoutMs, bots, seed });
        games++;
        const r = botReports[seat];
        slowest = Math.max(slowest, r.slowestMs);
        if (r.errors || r.timeouts || r.compileError) { bad++; score -= 2; continue; }
        const place = result.places[seat];
        if (place === 1) firsts++;
        if (place <= 2) top2++;
        score += (PLACE_SCORE[place] ?? -0.5);
      }
    }
    results.push({ id: job.id, fit: score / Math.max(1, games), firsts, top2, games, bad, slowest });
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
  const opt = (k, d) => (argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
  const GENS = Number(opt('gens', 12));
  const POP = Number(opt('pop', 10));
  const SEEDS = Number(opt('seeds', 4));
  const SIGMA = Number(opt('sigma', 0.08));
  const LR = Number(opt('lr', 0.025));
  const WD = Number(opt('wd', 2e-3));
  const VAL = Number(opt('val', 16));
  const APPLY = argv.includes('--apply');
  const CPUS = Number(opt('workers', Math.max(1, os.cpus().length - 2)));

  const botPath = path.join(ROOT, 'bots', 'brawl', 'nn.js');
  const template = fs.readFileSync(botPath, 'utf8');
  const { net, flat: baseVec, line } = parseBrawlNet(template);
  const D = baseVec.length;

  const opus = fs.readFileSync(path.join(ROOT, 'bots', 'brawl', 'opus.js'), 'utf8');
  const vet = fs.readFileSync(path.join(ROOT, 'bots', 'brawl', 'veteran.js'), 'utf8');
  // AlphaStar 风格联赛对手池：全 Opus 桌 + 猎手/龟缩混合桌 + 贪吃/老兵混合桌
  const trainPods = [
    [opus, opus, opus],
    [opus, SPARRING['brawl-hunter'], SPARRING['brawl-turtle']],
    [opus, SPARRING['brawl-glutton'], vet],
  ];
  const valPods = [[opus, opus, opus], [opus, SPARRING['brawl-hunter'], SPARRING['brawl-turtle']]];
  const shared = { template, line, net, pods: trainPods, timeoutMs: 30 };

  const valSeeds = Array.from({ length: VAL }, (_, i) => 93000 + i * 7919);
  const evalHeldOut = async (vec, rawCode = null) => {
    const rows = await evalParallel(CPUS, valSeeds.map((s, i) => ({ id: i, vec, rawCode, seeds: [s] })), { ...shared, pods: valPods });
    return rows.reduce((a, b) => ({ firsts: a.firsts + b.firsts, top2: a.top2 + b.top2, games: a.games + b.games, fit: a.fit + b.fit, bad: a.bad + b.bad, slowest: Math.max(a.slowest, b.slowest) }), { firsts: 0, top2: 0, games: 0, fit: 0, bad: 0, slowest: 0 });
  };

  console.log(`模式=brawl(4P FFA)  参数=${D}  CPU=${CPUS} 核  代数=${GENS}  每代=${POP * 2} 候选 × ${SEEDS * trainPods.length} 局`);
  const t00 = Date.now();
  const baseVal = await evalHeldOut(baseVec, template);
  console.log(`基线（留出 ${baseVal.games} 局）：夺冠 ${baseVal.firsts}/${baseVal.games}（${(baseVal.firsts / baseVal.games * 100).toFixed(1)}%）  前二 ${baseVal.top2}/${baseVal.games}  最慢 ${baseVal.slowest}ms`);

  const theta = Float64Array.from(baseVec);
  const m = new Float64Array(D), v = new Float64Array(D);
  const B1 = 0.9, B2 = 0.999, EPS = 1e-8;
  const rng = mulberry32(Number(opt('seed', 20261208)));
  const gauss = () => Math.sqrt(-2 * Math.log(rng() || 1e-9)) * Math.cos(2 * Math.PI * rng());

  let bestVec = Float64Array.from(baseVec);
  let bestVal = baseVal;

  for (let gen = 1; gen <= GENS; gen++) {
    const tg = Date.now();
    const seeds = Array.from({ length: SEEDS }, (_, i) => 20000 + gen * 997 + i * 7919);
    const epsList = [], jobs = [];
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
    const maxW = Math.max(...res.map((r) => r.firsts / r.games));
    let valNote = '';
    if (gen % 4 === 0 || gen === GENS) {
      const ev = await evalHeldOut(theta);
      const beat = ev.bad === 0 && (ev.firsts > bestVal.firsts || (ev.firsts === bestVal.firsts && ev.fit > bestVal.fit));
      if (beat) { bestVal = ev; bestVec = Float64Array.from(theta); }
      valNote = `  | 留出夺冠 ${ev.firsts}/${ev.games}（${(ev.firsts / ev.games * 100).toFixed(1)}%）${beat ? ' ★' : ''}`;
    }
    console.log(`第 ${String(gen).padStart(2)}/${GENS} 代  均分 ${avgFit.toFixed(3)}  最高夺冠率 ${(maxW * 100).toFixed(0)}%  ${((Date.now() - tg) / 1000).toFixed(1)}s${valNote}`);
  }

  const improved = bestVal !== baseVal && bestVal.bad === 0 && bestVal.firsts > baseVal.firsts;
  console.log(`\n终局留出验证（总耗时 ${((Date.now() - t00) / 1000).toFixed(1)}s）：`);
  console.log(`  基线夺冠 ${baseVal.firsts}/${baseVal.games}（${(baseVal.firsts / baseVal.games * 100).toFixed(1)}%） → 最优夺冠 ${bestVal.firsts}/${bestVal.games}（${(bestVal.firsts / bestVal.games * 100).toFixed(1)}%） 出错=${bestVal.bad}`);
  if (improved && APPLY) {
    fs.writeFileSync(botPath, buildSource(template, line, net, bestVec));
    console.log(`✓ 留出门禁通过，已启用策略网络并写回 ${botPath}`);
  } else if (improved) {
    console.log('✓ 留出门禁通过！（未加 --apply，未覆盖文件）');
  } else {
    console.log('× 未在留出集上稳定超过无网络基线，保留原文件。');
  }
}

if (isMainThread) main();
else worker();
