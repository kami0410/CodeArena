// 擂主出厂测试：Opus 对老兵、新兵各打若干局（双方轮换先后手），结果写进 bots/opus-bench.json，擂台页会展示。
// 用法：node scripts/bench-opus.js [每个对手的种子数，默认 10] [只测某个模式，默认全部]
// 只测一个模式时，其他模式沿用文件里已有的结果。
import fs from 'node:fs';
import path from 'node:path';
import { MODE_LIST } from '../modes/index.js';
import { simulate } from '../server/simulate.js';
import { builtinBot } from '../server/roster.js';

const n = Number(process.argv[2] || 10);
const only = process.argv[3] || null;
const file = path.join(import.meta.dirname, '..', 'bots', 'opus-bench.json');
let out = { modes: {} };
if (only) try { out = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* 没有旧结果就从头写 */ }
out.updatedAt = Date.now();
out.seedsPerOpponent = n;
for (const mode of MODE_LIST) {
  if (only && mode.id !== only) continue;
  const opus = builtinBot(mode.id, 'opus');
  const row = {};
  for (const oppId of ['veteran', 'rookie']) {
    const opp = builtinBot(mode.id, oppId);
    let w = 0, d = 0, l = 0, slowest = 0;
    const t0 = Date.now();
    for (let i = 0; i < (oppId === 'rookie' ? Math.ceil(n / 2) : n); i++) {
      const seed = 50000 + i * 104729;
      for (const swap of [false, true]) {
        const { result, botReports } = simulate({ fast: true, modeId: mode.id, bots: swap ? [opp, opus] : [opus, opp], seed, record: false, timeoutMs: 30 }); // 和正式比赛同一个限时
        const me = swap ? 1 : 0;
        if (result.winner === me) w++; else if (result.winner === -1) d++; else l++;
        slowest = Math.max(slowest, botReports[me].slowestMs);
      }
    }
    row[oppId] = { w, d, l, slowestMs: slowest };
    console.log(`${mode.name} opus vs ${oppId}: ${w}-${d}-${l}  最慢 ${slowest}ms  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  out.modes[mode.id] = row;
}
fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
console.log('已写入 bots/opus-bench.json');
