// 闯关战役：每座试炼场一串关卡，真人亲自上场依次击败内置机器人。
// 进度不单独存：从「亲自上场」的战绩（data/human.json）算出来，所以以前打赢的也算数。
// 规则：以标准或更快的速度赢下这一关的对手才算过关；前一关过了才解锁下一关。

const LADDER = [
  { opp: 'builtin:rookie', rank: '见习' },
  { opp: 'builtin:veteran', rank: '老练' },
  { opp: 'builtin:haiku', rank: '擂台' },
  { opp: 'builtin:sonnet', rank: '宗师' },
  { opp: 'builtin:opus', rank: '擂主' },
  { opp: 'builtin:nn', rank: '超限' },
];

// 每关一句剧情。原创文字，只用灰烬群岛自己的设定
const STORY = {
  tank: [
    '演武场的老军需官递给你一辆旧战车：“先把新兵打趴下，再谈别的。”',
    '老兵在符文墙后面等你，他的炮弹总是绕着墙角飞来。',
    '第一位擂台守卫登场，战车轻快得像一只燕子。',
    '宗师级的驾驶者从不浪费一发炮弹，补给箱一落地就被他抢走。',
    '铁卫演武场的擂主坐镇最后一关，全岛的工匠都在看台上屏息。',
    '【超限试炼】数万场自我对弈淬炼出的神经战车驶入演武场，它的每一发反弹炮都算尽了你的惯性。',
  ],
  cycles: [
    '星痕回廊的入口，见习生拖着一道歪歪扭扭的光。',
    '老练的骑手懂得封路，回廊越走越窄。',
    '擂台守卫的光轨像织网，一圈一圈收紧。',
    '宗师算得出你五步之后的去路，别让他看穿你。',
    '回廊尽头，擂主的星光亮得刺眼，只有一次机会。',
    '【超限试炼】能预见每座密室归属的神经光轮降临回廊，连平局都被它视作耻辱。',
  ],
  bomb: [
    '矿工公会的考官把一捆引信塞进你手里：“别把自己炸了。”',
    '老矿工熟悉每一条矿道，连锁爆破是他的拿手好戏。',
    '擂台守卫的炸弹总在你转身的地方等着。',
    '宗师会把你逼进死胡同，再慢慢点燃引信。',
    '爆破所的擂主从没输过一场考核，今天轮到你了。',
    '【超限试炼】神经爆破手把缩圈的最后一格都写进了直觉，你要在火海合拢前抢先一步。',
  ],
  soccer: [
    '学院的傀儡联赛开幕，对面是刚组装好的新傀儡。',
    '老牌球队懂得站位，球总是传不过去。',
    '擂台守卫的冲刺快得像风，一不留神就被偷袭破门。',
    '宗师级的傀儡会预判落点，抢点比你早半步。',
    '联赛决赛，擂主球队的傀儡已经在中圈等你开球。',
  ],
  planets: [
    '浮空航线的码头上，一个新船长正手忙脚乱地点算飞艇。',
    '老练的船长只在算准航程时才出击。',
    '擂台守卫的舰队来去如风，空了的浮岛转眼就易主。',
    '宗师从不打没把握的仗，他在等你分兵。',
    '航线之王的旗舰升空了，这一仗决定谁掌控群岛的天空。',
    '【超限试炼】由神经进化选出的舰队统帅现身云端，你的每一艘飞艇都在它的算盘里。',
  ],
  snake: [
    '毒沼边上，一条小灵蛇怯生生地吐着信子。',
    '老灵蛇知道毒雾什么时候收紧，从不贪吃。',
    '擂台守卫的灵蛇会把你圈进角落。',
    '宗师级的灵蛇长得飞快，又从不冒险。',
    '毒沼之主盘踞在沼泽中央，身影比雾还长。',
    '【超限试炼】毒沼深处苏醒了历经百万步推演的灵蛇，它比雾更懂如何逼你走入绝境。',
  ],
  crystal: [
    '灵晶矿湾的新手船队刚刚出港，船上的人还在争论往哪儿开。',
    '老练的矿商知道哪条矿脉最肥，也知道怎么避开你的船。',
    '矿湾的霸主手握最大的船队，灵潮一来就满载而归。',
    '【超限试炼】神经调度中枢接管了整支矿队，每条矿脉的盈亏在它眼中分毫不差。',
  ],
  relic: [
    '雾里传来脚步声，是一支刚进废墟的新手斥候队，正到处乱跑。',
    '老斥候会守在碑旁边等你送上门，别一个人去抢。',
    '雾中的猎手懂得分兵、集火、撤回营地养伤，它的小队从不落单。',
    '【超限试炼】迷雾里的幽灵小队由策略网络指挥，它们像一个人那样进退。',
  ],
};

export function trialsFor(modeIds, hasBot) {
  const out = {};
  for (const m of modeIds) {
    const stages = LADDER.filter((s) => hasBot(m, s.opp.slice(8)));
    const story = STORY[m] || [];
    // 关卡少于 5 关时，剧情按顺序取前几句，最后一关总用最后一句
    out[m] = stages.map((s, i) => ({ ...s, story: i === stages.length - 1 ? story[story.length - 1] || '' : story[i] || '' }));
  }
  return out;
}

// human：亲自上场的战绩条目 { mode, opp, res: 'w'|'d'|'l', speed, time, replayId }
export function trialProgress(trials, human) {
  const won = new Map(); // `${mode}|${opp}` -> 第一次标准速度获胜的条目
  for (const x of [...human].sort((a, b) => a.time - b.time)) {
    if (x.res !== 'w' || (Number(x.speed) || 1) < 1) continue;
    const k = `${x.mode}|${x.opp}`;
    if (!won.has(k)) won.set(k, x);
  }
  const modes = {};
  for (const [m, stages] of Object.entries(trials)) {
    let open = true;
    modes[m] = stages.map((s) => {
      const w = won.get(`${m}|${s.opp}`);
      const tries = human.filter((x) => x.mode === m && x.opp === s.opp).length;
      const st = { ...s, cleared: !!w, unlocked: open, tries, at: w?.time || null, replayId: w?.replayId || null };
      if (!w) open = false;
      return st;
    });
  }
  return modes;
}
