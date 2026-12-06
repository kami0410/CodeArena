// 坦克对决：连续空间射击，子弹可反弹一次。
import { makeRng, clamp, num, r1, r3, angleDiff, normAngle, rectsOverlap, circleHitsRect, pointInRect } from './util.js';

const W = 1000, H = 640;
const R = 18;
const SPEED = 6.5, REVERSE = 0.6;
const TURN = 0.16, TURRET_TURN = 0.26;
const BOOST_MULT = 2.1, BOOST_TICKS = 10, BOOST_CD = 100;
const GUN_CD = 14;
const BULLET_SPEED = 20, BULLET_R = 4, BULLET_LIFE = 70, BULLET_BOUNCES = 1, DAMAGE = 18;
const PICKUP_HEAL = 25, PICKUP_RESPAWN = 200, PICKUP_R = 14, PICKUP_FIRST = 120;
const MAX_TICKS = 1800;

const RULES = {
  tankRadius: R, maxHp: 100, speed: SPEED, reverseFactor: REVERSE, turnRate: TURN, turretTurnRate: TURRET_TURN,
  boostMultiplier: BOOST_MULT, boostTicks: BOOST_TICKS, boostCooldown: BOOST_CD, gunCooldown: GUN_CD,
  bulletSpeed: BULLET_SPEED, bulletRadius: BULLET_R, bulletLife: BULLET_LIFE, bulletBounces: BULLET_BOUNCES,
  bulletDamage: DAMAGE, pickupHeal: PICKUP_HEAL, pickupRespawn: PICKUP_RESPAWN, pickupRadius: PICKUP_R,
};

function genWalls(rng) {
  const shapes = [[40, 150], [150, 40], [70, 70], [40, 100], [110, 40], [180, 30]];
  const walls = [];
  const pairs = rng.int(4, 6);
  let tries = 0;
  while (walls.length < pairs * 2 && tries < 600) {
    tries++;
    const [w, h] = rng.pick(shapes);
    const x = Math.round(rng.range(130, W / 2 + 40 - w));
    const y = Math.round(rng.range(40, H - 40 - h));
    const a = { x, y, w, h };
    const b = { x: W - x - w, y: H - y - h, w, h };
    if (circleHitsRect(80, H - 80, 140, a) || circleHitsRect(W - 80, 80, 140, a)) continue;
    if (circleHitsRect(80, H - 80, 140, b) || circleHitsRect(W - 80, 80, 140, b)) continue;
    if (circleHitsRect(W / 2, H / 2, 85, a)) continue;
    if (rectsOverlap(a, b, 46)) continue;
    if (walls.some((o) => rectsOverlap(o, a, 46) || rectsOverlap(o, b, 46))) continue;
    walls.push(a, b);
  }
  return walls;
}

function makeTank(id, x, y, angle) {
  return {
    id, x, y, angle, turret: angle, hp: 100, vx: 0, vy: 0, alive: true,
    gunCd: 30, boostCd: 0, boostLeft: 0,
    stats: { shots: 0, hits: 0, bounceHits: 0, damageDealt: 0, damageTaken: 0, selfHits: 0, pickups: 0, boosts: 0, deathTick: null, deathCause: null },
  };
}

function create(seed) {
  const rng = makeRng(seed);
  const walls = genWalls(rng);
  return {
    tick: 0, walls, events: [],
    tanks: [makeTank(0, 80, H - 80, -Math.PI / 4), makeTank(1, W - 80, 80, (Math.PI * 3) / 4)],
    bullets: [], nextBulletId: 1,
    pickup: null, pickupTimer: PICKUP_FIRST,
  };
}

function blocked(world, x, y) {
  if (x < 0 || x > W || y < 0 || y > H) return true;
  for (const w of world.walls) if (pointInRect(x, y, w)) return true;
  return false;
}

function resolveWalls(world, t) {
  for (const rc of world.walls) {
    const nx = clamp(t.x, rc.x, rc.x + rc.w), ny = clamp(t.y, rc.y, rc.y + rc.h);
    const dx = t.x - nx, dy = t.y - ny;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R * R) continue;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      t.x = nx + (dx / d) * R;
      t.y = ny + (dy / d) * R;
    } else {
      const l = t.x - rc.x, r = rc.x + rc.w - t.x, u = t.y - rc.y, b = rc.y + rc.h - t.y;
      const m = Math.min(l, r, u, b);
      if (m === l) t.x = rc.x - R; else if (m === r) t.x = rc.x + rc.w + R; else if (m === u) t.y = rc.y - R; else t.y = rc.y + rc.h + R;
    }
  }
  t.x = clamp(t.x, R, W - R);
  t.y = clamp(t.y, R, H - R);
}

function damage(world, target, amount, owner, x, y, bounced) {
  const ev = world.events;
  target.hp = Math.max(0, target.hp - amount);
  target.stats.damageTaken += amount;
  const shooter = world.tanks[owner];
  if (owner === target.id) target.stats.selfHits++;
  else {
    shooter.stats.hits++;
    shooter.stats.damageDealt += amount;
    if (bounced) shooter.stats.bounceHits++;
  }
  ev.push({ type: 'hit', x: r1(x), y: r1(y), target: target.id, owner, bounced: !!bounced, self: owner === target.id });
  if (target.hp <= 0 && target.alive) {
    target.alive = false;
    target.stats.deathTick = world.tick;
    target.stats.deathCause = owner === target.id ? '被自己的反弹子弹击毁' : bounced ? '被反弹子弹击毁' : '被直射击毁';
    ev.push({ type: 'explode', x: r1(target.x), y: r1(target.y), target: target.id });
  }
}

function step(world, actions) {
  world.tick++;
  const ev = world.events;

  for (const t of world.tanks) {
    if (!t.alive) { t.vx = t.vy = 0; continue; }
    const a = actions[t.id] && typeof actions[t.id] === 'object' ? actions[t.id] : {};
    const throttle = num(a.throttle, 0, -1, 1);
    const steer = num(a.steer, 0, -1, 1);
    t.angle = normAngle(t.angle + steer * TURN);
    if (typeof a.aim === 'number' && Number.isFinite(a.aim)) {
      const d = angleDiff(t.turret, a.aim);
      t.turret = normAngle(t.turret + clamp(d, -TURRET_TURN, TURRET_TURN));
    }
    if (a.boost === true && t.boostCd === 0) {
      t.boostLeft = BOOST_TICKS;
      t.boostCd = BOOST_CD;
      t.stats.boosts++;
      ev.push({ type: 'boost', who: t.id, x: r1(t.x), y: r1(t.y) });
    }
    const mult = t.boostLeft > 0 ? BOOST_MULT : 1;
    const speed = throttle * (throttle < 0 ? REVERSE : 1) * SPEED * mult;
    const ox = t.x, oy = t.y;
    t.x += Math.cos(t.angle) * speed;
    t.y += Math.sin(t.angle) * speed;
    resolveWalls(world, t);
    t.vx = t.x - ox;
    t.vy = t.y - oy;
    if (a.fire === true && t.gunCd === 0) {
      const bx = t.x + Math.cos(t.turret) * (R + 8);
      const by = t.y + Math.sin(t.turret) * (R + 8);
      if (!blocked(world, bx, by)) {
        world.bullets.push({
          id: world.nextBulletId++, owner: t.id, x: bx, y: by,
          vx: Math.cos(t.turret) * BULLET_SPEED, vy: Math.sin(t.turret) * BULLET_SPEED,
          bounces: BULLET_BOUNCES, bounced: false, life: BULLET_LIFE,
        });
        ev.push({ type: 'fire', who: t.id, x: r1(bx), y: r1(by), a: r3(t.turret) });
      }
      t.gunCd = GUN_CD;
      t.stats.shots++;
    }
    if (t.gunCd > 0) t.gunCd--;
    if (t.boostCd > 0) t.boostCd--;
    if (t.boostLeft > 0) t.boostLeft--;
  }

  // 坦克互相推开
  const [A, B] = world.tanks;
  if (A.alive && B.alive) {
    const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
    if (d < R * 2 && d > 1e-6) {
      const push = (R * 2 - d) / 2;
      A.x -= (dx / d) * push; A.y -= (dy / d) * push;
      B.x += (dx / d) * push; B.y += (dy / d) * push;
      resolveWalls(world, A); resolveWalls(world, B);
    }
  }

  // 子弹
  const SUB = 2;
  for (const b of world.bullets) {
    if (b.dead) continue;
    b.life--;
    if (b.life <= 0) { b.dead = true; ev.push({ type: 'fizzle', x: r1(b.x), y: r1(b.y) }); continue; }
    for (let s = 0; s < SUB && !b.dead; s++) {
      const nx = b.x + b.vx / SUB, ny = b.y + b.vy / SUB;
      if (blocked(world, nx, ny)) {
        if (b.bounces > 0) {
          let fx = blocked(world, nx, b.y), fy = blocked(world, b.x, ny);
          if (!fx && !fy) fx = fy = true;
          if (fx) b.vx = -b.vx;
          if (fy) b.vy = -b.vy;
          b.bounces--;
          b.bounced = true;
          ev.push({ type: 'bounce', x: r1(b.x), y: r1(b.y) });
        } else {
          b.dead = true;
          ev.push({ type: 'spark', x: r1(nx), y: r1(ny) });
        }
        break;
      }
      b.x = nx; b.y = ny;
      for (const t of world.tanks) {
        if (!t.alive) continue;
        if (t.id === b.owner && !b.bounced) continue;
        const dx = t.x - b.x, dy = t.y - b.y;
        if (dx * dx + dy * dy < (R + BULLET_R) ** 2) {
          b.dead = true;
          damage(world, t, DAMAGE, b.owner, b.x, b.y, b.bounced);
          break;
        }
      }
    }
  }
  // 子弹对撞抵消
  const live = world.bullets.filter((b) => !b.dead);
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const p = live[i], q = live[j];
      if (p.dead || q.dead || p.owner === q.owner) continue;
      if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 < 100) {
        p.dead = q.dead = true;
        ev.push({ type: 'clash', x: r1((p.x + q.x) / 2), y: r1((p.y + q.y) / 2) });
      }
    }
  }
  world.bullets = world.bullets.filter((b) => !b.dead);

  // 补给
  if (!world.pickup) {
    world.pickupTimer--;
    if (world.pickupTimer <= 0) {
      world.pickup = { x: W / 2, y: H / 2 };
      ev.push({ type: 'pickupSpawn', x: W / 2, y: H / 2 });
    }
  } else {
    for (const t of world.tanks) {
      if (!t.alive) continue;
      if ((t.x - world.pickup.x) ** 2 + (t.y - world.pickup.y) ** 2 < (R + PICKUP_R) ** 2) {
        const healed = Math.min(PICKUP_HEAL, 100 - t.hp);
        t.hp += healed;
        t.stats.pickups++;
        ev.push({ type: 'pickup', who: t.id, x: world.pickup.x, y: world.pickup.y, healed });
        world.pickup = null;
        world.pickupTimer = PICKUP_RESPAWN;
        break;
      }
    }
  }
}

function view(t) {
  return {
    x: r1(t.x), y: r1(t.y), angle: r3(t.angle), turret: r3(t.turret), hp: t.hp, alive: t.alive,
    vx: r1(t.vx), vy: r1(t.vy), gunCooldown: t.gunCd, boostCooldown: t.boostCd, boosting: t.boostLeft > 0,
  };
}

function observe(world, i) {
  return {
    tick: world.tick, maxTicks: MAX_TICKS,
    arena: { w: W, h: H },
    me: view(world.tanks[i]),
    enemy: view(world.tanks[1 - i]),
    bullets: world.bullets.map((b) => ({ x: r1(b.x), y: r1(b.y), vx: r1(b.vx), vy: r1(b.vy), mine: b.owner === i, bouncesLeft: b.bounces, life: b.life })),
    walls: world.walls,
    pickups: world.pickup ? [{ x: world.pickup.x, y: world.pickup.y }] : [],
    rules: RULES,
  };
}

function isOver(world) {
  return world.tick >= MAX_TICKS || world.tanks.some((t) => !t.alive);
}

function result(world) {
  const [a, b] = world.tanks;
  let winner = -1, reason = 'draw';
  if (!a.alive && !b.alive) reason = 'draw';
  else if (!a.alive) { winner = 1; reason = 'ko'; }
  else if (!b.alive) { winner = 0; reason = 'ko'; }
  else if (a.hp !== b.hp) { winner = a.hp > b.hp ? 0 : 1; reason = 'timeout'; }
  return { winner, reason, ticks: world.tick, scores: [a.hp, b.hp], stats: world.tanks.map((t) => ({ ...t.stats, hp: t.hp })) };
}

function snapshot(world) {
  return {
    t: world.tick,
    k: world.tanks.map((t) => [r1(t.x), r1(t.y), r3(t.angle), r3(t.turret), t.hp, t.boostLeft > 0 ? 1 : 0, t.alive ? 1 : 0, t.gunCd]),
    b: world.bullets.map((b) => [r1(b.x), r1(b.y), b.owner, b.bounced ? 1 : 0, b.id]),
    p: world.pickup ? 1 : 0,
  };
}

function header(world) {
  return { w: W, h: H, walls: world.walls, pickup: { x: W / 2, y: H / 2 }, maxHp: 100 };
}

function report(res, i) {
  const s = res.stats[i], o = res.stats[1 - i];
  const rate = s.shots ? Math.round((s.hits / s.shots) * 100) : 0;
  const parts = [];
  parts.push(`开火 ${s.shots} 次，命中 ${s.hits} 次（${rate}%），其中反弹命中 ${s.bounceHits} 次`);
  parts.push(`造成伤害 ${s.damageDealt}，承受伤害 ${s.damageTaken}，剩余血量 ${s.hp}`);
  if (s.selfHits) parts.push(`被自己的反弹子弹打中 ${s.selfHits} 次`);
  if (s.pickups) parts.push(`吃到补给 ${s.pickups} 次`);
  if (s.boosts) parts.push(`冲刺 ${s.boosts} 次`);
  if (s.deathCause) parts.push(`第 ${s.deathTick} tick ${s.deathCause}`);
  if (o.deathCause) parts.push(`对手第 ${o.deathTick} tick ${o.deathCause}`);
  parts.push(`对手开火 ${o.shots} 次命中 ${o.hits} 次`);
  return parts.join('；');
}

const docs = `## 坦克对决 规则
- 场地 1000×640，原点在左上角，x 向右、y 向下。四周是边界墙，场内有若干矩形障碍（关于场地中心对称）。
- 每秒 20 tick，比赛最长 1800 tick（90 秒）。一方血量归零即输；时间到时血量高者胜，相同为平局。
- 坦克是半径 18 的圆，血量 100。前进速度最高 6.5/tick，倒车为 60%。车身每 tick 最多转 0.16 弧度；炮塔独立于车身，每 tick 最多转 0.26 弧度。
- 开火：沿炮塔方向发射子弹，冷却 14 tick。子弹速度 20/tick，伤害 18，存活 70 tick；第一次碰墙会反弹，第二次碰墙消失。
- 反弹过的子弹也能打中自己；没反弹过的子弹不会打中自己。双方子弹相撞（距离 < 10）会互相抵消。
- 冲刺 boost：接下来 10 tick 速度 ×2.1，冷却 100 tick。
- 第 120 tick 起，场地正中 (500, 320) 出现补给包，坦克碰到（圆心距 < 32）回复 25 血（上限 100），被吃后 200 tick 再刷新。
- 角度用弧度：0 指向右（x 正方向），π/2 指向下（y 正方向），与 Math.atan2(dy, dx) 一致。正的 steer 让车身顺时针（屏幕上）转。
- 出生点：一方在 (80, 560)，另一方在 (920, 80)。

## state 结构（每 tick 传给 act）
{
  tick, maxTicks,
  arena: { w: 1000, h: 640 },
  me:    { x, y, angle, turret, hp, alive, vx, vy, gunCooldown, boostCooldown, boosting },
  enemy: { 同上 },
  bullets: [ { x, y, vx, vy, mine, bouncesLeft, life } ],  // vx/vy 单位是 每 tick 的位移；mine 表示是不是你的子弹
  walls:   [ { x, y, w, h } ],                              // 左上角 + 宽高，不含四周边界
  pickups: [ { x, y } ],                                    // 目前存在的补给包（0 或 1 个）
  rules:   { 上面所有常数，如 bulletSpeed、gunCooldown、tankRadius 等 }
}
gunCooldown 为 0 时才能真正开火。

## 返回的动作
{
  throttle: -1..1,     // 油门，负数倒车
  steer:    -1..1,     // 车身转向
  aim:      弧度,       // 炮塔目标朝向（绝对角度），炮塔会以最大转速转过去；不填则炮塔不动
  fire:     true/false,
  boost:    true/false
}

## 最简单的例子
function act(state, memory) {
  const me = state.me, e = state.enemy;
  const toEnemy = Math.atan2(e.y - me.y, e.x - me.x);
  let d = toEnemy - me.angle;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return { throttle: 0.8, steer: Math.max(-1, Math.min(1, d * 3)), aim: toEnemy, fire: true };
}`;

export default {
  id: 'tank',
  name: '坦克对决',
  tagline: '反弹弹道 · 走位与预判',
  description: '两辆坦克在障碍场里对射。子弹能反弹一次，反弹后连自己都打。中央补给包是翻盘点。',
  tickRate: 20,
  maxTicks: MAX_TICKS,
  create, step, observe, isOver, result, snapshot, header, report, docs,
};
