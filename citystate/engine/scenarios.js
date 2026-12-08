// 剧本关：固定种子、特殊开局、明确目标。真人总坐 A 座（第一位），其余席位是规则型城主。
// setup(state) 在 createState 之后改开局；goal 判定过关：place（名次，0 = 第一）、win（必须用这种霸业获胜）、dragon（必须屠龙或驭龙）。
export const SCENARIOS = [
  {
    id: 'rebirth', name: '残城复兴', level: 1, seed: 'rebirth-1',
    intro: '一场大火烧掉了金狮城的粮仓和半座城。你只剩首都、一点存粮和几个兵，邻居们却兵强马壮。用 16 年把金狮城重新扶上全岛第一。',
    goalText: '16 年期满时得分第一（或提前成就霸业）',
    players: 4, years: 16, victories: ['conquest', 'arcane', 'renown', 'council'],
    bots: ['steward', 'rookie', 'steward'],
    goal: { place: 0 },
    setup(state) {
      const a = state.cities.A;
      Object.assign(a, { gold: 12, food: 8, pop: 7, troops: 6, stability: 52 });
      for (const r of Object.values(state.regions)) if (r.owner === 'A' && r.type !== 'capital') { r.owner = null; r.acquired = null; }
    },
  },
  {
    id: 'pincer', name: '两王夹击', level: 3, seed: 'pincer-7',
    intro: '左右两位邻居都是野心勃勃的皇上，彼此远交近攻，正等着瓜分你。好在先王留下了城墙、兵营和一支精兵。撑过 14 年，至少要排到全岛第二。',
    goalText: '14 年期满时得分不低于第二名，并且首都没有陷落',
    players: 4, years: 14, victories: ['conquest', 'arcane', 'renown', 'council'],
    bots: ['emperor', 'steward', 'emperor'],
    goal: { place: 1, alive: true },
    setup(state) {
      const a = state.cities.A;
      a.buildings.push('walls', 'barracks');
      Object.assign(a, { gold: 60, troops: 24 });
    },
  },
  {
    id: 'dragonbane', name: '屠龙令', level: 2, seed: 'dragon-3',
    intro: '灰烬巨龙连年袭扰三城，长老会颁下屠龙令：谁斩杀或收服巨龙，谁就是全岛的英雄。你的城离龙巢最近，兵营也早已建好。',
    goalText: '12 年内斩杀或收服巨龙，并且期满时得分第一',
    players: 3, years: 12, victories: ['conquest', 'arcane', 'renown', 'council'],
    bots: ['steward', 'steward'],
    goal: { place: 0, dragon: true },
    setup(state) {
      const a = state.cities.A;
      a.buildings.push('barracks');
      Object.assign(a, { troops: 22, gold: 40 });
    },
  },
  {
    id: 'council', name: '盟主之路', level: 5, seed: 'council-5',
    intro: '五城并立，只认一种霸业：列国会盟。你已经当过三届盟主，手握三枚盟主印。青蛇城是你的盟友，银鹰城和紫鸮城都欠你人情。再拿两枚，列国就奉你为共主——别让别人先集齐，也别让盟友离你而去。',
    goalText: '20 年内以「列国盟主」获胜（集齐 5 枚盟主印）',
    players: 5, years: 20, victories: ['council'],
    bots: ['rookie', 'emperor', 'steward', 'rookie'],
    goal: { place: 0, win: 'council' },
    setup(state) {
      Object.assign(state.cities.A, { seals: 3, prestige: 10, gold: 70 });
      // 上一届留下的人情：和青蛇城结了盟，和银鹰城、紫鸮城通商且互不侵犯
      state.treaties.push({ type: 'alliance', a: 'A', b: 'D', since: 0 }, { type: 'pact', a: 'A', b: 'E', since: 0 }, { type: 'peace', a: 'A', b: 'E', since: 0 }, { type: 'pact', a: 'A', b: 'B', since: 0 }, { type: 'peace', a: 'A', b: 'B', since: 0 });
    },
  },
  {
    id: 'stargate', name: '星门竞速', level: 4, seed: 'stargate-2',
    intro: '星辰图书馆的学者带来消息：对岸的皇上已经在筹建星界之门。你的法师塔和图书馆都已落成，奥术领先两级。这是一场没有第二名的竞速，不限年数，直到有人飞升。',
    goalText: '抢在所有对手之前以「星界飞升」获胜（无尽模式）',
    players: 4, endless: true, victories: ['arcane'],
    bots: ['steward', 'emperor', 'steward'],
    goal: { place: 0, win: 'arcane' },
    setup(state) {
      const a = state.cities.A;
      a.buildings.push('tower', 'library');
      Object.assign(a, { research: 20, mana: 16, gold: 60 });
      state.cities.C.buildings.push('tower');
    },
  },
  {
    id: 'dragon_lord', name: '龙焰纪元', level: 3, seed: 'dragonlord-4',
    intro: '你已与灰烬巨龙缔结血契，麾下还有十名浴火淬炼的龙裔战士。但全岛诸王因恐惧而敌视你——三位皇上都在磨刀霍霍，只要破了你的首都，巨龙就会易主。',
    goalText: '16 年期满时保住巨龙并排名第一（或提前成就霸业）',
    players: 4, years: 16, victories: ['conquest', 'arcane', 'renown', 'council', 'faith', 'trade'],
    bots: ['emperor', 'emperor', 'emperor'],
    goal: { place: 0, dragon: true },
    setup(state) {
      const a = state.cities.A;
      state.dragon = { alive: false, boundBy: 'A', slainBy: null };
      for (const r of Object.values(state.regions)) if (r.type === 'dragon') { r.type = 'dragonfell'; r.owner = 'A'; r.acquired = 0; }
      Object.assign(a, { dragon: true, troops: 20, dragonkin: 10, prestige: 5, gold: 45 });
      for (const id of ['B', 'C', 'D']) Object.assign(state.cities[id], { troops: 18, gold: 55 });
    },
  },
  {
    id: 'silk_sea', name: '万商之海', level: 4, seed: 'silksea-8',
    intro: '群岛步入黄金航运时代，此局不兴刀兵霸业，只凭财富与商路定鼎天下。你建好了海港，与三城通商；但对岸的皇上也在大修商港，准备用制裁和金银把你挤出航道。',
    goalText: '18 年内以「商路垄断」获胜（建万商港、通商遍岛、国库达标）',
    players: 5, years: 18, victories: ['trade', 'renown'],
    bots: ['steward', 'emperor', 'steward', 'rookie'],
    goal: { place: 0, win: 'trade' },
    setup(state) {
      const a = state.cities.A;
      a.buildings.push('harbor', 'market');
      Object.assign(a, { gold: 140 });
      state.cities.C.buildings.push('harbor', 'market');
      Object.assign(state.cities.C, { gold: 140 });
      state.treaties.push(
        { type: 'pact', a: 'A', b: 'B', since: 0 },
        { type: 'pact', a: 'A', b: 'D', since: 0 },
        { type: 'pact', a: 'A', b: 'E', since: 0 },
      );
    },
  },
  {
    id: 'ashen_prophecy', name: '灰烬圣约', level: 5, seed: 'prophecy-9',
    intro: '刀剑只能征服城墙，教义却能征服人心。你已建成大圣堂，却面对一位穷兵黩武的皇上与两座摇摆的城邦。在无尽岁月里，让你的圣约传遍全岛——或者在铁蹄下化为灰烬。',
    goalText: '以「教义归一」获胜（无尽模式，让所有存活城邦改信你的教义）',
    players: 4, endless: true, victories: ['faith', 'conquest'],
    bots: ['emperor', 'steward', 'steward'],
    goal: { place: 0, win: 'faith' },
    setup(state) {
      const a = state.cities.A;
      a.buildings.push('cathedral', 'sanctum');
      Object.assign(a, { gold: 80, prestige: 15, stability: 78 });
      state.cities.B.buildings.push('barracks');
      Object.assign(state.cities.B, { troops: 24, gold: 60 });
    },
  },
];

export const scenarioById = (id) => SCENARIOS.find((s) => s.id === id) || null;

// 终局判定：真人（A 座）有没有完成目标。place：placeOrder 里的名次
export function scenarioMet(sc, { place, alive, won, winnerType, feats }) {
  const g = sc.goal || {};
  if (g.place != null && place > g.place) return false;
  if (g.alive && !alive) return false;
  if (g.win && !(won && winnerType === g.win)) return false;
  if (g.dragon && !(feats?.dragon > 0)) return false;
  return true;
}
