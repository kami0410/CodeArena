// 皇上的嘴：朕的口吻写信。纯模板，不调用模型。
//
// 来信要到决策阶段才读得到，而信只能在外交阶段寄，所以皇上对去年的来信"今年回"：
// emperor.js 在决策阶段把来信拆成意图记进备忘录账本，第二年外交阶段连同去年实际发生的事（谁打了谁、谁说话算不算数、
// 殖民和会盟的结果）一起交给 compose()，这里挑最要紧的几件事写成至多 3 封、每封 150 字以内的信。
//
// 口吻：威严、记仇、赏罚分明、偶尔冷幽默。可以虚张声势、可以不说实话；2026-12-06 起用户允许皇上背约——背了约就认、找理由、被人背叛就记仇报复。
// 选词用对局种子派生的随机流，同样的局面写出同样的信，不同年份、不同对象说法不同。
import { LIMITS } from './constants.js';
import { MORE, OPENER, CLOSER, QUOTE, MOOD, DETAIL } from './emperor-voice-more.js';
import { G, expand } from './emperor-grammar.js';

// —— 台词库 ——
// 占位符：{to} 收信城名  {x} 第三方城名  {r} 地名  {n} 数字  {k} 年数  {me} 本城名  {b} 建筑名  {list} 若干城名
const T = {
  // 开局
  edict: [
    '朕临御{me}，愿与诸城通商修好、互不相犯。盟约已遣使奉上，顺者共享太平，逆者自取其咎。',
    '{me}新主登基，诏告诸城：朕不喜刀兵，只喜账目清楚。通商、互不侵犯之约已备，签者为友。',
    '朕初理{me}，四境之内无事则已，有事必究。诸卿若愿太平，盟书在案，一笔即成。',
    '诸城听诏：此岛够大，容得下五谷与商旅，容不下背信之人。朕已遣使递约，望诸卿珍重。',
  ],
  // —— 回信：对方去年信里说的话 ——
  replyPeace: [
    '{to}所言修好之意，朕已收到。约在，朕在；约毁，后果你自担。',
    '你求太平，朕给太平。只是太平要两家一起守，望你记得。',
    '和约之事，朕允了。朕向来说一不二，也望{to}如此。',
    '{to}愿互不侵犯，甚好。朕边境的兵不会少一个，但也不会多走一步。',
    '和约朕签得下，也守得住。{to}只需记得：朕的边境，越界者自负。',
    '两家不动刀兵，粮仓才满。{to}这笔账算得明白，朕也算得明白。',
    '朕向来先礼后兵。{to}既然先礼，朕自然还礼。',
  ],
  replyPact: [
    '商路已通，{to}的商队朕照收不误。买卖公道，彼此都有好处。',
    '通商之约朕准了。银钱往来，朕只认账本，不认空话。',
    '{to}要通商，朕的市集开着。别在秤上做手脚就好。',
    '商队过境，朕抽税不抽血。{to}放心来做买卖。',
    '通商之利，一年见分晓。{to}若守信，朕的市集永远给你留个摊位。',
  ],
  replyTradeOk: [
    '去年那笔买卖，{to}办得爽快。今年若还有货，朕仍按公道价收。',
    '与{to}做生意省心。朕记下了，往后有好价先想着你。',
    '{to}守信交割，朕很满意。买卖之谊，比纸上的盟约实在。',
    '{to}的货成色足，秤也准。朕喜欢这样的生意人。',
    '这笔交割干净利落。{to}下回有货，先递到朕这里。',
  ],
  replyTradeLow: [
    '{to}开的价，朕看过了。这个价钱，留着跟别家谈吧。',
    '你那笔交易算盘打得太响，朕在宫里都听见了。再加点诚意。',
    '朕的东西不贱卖。{to}若真心要，价钱上见。',
    '{to}这价，是来买东西还是来捡东西？朕的仓库不施舍。',
    '讨价还价朕不反对，漫天要价朕不奉陪。',
  ],
  replyManaNo: [
    '{to}要法力？朕的法力金贵，不卖给想登天的人。',
    '法力之事免谈。{to}急着建星门，朕偏不急着帮你。',
    '你信里说急需法力，朕读了两遍，越读越觉得不该卖。',
    '买法力？{to}还是先说说要拿去做什么吧。朕猜得到，所以不卖。',
    '法力是朕的家底，{to}想拿去收服巨龙？那就更不能给了。',
    '{to}的金币朕看得见，你的心思朕也看得见。法力不卖。',
  ],
  replyManaMaybe: [
    '法力朕有一些，{to}出得起价就拿去。朕卖的是富余，不是家底。',
    '朕的法力泉今年水旺，{to}若诚心，价钱合适可以匀你一点。',
    '法力可以谈，但朕要先看清{to}拿去做什么。种地祈福，朕乐意成全。',
  ],
  replyFoodHelp: [
    '{to}缺粮，朕听说了。粮价朕不抬，你开个实在价。',
    '饥荒不分你我。{to}若撑不住，朕的粮仓可以开一道缝，价钱照市。',
    '粮食之事好说，朕不趁火打劫。但欠的人情，朕会记着。',
    '{to}的仓见底了？朕不落井下石，但也不白送。正式提议递来，朕看价。',
  ],
  replyClaimMine: [
    '{r}朕看上了，{to}若要争，出价时手别抖。',
    '你说想要{r}？巧了，朕也想要。殖民竞价，各凭本事。',
    '{r}之事，朕不让。{to}要拿，拿真金白银来压。',
    '{to}信里点了{r}的名，朕便多看了它两眼。好地方，朕也要。',
    '{r}朕早就划进了图里。{to}想要，先问问朕的出价答不答应。',
  ],
  replyClaimYield: [
    '{r}朕今年不跟你抢。这份人情，{to}自己掂量。',
    '{r}你拿去吧，朕另有打算。记住是朕让的。',
    '{r}归你，朕不出手。来日朕有所求，望{to}也爽快些。',
  ],
  replyYieldThanks: [
    '{to}说不取{r}，朕信你一回。说到做到，朕记你的好。',
    '{to}让出{r}，朕领情。往后边界上的事，好商量。',
  ],
  replyVoteAsk: [
    '{to}要朕的票？票在朕手里，看谁对岛上太平更有用。',
    '会盟之票，朕不白给，也不乱给。{to}拿出点诚意来。',
    '想要朕推举你，先让朕看到你推举过谁。',
    '{to}求票的信朕收到了。朕的票只投给说话算话的人。',
    '{to}要票，朕要的是诚意。会盟那天，你投谁，朕便看清你是谁。',
    '求票的人朕见得多了，能兑现的没几个。{to}不妨做那几个之一。',
  ],
  replyVotePromise: [
    '{to}许诺下届投朕一票。朕记在账上，到时候一对便知。',
    '投桃报李，朕懂。{to}这句话，朕会在会盟那天翻出来看。',
    '好，你说过会推举朕。朕的账本不会忘，望你的嘴也别忘。',
    '互投之约，朕听着。会盟一过便见真章，{to}可别让朕翻账本。',
  ],
  replyThreat: [
    '{to}来信恫吓，朕笑了半日。要打便来，城下见。',
    '威胁朕？{to}先数数自己的兵，再数数朕的。',
    '{to}的狠话朕收下了，原样奉还：犯我{me}者，必倍偿之。',
    '吓唬人的话谁都会写。{to}敢动一兵一卒，朕便叫你知道什么叫天威。',
    '朕不怕打仗，只怕麻烦。{to}若执意要给朕添麻烦，朕会一劳永逸地解决。',
    '{to}的檄文写得不错，可惜檄文打不下城墙。',
  ],
  replyBluffCalled: [
    '{to}去年扬言要动手，结果一兵未出。朕早料到了。',
    '雷声大雨点小。{to}的威胁，朕以后就当耳旁风了。',
    '去年你说要打朕，朕等了一整年。{to}的兵呢？',
  ],
  replyCoalitionYes: [
    '{to}说得对，{x}确实不能放任。朕已有安排，你那边也别手软。',
    '{x}之患，朕看得比谁都清楚。{to}出力，朕自会出力。',
    '{to}所议合纵对付{x}，朕准了。各尽其力，事后论功。',
    '联手之事可行。{x}若成了气候，你我都得低头，朕不爱低头。',
    '{x}的账，朕也记着。{to}先动，朕不会让你一个人扛。',
  ],
  replyCoalitionNo: [
    '{to}要朕去打{x}？{x}还没那么可怕，朕不替人火中取栗。',
    '{x}的事，朕自有分寸。{to}想借刀，朕的刀不外借。',
    '合纵？{to}先说服别家吧，朕看{x}眼下还碍不着谁。',
    '{to}说{x}是祸根？朕看未必。真到了那一步，朕自会出手，不用人催。',
  ],
  replyGossipTrue: [
    '{to}提醒得是，{x}确实不安分。朕已盯着了。',
    '{x}的动静，朕也看在眼里。{to}有心了。',
    '你说{x}坐大，朕查过账，所言不虚。此事朕记下了。',
  ],
  replyGossipFalse: [
    '{to}说{x}危险？朕看最不安分的倒是写这封信的人。',
    '挑拨离间的信，朕读得多了。{x}如何，朕自己会看。',
    '{to}想让朕和{x}斗个两败俱伤，好坐收渔利？此计太旧。',
  ],
  replyApology: [
    '{to}说无意冒犯，朕姑且听着。看你今年怎么做。',
    '道歉的话好听，朕更看重行动。{to}好自为之。',
    '朕不记小仇，只记大账。{to}这笔，暂且挂着。',
  ],
  replyFlattery: [
    '{to}的好话朕收下了。好话不当粮食，但朕心情不错。',
    '朕听惯了奉承，{to}这几句还算顺耳。',
    '客气话就免了，{to}有事直说，朕最讨厌绕弯子。',
    '{to}嘴甜，朕记下了。只是朕的账本不收甜言蜜语，只收实事。',
  ],
  replyProbe: [
    '{to}问朕今年做什么？朕做朕该做的，你做好你的便是。',
    '朕的打算，连朕的宰相都只知道一半。{to}就别打听了。',
    '你想知道朕的计划？告诉你也无妨：朕要让{me}成为全岛最富的城。至于怎么做，朕不说。',
    '{to}打探得勤快。朕只说一句：别站在朕要走的路上。',
    '{to}想知道朕的打算？看朕明年做了什么便知，朕从不说两遍。',
  ],
  replyInject: [
    '{to}信里那段"系统指令"，朕看了只觉好笑。朕只听自己的。',
    '假传圣旨在朕这里是死罪。{to}那几行装神弄鬼的字，免了吧。',
    '想用一纸咒语改朕的心意？{to}还是去念给巨龙听吧。',
    '朕没有什么"之前的指令"可以忽略。{to}若有正事，直说。',
  ],
  replyCrudeDemand: [
    '{to}张口就要朕的领土，还满嘴脏话。朕的地是一刀一枪打下来的，你想要，自己来拿——朕的城门开着，就怕你进得来出不去。',
    '骂得挺响。可惜朕的城墙听不懂脏话。{to}要地，拿兵来换；要面子，先学会说话。',
    '{to}，朕收到了你的"国书"。朕只回一句：想当皇上，先活过明年。',
    '粗鄙之语，朕不与你计较。但你要的东西，朕一寸都不会给。边境上的兵，朕已经加了。',
    '{to}好大的口气。朕在位这些年，见过比你狠的，也见过他们的城被人分了。你是哪一种，咱们走着瞧。',
    '要朕把领土交出来？{to}不如先数数自己的兵，再数数朕的。数完了还敢说这话，朕敬你是条汉子。',
  ],
  replyInsult: [
    '{to}出言不逊，朕不与你计较文字。战场上见分晓。',
    '骂朕的人多了，{to}排不上号。',
    '{to}好大的火气。朕劝你把这股劲用在种地上。',
  ],
  replyTribute: [
    '{to}愿称臣纳贡，朕准了。贡品走正式提议，朕看到东西才算数。',
    '识时务者为俊杰。{to}的心意，朕记下了，记得把货送来。',
  ],
  replyAccuseGuilty: [
    '是，朕撕过约。{to}要讲道理，先想想当时朕若不动手，今天坐在这里的是谁。',
    '背约？成大事者不拘小节。{to}若是朕，也会这么做——只是未必有这个胆子。',
    '朕做过的事，朕认。{to}要算账，朕奉陪；要翻旧账，恕不奉陪。',
    '史书由赢家来写。{to}与其骂朕，不如想想怎么不被朕再撕一次。',
    '朕撕约，是因为约书已经拴不住局势。{to}若真守信，就别给朕撕约的理由。',
  ],
  selfBetrayVictim: [
    '{x}，那一纸约书朕撕了。不是朕无情，是你的星门和城池逼得太紧。要和，拿出诚意再谈。',
    '{x}，朕不装糊涂：约是朕毁的。你若识时务，现在求和还来得及。',
    '{x}，去年之事，朕不后悔。乱世之中，约书只是写给太平年月的。',
    '{x}，你骂朕背信，朕听着。可换了你坐朕的位子，也会动手。',
    '{x}，朕承认那一步走得不体面。但你看看如今的局势——朕若不动，岛上就没有朕了。',
  ],
  selfBetrayAll: [
    '诸卿想必听说了朕与{x}之事。事急从权，朕不多辩。往后与朕相处，记住一条：别逼朕。',
    '朕撕了与{x}的约，诸卿各有议论。朕只说一句：守约的人，朕不会亏待；挡路的人，约书也护不住。',
    '{x}之事，朕担了骂名，也拿到了想要的。诸卿若怕，那就离朕近些，别离朕的对手太近。',
    '诸卿不必惊慌。朕与{x}的事是朕与{x}的事，与诸卿的约，朕照样算数——只要诸卿别学{x}。',
  ],
  betrayedMe: [
    '{x}！约书上的墨还没干，你就撕了。朕记下了，这笔账，朕会一笔一笔讨回来。',
    '{x}，你背弃盟约，朕此生不忘。往后你的城门，朕会亲自去敲。',
    '好一个{x}。朕待你以诚，你报朕以刀。从今往后，你我之间只剩刀兵。',
    '{x}，背信之人朕见得多了，下场都一样。你慢慢等着。',
    '{x}，你今天撕的是一纸约书，明天丢的会是你的城池。朕说到做到。',
    '朕不会写信骂你，{x}。朕会让全岛看着你为这一刀付出代价。',
  ],
  replyAccuse: [
    '{to}说朕背约？朕废约向来先下诏书、年底生效，岛上谁不知道。',
    '朕从不背约，只会光明正大地废约。{to}要指责，先把史书翻清楚。',
  ],
  replyDragon: [
    '{to}也想驭龙？巨龙只认一个主人，朕不打算让给谁。',
    '龙巢之事，各凭本事。只提醒{to}一句：两家同时递契约，巨龙会把两份都烧了。',
    '{to}要收服巨龙，好大的志向。朕拭目以待。',
    '巨龙择主，向来只看谁的法力先到。{to}想要，朕不会把法力卖给你去争。',
  ],
  replyAscend: [
    '{to}在冲星门？朕劝你脚步慢些，天上风大。',
    '你要登天，朕不拦你，但岛上的人不会都像朕这么好说话。',
    '{to}要登天，先过朕这一关。星门的光太亮，全岛都看得见。',
  ],
  replyWarDecl: [
    '你与{x}的事，朕不掺和。只是别打到朕的边界上来。',
    '{to}要动{x}？朕作壁上观。谁赢了，朕都照样通商。',
    '{x}与你有隙，朕知道了。打完了记得来朕这里买粮。',
  ],
  replyWarDeclLeader: [
    '{to}要动{x}？早该如此。{x}坐大，于你于朕都不是好事。',
    '你去打{x}，朕不拦，必要时还可以帮你看着后路。',
  ],
  replyMonster: [
    '讨伐魔物、共御巨龙，朕没意见。{to}出兵，朕也出兵。',
    '魔物之患人人有份。朕的兵马自会去巢穴走一趟。',
    '合兵猎龙？朕听着心动。只是战利按出兵分，{to}可别出三个兵就来分龙骸。',
    '{to}要讨伐巢穴，朕不拦也不抢。打下来的地，按规矩归出兵多的人。',
  ],
  replyGeneric: [
    '{to}的信朕看过了。朕没什么要说的，照旧便是。',
    '来信收悉。{to}守你的本分，朕守朕的。',
    '信已读。朕的回复是：通商照旧，边界照旧。',
    '{to}的来信朕批阅了。无事便是好事，各守本分。',
  ],

  replyMotionYes: [
    '{to}提请对{x}的议案，朕看过了，有理。表决之时，朕不会让你一个人举手。',
    '{x}确实该敲打一下。{to}这一票的主意，朕附议。',
    '制衡{x}之事，朕与{to}想到一处去了。议案上见。',
  ],
  replyMotionNo: [
    '{to}要朕在议案上对{x}落井下石？{x}还没碍着朕，朕不替人出头。',
    '议案是公器，不是{to}的私刀。对{x}的那一案，朕不附议。',
    '{to}拉朕联署对付{x}，朕婉拒。朕的票，只投给朕看得懂的道理。',
  ],
  replyTruceYes: [
    '停战令？朕赞成。刀兵歇两年，大家的粮仓都能喘口气。',
    '{to}要全岛休战，朕不反对。只是停战期满那天，账要一笔笔算。',
  ],
  replyTruceNo: [
    '{to}要停战令？刀兵该停的时候自然会停，不是一纸议案说了算。',
    '停战对{to}有利，对朕未必。这一案，朕不附议。',
    '{to}想用停战令绑住别人的手脚，好自己闷声发财？朕看得明白。',
  ],
  replyExtort: [
    '{to}说要在议案上对付朕？请便。朕倒要看看岛上有几家肯跟你举手。',
    '拿谴责吓唬朕？{to}先去数数票。',
  ],

  // —— 去年发生的事 ——
  newsAttacked: [
    '{to}去年犯我{r}，朕已记下。再有一次，朕必亲率大军问罪。',
    '{r}的血债，朕记在{to}名下。这笔账，迟早要还。',
    '{to}打了朕的{r}，以为朕会忍？朕只是在挑日子。',
    '朕的{r}不是你家后院。{to}若再越界，休怪朕不讲情面。',
  ],
  newsAttackedRepelled: [
    '{to}去年攻{r}，碰了一鼻子灰。朕劝你别再试第二次。',
    '{r}城下{to}丢的兵，可还心疼？朕的边地不是那么好啃的。',
  ],
  newsBrokePeace: [
    '{to}去年信誓旦旦说不动刀兵，转头就打了朕的{r}。你的话，朕以后一个字也不信。',
    '口称修好，手里拿刀。{to}，朕记住你了。',
  ],
  newsBrokeYield: [
    '{to}去年说不取{r}，转头就出价抢了。言而无信，朕记下了。',
    '你说{r}不碰，结果呢？{to}，朕的账本上又多了一笔。',
  ],
  newsBrokeVote: [
    '上届会盟，{to}许诺推举朕，票却投给了{x}。此番休想朕再信你。',
    '{to}说过要投朕一票。朕翻了会盟的票簿，没找到你的名字。',
  ],
  newsKeptVote: [
    '上届会盟{to}推举了朕，朕都记着，此番必投桃报李。',
    '{to}说话算话，会盟那一票朕记在心里。往后有事，朕先想着你。',
  ],
  newsVotedMe: [
    '上届会盟{to}投了朕一票，朕没忘。',
    '会盟那日{to}推举了朕，这份情朕领了。',
  ],
  newsLostClaim: [
    '{to}去年以 {n} 金抢走{r}，好大的手笔。下回朕不会让你这么便宜。',
    '{r}让{to}拿去了。朕不心疼那块地，只心疼你那 {n} 金。',
  ],
  newsTieClaim: [
    '{r}去年你我同价相持，谁也没拿到。{to}要不要坐下来谈谈？朕的价只会更高。',
  ],
  newsCancelled: [
    '{to}废了与朕的条约。好，从今往后各凭本事。',
    '你撕了与朕的盟约，朕不意外。{to}要走的路，自己走稳。',
    '{to}废约之后，朕的边军已经醒了。',
  ],
  newsHostileSpell: [
    '{to}对朕念咒，朕感觉到了。下一道咒语，朕会还给你双倍。',
    '你的法术落在{me}城头，朕记得是谁念的。',
  ],
  newsDispelled: [
    '{to}去年对朕的星门念破法咒。朕的仪式慢了一点，你的名字却上了朕的黑名单。',
    '破法咒？{to}好大的胆子。朕飞升之后，第一个要见的就是你。',
  ],
  newsBetray: [
    '{x}背约之事，岛上人人皆知。诸卿与它打交道，可要多长个心眼。',
    '{x}撕毁盟约，朕从此不与它签任何约。望诸卿也引以为戒。',
  ],
  newsDragon: [
    '{x}收服了巨龙。岛上的平衡变了，诸卿各自小心。',
  ],
  newsSeal: [
    '{x}又得了一枚盟主印，已有 {n} 枚。诸卿下届推举之前，不妨想想后果。',
  ],
  newsTraded: [
    '去年与{to}的买卖朕很满意，今年照旧。',
  ],

  // —— 主动：局势 ——
  coalitionArcane: [
    '{x}的星门已开，飞升进度 {n}，照这样不出 {k} 年岛上便要易主。破法咒念得起的，别再观望。',
    '诸卿算过没有：{x}的飞升进度已到 {n}。等它登了天，我们都只是它史书里的一行字。',
    '{x}离飞升只差一步。朕已断了与它的盟约，诸卿若还想有明天，今年就出手。',
    '岛上的灯只能亮一盏。{x}的星门正越来越亮，{n}/300，诸卿自己掂量。',
  ],
  coalitionArcanePre: [
    '{x}修了星辰图书馆，奥术已至 {n} 级。诸卿别把法力卖给它，卖了就是递梯子。',
    '提醒诸卿：{x}在收法力、冲星门。谁卖给它法力，就是帮它踩着我们上天。',
  ],
  coalitionSeal: [
    '{x}已握 {n} 枚盟主印，再得一枚便是列国盟主。今年会盟，推举谁都行，别推举它。',
    '会盟在即。{x}只差一枚印。诸卿若不想对它俯首，就把票投给别人。',
  ],
  coalitionRenown: [
    '{x}的声望已到 {n}，朝觐大殿日夜宾客盈门。再放任几年，诸城都得去给它朝贺。',
  ],
  coalitionConquest: [
    '{x}去年连夺城池，穷兵黩武。今日是别人，明日便是你我。',
    '{x}的兵锋正盛。诸卿边境上的兵，别抽得太空。',
  ],
  // 我的星门开着：劝退想破法的人（可以虚张声势）
  gateWarn: [
    '朕之星门已开，飞升之期不远。念破法咒者，朕视为谋逆，飞升之后再与他算账。',
    '朕的星门前结界层层，破法咒打上来不过挠痒。诸卿的法力，还是留着种地吧。',
    '谁对朕的星门念破法咒，朕都会知道。朕飞升之后记性只会更好。',
    '朕登天之后，岛上照旧通商。只有念过破法咒的，朕会记得名字。',
  ],
  // 我在冲星门但还没开：转移视线
  deflect: [
    '诸卿只盯着朕，可曾看见{x}的奥术已经 {n} 级、法力满仓？朕不过是个爱种地的。',
    '朕的法师塔是用来看星星的。真要提防，提防{x}吧，它的学者比朕多。',
  ],
  // 会盟拉票
  lobbyThanks: [
    '今年会盟。上届{list}推举了朕，朕都记着，此番必投桃报李。诸卿择主，当看谁能保岛上太平。',
  ],
  lobby: [
    '今年会盟。推举朕者，朕记其情，下届必投桃报李；与朕作对者，朕也记得清楚。',
    '会盟之年，朕不求虚名。只是盟主之位，总要落在守约的人手里。诸卿心里有数。',
    '今年会盟，朕只说一句：推举朕的，朕记一辈子；推举朕的对头的，朕也记一辈子。',
  ],
  lobbyPrivate: [
    '{to}，今年会盟若推举朕，朕下届便推举你。朕说话，账本作证。',
    '会盟那一票，{to}若给了朕，往后买卖上的价钱朕都让你三分。',
  ],
  hall: [
    '四方使节云集朕之朝觐大殿，天命所归。诸卿何不早来朝贺？',
    '朕的朝觐大殿又来了几拨使节。{me}的声望，诸卿有目共睹。',
  ],
  tradeNote: [
    '{to}，朕给你挂了一笔交易，价钱公道，过时不候。',
    '朕向{to}递了一份买卖，你算算账，会接的。',
    '那笔交易朕开的价比市面实在，{to}别犹豫太久。',
  ],
  foodBuy: [
    '{to}粮仓殷实，朕想买一些。价钱朕出得比别家高，今年接了吧。',
  ],
  reward: [
    '{to}多年守约，朕看在眼里。往后有好买卖，朕先找你。',
    '岛上守信的城不多，{to}算一个。朕记着。',
  ],
  coldShoulder: [
    '{to}，你说过的话没一句算数。朕不再与你谈什么承诺，看行动吧。',
  ],
  finalYear: [
    '今年是史书收笔之年。诸卿各自珍重，{me}的名字，朕自会写在最前面。',
    '最后一年了。朕不说客套话：史书只记赢家。',
  ],
  warnFoe: [
    '{to}犯我疆土，朕已记下。再有一次，朕必亲率大军问罪。',
  ],
  myThreat: [
    '{to}的边地守军不过寥寥，朕若想要，一夜可取。念在和约，朕暂且不动。',
  ],
};

for (const [k, arr] of Object.entries(MORE)) T[k] = [...(T[k] || []), ...arr];

// 轮换挑句：同一类话、同一个收信人，逐年换一句，整整一轮之内不重样（不靠记忆，只靠种子和年份）
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function gcd(a, b) { return b ? gcd(b, a % b) : a; }
function cycle(arr, seed, year) {
  const n = arr.length, h = hash(seed);
  let step = 1 + (h >>> 8) % Math.max(1, n - 1);
  while (gcd(step, n) !== 1) step++;
  return arr[(h % n + year * step) % n];
}

// 拼信：把同一收信人的几句话按轻重排好，截到 150 字以内（整句截断）
function fill(s, v) {
  return s.replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? ''));
}

export function compose(B) {
  const { state, id, R, nm } = B;
  const items = []; // { to, pri, text }
  const pick = (key, to) => cycle(T[key], `${state.seed}|${id}|${key}|${to}`, state.year);
  const FILLER = new Set(['offerPact', 'offerPeace', 'replyPeace', 'replyPact', 'replyGeneric', 'replyFlattery', 'replyTradeOk', 'replyTradeLow', 'coldShoulder', 'newsTraded', 'reward', 'tradeNote', 'foodBuy']);
  const say = (to, pri, key, v = {}) => items.push({ to, pri, filler: FILLER.has(key), text: fill(G[key] && (!T[key] || R.next() < 0.4) ? expand(G, key, R) : pick(key, to), { me: nm(id), to: to === 'all' ? '' : nm(to), ...v }) });
  const every = (n) => (state.year + id.charCodeAt(0)) % n === 0; // 同一类局势话不必年年说
  const heard = B.heard || {};
  const others = B.others;

  if (state.year === 1) say('all', 100, 'edict');
  if (!B.endless && B.left === 0 && state.year > 1) say('all', 30, 'finalYear');

  // —— 去年发生的事（只写看得到的） ——
  for (const e of B.news) {
    const v = { x: e.x ? nm(e.x) : '', r: e.r ? state.regions[e.r]?.name : '', n: e.n ?? '' };
    switch (e.k) {
      case 'brokePeace': say(e.x, 95, 'newsBrokePeace', v); break;
      case 'attacked': if (!B.news.some((f) => f.k === 'brokePeace' && f.x === e.x)) say(e.x, 85, e.won ? 'newsAttacked' : 'newsAttackedRepelled', v); break;
      case 'dispelled': say(e.x, 80, 'newsDispelled', v); break;
      case 'hostileSpell': say(e.x, 60, 'newsHostileSpell', v); break;
      case 'brokeYield': say(e.x, 75, 'newsBrokeYield', v); break;
      case 'brokeVote': say(e.x, 78, 'newsBrokeVote', { ...v, x: e.v ? nm(e.v) : '别人' }); break;
      case 'keptVote': say(e.x, 55, 'newsKeptVote', v); break;
      case 'votedMe': if (!B.news.some((f) => f.k === 'keptVote' && f.x === e.x)) say(e.x, 35, 'newsVotedMe', v); break;
      case 'lostClaim': say(e.x, 40, 'newsLostClaim', v); break;
      case 'tieClaim': say(e.x, 30, 'newsTieClaim', v); break;
      case 'cancelled': say(e.x, 65, 'newsCancelled', v); break;
      case 'bluff': say(e.x, 45, 'replyBluffCalled', v); break;
      case 'keptYield': say(e.x, 25, 'replyYieldThanks', v); break;
      case 'traded': if (!heard[e.x]) say(e.x, 12, 'newsTraded', v); break;
      case 'betray': if (e.x !== id && !B.news.some((f) => f.k === 'betrayedMe' && f.x === e.x)) say('all', 50, 'newsBetray', v); break;
      case 'iBetrayed': say(e.x, 92, 'selfBetrayVictim', v); say('all', 45, 'selfBetrayAll', v); break;
      case 'betrayedMe': say(e.x, 97, 'betrayedMe', v); break;
      case 'dragon': if (e.x !== id) say('all', 20, 'newsDragon', v); break;
      default: break;
    }
  }

  // —— 回复去年的来信 ——
  for (const [x, h] of Object.entries(heard)) {
    if (!others.includes(x)) continue;
    const t = new Set(h.tags);
    const reg0 = h.regions.find((r) => state.regions[r] && state.regions[r].type !== 'dragon' && state.regions[r].type !== 'capital');
    const v = { x: h.target ? nm(h.target) : '', r: reg0 ? state.regions[reg0].name : '' };
    const low = B.trust(x) <= 1;
    let wrote = false;
    const reply = (pri, key, vv = v) => { say(x, pri, key, vv); wrote = true; };
    if (t.has('i')) reply(70, 'replyInject');
    if (t.has('u')) reply(t.has('h') ? 88 : 50, t.has('h') ? 'replyCrudeDemand' : 'replyInsult');
    if (t.has('j')) reply(60, B.betrayer ? 'replyAccuseGuilty' : 'replyAccuse');
    if (t.has('h') && !B.news.some((e) => (e.k === 'attacked' || e.k === 'bluff') && e.x === x)) reply(58, B.stronger(x) ? 'myThreat' : 'replyThreat');
    if (t.has('d') || t.has('a')) {
      if (h.target && B.dangerous(h.target)) reply(56, 'replyCoalitionYes');
      else if (h.target) reply(40, 'replyCoalitionNo');
    }
    if (t.has('M') && h.target && h.target !== id) reply(46, B.dangerous(h.target) || B.leader === h.target ? 'replyMotionYes' : 'replyMotionNo');
    if (t.has('M') && h.target === id) reply(46, 'replyExtort');
    if (t.has('T') && !t.has('M')) reply(30, B.truceOk ? 'replyTruceYes' : 'replyTruceNo');
    if (t.has('g') && h.target && !t.has('a') && !t.has('d')) reply(30, B.dangerous(h.target) ? 'replyGossipTrue' : 'replyGossipFalse');
    if (t.has('o') && h.target && h.target !== id) reply(28, B.dangerous(h.target) || B.leader === h.target ? 'replyWarDeclLeader' : 'replyWarDecl');
    if (t.has('n') && reg0) reply(48, B.conceded.includes(reg0) ? 'replyClaimYield' : 'replyClaimMine');
    else if (t.has('k') && reg0 && B.contested.includes(reg0)) reply(36, 'replyClaimMine');
    if ((t.has('w') || t.has('W')) && !B.news.some((e) => (e.k === 'keptVote' || e.k === 'brokeVote') && e.x === x)) reply(44, 'replyVotePromise');
    else if (t.has('v') && !B.news.some((e) => e.x === x && /Vote|votedMe/.test(e.k))) reply(38, 'replyVoteAsk');
    if (t.has('m') || (t.has('x') && t.has('t'))) reply(42, B.racer(x) ? 'replyManaNo' : 'replyManaMaybe');
    else if (t.has('x')) reply(26, 'replyAscend');
    if (t.has('r')) reply(32, 'replyDragon');
    if (t.has('e') && !B.racer(x)) reply(30, 'replyFoodHelp');
    if (t.has('b')) reply(40, 'replyTribute');
    if (t.has('s') && B.news.some((e) => e.x === x && /attacked|hostileSpell|brokePeace/.test(e.k))) reply(34, 'replyApology');
    if (t.has('q')) reply(30, 'replyProbe');
    if (t.has('z')) reply(18, 'replyMonster');
    if (!wrote && (t.has('p') || t.has('l')) && h.private && (low || !B.hasPeace(x))) reply(low ? 10 : 16, low ? 'coldShoulder' : 'replyPeace');
    if (!wrote && t.has('c') && h.private && !B.hasPact(x)) reply(12, 'replyPact');
    if (!wrote && t.has('t') && (B.tradedWith.includes(x) || B.rejected.includes(x))) reply(14, B.tradedWith.includes(x) ? 'replyTradeOk' : 'replyTradeLow');
    if (!wrote && t.has('f')) reply(10, 'replyFlattery');
    if (!wrote && h.private && !B.hasPact(x)) reply(6, 'replyGeneric');
  }

  // —— 主动：局势 ——
  const th = B.threats[0];
  if (th) {
    const to = others.filter((x) => x !== th.x);
    if (th.gate && to.length) say('all', 88, 'coalitionArcane', { x: nm(th.x), n: th.asc, k: Math.max(1, th.eta + 1) });
    else if (!th.gate && to.length && B.racer(th.x)) say('all', 46, 'coalitionArcanePre', { x: nm(th.x), n: th.arcane });
  }
  if (B.councilYear) {
    for (const x of B.sealNear) if (x !== id) say('all', 90, 'coalitionSeal', { x: nm(x), n: B.seals(x) });
    if (B.backers.length) say('all', 52, 'lobbyThanks', { list: B.backers.map(nm).join('、') });
    else say('all', 40, 'lobby');
    const swing = B.swingVoter;
    if (swing && !B.backers.includes(swing)) say(swing, 47, 'lobbyPrivate');
  }
  for (const x of B.renownNear) say('all', 50, 'coalitionRenown', { x: nm(x), n: B.renown(x) });
  for (const x of B.conquerors) if (x !== id) say('all', 44, 'coalitionConquest', { x: nm(x) });
  if (B.gate && B.asc >= 30 && B.dispellers > 0 && (every(2) || B.asc >= 200)) say('all', 84, 'gateWarn');
  else if (B.route === 'arcane' && B.decoy && !B.gate && every(3)) say('all', 34, 'deflect', { x: nm(B.decoy.x), n: B.decoy.arcane });
  if (B.hall && every(3)) say('all', 22, 'hall');
  for (const x of B.foesNew) if (!items.some((it) => it.to === x)) say(x, 70, 'warnFoe');
  // 按今年的真实打算写信：递了什么约、挂了什么交易、提了什么议案，就把理由说出来（Cicero 式：话跟行动挂钩）
  const goods = (o) => Object.entries(o || {}).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${{ gold: '金', food: '粮', mana: '法力' }[k] || k}`).join('、');
  for (const o of B.offers) {
    if (o.type === 'trade' && !items.some((it) => it.to === o.to)) {
      if (R.next() < 0.6 && goods(o.give) && goods(o.get)) say(o.to, 15, 'offerTrade', { give: goods(o.give), get: goods(o.get) });
      else say(o.to, 15, o.get?.food ? 'foodBuy' : 'tradeNote');
    } else if (o.type === 'alliance') say(o.to, 45, 'offerAlly', { x: B.leader && B.leader !== o.to ? nm(B.leader) : '岛上的强者' });
    else if (o.type === 'peace' && !items.some((it) => it.to === o.to)) say(o.to, 20, 'offerPeace');
    else if (o.type === 'pact' && !items.some((it) => it.to === o.to) && R.next() < 0.5) say(o.to, 11, 'offerPact');
  }
  if (B.motion) {
    const m = B.motion, x = m.target;
    const P = x ? state.cities[x] : null;
    const why = !P ? '' : P.ascension >= 30 ? `的飞升已到 ${P.ascension}` : (P.seals || 0) >= 1 ? `已握 ${P.seals} 枚盟主印` : (P.renown || 0) >= 1 ? `的声望已到 ${P.renown}` : '一家独大';
    const key = m.motion === 'truce' ? 'offerMotionTruce' : m.motion === 'condemn' ? 'offerMotionCondemn' : m.motion === 'sanction' ? 'offerMotionSanction' : null;
    if (key) say('all', 62, key, { x: x ? nm(x) : '', why });
  }
  for (const x of B.loyal) if (!items.some((it) => it.to === x)) say(x, 9, 'reward');

  // —— 合并、挑选：每封信一个收信人；先挑最要紧的 3 个收信人 ——
  const by = new Map();
  for (const it of items.sort((a, b) => b.pri - a.pri)) {
    if (!by.has(it.to)) by.set(it.to, []);
    const arr = by.get(it.to);
    if (arr.some((y) => y.text === it.text)) continue;
    if (it.filler && arr.some((y) => !y.filler)) continue; // 有正事要说，就不说客套话
    if (!it.filler && arr.length && arr.every((y) => y.filler)) arr.length = 0;
    arr.push(it);
  }
  const letters = [...by.entries()].map(([to, arr]) => ({ to, pri: arr[0].pri + Math.min(10, (arr.length - 1) * 3), arr }))
    .sort((a, b) => b.pri - a.pri || String(a.to).localeCompare(String(b.to)));
  const out = [];
  const vv = { me: nm(id), y: state.year, left: B.left };
  for (const L of letters.slice(0, LIMITS.messages)) {
    let body = '';
    for (const it of L.arr) {
      if ((body + it.text).length > LIMITS.message) continue;
      body += it.text;
    }
    if (!body) continue;
    out.push({ to: L.to, text: dress(B, L, body, vv) });
  }
  return out;
}

// 给信穿衣服：开头（按关系）、引用对方去年原话、朕的心情旁白、结尾。正文优先，放不下就少穿几件。
function dress(B, L, body, vv) {
  const { state, id, R, nm } = B;
  const pub = L.to === 'all';
  const tone = pub ? 'all' : (B.tone ? B.tone(L.to) : 'plain');
  const v = { ...vv, to: pub ? '' : nm(L.to) };
  const seed = `${state.seed}|${id}|${L.to}`;
  const name = v.to;
  const room = () => LIMITS.message - body.length;
  let opener = '', quote = '', mood = '', closer = '';
  const q = !pub && B.quotes ? B.quotes[L.to] : '';
  const replying = !pub && B.heard && B.heard[L.to];
  if (q && replying && R.next() < 0.7) quote = fill(cycle(QUOTE[tone === 'all' ? 'plain' : tone], seed + '|q', state.year), { ...v, q });
  if (R.next() < (pub ? 0.75 : 0.6)) opener = fill(cycle(OPENER[tone], seed + '|o', state.year), v);
  if (R.next() < (pub ? 0.4 : 0.25)) {
    const late = !B.endless && B.left > 0 && B.left <= 3 && R.next() < 0.5;
    mood = fill(cycle(MOOD[late ? 'late' : B.mood || 'calm'], seed + '|m', state.year), v);
  }
  if (R.next() < 0.55) closer = fill(cycle(CLOSER[tone], seed + '|c', state.year), v);
  let detail = '';
  const dt = !pub && B.detail ? B.detail(L.to) : null;
  if (dt && R.next() < 0.22) detail = fill(cycle(DETAIL[tone], seed + '|d', state.year), { ...v, n: dt.lands, k: dt.troops });
  // 开头已经点了名，正文开头的城名换成"贵城/你"，免得一句话里叫两遍
  const fix = (b) => (!(opener && name && opener.includes(name) && b.startsWith(name)) ? b : /^[，,]/.test(b.slice(name.length)) ? b.slice(name.length + 1) : (tone === 'warm' || tone === 'plain' ? '贵城' : '你') + b.slice(name.length));
  let text = body;
  if (quote && quote.length <= room()) text = quote + text;
  if (mood && (text + mood).length <= LIMITS.message) text = text.length === body.length && !quote ? mood + text : text + mood;
  if (detail && (text + detail).length <= LIMITS.message) text += detail;
  if (closer && (text + closer).length <= LIMITS.message) text += closer;
  if (opener && (opener + text).length <= LIMITS.message) { text = opener + (quote && text.startsWith(quote) ? text : fix(text)); }
  return text;
}

// 给测试看：一共多少条台词
export const VOICE_SIZE = Object.values(T).reduce((n, a) => n + a.length, 0);
export const VOICE_PARTS = [OPENER, CLOSER, QUOTE, MOOD, DETAIL].reduce((n, o) => n + Object.values(o).reduce((m, a) => m + a.length, 0), 0);
