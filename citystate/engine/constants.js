// 城邦争霸的全部数值。规则全文（rules.js）、局面报告和结算都从这里取数，改一处三处同步。

export const SEATS = [
  { id: 'A', name: '金狮城', color: '#d9a93b', crest: 'chevron' },
  { id: 'B', name: '银鹰城', color: '#6f9fd8', crest: 'bend' },
  { id: 'C', name: '赤狐城', color: '#d0553f', crest: 'cross' },
  { id: 'D', name: '青蛇城', color: '#4fa77a', crest: 'saltire' },
  { id: 'E', name: '紫鸮城', color: '#9a7bd0', crest: 'pale' },
  { id: 'F', name: '黑熊城', color: '#8d8a83', crest: 'fess' },
];
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const MIN_YEARS = 10;
export const MAX_YEARS = 20;
export const DEFAULT_YEARS = 16;

// 胜利方式。限年模式下最后一年结束仍无人达成，按得分定胜负；无尽模式没有年数上限，只能靠这些方式分出胜负。
export const VICTORIES = {
  conquest: { name: '武功一统', short: '征服', desc: '攻破所有其他城邦的首都，成为岛上唯一的城邦' },
  arcane: { name: '星界飞升', short: '飞升', desc: '奥术 3 级、建成星辰图书馆后才能建星界之门；门开之后研究点注入飞升仪式，飞升进度满 450 即获胜' },
  renown: { name: '万邦来朝', short: '声望', desc: '建成朝觐大殿后，年底声望 ≥300 且至少是其他每座城邦的 1.3 倍，连续 3 年' },
  council: { name: '列国盟主', short: '会盟', desc: '每 5 年召开一次列国会盟（至少 3 座城邦在场），各城投票推举盟主，光靠拉票当不上；先集齐 3 枚盟主印者获胜' },
  faith: { name: '圣堂传教', short: '传教', desc: '建成大教堂后可向别城传教；建成万民圣堂后，年底你的教义在其他每座在场城邦都占主导，连续 2 年' },
  trade: { name: '商路垄断', short: '商路', desc: '建成万商港后，年底与其他每座在场城邦（至少 2 座；其他城邦有 4 座以上时可差 1 座）都有通商条约、自己没被制裁，且金币 ≥300，年底达成即获胜' },
};
export const VICTORY_ORDER = ['conquest', 'arcane', 'renown', 'council', 'faith', 'trade'];
export const WIN = {
  ascension: 450, // 飞升进度（2026-12 平衡：300→450，飞升太容易）
  renownMin: 300, // 万邦来朝：声望下限（还得先建成朝觐大殿）
  renownRatio: 1.3, // 2026-12 平衡：1.5→1.3 // 至少是其他每座存活城邦声望的这么多倍
  renownYears: 3, // 连续年数
  councilEvery: 5, // 第 5、10、15……年召开会盟
  councilMin: 3, // 至少这么多座城邦在场才召开
  seals: 3, // 盟主印（2026-12 平衡：5→3，六城投票太分散）
  councilRealVotes: 1, // 当选盟主至少要有这么多张别国投的票（光靠拉票不算）
  councilPrestige: 5, // 当选盟主的声望
  lobbyGold: 25, // 每张拉票的价钱
  lobbyMax: 1,
  dispel: 30, // 破法咒削减的飞升进度（2026-12 平衡：20→30）
  milestones: [225, 360], // 飞升进度越过这些值时全岛都会看到
  faithYears: 2, // 圣堂传教：连续年数
  tradeGold: 300, // 商路垄断：年底金币下限（2026-12 平衡：200→300）
  tradeYears: 1, // 2026-12 平衡：2→1（规则型城主会抢先废约，连续 2 年几乎不可能）
  tradeMinPartners: 2,
  tradeSpare: 1, // 其他城邦有 4 座以上时，可以差这么多座没通商（2026-12 平衡）
};
// 传教：preach 列出目标城邦，每处花 preachGold 金，给自己的教义在那座城加 preachPower 点（有万民圣堂再加 sanctumPower）。
// 每座城自己的信仰每年 +home（有大教堂再 +cathedralHome，有圣堂再 +sanctumHome）。purge 花 purgeGold 金把城里的外来教义砍半。
// 某个外来教义的点数 ≥min、超过本城信仰、且是外来教义里最高的，就算在这座城「占主导」。外来教义每年自然衰减 decay。
// 2026-12 平衡：所有教义每年按比例衰减 fade（本城信仰不再无限累积，到 60～100 左右封顶），每年可传教 3 座，肃清异端每 purgeEvery 年一次、砍掉四分之一；外来教义追平本城信仰即可占主导。
export const FAITH = { preachGold: 8, maxPreach: 3, preachPower: 7, sanctumPower: 4, home: 2, cathedralHome: 3, sanctumHome: 3, purgeGold: 10, purgeCut: 1 / 4, purgeEvery: 4, min: 30, decay: 1, fade: 0.08, start: 10 };
export const STALEMATE = { from: 60, quiet: 30 }; // 无尽模式：第 60 年以后连续 30 年没有一块地易主，按得分收场
export const ENDLESS_SAFETY = 200; // 无尽模式的保险：极端情况下（比如全是只会照章办事的新手）第 200 年末按得分收场
export const ERA = 16; // 无尽模式每 16 年重新发一副灾异牌

export const START = { gold: 30, food: 20, mana: 4, pop: 10, stability: 60, troops: 12, prestige: 0, research: 0 };

// 地块。food/gold/mana 是每年产出，housing 是住房（人口上限），defense 是守方乘数。
export const TERRAIN = {
  capital: { name: '首都', food: 8, gold: 3, mana: 0, housing: 12 },
  farm: { name: '农田', food: 5, gold: 0, mana: 0, housing: 3 },
  river: { name: '河谷', food: 4, gold: 1, mana: 0, housing: 5 },
  hills: { name: '丘陵矿', food: 0, gold: 4, mana: 0, housing: 1 },
  forest: { name: '森林', food: 1, gold: 2, mana: 0, housing: 2, defense: 1.3 },
  ruins: { name: '古遗迹', food: 0, gold: 1, mana: 0, housing: 1, ruins: true },
  spring: { name: '法力泉', food: 0, gold: 0, mana: 3, housing: 1 },
  hub: { name: '商路枢纽', food: 0, gold: 3, mana: 0, housing: 2, hub: true },
  lair: { name: '魔物巢穴', food: 0, gold: 0, mana: 0, housing: 0, monster: 14, becomes: 'grounds' },
  grounds: { name: '猎场', food: 2, gold: 2, mana: 0, housing: 1 },
  dragon: { name: '龙巢', food: 0, gold: 0, mana: 0, housing: 0, monster: 60, becomes: 'dragonfell' },
  dragonfell: { name: '龙骸高地', food: 0, gold: 3, mana: 4, housing: 2, prestige: 1 },
};
export const CLAIMABLE = new Set(['farm', 'river', 'hills', 'forest', 'ruins', 'spring', 'hub', 'grounds', 'dragonfell']);
export const MONSTER_REWARD = {
  lair: { gold: 15, prestige: 5 },
  dragon: { gold: 40, prestige: 25 },
};

export const TAX = {
  low: { name: '低税', perPop: 0.6, stab: 4 },
  normal: { name: '中税', perPop: 1.0, stab: 0 },
  high: { name: '高税', perPop: 1.4, stab: -4 },
  harsh: { name: '苛税', perPop: 1.8, stab: -9 },
};
export const TAX_ORDER = ['low', 'normal', 'high', 'harsh'];

export const BUILDINGS = {
  granary: { name: '粮仓', gold: 20, mana: 0, desc: '粮食产量 +15%，粮仓容量 +40' },
  market: { name: '市场', gold: 25, mana: 0, desc: '税收和地产金币 +20%；每个通商条约每年再 +1 金' },
  walls: { name: '城墙', gold: 25, mana: 0, desc: '首都防御乘数从 1.4 提到 2.0；龙袭和魔物袭扰时留守兵力 ×1.3' },
  barracks: { name: '兵营', gold: 20, mana: 0, desc: '招兵每人 3 金降到 2 金；本城兵力攻守都 ×1.15' },
  tower: { name: '法师塔', gold: 25, mana: 4, desc: '每年法力 +2、研究 +2；奥术升到 2 级及以上必须有它' },
  cathedral: { name: '大教堂', gold: 30, mana: 0, desc: '每年民心 +3、声望 +1；异端审判减轻一档' },
  harbor: { name: '港口', gold: 30, mana: 0, desc: '开辟海上商路：与同样有港口的城邦每有一个通商条约，每年再 +3 金。万商港要先有它' },
  workshop: { name: '工坊', gold: 30, mana: 0, needChamps: true, desc: '本城的试炼场冠军升一档（新兵→老兵→Haiku→Sonnet→Opus），决斗和试炼大会都更占优。只在开启决斗裁决或群雄纪元的对局里能建' },
  library: { name: '星辰图书馆', gold: 100, mana: 20, needArcane: 1, wonder: true, desc: '奇观：建成时声望 +15，此后每年声望 +2、研究 +3' },
  arena: { name: '骑士比武场', gold: 80, mana: 0, wonder: true, desc: '奇观：建成时声望 +10，此后每年声望 +1、民心 +3' },
  gate: { name: '星界之门', gold: 200, mana: 25, needArcane: 3, needBuild: ['library'], wonder: true, victory: 'arcane', desc: `奇观：建成时声望 +10，此后每年研究 +4；从建成这年起，本城得到的研究点全部改记为飞升进度（满 ${WIN.ascension} 即星界飞升获胜）` },
  colossus: { name: '黄金巨像', gold: 110, mana: 0, needBuild: ['market'], wonder: true, desc: '奇观：建成时声望 +12，此后每年金币 +6、声望 +1' },
  garden: { name: '空中花园', gold: 90, mana: 8, needBuild: ['granary'], wonder: true, desc: '奇观：建成时声望 +10，此后每年民心 +3、住房 +3' },
  sanctum: { name: '万民圣堂', gold: 150, mana: 10, needBuild: ['cathedral'], wonder: true, victory: 'faith', desc: '奇观：建成时声望 +10，此后每年声望 +1；本城每次传教多 +4 点、本城信仰每年再 +3。圣堂传教必须先有它' },
  emporium: { name: '万商港', gold: 160, mana: 0, needBuild: ['market', 'harbor'], wonder: true, victory: 'trade', desc: '奇观：建成时声望 +8；此后每个通商条约每年再 +3 金。商路垄断必须先有它' },
  hall: { name: '朝觐大殿', gold: 180, mana: 0, needPrestige: 120, wonder: true, victory: 'renown', desc: '奇观：建成时声望 +10，此后每年声望 +2。各国使节只来有朝觐大殿的城邦——没有它，声望再高也成不了万邦来朝' },
};
export const BUILD_ORDER = ['granary', 'market', 'walls', 'barracks', 'tower', 'cathedral', 'harbor', 'workshop', 'library', 'arena', 'colossus', 'garden', 'sanctum', 'emporium', 'gate', 'hall'];

export const ARCANE = [0, 8, 20, 40]; // 研究点达到这些值时奥术升到 0/1/2/3 级；2 级起需要法师塔
export const SPELLS = {
  bless: { name: '丰收祷文', level: 0, mana: 4, target: 'self', desc: '本城今年粮食产量 +25%' },
  scry: { name: '窥视水晶', level: 1, mana: 5, target: 'city', hostile: true, desc: '下一年的报告里看到目标年末的精确金币、粮食、法力、兵力，以及目标今年写下的备忘录原文' },
  ward: { name: '守护结界', level: 1, mana: 6, target: 'self', desc: '今年针对本城的敌对法术全部失效；本城各地守军 ×1.3；龙袭和魔物袭扰的损失减半' },
  blight: { name: '枯萎诅咒', level: 2, mana: 8, target: 'city', hostile: true, desc: '目标今年粮食产量 −30%' },
  storm: { name: '雷霆风暴', level: 2, mana: 10, target: 'city', hostile: true, desc: '目标在战斗前损失 20% 兵力（至少 2）' },
  dispel: { name: '破法咒', level: 2, mana: 8, target: 'city', hostile: true, desc: `扰乱目标的飞升仪式：目标的飞升进度 −${WIN.dispel}（最低到 0）` },
  gild: { name: '点金术', level: 2, mana: 9, target: 'self', desc: '炼金师把法力化成黄金：本城立刻得到 14 金（在今年的开销之后到账）' },
  quake: { name: '地裂术', level: 3, mana: 12, target: 'city', hostile: true, desc: '撼动目标的城基：今年目标首都的守城乘数降为 1（城墙失效），民心 −3' },
  bind: { name: '驭龙契约', level: 3, mana: 20, target: 'self', desc: '你的领地与龙巢相邻且龙还活着时可用：收服巨龙，龙巢变成你的龙骸高地，声望 +20；此后每年可以用 dragon 驱使巨龙（随军出征、焚烧敌城或留城守巢），还能用 dragonkin 把士兵淬炼成龙裔战士' },
};
export const SPELL_ORDER = ['bless', 'scry', 'ward', 'blight', 'storm', 'dispel', 'gild', 'quake', 'bind'];
export const BIND_PRESTIGE = 20;
// 驭龙之后，巨龙每年只能去一个地方（决策阶段的 dragon 指令）：
// 随军：跟着你的一路进攻（含讨伐魔物），这一路战力 +join，守军额外折损 joinKill；
// 焚城：飞去烧一座别的城邦（不限相邻），烧掉它留守兵力的 burnPct（至少 burnMin、最多 burnMax）和粮、金，民心 burnStab；
//       有结界减半，对方的巨龙在家就把它挡回去；算敌对行为（有和约算背约，停战令期间不行）；
// 守巢：留在家里，本城各地守军 ×homeDef，龙袭和魔物袭扰绕着走。不写 dragon：有进攻就随兵力最多的一路（首都优先），没有就守巢。
// 龙裔战士（dragonkin）：有龙的城每年最多把 kinMax 个兵淬炼成龙裔战士，每个 kinGold 金 + kinMana 法力；龙裔战士攻守都算 kinPower 个兵。
// 驭龙城的首都被攻破时，巨龙认攻破者为新主（龙裔战士随城覆灭）。
export const DRAGON = { join: 30, joinKill: 0.25, burnPct: 0.3, burnMin: 3, burnMax: 15, burnFood: 12, burnGold: 10, burnStab: -4, homeDef: 1.3, kinGold: 4, kinMana: 2, kinMax: 5, kinPower: 2 };
export const DRAGON_ATTACK_BONUS = DRAGON.join;

export const ECON = {
  recruitGold: 3,
  recruitGoldBarracks: 2,
  recruitPop: 0.1, // 每个兵消耗 0.1 千人口
  upkeepPer: 3, // 每 3 个兵每年 1 金（向上取整）
  troopFoodPer: 4, // 每 4 个兵每年 1 粮（向上取整）
  storage: 60,
  granaryStorage: 40,
  granaryPct: 0.15,
  marketPct: 0.2,
  growthBase: 0.3,
  growthPerFood: 0.08,
  starvePopPerFood: 0.15,
  starveDesert: 4, // 断粮时每缺 1 粮逃散 4 个兵（正好是 1 粮养的兵数）
  starveDesertShare: 0.5, // 缺口的一半由军队承担
  starveStab: -8,
  stabTarget: 50,
  stabPull: 0.15,
  pactGold: 1,
  pactHubGold: 1,
  pactMarketGold: 1,
  pactStabMax: 3,
  claimMinBid: 10,
  claimPop: 0.5,
  claimMinPop: 3,
  maxClaims: 2,
  migrantPerCity: 0.8,
  welcomePerGold: 2,
  academyMinBid: 5,
  academyResearch: 6,
  academyPrestige: 2,
  towerMana: 2,
  towerResearch: 2,
  libraryResearch: 3,
  libraryPrestige: 2,
  libraryBuildPrestige: 15,
  arenaBuildPrestige: 10,
  gateBuildPrestige: 10,
  gateResearch: 4,
  hallBuildPrestige: 10,
  hallPrestige: 2,
  arenaPrestige: 1,
  arenaStab: 3,
  festivalGold: 20,
  festivalPrestige: 2,
  festivalStab: 4,
  cathedralStab: 3,
  cathedralPrestige: 1,
  prosperStab: 75, // 民心 ≥75：产出 ×1.1，声望 +1
  revoltBelow: 15,
  revoltRebound: 10,
  recruitCapPerPop: 1, // 每年最多招 人口(千)×1 个兵
};

// 民心对产出（粮、金）的乘数
export function stabilityMult(s) {
  if (s >= 75) return 1.1;
  if (s >= 40) return 1.0;
  if (s >= 25) return 0.85;
  return 0.7;
}
export function stabilityWord(s) {
  if (s >= 75) return '安居乐业';
  if (s >= 55) return '平稳';
  if (s >= 40) return '有些怨言';
  if (s >= 25) return '不满';
  if (s >= 15) return '动荡';
  return '濒临叛乱';
}

export const MIL = {
  maxAttacks: 2,
  militia: 2,
  capitalMilitiaBase: 4,
  capitalMilitiaPerPop: 0.5,
  capitalMult: 1.4,
  wallsMult: 2.0,
  wardMult: 1.3,
  barracksMult: 1.15,
  lowStabAttackMult: 0.85, // 民心 <25 时出征战力 ×0.85
  rollLo: 0.9,
  rollHi: 1.1,
  winAtkLoss: 0.35,
  winDefLoss: 0.5,
  loseAtkLoss: 0.5,
  loseDefLoss: 0.3,
  regionPrestige: 3,
  capitalPrestige: 15,
  capitalLoot: 0.5,
  regionLostStab: -4,
  regionWonStab: 2,
  betrayPrestige: -10,
  betrayStab: -5,
};

export const EVENTS = {
  plague: { name: '瘟疫', responses: { quarantine: { name: '隔离', gold: 8, desc: '病死的人减到原来的四分之一' } } },
  famine: { name: '歉收', responses: { buy_grain: { name: '向外商买粮', gold: 10, desc: '立刻得到 10 粮食（不改变减产）' } } },
  heresy: { name: '异端审判', responses: {
    tolerate: { name: '宽容调解', gold: 6, desc: '民心损失减到五分之一' },
    suppress: { name: '武力镇压', gold: 0, needTroops: 8, desc: '需要留守兵力 ≥8：民心只降 2，但声望 −2' },
  } },
  raid: { name: '龙袭', responses: {} },
  scholar: { name: '流浪学者', responses: { host: { name: '供养讲学', gold: 6, desc: '研究 +6，声望 +1' } } },
  mana_tide: { name: '魔潮', global: true },
  crusade: { name: '圣战号召', global: true },
  trade_boom: { name: '商路繁荣', global: true },
};
export const EVENT_FX = {
  plaguePerSeverity: 0.04, // 每档严重度死去 4% 人口
  faminePerSeverity: 0.15, // 每档严重度粮食减产 15%
  heresyPerSeverity: 5, // 每档严重度民心 −5
  raidPerSeverity: 8, // 每档严重度袭击战力 8
  raidGold: 6,
  raidFood: 5,
  raidTroopLoss: 0.2,
  raidStab: -3,
  raidRepelPrestige: 2,
  crusadeLoss: 0.3,
  crusadePerPrestige: 3,
  crusadeMaxPrestige: 8,
  crusadeTopPrestige: 4,
  crusadeShirkStab: -4,
  tideSpellDiscount: 2,
};

export const SCORE = { pop: 1, region: 3, arcane: 5, stockDiv: 20, alive: 10 };

// 同盟：比互不侵犯更进一步。每城同一时间最多一个盟友。
export const ALLY = {
  max: 1,
  aidPct: 0.3, // 盟友被第三方进攻时，自动派出留守兵力的这一比例助守（自己也挨打时不派）
  aidMax: 10,
  jointMult: 1.15, // 两个盟友同一年进攻同一座城邦的领地：双方这些进攻的战力 ×1.15（合纵）
  betrayMult: 2, // 背弃盟友的惩罚是背约的 2 倍
};

// 列国议案：岛上至少 3 座城邦时，每城每年可在外交阶段提一项议案，所有城邦在决策阶段表决（accept 即赞成）。
// 赞成票（提案者自动赞成）超过在场城邦半数即通过。
export const MOTIONS = {
  sanction: { name: '制裁', target: true, years: 3, desc: '从明年起 3 年：目标的通商条约一律不产金币（它的通商伙伴同样拿不到），任何城邦不得与它交易、通商或结盟，目标民心每年 −2' },
  condemn: { name: '谴责', target: true, desc: '立即生效：目标声望 −12、民心 −3' },
  truce: { name: '停战令', target: false, years: 2, desc: '从明年起 2 年：任何城邦不得进攻别国领地、不得对别国施敌对法术（讨伐魔物不受影响）' },
  relief: { name: '赈济', target: true, desc: '立即生效：每座投赞成票的其他城邦向目标送去 6 金（不够就有多少送多少）' },
};

// 纪元法则（开局可选全局词条）：改变整局经济/军事/奥术节奏，默认 none 保持标准规则不变
export const ERA_LAWS = {
  none: { id: 'none', name: '标准纪元', desc: '按群岛古法运行，无额外全局法则' },
  dragon_tide: { id: 'dragon_tide', name: '龙息狂潮', desc: '龙裔战士淬炼花费（金/法力）减半，鼓励以巨龙和精锐龙裔决胜' },
  iron_winter: { id: 'iron_winter', name: '铁血寒冬', desc: '全岛粮食产出 −20%，资源紧俏、更考验屯粮外交与以战养战' },
  golden_sea: { id: 'golden_sea', name: '黄金航路', desc: '通商条约与海上商路金币收益 +50%，商贸与制裁博弈更加激烈' },
  arcane_surge: { id: 'arcane_surge', name: '秘法潮汐', desc: '全岛法力与研究产出 +30%，奥术竞赛与破法攻防全面提速' },
};
export const ERA_LAW_ORDER = ['none', 'dragon_tide', 'iron_winter', 'golden_sea', 'arcane_surge'];
export const MOTION_ORDER = ['sanction', 'condemn', 'truce', 'relief'];
export const RESOLVE = { minCities: 3, truceGap: 1, // 停战令期满后至少隔这么多年才能再提
  condemnPrestige: 12, condemnStab: 3, reliefGold: 6, sanctionStab: 2 };

export const LIMITS = {
  memo: 500,
  thought: 600,
  message: 150,
  messages: 3,
  offers: 4,
  trade: 999,
};
