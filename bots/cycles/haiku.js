// Haiku 5.5 · 光轨对决
// 核心思路：
// 1. 双方同时行动，搜索按"每个 tick 一起走"建模：我方取最大、对手按最坏情况取最小（paranoid）；撞同一格双双出局记 0。
// 2. 迭代加深 + alpha-beta，Date.now() 控制约 12ms 预算，超时就沿用上一深度的最佳走法，保证单次调用远低于限时。
// 3. 叶子用一次多源 BFS 估算领地（离我更近的格子数 − 离对手更近的格子数），再加跃迁余量；被困时领地骤减，搜索自然避开。
// 4. 跃迁与普通移动一样参与搜索：只在能让领地显著变好、或脱离被困时才会被选中。
// 5. 不做任何随机，结果完全确定。

const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0];
const NAMES = ['up', 'down', 'left', 'right'];
const DIRI = { up: 0, down: 1, left: 2, right: 3 };
const WIN = 100000;
const BUDGET_MS = 7;
const MAX_LEVEL = 40;

function act(state, memory) {
  const t0 = Date.now();
  const deadline = t0 + BUDGET_MS;
  const W = state.width, H = state.height, N = W * H;
  const me = state.me, en = state.enemy;
  if (!me.alive) return me.dir;

  // 缓冲跨回合复用（挂在 memory 上），减少垃圾回收造成的卡顿
  if (!memory.buf || memory.buf.N !== N) {
    const mbuf = [], ebuf = [];
    for (let i = 0; i <= MAX_LEVEL; i++) { mbuf.push(new Int32Array(8)); ebuf.push(new Int32Array(8)); }
    memory.buf = { N, occ: new Uint8Array(N), vis: new Int32Array(N), own: new Uint8Array(N), q: new Int32Array(N), mbuf, ebuf, stamp: 0 };
  }
  const B = memory.buf;
  const occ = B.occ;
  occ.fill(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (state.grid[y][x] !== 0) occ[y * W + x] = 1;

  // 搜索中可变的玩家状态：0 = 我，1 = 对手
  const px = [me.x, en.x], py = [me.y, en.y];
  const pd = [DIRI[me.dir] ?? 0, DIRI[en.dir] ?? 0];
  const pj = [me.jumps | 0, en.jumps | 0];
  const enemyAlive = !!en.alive;

  // 预分配的走法缓冲：每层一份，避免递归中互相覆盖
  const mbuf = B.mbuf, ebuf = B.ebuf;
  const vis = B.vis, own = B.own, q = B.q;
  let aborted = false;
  let rootCode = -1;

  // 生成某玩家在当前（tick 前）局面下的全部合法走法，编码为 (cell<<3)|(dir<<1)|jump
  function gen(p, buf) {
    const x = px[p], y = py[p], bad = pd[p] ^ 1, jl = pj[p];
    let n = 0;
    for (let d = 0; d < 4; d++) {
      if (d === bad) continue;
      const nx = x + DX[d], ny = y + DY[d];
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && !occ[ny * W + nx]) buf[n++] = ((ny * W + nx) << 3) | (d << 1);
      if (jl > 0) {
        const mx = x + 2 * DX[d], my = y + 2 * DY[d];
        if (mx >= 0 && my >= 0 && mx < W && my < H && !occ[my * W + mx]) buf[n++] = ((my * W + mx) << 3) | (d << 1) | 1;
      }
    }
    // 排序：落点周围空格越多越靠前（利于剪枝）
    for (let i = 1; i < n; i++) {
      const v = buf[i];
      const sv = freeDeg(v >>> 3);
      let j = i - 1;
      while (j >= 0 && freeDeg(buf[j] >>> 3) < sv) { buf[j + 1] = buf[j]; j--; }
      buf[j + 1] = v;
    }
    return n;
  }

  function freeDeg(c) {
    const x = c % W, y = (c - x) / W;
    let k = 0;
    if (x > 0 && !occ[c - 1]) k++;
    if (x < W - 1 && !occ[c + 1]) k++;
    if (y > 0 && !occ[c - W]) k++;
    if (y < H - 1 && !occ[c + W]) k++;
    return k;
  }

  // 多源 BFS：谁先到算谁的领地，返回 我的格数 − 对手的格数
  function voronoi() {
    const stamp = ++B.stamp;
    let h = 0, t = 0, mine = 0, theirs = 0;
    const a = py[0] * W + px[0], b = py[1] * W + px[1];
    vis[a] = stamp; own[a] = 1; q[t++] = a;
    if (enemyAlive) { vis[b] = stamp; own[b] = 2; q[t++] = b; }
    while (h < t) {
      const c = q[h++], o = own[c];
      if (o === 1) mine++; else theirs++;
      const x = c % W, y = (c - x) / W;
      if (x > 0) { const n = c - 1; if (!occ[n] && vis[n] !== stamp) { vis[n] = stamp; own[n] = o; q[t++] = n; } }
      if (x < W - 1) { const n = c + 1; if (!occ[n] && vis[n] !== stamp) { vis[n] = stamp; own[n] = o; q[t++] = n; } }
      if (y > 0) { const n = c - W; if (!occ[n] && vis[n] !== stamp) { vis[n] = stamp; own[n] = o; q[t++] = n; } }
      if (y < H - 1) { const n = c + W; if (!occ[n] && vis[n] !== stamp) { vis[n] = stamp; own[n] = o; q[t++] = n; } }
    }
    return mine - theirs + 0.5 * (pj[0] - pj[1]);
  }

  // 一个 tick 的 max 节点（我方选择）。level 为递归层，depth 为剩余 tick 数。
  function maxNode(level, depth, alpha, beta) {
    if (aborted) return 0;
    if (Date.now() > deadline) { aborted = true; return 0; }
    if (depth === 0) return voronoi();
    const mb = mbuf[level], eb = ebuf[level];
    const mc = gen(0, mb);
    const ec = enemyAlive ? gen(1, eb) : 0;
    if (mc === 0 && ec === 0) return 0;
    if (mc === 0) return -WIN + level;
    if (ec === 0) { if (level === 0) rootCode = mb[0]; return WIN - level; }

    let best = -Infinity, bestCode = mb[0];
    for (let i = 0; i < mc; i++) {
      const m = mb[i];
      const mt = m >>> 3, md = (m >>> 1) & 3, mj = m & 1;
      let worst = Infinity, beta2 = beta;
      for (let j = 0; j < ec; j++) {
        const e = eb[j];
        const et = e >>> 3, ed = (e >>> 1) & 3, ej = e & 1;
        let val;
        if (et === mt) {
          val = 0; // 迎头相撞：双双出局
        } else {
          const ox = px[0], oy = py[0], od = pd[0], oj = pj[0];
          const ex = px[1], ey = py[1], ed0 = pd[1], ej0 = pj[1];
          px[0] = mt % W; py[0] = (mt - px[0]) / W; pd[0] = md; pj[0] = oj - mj;
          px[1] = et % W; py[1] = (et - px[1]) / W; pd[1] = ed; pj[1] = ej0 - ej;
          occ[mt] = 1; occ[et] = 1;
          val = maxNode(level + 1, depth - 1, alpha, beta2);
          occ[mt] = 0; occ[et] = 0;
          px[0] = ox; py[0] = oy; pd[0] = od; pj[0] = oj;
          px[1] = ex; py[1] = ey; pd[1] = ed0; pj[1] = ej0;
        }
        if (aborted) return 0;
        if (val < worst) worst = val;
        if (worst < beta2) beta2 = worst;
        if (beta2 <= alpha) break;
      }
      if (worst > best) { best = worst; bestCode = m; }
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    if (level === 0) rootCode = bestCode;
    return best;
  }

  // 迭代加深：每深一层都完整跑完才采纳结果
  let chosen = -1;
  for (let depth = 1; depth <= MAX_LEVEL; depth++) {
    aborted = false;
    rootCode = -1;
    const v = maxNode(0, depth, -Infinity, Infinity);
    if (aborted) break;
    if (rootCode >= 0) chosen = rootCode;
    if (Math.abs(v) >= WIN - 200) break;   // 已找到必胜/必败，更深无意义
    if (Date.now() > deadline) break;
  }

  if (chosen < 0) return me.dir;
  const md = (chosen >>> 1) & 3, mj = chosen & 1;
  return mj ? { dir: NAMES[md], jump: true } : NAMES[md];
}
