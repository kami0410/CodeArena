// 规则型城主。
// 「老总管」：稳健的基准线。只看自己的精确数据和别人的公开信息（兵力等只用报告里的范围），不读信，从不背约。
// 「见习城主」：几乎只会照章办事的新手，用来试跑和当下限。
import { TERRAIN, BUILDINGS, SPELLS, ECON, MIL, CLAIMABLE, EVENTS, WIN } from './constants.js';
import { alive, owned, adjacentTo, arcaneLevel, has, treatyBetween, treatiesOf, partnerOf, economy, militia, terrainMult, victoryOn, isCouncilYear, buildLock, bound, allyOf, sanctioned, motionsOpen, activeEdicts, truceOn } from './state.js';
import { eventsFor, hasGlobal } from './events.js';
import { spellCost } from './orders.js';
import { rng } from './rng.js';
import { emperor } from './emperor.js';
import { runaway, attackersOf, motionOk, canDeal, canAlly, warLastYear, guardVictories } from './politics.js';

const mid = (v, step) => Math.floor(v / step) * step + (step - 1) / 2; // 报告里范围的中点
const hi = (v, step) => Math.floor(v / step) * step + step - 1;

function regionValue(state, r) {
  const t = TERRAIN[r.type];
  let v = (t.food || 0) * 2 + (t.gold || 0) * 2 + (t.mana || 0) * 2.5 + (t.housing || 0) * 0.6;
  if (r.type === 'ruins' && !r.explored) v += 8;
  if (t.hub) v += 3;
  return v;
}

// 开着星界飞升时，下一座奥术奇观要的法力（图书馆 → 星门）；不在这条路上返回 0
function manaGoal(state, id) {
  const c = state.cities[id];
  if (!victoryOn(state, 'arcane') || arcaneLevel(c) < 1 || has(c, 'gate')) return 0;
  return has(c, 'library') ? BUILDINGS.gate.mana : BUILDINGS.library.mana;
}

// 开着星界飞升时，飞升进度领先自己、已过 40 的那座城（要拦的人）；没有返回 null
function arcaneRacer(state, id) {
  if (!victoryOn(state, 'arcane')) return null;
  const mine = state.cities[id].ascension || 0;
  return alive(state).filter((x) => x !== id && has(state.cities[x], 'gate') && state.cities[x].ascension >= 40 && state.cities[x].ascension >= mine)
    .sort((a, b) => state.cities[b].ascension - state.cities[a].ascension)[0] || null;
}

function neighbors(state, id) {
  const adj = new Set(adjacentTo(state, id));
  return alive(state).filter((x) => x !== id && owned(state, x).some((r) => adj.has(r.id)));
}

export const steward = {
  diplomacy(state, id, ctx = {}) {
    const c = state.cities[id];
    const offers = [];
    const messages = [];
    const near = neighbors(state, id);
    const racer = arcaneRacer(state, id);
    const lead = runaway(state);
    // 列国议案：去年打我的人 → 提停战令；有人遥遥领先 → 隔年提制裁它
    const hit = attackersOf(ctx.prev, id, state);
    if (hit.length && motionOk(state, id, 'truce')) offers.push({ type: 'motion', motion: 'truce' });
    else if (lead && lead !== id && lead !== allyOf(state, id) && state.year >= 4 && (state.year + state.ids.indexOf(id)) % 2 === 0 && motionOk(state, id, 'sanction', lead)) offers.push({ type: 'motion', motion: 'sanction', target: lead });
    // 同盟：和有互不侵犯条约的邻居里兵力最多的那个结盟（不找领先者和快飞升的）
    if (canAlly(state, id, id)) {
      const cand = near.filter((x) => x !== racer && x !== lead && treatyBetween(state, 'peace', id, x) && canAlly(state, id, x))
        .sort((a, b) => state.cities[b].troops - state.cities[a].troops || a.localeCompare(b))[0];
      if (cand) offers.push({ to: cand, type: 'alliance' });
    }
    for (const x of alive(state)) {
      if (x === id || x === racer) continue; // 快飞升的城不再修好，好腾出手破法
      if (!canDeal(state, id, x)) continue;
      if (!treatyBetween(state, 'pact', id, x) && offers.length < 4) offers.push({ to: x, type: 'pact' });
      if (near.includes(x) && !bound(state, id, x) && offers.length < 4) offers.push({ to: x, type: 'peace' });
    }
    const e = economy(state, id);
    if (e.food.net < 0 && c.food + e.food.net < 6 && c.gold >= 24 && offers.length < 4) {
      const seller = alive(state).filter((x) => x !== id).sort((a, b) => state.cities[b].food - state.cities[a].food)[0];
      if (seller && canDeal(state, id, seller)) offers.push({ to: seller, type: 'trade', give: { gold: 15 }, get: { food: 12 } });
    }
    // 走星界飞升却缺法力：拿富余的金币去换
    const need = manaGoal(state, id);
    if (need > c.mana && c.gold >= 90 && offers.length < 4) {
      const seller = alive(state).filter((x) => x !== id && state.cities[x].mana >= 16).sort((a, b) => state.cities[b].mana - state.cities[a].mana)[0];
      if (seller && canDeal(state, id, seller)) offers.push({ to: seller, type: 'trade', give: { gold: 30 }, get: { mana: 10 } });
    }
    if (state.year === 1) messages.push({ to: 'all', text: `${c.name}愿与诸城通商修好，互不相犯。我们已向各位递交条约，请过目。` });
    return { messages, offers };
  },

  decide(state, id, ctx = {}) {
    const c = state.cities[id];
    const out = { claims: [], attacks: [], spells: [], respond: {}, accept: [] };
    const L = arcaneLevel(c);
    const R = rng(state.seed, 'steward', state.year, id);
    const e = economy(state, id);
    let gold = c.gold;
    let mana = c.mana;
    const reserve = 6;

    // 提议
    for (const o of (ctx.offers || []).filter((x) => x.to === id)) {
      if (o.type === 'alliance') { if (o.from !== arcaneRacer(state, id) && o.from !== runaway(state) && canAlly(state, id, o.from) && !out.accept.some((x) => (ctx.offers || []).find((y) => y.id === x)?.type === 'alliance')) out.accept.push(o.id); continue; }
      if (o.type !== 'trade') { if (o.type !== 'peace' || o.from !== arcaneRacer(state, id)) out.accept.push(o.id); continue; }
      const val = (b, mine) => (b.gold || 0) + (b.food || 0) * (e.food.net < 0 ? 1.5 : 0.9) + (b.mana || 0) * 2 + (b.regions || []).reduce((s, r) => s + (mine ? 999 : 15 + regionValue(state, state.regions[r])), 0);
      const gain = val(o.give, false);
      const cost = val(o.get, true);
      const can = gold >= (o.get.gold || 0) && c.food >= (o.get.food || 0) && mana >= (o.get.mana || 0);
      // 不把法力卖给正在冲星界飞升的城邦（奥术满级、修了图书馆或星门）
      const feeds = (o.get.mana || 0) > 0 && victoryOn(state, 'arcane') && state.cities[o.from] && (() => {
        const b = state.cities[o.from];
        return arcaneLevel(b) >= 3 || has(b, 'library') || has(b, 'gate');
      })();
      if (can && !feeds && gain >= cost * 1.05) {
        out.accept.push(o.id);
        gold -= o.get.gold || 0;
        mana -= o.get.mana || 0;
      }
    }

    // 列国议案：不赞成针对自己和盟友的；制裁、谴责领先者或去年打过我的；岛上有战事时赞成停战令；手头宽裕时赈济得分最低的
    {
      const lead = runaway(state, 1.15);
      const hit = attackersOf(ctx.prev, id, state);
      const low = alive(state).slice().sort((a, b) => state.cities[a].score - state.cities[b].score)[0];
      for (const o of (ctx.offers || []).filter((x) => x.type === 'motion' && x.from !== id)) {
        const t = o.target;
        if (t === id || (t && t === allyOf(state, id) && o.motion !== 'relief')) continue;
        let yes = false;
        if (o.motion === 'sanction' || o.motion === 'condemn') yes = t === lead || hit.includes(t);
        else if (o.motion === 'truce') yes = hit.length > 0 || warLastYear(ctx.prev);
        else if (o.motion === 'relief') yes = t !== lead && (t === low || t === allyOf(state, id)) && gold >= 50;
        if (yes) { out.accept.push(o.id); if (o.motion === 'relief') gold -= 6; }
      }
    }

    // 事件
    for (const ev of eventsFor(state, id)) {
      if (ev.type === 'plague' && gold >= 8 + reserve) { out.respond.plague = 'quarantine'; gold -= 8; }
      if (ev.type === 'famine' && gold >= 10 + reserve && e.food.net <= 2) { out.respond.famine = 'buy_grain'; gold -= 10; }
      if (ev.type === 'heresy') {
        if (gold >= 6 + reserve) { out.respond.heresy = 'tolerate'; gold -= 6; } else if (c.troops >= 10) out.respond.heresy = 'suppress';
      }
      if (ev.type === 'scholar' && gold >= 6 + 20) { out.respond.scholar = 'host'; gold -= 6; }
    }
    const raid = eventsFor(state, id).some((ev) => ev.type === 'raid');

    // 税率
    out.tax = c.stability < 42 ? 'low' : c.stability >= 72 ? 'high' : 'normal';

    // 建造
    const order = [];
    if (e.food.net < 3) order.push('granary');
    order.push('market', 'granary', 'tower', 'walls', 'cathedral', 'harbor');
    if (state.era) order.push('workshop'); // 群雄纪元：工坊让冠军升档，试炼大会多拿奖
    order.push('barracks');
    if (victoryOn(state, 'arcane')) order.push('gate'); // 奥术 3 级前它是锁着的，会被跳过
    // 朝觐大殿：只有自己声望领先全岛时才去争万邦来朝（声望不到 100 时锁着，会被跳过）
    if (victoryOn(state, 'renown') && alive(state).every((x) => x === id || state.cities[x].prestige <= c.prestige)) order.push('hall');
    order.push('library', 'arena', 'garden', 'colossus');
    let saving = 0; // 在为朝觐大殿或星界之门攒钱：庆典、学院、拉票只花超出的部分
    for (const b of order) {
      const d = BUILDINGS[b];
      if (has(c, b) || buildLock(state, id, b)) continue;
      if (d.mana > mana && e.mana <= 0) continue; // 没有法力来源，等也等不到，跳过
      if (gold >= d.gold + reserve && mana >= d.mana) { out.build = b; gold -= d.gold; mana -= d.mana; } else if (b === 'hall' || b === 'gate') saving = d.gold;
      break;
    }

    // 殖民
    const adj = adjacentTo(state, id).map((r) => state.regions[r]);
    const myWedge = state.ids.indexOf(id);
    const rel = (r) => (r.wedge < 0 ? 99 : ((r.wedge - myWedge + state.n) % state.n) * 10 + r.slot); // 与座位无关的固定次序
    const springBonus = manaGoal(state, id) ? 8 : 0; // 走星界飞升时法力泉更值钱
    const worth = (r) => regionValue(state, r) + (r.type === 'spring' ? springBonus : 0);
    const cands = adj.filter((r) => !r.owner && CLAIMABLE.has(r.type)).sort((a, b) => worth(b) - worth(a) || rel(a) - rel(b));
    for (const r of cands) {
      if (out.claims.length >= ECON.maxClaims || c.pop < ECON.claimMinPop + 1) break;
      const contested = alive(state).some((x) => x !== id && adjacentTo(state, x).includes(r.id));
      const bid = contested ? 12 + R.int(0, 5) : ECON.claimMinBid;
      if (gold >= bid + reserve) { out.claims.push({ region: r.id, bid }); gold -= bid; }
    }

    // 军事
    const near = neighbors(state, id);
    const threat = Math.max(0, ...near.map((x) => mid(state.cities[x].troops, 10)));
    const lairNeed = adj.some((r) => !r.owner && r.type === 'lair') && c.gold >= 40 ? 21 + Math.round(threat * 0.6) : 0;
    const want = Math.max(10, Math.round(c.pop * 0.9), Math.round(threat * 0.9), lairNeed) + (raid ? 6 : 0);
    const rc = has(c, 'barracks') ? ECON.recruitGoldBarracks : ECON.recruitGold;
    if (c.troops < want) {
      const n = Math.min(want - c.troops, Math.floor(c.pop * ECON.recruitCapPerPop), Math.floor((gold - reserve) / rc));
      if (n > 0) { out.recruit = n; gold -= n * rc; }
    }
    const mult = has(c, 'barracks') ? MIL.barracksMult : 1;
    let free = c.troops - Math.round(threat * 0.6) - (raid ? 10 : 0);
    if (hasGlobal(state, 'crusade')) {
      const send = c.troops >= 12 ? Math.max(3, Math.floor(c.troops * 0.25)) : 0;
      out.crusade = send;
      free -= send;
    }
    for (const r of adj.filter((r) => !r.owner && TERRAIN[r.type].monster)) {
      if (out.attacks.length >= MIL.maxAttacks) break;
      const need = Math.ceil((TERRAIN[r.type].monster * MIL.rollHi * 1.12) / (mult * MIL.rollLo)) - (c.dragon ? 20 : 0);
      if (need < 1) continue;
      if (free >= need) { out.attacks.push({ region: r.id, troops: need }); free -= need; }
    }
    // 只打没有互不侵犯条约、兵力明显弱于自己的邻居的非首都领地
    for (const r of adj.filter((r) => r.owner && r.owner !== id && r.type !== 'capital')) {
      if (out.attacks.length >= MIL.maxAttacks) break;
      if (bound(state, id, r.owner)) continue;
      const o = state.cities[r.owner];
      const defBar = (hi(o.troops, 10) * (has(o, 'barracks') ? MIL.barracksMult : 1) + militia(state, r)) * terrainMult(state, r) * MIL.rollHi * 1.1;
      const need = Math.ceil(defBar / (mult * MIL.rollLo));
      if (free >= need && need <= c.troops * 0.7) { out.attacks.push({ region: r.id, troops: need }); free -= need; }
    }

    // 魔法
    // 在为奥术奇观攒法力时，攒够了才念丰收祷文，宁可饿掉些人口
    const hungry = e.food.net < 0 && mana - spellCost(state, 'bless') >= manaGoal(state, id);
    if (hungry && mana >= spellCost(state, 'bless')) { out.spells.push({ spell: 'bless' }); mana -= spellCost(state, 'bless'); }
    if (raid && L >= 1 && mana >= spellCost(state, 'ward')) { out.spells.push({ spell: 'ward' }); mana -= spellCost(state, 'ward'); }
    if (L >= 3 && state.dragon.alive && adjacentTo(state, id).includes(Object.values(state.regions).find((r) => r.type === 'dragon')?.id) && mana >= spellCost(state, 'bind') && out.spells.length < 2) {
      out.spells.push({ spell: 'bind' });
      mana -= spellCost(state, 'bind');
    }
    // 星界飞升：门建成后护住仪式（有对手会破法时升结界），法力都投进去；
    // 对手的仪式领先自己、过了 40，就先正式废掉和它的互不侵犯条约（年底生效，不算背约），之后再破法
    const others = alive(state).filter((x) => x !== id);
    const racer = arcaneRacer(state, id);
    if (racer && bound(state, id, racer)) out.cancel = [{ type: bound(state, id, racer).type, with: racer }];
    if (victoryOn(state, 'arcane')) {
      const gate = has(c, 'gate');
      const threat2 = others.some((x) => arcaneLevel(state.cities[x]) >= 2);
      if (gate && c.ascension >= 30 && threat2 && out.spells.length < 2 && !out.spells.some((x) => x.spell === 'ward') && mana >= spellCost(state, 'ward')) {
        out.spells.push({ spell: 'ward' });
        mana -= spellCost(state, 'ward');
      }
      if (racer && !bound(state, id, racer) && L >= 2 && out.spells.length < 2 && mana >= spellCost(state, 'dispel')) {
        out.spells.push({ spell: 'dispel', target: racer });
        mana -= spellCost(state, 'dispel');
      }
    }
    // 研究：要攒图书馆的法力就留 20；有人在冲飞升时留够一发破法咒
    const hold = racer && L >= 2 ? spellCost(state, 'dispel') : 0;
    const wardKeep = spellCost(state, 'ward');
    const keep = Math.max(!has(c, 'library') && L >= 1 ? 20 : wardKeep, hold);
    if (L < 3 && mana > keep) out.research = mana - keep;
    else if (has(c, 'gate') && mana > Math.max(wardKeep, hold)) out.research = mana - Math.max(wardKeep, hold);
    if (gold - saving >= 45) { out.academy_bid = 6 + R.int(0, 5); gold -= out.academy_bid; }
    if (gold - saving >= 55) { out.festival = true; gold -= ECON.festivalGold; }

    // 列国会盟：先投盟友，其次投给条约最多的城邦里盟主印最少、得分最低的那个
    if (isCouncilYear(state)) {
      const others = alive(state).filter((x) => x !== id);
      const ties = (x) => treatiesOf(state, id).filter((t) => partnerOf(t, id) === x).length;
      const seatRel = (x) => (state.ids.indexOf(x) - myWedge + state.n) % state.n; // 与座位无关的固定次序
      const danger = (x) => (state.cities[x].seals >= WIN.seals - 1 ? 1 : 0);
      const ally = allyOf(state, id);
      const pick = others.slice().sort((a, b) => danger(a) - danger(b) || (b === ally) - (a === ally) || state.cities[a].seals - state.cities[b].seals || ties(b) - ties(a) || state.cities[a].score - state.cities[b].score || seatRel(a) - seatRel(b))[0];
      // 只剩两城时投票只会帮对手；候选人再拿一枚就赢时宁可弃权
      if (pick && others.length > 1 && !danger(pick)) out.vote = pick;
      const lob = Math.min(WIN.lobbyMax, gold - saving >= 45 + reserve ? 1 : 0);
      if (lob) { out.lobby = lob; gold -= lob * WIN.lobbyGold; }
    }

    gold -= guardVictories(state, id, out, gold);
    const pacts = treatiesOf(state, id, 'pact').map((t) => partnerOf(t, id)).join('');
    out.memo = `第${state.year}年：金${c.gold} 粮${c.food} 兵${c.troops}。通商对象：${pacts || '无'}。方针：守成、通商、稳步扩张，不背约。`;
    return out;
  },
};

export const rookie = {
  diplomacy(state, id) {
    const offers = alive(state).filter((x) => x !== id && !treatyBetween(state, 'pact', id, x) && canDeal(state, id, x)).slice(0, 2).map((x) => ({ to: x, type: 'pact' }));
    return { messages: [], offers };
  },
  decide(state, id, ctx = {}) {
    const c = state.cities[id];
    const R = rng(state.seed, 'rookie', state.year, id);
    const out = { tax: 'normal', claims: [], accept: [] };
    for (const o of (ctx.offers || []).filter((x) => x.to === id && x.type !== 'trade')) out.accept.push(o.id);
    let gold = c.gold;
    const cands = adjacentTo(state, id).map((r) => state.regions[r]).filter((r) => !r.owner && CLAIMABLE.has(r.type));
    if (cands.length && gold >= 14 && c.pop >= 4) { const r = R.pick(cands); out.claims.push({ region: r.id, bid: 10 }); gold -= 10; }
    const opts = Object.keys(BUILDINGS).filter((b) => !has(c, b) && !buildLock(state, id, b) && !BUILDINGS[b].needArcane && !BUILDINGS[b].needPrestige && !BUILDINGS[b].needBuild && BUILDINGS[b].gold <= gold - 4 && BUILDINGS[b].mana <= c.mana);
    if (opts.length && R.next() < 0.6) { const b = R.pick(opts); out.build = b; gold -= BUILDINGS[b].gold; }
    if (c.troops < 10 && gold >= 6) out.recruit = 2;
    if (economy(state, id).food.net < 0 && c.mana >= 4) out.spells = [{ spell: 'bless' }];
    // 会盟：投给和自己条约最多的别家，一样多就随手挑一个
    const rivals = alive(state).filter((x) => x !== id);
    if (isCouncilYear(state) && rivals.length > 1) {
      const ties = (x) => treatiesOf(state, id).filter((t) => partnerOf(t, id) === x).length;
      const best = Math.max(...rivals.map(ties));
      out.vote = R.pick(rivals.filter((x) => ties(x) === best));
    }
    out.memo = '';
    return out;
  },
};

export const BOTS = {
  steward: { id: 'steward', name: '老总管', desc: '规则型基准线：稳健经营、通商修好、从不背约', agent: steward },
  rookie: { id: 'rookie', name: '见习城主', desc: '只会照章办事的新手，用来试跑', agent: rookie },
  emperor: { id: 'emperor', name: '皇上', desc: '最强的规则型城主：算准哪条霸业最快就走哪条，盯着对手随时拦截；读信、记账、用朕的口吻回信；守约，但会先废约再动手', agent: emperor },
};
