// Haiku 5.5 · 贪吃蛇对决
// 核心思路：
// 1. 脑内前向推演：按引擎的结算顺序（移动 → 扣血/毒雾 → 吃食 → 死亡 → 毒雾收缩）模拟双方的走法，不做任何外部假设。
// 2. 对抗搜索：双方同时出招，按"对手最坏应对"做悲观极小极大，迭代加深，每回合约 5ms 预算，超时就沿用上一层的结果。
// 3. 评估：长度差（吃食、撞死对手、第 500 回合比长都靠它）+ 多源 BFS 地盘（谁先到）+ 食物距离与饥饿保护 + 毒雾惩罚 + 被困检测。
// 4. 不掉头；不进毒雾除非别无选择；完全确定，不使用随机数。

const W = 24, H = 16, N = W * H;
const DX = [0, 0, -1, 1];
const DY = [-1, 1, 0, 0];
const NAMES = ['up', 'down', 'left', 'right'];
const OPP = [1, 0, 3, 2];
const HAZ_DMG = 15;
const BUDGET = 5;
const ABORT = { abort: true };

const dA = new Int16Array(N);
const dB = new Int16Array(N);
const Q = new Int16Array(N);
const BL = new Uint8Array(N);
let deadline = 0;
let nodes = 0;

function inHaz(x, y, z) {
  return z > 0 && (x < z || y < z || x >= W - z || y >= H - z);
}

function dirIndex(name) {
  const i = NAMES.indexOf(name);
  return i < 0 ? 0 : i;
}

function fromState(s) {
  const flat = (p) => p[1] * W + p[0];
  const snake = (o) => ({ b: o.body.map(flat), h: o.health, a: !!o.alive, d: dirIndex(o.dir) });
  return { me: snake(s.me), en: snake(s.enemy), food: s.food.map(flat), z: s.hazard, t: s.tick };
}

// 按引擎规则移动一条蛇：返回新对象，不修改原对象
function moveSnake(s, d, food, z) {
  const h = s.b[0];
  const x0 = h % W, y0 = (h - (h % W)) / W;
  const nx = x0 + DX[d], ny = y0 + DY[d];
  if (nx < 0 || ny < 0 || nx >= W || ny >= H) return { b: s.b, h: s.h, a: true, d, oob: true, eat: false };
  const c = ny * W + nx;
  const eat = food.indexOf(c) >= 0;
  let hp = s.h - 1;
  if (inHaz(nx, ny, z)) hp -= HAZ_DMG;
  const b = [c].concat(s.b);
  if (eat) hp = 100; else b.pop();
  return { b, h: hp, a: true, d, oob: false, eat };
}

function hitsBody(c, b, from) {
  for (let k = from; k < b.length; k++) if (b[k] === c) return true;
  return false;
}

// 前向推演一回合
function apply(n, md, ed) {
  const t = n.t + 1;
  const me = n.me, en = n.en, ma = me.a, ea = en.a;
  let food = n.food;
  const mm = ma ? moveSnake(me, md, food, n.z) : { b: me.b, h: me.h, a: false, d: me.d, oob: false, eat: false };
  if (ma && mm.eat) { const c = mm.b[0]; food = food.filter((f) => f !== c); }
  const ee = ea ? moveSnake(en, ed, food, n.z) : { b: en.b, h: en.h, a: false, d: en.d, oob: false, eat: false };
  if (ea && ee.eat) { const c = ee.b[0]; food = food.filter((f) => f !== c); }

  let dm = false, de = false;
  if (ma) {
    if (mm.oob || mm.h <= 0) dm = true;
    else {
      const hd = mm.b[0];
      if (hitsBody(hd, mm.b, 1) || (ea && !ee.oob && hitsBody(hd, ee.b, 1))) dm = true;
    }
  }
  if (ea) {
    if (ee.oob || ee.h <= 0) de = true;
    else {
      const hd = ee.b[0];
      if (hitsBody(hd, ee.b, 1) || (ma && !mm.oob && hitsBody(hd, mm.b, 1))) de = true;
    }
  }
  if (ma && ea && !dm && !de && mm.b[0] === ee.b[0]) {
    if (mm.b.length > ee.b.length) de = true;
    else if (mm.b.length < ee.b.length) dm = true;
    else { dm = true; de = true; }
  }
  let z = n.z;
  if (t >= 150 && (t - 150) % 30 === 0 && z < 6) z++;
  return {
    me: { b: mm.b, h: mm.h, a: ma && !dm, d: mm.d },
    en: { b: ee.b, h: ee.h, a: ea && !de, d: ee.d },
    food, z, t,
  };
}

function movesFor(s) {
  if (!s.a) return [s.d];
  const out = [s.d];
  for (let d = 0; d < 4; d++) if (d !== s.d && d !== OPP[s.d]) out.push(d);
  return out;
}

function markBlocked(b) {
  for (let k = 1; k < b.length - 1; k++) BL[b[k]] = 1;
}

function flood(src, dist) {
  dist.fill(-1);
  let qh = 0, qt = 0;
  dist[src] = 0;
  Q[qt++] = src;
  while (qh < qt) {
    const c = Q[qh++];
    const nd = dist[c] + 1;
    const x = c % W, y = (c - x) / W;
    if (y > 0) { const k = c - W; if (dist[k] < 0 && !BL[k]) { dist[k] = nd; Q[qt++] = k; } }
    if (y < H - 1) { const k = c + W; if (dist[k] < 0 && !BL[k]) { dist[k] = nd; Q[qt++] = k; } }
    if (x > 0) { const k = c - 1; if (dist[k] < 0 && !BL[k]) { dist[k] = nd; Q[qt++] = k; } }
    if (x < W - 1) { const k = c + 1; if (dist[k] < 0 && !BL[k]) { dist[k] = nd; Q[qt++] = k; } }
  }
}

function evaluate(n, r) {
  const me = n.me, en = n.en, z = n.z;
  if (!me.a && !en.a) return 0;
  if (!me.a) return -100000 - 10 * r;
  if (!en.a) return 100000 + 10 * r;

  BL.fill(0);
  markBlocked(me.b);
  markBlocked(en.b);
  const mh = me.b[0], eh = en.b[0];
  flood(mh, dA);
  flood(eh, dB);

  let myT = 0, enT = 0;
  for (let c = 0; c < N; c++) {
    const a = dA[c], b = dB[c];
    if (a < 0 && b < 0) continue;
    const x = c % W, y = (c - x) / W;
    if (inHaz(x, y, z)) continue;
    if (b < 0 || (a >= 0 && a < b)) myT++;
    else if (a < 0 || b < a) enT++;
  }

  let fA = 99, fB = 99;
  for (const f of n.food) {
    if (dA[f] >= 0 && dA[f] < fA) fA = dA[f];
    if (dB[f] >= 0 && dB[f] < fB) fB = dB[f];
  }

  let s = (me.b.length - en.b.length) * 150;
  s += (myT - enT) * 4;
  if (inHaz(mh % W, (mh - (mh % W)) / W, z)) s -= 600;
  if (fA === 99) s -= 400;
  else {
    if (fA >= me.h - 2) s -= 2500;
    s -= fA * (me.h < 45 ? 10 : 3);
    if (fA < fB) s += 20;
  }
  if (myT < me.b.length) s -= 500;
  return s;
}

function search(n, depth) {
  if ((++nodes & 15) === 0 && Date.now() > deadline) throw ABORT;
  if (depth === 0 || !n.me.a || !n.en.a) return evaluate(n, depth);
  const eMoves = movesFor(n.en);
  let best = -Infinity;
  for (const m of movesFor(n.me)) {
    let worst = Infinity;
    for (const e of eMoves) {
      const v = search(apply(n, m, e), depth - 1);
      if (v < worst) worst = v;
      if (worst <= best) break;
    }
    if (worst > best) best = worst;
  }
  return best;
}

function rootSearch(n, depth) {
  let bestMove = null, bestVal = -Infinity;
  const eMoves = movesFor(n.en);
  for (const m of movesFor(n.me)) {
    let worst = Infinity;
    for (const e of eMoves) {
      const v = search(apply(n, m, e), depth - 1);
      if (v < worst) worst = v;
      if (worst <= bestVal) break;
    }
    if (worst > bestVal) { bestVal = worst; bestMove = m; }
  }
  return { move: bestMove, score: bestVal };
}

function act(state, memory) {
  const root = fromState(state);
  let move = movesFor(root.me)[0];
  deadline = Date.now() + BUDGET;
  nodes = 0;
  for (let D = 1; D <= 10; D++) {
    let r;
    try {
      r = rootSearch(root, D);
    } catch (e) {
      if (e === ABORT) break;
      throw e;
    }
    if (r.move !== null) move = r.move;
    if (Math.abs(r.score) >= 90000) break;
  }
  return NAMES[move];
}
