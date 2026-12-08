// 发给网页的对局视图。
// 有真人参战且对局没结束时启用"迷雾"：别的城邦的精确库存、思路、指令、备忘录、私信都看不到，和 AI 拿到的信息一样多。
// 几位真人轮流用同一台电脑（热座）：网页说明此刻是哪位真人城主在看（as），迷雾只为这一位揭开；
// 没说明时谁的底牌都不揭开。只有一位真人时默认就是他。
// 未来的事件任何时候都不发给网页。
import { SEATS } from '../engine/constants.js';
import { chronicleEpitaph } from '../engine/headlines.js';
import { advise } from '../engine/advisor.js';

const range = (v, step) => {
  const lo = Math.floor(v / step) * step;
  return `${lo}–${lo + step - 1}`;
};

export function humanSeats(g) {
  return g.config.seats.map((s, i) => (s.kind === 'human' ? SEATS[i].id : null)).filter(Boolean);
}
// 此刻在看的真人城主：as 必须是真人席位；只有一位真人时默认是他
export function viewerSeat(g, as) {
  const hs = humanSeats(g);
  if (as && hs.includes(as)) return as;
  return hs.length === 1 ? hs[0] : null;
}
export function fogged(g) {
  return humanSeats(g).length > 0 && !g.state.over && g.status !== 'finished';
}

// since = { years, snaps, fog, human }：网页手里已经有前 years 年、snaps 张快照，当时的迷雾状态是 fog、看的人是 human。
// 迷雾状态和看的人都没变就只发新增的部分（多发最后一年和最后一张，免得漏掉刚补全的数据），返回里带 partial 说明从第几条开始；
// 长局（上百年）整局有好几 MB，每年都整份重拉会让网页越跑越卡。
export function viewGame(g, as, since = null) {
  const humans = humanSeats(g);
  const H = viewerSeat(g, as);
  const fog = fogged(g);
  const curYear = g.state.year;
  const events = { personal: {}, globals: g.state.events.globals.filter((e) => e.year <= curYear) };
  for (const [id, list] of Object.entries(g.state.events.personal)) {
    events.personal[id] = list.filter((e) => e.year < curYear || (e.year === curYear && (!fog || id === H)));
  }

  const state = { ...g.state, events, cities: {} };
  for (const [id, c] of Object.entries(g.state.cities)) {
    if (fog && id !== H) {
      state.cities[id] = { ...c, gold: range(c.gold, 25), food: range(c.food, 20), mana: range(c.mana, 10), troops: range(c.troops, 10), research: null, memo: '', notes: [], scry: [], hidden: true };
    } else state.cities[id] = c;
  }

  const part = since && !!since.fog === fog && (since.human || null) === (H || null) && since.years >= 0 && since.snaps >= 0
    ? { years: Math.max(0, Math.min(g.years.length, since.years) - 1), snaps: Math.max(0, Math.min(g.snapshots.length, since.snaps) - 1) }
    : null;
  const snaps0 = part ? g.snapshots.slice(part.snaps) : g.snapshots;
  const years0 = part ? g.years.slice(part.years) : g.years;
  const snapshots = !fog ? snaps0 : snaps0.map((s) => ({
    ...s,
    cities: Object.fromEntries(Object.entries(s.cities).map(([id, c]) => [id, id === H ? c : { ...c, gold: range(c.gold, 25), food: range(c.food, 20), mana: range(c.mana, 10), troops: range(c.troops, 10), research: null, hidden: true }])),
  }));

  const stripCall = (x) => {
    if (!x) return x;
    const { report, ...rest } = x;
    return { ...rest, hasReport: !!report };
  };
  const years = years0.map((y) => {
    const out = { year: y.year, inbox: y.inbox, offers: y.offers, dipl: {}, decide: {}, record: y.record };
    for (const id of Object.keys(y.dipl || {})) out.dipl[id] = stripCall(y.dipl[id]);
    for (const id of Object.keys(y.decide || {})) out.decide[id] = stripCall(y.decide[id]);
    if (!fog) return out;
    out.inbox = y.inbox.filter((m) => m.from === H || m.to === H || m.to === 'all');
    out.offers = y.offers.filter((o) => o.from === H || o.to === H);
    for (const id of Object.keys(out.dipl)) if (id !== H) out.dipl[id] = { hidden: true };
    for (const id of Object.keys(out.decide)) if (id !== H) out.decide[id] = { hidden: true };
    out.record = {
      ...y.record,
      chronicle: y.record.chronicle.filter((x) => (x.secret || x.kind === 'trade' ? x.cities.includes(H) : true)),
      feedback: H ? { [H]: y.record.feedback[H] } : {},
    };
    return out;
  });

  return {
    id: g.id, createdAt: g.createdAt, updatedAt: g.updatedAt, finishedAt: g.finishedAt, status: g.status, error: g.error,
    config: g.config, map: g.map, state, snapshots, years,
    usage: g.usage, estimate: g.estimate || { calls: 0, cost: 0 }, live: g.live,
    log: fog ? g.log.filter((l) => !l.city || l.city === H) : g.log,
    fog, human: H, humans, series: g.series || null,
    epitaph: g.state.over ? chronicleEpitaph(g.state, g.years) : null,
    advice: H && !g.state.over ? advise(g.state, H) : [],
    ...(part ? { partial: part } : {}),
  };
}
