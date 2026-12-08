// 规则型城主（皇上、老总管、见习城主）的思考线程：主线程把局面发过来，这里算出指令再发回去。
// 城主们都是纯函数（不改局面、不记跨年状态），在哪个线程算结果都一样。
import { parentPort } from 'node:worker_threads';
import { BOTS } from '../engine/steward.js';
import { wrapAgent } from '../engine/persona.js';

const wrapped = new Map();
function agentOf(bot, persona) {
  if (!persona) return BOTS[bot].agent;
  const key = `${bot}|${persona.p}|${persona.c}`;
  let a = wrapped.get(key);
  if (!a) { a = wrapAgent(BOTS[bot].agent, persona, bot); wrapped.set(key, a); }
  return a;
}

parentPort.on('message', ({ job, bot, persona, phase, state, id, ctx }) => {
  try {
    const agent = agentOf(bot, persona);
    const json = phase === 'diplomacy' ? agent.diplomacy(state, id, ctx) : agent.decide(state, id, ctx);
    parentPort.postMessage({ job, json });
  } catch (e) {
    parentPort.postMessage({ job, error: e?.stack || String(e) });
  }
});
