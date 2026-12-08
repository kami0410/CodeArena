// 城邦争霸 应用：静态页面 + JSON 接口 + SSE 实时事件。
// 不自己监听端口：单独运行时由 index.js 起服务（5178），整合后由角斗场服务挂在 /city/ 下（server/index.js）。
// handle(req, res, url) 收到的 url.pathname 已经去掉了挂载前缀。
// 模型接入复用 CodeArena 的 .env 和 data/providers.json：默认找仓库根目录，也可以用 CODEARENA_HOME 指到别处（只读）。
import fs from 'node:fs';
import { SCENARIOS } from '../engine/scenarios.js';
import path from 'node:path';
import { CS_ROOT, getUsage } from './store.js';

const REPO = path.resolve(CS_ROOT, '..');
const HOME = process.env.CODEARENA_HOME ? path.resolve(process.env.CODEARENA_HOME) : REPO;
try { process.loadEnvFile(path.join(HOME, '.env')); } catch {}
if (!process.env.ARENA_DATA) process.env.ARENA_DATA = path.join(HOME, 'data');

const providers = await import('../../server/providers.js');
const { chat, llmEvents } = await import('../../server/llm.js');
const runner = await import('./runner.js');
const series = await import('./series.js');
const { viewGame, viewerSeat, fogged } = await import('./view.js');
const { rulesText } = await import('../engine/rules.js');
const { BOTS } = await import('../engine/steward.js');
const { SEATS, MIN_PLAYERS, MAX_PLAYERS, MIN_YEARS, MAX_YEARS, DEFAULT_YEARS, TERRAIN, BUILDINGS, SPELLS, EVENTS, TAX, ECON, MIL, LIMITS, VICTORIES, VICTORY_ORDER, WIN, ENDLESS_SAFETY, STALEMATE, ALLY, MOTIONS, MOTION_ORDER, RESOLVE, FAITH, ERA_LAWS, ERA_LAW_ORDER } = await import('../engine/constants.js');

// 打上 app 标记：同一进程里角斗场的用量账本据此分栏，不重复记账
const deps = { chat: (messages, opts = {}) => chat(messages, { ...opts, app: 'city' }), providers };
runner.markInterrupted();
// 上次没跑完的对局（服务重启、崩溃、等自动续跑时被关掉）启动时直接续上
if (process.env.CITYSTATE_NO_RESUME !== '1') {
  for (const r of runner.resumeInterrupted(deps)) console.log(r.ok ? `已续跑对局 ${r.id}` : `对局 ${r.id} 没能续跑：${r.error}`);
}
series.init(deps); // 轮换座位系列赛：上次在跑的接着打

const WEB = path.join(CS_ROOT, 'web');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

// —— SSE ——
const clients = new Set();
function broadcast(type, data) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}
// 进度事件很密，每局合并成每 300 毫秒一次，且总是发最新的那条；
// 年末/对局事件会带上完整摘要，届时丢掉还没发出的旧进度，免得它晚到把界面盖回旧状态
const progress = new Map(); // id → { last, timer, data }
runner.events.on('progress', (d) => {
  const p = progress.get(d.id) || { last: 0, timer: null, data: null };
  progress.set(d.id, p);
  p.data = d;
  const send = () => { p.last = Date.now(); p.timer = null; if (p.data) broadcast('progress', p.data); p.data = null; };
  if (Date.now() - p.last > 300) send();
  else if (!p.timer) p.timer = setTimeout(send, 300);
});
for (const t of ['game', 'year', 'human']) runner.events.on(t, (d) => {
  const p = progress.get(d.id);
  if (p && t !== 'human') { clearTimeout(p.timer); p.timer = null; p.data = null; }
  broadcast(t, d);
});
series.events.on('series', (d) => broadcast('series', d));
llmEvents.on('usage', () => broadcast('usage', getUsage()));
llmEvents.on('status', (s) => broadcast('llm', s));
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000);

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 1e6) throw new Error('请求太大');
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function meta() {
  return {
    providers: providers.publicProviders(),
    bots: Object.values(BOTS).map(({ id, name, desc }) => ({ id, name, desc })),
    seats: SEATS,
    limits: { minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS, minYears: MIN_YEARS, maxYears: MAX_YEARS, defaultYears: DEFAULT_YEARS },
    defaults: { temperature: 0.7, maxTokens: 6000 },
    tables: { TERRAIN, BUILDINGS, SPELLS, EVENTS, TAX, ECON, MIL, LIMITS, VICTORIES, VICTORY_ORDER, WIN, ENDLESS_SAFETY, STALEMATE, ALLY, MOTIONS, MOTION_ORDER, RESOLVE, FAITH, ERA_LAWS, ERA_LAW_ORDER },
    home: HOME,
    scenarios: SCENARIOS.map(({ id, name, level, intro, goalText }) => ({ id, name, level, intro, goalText })),
  };
}

function gameId(p) {
  const m = p.match(/^\/api\/games\/(g_[\w-]+)/);
  return m ? m[1] : null;
}

async function api(req, res, url) {
  const p = url.pathname;
  const M = req.method;
  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`event: usage\ndata: ${JSON.stringify(getUsage())}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (p === '/api/meta' && M === 'GET') return send(res, 200, meta());
  if (p === '/api/rules' && M === 'GET') return send(res, 200, { text: rulesText() });
  if (p === '/api/usage' && M === 'GET') return send(res, 200, getUsage());
  const pm = p.match(/^\/api\/providers\/([\w-]+)\/models$/);
  if (pm && M === 'GET') return send(res, 200, await providers.listModels(pm[1]));
  if (p === '/api/estimate' && M === 'POST') {
    const cfg = runner.normalizeConfig(await readBody(req), deps);
    return send(res, 200, runner.estimate(cfg, deps));
  }
  if (await series.api(req, res, url, { send, readBody, deps })) return; // /api/series…、/api/records
  if (p === '/api/games' && M === 'GET') return send(res, 200, runner.listGames());
  if (p === '/api/games' && M === 'POST') {
    const g = runner.createGame(await readBody(req), deps);
    return send(res, 200, { id: g.id });
  }
  const id = gameId(p);
  if (id) {
    const rest = p.slice(`/api/games/${id}`.length);
    if (rest === '' && M === 'GET') {
      const g = runner.getGame(id);
      if (!g) return send(res, 404, { error: '没有这个对局' });
      const q = url.searchParams;
      const since = q.has('sy') ? { years: Number(q.get('sy')), snaps: Number(q.get('ss')), fog: q.get('sf') === '1', human: q.get('sh') || null } : null;
      return send(res, 200, viewGame(g, q.get('as'), since));
    }
    if (rest === '' && M === 'DELETE') { runner.removeGame(id); return send(res, 200, { ok: true }); }
    if (rest === '/stop' && M === 'POST') { runner.stopGame(id); return send(res, 200, { ok: true }); }
    if (rest === '/resume' && M === 'POST') { runner.resumeGame(id, deps, await readBody(req)); return send(res, 200, { ok: true }); }
    if (rest === '/human' && M === 'GET') return send(res, 200, runner.humanTurn(id, url.searchParams.get('seat')));
    if (rest === '/human' && M === 'POST') return send(res, 200, runner.humanSubmit(id, await readBody(req)));
    if (rest === '/report' && M === 'GET') {
      // 某一年某位城主看到的报告原文（迷雾中只能看自己的）
      const g = runner.getGame(id);
      if (!g) return send(res, 404, { error: '没有这个对局' });
      const year = Number(url.searchParams.get('year'));
      const city = url.searchParams.get('city');
      const phase = url.searchParams.get('phase') === 'diplomacy' ? 'dipl' : 'decide';
      if (fogged(g) && city !== viewerSeat(g, url.searchParams.get('as'))) return send(res, 403, { error: '对局结束前看不到别人的报告' });
      const y = g.years.find((x) => x.year === year);
      const call = y?.[phase]?.[city];
      if (!call) return send(res, 404, { error: '没有这份报告' });
      return send(res, 200, { report: call.report || '', raw: call.raw || '' });
    }
  }
  return send(res, 404, { error: '没有这个接口' });
}

const ENGINE = path.join(CS_ROOT, 'engine');
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  // 引擎是纯 ESM，网页可以直接 import（首页预览地图用）
  const base = p.startsWith('/engine/') ? ENGINE : WEB;
  const file = path.normalize(path.join(base, p.startsWith('/engine/') ? p.slice('/engine'.length) : p));
  if (!file.startsWith(base)) return send(res, 403, 'forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

export async function handle(req, res, url) {
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) send(res, 400, { error: e.message });
    else res.end();
  }
}

export function startupNote() {
  const ok = providers.publicProviders().filter((p) => p.usable).map((p) => p.name);
  return `模型接入配置来自 ${HOME}${ok.length ? `（可用：${ok.join('、')}）` : '（还没有可用的接入，只能用规则型城主和真人）'}`;
}
