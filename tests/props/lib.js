// 零依赖的小型属性测试框架。
// 思路照 Hypothesis：生成器从一串"选择"（非负整数）里取值；出错时缩小这串选择（删段、清零、减半、减一）再重放，
// 所以任何组合出来的生成器都自带缩小，不用为每种数据单独写 shrink。
// 用法：
//   const g = gen((s) => ({ n: s.int(0, 9), xs: s.array(() => s.pick('abc'), 0, 5) }));
//   const r = check(g, (v) => v.n < 10 || '太大', { runs: 100, seed: 1 });
// 性质函数返回 true/undefined 算通过；返回字符串、false 或抛错算失败（字符串就是失败原因）。

// —— 随机源：mulberry32，种子可复现 ——
export function prng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : hashStr(String(seed));
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

// —— 选择源：随机模式下边取边记；重放模式下按记下的选择取，取完了一律取 0（= 最小值）——
class Source {
  constructor(rand, choices = null) { this.rand = rand; this.replay = choices; this.choices = []; this.i = 0; }
  draw(span) { // 0..span-1
    if (span <= 1) { this.choices.push(0); return 0; }
    let c;
    if (this.replay) c = this.i < this.replay.length ? this.replay[this.i] : 0;
    else {
      // 偏向小值和边界：两成取 0，一成取最大，其余均匀
      const u = this.rand();
      c = u < 0.2 ? 0 : u < 0.3 ? span - 1 : Math.floor(this.rand() * span);
    }
    this.i++;
    c = Math.max(0, Math.floor(c)) % span;
    this.choices.push(c);
    return c;
  }
  int(lo, hi) { return lo + this.draw(hi - lo + 1); }
  // 以 0 为"最小"缩向 0 的整数（可以是负数）
  signed(lo, hi) {
    const m = Math.max(-lo, hi);
    const k = this.draw(m + 1), neg = this.draw(2);
    const v = neg ? -k : k;
    return Math.max(lo, Math.min(hi, v));
  }
  bool(p = 0.5) { return this.draw(1000) >= Math.round((1 - p) * 1000); } // 缩小方向是 false
  pick(arr) { return arr[this.draw(arr.length)]; }
  float(lo, hi, steps = 1000) { return lo + (hi - lo) * (this.draw(steps + 1) / steps); }
  array(f, min = 0, max = 8) {
    const out = [];
    // 每个元素前问一次"还要不要"，缩小时删掉这个选择就等于删掉元素
    while (out.length < max && (out.length < min || this.draw(4) !== 0)) out.push(f(this));
    return out;
  }
  subset(arr) { return arr.filter(() => this.bool()); }
  shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) { const j = i - this.draw(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  string(alphabet, min = 0, max = 20) {
    const chars = typeof alphabet === 'string' ? [...alphabet] : alphabet;
    return this.array(() => this.pick(chars), min, max).join('');
  }
}

export const gen = (f) => ({ f });

function runOnce(g, prop, src) {
  let value;
  try { value = g.f(src); } catch (e) { return { invalid: true, err: e }; }
  try {
    const r = prop(value);
    if (r === true || r === undefined) return { ok: true, value };
    return { ok: false, value, reason: r === false ? '性质不成立' : String(r) };
  } catch (e) {
    if (e && e.assumption) return { invalid: true };
    return { ok: false, value, reason: `抛错：${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}` };
  }
}

// 前提不满足时调用：这次生成的数据作废，不算失败
export function assume(cond) { if (!cond) { const e = new Error('assume'); e.assumption = true; throw e; } }

// 选择串的"大小"：先比长度，再按字典序
function smaller(a, b) {
  if (a.length !== b.length) return a.length < b.length;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

function shrink(g, prop, choices, budget) {
  let best = choices, bestRes = null, tries = 0;
  const attempt = (cand) => {
    if (tries >= budget) return false;
    tries++;
    const src = new Source(null, cand);
    const r = runOnce(g, prop, src);
    const got = src.choices.slice(0, src.i);
    if (r.ok === false && smaller(got, best)) { best = got; bestRes = r; return true; }
    return false;
  };
  let improved = true;
  while (improved && tries < budget) {
    improved = false;
    // 1. 删掉一段（从大段到单个）
    for (let k = Math.max(1, best.length >> 1); k >= 1 && tries < budget; k >>= 1) {
      for (let i = 0; i + k <= best.length && tries < budget;) {
        if (attempt([...best.slice(0, i), ...best.slice(i + k)])) improved = true;
        else i += k;
      }
    }
    // 2. 每个选择往 0 缩：先试 0，再二分找还能失败的最小值
    for (let i = 0; i < best.length && tries < budget; i++) {
      if (best[i] === 0) continue;
      const at = (v) => { const cand = [...best]; cand[i] = v; return attempt(cand); };
      if (at(0)) { improved = true; continue; }
      let lo = 0, hi = best[i]; // lo 不失败，hi 失败
      while (hi - lo > 1 && tries < budget && i < best.length) {
        const mid = (lo + hi) >> 1;
        if (at(mid)) { hi = mid; improved = true; } else lo = mid;
      }
    }
  }
  return { choices: best, res: bestRes, tries };
}

// 跑一个性质：runs 次随机数据，失败就缩小。返回 { ok, runs, seed, counterexample?, reason?, shrinks? }
export function check(g, prop, { runs = 100, seed = Date.now(), shrinkBudget = 300, maxInvalid = runs * 10 } = {}) {
  const rand = prng(seed);
  let done = 0, invalid = 0;
  while (done < runs) {
    const src = new Source(rand);
    const r = runOnce(g, prop, src);
    if (r.invalid) {
      if (r.err) return { ok: false, runs: done, seed, reason: `生成器出错：${r.err.stack || r.err}` };
      if (++invalid > maxInvalid) return { ok: false, runs: done, seed, reason: `前提太难满足（作废 ${invalid} 次）` };
      continue;
    }
    done++;
    if (!r.ok) {
      const s = shrink(g, prop, src.choices, shrinkBudget);
      const fin = s.res || r;
      return { ok: false, runs: done, seed, counterexample: fin.value, reason: fin.reason, shrinks: s.tries, original: r.value };
    }
  }
  return { ok: true, runs: done, seed };
}

// 反例打印得短一点
export function brief(v, max = 600) {
  let s;
  try { s = JSON.stringify(v, (k, x) => (typeof x === 'function' ? '[fn]' : x)); } catch { s = String(v); }
  return s && s.length > max ? s.slice(0, max) + `…（共 ${s.length} 字）` : s;
}
