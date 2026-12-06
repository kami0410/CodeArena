// 神经网络超级机器人 · 爆破对决
// 在 Opus 5.5 擂主程序的基础上，由 Claude 设计并在云端训练：Opus 的炸弹搜索 + 缩圈终局“占最后一格”：算出最后才被封死的格子，提前站上去、在它被压扁前放一颗雷，对手进不来只能被更早封死（引擎规定不能走进有炸弹的格子）
// 网络：10 个局势特征 → 8 → 9 个旋钮（169 个参数），实时调整手写策略
// 训练：神经进化（OpenAI-ES）25 代，对手为 Opus；读真人和各模型对局找到终局漏洞后加上终局规则
// 对 Opus 5.5：对 Opus 32 局 19 胜 10 平 3 负；对 Gemini4氢 17-0-15（Opus 本身 22-2-24/48）；对 Sonnet 16-11-5
// 推理是手写的纯 JS 矩阵乘法，零依赖；以下保留原 Opus 程序的注释。

// 神经网络 · 原版 Opus 5.5 · 爆破迷宫 v2
// 参考 CodinGame「Hypersonic」前排选手的做法：时间展开的生存搜索 + "牵制"检查。
// 1. 精确的爆炸时间表：连锁引爆、木箱被炸开后火焰穿透、缩圈封格，全部折算成"格子 × 第几步"的致死表。
// 2. 每个候选动作（5 种移动 × 放不放炸弹）都在时间-空间里搜后路，只做有活路的动作。
// 3. 牵制检查：假设对手在接下来 0~2 步内走到任意可达格放一颗雷，只要有一种放法能把我困死，
//    这个动作就重罚——死胡同、墙角、被雷封口的走廊都会提前避开。
// 4. 杀招：推演我放雷后对手还能不能逃，逃不掉就是必杀；能压缩对手退路也加分。
// 5. 两步杀：对手蹲在只有两个出口的格子（典型是缩圈最后那格）时，一颗雷封不死。先推演"我在一个出口放雷，
//    绕到另一个出口补一颗，对手若没挪窝就逃不掉、而我有活路"，成立就放第一颗；放下后把补刀格设成目标。
//    补刀路线不从对手脚下穿过（它先挪一步放雷就能反夹）。
// 6. 平时抢强化、找能炸最多新木箱的位置；缩圈前提前往中心靠。

const NET = {"ni":10,"nh":8,"no":9,"w1":[-0.0489,-0.4833,0.3654,-0.2333,-0.2533,0.3102,-0.1292,-0.5849,-0.0132,0.3734,0.0395,0.2463,0.2652,0.2323,0.0597,-0.0475,-0.0347,0.4081,-0.3686,0.6905,-0.2811,0.1615,0.2946,0.4559,0.0341,0.0501,-0.2997,-0.4169,-0.1979,0.173,-0.3141,-0.4268,0.6761,0.0334,0.2578,0.3187,-0.2801,-0.1219,-0.0198,-0.1451,0.5146,-0.1768,-0.2285,0.047,-0.2535,0.0242,-0.368,0.0341,-0.309,0.175,0.2264,-0.076,0.3407,0.0117,0.038,0.5671,-0.4984,-0.3066,0.3885,0.4921,0.0396,0.2281,-0.2027,0.098,0.1559,-0.1865,-0.2366,0.4393,0.5211,0.5656,-0.1744,0.1481,-0.0075,-0.3549,-0.3422,-0.2249,-0.4555,-0.5992,0.3794,0.3531],"b1":[0.0222,0.6714,0.1811,-0.3903,-0.1601,-0.5679,-0.0294,-0.1513],"w2":[0.2038,-0.1961,0.3633,-0.5636,-0.0607,-0.204,-0.0586,0.011,-0.179,0.5628,0.3096,-0.0315,-0.3476,-0.3973,0.181,-0.3567,-0.2367,-0.2794,-0.2967,0.3681,-0.6822,0.1071,-0.0892,-0.377,-0.2131,-0.0626,-0.1086,-0.0135,0.4513,0.0277,0.0635,-0.1918,-0.2702,-0.3541,-0.2791,0.1821,0.2631,0.1049,-0.1012,-0.0824,0.2458,0.5084,0.029,-0.0085,0.2633,-0.0998,0.4926,-0.097,-0.0849,-0.0427,0.0783,-0.0843,0.1104,0.3491,-0.642,-0.3848,-0.3929,0.2374,-0.2146,-0.2251,0.1291,-0.4559,0.4638,0.0188,-0.3124,0.0554,0.314,0.2812,0.1137,0.1498,0.0983,0.2469],"b2":[0.5893,0.2642,-0.173,-0.1816,0.2857,-0.2747,-0.3238,-0.2014,-0.1901]};
// —— 策略网络（神经进化训练的小 MLP，纯 JS 推理）——
// 输入 10 个局势特征（回合、缩圈、双方火力和雷数、剩余木箱、距离……），输出 9 个 [-1,1] 的"旋钮"，
// 实时调整手写打分里的关键权重（激进程度、炸箱收益、压迫、死胡同惩罚、牵制惩罚、抢强化……）。
// 权重用进化策略（OpenAI-ES）在和 Opus 的对局里训练；全零权重时行为与 Opus 完全一致。
function policy(f) {
  const out = new Float64Array(9);
  if (!NET) return out;
  const { ni, nh, no, w1, b1, w2, b2 } = NET, h = new Float64Array(nh);
  for (let j = 0; j < nh; j++) { let a = b1[j]; for (let i = 0; i < ni; i++) a += w1[j * ni + i] * f[i]; h[j] = Math.tanh(a); }
  for (let k = 0; k < no; k++) { let a = b2[k]; for (let j = 0; j < nh; j++) a += w2[k * nh + j] * h[j]; out[k] = Math.tanh(a); }
  return out;
}
const P = {};
const DIRS4 = [[0, -1, 'up'], [0, 1, 'down'], [-1, 0, 'left'], [1, 0, 'right']];
const MOVES = [[0, 0, 'stay'], ...DIRS4];
const HZN = 24;

function spiral(W, H) {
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

function act(s, memory) {
  const t0 = Date.now();
  const W = s.width, H = s.height, N = W * H, T = HZN + 1;
  const me = s.me, en = s.enemy;
  if (!me.alive) return null;
  const FUSE = s.rules.fuse, FT = s.rules.fireTicks;
  const OFF = [0, -W, W, -1, 1];
  const g0 = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g0[y * W + x] = s.grid[y][x];
  const sp = memory.sp || (memory.sp = spiral(W, H));
  const cx = (W - 1) / 2, cy = (H - 1) / 2;
  const myCell = me.y * W + me.x, enCell = en.y * W + en.x;

  // 缩圈时间表：格子 -> 还有几步变成石柱。closeK 只含视野内的（进致死表），closeAt 是完整时间表（看远处的死胡同）
  const closeK = new Map();
  const closeAt = new Float32Array(N).fill(1e9);
  const sd = s.suddenDeath;
  if (sd.next) {
    let j = sp.findIndex(([x, y]) => x === sd.next.x && y === sd.next.y);
    if (j < 0) j = 0;
    let t1 = Math.max(s.tick + 1, sd.startsAt);
    while ((t1 - sd.startsAt) % sd.every !== 0) t1++;
    for (let tk = t1; j < sp.length; j++) {
      const i = sp[j][1] * W + sp[j][0];
      if (g0[i] === 1) continue;
      closeAt[i] = tk - s.tick;
      if (tk - s.tick <= HZN) closeK.set(i, tk - s.tick);
      tk += sd.every;
    }
  }
  const sdSoon = s.tick > sd.startsAt - 150;

  // sh：从 sh 步之后的局面看（bombs 的引信也要先减掉 sh），两步杀推演用
  function danger(bombs, sh = 0) {
    const bad = new Uint8Array(N * T);
    for (const f of s.fire) { const i = f.y * W + f.x; for (let k = 1; k <= Math.min(HZN, f.ttl - 1 - sh); k++) bad[i * T + k] = 1; }
    if (!sh) for (const [i, k0] of closeK) for (let k = k0; k <= HZN; k++) bad[i * T + k] = 1;
    else for (let i = 0; i < N; i++) { const k0 = closeAt[i] - sh; if (k0 <= HZN) for (let k = Math.max(1, k0); k <= HZN; k++) bad[i * T + k] = 1; }
    const g = g0.slice();
    const doomed = new Set(), burned = new Set();
    const list = bombs.map((b) => ({ x: b.x, y: b.y, f: Math.max(1, b.fuse), r: b.range, done: false }));
    const at = new Map(list.map((b) => [b.y * W + b.x, b]));
    // 与引擎一致：同一 tick 到点的炸弹按放置顺序各自引发连锁，连锁里逐颗结算，
    // 前一颗炸开的木箱会让后一颗的火焰穿过去
    for (;;) {
      let t = Infinity;
      for (const b of list) if (!b.done && b.f < t) t = b.f;
      if (t === Infinity) break;
      for (const b0 of list) {
        if (b0.done || b0.f !== t) continue;
        b0.done = true;
        const queue = [b0];
        for (let qi = 0; qi < queue.length; qi++) {
          const b = queue[qi];
          const cells = [b.y * W + b.x];
          for (const [dx, dy] of DIRS4) {
            for (let r = 1; r <= b.r; r++) {
              const i = (b.y + dy * r) * W + (b.x + dx * r);
              const c = g[i];
              if (c === 1) break;
              cells.push(i);
              if (c === 2) break;
              const o = at.get(i);
              if (o && !o.done) { o.done = true; o.f = t; queue.push(o); }
            }
          }
          for (const i of cells) {
            if (g[i] === 2) { g[i] = 0; doomed.add(i); } else burned.add(i);
            if (t <= HZN) for (let k = t; k <= Math.min(HZN, t + FT - 1); k++) bad[i * T + k] = 1;
          }
        }
      }
    }
    return { bad, doomed, burned };
  }

  // 在时间-空间里搜后路（位图 BFS）；first 为强制的第一步
  const LA = new Int16Array(N), LB = new Int16Array(N), mark = new Uint8Array(N);
  function survive(start, bad, blk, first) {
    let cur = LA, nxt = LB, cn = 0, k = 0;
    if (first >= 0) {
      const i = start + OFF[first];
      if (first && (g0[i] !== 0 || blk[i])) return { ok: false, depth: -1, ends: 0 };
      if (bad[i * T + 1]) return { ok: false, depth: 0, ends: 0 };
      cur[cn++] = i;
      k = 1;
    } else cur[cn++] = start;
    for (; k < HZN; k++) {
      let nn = 0;
      for (let q = 0; q < cn; q++) {
        const i = cur[q];
        for (let m = 0; m < 5; m++) {
          const j = i + OFF[m];
          if (m && (g0[j] !== 0 || blk[j])) continue;
          if (mark[j] || bad[j * T + k + 1]) continue;
          mark[j] = 1;
          nxt[nn++] = j;
        }
      }
      for (let q = 0; q < nn; q++) mark[nxt[q]] = 0;
      if (!nn) return { ok: false, depth: k, ends: 0 };
      const tmp = cur; cur = nxt; nxt = tmp; cn = nn;
    }
    return { ok: true, depth: HZN, ends: cn };
  }

  const baseBombs = s.bombs.map((b) => ({ x: b.x, y: b.y, fuse: b.fuse, range: b.range }));
  const baseBlk = new Uint8Array(N);
  for (const b of s.bombs) baseBlk[b.y * W + b.x] = 1;
  const base = danger(baseBombs);

  // —— 目标价值图 ——
  let cratesLeft = 0;
  for (let i = 0; i < N; i++) if (g0[i] === 2) cratesLeft++;
  const goal = new Float32Array(N);
  const KN = policy([s.tick / 1200, s.tick > sd.startsAt - 150 ? 1 : 0, me.range / 8, me.maxBombs / 6, en.range / 8, en.maxBombs / 6, cratesLeft / 80,
    (Math.abs(me.x - en.x) + Math.abs(me.y - en.y)) / 20, en.alive ? 1 : 0, 1]);
  const AGGR = KN[0], CRATEW = 13 * Math.exp(0.5 * KN[1]), PRESSW = 2.5 * Math.exp(0.7 * KN[2]), SELFW = 2.5 * Math.exp(0.7 * KN[3]);
  const DEADP = 70 * Math.exp(0.6 * KN[4]), THREATP = 160 * Math.exp(0.6 * KN[5]), ENDSP = Math.exp(0.6 * KN[6]), PWRUP = Math.exp(0.5 * KN[7]), RESTRAIN = 200 * Math.exp(0.8 * KN[8]);
  const blastFrom = (x, y, range, g) => {
    const cells = [];
    for (const [dx, dy] of DIRS4) for (let r = 1; r <= range; r++) {
      const i = (y + dy * r) * W + (x + dx * r);
      if (g[i] === 1) break;
      cells.push(i);
      if (g[i] === 2) break;
    }
    return cells;
  };
  const aggressive = AGGR > 0.5 || (AGGR > -0.5 && (cratesLeft < 12 || s.tick > 420 || (me.range >= 3 && me.maxBombs >= 2 && me.range >= en.range)));
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (g0[i] !== 0 || baseBlk[i]) continue;
    let v = 0;
    const blast = blastFrom(x, y, me.range, g0);
    const n = blast.filter((c) => g0[c] === 2 && !base.doomed.has(c)).length;
    if (n) v = Math.max(v, Math.min(48, 16 * n + (n > 1 ? 8 : 0)));
    if (en.alive) {
      if (blast.includes(enCell)) v = Math.max(v, aggressive ? 46 : 20);
      const md = Math.abs(x - en.x) + Math.abs(y - en.y);
      if (aggressive && md >= 2 && md <= 3) v = Math.max(v, 22);
    }
    // 开阔处更安全：可走邻格越多越好
    let deg = 0;
    for (let m = 1; m < 5; m++) if (g0[i + OFF[m]] === 0) deg++;
    v += deg * 2;
    if (s.tick > sd.startsAt - 160) v += Math.max(0, 44 - (Math.abs(x - cx) + Math.abs(y - cy)) * 7);
    if (closeAt[i] < 90) v -= (90 - closeAt[i]) * 1.5;
    goal[i] = v;
  }
  for (const u of s.powerups) {
    const i = u.y * W + u.x;
    const v = (u.type === 'range' ? (me.range < 6 ? 75 : 22) : (me.maxBombs < 4 ? 66 : 20)) * PWRUP;
    goal[i] = Math.max(goal[i], v);
  }

  function moveValue(start, bad, blk) {
    const dist = new Int16Array(N).fill(-1);
    const qq = [start];
    dist[start] = 0;
    let best = goal[start];
    for (let h = 0; h < qq.length; h++) {
      const i = qq[h], d = dist[i];
      if (d >= 18) continue;
      for (let m = 1; m < 5; m++) {
        const j = i + OFF[m];
        if (dist[j] >= 0 || g0[j] !== 0 || blk[j]) continue;
        const arrive = d + 2;
        if (arrive <= HZN && bad[j * T + arrive]) continue;
        dist[j] = d + 1;
        const v = goal[j] - (d + 1) * 3.2;
        if (v > best) best = v;
        qq.push(j);
      }
    }
    return best;
  }

  // 从某格出发、不穿过木箱和雷能走到的格子数（最多数到 10）
  function pocket(start, blk) {
    const seen = new Uint8Array(N), q = [start];
    seen[start] = 1;
    for (let h = 0; h < q.length && q.length < 10; h++) {
      for (let m = 1; m < 5; m++) {
        const j = q[h] + OFF[m];
        if (seen[j] || g0[j] !== 0 || blk[j] || closeAt[j] < 30) continue;
        seen[j] = 1;
        q.push(j);
      }
    }
    return q.length;
  }

  // 对手 0~2 步内可能放雷的位置（牵制检查用），按离我由近到远排序
  const threats = [];
  if (en.alive && en.bombsLeft > 0 && Math.abs(en.x - me.x) + Math.abs(en.y - me.y) <= 8) {
    const dist = new Int8Array(N).fill(-1);
    const q = [enCell];
    dist[enCell] = 0;
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      if (!baseBlk[i]) threats.push({ i, d: dist[i] });
      if (dist[i] >= 2) continue;
      for (let m = 1; m < 5; m++) {
        const j = i + OFF[m];
        if (dist[j] >= 0 || g0[j] !== 0 || baseBlk[j]) continue;
        dist[j] = dist[i] + 1;
        q.push(j);
      }
    }
    const md = (i) => Math.abs((i % W) - me.x) + Math.abs(((i / W) | 0) - me.y);
    threats.sort((a, b) => md(a.i) - md(b.i));
  }

  // 连环封口用：对手原地放雷后，1~2 步内能走到、可以补第二颗的格子（只在对手离我很近、手里至少两颗雷时）
  const threats2 = [];
  if (P.t2 && en.alive && en.bombsLeft >= 2 && !baseBlk[enCell] && Math.abs(en.x - me.x) + Math.abs(en.y - me.y) <= 4) {
    for (const th of threats) if (th.d >= 1 && th.i !== enCell) threats2.push(th);
  }
  const enemyBase = en.alive ? survive(enCell, base.bad, baseBlk, -1) : null;
  const myBase = survive(myCell, base.bad, baseBlk, -1);
  const enemyNear = en.alive && Math.abs(en.x - me.x) + Math.abs(en.y - me.y) <= 6;
  const canBomb = me.bombsLeft > 0 && !baseBlk[myCell];

  // —— 两步杀 ——
  // 对手蹲在出口很少的格子（典型是缩圈最后那格，左右是石柱、只有上下两个口）时，一颗雷封不死，
  // 但先在一个出口放雷、再绕到另一个出口补一颗就能困死。这里找"补刀格"：
  // 我在第 k 步安全走到 c 并放雷后，假设对手这 k 步没挪窝，它就再也逃不掉，而我还有活路。
  function trapCells(bombs, blk, dg, left, maxK) {
    const out = [];
    if (!en.alive || left < 1 || !enemyBase?.ok || Math.abs(en.x - me.x) + Math.abs(en.y - me.y) > 10) return out;
    const seen = new Uint8Array(N);
    let cur = [myCell];
    seen[myCell] = 1;
    for (let k = 1; k <= maxK && cur.length; k++) {
      const nxt = [];
      for (const i of cur) for (let m = 0; m < 5; m++) {
        const j = i + OFF[m];
        if (m && (g0[j] !== 0 || blk[j] || j === enCell)) continue; // 不从对手脚下穿过去：它先挪一步放雷就能反过来夹死我
        if (dg.bad[j * T + k] || (m && seen[j])) continue;
        if (m) seen[j] = 1;
        nxt.push(j);
      }
      cur = [...new Set(nxt)];
      if (Date.now() - t0 > 9) break;
      const bk = bombs.map((b) => ({ ...b, fuse: b.fuse - k })).filter((b) => b.fuse > 0);
      const blkK = new Uint8Array(N);
      for (const b of bk) blkK[b.y * W + b.x] = 1;
      const dgK = danger(bk, k);
      if (!survive(enCell, dgK.bad, blkK, -1).ok) continue; // 不用补刀也活不了（或缩圈收尾），不算
      for (const c of cur) {
        if (blkK[c] || Math.abs((c % W) - en.x) + Math.abs(((c / W) | 0) - en.y) > 2) continue;
        const b2 = bk.concat([{ x: c % W, y: (c / W) | 0, fuse: FUSE, range: me.range }]);
        const blk2 = blkK.slice();
        blk2[c] = 1;
        const dg2 = danger(b2, k);
        if (survive(enCell, dg2.bad, blk2, -1).ok) continue;
        if (!survive(c, dg2.bad, blk2, -1).ok) continue;
        out.push({ c, k });
      }
      if (out.length) break;
    }
    return out;
  }
  // 封口雷已经放下了：把补刀格设成高价值目标，走过去以后由下面的"必杀"检查放第二颗
  for (const { c, k } of trapCells(baseBombs, baseBlk, base, me.bombsLeft, 10)) goal[c] = Math.max(goal[c], 600 - 15 * k);
  let best = null, fallback = null;
  for (const bomb of canBomb ? [false, true] : [false]) {
    const bombs = bomb ? baseBombs.concat([{ x: me.x, y: me.y, fuse: FUSE, range: me.range }]) : baseBombs;
    const dg = bomb ? danger(bombs) : base;
    const blk = bomb ? baseBlk.slice() : baseBlk;
    if (bomb) blk[myCell] = 1;
    const tcache = [], t2cache = new Map();
    const threatAt = (ti) => {
      if (!tcache[ti]) {
        const th = threats[ti];
        const tb = blk.slice();
        tb[th.i] = 1;
        tcache[ti] = { dg: danger(bombs.concat([{ x: th.i % W, y: (th.i / W) | 0, fuse: FUSE + th.d, range: en.range }])), blk: tb };
      }
      return tcache[ti];
    };
    let bombVal = 0;
    if (bomb) {
      let newCrates = 0;
      for (const c of dg.doomed) if (!base.doomed.has(c)) newCrates++;
      bombVal += newCrates * CRATEW;
      for (const u of s.powerups) if (dg.burned.has(u.y * W + u.x) && !base.burned.has(u.y * W + u.x)) bombVal -= 25;
      let kill = false, setup = false;
      if (en.alive && enemyBase && enemyBase.ok) {
        const after = survive(enCell, dg.bad, blk, -1);
        if (!after.ok) { bombVal += 3000; kill = true; }
        else {
          if (Math.abs(en.x - me.x) + Math.abs(en.y - me.y) <= me.range + 2) bombVal += Math.min(45, Math.max(0, enemyBase.ends - after.ends) * PRESSW);
          const tc = me.bombsLeft >= 2 ? trapCells(bombs, blk, dg, me.bombsLeft - 1, 10) : [];
          if (tc.length) { bombVal += 260 - 12 * tc[0].k; setup = true; }
        }
      }
      // 自己的雷也会缩小自己的活动空间
      if (!kill && !setup) {
        const myAfter = survive(myCell, dg.bad, blk, -1).ends;
        if (myBase.ok) bombVal -= Math.max(0, myBase.ends - myAfter) * SELFW;
        // 不炸木箱的"压迫雷"要克制：场上已有 2 颗自己的雷、或放完后自己的活动空间太小，就不放
        if (newCrates === 0 && (me.maxBombs - me.bombsLeft >= 2 || myAfter < 10)) bombVal -= RESTRAIN;
      }
      if (bombVal <= 0) bombVal -= 12;
    }
    for (let m = 0; m < 5; m++) {
      const r = survive(myCell, dg.bad, blk, m);
      if (!r.ok) {
        if (r.depth >= 0 && (!fallback || r.depth > fallback.depth)) fallback = { depth: r.depth, m, bomb };
        continue;
      }
      let v = bombVal + moveValue(myCell + OFF[m], dg.bad, blk);
      // 缩圈临近时，别待在被木箱/雷围住的小口袋里：口袋晚于视野才被压扁，等发现就来不及了
      // 对手在附近还有雷时，别停在只有一个出口的死胡同里（会被连续放雷封死）
      if (enemyNear && en.bombsLeft > 0) {
        const c = myCell + OFF[m];
        let deg = 0;
        for (let q = 1; q < 5; q++) if (g0[c + OFF[q]] === 0 && !blk[c + OFF[q]]) deg++;
        if (deg <= 1) v -= DEADP;
      }
      if (sdSoon) {
        const room = pocket(myCell + OFF[m], blk);
        if (room < 10) v -= (10 - room) * 18;
      }
      if (r.ends < 12) v -= (12 - r.ends) * (enemyNear ? 9 : 4) * ENDSP;
      // 牵制检查：对手任意一种 0~2 步内的放雷都不能把我困死
      if (P.tfrac) { // 悲观推演（参考 Pommerman 冠军）：数一数对手各种放法里有多少能困死我，按可能性加权，而不是"有一种就一样重罚"
        let fw = 0, tw = 0, near0 = false;
        for (let ti = 0; ti < threats.length; ti++) {
          if (Date.now() - t0 > 16) break;
          const th = threatAt(ti), wgt = 1 / (1 + threats[ti].d);
          tw += wgt;
          if (!survive(myCell, th.dg.bad, th.blk, m).ok) { fw += wgt; if (threats[ti].d === 0) near0 = true; }
        }
        if (tw) v -= THREATP * (P.tfrac * fw / tw + (fw > 0 ? 1 - P.tfrac : 0)) + (near0 ? P.t0pen : 0);
      } else
      for (let ti = 0; ti < threats.length; ti++) {
        if (Date.now() - t0 > 16) break;
        const th = threatAt(ti);
        if (!survive(myCell, th.dg.bad, th.blk, m).ok) { v -= THREATP; break; }
      }
      // 连环封口：对手原地放一颗、再走 1~2 步补一颗（Gemini 等对手常用），按困死的比例罚
      if (P.t2 && threats2.length && Date.now() - t0 < 15) {
        let f2 = 0, n2 = 0;
        for (const th2 of threats2) {
          if (Date.now() - t0 > 17) break;
          const key = th2.i;
          let sc = t2cache.get(key);
          if (!sc) {
            const tb = blk.slice(); tb[enCell] = 1; tb[th2.i] = 1;
            sc = { dg: danger(bombs.concat([{ x: en.x, y: en.y, fuse: FUSE, range: en.range }, { x: th2.i % W, y: (th2.i / W) | 0, fuse: FUSE + th2.d, range: en.range }])), blk: tb };
            t2cache.set(key, sc);
          }
          n2++;
          if (!survive(myCell, sc.dg.bad, sc.blk, m).ok) f2++;
        }
        if (n2) v -= P.t2 * f2 / n2;
      }
      if (!best || v > best.v) best = { v, m, bomb };
    }
  }
  // —— 缩圈终局"占最后一格"：引擎里玩家不能走进有炸弹的格子。站在最后才封死的那一格上、
  //    在它被压扁前 19 回合内放一颗雷（爆炸前格子就没了），对手就再也进不来，只能死在更早被封的格子里。
  if ((P.endtrap ?? 60) && sd.next) {
    let lastC = -1, lastT = -1;
    for (let i = 0; i < N; i++) if (closeAt[i] < 1e8 && closeAt[i] > lastT) { lastT = closeAt[i]; lastC = i; }
    if (lastC >= 0 && lastT <= (P.endtrap ?? 60)) {
      if (myCell === lastC) {
        const enOn = en.alive && enCell === lastC;
        let bf = 1e9; for (const b of s.bombs) if (b.y * W + b.x === myCell && b.fuse < bf) bf = b.fuse;
        if (bf === 1e9 && !enOn && me.bombsLeft > 0 && lastT <= FUSE - 3) return { move: 'stay', bomb: true };
        if (bf < 1e9 ? lastT <= bf - 3 : lastT <= FUSE + 4) return { move: 'stay', bomb: false };
      } else if (lastT <= FUSE + 12) {
        // 往最后一格走（只走安全的一步）
        let bm = -1, bd = 1e9;
        const dist = new Int16Array(N).fill(-1), q = [lastC]; dist[lastC] = 0;
        for (let h = 0; h < q.length; h++) for (let k = 1; k < 5; k++) { const j = q[h] + OFF[k]; if (dist[j] < 0 && g0[j] === 0 && !baseBlk[j]) { dist[j] = dist[q[h]] + 1; q.push(j); } }
        for (let m = 0; m < 5; m++) {
          const c = myCell + OFF[m];
          if (dist[c] < 0) continue;
          const r = survive(myCell, base.bad, baseBlk, m);
          if (!r.ok && r.depth < Math.min(HZN - 1, lastT - 1)) continue;
          if (dist[c] < bd) { bd = dist[c]; bm = m; }
        }
        if (bm >= 0) return { move: MOVES[bm][2], bomb: false };
      }
    }
  }
  const pick = best || fallback || { m: 0, bomb: false };
  return { move: MOVES[pick.m][2], bomb: pick.bomb };
}
