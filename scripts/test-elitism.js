// 精英保留的端到端测试：本机假大模型 + 临时数据目录，不消耗额度、不碰真实赛季。
// 第 0 代假模型交出"老兵"代码，第 1 代交出一个什么都不做的程序。
// 开精英保留时第 1 代应该沿用上一代；关掉时应该换上新代码。
// 用法：node scripts/test-elitism.js
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-test-'));
process.env.ARENA_DATA = dataDir;

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const veteran = fs.readFileSync(path.join(root, 'bots/tank/veteran.js'), 'utf8');
const idle = 'function act(state, memory) { return { throttle: 0, steer: 0, aim: 0, fire: false }; }';

let calls = 0;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const msgs = JSON.parse(body || '{}').messages || [];
    const evolving = msgs.some((m) => m.role === 'user' && m.content.includes('你上一代的代码'));
    calls++;
    const code = evolving ? idle : veteran;
    const content = `思路：${evolving ? '什么都不做（故意写差）' : '照抄老兵'}\n\`\`\`js\n${code}\n\`\`\``;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 100 } }));
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.ARENA_API_BASE = `http://127.0.0.1:${server.address().port}/v1`;
process.env.ARENA_API_KEY = '';
process.env.ARENA_MODEL = 'fake-model';

const season = await import('../server/season.js');

async function runOne(elitism) {
  const s = season.createSeason({
    mode: 'tank', generations: 2, rounds: 1, candidates: 1, elitism, champions: ['veteran'],
    fighters: [{ id: 'f1', name: '测试员', color: '#ff5a5a', persona: '测试', temperature: 0.5 }],
  });
  const t0 = Date.now();
  let full;
  while (true) {
    full = season.getSeason(s.id);
    if (['done', 'failed', 'stopped'].includes(full.status)) break;
    if (Date.now() - t0 > 240000) throw new Error('超时');
    await new Promise((r) => setTimeout(r, 300));
  }
  return full;
}

let ok = true;
const check = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) ok = false; };

try {
  console.log('== 开精英保留 ==');
  const a = await runOne(true);
  const e1 = a.gens[1]?.entries?.f1;
  check(a.status === 'done', `赛季跑完（${a.status}${a.error ? '：' + a.error : ''}）`);
  check(e1?.status === 'carried' && e1?.kept === true, `第 2 代沿用上一代（status=${e1?.status}）`);
  check(e1?.code === a.gens[0].entries.f1.code, '上场代码就是上一代代码');
  check(e1?.candidates?.some((c) => c.incumbent && c.chosen), `选拔记录里上一代入选：${JSON.stringify(e1?.candidates?.map((c) => [c.k, c.score?.toFixed(2), c.chosen]))}`);

  console.log('== 关精英保留 ==');
  const b = await runOne(false);
  const f1 = b.gens[1]?.entries?.f1;
  check(b.status === 'done', `赛季跑完（${b.status}${b.error ? '：' + b.error : ''}）`);
  check(f1?.status === 'ready' && f1?.code?.includes('fire: false'), `第 2 代换上新代码（status=${f1?.status}）`);
  console.log(`假模型被调用 ${calls} 次`);
} finally {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
console.log(ok ? '\n精英保留测试：通过' : '\n精英保留测试：失败');
process.exit(ok ? 0 : 1);
