// 一年的同时结算。输入是校验过的指令，输出新状态和这一年的编年史。确定性：同样的状态和指令一定得到同样的结果。
import { rng } from './rng.js';
import { BUILDINGS, SPELLS, SPELL_ORDER, TERRAIN, EVENTS, EVENT_FX, ECON, MIL, MONSTER_REWARD, BIND_PRESTIGE, DRAGON, TAX, WIN, VICTORIES, ENDLESS_SAFETY, STALEMATE, ALLY, MOTIONS, RESOLVE, FAITH } from './constants.js';
import {
  alive, owned, adjacentTo, arcaneLevel, has, treatyBetween, militia, terrainMult, economy, growthFrom,
  migrantShares, scoreOf, round1, clamp, housing, gainResearch, isCouncilYear, renownMet, victoryOn,
  allyOf, allied, sanctioned, truceOn, motionsOpen, faithOf, dominantCreed, faithMet, tradeMet,
  cloneGameState,
} from './state.js';
import { eventsFor, hasGlobal, extendEvents } from './events.js';
import { emptyOrders, spellCost } from './orders.js';
import { DUEL, ERA, CHAMP_NAME, duelKey, duelModeName, estimateDuel, champOf, tourneyPlan, scoreTourney } from './duel.js';

const pairKey = (a, b) => (a < b ? `${a}${b}` : `${b}${a}`);
// 「甲和乙」「甲、乙和丙」
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join('、')}和${xs[xs.length - 1]}`);
const TREATY_NAME = { pact: '通商条约', peace: '互不侵犯条约', alliance: '同盟' };

export function resolveYear(prev, { offers = [], decisions = {}, rejects = {}, duels = {}, tourney = null, sim = false } = {}) {
  const state = cloneGameState(prev);
  const Y = state.year;
  const owners0 = Object.values(state.regions).map((r) => r.owner || '').join(',');
  // 旧存档里没有霸业相关的字段
  state.council ||= [];
  state.edicts ||= [];
  state.motions ||= [];
  for (const c of Object.values(state.cities)) { c.ascension ??= 0; c.seals ??= 0; c.renown ??= 0; c.dragonkin ??= 0; }
  const chron = [];
  const battles = [];
  const fb = Object.fromEntries(state.ids.map((id) => [id, [...(rejects[id] || [])]]));
  const add = sim ? () => {} : (kind, text, cities = [], extra = {}) => chron.push({ kind, text, cities, ...extra });
  const C = (id) => state.cities[id];
  const nm = (id) => C(id).name;
  const rn = (rid) => `${state.regions[rid].name}`;
  const live = alive(state);
  const ord = (id) => decisions[id] || emptyOrders();
  const stabDelta = Object.fromEntries(live.map((id) => [id, 0]));
  const foodMod = Object.fromEntries(live.map((id) => [id, 1]));
  const startAdj = Object.fromEntries(live.map((id) => [id, new Set(adjacentTo(prev, id))]));
  const startOwned = Object.fromEntries(live.map((id) => [id, owned(prev, id).map((r) => r.id)]));
  const startPeace = new Set(state.treaties.filter((t) => t.type === 'peace' || t.type === 'alliance').map((t) => pairKey(t.a, t.b)));
  const startAlly = new Set(state.treaties.filter((t) => t.type === 'alliance').map((t) => pairKey(t.a, t.b)));
  const truce = truceOn(state);
  const betrayed = new Set();
  const hostile = new Set(); // 今年互相动过手的城邦对
  const recruits = {}, crusade = {}, welcome = {}, responded = {}, lobby = {};
  const ascStart = Object.fromEntries(live.map((id) => [id, C(id).ascension || 0]));
  const escrow = [], academy = [], cast = [], preach = [];
  const purge = new Set();

  const betray = (a, b, how) => {
    const k = pairKey(a, b);
    if (!startPeace.has(k) || betrayed.has(`${a}>${b}`)) return;
    betrayed.add(`${a}>${b}`);
    const ally = startAlly.has(k);
    const mult = ally ? ALLY.betrayMult : 1;
    C(a).prestige += MIL.betrayPrestige * mult;
    stabDelta[a] += MIL.betrayStab * mult;
    let seal = '';
    if (C(a).seals > 0) { C(a).seals -= 1; seal = `，并失去一枚盟主印（还剩 ${C(a).seals} 枚）`; }
    add('betray', `${ally ? '背盟！' : '背约！'}${nm(a)}撕毁了与${nm(b)}的${ally ? '同盟' : '互不侵犯条约'}（${how}）。${nm(a)}声望 ${MIL.betrayPrestige * mult}，民心 ${MIL.betrayStab * mult}${seal}。`, [a, b], { ally });
  };

  const explore = (rid, id) => {
    const reg = state.regions[rid];
    if (reg.type !== 'ruins' || reg.explored) return;
    reg.explored = true;
    const r = state.ruins;
    const c = C(id);
    const got = [];
    if (r.gold) { c.gold += r.gold; got.push(`金币 +${r.gold}`); }
    if (r.mana) { c.mana += r.mana; got.push(`法力 +${r.mana}`); }
    if (r.research) { gainResearch(c, r.research); got.push(`研究 +${r.research}`); }
    if (r.prestige) { c.prestige += r.prestige; got.push(`声望 +${r.prestige}`); }
    add('ruins', `${nm(id)}在${reg.name}${r.text}（${got.join('，')}）。`, [id], { region: rid });
  };

  const transfer = (rid, to, how) => {
    const reg = state.regions[rid];
    reg.owner = to;
    reg.acquired = Y;
    if (to) explore(rid, to);
  };

  // 0. 税率
  for (const id of live) if (ord(id).tax) C(id).tax = ord(id).tax;

  // 1. 条约与交易
  const cancelAtEnd = [];
  for (const id of live) {
    for (const x of ord(id).cancel) {
      const t = treatyBetween(state, x.type, id, x.with);
      if (t && !cancelAtEnd.includes(t)) {
        cancelAtEnd.push(t);
        add('treaty', `${nm(id)}宣布废除与${nm(x.with)}的${TREATY_NAME[x.type]}，年底生效。`, [id, x.with]);
      }
    }
  }
  const accepted = [];
  for (const id of live) for (const oid of ord(id).accept) {
    const o = offers.find((x) => x.id === oid && x.to === id);
    if (o && !accepted.includes(o)) accepted.push(o);
  }
  accepted.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const trades = [];
  for (const o of accepted) {
    const a = C(o.from), b = C(o.to);
    if (!a.alive || !b.alive) continue;
    if (o.type === 'motion') continue;
    if (sanctioned(state, o.from) || sanctioned(state, o.to)) {
      const msg = `提议 ${o.id}（${nm(o.from)} ↔ ${nm(o.to)}）没能生效：有一方正受列国制裁`;
      fb[o.from].push(msg); fb[o.to].push(msg);
      continue;
    }
    if (o.type === 'pact' || o.type === 'peace' || o.type === 'alliance') {
      if (o.type === 'alliance' && !treatyBetween(state, 'alliance', o.from, o.to) && (allyOf(state, o.from) || allyOf(state, o.to))) {
        const msg = `同盟提议 ${o.id}（${nm(o.from)} ↔ ${nm(o.to)}）没能生效：有一方今年已经和别人结盟了`;
        fb[o.from].push(msg); fb[o.to].push(msg);
        continue;
      }
      if (!treatyBetween(state, o.type, o.from, o.to)) {
        state.treaties.push({ type: o.type, a: o.from, b: o.to, since: Y });
        add('treaty', o.type === 'alliance'
          ? `${nm(o.from)}与${nm(o.to)}歃血为盟！此后一方遭第三国进攻，另一方将派兵助守；两城同年进攻同一个敌人，战力 ×${ALLY.jointMult}。`
          : `${nm(o.from)}与${nm(o.to)}缔结${TREATY_NAME[o.type]}。`, [o.from, o.to], o.type === 'alliance' ? { alliance: true } : {});
      }
      continue;
    }
    const why = tradeProblem(state, o);
    if (why) {
      const msg = `交易 ${o.id}（${nm(o.from)} ↔ ${nm(o.to)}）没能执行：${why}`;
      fb[o.from].push(msg); fb[o.to].push(msg);
      add('trade', msg, [o.from, o.to], { failed: true });
      continue;
    }
    for (const k of ['gold', 'food', 'mana']) {
      a[k] -= o.give[k]; b[k] += o.give[k];
      b[k] -= o.get[k]; a[k] += o.get[k];
    }
    for (const r of o.give.regions) transfer(r, o.to);
    for (const r of o.get.regions) transfer(r, o.from);
    trades.push(o.id);
    add('trade', `${nm(o.from)}与${nm(o.to)}成交：${nm(o.from)}付出${bundleText(state, o.give)}，换来${bundleText(state, o.get)}。`, [o.from, o.to]);
  }

  // 1b. 列国议案：提案者自动赞成，accept 了议案编号的城邦赞成，其余反对；赞成超过在场半数即通过
  for (const m of offers.filter((o) => o.type === 'motion' && C(o.from).alive)) {
    if (!motionsOpen(state)) break;
    const def = MOTIONS[m.motion];
    if (!def || (def.target && !C(m.target)?.alive)) continue;
    const dup = state.motions.find((x) => x.year === Y && x.passed && x.type === m.motion && x.target === (m.target || null));
    if (dup) { add('motion', `列国议案 ${m.id}：${nm(m.from)}也提请${def.name}${m.target ? nm(m.target) : ''}，与已通过的 ${dup.id} 相同，不再表决。`, [m.from], { motion: m.motion, dup: true }); continue; }
    const yes = live.filter((id) => id === m.from || ord(id).accept.includes(m.id));
    const no = live.filter((id) => !yes.includes(id));
    const passed = yes.length * 2 > live.length;
    const what = `${def.name}${m.target ? nm(m.target) : ''}`;
    let text = `列国议案 ${m.id}：${nm(m.from)}提请${what}。赞成 ${yes.length}（${yes.map(nm).join('、')}）${no.length ? `，反对 ${no.length}（${no.map(nm).join('、')}）` : ''}——`;
    if (passed) {
      text += '议案通过！';
      if (m.motion === 'condemn') {
        const t = C(m.target);
        const p = Math.min(RESOLVE.condemnPrestige, Math.max(0, t.prestige));
        t.prestige -= p;
        stabDelta[m.target] -= RESOLVE.condemnStab;
        text += `${nm(m.target)}遭列国公开谴责（声望 −${p}，民心 −${RESOLVE.condemnStab}）。`;
      } else if (m.motion === 'relief') {
        const parts = [];
        let got = 0;
        for (const id of yes) {
          if (id === m.target) continue;
          const g = Math.min(RESOLVE.reliefGold, C(id).gold);
          if (!g) continue;
          C(id).gold -= g; got += g;
          parts.push(`${nm(id)} ${g} 金`);
        }
        C(m.target).gold += got;
        text += got ? `各城赈济${nm(m.target)}：${parts.join('、')}，共 ${got} 金。` : `可赞成的城邦都拿不出钱来，${nm(m.target)}一文未得。`;
      } else {
        state.edicts.push({ type: m.motion, target: m.target || null, from: Y + 1, until: Y + def.years, id: m.id, year: Y, by: m.from });
        text += m.motion === 'sanction'
          ? `从第 ${Y + 1} 年到第 ${Y + def.years} 年，${nm(m.target)}受列国制裁：通商不产金币，任何城邦不得与它交易、通商或结盟，民心每年 −${RESOLVE.sanctionStab}。`
          : `从第 ${Y + 1} 年到第 ${Y + def.years} 年，全岛停战：不得进攻别国领地，不得施敌对法术。`;
      }
    } else text += '议案未获通过。';
    state.motions.push({ year: Y, id: m.id, by: m.from, type: m.motion, target: m.target || null, yes, no, passed });
    add('motion', text, live, { motion: m.motion, passed, target: m.target || null, by: m.from });
  }

  // 2. 付款：事件应对 → 建造 → 招兵 → 殖民出价 → 学院竞拍 → 迎接移民；法力：法术 → 研究
  for (const id of live) {
    const o = ord(id), c = C(id);
    const pay = (g, m = 0) => {
      if (c.gold >= g && c.mana >= m) { c.gold -= g; c.mana -= m; return true; }
      return false;
    };
    responded[id] = {};
    for (const [ev, act] of Object.entries(o.respond)) {
      const spec = EVENTS[ev].responses[act];
      if (spec.gold && !pay(spec.gold)) { fb[id].push(`${EVENTS[ev].name}的应对「${spec.name}」要 ${spec.gold} 金，钱不够，没有执行`); continue; }
      responded[id][ev] = act;
      if (act === 'buy_grain') c.food += 10;
      if (act === 'host') {
        gainResearch(c, ECON.academyResearch);
        c.prestige += 1;
        add('event', `${nm(id)}留下流浪学者讲学一年（研究 +${ECON.academyResearch}，声望 +1）。`, [id]);
      }
    }
    if (o.build) {
      const b = BUILDINGS[o.build];
      if (has(c, o.build)) fb[id].push(`${b.name}已经建过了`);
      else if (!pay(b.gold, b.mana)) fb[id].push(`建造${b.name}要 ${b.gold} 金${b.mana ? ` + ${b.mana} 法力` : ''}，付完前面的开销后不够了，没有建`);
      else {
        c.buildings.push(o.build);
        if (o.build === 'library') {
          c.prestige += ECON.libraryBuildPrestige;
          add('wonder', `奇观落成！${nm(id)}建成了星辰图书馆（声望 +${ECON.libraryBuildPrestige}）。`, [id]);
        } else if (o.build === 'arena') {
          c.prestige += ECON.arenaBuildPrestige;
          add('wonder', `奇观落成！${nm(id)}的骑士比武场举行了第一场盛大的比武（声望 +${ECON.arenaBuildPrestige}）。`, [id]);
        } else if (o.build === 'gate') {
          c.prestige += ECON.gateBuildPrestige;
          add('gate', `星门开启！${nm(id)}的法师们在城中立起了星界之门，飞升仪式开始了（声望 +${ECON.gateBuildPrestige}；此后研究点全部注入仪式，进度满 ${WIN.ascension} 即飞升）。`, [id]);
        } else if (o.build === 'colossus') {
          c.prestige += 12;
          add('wonder', `奇观落成！${nm(id)}港口立起了黄金巨像，远航的船老远就能看见它的光（声望 +12）。`, [id]);
        } else if (o.build === 'garden') {
          c.prestige += 10;
          add('wonder', `奇观落成！${nm(id)}的空中花园层层叠翠，城里人都爱去那里散步（声望 +10）。`, [id]);
        } else if (o.build === 'sanctum') {
          c.prestige += 10;
          add('wonder', `奇观落成！${nm(id)}的万民圣堂钟声响彻全岛（声望 +10）。${victoryOn(state, 'faith') ? `从此只要${nm(id)}的教义在其他每座城邦都占主导、连续 ${WIN.faithYears} 年，就将完成圣堂传教。` : ''}`, [id]);
        } else if (o.build === 'emporium') {
          c.prestige += 8;
          add('wonder', `奇观落成！${nm(id)}的万商港千帆云集（声望 +8）。${victoryOn(state, 'trade') ? `从此只要与其他每座城邦都通商（其他城邦有 4 座以上时可差 1 座）、金币 ≥${WIN.tradeGold}${WIN.tradeYears > 1 ? `、连续 ${WIN.tradeYears} 年` : ''}，${nm(id)}就将垄断商路。` : ''}`, [id]);
        } else if (o.build === 'hall') {
          c.prestige += ECON.hallBuildPrestige;
          add('hall', `朝觐大殿落成！${nm(id)}敞开宫门迎候四方使节（声望 +${ECON.hallBuildPrestige}）。${victoryOn(state, 'renown') ? `从此只要年底声望 ≥${WIN.renownMin} 且至少是其他每座城邦的 ${WIN.renownRatio} 倍、连续 ${WIN.renownYears} 年，${nm(id)}就将万邦来朝。` : ''}`, [id]);
        } else add('build', `${nm(id)}建成了${b.name}。`, [id]);
      }
    }
    if (o.recruit > 0) {
      const cost = has(c, 'barracks') ? ECON.recruitGoldBarracks : ECON.recruitGold;
      let n = Math.min(o.recruit, Math.floor(c.gold / cost), Math.max(0, Math.floor((c.pop - 2) / ECON.recruitPop + 1e-9)));
      n = Math.max(0, n);
      if (n < o.recruit) fb[id].push(`招兵：想招 ${o.recruit}，钱或人口只够招 ${n}`);
      c.gold -= n * cost;
      c.pop = round1(c.pop - n * ECON.recruitPop);
      recruits[id] = n;
    }
    if (o.dragonkin > 0 && c.dragon) {
      const kinG = state.law === 'dragon_tide' ? Math.ceil(DRAGON.kinGold / 2) : DRAGON.kinGold;
      const kinM = state.law === 'dragon_tide' ? Math.ceil(DRAGON.kinMana / 2) : DRAGON.kinMana;
      let n = Math.min(o.dragonkin, DRAGON.kinMax, Math.max(0, c.troops - c.dragonkin), Math.floor(c.gold / kinG), Math.floor(c.mana / kinM));
      n = Math.max(0, n);
      if (n < o.dragonkin) fb[id].push(`龙裔战士：想淬炼 ${o.dragonkin} 个，兵、金或法力只够 ${n} 个`);
      if (n) {
        c.gold -= n * kinG;
        c.mana -= n * kinM;
        c.dragonkin += n;
        add('dragon', `${nm(id)}的巨龙向 ${n} 名士兵吐出龙息，他们浴火而出，成了龙裔战士（${n * kinG} 金、${n * kinM} 法力；现有龙裔战士 ${c.dragonkin}）。`, [id], { dragonkin: n });
      }
    }
    for (const cl of o.claims) {
      if (c.pop < ECON.claimMinPop) { fb[id].push(`殖民 ${cl.region}：人口不足 ${ECON.claimMinPop} 千，派不出移民`); continue; }
      if (!pay(cl.bid)) { fb[id].push(`殖民 ${cl.region} 出价 ${cl.bid} 金，钱不够，没有参与`); continue; }
      escrow.push({ id, region: cl.region, bid: cl.bid });
    }
    if (o.academy_bid) {
      if (pay(o.academy_bid)) academy.push({ id, bid: o.academy_bid });
      else fb[id].push(`学院竞拍出价 ${o.academy_bid} 金，钱不够，没有参与`);
    }
    if (o.festival) {
      if (pay(ECON.festivalGold)) {
        c.prestige += ECON.festivalPrestige;
        stabDelta[id] += ECON.festivalStab;
        add('festival', `${nm(id)}举办了全城庆典，广场上彻夜歌舞（声望 +${ECON.festivalPrestige}，民心 +${ECON.festivalStab}）。`, [id]);
      } else fb[id].push(`庆典要 ${ECON.festivalGold} 金，钱不够，没有举办`);
    }
    if (o.purge) {
      if (pay(FAITH.purgeGold)) purge.add(id);
      else fb[id].push(`肃清异端要 ${FAITH.purgeGold} 金，钱不够，没有举行`);
    }
    for (const t of o.preach || []) {
      if (pay(FAITH.preachGold)) preach.push({ id, target: t });
      else fb[id].push(`向${nm(t)}传教要 ${FAITH.preachGold} 金，钱不够，没有派出教士`);
    }
    if (o.lobby && victoryOn(state, 'council') && isCouncilYear(state)) {
      let n = 0;
      while (n < o.lobby && pay(WIN.lobbyGold)) n++;
      lobby[id] = n;
      if (n < o.lobby) fb[id].push(`会盟拉票：想拉 ${o.lobby} 票，钱只够拉 ${n} 票（每票 ${WIN.lobbyGold} 金）`);
    }
    if (o.welcome) {
      const w = Math.min(o.welcome, c.gold);
      c.gold -= w;
      welcome[id] = w;
      if (w < o.welcome) fb[id].push(`迎接移民只花出了 ${w} 金`);
    }
    for (const s of o.spells) {
      const cost = spellCost(state, s.spell);
      if (c.mana < cost) { fb[id].push(`${SPELLS[s.spell].name}要 ${cost} 法力，不够，没有施展`); continue; }
      c.mana -= cost;
      cast.push({ id, ...s });
    }
    if (o.research) {
      const r = Math.min(o.research, c.mana);
      c.mana -= r;
      gainResearch(c, r);
      if (r < o.research) fb[id].push(`研究：只投入了 ${r} 法力`);
    }
    crusade[id] = hasGlobal(state, 'crusade') ? Math.min(o.crusade || 0, c.troops) : 0;
  }

  // 龙裔战士按比例跟着兵力一起折损：先记下比例（淬炼之后、风暴之前）
  const kinShare = Object.fromEntries(live.map((id) => [id, C(id).troops > 0 ? Math.min(1, (C(id).dragonkin || 0) / C(id).troops) : 0]));
  const kinFix = (id) => { const c = C(id); if (c.dragonkin) c.dragonkin = Math.max(0, Math.min(c.dragonkin, Math.round(c.troops * kinShare[id]), c.troops)); };

  // 3. 法术
  const warded = new Set(cast.filter((s) => s.spell === 'ward').map((s) => s.id));
  const quaked = new Set();
  for (const id of warded) add('spell', `${nm(id)}的法师们升起了守护结界。`, [id], { spell: 'ward', target: id });
  const scryPending = [];
  const binders = [];
  const ordered = cast.filter((s) => s.spell !== 'ward').sort((a, b) => SPELL_ORDER.indexOf(a.spell) - SPELL_ORDER.indexOf(b.spell) || a.id.localeCompare(b.id));
  for (const s of ordered) {
    const def = SPELLS[s.spell];
    if (def.hostile) {
      const t = s.target;
      if (!C(t).alive) continue;
      if (truce) { fb[s.id].push(`停战令生效中，${def.name}没有施展`); continue; }
      betray(s.id, t, `对其施展${def.name}`);
      hostile.add(pairKey(s.id, t));
      if (warded.has(t)) {
        add('spell', `${nm(s.id)}对${nm(t)}施展${def.name}，被守护结界挡了下来。`, [s.id, t], { spell: s.spell, target: t, blocked: true, caster: s.id });
        fb[t].push(`你的守护结界挡住了${nm(s.id)}的${def.name}。`);
        fb[s.id].push(`你对${nm(t)}的${def.name}被守护结界挡住了。`);
        continue;
      }
      if (s.spell === 'scry') {
        scryPending.push({ caster: s.id, target: t });
        fb[t].push('今年有人对你施展了窥视水晶：你年末的库存、兵力和今年写的备忘录都被看到了。施法者不明。');
        add('spell', `${nm(s.id)}的水晶球里映出了${nm(t)}的城堡。`, [s.id], { spell: 'scry', target: t, caster: s.id, secret: true });
      } else if (s.spell === 'blight') {
        foodMod[t] *= 0.7;
        add('spell', `${nm(s.id)}对${nm(t)}降下枯萎诅咒，${nm(t)}的麦田一夜之间发黑（粮食产量 −30%）。`, [s.id, t], { spell: 'blight', target: t, caster: s.id });
      } else if (s.spell === 'dispel') {
        const before = C(t).ascension || 0;
        C(t).ascension = Math.max(0, before - WIN.dispel);
        add('spell', before > 0
          ? `${nm(s.id)}对${nm(t)}念出破法咒，${nm(t)}的星界之门一阵明灭（飞升进度 ${before} → ${C(t).ascension}）。`
          : `${nm(s.id)}对${nm(t)}念出破法咒，可${nm(t)}根本没有在举行飞升仪式。`, [s.id, t], { spell: 'dispel', target: t, caster: s.id });
      } else if (s.spell === 'quake') {
        quaked.add(t);
        stabDelta[t] -= 3;
        add('spell', `${nm(s.id)}对${nm(t)}施展地裂术，大地翻滚，${nm(t)}的城墙裂开了缝（今年首都守城乘数降为 1，民心 −3）。`, [s.id, t], { spell: 'quake', target: t, caster: s.id });
      } else if (s.spell === 'storm') {
        const loss = Math.min(C(t).troops, Math.max(2, Math.ceil(C(t).troops * 0.2)));
        C(t).troops -= loss;
        add('spell', `${nm(s.id)}召来雷霆风暴劈向${nm(t)}的军营，${nm(t)}损失 ${loss} 兵。`, [s.id, t], { spell: 'storm', target: t, caster: s.id });
      }
    } else if (s.spell === 'bless') {
      foodMod[s.id] *= 1.25;
      add('spell', `${nm(s.id)}的祭司们在田间吟唱丰收祷文（粮食产量 +25%）。`, [s.id], { spell: 'bless', target: s.id });
    } else if (s.spell === 'gild') {
      C(s.id).gold += 14;
      add('spell', `${nm(s.id)}的炼金师们把法力炼成了 14 金。`, [s.id], { spell: 'gild', target: s.id });
    } else if (s.spell === 'bind') binders.push(s.id);
  }
  if (binders.length > 1) {
    add('dragon', `${binders.map(nm).join('和')}同时向巨龙递出契约，巨龙怒吼一声，把两份契约都烧成了灰。`, binders);
  } else if (binders.length === 1 && state.dragon.alive) {
    const id = binders[0];
    const dr = Object.values(state.regions).find((r) => r.type === 'dragon');
    state.dragon = { alive: false, boundBy: id, slainBy: null };
    C(id).dragon = true;
    C(id).prestige += BIND_PRESTIGE;
    dr.type = 'dragonfell';
    transfer(dr.id, id);
    add('dragon', `驭龙！${nm(id)}的大法师与巨龙缔结契约，灰烬龙巢归入${nm(id)}版图（声望 +${BIND_PRESTIGE}）。从此巨龙为${nm(id)}而战。`, [id], { region: dr.id });
  }

  // 3b. 巨龙焚城（驭龙者的 dragon 指令）
  const kinMult = (id) => 1 + (kinShare[id] || 0) * (DRAGON.kinPower - 1);
  const dragonOrder = (id) => (C(id).dragon ? ord(id).dragon : null);
  // 巨龙今年会不会待在家里（焚城和随军都算出门；自动模式下有进攻令就出门）
  const dragonStays = (id) => { const d = dragonOrder(id); return C(id).dragon && (d ? d.mode === 'home' : !ord(id).attacks.length); };
  for (const id of live) {
    const d = dragonOrder(id);
    if (!d || d.mode !== 'burn') continue;
    const t = d.target, tc = C(t);
    if (!tc.alive) continue;
    if (truce) { fb[id].push('停战令生效中，巨龙没有出击'); continue; }
    betray(id, t, '驱龙焚城');
    hostile.add(pairKey(id, t));
    if (tc.dragon && dragonStays(t)) {
      add('dragon', `${nm(id)}驱使巨龙扑向${nm(t)}，却撞上了盘踞在${nm(t)}城头的另一头巨龙。两头龙在半空撕咬了一整夜，各自带伤飞回，${nm(t)}毫发无损。`, [id, t], { target: t, from: id, burn: true, blocked: true });
      continue;
    }
    const half = warded.has(t) ? 0.5 : 1;
    const pool = Math.max(0, tc.troops - (crusade[t] || 0));
    const kill = Math.min(pool, Math.round(Math.min(DRAGON.burnMax, Math.max(DRAGON.burnMin, pool * DRAGON.burnPct)) * half));
    const f = Math.min(tc.food, Math.round(DRAGON.burnFood * half));
    const g = Math.min(tc.gold, Math.round(DRAGON.burnGold * half));
    tc.troops -= kill; tc.food -= f; tc.gold -= g;
    kinFix(t);
    if (stabDelta[t] !== undefined) stabDelta[t] += Math.round(DRAGON.burnStab * half);
    add('dragon', `龙焰焚城！${nm(id)}的巨龙掠过${nm(t)}上空，一路喷火${half < 1 ? '（守护结界挡下了一半）' : ''}：${nm(t)}折损 ${kill} 兵，烧掉 ${f} 粮、${g} 金，民心 ${Math.round(DRAGON.burnStab * half)}。`, [id, t], { target: t, from: id, burn: true });
  }

  // 4. 战斗
  for (const id of live) kinFix(id);
  const sent = {}, home = {};
  const atks = [];
  for (const id of live) {
    const c = C(id);
    const list = ord(id).attacks.filter((a) => {
      const reg = state.regions[a.region];
      if (reg.owner === id) return false;
      if (reg.owner && !C(reg.owner).alive) return false;
      if (!reg.owner && !TERRAIN[reg.type].monster) return false;
      if (reg.owner && truce) return false;
      return startAdj[id].has(a.region);
    });
    const avail = Math.max(0, c.troops - crusade[id]);
    const total = list.reduce((s, a) => s + a.troops, 0);
    const scale = total > avail ? avail / total : 1;
    if (scale < 1) fb[id].push(`兵力在战前减少了，进攻部队按比例缩减到 ${Math.round(scale * 100)}%`);
    for (const a of list) {
      const t = Math.floor(a.troops * scale);
      if (t >= 1) atks.push({ id, region: a.region, troops: t });
    }
    sent[id] = atks.filter((a) => a.id === id).reduce((s, a) => s + a.troops, 0);
    home[id] = c.troops - sent[id] - crusade[id];
  }
  // 巨龙随哪一路出征：指定的那一路；没写就随兵力最多的一路（首都优先）；焚城的不随军；没有进攻就守巢
  const dragonWith = {}, dragonHome = {};
  for (const id of live) {
    if (!C(id).dragon) continue;
    const d = dragonOrder(id);
    const mine = atks.filter((a) => a.id === id);
    if (d?.mode === 'burn') continue;
    if (d?.mode === 'join' && mine.some((a) => a.region === d.region)) dragonWith[id] = d.region;
    else if (!d && mine.length) {
      const best = [...mine].sort((a, b) => (state.regions[b.region].type === 'capital') - (state.regions[a.region].type === 'capital') || b.troops - a.troops)[0];
      dragonWith[id] = best.region;
    } else dragonHome[id] = true;
  }
  const roll = (...tags) => { const r = rng(state.seed, 'battle', Y, ...tags); return r.float(MIL.rollLo, MIL.rollHi); };
  const atkPower = (a) => {
    const c = C(a.id);
    let p = a.troops * kinMult(a.id) * (has(c, 'barracks') ? MIL.barracksMult : 1) * roll(a.region, a.id, 'atk');
    if (c.stability < 25) p *= MIL.lowStabAttackMult;
    if (dragonWith[a.id] === a.region) p += DRAGON.join;
    return p;
  };
  const fromRegion = (id, target) => {
    const adj = state.regions[target].adj;
    return startOwned[id].find((r) => adj.includes(r)) || startOwned[id][0];
  };

  // 4a. 进攻城邦
  const incoming = {};
  for (const a of atks) {
    const owner = state.regions[a.region].owner;
    if (owner) incoming[owner] = (incoming[owner] || 0) + a.troops;
  }
  // 同盟助守：盟友遭第三国进攻、自己没挨打时，派出留守兵力的一部分
  const aid = {}; // D -> { from, n }
  for (const D of Object.keys(incoming)) {
    const A = allyOf(state, D);
    if (!A || !C(A).alive || incoming[A]) continue;
    if (atks.some((x) => x.id === A && state.regions[x.region].owner === D)) continue;
    const foes = [...new Set(atks.filter((x) => state.regions[x.region].owner === D).map((x) => x.id))].filter((x) => x !== A);
    if (!foes.length) continue;
    const n = Math.min(ALLY.aidMax, Math.floor(Math.max(0, home[A]) * ALLY.aidPct));
    if (n < 1) continue;
    aid[D] = { from: A, n };
    add('aid', `${nm(A)}依盟约派 ${n} 兵驰援${nm(D)}，抵御${andList(foes.map(nm))}。`, [A, D, ...foes], { ally: true });
  }
  // 合纵：两个盟友同年进攻同一座城邦
  const joint = (a, D) => { const A = allyOf(state, a.id); return A && A !== D && atks.some((x) => x.id === A && state.regions[x.region].owner === D); };
  const jointSeen = new Set();
  // 决斗裁决：每对交战城邦每年只决斗一次
  const duelDone = {};
  const duelOf = (A, D) => {
    if (!state.duel) return null;
    const k = duelKey(A, D);
    if (duelDone[k] !== undefined) return duelDone[k];
    const d = duels[k] && (duels[k].winner === A || duels[k].winner === D) ? duels[k] : estimateDuel(state, A, D);
    duelDone[k] = d;
    const W = d.winner, L = W === A ? D : A;
    C(W).prestige += DUEL.prestige;
    add('duel', `决斗裁决！${nm(A)}兵临${nm(D)}，两城各派冠军在${duelModeName(d.mode)}一决高下：${nm(W)}的${CHAMP_NAME[champOf(state, W)]}击败${nm(L)}的${CHAMP_NAME[champOf(state, L)]}。本年这一仗${nm(W)}战力 ×${DUEL.mult}，声望 +${DUEL.prestige}。`, [A, D], { duel: { a: A, d: D, winner: W, mode: d.mode, replayId: d.replayId || null, estimated: !!d.estimated } });
    return d;
  };
  const results = [];
  for (const a of atks) {
    const reg = state.regions[a.region];
    const D = reg.owner;
    if (!D) continue;
    const dc = C(D);
    const pool = Math.max(0, home[D]) + (aid[D]?.n || 0);
    const alloc = incoming[D] ? pool * a.troops / incoming[D] : 0;
    let atk = atkPower(a);
    if (joint(a, D)) {
      atk *= ALLY.jointMult;
      const k = `${pairKey(a.id, allyOf(state, a.id))}>${D}`;
      if (!jointSeen.has(k)) { jointSeen.add(k); add('aid', `合纵！${nm(a.id)}与盟友${nm(allyOf(state, a.id))}同年夹击${nm(D)}（双方战力 ×${ALLY.jointMult}）。`, [a.id, allyOf(state, a.id), D], { ally: true }); }
    }
    const def = (alloc * kinMult(D) * (has(dc, 'barracks') ? MIL.barracksMult : 1) + militia(state, reg)) * (quaked.has(D) && reg.type === 'capital' ? 1 : terrainMult(state, reg)) * (warded.has(D) ? MIL.wardMult : 1) * (dragonHome[D] ? DRAGON.homeDef : 1) * roll(a.region, a.id, 'def');
    const du = duelOf(a.id, D);
    const dm = du ? (du.winner === a.id ? [DUEL.mult, 1] : [1, DUEL.mult]) : [1, 1];
    atk *= dm[0];
    results.push({ ...a, D, alloc, atk, def: def * dm[1], win: atk > def * dm[1] });
  }
  const captureOf = {};
  for (const r of results.filter((x) => x.win)) {
    const cur = captureOf[r.region];
    if (!cur || r.atk - r.def > cur.atk - cur.def) captureOf[r.region] = r;
  }
  const defLoss = {};
  for (const r of results) {
    const ratio = r.def / r.atk;
    const aLoss = r.win ? Math.ceil(r.troops * MIL.winAtkLoss * ratio) : Math.ceil(r.troops * MIL.loseAtkLoss * Math.min(1, ratio));
    const dLoss = (r.win ? r.alloc * MIL.winDefLoss : r.alloc * MIL.loseDefLoss * Math.min(1, r.atk / r.def)) + (dragonWith[r.id] === r.region ? r.alloc * DRAGON.joinKill : 0);
    r.aLoss = Math.min(r.troops, aLoss);
    defLoss[r.D] = (defLoss[r.D] || 0) + dLoss;
    C(r.id).troops -= r.aLoss;
    betray(r.id, r.D, `进攻其领地${rn(r.region)}`);
    hostile.add(pairKey(r.id, r.D));
  }
  for (const [D, l0] of Object.entries(defLoss)) {
    let l = l0;
    if (aid[D]) {
      const h = Math.max(0, home[D]), A = aid[D].from;
      const share = aid[D].n / (h + aid[D].n);
      const la = Math.min(C(A).troops, Math.ceil(l * share - 1e-9));
      C(A).troops -= la;
      home[A] = Math.max(0, home[A] - la);
      l -= l * share;
    }
    const n = Math.min(C(D).troops, Math.ceil(l - 1e-9));
    C(D).troops -= n;
    home[D] = Math.max(0, home[D] - n);
  }
  const eliminated = [];
  for (const r of results) {
    const reg = state.regions[r.region];
    const captured = captureOf[r.region] === r && C(r.D).alive && reg.owner === r.D;
    const withDragon = dragonWith[r.id] === r.region;
    const head = `${nm(r.id)}出兵 ${r.troops} ${withDragon ? '、驱巨龙开路，' : ''}攻打${nm(r.D)}的${reg.name}${dragonHome[r.D] ? `（${nm(r.D)}的巨龙在城头助守）` : ''}（战力 ${r.atk.toFixed(1)} 对 ${r.def.toFixed(1)}）`;
    battles.push({ attacker: r.id, defender: r.D, from: fromRegion(r.id, r.region), to: r.region, troops: r.troops, atk: round1(r.atk), def: round1(r.def), win: r.win, captured, loss: r.aLoss, ...(withDragon ? { dragon: true } : {}), ...(dragonHome[r.D] ? { dragonDef: true } : {}) });
    if (!r.win) {
      add('battle', `${head}，被击退，折损 ${r.aLoss} 兵。`, [r.id, r.D], { region: r.region });
      continue;
    }
    if (!captured) {
      add('battle', `${head}，攻破了守军，但${reg.name}被另一支部队抢先占领。折损 ${r.aLoss} 兵。`, [r.id, r.D], { region: r.region });
      continue;
    }
    const wasCapital = reg.type === 'capital';
    transfer(r.region, r.id);
    stabDelta[r.id] += MIL.regionWonStab;
    if (stabDelta[r.D] !== undefined) stabDelta[r.D] += MIL.regionLostStab;
    if (wasCapital) {
      const loot = Math.floor(C(r.D).gold * MIL.capitalLoot);
      C(r.id).gold += loot;
      C(r.id).prestige += MIL.capitalPrestige;
      add('fall', `${head}——城门告破！${nm(r.D)}陷落，${nm(r.id)}掠走 ${loot} 金，声望 +${MIL.capitalPrestige}。${nm(r.D)}出局，其余领地四散自立。`, [r.id, r.D], { region: r.region });
      eliminated.push({ id: r.D, by: r.id });
    } else {
      C(r.id).prestige += MIL.regionPrestige;
      add('capture', `${head}，${reg.name}易主！折损 ${r.aLoss} 兵，声望 +${MIL.regionPrestige}。`, [r.id, r.D], { region: r.region });
    }
  }
  for (const e of eliminated) {
    const c = C(e.id);
    if (!c.alive) continue;
    c.alive = false;
    c.eliminatedYear = Y;
    c.eliminatedBy = e.by;
    c.troops = 0;
    c.dragonkin = 0;
    if (c.dragon) {
      c.dragon = false;
      if (C(e.by).alive && !C(e.by).dragon) {
        C(e.by).dragon = true;
        state.dragon = { ...state.dragon, boundBy: e.by };
        add('dragon', `巨龙易主！${nm(e.id)}城破，巨龙盘旋三圈，落在了${nm(e.by)}的军旗旁。从此巨龙为${nm(e.by)}而战。`, [e.by, e.id], { dragonNewMaster: e.by });
      } else {
        state.dragon = { ...state.dragon, boundBy: null };
        add('dragon', `${nm(e.id)}城破，巨龙无主，振翅飞入灰烬云海。`, [e.id]);
      }
    }
    for (const reg of Object.values(state.regions)) if (reg.owner === e.id) { reg.owner = null; reg.acquired = null; }
    state.treaties = state.treaties.filter((t) => t.a !== e.id && t.b !== e.id);
    c.finalScore = scoreOf(state, e.id).total;
    c.score = c.finalScore;
  }

  // 4b. 讨伐魔物：同一处的进攻合兵计算
  const monsterTargets = [...new Set(atks.filter((a) => !state.regions[a.region].owner && TERRAIN[state.regions[a.region].type]?.monster).map((a) => a.region))];
  for (const rid of monsterTargets) {
    const reg = state.regions[rid];
    const kind = reg.type;
    const group = atks.filter((a) => a.region === rid && C(a.id).alive);
    if (!group.length) continue;
    const powers = group.map((a) => ({ ...a, atk: atkPower(a) }));
    const total = powers.reduce((s, a) => s + a.atk, 0);
    const def = TERRAIN[kind].monster * roll(rid, 'monster');
    const win = total > def;
    const names = powers.map((a) => `${nm(a.id)} ${a.troops} 兵${dragonWith[a.id] === rid ? '（巨龙随行）' : ''}`).join('、');
    for (const a of powers) {
      const loss = Math.min(a.troops, win ? Math.ceil(a.troops * MIL.winAtkLoss * def / total) : Math.ceil(a.troops * MIL.loseAtkLoss));
      C(a.id).troops -= loss;
      a.loss = loss;
      battles.push({ attacker: a.id, defender: null, from: fromRegion(a.id, rid), to: rid, troops: a.troops, atk: round1(a.atk), def: round1(def), win, captured: false, loss, monster: kind, ...(dragonWith[a.id] === rid ? { dragon: true } : {}) });
    }
    if (!win) {
      add(kind === 'dragon' ? 'dragon' : 'battle', `${names}讨伐${reg.name}（战力 ${total.toFixed(1)} 对 ${def.toFixed(1)}），${kind === 'dragon' ? '巨龙' : '魔物'}击退了他们。`, powers.map((a) => a.id), { region: rid });
      continue;
    }
    const reward = MONSTER_REWARD[kind];
    const totalTroops = powers.reduce((s, a) => s + a.troops, 0);
    const parts = [];
    for (const a of powers) {
      const share = a.troops / totalTroops;
      const g = Math.floor(reward.gold * share);
      const p = Math.max(2, Math.round(reward.prestige * share));
      C(a.id).gold += g;
      C(a.id).prestige += p;
      parts.push(`${nm(a.id)}得 ${g} 金、${p} 声望`);
    }
    const maxT = Math.max(...powers.map((a) => a.troops));
    const top = powers.filter((a) => a.troops === maxT);
    reg.type = TERRAIN[kind].becomes;
    if (top.length === 1) transfer(rid, top[0].id);
    if (kind === 'dragon') state.dragon = { alive: false, boundBy: null, slainBy: powers.map((a) => a.id) };
    const land = top.length === 1 ? `，${reg.name}归${nm(top[0].id)}` : '，出兵最多的几方相持不下，这片地暂时无主';
    add(kind === 'dragon' ? 'dragon' : 'monster', `${kind === 'dragon' ? '屠龙！' : ''}${names}讨伐${state.regions[rid].name}（战力 ${total.toFixed(1)} 对 ${def.toFixed(1)}），大获全胜${land}。${parts.join('；')}。`, powers.map((a) => a.id), { region: rid });
  }

  // 任何动过手的两城：通商和互不侵犯自动作废
  for (const k of hostile) {
    const before = state.treaties.length;
    state.treaties = state.treaties.filter((t) => pairKey(t.a, t.b) !== k);
    if (state.treaties.length < before) {
      const [a, b] = [k[0], k[1]];
      if (C(a).alive && C(b).alive) add('treaty', `${nm(a)}与${nm(b)}兵戎相见，两城之间的条约全部作废。`, [a, b]);
    }
  }

  const live2 = alive(state);

  // 5. 殖民竞价、学院名额
  const byRegion = {};
  for (const e of escrow) (byRegion[e.region] ||= []).push(e);
  for (const [rid, list] of Object.entries(byRegion)) {
    const reg = state.regions[rid];
    const valid = list.filter((e) => C(e.id).alive);
    const refund = (e) => { if (C(e.id).alive) C(e.id).gold += e.bid; };
    if (reg.owner || !valid.length) { list.forEach(refund); continue; }
    const max = Math.max(...valid.map((e) => e.bid));
    const top = valid.filter((e) => e.bid === max);
    if (top.length > 1) {
      list.forEach(refund);
      add('claim', `${andList(top.map((e) => nm(e.id)))}都出价 ${max} 金争夺${reg.name}，相持不下，谁也没拿到，出价全部退回。`, top.map((e) => e.id), { region: rid });
      continue;
    }
    const w = top[0];
    list.filter((e) => e !== w).forEach(refund);
    C(w.id).pop = round1(C(w.id).pop - ECON.claimPop);
    transfer(rid, w.id);
    const rivals = valid.filter((e) => e !== w);
    add('claim', rivals.length
      ? `${nm(w.id)}以 ${w.bid} 金压过${rivals.map((e) => `${nm(e.id)}（${e.bid}）`).join('、')}，拿下了${reg.name}。`
      : `${nm(w.id)}派出移民垦殖${reg.name}（${w.bid} 金）。`, [w.id, ...rivals.map((e) => e.id)], { region: rid });
  }
  const seats = state.n >= 3 ? 2 : 1;
  const bids = academy.filter((e) => C(e.id).alive).sort((a, b) => b.bid - a.bid);
  const winners = [];
  if (bids.length) {
    let cut = bids.slice(0, seats);
    const edge = cut[cut.length - 1];
    if (bids.length > seats && bids[seats].bid === edge.bid) cut = cut.filter((e) => e.bid > edge.bid);
    winners.push(...cut);
  }
  for (const e of bids) {
    if (winners.includes(e)) {
      gainResearch(C(e.id), ECON.academyResearch);
      C(e.id).prestige += ECON.academyPrestige;
    } else C(e.id).gold += e.bid;
  }
  if (bids.length) {
    add('academy', winners.length
      ? `星穹学院放榜：${winners.map((e) => `${nm(e.id)}（${e.bid} 金）`).join('、')}得到入学名额（研究 +${ECON.academyResearch}，声望 +${ECON.academyPrestige}）${bids.length > winners.length ? `；${bids.filter((e) => !winners.includes(e)).map((e) => `${nm(e.id)}（${e.bid}）`).join('、')}落榜，出价退回` : ''}。`
      : `星穹学院放榜：出价相同，名额空缺，出价全部退回。`, bids.map((e) => e.id));
  }

  // 5c. 列国会盟：每人一票投给别的城邦，外加花钱拉来的票。票数最多者当选盟主、得一枚盟主印；并列则本届空缺。
  //     当选还得有别国真心投的票：光靠拉票当不上盟主
  if (isCouncilYear(state)) {
    const votes = {}, tally = Object.fromEntries(live2.map((id) => [id, 0])), real = Object.fromEntries(live2.map((id) => [id, 0]));
    for (const id of live2) {
      const v = ord(id).vote;
      if (v && v !== id && C(v).alive) { votes[id] = v; tally[v] += 1; real[v] += 1; }
      if (lobby[id]) tally[id] += lobby[id];
    }
    const max = Math.max(0, ...Object.values(tally));
    const tops = live2.filter((id) => tally[id] === max && max > 0);
    const unbacked = tops.length === 1 && real[tops[0]] < WIN.councilRealVotes;
    const winner = tops.length === 1 && !unbacked ? tops[0] : null;
    const tallyText = live2.slice().sort((a, b) => tally[b] - tally[a]).map((id) => `${nm(id)} ${tally[id]} 票${lobby[id] ? `（含拉票 ${lobby[id]}）` : ''}`).join('、');
    const ballots = live2.map((id) => (votes[id] ? `${nm(id)}→${nm(votes[id])}` : `${nm(id)}弃权`)).join('，');
    let text = `第 ${Y} 年列国会盟。投票：${ballots}。计票：${tallyText}。`;
    if (winner) {
      C(winner).seals += 1;
      C(winner).prestige += WIN.councilPrestige;
      text += `${nm(winner)}当选盟主，得到第 ${C(winner).seals} 枚盟主印（声望 +${WIN.councilPrestige}）。`;
    } else if (unbacked) text += `${nm(tops[0])}票数最多，却没有一张别国投的票——光靠拉票当不了盟主，本届盟主空缺。`;
    else text += max > 0 ? `${andList(tops.map(nm))}票数相同，相持不下，本届盟主空缺。` : '无人得票，本届盟主空缺。';
    state.council.push({ year: Y, votes, lobby: { ...lobby }, tally, winner });
    add('council', text, live2);
  }

  // 5d. 群雄纪元：试炼大会（循环赛，按名次发奖）
  const plan = tourneyPlan(state);
  if (plan) {
    const t = scoreTourney(state, plan, tourney?.matches || {});
    const no = Math.floor((Y - 1) / ERA.every) + 1;
    const prizes = [];
    t.rank.slice(0, Math.min(ERA.prize.length, t.rank.length - 1)).forEach((r, i) => {
      const p = ERA.prize[i];
      C(r.id).gold += p.gold;
      C(r.id).prestige += p.prestige;
      prizes.push(`${['冠军', '亚军', '季军'][i]}${nm(r.id)}（${r.w} 胜 ${r.d} 平 ${r.l} 负）得 ${p.gold} 金、声望 +${p.prestige}`);
    });
    const champs = t.rank.map((r) => `${nm(r.id)}·${CHAMP_NAME[champOf(state, r.id)]}`).join('、');
    add('tourney', `第 ${no} 届群雄试炼大会在${duelModeName(t.mode)}举行，${t.rank.length} 城冠军循环对决（${champs}）。${prizes.join('；')}。`, t.rank.map((r) => r.id),
      { tourney: { no, mode: t.mode, rank: t.rank, games: t.games.map((g) => ({ ...g, champs: [champOf(state, g.a), champOf(state, g.b)] })) } });
  }

  // 6. 新兵入营
  for (const id of live2) kinFix(id);
  for (const id of live2) C(id).troops += recruits[id] || 0;
  for (const id of live2) kinShare[id] = C(id).troops > 0 ? Math.min(1, (C(id).dragonkin || 0) / C(id).troops) : 0;

  // 7a. 事件后果
  for (const id of live2) {
    const c = C(id);
    for (const ev of eventsFor(state, id)) {
      const s = ev.s;
      if (ev.type === 'plague') {
        const q = responded[id].plague === 'quarantine';
        const loss = round1(c.pop * EVENT_FX.plaguePerSeverity * s * (q ? 0.25 : 1));
        c.pop = round1(c.pop - loss);
        add('event', `瘟疫在${nm(id)}${q ? '被隔离控制住了' : '蔓延'}，死去 ${loss} 千人。`, [id], { event: 'plague' });
      } else if (ev.type === 'famine') {
        foodMod[id] *= 1 - EVENT_FX.faminePerSeverity * s;
        add('event', `${nm(id)}歉收，粮食产量 −${Math.round(EVENT_FX.faminePerSeverity * s * 100)}%。`, [id], { event: 'famine' });
      } else if (ev.type === 'heresy') {
        const eff = Math.max(0, s - (has(c, 'cathedral') ? 1 : 0));
        const act = responded[id].heresy;
        if (act === 'suppress' && home[id] >= 8) {
          stabDelta[id] -= 2;
          c.prestige -= 2;
          add('event', `${nm(id)}出兵镇压了异端（民心 −2，声望 −2）。`, [id], { event: 'heresy' });
        } else {
          const loss = act === 'tolerate' ? eff : EVENT_FX.heresyPerSeverity * eff;
          if (act === 'suppress') fb[id].push('镇压异端需要留守兵力至少 8，兵不够，镇压没能进行');
          stabDelta[id] -= loss;
          add('event', `${nm(id)}的异端风波${act === 'tolerate' ? '经调解平息了大半' : '愈演愈烈'}（民心 −${loss}）。`, [id], { event: 'heresy' });
        }
      } else if (ev.type === 'raid') {
        const beast = state.dragon.alive ? '巨龙' : '魔物';
        if (c.dragon && dragonHome[id]) { add('event', `${beast}远远望见${nm(id)}城头盘踞的巨龙，掉头飞走了。`, [id], { event: 'raid' }); continue; }
        const str = EVENT_FX.raidPerSeverity * s * rng(state.seed, 'raid', Y, id).float(MIL.rollLo, MIL.rollHi);
        const def = Math.max(0, home[id]) * (has(c, 'barracks') ? MIL.barracksMult : 1) * (has(c, 'walls') ? 1.3 : 1) * (warded.has(id) ? MIL.wardMult : 1);
        if (def >= str) {
          const loss = Math.min(c.troops, s);
          c.troops -= loss;
          c.prestige += EVENT_FX.raidRepelPrestige * s;
          add('event', `${beast}袭击${nm(id)}，被留守的军队击退（袭击 ${str.toFixed(1)} 对 守军 ${def.toFixed(1)}）。折损 ${loss} 兵，声望 +${EVENT_FX.raidRepelPrestige * s}。`, [id], { event: 'raid' });
        } else {
          const half = warded.has(id) ? 0.5 : 1;
          const g = Math.min(c.gold, Math.round(EVENT_FX.raidGold * s * half));
          const f = Math.min(c.food, Math.round(EVENT_FX.raidFood * s * half));
          const t = Math.min(c.troops, Math.ceil(Math.max(0, home[id]) * EVENT_FX.raidTroopLoss * half));
          c.gold -= g; c.food -= f; c.troops -= t;
          stabDelta[id] += EVENT_FX.raidStab;
          add('event', `${beast}袭击${nm(id)}（袭击 ${str.toFixed(1)} 对 守军 ${def.toFixed(1)}），烧毁谷仓、抢走金库：损失 ${g} 金、${f} 粮、${t} 兵，民心 ${EVENT_FX.raidStab}。`, [id], { event: 'raid' });
        }
      } else if (ev.type === 'scholar' && responded[id].scholar !== 'host') {
        add('event', `流浪学者没等到${nm(id)}的供养，失望地离开了。`, [id], { event: 'scholar' });
      }
    }
  }
  if (hasGlobal(state, 'crusade')) {
    const max = Math.max(0, ...live2.map((id) => crusade[id] || 0));
    const tops = live2.filter((id) => crusade[id] === max && max > 0);
    const parts = [];
    for (const id of live2) {
      const c = C(id);
      const n = crusade[id] || 0;
      if (!n) { stabDelta[id] += EVENT_FX.crusadeShirkStab; parts.push(`${nm(id)}一兵未出（民心 ${EVENT_FX.crusadeShirkStab}）`); continue; }
      const loss = Math.min(c.troops, Math.ceil(n * EVENT_FX.crusadeLoss));
      c.troops -= loss;
      let p = Math.min(EVENT_FX.crusadeMaxPrestige, Math.floor(n / EVENT_FX.crusadePerPrestige));
      if (tops.length === 1 && tops[0] === id) p += EVENT_FX.crusadeTopPrestige;
      c.prestige += p;
      parts.push(`${nm(id)}派出 ${n} 兵，阵亡 ${loss}，声望 +${p}`);
    }
    add('crusade', `圣战归来：${parts.join('；')}。`, live2);
  }

  // 7b. 经济
  const mig = migrantShares(state, welcome);
  for (const id of live2) {
    const c = C(id);
    const e = economy(state, id, { foodMod: foodMod[id] });
    let food = c.food + e.food.net;
    let growth = 0;
    let starve = false;
    if (food < 0) {
      starve = true;
      const shortage = -food;
      food = 0;
      // 兵先饿：缺口的一半由军队承担，每缺 1 粮逃散 ECON.starveDesert 个兵；剩下的缺口才饿死百姓
      const desert = Math.min(c.troops, Math.ceil(shortage * ECON.starveDesertShare) * ECON.starveDesert);
      c.troops -= desert;
      const popShort = Math.max(0, shortage - desert / ECON.starveDesert);
      const lost = round1(popShort * ECON.starvePopPerFood);
      c.pop = round1(Math.max(0.5, c.pop - lost));
      stabDelta[id] += ECON.starveStab;
      add('famine', `${nm(id)}断粮，缺口 ${shortage}，${desert ? `${desert} 个兵饿得逃散，` : ''}饿死和逃散 ${lost} 千人（民心 ${ECON.starveStab}）。`, [id]);
    } else growth = growthFrom(c.pop, e.housing, food, e.food.net);
    if (food > e.food.storage) {
      fb[id].push(`粮仓满了，${food - e.food.storage} 粮食放坏了`);
      food = e.food.storage;
    }
    c.food = food;
    c.gold += e.gold.net;
    if (c.gold < 0) {
      const desert = Math.min(c.troops, Math.ceil(-c.gold * ECON.upkeepPer));
      c.troops -= desert;
      c.gold = 0;
      stabDelta[id] -= 3;
      add('mutiny', `${nm(id)}发不出军饷，${desert} 个兵开了小差（民心 −3）。`, [id]);
    }
    c.mana += e.mana;
    gainResearch(c, e.research);
    c.prestige += e.prestige;
    c.stability = clamp(Math.round(c.stability + e.stabDelta + stabDelta[id]), 0, 100);
    let pop = c.pop + growth;
    const m = mig.share[id] || 0;
    if (m > 0) pop = Math.min(pop + m, Math.max(pop, e.housing));
    c.pop = round1(Math.max(0.5, pop));
  }
  if (mig.wave > 0) {
    const got = live2.filter((id) => mig.share[id] > 0).map((id) => `${nm(id)} ${round1(mig.share[id])} 千`);
    if (got.length) add('migrants', `移民潮：${mig.wave} 千流民涌入，${got.join('、')}。`, live2);
  }

  // 8. 年底
  for (const id of live2) {
    const c = C(id);
    if (c.stability < ECON.revoltBelow) {
      const cands = owned(state, id).filter((r) => r.type !== 'capital').sort((a, b) => (b.acquired ?? 0) - (a.acquired ?? 0) || b.id.localeCompare(a.id));
      if (cands.length) {
        cands[0].owner = null;
        cands[0].acquired = null;
        add('revolt', `${nm(id)}民怨沸腾，${cands[0].name}宣布脱离统治（民心回升 ${ECON.revoltRebound}）。`, [id], { region: cands[0].id });
      }
      c.stability += ECON.revoltRebound;
    }
  }
  state.treaties = state.treaties.filter((t) => !cancelAtEnd.some((x) => x.type === t.type && x.a === t.a && x.b === t.b));
  for (const id of state.ids) {
    const c = C(id);
    c.gold = Math.max(0, Math.round(c.gold));
    c.food = Math.max(0, Math.round(c.food));
    c.mana = Math.max(0, Math.round(c.mana));
    c.troops = Math.max(0, Math.round(c.troops));
    if (c.alive && kinShare[id] !== undefined) kinFix(id);
    c.dragonkin = Math.max(0, Math.min(c.dragonkin || 0, c.troops));
    c.prestige = Math.round(c.prestige);
    if (c.alive) {
      const m = ord(id).memo;
      if (m != null) c.memo = m;
    }
  }
  for (const id of state.ids) C(id).scry = [];
  for (const s of scryPending) {
    const t = C(s.target);
    C(s.caster).scry.push({ year: Y, target: s.target, gold: t.gold, food: t.food, mana: t.mana, troops: t.troops, pop: t.pop, memo: t.alive ? ord(s.target).memo ?? t.memo : '' });
  }
  for (const id of state.ids) {
    const c = C(id);
    if (c.alive) c.score = scoreOf(state, id).total;
    c.notes = fb[id];
  }
  // 飞升进度越过里程碑时全岛都看得到
  for (const id of alive(state)) {
    const a0 = ascStart[id] ?? 0, a1 = C(id).ascension || 0;
    const m = WIN.milestones.filter((x) => a0 < x && a1 >= x).pop();
    if (m && a1 < WIN.ascension) add('ascend', `${nm(id)}的星界之门越来越亮，夜里全岛都能看见那道光柱（飞升进度 ${a1}/${WIN.ascension}）。`, [id]);
  }
  // 圣堂传教：信仰消长
  if (victoryOn(state, 'faith')) {
    const before = Object.fromEntries(alive(state).map((x) => [x, dominantCreed(state, x)]));
    for (const x of alive(state)) {
      const f = faithOf(state, x), c = C(x);
      f[x] = (f[x] ?? FAITH.start) + FAITH.home + (has(c, 'cathedral') ? FAITH.cathedralHome : 0) + (has(c, 'sanctum') ? FAITH.sanctumHome : 0);
      for (const k of Object.keys(f)) f[k] = Math.max(0, f[k] - Math.max(k === x ? 0 : FAITH.decay, Math.round(f[k] * FAITH.fade)));
      if (purge.has(x)) {
        for (const k of Object.keys(f)) if (k !== x) f[k] = Math.floor(f[k] * (1 - FAITH.purgeCut));
        c.purgedAt = Y;
        add('faith', `${nm(x)}肃清异端，城里的外来教义少了三分之一。`, [x]);
      }
    }
    for (const p of preach) {
      if (!C(p.id).alive || !C(p.target).alive) continue;
      const f = faithOf(state, p.target);
      f[p.id] = (f[p.id] || 0) + FAITH.preachPower + (has(C(p.id), 'sanctum') ? FAITH.sanctumPower : 0);
    }
    for (const x of alive(state)) {
      const d = dominantCreed(state, x);
      if (d !== before[x]) {
        if (d) add('faith', `${nm(d)}的教义在${nm(x)}占了上风，街头巷尾都在念${nm(d)}的经文。`, [d, x]);
        else if (before[x]) add('faith', `${nm(x)}重拾本城信仰，${nm(before[x])}的教义退潮了。`, [x, before[x]]);
      }
    }
    for (const id of state.ids) {
      const c = C(id), was = c.faithYears || 0;
      c.faithYears = faithMet(state, id) ? was + 1 : 0;
      if (c.faithYears > 0 && c.faithYears < WIN.faithYears) add('faith', `${nm(id)}的教义已传遍全岛（第 ${c.faithYears}/${WIN.faithYears} 年）。若再保持 ${WIN.faithYears - c.faithYears} 年，${nm(id)}将完成圣堂传教。`, [id]);
    }
  }
  // 商路垄断
  if (victoryOn(state, 'trade')) {
    for (const id of state.ids) {
      const c = C(id), was = c.tradeYears || 0;
      c.tradeYears = tradeMet(state, id) ? was + 1 : 0;
      if (c.tradeYears > 0 && c.tradeYears < WIN.tradeYears) add('trade', `${nm(id)}的万商港握住了全岛每一条商路（金币 ${c.gold}，第 ${c.tradeYears}/${WIN.tradeYears} 年）。若再保持 ${WIN.tradeYears - c.tradeYears} 年，${nm(id)}将垄断商路——别国可以废除通商条约来阻止。`, [id]);
      else if (was > 0 && c.tradeYears === 0 && c.alive) add('trade', `${nm(id)}的商路垄断被打破了。`, [id]);
    }
  }
  // 万邦来朝：连续满足的年数
  if (victoryOn(state, 'renown')) {
    for (const id of state.ids) {
      const c = C(id);
      const was = c.renown || 0;
      c.renown = renownMet(state, id) ? was + 1 : 0;
      if (c.renown > 0 && c.renown < WIN.renownYears) add('renown', `各国使节云集${nm(id)}的朝觐大殿（声望 ${c.prestige}，冠绝全岛第 ${c.renown}/${WIN.renownYears} 年）。若再保持 ${WIN.renownYears - c.renown} 年，${nm(id)}将万邦来朝。`, [id]);
      else if (was > 0 && c.renown === 0 && c.alive) add('renown', `${nm(id)}的声望优势没能保持，各国使节陆续散去。`, [id]);
    }
  }
  for (const e of state.edicts.filter((x) => x.until === Y)) {
    if (e.type === 'sanction' && C(e.target).alive) add('motion', `对${nm(e.target)}的列国制裁期满解除。`, [e.target], { expired: true });
    if (e.type === 'truce') add('motion', '列国停战令期满，刀兵之禁解除。', alive(state), { expired: true });
  }
  state.edicts = state.edicts.filter((x) => x.until > Y);
  const scores = Object.fromEntries(state.ids.map((id) => [id, C(id).score]));
  // 僵局计数：连续多少年没有一块地易主（无尽模式的兜底用）
  state.quiet = Object.values(state.regions).map((r) => r.owner || '').join(',') === owners0 ? (state.quiet || 0) + 1 : 0;
  state.year = Y + 1;
  const win = checkVictory(state, Y);
  if (win) {
    state.winner = win;
    state.over = true;
    add('victory', win.text, [win.id].filter(Boolean));
  }
  if (!state.over && state.endless) extendEvents(state.seed, state.ids, state.events, state.year);
  return { state, record: { year: Y, chronicle: chron, battles, trades, scores, feedback: fb } };
}

// 年底的胜负判定。返回 { id, type, year, text }，没人获胜返回 null
export function checkVictory(state, Y) {
  const C = (id) => state.cities[id];
  const nm = (id) => C(id).name;
  const live = alive(state);
  const byScore = (list) => list.slice().sort((a, b) => C(b).score - C(a).score || C(b).prestige - C(a).prestige || state.ids.indexOf(a) - state.ids.indexOf(b));
  if (live.length === 1) {
    const id = live[0];
    // 本局没开征服霸业时，最后的幸存者照样获胜，但记作积分胜利（胜利方式只出现本局启用的霸业）
    if (!victoryOn(state, 'conquest')) return { id, type: 'score', year: Y, text: `其余城邦的首都都已陷落，${nm(id)}成为岛上最后的城邦。本局没有启用${VICTORIES.conquest.name}，史官按积分胜利记下桂冠。` };
    return { id, type: 'conquest', year: Y, text: `${VICTORIES.conquest.name}！其余城邦的首都都已陷落，${nm(id)}成为岛上唯一的城邦。` };
  }
  if (live.length === 0) {
    const id = byScore(state.ids)[0];
    return { id, type: 'score', year: Y, text: `最后的城邦同归于尽，史官按得分把桂冠记在${nm(id)}名下。` };
  }
  const cands = [];
  for (const id of live) {
    const c = C(id);
    if (victoryOn(state, 'arcane') && (c.ascension || 0) >= WIN.ascension) cands.push({ id, type: 'arcane', text: `${VICTORIES.arcane.name}！${nm(id)}的星界之门完全开启，全城沐浴在星光里升上天穹（飞升进度 ${c.ascension}）。` });
    if (victoryOn(state, 'council') && (c.seals || 0) >= WIN.seals) cands.push({ id, type: 'council', text: `${VICTORIES.council.name}！${nm(id)}集齐 ${c.seals} 枚盟主印，列国奉其为盟主。` });
    if (victoryOn(state, 'faith') && (c.faithYears || 0) >= WIN.faithYears) cands.push({ id, type: 'faith', text: `${VICTORIES.faith.name}！${nm(id)}的教义连续 ${c.faithYears} 年在全岛每座城邦占主导，万民圣堂成了群岛的信仰中心。` });
    if (victoryOn(state, 'trade') && (c.tradeYears || 0) >= WIN.tradeYears) cands.push({ id, type: 'trade', text: `${VICTORIES.trade.name}！${nm(id)}连续 ${c.tradeYears} 年握住全岛每一条商路，金库里堆满了 ${c.gold} 金，诸城的买卖都要经过它的港口。` });
    if (victoryOn(state, 'renown') && (c.renown || 0) >= WIN.renownYears) cands.push({ id, type: 'renown', text: `${VICTORIES.renown.name}！${nm(id)}的声望连续 ${c.renown} 年冠绝全岛（${c.prestige}），各国使节络绎不绝前来朝贺。` });
  }
  if (cands.length) {
    const order = byScore([...new Set(cands.map((x) => x.id))]);
    const w = cands.find((x) => x.id === order[0]);
    const also = cands.filter((x) => x.id !== w.id);
    return { id: w.id, type: w.type, year: Y, text: w.text + (also.length ? `（同一年${also.map((x) => `${nm(x.id)}也达成了${VICTORIES[x.type].name}`).join('，')}，按得分${nm(w.id)}更高。）` : '') };
  }
  // 无尽模式兜底：第 STALEMATE.from 年以后，连续 STALEMATE.quiet 年没有一块地易主，就当天下僵持，按得分收场
  if (state.endless && Y >= STALEMATE.from && (state.quiet || 0) >= STALEMATE.quiet) {
    const id = byScore(live)[0];
    const second = byScore(live)[1];
    const margin = round1(C(id).score - (second ? C(second).score : 0));
    return { id, type: 'score', year: Y, text: `天下僵持 ${state.quiet} 年，再无一寸土地易主，也无人能成就霸业。史官就此收笔，按得分把桂冠记在${nm(id)}名下（领先 ${margin} 分）。` };
  }
  const limit = state.endless ? ENDLESS_SAFETY : state.years;
  if (Y >= limit) {
    const id = byScore(live)[0];
    const second = byScore(live)[1];
    const margin = round1(C(id).score - (second ? C(second).score : 0));
    return { id, type: 'score', year: Y, text: state.endless
      ? `第 ${Y} 年过去，仍没有城邦达成霸业。史官合上了最后一卷，按得分把桂冠记在${nm(id)}名下（领先 ${margin} 分）。`
      : `${Y} 年期满，无人达成霸业。按得分，${nm(id)}以 ${margin} 分的优势领先，称霸全岛。` };
  }
  return null;
}

function tradeProblem(state, o) {
  const a = state.cities[o.from], b = state.cities[o.to];
  for (const k of ['gold', 'food', 'mana']) {
    if (a[k] < o.give[k]) return `${a.name}的${{ gold: '金币', food: '粮食', mana: '法力' }[k]}不够`;
    if (b[k] < o.get[k]) return `${b.name}的${{ gold: '金币', food: '粮食', mana: '法力' }[k]}不够`;
  }
  for (const r of o.give.regions) if (state.regions[r].owner !== o.from || state.regions[r].type === 'capital') return `${state.regions[r].name}已经不归${a.name}了`;
  for (const r of o.get.regions) if (state.regions[r].owner !== o.to || state.regions[r].type === 'capital') return `${state.regions[r].name}已经不归${b.name}了`;
  return null;
}

export function bundleText(state, b) {
  const parts = [];
  if (b.gold) parts.push(`${b.gold} 金`);
  if (b.food) parts.push(`${b.food} 粮`);
  if (b.mana) parts.push(`${b.mana} 法力`);
  for (const r of b.regions || []) parts.push(`${r} ${state.regions[r].name}`);
  return parts.length ? parts.join('、') : '（什么也没有）';
}
