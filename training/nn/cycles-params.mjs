export const SPACE = {
  budget: [10, 10, 10], idFrac: [0.4, 0.2, 0.6], maxDepth: [8, 8, 20, 1], jumpOpp: [6, 0, 20], jumpCost: [8, 0, 30], edgeW: [0, 0, 2], chamber: [0, 0, 1, 1],
  nnMix: [0, 0, 1], nnScale: [100, 10, 400], dump: [0, 0, 0, 1], hoPen: [0, 0, 5000],
};
export const DEFAULT = Object.fromEntries(Object.entries(SPACE).map(([k, v]) => [k, v[0]]));
export function clampP(p) { const o = {}; for (const [k, [d, lo, hi, int]] of Object.entries(SPACE)) { let v = p[k] ?? d; v = Math.min(hi, Math.max(lo, v)); if (int) v = Math.round(v); else v = +v.toPrecision(4); o[k] = v; } return o; }
