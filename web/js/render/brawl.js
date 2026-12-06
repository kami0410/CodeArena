import snakeRenderer from './snake.js';
import { shade, withAlpha } from '../fx.js';

// 毒沼乱斗：画面沿用灵蛇毒沼（四条蛇一起画），右边加一块实时名次牌。
const PANEL = 300;
const MEDAL = ['#ffd36b', '#d9e2ef', '#e0995a', '#7d8597'];

export default function brawlRenderer(replay) {
  const base = snakeRenderer(replay);
  const ps = replay.players;
  const col = ps.map((p) => p.color);
  const name = (i) => ps[i]?.name || `P${i + 1}`;
  const { gw } = replay.header;
  const C = 40, W = gw * C;
  const b = base.bounds;
  const bounds = { x: b.x, y: b.y, w: b.w + PANEL, h: b.h };
  // 每帧还活着的蛇；死亡回合记下来算名次
  const deathAt = new Map();
  for (const e of replay.events || []) if (e.type === 'death') deathAt.set(e.who, e.t);
  const lenOf = (s) => (s.length - 2) / 2;

  function standings(f) {
    const rows = f.s.map((s, k) => ({ k, alive: !!s[0], len: lenOf(s), hp: s[1], dt: deathAt.get(k) ?? Infinity }));
    rows.sort((a, b2) => (b2.alive - a.alive) || (a.alive ? b2.len - a.len || b2.hp - a.hp : b2.dt - a.dt || b2.len - a.len));
    return rows;
  }

  function drawPanel(ctx, f, time) {
    const x0 = W + 30, y0 = 6, w = PANEL - 40;
    ctx.save();
    ctx.fillStyle = 'rgba(10,10,14,0.82)';
    ctx.strokeStyle = 'rgba(232,184,74,0.35)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect?.(x0, y0, w, 70 + f.s.length * 92, 10); ctx.fill(); ctx.stroke();
    ctx.font = '700 20px system-ui, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e8b84a';
    ctx.fillText('实时名次', x0 + 16, y0 + 28);
    const alive = f.s.filter((s) => s[0]).length;
    ctx.font = '600 15px system-ui, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText(`存活 ${alive} / ${f.s.length}`, x0 + w - 16, y0 + 28);
    standings(f).forEach((r, i) => {
      const y = y0 + 60 + i * 92;
      ctx.globalAlpha = r.alive ? 1 : 0.45;
      ctx.fillStyle = withAlpha(col[r.k], 0.12);
      ctx.fillRect(x0 + 10, y, w - 20, 82);
      ctx.fillStyle = col[r.k]; ctx.fillRect(x0 + 10, y, 5, 82);
      ctx.font = '800 30px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = MEDAL[i] || '#888';
      ctx.fillText(String(i + 1), x0 + 36, y + 30);
      ctx.font = '700 19px system-ui, "Microsoft YaHei", sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = shade(col[r.k], 0.35);
      const nm = name(r.k);
      ctx.fillText(nm.length > 9 ? `${nm.slice(0, 9)}…` : nm, x0 + 60, y + 24);
      ctx.font = '600 15px system-ui, "Microsoft YaHei", sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillText(r.alive ? `长度 ${r.len} · 血 ${r.hp}` : `出局 · 长度 ${r.len}`, x0 + 60, y + 52);
      if (r.alive) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x0 + 60, y + 68, w - 86, 5);
        ctx.fillStyle = r.hp < 30 ? '#ff6b5e' : col[r.k]; ctx.fillRect(x0 + 60, y + 68, ((w - 86) * r.hp) / 100, 5);
      }
      ctx.globalAlpha = 1;
    });
    ctx.restore();
  }

  function draw(ctx, v) {
    ctx.fillStyle = '#07080b';
    ctx.fillRect(b.x + b.w, bounds.y, PANEL, bounds.h);
    base.draw(ctx, v);
    drawPanel(ctx, v.f0, v.time);
  }

  function onEvent(ev, fx) {
    const r = base.onEvent(ev, fx);
    if (ev.type === 'death' && r) {
      const place = (ev.left ?? 0) + 1;
      return { banner: `${name(ev.who)} 出局 · 第 ${place} 名`, color: col[ev.who] };
    }
    return r;
  }

  function describe(ev) {
    if (ev.type === 'death') {
      const killer = ev.by != null ? `（${name(ev.by)}）` : '';
      return { text: `${name(ev.who)} ${ev.cause}${killer}，剩 ${ev.left} 条`, color: col[ev.who] };
    }
    return base.describe(ev);
  }

  // 顶部 HUD 只放中间的存活数；四人名次在画面右侧的牌子上
  function hud(f) {
    const alive = f.s.filter((s) => s[0]).length;
    return { players: [], center: `存活 ${alive}` };
  }

  function reasonText(r) {
    if (r.reason === 'ko') return '活到了最后';
    if (r.reason === 'timeout') return '600 回合到时，比长度';
    return '同归于尽';
  }

  return { ...base, bounds, draw, onEvent, describe, hud, reasonText };
}
