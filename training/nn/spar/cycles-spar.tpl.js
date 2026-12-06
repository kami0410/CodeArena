// 光轨陪练：STYLE = rammer（冲脸找迎头相撞，学真人）/ cutter（抢在对手前面横切）/ hugger（贴墙省跃迁的苟活型）
const STYLE = '__STYLE__';
const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0], NM = ['up', 'down', 'left', 'right'], DI = { up: 0, down: 1, left: 2, right: 3 }, OP = [1, 0, 3, 2];
function act(s, memory) {
  const W = s.width, H = s.height, N = W * H, me = s.me, en = s.enemy;
  const occ = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) occ[y * W + x] = s.grid[y][x] ? 1 : 0;
  const q = new Int32Array(N);
  function bfs(src, out, extraBlock) {
    out.fill(-1); let h = 0, t = 0; out[src] = 0; q[t++] = src;
    while (h < t) { const c = q[h++], x = c % W, d = out[c] + 1;
      for (let k = 0; k < 4; k++) { const nx = x + DX[k], ny = ((c / W) | 0) + DY[k]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx; if (occ[j] || out[j] >= 0 || j === extraBlock) continue; out[j] = d; q[t++] = j; } }
    return t;
  }
  const md = DI[me.dir], ed = DI[en.dir], a = me.y * W + me.x, b = en.y * W + en.x;
  const enNext = new Set();
  for (let k = 0; k < 4; k++) { if (k === OP[ed]) continue; const nx = en.x + DX[k], ny = en.y + DY[k]; if (nx >= 0 && ny >= 0 && nx < W && ny < H && !occ[ny * W + nx]) enNext.add(ny * W + nx); }
  const dE = new Int32Array(N); const enArea = en.alive ? bfs(b, dE, -1) : 0;
  const cands = [];
  for (let k = 0; k < 4; k++) {
    if (k === OP[md]) continue;
    for (const j of [false, true]) {
      if (j && me.jumps <= 0) continue;
      const n = j ? 2 : 1, nx = me.x + DX[k] * n, ny = me.y + DY[k] * n;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const c = ny * W + nx; if (occ[c]) continue;
      cands.push({ k, j, c });
    }
  }
  if (!cands.length) return me.dir;
  const dM = new Int32Array(N);
  let best = null, bv = -1e18;
  for (const m of cands) {
    occ[m.c] = 1; const area = bfs(m.c, dM, -1); occ[m.c] = 0;
    let v = Math.min(area, 400) * 10;
    if (area < 30 && area < enArea) v -= 5000;
    const hit = enNext.has(m.c);
    if (STYLE === 'hugger') {
      if (hit) v -= 3000;
      let walls = 0; const x = m.c % W, y = (m.c / W) | 0;
      for (let k = 0; k < 4; k++) { const nx = x + DX[k], ny = y + DY[k]; if (nx < 0 || ny < 0 || nx >= W || ny >= H || occ[ny * W + nx]) walls++; }
      v += walls * 3 + (m.k === md ? 1 : 0);
      if (m.j) v -= area > 60 ? 4000 : 0;
    } else {
      // 目标：rammer 盯对手车头前一格；cutter 盯对手前进路线上我先到的格子
      let tgt = -1;
      if (STYLE === 'rammer') { const tx = en.x + DX[ed], ty = en.y + DY[ed]; tgt = (tx >= 0 && ty >= 0 && tx < W && ty < H) ? ty * W + tx : b; }
      else { for (let s2 = 2; s2 < 30; s2++) { const tx = en.x + DX[ed] * s2, ty = en.y + DY[ed] * s2; if (tx < 0 || ty < 0 || tx >= W || ty >= H || occ[ty * W + tx]) break; const t2 = ty * W + tx; occ[m.c] = 1; bfs(m.c, dM, -1); occ[m.c] = 0; if (dM[t2] >= 0 && dM[t2] + 1 < s2) { tgt = t2; break; } } if (tgt < 0) tgt = b; }
      occ[m.c] = 1; bfs(m.c, dM, -1); occ[m.c] = 0;
      let dist = dM[tgt]; if (dist < 0) { let bd = 1e9; for (let k = 0; k < 4; k++) { const nx = (tgt % W) + DX[k], ny = ((tgt / W) | 0) + DY[k]; if (nx >= 0 && ny >= 0 && nx < W && ny < H) { const j2 = ny * W + nx; if (dM[j2] >= 0 && dM[j2] < bd) bd = dM[j2]; } } dist = bd < 1e9 ? bd + 1 : 200; }
      v -= dist * 25;
      if (hit && STYLE === 'rammer') v += area >= 20 || area < enArea ? 2500 : 0;
      if (hit && STYLE === 'cutter') v -= 1000;
      if (m.j) v -= 60;
    }
    if (v > bv) { bv = v; best = m; }
  }
  return best.j ? { dir: NM[best.k], jump: true } : NM[best.k];
}
