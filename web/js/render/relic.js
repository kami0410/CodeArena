import { paintGround, seedOf } from './terrain.js';
import { drawGlow, lerp, shade, withAlpha, vignette, makeStarRng } from '../fx.js';
import { cur as gfx } from '../gfx.js';

// 遗迹迷雾：古城废墟里的断墙、八座符文遗迹、两座营地和小队斥候。
// 迷雾视角：V 键在「双方视野 / 只看左方 / 只看右方 / 无迷雾」之间切换；人类上场时固定为自己的视野。
const PAD = 18;
const RUNE = '#aebccc';
const FOG_MODES = ['both', 0, 1, 'off'];
const FOG_LABEL = { both: '迷雾：双方视野', 0: '迷雾：左方视角', 1: '迷雾：右方视角', off: '迷雾：关闭' };

export default function relicRenderer(replay) {
  const { w: GW, h: GH, cell: C, walls = [], relics = [], bases = [], hp: HP = 3 } = replay.header;
  const W = GW * C, H = GH * C, N = GW * GH;
  const ps = replay.players;
  const col = ps.map((p) => p.color);
  const name = (i) => ps[i]?.name || `P${i + 1}`;
  const bounds = { x: -PAD, y: -PAD, w: W + PAD * 2, h: H + PAD * 2 };
  const cx = (v) => v * C + C / 2;
  let fogMode = 'both', locked = false;

  // —— 背景：泥土、碎石、断墙、遗迹基座 ——
  const SCALE = 2;
  const bg = document.createElement('canvas');
  bg.width = bounds.w * SCALE; bg.height = bounds.h * SCALE;
  {
    const g = bg.getContext('2d');
    g.scale(SCALE, SCALE); g.translate(PAD, PAD);
    g.fillStyle = '#0b0a09'; g.fillRect(-PAD, -PAD, bounds.w, bounds.h);
    const soil = g.createRadialGradient(W / 2, H / 2, 30, W / 2, H / 2, W * 0.7);
    soil.addColorStop(0, '#2a241c'); soil.addColorStop(1, '#14110d');
    g.fillStyle = soil; g.fillRect(0, 0, W, H);
    paintGround(g, W, H, 'relic', seedOf(replay));
    const rng = makeStarRng(replay.seed || 17);
    // 残破的石板路：零散的方砖
    for (let k = 0; k < N * 0.35; k++) {
      const x = Math.floor(rng() * GW), y = Math.floor(rng() * GH);
      g.fillStyle = `rgba(200,180,140,${0.03 + rng() * 0.05})`;
      const s = C * (0.35 + rng() * 0.4);
      g.fillRect(x * C + rng() * (C - s), y * C + rng() * (C - s), s, s * (0.6 + rng() * 0.4));
    }
    g.fillStyle = 'rgba(255,240,210,0.05)';
    for (let y = 1; y < GH; y++) for (let x = 1; x < GW; x++) g.fillRect(x * C - 0.75, y * C - 0.75, 1.5, 1.5);
    bases.forEach(([bx, by], o) => drawGlow(g, cx(bx), cx(by), 220, col[o], 0.07));
    // 断墙：砖块堆叠，带缺口
    const wallSet = new Set(walls);
    for (const k of walls) {
      const gx = k % GW, gy = Math.floor(k / GW), x = gx * C, y = gy * C;
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 3, y + 5, C, C);
      g.fillStyle = '#3b342b'; g.fillRect(x + 1, y + 1, C - 2, C - 2);
      // 砖缝
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1;
      for (let r = 0; r < 3; r++) {
        const yy = y + 1 + r * (C - 2) / 3;
        g.beginPath(); g.moveTo(x + 1, yy); g.lineTo(x + C - 1, yy); g.stroke();
        const off = r % 2 ? C / 2 : C / 4;
        g.beginPath(); g.moveTo(x + off, yy); g.lineTo(x + off, yy + (C - 2) / 3); g.stroke();
      }
      g.fillStyle = 'rgba(255,230,190,0.10)'; g.fillRect(x + 1, y + 1, C - 2, 3);
      // 和邻墙不相连的边缘画出崩口
      if (!wallSet.has(k - GW) || gy === 0) {
        g.fillStyle = '#14110d';
        for (let s = 0; s < 3; s++) { const bx = x + 2 + rng() * (C - 8); g.fillRect(bx, y, 3 + rng() * 4, 2 + rng() * 3); }
      }
      if (rng() < 0.35) { g.fillStyle = 'rgba(110,140,70,0.35)'; g.beginPath(); g.arc(x + rng() * C, y + C - 3, 3 + rng() * 3, 0, Math.PI * 2); g.fill(); }
    }
    // 遗迹基座：圆形石台 + 符文圈（占领范围的四个邻格画淡框）
    for (const k of relics) {
      const gx = k % GW, gy = Math.floor(k / GW), x = cx(gx), y = cx(gy);
      g.strokeStyle = 'rgba(255,210,122,0.10)'; g.lineWidth = 1; g.setLineDash([2, 3]);
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || wallSet.has(ny * GW + nx)) continue;
        g.strokeRect(nx * C + 3, ny * C + 3, C - 6, C - 6);
      }
      g.setLineDash([]);
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.beginPath(); g.ellipse(x + 2, y + 4, C * 0.48, C * 0.4, 0, 0, Math.PI * 2); g.fill();
      const disc = g.createRadialGradient(x - 3, y - 3, 2, x, y, C * 0.48);
      disc.addColorStop(0, '#6b6152'); disc.addColorStop(1, '#2e2920');
      g.fillStyle = disc; g.beginPath(); g.arc(x, y, C * 0.46, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,210,122,0.25)'; g.lineWidth = 1;
      for (let s = 0; s < 8; s++) {
        const a = (s / 8) * Math.PI * 2;
        g.beginPath(); g.moveTo(x + Math.cos(a) * C * 0.3, y + Math.sin(a) * C * 0.3); g.lineTo(x + Math.cos(a) * C * 0.42, y + Math.sin(a) * C * 0.42); g.stroke();
      }
    }
    g.strokeStyle = 'rgba(232,184,74,0.42)'; g.lineWidth = 1.5;
    g.strokeRect(-3, -3, W + 6, H + 6);
    g.strokeStyle = 'rgba(232,184,74,0.12)'; g.lineWidth = 1;
    g.strokeRect(-8, -8, W + 16, H + 16);
    vignette(g, W, H, 0.4);
  }

  // 帧里的视野是十六进制压缩串，解开后缓存
  const visCache = new Map();
  const unpack = (s) => {
    let v = visCache.get(s);
    if (v) return v;
    v = new Uint8Array(N);
    for (let j = 0; j < s.length; j++) { const n = parseInt(s[j], 16); for (let b = 0; b < 4; b++) if (n & (1 << b)) v[j * 4 + b] = 1; }
    if (visCache.size > 400) visCache.clear();
    visCache.set(s, v);
    return v;
  };

  // 迷雾层：小画布逐格涂黑，放大时平滑出柔和的边
  const fogCanvas = document.createElement('canvas');
  fogCanvas.width = GW; fogCanvas.height = GH;
  const fogCtx = fogCanvas.getContext('2d');
  const fogImg = fogCtx.createImageData(GW, GH);
  let fogKey = '';
  function paintFog(f) {
    if (fogMode === 'off' || !f.v) return false;
    const key = `${fogMode}|${f.v[0]}|${f.v[1]}`;
    if (key === fogKey) return true;
    fogKey = key;
    const v0 = unpack(f.v[0]), v1 = unpack(f.v[1]);
    for (let k = 0; k < N; k++) {
      let a;
      if (fogMode === 'both') a = v0[k] || v1[k] ? 0 : 170;
      else a = (fogMode === 0 ? v0 : v1)[k] ? 0 : 200;
      fogImg.data[k * 4] = 6; fogImg.data[k * 4 + 1] = 7; fogImg.data[k * 4 + 2] = 12; fogImg.data[k * 4 + 3] = a;
    }
    fogCtx.putImageData(fogImg, 0, 0);
    return true;
  }

  // 迷雾质感：一张可平铺的云雾噪声，按迷雾形状裁剪后缓慢飘动
  const mistTex = (() => {
    const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), img = g.createImageData(S, S);
    const R = 16, grid = Array.from({ length: R * R }, () => Math.random());
    const at = (x, y) => grid[((y % R + R) % R) * R + ((x % R + R) % R)];
    const sm = (t) => t * t * (3 - 2 * t);
    const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
      return lerp(lerp(at(xi, yi), at(xi + 1, yi), xf), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), xf), yf); };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let v = 0, amp = 0.55, fr = R / S;
      for (let o = 0; o < 4; o++) { v += amp * vn(x * fr * 2 ** o, y * fr * 2 ** o); amp *= 0.5; }
      const i = (y * S + x) * 4, a = Math.max(0, Math.min(1, (v - 0.35) * 1.8));
      img.data[i] = 150; img.data[i + 1] = 165; img.data[i + 2] = 190; img.data[i + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  })();
  const mist = document.createElement('canvas'); mist.width = W; mist.height = H;
  const mctx = mist.getContext('2d');
  let mistPat = null;
  function drawMist(ctx, time) {
    if (gfx().level === 'low') return;
    mctx.globalCompositeOperation = 'source-over';
    mctx.clearRect(0, 0, W, H);
    mistPat = mistPat || mctx.createPattern(mistTex, 'repeat');
    for (const [sp, sc, al] of [[9, 3.2, 0.6], [-5, 2.1, 0.45]]) {
      mctx.save(); mctx.globalAlpha = al;
      mctx.translate((time * sp) % (128 * sc) - 128 * sc, (time * sp * 0.4) % (128 * sc) - 128 * sc); mctx.scale(sc, sc);
      mctx.fillStyle = mistPat; mctx.fillRect(0, 0, W / sc + 256, H / sc + 256);
      mctx.restore();
    }
    // 只留在迷雾里
    mctx.globalCompositeOperation = 'destination-in';
    mctx.imageSmoothingEnabled = true;
    mctx.drawImage(fogCanvas, 0, 0, W, H);
    ctx.save(); ctx.globalAlpha = 0.55; ctx.drawImage(mist, 0, 0, W, H); ctx.restore();
  }

  const byId = (f) => { const m = new Map(); for (const u of f.u) m.set(u[0], u); return m; };
  const facing = new Map();

  function drawRelic(ctx, k, owner, time, pulse) {
    const x = cx(k % GW), y = cx(Math.floor(k / GW));
    const c = owner >= 0 ? col[owner] : RUNE;
    const lit = owner >= 0;
    drawGlow(ctx, x, y, C * (lit ? 1.3 : 0.8), c, lit ? 0.32 + 0.08 * Math.sin(time * 3 + k) : 0.12);
    // 基座法阵：缓慢旋转的虚线圈；被占领时升起一道光柱，三颗符文光点绕行
    ctx.save(); ctx.translate(x, y + C * 0.18);
    ctx.scale(1, 0.42); ctx.rotate(time * (lit ? 0.8 : 0.25) + k);
    ctx.setLineDash([3, 4]); ctx.strokeStyle = withAlpha(c, lit ? 0.6 : 0.25); ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, C * 0.42, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]); ctx.restore();
    if (lit) {
      const beam = ctx.createLinearGradient(0, y - C * 2.4, 0, y);
      beam.addColorStop(0, withAlpha(c, 0)); beam.addColorStop(0.7, withAlpha(c, 0.16 + 0.05 * Math.sin(time * 4 + k))); beam.addColorStop(1, withAlpha('#ffffff', 0.3));
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = beam;
      ctx.beginPath(); ctx.moveTo(x - C * 0.2, y); ctx.lineTo(x - C * 0.08, y - C * 2.4); ctx.lineTo(x + C * 0.08, y - C * 2.4); ctx.lineTo(x + C * 0.2, y); ctx.closePath(); ctx.fill();
      for (let m = 0; m < 3; m++) {
        const ang = time * 1.6 + (m / 3) * Math.PI * 2 + k;
        const mx = x + Math.cos(ang) * C * 0.38, my = y - 3 + Math.sin(ang) * C * 0.16;
        ctx.fillStyle = withAlpha(shade(c, 0.6), Math.sin(ang) > 0 ? 0.95 : 0.45);
        ctx.beginPath(); ctx.arc(mx, my, 1.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    // 漂浮的方尖碑
    const bob = Math.sin(time * 2 + k * 1.7) * 2;
    ctx.save(); ctx.translate(x, y - 3 + bob);
    const body = ctx.createLinearGradient(-6, -12, 6, 8);
    body.addColorStop(0, lit ? shade(c, 0.5) : '#a89878'); body.addColorStop(1, lit ? shade(c, -0.45) : '#4a4232');
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.moveTo(0, -C * 0.42); ctx.lineTo(C * 0.18, -C * 0.1); ctx.lineTo(C * 0.12, C * 0.22); ctx.lineTo(-C * 0.12, C * 0.22); ctx.lineTo(-C * 0.18, -C * 0.1); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = lit ? withAlpha('#ffffff', 0.5) : 'rgba(255,230,180,0.25)'; ctx.lineWidth = 1; ctx.stroke();
    // 符文
    ctx.fillStyle = lit ? '#ffffff' : withAlpha(RUNE, 0.5);
    ctx.globalAlpha = lit ? 0.7 + 0.3 * Math.sin(time * 5 + k) : 0.6;
    ctx.fillRect(-1, -C * 0.22, 2, C * 0.22); ctx.fillRect(-C * 0.07, -C * 0.12, C * 0.14, 2);
    ctx.globalAlpha = 1;
    ctx.restore();
    if (pulse) {
      ctx.strokeStyle = withAlpha(c, 0.6 * pulse); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, C * (0.5 + (1 - pulse) * 0.8), 0, Math.PI * 2); ctx.stroke();
    }
  }

  function drawCamp(ctx, o, time) {
    const [bx, by] = bases[o], x = cx(bx), y = cx(by), c = col[o];
    drawGlow(ctx, x, y, C * 1.8, c, 0.3);
    ctx.strokeStyle = withAlpha(c, 0.7); ctx.lineWidth = 2;
    ctx.strokeRect(bx * C + 2, by * C + 2, C - 4, C - 4);
    // 篝火
    const fl = 0.75 + 0.25 * Math.sin(time * 11 + o * 3);
    drawGlow(ctx, x, y, C * 0.7 * fl, '#ffb347', 0.7);
    ctx.fillStyle = '#ffe2a0';
    ctx.beginPath(); ctx.moveTo(x, y - C * 0.28 * fl); ctx.quadraticCurveTo(x + C * 0.14, y, x, y + C * 0.12); ctx.quadraticCurveTo(x - C * 0.14, y, x, y - C * 0.28 * fl); ctx.fill();
    // 旗帜
    ctx.strokeStyle = '#d8c8a8'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x + C * 0.32, y + C * 0.3); ctx.lineTo(x + C * 0.32, y - C * 0.45); ctx.stroke();
    const wave = Math.sin(time * 4 + o) * 2;
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.moveTo(x + C * 0.32, y - C * 0.45); ctx.lineTo(x + C * 0.32 + 11, y - C * 0.38 + wave); ctx.lineTo(x + C * 0.32, y - C * 0.28); ctx.closePath(); ctx.fill();
  }

  function drawScout(ctx, px, py, ang, c, hp, moving, time, ghost) {
    ctx.save();
    if (ghost) ctx.globalAlpha = 0.28;
    drawGlow(ctx, px, py, C * 0.7, c, 0.3);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(px + 1, py + C * 0.3, C * 0.26, C * 0.1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.translate(px, py);
    const step = moving ? Math.sin(time * 18) * 1.5 : 0;
    // 斗篷
    ctx.rotate(ang);
    ctx.fillStyle = shade(c, -0.45);
    ctx.beginPath(); ctx.moveTo(C * 0.08, -C * 0.3); ctx.lineTo(-C * 0.32, -C * 0.22 - step); ctx.lineTo(-C * 0.32, C * 0.22 + step); ctx.lineTo(C * 0.08, C * 0.3); ctx.closePath(); ctx.fill();
    // 身体
    const body = ctx.createRadialGradient(-2, -3, 1, 0, 0, C * 0.26);
    body.addColorStop(0, shade(c, 0.5)); body.addColorStop(1, shade(c, -0.15));
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(0, 0, C * 0.22, 0, Math.PI * 2); ctx.fill();
    // 长矛
    ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-C * 0.1, C * 0.2); ctx.lineTo(C * 0.42, C * 0.2); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(C * 0.5, C * 0.2); ctx.lineTo(C * 0.4, C * 0.15); ctx.lineTo(C * 0.4, C * 0.25); ctx.closePath(); ctx.fill();
    // 兜帽和眼睛
    ctx.fillStyle = '#121014';
    ctx.beginPath(); ctx.arc(C * 0.06, 0, C * 0.11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(c, 0.7);
    ctx.fillRect(C * 0.1, -2.5, 2, 1.5); ctx.fillRect(C * 0.1, 1, 2, 1.5);
    ctx.rotate(-ang);
    // 血量小格
    for (let h = 0; h < HP; h++) {
      ctx.fillStyle = h < hp ? (hp === 1 ? '#ff6b5e' : '#9df59a') : 'rgba(0,0,0,0.55)';
      ctx.fillRect(-HP * 3.5 + h * 7, -C * 0.5, 6, 3);
    }
    ctx.restore();
  }

  const pulses = new Map(); // 遗迹易主后的光环 relic -> 起始时间

  function draw(ctx, v) {
    const { i, a, f0, f1, time } = v;
    ctx.drawImage(bg, bounds.x, bounds.y, bounds.w, bounds.h);
    const view = fogMode === 0 || fogMode === 1 ? fogMode : -1;
    const visV = view >= 0 && f0.v ? unpack(f0.v[view]) : null;
    relics.forEach((k, r) => {
      const t0 = pulses.get(r);
      const p = t0 != null ? Math.max(0, 1 - (time - t0) / 0.8) : 0;
      if (t0 != null && !p) pulses.delete(r);
      drawRelic(ctx, k, f0.r[r], time, p);
    });
    drawCamp(ctx, 0, time); drawCamp(ctx, 1, time);
    const next = f1 ? byId(f1) : null;
    for (const u of f0.u) {
      const [id, o, x0, y0, hp, dead] = u;
      if (dead) continue;
      const n = next?.get(id);
      const respawned = n && !n[5] && (Math.abs(n[2] - x0) + Math.abs(n[3] - y0) > 1);
      const x1 = n && !n[5] && !respawned ? n[2] : x0, y1 = n && !n[5] && !respawned ? n[3] : y0;
      const px = cx(lerp(x0, x1, a)), py = cx(lerp(y0, y1, a));
      const moving = x1 !== x0 || y1 !== y0;
      const ang = moving ? Math.atan2(y1 - y0, x1 - x0) : (facing.get(id) ?? (o ? Math.PI : 0));
      facing.set(id, ang);
      // 只看一方视角时，看不见的敌人不画（锁定视角时连影子都不留）
      const hidden = visV && o !== view && !visV[y0 * GW + x0];
      if (hidden && locked) continue;
      drawScout(ctx, px, py, ang, col[o], hp, moving, time, hidden);
    }
    if (paintFog(f0)) {
      ctx.save();
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(fogCanvas, 0, 0, W, H);
      ctx.restore();
      drawMist(ctx, time);
    }
    // 照明弹：天空泛白
    for (let o = 0; o < 2; o++) if (f0.fl?.[o] > 0) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = withAlpha(col[o], 0.05 + 0.03 * Math.sin(time * 9));
      ctx.fillRect(0, 0, W, H); ctx.restore();
    }
    if (!locked) {
      ctx.save();
      ctx.font = '700 12px system-ui'; ctx.textAlign = 'right';
      ctx.fillStyle = withAlpha('#ffffff', 0.6);
      ctx.fillText(`${FOG_LABEL[fogMode]}${view >= 0 ? `（${name(view)}）` : ''} · V 切换`, W - 6, H - 8);
      ctx.restore();
    }
  }

  function onEvent(ev, fx) {
    const x = ev.x != null ? cx(ev.x) : W / 2, y = ev.y != null ? cx(ev.y) : H / 2;
    if (ev.type === 'hit') {
      fx.burst(x, y, { n: 10, color: '#fff3c4', speed: [40, 160], life: [0.15, 0.4], kind: 'spark', size: [1, 2.5] });
      fx.ring(x, y, col[ev.who], { r0: 3, r1: C * 0.6, life: 0.25, width: 2 });
      return null;
    }
    if (ev.type === 'kill') {
      fx.explosion(x, y, col[1 - ev.who], 0.55);
      fx.text(x, y - C * 0.6, '击倒', '#ffffff', { size: 14 });
      fx.shake(4);
      return null;
    }
    if (ev.type === 'respawn') { fx.ring(x, y, col[ev.who], { r0: 4, r1: C, life: 0.5, width: 2 }); return null; }
    if (ev.type === 'capture') {
      pulses.set(ev.relic, performance.now() / 1000);
      fx.ring(x, y, col[ev.who], { r0: 6, r1: C * 1.7, life: 0.6, width: 3 });
      fx.burst(x, y, { n: 18, color: col[ev.who], speed: [30, 140], life: [0.3, 0.8], kind: 'ember', size: [1.5, 3] });
      fx.text(x, y - C * 0.8, ev.prev >= 0 ? '夺取' : '占领', shade(col[ev.who], 0.5), { size: 14 });
      return null;
    }
    if (ev.type === 'flare') {
      fx.flash('#fff6d8', 0.22, 0.6);
      return { banner: `${name(ev.who)} 发射照明弹`, color: col[ev.who] };
    }
    return null;
  }

  function describe(ev) {
    if (ev.type === 'kill') return { text: `${name(ev.who)} 击倒一名斥候`, color: col[ev.who] };
    if (ev.type === 'capture') return { text: `${name(ev.who)} ${ev.prev >= 0 ? `从 ${name(ev.prev)} 手里夺下` : '占领'}一座遗迹`, color: shade(col[ev.who], 0.3) };
    if (ev.type === 'flare') return { text: `${name(ev.who)} 发射照明弹，全图暴露`, color: '#fff6d8' };
    return null;
  }

  function hud(f) {
    const own = [0, 0], alive = [0, 0];
    for (const o of f.r) if (o >= 0) own[o]++;
    for (const u of f.u) if (!u[5]) alive[u[1]]++;
    const sum = Math.max(1, f.s[0] + f.s[1]);
    return {
      players: [0, 1].map((k) => ({ bar: f.s[k] / sum, text: `${own[k]} 座遗迹 · ${alive[k]} 人在场${f.fl?.[k] > 0 ? ' · 照明中' : ''}`, dead: false })),
      center: `${f.s[0]} : ${f.s[1]}`,
    };
  }

  function markers(events) {
    return events.filter((e) => e.type === 'capture' || e.type === 'kill' || e.type === 'flare')
      .map((e) => ({ t: e.t, color: e.type === 'flare' ? '#fff6d8' : col[e.who] }));
  }

  function reasonText(r) {
    if (r.reason === 'timeout') return '300 回合结束，按遗迹得分判定';
    return '得分相同';
  }

  // 观战时 V 切换迷雾；人类上场时由操作器锁定为自己的视角
  function onKey(code) {
    if (code !== 'KeyV' || locked) return false;
    fogMode = FOG_MODES[(FOG_MODES.indexOf(fogMode) + 1) % FOG_MODES.length];
    fogKey = '';
    return true;
  }
  function setFog(side) { fogMode = side; locked = side === 0 || side === 1; fogKey = ''; }

  return { bounds, background: '#0b0a09', draw, onEvent, describe, hud, markers, reasonText, onKey, setFog };
}
