// 给服务器代码准备 Node 的全局对象：process、Buffer。只放用得到的部分。
import { Buffer } from './buffer.js';
const listeners = {};
const env = {
  ARENA_PAGES: '1',
  CITYSTATE_NO_RESUME: '0',
};
globalThis.Buffer = Buffer;
globalThis.process = {
  env,
  pid: 1,
  platform: 'browser',
  argv: [],
  versions: {},
  cwd: () => '/',
  loadEnvFile() { throw Object.assign(new Error('no .env in browser'), { code: 'ENOENT' }); },
  on(ev, fn) { (listeners[ev] ||= []).push(fn); return this; },
  once(ev, fn) { return this.on(ev, fn); },
  off() { return this; },
  emit(ev, ...a) { for (const f of listeners[ev] || []) f(...a); },
  exit() {},
  kill() { throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' }); },
  nextTick: (f, ...a) => queueMicrotask(() => f(...a)),
  memoryUsage: () => ({ heapUsed: 0, rss: 0 }),
  hrtime: Object.assign(() => [0, 0], { bigint: () => BigInt(Math.round(performance.now() * 1e6)) }),
  stdout: { write: (s) => console.log(String(s).replace(/\n$/, '')) },
  stderr: { write: (s) => console.warn(String(s).replace(/\n$/, '')) },
};
if (typeof globalThis.setImmediate !== 'function') globalThis.setImmediate = (f, ...a) => setTimeout(f, 0, ...a);
// Node 的定时器有 unref()，浏览器返回数字：补一个包装让 .unref() 不报错
for (const k of ['setTimeout', 'setInterval']) {
  const orig = globalThis[k].bind(globalThis);
  globalThis[k] = (...a) => { const id = orig(...a); return new Proxy(Object(id), { get: (t, p) => (p === 'unref' || p === 'ref' ? () => t : p === Symbol.toPrimitive ? () => id : p === 'hasRef' ? () => false : t[p]) }); };
}
for (const k of ['clearTimeout', 'clearInterval']) {
  const orig = globalThis[k].bind(globalThis);
  globalThis[k] = (id) => orig(id == null ? id : +id);
}
