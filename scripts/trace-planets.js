// 星域争霸：打印前 N 回合双方派出的舰队
import fs from 'node:fs';
import { simulate } from '../server/simulate.js';
const load = (x) => ({ name: x, code: fs.readFileSync(x.endsWith('.js') ? x : `bots/planets/${x}.js`, 'utf8') });
const [a = 'opus', b = 'veteran', seedArg = '1000', upto = '40'] = process.argv.slice(2);
const { replay: r } = simulate({ fast: true, modeId: 'planets', bots: [load(a), load(b)], seed: Number(seedArg), record: true, timeoutMs: 1000 });
const H = r.header.planets;
console.log('planets', H.map((p, i) => `${i}:g${p[2]}@${p[0]},${p[1]}`).join(' '));
console.log('init', r.frames[0].p.map((p, i) => `${i}:${p[0]}/${p[1]}`).join(' '));
const seen = new Set();
for (let k = 1; k <= Number(upto) && k < r.frames.length; k++) {
  const f = r.frames[k];
  const out = [];
  for (const fl of f.f) if (!seen.has(fl[0])) { seen.add(fl[0]); out.push(`${fl[1] ? 'B' : 'A'}:${fl[3]}->${fl[4]}x${fl[2]}(${fl[5]})`); }
  if (out.length) console.log(f.t, out.join(' '), '| own', f.p.map((p) => (p[0] < 0 ? '.' : p[0])).join(''));
}
