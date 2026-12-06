import { paintGround, seedOf } from './terrain.js';
import { drawGlow, roundRect, lerp, lerpAngle, shade, withAlpha, vignette } from '../fx.js';

const PAD = 22;

export default function tankRenderer(replay) {
  const H = replay.header, W = H.w, HH = H.h;
  const ps = replay.players;
  const col = ps.map((p) => p.color);
  const name = (i) => ps[i]?.name || `P${i + 1}`;
  const bounds = { x: -PAD, y: -PAD, w: W + PAD * 2, h: HH + PAD * 2 };
  const SCALE = 2;

  // —— 静态背景 ——
  const bg = document.createElement('canvas');
  bg.width = bounds.w * SCALE; bg.height = bounds.h * SCALE;
  {
    const g = bg.getContext('2d');
    g.scale(SCALE, SCALE);
    g.translate(PAD, PAD);
    // 场外
    g.fillStyle = '#03050a';
    g.fillRect(-PAD, -PAD, bounds.w, bounds.h);
    // 地面
    const fl = g.createLinearGradient(0, 0, W, HH);
    fl.addColorStop(0, '#0d1424'); fl.addColorStop(0.5, '#0a1020'); fl.addColorStop(1, '#0c1222');
    g.fillStyle = fl;
    g.fillRect(0, 0, W, HH);
    paintGround(g, W, HH, 'tank', seedOf(replay));
    // 地板拼块
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 0; y < HH; y += 80) for (let x = 0; x < W; x += 80) {
      const v = rnd();
      if (v < 0.35) { g.fillStyle = `rgba(120,150,230,${0.012 + v * 0.03})`; g.fillRect(x + 1, y + 1, 78, 78); }
    }
    g.strokeStyle = 'rgba(110,150,255,0.06)'; g.lineWidth = 1;
    for (let x = 0; x <= W; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, HH); g.stroke(); }
    for (let y = 0; y <= HH; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.strokeStyle = 'rgba(110,150,255,0.11)';
    for (let x = 0; x <= W; x += 200) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, HH); g.stroke(); }
    for (let y = 0; y <= HH; y += 160) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    // 补给区与出生点
    g.setLineDash([6, 8]);
    g.strokeStyle = 'rgba(51,214,159,0.28)'; g.lineWidth = 2;
    g.beginPath(); g.arc(W / 2, HH / 2, 44, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    [[80, HH - 80, col[0]], [W - 80, 80, col[1]]].forEach(([x, y, c]) => {
      drawGlow(g, x, y, 70, c, 0.12);
      g.strokeStyle = withAlpha(c, 0.35); g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 34, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = withAlpha(c, 0.15);
      g.beginPath(); g.arc(x, y, 46, 0, Math.PI * 2); g.stroke();
    });
    // 墙的投影
    g.save();
    g.filter = 'blur(7px)';
    g.fillStyle = 'rgba(0,0,0,0.65)';
    for (const w of H.walls) g.fillRect(w.x + 7, w.y + 10, w.w, w.h);
    g.restore();
    // 墙体
    for (const w of H.walls) {
      const gr = g.createLinearGradient(w.x, w.y, w.x, w.y + w.h);
      gr.addColorStop(0, '#2b3854'); gr.addColorStop(1, '#151c2d');
      g.fillStyle = gr;
      roundRect(g, w.x, w.y, w.w, w.h, 4); g.fill();
      g.strokeStyle = 'rgba(150,185,255,0.35)'; g.lineWidth = 1.2;
      roundRect(g, w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1, 4); g.stroke();
      g.strokeStyle = 'rgba(62,232,255,0.22)'; g.lineWidth = 1;
      roundRect(g, w.x + 4, w.y + 4, w.w - 8, w.h - 8, 2); g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.fillRect(w.x + 3, w.y + 2, w.w - 6, 2);
      // 斜纹
      g.save();
      roundRect(g, w.x + 4, w.y + 4, w.w - 8, w.h - 8, 2); g.clip();
      g.strokeStyle = 'rgba(255,255,255,0.035)'; g.lineWidth = 3;
      for (let k = -w.h; k < w.w; k += 12) { g.beginPath(); g.moveTo(w.x + k, w.y + w.h); g.lineTo(w.x + k + w.h, w.y); g.stroke(); }
      g.restore();
      // 角钉
      g.fillStyle = 'rgba(160,190,255,0.35)';
      for (const [cx, cy] of [[w.x + 7, w.y + 7], [w.x + w.w - 7, w.y + 7], [w.x + 7, w.y + w.h - 7], [w.x + w.w - 7, w.y + w.h - 7]]) {
        g.beginPath(); g.arc(cx, cy, 1.6, 0, Math.PI * 2); g.fill();
      }
    }
    // 边界
    g.strokeStyle = 'rgba(62,232,255,0.55)'; g.lineWidth = 2;
    g.shadowColor = '#3ee8ff'; g.shadowBlur = 14;
    g.strokeRect(-1, -1, W + 2, HH + 2);
    g.shadowBlur = 0;
    g.save(); g.beginPath(); g.rect(0, 0, W, HH); g.clip(); vignette(g, W, HH, 0.5); g.restore();
  }

  // —— 履带印 ——
  const decal = document.createElement('canvas');
  decal.width = W; decal.height = HH;
  const dg = decal.getContext('2d');
  const lastStamp = [null, null];
  const treadPhase = [0, 0];
  let lastDrawI = -1;
  let smokeClock = 0;

  function reset() {
    dg.clearRect(0, 0, W, HH);
    lastStamp[0] = lastStamp[1] = null;
  }

  function tankState(f0, f1, a, k) {
    const p = f0.k[k], q = f1.k[k];
    return {
      x: lerp(p[0], q[0], a), y: lerp(p[1], q[1], a), angle: lerpAngle(p[2], q[2], a), turret: lerpAngle(p[3], q[3], a),
      hp: p[4], boost: p[5], alive: p[6], gunCd: lerp(p[7], q[7], a),
    };
  }

  function drawTank(ctx, s, k, time) {
    const c = s.alive ? col[k] : '#3a3f4d';
    // 影子
    ctx.save();
    ctx.translate(s.x + 4, s.y + 6); ctx.rotate(s.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    roundRect(ctx, -23, -18, 46, 36, 9); ctx.fill();
    ctx.restore();
    if (s.alive) drawGlow(ctx, s.x, s.y, s.boost ? 70 : 52, col[k], s.boost ? 0.5 : 0.28);
    // 车身：履带 + 负重轮 + 斜面装甲
    ctx.save();
    ctx.translate(s.x, s.y); ctx.rotate(s.angle);
    const ph = treadPhase[k] % 6;
    for (const ty of [-19, 9]) {
      const tgr = ctx.createLinearGradient(0, ty, 0, ty + 10);
      tgr.addColorStop(0, '#1a2030'); tgr.addColorStop(0.5, '#0b0f18'); tgr.addColorStop(1, '#05070c');
      ctx.fillStyle = tgr;
      roundRect(ctx, -24, ty, 48, 10, 4.5); ctx.fill();
      ctx.strokeStyle = 'rgba(200,215,255,0.18)'; ctx.lineWidth = 1.2;
      for (let x = -22 + ph; x < 23; x += 6) { ctx.beginPath(); ctx.moveTo(x, ty + 0.8); ctx.lineTo(x, ty + 9.2); ctx.stroke(); }
      ctx.fillStyle = '#2a3245';
      for (let x = -15; x <= 15; x += 10) { ctx.beginPath(); ctx.arc(x, ty + 5, 2.6, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      for (let x = -15; x <= 15; x += 10) { ctx.beginPath(); ctx.arc(x - 0.6, ty + 4.4, 0.9, 0, Math.PI * 2); ctx.fill(); }
    }
    // 尾部排气 / 推进火焰
    if (s.alive) {
      const fl = s.boost ? 1 : 0.35;
      for (const ey of [-6, 6]) {
        const len = (s.boost ? 16 : 6) * (0.8 + 0.4 * Math.sin(time * 40 + ey + k * 3));
        const fg = ctx.createLinearGradient(-20, 0, -20 - len, 0);
        fg.addColorStop(0, `rgba(255,240,200,${0.9 * fl})`); fg.addColorStop(0.4, `rgba(255,150,60,${0.7 * fl})`); fg.addColorStop(1, 'rgba(255,80,30,0)');
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.moveTo(-20, ey - 2.6); ctx.lineTo(-20 - len, ey); ctx.lineTo(-20, ey + 2.6); ctx.closePath(); ctx.fill();
      }
    }
    // 斜面装甲车体（前窄后宽的六边形）
    const hull = () => { ctx.beginPath(); ctx.moveTo(-20, -12.5); ctx.lineTo(13, -12.5); ctx.lineTo(21, -6); ctx.lineTo(21, 6); ctx.lineTo(13, 12.5); ctx.lineTo(-20, 12.5); ctx.lineTo(-22, 8); ctx.lineTo(-22, -8); ctx.closePath(); };
    const gr = ctx.createLinearGradient(0, -12, 0, 12);
    gr.addColorStop(0, shade(c, 0.35)); gr.addColorStop(0.45, c); gr.addColorStop(1, shade(c, -0.5));
    ctx.fillStyle = gr; hull(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.32)'; ctx.lineWidth = 1; hull(); ctx.stroke();
    // 前斜甲高光、面板缝、铆钉、尾部散热格栅
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.moveTo(13, -12.5); ctx.lineTo(21, -6); ctx.lineTo(21, 6); ctx.lineTo(13, 12.5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-6, -12.5); ctx.lineTo(-6, 12.5); ctx.moveTo(13, -12.5); ctx.lineTo(13, 12.5); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    for (let i = 0; i < 4; i++) ctx.fillRect(-19 + i * 3.2, -7, 1.8, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (const [rx, ry] of [[-17, -10.5], [-17, 10.5], [10, -10.5], [10, 10.5]]) { ctx.beginPath(); ctx.arc(rx, ry, 0.9, 0, Math.PI * 2); ctx.fill(); }
    if (s.alive) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(19, -8.5, 2.5, 3.5); ctx.fillRect(19, 5, 2.5, 3.5);
      drawGlow(ctx, 22, -7, 10, '#ffffff', 0.4); drawGlow(ctx, 22, 7, 10, '#ffffff', 0.4);
    }
    ctx.restore();
    // 炮塔：六角塔身、炮口制退器、舱盖、天线
    ctx.save();
    ctx.translate(s.x, s.y); ctx.rotate(s.turret);
    const recoil = s.gunCd > 10 ? (s.gunCd - 10) * 1.6 : 0;
    const bg = ctx.createLinearGradient(0, -3.6, 0, 3.6);
    bg.addColorStop(0, shade(c, 0.1)); bg.addColorStop(0.5, shade(c, -0.2)); bg.addColorStop(1, shade(c, -0.6));
    ctx.fillStyle = bg;
    roundRect(ctx, 4 - recoil, -3.2, 26, 6.4, 1.5); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 0.8;
    roundRect(ctx, 4 - recoil, -3.2, 26, 6.4, 1.5); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(12 - recoil, -3.2, 3, 6.4);
    ctx.fillStyle = shade(c, -0.6);
    roundRect(ctx, 27 - recoil, -4.8, 6, 9.6, 1.5); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(28.5 - recoil, -4.8, 1.2, 9.6); ctx.fillRect(31 - recoil, -4.8, 1.2, 9.6);
    if (recoil > 4 && s.alive) drawGlow(ctx, 36 - recoil, 0, 16, '#ffd27a', 0.55 * (recoil / 14));
    const tur = () => { ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; ctx.lineTo(Math.cos(a) * 11.5, Math.sin(a) * 10.5); } ctx.closePath(); };
    const tg = ctx.createRadialGradient(-3, -4, 1, 0, 0, 13);
    tg.addColorStop(0, shade(c, 0.6)); tg.addColorStop(0.6, shade(c, -0.1)); tg.addColorStop(1, shade(c, -0.45));
    ctx.fillStyle = tg; tur(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1; tur(); ctx.stroke();
    ctx.fillStyle = shade(c, -0.35);
    ctx.beginPath(); ctx.arc(-3, -2, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.arc(-3, -2, 4, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(160,230,255,0.85)'; ctx.fillRect(4, -5.5, 2.4, 3);
    // 天线：随车身摆动
    const sw = Math.sin(time * 5 + k * 2) * 2.5;
    ctx.strokeStyle = 'rgba(220,230,255,0.55)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-6, 5); ctx.quadraticCurveTo(-13, 6 + sw * 0.5, -19, 7 + sw); ctx.stroke();
    if (s.alive) { ctx.fillStyle = col[k]; ctx.beginPath(); ctx.arc(-19, 7 + sw, 1.3, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    // 重伤冒烟、火星
    if (s.alive && s.hp < 40) {
      for (let i = 0; i < 3; i++) {
        const t = (time * 0.9 + i / 3 + k * 0.17) % 1;
        ctx.fillStyle = `rgba(40,40,46,${0.45 * (1 - t)})`;
        ctx.beginPath(); ctx.arc(s.x - 6 + Math.sin(i * 2 + time) * 3 + t * 6, s.y - 4 - t * 26, 4 + t * 9, 0, Math.PI * 2); ctx.fill();
      }
      if (Math.sin(time * 23 + k) > 0.6) drawGlow(ctx, s.x - 8, s.y - 2, 10, '#ff8a3a', 0.6);
    }
    if (s.alive) drawGlow(ctx, s.x, s.y, 10, '#ffffff', 0.35 + 0.15 * Math.sin(time * 6 + k));
    // 血量环
    if (s.alive && s.hp < 100) {
      ctx.save();
      ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath(); ctx.arc(s.x, s.y, 31, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = s.hp > 40 ? col[k] : '#ff5a5a';
      ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(s.x, s.y, 31, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * s.hp) / 100); ctx.stroke();
      ctx.restore();
    }
  }

  function draw(ctx, v) {
    const { f0, f1, a, i, fx, time } = v;
    ctx.drawImage(bg, bounds.x, bounds.y, bounds.w, bounds.h);
    ctx.drawImage(decal, 0, 0);

    const tanks = [0, 1].map((k) => tankState(f0, f1, a, k));
    // 履带印与烟
    const advanced = i !== lastDrawI;
    tanks.forEach((s, k) => {
      const ls = lastStamp[k];
      if (!ls) { lastStamp[k] = { x: s.x, y: s.y }; return; }
      const d = Math.hypot(s.x - ls.x, s.y - ls.y);
      if (s.alive) treadPhase[k] += d * 0.9;
      if (d > 5 && s.alive) {
        dg.save();
        dg.translate(s.x, s.y); dg.rotate(s.angle);
        dg.fillStyle = 'rgba(0,0,0,0.13)';
        dg.fillRect(-4, -18, 8, 8); dg.fillRect(-4, 10, 8, 8);
        dg.restore();
        lastStamp[k] = { x: s.x, y: s.y };
      }
      if (advanced && s.boost && s.alive && Math.random() < 0.7) {
        fx.burst(s.x - Math.cos(s.angle) * 22, s.y - Math.sin(s.angle) * 22, { n: 2, color: col[k], speed: [40, 120], life: [0.2, 0.4], kind: 'ember', size: [3, 6], angle: s.angle + Math.PI, spread: 0.6 });
      }
    });
    if (advanced) {
      smokeClock++;
      tanks.forEach((s) => {
        if (!s.alive && smokeClock % 3 === 0) fx.burst(s.x, s.y, { n: 1, color: '#2d3140', speed: [5, 25], life: [1.2, 2], kind: 'smoke', size: [10, 18], gravity: -25, drag: 1 });
        else if (s.alive && s.hp < 35 && smokeClock % 5 === 0) fx.burst(s.x, s.y, { n: 1, color: '#3a3f4f', speed: [5, 20], life: [0.8, 1.4], kind: 'smoke', size: [6, 12], gravity: -20, drag: 1 });
      });
    }
    lastDrawI = i;

    // 补给
    if (f0.p) {
      const bob = Math.sin(time * 3) * 2;
      drawGlow(ctx, W / 2, HH / 2, 60, '#33d69f', 0.5);
      ctx.save();
      ctx.translate(W / 2, HH / 2 + bob);
      ctx.rotate(time * 0.8);
      ctx.strokeStyle = 'rgba(51,214,159,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const an = (k / 6) * Math.PI * 2; ctx.lineTo(Math.cos(an) * 17, Math.sin(an) * 17); }
      ctx.closePath(); ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(W / 2, HH / 2 + bob);
      ctx.fillStyle = '#c9ffe9';
      ctx.fillRect(-3, -9, 6, 18); ctx.fillRect(-9, -3, 18, 6);
      ctx.restore();
    }

    // 子弹
    const next = new Map(f1.b.map((b) => [b[4], b]));
    for (const b of f0.b) {
      const n = next.get(b[4]);
      const x = n ? lerp(b[0], n[0], a) : b[0], y = n ? lerp(b[1], n[1], a) : b[1];
      let dx = n ? n[0] - b[0] : 0, dy = n ? n[1] - b[1] : 0;
      const c = b[3] ? '#ffffff' : col[b[2]];
      if (dx || dy) {
        const len = Math.hypot(dx, dy) || 1;
        dx /= len; dy /= len;
        const tl = 34;
        const tg = ctx.createLinearGradient(x, y, x - dx * tl, y - dy * tl);
        tg.addColorStop(0, withAlpha(b[3] ? '#ffffff' : col[b[2]], 0.9));
        tg.addColorStop(1, withAlpha(col[b[2]], 0));
        ctx.strokeStyle = tg; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * tl, y - dy * tl); ctx.stroke();
      }
      drawGlow(ctx, x, y, 18, col[b[2]], 0.9);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x, y, b[3] ? 3.6 : 3, 0, Math.PI * 2); ctx.fill();
      if (b[3]) { ctx.strokeStyle = withAlpha(c, 0.8); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.stroke(); }
    }

    // 坦克（活的画在上面）
    [0, 1].sort((p, q) => tanks[p].alive - tanks[q].alive).forEach((k) => drawTank(ctx, tanks[k], k, time));
  }

  function onEvent(ev, fx) {
    switch (ev.type) {
      case 'fire':
        fx.burst(ev.x, ev.y, { n: 7, color: '#fff4cc', speed: [80, 260], life: [0.08, 0.2], kind: 'spark', angle: ev.a, spread: 0.7, size: [1.5, 2.5] });
        fx.burst(ev.x, ev.y, { n: 3, color: col[ev.who], speed: [20, 80], life: [0.15, 0.3], kind: 'ember', angle: ev.a, spread: 0.8, size: [4, 7] });
        fx.burst(ev.x, ev.y, { n: 2, color: '#59607a', speed: [10, 40], life: [0.5, 0.9], kind: 'smoke', angle: ev.a, spread: 1.2, size: [5, 9], gravity: -10 });
        fx.shake(1.6);
        break;
      case 'hit':
        fx.burst(ev.x, ev.y, { n: 16, color: '#ffe9b0', speed: [80, 300], life: [0.15, 0.45], kind: 'spark', size: [1.5, 3] });
        fx.burst(ev.x, ev.y, { n: 6, color: col[ev.owner], speed: [30, 140], life: [0.3, 0.6], kind: 'ember', size: [3, 6] });
        fx.ring(ev.x, ev.y, col[ev.owner], { r1: 34, life: 0.3 });
        fx.text(ev.x, ev.y - 16, ev.self ? '自伤 -18' : '-18', ev.self ? '#ffcf7a' : '#ff7a8a', { size: 20 });
        fx.shake(5);
        break;
      case 'explode':
        fx.explosion(ev.x, ev.y, col[ev.target], 1.7);
        fx.flash('#ffffff', 0.35, 0.3);
        fx.shake(20);
        return { banner: '击毁！', color: col[1 - ev.target] };
      case 'bounce':
        fx.ring(ev.x, ev.y, '#bff7ff', { r1: 16, life: 0.22, width: 2 });
        fx.burst(ev.x, ev.y, { n: 5, color: '#bff7ff', speed: [60, 180], life: [0.1, 0.25], kind: 'spark', size: [1, 2] });
        break;
      case 'spark':
      case 'fizzle':
        fx.burst(ev.x, ev.y, { n: 6, color: '#cfd8f5', speed: [40, 160], life: [0.1, 0.3], kind: 'spark', size: [1, 2] });
        break;
      case 'clash':
        fx.ring(ev.x, ev.y, '#ffffff', { r1: 36, life: 0.35 });
        fx.burst(ev.x, ev.y, { n: 14, color: '#ffffff', speed: [80, 260], life: [0.15, 0.4], kind: 'spark', size: [1.5, 2.5] });
        fx.text(ev.x, ev.y - 14, '抵消', '#ffffff', { size: 15 });
        fx.shake(3);
        break;
      case 'pickupSpawn':
        fx.ring(ev.x, ev.y, '#33d69f', { r1: 70, life: 0.6 });
        break;
      case 'pickup':
        fx.ring(ev.x, ev.y, '#33d69f', { r1: 60, life: 0.5 });
        fx.burst(ev.x, ev.y, { n: 18, color: '#33d69f', speed: [40, 180], life: [0.4, 0.8], kind: 'ember', size: [2, 4] });
        fx.text(ev.x, ev.y - 24, `+${ev.healed}`, '#5dffbf', { size: 22 });
        break;
      case 'boost':
        fx.ring(ev.x, ev.y, col[ev.who], { r1: 40, life: 0.35 });
        break;
    }
    return null;
  }

  function describe(ev) {
    if (ev.type === 'explode') return { text: `${name(ev.target)} 被击毁`, color: col[1 - ev.target] };
    if (ev.type === 'hit') return { text: ev.self ? `${name(ev.target)} 被自己的反弹子弹击中` : `${name(ev.owner)} ${ev.bounced ? '反弹' : ''}命中 ${name(ev.target)}`, color: col[ev.owner] };
    if (ev.type === 'pickup') return { text: `${name(ev.who)} 吃到补给 +${ev.healed}`, color: '#33d69f' };
    if (ev.type === 'clash') return { text: '子弹对撞抵消', color: '#ffffff' };
    return null;
  }

  function hud(f) {
    return {
      players: [0, 1].map((k) => ({ text: `HP ${f.k[k][4]}`, bar: f.k[k][4] / 100, dead: !f.k[k][6] })),
      center: null,
    };
  }

  function markers(events) {
    return events.filter((e) => e.type === 'hit' || e.type === 'explode' || e.type === 'pickup')
      .map((e) => ({ t: e.t, color: e.type === 'pickup' ? '#33d69f' : e.type === 'explode' ? '#ffffff' : col[e.owner] }));
  }

  function reasonText(r) {
    return { ko: '击毁对手', timeout: `时间到，血量领先（${r.scores.join(' : ')}）`, draw: '平局' }[r.reason];
  }

  return { bounds, background: '#03050a', draw, onEvent, describe, hud, markers, reasonText, reset };
}
