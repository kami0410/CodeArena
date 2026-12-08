// 皇上（规则型城主）修过的漏洞 → 属性测试。
import { csState, csBrief, SEAT_IDS } from './cs-gen.js';

const BASE = {
  state: 'citystate/engine/state.js', steward: 'citystate/engine/steward.js', turn: 'citystate/engine/turn.js',
  constants: 'citystate/engine/constants.js', resolve: 'citystate/engine/resolve.js', orders: 'citystate/engine/orders.js',
};
const EMP = { ...BASE, emperor: 'citystate/engine/emperor.js' };
const EARS = { ...BASE, ears: 'citystate/engine/emperor-ears.js' };
const EMPP = { ...EMP, persona: 'citystate/engine/persona.js' };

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
  {
    id: 'emp-persona-keeps-attacks',
    title: '皇上的性格只添不删：任何性格和信条包上去，皇上自己的出兵（反击、斩首）一处不少，建造不被换掉',
    fixedIn: 'props', // 2026-12-06 真人局：两个"谨慎"皇上的出兵被性格整个删掉，71 年没还过一次手
    runs: 60,
    mods: EMPP,
    make: (M) => ({
      gen: (s) => ({ ...csState(s, M, { warm: s.int(6, 20) }), p: s.pick(Object.keys(M.persona.PERSONAS)), c: s.pick(Object.keys(M.persona.CREEDS)) }),
      prop: (v) => {
        const ctx = { prev: v.prev, inbox: [], offers: [], noLook: true };
        const base = M.emperor.emperor.decide(v.state, v.me, ctx);
        const w = M.persona.wrapAgent(M.emperor.emperor, { p: v.p, c: v.c }, 'emperor').decide(v.state, v.me, ctx);
        const lost = (base.attacks || []).filter((a) => !(w.attacks || []).some((b) => b.region === a.region));
        if (lost.length && !M.state.truceOn(v.state)) return `性格 ${v.p}/${v.c} 删掉了出兵 ${JSON.stringify(lost)}`;
        if (base.build && w.build !== base.build) return `性格 ${v.p}/${v.c} 把建造 ${base.build} 换成了 ${w.build}`;
        return true;
      },
      show: (v) => ({ p: v.p, c: v.c, ...csBrief(v) }),
    }),
  },
  {
    id: 'emp-ambition-strikes',
    title: '开着武功一统、天下太平多年：皇上兵力是邻居的 2.5 倍、没人滚雪球时，一定主动出兵（不再坐着发展）',
    fixedIn: 'props', // 2026-12-07 kami：皇上们自己打时谁都不出手，几十年一块地都不换
    runs: 40,
    mods: EMP,
    make: (M) => ({
      gen: (s) => {
        const v = csState(s, M, { minPlayers: 3, warm: s.int(4, 12), victories: () => ['conquest'] });
        const st = v.state;
        st.endless = true; st.years = null; st.year = Math.max(st.year, 30); st.quiet = 10; st.edicts = [];
        st.treaties = st.treaties.filter((t) => t.a !== v.me && t.b !== v.me);
        for (const id of st.ids) { const c = st.cities[id]; c.memo = ''; c.troops = id === v.me ? 75 : 30; c.dragon = false; if (id !== v.me) c.buildings = c.buildings.filter((b) => b !== 'walls' && b !== 'barracks'); }
        st.cities[v.me].pop = Math.max(st.cities[v.me].pop, 12);
        return v;
      },
      prop: (v) => {
        const adj = M.state.adjacentTo(v.state, v.me).filter((r) => v.state.regions[r].owner && v.state.regions[r].owner !== v.me);
        if (!adj.length) return true;
        const d = M.emperor.emperor.decide(v.state, v.me, { prev: null, inbox: [], offers: [], noLook: true });
        return (d.attacks || []).length > 0 || `兵力 75 对 30，一兵未发：${JSON.stringify(d.attacks || [])}`;
      },
      show: (v) => csBrief(v),
    }),
  },
  {
    id: 'emp-eliminated-attacker-no-crash',
    title: '去年进攻过自己的城邦今年出局后，attackersOf 不再返回它，皇上和老总管都不会崩溃',
    fixedIn: '6562c67',
    runs: 80,
    mods: { ...EMP, politics: 'citystate/engine/politics.js' },
    make: (M) => ({
      gen: (s) => {
        const v = csState(s, M, { minPlayers: 3, warm: s.int(2, 8) });
        const st = structuredClone(v.state);
        const dead = s.pick(st.ids.filter((x) => x !== v.me));
        st.cities[dead].alive = false;
        st.cities[dead].troops = 0;
        for (const r of Object.values(st.regions)) if (r.owner === dead) r.owner = null;
        st.treaties = st.treaties.filter((t) => t.a !== dead && t.b !== dead);
        const prev = { year: st.year - 1, chronicle: [], battles: [{ attacker: dead, defender: v.me, to: 'R1', troops: 15, loss: 5, captured: false }] };
        return { ...v, state: st, prev, dead };
      },
      prop: (v) => {
        const att = M.politics.attackersOf(v.prev, v.me, v.state);
        if (att.includes(v.dead)) return `attackersOf 返回了已出局城邦 ${v.dead}`;
        M.emperor.emperor.diplomacy(v.state, v.me, { prev: v.prev });
        M.emperor.emperor.decide(v.state, v.me, { prev: v.prev, inbox: [], offers: [], noLook: true });
        M.steward.BOTS.steward.agent.decide(v.state, v.me, { prev: v.prev, inbox: [], offers: [] });
        return true;
      },
      show: (v) => ({ dead: v.dead, ...csBrief(v) }),
    }),
  },
  {
    id: 'emp-ears-colloquial-threat',
    title: '皇上读信：能听懂口语化的辱骂与威胁，识别出威胁/辱骂意图',
    fixedIn: '47e0c62',
    runs: 100,
    mods: { ears: 'citystate/engine/emperor-ears.js', state: 'citystate/engine/state.js' },
    make: (M) => {
      const insults = ['你个蠢货', '滚蛋吧', '老子今年就灭了你', '不服干死你', '等着被我踏平首都', '废话少说，准备挨打'];
      return {
        gen: (s) => ({ n: s.int(2, 6), line: s.pick(insults), pad: s.pick(['', '哈哈，', '听好了：']) }),
        prop: (v) => {
          const { state } = M.state.createState({ seed: 'ear_col', years: 10, players: v.n });
          const from = state.ids[v.n - 1];
          const res = M.ears.hearAll(state, 'A', [{ from, to: 'A', text: v.pad + v.line }]);
          const tags = res[from]?.tags || '';
          return (tags.includes('h') || tags.includes('u')) || `未识别口语威胁/辱骂：${v.line} → ${JSON.stringify(res)}`;
        },
      };
    },
  },
];
