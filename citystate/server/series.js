// 轮换座位系列赛：一组参赛者按 engine/series.js 的排表一局局打下去，每局都是普通对局（照常存档、回放），
// 只是多了 game.series = { id, round, rotation, order } 标记。系列自己的存档很小：citystate/data/series/<id>.json。
//
// 每局结束靠监听 runner 的 'game' 事件判断：finished → 开下一局；paused（网络暂停、等自动续跑）→ 接着等；
// stopped / error / interrupted → 整个系列暂停，点“继续”从停下的那局接着打。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import * as store from './store.js';
import * as runner from './runner.js';
import * as results from './results.js';
import { rotationSchedule, standings } from '../engine/series.js';
import { SEATS } from '../engine/constants.js';

export const events = new EventEmitter();
export const MAX_ROUNDS = 10;
const DIR = path.join(store.DATA, 'series');
fs.mkdirSync(DIR, { recursive: true });

const active = new Map(); // id -> { S, stopped, wake }
const cache = new Map();  // id -> S（系列存档很小，全放内存）

// —— 存档 ——
function newId() {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `s_${stamp}_${crypto.randomBytes(3).toString('hex')}`;
}
const safe = (id) => {
  if (!/^s_[\w-]+$/.test(id)) throw new Error('非法 id');
  return id;
};
function file(id) { return path.join(DIR, `${safe(id)}.json`); }
function save(S) {
  S.updatedAt = Date.now();
  const f = file(S.id), tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(S));
  fs.renameSync(tmp, f);
}
function load(id) {
  if (cache.has(id)) return cache.get(id);
  const f = file(id);
  if (!fs.existsSync(f)) return null;
  const S = JSON.parse(fs.readFileSync(f, 'utf8'));
  cache.set(id, S);
  return S;
}
function listIds() {
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
}

// —— 配置 ——
// 参赛者沿用开局的席位格式；同一个参赛者报两次时标上 #1 #2
export function normalize(body, deps) {
  const seats = Array.isArray(body.seats) ? body.seats : [];
  if (seats.some((s) => s.kind === 'human')) throw new Error('系列赛要连打很多局，不能有亲自执政的席位');
  const cfg = runner.normalizeConfig({ ...body, seats, personas: false }, deps);
  const rounds = Math.max(1, Math.min(MAX_ROUNDS, Math.floor(Number(body.rounds) || 1)));
  const concurrency = Number(body.concurrency) === 2 ? 2 : 1;
  const same = {};
  for (const s of cfg.seats) same[s.label] = (same[s.label] || 0) + 1;
  const seen = {};
  const contestants = cfg.seats.map((s) => {
    const label = same[s.label] > 1 ? `${s.label} #${(seen[s.label] = (seen[s.label] || 0) + 1)}` : s.label;
    return { ...s, label };
  });
  return { cfg, rounds, concurrency, contestants, games: rounds * contestants.length };
}

export function estimate(body, deps) {
  const { cfg, rounds, contestants, games } = normalize(body, deps);
  const e = runner.estimate(cfg, deps);
  const mul = (k) => (typeof e[k] === 'number' ? e[k] * games : e[k]);
  return { ...e, perGame: { calls: e.calls, cost: e.cost, worst: e.worst }, calls: mul('calls'), cost: mul('cost'), worst: mul('worst'), promptTokens: mul('promptTokens'), completionTokens: mul('completionTokens'), games, rounds, players: contestants.length, budget: cfg.budget ?? null };
}

// —— 摘要 ——
function spent(S) {
  return Object.values(S.games || {}).reduce((a, g) => a + (g.cost || 0), 0);
}
function seriesResults(S) {
  return results.resultsFor(S.schedule.map((x) => x.gameId).filter(Boolean));
}
function table(S) {
  const rows = standings(seriesResults(S), (s) => (s.contestant == null ? null : `c${s.contestant}`));
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  // 一局没打完时也列出所有参赛者
  return S.contestants.map((c, i) => {
    const r = byKey[`c${i}`] || { games: 0, wins: 0, avgPoints: 0, avgNorm: 0, avgScore: 0, winTypes: {}, bySeat: {}, rejects: 0, fails: 0, calls: 0, cost: 0, overflow: 0 };
    delete r.places; delete r.vs;
    return { ...r, key: `c${i}`, index: i, label: c.label, kind: c.kind === 'bot' ? c.bot : c.kind, model: c.model };
  }).sort((a, b) => b.wins - a.wins || b.avgNorm - a.avgNorm || b.avgScore - a.avgScore || a.index - b.index);
}

export function summary(S) {
  const done = S.schedule.filter((x) => S.games[x.gameId]?.status === 'finished').length;
  const cur = S.schedule.find((x) => S.games[x.gameId]?.status !== 'finished');
  const top = table(S)[0];
  return {
    id: S.id, createdAt: S.createdAt, updatedAt: S.updatedAt, status: S.status, error: S.error || null,
    rounds: S.rounds, concurrency: S.concurrency, players: S.contestants.length, total: S.schedule.length, done,
    current: cur && S.status !== 'finished' ? { round: cur.round, rotation: cur.rotation, gameId: cur.gameId } : null,
    seed: S.config.seed, years: S.config.years, endless: !!S.config.endless, budget: S.config.budget ?? null,
    contestants: S.contestants.map((c) => ({ label: c.label, kind: c.kind === 'bot' ? c.bot : c.kind })),
    leader: top && top.games ? { label: top.label, wins: top.wins } : null,
    cost: spent(S),
  };
}

export function detail(S) {
  return {
    ...summary(S),
    config: S.config,
    seats: SEATS.slice(0, S.contestants.length).map(({ id, name, color, crest }) => ({ id, name, color, crest })),
    schedule: S.schedule.map((x) => ({ ...x, game: S.games[x.gameId] || null })),
    standings: table(S),
  };
}

function emit(S) {
  events.emit('series', { id: S.id, summary: summary(S) });
}

// 记下一局的最新摘要（来自 runner 的事件）
function note(S, s) {
  S.games[s.id] = {
    status: s.status, year: s.year, cost: s.cost || 0, error: s.error || null,
    winner: s.winner ? { id: s.winner.id, type: s.winner.type, year: s.winner.year } : null,
    scores: Object.fromEntries((s.seats || []).map((x) => [x.id, x.score])),
  };
}

// —— 运行 ——
const ENDED = new Set(['finished', 'stopped', 'error', 'interrupted']);

runner.events.on('game', ({ id, summary: s }) => onGame(id, s));
runner.events.on('year', ({ id, summary: s }) => {
  const S = owner(id);
  if (!S) return;
  note(S, s);
  emit(S);
});

// 这一局属于哪个系列（在跑的、停着的都算：停止系列时最后那条“已停止”事件也要记下）
function owner(gameId) {
  for (const S of cache.values()) if (S.schedule.some((x) => x.gameId === gameId)) return S;
  return null;
}

function onGame(id, s) {
  if (s?.status === 'finished') {
    try { const g = runner.getGame(id); if (g) results.record(g); } catch (e) { console.error(`[城邦争霸] 记录战绩失败 ${id}：${e.message}`); }
  }
  const S = owner(id);
  if (!S) return;
  note(S, { ...s, error: s.error ?? runner.getGame(id)?.error });
  save(S);
  emit(S);
  if (ENDED.has(s.status)) active.get(S.id)?.wake?.();
}

function gameBody(S, entry, budget) {
  return {
    seats: entry.order.map((ci) => {
      const c = S.contestants[ci];
      return c.kind === 'bot' ? { kind: 'bot', bot: c.bot } : { kind: 'llm', provider: c.provider, model: c.model };
    }),
    seed: entry.seed, years: S.config.years, mode: S.config.endless ? 'endless' : 'timed', victories: S.config.victories, duel: !!S.config.duel, era: !!S.config.era,
    temperature: S.config.temperature, maxTokens: S.config.maxTokens, budget,
  };
}

function pause(S, msg, status = 'stopped') {
  S.status = status;
  S.error = msg;
}

async function loop(A, deps) {
  const S = A.S;
  const label = (x) => `第 ${x.round} 轮第 ${x.rotation + 1} 局`;
  while (!A.stopped) {
    const pending = S.schedule.filter((x) => S.games[x.gameId]?.status !== 'finished');
    if (!pending.length) { S.status = 'finished'; S.finishedAt = Date.now(); S.error = null; break; }
    // 正在跑的、等自动续跑的都算占着名额
    const busy = pending.filter((x) => x.gameId && (runner.getLive(x.gameId) || S.games[x.gameId]?.status === 'paused'));
    let problem = null;
    for (const x of pending) {
      if (busy.length >= S.concurrency) break;
      if (busy.includes(x)) continue;
      const left = S.config.budget != null ? S.config.budget - spent(S) : null;
      if (left != null && left <= 0) { problem = `达到系列花费上限：已花 $${spent(S).toFixed(3)}，上限 $${S.config.budget}。调高上限后可以继续`; break; }
      try {
        if (x.gameId && S.games[x.gameId]) {
          // 停下的那局接着打；这局自己的上限 = 它已经花的 + 系列还剩的
          const cost = S.games[x.gameId].cost || 0;
          runner.resumeGame(x.gameId, deps, left != null ? { budget: Math.round((cost + left) * 100) / 100 } : {});
        } else {
          const g = runner.createGame(gameBody(S, x, left != null ? Math.round(left * 100) / 100 : ''), deps);
          g.series = { id: S.id, round: x.round, rotation: x.rotation, order: x.order };
          store.saveGame(g, { now: true });
          x.gameId = g.id;
          note(S, runner.summary(g));
        }
        busy.push(x);
      } catch (e) {
        if (/已经在进行/.test(e.message)) { busy.push(x); continue; }
        if (/已经结束/.test(e.message)) {
          // 局已经打完但我们没收到事件（比如服务重启前刚好打完）
          const g = runner.getGame(x.gameId);
          if (g) { results.record(g); note(S, runner.summary(g)); }
          continue;
        }
        problem = `${label(x)}没能开始：${e.message}`;
        break;
      }
    }
    save(S);
    emit(S);
    if (problem && !busy.length) { pause(S, problem); break; }
    if (!busy.length) continue; // 刚补记了打完的局，重新排
    // 等某一局结束（或者用户停止）
    await new Promise((resolve) => { A.wake = resolve; });
    A.wake = null;
    if (A.stopped) break;
    // 有局停下来（不是打完）：整个系列暂停，等人处理
    const bad = S.schedule.find((x) => x.gameId && ['stopped', 'error', 'interrupted'].includes(S.games[x.gameId]?.status));
    if (bad) {
      const err = S.games[bad.gameId].error;
      // 别的还在跑的局不打断，让它们跑完；只是不再开新局
      A.draining = true;
      pause(S, `${label(bad)}停下了${err ? `：${err}` : ''}。处理好后点“继续”从这局接着打`);
      const still = () => S.schedule.some((x) => x.gameId && runner.getLive(x.gameId));
      while (still() && !A.stopped) { await new Promise((resolve) => { A.wake = resolve; }); A.wake = null; }
      break;
    }
    if (problem) { pause(S, problem); break; }
  }
  if (A.stopped && S.status !== 'finished') { S.status = 'stopped'; S.error = null; }
}

function start(S, deps) {
  const A = { S, stopped: false, wake: null };
  active.set(S.id, A);
  S.status = 'running';
  S.error = null;
  save(S);
  emit(S);
  loop(A, deps).catch((e) => pause(S, `出错：${e.message}`, 'error')).finally(() => {
    active.delete(S.id);
    save(S);
    emit(S);
  });
}

// —— 对外 ——
export function createSeries(body, deps) {
  const { cfg, rounds, concurrency, contestants } = normalize(body, deps);
  const S = {
    id: newId(), createdAt: Date.now(), updatedAt: Date.now(), status: 'running', error: null,
    config: { seed: cfg.seed, years: cfg.years, endless: cfg.endless, victories: cfg.victories, duel: !!cfg.duel, era: !!cfg.era, temperature: cfg.temperature, maxTokens: cfg.maxTokens, budget: cfg.budget },
    rounds, concurrency, contestants,
    schedule: rotationSchedule(contestants.length, rounds, cfg.seed).map((x) => ({ ...x, gameId: null })),
    games: {},
  };
  cache.set(S.id, S);
  start(S, deps);
  return S;
}

export function resumeSeries(id, deps, body = {}) {
  if (active.has(id)) throw new Error('系列赛已经在进行');
  const S = load(id);
  if (!S) throw new Error('没有这个系列赛');
  if (S.status === 'finished') throw new Error('系列赛已经打完');
  if (body && 'budget' in body) {
    const n = Number(body.budget);
    S.config.budget = Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  }
  // 系列停着的时候可能有人在对局页单独续跑 / 打完了某局：先按存档刷新一遍
  for (const x of S.schedule) {
    if (!x.gameId) continue;
    const g = runner.getGame(x.gameId);
    if (!g) { delete S.games[x.gameId]; x.gameId = null; continue; } // 那局被删了：重开
    note(S, { ...runner.summary(g), error: g.error });
    if (g.state.over) results.record(g);
  }
  start(S, deps);
  return S;
}

export function stopSeries(id) {
  const A = active.get(id);
  if (!A) throw new Error('系列赛没有在进行');
  A.stopped = true;
  for (const x of A.S.schedule) {
    if (!x.gameId) continue;
    const st = A.S.games[x.gameId]?.status;
    if (runner.getLive(x.gameId) || st === 'paused') { try { runner.stopGame(x.gameId); } catch {} }
  }
  A.wake?.();
}

export function removeSeries(id) {
  if (active.has(id)) throw new Error('系列赛还在进行，先停止');
  const S = load(id);
  if (!S) return;
  for (const x of S.schedule) if (x.gameId) { try { runner.removeGame(x.gameId); } catch {} }
  cache.delete(id);
  const f = file(id);
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

export function listSeries() {
  return listIds().map((id) => { try { return load(id); } catch { return null; } }).filter(Boolean).map(summary).sort((a, b) => b.createdAt - a.createdAt);
}

// 服务启动时：上次在跑的系列标成中断；没设 CITYSTATE_NO_RESUME=1 就接着打
export function init(deps) {
  for (const id of listIds()) {
    let S;
    try { S = load(id); } catch { continue; }
    if (S && S.status === 'running') { S.status = 'interrupted'; save(S); }
  }
  if (process.env.CITYSTATE_NO_RESUME === '1') return;
  for (const id of listIds()) {
    const S = load(id);
    if (S?.status !== 'interrupted') continue;
    try { resumeSeries(id, deps); console.log(`已续跑系列赛 ${id}`); } catch (e) { console.log(`系列赛 ${id} 没能续跑：${e.message}`); }
  }
}

// —— 接口：/api/series… 和 /api/records。处理了返回 true ——
export async function api(req, res, url, { send, readBody, deps }) {
  const p = url.pathname;
  const M = req.method;
  if (p === '/api/records' && M === 'GET') {
    const q = url.searchParams;
    return send(res, 200, results.records({ scope: q.get('scope') || 'all', players: q.get('players') || null, mode: q.get('mode') || null })), true;
  }
  if (p === '/api/series' && M === 'GET') return send(res, 200, listSeries()), true;
  if (p === '/api/series' && M === 'POST') {
    const S = createSeries(await readBody(req), deps);
    return send(res, 200, { id: S.id }), true;
  }
  if (p === '/api/series/estimate' && M === 'POST') return send(res, 200, estimate(await readBody(req), deps)), true;
  const m = p.match(/^\/api\/series\/(s_[\w-]+)(\/\w+)?$/);
  if (!m) return false;
  const [, id, rest = ''] = m;
  if (rest === '' && M === 'GET') {
    const S = load(id);
    if (!S) return send(res, 404, { error: '没有这个系列赛' }), true;
    return send(res, 200, detail(S)), true;
  }
  if (rest === '' && M === 'DELETE') { removeSeries(id); return send(res, 200, { ok: true }), true; }
  if (rest === '/stop' && M === 'POST') { stopSeries(id); return send(res, 200, { ok: true }), true; }
  if (rest === '/resume' && M === 'POST') { resumeSeries(id, deps, await readBody(req)); return send(res, 200, { ok: true }), true; }
  return false;
}
