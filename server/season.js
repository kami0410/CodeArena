// 赛季：每一代 写代码 → 试运行修错 → 循环赛 → 战报 → 下一代。
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { MODES } from '../modes/index.js';
import { chat } from './llm.js';
import { runMatch } from './match.js';
import { systemPrompt, firstPrompt, evolvePrompt, fixPrompt, extractCode } from './prompts.js';
import { saveSeason, loadSeason, listSeasonIds, saveReplay, newId, removeSeason, removeReplay } from './store.js';
import { builtinBot, builtinList, builtinMeta, hasBuiltin } from './roster.js';
import { getProvider, usable } from './providers.js';
import { getImport, listImports } from './imports.js';

const shortModel = (m) => String(m || '').replace(/^.*\//, '');

export const seasonEvents = new EventEmitter();
const live = new Map(); // id -> { season, abort }

const REASON = { ko: '击败', timeout: '时间到判定', draw: '平局' };
const MAX_GENS = 50;
const LIMITS = { generations: [1, MAX_GENS, 5], rounds: [1, 6, 2], candidates: [1, 4, 1] };
const clampCfg = (k, v, lo = LIMITS[k][0]) => Math.max(lo, Math.min(LIMITS[k][1], Math.floor(Number(v)) || LIMITS[k][2]));

function log(season, text, kind = 'info') {
  const entry = { time: Date.now(), text, kind };
  season.log.push(entry);
  if (season.log.length > 1500) season.log.splice(0, season.log.length - 1500);
  seasonEvents.emit('log', { id: season.id, ...entry });
  touch(season);
}

function touch(season) {
  saveSeason(season);
  seasonEvents.emit('update', summary(season));
}

export function summary(s) {
  const last = [...s.gens].reverse().find((g) => g.standings?.length);
  return {
    id: s.id, title: s.title, mode: s.mode, status: s.status, createdAt: s.createdAt, finishedAt: s.finishedAt || null,
    config: s.config, fighters: s.fighters.map(({ id, name, color, builtin, llm, out }) => ({ id, name, color, builtin: !!builtin, llm: llm || null, out: !!out })),
    gensDone: s.gens.filter((g) => g.standings?.length).length, current: s.current, usage: s.usage,
    leader: last ? withCurrentName(s, last.standings[0]) : null, error: s.error || null,
  };
}

// 积分榜里存的是当时的名字；赛季调整改名后用现在的名字和颜色
function withCurrentName(s, row) {
  const f = s.fighters.find((x) => x.id === row.id);
  return f ? { ...row, name: f.name, color: f.color } : row;
}

function seedFor(...parts) {
  return crypto.createHash('sha1').update(parts.join('|')).digest().readUInt32LE(0);
}

export function listSeasons() {
  const out = [];
  for (const id of listSeasonIds()) {
    const s = live.get(id)?.season || loadSeason(id);
    if (s) out.push(summary(s));
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

export function getSeason(id) {
  return live.get(id)?.season || loadSeason(id);
}

// 选手最新一代能用的代码：{ g, entry }；跳过正在写的、模型请求失败缺席的。快速对战和导出都用它
export function latestCode(season, fid) {
  for (let g = season.gens.length - 1; g >= 0; g--) {
    const e = season.gens[g].entries?.[fid];
    if (e?.code && e.status !== 'writing' && e.status !== 'benched') return { g, entry: e };
  }
  return null;
}

// 某模式下所有赛季里能拉出来打快速对战的 AI 选手（每人取最新一代）
export function fightersForMode(modeId) {
  const out = [];
  for (const id of listSeasonIds()) {
    const s = getSeason(id);
    if (!s || s.mode !== modeId) continue;
    for (const f of s.fighters) {
      if (f.builtin) continue;
      const last = latestCode(s, f.id);
      if (!last) continue;
      const g = last.g;
      out.push({ ref: `season:${s.id}:${g}:${f.id}`, label: `${f.name} · 第 ${g + 1} 代${f.llm?.model ? `（${shortModel(f.llm.model)}）` : ''}`, season: s.title, seasonId: s.id, name: f.name, gen: g + 1, model: f.llm?.model ? shortModel(f.llm.model) : '', color: f.color, createdAt: s.createdAt });
    }
  }
  for (const r of listImports(modeId)) out.push({ ref: r.ref, label: `${r.name}${r.model ? `（${shortModel(r.model)}）` : ''}`, season: '外部导入', name: r.name, model: r.model ? shortModel(r.model) : '', color: r.color, createdAt: r.createdAt, imported: true });
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

export function markInterrupted() {
  for (const id of listSeasonIds()) {
    const s = loadSeason(id);
    if (s && (s.status === 'running' || s.status === 'queued')) {
      s.status = 'interrupted';
      s.current = { ...s.current, phase: '服务重启，赛季中断（可以继续）' };
      saveSeason(s, { now: true });
    }
  }
}

// 选手的"接入 + 模型"：开赛时就把默认模型解析成具体名字记下来，之后改默认设置不影响这个赛季
function resolveLlm(x) {
  const pid = typeof x?.provider === 'string' && x.provider ? x.provider : 'default';
  const p = getProvider(pid);
  if (!p) throw new Error(`找不到接入「${pid}」`);
  if (!usable(p)) throw new Error(`接入「${p.name}」还没有配置 API Key`);
  const model = String(x?.model || '').trim().slice(0, 120) || p.model;
  if (/[\r\n]/.test(model)) throw new Error('模型名含有非法字符');
  return { provider: p.id, providerName: p.name, model };
}

// —— 选手的构造与校验：开赛和赛季调整共用 ——
const MAX_AI = 8;
const fighterId = (v, def) => String(v || def).replace(/[^\w-]/g, '').slice(0, 24) || def;
const fighterName = (v, def) => String(v ?? '').trim().slice(0, 12) || def;
const fighterColor = (v, def = '#cccccc') => (/^#[0-9a-f]{6}$/i.test(v) ? v : def);
const fighterTemp = (v, def = 0.8) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1.5, n)) : def; };

function makeAiFighter(f, i) {
  return {
    id: fighterId(f.id, `f${i}`),
    name: fighterName(f.name, `选手${i + 1}`),
    persona: String(f.persona || '').slice(0, 400),
    color: fighterColor(f.color),
    temperature: fighterTemp(f.temperature),
    llm: resolveLlm(f.llm),
  };
}

const validChampion = (modeId, id) => hasBuiltin(modeId, id) || (String(id).startsWith('import:') && getImport(String(id).slice(7))?.mode === modeId);

function makeChampion(id) {
  if (id.startsWith('import:')) {
    const r = getImport(id.slice(7));
    return { id: `imp-${r.id.slice(-8)}`, name: r.name.slice(0, 12), color: r.color, builtin: id, model: r.model || null, persona: `外部导入的程序${r.model ? `（${r.model} 写的）` : ''}，不会进化` };
  }
  const meta = builtinList().find((b) => b.id === id);
  return { id: `builtin-${id}`, name: meta.name, color: meta.color, builtin: id, persona: `${meta.desc}（不会进化）` };
}

// 还在场上的（没被踢出）选手里至少 1 名 AI、总数不少于 2
function checkRoster(fighters) {
  const active = fighters.filter((f) => !f.out);
  if (new Set(fighters.map((f) => f.id)).size !== fighters.length) throw new Error('选手 id 重复');
  if (active.length < 2 || !active.some((f) => !f.builtin)) throw new Error('至少需要 1 名 AI 选手，且参赛者总数不少于 2');
  if (fighters.filter((f) => !f.builtin).length > MAX_AI) throw new Error(`AI 选手最多 ${MAX_AI} 名`);
}

export function createSeason(cfg) {
  const mode = MODES[cfg.mode];
  if (!mode) throw new Error('未知模式');
  const fighters = (cfg.fighters || []).slice(0, MAX_AI).map(makeAiFighter);
  const champs = [...new Set(Array.isArray(cfg.champions) ? cfg.champions : cfg.baseline ? ['veteran'] : [])].filter((id) => validChampion(cfg.mode, id));
  for (const id of champs) fighters.push(makeChampion(id));
  checkRoster(fighters);
  const config = {
    generations: clampCfg('generations', cfg.generations),
    rounds: clampCfg('rounds', cfg.rounds),
    candidates: clampCfg('candidates', cfg.candidates),
    champions: champs,
    scout: !!cfg.scout,
    engine: cfg.engine !== false, // 把裁判程序源码给选手看（和 Claude 写擂主时掌握的信息对等），默认开
    elitism: cfg.elitism !== false, // 精英保留：上一代代码也参加内部选拔（借鉴 OpenEvolve / AlphaEvolve 的 elitism）
  };
  const season = {
    id: newId('s'), title: String(cfg.title || `${mode.name} 赛季`).slice(0, 40), mode: mode.id,
    createdAt: Date.now(), status: 'queued', config, fighters, gens: [], log: [],
    usage: { prompt: 0, completion: 0, cost: 0, calls: 0 },
    usageBy: {},
    current: { gen: 0, phase: '准备中', done: 0, total: 0 },
  };
  saveSeason(season, { now: true });
  run(season, 0);
  return summary(season);
}

export function resumeSeason(id) {
  if (live.has(id)) throw new Error('赛季正在进行');
  const season = loadSeason(id);
  if (!season) throw new Error('没有这个赛季');
  while (season.gens.length && !season.gens[season.gens.length - 1].standings?.length) season.gens.pop();
  if (season.gens.length >= season.config.generations) throw new Error('所有代数都打完了；想接着打，先在「调整」里把总代数调大');
  checkRoster(season.fighters);
  run(season, season.gens.length);
  return summary(season);
}

// 删除赛季：连同它的比赛回放一起删。正在跑的要先停。
export function deleteSeason(id) {
  if (live.has(id)) throw new Error('赛季正在进行，先停止再删除');
  const season = loadSeason(id);
  if (!season) throw new Error('没有这个赛季');
  let replays = 0;
  for (const gen of season.gens) for (const m of gen.matches || []) if (m.replayId) { removeReplay(m.replayId); replays++; }
  removeSeason(id);
  seasonEvents.emit('deleted', { id });
  return { ok: true, replays };
}

// 调整赛季。运行中也能改：标题、总代数、选手的名字/性格/温度/模型、踢出或请回选手（下一步起生效）。
// 停下来时还能改：每对局数、候选数、侦察/裁判源码/精英保留，加新的 AI 选手或擂主。
export function updateSeason(id, patch = {}) {
  const running = live.get(id);
  const season = running?.season || loadSeason(id);
  if (!season) throw new Error('没有这个赛季');
  const done = season.gens.filter((g) => g.standings?.length).length;
  const next = structuredClone({ title: season.title, config: season.config, fighters: season.fighters });
  if (patch.title !== undefined) next.title = String(patch.title).trim().slice(0, 40) || season.title;
  const c = patch.config || {};
  if (c.generations !== undefined) {
    // 运行中不能少于正在打的这一代
    const floor = Math.max(1, running ? season.gens.length : done);
    next.config.generations = clampCfg('generations', c.generations, floor);
  }
  const frozen = [];
  for (const k of ['rounds', 'candidates']) if (c[k] !== undefined) {
    if (running) { if (clampCfg(k, c[k]) !== season.config[k]) frozen.push(k); } else next.config[k] = clampCfg(k, c[k]);
  }
  for (const k of ['scout', 'engine', 'elitism']) if (c[k] !== undefined) {
    if (running) { if (!!c[k] !== !!season.config[k]) frozen.push(k); } else next.config[k] = !!c[k];
  }
  if (frozen.length) throw new Error('赛季运行中只能改标题、总代数和选手；其它设置先停下来再改');
  for (const fp of patch.fighters || []) {
    const f = next.fighters.find((x) => x.id === fp.id);
    if (!f) throw new Error(`没有选手 ${fp.id}`);
    if (fp.out !== undefined) f.out = !!fp.out;
    if (fp.color !== undefined) f.color = fighterColor(fp.color, f.color);
    if (f.builtin) continue; // 擂主 / 导入的程序只能踢出、请回或换颜色
    if (fp.name !== undefined) f.name = fighterName(fp.name, f.name);
    if (fp.persona !== undefined) f.persona = String(fp.persona || '').slice(0, 400);
    if (fp.temperature !== undefined) f.temperature = fighterTemp(fp.temperature, f.temperature);
    if (fp.llm !== undefined) f.llm = resolveLlm(fp.llm);
  }
  if ((patch.add?.length || patch.champions?.length) && running) throw new Error('加新选手要先停止赛季');
  (patch.add || []).forEach((f, i) => {
    const n = makeAiFighter({ ...f, id: f.id || `f${Date.now().toString(36)}${i}` }, next.fighters.length);
    next.fighters.push(n);
  });
  for (const cid of new Set(patch.champions || [])) {
    if (!validChampion(season.mode, cid)) throw new Error(`擂主 ${cid} 不能用于这个模式`);
    const ch = makeChampion(cid);
    const had = next.fighters.find((x) => x.id === ch.id);
    if (had) { had.out = false; continue; }
    next.fighters.push(ch);
    next.config.champions = [...new Set([...(next.config.champions || []), cid])];
  }
  checkRoster(next.fighters);
  // 校验都过了再一次性写回（运行中的赛季对象被循环直接读取，下一步就会用上新设置）
  season.title = next.title;
  Object.assign(season.config, next.config);
  const byId = new Map(season.fighters.map((f) => [f.id, f]));
  season.fighters = next.fighters.map((f) => (byId.has(f.id) ? Object.assign(byId.get(f.id), f) : f));
  if (!running && season.status === 'done' && done < season.config.generations) {
    season.status = 'stopped';
    season.current = { ...season.current, phase: `已调整为 ${season.config.generations} 代，可以继续` };
  }
  if (!running && season.status !== 'done' && done >= season.config.generations && done > 0) {
    season.status = 'done';
    season.finishedAt ||= Date.now();
    season.current = { gen: done, phase: '赛季结束', done: 0, total: 0 };
  }
  const what = [patch.title !== undefined && '标题', c.generations !== undefined && `总代数 ${season.config.generations}`, patch.fighters?.length && '选手', patch.add?.length && `新增 ${patch.add.length} 名 AI 选手`, patch.champions?.length && '擂主', ...['rounds', 'candidates', 'scout', 'engine', 'elitism'].filter((k) => c[k] !== undefined && !running).map(() => '赛制')].filter(Boolean);
  log(season, `赛季已调整：${[...new Set(what)].join('、') || '无变化'}${running ? '（下一步起生效）' : ''}`, 'warn');
  if (!running) saveSeason(season, { now: true });
  return summary(season);
}

export function stopSeason(id) {
  const l = live.get(id);
  if (!l) throw new Error('赛季没有在运行');
  l.abort.abort();
  log(l.season, '收到停止指令，当前步骤结束后停止', 'warn');
}

async function run(season, fromGen) {
  const abort = new AbortController();
  live.set(season.id, { season, abort });
  season.status = 'running';
  season.error = null;
  const mode = MODES[season.mode];
  log(season, fromGen === 0 ? `赛季开始：${mode.name}，${season.fighters.length} 名参赛者，共 ${season.config.generations} 代` : `从第 ${fromGen + 1} 代继续赛季`, 'head');
  try {
    for (let g = fromGen; g < season.config.generations; g++) {
      if (abort.signal.aborted) throw new Stop();
      const gen = { index: g, entries: {}, matches: [], standings: [] };
      season.gens.push(gen);
      await codingPhase(season, mode, g, gen, abort.signal);
      if (abort.signal.aborted) throw new Stop();
      await tournament(season, mode, g, gen, abort.signal);
      const top = gen.standings[0];
      log(season, `第 ${g + 1} 代结束，领先者：${top.name}（${top.pts} 分，${top.w} 胜 ${top.d} 平 ${top.l} 负）`, 'head');
    }
    season.status = 'done';
    season.finishedAt = Date.now();
    season.current = { gen: season.config.generations, phase: '赛季结束', done: 0, total: 0 };
    log(season, '赛季结束', 'head');
  } catch (e) {
    if (e instanceof Pause) {
      // 这一代没法打（AI 全缺席等）：退回到上一代结束时的状态，修好以后可以继续
      while (season.gens.length && !season.gens[season.gens.length - 1].standings?.length) season.gens.pop();
      season.status = 'stopped';
      season.error = e.message;
      season.current = { ...season.current, phase: '已暂停（修好后可以继续）' };
      log(season, `赛季暂停：${e.message}`, 'error');
    } else if (e instanceof Stop || abort.signal.aborted) {
      season.status = 'stopped';
      season.current = { ...season.current, phase: '已停止（可以继续）' };
      log(season, '赛季已停止', 'warn');
    } else {
      season.status = 'failed';
      season.error = String(e.message || e);
      season.current = { ...season.current, phase: '出错' };
      log(season, `赛季出错：${season.error}`, 'error');
    }
  } finally {
    live.delete(season.id);
    saveSeason(season, { now: true });
    seasonEvents.emit('update', summary(season));
  }
}

class Stop extends Error {}
class Pause extends Error {}

// 选手最近一代能用的代码（跳过本代缺席、正在写的）
function lastGood(season, g, fid) {
  return latestCode({ gens: season.gens.slice(0, g) }, fid)?.entry || null;
}

function setPhase(season, gen, phase, done = 0, total = 0) {
  season.current = { gen, phase, done, total };
  touch(season);
}

// —— 写代码阶段 ——
async function codingPhase(season, mode, g, gen, signal) {
  const active = season.fighters.filter((f) => !f.out);
  const coders = active.filter((f) => !f.builtin);
  let done = 0;
  setPhase(season, g, `第 ${g + 1} 代：选手们正在写代码`, 0, coders.length);
  for (const f of active) gen.entries[f.id] = { status: f.builtin ? 'ready' : 'writing', code: null, notes: '', attempts: 0, error: null, candidates: [] };
  for (const f of active.filter((x) => x.builtin)) {
    const id = f.builtin === true ? 'veteran' : f.builtin;
    if (String(id).startsWith('import:')) {
      const r = getImport(id.slice(7));
      if (!r) throw new Error(`导入的程序 ${f.name} 已被删除`);
      gen.entries[f.id].code = r.code;
      gen.entries[f.id].notes = `外部导入的程序${r.model ? `（${r.model}）` : ''}（不进化）`;
    } else {
      gen.entries[f.id].code = builtinBot(mode.id, id).code;
      gen.entries[f.id].notes = `${builtinMeta(id)?.desc || '内置手写机器人'}（不进化）`;
    }
    gen.entries[f.id].lines = gen.entries[f.id].code.split('\n').length;
  }
  await Promise.all(coders.map(async (f) => {
    try {
      await writeEntry(season, mode, g, gen, f, signal);
    } finally {
      done++;
      setPhase(season, g, `第 ${g + 1} 代：选手们正在写代码`, done, coders.length);
    }
  }));
}

function addUsage(season, r, f) {
  for (const u of [season.usage, ((season.usageBy ||= {})[f.id] ||= { prompt: 0, completion: 0, cost: 0, calls: 0 })]) {
    u.prompt += r.usage.prompt;
    u.completion += r.usage.completion;
    u.cost += r.cost;
    u.calls++;
  }
}

async function writeEntry(season, mode, g, gen, f, signal) {
  const entry = gen.entries[f.id];
  const prev = lastGood(season, g, f.id);
  const K = season.config.candidates;
  const candidates = await Promise.all(Array.from({ length: K }, (_, k) => generateCandidate(season, mode, g, f, prev, k, signal)));
  const valid = candidates.filter((c) => c.ok);
  entry.attempts = candidates.reduce((s, c) => s + c.attempts, 0);
  if (candidates.every((c) => c.llmFailed)) {
    // 模型一次都没请求成功：本代暂时踢出，不拿上一代代码凑数，下一代再试
    const err = candidates[0]?.error || '调用大模型失败';
    Object.assign(entry, { status: 'benched', code: null, error: err });
    log(season, `${f.name}（${shortModel(f.llm?.model)}）的模型请求失败，本代暂时踢出，下一代再试。原因：${err}`, 'error');
    return;
  }
  if (!valid.length) {
    const err = candidates[0]?.error || '未知错误';
    if (prev?.code) {
      Object.assign(entry, { status: 'carried', code: prev.code, notes: prev.notes, error: err });
      log(season, `${f.name} 第 ${g + 1} 代的代码没能通过试运行，沿用上一代。原因：${err}`, 'warn');
    } else {
      Object.assign(entry, { status: 'failed', code: candidates.find((c) => c.code)?.code || 'function act(){ return null; }', error: err });
      log(season, `${f.name} 的代码没能通过试运行，只能带病上场。原因：${err}`, 'error');
    }
    return;
  }
  // 精英保留：上一代能用的代码也进选拔池，新版本打不过它就不上场，防止越改越差
  const pool = [...valid];
  const incumbent = season.config.elitism && prev?.code && prev.status !== 'failed'
    ? { k: -1, ok: true, incumbent: true, code: prev.code, notes: prev.notes, attempts: 0 } : null;
  if (incumbent) pool.push(incumbent);
  let best = pool[0];
  if (pool.length > 1) {
    log(season, incumbent ? `${f.name} 的 ${valid.length} 个新版本正在和上一代版本内部选拔` : `${f.name} 写了 ${valid.length} 个候选版本，正在内部选拔`);
    const veteran = builtinBot(mode.id, 'veteran');
    // 每个版本对老兵打 2 张图 × 正反位；同一组种子，公平比较
    await Promise.all(pool.map(async (c) => {
      const games = [];
      for (let s = 0; s < 2; s++) for (let side = 0; side < 2; side++) {
        const me = { name: f.name, code: c.code };
        const bots = side === 0 ? [me, veteran] : [veteran, me];
        games.push(runMatch({ modeId: mode.id, bots, seed: seedFor(season.id, g, f.id, 'sel', s), record: false }).then((r) => {
          const w = r.result.winner;
          return (w === side ? 3 : w === -1 ? 1 : 0) + (r.result.scores[side] - r.result.scores[1 - side]) * 0.001;
        }, () => 0));
      }
      c.score = (await Promise.all(games)).reduce((a, b) => a + b, 0) - (c.incumbent ? 0.05 : 0); // 平分时让新版本上
    }));
    pool.sort((a, b) => b.score - a.score);
    best = pool[0];
  }
  const shown = [...candidates, ...(incumbent ? [incumbent] : [])].map((c) => ({ k: c.k, ok: c.ok, score: c.score ?? null, notes: c.notes?.slice(0, 200) || '', error: c.error || null, chosen: c === best, incumbent: !!c.incumbent }));
  if (best.incumbent) {
    Object.assign(entry, { status: 'carried', code: prev.code, notes: prev.notes, error: null, candidates: shown, lines: prev.code.split('\n').length, kept: true });
    log(season, `${f.name} 第 ${g + 1} 代的新版本在内部选拔里没打过上一代（${valid.map((c) => c.score.toFixed(1)).join(' / ')} vs ${incumbent.score.toFixed(1)}），本代沿用上一代代码`, 'warn');
    return;
  }
  Object.assign(entry, {
    status: 'ready', code: best.code, notes: best.notes, error: null,
    candidates: shown,
    lines: best.code.split('\n').length,
  });
  log(season, `${f.name} 交出第 ${g + 1} 代代码（${entry.lines} 行）：${firstLine(best.notes)}`, 'code');
}

function firstLine(s) {
  return (s || '').split('\n').map((x) => x.trim()).filter(Boolean)[0]?.slice(0, 80) || '（没写思路）';
}

async function generateCandidate(season, mode, g, f, prev, k, signal) {
  const messages = [{ role: 'system', content: systemPrompt(mode, f) }];
  const engine = season.config.engine === true; // 这个开关之前建的赛季没有它，保持原样
  if (g === 0 || !prev?.code) messages.push({ role: 'user', content: firstPrompt(mode, { engine }) });
  else {
    const scout = season.config.scout
      ? season.fighters.filter((o) => o.id !== f.id && !o.out).map((o) => ({ name: o.name, code: lastGood(season, g, o.id)?.code || '' })).filter((o) => o.code)
      : null;
    const prevGen = season.generations[g - 1];
    const topId = prevGen?.standings?.[0]?.fighterId;
    const topF = topId && topId !== f.id ? season.fighters.find((x) => x.id === topId) : null;
    const topNotes = topF ? prevGen?.entries?.[topId]?.notes : '';
    const leaderInsight = topF && topNotes ? { name: topF.name, notes: topNotes.slice(0, 500) } : null;
    messages.push({ role: 'user', content: evolvePrompt(mode, { gen: g, prevNotes: prev.notes, prevCode: prev.code, report: prev.reportForNext || '（无战报）', scout, leaderInsight, engine }) });
  }
  let attempts = 0, lastErr = null, code = null, notes = '', answered = false;
  const temperature = Math.min(1.5, f.temperature + k * 0.1);
  for (let tryNo = 0; tryNo < 3; tryNo++) {
    if (signal.aborted) throw new Stop();
    attempts++;
    let r;
    try {
      r = await chat(messages, { temperature, signal, provider: f.llm?.provider || 'default', model: f.llm?.model });
    } catch (e) {
      if (signal.aborted) throw new Stop();
      lastErr = `调用大模型失败：${e.message}`;
      if (e.retryable === false) break; // 403 / 400 之类，重试也没用
      continue;
    }
    answered = true;
    addUsage(season, r, f);
    touch(season);
    const ex = extractCode(r.content);
    code = ex.code;
    notes = ex.notes || notes;
    messages.push({ role: 'assistant', content: r.content });
    if (!code) {
      lastErr = '回复里没有找到 ```js 代码块';
      messages.push({ role: 'user', content: fixPrompt(lastErr) });
      continue;
    }
    const err = await trial(mode, code, seedFor(season.id, g, f.id, k, tryNo));
    if (!err) return { ok: true, code, notes, attempts, k };
    lastErr = err;
    log(season, `${f.name} 的代码试运行出错，正在自我修复：${err.slice(0, 120)}`, 'warn');
    messages.push({ role: 'user', content: fixPrompt(err) });
  }
  return { ok: false, code, notes, attempts, error: lastErr, k, llmFailed: !answered };
}

// 试运行：对内置新兵打一场，检查编译错误、报错率、超时
async function trial(mode, code, seed) {
  const rookie = builtinBot(mode.id, 'rookie');
  let r;
  try {
    r = await runMatch({ modeId: mode.id, bots: [{ name: 'me', code }, rookie], seed, record: false }, { wallTimeoutMs: 120000 });
  } catch (e) {
    return `试运行崩溃：${e.message}`;
  }
  const b = r.botReports[0];
  if (b.compileError) return `代码无法加载：${b.compileError}`;
  if (b.disabled) return `超时太多被判失控（单次调用超过 30 毫秒共 ${b.timeouts} 次），请大幅减少每 tick 的计算量`;
  const calls = r.result.ticks || 1;
  if (b.errors > calls * 0.05) return `运行时频繁报错（${b.errors} 次）。示例：${b.errorSamples.map((e) => `第 ${e.tick} tick：${e.msg}`).join('；')}`;
  if (b.timeouts > 3 || b.slow > Math.max(10, calls * 0.01)) return `有 ${b.slow + b.timeouts} 次调用超过 30 毫秒（最慢 ${b.slowestMs} 毫秒），请减少计算量，或用 Date.now() 给搜索加时间预算`;
  return null;
}

// —— 循环赛 ——
async function tournament(season, mode, g, gen, signal) {
  // 只有本代交了代码的选手上场；被踢出的、模型请求失败缺席的都不排进赛程
  const fs = season.fighters.filter((f) => !f.out && gen.entries[f.id]?.code && gen.entries[f.id].status !== 'benched');
  gen.players = fs.map((f) => f.id);
  gen.benched = season.fighters.filter((f) => gen.entries[f.id]?.status === 'benched').map((f) => ({ id: f.id, name: f.name, error: gen.entries[f.id].error }));
  if (!fs.some((f) => !f.builtin)) throw new Pause(gen.benched.length ? `第 ${g + 1} 代所有 AI 选手的模型请求都失败了（${gen.benched.map((b) => b.name).join('、')}）。检查接入或在「调整」里换模型后点继续` : '没有可以上场的 AI 选手');
  if (fs.length < 2) throw new Pause(`第 ${g + 1} 代能上场的只剩 ${fs[0]?.name || '0 人'}，凑不成比赛。检查接入或在「调整」里换模型后点继续`);
  const idx = (f) => season.fighters.indexOf(f); // 种子用选手在名单里的位置，和以前的赛季保持一致
  const jobs = [];
  for (let i = 0; i < fs.length; i++) {
    for (let j = i + 1; j < fs.length; j++) {
      for (let r = 0; r < season.config.rounds; r++) jobs.push({ i, j, r });
    }
  }
  let done = 0;
  setPhase(season, g, `第 ${g + 1} 代：循环赛`, 0, jobs.length);
  await Promise.all(jobs.map(async ({ i, j, r }) => {
    if (signal.aborted) return;
    const [a, b] = r % 2 === 0 ? [fs[i], fs[j]] : [fs[j], fs[i]];
    const seed = seedFor(season.id, 'm', g, idx(fs[i]), idx(fs[j]), Math.floor(r / 2));
    const bots = [a, b].map((f) => ({ name: f.name, color: f.color, code: gen.entries[f.id].code, ref: `season:${season.id}:${g}:${f.id}` }));
    let res;
    try {
      res = await runMatch({ modeId: mode.id, bots, seed, record: true });
    } catch (e) {
      log(season, `${a.name} 对 ${b.name} 的比赛异常：${e.message}`, 'error');
      done++;
      return;
    }
    const replayId = saveReplay(res.replay);
    const w = res.result.winner;
    const m = {
      id: replayId, a: a.id, b: b.id, seed, winner: w === -1 ? null : w === 0 ? a.id : b.id,
      reason: res.result.reason, scores: res.result.scores, ticks: res.result.ticks, replayId,
      reports: [0, 1].map((side) => mode.report(res.result, side)),
      bot: res.botReports.map((x) => ({ errors: x.errors, timeouts: x.timeouts, slow: x.slow || 0, slowest: x.slowestMs, disabled: x.disabled, samples: x.errorSamples.slice(0, 3) })),
    };
    gen.matches.push(m);
    done++;
    const text = m.winner ? `${m.winner === a.id ? a.name : b.name} ${REASON[m.reason] || '战胜'} ${m.winner === a.id ? b.name : a.name}` : `${a.name} 与 ${b.name} 战平`;
    log(season, `[${done}/${jobs.length}] ${text}（${res.result.scores.join(' : ')}）`, 'match');
    setPhase(season, g, `第 ${g + 1} 代：循环赛`, done, jobs.length);
  }));
  if (signal.aborted) throw new Stop();

  // 积分
  const table = new Map(fs.map((f) => [f.id, { id: f.id, name: f.name, color: f.color, w: 0, d: 0, l: 0, pts: 0, diff: 0 }]));
  for (const m of gen.matches) {
    const A = table.get(m.a), B = table.get(m.b);
    A.diff += m.scores[0] - m.scores[1];
    B.diff += m.scores[1] - m.scores[0];
    if (!m.winner) { A.d++; B.d++; A.pts++; B.pts++; }
    else if (m.winner === m.a) { A.w++; B.l++; A.pts += 3; }
    else { B.w++; A.l++; B.pts += 3; }
  }
  gen.standings = [...table.values()].sort((x, y) => y.pts - x.pts || y.diff - x.diff);

  // 写给下一代的战报
  for (const f of fs) {
    if (f.builtin) continue;
    const lines = [];
    const st = table.get(f.id);
    const rank = gen.standings.findIndex((s) => s.id === f.id) + 1;
    lines.push(`本代排名第 ${rank}/${fs.length}，${st.w} 胜 ${st.d} 平 ${st.l} 负。`);
    let errs = 0, tos = 0, slow = 0, slowest = 0;
    const samples = new Set();
    for (const m of gen.matches) {
      if (m.a !== f.id && m.b !== f.id) continue;
      const side = m.a === f.id ? 0 : 1;
      const opp = fs.find((o) => o.id === (side === 0 ? m.b : m.a));
      const res = !m.winner ? '平局' : m.winner === f.id ? '胜' : '负';
      lines.push(`- 对 ${opp.name}（${side === 0 ? '1 号位' : '2 号位'}）：${res}（${REASON[m.reason] || m.reason}，${m.ticks} tick）。${m.reports[side]}`);
      errs += m.bot[side].errors;
      tos += m.bot[side].timeouts;
      slow += m.bot[side].slow || 0;
      slowest = Math.max(slowest, m.bot[side].slowest || 0);
      for (const s of m.bot[side].samples) samples.add(`第 ${s.tick} tick：${s.msg}`);
    }
    if (errs || tos) lines.push(`你的代码在比赛中报错 ${errs} 次、被强制中断 ${tos} 次。${[...samples].slice(0, 3).join('；')}`);
    if (slow) lines.push(`有 ${slow} 次调用超过 30 毫秒（最慢 ${Math.round(slowest)} 毫秒），再慢就会被中断，请给计算加时间预算。`);
    gen.entries[f.id].reportForNext = lines.join('\n');
  }
  touch(season);
}

// —— Opus 擂台：汇总所有赛季与快速对战里内置 Opus 的战绩 ——
// 返回每个模式：总战绩（Opus 视角）、各挑战者（AI 选手视角）战绩、爆冷记录（AI 赢了 Opus）
export function opusBoard(quickList = []) {
  const modes = {};
  const row = (id) => modes[id] || (modes[id] = { mode: id, w: 0, d: 0, l: 0, games: 0, vsAI: { w: 0, d: 0, l: 0 }, family: {}, challengers: new Map(), upsets: [] });
  const isFamily = (id) => builtinMeta(id)?.kind === 'claude' && id !== 'opus';
  const famRec = (r, id, res) => { const x = (r.family[id] ||= { w: 0, d: 0, l: 0 }); x[res]++; };
  for (const id of listSeasonIds()) {
    const s = live.get(id)?.season || loadSeason(id);
    if (!s) continue;
    const opus = s.fighters.find((f) => f.builtin === 'opus');
    if (!opus) continue;
    const r = row(s.mode);
    s.gens.forEach((gen, g) => {
      for (const m of gen.matches || []) {
        if (m.a !== opus.id && m.b !== opus.id) continue;
        const opp = s.fighters.find((f) => f.id === (m.a === opus.id ? m.b : m.a));
        if (!opp) continue;
        const res = !m.winner ? 'd' : m.winner === opus.id ? 'w' : 'l';
        r.games++; r[res]++;
        const imported = String(opp.builtin || '').startsWith('import:');
        if (!imported && isFamily(opp.builtin)) {
          famRec(r, opp.builtin, res);
          if (res === 'l') { const side = m.a === opp.id ? 0 : 1; r.upsets.push({ replayId: m.replayId, name: opp.name, color: opp.color, model: builtinMeta(opp.builtin).model, seasonId: s.id, seasonTitle: s.title, gen: g + 1, reason: m.reason, scores: [m.scores[side], m.scores[1 - side]], time: s.finishedAt || s.createdAt }); }
          continue;
        }
        if (opp.builtin && !imported) continue;
        r.vsAI[res]++;
        const key = `${s.id}:${opp.id}`;
        let c = r.challengers.get(key);
        if (!c) {
          c = { name: opp.name, color: opp.color, model: opp.llm?.model || opp.model || null, provider: opp.llm?.providerName || null, seasonId: s.id, seasonTitle: s.title, w: 0, d: 0, l: 0, gens: 0, bestGen: null };
          r.challengers.set(key, c);
        }
        // 挑战者视角
        if (res === 'l') c.w++; else if (res === 'w') c.l++; else c.d++;
        c.gens = Math.max(c.gens, g + 1);
        if (res !== 'w' && (c.bestGen === null || g < c.bestGen)) c.bestGen = g;
        if (res === 'l') {
          const side = m.a === opp.id ? 0 : 1;
          r.upsets.push({ replayId: m.replayId, name: opp.name, color: opp.color, model: opp.llm?.model || opp.model || null, seasonId: s.id, seasonTitle: s.title, gen: g + 1, reason: m.reason, scores: [m.scores[side], m.scores[1 - side]], time: s.finishedAt || s.createdAt });
        }
      }
    });
  }
  for (const q of quickList) {
    if (q.human != null) continue; // 人类亲自上场的另算，见 /api/opus 的 humans
    const refs = q.refs || [];
    const isOpus = (k) => refs[k] === 'builtin:opus' || (!refs.length && (k ? q.b : q.a) === 'Opus 5.5');
    const k = isOpus(0) ? 0 : isOpus(1) ? 1 : -1;
    if (k < 0 || isOpus(1 - k)) continue;
    const r = row(q.mode);
    const res = q.winner === -1 || q.winner == null ? 'd' : q.winner === k ? 'w' : 'l';
    r.games++; r[res]++;
    const oppRef = refs[1 - k] || '';
    const oppName = k ? q.a : q.b;
    const famId = oppRef.startsWith('builtin:') ? oppRef.slice(8) : null;
    if (famId && isFamily(famId)) {
      famRec(r, famId, res);
      if (res === 'l') r.upsets.push({ replayId: q.replayId, name: oppName, color: builtinMeta(famId).color, model: builtinMeta(famId).model, seasonId: null, seasonTitle: '快速对战', gen: null, reason: null, scores: [q.scores[1 - k], q.scores[k]], time: q.time });
      continue;
    }
    const oppIsAI = oppRef ? oppRef.startsWith('season:') || oppRef.startsWith('import:') : !['新兵', '老兵'].includes(oppName);
    if (!oppIsAI) continue;
    r.vsAI[res]++;
    if (res === 'l') r.upsets.push({ replayId: q.replayId, name: oppName, color: null, model: null, seasonId: null, seasonTitle: '快速对战', gen: null, reason: null, scores: [q.scores[1 - k], q.scores[k]], time: q.time });
  }
  return MODE_ORDER().map((id) => {
    const r = modes[id] || row(id);
    const challengers = [...r.challengers.values()].sort((a, b) => (b.w * 3 + b.d) / Math.max(1, b.w + b.d + b.l) - (a.w * 3 + a.d) / Math.max(1, a.w + a.d + a.l) || b.w - a.w);
    return { ...r, challengers: challengers.slice(0, 12), upsets: r.upsets.sort((a, b) => (b.time || 0) - (a.time || 0)).slice(0, 12) };
  });
}
const MODE_ORDER = () => Object.keys(MODES);
