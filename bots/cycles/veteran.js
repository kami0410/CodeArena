// 老兵：对每个候选走法做双方 BFS，按"离我更近的格子数 − 离对手更近的格子数"打分；
// 避免与对手抢同一格；被困时用跃迁脱身。
function act(state, memory) {
  const W = state.width, H = state.height, g = state.grid, me = state.me, en = state.enemy;
  const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const N = W * H;
  const blocked = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] !== 0) blocked[y * W + x] = 1;
  const free = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !blocked[y * W + x];

  const enemyNext = new Set();
  if (en.alive) for (const d of Object.keys(D)) {
    const x = en.x + D[d][0], y = en.y + D[d][1];
    if (free(x, y)) enemyNext.add(y * W + x);
  }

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

  function evaluate(c) {
    blocked[c] = 1;
    const area = bfs(c, dm);
    let mine = area, theirs = 0;
    if (en.alive) {
      bfs(en.y * W + en.x, de);
      mine = 0;
      for (let i = 0; i < N; i++) {
        if (blocked[i]) continue;
        const a = dm[i], b = de[i];
        if (a >= 0 && (b < 0 || a < b)) mine++;
        else if (b >= 0 && (a < 0 || b < a)) theirs++;
      }
    }
    blocked[c] = 0;
    return { score: mine - theirs + area * 0.05, area };
  }

  const cands = [];
  for (const d of Object.keys(D)) {
    if (d === OPP[me.dir]) continue;
    for (const jump of me.jumps > 0 ? [false, true] : [false]) {
      const n = jump ? 2 : 1;
      const x = me.x + D[d][0] * n, y = me.y + D[d][1] * n;
      if (!free(x, y)) continue;
      const c = y * W + x;
      const ev = evaluate(c);
      let s = ev.score - (jump ? 25 : 0);
      if (enemyNext.has(c)) s -= 2000;
      if (ev.area < 2) s -= 5000;
      cands.push({ d, jump, s });
    }
  }
  if (!cands.length) return me.dir;
  cands.sort((a, b) => b.s - a.s);
  const best = cands[0];
  return best.jump ? { dir: best.d, jump: true } : best.d;
}
