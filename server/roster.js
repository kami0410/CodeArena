// 预设选手与内置基准机器人。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './store.js';
import { MODES } from '../modes/index.js';

export const ROSTER = [
  { id: 'gale', name: '疾风', color: '#ff4d6d', temperature: 0.9, persona: '极度激进。永远在进攻，宁可换血也要持续压制对手，追求速胜。' },
  { id: 'bulwark', name: '铁壁', color: '#4da3ff', temperature: 0.6, persona: '稳健防守。先保证自己不死、不犯低级错误，守住安全边界，等对手失误再一击制胜。' },
  { id: 'schemer', name: '诡算', color: '#b77bff', temperature: 0.9, persona: '狡猾多变。擅长预判对手下一步、设陷阱、诱敌深入，喜欢出其不意的打法。' },
  { id: 'oracle', name: '算尽', color: '#33d69f', temperature: 0.5, persona: '计算型。每一步都做搜索和模拟（前瞻、评估函数、概率估计），用算力碾压对手，但严格控制在时间限制内。' },
  { id: 'tempest', name: '狂澜', color: '#ffb020', temperature: 1.1, persona: '天马行空的实验家。每一代都敢尝试全新的战术思路，不怕推倒重来，偶尔会有惊人的发明。' },
  { id: 'artisan', name: '匠心', color: '#7fe3ff', temperature: 0.7, persona: '极简主义的工匠。代码短小、清晰、绝不出错，把少数几个关键技巧打磨到极致。' },
];

// kind：base = 基准陪练（新兵/老兵）；claude = Claude 家族各模型独立写的擂主程序
const BUILTIN_META = [
  { id: 'rookie', name: '新兵', color: '#8d97aa', kind: 'base', desc: '最简单的手写机器人，用来试运行' },
  { id: 'veteran', name: '老兵', color: '#e0b46a', kind: 'base', desc: '扎实的手写机器人，衡量水平的基准线' },
  { id: 'opus', name: 'Opus 5.5', color: '#ff7a59', kind: 'claude', model: 'claude-opus-5-5', desc: 'Claude Opus 5.5 亲手写的冠军程序，擂主' },
  { id: 'sonnet', name: 'Sonnet 5.5', color: '#b5e655', kind: 'claude', model: 'claude-sonnet-5-5', desc: 'Claude Sonnet 5.5 独立写的擂主程序' },
  { id: 'haiku', name: 'Haiku 5.5', color: '#ff9ecf', kind: 'claude', model: 'claude-haiku-5-5', desc: 'Claude Haiku 5.5 独立写的擂主程序' },
  { id: 'nn', name: '神经网络', color: '#00e5c7', kind: 'nn', desc: '在 Opus 擂主程序上加小型神经网络，由 Claude 在云端用自我对弈 / 神经进化训练，对局胜过 Opus（训练记录见 training/nn/README.md）' },
];
const MODE_IDS = Object.keys(MODES);

const fileOf = (modeId, botId) => path.join(ROOT, 'bots', modeId, `${botId}.js`);
export const builtinMeta = (botId) => BUILTIN_META.find((b) => b.id === botId) || null;
export const hasBuiltin = (modeId, botId) => !!builtinMeta(botId) && fs.existsSync(fileOf(modeId, botId));

// 按文件修改时间缓存：程序文件在服务运行中被更新时，下一局自动用新版
const cache = new Map();
export function builtinCode(modeId, botId) {
  const f = fileOf(modeId, botId);
  const mt = fs.statSync(f).mtimeMs;
  const c = cache.get(f);
  if (c && c.mt === mt) return c.code;
  const code = fs.readFileSync(f, 'utf8');
  cache.set(f, { mt, code });
  return code;
}

// 每个内置程序带上它已经写好的模式列表（某个模型可能还没写完全部模式）
export function builtinList() {
  return BUILTIN_META.map((b) => ({ ...b, modes: MODE_IDS.filter((m) => fs.existsSync(fileOf(m, b.id))) }));
}

export function builtinBot(modeId, botId) {
  const meta = builtinMeta(botId);
  if (!meta) throw new Error(`没有内置机器人 ${botId}`);
  if (!fs.existsSync(fileOf(modeId, botId))) throw new Error(`${meta.name} 还没有这个模式的程序`);
  return { name: meta.name, color: meta.color, code: builtinCode(modeId, botId), ref: `builtin:${botId}` };
}
