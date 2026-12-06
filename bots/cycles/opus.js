// Opus 5.5 · 光轨对决
// 1. 同一片区域：同时行动的极小极大搜索（我先选、对手针对我选），叶子用 Voronoi 领地差评估，
//    迭代加深，每 tick 控制在约 16 毫秒。迎头相撞按平局计。
// 2. 被隔开后：求生模式，按"可达面积 → 贴墙程度"填满自己的区域；剩余空间小时做穷举最长路径。
// 3. 跃迁作为候选走法参与根节点搜索，用来切断对手或脱困，平时省着用。

const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0], DN = ['up', 'down', 'left', 'right'], OPPI = [1, 0, 3, 2];

function act(s, memory) {
  const t0 = Date.now();
  const W = s.width, Hh = s.height, N = W * Hh;
  const me = s.me, en = s.enemy;
  if (!me.alive) return null;
  const occ = new Uint8Array(N);
  for (let y = 0; y < Hh; y++) { const row = s.grid[y]; for (let x = 0; x < W; x++) if (row[x] !== 0) occ[y * W + x] = 1; }
  const dirIdx = (d) => DN.indexOf(d);
  const q = new Int32Array(N), da = new Int32Array(N), db = new Int32Array(N);

  function bfs(start, out) {
    out.fill(-1);
    let h = 0, t = 0;
    out[start] = 0; q[t++] = start;
    while (h < t) {
      const c = q[h++], x = c % W, nd = out[c] + 1;
      if (x > 0 && !occ[c - 1] && out[c - 1] < 0) { out[c - 1] = nd; q[t++] = c - 1; }
      if (x < W - 1 && !occ[c + 1] && out[c + 1] < 0) { out[c + 1] = nd; q[t++] = c + 1; }
      if (c >= W && !occ[c - W] && out[c - W] < 0) { out[c - W] = nd; q[t++] = c - W; }
      if (c < N - W && !occ[c + W] && out[c + W] < 0) { out[c + W] = nd; q[t++] = c + W; }
    }
    return t - 1;
  }

  // 走法：返回 [目标格, 方向序号, 是否跃迁]
  function moves(pos, dir, jumps, allowJump) {
    const out = [];
    const x = pos % W, y = (pos / W) | 0;
    for (let d = 0; d < 4; d++) {
      if (d === OPPI[dir]) continue;
      const nx = x + DX[d], ny = y + DY[d];
      if (nx >= 0 && ny >= 0 && nx < W && ny < Hh && !occ[ny * W + nx]) out.push([ny * W + nx, d, false]);
      if (allowJump && jumps > 0) {
        const jx = x + DX[d] * 2, jy = y + DY[d] * 2;
        if (jx >= 0 && jy >= 0 && jx < W && jy < Hh && !occ[jy * W + jx]) out.push([jy * W + jx, d, true]);
      }
    }
    return out;
  }

  // Voronoi 评估（我视角）
  function evaluate(a, b) {
    bfs(a, da); bfs(b, db);
    let mine = 0, theirs = 0, meet = false;
    for (let i = 0; i < N; i++) {
      if (occ[i]) continue;
      const x = da[i], y = db[i];
      if (x >= 0 && y >= 0) { meet = true; if (x < y) mine++; else if (y < x) theirs++; }
      else if (x >= 0) mine++;
      else if (y >= 0) theirs++;
    }
    // 被隔开时差值就是最终胜负的关键，放大
    return meet ? mine - theirs : (mine - theirs) * 1.6 + (mine > theirs ? 40 : mine < theirs ? -40 : 0);
  }

  const WIN = 1e6;
  let deadline = t0 + 10, timeout = false;

  // 同时行动的一层：max over 我的走法 of min over 对手走法
  function search(a, ad, aj, b, bd, bj, depth, alpha, beta, root) {
    if (Date.now() > deadline) { timeout = true; return 0; }
    const ma = moves(a, ad, aj, root), mb = moves(b, bd, bj, root);
    if (!ma.length && !mb.length) return 0;
    if (!ma.length) return -WIN + 10 - depth;
    if (!mb.length) return WIN - 10 + depth;
    let bestV = -Infinity, bestM = null;
    for (const m of ma) {
      let worst = Infinity;
      for (const n of mb) {
        let v;
        if (m[0] === n[0]) v = 0; // 迎头相撞，双双出局
        else {
          occ[m[0]] = 1; occ[n[0]] = 1;
          v = depth <= 1 ? evaluate(m[0], n[0]) : search(m[0], m[1], aj - (m[2] ? 1 : 0), n[0], n[1], bj - (n[2] ? 1 : 0), depth - 1, Math.max(alpha, bestV), worst, false);
          occ[m[0]] = 0; occ[n[0]] = 0;
          if (n[2]) v += 6; // 对手用掉跃迁对我有利
        }
        if (v < worst) worst = v;
        if (worst <= bestV || worst <= alpha) break;
        if (timeout) return 0;
      }
      if (m[2]) worst -= 8; // 跃迁很宝贵
      if (worst > bestV) { bestV = worst; bestM = m; }
      if (bestV >= beta) break;
    }
    if (root) search.best = bestM;
    return bestV;
  }

  const a0 = me.y * W + me.x, b0 = en.y * W + en.x;
  const ad = dirIdx(me.dir), bd = dirIdx(en.dir);

  // 是否与对手连通
  let connected = false;
  if (en.alive) {
    bfs(a0, da);
    for (let d = 0; d < 4; d++) {
      const nx = en.x + DX[d], ny = en.y + DY[d];
      if (nx >= 0 && ny >= 0 && nx < W && ny < Hh && da[ny * W + nx] >= 0) { connected = true; break; }
    }
  }

  if (connected) {
    let choice = null;
    for (let depth = 1; depth <= 8; depth++) {
      timeout = false;
      search.best = null;
      search(a0, ad, me.jumps, b0, bd, en.jumps, depth, -Infinity, Infinity, true);
      if (timeout) break;
      if (search.best) choice = search.best;
      if (Date.now() - t0 > 4) break;
    }
    if (choice) return choice[2] ? { dir: DN[choice[1]], jump: true } : DN[choice[1]];
  }

  // —— 求生模式：贴墙填充 ——
  const cand = moves(a0, ad, me.jumps, true);
  if (!cand.length) return me.dir;
  let best = null;
  for (const m of cand) {
    occ[m[0]] = 1;
    const area = bfs(m[0], da) + 1;
    let walls = 0;
    const x = m[0] % W, y = (m[0] / W) | 0;
    for (let d = 0; d < 4; d++) { const nx = x + DX[d], ny = y + DY[d]; if (nx < 0 || ny < 0 || nx >= W || ny >= Hh || occ[ny * W + nx]) walls++; }
    occ[m[0]] = 0;
    const sc = area * 10 + walls - (m[2] ? 25 : 0);
    if (!best || sc > best.sc) best = { sc, m, area };
  }
  // 空间小时穷举最长路径
  if (best.area <= 40) {
    deadline = t0 + 12;
    let bestLen = -1, bestMove = best.m;
    const dfs = (pos, len) => {
      if (Date.now() > deadline) return len;
      let mx = len;
      const x = pos % W, y = (pos / W) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
        const c = ny * W + nx;
        if (occ[c]) continue;
        occ[c] = 1;
        const v = dfs(c, len + 1);
        occ[c] = 0;
        if (v > mx) mx = v;
        if (mx >= best.area) break;
      }
      return mx;
    };
    for (const m of cand) {
      if (m[2]) continue;
      occ[m[0]] = 1;
      const v = dfs(m[0], 1);
      occ[m[0]] = 0;
      if (v > bestLen) { bestLen = v; bestMove = m; }
    }
    best.m = bestMove;
  }
  return best.m[2] ? { dir: DN[best.m[1]], jump: true } : DN[best.m[1]];
}
