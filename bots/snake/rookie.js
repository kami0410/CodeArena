// 新兵：不撞墙、不撞身体，往最近的食物走。
function act(state, memory) {
  const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const [hx, hy] = state.me.head;
  const safe = (x, y) => x >= 0 && y >= 0 && x < state.width && y < state.height && (state.grid[y][x] === 0 || state.grid[y][x] === 3);
  let best = state.me.dir, bestD = Infinity;
  for (const d in D) {
    const x = hx + D[d][0], y = hy + D[d][1];
    if (!safe(x, y)) continue;
    const dist = Math.min(...state.food.map(([fx, fy]) => Math.abs(fx - x) + Math.abs(fy - y)), 99);
    if (dist < bestD) { bestD = dist; best = d; }
  }
  return best;
}
