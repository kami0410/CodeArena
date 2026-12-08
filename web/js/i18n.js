// 零依赖中/英双语切换（与群岛争霸共享 localStorage['ashen.lang']）。
// 仅在 EN 模式下启用轻量级 DOM 字典翻译；中文模式下零开销、不改动任何文本。
const KEY = 'ashen.lang';
const getLang = () => { try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'zh'; } catch { return 'zh'; } };

const EXACT = {
  '灰烬群岛': 'Ashen Isles',
  '灰烬群岛 · AI角斗场': 'Ashen Isles · CodeArena',
  '试炼场': 'Arena', '群岛争霸': 'City-State', '群英殿': 'Legends',
  '大厅': 'Home', '新赛季': 'New Season', '赛季': 'Seasons', '快速对战': 'Quick Match',
  '亲自上场': 'Play', '擂台': 'Champions', '导入': 'Import', '画面': 'Display',
  '开始试炼赛季': 'Start AI Season', '选模式和选手，看 AI 一代代进化': 'Pick a mode & models, watch AI code evolve across generations',
  '大模型当城主：写信、结盟、背刺': 'LLMs rule city-states: diplomacy, alliances & betrayal',
  '挑战擂主': 'Challenge Champions', 'Claude Opus 5.5 的冠军程序': 'Face Opus 5.5 & Neural-Network bosses',
  '闯关试炼': 'Trial Ladders', '一关关打上去，解锁成就和称号': 'Climb the ladder, unlock achievements & titles',
  '用键盘和 AI 打一局': 'Take the controls and duel any AI bot',
  '两边战绩合在一张榜上': 'Unified Weng-Lin leaderboard across both worlds',
  '灰烬纪元 · 第一季': 'ASHEN ERA · SEASON I',
  'AI 写代码上擂台，AI 写信争天下': 'AI writes code for the arena, and letters for the throne',
  '座试炼场': 'Arenas', '位预设选手': 'Fighters', '个赛季': 'Seasons', '向下探索': 'Explore',
  '岛上热点': 'Island Highlights', '最近战况': 'Recent Activity',
  '坦克对决': 'Tank Duel', '光轨对决': 'Light Cycles', '爆破迷宫': 'Bomb Maze', '机甲足球': 'Mecha Soccer',
  '星域争霸': 'Planet Wars', '贪吃蛇对决': 'Snake Duel', '灵晶采集': 'Crystal Harbor', '遗迹迷雾': 'Relic Fog', '毒沼乱斗': 'Poison Brawl',
  '铁卫演武场': 'Iron Grounds', '星痕回廊': 'Light Lanes', '矿坑爆破所': 'Blast Pit', '傀儡球赛': 'Golem Pitch',
  '浮空航线': 'Sky Routes', '灵蛇毒沼': 'Serpent Court', '灵晶矿湾': 'Crystal Harbor', '迷雾遗迹': 'Relic Fog',
  '新兵': 'Rookie', '老兵': 'Veteran', '神经网络': 'Neural Net', '擂主': 'Champion', '超限': 'Apex NN', '见习': 'Novice', '老练': 'Veteran', '宗师': 'Master',
  '全部': 'All', '两线都有': 'Dual-Line', '含内置': 'Incl. Built-ins',
  '真人领主生涯档案': 'My Ashen Lord Record', '改称呼': 'Edit Profile', '综合': 'OVR', '单线': 'Single',
  '胜平负': 'W-D-L', '胜率': 'Win Rate', '赛季 · 冠军': 'Seasons · Titles', '对局 · 夺魁': 'Games · Wins', '夺魁率': 'Win Rate', '平均名次分': 'Avg Rank',
  '还没在试炼场写过代码': 'No Arena matches yet', '还没在群岛争霸当过城主': 'No City-State games yet',
  '结果': 'Result', '比分/成绩': 'Score', '时长': 'Duration', '地图种子': 'Map Seed', '平局': 'Draw',
  '再挑战一次': 'Rematch', '换张地图再打一局': 'New Seed Match', '交换位置': 'Swap Sides', '复制战报/种子': 'Copy Report / Seed', '高光跳转：': 'Highlights:',
  '← 回到赛季': '← Back to Season', '空格 播放/暂停，← → 快退/快进 5 秒': 'Space: Play/Pause · ←/→: Seek ±5s',
  '规则': 'Rules', '取消': 'Cancel', '保存': 'Save', '关闭': 'Close', '确定': 'Confirm', '删除': 'Delete',
  '已完赛': 'Finished', '进行中': 'Running', '已结束': 'Finished', '暂停中': 'Paused', '已停止': 'Stopped',
  '日课': 'Daily', '已通关': 'Cleared', '争霸': 'City', '试炼': 'Arena',
  '标准试炼': 'Standard Trial', '疾风试炼': 'Swift Trial (1.2×)', '镜像试炼': 'Mirror Trial', '群岛特训': 'Island Drill',
  '大模型设置': 'LLM Settings', '读取中…': 'Loading…', '已就绪': 'Ready', '未配置': 'Unconfigured',
};

const PATTERNS = [
  [/^(.+?) · 巅峰实况（神经网络 vs Opus）$/, (_, m) => `${EXACT[m] || m} · LIVE (NN vs Opus)`],
  [/^周([一二三四五六日])每日挑战 · (.+?)(?: · (.+))?$/, (_, d, m, th) => `Daily (${({ 一: 'Mon', 二: 'Tue', 三: 'Wed', 四: 'Thu', 五: 'Fri', 六: 'Sat', 日: 'Sun' })[d]}) · ${EXACT[m] || m}${th ? ` · ${EXACT[th] || th}` : ''}`],
  [/^点击应战 · 当前连胜 (\d+) 天$/, 'Play Now · Streak: $1d'],
  [/^今日已过关 · 当前连胜 (\d+) 天$/, 'Cleared Today · Streak: $1d'],
  [/^试炼闯关 $/, 'Trials '], [/^剧本通关 $/, 'Scenarios '], [/^成就解锁 $/, 'Achievements '], [/^日课连胜 $/, 'Daily Streak '],
  [/^(\d+) 天$/, '$1d'],
  [/^个赛季 · (\d+) 完赛$/, 'Seasons · $1 Done'],
  [/^第 (\d+) 年$/, 'Year $1'], [/^第 (\d+) 名$/, '#$1'],
  [/^(.+?) 胜$/, '$1 Wins'],
  [/^(\d+) tick（([\d.]+) 秒）$/, '$1 ticks ($2s)'],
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
  document.title = 'Ashen Isles · CodeArena';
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
