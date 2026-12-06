import fs from 'node:fs';
import mode from '../ci/modes/cycles.js';
import { createBot } from '../ci/server/sandbox.js';
const [a, b, seed, last = 15] = process.argv.slice(2);
const H = process.env.HOME;
const ld = (id) => fs.readFileSync(id.includes('/') ? id : fs.existsSync(`${H}/work/ci/bots/cycles/${id}.js`) ? `${H}/work/ci/bots/cycles/${id}.js` : `${H}/work/pool/cycles/${id}.js`, 'utf8');
const bots = [createBot(ld(a), { timeoutMs: 1000 }), createBot(ld(b), { timeoutMs: 1000 })];
const w = mode.create(+seed); const buf = [];
while (!mode.isOver(w)) { const acts = [0, 1].map((i) => bots[i].step(mode.observe(w, i))); buf.push(w.tick + ' ' + w.players.map(p => `${p.x},${p.y},${p.dir},j${p.jumps}`).join(' | ') + ' -> ' + JSON.stringify(acts)); w.events = []; mode.step(w, acts); }
console.log(buf.slice(-last).join('\n')); console.log(JSON.stringify(mode.result(w)));
