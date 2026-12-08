// 对局状态与查询工具，以及"明年收支"的统一计算（报告预测和真正结算共用一套公式）。
import { generateMap } from './map.js';
import { generateEvents, extendEvents, hasGlobal } from './events.js';
import { FAITH, SEATS, START, TERRAIN, TAX, BUILDINGS, BUILD_ORDER, ARCANE, ECON, SCORE, MIL, VICTORY_ORDER, WIN, ALLY, RESOLVE, ERA_LAWS, stabilityMult } from './constants.js';

// endless：无尽模式（years 为 null，只能靠胜利结束）；victories：本局启用的胜利方式；law：纪元法则
export function createState({ seed, years, players, endless = false, victories = VICTORY_ORDER, law = 'none' }) {
  const n = players;
  const map = generateMap(seed, n);
  const cities = {};
  const ids = SEATS.slice(0, n).map((s) => s.id);
  for (const s of SEATS.slice(0, n)) {
    cities[s.id] = {
      id: s.id, name: s.name, color: s.color, crest: s.crest,
      alive: true, eliminatedYear: null, eliminatedBy: null,
      ...START,
      buildings: [], tax: 'normal', dragon: false,
      ascension: 0, seals: 0, renown: 0,
      memo: '', notes: [], scry: [], score: 0, finalScore: null,
    };
  }
  const regions = {};
  for (const r of map.regions) {
    const owner = r.home && (r.type === 'capital' || r.type === 'farm') ? r.home : null;
    regions[r.id] = { id: r.id, name: r.name, type: r.type, home: r.home, wedge: r.wedge, slot: r.slot, owner, acquired: owner ? 0 : null, explored: false, adj: r.adj };
  }
  const state = {
    seed: String(seed), years: endless ? null : years, year: 1, n, ids,
    endless: !!endless,
    law: ERA_LAWS[law] ? law : 'none',
    victories: VICTORY_ORDER.filter((v) => victories.includes(v)),
    regions, cities,
    treaties: [],
    events: endless ? extendEvents(String(seed), ids, null, 1) : generateEvents(String(seed), ids, years),
    ruins: ruinRewards(String(seed)),
    dragon: { alive: true, boundBy: null, slainBy: null },
    edicts: [], // 生效中的议案：{ type, target, from, until, id, year }
    motions: [], // 历年议案表决记录：{ year, id, by, type, target, yes: [], no: [], passed }
    council: [], // 历届会盟：{ year, votes: {投票城: 被投城}, lobby: {城: 票}, tally: {城: 票}, winner }
    winner: null, // { id, type, year }
    over: false,
  };
  for (const id of ids) cities[id].score = scoreOf(state, id).total;
  return { state, map };
}

// 深拷贝对局状态：状态全是普通对象和数组（存档就是它的 JSON），手写递归比 structuredClone 快好几倍。
// 遇到别的类型（Set、Map、Date……）整棵子树交回 structuredClone，行为不变。
export function cloneState(x) {
  if (x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) {
    const n = x.length, a = new Array(n);
    for (let i = 0; i < n; i++) a[i] = cloneState(x[i]);
    return a;
  }
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) return structuredClone(x);
  // 先用展开语法整份浅拷（沿用原对象的形状，属性多的对象也不会掉进慢速的字典模式），再把里面的对象逐个换成拷贝
  const o = { ...x };
  for (const k in o) { const v = o[k]; if (v !== null && typeof v === 'object') o[k] = cloneState(v); }
  return o;
}

// 专用快速深拷贝（用于 resolveYear / belief）：跳过只读字段（r.adj、events 元素、ruins、ids、victories），比通用递归快数倍且严格不改动 prev。
export function cloneGameState(prev) {
  const cities = {};
  for (const k in prev.cities) {
    const c = prev.cities[k];
    cities[k] = {
      ...c,
      buildings: c.buildings.slice(),
      notes: c.notes ? c.notes.slice() : [],
      scry: c.scry ? c.scry.slice() : [],
      ...(c.faith ? { faith: { ...c.faith } } : null),
    };
  }
  const regions = {};
  for (const k in prev.regions) regions[k] = { ...prev.regions[k] };
  const treaties = prev.treaties.map((t) => ({ ...t }));
  let events = prev.events;
  if (events && typeof events === 'object' && events.personal) {
    const personal = {};
    for (const k in events.personal) personal[k] = events.personal[k].slice();
    events = { ...events, personal, globals: events.globals ? events.globals.slice() : [] };
  }
  const o = {
    ...prev,
    cities,
    regions,
    treaties,
    dragon: prev.dragon ? { ...prev.dragon } : prev.dragon,
    edicts: prev.edicts ? prev.edicts.slice() : [],
    motions: prev.motions ? prev.motions.slice() : [],
    council: prev.council ? prev.council.slice() : [],
    events,
    ...(prev.champs ? { champs: { ...prev.champs } } : null),
    ...(prev.winner ? { winner: { ...prev.winner } } : null),
  };
  return o;
}

// —— 胜利相关的查询 ——
export const victoryOn = (state, v) => (state.victories || VICTORY_ORDER).includes(v);
// 会盟要至少 3 座城邦在场（只剩两座时，票只能投给唯一的对手，没有意义）
export const councilAlive = (state) => victoryOn(state, 'council') && alive(state).length >= WIN.councilMin;
export const isCouncilYear = (state, y = state.year) => councilAlive(state) && y % WIN.councilEvery === 0;
export function nextCouncil(state, from = state.year) {
  if (!councilAlive(state)) return null;
  const y = Math.ceil(from / WIN.councilEvery) * WIN.councilEvery;
  return state.years && y > state.years ? null : y;
}
export const lastYear = (state) => !state.endless && state.year === state.years;
// 研究点：建成星界之门后改记为飞升进度
export function gainResearch(city, n) {
  if (!n) return;
  if (city.buildings.includes('gate')) city.ascension += n;
  else city.research += n;
}
// 建筑的前置条件：不满足时返回原因（校验、报告、真人表单、老总管共用）
export function buildLock(state, id, b) {
  const d = BUILDINGS[b];
  const c = state.cities[id];
  if (d.needChamps && !state.champs) return '本局没有试炼场冠军（要开启决斗裁决或群雄纪元）';
  if (d.needChamps && state.champs[id] === 'opus') return '冠军已经是 Opus，工坊帮不上忙';
  if (d.needArcane && arcaneLevel(c) < d.needArcane) return `需要奥术 ${d.needArcane} 级`;
  if (d.needPrestige && c.prestige < d.needPrestige) return `需要声望 ${d.needPrestige}`;
  const missing = (d.needBuild || []).filter((x) => !c.buildings.includes(x));
  if (missing.length) return `需要先建成${missing.map((x) => BUILDINGS[x].name).join('、')}`;
  return null;
}
// 本局能建的建筑（工坊只在有冠军的对局里出现）
export const buildable = (state) => BUILD_ORDER.filter((b) => !BUILDINGS[b].needChamps || state.champs);
// —— 圣堂传教 ——
// c.faith = { 教义所属城邦: 点数 }，本城自己的信仰记在自己的 id 下
export function faithOf(state, id) {
  const c = state.cities[id];
  if (!c.faith) c.faith = { [id]: FAITH.start };
  return c.faith;
}
// 在 x 城占主导的外来教义（没有返回 null）
export function dominantCreed(state, x) {
  const f = state.cities[x].faith || {};
  const own = f[x] ?? FAITH.start;
  let best = null, bv = 0;
  for (const [k, v] of Object.entries(f)) if (k !== x && state.cities[k]?.alive && v > bv) { best = k; bv = v; }
  return best && bv >= FAITH.min && bv >= own ? best : null;
}
export function faithMet(state, id) {
  const c = state.cities[id];
  if (!c.alive || !c.buildings.includes('sanctum')) return false;
  const others = alive(state).filter((x) => x !== id);
  return others.length > 0 && others.every((x) => dominantCreed(state, x) === id);
}
// —— 商路垄断 ——
export function tradeMet(state, id) {
  const c = state.cities[id];
  if (!c.alive || !c.buildings.includes('emporium') || sanctioned(state, id) || c.gold < WIN.tradeGold) return false;
  const others = alive(state).filter((x) => x !== id);
  if (others.length < WIN.tradeMinPartners) return false;
  const partners = new Set(treatiesOf(state, id, 'pact').map((t) => partnerOf(t, id)));
  return others.filter((x) => partners.has(x)).length >= tradeNeed(others.length);
}
export const tradeNeed = (n) => (n >= 4 ? n - WIN.tradeSpare : n);
// 万邦来朝的条件（年底检查）：先得有朝觐大殿
export function renownMet(state, id) {
  const c = state.cities[id];
  if (!c.alive || !c.buildings.includes('hall') || c.prestige < WIN.renownMin) return false;
  const others = alive(state).filter((x) => x !== id).map((x) => state.cities[x].prestige);
  return others.every((p) => c.prestige >= p * WIN.renownRatio);
}
// 声望最高的对手（给报告和界面算"领先倍数"）
export function renownLead(state, id) {
  const c = state.cities[id];
  const others = alive(state).filter((x) => x !== id).map((x) => state.cities[x].prestige);
  const top = others.length ? Math.max(...others) : 0;
  return { top, ratio: top > 0 ? c.prestige / top : c.prestige > 0 ? Infinity : 0 };
}

// 古遗迹的一次性宝物：同一局里所有古遗迹给的东西一样（按扇区顺序轮转，保证每座城机会相同）
function ruinRewards(seed) {
  const all = [
    { research: 8, text: '地宫里找到一卷完好的星图' },
    { gold: 25, text: '挖出了一箱古王国的金币' },
    { prestige: 6, research: 3, text: '修复了先王的墓碑，学者们争相来访' },
    { mana: 10, text: '找到一块仍在发光的法力水晶' },
  ];
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return all[h % all.length];
}

// 只读状态查询缓存：resolveYear 开头会 cloneState 生成全新对象（不在 _RO 里），绝不会读到脏缓存。
const _RO = new WeakMap();
export function markReadOnly(state) {
  if (state && typeof state === 'object' && !_RO.has(state)) _RO.set(state, { alive: null, owned: null, cap: null, adj: null, econ: null, treaties: null });
  return state;
}
function ro(state) { return _RO.get(state); }

// —— 查询 ——
export function alive(state) {
  const c = ro(state);
  if (c) {
    if (!c.alive) c.alive = state.ids.filter((id) => state.cities[id].alive);
    return c.alive;
  }
  return state.ids.filter((id) => state.cities[id].alive);
}
export function owned(state, id) {
  const c = ro(state);
  if (c) {
    if (!c.owned) {
      const m = {};
      for (const x of state.ids) m[x] = [];
      for (const r of Object.values(state.regions)) if (r.owner && m[r.owner]) m[r.owner].push(r);
      c.owned = m;
    }
    return c.owned[id] || [];
  }
  const out = [];
  for (const r of Object.values(state.regions)) if (r.owner === id) out.push(r);
  return out;
}
export function capitalOf(state, id) {
  const c = ro(state);
  if (c) {
    if (!c.cap) {
      const m = {};
      for (const r of Object.values(state.regions)) if (r.type === 'capital' && r.home) m[r.home] = r;
      c.cap = m;
    }
    return c.cap[id];
  }
  for (const r of Object.values(state.regions)) if (r.type === 'capital' && r.home === id) return r;
  return undefined;
}
export const has = (city, b) => city.buildings.includes(b);

export function arcaneLevel(city) {
  let L = 0;
  for (let i = 1; i < ARCANE.length; i++) if (city.research >= ARCANE[i]) L = i;
  if (L > 1 && !has(city, 'tower')) L = 1;
  return L;
}

export function housing(state, id) {
  let s = state.cities[id].buildings.includes('garden') ? 3 : 0;
  for (const r of owned(state, id)) s += TERRAIN[r.type].housing || 0;
  return s;
}

export function adjacentTo(state, id) {
  const c = ro(state);
  if (c) {
    if (!c.adj) c.adj = {};
    if (c.adj[id]) return c.adj[id];
  }
  const regs = owned(state, id);
  const mine = new Set();
  for (const r of regs) mine.add(r.id);
  const out = new Set();
  for (const r of regs) for (const a of r.adj) if (!mine.has(a)) out.add(a);
  const res = [...out].sort();
  if (c) c.adj[id] = res;
  return res;
}

export function treatyBetween(state, type, a, b) {
  return state.treaties.find((t) => t.type === type && ((t.a === a && t.b === b) || (t.a === b && t.b === a)));
}
export function treatiesOf(state, id, type) {
  return state.treaties.filter((t) => (!type || t.type === type) && (t.a === id || t.b === id));
}
export const partnerOf = (t, id) => (t.a === id ? t.b : t.a);
// 盟友（每城最多一个）
export function allyOf(state, id) {
  const t = state.treaties.find((x) => x.type === 'alliance' && (x.a === id || x.b === id));
  return t ? partnerOf(t, id) : null;
}
export const allied = (state, a, b) => !!treatyBetween(state, 'alliance', a, b);
// 互不侵犯的约束（互不侵犯条约或同盟）：返回那份条约，没有返回 undefined
export const bound = (state, a, b) => treatyBetween(state, 'alliance', a, b) || treatyBetween(state, 'peace', a, b);
// 生效中的议案（第 y 年）
export const activeEdicts = (state, y = state.year) => (state.edicts || []).filter((e) => e.from <= y && y <= e.until);
export const sanctioned = (state, id, y = state.year) => activeEdicts(state, y).some((e) => e.type === 'sanction' && e.target === id);
export const truceOn = (state, y = state.year) => activeEdicts(state, y).find((e) => e.type === 'truce') || null;
// 议案只在场上至少 3 座城邦时才能提
// 停战令冷却：上一道停战令期满后要隔 RESOLVE.truceGap 年才能再提
export const truceCooling = (state) => (state.motions || []).some((m) => m.type === 'truce' && m.passed && state.year <= m.year + 2 + RESOLVE.truceGap);
export const motionsOpen = (state) => alive(state).length >= RESOLVE.minCities;

export function militia(state, region) {
  if (region.type === 'capital') {
    const c = state.cities[region.owner];
    return MIL.capitalMilitiaBase + MIL.capitalMilitiaPerPop * (c ? c.pop : 0);
  }
  return MIL.militia;
}

export function terrainMult(state, region) {
  if (region.type === 'capital') {
    const c = state.cities[region.owner];
    return c && has(c, 'walls') ? MIL.wallsMult : MIL.capitalMult;
  }
  return TERRAIN[region.type].defense || 1;
}

// —— 收支计算 ——
// mods: { tax, foodMod, troops, pop, stability }。不传就用城市当前值。
export function economy(state, id, mods) {
  const rc = !mods ? ro(state) : null;
  if (rc) {
    if (!rc.econ) rc.econ = {};
    if (rc.econ[id]) return rc.econ[id];
  }
  const m = mods || {};
  const c = state.cities[id];
  const year = m.year ?? state.year;
  const tax = m.tax || c.tax;
  const pop = m.pop ?? c.pop;
  const troops = m.troops ?? c.troops;
  const stab = m.stability ?? c.stability;
  const boom = hasGlobal(state, 'trade_boom', year);
  const tide = hasGlobal(state, 'mana_tide', year);
  const regs = owned(state, id);
  const sm = stabilityMult(stab);

  const foodParts = {};
  let foodBase = 0;
  for (const r of regs) {
    const f = TERRAIN[r.type].food || 0;
    if (f) { foodBase += f; foodParts[TERRAIN[r.type].name] = (foodParts[TERRAIN[r.type].name] || 0) + f; }
  }
  const law = state.law || 'none';
  const foodMult = sm * (has(c, 'granary') ? 1 + ECON.granaryPct : 1) * (m.foodMod ?? 1) * (law === 'iron_winter' ? 0.8 : 1);
  const foodProd = Math.round(foodBase * foodMult);
  const consPop = Math.ceil(pop);
  const consTroops = Math.ceil(troops / ECON.troopFoodPer);
  const foodNet = foodProd - consPop - consTroops;
  const storage = ECON.storage + (has(c, 'granary') ? ECON.granaryStorage : 0);

  let regionGold = 0;
  let hubs = 0;
  for (const r of regs) {
    const t = TERRAIN[r.type];
    if (t.hub) hubs++;
    regionGold += (t.gold || 0) * (t.hub && boom ? 2 : 1);
  }
  const taxGold = pop * TAX[tax].perPop;
  const goldMult = sm * (has(c, 'market') ? 1 + ECON.marketPct : 1);
  const gross = Math.round((taxGold + regionGold) * goldMult);
  // 受制裁的一方：它参与的通商条约不产金币、不加民心
  const pacts = sanctioned(state, id) ? 0 : treatiesOf(state, id, 'pact').filter((t) => !sanctioned(state, partnerOf(t, id))).length;
  const perPact = (ECON.pactGold + hubs * ECON.pactHubGold + (has(c, 'market') ? ECON.pactMarketGold : 0) + (has(c, 'emporium') ? 3 : 0)) * (boom ? 2 : 1);
  const seaMult = law === 'golden_sea' ? 1.5 : 1;
  const pactGold = Math.round(pacts * perPact * seaMult);
  // 海上商路：双方都有港口的通商条约
  const sea = sanctioned(state, id) || !has(c, 'harbor') ? 0 : treatiesOf(state, id, 'pact').filter((t) => { const p = partnerOf(t, id); return has(state.cities[p], 'harbor') && !sanctioned(state, p); }).length;
  const upkeep = Math.ceil(troops / ECON.upkeepPer);
  const seaGold = Math.round(sea * 3 * seaMult);
  const goldNet = gross + pactGold + seaGold + (has(c, 'colossus') ? 6 : 0) - upkeep;

  let mana = 0;
  for (const r of regs) mana += (TERRAIN[r.type].mana || 0) * (r.type === 'spring' && tide ? 2 : 1);
  if (has(c, 'tower')) mana += ECON.towerMana;
  let research = (has(c, 'tower') ? ECON.towerResearch : 0) + (has(c, 'library') ? ECON.libraryResearch : 0) + (has(c, 'gate') ? ECON.gateResearch : 0);
  if (law === 'arcane_surge') { mana = Math.round(mana * 1.3); research = Math.round(research * 1.3); }

  const pull = Math.round((ECON.stabTarget - stab) * ECON.stabPull);
  const stabParts = { tax: TAX[tax].stab, pull, cathedral: (has(c, 'cathedral') ? ECON.cathedralStab : 0) + (has(c, 'arena') ? ECON.arenaStab : 0) + (has(c, 'garden') ? 3 : 0), pacts: Math.min(ECON.pactStabMax, pacts), sanction: sanctioned(state, id) ? -RESOLVE.sanctionStab : 0 };

  let prestige = 0;
  if (has(c, 'cathedral')) prestige += ECON.cathedralPrestige;
  if (has(c, 'library')) prestige += ECON.libraryPrestige;
  if (has(c, 'arena')) prestige += ECON.arenaPrestige;
  if (has(c, 'hall')) prestige += ECON.hallPrestige;
  if (has(c, 'sanctum')) prestige += 1;
  if (has(c, 'colossus')) prestige += 1;
  for (const r of regs) prestige += TERRAIN[r.type].prestige || 0;
  if (stab >= ECON.prosperStab) prestige += 1;

  const house = housing(state, id);
  const res = {
    tax, sm,
    food: { base: foodBase, parts: foodParts, mult: foodMult, prod: foodProd, consPop, consTroops, net: foodNet, storage },
    gold: { tax: Math.round(taxGold * goldMult), regions: Math.round(regionGold * goldMult), gross, pacts, perPact, pactGold, wonder: has(c, 'colossus') ? 6 : 0, sea: seaGold, seaRoutes: sea, upkeep, net: goldNet },
    mana, research, prestige, stabParts,
    stabDelta: stabParts.tax + stabParts.pull + stabParts.cathedral + stabParts.pacts + stabParts.sanction,
    housing: house, hubs,
  };
  if (rc) rc.econ[id] = res;
  return res;
}

// 粮食结余 → 人口增长（不含移民）
export function growthFrom(pop, house, foodAfter, net) {
  if (pop > house) return -Math.min(pop - house, (pop - house) * 0.3 + 0.1);
  if (net < 0) return 0;
  return Math.max(0, Math.min(house - pop, ECON.growthBase + ECON.growthPerFood * net));
}

export function migrantShares(state, welcome = {}) {
  const ids = alive(state);
  const wave = Math.round(ECON.migrantPerCity * state.n * 10) / 10;
  const attract = {};
  let total = 0;
  for (const id of ids) {
    const c = state.cities[id];
    const free = housing(state, id) - c.pop;
    const hungry = c.food + economy(state, id).food.net < 0; // 流民不往闹饥荒的城跑
    const a = free > 0.05 && !hungry ? Math.max(0, c.stability - 30) + (welcome[id] || 0) * ECON.welcomePerGold : 0;
    attract[id] = a;
    total += a;
  }
  const share = {};
  for (const id of ids) {
    const free = Math.max(0, housing(state, id) - state.cities[id].pop);
    share[id] = total > 0 ? Math.min(free, Math.round((wave * attract[id] / total) * 10) / 10) : 0;
  }
  return { wave, attract, share };
}

export function scoreOf(state, id) {
  const c = state.cities[id];
  const regions = owned(state, id).length;
  const stock = Math.floor((c.gold + c.food / 2 + c.mana) / SCORE.stockDiv);
  const parts = {
    pop: Math.round(c.pop * SCORE.pop * 10) / 10,
    regions: regions * SCORE.region,
    prestige: c.prestige,
    arcane: arcaneLevel(c) * SCORE.arcane,
    stock,
    alive: c.alive ? SCORE.alive : 0,
  };
  const total = Math.round((parts.pop + parts.regions + parts.prestige + parts.arcane + parts.stock + parts.alive) * 10) / 10;
  return { total, parts, regions };
}

export const round1 = (v) => Math.round(v * 10) / 10;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
