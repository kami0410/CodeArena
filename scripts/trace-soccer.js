// 逐 tick 跟踪足球里 A 方（默认 opus）的决策，便于调试。
// 用法：node scripts/trace-soccer.js <A> <B> <seed> <从 tick> <到 tick>
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import soccer from '../modes/soccer.js';

const file = (x) => (x.endsWith('.js') ? x : path.join('bots', 'soccer', `${x}.js`));
const loadAct = (x) => { const ctx = vm.createContext({ Math, Date, JSON, console }); vm.runInContext(fs.readFileSync(file(x), 'utf8'), ctx); return ctx.act; };
const [a = 'opus', b = 'veteran', seedArg = '1', fromArg = '0', toArg = '400'] = process.argv.slice(2);
const acts = [loadAct(a), loadAct(b)], mems = [{}, {}];
const w = soccer.create(Number(seedArg));
const from = Number(fromArg), to = Number(toArg);
let lastScore = '0:0';
while (!soccer.isOver(w) && w.tick < to) {
  const obs = [0, 1].map((t) => JSON.parse(JSON.stringify(soccer.observe(w, t))));
  const out = [0, 1].map((t) => acts[t](obs[t], mems[t]));
  if (w.tick >= from && obs[0].paused === 0) {
    const o = obs[0], d = mems[0].dbg || {};
    const pl = o.me.map((p, i) => `${i}:(${p.x.toFixed(0)},${p.y.toFixed(0)}) d${Math.hypot(p.x - o.ball.x, p.y - o.ball.y).toFixed(0)} kc${p.kickCooldown}${out[0][i].kick ? ` K${(out[0][i].kick.angle * 57.3).toFixed(0)}°/${out[0][i].kick.power}` : ''}${out[0][i].dash ? ' D' : ''}`).join('  ');
    const ep = o.enemy.map((p) => `(${p.x.toFixed(0)},${p.y.toFixed(0)}) d${Math.hypot(p.x - o.ball.x, p.y - o.ball.y).toFixed(0)}`).join(' ');
    console.log(`t${w.tick} ball(${o.ball.x.toFixed(0)},${o.ball.y.toFixed(0)} v${o.ball.vx.toFixed(1)},${o.ball.vy.toFixed(1)}) | ${pl} | en ${ep} | ${d.plans} v${d.v} ${JSON.stringify(d.first)} kk${d.kickers} n${d.n} ${d.ms}ms`);
  }
  w.events.length = 0;
  soccer.step(w, out);
  for (const e of w.events) if (e.type === 'goal' || (e.type === 'kick' && w.tick >= from)) console.log(`   >> ${e.type} ${JSON.stringify(e)}`);
  const sc = w.score.join(':');
  if (sc !== lastScore) { console.log(`=== t${w.tick} 比分 ${sc}`); lastScore = sc; }
}
