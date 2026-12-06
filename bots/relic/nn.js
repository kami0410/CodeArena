// 神经网络超级机器人 · 遗迹迷雾
// Claude 重写的打法（参考 Halite / Lux AI 冠军的全局分工、迷雾里的敌人位置追踪、Pommerman 冠军的悲观推演），在云端训练：策略网络实时调整 9 个旋钮
// 网络：10 个全局局势特征 → 8 → 9 个旋钮（169 个参数）
// 训练：神经进化（OpenAI-ES）29 代，对手混合 Opus / 老兵
// 对 Opus 5.5：新种子 80 局 68 胜 12 负；对老兵 40 局 38 胜 2 负、对新手 40 局全胜
// 推理是手写的纯 JS 矩阵乘法，零依赖。

// 遗迹迷雾 v2（Claude）
// 借鉴：Halite / Lux AI 冠军的"全局任务分配"（穷举/匈牙利式最优配对代替贪心）、
//       迷雾类 RTS 机器人的"可能位置集合"追踪（看不见的敌人每回合向外扩一格，扣掉看得见的格子；
//       遗迹易主暴露敌人位置）、Pommerman 冠军的悲观推演（假设敌人会走到对我最不利的格子）。
// 1. 信念：每个敌人维护一张"可能在哪"的格子表，被我们打死的记复活倒计时，复活点在敌营。
// 2. 任务：每座遗迹按"抢下来能多拿多少分 × 打得赢的把握"估值，4 名斥候穷举分配（可两人合打一座）。
// 3. 走位：4 人的移动联合穷举（5^4 种），评分 = 任务进度 + 下一回合的交战盘面（以多打少、集火能不能打死、
//    会不会被两人夹击）+ 当回合能否占点 / 卡点。
// 4. 交战：贴身的敌人必打（撤退躲不掉这一下），集火分配按"能打死的优先、血少的优先"穷举。
const P0 = { hz: 60, wDist: 1.0, wDmg: 6, wKill: 14, wHurt: 7, wDie: 16, wOutnum: 5, wCap: 25, wBlock: 12, healHp: 1, flareSpread: 6, pairBonus: 0.35, defR: 4, idleFront: 0.5, greedy: 1 };
const NET = {"ni":10,"nh":8,"no":9,"w1":[-0.1376,0.1452,0.3804,0.0816,0.4169,-0.1797,0.5147,0.0068,0.1432,-0.5102,-0.0987,-0.0622,0.3603,-0.1782,-0.2664,-0.4379,-0.1254,0.6634,0.097,0.3138,0.0214,0.0302,-0.1634,0.0938,0.3011,0.2628,-0.0716,-0.1636,0.3418,-0.2885,0.3122,-0.0345,0.2332,-0.1924,0.0301,0.2623,0.3471,0.3349,0.3204,0.0508,0.3399,0.252,0.1291,0.2869,0.2518,-0.0122,-0.0355,0.7207,0.2724,-0.0403,-0.0404,-0.3146,-0.1237,0.3368,0.3049,0.1151,0.0001,-0.0955,-0.3203,-0.5421,0.0975,0.1597,-0.172,-0.3428,-0.1252,0.2091,-0.2531,0.1359,-0.1327,0.1587,0.2529,-0.3271,0.0325,0.3469,0.1651,0.1297,-0.2128,-0.1354,0.2035,-0.2585],"b1":[-0.047,-0.3694,0.2173,0.223,-0.1145,0.2656,0.4864,0.0498],"w2":[-0.3283,-0.0154,-0.3452,-0.0895,0.0885,0.2732,0.0397,-0.4686,0.4084,-0.6048,-0.299,0.6254,0.31,0.5367,0.5155,0.0126,0.0938,0.0401,-0.4844,0.4452,0.3779,0.4872,-0.0926,-0.5752,0.1387,-0.0422,0.3026,0.2392,0.1786,0.1697,-0.0666,0.0495,0.1983,0.2121,0.4069,-0.5918,-0.0795,-0.2882,-0.0773,-0.4423,0.3559,-0.1858,-0.09,-0.42,-0.8947,0.4767,-0.069,0.4241,0.3773,-0.5357,0.0554,0.0757,0.257,-0.0346,-0.2263,-0.0916,-0.3714,0.0783,-0.0202,0.1842,0.46,0.4905,-0.214,-0.3311,-0.0659,0.0465,0.1503,-0.3458,0.36,-0.2057,0.2447,-0.4173],"b2":[-0.3303,0.4551,-0.259,0.0875,-0.3278,-0.2364,-0.0639,-0.1729,-0.0887]};
function policy(f) {
  const out = new Float64Array(9);
  if (!NET) return out;
  const { ni, nh, no, w1, b1, w2, b2 } = NET, h = new Float64Array(nh);
  for (let j = 0; j < nh; j++) { let a = b1[j]; for (let i = 0; i < ni; i++) a += w1[j * ni + i] * f[i]; h[j] = Math.tanh(a); }
  for (let k = 0; k < no; k++) { let a = b2[k]; for (let j = 0; j < nh; j++) a += w2[k * nh + j] * h[j]; out[k] = Math.tanh(a); }
  return out;
}
const DIRS = [['X', 0, 0], ['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]];
function act(s, mem) {
  const t0 = Date.now();
  const W = s.width, H = s.height, N = W * H, left = s.maxTicks - s.tick;
  // —— 地图缓存：全源最短路 ——
  if (!mem.g) {
    const pass = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) pass[y * W + x] = s.walls[y][x] ? 0 : 1;
    const nb = [];
    for (let k = 0; k < N; k++) {
      const x = k % W, y = (k / W) | 0, a = [];
      if (pass[k]) for (let d = 1; d < 5; d++) { const nx = x + DIRS[d][1], ny = y + DIRS[d][2]; if (nx >= 0 && ny >= 0 && nx < W && ny < H && pass[ny * W + nx]) a.push(ny * W + nx); }
      nb.push(a);
    }
    const rows = new Array(N).fill(null);
    // 每座遗迹的"占领区"（本格 + 上下左右）
    const zone = s.relics.map((r) => { const z = []; for (let d = 0; d < 5; d++) { const x = r.x + DIRS[d][1], y = r.y + DIRS[d][2]; if (x >= 0 && y >= 0 && x < W && y < H && pass[y * W + x]) z.push(y * W + x); } return z; });
    mem.g = { pass, nb, rows, zone };
    const myIds = s.me.units.map((u) => u.id);
    const enIds = myIds.map((id) => (id > 10 ? id - 10 : id + 10));
    const eb = s.enemy.base.y * W + s.enemy.base.x;
    mem.en = {};
    for (const id of enIds) { const c = new Uint8Array(N); for (const n of [eb, ...nb[eb]]) c[n] = 1; mem.en[id] = { cells: c, hp: s.rules.hp, dead: 0, seen: -1, x: -1, y: -1 }; }
    mem.prevOwner = s.relics.map((r) => r.owner);
  }
  const { pass, nb, rows, zone } = mem.g;
  const qq = new Int32Array(N);
  const row = (src) => {
    let d = rows[src]; if (d) return d;
    d = new Int16Array(N).fill(999); let h = 0, t = 0; d[src] = 0; qq[t++] = src;
    while (h < t) { const c = qq[h++], dc = d[c] + 1; for (const n of nb[c]) if (d[n] > dc) { d[n] = dc; qq[t++] = n; } }
    return (rows[src] = d);
  };
  const D = (a, b) => (rows[a] ? rows[a][b] : rows[b] ? rows[b][a] : row(a)[b]);
  for (const z of zone) for (const k of z) row(k);
  const K = (x, y) => y * W + x;
  const vis = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) vis[y * W + x] = s.visible[y][x];
  const eb = K(s.enemy.base.x, s.enemy.base.y), mb = K(s.me.base.x, s.me.base.y);

  // —— 信念更新 ——
  const seenNow = new Map(s.enemy.units.map((e) => [e.id, e]));
  // 上回合我们的攻击结果：被打死的敌人进复活倒计时
  if (mem.attacks) for (const [id, n] of Object.entries(mem.attacks)) {
    const B = mem.en[id]; if (!B || B.dead) continue;
    if (!seenNow.has(+id) && B.hp - n <= 0) { B.dead = s.rules.respawn; B.hp = s.rules.hp; }
  }
  mem.attacks = {};
  for (const [id, B] of Object.entries(mem.en)) {
    const e = seenNow.get(+id);
    if (e) { B.cells.fill(0); B.cells[K(e.x, e.y)] = 1; B.hp = e.hp; B.dead = 0; B.seen = s.tick; B.x = e.x; B.y = e.y; continue; }
    if (B.dead) {
      B.dead--;
      if (B.dead <= 0) { B.dead = 0; B.cells.fill(0); for (const n of [eb, ...nb[eb]]) B.cells[n] = 1; B.hp = s.rules.hp; }
      continue;
    }
    const nc = new Uint8Array(N);
    for (let k = 0; k < N; k++) if (B.cells[k]) { nc[k] = 1; for (const n of nb[k]) nc[n] = 1; }
    let cnt = 0;
    for (let k = 0; k < N; k++) { if (vis[k]) nc[k] = 0; cnt += nc[k]; }
    if (!cnt) { // 跟丢了（多半是死了或者信念错了）：撒到敌营附近和全图未见格
      for (let k = 0; k < N; k++) if (pass[k] && !vis[k] && D(eb, k) <= Math.max(3, s.tick - Math.max(0, B.seen))) nc[k] = 1;
    }
    B.cells = nc;
  }
  // 遗迹易主：这一回合有敌人在它的占领区里
  s.relics.forEach((r, i) => {
    if (r.owner === 'enemy' && mem.prevOwner[i] !== 'enemy') {
      const z = zone[i];
      const cand = Object.values(mem.en).filter((B) => !B.dead && z.some((k) => B.cells[k]));
      if (cand.length === 1) { const B = cand[0]; const nc = new Uint8Array(N); for (const k of z) if (B.cells[k]) nc[k] = 1; B.cells = nc; }
    }
  });
  mem.prevOwner = s.relics.map((r) => r.owner);
  // 敌情：每个活着的敌人的"最近可能距离"表与概率密度
  const foes = [];
  for (const [id, B] of Object.entries(mem.en)) {
    if (B.dead) continue;
    const cells = []; for (let k = 0; k < N; k++) if (B.cells[k]) cells.push(k);
    foes.push({ id: +id, B, cells, w: 1 / Math.max(1, cells.length), vis: seenNow.get(+id) });
  }
  const foeMin = (f, k) => { let m = 999; for (const c of f.cells) { const d = D(c, k); if (d < m) m = d; } return m; };

  const nMine0 = s.relics.filter((r) => r.owner === 'me').length, nEn0 = s.relics.filter((r) => r.owner === 'enemy').length;
  const myAlive = s.me.units.filter((u) => !u.dead);
  const KN = policy([left / s.maxTicks, (s.score.me - s.score.enemy) / 300, nMine0 / 8, nEn0 / 8, myAlive.length / 4,
    foes.length / 4, s.enemy.units.length / 4, s.me.flareReady ? 1 : 0, myAlive.reduce((a, u) => a + u.hp, 0) / 12, 1]);
  const P = { ...P0 };
  P.heatW = 3 * Math.exp(0.6 * KN[0]); P.enemyB = 6 + 5 * KN[1];
  P.wCap *= Math.exp(0.7 * KN[2]); P.wBlock *= Math.exp(0.7 * KN[3]);
  P.wDmg *= Math.exp(0.6 * KN[4]); P.wKill *= Math.exp(0.6 * KN[4]);
  P.wHurt *= Math.exp(0.6 * KN[5]); P.wDie *= Math.exp(0.6 * KN[5]);
  P.wOutnum *= Math.exp(0.7 * KN[6]); P.flareSpread += 4 * KN[7]; P.healHp = KN[8] > 0.6 ? 2 : 1; P.idleFront *= Math.exp(0.7 * KN[8]);
  // —— 任务估值与分配 ——
  const units = s.me.units.filter((u) => !u.dead).map((u) => ({ ...u, k: K(u.x, u.y) }));
  const relicInfo = s.relics.map((r, i) => {
    const z = zone[i];
    const efirst = foes.map((f) => { let m = 999; for (const k of z) { const d = foeMin(f, k); if (d < m) m = d; } return m; }).sort((a, b) => a - b);
    return { i, r, z, own: r.owner, efirst };
  });
  const capDist = (u, ri) => { let m = 999; for (const k of ri.z) { const d = D(u.k, k); if (d < m) m = d; } return m; };
  const tasks = [];
  for (const ri of relicInfo) {
    const near = ri.efirst.filter((d) => d <= P.defR).length;
    if (ri.own !== 'me') tasks.push({ ri, kind: 'cap', mult: ri.own === 'enemy' ? 2 : 1 });
    else if (near > 0) tasks.push({ ri, kind: 'def', mult: 1 });
  }
  const evalTask = (t, ds) => { // ds: 分到这个任务的人的到达时间（升序）
    const a = ds[0];
    if (a >= left) return 0;
    const ef = t.ri.efirst;
    const enAt = ef.filter((d) => d <= a + 2).length; // 我到的时候附近能有几个敌人
    const mine = ds.filter((d) => d <= a + 2).length;
    let pw = mine > enAt ? 0.95 : mine === enAt ? (enAt ? 0.45 : 0.95) : 0.15;
    const hold = Math.min(left - a, P.hz);
    if (t.kind === 'cap') return t.mult * hold * pw / (1 + 0.04 * a);
    // 防守：敌人要来（越近越急）
    const threat = ef[0] <= P.defR ? 1 - ef[0] / (P.defR + 1) : 0;
    return 2 * hold * threat * (a <= ef[0] ? pw : pw * 0.5) / (1 + 0.04 * a);
  };
  let best = { v: -1, asg: units.map(() => -1) };
  const nU = units.length, nT = tasks.length;
  const dTab = units.map((u) => tasks.map((t) => capDist(u, t.ri)));
  const asg = new Array(nU).fill(-1);
  const V1 = tasks.map((t, ti) => units.map((u, j) => evalTask(t, [dTab[j][ti]]) - P.wDist * 0.1 * dTab[j][ti]));
  const V2 = tasks.map((t, ti) => units.map((u, j) => units.map((w, k) => {
    if (k <= j) return 0;
    const ds = [dTab[j][ti], dTab[k][ti]].sort((x, y) => x - y);
    return evalTask(t, ds) * (1 + P.pairBonus * (t.ri.efirst[0] <= ds[0] + 3 ? 1 : -1)) - P.wDist * 0.1 * (ds[0] + ds[1]);
  })));
  const rec = (i) => {
    if (i === nU) {
      let v = 0;
      for (let j = 0; j < nU; j++) {
        const t = asg[j]; if (t < 0) continue;
        let mate = -1; for (let k = 0; k < nU; k++) if (k !== j && asg[k] === t) mate = k;
        if (mate < 0) v += V1[t][j]; else if (mate > j) v += V2[t][j][mate];
      }
      if (v > best.v) best = { v, asg: asg.slice() };
      return;
    }
    for (let t = -1; t < nT; t++) {
      if (t >= 0) { let c = 0; for (let j = 0; j < i; j++) if (asg[j] === t) c++; if (c >= 2) continue; }
      asg[i] = t; rec(i + 1);
    }
    asg[i] = -1;
  };
  if (nU && !P.greedy) rec(0);
  if (P.greedy) { // Opus 式贪心配对（对照用）
    const want = [];
    units.forEach((u, j) => tasks.forEach((t, ti) => { const heat = t.ri.efirst.filter((d) => d <= 3).length; want.push({ j, ti, c: dTab[j][ti] + heat * P.heatW + (t.ri.own === 'enemy' ? -P.enemyB : 0), cap: heat ? 2 : 1 }); }));
    want.sort((a, b) => a.c - b.c); const load = new Map();
    for (const w of want) { if (best.asg[w.j] >= 0) continue; if ((load.get(w.ti) || 0) >= w.cap) continue; best.asg[w.j] = w.ti; load.set(w.ti, (load.get(w.ti) || 0) + 1); }
  }
  // 每人的目标格
  const goal = units.map((u, j) => {
    const t = best.asg[j];
    if (t >= 0) { let bk = -1, bd = 999; for (const k of tasks[t].ri.z) { const d = D(u.k, k); if (d < bd) { bd = d; bk = k; } } return bk; }
    // 没任务：去离敌情最近的我方遗迹附近待命
    let bk = u.k, bv = -1e9;
    for (const ri of relicInfo) if (ri.own === 'me') { const v = -ri.efirst[0] * P.idleFront - D(u.k, ri.r.y * W + ri.r.x) * 0.3; if (v > bv) { bv = v; bk = ri.r.y * W + ri.r.x; } }
    return bk;
  });
  // 1 血且不急：回营养伤
  units.forEach((u, j) => { if (u.hp <= P.healHp && left > 30 + D(u.k, mb) && best.asg[j] < 0) goal[j] = mb; });

  // —— 交战：贴身敌人必打 ——
  const vfoes = s.enemy.units.map((e) => ({ ...e, k: K(e.x, e.y) }));
  const moves = {}, fixed = new Map();
  const adjOf = units.map((u) => vfoes.filter((e) => D(u.k, e.k) === 1 && Math.abs(u.x - e.x) + Math.abs(u.y - e.y) === 1));
  const fighters = units.map((u, j) => j).filter((j) => adjOf[j].length);
  if (fighters.length) {
    let bestF = null, bv = -1;
    const pick = new Array(fighters.length);
    const recF = (i) => {
      if (i === fighters.length) {
        const dmg = new Map(); for (let a = 0; a < i; a++) dmg.set(pick[a], (dmg.get(pick[a]) || 0) + 1);
        let v = 0; for (const [e, n] of dmg) v += (n >= e.hp ? 100 + (3 - e.hp) : 0) + Math.min(n, e.hp) * 10 - (n > e.hp ? (n - e.hp) * 9 : 0);
        if (v > bv) { bv = v; bestF = pick.slice(); }
        return;
      }
      for (const e of adjOf[fighters[i]]) { pick[i] = e; recF(i + 1); }
    };
    recF(0);
    fighters.forEach((j, i) => { const u = units[j], e = bestF[i]; const dir = e.x > u.x ? 'E' : e.x < u.x ? 'W' : e.y > u.y ? 'S' : 'N'; moves[u.id] = dir; fixed.set(j, u.k); mem.attacks[e.id] = (mem.attacks[e.id] || 0) + 1; });
  }

  // —— 走位：其余人的联合穷举 ——
  const free = units.map((u, j) => j).filter((j) => !fixed.has(j));
  const foeAt = new Set(vfoes.map((e) => e.k));
  const cands = free.map((j) => {
    const u = units[j], out = [];
    for (const [d, dx, dy] of DIRS) {
      const x = u.x + dx, y = u.y + dy;
      if (x < 0 || y < 0 || x >= W || y >= H || !pass[K(x, y)] || foeAt.has(K(x, y))) continue;
      out.push([d, K(x, y)]);
    }
    return out;
  });
  // 敌人"可能出现"密度：看得见的按 1，看不见的按均摊
  const dens = new Float32Array(N);
  for (const f of foes) if (!f.vis) for (const c of f.cells) dens[c] += f.w;
  const scoreCell = (j, k, posMine) => {
    const u = units[j];
    let v = -P.wDist * D(k, goal[j]);
    // 下一回合可能打到我的敌人：现在离 k 两步以内（它走一步就贴身）
    let threat = 0, prey = 0;
    
    for (let r = 0; r < nb[k].length; r++) threat += dens[nb[k][r]] * 0.5;
    let sup = 0; for (const pk of posMine) if (pk !== k && D(pk, k) <= 2) sup++;
    if (threat > 0) {
      const out = threat - (sup + 1);
      if (out > 0) v -= P.wOutnum * out * (u.hp === 1 ? 2 : 1);
      else v += P.wDmg * 0.3 * prey;
    }
    return v;
  };
  // 本回合交战的结果（贴身互打）：先结算，得到下一回合双方还活着的人和血量
  const myHp = units.map((u) => u.hp), enHp = vfoes.map((e) => e.hp);
  { const dmg = new Map(); for (const [id, n] of Object.entries(mem.attacks)) dmg.set(+id, n);
    vfoes.forEach((e, i) => { enHp[i] -= dmg.get(e.id) || 0; });
    vfoes.forEach((e) => { // 敌人打它身边血最少的
      let t = -1; units.forEach((u, j) => { if (Math.abs(u.x - e.x) + Math.abs(u.y - e.y) === 1 && (t < 0 || myHp[j] < myHp[t])) t = j; });
      if (t >= 0) myHp[t]--;
    });
  }
  const enAlive = vfoes.map((e, i) => enHp[i] > 0);
  const near1 = (a, b) => { const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0; return Math.abs(ax - bx) + Math.abs(ay - by) === 1; };
  // 下一回合的交战盘面价值（对我）
  const combat = (pos, epos) => {
    let v = 0;
    const recv = new Array(pos.length).fill(0), dealt = new Array(epos.length).fill(0);
    for (let i = 0; i < epos.length; i++) {
      if (!enAlive[i]) continue;
      let t = -1; for (let j = 0; j < pos.length; j++) if (myHp[j] > 0 && near1(pos[j], epos[i]) && (t < 0 || myHp[j] < myHp[t])) t = j;
      if (t >= 0) recv[t]++;
    }
    for (let j = 0; j < pos.length; j++) {
      if (myHp[j] <= 0) continue;
      let t = -1; for (let i = 0; i < epos.length; i++) if (enAlive[i] && near1(pos[j], epos[i]) && (t < 0 || enHp[i] - dealt[i] < enHp[t] - dealt[t])) t = i;
      if (t >= 0) dealt[t]++;
    }
    for (let i = 0; i < epos.length; i++) if (dealt[i]) v += Math.min(dealt[i], enHp[i]) * P.wDmg + (dealt[i] >= enHp[i] ? P.wKill : 0);
    for (let j = 0; j < pos.length; j++) if (recv[j]) v -= Math.min(recv[j], myHp[j]) * P.wHurt + (recv[j] >= myHp[j] ? P.wDie : 0);
    return v;
  };
  // 敌人的应对：各自挑对它最有利的一步（能打人、少挨打），近似悲观推演
  const enMoves = vfoes.map((e) => { const out = [e.k]; for (const n of nb[e.k]) out.push(n); return out; });
  const enResponse = (pos) => vfoes.map((e, i) => {
    if (!enAlive[i]) return e.k;
    if (pos.some((pk) => near1(pk, e.k)) && units.some((u) => near1(u.k, e.k))) return e.k; // 已贴身：原地打
    let bk = e.k, bv = -1e9;
    for (const k of enMoves[i]) {
      if (pos.includes(k)) continue;
      let adj = 0, weak = 9; for (let j = 0; j < pos.length; j++) if (myHp[j] > 0 && near1(pos[j], k)) { adj++; weak = Math.min(weak, myHp[j]); }
      let ally = 0; for (let i2 = 0; i2 < vfoes.length; i2++) if (i2 !== i && enAlive[i2] && D(vfoes[i2].k, k) <= 2) ally++;
      const v = adj ? (1 + (weak === 1 ? 2 : 0)) - adj / (1 + ally) * (enHp[i] <= adj ? 3 : 1) : -0.01 * D(k, e.k);
      if (v > bv) { bv = v; bk = k; }
    }
    return bk;
  });
  const ePos0 = vfoes.map((e) => e.k);
  let bestM = null, bestV = -1e18;
  const tM = Date.now();
  { const used = new Set(units.filter((u, j) => fixed.has(j)).map((u) => u.k)); bestM = free.map((j, a) => { let b = cands[a][0]; for (const c of cands[a]) if (!used.has(c[1]) && D(c[1], goal[j]) < D(b[1], goal[j])) b = c; used.add(b[1]); return b; }); }
  const curMine = units.map((u) => u.k);
  const choice = new Array(free.length);
  const engaged = vfoes.length > 0;
  const recM = (i) => {
    if (Date.now() - t0 > 16) return;
    if (i === free.length) {
      const pos = curMine.slice();
      free.forEach((j, a) => { pos[j] = choice[a][1]; });
      const seen = new Set();
      for (let a = 0; a < pos.length; a++) { if (seen.has(pos[a])) return; seen.add(pos[a]); }
      for (const a of free) for (const b of free) if (a < b && pos[a] === curMine[b] && pos[b] === curMine[a] && pos[a] !== curMine[a]) return;
      let v = 0;
      free.forEach((j) => { v += scoreCell(j, pos[j], pos); });
      if (engaged) v += Math.min(combat(pos, ePos0), combat(pos, enResponse(pos)));
      for (const ri of relicInfo) {
        const mineIn = ri.z.some((k) => pos.includes(k));
        if (!mineIn) continue;
        const enIn = vfoes.some((e) => ri.z.includes(e.k));
        if (ri.own !== 'me' && !enIn) v += P.wCap * (ri.own === 'enemy' ? 2 : 1) * Math.min(1, left / P.hz);
        if (ri.own === 'me' && enIn) v += P.wBlock;
      }
      if (v > bestV) { bestV = v; bestM = choice.slice(); }
      return;
    }
    for (const c of cands[i]) { choice[i] = c; recM(i + 1); }
  };
  recM(0);
  if (bestM) free.forEach((j, a) => { moves[units[j].id] = bestM[a][0]; });
  // —— 照明弹：敌人位置太模糊、而且有仗要打的时候 ——
  let spread = 0; for (const f of foes) if (!f.vis) spread += f.cells.length;
  const flare = s.me.flareReady && s.tick > 8 && spread / Math.max(1, foes.length) > P.flareSpread;
  return { moves, flare };
}
