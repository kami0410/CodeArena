// 新兵：0 号追球就踢向球门；1 号守在自家门前，球近了才上去解围。
function act(state, memory) {
  const b = state.ball;
  return state.me.map((p, i) => {
    if (i === 1) {
      if (b.x < 300) return { move: { x: b.x - p.x, y: b.y - p.y }, kick: true };
      const tx = 90, ty = Math.max(230, Math.min(370, b.y));
      return { move: { x: (tx - p.x) / 20, y: (ty - p.y) / 20 } };
    }
    return { move: { x: b.x - p.x, y: b.y - p.y }, kick: true };
  });
}
