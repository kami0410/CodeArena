export const SPACE = {
  budget: [18, 18, 18], idFrac: [0.4, 0.2, 0.6], maxDepth: [14, 14, 30, 1],
  hzSoon: [0.3, 0, 1], terr: [5, 1, 15], nearCap: [6, 2, 10, 1], lenNear: [160, 40, 400], lenFar: [50, 0, 200],
  trapK: [1, 0.6, 1.6], trap: [3000, 500, 8000], trapPer: [120, 20, 400],
  hungZ: [50, 20, 80], hung: [30, 10, 60], hungHa: [40, 15, 70], fHung: [14, 3, 40], fGrow: [9, 0, 30], fIdle: [3, 0, 15], growLd: [3, 0, 8, 1],
  hzIn: [120, 20, 400], hzNear: [50, 0, 200], hpLate: [2.5, 0.5, 8], hpEarly: [0.3, 0, 2], cent: [0, 0, 6], nnMix: [0, 0, 1], nnScale: [800, 100, 3000], dump: [0, 0, 0, 1], he: [25, 25, 25], hm: [8, 8, 8], bigBias: [2, 0, 6],
};
export const DEFAULT = Object.fromEntries(Object.entries(SPACE).map(([k, v]) => [k, v[0]]));
export function clampP(p) { const o = {}; for (const [k, [d, lo, hi, int]] of Object.entries(SPACE)) { let v = p[k] ?? d; v = Math.min(hi, Math.max(lo, v)); if (int) v = Math.round(v); else v = +v.toPrecision(4); o[k] = v; } return o; }
