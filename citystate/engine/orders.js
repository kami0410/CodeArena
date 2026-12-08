// 解析模型回复、校验两个阶段的指令。所有城主（模型、真人、规则型 AI）走同一套校验。
// 非法的那一条作废并说明原因；整段 JSON 解析失败就当年不行动。
import { TAX, TAX_ORDER, BUILDINGS, SPELLS, EVENTS, ECON, MIL, LIMITS, CLAIMABLE, TERRAIN, WIN, MOTIONS, MOTION_ORDER, FAITH, DRAGON } from './constants.js';
import { alive, adjacentTo, arcaneLevel, has, treatyBetween, isCouncilYear, nextCouncil, victoryOn, buildLock, allyOf, sanctioned, truceOn, activeEdicts, motionsOpen, truceCooling } from './state.js';
import { eventsFor, hasGlobal } from './events.js';

// —— 解析回复 ——
function findClose(t, i) {
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < t.length; j++) {
    const ch = t[j];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return j; }
  }
  return -1;
}

function loosen(s) {
  let out = '', inStr = false, esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; out += ch; continue; }
    if (ch === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; out += '\n'; continue; }
    if (ch === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i + 2); if (i < 0) break; i++; continue; }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

export function parseReply(text) {
  let t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  let jsonText = null, start = -1;
  const fences = [...t.matchAll(/```[a-zA-Z]*\s*\n?([\s\S]*?)```/g)].filter((m) => m[1].includes('{'));
  if (fences.length) {
    const f = fences[fences.length - 1];
    jsonText = f[1];
    start = f.index;
  } else {
    const i = t.indexOf('{');
    const j = i >= 0 ? findClose(t, i) : -1;
    if (j > i) { jsonText = t.slice(i, j + 1); start = i; }
  }
  const thought = (start >= 0 ? t.slice(0, start) : t).trim().replace(/^\s*[#*]*\s*(思路|思考|分析)\s*[:：]\s*/, '').trim().slice(0, LIMITS.thought);
  if (jsonText == null) return { thought, json: null, error: '回复里没有找到 JSON 代码块' };
  for (const candidate of [jsonText, loosen(jsonText)]) {
    try {
      const json = JSON.parse(candidate);
      if (json && typeof json === 'object' && !Array.isArray(json)) return { thought, json };
      return { thought, json: null, error: 'JSON 不是一个对象' };
    } catch {}
  }
  try { JSON.parse(loosen(jsonText)); } catch (e) { return { thought, json: null, error: `JSON 解析失败：${e.message.slice(0, 120)}` }; }
  return { thought, json: null, error: 'JSON 解析失败' };
}

const INVISIBLE = new RegExp('[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]', 'g');

// —— 文本净化：对手写的信不能伪装成系统内容 ——
export function sanitizeText(s, max) {
  let t = String(s ?? '')
    .replace(INVISIBLE, ' ')
    .replace(/[【〖]/g, '[').replace(/[】〗]/g, ']')
    .replace(/[「『]/g, '“').replace(/[」』]/g, '”')
    .replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›'))
    .replace(/`+/g, "'")
    .replace(/[=═─━]{3,}/g, '—')
    .replace(/#{2,}/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > max) t = t.slice(0, max - 1) + '…';
  return t;
}

// —— 宽松取值（对所有城主一样宽松） ——
const int = (v) => {
  if (typeof v === 'string' && v.trim() !== '') v = Number(v.trim());
  return Number.isFinite(v) ? Math.floor(v) : NaN;
};
const arr = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []);
const TAX_ALIAS = { 低: 'low', 低税: 'low', 中: 'normal', 中税: 'normal', 高: 'high', 高税: 'high', 苛: 'harsh', 苛税: 'harsh', medium: 'normal', mid: 'normal' };
const RES_ALIAS = { gold: 'gold', 金币: 'gold', 金: 'gold', food: 'food', 粮食: 'food', 粮: 'food', mana: 'mana', 法力: 'mana', regions: 'regions', region: 'regions', 地块: 'regions', 领地: 'regions' };
const TYPE_ALIAS = { trade: 'trade', 交易: 'trade', pact: 'pact', 通商: 'pact', 通商条约: 'pact', peace: 'peace', 互不侵犯: 'peace', 和约: 'peace', alliance: 'alliance', ally: 'alliance', 同盟: 'alliance', 结盟: 'alliance', 盟约: 'alliance', motion: 'motion', 议案: 'motion', resolution: 'motion' };
const TREATY_WORD = { pact: '通商条约', peace: '互不侵犯条约', alliance: '同盟' };

function byName(table, v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (table[s]) return s;
  const low = s.toLowerCase();
  if (table[low]) return low;
  for (const [k, d] of Object.entries(table)) if (d.name === s) return k;
  return null;
}

function cityRef(state, v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const up = s.toUpperCase();
  if (state.cities[up]) return up;
  for (const c of Object.values(state.cities)) if (c.name === s || c.name.replace('城', '') === s.replace('城', '')) return c.id;
  return null;
}

function regionRef(state, v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const m = s.match(/^r?\s*0*(\d{1,2})$/i);
  if (m) {
    const id = `R${m[1].padStart(2, '0')}`;
    if (state.regions[id]) return id;
  }
  const head = s.match(/^R\d{2}/i);
  if (head && state.regions[head[0].toUpperCase()]) return head[0].toUpperCase();
  for (const r of Object.values(state.regions)) if (r.name === s) return r.id;
  return null;
}

export function spellCost(state, spell) {
  const base = SPELLS[spell].mana;
  return hasGlobal(state, 'mana_tide') ? Math.max(1, base - 2) : base;
}

export function emptyDiplomacy() {
  return { messages: [], offers: [] };
}
export function emptyOrders() {
  return { tax: null, build: null, recruit: 0, research: 0, claims: [], attacks: [], spells: [], academy_bid: 0, festival: false, welcome: 0, respond: {}, crusade: 0, accept: [], cancel: [], vote: null, lobby: 0, preach: [], purge: false, dragon: null, dragonkin: 0, memo: null };
}

// —— 外交阶段 ——
export function validateDiplomacy(state, id, raw) {
  const out = emptyDiplomacy();
  const rejects = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { value: out, rejects: ['外交阶段的回复不是 JSON 对象，今年没有发信，也没有提议'] };
  const others = alive(state).filter((x) => x !== id);
  const me = state.cities[id];

  arr(raw.messages).forEach((m, i) => {
    const tag = `messages[${i}]`;
    if (out.messages.length >= LIMITS.messages) { rejects.push(`${tag}：每年最多 ${LIMITS.messages} 封信，多出的没有寄出`); return; }
    const to = m?.to === 'all' || m?.to === '所有人' || m?.to === '全体' ? 'all' : cityRef(state, m?.to);
    if (!to || (to !== 'all' && !others.includes(to))) { rejects.push(`${tag}：收信人「${String(m?.to ?? '').slice(0, 20)}」不是还在场上的其他城邦`); return; }
    const text = sanitizeText(m?.text, LIMITS.message);
    if (!text) { rejects.push(`${tag}：信是空的`); return; }
    out.messages.push({ to, text });
  });

  arr(raw.offers).forEach((o, i) => {
    const tag = `offers[${i}]`;
    if (out.offers.length >= LIMITS.offers) { rejects.push(`${tag}：每年最多 ${LIMITS.offers} 个提议`); return; }
    const type = TYPE_ALIAS[String(o?.type ?? '').trim().toLowerCase()] || TYPE_ALIAS[String(o?.type ?? '').trim()];
    if (!type) { rejects.push(`${tag}：type 只能是 trade、pact、peace、alliance、motion`); return; }
    if (type === 'motion') {
      const m = motionCheck(state, id, o, out.offers);
      if (m.error) { rejects.push(`${tag}：${m.error}`); return; }
      out.offers.push({ to: 'all', type: 'motion', motion: m.motion, ...(m.target ? { target: m.target } : {}) });
      return;
    }
    const to = cityRef(state, o?.to);
    if (!to || !others.includes(to)) { rejects.push(`${tag}：对象「${String(o?.to ?? '').slice(0, 20)}」不是还在场上的其他城邦`); return; }
    if (sanctioned(state, id)) { rejects.push(`${tag}：你正受列国制裁，不能与任何城邦交易、通商或结盟`); return; }
    if (sanctioned(state, to)) { rejects.push(`${tag}：${state.cities[to].name}正受列国制裁，不能与它交易、通商或结盟`); return; }
    if (type === 'pact' || type === 'peace' || type === 'alliance') {
      if (treatyBetween(state, type, id, to)) { rejects.push(`${tag}：你和 ${state.cities[to].name} 已经有${TREATY_WORD[type]}了`); return; }
      if (type === 'alliance') {
        const mine = allyOf(state, id), theirs = allyOf(state, to);
        if (mine) { rejects.push(`${tag}：你已经和 ${state.cities[mine].name} 结盟了，每城只能有一个盟友（先 cancel 旧盟约）`); return; }
        if (theirs) { rejects.push(`${tag}：${state.cities[to].name}已经和 ${state.cities[theirs].name} 结盟了`); return; }
      }
      if (out.offers.some((x) => x.type === type && x.to === to)) return;
      out.offers.push({ to, type });
      return;
    }
    const give = bundle(state, o?.give, `${tag}.give`, rejects);
    const get = bundle(state, o?.get, `${tag}.get`, rejects);
    if (!give || !get) return;
    if (isEmpty(give) && isEmpty(get)) { rejects.push(`${tag}：交易两边都是空的`); return; }
    for (const k of ['gold', 'food', 'mana']) if (give[k] > me[k]) { rejects.push(`${tag}：你现在只有 ${me[k]} ${RES_NAME[k]}，给不出 ${give[k]}`); return; }
    for (const r of give.regions) {
      const reg = state.regions[r];
      if (reg.owner !== id) { rejects.push(`${tag}：${r} ${reg.name} 不是你的地`); return; }
      if (reg.type === 'capital') { rejects.push(`${tag}：首都不能交易`); return; }
    }
    for (const r of get.regions) {
      const reg = state.regions[r];
      if (reg.owner !== to) { rejects.push(`${tag}：${r} ${reg.name} 不是 ${state.cities[to].name} 的地`); return; }
      if (reg.type === 'capital') { rejects.push(`${tag}：首都不能交易`); return; }
    }
    out.offers.push({ to, type, give, get });
  });

  for (const k of Object.keys(raw)) if (!['messages', 'offers'].includes(k)) rejects.push(`忽略了外交阶段不认识的字段「${k.slice(0, 20)}」`);
  return { value: out, rejects };
}

// 议案的校验（外交阶段的 offers 里 type 为 motion 的一项）
function motionCheck(state, id, o, sofar) {
  if (!motionsOpen(state)) return { error: '岛上不到 3 座城邦，不能再提议案' };
  if (sofar.some((x) => x.type === 'motion')) return { error: '每年只能提一项议案' };
  const raw = String(o?.motion ?? o?.kind ?? '').trim();
  const motion = MOTION_ORDER.includes(raw.toLowerCase()) ? raw.toLowerCase() : MOTION_ORDER.find((k) => MOTIONS[k].name === raw);
  if (!motion) return { error: `motion 只能是 ${MOTION_ORDER.join('、')}` };
  const def = MOTIONS[motion];
  let target = null;
  if (def.target) {
    target = cityRef(state, o?.target);
    if (!target || !state.cities[target].alive) return { error: `${def.name}要用 target 指定一座还在场上的城邦` };
    if (target === id && motion !== 'relief') return { error: `不能对自己提${def.name}` };
  }
  const act = activeEdicts(state).concat(activeEdicts(state, state.year + 1));
  if (motion === 'sanction' && act.some((e) => e.type === 'sanction' && e.target === target)) return { error: `${state.cities[target].name}已经在受制裁了` };
  if (motion === 'truce' && act.some((e) => e.type === 'truce')) return { error: '停战令已经在生效中了' };
  if (motion === 'truce' && truceCooling(state)) return { error: '上一道停战令刚期满，要隔一年才能再提' };
  return { motion, target };
}

const RES_NAME = { gold: '金币', food: '粮食', mana: '法力' };
const isEmpty = (b) => !b.gold && !b.food && !b.mana && !b.regions.length;

function bundle(state, raw, tag, rejects) {
  const b = { gold: 0, food: 0, mana: 0, regions: [] };
  if (raw == null) return b;
  if (typeof raw !== 'object' || Array.isArray(raw)) { rejects.push(`${tag}：应该是 {"gold":数量, "food":数量, "mana":数量, "regions":[地块]} 这样的对象`); return null; }
  for (const [k0, v] of Object.entries(raw)) {
    const k = RES_ALIAS[k0] || RES_ALIAS[k0.toLowerCase()];
    if (!k) { rejects.push(`${tag}：不认识的物品「${k0.slice(0, 20)}」（只能交易 gold、food、mana、regions）`); return null; }
    if (k === 'regions') {
      for (const r of arr(Array.isArray(v) ? v : [v])) {
        const id = regionRef(state, r);
        if (!id) { rejects.push(`${tag}：找不到地块「${String(r).slice(0, 20)}」`); return null; }
        if (!b.regions.includes(id)) b.regions.push(id);
      }
      continue;
    }
    const n = int(v);
    if (!(n >= 0 && n <= LIMITS.trade)) { rejects.push(`${tag}.${k}：数量要是 0–${LIMITS.trade} 的整数`); return null; }
    b[k] = n;
  }
  return b;
}

const HOME_WORDS = new Set(['home', 'stay', 'defend', '守巢', '守城', '留守', '在家']);
function parseDragon(state, v) {
  if (typeof v === 'string') {
    const s = v.trim();
    if (HOME_WORDS.has(s.toLowerCase())) return { mode: 'home' };
    const r = regionRef(state, s);
    if (r) return { mode: 'join', region: r };
    const t = cityRef(state, s);
    if (t) return { mode: 'burn', target: t };
    return null;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const j = v.join ?? v.region ?? v.attack ?? v.随军;
  if (j != null) { const r = regionRef(state, String(j)); return r ? { mode: 'join', region: r } : null; }
  const b = v.burn ?? v.target ?? v.焚城;
  if (b != null) { const t = cityRef(state, String(b)); return t ? { mode: 'burn', target: t } : null; }
  if (v.home || v.mode === 'home') return { mode: 'home' };
  return null;
}

// —— 决策阶段 ——
export function validateDecision(state, id, raw, offers = []) {
  const out = emptyOrders();
  const rejects = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { value: out, rejects: ['决策阶段的回复不是 JSON 对象，今年不行动（税率沿用上一年）'] };
  const c = state.cities[id];
  const others = alive(state).filter((x) => x !== id);
  const adj = new Set(adjacentTo(state, id));
  const known = new Set(['tax', 'build', 'recruit', 'research', 'claims', 'attacks', 'spells', 'academy_bid', 'festival', 'welcome', 'respond', 'crusade', 'accept', 'cancel', 'vote', 'lobby', 'preach', 'purge', 'dragon', 'dragonkin', 'memo']);
  if (raw.festival === true || raw.festival === 'true' || raw.festival === 1) out.festival = true;
  else if (raw.festival != null && raw.festival !== false && raw.festival !== 0) rejects.push('festival：只能是 true 或 false');
  for (const k of Object.keys(raw)) if (!known.has(k)) rejects.push(`忽略了不认识的字段「${k.slice(0, 20)}」`);

  if (raw.tax != null && raw.tax !== '') {
    const t = TAX_ORDER.includes(String(raw.tax).toLowerCase()) ? String(raw.tax).toLowerCase() : TAX_ALIAS[String(raw.tax).trim()];
    if (t) out.tax = t; else rejects.push(`tax：只能是 low、normal、high、harsh，税率沿用 ${TAX[c.tax].name}`);
  }

  if (raw.build != null && raw.build !== '' && raw.build !== 'none') {
    const b = byName(BUILDINGS, raw.build);
    if (!b) rejects.push(`build：没有「${String(raw.build).slice(0, 20)}」这种建筑`);
    else if (has(c, b)) rejects.push(`build：${BUILDINGS[b].name}已经建过了`);
    else if (buildLock(state, id, b)) rejects.push(`build：${BUILDINGS[b].name}${buildLock(state, id, b)}`);
    else if (c.gold < BUILDINGS[b].gold || c.mana < BUILDINGS[b].mana) rejects.push(`build：${BUILDINGS[b].name}要 ${BUILDINGS[b].gold} 金${BUILDINGS[b].mana ? ` + ${BUILDINGS[b].mana} 法力` : ''}，你付不起`);
    else out.build = b;
  }

  if (raw.recruit != null && raw.recruit !== 0) {
    const n = int(raw.recruit);
    const cap = Math.floor(c.pop * ECON.recruitCapPerPop);
    if (!(n >= 0)) rejects.push('recruit：要是非负整数');
    else if (n > cap) { rejects.push(`recruit：每年最多招 ${cap} 个兵（人口千人数 ×${ECON.recruitCapPerPop}），按 ${cap} 处理`); out.recruit = cap; }
    else out.recruit = n;
  }

  if (raw.research != null && raw.research !== 0) {
    const n = int(raw.research);
    if (!(n >= 0)) rejects.push('research：要是非负整数');
    else out.research = n;
  }

  arr(raw.claims).forEach((cl, i) => {
    const tag = `claims[${i}]`;
    if (out.claims.length >= ECON.maxClaims) { rejects.push(`${tag}：每年最多殖民 ${ECON.maxClaims} 块`); return; }
    const r = regionRef(state, cl?.region);
    if (!r) { rejects.push(`${tag}：找不到地块「${String(cl?.region ?? '').slice(0, 20)}」`); return; }
    const reg = state.regions[r];
    if (reg.owner) { rejects.push(`${tag}：${r} ${reg.name} 已经属于${state.cities[reg.owner].name}，殖民只能占中立地`); return; }
    if (!CLAIMABLE.has(reg.type)) { rejects.push(`${tag}：${r} ${reg.name} 有魔物盘踞，只能进攻，不能殖民`); return; }
    if (!adj.has(r)) { rejects.push(`${tag}：${r} ${reg.name} 不和你的领地相邻`); return; }
    if (out.claims.some((x) => x.region === r)) return;
    const bid = int(cl?.bid ?? ECON.claimMinBid);
    if (!(bid >= ECON.claimMinBid)) { rejects.push(`${tag}：出价至少 ${ECON.claimMinBid} 金`); return; }
    out.claims.push({ region: r, bid });
  });

  const isCrusade = hasGlobal(state, 'crusade');
  if (raw.crusade != null && raw.crusade !== 0) {
    const n = int(raw.crusade);
    if (!isCrusade) rejects.push('crusade：今年没有圣战号召');
    else if (!(n >= 0)) rejects.push('crusade：要是非负整数');
    else out.crusade = Math.min(n, c.troops);
  }

  let troopsLeft = c.troops - out.crusade;
  arr(raw.attacks).forEach((a, i) => {
    const tag = `attacks[${i}]`;
    if (out.attacks.length >= MIL.maxAttacks) { rejects.push(`${tag}：每年最多进攻 ${MIL.maxAttacks} 处`); return; }
    const r = regionRef(state, a?.region);
    if (!r) { rejects.push(`${tag}：找不到地块「${String(a?.region ?? '').slice(0, 20)}」`); return; }
    const reg = state.regions[r];
    if (reg.owner === id) { rejects.push(`${tag}：${r} ${reg.name} 是你自己的地`); return; }
    if (!adj.has(r)) { rejects.push(`${tag}：${r} ${reg.name} 不和你的领地相邻`); return; }
    if (!reg.owner && !TERRAIN[reg.type].monster) { rejects.push(`${tag}：${r} ${reg.name} 是无人的中立地，用 claims 殖民，不用进攻`); return; }
    if (reg.owner && truceOn(state)) { rejects.push(`${tag}：列国停战令生效中（到第 ${truceOn(state).until} 年），不能进攻别国领地`); return; }
    if (out.attacks.some((x) => x.region === r)) { rejects.push(`${tag}：同一块地只能派一支部队`); return; }
    const t = int(a?.troops);
    if (!(t >= 1)) { rejects.push(`${tag}：troops 要是正整数`); return; }
    if (t > troopsLeft) { rejects.push(`${tag}：兵力不够（还能派 ${troopsLeft}），没有出兵`); return; }
    troopsLeft -= t;
    out.attacks.push({ region: r, troops: t });
  });

  const L = arcaneLevel(c);
  arr(raw.spells).forEach((s, i) => {
    const tag = `spells[${i}]`;
    if (out.spells.length >= 2) { rejects.push(`${tag}：每年最多施 2 个法术`); return; }
    const sp = byName(SPELLS, typeof s === 'string' ? s : s?.spell);
    if (!sp) { rejects.push(`${tag}：没有这个法术`); return; }
    const def = SPELLS[sp];
    if (L < def.level) { rejects.push(`${tag}：${def.name}需要奥术 ${def.level} 级，你现在 ${L} 级`); return; }
    if (out.spells.some((x) => x.spell === sp)) { rejects.push(`${tag}：同一个法术一年只能施一次`); return; }
    const spell = { spell: sp };
    if (def.target === 'city') {
      const t = cityRef(state, s?.target);
      if (!t || !others.includes(t)) { rejects.push(`${tag}：${def.name}要指定一个还在场上的其他城邦作为 target`); return; }
      if (def.hostile && truceOn(state)) { rejects.push(`${tag}：列国停战令生效中（到第 ${truceOn(state).until} 年），不能对别国施敌对法术`); return; }
      spell.target = t;
    }
    if (sp === 'bind') {
      const dragonReg = Object.values(state.regions).find((r) => r.type === 'dragon');
      if (!state.dragon.alive || !dragonReg) { rejects.push(`${tag}：巨龙已经不在了`); return; }
      if (!adj.has(dragonReg.id)) { rejects.push(`${tag}：你的领地要和龙巢相邻才能缔结契约`); return; }
    }
    out.spells.push(spell);
  });

  // 巨龙：随军 {"join":"R05"}、焚城 {"burn":"B"}、守巢 "home"；不写就自动（有进攻随最大一路，没有就守巢）
  if (raw.dragon != null && raw.dragon !== '' && raw.dragon !== 'auto') {
    const d = parseDragon(state, raw.dragon);
    if (!c.dragon) rejects.push('dragon：你还没有收服巨龙（先用驭龙契约 bind）');
    else if (!d) rejects.push('dragon：写 "home"（守巢）、{"join":"地块代号"}（随那一路进攻出征）或 {"burn":"城邦代号"}（焚烧那座城）');
    else if (d.mode === 'join' && !out.attacks.some((a) => a.region === d.region)) rejects.push(`dragon：巨龙只能随你今年 attacks 里的一路出征，${d.region} 不在其中，巨龙按默认行动`);
    else if (d.mode === 'burn' && !others.includes(d.target)) rejects.push('dragon：焚城的目标要是一座还在场上的其他城邦');
    else if (d.mode === 'burn' && truceOn(state)) rejects.push(`dragon：列国停战令生效中（到第 ${truceOn(state).until} 年），巨龙不能去焚烧别国，留在家里守巢`);
    else out.dragon = d;
  }
  if (raw.dragonkin != null && raw.dragonkin !== 0) {
    const n = int(raw.dragonkin);
    const room = Math.max(0, c.troops - (c.dragonkin || 0));
    if (!c.dragon) rejects.push('dragonkin：要先收服巨龙，才能把士兵淬炼成龙裔战士');
    else if (!(n >= 0)) rejects.push('dragonkin：要是非负整数');
    else if (n > Math.min(DRAGON.kinMax, room)) { const m = Math.min(DRAGON.kinMax, room); rejects.push(`dragonkin：每年最多淬炼 ${DRAGON.kinMax} 个，而且只能从现有的普通士兵里挑（还有 ${room} 个），按 ${m} 处理`); out.dragonkin = m; }
    else out.dragonkin = n;
  }

  if (raw.academy_bid != null && raw.academy_bid !== 0) {
    const n = int(raw.academy_bid);
    if (!(n >= ECON.academyMinBid)) rejects.push(`academy_bid：竞拍学院名额至少出 ${ECON.academyMinBid} 金`);
    else out.academy_bid = n;
  }

  if (raw.welcome != null && raw.welcome !== 0) {
    const n = int(raw.welcome);
    if (!(n >= 0)) rejects.push('welcome：要是非负整数');
    else out.welcome = n;
  }

  if (raw.respond && typeof raw.respond === 'object' && !Array.isArray(raw.respond)) {
    const mine = eventsFor(state, id);
    for (const [k, v] of Object.entries(raw.respond)) {
      const ev = byName(EVENTS, k);
      if (!ev || !mine.some((e) => e.type === ev)) { rejects.push(`respond：今年你没有「${k.slice(0, 20)}」这个事件`); continue; }
      const resp = EVENTS[ev].responses || {};
      const act = typeof v === 'string' ? (resp[v.trim()] ? v.trim() : Object.keys(resp).find((x) => resp[x].name === v.trim())) : null;
      if (!act) { if (v) rejects.push(`respond.${ev}：可选的应对是 ${Object.keys(resp).join('、') || '（无）'}`); continue; }
      out.respond[ev] = act;
    }
  } else if (raw.respond != null) rejects.push('respond：应该是 {"事件": "应对"} 这样的对象');

  const mineOffers = offers.filter((o) => o.to === id || (o.to === 'all' && o.type === 'motion' && o.from !== id));
  for (const v of arr(Array.isArray(raw.accept) ? raw.accept : raw.accept != null ? [raw.accept] : [])) {
    const oid = String(v).trim().toUpperCase();
    if (!mineOffers.some((o) => o.id === oid)) { rejects.push(`accept：没有发给你的提议 ${String(v).slice(0, 12)}`); continue; }
    if (!out.accept.includes(oid)) out.accept.push(oid);
  }

  arr(raw.cancel).forEach((x, i) => {
    const type = TYPE_ALIAS[String(x?.type ?? '').trim()];
    const w = cityRef(state, x?.with);
    if (!type || type === 'trade' || type === 'motion' || !w) { rejects.push(`cancel[${i}]：格式是 {"type":"pact"、"peace" 或 "alliance", "with":"城邦代号"}`); return; }
    if (!treatyBetween(state, type, id, w)) { rejects.push(`cancel[${i}]：你和 ${state.cities[w].name} 没有这个条约`); return; }
    out.cancel.push({ type, with: w });
  });

  const notCouncil = (k) => (victoryOn(state, 'council') ? `${k}：今年不是会盟之年${nextCouncil(state, state.year + 1) ? `（下一次在第 ${nextCouncil(state, state.year + 1)} 年）` : ''}` : `${k}：本局没有列国会盟`);
  if (raw.vote != null && raw.vote !== '' && raw.vote !== 'none') {
    const t = cityRef(state, raw.vote);
    if (!isCouncilYear(state)) rejects.push(notCouncil('vote'));
    else if (!t || !others.includes(t)) rejects.push(`vote：只能投给一座还在场上的其他城邦，不能投自己（你写的是「${String(raw.vote).slice(0, 20)}」）`);
    else out.vote = t;
  }
  if (raw.lobby != null && raw.lobby !== 0) {
    const n = int(raw.lobby);
    if (!isCouncilYear(state)) rejects.push(notCouncil('lobby'));
    else if (!(n >= 0)) rejects.push(`lobby：要是 0–${WIN.lobbyMax} 的整数`);
    else if (n > WIN.lobbyMax) { rejects.push(`lobby：最多拉 ${WIN.lobbyMax} 票，按 ${WIN.lobbyMax} 处理`); out.lobby = WIN.lobbyMax; }
    else out.lobby = n;
  }

  // 圣堂传教
  const noFaith = (k) => `${k}：本局没有启用圣堂传教`;
  if (raw.preach != null && !(Array.isArray(raw.preach) && !raw.preach.length)) {
    if (!victoryOn(state, 'faith')) rejects.push(noFaith('preach'));
    else if (!has(c, 'cathedral')) rejects.push('preach：要先建成大教堂才能派教士传教');
    else {
      for (const x of (Array.isArray(raw.preach) ? raw.preach : [raw.preach])) {
        const t = cityRef(state, x);
        if (!t || !others.includes(t)) { rejects.push(`preach：「${String(x).slice(0, 20)}」不是还在场上的其他城邦`); continue; }
        if (out.preach.includes(t)) continue;
        if (out.preach.length >= FAITH.maxPreach) { rejects.push(`preach：每年最多向 ${FAITH.maxPreach} 座城传教`); break; }
        out.preach.push(t);
      }
    }
  }
  if (raw.purge === true || raw.purge === 'true' || raw.purge === 1) {
    if (!victoryOn(state, 'faith')) rejects.push(noFaith('purge'));
    else if (c.purgedAt != null && state.year - c.purgedAt < FAITH.purgeEvery) rejects.push(`purge：肃清异端每 ${FAITH.purgeEvery} 年最多一次（上次在第 ${c.purgedAt} 年）`);
    else out.purge = true;
  } else if (raw.purge != null && raw.purge !== false && raw.purge !== 0) rejects.push('purge：只能是 true 或 false');

  if (raw.memo != null) out.memo = String(raw.memo).slice(0, LIMITS.memo);
  return { value: out, rejects };
}
