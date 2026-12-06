// 网页版沙盒：浏览器里没有 node:vm，选手程序用 new Function 编译，遮住网络和线程相关的全局对象。
// 接口和 server/sandbox.js 一样。浏览器里没法打断一次同步调用：超过硬切断线的调用事后记为超时；
// 真死循环由 match.js 的看门狗终止整个比赛线程。
const MAX_TIMEOUTS = 25;
const HIDE = ['self', 'postMessage', 'onmessage', 'close', 'importScripts', 'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches', 'Worker', 'SharedWorker', 'navigator', 'location', 'eval', 'Function'];

export class NeedSafeMode extends Error {
  constructor(label) { super(`${label} 单次调用超过硬切断线`); this.name = 'NeedSafeMode'; }
}

export function createBot(code, { timeoutMs = 30, label = 'bot' } = {}) {
  const logs = [];
  const errors = [];
  const stats = { calls: 0, errors: 0, timeouts: 0, slow: 0, slowest: 0, disabled: false, compileError: null };
  const log = (...a) => { if (logs.length < 50) logs.push(a.map((x) => (typeof x === 'string' ? x : safeStr(x))).join(' ').slice(0, 300)); };
  const sandboxConsole = { log, warn: log, error: log, info: log, debug: log };
  let act = null;
  const mem = {};
  try {
    const g = {};
    const f = new Function('console', 'globalThis', ...HIDE, `${code}\n;return typeof act === 'function' ? act : undefined;`);
    act = f(sandboxConsole, g, ...HIDE.map(() => undefined));
    if (typeof act !== 'function') throw new Error('代码里没有定义 function act(state, memory)');
  } catch (e) {
    stats.compileError = cleanError(e);
    act = null;
  }
  return {
    ok: !!act,
    stats, logs, errors,
    step(state) {
      if (!act || stats.disabled) return null;
      stats.calls++;
      const input = JSON.parse(JSON.stringify(state));
      const t0 = performance.now();
      try {
        const out = JSON.stringify(act(input, mem));
        const ms = performance.now() - t0;
        if (globalThis.__beat) globalThis.__beat();
        if (ms > timeoutMs * 2) {
          stats.timeouts++;
          if (stats.timeouts >= MAX_TIMEOUTS) stats.disabled = true;
          const msg = '执行超时（单次 act 调用超过时间限制）';
          if (errors.length < 8 && !errors.some((x) => x.msg === msg)) errors.push({ tick: state.tick, msg });
          return null;
        }
        if (ms > stats.slowest) stats.slowest = ms;
        if (ms > timeoutMs) stats.slow++;
        return typeof out === 'string' ? JSON.parse(out) : null;
      } catch (e) {
        const msg = cleanError(e);
        stats.errors++;
        if (errors.length < 8 && !errors.some((x) => x.msg === msg)) errors.push({ tick: state.tick, msg });
        return null;
      }
    },
  };
}

function safeStr(x) {
  try { return JSON.stringify(x); } catch { return String(x); }
}

function cleanError(e) {
  if (!e) return '未知错误';
  const name = e.name && e.name !== 'Error' ? `${e.name}: ` : '';
  return `${name}${e.message || e}`.slice(0, 400);
}
