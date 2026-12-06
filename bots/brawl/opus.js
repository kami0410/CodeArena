// Opus 5.5 · 毒沼乱斗
// 思路：
// 1. 时间感知的占用表：每节身体知道自己几回合后让开（吃了食物的尾巴多停一回合），搜索里按"那一回合"判断格子能不能走。
// 2. 多源同步 BFS 划地盘：我从走完这一步的格子出发，对手从当前蛇头出发（他们这一回合也会动），
//    谁先到归谁；同时到达归更长的那条，一样长谁都不算。地盘不够装下自己就是死路。
// 3. 正面相撞：不比我短的蛇头旁边的格子，几乎等于自杀；比我短的蛇头旁边的格子反而是机会（逼它让路或吃掉它）。
// 4. 饥饿：只认"我先到"的食物；血越少、比最长的对手越短，越想吃；血不够走到最近的食物就是死局。
// 5. 混战心得：前期少打架多吃，长成最长的再去压缩别人的地盘；毒雾里的地盘打折，偏向场地中央。
function act(state, memory) {
  const W = state.width, H = state.height, N = W * H;
  const DX = [0, 0, -1, 1], DY = [-1, 1, 0, 0], NAMES = ['up', 'down', 'left', 'right'];
  const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
  const me = state.me, foes = state.enemies, Z = state.hazard, HD = state.hazardDamage || 15;
  const nextZ = state.nextHazardTick != null && state.nextHazardTick - state.tick <= 6 ? Z + 1 : Z;
  const inHaz = (x, y, z) => z > 0 && (x < z || y < z || x >= W - z || y >= H - z);
  // free[c]：这一格从第几回合起可以进（0 表示现在就空）
  const free = new Int16Array(N);
  const mark = (s) => {
    const b = s.body, n = b.length;
    for (let k = 0; k < n; k++) {
      const [x, y] = b[k];
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const t = n - k; // 第 k 节在 n-k 回合后让开（刚吃过的尾巴叠两节，自然多停一回合）
      if (t > free[y * W + x]) free[y * W + x] = t;
    }
  };
  mark(me); for (const e of foes) mark(e);
  const food = new Uint8Array(N);
  for (const [x, y] of state.food) food[y * W + x] = 1;
  const longest = foes.reduce((m, e) => Math.max(m, e.length), 0);
  // 每个对手下一步可能落到的格子
  const threat = new Int16Array(N); // 能到这格的最长对手长度
  for (const e of foes) for (let d = 0; d < 4; d++) {
    const x = e.head[0] + DX[d], y = e.head[1] + DY[d];
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const c = y * W + x;
    if (free[c] > 1) continue;
    if (e.length > threat[c]) threat[c] = e.length;
  }
  const owner = new Int8Array(N), when = new Int16Array(N), olen = new Int16Array(N);
  const q = new Int32Array(N * 2);
  // 多源 BFS：源 0 = 我（从 start 出发，时间从 1 开始），其余是对手
  function voronoi(start) {
    owner.fill(-1); when.fill(32767);
    let h = 0, t = 0;
    owner[start] = 0; when[start] = 1; olen[start] = me.length; q[t++] = start;
    foes.forEach((e, i) => {
      const c = e.head[1] * W + e.head[0];
      if (c === start) return;
      owner[c] = i + 1; when[c] = 0; olen[c] = e.length;
      q[t++] = c;
    });
    // 按时间排序：对手的源在时间 0，我在时间 1，所以先把对手放前面
    const srcs = Array.from(q.subarray(0, t)).sort((a, b) => when[a] - when[b]);
    for (let k = 0; k < srcs.length; k++) q[k] = srcs[k];
    let mine = 0, mineHaz = 0, nearFood = -1, foodBlocked = 0;
    const theirs = new Int32Array(foes.length + 1);
    while (h < t) {
      const c = q[h++], o = owner[c];
      if (o === -2) continue;
      const tc = when[c];
      if (o === 0) {
        mine++;
        if (inHaz(c % W, (c / W) | 0, nextZ)) mineHaz++;
        if (food[c] && nearFood < 0) nearFood = tc;
      } else theirs[o]++;
      const x = c % W, y = (c / W) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nc = ny * W + nx, nt = tc + 1;
        if (free[nc] > nt) continue;
        if (owner[nc] === -1) { owner[nc] = o; when[nc] = nt; olen[nc] = olen[c]; q[t++] = nc; }
        else if (when[nc] === nt && owner[nc] !== o && owner[nc] !== -2) {
          // 同时到达：更长的拿走，一样长谁都不要
          if (olen[c] > olen[nc]) { owner[nc] = o; olen[nc] = olen[c]; }
          else if (olen[c] === olen[nc]) owner[nc] = -2;
        }
      }
    }
    return { mine, mineHaz, nearFood, theirs };
  }
  // 纯粹的可达空间（不管别人抢不抢），用来判断会不会把自己关死
  const seen = new Int16Array(N);
  let stamp = 0;
  function room(start, cap) {
    stamp++;
    let h = 0, t = 0;
    seen[start] = stamp; when[start] = 1; q[t++] = start;
    while (h < t && t < cap) {
      const c = q[h++], x = c % W, y = (c / W) | 0, nt = when[c] + 1;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nc = ny * W + nx;
        if (seen[nc] === stamp || free[nc] > nt) continue;
        seen[nc] = stamp; when[nc] = nt; q[t++] = nc;
      }
    }
    return t;
  }
  const hunger = me.health < 35 ? 3 : me.length <= longest + 1 ? 1.6 : me.health < 60 ? 1 : 0.35;
  let best = null;
  for (let d = 0; d < 4; d++) {
    if (NAMES[d] === OPP[me.dir] && me.length > 1) continue;
    const x = me.head[0] + DX[d], y = me.head[1] + DY[d];
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const c = y * W + x;
    if (free[c] > 1) continue;
    let s = 0;
    const r = room(c, me.length * 3 + 6);
    if (r < me.length + 1) s -= 4000 - r * 50;
    const v = voronoi(c);
    const terr = v.mine - v.mineHaz * 0.95;
    s += Math.min(terr, 120) * 6;
    // 地盘相对优势：压缩最强对手的地盘
    let maxT = 0;
    for (let k = 1; k < v.theirs.length; k++) maxT = Math.max(maxT, v.theirs[k]);
    s -= maxT * 1.2;
    if (threat[c]) s += threat[c] >= me.length ? -6000 : 60;
    if (inHaz(x, y, Z)) s -= 200 + (HD * 40 * 30) / Math.max(5, me.health);
    const fd = food[c] ? 0 : v.nearFood < 0 ? -1 : v.nearFood - 1;
    if (fd >= 0) {
      s -= fd * 18 * hunger;
      if (food[c]) s += 40 * hunger;
    } else s -= 60 * hunger;
    if (fd >= 0 ? me.health - 1 <= fd : me.health < 25) s -= 2500;
    // 偏向中央
    s -= (Math.abs(x - (W - 1) / 2) + Math.abs(y - (H - 1) / 2)) * 2.5;
    // 长成最长后：靠近比我短的蛇头去挤压
    if (me.length >= longest + 2 && me.health > 40) {
      for (const e of foes) if (e.length < me.length) s -= (Math.abs(e.head[0] - x) + Math.abs(e.head[1] - y)) * 1.5;
    }
    if (!best || s > best.s) best = { d: NAMES[d], s };
  }
  return best ? best.d : me.dir;
}
