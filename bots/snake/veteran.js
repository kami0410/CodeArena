// 老兵：对每个可走方向做洪水填充看空间够不够；对方蛇头旁边的格子，
// 自己不比对方长就绝不去；血少或不比对方长时去抢最近的食物；尽量远离毒雾。
function act(state, memory) {
  const W = state.width, H = state.height, N = W * H;
  const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const me = state.me, en = state.enemy, z = state.hazard;
  const blocked = new Uint8Array(N);
  const mark = (s) => {
    if (!s.alive) return;
    const b = s.body, n = b.length;
    const grows = n >= 2 && b[n - 1][0] === b[n - 2][0] && b[n - 1][1] === b[n - 2][1];
    for (let k = 0; k < n - (grows ? 0 : 1); k++) {
      const [x, y] = b[k];
      if (x >= 0 && y >= 0 && x < W && y < H) blocked[y * W + x] = 1;
    }
  };
  mark(me); mark(en);
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const hazard = (x, y) => z > 0 && (x < z || y < z || x >= W - z || y >= H - z);
  const enNext = new Set();
  if (en.alive) for (const d in D) { const x = en.head[0] + D[d][0], y = en.head[1] + D[d][1]; if (inside(x, y)) enNext.add(y * W + x); }
  const food = new Set(state.food.map(([x, y]) => y * W + x));
  const q = new Int32Array(N), dist = new Int32Array(N);
  function flood(start) {
    dist.fill(-1);
    let h = 0, t = 0, nearFood = -1;
    dist[start] = 0; q[t++] = start;
    while (h < t) {
      const c = q[h++], x = c % W, y = (c / W) | 0;
      if (nearFood < 0 && food.has(c)) nearFood = dist[c];
      for (const d in D) {
        const nx = x + D[d][0], ny = y + D[d][1];
        if (!inside(nx, ny)) continue;
        const nc = ny * W + nx;
        if (blocked[nc] || dist[nc] >= 0) continue;
        dist[nc] = dist[c] + 1; q[t++] = nc;
      }
    }
    return { area: t, nearFood };
  }
  const hungry = me.health < 45 || me.length <= en.length + 1;
  let best = null;
  for (const d in D) {
    if (d === OPP[me.dir] && me.length > 1) continue;
    const x = me.head[0] + D[d][0], y = me.head[1] + D[d][1];
    if (!inside(x, y)) continue;
    const c = y * W + x;
    if (blocked[c]) continue;
    blocked[c] = 1;
    const f = flood(c);
    blocked[c] = 0;
    let s = Math.min(f.area, me.length * 2) * 10;
    if (f.area < me.length) s -= 3000;
    if (enNext.has(c)) s += me.length > en.length ? 200 : -5000;
    if (hazard(x, y)) s -= 300;
    const fd = food.has(c) ? 0 : f.nearFood;
    if (fd >= 0) s -= fd * (hungry ? 25 : 4);
    if (me.health - 1 <= fd) s -= 2000;
    s -= (Math.abs(x - (W - 1) / 2) + Math.abs(y - (H - 1) / 2)) * 2;
    if (!best || s > best.s) best = { d, s };
  }
  return best ? best.d : me.dir;
}
