// 诊断：足球每场的进球（谁踢的、从哪踢的）、乌龙、射正和控球
// 用法：node scripts/diag-soccer.js <A> <B> [局数]   A/B 可以是内置 id 或 .js 路径
import fs from 'node:fs';
import { simulate } from '../server/simulate.js';
import { builtinBot } from '../server/roster.js';

const load = (x) => (x.endsWith('.js') ? { name: x, code: fs.readFileSync(x, 'utf8') } : builtinBot('soccer', x));
const [na = 'opus', nb = 'veteran', nArg = '3'] = process.argv.slice(2);
for (let seed = 1; seed <= Number(nArg); seed++) {
  const { result, replay, botReports } = simulate({ fast: true, modeId: 'soccer', bots: [load(na), load(nb)], seed, record: true, timeoutMs: 30 });
  let lastKick = null;
  const goals = [];
  for (const e of replay.events) {
    if (e.type === 'kick') lastKick = e;
    if (e.type === 'goal') {
      const k = lastKick ? `${lastKick.who < 2 ? 'A' : 'B'}${lastKick.who % 2}@(${Math.round(lastKick.x)},${Math.round(lastKick.y)}) t${lastKick.t}` : '?';
      goals.push(`${e.t}:${e.team === 0 ? 'A' : 'B'}${e.own ? '乌龙' : ''}[${k}]`);
      lastKick = null;
    }
  }
  const st = result.stats.map((s) => `踢${s.kicks} 射正${s.shotsOnTarget} 控${s.possession} 冲${s.dashes}`);
  console.log(`#${seed} ${result.scores.join(':')}  A ${st[0]} | B ${st[1]}  慢 ${botReports[0].slowestMs}/${botReports[1].slowestMs}ms`);
  console.log('   ', goals.join('  '));
}
