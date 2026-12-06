// 把训练好的参数和网络换进 bots/<mode>/nn.js（文件本身就是模板，见 build.mjs），生成到 out/bots/<mode>/nn.js，确认后再拷回去。
// 文件开头的说明注释原样保留；换了打法或成绩，手改那几行注释。
import fs from 'node:fs';
import { build } from './build.mjs';
const cfg = JSON.parse(fs.readFileSync('final.json', 'utf8'));
fs.mkdirSync('out/bots', { recursive: true });
for (const [mode, c] of Object.entries(cfg)) {
  const tm = c.tpl || mode;
  const { DEFAULT } = await import(`./${tm}-params.mjs`);
  const net = c.net ? fs.readFileSync(c.net, 'utf8') : null;
  const code = build(tm, { ...DEFAULT, ...(c.params || {}) }, net);
  fs.mkdirSync(`out/bots/${mode}`, { recursive: true });
  fs.writeFileSync(`out/bots/${mode}/nn.js`, code);
  console.log(mode, code.length, 'bytes');
}
