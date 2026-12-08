// 群岛争霸零依赖中/英双语切换（与试炼场共享 localStorage['ashen.lang']）。
// 仅在 EN 模式下启用三层 DOM 翻译（精确字典 → 模板正则 → 长短语替换）；中文模式下零开销、不改动任何文本。
const KEY = 'ashen.lang';
const getLang = () => { try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'zh'; } catch { return 'zh'; } };

const EXACT = {
  // Brand & Topbar
  '灰烬群岛': 'Ashen Isles', '群岛争霸': 'City-State', '试炼场': 'Arena', '群英殿': 'Legends',
  '议事厅': 'Council Hall', '编年史馆': 'Chronicles', '城主榜': 'Rankings', '律法': 'Rules', '规则': 'Rules',
  '城邦争霸': 'City-State Conquest', '灰烬群岛 · 城邦争霸': 'Ashen Isles · City-State Conquest',

  // Cities & Seats
  '金狮城': 'Goldlion', '银鹰城': 'Silverhawk', '赤狐城': 'Redfox',
  '青蛇城': 'Viperkeep', '紫鸮城': 'Duskhowl', '黑熊城': 'Ironbear',

  // Agents & Setup Hall
  '大模型': 'LLM', '老总管': 'Steward', '皇上': 'Emperor', '见习城主': 'Rookie', '亲自执政': 'Human',
  '城主': 'Ruler', '模型名': 'Model Name', '新兵': 'Rookie', '老兵': 'Veteran',
  '模式': 'Mode', '限年': 'Timed', '无尽': 'Endless', '无尽模式': 'Endless Mode', '年数': 'Years', '年': 'yrs',
  '霸业': 'Victories', '达成任意一种即获胜': 'First to achieve any wins',
  '武功一统': 'Conquest', '征服': 'Conquest',
  '星界飞升': 'Arcane Ascension', '飞升': 'Arcane',
  '万邦来朝': 'Renown', '声望': 'Prestige',
  '列国盟主': 'Council', '会盟': 'Council',
  '圣堂传教': 'Faith', '传教': 'Faith', '教义归一': 'Faith Unity',
  '商路垄断': 'Trade', '商路': 'Trade',
  '史书定论': 'Score', '积分': 'Score',
  '决斗裁决': 'Trial Duels', '群雄纪元': 'Champions Era', '纪元法则': 'Era Law', '开': 'On', '关': 'Off',
  '标准纪元': 'Standard Era', '龙息狂潮': 'Dragon Tide', '铁血寒冬': 'Iron Winter',
  '黄金航路': 'Golden Sea', '秘法潮汐': 'Arcane Surge',
  '赛制': 'Format', '单局': 'Single', '轮换座位系列赛': 'Rotated Series', '开系列赛': 'Start Series',
  '开战': 'Start Game', '开 局': 'Start Game', '开始对局': 'Start Game', '不限': 'Unlimited',
  '花费上限': 'Budget Cap', '新上限（美元）': 'New Cap (USD)', '模型调用': 'LLM Calls', '预计花费': 'Est. Cost',
  '没有模型席位，不花钱。': 'No LLM seats—$0 cost.',
  '还没有对局。': 'No matches yet.',
  '你亲自执政：拿到和 AI 一样的报告，在网页上写信、下令。对局结束前看不到别人的底牌。':
    'Human Ruler: You receive the same report as AI rulers and submit letters & orders in-browser. Rivals stay hidden under Fog of War.',

  // Terrain
  '首都': 'Capital', '农田': 'Farmland', '河谷': 'River Valley', '丘陵矿': 'Hill Mine',
  '森林': 'Forest', '古遗迹': 'Ancient Ruins', '法力泉': 'Mana Spring', '商路枢纽': 'Trade Hub',
  '魔物巢穴': 'Monster Lair', '猎场': 'Hunting Grounds', '龙巢': 'Dragon Lair', '龙骸高地': 'Dragonfell',

  // Tax
  '税率': 'Tax', '低税': 'Low Tax', '中税': 'Normal Tax', '高税': 'High Tax', '苛税': 'Harsh Tax',

  // Buildings & Wonders
  '建筑': 'Buildings', '奇观': 'Wonders', '建造': 'Build',
  '粮仓': 'Granary', '市场': 'Market', '城墙': 'Walls', '兵营': 'Barracks',
  '法师塔': 'Mage Tower', '大教堂': 'Cathedral', '港口': 'Harbor', '工坊': 'Workshop',
  '星辰图书馆': 'Starlight Library', '骑士比武场': 'Jousting Arena', '星界之门': 'Astral Gate',
  '黄金巨像': 'Golden Colossus', '空中花园': 'Hanging Gardens', '万民圣堂': 'Grand Sanctum',
  '万商港': 'Grand Emporium', '朝觐大殿': 'Hall of Envoys',

  // Spells
  '法术': 'Spells', '施法': 'Cast Spell', '奥术': 'Arcane',
  '丰收祷文': 'Harvest Blessing', '窥视水晶': 'Scrying Crystal', '守护结界': 'Arcane Ward',
  '枯萎诅咒': 'Blight Curse', '雷霆风暴': 'Thunderstorm', '破法咒': 'Dispel Ritual',
  '点金术': 'Transmute Gold', '地裂术': 'Earthquake', '驭龙契约': 'Dragon Pact',

  // Motions & Treaties & Events
  '制裁': 'Sanction', '谴责': 'Condemn', '停战令': 'Global Truce', '赈济': 'Relief Aid',
  '同盟': 'Alliance', '互不侵犯': 'Non-Aggression', '互不侵犯条约': 'Non-Aggression Pact',
  '通商': 'Trade Pact', '通商条约': 'Trade Pact', '当年交战': 'At War',
  '盟': 'Ally', '和': 'NAP', '商': 'Trade',
  '瘟疫': 'Plague', '歉收': 'Famine', '异端审判': 'Heresy', '龙袭': 'Dragon Raid',
  '流浪学者': 'Wandering Scholar', '魔潮': 'Mana Tide', '圣战号召': 'Crusade Call', '商路繁荣': 'Trade Boom',
  '隔离': 'Quarantine', '向外商买粮': 'Buy Grain', '宽容调解': 'Tolerate', '武力镇压': 'Suppress', '供养讲学': 'Host Scholar',

  // Scenarios
  '剧本': 'Scenarios', '残城复兴': 'Ashes of Rebirth', '两王夹击': 'Between Two Kings',
  '屠龙令': 'Dragonbane', '盟主之路': 'Path of the League', '星门竞速': 'Stargate Race',
  '龙焰纪元': 'Age of Dragonfire', '万商之海': 'Sea of Merchants', '灰烬圣约': 'Ashen Covenant',

  // Live Game UI, Tabs & Resources
  '编年史': 'Chronicle', '城邦': 'Cities', '外交与书信': 'Diplomacy', '关系网': 'Relations',
  '霸业进度': 'Victories', '趋势': 'Trends', '报告': 'Report', '地图': 'Map',
  '金币': 'Gold', '金': 'Gold', '粮食': 'Food', '粮': 'Food', '法力': 'Mana',
  '人口': 'Pop', '民心': 'Stability', '兵力': 'Troops', '地块': 'Regions', '领地': 'Regions',
  '研究': 'Research', '龙裔': 'Dragonkin', '龙裔战士': 'Dragonkin', '巨龙': 'Dragon', '得分': 'Score',
  '安居乐业': 'Prosperous', '平稳': 'Stable', '有些怨言': 'Uneasy', '不满': 'Unrest', '动荡': 'Turmoil', '濒临叛乱': 'Revolt Risk',

  // Human Turn Controls
  '外交': 'Diplomacy', '决策': 'Orders', '等你下令': 'Your Turn', '封缄寄出': 'Send Letters', '盖印下令': 'Issue Orders',
  '书信': 'Letters', '提议': 'Offers', '思路': 'Notes', '备忘录': 'Memo', '写一封信': 'Write Letter',
  '全体城邦（公开信）': 'All Cities (Public)', '致': 'To', '无': 'None', '弃权': 'Abstain', '算了': 'Cancel',
  '招兵': 'Recruit', '殖民': 'Claim', '出兵': 'Attack', '进攻': 'Attack', '学院竞拍': 'Academy Bid',
  '庆典': 'Festival', '迎接移民': 'Welcome Migrants', '肃清异端': 'Purge Heresy', '拉票': 'Lobby',
  '投票': 'Vote', '废约': 'Cancel Treaty', '交易': 'Trade', '议案': 'Motion', '表决': 'Vote on Motion',
  '随军': 'Join Army', '焚城': 'Burn City', '守巢': 'Guard Home', '圣战派兵': 'Crusade Troops',
  '首席参谋 · 本年建言': 'Royal Advisor · Counsel',
  '复制史书战报': 'Copy Chronicle', '已复制': 'Copied!',

  // Status & Controls
  '停止': 'Stop', '删除': 'Delete', '继续': 'Resume', '暂停': 'Pause', '确定': 'Confirm', '取消': 'Cancel', '关闭': 'Close',
  '保存': 'Save', '返回': 'Back', '终局': 'Finale', '换模型继续': 'Switch Model', '取消自动续跑': 'Cancel Auto',
  '迷雾中': 'Fog of War', '进行中': 'Running', '暂停中': 'Paused', '已暂停': 'Paused',
  '已停止': 'Stopped', '已结束': 'Finished', '出错': 'Error', '等待': 'Waiting',
  '服务重启时中断': 'Interrupted on restart',
  '一': 'I', '二': 'II', '三': 'III', '四': 'IV', '五': 'V', '六': 'VI', '始': 'Start',
};

const PATTERNS = [
  [/^第 (\d+) 年$/, 'Year $1'],
  [/^共 (\d+) 年$/, '$1 Years'],
  [/^法则 · (.+)$/, (_, name) => `Law · ${EXACT[name] || name}`],
  [/^剧本 · (.+)$/, (_, name) => `Scenario · ${EXACT[name] || name}`],
  [/^从第 (\d+) 年继续$/, 'Resume Year $1'],
  [/^今日 (.+?) · 累计 (.+?) · (\d+) 次调用$/, 'Today $1 · Total $2 · $3 calls'],
  [/^第 (\d+) 名$/, '#$1'],
  [/^(\d+) 城$/, '$1 Cities'],
  [/^奥术 (\d+) 级$/, 'Arcane Lv.$1'],
  [/^(\d+) 金 \+ (\d+) 法力$/, '$1 Gold + $2 Mana'],
  [/^(\d+) 金$/, '$1 Gold'],
  [/^(\d+) 法力$/, '$1 Mana'],
  [/^(\d+) 兵$/, '$1 Troops'],
  [/^([\d.]+) 千$/, '$1k'],
  [/^声望 ([+-]?\d+)$/, 'Prestige $1'],
  [/^民心 ([+-]?\d+)$/, 'Stability $1'],
  [/^飞升进度 (\d+)\/(\d+)$/, 'Ascension $1/$2'],
  [/^盟主印 (\d+)\/(\d+)$/, 'Seals $1/$2'],
  [/^第 (\d+)\/(\d+) 年$/, 'Year $1/$2'],
];

// Longest-first phrase fallback for dynamic sentences (advisor counsel, scenarios, building/spell/victory descs, chronicle)
const PHRASES = [
  // Era laws & Victory descs
  ['按群岛古法运行，无额外全局法则', 'Standard Archipelago rules with no extra global modifiers'],
  ['龙裔战士淬炼花费（金/法力）减半，鼓励以巨龙和精锐龙裔决胜', 'Dragonkin forging cost (Gold/Mana) halved—encourages dragon & elite warfare'],
  ['全岛粮食产出 −20%，资源紧俏、更考验屯粮外交与以战养战', 'Island-wide food output −20%—tests rationing, trade, and conquest'],
  ['通商条约与海上商路金币收益 +50%，商贸与制裁博弈更加激烈', 'Trade Pact & sea-route gold +50%—intensifies commerce and sanctions'],
  ['全岛法力与研究产出 +30%，奥术竞赛与破法攻防全面提速', 'Island-wide mana & research +30%—accelerates the arcane race & dispels'],
  ['攻破所有其他城邦的首都，成为岛上唯一的城邦', 'Capture every rival capital to stand as the sole surviving city-state'],
  ['奥术 3 级、建成星辰图书馆后才能建星界之门；门开之后研究点注入飞升仪式，飞升进度满 520 即获胜', 'Requires Arcane Lv.3 & Starlight Library to build the Astral Gate; channel 520 Research into Ascension to win'],
  ['建成朝觐大殿后，年底声望 ≥220 且至少是其他每座城邦的 1.3 倍，连续 2 年', 'With Hall of Envoys built, end 2 consecutive years at ≥220 Prestige and ≥1.3× every rival'],
  ['每 4 年召开一次列国会盟（至少 3 座城邦在场），各城投票推举盟主，光靠拉票当不上；先集齐 3 枚盟主印者获胜', 'Council convenes every 4 years (≥3 cities); collect 3 League Seals via votes (lobbying alone cannot win)'],
  ['建成大教堂后可向别城传教；建成万民圣堂后，年底你的教义在其他每座在场城邦都占主导，连续 2 年', 'Build Cathedral to preach; with Grand Sanctum, dominate faith in every rival city for 2 straight years'],
  ['建成万商港后，年底与其他每座在场城邦（至少 2 座；其他城邦有 4 座以上时可差 1 座）都有通商条约、自己没被制裁，且金币 ≥520，年底达成即获胜', 'With Grand Emporium, hold Trade Pacts with all rivals (1 spare if ≥4 rivals), avoid sanctions, and hold ≥520 Gold'],

  // Advisor patterns
  ['今年预计断粮（缺口', 'Famine projected this year (shortage'],
  ['），士兵将率先逃散！建议外交买粮、施放丰饶祷告或降税稳民心。', ')—troops will desert first! Buy food via diplomacy, cast Harvest Blessing, or lower taxes.'],
  ['粮食持续净流出（', 'Sustained food deficit ('],
  ['/年），存粮仅够撑', '/yr); stockpile lasts only'],
  ['年，宜建粮仓或拓农田。', 'yr(s)—build a Granary or claim Farmland.'],
  ['已开启星界之门（飞升进度', 'opened the Astral Gate (Ascension'],
  ['），需尽快施放破法咒或联手阻截！', ')—cast Dispel or coordinate an assault!'],
  ['已握有', 'holds'],
  ['枚盟主印，再赢一届会盟即可夺魁，切勿把票投给它！', 'League Seal(s)—one more wins the Council! Do NOT vote for them!'],
  ['建成了万商港，正冲刺商路垄断——必要时废除通商或发起制裁议案。', 'built Grand Emporium and is racing for Trade victory—cancel pacts or propose Sanctions.'],
  ['的教义已覆盖', '\'s creed dominates'],
  ['座城邦，警惕「教义归一」！', 'cities—watch out for Faith Victory!'],
  ['民心跌至', 'Stability dropped to'],
  ['，产出大幅下滑且有民变风险，建议降税或举办庆典回血。', '—output is falling with revolt risk. Lower tax or host a Festival.'],
  ['兵力可观（', 'has a strong army ('],
  ['）且无和约约束，建议补兵、修城墙或递交互不侵犯条约。', ') with no NAP—recruit troops, build Walls, or offer Non-Aggression.'],
  ['你是灰烬巨龙之主（龙裔', 'You command the Ashen Dragon (Dragonkin'],
  ['），可用龙息淬炼龙裔战士，或在出征时驱龙开路 / 龙焰焚城。', ')—forge Dragonkin or unleash the Dragon in battle / burn raids.'],
  ['你的奥术已达 3 级，且灰烬巨龙仍在龙巢——可派遣大法师缔结契约，一举收服巨龙！', 'Arcane Lv.3 reached while the Dragon lives—cast Dragon Pact to bind it!'],
  ['相邻无主宝地「', 'Adjacent unclaimed prize "'],
  ['」尚未被占，可趁早出价殖民抢占先机。', '" is open—bid to claim it early.'],
  ['开局宜尽早向邻邦递交「通商条约」赚取稳定商路金币与民心。', 'Offer Trade Pacts early for steady gold and stability.'],

  // Cities & Core Nouns
  ['金狮城', 'Goldlion'], ['银鹰城', 'Silverhawk'], ['赤狐城', 'Redfox'],
  ['青蛇城', 'Viperkeep'], ['紫鸮城', 'Duskhowl'], ['黑熊城', 'Ironbear'],
  ['星辰图书馆', 'Starlight Library'], ['骑士比武场', 'Jousting Arena'], ['星界之门', 'Astral Gate'],
  ['黄金巨像', 'Golden Colossus'], ['空中花园', 'Hanging Gardens'], ['万民圣堂', 'Grand Sanctum'],
  ['万商港', 'Grand Emporium'], ['朝觐大殿', 'Hall of Envoys'], ['法师塔', 'Mage Tower'],
  ['大教堂', 'Cathedral'], ['粮仓', 'Granary'], ['市场', 'Market'], ['城墙', 'Walls'],
  ['兵营', 'Barracks'], ['港口', 'Harbor'], ['工坊', 'Workshop'],
  ['丰收祷文', 'Harvest Blessing'], ['窥视水晶', 'Scrying Crystal'], ['守护结界', 'Arcane Ward'],
  ['枯萎诅咒', 'Blight Curse'], ['雷霆风暴', 'Thunderstorm'], ['破法咒', 'Dispel Ritual'],
  ['点金术', 'Transmute Gold'], ['地裂术', 'Earthquake'], ['驭龙契约', 'Dragon Pact'],
  ['互不侵犯条约', 'Non-Aggression Pact'], ['通商条约', 'Trade Pact'], ['列国会盟', 'Council'],
  ['列国议案', 'League Motion'], ['停战令', 'Global Truce'], ['龙裔战士', 'Dragonkin'],
  ['灰烬巨龙', 'Ashen Dragon'], ['龙骸高地', 'Dragonfell'], ['魔物巢穴', 'Monster Lair'],
  ['商路枢纽', 'Trade Hub'], ['法力泉', 'Mana Spring'], ['古遗迹', 'Ancient Ruins'],
  ['武功一统', 'Conquest'], ['星界飞升', 'Arcane Ascension'], ['万邦来朝', 'Renown'],
  ['列国盟主', 'Council'], ['圣堂传教', 'Faith'], ['商路垄断', 'Trade'],
  ['老总管', 'Steward'], ['见习城主', 'Rookie'], ['皇上', 'Emperor'], ['城邦', 'city'],
  ['奇观', 'Wonder'], ['首都', 'capital'], ['农田', 'Farmland'], ['河谷', 'River'], ['丘陵矿', 'Hills'], ['森林', 'Forest'],
  ['粮食产量', 'Food output'], ['粮仓容量', 'Food cap'], ['守城乘数', 'Capital def'],
  ['留守兵力', 'Garrison'], ['飞升进度', 'Ascension'], ['盟主印', 'League Seal'],
  ['教义', 'Creed'], ['声望', 'Prestige'], ['民心', 'Stability'], ['法力', 'Mana'],
  ['金币', 'Gold'], ['粮食', 'Food'], ['兵力', 'Troops'], ['人口', 'Pop'], ['研究', 'Research'],
  ['奥术', 'Arcane'], ['通商', 'Trade'], ['同盟', 'Alliance'], ['制裁', 'Sanction'], ['谴责', 'Condemn'], ['赈济', 'Relief'],
  ['背约', 'Betrayal'], ['背盟', 'Alliance Betrayal'], ['巨龙', 'Dragon'], ['魔物', 'Monsters'],
  ['邻邦', 'Neighbor'], ['得分', 'Score'], ['获胜', 'wins'], ['出局', 'eliminated'],
  ['建成', 'built'], ['每年', '/yr'], ['级', 'Lv'], ['金', ' Gold'], ['粮', ' Food'], ['兵', ' Troops'],
];

function cleanPunct(s) {
  return s
    .replace(/「([^」]+)」/g, '"$1"')
    .replace(/（/g, ' (').replace(/）/g, ') ')
    .replace(/，/g, ', ').replace(/。/g, '. ')
    .replace(/：/g, ': ').replace(/；/g, '; ').replace(/、/g, ', ')
    .replace(/——/g, ' — ')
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
