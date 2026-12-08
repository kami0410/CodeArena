// 训练皇上的价值网络：读 emperor-selfplay.js 的数据，小型 MLP（隐层 tanh）+ Adam + 余弦退火 + 验证集最优保留。
//   node citystate/scripts/emperor-fit.js <数据.jsonl> [--hidden=32] [--epochs=12] [--lr=0.003] [--wd=1e-4] [--resume] [--out=citystate/engine/emperor-weights.js]
// --resume：若现有权重文件与当前特征维度/隐层一致，从已有权重热启动继续微调（适合增量自我对弈训练）。
import fs from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
const flag = (k) => argv.includes(`--${k}`);
const file = argv.find((a) => !a.startsWith('--'));
const defaultOut = fileURLToPath(new URL('../engine/emperor-weights.js', import.meta.url));
const out = opt('out', defaultOut);
const resumePath = opt('from', defaultOut);
let H = Number(opt('hidden', 32));
const EPOCHS = Number(opt('epochs', 12)), LR = Number(opt('lr', flag('resume') ? 0.001 : 0.003)), WD = Number(opt('wd', 1e-4));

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
const nVal = Math.max(1, Math.floor(N * 0.1));
const val = idx.slice(0, nVal), tr = idx.slice(nVal);

const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
let w1, b1, w2, b2, resumed = false;
if (flag('resume') && fs.existsSync(resumePath)) {
  try {
    const prev = (await import(pathToFileURL(resumePath).href + `?t=${Date.now()}`)).W;
    if (prev && prev.d === D && prev.w1?.length) {
      H = prev.h || prev.w1.length;
      w1 = prev.w1.map((r) => Float64Array.from(r));
      b1 = Float64Array.from(prev.b1);
      w2 = Float64Array.from(prev.w2);
      b2 = prev.b2;
      resumed = true;
    }
  } catch {}
}
if (!resumed) {
  w1 = Array.from({ length: H }, () => Float64Array.from({ length: D }, () => gauss() * Math.sqrt(1 / D)));
  b1 = new Float64Array(H);
  w2 = Float64Array.from({ length: H }, () => gauss() * Math.sqrt(1 / H));
  const pos = Math.max(1, Math.min(N - 1, Y.reduce((a, b) => a + b, 0)));
  b2 = Math.log(pos / (N - pos));
}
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
  let loss = 0, brier = 0, right = 0;
  for (const i of set) {
    const p = Math.min(1 - 1e-7, Math.max(1e-7, fwd(X[i]).p));
    loss -= Y[i] ? Math.log(p) : Math.log(1 - p);
    brier += (p - Y[i]) ** 2;
    if ((p > 0.5) === !!Y[i]) right++;
  }
  return { loss: loss / set.length, brier: brier / set.length, acc: right / set.length };
};
const snapW = () => ({ w1: w1.map((r) => Float64Array.from(r)), b1: Float64Array.from(b1), w2: Float64Array.from(w2), b2 });
const BATCH = 256;
const base = Y.reduce((a, b) => a + b, 0) / N;
const initEval = evalSet(val);
let best = { loss: initEval.loss, ep: 0, w: snapW() };
console.log(`样本 ${N}（赢家占 ${(base * 100).toFixed(1)}%），特征 ${D}，隐层 ${H}${resumed ? '（热启动续训）' : '（从零训练）'}；初始验证损失 ${initEval.loss.toFixed(4)}，准确率 ${(initEval.acc * 100).toFixed(1)}%`);
const totalSteps = EPOCHS * Math.ceil(tr.length / BATCH);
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
    // 余弦退火学习率：从 LR 平滑衰减到 0.1 * LR
    const cos = 0.1 + 0.9 * 0.5 * (1 + Math.cos(Math.PI * Math.min(1, t / Math.max(1, totalSteps))));
    const n = end - s, lr = LR * cos * Math.sqrt(1 - B2 ** t) / (1 - B1 ** t);
    const upd = (arr, ga, ma, va, decay) => { for (let i = 0; i < arr.length; i++) { const gi = ga[i] / n + (decay ? WD * arr[i] : 0); ma[i] = B1 * ma[i] + (1 - B1) * gi; va[i] = B2 * va[i] + (1 - B2) * gi * gi; arr[i] -= lr * ma[i] / (Math.sqrt(va[i]) + EPS); } };
    for (let j = 0; j < H; j++) upd(w1[j], g.w1[j], m.w1[j], v.w1[j], true);
    upd(b1, g.b1, m.b1, v.b1, false); upd(w2, g.w2, m.w2, v.w2, true);
    const gb = g.b2 / n; m.b2 = B1 * m.b2 + (1 - B1) * gb; v.b2 = B2 * v.b2 + (1 - B2) * gb * gb; b2 -= lr * m.b2 / (Math.sqrt(v.b2) + EPS);
  }
  const e = evalSet(val);
  const star = e.loss < best.loss ? ' ★' : '';
  if (e.loss < best.loss) best = { loss: e.loss, ep: ep + 1, w: snapW() };
  console.log(`第 ${ep + 1} 轮：验证损失 ${e.loss.toFixed(4)}，Brier ${e.brier.toFixed(4)}，准确率 ${(e.acc * 100).toFixed(1)}%${star}`);
}
const r4 = (a) => Array.from(a, (x) => Math.round(x * 1e4) / 1e4);
const W = { d: D, h: H, w1: best.w.w1.map(r4), b1: r4(best.w.b1), w2: r4(best.w.w2), b2: Math.round(best.w.b2 * 1e4) / 1e4, n: N };
fs.writeFileSync(out, `// 由 scripts/emperor-fit.js 生成（${N} 个自我对弈局面，隐层 ${H}，最优第 ${best.ep} 轮 valLoss=${best.loss.toFixed(4)}）。皇上的价值网络权重。\nexport const W = ${JSON.stringify(W)};\n`);
console.log(`最优权重（第 ${best.ep} 轮，valLoss=${best.loss.toFixed(4)}）写入 ${out}（${(fs.statSync(out).size / 1024).toFixed(1)} KB）`);
