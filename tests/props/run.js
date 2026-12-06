// 属性测试入口：把修过的漏洞写成"对任意随机输入都该成立"的性质，随机生成几十上百组数据去撞，撞到就自动缩小成最小反例。
// 用法：
//   node tests/props/run.js                 跑全部（约半分钟）
//   node tests/props/run.js --quick         跳过慢的（角斗场机器人计时）
//   node tests/props/run.js --only=cs-endless-stalemate,emp-betray-has-reason
//   node tests/props/run.js --runs=5        每条的次数乘 5（深度撞一撞）
//   node tests/props/run.js --seed=123      固定种子复现；失败时会打印复现命令
//   node tests/props/run.js --root=/path    拿另一份代码树（比如修复前的旧版本）来跑，regress.js 用
//   node tests/props/run.js --list          列出全部性质
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { check, brief, hashStr } from './lib.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const flag = (k) => process.argv.includes(`--${k}`);
const ROOT = path.resolve(arg('root', path.join(HERE, '..', '..')));
const only = arg('only', '') ? arg('only', '').split(',') : null;
const mult = Number(arg('runs', '1'));
const seed0 = arg('seed', null);

// 测试只碰临时数据目录
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'props-'));
process.env.CITYSTATE_DATA ||= path.join(tmp, 'citystate');
process.env.ARENA_DATA ||= path.join(tmp, 'arena');
process.env.CITYSTATE_NO_RESUME = '1';
fs.mkdirSync(path.join(process.env.CITYSTATE_DATA, 'games'), { recursive: true });

const files = ['p-citystate.js', 'p-emperor.js', 'p-store.js', 'p-arena.js'];
const props = [];
for (const f of files) for (const p of (await import(pathToFileURL(path.join(HERE, f)))).default) props.push(p);

if (flag('list')) {
  for (const p of props) console.log(`${p.id.padEnd(30)} ${p.fixedIn ? `修于 ${p.fixedIn}` : '新发现/防回归'}${p.slow ? '（慢）' : ''}  ${p.title}`);
  process.exit(0);
}

const loadMods = async (mods) => {
  const M = {};
  for (const [k, rel] of Object.entries(mods)) M[k] = await import(pathToFileURL(path.join(ROOT, rel)));
  return M;
};

let failed = 0, ran = 0;
const t00 = Date.now();
for (const p of props) {
  if (only && !only.includes(p.id)) continue;
  if (!only && flag('quick') && p.slow) continue;
  ran++;
  const seed = seed0 != null ? Number(seed0) || hashStr(seed0) : (Date.now() ^ hashStr(p.id)) >>> 0;
  const t0 = Date.now();
  let r, show = (x) => x;
  try {
    const M = await loadMods(p.mods);
    const { gen, prop, show: sh } = p.make(M);
    if (sh) show = sh;
    r = check({ f: gen }, prop, { runs: Math.max(1, Math.round(p.runs * mult)), seed, shrinkBudget: p.slow ? 20 : 200 });
  } catch (e) {
    r = { ok: false, runs: 0, seed, reason: `加载失败：${e.message}` };
  }
  const ms = Date.now() - t0;
  if (r.ok) console.log(`✓ ${p.id}  ${r.runs} 组  ${ms}ms  ${p.title}`);
  else {
    failed++;
    console.log(`✗ ${p.id}  ${p.title}`);
    console.log(`    原因：${r.reason}`);
    if (r.counterexample !== undefined) console.log(`    最小反例（缩小 ${r.shrinks} 步）：${brief(show(r.counterexample), 1500)}`);
    console.log(`    复现：node tests/props/run.js --only=${p.id} --seed=${r.seed}${ROOT !== path.resolve(HERE, '..', '..') ? ` --root=${ROOT}` : ''}`);
  }
}
console.log(`\n属性测试：${ran - failed}/${ran} 通过，用时 ${((Date.now() - t00) / 1000).toFixed(1)}s`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
