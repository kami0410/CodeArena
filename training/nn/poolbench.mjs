// 对整个对手池复测：每个对手若干种子 × 先后手，分列胜率；同时给出 Opus 对同一池子的成绩做参照
import fs from 'node:fs';
import { duel, close } from './pool.mjs';
const [mode, botFile, n = 4, base = 50000] = process.argv.slice(2);
const H = process.env.HOME;
const opps = [];
for (const id of ['opus', 'sonnet', 'haiku', 'veteran', 'rookie']) { const f = `${H}/work/ci/bots/${mode}/${id}.js`; if (fs.existsSync(f)) opps.push([id, fs.readFileSync(f, 'utf8')]); }
const pd = `${H}/work/pool/${mode}`;
if (fs.existsSync(pd)) for (const f of fs.readdirSync(pd)) opps.push([f.replace(/\.js$/, ''), fs.readFileSync(`${pd}/${f}`, 'utf8')]);
const seeds = Array.from({ length: +n }, (_, i) => +base + i * 7919);
const subjects = [['nn', fs.readFileSync(botFile, 'utf8')], ...(process.env.NOREF ? [] : [['opus', fs.readFileSync(`${H}/work/ci/bots/${mode}/opus.js`, 'utf8')]])];
const rows = await Promise.all(opps.map(async ([oid, code]) => {
  const r = {};
  for (const [sid, scode] of subjects) r[sid] = sid === oid ? null : await duel(mode, { name: sid, code: scode }, { name: oid, code }, seeds, +(process.env.TMO || 1000));
  return [oid, r];
}));
let tot = { nn: [0, 0, 0], opus: [0, 0, 0] };
for (const [oid, r] of rows) {
  const f = (s) => (s ? `${s.w}-${s.d}-${s.l}` : '  —  ');
  console.log(`${oid.padEnd(34)} nn ${f(r.nn).padEnd(8)} opus ${f(r.opus)}${r.nn?.errSample ? '  nnErr ' + r.nn.errSample : ''}`);
  for (const k of ['nn', 'opus']) if (r[k] && oid !== 'opus') { tot[k][0] += r[k].w; tot[k][1] += r[k].d; tot[k][2] += r[k].l; }
}
console.log(`TOTAL(不含 opus) nn ${tot.nn.join('-')}  opus ${tot.opus.join('-')}`);
close();
