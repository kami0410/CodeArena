import { api, fmtCost, fmtNum, h, modal, toast } from './ui.js';
import { renderPills, stat, store } from './core.js';

// —— 大模型接入 ——
export const CC_MODELS = ['deepseek/deepseek-v4.1-flash', 'deepseek/deepseek-v4-pro', 'deepseek/deepseek-v4.1-flash-fast', 'deepseek/deepseek-v4-flash'];
export const PRESETS = [
  { name: 'Command Code', base: 'https://api.commandcode.ai/provider/v1', model: 'deepseek/deepseek-v4.1-flash' },
  { name: 'DeepSeek 官方', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: '' },
  { name: '硅基流动', base: 'https://api.siliconflow.cn/v1', model: '' },
  { name: '本地 Ollama', base: 'http://127.0.0.1:11434/v1', model: '' },
];
export const shortModel = (m) => String(m || '').replace(/^.*\//, '');
export const providerById = (id) => store.providers.find((p) => p.id === (id || 'default')) || null;
export const priceOf = (p, model) => p?.prices?.[model] || [p?.priceIn ?? 0.15, p?.priceOut ?? 0.6];
// 选手的模型标签：赛季里的选手带有解析好的 providerName/model；名单里的可能留空 = 用接入默认
export function llmLabel(llm) {
  if (!llm) return '';
  const p = providerById(llm.provider);
  const model = llm.model || p?.model || '';
  const name = llm.providerName || p?.name || '';
  return `${shortModel(model)}${store.providers.length > 1 && name ? ` · ${name}` : ''}`;
}

export const modelLists = new Map();
export function loadModels(pid) {
  if (!modelLists.has(pid)) modelLists.set(pid, api(`/api/providers/${pid}/models`).catch((e) => ({ models: [], error: e.message })));
  return modelLists.get(pid);
}
// 模型输入框：带候选列表（接口 /models + Command Code 常用模型），也可以手填
export function modelInput(getPid, value, placeholder = '留空 = 用这个接入的默认模型') {
  const id = `ml-${Math.random().toString(36).slice(2)}`;
  const dl = h('datalist', { id });
  const input = h('input', { type: 'text', value: value || '', list: id, placeholder });
  const hint = h('span', { class: 'hint' });
  const refresh = async () => {
    const pid = getPid();
    dl.replaceChildren();
    if (!pid) { hint.textContent = '保存后可以拉取模型列表'; return; }
    const p = providerById(pid);
    hint.textContent = '正在拉取模型列表…';
    const r = await loadModels(pid);
    const list = [...new Set([...(r.models || []), ...(p?.base?.includes('commandcode') ? CC_MODELS : []), p?.model].filter(Boolean))];
    dl.replaceChildren(...list.map((m) => h('option', { value: m })));
    hint.textContent = r.models?.length ? `这个接入有 ${r.models.length} 个模型（输入关键字可筛选）` : r.error || '没拉到模型列表，可以直接手填模型名';
  };
  refresh();
  return { input, dl, hint, refresh };
}
export function providerSelect(value, onchange) {
  return h('select', { onchange: (e) => onchange?.(e.target.value) }, store.providers.map((p) => h('option', { value: p.id, selected: p.id === (value || 'default') ? true : undefined }, `${p.name}${p.usable ? '' : '（缺 Key）'}`)));
}
export async function refreshProviders() {
  store.providers = await api('/api/providers');
  store.config = store.providers.find((p) => p.id === 'default') || store.config;
  modelLists.clear();
  renderPills();
}

export function openSettings() {
  modal((box, close) => {
    const list = () => {
      box.replaceChildren(
        h('h3', {}, '大模型接入'),
        h('div', { class: 'desc' }, '可以接多个 OpenAI 兼容的接口；开新赛季时，每位选手都能单独选接入和模型，让不同模型同场对打。Key 只保存在本机（.env 和 data/providers.json），不会进 git。'),
        h('div', { class: 'stack' }, store.providers.map((p) => h('div', { class: 'prov' },
          h('div', { class: 'prov-main' },
            h('div', { class: 'row', style: 'gap:8px' }, h('b', {}, p.name), p.id === 'default' ? h('span', { class: 'chip done' }, '默认') : null, p.usable ? null : h('span', { class: 'chip failed' }, '缺 Key')),
            h('div', { class: 'mono faint' }, p.base),
            h('div', { class: 'faint', style: 'font-size:12.5px' }, `默认模型 ${p.model} · 并发 ${p.concurrency} · 单价 $${p.priceIn} / $${p.priceOut}（每百万 token，输入/输出）`)),
          h('div', { class: 'row' },
            h('button', { class: 'btn small', onclick: () => edit(p) }, '编辑'),
            p.id !== 'default' ? h('button', { class: 'btn small danger', onclick: async () => {
              if (!confirm(`删除接入「${p.name}」？已经开过的赛季不受影响，但用它的赛季没法继续。`)) return;
              try { await api(`/api/providers/${p.id}`, { method: 'DELETE' }); await refreshProviders(); list(); } catch (e) { toast(e.message, 'err'); }
            } }, '删除') : null)))),
        h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: () => edit(null) }, '＋ 添加接入'), h('button', { class: 'btn primary', onclick: close }, '完成')));
    };
    const edit = (p) => {
      const cur = p ? { ...p } : { id: 'new', name: '', base: '', model: '', concurrency: 4, priceIn: 0, priceOut: 0, pricesText: '' };
      const name = h('input', { type: 'text', value: cur.name, maxlength: 30, placeholder: '比如：DeepSeek 官方' });
      const base = h('input', { type: 'text', value: cur.base, placeholder: 'https://…/v1' });
      const key = h('input', { type: 'password', placeholder: cur.hasKey ? `已配置（…${cur.keyTail}），留空不修改` : '粘贴 API Key（本地模型可以不填）' });
      const mi = modelInput(() => (cur.id === 'new' ? null : cur.id), cur.model, '这个接入默认用的模型');
      const conc = h('input', { type: 'number', min: 1, max: 32, value: cur.concurrency });
      const pin = h('input', { type: 'number', min: 0, step: 0.01, value: cur.priceIn });
      const pout = h('input', { type: 'number', min: 0, step: 0.01, value: cur.priceOut });
      const prices = h('textarea', { rows: 3, placeholder: '按模型覆盖单价，每行一条：\ndeepseek/deepseek-v4-pro=0.5,2' }, cur.pricesText || '');
      const result = h('div', { class: 'faint', style: 'font-size:13px;min-height:20px' });
      const presets = cur.id === 'new' ? h('div', { class: 'presets' }, h('span', { class: 'faint' }, '快速填写：'), PRESETS.map((x) => h('button', { class: 'chip-btn', onclick: () => { name.value = x.name; base.value = x.base; if (x.model) mi.input.value = x.model; } }, x.name))) : null;
      const save = async () => {
        const saved = await api('/api/providers', { method: 'POST', body: { id: cur.id, name: name.value, base: base.value, key: key.value, model: mi.input.value, concurrency: conc.value, priceIn: pin.value, priceOut: pout.value, pricesText: prices.value } });
        cur.id = saved.id;
        Object.assign(cur, saved);
        await refreshProviders();
        mi.refresh();
        key.value = '';
        key.placeholder = saved.hasKey ? `已配置（…${saved.keyTail}），留空不修改` : key.placeholder;
        return saved;
      };
      box.replaceChildren(
        h('h3', {}, p ? `编辑接入：${p.name}` : '添加接入'),
        h('div', { class: 'desc' }, '任何兼容 OpenAI Chat Completions 的接口都可以（接口地址填到 /v1 为止）。'),
        h('div', { class: 'stack' },
          presets,
          h('label', { class: 'field' }, '名称', name),
          h('label', { class: 'field' }, '接口地址', base, cur.id === 'default' ? h('span', { class: 'hint' }, 'Command Code：https://api.commandcode.ai/provider/v1') : null),
          h('label', { class: 'field' }, 'API Key', key),
          h('label', { class: 'field' }, '默认模型', mi.input, mi.dl, mi.hint),
          h('div', { class: 'row', style: 'gap:10px;align-items:flex-start' },
            h('label', { class: 'field grow' }, '并发请求数', conc),
            h('label', { class: 'field grow' }, '输入单价 $/M', pin),
            h('label', { class: 'field grow' }, '输出单价 $/M', pout)),
          h('span', { class: 'hint faint', style: 'font-size:12px;margin-top:-6px' }, cur.id === 'default' ? 'GOAT 套餐里 v4.1-flash 每月有 $100 加倍额度，v4-pro 额度 $20/月；遇到 429 会自动退避并临时降并发。' : '单价只用来估算花费，以服务商后台为准。'),
          h('label', { class: 'field' }, '按模型的单价（可选）', prices),
          result),
        h('div', { class: 'foot' },
          h('button', { class: 'btn ghost', onclick: list }, '返回'),
          h('button', { class: 'btn', onclick: async (e) => {
            e.target.disabled = true;
            result.style.color = '';
            result.textContent = '测试中…';
            try {
              const saved = await save();
              const r = await api('/api/ping', { method: 'POST', body: { provider: saved.id } });
              result.textContent = r.ok ? `连接成功：${r.model}，${r.ms} 毫秒，回复「${r.reply}」` : `连接失败：${r.error}`;
              result.style.color = r.ok ? 'var(--green)' : 'var(--red)';
            } catch (err) { result.textContent = err.message; result.style.color = 'var(--red)'; }
            e.target.disabled = false;
          } }, '保存并测试'),
          h('button', { class: 'btn primary', onclick: async () => { try { await save(); toast('已保存', 'ok'); list(); } catch (err) { toast(err.message, 'err'); } } }, '保存')));
    };
    list();
  });
}

export function openUsage() {
  const u = store.usage;
  modal((box, close) => {
    box.append(
      h('h3', {}, '大模型用量'),
      h('div', { class: 'desc' }, `从 ${new Date(u.since).toLocaleDateString()} 起统计，花费按接入设置里的单价估算，以服务商后台为准。Command Code GOAT 套餐的窗口：5 小时 $20、每周 $50、每月 $100。`),
      h('div', { class: 'estimate' },
        stat('今日花费', fmtCost(u.today.cost)), stat('今日调用', `${u.today.calls} 次`),
        stat('累计花费', fmtCost(u.cost)), stat('累计调用', `${u.calls} 次`),
        stat('累计输入', `${fmtNum(u.prompt)} tok`), stat('累计输出', `${fmtNum(u.completion)} tok`)),
      u.parts?.city ? h('div', { class: 'desc', style: 'margin-top:12px' }, `其中试炼场 ${fmtCost(u.parts.arena.cost)}（${u.parts.arena.calls} 次），群岛争霸 ${fmtCost(u.parts.city.cost)}（${u.parts.city.calls} 次）；今日分别 ${fmtCost(u.parts.arena.today?.cost || 0)} 和 ${fmtCost(u.parts.city.today?.cost || 0)}。`) : null,
      Object.keys(u.models || {}).length ? h('table', { class: 'standings', style: 'margin-top:16px' },
        h('tr', {}, ['模型', '调用', '输入', '输出', '花费'].map((t) => h('th', {}, t))),
        Object.entries(u.models).sort((a, b) => b[1].cost - a[1].cost).map(([m, x]) => h('tr', {}, h('td', { class: 'mono' }, shortModel(m)), h('td', {}, x.calls), h('td', {}, fmtNum(x.prompt)), h('td', {}, fmtNum(x.completion)), h('td', {}, fmtCost(x.cost))))) : null,
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, '关闭')));
  });
}
