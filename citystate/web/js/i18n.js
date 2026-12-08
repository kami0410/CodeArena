// 群岛争霸零依赖中/英双语切换（与试炼场共享 localStorage['ashen.lang']）。
const KEY = 'ashen.lang';
const getLang = () => { try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'zh'; } catch { return 'zh'; } };

const EXACT = {
  '灰烬群岛': 'Ashen Isles', '群岛争霸': 'City-State', '试炼场': 'Arena', '群英殿': 'Legends',
  '议事厅': 'Council Hall', '编年史馆': 'Chronicles', '城主榜': 'Rankings', '律法': 'Rules',
  '大模型': 'LLM', '老总管': 'Steward', '皇上': 'Emperor', '见习城主': 'Rookie', '亲自执政': 'Human',
  '模式': 'Mode', '限年': 'Timed', '无尽': 'Endless', '年数': 'Years', '年': 'yrs',
  '霸业': 'Victories', '达成任意一种即获胜': 'First to achieve any wins',
  '武功一统': 'Conquest', '星界飞升': 'Arcane Ascension', '万邦来朝': 'Renown', '列国盟主': 'Council', '圣堂传教': 'Faith', '商路垄断': 'Trade', '史书定论': 'Score',
  '决斗裁决': 'Trial Duels', '群雄纪元': 'Champions Era', '纪元法则': 'Era Law', '开': 'On', '关': 'Off',
  '标准纪元': 'Standard Era', '龙息狂潮': 'Dragon Tide', '铁血寒冬': 'Iron Winter', '黄金航路': 'Golden Sea', '秘法潮汐': 'Arcane Surge',
  '赛制': 'Format', '单局': 'Single', '轮换座位系列赛': 'Rotated Series',
  '开战': 'Start Game', '开始对局': 'Start Game', '停止': 'Stop', '删除': 'Delete', '继续': 'Resume',
  '终局': 'Finale', '无尽模式': 'Endless', '换模型继续': 'Switch Model', '取消自动续跑': 'Cancel Auto',
  '复制史书战报': 'Copy Chronicle', '首席参谋 · 本年建言': 'Royal Advisor · Counsel',
  '外交': 'Diplomacy', '决策': 'Orders', '等你下令': 'Your Turn', '封缄寄出': 'Send Letters', '盖印下令': 'Issue Orders',
  '书信': 'Letters', '提议': 'Offers', '思路': 'Notes', '写一封信': 'Write Letter',
  '同盟': 'Alliance', '互不侵犯': 'Non-Aggression', '通商': 'Trade Pact', '当年交战': 'At War',
  '残城复兴': 'Ashes of Rebirth', '两王夹击': 'Between Two Kings', '屠龙令': 'Dragonbane', '盟主之路': 'Path of the League',
  '星门竞速': 'Stargate Race', '龙焰纪元': 'Age of Dragonfire', '万商之海': 'Sea of Merchants', '灰烬圣约': 'Ashen Covenant',
  '编年史': 'Chronicle', '城邦': 'Cities', '外交与书信': 'Diplomacy', '关系网': 'Relations', '霸业进度': 'Victories', '趋势': 'Trends',
  '迷雾中': 'Fog of War', '进行中': 'Running', '暂停中': 'Paused', '已停止': 'Stopped', '已结束': 'Finished',
};

const PATTERNS = [
  [/^第 (\d+) 年$/, 'Year $1'],
  [/^共 (\d+) 年$/, '$1 Years'],
  [/^法则 · (.+)$/, (_, name) => `Law · ${EXACT[name] || name}`],
  [/^剧本 · (.+)$/, (_, name) => `Scenario · ${EXACT[name] || name}`],
  [/^从第 (\d+) 年继续$/, 'Resume Year $1'],
  [/^今日 (.+?) · 累计 (.+?) · (\d+) 次调用$/, 'Today $1 · Total $2 · $3 calls'],
];

function translateText(s) {
  if (!s || !/[\u4e00-\u9fff]/.test(s)) return null;
  const trimmed = s.trim();
  if (EXACT[trimmed]) return s.replace(trimmed, EXACT[trimmed]);
  for (const [re, rep] of PATTERNS) {
    if (re.test(trimmed)) return s.replace(trimmed, trimmed.replace(re, rep));
  }
  return null;
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA', 'INPUT']);
function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) {
    const t = translateText(root.nodeValue);
    if (t != null && t !== root.nodeValue) root.nodeValue = t;
    return;
  }
  if (root.nodeType !== 1 || SKIP.has(root.tagName)) return;
  if (root.title) { const tt = translateText(root.title); if (tt) root.title = tt; }
  for (let c = root.firstChild; c; c = c.nextSibling) walk(c);
}

function init() {
  const cur = getLang();
  const pill = document.getElementById('lang-pill');
  if (pill) {
    pill.textContent = cur === 'en' ? '中文' : 'EN';
    pill.title = cur === 'en' ? '切换为中文' : 'Switch to English';
    pill.addEventListener('click', () => {
      try { localStorage.setItem(KEY, cur === 'en' ? 'zh' : 'en'); } catch {}
      location.reload();
    });
  }
  if (cur !== 'en') return;
  document.documentElement.lang = 'en';
  document.title = 'City-State Conquest · Ashen Isles';
  walk(document.body);
  const obs = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'characterData') walk(m.target);
      else for (const n of m.addedNodes) walk(n);
    }
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
