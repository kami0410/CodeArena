// 计时：照服务器主循环的顺序跑一局全皇上对局，分项统计每年花在哪（外交、决策、局面报告、结算、快照）。
// 用法：node citystate/scripts/bench-year.js [种子] [席位数] [年数上限]
import { createState, alive } from '../engine/state.js';
import { collectDiplomacy } from '../engine/turn.js';
import { validateDiplomacy, validateDecision } from '../engine/orders.js';
import { resolveYear } from '../engine/resolve.js';
import { makeReport } from '../engine/report.js';
import { BOTS } from '../engine/steward.js';
import { wrapAgent, rollPersona } from '../engine/persona.js';

const [seed = 'bench', n = '6', maxY = '60'] = process.argv.slice(2);
let { state } = createState({ seed, years: null, endless: true, players: Number(n) });
const agents = Object.fromEntries(state.ids.map((id, i) => [id, wrapAgent(BOTS.emperor.agent, rollPersona(seed, i, 'emperor'), 'emperor')]));
const T = { dipl: 0, decide: 0, report: 0, resolve: 0, json: 0 };
const per = {};
const now = () => performance.now();
let prev = null;
const t00 = now();
while (!state.over && state.year <= Number(maxY)) {
  const ids = alive(state);
  const y0 = now();
  const dipl = {};
  for (const id of ids) {
    let t = now(); makeReport(state, id, { phase: 'diplomacy', prev }); T.report += now() - t;
    t = now(); const raw = agents[id].diplomacy(state, id, { phase: 'diplomacy', prev }); const d = now() - t; T.dipl += d; per[id] = (per[id] || 0) + d;
    dipl[id] = validateDiplomacy(state, id, raw).value;
  }
  const { inbox, offers } = collectDiplomacy(state, dipl);
  const decisions = {};
  for (const id of ids) {
    let t = now(); makeReport(state, id, { phase: 'decision', prev, inbox, offers }); T.report += now() - t;
    t = now(); const raw = agents[id].decide(state, id, { phase: 'decision', prev, inbox, offers }); const d = now() - t; T.decide += d; per[id] = (per[id] || 0) + d;
    decisions[id] = validateDecision(state, id, raw, offers).value;
  }
  let t = now(); const out = resolveYear(state, { offers, decisions, rejects: {} }); T.resolve += now() - t;
  t = now(); JSON.stringify(out.record); JSON.stringify(out.state); T.json += now() - t;
  prev = out.record; state = out.state;
  if (process.argv.includes('-v')) console.log(`第 ${state.year - 1} 年 ${(now() - y0).toFixed(0)}ms`);
}
const tot = now() - t00;
console.log(`${state.year - 1} 年，共 ${(tot / 1000).toFixed(1)}s，每年 ${(tot / (state.year - 1)).toFixed(0)}ms`);
for (const [k, v] of Object.entries(T)) console.log(`  ${k} ${(v / 1000).toFixed(2)}s（${(v / tot * 100).toFixed(0)}%）`);
console.log('  各城皇上耗时', Object.fromEntries(Object.entries(per).map(([k, v]) => [k, (v / 1000).toFixed(1) + 's'])));
