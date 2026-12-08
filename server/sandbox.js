// 在独立的 vm 上下文里运行 AI 写的 act 函数。
// 注意：vm 不是安全边界，只用来隔离全局变量和限时；每场比赛另外跑在 worker 线程里并限制内存。
// 限时：选手按 timeoutMs（30 毫秒）写代码；硬切断放宽到 2 倍，避免机器偶发卡顿把正常代码误判超时。
// 超过 timeoutMs 但没被切断的调用记为"慢调用"，同样计入统计和战报。
//
// 快速模式（fast）：vm 的 timeout 每次调用都要新开一个看门狗线程，约 0.1 毫秒，对简单程序来说比 act 本身贵几十倍。
// 快速模式不带 timeout 直接跑；一旦某次调用超过硬切断线（本该被切断），就抛 NeedSafeMode，由调用方用普通模式把整场重跑一遍，
// 结果和一开始就用普通模式一样。真死循环靠外面的看门狗：watch 是一个 Int32Array（共享内存），调用期间 watch[0] 写开始时刻，
// 父线程发现卡住超过硬切断线就终止整个 worker，再用普通模式重跑（见 match.js）。
import vm from 'node:vm';

const MAX_TIMEOUTS = 25;

export class NeedSafeMode extends Error {
  constructor(label) { super(`${label} 单次调用超过硬切断线，改用普通模式重跑`); this.name = 'NeedSafeMode'; }
}

export function createBot(code, { timeoutMs = 30, initTimeoutMs = 1000, label = 'bot', fast = false, watch = null, watchBase = 0 } = {}) {
  const logs = [];
  const errors = [];
  const stats = { calls: 0, errors: 0, timeouts: 0, slow: 0, slowest: 0, disabled: false, compileError: null };
  const sandbox = {
    console: {
      log: (...a) => { if (logs.length < 50) logs.push(a.map((x) => (typeof x === 'string' ? x : safeStr(x))).join(' ').slice(0, 300)); },
    },
  };
  sandbox.console.warn = sandbox.console.log;
  sandbox.console.error = sandbox.console.log;
  vm.createContext(sandbox, { name: label, codeGeneration: { strings: false, wasm: false } });

  let stepScript = null;
  let fastFn = null;
  try {
    const init = new vm.Script(`${code}\n;globalThis.__act = typeof act === 'function' ? act : undefined; globalThis.__mem = {};`, { filename: `${label}.js` });
    init.runInContext(sandbox, { timeout: initTimeoutMs });
    if (typeof sandbox.__act !== 'function') throw new Error('代码里没有定义 function act(state, memory)');
    stepScript = new vm.Script('globalThis.__outJson = JSON.stringify(__act(JSON.parse(__inJson), __mem));', { filename: `${label}-step.js` });
    if (fast) {
      fastFn = vm.runInContext(`(() => {
        const clone = (x) => {
          if (x === null || typeof x !== 'object') return x;
          if (Array.isArray(x)) { const n = x.length, a = new Array(n); for (let i = 0; i < n; i++) a[i] = clone(x[i]); return a; }
          const o = {};
          for (const k in x) { const v = x[k]; if (v !== undefined) o[k] = clone(v); }
          return o;
        };
        return (s) => __act(clone(s), __mem);
      })()`, sandbox, { filename: `${label}-fast.js` });
    }
  } catch (e) {
    stats.compileError = cleanError(e);
  }

  return {
    ok: !!stepScript,
    stats, logs, errors,
    step(state) {
      if (!stepScript || stats.disabled) return null;
      stats.calls++;
      let out;
      const t0 = performance.now();
      try {
        if (fast) {
          if (watch) Atomics.store(watch, 0, Math.max(1, Date.now() - watchBase));
          try { out = fastFn(state); } finally { if (watch) Atomics.store(watch, 0, 0); }
          const ms = performance.now() - t0;
          if (ms > timeoutMs * 2) throw new NeedSafeMode(label);
          if (ms > stats.slowest) stats.slowest = ms;
          if (ms > timeoutMs) stats.slow++;
          return cloneOut(out);
        }
        sandbox.__inJson = JSON.stringify(state);
        sandbox.__outJson = undefined;
        stepScript.runInContext(sandbox, { timeout: timeoutMs * 2 });
        const ms = performance.now() - t0;
        if (ms > stats.slowest) stats.slowest = ms;
        if (ms > timeoutMs) stats.slow++;
        out = sandbox.__outJson;
        return typeof out === 'string' ? JSON.parse(out) : null;
      } catch (e) {
        if (e instanceof NeedSafeMode) throw e;
        if (fast && performance.now() - t0 > timeoutMs * 2) throw new NeedSafeMode(label); // 抛异常前已经超线：普通模式下这次会算超时
        const msg = cleanError(e);
        if (e && e.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') {
          stats.timeouts++;
          if (stats.timeouts >= MAX_TIMEOUTS) stats.disabled = true;
        } else stats.errors++;
        if (errors.length < 8 && !errors.some((x) => x.msg === msg)) errors.push({ tick: state.tick, msg });
        return null;
      }
    },
  };
}

function cloneOut(x, d = 0) {
  if (x === null || x === undefined) return null;
  const t = typeof x;
  if (t === 'number') return Number.isFinite(x) ? x : null;
  if (t === 'string' || t === 'boolean') return x;
  if (t !== 'object' || d > 8) return null;
  if (Array.isArray(x)) {
    const n = x.length, a = new Array(n);
    for (let i = 0; i < n; i++) a[i] = cloneOut(x[i], d + 1);
    return a;
  }
  const o = {};
  for (const k in x) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    const v = x[k];
    if (v !== undefined && typeof v !== 'function') o[k] = cloneOut(v, d + 1);
  }
  return o;
}

function safeStr(x) {
  try { return JSON.stringify(x); } catch { return String(x); }
}

function cleanError(e) {
  if (!e) return '未知错误';
  if (e.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') return '执行超时（单次 act 调用超过时间限制）';
  const stack = String(e.stack || '');
  const loc = stack.match(/p\d\.js:(\d+)(?::(\d+))?/);
  const name = e.name && e.name !== 'Error' ? `${e.name}: ` : '';
  let msg = `${name}${e.message || e}`;
  if (/code generation from strings disallowed/i.test(msg)) msg = '不允许使用 eval / new Function';
  return `${msg}${loc ? `（第 ${loc[1]} 行）` : ''}`.slice(0, 400);
}
