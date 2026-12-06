// posix 版 path（浏览器里的路径就是网址路径）
function normalizeArr(parts, abs) {
  const out = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') { if (out.length && out[out.length - 1] !== '..') out.pop(); else if (!abs) out.push('..'); }
    else out.push(p);
  }
  return out;
}
export const sep = '/';
export const delimiter = ':';
export function normalize(p) {
  const abs = p.startsWith('/');
  const r = normalizeArr(p.split('/'), abs).join('/');
  return (abs ? '/' : '') + r || (abs ? '/' : '.');
}
export function join(...a) { return normalize(a.filter((x) => x !== '').join('/')); }
export function resolve(...a) {
  let r = '';
  for (let i = a.length - 1; i >= 0; i--) { const p = String(a[i]); r = r ? `${p}/${r}` : p; if (p.startsWith('/')) break; }
  if (!r.startsWith('/')) r = `/${r}`;
  return normalize(r);
}
export function dirname(p) { const n = normalize(p); const i = n.lastIndexOf('/'); return i <= 0 ? (n.startsWith('/') ? '/' : '.') : n.slice(0, i); }
export function basename(p, ext) { let b = p.replace(/\/+$/, ''); b = b.slice(b.lastIndexOf('/') + 1); if (ext && b.endsWith(ext)) b = b.slice(0, -ext.length); return b; }
export function extname(p) { const b = basename(p); const i = b.lastIndexOf('.'); return i <= 0 ? '' : b.slice(i); }
export function relative(from, to) {
  const f = resolve(from).split('/').filter(Boolean), t = resolve(to).split('/').filter(Boolean);
  let i = 0; while (i < f.length && f[i] === t[i]) i++;
  return [...Array(f.length - i).fill('..'), ...t.slice(i)].join('/');
}
export function isAbsolute(p) { return p.startsWith('/'); }
const path = { sep, delimiter, normalize, join, resolve, dirname, basename, extname, relative, isAbsolute };
path.posix = path;
export default path;
