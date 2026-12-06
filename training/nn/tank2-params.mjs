// 参数空间：[默认值(=Opus), 下限, 上限, 是否整数]
export const SPACE = {
  hz: [14, 10, 20, 1], eh: [46, 36, 56, 1], fireP: [0.4, 0.2, 0.7], dgPad: [3, 0, 8],
  wCont: [3, 0.5, 6], wBoost: [0.6, 0, 2], wJit: [2, 0.5, 5], dk0: [10, 4, 16], dk1: [0.035, 0.01, 0.08], hitR: [21, 19, 23],
  velMix: [0.7, 0.3, 1], b0: [180, 100, 300], bw: [110, 60, 200], losCd: [6, 2, 12, 1], leadT: [520, 200, 900, 1],
  bLead: [60, 0, 200], bBehind: [110, 60, 180], deny: [0.8, 0, 1.5], pkW: [0.05, 0, 0.15], pkW2: [0.03, 0, 0.1], pkLead: [80, 30, 160, 1],
  sNear: [0.6, 0.2, 1.2], sFar: [0.35, 0.1, 0.8], sLos: [26, 5, 50], sNoLos: [12, 0, 30], sHideLos: [24, 0, 50], sHide: [14, 0, 30],
  sPerp: [24, 0, 50], sEdge: [16, 0, 40], sWall: [7, 0, 20], sAimW: [0.12, 0.04, 0.3], sAim: [20, 0, 50], endW: [0.7, 0.3, 1],
  dgW: [90, 40, 200], boostPen: [14, 0, 40], hyst: [3, 0, 10], smooth: [0.2, 0, 0.33], preP: [0.12, 0.05, 0.3],
  learn: [0, 0, 1.5], lk: [8, 4, 14, 1], learnThreat: [1, 0, 1, 1], lDecay: [0.97, 0.9, 0.995], lTol: [12, 4, 30],
};
export const DEFAULT = Object.fromEntries(Object.entries(SPACE).map(([k, v]) => [k, v[0]]));
export function clampP(p) { const o = {}; for (const [k, [d, lo, hi, int]] of Object.entries(SPACE)) { let v = p[k] ?? d; v = Math.min(hi, Math.max(lo, v)); if (int) v = Math.round(v); else v = +v.toPrecision(4); o[k] = v; } return o; }
Object.assign(SPACE, { vbW: [0, 0, 1], vbCd: [2, 0, 6, 1], two: [0, 0, 0, 1], swK: [4, 2, 8, 1] });
for (const k of ['vbW', 'vbCd', 'two', 'swK']) DEFAULT[k] = SPACE[k][0];
Object.assign(SPACE, { wBase: [1, 0.2, 2], nnW: [0, 0, 2], dump: [0, 0, 0, 1] });
for (const k of ['wBase', 'nnW', 'dump']) DEFAULT[k] = SPACE[k][0];
Object.assign(SPACE, { gem: [1, 0, 1, 1] }); DEFAULT.gem = 1;
