// 自我对弈收集训练数据：皇上们（参数随机扰动、偶尔混入旧版皇上和管家）对局，
// 每年记下每座城的局面特征（engine/emperor-value.js 的 features），终局时标上它最后赢没赢。
//   node citystate/scripts/emperor-selfplay.js [局数=4000] [--out=/tmp/selfplay.jsonl] [--seed=sp]
// 输出每行 [标签, 特征...]（多核并行）。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

async function worker() {
  const { createState } = await import('../engine/state.js');
  const { playYear } = await import('../engine/turn.js');
  const { emperor, tune } = await import('../engine/emperor.js');
  const { BOTS } = await import('../engine/steward.js');
  const { VICTORY_ORDER } = await import('../engine/constants.js');
  const { features } = await import('../engine/emperor-value.js');
  const { oldEmperor } = await import('./old-emperor.js'); // 旧版皇上快照，从 git 历史取出
  const v4 = await oldEmperor(4), v3 = await oldEmperor(3), v7 = await oldEmperor(7);
  const AR = (await import('./emperor-archetypes.js')).ARCHETYPES;
  const ARCH = Object.values(AR);
  const KAMI = [AR.kami, AR.kamiPact, AR.kamiHunter];
  const base = { ...tune({}) };
  let s0 = 0;
  const rnd = () => { s0 = (s0 * 1103515245 + 12345) % 2147483648; return s0 / 2147483648; };
  const { from, to, prefix } = workerData;
  const lines = [];
  for (let g = from; g < to; g++) {
    s0 = g * 7919 + 17;
    const t = {};
    for (const [k, v] of Object.entries(base)) t[k] = typeof v === 'number' ? (Number.isInteger(v) ? Math.round(v * (0.75 + rnd() * 0.5)) : v * (0.75 + rnd() * 0.5)) : v;
    tune(t);
    const n = workerData.human ? 4 + Math.floor(rnd() * 3) : rnd() < 0.15 ? 5 + Math.floor(rnd() * 2) : 4;
    const kinds = Array.from({ length: n }, () => { const r = rnd();
      // 真人局：皇上、老总管、见习城主混坐，再塞进真人 kami 的打法（存档里学来的），霸业随机开关
      if (workerData.human) return r < 0.35 ? emperor : r < 0.5 ? BOTS.steward.agent : r < 0.65 ? BOTS.rookie.agent : r < 0.9 ? KAMI[Math.floor(rnd() * KAMI.length)] : ARCH[Math.floor(rnd() * ARCH.length)];
      if (workerData.arch) return r < 0.4 ? emperor : r < 0.5 ? v7 : ARCH[Math.floor(rnd() * ARCH.length)]; // 对手库：各种打法
      if (workerData.league) return r < 0.45 ? emperor : r < 0.6 ? v7 : r < 0.7 ? v4 : r < 0.78 ? v3 : r < 0.9 ? BOTS.steward.agent : BOTS.rookie.agent; // 多样对手（联赛）
      return r < 0.7 ? emperor : r < 0.82 ? v4 : r < 0.92 ? v3 : BOTS.steward.agent; });
    const vic = workerData.human ? (rnd() < 0.25 ? ['conquest'] : VICTORY_ORDER.filter((v) => v === 'conquest' || rnd() < 0.6)) : VICTORY_ORDER;
    let { state } = createState({ seed: `${prefix}${g}`, years: null, players: n, endless: true, victories: vic });
    const agents = Object.fromEntries(state.ids.map((id, i) => [id, kinds[i]]));
    const rows = [];
    let prev = null;
    while (!state.over && state.year < 80) {
      const r = playYear(state, agents, prev); state = r.state; prev = r.record;
      if (state.over) break;
      for (const id of state.ids) if (state.cities[id].alive && rnd() < 0.5) rows.push([id, features(state, id).map((x) => Math.round(x * 1000) / 1000)]);
    }
    const w = state.winner?.id;
    for (const [id, f] of rows) lines.push(JSON.stringify([id === w ? 1 : 0, ...f]));
    tune(base);
  }
  parentPort.postMessage(lines.join('\n'));
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (k, d) => (argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
  const games = Number(argv.find((a) => !a.startsWith('--')) || 4000);
  const out = opt('out', path.join(os.tmpdir(), 'selfplay.jsonl')), prefix = opt('seed', 'sp');
  const n = os.cpus().length;
  const t0 = Date.now();
  fs.writeFileSync(out, '');
  let done = 0;
  const chunk = Math.max(8, Math.min(100, Math.ceil(games / (n * 3))));
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < games) {
      const from = next; next = Math.min(games, next + chunk);
      const to = next;
      const text = await new Promise((res, rej) => { const w = new Worker(SELF, { workerData: { from, to, prefix, league: argv.includes('--league'), arch: argv.includes('--arch'), human: argv.includes('--human') } }); w.on('message', res); w.on('error', rej); });
      if (text) fs.appendFileSync(out, text + '\n');
      done += to - from;
      process.stdout.write(`\r${done}/${games} 局 ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    }
  }));
  console.log(`\n写入 ${out}`);
}

if (isMainThread) main();
else worker();
