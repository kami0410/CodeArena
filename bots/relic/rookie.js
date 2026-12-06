// 新兵：旁边有看得见的敌人就打；不然每人朝最近的不归自己的遗迹直线走，到了就站着。从不发照明弹。
function act(state, memory) {
  const Wl = state.walls, moves = {};
  const free = (x, y) => x >= 0 && y >= 0 && x < state.width && y < state.height && !Wl[y][x];
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const toward = (u, t) => {
    const opts = [];
    if (t.x > u.x) opts.push(['E', u.x + 1, u.y]); if (t.x < u.x) opts.push(['W', u.x - 1, u.y]);
    if (t.y > u.y) opts.push(['S', u.x, u.y + 1]); if (t.y < u.y) opts.push(['N', u.x, u.y - 1]);
    for (const [d, x, y] of opts) if (free(x, y)) return d;
    for (const [d, x, y] of [['N', u.x, u.y - 1], ['S', u.x, u.y + 1], ['E', u.x + 1, u.y], ['W', u.x - 1, u.y]]) if (free(x, y)) return d;
    return 'X';
  };
  for (const u of state.me.units) {
    if (u.dead) continue;
    const foe = state.enemy.units.find((e) => dist(e, u) === 1);
    if (foe) { moves[u.id] = toward(u, foe); continue; }
    const targets = state.relics.filter((r) => r.owner !== 'me');
    const r = (targets.length ? targets : state.relics).slice().sort((a, b) => dist(a, u) - dist(b, u))[0];
    moves[u.id] = dist(r, u) === 0 ? 'X' : toward(u, r);
  }
  return { moves, flare: false };
}
