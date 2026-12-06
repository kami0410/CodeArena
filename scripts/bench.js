// 用法：node scripts/bench.js [模式|all] [选手A] [选手B] [局数]
// 例如：node scripts/bench.js all opus veteran 10
import { MODE_LIST } from '../modes/index.js';
import { simulate } from '../server/simulate.js';
import fs from 'node:fs';
import { builtinBot } from '../server/roster.js';

// 选手可以是内置 id，也可以是 .js 文件路径（陪练用，例如 bots/spar/soccer-opus2.js）
const load = (modeId, x) => (x.endsWith('.js') ? { name: x, code: fs.readFileSync(x, 'utf8') } : builtinBot(modeId, x));
const [modeArg = 'all', a = 'opus', b = 'veteran', nArg = '8', toArg = '200'] = process.argv.slice(2);
const n = Number(nArg);
const timeoutMs = Number(toArg);
const modes = modeArg === 'all' ? MODE_LIST : MODE_LIST.filter((m) => m.id === modeArg);

for (const mode of modes) {
  const A = load(mode.id, a), B = load(mode.id, b);
  let slowCA = 0, slowCB = 0, wa = 0, wb = 0, dr = 0, slowA = 0, slowB = 0, errA = 0, errB = 0, scoreA = 0, scoreB = 0;
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const seed = 1000 + i * 7919;
    for (const swap of [false, true]) {
      const bots = swap ? [B, A] : [A, B];
      const { result, botReports } = simulate({ fast: true, modeId: mode.id, bots, seed, record: false, timeoutMs });
      const ia = swap ? 1 : 0, ib = 1 - ia;
      if (result.winner === ia) wa++; else if (result.winner === ib) wb++; else dr++;
      scoreA += result.scores[ia]; scoreB += result.scores[ib];
      slowA = Math.max(slowA, botReports[ia].slowestMs); slowB = Math.max(slowB, botReports[ib].slowestMs);
      errA += botReports[ia].errors + botReports[ia].timeouts; errB += botReports[ib].errors + botReports[ib].timeouts;
      slowCA += botReports[ia].slow; slowCB += botReports[ib].slow;
      if (botReports[ia].errorSamples.length) console.log('  ', a, '报错', botReports[ia].errorSamples[0]);
    }
  }
  const g = n * 2;
  console.log(`${mode.name.padEnd(6)} ${a} vs ${b}：${wa} 胜 ${dr} 平 ${wb} 负（共 ${g} 局）  平均成绩 ${(scoreA / g).toFixed(1)} : ${(scoreB / g).toFixed(1)}  最慢 ${slowA}ms / ${slowB}ms（>限时 ${slowCA}/${slowCB} 次）  报错 ${errA}/${errB}  用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
