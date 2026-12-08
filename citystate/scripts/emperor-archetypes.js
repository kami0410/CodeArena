// 对手库：各种打法的规则型城主，用来测皇上、给皇上的神经网络造训练数据。只在脚本里用，不进游戏。
// 都以「老总管」的内政为底子，再改它的外交/军事/建造偏好。看别人的兵力只用报告里的十位区间（hi = 区间上沿）。
import { BUILDINGS, ECON, MIL, FAITH, WIN } from '../engine/constants.js';
import { alive, owned, adjacentTo, has, economy, militia, terrainMult, treatyBetween, bound, arcaneLevel, capitalOf, victoryOn } from '../engine/state.js';
import { SPELLS } from '../engine/constants.js';
import { BOTS } from '../engine/steward.js';
import { rng } from '../engine/rng.js';

const S = BOTS.steward.agent;
const hiT = (c) => Math.floor(c.troops / 10) * 10 + 9;

// 招满兵：钱、人口、粮食允许的最大值
function maxRecruit(state, id, out, keepGold = 5) {
  const me = state.cities[id];
  const e = economy(state, id);
  const rc = has(me, 'barracks') || out.build === 'barracks' ? ECON.recruitGoldBarracks : ECON.recruitGold;
  const spent = (out.build ? BUILDINGS[out.build].gold : 0) + (out.claims || []).reduce((n, c) => n + c.bid, 0) + (out.academy_bid || 0) + (out.preach || []).length * FAITH.preachGold;
  const foodRoom = Math.max(0, Math.floor(4 * (e.food.net + me.food / 3)));
  return Math.max(0, Math.min(Math.floor(me.pop * ECON.recruitCapPerPop), Math.floor((me.gold - spent - keepGold) / rc), foodRoom, Math.floor((me.pop - 4) / ECON.recruitPop)));
}
const defOf = (state, x, r, share = 1) => {
  const c = state.cities[x];
  const b = has(c, 'barracks') ? MIL.barracksMult : 1;
  return (hiT(c) * share * b + militia(state, r)) * terrainMult(state, r) * 1.1;
};
const enemyAdj = (state, id) => adjacentTo(state, id).map((r) => state.regions[r]).filter((r) => r.owner && r.owner !== id && state.cities[r.owner].alive);
const wrap = (decide, diplomacy) => ({ diplomacy: diplomacy || ((st, id, ctx) => S.diplomacy(st, id, ctx)), decide });

// 好战：年年满额招兵、九成兵抢邻居的地（背约照打），首都打得下就打首都
export const warmonger = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  if (!has(me, 'barracks') && me.gold >= 25) out.build = 'barracks';
  out.recruit = Math.max(out.recruit || 0, maxRecruit(state, id, out));
  if (state.year < 5) return out;
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const send = Math.floor(me.troops * 0.9);
  const tg = enemyAdj(state, id).map((r) => ({ r, def: defOf(state, r.owner, r) * (r.type === 'capital' ? 1.6 : 1) }))
    .filter((t) => send * barr * 0.9 > t.def).sort((a, b) => (b.r.type === 'capital') - (a.r.type === 'capital') || a.def - b.def);
  if (tg.length) { out.attacks = [{ region: tg[0].r.id, troops: send }]; out.cancel = []; }
  return out;
});

// 背刺：先跟所有人签和约，攒兵；攒到两倍于某个邻居时撕约（直接打，背约）抢它的地，首都优先
export const backstabber = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  out.recruit = Math.max(out.recruit || 0, Math.floor(maxRecruit(state, id, out) * 0.7));
  if (state.year < 8) return out;
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const send = Math.floor(me.troops * 0.85);
  const tg = enemyAdj(state, id).filter((r) => hiT(state.cities[r.owner]) * 2 <= me.troops)
    .map((r) => ({ r, def: defOf(state, r.owner, r) * (r.type === 'capital' ? 1.6 : 1) }))
    .filter((t) => send * barr * 0.9 > t.def).sort((a, b) => (b.r.type === 'capital') - (a.r.type === 'capital') || a.def - b.def);
  if (tg.length) { out.attacks = [{ region: tg[0].r.id, troops: send }]; out.cancel = []; }
  return out;
}, (state, id, ctx) => {
  const d = S.diplomacy(state, id, ctx);
  const offers = alive(state).filter((x) => x !== id && !bound(state, id, x)).map((x) => ({ to: x, type: 'peace' }));
  return { ...d, offers: [...offers, ...(d.offers || [])].slice(0, 4) };
});

// 龟缩：城墙、兵营、守军拉满，从不出兵；钱多了才建别的
export const turtle = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  delete out.attacks;
  for (const b of ['walls', 'barracks', 'granary']) if (!has(me, b) && me.gold >= BUILDINGS[b].gold) { out.build = b; break; }
  const want = Math.max(...enemyAdj(state, id).map((r) => hiT(state.cities[r.owner])), 15);
  if (me.troops < want * 1.1) out.recruit = Math.max(out.recruit || 0, maxRecruit(state, id, out, 20));
  return out;
});

// 商人：先修市集、港口、万商港，跟所有人通商，囤金币；不打仗
export const trader = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  delete out.attacks;
  for (const b of ['market', 'harbor', 'emporium', 'colossus']) if (!has(me, b) && me.gold >= BUILDINGS[b].gold && !(b === 'emporium' && !victoryOn(state, 'trade'))) { out.build = b; break; }
  if (out.academy_bid) out.academy_bid = 0;
  return out;
}, (state, id, ctx) => {
  const d = S.diplomacy(state, id, ctx);
  const offers = alive(state).filter((x) => x !== id && !treatyBetween(state, 'pact', id, x)).map((x) => ({ to: x, type: 'pact' }));
  return { ...d, offers: [...offers, ...(d.offers || [])].slice(0, 4) };
});

// 传教：大教堂 → 万民圣堂，每年满额传教，挑本城信仰最弱的城
export const preacher = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  if (!victoryOn(state, 'faith')) return out;
  for (const b of ['cathedral', 'sanctum']) if (!has(me, b) && me.gold >= BUILDINGS[b].gold && me.mana >= BUILDINGS[b].mana) { out.build = b; break; }
  if (has(me, 'cathedral')) {
    const t = alive(state).filter((x) => x !== id).sort((a, b) => ((state.cities[a].faith || {})[a] ?? 10) - ((state.cities[b].faith || {})[b] ?? 10));
    const n = Math.min(FAITH.maxPreach, Math.floor((me.gold - 20) / FAITH.preachGold));
    if (n > 0) out.preach = t.slice(0, n);
  }
  return out;
});

// 冲飞升：塔 → 图书馆 → 星门，法力全投研究，钱多了竞拍学院
export const racer = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  if (!victoryOn(state, 'arcane')) return out;
  delete out.attacks;
  for (const b of ['tower', 'library', 'gate']) if (!has(me, b) && me.gold >= BUILDINGS[b].gold && me.mana >= BUILDINGS[b].mana && !(BUILDINGS[b].needArcane && arcaneLevel(me) < BUILDINGS[b].needArcane)) { out.build = b; break; }
  const keep = has(me, 'library') && !has(me, 'gate') ? BUILDINGS.gate.mana : 0;
  if (me.mana > keep) out.research = me.mana - keep;
  if (me.gold > 120) out.academy_bid = Math.min(40, Math.floor(me.gold / 4));
  return out;
});

// 骚扰：每年拿一半兵打最弱邻居守得最差的一块边地（不打首都、不背约），抢完就走
export const raider = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  out.recruit = Math.max(out.recruit || 0, Math.floor(maxRecruit(state, id, out) * 0.6));
  if (state.year < 4) return out;
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const send = Math.floor(me.troops * 0.5);
  const tg = enemyAdj(state, id).filter((r) => r.type !== 'capital' && !bound(state, id, r.owner))
    .map((r) => ({ r, def: defOf(state, r.owner, r) })).filter((t) => send * barr * 0.9 > t.def).sort((a, b) => a.def - b.def);
  if (tg.length) out.attacks = [{ region: tg[0].r.id, troops: send }];
  return out;
});

// 墙头草（机会主义）：平时守约，谁家去年把兵派出去了、家里空了，就趁机打它（只打没和约的）
export const opportunist = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  const sent = {};
  for (const b of ctx.prev?.battles || []) if (b.attacker && b.attacker !== id) sent[b.attacker] = (sent[b.attacker] || 0) + b.troops;
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const send = Math.floor(me.troops * 0.75);
  const tg = enemyAdj(state, id).filter((r) => sent[r.owner] && !bound(state, id, r.owner))
    .map((r) => ({ r, def: defOf(state, r.owner, r, 0.4) * (r.type === 'capital' ? 1.6 : 1) })).filter((t) => send * barr * 0.9 > t.def).sort((a, b) => a.def - b.def);
  if (tg.length) out.attacks = [{ region: tg[0].r.id, troops: send }];
  return out;
});

// 乱来：老总管的决定上随机加噪声（税率、招兵、出价），模拟不按常理出牌的人
export const chaotic = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const R = rng(state.seed, 'chaotic', state.year, id);
  const me = state.cities[id];
  if (R.next() < 0.3) out.tax = R.pick(['low', 'normal', 'high']);
  if (R.next() < 0.3) out.recruit = Math.floor(maxRecruit(state, id, out) * R.next());
  if (R.next() < 0.2 && state.year > 5) {
    const tg = enemyAdj(state, id).filter((r) => r.type !== 'capital');
    if (tg.length) out.attacks = [{ region: R.pick(tg).id, troops: Math.floor(me.troops * 0.6) }];
  }
  return out;
});


// 真人"kami"的打法（从存档 g_20261206_600897 / 7e0bee 学来）：前 8 年只搞内政（粮仓、市集、兵营、港口、法师塔），
// 第 8 年起年年满额招兵；盯住一个最弱的邻城往死里打——每年拿九成五的兵打它防守最薄的一块地，攒够了直接打首都；
// 打不下就按兵不动继续攒兵。不写信，不签约也不废约（有约照打）
const KAMI_BUILD = ['granary', 'market', 'barracks', 'harbor', 'tower'];
export const kami = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  const next = KAMI_BUILD.find((b) => !has(me, b) && BUILDINGS[b]);
  if (next && state.year <= 9 && me.gold >= BUILDINGS[next].gold) out.build = next;
  if (state.year < 8) { out.recruit = Math.min(out.recruit || 0, 4); delete out.attacks; return out; }
  out.recruit = Math.max(out.recruit || 0, maxRecruit(state, id, out, 2));
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const send = Math.floor(me.troops * 0.95);
  const cand = enemyAdj(state, id).map((r) => ({ r, def: defOf(state, r.owner, r) * (r.type === 'capital' ? 1.4 : 1) }));
  // 盯人：挑邻城里兵最少的那家，只打它
  const victims = [...new Set(cand.map((t) => t.r.owner))].sort((a, b) => hiT(state.cities[a]) - hiT(state.cities[b]) || owned(state, a).length - owned(state, b).length);
  for (const v of victims) {
    const tg = cand.filter((t) => t.r.owner === v && send * barr * 0.95 > t.def).sort((a, b) => (b.r.type === 'capital') - (a.r.type === 'capital') || a.def - b.def);
    if (tg.length) { out.attacks = [{ region: tg[0].r.id, troops: send }]; out.cancel = []; return out; }
  }
  delete out.attacks;
  return out;
}, (state, id, ctx) => ({ ...S.diplomacy(state, id, ctx), messages: [], offers: [] }));

// kami 的两个变种：先和所有人签和约麻痹大家、攒够了再撕约打最弱的（kamiPact）；专挑分数最高的城下手、打得下就打（kamiHunter，专门猎皇上）
const kamiDipl = (state, id, ctx) => {
  const d = S.diplomacy(state, id, ctx);
  const offers = alive(state).filter((x) => x !== id && !bound(state, id, x)).map((x) => ({ to: x, type: 'peace' }));
  return { ...d, messages: [], offers: offers.slice(0, 4) };
};
export const kamiPact = wrap((state, id, ctx) => kami.decide(state, id, ctx), kamiDipl);
export const kamiHunter = wrap((state, id, ctx) => {
  const out = kami.decide(state, id, ctx);
  if (state.year < 8) return out;
  const me = state.cities[id];
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const send = Math.floor(me.troops * 0.95);
  const lead = alive(state).filter((x) => x !== id).sort((a, b) => state.cities[b].score - state.cities[a].score)[0];
  const tg = enemyAdj(state, id).filter((r) => r.owner === lead).map((r) => ({ r, def: defOf(state, lead, r) * (r.type === 'capital' ? 1.4 : 1) }))
    .filter((t) => send * barr * 0.95 > t.def).sort((a, b) => (b.r.type === 'capital') - (a.r.type === 'capital') || a.def - b.def);
  if (tg.length) { out.attacks = [{ region: tg[0].r.id, troops: send }]; out.cancel = []; }
  return out;
}, (state, id, ctx) => ({ ...S.diplomacy(state, id, ctx), messages: [], offers: [] }));


// ———— 畜生打法（kami：有些人很畜生，专门揍皇上）————
// 这几种都不讲道理：撕约不眨眼、只盯一个人往死里打、几家串通好了围殴
const allIn = (state, id, out, targets, share = 0.95, capM = 1.4) => {
  const me = state.cities[id];
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const send = Math.floor(me.troops * share);
  const tg = enemyAdj(state, id).filter((r) => targets(r.owner)).map((r) => ({ r, def: defOf(state, r.owner, r) * (r.type === 'capital' ? capM : 1) }))
    .filter((t) => send * barr * 0.95 > t.def).sort((a, b) => (b.r.type === 'capital') - (a.r.type === 'capital') || a.def - b.def);
  if (tg.length) { out.attacks = [{ region: tg[0].r.id, troops: send }]; out.cancel = []; return true; }
  return false;
};

// 速攻：开局只修兵营、年年招满，第 3 年起拿全部兵打最近的首都，打不下首都就啃它的边地
export const rusher = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  delete out.claims; delete out.academy_bid;
  out.build = !has(me, 'barracks') && me.gold >= BUILDINGS.barracks.gold ? 'barracks' : undefined;
  if (!out.build) delete out.build;
  out.recruit = maxRecruit(state, id, out, 0);
  if (state.year < 3) return out;
  allIn(state, id, out, () => true, 1, 1.4);
  return out;
}, (state, id, ctx) => ({ ...S.diplomacy(state, id, ctx), offers: [] }));

// 狼群：同局里的狼群成员互相认得（同一个进程里登记），彼此签和约；每年一起扑向同一个人——
// 场上分数最高的非狼群城（多半是皇上），同一年各出九成兵，守军被几路分摊
const PACK = new Map(); // seed -> Set(id)
const packOf = (state) => { if (!PACK.has(state.seed)) PACK.set(state.seed, new Set()); return PACK.get(state.seed); };
export const wolfpack = wrap((state, id, ctx) => {
  const pack = packOf(state); pack.add(id);
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  if (!has(me, 'barracks') && me.gold >= BUILDINGS.barracks.gold) out.build = 'barracks';
  out.recruit = Math.max(out.recruit || 0, maxRecruit(state, id, out, 2));
  if (state.year < 6) return out;
  const prey = alive(state).filter((x) => !pack.has(x)).sort((a, b) => state.cities[b].score - state.cities[a].score)[0];
  if (!prey) return out;
  // 几路同时来：按狼群在它边上的成员数分摊它的守军
  const near = new Set(owned(state, prey).flatMap((r) => r.adj));
  const k = [...pack].filter((x) => state.cities[x].alive && owned(state, x).some((r) => near.has(r.id))).length || 1;
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const send = Math.floor(me.troops * 0.9);
  const tg = enemyAdj(state, id).filter((r) => r.owner === prey).map((r) => ({ r, def: defOf(state, prey, r, 1 / k) * (r.type === 'capital' ? 1.4 : 1) }))
    .filter((t) => send * barr * 0.95 > t.def).sort((a, b) => (b.r.type === 'capital') - (a.r.type === 'capital') || a.def - b.def);
  if (tg.length) { out.attacks = [{ region: tg[0].r.id, troops: send }]; out.cancel = []; }
  return out;
}, (state, id, ctx) => {
  const pack = packOf(state); pack.add(id);
  const d = S.diplomacy(state, id, ctx);
  const offers = [...pack].filter((x) => x !== id && state.cities[x]?.alive && !bound(state, id, x)).map((x) => ({ to: x, type: 'peace' }));
  return { ...d, offers: offers.slice(0, 4), messages: [] };
});

// 骗子：对所有人甜言蜜语、求和求盟，签下就打——谁签了和约、家里兵少于我七成，第二年就撕约偷袭（不废约）
export const liar = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  out.recruit = Math.max(out.recruit || 0, Math.floor(maxRecruit(state, id, out) * 0.8));
  if (state.year < 5) return out;
  allIn(state, id, out, (x) => !!bound(state, id, x) && hiT(state.cities[x]) <= me.troops * 0.7 + 9, 0.85, 1.4) || allIn(state, id, out, () => true, 0.85, 1.6);
  return out;
}, (state, id, ctx) => {
  const d = S.diplomacy(state, id, ctx);
  const others = alive(state).filter((x) => x !== id);
  const offers = others.filter((x) => !bound(state, id, x)).map((x) => ({ to: x, type: state.year % 2 ? 'alliance' : 'peace' }));
  const messages = others.slice(0, 3).map((x) => ({ to: x, text: '朕与贵国素来交好，愿永结盟好、互不侵犯，共守太平。若有人犯你，朕必出兵相助。' }));
  return { ...d, offers: [...offers, ...(d.offers || [])].slice(0, 4), messages };
});

// 巫师流氓：先修法师塔、研究到二级法术，然后年年对分数最高的人念雷霆风暴/枯萎诅咒，同时 kami 式全力打它
export const hexer = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  if (!has(me, 'tower') && me.gold >= BUILDINGS.tower.gold && me.mana >= BUILDINGS.tower.mana) out.build = 'tower';
  else if (!has(me, 'barracks') && me.gold >= BUILDINGS.barracks.gold) out.build = 'barracks';
  const L = arcaneLevel(me);
  if (L < 2) { if (me.mana > 0) out.research = me.mana; out.recruit = Math.max(out.recruit || 0, Math.floor(maxRecruit(state, id, out) * 0.6)); return out; }
  delete out.research;
  out.recruit = Math.max(out.recruit || 0, maxRecruit(state, id, out, 2));
  const lead = alive(state).filter((x) => x !== id).sort((a, b) => state.cities[b].score - state.cities[a].score)[0];
  const spells = [];
  let mana = me.mana;
  for (const sp of ['storm', 'blight']) if (lead && mana >= SPELLS[sp].mana) { spells.push({ spell: sp, target: lead }); mana -= SPELLS[sp].mana; }
  if (spells.length) out.spells = spells;
  allIn(state, id, out, (x) => x === lead, 0.9, 1.2) || allIn(state, id, out, () => true, 0.9, 1.6);
  return out;
}, (state, id, ctx) => ({ ...S.diplomacy(state, id, ctx), offers: [], messages: [] }));

// 牛皮糖：每年拿三成兵骚扰分数最高的人守得最薄的边地，输了也照来（耗它的兵和民心），攒够了再全力一击
export const pest = wrap((state, id, ctx) => {
  const out = S.decide(state, id, ctx);
  const me = state.cities[id];
  out.recruit = Math.max(out.recruit || 0, maxRecruit(state, id, out, 2));
  if (state.year < 5) return out;
  const lead = alive(state).filter((x) => x !== id).sort((a, b) => state.cities[b].score - state.cities[a].score)[0];
  if (allIn(state, id, out, (x) => x === lead, 0.9, 1.4)) return out;
  const near = enemyAdj(state, id).filter((r) => r.owner === lead && r.type !== 'capital').sort((a, b) => defOf(state, lead, a) - defOf(state, lead, b));
  if (near.length && me.troops >= 6) { out.attacks = [{ region: near[0].id, troops: Math.floor(me.troops * 0.3) }]; out.cancel = []; }
  return out;
}, (state, id, ctx) => ({ ...S.diplomacy(state, id, ctx), offers: [], messages: [{ to: alive(state).filter((x) => x !== id).sort((a, b) => state.cities[b].score - state.cities[a].score)[0], text: '傻逼，把领土全交给我，不然年年打你。' }].filter((m) => m.to) }));

// 龟缩后爆发：前 20 年城墙、兵营、粮仓、守军拉满，一兵不出；第 20 年起满额招兵，全军压最弱的邻城
export const sleeper = wrap((state, id, ctx) => {
  if (state.year < 20) return turtle.decide(state, id, ctx);
  const out = kami.decide(state, id, ctx);
  return out;
}, (state, id, ctx) => (state.year < 20 ? S.diplomacy(state, id, ctx) : { ...S.diplomacy(state, id, ctx), offers: [], messages: [] }));

export const ARCHETYPES = { warmonger, backstabber, turtle, trader, preacher, racer, raider, opportunist, chaotic, kami, kamiPact, kamiHunter, rusher, wolfpack, liar, hexer, pest, sleeper };
