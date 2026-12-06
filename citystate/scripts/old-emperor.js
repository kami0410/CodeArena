// 旧版皇上（emperor1…emperor7）：只给测试脚本当对比对手，游戏本身不用。
// 代码不再整份留在仓库里（7 份快照约 7900 行），用到哪版就从 git 历史里把那版取出来，
// 放进 citystate/.snapshots/（已加入 .gitignore），以后直接用缓存。旧版照样 import 现行的 engine/*.js，和原来一模一样。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 删除快照之前的最后一个提交：快照文件在这里都还在 citystate/scripts/ 下
export const SNAPSHOT_COMMIT = '6efb91751b7a813398ce24223f579dc612e8eef7';
export const OLD_VERSIONS = [1, 2, 3, 4, 5, 6, 7];
const EXTRA = { 7: ['emperor-value-v7.js', 'emperor-weights-v7.js'] }; // v7 自带一份旧的价值网络

const CITY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(CITY, '.snapshots');

function extract(name) {
  const out = path.join(DIR, name);
  if (fs.existsSync(out)) return out;
  let src;
  try {
    src = execFileSync('git', ['show', `${SNAPSHOT_COMMIT}:citystate/scripts/${name}`], { cwd: CITY, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    throw new Error(`取不出旧版皇上 ${name}：需要在带 git 历史的仓库里运行（git show ${SNAPSHOT_COMMIT.slice(0, 7)}:citystate/scripts/${name}）。${String(e.stderr || e.message).trim()}`);
  }
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${out}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, src);
  fs.renameSync(tmp, out); // 多个进程同时取也不会读到半个文件
  return out;
}

const cache = new Map();
// 返回第 n 版皇上（和原来 import { emperor } from './emperor-vN.js' 拿到的一样）
export async function oldEmperor(n) {
  n = Number(n);
  if (!OLD_VERSIONS.includes(n)) throw new Error(`没有第 ${n} 版皇上快照（有 ${OLD_VERSIONS.join('/')}）`);
  if (!cache.has(n)) {
    for (const f of EXTRA[n] || []) extract(f);
    cache.set(n, import(pathToFileURL(extract(`emperor-v${n}.js`)).href).then((m) => m.emperor));
  }
  return cache.get(n);
}

// 一次取齐，返回 { 1: emperor, 2: …, 7: … }
export async function oldEmperors(list = OLD_VERSIONS) {
  return Object.fromEntries(await Promise.all(list.map(async (n) => [n, await oldEmperor(n)])));
}
