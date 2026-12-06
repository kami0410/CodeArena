export const SPACE = { budget: [7, 7, 7], hard: [11, 11, 11], nnMix: [0, 0, 1], nnScale: [3000, 500, 8000], dump: [0, 0, 0, 1] };
export const DEFAULT = Object.fromEntries(Object.entries(SPACE).map(([k, v]) => [k, v[0]]));
export function clampP(p) { const o = {}; for (const [k, [d, lo, hi, int]] of Object.entries(SPACE)) { let v = p[k] ?? d; v = Math.min(hi, Math.max(lo, v)); if (int) v = Math.round(v); else v = +v.toPrecision(4); o[k] = v; } return o; }
