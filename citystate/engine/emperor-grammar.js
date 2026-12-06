// 皇上的造句语法：句子由短语层层嵌套拼成，几百条规则组合出成千上万种说法。
// 思路借鉴 Tracery（Kate Compton，Apache-2.0，https://github.com/galaxykate/tracery）：
// 规则表里每个符号对应若干候选串，串里的 #符号# 会被递归展开。这里是重新写的极简纯 JS 版，没有拷贝它的代码。
// 另外支持 {变量}（城名、地名、数字），由 emperor-voice.js 的 fill() 统一填。

export function expand(rules, sym, R, depth = 0) {
  const opts = rules[sym];
  if (!opts || depth > 8) return '';
  const s = opts[Math.floor(R.next() * opts.length)];
  return s.replace(/#(\w+)#/g, (_, k) => expand(rules, k, R, depth + 1));
}

// 一个符号最多能展开出多少种不同的串（给测试看规模）
export function count(rules, sym, memo = {}, depth = 0) {
  if (memo[sym] != null) return memo[sym];
  const opts = rules[sym];
  if (!opts || depth > 8) return 1;
  let n = 0;
  for (const s of opts) {
    let m = 1;
    for (const [, k] of s.matchAll(/#(\w+)#/g)) m *= count(rules, k, memo, depth + 1);
    n += m;
  }
  return (memo[sym] = n);
}

// —— 语法规则 ——
// 顶层符号与 emperor-voice.js 的台词类同名时，有一定概率用语法造句代替整句台词。
// 顶层符号 offer* 是按皇上今年的真实打算主动写的信（条约、结盟、交易、议案）。
export const G = {
  // 通用零件
  zhen: ['朕', '朕', '朕'],
  honest: ['朕说话算数', '朕向来说一不二', '朕的账本从不出错', '朕言出必行', '朕不说空话'],
  watch: ['朕看在眼里', '朕记在心上', '朕都记着', '朕心里有数', '朕的账本上写着'],
  warnTail: ['越界者自负', '背约者自取其咎', '谁先动手谁吃亏', '守约者有利，背约者有祸', '朕的边境不欢迎不速之客'],
  gainPeace: ['你我的粮仓都能满些', '两家都省下一笔军费', '边境上的百姓能睡个安稳觉', '彼此都能腾出手来种地', '省下的兵可以去守别处'],
  gainPact: ['每年各添一笔进项', '市集热闹，税银自来', '两家的金库都会厚起来', '商队往来，各取所需', '你缺的朕有，朕缺的你有'],
  why: ['何乐不为', '这笔账不难算', '诸事好商量', '你细想便知', '这是双赢的买卖'],
  soon: ['今年', '这一年', '今岁'],
  sign: ['盼复。', '朕等你的回音。', '你掂量着办。', '望速决。', '过时不候。', ''],

  // 回信：修好
  replyPeace: [
    '#peaceAck#。#peaceTerm#。',
    '#peaceAck#，#gainPeace#。#peaceTerm#。',
    '{to}#peaceAsk#，#peaceYes#。#honest#。',
  ],
  peaceAck: ['{to}的修好之意，朕收到了', '你要太平，朕给太平', '和约之事，朕允了', '{to}愿互不侵犯，甚好', '朕向来先礼后兵，{to}既然先礼，朕自然还礼'],
  peaceAsk: ['求和', '愿修好', '要互不侵犯', '想与朕相安无事', '提议和约'],
  peaceYes: ['朕准了', '朕应下了', '朕没有拒绝的道理', '朕乐意成全'],
  peaceTerm: ['约在一日，朕守一日', '朕要变卦，必先下诏废约，绝不背后捅刀', '只是约书上的每个字，#watch#', '#warnTail#', '望{to}也记得守约二字'],

  // 回信：通商
  replyPact: [
    '#pactAck#，#gainPact#。#pactTerm#。',
    '{to}要通商，#pactYes#。#gainPact#，#why#。',
  ],
  pactAck: ['通商之约朕准了', '商路一开，两家都有好处', '朕的市集从不拒客', '{to}要互通有无，好'],
  pactYes: ['朕的市集开着', '朕没意见', '朕乐意', '这买卖朕做'],
  pactTerm: ['秤朕亲自看着', '买卖公道，朕只认账本', '守信，商路就永远开着', '别在秤上做手脚就好'],

  // 回信：没什么事
  replyGeneric: [
    '{to}的信#readIt#。#calmLine#。',
    '#readIt2#，#calmLine#。#sign#',
  ],
  readIt: ['朕读了', '朕看过了', '朕收到了', '朕放在案头了'],
  readIt2: ['来信收到', '书信已阅', '{to}的问候朕收下了'],
  calmLine: ['照旧各守本分', '岛上还算太平', '有事再说', '{me}一切安好', '朕近来忙于政务，回得简短', '没什么要紧事，便不多说'],

  // 回信：拉票
  replyVoteAsk: [
    '{to}要朕的票？#voteCond#。',
    '会盟的票，#voteCond#。#voteTail#。',
  ],
  voteCond: ['票是朕的，看谁对朕更实在', '朕从不白给', '先说说你能给朕什么', '朕只投给守约的城', '朕还在掂量'],
  voteTail: ['会盟那天见分晓', '这几年的账，朕翻翻再说', '拿诚意来换', '与其写信拉票，不如先把约守好'],

  // 回报守信的人
  reward: [
    '{to}#loyalDid#，#watch#。#rewardPromise#。',
    '#loyalOpen#，{to}算一个。#rewardPromise#。',
  ],
  loyalDid: ['多年守约', '这些年一次也没食言', '说到做到', '守信如一'],
  loyalOpen: ['岛上守信的城不多', '朕的朋友不多', '能让朕放心的邻居没几个'],
  rewardPromise: ['往后有好买卖，朕先找你', '有好事朕先想着你', '你开口，朕必相帮', '朕的市集给你留着位置'],

  // —— 主动：按今年的打算写信 ——
  offerPeace: [
    '#offerPeaceHead#，#offerPeaceWhy#。#offerPeaceTail#',
    '{to}，#offerPeaceWhy#，所以朕递上了互不侵犯之约。#offerPeaceTail#',
  ],
  offerPeaceHead: ['朕已向{to}递上互不侵犯之约', '和约一份，朕已遣使送到{to}', '朕想与{to}约定互不侵犯', '{to}，朕给你送去了和约'],
  offerPeaceWhy: ['你我比邻而居，打起来谁也占不到便宜', '#gainPeace#', '朕眼下要对付的不是你', '岛上该提防的另有其人', '朕不喜刀兵，只喜账目清楚', '与其互相盯着边境，不如各自发展'],
  offerPeaceTail: ['签了，朕守约；不签，朕也守边。', '#honest#。', '盼复。', '接不接，{to}自定。', '朕先礼，望你也是。'],

  offerPact: [
    '#offerPactHead#，#gainPact#。#offerPactTail#',
    '{to}，#gainPact#——朕递去了通商之约。#offerPactTail#',
  ],
  offerPactHead: ['朕已向{to}递上通商之约', '通商约书一份，朕已送到{to}', '朕想与{to}开一条商路', '{to}，朕想和你做长久买卖'],
  offerPactTail: ['#why#。', '接了不吃亏。', '盼复。', '朕的市集等着你的商队。'],

  offerAlly: [
    '{to}，朕想与你结盟。#allyWhy#。#allyTerm#',
    '#allyHead#。#allyWhy#，#allyTerm#',
  ],
  allyHead: ['朕已向{to}递上盟书', '{to}，朕想与你结为同盟', '盟约一份已送到{to}'],
  allyWhy: ['你我不接壤，没有争地之忧', '远交近攻，自古如此', '你我联手，岛上便没人敢小看', '{x}坐大，你我都不好过', '两家合兵，进可攻退可守'],
  allyTerm: ['盟约在，朕出兵相助、情报共享。', '朕的兵，愿与你的兵并肩。', '签了它，朕绝不负你。', '朕守约，望你也是。'],

  offerTrade: [
    '{to}，朕挂了一笔买卖：朕出 {give}，换你 {get}。#tradeWhy#。#sign#',
    '#tradeHead#：{give} 换 {get}。#tradeWhy#。#sign#',
    '朕想用 {give} 换{to}的 {get}，#tradeWhy#。#sign#',
  ],
  tradeHead: ['朕给{to}递了份交易', '一笔小买卖，{to}看看', '{to}，提议已送到'],
  tradeWhy: ['价钱比市面公道', '你那边多的正是朕缺的', '两家都不亏', '接了只赚不赔', '朕不讨价还价，合适就接'],

  offerMotionSanction: [
    '#motionHead#：制裁{x}。#whySanction#。#motionAsk#',
    '诸卿，朕提请制裁{x}。#whySanction#，#motionAsk#',
  ],
  offerMotionCondemn: [
    '#motionHead#：谴责{x}。#whyCondemn#。#motionAsk#',
    '诸卿，朕提请谴责{x}。#whyCondemn#，#motionAsk#',
  ],
  offerMotionTruce: [
    '#motionHead#：全岛停战。#whyTruce#。#motionAsk#',
    '诸卿，朕提请颁停战令。#whyTruce#，#motionAsk#',
  ],
  whySanction: ['{x}{why}，再不管就晚了', '{x}{why}，岛上容不下第二个霸主', '理由很简单：{x}{why}', '{x}{why}，诸卿心里比朕清楚'],
  whyCondemn: ['{x}{why}，诸城都得去给它朝贺了', '{x}{why}，声望之盛已压过诸城', '{x}{why}，该让它收敛收敛'],
  whyTruce: ['刀兵连年，粮仓见底', '打来打去，便宜的是旁观者', '歇两年，诸城都能喘口气', '再打下去，岛上只剩废墟'],
  motionHead: ['朕今年在会上提了议案', '朕向列国提请一事', '诸卿听着'],
  motionAsk: ['表决之时，望诸卿举手。', '赞成的，朕记其情。', '诸卿自己掂量。', '这一票，诸卿别投错。'],
};
