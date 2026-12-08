// 城邦争霸引擎的不变式检查：大量随机对局（规则城主 + 乱下指令的"捣乱城主"），每年结算后逐条核对。
// 用法：node citystate/scripts/invariants.js [局数=200] [--seed=前缀] [--quick] [--honest]
// --honest：额外检查"皇上绝不背约"（2026-12-06 起用户允许皇上背约，默认不查）
// 任何一条不成立都会打印可复现的种子和席位，退出码 1。零依赖。
import { createState, alive, owned, capitalOf, scoreOf, treatyBetween, victoryOn } from '../engine/state.js';
import { validateDiplomacy, validateDecision } from '../engine/orders.js';
import { collectDiplomacy } from '../engine/turn.js';
import { resolveYear } from '../engine/resolve.js';
import { BOTS } from '../engine/steward.js';
import { rollPersona, wrapAgent } from '../engine/persona.js';
import { rng } from '../engine/rng.js';
import { VICTORY_ORDER, BUILDINGS, SPELLS, TAX_ORDER, ECON } from '../engine/constants.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const GAMES = Number(args[0] || 200);
const PREFIX = (process.argv.find((a) => a.startsWith('--seed=')) || '--seed=inv').slice(7);
const QUICK = process.argv.includes('--quick');
const HONEST = process.argv.includes('--honest');

// —— 捣乱城主：每年随机下一堆指令，合法的、越界的、类型错的都有 ——
function chaos(seedTag) {
  return {
    diplomacy(state, id) {
      const R = rng(seedTag, id, state.year, 'd');
      const others = state.ids.filter((x) => x !== id);
      const regs = Object.keys(state.regions);
      const junk = () => R.pick([null, -5, 1e9, 'x', [], {}, 3.7, true]);
      const offers = [];
      for (let k = R.int(0, 4); k > 0; k--) {
        const type = R.pick(['trade', 'pact', 'peace', 'alliance', 'motion', 'bogus']);
        if (type === 'motion') offers.push({ type, motion: R.pick(['sanction', 'truce', 'relief', 'x']), target: R.pick([...others, id, junk()]) });
        else if (type === 'trade') {
          const b = () => ({ gold: R.pick([0, R.int(0, 80), junk()]), food: R.int(0, 30), mana: R.int(0, 10), regions: R.next() < 0.3 ? [R.pick(regs)] : [] });
          offers.push({ type, to: R.pick([...others, junk()]), give: b(), get: b() });
        } else offers.push({ type, to: R.pick([...others, junk()]) });
      }
      const messages = R.next() < 0.5 ? [{ to: R.pick([...others, 'all']), text: '随便说点什么' }] : [];
      return R.next() < 0.05 ? junk() : { messages, offers };
    },
    decide(state, id, ctx) {
      const R = rng(seedTag, id, state.year, 'o');
      const c = state.cities[id];
      const others = state.ids.filter((x) => x !== id);
      const regs = Object.keys(state.regions);
      const junk = () => R.pick([null, -5, 1e9, 'x', [], {}, 3.7, true, NaN]);
      const mine = Object.values(state.regions).filter((r) => r.owner === id).map((r) => r.id);
      const near = [...new Set(mine.flatMap((r) => state.regions[r].adj))].filter((r) => !mine.includes(r));
      const o = {
        tax: R.pick([...TAX_ORDER, null, 'bogus']),
        build: R.pick([...Object.keys(BUILDINGS), null, junk()]),
        recruit: R.pick([0, R.int(0, 30), junk()]),
        research: R.pick([0, R.int(0, c.mana + 5), junk()]),
        claims: Array.from({ length: R.int(0, 3) }, () => ({ region: R.pick(near.length && R.next() < 0.8 ? near : regs), bid: R.pick([ECON.claimMinBid, R.int(0, 60), junk()]) })),
        attacks: Array.from({ length: R.int(0, 3) }, () => ({ region: R.pick(near.length && R.next() < 0.8 ? near : regs), troops: R.pick([R.int(1, Math.max(1, c.troops)), c.troops, junk()]) })),
        spells: Array.from({ length: R.int(0, 3) }, () => ({ spell: R.pick(Object.keys(SPELLS)), target: R.pick([...others, junk()]) })),
        academy_bid: R.pick([0, R.int(0, 50)]),
        festival: R.next() < 0.2,
        welcome: R.pick([0, R.int(0, 20)]),
        respond: { plague: 'quarantine', famine: 'import', heresy: 'tolerate', scholar: 'host' },
        crusade: R.pick([0, R.int(0, 10)]),
        accept: (ctx.offers || []).filter(() => R.next() < 0.5).map((x) => x.id),
        cancel: state.treaties.filter((t) => (t.a === id || t.b === id) && R.next() < 0.2).map((t) => ({ type: t.type, with: t.a === id ? t.b : t.a })),
        vote: R.pick([...others, id, null]),
        lobby: R.pick([0, R.int(0, 5)]),
        preach: others.filter(() => R.next() < 0.3),
        purge: R.next() < 0.1,
        dragonkin: R.pick([0, R.int(0, 15), junk()]),
        dragon: R.pick([null, 'home', { burn: R.pick([...others, junk()]) }, { join: R.pick(regs) }, junk()]),
        memo: R.next() < 0.1 ? 'x'.repeat(5000) : 'm',
      };
      return R.next() < 0.03 ? junk() : o;
    },
  };
}

// —— 检查 ——
const fails = [];
let checks = 0;
function inv(cond, name, ctx) {
  checks++;
  if (!cond) fails.push({ name, ...ctx });
}
const bad = (v) => typeof v !== 'number' || !Number.isFinite(v);

function checkState(s, ctx, info) {
  const live = alive(s);
  for (const id of s.ids) {
    const c = s.cities[id];
    for (const k of ['gold', 'food', 'mana', 'troops', 'pop', 'research', 'ascension', 'seals']) {
      inv(!bad(c[k]) && c[k] >= 0, `资源非负且有限：${k}`, { ...ctx, id, v: c[k] });
    }
    for (const k of ['gold', 'food', 'mana', 'troops', 'research', 'ascension', 'seals']) inv(Number.isInteger(c[k]), `整数资源：${k}`, { ...ctx, id, v: c[k] });
    inv(!bad(c.prestige), '声望有限', { ...ctx, id, v: c.prestige });
    inv(!bad(c.stability) && c.stability >= 0 && c.stability <= 100, '民心在 0–100', { ...ctx, id, v: c.stability });
    if (c.alive) {
      const cap = capitalOf(s, id);
      inv(cap && cap.owner === id, '存活城邦拥有自己的首都', { ...ctx, id });
      const storage = ECON.storage + (c.buildings.includes('granary') ? ECON.granaryStorage : 0);
      inv(c.food <= storage, '年底粮食不超过粮仓容量', { ...ctx, id, v: c.food, storage });
      inv(Math.abs(c.score - scoreOf(s, id).total) < 1e-9, '得分与公式一致', { ...ctx, id, v: c.score, want: scoreOf(s, id).total });
    } else {
      inv(owned(s, id).length === 0, '出局城邦没有领地', { ...ctx, id });
      inv(!s.treaties.some((t) => t.a === id || t.b === id), '出局城邦没有条约', { ...ctx, id });
    }
    inv(new Set(c.buildings).size === c.buildings.length, '建筑不重复', { ...ctx, id });
    const kin = c.dragonkin || 0;
    inv(Number.isInteger(kin) && kin >= 0 && kin <= c.troops, '龙裔战士为非负整数且不超过总兵力', { ...ctx, id, kin, troops: c.troops });
    if (!c.alive) inv(kin === 0 && !c.dragon, '出局城邦没有龙裔也没有巨龙', { ...ctx, id });
  }
  const dragonLords = s.ids.filter((id) => s.cities[id].dragon);
  inv(dragonLords.length <= 1, '至多一座城邦拥龙', { ...ctx, dragonLords });
  if (s.dragon) {
    const modes = (s.dragon.alive ? 1 : 0) + (s.dragon.boundBy ? 1 : 0) + (s.dragon.slainBy ? 1 : 0);
    inv(modes <= 1, '巨龙状态互斥（野生/被契约/被斩杀）', { ...ctx, dragon: s.dragon });
    inv((s.dragon.boundBy || null) === (dragonLords[0] || null), 'dragon.boundBy 与城邦拥龙标记一致', { ...ctx, boundBy: s.dragon.boundBy, dragonLords });
  }
  for (const e of s.edicts || []) inv(e.from <= e.until, '议案生效期合法（from <= until）', { ...ctx, edict: e });
  for (const r of Object.values(s.regions)) {
    inv(r.owner === null || (s.cities[r.owner] && s.cities[r.owner].alive), '地块归属为空或存活城邦', { ...ctx, region: r.id, owner: r.owner });
    if (r.type === 'capital' && r.owner !== r.home) inv(!s.cities[r.home]?.alive, '首都易主则原主已出局', { ...ctx, region: r.id });
    inv(!r.adj.includes(r.id), '地块邻接无自环', { ...ctx, region: r.id });
    for (const a of r.adj) inv(s.regions[a]?.adj.includes(r.id), '地块邻接对称', { ...ctx, a: r.id, b: a });
  }
  const seen = new Set();
  const allies = {};
  for (const t of s.treaties) {
    inv(t.a !== t.b, '条约双方不同', ctx);
    const k = [t.type, ...[t.a, t.b].sort()].join(':');
    inv(!seen.has(k), '同一对城邦同类条约至多一份', { ...ctx, k });
    seen.add(k);
    inv(treatyBetween(s, t.type, t.a, t.b) === treatyBetween(s, t.type, t.b, t.a), '条约查询对称', ctx);
    if (t.type === 'alliance') { allies[t.a] = (allies[t.a] || 0) + 1; allies[t.b] = (allies[t.b] || 0) + 1; }
  }
  for (const [id, n] of Object.entries(allies)) inv(n <= 1, '每城至多一个盟友', { ...ctx, id, n });
  if (s.over) {
    inv(s.winner && s.ids.includes(s.winner.id), '结束时有胜者', ctx);
    if (s.winner) {
      inv(s.winner.type === 'score' || victoryOn(s, s.winner.type), '胜利方式是本局启用的霸业（或积分）', { ...ctx, type: s.winner.type });
      if (live.length) inv(s.cities[s.winner.id].alive, '有人存活时胜者存活', ctx);
    }
  }
  if (!s.endless) inv(s.year <= s.years + 1, '限年模式不超期', { ...ctx, year: s.year });
  if (HONEST && info.emperors) for (const x of info.chron) if (x.kind === 'betray') inv(!info.emperors.has(x.cities[0]), '皇上绝不背约', { ...ctx, who: x.cities[0], text: x.text });
  inv(JSON.stringify(JSON.parse(JSON.stringify(s))) === JSON.stringify(s), '状态能无损存成 JSON', ctx);
}

const hash = (o) => { let h = 0x811c9dc5; const t = JSON.stringify(o); for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };

// 跑一局，返回最终状态哈希；checkEvery=true 时逐年核对
function play(cfg, checkEvery) {
  const { seed, players, seats, years, endless, victories, personas } = cfg;
  let { state } = createState({ seed, players, years, endless, victories });
  const agents = {};
  const emperors = new Set();
  state.ids.forEach((id, i) => {
    const b = seats[i];
    if (b === 'chaos') agents[id] = chaos(`${seed}:${id}`);
    else {
      const ps = personas ? rollPersona(seed, i, b) : null;
      agents[id] = ps ? wrapAgent(BOTS[b].agent, ps, b) : BOTS[b].agent;
      if (b === 'emperor') emperors.add(id);
    }
  });
  let prev = null, guard = 0;
  while (!state.over && guard++ < 400) {
    const ctx = { seed, seats: seats.join(','), players, years: endless ? 'endless' : years, victories: victories.join(','), personas, year: state.year };
    const ids = alive(state);
    const dipl = {}, rejects = {};
    for (const id of ids) {
      const v = validateDiplomacy(state, id, agents[id].diplomacy(state, id, { phase: 'diplomacy', prev }));
      dipl[id] = v.value; rejects[id] = v.rejects;
    }
    const { inbox, offers } = collectDiplomacy(state, dipl);
    const decisions = {};
    for (const id of ids) {
      const v = validateDecision(state, id, agents[id].decide(state, id, { phase: 'decision', prev, inbox, offers }), offers);
      decisions[id] = v.value; rejects[id].push(...v.rejects);
    }
    const input = { offers, decisions, rejects };
    const before = checkEvery ? JSON.stringify(state) : null;
    const out = resolveYear(state, input);
    if (checkEvery) {
      inv(JSON.stringify(state) === before, '结算不改动上一年的状态（纯函数）', ctx);
      // 存档往返：从 JSON 读回的状态结算，结果和直接结算一模一样
      const again = resolveYear(JSON.parse(before), JSON.parse(JSON.stringify(input)));
      inv(hash(again.state) === hash(out.state), '存档读回后结算结果相同', ctx);
      checkState(out.state, ctx, { emperors, chron: out.record.chronicle });
    }
    state = out.state; prev = out.record;
  }
  inv(state.over, '对局必然结束', { seed, seats: seats.join(','), year: state.year });
  return { h: hash(state), state };
}

const KINDS = ['emperor', 'steward', 'rookie', 'chaos'];
const t0 = Date.now();
const winTypes = {};
for (let g = 0; g < GAMES; g++) {
  const R = rng(PREFIX, g);
  const players = R.int(2, 6);
  const seats = Array.from({ length: players }, () => R.pick(KINDS));
  const endless = R.next() < 0.15;
  const years = endless ? null : R.int(QUICK ? 6 : 8, QUICK ? 12 : 24);
  let victories = VICTORY_ORDER.filter(() => R.next() < 0.7);
  if (!victories.length) victories = [R.pick(VICTORY_ORDER)];
  const cfg = { seed: `${PREFIX}${g}`, players, seats, years, endless, victories, personas: R.next() < 0.5 };
  let a;
  try { a = play(cfg, true); } catch (e) {
    inv(false, '引擎和规则城主不抛异常', { seed: cfg.seed, seats: seats.join(','), players, years: endless ? 'endless' : years, victories: victories.join(','), personas: cfg.personas, err: String(e.stack).split('\n').slice(0, 3).join(' | ') });
    continue;
  }
  winTypes[a.state.winner?.type] = (winTypes[a.state.winner?.type] || 0) + 1;
  if (g % 5 === 0) {
    const b = play(cfg, false);
    inv(a.h === b.h, '同种子同指令，结果完全相同（确定性）', { seed: cfg.seed, seats: seats.join(',') });
  }
  if (fails.length && fails.length > 50) break;
}
const byName = {};
for (const f of fails) (byName[f.name] ||= []).push(f);
console.log(`${GAMES} 局，${checks} 次检查，用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒；胜利方式分布 ${JSON.stringify(winTypes)}`);
if (!fails.length) { console.log('全部不变式成立'); process.exit(0); }
for (const [n, list] of Object.entries(byName)) {
  console.log(`✗ ${n}（${list.length} 次）。第一个反例：`);
  console.log('   ', JSON.stringify(list[0]));
}
process.exit(1);
