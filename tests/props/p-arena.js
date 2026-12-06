// 角斗场修过的漏洞 → 属性测试。
// 内置机器人超时：Opus 足球偶发 60ms+、Sonnet 坦克/神经网络坦克单步超时都修过（加计时保护）。
// 整场比赛太慢（一场 15–40 秒），这里随机取一段：先让新兵把局面打到随机的某一 tick，再换上被测机器人连打一段，
// 要求一次都不被硬切断（2 倍时限），也不报错。
export default [
  {
    id: 'arena-bots-no-timeout',
    title: '内置机器人在随机局面里不超时、不报错',
    fixedIn: null, // 修于 21fcec6（足球 Opus）、783f79e（神经网络坦克）；超时只在慢机器上出现，旧版在快机器上复现不了，作防回归
    runs: 4,
    slow: true,
    mods: { modes: 'modes/index.js', sandbox: 'server/sandbox.js', roster: 'server/roster.js' },
    make: (M) => {
      const all = [...M.modes.MODE_LIST, ...(M.modes.FFA_LIST || [])];
      const has = (mode, id) => { try { M.roster.builtinBot(mode, id); return true; } catch { return false; } };
      return {
        gen: (s) => {
          const mode = s.pick(all);
          const pool = ['opus', 'sonnet', 'nn', 'haiku', 'veteran'].filter((id) => has(mode.id, id));
          const n = mode.players || 2;
          return { mode: mode.id, seed: s.int(1, 99999), bots: Array.from({ length: n }, (_, i) => (i === 0 ? s.pick(pool.slice(0, -1).length ? pool.slice(0, -1) : pool) : s.pick(pool))), skip: s.int(0, 600), ticks: 120 };
        },
        prop: (v) => {
          const mode = M.modes.MODES[v.mode];
          const world = mode.create(v.seed);
          const rookies = v.bots.map((_, i) => M.sandbox.createBot(M.roster.builtinBot(v.mode, 'rookie').code, { label: `r${i}` }));
          for (let t = 0; t < v.skip && !mode.isOver(world); t++) { mode.step(world, rookies.map((p, i) => p.step(mode.observe(world, i)))); world.events.length = 0; }
          const players = v.bots.map((id, i) => M.sandbox.createBot(M.roster.builtinBot(v.mode, id).code, { label: `p${i}` }));
          for (let t = 0; t < v.ticks && !mode.isOver(world); t++) { mode.step(world, players.map((p, i) => p.step(mode.observe(world, i)))); world.events.length = 0; }
          const bad = players.map((p, i) => ({ bot: v.bots[i], ...p.stats, err: p.errors[0]?.msg })).filter((x) => x.timeouts || x.errors || x.compileError);
          return !bad.length || JSON.stringify(bad);
        },
      };
    },
  },
];
