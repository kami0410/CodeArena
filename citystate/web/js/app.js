// 路由、实时事件、议事厅（开局）、编年史馆（对局列表）、律法（规则）。
import { h, api, toast, icon, shield, fmtCost, fmtNum, ago, BASE } from './ui.js';
import { renderMap } from './map.js';
import { gamePage } from './game.js';
import { seriesPage, seriesSettings, seriesEstimate, seriesCard } from './series.js';
import { recordsPage } from './records.js';

export const bus = new EventTarget();
export const VICTORY_ICON = { conquest: 'battle', arcane: 'gate', renown: 'renown', council: 'council', faith: 'bless', trade: 'trade', score: 'hourglass' };
export const victoryName = (T, type) => (type === 'score' ? '史书定论' : T.VICTORIES[type]?.name || type);
let META = null;
export async function meta() {
  if (!META) META = await api('/api/meta');
  return META;
}

// 整合进角斗场时显示“试炼场 / 群岛争霸 / 群英殿”切换；单独运行时没有另外两处可去
if (BASE) document.getElementById('realm').hidden = false;

// —— 实时事件 ——
function connect() {
  const es = new EventSource(BASE + '/api/events');
  for (const t of ['progress', 'game', 'year', 'human', 'usage', 'llm', 'series']) {
    es.addEventListener(t, (e) => {
      const data = JSON.parse(e.data);
      if (t === 'usage') setUsage(data);
      bus.dispatchEvent(new CustomEvent(t, { detail: data }));
    });
  }
  es.onerror = () => { es.close(); setTimeout(connect, 3000); };
}
function setUsage(u) {
  const el = document.getElementById('usage-pill');
  el.textContent = `今日 ${fmtCost(u.today?.cost || 0)} · 累计 ${fmtCost(u.cost)} · ${u.calls} 次调用`;
}

// —— 路由 ——
let cleanup = null;
async function route() {
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  const view = document.getElementById('view');
  const hash = location.hash || '#/';
  const nav = hash.startsWith('#/games') || hash.startsWith('#/g/') || hash.startsWith('#/s/') ? 'games' : hash.startsWith('#/rules') ? 'rules' : hash.startsWith('#/records') ? 'records' : 'home';
  for (const a of document.querySelectorAll('[data-nav]')) a.classList.toggle('active', a.dataset.nav === nav);
  view.replaceChildren();
  window.scrollTo(0, 0);
  try {
    const m = hash.match(/^#\/g\/([\w-]+)/);
    const sm = hash.match(/^#\/s\/([\w-]+)/);
    if (m) cleanup = await gamePage(view, m[1]);
    else if (sm) cleanup = await seriesPage(view, sm[1]);
    else if (hash.startsWith('#/records')) cleanup = await recordsPage(view);
    else if (hash.startsWith('#/games')) cleanup = await gamesPage(view);
    else if (hash.startsWith('#/rules')) cleanup = await rulesPage(view);
    else cleanup = await homePage(view);
  } catch (e) {
    view.append(h('div', { class: 'page' }, h('div', { class: 'empty' }, `出错了：${e.message}`)));
  }
}
window.addEventListener('hashchange', route);

// —— 议事厅 ——
const KIND_LABEL = { llm: '大模型', steward: '老总管', emperor: '皇上', rookie: '见习城主', human: '亲自执政' };
function loadSetup(m) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('cs.setup') || 'null'); } catch {}
  const usable = m.providers.filter((p) => p.usable);
  const def = usable[0];
  const base = {
    seats: [
      def ? { kind: 'llm', provider: def.id, model: def.model } : { kind: 'steward' },
      { kind: 'steward' },
      { kind: 'steward' },
    ],
    years: m.limits.defaultYears, seed: '', temperature: m.defaults.temperature, maxTokens: m.defaults.maxTokens,
    mode: 'timed', victories: [...m.tables.VICTORY_ORDER], budget: '',
    format: 'single', rounds: 1, concurrency: 1, // 单局 / 轮换座位系列赛
  };
  if (!saved || !Array.isArray(saved.seats)) return base;
  const out = { ...base, ...saved };
  if (!Array.isArray(out.victories)) out.victories = base.victories;
  return out;
}
function saveSetup(st) {
  try { localStorage.setItem('cs.setup', JSON.stringify(st)); } catch {}
}
function toConfig(st) {
  return {
    seats: st.seats.map((x) => (x.kind === 'llm' ? { kind: 'llm', provider: x.provider, model: x.model } : x.kind === 'human' ? { kind: 'human', ...(x.name ? { name: x.name } : {}), ...(x.champion ? { champion: x.champion } : {}) } : { kind: 'bot', bot: x.kind })),
    years: st.years, seed: st.seed, temperature: st.temperature, maxTokens: st.maxTokens,
    mode: st.mode, victories: st.victories, budget: st.budget, law: st.law || 'none', duel: !!st.duel, era: !!st.era,
    ...(st.format === 'series' ? { rounds: st.rounds, concurrency: st.concurrency } : {}),
  };
}
const isSeries = (st) => st.format === 'series';

async function homePage(view) {
  const m = await meta();
  const st = loadSetup(m);
  const page = h('div', { class: 'page' });
  view.append(page);

  // 头图
  const mapBox = h('div', { class: 'hero-map' });
  page.append(h('section', { class: 'hero' },
    h('div', {},
      h('div', { class: 'eyebrow' }, 'The Ashen Isles at war'),
      h('h1', { class: 'hero-title' }, '群岛争霸'),
      h('p', { class: 'hero-sub' }, '二到六座中世纪魔法城邦，挤在同一座对称的岛上。每位城主每年先写信、谈交易、结盟或者撒谎，再同时下令：收税、建造、殖民、征战、研习魔法、讨伐巨龙。城主可以是大模型、规则型的老总管，也可以是你自己。'),
      h('p', { class: 'hero-sub' }, '所有城主拿到同一份律法、同一种格式的报告、同样的思考上限。没有对话记忆，只有一张不超过 500 字的备忘录。'),
      h('div', { class: 'hero-points' },
        h('span', { class: 'chip gold' }, icon('treaty', 'sm'), '书信与条约'),
        h('span', { class: 'chip gold' }, icon('crown', 'sm'), '六种霸业'),
        h('span', { class: 'chip' }, icon('endless', 'sm'), '无尽模式'),
        h('span', { class: 'chip arcane' }, icon('spell', 'sm'), '七种法术'),
        h('span', { class: 'chip blood' }, icon('battle', 'sm'), '同时结算的战争'),
        h('span', { class: 'chip' }, icon('dragon', 'sm'), '岛心的巨龙'),
        h('span', { class: 'chip' }, icon('event', 'sm'), '只有文字的灾异'),
      ),
    ),
    mapBox,
  ));
  import(BASE + '/engine/map.js').then(({ generateMap }) => {
    const seed = `hero-${new Date().toISOString().slice(0, 10)}`;
    const mp = generateMap(seed, 4);
    const r = renderMap(mp, { mini: true });
    const owners = {};
    for (const reg of mp.regions) if (reg.home && (reg.type === 'capital' || reg.type === 'farm')) owners[reg.id] = reg.home;
    r.update({ owners, cities: Object.fromEntries(m.seats.map((x) => [x.id, x])) });
    r.el.style.borderRadius = '50%';
    mapBox.append(r.el);
  }).catch(() => {});

  // 开局
  const seatsBox = h('div', { class: 'seats' });
  const lineup = h('div', { class: 'muster' });
  function drawLineup() {
    const items = [];
    st.seats.forEach((seat, i) => {
      const city = m.seats[i];
      if (i) items.push(h('span', { class: 'lu-vs' }, 'VS'));
      const who = seat.kind === 'llm' ? (seat.model || '大模型') : seat.kind === 'human' ? (seat.name || '亲自执政') : KIND_LABEL[seat.kind];
      items.push(h('div', { class: 'lu-city', style: `--c:${city.color};--d:${i * 70}ms` },
        h('div', { class: 'lu-shield' }, shield(city, 58)),
        h('b', {}, isSeries(st) ? `参赛者 ${i + 1}` : city.name),
        h('small', {}, who)));
    });
    const vics = st.victories.length;
    const tags = [st.mode === 'endless' ? '无尽模式' : `限年 ${st.years} 年`, vics ? `${vics} 种霸业` : '只比得分', st.duel ? '决斗裁决' : null, st.era ? '群雄纪元' : null, isSeries(st) ? '轮换座位系列赛' : null, st.seed ? `种子 ${st.seed}` : '随机地图'].filter(Boolean);
    lineup.replaceChildren(
      h('div', { class: 'lu-title' }, h('span', {}, '战前阵容')),
      h('div', { class: 'lu-row' }, items),
      h('div', { class: 'lu-tags' }, tags.map((t) => h('span', {}, t))),
    );
  }
  const est = h('div', { class: 'estimate' });
  const startBtn = h('button', { class: 'btn gold big', onclick: start }, isSeries(st) ? '开系列赛' : '开 局');
  const usable = m.providers.filter((p) => p.usable);
  const models = new Map();

  async function modelList(pid) {
    if (!models.has(pid)) models.set(pid, api(`/api/providers/${pid}/models`).then((d) => d.models || []).catch(() => []));
    return models.get(pid);
  }

  function drawSeats() {
    seatsBox.replaceChildren();
    st.seats.forEach((seat, i) => {
      const city = m.seats[i];
      const body = h('div', { class: 'body' });
      body.append(h('div', { class: 'title' }, isSeries(st) ? h('b', {}, `参赛者 ${i + 1}`) : h('b', {}, city.name), h('span', {}, isSeries(st) ? '每局轮换座位' : `${city.id} 座`)));
      const kinds = h('div', { class: 'kinds' });
      for (const k of ['llm', 'steward', 'emperor', 'rookie', ...(isSeries(st) ? [] : ['human'])]) {
        const disabled = k === 'llm' && !usable.length;
        kinds.append(h('button', {
          class: seat.kind === k ? 'on' : '', disabled,
          title: k === 'llm' && !usable.length ? '还没有可用的模型接入（见说明）' : '',
          onclick: () => {
            st.seats[i] = k === 'llm' ? { kind: 'llm', provider: usable[0]?.id, model: usable[0]?.model } : { kind: k };
            changed(); drawSeats();
          },
        }, KIND_LABEL[k]));
      }
      body.append(kinds);
      if (seat.kind === 'llm') {
        const prov = h('select', { onchange: (e) => { seat.provider = e.target.value; seat.model = usable.find((p) => p.id === seat.provider)?.model; changed(); drawSeats(); } },
          usable.map((p) => h('option', { value: p.id, selected: p.id === seat.provider }, p.name)));
        const listId = `models-${i}`;
        const dl = h('datalist', { id: listId });
        modelList(seat.provider).then((list) => dl.append(...list.map((x) => h('option', { value: x }))));
        const inp = h('input', { value: seat.model || '', list: listId, placeholder: '模型名', oninput: (e) => { seat.model = e.target.value.trim(); changed(); } });
        body.append(prov, inp, dl);
      } else if (seat.kind === 'human') {
        const many = st.seats.filter((x) => x.kind === 'human').length > 1;
        body.append(h('input', { value: seat.name || '', maxlength: 16, placeholder: '称呼（可不填）', oninput: (e) => { seat.name = e.target.value.trim(); changed(); } }));
        body.append(h('div', { class: 'hint', style: 'font-size:12.5px;line-height:1.7' }, many
          ? '几位真人轮流用这台电脑（热座）：轮到谁就坐到屏幕前，看到的报告和 AI 一字不差；别人的底牌互相看不到。'
          : '你亲自执政：拿到和 AI 一样的报告，在网页上写信、下令。对局结束前看不到别人的底牌。'));
        if (st.duel || st.era) body.append(h('label', { class: 'row', style: 'gap:6px;font-size:12.5px' }, '试炼场冠军',
          h('select', { onchange: (e) => { seat.champion = e.target.value; changed(); } },
            [['rookie', '新兵'], ['veteran', '老兵'], ['haiku', 'Haiku 5.5'], ['sonnet', 'Sonnet 5.5'], ['opus', 'Opus 5.5']].map(([v, t]) => h('option', { value: v, selected: (seat.champion || 'veteran') === v }, t)))));
      } else {
        const desc = { steward: '规则型基准线：稳健经营、通商修好、从不背约。不读信。', emperor: '最强的规则型城主：算准哪条霸业最快就走哪条，盯着对手随时拦截。只看报告里能看到的东西，守约但会先废约再动手。会读信：当年用行动回应，第二年用朕的口吻回信，记下谁说话算数。', rookie: '只会照章办事的新手，适合试跑。', human: '你亲自执政：拿到和 AI 一样的报告，在网页上写信、下令。对局结束前看不到别人的底牌。' }[seat.kind];
        body.append(h('div', { class: 'hint', style: 'font-size:12.5px;line-height:1.7' }, desc));
      }
      const card = h('div', { class: 'seat', style: `--c:${city.color}` }, shield(city, 40), body);
      if (st.seats.length > m.limits.minPlayers) card.append(h('button', { class: 'icon-btn rm', title: '移除这个席位', onclick: () => { st.seats.splice(i, 1); changed(); drawSeats(); } }, icon('close', 'sm')));
      seatsBox.append(card);
    });
    if (st.seats.length < m.limits.maxPlayers) {
      seatsBox.append(h('div', { class: 'seat add', onclick: () => { st.seats.push({ kind: 'steward' }); changed(); drawSeats(); } },
        h('div', { class: 'row' }, icon('plus'), isSeries(st) ? '加一位参赛者' : `加一座城：${m.seats[st.seats.length].name}`)));
    }
    drawLineup();
  }

  const T = m.tables;
  const yearsLabel = h('b', { class: 'num' }, String(st.years));
  const yearsRange = h('input', { type: 'range', min: m.limits.minYears, max: m.limits.maxYears, value: st.years, oninput: (e) => { st.years = Number(e.target.value); yearsLabel.textContent = st.years; changed(); } });
  const seedInput = h('input', { value: st.seed, placeholder: '留空随机', oninput: (e) => { st.seed = e.target.value.trim(); changed(); } });
  const budgetInput = h('input', { type: 'number', step: 0.1, min: 0, value: st.budget, placeholder: '不限', oninput: (e) => { st.budget = e.target.value; changed(); } });

  // 模式：限年 / 无尽
  const modeBox = h('div', { class: 'field' });
  function drawMode() {
    const seg = h('div', { class: 'seg' }, [['timed', '限年', 'hourglass'], ['endless', '无尽', 'endless']].map(([k, label, ic]) => h('button', {
      class: st.mode === k ? 'on' : '',
      onclick: () => {
        if (st.mode === k) return;
        st.mode = k;
        // 无尽模式没有年数上限：有模型席位又没设上限时，先给一个保守的花费上限
        if (k === 'endless' && !st.budget && st.seats.some((x) => x.kind === 'llm')) { st.budget = '0.5'; budgetInput.value = '0.5'; }
        changed(); drawMode(); drawVic();
      },
    }, icon(ic, 'sm'), label)));
    modeBox.replaceChildren(
      h('div', { class: 'row' }, '模式', h('span', { class: 'spacer' }), seg),
      st.mode === 'timed'
        ? h('label', { class: 'field', style: 'margin-top:4px' }, h('span', { class: 'row' }, '年数', h('span', { class: 'spacer' }), yearsLabel, h('span', { class: 'dim' }, '年')), yearsRange)
        : h('div', { class: 'hint', style: 'line-height:1.7;margin-top:4px' }, `没有年数上限，直到有城邦成就霸业为止。老总管互打一般在第 20–35 年分出胜负。（保险：第 ${T.STALEMATE ? T.STALEMATE.from : 60} 年以后连续 ${T.STALEMATE ? T.STALEMATE.quiet : 30} 年没有一块地易主、或到第 ${T.ENDLESS_SAFETY} 年仍无人达成时，按得分收场。）`),
    );
  }

  // 霸业开关
  const vicBox = h('div', { class: 'field' });
  function drawVic() {
    const none = !st.victories.length;
    vicBox.replaceChildren(...[
      h('div', { class: 'row' }, '霸业', h('span', { class: 'spacer' }), h('span', { class: 'dim', style: 'font-size:11.5px' }, '达成任意一种即获胜')),
      h('div', { class: 'vics' }, T.VICTORY_ORDER.map((v) => {
        const on = st.victories.includes(v);
        const note = v === 'council' && on && st.seats.length < T.WIN.councilMin ? '两城局不开会' : null;
        return h('button', {
          class: `vic${on ? ' on' : ''}`, title: T.VICTORIES[v].desc,
          onclick: () => { st.victories = on ? st.victories.filter((x) => x !== v) : T.VICTORY_ORDER.filter((x) => x === v || st.victories.includes(x)); changed(); drawVic(); },
        }, icon(VICTORY_ICON[v], 'sm'), h('span', {}, T.VICTORIES[v].name), note ? h('small', {}, note) : null);
      })),
      h('div', { class: 'hint', style: `line-height:1.6;${none && st.mode === 'endless' ? 'color:#f3a797' : ''}` },
        st.mode === 'endless'
          ? (none ? '无尽模式至少要启用一种霸业，不然永远分不出胜负。' : '只有成就霸业才会结束。')
          : `期满仍无人成就霸业，按得分定胜负${none ? '（现在只比得分）' : ''}。`),
      h('div', { class: 'row', style: 'margin-top:10px' }, '决斗裁决', h('span', { class: 'spacer' }),
        h('div', { class: 'seg' }, [[false, '关'], [true, '开']].map(([v, label]) => h('button', { class: !!st.duel === v ? 'on' : '', onclick: () => { st.duel = v; changed(); drawVic(); drawSeats(); } }, label)))),
      h('div', { class: 'row', style: 'margin-top:8px' }, '群雄纪元', h('span', { class: 'spacer' }),
        h('div', { class: 'seg' }, [[false, '关'], [true, '开']].map(([v, label]) => h('button', { class: !!st.era === v ? 'on' : '', onclick: () => { st.era = v; changed(); drawVic(); drawSeats(); } }, label)))),
      T.ERA_LAW_ORDER ? h('div', { class: 'row', style: 'margin-top:10px;flex-wrap:wrap;gap:6px' }, '纪元法则', h('span', { class: 'spacer' }),
        h('div', { class: 'seg', style: 'flex-wrap:wrap' }, T.ERA_LAW_ORDER.map((k) => h('button', {
          class: (st.law || 'none') === k ? 'on' : '', title: T.ERA_LAWS[k].desc,
          onclick: () => { st.law = k; changed(); drawVic(); },
        }, T.ERA_LAWS[k].name)))) : null,
      T.ERA_LAWS?.[st.law || 'none'] && (st.law || 'none') !== 'none' ? h('div', { class: 'hint', style: 'line-height:1.6;color:var(--gold,#d4af37)' }, `${T.ERA_LAWS[st.law].name}：${T.ERA_LAWS[st.law].desc}`) : null,
      st.duel ? h('div', { class: 'hint', style: 'line-height:1.6' }, '决斗裁决：两城交战前，各派一名试炼场冠军（内置程序）真打一场，胜方这一仗战力 ×1.3。') : null,
      st.era ? h('div', { class: 'hint', style: 'line-height:1.6' }, '群雄纪元：每 4 年（第 3、7、11… 年）举办一届试炼大会，各城冠军循环对决，前三名得金币和声望。城里可以建「工坊」让冠军升一档。') : null,
      st.duel || st.era ? h('div', { class: 'hint', style: 'line-height:1.6' }, '冠军：模型席位派同名内置程序，皇上派 Opus，老总管派老兵，新手派新兵，真人自己挑。所有对决都能在史书里点开看录像。') : null,
    ].filter(Boolean));
  }
  drawMode();
  drawVic();

  // 单局 / 系列赛
  const formatBox = h('div', { class: 'field' });
  const seriesBox = seriesSettings(st, () => st.seats.length, () => changed());
  function drawFormat() {
    formatBox.replaceChildren(h('div', { class: 'row' }, '赛制', h('span', { class: 'spacer' }), h('div', { class: 'seg' },
      [['single', '单局'], ['series', '轮换座位系列赛']].map(([k, label]) => h('button', {
        class: st.format === k ? 'on' : '',
        onclick: () => {
          if (st.format === k) return;
          st.format = k;
          // 系列赛要连打很多局，不能有亲自执政的席位
          if (k === 'series' && st.seats.some((x) => x.kind === 'human')) { st.seats = st.seats.map((x) => (x.kind === 'human' ? { kind: 'steward' } : x)); toast('系列赛不能亲自执政，已换成老总管'); }
          startBtn.textContent = k === 'series' ? '开系列赛' : '开 局';
          drawFormat(); drawSeats(); changed();
        },
      }, label)))));
    seriesBox.hidden = st.format !== 'series';
  }
  drawFormat();

  const settings = h('div', { class: 'settings' },
    formatBox,
    seriesBox,
    modeBox,
    vicBox,
    h('label', { class: 'field' }, '种子（同一个种子 = 同一张地图、同一副事件牌）',
      h('div', { class: 'row' }, seedInput, h('button', { class: 'icon-btn', title: '随机一个', onclick: () => { st.seed = Math.random().toString(36).slice(2, 8); seedInput.value = st.seed; changed(); } }, icon('dice')))),
    h('div', { class: 'two' },
      h('label', { class: 'field' }, '温度（所有模型相同）', h('input', { type: 'number', step: 0.1, min: 0, max: 1.5, value: st.temperature, oninput: (e) => { st.temperature = Number(e.target.value); changed(); } })),
      h('label', { class: 'field' }, '单次输出上限（token）', h('input', { type: 'number', step: 500, min: 1000, max: 32000, value: st.maxTokens, oninput: (e) => { st.maxTokens = Number(e.target.value); changed(); } })),
    ),
    h('label', { class: 'field' }, '花费上限（美元，留空不限）', budgetInput,
      h('span', { class: 'hint' }, '花到上限时对局自动暂停，调高上限后可以接着打。')),
    est,
    startBtn,
    usable.length ? null : h('div', { class: 'hint', style: 'line-height:1.7' }, `没有找到可用的模型接入。城邦争霸读取 ${m.home} 下的 .env 和 data/providers.json；在试炼场右上角的「大模型设置」里填好 Key，或启动时设置 CODEARENA_HOME。现在可以先用老总管、见习城主和亲自执政开局。`),
  );

  page.append(h('div', { class: 'divider-title' }, h('span', {}, '召集城主')));
  setTimeout(() => { seatsBox.classList.add('ready'); lineup.classList.add('ready'); }, 900);
  page.append(h('div', { class: 'setup' }, h('div', { class: 'panel pad ornate' }, seatsBox, lineup), h('div', { class: 'panel pad ornate' }, settings)));

  let timer = null;
  function changed() {
    saveSetup(st);
    drawVic();
    drawLineup();
    clearTimeout(timer);
    timer = setTimeout(updateEstimate, 250);
  }
  async function updateEstimate() {
    try {
      seriesBox.refresh();
      if (isSeries(st)) {
        const e = await api('/api/series/estimate', { method: 'POST', body: toConfig(st) });
        est.replaceChildren(...seriesEstimate(e));
        startBtn.disabled = false;
        return;
      }
      const e = await api('/api/estimate', { method: 'POST', body: toConfig(st) });
      const per = `每个模型席位每年 2 次调用（外交 + 决策），每次输入约 ${fmtNum(e.perCallIn)} token（律法约 ${fmtNum(e.rulesTokens)}），输出按 ${fmtNum(e.perCallOut)} 估${e.outFromHistory ? '（这个模型以往的平均输出）' : '（没有这个模型的历史用量；推理模型的思考也算输出，通常远多于此）'}。`;
      const cap = e.budget ? `花到 ${fmtCost(e.budget)} 会自动暂停。` : '';
      est.replaceChildren(...(e.endless
        ? [
          h('div', {}, h('div', { class: 'k' }, '每年约'), h('div', { class: 'v gold' }, e.calls ? fmtCost(e.perYear) : '$0')),
          h('div', {}, h('div', { class: 'k' }, `按 ${e.years} 年估`), h('div', { class: 'v' }, fmtCost(e.cost))),
          h('div', {}, h('div', { class: 'k' }, '每年调用'), h('div', { class: 'v' }, `${Math.round(e.calls / e.years)} 次`)),
          h('div', {}, h('div', { class: 'k' }, '花费上限'), h('div', { class: 'v' }, e.budget ? fmtCost(e.budget) : '不限')),
          h('div', { class: 'note' }, e.calls
            ? `无尽模式没有年数上限，这里按老总管互打的典型长度 ${e.years} 年估；实际可能更短或长得多。${per}${cap}`
            : '没有模型席位，不花钱。'),
        ]
        : [
          h('div', {}, h('div', { class: 'k' }, '模型调用'), h('div', { class: 'v' }, `${e.calls} 次`)),
          h('div', {}, h('div', { class: 'k' }, '预计花费'), h('div', { class: 'v gold' }, fmtCost(e.cost))),
          h('div', {}, h('div', { class: 'k' }, '输入 token'), h('div', { class: 'v' }, fmtNum(e.promptTokens))),
          h('div', {}, h('div', { class: 'k' }, '输出 token'), h('div', { class: 'v' }, fmtNum(e.completionTokens))),
          h('div', { class: 'note' }, e.calls ? `${per}最坏情况（每次都写满上限）约 ${fmtCost(e.worst)}。${cap}` : '没有模型席位，不花钱。'),
        ]));
      startBtn.disabled = false;
    } catch (err) {
      est.replaceChildren(h('div', { class: 'note', style: 'color:#f3a797' }, err.message));
      startBtn.disabled = true;
    }
  }
  async function start() {
    startBtn.disabled = true;
    try {
      if (isSeries(st)) {
        const { id } = await api('/api/series', { method: 'POST', body: toConfig(st) });
        location.hash = `#/s/${id}`;
        return;
      }
      const { id } = await api('/api/games', { method: 'POST', body: toConfig(st) });
      location.hash = `#/g/${id}`;
    } catch (e) {
      toast(e.message, 'bad');
      startBtn.disabled = false;
    }
  }
  drawSeats();
  updateEstimate();

  // 最近对局
  const recent = h('div', { class: 'cards' });
  page.append(h('div', { class: 'divider-title' }, h('span', {}, '最近的史册')), recent);
  const list = await api('/api/games');
  if (!list.length) recent.append(h('div', { class: 'empty' }, '还没有对局。召集几位城主，开第一局吧。'));
  for (const g of list.slice(0, 6)) recent.append(gameCard(g));
  const onGame = () => api('/api/games').then((l) => recent.replaceChildren(...(l.length ? l.slice(0, 6).map(gameCard) : [h('div', { class: 'empty' }, '还没有对局。')]))).catch(() => {});
  bus.addEventListener('year', onGame);
  bus.addEventListener('game', onGame);
  return () => { bus.removeEventListener('year', onGame); bus.removeEventListener('game', onGame); };
}

export function statusBadge(g) {
  const map = {
    running: ['live', `进行中 · 第 ${g.live?.year || g.year} 年${g.live?.phase === 'diplomacy' ? ' · 外交' : g.live?.phase === 'decision' ? ' · 决策' : ''}`],
    waiting: ['wait', `等你下令 · 第 ${g.live?.year || g.year} 年`],
    finished: ['done', '已结束'],
    stopped: ['', '已停止'],
    interrupted: ['bad', '服务重启时中断'],
    paused: ['wait', '网络中断 · 等待自动续跑'],
    error: ['bad', '出错'],
  };
  const [cls, text] = map[g.status] || ['', g.status];
  return h('span', { class: `badge ${cls}` }, h('span', { class: 'dot' }), text);
}

function gameCard(g) {
  const seats = g.seats.slice().sort((a, b) => b.score - a.score);
  const crest = (x) => ({ id: x.id, color: x.color, crest: META?.seats.find((y) => y.id === x.id)?.crest });
  const done = g.status === 'finished';
  const lead = (g.winner && g.seats.find((x) => x.id === g.winner.id)) || seats[0];
  const vtype = g.winner?.type || (done ? 'score' : null);
  const vname = vtype && META ? victoryName(META.tables, vtype) : vtype;
  // 卡片题头：赢家和霸业；没下完的局写谁暂居首位
  const title = lead ? h('div', { class: 'gtitle' },
    shield(crest(lead), 24),
    h('div', {},
      h('b', {}, lead.name, done ? ' 称霸' : ' 暂居首位'),
      h('div', { class: 'gsub' }, vtype ? h('span', { class: 'row', style: 'gap:4px' }, icon(VICTORY_ICON[vtype] || 'crown', 'sm'), `${vname} · 第 ${g.winner?.year || g.year - 1} 年`) : `打到第 ${g.year} 年`),
    )) : null;
  return h('a', { class: 'gcard', href: `#/g/${g.id}`, style: lead ? `--c:${lead.color}` : null },
    h('div', { class: 'top' }, statusBadge(g), h('span', { class: 'spacer' }), h('span', { class: 'when' }, ago(g.createdAt))),
    title,
    h('div', { class: 'standing' }, seats.map((x, i) => h('div', { class: `r${x.alive ? '' : ' out'}` },
      h('span', { class: 'rk' }, i + 1),
      shield(crest(x), 18),
      h('span', { class: 'nm' }, x.name, h('small', { title: x.label }, String(x.label).split('/').pop())),
      h('span', { class: 'sc' }, x.score),
    ))),
    g.series ? h('div', { class: 'row', style: 'gap:6px' }, h('span', { class: 'chip gold', title: '这局属于一个轮换座位系列赛' }, `系列赛 · 第 ${g.series.round} 轮第 ${g.series.rotation + 1} 局`)) : null,
    h('div', { class: 'row dim gfoot' }, g.endless ? h('span', { class: 'row', style: 'gap:4px' }, icon('endless', 'sm'), `无尽 · 种子 ${g.seed}`) : `${g.years} 年 · 种子 ${g.seed}`, h('span', { class: 'spacer' }), g.cost ? fmtCost(g.cost) : ''),
  );
}

// —— 编年史馆 ——
async function gamesPage(view) {
  await meta();
  const page = h('div', { class: 'page' });
  view.append(page);
  page.append(h('div', { class: 'row', style: 'margin-bottom:18px' }, h('h1', { class: 'h1' }, '编年史馆'), h('span', { class: 'spacer' }), h('a', { class: 'btn gold', href: '#/' }, '开新局')));
  const sBox = h('div', { class: 'cards' });
  const sWrap = h('div', { hidden: true }, sBox, h('div', { class: 'divider-title' }, h('span', {}, '单局')));
  const box = h('div', { class: 'cards' });
  let hideSeries = false;
  try { hideSeries = localStorage.getItem('cs.hideSeriesGames') === '1'; } catch {}
  const toggle = h('label', { class: 'row dim', style: 'gap:6px;font-size:13px;margin:-6px 0 14px;cursor:pointer' },
    h('input', { type: 'checkbox', checked: hideSeries, onchange: (e) => { hideSeries = e.target.checked; try { localStorage.setItem('cs.hideSeriesGames', hideSeries ? '1' : '0'); } catch {} draw(); } }),
    '隐藏系列赛里的单局');
  page.append(sWrap, toggle, box);
  const draw = async () => {
    const [list, series] = await Promise.all([api('/api/games'), api('/api/series').catch(() => [])]);
    sWrap.hidden = !series.length;
    toggle.hidden = !series.length;
    sBox.replaceChildren(...series.map(seriesCard));
    const shown = hideSeries ? list.filter((g) => !g.series) : list;
    box.replaceChildren(...(shown.length ? shown.map(gameCard) : [h('div', { class: 'empty' }, '还没有对局。')]));
  };
  await draw();
  const on = () => draw().catch(() => {});
  bus.addEventListener('game', on);
  bus.addEventListener('year', on);
  bus.addEventListener('series', on);
  return () => { bus.removeEventListener('game', on); bus.removeEventListener('year', on); bus.removeEventListener('series', on); };
}

// —— 律法 ——
async function rulesPage(view) {
  const { text } = await api('/api/rules');
  const page = h('div', { class: 'page codex' });
  const prose = h('div', { class: 'prose', html: mdLite(text) });
  // 左侧目录：点了平滑滚到那一章，读到哪一章就点亮哪一章
  const heads = [...prose.querySelectorAll('h2')];
  const links = heads.map((el, i) => {
    el.id = `law-${i + 1}`;
    const m = el.textContent.match(/^([一二三四五六七八九十]+)、(.*?)(（.*）)?$/);
    return h('a', { href: '#/rules', onclick: (e) => { e.preventDefault(); el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); } },
      h('span', { class: 'n' }, m ? m[1] : i + 1), h('span', { class: 't' }, m ? m[2] : el.textContent));
  });
  const toc = h('nav', { class: 'toc', 'aria-label': '律法目录' }, h('div', { class: 'eyebrow' }, 'Contents'), h('div', { class: 'toc-title' }, '目 录'), links);
  page.append(toc, h('div', { class: 'panel pad ornate law' },
    h('div', { class: 'eyebrow', style: 'margin-bottom:6px' }, 'The Law of the Isle'),
    h('div', { class: 'hint', style: 'margin-bottom:18px' }, '这就是每次调用时作为 system 提示逐字发给每位城主的规则全文。'),
    prose));
  view.append(page);
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const i = heads.indexOf(en.target);
      links.forEach((a, j) => a.classList.toggle('on', j === i));
    }
  }, { rootMargin: '-80px 0px -70% 0px' });
  heads.forEach((el) => io.observe(el));
  return () => io.disconnect();
}

export function mdLite(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = [];
  let list = false, code = false, buf = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) {
      if (code) { out.push(`<pre>${esc(buf.join('\n'))}</pre>`); buf = []; code = false; } else { if (list) { out.push('</ul>'); list = false; } code = true; }
      continue;
    }
    if (code) { buf.push(line); continue; }
    const li = line.match(/^(\s*)- (.*)$/);
    if (li) {
      if (!list) { out.push('<ul>'); list = true; }
      out.push(`<li${li[1].length ? ' style="margin-left:18px"' : ''}>${inline(li[2])}</li>`);
      continue;
    }
    if (list) { out.push('</ul>'); list = false; }
    if (line.startsWith('# ')) out.push(`<h1>${inline(line.slice(2))}</h1>`);
    else if (line.startsWith('## ')) out.push(`<h2>${inline(line.slice(3))}</h2>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('\n');
}

connect();
api('/api/usage').then(setUsage).catch(() => {});
route();
