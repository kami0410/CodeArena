// 外部城主席位：让 Claude（或任何会读报告、写 JSON 的智能体/脚本）亲自坐一个席位，和皇上、老总管、大模型对打。
// 和大模型拿到的是同一份规则 + 同一份年度报告，交的是同一种 JSON，走同一套校验；只是“谁来想”换成了命令行那头的你。
//
// 两种打法：
//
// 一、离线对局（不用开服务器，不花钱）：引擎直接在本进程里跑，其他席位都是规则型城主。
//    对局按正式存档格式写进 citystate/data/games/（或 CITYSTATE_DATA），打完能在网页“历史对局”里回放。
//   node citystate/scripts/seat.js new [--seats=me,emperor,emperor,emperor] [--seed=种子] [--name=Claude] [--years=N] [--no=faith,trade] [--duel] [--era]
//        席位：me（你，可以有多个）/ emperor / emperor2（Claude 下场优化前的皇上）/ emperor1（初版皇上）/ steward / rookie。默认无尽模式；给 --years 就是限年局
//   node citystate/scripts/seat.js rules                  打印规则全文（等于大模型的 system 提示，开局读一遍）
//   node citystate/scripts/seat.js show <对局id> [--seat=A] 打印这一阶段你的报告（等于大模型每次收到的 user 消息）
//   node citystate/scripts/seat.js submit <对局id> <file.json|-> [--seat=A] [--preview]
//        交这一阶段的指令（外交或决策，JSON 格式见规则末尾）。外交交完会立刻给出决策阶段报告（含来信与提议）；
//        决策交完结算这一年，打印你看得到的年报摘要和下一年的外交报告。--preview 只校验不提交。
//        JSON 里可以带 "thought": "…" 留思路，回放里能看到，不算指令。
//   node citystate/scripts/seat.js status <对局id>          比分、领地、兵力、霸业进度
//   node citystate/scripts/seat.js list                    列出离线外部席位对局
//
// 二、实时对局（服务器在跑，比如 http://127.0.0.1:5177/city/）：网页上开局时把某个席位设成“亲自执政”，名字写 Claude，
//    其他席位随意（大模型、皇上……）。然后在同一台电脑上：
//   node citystate/scripts/seat.js live show   <对局id> [--seat=A] [--server=http://127.0.0.1:5177/city]
//   node citystate/scripts/seat.js live submit <对局id> <file.json|-> [--seat=A] [--preview] [--server=…]
//   node citystate/scripts/seat.js live wait   <对局id> [--seat=A]   一直等到轮到你（最多 30 分钟），然后打印报告
//    走的就是网页“亲自执政”用的 /api/games/<id>/human 接口。
import fs from 'node:fs';
import { createState, alive, scoreOf, owned, arcaneLevel } from '../engine/state.js';
import { makeReport, victoryLines } from '../engine/report.js';
import { rulesText } from '../engine/rules.js';
import { validateDiplomacy, validateDecision, emptyDiplomacy, emptyOrders } from '../engine/orders.js';
import { collectDiplomacy } from '../engine/turn.js';
import { resolveYear } from '../engine/resolve.js';
import { enableChampions } from '../engine/duel.js';
import { BOTS } from '../engine/steward.js';
import { VICTORY_ORDER } from '../engine/constants.js';
import { randomSeed } from '../engine/rng.js';
import { oldEmperors } from './old-emperor.js';
import { newId, saveGame, loadGame, loadGameHead, listGameIds } from '../server/store.js';

const argv = process.argv.slice(2);
const pos = argv.filter((a) => !a.startsWith('--'));
const opt = (k, d) => { const a = argv.find((x) => x === `--${k}` || x.startsWith(`--${k}=`)); return a == null ? d : a.includes('=') ? a.slice(a.indexOf('=') + 1) : true; };
process.stdout.on('error', () => {});
const out = (s) => process.stdout.write(s.endsWith('\n') ? s : s + '\n');
const die = (msg) => { process.stderr.write(`错误：${msg}\n`); process.exit(1); };

const { 1: emperorV1, 2: emperorV2, 3: emperorV3, 4: emperorV4 } = await oldEmperors([1, 2, 3, 4]); // 旧版皇上快照，从 git 历史取出
const BOT_KINDS = { emperor1: { name: '皇上（初版）', agent: emperorV1 }, emperor2: { name: '皇上（12-05 版）', agent: emperorV2 }, emperor3: { name: '皇上（第二轮前）', agent: emperorV3 }, emperor4: { name: '皇上（第三轮前）', agent: emperorV4 } };
const agentOf = (seat) => BOT_KINDS[seat.bot]?.agent || BOTS[seat.bot].agent;
const labelOf = (kind) => BOT_KINDS[kind]?.name || BOTS[kind]?.name || kind;
const isMe = (seat) => seat.kind === 'human' && seat.external;

function readOrders(file) {
  const text = file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8');
  try { return JSON.parse(text); } catch (e) {
    // 允许直接贴“思路 + JSON”的整段回复，和大模型一样宽松解析
    const m = text.match(/\{[\s\S]*\}/);
    if (m) try { return JSON.parse(m[0]); } catch {}
    die(`指令不是合法 JSON：${e.message}`);
  }
}

function snapshotOf(state) {
  const cities = {};
  for (const id of state.ids) {
    const c = state.cities[id];
    cities[id] = {
      gold: c.gold, food: c.food, mana: c.mana, pop: c.pop, stability: c.stability, troops: c.troops, prestige: c.prestige,
      research: c.research, arcane: arcaneLevel(c), buildings: c.buildings.slice(), tax: c.tax, alive: c.alive, dragon: c.dragon,
      score: c.score, regions: owned(state, id).length, eliminatedYear: c.eliminatedYear,
      ascension: c.ascension || 0, seals: c.seals || 0, renown: c.renown || 0,
      ...(c.faith ? { faith: { ...c.faith }, faithYears: c.faithYears || 0 } : {}), ...(c.tradeYears ? { tradeYears: c.tradeYears } : {}),
    };
  }
  const owners = {}, types = {};
  for (const r of Object.values(state.regions)) { owners[r.id] = r.owner; types[r.id] = r.type; }
  return { year: state.year, cities, owners, types, treaties: state.treaties.map((t) => ({ ...t })), edicts: (state.edicts || []).map((e) => ({ ...e })), dragon: { ...state.dragon }, winner: state.winner ? { ...state.winner } : null };
}

const blankUsage = () => ({ prompt: 0, completion: 0, cost: 0, calls: 0, fails: 0, ms: 0 });

// —— 离线对局 ——
function cmdNew() {
  const kinds = String(opt('seats', 'me,emperor,emperor,emperor')).split(',').map((s) => s.trim()).filter(Boolean);
  if (kinds.length < 3 || kinds.length > 6) die('席位要 3–6 个');
  if (!kinds.includes('me')) die('至少要有一个 me 席位');
  const name = String(opt('name', 'Claude')).slice(0, 16);
  const seats = kinds.map((k) => {
    if (k === 'me') return { kind: 'human', name, external: true, label: name };
    if (!BOTS[k] && !BOT_KINDS[k]) die(`没有这种席位：${k}`);
    return { kind: 'bot', bot: k, label: labelOf(k) };
  });
  const yrs = opt('years', null);
  const off = String(opt('no', '')).split(',').filter(Boolean);
  const config = {
    seed: String(opt('seed', '') || randomSeed()), years: yrs ? Number(yrs) : null, endless: !yrs, victories: VICTORY_ORDER.filter((v) => !off.includes(v)),
    budget: null, players: seats.length, seats, temperature: 0, maxTokens: 0, external: true, ...(opt('duel') ? { duel: true } : {}), ...(opt('era') ? { era: true } : {}),
  };
  const { state, map } = createState(config);
  enableChampions(state, seats, { duel: !!config.duel, era: !!config.era });
  const g = {
    id: newId(), createdAt: Date.now(), updatedAt: Date.now(), status: 'stopped', config, map, state,
    snapshots: [snapshotOf(state)], years: [], log: [{ t: Date.now(), year: 1, text: '外部席位离线对局（scripts/seat.js）：每一步等命令行提交' }],
    estimate: { calls: 0, cost: 0 },
    usage: { total: blankUsage(), byCity: Object.fromEntries(state.ids.map((id) => [id, blankUsage()])) },
    live: { year: 1, phase: 'diplomacy', cities: {} },
  };
  beginYear(g);
  saveGame(g, { now: true });
  out(`对局 ${g.id} （种子 ${config.seed}，${config.endless ? '无尽' : `${config.years} 年`}）`);
  out(`席位：${state.ids.map((id, i) => `${id} ${state.cities[id].name}=${seats[i].label}${isMe(seats[i]) ? '（你）' : ''}`).join('，')}`);
  out('先读一遍规则：node citystate/scripts/seat.js rules\n');
  showReports(g);
}

function mySeats(g) {
  return g.state.ids.filter((id, i) => isMe(g.config.seats[i]) && g.state.cities[id].alive);
}

// 一年开头：外交阶段。规则型城主当场把外交写好，等外部席位
function beginYear(g) {
  const state = g.state;
  const prev = g.years.length ? g.years[g.years.length - 1].record : null;
  const yr = { year: state.year, dipl: {}, decide: {}, inbox: [], offers: [], record: null };
  for (const id of alive(state)) {
    const seat = g.config.seats[state.ids.indexOf(id)];
    if (isMe(seat)) continue;
    const report = makeReport(state, id, { phase: 'diplomacy', prev });
    const t0 = Date.now();
    const json = agentOf(seat).diplomacy(state, id, { phase: 'diplomacy', prev });
    const v = validateDiplomacy(state, id, json);
    yr.dipl[id] = { raw: JSON.stringify(json, null, 2), json, thought: '', ms: Date.now() - t0, report, value: v.value, rejects: v.rejects };
  }
  g.pending = { phase: 'diplomacy', yr };
  g.live = { year: state.year, phase: 'diplomacy', cities: {} };
}

function currentReport(g, id) {
  const { phase, yr } = g.pending;
  const prev = g.years.length ? g.years[g.years.length - 1].record : null;
  return makeReport(g.state, id, phase === 'diplomacy' ? { phase, prev } : { phase, prev, inbox: yr.inbox, offers: yr.offers });
}

function waitingSeats(g) {
  const { phase, yr } = g.pending;
  const bucket = phase === 'diplomacy' ? yr.dipl : yr.decide;
  return mySeats(g).filter((id) => !bucket[id]);
}

function showReports(g, only) {
  if (g.state.over) { out(endText(g)); return; }
  const ids = only ? [only] : waitingSeats(g);
  for (const id of ids) {
    out(`════ ${g.state.cities[id].name}（${id}）· 第 ${g.state.year} 年 · ${g.pending.phase === 'diplomacy' ? '外交阶段' : '决策阶段'} ════`);
    out(currentReport(g, id));
  }
  if (ids.length) out(`\n交指令：node citystate/scripts/seat.js submit ${g.id} <file.json|->${ids.length > 1 || mySeats(g).length > 1 ? ` --seat=${ids[0]}` : ''}`);
}

function pickSeat(g) {
  const want = opt('seat', null);
  const wait = waitingSeats(g);
  if (want) {
    if (!mySeats(g).includes(want)) die(`${want} 不是你的席位`);
    return want;
  }
  if (wait.length === 1) return wait[0];
  if (!wait.length) die('这一阶段你的席位都已经交过了');
  die(`你有几个席位在等：${wait.join('、')}，用 --seat= 指定`);
}

function load(id) {
  const g = loadGame(id);
  if (!g) die(`没有对局 ${id}`);
  if (!g.config.external || !g.pending) die('这不是 seat.js 开的离线对局（实时对局请用 live 子命令）');
  return g;
}

function cmdShow() {
  const g = load(pos[1]);
  showReports(g, opt('seat', null) || undefined);
}

function cmdSubmit() {
  const g = load(pos[1]);
  if (g.state.over) die('对局已经结束');
  const id = pickSeat(g);
  const data = readOrders(pos[2] || '-');
  const { thought = '', ...orders } = data && typeof data === 'object' ? data : {};
  const { phase, yr } = g.pending;
  const v = phase === 'diplomacy' ? validateDiplomacy(g.state, id, orders) : validateDecision(g.state, id, orders, yr.offers);
  if (v.rejects.length) out(`被驳回 ${v.rejects.length} 条：\n${v.rejects.map((r) => `  - ${r}`).join('\n')}`);
  else out('校验通过，没有被驳回的条目。');
  if (opt('preview')) { out(JSON.stringify(v.value, null, 2)); return; }
  const entry = { raw: JSON.stringify(orders, null, 2), json: orders, thought: String(thought).slice(0, 2000), ms: 0, report: currentReport(g, id), value: v.value, rejects: v.rejects };
  if (phase === 'diplomacy') yr.dipl[id] = entry; else yr.decide[id] = entry;
  if (waitingSeats(g).length) { saveGame(g, { now: true }); out(`已记下。还在等：${waitingSeats(g).join('、')}`); return; }
  if (phase === 'diplomacy') {
    const dipl = Object.fromEntries(alive(g.state).map((x) => [x, yr.dipl[x]?.value || emptyDiplomacy()]));
    const { inbox, offers } = collectDiplomacy(g.state, dipl);
    yr.inbox = inbox; yr.offers = offers;
    g.pending.phase = 'decision';
    g.live = { year: g.state.year, phase: 'decision', cities: {} };
    saveGame(g, { now: true });
    out('');
    showReports(g);
    return;
  }
  // 决策交齐：规则型城主决策，结算
  const state = g.state;
  const prev = g.years.length ? g.years[g.years.length - 1].record : null;
  for (const x of alive(state)) {
    if (yr.decide[x]) continue;
    const seat = g.config.seats[state.ids.indexOf(x)];
    const report = makeReport(state, x, { phase: 'decision', prev, inbox: yr.inbox, offers: yr.offers });
    const t0 = Date.now();
    const json = agentOf(seat).decide(state, x, { phase: 'decision', prev, inbox: yr.inbox, offers: yr.offers });
    const vv = validateDecision(state, x, json, yr.offers);
    yr.decide[x] = { raw: JSON.stringify(json, null, 2), json, thought: '', ms: Date.now() - t0, report, value: vv.value, rejects: vv.rejects };
  }
  const ids = alive(state);
  const rejects = Object.fromEntries(ids.map((x) => [x, [...(yr.dipl[x]?.rejects || []).map((r) => `外交：${r}`), ...(yr.decide[x]?.rejects || [])]]));
  const decisions = Object.fromEntries(ids.map((x) => [x, yr.decide[x].value || emptyOrders()]));
  const res = resolveYear(state, { offers: yr.offers, decisions, rejects });
  yr.record = res.record;
  g.state = res.state;
  g.years.push(yr);
  g.snapshots.push(snapshotOf(res.state));
  g.updatedAt = Date.now();
  out(`\n──── 第 ${yr.year} 年结算 ────`);
  for (const c of yr.record.chronicle) out(`· ${c.text}`);
  out(scoreLine(g));
  if (g.state.over) {
    g.status = 'finished'; g.finishedAt = Date.now(); g.live = null; delete g.pending;
    g.pending = { phase: 'over', yr: null };
    saveGame(g, { now: true });
    out(endText(g));
    return;
  }
  beginYear(g);
  saveGame(g, { now: true });
  out('');
  showReports(g);
}

function scoreLine(g) {
  const s = g.state;
  return '比分：' + s.ids.map((id, i) => {
    const c = s.cities[id];
    return `${id}${isMe(g.config.seats[i]) ? '*' : ''} ${c.alive ? Math.round(c.score) : '灭'}`;
  }).join('  ');
}

function endText(g) {
  const w = g.state.winner;
  const me = mySeats(g);
  const lines = [`对局结束（第 ${g.state.year - 1} 年）。${w ? w.text : ''}`];
  if (w) lines.push(me.includes(w.id) ? '你赢了。' : `${g.state.cities[w.id].name}（${g.config.seats[g.state.ids.indexOf(w.id)].label}）获胜。`);
  lines.push(scoreLine(g));
  return lines.join('\n');
}

function cmdStatus() {
  const g = load(pos[1]);
  const s = g.state;
  out(`对局 ${g.id} · 第 ${s.year} 年 · ${g.state.over ? '已结束' : g.pending.phase}`);
  for (const [i, id] of s.ids.entries()) {
    const c = s.cities[id];
    const sc = scoreOf(s, id);
    out(`${id} ${c.name.padEnd(4, '　')} ${g.config.seats[i].label.padEnd(8)} 分 ${String(Math.round(sc.total)).padStart(4)}  领地 ${owned(s, id).length}  兵 ${c.troops}  金 ${c.gold}  法力 ${c.mana}  奥术 ${arcaneLevel(c)}  飞升 ${c.ascension || 0}  盟主印 ${c.seals || 0}${c.alive ? '' : '  （已灭）'}`);
  }
  const me = mySeats(g)[0];
  if (me) out(`\n你的霸业进度：\n${victoryLines(s, me).join('\n')}`);
}

function cmdList() {
  for (const id of listGameIds().sort()) {
    const h = loadGameHead(id);
    if (!h?.config?.external) continue;
    out(`${id}  ${h.status}  第 ${h.state.year} 年  ${h.config.seats.map((s) => s.label).join(' / ')}${h.state.winner ? `  胜者 ${h.state.winner.id}` : ''}`);
  }
}

// —— 实时对局：网页“亲自执政”的接口 ——
async function live() {
  const sub = pos[1], id = pos[2];
  if (!sub || !id) die('用法：seat.js live show|submit|wait <对局id> …');
  const base = String(opt('server', process.env.CITYSTATE_SERVER || 'http://127.0.0.1:5177/city')).replace(/\/$/, '');
  const seat = opt('seat', null);
  const url = `${base}/api/games/${id}/human${seat && sub !== 'submit' ? `?seat=${seat}` : ''}`;
  const get = async () => { const r = await fetch(url); const j = await r.json(); if (!r.ok) die(j.error || r.status); return j; };
  const print = (t) => {
    if (!t.waiting) { out(`现在不用你下令${t.seats?.length ? `（在等的真人席位：${t.seats.join('、')}，用 --seat= 指定）` : ''}`); return; }
    out(`════ 席位 ${t.seat} · 第 ${t.year} 年 · ${t.phase === 'diplomacy' ? '外交阶段' : '决策阶段'} ════`);
    out(t.report);
  };
  if (sub === 'show') return print(await get());
  if (sub === 'wait') {
    const until = Date.now() + 30 * 60000;
    for (;;) {
      const t = await get();
      if (t.waiting) return print(t);
      if (Date.now() > until) die('等了 30 分钟还没轮到你');
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  if (sub === 'submit') {
    const t = await get();
    if (!t.waiting) die('现在不用你下令');
    const data = readOrders(pos[3] || '-');
    const r = await fetch(`${base}/api/games/${id}/human`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seat: t.seat, phase: t.phase, data, preview: !!opt('preview') }) });
    const j = await r.json();
    if (!r.ok) die(j.error || r.status);
    out(j.rejects?.length ? `被驳回 ${j.rejects.length} 条：\n${j.rejects.map((x) => `  - ${x}`).join('\n')}` : '校验通过，没有被驳回的条目。');
    if (opt('preview')) out(JSON.stringify(j.value, null, 2));
    return;
  }
  die(`没有这个子命令：${sub}`);
}

const cmd = pos[0];
const table = { new: cmdNew, show: cmdShow, submit: cmdSubmit, status: cmdStatus, list: cmdList, rules: () => out(rulesText()), live };
if (!table[cmd]) {
  out(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  process.exit(cmd ? 1 : 0);
}
await table[cmd]();
