// 战绩结果表：每局打完存一条精简结果，战绩卡（群英谱）和系列榜都从这里算，不用每次加载几 MB 的对局存档。
// 文件：citystate/data/results.json，{ v: 1, games: { 对局id: 结果 } }
// 启动后第一次用到时，把还没进表的已结束对局补算一遍（以前打完的局也会收进来）。
import fs from 'node:fs';
import path from 'node:path';
import * as store from './store.js';
import { placeOrder, standings } from '../engine/series.js';
import { BOTS } from '../engine/steward.js';
import { scenarioById, scenarioMet } from '../engine/scenarios.js';

const FILE = path.join(store.DATA, 'results.json');
let table = null;           // { v, games }
const checked = new Set();  // 这次启动里看过、还没结束的对局，不重复加载
let timer = null;

function load() {
  if (table) return table;
  try { table = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { table = null; }
  if (!table || typeof table.games !== 'object') table = { v: 1, games: {} };
  return table;
}

function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const tmp = `${FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(table));
    fs.renameSync(tmp, FILE);
  }, 300);
}

// 同一个模型不分接入归并：按模型名的最后一段（openai/gpt-x 和 gpt-x 算一个）
export function contestantKey(s) {
  if (s.kind === 'bot') return `bot:${s.bot}`;
  if (s.kind === 'human') return `human:${s.name || '亲自执政'}`;
  return `llm:${String(s.model || '?').split('/').pop().toLowerCase()}`;
}
function contestantLabel(s) {
  if (s.kind === 'bot') return BOTS[s.bot]?.name || s.bot;
  if (s.kind === 'human') return s.name || '亲自执政';
  return String(s.model || '?').split('/').pop();
}

const OVERFLOW = /写满/;
const FEW = 5; // 少于这么多局的战绩卡标“样本少”，排在后面

// 每座城一局里的"事迹"（成就要用）：背约、屠龙驭龙、奇观、攻城略地、结盟、议案
function featsOf(game, id) {
  const f = { betray: 0, dragon: 0, wonders: 0, captures: 0, falls: 0, allies: 0, motions: 0 };
  for (const y of game.years || []) {
    for (const e of y.record?.chronicle || []) {
      const cs = e.cities || [];
      if (e.kind === 'betray' && cs[0] === id) f.betray++;
      else if (e.kind === 'dragon' && cs.includes(id) && /屠龙|驭龙/.test(e.text)) f.dragon++;
      else if ((e.kind === 'wonder' || e.kind === 'gate' || e.kind === 'hall') && cs[0] === id) f.wonders++;
      else if (e.kind === 'capture' && cs[0] === id) f.captures++;
      else if (e.kind === 'fall' && cs[0] === id) f.falls++;
      else if (e.kind === 'treaty' && e.alliance && cs.includes(id)) f.allies++;
      else if (e.kind === 'motion' && e.passed && e.by === id) f.motions++;
    }
  }
  return f;
}
export const RESULT_V = 2; // 2：每座城加了 feats

// 一局已结束的对局 → 一条结果。没结束返回 null
export function resultOf(game) {
  const st = game.state;
  if (!st?.over) return null;
  const order = placeOrder(st);
  const n = st.ids.length;
  const seats = st.ids.map((id, i) => {
    const s = game.config.seats[i] || {};
    let rejects = 0, overflow = 0, years = 0;
    for (const y of game.years || []) {
      const d = y.dipl?.[id], c = y.decide?.[id];
      if (!d && !c) continue;
      years++;
      rejects += (d?.rejects?.length || 0) + (c?.rejects?.length || 0);
      for (const x of [d, c]) if (x?.error && OVERFLOW.test(x.error)) overflow++;
    }
    const u = game.usage?.byCity?.[id] || {};
    const place = order.indexOf(id);
    return {
      seat: id, key: contestantKey(s), label: contestantLabel(s), kind: s.kind === 'bot' ? s.bot : s.kind,
      model: s.kind === 'llm' ? s.model : undefined, provider: s.kind === 'llm' ? s.provider : undefined,
      contestant: game.series ? game.series.order[i] : undefined,
      score: st.cities[id].score, place, won: place === 0, alive: st.cities[id].alive,
      rejects, overflow, years, feats: featsOf(game, id), calls: u.calls || 0, fails: u.fails || 0, cost: u.cost || 0, completion: u.completion || 0, ms: u.ms || 0,
    };
  });
  const sc = game.config.scenario ? scenarioById(game.config.scenario) : null;
  if (sc) for (const x of seats) if (x.kind === 'human') x.goal = scenarioMet(sc, { ...x, winnerType: st.winner?.type || 'score' });
  return {
    id: game.id, at: game.finishedAt || game.updatedAt || game.createdAt, players: n,
    endless: !!game.config.endless, years: game.config.years, endYear: st.winner?.year ?? st.year - 1,
    winnerType: st.winner?.type || 'score', seed: game.config.seed, v: RESULT_V,
    scenario: game.config.scenario || undefined,
    series: game.series ? { id: game.series.id, round: game.series.round, rotation: game.series.rotation } : null,
    seats,
  };
}

// 对局打完时调用（也可以重复调用，同一局只记一次，除非 force）
export function record(game, { force = false } = {}) {
  load();
  if (!force && table.games[game.id]) return table.games[game.id];
  const r = resultOf(game);
  if (!r) return null;
  table.games[game.id] = r;
  save();
  return r;
}

// 把还没进表的已结束对局补进来
function backfill() {
  load();
  let added = 0;
  for (const id of store.listGameIds()) {
    if ((table.games[id] && (table.games[id].v || 1) >= RESULT_V) || checked.has(id)) continue;
    let g = null;
    try {
      // 有只读题头的存档格式时先看题头，没打完的局不用整局加载
      const head = store.loadGameHead ? store.loadGameHead(id) : null;
      if (head && !head.state?.over) { checked.add(id); continue; }
      g = store.loadGame(id);
    } catch { /* 坏档跳过 */ }
    if (g?.state?.over) { const r = resultOf(g); if (r) { table.games[id] = r; added++; } }
    else if (table.games[id]) checked.add(id); // 旧版结果但存档读不出来：留着旧的
    else checked.add(id);
  }
  if (added) save();
}

// 当前还在的对局的结果（删掉的局不算）
export function allResults() {
  backfill();
  const ids = new Set(store.listGameIds());
  return Object.values(table.games).filter((r) => ids.has(r.id));
}

export function resultsFor(ids) {
  load();
  return ids.map((id) => table.games[id]).filter(Boolean);
}

// 群英谱：filter = { scope: 'all' | 'series', players: 2|3|4|null, mode: 'timed'|'endless'|null }
export function records(filter = {}) {
  const all = allResults();
  const list = all.filter((r) =>
    (filter.scope !== 'series' || r.series) &&
    (!filter.players || r.players === Number(filter.players)) &&
    (!filter.mode || (filter.mode === 'endless') === r.endless));
  // 战绩卡里各人局数不同，不能比胜局总数：按名次分（跨人数可比）排，再比胜率、平均分；不到 FEW 局的排在后面
  const rows = standings(list, (s) => s.key).sort((a, b) => (b.games >= FEW) - (a.games >= FEW) || b.avgNorm - a.avgNorm || b.winRate - a.winRate || b.avgScore - a.avgScore);
  for (const row of rows) {
    // 只留需要的字段，对手按交手次数排
    row.vs = Object.entries(row.vs).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.games - a.games);
    delete row.places;
  }
  return { games: list.length, totalGames: all.length, seriesGames: all.filter((r) => r.series).length, rows };
}
