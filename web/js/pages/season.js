import { STATUS, go, modeName, on, stat, store, view } from '../core.js';
import { ago, api, confirmBox, fmtCost, fmtNum, h, highlight, timeOfDay, toast } from '../ui.js';
import { llmLabel, shortModel } from '../llm-ui.js';
import { openSeasonEdit } from './season-edit.js';

// 删除赛季（列表页和详情页共用）。成功返回 true。
const deletingHere = new Set(); // 本页自己删的，就不再弹"已被删除"的提示
export async function deleteSeasonFlow(sm) {
  const n = sm.gensDone;
  const ok = await confirmBox('删除这个赛季？', `「${sm.title}」${n ? `已经打了 ${n} 代，` : ''}它的比赛回放会一起删除，Opus 擂台里这个赛季的战绩也会消失。删除后找不回来。${n ? '想留下选手的代码，可以先在赛季页点「导出代码」。' : ''}`, { ok: '删除', danger: true });
  if (!ok) return false;
  deletingHere.add(sm.id);
  try {
    const r = await api(`/api/seasons/${sm.id}`, { method: 'DELETE' });
    store.seasons = store.seasons.filter((x) => x.id !== sm.id);
    toast(`已删除「${sm.title}」${r.replays ? `和 ${r.replays} 场回放` : ''}`, 'ok');
    return true;
  } catch (e) { deletingHere.delete(sm.id); toast(e.message, 'err'); return false; }
}

// 本代状态的标签
const ENTRY_CHIP = {
  writing: ['running', '正在写代码'], ready: ['done', '已就绪'], carried: ['stopped', '沿用上一代'],
  failed: ['failed', '代码有问题'], benched: ['failed', '本代缺席'],
};

// —— 赛季详情 ——
export const CROWN = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.5 7.5l5 4.2L12 4l4.5 7.7 5-4.2-2 10.5H4.5z"/><rect x="4.5" y="19.2" width="15" height="2.3" rx="1.1"/></svg>';
export function champPlate(sm) {
  const L = sm.leader;
  if (!L) return null;
  const done = sm.status === 'done', live = sm.status === 'running';
  return h('div', { class: `champ-plate${done ? ' beam' : live ? ' live' : ''}`, style: `--c:${L.color}` },
    h('div', { class: 'k' }, done ? h('span', { html: CROWN, style: 'display:flex' }) : null, done ? 'CHAMPION' : live ? 'LEADING' : 'LEADER'),
    h('div', { class: 'nm' }, L.name),
    h('div', { class: 'rec' }, h('b', {}, L.pts), '分 · ', `${L.w} 胜 ${L.d} 平 ${L.l} 负`));
}

export async function seasonPage(id) {
  view.className = 'wide';
  let s = await api(`/api/seasons/${id}`);
  let sel = null;
  const head = h('div', { class: 'season-head panel' });
  const genTabs = h('div', { class: 'gen-tabs' });
  const tableWrap = h('div', { style: 'padding:6px 8px 10px' });
  const chartWrap = h('div', { class: 'chart-wrap' });
  const matchesEl = h('div', { class: 'matches' });
  const codeEl = h('div', { class: 'code-list' });
  const logsEl = h('div', { class: 'logs' });
  const usageEl = h('div', { class: 'estimate', style: 'padding:0 18px 18px' });

  view.append(head, h('div', { class: 'season-grid' },
    h('div', { class: 'stack' },
      h('div', { class: 'panel' }, genTabs, tableWrap),
      h('div', { class: 'panel' }, h('div', { class: 'section-title', style: 'margin:16px 18px 0' }, h('h2', {}, '每代胜率走势')), chartWrap),
      h('div', { class: 'panel' }, h('div', { class: 'section-title', style: 'margin:16px 18px 0' }, h('h2', {}, '对战'), h('span', { class: 'sub' }, '点击观看回放')), matchesEl),
      h('div', { class: 'panel' }, h('div', { class: 'section-title', style: 'margin:16px 18px 0' }, h('h2', {}, '选手代码'), h('span', { class: 'sub' }, '思路 + 完整程序')), codeEl)),
    h('div', { class: 'stack', style: 'position:sticky;top:80px' },
      h('div', { class: 'panel' }, h('div', { class: 'section-title', style: 'margin:16px 18px 6px' }, h('h2', {}, '实况')), logsEl),
      h('div', { class: 'panel' }, h('div', { class: 'section-title', style: 'margin:16px 18px 10px' }, h('h2', {}, '本赛季用量')), usageEl))));

  const fighter = (fid) => s.fighters.find((f) => f.id === fid) || { name: fid, color: '#999' };
  const sub = (f) => h('div', { class: 'who-sub' }, f?.builtin ? '手写程序' : f?.llm ? llmLabel(f.llm) : '');

  function renderHead() {
    const sm = s.summary;
    const cur = sm.current || {};
    const pct = cur.total ? Math.round((cur.done / cur.total) * 100) : sm.status === 'done' ? 100 : 0;
    const actions = [];
    // 导出：每位 AI 选手最新一代能用的代码打成 zip（带说明和清单）
    if (s.gens.some((g) => s.fighters.some((f) => !f.builtin && g.entries?.[f.id]?.code))) {
      actions.push(h('a', { class: 'btn', href: `/api/seasons/${id}/export`, download: true, title: '每位 AI 选手最新一代的代码，打成 zip' }, '导出代码'));
    }
    actions.push(h('button', { class: 'btn', onclick: () => openSeasonEdit(s, (nsm) => { s.summary = nsm; refetch(true); }) }, '调整'));
    if (sm.status !== 'running' && sm.status !== 'queued') actions.push(h('button', { class: 'btn ghost', onclick: async () => { if (await deleteSeasonFlow(sm)) go('#/seasons'); } }, '删除'));
    if (sm.status === 'running') actions.push(h('button', { class: 'btn danger', onclick: async () => { try { await api(`/api/seasons/${id}/stop`, { method: 'POST' }); } catch (e) { toast(e.message, 'err'); } } }, '停止'));
    if (['stopped', 'interrupted', 'failed'].includes(sm.status)) actions.push(h('button', { class: 'btn primary', onclick: async () => { try { await api(`/api/seasons/${id}/resume`, { method: 'POST' }); } catch (e) { toast(e.message, 'err'); } } }, '继续赛季'));
    head.replaceChildren(
      h('div', {},
        h('h1', {}, s.title, h('span', { class: `chip ${sm.status}` }, STATUS[sm.status] || sm.status)),
        h('div', { class: 'meta' }, h('span', {}, modeName(s.mode)), h('span', {}, `${s.config.generations} 代 · 每对 ${s.config.rounds} 局 · 候选 ${s.config.candidates}`), s.config.engine ? h('span', {}, '附裁判源码') : null, s.config.scout ? h('span', {}, '情报互通') : null, s.config.elitism ? h('span', {}, '精英保留') : null, h('span', {}, ago(s.createdAt))),
        h('div', { class: 'phase' },
          h('div', { class: 'txt' }, h('span', {}, cur.phase || ''), h('span', {}, cur.total ? `${cur.done}/${cur.total}` : '')),
          h('div', { class: 'progress' }, h('i', { style: `width:${pct}%` }))),
        sm.error ? h('div', { style: 'color:var(--red);margin-top:8px;font-size:13px' }, sm.error) : null,
        outNote()),
      h('div', { class: 'head-side' }, champPlate(sm), actions.length ? h('div', { class: 'row' }, actions) : null));
  }

  // 被踢出的选手：名字划掉列在标题下面
  function outNote() {
    const out = s.fighters.filter((f) => f.out);
    return out.length ? h('div', { class: 'faint', style: 'margin-top:8px;font-size:12.5px' }, '已踢出：', out.map((f) => h('span', { class: 'fchip out' }, h('i', { class: 'swatch', style: `background:${f.color}` }), f.name))) : null;
  }

  // 本代没上场的：模型请求失败缺席的 + 被踢出的
  function absentNote(g) {
    const benched = s.fighters.filter((f) => g.entries?.[f.id]?.status === 'benched');
    if (!benched.length) return null;
    return h('div', { class: 'absent-note' }, h('b', {}, '本代缺席'), benched.map((f) => h('div', {}, h('span', { class: 'who', style: `color:${f.color}` }, h('i', { class: 'swatch', style: `background:${f.color}` }), f.name), h('span', { class: 'faint' }, g.entries[f.id].error || '模型请求失败'))));
  }

  function renderTabs() {
    if (sel === null || sel >= s.gens.length) sel = Math.max(0, s.gens.length - 1);
    genTabs.replaceChildren(h('span', { class: 'faint', style: 'align-self:center;margin-right:6px;font-size:13px' }, '第'), ...s.gens.map((g, k) => h('button', { class: `${k === sel ? 'on' : ''}${g.standings?.length ? '' : ' live'}`, onclick: () => { sel = k; renderGen(); } }, k + 1)), h('span', { class: 'faint', style: 'align-self:center;margin-left:4px;font-size:13px' }, '代'));
  }

  function renderGen() {
    renderTabs();
    const g = s.gens[sel];
    if (!g) {
      tableWrap.replaceChildren(h('div', { class: 'empty' }, '选手们正在准备…'));
      matchesEl.replaceChildren(); codeEl.replaceChildren();
      return;
    }
    // 积分榜（还没打完时显示写代码状态）
    if (g.standings?.length) {
      tableWrap.replaceChildren(h('table', { class: 'standings' },
        h('tr', {}, ['', '选手', '胜', '平', '负', '积分', '代码'].map((t) => h('th', {}, t))),
        g.standings.map((r, k) => h('tr', { class: k === 0 ? 'lead' : '' },
          h('td', { class: `rank${k < 3 ? ` r${k + 1}` : ''}` }, k < 3 ? h('span', { class: 'medal' }, k + 1) : k + 1),
          h('td', {}, h('div', { class: 'who', style: `color:${fighter(r.id).color || r.color}` }, h('i', { class: 'swatch', style: `background:${fighter(r.id).color || r.color};color:${fighter(r.id).color || r.color}` }), fighter(r.id).name || r.name), sub(fighter(r.id))),
          h('td', {}, r.w), h('td', {}, r.d), h('td', {}, r.l),
          h('td', { class: 'pts' }, r.pts),
          h('td', { class: 'faint' }, entryLabel(g.entries[r.id]))))), absentNote(g) || '');
    } else {
      tableWrap.replaceChildren(h('table', { class: 'standings' },
        h('tr', {}, ['选手', '状态', '代码'].map((t) => h('th', {}, t))),
        s.fighters.filter((f) => g.entries?.[f.id] || !f.out).map((f) => {
          const e = g.entries?.[f.id];
          const chip = e?.status === 'writing' && !['running', 'queued'].includes(s.summary.status) ? ['stopped', '没写完（赛季已停）'] : ENTRY_CHIP[e?.status];
          return h('tr', {}, h('td', {}, h('div', { class: 'who', style: `color:${f.color}` }, h('i', { class: 'swatch', style: `background:${f.color};color:${f.color}` }), f.name), sub(f)),
            h('td', {}, chip ? h('span', { class: `chip ${chip[0]}`, title: e.error || '' }, chip[1]) : f.out ? h('span', { class: 'chip failed' }, '已踢出') : '—'),
            h('td', { class: 'faint' }, entryLabel(e)));
        })), absentNote(g) || '');
    }
    // 对战
    const ms = [...(g.matches || [])];
    matchesEl.replaceChildren(...(ms.length ? ms.map((m) => {
      const A = fighter(m.a), B = fighter(m.b);
      const cls = (fid) => (!m.winner ? '' : m.winner === fid ? ' win' : ' lose');
      return h('div', { class: 'match-card spot', onclick: () => go(`#/watch/${m.replayId}?season=${s.id}`) },
        h('div', { class: 'vs' },
          h('div', { class: `side${cls(A.id)}`, style: `color:${A.color}` }, h('i', { class: 'swatch', style: `background:${A.color}` }), h('span', {}, A.name)),
          h('div', { class: 'score' }, m.scores.join(' : ')),
          h('div', { class: `side r${cls(B.id)}`, style: `color:${B.color}` }, h('span', {}, B.name), h('i', { class: 'swatch', style: `background:${B.color}` }))),
        h('div', { class: 'foot' }, h('span', {}, !m.winner ? '平局' : `${fighter(m.winner).name} 胜`), h('span', {}, { ko: '击败', timeout: '判定', draw: '平局' }[m.reason] || '')));
    }) : [h('div', { class: 'faint', style: 'padding:6px 2px' }, '这一代还没开打')]));
    // 代码
    codeEl.replaceChildren(...s.fighters.map((f) => {
      const e = g.entries?.[f.id];
      if (!e) return null;
      const pre = h('pre', { class: 'code' });
      const det = h('details', { class: 'code-item' },
        h('summary', {}, h('div', { class: 'who', style: `color:${f.color}` }, h('i', { class: 'swatch', style: `background:${f.color}` }), f.name),
          h('span', { class: 'faint', style: 'font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, (e.notes || '').split('\n')[0]),
          h('span', { class: 'faint', style: 'font-size:12px' }, entryLabel(e))),
        e.notes ? h('div', { class: 'notes' }, e.notes) : null,
        e.error ? h('div', { class: 'err' }, `问题：${e.error}`) : null,
        e.candidates?.length > 1 ? h('div', { class: 'notes faint' }, `内部选拔：${e.candidates.map((c) => `${c.incumbent ? '上一代' : `#${c.k + 1}`}${c.chosen ? '（入选）' : ''} ${c.ok ? `${c.score?.toFixed?.(1) ?? '-'} 分` : '未通过'}`).join('；')}`) : null,
        !f.builtin && e.code ? h('div', { class: 'row', style: 'padding:0 16px 12px;gap:8px' },
          h('button', { class: 'btn small', onclick: () => go(`#/quick?mode=${s.mode}&a=${encodeURIComponent(`season:${s.id}:${sel}:${f.id}`)}&b=builtin:opus`) }, '拉去挑战 Opus 5.5'),
          h('a', { class: 'btn small ghost', href: `/api/seasons/${s.id}/code/${f.id}?gen=${sel + 1}`, download: true, title: '这一代的代码，开头带说明注释' }, '下载 .js')) : null,
        pre);
      det.addEventListener('toggle', () => { if (det.open && !pre.dataset.done && e.code) { pre.innerHTML = highlight(e.code); pre.dataset.done = 1; } });
      return det;
    }));
  }

  function entryLabel(e) {
    if (!e) return '';
    if (e.status === 'writing') return ['running', 'queued'].includes(s.summary.status) ? '写代码中…' : '';
    if (e.status === 'benched') return '缺席';
    return e.lines ? `${e.lines} 行` : e.code ? `${e.code.split('\n').length} 行` : '';
  }

  function renderChart() {
    const done = s.gens.filter((g) => g.standings?.length);
    if (!done.length) { chartWrap.replaceChildren(h('div', { class: 'faint', style: 'padding:20px 4px' }, '第一代打完后显示')); return; }
    const Wd = 640, Ht = 220, L = 38, R = 14, T = 14, B = 28;
    const xs = (k) => L + (done.length === 1 ? (Wd - L - R) / 2 : (k * (Wd - L - R)) / (done.length - 1));
    const ys = (v) => T + (1 - v) * (Ht - T - B);
    let svg = `<svg viewBox="0 0 ${Wd} ${Ht}" preserveAspectRatio="none">`;
    for (const v of [0, 0.25, 0.5, 0.75, 1]) svg += `<line x1="${L}" x2="${Wd - R}" y1="${ys(v)}" y2="${ys(v)}" stroke="rgba(130,160,255,${v === 0.5 ? 0.22 : 0.09})" stroke-dasharray="${v === 0.5 ? '4 4' : ''}"/><text x="${L - 8}" y="${ys(v) + 4}" fill="#66718f" font-size="11" text-anchor="end">${Math.round(v * 100)}%</text>`;
    done.forEach((g, k) => { svg += `<text x="${xs(k)}" y="${Ht - 8}" fill="#66718f" font-size="11" text-anchor="middle">${g.index + 1}</text>`; });
    for (const f of s.fighters) {
      const pts = done.map((g, k) => {
        const r = g.standings.find((x) => x.id === f.id);
        const n = r ? r.w + r.d + r.l : 0;
        return n ? [xs(k), ys((r.w + r.d * 0.5) / n)] : null;
      }).filter(Boolean);
      if (!pts.length) continue;
      svg += `<polyline fill="none" stroke="${f.color}" stroke-width="2.5" stroke-linejoin="round" stroke-dasharray="${f.builtin ? '5 4' : ''}" points="${pts.map((p) => p.join(',')).join(' ')}" style="filter:drop-shadow(0 0 4px ${f.color})"/>`;
      for (const [x, y] of pts) svg += `<circle cx="${x}" cy="${y}" r="3.5" fill="${f.color}"/>`;
    }
    svg += '</svg>';
    const legend = h('div', { class: 'row', style: 'flex-wrap:wrap;gap:12px;font-size:12.5px;padding:2px 4px 0' }, s.fighters.map((f) => h('span', { class: 'row', style: 'gap:6px' }, h('i', { class: 'swatch', style: `background:${f.color};color:${f.color}` }), f.name)));
    chartWrap.replaceChildren(h('div', { html: svg }), legend);
  }

  function renderLogs() {
    logsEl.replaceChildren(...s.log.slice(-400).map(logLine));
    logsEl.scrollTop = logsEl.scrollHeight;
  }
  function logLine(l) {
    return h('div', { class: `log ${l.kind}` }, h('span', { class: 't' }, timeOfDay(l.time)), h('span', { class: 'm' }, l.text));
  }
  function renderUsage() {
    const u = s.summary.usage || s.usage;
    const by = s.usageBy || {};
    usageEl.replaceChildren(stat('调用', `${u.calls} 次`), stat('花费', fmtCost(u.cost)), stat('输入', `${fmtNum(u.prompt)} tok`), stat('输出', `${fmtNum(u.completion)} tok`),
      Object.keys(by).length ? h('div', { class: 'usage-by' }, s.fighters.filter((f) => by[f.id]).map((f) => h('div', { class: 'row' },
        h('span', { class: 'who', style: `color:${f.color}` }, h('i', { class: 'swatch', style: `background:${f.color}` }), f.name),
        h('span', { class: 'faint grow', style: 'font-size:12px' }, f.llm ? shortModel(f.llm.model) : ''),
        h('span', { class: 'num' }, fmtCost(by[f.id].cost))))) : null);
  }

  const renderAll = () => { renderHead(); renderGen(); renderChart(); renderUsage(); };
  renderAll(); renderLogs();

  let pending = null;
  function refetch(now = false) {
    if (pending && !now) return;
    clearTimeout(pending);
    pending = setTimeout(async () => {
      pending = null;
      try {
        const keepSel = sel === s.gens.length - 1 ? null : sel;
        s = await api(`/api/seasons/${id}`);
        sel = keepSel;
        renderAll();
      } catch {}
    }, now ? 0 : 1200);
  }
  const off1 = on('season', (sm) => { if (sm.id !== id) return; s.summary = sm; renderHead(); renderUsage(); refetch(); });
  const off2 = on('log', (l) => {
    if (l.id !== id) return;
    const atBottom = logsEl.scrollHeight - logsEl.scrollTop - logsEl.clientHeight < 40;
    logsEl.append(logLine(l));
    if (atBottom) logsEl.scrollTop = logsEl.scrollHeight;
  });
  const off3 = on('season-deleted', (d) => { if (d.id === id && !deletingHere.has(id)) { toast('这个赛季已被删除'); go('#/seasons'); } });
  return () => { off1(); off2(); off3(); clearTimeout(pending); };
}
