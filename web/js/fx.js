// 特效系统：粒子、冲击环、浮动文字、镜头震动、闪屏，以及发光贴图缓存。
// 粒子数量和镜头震动跟随画面设置（gfx.js）：低画质少粒子，关掉震动就不抖。
import { cur as gfx } from './gfx.js';

const glowCache = new Map();
export function glowSprite(color, radius = 64) {
  const key = `${color}|${radius}`;
  let c = glowCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = radius * 2;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(radius, radius, 0, radius, radius, radius);
  grad.addColorStop(0, withAlpha(color, 1));
  grad.addColorStop(0.18, withAlpha(color, 0.75));
  grad.addColorStop(0.45, withAlpha(color, 0.22));
  grad.addColorStop(1, withAlpha(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, radius * 2, radius * 2);
  glowCache.set(key, c);
  return c;
}

export function drawGlow(ctx, x, y, r, color, alpha = 1) {
  if (r <= 0 || alpha <= 0) return;
  const s = glowSprite(color);
  const prevA = ctx.globalAlpha, prevC = ctx.globalCompositeOperation;
  ctx.globalAlpha = prevA * alpha;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(s, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = prevA;
  ctx.globalCompositeOperation = prevC;
}

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function withAlpha(color, a) {
  if (color.startsWith('rgb')) return color.replace(/rgba?\(([^)]+)\)/, (_, inner) => `rgba(${inner.split(',').slice(0, 3).join(',')},${a})`);
  const [r, g, b] = hexToRgb(color);
  return `rgba(${r},${g},${b},${a})`;
}
export function shade(color, f) {
  const [r, g, b] = hexToRgb(color);
  const m = (v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

const rand = (a, b) => a + Math.random() * (b - a);

export class Fx {
  constructor() {
    this.parts = [];
    this.rings = [];
    this.texts = [];
    this.shakeAmt = 0;
    this.flashes = [];
  }
  clear() {
    this.parts.length = 0; this.rings.length = 0; this.texts.length = 0; this.flashes.length = 0; this.shakeAmt = 0;
  }
  shake(a) { if (!gfx().shake) return; this.shakeAmt = Math.min(26, Math.max(this.shakeAmt, a)); }
  flash(color, alpha = 0.35, dur = 0.25) { this.flashes.push({ color, alpha, life: dur, max: dur }); }
  ring(x, y, color, { r0 = 4, r1 = 60, life = 0.45, width = 3 } = {}) { this.rings.push({ x, y, color, r0, r1, life, max: life, width }); }
  text(x, y, str, color, { size = 18, life = 0.9, vy = -40 } = {}) { this.texts.push({ x, y, str, color, size, life, max: life, vy }); }

  // kind: spark（拖尾亮线）、ember（发光点）、smoke（烟）、debris（碎块）
  burst(x, y, { n: n0 = 16, color = '#fff', speed = [60, 260], life = [0.3, 0.8], size = [1.5, 3.5], kind = 'spark', angle = null, spread = Math.PI * 2, drag = 3, gravity = 0 } = {}) {
    const n = Math.max(1, Math.round(n0 * gfx().particles));
    for (let i = 0; i < n; i++) {
      const a = angle === null ? Math.random() * Math.PI * 2 : angle + (Math.random() - 0.5) * spread;
      const sp = rand(speed[0], speed[1]);
      const l = rand(life[0], life[1]);
      this.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: l, max: l, size: rand(size[0], size[1]), color, kind, drag, gravity, rot: Math.random() * 6, vr: rand(-8, 8) });
    }
  }
  explosion(x, y, color, scale = 1) {
    this.burst(x, y, { n: Math.round(26 * scale), color: '#fff3c4', speed: [80 * scale, 380 * scale], life: [0.25, 0.6], kind: 'spark', size: [1.5, 3] });
    this.burst(x, y, { n: Math.round(22 * scale), color, speed: [40, 260 * scale], life: [0.4, 1.0], kind: 'ember', size: [2, 5] });
    this.burst(x, y, { n: Math.round(14 * scale), color: '#ff9a3c', speed: [20, 120 * scale], life: [0.3, 0.7], kind: 'ember', size: [5, 10], drag: 4 });
    this.burst(x, y, { n: Math.round(10 * scale), color: '#3a3f52', speed: [10, 70 * scale], life: [0.8, 1.6], kind: 'smoke', size: [10 * scale, 22 * scale], drag: 1.5, gravity: -18 });
    this.burst(x, y, { n: Math.round(10 * scale), color: '#2b3142', speed: [120, 320 * scale], life: [0.5, 1.1], kind: 'debris', size: [3, 6], drag: 2.2 });
    this.ring(x, y, '#ffffff', { r0: 6, r1: 90 * scale, life: 0.35, width: 4 });
    this.ring(x, y, color, { r0: 10, r1: 140 * scale, life: 0.6, width: 2 });
  }

  update(dt) {
    if (dt <= 0) return;
    for (const p of this.parts) {
      p.life -= dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    this.parts = this.parts.filter((p) => p.life > 0);
    if (this.parts.length > 1800) this.parts.splice(0, this.parts.length - 1800);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const t of this.texts) { t.life -= dt; t.y += t.vy * dt; t.vy *= Math.exp(-2 * dt); }
    this.texts = this.texts.filter((t) => t.life > 0);
    for (const f of this.flashes) f.life -= dt;
    this.flashes = this.flashes.filter((f) => f.life > 0);
    this.shakeAmt *= Math.exp(-9 * dt);
    if (this.shakeAmt < 0.1) this.shakeAmt = 0;
  }

  shakeOffset() {
    if (!this.shakeAmt) return [0, 0];
    return [(Math.random() - 0.5) * 2 * this.shakeAmt, (Math.random() - 0.5) * 2 * this.shakeAmt];
  }

  draw(ctx) {
    ctx.save();
    for (const p of this.parts) {
      const t = p.life / p.max;
      if (p.kind === 'smoke') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.35 * t;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - t * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'debris') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = Math.min(1, t * 2);
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
        ctx.restore();
      } else if (p.kind === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = t;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        ctx.stroke();
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        drawGlow(ctx, p.x, p.y, p.size * 3 * (0.5 + t * 0.5), p.color, t);
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      const t = 1 - r.life / r.max;
      const e = 1 - (1 - t) * (1 - t);
      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - t) + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * e, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    for (const t of this.texts) {
      const a = Math.min(1, (t.life / t.max) * 2.2);
      ctx.globalAlpha = a;
      ctx.font = `700 ${t.size}px Rajdhani, "Microsoft YaHei UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(t.str, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, t.x, t.y);
    }
    ctx.restore();
  }

  // 闪屏在屏幕坐标里画
  drawScreen(ctx, w, h) {
    for (const f of this.flashes) {
      ctx.globalAlpha = f.alpha * (f.life / f.max);
      ctx.fillStyle = f.color;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.globalAlpha = 1;
  }
}

// 圆角矩形路径
export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export const lerp = (a, b, t) => a + (b - a) * t;
export function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// 暗角
export function vignette(ctx, w, h, strength = 0.55) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

// 确定性随机数（mulberry32），给背景星点、星球纹理这类需要每次一样的装饰用
export function makeStarRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
