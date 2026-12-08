// 首席参谋（真人辅助）：只读真人自己本来就能看到的公开情报与自身精确收支（绝不偷看别家底牌或未来事件），
// 每年给出最多 4 条按轻重排序的战略建议，帮助新老玩家快速读懂局势。
import { alive, owned, adjacentTo, economy, arcaneLevel, has, victoryOn, dominantCreed, treatiesOf, partnerOf, bound } from './state.js';
import { WIN, TERRAIN, DRAGON } from './constants.js';

export function advise(state, id) {
  const c = state?.cities?.[id];
  if (!c || !c.alive || state.over) return [];
  const out = [];
  const add = (pri, level, text) => out.push({ pri, level, text });
  const e = economy(state, id);
  const live = alive(state);
  const others = live.filter((x) => x !== id);
  const nm = (x) => state.cities[x]?.name || x;

  // 1. 断粮预警（最高优先级）
  const foodAfter = c.food + e.food.net;
  if (foodAfter < 0) {
    add(100, 'danger', `今年预计断粮（缺口 ${-foodAfter}），士兵将率先逃散！建议外交买粮、施放丰饶祷告或降税稳民心。`);
  } else if (e.food.net < 0 && c.food <= -e.food.net * 2) {
    add(72, 'warn', `粮食持续净流出（${e.food.net}/年），存粮仅够撑 ${Math.max(1, Math.floor(c.food / -e.food.net))} 年，宜建粮仓或拓农田。`);
  }

  // 2. 敌方霸业逼近预警
  for (const x of others) {
    const o = state.cities[x];
    if (victoryOn(state, 'arcane') && has(o, 'gate')) {
      const pct = Math.round(((o.ascension || 0) / WIN.ascension) * 100);
      add(pct >= 60 ? 95 : 80, 'danger', `${nm(x)}已开启星界之门（飞升进度 ${pct}%），需尽快施放破法咒或联手阻截！`);
    }
    if (victoryOn(state, 'council') && (o.seals || 0) >= WIN.seals - 1) {
      add(90, 'danger', `${nm(x)}已握有 ${o.seals} 枚盟主印，再赢一届会盟即可夺魁，切勿把票投给它！`);
    }
    if (victoryOn(state, 'trade') && has(o, 'emporium')) {
      add(78, 'warn', `${nm(x)}建成了万商港，正冲刺商路垄断——必要时废除通商或发起制裁议案。`);
    }
    if (victoryOn(state, 'faith') && has(o, 'sanctum')) {
      const conv = live.filter((y) => y !== x && dominantCreed(state, y) === x).length;
      if (conv >= Math.max(1, live.length - 2)) add(85, 'danger', `${nm(x)}的教义已覆盖 ${conv}/${live.length - 1} 座城邦，警惕「教义归一」！`);
    }
  }

  // 3. 民心与军备风险
  if (c.stability < 40) {
    add(82, 'danger', `民心跌至 ${c.stability}，产出大幅下滑且有民变风险，建议降税或举办庆典回血。`);
  }
  const adj = adjacentTo(state, id);
  const borderRivals = [...new Set(adj.map((rid) => state.regions[rid]?.owner).filter((o) => o && o !== id))];
  for (const x of borderRivals) {
    const o = state.cities[x];
    const lo = Math.floor(o.troops / 10) * 10;
    if (lo >= Math.max(20, c.troops * 1.6) && !bound(state, id, x)) {
      add(76, 'warn', `邻邦${nm(x)}兵力可观（${lo}+）且无和约约束，建议补兵、修城墙或递交互不侵犯条约。`);
      break;
    }
  }

  // 4. 巨龙与龙裔机会
  if (c.dragon) {
    const kin = c.dragonkin || 0;
    if (c.troops > kin && c.gold >= DRAGON.kinGold && c.mana >= DRAGON.kinMana) {
      add(58, 'tip', `你是灰烬巨龙之主（龙裔 ${kin}/${c.troops}），可用龙息淬炼龙裔战士，或在出征时驱龙开路 / 龙焰焚城。`);
    }
  } else if (state.dragon?.alive && arcaneLevel(c) >= 3) {
    add(66, 'win', '你的奥术已达 3 级，且灰烬巨龙仍在龙巢——可派遣大法师缔结契约，一举收服巨龙！');
  }

  // 5. 高价值无主地扩张 / 经济建议
  const unclaimed = adj.map((rid) => state.regions[rid]).filter((r) => r && !r.owner && !TERRAIN[r.type]?.monster);
  const prime = unclaimed.find((r) => r.type === 'hub' || r.type === 'spring' || r.type === 'ruins');
  if (prime) {
    add(52, 'tip', `相邻无主宝地「${prime.name}」尚未被占，可趁早出价殖民抢占先机。`);
  }
  const pacts = treatiesOf(state, id, 'pact').map((t) => partnerOf(t, id));
  if (pacts.length < Math.min(2, others.length) && state.year <= 6) {
    add(48, 'tip', '开局宜尽早向邻邦递交「通商条约」赚取稳定商路金币与民心。');
  }

  out.sort((a, b) => b.pri - a.pri);
  return out.slice(0, 4).map(({ level, text }) => ({ level, text }));
}
