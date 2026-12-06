// 新兵：装到 70 就直线回港；脚下够多就挖，不够就朝最近的富矿走。下一格已经有自己人要去就原地等。造到 4 艘为止。
function act(state, memory) {
  const me = state.me, C = state.crystal, Wl = state.walls, moves = {};
  const free = (x, y) => x >= 0 && y >= 0 && x < state.width && y < state.height && !Wl[y][x];
  const toward = (s, tx, ty) => {
    const opts = [];
    if (tx > s.x) opts.push(['E', s.x + 1, s.y]); if (tx < s.x) opts.push(['W', s.x - 1, s.y]);
    if (ty > s.y) opts.push(['S', s.x, s.y + 1]); if (ty < s.y) opts.push(['N', s.x, s.y - 1]);
    for (const [d, x, y] of opts) if (free(x, y)) return d;
    for (const [d, x, y] of [['N', s.x, s.y - 1], ['S', s.x, s.y + 1], ['E', s.x + 1, s.y], ['W', s.x - 1, s.y]]) if (free(x, y)) return d;
    return 'X';
  };
  const taken = new Set();
  const D = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0], X: [0, 0] };
  const claim = (s, d) => {
    const k = `${s.x + D[d][0]},${s.y + D[d][1]}`;
    if (taken.has(k)) { d = 'X'; }
    taken.add(`${s.x + D[d][0]},${s.y + D[d][1]}`);
    moves[s.id] = d;
  };
  for (const s of me.ships) {
    if (s.cargo >= 70) { claim(s, toward(s, me.base.x, me.base.y)); continue; }
    if (C[s.y][s.x] >= 15) { claim(s, 'X'); continue; }
    let best = null, bd = 1e9;
    for (let y = 0; y < state.height; y++) for (let x = 0; x < state.width; x++) {
      if (C[y][x] < 40) continue;
      const d = Math.abs(x - s.x) + Math.abs(y - s.y);
      if (d < bd) { bd = d; best = [x, y]; }
    }
    claim(s, best ? toward(s, best[0], best[1]) : 'X');
  }
  return { moves, build: me.bank >= state.rules.shipCost && me.ships.length < 4 && state.tick < 220 && !taken.has(`${me.base.x},${me.base.y}`) };
}
