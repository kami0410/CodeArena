// 年度事件。个人事件对每座城是同一副"牌"（种类和严重度相同），只是年份各自打乱；
// 报告里只给文字，严重度要城主自己从描述里判断。全局事件每局各一次，效果明说。
import { rng } from './rng.js';
import { ERA } from './constants.js';

const TEXT = {
  plague: {
    1: [
      '西门外的洗衣妇里有两三人发起了高烧。草药师说是换季热病，也有人说在她们脖子上看见了黑斑。',
      '码头上一个外乡水手咳着血死在了客栈里，他住过的房间已经被人泼了石灰水。',
    ],
    2: [
      '下城区接连有人高烧、咳血，修女们一天要跑十几户人家，药铺里的苦艾已经卖空了。',
      '染坊街好几户人家的门上被画了白十字，掘墓人开始向教堂要双倍工钱。',
    ],
    3: [
      '瘟疫已经越过了内城墙。教堂的丧钟从早响到晚，棺木不够用，尸体只能运到城外的石灰坑。',
      '黑死病在全城蔓延，富人们纷纷出城避难，市集上一半摊位空着，城门口的乌鸦比卫兵还多。',
    ],
  },
  famine: {
    1: [
      '今年开春比往年晚，老农们说麦苗出得稀，收成怕是要打点折扣。',
      '一场倒春寒冻坏了一些果树的花，果农们唉声叹气，好在麦田受损不多。',
    ],
    2: [
      '整整一个夏天没下几场雨，河床露出了石头，田里的麦穗又短又瘪。',
      '麦子灌浆时下了半个月的连阴雨，不少田里的麦穗发了霉，磨坊主说今年的面粉要涨价。',
    ],
    3: [
      '蝗群遮天蔽日地从东边飞来，所过之处寸草不留，粮商们已经开始囤积居奇。',
      '一场罕见的大旱加上麦锈病，许多村子的田里颗粒无收，逃荒的农民已经出现在大路上。',
    ],
  },
  heresy: {
    1: [
      '一个游方修士在广场上宣讲"人人皆可直面神明"，听的人不多，但主教很不高兴。',
      '有人在教堂门上钉了一张匿名的抗议书，指责神父卖赎罪券，主教要求查出是谁干的。',
    ],
    2: [
      '城里出现了自称"光明兄弟会"的秘密集会，好几位行会师傅也在其中，主教要求严查。',
      '一位颇受爱戴的修女被指控行巫术，她的支持者和教会的人在广场上推搡起来。',
    ],
    3: [
      '异端教派公开焚烧了圣像，宗教裁判所的使者已经在路上。城里人心惶惶，两派随时可能动手。',
      '半个下城区改信了"灰衣先知"，他们拒绝缴什一税，还把神父赶出了教堂，主教发誓要以火净化。',
    ],
  },
  raid: {
    1: [
      '牧羊人在山口看见一头幼龙盘旋，它似乎在找落单的羊群，今年怕是会下山觅食。',
      '有人在城北的麦田里发现了焦黑的爪印，看大小，大概是一头还没长成的龙。',
    ],
    2: [
      '灰烬龙巢里飞出一头成年火龙，去年冬天它烧了邻近的两座谷仓，今年它很可能会飞到这边来。',
      '斥候回报，一头成年火龙在龙巢上空盘旋了好几天，鳞片红得像烧透的铁，它的猎场正在往这边扩。',
    ],
    3: [
      '古龙醒了。它的影子掠过城墙时，连教堂的钟都在震。斥候说它正朝这边飞来。',
      '龙巢方向的天空整夜发红，老人们说上一次这样还是在曾祖父那辈，那年一座城被烧成了白地。',
    ],
  },
  raidNoDragon: {
    1: [
      '林子里有成群的饿狼出没，猎人们说它们越来越大胆了。',
      '几只狗头人在夜里偷了城外的鸡舍，村民们在路口挂起了驱邪的铃铛。',
    ],
    2: [
      '一群狼人趁着月圆袭击了城外的村庄，村民们逃进了城里，说它们还会回来。',
      '山里的哥布林部落集结了上百人，已经洗劫了两个伐木营地。',
    ],
    3: [
      '沼泽深处的巨魔部落倾巢而出，沿路的村庄都被洗劫一空，下一个目标就是这里。',
      '失去了龙的威慑，各路魔物都钻出了巢穴，一支前所未见的魔物大军正在边境集结。',
    ],
  },
  scholar: {
    1: [
      '一位来自星穹学院的流浪学者路过本城，愿意留下讲学一年，只是要一笔不小的供养。',
      '一位研究古代符文的老学者带着两车书来到城门口，问城主愿不愿意供他住一年。',
    ],
  },
};

const GLOBAL_TEXT = {
  mana_tide: '今年的极光格外明亮，所有法力泉都在翻涌。魔潮来了：今年所有法力泉的产量翻倍，所有法术便宜 2 点法力（最低 1 点）。',
  crusade: '教皇在圣城发出圣战号召，要各城出兵讨伐北方荒原的魔物。今年可以在指令里填 crusade 派兵：派去的兵当年不在城里，三成回不来；每派 3 个兵声望 +1（最多 +8），派兵最多的城邦再加 4 声望；一个兵都不派的城邦民心 −4。',
  trade_boom: '东方的香料商队今年格外多，各条商路车水马龙：今年商路枢纽的金币产出和通商条约带来的金币都翻倍。',
};

export function eventText(seed, ev, dragonAlive) {
  if (ev.global) return GLOBAL_TEXT[ev.type];
  const key = ev.type === 'raid' && !dragonAlive ? 'raidNoDragon' : ev.type;
  const list = TEXT[key][ev.type === 'scholar' ? 1 : ev.s];
  return rng(seed, 'evtext', ev.city, ev.year, ev.type).pick(list);
}

// 报告里的一段灾异描述属于哪一档轻重（每段描述只出现在一档里）。规则型城主"读报告"时用它，不直接看底层数字。
export function severityOfText(type, text, dragonAlive = true) {
  if (type === 'scholar') return 1;
  const table = TEXT[type === 'raid' && !dragonAlive ? 'raidNoDragon' : type];
  if (!table) return null;
  for (const [s, list] of Object.entries(table)) if (list.includes(text)) return Number(s);
  return null;
}

export function generateEvents(seed, cityIds, years) {
  const R = rng(seed, 'events');
  const count = Math.max(3, Math.min(7, Math.round(years / 3)));
  const deck = ['plague', 'famine', 'heresy', 'raid'];
  const extra = ['raid', 'plague', 'scholar', 'famine', 'heresy'];
  while (deck.length < count) deck.push(R.pick(extra));
  if (deck.length > count) deck.length = count;
  const cards = deck.map((type) => ({ type, s: type === 'scholar' ? 1 : R.int(1, 3) }));

  const personal = {};
  const slots = [];
  for (let y = 2; y <= years - 1; y++) slots.push(y);
  for (const id of cityIds) {
    const C = rng(seed, 'events', id);
    const yearsFor = C.shuffle(slots).slice(0, cards.length);
    const order = C.shuffle(cards);
    personal[id] = order.map((c, i) => ({ city: id, year: yearsFor[i], type: c.type, s: c.s })).sort((a, b) => a.year - b.year);
  }

  const globals = [];
  const gyears = R.shuffle(Array.from({ length: Math.max(1, years - 4) }, (_, i) => i + 3)).slice(0, 3);
  ['mana_tide', 'crusade', 'trade_boom'].forEach((type, i) => {
    if (gyears[i]) globals.push({ global: true, type, year: gyears[i] });
  });
  globals.sort((a, b) => a.year - b.year);
  return { personal, globals };
}

// 无尽模式：每 ERA 年发一副新牌（第一期和同种子的 16 年局完全一样）。events 为空时新建，否则就地补到能覆盖 year。
export function extendEvents(seed, ids, events, year) {
  const ev = events || { personal: Object.fromEntries(ids.map((id) => [id, []])), globals: [], until: 0 };
  while ((ev.until || 0) < year) {
    const era = Math.floor((ev.until || 0) / ERA);
    const off = era * ERA;
    const part = generateEvents(era === 0 ? seed : `${seed}#${era + 1}`, ids, ERA);
    for (const id of ids) ev.personal[id].push(...part.personal[id].map((e) => ({ ...e, year: e.year + off })));
    ev.globals.push(...part.globals.map((e) => ({ ...e, year: e.year + off })));
    ev.until = off + ERA;
  }
  return ev;
}

export function eventsFor(state, cityId, year = state.year) {
  return (state.events.personal[cityId] || []).filter((e) => e.year === year);
}
export function globalsFor(state, year = state.year) {
  return state.events.globals.filter((e) => e.year === year);
}
export function hasGlobal(state, type, year = state.year) {
  return state.events.globals.some((e) => e.year === year && e.type === type);
}
