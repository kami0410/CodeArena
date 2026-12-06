// 导出选手代码：每位 AI 选手最新一代能用的代码（跳过正在写的、模型请求失败缺席的），
// 每个文件开头是一段 // 注释：谁写的、哪个模型、哪个赛季第几代、那一代的成绩。注释不影响代码运行，
// 导出的 .js 可以直接拿去「导入程序」上场，或者用 scripts/bench.js 跑。
import { MODES } from '../modes/index.js';
import { getSeason, listSeasons, latestCode } from './season.js';
import { zip } from './zip.js';

const STATUS = { ready: '本代新写', carried: '沿用上一代的代码', failed: '没修好，用的是兜底代码' };
const shortModel = (m) => String(m || '').replace(/^.*\//, '');
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const modeName = (id) => MODES[id]?.name || id;

// 文件名里不能出现的字符换掉；Windows 不认结尾的点和空格
export function safeName(s, fallback = 'untitled') {
  const t = String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 60);
  return t || fallback;
}

// 某代的成绩：{ rank, of, w, d, l, pts }；那一代比赛没打完就是 null
function record(season, g, fid) {
  const st = season.gens[g]?.standings || [];
  const i = st.findIndex((x) => x.id === fid);
  return i < 0 ? null : { rank: i + 1, of: st.length, w: st[i].w, d: st[i].d, l: st[i].l, pts: st[i].pts };
}

// 选手某一代（不给 g 就是最新能用的一代）的导出信息；没有代码返回 null
export function fighterCode(season, fid, g = null) {
  const f = season.fighters.find((x) => x.id === fid);
  if (!f || f.builtin) return null;
  let pick;
  if (g === null) pick = latestCode(season, fid);
  else {
    const e = season.gens[g]?.entries?.[fid];
    pick = e?.code && e.status !== 'writing' ? { g, entry: e } : null;
  }
  if (!pick) return null;
  const rec = record(season, pick.g, fid);
  return {
    season: season.title, seasonId: season.id, mode: season.mode, modeName: modeName(season.mode),
    fighter: f.name, fighterId: f.id, out: !!f.out,
    model: f.llm?.model || '', provider: f.llm?.providerName || f.llm?.provider || '',
    gen: pick.g + 1, generations: season.config?.generations || season.gens.length,
    status: pick.entry.status, rank: rec?.rank ?? null, of: rec?.of ?? null,
    w: rec?.w ?? null, d: rec?.d ?? null, l: rec?.l ?? null, pts: rec?.pts ?? null,
    lines: pick.entry.code.split('\n').length, ref: `season:${season.id}:${pick.g}:${f.id}`,
    notes: pick.entry.notes || '', code: pick.entry.code,
  };
}

function header(x, now) {
  const lines = [
    '代码角斗场 · 导出的选手代码',
    `选手：${x.fighter}${x.out ? '（已踢出赛季）' : ''}`,
    `模型：${x.model || '未知'}${x.provider ? `（接入：${x.provider}）` : ''}`,
    `赛季：${x.season}（${x.modeName}），第 ${x.gen}/${x.generations} 代，${STATUS[x.status] || x.status}`,
    x.rank ? `这一代的成绩：第 ${x.rank}/${x.of} 名，${x.w} 胜 ${x.d} 平 ${x.l} 负，${x.pts} 分` : '这一代的比赛还没打完',
    `导出时间：${stamp(now)}`,
    `引用：${x.ref}`,
  ];
  const notes = x.notes.trim().slice(0, 800);
  if (notes) lines.push('', '选手自己的说明：', ...notes.split(/\r?\n/));
  return lines.map((l) => (l ? `// ${l}` : '//')).join('\n') + '\n\n';
}

export const withHeader = (x, now = new Date()) => header(x, now) + x.code.replace(/^﻿/, '');

const meta = ({ code, notes, ...rest }) => rest;

// 一个赛季的文件：README + manifest + 每人一个 .js；dir 是 zip 里的目录前缀
function seasonFiles(season, dir, now) {
  const items = [];
  season.fighters.forEach((f) => {
    const x = fighterCode(season, f.id);
    if (x) items.push({ ...x, file: `${dir}${pad(items.length + 1)}-${safeName(f.name, f.id)}.js` });
  });
  const files = items.map((x) => ({ name: x.file, data: withHeader(x, now) }));
  const last = [...season.gens].reverse().find((gn) => gn.standings?.length);
  const md = [
    `# ${season.title}`,
    '',
    `- 模式：${modeName(season.mode)}`,
    `- 进度：打完 ${season.gens.filter((gn) => gn.standings?.length).length}/${season.config?.generations || season.gens.length} 代`,
    `- 导出时间：${stamp(now)}`,
    '',
    '## 选手代码（每人最新一代能用的版本）',
    '',
  ];
  if (!items.length) md.push('这个赛季还没有 AI 选手交出能用的代码。');
  else {
    md.push('| 文件 | 选手 | 模型 | 代 | 那一代成绩 |', '| --- | --- | --- | --- | --- |');
    for (const x of items) {
      const rec = x.rank ? `第 ${x.rank}/${x.of} 名 · ${x.w}胜${x.d}平${x.l}负` : '没打完';
      md.push(`| ${x.file.slice(dir.length)} | ${x.fighter}${x.out ? '（已踢出）' : ''} | ${shortModel(x.model)} | ${x.gen}${x.status === 'carried' ? '（沿用）' : ''} | ${rec} |`);
    }
  }
  if (last) {
    md.push('', `## 第 ${last.index + 1} 代积分榜`, '', '| 名次 | 选手 | 胜 | 平 | 负 | 积分 |', '| --- | --- | --- | --- | --- | --- |');
    last.standings.forEach((r, i) => md.push(`| ${i + 1} | ${season.fighters.find((f) => f.id === r.id)?.name || r.name} | ${r.w} | ${r.d} | ${r.l} | ${r.pts} |`));
  }
  md.push('', '## 怎么用', '',
    '- 文件开头的 `//` 注释只是说明，不影响运行。',
    '- 网页「导入程序」里贴进去就能上场，也能拿去快速对战。',
    `- 命令行和擂主打几局：\`node scripts/bench.js ${season.mode} <文件.js> opus 10\``,
    '');
  files.unshift({ name: `${dir}README.md`, data: md.join('\n') }, { name: `${dir}manifest.json`, data: JSON.stringify(items.map(meta), null, 2) });
  return { files, items };
}

export function exportSeason(id, now = new Date()) {
  const season = getSeason(id);
  if (!season) throw new Error('没有这个赛季');
  const dir = `${safeName(season.title, season.id)}/`;
  const { files, items } = seasonFiles(season, dir, now);
  return { name: `${safeName(season.title, season.id)}-代码.zip`, ascii: `codearena-${season.id}.zip`, data: zip(files, now), count: items.length };
}

// 所有赛季（可按模式筛）：<模式>/<赛季标题>-<短 id>/...，顶层再放一份总清单
export function exportAll(modeId = null, now = new Date()) {
  const files = [], all = [];
  for (const sm of listSeasons()) {
    if (modeId && sm.mode !== modeId) continue;
    const season = getSeason(sm.id);
    if (!season) continue;
    const dir = `${safeName(modeName(season.mode))}/${safeName(season.title, 'season')}-${String(season.id).slice(-6)}/`;
    const r = seasonFiles(season, dir, now);
    if (!r.items.length) continue;
    files.push(...r.files);
    all.push(...r.items.map(meta));
  }
  const md = ['# 代码角斗场 · 选手代码导出', '', `导出时间：${stamp(now)}`, '',
    all.length ? `共 ${all.length} 份代码，按「模式/赛季」分目录，每个赛季目录里有自己的 README 和积分榜。` : '还没有任何赛季交出能用的代码。', ''];
  files.unshift({ name: 'README.md', data: md.join('\n') }, { name: 'manifest.json', data: JSON.stringify(all, null, 2) });
  const tag = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  return { name: `代码角斗场-${modeId ? `${modeName(modeId)}-` : ''}选手代码-${tag}.zip`, ascii: `codearena-export-${tag}.zip`, data: zip(files, now), count: all.length };
}

// 单人单文件下载；gen 是从 1 数的代数，不给就是最新
export function exportFighter(id, fid, gen = null, now = new Date()) {
  const season = getSeason(id);
  if (!season) throw new Error('没有这个赛季');
  const g = gen === null ? null : Math.floor(Number(gen)) - 1;
  const x = fighterCode(season, fid, Number.isFinite(g) ? g : null);
  if (!x) throw new Error('这位选手在这一代没有能导出的代码');
  return { name: `${safeName(x.fighter, fid)}-第${x.gen}代.js`, ascii: `${season.id}-${fid}-g${x.gen}.js`, data: withHeader(x, now) };
}
