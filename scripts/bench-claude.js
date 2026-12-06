// Claude 同门出厂测试：Opus / Sonnet / Haiku 各自打老兵、新兵，再两两对打（每个种子正反位各一局）。
// 结果写进 bots/claude-bench.json，擂台页「Claude 同门」一节展示。
// 用法：node scripts/bench-claude.js [种子数，默认 8] [只测某个模式，默认全部]
import fs from 'node:fs';
import path from 'node:path';
import { MODE_LIST } from '../modes/index.js';
import { simulate } from '../server/simulate.js';
import { builtinBot, hasBuiltin } from '../server/roster.js';

const n = Number(process.argv[2] || 8);
const only = process.argv[3] || null;
const FAMILY = ['opus', 'sonnet', 'haiku'];
const file = path.join(import.meta.dirname, '..', 'bots', 'claude-bench.json');
let out;
try { out = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { out = { modes: {} }; }
out.updatedAt = Date.now();
out.seeds = n;

// A 对 B 打 seeds 个种子，每个种子正反位各一局；结果按 A 的视角
function duel(modeId, A, B, seeds, base) {
  const r = { w: 0, d: 0, l: 0, slowA: 0, slowB: 0, errA: 0, errB: 0 };
  for (let i = 0; i < seeds; i++) {
    const seed = base + i * 104729;
    for (const swap of [false, true]) {
      const { result, botReports } = simulate({ fast: true, modeId, bots: swap ? [B, A] : [A, B], seed, record: false, timeoutMs: 30 }); // 和正式比赛同一个限时
      const a = swap ? 1 : 0, b = 1 - a;
      if (result.winner === a) r.w++; else if (result.winner === b) r.l++; else r.d++;
      r.slowA = Math.max(r.slowA, botReports[a].slowestMs); r.slowB = Math.max(r.slowB, botReports[b].slowestMs);
      r.errA += botReports[a].errors + botReports[a].timeouts; r.errB += botReports[b].errors + botReports[b].timeouts;
    }
  }
  return r;
}

for (const mode of MODE_LIST) {
  if (only && mode.id !== only) continue;
  const have = FAMILY.filter((id) => hasBuiltin(mode.id, id));
  const row = { solo: {}, pairs: {} };
  for (const id of have) {
    const me = builtinBot(mode.id, id);
    row.solo[id] = {};
    for (const opp of ['veteran', 'rookie']) {
      const t0 = Date.now();
      const r = duel(mode.id, me, builtinBot(mode.id, opp), opp === 'rookie' ? Math.ceil(n / 2) : n, 50000);
      row.solo[id][opp] = { w: r.w, d: r.d, l: r.l, slowestMs: r.slowA, errors: r.errA };
      console.log(`${mode.name} ${id} vs ${opp}: ${r.w}-${r.d}-${r.l}  最慢 ${r.slowA}ms  报错 ${r.errA}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }
  }
  for (let i = 0; i < have.length; i++) for (let j = i + 1; j < have.length; j++) {
    const a = have[i], b = have[j];
    const t0 = Date.now();
    const r = duel(mode.id, builtinBot(mode.id, a), builtinBot(mode.id, b), n, 70000);
    row.pairs[`${a}-${b}`] = { w: r.w, d: r.d, l: r.l, slowA: r.slowA, slowB: r.slowB };
    console.log(`${mode.name} ${a} vs ${b}: ${r.w}-${r.d}-${r.l}  最慢 ${r.slowA}/${r.slowB}ms  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  out.modes[mode.id] = row;
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n'); // 每测完一个模式就落盘，中途停掉也不白跑
}
console.log('已写入 bots/claude-bench.json');
