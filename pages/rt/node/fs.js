// 浏览器里的 node:fs：两层。
//  只读层 = 网站本身的静态文件（构建时生成清单 _rt/manifest.json，读文件用同步 XHR，Worker 里允许）；
//  可写层 = 内存里的 Map，变动在后台写进 IndexedDB，下次打开页面时先整体读回来（initFs）。
// 路径就是网址路径（store.js 用 import.meta.url 推出 ROOT，浏览器里得到的正是 /仓库名/ 这样的路径）。
import { Buffer } from '../buffer.js';

const SITE = new URL('../../', import.meta.url).pathname; // 网站根，以 / 结尾
const files = new Map(); // 可写层：path -> { data: string | Uint8Array, mtime }
const dirs = new Set();  // 可写层里显式建过的目录
const tomb = new Set();  // 删掉的静态文件
const cache = new Map(); // 静态文件内容缓存
let manifest = null;     // rel -> size

function loadManifest() {
  if (manifest) return manifest;
  const x = new XMLHttpRequest();
  x.open('GET', `${SITE}_rt/manifest.json`, false);
  x.send();
  manifest = x.status === 200 ? JSON.parse(x.responseText) : {};
  return manifest;
}
const staticDirs = (() => { let s = null; return () => { if (s) return s; s = new Set(); for (const rel of Object.keys(loadManifest())) { const parts = rel.split('/'); for (let i = 1; i < parts.length; i++) s.add(parts.slice(0, i).join('/')); } return s; }; })();

function norm(p) {
  if (p instanceof URL) p = decodeURIComponent(p.pathname);
  p = String(p).replace(/\\/g, '/');
  if (!p.startsWith('/')) p = `/${p}`;
  const out = [];
  for (const s of p.split('/')) { if (!s || s === '.') continue; if (s === '..') out.pop(); else out.push(s); }
  return `/${out.join('/')}`;
}
const relOf = (p) => (p + '/').startsWith(SITE) ? p.slice(SITE.length) : null;
const enoent = (p, op) => Object.assign(new Error(`ENOENT: no such file or directory, ${op} '${p}'`), { code: 'ENOENT', path: p });

function isStaticFile(p) { if (tomb.has(p)) return false; const r = relOf(p); return r != null && Object.hasOwn(loadManifest(), r); }
function isStaticDir(p) { if (tomb.has(p)) return false; const r = relOf(p); return r === '' || (r != null && staticDirs().has(r.replace(/\/$/, ''))); }
function isWDir(p) {
  if (dirs.has(p)) return true;
  const pre = p.endsWith('/') ? p : `${p}/`;
  for (const k of files.keys()) if (k.startsWith(pre)) return true;
  return false;
}
function readStatic(p) {
  if (cache.has(p)) return cache.get(p);
  const x = new XMLHttpRequest();
  x.open('GET', p, false);
  x.send();
  if (x.status !== 200) throw enoent(p, 'open');
  cache.set(p, x.responseText);
  return x.responseText;
}

// —— 持久化 ——
let db = null;
const dirty = new Map(); // path -> 'put' | 'del'
let flushTimer = null;
const DB_NAME = `ashen-isles:${SITE}`;
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('files'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function initFs() {
  loadManifest();
  try { db = await idb(); } catch (e) { console.warn('IndexedDB 不可用，存档只保留到关闭页面', e); return; }
  await new Promise((res) => {
    const tx = db.transaction('files', 'readonly');
    const req = tx.objectStore('files').openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return res();
      const v = c.value;
      if (v.dir) dirs.add(c.key); else if (v.tomb) tomb.add(c.key); else files.set(c.key, { data: v.data, mtime: v.mtime });
      c.continue();
    };
    req.onerror = () => res();
  });
}
function mark(p, op) {
  dirty.set(p, op);
  if (!flushTimer) flushTimer = setTimeout(flush, 300);
}
export function flush() {
  flushTimer = null;
  if (!db || !dirty.size) return;
  const tx = db.transaction('files', 'readwrite');
  const st = tx.objectStore('files');
  for (const [p, op] of dirty) {
    if (op === 'del') st.delete(p);
    else if (op === 'dir') st.put({ dir: true }, p);
    else if (op === 'tomb') st.put({ tomb: true }, p);
    else { const f = files.get(p); if (f) st.put({ data: f.data, mtime: f.mtime }, p); }
  }
  dirty.clear();
}
export async function wipe() {
  files.clear(); dirs.clear(); tomb.clear(); dirty.clear();
  if (db) await new Promise((res) => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').clear(); tx.oncomplete = res; tx.onerror = res; });
}
export function usageBytes() { let n = 0; for (const f of files.values()) n += f.data.length; return n; }

// —— fs 接口 ——
export function existsSync(p) { p = norm(p); return files.has(p) || isWDir(p) || isStaticFile(p) || isStaticDir(p); }
export function readFileSync(p, opt) {
  p = norm(p);
  const enc = typeof opt === 'string' ? opt : opt && opt.encoding;
  let data;
  if (files.has(p)) data = files.get(p).data;
  else if (isStaticFile(p)) data = readStatic(p);
  else throw enoent(p, 'open');
  if (enc) return typeof data === 'string' ? data : Buffer.from(data).toString(enc);
  return typeof data === 'string' ? Buffer.from(data) : Buffer.from(data);
}
export function writeFileSync(p, data) {
  p = norm(p);
  const v = typeof data === 'string' ? data : data instanceof Uint8Array ? new TextDecoder().decode(data) : String(data);
  files.set(p, { data: v, mtime: Date.now() });
  tomb.delete(p);
  mark(p, 'put');
}
export function appendFileSync(p, data) {
  p = norm(p);
  const old = existsSync(p) ? readFileSync(p, 'utf8') : '';
  writeFileSync(p, old + (typeof data === 'string' ? data : new TextDecoder().decode(data)));
}
export function mkdirSync(p) { p = norm(p); if (!existsSync(p)) { dirs.add(p); mark(p, 'dir'); } }
export function readdirSync(p, opt) {
  p = norm(p);
  if (!existsSync(p)) throw enoent(p, 'scandir');
  const pre = p === '/' ? '/' : `${p}/`;
  const out = new Map(); // name -> isDir
  const add = (full, isDir) => { if (!full.startsWith(pre)) return; const rest = full.slice(pre.length); if (!rest) return; const i = rest.indexOf('/'); const name = i < 0 ? rest : rest.slice(0, i); if (tomb.has(pre + name)) return; out.set(name, out.get(name) || i >= 0 || isDir); };
  for (const k of files.keys()) add(k, false);
  for (const d of dirs) add(d, true);
  for (const rel of Object.keys(loadManifest())) add(SITE + rel, false);
  const names = [...out.keys()].sort();
  if (opt && opt.withFileTypes) return names.map((name) => ({ name, isDirectory: () => out.get(name), isFile: () => !out.get(name), isSymbolicLink: () => false }));
  return names;
}
export function statSync(p, opt) {
  p = norm(p);
  if (files.has(p)) { const f = files.get(p); return mkStat(false, f.data.length, f.mtime); }
  if (isStaticFile(p)) return mkStat(false, loadManifest()[relOf(p)], 0);
  if (isWDir(p) || isStaticDir(p)) return mkStat(true, 0, 0);
  if (opt && opt.throwIfNoEntry === false) return undefined;
  throw enoent(p, 'stat');
}
function mkStat(dir, size, mtimeMs) { return { isFile: () => !dir, isDirectory: () => dir, size, mtimeMs, mtime: new Date(mtimeMs) }; }
export function unlinkSync(p) {
  p = norm(p);
  if (files.delete(p)) { mark(p, 'del'); if (isStaticFile(p)) { tomb.add(p); mark(p, 'tomb'); } return; }
  if (isStaticFile(p)) { tomb.add(p); mark(p, 'tomb'); return; }
  throw enoent(p, 'unlink');
}
export function rmSync(p, opt = {}) {
  p = norm(p);
  if (files.has(p) || isStaticFile(p)) return unlinkSync(p);
  if (isWDir(p) || isStaticDir(p)) {
    if (!opt.recursive) throw Object.assign(new Error(`EISDIR ${p}`), { code: 'EISDIR' });
    const pre = `${p}/`;
    for (const k of [...files.keys()]) if (k.startsWith(pre)) { files.delete(k); mark(k, 'del'); }
    for (const d of [...dirs]) if (d === p || d.startsWith(pre)) { dirs.delete(d); mark(d, 'del'); }
    for (const rel of Object.keys(loadManifest())) { const full = SITE + rel; if (full.startsWith(pre)) { tomb.add(full); mark(full, 'tomb'); } }
    return;
  }
  if (!opt.force) throw enoent(p, 'rm');
}
export function renameSync(a, b) {
  a = norm(a); b = norm(b);
  const data = readFileSync(a, 'utf8');
  writeFileSync(b, data);
  unlinkSync(a);
}
export function copyFileSync(a, b) { writeFileSync(b, readFileSync(a, 'utf8')); }
// 流：只支持 createReadStream(p).pipe(res)
export function createReadStream(p) {
  return { pipe(res) { try { res.end(readFileSync(p, 'utf8')); } catch (e) { res.writeHead?.(404); res.end(''); } return res; }, on() { return this; } };
}
export function readFile(p, opt, cb) { if (typeof opt === 'function') { cb = opt; opt = null; } queueMicrotask(() => { try { cb(null, readFileSync(p, opt)); } catch (e) { cb(e); } }); }
export function stat(p, cb) { queueMicrotask(() => { try { cb(null, statSync(p)); } catch (e) { cb(e); } }); }
export const promises = {
  readFile: async (p, o) => readFileSync(p, o), writeFile: async (p, d) => writeFileSync(p, d),
  readdir: async (p, o) => readdirSync(p, o), stat: async (p) => statSync(p), unlink: async (p) => unlinkSync(p),
  mkdir: async (p) => mkdirSync(p), rm: async (p, o) => rmSync(p, o), rename: async (a, b) => renameSync(a, b),
};
export default { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync, statSync, unlinkSync, rmSync, renameSync, copyFileSync, createReadStream, readFile, stat, promises };
