// 机甲足球：每方控制 2 台机甲，先进 5 球或 2 分钟后比分高者胜。
// 对第二支队伍，观察和动作都做了左右镜像：每个程序都"从左往右进攻"。
import { makeRng, clamp, num, r1, r3 } from './util.js';

const W = 1000, H = 600, GOAL_TOP = 210, GOAL_BOT = 390, GOAL_DEPTH = 36;
const PR = 16, BR = 9;
const PSPEED = 5.5, ACCEL = 0.35;
const DASH_MULT = 1.7, DASH_TICKS = 10, DASH_CD = 90;
const KICK_REACH = PR + BR + 6, KICK_POWER = 19, KICK_CD = 8;
const BALL_FRICTION = 0.986, BALL_MAX = 24, WALL_BOUNCE = 0.82;
const MAX_TICKS = 2400, WIN_GOALS = 5, GOAL_PAUSE = 45, KICKOFF_PAUSE = 20;

const RULES = {
  playerRadius: PR, ballRadius: BR, playerSpeed: PSPEED, accel: ACCEL, dashMultiplier: DASH_MULT, dashTicks: DASH_TICKS,
  dashCooldown: DASH_CD, kickReach: KICK_REACH, kickPower: KICK_POWER, kickCooldown: KICK_CD, ballFriction: BALL_FRICTION,
  ballMaxSpeed: BALL_MAX, wallBounce: WALL_BOUNCE, winGoals: WIN_GOALS,
};

const KICKOFF = [[380, 300], [190, 300]];

function mkPlayer(team, slot) {
  return { team, slot, x: 0, y: 0, vx: 0, vy: 0, kickCd: 0, dashCd: 0, dashLeft: 0 };
}

function resetPositions(world) {
  const rng = world.rng;
  for (const p of world.players) {
    const [kx, ky] = KICKOFF[p.slot];
    p.x = p.team === 0 ? kx : W - kx;
    p.y = (p.team === 0 ? ky : H - ky) + rng.range(-40, 40);
    p.vx = p.vy = 0;
    p.dashLeft = 0;
  }
  // 开球时球有一个小的随机初速度，打破完全对称
  const a = rng.range(0, Math.PI * 2);
  world.ball = { x: W / 2, y: H / 2, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3 };
}

function create(seed) {
  const world = {
    rng: makeRng(seed),
    tick: 0, events: [], score: [0, 0], paused: KICKOFF_PAUSE, lastTouch: -1,
    players: [mkPlayer(0, 0), mkPlayer(0, 1), mkPlayer(1, 0), mkPlayer(1, 1)],
    ball: null,
    stats: [0, 1].map(() => ({ goals: 0, kicks: 0, shotsOnTarget: 0, ownGoals: 0, possession: 0, dashes: 0 })),
  };
  resetPositions(world);
  return world;
}

function onTarget(ball, team) {
  // 沿当前速度直线推演，看会不会进入对方球门口
  const goalX = team === 0 ? W : 0;
  if ((team === 0 && ball.vx <= 0.5) || (team === 1 && ball.vx >= -0.5)) return false;
  const t = (goalX - ball.x) / ball.vx;
  const y = ball.y + ball.vy * t;
  return y > GOAL_TOP && y < GOAL_BOT;
}

function step(world, actions) {
  world.tick++;
  const ev = world.events;
  const ball = world.ball;

  if (world.paused > 0) {
    world.paused--;
    return;
  }

  const kicks = [];
  for (let team = 0; team < 2; team++) {
    const raw = Array.isArray(actions[team]) ? actions[team] : [];
    for (let slot = 0; slot < 2; slot++) {
      const p = world.players[team * 2 + slot];
      const a = raw[slot] && typeof raw[slot] === 'object' ? raw[slot] : {};
      const mv = a.move && typeof a.move === 'object' ? a.move : {};
      let mx = num(mv.x, 0, -1e6, 1e6), my = num(mv.y, 0, -1e6, 1e6);
      if (team === 1) mx = -mx;
      const len = Math.hypot(mx, my);
      if (len > 1) { mx /= len; my /= len; }
      if (a.dash === true && p.dashCd === 0) {
        p.dashLeft = DASH_TICKS;
        p.dashCd = DASH_CD;
        world.stats[team].dashes++;
        ev.push({ type: 'dash', who: team * 2 + slot, x: r1(p.x), y: r1(p.y) });
      }
      const sp = PSPEED * (p.dashLeft > 0 ? DASH_MULT : 1);
      p.vx += (mx * sp - p.vx) * ACCEL;
      p.vy += (my * sp - p.vy) * ACCEL;
      p.x = clamp(p.x + p.vx, PR, W - PR);
      p.y = clamp(p.y + p.vy, PR, H - PR);

      if (p.kickCd > 0) p.kickCd--;
      if (p.dashCd > 0) p.dashCd--;
      if (p.dashLeft > 0) p.dashLeft--;

      // 先收集踢球请求，所有人移动完再统一结算，避免先手/后手不公平
      if (a.kick !== undefined && a.kick !== null && a.kick !== false && p.kickCd === 0) {
        let angle, power = 1;
        if (a.kick === true) angle = null;
        else if (typeof a.kick === 'number') angle = a.kick;
        else if (typeof a.kick === 'object') { angle = a.kick.angle; power = num(a.kick.power, 1, 0.15, 1); }
        if (angle === null || (typeof angle === 'number' && Number.isFinite(angle))) {
          if (team === 1 && angle !== null) angle = Math.PI - angle;
          kicks.push({ p, who: team * 2 + slot, angle, power });
        }
      }
    }
  }

  // 结算踢球：够得着的人里离球最近的踢到；几乎同时够到的两人合力
  const valid = kicks
    .map((k) => ({ ...k, d: Math.hypot(ball.x - k.p.x, ball.y - k.p.y) }))
    .filter((k) => k.d <= KICK_REACH)
    .sort((x, y) => x.d - y.d);
  if (valid.length) {
    const used = valid.filter((k) => k.d - valid[0].d < 1.5);
    let vx = 0, vy = 0;
    for (const k of used) {
      const ang = k.angle === null ? Math.atan2(H / 2 - ball.y, (k.p.team === 0 ? W : 0) - ball.x) : k.angle;
      vx += Math.cos(ang) * KICK_POWER * k.power + k.p.vx * 0.3;
      vy += Math.sin(ang) * KICK_POWER * k.power + k.p.vy * 0.3;
      k.p.kickCd = KICK_CD;
      world.stats[k.p.team].kicks++;
    }
    ball.vx = vx / used.length;
    ball.vy = vy / used.length;
    if (used.length > 1) {
      // 争抢：球被挤得随机弹开
      const a = world.rng.range(0, Math.PI * 2);
      ball.vx += Math.cos(a) * 9;
      ball.vy += Math.sin(a) * 9;
    }
    const k0 = used[0];
    world.lastTouch = used.length > 1 && used.some((k) => k.p.team !== k0.p.team) ? -1 : k0.p.team;
    const shot = world.lastTouch >= 0 && onTarget(ball, world.lastTouch);
    if (shot) world.stats[world.lastTouch].shotsOnTarget++;
    ev.push({ type: 'kick', who: k0.who, x: r1(ball.x), y: r1(ball.y), power: r3(k0.power), shot, contested: used.length > 1 });
  }

  // 机甲之间推开
  const ps = world.players;
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d < PR * 2 && d > 1e-6) {
        const push = (PR * 2 - d) / 2;
        a.x -= (dx / d) * push; a.y -= (dy / d) * push;
        b.x += (dx / d) * push; b.y += (dy / d) * push;
        if (a.team !== b.team && Math.hypot(a.vx - b.vx, a.vy - b.vy) > 6) ev.push({ type: 'bump', x: r1((a.x + b.x) / 2), y: r1((a.y + b.y) / 2) });
      }
    }
  }

  // 球与机甲碰撞（带球）
  for (const p of ps) {
    const dx = ball.x - p.x, dy = ball.y - p.y, d = Math.hypot(dx, dy);
    if (d < PR + BR && d > 1e-6) {
      const nx = dx / d, ny = dy / d;
      ball.x = p.x + nx * (PR + BR);
      ball.y = p.y + ny * (PR + BR);
      const vn = (p.vx - ball.vx) * nx + (p.vy - ball.vy) * ny;
      if (vn > 0) { ball.vx += nx * vn * 1.2; ball.vy += ny * vn * 1.2; }
      world.lastTouch = p.team;
    }
  }

  // 球运动
  const sp = Math.hypot(ball.vx, ball.vy);
  if (sp > BALL_MAX) { ball.vx *= BALL_MAX / sp; ball.vy *= BALL_MAX / sp; }
  ball.x += ball.vx;
  ball.y += ball.vy;
  ball.vx *= BALL_FRICTION;
  ball.vy *= BALL_FRICTION;
  if (ball.y < BR) { ball.y = BR; ball.vy = Math.abs(ball.vy) * WALL_BOUNCE; ev.push({ type: 'wall', x: r1(ball.x), y: r1(ball.y) }); }
  if (ball.y > H - BR) { ball.y = H - BR; ball.vy = -Math.abs(ball.vy) * WALL_BOUNCE; ev.push({ type: 'wall', x: r1(ball.x), y: r1(ball.y) }); }
  const inMouth = ball.y > GOAL_TOP + BR * 0.5 && ball.y < GOAL_BOT - BR * 0.5;
  let scored = -1;
  if (ball.x < BR) {
    if (inMouth) { if (ball.x < -BR) scored = 1; }
    else { ball.x = BR; ball.vx = Math.abs(ball.vx) * WALL_BOUNCE; ev.push({ type: 'wall', x: r1(ball.x), y: r1(ball.y) }); }
  }
  if (ball.x > W - BR) {
    if (inMouth) { if (ball.x > W + BR) scored = 0; }
    else { ball.x = W - BR; ball.vx = -Math.abs(ball.vx) * WALL_BOUNCE; ev.push({ type: 'wall', x: r1(ball.x), y: r1(ball.y) }); }
  }
  // 球在门内时限制在网里
  if (ball.x < 0 || ball.x > W) ball.y = clamp(ball.y, GOAL_TOP + BR, GOAL_BOT - BR);

  // 控球率：离球最近的机甲所属队
  let best = Infinity, bestTeam = 0;
  for (const p of ps) { const d = Math.hypot(ball.x - p.x, ball.y - p.y); if (d < best) { best = d; bestTeam = p.team; } }
  world.stats[bestTeam].possession++;

  if (scored >= 0) {
    world.score[scored]++;
    world.stats[scored].goals++;
    const own = world.lastTouch !== scored && world.lastTouch !== -1;
    if (own) world.stats[1 - scored].ownGoals++;
    ev.push({ type: 'goal', team: scored, x: r1(ball.x), y: r1(ball.y), own, score: [...world.score] });
    resetPositions(world);
    world.paused = GOAL_PAUSE;
    world.lastTouch = -1;
  }
}

function observe(world, team) {
  const m = team === 1;
  const fx = (x) => (m ? W - x : x);
  const fv = (v) => (m ? -v : v);
  const pv = (p) => ({ x: r1(fx(p.x)), y: r1(p.y), vx: r1(fv(p.vx)), vy: r1(p.vy) });
  const mine = world.players.filter((p) => p.team === team);
  const theirs = world.players.filter((p) => p.team !== team);
  return {
    tick: world.tick, maxTicks: MAX_TICKS, paused: world.paused,
    field: { w: W, h: H, goalTop: GOAL_TOP, goalBottom: GOAL_BOT },
    ball: { x: r1(fx(world.ball.x)), y: r1(world.ball.y), vx: r1(fv(world.ball.vx)), vy: r1(world.ball.vy) },
    me: mine.map((p) => ({ ...pv(p), kickCooldown: p.kickCd, dashCooldown: p.dashCd, dashing: p.dashLeft > 0 })),
    enemy: theirs.map(pv),
    score: { me: world.score[team], enemy: world.score[1 - team] },
    rules: RULES,
  };
}

function isOver(world) {
  return world.tick >= MAX_TICKS || world.score.some((s) => s >= WIN_GOALS);
}

function result(world) {
  const [a, b] = world.score;
  const winner = a === b ? -1 : a > b ? 0 : 1;
  const reason = a === b ? 'draw' : a >= WIN_GOALS || b >= WIN_GOALS ? 'ko' : 'timeout';
  return { winner, reason, ticks: world.tick, scores: [a, b], stats: world.stats.map((s) => ({ ...s })) };
}

function snapshot(world) {
  return {
    t: world.tick,
    ba: [r1(world.ball.x), r1(world.ball.y)],
    p: world.players.map((p) => [r1(p.x), r1(p.y), p.dashLeft > 0 ? 1 : 0, r1(p.vx), r1(p.vy)]),
    s: [...world.score],
    z: world.paused,
  };
}

function header() {
  return { w: W, h: H, goalTop: GOAL_TOP, goalBottom: GOAL_BOT, goalDepth: GOAL_DEPTH, pr: PR, br: BR };
}

function report(res, i) {
  const s = res.stats[i], o = res.stats[1 - i];
  const total = s.possession + o.possession || 1;
  const parts = [`比分 ${res.scores[i]}:${res.scores[1 - i]}`, `踢球 ${s.kicks} 次，射正 ${s.shotsOnTarget} 次`, `控球率 ${Math.round((s.possession / total) * 100)}%`];
  if (s.ownGoals) parts.push(`乌龙球 ${s.ownGoals} 个`);
  parts.push(`对手射正 ${o.shotsOnTarget} 次`);
  return parts.join('；');
}

const docs = `## 机甲足球 规则
- 球场 1000×600，原点左上角，x 向右、y 向下。你控制 2 台机甲，对手也是 2 台。
- 无论你实际在哪一边，你看到的数据都已经换算成"你向右进攻"：你要把球打进 x=1000 那边的球门，守住 x=0 这边的球门。你返回的动作也按这个视角理解。
- 球门口在 y=210..390 之间。球心越过球门线（x<-9 或 x>1009）即进球。球碰到其他边界会以 0.82 的系数反弹。
- 每秒 20 tick，比赛最长 2400 tick（2 分钟）。先进 5 球者直接获胜；时间到比分高者胜，相同为平局。进球后双方回到开球位置，暂停 45 tick（paused > 0 期间动作无效）。开场也有 20 tick 暂停。
- 机甲半径 16，最高速度 5.5/tick，有惯性：每 tick 速度向目标速度靠近 35%。冲刺 dash：10 tick 内速度 ×1.7，冷却 90 tick。
- 球半径 9，每 tick 速度乘 0.986，最高 24/tick。机甲撞到球会把球推走（可以带球）。
- 踢球：机甲中心到球心距离 ≤ 31 且踢球冷却为 0 时有效，球获得 19×power 的速度（再加上机甲 30% 的速度），冷却 8 tick。
- 开球位置：你的 0 号机甲在 (380, 300)，1 号在 (190, 300)；球在 (500, 300)。

## state 结构
{
  tick, maxTicks, paused,
  field: { w: 1000, h: 600, goalTop: 210, goalBottom: 390 },
  ball:  { x, y, vx, vy },
  me:    [ { x, y, vx, vy, kickCooldown, dashCooldown, dashing }, { ...1 号机甲 } ],
  enemy: [ { x, y, vx, vy }, { x, y, vx, vy } ],
  score: { me, enemy },
  rules: { playerRadius, ballRadius, playerSpeed, kickReach, kickPower, ... }
}

## 返回的动作
返回一个长度为 2 的数组，分别控制 0 号和 1 号机甲：
[
  { move: { x: -1..1, y: -1..1 }, kick: 角度 | { angle, power: 0.15..1 } | true, dash: true/false },
  { ... }
]
- move 是期望移动方向（长度超过 1 会被归一化），{x:0,y:0} 表示刹车。
- kick 填弧度角度表示往那个方向全力踢；填 { angle, power } 可以控制力度；填 true 表示朝对方球门中心全力踢；不填就不踢。

## 最简单的例子
function act(state, memory) {
  const b = state.ball;
  return state.me.map(p => {
    const dx = b.x - p.x, dy = b.y - p.y;
    return { move: { x: dx, y: dy }, kick: Math.atan2(300 - b.y, 1000 - b.x) };
  });
}`;

export default {
  id: 'soccer',
  name: '机甲足球',
  tagline: '2v2 配合 · 物理与站位',
  description: '每个程序指挥两台机甲踢球。要算球的反弹和惯性，还要分工：谁去抢球、谁守门。',
  tickRate: 20,
  maxTicks: MAX_TICKS,
  create, step, observe, isOver, result, snapshot, header, report, docs,
};
