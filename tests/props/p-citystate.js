// 城邦争霸修过的漏洞 → 属性测试。每条写明是哪次提交修的（fixedIn），regress.js 会拿修复前的代码验证它确实会失败。
import { csState, csBrief, SEAT_IDS } from './cs-gen.js';

const ENGINE = {
  state: 'citystate/engine/state.js', steward: 'citystate/engine/steward.js', turn: 'citystate/engine/turn.js',
  constants: 'citystate/engine/constants.js', resolve: 'citystate/engine/resolve.js', orders: 'citystate/engine/orders.js',
};

export default [
  {
    id: 'cs-endless-stalemate',
    title: '无尽模式一定收场：第 60 年后连续 30 年没有一块地易主就按得分结束，不会拖到第 200 年',
    fixedIn: '1d63bb1',
    runs: 12,
    mods: ENGINE,
    make: (M) => ({
      gen: (s) => ({
        seed: `st${s.int(0, 9999)}`, n: s.int(2, 6),
        kinds: Array.from({ length: 6 }, () => s.pick(['rookie', 'rookie', 'steward'])),
        // 霸业大多关掉，僵局才是唯一出路
        victories: ['conquest', ...M.constants.VICTORY_ORDER.filter((v) => v !== 'conquest' && s.bool(0.15))],
      }),
      prop: (v) => {
        const ST = M.constants.STALEMATE || { from: 60, quiet: 30 };
        let { state } = M.state.createState({ seed: v.seed, years: null, players: v.n, endless: true, victories: v.victories });
        const agents = Object.fromEntries(state.ids.map((id, i) => [id, M.steward.BOTS[v.kinds[i]].agent]));
        let prev = null, lastChange = 0;
        const owners = (st) => Object.values(st.regions).map((r) => r.owner || '').join(',');
        while (!state.over) {
          const before = owners(state), Y = state.year;
          const r = M.turn.playYear(state, agents, prev);
          state = r.state; prev = r.record;
          if (owners(state) !== before) lastChange = Y;
          const deadline = Math.max(ST.from, lastChange + ST.quiet);
          if (!state.over && Y >= deadline) return `第 ${Y} 年还没收场（最后一次易主在第 ${lastChange} 年，应在第 ${deadline} 年前后结束）`;
        }
        return true;
      },
    }),
  },
  {
    id: 'cs-stalemate-check',
    title: 'checkVictory：无尽模式、过了起始年份且安静年数够了，一定给出胜者；不够就不给（除非别的霸业成立）',
    fixedIn: '1d63bb1',
    runs: 150,
    mods: ENGINE,
    make: (M) => ({
      gen: (s) => ({ base: csState(s, M, { warm: 0, victories: () => ['conquest'] }), Y: s.int(1, 150), quiet: s.int(0, 80) }),
      prop: (v) => {
        const ST = M.constants.STALEMATE || { from: 60, quiet: 30 };
        const st = structuredClone(v.base.state);
        st.endless = true; st.years = null; st.quiet = v.quiet; st.year = v.Y + 1;
        const live = st.ids.filter((id) => st.cities[id].alive);
        if (live.length < 2) return true;
        const w = M.resolve.checkVictory(st, v.Y);
        const should = v.Y >= ST.from && v.quiet >= ST.quiet;
        if (should && !w) return `第 ${v.Y} 年、安静 ${v.quiet} 年，应按得分收场却没有`;
        if (!should && w && w.type === 'score' && v.Y < 200) return `第 ${v.Y} 年、安静 ${v.quiet} 年，不该收场却收了：${w.text}`;
        return true;
      },
      show: (v) => ({ Y: v.Y, quiet: v.quiet, ...csBrief(v.base) }),
    }),
  },
  {
    id: 'cs-quiet-counter',
    title: 'resolveYear 的僵局计数：这一年有地易主就清零，否则加一',
    fixedIn: '1d63bb1',
    runs: 40,
    mods: ENGINE,
    make: (M) => ({
      gen: (s) => csState(s, M, { warm: 12 }),
      prop: (v) => {
        const { BOTS } = M.steward;
        const st = v.state;
        const agents = Object.fromEntries(st.ids.map((id, i) => [id, BOTS[v.kinds[i]].agent]));
        const q0 = st.quiet || 0;
        const owners = (x) => Object.values(x.regions).map((r) => r.owner || '').join(',');
        const r = M.turn.playYear(st, agents, v.prev);
        const expect = owners(r.state) === owners(st) ? q0 + 1 : 0;
        return r.state.quiet === expect || `quiet 应为 ${expect}，实际 ${r.state.quiet}`;
      },
      show: csBrief,
    }),
  },
  {
    id: 'cs-migrants-avoid-famine',
    title: '流民不往闹饥荒的城跑：粮食加今年净收入小于 0 的城分不到流民',
    fixedIn: '1d63bb1',
    runs: 200,
    mods: ENGINE,
    make: (M) => ({
      gen: (s) => {
        const v = csState(s, M, { warm: 6 });
        // 再随机把几座城的粮食压到见底
        for (const id of v.state.ids) if (s.bool(0.4)) v.state.cities[id].food = s.int(0, 5);
        return v;
      },
      prop: (v) => {
        const { share } = M.state.migrantShares(v.state, {});
        for (const id of Object.keys(share)) {
          const c = v.state.cities[id];
          const hungry = c.food + M.state.economy(v.state, id).food.net < 0;
          if (hungry && share[id] > 0) return `${id} 闹饥荒（粮 ${c.food}，净 ${M.state.economy(v.state, id).food.net}）却分到 ${share[id]} 流民`;
        }
        return true;
      },
      show: csBrief,
    }),
  },
  {
    id: 'cs-view-estimate',
    title: '网页对局视图总带 estimate（花费预估）：外部席位/旧存档没有这个字段时网页整页白屏',
    fixedIn: 'be5a5f6',
    runs: 150,
    mods: { ...ENGINE, view: 'citystate/server/view.js' },
    make: (M) => ({
      gen: (s) => {
        const n = s.int(2, 6);
        const { state, map } = M.state.createState({ seed: `v${s.int(0, 999)}`, years: 12, players: n });
        const seats = Array.from({ length: n }, () => ({ kind: s.pick(['model', 'human', 'bot']), model: 'x' }));
        const g = { id: 'g_x', config: { seats }, map, state, years: [], snapshots: [], log: [], status: s.pick(['running', 'finished', 'stopped', 'paused']) };
        if (s.bool(0.4)) g.estimate = { calls: s.int(0, 99), cost: s.int(0, 9) };
        if (s.bool()) g.usage = { calls: s.int(0, 9) };
        return { g, as: s.bool() ? SEAT_IDS[s.int(0, n - 1)] : undefined };
      },
      prop: (v) => {
        const out = M.view.viewGame(v.g, v.as);
        return (out.estimate && Number.isFinite(out.estimate.calls)) || `estimate = ${JSON.stringify(out.estimate)}`;
      },
      show: (v) => ({ seats: v.g.config.seats.map((x) => x.kind), status: v.g.status, estimate: v.g.estimate, as: v.as }),
    }),
  },
];
