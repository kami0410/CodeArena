// node vs.mjs mode fileA [opp ids comma] [nSeeds] [base]  → 每个对手的胜平负与平均分差
import fs from 'node:fs';
import { duel, close } from './pool.mjs';
const [mode, fa, opps = 'opus', n = 10, base = 900000] = process.argv.slice(2);
const H = process.env.HOME;
const ld = (id) => fs.readFileSync(id.includes('/') ? id : fs.existsSync(`${H}/work/ci/bots/${mode}/${id}.js`) ? `${H}/work/ci/bots/${mode}/${id}.js` : `${H}/work/pool/${mode}/${id}.js`, 'utf8');
const seeds = Array.from({ length: +n }, (_, i) => +base + i * 7919);
const A = { name: 'A', code: ld(fa) };
let tot = [0, 0, 0];
const res = await Promise.all(opps.split(',').map(async (o) => [o, await duel(mode, A, { name: o, code: ld(o) }, seeds, +(process.env.TMO || 1000))]));
for (const [o, s] of res) { console.log(`${fa} vs ${o}: ${s.w}-${s.d}-${s.l} margin ${s.margin.toFixed(1)} slowest ${s.slowestA.toFixed(1)}${s.errSample ? ' ERR ' + s.errSample : ''}`); tot[0] += s.w; tot[1] += s.d; tot[2] += s.l; }
console.log('TOTAL', tot.join('-'));
close();
