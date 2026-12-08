// 城邦存档 v2（head.json + 追加写的 .jsonl）：任意一串保存/读回/换对象/截断操作之后，读回来的和内存里的一模一样；
// 旧格式单文件存档能读，保存一次后转换成新格式并删掉旧文件。
// run.js 会把 CITYSTATE_DATA 指到临时目录，不碰真实存档。
import fs from 'node:fs';
import path from 'node:path';

// 键的顺序不算（读回时列表字段排在最后）
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));

export default [
  {
    id: 'cs-save-roundtrip',
    title: '城邦存档：任意保存序列后读回与内存一致（含旧格式转换）',
    fixedIn: null, // 存档 v2 随 21fcec6 一起加入，没有"修复前"可比，作为防回归
    runs: 60,
    mods: { store: 'citystate/server/store.js' },
    make: (M) => ({
      gen: (s) => ({
        legacy: s.bool(0.3),
        ops: s.array(() => s.pick(['year', 'year', 'snap', 'log', 'log', 'head', 'reload', 'truncate', 'clone']), 1, 14),
        seed: s.int(0, 1e6),
      }),
      prop: (v) => {
        const id = `g_prop_${v.seed}_${Math.random().toString(36).slice(2, 8)}`;
        const DATA = process.env.CITYSTATE_DATA;
        let g = { id, status: 'running', config: { seats: [] }, state: { year: 1 }, years: [], snapshots: [], log: [], note: '' };
        let k = 0;
        if (v.legacy) fs.writeFileSync(path.join(DATA, 'games', `${id}.json`), JSON.stringify(g));
        try {
          for (const op of v.ops) {
            k++;
            if (op === 'year') g.years.push({ year: g.years.length + 1, text: `第${k}年\n含换行 "引号"` });
            else if (op === 'snap') g.snapshots.push({ k, cities: { A: { gold: k } } });
            else if (op === 'log') g.log.push({ t: k, text: `日志${k}` });
            else if (op === 'head') { g.status = ['running', 'paused', 'stopped'][k % 3]; g.state = { year: k }; g.note += 'x'; }
            else if (op === 'reload') { g = M.store.loadGame(id) || g; continue; }
            else if (op === 'truncate') { g.log = g.log.slice(0, Math.floor(g.log.length / 2)); }
            else if (op === 'clone') g = structuredClone(g); // 换成没写过盘的新对象
            M.store.saveGame(g, { now: true });
            const back = M.store.loadGame(id);
            if (canon(back) !== canon(g)) return `第 ${k} 步（${op}）后读回不一致`;
            if (fs.existsSync(path.join(DATA, 'games', `${id}.json`))) return '保存后旧格式文件还在';
          }
          return true;
        } finally {
          try { M.store.deleteGame(id); } catch {}
        }
      },
    }),
  },
  {
    id: 'cs-store-recovers-partial-write',
    title: '城邦存档：写到一半留下的残行不会污染存档，下次保存后自动整体重写并可无损读回',
    fixedIn: '6562c67',
    runs: 40,
    mods: { store: 'citystate/server/store.js' },
    make: (M) => ({
      gen: (s) => ({
        seed: s.int(0, 1e6),
        file: s.pick(['years.jsonl', 'snapshots.jsonl', 'log.jsonl']),
        junk: s.pick(['{"year":99,"text":"截断', '{"broken":', 'half-line-garbage']),
      }),
      prop: (v) => {
        const id = `g_corrupt_${v.seed}_${Math.random().toString(36).slice(2, 8)}`;
        const DATA = process.env.CITYSTATE_DATA;
        const g = { id, status: 'running', config: { seats: [] }, state: { year: 2 }, years: [{ year: 1, text: '第一年' }], snapshots: [{ y: 1 }], log: [{ t: 1, text: 'ok' }] };
        try {
          M.store.saveGame(g, { now: true });
          const target = path.join(DATA, 'games', id, v.file);
          fs.appendFileSync(target, v.junk);
          g.years.push({ year: 2, text: '第二年' });
          g.snapshots.push({ y: 2 });
          g.log.push({ t: 2, text: 'healed' });
          M.store.saveGame(g, { now: true });
          const back = M.store.loadGame(id);
          return canon(back) === canon(g) || `修复后读回不一致（污染文件 ${v.file}）`;
        } finally {
          try { M.store.deleteGame(id); } catch {}
        }
      },
    }),
  },
];
