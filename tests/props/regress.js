// 验证每条属性测试真的能抓到它对应的旧漏洞：把修复前的代码检出到临时 worktree，用新测试去跑，应当失败；
// 再在当前代码上跑，应当通过。
// 用法：node tests/props/regress.js [--only=id,id] [--runs=3]
// fixedIn 是修复的提交，就拿它的父提交当"修复前"；本次新发现的漏洞写 brokenAt（修复前所在的提交）。
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const only = arg('only', '') ? arg('only', '').split(',') : null;
const runs = arg('runs', '3');
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8' }).trim();

const props = [];
for (const f of ['p-citystate.js', 'p-emperor.js', 'p-store.js', 'p-arena.js']) for (const p of (await import(pathToFileURL(path.join(HERE, f)))).default) props.push(p);

const trees = new Map();
const treeFor = (rev) => {
  if (!trees.has(rev)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'props-old-'));
    git('worktree', 'add', '--detach', '-f', dir, rev);
    trees.set(rev, dir);
  }
  return trees.get(rev);
};
const run = (root, id) => spawnSync(process.execPath, [path.join(HERE, 'run.js'), `--only=${id}`, `--runs=${runs}`, `--root=${root}`], { encoding: 'utf8' });

const rows = [];
try {
  for (const p of props) {
    if (only && !only.includes(p.id)) continue;
    const before = p.brokenAt || (p.fixedIn && p.fixedIn !== 'props' ? `${p.fixedIn}^1` : null);
    if (!before) { rows.push([p.id, '—', '没有修复前版本（防回归）']); continue; }
    const r = run(treeFor(before), p.id);
    const why = (r.stdout.match(/原因：(.*)/) || [])[1] || '';
    rows.push([p.id, r.status ? '✓ 旧代码失败' : '✗ 旧代码也通过', `${before}  ${why.slice(0, 90)}`]);
  }
} finally {
  for (const dir of trees.values()) { try { git('worktree', 'remove', '--force', dir); } catch { fs.rmSync(dir, { recursive: true, force: true }); } }
  try { git('worktree', 'prune'); } catch {}
}
for (const [id, ok, note] of rows) console.log(`${ok.padEnd(10)} ${id.padEnd(30)} ${note}`);
const bad = rows.filter((r) => r[1].startsWith('✗'));
console.log(bad.length ? `\n${bad.length} 条测试抓不到旧漏洞` : '\n每条有修复前版本的测试都能抓到旧漏洞');
process.exit(bad.length ? 1 : 0);
