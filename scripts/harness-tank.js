// 坦克调试台：不走沙盒，直接跑引擎和两个程序，方便在 memory.dbg 里看程序内部决策。
// 用法：node scripts/harness-tank.js <A> <B> <种子> [swap=0|1] [从tick] [到tick]
// 每次 A 开火时打印：A 的 memory.dbg（如果有）、双方位置、这颗子弹最终的结局（命中/撞墙/抵消）。
import fs from 'node:fs';
import vm from 'node:vm';
import tank from '../modes/tank.js';

const file = (x) => (x.endsWith('.js') ? x : `bots/tank/${x}.js`);
const loadAct = (x) => {
  const ctx = vm.createContext({ Math, console });
  vm.runInContext(fs.readFileSync(file(x), 'utf8') + '\n;globalThis.__act = act;', ctx);
  return ctx.__act;
};
const [na = 'opus', nb = 'veteran', seedArg = '1000', swapArg = '0', fromArg = '0', toArg = '1800'] = process.argv.slice(2);
const swap = swapArg === '1';
const acts = swap ? [loadAct(nb), loadAct(na)] : [loadAct(na), loadAct(nb)];
const ia = swap ? 1 : 0;
const mem = [{}, {}];
const w = tank.create(Number(seedArg));
const shots = new Map(); // bulletId -> info
while (!tank.isOver(w)) {
  w.events = [];
  const obs = [0, 1].map((i) => JSON.parse(JSON.stringify(tank.observe(w, i))));
  const actions = [0, 1].map((i) => { try { return acts[i](obs[i], mem[i]); } catch (e) { console.log('报错', i, e.message); return null; } });
  const before = new Set(w.bullets.map((b) => b.id));
  tank.step(w, actions);
  for (const b of w.bullets) if (!before.has(b.id) && b.owner === ia) {
    const me = w.tanks[ia], e = w.tanks[1 - ia];
    shots.set(b.id, { t: w.tick, dbg: mem[ia].dbg ? JSON.stringify(mem[ia].dbg) : '', me: [me.x, me.y].map(Math.round), e: [e.x, e.y].map(Math.round), ev: [e.vx, e.vy].map((v) => +v.toFixed(1)), a: +me.turret.toFixed(3), out: '飞行中' });
  }
  for (const ev of w.events) {
    if (ev.type === 'hit' && ev.owner === ia && !ev.self) {
      const s = [...shots.values()].reverse().find((x) => x.out === '飞行中');
      if (s) s.out = `命中(t${w.tick})`;
    }
  }
  // 粗略：消失的我方子弹，按最后事件归因
  const alive = new Set(w.bullets.map((b) => b.id));
  for (const [id, s] of shots) if (s.out === '飞行中' && !alive.has(id)) s.out = `消失(t${w.tick})`;
}
for (const s of shots.values()) if (s.t >= Number(fromArg) && s.t <= Number(toArg)) console.log(`t${s.t} 我${s.me} 敌${s.e} v${s.ev} 炮${s.a} → ${s.out} ${s.dbg}`);
const r = tank.result(w);
console.log('结果', r.scores, 'winner', r.winner);
