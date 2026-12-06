import { paintGround, seedOf } from './terrain.js';
import { drawGlow, roundRect, lerp, shade, withAlpha, vignette } from '../fx.js';

const C = 16, PAD = 16;

export default function cyclesRenderer(replay) {
  const { gw, gh, obstacles } = replay.header;
  const W = gw * C, H = gh * C;
  const ps = replay.players;
  const col = ps.map((p) => p.color);
  const name = (i) => ps[i]?.name || `P${i + 1}`;
  const bounds = { x: -PAD, y: -PAD, w: W + PAD * 2, h: H + PAD * 2 };
  const frames = replay.frames;

  // 每名玩家的轨迹点（按 tick）和死亡时间
  const trail = [0, 1].map(() => []);
  const deathTick = [Infinity, Infinity];
  const addFrame = (f) => {
    f.h.forEach((p, k) => {
      const arr = trail[k];
      const last = arr[arr.length - 1];
      if (!last || last.x !== p[0] || last.y !== p[1]) arr.push({ x: p[0], y: p[1], t: f.t, jump: p[3] });
      if (!p[2] && deathTick[k] === Infinity) deathTick[k] = f.t;
    });
  };
  frames.forEach(addFrame);
  const crashAt = [null, null];
  const addEvents = (evs) => { for (const e of evs) if (e.type === 'crash') crashAt[e.who] = e; };
  addEvents(replay.events);
  // 人类上场时帧是一帧一帧长出来的
  const append = (f, evs) => { addFrame(f); addEvents(evs); };

  // 背景
  const SCALE = 2;
  const bg = document.createElement('canvas');
  bg.width = bounds.w * SCALE; bg.height = bounds.h * SCALE;
  {
    const g = bg.getContext('2d');
    g.scale(SCALE, SCALE); g.translate(PAD, PAD);
    g.fillStyle = '#010207'; g.fillRect(-PAD, -PAD, bounds.w, bounds.h);
    const fl = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.7);
    fl.addColorStop(0, '#07101f'); fl.addColorStop(1, '#03060f');
    g.fillStyle = fl; g.fillRect(0, 0, W, H);
    g.lineWidth = 1;
    paintGround(g, W, H, 'cycles', seedOf(replay));
    for (let x = 0; x <= gw; x++) {
      g.strokeStyle = x % 5 === 0 ? 'rgba(62,232,255,0.11)' : 'rgba(62,232,255,0.045)';
      g.beginPath(); g.moveTo(x * C, 0); g.lineTo(x * C, H); g.stroke();
    }
    for (let y = 0; y <= gh; y++) {
      g.strokeStyle = y % 5 === 0 ? 'rgba(62,232,255,0.11)' : 'rgba(62,232,255,0.045)';
      g.beginPath(); g.moveTo(0, y * C); g.lineTo(W, y * C); g.stroke();
    }
    for (const [x, y] of obstacles) {
      drawGlow(g, x * C + C / 2, y * C + C / 2, 20, '#8fb4ff', 0.12);
    }
    for (const [x, y] of obstacles) {
      const gr = g.createLinearGradient(0, y * C, 0, y * C + C);
      gr.addColorStop(0, '#3a4a70'); gr.addColorStop(1, '#1c2640');
      g.fillStyle = gr;
      g.fillRect(x * C + 1, y * C + 1, C - 2, C - 2);
      g.strokeStyle = 'rgba(190,215,255,0.5)';
      g.strokeRect(x * C + 1.5, y * C + 1.5, C - 3, C - 3);
    }
    g.strokeStyle = 'rgba(62,232,255,0.8)'; g.lineWidth = 2.5;
    g.shadowColor = '#3ee8ff'; g.shadowBlur = 18;
    g.strokeRect(-2, -2, W + 4, H + 4);
    g.shadowBlur = 0;
    vignette(g, W, H, 0.45);
  }

  const cx = (v) => v * C + C / 2;

  function headPos(k, i, a) {
    const arr = trail[k];
    // 找到 t<=i 的最后一个点
    let lo = 0, hi = arr.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m].t <= i) lo = m; else hi = m - 1; }
    const p = arr[lo], q = arr[lo + 1];
    if (q && q.t === i + 1 && i + 1 <= deathTick[k]) {
      const lift = q.jump ? Math.sin(a * Math.PI) * 12 : 0;
      return { idx: lo, x: lerp(cx(p.x), cx(q.x), a), y: lerp(cx(p.y), cx(q.y), a) - lift, dx: Math.sign(q.x - p.x), dy: Math.sign(q.y - p.y), lift };
    }
    const prev = arr[lo - 1];
    return { idx: lo, x: cx(p.x), y: cx(p.y), dx: prev ? Math.sign(p.x - prev.x) : k === 0 ? 1 : -1, dy: prev ? Math.sign(p.y - prev.y) : 0, lift: 0 };
  }

  function strokeTrail(ctx, k, upto, head, alpha) {
    const arr = trail[k];
    const passes = [[11, 0.13, col[k]], [6, 0.45, col[k]], [2.2, 0.95, shade(col[k], 0.65)]];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const [w, al, c] of passes) {
      ctx.strokeStyle = withAlpha(c.startsWith('rgb') ? c : c, al * alpha);
      ctx.lineWidth = w;
      ctx.beginPath();
      let prev = null;
      for (let j = 0; j <= upto; j++) {
        const p = arr[j];
        if (!prev || Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y) > 1) ctx.moveTo(cx(p.x), cx(p.y));
        else ctx.lineTo(cx(p.x), cx(p.y));
        prev = p;
      }
      if (head && prev) {
        const q = arr[upto + 1];
        if (q && Math.abs(q.x - prev.x) + Math.abs(q.y - prev.y) === 1) ctx.lineTo(head.x, head.y);
      }
      ctx.stroke();
    }
    // 跃迁虚线弧
    ctx.setLineDash([3, 5]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = withAlpha(col[k], 0.6 * alpha);
    for (let j = 1; j <= upto; j++) {
      const p = arr[j - 1], q = arr[j];
      if (Math.abs(p.x - q.x) + Math.abs(p.y - q.y) > 1) {
        ctx.beginPath();
        ctx.moveTo(cx(p.x), cx(p.y));
        ctx.quadraticCurveTo((cx(p.x) + cx(q.x)) / 2, (cx(p.y) + cx(q.y)) / 2 - 18, cx(q.x), cx(q.y));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function draw(ctx, v) {
    const { i, a, time } = v;
    ctx.drawImage(bg, bounds.x, bounds.y, bounds.w, bounds.h);
    for (let k = 0; k < 2; k++) {
      const dead = i >= deathTick[k];
      const head = headPos(k, i, a);
      let alpha = 1;
      if (dead) {
        const since = (i - deathTick[k] + a) / replay.tickRate;
        alpha = Math.max(0.18, 1 - since * 0.9) * (since < 1 ? 0.6 + 0.4 * Math.abs(Math.sin(since * 40)) : 1);
      }
      strokeTrail(ctx, k, head.idx, dead ? null : head, alpha);
      if (!dead) {
        drawGlow(ctx, head.x, head.y, 34, col[k], 0.85);
        ctx.save();
        ctx.translate(head.x, head.y);
        ctx.rotate(Math.atan2(head.dy, head.dx));
        // 光轨摩托：车头灯光锥、前后发光轮、楔形车身、座舱
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const cone = ctx.createLinearGradient(8, 0, 46, 0);
        cone.addColorStop(0, withAlpha(col[k], 0.35)); cone.addColorStop(1, withAlpha(col[k], 0));
        ctx.fillStyle = cone;
        ctx.beginPath(); ctx.moveTo(8, -2); ctx.lineTo(46, -11); ctx.lineTo(46, 11); ctx.lineTo(8, 2); ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        roundRect(ctx, -10, -4, 21, 9, 4); ctx.fill();
        for (const wx of [-6.5, 6.5]) {
          ctx.strokeStyle = shade(col[k], 0.6); ctx.lineWidth = 1.6;
          ctx.shadowColor = col[k]; ctx.shadowBlur = 6;
          ctx.beginPath(); ctx.ellipse(wx, 0, 3.6, 3.6, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.shadowBlur = 0;
        }
        const bodyG = ctx.createLinearGradient(0, -4, 0, 4);
        bodyG.addColorStop(0, shade(col[k], 0.85)); bodyG.addColorStop(0.5, shade(col[k], 0.2)); bodyG.addColorStop(1, shade(col[k], -0.4));
        ctx.fillStyle = bodyG;
        ctx.beginPath(); ctx.moveTo(-10, -2.6); ctx.lineTo(4, -3.4); ctx.lineTo(11, 0); ctx.lineTo(4, 3.4); ctx.lineTo(-10, 2.6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(10,16,26,0.9)';
        ctx.beginPath(); ctx.ellipse(1, 0, 3.8, 1.8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(10, 0, 1.4, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        if (head.lift) drawGlow(ctx, head.x, head.y + head.lift, 14, '#000000', 0.2);
      }
    }
    // 碰撞点闪烁
    for (let k = 0; k < 2; k++) {
      const e = crashAt[k];
      if (e && i >= e.t) {
        const s = (i - e.t + a) / replay.tickRate;
        if (s < 2.5) drawGlow(ctx, cx(e.x), cx(e.y), 30 + s * 10, '#ffffff', Math.max(0, 0.6 - s * 0.25));
      }
    }
    void time;
  }

  function onEvent(ev, fx) {
    if (ev.type === 'crash') {
      const x = cx(ev.x), y = cx(ev.y);
      fx.explosion(x, y, col[ev.who], 1.1);
      fx.burst(x, y, { n: 40, color: col[ev.who], speed: [60, 340], life: [0.4, 1.2], kind: 'debris', size: [2, 5], drag: 1.6 });
      fx.flash(col[ev.who], 0.25, 0.3);
      fx.shake(14);
      return { banner: '撞毁！', color: col[ev.who] };
    }
    if (ev.type === 'jump') {
      fx.ring(cx(ev.fromX), cx(ev.fromY), col[ev.who], { r1: 30, life: 0.35 });
      fx.ring(cx(ev.x), cx(ev.y), '#ffffff', { r1: 40, life: 0.45 });
      fx.burst(cx(ev.x), cx(ev.y), { n: 14, color: col[ev.who], speed: [40, 200], life: [0.2, 0.5], kind: 'ember', size: [2, 4] });
      fx.text(cx(ev.x), cx(ev.y) - 20, '跃迁', '#ffffff', { size: 16 });
    }
    return null;
  }

  function describe(ev) {
    if (ev.type === 'crash') return { text: `${name(ev.who)} ${ev.cause}`, color: col[ev.who] };
    if (ev.type === 'jump') return { text: `${name(ev.who)} 跃迁！`, color: col[ev.who] };
    return null;
  }

  function hud(f) {
    return {
      players: [0, 1].map((k) => {
        const n = trail[k].filter((p) => p.t <= f.t).length;
        return { text: `光轨 ${n}`, pips: [0, 1, 2].map((j) => j < f.h[k][4]), dead: !f.h[k][2] };
      }),
      center: null,
    };
  }

  function markers(events) {
    return events.filter((e) => e.type === 'crash' || e.type === 'jump').map((e) => ({ t: e.t, color: e.type === 'crash' ? '#ffffff' : col[e.who] }));
  }

  function reasonText(r) {
    if (r.reason === 'ko') return '对手撞毁出局';
    if (r.reason === 'timeout') return '双方都活到了最后';
    return '同一时刻双双撞毁';
  }

  return { bounds, background: '#010207', draw, onEvent, describe, hud, markers, reasonText, append };
}
