// 对局页：地图回放 + 时间轴、积分榜、编年史 / 城主 / 书信 / 统计，终局，以及真人席位的王座厅。
import { h, s, api, toast, icon, shield, modal, fmtCost, fmtNum, fmtMs, ago, BASE } from './ui.js';
import { renderMap } from './map.js';
import { bus, meta, statusBadge, VICTORY_ICON, victoryName } from './app.js';

const TREATY_TXT = { pact: '通商条约', peace: '互不侵犯条约', alliance: '同盟' };
const KIND_ICON = {
  battle: 'battle', capture: 'battle', fall: 'fall', betray: 'seal', mutiny: 'revolt', revolt: 'revolt', academy: 'academy',
  dragon: 'dragon', wonder: 'wonder', treaty: 'treaty', trade: 'trade', claim: 'claim', build: 'build', festival: 'festival',
  ruins: 'ruins-found', event: 'event', famine: 'famine', migrants: 'migrants', crusade: 'crown',
  gate: 'gate', ascend: 'gate', council: 'council', renown: 'renown', hall: 'renown', victory: 'crown', motion: 'council', aid: 'treaty', duel: 'battle', tourney: 'crown', faith: 'bless',
};
const SPELL_ICON = { bless: 'bless', scry: 'scry', ward: 'ward', blight: 'blight', storm: 'storm', dispel: 'dispel', gild: 'coin', quake: 'fall', bind: 'bind' };
const BIG = new Set(['fall', 'dragon', 'wonder', 'capture', 'betray', 'gate', 'hall', 'council', 'victory', 'motion', 'duel', 'tourney']);
const METRICS = [['score', '总分'], ['pop', '人口'], ['regions', '地块'], ['prestige', '声望'], ['gold', '金币'], ['troops', '兵力'], ['mana', '法力'], ['stability', '民心']];
const LEGEND = ['capital', 'farm', 'river', 'hills', 'forest', 'hub', 'spring', 'ruins', 'lair', 'dragon'];
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const r1 = (x) => Math.round(x * 10) / 10;

export async function gamePage(view, id) {
  const M = await meta();
  const T = M.tables;
  const HL = await import(BASE + '/engine/headlines.js');
  // 本年头条：按年缓存（局面推进时只会追加新的年份）
  const headCache = [];
  const headsOf = (i) => {
    if (i < 1 || !g.years[i - 1]) return [];
    if (headCache[i]) return headCache[i];
    const prevScores = i > 1 ? g.years[i - 2].record.scores : Object.fromEntries(Object.entries(g.snapshots[0]?.cities || {}).map(([k, v]) => [k, v.score]));
    const snap = g.snapshots[i];
    const alive = snap ? Object.keys(snap.cities).filter((k) => snap.cities[k].alive) : null;
    const skip = new Set(headsOf(i - 1).map((x) => x.text));
    headCache[i] = HL.headlines(g.years[i - 1].record, { prevScores, nm: (x) => city(x)?.name || x, alive, skip });
    return headCache[i];
  };
  const keyYear = (i) => (headsOf(i)[0]?.weight || 0) >= HL.KEY_WEIGHT;
  // 热座：几位真人轮流用这台电脑时，记住此刻是哪位真人城主坐在屏幕前（只存在这个标签页里）
  const viewerKey = `cs.as.${id}`;
  let viewer = null;
  try { viewer = sessionStorage.getItem(viewerKey) || null; } catch {}
  const gameUrl = () => `/api/games/${id}${viewer ? `?as=${viewer}` : ''}`;
  let g = await api(gameUrl());
  const humans = () => g.humans || (g.human ? [g.human] : []);
  const hotSeat = () => humans().length > 1;
  let sel = g.snapshots.length - 1;
  let tab = 'chron';
  let metric = 'score';
  let playing = null;
  let human = null;
  let throneKey = null;
  const openLords = new Set();
  const cooling = {}; // 接入 id -> { name, until }：接入方限流时的冷却

  const seatOf = (cid) => g.config.seats[g.state.ids.indexOf(cid)];
  const city = (cid) => {
    const seat = M.seats.find((x) => x.id === cid) || {};
    return { ...seat, name: g.state.cities[cid]?.name || seat.name };
  };
  const isLive = () => g.status === 'running' || g.status === 'waiting';
  const regionName = (rid) => {
    const r = g.state.regions[rid];
    return r ? `${r.name}` : rid;
  };
  const who = (cid) => {
    const st = seatOf(cid);
    if (!st) return '';
    if (st.kind === 'human') return st.name || st.label || '亲自执政';
    return st.kind === 'llm' ? String(st.label).split('/').pop() : st.label;
  };

  // —— 骨架 ——
  const page = h('div', { class: 'page' });
  view.append(page);
  const head = h('div', { class: 'ghead' });
  const finaleBox = h('div');
  const throneBox = h('div');
  const seatBar = h('div');
  const throneForm = h('div');
  throneBox.append(seatBar, throneForm);
  const mapBox = h('div', { class: 'mapwrap' });
  const banner = h('div', { class: 'map-banner' });
  const legend = h('div', { class: 'legend' }, LEGEND.map((t) => h('span', {}, icon(t), T.TERRAIN[t].name)));
  const timeline = h('div', { class: 'panel timeline' });
  const board = h('div', { class: 'panel board' });
  const tabsEl = h('div', { class: 'tabs' });
  const tabBody = h('div', { class: 'tabbody' });
  page.append(head, finaleBox, throneBox, h('div', { class: 'ggrid' },
    h('div', { class: 'gleft' }, h('div', { class: 'panel mapcard' }, mapBox, legend), timeline),
    h('div', { class: 'gright' }, board, h('div', { class: 'panel' }, tabsEl, tabBody)),
  ));

  const tip = document.getElementById('tip');
  const mapR = renderMap(g.map, { onHover });
  mapBox.append(mapR.el, ...(mapR.overlay ? [mapR.overlay] : []), banner);

  function onHover(rid, e) {
    if (!rid) { tip.hidden = true; return; }
    const snap = g.snapshots[sel];
    const r = mapR.regions[rid];
    const type = snap.types[rid];
    const t = T.TERRAIN[type];
    const owner = snap.owners[rid];
    const yields = [['food', '粮'], ['gold', '金'], ['mana', '法力'], ['prestige', '声望']].filter(([k]) => t[k]).map(([k, n]) => `${n} +${t[k]}`).join(' · ');
    const lines = [h('div', {}, h('b', {}, r.name), h('span', { class: 'dim' }, `  ${rid} · ${t.name}`))];
    if (yields) lines.push(h('div', { class: 'muted' }, `每年 ${yields}${t.housing ? ` · 住房 ${t.housing}` : ''}`));
    if (t.monster && !owner) lines.push(h('div', { style: 'color:#f3a797' }, `魔物盘踞：守军战力 ${t.monster}`));
    if (type === 'ruins' && !owner) lines.push(h('div', { class: 'muted' }, '首个占领者能挖到一笔宝藏'));
    if (type === 'hub') lines.push(h('div', { class: 'muted' }, '商路：每条通商条约额外 +1 金'));
    if (type === 'forest') lines.push(h('div', { class: 'muted' }, '密林：守军 ×1.3'));
    if (owner) lines.push(h('div', { style: `color:${city(owner).color}` }, `属于${city(owner).name}${r.home && r.home !== owner && type === 'capital' ? `（原${city(r.home).name}首都）` : ''}`));
    else if (!t.monster) lines.push(h('div', { class: 'dim' }, '无主之地'));
    tip.replaceChildren(...lines);
    tip.hidden = false;
    const x = Math.min(e.clientX + 16, window.innerWidth - 300);
    tip.style.left = `${x}px`;
    tip.style.top = `${e.clientY + 16}px`;
  }

  // 港口与海上商路（和 engine/state.js 的算法一致）：两城都有港、彼此通商、都没被制裁
  function seaOf(snap, i) {
    const alive = (x) => snap.cities[x]?.alive !== false;
    const harbors = g.state.ids.filter((x) => alive(x) && snap.cities[x]?.buildings?.includes('harbor'));
    const banned = new Set((snap.edicts || []).filter((e) => e.type === 'sanction' && e.until >= i + 1 && (e.from ?? 0) <= i + 1).map((e) => e.target));
    const seaRoutes = (snap.treaties || []).filter((t) => t.type === 'pact' && harbors.includes(t.a) && harbors.includes(t.b) && !banned.has(t.a) && !banned.has(t.b)).map((t) => [t.a, t.b]);
    return { harbors, seaRoutes };
  }

  function frameOf(i) {
    const snap = g.snapshots[i];
    const prev = g.snapshots[i - 1];
    const rec = i > 0 ? g.years[i - 1]?.record : null;
    const cities = {};
    for (const cid of g.state.ids) cities[cid] = { ...city(cid), alive: snap.cities[cid]?.alive !== false };
    const spells = (rec?.chronicle || []).filter((e) => e.kind === 'spell' && e.spell && !e.failed).map((e) => ({ spell: e.spell, target: e.target, blocked: e.blocked }));
    return {
      owners: snap.owners, types: snap.types, cities,
      battles: rec?.battles || [],
      dragonfire: (rec?.chronicle || []).filter((e) => e.kind === 'dragon' && e.burn).map((e) => ({ from: e.from, target: e.target, blocked: !!e.blocked })),
      spells,
      warded: spells.filter((x) => x.spell === 'ward').map((x) => x.target),
      newRegions: prev ? Object.keys(snap.owners).filter((r) => snap.owners[r] && snap.owners[r] !== prev.owners[r]) : [],
      ...seaOf(snap, i),
    };
  }

  // —— 文字里的城名上色 ——
  function rich(text) {
    const names = g.state.ids.map((cid) => city(cid));
    const re = new RegExp(`(${names.map((c) => reEsc(c.name)).join('|')})`, 'g');
    return String(text).split(re).map((part) => {
      const c = names.find((x) => x.name === part);
      return c ? h('span', { class: 'cname', style: `color:${c.color}` }, part) : part;
    });
  }
  const cname = (cid) => (cid === 'all' ? h('span', { class: 'cname' }, '全体城邦') : h('span', { class: 'cname', style: `color:${city(cid).color}` }, city(cid).name));

  // —— 头部 ——
  function drawHead() {
    const over = g.state.over;
    const u = g.usage.total;
    const btns = [];
    const budgetHit = g.config.budget != null && u.cost >= g.config.budget;
    const paused = g.status === 'paused';
    if (isLive()) btns.push(h('button', { class: 'btn danger sm', onclick: () => confirmBox('停止这局？', '正在进行的模型调用会被取消。之后可以从当前年份继续。', '停止', async () => { await api(`/api/games/${id}/stop`, { method: 'POST' }); toast('已停止'); }) }, icon('pause', 'sm'), '停止'));
    else if (!over) {
      btns.push(h('button', { class: 'btn gold sm', onclick: () => (budgetHit ? raiseBudget() : resume()) }, icon('play', 'sm'), (paused ? '现在就' : '') + '从第 ' + g.state.year + ' 年继续'));
      if (g.config.seats.some((x) => x.kind === 'llm')) btns.push(h('button', { class: 'btn ghost sm', title: '给模型席位换接入或换模型，再从当前年份继续（比如某个接入余额不足）', onclick: changeModels }, '换模型继续'));
      if (paused) btns.push(h('button', { class: 'btn ghost sm', title: '取消自动续跑，停在这里', onclick: async () => { try { await api(`/api/games/${id}/stop`, { method: 'POST' }); toast('已取消自动续跑'); reload(); } catch (e) { toast(e.message, 'bad'); } } }, '取消自动续跑'));
    }
    if (!isLive()) btns.push(h('button', { class: 'btn ghost sm', onclick: () => confirmBox('删除这局？', '存档会被删掉，无法恢复。', '删除', async () => { await api(`/api/games/${id}`, { method: 'DELETE' }); location.hash = '#/games'; }) }, '删除'));
    const vics = (g.state.victories || T.VICTORY_ORDER).map((v) => h('span', { class: 'chip', title: `${T.VICTORIES[v].name}：${T.VICTORIES[v].desc}`, style: 'padding:0 7px' }, icon(VICTORY_ICON[v], 'sm')));
    const CH = ['rookie', 'veteran', 'haiku', 'sonnet', 'opus'], CHN = { rookie: '新兵', veteran: '老兵', haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus' };
    const champList = () => g.state.ids.map((x) => { const c = g.state.cities[x]; const k = CH[Math.min(4, CH.indexOf(g.state.champs?.[x] || 'veteran') + (c.buildings.includes('workshop') ? 1 : 0))]; return `${c.name}：${CHN[k]}${c.buildings.includes('workshop') ? '（工坊）' : ''}`; }).join('\n');
    const scn = g.config.scenario ? (M.scenarios || []).find((x) => x.id === g.config.scenario) : null;
    head.replaceChildren(
      h('div', { class: 'yr' }, over ? '终局' : `第 ${g.state.year} 年`, h('small', {}, g.config.endless ? '无尽模式' : `共 ${g.config.years} 年`)),
      statusBadge({ status: g.status, live: g.live, year: g.state.year }),
      h('div', { class: 'meta' },
        g.state.duel ? h('span', { class: 'chip', title: `决斗裁决：两城交战前各派冠军在试炼场决斗，胜方战力 ×1.3\n${champList()}` }, '决斗裁决') : null,
        g.state.era ? h('span', { class: 'chip gold', title: `群雄纪元：每 4 年（第 3、7、11… 年）举办试炼大会，冠军循环对决，前三名得金币和声望；建工坊冠军升一档\n${champList()}` }, '群雄纪元') : null,
        g.state.law && g.state.law !== 'none' && T.ERA_LAWS?.[g.state.law] ? h('span', { class: 'chip arcane', title: `纪元法则 · ${T.ERA_LAWS[g.state.law].name}：${T.ERA_LAWS[g.state.law].desc}` }, `法则 · ${T.ERA_LAWS[g.state.law].name}`) : null,
        scn ? h('span', { class: 'chip gold', title: `${scn.intro}\n目标：${scn.goalText}` }, `剧本 · ${scn.name}`) : null,
        g.series ? h('a', { class: 'chip gold', href: `#/s/${g.series.id}`, title: '这局属于一个轮换座位系列赛，点这里看系列榜' }, `系列赛 · 第 ${g.series.round} 轮第 ${g.series.rotation + 1} 局`) : null,
        h('span', { class: 'chip', title: '同一个种子 = 同一张地图、同一副事件牌' }, icon('dice', 'sm'), g.config.seed),
        g.config.seats.some((x) => x.kind === 'llm') ? h('span', { class: 'chip', title: '所有模型席位相同' }, `温度 ${g.config.temperature} · 输出上限 ${g.config.maxTokens}`) : null,
        vics.length ? h('span', { class: 'row', style: 'gap:3px', title: '本局启用的霸业' }, ...vics) : null,
        g.config.budget != null ? h('span', { class: `chip${budgetHit ? ' blood' : ''}`, title: '花到上限时对局自动暂停' }, `上限 ${fmtCost(g.config.budget)}`) : null,
        g.estimate?.calls ? h('span', { class: 'chip gold', title: g.config.endless ? `实际花费 / 按 ${g.estimate.years} 年估的花费` : '实际花费 / 开局前的预估' }, `${fmtCost(u.cost)} / 预估 ${fmtCost(g.estimate.cost)}`) : null,
        g.estimate?.calls ? h('span', { class: 'chip', title: '模型调用：成功 / 预计' }, `调用 ${u.calls} / ${g.estimate.calls}${u.fails ? ` · 失败 ${u.fails}` : ''}`) : null,
        ...limitedChips(),
        g.fog ? h('span', { class: 'chip arcane', title: hotSeat() ? '热座：只揭开此刻入座的那位真人城主的底牌，别家库存只显示区间，思路、指令和私信都看不到' : '你在局中：对局结束前，别家的库存只显示区间，思路、指令和私信都看不到' }, hotSeat() ? (g.human ? `迷雾中 · ${city(g.human).name}视角` : '迷雾中 · 无人入座') : '迷雾中') : null,
      ),
      h('span', { class: 'spacer' }),
      ...btns,
    );
    if (g.error) head.append(h('div', { class: 'errline', style: 'flex-basis:100%' }, `${g.status === 'paused' ? '' : '出错：'}${g.error}${g.status === 'paused' && g.autoResumeAt ? `（约 ${Math.max(1, Math.ceil((g.autoResumeAt - Date.now()) / 60000))} 分钟后）` : ''}`));
  }

  async function resume(body) {
    try { await api(`/api/games/${id}/resume`, { method: 'POST', body: body || {} }); toast('对局继续'); reload(); } catch (e) { toast(e.message, 'bad'); }
  }
  // 续跑前给模型席位换接入 / 换模型
  function changeModels() {
    const usable = (M.providers || []).filter((p) => p.usable);
    modal('换模型继续', (body, close) => {
      const picks = {};
      const rows = g.config.seats.map((seat, i) => {
        if (seat.kind !== 'llm') return null;
        const cid = g.state.ids[i];
        const pick = (picks[cid] = { provider: seat.provider, model: seat.model });
        const listId = `cm-models-${cid}`;
        const dl = h('datalist', { id: listId });
        const fill = () => { dl.replaceChildren(); api(`/api/providers/${pick.provider}/models`).then((d) => dl.append(...(d.models || []).map((x) => h('option', { value: x })))).catch(() => {}); };
        const inp = h('input', { value: seat.model || '', list: listId, placeholder: '模型名', style: 'flex:1;min-width:160px', oninput: (e) => { pick.model = e.target.value.trim(); } });
        const sel = h('select', { onchange: (e) => { pick.provider = e.target.value; pick.model = usable.find((p) => p.id === pick.provider)?.model || ''; inp.value = pick.model; fill(); } },
          usable.map((p) => h('option', { value: p.id, selected: p.id === seat.provider }, p.name)));
        fill();
        return h('div', { class: 'row', style: 'margin-bottom:8px;gap:8px' }, h('span', { class: 'cname', style: `color:${city(cid).color};min-width:4em` }, city(cid).name), sel, inp, dl);
      }).filter(Boolean);
      body.append(
        h('p', { class: 'muted', style: 'margin:4px 0 12px;line-height:1.7' }, '改完点继续，从第 ' + g.state.year + ' 年接着打。换了模型的城主从这一年开始由新模型执政。'),
        ...rows,
        h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'spacer' }),
          h('button', { class: 'btn ghost', onclick: close }, '算了'),
          h('button', { class: 'btn gold', onclick: async () => { close(); await resume({ seats: picks }); } }, '继续')));
    });
  }
  function raiseBudget() {
    modal('调高花费上限', (body, close) => {
      const cur = g.usage.total.cost;
      const inp = h('input', { type: 'number', step: 0.1, min: 0, value: String(Math.ceil((Math.max(cur, g.config.budget || 0) + 0.3) * 10) / 10), style: 'width:120px' });
      body.append(
        h('p', { class: 'muted', style: 'margin:4px 0 12px;line-height:1.7' }, `这局已经花了 ${fmtCost(cur)}，到了上限 ${fmtCost(g.config.budget)}。${g.config.endless ? '无尽模式没有年数上限，' : ''}设一个新的上限再继续（留空 = 不限）。`),
        h('div', { class: 'row' }, '新上限（美元）', inp, h('span', { class: 'spacer' }),
          h('button', { class: 'btn ghost', onclick: close }, '算了'),
          h('button', { class: 'btn gold', onclick: async () => { close(); await resume({ budget: inp.value }); } }, '继续')));
    });
  }

  function coolingOf(pid) {
    const c = cooling[pid];
    return c && c.until > Date.now() ? c : null;
  }
  function limitedChips() {
    if (!isLive()) return [];
    const used = new Set(g.config.seats.filter((x) => x.kind === 'llm').map((x) => x.provider));
    return [...used].map((pid) => coolingOf(pid)).filter(Boolean).map((c) =>
      h('span', { class: 'chip blood', title: '接入方返回 429，模型调用在排队等冷却，结束后自动继续' }, `${c.name} 被限流 · 约 ${Math.ceil((c.until - Date.now()) / 1000)} 秒后重试`));
  }

  function confirmBox(title, text, okLabel, fn) {
    modal(title, (body, close) => {
      body.append(h('p', { class: 'muted', style: 'margin:4px 0 18px' }, text), h('div', { class: 'row' }, h('span', { class: 'spacer' }),
        h('button', { class: 'btn ghost', onclick: close }, '算了'),
        h('button', { class: 'btn danger', onclick: async () => { try { await fn(); close(); } catch (e) { toast(e.message, 'bad'); } } }, okLabel)));
    });
  }

  // —— 终局 ——
  function drawFinale() {
    finaleBox.replaceChildren();
    if (!g.state.over) return;
    const W = g.state.winner;
    const byScore = g.state.ids.slice().sort((a, b) => g.state.cities[b].score - g.state.cities[a].score);
    const w = W?.id || byScore[0];
    const rank = [w, ...byScore.filter((x) => x !== w)];
    const wc = g.state.cities[w];
    const second = g.state.cities[byScore.find((x) => x !== w)];
    const margin = r1(wc.score - (second?.score || 0));
    const type = W?.type || 'score';
    const EYEBROW = { conquest: 'Conqueror of the Isle', arcane: 'Ascended to the Stars', renown: 'Tribute of All Nations', council: 'Sovereign of the League', faith: 'Light of the Sanctum', trade: 'Master of the Sea Lanes', score: 'Sovereign of the Isle' };
    const sub = W?.text || (g.state.ids.filter((x) => g.state.cities[x].alive).length === 1 && rank.length > 1
      ? '其余城邦都已覆灭。'
      : `${g.config.years} 年过去，${city(w).name}以 ${margin} 分的优势领先。`);
    // 终局是一道诏书：羊皮纸、墨字、火漆印
    const RANK = ['首', '次', '三', '四', '五', '六'];
    const ep = g.epitaph;
    const copyChronicle = () => {
      const lawName = g.state.law && g.state.law !== 'none' && T.ERA_LAWS?.[g.state.law] ? ` · ${T.ERA_LAWS[g.state.law].name}` : '';
      const lines = [
        `【灰烬群岛 · 群岛争霸 战报】`,
        `胜者：${city(w).name}（${who(w)}）${ep?.title ? ` · ${ep.title}` : ''}`,
        `胜利方式：${victoryName(T, type)} · 第 ${W?.year || g.state.year - 1} 年 · ${wc.score} 分${lawName}`,
        ...(ep?.summary ? [`史官评传：${ep.summary}${ep.tags?.length ? `（${ep.tags.join(' · ')}）` : ''}`] : []),
        `名次：${rank.map((cid, i) => `${RANK[i] || i + 1}.${city(cid).name}(${g.state.cities[cid].score})`).join(' / ')}`,
        `种子：${g.state.seed}`,
      ];
      navigator.clipboard?.writeText(lines.join('\n')).then(() => toast('史书战报已复制到剪贴板', 'good'), () => toast('复制失败', 'bad'));
    };
    finaleBox.append(h('div', { class: `decree k-${type}`, style: `--c:${city(w).color}` },
      h('div', { class: 'decree-crest' }, shield(city(w), 66), h('div', { class: 'laurel' }, icon('renown'))),
      h('div', { class: 'decree-body' },
        h('div', { class: 'eyebrow' }, EYEBROW[type] || EYEBROW.score),
        h('h2', {}, h('span', { class: 'wname' }, city(w).name), ep?.title ? ` · ${ep.title}` : ' 称霸全岛'),
        h('div', { class: 'ftext' }, rich(sub)),
        ep ? h('div', { class: 'fmeta', style: 'opacity:.92' }, `史官评传：${ep.summary}${ep.tags?.length ? `（${ep.tags.join(' · ')}）` : ''}`) : null,
        h('div', { class: 'fmeta' }, `${who(w)} 执掌 · ${wc.score} 分 · 第 ${W?.year || g.state.year - 1} 年 · ${victoryName(T, type)}`, h('button', { class: 'btn sm ghost', style: 'margin-left:10px', onclick: copyChronicle }, '复制史书战报')),
        h('div', { class: 'podium' }, rank.map((cid, i) => {
          const c = g.state.cities[cid];
          return h('div', { class: `p${i === 0 ? ' win' : ''}${c.alive ? '' : ' out'}` }, h('span', { class: 'pr' }, RANK[i]), shield(city(cid), 18), h('span', { class: 'pn', style: `color:${city(cid).color}` }, city(cid).name), h('span', { class: 'pw' }, who(cid)), h('b', {}, c.score),
            c.alive ? null : h('span', { class: 'pdead' }, `第 ${c.eliminatedYear} 年覆灭`));
        })),
      ),
      h('div', { class: 'wax', title: victoryName(T, type) }, icon(VICTORY_ICON[type] || 'crown'), h('span', {}, victoryName(T, type))),
    ));
  }

  // —— 时间轴 ——
  // 时间轴总长：限年局是年数；无尽局随着对局变长
  const spanN = () => (g.config.endless ? Math.max(1, g.snapshots.length - 1 + (isLive() && !g.state.over ? 1 : 0)) : g.config.years);
  function drawTimeline() {
    const N = spanN();
    const last = g.snapshots.length - 1;
    const dense = N > 24;
    const every = N > 60 ? 10 : 5;
    const ticks = h('div', { class: `ticks${dense ? ' dense' : ''}` });
    for (let i = 0; i <= N; i++) {
      const done = i <= last;
      const liveTick = !done && i === last + 1 && isLive();
      const rec = i > 0 && done ? g.years[i - 1]?.record : null;
      const marks = h('div', { class: 'marks' });
      if (rec) {
        if (rec.battles.some((b) => !b.monster)) marks.append(h('i', { class: 'war' }));
        if (rec.chronicle.some((e) => e.kind === 'spell')) marks.append(h('i', { class: 'magic' }));
        if (rec.chronicle.some((e) => BIG.has(e.kind))) marks.append(h('i', { class: 'big' }));
      }
      ticks.append(h('div', {
        class: `tick${i === sel ? ' on' : ''}${done ? '' : ' future'}${liveTick ? ' live-tick' : ''}`,
        title: i === 0 ? '开局' : liveTick ? `第 ${i} 年进行中` : `第 ${i} 年末`,
        onclick: done ? () => { stop(); go(i); } : null,
      }, i === 0 ? '始' : !dense || i % every === 0 || i === sel || i === N ? String(i) : '', marks));
    }
    timeline.replaceChildren(
      h('button', { class: 'icon-btn', title: '上一年（←）', onclick: () => { stop(); go(sel - 1); } }, icon('prev')),
      h('button', { class: `icon-btn${playing ? ' on' : ''}`, title: '播放（空格）', onclick: togglePlay }, icon(playing ? 'pause' : 'play')),
      h('button', { class: 'icon-btn', title: '下一年（→）', onclick: () => { stop(); go(sel + 1); } }, icon('next')),
      ticks,
    );
  }
  function go(i) {
    const n = Math.max(0, Math.min(g.snapshots.length - 1, i));
    if (n === sel) return;
    sel = n;
    drawFrame();
  }
  function togglePlay() {
    if (playing) { stop(); return; }
    if (sel >= g.snapshots.length - 1) sel = 0;
    // 关键年份（头条里有大事）多停一会儿
    const next = () => {
      playing = setTimeout(() => {
        if (sel >= g.snapshots.length - 1) { stop(); return; }
        sel++;
        drawFrame();
        next();
      }, keyYear(sel) ? 3600 : 1700);
    };
    next();
    drawFrame();
  }
  function stop() {
    if (playing) { clearTimeout(playing); playing = null; drawTimeline(); }
  }

  // —— 地图 ——
  function drawMap() {
    mapR.update(frameOf(sel));
    const rec = sel > 0 ? g.years[sel - 1]?.record : null;
    let text = sel === 0 ? '开 局' : `第 ${sel} 年`;
    if (sel > 0 && g.state.over && sel === g.snapshots.length - 1) text += ' · 终局';
    if (rec) {
      const top = headsOf(sel)[0];
      const wars = rec.battles.filter((b) => !b.monster).length;
      if (top && top.weight >= HL.KEY_WEIGHT) text += ` · ${top.text}`;
      else if (wars) text += ` · ${wars} 场战事`;
    }
    banner.textContent = text;
    banner.classList.toggle('key', sel > 0 && keyYear(sel));
  }

  // —— 积分榜 ——
  function drawBoard() {
    const snap = g.snapshots[sel];
    const prev = g.snapshots[sel - 1];
    const latest = sel === g.snapshots.length - 1 && isLive();
    const ids = g.state.ids.slice().sort((a, b) => {
      const A = snap.cities[a], B = snap.cities[b];
      if (A.alive !== B.alive) return A.alive ? -1 : 1;
      return B.score - A.score;
    });
    const stat = (ic, label, v, pv, fmt = (x) => x) => {
      const num = typeof v === 'number';
      const d = num && typeof pv === 'number' ? r1(v - pv) : 0;
      return h('span', { title: label }, icon(ic, 'xs'), h('b', { class: 'num' }, num ? fmt(v) : (v ?? '—')), d ? h('em', { class: d > 0 ? 'up' : 'down' }, d > 0 ? `+${fmt(d)}` : fmt(d)) : null);
    };
    // 总分走势：从开局到选中的这一年
    const hi = Math.max(1, ...g.snapshots.slice(0, sel + 1).flatMap((sn) => g.state.ids.map((x) => sn.cities[x]?.score || 0)));
    const spark = (cid) => {
      const pts = g.snapshots.slice(0, sel + 1).map((sn) => sn.cities[cid]?.score || 0);
      if (pts.length < 2) return h('span', { class: 'spark' });
      const w = 72, ht = 24;
      const xy = pts.map((v, i) => [(i / (pts.length - 1)) * w, ht - 2 - (v / hi) * (ht - 4)]);
      const d = `M${xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}`;
      const [lx, ly] = xy[xy.length - 1];
      return s('svg', { class: 'spark', viewBox: `0 0 ${w} ${ht}`, width: w, height: ht, 'aria-hidden': 'true' },
        s('path', { d: `${d}L${w},${ht}L0,${ht}Z`, fill: city(cid).color, 'fill-opacity': 0.12 }),
        s('path', { d, fill: 'none', stroke: city(cid).color, 'stroke-width': 1.5, 'stroke-linejoin': 'round' }),
        s('circle', { cx: lx, cy: ly, r: 2.2, fill: city(cid).color }));
    };
    const RANK = ['一', '二', '三', '四'];
    board.replaceChildren(...ids.map((cid, rk) => {
      const c = snap.cities[cid];
      const p = prev?.cities[cid];
      const L = latest ? g.live?.cities?.[cid] : null;
      let st = null;
      if (L && c.alive) {
        const ph = g.live.phase === 'diplomacy' ? '回信' : '下令';
        const cool = coolingOf(seatOf(cid)?.provider);
        if (L.status === 'thinking' && cool) st = h('span', { class: 'status human' }, `排队等限流冷却 · ${Math.ceil((cool.until - Date.now()) / 1000)} 秒`);
        else if (L.status === 'thinking') st = h('span', { class: 'status thinking' }, `思考中 ${Math.round((Date.now() - (L.since || Date.now())) / 1000)} 秒${L.attempt > 1 ? `（第 ${L.attempt} 次尝试）` : ''}`);
        else if (L.status === 'human') st = h('span', { class: 'status human' }, hotSeat() ? '等真人下令' : '等你下令');
        else if (L.status === 'done') st = h('span', { class: 'status done' }, `已${ph}${L.ms > 500 ? ` · ${fmtMs(L.ms)}` : ''}`);
        else st = h('span', { class: 'status' }, '等待');
      }
      const tags = [];
      if (c.dragon) tags.push(h('span', { class: 'chip gold', title: `已收服巨龙${c.dragonkin ? `，麾下龙裔战士 ${c.dragonkin}` : ''}` }, icon('dragon', 'sm'), c.dragonkin ? `龙主·裔${c.dragonkin}` : '龙主'));
      if (c.buildings?.includes('gate')) tags.push(h('span', { class: 'chip arcane', title: `星界之门：飞升进度 ${c.ascension || 0}/${T.WIN.ascension}` }, icon('gate', 'sm'), `${c.ascension || 0}/${T.WIN.ascension}`));
      if (c.seals) tags.push(h('span', { class: 'chip gold', title: `盟主印 ${c.seals}/${T.WIN.seals}` }, icon('council', 'sm'), `${c.seals}/${T.WIN.seals}`));
      if (c.buildings?.includes('hall') || c.renown) tags.push(h('span', { class: 'chip gold', title: c.renown ? `万邦来朝：已连续 ${c.renown} 年满足（要 ${T.WIN.renownYears} 年）` : '朝觐大殿已建成，正在争万邦来朝' }, icon('renown', 'sm'), c.renown ? `${c.renown}/${T.WIN.renownYears}` : '大殿'));
      return h('div', { class: `crow${c.alive ? '' : ' out'}${rk === 0 && c.alive ? ' first' : ''}`, style: `--c:${city(cid).color}` },
        h('div', { class: 'rk' }, c.alive ? RANK[rk] : '亡'),
        shield(city(cid), 32),
        h('div', { style: 'min-width:0' },
          h('div', { class: 'nm' }, h('b', {}, city(cid).name), h('span', { class: 'who' }, who(cid)), ...tags, st),
          h('div', { class: 'stats' },
            stat('coin', '金币', c.gold, p?.gold), stat('farm', '粮食', c.food, p?.food), stat('spring', '法力', c.mana, p?.mana),
            stat('migrants', '人口', c.pop, p?.pop, (x) => r1(x)), stat('battle', '兵力', c.troops, p?.troops), stat('heart', '民心', c.stability, p?.stability),
            stat('renown', '声望', c.prestige, p?.prestige), stat('spell', '奥术等级', c.arcane, p?.arcane), stat('claim', '地块', c.regions, p?.regions),
            c.alive ? null : h('span', { style: 'color:#f3a797' }, `第 ${c.eliminatedYear} 年覆灭`),
          ),
        ),
        spark(cid),
        h('div', { class: 'score' }, h('b', {}, c.score), h('small', {}, p ? deltaText(c.score - p.score) : '分')),
      );
    }));
  }
  const deltaText = (d) => (Math.abs(d) < 0.05 ? '持平' : d > 0 ? `+${r1(d)}` : `${r1(d)}`);

  // —— 标签页 ——
  function drawTabs() {
    const yr = sel > 0 ? g.years[sel - 1] : null;
    const n = { chron: yr?.record.chronicle.length, letters: yr ? yr.inbox.length + yr.offers.length : 0 };
    const defs = [['chron', '编年史', n.chron], ['vic', '霸业'], ['lords', '城主'], ['letters', '书信', n.letters], ['rel', '外交'], ['stats', '统计']];
    tabsEl.replaceChildren(...defs.map(([k, label, cnt]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; drawTabs(); } }, label, cnt ? h('span', { class: 'n' }, cnt) : null)));
    tabBody.replaceChildren();
    if (tab === 'chron') chronTab();
    else if (tab === 'vic') vicTab();
    else if (tab === 'lords') lordsTab();
    else if (tab === 'letters') lettersTab();
    else if (tab === 'rel') relTab();
    else statsTab();
  }

  function liveLine() {
    if (!isLive() || sel !== g.snapshots.length - 1) return null;
    const ph = g.live?.phase === 'diplomacy' ? '外交：城主们正在写信、谈条件' : g.live?.phase === 'decision' ? '决策：城主们正在下令' : g.live?.phase === 'duel' ? '决斗：两城冠军正在试炼场交手' : '准备中';
    return h('div', { class: 'ev', style: 'background:rgba(216,178,94,0.05)' }, h('span', { class: 'ic' }, icon('letter')), h('div', { class: 'tx' }, h('b', {}, `第 ${g.live?.year || g.state.year} 年进行中 · `), ph, '……'));
  }

  function chronTab() {
    const box = h('div', { class: 'chron' });
    const ll = liveLine();
    if (ll) box.append(ll);
    if (sel === 0) {
      box.append(h('div', { class: 'ev' }, h('span', { class: 'ic' }, icon('crown')), h('div', { class: 'tx' },
        `${g.state.ids.length} 座城邦在岛上立国，全岛 ${Object.keys(g.state.regions).length} 块地，岛心盘踞着灰烬龙巢。地图旋转对称，每座城拿到的灾异牌完全相同，只是顺序不同。`)));
      for (const cid of g.state.ids) {
        box.append(h('div', { class: 'ev' }, h('span', { class: 'ic' }, shield(city(cid), 18)), h('div', { class: 'tx' }, cname(cid), ` 由 ${who(cid)} 执掌。`)));
      }
      const vs = (g.state.victories || T.VICTORY_ORDER).map((v) => T.VICTORIES[v].name);
      box.append(h('div', { class: 'ev' }, h('span', { class: 'ic' }, icon(g.config.endless ? 'endless' : 'hourglass', 'sm')), h('div', { class: 'tx' },
        g.config.endless ? '无尽模式：没有年数上限，' : `限年模式：共 ${g.config.years} 年，`,
        vs.length ? `先成就${vs.join('、')}中任意一种霸业者称霸全岛${g.config.endless ? '。' : '；期满无人成就霸业则按得分定胜负。'}` : '只比得分。')));
      box.append(h('div', { class: 'ev' }, h('span', { class: 'ic' }, icon('seal')), h('div', { class: 'tx muted' },
        `所有城主拿到同一份律法、同一种格式的报告；每次输出上限 ${g.config.maxTokens} token，温度 ${g.config.temperature}；不保留对话记录，只有自己写的备忘录（≤${T.LIMITS.memo} 字）会原样带到下一年。`)));
      tabBody.append(box);
      return;
    }
    const rec = g.years[sel - 1].record;
    const wars = rec.battles.filter((b) => !b.monster).length;
    const spells = rec.chronicle.filter((e) => e.kind === 'spell').length;
    box.append(h('div', { class: 'chron-head' },
      h('span', { class: 'cy' }, `第 ${sel} 年`),
      h('span', { class: 'rule' }),
      h('span', { class: 'cs' }, [rec.chronicle.length ? `${rec.chronicle.length} 件事` : null, wars ? `${wars} 场战事` : null, spells ? `${spells} 道法术` : null].filter(Boolean).join(' · ') || '无事')));
    const heads = headsOf(sel);
    if (heads.length) {
      box.append(h('div', { class: `heads${keyYear(sel) ? ' key' : ''}` },
        h('div', { class: 'heads-t' }, '本年头条'),
        ...heads.map((x, k) => h('div', { class: `head${k === 0 ? ' lead' : ''}` }, h('span', { class: 'tag' }, x.tag), h('span', { class: 'ht' }, x.text)))));
    }
    if (!rec.chronicle.length) box.append(h('div', { class: 'empty' }, '这一年风平浪静。'));
    for (const e of rec.chronicle) {
      const ic = e.kind === 'spell' ? SPELL_ICON[e.spell] || 'spell' : KIND_ICON[e.kind] || 'event';
      box.append(h('div', { class: `ev k-${e.kind}${e.failed ? ' failed' : ''}${BIG.has(e.kind) ? ' big' : ''}` },
        h('span', { class: 'ic' }, icon(ic, 'sm')),
        h('div', { class: 'tx' }, rich(e.text), e.secret ? h('span', { class: 'chip arcane', style: 'margin-left:6px;height:20px' }, '秘密') : null,
          e.duel?.replayId ? h('a', { class: 'chip gold', style: 'margin-left:6px;height:20px', href: `/#/watch/${e.duel.replayId}`, target: '_blank', title: '在角斗场里看这场决斗的录像' }, '看决斗') : null,
          e.tourney ? h('div', { class: 'row', style: 'gap:4px;flex-wrap:wrap;margin-top:4px' }, e.tourney.games.map((x) => {
            const tx = `${g.state.cities[x.a]?.name || x.a} ${x.winner === x.a ? '胜' : x.winner === x.b ? '负' : '平'} ${g.state.cities[x.b]?.name || x.b}`;
            return x.replayId ? h('a', { class: 'chip', style: 'height:20px', href: `/#/watch/${x.replayId}`, target: '_blank', title: '看这场录像' }, tx) : h('span', { class: 'chip', style: 'height:20px', title: x.estimated ? '没能真打，按冠军强弱估算' : '' }, tx);
          })) : null,
          e.duel?.estimated ? h('span', { class: 'chip', style: 'margin-left:6px;height:20px', title: '这场决斗没能真打（角斗场不可用），按冠军强弱估算' }, '估算') : null),
      ));
    }
    tabBody.append(box);
  }

  // 外交：第 sel 年末的条约关系、生效中的议案、历年背约和议案
  // 关系网：各城围成一圈，同盟金线、互不侵犯蓝虚线、通商绿弧，当年交战红色闪线
  function relWeb(ids, snap, has) {
    const W = 340, H = 292, cx = W / 2, cy = H / 2 + 2, R = Math.min(108, 40 + ids.length * 12);
    const pos = Object.fromEntries(ids.map((id, i) => {
      const a = -Math.PI / 2 + (i / ids.length) * Math.PI * 2;
      return [id, [cx + Math.cos(a) * R, cy + Math.sin(a) * R]];
    }));
    const yr = sel > 0 ? g.years[sel - 1] : null;
    const wars = new Set();
    for (const x of yr?.record?.chronicle || []) {
      if (x.kind !== 'battle' || x.cities?.length !== 2 || /讨伐/.test(x.text || '')) continue;
      const [a, b] = x.cities;
      if (pos[a] && pos[b] && a !== b) wars.add([a, b].sort().join(''));
    }
    const lines = [], alive = (x) => snap.cities[x]?.alive !== false;
    const arc = (a, b, bend) => {
      const [x1, y1] = pos[a], [x2, y2] = pos[b];
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
      return `M${x1.toFixed(1)},${y1.toFixed(1)} Q${(mx - (dy / L) * bend).toFixed(1)},${(my + (dx / L) * bend).toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
    };
    ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => {
      if (!alive(a) || !alive(b)) return;
      if (has('pact', a, b)) lines.push(s('path', { d: arc(a, b, 14), class: 'rw-pact' }));
      if (has('alliance', a, b)) lines.push(s('path', { d: arc(a, b, 0), class: 'rw-ally' }));
      else if (has('peace', a, b)) lines.push(s('path', { d: arc(a, b, 0), class: 'rw-peace' }));
      if (wars.has([a, b].sort().join(''))) lines.push(s('path', { d: arc(a, b, -10), class: 'rw-war' }));
    }));
    const nodes = ids.map((id) => {
      const [x, y] = pos[id], c = city(id), dead = !alive(id);
      const up = y < cy - 10, ty = up ? y - 21 : y + 29;
      return s('g', { class: `rw-node${dead ? ' dead' : ''}`, style: `--c:${c.color}` },
        s('circle', { cx: x, cy: y, r: 17, class: 'halo' }),
        s('circle', { cx: x, cy: y, r: 12.5, class: 'disc' }),
        s('text', { x, y: y + 4.2, class: 'id' }, id),
        s('text', { x, y: ty, class: 'nm' }, c.name),
        dead ? s('path', { d: `M${x - 8},${y - 8}L${x + 8},${y + 8}M${x + 8},${y - 8}L${x - 8},${y + 8}`, class: 'x' }) : null);
    });
    const legend = h('div', { class: 'rw-legend' },
      h('span', {}, h('i', { class: 'ally' }), '同盟'), h('span', {}, h('i', { class: 'peace' }), '互不侵犯'),
      h('span', {}, h('i', { class: 'pact' }), '通商'), wars.size ? h('span', {}, h('i', { class: 'war' }), '当年交战') : null);
    return h('div', { class: 'relweb' }, s('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-label': '城邦关系网' }, s('g', {}, ...lines), ...nodes), legend);
  }

  function relTab() {
    const snap = g.snapshots[sel];
    const ids = g.state.ids;
    const tr = snap.treaties || [];
    const has = (type, a, b) => tr.some((t) => t.type === type && ((t.a === a && t.b === b) || (t.a === b && t.b === a)));
    const nameCell = (cid) => h('span', { class: 'rn' }, shield(city(cid), 14), h('span', { style: `color:${city(cid).color}` }, city(cid).name));
    const cell = (a, b) => {
      if (a === b) return h('td', { class: 'self' }, '—');
      if (snap.cities[a]?.alive === false || snap.cities[b]?.alive === false) return h('td', { class: 'dead' }, '');
      const tags = [];
      if (has('alliance', a, b)) tags.push(h('span', { class: 'rt ally', title: '同盟' }, '盟'));
      else if (has('peace', a, b)) tags.push(h('span', { class: 'rt peace', title: '互不侵犯' }, '和'));
      if (has('pact', a, b)) tags.push(h('span', { class: 'rt pact', title: '通商' }, '商'));
      return h('td', {}, ...tags);
    };
    const table = h('table', { class: 'rel' },
      h('tr', {}, h('th', {}), ...ids.map((x) => h('th', { style: `color:${city(x).color}` }, x))),
      ...ids.map((a) => h('tr', {}, h('th', {}, nameCell(a)), ...ids.map((b) => cell(a, b)))));
    tabBody.append(relWeb(ids, snap, has));
    tabBody.append(h('div', { class: 'relwrap' }, h('div', { class: 'vd', style: 'margin-bottom:8px' }, sel === 0 ? '开局时' : `第 ${sel} 年末`, '的条约关系：', h('span', { class: 'rt ally' }, '盟'), ' 同盟　', h('span', { class: 'rt peace' }, '和'), ' 互不侵犯　', h('span', { class: 'rt pact' }, '商'), ' 通商'), table));
    const ed = (snap.edicts || []).filter((e) => e.until >= sel + 1);
    if (ed.length) tabBody.append(h('div', { class: 'relsec' }, h('b', {}, '生效中的列国议案'),
      ...ed.map((e) => h('div', { class: 'relrow' }, h('span', { class: `chip ${e.type === 'truce' ? 'green' : 'blood'}` }, T.MOTIONS[e.type].name), e.target ? nameCell(e.target) : '全岛', h('span', { class: 'dim' }, `第 ${e.from}–${e.until} 年`)))));
    const upto = g.years.slice(0, sel);
    const evs = (kind) => upto.flatMap((y) => y.record.chronicle.filter((x) => x.kind === kind).map((x) => ({ ...x, year: y.year })));
    const betrays = evs('betray');
    const cnt = Object.fromEntries(ids.map((x) => [x, 0]));
    for (const b of betrays) cnt[b.cities[0]] += 1;
    tabBody.append(h('div', { class: 'relsec' }, h('b', {}, '背约录'),
      betrays.length
        ? h('div', {}, h('div', { class: 'relrow' }, ...ids.filter((x) => cnt[x]).map((x) => h('span', { class: 'chip blood' }, `${city(x).name} ×${cnt[x]}`))),
          ...betrays.slice(-8).reverse().map((b) => h('div', { class: 'relrow small' }, h('span', { class: 'dim' }, `第 ${b.year} 年`), b.text)))
        : h('div', { class: 'dim' }, '至今无人背约。')));
    const motions = evs('motion').filter((x) => !x.expired && !x.dup);
    tabBody.append(h('div', { class: 'relsec' }, h('b', {}, '列国议案'),
      motions.length
        ? h('div', {}, ...motions.slice(-10).reverse().map((m) => h('div', { class: 'relrow small' }, h('span', { class: `chip ${m.passed ? 'gold' : ''}` }, m.passed ? '通过' : '否决'), h('span', { class: 'dim' }, `第 ${m.year} 年`), m.text.replace(/^列国议案 O\d+：/, ''))))
        : h('div', { class: 'dim' }, g.state.n >= 3 ? '还没有人提过议案。' : '两人局没有列国议案。')));
  }

  // —— 霸业：四条胜利之路上各城走到了哪里（按选中的年份） ——
  function vicTab() {
    const W = T.WIN;
    const snap = g.snapshots[sel];
    const on = g.state.victories || T.VICTORY_ORDER;
    const ids = g.state.ids;
    const sc = (cid) => snap.cities[cid] || {};
    const yearEnd = sel; // 第 sel 年末
    const winner = sel === g.snapshots.length - 1 ? g.state.winner : null;
    const nameCell = (cid) => [shield(city(cid), 16), h('span', { class: 'nm', style: `color:${city(cid).color}` }, city(cid).name)];
    const bar = (frac, color, mark) => h('div', { class: 'vbar' },
      h('i', { style: `width:${Math.max(0, Math.min(1, frac)) * 100}%;background:${color}` }),
      mark != null ? h('span', { class: 'mark', style: `left:calc(${Math.min(1, mark) * 100}% - 1px)` }) : null);
    const pips = (n, max) => h('span', { class: 'pips' }, Array.from({ length: max }, (_, i) => h('i', { class: i < n ? 'on' : '' })));
    const card = (type, goal, rows, foot) => h('div', { class: `vcard k-${type}${on.includes(type) ? '' : ' off'}${winner?.type === type ? ' won' : ''}` },
      h('div', { class: 'vh' }, h('span', { class: 'ic' }, icon(VICTORY_ICON[type])), h('b', {}, T.VICTORIES[type].name), h('span', { class: 'goal' }, on.includes(type) ? goal : '本局未启用')),
      h('div', { class: 'vd' }, T.VICTORIES[type].desc + '。'),
      ...rows,
      foot ? h('div', { class: 'foot' }, foot) : null);

    // 模式说明
    const left = g.config.endless ? null : Math.max(0, g.config.years - yearEnd);
    tabBody.append(h('div', { class: 'vmode' },
      icon(g.config.endless ? 'endless' : 'hourglass'),
      h('span', {}, g.config.endless
        ? `无尽模式：没有年数上限，只有成就霸业才会结束。${sel === 0 ? '' : `已经过去 ${yearEnd} 年。`}`
        : `限年模式：第 ${g.config.years} 年末仍无人成就霸业，按得分定胜负${g.state.over ? '。' : `（第 ${yearEnd} 年末，还剩 ${left} 年）。`}`),
      winner ? h('span', { class: 'chip gold', style: 'margin-left:auto' }, icon(VICTORY_ICON[winner.type] || 'crown', 'sm'), `${city(winner.id).name} · ${victoryName(T, winner.type)}`) : null));

    const grid = h('div', { class: 'vgrid' });
    const alive = ids.filter((cid) => sc(cid).alive !== false);

    // 征服：各城手里握着几座首都
    const caps = Object.keys(snap.types).filter((r) => snap.types[r] === 'capital');
    const held = (cid) => caps.filter((r) => snap.owners[r] === cid).length;
    grid.append(card('conquest', `${alive.length} 城尚存`, ids.map((cid) => {
      const c = sc(cid);
      return h('div', { class: `vrow${c.alive === false ? ' out' : ''}` }, ...nameCell(cid), bar(held(cid) / ids.length, city(cid).color),
        h('span', { class: 'val' }, c.alive === false ? `第 ${c.eliminatedYear} 年陷落` : `首都 ${held(cid)}/${ids.length}`));
    })));

    // 星界飞升
    const maxAsc = Math.max(0, ...alive.map((cid) => sc(cid).ascension || 0));
    grid.append(card('arcane', `进度 ${W.ascension}`, ids.map((cid) => {
      const c = sc(cid);
      const gate = c.buildings?.includes('gate');
      const lib = c.buildings?.includes('library');
      const v = gate ? `${c.ascension || 0}/${W.ascension}` : c.arcane >= 3 && lib ? '可建星门' : c.arcane >= 3 ? '缺图书馆' : `奥术 ${c.arcane ?? 0} 级${lib ? ' · 有馆' : ''}`;
      return h('div', { class: `vrow${c.alive === false ? ' out' : ''}${gate && (c.ascension || 0) === maxAsc && maxAsc > 0 ? ' lead' : ''}` }, ...nameCell(cid),
        gate ? bar((c.ascension || 0) / W.ascension, '#a08bf0') : h('div', { class: 'vbar dim' }, h('i', { style: `width:${((Math.min(3, c.arcane || 0) + (lib ? 1 : 0)) / 4) * 100}%;background:#a08bf0` })),
        h('span', { class: 'val' }, v));
    }), `三步：奥术 3 级 → 星辰图书馆 → 星界之门（${T.BUILDINGS.gate.gold} 金 + ${T.BUILDINGS.gate.mana} 法力）。门开前灰条是这三步走了多少。破法咒每次 −${W.dispel}，守护结界可挡。`));

    // 万邦来朝：先建朝觐大殿，再让声望到下限、且是对手最高者的若干倍
    const pres = (cid) => sc(cid).prestige || 0;
    const H = T.BUILDINGS.hall;
    grid.append(card('renown', `连续 ${W.renownYears} 年`, ids.map((cid) => {
      const c = sc(cid);
      const hall = c.buildings?.includes('hall');
      const top = Math.max(0, ...alive.filter((x) => x !== cid).map(pres));
      const need = Math.max(W.renownMin, Math.ceil(top * W.renownRatio));
      const ok = c.alive !== false && hall && pres(cid) >= need;
      const tip = `声望 ${pres(cid)}，要满足条件至少 ${need}；${hall ? '已建朝觐大殿' : pres(cid) >= H.needPrestige ? '还没建朝觐大殿（已可动工）' : `还没建朝觐大殿（声望 ${H.needPrestige} 可动工）`}`;
      return h('div', { class: `vrow${c.alive === false ? ' out' : ''}${ok ? ' lead' : ''}`, title: tip }, ...nameCell(cid),
        hall ? bar(pres(cid) / Math.max(need, 1), city(cid).color, 1) : h('div', { class: 'vbar dim' }, h('i', { style: `width:${Math.min(100, (pres(cid) / Math.max(need, 1)) * 100)}%;background:${city(cid).color}` })),
        h('span', { class: 'val' }, hall ? [`${pres(cid)}/${need}`, ' ', pips(c.renown || 0, W.renownYears)] : `${pres(cid)} · 无大殿`));
    }), `先建朝觐大殿（${H.gold} 金，声望 ${H.needPrestige} 可动工）。之后每城的目标 = max(${W.renownMin}，对手最高声望 × ${W.renownRatio})，连续 ${W.renownYears} 年；竖线是目标位置，圆点是已连续满足的年数，灰条表示还没建大殿。`));

    // 列国盟主
    const hist = (g.state.council || []).filter((x) => x.year <= yearEnd);
    const last = hist[hist.length - 1];
    const nextY = (() => {
      if (alive.length < W.councilMin) return null;
      const y = Math.ceil((yearEnd + 1) / W.councilEvery) * W.councilEvery;
      return g.config.years && y > g.config.years ? null : y;
    })();
    const foot = [];
    if (last) {
      foot.push(h('div', {}, `第 ${last.year} 年会盟：`, last.winner ? cname(last.winner) : '盟主空缺', last.winner ? ' 当选' : ''));
      foot.push(h('div', { class: 'ballots' }, Object.keys(last.tally).map((cid) => h('span', {}, cname(cid), last.votes[cid] ? [' → ', cname(last.votes[cid])] : ' 弃权', last.lobby?.[cid] ? `（拉票 ${last.lobby[cid]}）` : ''))));
    }
    foot.push(h('div', { class: 'dim' }, nextY ? `下一届：第 ${nextY} 年` : alive.length < W.councilMin ? `场上不到 ${W.councilMin} 城，不再会盟` : '本局不再有会盟', ` · 拉票每票 ${W.lobbyGold} 金、最多 ${W.lobbyMax} 票；当选要有别国投的票`));
    grid.append(card('council', `${W.seals} 枚盟主印`, ids.map((cid) => {
      const c = sc(cid);
      const votes = hist.reduce((s, x) => s + (x.tally?.[cid] || 0), 0);
      return h('div', { class: `vrow${c.alive === false ? ' out' : ''}${(c.seals || 0) >= W.seals - 1 ? ' lead' : ''}` }, ...nameCell(cid),
        h('span', {}, pips(c.seals || 0, W.seals)),
        h('span', { class: 'val' }, `累计 ${votes} 票`));
    }), foot));

    const von = (v) => (g.state.victories || T.VICTORY_ORDER).includes(v);
    // 圣堂传教：每城里谁的教义占主导
    if (von('faith')) {
      const F = T.FAITH;
      const domIn = (x) => {
        const f = sc(x).faith || {}, own = f[x] ?? F.start;
        let best = null, bv = 0;
        for (const [k, n] of Object.entries(f)) if (k !== x && sc(k).alive !== false && n > bv) { best = k; bv = n; }
        return best && bv >= F.min && bv > own ? best : null;
      };
      grid.append(card('faith', `连续 ${W.faithYears} 年`, ids.map((cid) => {
        const c = sc(cid);
        const others = alive.filter((x) => x !== cid);
        const won = others.filter((x) => domIn(x) === cid).length;
        const sanct = c.buildings?.includes('sanctum');
        const d = domIn(cid);
        return h('div', { class: `vrow${c.alive === false ? ' out' : ''}${sanct && won === others.length && others.length ? ' lead' : ''}`, title: `本城信仰 ${(c.faith || {})[cid] ?? F.start}${d ? `，被${city(d).name}的教义占了上风` : ''}` }, ...nameCell(cid),
          bar(others.length ? won / others.length : 0, city(cid).color),
          h('span', { class: 'val' }, sanct ? [`传遍 ${won}/${others.length}`, ' ', pips(c.faithYears || 0, W.faithYears)] : `传遍 ${won}/${others.length} · 无圣堂`));
      }), `有大教堂才能传教（每座城 ${F.preachGold} 金，每年最多 ${F.maxPreach} 座）。建成万民圣堂后，教义在其他每座城都占主导、连续 ${W.faithYears} 年即获胜；肃清异端（${F.purgeGold} 金，每 ${F.purgeEvery || 4} 年一次）能把外来教义砍掉四分之一。所有教义每年按比例衰减。`));
    }
    // 商路垄断：通商伙伴数和金币
    if (von('trade')) {
      grid.append(card('trade', `连续 ${W.tradeYears} 年`, ids.map((cid) => {
        const c = sc(cid);
        const others = alive.filter((x) => x !== cid);
        const pacts = (snap.treaties || []).filter((t) => t.type === 'pact' && (t.a === cid || t.b === cid)).length;
        const emp = c.buildings?.includes('emporium');
        const ok = emp && pacts >= others.length && others.length >= W.tradeMinPartners && (c.gold || 0) >= W.tradeGold;
        return h('div', { class: `vrow${c.alive === false ? ' out' : ''}${ok ? ' lead' : ''}`, title: `金币 ${c.gold}，目标 ${W.tradeGold}` }, ...nameCell(cid),
          bar(others.length ? pacts / others.length : 0, city(cid).color),
          h('span', { class: 'val' }, emp ? [`通商 ${pacts}/${others.length} · ${c.gold} 金`, ' ', pips(c.tradeYears || 0, W.tradeYears)] : `通商 ${pacts}/${others.length} · 无港`));
      }), `建成万商港后，与其他每座城（至少 ${W.tradeMinPartners} 座）都通商、没被制裁、金币 ≥${W.tradeGold}，连续 ${W.tradeYears} 年即获胜。任何一个伙伴废约就能打断。`));
    }

    tabBody.append(grid);
  }

  // 一位城主的指令变成小标签
  function orderChips(v, cid) {
    const out = [];
    const chip = (text, cls = '') => out.push(h('span', { class: `chip ${cls}` }, text));
    if (v.tax) chip(`税：${T.TAX[v.tax].name}`);
    if (v.build) chip(`建造 ${T.BUILDINGS[v.build].name}`, 'gold');
    if (v.recruit) chip(`招兵 ${v.recruit}`);
    if (v.research) chip(`研究 ${v.research} 法力`, 'arcane');
    for (const c of v.claims || []) chip(`殖民 ${regionName(c.region)} · 出价 ${c.bid}`, 'green');
    for (const a of v.attacks || []) chip(`进攻 ${regionName(a.region)} · ${a.troops} 兵`, 'blood');
    for (const sp of v.spells || []) chip(`${T.SPELLS[sp.spell].name}${sp.target ? ` → ${city(sp.target).name}` : ''}`, 'arcane');
    if (v.dragon) chip(v.dragon.mode === 'home' ? '巨龙守巢' : v.dragon.mode === 'join' ? `巨龙随军 → ${regionName(v.dragon.region)}` : `龙焰焚城 → ${city(v.dragon.target).name}`, 'blood');
    if (v.dragonkin) chip(`淬炼龙裔 ${v.dragonkin}`, 'gold');
    if (v.crusade) chip(`响应圣战 ${v.crusade} 兵`, 'blood');
    if (v.academy_bid) chip(`学院竞拍 ${v.academy_bid} 金`, 'arcane');
    if (v.festival) chip('举办庆典', 'gold');
    for (const t of v.preach || []) chip(`传教 → ${city(t).name}`, 'gold');
    if (v.purge) chip('肃清异端');
    if (v.welcome) chip(`迎接移民 ${v.welcome} 金`);
    for (const [ev, act] of Object.entries(v.respond || {})) chip(`${T.EVENTS[ev].name}：${T.EVENTS[ev].responses[act]?.name || act}`);
    if (v.accept?.length) chip(`接受 ${v.accept.join('、')}`, 'gold');
    for (const c of v.cancel || []) chip(`废除与${city(c.with).name}的${TREATY_TXT[c.type] || c.type}`, 'blood');
    if (v.vote) chip(`会盟投给${city(v.vote).name}`, 'gold');
    if (v.lobby) chip(`会盟拉票 ${v.lobby}`, 'gold');
    if (!out.length) out.push(h('span', { class: 'dim', style: 'font-size:12.5px' }, '（今年没有行动）'));
    return out;
  }

  function usageText(x) {
    if (!x?.usage) return x?.ms > 400 ? fmtMs(x.ms) : '';
    return `${fmtNum(x.usage.prompt)} → ${fmtNum(x.usage.completion)} token · ${fmtCost(x.cost)} · ${fmtMs(x.ms)}${x.attempts > 1 ? ` · 第 ${x.attempts} 次成功` : ''}`;
  }

  function lordsTab() {
    if (sel === 0) { tabBody.append(h('div', { class: 'empty' }, '选一个年份，看各位城主那一年怎么想、怎么做。')); return; }
    const yr = g.years[sel - 1];
    const ids = g.state.ids.filter((cid) => yr.dipl[cid] || yr.decide[cid]);
    if (!openLords.size && ids.length) openLords.add(g.human || ids[0]);
    for (const cid of ids) {
      const dp = yr.dipl[cid] || {};
      const dc = yr.decide[cid] || {};
      const open = openLords.has(cid);
      const body = h('div', { class: 'lord-b' });
      const card = h('div', { class: `lord${open ? ' open' : ''}` },
        h('div', { class: 'lord-h', onclick: () => { if (openLords.has(cid)) openLords.delete(cid); else openLords.add(cid); card.classList.toggle('open'); } },
          shield(city(cid), 24), h('b', { style: `color:${city(cid).color}` }, city(cid).name), h('span', { class: 'who' }, who(cid)),
          h('span', { class: 'spacer' }),
          dc.error || dp.error ? h('span', { class: 'chip blood' }, '有失误') : null,
          (yr.record.feedback?.[cid] || []).length ? h('span', { class: 'chip' }, `${yr.record.feedback[cid].length} 条驳回/未执行`) : null,
        ),
        body,
      );
      if (dp.hidden || dc.hidden) {
        body.append(h('div', { class: 'muted', style: 'padding:6px 0' }, '迷雾笼罩：对局结束后公开这位城主的思路、指令和备忘录。'));
        tabBody.append(card);
        continue;
      }
      const seat = seatOf(cid);
      const noThought = seat?.kind === 'bot' ? '（规则型城主不写思路）' : '（没有写思路）';
      // 外交
      body.append(h('div', { class: 'sub' }, icon('letter', 'sm'), '外交阶段', h('span', { class: 'spacer' }), h('span', { class: 'usage-line', style: 'margin:0' }, usageText(dp))));
      body.append(h('div', { class: 'thought dipl' }, dp.thought?.trim() || noThought));
      const sent = yr.inbox.filter((m) => m.from === cid);
      const offered = yr.offers.filter((o) => o.from === cid);
      if (sent.length || offered.length) {
        const list = h('div', { style: 'display:flex;flex-direction:column;gap:5px;font-size:13px' });
        for (const m of sent) list.append(h('div', {}, h('span', { class: 'dim' }, '致 '), cname(m.to), h('span', { class: 'dim' }, '：'), `“${m.text}”`));
        for (const o of offered) list.append(h('div', {}, h('span', { class: 'dim' }, `${o.id} 向 `), cname(o.to), h('span', { class: 'dim' }, ' 提议：'), offerTxt(o)));
        body.append(list);
      }
      if (dp.error) body.append(h('div', { class: 'errline' }, dp.error));
      // 决策
      body.append(h('div', { class: 'sub', style: 'margin-top:16px' }, icon('seal', 'sm'), '决策阶段', h('span', { class: 'spacer' }), h('span', { class: 'usage-line', style: 'margin:0' }, usageText(dc))));
      body.append(h('div', { class: 'thought' }, dc.thought?.trim() || noThought));
      if (dc.value) body.append(h('div', { class: 'orders' }, orderChips(dc.value, cid)));
      if (dc.error) body.append(h('div', { class: 'errline' }, dc.error));
      const fb = yr.record.feedback?.[cid] || [];
      if (fb.length) {
        body.append(h('div', { class: 'sub' }, '被驳回或没能执行（下一年会写进它的报告）'));
        body.append(h('ul', { class: 'rejects' }, fb.map((x) => h('li', {}, x))));
      }
      if (dc.value?.memo != null) {
        body.append(h('div', { class: 'sub' }, '写给明年自己的备忘录'));
        body.append(h('div', { class: 'memo' }, dc.value.memo || '（清空了备忘录）'));
      }
      const btns = h('div', { class: 'row wrap', style: 'margin-top:12px' });
      if (dp.hasReport) btns.append(h('button', { class: 'btn sm', onclick: () => showReport(sel, cid, 'diplomacy') }, '外交报告与回复'));
      if (dc.hasReport) btns.append(h('button', { class: 'btn sm', onclick: () => showReport(sel, cid, 'decision') }, '决策报告与回复'));
      body.append(btns);
      tabBody.append(card);
    }
  }

  async function showReport(year, cid, phase) {
    try {
      const d = await api(`/api/games/${id}/report?year=${year}&city=${cid}&phase=${phase}${viewer ? `&as=${viewer}` : ''}`);
      modal(`${city(cid).name} · 第 ${year} 年 · ${phase === 'diplomacy' ? '外交' : '决策'}阶段`, (body) => {
        let which = 'report';
        const pre = h('pre');
        const seg = h('div', { class: 'seg', style: 'margin-bottom:12px' });
        const draw = () => {
          seg.replaceChildren(
            h('button', { class: which === 'report' ? 'on' : '', onclick: () => { which = 'report'; draw(); } }, '它收到的报告'),
            h('button', { class: which === 'raw' ? 'on' : '', onclick: () => { which = 'raw'; draw(); } }, '它的回复原文'),
          );
          pre.textContent = (which === 'report' ? d.report : d.raw) || '（空）';
        };
        draw();
        body.append(h('div', { class: 'hint', style: 'margin-bottom:10px' }, 'system 提示是律法全文（每位城主相同，见「律法」页），user 消息就是下面这份报告。'), seg, pre);
      });
    } catch (e) { toast(e.message, 'bad'); }
  }

  function bundleTxt(b) {
    if (!b) return '无';
    const parts = [];
    if (b.gold) parts.push(`${b.gold} 金`);
    if (b.food) parts.push(`${b.food} 粮`);
    if (b.mana) parts.push(`${b.mana} 法力`);
    for (const r of b.regions || []) parts.push(`${r} ${regionName(r)}`);
    return parts.join('、') || '无';
  }
  function offerTxt(o) {
    if (o.type === 'pact') return '缔结通商条约';
    if (o.type === 'peace') return '缔结互不侵犯条约';
    if (o.type === 'alliance') return '结为同盟';
    if (o.type === 'motion') return `列国议案：${T.MOTIONS[o.motion]?.name || o.motion}${o.target ? ` ${city(o.target).name}` : ''}`;
    return `给出 ${bundleTxt(o.give)}，换取 ${bundleTxt(o.get)}`;
  }

  function lettersTab() {
    const ll = liveLine();
    if (sel === 0) { tabBody.append(h('div', { class: 'empty' }, '开局时还没有人写信。')); return; }
    const yr = g.years[sel - 1];
    const snap = g.snapshots[sel];
    if (ll) tabBody.append(ll);
    if (g.fog) tabBody.append(h('div', { class: 'hint', style: 'margin-bottom:12px' }, '迷雾中只显示公开信和与你有关的书信、提议。'));
    const box = h('div', { class: 'letters' });
    if (!yr.inbox.length) box.append(h('div', { class: 'empty', style: 'padding:20px' }, '这一年没有人写信。'));
    for (const m of yr.inbox) {
      box.append(h('div', { class: `letter${m.to === 'all' ? ' public' : ''}` },
        h('span', { class: 'wax', style: `background:${city(m.from).color}` }, icon('seal', 'sm')),
        h('div', { class: 'hd' }, h('b', {}, city(m.from).name), '致', m.to === 'all' ? h('b', {}, '全体城邦（公开信）') : h('b', {}, city(m.to).name)),
        h('div', { class: 'bd' }, m.text),
      ));
    }
    tabBody.append(box);
    if (yr.offers.length) {
      tabBody.append(h('div', { class: 'sub', style: 'margin-top:20px' }, '提议'));
      const list = h('div', { style: 'display:flex;flex-direction:column;gap:6px' });
      for (const o of yr.offers) {
        let st;
        if (o.type === 'trade') {
          const accepted = yr.decide[o.to]?.value?.accept?.includes(o.id);
          st = yr.record.trades.includes(o.id) ? ['成交', 'green'] : accepted ? ['接受了但没能执行', 'blood'] : ['未被接受', ''];
        } else {
          const ok = (snap.treaties || []).some((t) => t.type === o.type && t.since === yr.year && ((t.a === o.from && t.b === o.to) || (t.a === o.to && t.b === o.from)));
          st = ok ? ['已缔结', 'green'] : ['未被接受', ''];
        }
        list.append(h('div', { class: `offer${st[1] === 'green' ? ' ok' : ''}` },
          h('span', { class: 'oid' }, o.id), cname(o.from), h('span', { class: 'dim' }, '→'), cname(o.to),
          h('span', { style: 'flex:1;min-width:0' }, offerTxt(o)),
          h('span', { class: `chip ${st[1]}` }, st[0])));
      }
      tabBody.append(list);
    }
  }

  // —— 统计 ——
  async function statsTab() {
    const seg = h('div', { class: 'seg', style: 'margin-bottom:12px;flex-wrap:wrap' }, METRICS.map(([k, label]) => h('button', { class: metric === k ? 'on' : '', onclick: () => { metric = k; drawTabs(); } }, label)));
    tabBody.append(seg, h('div', { class: 'chart' }, lineChart()));

    // 分数构成
    const { scoreOf } = await import(BASE + '/engine/state.js');
    if (tab !== 'stats') return;
    const rows = g.state.ids.map((cid) => {
      const c = g.state.cities[cid];
      if (c.hidden) return h('tr', {}, h('td', {}, cname(cid)), h('td', { colspan: 6, class: 'dim' }, '迷雾中'), h('td', {}, c.score));
      const sc = scoreOf(g.state, cid);
      const p = sc.parts;
      return h('tr', {}, h('td', {}, cname(cid)), h('td', {}, p.pop), h('td', {}, p.regions), h('td', {}, p.prestige), h('td', {}, p.arcane), h('td', {}, p.stock), h('td', {}, p.alive), h('td', {}, h('b', {}, c.alive ? sc.total : c.score)));
    });
    tabBody.append(h('div', { class: 'sub', style: 'margin-top:18px' }, g.state.over ? '终局分数构成' : '当前分数构成'),
      h('table', { class: 'breakdown' }, h('tr', {}, ['城邦', '人口', '地块×3', '声望', '奥术×5', '库存', '存活', '合计'].map((x) => h('th', {}, x))), rows));

    // 模型用量
    const anyLlm = g.config.seats.some((x) => x.kind === 'llm');
    if (anyLlm) {
      const ur = g.state.ids.filter((cid) => seatOf(cid)?.kind === 'llm').map((cid) => {
        const u = g.usage.byCity[cid];
        return h('tr', {}, h('td', {}, cname(cid), h('span', { class: 'dim' }, ` ${who(cid)}`)), h('td', {}, u.calls), h('td', {}, u.fails || 0), h('td', {}, fmtNum(u.prompt)), h('td', {}, fmtNum(u.completion)), h('td', {}, u.calls ? fmtMs(u.ms / u.calls) : '—'), h('td', {}, fmtCost(u.cost)));
      });
      tabBody.append(h('div', { class: 'sub', style: 'margin-top:18px' }, '模型用量'),
        h('table', { class: 'breakdown' }, h('tr', {}, ['城主', '调用', '失败', '输入', '输出', '平均耗时', '花费'].map((x) => h('th', {}, x))), ur));
    }
    if (g.log.length) {
      tabBody.append(h('div', { class: 'sub', style: 'margin-top:18px' }, '日志'));
      tabBody.append(h('div', { style: 'display:flex;flex-direction:column;gap:4px;font-size:12.5px' }, g.log.slice(-40).reverse().map((l) =>
        h('div', { class: 'muted' }, h('span', { class: 'dim' }, `第 ${l.year} 年 ${l.phase === 'diplomacy' ? '外交' : l.phase === 'decision' ? '决策' : ''} `), l.city ? cname(l.city) : null, ' ', l.text))));
    }
  }

  function lineChart() {
    const W = 640, H = 240, P = { l: 38, r: 14, t: 12, b: 26 };
    const N = spanN();
    const series = g.state.ids.map((cid) => ({ cid, pts: g.snapshots.map((sn, i) => [i, sn.cities[cid]?.[metric]]).filter(([, v]) => typeof v === 'number') }));
    let max = 0;
    for (const se of series) for (const [, v] of se.pts) max = Math.max(max, v);
    const step = niceStep(max / 4 || 1);
    const top = Math.max(step, Math.ceil(max / step) * step);
    const x = (i) => P.l + (i * (W - P.l - P.r)) / N;
    const y = (v) => H - P.b - (v / top) * (H - P.t - P.b);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}` });
    for (let v = 0; v <= top + 1e-9; v += step) {
      svg.append(s('line', { x1: P.l, x2: W - P.r, y1: y(v), y2: y(v), stroke: 'rgba(255,255,255,0.06)' }));
      svg.append(s('text', { x: P.l - 6, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 10.5, fill: 'rgba(230,220,200,0.45)' }, String(r1(v))));
    }
    for (let i = 0; i <= N; i += N > 12 ? Math.max(2, Math.ceil(N / 10)) : 1) svg.append(s('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', 'font-size': 10.5, fill: 'rgba(230,220,200,0.45)' }, i === 0 ? '始' : String(i)));
    svg.append(s('line', { x1: x(sel), x2: x(sel), y1: P.t, y2: H - P.b, stroke: 'rgba(216,178,94,0.35)', 'stroke-dasharray': '3 3' }));
    for (const se of series) {
      if (!se.pts.length) continue;
      const col = city(se.cid).color;
      svg.append(s('path', { d: `M${se.pts.map(([i, v]) => `${x(i)},${y(v)}`).join('L')}`, fill: 'none', stroke: col, 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      const at = se.pts.find(([i]) => i === sel);
      if (at) svg.append(s('circle', { cx: x(at[0]), cy: y(at[1]), r: 4, fill: col, stroke: '#17141c', 'stroke-width': 2 }));
    }
    const leg = h('div', { class: 'legend' }, series.map((se) => {
      const at = se.pts.find(([i]) => i === sel);
      return h('span', {}, h('i', { style: `display:inline-block;width:12px;height:3px;border-radius:2px;background:${city(se.cid).color}` }), city(se.cid).name, h('b', { class: 'num', style: 'color:var(--text)' }, at ? r1(at[1]) : '迷雾'));
    }));
    return h('div', {}, svg, leg);
  }
  function niceStep(x) {
    const p = 10 ** Math.floor(Math.log10(x));
    const m = x / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  }

  // —— 王座厅：真人下令 ——
  async function fetchHuman() {
    if (!humans().length) return;
    if (hotSeat() && !g.human) { human = null; drawSeatBar(); drawThrone(); return; }
    try {
      human = await api(`/api/games/${id}/human${g.human ? `?seat=${g.human}` : ''}`);
    } catch { human = null; }
    drawSeatBar();
    drawThrone();
  }

  // —— 热座：几位真人轮流入座 ——
  function setViewer(cid) {
    viewer = cid;
    try { if (cid) sessionStorage.setItem(viewerKey, cid); else sessionStorage.removeItem(viewerKey); } catch {}
    human = null;
    throneKey = null;
    throneForm.replaceChildren();
    reload(0);
  }
  function handOver(cid) {
    if (viewer) setViewer(null); // 交接时先遮住上一位的底牌
    modal('交接王座', (body, close) => {
      body.append(
        h('div', { class: 'row', style: 'gap:14px;margin:6px 0 14px' }, shield(city(cid), 44),
          h('div', {}, h('div', { class: 'h2' }, `请把屏幕交给${city(cid).name}的城主`), h('div', { class: 'hint', style: 'margin-top:4px' }, '入座后会揭开这座城的底牌和来信。其他城主请回避。'))),
        h('div', { class: 'row' }, h('span', { class: 'spacer' }),
          h('button', { class: 'btn ghost', onclick: close }, '算了'),
          h('button', { class: 'btn gold', onclick: () => { close(); setViewer(cid); } }, `我是${city(cid).name}的城主，入座`)));
    });
  }
  function drawSeatBar() {
    if (!hotSeat() || !g.fog) { seatBar.replaceChildren(); return; }
    const st = (cid) => {
      const L = g.live?.cities?.[cid];
      if (g.state.cities[cid]?.alive === false) return ['out', '已出局'];
      if (!isLive()) return ['', '对局未在进行'];
      if (L?.status === 'human') return ['wait', '等下令'];
      if (L?.status === 'done') return ['done', g.live.phase === 'diplomacy' ? '已回信' : '已下令'];
      return ['', '等待'];
    };
    const chips = humans().map((cid) => {
      const [cls, text] = st(cid);
      const me = cid === g.human;
      return h('button', { class: `hseat${me ? ' on' : ''} ${cls}`, disabled: me || cls === 'out', title: me ? '你正坐在这里' : `交给${city(cid).name}的城主`, onclick: () => handOver(cid) },
        shield(city(cid), 22), h('span', { class: 'nm' }, city(cid).name), h('span', { class: 'st' }, text));
    });
    seatBar.replaceChildren(h('div', { class: 'panel hotseat' },
      h('span', { class: 'lbl' }, icon('crown', 'sm'), '热座'),
      ...chips,
      h('span', { class: 'spacer' }),
      g.human ? h('button', { class: 'btn ghost sm', title: '遮住底牌，等下一位入座', onclick: () => setViewer(null) }, '离座') : h('span', { class: 'hint' }, '轮到谁，就点自己的城邦入座')));
  }

  function drawThrone() {
    if (!human?.waiting) {
      throneKey = null;
      if (hotSeat() && g.fog && isLive()) {
        const waiting = humans().filter((cid) => g.live?.cities?.[cid]?.status === 'human' && cid !== g.human);
        throneForm.replaceChildren(h('div', { class: 'panel pad throne', style: 'text-align:center;margin-bottom:18px' },
          h('div', { class: 'kai', style: 'font-size:17px;letter-spacing:0.08em' }, g.human ? `${city(g.human).name}这一阶段已经下过令了。` : '王座空着。'),
          waiting.length
            ? h('div', { class: 'row', style: 'justify-content:center;margin-top:12px;gap:8px' }, h('span', { class: 'hint' }, '还在等：'), ...waiting.map((cid) => h('button', { class: 'btn gold sm', onclick: () => handOver(cid) }, `交给${city(cid).name}`)))
            : h('div', { class: 'hint', style: 'margin-top:8px' }, '真人城主都下完令了，等 AI 城主和结算……')));
      } else throneForm.replaceChildren();
      return;
    }
    const key = `${human.seat}-${human.year}-${human.phase}`;
    if (key === throneKey) return; // 同一个阶段不重画，免得打断输入
    throneKey = key;
    const ht = human;
    const ctx = ht.ctx;
    const Lm = ctx.limits;
    const me = city(ht.seat);
    const store = `cs.draft.${id}.${key}`;
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(store) || 'null'); } catch {}
    if (!draft) {
      draft = ht.phase === 'diplomacy'
        ? { messages: [], offers: [], motion: null, thought: '' }
        : { tax: ctx.me.tax, build: '', recruit: 0, research: 0, claims: [], attacks: [], spells: [], academy_bid: 0, festival: false, welcome: 0, respond: {}, crusade: 0, accept: [], cancel: [], vote: '', lobby: 0, preach: [], purge: false, memo: ctx.me.memo || '', thought: '' };
    }
    const form = h('div', { class: 'form' });
    const preview = h('div', { class: 'preview' }, '正在检查……');
    const ledgerEl = h('div', { class: 'hint' });
    const submitBtn = h('button', { class: 'btn gold big', onclick: submit }, ht.phase === 'diplomacy' ? '封缄寄出' : '盖印下令');
    const reportEl = h('div', { class: 'report' }, ht.report);

    const others = ctx.others;
    const cityOpts = (withAll) => [...(withAll ? [{ value: 'all', label: '全体城邦（公开信）' }] : []), ...others.map((o) => ({ value: o.id, label: `${o.id} ${o.name}` }))];
    const regOpt = (r) => ({ value: r.id, label: `${r.id} ${r.name}（${T.TERRAIN[r.type].name}${r.owner ? ` · ${city(r.owner).name}` : T.TERRAIN[r.type].monster ? ` · 魔物 ${T.TERRAIN[r.type].monster}` : ''}）` });
    const selectEl = (opts, value, on, attrs = {}) => h('select', { ...attrs, onchange: (e) => on(e.target.value) }, opts.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value), disabled: o.disabled }, o.label)));
    const numEl = (value, on, { min = 0, max, w = 84 } = {}) => h('input', { type: 'number', min, max, step: 1, value: String(value ?? 0), style: `width:${w}px`, oninput: (e) => on(Math.max(0, Math.floor(Number(e.target.value) || 0))) });
    const rmBtn = (fn) => h('button', { class: 'icon-btn', title: '删掉这一条', onclick: fn }, icon('close', 'sm'));
    const addBtn = (label, fn) => h('button', { class: 'btn sm ghost', onclick: fn, style: 'align-self:flex-start' }, icon('plus', 'sm'), label);
    const frow = (k, ...v) => h('div', { class: 'frow' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, ...v));
    const textArea = (value, on, max, ph, rows = 3) => {
      const cnt = h('span', { class: 'hint' }, `${value.length} / ${max}`);
      return h('div', { style: 'display:flex;flex-direction:column;gap:4px' },
        h('textarea', { rows, maxlength: max, placeholder: ph, value, oninput: (e) => { on(e.target.value); cnt.textContent = `${e.target.value.length} / ${max}`; } }), cnt);
    };

    let timer = null;
    function changed() {
      try { localStorage.setItem(store, JSON.stringify(draft)); } catch {}
      if (ht.phase === 'decision') ledger();
      clearTimeout(timer);
      timer = setTimeout(check, 350);
    }
    function redraw() {
      changed();
      draw();
    }

    function wire() {
      if (ht.phase === 'diplomacy') {
        const clean = (b) => {
          const o = {};
          for (const k of ['gold', 'food', 'mana']) if (b[k]) o[k] = b[k];
          if (b.regions.length) o.regions = b.regions;
          return o;
        };
        return {
          messages: draft.messages.filter((m) => m.text.trim()).map((m) => ({ to: m.to, text: m.text.trim() })),
          offers: [...(draft.motion?.motion ? [{ type: 'motion', motion: draft.motion.motion, ...(T.MOTIONS[draft.motion.motion].target ? { target: draft.motion.target } : {}) }] : []),
            ...draft.offers.map((o) => (o.type === 'trade' ? { to: o.to, type: 'trade', give: clean(o.give), get: clean(o.get) } : { to: o.to, type: o.type }))],
          thought: draft.thought,
        };
      }
      const d = draft;
      const out = { tax: d.tax };
      if (d.build) out.build = d.build;
      for (const k of ['recruit', 'research', 'academy_bid', 'welcome', 'crusade']) if (d[k]) out[k] = d[k];
      if (d.festival) out.festival = true;
      if (d.preach?.length) out.preach = d.preach;
      if (d.purge) out.purge = true;
      const claims = d.claims.filter((c) => c.region);
      if (claims.length) out.claims = claims;
      const attacks = d.attacks.filter((a) => a.region && a.troops > 0);
      if (attacks.length) out.attacks = attacks;
      const spells = d.spells.filter((x) => x.spell).map((x) => (x.target ? { spell: x.spell, target: x.target } : { spell: x.spell }));
      if (spells.length) out.spells = spells;
      if (ctx.dragon && d.dragon) {
        const [mode, arg] = String(d.dragon).split(':');
        out.dragon = mode === 'home' ? 'home' : mode === 'join' ? { join: arg } : mode === 'burn' ? { burn: arg } : undefined;
        if (!out.dragon) delete out.dragon;
      }
      if (ctx.dragon && d.dragonkin) out.dragonkin = d.dragonkin;
      const respond = Object.fromEntries(Object.entries(d.respond).filter(([, v]) => v));
      if (Object.keys(respond).length) out.respond = respond;
      if (d.accept.length) out.accept = d.accept;
      if (d.cancel.length) out.cancel = d.cancel;
      if (ctx.council && d.vote) out.vote = d.vote;
      if (ctx.council && d.lobby) out.lobby = d.lobby;
      out.memo = d.memo;
      out.thought = d.thought;
      return out;
    }

    async function check() {
      try {
        const r = await api(`/api/games/${id}/human`, { method: 'POST', body: { seat: ht.seat, phase: ht.phase, data: wire(), preview: true } });
        if (!r.rejects.length) { preview.className = 'preview ok'; preview.replaceChildren('✓ 都符合律法，可以送出。'); }
        else { preview.className = 'preview'; preview.replaceChildren(h('div', { class: 'dim', style: 'margin-bottom:4px' }, '这些会被驳回（和 AI 一样，驳回的项今年不执行）：'), h('ul', { class: 'rejects', style: 'margin:0' }, r.rejects.map((x) => h('li', {}, x)))); }
      } catch (e) {
        preview.className = 'preview';
        preview.textContent = e.message;
      }
    }

    function ledger() {
      const d = draft;
      let gold = 0, mana = 0;
      if (d.build) { gold += T.BUILDINGS[d.build].gold; mana += T.BUILDINGS[d.build].mana || 0; }
      gold += (d.recruit || 0) * ctx.recruitCost;
      for (const c of d.claims) if (c.region) gold += c.bid || 0;
      gold += (d.academy_bid || 0) + (d.welcome || 0) + (d.festival ? Lm.festival : 0);
      if (ctx.council) gold += (d.lobby || 0) * ctx.council.lobbyGold;
      if (ctx.faith) gold += (d.preach?.length || 0) * ctx.faith.gold + (d.purge ? ctx.faith.purgeGold : 0);
      for (const [ev, act] of Object.entries(d.respond)) gold += ctx.events.find((x) => x.type === ev)?.responses.find((x) => x.id === act)?.gold || 0;
      for (const x of d.spells) mana += ctx.spells.find((y) => y.id === x.spell)?.mana || 0;
      mana += d.research || 0;
      if (ctx.dragon && d.dragonkin) { gold += d.dragonkin * ctx.dragon.kinGold; mana += d.dragonkin * ctx.dragon.kinMana; }
      const warn = (a, b) => (a > b ? 'color:#f3a797' : 'color:var(--text-2)');
      const remGold = ctx.me.gold - gold, remMana = ctx.me.mana - mana;
      const newTroops = ctx.me.troops + (d.recruit || 0);
      const extraTroopFood = Math.ceil(newTroops / T.ECON.troopFoodPer) - Math.ceil(ctx.me.troops / T.ECON.troopFoodPer);
      const extraUpkeep = Math.ceil(newTroops / T.ECON.upkeepPer) - Math.ceil(ctx.me.troops / T.ECON.upkeepPer);
      const taxStab = (T.TAX[d.tax]?.stab || 0) + (d.festival ? 10 : 0);
      const estStab = Math.max(0, Math.min(100, ctx.me.stability + taxStab));
      ledgerEl.replaceChildren(
        '沙盘推演 · 本年支出：',
        h('b', { style: warn(gold, ctx.me.gold) }, `${gold} 金`), `（余 ${remGold}）　`,
        h('b', { style: warn(mana, ctx.me.mana) }, `${mana} 法力`), `（余 ${remMana}）　`,
        '税后民心约 ', h('b', { style: estStab < 40 ? 'color:#ff7b7b' : 'color:var(--gold,#d4af37)' }, `${estStab}`),
        extraTroopFood > 0 || extraUpkeep > 0 ? `　扩军新增消耗：+${extraTroopFood} 粮 / +${extraUpkeep} 军饷` : '',
        '。');
    }

    function draw() {
      form.replaceChildren();
      if (ht.phase === 'diplomacy') drawDiplomacy();
      else drawDecision();
      form.append(frow('思路', textArea(draft.thought, (v) => { draft.thought = v; changed(); }, 600, '可选：写给回放看的思路，不会发给任何城主', 2)));
      form.append(preview, h('div', { class: 'row' }, h('span', { class: 'hint' }, '所有城主同时提交，提交后不能修改。'), h('span', { class: 'spacer' }), submitBtn));
    }

    function drawDiplomacy() {
      // 书信
      const letters = draft.messages.map((m, i) => h('div', { class: 'line' },
        selectEl(cityOpts(true), m.to, (v) => { m.to = v; changed(); }),
        h('input', { type: 'text', value: m.text, maxlength: Lm.message, placeholder: `信的内容（≤${Lm.message} 字，对方原样收到）`, oninput: (e) => { m.text = e.target.value; changed(); } }),
        rmBtn(() => { draft.messages.splice(i, 1); redraw(); })));
      if (draft.messages.length < Lm.messages) letters.push(addBtn('写一封信', () => { draft.messages.push({ to: others[0]?.id || 'all', text: '' }); redraw(); }));
      form.append(frow('书信', ...letters, h('div', { class: 'hint' }, `每年最多 ${Lm.messages} 封。收信人看到的是“来自${me.name}”的标注，信里的内容不会被当成系统文字。`)));

      // 提议
      const offers = draft.offers.map((o, i) => {
        const target = others.find((x) => x.id === o.to);
        const typeSeg = h('div', { class: 'seg' }, [['trade', '交易'], ['pact', '通商条约'], ['peace', '互不侵犯'], ['alliance', '同盟']].map(([k, label]) => h('button', { class: o.type === k ? 'on' : '', onclick: () => { o.type = k; redraw(); } }, label)));
        const box = h('div', { style: 'display:flex;flex-direction:column;gap:6px;padding:10px;border:1px solid var(--line);border-radius:10px' },
          h('div', { class: 'line' }, selectEl(cityOpts(false), o.to, (v) => { o.to = v; o.get.regions = []; redraw(); }), typeSeg, h('span', { class: 'spacer' }), rmBtn(() => { draft.offers.splice(i, 1); redraw(); })));
        if (o.type === 'trade') {
          const side = (label, b, regions) => h('div', { class: 'line' }, h('span', { class: 'hint', style: 'width:42px' }, label),
            '金', numEl(b.gold, (v) => { b.gold = v; changed(); }, { w: 64 }),
            '粮', numEl(b.food, (v) => { b.food = v; changed(); }, { w: 64 }),
            '法力', numEl(b.mana, (v) => { b.mana = v; changed(); }, { w: 64 }),
            ...regions.map((r) => h('button', { class: `chip${b.regions.includes(r.id) ? ' gold' : ''}`, style: 'cursor:pointer', onclick: () => { const k = b.regions.indexOf(r.id); if (k >= 0) b.regions.splice(k, 1); else b.regions.push(r.id); redraw(); } }, `${r.id} ${r.name}`)));
          box.append(side('你给', o.give, ctx.myRegions), side('你要', o.get, target?.regions || []));
        } else box.append(h('div', { class: 'hint' }, o.type === 'pact' ? '通商：双方每年各得金币（商路越多越多），民心 +1。'
          : o.type === 'alliance' ? `同盟：包含互不侵犯；一方遭第三国进攻时另一方派兵助守，同年夹击同一敌人战力 ×${T.ALLY.jointMult}，互通精确情报。每城只能有一个盟友，背盟惩罚加倍。`
          : '互不侵犯：进攻对方任何地块都算背约，声望 −10、民心 −5。'));
        return box;
      });
      if (draft.offers.length < Lm.offers) offers.push(addBtn('提一个议', () => { draft.offers.push({ to: others[0]?.id, type: 'trade', give: { gold: 0, food: 0, mana: 0, regions: [] }, get: { gold: 0, food: 0, mana: 0, regions: [] } }); redraw(); }));
      form.append(frow('提议', ...offers, h('div', { class: 'hint' }, `每年最多 ${Lm.offers} 个（议案也算一个）。对方在决策阶段决定接不接受；交易在年内最先结算。`)));

      // 列国议案
      if (ctx.motionsOpen) {
        const m = draft.motion;
        const items = [];
        if (!m) items.push(addBtn('提一项议案', () => { draft.motion = { motion: 'sanction', target: others[0]?.id }; redraw(); }));
        else {
          const def = T.MOTIONS[m.motion];
          items.push(h('div', { class: 'line' },
            h('div', { class: 'seg' }, T.MOTION_ORDER.map((k) => h('button', { class: m.motion === k ? 'on' : '', onclick: () => { m.motion = k; if (T.MOTIONS[k].target && !m.target) m.target = others[0]?.id; redraw(); } }, T.MOTIONS[k].name))),
            def.target ? selectEl([...(m.motion === 'relief' ? [{ value: ht.seat, label: `${ht.seat} ${me.name}（自己）` }] : []), ...cityOpts(false)], m.target, (v) => { m.target = v; changed(); }) : null,
            h('span', { class: 'spacer' }), rmBtn(() => { draft.motion = null; redraw(); })));
          items.push(h('div', { class: 'hint' }, def.desc));
        }
        const act = (ctx.edicts || []).map((e) => `${T.MOTIONS[e.type].name}${e.target ? city(e.target).name : ''}（到第 ${e.until} 年）`);
        form.append(frow('议案', ...items, h('div', { class: 'hint' }, `每城每年一项，全岛在决策阶段表决，赞成过半即通过；你自动赞成。${act.length ? `生效中：${act.join('；')}。` : ''}`)));
      }
    }

    function drawDecision() {
      const d = draft;
      // 来信与提议
      const mail = (ht.inbox || []).filter((m) => m.from !== ht.seat);
      if (mail.length) {
        form.append(frow('来信', ...mail.map((m) => h('div', { class: `letter${m.to === 'all' ? ' public' : ''}`, style: 'padding:10px 14px' },
          h('span', { class: 'wax', style: `background:${city(m.from).color}` }, icon('seal', 'sm')),
          h('div', { class: 'hd' }, h('b', {}, city(m.from).name), m.to === 'all' ? '（公开信）' : '致你'),
          h('div', { class: 'bd', style: 'font-size:14.5px' }, m.text)))));
      }
      const incoming = (ht.offers || []).filter((o) => o.to === ht.seat);
      const motions = (ht.offers || []).filter((o) => o.type === 'motion');
      if (motions.length) {
        form.append(frow('议案表决', ...motions.map((o) => o.from === ht.seat
          ? h('div', { class: 'offer ok' }, h('span', { class: 'oid' }, o.id), h('span', { style: 'flex:1' }, `你提出的${offerTxt(o).replace('列国议案：', '')}（自动赞成）`))
          : h('label', { class: `offer${d.accept.includes(o.id) ? ' ok' : ''}`, style: 'cursor:pointer' },
            h('input', { type: 'checkbox', checked: d.accept.includes(o.id), onchange: (e) => { d.accept = e.target.checked ? [...d.accept, o.id] : d.accept.filter((x) => x !== o.id); redraw(); } }),
            h('span', { class: 'oid' }, o.id), cname(o.from), h('span', { style: 'flex:1' }, `提请${offerTxt(o).replace('列国议案：', '')}——${T.MOTIONS[o.motion].desc}`))),
        h('div', { class: 'hint' }, '勾选即赞成，不勾就是反对。赞成票超过在场城邦一半即通过。')));
      }
      if (incoming.length) {
        form.append(frow('提议', ...incoming.map((o) => h('label', { class: `offer${d.accept.includes(o.id) ? ' ok' : ''}`, style: 'cursor:pointer' },
          h('input', { type: 'checkbox', checked: d.accept.includes(o.id), onchange: (e) => { d.accept = e.target.checked ? [...d.accept, o.id] : d.accept.filter((x) => x !== o.id); redraw(); } }),
          h('span', { class: 'oid' }, o.id), cname(o.from), h('span', { style: 'flex:1' }, o.type === 'trade' ? `给你 ${bundleTxt(o.give)}，换你的 ${bundleTxt(o.get)}` : offerTxt(o)))),
        h('div', { class: 'hint' }, '勾选即接受。')));
      }

      form.append(frow('税率', h('div', { class: 'seg' }, ['low', 'normal', 'high', 'harsh'].map((k) => h('button', { class: d.tax === k ? 'on' : '', onclick: () => { d.tax = k; redraw(); } }, `${T.TAX[k].name}`))),
        h('div', { class: 'hint' }, `每千人 ${T.TAX[d.tax].perPop} 金，民心 ${T.TAX[d.tax].stab >= 0 ? '+' : ''}${T.TAX[d.tax].stab}/年`)));

      form.append(frow('建造', selectEl([{ value: '', label: '今年不建' }, ...ctx.buildings.map((b) => ({ value: b.id, label: `${b.name} · ${b.gold} 金${b.mana ? ` + ${b.mana} 法力` : ''}${b.locked ? `（${b.locked === true ? '奥术等级不够' : b.locked}）` : ''}`, disabled: !!b.locked }))], d.build, (v) => { d.build = v; redraw(); }),
        d.build ? h('div', { class: 'hint' }, T.BUILDINGS[d.build].desc || '') : null));

      form.append(frow('招兵', h('div', { class: 'line' }, numEl(d.recruit, (v) => { d.recruit = v; changed(); }, { max: ctx.recruitCap }), h('span', { class: 'hint' }, `每个 ${ctx.recruitCost} 金、0.1 千人口，今年最多 ${ctx.recruitCap}。现有 ${ctx.me.troops} 兵`))));
      const gate = ctx.me.buildings.includes('gate');
      form.append(frow(gate ? '飞升' : '研究', h('div', { class: 'line' }, numEl(d.research, (v) => { d.research = v; changed(); }), h('span', { class: 'hint' }, gate
        ? `投入法力，1:1 计入飞升进度（现在 ${ctx.me.ascension}/${T.WIN.ascension}）`
        : `投入法力，1:1 换研究点。奥术 ${ctx.me.arcane} 级，研究 ${ctx.me.research}`))));

      // 殖民
      const claims = d.claims.map((c, i) => h('div', { class: 'line' },
        selectEl([{ value: '', label: '选一块中立地' }, ...ctx.claimable.map(regOpt)], c.region, (v) => { c.region = v; changed(); }),
        '出价', numEl(c.bid, (v) => { c.bid = v; changed(); }, { min: Lm.claimMin, w: 70 }), '金',
        rmBtn(() => { d.claims.splice(i, 1); redraw(); })));
      if (d.claims.length < T.ECON.maxClaims && ctx.claimable.length) claims.push(addBtn('殖民一块地', () => { d.claims.push({ region: '', bid: Lm.claimMin }); redraw(); }));
      form.append(frow('殖民', ...(claims.length ? claims : [h('div', { class: 'hint', style: 'padding-top:8px' }, '没有相邻的中立地。')]), claims.length ? h('div', { class: 'hint' }, `出价至少 ${Lm.claimMin} 金，几家争同一块地时价高者得，输家退款。`) : null));

      // 进攻
      const attacks = d.attacks.map((a, i) => h('div', { class: 'line' },
        selectEl([{ value: '', label: '选进攻目标' }, ...ctx.attackable.map(regOpt)], a.region, (v) => { a.region = v; if (ctx.dragon) redraw(); else changed(); }),
        numEl(a.troops, (v) => { a.troops = v; changed(); }, { w: 70 }), '兵',
        rmBtn(() => { d.attacks.splice(i, 1); redraw(); })));
      if (d.attacks.length < T.MIL.maxAttacks && ctx.attackable.length) attacks.push(addBtn('派一支部队', () => { d.attacks.push({ region: '', troops: Math.max(1, Math.floor(ctx.me.troops / 2)) }); redraw(); }));
      const peace = ctx.treaties.filter((t) => t.type === 'peace' || t.type === 'alliance').map((t) => city(t.with).name);
      form.append(frow('进攻', ...(attacks.length ? attacks : [h('div', { class: 'hint', style: 'padding-top:8px' }, '没有能进攻的相邻目标。')]),
        ctx.truce ? h('div', { class: 'hint', style: 'color:#f0b3a6' }, '列国停战令生效中：今年不能进攻别国领地，也不能施敌对法术。') : null,
        peace.length ? h('div', { class: 'hint', style: 'color:#f0b3a6' }, `你和${peace.join('、')}有互不侵犯条约或同盟，进攻它们算背约${ctx.ally ? `（背弃盟友${city(ctx.ally).name}惩罚加倍）` : ''}。`) : null));

      // 法术
      const spells = d.spells.map((x, i) => {
        const def = ctx.spells.find((y) => y.id === x.spell);
        return h('div', { class: 'line' },
          selectEl([{ value: '', label: '选法术' }, ...ctx.spells.map((y) => ({ value: y.id, label: `${y.name} · ${y.mana} 法力${y.usable ? '' : '（现在用不了）'}`, disabled: !y.usable }))], x.spell, (v) => { x.spell = v; x.target = T.SPELLS[v]?.target === 'city' ? others[0]?.id : undefined; redraw(); }),
          def?.target === 'city' ? selectEl(cityOpts(false), x.target, (v) => { x.target = v; changed(); }) : null,
          rmBtn(() => { d.spells.splice(i, 1); redraw(); }));
      });
      if (d.spells.length < 2 && ctx.spells.length) spells.push(addBtn('施一个法术', () => { d.spells.push({ spell: '' }); redraw(); }));
      const spellHints = d.spells.filter((x) => x.spell).map((x) => h('div', { class: 'hint' }, `${T.SPELLS[x.spell].name}：${T.SPELLS[x.spell].desc}`));
      form.append(frow('法术', ...(spells.length ? spells : [h('div', { class: 'hint', style: 'padding-top:8px' }, '还没学会任何法术。')]), ...spellHints));

      // 巨龙
      if (ctx.dragon) {
        const D = ctx.dragon;
        const atkOpts = d.attacks.filter((a) => a.region).map((a) => ({ value: `join:${a.region}`, label: `随军出征 → ${regionName(a.region)}（这一路战力 +${D.join}）` }));
        const burnOpts = others.map((c) => ({ value: `burn:${c.id}`, label: `龙焰焚城 → ${c.name}` }));
        if (d.dragon && !['', 'home'].includes(d.dragon) && ![...atkOpts, ...burnOpts].some((o) => o.value === d.dragon)) d.dragon = '';
        form.append(frow('巨龙',
          h('div', { class: 'line' }, selectEl([{ value: '', label: '自动（有进攻就随最大一路，没有就守巢）' }, { value: 'home', label: `守巢（本城守军 ×${D.homeDef}，龙袭绕道）` }, ...atkOpts, ...burnOpts], d.dragon || '', (v) => { d.dragon = v; changed(); })),
          h('div', { class: 'line' }, '淬炼龙裔战士', numEl(d.dragonkin || 0, (v) => { d.dragonkin = v; changed(); }, { w: 60 }),
            h('span', { class: 'hint' }, `个（今年最多 ${D.kinMax}，每个 ${D.kinGold} 金 + ${D.kinMana} 法力；现有 ${D.kin} 个，攻守都顶 2 个兵）`)),
          h('div', { class: 'hint' }, '焚城：烧掉目标三成留守兵力和粮、金，算敌对行为（有和约算背约）。对方巨龙在家会把你的龙挡回去。')));
      }

      // 事件
      if (ctx.events.length) {
        form.append(frow('应对灾异', ...ctx.events.map((ev) => h('div', { class: 'line' }, h('span', { class: 'chip blood' }, ev.name),
          ev.responses.length
            ? selectEl([{ value: '', label: '听天由命' }, ...ev.responses.map((r) => ({ value: r.id, label: `${r.name}${r.gold ? ` · ${r.gold} 金` : ''}` }))], d.respond[ev.type] || '', (v) => { d.respond[ev.type] = v; redraw(); })
            : h('span', { class: 'hint' }, '无法应对，只能承受')))));
      }
      if (ctx.crusade) form.append(frow('圣战', h('div', { class: 'line' }, numEl(d.crusade, (v) => { d.crusade = v; changed(); }), h('span', { class: 'hint' }, '派兵讨伐龙巢，按出兵比例分战利品'))));

      form.append(frow('学院', h('div', { class: 'line' }, numEl(d.academy_bid, (v) => { d.academy_bid = v; changed(); }), h('span', { class: 'hint' }, `竞拍大学院名额，0 = 不参与，至少 ${Lm.academyMin} 金`))));
      form.append(frow('庆典', h('label', { class: 'line', style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: d.festival, onchange: (e) => { d.festival = e.target.checked; changed(); } }), h('span', { class: 'hint' }, `花 ${Lm.festival} 金：声望 +2、民心 +4`))));
      if (ctx.faith) {
        const F = ctx.faith;
        d.preach ||= [];
        form.append(frow('传教', h('div', { class: 'line', style: 'flex-wrap:wrap;gap:8px' },
          F.can ? others.map((o) => h('label', { style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: d.preach.includes(o.id), onchange: (e) => {
            d.preach = e.target.checked ? [...d.preach, o.id].slice(-F.max) : d.preach.filter((x) => x !== o.id); redraw();
          } }), ` ${o.id} ${o.name}`)) : h('span', { class: 'hint' }, '先建大教堂才能派教士'),
          h('span', { class: 'hint' }, `每座 ${F.gold} 金，最多 ${F.max} 座`))));
        form.append(frow('肃清异端', h('label', { class: 'line', style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: d.purge, onchange: (e) => { d.purge = e.target.checked; changed(); } }), h('span', { class: 'hint' }, `花 ${F.purgeGold} 金：把城里的外来教义砍半`))));
      }
      form.append(frow('迎接移民', h('div', { class: 'line' }, numEl(d.welcome, (v) => { d.welcome = v; changed(); }), h('span', { class: 'hint' }, '金币越多，越能吸引全岛的流民'))));
      if (ctx.council) {
        const cs = ctx.council;
        form.append(frow('会盟', h('div', { class: 'line' },
          selectEl([{ value: '', label: '弃权' }, ...others.map((o) => ({ value: o.id, label: `投给 ${o.id} ${o.name}（盟主印 ${cs.seals[o.id] || 0}）` }))], d.vote, (v) => { d.vote = v; changed(); }),
          '拉票', numEl(d.lobby, (v) => { d.lobby = Math.min(cs.lobbyMax, v); changed(); }, { max: cs.lobbyMax, w: 60 }), '票'),
        h('div', { class: 'hint' }, `今年召开列国会盟：不能投自己；拉票每票 ${cs.lobbyGold} 金，最多 ${cs.lobbyMax} 票。票数最多者得一枚盟主印，集齐 ${T.WIN.seals} 枚获胜。你现在有 ${cs.seals[ht.seat] || 0} 枚。`)));
      }
      if (ctx.treaties.length) {
        form.append(frow('废约', ...ctx.treaties.map((t) => {
          const on = d.cancel.some((c) => c.type === t.type && c.with === t.with);
          return h('label', { class: 'line', style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => { d.cancel = e.target.checked ? [...d.cancel, { type: t.type, with: t.with }] : d.cancel.filter((c) => !(c.type === t.type && c.with === t.with)); changed(); } }),
            h('span', {}, `废除与${city(t.with).name}的${TREATY_TXT[t.type] || t.type}`));
        })));
      }
      form.append(frow('备忘录', textArea(d.memo, (v) => { d.memo = v; changed(); }, Lm.memo, '写给明年的自己：明年的报告里会原样出现。被窥视水晶照到时，对方也能读到。', 4)));
      form.append(ledgerEl);
      ledger();
    }

    async function submit() {
      submitBtn.disabled = true;
      try {
        const r = await api(`/api/games/${id}/human`, { method: 'POST', body: { seat: ht.seat, phase: ht.phase, data: wire() } });
        try { localStorage.removeItem(store); } catch {}
        toast(r.rejects.length ? `已送出，有 ${r.rejects.length} 项被驳回` : '已送出，等待其他城主……', r.rejects.length ? '' : 'good');
        human = null;
        throneKey = null;
        if (hotSeat()) { setViewer(null); return; } // 热座：盖完印立刻遮住底牌，交给下一位
        throneForm.replaceChildren(h('div', { class: 'panel pad throne', style: 'text-align:center' }, h('span', { class: 'kai', style: 'font-size:18px;letter-spacing:0.1em' }, ht.phase === 'diplomacy' ? '信使已经出发。等其他城主写完信……' : '指令已盖印。等全岛同时结算……')));
      } catch (e) {
        toast(e.message, 'bad');
        submitBtn.disabled = false;
      }
    }

    const hint = ht.phase === 'diplomacy'
      ? '先外交：写信、提交易或条约。所有城主同时写，写完一起送达。左边是你这一年的报告，和 AI 收到的一字不差。'
      : '再决策：读完来信和提议，下今年的指令。所有城主的指令同时结算。';
    const adv = g.advice?.length ? h('div', { style: 'margin:0 18px 12px;padding:10px 14px;border-radius:8px;background:rgba(212,175,55,0.08);border:1px solid rgba(212,175,55,0.28)' },
      h('div', { style: 'font-weight:700;font-size:13px;margin-bottom:6px;color:var(--gold,#d4af37)' }, '首席参谋 · 本年建言'),
      ...g.advice.map((a) => h('div', { style: `font-size:12.5px;line-height:1.55;margin:2px 0;color:${a.level === 'danger' ? '#ff7b7b' : a.level === 'warn' ? '#f5b95d' : a.level === 'win' ? '#6ee7a8' : 'inherit'}` },
        `${a.level === 'danger' ? '⚠ ' : a.level === 'warn' ? '▲ ' : a.level === 'win' ? '★ ' : '• '}${a.text}`)),
    ) : null;
    throneForm.replaceChildren(h('div', { class: 'panel throne', style: 'margin-bottom:18px' },
      h('div', { class: 'hd' }, shield(me, 36),
        h('div', {}, h('div', { class: 'h2' }, `${me.name} · 第 ${ht.year} 年 · ${ht.phase === 'diplomacy' ? '外交' : '决策'}`), h('div', { class: 'hint', style: 'margin-top:3px' }, hint)),
        h('span', { class: 'spacer' }), h('span', { class: 'badge wait' }, h('span', { class: 'dot' }), '等你下令')),
      adv,
      h('div', { class: 'bd' }, reportEl, form)));
    draw();
    check();
    if (document.activeElement === document.body) throneBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // —— 刷新 ——
  function drawFrame() {
    drawTimeline();
    drawMap();
    drawBoard();
    drawTabs();
  }
  function drawAll() {
    drawHead();
    drawFinale();
    drawFrame();
  }
  let reloadTimer = null;
  function reload(ms = 120) {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(async () => {
      const wasLast = sel === g.snapshots.length - 1;
      // 只拉新增的年份和快照（见 server/view.js 的 since），拿到后接在手里那份后面
      const have = `sy=${g.years.length}&ss=${g.snapshots.length}&sf=${g.fog ? 1 : 0}&sh=${g.human || ''}`;
      const url = gameUrl();
      let ng;
      try { ng = await api(`${url}${url.includes('?') ? '&' : '?'}${have}`); } catch { return; }
      if (ng.partial) {
        ng.years = g.years.slice(0, ng.partial.years).concat(ng.years);
        ng.snapshots = g.snapshots.slice(0, ng.partial.snaps).concat(ng.snapshots);
        delete ng.partial;
      }
      g = ng;
      if (wasLast) sel = g.snapshots.length - 1;
      sel = Math.min(sel, g.snapshots.length - 1);
      drawAll();
      fetchHuman();
    }, ms);
  }

  const mine = (e) => e.detail?.id === id;
  const onProgress = (e) => {
    if (!mine(e)) return;
    const sm = e.detail.summary;
    g.live = sm.live;
    g.status = sm.status;
    if (sm.calls != null) Object.assign(g.usage.total, { cost: sm.cost, calls: sm.calls, fails: sm.fails });
    drawHead();
    drawBoard();
    drawSeatBar();
    if (tab === 'chron' || tab === 'letters') {
      const first = tabBody.firstChild;
      const ll = liveLine();
      if (first?.classList?.contains('chron') && ll) { const old = first.firstChild; if (old?.classList?.contains('ev') && old.textContent.includes('进行中')) old.replaceWith(ll); }
    }
  };
  const onYear = (e) => { if (mine(e)) reload(); };
  const onGame = (e) => { if (mine(e)) reload(); };
  const onHuman = (e) => { if (mine(e)) fetchHuman(); };
  const onLlm = (e) => {
    const d = e.detail || {};
    if (!d.provider) return;
    cooling[d.provider] = { name: d.name || d.provider, until: Date.now() + (d.cooldownMs || 0) };
    drawHead();
    drawBoard();
  };
  bus.addEventListener('llm', onLlm);
  bus.addEventListener('progress', onProgress);
  bus.addEventListener('year', onYear);
  bus.addEventListener('game', onGame);
  bus.addEventListener('human', onHuman);
  const ticker = setInterval(() => {
    if (!isLive()) return;
    if (sel === g.snapshots.length - 1) drawBoard();
    if (Object.values(cooling).some((c) => c.until > Date.now() - 1500)) drawHead();
  }, 1000);
  const onKey = (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    if (document.querySelector('.modal-back')) return;
    if (e.key === 'ArrowLeft') { stop(); go(sel - 1); }
    else if (e.key === 'ArrowRight') { stop(); go(sel + 1); }
    else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  };
  window.addEventListener('keydown', onKey);

  drawAll();
  fetchHuman();

  return () => {
    bus.removeEventListener('progress', onProgress);
    bus.removeEventListener('year', onYear);
    bus.removeEventListener('game', onGame);
    bus.removeEventListener('human', onHuman);
    bus.removeEventListener('llm', onLlm);
    clearInterval(ticker);
    clearTimeout(reloadTimer);
    if (playing) clearTimeout(playing);
    window.removeEventListener('keydown', onKey);
    tip.hidden = true;
  };
}
