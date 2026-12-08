// 群岛争霸 3 步新手引导（首次访问自动弹出，支持中/英双语，顶栏「?」可随时重开）
const SEEN = 'ashen.cs.guided.v1';
const isEn = () => { try { return localStorage.getItem('ashen.lang') === 'en'; } catch { return false; } };

const STEPS = {
  zh: [
    {
      kicker: '群岛争霸 · 1 / 3',
      title: '每年两步：先外交，再下令',
      body: '每一年分两个阶段：① 外交阶段——向其他城主写信、提议通商/互不侵犯/同盟/交易或发起列国议案；② 决策阶段——设定税率、建造、招兵、殖民、施法与出兵。所有城主同时提交、同时结算。',
      tip: '你的对手包括 AI「皇上」（46 维神经网络，会读信、算账、合纵甚至背刺）和大模型城主。',
    },
    {
      kicker: '核心生存与六种霸业 · 2 / 3',
      title: '先防断粮，再选霸业路线',
      body: '断粮时士兵会率先逃散，民心跌破 40 产出大跌。赢下群岛不止靠武力一统——星界飞升、万邦来朝、列国盟主、圣堂传教、商路垄断，任意达成一项即可封王！',
      tip: '亲自执政时，王座顶部有「首席参谋」实时预警，表单底部有「沙盘推演」帮你算清收支。',
    },
    {
      kicker: '推荐开局 · 3 / 3',
      title: '8 个剧情剧本 + 5 种纪元法则',
      body: '第一次玩强烈建议在议事厅下方直接点选第 1 关剧本「残城复兴」上手；熟悉后可开启「龙息狂潮」「铁血寒冬」「黄金航路」等纪元法则，或拉上多位「皇上」来一场 6 国乱战！',
      tip: '随时点顶栏「?」按钮可再次查看本引导。',
    },
  ],
  en: [
    {
      kicker: 'CITY-STATE CONQUEST · 1 / 3',
      title: 'Two Simultaneous Phases Each Year',
      body: 'Every year has two simultaneous phases: (1) Diplomacy — send letters, propose pacts, alliances, trades, or council motions; (2) Orders — set tax, build, recruit, claim, cast spells, and march. All lords resolve together.',
      tip: 'Your rivals include the 46-feature Neural Emperor, who reads letters, forms coalitions, and can betray.',
    },
    {
      kicker: 'SURVIVAL & 6 VICTORIES · 2 / 3',
      title: 'Avoid Famine, Then Chase Any Victory',
      body: 'Starvation causes troops to desert first, and low stability slashes output. You can win not only by Conquest, but also Arcane Ascension, Renown, Council Seals, Faith, or Trade Monopoly.',
      tip: 'During human turns, check the Royal Advisor banner and live Sandbox Preview before sealing orders.',
    },
    {
      kicker: 'RECOMMENDED START · 3 / 3',
      title: '8 Scenarios & 5 Era Laws',
      body: 'Start with Scenario #1 "Ashes of Rebirth" below to learn the ropes fast. Once ready, try Era Laws like Dragon Tide or Iron Winter, or challenge multiple Emperors in a 6-city showdown!',
      tip: 'Click the "?" button in the top bar anytime to reopen this guide.',
    },
  ],
};

function openGuide() {
  if (document.getElementById('ashen-cs-guide')) return;
  const en = isEn();
  const list = en ? STEPS.en : STEPS.zh;
  let idx = 0;

  const back = document.createElement('div');
  back.id = 'ashen-cs-guide';
  back.style.cssText = 'position:fixed;inset:0;z-index:120;display:grid;place-items:center;padding:16px;background:rgba(8,6,11,0.8);';

  const card = document.createElement('div');
  card.style.cssText = 'width:min(510px,100%);padding:24px 26px;border-radius:14px;background:linear-gradient(180deg,#1a1620,#110e15);border:1px solid rgba(240,198,101,0.4);box-shadow:0 24px 64px rgba(0,0,0,0.85),inset 0 1px 0 rgba(255,240,200,0.18);color:#efe6d5;';
  back.appendChild(card);

  const close = () => {
    try { localStorage.setItem(SEEN, '1'); } catch {}
    back.remove();
    window.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  window.addEventListener('keydown', onKey);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });

  const render = () => {
    const s = list[idx];
    const last = idx === list.length - 1;
    card.innerHTML = `
      <div style="font-size:11px;letter-spacing:.22em;color:#f0c665;font-weight:700;margin-bottom:8px">${s.kicker}</div>
      <h2 style="margin:0 0 12px;font-size:21px;line-height:1.35;color:#fff5df">${s.title}</h2>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.75;color:#d6cbb8">${s.body}</p>
      <div style="padding:10px 12px;border-radius:8px;background:rgba(240,198,101,0.08);border-left:2px solid #f0c665;font-size:12.5px;color:#ebd39d;margin-bottom:18px">${s.tip}</div>
      <div style="display:flex;align-items:center;gap:8px">
        <div style="display:flex;gap:6px">${list.map((_, i) => `<span style="width:${i === idx ? 18 : 7}px;height:7px;border-radius:99px;background:${i === idx ? '#f0c665' : 'rgba(255,255,255,0.18)'};transition:width .2s"></span>`).join('')}</div>
        <span style="flex:1"></span>
        <button data-act="skip" class="btn sm ghost">${en ? 'Skip' : '跳过'}</button>
        ${idx > 0 ? `<button data-act="prev" class="btn sm ghost">${en ? 'Back' : '上一步'}</button>` : ''}
        <button data-act="next" class="btn sm gold">${last ? (en ? 'Enter Council Hall' : '进入议事厅') : (en ? 'Next →' : '下一步 →')}</button>
      </div>`;
    card.querySelector('[data-act="skip"]').onclick = close;
    const prev = card.querySelector('[data-act="prev"]');
    if (prev) prev.onclick = () => { idx--; render(); };
    card.querySelector('[data-act="next"]').onclick = () => { if (last) close(); else { idx++; render(); } };
  };

  render();
  document.body.appendChild(back);
}

function init() {
  const btn = document.getElementById('guide-pill');
  if (btn) btn.addEventListener('click', openGuide);
  try {
    if (!localStorage.getItem(SEEN)) setTimeout(openGuide, 650);
  } catch {}
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
