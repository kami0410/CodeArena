// 规则型城主「皇上」：比老总管强得多的对手，给真人和模型当磨刀石。
//
// 公平：只用一位城主本来就看得到的东西——自己的精确数据和收支预测（economy()，报告里的数就是它算的）；
// 别家的公开数据（领地、人口、民心、声望、奥术等级、建筑、条约、盟主印、飞升进度）和报告口径的库存区间；
// 上一年的编年史（别人的密事和交易看不到）、上一届会盟的投票、自己的备忘录。
// 不读别家的备忘录、指令、未来事件、随机数流；灾异的轻重从报告里的那段描述反查出来。
// 确定性：随机只用 rng(seed, 'emperor', …)；同样的局面一定给出同样的指令。
//
// 打法（详见 DESIGN.md「基准线」）。所有门槛和价钱都从 constants.js 读，规则改了不用跟着改：
// - 先和所有人缔结通商与互不侵犯。帝王不受和约束缚：背约的代价（声望、民心、全岛记仇）和收益放一起算，值得才背。
// - 早期两块两块地殖民（边界的商路枢纽、法力泉先抢，出价压过对手；同价相持后随机加价），讨伐巢穴，高税压在民心 42 上下。
// - 星界飞升：逐年推演"法师塔 → 奥术 1 级 → 星辰图书馆 → 奥术 3 级 → 星界之门 → 进度满"要几年，来得及就走这条。
//   研究只攒到奥术 3 级，多的法力留给图书馆和星门；没抢到法力泉就拿金币买。星门一开，法力和学院名额都投进仪式，
//   但给明年留够一道守护结界的法力（有人会破法时）。
// - 没有飞升时：万邦来朝冲声望；会盟按规则算票（光靠拉票不算），拉票压线；限年模式最后几年把钱全换成分。
// - 盯着每个对手离哪种霸业最近：星门跑在我前面就先废约、再破法；绝不把最后一枚盟主印投给别人；
//   不把法力卖给走星界飞升的对手；弱邻够得着、打得下才打，不和守城的人搞军备竞赛。
// - 粮食：缺粮向几家分头买（钱多出高价），粮仓装不下就卖；招兵不超过粮食养得起的数。
// - 读信、回信（emperor-ears.js 拆意图，emperor-voice.js 写信）：信只能在外交阶段寄、决策阶段才读到，
//   所以读到信的当年用行动回应（威胁过我的当不守约的人防、号召大家对我破法的年份必上结界、说急需法力的不卖法力、
//   信里宣布要的地加价抢、说了不取的地不当对手、许诺投我的会盟时优先考虑），第二年再用文字回。
//   每城记一个信用分：说过的话（不取某地、投我一票、不动刀兵）和后来的事实对不上就扣分。
//   信里可以虚张声势、转移视线，但条约照守：要动手先正式废约。
import { TERRAIN, BUILDINGS, SPELLS, ECON, MIL, CLAIMABLE, WIN, TAX_ORDER, ARCANE, LIMITS, DRAGON_ATTACK_BONUS, DRAGON, EVENT_FX, FAITH, ALLY } from './constants.js';
import { alive, owned, adjacentTo, arcaneLevel, has, treatyBetween, treatiesOf, partnerOf, economy, militia, terrainMult, victoryOn, isCouncilYear, nextCouncil, buildLock, housing, capitalOf, bound, allyOf, sanctioned, motionsOpen, activeEdicts, truceOn, cloneGameState, markReadOnly } from './state.js';
import { eventsFor, hasGlobal, eventText, severityOfText } from './events.js';
import { spellCost, validateDecision } from './orders.js';
import { resolveYear } from './resolve.js';
import { playYear } from './turn.js';
import { value, hasNet } from './emperor-value.js';
import { rng } from './rng.js';
import { hearAll, packHeard, unpackHeard, packQuotes, unpackQuotes } from './emperor-ears.js';
import { compose } from './emperor-voice.js';
import { runaway, attackersOf, motionOk, canDeal, canAlly, guardVictories } from './politics.js';

// —— 报告口径的近似值：别家的库存只知道区间 ——
const band = (v, step) => {
  const lo = Math.floor(v / step) * step;
  return { lo, hi: lo + step - 1, mid: lo + (step - 1) / 2 };
};

// 别家城邦的公开情报（和报告【其他城邦】【霸业进度】一节一样多）
function publicOf(state, x) {
  const c = state.cities[x];
  return {
    id: x, pop: c.pop, stab: c.stability, prestige: c.prestige, arcane: arcaneLevel(c), buildings: c.buildings,
    dragon: c.dragon, score: c.score, seals: c.seals || 0, asc: c.ascension || 0, renown: c.renown || 0,
    regions: owned(state, x),
    gold: band(c.gold, 25), food: band(c.food, 20), mana: band(c.mana, 10), troops: band(c.troops + (c.dragonkin || 0) * (DRAGON.kinPower - 1), 10), // 龙裔战士顶两个兵：按战力折算
  };
}

// —— 备忘录：前面写给人看，"｜记｜"后面是给明年的自己记的账 ——
const TAG = '｜记｜';
// ib：去年来信的意图摘要（emperor-ears.js 的压缩格式）；tr：每城信用 0–6（3 是平常）；pv：许诺过会盟投我的城；cd：去年让给别人的地（城+地块号）
const hasGate = (state, c) => has(c, 'gate') && victoryOn(state, 'arcane');
const MEM_KEYS = { foe: '', bad: '', warders: '', ruin: '', bid: 0, aca: 0, pal: '', mb: '', nm: '', tr: '', pv: '', cd: '', rc: '', rj: '', ib: '', py: '', qt: '', ag: '', bt: '' };
const TRUST0 = 3;
// 调过的参数集中在这里（scripts/emperor-test.js 用 tune() 试别的值，对局里不会改）
// 下面这组参数由 scripts/emperor-train.js 自动训练得出（第 1 轮：40 代、约 4 万局，一对三 emperor4 验证 25%→49%）
const TUNE = { taxFloor: 42, claimBase: 14, troopBase: 6, troopCap: 21, troopPerPop: 0.91, borderShare: 0.71, wardAt: 60, festArcane: 40, festScore: 10, acaGate: 30, acaMax: 78, warChest: 403, sealBase: 49, cancelEta: 1, claimMul: 1.35, bindEta: 3, preyRatio: 0.4 };
export function tune(o) { Object.assign(TUNE, o); return TUNE; }
function trustOf(mem, x) {
  const m = mem.tr.match(new RegExp(`${x}(\\d)`));
  return m ? Number(m[1]) : TRUST0;
}
function setTrust(mem, x, d) {
  const v = Math.max(0, Math.min(6, trustOf(mem, x) + d));
  const rest = mem.tr.replace(new RegExp(`${x}\\d`), '');
  mem.tr = (rest + (v !== TRUST0 ? `${x}${v}` : '')).split(/(?=[A-F])/).sort().join('');
}
function readMemo(text) {
  const out = { ...MEM_KEYS };
  const m = String(text || '').split(TAG)[1];
  if (!m) return out;
  for (const kv of m.split(';')) {
    const [k, v] = kv.split('=');
    if (!(k in out)) continue;
    out[k] = typeof MEM_KEYS[k] === 'number' ? Number(v) || 0 : String(v || '');
  }
  return out;
}
function writeMemo(head, mem) {
  const tag = TAG + Object.entries(mem).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(';');
  return head.slice(0, LIMITS.memo - tag.length) + tag;
}

// 上一年的编年史里我看得到的部分（别人的密事和交易看不到）
function visibleChronicle(prev, id) {
  if (!prev) return [];
  return prev.chronicle.filter((x) => (x.secret || x.kind === 'trade' ? x.cities.includes(id) : true));
}

// 从上一年发生的事里记账：谁打过我、谁背过约、谁会挡破法、遗迹里有什么、殖民和学院输给了多少钱
function learn(state, id, prev, mem) {
  const news = [];
  if (!prev) return news;
  const heard = unpackHeard(mem.ib);
  const nm = (x) => state.cities[x]?.name;
  const add = (key, x) => { if (x && x !== id && !mem[key].includes(x)) mem[key] = [...mem[key], x].sort().join(''); };
  // 侵略者账本 ag："F26-8-3|…" = 城、最近一次出兵的年份（两位）、出兵占总兵力几成、近年夺地次数
  {
    const led = readAggr(mem.ag);
    const sent = {}, lost = {}, caps = {};
    for (const b of prev.battles || []) {
      if (!b.attacker || b.attacker === id) continue;
      sent[b.attacker] = (sent[b.attacker] || 0) + b.troops;
      lost[b.attacker] = (lost[b.attacker] || 0) + (b.loss || 0);
      if (b.captured) caps[b.attacker] = (caps[b.attacker] || 0) + 1;
    }
    for (const [x, v] of Object.entries(led)) if (prev.year - v.last > 8) delete led[x];
    for (const x of Object.keys(sent)) {
      const c = state.cities[x];
      if (!c?.alive) continue;
      const mid = Math.floor(c.troops / 10) * 10 + 5; // 只看得到十位区间
      const ratio = Math.min(9, Math.round((10 * sent[x]) / Math.max(1, mid + lost[x])));
      const o = led[x];
      led[x] = { last: prev.year, ratio: o && prev.year - o.last <= 2 ? Math.round((ratio + o.ratio) / 2) : ratio, caps: Math.min(9, (o && prev.year - o.last <= 4 ? o.caps : 0) + (caps[x] || 0)) };
    }
    mem.ag = writeAggr(led);
  }
  const hit = new Set();
  for (const b of prev.battles || []) {
    if (b.defender !== id || b.attacker === id || !b.attacker) continue;
    add('foe', b.attacker);
    if (hit.has(b.attacker)) continue;
    hit.add(b.attacker);
    const h = heard[b.attacker];
    if (h && (h.tags.includes('l') || h.tags.includes('p'))) { news.push({ k: 'brokePeace', x: b.attacker, r: b.to }); setTrust(mem, b.attacker, -3); }
    else { news.push({ k: 'attacked', x: b.attacker, r: b.to, won: b.captured }); setTrust(mem, b.attacker, -1); }
  }
  const myName = state.cities[id].name;
  for (const x of visibleChronicle(prev, id)) {
    if (x.kind === 'spell' && x.caster && x.target === id && SPELLS[x.spell]?.hostile && x.caster !== id) {
      add('foe', x.caster);
      news.push({ k: x.spell === 'dispel' ? 'dispelled' : 'hostileSpell', x: x.caster });
    }
    if (x.kind === 'betray') { news.push({ k: 'betray', x: x.cities[0] }); if (x.cities[0] !== id) setTrust(mem, x.cities[0], x.cities[1] === id ? -3 : -1); if (x.cities[1] === id) add('foe', x.cities[0]); if (x.cities[0] === id) { news.push({ k: 'iBetrayed', x: x.cities[1] }); add('bt', x.cities[1]); } else if (x.cities[1] === id) news.push({ k: 'betrayedMe', x: x.cities[0] }); }
    if (x.kind === 'dragon' && /驭龙！/.test(x.text)) news.push({ k: 'dragon', x: x.cities[0] });
    if (x.kind === 'treaty' && x.cities[1] === id && x.cities[0] !== id && /宣布废除/.test(x.text)) news.push({ k: 'cancelled', x: x.cities[0] });
    if (x.kind === 'trade' && !x.failed && x.cities.includes(id)) { const o = x.cities.find((c) => c !== id); if (o && !news.some((e) => e.k === 'traded' && e.x === o)) news.push({ k: 'traded', x: o }); }
    if (x.kind === 'claim' && x.region) {
      const winner = /拿下了|派出移民/.test(x.text) ? x.cities[0] : null;
      for (const [s, h] of Object.entries(heard)) {
        if (s === id || !(h.yieldR || []).includes(x.region)) continue;
        if (x.cities.includes(s)) { news.push({ k: 'brokeYield', x: s, r: x.region }); setTrust(mem, s, -2); }
      }
      if (x.cities.includes(id) && winner && winner !== id) {
        const m = x.text.match(/以 (\d+) 金压过/);
        news.push({ k: 'lostClaim', x: winner, r: x.region, n: m ? Number(m[1]) : '' });
      }
      if (x.cities.includes(id) && !winner) for (const o of x.cities) if (o !== id) news.push({ k: 'tieClaim', x: o, r: x.region });
    }
    if (x.kind === 'spell' && x.caster === id && x.blocked) add('warders', x.target);
    if (x.kind === 'betray') add('bad', x.cities[0]);
    if (x.kind === 'ruins') mem.ruin = /金币/.test(x.text) ? 'g' : /法力/.test(x.text) ? 'm' : /声望/.test(x.text) ? 'p' : 'r';
    if (x.kind === 'claim' && x.cities.includes(id)) {
      const tie = x.text.match(/都出价 (\d+) 金/);
      const beat = x.text.match(/以 (\d+) 金压过/);
      if (tie) mem.bid = Math.max(mem.bid, Number(tie[1]) + 2);
      else if (beat && x.cities[0] !== id) mem.bid = Math.max(mem.bid, Number(beat[1]) + 1);
    }
    if (x.kind === 'academy' && x.cities.includes(id)) {
      const wins = [...x.text.matchAll(/（(\d+) 金）/g)].map((m) => Number(m[1]));
      const won = new RegExp(`${myName}（\\d+ 金）`).test(x.text);
      if (!won) mem.aca = Math.min(TUNE.acaMax, Math.max(mem.aca, wins.length ? Math.min(...wins) + 1 : (mem.aca || 6) + 2));
    }
  }
  for (const [s, h] of Object.entries(heard)) {
    if (s === id || !state.cities[s]?.alive) continue;
    for (const r of h.yieldR || []) if (!news.some((e) => e.k === 'brokeYield' && e.x === s) && state.regions[r]?.owner !== s) { news.push({ k: 'keptYield', x: s, r }); setTrust(mem, s, 1); break; }
    if (h.tags.includes('h') && !hit.has(s)) news.push({ k: 'bluff', x: s });
    if (h.tags.includes('m') || (h.tags.includes('x') && h.tags.includes('t')) || (h.tags.includes('r') && h.tags.includes('t'))) { if (!mem.rc.includes(s)) mem.rc = [...mem.rc, s].sort().join(''); }
  }
  // 会盟：谁投了我、许诺过的人兑现没有（以前许诺"下届投我"的，和去年信里说"今年就投我"的）
  for (const [s, h] of Object.entries(heard)) if (h.tags.includes('W') && !mem.pv.includes(s)) mem.pv += s;
  const last = state.council[state.council.length - 1];
  if (last && last.year === prev.year) {
    for (const [s, v] of Object.entries(last.votes || {})) {
      if (s === id || !state.cities[s]) continue;
      if (mem.pv.includes(s)) {
        if (v === id) { news.push({ k: 'keptVote', x: s }); setTrust(mem, s, 2); }
        else { news.push({ k: 'brokeVote', x: s, v }); setTrust(mem, s, -2); }
      } else if (v === id) { news.push({ k: 'votedMe', x: s }); setTrust(mem, s, 1); }
    }
    mem.pv = '';
  }
  for (const [s, h] of Object.entries(heard)) if (s !== id && h.tags.includes('w') && !mem.pv.includes(s)) mem.pv += s;
  if (state.year % 10 === 0) mem.rc = '';
  mem.bid = Math.min(40, mem.bid);
  // 去年向谁提出买法力：没成交（对方没接受）就记成"不卖法力"，每 8 年重新问一次
  if (state.year % 8 === 0) mem.nm = '';
  const traded = new Set(visibleChronicle(prev, id).filter((x) => x.kind === 'trade').flatMap((x) => x.cities));
  for (const x of mem.mb) if (!traded.has(x)) add('nm', x);
  mem.mb = '';
  return news;
}

// 本城今年的灾异：只拿到报告里的文字，轻重从文字反查
function myEvents(state, id) {
  const out = {};
  for (const ev of eventsFor(state, id)) {
    const text = eventText(state.seed, ev, state.dragon.alive);
    out[ev.type] = severityOfText(ev.type, text, state.dragon.alive) || 2;
  }
  return out;
}

// 奥术等级（和 state.arcaneLevel 同一套门槛：没有法师塔最高 1 级）
const levelOf = (research, tower) => (research >= ARCANE[3] && tower ? 3 : research >= ARCANE[2] && tower ? 2 : research >= ARCANE[1] ? 1 : 0);

// 星门之前要留着不拿去研究的法力：法师塔的；图书馆的钱快凑够时，图书馆的；星门的钱快凑够时，星门的
function manaKeep({ gold, inc, tower, library, gate, lv }) {
  let keep = 0;
  if (!tower) keep += BUILDINGS.tower.mana;
  if (!library && lv >= BUILDINGS.library.needArcane && gold + 2 * inc >= BUILDINGS.library.gold) keep += BUILDINGS.library.mana;
  if (library && !gate && gold + 2 * inc >= BUILDINGS.gate.gold) keep += BUILDINGS.gate.mana;
  return keep;
}

// 星界飞升逐年推演：法师塔 → 奥术 1 级 → 星辰图书馆 → 奥术 3 级 → 星界之门 → 飞升进度满。
// 返回还要几年（今年年底达成记 0）。自己用精确数据，对手用报告口径的估计。
function projectArcane(s) {
  let { gold, mana, research, asc, tower, library, gate } = s;
  const { goldInc, manaInc, academy, bought = 0 } = s;
  const T = BUILDINGS.tower, Lb = BUILDINGS.library, G = BUILDINGS.gate;
  for (let y = 0; y <= 80; y++) {
    const lv = levelOf(research, tower);
    if (!tower && gold >= T.gold && mana >= T.mana) { tower = true; gold -= T.gold; mana -= T.mana; }
    else if (tower && !library && lv >= Lb.needArcane && gold >= Lb.gold && mana >= Lb.mana) { library = true; gold -= Lb.gold; mana -= Lb.mana; }
    else if (library && !gate && lv >= G.needArcane && gold >= G.gold && mana >= G.mana) { gate = true; gold -= G.gold; mana -= G.mana; }
    let put = 0;
    if (gate) put = mana;
    else if (research < ARCANE[3]) put = Math.min(ARCANE[3] - research, Math.max(0, mana - manaKeep({ gold, inc: goldInc, tower, library, gate, lv })));
    mana -= put;
    const passive = (tower ? ECON.towerResearch : 0) + (library ? ECON.libraryResearch : 0) + (gate ? ECON.gateResearch + bought : 0) + academy;
    if (gate) asc += put + passive;
    else research += put + passive;
    if (asc >= WIN.ascension) return y;
    gold += goldInc;
    mana += manaInc + (tower ? ECON.towerMana : 0);
  }
  return Infinity;
}

// 两城之间的条约数（会盟时谨慎的投票人更愿意投给条约多的城）
const tiesOf = (state, a, b) => treatiesOf(state, a).filter((t) => partnerOf(t, a) === b).length;

function readAggr(s) {
  const out = {};
  for (const m of String(s || '').matchAll(/([A-F])(\d+)-(\d)-(\d)/g)) out[m[1]] = { last: Number(m[2]), ratio: Number(m[3]), caps: Number(m[4]) };
  return out;
}
function writeAggr(led) { return Object.entries(led).sort().map(([x, v]) => `${x}${v.last}-${v.ratio}-${v.caps}`).join('|'); }

// —— 局势分析：两个阶段共用 ——
function court(state, id, ctx = {}) {
  markReadOnly(state);
  const me = state.cities[id];
  const mem = readMemo(me.memo);
  const heard = unpackHeard(mem.ib); // 去年来信（learn 会用到；决策阶段会被今年的来信覆盖）
  const conceded = mem.cd;
  const rejectedLast = mem.rj; // 去年我没接的交易是谁提的
  const news = learn(state, id, ctx.prev, mem);
  const live = alive(state);
  const others = live.filter((x) => x !== id);
  const P = Object.fromEntries(others.map((x) => [x, publicOf(state, x)]));
  const e = economy(state, id);
  const L = arcaneLevel(me);
  const left = state.endless ? 99 : state.years - state.year; // 今年之后还剩几年
  const ev = myEvents(state, id);
  const seat = state.ids.indexOf(id);
  const rel = (x) => (state.ids.indexOf(x) - seat + state.n) % state.n; // 与座位无关的固定次序
  const regRel = (r) => (r.wedge < 0 ? 99 : ((r.wedge - seat + state.n) % state.n) * 10 + r.slot);
  const peace = (x) => !!bound(state, id, x); // 互不侵犯条约或同盟
  const pact = (x) => !!treatyBetween(state, 'pact', id, x);
  const wary = new Set(); // 今年来信威胁过我的：当作不守约的人防
  // 侵略者：近 4 年对谁动过兵；ratio 是出兵占总兵力的几成（穷兵黩武的人每年都把主力派出去，家里是空的）
  const aggrLed = readAggr(mem.ag);
  const aggr = (x) => { const v = aggrLed[x]; return v && state.year - v.last <= 4 ? v : null; };
  // 越打越大的征服者：近年夺地 ≥3 块，或地盘是在场平均的 1.6 倍以上
  const avgLand = live.reduce((n, x) => n + owned(state, x).length, 0) / Math.max(1, live.length);
  const conqueror = (x) => x !== id && !!aggr(x) && (aggr(x).caps >= 3 || owned(state, x).length >= avgLand * 1.6);
  // 滚雪球的人：近几年连下两块以上的地，而且它的地离朕的地不超过两步——迟早打到朕头上（真人最爱这么打）
  const myNear = new Set(owned(state, id).flatMap((r) => [r.id, ...r.adj]));
  const reach = (x) => owned(state, x).some((r) => myNear.has(r.id) || r.adj.some((a) => myNear.has(a)));
  // 还有闷声扩军的：兵力远超大家（两倍于中位数），还挨得着朕
  const mids = live.map((x) => (x === id ? state.cities[id].troops : P[x].troops.mid)).sort((a, b) => a - b);
  const midT = mids[Math.floor(mids.length / 2)] || 10;
  const armsRace = (x) => P[x].troops.lo >= Math.max(25, midT * 2);
  const menace = others.filter((x) => ((aggr(x) && state.year - aggr(x).last <= 3 && (aggr(x).caps >= 2 || owned(state, x).length >= avgLand * 1.4)) || armsRace(x)) && reach(x))
    .sort((a, b) => (P[b].troops.hi || 0) - (P[a].troops.hi || 0));
  // 野心（开着武功一统时）：八年没对任何人动过兵的城，不按"随时倾巢来攻"去防；天下太平太久（4 年没有地易主）或过了 25 年，就该主动开战、以战养战
  const passive = (x) => !aggrLed[x];
  // 众矢之的：兵最少的城（公开情报，人人算出来都一样）——有野心的邻居心照不宣，同一年一起打它，它的守军就被几路分摊
  const focal = live.filter((x) => owned(state, x).length).map((x) => ({ x, t: x === id ? band(me.troops, 10).mid : P[x].troops.mid, n: owned(state, x).length }))
    .sort((a, b) => a.t - b.t || a.n - b.n || (a.x < b.x ? -1 : 1))[0]?.x || '';
  const onlyConquest = victoryOn(state, 'conquest') && !victoryOn(state, 'arcane') && !victoryOn(state, 'renown') && !victoryOn(state, 'council') && !victoryOn(state, 'faith') && !victoryOn(state, 'trade');
  const ambition = victoryOn(state, 'conquest') && (state.year >= (onlyConquest ? 8 : 25) || (state.year >= 15 && (state.quiet || 0) >= 5)) ? 1 : 0;
  // 树大招风：朕分数领先、或地盘是平均的 1.4 倍，就会有人专门来打朕（真人最爱打领头的），几家还可能同年一起来
  const envied = victoryOn(state, 'conquest') && state.year >= 6 && others.length >= 2 && (me.score >= Math.max(...others.map((x) => P[x].score)) || owned(state, id).length >= avgLand * 1.4);
  const trusted = (x) => peace(x) && !mem.foe.includes(x) && !mem.bad.includes(x) && !wary.has(x) && trustOf(mem, x) >= 1 && !conqueror(x);
  const racers = new Set(mem.rc.split('').filter((x) => x !== id)); // 信里说急需法力、冲飞升的
  const promisers = new Set(mem.pv.split('').filter((x) => x !== id)); // 许诺过会盟投我的
  const side = new Set([state.ids[(seat + 1) % state.n], state.ids[(seat - 1 + state.n) % state.n]].filter((x) => x !== id && state.cities[x].alive));
  const R = rng(state.seed, 'emperor', state.year, id);
  const on = { conquest: victoryOn(state, 'conquest'), arcane: victoryOn(state, 'arcane'), renown: victoryOn(state, 'renown'), council: victoryOn(state, 'council'), faith: victoryOn(state, 'faith'), trade: victoryOn(state, 'trade') };

  // 星界飞升：我这条路要多少年（今年年底达成记 0）
  const gate = hasGate(state, me);
  const academy = others.length ? 3 : 0; // 学院名额大约一半年份拿得到
  const myAscRate = e.research + e.mana + academy + (gate ? 6 : 0); // 最后一项：买来的法力
  const income = Math.max(8, e.gold.net + 6);
  const ownManaInc = e.mana - (has(me, 'tower') ? ECON.towerMana : 0);
  const arcaneEta = on.arcane ? projectArcane({
    gold: me.gold, mana: me.mana, research: me.research, asc: me.ascension || 0, tower: has(me, 'tower'), library: has(me, 'library'), gate,
    goldInc: income, manaInc: ownManaInc, academy, bought: others.length ? 6 : 0,
  }) : Infinity;
  // 对手的星界飞升：只用公开数据（建筑、奥术等级、领地、飞升进度、库存区间）推演
  const rivalArcane = {};
  for (const x of others) {
    const p = P[x];
    const c = state.cities[x];
    if (!on.arcane || (p.arcane < 1 && !has(c, 'tower'))) { rivalArcane[x] = on.arcane ? 40 : Infinity; continue; }
    let manaInc = 0;
    for (const reg of p.regions) manaInc += TERRAIN[reg.type].mana || 0;
    rivalArcane[x] = projectArcane({
      gold: p.gold.mid, mana: p.mana.mid, research: ARCANE[p.arcane] || 0, asc: p.asc, tower: has(c, 'tower'), library: has(c, 'library'), gate: has(c, 'gate'),
      goldInc: Math.max(8, p.pop * 1.1 + p.regions.length * 1.2), manaInc, academy: 2, bought: 2,
    });
  }
  // 路线：限年模式下飞升来不及就专心拿分；没有飞升就冲声望
  let route = 'score';
  if (on.arcane && arcaneEta <= left) route = 'arcane';
  else if (on.renown && left >= 8) route = 'renown';
  const phase = gate ? 'ascend' : L >= 3 ? 'save' : 'pre';

  return { state, id, me, mem, live, others, P, e, L, left, ev, rel, regRel, peace, pact, trusted, side, R, on, route, phase, arcaneEta, rivalArcane, myAscRate, income, news, heard, conceded, rejectedLast, wary, racers, promisers, aggr, conqueror, menace, passive, ambition, envied, focal, aggrLed, bled: new Set((ctx.prev?.battles || []).filter((b) => b.attacker && b.defender && b.attacker !== id).map((b) => b.defender)), persona: ctx.persona?.p || '', trust: (x) => trustOf(mem, x) };
}

// 建了万商港、钱也快攒够的城：不跟它签通商（签了还得再废，白白让它多走一年）
function tradeRunner(state, x) {
  if (!victoryOn(state, 'trade')) return false;
  const c = state.cities[x];
  return has(c, 'emporium') && c.gold >= WIN.tradeGold - 80;
}

// —— 飞升的威胁：谁的星门会跑在我前面 ——
function arcaneThreats(K) {
  const mine = K.route === 'arcane' ? K.arcaneEta : Infinity;
  return K.others.filter((x) => K.rivalArcane[x] <= Math.min(mine, K.left) && (hasGate(K.state, K.state.cities[x]) || K.rivalArcane[x] <= 2))
    .sort((a, b) => K.rivalArcane[a] - K.rivalArcane[b] || K.P[b].asc - K.P[a].asc || K.rel(a) - K.rel(b));
}

// 有谁能对我念破法咒，而且不一定守约
function dispelThreat(K) {
  const cost = spellCost(K.state, 'dispel');
  return K.others.filter((x) => K.P[x].arcane >= SPELLS.dispel.level && K.P[x].mana.hi >= cost);
}

// 中立地值多少（每年的产出折成金币，再加上计分和战略位置）
function regionWorth(K, r) {
  const { state, me } = K;
  const t = TERRAIN[r.type];
  const manaW = K.route === 'arcane' ? 1.8 : 1.2;
  const roomy = housing(state, K.id) - me.pop < 3;
  let v = 3 + (t.food || 0) * 0.9 + (t.gold || 0) * 1.2 + (t.mana || 0) * manaW + (t.prestige || 0) * 3 + (t.housing || 0) * (roomy ? 0.6 : 0.25);
  if (t.hub) v += treatiesOf(state, K.id, 'pact').length * 1.2 + 1;
  if (r.type === 'ruins' && !r.explored) v += { g: 12, m: 9, p: 8, r: K.L < 3 ? 7 : 3 }[K.mem.ruin] ?? 8;
  const mine = new Set(owned(state, K.id).map((x) => x.id));
  const near = new Set(adjacentTo(state, K.id));
  for (const n of r.adj) {
    const nr = state.regions[n];
    if (mine.has(n) || near.has(n) || nr.owner) continue;
    if (nr.type === 'spring') v += manaW;
    else if (nr.type === 'hub') v += 1;
    else if (nr.type === 'lair') v += 2;
    else if (nr.type === 'dragon' && state.dragon.alive) v += K.on.arcane ? 5 : 2;
    else if (CLAIMABLE.has(nr.type)) v += 0.4;
  }
  return v;
}

// —— 会盟：用公开信息推测每座城投给谁 ——
function predictVote(K, x) {
  const { state } = K;
  const cands = K.live.filter((y) => y !== x);
  const seals = (y) => state.cities[y].seals || 0;
  const danger = (y) => (seals(y) >= WIN.seals - 1 ? 1 : 0);
  const xr = (y) => (state.ids.indexOf(y) - state.ids.indexOf(x) + state.n) % state.n;
  const pick = cands.slice().sort((a, b) => danger(a) - danger(b) || seals(a) - seals(b) || tiesOf(state, x, b) - tiesOf(state, x, a) || state.cities[a].score - state.cities[b].score || xr(a) - xr(b))[0];
  return pick && !danger(pick) && cands.length > 1 ? pick : null;
}
// 拉票：钱多的城很可能拉满，钱少的不会拉；中间的说不准（报告里只有金币区间）
function lobbyOdds(K, x) {
  const g = K.P[x].gold;
  if (g.hi < WIN.lobbyGold) return 0;
  if (g.lo >= WIN.lobbyGold * 2) return 0.9;
  if (g.lo >= WIN.lobbyGold) return 0.75;
  if (g.mid >= WIN.lobbyGold) return 0.55;
  return 0.25;
}

function councilChoice(K, budget) {
  const { state, id } = K;
  const seals = (y) => state.cities[y].seals || 0;
  const near = (y) => seals(y) + 1 >= WIN.seals; // 再拿一枚就成了列国盟主
  const votes = Object.fromEntries(K.others.map((x) => [x, predictVote(K, x)]));
  // 别家拉不拉票的各种可能（每家 0 或拉满），带权重
  const scen = [{ lob: {}, p: 1 }];
  for (const x of K.others) {
    const q = lobbyOdds(K, x);
    const next = [];
    for (const s0 of scen) {
      if (q < 1) next.push({ lob: { ...s0.lob, [x]: 0 }, p: s0.p * (1 - q) });
      if (q > 0) next.push({ lob: { ...s0.lob, [x]: WIN.lobbyMax }, p: s0.p * q });
    }
    scen.splice(0, scen.length, ...next);
  }
  const mySeals = seals(id);
  const sealVal = mySeals + 1 >= WIN.seals ? 3000 : TUNE.sealBase + 15 * mySeals + (K.route === 'arcane' && K.arcaneEta <= 4 ? 0 : 15);
  const last = state.council[state.council.length - 1];
  const friend = (y) => (last?.votes?.[y] === id ? 1 : 0);
  // 按会盟规则计票：票数最多且唯一、还得有别国真心投的票才当选。
  // 每种情形下别家的票和拉票先摊成数组再数（这里曾是皇上推演里最热的循环）
  const live = K.live, nL = live.length, myI = live.indexOf(id);
  const baseVotes = new Array(nL).fill(0);
  for (const x of K.others) if (votes[x]) baseVotes[live.indexOf(votes[x])] += 1;
  const scenLob = scen.map((sc) => live.map((y) => (y === id ? 0 : sc.lob[y] || 0)));
  const t = new Array(nL);
  const winnerOf = (vI, l, lob) => {
    let max = 0;
    for (let i = 0; i < nL; i++) { t[i] = baseVotes[i] + (i === vI ? 1 : 0) + lob[i] + (i === myI ? l : 0); if (t[i] > max) max = t[i]; }
    if (max <= 0) return null;
    let top = -1;
    for (let i = 0; i < nL; i++) if (t[i] === max) { if (top >= 0) return null; top = i; }
    return baseVotes[top] + (top === vI ? 1 : 0) < WIN.councilRealVotes ? null : live[top];
  };
  let best = null;
  for (const v of [...K.others, null]) {
    if (v && near(v)) continue; // 绝不把最后一枚盟主印递到别人手里
    const vI = v ? live.indexOf(v) : -1;
    for (let l = 0; l <= WIN.lobbyMax; l++) {
      if (l * WIN.lobbyGold > budget) break;
      let val = -l * WIN.lobbyGold, risk = 0;
      for (let si = 0; si < scen.length; si++) {
        const sc = scen[si];
        const w = winnerOf(vI, l, scenLob[si]);
        if (w === id) val += sc.p * sealVal;
        else if (w && near(w)) { val -= sc.p * 5000; risk += sc.p; }
        else if (w) val -= sc.p * (6 + 12 * seals(w) + (v === w ? 4 : 0));
      }
      if (v) val += friend(v) * 2 + (K.promisers.has(v) ? 1.5 : 0) + (K.trust(v) - TRUST0) * 0.5 - K.P[v].score / 1000 - seals(v) * 3; // 推举投过我的人、许诺投我的人、守信的人、弱的人
      if (!best || val > best.val + 1e-9) best = { vote: v, lobby: l, val, risk };
    }
  }
  return best;
}

// —— 外交阶段 ——
function diplomacy(state, id, ctx = {}) {
  const K = court(state, id, ctx);
  const { me, P } = K;
  const offers = [];
  const noPeace = new Set(arcaneThreats(K).filter((x) => K.rivalArcane[x] <= TUNE.cancelEta));
  if (K.mem.py) noPeace.add(K.mem.py); // 正在猎的弱邻：不求和
  // 侵略者：越打越大的征服者、近年打过我的人，不递任何约（和约只会让它腾出手去打别人，打完再来打我）
  const shun = (x) => K.conqueror(x) || (K.mem.foe.includes(x) && !!K.aggr(x));
  for (const x of K.others) if (shun(x)) noPeace.add(x);
  const order = K.others.slice().sort((a, b) => (K.side.has(b) ? 1 : 0) - (K.side.has(a) ? 1 : 0) || K.rel(a) - K.rel(b));

  // 条约：先跟两边的邻居互不侵犯，再跟所有人通商，最后跟对面的城互不侵犯
  const want = [];
  // 远交近攻：和对面（不相邻）信得过的城结盟，两边的邻居留着以后打
  if (canAlly(state, id, id)) {
    const victims = K.others.filter((x) => K.conqueror(x)).flatMap((c) => order.filter((y) => y !== c && !K.conqueror(y) && K.peace(y) && !K.mem.foe.includes(y) && canAlly(state, id, y) && K.P[c].regions.some((r) => state.regions[r.id].adj.some((a) => state.regions[a].owner === y))));
    if (victims.length) want.push({ to: victims[0], type: 'alliance' }); // 合纵：和同样挨着征服者的城结盟
    const far = victims.length ? [] : order.filter((x) => !K.side.has(x) && K.peace(x) && !noPeace.has(x) && !K.mem.foe.includes(x) && K.trust(x) >= 0 && canAlly(state, id, x) && x !== runaway(state, 1.2));
    if (far.length) want.push({ to: far[0], type: 'alliance' });
  }
  for (const x of order) if (K.side.has(x) && !K.peace(x) && !noPeace.has(x) && !K.mem.foe.includes(x)) want.push({ to: x, type: 'peace' });
  for (const x of order) if (!K.pact(x) && !tradeRunner(state, x) && !shun(x)) want.push({ to: x, type: 'pact' });
  for (const x of order) if (!K.side.has(x) && !K.peace(x) && !noPeace.has(x) && !K.mem.foe.includes(x)) want.push({ to: x, type: 'peace' });
  // 受制裁的城不能签约：免得被驳回
  for (let i = want.length - 1; i >= 0; i--) if (!canDeal(state, id, want[i].to)) want.splice(i, 1);
  // 列国议案：谁的飞升最快拦谁、谁领先制裁谁（不是我自己）；去年挨了打又打不过就提停战令
  const motion = motionPlan(K, ctx);
  // 交易：星门建成前多余的法力换金币；星门建成后拿闲钱买法力；断粮时买粮，仓满时卖粮。
  // 星门开了以后法力就是进度，买法力比重签条约要紧（想破法的人年年来破坏条约）
  const trade = tradePlan(K);
  if (K.phase === 'ascend') {
    for (const t of trade) if (offers.length < LIMITS.offers - 1) offers.push(t);
    for (const o of want) if (offers.length < LIMITS.offers) offers.push(o);
  } else {
    for (const o of want) if (offers.length < LIMITS.offers - (K.phase !== 'pre' ? 1 : 0)) offers.push(o);
    for (const t of trade) if (offers.length < LIMITS.offers) offers.push(t);
  }

  // 信：朕的口吻。回去年的来信、说去年发生的事、主动合纵拉票（emperor-voice.js）。推演模式（ctx.sim）免去造句与读信开销。
  for (let i = offers.length - 1; i >= 0; i--) if (!canDeal(state, id, offers[i].to)) offers.splice(i, 1);
  if (motion) { if (offers.length >= LIMITS.offers) offers.pop(); offers.unshift(motion); }
  if (ctx.sim) return { messages: [], offers };
  const messages = compose({ ...brief(K, ctx, offers.filter((o) => o.type !== 'motion')), motion });
  const liveTo = new Set(K.others);
  return { messages: messages.filter((m) => liveTo.has(m.to)).slice(0, LIMITS.messages), offers };
}

function motionPlan(K, ctx) {
  const { state, id, me } = K;
  const lead = runaway(state, 1.2);
  const threat = arcaneThreats(K)[0];
  const hit = attackersOf(ctx.prev, id, state);
  const myTroops = me.troops;
  const strong = hit.some((x) => K.P[x].troops.mid > myTroops * 1.2);
  if (hit.length && strong && motionOk(state, id, 'truce')) return { type: 'motion', motion: 'truce' };
  const conq = K.others.filter((x) => K.conqueror(x)).sort((a, b) => owned(state, b).length - owned(state, a).length)[0];
  if (conq && conq !== allyOf(state, id) && motionOk(state, id, 'sanction', conq)) return { type: 'motion', motion: 'sanction', target: conq };
  const renownThreat = K.on.renown ? K.others.filter((x) => has(state.cities[x], 'hall') && K.P[x].prestige >= WIN.renownMin * 0.65).sort((a, b) => K.P[b].prestige - K.P[a].prestige)[0] : null;
  if (renownThreat && renownThreat !== allyOf(state, id) && motionOk(state, id, 'condemn', renownThreat)) return { type: 'motion', motion: 'condemn', target: renownThreat };
  if (threat && threat !== allyOf(state, id) && motionOk(state, id, 'sanction', threat)) return { type: 'motion', motion: 'sanction', target: threat };
  if (lead && lead !== id && lead !== allyOf(state, id) && motionOk(state, id, K.on.renown && has(state.cities[lead], 'hall') ? 'condemn' : 'sanction', lead)) return { type: 'motion', motion: K.on.renown && has(state.cities[lead], 'hall') ? 'condemn' : 'sanction', target: lead };
  return null;
}

// 列国议案的表决：针对朕和朕盟友的一律反对；制裁、谴责领先者、飞升威胁、宿敌；停战令只在朕兵弱时赞成；赈济只给盟友
function motionVotes(K, ctx, out) {
  const { state, id, me } = K;
  const lead = runaway(state, 1.1);
  const threats = arcaneThreats(K);
  const ally = allyOf(state, id);
  const avgFoe = K.others.length ? K.others.reduce((s, x) => s + K.P[x].troops.mid, 0) / K.others.length : 0;
  for (const o of (ctx.offers || []).filter((x) => x.type === 'motion' && x.from !== id)) {
    const t = o.target;
    let yes = false;
    if (t === id) yes = o.motion === 'relief';
    else if (o.motion === 'sanction' || o.motion === 'condemn') {
      yes = t !== ally && (t === lead || threats.includes(t) || K.mem.foe.includes(t) || attackersOf(ctx.prev, id, state).includes(t));
      // 有人来信为这一案拉票（信里点了 t 的名）：t 比朕强、拉票的人信用不差，就顺水推舟——均势对朕最有利
      const asked = Object.values(K.H || {}).some((h) => h.tags.includes('M') && h.target === t && h.from !== t && K.trust(h.from) >= TRUST0);
      if (!yes && asked && t !== ally && K.P[t] && K.P[t].score > me.score) yes = true;
    }
    else if (o.motion === 'truce') yes = me.troops < avgFoe * 0.9 || K.route === 'arcane';
    else if (o.motion === 'relief') yes = t === ally && me.gold >= 40;
    if (yes) out.accept.push(o.id);
  }
}

// 写信要用的局势摘要：都是皇上本来就看得到的东西
function brief(K, ctx, offers) {
  const { state, id, P, me } = K;
  const nm = (x) => state.cities[x]?.name || x;
  const threats = arcaneThreats(K).map((x) => ({ x, eta: K.rivalArcane[x], asc: P[x].asc, gate: hasGate(state, state.cities[x]), arcane: P[x].arcane }));
  // 冲飞升的对手（还没开门也算）：奥术 2 级以上或修了图书馆，且比我快
  const racer = (x) => K.racers.has(x) || (K.on.arcane && P[x] && (P[x].arcane >= 2 || has(state.cities[x], 'library')) && !(K.arcaneEta + 6 < K.rivalArcane[x]));
  if (!threats.length && K.route !== 'arcane') {
    const r = K.others.filter((x) => racer(x) && has(state.cities[x], 'library')).sort((a, b) => K.rivalArcane[a] - K.rivalArcane[b])[0];
    if (r) threats.push({ x: r, eta: K.rivalArcane[r], asc: P[r].asc, gate: false, arcane: P[r].arcane });
  }
  const seals = (x) => state.cities[x]?.seals || 0;
  const sealNear = K.on.council ? K.others.filter((x) => seals(x) + 1 >= WIN.seals) : [];
  const renown = (x) => state.cities[x]?.renown || 0;
  const renownNear = K.on.renown ? K.others.filter((x) => has(state.cities[x], 'hall') && P[x].prestige >= WIN.renownMin * 0.7 && P[x].prestige > me.prestige) : [];
  const conquerors = [...new Set(visibleChronicle(ctx.prev, id).filter((x) => x.kind === 'capture' && x.cities[0] !== id).map((x) => x.cities[0]))]
    .filter((x) => K.others.includes(x) && P[x].regions.length >= owned(state, id).length);
  const leader = K.others.slice().sort((a, b) => P[b].score - P[a].score || K.rel(a) - K.rel(b))[0];
  const dangerous = (x) => threats.some((t) => t.x === x) || sealNear.includes(x) || renownNear.includes(x) || conquerors.includes(x) || (P[x] && P[x].score > me.score * 1.15);
  const last = state.council[state.council.length - 1];
  const backers = last ? Object.entries(last.votes || {}).filter(([, v]) => v === id).map(([x]) => x).filter((x) => K.others.includes(x)) : [];
  const councilYear = K.on.council && isCouncilYear(state);
  const swingVoter = councilYear ? K.others.filter((x) => !sealNear.includes(x) && K.trust(x) >= 2 && !backers.includes(x)).sort((a, b) => K.trust(b) - K.trust(a) || tiesOf(state, id, b) - tiesOf(state, id, a) || K.rel(a) - K.rel(b))[0] : null;
  const decoy = K.others.filter((x) => P[x].arcane >= 2).sort((a, b) => P[b].arcane - P[a].arcane || K.rel(a) - K.rel(b))[0];
  const myClaims = visibleChronicle(ctx.prev, id).filter((x) => x.kind === 'claim' && x.cities.includes(id)).map((x) => x.region);
  const conceded = (K.conceded.match(/[A-D]\d{2}/g) || []).map((s) => 'R' + s.slice(1));
  return {
    state, id, nm, R: rng(state.seed, 'emperor-voice', state.year, id), others: K.others, endless: state.endless, left: K.left,
    news: K.news, heard: K.heard, trust: K.trust, racer, dangerous, leader, threats, sealNear, seals, renownNear, renown, conquerors,
    councilYear, backers, swingVoter, gate: hasGate(state, me), asc: me.ascension || 0, route: K.route, myArcane: K.L,
    decoy: decoy && K.route === 'arcane' && !hasGate(state, me) && K.L >= 2 ? { x: decoy, arcane: P[decoy].arcane } : null,
    hall: K.on.renown && has(me, 'hall') && me.renown >= 1,
    truceOk: K.route === 'arcane' || me.troops < (K.others.reduce((n, x) => n + P[x].troops.mid, 0) / Math.max(1, K.others.length)) * 0.9, // 和表决停战令同一个口径
    foesNew: K.news.filter((e) => e.k === 'attacked' || e.k === 'brokePeace').map((e) => e.x),
    offers, loyal: K.others.filter((x) => K.trust(x) >= 5), contested: myClaims, conceded,
    tradedWith: K.news.filter((e) => e.k === 'traded').map((e) => e.x), rejected: K.rejectedLast.split(''),
    dispellers: dispelThreat(K).length, hasPeace: K.peace, hasPact: K.pact,
    stronger: (x) => P[x] && me.troops >= P[x].troops.hi * 1.6 + 6,
    // 写信的语气：引用对方原话、按关系挑开头结尾、按朕的处境加一句旁白
    quotes: unpackQuotes(K.mem.qt),
    detail: (x) => (P[x] ? { lands: P[x].regions.length, troops: Math.max(5, Math.round(P[x].troops.mid / 5) * 5) } : null),
    betrayer: !!K.mem.bt, persona: ctx.persona?.p || '',
    tone: (x) => personaTone(ctx.persona?.p, K.mem.foe.includes(x) || K.news.some((e) => e.x === x && (e.k === 'attacked' || e.k === 'brokePeace')) ? 'hostile'
      : K.trust(x) <= 1 || K.mem.bad.includes(x) ? 'cold' : K.trust(x) >= 5 || (K.trust(x) >= 4 && K.pact(x)) ? 'warm' : 'plain', K.R),
    mood: me.food + K.e.food.net < 0 ? 'hungry' : K.news.some((e) => e.k === 'attacked' || e.k === 'brokePeace') || K.mem.foe ? 'war'
      : threats.some((t) => t.gate) ? 'wary' : K.others.every((x) => P[x].score < me.score * 0.9) ? 'proud' : 'calm',
  };
}

// 性格改口气：好战、劫掠的说话更冲；诡诈的笑里藏刀（越想动手越客气）；谨慎的不轻易翻脸；无常的看心情
function personaTone(p, t, R) {
  const up = { warm: 'plain', plain: 'cold', cold: 'hostile', hostile: 'hostile' }, down = { hostile: 'cold', cold: 'plain', plain: 'warm', warm: 'warm' };
  if (p === 'warlike' || p === 'raider') return t === 'warm' ? t : up[t];
  if (p === 'cunning') return t === 'hostile' ? 'cold' : down[t];
  if (p === 'cautious') return t === 'hostile' ? 'cold' : t;
  if (p === 'erratic' && R) { const r = R.next(); return r < 0.25 ? up[t] : r < 0.5 ? down[t] : t; }
  return t;
}

// 交易提议（外交阶段）。只看对方库存的区间下限，确保对方真拿得出来。最多 3 笔：先顾粮食，再顾法力
function tradePlan(K) {
  const { state, me, P, e } = K;
  const out = [];
  const threats = new Set(arcaneThreats(K));
  const buyers = K.others.filter((x) => !threats.has(x) && !K.mem.foe.includes(x)).sort((a, b) => P[b].gold.lo - P[a].gold.lo || K.rel(a) - K.rel(b));
  // 去年不肯卖法力给我的城，今年不再问
  const sellers = K.others.filter((x) => !K.mem.nm.includes(x)).sort((a, b) => (threats.has(b) ? 1 : 0) - (threats.has(a) ? 1 : 0) || P[b].mana.lo - P[a].mana.lo || K.rel(a) - K.rel(b));
  const bindable = state.dragon.alive && dragonAdjacent(K);
  let gold = me.gold;

  // 粮：缺粮就向存粮多的城分头买，钱多时出高价（缺粮的人也肯卖）；粮仓装不下就卖
  const after = me.food + e.food.net - (K.ev.famine ? Math.round(e.food.prod * EVENT_FX.faminePerSeverity * K.ev.famine) : 0);
  if (after < 4) {
    let need = Math.min(-after + 8, 50);
    const price = gold >= 400 ? 2.5 : gold >= 200 ? 1.6 : 1;
    for (const x of K.others.slice().sort((a, b) => P[b].food.lo - P[a].food.lo || K.rel(a) - K.rel(b))) {
      if (need < 4 || out.length >= 2) break;
      const n = Math.min(need, P[x].food.lo);
      if (n < 4) break;
      const g = Math.ceil(n * price) + 1;
      if (gold < g + 10) break;
      out.push({ to: x, type: 'trade', give: { gold: g }, get: { food: n } });
      need -= n; gold -= g;
    }
  } else if (after > e.food.storage + 2) {
    const sell = Math.min(me.food, after - e.food.storage + 4);
    const g = Math.floor(sell * 0.85);
    const x = buyers.find((y) => P[y].gold.lo >= g);
    if (x && g >= 5) out.push({ to: x, type: 'trade', give: { food: sell }, get: { gold: g } });
  }

  // 星门前（奥术已满）：留够图书馆、星门、驭龙和结界的法力，多的卖掉
  if (K.route === 'arcane' && K.phase === 'save') {
    const keep = BUILDINGS.gate.mana + (has(me, 'library') ? 0 : BUILDINGS.library.mana) + (bindable ? spellCost(state, 'bind') : 0) + 6;
    let spare = me.mana - keep;
    for (const x of buyers) {
      if (spare < 5 || out.length >= 3) break;
      if (K.racers.has(x)) continue;
      if (out.some((o) => o.to === x)) continue;
      const m = Math.min(spare, 20);
      let g = Math.floor(m * 1.9);
      let mm = m;
      while (g > P[x].gold.lo && mm > 4) { mm -= 1; g = Math.floor(mm * 1.9); }
      if (g < 8 || g > P[x].gold.lo) continue;
      out.push({ to: x, type: 'trade', give: { mana: mm }, get: { gold: g } });
      spare -= mm;
    }
  }
  // 星门前缺法力（比如没抢到法力泉）：钱够了就买，图书馆和星门都等着它
  const ws = wonderShort(K);
  if (ws && ws.short > 0) {
    let m = ws.short;
    for (const x of sellers) {
      if (m < 3 || out.length >= 3) break;
      if (out.some((o) => o.to === x)) continue;
      const take = Math.min(m, P[x].mana.lo, 25);
      if (take < 3) continue;
      const g = Math.ceil(take * 2.4);
      if (gold - g < 10) break;
      out.push({ to: x, type: 'trade', give: { gold: g }, get: { mana: take } });
      m -= take; gold -= g;
    }
  }
  // 星门开了：闲钱买法力，优先买走对手的
  if (K.phase === 'ascend') {
    let spare = gold - 24 - (isCouncilYear(state) ? WIN.lobbyGold * WIN.lobbyMax + 10 : 0);
    for (const x of sellers) {
      if (spare < 12 || out.length >= 3) break;
      if (out.some((o) => o.to === x)) continue;
      const px = spare > 300 ? 4 : spare > 120 ? 3 : 2.2; // 闲钱越多出价越高：法力就是飞升进度
      const m = Math.min(P[x].mana.lo, Math.floor(spare / px), 25);
      if (m < 4) continue;
      const g = Math.ceil(m * px);
      out.push({ to: x, type: 'trade', give: { gold: g }, get: { mana: m } });
      spare -= g;
    }
  }
  return out;
}

// 星界飞升路上的下一座要法力的建筑，以及还差多少法力（算上今年的法力收入）。钱快够了才算缺
function wonderShort(K) {
  const { me, e, L } = K;
  if (K.route !== 'arcane' || hasGate(K.state, me)) return null;
  const next = !has(me, 'tower') ? 'tower' : !has(me, 'library') ? 'library' : 'gate';
  const d = BUILDINGS[next];
  const soon = next === 'gate' ? L >= 3 || me.research + 2 * (e.research + 3) >= ARCANE[3] : next === 'library' ? L >= 1 || me.research + e.research + 3 >= ARCANE[1] : true;
  if (!soon || me.gold + 2 * K.income < d.gold) return null;
  return { next, need: d.mana, short: d.mana + 6 - me.mana - e.mana };
}

function dragonAdjacent(K) {
  const dr = Object.values(K.state.regions).find((r) => r.type === 'dragon');
  return !!dr && adjacentTo(K.state, K.id).includes(dr.id);
}

// —— 决策阶段 ——
// 龙裔战士让兵力打折扣算：每个龙裔战士顶 kinPower 个兵
function kinM(c) { return c && c.troops > 0 ? 1 + Math.min(1, (c.dragonkin || 0) / c.troops) * (DRAGON.kinPower - 1) : 1; }

// 巨龙去哪：进攻里需要龙的那一路 > 攻首都 > 兵力最多的一路；没进攻时，龙袭年、被人压着打就守巢，
// 否则烧仇人（打过朕的、滚雪球的、背过约的，没和约、家里没龙守着），征伐那年烧征伐对象
function dragonPlan(K, out, { raid, threatened, campaign }) {
  const { state, id, P } = K;
  const atk = out.attacks.filter((a) => !(truceOn(state) && state.regions[a.region].owner));
  const key = atk.find((a) => a.dragon) || atk.find((a) => state.regions[a.region].type === 'capital');
  if (raid && !key) { out.dragon = 'home'; return; } // 龙袭年：龙在家，龙袭就绕道
  if (atk.length) {
    const pick = atk.find((a) => a.dragon) || atk.find((a) => state.regions[a.region].type === 'capital') || [...atk].sort((a, b) => b.troops - a.troops)[0];
    out.dragon = { join: pick.region };
    return;
  }
  if (raid || threatened || truceOn(state)) { out.dragon = 'home'; return; }
  const cands = K.others.filter((x) => !K.peace(x) && !(P[x].dragon) && (K.mem.foe.includes(x) || K.conqueror(x) || K.menace.includes(x) || !!K.aggr(x) || K.mem.bad.includes(x) || campaign?.x === x));
  if (!cands.length) { out.dragon = 'home'; return; }
  cands.sort((a, b) => (campaign?.x === b) - (campaign?.x === a) || P[b].troops.hi - P[a].troops.hi);
  out.dragon = { burn: cands[0] };
}

function decideRules(state, id, ctx = {}) {
  const K = court(state, id, ctx);
  const { me, e, L, P, ev } = K;
  const out = { claims: [], attacks: [], spells: [], respond: {}, accept: [], cancel: [] };
  const offers = ctx.offers || [];
  let gold = me.gold, mana = me.mana, food = me.food;
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const threats = arcaneThreats(K);
  const lastYear = !state.endless && K.left === 0;
  const arcane = K.route === 'arcane';

  // 来信（emperor-ears.js）：当场用得上的先用——威胁过我的今年当不守约的人防；说急需法力、冲飞升的不卖法力；
  // 信里宣布要的地按"有人一定来抢"出价，说了不取的（信用不差的人）不当对手。然后记进账本，明年回信、核对说话算不算数
  const H = hearAll(state, id, ctx.inbox);
  K.H = H;
  for (const [x, h] of Object.entries(H)) {
    if (!K.others.includes(x)) continue;
    if (h.tags.includes('h') || h.plotMe) K.wary.add(x);
    if (h.tags.includes('m') || (h.tags.includes('x') && h.tags.includes('t')) || (h.tags.includes('r') && h.tags.includes('t'))) K.racers.add(x); // 买法力去驭龙的也不卖：龙每次进攻 +20
    if (h.tags.includes('w') || h.tags.includes('W')) K.promisers.add(x);
  }

  // 0. 我今年提出的交易：对方一接受就当场交割，东西先留着
  for (const o of offers.filter((x) => x.from === id && x.type === 'trade')) {
    gold -= o.give.gold; mana -= o.give.mana; food -= o.give.food;
  }

  // 1. 别人给我的提议
  const noPeace = new Set(threats.filter((x) => K.rivalArcane[x] <= TUNE.cancelEta));
  if (K.mem.py && !(P[K.mem.py] && P[K.mem.py].troops.lo > me.troops * 1.1)) noPeace.add(K.mem.py);
  const ws = wonderShort(K);
  const short = !!ws && ws.short > -6;
  for (const o of offers.filter((x) => x.to === id)) {
    const shunned = K.conqueror(o.from) || (K.mem.foe.includes(o.from) && !!K.aggr(o.from));
    if (o.type === 'pact') { if (!tradeRunner(state, o.from) && !shunned) out.accept.push(o.id); continue; }
    if (o.type === 'peace') {
      // 侵略者求和：背过约的不理；没背过约、而且确实比朕强很多时才接（先保住城，再图后事）
      const okShun = shunned && !K.mem.bad.includes(o.from) && P[o.from].troops.mid > me.troops * 1.3;
      if (!noPeace.has(o.from) && (!shunned || okShun)) out.accept.push(o.id);
      continue;
    }
    if (o.type === 'alliance') {
      if (!K.side.has(o.from) && !noPeace.has(o.from) && !K.mem.foe.includes(o.from) && canAlly(state, id, o.from) && !out.accept.some((x) => offers.find((y) => y.id === x)?.type === 'alliance')) out.accept.push(o.id);
      continue;
    }
    if (o.type !== 'trade') continue;
    // 年底会放坏的那部分粮食几乎不值钱
    const spoil = Math.max(0, food + e.food.net - e.food.storage);
    const foodVal = (n, giving) => {
      if (e.food.net < 0) return n * 1.4;
      if (!giving) return n * (food + n + e.food.net > e.food.storage ? 0.1 : 0.7);
      const cheap = Math.min(n, spoil);
      return cheap * 0.1 + (n - cheap) * 0.7;
    };
    const val = (b, giving) => {
      let v = (b.gold || 0) + foodVal(b.food || 0, giving) + (b.mana || 0) * (short ? 3 : K.phase === 'save' ? 1.6 : 2.2);
      for (const r of b.regions || []) v += giving ? 60 : 20 + regionWorth(K, state.regions[r]) * 3;
      return v;
    };
    const gain = val(o.give, false), cost = val(o.get, true);
    const can = gold >= (o.get.gold || 0) && food >= (o.get.food || 0) && mana >= (o.get.mana || 0);
    // 不把法力卖给走星界飞升的对手（奥术 2 级以上或修了图书馆），除非我已经远远领先
    const racer = K.on.arcane && (P[o.from].arcane >= 2 || has(state.cities[o.from], 'library') || K.racers.has(o.from)) && !(K.arcaneEta + 6 < K.rivalArcane[o.from]);
    const helpsThreat = (threats.includes(o.from) || racer) && (o.get.mana || 0) > 0;
    if (can && !helpsThreat && gain >= cost * 1.15 + 1) {
      out.accept.push(o.id);
      gold -= o.get.gold || 0; mana -= o.get.mana || 0; food -= o.get.food || 0;
    }
  }

  motionVotes(K, ctx, out);
  const reserve = Math.max(0, -e.gold.net) + 1;
  const can = (n) => gold - n >= reserve;
  let stabExtra = 0;

  // 2. 灾异（轻重从报告的描述里读出来）
  const saving = arcane && K.phase !== 'ascend';
  if (ev.plague && (ev.plague >= 2 || (!saving && me.pop >= 16)) && can(8)) { out.respond.plague = 'quarantine'; gold -= 8; }
  const famineLoss = ev.famine ? Math.round(e.food.prod * EVENT_FX.faminePerSeverity * ev.famine) : 0;
  if (ev.famine && me.food + e.food.net - famineLoss < 4 && can(10)) { out.respond.famine = 'buy_grain'; gold -= 10; }
  let suppress = false;
  if (ev.heresy) {
    const eff = Math.max(0, ev.heresy - (has(me, 'cathedral') ? 1 : 0));
    if (eff >= 1) {
      if (can(6) && (!saving || eff >= 2 || gold > 60)) { out.respond.heresy = 'tolerate'; gold -= 6; stabExtra -= eff; }
      else if (me.troops >= 12 && eff >= 2) { out.respond.heresy = 'suppress'; suppress = true; stabExtra -= 2; }
      else stabExtra -= 5 * eff;
    }
  }
  const researchUseful = L < 3 || hasGate(state, me) || !K.on.arcane || K.route !== 'arcane';
  if (ev.scholar && researchUseful && can(6) && (K.route !== 'score' || L < 3 || K.left >= 1)) { out.respond.scholar = 'host'; gold -= 6; }

  // 3. 军事：留守需求、巢穴、圣战、对外用兵
  const raidS = ev.raid && !me.dragon ? ev.raid : 0;
  const crusadeYear = hasGlobal(state, 'crusade');
  let wardFor = null; // 为什么上结界
  let free = me.troops;
  let homeNeed = suppress ? 8 : 0;
  // 首都安全：不守约的对手（没有和约、打过我、背过约）倾巢来攻也打不下
  const capital = capitalOf(state, id);
  const wallsM = has(me, 'walls') ? MIL.wallsMult : MIL.capitalMult;
  let capitalNeed = 0;
  let guardNeed = 0; // 只防真动过兵的邻居时，首都要留的兵（征伐时用）
  for (const x of K.others) {
    const touches = P[x].regions.some((r) => capital.adj.includes(r.id));
    if (K.menace.includes(x) && !touches) { // 滚雪球的还没挨着首都：按它明年的兵力（再招一年）提前备好
      const grow = Math.min(Math.round((state.cities[x].pop || 10) * ECON.recruitCapPerPop), 30);
      const pow = (P[x].troops.hi + grow) * MIL.barracksMult * MIL.rollHi;
      capitalNeed = Math.max(capitalNeed, Math.ceil((pow * 1.05 / (wallsM * MIL.rollLo) - MIL.capitalMilitiaBase - MIL.capitalMilitiaPerPop * me.pop) / barr));
      continue;
    }
    if (!touches) continue;
    // 守约的邻居也防一手：和约挡不住背刺（废约当年动手只是背约罚分），兵力远超我、或收服了巨龙的邻居，
    // 按它兵力区间的下限算——一年就能把首都打穿的话，和约再好也得修城墙、补守军
    let troops = P[x].troops.hi * (K.on.conquest && K.passive(x) && state.year >= 10 ? 0.7 : 1);
    if (K.trusted(x) && !K.aggr(x)) {
      if (!(P[x].troops.lo >= Math.max(20, me.troops * 1.5) || P[x].dragon)) continue;
      troops = P[x].troops.lo;
    }
    const pow = troops * MIL.barracksMult * MIL.rollHi + (P[x].dragon ? DRAGON_ATTACK_BONUS : 0);
    const n = Math.ceil((pow * 1.05 / (wallsM * MIL.rollLo) - MIL.capitalMilitiaBase - MIL.capitalMilitiaPerPop * me.pop) / barr);
    capitalNeed = Math.max(capitalNeed, n);
    if (!K.passive(x) || K.mem.foe.includes(x)) guardNeed = Math.max(guardNeed, n);
  }
  // 边地：不守约的邻居（没和约、动过手、背过约）拿七成兵来打我一块边地，也要打不下来。
  // 想破法的人会先废约，废了约就可能顺手抢地——法力泉丢了，结界也就念不起了
  const borderRegs = owned(state, id).filter((r) => r.type !== 'capital');
  let regionNeed = 0, envyNeed = 0, bullyNear = false;
  let aggrNear = false, menaceNear = false;
  // 签了和约、可兵力远超朕的邻居：和约挡不住背刺（真人签完约照打），按它兵力下限的一半防
  const armedFriend = (x) => P[x].troops.lo >= Math.max(20, me.troops * 1.3);
  for (const x of K.others) {
    const friend = K.trusted(x) && !K.aggr(x);
    if (friend && !armedFriend(x)) continue;
    const near = new Set(P[x].regions.flatMap((r) => r.adj));
    if (!borderRegs.some((r) => near.has(r.id))) continue;
    const ob = has(state.cities[x], 'barracks') ? MIL.barracksMult : 1;
    if (K.aggr(x)) aggrNear = true;
    const bully = !friend && P[x].troops.lo >= Math.max(12, me.troops * 1.8); // 邻居兵力是朕的近两倍：多半是冲朕来的（真人开局就满额招兵猛打）
    if (bully) bullyNear = true;
    const share = bully ? 0.95 : friend ? 0.5 * P[x].troops.lo / Math.max(1, P[x].troops.hi) : K.aggr(x) ? Math.max(TUNE.borderShare, 0.95) : K.on.conquest && K.passive(x) && state.year >= 10 ? 0.45 : TUNE.borderShare; // 穷兵黩武的人几乎全军出动；多年按兵不动的邻居只防它一半兵
    const grow = K.menace.includes(x) ? Math.min(Math.round((state.cities[x].pop || 10) * ECON.recruitCapPerPop), 30) : 0; // 滚雪球的人明年还会再招一年兵
    if (grow) menaceNear = true;
    const strike = (P[x].troops.hi + grow) * share * ob * MIL.rollHi + (P[x].dragon ? DRAGON_ATTACK_BONUS : 0);
    regionNeed = Math.max(regionNeed, Math.ceil((strike * 1.05 / MIL.rollLo - MIL.militia) / barr));
  }
  regionNeed = Math.min(regionNeed, Math.round(me.pop * (menaceNear ? 3.5 : bullyNear ? 3 : aggrNear ? 2 : 1.5)));
  // 树大招风：按挨着朕的两家最强（不守约的）同年来打算——守军被两路分摊，总数要够
  if (K.envied) {
    const near = new Set(owned(state, id).flatMap((r) => r.adj));
    const hs = K.others.filter((x) => (!(K.trusted(x) && !K.aggr(x)) || armedFriend(x)) && P[x].regions.some((r) => near.has(r.id)))
      .map((x) => (K.trusted(x) && !K.aggr(x) ? P[x].troops.lo * 0.6 : P[x].troops.hi) * (has(state.cities[x], 'barracks') ? MIL.barracksMult : 1)).sort((a, b) => b - a);
    const gang = ((hs[0] || 0) + (hs[1] || 0) * 0.7) * 0.9 * MIL.rollHi;
    envyNeed = Math.min(Math.ceil((gang * 1.05 / MIL.rollLo - MIL.militia) / barr), Math.round(me.pop * 3));
    regionNeed = Math.max(regionNeed, envyNeed);
  }
  homeNeed = Math.max(homeNeed, capitalNeed, regionNeed);
  // 龙袭：守得住就留够兵，守不住就上结界减半损失
  let raidNeed = 0;
  if (raidS) {
    const str = EVENT_FX.raidPerSeverity * raidS * MIL.rollHi;
    const defMult = barr * (has(me, 'walls') ? 1.3 : 1);
    raidNeed = Math.ceil(str / defMult);
    const wardOk = L >= 1 && mana >= spellCost(state, 'ward');
    if (me.troops >= raidNeed) homeNeed = Math.max(homeNeed, raidNeed);
    else if (wardOk && me.troops >= Math.ceil(str / (defMult * MIL.wardMult))) { wardFor = 'raid'; homeNeed = Math.max(homeNeed, Math.ceil(str / (defMult * MIL.wardMult))); }
    else if (wardOk && raidS >= 2) wardFor = 'raid';
  }
  // 圣战：派兵换声望，至少派 3 个免得民心 −4
  if (crusadeYear) {
    const spare = me.troops - homeNeed;
    // 和约挡不住背刺：挨着有像样兵力的邻居时，圣战最多派四成兵，家里不能空
    const armedNear = K.others.some((x) => P[x].troops.lo >= Math.max(8, me.troops * 0.5) && P[x].regions.some((r) => r.adj.some((a) => state.regions[a].owner === id)));
    let send = Math.min(24, spare - 2, armedNear ? Math.floor(me.troops * 0.4) : 99);
    if (send < 3) send = me.troops >= 3 ? 3 : 0;
    out.crusade = Math.max(0, send);
    free -= out.crusade;
    if (!out.crusade) stabExtra -= 4;
  }
  free -= homeNeed;
  // 讨伐魔物巢穴（龙巢要的兵太多，除非有龙相助）
  const adjRegs = adjacentTo(state, id).map((r) => state.regions[r]);
  const lairs = adjRegs.filter((r) => !r.owner && TERRAIN[r.type].monster && r.type === 'lair').sort((a, b) => K.regRel(a) - K.regRel(b));
  let lairWanted = 0;
  for (const r of lairs) {
    // 有龙：巢穴那点魔物龙一口就收拾了，派 2 个兵跟着占地就行（龙随这一路）
    const withDragon = me.dragon && !out.attacks.some((a) => a.dragon);
    const need = withDragon ? 2 : Math.max(1, Math.ceil((TERRAIN.lair.monster * MIL.rollHi * 1.04) / (barr * MIL.rollLo * kinM(me))));
    if (out.attacks.length < MIL.maxAttacks && free >= need) { out.attacks.push({ region: r.id, troops: need, ...(withDragon ? { dragon: true } : {}) }); free -= need; }
    else if (!lairWanted) lairWanted = need;
  }
  // 弱邻：不守约（没有和约）的城，边地守不住就拿下；首都够得着又守不住就一举攻破
  // 猎物：守着和约的弱邻（兵少、垫底、闹饥荒）也是肥肉。先合法废约（年底生效），来年再动手；对方兵力回升、或者重新求和成功就作罢
  const prey = preyPlan(K, threats, capitalNeed, barr);
  const stab = prey.cancel ? null : surprisePlan(K, threats, capitalNeed, barr, free);
  if (stab && out.attacks.length < MIL.maxAttacks) { out.attacks.push({ region: stab.region, troops: stab.troops }); free -= stab.troops; }
  if (prey.cancel && !out.cancel.some((c) => c.with === prey.cancel)) out.cancel.push({ type: 'peace', with: prey.cancel });
  // 合纵抗暴：挨着越打越大的征服者，先下诏废约（年底生效），明年和别的受害者一起抄它空虚的后方
  for (const x of K.others) {
    if (!K.conqueror(x) && !K.menace.includes(x)) continue;
    if (!K.menace.includes(x) && (allyOf(state, id) === x || !K.P[x].regions.some((r) => state.regions[r.id].adj.some((a) => state.regions[a].owner === id)))) continue;
    for (const type of ['peace', 'alliance', 'pact']) if (treatyBetween(state, type, id, x) && !out.cancel.some((c) => c.with === x && c.type === type)) out.cancel.push({ type, with: x });
  }
  // 斩首：滚雪球的人去年几乎倾巢出动，家里只剩零头——直接抄它的首都（拿下就灭国，它的大军也就散了），
  // 够不着首都就抢它守不住的后方。为此可以动用守家的兵：同年它打朕一块地，朕端它老窝，划得来
  const decap = decapPlan(K, barr);
  if (decap && out.attacks.length < MIL.maxAttacks && !out.attacks.some((a) => a.region === decap.region)) {
    out.attacks.push({ region: decap.region, troops: decap.troops });
    free -= decap.troops;
    for (const type of ['peace', 'alliance', 'pact']) if (treatyBetween(state, type, id, decap.x) && !out.cancel.some((c) => c.with === decap.x && c.type === type)) out.cancel.push({ type, with: decap.x });
  }
  const war = warPlan(K, free, barr);
  for (const a of war.attacks) {
    if (out.attacks.length >= MIL.maxAttacks) break;
    out.attacks.push(a);
    free -= a.troops;
  }
  // 征伐：开着武功一统、天下太平太久——挑最好打的邻居，按寻常运气估它守军，抽调防备安分邻居的兵去打（以战养战）
  let campaign = null;
  if (K.ambition && !war.attacks.length && out.attacks.length < MIL.maxAttacks && !raidS && !crusadeYear) {
    const used = out.attacks.reduce((n, a) => n + a.troops, 0);
    const guard = Math.max(K.menace.some((x) => P[x].troops.hi >= me.troops * 0.9) ? Math.max(capitalNeed, regionNeed) : guardNeed, Math.ceil(me.troops * 0.2), 4); // 有人在滚雪球：照常防
    campaign = campaignPlan(K, barr, me.troops - used - guard, L >= SPELLS.storm.level && mana >= spellCost(state, 'storm'));
    if (campaign?.attack && !out.attacks.some((a) => a.region === campaign.attack.region)) {
      out.attacks.push(campaign.attack);
      free -= campaign.attack.troops;
      if (campaign.stab) for (const type of ['pact']) if (treatyBetween(state, type, id, campaign.x) && !out.cancel.some((c) => c.with === campaign.x && c.type === type)) out.cancel.push({ type, with: campaign.x });
    }
  }

  // 4. 会盟最先留钱：拉票在付款顺序里排在建造后面，但一枚盟主印、或者拦住别人的第三枚，比什么都要紧
  if (K.on.council && isCouncilYear(state)) {
    const ch = councilChoice(K, Math.max(0, gold - reserve));
    if (ch?.vote) out.vote = ch.vote;
    if (ch?.lobby) { out.lobby = ch.lobby; gold -= ch.lobby * WIN.lobbyGold; }
  }

  // 5. 花钱。星门前要攒的钱：飞升路线下，超出这笔钱的部分才能随便花
  const spend = (n) => { gold -= n; };
  const gateTarget = arcane && !hasGate(state, me) ? ['tower', 'library', 'gate'].reduce((n, b) => n + (has(me, b) ? 0 : BUILDINGS[b].gold), 0) : 0;
  const excess = () => gold - reserve - gateTarget;
  const tight = arcane && K.phase === 'save'; // 奥术已满，只差图书馆和星门的钱

  // 有滚雪球的人逼近：先招兵，再殖民、建造（钱先保命）
  const recruitStep = () => {
    const rc = has(me, 'barracks') ? ECON.recruitGoldBarracks : ECON.recruitGold;
    const baseline = Math.max(TUNE.troopBase, Math.min(TUNE.troopCap, Math.round(me.pop * TUNE.troopPerPop)));
    let target = Math.max(baseline, capitalNeed + 4, regionNeed + 2, lairWanted ? lairWanted + 1 : 0, war.wantTroops || 0, campaign?.want || 0);
    if (lastYear) target = 0;
    const after = me.troops + (out.recruit || 0) - (out.crusade ? Math.ceil(out.crusade * EVENT_FX.crusadeLoss) : 0);
    if (after >= target) return;
    const cap = Math.floor(me.pop * ECON.recruitCapPerPop) - (out.recruit || 0);
    const popRoom = Math.max(0, Math.floor((me.pop - ECON.claimPop * out.claims.length - ECON.claimMinPop - 0.5) / ECON.recruitPop) - (out.recruit || 0));
    const starving = me.food + e.food.net < 0;
    const capEmergency = capitalNeed > after;
    const foodRoom = starving && !capEmergency
      ? 0
      : Math.max(0, Math.floor(ECON.troopFoodPer * (e.food.net + me.food / 4)), Math.max(capitalNeed, regionNeed) + 2 - after);
    const n = Math.min(target - after, cap, popRoom, Math.floor((gold - reserve) / rc), foodRoom);
    if (globalThis.process?.env?.DBG && !K.noLookFlag) console.error('RC', state.year, id, 'menace', K.menace.join(''), 'tgt', target, 'cn', capitalNeed, 'rn', regionNeed, 'after', after, 'cap', cap, 'pop', popRoom, 'gold', gold, reserve, 'food', foodRoom, me.food, e.food.net, 'n', n);
    if (n > 0) { out.recruit = (out.recruit || 0) + n; spend(n * rc); }
  };
  // 备战优先建关键军需建筑（粮仓防断粮逃兵、兵营 +30% 战力、城墙 +40% 守都），避免"年年招兵一辈子没建筑"的穷兵陷阱
  if (K.menace.length || bullyNear || (envyNeed && me.troops < envyNeed)) {
    const safeForBuild = me.troops >= Math.max(12, capitalNeed);
    const urgentBuild = safeForBuild ? [
      (e.food.net < 4 || me.food < 16 || state.law === 'iron_winter') && !has(me, 'granary') ? 'granary' : null,
      me.troops >= 16 && !has(me, 'barracks') ? 'barracks' : null,
      capitalNeed > me.troops * 0.6 && !has(me, 'walls') ? 'walls' : null,
    ].find((b) => b && !buildLock(state, id, b) && me.gold >= BUILDINGS[b].gold && gold - reserve >= BUILDINGS[b].gold && mana >= (BUILDINGS[b].mana || 0)) : null;
    if (urgentBuild) {
      out.build = urgentBuild;
      spend(BUILDINGS[urgentBuild].gold);
      mana -= BUILDINGS[urgentBuild].mana || 0;
    }
    recruitStep();
  }

  // 5a. 殖民：地越早拿越值钱（计分、产出、住房、通往法力泉和巢穴的路），有人来抢的先拿，出价压过对手
  const cands = adjRegs.filter((r) => !r.owner && CLAIMABLE.has(r.type)).map((r) => {
    const said = (x, k) => (H[x]?.[k] || []).includes(r.id);
    const declared = K.others.filter((x) => (said(x, 'want') || said(x, 'noBid')) && adjacentTo(state, x).includes(r.id));
    const rivals = K.others.filter((x) => adjacentTo(state, x).includes(r.id) && P[x].gold.hi >= ECON.claimMinBid && !(said(x, 'yieldR') && !declared.includes(x) && K.trust(x) >= TRUST0));
    return { r, rivals, declared, v: regionWorth(K, r) + (rivals.length ? 3 : 0) + (declared.length ? 2 : 0) };
  }).sort((a, b) => b.v - a.v || K.regRel(a.r) - K.regRel(b.r));
  for (const c of cands) {
    if (out.claims.length >= ECON.maxClaims || me.pop - ECON.claimPop * out.claims.length < ECON.claimMinPop + 1) break;
    let bid = ECON.claimMinBid;
    if (c.rivals.length) {
      // 去年在这里输过/打平过：在记下的价上再随机加一点，免得和同样会算账的对手年年同价相持
      bid = Math.max(TUNE.claimBase + K.R.int(0, 3), K.mem.bid ? K.mem.bid + K.R.int(0, 4) : 0);
      bid = Math.min(bid, Math.round(14 + c.v * TUNE.claimMul)); // 再好的地也不值得无限加价
      // 对手在信里宣布要这块地：它一定会出价，而且多半不止底价
      if (c.declared.length) bid = Math.max(bid, Math.min(Math.round(16 + c.v * 1.8), 18 + K.R.int(0, 6)));
    }
    if (lastYear) bid = Math.max(bid, Math.min(gold - reserve, 24));
    if (tight && bid > 12 && c.v < 10 && excess() < bid) continue; // 攒星门的钱时，不值的地不高价去抢
    if (gold - reserve < bid) continue;
    out.claims.push({ region: c.r.id, bid });
    spend(bid);
  }

  // 信里请我别争、我今年也确实没出价的地：记成人情，明年回信时提
  K.mem.cd = Object.values(H).flatMap((h) => h.noBid.filter((r) => !out.claims.some((c) => c.region === r) && adjacentTo(state, id).includes(r) && !state.regions[r].owner).map((r) => h.from + r.slice(1))).join('').slice(0, 12);

  // 5b. 建造（校验看年初的钱，付款时排在殖民前面，两样都要在预算里）
  if (!out.build) for (const b of buildPlan(K, threats, capitalNeed, lastYear, excess(), regionNeed)) {
    const d = BUILDINGS[b];
    if (has(me, b) || buildLock(state, id, b)) continue;
    if (me.gold < d.gold || me.mana < d.mana) continue;
    if (gold - reserve < d.gold || mana < d.mana) continue;
    out.build = b; spend(d.gold); mana -= d.mana;
    break;
  }

  // 5c. 招兵：补到守城、讨伐巢穴、龙袭需要的数
  recruitStep();

  // 5d. 学院：研究有用时竞拍（星门之后它就是飞升进度）；落榜退款
  const researchNeeded = hasGate(state, me) || me.research < ARCANE[3] || !has(me, 'tower');
  if (K.others.length && (researchNeeded || lastYear || excess() > 30)) {
    let bid = Math.max(ECON.academyMinBid + K.R.int(0, 2), K.mem.aca ? K.mem.aca + K.R.int(0, 4) : 0); // 加点随机，免得几家年年同价、名额空缺
    if (hasGate(state, me)) bid = Math.max(bid, TUNE.acaGate + K.R.int(0, 3));
    // 星门开了以后学院名额就是 6 点飞升进度：库里闲钱越多出价越狠（闲钱本来也没别的地方换进度）
    const seats = state.n >= 3 ? 2 : 1;
    const bidders = K.others.filter((x) => P[x].gold.hi >= ECON.academyMinBid && (P[x].arcane >= 1 || has(state.cities[x], 'tower'))).length;
    if (hasGate(state, me)) bid = Math.max(bid, Math.min(TUNE.acaMax + K.R.int(0, 7), TUNE.acaGate + K.R.int(0, 3) + Math.floor(Math.max(0, excess()) / 20)));
    else if (K.route === 'arcane' && researchNeeded && bidders > seats) bid = Math.max(bid, Math.min(35 + K.R.int(0, 5), TUNE.acaGate + K.R.int(0, 3) + Math.floor(Math.max(0, excess()) / 30)));
    if (lastYear) bid = Math.max(bid, Math.min(20, gold - reserve));
    if (gold - reserve >= bid && (!tight || excess() > bid)) { out.academy_bid = bid; spend(bid); }
  }

  // 5e. 庆典（声望 +2、民心 +4）；税率按办不办庆典来定
  // 今年就能飞升：同一年别人也飞升时按得分定胜负，闲钱换成声望
  const finishing = hasGate(state, me) && (me.ascension || 0) + e.research + me.mana >= WIN.ascension;
  if (wantFestival(K, gold - reserve, excess(), lastYear || finishing)) { out.festival = true; spend(ECON.festivalGold); stabExtra += ECON.festivalStab; }
  out.tax = chooseTax(K, stabExtra);
  const eTax = economy(state, id, { tax: out.tax });

  // 6. 法术与研究
  const cast = (spell, target) => {
    const cost = spellCost(state, spell);
    if (out.spells.length >= 2 || mana < cost || L < SPELLS[spell].level || out.spells.some((s) => s.spell === spell) || (SPELLS[spell].hostile && truceOn(state))) return false;
    out.spells.push(target ? { spell, target } : { spell });
    mana -= cost;
    return true;
  };
  // 征伐那年先降雷霆风暴：守军战前折两成
  if (campaign?.attack && campaign.storm) cast('storm', campaign.x);
  // 结界：龙袭、有人可能破法（星门进度不小，或者今年就要飞升）、首都告急
  if (hasGate(state, me)) {
    const capable = dispelThreat(K);
    const gainNow = mana + e.research;
    // 只防真会动手的：没和约（或不可信）的人里，只有朕的进度领先或逼近他时，他才有理由破朕的法
    const risky = capable.filter((x) => (!K.trusted(x) || K.mem.warders.includes(x)) && me.ascension + 15 >= P[x].asc);
    const exposed = me.ascension + gainNow >= TUNE.wardAt;
    const finalYear = me.ascension + gainNow - spellCost(state, 'ward') >= WIN.ascension;
    // 有人在信里号召大家对我念破法咒：今年一定上结界
    const plotted = Object.values(H).some((h) => h.plotMe && capable.includes(h.from)) || capable.some((x) => K.wary.has(x));
    if ((risky.length && exposed) || (capable.length && finalYear) || (plotted && exposed)) wardFor = wardFor || 'gate';
  }
  if (capitalNeed > me.troops && L >= 1) wardFor = wardFor || 'capital';
  if (wardFor) cast('ward');
  // 驭龙：奥术 3 级、挨着龙巢（星门前多余的法力本来也没用；星门后只在离飞升还远时才划算）
  if (L >= 3 && state.dragon.alive && dragonAdjacent(K)) {
    // 龙骸高地每年 +4 法力（星门前后都是飞升进度）、声望 +20，此后进攻 +20、不再遭龙袭；也不能让对手先收服。
    // 所以星门前先驭龙；星门开了以后，离飞升还远才划算
    const worth = !hasGate(state, me) || K.arcaneEta >= TUNE.bindEta;
    if (worth && mana >= spellCost(state, 'bind')) cast('bind');
  }
  // 破法：对手的星门会跑在我前面。有和约就先废约（年底生效），明年再动手；两年内就要飞升、来不及废约就背约拦下（帝王不受和约束缚，代价照付）
  // 领跑者：星门进度最高、还领先朕的那家，过了半程就是全岛公敌（没和约就直接念，有和约下面会先废约）
  const leader = K.others.filter((x) => hasGate(state, state.cities[x])).sort((a, b) => P[b].asc - P[a].asc)[0];
  const leadOn = leader && P[leader].asc >= WIN.ascension * 0.5 && P[leader].asc > (me.ascension || 0) + 5 ? leader : null;
  const dispelList = leadOn && !threats.includes(leadOn) ? [leadOn, ...threats] : threats;
  for (const x of dispelList) {
    if (!hasGate(state, state.cities[x])) continue;
    if (K.mem.warders.includes(x) && K.rivalArcane[x] > 0 && !(x === leadOn && K.R.next() < 0.35)) continue; // 常开结界的人偶尔也试一下
    // 有和约：来不及先废约（两年内就要飞升）就直接背约破法——帝王不让人从眼皮底下飞升
    const imminent = K.rivalArcane[x] <= 1;
    if (K.peace(x) && !imminent) continue;
    if (L >= SPELLS.dispel.level) cast('dispel', x);
  }
  if (leadOn && K.peace(leadOn) && P[leadOn].asc >= WIN.ascension * 0.65 && !out.cancel.some((c) => c.with === leadOn)) out.cancel.push({ type: bound(state, id, leadOn).type, with: leadOn });
  for (const x of threats) {
    if (K.peace(x) && K.rivalArcane[x] <= TUNE.cancelEta && !out.cancel.some((c) => c.with === x)) out.cancel.push({ type: bound(state, id, x).type, with: x });
  }
  // 粮食告急：丰收祷文
  const foodAfter = me.food + eTax.food.net - famineLoss + (out.respond.famine ? 10 : 0);
  const wonderMana = ws ? ws.need : 0;
  // 星门开后法力就是飞升进度：小缺口宁可饿一点（钱多时外交阶段已高价买粮），不念祷文
  const blessOk = true; // 断粮一律民心 −8，缺多缺少都一样：缺粮就念
  if (blessOk && foodAfter < 0 && mana >= spellCost(state, 'bless') + (foodAfter < -8 ? 0 : wonderMana) + (has(me, 'tower') ? 0 : BUILDINGS.tower.mana)) cast('bless');
  // 研究：星门开了全投进去；之前只研究到奥术 3 级为止（年底法师塔、图书馆还会自动加），多的法力留给法师塔、星门、驭龙
  const built = (b) => has(me, b) || out.build === b;
  const keepMana = manaKeep({ gold, inc: K.income, tower: built('tower'), library: built('library'), gate: built('gate'), lv: L });
  let want = 0;
  if (hasGate(state, me)) {
    // 星门开了：法力都注入仪式，但给明年留够守护结界的（有人会破法时）
    // 会念破法咒的人（奥术 2 级以上）随时可能废约动手：明年开春至少要有一道结界的法力，多留 1 点防收入波动
    const dispellers = K.others.filter((x) => P[x].arcane >= SPELLS.dispel.level);
    const wardNext = dispellers.length ? Math.max(0, SPELLS.ward.mana + 1 - e.mana) : 0;
    want = Math.max(0, mana - wardNext);
  }
  else {
    const needR = Math.max(0, ARCANE[3] - me.research - e.research - (out.build === 'tower' ? ECON.towerResearch : 0));
    want = Math.min(Math.max(0, mana - keepMana), needR);
    if (lastYear) {
      const nextLv = ARCANE[Math.min(3, L + 1)];
      want = L < 3 && me.research + mana + e.research >= nextLv ? Math.max(0, mana - keepMana) : 0;
    }
  }
  if (want > 0) { out.research = want; mana -= want; }

  // 6b. 巨龙：随军、焚城或守巢；有闲钱闲法力就淬炼龙裔战士
  if (me.dragon) {
    dragonPlan(K, out, { raid: !!ev.raid, threatened: capitalNeed > me.troops * 0.8 || bullyNear || menaceNear, campaign });
    const room = Math.max(0, me.troops - (me.dragonkin || 0));
    const manaFree = mana - (arcane && !hasGate(state, me) ? 10 : 0);
    const n = lastYear ? 0 : Math.min(DRAGON.kinMax, room, Math.floor((excess() - 15) / DRAGON.kinGold), Math.floor(manaFree / DRAGON.kinMana));
    if (n > 0) { out.dragonkin = n; gold -= n * DRAGON.kinGold; mana -= n * DRAGON.kinMana; }
  }
  for (const a of out.attacks) delete a.dragon;

  // 7. 备忘录
  K.mem.ib = packHeard(H);
  K.mem.qt = packQuotes(H);
  K.mem.rj = [...new Set(offers.filter((o) => o.to === id && o.type === 'trade' && !out.accept.includes(o.id)).map((o) => o.from))].sort().join('');
  K.mem.mb = offers.filter((o) => o.from === id && o.type === 'trade' && o.get.mana > 0).map((o) => o.to).sort().join('');
  out.memo = memoText(K, out);
  gold -= guardVictories(state, id, out, gold);
  // 圣堂传教：有大教堂就往"最接近被我的教义主导"的城派教士；有了圣堂全力传，没圣堂只在钱多时先铺垫
  if (K.on.faith && has(me, 'cathedral') && !lastYear) {
    const sanctum = has(me, 'sanctum');
    const per = FAITH.preachPower + (sanctum ? FAITH.sanctumPower : 0);
    const cands = K.others.map((x) => {
      const f = state.cities[x].faith || {};
      const mine = f[id] || 0, own = f[x] ?? FAITH.start;
      const rival = Math.max(0, ...Object.entries(f).filter(([k]) => k !== id && k !== x && state.cities[k]?.alive).map(([, v]) => v));
      const need = Math.max(FAITH.min, own + 1, rival + 1) - mine; // 还差多少点才占主导（负数=已经占了，差得越少越该维持）
      return { x, need };
    }).filter((t) => t.need > -12 && t.need < per * 12).sort((a, b) => a.need - b.need);
    const want = sanctum ? FAITH.maxPreach : gold > 160 ? 1 : 0;
    const preach = [];
    for (const t of cands) {
      if (preach.length >= want || gold - FAITH.preachGold < 30) break;
      preach.push(t.x); gold -= FAITH.preachGold;
    }
    if (preach.length) out.preach = preach;
  }
  if (truceOn(state)) out.attacks = out.attacks.filter((a) => !state.regions[a.region].owner); // 停战令：别国的地一块都不能打
  return clean(out);
}


function clean(out) {
  for (const k of ['claims', 'attacks', 'spells', 'accept', 'cancel']) if (!out[k].length) delete out[k];
  if (!Object.keys(out.respond).length) delete out.respond;
  return out;
}

// budget：除去必要开销后能花的钱；excess：飞升路线下超出星门那笔钱的部分
function wantFestival(K, budget, excess, lastYear) {
  const { me, state } = K;
  if (budget < ECON.festivalGold) return false;
  if (lastYear) return true;
  // 敌方建了朝觐大殿且声望逼近 1.5× 万邦来朝门槛：立即办庆典抬高己方声望、直接破其倍数！
  if (K.on.renown && K.others.some((x) => has(state.cities[x], 'hall') && K.P[x].prestige >= Math.max(WIN.renownMin * 0.7, me.prestige * (WIN.renownRatio - 0.15)))) return true;
  if (K.route === 'arcane') return excess >= ECON.festivalGold + TUNE.festArcane || (me.stability < 40 && excess >= ECON.festivalGold);
  if (K.route === 'renown') return budget >= ECON.festivalGold + 10;
  return budget >= ECON.festivalGold + TUNE.festScore;
}

// 税率：每点民心以后都能换成约 0.1×人口 的税；低于 40 产出打折，低于 25 再打折还会招来叛乱；≥75 有加成和声望
function chooseTax(K, stabExtra) {
  const { state, id, me } = K;
  const prestigeW = K.route === 'arcane' && K.phase !== 'pre' ? 4 : K.route === 'arcane' ? 5 : 9;
  const floor = TUNE.taxFloor;
  let best = null;
  for (const t of TAX_ORDER) {
    const ek = economy(state, id, { tax: t });
    const s1 = Math.max(0, Math.min(100, me.stability + ek.stabDelta + stabExtra));
    const gross = ek.gold.gross;
    let v = ek.gold.net + 0.07 * me.pop * s1;
    if (s1 >= 75) v += 0.1 * gross + 0.1 * ek.food.prod * 0.6 + prestigeW;
    if (s1 < floor) v -= 0.3 * gross + (floor - s1) * 0.8;
    if (s1 < 25) v -= 0.6 * gross + 12;
    if (s1 < 18) v -= 60;
    if (!best || v > best.v + 1e-9) best = { t, v };
  }
  return best.t;
}

// 本局关掉了星界飞升：星门只剩 +10 声望，研究全变成没用的飞升进度——不建，也不当回事
function buildPlan(K, ...a) { return buildPlan0(K, ...a).filter((b) => b !== 'gate' || K.on.arcane); }
function buildPlan0(K, threats, capitalNeed, lastYear, excess = 0, regionNeed = 0) {
  const { state, me, e } = K;
  const order = [];
  const foodShort = e.food.net < 1 || me.food + e.food.net > e.food.storage + 4; // 缺粮，或者粮仓装不下
  const enemies = K.others.filter((x) => !K.trusted(x));
  const danger = capitalNeed > me.troops * 0.8 || enemies.some((x) => K.P[x].troops.hi > me.troops * 1.5 && K.P[x].regions.some((r) => adjacentTo(state, K.id).includes(r.id)));
  if (lastYear) {
    // 最后一年：只建能直接加分的
    order.push('library', 'arena', 'hall', 'gate', 'cathedral');
    return order;
  }
  if (danger) order.push('walls');
  if (regionNeed >= 15) order.push('barracks'); // 要养一支大守军时，兵营让每个兵多顶 15%、招兵便宜 1 金
  if (K.route === 'arcane') {
    if (K.phase === 'pre') {
      order.push('market');
      if (foodShort) order.push('granary');
      order.push('tower');
      if (state.era && K.left >= 5) order.push('workshop');
      if (me.stability < 46) order.push('cathedral');
    }
    order.push('library', 'gate'); // 没到奥术等级时锁着，会被跳过
    // 星门的钱之外还有富余：修能加分、加税的
    if (excess >= 40 || K.phase === 'ascend') {
      if (foodShort) order.push('granary');
      order.push('cathedral', 'granary');
      // 飞升之外的第二条路：圣堂传教、商路垄断开着就顺手修奇观
      if (K.on.faith && state.year >= 8) order.push('sanctum');
      if (K.on.trade && state.year >= 8 && treatiesOf(state, K.id, 'pact').length >= 2) order.push('harbor', 'emporium');
      if (excess >= 100) order.push('library', 'arena');
    }
    return order;
  }
  // 拿分 / 冲声望
  order.push('market');
  if (foodShort) order.push('granary');
  if (state.era && K.left >= 5) order.push('workshop'); // 试炼大会：冠军升一档，多拿奖金和声望
  order.push('tower', 'cathedral', 'granary');
  // 圣堂传教、商路垄断开着：中盘修万民圣堂、万商港（奇观本身也有声望和金币）
  if (K.on.faith && K.left >= 6 && state.year >= 8) order.push('cathedral', 'sanctum');
  if (K.on.trade && K.left >= 6 && state.year >= 8 && treatiesOf(state, K.id, 'pact').length >= 2) order.push('market', 'harbor', 'emporium');
  if (K.on.renown && K.route === 'renown') order.push('hall');
  order.push('library', 'arena');
  if (K.left >= 6 && treatiesOf(state, K.id, 'pact').length >= 2) order.push('harbor'); // 海上商路：伙伴也有港口时每约 +3 金
  if (K.left >= 6) order.push('colossus', 'garden'); // 早建早回本：每年 +6 金 / +3 民心，声望也有
  if (K.left >= 6) order.push('barracks');
  if (K.on.renown) order.push('hall');
  if (K.L >= 3 && K.left <= 2) order.push('gate');
  return order;
}

// 背约的代价（和战利品同一把尺子）：声望、民心罚分，同盟翻倍；通商断掉；全岛都记着，以后难结盟。
// 冲星门、停战令期间、对方有龙、民心本来就低时不背。诡诈的帝王算得更便宜
function betrayCost(K, x) {
  const { state, id, me } = K;
  const t = bound(state, id, x);
  if (!t) return 0;
  if (truceOn(state) || K.P[x].dragon || hasGate(state, me) || me.stability < 45) return Infinity;
  const mult = t.type === 'ally' ? ALLY.betrayMult : 1;
  const base = (-MIL.betrayPrestige * 0.8 - MIL.betrayStab * 1.2) * mult; // 约 14，同盟约 28
  const rep = K.others.filter((o) => o !== x && K.peace(o)).length * 2; // 别的盟友会疑心
  return Math.round((base + rep) * (K.mem.bad?.includes(x) || K.mem.foe.includes(x) ? 0.5 : 1));
}

function decapPlan(K, barr) {
  const { state, id, me, P } = K;
  if (truceOn(state)) return null;
  const adj = new Set(adjacentTo(state, id));
  let best = null;
  for (const x of K.menace) {
    const ag = K.aggr(x);
    if (!ag || state.year - ag.last > 1 || ag.ratio < 7) continue;
    const home = Math.max(0.06, 1 - 0.95 * ag.ratio / 10);
    const ob = has(state.cities[x], 'barracks') ? MIL.barracksMult : 1;
    for (const r of P[x].regions) {
      if (!adj.has(r.id)) continue;
      const isCap = r.type === 'capital';
      const c = state.cities[x];
      const capM = isCap ? (has(c, 'walls') ? MIL.wallsMult : MIL.capitalMult) : 1;
      const mil = isCap ? MIL.capitalMilitiaBase + MIL.capitalMilitiaPerPop * (c.pop || 10) : militia(state, r);
      const def = ((P[x].troops.hi * home * ob + mil) * capM) * terrainMult(state, r) * MIL.rollHi * 1.15;
      const n = Math.ceil(def / (barr * MIL.rollLo)) + 2;
      if (n > me.troops * (isCap ? 0.95 : 0.6)) continue;
      const val = (isCap ? 200 : 10 + regionWorth(K, r)) - n * 0.5;
      if (!best || val > best.val) best = { x, region: r.id, troops: n, val };
    }
  }
  return best;
}

// 对邻居用兵（有和约的要算背约代价）。返回今年的进攻和明年想要的兵力
function warPlan(K, free, barr) {
  const { state, id, me, P } = K;
  const attacks = [];
  let wantTroops = 0;
  // 巨龙一年只随一路：每个目标算两遍（有龙 / 没龙），挑中的第一路带上龙
  const myPow = (n, d = false) => n * barr * MIL.rollLo * kinM(me) + (d ? DRAGON.join : 0);
  let dragonFree = !!me.dragon && !K.dragonBusy;
  const adj = new Set(adjacentTo(state, id));
  // 库里闲钱多（星门的钱已留出）：拿钱养兵，去夺敌人的法力泉——法力才是飞升的瓶颈
  const gateTarget = K.route === 'arcane' && !hasGate(state, me) ? ['tower', 'library', 'gate'].reduce((n, b) => n + (has(me, b) ? 0 : BUILDINGS[b].gold), 0) : 0;
  const rich = me.gold - gateTarget > TUNE.warChest && K.phase !== 'pre';
  const targets = [];
  for (const x of K.others) {
    // 帝王不受和约束缚：有和约的也算进来，只是背约要付代价（声望、民心、全岛记仇），值得才动手
    const stab = K.peace(x) ? betrayCost(K, x) * (K.ambition ? 0.4 : 1) : 0;
    if (stab === Infinity) continue;
    const p = P[x];
    const ob = has(state.cities[x], 'barracks') ? MIL.barracksMult : 1;
    for (const r of p.regions) {
      if (!adj.has(r.id)) continue;
      const isCap = r.type === 'capital';
      if (isCap && !K.on.conquest && state.n > 2) continue;
      // 穷兵黩武的人：去年把几成兵派出去，今年多半照旧——家里只剩零头，正好抄它后路
      const ag = K.aggr(x);
      const home = ag && state.year - ag.last <= 1 && ag.ratio >= 5 ? 1 - 0.8 * ag.ratio / 10 : 1;
      const def = (p.troops.hi * home * ob + militia(state, r)) * terrainMult(state, r) * MIL.rollHi * 1.3; // 他可能上结界
      let n = 1, nd = 1;
      while (myPow(n) <= def * 1.05 && n <= free) n++;
      if (dragonFree) while (myPow(nd, true) <= def * 1.05 && nd <= free) nd++;
      else nd = n;
      // 残城的首都：拿下就灭国，它的地全归我；缺粮时粮地更值钱（以战养战）
      const weakCity = isCap && owned(state, x).length <= 2;
      const hungry = K.e.food.net < 0 || me.food < 5;
      const gain = isCap ? (weakCity ? 200 : 120) : 10 + regionWorth(K, r) + (hungry ? (TERRAIN[r.type].food || 0) * 3 : 0) + (K.ambition ? 6 : 0);
      const losses = Math.ceil(n * MIL.winAtkLoss * Math.min(1, def / Math.max(1, myPow(n))));
      targets.push({ x, r, n, nd, isCap, gain, losses, stab, val: gain - losses * 4 - (K.pact(x) ? 8 : 0) - stab });
    }
  }
  targets.sort((a, b) => b.val - a.val || K.regRel(a.r) - K.regRel(b.r));
  for (const t0 of targets) {
    if (attacks.length >= MIL.maxAttacks) break;
    const withDragon = dragonFree && t0.nd < t0.n;
    const t = withDragon ? { ...t0, n: t0.nd } : t0;
    if (t.val <= 0) continue;
    // 敌人只是没签和约（还没动过手）：只打稳赢、而且划算的；打过我的：照打
    const hostile = K.mem.foe.includes(t.x) || K.mem.py === t.x || K.conqueror(t.x);
    if (!hostile && !t.isCap && t.n > me.troops * (rich || K.ambition ? 0.8 : 0.5)) continue;
    if (t.stab && (t.n > free || attacks.some((a) => state.regions[a.region].owner !== t.x && K.peace(state.regions[a.region].owner)))) continue; // 背约只打眼下就打得下的，一年只背一家
    if (t.n <= free) { attacks.push({ region: t.r.id, troops: t.n, ...(withDragon ? { dragon: true } : {}) }); free -= t.n; if (withDragon) dragonFree = false; }
    else if (K.mem.py === t.x && !t.isCap && t.n <= me.troops + me.pop * 0.4) wantTroops = Math.max(wantTroops, t.n + 3);
    else if (rich && !t.isCap && (t.r.type === 'spring' || t.r.type === 'dragonfell') && t.n <= me.troops + me.pop * 0.8) wantTroops = Math.max(wantTroops, t.n + 3);
    else if (t.isCap && t.n <= me.troops + me.pop * 0.5) wantTroops = Math.max(wantTroops, t.n + 4); // 明年招得齐才去攒，不和守城的人搞军备竞赛
  }
  return { attacks, wantTroops };
}

// 征伐：武功一统开着、天下太平太久时，主动挑最好打的邻居开战。
// 不再按"对方倾巢 + 最差运气 + 他上结界"去估（那样势均力敌时永远打不起来），而按它兵力区间中值、寻常运气估；
// 去年刚被别人打过的城兵力折损、守军还可能被几路分摊，优先打它；残城首都拿下就灭国，最值钱
function campaignPlan(K, barr, avail, stormOk) {
  const { state, id, me, P } = K;
  if (truceOn(state) || hasGate(state, me) || (K.route === 'arcane' && K.arcaneEta <= 5)) return null;
  const adj = new Set(adjacentTo(state, id));
  const hungry = K.e.food.net < 0 || me.food < 5;
  let best = null, want = 0;
  for (const x of K.others) {
    const stab = K.peace(x) ? betrayCost(K, x) * 0.4 : 0;
    if (stab === Infinity) continue;
    const p = P[x], c = state.cities[x];
    const ob = has(c, 'barracks') ? MIL.barracksMult : 1;
    const bled = K.bled.has(x) ? 0.8 : 1;
    const ward = p.arcane >= SPELLS.ward.level && p.mana.hi >= spellCost(state, 'ward') ? 1.15 : 1;
    const storm = stormOk && ward === 1 ? 0.8 : 1;
    const mid = (p.troops.lo + p.troops.hi) / 2;
    // 众矢之的：别的邻居多半同年也来打它（打过仗的算一路，安分的算三分之一路，各出一半兵）
    let extra = 0;
    if (x === K.focal) {
      const near = new Set(p.regions.flatMap((r) => r.adj));
      for (const y of K.others) if (y !== x && owned(state, y).some((r) => near.has(r.id))) extra += (K.aggrLed[y] ? 1 : 0.35) * 0.5 * P[y].troops.mid * (has(state.cities[y], 'barracks') ? MIL.barracksMult : 1);
    }
    for (const r of p.regions) {
      if (!adj.has(r.id)) continue;
      const isCap = r.type === 'capital';
      const def0 = (mid * bled * storm * ob + militia(state, r)) * terrainMult(state, r) * ward;
      let n = Math.max(3, Math.ceil(def0 * 1.12 / barr) + 1);
      if (extra) for (let k = 0; k < 4; k++) { const share = (n * barr) / (n * barr + extra); n = Math.max(3, Math.ceil(((mid * bled * storm * ob * share + militia(state, r)) * terrainMult(state, r) * ward) * 1.12 / barr) + 1); }
      // 有龙随军：龙顶掉一截守军，龙裔战士一个顶俩
      if (me.dragon && !K.dragonBusy) n = Math.max(3, Math.ceil(Math.max(0, n * barr - DRAGON.join * 0.9) / (barr * kinM(me))) + 1);
      const weakCity = isCap && p.regions.length <= 2;
      const gain = isCap ? (weakCity ? 200 : 90) : 14 + regionWorth(K, r) + (hungry ? (TERRAIN[r.type].food || 0) * 3 : 0);
      const val = gain - n * 0.25 - stab - (K.pact(x) ? 6 : 0) + (K.bled.has(x) ? 8 : 0) + (K.mem.foe.includes(x) ? 6 : 0);
      if (val <= 0) continue;
      if (n > avail) { if (n <= me.troops + me.pop * 0.5) want = Math.max(want, n + Math.ceil(me.troops * 0.2) + 2); continue; }
      if (!best || val > best.val) best = { x, attack: { region: r.id, troops: Math.min(avail, n + 2), ...(me.dragon ? { dragon: true } : {}) }, val, stab, storm: storm < 1 };
    }
  }
  return best ? { ...best, want } : { want };
}

// 背刺：有和约的邻居，手里的兵现在就拿得下它一块地——不废约、不给它一年备战，直接偷袭。
// 背约代价照付（声望、民心、全岛记仇），所以只在划算时干；诡诈、好战、劫掠、投机的更常这么干，谨慎、中庸的很少
function surprisePlan(K, threats, capitalNeed, barr, free) {
  const { state, id, me, P } = K;
  if (state.year < 4 || hasGate(state, me) || (K.route === 'arcane' && K.arcaneEta <= 5)) return null;
  if (capitalNeed > me.troops * 0.8 || threats.length || truceOn(state)) return null;
  const sly = ['cunning', 'warlike', 'raider', 'opportunist'].includes(K.persona) ? 0.5 : K.persona === 'cautious' || K.persona === 'balanced' ? 0.08 : 0.2;
  if (K.R.next() >= sly) return null;
  const adj = new Set(adjacentTo(state, id));
  let best = null;
  for (const x of K.others) {
    if (!K.peace(x)) continue;
    const cost = betrayCost(K, x);
    if (cost === Infinity) continue;
    const p = P[x], c = state.cities[x];
    const ob = has(c, 'barracks') ? MIL.barracksMult : 1;
    const ally = allyOf(state, x), allyHelp = ally && ally !== id ? P[ally]?.troops.hi * 0.5 || 0 : 0;
    for (const r of p.regions) {
      if (!adj.has(r.id) || r.type === 'capital') continue;
      const def = (p.troops.hi * ob + allyHelp + militia(state, r)) * terrainMult(state, r) * MIL.rollHi * 1.15;
      const n = Math.ceil(def / (barr * MIL.rollLo)) + 1;
      if (n > free || n > me.troops * 0.7) continue;
      const val = 10 + regionWorth(K, r) - n * 0.6 - cost - (K.pact(x) ? 6 : 0);
      if (val > 0 && (!best || val > best.val)) best = { region: r.id, troops: n, val };
    }
  }
  return best;
}

// 猎物：挑一个相邻、明显打得过的弱邻。只废互不侵犯（不背约），同盟、有龙的、正在冲星门时都不碰
function preyPlan(K, threats, capitalNeed, barr) {
  const { state, id, me, P } = K;
  const cur = K.mem.py;
  if (cur && (!state.cities[cur]?.alive || !K.others.includes(cur) || K.peace(cur))) K.mem.py = ''; // 废约年底生效；第二年还有和约，说明他求和成了
  if (K.mem.py) {
    // 对方兵力已经追上来了：作罢（和约要等他求和，朕不主动送）
    if (P[K.mem.py].troops.lo > me.troops * 1.1) K.mem.py = '';
    return {};
  }
  if (state.year < 4 || hasGate(state, me) || (K.route === 'arcane' && K.arcaneEta <= 5)) return {};
  if (capitalNeed > me.troops * 0.8 || threats.length) return {};
  if (K.mem.foe.split('').some((x) => K.others.includes(x) && !K.peace(x))) return {}; // 已经有仗在打
  const adj = new Set(adjacentTo(state, id));
  const scores = K.others.map((x) => P[x].score).sort((a, b) => a - b);
  // 废约到动手隔一年：这一年能招多少兵（留一半钱过日子）
  const rc = has(me, 'barracks') ? ECON.recruitGoldBarracks : ECON.recruitGold;
  const army = me.troops + Math.max(0, Math.min(Math.floor(me.gold * 0.5 / rc), Math.floor(me.pop * 0.4)));
  let best = null;
  for (const x of K.others) {
    const t = bound(state, id, x);
    if (!t || t.type !== 'peace') continue;
    const p = P[x], c = state.cities[x];
    if (p.dragon || truceOn(state)) continue;
    const ally = allyOf(state, x);
    const allyHelp = ally && ally !== id ? P[ally]?.troops.hi * 0.5 || 0 : 0;
    const theirs = (p.troops.lo + p.troops.hi) / 2 + allyHelp;
    const weak = theirs <= army * TUNE.preyRatio || (theirs <= army && (p.score <= scores[0] || p.food.hi < 10 || p.stab < 42));
    if (!weak) continue;
    const ob = has(c, 'barracks') ? MIL.barracksMult : 1;
    let gain = 0;
    for (const r of p.regions) {
      if (!adj.has(r.id) || r.type === 'capital') continue;
      const def = (p.troops.hi * ob + allyHelp + militia(state, r)) * terrainMult(state, r) * MIL.rollHi * 1.2;
      const n = Math.ceil(def / (barr * MIL.rollLo));
      if (n <= army * 0.8) gain = Math.max(gain, 10 + regionWorth(K, r) - n * 0.5);
    }
    // 通商还在：打下来少一份通商钱，而且三年内别人都记着
    const val = gain - (K.pact(x) ? 6 : 0) - (K.trusted(x) ? 2 : 0);
    if (val > 8 && (!best || val > best.val)) best = { x, val };
  }
  if (!best) return {};
  K.mem.py = best.x;
  return { cancel: best.x };
}

function memoText(K, out) {
  const { state, me, route } = K;
  const plan = {
    arcane: K.phase === 'pre' ? `星界飞升：法师塔、奥术 1 级、星辰图书馆、奥术 3 级，再攒 ${BUILDINGS.gate.gold} 金 ${BUILDINGS.gate.mana} 法力修星门` : K.phase === 'save' ? `星界飞升：奥术已满，${has(me, 'library') ? '' : '先修星辰图书馆，'}多余法力卖钱，攒金修星门` : `星界飞升：星门已开，进度 ${me.ascension}，法力全数注入`,
    renown: `万邦来朝：冲声望，声望到 ${BUILDINGS.hall.needPrestige} 修朝觐大殿，再冲到 ${WIN.renownMin}`,
    score: '拿分：殖民、奇观、庆典、学院，期末把钱全换成分',
  }[route];
  const eta = route === 'arcane' && Number.isFinite(K.arcaneEta) ? `，预计第 ${state.year + K.arcaneEta} 年飞升` : '';
  const watch = arcaneThreats(K).map((x) => `${state.cities[x].name}星门`);
  const lines = [
    `第${state.year}年 朕：${plan}${eta}。`,
    `金${me.gold} 粮${me.food} 法${me.mana} 兵${me.troops} 研${me.research} 声${me.prestige}。`,
    watch.length ? `提防：${watch.join('、')}。` : '',
    out.cancel?.length ? `已废约：${out.cancel.map((c) => state.cities[c.with].name).join('、')}，明年可破法。` : '',
  ];
  return writeMemo(lines.join(''), K.mem);
}

// —— 远见：规则先拿出一套方案，再试几种改法（税率高低、建不建、招不招兵、学院、庆典、殖民），
// 每种都在"朕眼中的局面"里推演一年（别家的金币、法力、兵力只用区间中值，骰子换成朕自己猜的），
// 用价值网络给推演后的局面打分，挑胜算最高的那套。没有训练好的网络时只用规则。
const LOOK = { samples: 1, margin: 0.02, depth: 0, steps: 1, beam: 2, worlds: 0, oppModel: globalThis.process?.env?.EMP_OPP === '0' ? 0 : 1 };
const RULES_ONLY = new Proxy({}, { get: () => ({ diplomacy, decide: (st, x, c) => decideRules(st, x, { ...c, noLook: true }) }) });
// 对手建模：推演里把"穷兵黩武"的人换成好战模型——照规则过日子，再拿八成五的兵打它最好欺负的邻地（背约照打）
function warlikeDecide(st, x, c) {
  const out = decideRules(st, x, { ...c, noLook: true });
  const me = st.cities[x];
  const barr = has(me, 'barracks') ? MIL.barracksMult : 1;
  const send = Math.floor(me.troops * 0.85);
  let best = null;
  for (const rid of adjacentTo(st, x)) {
    const r = st.regions[rid];
    if (!r.owner || r.owner === x || !st.cities[r.owner].alive) continue;
    const o = st.cities[r.owner];
    const def = (o.troops * (has(o, 'barracks') ? MIL.barracksMult : 1) + militia(st, r)) * terrainMult(st, r) * 1.1;
    if (send * barr * 0.9 > def && (!best || def < best.def)) best = { r, def };
  }
  if (best) { out.attacks = [{ region: best.r.id, troops: send }]; out.cancel = []; }
  return out;
}
function rolloutAgents(warlike) {
  if (!warlike.size) return RULES_ONLY;
  return new Proxy({}, { get: (_, x) => ({ diplomacy, decide: warlike.has(x) ? warlikeDecide : (st, y, c) => decideRules(st, y, { ...c, noLook: true }) }) });
}
// 谁是穷兵黩武的：近两年出过兵、出兵占五成以上（账本 ag），或者去年刚派出过半兵力
function warlikeSet(state, id, prev) {
  const led = readAggr(readMemo(state.cities[id].memo).ag);
  const out = new Set(Object.entries(led).filter(([x, v]) => x !== id && state.year - v.last <= 2 && v.ratio >= 5).map(([x]) => x));
  const sent = {};
  for (const b of prev?.battles || []) if (b.attacker && b.attacker !== id) sent[b.attacker] = (sent[b.attacker] || 0) + b.troops;
  for (const [x, n] of Object.entries(sent)) if (state.cities[x]?.alive && n >= state.cities[x].troops * 0.8) out.add(x);
  return out;
}
export function lookTune(o) { Object.assign(LOOK, o); return LOOK; }
// 信息集采样（思路参考 OpenSpiel 的 IS-MCTS）：对手的金粮法兵只看得到区间，k=0 取区间中点，k>0 在区间里随机取一个"可能的世界"
function belief(state, id, k = 0) {
  const b = cloneGameState(state);
  const R = k ? rng(state.seed, 'belief', state.year, id, k) : null;
  const mid = (v, step) => Math.floor(v / step) * step + (R ? R.int(0, step - 1) : Math.floor((step - 1) / 2));
  for (const x of b.ids) {
    if (x === id) continue;
    const c = b.cities[x];
    c.gold = mid(c.gold, 25); c.food = mid(c.food, 20); c.mana = mid(c.mana, 10); c.troops = mid(c.troops, 10);
    c.research = Math.max(ARCANE[arcaneLevel(c)] || 0, 0);
    c.memo = '';
  }
  return b;
}
function variants(base, state, id) {
  const me = state.cities[id];
  const out = [base];
  const with_ = (patch) => { const v = { ...base, ...patch }; for (const k of Object.keys(v)) if (v[k] === undefined) delete v[k]; out.push(v); };
  const ti = TAX_ORDER.indexOf(base.tax || me.tax);
  if (ti > 0) with_({ tax: TAX_ORDER[ti - 1] });
  if (ti >= 0 && ti < TAX_ORDER.length - 1) with_({ tax: TAX_ORDER[ti + 1] });
  if (base.build) with_({ build: undefined });
  if (base.recruit) with_({ recruit: undefined });
  else with_({ recruit: Math.max(2, Math.floor(me.pop * 0.3)) });
  if (base.academy_bid) with_({ academy_bid: undefined });
  else if (me.gold > 60) with_({ academy_bid: 20 });
  with_({ festival: !base.festival || undefined });
  if (base.claims?.length) with_({ claims: undefined });
  if (base.attacks?.length) with_({ attacks: undefined });
  // —— 第四轮加的改法：法术、条约、建造、出价 ——
  const L = arcaneLevel(me);
  const spells = base.spells || [];
  const hasSpell = (sp) => spells.some((x) => x.spell === sp);
  const withSpells = (list) => with_({ spells: list.length ? list : undefined });
  if (hasSpell('ward')) withSpells(spells.filter((x) => x.spell !== 'ward'));
  else if (L >= 1 && me.mana >= spellCost(state, 'ward')) withSpells([...spells, { spell: 'ward' }].slice(0, 2));
  if (hasSpell('bless')) withSpells(spells.filter((x) => x.spell !== 'bless'));
  else if (me.mana >= spellCost(state, 'bless')) withSpells([...spells, { spell: 'bless' }].slice(0, 2));
  // 破法：对每个开了星门、和朕没和约的对手试一试；也试试取消规则想念的破法
  if (hasSpell('dispel')) withSpells(spells.filter((x) => x.spell !== 'dispel'));
  if (L >= 2 && me.mana >= spellCost(state, 'dispel') && !truceOn(state)) {
    for (const x of alive(state)) {
      if (x === id || !hasGate(state, state.cities[x])) continue; // 有和约也试：背约的代价交给推演和价值网络判断
      withSpells([...spells.filter((s) => s.spell !== 'dispel'), { spell: 'dispel', target: x }].slice(-2));
    }
  }
  // 研究：法力全投 / 一点不投（存着下一年用）
  if (base.research) with_({ research: undefined });
  else if (me.mana > 0) with_({ research: me.mana - spells.reduce((n, x) => n + spellCost(state, x.spell), 0) || undefined });
  // 条约：撤回规则想废的约 / 废掉和领跑者的互不侵犯
  if (base.cancel?.length) with_({ cancel: undefined });
  const lead = alive(state).filter((x) => x !== id).sort((a, b) => (state.cities[b].ascension || 0) - (state.cities[a].ascension || 0) || state.cities[b].score - state.cities[a].score)[0];
  const t = lead && bound(state, id, lead);
  if (t && t.type === 'peace' && !(base.cancel || []).some((c) => c.with === lead)) with_({ cancel: [...(base.cancel || []), { type: 'peace', with: lead }] });
  // 建造：换成别的能建的
  const tried = new Set([base.build]);
  for (const bld of ['granary', 'market', 'barracks', 'walls', 'tower', 'library', 'gate', 'harbor', 'colossus', 'arena'].filter((b) => b !== 'gate' || victoryOn(state, 'arcane'))) {
    if (tried.size > 4) break;
    const d = BUILDINGS[bld];
    if (!d || has(me, bld) || tried.has(bld) || me.gold < d.gold || me.mana < (d.mana || 0)) continue;
    tried.add(bld);
    with_({ build: bld });
  }
  // 出价加码：殖民 +6、学院 +12
  if (base.claims?.length) with_({ claims: base.claims.map((c) => ({ ...c, bid: c.bid + 6 })) });
  if (base.academy_bid) with_({ academy_bid: base.academy_bid + 12 });
  // 巨龙：守巢 / 烧兵最多的两个邻居
  if (me.dragon) {
    if (base.dragon !== 'home') with_({ dragon: 'home' });
    if (!truceOn(state)) for (const x of alive(state).filter((y) => y !== id && !state.cities[y].dragon && !bound(state, id, y)).sort((a, b) => state.cities[b].score - state.cities[a].score).slice(0, 2)) {
      if (base.dragon?.burn !== x) with_({ dragon: { burn: x } });
    }
  }
  // 税率跳两档、招兵加倍
  if (base.recruit) with_({ recruit: base.recruit * 2 });
  return out;
}
function decide(state, id, ctx = {}) {
  markReadOnly(state);
  const base = decideRules(state, id, ctx);
  if (ctx.noLook || !hasNet() || state.over) return base;
  const offers = ctx.offers || [];
  const warlike = LOOK.oppModel ? warlikeSet(state, id, ctx.prev) : new Set();
  const agents = rolloutAgents(warlike);
  const worlds = [];
  for (let k = 0; k < LOOK.samples; k++) {
    const b = LOOK.worlds ? belief(state, id, k) : (worlds[0]?.b || belief(state, id));
    markReadOnly(b);
    const opp = {};
    if (LOOK.worlds || !k) for (const x of alive(b)) {
      if (x === id) continue;
      const octx = { phase: 'decision', prev: ctx.prev, offers, noLook: true, sim: true };
      opp[x] = validateDecision(b, x, warlike.has(x) ? warlikeDecide(b, x, octx) : decideRules(b, x, octx), offers).value;
    }
    worlds.push({ b, opp: LOOK.worlds || !k ? opp : worlds[0].opp });
  }
  const evalDeep = (cand) => {
    if (LOOK.depth <= 0) return cand.v1;
    let sc = 0;
    for (let k = 0; k < LOOK.samples; k++) {
      let st = cand.rs[k].state, prev = cand.rs[k].record;
      for (let d = 0; d < LOOK.depth && !st.over; d++) { const q = playYear(st, agents, prev, { sim: true }); st = q.state; prev = q.record; markReadOnly(st); }
      sc += value(st, id);
    }
    return sc / LOOK.samples;
  };
  const pickBest = (list, seenKeys) => {
    const cands = [];
    for (const v of list) {
      const chk = validateDecision(state, id, v, offers);
      if (chk.rejects.length && v !== base) continue;
      const key = JSON.stringify(chk.value);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const rs = [];
      let v1 = 0;
      for (let k = 0; k < LOOK.samples; k++) {
        const { b, opp } = worlds[k];
        const s = { ...b, seed: `${b.seed}|朕猜${k}` };
        const r = resolveYear(s, { offers, decisions: { ...opp, [id]: chk.value }, sim: LOOK.depth <= 0 });
        markReadOnly(r.state);
        if (LOOK.depth > 0) rs.push(r);
        v1 += value(r.state, id);
      }
      cands.push({ v, key, rs, v1: v1 / LOOK.samples });
    }
    if (!cands.length) return null;
    // 两阶段筛选：先用 1 年结算 + 价值网络初筛，只对 base + 最有希望的前 beam 个方案做多回合深推演
    let finalists = cands;
    if (LOOK.depth > 0 && LOOK.beam > 0 && cands.length > LOOK.beam + 1) {
      const head = cands[0].v === base ? [cands[0]] : [];
      const rest = (head.length ? cands.slice(1) : cands).sort((a, b) => b.v1 - a.v1).slice(0, LOOK.beam);
      finalists = [...head, ...rest];
    }
    let best = null;
    for (const c of finalists) {
      const sc = evalDeep(c);
      if (!best || sc > best.sc + (best.v === base ? LOOK.margin : 0)) best = { v: c.v, sc };
    }
    return best;
  };
  const seenKeys = new Set();
  let best = pickBest(variants(base, state, id), seenKeys) || { v: base, sc: 0 };
  // 第二步：在选中的改法上再叠一步（贪心），比如"加税 + 不建造"
  for (let step = 1; step < LOOK.steps && best.v !== base; step++) {
    const from = best;
    const next = pickBest(variants(from.v, state, id).slice(1), seenKeys);
    if (next && next.sc > best.sc + LOOK.margin / 2) best = next;
    if (best === from) break;
  }
  if (process.env.LDBG) console.error('look', state.year, id, best.v === base ? 'base' : JSON.stringify(Object.fromEntries(Object.entries(best.v).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(base[k])))), best.sc.toFixed(3));
  return best.v;
}

export const emperor = { diplomacy, decide };
