// 生成 GitHub Pages 用的纯静态网页版：node pages/build.js [输出目录，默认 dist-pages]
// 思路：游戏代码一行不改，整个 Node 服务原样搬进浏览器 Worker 里跑。
//  - 服务端代码（server/、modes/、shared/、bots/、citystate/engine|server）按原目录结构复制，
//    其中 node:fs 等内置模块的 import 换成 pages/rt/node/ 下的浏览器垫片；pages/overrides/ 里的同名文件覆盖原文件（沙盒、比赛线程）。
//  - 页面（web/ → 根目录，citystate/web/ → city/）把以 / 开头的站内地址改成相对网站根，并先加载 _rt/client.js。
//  - data/ 里只带内置演示回放（demo-*.json）。玩家自己的存档都在浏览器 IndexedDB 里。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.argv[2] || 'dist-pages');
const NODE_MODS = ['fs', 'path', 'url', 'crypto', 'events', 'http', 'os', 'vm', 'worker_threads'];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const walk = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]) : [];
const write = (rel, data) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
const toPosix = (p) => p.split(path.sep).join('/');

// —— 服务端代码 ——
function rewriteNode(code, rel) {
  const depth = rel.split('/').length - 1;
  const up = depth ? '../'.repeat(depth) : './';
  return code.replace(/(from\s+|import\(\s*)(['"])(?:node:)?([a-z_]+)\2/g, (m, pre, q, mod) => NODE_MODS.includes(mod) ? `${pre}${q}${up}_rt/node/${mod}.js${q}` : m);
}
const SERVER_DIRS = ['server', 'modes', 'shared', 'bots', 'citystate/engine', 'citystate/server'];
for (const d of SERVER_DIRS) {
  for (const f of walk(path.join(ROOT, d))) {
    const rel = toPosix(path.relative(ROOT, f));
    if (/\.(js|mjs)$/.test(f)) write(rel, rewriteNode(fs.readFileSync(f, 'utf8'), rel));
    else if (/\.json$/.test(f)) write(rel, fs.readFileSync(f));
  }
}
for (const f of walk(path.join(ROOT, 'pages', 'overrides'))) {
  const rel = toPosix(path.relative(path.join(ROOT, 'pages', 'overrides'), f));
  write(rel, rewriteNode(fs.readFileSync(f, 'utf8'), rel));
}
for (const f of walk(path.join(ROOT, 'pages', 'rt'))) write(`_rt/${toPosix(path.relative(path.join(ROOT, 'pages', 'rt'), f))}`, fs.readFileSync(f));
write('package.json', JSON.stringify({ type: 'module' }));
// 内置演示回放（大厅卡片动画）：有现成的 data/demo-*.json 就带上，没有就在这里按服务器同样的配置（老兵内战、种子 7）现跑
{
  process.env.ARENA_DATA ||= fs.mkdtempSync(path.join(os.tmpdir(), 'arena-pages-')); // 别碰真实存档
  const { MODES } = await import('../modes/index.js');
  const { simulate } = await import('../server/simulate.js');
  const { builtinBot, hasBuiltin } = await import('../server/roster.js');
  for (const id of Object.keys(MODES)) {
    if (MODES[id].players && MODES[id].players !== 2) continue;
    const apex = hasBuiltin(id, 'nn') && hasBuiltin(id, 'opus');
    const name = `demo-${apex ? 'apex-' : ''}${id}.json`;
    const have = path.join(ROOT, 'data', name);
    if (fs.existsSync(have)) { write(`data/${name}`, fs.readFileSync(have)); continue; }
    const bots = apex
      ? [{ ...builtinBot(id, 'nn'), color: '#00e5c7', name: '神经网络' }, { ...builtinBot(id, 'opus'), color: '#ff8a3d', name: 'Opus 5.5' }]
      : [{ ...builtinBot(id, 'veteran'), color: '#ff4d6d', name: '老兵一号' }, { ...builtinBot(id, 'veteran'), name: '老兵二号', color: '#7fe3ff' }];
    const r = simulate({ modeId: id, bots, seed: 7, record: true, fast: true });
    write(`data/${name}`, JSON.stringify(r.replay));
  }
}

// —— 页面 ——
// 前端 JS 里以 / 开头的站内地址（/city/…、/engine/…、/#…）前面补上网站根；/api/… 不动，由 client.js 拦截
function rewriteFront(code) {
  code = code.replace(/export const BASE = location\.pathname\.startsWith\('\/city'\) \? '\/city' : '';/, "export const BASE = (self.__BASE || '') + '/city';");
  // 单引号字符串里的 HTML 片段：src="/img/…"
  code = code.replace(/'([^'\n]*?)src="\/img\//g, (m, pre) => `'${pre}src="' + (self.__BASE || '') + '/img/`);
  // 普通字符串开头的站内地址；BASE + '/…'（城邦页面，BASE 已含网站根）和 HTML 属性里的不动
  return code.replace(/(BASE \+ |\) \+ |=)?(['"`])\/(?=city\/(?!api)|engine\/|#|img\/|css\/|js\/)/g, (m, skip, q) => skip ? m : q === '`' ? '`${self.__BASE || \'\'}/' : `(self.__BASE || '') + ${q}/`);
}
function rewriteHtml(html, pageDir) {
  const up = pageDir ? '../'.repeat(pageDir.split('/').length) : '';
  html = html.replace(/(href|src)="\/(?!\/)/g, (m, a) => `${a}="${up}`);
  // 城邦页面里指向 /city/ 的链接：去掉多余的一层
  if (pageDir === 'city') html = html.replace(/"\.\.\/city\//g, '"./');
  const client = `<script type="module" src="${up}_rt/client.js"></script>\n`;
  return html.replace(/(\s*)<script type="module"/, `$1${client}$1<script type="module"`);
}
function copyWeb(srcDir, destDir) {
  for (const f of walk(srcDir)) {
    const rel = toPosix(path.relative(srcDir, f));
    const dest = destDir ? `${destDir}/${rel}` : rel;
    if (f.endsWith('.js')) write(dest, rewriteFront(fs.readFileSync(f, 'utf8')));
    else if (f.endsWith('.html')) write(dest, rewriteHtml(fs.readFileSync(f, 'utf8'), destDir));
    else write(dest, fs.readFileSync(f));
  }
}
copyWeb(path.join(ROOT, 'web'), '');
copyWeb(path.join(ROOT, 'citystate', 'web'), 'city');
// 页面直接 import 的引擎源码：/engine/<模式>.js（角斗场）、/city/engine/*.js（城邦）
for (const f of walk(path.join(ROOT, 'modes'))) write(`engine/${path.basename(f)}`, fs.readFileSync(f));
for (const f of walk(path.join(ROOT, 'citystate', 'engine'))) write(`city/engine/${toPosix(path.relative(path.join(ROOT, 'citystate', 'engine'), f))}`, fs.readFileSync(f));
write('.nojekyll', '');

// —— 清单：浏览器里的 fs 垫片据此知道有哪些静态文件 ——
const manifest = {};
for (const f of walk(OUT)) { const rel = toPosix(path.relative(OUT, f)); if (rel !== '_rt/manifest.json') manifest[rel] = fs.statSync(f).size; }
write('_rt/manifest.json', JSON.stringify(manifest));
const total = Object.values(manifest).reduce((a, b) => a + b, 0);
console.log(`网页版已生成：${path.relative(process.cwd(), OUT) || '.'}（${Object.keys(manifest).length} 个文件，${(total / 1048576).toFixed(1)} MB）`);
