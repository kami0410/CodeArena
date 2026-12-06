// 新兵：只会炸箱子。身处危险就逃，安全时走到箱子旁边，确认有退路才放炸弹。
const D = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];

function blastCells(s, bx, by, range) {
  const out = [[bx, by]];
  for (const [, dx, dy] of D) {
    for (let r = 1; r <= range; r++) {
      const x = bx + dx * r, y = by + dy * r;
      const c = s.grid[y][x];
      if (c === 1) break;
      out.push([x, y]);
      if (c === 2) break;
    }
  }
  return out;
}

function dangerMap(s, extra) {
  const W = s.width, N = s.width * s.height;
  const t = new Array(N).fill(Infinity);
  const bombs = s.bombs.map((b) => ({ x: b.x, y: b.y, f: b.fuse, r: b.range })).concat(extra || []);
  for (let k = 0; k < 6; k++) {
    for (const a of bombs) for (const [x, y] of blastCells(s, a.x, a.y, a.r)) {
      for (const b of bombs) if (b !== a && b.x === x && b.y === y && b.f > a.f) b.f = a.f;
    }
  }
  for (const b of bombs) for (const [x, y] of blastCells(s, b.x, b.y, b.r)) t[y * W + x] = Math.min(t[y * W + x], b.f);
  const fire = new Array(N).fill(-1);
  for (const f of s.fire) fire[f.y * W + f.x] = Math.max(fire[f.y * W + f.x], f.ttl);
  const bombSet = new Set(bombs.map((b) => b.y * W + b.x));
  return { t, fire, bombSet };
}

function unsafe(dm, i, k) {
  if (dm.fire[i] >= 0 && k <= dm.fire[i]) return true;
  const f = dm.t[i];
  return f !== Infinity && k >= f - 1 && k <= f + 4;
}

function passable(s, dm, x, y) {
  return s.grid[y][x] === 0 && !dm.bombSet.has(y * s.width + x);
}

// 在 14 tick 内找一条通往"永久安全格"的路，返回第一步
function escape(s, dm, sx, sy) {
  const W = s.width;
  let frontier = [{ x: sx, y: sy, first: null }];
  const seen = new Set();
  for (let k = 0; k <= 14; k++) {
    for (const n of frontier) {
      const i = n.y * W + n.x;
      if (dm.t[i] === Infinity && !(dm.fire[i] >= k)) return n.first || 'stay';
    }
    const next = [];
    for (const n of frontier) {
      for (const [name, dx, dy] of [['stay', 0, 0], ...D]) {
        const x = n.x + dx, y = n.y + dy;
        if ((dx || dy) && !passable(s, dm, x, y)) continue;
        const key = (y * W + x) * 32 + k;
        if (seen.has(key)) continue;
        seen.add(key);
        if (unsafe(dm, y * W + x, k + 1)) continue;
        next.push({ x, y, first: n.first || name });
      }
    }
    frontier = next;
    if (!frontier.length) return null;
  }
  return null;
}

function act(s, memory) {
  const me = s.me;
  if (!me.alive) return null;
  const W = s.width;
  const dm = dangerMap(s);
  const here = me.y * W + me.x;
  if (dm.t[here] !== Infinity || dm.fire[here] >= 0) return { move: escape(s, dm, me.x, me.y) || 'stay' };

  const nearCrate = D.some(([, dx, dy]) => s.grid[me.y + dy][me.x + dx] === 2);
  if (nearCrate && me.bombsLeft > 0) {
    const dm2 = dangerMap(s, [{ x: me.x, y: me.y, f: s.rules.fuse, r: me.range }]);
    const mv = escape(s, dm2, me.x, me.y);
    if (mv && mv !== 'stay') return { move: mv, bomb: true };
  }

  // BFS 找最近的、挨着箱子的安全格
  const prev = new Map([[here, null]]);
  const q = [[me.x, me.y]];
  while (q.length) {
    const [x, y] = q.shift();
    const i = y * W + x;
    if (i !== here && D.some(([, dx, dy]) => s.grid[y + dy][x + dx] === 2)) {
      let c = i;
      while (prev.get(c) !== here) c = prev.get(c);
      const cx = c % W, cy = Math.floor(c / W);
      return { move: D.find(([, dx, dy]) => me.x + dx === cx && me.y + dy === cy)[0] };
    }
    for (const [, dx, dy] of D) {
      const nx = x + dx, ny = y + dy, ni = ny * W + nx;
      if (prev.has(ni) || !passable(s, dm, nx, ny) || unsafe(dm, ni, 1)) continue;
      prev.set(ni, i);
      q.push([nx, ny]);
    }
  }
  return { move: 'stay' };
}
