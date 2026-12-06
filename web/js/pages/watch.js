import { Player } from '../player.js';
import { api, h, toast } from '../ui.js';
import { go, loadReplay, modeName, view } from '../core.js';

// —— 观战 ——
export async function watchPage(rid, q) {
  view.className = 'wide';
  const r = await loadReplay(rid);
  const stageHost = h('div');
  const seasonId = q.get('season');
  const res = r.result;
  const ps = r.players;
  const info = h('div', { class: 'panel info-list' },
    h('div', { class: 'k' }, modeName(r.mode)),
    h('div', { class: 'vs-card' }, ps.map((p, k) => h('div', { class: `who${res.winner === k ? ' win' : ''}`, style: `color:${p.color}` },
      h('span', { class: 'row', style: 'gap:8px' }, h('i', { class: 'swatch', style: `background:${p.color}` }), p.name),
      h('span', { class: 'slot' }, res.winner === k ? 'WINNER' : res.places ? `第 ${res.places[k]} 名` : `P${k + 1}`)))),
    h('dl', { class: 'kv' },
      h('dt', {}, '结果'), h('dd', {}, res.winner === -1 ? '平局' : `${ps[res.winner].name} 胜`),
      h('dt', {}, '比分/成绩'), h('dd', {}, res.scores.join(' : ')),
      h('dt', {}, '时长'), h('dd', {}, `${res.ticks} tick（${(res.ticks / r.tickRate).toFixed(1)} 秒）`),
      h('dt', {}, '地图种子'), h('dd', { class: 'mono' }, r.seed)),
    r.botReports.map((b, k) => (b.compileError || b.errors || b.timeouts) ? h('div', { style: 'font-size:12.5px;color:#ffb3b3' }, `${ps[k].name}：${b.compileError ? `代码无法加载：${b.compileError}` : `报错 ${b.errors} 次、超时 ${b.timeouts} 次${b.errorSamples[0] ? `，例：${b.errorSamples[0].msg}` : ''}`}`) : null),
    r.botReports.some((b) => b.logs?.length) ? h('details', {}, h('summary', { class: 'faint', style: 'cursor:pointer;font-size:12.5px' }, '程序里的 console.log'), h('pre', { class: 'code', style: 'max-height:200px;border-radius:8px' }, r.botReports.map((b, k) => b.logs.map((l) => `[${ps[k].name}] ${l}`).join('\n')).join('\n'))) : null,
    h('div', { class: 'row', style: 'flex-wrap:wrap' },
      r.human != null ? h('button', { class: 'btn small primary', onclick: () => go(`#/play?mode=${r.mode}&opp=${encodeURIComponent(ps[1 - r.human].ref)}&side=${r.human}`) }, '再挑战一次') : null,
      r.human == null && ps.every((p) => p.ref) ? h('button', { class: 'btn small', onclick: async (e) => {
        e.target.disabled = true;
        try { const m = await api('/api/match', { method: 'POST', body: { mode: r.mode, a: ps[0].ref, b: ps[1].ref } }); go(`#/watch/${m.replayId}`); } catch (err) { toast(err.message, 'err'); e.target.disabled = false; }
      } }, '换张地图再打一局') : null,
      r.human == null && ps.every((p) => p.ref) ? h('button', { class: 'btn small ghost', onclick: () => go(`#/quick?mode=${r.mode}&a=${encodeURIComponent(ps[1].ref)}&b=${encodeURIComponent(ps[0].ref)}`) }, '交换位置') : null,
      seasonId ? h('a', { class: 'btn small ghost', href: `#/season/${seasonId}` }, '← 回到赛季') : null),
    h('div', { class: 'faint', style: 'font-size:12px' }, '空格 播放/暂停，← → 快退/快进 5 秒'));
  view.append(h('div', { class: 'watch-grid' }, stageHost, info));
  const p = new Player(stageHost, r, { autoplay: true, speed: ['cycles', 'bomb', 'planets'].includes(r.mode) ? 2 : 1 });
  return () => p.destroy();
}
