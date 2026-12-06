import { api, fmtCost, fmtNum, h, toast } from '../ui.js';
import { go, on, stat, store, view } from '../core.js';
import { llmLabel, modelInput, openSettings, priceOf, providerById, providerSelect, shortModel } from '../llm-ui.js';
import { editFighter, randomColor } from '../fighter-edit.js';

// —— 新赛季 ——
export async function newSeason(q) {
  const modes = store.state.modes;
  const roster = store.state.roster.map((f) => ({ ...f, llm: { provider: 'default', model: '' } }));
  const st = {
    mode: modes.some((m) => m.id === q.get('mode')) ? q.get('mode') : modes[0].id,
    selected: new Set(roster.slice(0, 4).map((f) => f.id)),
    generations: 5, rounds: 2, candidates: 1, scout: false, elitism: true, engine: true,
    champions: new Set(['opus']),
    title: '',
  };
  const fighters = roster;

  const modePick = h('div', { class: 'mode-pick' });
  const rosterEl = h('div', { class: 'roster' });
  const estimateEl = h('div', { class: 'estimate' });
  const titleIn = h('input', { type: 'text', placeholder: '可以不填，默认用模式名' });

  // 外部导入的程序也可以当擂主上场（只列当前模式的）
  const importsEl = h('div', { class: 'stack', style: 'gap:10px' });
  const preChamp = q.get('champ');
  if (preChamp && (preChamp.startsWith('import:') || store.state.builtins.some((b) => b.id === preChamp))) st.champions.add(preChamp);
  const champsEl = h('div', { class: 'stack', style: 'gap:10px' });
  const CHAMP_DESC = { opus: 'Claude Opus 5.5 亲手写的冠军程序。看 AI 们能不能打败它', veteran: '扎实的手写机器人，用来衡量水平' };
  const renderChamps = () => {
    const avail = store.state.builtins.filter((b) => b.id !== 'rookie' && (!b.modes || b.modes.includes(st.mode)))
      .sort((a, b) => (a.kind === 'claude' ? 0 : 1) - (b.kind === 'claude' ? 0 : 1));
    for (const c of [...st.champions]) if (!c.startsWith('import:') && !avail.some((b) => b.id === c)) st.champions.delete(c);
    champsEl.replaceChildren(...avail.map((b) => toggle(b.name, CHAMP_DESC[b.id] || `${b.desc}。三位 Claude 同场，看看谁写得更强`, st.champions.has(b.id), (v) => (v ? st.champions.add(b.id) : st.champions.delete(b.id)))));
  };
  const renderImports = async () => {
    for (const c of [...st.champions]) if (c.startsWith('import:') && importsEl.dataset.mode && importsEl.dataset.mode !== st.mode) st.champions.delete(c);
    importsEl.dataset.mode = st.mode;
    let list = [];
    try { list = await api(`/api/imports?mode=${st.mode}`); } catch {}
    for (const c of [...st.champions]) if (c.startsWith('import:') && !list.some((r) => r.ref === c)) st.champions.delete(c);
    importsEl.replaceChildren(...(list.length
      ? [h('div', { class: 'faint', style: 'font-size:12px;letter-spacing:.06em' }, '外部导入'), ...list.map((r) => toggle(r.name, `${r.model ? `${shortModel(r.model)} 写的 · ` : ''}对老兵 ${r.report?.summary ? `${r.report.summary.vsVeteran.w}–${r.report.summary.vsVeteran.d}–${r.report.summary.vsVeteran.l}` : '—'}`, st.champions.has(r.ref), (v) => (v ? st.champions.add(r.ref) : st.champions.delete(r.ref))))]
      : [h('a', { class: 'faint', href: '#/import', style: 'font-size:12.5px' }, '想让别的 AI 写的程序也上场？去「导入」→')]));
    renderEstimate();
  };
  const renderModes = () => modePick.replaceChildren(...modes.map((m) => h('button', { class: `spot${m.id === st.mode ? ' on' : ''}`, type: 'button', onclick: () => { st.mode = m.id; renderModes(); renderChamps(); renderEstimate(); renderImports(); } }, h('b', {}, m.name), h('span', {}, m.tagline))));
  const renderRoster = () => {
    rosterEl.replaceChildren(...fighters.map((f) => {
      const card = h('div', { class: `fighter-card spot${st.selected.has(f.id) ? ' on' : ''}`, style: `--fc:${f.color}`, onclick: () => { st.selected.has(f.id) ? st.selected.delete(f.id) : st.selected.add(f.id); renderRoster(); renderEstimate(); } },
        h('div', { class: 'name' }, h('i', { class: 'swatch', style: `background:${f.color};color:${f.color}` }), f.name),
        h('div', { class: 'persona' }, f.persona),
        h('div', { class: 'model-tag', title: '这位选手用的模型（点「编辑」修改）' }, llmLabel(f.llm)),
        h('div', { class: 'check' }, st.selected.has(f.id) ? '✓' : ''),
        h('button', { class: 'edit btn small ghost', onclick: (e) => { e.stopPropagation(); editFighter(f, () => renderRoster()); } }, '编辑'));
      return card;
    }), h('div', { class: 'fighter-card add spot', onclick: () => {
      const f = { id: `custom${Date.now().toString(36)}`, name: '新选手', color: randomColor(), temperature: 0.8, persona: '', llm: { provider: 'default', model: '' } };
      editFighter(f, () => { fighters.push(f); st.selected.add(f.id); renderRoster(); renderEstimate(); });
    } }, '＋ 自定义选手'));
  };

  const bulkPid = { v: 'default' };
  const bulkModel = modelInput(() => bulkPid.v, '');
  const bulkSel = providerSelect('default', (v) => { bulkPid.v = v; bulkModel.input.value = ''; bulkModel.refresh(); });
  const bulkRow = h('div', { class: 'bulk-row' },
    h('span', { class: 'faint', style: 'font-size:13px;white-space:nowrap' }, '已选选手统一用'),
    bulkSel, h('div', { class: 'grow' }, bulkModel.input, bulkModel.dl),
    h('button', { class: 'btn small', onclick: () => {
      for (const f of fighters) if (st.selected.has(f.id)) f.llm = { provider: bulkPid.v, model: bulkModel.input.value.trim() };
      renderRoster(); renderEstimate();
      toast(`已为 ${st.selected.size} 位选手设置模型`, 'ok');
    } }, '应用'));

  const slider = (key, label, min, max, hint) => {
    const out = h('output', {}, st[key]);
    const input = h('input', { type: 'range', min, max, value: st[key], oninput: (e) => { st[key] = Number(e.target.value); out.textContent = st[key]; renderEstimate(); } });
    return h('label', { class: 'field' }, label, h('div', { class: 'slider-row' }, input, out), hint ? h('span', { class: 'hint' }, hint) : null);
  };
  const toggle = (label, hint, checked, onchange) => h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked, onchange: (e) => { onchange(e.target.checked); renderEstimate(); } }), h('span', { class: 'knob' }), h('span', {}, h('div', {}, label), h('div', { class: 'faint', style: 'font-size:12px' }, hint)));

  const renderEstimate = () => {
    const n = st.selected.size, m = st.champions.size, P = n + m, G = st.generations, K = st.candidates;
    const calls = Math.round(G * n * K * 1.25);
    const src = st.engine ? modes.find((m) => m.id === st.mode)?.sourceTokens || 0 : 0;
    const avgIn = 3600 + src + ((G - 1) / G) * (4200 + (st.scout ? (P - 1) * 3200 : 0));
    const avgOut = 6500;
    let cost = 0;
    for (const f of fighters.filter((x) => st.selected.has(x.id))) {
      const p = providerById(f.llm?.provider);
      const [pi, po] = priceOf(p, f.llm?.model || p?.model);
      cost += (G * K * 1.25 * (avgIn * pi + avgOut * po)) / 1e6;
    }
    const matches = (G * P * (P - 1) * st.rounds) / 2;
    const minutes = Math.max(1, Math.round(G * (1.2 + K * 0.3) + matches * 0.02));
    estimateEl.replaceChildren(
      stat('参赛者', h('span', {}, `${P} `, h('small', {}, `（AI ${n} + 擂主 ${m}）`))),
      stat('比赛场次', `${matches} 场`),
      stat('大模型调用', `约 ${calls} 次`),
      stat('token', `约 ${fmtNum(calls * (avgIn + avgOut))}`),
      stat('估算花费', h('span', {}, fmtCost(cost), ' ', h('small', {}, `≈ 月额度 ${Math.max(0.1, (cost / 100) * 100).toFixed(1)}%`))),
      stat('大约耗时', `${minutes} 分钟`));
  };

  const startBtn = h('button', { class: 'btn primary big', style: 'width:100%' }, '开赛');
  startBtn.onclick = async () => {
    const chosen = fighters.filter((f) => st.selected.has(f.id));
    const missing = chosen.map((f) => providerById(f.llm?.provider)).find((p) => !p?.usable);
    if (missing !== undefined) { openSettings(); return toast(`接入「${missing?.name || '默认'}」还没有配置 API Key`, 'err'); }
    if (!chosen.length) return toast('至少选 1 名 AI 选手', 'err');
    if (chosen.length + st.champions.size < 2) return toast('参赛者至少 2 名（可以加擂主）', 'err');
    startBtn.disabled = true;
    try {
      const s = await api('/api/seasons', { method: 'POST', body: { mode: st.mode, title: titleIn.value.trim() || undefined, fighters: chosen, generations: st.generations, rounds: st.rounds, candidates: st.candidates, scout: st.scout, elitism: st.elitism, engine: st.engine, champions: [...st.champions] } });
      store.seasons.unshift(s);
      go(`#/season/${s.id}`);
    } catch (e) { toast(e.message, 'err'); startBtn.disabled = false; }
  };

  view.append(
    h('div', { class: 'section-title', style: 'margin-top:4px' }, h('h2', {}, '新赛季'), h('span', { class: 'sub' }, '选模式、选手和赛制')),
    h('div', { class: 'form-grid' },
      h('div', { class: 'stack' },
        h('div', { class: 'panel panel-pad stack' }, h('b', {}, '对战模式'), modePick),
        h('div', { class: 'panel panel-pad stack' }, h('div', { class: 'row' }, h('b', {}, 'AI 选手'), h('span', { class: 'faint', style: 'font-size:13px' }, '点击选择；悬停点「编辑」改性格和模型')), rosterEl, bulkRow),
        h('div', { class: 'panel panel-pad stack' }, h('b', {}, '擂主（手写程序，不进化）'),
          champsEl,
          importsEl)),
      h('div', { class: 'stack', style: 'position:sticky;top:80px' },
        h('div', { class: 'panel panel-pad stack' },
          h('label', { class: 'field' }, '赛季名', titleIn),
          slider('generations', '进化代数', 1, 30, '每一代：写代码 → 循环赛 → 读战报'),
          slider('rounds', '每对选手每代对战局数', 1, 6, '偶数局时正反位轮换，更公平'),
          slider('candidates', '每代候选版本数', 1, 4, '每位选手每代写多个版本，先内部选拔再出战。更强，也更费额度'),
          toggle('附裁判源码', '把这个模式裁判程序的完整源码给选手看，和 Claude 写擂主时掌握的规则信息一样多（每次调用多约 3–5 千 token）', st.engine, (v) => (st.engine = v)),
          toggle('情报互通', '每代把对手上一代的代码给选手看，可以针对性破解', st.scout, (v) => (st.scout = v)),
          toggle('精英保留', '上一代代码也参加内部选拔，新版本打不过就不上场，防止越改越差（不额外消耗额度）', st.elitism, (v) => (st.elitism = v))),
        h('div', { class: 'panel panel-pad stack' }, h('b', {}, '预估'), estimateEl, startBtn))));
  renderModes(); renderChamps(); renderRoster(); renderEstimate(); renderImports();
  return null;
}
