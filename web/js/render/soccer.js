import { paintGround, seedOf } from './terrain.js';
import { drawGlow, roundRect, lerp, shade, withAlpha, vignette } from '../fx.js';

export default function soccerRenderer(replay) {
  const { w: W, h: H, goalTop: GT, goalBottom: GB, goalDepth: GD, pr: PR, br: BR } = replay.header;
  const ps = replay.players;
  const col = ps.map((p) => p.color);
  const name = (i) => ps[i]?.name || `P${i + 1}`;
  const bounds = { x: -GD - 30, y: -26, w: W + (GD + 30) * 2, h: H + 52 };
  const frames = replay.frames;

  const SCALE = 2;
  const bg = document.createElement('canvas');
  bg.width = bounds.w * SCALE; bg.height = bounds.h * SCALE;
  {
    const g = bg.getContext('2d');
    g.scale(SCALE, SCALE); g.translate(-bounds.x, -bounds.y);
    g.fillStyle = '#03060a'; g.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
    // 草皮条纹
    const n = 12;
    for (let k = 0; k < n; k++) {
      g.fillStyle = k % 2 ? '#0a2422' : '#0c2b28';
      g.fillRect((k * W) / n, 0, W / n + 1, H);
    }
    const sh = g.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, W * 0.65);
    sh.addColorStop(0, 'rgba(80,255,210,0.06)'); sh.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = sh; g.fillRect(0, 0, W, H);
    paintGround(g, W, H, 'soccer', seedOf(replay));
    // 球门
    for (const side of [0, 1]) {
      const c = col[side];
      const x0 = side === 0 ? -GD : W;
      g.fillStyle = withAlpha(c, 0.12);
      g.fillRect(x0, GT, GD, GB - GT);
      g.strokeStyle = withAlpha(c, 0.35); g.lineWidth = 1;
      for (let y = GT; y <= GB; y += 9) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + GD, y); g.stroke(); }
      for (let x = x0; x <= x0 + GD; x += 9) { g.beginPath(); g.moveTo(x, GT); g.lineTo(x, GB); g.stroke(); }
      g.strokeStyle = shade(c, 0.5); g.lineWidth = 3; g.shadowColor = c; g.shadowBlur = 14;
      g.beginPath();
      if (side === 0) { g.moveTo(0, GT); g.lineTo(-GD, GT); g.lineTo(-GD, GB); g.lineTo(0, GB); }
      else { g.moveTo(W, GT); g.lineTo(W + GD, GT); g.lineTo(W + GD, GB); g.lineTo(W, GB); }
      g.stroke();
      g.shadowBlur = 0;
    }
    // 场地线
    g.strokeStyle = 'rgba(220,255,248,0.6)'; g.lineWidth = 2.5; g.shadowColor = 'rgba(160,255,230,0.8)'; g.shadowBlur = 8;
    g.strokeRect(0, 0, W, H);
    g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
    g.beginPath(); g.arc(W / 2, H / 2, 72, 0, Math.PI * 2); g.stroke();
    for (const side of [0, 1]) {
      const sx = side === 0 ? 0 : W, dir = side === 0 ? 1 : -1;
      g.strokeRect(Math.min(sx, sx + dir * 150), 120, 150, H - 240);
      g.strokeRect(Math.min(sx, sx + dir * 56), GT - 34, 56, GB - GT + 68);
      g.beginPath(); g.arc(sx + dir * 150, H / 2, 50, side === 0 ? -Math.PI / 2 : Math.PI / 2, side === 0 ? Math.PI / 2 : (Math.PI * 3) / 2); g.stroke();
    }
    for (const [x, y, a0] of [[0, 0, 0], [W, 0, Math.PI / 2], [W, H, Math.PI], [0, H, -Math.PI / 2]]) {
      g.beginPath(); g.arc(x, y, 14, a0, a0 + Math.PI / 2); g.stroke();
    }
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(220,255,248,0.8)';
    g.beginPath(); g.arc(W / 2, H / 2, 4, 0, Math.PI * 2); g.fill();
    // 球门柱
    for (const [x, y, c] of [[0, GT, col[0]], [0, GB, col[0]], [W, GT, col[1]], [W, GB, col[1]]]) {
      drawGlow(g, x, y, 18, c, 0.6);
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
    }
    g.save(); g.translate(0, 0); vignette(g, W, H, 0.3); g.restore();
  }

  let spin = 0, lastI = -1;

  // 机甲傀儡：底座阴影、推进尾焰、分段装甲环（随速度转动）、朝向护目镜、胸口编号
  function drawMech(ctx, x, y, vx, vy, c, num, dash, time) {
    const a = Math.atan2(vy, vx);
    const sp = Math.hypot(vx, vy);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath(); ctx.ellipse(x + 3, y + 7, PR + 2, PR * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    drawGlow(ctx, x, y, dash ? 58 : 42, c, dash ? 0.65 : 0.35);
    // 推进尾焰
    if (sp > 0.8) {
      const L = Math.min(26, 6 + sp * 3) * (dash ? 1.6 : 1);
      const bx = x - Math.cos(a) * (PR - 2), by = y - Math.sin(a) * (PR - 2);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const fl = ctx.createLinearGradient(bx, by, bx - Math.cos(a) * L, by - Math.sin(a) * L);
      fl.addColorStop(0, 'rgba(255,240,200,0.9)'); fl.addColorStop(0.35, shade(c, 0.3)); fl.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fl;
      ctx.beginPath();
      ctx.moveTo(bx + Math.cos(a + Math.PI / 2) * 5, by + Math.sin(a + Math.PI / 2) * 5);
      ctx.lineTo(bx - Math.cos(a) * L + Math.sin(time * 40) * 1.5, by - Math.sin(a) * L);
      ctx.lineTo(bx + Math.cos(a - Math.PI / 2) * 5, by + Math.sin(a - Math.PI / 2) * 5);
      ctx.fill();
      ctx.restore();
    }
    // 机身
    const gr = ctx.createRadialGradient(x - 5, y - 6, 2, x, y, PR + 2);
    gr.addColorStop(0, shade(c, 0.6)); gr.addColorStop(0.55, c); gr.addColorStop(1, shade(c, -0.55));
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, y, PR, 0, Math.PI * 2); ctx.fill();
    // 分段装甲环：三段，随移动转动
    ctx.save();
    ctx.translate(x, y); ctx.rotate(time * (0.6 + sp * 0.25));
    ctx.strokeStyle = 'rgba(10,14,22,0.75)'; ctx.lineWidth = 3;
    for (let j = 0; j < 3; j++) { ctx.beginPath(); ctx.arc(0, 0, PR - 1.5, j * 2.094 + 0.25, j * 2.094 + 1.75); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1;
    for (let j = 0; j < 3; j++) { ctx.beginPath(); ctx.arc(0, 0, PR + 0.5, j * 2.094 + 0.35, j * 2.094 + 1.65); ctx.stroke(); }
    ctx.restore();
    // 核心舱
    ctx.fillStyle = 'rgba(4,8,14,0.9)';
    ctx.beginPath(); ctx.arc(x, y, PR - 6, 0, Math.PI * 2); ctx.fill();
    // 护目镜：朝运动方向的一道亮弧
    const fa = sp > 0.3 ? a : (num === '1' ? 0 : Math.PI);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = shade(c, 0.75); ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.shadowColor = c; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(x, y, PR - 3.5, fa - 0.55, fa + 0.55); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 13px Rajdhani, Bahnschrift, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(num, x, y + 1);
  }

  function draw(ctx, v) {
    const { f0, f1, a, i, time, fx } = v;
    ctx.drawImage(bg, bounds.x, bounds.y, bounds.w, bounds.h);
    const teamOf = (k) => (k < 2 ? 0 : 1);
    // 残影
    f0.p.forEach((p, k) => {
      if (!p[2]) return;
      for (let j = 1; j <= 4; j++) {
        const f = frames[Math.max(0, i - j * 2)];
        const q = f.p[k];
        drawGlow(ctx, q[0], q[1], PR * 1.8, col[teamOf(k)], 0.18 * (1 - j / 5));
      }
    });
    // 球轨迹
    const bx = lerp(f0.ba[0], f1.ba[0], a), by = lerp(f0.ba[1], f1.ba[1], a);
    const speed = Math.hypot(f1.ba[0] - f0.ba[0], f1.ba[1] - f0.ba[1]);
    if (i !== lastI) { spin += speed / BR; lastI = i; }
    if (speed > 6) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let j = 1; j <= 6; j++) {
        const p = frames[Math.max(0, i - j)].ba, q = frames[Math.max(0, i - j + 1)].ba;
        ctx.strokeStyle = `rgba(255,255,255,${0.32 * (1 - j / 7) * Math.min(1, speed / 16)})`;
        ctx.lineWidth = BR * 1.4 * (1 - j / 8);
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(j === 1 ? bx : q[0], j === 1 ? by : q[1]); ctx.stroke();
      }
      ctx.restore();
    }
    // 机甲
    f0.p.forEach((p, k) => {
      const q = f1.p[k];
      const x = lerp(p[0], q[0], a), y = lerp(p[1], q[1], a);
      drawMech(ctx, x, y, lerp(p[3], q[3], a), lerp(p[4], q[4], a), col[teamOf(k)], String((k % 2) + 1), p[2], time);
    });
    // 球
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.ellipse(bx + 3, by + 5, BR, BR * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    drawGlow(ctx, bx, by, 26 + speed, '#ffffff', 0.35 + Math.min(0.4, speed / 40));
    const gr = ctx.createRadialGradient(bx - 3, by - 3, 1, bx, by, BR);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#a9b6d4');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(bx, by, BR, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(bx, by, BR, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#1e2436';
    for (let k = 0; k < 3; k++) {
      const an = spin + (k * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.arc(bx + Math.cos(an) * 5, by + Math.sin(an * 0.7) * 5, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // 开球暂停时的倒计时环
    if (f0.z > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(W / 2, H / 2, 24, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * f0.z) / 45); ctx.stroke();
    }
    void fx;
  }

  function onEvent(ev, fx) {
    const team = (k) => (k < 2 ? 0 : 1);
    switch (ev.type) {
      case 'kick':
        fx.ring(ev.x, ev.y, ev.shot ? col[team(ev.who)] : '#ffffff', { r1: ev.shot ? 34 : 22, life: 0.28, width: ev.shot ? 3 : 2 });
        fx.burst(ev.x, ev.y, { n: ev.shot ? 10 : 5, color: '#ffffff', speed: [60, 220], life: [0.1, 0.3], kind: 'spark', size: [1, 2.2] });
        if (ev.shot) fx.shake(2.5);
        if (ev.contested) fx.text(ev.x, ev.y - 18, '争抢', '#ffffff', { size: 14 });
        break;
      case 'goal': {
        const c = col[ev.team];
        const gx = ev.team === 0 ? W + GD / 2 : -GD / 2;
        fx.flash(c, 0.35, 0.45);
        fx.shake(12);
        for (let k = 0; k < 4; k++) fx.burst(gx, (GT + GB) / 2, { n: 30, color: k % 2 ? c : '#ffffff', speed: [120, 460], life: [0.6, 1.4], kind: 'debris', size: [3, 6], drag: 1.4, gravity: 160, angle: ev.team === 0 ? Math.PI : 0, spread: 2.4 });
        fx.ring(gx, (GT + GB) / 2, c, { r1: 220, life: 0.8, width: 5 });
        return { banner: ev.own ? '乌龙球！' : '进球！', color: c };
      }
      case 'wall':
        fx.ring(ev.x, ev.y, '#bff7ff', { r1: 16, life: 0.2, width: 1.5 });
        break;
      case 'dash':
        fx.ring(ev.x, ev.y, col[team(ev.who)], { r1: 30, life: 0.3 });
        break;
      case 'bump':
        fx.burst(ev.x, ev.y, { n: 8, color: '#ffe9b0', speed: [60, 200], life: [0.1, 0.3], kind: 'spark', size: [1, 2] });
        break;
    }
    return null;
  }

  function describe(ev) {
    if (ev.type === 'goal') return { text: `${name(ev.team)} ${ev.own ? '收获乌龙球' : '进球'}！ ${ev.score[0]} : ${ev.score[1]}`, color: col[ev.team] };
    return null;
  }

  function hud(f) {
    return {
      players: [0, 1].map((k) => ({ text: k === 0 ? '进攻方向 →' : '← 进攻方向' })),
      center: `${f.s[0]} : ${f.s[1]}`,
    };
  }

  function markers(events) {
    return events.filter((e) => e.type === 'goal').map((e) => ({ t: e.t, color: col[e.team] }));
  }

  function reasonText(r) {
    if (r.reason === 'ko') return `率先打进 5 球（${r.scores.join(' : ')}）`;
    if (r.reason === 'timeout') return `时间到，比分 ${r.scores.join(' : ')}`;
    return `比分 ${r.scores.join(' : ')}`;
  }

  function reset() { spin = 0; lastI = -1; }

  return { bounds, background: '#03060a', draw, onEvent, describe, hud, markers, reasonText, reset };
}
