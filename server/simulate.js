// 跑一整场比赛，产出结果与回放。被 worker 和自测脚本共用。
import { MODES } from '../modes/index.js';
import { createBot, NeedSafeMode } from './sandbox.js';

// probe > 0 时记下 0 号选手前几次返回的动作（导入检查用）
// fast：沙盒快速模式（见 sandbox.js）。有调用超过硬切断线时自动用普通模式重跑整场，结果与普通模式一致。
//   没有外部看门狗（watch）时，真死循环会卡住，所以只给可信代码（内置程序、训练脚本）或带看门狗的 worker 用。
export function simulate(job) {
  if (!job.fast) return simulateOnce(job);
  try { return simulateOnce(job); } catch (e) {
    if (!(e instanceof NeedSafeMode)) throw e;
    return { ...simulateOnce({ ...job, fast: false, watch: null }), safeRerun: true };
  }
}

function simulateOnce({ modeId, bots, seed, record = true, timeoutMs = 30, probe = 0, fast = false, watch = null, watchBase = 0 }) {
  const mode = MODES[modeId];
  if (!mode) throw new Error(`未知模式 ${modeId}`);
  const world = mode.create(seed);
  const players = bots.map((b, i) => createBot(b.code, { label: `p${i}`, timeoutMs, fast, watch, watchBase }));
  const frames = [];
  const events = [];
  if (record) frames.push(mode.snapshot(world));
  const t0 = Date.now();
  const probed = [];
  while (!mode.isOver(world)) {
    const actions = players.map((p, i) => (p.ok ? p.step(mode.observe(world, i)) : null));
    if (probed.length < probe) probed.push({ tick: world.tick, action: actions[0] === undefined ? null : actions[0] });
    mode.step(world, actions);
    if (world.events.length) {
      for (const e of world.events) { e.t = world.tick; if (record) events.push(e); }
      world.events.length = 0;
    }
    if (record) frames.push(mode.snapshot(world));
  }
  const result = mode.result(world);
  const botReports = players.map((p) => ({
    compileError: p.stats.compileError,
    errors: p.stats.errors, timeouts: p.stats.timeouts, slow: p.stats.slow, calls: p.stats.calls, disabled: p.stats.disabled,
    slowestMs: Math.round(p.stats.slowest * 10) / 10,
    errorSamples: p.errors, logs: p.logs.slice(0, 20),
  }));
  const replay = record ? {
    v: 1, mode: modeId, seed, tickRate: mode.tickRate,
    header: mode.header(world),
    players: bots.map((b) => ({ name: b.name, color: b.color, ref: b.ref || null })),
    frames, events, result, botReports,
    simMs: Date.now() - t0,
  } : null;
  return { result, botReports, replay, simMs: Date.now() - t0, probe: probed };
}
