// 自我对弈数据：跑整局，记录超级蛇每个回合根局面的特征 + 最终胜负
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import vm from 'node:vm';
import os from 'node:os';
const HOME = process.env.HOME;
if (isMainThread) {
  const [MODE, out, games = 200, netFile = '', budget = 6] = process.argv.slice(2);
  const { DEFAULT } = await import(`./${MODE}-params.mjs`);
  const { build } = await import('./build.mjs');
  const net = netFile ? fs.readFileSync(netFile, 'utf8') : null;
  const P = { ...DEFAULT, ...JSON.parse(process.env.PJ || '{}'), budget: +budget, dump: 1, ...(net ? { nnMix: +(process.env.MIX || 1) } : {}) };
  const sup = build(MODE, P, net);
  const opps = (process.env.OPPS || 'self,opus,self,sonnet,opus,haiku,self,veteran').split(',');
  const oppCode = Object.fromEntries(opps.filter((o) => o !== 'self').map((o) => [o, fs.readFileSync(`${HOME}/work/ca/bots/${MODE}/${o}.js`, 'utf8')]));
  const NW = +(process.env.WORKERS || 4);
  const ws = fs.createWriteStream(out, { flags: 'a' });
  let next = 0, done = 0, rows = 0; const t0 = Date.now(); const res = { w: 0, d: 0, l: 0 };
  await Promise.all(Array.from({ length: NW }, () => new Promise((resolve) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { sup, oppCode, MODE } });
    const feed = () => { if (next >= +games) { w.terminate(); resolve(); return; } const i = next++; const o = opps[i % opps.length]; w.postMessage({ seed: (Math.random() * 1e9) | 0, opp: o, swap: i % 2 }); };
    w.on('message', (m) => { for (const r of m.rows) ws.write(JSON.stringify(r) + '\n'); rows += m.rows.length; done++; if (m.opp !== 'self') { if (m.sw === 1) res.w++; else if (m.sw === 0) res.d++; else res.l++; } if (done % 20 === 0) console.log(`${done} games ${rows} rows ${((Date.now() - t0) / 1000) | 0}s vs-others ${res.w}-${res.d}-${res.l}`); feed(); });
    feed();
  })));
  ws.end(); console.log('done', rows, res);
} else {
  const { MODES } = await import(`${HOME}/work/ca/modes/index.js`);
  const mode = MODES[workerData.MODE];
  const mk = (code) => { const ctx = vm.createContext({ console: { log() {} } }); new vm.Script(code + '\n;globalThis.__act=act;').runInContext(ctx); return { ctx, mem: {} }; };
  parentPort.on('message', ({ seed, opp, swap }) => {
    const A = mk(workerData.sup), B = opp === 'self' ? mk(workerData.sup) : mk(workerData.oppCode[opp]);
    const bots = swap ? [B, A] : [A, B];
    const isSup = swap ? [opp === 'self', true] : [true, opp === 'self'];
    const world = mode.create(seed);
    const rec = [[], []], goals = [];
    while (!mode.isOver(world)) {
      const acts = bots.map((b, i) => {
        const st = mode.observe(world, i);
        try { const a = b.ctx.__act(st, b.mem); if (isSup[i] && b.mem.__f) { rec[i].push([world.tick, b.mem.__f]); b.mem.__f = null; } return a; } catch { return null; }
      });
      mode.step(world, acts); for (const e of world.events) if (e.type === 'goal') goals.push([world.tick, e.team]); world.events.length = 0;
    }
    const r = mode.result(world);
    const rows = [];
    for (let i = 0; i < 2; i++) if (isSup[i]) { const y = r.winner === i ? 1 : r.winner === -1 ? 0.5 : 0; const n = rec[i].length; rec[i].forEach(([t, f], k) => {
      let yy = y, kk = n - k;
      if (process.env.LABEL === 'nextgoal') { const g = goals.find((q) => q[0] > t); yy = g ? (g[1] === i ? 1 : 0) : 0.5; kk = g ? g[0] - t : 9999; }
      rows.push({ f: f.map((v) => +v.toFixed(4)), y: yy, k: kk });
    }); }
    const supIdx = swap ? 1 : 0;
    parentPort.postMessage({ rows, opp, sw: r.winner === supIdx ? 1 : r.winner === -1 ? 0 : -1 });
  });
}
