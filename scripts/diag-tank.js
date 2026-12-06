// 诊断：坦克每局的开火/命中/反弹命中/自伤/补给/死因，正反位各一局
// 用法：node scripts/diag-tank.js <A> <B> [地图数] [限时ms]   A/B 可以是内置 id 或 .js 路径
import fs from 'node:fs';
import { simulate } from '../server/simulate.js';
import { builtinBot } from '../server/roster.js';

const load = (x) => (x.endsWith('.js') ? { name: x, code: fs.readFileSync(x, 'utf8') } : builtinBot('tank', x));
const [na = 'opus', nb = 'veteran', nArg = '12', toArg = '1000'] = process.argv.slice(2);
const A = load(na), B = load(nb);
const tot = { w: 0, d: 0, l: 0, hpA: 0, hpB: 0, shotsA: 0, hitsA: 0, shotsB: 0, hitsB: 0, self: 0 };
for (let i = 0; i < Number(nArg); i++) {
  const seed = 1000 + i * 7919;
  for (const swap of [false, true]) {
    const { result, botReports } = simulate({ fast: true, modeId: 'tank', bots: swap ? [B, A] : [A, B], seed, record: false, timeoutMs: Number(toArg) });
    const ia = swap ? 1 : 0, ib = 1 - ia;
    const sa = result.stats[ia], sb = result.stats[ib];
    const tag = result.winner === ia ? '胜' : result.winner === ib ? '负' : '平';
    tot[{ 胜: 'w', 平: 'd', 负: 'l' }[tag]]++;
    tot.hpA += sa.hp; tot.hpB += sb.hp; tot.shotsA += sa.shots; tot.hitsA += sa.hits; tot.shotsB += sb.shots; tot.hitsB += sb.hits; tot.self += sa.selfHits;
    const line = (s) => `射${s.shots} 中${s.hits}(弹${s.bounceHits}) 自伤${s.selfHits} 补${s.pickups} 冲${s.boosts} 血${s.hp}`;
    console.log(`${tag} 种子${seed}${swap ? '(反)' : '    '} t${result.ticks}  A ${line(sa)}${sa.deathCause ? ' †' + sa.deathCause : ''} | B ${line(sb)}${sb.deathCause ? ' †' + sb.deathCause : ''}  慢${botReports[ia].slowestMs}ms`);
  }
}
const g = tot.w + tot.d + tot.l;
console.log(`\n合计 ${tot.w} 胜 ${tot.d} 平 ${tot.l} 负；平均剩血 ${(tot.hpA / g).toFixed(1)} : ${(tot.hpB / g).toFixed(1)}；命中率 A ${(tot.hitsA / tot.shotsA * 100).toFixed(1)}% B ${(tot.hitsB / tot.shotsB * 100).toFixed(1)}%；A 自伤 ${tot.self}`);
