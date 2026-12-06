// 坦克对手走位数据：超级坦克（dump 模式）和各种对手打，记录"对手特征 → 之后 LK tick 各类机动的误差"
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import vm from 'node:vm';
const HOME = process.env.HOME;
if (isMainThread) {
  const [out, games = 100, paramsJson = '{}', netFile = ''] = process.argv.slice(2);
  const { DEFAULT } = await import('./tank-params.mjs');
  const { build } = await import('./build.mjs');
  const net = netFile ? fs.readFileSync(netFile, 'utf8') : null;
  const sup = build('tank', { ...DEFAULT, ...JSON.parse(paramsJson), dump: 1 }, net);
  const opps = (process.env.OPPS || 'opus,sonnet,haiku,opus,veteran,self').split(',');
  const oppCode = Object.fromEntries(opps.filter((o) => o !== 'self').map((o) => [o, fs.readFileSync(`${HOME}/work/ca/bots/tank/${o}.js`, 'utf8')]));
  const NW = +(process.env.WORKERS || 4);
  const ws = fs.createWriteStream(out, { flags: 'a' });
  let next = 0, done = 0, rows = 0; const t0 = Date.now(); const res = {};
  await Promise.all(Array.from({ length: NW }, () => new Promise((resolve) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { sup, oppCode } });
    const feed = () => { if (next >= +games) { w.terminate(); resolve(); return; } const i = next++; w.postMessage({ seed: (Math.random() * 1e9) | 0, opp: opps[i % opps.length], swap: i % 2 }); };
    w.on('message', (m) => { for (const r of m.rows) ws.write(JSON.stringify(r) + '\n'); rows += m.rows.length; done++; const k = (res[m.opp] ||= [0, 0, 0]); k[1 - m.sw]++; if (done % 10 === 0) console.log(`${done} games ${rows} rows ${((Date.now() - t0) / 1000) | 0}s`, JSON.stringify(res)); feed(); });
    feed();
  })));
  ws.end(); console.log('done', rows, JSON.stringify(res));
} else {
  const { MODES } = await import(`${HOME}/work/ca/modes/index.js`);
  const mode = MODES.tank;
  const mk = (code) => { const ctx = vm.createContext({ console: { log() {} } }); new vm.Script(code + '\n;globalThis.__act=act;').runInContext(ctx); return { ctx, mem: {} }; };
  parentPort.on('message', ({ seed, opp, swap }) => {
    const A = mk(workerData.sup), B = opp === 'self' ? mk(workerData.sup) : mk(workerData.oppCode[opp]);
    const bots = swap ? [B, A] : [A, B];
    const world = mode.create(seed);
    while (!mode.isOver(world)) {
      const acts = bots.map((b, i) => { try { return b.ctx.__act(JSON.parse(JSON.stringify(mode.observe(world, i))), b.mem); } catch (e) { return null; } });
      mode.step(world, acts); world.events.length = 0;
    }
    const r = mode.result(world), si = swap ? 1 : 0;
    const rows = (A.mem.__rows || []).map((x) => ({ ...x, opp }));
    parentPort.postMessage({ rows, opp, sw: r.winner === si ? 1 : r.winner === -1 ? 0 : -1 });
  });
}
