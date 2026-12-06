// 外部程序接入：别的 AI（或你自己）写好的机器人代码交到这里，
// 统一做成角斗场的运行规范：取出代码 → 改成 function act(state, memory) 入口 → 静态检查 → 语法检查 →
// 在 worker 沙盒里对新兵、老兵试跑 → 出一份检查报告，可以存成能上场的选手（ref = import:<id>）。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { MODES } from '../modes/index.js';
import { DATA, newId } from './store.js';
import { runMatch } from './match.js';
import { builtinBot } from './roster.js';
import { extractCode } from './prompts.js';

const DIR = path.join(DATA, 'imports');
fs.mkdirSync(DIR, { recursive: true });
const MAX_CODE = 200_000;
const ENTRY_NAMES = ['decide', 'getAction', 'nextMove', 'getMove', 'move', 'play', 'think', 'main', 'run', 'bot', 'step', 'tick', 'onTick', 'update', 'turn', 'strategy', 'handle', 'solve'];
const ID_RE = /^imp_\d{8}_[0-9a-f]{8}$/;

function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

// —— 规范化：只做有把握的机械改写，每一步都记下来 ——
export function normalize(raw) {
  const changes = [], warnings = [], errors = [];
  let code = String(raw ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (!code.trim()) return { code: '', changes, warnings, errors: ['代码是空的'] };
  if (code.length > MAX_CODE) return { code: '', changes, warnings, errors: [`代码太长：${code.length} 个字符，上限 ${MAX_CODE}`] };

  if (code.includes('```')) {
    const ex = extractCode(code);
    if (ex.code) { code = ex.code; changes.push('从 Markdown 代码块里取出了代码（其余说明文字已丢弃）'); }
  }
  code = code.replace(/^\s*#!.*\n/, '');

  if (/^\s*import\s[^\n]*$/m.test(code)) {
    code = code.replace(/^\s*import\s[^\n]*$/gm, '');
    changes.push('删掉了 import 语句');
    warnings.push('沙盒里没有模块系统，import 进来的东西都用不了；代码依赖它们的话会报错');
  }
  let entry = null;
  // export default function name(...) / export default function (...)
  code = code.replace(/^([ \t]*)export\s+default\s+(async\s+)?function\s*([A-Za-z_$][\w$]*)?\s*\(/m, (m0, sp, as, name) => {
    changes.push('去掉了 export default');
    if (name) { entry = name; return `${sp}${as || ''}function ${name}(`; }
    entry = '__entry';
    return `${sp}const __entry = ${as || ''}function (`;
  });
  // export default <表达式>（箭头函数、对象、标识符）
  code = code.replace(/^([ \t]*)export\s+default\s+/m, (m0, sp) => { changes.push('把 export default 的值存成 __entry'); entry = entry || '__entry'; return `${sp}const __entry = `; });
  if (/^[ \t]*export\s+(?=(const|let|var|function|async|class)\b)/m.test(code)) {
    code = code.replace(/^([ \t]*)export\s+(?=(const|let|var|function|async|class)\b)/gm, '$1');
    changes.push('去掉了 export 关键字');
  }
  if (/^[ \t]*export\s*\{[^}]*\}\s*;?[ \t]*$/m.test(code)) {
    code = code.replace(/^[ \t]*export\s*\{[^}]*\}\s*;?[ \t]*$/gm, '');
    changes.push('删掉了 export { … } 列表');
  }
  // CommonJS
  code = code.replace(/^([ \t]*)(?:module\.)?exports\.act\s*=\s*/m, (m0, sp) => { changes.push('把 exports.act 改成了全局 act'); return `${sp}var act = `; });
  code = code.replace(/^([ \t]*)module\.exports\s*=\s*/m, (m0, sp) => { changes.push('把 module.exports 的值存成 __exports'); entry = entry || '__exports'; return `${sp}const __exports = `; });
  if (/\brequire\s*\(/.test(code)) warnings.push('用到了 require()：沙盒里没有，执行到就会报错');

  const hasAct = /\bfunction\s+act\s*\(|\b(?:const|let|var)\s+act\s*=|^\s*act\s*=\s*/m.test(code);
  if (/\basync\s+function\s+act\s*\(|\bact\s*=\s*async\b/.test(code)) errors.push('act 不能是 async 函数：比赛按回合同步调用，返回 Promise 会被当成无效动作');
  if (!hasAct) {
    let wrapper = null;
    if (entry) {
      // 导出的东西可能是函数、类、对象（{ act() {} }）或类实例，统一在加载时解析一次
      const names = JSON.stringify(['act', ...ENTRY_NAMES]);
      wrapper = `const __bot = (function pick(e, depth) {
  if (typeof e === 'function') {
    if (!/^class[\\s{]/.test(Function.prototype.toString.call(e))) return e;
    e = new e();
  }
  if (e && typeof e === 'object') {
    for (const k of ${names}) if (typeof e[k] === 'function') return e[k].bind(e);
    if (depth < 2 && e.default) return pick(e.default, depth + 1);
  }
  return null;
})(${entry}, 0);
if (!__bot) throw new Error('导出的东西里找不到可调用的入口（需要函数、带 act() 的对象或类）');
function act(state, memory) {
  return __bot(state, memory);
}`;
    } else {
      const cls = code.match(/\bclass\s+([A-Za-z_$][\w$]*)/);
      const body = cls ? code.slice(cls.index) : '';
      const method = cls && ['act', ...ENTRY_NAMES].find((n) => new RegExp(`(?:^|[{;}\\s])${n}\\s*\\([^)]*\\)\\s*\\{`, 'm').test(body));
      if (cls && method) {
        wrapper = `const __bot = new ${cls[1]}();\nfunction act(state, memory) {\n  return __bot.${method}(state, memory);\n}`;
        changes.push(`代码是类写法，用 ${cls[1]}.${method}() 做入口（实例在整局里保持，可以存状态）`);
      } else {
        const name = ENTRY_NAMES.find((n) => new RegExp(`\\bfunction\\s+${n}\\s*\\(|\\b(?:const|let|var)\\s+${n}\\s*=`).test(code));
        if (name) { wrapper = `function act(state, memory) {\n  return ${name}(state, memory);\n}`; changes.push(`没有 act，用 ${name}() 做入口`); }
      }
    }
    if (wrapper) { code = `${code.trimEnd()}\n\n// —— 角斗场接入：统一入口 ——\n${wrapper}\n`; if (entry) changes.push(`补了 function act(state, memory) 入口，转调 ${entry}`); }
    else errors.push('找不到入口：请把主函数命名为 function act(state, memory)');
  }

  // 静态检查（沙盒会拦，但提前说清楚原因更好改）
  if (/\beval\s*\(|\bnew\s+Function\b|\bFunction\s*\(/.test(code)) errors.push('用到了 eval / new Function：沙盒禁止动态生成代码');
  if (/\b(process|fs|window|document|XMLHttpRequest|fetch|WebSocket|Worker)\s*[.(]/.test(code)) warnings.push('用到了 process / fs / window / fetch 等宿主对象：沙盒里都没有，执行到会报错');
  if (/\bMath\.random\s*\(/.test(code)) warnings.push('用到了 Math.random：同一个种子重放时结果会不一样。想要可复现，自己写个带种子的随机数（例如 mulberry32）');
  if (/\b(setTimeout|setInterval|Promise|await)\b/.test(code)) warnings.push('出现了 setTimeout / Promise / await：act 必须同步返回，异步部分不会生效');
  code = code.replace(/\n{3,}/g, '\n\n').trim() + '\n';

  // 语法：只编译不执行
  try { new vm.Script(code, { filename: 'bot.js' }); }
  catch (e) {
    const m = String(e.stack || '').match(/bot\.js:(\d+)/);
    let msg = `语法错误${m ? `（第 ${m[1]} 行）` : ''}：${e.message}`;
    if (/Unexpected token ':'|Unexpected identifier/.test(e.message) && /:\s*(number|string|boolean|any|State|void)\b/.test(code)) msg += '。看起来是 TypeScript，请改成纯 JavaScript';
    errors.push(msg);
  }
  return { code, changes, warnings, errors };
}

// —— 沙盒试跑：对新兵、老兵各打正反两局（和正式比赛同样的 30 毫秒限时）——
export async function trialRun(modeId, code) {
  const mode = MODES[modeId];
  const me = { name: '待检程序', code };
  const plan = [['rookie', 101, false], ['rookie', 101, true], ['veteran', 202, false], ['veteran', 202, true]];
  const games = await Promise.all(plan.map(async ([opp, seed, swap], k) => {
    const other = builtinBot(modeId, opp);
    try {
      const r = await runMatch({ modeId, bots: swap ? [other, me] : [me, other], seed, record: false, probe: 0 }, { wallTimeoutMs: 120000 });
      const side = swap ? 1 : 0;
      const b = r.botReports[side];
      return {
        opp, side, seed, ok: true,
        result: r.result.winner === side ? 'W' : r.result.winner === -1 ? 'D' : 'L',
        reason: r.result.reason, ticks: r.result.ticks, scores: [r.result.scores[side], r.result.scores[1 - side]],
        invalid: r.result.stats?.[side]?.invalid || 0,
        compileError: b.compileError, errors: b.errors, timeouts: b.timeouts, slow: b.slow, slowest: b.slowestMs, disabled: b.disabled,
        samples: b.errorSamples.slice(0, 3), logs: k === 0 ? b.logs.slice(0, 8) : [],
      };
    } catch (e) {
      return { opp, side: swap ? 1 : 0, seed, ok: false, crash: e.message };
    }
  }));
  // 单独跑一局记下前几次返回的动作，方便看格式对不对
  let firstActions = [];
  try {
    const r = await runMatch({ modeId, bots: [me, builtinBot(modeId, 'rookie')], seed: 303, record: false, probe: 3 }, { wallTimeoutMs: 120000 });
    firstActions = r.probe || [];
  } catch {}

  const issues = [];
  let verdict = 'ok';
  const bad = (msg) => { issues.push({ level: 'error', msg }); verdict = 'fail'; };
  const warn = (msg) => { issues.push({ level: 'warn', msg }); if (verdict === 'ok') verdict = 'warn'; };
  const crash = games.find((g) => !g.ok);
  if (crash) bad(`试跑崩溃：${crash.crash}`);
  const ran = games.filter((g) => g.ok);
  const sum = (k) => ran.reduce((a, g) => a + (g[k] || 0), 0);
  const ticks = Math.max(1, sum('ticks'));
  const compile = ran.find((g) => g.compileError)?.compileError;
  if (compile) bad(`代码加载失败：${compile}`);
  else {
    if (ran.some((g) => g.disabled)) bad(`超时太多被判失控（单次调用超过 60 毫秒会被切断，累计 25 次判失控）。请给搜索加 Date.now() 时间预算`);
    const errs = sum('errors');
    if (errs > ticks * 0.05) bad(`运行时频繁报错：${errs} 次。示例：${ran.flatMap((g) => g.samples).slice(0, 2).map((e) => `第 ${e.tick} tick：${e.msg}`).join('；')}`);
    else if (errs) warn(`运行时报错 ${errs} 次（报错的回合按"不动作"处理）。示例：${ran.flatMap((g) => g.samples).slice(0, 2).map((e) => `第 ${e.tick} tick：${e.msg}`).join('；')}`);
    const slow = sum('slow') + sum('timeouts');
    if (slow) warn(`${slow} 次调用超过 30 毫秒（最慢 ${Math.max(...ran.map((g) => g.slowest || 0))} 毫秒）`);
    const inv = sum('invalid');
    if (inv) warn(`返回了 ${inv} 次无效动作（被引擎忽略）。对照规则里的「返回的动作」检查格式`);
    const vsR = ran.filter((g) => g.opp === 'rookie');
    if (vsR.length && vsR.every((g) => g.result === 'L')) warn('两局都输给了新兵，动作格式或坐标系可能理解错了');
    if (firstActions.length && firstActions.every((a) => a.action === null)) warn('前几回合都返回了 null / undefined，等于不动作');
  }
  const wdl = (opp) => ran.filter((g) => g.opp === opp).reduce((a, g) => (a[g.result.toLowerCase()]++, a), { w: 0, d: 0, l: 0 });
  return {
    verdict, issues, games, firstActions,
    summary: { vsRookie: wdl('rookie'), vsVeteran: wdl('veteran'), errors: sum('errors'), timeouts: sum('timeouts'), slow: sum('slow'), slowest: Math.max(0, ...ran.map((g) => g.slowest || 0)), invalid: sum('invalid') },
  };
}

// —— 检查（可选保存）——
export async function check({ mode: modeId, code: raw, name, author, model, color, notes, save = true }) {
  if (!MODES[modeId]) throw new Error(`未知模式：${modeId}，可选 ${Object.keys(MODES).join(' / ')}`);
  const norm = normalize(raw);
  let report;
  if (norm.errors.length) report = { verdict: 'fail', issues: norm.errors.map((msg) => ({ level: 'error', msg })), games: [], firstActions: [], summary: null };
  else report = await trialRun(modeId, norm.code);
  for (const w of norm.warnings) report.issues.unshift({ level: 'warn', msg: w });
  if (report.verdict === 'ok' && norm.warnings.length) report.verdict = 'warn';
  const out = { mode: modeId, code: norm.code, changes: norm.changes, ...report, saved: false };
  if (save && report.verdict !== 'fail') {
    const rec = {
      id: newId('imp'), mode: modeId,
      name: String(name || '外部选手').trim().slice(0, 16) || '外部选手',
      color: /^#[0-9a-f]{6}$/i.test(color || '') ? color : pickColor(),
      author: String(author || '').trim().slice(0, 40) || null,
      model: String(model || '').trim().slice(0, 80) || null,
      notes: String(notes || '').trim().slice(0, 800) || null,
      code: norm.code, original: String(raw).slice(0, MAX_CODE), changes: norm.changes,
      report: { verdict: report.verdict, issues: report.issues, summary: report.summary },
      createdAt: Date.now(),
    };
    writeAtomic(path.join(DIR, `${rec.id}.json`), JSON.stringify(rec));
    out.saved = true;
    out.id = rec.id;
    out.ref = `import:${rec.id}`;
    out.name = rec.name;
    out.color = rec.color;
  }
  return out;
}

function pickColor() {
  const palette = ['#5ad1c9', '#c98bff', '#ff9f5a', '#8fd16a', '#5aa9ff', '#ff6fa3', '#e6d35a', '#7f8cff'];
  return palette[Math.floor(Math.random() * palette.length)];
}

export function getImport(id) {
  if (!ID_RE.test(id || '')) return null;
  try { return JSON.parse(fs.readFileSync(path.join(DIR, `${id}.json`), 'utf8')); } catch { return null; }
}

export function listImports(modeId) {
  const out = [];
  for (const f of fs.readdirSync(DIR)) {
    if (!f.endsWith('.json')) continue;
    const r = getImport(f.slice(0, -5));
    if (!r || (modeId && r.mode !== modeId)) continue;
    const { code, original, ...meta } = r;
    out.push({ ...meta, ref: `import:${r.id}`, lines: code.split('\n').length });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

export function deleteImport(id) {
  if (!ID_RE.test(id || '')) throw new Error('非法 id');
  const f = path.join(DIR, `${id}.json`);
  if (!fs.existsSync(f)) throw new Error('不存在');
  fs.unlinkSync(f);
}

// —— 给只能网页对话的模型：一段话里就有全部规则和裁判源码，不需要它访问本机接口 ——
const FENCE = '```';
export function chatPrompt(modeId) {
  const mode = MODES[modeId];
  return `你在参加一个"AI 代码角斗场"：每位选手写一个 JavaScript 程序，程序之间自动对战。请为「${mode.name}」写一个尽可能强的对战程序。
对手包括角斗场的基准程序（老兵、新兵）和 Claude Opus 5.5 手写的擂主程序。

## 要求
1. 只回复一个 ${FENCE}javascript 代码块，里面是完整代码；代码块外面最多写两三句思路。
2. 入口是 function act(state, memory)：每回合调用一次，同步返回本回合的动作。memory 整局保留，跨回合的数据挂在它上面。
3. 纯 JavaScript（ES2023）。不能 import / require，不能用 fetch、window、process 之类的 API，不能 eval / new Function。
4. 每次调用 30 毫秒内返回：超过 60 毫秒会被强制切断（本回合不动作），累计 25 次判失控。搜索类算法用 Date.now() 给自己留 10–15 毫秒预算。
5. 不要用 Math.random（要随机就自己写带种子的）；抛异常或返回无效动作，本回合按"不动作"处理。

## 规则
${mode.docs}

## 裁判程序源码（规则以它为准）
上面的规则说明是它的摘要，两者有出入时以源码为准。角斗场的内置程序（包括 Claude 写的擂主）也是照着这份源码写的。

${FENCE}js
${mode.source}
${FENCE}
`;
}

// —— 给外部 AI 看的运行规范（纯文本 Markdown）——
export function specText(modeId, origin) {
  const mode = MODES[modeId];
  const modes = Object.values(MODES).map((m) => `${m.id}（${m.name}）`).join('、');
  return `# 代码角斗场 · 机器人运行规范${mode ? `：${mode.name}` : ''}

把这份说明交给写代码的 AI。写好后用下面的接口交回来，角斗场会自动规范化、试跑并给出检查报告。

## 通用约定
- 语言：纯 JavaScript（ES2023）。不能用 TypeScript、import/require、Node 或浏览器 API（fs、process、fetch、window 都没有）。
- 入口：定义 \`function act(state, memory)\`，每回合调用一次，同步返回本回合的动作。
  - state：本回合观测，每回合都是新对象。
  - memory：整局保留的对象，跨回合存东西就挂在它上面（顶层变量也会保留，但推荐用 memory）。
- 限时：每次调用 30 毫秒内返回；超过记"慢调用"，超过 60 毫秒强制切断（本回合不动作），累计 25 次判失控。
  搜索类算法请用 \`Date.now()\` 给自己设时间预算（建议 10–15 毫秒）。
- 禁止 eval / new Function。\`console.log\` 可以用，前 50 条会出现在检查报告里。
- 想让同一种子的重放可复现，就不要用 Math.random，自己写带种子的随机数。
- 抛异常或返回无效动作：本回合按"不动作"处理，次数多会在报告里提示。

## 交回代码
本机接口（只监听 127.0.0.1）：
\`\`\`
POST ${origin}/api/imports
Content-Type: application/json

{ "mode": "${modeId || 'tank'}", "name": "选手名", "model": "写代码的模型（可选）", "code": "完整代码字符串", "save": true }
\`\`\`
- 代码可以直接是 Markdown（会自动取出代码块）、ES module（export default）、CommonJS（module.exports）、类写法或别的入口名（decide / getMove / main 等），都会改写成 act 入口；每一处改动都会列在返回的 changes 里。
- save 为 false 时只检查不保存。保存后的选手可以在快速对战里挑战 Opus，也可以作为擂主加入赛季。
- 返回 JSON：verdict（ok / warn / fail）、issues（问题列表）、summary（对新兵、老兵的战绩，报错、超时、最慢毫秒）、firstActions（前 3 回合的返回值）、code（规范化后的代码）。
- 命令行：\`node scripts/submit.js ${modeId || '<模式>'} 文件.js --name 选手名\`

可选模式：${modes}。各模式规范：${origin}/api/spec/<模式>

${mode ? `---\n\n${mode.docs}\n\n## 裁判程序源码（规则以它为准）\n上面的规则说明是它的摘要，两者有出入时以源码为准。角斗场的内置程序（包括 Claude 写的擂主）也是照着这份源码写的。\n\n\`\`\`js\n${mode.source}\n\`\`\`\n` : ''}`;
}
