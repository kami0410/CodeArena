// 并行评估：worker 池跑确定性对局
import { Worker } from 'node:worker_threads';
import os from 'node:os';
const N = Number(process.env.WORKERS || os.cpus().length);
const workers = [], idle = [], queue = [];
const SRC = `
import { parentPort } from 'node:worker_threads';
import { simulate } from '${process.env.HOME}/work/${process.env.CA || 'ci'}/server/simulate.js';
parentPort.on('message', (j) => {
  try { const r = simulate({ fast: true, ...j, record: false }); parentPort.postMessage({ id: j.id, ok: true, result: { winner: r.result.winner, reason: r.result.reason, scores: r.result.scores, ticks: r.result.ticks, places: r.result.places, points: r.result.points }, rep: r.botReports.map((b) => ({ slow: b.slow, slowest: b.slowestMs, to: b.timeouts, err: b.errors, ce: b.compileError, es: b.errorSamples })) }); }
  catch (e) { parentPort.postMessage({ id: j.id, ok: false, error: String(e.stack || e) }); }
});`;
let nextId = 1; const pending = new Map();
function spawn() {
  const w = new Worker(SRC, { eval: true, type: 'module' });
  w.on('message', (m) => { const p = pending.get(m.id); pending.delete(m.id); idle.push(w); pump(); m.ok ? p.res(m) : p.rej(new Error(m.error)); });
  w.on('error', (e) => console.error('worker error', e));
  workers.push(w); idle.push(w);
}
function pump() { while (idle.length && queue.length) { const w = idle.pop(); const j = queue.shift(); w.postMessage(j); } }
export function run(job) { if (!workers.length) for (let i = 0; i < N; i++) spawn(); return new Promise((res, rej) => { const id = nextId++; pending.set(id, { res, rej }); queue.push({ ...job, id }); pump(); }); }
export function close() { for (const w of workers) w.terminate(); }
// 甲 vs 乙 在若干种子上各打先后手，返回从甲视角的统计
export async function duel(modeId, A, B, seeds, timeoutMs = 30) {
  const jobs = [];
  for (const seed of seeds) for (const swap of [false, true]) jobs.push(run({ modeId, bots: swap ? [B, A] : [A, B], seed, timeoutMs }).then((m) => ({ m, swap, seed })));
  const out = await Promise.all(jobs);
  const s = { w: 0, d: 0, l: 0, margin: 0, slowA: 0, slowestA: 0, toA: 0, errA: 0, games: out.length, detail: [] };
  for (const { m, swap, seed } of out) {
    const me = swap ? 1 : 0, r = m.result;
    if (r.winner === me) s.w++; else if (r.winner === -1) s.d++; else s.l++;
    s.margin += r.scores[me] - r.scores[1 - me];
    const ra = m.rep[me]; s.slowA += ra.slow; s.slowestA = Math.max(s.slowestA, ra.slowest); s.toA += ra.to; s.errA += ra.err;
    if (ra.ce || ra.es?.length) s.errSample = ra.ce || ra.es[0].msg;
    s.detail.push([seed, swap ? 1 : 0, r.winner === me ? 1 : r.winner === -1 ? 0 : -1, r.scores[me], r.scores[1 - me], r.reason]);
  }
  s.margin /= out.length;
  return s;
}

// 四人混战：A 轮流坐 4 个座位，其余 3 个座位是 B
export async function ffa(modeId, A, B, seeds, timeoutMs = 30) {
  const jobs = [];
  for (const seed of seeds) for (let seat = 0; seat < 4; seat++) {
    const bots = [B, B, B, B]; bots[seat] = A;
    jobs.push(run({ modeId, bots, seed, timeoutMs }).then((m) => ({ m, seat })));
  }
  const out = await Promise.all(jobs);
  const s = { w: 0, d: 0, l: 0, margin: 0, games: out.length, pts: 0, slowestA: 0 };
  for (const { m, seat } of out) {
    const r = m.result;
    if (r.winner === seat) s.w++; else if (r.places && r.places[seat] === 1) s.d++; else s.l++;
    s.pts += r.points ? r.points[seat] : 0;
    s.slowestA = Math.max(s.slowestA, m.rep[seat].slowest);
  }
  s.pts /= out.length; s.margin = s.pts - 2.25;
  return s;
}
