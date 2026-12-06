// 本地 JSON 存储：data/seasons、data/replays、data/usage.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// ARENA_DATA 可以把数据目录指到别处（测试用，免得碰到真实赛季和接入配置）
export const DATA = process.env.ARENA_DATA ? path.resolve(process.env.ARENA_DATA) : path.join(ROOT, 'data');
const SEASONS = path.join(DATA, 'seasons');
const REPLAYS = path.join(DATA, 'replays');
for (const d of [DATA, SEASONS, REPLAYS]) fs.mkdirSync(d, { recursive: true });

export function newId(prefix) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${prefix}_${stamp}_${crypto.randomBytes(4).toString('hex')}`;
}

const safe = (id) => {
  if (!/^[a-z]+_[\w-]+$/i.test(id)) throw new Error('非法 id');
  return id;
};

function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

// —— 赛季 ——
const pending = new Map();
export function saveSeason(season, { now = false } = {}) {
  const write = () => {
    pending.delete(season.id);
    writeAtomic(path.join(SEASONS, `${safe(season.id)}.json`), JSON.stringify(season));
  };
  if (now) { clearTimeout(pending.get(season.id)); write(); return; }
  if (pending.has(season.id)) return;
  pending.set(season.id, setTimeout(write, 400));
}

export function loadSeason(id) {
  const f = path.join(SEASONS, `${safe(id)}.json`);
  if (!fs.existsSync(f)) return null;
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

// 删除赛季文件（先取消还没写盘的延迟保存，免得删完又被写回来）
export function removeSeason(id) {
  clearTimeout(pending.get(id));
  pending.delete(id);
  fs.rmSync(path.join(SEASONS, `${safe(id)}.json`), { force: true });
}

export function listSeasonIds() {
  return fs.readdirSync(SEASONS).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
}

// —— 回放 ——
export function saveReplay(replay) {
  const id = newId('r');
  writeAtomic(path.join(REPLAYS, `${id}.json`), JSON.stringify(replay));
  return id;
}

export function replayPath(id) {
  const f = path.join(REPLAYS, `${safe(id)}.json`);
  return fs.existsSync(f) ? f : null;
}

export function removeReplay(id) {
  try { fs.rmSync(path.join(REPLAYS, `${safe(id)}.json`), { force: true }); } catch {}
}

// —— 用量 ——
const USAGE = path.join(DATA, 'usage.json');
let usage = { prompt: 0, completion: 0, cost: 0, calls: 0, since: new Date().toISOString(), days: {} };
try { usage = { ...usage, ...JSON.parse(fs.readFileSync(USAGE, 'utf8')) }; } catch {}

export function addUsage(u) {
  usage.prompt += u.prompt;
  usage.completion += u.completion;
  usage.cost += u.cost;
  usage.calls++;
  const day = new Date().toISOString().slice(0, 10);
  const d = (usage.days[day] ||= { prompt: 0, completion: 0, cost: 0, calls: 0 });
  d.prompt += u.prompt; d.completion += u.completion; d.cost += u.cost; d.calls++;
  if (u.model) {
    const m = ((usage.models ||= {})[u.model] ||= { prompt: 0, completion: 0, cost: 0, calls: 0 });
    m.prompt += u.prompt; m.completion += u.completion; m.cost += u.cost; m.calls++;
  }
  saveUsageSoon();
  return usage;
}
let usageTimer = null;
function saveUsageSoon() {
  if (usageTimer) return;
  usageTimer = setTimeout(() => { usageTimer = null; writeAtomic(USAGE, JSON.stringify(usage)); }, 1000);
}
export function getUsage() {
  return usage;
}

// —— 快速对战记录 ——
const QUICK = path.join(DATA, 'quick.json');
let quick = [];
try { quick = JSON.parse(fs.readFileSync(QUICK, 'utf8')); } catch {}
export function addQuick(entry) {
  quick.unshift(entry);
  quick = quick.slice(0, 60);
  writeAtomic(QUICK, JSON.stringify(quick));
}
export function listQuick() {
  return quick;
}

// —— 人类亲自上场的战绩 ——（单独存，不被快速对战的 60 条上限挤掉）
const HUMAN = path.join(DATA, 'human.json');
let human = [];
try { human = JSON.parse(fs.readFileSync(HUMAN, 'utf8')); } catch {}
export function addHuman(entry) {
  human.unshift(entry);
  human = human.slice(0, 1000);
  writeAtomic(HUMAN, JSON.stringify(human));
}
export function listHuman() {
  return human;
}

// —— 四人乱斗的战绩 ——
const BRAWL = path.join(DATA, 'brawl.json');
let brawl = [];
try { brawl = JSON.parse(fs.readFileSync(BRAWL, 'utf8')); } catch {}
export function addBrawl(entry) {
  brawl.unshift(entry);
  brawl = brawl.slice(0, 200);
  writeAtomic(BRAWL, JSON.stringify(brawl));
}
export function listBrawl() {
  return brawl;
}
