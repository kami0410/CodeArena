// 大模型客户端：默认走 OpenAI Chat Completions；每个接入单独限流，遇到 429 退避并临时降并发，成功几次后再慢慢恢复。
// 同一个接入下有的模型有怪脾气（不收 temperature、必须用 Anthropic Messages 格式），第一次报 400 时记下来，自动换方式重试。
import { EventEmitter } from 'node:events';
import { getProvider, publicProvider, priceFor, usable } from './providers.js';

export const llmEvents = new EventEmitter();

// 兼容旧调用：默认接入的公开配置
export function llmConfig() {
  const p = getProvider('default');
  return { ...publicProvider(p), key: p.key };
}

const limiters = new Map(); // providerId -> { active, limit, queue, cooldownUntil, recovered }
function lim(p) {
  let s = limiters.get(p.id);
  if (!s) limiters.set(p.id, (s = { active: 0, limit: p.concurrency, queue: [], cooldownUntil: 0, recovered: 0 }));
  if (s.limit > p.concurrency) s.limit = p.concurrency;
  return s;
}

async function acquire(p) {
  const s = lim(p);
  while (true) {
    const wait = s.cooldownUntil - Date.now();
    if (wait > 0) await sleep(wait);
    if (s.active < s.limit) { s.active++; return; }
    await new Promise((r) => s.queue.push(r));
  }
}

function release(p) {
  const s = lim(p);
  s.active--;
  const next = s.queue.shift();
  if (next) next();
}

function onRateLimited(p, retryAfterMs) {
  const s = lim(p);
  s.limit = Math.max(1, Math.floor(s.limit / 2));
  s.cooldownUntil = Date.now() + retryAfterMs;
  s.recovered = 0;
  llmEvents.emit('status', { provider: p.id, name: p.name, limit: s.limit, max: p.concurrency, cooldownMs: retryAfterMs });
}

function onSuccess(p) {
  const s = lim(p);
  if (s.limit < p.concurrency && ++s.recovered >= 4) {
    s.limit++;
    s.recovered = 0;
    llmEvents.emit('status', { provider: p.id, name: p.name, limit: s.limit, max: p.concurrency, cooldownMs: 0 });
    const next = s.queue.shift();
    if (next) next();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// —— 模型的怪脾气：按 接入+模型 记住，本次服务运行期间有效 ——
const quirks = new Map();
const quirkOf = (p, model) => quirks.get(`${p.id}|${model}`) || {};
function learnQuirk(p, model, status, msg) {
  if (status !== 400) return false;
  const q = { ...quirkOf(p, model) };
  if (!q.anthropic && /\/messages|anthropic messages/i.test(msg)) q.anthropic = true;
  else if (!q.noTemperature && /temperature/i.test(msg) && /not supported|unsupported|does not support|only the default/i.test(msg)) q.noTemperature = true;
  else if (!q.noEffort && /reasoning/i.test(msg)) q.noEffort = true; // 不认 reasoning_effort：去掉再试
  else return false;
  quirks.set(`${p.id}|${model}`, q);
  return true;
}

// 组装请求：OpenAI 兼容 或 Anthropic Messages
// reasoningEffort（low / medium / high）：只对 OpenAI 兼容接口发，接口不认会被 learnQuirk 记下并去掉
function buildRequest(p, model, messages, { temperature, maxTokens, reasoningEffort }, q) {
  const headers = { 'Content-Type': 'application/json' };
  if (q.anthropic) {
    if (p.key) { headers.Authorization = `Bearer ${p.key}`; headers['x-api-key'] = p.key; }
    headers['anthropic-version'] = '2023-06-01';
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const body = { model, max_tokens: maxTokens, messages: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })) };
    if (system) body.system = system;
    if (!q.noTemperature) body.temperature = Math.min(1, temperature);
    return { url: `${p.base}/messages`, headers, body };
  }
  if (p.key) headers.Authorization = `Bearer ${p.key}`;
  const body = { model, messages, max_tokens: maxTokens };
  if (!q.noTemperature) body.temperature = temperature;
  if (reasoningEffort && !q.noEffort) body.reasoning_effort = reasoningEffort;
  return { url: `${p.base}/chat/completions`, headers, body };
}

function parseResponse(json, q) {
  if (q.anthropic) {
    const content = (json.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    const usage = { prompt: (json.usage?.input_tokens || 0) + (json.usage?.cache_read_input_tokens || 0) + (json.usage?.cache_creation_input_tokens || 0), completion: json.usage?.output_tokens || 0, cached: json.usage?.cache_read_input_tokens || 0 };
    return { content, usage, finish: json.stop_reason, model: json.model };
  }
  const choice = json.choices?.[0];
  return {
    content: choice?.message?.content || '',
    usage: { prompt: json.usage?.prompt_tokens || 0, completion: json.usage?.completion_tokens || 0, cached: json.usage?.prompt_tokens_details?.cached_tokens || 0 },
    finish: choice?.finish_reason, model: json.model,
  };
}

export class LlmError extends Error {
  constructor(message, { status, retryable } = {}) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

export async function chat(messages, { provider = 'default', model, temperature = 0.8, maxTokens = 16000, reasoningEffort, signal, attempts = 5, app = 'arena' } = {}) {
  const p = getProvider(provider);
  if (!p) throw new LlmError(`找不到接入「${provider}」，可能已被删除`, { retryable: false });
  if (!usable(p)) throw new LlmError(`接入「${p.name}」还没有配置 API Key`, { retryable: false });
  const useModel = model || p.model;
  const [priceIn, priceOut] = priceFor(p, useModel);
  let lastErr, adapted = 0;
  for (let i = 0; i < attempts; i++) {
    if (signal?.aborted) throw new LlmError('已取消', { retryable: false });
    await acquire(p);
    const t0 = Date.now();
    try {
      const q = quirkOf(p, useModel);
      const req = buildRequest(p, useModel, messages, { temperature, maxTokens, reasoningEffort }, q);
      const res = await fetch(req.url, {
        method: 'POST',
        headers: req.headers,
        body: JSON.stringify(req.body),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(600000)]) : AbortSignal.timeout(600000),
      });
      const text = await res.text();
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after'));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : Math.min(60000, 4000 * 2 ** i) + Math.random() * 2000;
        onRateLimited(p, wait);
        lastErr = new LlmError(`被限流（429），${Math.round(wait / 1000)} 秒后重试`, { status: 429, retryable: true });
        continue;
      }
      if (!res.ok) {
        let msg = text.slice(0, 400);
        try { const j = JSON.parse(text); msg = j.error?.message || j.message || msg; } catch {}
        // 不收 temperature / 要用 Anthropic 格式：记下来立刻换方式重试（不算一次失败）
        if (adapted < 3 && learnQuirk(p, useModel, res.status, msg)) { adapted++; i--; continue; }
        const retryable = res.status >= 500;
        lastErr = new LlmError(`接口错误 ${res.status}：${msg}`, { status: res.status, retryable });
        if (!retryable) throw lastErr;
        if (i < attempts - 1) await sleep(Math.min(30000, 3000 * 2 ** i));
        continue;
      }
      const out = parseResponse(JSON.parse(text.trim()), q);
      const { content, usage } = out;
      onSuccess(p);
      const cost = (usage.prompt * priceIn + usage.completion * priceOut) / 1e6;
      llmEvents.emit('usage', { ...usage, cost, ms: Date.now() - t0, provider: p.id, model: useModel, app }); // app：哪一边调用的（arena / city），用量账本按它分栏
      return { content, usage, cost, finish: out.finish, model: out.model || useModel, provider: p.id };
    } catch (e) {
      if (e instanceof LlmError && !e.retryable) throw e;
      if (signal?.aborted) throw new LlmError('已取消', { retryable: false });
      lastErr = e instanceof LlmError ? e : new LlmError(`网络错误：${e.message}`, { retryable: true });
      if (i < attempts - 1) await sleep(Math.min(30000, 3000 * 2 ** i));
    } finally {
      release(p);
    }
  }
  throw lastErr || new LlmError('请求失败');
}

export async function ping({ provider = 'default', model } = {}) {
  return chat([{ role: 'user', content: '只回复两个字：在线' }], { provider, model, temperature: 0, maxTokens: 400, attempts: 1 });
}
