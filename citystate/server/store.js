// 城邦争霸自己的数据目录：citystate/data/（被仓库 .gitignore 的 data/ 规则覆盖）。
//
// 对局存档格式（第 2 版）：每局一个文件夹 data/games/<id>/
//   head.json        除下面三个数组以外的全部字段，外加 _counts（各数组已写入的行数）。每次保存原子重写，几十 KB。
//   years.jsonl      每年一行（g.years 的一项），只追加
//   snapshots.jsonl  每年一份快照（g.snapshots 的一项），只追加
//   log.jsonl        日志（g.log 的一项），只追加
// 先追加 jsonl、再写 head：读取时每个文件只取 head._counts 记下的行数，写到一半崩溃留下的多余行或半行会被忽略，
// 下次保存时把这个文件整体重写干净。
// 旧格式（第 1 版）是单个 data/games/<id>.json：照常能读；下一次保存时转换成新格式并删除旧文件。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const CS_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.CITYSTATE_DATA ? path.resolve(process.env.CITYSTATE_DATA) : path.join(CS_ROOT, 'data');
const GAMES = path.join(DATA, 'games');
fs.mkdirSync(GAMES, { recursive: true });

const FORMAT = 2;
const LISTS = ['years', 'snapshots', 'log'];

function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

export function newId() {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `g_${stamp}_${crypto.randomBytes(3).toString('hex')}`;
}

const safe = (id) => {
  if (!/^g_[\w-]+$/.test(id)) throw new Error('非法 id');
  return id;
};

const dirOf = (id) => path.join(GAMES, safe(id));
const headOf = (id) => path.join(dirOf(id), 'head.json');
const legacyOf = (id) => path.join(GAMES, `${safe(id)}.json`);
const listOf = (id, key) => path.join(dirOf(id), `${key}.jsonl`);
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch { return null; } };
const toLines = (arr) => arr.map((x) => JSON.stringify(x) + '\n').join('');

// 每个对局对象在磁盘上已经有多少行；没有记录（新建、旧格式、文件有残行）就整体重写
const written = new WeakMap();

function writeGame(game) {
  const id = game.id;
  fs.mkdirSync(dirOf(id), { recursive: true });
  const prev = written.get(game) || {};
  const counts = {}, sizes = {};
  // 先清掉记录：这次写到一半抛异常的话，下次保存就整体重写，不会接着残行往后追加
  written.delete(game);
  for (const key of LISTS) {
    const arr = Array.isArray(game[key]) ? game[key] : [];
    const n = prev[key];
    const file = listOf(id, key);
    // 文件大小和上次写完时不一样（写到一半出错、被外部改过），说明末尾可能有残行：整体重写
    const size = n == null ? null : sizeOf(file);
    if (n == null || n > arr.length || size !== prev.sizes?.[key]) writeAtomic(file, toLines(arr));
    else if (n < arr.length) fs.appendFileSync(file, toLines(arr.slice(n)));
    counts[key] = arr.length;
    sizes[key] = sizeOf(file);
  }
  const head = { ...game, format: FORMAT, _counts: counts };
  for (const key of LISTS) delete head[key];
  const text = JSON.stringify(head);
  writeAtomic(headOf(id), text);
  written.set(game, { ...counts, sizes });
  headCache.set(id, { stamp: stampOf(headOf(id)), head: parseHead(text) });
  // 旧格式转换完成
  if (fs.existsSync(legacyOf(id))) fs.unlinkSync(legacyOf(id));
}

const timers = new Map();
export function saveGame(game, { now = false } = {}) {
  const write = () => {
    timers.delete(game.id);
    writeGame(game);
  };
  if (now) { clearTimeout(timers.get(game.id)); write(); return; }
  if (timers.has(game.id)) return;
  timers.set(game.id, setTimeout(write, 300));
}

function readList(id, key, count) {
  const file = listOf(id, key);
  if (!fs.existsSync(file)) {
    if (count) throw new Error(`存档缺少 ${key}.jsonl`);
    return { arr: [], clean: true };
  }
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  // 正常情况下最后是一个空串（结尾换行）
  if (lines.length - 1 < count) throw new Error(`存档 ${key}.jsonl 只有 ${lines.length - 1} 行，应有 ${count} 行`);
  const arr = lines.slice(0, count).map((l) => JSON.parse(l));
  return { arr, clean: lines.length === count + 1 && lines[count] === '' };
}

export function loadGame(id) {
  if (fs.existsSync(headOf(id))) {
    const head = JSON.parse(fs.readFileSync(headOf(id), 'utf8'));
    const counts = head._counts || {};
    delete head._counts;
    delete head.format;
    const game = head;
    const known = { sizes: {} };
    for (const key of LISTS) {
      const { arr, clean } = readList(id, key, counts[key] || 0);
      game[key] = arr;
      if (clean) { known[key] = arr.length; known.sizes[key] = sizeOf(listOf(id, key)); }
    }
    written.set(game, known);
    return game;
  }
  const f = legacyOf(id);
  if (!fs.existsSync(f)) return null;
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

// 只读列表需要的字段（不含 years / snapshots / log），按文件修改时间缓存
const headCache = new Map();
function stampOf(file) {
  try { const s = fs.statSync(file); return `${s.mtimeMs}:${s.size}`; } catch { return null; }
}
function parseHead(text) {
  const h = JSON.parse(text);
  delete h._counts; delete h.format;
  for (const key of LISTS) delete h[key];
  return h;
}
// 存档的版本戳（头文件的修改时间和大小）：每次保存都会重写头文件，戳一变就说明存档变了
export function gameStamp(id) {
  return stampOf(fs.existsSync(headOf(id)) ? headOf(id) : legacyOf(id));
}
export function loadGameHead(id) {
  const file = fs.existsSync(headOf(id)) ? headOf(id) : legacyOf(id);
  const stamp = stampOf(file);
  if (!stamp) return null;
  const c = headCache.get(id);
  if (c && c.stamp === stamp) return c.head;
  const head = parseHead(fs.readFileSync(file, 'utf8'));
  headCache.set(id, { stamp, head });
  return head;
}

export function deleteGame(id) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  headCache.delete(id);
  fs.rmSync(dirOf(id), { recursive: true, force: true });
  if (fs.existsSync(legacyOf(id))) fs.unlinkSync(legacyOf(id));
}

export function listGameIds() {
  const ids = new Set();
  for (const e of fs.readdirSync(GAMES, { withFileTypes: true })) {
    if (e.isDirectory() && /^g_[\w-]+$/.test(e.name) && fs.existsSync(path.join(GAMES, e.name, 'head.json'))) ids.add(e.name);
    else if (e.isFile() && /^g_[\w-]+\.json$/.test(e.name)) ids.add(e.name.slice(0, -5));
  }
  return [...ids];
}


// —— 用量 ——
const USAGE = path.join(DATA, 'usage.json');
let usage = { prompt: 0, completion: 0, cost: 0, calls: 0, since: new Date().toISOString(), days: {}, models: {} };
try { usage = { ...usage, ...JSON.parse(fs.readFileSync(USAGE, 'utf8')) }; } catch {}
let usageTimer = null;
export function addUsage(u) {
  usage.prompt += u.prompt;
  usage.completion += u.completion;
  usage.cost += u.cost;
  usage.calls++;
  const day = new Date().toISOString().slice(0, 10);
  const d = (usage.days[day] ||= { prompt: 0, completion: 0, cost: 0, calls: 0 });
  d.prompt += u.prompt; d.completion += u.completion; d.cost += u.cost; d.calls++;
  if (u.model) {
    const m = (usage.models[u.model] ||= { prompt: 0, completion: 0, cost: 0, calls: 0 });
    m.prompt += u.prompt; m.completion += u.completion; m.cost += u.cost; m.calls++;
  }
  if (!usageTimer) usageTimer = setTimeout(() => { usageTimer = null; writeAtomic(USAGE, JSON.stringify(usage)); }, 1000);
  return usage;
}
export function getUsage() {
  const day = new Date().toISOString().slice(0, 10);
  return { prompt: usage.prompt, completion: usage.completion, cost: usage.cost, calls: usage.calls, since: usage.since, today: usage.days[day] || { prompt: 0, completion: 0, cost: 0, calls: 0 }, models: usage.models };
}
