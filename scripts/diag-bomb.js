// 诊断：爆破迷宫里 A 输掉的局，打印死因和死前几 tick 的局面
// 用法：node scripts/diag-bomb.js <A> <B> [局数]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import bomb from '../modes/bomb.js';

const file = (x) => (x.endsWith('.js') ? x : path.join('bots', 'bomb', `${x}.js`));
const loadAct = (x) => { const ctx = vm.createContext({ Math, Date, JSON, console }); vm.runInContext(fs.readFileSync(file(x), 'utf8'), ctx); return ctx.act; };
const [a = 'opus', b = 'veteran', nArg = '6'] = process.argv.slice(2);

function draw(w) {
  const rows = [];
  for (let y = 0; y < w.height; y++) {
    let r = '';
    for (let x = 0; x < w.width; x++) {
      const pl = w.players.findIndex((p) => p.alive && p.x === x && p.y === y);
      const bm = w.bombs.find((q) => q.x === x && q.y === y);
      const fi = w.fire.find((q) => q.x === x && q.y === y);
      const c = w.grid[y * w.width + x];
      r += pl >= 0 ? (pl === 0 ? 'A' : 'B') : bm ? String(Math.min(9, bm.fuse)) : fi ? '*' : c === 1 ? '#' : c === 2 ? '+' : '.';
    }
    rows.push(r);
  }
  return rows.join('\n');
}

for (let i = 0; i < Number(nArg); i++) {
  const seed = 1000 + i * 7919;
  for (const swap of [false, true]) {
    const names = swap ? [b, a] : [a, b];
    const acts = names.map(loadAct), mems = [{}, {}];
    const w = bomb.create(seed);
    w.width = w.width || 15; w.height = w.height || 13;
    const hist = [];
    while (!bomb.isOver(w)) {
      const obs = [0, 1].map((t) => JSON.parse(JSON.stringify(bomb.observe(w, t))));
      w.width = obs[0].width; w.height = obs[0].height;
      const out = [0, 1].map((t) => acts[t](obs[t], mems[t]));
      hist.push({ t: w.tick, map: draw(w), out: JSON.stringify(out), me: obs[0].me, en: obs[0].enemy, bombs: obs[0].bombs.map((q) => `${q.x},${q.y}f${q.fuse}r${q.range}`).join(' ') });
      if (hist.length > 7) hist.shift();
      bomb.step(w, out);
    }
    const r = bomb.result(w);
    const ia = swap ? 1 : 0;
    if (r.winner === ia || r.winner === -1) continue;
    const st = r.stats[ia];
    console.log(`\n===== seed ${seed} ${swap ? '(A 在 2 号位)' : ''} 第 ${r.ticks} tick，${a} 死因：${st.deathCause}`);
    for (const h of hist) console.log(`-- t${h.t} 动作 ${h.out}  炸弹 ${h.bombs}\n${h.map}`);
  }
}
