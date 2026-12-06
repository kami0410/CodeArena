// 人类上场时，对手程序在这个 Worker 里跑：和服务器沙盒一样，act 只看得到标准 JS 和 console，
// 状态按 JSON 进出、memory 整局保留。主线程按 tick 节奏发局面，拿不到回复就当这一回合没动。
let act = null;
let mem = {};
const logs = [];
const fakeConsole = {
  log: (...a) => { if (logs.length < 50) logs.push(a.map((x) => (typeof x === 'string' ? x : safeStr(x))).join(' ').slice(0, 300)); },
};
fakeConsole.warn = fakeConsole.error = fakeConsole.info = fakeConsole.debug = fakeConsole.log;

function safeStr(x) {
  try { return JSON.stringify(x); } catch { return String(x); }
}

function errText(e) {
  const name = e && e.name && e.name !== 'Error' ? `${e.name}: ` : '';
  return `${name}${(e && e.message) || e}`.slice(0, 300);
}

// 遮住 Worker 自带的全局对象：程序里写 globalThis.xxx 存东西照样能用，但碰不到网络和主线程
const HIDE = ['self', 'postMessage', 'onmessage', 'close', 'importScripts', 'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches', 'Worker', 'navigator', 'location'];

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      const g = {};
      const f = new Function('console', 'globalThis', ...HIDE, `${m.code}\n;return typeof act === 'function' ? act : undefined;`);
      act = f(fakeConsole, g, ...HIDE.map(() => undefined));
      if (typeof act !== 'function') throw new Error('代码里没有定义 function act(state, memory)');
      mem = {};
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'ready', error: errText(err) });
    }
    return;
  }
  if (m.type === 'step') {
    const t0 = performance.now();
    let action = null, error = null;
    try {
      const out = act(m.state, mem);
      // 和服务器一样按 JSON 往返：undefined、函数之类的东西会被丢掉
      const json = JSON.stringify(out);
      action = json === undefined ? null : JSON.parse(json);
    } catch (err) {
      error = errText(err);
    }
    self.postMessage({ type: 'act', seq: m.seq, action, error, ms: performance.now() - t0, logs: logs.splice(0) });
  }
};
