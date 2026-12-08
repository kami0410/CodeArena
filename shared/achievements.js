// 成就与称号：全部从已有战绩算出来（亲自上场 data/human.json、闯关进度、群岛争霸结果表），不另存进度。
// 每条成就：{ id, name, desc, group, title?（拿到后可用的称号）, done, at, progress? }

const SCENARIO_COUNT = 8;
const VENUE_TITLE = { tank: '铁卫', cycles: '星痕', bomb: '爆破', soccer: '傀儡', planets: '航线', snake: '灵蛇', crystal: '灵晶', relic: '迷雾' };

// human：亲自上场战绩；trials：trialProgress() 的结果；city：群岛争霸结果（allResults()）；venueNames：{ mode: 试炼场名 }
export function achievements({ human = [], trials = {}, city = [], venueNames = {}, daily = null }) {
  const out = [];
  const add = (a) => out.push({ group: 'arena', done: false, at: null, ...a });
  const byTime = [...human].sort((a, b) => a.time - b.time);
  const wins = byTime.filter((x) => x.res === 'w');
  const std = wins.filter((x) => (Number(x.speed) || 1) >= 1);
  const first = (list) => (list.length ? list[0].time : null);

  // —— 试炼场 ——
  add({ id: 'first_win', name: '初战告捷', desc: '亲自上场，第一次赢下一局', done: wins.length > 0, at: first(wins) });
  const opusWins = std.filter((x) => x.opp === 'builtin:opus');
  add({ id: 'beat_opus', name: '擂主克星', desc: '以标准速度击败任意一座试炼场的 Opus 擂主', title: '擂主克星', done: opusWins.length > 0, at: first(opusWins) });
  const nnWins = std.filter((x) => x.opp === 'builtin:nn');
  add({ id: 'beat_nn', name: '破壁者', desc: '以标准速度击败任意一座试炼场的「神经网络」超限对手', title: '破壁者', done: nnWins.length > 0, at: first(nnWins) });
  const modes = Object.keys(trials);
  const venuesWon = new Set(wins.map((x) => x.mode));
  add({ id: 'all_venues', name: '遍历群岛', desc: `在全部 ${modes.length} 座试炼场各赢一局`, done: modes.length > 0 && modes.every((m) => venuesWon.has(m)), progress: [modes.filter((m) => venuesWon.has(m)).length, modes.length] });
  let mastered = 0;
  for (const m of modes) {
    const st = trials[m];
    const done = st.length > 0 && st.every((s) => s.cleared);
    if (done) mastered++;
    add({ id: `master_${m}`, name: `${venueNames[m] || m}之主`, desc: `打通${venueNames[m] || m}的全部 ${st.length} 关`, title: `${VENUE_TITLE[m] || ''}之主`, done, at: done ? Math.max(...st.map((s) => s.at || 0)) : null, progress: [st.filter((s) => s.cleared).length, st.length] });
  }
  add({ id: 'grand_master', name: '群岛宗师', desc: '打通全部试炼场的所有关卡', title: '群岛宗师', done: modes.length > 0 && mastered === modes.length, progress: [mastered, modes.length] });
  const shutout = wins.filter((x) => Array.isArray(x.scores) && x.scores[1] === 0 && x.scores[0] > 0);
  add({ id: 'shutout', name: '完美压制', desc: '赢下一局，且对手成绩为零', done: shutout.length > 0, at: first(shutout) });
  // 同一关输了 5 次以上才赢下
  let grit = null;
  const losses = {};
  for (const x of byTime) {
    const k = `${x.mode}|${x.opp}`;
    if (x.res === 'l') losses[k] = (losses[k] || 0) + 1;
    else if (x.res === 'w' && (losses[k] || 0) >= 5 && !grit) grit = x.time;
  }
  add({ id: 'grit', name: '百折不挠', desc: '在同一个对手手下输掉 5 局以后，终于赢了它', title: '不倒翁', done: !!grit, at: grit });
  add({ id: 'marathon', name: '勤学苦练', desc: '亲自上场累计 50 局', done: human.length >= 50, progress: [Math.min(50, human.length), 50] });
  const fast = wins.filter((x) => Number(x.speed) > 1 && /builtin:(haiku|sonnet|opus)/.test(x.opp));
  add({ id: 'fast_hands', name: '快手', desc: '以快速（1.4 倍）赢下擂台级以上的对手', title: '快手', done: fast.length > 0, at: first(fast) });

  const dw = daily?.wins || 0, ds = daily?.bestStreak || 0;
  const firstDaily = byTime.find((x) => x.daily && x.res === 'w');
  add({ id: 'daily_first', name: '日课', desc: '赢下一次每日挑战', title: null, done: dw > 0, at: firstDaily?.time || null });
  add({ id: 'daily_streak', name: '七日不辍', desc: '连续 7 天赢下每日挑战', title: '苦修者', done: ds >= 7, progress: [Math.min(7, ds), 7] });
  add({ id: 'daily_30', name: '月度常客', desc: '累计赢下 30 次每日挑战', title: '常胜客', done: dw >= 30, progress: [Math.min(30, dw), 30] });

  // —— 群岛争霸（真人城主） ——
  const mine = [];
  for (const r of city) for (const s of r.seats || []) if (s.kind === 'human') mine.push({ r, s });
  mine.sort((a, b) => (a.r.at || 0) - (b.r.at || 0));
  const cityAdd = (a) => add({ group: 'city', ...a });
  const pickAt = (f) => { const x = mine.find(f); return x ? { done: true, at: x.r.at || null } : { done: false, at: null }; };
  cityAdd({ id: 'city_first', name: '初登王座', desc: '亲自执政，打完一整局群岛争霸', ...pickAt(() => true) });
  cityAdd({ id: 'city_win', name: '群岛霸主', desc: '亲自执政，赢下一局', title: '霸主', ...pickAt((x) => x.s.won) });
  cityAdd({ id: 'city_emperor', name: '弑君者', desc: '在有「皇上」参战的对局里获胜', title: '弑君者', ...pickAt((x) => x.s.won && x.r.seats.some((o) => o.kind === 'emperor')) });
  cityAdd({ id: 'city_honest', name: '守约到底', desc: '赢下一局，而且整局没有背约一次', title: '信义之主', ...pickAt((x) => x.s.won && x.s.feats && x.s.feats.betray === 0) });
  cityAdd({ id: 'city_dragon', name: '屠龙勇士', desc: '亲自执政时斩杀或收服灰烬巨龙', title: '屠龙者', ...pickAt((x) => x.s.feats?.dragon > 0) });
  cityAdd({ id: 'city_pacifist', name: '仁者无敌', desc: '整局未背约一次，且以非武力霸业（飞升、声望、会盟、传教、商路）赢下一局', title: '仁德之君', ...pickAt((x) => x.s.won && x.s.feats?.betray === 0 && !['conquest', 'score'].includes(x.r.winnerType)) });
  cityAdd({ id: 'city_glory', name: '成就霸业', desc: '不靠积分，用一种霸业（征服、飞升、声望、会盟）赢下一局', title: '开国之君', ...pickAt((x) => x.s.won && x.r.winnerType !== 'score') });
  cityAdd({ id: 'city_six', name: '六国之主', desc: '在 6 人局里获胜', ...pickAt((x) => x.s.won && x.r.players >= 6) });
  cityAdd({ id: 'city_wonders', name: '奇观营造', desc: '一局之内建成 3 座奇观', ...pickAt((x) => (x.s.feats?.wonders || 0) >= 3) });
  cityAdd({ id: 'city_council', name: '众望所归', desc: '自己提出的列国议案获得通过', ...pickAt((x) => (x.s.feats?.motions || 0) > 0) });
  cityAdd({ id: 'city_scenario', name: '史书留名', desc: '通关任意一个群岛争霸剧本关', title: '史官', ...pickAt((x) => x.r.scenario && x.s.goal) });
  const scen = new Set(mine.filter((x) => x.r.scenario && x.s.goal).map((x) => x.r.scenario));
  cityAdd({ id: 'city_scenario_all', name: '青史千秋', desc: `通关全部 ${SCENARIO_COUNT} 个剧本关`, title: '青史千秋', done: scen.size >= SCENARIO_COUNT, progress: [scen.size, SCENARIO_COUNT] });

  const titles = out.filter((a) => a.done && a.title).map((a) => ({ id: a.id, title: a.title, at: a.at }));
  return { list: out, done: out.filter((a) => a.done).length, total: out.length, titles };
}
