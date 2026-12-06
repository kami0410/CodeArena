// 大模型接入：默认接入来自 .env，其它接入保存在 data/providers.json。
// 两处都含 API Key，只留在本机：.env 和 data/ 都在 .gitignore 里。
// 每位选手可以单独指定"接入 + 模型"，于是同一个赛季里能让不同模型互相对打。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, DATA } from './store.js';

export const ENV_FILE = process.env.ARENA_ENV_FILE || path.join(ROOT, '.env');
const FILE = path.join(DATA, 'providers.json');
const CC_BASE = 'https://api.commandcode.ai/provider/v1';

let extra = [];
try { extra = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}

const clampInt = (v, lo, hi, def) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def;
};

// "模型=输入价,输出价"，每行一条（.env 里用分号分隔）。单价是美元 / 百万 token。
export function parsePrices(text) {
  const out = {};
  for (const line of String(text || '').split(/[\r\n;]+/)) {
    const m = line.trim().match(/^([^=\s]+)\s*=\s*([\d.]+)\s*[,，/\s]\s*([\d.]+)$/);
    if (m) out[m[1]] = [Number(m[2]), Number(m[3])];
  }
  return out;
}
const pricesText = (prices, sep = '\n') => Object.entries(prices || {}).map(([m, [a, b]]) => `${m}=${a},${b}`).join(sep);

function defaultProvider() {
  const e = process.env;
  return {
    id: 'default',
    name: e.ARENA_PROVIDER_NAME || 'Command Code',
    base: (e.ARENA_API_BASE || CC_BASE).replace(/\/+$/, ''),
    key: e.ARENA_API_KEY || '',
    model: e.ARENA_MODEL || 'deepseek/deepseek-v4.1-flash',
    concurrency: clampInt(e.ARENA_LLM_CONCURRENCY, 1, 32, 4),
    priceIn: Number(e.ARENA_PRICE_IN) || 0.15,
    priceOut: Number(e.ARENA_PRICE_OUT) || 0.6,
    prices: parsePrices(e.ARENA_PRICES),
  };
}

export function listProviders() {
  return [defaultProvider(), ...extra];
}

export function getProvider(id) {
  if (!id || id === 'default') return defaultProvider();
  return extra.find((p) => p.id === id) || null;
}

export function isLocal(base) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//i.test(`${base}/`);
}

export function usable(p) {
  return !!p && (!!p.key || isLocal(p.base));
}

export function priceFor(p, model) {
  return p.prices?.[model] || [p.priceIn, p.priceOut];
}

export function publicProvider(p) {
  return {
    id: p.id, name: p.name, base: p.base, model: p.model, concurrency: p.concurrency,
    priceIn: p.priceIn, priceOut: p.priceOut, prices: p.prices || {}, pricesText: pricesText(p.prices),
    hasKey: !!p.key, keyTail: p.key ? p.key.slice(-4) : '', local: isLocal(p.base), usable: usable(p),
  };
}

export function publicProviders() {
  return listProviders().map(publicProvider);
}

export function writeEnv(patch) {
  let lines = [];
  try { lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/); } catch {}
  for (const [k, v] of Object.entries(patch)) {
    const i = lines.findIndex((l) => l.startsWith(`${k}=`));
    const line = `${k}=${v}`;
    if (i >= 0) lines[i] = line; else lines.push(line);
    process.env[k] = String(v);
  }
  fs.writeFileSync(ENV_FILE, lines.filter((l, i, a) => l !== '' || i < a.length - 1).join('\n') + '\n');
}

function saveExtra() {
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(extra, null, 2));
  fs.renameSync(tmp, FILE);
}

function clean(b, prev) {
  const s = (v, max) => String(v ?? '').trim().slice(0, max);
  const out = {
    name: s(b.name, 30) || prev?.name || '新接入',
    base: s(b.base, 300).replace(/\/+$/, '') || prev?.base || '',
    model: s(b.model, 120) || prev?.model || '',
    concurrency: clampInt(b.concurrency, 1, 32, prev?.concurrency || 4),
    priceIn: Number.isFinite(Number(b.priceIn)) && b.priceIn !== '' ? Math.max(0, Number(b.priceIn)) : prev?.priceIn ?? 0,
    priceOut: Number.isFinite(Number(b.priceOut)) && b.priceOut !== '' ? Math.max(0, Number(b.priceOut)) : prev?.priceOut ?? 0,
    prices: b.pricesText !== undefined ? parsePrices(b.pricesText) : prev?.prices || {},
  };
  if (!/^https?:\/\/\S+$/.test(out.base)) throw new Error('接口地址要以 http:// 或 https:// 开头');
  if (!out.model) throw new Error('请填写默认模型');
  for (const v of [out.name, out.base, out.model, b.key || '']) if (/[\r\n]/.test(String(v))) throw new Error('含有非法字符');
  return out;
}

export function saveProvider(b) {
  const key = typeof b.key === 'string' ? b.key.trim() : '';
  if (/[\r\n\s]/.test(key)) throw new Error('API Key 里不能有空白字符');
  if (!b.id || b.id === 'default') {
    const prev = defaultProvider();
    const c = clean(b, prev);
    const patch = {
      ARENA_PROVIDER_NAME: c.name, ARENA_API_BASE: c.base, ARENA_MODEL: c.model,
      ARENA_LLM_CONCURRENCY: String(c.concurrency), ARENA_PRICE_IN: String(c.priceIn), ARENA_PRICE_OUT: String(c.priceOut),
      ARENA_PRICES: pricesText(c.prices, ';'),
    };
    if (key) patch.ARENA_API_KEY = key;
    writeEnv(patch);
    modelCache.delete('default');
    return publicProvider(defaultProvider());
  }
  let p = extra.find((x) => x.id === b.id);
  if (b.id === 'new' || !p) {
    p = { id: `p${crypto.randomBytes(3).toString('hex')}`, key: '' };
    extra.push(p);
  }
  Object.assign(p, clean(b, p));
  if (key) p.key = key;
  saveExtra();
  modelCache.delete(p.id);
  return publicProvider(p);
}

export function deleteProvider(id) {
  if (!id || id === 'default') throw new Error('默认接入不能删除');
  const i = extra.findIndex((p) => p.id === id);
  if (i < 0) throw new Error('没有这个接入');
  extra.splice(i, 1);
  saveExtra();
}

// OpenAI 兼容的 GET /models；拿不到就返回空列表（前端仍可手填模型名）
const modelCache = new Map();
export async function listModels(id) {
  const p = getProvider(id);
  if (!p) throw new Error('没有这个接入');
  const hit = modelCache.get(p.id);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
  let data;
  try {
    const res = await fetch(`${p.base}/models`, { headers: p.key ? { Authorization: `Bearer ${p.key}` } : {}, signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    if (!res.ok) throw new Error(`接口返回 ${res.status}`);
    const j = JSON.parse(text);
    const arr = Array.isArray(j) ? j : Array.isArray(j.data) ? j.data : Array.isArray(j.models) ? j.models : [];
    const models = [...new Set(arr.map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean))].sort();
    data = { models, error: null };
  } catch (e) {
    data = { models: [], error: `没能拉到模型列表（${e.message}），可以直接手填模型名` };
  }
  modelCache.set(p.id, { at: Date.now(), data });
  return data;
}
