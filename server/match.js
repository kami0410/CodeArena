// 在 worker 线程里跑比赛：AI 代码死循环、爆内存都不会拖垮主服务。
import { Worker } from 'node:worker_threads';
import os from 'node:os';

const MAX_PARALLEL = Math.max(1, Math.min(4, os.cpus().length - 1));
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

// 先用沙盒快速模式跑（见 sandbox.js），父线程当看门狗：某次 act 调用卡住超过硬切断线，就终止 worker、用普通模式重跑整场。
// ARENA_SAFE_SANDBOX=1 关掉快速模式。
const FAST = process.env.ARENA_SAFE_SANDBOX !== '1';
const WATCH_EVERY = 20;

export async function runMatch(job, { wallTimeoutMs = 180000 } = {}) {
  await slot();
  try {
    if (FAST) {
      const r = await runWorker(job, wallTimeoutMs, true);
      if (r !== STUCK) return r;
    }
    return await runWorker(job, wallTimeoutMs, false);
  } finally {
    release();
  }
}

const STUCK = Symbol('stuck');
function runWorker(job, wallTimeoutMs, fast) {
  return new Promise((resolve, reject) => {
    const watch = fast ? new Int32Array(new SharedArrayBuffer(4)) : null;
    const watchBase = Date.now();
    const worker = new Worker(new URL('./match-worker.js', import.meta.url), {
      workerData: fast ? { ...job, fast: true, watch, watchBase } : job,
      resourceLimits: { maxOldGenerationSizeMb: 384 },
    });
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); clearInterval(dog); fn(v); };
    const timer = setTimeout(() => { worker.terminate(); finish(reject, new Error('比赛超时被终止')); }, wallTimeoutMs);
    const hardMs = (job.timeoutMs || 30) * 2;
    const dog = fast ? setInterval(() => {
      const start = Atomics.load(watch, 0);
      if (start && Date.now() - watchBase - start > hardMs + WATCH_EVERY) { worker.terminate(); finish(resolve, STUCK); }
    }, WATCH_EVERY) : null;
    worker.once('message', (m) => {
      worker.terminate();
      if (m.ok) finish(resolve, m); else finish(reject, new Error(m.error));
    });
    worker.once('error', (e) => finish(reject, e));
    worker.once('exit', (code) => { if (code !== 0 && code !== 1) finish(reject, new Error(`比赛进程异常退出 ${code}`)); });
  });
}
