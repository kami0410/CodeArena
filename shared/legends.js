// 群英殿：每个模型一张人物卡，把「试炼场」（写代码）和「群岛争霸」（当城主）两边的战绩放在一起。
// 输入都是现成数据：角斗场的赛季存档、城邦争霸的结果表（citystate/data/results.json）。纯函数，不读写文件。
//
// key：llm:<模型名最后一段，小写>（openai/gpt-x 和 gpt-x 算同一个，和城邦战绩卡一致）；试炼场内置程序 code:<id>，城邦规则型城主 bot:<id>（城邦战绩表的原样）。
// 评分：两条线各自一张 Weng-Lin 表，按时间顺序逐局更新（shared/rating.js）。
import { createTable } from './rating.js';

export const modelKey = (model) => (model ? `llm:${String(model).split('/').pop().toLowerCase()}` : null);
const shortModel = (model) => String(model || '?').split('/').pop();

// 城邦里规则型城主的名字（避免这里依赖城邦引擎）
const CITY_BOT_NAMES = { steward: '老总管', emperor: '皇上', rookie: '见习城主' };

export function buildLegends({ seasons = [], cityResults = [], builtinMeta = () => null, profiles = {}, modeNames = {} }) {
  const cards = new Map();
  const card = (key, seed) => {
    let c = cards.get(key);
    if (!c) {
      c = { key, label: seed.label, kind: seed.kind, color: seed.color || null, model: seed.model || null,
        arena: { matches: 0, w: 0, d: 0, l: 0, seasons: new Set(), titles: 0, podiums: 0, modes: {}, lastAt: 0 },
        city: { games: 0, wins: 0, norm: 0, score: 0, winTypes: {}, cost: 0, lastAt: 0 } };
      cards.set(key, c);
    }
    if (!c.color && seed.color) c.color = seed.color;
    return c;
  };

  // —— 试炼场 ——
  const arenaRating = createTable();
  const fighterKey = (f) => {
    if (!f) return null;
    if (f.builtin) {
      if (String(f.builtin).startsWith('import:')) return null; // 外部导入的程序不算哪个模型的成绩
      return `code:${f.builtin}`;
    }
    return modelKey(f.llm?.model);
  };
  const fighterSeed = (f) => {
    if (f.builtin) { const m = builtinMeta(f.builtin); return { label: m?.name || f.name, kind: 'bot', color: m?.color || f.color }; }
    return { label: shortModel(f.llm?.model), kind: 'llm', model: f.llm?.model, color: null };
  };
  for (const s of [...seasons].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))) {
    const byId = new Map((s.fighters || []).map((f) => [f.id, f]));
    const at = s.finishedAt || s.updatedAt || s.createdAt || 0;
    const touched = new Set();
    for (const gen of s.gens || []) {
      for (const m of gen.matches || []) {
        const fa = byId.get(m.a), fb = byId.get(m.b);
        const ka = fighterKey(fa), kb = fighterKey(fb);
        if (!ka || !kb || ka === kb) continue;
        arenaRating.rate([{ key: ka, rank: m.winner === m.a ? 0 : m.winner ? 1 : 0 }, { key: kb, rank: m.winner === m.b ? 0 : m.winner ? 1 : 0 }]);
        for (const [k, f, me] of [[ka, fa, m.a], [kb, fb, m.b]]) {
          const c = card(k, fighterSeed(f));
          const a = c.arena;
          a.matches++;
          if (!m.winner) a.d++; else if (m.winner === me) a.w++; else a.l++;
          const md = (a.modes[s.mode] ||= { name: modeNames[s.mode] || s.mode, matches: 0, w: 0, d: 0, l: 0 });
          md.matches++;
          if (!m.winner) md.d++; else if (m.winner === me) md.w++; else md.l++;
          a.seasons.add(s.id);
          a.lastAt = Math.max(a.lastAt, at);
          touched.add(k);
        }
      }
    }
    // 打完的赛季：最后一代积分榜第一记一次冠军，前三记一次登台（同一模型多位选手只记一次）
    if (s.status === 'done') {
      const last = [...(s.gens || [])].reverse().find((g) => g.standings?.length);
      if (last) {
        const champ = fighterKey(byId.get(last.standings[0].id));
        if (champ && cards.has(champ)) cards.get(champ).arena.titles++;
        const podium = new Set(last.standings.slice(0, 3).map((x) => fighterKey(byId.get(x.id))).filter(Boolean));
        for (const k of podium) if (cards.has(k)) cards.get(k).arena.podiums++;
      }
    }
  }

  // —— 群岛争霸 ——
  const cityRating = createTable();
  for (const r of [...cityResults].sort((a, b) => (a.at || 0) - (b.at || 0))) {
    const n = r.players || r.seats.length;
    const entries = [];
    for (const s of r.seats) {
      let key = s.key;
      if (!key || key.startsWith('human:')) continue; // 真人不进群英殿
      entries.push({ key, rank: s.place });
      const seed = key.startsWith('bot:')
        ? { label: CITY_BOT_NAMES[key.slice(4)] || s.label, kind: 'citybot' }
        : { label: shortModel(s.model || s.label), kind: 'llm', model: s.model };
      const c = card(key, seed);
      const x = c.city;
      x.games++;
      if (s.won) { x.wins++; x.winTypes[r.winnerType] = (x.winTypes[r.winnerType] || 0) + 1; }
      x.norm += n > 1 ? 1 - s.place / (n - 1) : 1;
      x.score += s.score || 0;
      x.cost += s.cost || 0;
      x.lastAt = Math.max(x.lastAt, Date.parse(r.at) || r.at || 0);
    }
    cityRating.rate(entries);
  }

  // —— 汇总成卡片 ——
  const out = [];
  for (const c of cards.values()) {
    const a = c.arena, x = c.city;
    const ar = a.matches ? arenaRating.display(c.key) : null;
    const cr = x.games ? cityRating.display(c.key) : null;
    const both = ar && cr;
    const p = profiles[c.key] || {};
    const titles = [];
    if (a.titles) titles.push(a.titles > 1 ? `试炼冠军 ×${a.titles}` : '试炼冠军');
    if (x.wins >= 3) titles.push('群岛霸主');
    else if (x.wins) titles.push('一方城主');
    if (both && ar.rating >= 1000 && cr.rating >= 1000) titles.push('文武双全');
    if (a.matches >= 200) titles.push('百战工匠');
    if (x.games >= 20) titles.push('老练城主');
    out.push({
      key: c.key, label: c.label, alias: p.alias || null, motto: p.motto || null, color: p.color || c.color, kind: c.kind, model: c.model,
      overall: both ? Math.round((ar.rating + cr.rating) / 2) : (ar || cr).rating,
      lines: both ? 2 : 1,
      titles,
      arena: a.matches ? { ...ar, matches: a.matches, w: a.w, d: a.d, l: a.l, winRate: a.w / a.matches, seasons: a.seasons.size, titles: a.titles, podiums: a.podiums,
        modes: Object.entries(a.modes).map(([id, m]) => ({ id, ...m, winRate: m.w / m.matches })).sort((p1, p2) => p2.matches - p1.matches), lastAt: a.lastAt } : null,
      city: x.games ? { ...cr, games: x.games, wins: x.wins, winRate: x.wins / x.games, avgNorm: x.norm / x.games, avgScore: x.score / x.games, winTypes: x.winTypes, cost: x.cost, lastAt: x.lastAt } : null,
    });
  }
  // 两条线都有成绩的排前面，再按综合分
  out.sort((p1, p2) => p2.lines - p1.lines || p2.overall - p1.overall);
  return {
    cards: out,
    totals: { arenaMatches: out.reduce((n, c) => n + (c.arena?.matches || 0), 0) / 2, cityGames: cityResults.length, seasons: seasons.length },
  };
}
