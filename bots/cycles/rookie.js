// 新兵：能直走就直走，前面快撞了就转向直线空间最长的方向。
function act(state, memory) {
  const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const me = state.me, g = state.grid;
  const free = (x, y) => x >= 0 && y >= 0 && x < state.width && y < state.height && g[y][x] === 0;
  const run = (d) => {
    let n = 0, x = me.x, y = me.y;
    while (n < 40) { x += D[d][0]; y += D[d][1]; if (!free(x, y)) break; n++; }
    return n;
  };
  if (run(me.dir) > 3) return me.dir;
  let best = me.dir, bestN = -1;
  for (const d of Object.keys(D)) {
    if (d === OPP[me.dir]) continue;
    const n = run(d);
    if (n > bestN) { bestN = n; best = d; }
  }
  return best;
}
