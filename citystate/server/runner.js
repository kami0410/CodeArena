// 对局循环：每年先外交、再决策，调用模型（或规则型城主、真人），校验指令，结算，存档，推送实时事件。
import { EventEmitter } from 'node:events';
import { createState, alive, arcaneLevel, owned, adjacentTo, treatiesOf, partnerOf, isCouncilYear, nextCouncil, buildLock, buildable, victoryOn, allyOf, motionsOpen, activeEdicts, truceOn, sanctioned, scoreOf } from '../engine/state.js';
import { scenarioById } from '../engine/scenarios.js';
import { CHAMPS, enableChampions, tourneyPlan } from '../engine/duel.js';
import { runDuels, runTourney } from './duels.js';
import { makeReport } from '../engine/report.js';
import { rulesText } from '../engine/rules.js';
import { parseReply, validateDiplomacy, validateDecision, emptyDiplomacy, emptyOrders, spellCost } from '../engine/orders.js';
import { collectDiplomacy } from '../engine/turn.js';
import { resolveYear } from '../engine/resolve.js';
import { BOTS } from '../engine/steward.js';
import { rollPersona, personaLabel, wrapAgent } from '../engine/persona.js';
import { eventsFor, hasGlobal } from '../engine/events.js';
import { SEATS, MIN_PLAYERS, MAX_PLAYERS, MIN_YEARS, MAX_YEARS, TERRAIN, CLAIMABLE, BUILDINGS, BUILD_ORDER, SPELLS, SPELL_ORDER, EVENTS, ECON, LIMITS, VICTORY_ORDER, WIN, FAITH, DRAGON, ERA_LAWS } from '../engine/constants.js';
import { randomSeed } from '../engine/rng.js';
import { botThink } from './bot-pool.js';
import { newId, saveGame, loadGame, loadGameHead, gameStamp, listGameIds, deleteGame, addUsage, getUsage } from './store.js';

export const events = new EventEmitter();
const RULES = rulesText();
const live = new Map(); // id -> { game, abort, humans: Map(seat -> { seat, phase, report, offers, inbox, resolve }) }
const resumeTimers = new Map(); // id -> 网络暂停后自动续跑的定时器

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 估算 token：中日韩字符约 0.65 token，其余约 0.28 token
export function estTokens(text) {
  let cjk = 0;
  for (const ch of text) if (ch.charCodeAt(0) > 0x2e80) cjk++;
  return Math.round(cjk * 0.65 + (text.length - cjk) * 0.28);
}

export function snapshot(state) {
  const cities = {};
  for (const id of state.ids) {
    const c = state.cities[id];
    cities[id] = {
      gold: c.gold, food: c.food, mana: c.mana, pop: c.pop, stability: c.stability, troops: c.troops, prestige: c.prestige,
      research: c.research, arcane: arcaneLevel(c), buildings: c.buildings.slice(), tax: c.tax, alive: c.alive, dragon: c.dragon, dragonkin: c.dragonkin || 0,
      score: c.score, regions: owned(state, id).length, eliminatedYear: c.eliminatedYear,
      ascension: c.ascension || 0, seals: c.seals || 0, renown: c.renown || 0,
      ...(c.faith ? { faith: { ...c.faith }, faithYears: c.faithYears || 0 } : {}), ...(c.tradeYears ? { tradeYears: c.tradeYears } : {}),
    };
  }
  const owners = {}, types = {};
  for (const r of Object.values(state.regions)) { owners[r.id] = r.owner; types[r.id] = r.type; }
  return { year: state.year, cities, owners, types, treaties: state.treaties.map((t) => ({ ...t })), edicts: (state.edicts || []).map((e) => ({ ...e })), dragon: { ...state.dragon }, winner: state.winner ? { ...state.winner } : null };
}

function seatLabel(s, deps) {
  if (s.kind === 'bot') return BOTS[s.bot]?.name || s.bot;
  if (s.kind === 'human') return s.name || '亲自执政';
  const p = deps.providers.getProvider(s.provider);
  return `${s.model || p?.model || '?'}`;
}

export function normalizeConfig(body, deps) {
  // 剧本关：席位、年数、霸业、种子都由剧本定，真人坐 A 座
  if (body.scenario) {
    const sc = scenarioById(String(body.scenario));
    if (!sc) throw new Error('没有这个剧本');
    const cfg = normalizeConfig({
      ...body, scenario: null, personas: false, seed: sc.seed, years: sc.years, mode: sc.endless ? 'endless' : 'timed', victories: sc.victories,
      seats: [{ kind: 'human', name: String(body.name || '亲自执政').slice(0, 16) }, ...sc.bots.map((b) => ({ kind: 'bot', bot: b }))],
    }, deps);
    return { ...cfg, scenario: sc.id };
  }
  const seats = Array.isArray(body.seats) ? body.seats : [];
  if (seats.length < MIN_PLAYERS || seats.length > MAX_PLAYERS) throw new Error(`席位要 ${MIN_PLAYERS}–${MAX_PLAYERS} 个`);
  const out = seats.map((s, i) => {
    if (s.kind === 'bot') {
      if (!BOTS[s.bot]) throw new Error(`席位 ${i + 1}：没有这个规则型城主`);
      return { kind: 'bot', bot: s.bot };
    }
    if (s.kind === 'human') return { kind: 'human', name: String(s.name || '亲自执政').slice(0, 16), ...(CHAMPS.includes(s.champion) ? { champion: s.champion } : {}) };
    if (s.kind === 'llm') {
      const p = deps.providers.getProvider(s.provider || 'default');
      if (!p) throw new Error(`席位 ${i + 1}：找不到这个接入`);
      if (!deps.providers.usable(p)) throw new Error(`席位 ${i + 1}：接入「${p.name}」还没有 API Key`);
      return { kind: 'llm', provider: p.id, model: String(s.model || p.model).trim().slice(0, 120) };
    }
    throw new Error(`席位 ${i + 1}：类型不对`);
  });
  const endless = body.mode === 'endless';
  const years = endless ? null : Math.max(MIN_YEARS, Math.min(MAX_YEARS, Math.floor(Number(body.years) || 16)));
  const victories = Array.isArray(body.victories) ? VICTORY_ORDER.filter((v) => body.victories.includes(v)) : VICTORY_ORDER.slice();
  if (endless && !victories.length) throw new Error('无尽模式至少要启用一种霸业，不然永远分不出胜负');
  const temperature = Math.max(0, Math.min(1.5, Number(body.temperature ?? 0.7)));
  const maxTokens = Math.max(1000, Math.min(32000, Math.floor(Number(body.maxTokens) || 6000)));
  const seed = String(body.seed || '').trim().slice(0, 40) || randomSeed();
  const budget = parseBudget(body.budget);
  out.forEach((s) => { s.label = seatLabel(s, deps); });
  // 性格与城邦信条：开局随机分给规则城主（剧本关、系列赛不分，保持公平可比）
  if (body.personas !== false) out.forEach((s, i) => {
    if (s.kind !== 'bot') return;
    s.persona = rollPersona(seed, i, s.bot);
    if (s.persona) s.label += `（${personaLabel(s.persona)}）`;
  });
  const law = ERA_LAWS[body.law] ? body.law : 'none';
  return { seed, years, endless, victories, budget, players: out.length, seats: out, temperature, maxTokens, ...(law !== 'none' ? { law } : {}), ...(body.duel ? { duel: true } : {}), ...(body.era ? { era: true } : {}) };
}

// 花费上限（美元）；空、0 或非法 = 不限
function parseBudget(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function overBudget(g) {
  return g.config.budget != null && g.usage.total.cost >= g.config.budget;
}

// 无尽模式没有年数，按典型长度估算（模拟里：强手打见习约 25–32 年，老总管互打中位约 45 年）
export const ENDLESS_EST_YEARS = 40;

export function estimate(cfg, deps) {
  const { state } = createState({ seed: cfg.seed || 'estimate', years: cfg.years, endless: cfg.endless, victories: cfg.victories, players: cfg.players });
  const rules = estTokens(RULES);
  const rep1 = estTokens(makeReport(state, 'A', { phase: 'decision' }));
  const perCallIn = Math.round((rules + rep1 * 1.35) * 1.0); // 后面几年报告会变长（编年史、来信），按 1.35 倍算
  const llmSeats = cfg.seats.filter((s) => s.kind === 'llm');
  const years = cfg.endless ? ENDLESS_EST_YEARS : cfg.years;
  const perSeat = years * 2;
  const calls = llmSeats.length * perSeat;
  let cost = 0, worst = 0, outTotal = 0, fromHistory = 0;
  for (const s of llmSeats) {
    const p = deps.providers.getProvider(s.provider);
    const [pi, po] = deps.providers.priceFor(p, s.model);
    // 输出量差别很大：推理模型的思考也算输出。有这个模型的历史用量就按历史平均估，没有就按 900 估
    const hist = historyOut(s.model);
    const out = Math.min(cfg.maxTokens, hist ?? DEFAULT_OUT);
    if (hist != null) fromHistory++;
    outTotal += out * perSeat;
    cost += perSeat * (perCallIn * pi + out * po) / 1e6;
    worst += perSeat * (perCallIn * pi + cfg.maxTokens * po) / 1e6;
  }
  const perCallOut = calls ? Math.round(outTotal / calls) : DEFAULT_OUT;
  return { calls, perCallIn, perCallOut, outFromHistory: llmSeats.length > 0 && fromHistory === llmSeats.length, promptTokens: calls * perCallIn, completionTokens: outTotal, cost, worst, rulesTokens: rules, years, endless: !!cfg.endless, perYear: cost / years, budget: cfg.budget ?? null };
}

const DEFAULT_OUT = 900;
// 这个模型以往每次调用的平均输出 token（至少 2 次调用才算数）
function historyOut(model) {
  const models = getUsage().models || {};
  const last = (x) => String(x).split('/').pop();
  const m = models[model] || Object.entries(models).find(([k]) => last(k) === last(model))?.[1];
  return m && m.calls >= 2 ? Math.round(m.completion / m.calls) : null;
}

function blankUsage() {
  return { prompt: 0, completion: 0, cost: 0, calls: 0, fails: 0, ms: 0 };
}

export function createGame(body, deps) {
  const config = normalizeConfig(body, deps);
  const { state, map } = createState(config);
  if (config.scenario) {
    scenarioById(config.scenario).setup(state);
    for (const id of state.ids) state.cities[id].score = scoreOf(state, id).total;
  }
  enableChampions(state, config.seats, { duel: !!config.duel, era: !!config.era });
  const game = {
    id: newId(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    status: 'running',
    config,
    map,
    state,
    snapshots: [snapshot(state)],
    years: [],
    usage: { total: blankUsage(), byCity: Object.fromEntries(state.ids.map((id) => [id, blankUsage()])) },
    estimate: estimate(config, deps),
    live: { year: 1, phase: 'diplomacy', cities: {} },
    log: [],
  };
  saveGame(game, { now: true });
  start(game, deps);
  return game;
}

// body.seats：可选，{ 城邦id: { provider, model } }，续跑前给模型席位换接入或换模型（比如余额不足时）
export function resumeGame(id, deps, body = {}, { auto = false } = {}) {
  if (live.has(id)) throw new Error('对局已经在进行');
  const game = loadGame(id);
  if (!game) throw new Error('没有这个对局');
  if (game.state.over) throw new Error('对局已经结束');
  clearResumeTimer(id);
  if (!auto) game.autoResumes = 0; // 手动续跑：自动续跑的次数重新算
  if (body && body.seats && typeof body.seats === 'object') changeSeats(game, body.seats, deps);
  if (body && 'budget' in body) game.config.budget = parseBudget(body.budget);
  if (overBudget(game)) throw new Error(`已经花了 $${game.usage.total.cost.toFixed(3)}，达到花费上限 $${game.config.budget}。调高上限再继续`);
  game.status = 'running';
  game.error = null;
  game.autoResumeAt = null;
  game.log.push({ t: Date.now(), year: game.state.year, text: auto ? `对局自动续跑（第 ${game.autoResumes} 次）` : '对局继续' });
  start(game, deps);
  return game;
}

function changeSeats(game, seats, deps) {
  for (const [cid, v] of Object.entries(seats)) {
    const i = game.state.ids.indexOf(cid);
    const s = game.config.seats[i];
    if (i < 0 || !s) throw new Error(`没有城邦 ${cid}`);
    if (s.kind !== 'llm') throw new Error(`${cid} 座不是模型席位`);
    const p = deps.providers.getProvider(v?.provider || s.provider);
    if (!p) throw new Error(`${cid} 座：找不到这个接入`);
    if (!deps.providers.usable(p)) throw new Error(`${cid} 座：接入「${p.name}」还没有 API Key`);
    const model = String(v?.model || p.model || '').trim().slice(0, 120);
    if (!model) throw new Error(`${cid} 座：要填模型名`);
    if (p.id === s.provider && model === s.model) continue;
    game.log.push({ t: Date.now(), year: game.state.year, city: cid, text: `${cid} 座换成 ${model}（原来是 ${s.model}）` });
    s.provider = p.id;
    s.model = model;
    s.label = seatLabel(s, deps);
    if (game.tune) delete game.tune[cid]; // 换了模型，之前学到的输出上限 / 推理强度不再适用
  }
}

function clearResumeTimer(id) {
  clearTimeout(resumeTimers.get(id));
  resumeTimers.delete(id);
}

// 网络暂停后过一会儿自动续跑；服务重启会丢掉定时器，那种局在启动时由 resumeInterrupted 接上
function scheduleResume(game, deps) {
  clearResumeTimer(game.id);
  game.autoResumes = (game.autoResumes || 0) + 1;
  game.autoResumeAt = Date.now() + AUTO_RESUME_MS;
  game.status = 'paused';
  resumeTimers.set(game.id, setTimeout(() => {
    resumeTimers.delete(game.id);
    try { resumeGame(game.id, deps, {}, { auto: true }); } catch (e) { console.error(`[城邦争霸] 自动续跑 ${game.id} 失败：${e.message}`); }
  }, AUTO_RESUME_MS));
}

export function stopGame(id) {
  if (resumeTimers.has(id)) {
    // 正在等自动续跑：取消它，留在“已停止”
    clearResumeTimer(id);
    const g = loadGame(id);
    if (g) { g.status = 'stopped'; g.autoResumeAt = null; g.error = null; saveGame(g, { now: true }); emit(g, 'game'); }
    return;
  }
  const L = live.get(id);
  if (!L) throw new Error('对局没有在进行');
  L.stopped = true;
  L.abort.abort();
  for (const h of L.humans.values()) h.resolve(null);
}

export function getLive(id) {
  return live.get(id)?.game || null;
}

// 只读查看用。没在跑的对局要从磁盘整份读进来（长局的 years.jsonl 带着报告原文，能有几十 MB），
// 打开对局页、连着点几份报告时每次都重读很慢：记住最近读过的一局，存档没变、一分钟内再要就直接给。
let viewCache = null; // { id, stamp, at, game }
export function getGame(id) {
  const g = live.get(id)?.game;
  if (g) return g;
  const stamp = gameStamp(id);
  if (viewCache && viewCache.id === id && viewCache.stamp === stamp && Date.now() - viewCache.at < 60000) return viewCache.game;
  const game = loadGame(id);
  viewCache = game && stamp ? { id, stamp, at: Date.now(), game } : null;
  if (viewCache) setTimeout(() => { if (viewCache?.game === game) viewCache = null; }, 61000).unref?.();
  return game;
}

export function removeGame(id) {
  if (live.has(id)) throw new Error('对局还在进行，先停止');
  clearResumeTimer(id);
  deleteGame(id);
}

export function listGames() {
  const out = [];
  for (const id of listGameIds()) {
    // 列表只要摘要：不在进行的局只读 head，不解析整局的年份记录
    let g = null;
    try { g = live.get(id)?.game || loadGameHead(id); } catch (e) { console.error(`读取对局 ${id} 失败：${e.message}`); }
    if (!g) continue;
    out.push(summary(g));
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

export function summary(g) {
  return {
    id: g.id, createdAt: g.createdAt, updatedAt: g.updatedAt, status: g.status,
    year: g.state.year, years: g.config.years, endless: !!g.config.endless, seed: g.config.seed, winner: g.state.winner || null,
    seats: g.config.seats.map((s, i) => ({ id: SEATS[i].id, name: SEATS[i].name, color: SEATS[i].color, label: s.label, kind: s.kind, score: g.state.cities[SEATS[i].id].score, alive: g.state.cities[SEATS[i].id].alive })),
    cost: g.usage.total.cost, calls: g.usage.total.calls, fails: g.usage.total.fails, live: g.live,
    series: g.series ? { id: g.series.id, round: g.series.round, rotation: g.series.rotation } : null,
  };
}

// 进行中的启动时被打断的对局
export function markInterrupted() {
  for (const id of listGameIds()) {
    let h = null;
    try { h = loadGameHead(id); } catch (e) { console.error(`读取对局 ${id} 失败：${e.message}`); }
    if (!h || (h.status !== 'running' && h.status !== 'waiting' && h.status !== 'paused')) continue;
    const g = loadGame(id);
    if (g) {
      g.status = 'interrupted';
      g.autoResumeAt = null;
      saveGame(g, { now: true });
    }
  }
}

// 服务启动时把被打断的对局续上（restart.bat 以前在外面做这件事；设 CITYSTATE_NO_RESUME=1 可关掉）
export function resumeInterrupted(deps) {
  const out = [];
  for (const id of listGameIds()) {
    let h = null;
    try { h = loadGameHead(id); } catch (e) { console.error(`读取对局 ${id} 失败：${e.message}`); }
    if (!h || h.status !== 'interrupted') continue;
    try { resumeGame(id, deps, {}, { auto: true }); out.push({ id, ok: true }); } catch (e) { out.push({ id, ok: false, error: e.message }); }
  }
  return out;
}

// —— 真人席位 ——
// seat：要看哪位真人城主的待办；局里只有一位真人时可以省略。seats 是此刻在等下令的全部真人席位
export function humanTurn(id, seat) {
  const L = live.get(id);
  if (!L) return { waiting: false, seats: [] };
  const g = L.game;
  const seats = [...L.humans.keys()];
  const solo = g.config.seats.filter((s) => s.kind === 'human').length === 1;
  const h = seat ? L.humans.get(seat) : solo ? L.humans.get(seats[0]) : null;
  if (!h) return { waiting: false, seats };
  return { waiting: true, seats, seat: h.seat, phase: h.phase, year: g.state.year, report: h.report, offers: (h.offers || []).filter((o) => o.to === h.seat || o.from === h.seat || o.to === 'all'), inbox: (h.inbox || []).filter((m) => m.to === h.seat || m.to === 'all' || m.from === h.seat), ctx: humanContext(g.state, h.seat) };
}

// 真人下令表单需要的选项（都是这位城主在报告里本来就能看到的信息）
function humanContext(state, id) {
  const c = state.cities[id];
  const L = arcaneLevel(c);
  const adj = adjacentTo(state, id).map((r) => state.regions[r]);
  const reg = (r) => ({ id: r.id, name: r.name, type: r.type, owner: r.owner });
  const dragonReg = Object.values(state.regions).find((r) => r.type === 'dragon');
  return {
    me: { gold: c.gold, food: c.food, mana: c.mana, pop: c.pop, troops: c.troops, stability: c.stability, tax: c.tax, arcane: L, research: c.research, ascension: c.ascension || 0, seals: c.seals || 0, buildings: c.buildings, memo: c.memo },
    others: alive(state).filter((x) => x !== id).map((x) => ({ id: x, name: state.cities[x].name, regions: owned(state, x).filter((r) => r.type !== 'capital').map(reg) })),
    myRegions: owned(state, id).filter((r) => r.type !== 'capital').map(reg),
    claimable: adj.filter((r) => !r.owner && CLAIMABLE.has(r.type)).map(reg),
    attackable: adj.filter((r) => (r.owner && r.owner !== id) || (!r.owner && TERRAIN[r.type].monster)).map(reg),
    buildings: buildable(state).filter((b) => !c.buildings.includes(b)).map((b) => ({ id: b, name: BUILDINGS[b].name, gold: BUILDINGS[b].gold, mana: BUILDINGS[b].mana, locked: buildLock(state, id, b) })),
    spells: SPELL_ORDER.filter((s) => SPELLS[s].level <= L).map((s) => ({ id: s, name: SPELLS[s].name, mana: spellCost(state, s), target: SPELLS[s].target, usable: s !== 'bind' || (state.dragon.alive && !!dragonReg && adjacentTo(state, id).includes(dragonReg.id)) })),
    events: eventsFor(state, id).map((e) => ({ type: e.type, name: EVENTS[e.type].name, responses: Object.entries(EVENTS[e.type].responses).map(([k, r]) => ({ id: k, name: r.name, gold: r.gold, desc: r.desc })) })),
    crusade: hasGlobal(state, 'crusade'),
    faith: victoryOn(state, 'faith') ? { can: state.cities[id].buildings.includes('cathedral'), gold: FAITH.preachGold, max: FAITH.maxPreach, purgeGold: FAITH.purgeGold } : null,
    council: isCouncilYear(state) ? { lobbyGold: WIN.lobbyGold, lobbyMax: WIN.lobbyMax, seals: Object.fromEntries(alive(state).map((x) => [x, state.cities[x].seals])) } : null,
    nextCouncil: nextCouncil(state),
    treaties: treatiesOf(state, id).map((t) => ({ type: t.type, with: partnerOf(t, id) })),
    ally: allyOf(state, id),
    motionsOpen: motionsOpen(state),
    edicts: activeEdicts(state).map((e) => ({ type: e.type, target: e.target, until: e.until })),
    truce: !!truceOn(state),
    sanctioned: alive(state).filter((x) => sanctioned(state, x)),
    dragon: c.dragon ? { kin: c.dragonkin || 0, kinMax: Math.min(DRAGON.kinMax, Math.max(0, c.troops - (c.dragonkin || 0))), kinGold: DRAGON.kinGold, kinMana: DRAGON.kinMana, join: DRAGON.join, homeDef: DRAGON.homeDef } : null,
    recruitCap: Math.floor(c.pop * ECON.recruitCapPerPop),
    recruitCost: c.buildings.includes('barracks') ? ECON.recruitGoldBarracks : ECON.recruitGold,
    limits: { messages: LIMITS.messages, offers: LIMITS.offers, message: LIMITS.message, memo: LIMITS.memo, claimMin: ECON.claimMinBid, academyMin: ECON.academyMinBid, festival: ECON.festivalGold },
  };
}

export function humanSubmit(id, { seat, phase, data, preview }) {
  const L = live.get(id);
  if (!L || !L.humans.size) throw new Error('现在不用你下令');
  const h = seat ? L.humans.get(seat) : L.humans.size === 1 ? [...L.humans.values()][0] : null;
  if (!h) throw new Error(seat ? '这位城主现在不用下令' : '要说明是哪位城主下令');
  if (phase !== h.phase) throw new Error('阶段已经变了，刷新一下');
  const g = L.game;
  // thought 只是真人留给回放看的思路，不算指令
  const { thought = '', ...orders } = data && typeof data === 'object' ? data : {};
  const v = h.phase === 'diplomacy' ? validateDiplomacy(g.state, h.seat, orders) : validateDecision(g.state, h.seat, orders, h.offers || []);
  if (preview) return { ok: true, rejects: v.rejects, value: v.value };
  h.resolve({ raw: JSON.stringify(orders, null, 2), json: orders, thought: String(thought).slice(0, 600) });
  return { ok: true, rejects: v.rejects };
}

// —— 主循环 ——
function start(game, deps) {
  const L = { game, abort: new AbortController(), humans: new Map(), stopped: false, pause: null };
  live.set(game.id, L);
  run(L, deps).catch((e) => {
    game.status = 'error';
    game.error = e.message;
    game.log.push({ t: Date.now(), year: game.state.year, text: `出错：${e.message}` });
  }).finally(() => {
    if (L.stopped && game.status !== 'finished') game.status = 'stopped';
    if (L.pause === 'net' && game.status === 'stopped') scheduleResume(game, deps);
    game.updatedAt = Date.now();
    game.live = { ...game.live, phase: null, cities: {} };
    saveGame(game, { now: true });
    live.delete(game.id);
    emit(game, 'game');
  });
}

function emit(game, type = 'game') {
  events.emit(type, { id: game.id, summary: summary(game) });
}

function setStatus(game, id, patch) {
  game.live.cities[id] = { ...(game.live.cities[id] || {}), ...patch };
  emit(game, 'progress');
}

async function run(L, deps) {
  const g = L.game;
  while (!g.state.over && !L.stopped) {
    if (overBudget(g)) {
      g.error = `达到花费上限：已花 $${g.usage.total.cost.toFixed(3)}，上限 $${g.config.budget}。对局已暂停，调高上限后可以继续`;
      g.log.push({ t: Date.now(), year: g.state.year, text: g.error });
      L.stopped = true;
      break;
    }
    const state = g.state;
    const year = state.year;
    const prev = g.years.length ? g.years[g.years.length - 1].record : null;
    const ids = alive(state);
    const yr = { year, dipl: {}, decide: {}, inbox: [], offers: [], record: null };

    // 外交
    g.live = { year, phase: 'diplomacy', cities: Object.fromEntries(ids.map((id) => [id, { status: 'waiting' }])) };
    emit(g, 'progress');
    await Promise.all(ids.map(async (id) => {
      const report = makeReport(state, id, { phase: 'diplomacy', prev });
      const res = await act(L, deps, id, 'diplomacy', report, { prev });
      const v = res.json ? validateDiplomacy(state, id, res.json) : { value: emptyDiplomacy(), rejects: [res.error || '没有回复'] };
      yr.dipl[id] = { ...res, value: v.value, rejects: v.rejects };
    }));
    if (L.stopped) break;
    const dipl = Object.fromEntries(ids.map((id) => [id, yr.dipl[id].value]));
    const { inbox, offers } = collectDiplomacy(state, dipl);
    yr.inbox = inbox;
    yr.offers = offers;
    saveGame(g);

    // 决策
    g.live = { year, phase: 'decision', cities: Object.fromEntries(ids.map((id) => [id, { status: 'waiting' }])) };
    emit(g, 'progress');
    await Promise.all(ids.map(async (id) => {
      const report = makeReport(state, id, { phase: 'decision', prev, inbox, offers });
      const res = await act(L, deps, id, 'decision', report, { prev, inbox, offers });
      const v = res.json ? validateDecision(state, id, res.json, offers) : { value: emptyOrders(), rejects: [res.error || '没有回复'] };
      yr.decide[id] = { ...res, value: v.value, rejects: v.rejects };
    }));
    if (L.stopped) break;

    const rejects = {};
    for (const id of ids) {
      rejects[id] = [
        ...yr.dipl[id].rejects.map((r) => `外交：${r}`),
        ...yr.decide[id].rejects,
      ];
    }
    const decisions = Object.fromEntries(ids.map((id) => [id, yr.decide[id].value]));
    let duels = {}, tourney = null;
    const plan = tourneyPlan(state);
    if (state.duel || plan) {
      g.live = { ...g.live, phase: 'duel' };
      emit(g, 'progress');
      [duels, tourney] = await Promise.all([state.duel ? runDuels(state, decisions) : {}, plan ? runTourney(state, plan) : null]);
    }
    const out = resolveYear(state, { offers, decisions, rejects, duels, tourney });
    yr.record = out.record;
    g.state = out.state;
    g.years.push(yr);
    g.snapshots.push(snapshot(out.state));
    g.autoResumes = 0; // 打完了一整年，网络算是恢复了
    g.updatedAt = Date.now();
    saveGame(g);
    events.emit('year', { id: g.id, year, summary: summary(g) });
  }
  if (g.state.over) {
    g.status = 'finished';
    g.finishedAt = Date.now();
  }
}

// 一位城主的一次行动。返回 { raw, thought, json, error, usage, cost, ms, attempts, model }
async function act(L, deps, id, phase, report, ctx) {
  const g = L.game;
  const seatIdx = g.state.ids.indexOf(id);
  const seat = g.config.seats[seatIdx];
  const t0 = Date.now();
  setStatus(g, id, { status: 'thinking', since: t0 });
  try {
    if (seat.kind === 'bot') {
      const json = await botThink({ bot: seat.bot, persona: seat.persona, phase, state: g.state, id, ctx: { phase, ...ctx } });
      return { raw: JSON.stringify(json, null, 2), json, thought: '', ms: Date.now() - t0, report };
    }
    if (seat.kind === 'human') {
      setStatus(g, id, { status: 'human' });
      g.status = 'waiting';
      emit(g, 'game');
      const res = await new Promise((resolve) => {
        L.humans.set(id, { seat: id, phase, report, offers: ctx.offers, inbox: ctx.inbox, resolve });
        emit(g, 'human');
      });
      L.humans.delete(id);
      if (!L.humans.size) g.status = 'running';
      emit(g, 'human');
      if (!res) return { raw: '', json: null, error: '对局已停止', ms: Date.now() - t0, report };
      return { ...res, ms: Date.now() - t0, report };
    }
    return await callModel(L, deps, id, phase, report, seat);
  } finally {
    setStatus(g, id, { status: 'done', ms: Date.now() - t0 });
  }
}

async function callModel(L, deps, id, phase, report, seat) {
  const g = L.game;
  const t0 = Date.now();
  const messages = [{ role: 'system', content: RULES }, { role: 'user', content: report }];
  const u = g.usage.byCity[id];
  // 这位城主这局学到的调整：思考写满上限后调高的输出上限、降低的推理强度。存进存档，续跑后照用
  g.tune ||= {};
  const tune = (g.tune[id] ||= {});
  let lastErr = null, netFails = 0, overflows = 0, attempt = 0;
  // 重试由这里统一管：
  // - 思考把输出上限写满、没给答案：不再原样重试（接入方照样计费），而是输出上限翻倍（最多 MAX_TOKENS_CAP），
  //   到顶了再把推理强度降到 low；最多调 MAX_OVERFLOW 次
  // - 网络、5xx：按 NET_BACKOFF 越等越久地重试；全部失败就暂停整局，过一会儿自动续跑，不让城主白白空过一年
  // - 余额不足：暂停整局，等充值或换接入
  while (!L.stopped) {
    attempt++;
    const maxTokens = Math.max(g.config.maxTokens, tune.maxTokens || 0);
    const reasoningEffort = tune.effort || undefined;
    try {
      setStatus(g, id, { status: 'thinking', attempt });
      // 停止对局要立刻生效：模型调用可能正卡在限流冷却里，不等它返回
      const call = deps.chat(messages, { provider: seat.provider, model: seat.model, temperature: g.config.temperature, maxTokens, reasoningEffort, signal: L.abort.signal, attempts: 1 });
      call.catch(() => {});
      const stopped = new Promise((_, reject) => {
        if (L.abort.signal.aborted) reject(new Error('已取消'));
        L.abort.signal.addEventListener('abort', () => reject(new Error('已取消')), { once: true });
      });
      stopped.catch(() => {});
      const r = await Promise.race([call, stopped]);
      for (const bucket of [u, g.usage.total]) {
        bucket.prompt += r.usage.prompt; bucket.completion += r.usage.completion; bucket.cost += r.cost; bucket.calls++; bucket.ms += Date.now() - t0;
      }
      addUsage({ ...r.usage, cost: r.cost, model: r.model });
      if (!r.content || !r.content.trim()) throw new Error(`模型返回了空内容（finish_reason=${r.finish || '?'}）`);
      const p = parseReply(r.content);
      // 有内容但被上限截断、解析不出指令：和写满上限一样处理
      if (!p.json && r.finish === 'length' && canEscalate(g, tune) && overflows < MAX_OVERFLOW) throw new Error(`回复被输出上限截断（finish_reason=length）：${p.error}`);
      return {
        raw: r.content, thought: p.thought, json: p.json,
        error: p.json ? null : `回复格式错误：${p.error}${r.finish === 'length' ? '（输出被 token 上限截断）' : ''}，今年这一阶段不行动`,
        usage: r.usage, cost: r.cost, ms: Date.now() - t0, attempts: attempt, model: r.model, finish: r.finish, report,
      };
    } catch (e) {
      lastErr = e;
      if (L.stopped) break;
      u.fails++; g.usage.total.fails++;
      const log = (text) => g.log.push({ t: Date.now(), year: g.state.year, phase, city: id, attempt, text });
      log(`模型调用失败（第 ${attempt} 次）：${e.message}`);
      // 余额不足：再试也没用，整局暂停，免得这位城主一年年白白"不行动"。充值或换接入后可以继续
      if (e.status === 402 || /insufficient.?balance|余额不足/i.test(e.message)) {
        pauseGame(L, `接入余额不足（${seat.model}）：对局已暂停。充值后点"继续"，或点"换模型继续"给这个席位换接入`, 'balance');
        break;
      }
      if (OVERFLOW.test(e.message)) {
        if (++overflows > MAX_OVERFLOW || !escalate(g, tune)) break;
        log(`思考写满了输出上限，改用：输出上限 ${Math.max(g.config.maxTokens, tune.maxTokens || 0)}${tune.effort ? `，推理强度 ${tune.effort}` : ''}`);
        continue;
      }
      if (e.retryable === false) break; // 其他 4xx（参数、权限、Key）重试也一样
      if (netFails >= NET_BACKOFF.length) {
        const n = (g.autoResumes || 0) + 1;
        if (n <= MAX_AUTO_RESUME) {
          pauseGame(L, `网络连续失败（${seat.model}：${e.message}）：对局已暂停，${Math.round(AUTO_RESUME_MS / 60000)} 分钟后自动续跑（第 ${n}/${MAX_AUTO_RESUME} 次）`, 'net');
        } else {
          pauseGame(L, `网络连续失败（${seat.model}：${e.message}），自动续跑 ${MAX_AUTO_RESUME} 次都没恢复：对局已暂停，检查网络后点"继续"`, 'net-giveup');
        }
        break;
      }
      await abortableSleep(L, NET_BACKOFF[netFails++]);
    }
  }
  const why = lastErr && OVERFLOW.test(lastErr.message) ? `调到输出上限 ${Math.max(g.config.maxTokens, tune.maxTokens || 0)}${tune.effort ? `、推理强度 ${tune.effort}` : ''} 后思考仍然写满了上限，没给出指令` : `模型调用失败：${lastErr?.message || '已停止'}`;
  return { raw: '', thought: '', json: null, error: `${why}，今年这一阶段不行动`, ms: Date.now() - t0, attempts: attempt, report };
}
const OVERFLOW = /empty reply|spent on reasoning|finish_reason=length/i;
const MAX_TOKENS_CAP = 32000;
const MAX_OVERFLOW = 3;
const NET_BACKOFF = [5000, 15000, 45000, 120000].map((ms) => ms * (Number(process.env.CITYSTATE_RETRY_SCALE) || 1)); // 共约 3 分钟；自测时可缩短
const MAX_AUTO_RESUME = 3;
const AUTO_RESUME_MS = Number(process.env.CITYSTATE_AUTO_RESUME_MS) || 5 * 60000;

function canEscalate(g, tune) {
  return Math.max(g.config.maxTokens, tune.maxTokens || 0) < MAX_TOKENS_CAP || !tune.effort;
}
// 输出上限翻倍，到顶后降推理强度。返回 false = 已经无可调
function escalate(g, tune) {
  const cur = Math.max(g.config.maxTokens, tune.maxTokens || 0);
  if (cur < MAX_TOKENS_CAP) { tune.maxTokens = Math.min(MAX_TOKENS_CAP, cur * 2); return true; }
  if (!tune.effort) { tune.effort = 'low'; return true; }
  return false;
}

function abortableSleep(L, ms) {
  return new Promise((resolve) => {
    if (L.abort.signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    L.abort.signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

// 暂停整局（不是用户点的停止）：其他席位正在进行的调用一并取消，这一年从头再来（状态只在年末结算时改变）
function pauseGame(L, msg, reason) {
  const g = L.game;
  if (L.stopped) return;
  g.error = msg;
  g.log.push({ t: Date.now(), year: g.state.year, text: msg });
  L.pause = reason;
  L.stopped = true;
  L.abort.abort();
  for (const h of L.humans.values()) h.resolve(null); // 等真人下令的席位也放开，不然这一轮永远等不完
}
