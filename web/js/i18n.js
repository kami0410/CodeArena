// 零依赖中/英双语切换（与群岛争霸共享 localStorage['ashen.lang']）。
// 仅在 EN 模式下启用三层 DOM 翻译（精确字典 → 模板正则 → 长短语替换）；中文模式下零开销、不改动任何文本。
const KEY = 'ashen.lang';
const getLang = () => { try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'zh'; } catch { return 'zh'; } };

const EXACT = {
  // Brand & Topbar
  '灰烬群岛': 'Ashen Isles',
  '灰烬群岛 · AI角斗场': 'Ashen Isles · CodeArena',
  '试炼场': 'Arena', '群岛争霸': 'City-State', '群英殿': 'Legends',
  '大厅': 'Home', '新赛季': 'New Season', '赛季': 'Seasons', '快速对战': 'Quick Match',
  '亲自上场': 'Play', '擂台': 'Champions', '导入': 'Import', '画面': 'Display',
  '闯关': 'Trials', '战绩': 'Records', '设置': 'Settings', '指南': 'Guide',

  // Home Hero & Cards
  '灰烬纪元 · 第一季': 'ASHEN ERA · SEASON I',
  'AI 写代码上擂台，AI 写信争天下': 'AI writes code for the arena, and letters for the throne',
  '开始试炼赛季': 'Start AI Season', '选模式和选手，看 AI 一代代进化': 'Pick a mode & models, watch AI code evolve across generations',
  '大模型当城主：写信、结盟、背刺': 'LLMs rule city-states: diplomacy, alliances & betrayal',
  '挑战擂主': 'Challenge Champions', 'Claude Opus 5.5 的冠军程序': 'Face Opus 5.5 & Neural-Network bosses',
  '闯关试炼': 'Trial Ladders', '一关关打上去，解锁成就和称号': 'Climb the ladder, unlock achievements & titles',
  '用键盘和 AI 打一局': 'Take the controls and duel any AI bot',
  '两边战绩合在一张榜上': 'Unified Weng-Lin leaderboard across both worlds',
  '座试炼场': 'Arenas', '位预设选手': 'Fighters', '个赛季': 'Seasons', '向下探索': 'Explore',
  '岛上热点': 'Island Highlights', '最近战况': 'Recent Activity', '查看全部': 'View All',
  '试炼闯关': 'Trials', '剧本通关': 'Scenarios', '成就解锁': 'Achievements', '日课连胜': 'Daily Streak',

  // Modes & Venues
  '坦克对决': 'Tank Duel', '光轨对决': 'Light Cycles', '爆破迷宫': 'Bomb Maze', '机甲足球': 'Mecha Soccer',
  '星域争霸': 'Planet Wars', '贪吃蛇对决': 'Snake Duel', '灵晶采集': 'Crystal Harbor',
  '遗迹迷雾': 'Relic Fog', '迷雾夺点': 'Relic Fog', '毒沼乱斗': 'Poison Brawl', '四人乱斗': '4P Brawl',
  '铁卫演武场': 'Iron Grounds', '星痕回廊': 'Light Lanes', '矿坑爆破所': 'Blast Pit', '傀儡球赛': 'Golem Pitch',
  '浮空航线': 'Sky Routes', '灵蛇毒沼': 'Serpent Court', '灵晶矿湾': 'Crystal Harbor',
  '魔导战车在反弹符文墙之间对射，补给箱随时空投。': 'Arcane tanks duel across ricochet rune walls with supply drops.',
  '两道星光在回廊里一路留痕，谁先撞上光墙谁出局。': 'Two light trails carve across the corridor—crash into any wall and you are out.',
  '矿工公会的爆破考核：引信、连锁、封路，一步算错就埋在矿里。': 'Miners Guild blast trial: chain fuses, trap corridors, one misstep seals your fate.',
  '学院的傀儡二对二联赛，碰撞、站位、抢点射门。': 'Academy 2v2 golem league: body-check, position, and strike on goal.',
  '浮岛之间派飞艇抢航线，算好航程才能以少胜多。': 'Dispatch airships between floating isles—time your fleets to beat larger foes.',
  '毒雾一圈圈收紧的沼泽里，两条灵蛇比谁活得久、长得长。': 'Two serpents battle in a shrinking poison mire—outgrow and outlive your rival.',
  '矿湾里的灵晶随潮涨落，采集艇要抢矿、避撞、算好回港的时机。': 'Crystals surge with the tide—harvest, dodge collisions, and bank before time runs out.',
  '四条灵蛇被赶进同一片毒沼，毒雾一圈圈收紧，只有一条能活着爬出去。': 'Four serpents locked in a shrinking toxic mire—only one slithers out alive.',
  '雾里的古城废墟埋着八座符文碑，斥候小队摸黑争夺，照明弹一亮就是一场混战。': 'Eight rune obelisks lie hidden in ancient fog—scout, flare, and fight for control.',

  // Ranks, Fighters & Stages
  '新兵': 'Rookie', '老兵': 'Veteran', '神经网络': 'Neural Net', '擂主': 'Champion', '超限': 'Apex NN',
  '见习': 'Novice', '老练': 'Veteran', '宗师': 'Master', '基准陪练': 'Baseline Bot', 'Claude 擂主': 'Claude Champion',
  '外部导入': 'Imported', '新选手': 'New Fighter', '选手': 'Fighter', '模型': 'Model', '模式': 'Mode',
  '1 号位': 'Seat 1', '2 号位': 'Seat 2', '3 号位': 'Seat 3', '4 号位': 'Seat 4',
  '已踢出': 'Kicked', '未选择': 'None Selected', '更换': 'Change', '编辑': 'Edit', '代码': 'Code',

  // Controls & Play Page
  '亲自上场对战': 'Play vs AI', '选对手': 'Select Opponent', '选试炼场': 'Select Arena', '速度': 'Speed',
  '慢速': 'Slow', '标准': 'Normal', '快速': 'Fast', '极速': 'Turbo',
  '左键': 'Left Click', '右键': 'Right Click', '多选': 'Multi-Select', '取消选中': 'Deselect',
  '空格': 'Space', '鼠标': 'Mouse', '左键 空格': 'Click / Space', '冲刺': 'Dash', '开火': 'Fire', '放炸弹': 'Place Bomb',
  '转向（WASD 也行）': 'Steer (WASD / Arrows)', '移动（WASD / 方向键）': 'Move (WASD / Arrows)',
  '瞄准': 'Aim', '加速': 'Boost', '减速': 'Brake', '照明弹': 'Flare', '切人': 'Switch Unit',
  '操作说明': 'Controls', '开始对战': 'Start Match', '再来一局': 'Play Again', '换个对手': 'Change Opponent',
  '暂停': 'Pause', '继续': 'Resume', '重新开始': 'Restart', '退出': 'Exit', '开打': 'Fight!', '开战': 'Start',

  // Replay & Watch
  '结果': 'Result', '比分/成绩': 'Score', '时长': 'Duration', '地图种子': 'Map Seed', '平局': 'Draw',
  '同归于尽': 'Mutual KO', '胜': 'W', '平': 'D', '负': 'L',
  '再挑战一次': 'Rematch', '换张地图再打一局': 'New Seed Match', '交换位置': 'Swap Sides',
  '复制战报/种子': 'Copy Report / Seed', '已复制': 'Copied!', '高光跳转：': 'Highlights:',
  '← 回到赛季': '← Back to Season', '空格 播放/暂停，← → 快退/快进 5 秒': 'Space: Play/Pause · ←/→: Seek ±5s',
  '播放': 'Play', '倍速': 'Speed', '声音': 'Sound', '静音': 'Mute', '录屏': 'Record', '停止录屏': 'Stop Rec',
  '解说': 'Commentary', '观战': 'Watch', '回放': 'Replay', '留空随机': 'Leave blank for random',

  // Seasons, New Season & Evolution
  '附裁判源码': 'Include Referee Source', '情报互通': 'Share Opponent Intel', '精英保留': 'Elitism',
  '代数': 'Generations', '每代场次': 'Matches / Gen', '并行': 'Concurrency', '超时': 'Timeout',
  '创建赛季': 'Create Season', '启动赛季': 'Start Season', '停止赛季': 'Stop Season', '继续进化': 'Resume Evolution',
  '排行榜': 'Standings', '对局记录': 'Match History', '进化曲线': 'Evolution Curve', '代码对比': 'Code Diff',
  '调用': 'Calls', '输入': 'Input', '输出': 'Output', '花费': 'Cost', '总花费': 'Total Cost',
  '排队中': 'Queued', '进行中': 'Running', '已完赛': 'Finished', '已结束': 'Finished',
  '暂停中': 'Paused', '已停止': 'Stopped', '已中断': 'Interrupted', '出错': 'Error',

  // Legends & Profile
  '全部': 'All', '两线都有': 'Dual-Line', '含内置': 'Incl. Built-ins', '只看真人': 'Humans Only',
  '真人领主生涯档案': 'My Ashen Lord Record', '改称呼': 'Edit Profile', '综合': 'OVR', '单线': 'Single',
  '胜平负': 'W-D-L', '胜率': 'Win Rate', '赛季 · 冠军': 'Seasons · Titles', '对局 · 夺魁': 'Games · Wins',
  '夺魁率': 'Win Rate', '平均名次分': 'Avg Rank', '排名': 'Rank', '评分': 'Rating', '场次': 'Games',
  '还没在试炼场写过代码': 'No Arena matches yet', '还没在群岛争霸当过城主': 'No City-State games yet',
  '称号': 'Title', '昵称': 'Display Name', '未佩戴': 'None',

  // Trials, Daily & Achievements
  '日课': 'Daily', '每日挑战': 'Daily Challenge', '已通关': 'Cleared', '未通关': 'Locked', '争霸': 'City', '试炼': 'Arena',
  '标准试炼': 'Standard Trial', '疾风试炼': 'Swift Trial (1.2×)', '镜像试炼': 'Mirror Trial', '群岛特训': 'Island Drill',
  '成就': 'Achievements', '全部成就': 'All Achievements', '试炼场成就': 'Arena Achievements', '群岛争霸成就': 'City-State Achievements',
  '初战告捷': 'First Victory', '擂主克星': 'Champion Slayer', '破壁者': 'Wallbreaker', '遍历群岛': 'Island Explorer',
  '群岛宗师': 'Grand Master', '完美压制': 'Flawless Shutout', '百折不挠': 'Unbreakable Grit', '勤学苦练': 'Dedicated Duelist',
  '快手': 'Quick Hands', '七日不辍': '7-Day Streak', '月度常客': 'Monthly Regular',
  '初登王座': 'First Crown', '群岛霸主': 'Ashen Overlord', '弑君者': 'Regicide', '守约到底': 'Oathkeeper',
  '屠龙勇士': 'Dragonslayer', '仁者无敌': 'Benevolent Victor', '成就霸业': 'True Hegemony', '六国之主': 'Lord of Six',
  '奇观营造': 'Wonder Builder', '众望所归': 'Voice of the League', '史书留名': 'Chronicled', '青史千秋': 'Eternal Legend',
  '不倒翁': 'Unbroken', '苦修者': 'Ascetic', '常胜客': 'Stalwart', '霸主': 'Overlord',
  '信义之主': 'Oathkeeper', '屠龙者': 'Dragonslayer', '仁德之君': 'Benevolent', '开国之君': 'Founder', '史官': 'Chronicler',

  // Common Buttons & Modals
  '规则': 'Rules', '取消': 'Cancel', '保存': 'Save', '关闭': 'Close', '确定': 'Confirm', '删除': 'Delete',
  '全选': 'Select All', '清空': 'Clear', '默认': 'Default', '返回': 'Back', '完成': 'Done', '已保存': 'Saved',
  '开': 'On', '关': 'Off', '展开': 'Expand', '收起': 'Collapse', '复制': 'Copy', '下载': 'Download', '导出': 'Export',
  '大模型设置': 'LLM Settings', '读取中…': 'Loading…', '已就绪': 'Ready', '未配置': 'Unconfigured',
  '画面设置': 'Display Settings', '粒子特效': 'Particles', '屏幕震动': 'Screen Shake', '抗锯齿': 'Antialiasing',
  '导入选手': 'Import Fighter', '粘贴代码': 'Paste Code', '选择文件': 'Choose File', '验证并导入': 'Validate & Import',
  '没有记录。': 'No records yet.', '暂无数据': 'No data yet', '暂无赛季': 'No seasons yet',
};

const PATTERNS = [
  [/^(.+?) · 巅峰实况（神经网络 vs Opus）$/, (_, m) => `${EXACT[m] || m} · LIVE (NN vs Opus)`],
  [/^周([一二三四五六日])每日挑战 · (.+?)(?: · (.+))?$/, (_, d, m, th) => `Daily (${({ 一: 'Mon', 二: 'Tue', 三: 'Wed', 四: 'Thu', 五: 'Fri', 六: 'Sat', 日: 'Sun' })[d]}) · ${EXACT[m] || m}${th ? ` · ${EXACT[th] || th}` : ''}`],
  [/^点击应战 · 当前连胜 (\d+) 天$/, 'Play Now · Streak: $1d'],
  [/^今日已过关 · 当前连胜 (\d+) 天$/, 'Cleared Today · Streak: $1d'],
  [/^试炼闯关 $/, 'Trials '], [/^剧本通关 $/, 'Scenarios '], [/^成就解锁 $/, 'Achievements '], [/^日课连胜 $/, 'Daily Streak '],
  [/^(\d+) 天$/, '$1d'],
  [/^个赛季 · (\d+) 完赛$/, 'Seasons · $1 Done'],
  [/^第 (\d+) 年$/, 'Year $1'], [/^第 (\d+) 名$/, '#$1'], [/^第 (\d+) 代$/, 'Gen $1'], [/^第 (\d+) 关$/, 'Stage $1'],
  [/^(.+?)之主$/, (_, v) => `Master of ${EXACT[v] || v}`],
  [/^打通(.+?)的全部 (\d+) 关$/, (_, v, n) => `Clear all ${n} stages of ${EXACT[v] || v}`],
  [/^在全部 (\d+) 座试炼场各赢一局$/, 'Win at least 1 match in all $1 arenas'],
  [/^(\d+) 胜 (\d+) 平 (\d+) 负$/, '$1W $2D $3L'],
  [/^(.+?) 胜$/, '$1 Wins'],
  [/^(\d+) tick（([\d.]+) 秒）$/, '$1 ticks ($2s)'],
  [/^([\d.]+) 倍$/, '$1×'],
  [/^共 (\d+) 局$/, '$1 matches'],
  [/^共 (\d+) 位选手$/, '$1 fighters'],
  [/^共 (\d+) 项成就$/, '$1 achievements'],
  [/^已解锁 (\d+) \/ (\d+)$/, 'Unlocked $1 / $2'],
];

// Longest-first phrase fallback for dynamic sentences (achievements, modals, hints, commentary)
const PHRASES = [
  ['亲自上场，第一次赢下一局', 'Play manually and win your very first match'],
  ['以标准速度击败任意一座试炼场的 Opus 擂主', 'Defeat the Opus Champion in any arena at standard speed'],
  ['以标准速度击败任意一座试炼场的「神经网络」超限对手', 'Defeat the Apex Neural Net boss in any arena at standard speed'],
  ['打通全部试炼场的所有关卡', 'Clear every stage across all arenas'],
  ['赢下一局，且对手成绩为零', 'Win a match while holding your opponent to 0'],
  ['在同一个对手手下输掉 5 局以后，终于赢了它', 'Beat an opponent after losing to them 5+ times'],
  ['亲自上场累计 50 局', 'Play 50 manual matches in the Arena'],
  ['以快速（1.4 倍）赢下擂台级以上的对手', 'Beat a Champion-tier opponent at Fast (1.4×) speed'],
  ['赢下一次每日挑战', 'Win a Daily Challenge'],
  ['连续 7 天赢下每日挑战', 'Win 7 Daily Challenges in a row'],
  ['累计赢下 30 次每日挑战', 'Win 30 Daily Challenges in total'],
  ['亲自执政，打完一整局群岛争霸', 'Complete a full City-State match as a human ruler'],
  ['亲自执政，赢下一局', 'Win a City-State match as a human ruler'],
  ['在有「皇上」参战的对局里获胜', 'Win a City-State match featuring the Emperor AI'],
  ['赢下一局，而且整局没有背约一次', 'Win a match without breaking a single treaty'],
  ['亲自执政时斩杀或收服灰烬巨龙', 'Slay or bind the Ashen Dragon as a human ruler'],
  ['整局未背约一次，且以非武力霸业（飞升、声望、会盟、传教、商路）赢下一局', 'Win peacefully (Arcane, Renown, Council, Faith, or Trade) with zero betrayals'],
  ['不靠积分，用一种霸业（征服、飞升、声望、会盟）赢下一局', 'Win via a major Victory condition (not Score)'],
  ['在 6 人局里获胜', 'Win a 6-player City-State match'],
  ['一局之内建成 3 座奇观', 'Build 3 Wonders in a single match'],
  ['自己提出的列国议案获得通过', 'Pass a League Motion you proposed'],
  ['通关任意一个群岛争霸剧本关', 'Clear any City-State scenario'],
  ['通关全部 8 个剧本关', 'Clear all 8 City-State scenarios'],
  ['群岛争霸', 'City-State'], ['试炼场', 'Arena'], ['群英殿', 'Legends'], ['灰烬群岛', 'Ashen Isles'],
  ['坦克对决', 'Tank Duel'], ['光轨对决', 'Light Cycles'], ['爆破迷宫', 'Bomb Maze'], ['机甲足球', 'Mecha Soccer'],
  ['星域争霸', 'Planet Wars'], ['贪吃蛇对决', 'Snake Duel'], ['灵晶采集', 'Crystal Harbor'], ['遗迹迷雾', 'Relic Fog'], ['毒沼乱斗', 'Poison Brawl'],
  ['铁卫演武场', 'Iron Grounds'], ['星痕回廊', 'Light Lanes'], ['矿坑爆破所', 'Blast Pit'], ['傀儡球赛', 'Golem Pitch'],
  ['浮空航线', 'Sky Routes'], ['灵蛇毒沼', 'Serpent Court'], ['灵晶矿湾', 'Crystal Harbor'],
  ['神经网络', 'Neural Net'], ['每日挑战', 'Daily Challenge'], ['快速对战', 'Quick Match'], ['亲自上场', 'Play'],
  ['标准速度', 'standard speed'], ['地图种子', 'map seed'], ['大模型', 'LLM'], ['选手', 'fighter'],
  ['赛季', 'season'], ['冠军', 'champion'], ['擂主', 'Champion'], ['新兵', 'Rookie'], ['老兵', 'Veteran'], ['超限', 'Apex NN'],
  ['胜率', 'win rate'], ['平局', 'Draw'], ['对手', 'opponent'], ['成就', 'achievement'], ['称号', 'title'],
  ['通关', 'cleared'], ['解锁', 'unlocked'], ['获胜', 'won'], ['击败', 'defeat'], ['挑战', 'challenge'],
  ['保存', 'Save'], ['取消', 'Cancel'], ['关闭', 'Close'], ['删除', 'Delete'], ['确定', 'Confirm'],
  ['模式', 'mode'], ['代码', 'code'], ['回放', 'replay'], ['观战', 'watch'], ['规则', 'rules'],
];

function cleanPunct(s) {
  return s
    .replace(/「([^」]+)」/g, '"$1"')
    .replace(/（/g, ' (').replace(/）/g, ') ')
    .replace(/，/g, ', ').replace(/。/g, '. ')
    .replace(/：/g, ': ').replace(/；/g, '; ').replace(/、/g, ', ')
    .replace(/\s{2,}/g, ' ').replace(/ ([.,;:)])/g, '$1').trim();
}

function translateText(s) {
  if (!s || !/[\u4e00-\u9fff]/.test(s)) return null;
  const trimmed = s.trim();
  if (EXACT[trimmed]) return s.replace(trimmed, EXACT[trimmed]);
  for (const [re, rep] of PATTERNS) {
    if (re.test(trimmed)) return s.replace(trimmed, trimmed.replace(re, rep));
  }
  let out = trimmed;
  let changed = false;
  for (const [zh, en] of PHRASES) {
    if (out.includes(zh)) { out = out.split(zh).join(en); changed = true; }
  }
  if (!changed) return null;
  return s.replace(trimmed, cleanPunct(out));
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE']);
function translateAttr(el, attr) {
  const v = el.getAttribute?.(attr);
  if (!v) return;
  const t = translateText(v);
  if (t && t !== v) el.setAttribute(attr, t);
}

function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) {
    const p = root.parentNode?.tagName;
    if (p === 'TEXTAREA' || p === 'INPUT' || SKIP.has(p)) return;
    const t = translateText(root.nodeValue);
    if (t != null && t !== root.nodeValue) root.nodeValue = t;
    return;
  }
  if (root.nodeType !== 1 || SKIP.has(root.tagName)) return;
  translateAttr(root, 'title');
  translateAttr(root, 'placeholder');
  translateAttr(root, 'aria-label');
  if (root.tagName === 'INPUT' || root.tagName === 'TEXTAREA') return;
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
