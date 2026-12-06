// 老兵：每个方向做洪水填充看空间够不够；任何不比我短的蛇头旁边的格子绝不去；
// 血少或不够长时抢最近的食物；远离毒雾，偏向场地中央。
function act(state, memory) {
  const W = state.width, H = state.height, N = W * H;
  const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const me = state.me, foes = state.enemies, z = state.hazard;
  const blocked = new Uint8Array(N);
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const mark = (s) => {
    const b = s.body, n = b.length;
    const grows = n >= 2 && b[n - 1][0] === b[n - 2][0] && b[n - 1][1] === b[n - 2][1];
    for (let k = 0; k < n - (grows ? 0 : 1); k++) { const [x, y] = b[k]; if (inside(x, y)) blocked[y * W + x] = 1; }
  };
  mark(me); for (const e of foes) mark(e);
  const hazard = (x, y) => z > 0 && (x < z || y < z || x >= W - z || y >= H - z);
  const danger = new Map(); // 格子 → 能走到这格的最长敌人长度
  for (const e of foes) for (const d in D) {
    const x = e.head[0] + D[d][0], y = e.head[1] + D[d][1];
    if (inside(x, y)) danger.set(y * W + x, Math.max(danger.get(y * W + x) || 0, e.length));
  }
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
  const longest = Math.max(0, ...foes.map((e) => e.length));
  const hungry = me.health < 50 || me.length <= longest + 1;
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
    const dl = danger.get(c);
    if (dl) s += me.length > dl ? 100 : -5000;
    if (hazard(x, y)) s -= 300;
    const fd = food.has(c) ? 0 : f.nearFood;
    if (fd >= 0) s -= fd * (hungry ? 25 : 4);
    if (me.health - 1 <= fd) s -= 2000;
    s -= (Math.abs(x - (W - 1) / 2) + Math.abs(y - (H - 1) / 2)) * 2;
    if (!best || s > best.s) best = { d, s };
  }
  return best ? best.d : me.dir;
}
