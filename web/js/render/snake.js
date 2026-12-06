import { paintGround, seedOf } from './terrain.js';
import { drawGlow, lerp, shade, withAlpha, vignette } from '../fx.js';

const C = 40, PAD = 18;
const FOG = '#a46cff';

export default function snakeRenderer(replay) {
  const { gw, gh } = replay.header;
  const W = gw * C, H = gh * C;
  const ps = replay.players;
  const col = ps.map((p) => p.color);
  const name = (i) => ps[i]?.name || `P${i + 1}`;
  const bounds = { x: -PAD, y: -PAD, w: W + PAD * 2, h: H + PAD * 2 };
  const cx = (v) => v * C + C / 2;

  // 背景：暖黑棋盘 + 细网格 + 金色边框
  const SCALE = 2;
  const bg = document.createElement('canvas');
  bg.width = bounds.w * SCALE; bg.height = bounds.h * SCALE;
  {
    const g = bg.getContext('2d');
    g.scale(SCALE, SCALE); g.translate(PAD, PAD);
    g.fillStyle = '#07080b'; g.fillRect(-PAD, -PAD, bounds.w, bounds.h);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      g.fillStyle = (x + y) % 2 ? '#111218' : '#0d0e13';
      g.fillRect(x * C, y * C, C, C);
    }
    const glow = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.7);
    glow.addColorStop(0, 'rgba(232,184,74,0.05)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    paintGround(g, W, H, 'snake', seedOf(replay));
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let y = 1; y < gh; y++) for (let x = 1; x < gw; x++) g.fillRect(x * C - 1, y * C - 1, 2, 2);
    g.strokeStyle = 'rgba(232,184,74,0.45)'; g.lineWidth = 1.5;
    g.strokeRect(-3, -3, W + 6, H + 6);
    g.strokeStyle = 'rgba(232,184,74,0.12)'; g.lineWidth = 1;
    g.strokeRect(-8, -8, W + 16, H + 16);
    vignette(g, W, H, 0.35);
  }

  // 毒雾斜纹贴图
  const stripe = document.createElement('canvas');
  stripe.width = stripe.height = 24;
  {
    const g = stripe.getContext('2d');
    g.strokeStyle = withAlpha(FOG, 0.22); g.lineWidth = 5;
    g.beginPath(); g.moveTo(-6, 30); g.lineTo(30, -6); g.moveTo(-18, 18); g.lineTo(18, -18); g.moveTo(6, 42); g.lineTo(42, 6); g.stroke();
  }
  let stripePattern = null;

  const bodyOf = (s) => {
    const pts = [];
    for (let k = 2; k + 1 < s.length; k += 2) pts.push([s[k], s[k + 1]]);
    return pts;
  };

  function drawFog(ctx, z, time) {
    if (z <= 0) return;
    const inset = z * C;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.rect(inset, inset, W - inset * 2, H - inset * 2);
    ctx.clip('evenodd');
    ctx.fillStyle = withAlpha(FOG, 0.13);
    ctx.fillRect(0, 0, W, H);
    if (!stripePattern) stripePattern = ctx.createPattern(stripe, 'repeat');
    ctx.translate((time * 14) % 24, 0);
    ctx.fillStyle = stripePattern;
    ctx.fillRect(-24, 0, W + 48, H);
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = withAlpha(FOG, 0.7); ctx.lineWidth = 2;
    ctx.shadowColor = FOG; ctx.shadowBlur = 14;
    ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    ctx.restore();
  }

  function drawSnake(ctx, k, pts, alive, alpha, time) {
    if (!pts.length) return;
    const c = col[k];
    const n = pts.length;
    const wHead = C * 0.7, wTail = C * 0.34;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 外发光
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = withAlpha(c, alive ? 0.18 : 0.06);
    ctx.lineWidth = wHead + 12;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    // 身体：从尾到头逐段画，越往尾越细
    const base = alive ? c : '#5c5f68';
    for (let i = n - 1; i > 0; i--) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i - 1];
      const t = n > 2 ? (i - 1) / (n - 2) : 0;
      ctx.strokeStyle = shade(base, -0.25 - t * 0.25);
      ctx.lineWidth = lerp(wHead, wTail, t);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
    // 背脊高光
    for (let i = n - 1; i > 0; i--) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i - 1];
      const t = n > 2 ? (i - 1) / (n - 2) : 0;
      ctx.strokeStyle = withAlpha(shade(base, 0.35), 0.85 - t * 0.4);
      ctx.lineWidth = lerp(wHead, wTail, t) * 0.38;
      ctx.beginPath(); ctx.moveTo(x0 - 2, y0 - 2); ctx.lineTo(x1 - 2, y1 - 2); ctx.stroke();
    }
    // 鳞片节点
    ctx.fillStyle = withAlpha('#000000', 0.22);
    for (let i = 2; i < n - 1; i += 2) {
      const t = (i - 1) / Math.max(1, n - 2);
      ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], lerp(wHead, wTail, t) * 0.16, 0, Math.PI * 2); ctx.fill();
    }
    // 头
    const [hx, hy] = pts[0];
    let ang = 0;
    for (let i = 1; i < n; i++) {
      const dx = hx - pts[i][0], dy = hy - pts[i][1];
      if (Math.abs(dx) + Math.abs(dy) > 0.5) { ang = Math.atan2(dy, dx); break; }
      if (i === n - 1) ang = k === 0 ? 0 : Math.PI;
    }
    if (alive) drawGlow(ctx, hx, hy, C * 1.3, c, 0.45 + 0.1 * Math.sin(time * 6));
    ctx.translate(hx, hy); ctx.rotate(ang);
    const hg = ctx.createRadialGradient(-4, -5, 2, 0, 0, wHead * 0.62);
    hg.addColorStop(0, shade(base, 0.4)); hg.addColorStop(1, shade(base, -0.3));
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.ellipse(2, 0, wHead * 0.62, wHead * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    // 吐信子：每隔一会儿伸出来一下
    const flick = alive ? Math.max(0, Math.sin(time * 5 + k * 2.1)) ** 6 : 0;
    if (flick > 0.05) {
      const L = wHead * 0.62 + 4 + flick * 10;
      ctx.strokeStyle = '#ff4d6d'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(wHead * 0.55, 0); ctx.lineTo(L, 0); ctx.lineTo(L + 4, -3); ctx.moveTo(L, 0); ctx.lineTo(L + 4, 3); ctx.stroke();
    }
    // 头顶菱纹
    ctx.fillStyle = withAlpha(shade(base, 0.6), 0.55);
    ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-1, -3.5); ctx.lineTo(4, 0); ctx.lineTo(-1, 3.5); ctx.closePath(); ctx.fill();
    // 眼睛
    for (const sy of [-1, 1]) {
      ctx.fillStyle = '#f7f3ea';
      ctx.beginPath(); ctx.arc(7, sy * 7, 4.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = alive ? '#111' : '#666';
      if (alive) { ctx.beginPath(); ctx.arc(8.6, sy * 7, 2.3, 0, Math.PI * 2); ctx.fill(); }
      else {
        ctx.strokeStyle = '#222'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(5, sy * 7 - 3); ctx.lineTo(10, sy * 7 + 3); ctx.moveTo(10, sy * 7 - 3); ctx.lineTo(5, sy * 7 + 3); ctx.stroke();
      }
    }
    if (alive && Math.sin(time * 3 + k) > 0.6) {
      ctx.strokeStyle = '#ff5d6c'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(wHead * 0.6, 0); ctx.lineTo(wHead * 0.6 + 8, 0); ctx.lineTo(wHead * 0.6 + 12, -3); ctx.moveTo(wHead * 0.6 + 8, 0); ctx.lineTo(wHead * 0.6 + 12, 3); ctx.stroke();
    }
    ctx.restore();
  }

  function draw(ctx, v) {
    const { a, f0, f1, time } = v;
    ctx.drawImage(bg, bounds.x, bounds.y, bounds.w, bounds.h);
    const z0 = f0.z, z1 = f1 ? f1.z : z0;
    drawFog(ctx, z1 > z0 ? lerp(z0, z1, Math.min(1, a * 1.6)) : z0, time);
    // 食物
    for (let k = 0; k + 1 < f0.f.length; k += 2) {
      const x = cx(f0.f[k]), y = cx(f0.f[k + 1]);
      const pulse = 1 + 0.08 * Math.sin(time * 5 + k);
      drawGlow(ctx, x, y, C * 0.9 * pulse, '#f4cf75', 0.55);
      const g = ctx.createRadialGradient(x - 3, y - 4, 1, x, y, C * 0.26 * pulse);
      g.addColorStop(0, '#fff6d8'); g.addColorStop(0.5, '#f4cf75'); g.addColorStop(1, '#b9802a');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, C * 0.24 * pulse, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6fbf73';
      ctx.beginPath(); ctx.ellipse(x + 3, y - C * 0.26, 4, 2.2, -0.6, 0, Math.PI * 2); ctx.fill();
    }
    // 蛇
    for (let k = 0; k < f0.s.length; k++) {
      const s0 = f0.s[k], s1 = f1 ? f1.s[k] : s0;
      const p0 = bodyOf(s0), p1 = bodyOf(s1);
      if (!p0.length) continue;
      const alive = !!s0[0];
      let pts;
      if (alive && s1[0] !== undefined) {
        const h0 = p0[0], h1 = p1[0] || h0, t0 = p0[p0.length - 1], t1 = p1[p1.length - 1] || t0;
        pts = [[cx(lerp(h0[0], h1[0], a)), cx(lerp(h0[1], h1[1], a))]];
        for (let i = 0; i < p0.length - 1; i++) pts.push([cx(p0[i][0]), cx(p0[i][1])]);
        pts.push([cx(lerp(t0[0], t1[0], a)), cx(lerp(t0[1], t1[1], a))]);
        if (!s1[0]) pts[0] = [cx(lerp(h0[0], h1[0], Math.min(a * 2, 1))), cx(lerp(h0[1], h1[1], Math.min(a * 2, 1)))];
      } else pts = p0.map(([x, y]) => [cx(x), cx(y)]);
      drawSnake(ctx, k, pts, alive, alive ? 1 : 0.75, time);
    }
  }

  function onEvent(ev, fx) {
    if (ev.type === 'eat') {
      const x = cx(ev.x), y = cx(ev.y);
      fx.ring(x, y, col[ev.who], { r0: 6, r1: 36, life: 0.4, width: 2.5 });
      fx.burst(x, y, { n: 14, color: '#f4cf75', speed: [40, 180], life: [0.25, 0.6], kind: 'ember', size: [1.5, 3.5] });
      fx.text(x, y - 18, '+1', shade(col[ev.who], 0.5), { size: 14 });
      return null;
    }
    if (ev.type === 'death') {
      const x = cx(Math.max(-0.5, Math.min(gw - 0.5, ev.x))), y = cx(Math.max(-0.5, Math.min(gh - 0.5, ev.y)));
      fx.explosion(x, y, col[ev.who], 1.2);
      fx.burst(x, y, { n: 36, color: col[ev.who], speed: [60, 320], life: [0.4, 1.1], kind: 'debris', size: [2, 5], drag: 1.8 });
      fx.flash(col[ev.who], 0.22, 0.3);
      fx.shake(14);
      return { banner: ev.cause.startsWith('正面') ? '正面相撞！' : '出局！', color: col[ev.who] };
    }
    if (ev.type === 'hazard') {
      fx.flash(FOG, 0.18, 0.45);
      fx.shake(5);
      return { banner: '毒雾收缩', color: FOG };
    }
    return null;
  }

  function describe(ev) {
    if (ev.type === 'death') return { text: `${name(ev.who)} ${ev.cause}`, color: col[ev.who] };
    if (ev.type === 'eat' && ev.len % 5 === 0) return { text: `${name(ev.who)} 长到 ${ev.len} 节`, color: col[ev.who] };
    if (ev.type === 'hazard') return { text: `毒雾收缩到第 ${ev.inset} 圈`, color: FOG };
    return null;
  }

  function hud(f) {
    const lens = f.s.map((s) => (s.length - 2) / 2);
    return {
      players: [0, 1].map((k) => ({ bar: f.s[k][1] / 100, text: `长度 ${lens[k]} · 血 ${f.s[k][1]}`, dead: !f.s[k][0] })),
      center: `${lens[0]} : ${lens[1]}`,
    };
  }

  function markers(events) {
    return events.filter((e) => e.type === 'death' || e.type === 'hazard').map((e) => ({ t: e.t, color: e.type === 'death' ? '#ffffff' : FOG }));
  }

  function reasonText(r) {
    if (r.reason === 'ko') return '对手出局';
    if (r.reason === 'timeout') return '500 回合到时，比长度';
    return '同归于尽';
  }

  return { bounds, background: '#07080b', draw, onEvent, describe, hud, markers, reasonText };
}
