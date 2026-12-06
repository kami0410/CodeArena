import { paintGround, seedOf } from './terrain.js';
import { drawGlow, lerp, shade, withAlpha, vignette, makeStarRng } from '../fx.js';

const PAD = 18;
const NEUTRAL = '#7b7f8c';
const NAMES = ['北辰', '天枢', '天璇', '天玑', '天权', '玉衡', '开阳', '摇光', '太微', '紫微', '天市', '轩辕', '织女', '河鼓', '角宿', '心宿', '箕宿', '斗宿', '虚宿', '危宿', '室宿', '壁宿', '奎宿', '娄宿', '胃宿', '昴宿', '毕宿', '觜宿', '参宿', '井宿'];

export default function planetsRenderer(replay) {
  const { w: W, h: H, planets: PL, homes = [] } = replay.header;
  const ps = replay.players;
  const col = ps.map((p) => p.color);
  const name = (i) => ps[i]?.name || `P${i + 1}`;
  const colorOf = (o) => (o >= 0 ? col[o] : NEUTRAL);
  const bounds = { x: -PAD, y: -PAD, w: W + PAD * 2, h: H + PAD * 2 };
  const pname = (id) => (homes[0] === id ? `${name(0)}的母星` : homes[1] === id ? `${name(1)}的母星` : NAMES[id % NAMES.length]);
  const growthOf = (id) => PL[id][2];

  // 背景：深空、星点、两团冷暖星云、细金框
  const SCALE = 2;
  const bg = document.createElement('canvas');
  bg.width = bounds.w * SCALE; bg.height = bounds.h * SCALE;
  {
    const g = bg.getContext('2d');
    g.scale(SCALE, SCALE); g.translate(PAD, PAD);
    g.fillStyle = '#05060a'; g.fillRect(-PAD, -PAD, bounds.w, bounds.h);
    const base = g.createRadialGradient(W / 2, H / 2, 30, W / 2, H / 2, W * 0.75);
    base.addColorStop(0, '#0e1018'); base.addColorStop(1, '#06070b');
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    paintGround(g, W, H, 'planets', seedOf(replay));
    // 两侧星云染上双方的颜色
    const [h0, h1] = homes;
    if (h0 != null && PL[h0]) drawGlow(g, PL[h0][0], PL[h0][1], 420, col[0], 0.07);
    if (h1 != null && PL[h1]) drawGlow(g, PL[h1][0], PL[h1][1], 420, col[1], 0.07);
    drawGlow(g, W * 0.5, H * 0.5, 360, '#e8b84a', 0.035);
    const rng = makeStarRng(replay.seed || 7);
    for (let k = 0; k < 420; k++) {
      const x = rng() * W, y = rng() * H, b = rng();
      g.fillStyle = `rgba(${220 + b * 35 | 0},${215 + b * 30 | 0},${200 + b * 40 | 0},${0.15 + b * 0.55})`;
      const s = b > 0.94 ? 1.6 : b > 0.7 ? 1.1 : 0.7;
      g.fillRect(x, y, s, s);
      if (b > 0.985) drawGlow(g, x, y, 7, '#fff4da', 0.35);
    }
    // 航线网：每颗星连最近的 3 颗，很淡
    g.strokeStyle = 'rgba(232,184,74,0.05)'; g.lineWidth = 1;
    PL.forEach((a, i) => {
      const near = PL.map((b, j) => [j, Math.hypot(a[0] - b[0], a[1] - b[1])]).filter(([j]) => j !== i).sort((x, y) => x[1] - y[1]).slice(0, 3);
      for (const [j] of near) if (j > i || !near.some(([q]) => q === j)) { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(PL[j][0], PL[j][1]); g.stroke(); }
    });
    g.strokeStyle = 'rgba(232,184,74,0.35)'; g.lineWidth = 1.2;
    g.strokeRect(-6, -6, W + 12, H + 12);
    g.strokeStyle = 'rgba(232,184,74,0.12)';
    g.strokeRect(-10, -10, W + 20, H + 20);
    vignette(g, W, H, 0.4);
  }

  // 星球本体贴图：按（星球、阵营）缓存
  const spriteCache = new Map();
  function planetSprite(id, owner) {
    const key = `${id}|${owner}`;
    let c = spriteCache.get(key);
    if (c) return c;
    const r = PL[id][3];
    const S = 3, size = Math.ceil((r + 3) * 2 * S);
    c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.scale(S, S);
    const o = r + 3;
    const base = colorOf(owner);
    g.save();
    g.beginPath(); g.arc(o, o, r, 0, Math.PI * 2); g.clip();
    const body = g.createRadialGradient(o - r * 0.35, o - r * 0.4, r * 0.1, o, o, r * 1.05);
    body.addColorStop(0, shade(base, owner >= 0 ? 0.35 : 0.15));
    body.addColorStop(0.55, shade(base, owner >= 0 ? -0.25 : -0.35));
    body.addColorStop(1, shade(base, -0.78));
    g.fillStyle = body; g.fillRect(0, 0, o * 2, o * 2);
    // 云带
    const rng = makeStarRng(id * 977 + 13);
    const tilt = (rng() - 0.5) * 0.9;
    g.translate(o, o); g.rotate(tilt);
    for (let k = 0; k < 5; k++) {
      const y = (rng() * 2 - 1) * r * 0.9, hgt = r * (0.08 + rng() * 0.16);
      g.fillStyle = withAlpha(k % 2 ? '#000000' : '#ffffff', 0.06 + rng() * 0.08);
      g.beginPath(); g.ellipse(0, y, r * 1.3, hgt, 0, 0, Math.PI * 2); g.fill();
    }
    g.rotate(-tilt); g.translate(-o, -o);
    // 地貌：大块大陆/陨石坑（无主星更像荒芜岩球）
    for (let k = 0; k < 6 + Math.floor(r / 4); k++) {
      const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * r * 0.85, cr = r * (0.08 + rng() * 0.22);
      const px = o + Math.cos(a) * d, py = o + Math.sin(a) * d;
      if (owner < 0 || k % 3 === 0) {
        g.fillStyle = 'rgba(0,0,0,0.16)'; g.beginPath(); g.arc(px, py, cr, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.1)'; g.lineWidth = 0.5; g.beginPath(); g.arc(px, py, cr, Math.PI * 0.9, Math.PI * 1.7); g.stroke();
      } else {
        g.fillStyle = withAlpha(shade(base, rng() > 0.5 ? 0.25 : -0.4), 0.35);
        g.beginPath(); g.ellipse(px, py, cr * 1.6, cr, rng() * 3, 0, Math.PI * 2); g.fill();
      }
    }
    // 明暗交界
    const term = g.createLinearGradient(o - r, o - r, o + r, o + r);
    term.addColorStop(0, 'rgba(0,0,0,0)'); term.addColorStop(0.6, 'rgba(0,0,0,0.1)'); term.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = term; g.fillRect(0, 0, o * 2, o * 2);
    // 有主星球：背光面的城市灯火
    if (owner >= 0) {
      for (let k = 0; k < 10 + r; k++) {
        const a = Math.PI * 0.05 + rng() * Math.PI * 0.45, d = r * (0.35 + rng() * 0.6);
        g.fillStyle = withAlpha(rng() > 0.3 ? '#ffd890' : shade(base, 0.7), 0.5 + rng() * 0.5);
        g.beginPath(); g.arc(o + Math.cos(a) * d, o + Math.sin(a) * d, 0.35 + rng() * 0.5, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
    // 大气层：外缘一圈柔光
    const atm = g.createRadialGradient(o, o, r * 0.92, o, o, r + 3);
    atm.addColorStop(0, withAlpha(owner >= 0 ? shade(base, 0.4) : '#aab0c0', 0));
    atm.addColorStop(0.45, withAlpha(owner >= 0 ? shade(base, 0.4) : '#aab0c0', owner >= 0 ? 0.35 : 0.12));
    atm.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = atm; g.beginPath(); g.arc(o, o, r + 3, 0, Math.PI * 2); g.fill();
    // 边缘高光
    g.strokeStyle = withAlpha(owner >= 0 ? shade(base, 0.5) : '#c9ccd6', owner >= 0 ? 0.75 : 0.35);
    g.lineWidth = 1.2;
    g.beginPath(); g.arc(o, o, r - 0.6, Math.PI * 0.95, Math.PI * 1.75); g.stroke();
    spriteCache.set(key, c);
    return c;
  }

  // 每个星球的归属变化时刻，用来做占领闪光
  const lastFlip = PL.map(() => []);
  const addFrame = (f, idx) => {
    if (!idx) return;
    const prev = replay.frames[idx - 1];
    f.p.forEach((p, id) => { if (p[0] !== prev.p[id][0]) lastFlip[id].push(f.t); });
  };
  replay.frames.forEach(addFrame);
  const append = (f, evs, idx) => addFrame(f, idx);
  const flipAge = (id, i) => {
    const arr = lastFlip[id];
    for (let k = arr.length - 1; k >= 0; k--) if (arr[k] <= i) return i - arr[k];
    return Infinity;
  };

  function fleetPos(fl, a) {
    const [, , , from, to, total, left] = fl;
    const A = PL[from], B = PL[to];
    const span = Math.max(1, total - 1);
    const prog = Math.min(1, Math.max(0, (total - 1 - left + a) / span));
    const ang = Math.atan2(B[1] - A[1], B[0] - A[0]);
    const sx = A[0] + Math.cos(ang) * A[3], sy = A[1] + Math.sin(ang) * A[3];
    const ex = B[0] - Math.cos(ang) * (B[3] + 4), ey = B[1] - Math.sin(ang) * (B[3] + 4);
    return { x: lerp(sx, ex, prog), y: lerp(sy, ey, prog), ang, ex, ey, prog };
  }

  function draw(ctx, v) {
    const { i, a, f0, f1, time } = v;
    ctx.drawImage(bg, bounds.x, bounds.y, bounds.w, bounds.h);

    // 航迹：舰队到目标的虚线
    ctx.save();
    ctx.setLineDash([2, 6]);
    ctx.lineWidth = 1;
    for (const fl of f0.f) {
      const p = fleetPos(fl, a);
      ctx.strokeStyle = withAlpha(col[fl[1]], 0.22);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.ex, p.ey); ctx.stroke();
    }
    ctx.restore();

    // 星球
    for (let id = 0; id < PL.length; id++) {
      const [x, y, g, r] = PL[id];
      const [owner, ships0] = f0.p[id];
      const ships1 = f1 ? f1.p[id][1] : ships0;
      const c = colorOf(owner);
      const isHome = homes.includes(id);
      drawGlow(ctx, x, y, r * 2.6, c, owner >= 0 ? 0.32 : 0.1);
      // 轨道环 + 产量刻点
      ctx.strokeStyle = withAlpha(owner >= 0 ? c : '#9aa0ad', owner >= 0 ? 0.35 : 0.16);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, r + 7, 0, Math.PI * 2); ctx.stroke();
      for (let k = 0; k < g; k++) {
        const ang = -Math.PI / 2 + (k - (g - 1) / 2) * 0.32 + (owner >= 0 ? time * 0.25 : 0);
        ctx.fillStyle = owner >= 0 ? shade(c, 0.4) : '#a9adb8';
        ctx.beginPath(); ctx.arc(x + Math.cos(ang) * (r + 7), y + Math.sin(ang) * (r + 7), 2, 0, Math.PI * 2); ctx.fill();
      }
      if (isHome) {
        ctx.strokeStyle = withAlpha(c, 0.5); ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.arc(x, y, r + 13, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      const spr = planetSprite(id, owner);
      const ringed = r >= 13 && (id * 7919) % 3 === 0;
      const ringCol = owner >= 0 ? shade(c, 0.35) : '#b9bdc8';
      const ringArc = (from, to) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(-0.42 + (id % 5) * 0.08);
        for (const [rr, w, al] of [[r * 1.55, 2.4, 0.45], [r * 1.78, 1.2, 0.3], [r * 1.38, 0.8, 0.25]]) {
          ctx.strokeStyle = withAlpha(ringCol, al); ctx.lineWidth = w;
          ctx.beginPath(); ctx.ellipse(0, 0, rr, rr * 0.3, 0, from, to); ctx.stroke();
        }
        ctx.restore();
      };
      if (ringed) ringArc(Math.PI, Math.PI * 2);
      ctx.drawImage(spr, x - r - 3, y - r - 3, (r + 3) * 2, (r + 3) * 2);
      if (ringed) ringArc(0, Math.PI);
      if (isHome) {
        const ma = time * 0.6 + id, mr = r + 19;
        const mx = x + Math.cos(ma) * mr, my = y + Math.sin(ma) * mr * 0.55;
        const mg = ctx.createRadialGradient(mx - 1, my - 1, 0.3, mx, my, 3.4);
        mg.addColorStop(0, '#f2f0ea'); mg.addColorStop(1, '#4a4c58');
        ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(mx, my, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      // 刚被占领：白色冲击环
      const age = flipAge(id, i) + a;
      if (age < 6) {
        const k = age / 6;
        ctx.strokeStyle = withAlpha('#ffffff', 0.7 * (1 - k));
        ctx.lineWidth = 2.5 * (1 - k) + 0.5;
        ctx.beginPath(); ctx.arc(x, y, r + 4 + k * 26, 0, Math.PI * 2); ctx.stroke();
      }
      // 兵力
      const n = Math.round(lerp(ships0, ships1, a));
      const fs = Math.max(11, Math.min(18, r * 0.62));
      ctx.font = `700 ${fs}px Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(String(n), x, y + 1);
      ctx.fillStyle = owner >= 0 ? '#ffffff' : '#d9dbe2';
      ctx.fillText(String(n), x, y + 1);
    }

    // 舰队
    for (const fl of f0.f) {
      const [, owner, ships] = fl;
      const p = fleetPos(fl, a);
      const c = col[owner];
      const s = 3.2 + Math.log2(ships + 1) * 1.25;
      drawGlow(ctx, p.x, p.y, s * 3.4, c, 0.55);
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.ang);
      // 编队：船越多，僚机越多（V 字队形），每艘都有引擎尾焰
      const n = Math.min(5, 1 + Math.floor(Math.log2(ships + 1) / 1.3));
      const slots = [[0, 0, 1]];
      for (let k = 1; k < n; k++) { const side = k % 2 ? -1 : 1, row = Math.ceil(k / 2); slots.push([-row * s * 1.5, side * row * s * 1.25, 0.62]); }
      for (const [ox, oy, sc] of slots) {
        const ss = s * sc, fl = 0.75 + 0.25 * Math.sin(time * 30 + ox + oy + owner);
        const tail = ctx.createLinearGradient(ox - ss * 4.2 * fl, 0, ox, 0);
        tail.addColorStop(0, withAlpha(c, 0)); tail.addColorStop(0.7, withAlpha(c, 0.55)); tail.addColorStop(1, 'rgba(255,255,255,0.9)');
        ctx.fillStyle = tail;
        ctx.beginPath(); ctx.moveTo(ox - ss * 4.2 * fl, oy); ctx.lineTo(ox - ss * 0.4, oy - ss * 0.32); ctx.lineTo(ox - ss * 0.4, oy + ss * 0.32); ctx.closePath(); ctx.fill();
        const hg = ctx.createLinearGradient(ox, oy - ss * 0.7, ox, oy + ss * 0.7);
        hg.addColorStop(0, shade(c, 0.65)); hg.addColorStop(0.5, shade(c, 0.2)); hg.addColorStop(1, shade(c, -0.4));
        ctx.fillStyle = hg;
        ctx.beginPath(); ctx.moveTo(ox + ss * 1.2, oy); ctx.lineTo(ox - ss * 0.15, oy - ss * 0.32); ctx.lineTo(ox - ss * 0.75, oy - ss * 0.78);
        ctx.lineTo(ox - ss * 0.42, oy); ctx.lineTo(ox - ss * 0.75, oy + ss * 0.78); ctx.lineTo(ox - ss * 0.15, oy + ss * 0.32); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 0.6; ctx.stroke();
        ctx.fillStyle = 'rgba(200,240,255,0.95)';
        ctx.beginPath(); ctx.ellipse(ox + ss * 0.35, oy, ss * 0.28, ss * 0.13, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      if (ships >= 8) {
        ctx.font = '600 10px Bahnschrift, "Segoe UI", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.strokeText(String(ships), p.x, p.y - s - 7);
        ctx.fillStyle = shade(c, 0.6);
        ctx.fillText(String(ships), p.x, p.y - s - 7);
      }
    }
  }

  function onEvent(ev, fx) {
    const P = PL[ev.planet];
    if (ev.type === 'capture') {
      const c = colorOf(ev.who);
      fx.ring(P[0], P[1], c, { r0: P[3], r1: P[3] + 46, life: 0.6, width: 3 });
      fx.burst(P[0], P[1], { n: 18 + P[2] * 4, color: c, speed: [40, 200], life: [0.3, 0.8], kind: 'ember', size: [1.5, 3.5] });
      if (ev.prev >= 0 && ev.who >= 0) {
        fx.text(P[0], P[1] - P[3] - 16, '夺取', '#ffffff', { size: 15 });
        fx.shake(homes.includes(ev.planet) ? 12 : 5);
        if (homes.includes(ev.planet)) {
          fx.explosion(P[0], P[1], c, 1.3);
          fx.flash(c, 0.2, 0.35);
          return { banner: '母星陷落！', color: c };
        }
      } else if (ev.who >= 0) fx.text(P[0], P[1] - P[3] - 14, `+${P[2]}`, shade(c, 0.5), { size: 13 });
      return null;
    }
    if (ev.type === 'battle') {
      const k = Math.min(2, 0.4 + ev.size / 80);
      fx.burst(P[0], P[1], { n: Math.round(10 + k * 16), color: '#ffe3a8', speed: [60, 260 * k], life: [0.2, 0.55], kind: 'spark', size: [1.2, 2.6] });
      if (ev.size >= 60) fx.shake(4 + k * 3);
      return null;
    }
    if (ev.type === 'eliminated') {
      fx.flash(col[ev.who], 0.25, 0.4);
      fx.shake(16);
      return { banner: `${name(ev.who)} 全军覆没`, color: col[1 - ev.who] };
    }
    return null;
  }

  function describe(ev) {
    if (ev.type === 'capture' && ev.who >= 0) {
      if (ev.prev >= 0) return { text: `${name(ev.who)} 夺下 ${pname(ev.planet)}`, color: col[ev.who] };
      if (growthOf(ev.planet) >= 3) return { text: `${name(ev.who)} 占领 ${pname(ev.planet)}（产量 ${growthOf(ev.planet)}）`, color: col[ev.who] };
      return null;
    }
    if (ev.type === 'launch') return { text: `${name(ev.who)} 派出 ${ev.ships} 艘 → ${pname(ev.to)}`, color: shade(col[ev.who], 0.3) };
    if (ev.type === 'eliminated') return { text: `${name(ev.who)} 全军覆没`, color: '#ffffff' };
    return null;
  }

  function totals(f) {
    const t = [0, 1].map(() => ({ ships: 0, planets: 0, growth: 0 }));
    f.p.forEach(([o, s], id) => { if (o >= 0) { t[o].ships += s; t[o].planets++; t[o].growth += PL[id][2]; } });
    for (const fl of f.f) t[fl[1]].ships += fl[2];
    return t;
  }

  function hud(f) {
    const t = totals(f);
    const sum = Math.max(1, t[0].ships + t[1].ships);
    return {
      players: [0, 1].map((k) => ({ bar: t[k].ships / sum, text: `${t[k].planets} 星 · ${t[k].ships} 舰 · +${t[k].growth}`, dead: t[k].planets === 0 && !f.f.some((fl) => fl[1] === k) })),
      center: `${t[0].ships} : ${t[1].ships}`,
    };
  }

  function markers(events) {
    return events.filter((e) => (e.type === 'capture' && e.prev >= 0 && e.who >= 0) || e.type === 'eliminated').map((e) => ({ t: e.t, color: e.type === 'eliminated' ? '#ffffff' : col[e.who] }));
  }

  function reasonText(r) {
    if (r.reason === 'ko') return '对手失去了全部星球与舰队';
    if (r.reason === 'timeout') return '400 回合结束，按总兵力判定';
    return '兵力相同，或同时覆灭';
  }

  return { bounds, background: '#05060a', draw, onEvent, describe, hud, markers, reasonText, append };
}
