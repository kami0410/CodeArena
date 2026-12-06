// 对局存档（第 2 版：head.json + 追加写的 jsonl）的往返检查：随机追加、保存、模拟崩溃留下残行、重新读取，
// 每一步都要求"读回来的对局 = 内存里的对局"。在临时目录里跑，不碰真实存档。
// 用法：node citystate/scripts/invariants-store.js [轮数=300]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-store-'));
process.env.CITYSTATE_DATA = dir;
const { saveGame, loadGame, loadGameHead, listGameIds, deleteGame } = await import('../server/store.js');
const { rng } = await import('../engine/rng.js');

const ROUNDS = Number(process.argv[2] || 300);
const fails = [];
let checks = 0;
const inv = (ok, name, ctx) => { checks++; if (!ok) fails.push({ name, ...ctx }); };
// 比较时忽略对象键的顺序
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const eq = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const LISTS = ['years', 'snapshots', 'log'];
const strip = (g) => { const h = { ...g }; for (const k of LISTS) delete h[k]; return h; };

for (let r = 0; r < ROUNDS; r++) {
  const R = rng('store', r);
  const id = `g_inv_${r}`;
  // 有时从旧格式（单个 json 文件）开始
  let g = { id, status: 'running', config: { seed: `s${r}` }, state: { year: 1 }, years: [], snapshots: [], log: [], text: '中文 "引号" \\ 换行\n' };
  if (R.next() < 0.3) {
    g.years = [{ year: 0, x: R.int(0, 9) }];
    fs.writeFileSync(path.join(dir, 'games', `${id}.json`), JSON.stringify(g));
    g = loadGame(id);
    inv(listGameIds().includes(id), '旧格式存档能被列出', { r });
  }
  for (let step = 0; step < 25; step++) {
    const k = R.int(1, 3);
    for (let i = 0; i < k; i++) {
      g.years.push({ year: g.years.length + 1, blob: 'x'.repeat(R.int(0, 50)), n: R.next() });
      g.snapshots.push({ y: g.snapshots.length, cities: { A: { gold: R.int(0, 999) } } });
      if (R.next() < 0.7) g.log.push({ t: step, text: `第${step}步\n含换行` });
    }
    g.state = { year: g.years.length + 1, over: false };
    g.status = R.pick(['running', 'paused', 'finished']);
    saveGame(g, { now: true });
    inv(!fs.existsSync(path.join(dir, 'games', `${id}.json`)), '保存后旧格式文件已删除', { r, step });
    // 模拟写到一半崩溃：jsonl 末尾多出整行或半行
    if (R.next() < 0.3) {
      const f = path.join(dir, 'games', id, `${R.pick(LISTS)}.jsonl`);
      fs.appendFileSync(f, R.next() < 0.5 ? '{"half":' : '{"extra":1}\n');
    }
    const back = loadGame(id);
    inv(eq(back, g), '读回的对局与内存中完全一致', { r, step });
    inv(eq(loadGameHead(id), strip(g)), '只读 head 与对局去掉三个列表后一致', { r, step });
    // 读回的对象继续用：下一次保存要把残行清理干净
    if (R.next() < 0.5) g = back;
  }
  saveGame(g, { now: true });
  for (const k of LISTS) {
    const lines = fs.readFileSync(path.join(dir, 'games', id, `${k}.jsonl`), 'utf8').split('\n');
    inv(lines.length === g[k].length + 1 && lines.at(-1) === '', `最后一次保存后 ${k}.jsonl 没有残行`, { r, n: lines.length, want: g[k].length + 1 });
  }
  if (R.next() < 0.3) { deleteGame(id); inv(!listGameIds().includes(id) && loadGame(id) === null, '删除后读不到', { r }); }
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(`存档往返：${ROUNDS} 轮，${checks} 次检查`);
if (!fails.length) { console.log('全部不变式成立'); process.exit(0); }
const by = {};
for (const f of fails) (by[f.name] ||= []).push(f);
for (const [n, l] of Object.entries(by)) console.log(`✗ ${n}（${l.length} 次）。第一个反例：${JSON.stringify(l[0])}`);
process.exit(1);
