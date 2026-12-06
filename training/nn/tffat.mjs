import fs from 'node:fs';
import { simulate } from '../ci/server/simulate.js';
const [file, n = 3] = process.argv.slice(2);
const A = { name: 'A', code: fs.readFileSync(file, 'utf8') }, B = { name: 'opus', code: fs.readFileSync('../ci/bots/brawl/opus.js', 'utf8') };
let slow = 0, slowest = 0, w = 0, g = 0, to = 0, calls = 0;
for (let i = 0; i < +n; i++) for (let seat = 0; seat < 4; seat++) {
  const bots = [B, B, B, B]; bots[seat] = A;
  const r = simulate({ fast: true, modeId: 'brawl', bots, seed: 4242 + i * 31, record: false, timeoutMs: 30 });
  const R = r.botReports[seat]; slow += R.slow; slowest = Math.max(slowest, R.slowestMs); to += R.timeouts + R.errors; calls += R.calls; g++; if (r.result.winner === seat) w++;
}
console.log(file, 'wins', w, '/', g, 'calls', calls, 'slow>30', slow, 'slowest', slowest.toFixed(1), 'err/to', to);
