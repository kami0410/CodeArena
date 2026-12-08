// 规则型城主放到后台线程里想，主线程只管收发和网页：
// 以前皇上在主线程上同步思考，全是电脑的年份一口气算到底（或者算到下一个真人回合），中间整个服务器（连带角斗场）一个请求都回不了，
// 网页上的进度、地图、编年史全卡住不动。现在每位城主一个任务，同一年的几位城主在不同线程里同时想。
// CITYSTATE_BOT_WORKERS=0 关掉线程，回到主线程计算（每位城主之间让出一次事件循环）。
import { Worker } from 'node:worker_threads';
import os from 'node:os';
import { BOTS } from '../engine/steward.js';
import { wrapAgent } from '../engine/persona.js';

const env = process.env.CITYSTATE_BOT_WORKERS;
const cores = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
const SIZE = env != null && env !== '' ? Math.max(0, Math.min(16, Number(env) || 0)) : Math.max(1, Math.min(6, cores - 1));

const workers = []; // { w, busy: Map(job -> { resolve, reject }) }
const queue = [];
let nextJob = 0;
let broken = false; // 线程起不来（打包环境等），以后都在主线程算

function spawn() {
  const w = new Worker(new URL('./bot-worker.js', import.meta.url));
  const slot = { w, busy: new Map() };
  w.on('message', ({ job, json, error }) => {
    const p = slot.busy.get(job);
    if (!p) return;
    slot.busy.delete(job);
    if (error) p.reject(new Error(error)); else p.resolve(json);
    pump();
  });
  const die = (err) => {
    const i = workers.indexOf(slot);
    if (i >= 0) workers.splice(i, 1);
    for (const p of slot.busy.values()) p.reject(err);
    slot.busy.clear();
    pump();
  };
  w.on('error', (e) => { broken = true; die(e); });
  w.on('exit', (code) => die(new Error(`城主线程退出（${code}）`)));
  w.unref();
  workers.push(slot);
  return slot;
}

function pump() {
  while (queue.length) {
    let slot = workers.find((s) => s.busy.size === 0);
    if (!slot && workers.length < SIZE && !broken) {
      try { slot = spawn(); } catch { broken = true; }
    }
    if (!slot) break;
    const t = queue.shift();
    slot.busy.set(t.msg.job, t);
    slot.w.ref(); // 有活在算时别让进程提前退出
    slot.w.postMessage(t.msg);
  }
  for (const s of workers) if (!s.busy.size) s.w.unref();
}

const wrapped = new Map();
function inline({ bot, persona, phase, state, id, ctx }) {
  let agent = BOTS[bot].agent;
  if (persona) {
    const key = `${bot}|${persona.p}|${persona.c}`;
    agent = wrapped.get(key) || wrapped.set(key, wrapAgent(agent, persona, bot)).get(key);
  }
  return phase === 'diplomacy' ? agent.diplomacy(state, id, ctx) : agent.decide(state, id, ctx);
}

// 让一位规则型城主想一次。返回它的原始指令（和直接调 agent 一样）
export async function botThink({ bot, persona, phase, state, id, ctx }) {
  const msg = { bot, persona: persona || null, phase, state, id, ctx };
  if (SIZE > 0 && !broken) {
    try {
      return await new Promise((resolve, reject) => {
        queue.push({ msg: { ...msg, job: ++nextJob }, resolve, reject });
        pump();
      });
    } catch (e) {
      if (!broken && !/城主线程退出/.test(e.message)) throw e; // 城主自己出错照旧抛出
    }
  }
  await new Promise((r) => setImmediate(r)); // 主线程算：先让网页请求、进度推送插个队
  return inline(msg);
}
