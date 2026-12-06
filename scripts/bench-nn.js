// 神经网络档位出厂测试：nn 对 Opus 打若干局（双方轮换先后手），限时和正式比赛一样（30ms，硬上限 60ms）。
// 用法：node scripts/bench-nn.js [种子数，默认 6] [只测某个模式]
import fs from 'node:fs';
import path from 'node:path';
import { MODES } from '../modes/index.js';
import { simulate } from '../server/simulate.js';
import { builtinBot } from '../server/roster.js';

const n = Number(process.argv[2] || 6);
const only = process.argv[3] || null;
for (const id of Object.keys(MODES)) {
  if (only && id !== only) continue;
  if (!fs.existsSync(path.join(import.meta.dirname, '..', 'bots', id, 'nn.js'))) continue;
  if (id === 'brawl') continue; // 四人模式另测
  const nn = builtinBot(id, 'nn'), opus = builtinBot(id, 'opus');
  let w = 0, d = 0, l = 0, slow = 0, slowest = 0, bad = 0;
  const t0 = Date.now();
  for (let i = 0; i < n; i++) for (const swap of [false, true]) {
    const { result, botReports } = simulate({ fast: true, modeId: id, bots: swap ? [opus, nn] : [nn, opus], seed: 70000 + i * 7919, record: false, timeoutMs: 30 });
    const me = swap ? 1 : 0, r = botReports[me];
    if (result.winner === me) w++; else if (result.winner === -1) d++; else l++;
    slow += r.slow; slowest = Math.max(slowest, r.slowestMs); bad += r.errors + r.timeouts + (r.compileError ? 1 : 0);
  }
  console.log(`${MODES[id].name}  神经网络 vs Opus: ${w}胜 ${d}平 ${l}负  超30ms ${slow} 次  最慢 ${slowest}ms  出错/超时 ${bad}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
