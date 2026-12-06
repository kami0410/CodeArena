// 把参数和网络嵌进模板，得到一份可以直接上场的独立程序。
// 已上场的模式不再单独留模板：bots/<模式>/nn.js 本身就是模板，只是参数行、网络行填了训练好的值。
// 参数行 `const P = …`（乱斗 PO、足球 PP）和网络行 `const NET = …` 各占一行，重训时只换这两行。
// 还没上场的模式（爆破、足球）仍用 <名字>-super.tpl.js。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOTS = path.resolve(HERE, '../../bots');
// 模板名 → 已上场的程序（tank = tank2 不开 Gemini 走位：P.gem 为空时两者逐字相同的旧逻辑）
// relic / brawl 指现行版本（旧的 relic-super、brawl-super 已被 relic2、brawl2 取代，删了；要看翻 git 历史）
const SHIPPED = { tank: 'tank', tank2: 'tank', snake: 'snake', crystal: 'crystal', planets: 'planets', relic: 'relic', relic2: 'relic', cycles: 'cycles', brawl: 'brawl', brawl2: 'brawl' };

export function tplFile(name) {
  if (name.endsWith('.js') && fs.existsSync(name)) return name;
  name = path.basename(name).replace(/-super\.tpl\.js$/, ''); // 兼容旧写法 TPL=relic2-super.tpl.js
  const own = path.join(HERE, `${name}-super.tpl.js`);
  if (fs.existsSync(own)) return own;
  if (SHIPPED[name]) return path.join(BOTS, SHIPPED[name], 'nn.js');
  throw new Error(`没有模板 ${name}`);
}

// net 为空时网络行恢复成 null（和从空白模板生成一样）
export function build(name, params, net = null) {
  let src = fs.readFileSync(tplFile(name), 'utf8');
  src = src.replace(/^(?:\/\*@P\*\/)?const (P|PO|PP) = .*$/m, (_, v) => `const ${v} = ${JSON.stringify(params)};`);
  src = src.replace(/^(?:\/\*@NET\*\/)?const NET = .*$/m, net ? `const NET = ${net};` : '/*@NET*/const NET = null;/*@NET*/');
  return src;
}
