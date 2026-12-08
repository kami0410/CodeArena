// 本年头条：从一年的编年史和得分变化里挑出最多 3 条大事，写成报纸标题。
// 纯函数，只读结算记录；网页回放和以后的报告都可以用。weight ≥ KEY_WEIGHT 的年份算"关键年"，回放时放慢。
export const KEY_WEIGHT = 60;

const fallName = (text) => (/陷落/.test(text) ? '首都陷落' : '');

// rec：resolveYear 返回的 record；prevScores：上一年末各城得分；nm(id)：城名
// skip：去年已经上过头条的标题（不是大事就不再重复）
export function headlines(rec, { prevScores = null, nm = (x) => x, alive = null, skip = null } = {}) {
  const out = [];
  const add = (weight, tag, text, cities = [], kind = '') => out.push({ weight, tag, text, cities, kind });
  const seen = new Set();
  const starving = [];
  for (const e of rec.chronicle || []) {
    const [a, b] = e.cities || [];
    switch (e.kind) {
      case 'victory': {
        const how = (/^([^！]+)！/.exec(e.text) || [])[1];
        add(100, '霸业', a ? `${nm(a)}${how && how.length <= 6 ? `成就${how}` : '称霸全岛'}！` : '群岛之争落幕', e.cities, 'victory');
        break;
      }
      case 'fall': add(90, '惊变', `${nm(b)}${fallName(e.text) || '覆灭'}，${nm(a)}破城而入`, [a, b], 'fall'); break;
      case 'betray': add(e.ally ? 82 : 75, e.ally ? '背盟' : '背约', `${nm(a)}撕毁与${nm(b)}的${e.ally ? '盟约' : '和约'}`, [a, b], 'betray'); break;
      case 'dragon':
        if (/屠龙/.test(e.text)) add(72, '屠龙', `${(e.cities || []).map(nm).join('、')}斩杀灰烬巨龙`, e.cities, 'dragon');
        else if (/驭龙/.test(e.text)) add(74, '驭龙', `${nm(a)}收服巨龙`, [a], 'dragon');
        else if (e.burn && !e.blocked) add(70, '龙焰', `${nm(a)}驱龙焚烧${nm(b)}`, [a, b], 'dragon');
        else if (e.burn) add(66, '龙斗', `两头巨龙在${nm(b)}上空缠斗`, [a, b], 'dragon');
        else if (e.dragonNewMaster) add(73, '龙易主', `巨龙改认${nm(a)}为主`, [a], 'dragon');
        break;
      case 'gate': add(68, '星门', `${nm(a)}星界之门开启，飞升仪式开始`, [a], 'gate'); break;
      case 'hall': add(58, '奇观', `${nm(a)}朝觐大殿落成`, [a], 'wonder'); break;
      case 'wonder': add(52, '奇观', `${nm(a)}${/图书馆/.test(e.text) ? '星辰图书馆' : /比武/.test(e.text) ? '骑士比武场' : '奇观'}落成`, [a], 'wonder'); break;
      case 'ascend': add(62, '星光', `${nm(a)}的星门光柱照亮全岛`, [a], 'gate'); break;
      case 'renown': if (/冠绝全岛/.test(e.text)) add(60, '万邦', `四方使节云集${nm(a)}`, [a], 'renown'); break;
      case 'council': {
        const m = /(\S+?)当选盟主/.exec(e.text);
        if (m) add(56, '会盟', `${m[1].replace(/^.*[，。]/, '')}当选盟主`, e.cities, 'council');
        else add(30, '会盟', '列国会盟无果，盟主空缺', e.cities, 'council');
        break;
      }
      case 'motion':
        if (e.expired || e.dup) break;
        if (e.passed) add(e.motion === 'sanction' || e.motion === 'condemn' ? 64 : 54, '议案',
          e.motion === 'sanction' ? `列国议决制裁${nm(e.target)}` : e.motion === 'condemn' ? `列国公开谴责${nm(e.target)}` : e.motion === 'truce' ? '列国颁布停战令' : `列国赈济${nm(e.target)}`, [e.by, e.target].filter(Boolean), 'motion');
        else if (e.motion === 'sanction' || e.motion === 'condemn') add(34, '议案', `制裁${nm(e.target)}的议案被否决`, [e.target], 'motion');
        break;
      case 'treaty':
        if (e.alliance) add(48, '结盟', `${nm(a)}与${nm(b)}歃血为盟`, [a, b], 'alliance');
        break;
      case 'aid': if (/合纵/.test(e.text)) add(46, '合纵', `${nm(a)}与${nm(b)}夹击${nm((e.cities || [])[2])}`, e.cities, 'aid'); else add(40, '援军', `${nm(a)}出兵援救盟友${nm(b)}`, [a, b], 'aid'); break;
      case 'capture': {
        const k = `cap${a}${b}`;
        if (seen.has(k)) break;
        seen.add(k);
        add(44, '战报', `${nm(a)}攻占${nm(b)}领地`, [a, b], 'capture');
        break;
      }
      case 'duel': if (e.duel) { const W = e.duel.winner, L = W === e.duel.a ? e.duel.d : e.duel.a; add(42, '决斗', `${nm(W)}的冠军在试炼场击败${nm(L)}`, [W, L], 'duel'); } break;
      case 'tourney': if (e.tourney?.rank?.length) add(50, '大会', `${nm(e.tourney.rank[0].id)}冠军夺得第 ${e.tourney.no} 届试炼大会魁首`, [e.tourney.rank[0].id], 'tourney'); break;
      case 'faith': if (/占了上风/.test(e.text)) add(38, '传教', `${nm(a)}的教义在${nm(b)}占了上风`, [a, b], 'faith'); else if (/传遍全岛/.test(e.text)) add(66, '传教', `${nm(a)}的教义传遍全岛`, [a], 'faith'); break;
      case 'trade': if (/握住了全岛/.test(e.text)) add(66, '商路', `${nm(a)}握住全岛商路`, [a], 'trade'); break;
      case 'revolt': add(36, '民变', `${nm(a)}民怨沸腾，领地自立`, [a], 'revolt'); break;
      case 'famine': starving.push(a); break;
      case 'mutiny': add(26, '哗变', `${nm(a)}欠饷，士兵逃散`, [a], 'mutiny'); break;
      default: break;
    }
  }
  if (starving.length) add(28 + starving.length * 3, '饥荒', `${starving.map(nm).join('、')}断粮，饿殍遍野`, starving, 'famine');
  // 一连串被击退的进攻也值得一提
  const repelled = (rec.battles || []).filter((x) => x.defender && !x.win);
  if (repelled.length >= 2) {
    const d = repelled[0].defender;
    if (repelled.every((x) => x.defender === d)) add(38, '坚守', `${nm(d)}击退 ${repelled.length} 路进攻`, [d], 'battle');
  }
  // 榜首易主
  if (prevScores && rec.scores) {
    const ids = Object.keys(rec.scores).filter((x) => !alive || alive.includes(x));
    const top = (s) => ids.slice().sort((x, y) => (s[y] ?? 0) - (s[x] ?? 0) || x.localeCompare(y))[0];
    const was = top(prevScores), now = top(rec.scores);
    if (was && now && was !== now && rec.year > 1) add(42, '易主', `${nm(now)}超过${nm(was)}，登上积分榜首`, [now, was], 'lead');
  }
  out.sort((x, y) => y.weight - x.weight);
  // 同一对城邦只留最重的一条
  const pick = [];
  for (const h of out) {
    if (skip && h.weight < KEY_WEIGHT && skip.has(h.text)) continue;
    const key = h.cities.slice().sort().join('');
    if (pick.some((p) => p.kind === h.kind && p.cities.slice().sort().join('') === key)) continue;
    pick.push(h);
    if (pick.length >= 3) break;
  }
  return pick;
}

// 史官评传：对局结束后，根据胜者的夺冠方式、战绩与关键转折年生成一段专属的谥号与历史评语，让每一局都留下故事。
export function chronicleEpitaph(state, years = []) {
  if (!state?.over || !state.winner) return null;
  const wid = state.winner.id;
  const w = state.cities?.[wid];
  if (!w) return null;
  const type = state.winner.type || 'score';
  let betrays = 0, battlesWon = 0, falls = 0, dragonFeats = 0;
  const turning = [];
  for (const y of years) {
    const rec = y.record || y;
    const yr = y.year || rec.year;
    for (const e of rec.chronicle || []) {
      if (e.kind === 'betray' && e.cities?.[0] === wid) betrays++;
      if (e.kind === 'fall' && e.cities?.[0] === wid) { falls++; turning.push(`第 ${yr} 年：${e.text}`); }
      if (e.kind === 'dragon' && e.cities?.includes(wid) && /驭龙|屠龙|龙易主/.test(e.text || '')) { dragonFeats++; turning.push(`第 ${yr} 年：${e.text}`); }
      if ((e.kind === 'gate' || e.kind === 'victory') && e.cities?.[0] === wid) turning.push(`第 ${yr} 年：${e.text}`);
    }
    for (const b of rec.battles || []) if (b.attacker === wid && b.win) battlesWon++;
  }
  const byType = {
    conquest: ['铁血一统者', '以剑锋丈量群岛，终令四海归心。'],
    arcane: ['星界飞升者', '以智识撬动苍穹，率先叩开星界之门。'],
    renown: ['万邦共主', '威德播于四海，令群岛使节不召自来。'],
    council: ['列国盟主', '合纵连横、纵横捭阖，以众望执群岛牛耳。'],
    faith: ['圣约传道者', '不战而屈人之兵，以教义照亮整座灰烬群岛。'],
    trade: ['黄金海商王', '以航道织就帝国，凭商路掌控群岛命脉。'],
    score: ['盛世守成之君', '历经风云变幻，终以深厚国力笑到最后。'],
  };
  let [title, summary] = byType[type] || byType.score;
  if (w.dragon && dragonFeats > 0) title = `驭龙·${title}`;
  else if (betrays >= 2) title = `乱世枭雄·${title}`;
  else if (betrays === 0 && battlesWon === 0 && type !== 'conquest') title = `仁德无双·${title}`;
  const notes = [];
  if (falls > 0) notes.push(`攻破 ${falls} 座敌都`);
  if (battlesWon > 0) notes.push(`胜战 ${battlesWon} 役`);
  if (betrays === 0) notes.push('全剧未曾背约');
  else notes.push(`背约 ${betrays} 次`);
  if (w.dragon) notes.push('携灰烬巨龙终局');
  return {
    winner: wid,
    name: w.name,
    title,
    summary,
    tags: notes,
    turningPoints: turning.slice(-4),
    years: state.winner.year || state.year - 1,
  };
}
