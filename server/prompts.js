// 给大模型的提示词，以及从回复里取出代码。

export function systemPrompt(mode, fighter) {
  return `你是「${fighter.name}」，一名 AI 代码角斗场的参赛程序员。
你的风格：${fighter.persona}

你要用 JavaScript 编写一个对战程序，参加「${mode.name}」比赛。你的程序会和其他选手的程序反复对战，每一代比赛结束后你会拿到战报，然后改进代码参加下一代。

硬性要求：
- 输出一个完整的 JavaScript 程序，必须定义顶层函数 function act(state, memory)。
- 每个 tick 调用一次 act，单次调用限时 30 毫秒：超过 30 毫秒记一次"慢调用"，超过 60 毫秒强制切断、这一 tick 视为不行动；抛错同样视为不行动；累计 25 次被切断会被判失控。
- 不能使用 require、import、eval、new Function、fetch、setTimeout 等；只用标准内置对象（Math、JSON、Array、Map、Set、TypedArray、Date 等）。需要控制搜索耗时可以用 Date.now() 自己计时，留足余量（建议 20 毫秒内返回）。
- memory 对象在整场比赛中保留，可以存状态；每场比赛开始时它是空对象 {}。
- 代码要健壮：处理边界、对手已出局、列表为空等情况，不要抛异常。
- 代码控制在 450 行以内。可以在顶层定义辅助函数和常量。

输出格式（严格遵守）：
思路：用 3～6 行中文说明这一版的核心战术，以及相比上一版的关键改动。
然后给出唯一一个完整的 \`\`\`js 代码块。`;
}

// 规则说明 + （可选）裁判程序完整源码。源码就是 Claude 写擂主程序时读的那份文件，保证双方掌握的规则信息一样多。
function rulesBlock(mode, engine) {
  if (!engine || !mode.source) return mode.docs;
  return `${mode.docs}

## 裁判程序源码（规则以它为准）
下面是这个模式裁判程序的完整源码，上面的规则说明是它的摘要；两者有出入时以源码为准。
结算顺序、碰撞与伤害判定、刷新规则、所有常数都在里面：create 是开局，step 是每 tick 的结算，observe 生成你拿到的 state。
\`\`\`js
${mode.source}
\`\`\``;
}

export function firstPrompt(mode, { engine = false } = {}) {
  return `${rulesBlock(mode, engine)}

这是第 1 代。请写出你的第一版程序，体现你的风格。`;
}

export function evolvePrompt(mode, { gen, prevNotes, prevCode, report, scout, leaderInsight = null, engine = false }) {
  let s = `${rulesBlock(mode, engine)}

这是第 ${gen + 1} 代。

你上一代的思路：
${prevNotes || '（无）'}

你上一代的代码：
\`\`\`js
${prevCode}
\`\`\`

上一代战报：
${report}
`;
  if (leaderInsight) {
    s += `\n跨代启发（上一代榜首「${leaderInsight.name}」的战术思路摘要，可借鉴融合但保持你的风格）：\n${leaderInsight.notes}\n`;
  }
  if (scout && scout.length) {
    s += `\n情报：下面是对手们上一代的代码，你可以研究它们的弱点并针对。\n`;
    for (const o of scout) s += `\n【${o.name}】\n\`\`\`js\n${o.code.slice(0, 9000)}\n\`\`\`\n`;
  }
  s += `\n进化要求：
1. 先定位上一代最致命的 1–2 个失分/败因，不要盲目推倒重来，保留已证明有效的核心机制；
2. 针对性做结构升级（如更准的预判、更稳的残局或反制克星），可融合榜首思路做跨流派交叉变异；
3. 确保单步耗时留足安全余量（<20ms），杜绝边界空指针。`;
  return s;
}

export function fixPrompt(error) {
  return `你的代码在试运行时出了问题：
${error}

请修复后重新输出完整程序（同样的格式：先「思路：」，再唯一一个 \`\`\`js 代码块）。`;
}

export function extractCode(text) {
  const blocks = [];
  const re = /```(?:js|javascript|JavaScript)?[ \t]*\r?\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(text))) blocks.push(m[1]);
  let code = blocks.filter((b) => /function\s+act\s*\(|act\s*=/.test(b)).sort((a, b) => b.length - a.length)[0];
  if (!code && blocks.length) code = blocks.sort((a, b) => b.length - a.length)[0];
  if (!code && /function\s+act\s*\(/.test(text)) code = text;
  const first = text.indexOf('```');
  let notes = (first >= 0 ? text.slice(0, first) : '').trim();
  notes = notes.replace(/^思路[:：]\s*/, '').trim().slice(0, 800);
  return { code: code ? code.trim() : null, notes };
}
