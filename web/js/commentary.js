// 解说字幕：看完整场回放的帧和事件，预先排好一条"解说时间线"，播放时按时间念出来。
// 只读回放，不改动比赛；同一场回放每次生成的解说都一样（模板按时间挑，不用随机数）。

const VENUE = { tank: '铁卫演武场', cycles: '星痕回廊', bomb: '矿坑爆破所', soccer: '傀儡球赛', planets: '浮空航线', snake: '灵蛇毒沼', crystal: '灵晶矿湾', relic: '遗迹迷雾', brawl: '毒沼乱斗' };

const pick = (list, seed) => list[Math.abs(Math.floor(seed * 7919 + list.length * 31)) % list.length];
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

const OPEN = [
  '欢迎来到{venue}！今天对阵的是{a}和{b}。',
  '{venue}的看台已经坐满，{a}对{b}，比赛开始！',
  '各位观众，{venue}，{a}迎战{b}，谁能笑到最后？',
];
const LEAD = ['{x}反超了！场上形势逆转！', '{x}把比分扳了过来，现在领先！', '风向变了，{x}抢到了主动权。'];
const BIG = ['{x}已经建立起明显优势。', '{x}正在压着对手打。', '{y}有点吃力了，必须想办法。'];
const COMEBACK = ['不可思议！{x}从劣势中追了回来！', '{x}完成逆转，这才是比赛！'];
const CLOSE_END = ['最后时刻，双方咬得很紧！', '比赛进入尾声，胜负还在一线之间。', '时间不多了，任何一个失误都可能决定结果。'];
const FAR_END = ['比赛接近尾声，{x}稳稳握着胜势。', '还剩最后一段时间，{y}需要奇迹。'];

// 每种模式的大场面：事件 → 解说（who/owner/target 是 0 或 1）
const EVENT_LINES = {
  tank: {
    explode: (ev, n) => ({ pri: 3, text: pick(['轰！{t}的坦克被击毁，{o}拿下这一局！', '{t}冒起黑烟，{o}一锤定音！'], ev.t), v: { t: n(ev.target), o: n(1 - ev.target) } }),
    hit: (ev, n, st) => {
      if (ev.self) return { pri: 2, text: '哎呀！{t}被自己的反弹子弹打中了！', v: { t: n(ev.target) } };
      const k = `hit${ev.owner}`;
      st[k] = (st.last === k && ev.t - st.lastT < 60) ? (st[k] || 1) + 1 : 1;
      st.last = k; st.lastT = ev.t;
      if (ev.bounced) return { pri: 2, text: pick(['漂亮的反弹球！{o}借墙命中{t}！', '{o}打出一记折射，角度刁钻！'], ev.t), v: { o: n(ev.owner), t: n(ev.target) } };
      if (st[k] === 3) return { pri: 2, text: '{o}连续三次命中，火力压制！', v: { o: n(ev.owner) } };
      return null;
    },
    pickup: (ev, n) => (ev.healed >= 20 ? { pri: 1, text: '{w}抢到补给，续上了血量。', v: { w: n(ev.who) } } : null),
  },
  soccer: {
    goal: (ev, n) => {
      const [a, b] = ev.score || [0, 0];
      const w = ev.team;
      const x = n(w);
      const mine = w === 0 ? a : b, theirs = w === 0 ? b : a;
      let text;
      if (ev.own) text = '乌龙球！皮球滚进了自家球门，{x}白捡一分，{a}比{b}。';
      else if (mine === theirs) text = '球进了！{x}扳平比分，{a}比{b}！';
      else if (mine === theirs + 1 && mine > 1) text = '球进了！{x}再次领先，{a}比{b}！';
      else text = pick(['球——进——了！{x}得分，{a}比{b}！', '一脚破门！{x}，{a}比{b}！'], ev.t);
      return { pri: 3, text, v: { x, a, b } };
    },
  },
  bomb: {
    death: (ev, n) => ({ pri: 3, text: pick(['{w}被炸飞了！矿坑里只剩一个人站着。', '轰隆一声，{w}倒在了爆炸里！'], ev.t), v: { w: n(ev.who) } }),
    powerup: (ev, n, st) => { st[ev.who] = (st[ev.who] || 0) + 1; return st[ev.who] === 4 ? { pri: 1, text: '{w}已经捡了四个强化，火力越来越猛。', v: { w: n(ev.who) } } : null; },
  },
  snake: {
    death: (ev, n) => ({ pri: 3, text: pick(['{w}一头撞了上去，比赛结束！', '{w}倒下了！长度停在 {len}。'], ev.t), v: { w: n(ev.who), len: Math.max(0, (ev.len || 0)) } }),
    eat: (ev, n, st) => {
      const mark = [10, 20, 30].find((m) => ev.len >= m && !st[`m${m}`]);
      if (!mark) return null;
      st[`m${mark}`] = 1;
      return { pri: 1, text: '{w}率先长到 {m} 节！', v: { w: n(ev.who), m: mark } };
    },
    hazard: (ev, n, st) => (st.hz++ ? null : { pri: 1, text: '毒沼开始收缩，活动空间越来越小了！' }),
  },
  cycles: {
    crash: (ev, n) => ({ pri: 3, text: pick(['{w}撞上光轨，出局！', '{w}没能躲开，光轨断了！'], ev.t), v: { w: n(ev.who) } }),
    jump: (ev, n, st) => { const k = `j${ev.who}`; st[k] = (st[k] || 0) + 1; return st[k] === 1 && ev.t > 30 ? { pri: 1, text: '{w}用掉了一次跃迁，越墙而过！', v: { w: n(ev.who) } } : null; },
  },
  planets: {
    capture: (ev, n) => (ev.prev === 0 || ev.prev === 1 ? { pri: 2, text: pick(['{w}从对手手里夺下一颗星球！', '{w}的舰队登陆成功，抢下了对方的据点！'], ev.t), v: { w: n(ev.who) } } : null),
    eliminated: (ev, n) => ({ pri: 3, text: '{w}失去了最后一颗星球，航线被彻底切断！', v: { w: n(ev.who) } }),
  },
  crystal: {
    crash: (ev, n) => (ev.owners && new Set(ev.owners).size > 1 ? { pri: 2, text: '两边的采集艇撞在一起，灵晶洒了一地！', v: {} } : null),
    outpost: (ev, n) => ({ pri: 2, text: '{w}在矿湾深处建起前哨站，运输线一下缩短了！', v: { w: n(ev.who) } }),
    tide: (ev, n, st) => { st.tide = (st.tide || 0) + 1; return st.tide === 1 ? { pri: 1, text: '第一波灵潮来了！矿脉重新涨满，谁先抢到新矿？', v: {} } : st.tide === 4 ? { pri: 1, text: '又一波灵潮，这可能是最后的机会了。', v: {} } : null; },
    eliminated: (ev, n) => ({ pri: 3, text: '{w}的船队全军覆没！', v: { w: n(ev.who) } }),
  },
  relic: {
    capture: (ev, n) => (ev.prev === 0 || ev.prev === 1 ? { pri: 2, text: pick(['{w}从雾里杀出，夺下一座遗迹！', '{w}趁对方不备，把符文碑抢了过来！'], ev.t), v: { w: n(ev.who) } } : null),
    kill: (ev, n, st) => { const k = `k${ev.who}`; st[k] = (st[k] || 0) + 1; return st[k] === 1 || st[k] % 4 === 0 ? { pri: 2, text: st[k] === 1 ? '{w}拿下第一个击倒！' : '{w}已经击倒对手 {c} 次了！', v: { w: n(ev.who), c: st[k] } } : null; },
    flare: (ev, n) => ({ pri: 2, text: pick(['{w}打出照明弹，整片废墟一览无余！', '照明弹升空！{w}要看清对手在哪了。'], ev.t), v: { w: n(ev.who) } }),
  },
  brawl: {
    death: (ev, n, st) => {
      st.deaths = (st.deaths || 0) + 1;
      const v = { w: n(ev.who), k: ev.by != null ? n(ev.by) : '', left: ev.left };
      if (ev.left === 1) return null; // 决出胜者那一下交给结算画面
      if (st.deaths === 1) return { pri: 2, text: ev.by != null ? '第一个出局的是{w}，{k}拿到了首杀！' : '{w}第一个倒下了，乱斗才刚开始！', v };
      if (ev.left === 2) return { pri: 2, text: '{w}出局！场上只剩最后两条蛇，巅峰对决！', v };
      return { pri: 2, text: ev.by != null ? '{w}被{k}逼死，还剩 {left} 条！' : '{w}{c}，还剩 {left} 条！', v: { ...v, c: ev.cause } };
    },
    hazard: (ev, n, st) => (st.hz++ ? (ev.inset === 6 ? { pri: 1, text: '毒雾已经压到了沼泽中心，活动空间所剩无几！', v: {} } : null) : { pri: 1, text: '毒雾开始收缩，四条蛇都得往中间挤了！', v: {} }),
  },
};

// 从 HUD 读出双方的"成绩"：优先用中间的比分，其次血条/占比，最后看谁还活着
function standing(hud) {
  const m = /(-?\d+(?:\.\d+)?)\s*:\s*(-?\d+(?:\.\d+)?)/.exec(hud.center || '');
  if (m) return [Number(m[1]), Number(m[2])];
  const p = hud.players;
  if (p.every((x) => x.bar != null)) return p.map((x) => x.bar * 100);
  return p.map((x) => (x.dead ? 0 : 1));
}

export function buildCommentary(replay, renderer) {
  const ps = replay.players || [];
  const n = (k) => ps[k]?.name || (k ? '右方' : '左方');
  const frames = replay.frames || [];
  const last = frames.length - 1;
  const rate = replay.tickRate || 10;
  const out = [];
  const push = (t, pri, text, v = {}) => out.push({ t, pri, text: fill(text, v) });
  const ffa = ps.length > 2;
  if (ffa) push(0, 2, '欢迎来到{venue}！{list}同场混战，只有一个能活着走出去！', { venue: VENUE[replay.mode] || '试炼场', list: ps.map((p) => p.name).join('、') });
  else push(0, 2, pick(OPEN, frames.length), { venue: VENUE[replay.mode] || '试炼场', a: n(0), b: n(1) });

  // 1. 事件
  const table = EVENT_LINES[replay.mode] || {};
  const st = { hz: 0 };
  const cool = {}; // 同一类事件的次要台词至少隔 6 秒
  for (const ev of replay.events || []) {
    const f = table[ev.type];
    if (!f) continue;
    const r = f(ev, n, st);
    if (!r) continue;
    if (r.pri < 3 && cool[ev.type] != null && ev.t - cool[ev.type] < rate * 6) continue;
    cool[ev.type] = ev.t;
    // 同一刻双方都出局：合成一句
    const prevLine = out[out.length - 1];
    if (r.pri === 3 && prevLine?.out && prevLine.t === ev.t && prevLine.who !== ev.who && (ev.type === 'death' || ev.type === 'crash' || ev.type === 'eliminated')) {
      prevLine.text = `同归于尽！${n(0)}和${n(1)}同时出局！`;
      continue;
    }
    push(ev.t, r.pri, r.text, r.v);
    if (r.pri === 3) Object.assign(out[out.length - 1], { out: true, who: ev.who ?? ev.target });
  }

  // 2. 局势：每秒取样一次，看领先易主、拉开差距、逆转、尾声
  if (!ffa && last > rate * 4 && renderer.hud) {
    let leader = -1, maxGap = [0, 0], bigSaid = -1, lastSay = -99;
    const step = rate;
    const scale = (a, b) => Math.max(1, Math.abs(a) + Math.abs(b));
    const warm = Math.max(rate * 5, Math.floor(last * 0.12)); // 开局的小波动不算
    for (let t = warm; t <= last; t += step) {
      let s;
      try { s = standing(renderer.hud(frames[t])); } catch { continue; }
      if (!s || s.length < 2 || s.some((x) => !Number.isFinite(x))) continue;
      const [a, b] = s;
      const gap = (a - b) / scale(a, b);
      const now = Math.abs(gap) < 0.04 ? -1 : gap > 0 ? 0 : 1;
      if (now >= 0) maxGap[now] = Math.max(maxGap[now], Math.abs(gap));
      if (now >= 0 && leader >= 0 && now !== leader && t - lastSay > rate * 4) {
        const wasFar = maxGap[leader] > 0.3;
        push(t, 2, pick(wasFar ? COMEBACK : LEAD, t), { x: n(now) });
        lastSay = t; bigSaid = -1; maxGap = [0, 0];
      } else if (now >= 0 && Math.abs(gap) > 0.35 && bigSaid !== now && t - lastSay > rate * 6) {
        push(t, 1, pick(BIG, t), { x: n(now), y: n(1 - now) });
        bigSaid = now; lastSay = t;
      }
      if (now >= 0) leader = now;
    }
    // 过半：前后 15 秒都没人说话时报一下局势
    const half = Math.floor(last / 2);
    if (last > rate * 40 && !out.some((x) => Math.abs(x.t - half) < rate * 15)) {
      try {
        const [a, b] = standing(renderer.hud(frames[half]));
        const gap = (a - b) / scale(a, b);
        const hud = renderer.hud(frames[half]);
        const score = /\d\s*:\s*\d/.test(hud.center || '') ? `，${hud.center.replace(/\s/g, '')}` : '';
        push(half, 1, Math.abs(gap) < 0.06 ? `比赛过半，双方势均力敌${score}。` : `比赛过半，{x}暂时领先${score}。`, { x: n(gap > 0 ? 0 : 1) });
      } catch { /* 读不出来就不说 */ }
    }
    // 尾声（只在满时长的比赛里说）
    const endT = Math.floor(last * 0.88);
    if (replay.result?.reason === 'timeout' || replay.result?.reason === 'draw') {
      try {
        const [a, b] = standing(renderer.hud(frames[endT]));
        const gap = (a - b) / scale(a, b);
        const x = gap >= 0 ? 0 : 1;
        push(endT, 2, Math.abs(gap) < 0.12 ? pick(CLOSE_END, endT) : pick(FAR_END, endT), { x: n(x), y: n(1 - x) });
      } catch { /* HUD 读不出来就不说 */ }
    }
  }
  out.sort((x, y) => x.t - y.t || y.pri - x.pri);
  return out;
}
