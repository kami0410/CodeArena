// 网页版：每场比赛在一个 Web Worker 里跑（rt/match-worker.js），死循环卡住时看门狗终止它。
// 环境里没有 Worker（比如某些浏览器的 SharedWorker 里）就直接在当前线程跑。
import { simulate } from './simulate.js';

const CAN_WORKER = typeof Worker === 'function';
const MAX_PARALLEL = CAN_WORKER ? Math.max(1, Math.min(4, ((self.navigator && navigator.hardwareConcurrency) || 2) - 1)) : 1;
const STALL_MS = 4000; // 这么久没有进度消息，就当程序卡死
let running = 0;
const waiting = [];

async function slot() {
  if (running < MAX_PARALLEL) { running++; return; }
  await new Promise((r) => waiting.push(r));
  running++;
}
function release() {
  running--;
  const next = waiting.shift();
  if (next) next();
}

export async function runMatch(job, { wallTimeoutMs = 180000 } = {}) {
  await slot();
  try {
    if (!CAN_WORKER) { await new Promise((r) => setTimeout(r, 0)); return simulate(job); }
    return await runWorker(job, wallTimeoutMs);
  } finally {
    release();
  }
}

function runWorker(job, wallTimeoutMs) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../_rt/match-worker.js', import.meta.url), { type: 'module' });
    let done = false, last = Date.now();
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); clearInterval(dog); worker.terminate(); fn(v); };
    const timer = setTimeout(() => finish(reject, new Error('比赛超时被终止')), wallTimeoutMs);
    const dog = setInterval(() => { if (Date.now() - last > STALL_MS) finish(reject, new Error('选手程序卡死（疑似死循环），比赛被终止')); }, 500);
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.alive) { last = Date.now(); return; }
      if (m.ok) finish(resolve, m); else finish(reject, new Error(m.error));
    };
    worker.onerror = (e) => finish(reject, new Error(e.message || '比赛线程出错'));
    worker.postMessage(job);
  });
}
