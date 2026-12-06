// Sonnet 5.5 · 爆破迷宫
// 核心思路：
// 1. 精确时间线：按引擎规则模拟连锁爆炸（含箱子被炸开后火线变长）与缩圈，得到每格每 tick 的危险表。
// 2. 生存 DP：在 (格子, 时间) 空间里反向推算"能活到最后"的状态；只走活得下去的路，并假设对手此刻就会在脚下放弹（保守）。
// 3. 目标搜索：在安全的时空 BFS 里找 强化道具 / 能炸多箱子且放完有退路的放弹点，按收益-距离选最优。
// 4. 围杀检测：若放弹后，对手所有可达位置都无法存活，则判定必杀，优先执行。
// 5. 没有目标时向对手施压/占据最晚被缩圈的中心区域。
const W = 15, H = 13, N = W * H, HZ = 36, KM = 14;
const OFF = [-W, W, -1, 1];
const NM = ['up', 'down', 'left', 'right', 'stay'];

function spiralList() {
  const out = [];
  let x0 = 1, y0 = 1, x1 = W - 2, y1 = H - 2;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) out.push(y0 * W + x);
    for (let y = y0 + 1; y <= y1; y++) out.push(y * W + x1);
    if (y0 < y1) for (let x = x1 - 1; x >= x0; x--) out.push(y1 * W + x);
    if (x0 < x1) for (let y = y1 - 1; y > y0; y--) out.push(y * W + x0);
    x0++; y0++; x1--; y1--;
  }
  return out;
}

// 模拟所有炸弹（含连锁），返回危险表 dng[k*N+c]
function timeline(grid0, bombs, fires) {
  const dng = new Uint8Array((HZ + 1) * N);
  for (const f of fires) for (let k = 1; k < f.ttl && k <= HZ; k++) dng[k * N + f.c] = 1;
  const g = grid0.slice();
  const nb = bombs.length;
  const t = bombs.map((b) => b.f);
  const done = new Uint8Array(nb);
  const at = new Int16Array(N).fill(-1);
  for (let i = 0; i < nb; i++) at[bombs[i].c] = i;
  for (;;) {
    let ti = -1, tm = 1e9;
    for (let i = 0; i < nb; i++) if (!done[i] && t[i] < tm) { tm = t[i]; ti = i; }
    if (ti < 0 || tm > HZ) break;
    const q = [ti];
    done[ti] = 1;
    while (q.length) {
      const i = q.shift();
      const b = bombs[i];
      const mark = (c) => { for (let k = tm; k <= tm + 3 && k <= HZ; k++) dng[k * N + c] = 1; };
      mark(b.c);
      for (let d = 0; d < 4; d++) {
        let c = b.c;
        for (let r = 1; r <= b.r; r++) {
          c += OFF[d];
          const v = g[c];
          if (v === 1) break;
          mark(c);
          if (v === 2) { g[c] = 0; break; }
          const j = at[c];
          if (j >= 0 && !done[j]) { done[j] = 1; t[j] = tm; q.push(j); }
        }
      }
    }
  }
  return dng;
}

function survive(grid0, dng, ct, pass) {
  const A = new Uint8Array((HZ + 1) * N);
  for (let k = HZ; k >= 0; k--) {
    const kb = k * N, nb = (k + 1) * N;
    for (let c = 0; c < N; c++) {
      if (grid0[c] === 1) continue;
      if (dng[kb + c] || k >= ct[c]) continue;
      if (k === HZ) { A[kb + c] = 1; continue; }
      let ok = A[nb + c];
      if (!ok) {
        for (let d = 0; d < 4; d++) {
          const n = c + OFF[d];
          if (pass[n] && A[nb + n]) { ok = 1; break; }
        }
      }
      A[kb + c] = ok;
    }
  }
  return A;
}

function act(s, memory) {
  const t0 = Date.now();
  const me = s.me, en = s.enemy;
  if (!me.alive) return 'stay';
  if (!memory.sp) memory.sp = spiralList();
  const grid0 = new Uint8Array(N);
  let cratesLeft = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = s.grid[y][x]; grid0[y * W + x] = v; if (v === 2) cratesLeft++; }
  const mc = me.y * W + me.x, ec = en.y * W + en.x;

  // 缩圈关闭时间表
  const ct = new Int16Array(N).fill(999);
  {
    const sd = s.suddenDeath;
    if (sd.next) {
      const sp = memory.sp;
      let i0 = sp.indexOf(sd.next.y * W + sd.next.x);
      if (i0 < 0) i0 = 0;
      let E = s.tick < sd.startsAt ? sd.startsAt : s.tick + 1;
      if (E > sd.startsAt && (E - sd.startsAt) % sd.every) E += sd.every - ((E - sd.startsAt) % sd.every);
      let j = 0;
      for (let i = i0; i < sp.length; i++) {
        const c = sp[i];
        if (grid0[c] === 1) continue;
        const k = E + j * sd.every - s.tick;
        if (k > HZ) break;
        ct[c] = k;
        j++;
      }
    }
  }

  const realBombs = s.bombs.map((b) => ({ c: b.y * W + b.x, f: b.fuse, r: b.range, mine: b.mine }));
  const fires = s.fire.map((f) => ({ c: f.y * W + f.x, ttl: f.ttl }));
  const passOf = (list) => {
    const p = new Uint8Array(N);
    for (let c = 0; c < N; c++) p[c] = grid0[c] === 0 ? 1 : 0;
    for (const b of list) p[b.c] = 0;
    return p;
  };
  const mdist = Math.abs(me.x - en.x) + Math.abs(me.y - en.y);
  const enHyp = en.alive && en.bombsLeft > 0 && !realBombs.some((b) => b.c === ec) && mdist <= 10
    ? { c: ec, f: 20, r: en.range } : null;

  // 静态距离（对手出发，忽略炸弹）
  const de = new Int16Array(N).fill(999);
  {
    const q = [ec]; de[ec] = 0;
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      for (let d = 0; d < 4; d++) { const n = c + OFF[d]; if (grid0[n] === 0 && de[n] === 999) { de[n] = de[c] + 1; q.push(n); } }
    }
  }

  // 选定危险模型：保守（对手可能马上放弹）优先
  let bombsB = enHyp ? realBombs.concat([enHyp]) : realBombs;
  let dng = timeline(grid0, bombsB, fires);
  let pass = passOf(bombsB);
  let A = survive(grid0, dng, ct, pass);
  if (!A[mc]) {
    bombsB = realBombs;
    dng = timeline(grid0, bombsB, fires);
    pass = passOf(bombsB);
    A = survive(grid0, dng, ct, pass);
  }
  if (!A[mc]) {
    // 无路可逃：选择危险最晚到来的方向
    let best = 4, bs = -1;
    for (let d = 0; d < 5; d++) {
      const n = d < 4 ? mc + OFF[d] : mc;
      if (d < 4 && !pass[n]) continue;
      let k = 1;
      while (k <= HZ && !dng[k * N + n] && k < ct[n]) k++;
      if (k > bs) { bs = k; best = d; }
    }
    return { move: NM[best], bomb: false };
  }

  // 我方时空 BFS
  const reach = new Uint8Array((KM + 1) * N);
  const first = new Int8Array((KM + 1) * N);
  const arr = new Int16Array(N).fill(999);
  const fm = new Int8Array(N);
  let layer = [mc];
  reach[mc] = 1; arr[mc] = 0; fm[mc] = 4; first[mc] = 4;
  const layers = [layer];
  for (let k = 0; k < KM; k++) {
    const nxt = [];
    for (const c of layer) {
      for (let d = 4; d >= 0; d--) {
        const n = d < 4 ? c + OFF[d] : c;
        if (d < 4 && !pass[n]) continue;
        const ni = (k + 1) * N + n;
        if (!A[ni] || reach[ni]) continue;
        reach[ni] = 1;
        first[ni] = k === 0 ? d : first[k * N + c];
        nxt.push(n);
        if (arr[n] === 999) { arr[n] = k + 1; fm[n] = first[ni]; }
      }
    }
    layer = nxt;
    layers.push(layer);
    if (!layer.length) break;
  }

  // 对手可达（不考虑我方炸弹）
  const ER = new Uint8Array((KM + 1) * N);
  const erCount = new Int16Array(KM + 1);
  {
    let l = [ec]; ER[ec] = 1; erCount[0] = 1;
    for (let k = 0; k < KM; k++) {
      const nx = [];
      for (const c of l) for (let d = 4; d >= 0; d--) {
        const n = d < 4 ? c + OFF[d] : c;
        if (d < 4 && !pass[n] && !(realBombs.some((b) => b.c === n) && false)) continue;
        const ni = (k + 1) * N + n;
        if (ER[ni] || dng[ni] || k + 1 >= ct[n]) continue;
        // 对手判定忽略我方保守假设弹
        ER[ni] = 1; nx.push(n);
      }
      erCount[k + 1] = nx.length;
      l = nx;
      if (!nx.length) break;
    }
  }

  const powerAt = new Map();
  for (const u of s.powerups) powerAt.set(u.y * W + u.x, u.type);
  const myBombs = realBombs.filter((b) => b.mine);
  const freeAt = (j) => me.maxBombs - myBombs.filter((b) => b.f >= j).length;

  const cellsOfBlast = (c, r) => {
    const out = [c];
    for (let d = 0; d < 4; d++) {
      let x = c;
      for (let i = 1; i <= r; i++) {
        x += OFF[d];
        const v = grid0[x];
        if (v === 1) break;
        out.push(x);
        if (v === 2) break;
      }
    }
    return out;
  };

  const late = s.suddenDeath.started || s.tick > 600 || cratesLeft === 0;
  const cands = [];
  // 强化道具
  for (const [c, type] of powerAt) {
    const d = arr[c];
    if (d === 999) continue;
    let v = type === 'bomb' ? (me.maxBombs >= 4 ? 18 : 55) : (me.range >= 6 ? 14 : 42);
    if (de[c] <= d) v *= 0.3;
    cands.push({ kind: 'pu', c, d, score: v - d * 3 });
  }
  // 放弹点
  for (let c = 0; c < N; c++) {
    const d = arr[c];
    if (d === 999) continue;
    if (c !== mc && !pass[c]) continue;
    const cells = cellsOfBlast(c, me.range);
    let crates = 0, burn = 0, hitEn = false;
    for (const x of cells) {
      if (grid0[x] === 2) crates++;
      if (powerAt.has(x)) burn++;
    }
    const j = d + 1;
    if (freeAt(j) <= 0) continue;
    // 围杀候选：敌方可达集合较小
    const er = j - 1 <= KM ? erCount[j - 1] : 99;
    let touch = 0;
    if (er <= 60 && en.alive && j - 1 <= KM) for (const x of cells) if (ER[(j - 1) * N + x]) touch++;
    if (crates === 0 && !touch) continue;
    let sc = crates * 10 - burn * 28 - d * 2.2 + touch * 0.5;
    cands.push({ kind: 'bomb', c, d, j, score: sc, crates, touch, cells });
  }
  cands.sort((a, b) => b.score - a.score);

  let best = null, bestScore = 0;
  let evaluated = 0;
  for (const cd of cands) {
    if (cd.score <= bestScore && cd.touch === 0) { if (cd.kind === 'bomb') continue; }
    if (cd.kind === 'pu') {
      if (cd.score > bestScore) { best = { move: fm[cd.c], bomb: false }; bestScore = cd.score; }
      continue;
    }
    if (evaluated >= 14 || Date.now() - t0 > 5) continue;
    evaluated++;
    const j = cd.j;
    // 我方生存（保守模型）
    const mine = { c: cd.c, f: j + 19, r: me.range };
    const bl = bombsB.concat([mine]);
    const dM = timeline(grid0, bl, fires);
    const pM = passOf(bl);
    const AM = survive(grid0, dM, ct, pM);
    let esc = -1, escScore = -1e9;
    for (let d = 4; d >= 0; d--) {
      const n = d < 4 ? cd.c + OFF[d] : cd.c;
      if (d < 4 && !pM[n]) continue;
      if (!AM[j * N + n]) continue;
      let sc2 = (cd.cells.indexOf(n) < 0 ? 5 : 0) + (d === 4 ? -1 : 0);
      if (sc2 > escScore) { escScore = sc2; esc = d; }
    }
    if (esc < 0) continue;
    let score = cd.score;
    // 围杀检测
    if (en.alive && cd.touch > 0 && j - 1 <= KM) {
      const bE = realBombs.concat([mine]);
      const dE = timeline(grid0, bE, fires);
      const pE = passOf(bE);
      const AE = survive(grid0, dE, ct, pE);
      let any = false;
      const kb = (j - 1) * N;
      for (let c = 0; c < N && !any; c++) if (ER[kb + c] && AE[kb + c]) any = true;
      if (!any) score += 3000 - cd.d * 10;
    }
    if (cd.crates === 0 && score < 1000) continue;
    if (score > bestScore) {
      bestScore = score;
      if (cd.d === 0) best = { move: esc, bomb: true };
      else best = { move: fm[cd.c], bomb: false };
    }
  }
  if (best) return { move: NM[best.move], bomb: best.bomb };

  // 无目标：施压/占据最晚被缩圈的区域
  if (late) {
    const rank = memory.rank || (memory.rank = (() => { const r = new Int16Array(N); let k = 0; for (const c of memory.sp) if (grid0[c] !== 1) r[c] = ++k; return r; })());
    let bc = mc, bv = -1e9;
    for (let c = 0; c < N; c++) {
      if (arr[c] === 999 || (c === mc && !A[N + mc])) continue;
      const v = rank[c] * 1.0 - arr[c] * 0.4;
      if (v > bv) { bv = v; bc = c; }
    }
    return { move: NM[fm[bc]], bomb: false };
  }
  let bm = 4, bsc = -1e9;
  for (let d = 4; d >= 0; d--) {
    const n = d < 4 ? mc + OFF[d] : mc;
    if (d < 4 && !pass[n]) continue;
    if (!A[N + n]) continue;
    const x = n % W, y = (n / W) | 0;
    let sc = -Math.min(de[n], 40) * 1.0 - (Math.abs(x - 7) + Math.abs(y - 6)) * 0.2;
    if (d === 4) sc -= 0.1;
    if (sc > bsc) { bsc = sc; bm = d; }
  }
  return { move: NM[bm], bomb: false };
}
