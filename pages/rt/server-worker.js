// 网页版的"服务器"：整个 Node 服务（server/index.js，含 /city/ 群岛争霸）在这个 Worker 里跑。
// 页面通过 client.js 把 /api/... 请求发过来。能用 SharedWorker 时所有标签页共用一个，对局只跑一份。
import './globals.js';
import { initFs, flush, wipe, usageBytes } from './node/fs.js';
import { dispatch, ready } from './node/http.js';

const ports = new Set();
const pending = new Map(); // port -> Map(id -> close)
let bootError = null;

const boot = (async () => {
  await initFs();
  await import('../server/index.js');
  await ready;
})().catch((e) => { bootError = String((e && e.stack) || e); console.error(e); });

function onMessage(port, m) {
  if (m.t === 'req') {
    boot.then(() => {
      if (bootError) { port.postMessage({ t: 'head', id: m.id, status: 500, headers: { 'content-type': 'application/json' } }); port.postMessage({ t: 'chunk', id: m.id, data: JSON.stringify({ error: `网页版启动失败：${bootError}` }) }); port.postMessage({ t: 'end', id: m.id }); return; }
      const mine = pending.get(port) || new Map(); pending.set(port, mine);
      const close = dispatch(m, {
        head: (status, headers) => port.postMessage({ t: 'head', id: m.id, status, headers }),
        chunk: (data) => port.postMessage({ t: 'chunk', id: m.id, data }),
        end: () => { mine.delete(m.id); port.postMessage({ t: 'end', id: m.id }); },
      });
      mine.set(m.id, close);
    });
  } else if (m.t === 'abort') {
    const mine = pending.get(port); const c = mine && mine.get(m.id);
    if (c) { mine.delete(m.id); c(); }
  } else if (m.t === 'bye') {
    const mine = pending.get(port);
    if (mine) for (const c of mine.values()) c();
    pending.delete(port); ports.delete(port);
    flush();
  } else if (m.t === 'flush') flush();
  else if (m.t === 'wipe') wipe().then(() => port.postMessage({ t: 'wiped' }));
  else if (m.t === 'usage') port.postMessage({ t: 'usage', bytes: usageBytes() });
}

function attach(port) {
  ports.add(port);
  port.onmessage = (e) => onMessage(port, e.data);
  port.start?.();
  boot.then(() => port.postMessage({ t: 'ready', error: bootError }));
}

if ('onconnect' in self) self.onconnect = (e) => attach(e.ports[0]);
else attach(self);
