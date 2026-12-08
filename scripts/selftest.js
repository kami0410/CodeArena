// 自测：每种模式用内置机器人互打若干局，检查报错、耗时、胜负分布和回放大小。
import { MODE_LIST, FFA_LIST } from '../modes/index.js';
import { simulate } from '../server/simulate.js';
import { builtinBot } from '../server/roster.js';
import { extractCode } from '../server/prompts.js';
import { normalize } from '../server/imports.js';
import { trialsFor, trialProgress } from '../shared/trials.js';
import { achievements } from '../shared/achievements.js';
import { dailyOf, dailyProgress } from '../shared/daily.js';
import { runMatch } from '../server/match.js';

const seeds = [1, 2, 3, 4, 5, 6];
let failed = false;

for (const mode of MODE_LIST) {
  const rookie = builtinBot(mode.id, 'rookie');
  const veteran = builtinBot(mode.id, 'veteran');
  const pairs = [['rookie', 'veteran', rookie, veteran], ['veteran', 'rookie', veteran, rookie], ['veteran', 'veteran', veteran, veteran], ['rookie', 'rookie', rookie, rookie]];
  console.log(`\n== ${mode.name} (${mode.id}) ==`);
  for (const [na, nb, a, b] of pairs) {
    const tally = { w0: 0, w1: 0, d: 0 };
    let ticks = 0, ms = 0, size = 0, errs = 0, slow = 0;
    const reasons = {};
    for (const seed of seeds) {
      const { result, botReports, replay, simMs } = simulate({ modeId: mode.id, bots: [a, b], seed, record: true, fast: true });
      if (result.winner === 0) tally.w0++; else if (result.winner === 1) tally.w1++; else tally.d++;
      ticks += result.ticks; ms += simMs; size += JSON.stringify(replay).length;
      reasons[result.reason] = (reasons[result.reason] || 0) + 1;
      for (const r of botReports) {
        errs += r.errors + r.timeouts + (r.compileError ? 1 : 0);
        slow = Math.max(slow, r.slowestMs);
        if (r.compileError || r.errors || r.timeouts) {
          failed = true;
          console.log('  !! 机器人出错', r.compileError, r.errorSamples, `timeouts=${r.timeouts}`);
        }
      }
    }
    const n = seeds.length;
    console.log(`  ${na.padEnd(8)} vs ${nb.padEnd(8)}  胜/负/平 ${tally.w0}/${tally.w1}/${tally.d}  平均 ${Math.round(ticks / n)} tick  模拟 ${Math.round(ms / n)}ms  回放 ${Math.round(size / n / 1024)}KB  最慢一次 ${slow}ms  原因 ${JSON.stringify(reasons)}  错误 ${errs}`);
  }
}

// 多人混战：四个内置程序同场，名次要完整、积分要对得上
for (const mode of FFA_LIST) {
  console.log(`\n== ${mode.name} (${mode.id}，${mode.players} 人) ==`);
  const ids = ['opus', 'veteran', 'veteran', 'rookie'];
  const pts = { opus: 0, veteran: 0, rookie: 0 };
  let slow = 0, ticks = 0;
  for (const seed of seeds) {
    const order = ids.map((_, k) => ids[(k + seed) % ids.length]);
    const { result, botReports, replay } = simulate({ modeId: mode.id, bots: order.map((id) => builtinBot(mode.id, id)), seed, record: true, fast: true });
    ticks += result.ticks;
    const ok = result.places.length === mode.players && result.places.every((p) => p >= 1 && p <= mode.players) && result.places.includes(1) && replay.frames[0].s.length === mode.players;
    if (!ok) { failed = true; console.log('  !! 名次不对', result.places); }
    result.points.forEach((p, k) => { pts[order[k]] += p; });
    for (const r of botReports) {
      slow = Math.max(slow, r.slowestMs);
      if (r.compileError || r.errors || r.timeouts) { failed = true; console.log('  !! 机器人出错', r.compileError, r.errorSamples, `timeouts=${r.timeouts}`); }
    }
  }
  console.log(`  积分 Opus ${pts.opus} · 老兵×2 ${pts.veteran} · 新兵 ${pts.rookie}  平均 ${Math.round(ticks / seeds.length)} tick  最慢一次 ${slow}ms`);
}

// 沙盒：死循环、语法错误、缺 act、抛异常
const bad = {
  loop: 'function act(){ while(true){} }',
  syntax: 'function act( { return 1 }',
  noact: 'const x = 1;',
  throws: 'function act(){ throw new Error("boom") }',
  evil: 'function act(){ return eval("1") }',
};
console.log('\n== 沙盒 ==');
for (const [k, code] of Object.entries(bad)) {
  const t0 = Date.now();
  const { botReports, result } = simulate({ modeId: 'cycles', bots: [{ name: k, code }, builtinBot('cycles', 'rookie')], seed: 1, record: false });
  const r = botReports[0];
  console.log(`  ${k.padEnd(7)} 编译错误=${r.compileError ? '是' : '否'} 报错=${r.errors} 超时=${r.timeouts} 失控=${r.disabled} 胜者=${result.winner} 用时=${Date.now() - t0}ms ${r.compileError || r.errorSamples[0]?.msg || ''}`);
}

const sample = '思路：先躲子弹\n再打人\n```js\nfunction act(s){ return null }\n```\n多余的话';
const ex = extractCode(sample);
console.log('\n== 提取代码 ==', JSON.stringify(ex));
if (!ex.code || !ex.code.includes('function act')) failed = true;

// 导入规范化：各种导出写法都要能在真沙盒里跑起来，类实例要在整局里保持
const body = 'const [x, y] = s.me.head; return y > 2 ? "up" : x > 2 ? "left" : "down";';
const shapes = {
  plainAct: `function act(s) { ${body} }`,
  esmNamed: `export default function decide(s) { ${body} }`,
  esmAnon: `export default function (s) { ${body} }`,
  esmArrow: `export default (s) => { ${body} };`,
  esmClass: `export default class B { getMove(s) { ${body} } }`,
  cjsFn: `module.exports = function (s) { ${body} };`,
  cjsObj: `module.exports = { act(s) { ${body} } };`,
  cjsClass: `class B { constructor() { this.n = 0; } act(s) { if (this.n++ < 0) return null; ${body} } }\nmodule.exports = B;`,
  cjsInst: `class B { move(s) { ${body} } }\nmodule.exports = new B();`,
  exportsAct: `exports.act = function (s) { ${body} };`,
  bareClass: `class Bot { decide(s) { ${body} } }`,
  markdown: '下面是代码：\n```javascript\nimport fs from "fs";\nexport function act(s) { ' + body + ' }\n```\n说明文字',
};
console.log('\n== 导入规范化 ==');
for (const [k, src] of Object.entries(shapes)) {
  const n = normalize(src);
  const { botReports, result } = simulate({ modeId: 'snake', bots: [{ name: k, code: n.code }, builtinBot('snake', 'rookie')], seed: 7, record: false });
  const r = botReports[0], invalid = result.stats?.[0]?.invalid || 0;
  const ok = !n.errors.length && !r.compileError && r.errors === 0 && invalid === 0;
  if (!ok) failed = true;
  console.log(`  ${k.padEnd(10)} ${ok ? '通过' : '失败'}  ${n.errors[0] || r.compileError || r.errorSamples[0]?.msg || (invalid ? `无效动作 ${invalid}` : '')}`);
}
const ts = normalize('function act(s: any): string { return "up"; }');
console.log(`  typescript ${ts.errors.length ? '拦下' : '漏过'}  ${ts.errors[0] || ''}`);
if (!ts.errors.length) failed = true;

{
  // 闯关：赢一关解锁下一关；慢速获胜不算
  const tr = trialsFor(['tank'], () => true);
  const human = [
    { mode: 'tank', opp: 'builtin:rookie', res: 'w', speed: 1, time: 1 },
    { mode: 'tank', opp: 'builtin:veteran', res: 'w', speed: 0.6, time: 2 },
  ];
  const pg = trialProgress(tr, human).tank;
  const ok1 = pg.length === 6 && pg[0].cleared && pg[1].unlocked && !pg[1].cleared && !pg[2].unlocked;
  const A = achievements({ human, trials: { tank: pg }, city: [{ id: 'g', at: 5, players: 4, winnerType: 'council', scenario: 'council', seats: [{ kind: 'human', won: true, goal: true, feats: { betray: 0 } }] }], venueNames: { tank: '坦克' } });
  const has = (id) => A.list.find((a) => a.id === id)?.done;
  const ok2 = has('first_win') && !has('beat_opus') && has('city_glory') && has('city_scenario') && !has('city_scenario_all');
  const d1 = dailyOf('2026-12-07', ['tank', 'crystal'], (m, b) => m !== 'crystal' || ['rookie', 'veteran', 'opus'].includes(b));
  const d2 = dailyOf('2026-12-07', ['tank', 'crystal'], () => true);
  const dp = dailyProgress([{ daily: '2026-12-05', res: 'w' }, { daily: '2026-12-06', res: 'l' }, { daily: '2026-12-06', res: 'w' }, { daily: '2026-12-03', res: 'w' }], '2026-12-07');
  const ok3 = d1.seed === d2.seed && d1.opp === 'builtin:veteran' && dp.streak === 2 && dp.bestStreak === 2 && dp.wins === 3;
  console.log(`  每日挑战   ${ok3 ? '通过' : '失败'}  ${JSON.stringify({ d1, dp: { s: dp.streak, b: dp.bestStreak, w: dp.wins } })}`);
  if (!ok3) failed = true;
  console.log(`  闯关进度   ${ok1 ? '通过' : '失败'}`);
  console.log(`  成就计算   ${ok2 ? '通过' : '失败'}  ${A.done}/${A.total}`);
  if (!ok1 || !ok2) failed = true;
}

// 属性测试：修过的漏洞写成随机化的性质（tests/props/），这里跑快的那组；慢的（机器人计时）用 npm run test:props
{
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  console.log('\n== 属性测试（修过的漏洞） ==');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tests/props/run.js', import.meta.url)), '--quick'], { stdio: 'inherit' });
  if (r.status !== 0) failed = true;
}

// 沙盒快速模式：同种子的回放必须和普通模式逐字节一样；死循环、偶尔超线都要由看门狗兜住，结果和普通模式一样
console.log('\n== 沙盒快速模式 ==');
for (const mode of [...MODE_LIST, ...FFA_LIST]) {
  const n = mode.players || (FFA_LIST.includes(mode) ? 4 : 2);
  const bots = Array.from({ length: n }, (_, i) => builtinBot(mode.id, i % 2 ? 'rookie' : 'veteran'));
  const key = (r) => JSON.stringify([r.result, r.replay.frames, r.replay.events]);
  const t0 = performance.now();
  const a = simulate({ modeId: mode.id, bots, seed: 9, record: true });
  const t1 = performance.now();
  const b = simulate({ modeId: mode.id, bots, seed: 9, record: true, fast: true });
  const t2 = performance.now();
  const ok = key(a) === key(b);
  if (!ok) failed = true;
  console.log(`  ${mode.id.padEnd(8)} ${ok ? '一致' : '不一致'}  普通 ${Math.round(t1 - t0)}ms  快速 ${Math.round(t2 - t1)}ms`);
}
{
  const cases = {
    loop: ['function act(){ while(true){} }', (r) => r.timeouts === 25 && r.disabled],
    spike: ['let n = 0; function act(){ if (++n === 5) { const t = Date.now(); while (Date.now() - t < 200) {} } return "up"; }', (r) => r.timeouts === 1 && !r.disabled],
  };
  for (const [k, [code, check]] of Object.entries(cases)) {
    const r = await runMatch({ modeId: 'cycles', bots: [{ name: k, code }, builtinBot('cycles', 'rookie')], seed: 1, record: false });
    const ok = check(r.botReports[0]);
    if (!ok) failed = true;
    console.log(`  看门狗 ${k.padEnd(6)} ${ok ? '通过' : '失败'}  超时=${r.botReports[0].timeouts} 失控=${r.botReports[0].disabled}`);
  }
}

console.log(failed ? '\n自测：有问题' : '\n自测：全部通过');
process.exit(failed ? 1 : 0);
