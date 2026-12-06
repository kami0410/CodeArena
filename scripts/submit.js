// 把一份机器人代码交给本机运行中的角斗场：自动规范化 + 沙盒试跑，打印检查报告。
// 用法：node scripts/submit.js <模式> <文件> [--name 选手名] [--model 模型名] [--dry] [--out 规范化后的代码保存路径] [--json]
//   --dry   只检查不保存
//   --json  原样输出接口返回的 JSON（给别的程序 / AI 解析用）
// 服务地址默认 http://127.0.0.1:<ARENA_PORT 或 5177>，也可以用 ARENA_URL 指定。
import fs from 'node:fs';

const args = process.argv.slice(2);
const flag = (k) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v ?? ''; };
const bool = (k) => { const i = args.indexOf(k); if (i < 0) return false; args.splice(i, 1); return true; };
const name = flag('--name'), model = flag('--model'), out = flag('--out');
const dry = bool('--dry'), asJson = bool('--json');
const [mode, file] = args;
if (!mode || !file) {
  console.log('用法：node scripts/submit.js <模式> <文件> [--name 选手名] [--model 模型名] [--dry] [--out 路径] [--json]');
  console.log('模式：tank / cycles / bomb / soccer / planets / snake');
  process.exit(2);
}
const base = process.env.ARENA_URL || `http://127.0.0.1:${process.env.ARENA_PORT || 5177}`;
const code = fs.readFileSync(file, 'utf8');

let res;
try {
  res = await fetch(`${base}/api/imports`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode, code, name: name || undefined, model: model || undefined, save: !dry }) });
} catch (e) {
  console.error(`连不上 ${base}：先启动角斗场（node server/index.js 或 start.bat）。${e.cause?.code || e.message}`);
  process.exit(1);
}
const o = await res.json();
if (!res.ok) { console.error(`接口报错：${o.error || res.status}`); process.exit(1); }
if (asJson) { console.log(JSON.stringify(o, null, 2)); process.exit(o.verdict === 'fail' ? 1 : 0); }

const V = { ok: '可以上场', warn: '能跑，有提醒', fail: '跑不起来' };
console.log(`\n结论：${V[o.verdict] || o.verdict}${o.saved ? `（已保存为「${o.name}」，ref = ${o.ref}）` : dry ? '（只检查，未保存）' : ''}`);
if (o.changes?.length) { console.log('\n自动规范化：'); for (const c of o.changes) console.log(`  ✓ ${c}`); }
if (o.issues?.length) { console.log('\n问题：'); for (const i of o.issues) console.log(`  ${i.level === 'error' ? '✗' : '!'} ${i.msg}`); }
if (o.summary) {
  const w = (x) => `${x.w} 胜 ${x.d} 平 ${x.l} 负`;
  const s = o.summary;
  console.log(`\n试跑：对新兵 ${w(s.vsRookie)}；对老兵 ${w(s.vsVeteran)}；报错 ${s.errors}，超时 ${s.slow + s.timeouts}，最慢 ${s.slowest}ms，无效动作 ${s.invalid}`);
}
if (o.firstActions?.length) { console.log('\n前 3 回合返回：'); o.firstActions.forEach((a, k) => console.log(`  #${k + 1} ${JSON.stringify(a.action)}`)); }
if (out && o.code) { fs.writeFileSync(out, o.code); console.log(`\n规范化后的代码已写到 ${out}`); }
if (o.saved) console.log(`\n挑战 Opus：${base}/#/quick?mode=${mode}&a=${o.ref}&b=builtin:opus`);
process.exit(o.verdict === 'fail' ? 1 : 0);
