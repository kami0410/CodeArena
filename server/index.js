// 灰烬群岛 · AI角斗场 本地服务：静态页面 + JSON 接口 + SSE 实时事件。只监听 127.0.0.1。
// 试炼场（六种代码对战）在根路径；群岛争霸（城邦争霸）挂在 /city/ 下，和单独运行时是同一份代码、同一份存档。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA, replayPath, saveReplay, addUsage, getUsage, addQuick, listQuick, loadSeason, addHuman, listHuman, addBrawl, listBrawl } from './store.js';

const ENV_FILE = process.env.ARENA_ENV_FILE || path.join(ROOT, '.env'); // 测试时用 ARENA_ENV_FILE 指到临时文件，别碰真配置
try { process.loadEnvFile(ENV_FILE); } catch {}
const providers = await import('./providers.js');

const { MODE_LIST, MODES, FFA_LIST } = await import('../modes/index.js');
const { llmConfig, llmEvents, ping } = await import('./llm.js');
const { runMatch } = await import('./match.js');
const roster = await import('./roster.js');
const { ROSTER, builtinList, builtinBot } = roster;
const season = await import('./season.js');
const exporter = await import('./export.js');
const imports = await import('./imports.js');

season.markInterrupted();

const { MODE_SKINS } = await import('../shared/world.js');
const { buildLegends } = await import('../shared/legends.js');
const { createProfiles } = await import('../shared/profiles.js');
const { trialsFor, trialProgress } = await import('../shared/trials.js');
const { achievements } = await import('../shared/achievements.js');
const { SCENARIOS } = await import('../citystate/engine/scenarios.js');
const { dailyOf, dailyProgress, localDate } = await import('../shared/daily.js');
const profiles = createProfiles(DATA);

// —— 群岛争霸：同一进程挂在 /city/ 下 ——
// 先拿城邦存档的进程锁：单独的城邦服务（5178）在跑时不挂载，免得两个进程同时续跑同一局。ARENA_NO_CITY=1 可以关掉。
let city = null, cityStore = null, cityResults = null;
if (process.env.ARENA_NO_CITY !== '1') {
  const { acquireLock } = await import('../citystate/server/lock.js');
  const holder = acquireLock('arena');
  if (holder) console.warn(`群岛争霸的存档正被进程 ${holder.pid}（${holder.by}）使用，这次不挂载 /city/。关掉它后重启本服务即可。`);
  else {
    city = await import('../citystate/server/app.js');
    cityStore = await import('../citystate/server/store.js');
    cityResults = await import('../citystate/server/results.js');
  }
}

const WEB = path.join(ROOT, 'web');
const PORT = Number(process.env.ARENA_PORT) || 5177;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

// —— SSE ——
const clients = new Set();
function broadcast(type, data) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}
season.seasonEvents.on('update', (s) => broadcast('season', s));
season.seasonEvents.on('log', (l) => broadcast('log', l));
season.seasonEvents.on('deleted', (d) => broadcast('season-deleted', d));
// 群岛争霸的调用由它自己记账（citystate/data/usage.json），这里不重复记，只把合计推给页面
llmEvents.on('usage', (u) => {
  if (u.app !== 'city') addUsage(u);
  setTimeout(() => broadcast('usage', { last: u, total: allUsage() }), u.app === 'city' ? 50 : 0);
});
llmEvents.on('status', (s) => broadcast('llm', s));
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000);

function publicUsage(u) {
  const day = new Date().toISOString().slice(0, 10);
  return { prompt: u.prompt, completion: u.completion, cost: u.cost, calls: u.calls, since: u.since, models: u.models || {}, today: u.days?.[day] || { prompt: 0, completion: 0, cost: 0, calls: 0 } };
}

// 用量合计：试炼场 + 群岛争霸，parts 里分栏
function allUsage() {
  const a = publicUsage(getUsage());
  if (!cityStore) return { ...a, parts: { arena: a } };
  const c = cityStore.getUsage();
  const add = (x = {}, y = {}) => ({ prompt: (x.prompt || 0) + (y.prompt || 0), completion: (x.completion || 0) + (y.completion || 0), cost: (x.cost || 0) + (y.cost || 0), calls: (x.calls || 0) + (y.calls || 0) });
  const models = { ...a.models };
  for (const [m, x] of Object.entries(c.models || {})) models[m] = add(models[m], x);
  return { ...add(a, c), since: [a.since, c.since].filter(Boolean).sort()[0], models, today: add(a.today, c.today), parts: { arena: a, city: { ...add(c), since: c.since, today: c.today, models: c.models || {} } } };
}

// 群英殿：两条线的战绩合成人物卡。赛季存档可能很大，算一次缓存 20 秒
// 闯关进度与成就：都从现有战绩现算
function trialsState() {
  const ids = MODE_LIST.map((x) => x.id);
  const trials = trialProgress(trialsFor(ids, roster.hasBuiltin), listHuman());
  let cityRes = [];
  try { if (cityResults) cityRes = cityResults.allResults(); } catch { /* 城邦没挂载 */ }
  const venueNames = Object.fromEntries(ids.map((id) => [id, MODE_SKINS[id]?.name || MODES[id].name]));
  // 城邦剧本关：每关的挑战次数、是否通关（真人坐席 goal）
  const scenarios = [...SCENARIOS].sort((a, b) => a.level - b.level).map((sc) => {
    const runs = cityRes.filter((r) => r.scenario === sc.id).map((r) => ({ r, s: (r.seats || []).find((x) => x.kind === 'human') })).filter((x) => x.s).sort((a, b) => (a.r.at || 0) - (b.r.at || 0));
    const win = runs.find((x) => x.s.goal);
    return { id: sc.id, name: sc.name, level: sc.level, intro: sc.intro, goalText: sc.goalText, players: sc.players, years: sc.endless ? null : sc.years,
      tries: runs.length, cleared: !!win, at: win ? win.r.at : null, gameId: win ? win.r.id : null };
  });
  const daily = dailyState();
  return { trials, venueNames, scenarios, daily, city: !!city, achievements: achievements({ human: listHuman(), trials, city: cityRes, venueNames, daily: daily.progress }) };
}

function dailyState() {
  const ids = MODE_LIST.map((x) => x.id);
  const today = localDate();
  const progress = dailyProgress(listHuman(), today);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const date = localDate(d);
    days.push({ ...dailyOf(date, ids, roster.hasBuiltin), ...(progress.byDate[date] || { tries: 0, won: false }) });
  }
  return { today: days[0], days, progress: { wins: progress.wins, streak: progress.streak, bestStreak: progress.bestStreak } };
}

let legendsCache = null;
function legends() {
  if (legendsCache && Date.now() - legendsCache.at < 20000) return legendsCache.data;
  const seasons = [];
  for (const x of season.listSeasons()) { const s = season.getSeason(x.id); if (s) seasons.push(s); }
  let results = [];
  if (cityResults) results = cityResults.allResults();
  else { try { results = Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, 'citystate', 'data', 'results.json'), 'utf8')).games || {}); } catch {} }
  const { builtinMeta } = roster;
  const modeNames = Object.fromEntries(Object.entries(MODE_SKINS).map(([id, k]) => [id, k.name]));
  const data = { ...buildLegends({ seasons, cityResults: results, builtinMeta, profiles: profiles.all(), modeNames }), city: !!city };
  legendsCache = { at: Date.now(), data };
  return data;
}

function configView() {
  const { key, ...c } = llmConfig();
  return c;
}
function broadcastConfig() {
  broadcast('config', configView());
  broadcast('providers', providers.publicProviders());
}

// —— 工具 ——
function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// 下载文件：中文文件名放在 filename*，老浏览器退回 ASCII 名
function download(res, { name, ascii, data }, type) {
  res.writeHead(200, {
    'Content-Type': type, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
  });
  res.end(data);
}

async function readBody(req, limit = 1e6) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('请求太大');
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function resolveBot(modeId, ref) {
  if (typeof ref !== 'string') throw new Error('缺少选手');
  const parts = ref.split(':');
  if (parts[0] === 'builtin') return builtinBot(modeId, parts[1]);
  if (parts[0] === 'import') {
    const r = imports.getImport(parts[1]);
    if (!r) throw new Error('导入的程序不存在');
    if (r.mode !== modeId) throw new Error('导入程序的模式不一致');
    return { name: r.name, color: r.color, code: r.code, ref };
  }
  if (parts[0] === 'season') {
    const [, sid, g, fid] = parts;
    const s = season.getSeason(sid);
    if (!s) throw new Error('赛季不存在');
    if (s.mode !== modeId) throw new Error('赛季模式不一致');
    const gen = s.gens[Number(g)];
    const entry = gen?.entries?.[fid];
    const f = s.fighters.find((x) => x.id === fid);
    if (!entry?.code || !f) throw new Error('找不到该选手的代码');
    return { name: `${f.name}·第${Number(g) + 1}代`, color: f.color, code: entry.code, ref };
  }
  throw new Error('未知选手');
}

// 每个模式一局演示回放（大厅卡片动画用）
const demoCache = new Map();
async function demoReplay(modeId) {
  if (demoCache.has(modeId)) return demoCache.get(modeId);
  const apex = roster.hasBuiltin(modeId, 'nn') && roster.hasBuiltin(modeId, 'opus');
  const file = path.join(DATA, `demo-${apex ? 'apex-' : ''}${modeId}.json`);
  if (fs.existsSync(file)) { const t = fs.readFileSync(file, 'utf8'); demoCache.set(modeId, t); return t; }
  const bots = apex
    ? [{ ...builtinBot(modeId, 'nn'), color: '#00e5c7', name: '神经网络' }, { ...builtinBot(modeId, 'opus'), color: '#ff8a3d', name: 'Opus 5.5' }]
    : [{ ...builtinBot(modeId, 'veteran'), color: '#ff4d6d', name: '老兵一号' }, { ...builtinBot(modeId, 'veteran'), name: '老兵二号', color: '#7fe3ff' }];
  const r = await runMatch({ modeId, bots, seed: 7, record: true });
  const t = JSON.stringify(r.replay);
  fs.writeFileSync(file, t);
  demoCache.set(modeId, t);
  return t;
}

// —— 路由 ——
async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  let mm;

  if (p === '/api/state' && m === 'GET') {
    return send(res, 200, {
      config: configView(),
      providers: providers.publicProviders(),
      usage: allUsage(),
      city: !!city,
      // 显示名用灰烬群岛里的身份（MODE_SKINS），classic 是原来的模式名；发给大模型的规则仍用原名
      modes: MODE_LIST.map((x) => ({ id: x.id, name: MODE_SKINS[x.id]?.name || x.name, classic: x.name, lore: MODE_SKINS[x.id]?.lore || '', tagline: x.tagline, description: x.description, tickRate: x.tickRate, maxTicks: x.maxTicks, sourceTokens: x.sourceTokens })),
      ffa: FFA_LIST.map((x) => ({ id: x.id, name: MODE_SKINS[x.id]?.name || x.name, lore: MODE_SKINS[x.id]?.lore || '', tagline: x.tagline, description: x.description, players: x.players, tickRate: x.tickRate, maxTicks: x.maxTicks })),
      roster: ROSTER,
      builtins: builtinList(),
      seasons: season.listSeasons(),
      quick: listQuick(),
    });
  }
  if (p === '/api/events' && m === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`event: hello\ndata: ${JSON.stringify({ config: configView(), usage: allUsage() })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (p === '/api/providers' && m === 'GET') return send(res, 200, providers.publicProviders());
  if (p === '/api/providers' && m === 'POST') {
    const saved = providers.saveProvider(await readBody(req));
    broadcastConfig();
    return send(res, 200, saved);
  }
  if ((mm = p.match(/^\/api\/providers\/(\w+)$/)) && m === 'DELETE') {
    providers.deleteProvider(mm[1]);
    broadcastConfig();
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/providers\/(\w+)\/models$/)) && m === 'GET') return send(res, 200, await providers.listModels(mm[1]));
  if (p === '/api/ping' && m === 'POST') {
    const b = await readBody(req);
    const t0 = Date.now();
    try {
      const r = await ping({ provider: b.provider || 'default', model: b.model || undefined });
      return send(res, 200, { ok: true, ms: Date.now() - t0, reply: r.content.slice(0, 60), model: r.model, usage: r.usage });
    } catch (e) {
      return send(res, 200, { ok: false, error: e.message });
    }
  }
  if (p === '/api/seasons' && m === 'GET') return send(res, 200, season.listSeasons());
  if (p === '/api/usage' && m === 'GET') return send(res, 200, allUsage());
  if (p === '/api/legends' && m === 'GET') return send(res, 200, legends());
  if (p === '/api/trials' && m === 'GET') return send(res, 200, trialsState());
  if (p === '/api/daily' && m === 'GET') return send(res, 200, dailyState());
  if ((mm = p.match(/^\/api\/profiles\/(.+)$/)) && m === 'POST') {
    const saved = profiles.set(decodeURIComponent(mm[1]), await readBody(req));
    legendsCache = null;
    return send(res, 200, saved);
  }
  // —— 外部程序接入 ——
  if (m === 'GET' && (mm = p.match(/^\/api\/spec(?:\/(\w+))?$/))) {
    if (mm[1] && !MODES[mm[1]]) return send(res, 404, { error: '未知模式' });
    if (mm[1] && url.searchParams.get('for') === 'chat') return send(res, 200, imports.chatPrompt(mm[1]), 'text/plain; charset=utf-8');
    return send(res, 200, imports.specText(mm[1] || null, `http://127.0.0.1:${PORT}`), 'text/markdown; charset=utf-8');
  }
  if (p === '/api/imports' && m === 'GET') return send(res, 200, imports.listImports(url.searchParams.get('mode') || null));
  if (p === '/api/imports' && m === 'POST') {
    const b = await readBody(req);
    const out = await imports.check({ ...b, save: b.save !== false && b.dryRun !== true });
    return send(res, 200, out);
  }
  if ((mm = p.match(/^\/api\/imports\/(imp_\w+)$/))) {
    if (m === 'GET') { const r = imports.getImport(mm[1]); return r ? send(res, 200, r) : send(res, 404, { error: '不存在' }); }
    if (m === 'DELETE') { imports.deleteImport(mm[1]); return send(res, 200, { ok: true }); }
  }
  if (p === '/api/opus' && m === 'GET') {
    const readJson = (name) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'bots', name), 'utf8')); } catch { return null; } };
    const humans = {};
    for (const x of listHuman()) {
      if (x.opp !== 'builtin:opus') continue;
      const r = (humans[x.mode] ||= { w: 0, d: 0, l: 0 });
      r[x.res === 'w' ? 'l' : x.res === 'l' ? 'w' : 'd']++; // Opus 视角
    }
    return send(res, 200, { bench: readJson('opus-bench.json'), family: readJson('claude-bench.json'), builtins: builtinList(), modes: season.opusBoard(listQuick()), humans });
  }
  if (p === '/api/fighters' && m === 'GET') return send(res, 200, season.fightersForMode(url.searchParams.get('mode')));
  if (p === '/api/seasons' && m === 'POST') {
    const b = await readBody(req);
    return send(res, 200, season.createSeason(b));
  }
  if (p === '/api/export' && m === 'GET') return download(res, exporter.exportAll(url.searchParams.get('mode') || null), 'application/zip');
  if ((mm = p.match(/^\/api\/seasons\/([\w-]+)\/export$/)) && m === 'GET') return download(res, exporter.exportSeason(mm[1]), 'application/zip');
  if ((mm = p.match(/^\/api\/seasons\/([\w-]+)\/code\/([\w-]+)$/)) && m === 'GET') {
    return download(res, exporter.exportFighter(mm[1], mm[2], url.searchParams.get('gen')), 'text/javascript; charset=utf-8');
  }
  if ((mm = p.match(/^\/api\/seasons\/([\w-]+)$/)) && m === 'GET') {
    const s = season.getSeason(mm[1]);
    return s ? send(res, 200, { ...s, summary: season.summary(s) }) : send(res, 404, { error: '没有这个赛季' });
  }
  if ((mm = p.match(/^\/api\/seasons\/([\w-]+)$/)) && m === 'PATCH') return send(res, 200, season.updateSeason(mm[1], await readBody(req)));
  if ((mm = p.match(/^\/api\/seasons\/([\w-]+)$/)) && m === 'DELETE') return send(res, 200, season.deleteSeason(mm[1]));
  if ((mm = p.match(/^\/api\/seasons\/([\w-]+)\/stop$/)) && m === 'POST') { season.stopSeason(mm[1]); return send(res, 200, { ok: true }); }
  if ((mm = p.match(/^\/api\/seasons\/([\w-]+)\/resume$/)) && m === 'POST') {
    return send(res, 200, season.resumeSeason(mm[1]));
  }
  if ((mm = p.match(/^\/api\/replays\/([\w-]+)$/)) && m === 'GET') {
    const f = replayPath(mm[1]);
    if (!f) return send(res, 404, { error: '回放不存在' });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'max-age=86400' });
    return fs.createReadStream(f).pipe(res);
  }
  if ((mm = p.match(/^\/api\/demo\/(\w+)$/)) && m === 'GET') {
    if (!MODES[mm[1]]) return send(res, 404, { error: '未知模式' });
    return send(res, 200, await demoReplay(mm[1]));
  }
  if (p === '/api/match' && m === 'POST') {
    const b = await readBody(req);
    if (!MODES[b.mode]) throw new Error('未知模式');
    const bots = [resolveBot(b.mode, b.a), resolveBot(b.mode, b.b)];
    if (bots[0].color === bots[1].color) bots[1] = { ...bots[1], color: '#7fe3ff' };
    const seed = Number.isFinite(Number(b.seed)) && b.seed !== '' && b.seed !== null ? Number(b.seed) >>> 0 : Math.floor(Math.random() * 1e9);
    const r = await runMatch({ modeId: b.mode, bots, seed, record: true });
    const replayId = saveReplay(r.replay);
    const entry = { replayId, mode: b.mode, a: bots[0].name, b: bots[1].name, refs: [b.a, b.b], winner: r.result.winner, scores: r.result.scores, time: Date.now(), seed };
    addQuick(entry);
    return send(res, 200, entry);
  }
  // —— 四人乱斗：四个程序同场，按名次给分 ——
  if (p === '/api/brawl' && m === 'GET') return send(res, 200, listBrawl());
  if (p === '/api/brawl' && m === 'POST') {
    const b = await readBody(req);
    const mode = FFA_LIST.find((x) => x.id === b.mode);
    if (!mode) throw new Error('未知的乱斗模式');
    if (!Array.isArray(b.bots) || b.bots.length !== mode.players) throw new Error(`需要 ${mode.players} 名选手`);
    const PALETTE = ['#4da3ff', '#5fe08a', '#c38bff', '#7fe3ff', '#ff5d73', '#ffc247'];
    const used = new Set(), names = new Map();
    const bots = b.bots.map((ref) => {
      const bot = { ...resolveBot(b.mode, ref) };
      if (used.has(bot.color)) bot.color = PALETTE.find((c) => !used.has(c)) || bot.color;
      used.add(bot.color);
      const n = (names.get(bot.name) || 0) + 1;
      names.set(bot.name, n);
      if (n > 1) bot.name = `${bot.name}·${n}`;
      return bot;
    });
    const seed = Number.isFinite(Number(b.seed)) && b.seed !== '' && b.seed !== null && b.seed !== undefined ? Number(b.seed) >>> 0 : Math.floor(Math.random() * 1e9);
    const r = await runMatch({ modeId: b.mode, bots, seed, record: true });
    const replayId = saveReplay(r.replay);
    const entry = {
      replayId, mode: b.mode, seed, time: Date.now(),
      players: bots.map((x, k) => ({ name: x.name, color: x.color, ref: b.bots[k], place: r.result.places[k], points: r.result.points[k], score: r.result.scores[k] })),
      winner: r.result.winner, reason: r.result.reason, ticks: r.result.ticks,
    };
    addBrawl(entry);
    return send(res, 200, entry);
  }
  if ((mm = p.match(/^\/api\/modes\/(\w+)\/docs$/)) && m === 'GET') {
    const mode = MODES[mm[1]];
    return mode ? send(res, 200, mode.docs, 'text/plain; charset=utf-8') : send(res, 404, { error: '未知模式' });
  }
  if ((mm = p.match(/^\/api\/bots\/(\w+)\/(\w+)$/)) && m === 'GET') {
    return send(res, 200, builtinBot(mm[1], mm[2]).code, 'text/plain; charset=utf-8');
  }
  // —— 人类亲自上场：浏览器里跑引擎和对手程序，打完把回放交回来存档 ——
  if (p === '/api/fighter' && m === 'GET') {
    const modeId = url.searchParams.get('mode');
    if (!MODES[modeId]) return send(res, 404, { error: '未知模式' });
    const ref = url.searchParams.get('ref');
    const b = resolveBot(modeId, ref);
    return send(res, 200, { name: b.name, color: b.color, code: b.code, ref });
  }
  if (p === '/api/human' && m === 'GET') return send(res, 200, listHuman());
  if (p === '/api/human' && m === 'POST') {
    const b = await readBody(req, 12e6);
    const r = b.replay;
    if (!MODES[b.mode] || !r || r.mode !== b.mode || !Array.isArray(r.frames) || !r.result || !Array.isArray(r.players) || r.players.length !== 2) throw new Error('回放格式不对');
    const side = b.side === 1 ? 1 : 0;
    const replayId = saveReplay({ ...r, v: 1, human: side });
    const w = r.result.winner;
    const res3 = w === -1 || w == null ? 'd' : w === side ? 'w' : 'l';
    const ps = r.players;
    addQuick({ replayId, mode: b.mode, a: ps[0].name, b: ps[1].name, refs: [ps[0].ref, ps[1].ref], winner: w, scores: r.result.scores, time: Date.now(), seed: r.seed, human: side });
    const entry = { replayId, mode: b.mode, opp: String(b.opp || ''), oppName: ps[1 - side].name, oppColor: ps[1 - side].color, side, speed: Number(b.speed) || 1, res: res3, scores: [r.result.scores[side], r.result.scores[1 - side]], reason: r.result.reason || null, time: Date.now() };
    // 每日挑战：只认当天（或昨天，跨午夜打完的）题目，模式、对手、种子、速度都要对上
    if (b.daily) {
      const ids = MODE_LIST.map((x) => x.id);
      const y = new Date(); y.setDate(y.getDate() - 1);
      const dc = [localDate(), localDate(y)].map((d) => dailyOf(d, ids, roster.hasBuiltin)).find((d) => d.date === b.daily);
      if (dc && dc.mode === b.mode && dc.opp === entry.opp && Number(r.seed) === dc.seed && entry.speed >= 1) entry.daily = dc.date;
    }
    addHuman(entry);
    return send(res, 200, entry);
  }
  return send(res, 404, { error: '没有这个接口' });
}

// 引擎源码给浏览器用（人类上场时在本地跑同一份裁判程序）；index.js 读文件系统，不给
const ENGINE_FILES = new Set([...Object.keys(MODES), 'util'].map((x) => `${x}.js`));
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel.startsWith('/engine/')) {
    const name = rel.slice(8);
    if (!ENGINE_FILES.has(name)) return send(res, 404, 'not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' });
    return fs.createReadStream(path.join(ROOT, 'modes', name)).pipe(res);
  }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(WEB, rel));
  if (!file.startsWith(WEB)) return send(res, 403, 'forbidden', 'text/plain');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  // 群岛争霸：/city → /city/，/city/... 去掉前缀交给城邦应用
  if (url.pathname === '/city' || url.pathname.startsWith('/city/')) {
    if (!city) return send(res, 503, '群岛争霸没有挂载：它的存档正被单独的城邦争霸服务使用，或设置了 ARENA_NO_CITY=1。', 'text/plain; charset=utf-8');
    if (url.pathname === '/city') { res.writeHead(301, { Location: `/city/${url.search}` }); return res.end(); }
    const sub = new URL(url.pathname.slice(5) + url.search, url.origin);
    return city.handle(req, res, sub);
  }
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) send(res, 400, { error: String(e.message || e) });
    else res.end();
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const c = configView();
  console.log(`灰烬群岛 · AI角斗场已启动：http://127.0.0.1:${PORT}`);
  console.log(city ? `群岛争霸：http://127.0.0.1:${PORT}/city/  ${city.startupNote()}` : '群岛争霸：未挂载');
  console.log(`模型：${c.model}  接口：${c.base}  API Key：${c.hasKey ? `已配置（…${c.keyTail}）` : c.local ? '本地接入，不需要' : '未配置，可在网页右上角设置'}`);
});
