// 网页版前端垫片：页面上原本发给本地 Node 服务的请求（/api/...、/city/api/...、EventSource、下载链接）
// 改发给浏览器里的服务 Worker（server-worker.js）。页面代码本身不用改。
const RT = new URL('./', import.meta.url);
const BASE = RT.pathname.replace(/_rt\/$/, '').replace(/\/$/, ''); // 网站根（不带结尾 /），挂在 github.io/仓库名/ 下就是 /仓库名
self.__BASE = BASE;
self.__PAGES = true;

let port;
try {
  if (typeof SharedWorker === 'function' && !/[?&]noshared\b/.test(location.search)) {
    const sw = new SharedWorker(new URL('./server-worker.js', RT), { type: 'module', name: 'ashen-isles' });
    port = sw.port;
    port.start();
  }
} catch (e) { port = null; }
if (!port) port = new Worker(new URL('./server-worker.js', RT), { type: 'module', name: 'ashen-isles' });
addEventListener('pagehide', () => port.postMessage({ t: 'bye' }));

const streams = new Map();
let seq = 0;
port.onmessage = (e) => {
  const m = e.data;
  if (m.t === 'ready') { if (m.error) showBootError(m.error); return; }
  const s = streams.get(m.id);
  if (!s) return;
  if (m.t === 'head') s.head(m);
  else if (m.t === 'chunk') s.chunk(m.data);
  else if (m.t === 'end') { streams.delete(m.id); s.end(); }
};

function showBootError(msg) {
  const d = document.createElement('pre');
  d.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;max-height:40vh;overflow:auto;background:#300;color:#fdd;padding:10px;font:12px monospace;border-radius:6px;white-space:pre-wrap';
  d.textContent = `网页版启动失败（请把这段发给作者）：\n${msg}`;
  (document.body || document.documentElement).append(d);
}

// 返回应用内路径（/api/... 或 /city/api/...），不是接口就返回 null
function apiPath(u) {
  const url = new URL(u, location.href);
  if (url.origin !== location.origin) return null;
  let p = url.pathname;
  if (BASE && p.startsWith(`${BASE}/`)) p = p.slice(BASE.length);
  if (p.startsWith('/api/') || p.startsWith('/city/api/') || p === '/city/api') return p + url.search;
  return null;
}

const enc = new TextEncoder();
function request(path, { method = 'GET', headers = {}, body = null, signal } = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    let ctrl;
    const stream = new ReadableStream({
      start(c) { ctrl = c; },
      cancel() { streams.delete(id); port.postMessage({ t: 'abort', id }); },
    });
    streams.set(id, {
      head: (m) => resolve(new Response(stream, { status: m.status, headers: m.headers })),
      chunk: (d) => { try { ctrl.enqueue(typeof d === 'string' ? enc.encode(d) : d); } catch {} },
      end: () => { try { ctrl.close(); } catch {} },
    });
    if (signal) {
      if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
      signal.addEventListener('abort', () => { streams.delete(id); port.postMessage({ t: 'abort', id }); try { ctrl.error(new DOMException('Aborted', 'AbortError')); } catch {} reject(new DOMException('Aborted', 'AbortError')); });
    }
    port.postMessage({ t: 'req', id, method: method.toUpperCase(), url: path, headers, body });
  });
}

const nativeFetch = self.fetch.bind(self);
self.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
  const p = apiPath(url);
  if (!p) return nativeFetch(input, init);
  let body = init.body ?? null;
  if (body != null && typeof body !== 'string') body = await new Response(body).text();
  const headers = {};
  if (init.headers) for (const [k, v] of new Headers(init.headers)) headers[k] = v;
  return request(p, { method: init.method || (typeof input === 'object' && input.method) || 'GET', headers, body, signal: init.signal });
};

// EventSource：接口地址走 Worker 流，别的仍用原生
const NativeES = self.EventSource;
class PagesEventSource extends EventTarget {
  constructor(url) {
    const p = apiPath(url);
    if (!p) return new NativeES(url);
    super();
    this.url = url; this.readyState = 0; this.onmessage = null; this.onerror = null; this.onopen = null;
    this._ctl = new AbortController();
    this._run(p);
  }
  async _run(p) {
    try {
      const res = await request(p, { signal: this._ctl.signal });
      this.readyState = 1;
      const ev = new Event('open'); this.dispatchEvent(ev); this.onopen?.(ev);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          let type = 'message'; const data = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) type = line.slice(6).trim();
            else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
          }
          if (!data.length) continue;
          const me = new MessageEvent(type, { data: data.join('\n') });
          this.dispatchEvent(me);
          if (type === 'message') this.onmessage?.(me);
        }
      }
    } catch (e) { /* 关闭或中断 */ }
    if (this.readyState !== 2) { this.readyState = 2; const ev = new Event('error'); this.dispatchEvent(ev); this.onerror?.(ev); }
  }
  close() { this.readyState = 2; this._ctl.abort(); }
}
PagesEventSource.CONNECTING = 0; PagesEventSource.OPEN = 1; PagesEventSource.CLOSED = 2;
self.EventSource = PagesEventSource;

// 下载链接（导出代码等）：拦下来，经 Worker 取回再交给浏览器保存
document.addEventListener('click', async (e) => {
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a) return;
  const p = apiPath(a.getAttribute('href'));
  if (!p) return;
  e.preventDefault();
  const res = await request(p);
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const m = cd.match(/filename\*=UTF-8''([^;]+)/) || cd.match(/filename="([^"]+)"/);
  const name = m ? decodeURIComponent(m[1]) : (p.split('/').pop().split('?')[0] || 'download');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}, true);

// 给页面用的小工具：清空本地存档
self.__pagesWipe = () => new Promise((r) => { const h = (e) => { if (e.data.t === 'wiped') { port.removeEventListener?.('message', h); r(); } }; port.addEventListener?.('message', h); port.postMessage({ t: 'wipe' }); });

// 第一次打开时说明网页版和本地版的区别（关掉后不再出现）
const NOTE_KEY = 'ashen.pages.note.v1';
function pagesNote() {
  if (localStorage.getItem(NOTE_KEY)) return;
  const box = document.createElement('div');
  box.setAttribute('role', 'note');
  box.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:9999;max-width:420px;padding:14px 16px;border-radius:12px;background:rgba(18,16,14,.94);color:#eadfcb;border:1px solid rgba(232,190,110,.35);box-shadow:0 10px 30px rgba(0,0,0,.5);font:13px/1.7 system-ui,"PingFang SC","Microsoft YaHei",sans-serif';
  box.innerHTML = '<b style="color:#f3c66b">这是网页版</b><br>'
    + '游戏全部在你的浏览器里运行：内置机器人对战、亲自上场、闯关、和皇上打城邦都能玩，存档只保存在这个浏览器里。<br>'
    + '要让大模型写代码或当城主，需要在右上角填自己的 API Key（只存在本机浏览器，不会上传）；服务商必须允许浏览器跨域调用，否则请下载本地版运行。'
    + '<div style="margin-top:8px;display:flex;gap:10px;justify-content:flex-end"><button data-wipe style="background:none;border:0;color:#b9a98c;cursor:pointer;font:inherit">清空本地存档</button><button data-ok style="background:#e8b45a;color:#1a1408;border:0;border-radius:8px;padding:4px 14px;cursor:pointer;font:inherit;font-weight:600">知道了</button></div>';
  box.querySelector('[data-ok]').onclick = () => { localStorage.setItem(NOTE_KEY, '1'); box.remove(); };
  box.querySelector('[data-wipe]').onclick = async () => { if (!confirm('清空这个浏览器里的全部存档（赛季、回放、城邦对局、战绩、API 设置）？无法恢复。')) return; await self.__pagesWipe(); location.reload(); };
  document.body.append(box);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pagesNote); else pagesNote();
