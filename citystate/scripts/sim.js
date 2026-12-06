// 无模型模拟：规则型城主互打，检查平衡、确定性、座位公平和各种霸业多久达成。
// 用法：node citystate/scripts/sim.js [局数] [席位，逗号分隔：steward/rookie/emperor] [年数，或 endless] [-v 打印第一局]
//       --no=arcane,council  关掉某些霸业
//       --rotate             每局把席位轮转一格（第 g 局从第 g 个席位开始），消除座位差
//       --series             轮换座位系列赛：每轮 K 局（K = 席位数）共用一个种子，每位城主在每个座位上各坐一次；局数按整轮取
//       --seed=前缀           种子前缀（默认 sim）
import { createState } from '../engine/state.js';
import { playYear } from '../engine/turn.js';
import { BOTS } from '../engine/steward.js';
import { VICTORY_ORDER, VICTORIES } from '../engine/constants.js';
import { rotationSchedule } from '../engine/series.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const games = Number(args[0] || 20);
const seats0 = (args[1] || 'steward,steward,steward,steward').split(',');
const endless = args[2] === 'endless';
const years = endless ? null : Number(args[2] || 16);
const verbose = process.argv.includes('-v');
const series = process.argv.includes('--series');
const rotate = series || process.argv.includes('--rotate');
const off = (process.argv.find((a) => a.startsWith('--no=')) || '').slice(5).split(',').filter(Boolean);
const prefix = (process.argv.find((a) => a.startsWith('--seed=')) || '--seed=sim').slice(7);
const victories = VICTORY_ORDER.filter((v) => !off.includes(v));
// 每局的座位排列和种子：--series 同一轮同种子；--rotate 每局换种子；都不加就不轮换
const plan = series
  ? rotationSchedule(seats0.length, Math.max(1, Math.round(games / seats0.length)), prefix)
  : Array.from({ length: games }, (_, g) => ({ seed: `${prefix}${g}`, order: seats0.map((_, i) => (rotate ? (i + g) % seats0.length : i)) }));

const total = {}, count = {}, wins = {}, kinds = {}, kindWins = {}, kindSeats = {}, how = {}, howKind = {}, endYears = [], rejects = {}, notes = {};
const stats = { battles: 0, captures: 0, falls: 0, dragon: 0, trades: 0, ties: 0, councils: 0, sealed: 0, gates: 0, dispels: 0, alliances: 0, aid: 0, betrayals: 0, motions: 0, passed: 0 };
for (let g = 0; g < plan.length; g++) {
  const seats = plan[g].order.map((i) => seats0[i]);
  let { state } = createState({ seed: plan[g].seed, years, players: seats.length, endless, victories });
  const agents = Object.fromEntries(state.ids.map((id, i) => [id, BOTS[seats[i]].agent]));
  let prev = null;
  while (!state.over) {
    const r = playYear(state, agents, prev);
    for (const id of state.ids) {
      const kind = seats[state.ids.indexOf(id)];
      for (const x of r.rejects?.[id] || []) {
        rejects[kind] = (rejects[kind] || 0) + 1;
        if (verbose || process.argv.includes('--why')) console.log(`  驳回 ${kind}@${id} 第${state.year}年：${x}`);
      }
      const fb = (r.record.feedback[id] || []).filter((x) => !(r.rejects?.[id] || []).includes(x));
      for (const x of fb) {
        if (/守护结界挡住|有人对你施展了窥视/.test(x)) continue;
        notes[kind] = (notes[kind] || 0) + 1;
        if (process.argv.includes('--why')) console.log(`  未执行 ${kind}@${id} 第${state.year}年：${x}`);
      }
    }
    state = r.state;
    prev = r.record;
    stats.battles += r.record.battles.length;
    for (const x of r.record.chronicle) {
      if (x.kind === 'capture') stats.captures++;
      if (x.kind === 'fall') stats.falls++;
      if (x.kind === 'dragon' && /屠龙|驭龙/.test(x.text)) stats.dragon++;
      if (x.kind === 'trade' && !x.failed) stats.trades++;
      if (x.kind === 'claim' && /相持不下/.test(x.text)) stats.ties++;
      if (x.kind === 'treaty' && x.alliance) stats.alliances++;
      if (x.kind === 'aid') stats.aid++;
      if (x.kind === 'betray') stats.betrayals++;
      if (x.kind === 'motion' && !x.expired && !x.dup) { stats.motions++; if (x.passed) stats.passed++; }
      if (x.kind === 'council') { stats.councils++; if (/当选盟主/.test(x.text)) stats.sealed++; }
      if (x.kind === 'gate') stats.gates++;
      if (x.kind === 'spell' && x.spell === 'dispel') stats.dispels++;
    }
    if (verbose && g === 0) {
      console.log(`== 第 ${r.record.year} 年`);
      for (const x of r.record.chronicle) console.log('  ', x.text);
      for (const id of state.ids) {
        const c = state.cities[id];
        const regs = Object.values(state.regions).filter((x) => x.owner === id).length;
        console.log(`   ${id}(${seats[state.ids.indexOf(id)]}) 分${c.score} 人${c.pop} 金${c.gold} 粮${c.food} 法${c.mana} 兵${c.troops} 心${c.stability} 声${c.prestige} 研${c.research} 飞${c.ascension} 印${c.seals} 地${regs} ${c.buildings.join('/')}`);
        if (c.notes.length) console.log(`      notes: ${c.notes.join(' | ')}`);
      }
    }
  }
  const w = state.winner;
  const wk = seats[state.ids.indexOf(w.id)];
  const key = `${w.id}:${wk}`;
  wins[key] = (wins[key] || 0) + 1;
  kindWins[wk] = (kindWins[wk] || 0) + 1;
  how[w.type] = (how[w.type] || 0) + 1;
  (howKind[wk] ||= {})[w.type] = (howKind[wk][w.type] || 0) + 1;
  endYears.push(w.year);
  state.ids.forEach((id, i) => {
    const kk = `${id}:${seats[i]}`;
    total[kk] = (total[kk] || 0) + state.cities[id].score;
    count[kk] = (count[kk] || 0) + 1;
    kinds[seats[i]] = (kinds[seats[i]] || 0) + state.cities[id].score;
    kindSeats[seats[i]] = (kindSeats[seats[i]] || 0) + 1;
  });
}
endYears.sort((a, b) => a - b);
const played = plan.length;
console.log(`${played} 局，${endless ? '无尽模式' : `${years} 年`}，席位 ${seats0.join(',')}${series ? `（轮换座位系列赛，${played / seats0.length} 轮）` : rotate ? '（轮换座位）' : ''}，霸业 ${victories.join(',') || '无'}`);
for (const [k, v] of Object.entries(total).sort()) console.log(`  ${k} 平均得分 ${(v / count[k]).toFixed(1)}，获胜 ${wins[k] || 0} 次`);
for (const [k, v] of Object.entries(kinds)) {
  const share = kindSeats[k] / played; // 每局有几个这种席位
  console.log(`  ${k}：每席平均 ${(v / kindSeats[k]).toFixed(1)} 分，获胜 ${kindWins[k] || 0} 局（${((kindWins[k] || 0) / played * 100).toFixed(0)}%，占席 ${share}）${howKind[k] ? '：' + Object.entries(howKind[k]).map(([t, n]) => `${VICTORIES[t]?.name || '积分'} ${n}`).join('、') : ''}；驳回 ${rejects[k] || 0}，未执行 ${notes[k] || 0}`);
}
console.log('  胜利方式：', Object.entries(how).map(([k, v]) => `${VICTORIES[k]?.name || '积分'} ${v}`).join('、'));
console.log(`  结束年份：最早 ${endYears[0]}，中位 ${endYears[Math.floor(endYears.length / 2)]}，最晚 ${endYears[endYears.length - 1]}`);
console.log('  每局平均：', Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, (v / played).toFixed(2)])));
