// 皇上（规则型城主）修过的漏洞 → 属性测试。
import { csState, csBrief, SEAT_IDS } from './cs-gen.js';

const BASE = {
  state: 'citystate/engine/state.js', steward: 'citystate/engine/steward.js', turn: 'citystate/engine/turn.js',
  constants: 'citystate/engine/constants.js', resolve: 'citystate/engine/resolve.js', orders: 'citystate/engine/orders.js',
};
const EMP = { ...BASE, emperor: 'citystate/engine/emperor.js' };
const EARS = { ...BASE, ears: 'citystate/engine/emperor-ears.js' };

// 收信人、写信人、第三方：6 人局里任意三座不同的城
const trio = (s, n) => { const ids = s.shuffle(SEAT_IDS.slice(0, n)); return { me: ids[0], from: ids[1], x: ids[2] }; };
const sixState = (M, s) => M.state.createState({ seed: `e${s.int(0, 999)}`, years: 16, players: s.int(3, 6) }).state;

// 把皇上的决定交给引擎结算一年（其余城照常由老总管/见习城主出手），返回结算结果
function settle(M, v, decision) {
  const st = v.state;
  const agents = Object.fromEntries(st.ids.map((id, i) => [id, M.steward.BOTS[v.kinds[i]].agent]));
  agents[v.me] = { diplomacy: () => ({ messages: [], offers: [] }), decide: () => decision };
  return M.turn.playYear(st, agents, v.prev);
}
// 皇上决策：look=false 只用规则（快），true 带价值网络推演（慢，修过的漏洞有的出在推演的改法里）
const decideOf = (M, v, look) => M.emperor.emperor.decide(v.state, v.me, { prev: v.prev, inbox: [], offers: [], noLook: !look });

export default [
  {
    id: 'emp-ears-six-seats',
    title: '皇上读信：6 人局里点名 E/F 城（破法、合纵、提防、进攻）一样听得出第三方是谁',
    fixedIn: '11f0780',
    runs: 200,
    mods: EARS,
    make: (M) => ({
      gen: (s) => {
        const state = sixState(M, s);
        const t = trio(s, state.n);
        const tpl = s.pick([
          (x) => `${x} 的飞升进度已近，年底可能直接获胜。请今年对 ${x} 施放破法咒。`,
          (x) => `我们联手攻打 ${x}，两线夹击。`,
          (x) => `${x} 扩张迅猛，我们需要提防 ${x}。`,
          (x) => `今年我将出兵进攻 ${x} 城。`,
        ]);
        return { state, ...t, text: tpl(t.x), to: s.pick([t.me, 'all']) };
      },
      prop: (v) => {
        const h = M.ears.hear(v.state, v.me, { from: v.from, to: v.to, text: v.text });
        return h.target === v.x || `应听出第三方 ${v.x}，实际 target=${h.target}，意图 ${h.tags.join('')}`;
      },
      show: (v) => ({ n: v.state.n, me: v.me, from: v.from, x: v.x, to: v.to, text: v.text }),
    }),
  },
  {
    id: 'emp-ears-promise-six',
    title: '皇上读信：许诺"日后必支持 E/F"和"支持 A–D"一样算许诺投票',
    fixedIn: 'props', brokenAt: '6efb917', // 本次新发现：A–F 修复时漏了 w 规则里写死的"支持A|支持B|支持C|支持D"
    runs: 100,
    mods: EARS,
    make: (M) => ({
      gen: (s) => { const state = sixState(M, s); return { state, ...trio(s, state.n), lead: s.pick(['日后', '下届', '将来']) }; },
      prop: (v) => {
        const h = M.ears.hear(v.state, v.me, { from: v.from, to: v.me, text: `你若竞选盟主，我${v.lead}必支持${v.me}。` });
        return h.tags.includes('w') || h.tags.includes('W') || `没听出许诺（意图 ${h.tags.join('')}）`;
      },
      show: (v) => ({ n: v.state.n, me: v.me, from: v.from, lead: v.lead }),
    }),
  },
  {
    id: 'emp-ears-ledger-roundtrip',
    title: '皇上账本：来信摘要 pack → unpack 不丢人（6 人局 E/F 来信以前被丢）',
    fixedIn: '11f0780',
    runs: 300,
    mods: EARS,
    make: (M) => ({
      gen: (s) => {
        const froms = s.subset(SEAT_IDS);
        const by = {};
        for (const f of froms.slice(0, 4)) { // 账本限 100 字：最多四家
          const others = SEAT_IDS.filter((x) => x !== f);
          by[f] = { from: f, private: s.bool(), tags: [...new Set(s.array(() => s.pick([...'pckyvhadgsfo']), 0, 3))].sort(), want: [], yieldR: [], noBid: [], target: s.bool() ? s.pick(others) : null };
        }
        return by;
      },
      prop: (by) => {
        const back = M.ears.unpackHeard(M.ears.packHeard(by));
        for (const [f, h] of Object.entries(by)) {
          const b = back[f];
          if (!b) return `${f} 的来信摘要丢了`;
          if (b.tags.join('') !== h.tags.join('') || b.target !== h.target || b.private !== h.private) return `${f}：${JSON.stringify(h)} → ${JSON.stringify(b)}`;
        }
        return true;
      },
    }),
  },
  {
    id: 'emp-no-gate-when-arcane-off',
    title: '关掉星界飞升时，皇上再有钱有法力也不建星界之门',
    fixedIn: '1d63bb1',
    runs: 60,
    mods: EMP,
    make: (M) => ({
      gen: (s) => {
        const v = csState(s, M, { warm: 8, rich: true, victories: (s2, ALL) => { const r = ALL.filter((x) => x !== 'arcane' && s2.bool(0.6)); return r.length ? r : ['conquest']; } });
        const c = v.state.cities[v.me];
        for (const b of ['tower', 'library']) if (!c.buildings.includes(b)) c.buildings.push(b);
        c.buildings = c.buildings.filter((b) => b !== 'gate');
        c.research = Math.max(c.research, M.constants.ARCANE[3] + s.int(0, 40));
        c.gold += 400; c.mana += 60;
        return { ...v, look: s.bool(0.25) };
      },
      prop: (v) => {
        const d = decideOf(M, v, v.look);
        return d.build !== 'gate' || '关掉了星界飞升，皇上还在建星门';
      },
      show: (v) => ({ look: v.look, ...csBrief(v) }),
    }),
  },
  {
    id: 'emp-betray-has-reason',
    title: '皇上背约必有所图：只为拦下快飞升的对手破法，或在没开星门、民心不低、没有停战令时偷袭打得下的地（2026-12-06 起用户允许皇上背约）',
    fixedIn: 'props',
    runs: 80,
    mods: EMP,
    make: (M) => ({
      gen: (s) => {
        const v = csState(s, M, { warm: 10 });
        // 一半的局面造一个"和皇上有约、今年就要飞升"的对手——最容易诱使背约的情形
        if (s.bool()) {
          const others = v.state.ids.filter((x) => x !== v.me && v.state.cities[x].alive);
          const x = s.pick(others), c = v.state.cities[x], me = v.state.cities[v.me];
          for (const b of ['tower', 'library', 'gate']) if (!c.buildings.includes(b)) c.buildings.push(b);
          c.ascension = M.constants.WIN.ascension - s.int(1, 15); c.research = 60; c.mana += 20;
          me.research = Math.max(me.research, M.constants.ARCANE[3]); me.mana += 40;
          if (!me.buildings.includes('tower')) me.buildings.push('tower');
          const type = s.pick(['peace', 'alliance']);
          v.state.treaties = v.state.treaties.filter((t) => !((t.a === x && t.b === v.me) || (t.a === v.me && t.b === x)) || t.type === 'pact');
          v.state.treaties.push({ type, a: v.me, b: x, since: 1 });
          v.state.edicts = (v.state.edicts || []).filter((e) => e.type !== 'truce');
        }
        return { ...v, look: s.bool(0.25) };
      },
      prop: (v) => {
        const d = decideOf(M, v, v.look);
        const r = settle(M, v, d);
        const st = v.state, me = st.cities[v.me], C = M.constants;
        const truce = (st.edicts || []).some((e) => e.type === 'truce' && e.from <= st.year && e.until >= st.year);
        const bad = r.record.chronicle.filter((e) => e.kind === 'betray' && e.cities && e.cities[0] === v.me).filter((e) => {
          const t = st.cities[e.cities[1]];
          if (/施展/.test(e.text)) return !(t.buildings.includes('gate') && (t.ascension || 0) >= C.WIN.ascension * 0.5); // 破法拦飞升
          return me.buildings.includes('gate') || me.stability < 45 || truce; // 偷袭：冲星门、民心低、停战令期间不该背约
        });
        return !bad.length || bad.map((e) => e.text).join('；');
      },
      show: (v) => ({ look: v.look, ...csBrief(v) }),
    }),
  },
  {
    id: 'emp-orders-valid',
    title: '皇上的指令永远合法：校验器一条都不驳回（包括停战令期间不施敌对法术）',
    fixedIn: 'b18add1',
    runs: 80,
    mods: EMP,
    make: (M) => ({
      gen: (s) => {
        const v = csState(s, M, { warm: 10 });
        if (s.bool(0.5)) { // 停战令生效中，并给皇上念敌对法术的本钱
          v.state.edicts = [...(v.state.edicts || []).filter((e) => e.type !== 'truce'), { type: 'truce', target: null, from: v.state.year, until: v.state.year + 1, id: 'M0', year: v.state.year - 1, by: v.me }];
          const me = v.state.cities[v.me];
          me.research = Math.max(me.research, M.constants.ARCANE[3]); me.mana += 40;
          if (!me.buildings.includes('tower')) me.buildings.push('tower');
        }
        return { ...v, look: s.bool(0.25) };
      },
      prop: (v) => {
        const d = decideOf(M, v, v.look);
        const r = M.orders.validateDecision(v.state, v.me, d, []);
        return !r.rejects.length || r.rejects.join('；');
      },
      show: (v) => ({ look: v.look, ...csBrief(v) }),
    }),
  },
];
