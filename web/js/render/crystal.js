import { paintGround, seedOf } from './terrain.js';
import { drawGlow, lerp, shade, withAlpha, vignette, makeStarRng } from '../fx.js';

// 灵晶矿湾：深海底色上的礁石、发光的灵晶簇、两座母港和前哨、拖着货量环的采集艇。
const PAD = 18;
const CRYSTAL = '#6fe7ff', CRYSTAL_HI = '#c7a2ff';

export default function crystalRenderer(replay) {
  const { w: GW, h: GH, cell: C, walls = [], veins = [], bases = [], init = [], cargo: CAP = 100 } = replay.header;
  const W = GW * C, H = GH * C;
  const ps = replay.players;
  const col = ps.map((p) => p.color);
  const name = (i) => ps[i]?.name || `P${i + 1}`;
  const bounds = { x: -PAD, y: -PAD, w: W + PAD * 2, h: H + PAD * 2 };
  const cx = (v) => v * C + C / 2;
  const wallSet = new Set(walls), veinSet = new Set(veins);

  // —— 背景：深海、细网格、礁石、灵脉符文 ——
  const SCALE = 2;
  const bg = document.createElement('canvas');
  bg.width = bounds.w * SCALE; bg.height = bounds.h * SCALE;
  {
    const g = bg.getContext('2d');
    g.scale(SCALE, SCALE); g.translate(PAD, PAD);
    g.fillStyle = '#04090d'; g.fillRect(-PAD, -PAD, bounds.w, bounds.h);
    const sea = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.72);
    sea.addColorStop(0, '#0b1a22'); sea.addColorStop(1, '#050b10');
    g.fillStyle = sea; g.fillRect(0, 0, W, H);
    paintGround(g, W, H, 'crystal', seedOf(replay));
    const rng = makeStarRng(replay.seed || 11);
    // 水纹
    g.strokeStyle = 'rgba(111,231,255,0.035)'; g.lineWidth = 1;
    for (let k = 0; k < 46; k++) {
      const y = rng() * H, x = rng() * W, len = 30 + rng() * 80;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + len / 2, y - 4, x + len, y); g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.045)';
    for (let y = 1; y < GH; y++) for (let x = 1; x < GW; x++) g.fillRect(x * C - 0.75, y * C - 0.75, 1.5, 1.5);
    // 双方母港一侧染上各自的颜色
    bases.forEach(([bx, by], o) => drawGlow(g, cx(bx), cx(by), 260, col[o], 0.06));
    // 礁石：带棱角的深色石块
    for (const k of walls) {
      const x = (k % GW) * C, y = Math.floor(k / GW) * C;
      const j = () => (rng() - 0.5) * 5;
      g.fillStyle = '#18222a';
      g.beginPath();
      g.moveTo(x + 2 + j(), y + 4 + j()); g.lineTo(x + C / 2 + j(), y + 1 + j()); g.lineTo(x + C - 2 + j(), y + 5 + j());
      g.lineTo(x + C - 1 + j(), y + C - 4 + j()); g.lineTo(x + C / 2 + j(), y + C - 1 + j()); g.lineTo(x + 3 + j(), y + C - 3 + j());
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(160,190,205,0.18)'; g.lineWidth = 1; g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.05)';
      g.beginPath(); g.moveTo(x + 6, y + 8); g.lineTo(x + C / 2, y + 5); g.lineTo(x + C - 8, y + 9); g.lineTo(x + C / 2, y + 12); g.closePath(); g.fill();
    }
    // 灵脉：淡紫色符文圈
    for (const k of veins) {
      const x = cx(k % GW), y = cx(Math.floor(k / GW));
      drawGlow(g, x, y, C * 1.4, CRYSTAL_HI, 0.12);
      g.strokeStyle = withAlpha(CRYSTAL_HI, 0.35); g.lineWidth = 1;
      g.setLineDash([2, 3]); g.beginPath(); g.arc(x, y, C * 0.46, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    }
    g.strokeStyle = 'rgba(232,184,74,0.42)'; g.lineWidth = 1.5;
    g.strokeRect(-3, -3, W + 6, H + 6);
    g.strokeStyle = 'rgba(232,184,74,0.12)'; g.lineWidth = 1;
    g.strokeRect(-8, -8, W + 16, H + 16);
    vignette(g, W, H, 0.35);
  }

  // —— 灵晶簇贴图：按量分 12 档 ——
  const LEVELS = 12;
  const sprites = [];
  for (let lv = 1; lv <= LEVELS; lv++) {
    const S = 3, size = C * S;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.scale(S, S);
    const k = lv / LEVELS;
    const tint = k > 0.75 ? CRYSTAL_HI : CRYSTAL;
    drawGlow(g, C / 2, C / 2, C * (0.35 + k * 0.4), tint, 0.18 + k * 0.32);
    const rng = makeStarRng(lv * 131 + 7);
    const n = 1 + Math.round(k * 4);
    for (let s = 0; s < n; s++) {
      const ox = C / 2 + (rng() - 0.5) * C * 0.45, oy = C / 2 + (rng() - 0.5) * C * 0.35 + 3;
      const h = C * (0.16 + k * 0.3) * (0.7 + rng() * 0.5), w = h * 0.38;
      const ang = (rng() - 0.5) * 0.9;
      g.save(); g.translate(ox, oy); g.rotate(ang);
      const body = g.createLinearGradient(-w, -h, w, 0);
      body.addColorStop(0, shade(tint, 0.55)); body.addColorStop(1, shade(tint, -0.35));
      g.fillStyle = body;
      g.beginPath(); g.moveTo(0, -h); g.lineTo(w, -h * 0.35); g.lineTo(w * 0.7, 0); g.lineTo(-w * 0.7, 0); g.lineTo(-w, -h * 0.35); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath(); g.moveTo(0, -h); g.lineTo(w * 0.35, -h * 0.4); g.lineTo(0, -h * 0.1); g.closePath(); g.fill();
      g.restore();
    }
    sprites.push(c);
  }

  // —— 每一帧的格子（帧里只记变化，这里还原成完整数组，跳转时直接取） ——
  const cells = [];
  let cur = Uint8Array.from(init.length ? init : new Array(GW * GH).fill(0));
  const addFrame = (f, idx) => {
    if (f.c) cur = Uint8Array.from(f.c);
    else if (f.d) { cur = cur.slice(); for (const [k, v] of f.d) cur[k] = v; }
    cells[idx] = cur;
  };
  replay.frames.forEach((f, idx) => addFrame(f, idx));
  const append = (f, evs, idx) => addFrame(f, idx);
  const cellsAt = (i) => cells[Math.min(i, cells.length - 1)] || cur;

  function drawHarbor(ctx, x, y, color, big, time) {
    const r = big ? C * 0.62 : C * 0.42;
    drawGlow(ctx, x, y, r * 2.6, color, big ? 0.35 : 0.22);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = shade(color, -0.55);
    ctx.strokeStyle = shade(color, 0.25); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.rect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = withAlpha(color, 0.55); ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]); ctx.lineDashOffset = -time * 8;
    ctx.beginPath(); ctx.arc(x, y, r + 5, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = shade(color, 0.5);
    ctx.beginPath(); ctx.arc(x, y, big ? 4 : 3, 0, Math.PI * 2); ctx.fill();
    // 母港灯塔：一束慢慢扫过的光
    if (big) {
      const ang = time * 0.9 + (color.length % 3);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const R = C * 3.2;
      const bg2 = ctx.createRadialGradient(x, y, 0, x, y, R);
      bg2.addColorStop(0, withAlpha(color, 0.35)); bg2.addColorStop(1, withAlpha(color, 0));
      ctx.fillStyle = bg2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, ang - 0.22, ang + 0.22); ctx.closePath(); ctx.fill();
      ctx.restore();
      drawGlow(ctx, x, y, 10, '#ffffff', 0.6 + 0.3 * Math.sin(time * 4));
    }
  }

  const shipsById = (f) => { const m = new Map(); for (const s of f.s) m.set(s[0], s); return m; };

  function draw(ctx, v) {
    const { i, a, f0, f1, time } = v;
    ctx.drawImage(bg, bounds.x, bounds.y, bounds.w, bounds.h);
    // 灵晶
    const cv = cellsAt(i);
    for (let k = 0; k < cv.length; k++) {
      const val = cv[k];
      if (!val || wallSet.has(k)) continue;
      const x = (k % GW) * C, y = Math.floor(k / GW) * C;
      // 零星的薄矿只画一粒小光点，免得满屏都是晶簇
      if (val < 40) {
        ctx.fillStyle = withAlpha(CRYSTAL, 0.1 + val / 100);
        ctx.fillRect(x + C / 2 - 1.5, y + C / 2 - 1.5, 3, 3);
        continue;
      }
      const lv = Math.max(1, Math.min(LEVELS, Math.ceil((val / 255) * LEVELS)));
      ctx.drawImage(sprites[lv - 1], x, y, C, C);
    }
    // 灵脉临近涨潮时闪一闪
    const tideEvery = replay.header.tideEvery || 60;
    const toTide = tideEvery - (f0.t % tideEvery);
    if (toTide <= 8 && f0.t > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 8);
      for (const k of veins) drawGlow(ctx, cx(k % GW), cx(Math.floor(k / GW)), C * (1 + pulse * 0.6), CRYSTAL_HI, 0.25 * pulse);
    }
    // 母港、前哨
    bases.forEach(([bx, by], o) => drawHarbor(ctx, cx(bx), cx(by), col[o], true, time));
    for (const [x, y, o] of f0.o || []) drawHarbor(ctx, cx(x), cx(y), col[o], false, time);
    // 采集艇：按 id 在两帧之间插值，朝着移动方向
    const next = f1 ? shipsById(f1) : null;
    for (const s of f0.s) {
      const [id, o, x0, y0, cargo0] = s;
      const n = next?.get(id);
      const x1 = n ? n[2] : x0, y1 = n ? n[3] : y0;
      const px = cx(lerp(x0, x1, a)), py = cx(lerp(y0, y1, a));
      const moving = x1 !== x0 || y1 !== y0;
      const ang = moving ? Math.atan2(y1 - y0, x1 - x0) : (memo.get(id) ?? (o ? Math.PI : 0));
      memo.set(id, ang);
      const c = col[o];
      const cargo = n ? lerp(cargo0, n[4], a) : cargo0;
      drawGlow(ctx, px, py, C * 0.75, c, 0.35);
      // 货量环
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(px, py, C * 0.4, 0, Math.PI * 2); ctx.stroke();
      if (cargo > 0) {
        ctx.strokeStyle = cargo >= CAP ? CRYSTAL_HI : CRYSTAL; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(px, py, C * 0.4, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * cargo) / CAP); ctx.stroke();
      }
      ctx.save();
      ctx.translate(px, py); ctx.rotate(ang);
      const L = C * 0.34;
      // 尾迹：两道向后张开的水纹
      if (moving) {
        ctx.strokeStyle = withAlpha('#bff6ff', 0.28); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-L * 0.6, -L * 0.45); ctx.quadraticCurveTo(-L * 1.4, -L * 0.7, -L * 2.2, -L * 1.1); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-L * 0.6, L * 0.45); ctx.quadraticCurveTo(-L * 1.4, L * 0.7, -L * 2.2, L * 1.1); ctx.stroke();
        ctx.fillStyle = withAlpha('#ffffff', 0.16);
        ctx.beginPath(); ctx.moveTo(-L * 0.8, -L * 0.35); ctx.lineTo(-L * 1.8, 0); ctx.lineTo(-L * 0.8, L * 0.35); ctx.closePath(); ctx.fill();
      }
      // 船体：深色船底 + 亮色甲板
      ctx.fillStyle = shade(c, -0.5);
      ctx.beginPath(); ctx.moveTo(L * 1.05, 0); ctx.quadraticCurveTo(L * 0.25, -L * 0.88, -L * 0.85, -L * 0.6); ctx.lineTo(-L * 0.85, L * 0.6); ctx.quadraticCurveTo(L * 0.25, L * 0.88, L * 1.05, 0); ctx.fill();
      const dk = ctx.createLinearGradient(0, -L * 0.6, 0, L * 0.6);
      dk.addColorStop(0, shade(c, 0.55)); dk.addColorStop(1, shade(c, -0.05));
      ctx.fillStyle = dk;
      ctx.beginPath(); ctx.moveTo(L * 0.85, 0); ctx.quadraticCurveTo(L * 0.2, -L * 0.66, -L * 0.7, -L * 0.45); ctx.lineTo(-L * 0.7, L * 0.45); ctx.quadraticCurveTo(L * 0.2, L * 0.66, L * 0.85, 0); ctx.fill();
      // 货舱里的灵晶
      const nC = Math.round((cargo / CAP) * 3);
      for (let j = 0; j < nC; j++) {
        const gx = -L * 0.45 + j * L * 0.32;
        ctx.fillStyle = j === 2 ? CRYSTAL_HI : CRYSTAL;
        ctx.beginPath(); ctx.moveTo(gx, -L * 0.28); ctx.lineTo(gx + L * 0.12, 0); ctx.lineTo(gx, L * 0.28); ctx.lineTo(gx - L * 0.12, 0); ctx.closePath(); ctx.fill();
      }
      // 驾驶舱
      ctx.fillStyle = '#0a1218';
      ctx.beginPath(); ctx.arc(L * 0.42, 0, L * 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = withAlpha('#dffbff', 0.9);
      ctx.beginPath(); ctx.arc(L * 0.48, -L * 0.05, L * 0.07, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  const memo = new Map();

  function onEvent(ev, fx) {
    const x = ev.x != null ? cx(ev.x) : W / 2, y = ev.y != null ? cx(ev.y) : H / 2;
    if (ev.type === 'build') { fx.ring(x, y, col[ev.who], { r0: 6, r1: C, life: 0.45, width: 2 }); return null; }
    if (ev.type === 'unload') { fx.text(x, y - C * 0.6, `+${ev.amount}`, CRYSTAL, { size: 13 }); return null; }
    if (ev.type === 'crash') {
      const c = ev.owners.every((o) => o === ev.owners[0]) ? col[ev.owners[0]] : '#ffffff';
      fx.explosion(x, y, c, 0.8);
      fx.burst(x, y, { n: 14 + Math.min(30, ev.spill / 6), color: CRYSTAL, speed: [40, 180], life: [0.3, 0.8], kind: 'spark', size: [1.2, 3] });
      fx.text(x, y - C * 0.7, '相撞', '#ffffff', { size: 14 });
      fx.shake(5);
      return null;
    }
    if (ev.type === 'outpost') {
      fx.ring(x, y, col[ev.who], { r0: 8, r1: C * 1.8, life: 0.7, width: 3 });
      fx.burst(x, y, { n: 22, color: col[ev.who], speed: [40, 160], life: [0.3, 0.7], kind: 'ember', size: [1.5, 3] });
      fx.text(x, y - C * 0.8, '前哨', shade(col[ev.who], 0.5), { size: 14 });
      return null;
    }
    if (ev.type === 'tide') {
      for (const k of veins) fx.ring(cx(k % GW), cx(Math.floor(k / GW)), CRYSTAL_HI, { r0: 4, r1: C * 2, life: 0.9, width: 2 });
      fx.flash(CRYSTAL_HI, 0.12, 0.5);
      return { banner: '灵脉涨潮', color: CRYSTAL_HI };
    }
    if (ev.type === 'eliminated') {
      fx.flash(col[ev.who], 0.2, 0.4);
      return { banner: `${name(ev.who)} 船队覆没`, color: col[1 - ev.who] };
    }
    return null;
  }

  function describe(ev) {
    if (ev.type === 'crash') {
      const who = [...new Set(ev.owners)].map(name).join('与');
      return { text: `${who} 的采集艇相撞${ev.spill ? `，洒落 ${ev.spill} 灵晶` : ''}`, color: '#ffffff' };
    }
    if (ev.type === 'outpost') return { text: `${name(ev.who)} 建起前哨`, color: col[ev.who] };
    if (ev.type === 'tide') return { text: '灵脉涨潮，四周灵晶上涨', color: CRYSTAL_HI };
    if (ev.type === 'unload' && ev.amount >= 100) return { text: `${name(ev.who)} 满载入库 +${ev.amount}`, color: shade(col[ev.who], 0.3) };
    if (ev.type === 'eliminated') return { text: `${name(ev.who)} 船队覆没`, color: '#ffffff' };
    return null;
  }

  function hud(f) {
    const n = [0, 0], load = [0, 0];
    for (const s of f.s) { n[s[1]]++; load[s[1]] += s[4]; }
    const sum = Math.max(1, f.b[0] + f.b[1]);
    return {
      players: [0, 1].map((k) => ({ bar: f.b[k] / sum, text: `库存 ${f.b[k]} · ${n[k]} 艇 · 在途 ${load[k]}`, dead: n[k] === 0 && f.b[k] < 150 })),
      center: `${f.b[0]} : ${f.b[1]}`,
    };
  }

  function markers(events) {
    return events.filter((e) => e.type === 'crash' || e.type === 'outpost' || e.type === 'tide' || e.type === 'eliminated')
      .map((e) => ({ t: e.t, color: e.type === 'tide' ? CRYSTAL_HI : e.type === 'crash' ? '#ffffff' : col[e.who] }));
  }

  function reasonText(r) {
    if (r.reason === 'ko') return '对手船队覆没、又造不起新艇';
    if (r.reason === 'timeout') return '300 回合结束，按库存判定';
    return '库存相同';
  }

  return { bounds, background: '#04090d', draw, onEvent, describe, hud, markers, reasonText, append };
}
