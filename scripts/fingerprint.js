// 行为指纹：同种子跑一遍各模式对局和城邦争霸，打印每项的哈希。改结构/删代码前后各跑一次，逐行一致才说明行为没变。
// 用法：node scripts/fingerprint.js > before.txt   （改完再跑一次 > after.txt，然后 diff）
// 只用不看时钟的机器人（新兵、老兵、城邦的规则城主），结果和机器快慢无关。
import crypto from 'node:crypto';
import { MODES } from '../modes/index.js';
import { simulate } from '../server/simulate.js';
import { builtinBot } from '../server/roster.js';
import { createState } from '../citystate/engine/state.js';
import { playYear } from '../citystate/engine/turn.js';
import { BOTS } from '../citystate/engine/steward.js';

const h = (x) => crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 12);
const strip = (r) => { const { simMs, botReports, ...rest } = r; return { ...rest, botReports: botReports.map(({ slowestMs, ...b }) => b) }; };

for (const id of Object.keys(MODES)) {
  const n = id === 'brawl' ? 4 : 2;
  for (const seed of [11, 2026]) {
    for (const pair of [['rookie', 'veteran'], ['veteran', 'rookie']]) {
      const bots = Array.from({ length: n }, (_, i) => builtinBot(id, pair[i % 2]));
      const { replay } = simulate({ modeId: id, bots, seed, record: true, timeoutMs: 5000 });
      console.log(`arena ${id} seed=${seed} ${pair.join('/')} winner=${JSON.stringify(replay.result.winner)} ${h(strip(replay))}`);
    }
  }
}

for (const seats of [['steward', 'emperor', 'rookie', 'steward'], ['emperor', 'emperor', 'steward', 'rookie', 'emperor', 'steward']]) {
  for (const seed of ['fp1', 'fp2']) {
    let { state } = createState({ seed, years: 24, players: seats.length });
    const agents = Object.fromEntries(state.ids.map((cid, i) => [cid, BOTS[seats[i]].agent]));
    let prev = null;
    while (!state.over) { const r = playYear(state, agents, prev); state = r.state; prev = r.record; }
    console.log(`city ${seats.join(',')} seed=${seed} year=${state.year} ${h(state)}`);
  }
}
