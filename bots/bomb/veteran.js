// 老兵：计算连锁爆炸时间表，逃生优先；抢强化；对手在火线上且自己有退路就放炸弹；
// 提防缩圈；没箱子可炸时主动逼近对手。
const D = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];

function spiral(W, H) {
  const out = [];
  let x0 = 1, y0 = 1, x1 = W - 2, y1 = H - 2;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) out.push([x, y0]);
    for (let y = y0 + 1; y <= y1; y++) out.push([x1, y]);
    if (y0 < y1) for (let x = x1 - 1; x >= x0; x--) out.push([x, y1]);
    if (x0 < x1) for (let y = y1 - 1; y > y0; y--) out.push([x0, y]);
    x0++; y0++; x1--; y1--;
  }
  return out;
}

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

function dangerMap(s, extra, memory) {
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
  // 缩圈：把即将被封的格子当作危险
  const sd = new Set();
  const left = s.suddenDeath.startsAt - s.tick;
  if (s.suddenDeath.next && left < 30) {
    memory.sp = memory.sp || spiral(W, s.height);
    const sp = memory.sp;
    let start = sp.findIndex(([x, y]) => x === s.suddenDeath.next.x && y === s.suddenDeath.next.y);
    if (start < 0) start = 0;
    const ahead = s.suddenDeath.started ? 16 : 6;
    for (let k = start; k < Math.min(sp.length, start + ahead); k++) sd.add(sp[k][1] * W + sp[k][0]);
  }
  const bombSet = new Set(bombs.map((b) => b.y * W + b.x));
  return { t, fire, bombSet, sd };
}

function unsafe(dm, i, k) {
  if (dm.sd.has(i)) return true;
  if (dm.fire[i] >= 0 && k <= dm.fire[i]) return true;
  const f = dm.t[i];
  return f !== Infinity && k >= f - 1 && k <= f + 4;
}

function passable(s, dm, x, y) {
  return s.grid[y][x] === 0 && !dm.bombSet.has(y * s.width + x);
}

function escape(s, dm, sx, sy) {
  const W = s.width;
  let frontier = [{ x: sx, y: sy, first: null }];
  const seen = new Set();
  for (let k = 0; k <= 16; k++) {
    for (const n of frontier) {
      const i = n.y * W + n.x;
      if (dm.t[i] === Infinity && !dm.sd.has(i) && !(dm.fire[i] >= k)) return n.first || 'stay';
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

// 从我出发的安全 BFS，按打分挑一个目标格，返回第一步
function seek(s, dm, score) {
  const W = s.width, me = s.me, here = me.y * W + me.x;
  const prev = new Map([[here, null]]);
  const dist = new Map([[here, 0]]);
  const q = [here];
  let best = null, bestS = -Infinity;
  while (q.length) {
    const i = q.shift();
    const x = i % W, y = Math.floor(i / W), d = dist.get(i);
    if (i !== here) {
      const sc = score(x, y, d);
      if (sc > bestS) { bestS = sc; best = i; }
    }
    for (const [, dx, dy] of D) {
      const nx = x + dx, ny = y + dy, ni = ny * W + nx;
      if (prev.has(ni) || !passable(s, dm, nx, ny) || unsafe(dm, ni, d + 1)) continue;
      prev.set(ni, i);
      dist.set(ni, d + 1);
      q.push(ni);
    }
  }
  if (best === null || bestS <= 0) return null;
  let c = best;
  while (prev.get(c) !== here) c = prev.get(c);
  const cx = c % W, cy = Math.floor(c / W);
  return D.find(([, dx, dy]) => me.x + dx === cx && me.y + dy === cy)[0];
}

function act(s, memory) {
  const me = s.me, en = s.enemy;
  if (!me.alive) return null;
  const W = s.width;
  const dm = dangerMap(s, null, memory);
  const here = me.y * W + me.x;

  if (unsafe(dm, here, 0) || dm.t[here] !== Infinity) return { move: escape(s, dm, me.x, me.y) || 'stay' };

  // 放炸弹的价值：能炸到的箱子数 + 对手在火线上
  if (me.bombsLeft > 0) {
    const cells = blastCells(s, me.x, me.y, me.range);
    const crates = cells.filter(([x, y]) => s.grid[y][x] === 2).length;
    const hitsEnemy = en.alive && cells.some(([x, y]) => x === en.x && y === en.y);
    const enemyClose = en.alive && Math.abs(en.x - me.x) + Math.abs(en.y - me.y) <= 3;
    if (crates > 0 || hitsEnemy || (enemyClose && me.bombsLeft > 1)) {
      const dm2 = dangerMap(s, [{ x: me.x, y: me.y, f: s.rules.fuse, r: me.range }], memory);
      const mv = escape(s, dm2, me.x, me.y);
      if (mv && mv !== 'stay') return { move: mv, bomb: true };
    }
  }

  const cratesLeft = s.grid.some((row) => row.includes(2));
  const strong = me.range >= 4 || me.maxBombs >= 3;
  const mv = seek(s, dm, (x, y, d) => {
    let sc = 0;
    if (s.powerups.some((u) => u.x === x && u.y === y)) sc += 60;
    const adjCrates = D.filter(([, dx, dy]) => s.grid[y + dy] && s.grid[y + dy][x + dx] === 2).length;
    sc += adjCrates * 12;
    if (en.alive && (!cratesLeft || strong)) {
      const ed = Math.abs(en.x - x) + Math.abs(en.y - y);
      if (x === en.x || y === en.y) sc += Math.max(0, 30 - ed * 4);
      else sc += Math.max(0, 14 - ed * 2);
    }
    // 靠近中心，躲开缩圈
    if (s.suddenDeath.started || s.suddenDeath.startsAt - s.tick < 60) sc += 20 - (Math.abs(x - 7) + Math.abs(y - 6)) * 2;
    return sc - d * 3;
  });
  return { move: mv || 'stay' };
}
