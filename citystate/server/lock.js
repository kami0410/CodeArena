// 进程锁：citystate/data/.server.lock 记下正在管存档的进程。
// 角斗场服务（挂载 /city/）和单独的城邦争霸服务都会续跑被打断的对局，同时开会把同一局跑两遍、互相覆盖存档。
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './store.js';

const FILE = path.join(DATA, '.server.lock');

function alive(pid) {
  if (!pid || pid === process.pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// 拿到锁返回 null；被别的活着的进程占着时返回它的记录
export function acquireLock(by = 'citystate') {
  try {
    const cur = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (alive(cur.pid)) return cur;
  } catch { /* 没有锁或坏锁 */ }
  fs.writeFileSync(FILE, JSON.stringify({ pid: process.pid, by, at: new Date().toISOString() }));
  const release = () => { try { const cur = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (cur.pid === process.pid) fs.rmSync(FILE, { force: true }); } catch {} };
  process.once('exit', release);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.once(sig, () => { release(); process.exit(0); });
  return null;
}
