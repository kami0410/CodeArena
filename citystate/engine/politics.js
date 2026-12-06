// 同盟与列国议案：规则型城主（老总管、皇上）共用的小判断。只用公开信息。
import { MOTIONS, WIN, FAITH } from './constants.js';
import { alive, allyOf, sanctioned, motionsOpen, activeEdicts, truceCooling, victoryOn, has, treatiesOf, treatyBetween, tradeNeed } from './state.js';

// 得分领先、而且甩开第二名一截的城邦；没有返回 null
export function runaway(state, ratio = 1.3) {
  const live = alive(state).slice().sort((a, b) => state.cities[b].score - state.cities[a].score || a.localeCompare(b));
  if (live.length < 3) return null;
  const [a, b] = live;
  return state.cities[a].score >= state.cities[b].score * ratio ? a : null;
}

// 去年谁对我动过手（进攻我的领地）
// 传 state 时只返回还在场上的（去年打过我、今年已出局的城邦不算）
export function attackersOf(prev, id, state) {
  return [...new Set((prev?.battles || []).filter((b) => b.defender === id && b.attacker !== id && (!state || state.cities[b.attacker]?.alive)).map((b) => b.attacker))];
}

// 某个议案现在还能不能提（和 orders.js 的校验一致，免得被驳回）
export function motionOk(state, id, motion, target) {
  if (!motionsOpen(state)) return false;
  if (MOTIONS[motion].target && (!target || !state.cities[target]?.alive || (target === id && motion !== 'relief'))) return false;
  const act = activeEdicts(state).concat(activeEdicts(state, state.year + 1));
  if (motion === 'sanction' && act.some((e) => e.type === 'sanction' && e.target === target)) return false;
  if (motion === 'truce' && (act.some((e) => e.type === 'truce') || truceCooling(state))) return false;
  return true;
}

// 去年岛上有没有城邦之间的战争
export const warLastYear = (prev) => (prev?.battles || []).some((b) => b.defender);

// 能和 x 签条约、做交易吗（双方都没受制裁）
export const canDeal = (state, id, x) => !sanctioned(state, id) && !sanctioned(state, x);

// 我能和 x 结盟吗
export const canAlly = (state, id, x) => canDeal(state, id, x) && !allyOf(state, id) && !allyOf(state, x);

// 拦截圣堂传教和商路垄断：对手的商路快要垄断就废掉和它的通商条约；外来教义快压过本城信仰就肃清异端。
// 改写 out（cancel / purge），返回花掉的金币
export function guardVictories(state, id, out, gold) {
  let spent = 0;
  const others = alive(state).filter((x) => x !== id);
  if (victoryOn(state, 'trade')) {
    for (const x of others) {
      const c = state.cities[x];
      if (!has(c, 'emporium')) continue;
      const close = (c.tradeYears || 0) >= 1 || (c.gold >= WIN.tradeGold - 100 && treatiesOf(state, x, 'pact').length >= tradeNeed(others.length));
      if (close && treatyBetween(state, 'pact', id, x) && !(out.cancel || []).some((k) => k.with === x && k.type === 'pact')) (out.cancel ||= []).push({ type: 'pact', with: x });
    }
  }
  const me = state.cities[id];
  if (victoryOn(state, 'faith') && gold >= FAITH.purgeGold && !(me.purgedAt != null && state.year - me.purgedAt < FAITH.purgeEvery)) {
    const f = state.cities[id].faith || {};
    const own = f[id] ?? FAITH.start;
    const top = Object.entries(f).filter(([k]) => k !== id && state.cities[k]?.alive).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= FAITH.min - 8 && top[1] >= own - 6) { out.purge = true; spent += FAITH.purgeGold; }
  }
  return spent;
}
