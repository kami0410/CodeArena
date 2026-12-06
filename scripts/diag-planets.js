// 星域争霸诊断：逐局打印双方兵力/星球数曲线
import fs from 'node:fs';
import { simulate } from '../server/simulate.js';
const load = (x) => ({ name: x, code: fs.readFileSync(x.endsWith('.js') ? x : `bots/planets/${x}.js`, 'utf8') });
const [a = 'opus', b = 'veteran', nArg = '6'] = process.argv.slice(2);
for (let i = 0; i < Number(nArg); i++) {
  const seed = 1000 + i * 7919;
  for (const swap of [false, true]) {
    const bots = swap ? [load(b), load(a)] : [load(a), load(b)];
    const { replay: r } = simulate({ fast: true, modeId: 'planets', bots, seed, record: true, timeoutMs: 1000 });
    const ia = swap ? 1 : 0;
    const line = [];
    for (let k = 0; k < r.frames.length; k += 40) {
      const f = r.frames[k];
      const t = [0, 0], pl = [0, 0];
      for (const [o, s] of f.p) if (o >= 0) { t[o] += s; pl[o]++; }
      for (const fl of f.f) t[fl[1]] += fl[2];
      line.push(`${f.t}:${t[ia]}/${t[1 - ia]}(${pl[ia]}/${pl[1 - ia]})`);
    }
    const w = r.result.winner === ia ? 'WIN ' : r.result.winner === 1 - ia ? 'LOSS' : 'DRAW';
    console.log(seed, swap ? 'B' : 'A', w, r.result.reason, line.join(' '));
  }
}
