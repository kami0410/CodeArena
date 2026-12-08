// 皇上价值网络一键闭环续训脚本：多核自我对弈采样 → 热启动微调（余弦退火 + 最优验证保留）→ 多核 A/B 门禁对抗。
// 只有候选权重在实战对抗中胜过（或持平且验证损失更低）旧权重时，才在 --apply 下写回 citystate/engine/emperor-weights.js。
// 用法：
//   node citystate/scripts/emperor-loop.js [采样局数=300] [--epochs=10] [--eval=24] [--fresh] [--apply]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const HERE = path.dirname(SELF);

async function evalWorker() {
  const { createState } = await import('../engine/state.js');
  const { playYear } = await import('../engine/turn.js');
  const { BOTS } = await import('../engine/steward.js');
  const { ARCHETYPES } = await import('./emperor-archetypes.js');
  const { VICTORY_ORDER } = await import('../engine/constants.js');
  const { emperor } = await import('../engine/emperor.js');
  const { W } = await import('../engine/emperor-weights.js');
  const candW = (await import(pathToFileURL(workerData.candPath).href + `?t=${Date.now()}`)).W;
  const origW = structuredClone(W);
  const swapW = (src) => { W.w1 = src.w1; W.b1 = src.b1; W.w2 = src.w2; W.b2 = src.b2; W.h = src.h; W.d = src.d; };
  const makeEmp = (weights) => ({
    diplomacy: (st, id, ctx) => emperor.diplomacy(st, id, ctx),
    decide: (st, id, ctx) => { swapW(weights); return emperor.decide(st, id, ctx); },
  });
  const candEmp = makeEmp(candW);
  const baseEmp = makeEmp(origW);
  let wCand = 0, wBase = 0, wOther = 0, sCand = 0, sBase = 0;
  for (let g = workerData.from; g < workerData.to; g++) {
    const swap = g % 2 === 1;
    const seed = `ab_gate_${Math.floor(g / 2)}`;
    const { state: s0 } = createState({ seed, years: null, players: 4, endless: true, victories: VICTORY_ORDER });
    let state = s0, prev = null;
    const order = swap ? [baseEmp, candEmp, ARCHETYPES.kami, BOTS.steward.agent] : [candEmp, baseEmp, ARCHETYPES.kami, BOTS.steward.agent];
    const agents = Object.fromEntries(state.ids.map((id, i) => [id, order[i]]));
    while (!state.over && state.year < 70) {
      const r = playYear(state, agents, prev);
      state = r.state; prev = r.record;
    }
    const cid = swap ? 'B' : 'A', bid = swap ? 'A' : 'B';
    if (state.winner?.id === cid) wCand++;
    else if (state.winner?.id === bid) wBase++;
    else wOther++;
    sCand += state.cities[cid].score;
    sBase += state.cities[bid].score;
  }
  parentPort.postMessage({ wCand, wBase, wOther, sCand, sBase });
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (k, d) => (argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
  const games = Number(argv.find((a) => !a.startsWith('--')) || 300);
  const epochs = Number(opt('epochs', 10));
  const evalGames = Number(opt('eval', 24));
  const apply = argv.includes('--apply');
  const resume = !argv.includes('--fresh');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emp-loop-'));
  const dataPath = path.join(tmp, 'selfplay.jsonl');
  const candPath = path.join(tmp, 'cand-weights.js');
  const targetPath = path.resolve(HERE, '../engine/emperor-weights.js');
  const seed = `loop_${Date.now().toString(36)}`;

  try {
    const modeFlag = argv.includes('--league') ? '--league' : argv.includes('--arch') ? '--arch' : '--human';
    console.log(`\n[1/3] 多核自我对弈采样：${games} 局（${modeFlag}）...`);
    const spArgs = [path.join(HERE, 'emperor-selfplay.js'), String(games), modeFlag, `--out=${dataPath}`, `--seed=${seed}`];
    let r = spawnSync(process.execPath, spArgs, { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status || 1);

    console.log(`\n[2/3] 训练皇上价值网络（${resume ? '热启动续训' : '从零训练'}，${epochs} 轮）...`);
    const fitArgs = [path.join(HERE, 'emperor-fit.js'), dataPath, `--epochs=${epochs}`, `--out=${candPath}`];
    if (resume) fitArgs.push('--resume');
    const lrArg = argv.find((a) => a.startsWith('--lr='));
    if (lrArg) fitArgs.push(lrArg);
    const hidArg = argv.find((a) => a.startsWith('--hidden='));
    if (hidArg) fitArgs.push(hidArg);
    r = spawnSync(process.execPath, fitArgs, { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status || 1);

    console.log(`\n[3/3] 多核 A/B 门禁对抗：候选皇上 vs 现有皇上（共 ${evalGames} 局，配 kami + steward，正反位轮换）...`);
    const t0 = Date.now();
    const cpus = Math.min(os.cpus().length, evalGames);
    const per = Math.ceil(evalGames / cpus);
    const jobs = [];
    for (let i = 0; i < cpus; i++) {
      const from = i * per, to = Math.min(evalGames, from + per);
      if (from < to) jobs.push(new Promise((res, rej) => { const w = new Worker(SELF, { workerData: { from, to, candPath } }); w.on('message', res); w.on('error', rej); }));
    }
    const parts = await Promise.all(jobs);
    const tot = parts.reduce((a, b) => ({ wCand: a.wCand + b.wCand, wBase: a.wBase + b.wBase, wOther: a.wOther + b.wOther, sCand: a.sCand + b.sCand, sBase: a.sBase + b.sBase }), { wCand: 0, wBase: 0, wOther: 0, sCand: 0, sBase: 0 });
    const avgC = (tot.sCand / evalGames).toFixed(1), avgB = (tot.sBase / evalGames).toFixed(1);
    console.log(`对抗结果（${((Date.now() - t0) / 1000).toFixed(1)}s）：候选 ${tot.wCand} 胜（均分 ${avgC}） vs 现有 ${tot.wBase} 胜（均分 ${avgB}），他城 ${tot.wOther} 胜`);
    const win = tot.wCand > tot.wBase || (tot.wCand === tot.wBase && tot.sCand > tot.sBase);
    if (win && apply) {
      fs.copyFileSync(candPath, targetPath);
      console.log(`✓ 候选权重胜出，已更新 ${targetPath}`);
    } else if (win) {
      console.log('✓ 候选权重胜出！（当前为试跑模式，未覆盖文件；加 --apply 可自动写回）');
    } else {
      console.log('× 候选权重未超过现有权重，保留原权重不变。');
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (isMainThread) main();
else evalWorker();
