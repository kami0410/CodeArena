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
  {
    id: 'cs-starve-troops-desert',
    title: '断粮时兵先饿：缺口的一半由军队承担（兵逃散），百姓少死；兵不会变成负数',
    fixedIn: 'props', // 2026-12-07 kami：以前断粮只饿死人口、兵一个不少，大军永远养得起，几十年打不出胜负
    runs: 40,
    mods: ENGINE,
    make: (M) => ({
      gen: (s) => {
        const v = csState(s, M, { warm: s.int(2, 10) });
        const c = v.state.cities[v.me];
        c.food = 0; c.troops = s.int(0, 160); c.pop = Math.max(c.pop, 4);
        return v;
      },
      prop: (v) => {
        const st = structuredClone(v.state);
        const c0 = st.cities[v.me];
        const agents = Object.fromEntries(st.ids.map((id) => [id, { diplomacy: () => ({}), decide: () => ({}) }]));
        const r = M.turn.playYear(st, agents, v.prev);
        const c = r.state.cities[v.me];
        if (c.troops < 0) return `兵变成了负数：${c.troops}`;
        const fam = (r.record.chronicle || []).find((x) => x.kind === 'famine' && x.cities[0] === v.me);
        if (!fam || !c0.troops) return true;
        const m = fam.text.match(/缺口 (\d+)，(?:(\d+) 个兵饿得逃散，)?/);
        const short = +m[1], fled = +(m[2] || 0);
        const want = Math.min(c0.troops, Math.ceil(short * M.constants.ECON.starveDesertShare) * M.constants.ECON.starveDesert);
        return fled === want || `缺粮 ${short}，兵 ${c0.troops}，逃散 ${fled}，该逃散 ${want}`;
      },
      show: (v) => csBrief(v),
    }),
  },
  {
    id: 'cs-victory-only-enabled',
    title: '胜利方式只会是本局启用的霸业或积分（没开征服时最后幸存者记作积分胜利）',
    fixedIn: '6562c67',
    runs: 150,
    mods: ENGINE,
    make: (M) => ({
      gen: (s) => {
        const all = M.constants.VICTORY_ORDER;
        const on = all.filter(() => s.bool(0.4));
        const v = csState(s, M, { warm: s.int(0, 6), victories: () => on });
        const st = structuredClone(v.state);
        if (s.bool(0.6)) {
          const survivor = s.pick(st.ids);
          for (const id of st.ids) if (id !== survivor) st.cities[id].alive = false;
        }
        return { state: st, Y: s.int(1, 100) };
      },
      prop: (v) => {
        const w = M.resolve.checkVictory(v.state, v.Y);
        if (!w) return true;
        const ok = w.type === 'score' || (v.state.victories || []).includes(w.type);
        return ok || `返回了未启用的胜利方式 ${w.type}（本局启用：${JSON.stringify(v.state.victories)}）`;
      },
      show: (v) => ({ Y: v.Y, victories: v.state.victories, alive: v.state.ids.filter((id) => v.state.cities[id].alive) }),
    }),
  },
  {
    id: 'cs-dragon-exclusivity-and-kin',
    title: '巨龙归属唯一且龙裔战士永不超过总兵力（含断粮、战损与龙焰）',
    fixedIn: '230bbae',
    runs: 60,
    mods: ENGINE,
    make: (M) => ({
      gen: (s) => {
        const v = csState(s, M, { warm: s.int(2, 10) });
        const st = structuredClone(v.state);
        const lord = s.pick(st.ids);
        st.dragon = { alive: false, boundBy: lord, slainBy: null };
        for (const r of Object.values(st.regions)) if (r.type === 'dragon') { r.type = 'dragonfell'; r.owner = lord; }
        for (const id of st.ids) {
          st.cities[id].dragon = id === lord;
          st.cities[id].troops = s.int(0, 60);
          st.cities[id].dragonkin = s.int(0, st.cities[id].troops);
          if (s.bool(0.4)) st.cities[id].food = 0;
        }
        return { ...v, state: st, lord };
      },
      prop: (v) => {
        const { BOTS } = M.steward;
        const agents = Object.fromEntries(v.state.ids.map((id, i) => [id, BOTS[v.kinds[i]].agent]));
        const r = M.turn.playYear(v.state, agents, v.prev);
        const st = r.state;
        const lords = st.ids.filter((id) => st.cities[id].dragon);
        if (lords.length > 1) return `多个城邦同时拥龙：${lords.join(',')}`;
        if (lords.length === 1 && !st.cities[lords[0]].alive) return `已出局的城邦 ${lords[0]} 仍标记拥龙`;
        if (st.dragon.boundBy !== (lords[0] || null)) return `dragon.boundBy=${st.dragon.boundBy} 与城邦标记 ${lords[0] || null} 不一致`;
        for (const id of st.ids) {
          const c = st.cities[id];
          const k = c.dragonkin || 0;
          if (!Number.isInteger(k) || k < 0 || k > c.troops) return `${id} 龙裔战士非法：dragonkin=${k}, troops=${c.troops}`;
        }
        return true;
      },
      show: (v) => ({ lord: v.lord, ...csBrief(v) }),
    }),
  },
  {
    id: 'cs-era-laws-and-advisor',
    title: '纪元法则与首席参谋：5 种纪元法则下经济/结算均满足非负有限与纯函数，首席参谋永不崩溃',
    fixedIn: null,
    runs: 50,
    mods: { ...ENGINE, advisor: 'citystate/engine/advisor.js' },
    make: (M) => ({
      gen: (s) => {
        const law = s.pick(M.constants.ERA_LAW_ORDER);
        const n = s.int(2, 6);
        const { state } = M.state.createState({ seed: `law${s.int(0, 9999)}`, years: 12, players: n, law });
        return { state, law, me: state.ids[s.int(0, n - 1)] };
      },
      prop: (v) => {
        const agents = Object.fromEntries(v.state.ids.map((id) => [id, M.steward.BOTS.steward.agent]));
        const tips = M.advisor.advise(v.state, v.me);
        if (!Array.isArray(tips) || tips.length > 4) return `advise 返回非法：${JSON.stringify(tips)}`;
        const r = M.turn.playYear(v.state, agents, null);
        if (r.state.law !== v.law) return `law 丢失：期望 ${v.law}，实际 ${r.state.law}`;
        for (const id of r.state.ids) {
          const c = r.state.cities[id];
          if (!Number.isFinite(c.gold) || c.gold < 0 || !Number.isFinite(c.food) || c.food < 0) return `法则 ${v.law} 下 ${id} 资源非法`;
        }
        return true;
      },
      show: (v) => ({ law: v.law, seed: v.state.seed, me: v.me }),
    }),
  },
];
