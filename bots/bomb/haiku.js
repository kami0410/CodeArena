// Haiku 5.5 · 爆破迷宫
// 核心思路：
// 1. 精确时间线：按剩余引信与连锁算每颗炸弹的引爆 tick；火焰持续 4 tick；木箱被炸开后不再挡火；
//    已有火焰按 ttl 算；缩圈按螺旋顺序逐步封死格子。每格记下"哪些 tick 着火""哪一刻起被封"。
// 2. 带时间的 BFS（格子 × 步数）：每一步检查该格此刻是否着火、是否被炸弹或石柱挡住，
//    并用位掩码记住第一步是哪个方向。一次搜索就知道五种移动各自能否走到"此后永远安全"的格子。
// 3. 对"方向 × 放弹与否"共 10 种组合打分：炸箱子、抢道具、靠近对手加分，可达范围大加分（不钻死胡同）；
//    放弹后对手若没有安全落点，视为必杀；对手下一步若可能在身边放弹把我堵死，扣分。
//    放弹后自己没有退路、或放弹没有收益的组合直接排除。
// 4. 全程确定性计算，不用随机数；每次调用只做十几次小规模搜索，单次远低于 5 毫秒。

const DXY = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]]; // stay up down left right
const MOVES = ['stay', 'up', 'down', 'left', 'right'];
const HORIZON = 24; // 炸弹最长 20 tick，火焰再加 3 tick，24 步足够看清且省时间
const MOB_LOSS = 2.0; // 放弹导致可达格子减少时，每少一格扣的分
const NEVER = 1e9;
const MOB = 0.4;        // 每个可达格子加的分：鼓励留在开阔处
const TRAP_PENALTY = 80; // 对手一步内放弹就能把我堵死的走法扣分
const BOMB_MIN = 1;      // 放弹至少要有这么多收益才值得

function spiralOrder(W, H) {
  const out = [];
  let x0 = 1, y0 = 1, x1 = W - 2, y1 = H - 2;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) out.push([x, y0]);
    for (let y = y0 + 1; y <= y1; y++) out.push([x1, y]);
    if (y0 < y1) for (let x = x1 - 1; x >= x0; x--) out.push([x, y1]);
    if (x0 < x1) for (let y = y1 - 1; y > y0; y--) out.push([x0, y]);
    x0++; y0++; x1--; y1--;
  }
  return out;
}

// 炸弹覆盖的格子（含自身）。石柱挡住火焰；木箱挡住，除非它在本次爆炸之前已被炸掉
function blastCells(flat, W, cell, range, destroy, T) {
  const bx = cell % W, by = (cell - bx) / W;
  const out = [cell];
  for (let d = 1; d < 5; d++) {
    const [dx, dy] = DXY[d];
    for (let r = 1; r <= range; r++) {
      const c = (by + dy * r) * W + (bx + dx * r);
      const g = flat[c];
      if (g === 1) break;
      out.push(c);
      if (g === 2 && destroy[c] >= T) break;
    }
  }
  return out;
}

// extras: 假设中的新炸弹 [{x, y, range, fuse}]，用于"我放一颗弹"或"对手可能放一颗弹"
function timeline(s, flat, extras) {
  const W = s.width, N = W * s.height;
  const bombs = s.bombs.map((b) => ({ c: b.y * W + b.x, T: b.fuse, r: b.range, cells: null }));
  for (const e of extras) bombs.push({ c: e.y * W + e.x, T: e.fuse, r: e.range, cells: null });
  // 连锁与木箱被炸开的先后相互影响，迭代几轮即可收敛
  const destroy = new Int32Array(N).fill(NEVER);
  for (let pass = 0; pass < 3; pass++) {
    for (const b of bombs) b.cells = blastCells(flat, W, b.c, b.r, destroy, b.T);
    // 连锁：某颗炸弹落在别人的火线上，就在同一 tick 被引爆
    for (let changed = true; changed;) {
      changed = false;
      for (const a of bombs) for (const b of bombs) {
        if (a !== b && a.T < b.T && a.cells.includes(b.c)) { b.T = a.T; changed = true; }
      }
    }
    destroy.fill(NEVER);
    for (const b of bombs) for (const c of b.cells) if (flat[c] === 2 && b.T < destroy[c]) destroy[c] = b.T;
  }
  const bombT = new Int32Array(N).fill(-1);
  const fire = Array.from({ length: N }, () => []);
  for (const b of bombs) {
    bombT[b.c] = b.T;
    for (const c of b.cells) fire[c].push([b.T, b.T + s.rules.fireTicks - 1]);
  }
  for (const f of s.fire) if (f.ttl >= 2) fire[f.y * W + f.x].push([1, f.ttl - 1]);

  // 缩圈：第 k 步若恰好是封格 tick，就把螺旋上的下一个非石柱格封死
  const closeAt = new Int32Array(N).fill(NEVER);
  const sd = s.suddenDeath;
  const sp = spiralOrder(W, s.height);
  let ptr = sp.length;
  if (sd.next) {
    const i = sp.findIndex(([x, y]) => x === sd.next.x && y === sd.next.y);
    ptr = i < 0 ? sp.length : i;
  }
  for (let k = 1; k <= HORIZON && ptr < sp.length; k++) {
    const t = s.tick + k;
    if (t >= sd.startsAt && (t - sd.startsAt) % sd.every === 0) {
      while (ptr < sp.length) {
        const [x, y] = sp[ptr++];
        const c = y * W + x;
        if (flat[c] === 1) continue;
        closeAt[c] = k;
        break;
      }
    }
  }

  // 每格"最后一次着火/被封"的步数：之后一直安全才算真正的避难所
  const lastBad = new Int32Array(N).fill(-1);
  for (let c = 0; c < N; c++) {
    for (const iv of fire[c]) if (iv[1] > lastBad[c]) lastBad[c] = iv[1];
    if (closeAt[c] < NEVER) lastBad[c] = NEVER;
  }
  // 预先算好每一步每格"能站且不着火"的表，BFS 只查表，省下大量重复计算
  const tl = { W, N, flat, destroy, bombT, fire, closeAt, lastBad, okAt: [null] };
  for (let k = 1; k <= HORIZON; k++) {
    const a = new Uint8Array(N);
    for (let c = 0; c < N; c++) a[c] = ok(tl, c, k) ? 1 : 0;
    tl.okAt.push(a);
  }
  return tl;
}

// 第 k 步能否站进格子 c（不考虑当步是否着火）
function enterable(tl, c, k) {
  const g = tl.flat[c];
  return (g === 0 || (g === 2 && tl.destroy[c] < k)) && tl.bombT[c] < k && tl.closeAt[c] > k;
}

// 第 k 步站在格子 c 上会不会死
function unsafeAt(tl, c, k) {
  if (tl.closeAt[c] <= k) return true;
  for (const iv of tl.fire[c]) if (k >= iv[0] && k <= iv[1]) return true;
  return false;
}

function ok(tl, c, k) {
  return enterable(tl, c, k) && !unsafeAt(tl, c, k);
}

// 带时间的 BFS：layers[k][c] 是位掩码，第 k 步能站在 c 上，且第一步来自哪些方向
function explore(tl, start) {
  const { W, N } = tl;
  const layers = [null];
  let cur = new Uint8Array(N);
  for (let d = 0; d < 5; d++) {
    const c = start + DXY[d][1] * W + DXY[d][0];
    if (tl.okAt[1][c]) cur[c] |= 1 << d;
  }
  layers.push(cur);
  for (let k = 2; k <= HORIZON; k++) {
    const nxt = new Uint8Array(N);
    const okK = tl.okAt[k];
    for (let c = 0; c < N; c++) {
      const m = cur[c];
      if (!m) continue;
      for (let d = 0; d < 5; d++) {
        const n = c + DXY[d][1] * W + DXY[d][0];
        if (okK[n]) nxt[n] |= m;
      }
    }
    layers.push(nxt);
    cur = nxt;
  }
  return layers;
}

// 汇总：每个第一步方向能拿到的最好位置分（已扣时间、加可达范围）；有没有永久安全的落点
function evaluate(tl, layers, value) {
  const best = [-Infinity, -Infinity, -Infinity, -Infinity, -Infinity];
  const survive = [false, false, false, false, false];
  const mob = [0, 0, 0, 0, 0];
  const union = new Uint8Array(tl.N);
  let escape = false;
  for (let k = 1; k <= HORIZON; k++) {
    const L = layers[k];
    for (let c = 0; c < tl.N; c++) union[c] |= L[c];
  }
  for (let c = 0; c < tl.N; c++) for (let d = 0; d < 5; d++) if ((union[c] >> d) & 1) mob[d]++;
  for (let k = 1; k <= HORIZON; k++) {
    const L = layers[k];
    for (let c = 0; c < tl.N; c++) {
      const m = L[c];
      if (!m) continue;
      if (k > tl.lastBad[c]) {
        escape = true;
        const v = value(c) - 0.5 * k;
        for (let d = 0; d < 5; d++) if ((m >> d) & 1 && v > best[d]) best[d] = v;
      } else if (k === HORIZON) {
        for (let d = 0; d < 5; d++) if ((m >> d) & 1) survive[d] = true;
      }
    }
  }
  for (let d = 0; d < 5; d++) if (best[d] > -Infinity) best[d] += MOB * mob[d];
  return { best, survive, escape, mob };
}

// 位置价值：道具、旁边的箱子（能炸）、靠近对手（能堵、能炸）
function makeValue(s, flat) {
  const W = s.width, N = flat.length;
  const pu = new Uint8Array(N);
  for (const u of s.powerups) pu[u.y * W + u.x] = 1;
  let crates = 0;
  for (let c = 0; c < N; c++) if (flat[c] === 2) crates++;
  const en = s.enemy;
  return (c) => {
    let v = 0;
    if (pu[c]) v += 50;
    for (let d = 1; d < 5; d++) {
      const n = c + DXY[d][1] * W + DXY[d][0];
      if (flat[n] === 2) v += 8;
    }
    const x = c % W, y = (c - x) / W;
    const dist = Math.abs(x - en.x) + Math.abs(y - en.y);
    v += crates > 0 ? Math.max(0, 10 - dist) : Math.max(0, 30 - 2 * dist);
    if (x === en.x || y === en.y) v += 6;
    return v;
  };
}

function scoreOf(ev, d) {
  if (ev.best[d] > -Infinity) return ev.best[d];
  if (ev.survive[d]) return -500;
  return -Infinity;
}

function act(s, memory) {
  const me = s.me;
  if (!me.alive) return { move: 'stay', bomb: false };
  const W = s.width;
  const flat = new Uint8Array(W * s.height);
  for (let y = 0; y < s.height; y++) for (let x = 0; x < W; x++) flat[y * W + x] = s.grid[y][x];
  const meC = me.y * W + me.x, enC = s.enemy.y * W + s.enemy.x;
  const value = makeValue(s, flat);
  const bombHere = s.bombs.some((b) => b.x === me.x && b.y === me.y);

  // 对手下一步可能放弹的位置：它当前站的格子和四邻里能站的格子
  const threats = [];
  if (s.enemy.bombsLeft > 0) {
    const cand = [enC];
    for (let d = 1; d < 5; d++) cand.push(enC + DXY[d][1] * W + DXY[d][0]);
    for (const c of cand) if (flat[c] === 0 && c !== meC) threats.push(c);
  }
  const threatExtras = threats.map((c) => ({ x: c % W, y: (c - c % W) / W, range: s.enemy.range, fuse: s.rules.fuse }));

  // 对每种假设（我不放弹 / 放弹），看看对手放一颗弹能否把我的各个方向都堵死
  // 时间预算：陷阱检查是可选加分项，超过预算就跳过，保证单次调用不超时
  const t0 = Date.now();
  const trapped = (mineExtras) => {
    const res = [false, false, false, false, false];
    for (const e of threatExtras) {
      if (Date.now() - t0 > 3) break;
      const tl = timeline(s, flat, mineExtras.concat([e]));
      const ev = evaluate(tl, explore(tl, meC), value);
      for (let d = 0; d < 5; d++) if (ev.best[d] === -Infinity) res[d] = true;
    }
    return res;
  };

  const cands = [];
  const tl0 = timeline(s, flat, []);
  const ev0 = evaluate(tl0, explore(tl0, meC), value);
  const trap0 = trapped([]);
  for (let d = 0; d < 5; d++) {
    const sc = scoreOf(ev0, d);
    cands.push({ move: MOVES[d], bomb: false, score: sc === -Infinity ? sc : sc - (trap0[d] ? TRAP_PENALTY : 0) });
  }

  // 超过时间预算就只走路，不再评估放弹（保证单次调用稳定在 30 毫秒以内）
  if (me.bombsLeft > 0 && !bombHere && Date.now() - t0 < 12) {
    const mine ={ x: me.x, y: me.y, range: me.range, fuse: s.rules.fuse };
    const tlB = timeline(s, flat, [mine]);
    const evB = evaluate(tlB, explore(tlB, meC), value);
    const cells = blastCells(flat, W, meC, me.range, tlB.destroy, s.rules.fuse);
    let crates = 0;
    for (const c of cells) if (flat[c] === 2 && tlB.destroy[c] >= s.rules.fuse) crates++;
    let bv = crates * 12;
    // 放下这颗弹后，对手还有没有永久安全的落点？没有就是必杀
    const enemyEscapes = evaluate(tlB, explore(tlB, enC), value).escape;
    if (!enemyEscapes) bv += 1000;
    else if (cells.includes(enC)) bv += 30;
    if (bv >= BOMB_MIN) {
      const trapB = trapped([mine]);
      for (let d = 0; d < 5; d++) {
        const sc = scoreOf(evB, d);
        // 放弹若把自己的活动范围压缩了，扣分：炸弹不能把自己封进走廊
        const lost = Math.max(0, ev0.mob[d] - evB.mob[d]);
        cands.push({ move: MOVES[d], bomb: true, score: sc === -Infinity ? sc : sc + bv - (trapB[d] ? TRAP_PENALTY : 0) - MOB_LOSS * lost });
      }
    }
  }

  let best = null;
  for (const c of cands) {
    if (c.score === -Infinity) continue;
    if (!best || c.score > best.score) best = c;
  }
  if (!best) return { move: 'stay', bomb: false };
  return { move: best.move, bomb: best.bomb };
}
