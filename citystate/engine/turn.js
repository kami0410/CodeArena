// 把外交阶段的结果整理成"来信 + 带编号的提议"，以及无模型时的一整年流程（模拟脚本用）。
import { validateDiplomacy, validateDecision } from './orders.js';
import { resolveYear } from './resolve.js';
import { alive } from './state.js';

export function collectDiplomacy(state, dipl) {
  const inbox = [];
  const offers = [];
  let k = 0;
  for (const id of alive(state)) {
    const d = dipl[id];
    if (!d) continue;
    for (const m of d.messages) inbox.push({ from: id, to: m.to, text: m.text });
    for (const o of d.offers) offers.push({ id: `O${++k}`, from: id, ...o });
  }
  return { inbox, offers };
}

// agents[id] = { diplomacy(state, id, ctx) -> raw, decide(state, id, ctx) -> raw }，同步版本
export function playYear(state, agents, prev) {
  const ids = alive(state);
  const dipl = {}, rejects = {};
  for (const id of ids) {
    const raw = agents[id].diplomacy(state, id, { phase: 'diplomacy', prev });
    const v = validateDiplomacy(state, id, raw);
    dipl[id] = v.value;
    rejects[id] = v.rejects.map((r) => `外交：${r}`);
  }
  const { inbox, offers } = collectDiplomacy(state, dipl);
  const decisions = {};
  for (const id of ids) {
    const raw = agents[id].decide(state, id, { phase: 'decision', prev, inbox, offers });
    const v = validateDecision(state, id, raw, offers);
    decisions[id] = v.value;
    rejects[id].push(...v.rejects);
  }
  const out = resolveYear(state, { offers, decisions, rejects });
  return { ...out, dipl, decisions, inbox, offers, rejects };
}
