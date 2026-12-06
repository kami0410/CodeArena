// 四人乱斗自我对弈数据：brawl2（dump 模式）坐若干席位，记录它每回合根局面的特征 + 最终名次分（5/3/1/0 → 1/0.6/0.2/0）
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import vm from 'node:vm';
const HOME = process.env.HOME;
if (isMainThread) {
  const [out, games = 100, netFile = '', budget = 6] = process.argv.slice(2);
  const { build } = await import('./build.mjs');
  const net = netFile ? fs.readFileSync(netFile, 'utf8') : null;
  const sup = build('brawl2', { budget: +budget, dump: 1 }, null);
  const oppCode = { opus: fs.readFileSync(`${HOME}/work/ci/bots/brawl/opus.js`, 'utf8'), veteran: fs.readFileSync(`${HOME}/work/ci/bots/brawl/veteran.js`, 'utf8') };
  const CFG = [['S', 'opus', 'opus', 'veteran'], ['S', 'S', 'opus', 'opus'], ['S', 'S', 'S', 'S'], ['S', 'opus', 'opus', 'opus']];
  const NW = +(process.env.WORKERS || 4);
  const ws = fs.createWriteStream(out, { flags: 'a' });
  let next = 0, done = 0, rows = 0; const t0 = Date.now();
  await Promise.all(Array.from({ length: NW }, () => new Promise((resolve) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { sup, oppCode } });
    const feed = () => { if (next >= +games) { w.terminate(); resolve(); return; } const i = next++; const c = CFG[i % CFG.length].slice(); const r = i % 4; const cfg = c.slice(r).concat(c.slice(0, r)); w.postMessage({ seed: (Math.random() * 1e9) | 0, cfg }); };
    w.on('message', (m) => { for (const r of m.rows) ws.write(JSON.stringify(r) + '\n'); rows += m.rows.length; done++; if (done % 20 === 0) console.log(`${done} games ${rows} rows ${((Date.now() - t0) / 1000) | 0}s`); feed(); });
    feed();
  })));
  ws.end(); console.log('done', rows);
} else {
  const { MODES } = await import(`${HOME}/work/ci/modes/index.js`);
  const mode = MODES.brawl;
  const mk = (code) => { const ctx = vm.createContext({ console: { log() {} } }); new vm.Script(code + '\n;globalThis.__act=act;').runInContext(ctx); return { ctx, mem: {} }; };
  parentPort.on('message', ({ seed, cfg }) => {
    const bots = cfg.map((c) => mk(c === 'S' ? workerData.sup : workerData.oppCode[c]));
    const world = mode.create(seed);
    const rec = cfg.map(() => []);
    while (!mode.isOver(world)) {
      const acts = bots.map((b, i) => {
        if (!world.snakes[i].alive) return null;
        const st = mode.observe(world, i);
        try { const a = b.ctx.__act(st, b.mem); if (cfg[i] === 'S' && b.mem.d && b.mem.d.__f) { rec[i].push(b.mem.d.__f); b.mem.d.__f = null; } return a; } catch { return null; }
      });
      mode.step(world, acts); world.events.length = 0;
    }
    const r = mode.result(world);
    const rows = [];
    cfg.forEach((c, i) => { if (c !== 'S') return; const y = (r.points ? r.points[i] : 0) / 5; const n = rec[i].length; rec[i].forEach((f, k) => rows.push({ f: f.map((v) => +v.toFixed(4)), y, k: n - k })); });
    parentPort.postMessage({ rows });
  });
}
