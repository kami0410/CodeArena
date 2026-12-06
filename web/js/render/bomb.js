import { paintGround, seedOf } from './terrain.js';
import { drawGlow, roundRect, lerp, shade, withAlpha, vignette } from '../fx.js';

const C = 48, PAD = 14;
const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];

export default function bombRenderer(replay) {
  const { gw, gh, fuse: FUSE } = replay.header;
  const W = gw * C, H = gh * C;
  const ps = replay.players;
  const col = ps.map((p) => p.color);
  const name = (i) => ps[i]?.name || `P${i + 1}`;
  const bounds = { x: -PAD, y: -PAD, w: W + PAD * 2, h: H + PAD * 2 };
  const g0 = replay.frames[0].g;
  const solid0 = (x, y) => g0[y * gw + x] === '1';
  const closeTime = new Map();
  let sdStarted = false;

  // 背景：地板 + 原始石柱
  const SCALE = 2;
  const bg = document.createElement('canvas');
  bg.width = bounds.w * SCALE; bg.height = bounds.h * SCALE;
  {
    const g = bg.getContext('2d');
    g.scale(SCALE, SCALE); g.translate(PAD, PAD);
    g.fillStyle = '#03050a'; g.fillRect(-PAD, -PAD, bounds.w, bounds.h);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const px = x * C, py = y * C;
      if (solid0(x, y)) continue;
      g.fillStyle = (x + y) % 2 ? '#0f1729' : '#0c1322';
      g.fillRect(px, py, C, C);
      g.strokeStyle = 'rgba(120,150,230,0.06)';
      g.strokeRect(px + 3.5, py + 3.5, C - 7, C - 7);
    }
    paintGround(g, W, H, 'bomb', seedOf(replay));
    g.save(); g.filter = 'blur(5px)'; g.fillStyle = 'rgba(0,0,0,0.6)';
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (solid0(x, y)) g.fillRect(x * C + 5, y * C + 8, C, C);
    g.restore();
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (solid0(x, y)) drawPillar(g, x * C, y * C, x === 0 || y === 0 || x === gw - 1 || y === gh - 1);
    g.strokeStyle = 'rgba(62,232,255,0.5)'; g.lineWidth = 2; g.shadowColor = '#3ee8ff'; g.shadowBlur = 14;
    g.strokeRect(-1, -1, W + 2, H + 2);
    g.shadowBlur = 0;
    vignette(g, W, H, 0.4);
  }

  function drawPillar(g, px, py, border) {
    const gr = g.createLinearGradient(0, py, 0, py + C);
    gr.addColorStop(0, border ? '#273352' : '#33416a'); gr.addColorStop(1, border ? '#141b2e' : '#1a2340');
    g.fillStyle = gr;
    roundRect(g, px + 1, py + 1, C - 2, C - 2, 6); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(px + 3, py + C - 10, C - 6, 8);
    g.strokeStyle = border ? 'rgba(140,170,255,0.18)' : 'rgba(170,200,255,0.4)'; g.lineWidth = 1;
    roundRect(g, px + 1.5, py + 1.5, C - 3, C - 3, 6); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.07)';
    g.fillRect(px + 6, py + 4, C - 12, 3);
    if (!border) { g.strokeStyle = 'rgba(62,232,255,0.2)'; roundRect(g, px + 9, py + 9, C - 18, C - 22, 3); g.stroke(); }
  }

  function drawCrate(ctx, px, py) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRect(ctx, px + 7, py + 9, C - 10, C - 10, 5); ctx.fill();
    const gr = ctx.createLinearGradient(0, py, 0, py + C);
    gr.addColorStop(0, '#a8743c'); gr.addColorStop(1, '#5d3818');
    ctx.fillStyle = gr;
    roundRect(ctx, px + 5, py + 5, C - 10, C - 10, 5); ctx.fill();
    ctx.strokeStyle = '#3a2210'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(px + 10, py + 10); ctx.lineTo(px + C - 10, py + C - 10); ctx.moveTo(px + C - 10, py + 10); ctx.lineTo(px + 10, py + C - 10); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,200,120,0.55)'; ctx.lineWidth = 1.5;
    roundRect(ctx, px + 5.5, py + 5.5, C - 11, C - 11, 5); ctx.stroke();
    ctx.fillStyle = 'rgba(255,230,170,0.25)';
    ctx.fillRect(px + 9, py + 8, C - 18, 2);
  }

  function drawClosed(ctx, px, py, t) {
    const s = Math.min(1, t * 5);
    const drop = (1 - s) * -30;
    ctx.save();
    ctx.globalAlpha = s;
    const gr = ctx.createLinearGradient(0, py, 0, py + C);
    gr.addColorStop(0, '#5a2232'); gr.addColorStop(1, '#260c14');
    ctx.fillStyle = gr;
    roundRect(ctx, px + 1, py + 1 + drop, C - 2, C - 2, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(255,90,120,0.6)'; ctx.lineWidth = 1.2;
    roundRect(ctx, px + 1.5, py + 1.5 + drop, C - 3, C - 3, 5); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,90,120,0.18)'; ctx.lineWidth = 3;
    for (let k = 6; k < C; k += 10) { ctx.beginPath(); ctx.moveTo(px + k, py + 2 + drop); ctx.lineTo(px + k - 6, py + C - 2 + drop); ctx.stroke(); }
    ctx.restore();
  }

  function drawBomb(ctx, x, y, fuse, owner, time) {
    const urgency = 1 - fuse / FUSE;
    const pulse = 1 + Math.sin(time * (6 + urgency * 22)) * (0.04 + urgency * 0.07);
    const r = 14 * pulse;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.ellipse(x + 3, y + 13, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
    drawGlow(ctx, x, y, 34, col[owner], 0.35 + urgency * 0.45);
    const gr = ctx.createRadialGradient(x - 5, y - 6, 2, x, y, r);
    gr.addColorStop(0, '#5b6584'); gr.addColorStop(0.5, '#1f2436'); gr.addColorStop(1, '#07090f');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col[owner]; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(x, y, r + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (fuse / FUSE)); ctx.stroke();
    ctx.fillStyle = '#2b3146';
    ctx.fillRect(x + 4, y - r - 3, 6, 6);
    const fl = 0.6 + Math.random() * 0.4;
    drawGlow(ctx, x + 9, y - r - 5, 12 * fl, '#ffb347', 1);
    drawGlow(ctx, x + 9, y - r - 5, 5, '#ffffff', 1);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.arc(x - 5, y - 5, 3, 0, Math.PI * 2); ctx.fill();
  }

  // 矿工机器人：迈步的小脚、背后的炸药包、矿工头盔和头灯、天线
  function drawPlayer(ctx, x, y, k, time, moving) {
    const step = moving ? Math.sin(time * 14) : 0;
    const bob = moving ? Math.abs(step) * 3 : Math.sin(time * 3 + k) * 1;
    const c = col[k];
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath(); ctx.ellipse(x, y + 15, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
    drawGlow(ctx, x, y, 42, c, 0.4);
    // 脚
    ctx.fillStyle = shade(c, -0.55);
    ctx.beginPath(); ctx.ellipse(x - 6, y + 12 - Math.max(0, step) * 3, 5, 3.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + 6, y + 12 - Math.max(0, -step) * 3, 5, 3.2, 0, 0, Math.PI * 2); ctx.fill();
    const yy = y - bob;
    // 背包（两根炸药）
    ctx.fillStyle = '#7a2a1c';
    roundRect(ctx, x - 13, yy - 2, 5, 12, 2); ctx.fill();
    roundRect(ctx, x + 8, yy - 2, 5, 12, 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,180,0.5)'; ctx.fillRect(x - 13, yy + 2, 5, 1.5); ctx.fillRect(x + 8, yy + 2, 5, 1.5);
    // 身体
    const gr = ctx.createRadialGradient(x - 5, yy - 7, 2, x, yy, 17);
    gr.addColorStop(0, shade(c, 0.6)); gr.addColorStop(0.6, c); gr.addColorStop(1, shade(c, -0.55));
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, yy, 14.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(x, yy, 14.5, 0, Math.PI * 2); ctx.stroke();
    // 头盔帽檐
    ctx.fillStyle = shade(c, -0.35);
    ctx.beginPath(); ctx.ellipse(x, yy - 8, 15, 4.2, 0, Math.PI, 0); ctx.fill();
    // 面罩和眼睛
    ctx.fillStyle = '#060912';
    roundRect(ctx, x - 9, yy - 5, 18, 9, 4); ctx.fill();
    ctx.fillStyle = shade(c, 0.75);
    const blink = Math.sin(time * 2.3 + k * 2) > 0.97 ? 1 : 4;
    ctx.fillRect(x - 6, yy - 2, 3, blink); ctx.fillRect(x + 3, yy - 2, 3, blink);
    // 头灯
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath(); ctx.arc(x, yy - 12, 2.6, 0, Math.PI * 2); ctx.fill();
    drawGlow(ctx, x, yy - 12, 14, '#ffe2a0', 0.75);
    // 天线
    ctx.strokeStyle = shade(c, 0.3); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 7, yy - 12); ctx.lineTo(x + 10, yy - 21); ctx.stroke();
    drawGlow(ctx, x + 10, yy - 22, 6, c, 0.9);
  }

  function drawPowerup(ctx, x, y, type, time) {
    const c = type === 0 ? '#ff7a1a' : '#7fd4ff';
    const bob = Math.sin(time * 3 + x) * 2;
    drawGlow(ctx, x, y, 34, c, 0.45);
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.rotate(Math.sin(time * 1.5) * 0.15);
    ctx.fillStyle = 'rgba(5,8,16,0.85)';
    roundRect(ctx, -14, -14, 28, 28, 7); ctx.fill();
    ctx.strokeStyle = c; ctx.lineWidth = 1.8;
    roundRect(ctx, -14, -14, 28, 28, 7); ctx.stroke();
    ctx.fillStyle = c;
    if (type === 0) {
      ctx.beginPath();
      ctx.moveTo(0, -9); ctx.bezierCurveTo(7, -2, 7, 4, 0, 9); ctx.bezierCurveTo(-7, 4, -6, -1, -2, -4); ctx.bezierCurveTo(-1, -1, 1, 0, 0, -9);
      ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0, 2, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(2, -8, 3, 5);
    }
    ctx.restore();
  }

  function blastCells(f, bx, by, range) {
    const out = [[bx, by]];
    for (const [dx, dy] of DIRS) {
      for (let r = 1; r <= range; r++) {
        const x = bx + dx * r, y = by + dy * r;
        const c = f.g[y * gw + x];
        if (c === '1') break;
        out.push([x, y]);
        if (c === '2') break;
      }
    }
    return out;
  }

  function draw(ctx, v) {
    const { f0, f1, a, time, fx, i } = v;
    ctx.drawImage(bg, bounds.x, bounds.y, bounds.w, bounds.h);
    // 危险预警
    for (const b of f0.b) {
      if (b[2] > 8) continue;
      const range = f0.p[b[3]][3];
      const al = 0.07 + (1 - b[2] / 8) * 0.13 + Math.sin(time * 20) * 0.03;
      ctx.fillStyle = `rgba(255,60,80,${al})`;
      for (const [x, y] of blastCells(f0, b[0], b[1], range)) ctx.fillRect(x * C + 2, y * C + 2, C - 4, C - 4);
    }
    // 箱子与缩圈墙
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const c = f0.g[y * gw + x];
      if (c === '2') drawCrate(ctx, x * C, y * C);
      else if (c === '1' && !solid0(x, y)) {
        const t0 = closeTime.get(y * gw + x);
        drawClosed(ctx, x * C, y * C, t0 === undefined ? 1 : (i - t0 + a) / replay.tickRate);
      }
    }
    for (const u of f0.u) drawPowerup(ctx, u[0] * C + C / 2, u[1] * C + C / 2, u[2], time);
    for (const b of f0.b) drawBomb(ctx, b[0] * C + C / 2, b[1] * C + C / 2, b[2] - a, b[3], time);
    // 火焰
    ctx.save();
    for (const f of f0.f) {
      const px = f[0] * C + C / 2, py = f[1] * C + C / 2;
      const k = Math.max(0, (f[3] - a) / 4);
      const fl = 0.75 + Math.random() * 0.25;
      drawGlow(ctx, px, py, C * 0.95 * fl, '#ff5a1a', 0.75 * k + 0.1);
      drawGlow(ctx, px, py, C * 0.6 * fl, '#ffb347', 0.85 * k);
      drawGlow(ctx, px, py, C * 0.3, '#fff3c4', k);
    }
    ctx.restore();
    if (Math.random() < 0.6) for (const f of f0.f) if (Math.random() < 0.15) fx.burst(f[0] * C + C / 2 + (Math.random() - 0.5) * C * 0.6, f[1] * C + C / 2, { n: 1, color: '#ff9a3c', speed: [20, 60], life: [0.3, 0.6], kind: 'ember', size: [2, 4], gravity: -60, angle: -Math.PI / 2, spread: 1 });
    // 玩家
    f0.p.forEach((p, k) => {
      if (!p[2]) return;
      const q = f1.p[k];
      const x = lerp(p[0], q[0], a) * C + C / 2, y = lerp(p[1], q[1], a) * C + C / 2;
      drawPlayer(ctx, x, y, k, time, p[0] !== q[0] || p[1] !== q[1]);
    });
  }

  function onEvent(ev, fx) {
    const px = (ev.x ?? 0) * C + C / 2, py = (ev.y ?? 0) * C + C / 2;
    switch (ev.type) {
      case 'bomb':
        fx.ring(px, py, col[ev.who], { r1: 26, life: 0.3 });
        break;
      case 'explode':
        for (const [x, y] of ev.cells) {
          fx.burst(x * C + C / 2, y * C + C / 2, { n: 4, color: '#ffb347', speed: [30, 140], life: [0.2, 0.5], kind: 'ember', size: [4, 9] });
          fx.burst(x * C + C / 2, y * C + C / 2, { n: 1, color: '#3a3f52', speed: [5, 30], life: [0.6, 1.2], kind: 'smoke', size: [12, 20], gravity: -20 });
        }
        fx.burst(px, py, { n: 18, color: '#fff3c4', speed: [100, 360], life: [0.15, 0.4], kind: 'spark', size: [1.5, 3] });
        fx.ring(px, py, '#ffd08a', { r1: 70, life: 0.35, width: 4 });
        fx.shake(4 + Math.min(10, ev.cells.length * 0.6));
        break;
      case 'crate':
        fx.burst(px, py, { n: 14, color: '#8a5a2b', speed: [60, 260], life: [0.4, 0.9], kind: 'debris', size: [3, 7], drag: 2.5 });
        if (ev.reveal) fx.text(px, py - 14, '道具！', '#ffe08a', { size: 15 });
        break;
      case 'powerup':
        fx.burst(px, py, { n: 16, color: ev.kind === 'range' ? '#ff7a1a' : '#7fd4ff', speed: [40, 160], life: [0.3, 0.7], kind: 'ember', size: [2, 4] });
        fx.text(px, py - 20, ev.kind === 'range' ? '火力 +1' : '炸弹 +1', ev.kind === 'range' ? '#ffb070' : '#a8e4ff', { size: 17 });
        break;
      case 'death':
        fx.explosion(px, py, col[ev.who], 1.5);
        fx.flash('#ffffff', 0.3, 0.3);
        fx.shake(18);
        return { banner: '炸飞！', color: col[ev.who] };
      case 'closeIn':
        closeTime.set(ev.y * gw + ev.x, ev.t);
        fx.burst(px, py + 10, { n: 6, color: '#5a4a5a', speed: [30, 110], life: [0.4, 0.8], kind: 'smoke', size: [6, 12], drag: 3 });
        fx.shake(1.5);
        if (!sdStarted) { sdStarted = true; return { banner: '缩圈开始', color: '#ff5a78' }; }
        break;
      case 'burnPowerup':
        fx.burst(px, py, { n: 8, color: '#ffffff', speed: [40, 120], life: [0.2, 0.4], kind: 'spark', size: [1, 2] });
        break;
    }
    return null;
  }

  function reset() {
    sdStarted = false;
  }
  // 预先记录所有缩圈时间，拖动时间轴也能正确显示
  const addEvents = (evs) => { for (const e of evs) if (e.type === 'closeIn') closeTime.set(e.y * gw + e.x, e.t); };
  addEvents(replay.events);
  const append = (f, evs) => addEvents(evs);

  function describe(ev) {
    if (ev.type === 'death') return { text: `${name(ev.who)} ${ev.cause}`, color: col[ev.who] };
    if (ev.type === 'powerup') return { text: `${name(ev.who)} 拿到${ev.kind === 'range' ? '火力' : '炸弹'}强化`, color: col[ev.who] };
    return null;
  }

  function hud(f) {
    return {
      players: [0, 1].map((k) => ({ text: `火力 ${f.p[k][3]} · 炸弹 ${f.p[k][4]}`, pips: Array.from({ length: f.p[k][4] }, (_, j) => j < f.p[k][4] - f.b.filter((b) => b[3] === k).length), dead: !f.p[k][2] })),
      center: null,
    };
  }

  function markers(events) {
    return events.filter((e) => e.type === 'death' || e.type === 'powerup').map((e) => ({ t: e.t, color: e.type === 'death' ? '#ffffff' : col[e.who] }));
  }

  function reasonText(r) {
    if (r.reason === 'ko') return '炸飞对手';
    if (r.reason === 'timeout') return '双方都活到了最后';
    return '同归于尽';
  }

  return { bounds, background: '#03050a', draw, onEvent, describe, hud, markers, reasonText, reset, append };
}
