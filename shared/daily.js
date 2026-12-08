// 每日挑战：按日期定下今天的试炼场、对手和地图种子，人人同一张图。
// 日期用服务端本地日期（YYYY-MM-DD）。连胜按「连续有过关的日子」算。
const TIERS = [ // 周日=0 … 周六=6：周一最简单，周末最难
  'builtin:opus', 'builtin:veteran', 'builtin:veteran', 'builtin:haiku', 'builtin:haiku', 'builtin:sonnet', 'builtin:sonnet',
];
const FALLBACK = ['builtin:opus', 'builtin:sonnet', 'builtin:haiku', 'builtin:veteran', 'builtin:rookie'];
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const THEMES = [
  { name: '标准试炼', desc: '原速对决，硬桥硬马拼真章', speed: 1 },
  { name: '疾风试炼', desc: '1.2× 提速节奏，考验瞬时反应与预判', speed: 1.2 },
  { name: '镜像试炼', desc: '后手换位起局，在陌生视角中寻找破绽', speed: 1 },
  { name: '群岛特训', desc: '今日定图定手，全岛挑战同一张战场', speed: 1 },
];

export function dailyOf(date, modeIds, hasBot) {
  const h = hash(`daily|${date}`);
  const mode = modeIds[h % modeIds.length];
  const [y, m, d] = date.split('-').map(Number);
  const wd = new Date(y, m - 1, d).getDay();
  let opp = TIERS[wd];
  // 某座试炼场没有这一档的程序（比如灵晶矿湾没有 Haiku/Sonnet），往强的方向找
  if (!hasBot(mode, opp.slice(8))) opp = FALLBACK.slice(FALLBACK.indexOf(opp)).concat(FALLBACK).find((o) => hasBot(mode, o.slice(8))) || opp;
  const theme = THEMES[hash(`theme|${date}`) % THEMES.length];
  return { date, weekday: WEEK[wd], mode, opp, seed: hash(`seed|${date}`) % 1e9, side: hash(`side|${date}`) % 2, theme };
}

// human：亲自上场战绩（带 daily 字段的才算每日挑战）
export function dailyProgress(human, today) {
  const byDate = {};
  for (const x of human) {
    if (!x.daily) continue;
    const b = (byDate[x.daily] ||= { date: x.daily, tries: 0, won: false, best: null, replayId: null });
    b.tries++;
    if (x.res === 'w' && !b.won) { b.won = true; b.replayId = x.replayId; }
    const margin = (x.scores?.[0] ?? 0) - (x.scores?.[1] ?? 0);
    if (b.best === null || margin > b.best) b.best = margin;
  }
  const wonDays = Object.values(byDate).filter((b) => b.won).map((b) => b.date).sort();
  // 当前连胜：从今天（今天还没过就从昨天）往回数
  const has = new Set(wonDays);
  let streak = 0;
  const d = new Date(`${today}T12:00:00`);
  if (!has.has(today)) d.setDate(d.getDate() - 1);
  while (has.has(localDate(d))) { streak++; d.setDate(d.getDate() - 1); }
  let best = 0, run = 0, prev = null;
  for (const day of wonDays) {
    const p = new Date(`${day}T12:00:00`); p.setDate(p.getDate() - 1);
    run = prev === localDate(p) ? run + 1 : 1;
    best = Math.max(best, run);
    prev = day;
  }
  return { byDate, wins: wonDays.length, streak, bestStreak: best };
}
