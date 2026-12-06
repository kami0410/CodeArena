// 新兵：每 5 回合从兵最多的星，派兵去打"守军 + 航程"最小的目标。
function act(state, memory) {
  const mine = state.planets.filter((p) => p.owner === 1);
  const others = state.planets.filter((p) => p.owner !== 1);
  if (!mine.length || !others.length || state.tick % 5) return [];
  const src = mine.reduce((a, b) => (b.ships > a.ships ? b : a));
  const target = others.reduce((a, b) => (b.ships + state.turns[src.id][b.id] < a.ships + state.turns[src.id][a.id] ? b : a));
  if (src.ships > target.ships + 5) return [{ from: src.id, to: target.id, ships: target.ships + 5 }];
  return [];
}
