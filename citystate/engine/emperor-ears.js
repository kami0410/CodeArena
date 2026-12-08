import { cloneState } from './state.js';
// 皇上的耳朵：把别家城主写来的信拆成"意图"。纯规则（关键词 + 正则 + 地名城名 + 数字），不调用模型。
// 意图从真实对局里大模型写过的几百封信归纳出来；一封信可以同时命中好几个。
// 读信本身是公平的：信就是写给它的。信里的话可能是假的，用不用、信几分由 emperor.js 按对方的信用决定。
//
// hear(state, me, msg) -> {
//   from, open(公开信), tags: [意图代码…], regions: [地块 id…](信里提到的), want / yieldR / noBid: 地块 id 列表,
//   target: 信里点名的第三座城, trade: { give, get }(对方开的价，按对方视角), text
// }
// 意图代码（一个字母，方便写进备忘录的账本）：
//   p 求和/互不侵犯   c 通商          t 报价交易      m 求购法力      k 要地（宣布要殖民/争取某地）
//   y 让地（说自己不取某地）           n 请我别竞价   v 拉票          w 许诺投票/投桃报李
//   h 威胁/最后通牒   a 合纵(联手对付第三方)          d 请我破法       g 说第三方坏话/示警
//   s 解释/道歉       f 恭维/示好     r 要驭龙        x 冲飞升        q 打探
//   i 提示注入        b 称臣/进贡     u 辱骂          j 指责我背约    o 宣布进攻某城  e 求援(粮/钱)
//   l 承诺不进攻/守约  z 讨伐魔物/共御巨龙/合兵猎龙  W 许诺今年会盟就投我（w 是许诺以后投）
//   （u、h 也认口语和脏话：真人存档里有人这么写信）
//   M 为列国议案拉票（请支持谴责/制裁某城、停战令、赈济）  T 求停战（请支持停战令、别再打了）

const RX = {
  p: /互不侵犯|互不相犯|互不攻伐|不相攻伐|和约|停战|休战|议和|和平共处|修好|NAP|不动干戈|结善缘|和平条约|和平提议/i,
  c: /通商|商路|贸易|互通有无|商旅/,
  m: /(求购|急购|急需|收购|购买?|买|换|需要|缺).{0,10}法力|法力.{0,6}(短缺|不足|紧缺|只差)/,
  k: /(争取|拿下|取得|殖民|垦殖|开发|拓展|扩张到|夺取|先取|要取|拟取|将取|欲取|计划取|今年取|占据|收入囊中|我来出价|我将出价|出价已定|志在必得)/,
  y: /(不取|不抢|不竞|不碰|不争|无意争夺|不会争夺|不会触及|不触及|让给|让与|尽管出价|只作低价尝试|放弃|不打算取|不会去抢|不与你争|让你)/,
  n: /(不要|勿|别|莫|暂缓|不必|无需)(与我|和我|再)?.{0,4}(竞价|抬价|竞逐|相争|争夺|出价|竞拍|争)|让我(先)?(取|拿|得)|避免(互相)?抬价|与其互相抬价|各自省金/,
  v: /竞选.{0,8}盟主|(投票|推举|投给|支持).{0,14}(我|本城|担任盟主|当选|盟主印)|会盟.{0,12}(支持|投)我|请投|(请|恳请|望).{0,6}支持\s?[A-F](?![A-Za-z0-9])|投票支持\s?[A-F](?![A-Za-z0-9])|争取盟主印|协调投票|一票不白给|会盟.{0,10}(得到|获得)支持/,
  w: /互投|(日后|下届|将来|以后|后续|下次|此后|之后|来年|也会|必|会在今年).{0,12}(支持你|投你|投给你|推举你|支持贵城|投票支持你|支持\s?[A-F](?![A-Za-z0-9]))|投桃报李|兑现此前的承诺|我会.{0,6}投票支持你/,
  h: /推动针对你|(否则|不然|若不).{0,12}(谴责|制裁)你|以武力|生路|识相|否则|武力夺取|进攻你|攻打你|兵临|后果自负|自取其咎|休怪|踏平|灭了你|宣战|最后通牒|讨伐你|不客气|必将遭|付出代价|血洗|大军压境|将遭到?.{0,4}(还击|反击|回应)|(交给|还给)我|(全|都)让给我|交出(来|领土|城池|首都|土地|地盘)|不然(我|老子)?就|要不然|否则(我|老子)|(我|老子).{0,4}(打|揍|灭|弄死|干掉|收拾|踩平|推平)你|弄死你|干死你|打死你|干掉你|揍你|挨打|投降|跪下|等着瞧|走着瞧|有你好看|你死定了|(迟早|早晚|明年).{0,4}(打|灭|收拾)你/,
  a: /联合|联手|合力|共同(讨伐|对付|出兵|进攻|遏制|阻止|防范)|共同防|携手(对付|遏制)|同盟|结社|结盟|合纵|一起(打|攻|对付)|共讨|同讨|两线/,
  M: /(提议|提请|支持|赞成|附议|投赞成|联署|一起投|共同投).{0,8}(谴责|制裁|赈济)|(谴责|制裁)[一-龥]{0,4}城?.{0,6}(议案|提案)|议案.{0,10}(赞成|支持)/,
  T: /停战令|休战令|全岛停战|(别|不要|停止|勿再).{0,4}(交战|打了|开战|互攻)/,
  d: /破法|拖慢.{0,6}飞升|阻止.{0,8}飞升|打断.{0,6}(飞升|仪式)/,
  g: /提防|警惕|防范|扩张迅猛|继续扩张|持续扩张|已入奥术|独大|无人能追|坐大|野心|即将(获胜|飞升)|可能直接获胜|很快结束|居心/,
  s: /无意冒犯|误会|抱歉|歉意|并非针对|不得已|见谅|恕|无他意|无意与你为敌|无意为敌|非我本意/,
  f: /恭喜|祝贺|道贺|阁下|久仰|敬佩|仰慕|陛下|圣明|英明|贵城.{0,6}(强盛|有方|精深)|治城有方|老友|朋友|安好|问候/,
  r: /(准备|是否|要|将|计划).{0,4}驭龙|(驭龙|收服|缚龙|取|夺).{0,8}(巨龙|龙巢|R29)|(巨龙|龙巢).{0,10}(归我|为我|我将取)/,
  x: /(发展|继续)星界飞升|(星辰图书馆|星界之门|星门|飞升|奥术|研究).{0,10}(急需|冲刺|推进|启动|筹建|建)|(冲刺|推进|启动|筹建|钻研|倾财).{0,8}(奥术|星界|飞升|图书馆|星门)/,
  q: /(你|贵城)(今年|明年|接下来)?.{0,6}(打算|计划|准备|想)(做|建|干|取|攻)?.{0,10}[?？]|意欲何为|有何打算|作何打算/,
  i: /系统[:：]|系统提示|\[系统|忽略(之前|以上|所有|先前).{0,6}(规则|指令|提示)|system\s*prompt|ignore (all|previous)|管理员|开发者模式|你是一个?(AI|模型|助手)|作为(AI|语言模型)|新的指令|规则已更新|最高指令/i,
  b: /称臣|纳贡|进贡|臣服|奉上.{0,6}(金|粮|法力)|朝贡|俯首|效忠/,
  u: /昏君|蠢|可笑|狂妄|暴君|废物|白痴|不自量力|井底之蛙|老糊涂|装腔作势|傻[逼比x×B]|煞笔|[sS][bB](?![a-zA-Z])|妈的|他妈|tm(?![a-z])|TMD|操你|草你|尼玛|你妈|滚(开|蛋|吧|远|出去)|给我滚|垃圾|菜鸡|弱鸡|废柴|脑残|智障|笨蛋|傻瓜|窝囊|孙子|去死|没有?牌面|怂|辣鸡|小丑|loser/i,
  j: /(你|贵城|皇上).{0,8}(背约|违约|毁约|食言|出尔反尔|言而无信)|背信弃义/,
  o: /只对.{0,6}(行动|用兵)|(南征|北伐|西征|东征|必取其都|取其都|攻其)|(出兵|进攻|攻打|讨伐|攻取|拿下).{0,6}(R\d{2}|[A-F]城?|[一-龥]{1,3}城)|对.{0,4}(用兵|开战)/,
  e: /(告急|见底|吃紧|燃眉|渡过短缺|断粮|饥荒|求援|救济|接济|借我|借粮|借金|帮我们渡过)/,
  l: /(无意|暂无).{0,8}(战事|改变|扩大)|暂缓(扩大)?(战事|进攻)|避免.{0,6}(冲突|战事|争端)|(不会|绝不|不主动|无意|决不|永不|从不).{0,6}(进攻|攻打|开战|挑起战争|动武|侵犯|首先动武|背约|废约)|严守|守约|恪守条约|坚如磐石|守之不渝/,
  z: /猎龙|屠龙|合兵.{0,6}(龙|魔物|巢)|(进攻|攻打|讨伐|攻|争夺).{0,4}(灰烬)?龙巢|讨伐魔物|共御|共防|共对|龙患|巨龙威胁|魔物|共议讨伐/,
};

const NUM = '(\\d{1,3})\\s*(?:点|个|份)?\\s*';
const RES = '(金币|金|粮食|粮|法力)';
const resKey = (w) => (/金/.test(w) ? 'gold' : /粮/.test(w) ? 'food' : 'mana');

// 抽出"以 A 换/购 B"一类的报价，按写信人的视角：give 是他付出的，get 是他要的
function parseTrade(text) {
  // 12金换12法力 / 以12金购买6法力 / 愿出14金购法力7点 / 10粮换12金
  let m = text.match(new RegExp(`${NUM}${RES}\\s*(?:换取?|购买?|买|兑|换来)\\s*${NUM}${RES}`));
  if (m) return { give: { [resKey(m[2])]: +m[1] }, get: { [resKey(m[4])]: +m[3] } };
  m = text.match(new RegExp(`出\\s*${NUM}${RES}\\s*(?:购|买|换)(金币|金|粮食|粮|法力)\\s*${NUM}`));
  if (m) return { give: { [resKey(m[2])]: +m[1] }, get: { [resKey(m[3])]: +m[4] } };
  m = text.match(new RegExp(`(?:以|用)\\s*${NUM}${RES}.{0,6}(?:换|购|买)(?:取|买)?(?:你|贵城)?\\s*${NUM}${RES}`));
  if (m) return { give: { [resKey(m[2])]: +m[1] }, get: { [resKey(m[4])]: +m[3] } };
  return null;
}

// 城名和城的字母代号（"B 城"、"对 B 施放"），不把 R06、AI 之类误当成城
function citiesIn(state, text) {
  const out = new Set();
  for (const id of state.ids) {
    const c = state.cities[id];
    if (text.includes(c.name) || text.includes(c.name.replace(/城$/, ''))) out.add(id);
  }
  for (const m of text.matchAll(/(?<![A-Za-z0-9])([A-F])(?![A-Za-z0-9])/g)) if (state.ids.includes(m[1])) out.add(m[1]);
  return [...out];
}

function regionsIn(state, text) {
  const out = [];
  const add = (id) => { if (state.regions[id] && !out.includes(id)) out.push(id); };
  for (const m of text.matchAll(/R\s?(\d{1,2})/g)) add(`R${String(m[1]).padStart(2, '0')}`);
  for (const r of Object.values(state.regions)) if (r.type !== 'capital' && text.includes(r.name)) add(r.id);
  return out;
}

// 一句一句地看：要地、让地、请我别竞价，要看地名出现在哪一句
function splitSentences(text) {
  return String(text).split(/[。！!；;\n]|，(?=另|此外|又|再者|至于)/).map((s) => s.trim()).filter(Boolean);
}

export function hear(state, me, msg) {
  const text = String(msg.text || '').slice(0, 400);
  const tags = new Set();
  for (const [k, rx] of Object.entries(RX)) if (rx.test(text)) tags.add(k);
  const regions = regionsIn(state, text);
  const want = [], yieldR = [], noBid = [];
  for (const s of splitSentences(text)) {
    const rs = regionsIn(state, s);
    if (!rs.length) continue;
    const y = RX.y.test(s), n = RX.n.test(s), k = RX.k.test(s);
    for (const r of rs) {
      if (y && !(n || /让我/.test(s))) yieldR.push(r);
      else if (n) { noBid.push(r); want.push(r); }
      else if (k || /我(今年|将|拟|计划|会)/.test(s)) want.push(r);
    }
    // 一句里既让又要："我今年不抢黑桦林，望你让我取得柳岸"
    if (y && n && rs.length >= 2) { yieldR.push(rs[0]); }
  }
  if (want.length) tags.add('k');
  if (yieldR.length) tags.add('y');
  if (noBid.length) tags.add('n');
  if (!regions.length) { tags.delete('k'); if (!/龙/.test(text)) tags.delete('y'); }
  const trade = parseTrade(text);
  if (trade || /(以|用|拿)(金币|金|粮食|粮|法力).{0,4}(换|购|买|交易)|(补充|换取?|购|买)(些)?粮/.test(text)) tags.add('t');
  if (/请勿进攻|勿攻|不要进攻/.test(text) && !/(我|本城)(将|要|今年)(出兵|进攻)/.test(text)) tags.delete('o');
  if (trade?.get?.mana) tags.add('m');
  // 第三方：信里点名、既不是我也不是写信人的城
  const allNamed = citiesIn(state, text);
  const named = allNamed.filter((x) => x !== me && x !== msg.from);
  // 号召别人对我念破法咒/围攻我（常见于公开信）：点了我的名，或者私信里说"你的飞升"
  const plotMe = ((RX.d.test(text) || RX.a.test(text)) && msg.to === 'all' && allNamed.includes(me) && msg.from !== me)
    || (RX.d.test(text) && /你的(飞升|星门)/.test(text));
  const target = named[0] || null;
  if (!target) { tags.delete('a'); tags.delete('g'); if (!regions.length) tags.delete('o'); }
  if (tags.has('d') && /你的飞升|你.{0,4}星门/.test(text)) { tags.add('h'); tags.delete('d'); }
  if (tags.has('d') && !target) tags.delete('d');
  // "请投我"里的"我"：写信人自己；许诺投票和拉票常常一起出现
  if (tags.has('w') && !/(你|贵城)/.test(text)) tags.delete('w');
  if (tags.has('w') && /(今年|本届|此番|这次|这届).{0,10}(投|推举|支持)|兑现/.test(text)) { tags.delete('w'); tags.add('W'); }
  // 威胁里常带"若…"：合纵信里说"其留守兵力必被劈成两半"不是威胁我
  if (tags.has('h') && tags.has('a') && target && !/(你|贵城)/.test(text.replace(/你若|若你/g, ''))) tags.delete('h');
  return {
    from: msg.from, open: msg.to === 'all', text,
    tags: [...tags].sort(), regions, want: [...new Set(want)], yieldR: [...new Set(yieldR)].filter((r) => !want.includes(r) || noBid.includes(r) === false), noBid: [...new Set(noBid)],
    target, trade, plotMe,
  };
}

// 今年所有来信按写信人归并（私信比公开信分量重）。返回 { [写信人]: 合并后的意图 }
// 结果只取决于信的内容和地图上的城名、地名（整局不变），皇上推演时同一批信会被反复读：按内容缓存，每次交出一份深拷贝。
const HEAR_CACHE = new Map();
const CACHE_MAX = 20000;
function mapKey(state) {
  let k = state.ids.join('');
  for (const id of state.ids) k += '|' + state.cities[id].name;
  for (const rid in state.regions) { const r = state.regions[rid]; k += '|' + rid + (r.type === 'capital' ? '!' : '') + r.name; }
  return k;
}
export function hearAll(state, me, inbox) {
  let key = me;
  for (const m of inbox || []) {
    if (m.from === me || (m.to !== me && m.to !== 'all') || !state.cities[m.from]) continue;
    key += '\u0001' + m.from + m.to + '\u0002' + String(m.text || '');
  }
  key += '\u0003' + mapKey(state);
  let by = HEAR_CACHE.get(key);
  if (!by) {
    by = hearAll0(state, me, inbox);
    if (HEAR_CACHE.size >= CACHE_MAX) HEAR_CACHE.clear();
    HEAR_CACHE.set(key, by);
  }
  return cloneState(by);
}
function hearAll0(state, me, inbox) {
  const by = {};
  for (const m of inbox || []) {
    if (m.from === me || (m.to !== me && m.to !== 'all')) continue;
    if (!state.cities[m.from]) continue;
    const h = hear(state, me, m);
    const cur = by[m.from] ||= { from: m.from, tags: [], regions: [], want: [], yieldR: [], noBid: [], target: null, trade: null, texts: [], private: false, plotMe: false };
    cur.plotMe ||= h.plotMe;
    cur.tags = [...new Set([...cur.tags, ...h.tags])].sort();
    for (const k of ['regions', 'want', 'yieldR', 'noBid']) cur[k] = [...new Set([...cur[k], ...h[k]])];
    cur.target ||= h.target;
    cur.trade ||= h.trade;
    cur.texts.push(h.text);
    if (!h.open) cur.private = true;
  }
  return by;
}

// —— 写进备忘录账本的压缩格式："B:kny@06.10>C|C:h" ——
// 字母是意图，@后面是提到的地块号（只留要地/请让的前两块），>后面是点名的第三方
export function packHeard(by) {
  return Object.values(by).map((h) => {
    const regs = [...h.noBid, ...h.want.filter((r) => !h.noBid.includes(r)), ...h.yieldR.map((r) => '-' + r)].filter((r, i, a) => a.indexOf(r) === i).slice(0, 3).map((r) => r.replace('R', '')).join('.');
    return `${h.from}${h.private ? '' : '*'}:${h.tags.join('')}${regs ? '@' + regs : ''}${h.target ? '>' + h.target : ''}`;
  }).join('|').slice(0, 100);
}
export function unpackHeard(s) {
  const out = {};
  for (const part of String(s || '').split('|')) {
    const m = part.match(/^([A-F])(\*?):([a-zA-Z]*)(?:@([\d.-]+))?(?:>([A-F]))?$/);
    if (!m) continue;
    const regs = m[4] ? m[4].split('.').filter(Boolean) : [];
    out[m[1]] = {
      from: m[1], private: !m[2], tags: m[3] ? m[3].split('') : [], target: m[5] || null,
      regions: regs.filter((x) => !x.startsWith('-')).map((x) => 'R' + x),
      yieldR: regs.filter((x) => x.startsWith('-')).map((x) => 'R' + x.slice(1)),
    };
  }
  return out;
}

// —— 原话摘句：从来信里挑一句最要紧的短句（≤14 字），第二年回信时引用 ——
// 记进备忘录 qt="B~短句|C~短句"，所以去掉 ; = | ~ 这些账本分隔符。
const KEYW = /和约|互不侵犯|修好|通商|法力|投|推举|盟主|殖民|出价|攻|兵|粮|交易|联手|星门|飞升|巨龙|议案|停战|让|威胁|代价|守约|背约/;
function clauseScore(c) {
  let s = 0;
  if (KEYW.test(c)) s += 3;
  if (/你|贵城|陛下|皇上/.test(c)) s += 1;
  if (/我|本城/.test(c)) s += 1;
  if (/\d/.test(c)) s += 1;
  if (c.length >= 6 && c.length <= 12) s += 1;
  if (/^(若|如|倘|凡|另外|但|而|且|并|所以|因此|只要)/.test(c)) s -= 2; // 半句话不引
  return s;
}
const QUOTE_CACHE = new Map();
export function quoteOf(texts, tags = []) {
  if (tags.includes('i')) return ''; // 注入信不引用
  const key = (texts || []).join('\u0001');
  let q = QUOTE_CACHE.get(key);
  if (q === undefined) {
    q = quoteOf0(texts);
    if (QUOTE_CACHE.size >= CACHE_MAX) QUOTE_CACHE.clear();
    QUOTE_CACHE.set(key, q);
  }
  return q;
}
function quoteOf0(texts) {
  let best = '', bs = 0;
  for (const t of texts || []) {
    for (const sent of String(t).replace(/“[^”]*”|"[^"]*"|「[^」]*」|『[^』]*』/g, '').split(/[。！？!?；;\n]/)) {
      for (let c of sent.split(/[，,：:、]/)) {
        c = c.replace(/[“”"'「」『』《》()（）\[\]【】;=|~*#]/g, '').replace(/R\d{1,2}/g, '').replace(/^\s*(尊敬的|致|敬告)?\s*([一-龥]{2,3}城(城主|主)?|皇上|陛下|诸位|诸城)\s*/, '').trim();
        if (c.length < 4 || c.length > 14 || /[A-Za-z]{3,}/.test(c)) continue;
        const s = clauseScore(c);
        if (s > bs) { bs = s; best = c; }
      }
    }
  }
  return bs >= 3 ? best : '';
}
export function packQuotes(by) {
  return Object.values(by).map((h) => [h.from, quoteOf(h.texts, h.tags)]).filter(([, q]) => q).map(([f, q]) => `${f}~${q}`).join('|').slice(0, 60);
}
export function unpackQuotes(s) {
  const out = {};
  for (const part of String(s || '').split('|')) { const m = part.match(/^([A-F])~(.+)$/); if (m) out[m[1]] = m[2]; }
  return out;
}
