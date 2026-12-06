// 网页版比赛线程：跑一整场比赛。同步模拟期间每 200 毫秒报一次平安（postMessage 在循环里也能立刻发出），
// 父线程的看门狗据此判断是不是卡死了。
import { simulate } from '../server/simulate.js';
let last = 0;
globalThis.__beat = () => { const t = Date.now(); if (t - last > 200) { last = t; self.postMessage({ alive: 1 }); } };
self.onmessage = (e) => {
  try {
    const out = simulate(e.data);
    self.postMessage({ ok: true, ...out });
  } catch (err) {
    self.postMessage({ ok: false, error: String((err && err.stack) || err) });
  }
};
self.postMessage({ alive: 1 });
