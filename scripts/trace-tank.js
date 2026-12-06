// 追踪坦克单局：每次开火时双方距离、视线、子弹飞行结果，用来查命中率问题
// 用法：node scripts/trace-tank.js <A> <B> <种子> [swap=0|1] [限时ms]
import fs from 'node:fs';
import { simulate } from '../server/simulate.js';
import { builtinBot } from '../server/roster.js';

const load = (x) => (x.endsWith('.js') ? { name: x, code: fs.readFileSync(x, 'utf8') } : builtinBot('tank', x));
const [na = 'opus', nb = 'veteran', seedArg = '1000', swapArg = '0', toArg = '1000'] = process.argv.slice(2);
const swap = swapArg === '1';
const A = load(na), B = load(nb);
const { result, replay } = simulate({ fast: true, modeId: 'tank', bots: swap ? [B, A] : [A, B], seed: Number(seedArg), record: true, timeoutMs: Number(toArg) });
const ia = swap ? 1 : 0;
const fr = new Map(replay.frames.map((f) => [f.t, f]));
const dist = (f) => Math.round(Math.hypot(f.k[0][0] - f.k[1][0], f.k[0][1] - f.k[1][1]));
const buckets = {};
let lastHits = new Map();
for (const e of replay.events) {
  if (e.type === 'hit' && e.owner === ia && !e.self) lastHits.set(e.t, true);
}
const fires = replay.events.filter((e) => e.type === 'fire' && e.who === ia);
for (const e of fires) {
  const f = fr.get(e.t) || fr.get(e.t - 1);
  if (!f) continue;
  const d = dist(f);
  const hit = replay.events.some((h) => h.type === 'hit' && h.owner === ia && !h.self && h.t > e.t && h.t <= e.t + 40);
  const b = d < 150 ? '<150' : d < 250 ? '150-250' : d < 350 ? '250-350' : d < 500 ? '350-500' : '500+';
  (buckets[b] ||= { n: 0, hit: 0 }).n++;
  if (hit) buckets[b].hit++;
}
console.log(`结果 ${result.scores.join(':')}  winner=${result.winner}  A 是 ${ia} 号位`);
console.log('开火时距离分布（命中=40 tick 内有命中，粗略）：');
for (const [k, v] of Object.entries(buckets)) console.log(`  ${k.padEnd(8)} 开火 ${v.n}  命中 ${v.hit}`);
// 每 100 tick 的距离和血量
const rows = [];
for (const f of replay.frames) if (f.t % 100 === 0) rows.push(`t${f.t} 距${dist(f)} 血${f.k[ia][4]}/${f.k[1 - ia][4]} 我(${f.k[ia][0]},${f.k[ia][1]}) 敌(${f.k[1 - ia][0]},${f.k[1 - ia][1]})`);
console.log(rows.join('\n'));
