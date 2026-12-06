import fs from 'node:fs';
import { ffa, close } from './pool.mjs';
const [file, opp = 'opus', n = 8, base = 3000] = process.argv.slice(2);
const B = { name: opp, code: fs.readFileSync(opp.includes('/') ? opp : process.env.HOME + `/work/ci/bots/brawl/${opp}.js`, 'utf8') };
const A = { name: 'A', code: fs.readFileSync(file, 'utf8') };
const seeds = Array.from({ length: +n }, (_, i) => +base + i * 7919);
const s = await ffa('brawl', A, B, seeds, +(process.env.TMO || 1000));
console.log(file, 'vs 3x', opp, `1st ${s.w}/${s.games} (${(100 * s.w / s.games).toFixed(0)}%) tie1 ${s.d} avgPts ${s.pts.toFixed(2)} slowest ${s.slowestA.toFixed(1)}`);
close();
