// 调整赛季：改名、总代数、赛制、选手（改模型 / 性格、踢出或请回、加新选手和擂主）。
// 赛季运行中只能改名字、总代数和选手，服务端也会再校验一遍。
import { api, h, modal, toast } from '../ui.js';
import { store } from '../core.js';
import { llmLabel } from '../llm-ui.js';
import { editFighter, randomColor } from '../fighter-edit.js';

const sameLlm = (a, b) => (a?.provider || 'default') === (b?.provider || 'default') && (a?.model || '') === (b?.model || '');

export function openSeasonEdit(s, onSaved) {
  const running = s.summary.status === 'running' || s.summary.status === 'queued';
  const gensDone = s.gens.filter((g) => g.standings?.length).length;
  const floor = Math.max(1, running ? s.gens.length : gensDone);
  const lastGen = s.gens[s.gens.length - 1];
  const work = s.fighters.map((f) => structuredClone(f));
  const added = [];
  const champs = new Set();
  const cfg = { ...s.config };

  modal((box, close) => {
    const title = h('input', { type: 'text', value: s.title, maxlength: 40 });
    const gens = h('input', { type: 'number', min: floor, max: 50, value: s.config.generations, style: 'width:110px' });
    const list = h('div', { class: 'edit-fighters' });
    const extra = h('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px' });

    const num = (key, label, min, max, hint) => {
      const out = h('output', {}, cfg[key]);
      const input = h('input', { type: 'range', min, max, value: cfg[key], oninput: (e) => { cfg[key] = Number(e.target.value); out.textContent = cfg[key]; } });
      return h('label', { class: 'field' }, label, h('div', { class: 'slider-row' }, input, out), hint ? h('span', { class: 'hint' }, hint) : null);
    };
    const flag = (key, label, hint) => h('label', { class: 'toggle' }, h('input', { type: 'checkbox', checked: !!cfg[key], onchange: (e) => (cfg[key] = e.target.checked) }), h('span', { class: 'knob' }), h('span', {}, h('div', {}, label), h('div', { class: 'faint', style: 'font-size:12px' }, hint)));

    const renderList = () => {
      const rows = [...work, ...added.map((f) => ({ ...f, isNew: true }))].map((f) => {
        const benched = lastGen?.entries?.[f.id]?.status === 'benched';
        const tag = f.isNew ? h('span', { class: 'chip done' }, '新加入') : f.out ? h('span', { class: 'chip failed' }, '已踢出') : benched ? h('span', { class: 'chip stopped', title: lastGen.entries[f.id].error || '' }, '上一代缺席') : null;
        const target = f.isNew ? added.find((x) => x.id === f.id) : work.find((x) => x.id === f.id);
        return h('div', { class: `edit-fighter${f.out ? ' out' : ''}` },
          h('i', { class: 'swatch', style: `background:${f.color};color:${f.color}` }),
          h('div', { class: 'grow' }, h('div', { class: 'nm' }, f.name, tag), h('div', { class: 'faint', style: 'font-size:12px' }, f.builtin ? '手写程序（不进化）' : llmLabel(f.llm))),
          !f.builtin ? h('button', { class: 'btn small ghost', onclick: () => editFighter(target, renderList, { title: f.isNew ? '新选手' : `编辑 ${f.name}` }) }, f.isNew ? '编辑' : '改模型 / 性格') : null,
          f.isNew
            ? h('button', { class: 'btn small ghost', onclick: () => { added.splice(added.indexOf(target), 1); if (target.champ) { champs.delete(target.builtin); renderExtra(); } renderList(); } }, '移除')
            : h('button', { class: `btn small ${f.out ? '' : 'danger'}`, onclick: () => { target.out = !target.out; renderList(); } }, f.out ? '请回' : '踢出'));
      });
      list.replaceChildren(...rows);
    };

    const renderExtra = async () => {
      if (running) { extra.replaceChildren(h('span', { class: 'faint', style: 'font-size:12.5px' }, '加新选手、加擂主要先停止赛季')); return; }
      const have = new Set(work.map((f) => f.builtin).filter(Boolean));
      const builtins = (store.state.builtins || []).filter((b) => b.id !== 'rookie' && (!b.modes || b.modes.includes(s.mode)) && !have.has(b.id));
      let imports = [];
      try { imports = (await api(`/api/imports?mode=${s.mode}`)).filter((r) => !have.has(r.ref)); } catch {}
      const opts = [...builtins.map((b) => ({ v: b.id, t: b.name })), ...imports.map((r) => ({ v: r.ref, t: `${r.name}（导入）` }))].filter((o) => !champs.has(o.v));
      const sel = h('select', {}, h('option', { value: '' }, '选一个擂主…'), opts.map((o) => h('option', { value: o.v }, o.t)));
      extra.replaceChildren(
        h('button', { class: 'btn small', onclick: () => {
          const f = { id: `f${Date.now().toString(36)}`, name: '新选手', color: randomColor(), temperature: 0.8, persona: '', llm: { provider: 'default', model: '' } };
          editFighter(f, () => { added.push(f); renderList(); }, { title: '新选手' });
        } }, '＋ 加 AI 选手'),
        opts.length ? sel : null,
        opts.length ? h('button', { class: 'btn small', onclick: () => {
          if (!sel.value) return;
          champs.add(sel.value);
          const o = opts.find((x) => x.v === sel.value);
          added.push({ id: `champ:${sel.value}`, name: o.t, color: '#9aa3b8', builtin: sel.value, champ: true });
          renderList(); renderExtra();
        } }, '＋ 加擂主') : null);
    };

    const save = h('button', { class: 'btn primary' }, '保存');
    save.onclick = async () => {
      const patch = {};
      if (title.value.trim() !== s.title) patch.title = title.value.trim();
      const c = {};
      if (Number(gens.value) !== s.config.generations) c.generations = Number(gens.value);
      if (!running) for (const k of ['rounds', 'candidates', 'scout', 'engine', 'elitism']) if (cfg[k] !== s.config[k] && !(cfg[k] == null && !s.config[k])) c[k] = cfg[k];
      if (Object.keys(c).length) patch.config = c;
      const changes = [];
      for (const f of work) {
        const o = s.fighters.find((x) => x.id === f.id);
        const d = { id: f.id };
        for (const k of ['name', 'persona', 'temperature', 'color']) if (f[k] !== o[k]) d[k] = f[k];
        if (!!f.out !== !!o.out) d.out = !!f.out;
        if (!f.builtin && !sameLlm(f.llm, o.llm)) d.llm = { provider: f.llm.provider, model: f.llm.model };
        if (Object.keys(d).length > 1) changes.push(d);
      }
      if (changes.length) patch.fighters = changes;
      const newAi = added.filter((f) => !f.champ);
      if (newAi.length) patch.add = newAi.map(({ id, name, color, temperature, persona, llm }) => ({ id, name, color, temperature, persona, llm }));
      if (champs.size) patch.champions = [...champs];
      if (!Object.keys(patch).length) { close(); return; }
      save.disabled = true;
      try {
        const sm = await api(`/api/seasons/${s.id}`, { method: 'PATCH', body: patch });
        toast(running ? '已调整，从下一步起生效' : sm.status === 'stopped' && s.summary.status === 'done' ? '已调整，可以点「继续赛季」接着打' : '已调整', 'ok');
        close();
        onSaved?.(sm);
      } catch (e) { toast(e.message, 'err'); save.disabled = false; }
    };

    box.classList.add('season-edit');
    box.append(h('h3', {}, '调整赛季'),
      h('div', { class: 'desc' }, running
        ? '赛季正在进行。改名字、总代数、选手的模型和性格、踢出或请回选手，都从下一步起生效；赛制设置和加人要先停止赛季。'
        : '已经打完的代不会重打，新设置从下一代开始用。模型请求失败的选手会自动缺席那一代，可以在这里给它换个模型。'),
      h('div', { class: 'stack' },
        h('div', { class: 'row', style: 'gap:12px;align-items:flex-start' },
          h('label', { class: 'field grow' }, '赛季名', title),
          h('label', { class: 'field' }, '总代数', gens, h('span', { class: 'hint' }, `已打完 ${gensDone} 代${running ? `，正在打第 ${s.gens.length} 代` : ''}，最多 50`))),
        running ? null : num('rounds', '每对选手每代对战局数', 1, 6),
        running ? null : num('candidates', '每代候选版本数', 1, 4),
        running ? null : h('div', { class: 'stack', style: 'gap:10px' },
          flag('engine', '附裁判源码', '把裁判程序源码给选手看'),
          flag('scout', '情报互通', '把对手上一代的代码给选手看'),
          flag('elitism', '精英保留', '新版本打不过上一代就不上场')),
        h('b', { style: 'margin-top:6px' }, '选手'),
        list, extra),
      h('div', { class: 'foot' }, h('button', { class: 'btn', onclick: close }, '取消'), save));
    renderList();
    renderExtra();
  });
}
