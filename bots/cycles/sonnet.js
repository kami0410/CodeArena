// Sonnet 5.5 · 光轨对决
// 核心思路：
// 1. 对我方每个走法（含跃迁）× 对手每个可能回复做同步一步推演：撞死 / 迎头相撞直接判负或判平。
// 2. 叶子用双源 BFS 的 Voronoi 领地差（我先到的格子 − 对手先到的格子）打分，对手回复取最坏值（保守极小化）。
// 3. 双方被光墙隔开后，改为在自己的封闭区域里用限时 DFS（少出口优先）求最长路径并沿计划执行，榨干每一格。
// 4. 跃迁有成本：只在能显著扩大领地、脱困或跨越封锁时使用；全程用 Date.now() 控制预算（~5ms）。
function act(state, memory) {
  const t0 = Date.now();
  const W = state.width, H = state.height, g = state.grid, me = state.me, en = state.enemy;
  const N = W * H;
  const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0];
  const NAMES = ['up', 'down', 'left', 'right'];
  const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const blocked = new Uint8Array(N);
  for (let y = 0; y < H; y++) { const r = g[y]; for (let x = 0; x < W; x++) if (r[x] !== 0) blocked[y * W + x] = 1; }
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

  const q = new Int32Array(N);
  const dm = new Int32Array(N), de = new Int32Array(N);
  function bfs(start, out) {
    out.fill(-1);
    let h = 0, t = 0;
    out[start] = 0; q[t++] = start;
    while (h < t) {
      const c = q[h++], x = c % W, nd = out[c] + 1;
      if (x > 0 && !blocked[c - 1] && out[c - 1] < 0) { out[c - 1] = nd; q[t++] = c - 1; }
      if (x < W - 1 && !blocked[c + 1] && out[c + 1] < 0) { out[c + 1] = nd; q[t++] = c + 1; }
      if (c >= W && !blocked[c - W] && out[c - W] < 0) { out[c - W] = nd; q[t++] = c - W; }
      if (c < N - W && !blocked[c + W] && out[c + W] < 0) { out[c + W] = nd; q[t++] = c + W; }
    }
    return t - 1;
  }
  function voronoi(a, b) {
    bfs(a, dm); bfs(b, de);
    let mine = 0, theirs = 0;
    for (let i = 0; i < N; i++) {
      if (blocked[i]) continue;
      const x = dm[i], y = de[i];
      if (x >= 0 && (y < 0 || x < y)) mine++;
      else if (y >= 0 && (x < 0 || y < x)) theirs++;
    }
    return [mine, theirs];
  }
  function movesOf(p, allowJump) {
    const out = [];
    for (let d = 0; d < 4; d++) {
      if (NAMES[d] === OPP[p.dir]) continue;
      for (let j = 0; j < (allowJump && p.jumps > 0 ? 2 : 1); j++) {
        const n = j + 1, x = p.x + DX[d] * n, y = p.y + DY[d] * n;
        if (!inb(x, y) || blocked[y * W + x]) continue;
        out.push({ d, jump: j === 1, x, y });
      }
    }
    return out;
  }
  function longest(start, deadline) {
    const seen = new Uint8Array(N);
    const cur = [], bestPath = [];
    let nodes = 0, stop = false;
    function dfs(c) {
      if (cur.length > bestPath.length) { bestPath.length = 0; for (const v of cur) bestPath.push(v); }
      if (stop) return;
      if ((++nodes & 127) === 0 && Date.now() > deadline) { stop = true; return; }
      const x = c % W;
      const list = [];
      for (let k = 0; k < 4; k++) {
        let n;
        if (k === 0) { if (x <= 0) continue; n = c - 1; }
        else if (k === 1) { if (x >= W - 1) continue; n = c + 1; }
        else if (k === 2) { if (c < W) continue; n = c - W; }
        else { if (c >= N - W) continue; n = c + W; }
        if (blocked[n] || seen[n]) continue;
        let deg = 0; const nx = n % W;
        if (nx > 0 && !blocked[n - 1] && !seen[n - 1]) deg++;
        if (nx < W - 1 && !blocked[n + 1] && !seen[n + 1]) deg++;
        if (n >= W && !blocked[n - W] && !seen[n - W]) deg++;
        if (n < N - W && !blocked[n + W] && !seen[n + W]) deg++;
        list.push(deg * 4096 + n);
      }
      list.sort((p, r) => p - r);
      for (const v of list) {
        const n = v & 4095;
        seen[n] = 1; cur.push(n);
        dfs(n);
        cur.pop(); seen[n] = 0;
        if (stop) return;
      }
    }
    seen[start] = 1;
    dfs(start);
    return bestPath;
  }

  const meIdx = me.y * W + me.x;
  const myMoves = movesOf(me, true);
  if (!myMoves.length) return me.dir;
  const enClose = Math.abs(en.x - me.x) + Math.abs(en.y - me.y) < 12;
  const enMoves = en.alive ? movesOf(en, enClose) : [];

  // 隔离判定：对手车头的任一邻格能否被我到达
  blocked[meIdx] = 0;
  bfs(meIdx, dm);
  blocked[meIdx] = 1;
  let separated = true;
  if (en.alive) for (let d = 0; d < 4; d++) {
    const x = en.x + DX[d], y = en.y + DY[d];
    if (inb(x, y) && !blocked[y * W + x] && dm[y * W + x] >= 0) { separated = false; break; }
  }
  if (en.alive && enMoves.length === 0 && en.jumps === 0) separated = true;

  const budgetEnd = t0 + 5;
  const JC = 12;

  if (separated) {
    const plan = memory.plan;
    if (plan && plan.length && memory.planFor === meIdx) {
      const nc = plan[0];
      const mv = myMoves.find((m) => !m.jump && m.y * W + m.x === nc);
      if (mv) { plan.shift(); memory.planFor = nc; return NAMES[mv.d]; }
    }
    const areas = myMoves.map((m) => {
      const c = m.y * W + m.x;
      blocked[c] = 1;
      const a = bfs(c, dm);
      blocked[c] = 0;
      return a;
    });
    let maxPlain = -1;
    myMoves.forEach((m, i) => { if (!m.jump && areas[i] > maxPlain) maxPlain = areas[i]; });
    const cands = [];
    myMoves.forEach((m, i) => {
      if (m.jump ? areas[i] > maxPlain + 12 : areas[i] >= maxPlain - 2) cands.push(m);
    });
    const per = Math.max(1, Math.floor((budgetEnd - Date.now()) / Math.max(1, cands.length)));
    let bestLen = -1e9, bestM = cands[0] || myMoves[0], bestPath = null;
    for (const m of cands) {
      const c = m.y * W + m.x;
      blocked[c] = 1;
      const path = longest(c, Date.now() + per);
      blocked[c] = 0;
      const len = path.length - (m.jump ? 10 : 0);
      if (len > bestLen) { bestLen = len; bestM = m; bestPath = path; }
    }
    memory.plan = bestPath; memory.planFor = bestM.y * W + bestM.x;
    return bestM.jump ? { dir: NAMES[bestM.d], jump: true } : NAMES[bestM.d];
  }

  memory.plan = null;
  let bestS = -Infinity, bestM = myMoves[0];
  for (const m of myMoves) {
    const mc = m.y * W + m.x;
    let worst = Infinity;
    const replies = enMoves.length ? enMoves : [null];
    for (const e of replies) {
      let v;
      if (e) {
        const ec = e.y * W + e.x;
        if (ec === mc) v = -60;
        else {
          blocked[mc] = 1; blocked[ec] = 1;
          const [a, b] = voronoi(mc, ec);
          blocked[mc] = 0; blocked[ec] = 0;
          v = a - b;
          if (a === 0) v -= 3000;
          if (b === 0) v += 3000;
        }
      } else {
        blocked[mc] = 1;
        const [a] = voronoi(mc, mc);
        blocked[mc] = 0;
        v = a;
      }
      if (v < worst) worst = v;
    }
    const s = worst - (m.jump ? JC : 0);
    if (s > bestS) { bestS = s; bestM = m; }
    if (Date.now() > budgetEnd) break;
  }
  return bestM.jump ? { dir: NAMES[bestM.d], jump: true } : NAMES[bestM.d];
}
