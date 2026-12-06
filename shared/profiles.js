// 人物档案：每个模型在岛上的称呼、座右铭、代表色。存 data/profiles.json，{ v: 1, items: { key: {...} } }。
// key 和战绩表一致：llm:<模型名最后一段，小写>，试炼场内置程序 code:<id>，城邦规则型城主 bot:<id>。
import fs from 'node:fs';
import path from 'node:path';

export function createProfiles(dataDir) {
  const FILE = path.join(dataDir, 'profiles.json');
  let table = { v: 1, items: {} };
  try { const t = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (t && typeof t.items === 'object') table = t; } catch {}
  const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
  return {
    all: () => table.items,
    get: (key) => table.items[key] || null,
    set(key, patch = {}) {
      if (!/^(llm|bot|code|human):[^\s]{1,120}$/.test(String(key))) throw new Error('非法的人物 key');
      const cur = table.items[key] || {};
      const next = { ...cur };
      if ('alias' in patch) next.alias = clean(patch.alias, 16);
      if ('motto' in patch) next.motto = clean(patch.motto, 40);
      if ('color' in patch) next.color = /^#[0-9a-f]{6}$/i.test(patch.color) ? patch.color : cur.color;
      for (const k of Object.keys(next)) if (!next[k]) delete next[k];
      if (Object.keys(next).length) table.items[key] = next; else delete table.items[key];
      const tmp = `${FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(table));
      fs.renameSync(tmp, FILE);
      return table.items[key] || {};
    },
  };
}
