// 规则型城主的性格与城邦信条：开局随机分给老总管、皇上、见习城主，让对局更多变。
// 性格改打法（好战、谨慎、重利……），信条是虚构的治国理念（尚武、重商、崇法……），只做轻微偏好，不涉及任何现实政治。
// 做法：在原来的决定上再改几笔（招兵、出兵、建造、传教、出价），改完仍走 validateDecision。
// 守约：老总管和皇上从不背约——它们的性格只打没有和约、同盟的城；只有见习城主的"诡诈"会背约。
import { BUILDINGS, ECON, MIL, FAITH, SPELLS } from './constants.js';
import { alive, adjacentTo, has, economy, militia, terrainMult, treatyBetween, bound, arcaneLevel, victoryOn, owned, truceOn } from './state.js';
import { rng } from './rng.js';

export const PERSONAS = {
  balanced: { name: '中庸', desc: '不偏不倚，照本分行事' },
  warlike: { name: '好战', desc: '年年扩军，专挑好欺负的邻居下手' },
  cunning: { name: '诡诈', desc: '兵力远超邻居时翻脸夺地（老总管、皇上会先废约，见习城主直接背约）' },
  cautious: { name: '谨慎', desc: '高墙重兵，从不主动出兵' },
  mercantile: { name: '重利', desc: '修市集港口，和所有人通商，囤金币' },
  pious: { name: '虔诚', desc: '修教堂圣堂，四处传教' },
  scholarly: { name: '好学', desc: '修法师塔、图书馆，法力全投研究' },
  raider: { name: '劫掠', desc: '常拿一半兵抢邻居守得最差的边地' },
  opportunist: { name: '投机', desc: '谁把兵派出去了、家里空了，就趁机打它' },
  erratic: { name: '无常', desc: '时常不按常理出牌' },
};
export const CREEDS = {
  martial: { name: '尚武', desc: '多招兵' },
  commerce: { name: '重商', desc: '多通商，不竞拍学院' },
  arcana: { name: '崇法', desc: '余下的法力都投研究' },
  devotion: { name: '虔信', desc: '早修大教堂，外来教义一冒头就肃清' },
  steadfast: { name: '守成', desc: '只打打过自己的人' },
  frontier: { name: '开拓', desc: '殖民出价更高' },
  courtesy: { name: '礼义', desc: '不接背约者的任何提议' },
};
const P_KEYS = Object.keys(PERSONAS), C_KEYS = Object.keys(CREEDS);

// 按种子和座位决定，同一局重开结果一样。中庸占三成
export function rollPersona(seed, i, bot) {
  const R = rng(String(seed), 'persona', i, bot);
  let p = R.next() < 0.3 ? 'balanced' : R.pick(P_KEYS.filter((k) => k !== 'balanced'));
  const c = R.pick(C_KEYS);
  return { p, c };
}
export const personaLabel = (ps) => (ps ? `${PERSONAS[ps.p]?.name || ''}·${CREEDS[ps.c]?.name || ''}` : '');

const hiT = (c) => Math.floor(c.troops / 10) * 10 + 9; // 只看报告里的十位区间上沿
const defOf = (state, x, r, share = 1) => {
  const c = state.cities[x];
  return (hiT(c) * share * (has(c, 'barracks') ? MIL.barracksMult : 1) + militia(state, r)) * terrainMult(state, r) * 1.1;
};
function spentOf(out) {
  return (out.build ? BUILDINGS[out.build].gold : 0) + (out.claims || []).reduce((n, c) => n + c.bid, 0) + (out.academy_bid || 0) + (out.preach || []).length * FAITH.preachGold + (out.festival ? ECON.festivalGold : 0);
}
function maxRecruit(state, id, out, keepGold = 10) {
  const me = state.cities[id];
  const e = economy(state, id);
  const rc = has(me, 'barracks') || out.build === 'barracks' ? ECON.recruitGoldBarracks : ECON.recruitGold;
  const foodRoom = Math.max(0, Math.floor(4 * (e.food.net + me.food / 3)));
  return Math.max(0, Math.min(Math.floor(me.pop * ECON.recruitCapPerPop), Math.floor((me.gold - spentOf(out) - keepGold) / rc), foodRoom, Math.floor((me.pop - 4) / ECON.recruitPop)));
}
const canBuild = (state, id, b, out) => {
  const me = state.cities[id], d = BUILDINGS[b];
  if (!d || has(me, b) || out.build === b) return false;
  if (d.needArcane && arcaneLevel(me) < d.needArcane) return false;
  if ((d.needBuild || []).some((x) => !has(me, x))) return false;
  if (d.needPrestige && me.prestige < d.needPrestige) return false;
  if (d.victory && !victoryOn(state, d.victory)) return false;
  return me.gold - spentOf({ ...out, build: null }) >= d.gold && me.mana >= d.mana;
};
// 一块能打的邻地（守约：honor 时跳过有和约/同盟的城）
function targets(state, id, honor, filter = () => true, share = 1) {
  const adj = adjacentTo(state, id).map((r) => state.regions[r]);
  return adj.filter((r) => r.owner && r.owner !== id && state.cities[r.owner]?.alive && !(honor && bound(state, id, r.owner)) && filter(r))
    .map((r) => ({ r, def: defOf(state, r.owner, r, share) * (r.type === 'capital' ? 1.6 : 1) })).sort((a, b) => a.def - b.def);
}
const power = (me, n) => n * (has(me, 'barracks') ? MIL.barracksMult : 1) * 0.9;
const addAttack = (out, a) => { out.attacks = [...(out.attacks || []).filter((x) => x.region !== a.region)].slice(0, MIL.maxAttacks - 1).concat(a); };

const MOD = {
  balanced: (out) => out,
  warlike(out, state, id, honor) {
    const me = state.cities[id];
    if (!has(me, 'barracks') && canBuild(state, id, 'barracks', out)) out.build = 'barracks';
    out.recruit = Math.max(out.recruit || 0, maxRecruit(state, id, out));
    if (state.year < 5) return out;
    const send = Math.floor(me.troops * 0.8);
    const t = targets(state, id, honor).find((x) => power(me, send) > x.def);
    if (t) addAttack(out, { region: t.r.id, troops: send });
    return out;
  },
  cunning(out, state, id, honor) {
    const me = state.cities[id];
    out.recruit = Math.max(out.recruit || 0, Math.floor(maxRecruit(state, id, out) * 0.6));
    if (state.year < 8) return out;
    const weak = targets(state, id, false, (r) => hiT(state.cities[r.owner]) * 2 <= me.troops);
    if (!weak.length) return out;
    const t = weak[0];
    if (honor && bound(state, id, t.r.owner)) {
      const tr = bound(state, id, t.r.owner);
      if (!(out.cancel || []).some((c) => c.with === t.r.owner)) out.cancel = [...(out.cancel || []), { type: tr.type, with: t.r.owner }]; // 先废约，明年再动手
      return out;
    }
    const send = Math.floor(me.troops * 0.85);
    if (power(me, send) > t.def) addAttack(out, { region: t.r.id, troops: send });
    return out;
  },
  cautious(out, state, id) {
    const me = state.cities[id];
    delete out.attacks;
    for (const b of ['walls', 'barracks']) if (canBuild(state, id, b, out)) { out.build = b; break; }
    const near = targets(state, id, false).map((t) => hiT(state.cities[t.r.owner]));
    if (me.troops < Math.max(15, ...near) * 1.1) out.recruit = Math.max(out.recruit || 0, maxRecruit(state, id, out, 20));
    return out;
  },
  mercantile(out, state, id) {
    for (const b of ['market', 'harbor', 'emporium', 'colossus']) if (canBuild(state, id, b, out)) { out.build = b; break; }
    out.academy_bid = 0;
    return out;
  },
  pious(out, state, id) {
    const me = state.cities[id];
    if (!victoryOn(state, 'faith')) return out;
    for (const b of ['cathedral', 'sanctum']) if (canBuild(state, id, b, out)) { out.build = b; break; }
    if (has(me, 'cathedral') && !(out.preach || []).length) {
      const t = alive(state).filter((x) => x !== id).sort((a, b) => ((state.cities[a].faith || {})[a] ?? 10) - ((state.cities[b].faith || {})[b] ?? 10) || a.localeCompare(b));
      const n = Math.min(FAITH.maxPreach, Math.floor((me.gold - spentOf(out) - 20) / FAITH.preachGold));
      if (n > 0) out.preach = t.slice(0, n);
    }
    return out;
  },
  scholarly(out, state, id) {
    const me = state.cities[id];
    for (const b of ['tower', 'library', ...(victoryOn(state, 'arcane') ? ['gate'] : [])]) if (canBuild(state, id, b, out)) { out.build = b; break; }
    const keep = victoryOn(state, 'arcane') && has(me, 'library') && !has(me, 'gate') ? BUILDINGS.gate.mana : 6;
    if (me.mana - (out.spells || []).length * 6 > keep) out.research = Math.max(out.research || 0, me.mana - keep - (out.spells || []).length * 6);
    return out;
  },
  raider(out, state, id, honor) {
    const me = state.cities[id];
    out.recruit = Math.max(out.recruit || 0, Math.floor(maxRecruit(state, id, out) * 0.5));
    if (state.year < 4) return out;
    const send = Math.floor(me.troops * 0.5);
    const t = targets(state, id, true, (r) => r.type !== 'capital').find((x) => power(me, send) > x.def); // 劫掠从不背约
    if (t) addAttack(out, { region: t.r.id, troops: send });
    return out;
  },
  opportunist(out, state, id, honor, ctx) {
    const me = state.cities[id];
    const sent = {};
    for (const b of ctx.prev?.battles || []) if (b.attacker && b.attacker !== id) sent[b.attacker] = (sent[b.attacker] || 0) + b.troops;
    const send = Math.floor(me.troops * 0.7);
    const t = targets(state, id, true, (r) => !!sent[r.owner], 0.4).find((x) => power(me, send) > x.def);
    if (t) addAttack(out, { region: t.r.id, troops: send });
    return out;
  },
  erratic(out, state, id, honor) {
    const R = rng(state.seed, 'erratic', state.year, id);
    const me = state.cities[id];
    if (R.next() < 0.25) out.tax = R.pick(['low', 'normal', 'high']);
    if (R.next() < 0.25) out.recruit = Math.floor(maxRecruit(state, id, out) * R.next());
    if (R.next() < 0.15 && state.year > 5) {
      const t = targets(state, id, honor, (r) => r.type !== 'capital');
      if (t.length) addAttack(out, { region: R.pick(t).r.id, troops: Math.floor(me.troops * 0.5) });
    }
    return out;
  },
};
const CREED = {
  martial(out, state, id) { const n = out.recruit || 0; const extra = Math.max(1, Math.round(n * 0.25)); out.recruit = Math.min(n + extra, n + maxRecruit(state, id, out)); return out; },
  commerce(out) { out.academy_bid = 0; return out; },
  arcana(out, state, id) { const me = state.cities[id]; const spare = me.mana - (out.research || 0) - (out.spells || []).length * 6 - (out.build ? BUILDINGS[out.build].mana : 0) - 4; if (spare > 0) out.research = (out.research || 0) + spare; return out; },
  devotion(out, state, id) {
    if (!victoryOn(state, 'faith')) return out;
    const me = state.cities[id];
    if (!out.build && canBuild(state, id, 'cathedral', out)) out.build = 'cathedral';
    const f = me.faith || {}; const own = f[id] ?? FAITH.start;
    const top = Math.max(0, ...Object.entries(f).filter(([k]) => k !== id).map(([, v]) => v));
    if (top >= own * 0.7 && top >= 20 && !(me.purgedAt != null && state.year - me.purgedAt < FAITH.purgeEvery) && me.gold - spentOf(out) >= FAITH.purgeGold + 10) out.purge = true;
    return out;
  },
  steadfast(out, state, id, honor, ctx) {
    const hitMe = new Set((ctx.prev?.battles || []).filter((b) => b.defender === id).map((b) => b.attacker));
    if (out.attacks) out.attacks = out.attacks.filter((a) => hitMe.has(state.regions[a.region]?.owner));
    return out;
  },
  frontier(out) { if (out.claims) out.claims = out.claims.map((c) => ({ ...c, bid: Math.round(c.bid * 1.3) })); return out; },
  courtesy(out, state, id, honor, ctx) {
    const bad = new Set((ctx.prev?.chronicle || []).filter((x) => x.kind === 'betray').map((x) => x.cities[0]));
    if (out.accept && bad.size) out.accept = out.accept.filter((oid) => { const o = (ctx.offers || []).find((y) => y.id === oid); return !o || !bad.has(o.from); });
    return out;
  },
};
const COURTESY_DIPL = (d, state, id) => d;

// 包一层：先让原来的城主拿主意，再按性格和信条改。老总管守约（honor），皇上、见习城主不一定
export function wrapAgent(agent, ps, bot) {
  if (!ps) return agent;
  const honor = bot === 'steward'; // 老总管守约；皇上、见习城主想背就背
  const mod = MOD[ps.p] || MOD.balanced;
  const creed = CREED[ps.c] || ((o) => o);
  return {
    diplomacy(state, id, ctx) {
      const d = agent.diplomacy(state, id, { ...ctx, persona: ps });
      if ((ps.p === 'mercantile' || ps.c === 'commerce') && bot !== 'emperor') { // 皇上自己会挑通商对象（不给侵略者递约）
        const have = new Set((d.offers || []).map((o) => `${o.type}:${o.to}`));
        const add = alive(state).filter((x) => x !== id && !treatyBetween(state, 'pact', id, x) && !have.has(`pact:${x}`)).map((x) => ({ to: x, type: 'pact' }));
        d.offers = [...(d.offers || []), ...add].slice(0, 4);
      }
      return COURTESY_DIPL(d, state, id);
    },
    decide(state, id, ctx = {}) {
      let out = agent.decide(state, id, { ...ctx, persona: ps });
      out = { ...out };
      if (bot === 'emperor') {
        // 皇上的性格只添不删：自己的出兵（反击、斩首）、建造、竞拍照旧，性格只能多加一处进攻、多招点兵、空着时补个建造。
        // （2026-12-06 真人局：两个"谨慎"皇上的出兵被性格整个删掉，71 年没还过一次手）
        const base = out;
        let m = JSON.parse(JSON.stringify(out));
        m = creed(mod(m, state, id, honor, ctx), state, id, honor, ctx);
        out = { ...base };
        const extra = (m.attacks || []).filter((a) => !(base.attacks || []).some((b) => b.region === a.region));
        if (extra.length) out.attacks = [...(base.attacks || []), ...extra].slice(0, MIL.maxAttacks);
        if ((m.recruit || 0) > (base.recruit || 0)) out.recruit = m.recruit;
        if (!base.build && m.build) out.build = m.build;
        if (!(base.preach || []).length && (m.preach || []).length) out.preach = m.preach;
      } else {
        out = mod(out, state, id, honor, ctx);
        out = creed(out, state, id, honor, ctx);
      }
      const me = state.cities[id];
      if (out.recruit) out.recruit = Math.min(out.recruit, Math.floor(me.pop * ECON.recruitCapPerPop));
      if (truceOn(state)) { // 停战令期间不打别国、不施敌对法术
        if (out.attacks) out.attacks = out.attacks.filter((a) => !state.regions[a.region]?.owner);
        if (out.spells) out.spells = out.spells.filter((x) => !(SPELLS[x?.spell || x]?.hostile && x?.target));
      }
      // 出兵不超过手里的兵（扣掉出征的）
      if (out.attacks) {
        let left = me.troops - (out.crusade || 0);
        out.attacks = out.attacks.filter((a) => { if (a.troops > left || a.troops <= 0) return false; left -= a.troops; return true; });
        if (!out.attacks.length) delete out.attacks;
      }
      if (out.attacks && honor) out.attacks = out.attacks.filter((a) => !bound(state, id, state.regions[a.region]?.owner)); // 守约
      return out;
    },
  };
}
