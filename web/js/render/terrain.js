// 试炼场的环境美术：程序化地表（玄武岩、焦土、黑曜石、草皮、苔石、星云、浅海焦散）+ 熔岩裂隙 + 灯光池。
// 各渲染器在画静态背景时、铺完底色后调用 paintGround(g, W, H, 'tank')，后面的网格、墙体照常叠在上面。
// 只在开局画一次（存在离屏画布里），不影响帧率；低画质时只铺纹理不画裂隙辉光。
import { makeStarRng } from '../fx.js';
import { cur as gfx } from '../gfx.js';

// 噪声场：在小尺寸上算 fbm，交给 drawImage 放大（平滑插值），省时又柔和
function noiseCanvas(w, h, seed, { scale = 0.02, oct = 5, ridge = false, warp = 0 } = {}) {
  const rnd = makeStarRng(seed);
  const N = 256, perm = new Uint8Array(N * 2), grad = new Float32Array(N);
  for (let i = 0; i < N; i++) { perm[i] = i; grad[i] = rnd(); }
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < N; i++) perm[i + N] = perm[i];
  const val = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = grad[perm[(xi & 255) + perm[yi & 255]]], b = grad[perm[((xi + 1) & 255) + perm[yi & 255]]];
    const c = grad[perm[(xi & 255) + perm[(yi + 1) & 255]]], d = grad[perm[((xi + 1) & 255) + perm[(yi + 1) & 255]]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x, y) => {
    let s = 0, amp = 0.5, f = 1;
    for (let o = 0; o < oct; o++) {
      let n = val(x * f, y * f);
      if (ridge) { n = 1 - Math.abs(n * 2 - 1); n *= n; }
      s += n * amp; amp *= 0.5; f *= 2.03;
    }
    return s;
  };
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let px = x * scale, py = y * scale;
    if (warp) { const q = fbm(px + 5.2, py + 1.3); px += q * warp; py += fbm(px + 1.7, py + 9.2) * warp; }
    out[y * w + x] = fbm(px, py);
  }
  return out;
}

// 主题：底色两端、光照方向、裂隙颜色、额外装饰
const THEMES = {
  tank:    { lo: [8, 11, 20], hi: [34, 40, 58], scale: 0.035, warp: 1.2, cracks: '#ff6a1f', crackN: 7, light: [-0.6, -0.8], spec: 0.25, pebbles: 0.0007, pools: [], alpha: 0.85 },
  bomb:    { lo: [12, 10, 12], hi: [48, 38, 34], scale: 0.05, warp: 1.6, cracks: '#ff7a20', crackN: 9, light: [-0.5, -0.9], spec: 0.2, pebbles: 0.0012, pools: [], alpha: 0.75 },
  cycles:  { lo: [1, 2, 6], hi: [7, 11, 22], scale: 0.012, warp: 2.0, cracks: null, light: [0.3, -1], spec: 0.35, pebbles: 0, pools: [], alpha: 0.6, sheen: '#36e2ff' },
  soccer:  { lo: [10, 38, 26], hi: [26, 70, 44], scale: 0.09, warp: 0.6, cracks: null, light: [0, -1], spec: 0.1, pebbles: 0, pools: [[0, 0], [1, 0], [0, 1], [1, 1]], alpha: 0.45, poolColor: 'rgba(255,250,225,' },
  relic:   { lo: [9, 12, 11], hi: [36, 44, 38], scale: 0.05, warp: 1.3, cracks: '#6fe0c8', crackN: 4, light: [-0.6, -0.8], spec: 0.12, pebbles: 0.0011, pools: [], alpha: 0.8, moss: true },
  snake:   { lo: [7, 8, 8], hi: [20, 27, 21], scale: 0.04, warp: 1.4, cracks: '#b6f24a', crackN: 3, light: [-0.7, -0.7], spec: 0.1, pebbles: 0.0006, pools: [], alpha: 0.6, moss: true },
  planets: { nebula: true },
  crystal: { caustics: true },
};

export function paintGround(g, W, H, mode, seed = 1) {
  const T = THEMES[mode];
  if (!T) return;
  const lite = gfx().level === 'low';
  g.save();
  if (T.nebula) { nebula(g, W, H, seed); g.restore(); return; }
  if (T.caustics) { caustics(g, W, H, seed); g.restore(); return; }
  // 1. 纹理：1/4 分辨率的 fbm 高度场 → 带光照的颜色
  const k = 4, w = Math.ceil(W / k), h = Math.ceil(H / k);
  const f = noiseCanvas(w, h, seed * 7 + 3, { scale: T.scale * k, oct: 5, warp: T.warp });
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const cg = c.getContext('2d');
  const img = cg.createImageData(w, h);
  const [lx, ly] = T.light;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = f[i];
    const dx = f[i + (x < w - 1 ? 1 : 0)] - f[i - (x > 0 ? 1 : 0)];
    const dy = f[i + (y < h - 1 ? w : 0)] - f[i - (y > 0 ? w : 0)];
    const shade = Math.max(-1, Math.min(1, -(dx * lx + dy * ly) * 9));
    let t = Math.max(0, Math.min(1, (v - 0.25) * 1.6 + shade * 0.35));
    const sp = Math.max(0, shade) ** 3 * T.spec;
    let r = T.lo[0] + (T.hi[0] - T.lo[0]) * t + sp * 120, gg = T.lo[1] + (T.hi[1] - T.lo[1]) * t + sp * 120, b = T.lo[2] + (T.hi[2] - T.lo[2]) * t + sp * 130;
    if (T.moss && v > 0.55) { gg += (v - 0.55) * 50; r += (v - 0.55) * 12; }
    img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
  }
  cg.putImageData(img, 0, 0);
  g.globalAlpha = T.alpha;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, W, H);
  g.globalAlpha = 1;
  const rnd = makeStarRng(seed * 13 + 5);
  // 2. 碎石
  if (T.pebbles) {
    const n = Math.round(W * H * T.pebbles);
    for (let i = 0; i < n; i++) {
      const x = rnd() * W, y = rnd() * H, r = 0.8 + rnd() * 2.2;
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(x + 1, y + 1.2, r, r * 0.75, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = `rgba(${T.hi[0] + 30},${T.hi[1] + 30},${T.hi[2] + 30},0.55)`; g.beginPath(); g.ellipse(x, y, r, r * 0.75, 0, 0, Math.PI * 2); g.fill();
    }
  }
  // 3. 熔岩裂隙：随机游走 + 分叉，先画暗缝再叠发光
  if (T.cracks) {
    const paths = [];
    for (let i = 0; i < T.crackN; i++) {
      let x = rnd() * W, y = rnd() * H, a = rnd() * Math.PI * 2;
      const len = 6 + Math.floor(rnd() * 14);
      const pts = [[x, y]];
      for (let s = 0; s < len; s++) {
        a += (rnd() - 0.5) * 1.1; const st = 8 + rnd() * 16;
        x += Math.cos(a) * st; y += Math.sin(a) * st; pts.push([x, y]);
        if (rnd() < 0.18) { const b = [[x, y]]; let bx = x, by = y, ba = a + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd()); for (let j = 0; j < 4; j++) { ba += (rnd() - 0.5) * 0.8; bx += Math.cos(ba) * 10; by += Math.sin(ba) * 10; b.push([bx, by]); } paths.push({ pts: b, w: 0.7 }); }
      }
      paths.push({ pts, w: 1.4 });
    }
    const stroke = (p, wd) => { g.beginPath(); g.moveTo(p.pts[0][0], p.pts[0][1]); for (const [px, py] of p.pts) g.lineTo(px, py); g.lineWidth = wd * p.w; g.stroke(); };
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(0,0,0,0.65)';
    for (const p of paths) stroke(p, 4);
    if (!lite) {
      g.globalCompositeOperation = 'lighter';
      g.shadowColor = T.cracks; g.shadowBlur = 14;
      g.strokeStyle = T.cracks; g.globalAlpha = 0.32;
      for (const p of paths) stroke(p, 2.4);
      g.shadowBlur = 0; g.globalAlpha = 0.7; g.strokeStyle = '#ffd59a';
      for (const p of paths) stroke(p, 0.7);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
  }
  // 4. 黑曜石反光带
  if (T.sheen) {
    const s = g.createLinearGradient(0, 0, W, H);
    s.addColorStop(0, 'rgba(255,255,255,0)'); s.addColorStop(0.45, 'rgba(120,220,255,0.035)'); s.addColorStop(0.5, 'rgba(160,235,255,0.07)'); s.addColorStop(0.55, 'rgba(120,220,255,0.035)'); s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s; g.fillRect(0, 0, W, H);
  }
  // 5. 体育场灯光池
  for (const [px, py] of T.pools) {
    const x = px * W, y = py * H, r = Math.max(W, H) * 0.55;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `${T.poolColor}0.10)`); gr.addColorStop(1, `${T.poolColor}0)`);
    g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
  }
  // 6. 边缘压暗（场地中心更亮）
  const v = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.72);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  g.restore();
}

// 星云：三色 fbm 叠成的气体云
function nebula(g, W, H, seed) {
  const k = 4, w = Math.ceil(W / k), h = Math.ceil(H / k);
  const a = noiseCanvas(w, h, seed + 11, { scale: 0.012 * k, oct: 5, warp: 2.5 });
  const b = noiseCanvas(w, h, seed + 29, { scale: 0.02 * k, oct: 4, ridge: true });
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const cg = c.getContext('2d'); const img = cg.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const m = Math.max(0, a[i] - 0.42) * 2.2, r = Math.max(0, b[i] - 0.35) * 1.4;
    img.data[i * 4] = 90 * m + 140 * r * m; img.data[i * 4 + 1] = 40 * m + 50 * r * m; img.data[i * 4 + 2] = 150 * m + 90 * r * m; img.data[i * 4 + 3] = Math.min(255, 255 * m * 0.9);
  }
  cg.putImageData(img, 0, 0);
  g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.55; g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, W, H);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
}

// 浅海焦散：细网状的亮纹
function caustics(g, W, H, seed) {
  const k = 3, w = Math.ceil(W / k), h = Math.ceil(H / k);
  const a = noiseCanvas(w, h, seed + 5, { scale: 0.05 * k, oct: 3, ridge: true, warp: 1.5 });
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const cg = c.getContext('2d'); const img = cg.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = Math.max(0, a[i] - 0.5) * 2.2;
    img.data[i * 4] = 40 * v; img.data[i * 4 + 1] = 200 * v; img.data[i * 4 + 2] = 190 * v; img.data[i * 4 + 3] = Math.min(255, 255 * v);
  }
  cg.putImageData(img, 0, 0);
  g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.35; g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, W, H);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
}

// 用回放的地图种子做纹理种子：同一张图每次画出来一样
export function seedOf(replay) {
  const s = String(replay?.seed ?? replay?.header?.seed ?? 7);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 100000 + 1;
}
