// 训练皇上的价值网络：读 emperor-selfplay.js 的数据，小型 MLP（隐层 tanh）+ Adam，交叉熵。
//   node citystate/scripts/emperor-fit.js <数据.jsonl> [--hidden=24] [--epochs=8] [--out=citystate/engine/emperor-weights.js]
// 按局面行随机打乱，留 10% 做验证；打印验证集对数损失和"预测赢家"的准确率。
import fs from 'node:fs';
import readline from 'node:readline';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
const file = argv.find((a) => !a.startsWith('--'));
const H = Number(opt('hidden', 24)), EPOCHS = Number(opt('epochs', 8)), LR = Number(opt('lr', 0.003));
const out = opt('out', new URL('../engine/emperor-weights.js', import.meta.url).pathname);

const X = [], Y = [];
const rl = readline.createInterface({ input: fs.createReadStream(file) });
for await (const line of rl) {
  if (!line) continue;
  const a = JSON.parse(line);
  Y.push(a[0]); X.push(Float64Array.from(a.slice(1)));
}
const D = X[0].length, N = X.length;
let s0 = 42;
const rnd = () => { s0 = (s0 * 1103515245 + 12345) % 2147483648; return s0 / 2147483648; };
const idx = Array.from({ length: N }, (_, i) => i);
for (let i = N - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
const nVal = Math.floor(N * 0.1);
const val = idx.slice(0, nVal), tr = idx.slice(nVal);

const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
const w1 = Array.from({ length: H }, () => Float64Array.from({ length: D }, () => gauss() * Math.sqrt(1 / D)));
const b1 = new Float64Array(H), w2 = Float64Array.from({ length: H }, () => gauss() * Math.sqrt(1 / H));
let b2 = Math.log(Y.reduce((a, b) => a + b, 0) / (N - Y.reduce((a, b) => a + b, 0)));
// Adam 状态
const mk = () => ({ w1: Array.from({ length: H }, () => new Float64Array(D)), b1: new Float64Array(H), w2: new Float64Array(H), b2: 0 });
const m = mk(), v = mk();
const B1 = 0.9, B2 = 0.999, EPS = 1e-8;
let t = 0;

const fwd = (x) => {
  const h = new Float64Array(H);
  for (let j = 0; j < H; j++) { let s = b1[j]; const r = w1[j]; for (let i = 0; i < D; i++) s += r[i] * x[i]; h[j] = Math.tanh(s); }
  let o = b2; for (let j = 0; j < H; j++) o += w2[j] * h[j];
  return { h, p: 1 / (1 + Math.exp(-o)) };
};
const evalSet = (set) => {
  let loss = 0, right = 0;
  for (const i of set) { const p = Math.min(1 - 1e-7, Math.max(1e-7, fwd(X[i]).p)); loss -= Y[i] ? Math.log(p) : Math.log(1 - p); if ((p > 0.5) === !!Y[i]) right++; }
  return { loss: loss / set.length, acc: right / set.length };
};
const BATCH = 256;
const base = Y.reduce((a, b) => a + b, 0) / N;
console.log(`样本 ${N}（赢家占 ${(base * 100).toFixed(1)}%），特征 ${D}，隐层 ${H}；常数基线损失 ${(-(base * Math.log(base) + (1 - base) * Math.log(1 - base))).toFixed(4)}`);
for (let ep = 0; ep < EPOCHS; ep++) {
  for (let i = tr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [tr[i], tr[j]] = [tr[j], tr[i]]; }
  for (let s = 0; s < tr.length; s += BATCH) {
    const g = mk();
    const end = Math.min(tr.length, s + BATCH);
    for (let k = s; k < end; k++) {
      const x = X[tr[k]], { h, p } = fwd(x), d = p - Y[tr[k]];
      g.b2 += d;
      for (let j = 0; j < H; j++) {
        g.w2[j] += d * h[j];
        const dh = d * w2[j] * (1 - h[j] * h[j]);
        g.b1[j] += dh;
        const gr = g.w1[j];
        for (let i = 0; i < D; i++) gr[i] += dh * x[i];
      }
    }
    t++;
    const n = end - s, lr = LR * Math.sqrt(1 - B2 ** t) / (1 - B1 ** t);
    const upd = (arr, ga, ma, va) => { for (let i = 0; i < arr.length; i++) { const gi = ga[i] / n + 1e-5 * arr[i]; ma[i] = B1 * ma[i] + (1 - B1) * gi; va[i] = B2 * va[i] + (1 - B2) * gi * gi; arr[i] -= lr * ma[i] / (Math.sqrt(va[i]) + EPS); } };
    for (let j = 0; j < H; j++) upd(w1[j], g.w1[j], m.w1[j], v.w1[j]);
    upd(b1, g.b1, m.b1, v.b1); upd(w2, g.w2, m.w2, v.w2);
    const gb = g.b2 / n; m.b2 = B1 * m.b2 + (1 - B1) * gb; v.b2 = B2 * v.b2 + (1 - B2) * gb * gb; b2 -= lr * m.b2 / (Math.sqrt(v.b2) + EPS);
  }
  const e = evalSet(val);
  console.log(`第 ${ep + 1} 轮：验证损失 ${e.loss.toFixed(4)}，准确率 ${(e.acc * 100).toFixed(1)}%`);
}
const r4 = (a) => Array.from(a, (x) => Math.round(x * 1e4) / 1e4);
const W = { d: D, h: H, w1: w1.map(r4), b1: r4(b1), w2: r4(w2), b2: Math.round(b2 * 1e4) / 1e4, n: N };
fs.writeFileSync(out, `// 由 scripts/emperor-fit.js 生成（${N} 个自我对弈局面，隐层 ${H}）。皇上的价值网络权重。\nexport const W = ${JSON.stringify(W)};\n`);
console.log(`权重写入 ${out}（${(fs.statSync(out).size / 1024).toFixed(1)} KB）`);
