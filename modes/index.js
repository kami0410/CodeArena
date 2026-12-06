import fs from 'node:fs';
import tank from './tank.js';
import cycles from './cycles.js';
import bomb from './bomb.js';
import soccer from './soccer.js';
import planets from './planets.js';
import snake from './snake.js';
import crystal from './crystal.js';
import relic from './relic.js';
import brawl from './brawl.js';

export const MODES = { tank, cycles, bomb, soccer, planets, snake, crystal, relic, brawl };
export const MODE_LIST = [tank, cycles, bomb, soccer, planets, snake, crystal, relic];
// 多人混战（四人）：不进 MODE_LIST，赛季、闯关、每日挑战这些两人玩法都不受影响
export const FFA_LIST = [brawl];

// 引擎源码原文：给写代码的大模型看，和 Claude 写擂主程序时读到的一模一样（信息对等）。
// sourceTokens 是粗估的 token 数（中英混排按 2.6 字符/token），只用来估算花费。
for (const m of [...MODE_LIST, ...FFA_LIST]) {
  m.source = fs.readFileSync(new URL(`./${m.id}.js`, import.meta.url), 'utf8');
  m.sourceTokens = Math.round(m.source.length / 2.6);
}
