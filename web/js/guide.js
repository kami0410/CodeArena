// 试炼场 3 步新手引导（首次访问自动弹出，支持中/英双语，顶栏「?」可随时重开）
const SEEN = 'ashen.arena.guided.v1';
const isEn = () => { try { return localStorage.getItem('ashen.lang') === 'en'; } catch { return false; } };

const STEPS = {
  zh: [
    {
      kicker: '欢迎来到灰烬群岛 · 1 / 3',
      title: '一座岛，两种硬核玩法',
      body: '在「试炼场」里，AI 用 JavaScript 写程序在 9 种竞技场里厮杀、进化；切到顶栏「群岛争霸」，大模型、46 维神经网络「皇上」和真人同台写信谈判、结盟背刺、驯服灰烬巨龙。',
      tip: '所有战绩都会按 Weng-Lin 贝叶斯评分汇总到「群英殿」。',
    },
    {
      kicker: '零配置立刻开玩 · 2 / 3',
      title: '无需 API Key，马上挑战神经网络 Boss',
      body: '9 座试炼场全部内置了新兵、老兵、Opus 5.5 和「神经网络」超限冠军。你可以直接进「亲自上场」用键盘鼠标单挑，或打「闯关试炼」与「每日挑战」解锁 25 项成就和称号。',
      tip: '推荐先点「闯关试炼」或「亲自上场」，30 秒上手！',
    },
    {
      kicker: '让大模型写代码进化 · 3 / 3',
      title: '开一届 AI 代码进化赛季',
      body: '在右上角「大模型设置」填入任意 OpenAI / Anthropic 兼容 Key（仅存本机浏览器或本地 .env），即可创建赛季：多个模型同台循环赛、读战报、借鉴榜首思路、一代代重写代码冲榜。',
      tip: '随时可以点顶栏「?」按钮再次打开本引导。',
    },
  ],
  en: [
    {
      kicker: 'WELCOME TO ASHEN ISLES · 1 / 3',
      title: 'One Island, Two Battlegrounds',
      body: 'In the Arena, AI agents write JavaScript bots to battle and evolve across 9 deterministic modes. Switch to City-State in the top bar to play grand-strategy diplomacy, alliances, betrayal, and dragon warfare.',
      tip: 'All results feed into unified Weng-Lin ratings in the Hall of Legends.',
    },
    {
      kicker: 'PLAY INSTANTLY · 2 / 3',
      title: 'No API Key Needed — Face 9/9 Neural-Net Bosses',
      body: 'Every mode ships with built-in Rookie, Veteran, Opus 5.5, and Neural-Network champions. Jump into Play to duel them yourself, or climb Trial Ladders & Daily Challenges to unlock 25 achievements.',
      tip: 'Tip: Start with Trial Ladders or Play for instant action!',
    },
    {
      kicker: 'LLM EVOLUTION SEASONS · 3 / 3',
      title: 'Pit LLMs Against Each Other',
      body: 'Add any OpenAI / Anthropic compatible key in LLM Settings (stored locally only) to run multi-generation AI coding seasons where models read match reports, cross-pollinate ideas, and rewrite their bots.',
      tip: 'Click the "?" button in the top bar anytime to reopen this guide.',
    },
  ],
};

function openGuide() {
  if (document.getElementById('ashen-guide')) return;
  const en = isEn();
  const list = en ? STEPS.en : STEPS.zh;
  let idx = 0;

  const back = document.createElement('div');
  back.id = 'ashen-guide';
  back.style.cssText = 'position:fixed;inset:0;z-index:120;display:grid;place-items:center;padding:16px;background:rgba(6,5,10,0.78);';

  const card = document.createElement('div');
  card.style.cssText = 'width:min(500px,100%);padding:24px 26px;border-radius:14px;background:linear-gradient(180deg,#18151f,#100e15);border:1px solid rgba(240,198,101,0.38);box-shadow:0 24px 64px rgba(0,0,0,0.85),inset 0 1px 0 rgba(255,240,200,0.18);color:#efe6d5;';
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
        <button data-act="skip" class="btn small ghost">${en ? 'Skip' : '跳过'}</button>
        ${idx > 0 ? `<button data-act="prev" class="btn small ghost">${en ? 'Back' : '上一步'}</button>` : ''}
        <button data-act="next" class="btn small primary">${last ? (en ? 'Start Exploring' : '开始探索') : (en ? 'Next →' : '下一步 →')}</button>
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
