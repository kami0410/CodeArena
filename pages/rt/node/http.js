// 浏览器里的 node:http：createServer 只是登记处理函数；页面发来的请求由 server-worker.js 转成假的 req/res 交给它。
import { Buffer } from '../buffer.js';
let handler = null;
let readyResolve;
export const ready = new Promise((r) => { readyResolve = r; });

export function createServer(fn) {
  handler = fn;
  const srv = { listen(...a) { const cb = a.find((x) => typeof x === 'function'); readyResolve(); if (cb) setTimeout(cb, 0); return srv; }, on() { return srv; }, close() {}, address: () => ({ port: 0 }) };
  return srv;
}

// req: { method, url, headers, body(string) }；sink: { head(status, headers), chunk(string|Uint8Array), end() }
export function dispatch(r, sink) {
  const closeFns = [];
  const body = r.body == null ? [] : [Buffer.from(r.body)];
  const req = {
    method: r.method || 'GET', url: r.url, headers: { host: 'pages.local', ...(r.headers || {}) },
    on(ev, f) { if (ev === 'close') closeFns.push(f); return req; },
    once(ev, f) { return req.on(ev, f); },
    async *[Symbol.asyncIterator]() { for (const b of body) yield b; },
  };
  let headersSent = false, ended = false;
  const res = {
    statusCode: 200,
    _headers: {},
    get headersSent() { return headersSent; },
    get writableEnded() { return ended; },
    setHeader(k, v) { res._headers[k.toLowerCase()] = v; },
    getHeader(k) { return res._headers[k.toLowerCase()]; },
    writeHead(status, headers = {}) {
      if (headersSent) return res;
      res.statusCode = status;
      for (const [k, v] of Object.entries(headers)) res._headers[k.toLowerCase()] = v;
      headersSent = true;
      sink.head(status, res._headers);
      return res;
    },
    write(c) { if (ended) return false; if (!headersSent) res.writeHead(res.statusCode); if (c != null && c.length) sink.chunk(typeof c === 'string' ? c : new Uint8Array(c)); return true; },
    end(c) { if (ended) return res; if (c != null) res.write(c); else if (!headersSent) res.writeHead(res.statusCode); ended = true; sink.end(); return res; },
    on() { return res; }, once() { return res; },
  };
  Promise.resolve().then(() => handler(req, res)).catch((e) => { if (!headersSent) res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: String(e && e.message || e) })); });
  return () => { for (const f of closeFns) try { f(); } catch {} };
}
export default { createServer, dispatch, ready };
