import { ago, api, h, highlight, toast } from '../ui.js';
import { copyText, go, modeName, on, store, view } from '../core.js';
import { shortModel } from '../llm-ui.js';

// —— 导入外部程序 ——
export const VERDICT = { ok: ['可以上场', 'done'], warn: ['能跑，有提醒', 'queued'], fail: ['跑不起来', 'failed'] };

// 把检查结果写成一段话，贴回网页版 AI 的同一个对话里让它改下一版
export function feedbackText(o) {
  const res = { W: '胜', D: '平', L: '负' };
  const opp = { rookie: '新兵', veteran: '老兵' };
  const lines = [`你的「${modeName(o.mode)}」程序在角斗场试跑了，结果如下：`];
  for (const g of o.games || []) {
    if (!g.ok) { lines.push(`- 试跑崩溃：${g.crash}`); continue; }
    lines.push(`- 对${opp[g.opp] || g.opp}（${g.side ? '2 号位' : '1 号位'}）：${res[g.result]}，${g.reason || ''}，成绩 ${g.scores.join(' : ')}，${g.ticks} 回合${g.errors ? `，报错 ${g.errors} 次` : ''}${g.slow + g.timeouts ? `，超时 ${g.slow + g.timeouts} 次（最慢 ${g.slowest} 毫秒）` : ''}`);
  }
  const samples = (o.games || []).flatMap((g) => g.samples || []).slice(0, 3);
  if (samples.length) lines.push('', '报错示例：', ...samples.map((e) => `- 第 ${e.tick} 回合：${e.msg}`));
  if (o.issues?.length) lines.push('', '检查发现的问题：', ...o.issues.map((x) => `- ${x.msg}`));
  if (o.firstActions?.length) lines.push('', '前 3 回合返回的动作：', ...o.firstActions.map((a, k) => `- #${k + 1} ${JSON.stringify(a.action)}`));
  const logs = (o.games || []).find((g) => g.logs?.length)?.logs;
  if (logs) lines.push('', 'console.log 输出（前几条）：', ...logs.map((l) => `  ${l}`));
  lines.push('', '请根据这些结果改进程序，目标是稳定赢下老兵，进而打败 Claude Opus 5.5 的擂主程序。', '仍然只回复一个完整的 ```javascript 代码块，入口 function act(state, memory)。');
  return lines.join(String.fromCharCode(10));
}

export function importReport(o) {
  const [vText, vCls] = VERDICT[o.verdict] || VERDICT.fail;
  const wdl = (x) => (x ? `${x.w}–${x.d}–${x.l}` : '—');
  const s = o.summary;
  const codeBox = h('pre', { class: 'code import-code' });
  const det = h('details', { class: 'import-det' }, h('summary', {}, `规范化后的代码 · ${o.code ? o.code.split('\n').length : 0} 行`), codeBox);
  det.addEventListener('toggle', () => { if (det.open && !codeBox.dataset.done) { codeBox.innerHTML = highlight(o.code || ''); codeBox.dataset.done = 1; } });
  return h('div', { class: 'stack import-report' },
    h('div', { class: 'row' }, h('span', { class: `chip ${vCls}` }, vText), o.saved ? h('span', { class: 'faint', style: 'font-size:13px' }, `已保存为「${o.name}」`) : h('span', { class: 'faint', style: 'font-size:13px' }, o.verdict === 'fail' ? '修好后再交' : '只检查，未保存')),
    o.changes?.length ? h('div', { class: 'import-list' }, h('b', {}, '自动规范化'), ...o.changes.map((c) => h('div', { class: 'it fix' }, c))) : null,
    o.issues?.length ? h('div', { class: 'import-list' }, h('b', {}, '问题'), ...o.issues.map((i) => h('div', { class: `it ${i.level}` }, i.msg))) : h('div', { class: 'import-list' }, h('div', { class: 'it fix' }, '没有发现问题')),
    s ? h('div', { class: 'import-stats' },
      h('div', {}, h('b', {}, wdl(s.vsRookie)), h('span', {}, '对新兵')),
      h('div', {}, h('b', {}, wdl(s.vsVeteran)), h('span', {}, '对老兵')),
      h('div', {}, h('b', {}, s.errors), h('span', {}, '报错')),
      h('div', {}, h('b', {}, s.slow + s.timeouts), h('span', {}, '超时')),
      h('div', {}, h('b', {}, `${s.slowest}ms`), h('span', {}, '最慢一次'))) : null,
    o.firstActions?.length ? h('div', { class: 'import-list' }, h('b', {}, '前 3 回合返回的动作'), h('pre', { class: 'code first-actions' }, o.firstActions.map((a, k) => `#${k + 1}  ${JSON.stringify(a.action)}`).join('\n'))) : null,
    o.games?.some((g) => g.logs?.length) ? h('div', { class: 'import-list' }, h('b', {}, 'console.log 输出（第一局前几条）'), h('pre', { class: 'code first-actions' }, o.games.find((g) => g.logs?.length).logs.join('\n'))) : null,
    o.code ? h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, det) : null,
    h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
      o.code ? h('button', { class: 'btn small', onclick: () => copyText(o.code, '规范化后的代码已复制') }, '复制规范化代码') : null,
      o.games?.length || o.issues?.length ? h('button', { class: 'btn small', title: '贴回网页版 AI 的同一个对话，让它出下一版', onclick: () => copyText(feedbackText(o), '战报已复制，贴回它的对话里') }, '复制战报让它改进') : null,
      o.saved ? h('button', { class: 'btn small primary', onclick: () => go(`#/quick?mode=${o.mode}&a=${o.ref}&b=builtin:opus`) }, '挑战 Opus') : null,
      o.saved ? h('button', { class: 'btn small', onclick: () => go(`#/new?mode=${o.mode}&champ=${o.ref}`) }, '带它开赛季') : null));
}

export async function importPage(q) {
  const modes = store.state.modes;
  const origin = location.origin;
  const st = { mode: modes.some((m) => m.id === q.get('mode')) ? q.get('mode') : modes[0].id, busy: false };
  const modePick = h('div', { class: 'mode-pick' });
  const nameIn = h('input', { type: 'text', placeholder: '选手名，例如：GPT 小队', maxlength: 16 });
  const modelIn = h('input', { type: 'text', placeholder: '写代码的模型（可选），例如 gpt-5.2' });
  const codeIn = h('textarea', { class: 'code-input', rows: 18, spellcheck: false, placeholder: '把代码贴在这里。\n可以是：完整的 Markdown 回复、ES module（export default）、CommonJS（module.exports）、类写法，\n或者入口叫 decide / getMove / main 的函数——都会自动改成 function act(state, memory)。' });
  const result = h('div', { class: 'panel panel-pad stack import-side' });
  const listEl = h('div', { class: 'import-rows' });

  const prompt = () => `请先阅读这份运行规范：${origin}/api/spec/${st.mode}\n按规范用纯 JavaScript 写一个 function act(state, memory) 对战机器人（每次调用 30 毫秒内返回）。\n写完后把完整代码 POST 到 ${origin}/api/imports，JSON 字段：mode="${st.mode}"、name（选手名）、model（你的模型名）、code（代码字符串）。\n根据返回的 verdict 和 issues 修改，直到 verdict 为 ok。`;
  const ps = () => `$code = Get-Content -Raw .\\bot.js\nInvoke-RestMethod -Method Post -Uri ${origin}/api/imports -ContentType 'application/json; charset=utf-8' -Body (@{ mode = '${st.mode}'; name = '外部选手'; code = $code } | ConvertTo-Json)`;
  const renderGuide = () => {
    result.replaceChildren(
      h('b', {}, '让别的 AI 直接交代码'),
      h('div', { class: 'faint', style: 'font-size:13px;line-height:1.7' }, '把下面这段话发给能联网调用本机接口的 AI（Claude Code、Codex、Cursor 之类），它会读规范、写代码、自己提交并按报告修改。也可以让任何 AI 写好后，你把回复整段贴到左边。'),
      h('pre', { class: 'code guide' }, prompt()),
      h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
        h('button', { class: 'btn small primary', onclick: () => copyText(prompt(), '提示词已复制') }, '复制提示词'),
        h('a', { class: 'btn small', href: `/api/spec/${st.mode}`, target: '_blank' }, '打开运行规范'),
        h('button', { class: 'btn small ghost', onclick: () => copyText(ps(), 'PowerShell 命令已复制') }, '复制 PowerShell 提交命令'),
        h('button', { class: 'btn small ghost', onclick: () => copyText(`node scripts/submit.js ${st.mode} bot.js --name 外部选手`, '命令已复制') }, '复制命令行')),
      h('div', { class: 'guide-split' }),
      h('b', {}, '只能网页对话的模型'),
      h('div', { class: 'faint', style: 'font-size:13px;line-height:1.7' }, 'ChatGPT、Gemini 这类网页版打不开本机地址。点下面的按钮会复制一整段提示词，里面有完整规则和裁判源码（和 Claude 写擂主时看到的一样），直接粘进网页对话；它回复后把整段回复贴到左边检查保存。检查完点「复制战报让它改进」，贴回同一个对话就能让它出下一版。'),
      h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
        h('button', { class: 'btn small primary', onclick: async () => { try { copyText(await api(`/api/spec/${st.mode}?for=chat`), `${modeName(st.mode)}的完整提示词已复制`); } catch (e) { toast(e.message, 'err'); } } }, '复制给网页版 AI')));
  };
  const renderModes = () => modePick.replaceChildren(...modes.map((m) => h('button', { class: `spot${m.id === st.mode ? ' on' : ''}`, type: 'button', onclick: () => { st.mode = m.id; renderModes(); if (!result.querySelector('.import-report')) renderGuide(); } }, h('b', {}, m.name), h('span', {}, m.tagline))));

  const run = async (save) => {
    if (st.busy) return;
    if (!codeIn.value.trim()) return toast('先贴代码', 'err');
    st.busy = true;
    checkBtn.disabled = saveBtn.disabled = true;
    result.replaceChildren(h('div', { class: 'faint' }, '正在规范化、沙盒试跑（对新兵、老兵各两局）…'));
    try {
      const o = await api('/api/imports', { method: 'POST', body: { mode: st.mode, code: codeIn.value, name: nameIn.value.trim() || undefined, model: modelIn.value.trim() || undefined, save } });
      result.replaceChildren(importReport(o));
      if (o.saved) { toast(`已保存：${o.name}`, 'ok'); renderList(); }
      else if (save && o.verdict === 'fail') toast('有错误，没有保存', 'err');
    } catch (e) {
      result.replaceChildren(h('div', { class: 'it error' }, e.message));
    } finally {
      st.busy = false;
      checkBtn.disabled = saveBtn.disabled = false;
    }
  };
  const checkBtn = h('button', { class: 'btn', onclick: () => run(false) }, '只检查');
  const saveBtn = h('button', { class: 'btn primary', onclick: () => run(true) }, '检查并保存为选手');

  const renderList = async () => {
    const list = await api('/api/imports');
    listEl.replaceChildren(...(list.length ? list.map((r) => {
      const s = r.report?.summary;
      const [vText, vCls] = VERDICT[r.report?.verdict] || VERDICT.warn;
      const del = h('button', { class: 'btn small ghost' }, '删除');
      del.onclick = async () => {
        if (!del.dataset.arm) { del.dataset.arm = 1; del.textContent = '确认删除'; del.classList.add('danger'); setTimeout(() => { if (del.isConnected) { delete del.dataset.arm; del.textContent = '删除'; del.classList.remove('danger'); } }, 3000); return; }
        try { await api(`/api/imports/${r.id}`, { method: 'DELETE' }); toast('已删除', 'ok'); renderList(); } catch (e) { toast(e.message, 'err'); }
      };
      return h('div', { class: 'import-row panel spot' },
        h('i', { class: 'swatch', style: `background:${r.color};color:${r.color}` }),
        h('div', { class: 'who-col' }, h('b', {}, r.name), h('span', { class: 'faint' }, [modeName(r.mode), r.model ? shortModel(r.model) : null, `${r.lines} 行`, ago(r.createdAt)].filter(Boolean).join(' · '))),
        h('span', { class: `chip ${vCls}` }, vText),
        h('span', { class: 'faint rec' }, s ? `老兵 ${s.vsVeteran.w}–${s.vsVeteran.d}–${s.vsVeteran.l}` : ''),
        h('div', { class: 'acts' },
          h('button', { class: 'btn small primary', onclick: () => go(`#/quick?mode=${r.mode}&a=${r.ref}&b=builtin:opus`) }, '挑战 Opus'),
          h('button', { class: 'btn small', onclick: async () => { const full = await api(`/api/imports/${r.id}`); result.replaceChildren(importReport({ ...full, ...full.report, saved: true, ref: r.ref })); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, '报告'),
          del));
    }) : [h('div', { class: 'panel empty' }, '还没有导入的程序')]));
  };

  view.append(
    h('div', { class: 'section-title', style: 'margin-top:4px' }, h('h2', {}, '导入程序'), h('span', { class: 'sub' }, '别的 AI 写好的机器人交到这里：自动改成角斗场的运行规范，沙盒试跑，存成能上场的选手')),
    h('div', { class: 'import-grid' },
      h('div', { class: 'panel panel-pad stack' },
        h('b', {}, '对战模式'), modePick,
        h('div', { class: 'quick-grid import-meta' }, h('label', { class: 'field' }, '选手名', nameIn), h('label', { class: 'field' }, '模型', modelIn)),
        h('label', { class: 'field' }, '代码', codeIn),
        h('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap' }, saveBtn, checkBtn, h('span', { class: 'faint', style: 'font-size:12.5px' }, '检查要几秒到几十秒（取决于模式）'))),
      result),
    h('div', { class: 'section-title' }, h('h2', {}, '已导入'), h('span', { class: 'sub' }, '可以在快速对战里选它们，也可以开赛季时当擂主加进去')),
    listEl);
  renderModes(); renderGuide(); renderList();
  return null;
}
