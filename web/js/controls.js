// 人类操作：把键盘和鼠标换成和 AI 程序一模一样的动作对象，裁判程序分不出是谁交的。
// 每种模式一个控制器：keydown/keyup/mouse… 收集输入，action() 在每个 tick 交出这一回合的动作，
// drawOverlay() 在场地上画准星、选中框这些只有人需要的提示。
import { withAlpha } from './fx.js';

const DIRKEY = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
const VEC = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const wrap = (a) => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 画面上插值后的位置（帧里 [x, y, …]），提示图形要跟着画面走，不能跳到最新一帧
function lerpAt(fr, key, i) {
  const a = fr.f0?.[key]?.[i], b = fr.f1?.[key]?.[i] || a;
  return a ? { x: a[0] + (b[0] - a[0]) * fr.a, y: a[1] + (b[1] - a[1]) * fr.a } : null;
}
function lerpBall(fr) {
  const a = fr.f0?.ba, b = fr.f1?.ba || a;
  return a ? { x: a[0] + (b[0] - a[0]) * fr.a, y: a[1] + (b[1] - a[1]) * fr.a } : null;
}

export function makeControls(modeId, live) {
  const C = { snake: SnakeControls, cycles: CyclesControls, bomb: BombControls, tank: TankControls, soccer: SoccerControls, planets: PlanetsControls, crystal: CrystalControls, relic: RelicControls }[modeId];
  return new C(live);
}

// 按住的方向键，后按的优先；松开后退回还按着的那个
class HeldDirs {
  constructor() { this.order = []; }
  down(d) { this.order = this.order.filter((x) => x !== d); this.order.push(d); }
  up(d) { this.order = this.order.filter((x) => x !== d); }
  get last() { return this.order[this.order.length - 1] || null; }
  vector() {
    let x = 0, y = 0;
    for (const d of this.order) { x += VEC[d][0]; y += VEC[d][1]; }
    const n = Math.hypot(x, y);
    return n ? [x / n, y / n] : [0, 0];
  }
  clear() { this.order = []; }
}

// —— 贪吃蛇：转向排队，快速连按两下也不会丢 ——
class SnakeControls {
  constructor(live) { this.live = live; this.queue = []; }
  get keys() { return new Set(Object.keys(DIRKEY)); }
  help = [['↑ ↓ ← →', '转向（WASD 也行）'], ['Esc', '暂停']];
  tip = '可以提前连按两三下，会按顺序转弯';
  cur(world) { return world.snakes[this.live.me].dir; }
  keydown(code) {
    const d = DIRKEY[code];
    if (!d) return;
    const last = this.queue[this.queue.length - 1] || this.cur(this.live.world);
    if (d === last || d === OPP[last] || this.queue.length >= 3) return;
    this.queue.push(d);
  }
  action(world) { return this.queue.shift() || this.cur(world); }
}

// —— 光轮：同样排队转向，空格跳过一格 ——
class CyclesControls extends SnakeControls {
  get keys() { return new Set([...Object.keys(DIRKEY), 'Space', 'KeyJ']); }
  help = [['↑ ↓ ← →', '转向（WASD 也行）'], ['空格', '跳过一格（每局 3 次）'], ['Esc', '暂停']];
  tip = '空格可以跳过前面一格墙或光带';
  cur(world) { return world.players[this.live.me].dir; }
  keydown(code) {
    if (code === 'Space' || code === 'KeyJ') { this.jump = true; return; }
    super.keydown(code);
  }
  action(world) {
    const dir = this.queue.shift() || this.cur(world);
    const jump = !!this.jump;
    this.jump = false;
    return { dir, jump };
  }
}

// —— 爆破迷宫：按住走、点一下也走一格，空格放炸弹 ——
class BombControls {
  constructor(live) { this.live = live; this.held = new HeldDirs(); this.tap = null; this.bomb = false; }
  get keys() { return new Set([...Object.keys(DIRKEY), 'Space', 'KeyJ']); }
  help = [['↑ ↓ ← →', '移动（WASD 也行）'], ['空格', '放炸弹'], ['Esc', '暂停']];
  tip = '按住方向键一直走，空格放炸弹，记得躲开十字火焰';
  keydown(code) {
    if (code === 'Space' || code === 'KeyJ') { this.bomb = true; return; }
    const d = DIRKEY[code];
    if (d) { this.held.down(d); this.tap = d; }
  }
  keyup(code) { const d = DIRKEY[code]; if (d) this.held.up(d); }
  releaseAll() { this.held.clear(); }
  action() {
    const move = this.held.last || this.tap;
    this.tap = null;
    const bomb = this.bomb;
    this.bomb = false;
    return move ? { move, bomb } : { bomb };
  }
}

// —— 坦克：WASD 往哪个方向按车就往哪开（自动转车身），鼠标瞄准，左键/空格开火 ——
const TANK_TURN = 0.16, GUN_CD = 14;
class TankControls {
  constructor(live) { this.live = live; this.held = new HeldDirs(); this.mouse = null; this.firing = false; this.boost = false; this.back = false; }
  get keys() { return new Set([...Object.keys(DIRKEY), 'Space', 'ShiftLeft', 'ShiftRight']); }
  help = [['W A S D', '朝这个方向开'], ['鼠标', '瞄准'], ['左键 空格', '开火（按住连发）'], ['Shift 右键', '冲刺'], ['Esc', '暂停']];
  tip = '车身会自动转向你按的方向；炮塔跟着鼠标走，子弹会在墙上反弹';
  cursor = 'none';
  keydown(code) {
    if (code === 'Space') this.firing = this.fireTap = true;
    else if (code === 'ShiftLeft' || code === 'ShiftRight') this.boost = true;
    else { const d = DIRKEY[code]; if (d) this.held.down(d); }
  }
  keyup(code) {
    if (code === 'Space') this.firing = this.mouseFire = false;
    else { const d = DIRKEY[code]; if (d) this.held.up(d); }
  }
  mousemove(p) { this.mouse = p; }
  mousedown(p, e) { this.mouse = p; if (e.button === 0) this.mouseFire = this.fireTap = true; else if (e.button === 2) this.boost = true; }
  mouseup(p, e) { if (e.button === 0) this.mouseFire = false; }
  releaseAll() { this.held.clear(); this.firing = this.mouseFire = false; }
  action(world, me) {
    const t = world.tanks[me];
    const a = {};
    const [vx, vy] = this.held.vector();
    if (vx || vy) {
      const want = Math.atan2(vy, vx);
      const fwd = wrap(want - t.angle), bwd = wrap(want - t.angle - Math.PI);
      // 目标在身后就倒车，带一点滞回，免得在 90° 附近来回切
      const goBack = this.back ? Math.abs(bwd) < Math.abs(fwd) + 0.5 : Math.abs(bwd) + 0.5 < Math.abs(fwd);
      this.back = goBack;
      const d = goBack ? bwd : fwd;
      a.steer = clamp(d / TANK_TURN, -1, 1);
      a.throttle = (goBack ? -1 : 1) * Math.max(0.15, Math.cos(d));
    } else this.back = false;
    if (this.mouse) a.aim = Math.atan2(this.mouse.y - t.y, this.mouse.x - t.x);
    // 点得很快（两个 tick 之间就松开了）也算开一枪
    if (this.firing || this.mouseFire || this.fireTap) a.fire = true;
    if (t.gunCd === 0) this.fireTap = false; // 还在装填就留到装好那一刻再开
    if (this.boost) { a.boost = true; this.boost = false; }
    return a;
  }
  drawOverlay(ctx, fr, time) {
    const w = this.live.world, me = this.live.me, t = w.tanks[me];
    const color = this.live.cfg.players[me].color;
    if (!this.mouse || !t.alive) return;
    const { x, y } = this.mouse;
    const pos = lerpAt(fr, 'k', me) || t;
    const tur = fr.f0?.k?.[me]?.[3] ?? t.turret;
    ctx.save();
    // 炮口方向的虚线：看得出炮塔还差多少没转过来
    ctx.strokeStyle = withAlpha(color, 0.28);
    ctx.setLineDash([6, 8]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pos.x + Math.cos(tur) * 30, pos.y + Math.sin(tur) * 30);
    ctx.lineTo(pos.x + Math.cos(tur) * 150, pos.y + Math.sin(tur) * 150);
    ctx.stroke();
    ctx.setLineDash([]);
    // 准星 + 装填进度环
    const ready = 1 - t.gunCd / GUN_CD;
    ctx.strokeStyle = withAlpha('#ffffff', 0.85);
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.stroke();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.beginPath(); ctx.moveTo(x + dx * 6, y + dy * 6); ctx.lineTo(x + dx * 16, y + dy * 16); ctx.stroke(); }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ready); ctx.stroke();
    if (t.boostCd > 0) {
      ctx.fillStyle = withAlpha('#ffffff', 0.5);
      ctx.font = '600 10px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(`冲刺 ${Math.ceil(t.boostCd / 20)}s`, x, y + 30);
    }
    void time;
    ctx.restore();
  }
}

// —— 机甲足球：控制离球近的那台（Q 手动切换），另一台交给老兵程序 ——
const KICK_REACH = 16 + 9 + 6;
class SoccerControls {
  constructor(live) { this.live = live; this.held = new HeldDirs(); this.mouse = null; this.kickBuf = 0; this.autoKick = false; this.dash = false; this.slot = 0; this.manualAt = -1e9; }
  get keys() { return new Set([...Object.keys(DIRKEY), 'Space', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'Tab', 'KeyE']); }
  help = [['W A S D', '跑动'], ['鼠标', '瞄准踢球方向'], ['左键 空格', '朝鼠标踢'], ['E 右键', '朝球门踢'], ['Shift', '冲刺'], ['Q', '换人'], ['Esc', '暂停']];
  tip = '你控制带光圈的那台，另一台由老兵程序陪你踢';
  cursor = 'crosshair';
  keydown(code) {
    if (code === 'Space') this.kickBuf = 6;
    else if (code === 'KeyE') { this.kickBuf = 6; this.autoKick = true; }
    else if (code === 'ShiftLeft' || code === 'ShiftRight') this.dash = true;
    else if (code === 'KeyQ' || code === 'Tab') { this.slot = 1 - this.slot; this.manualAt = this.live.world.tick; }
    else { const d = DIRKEY[code]; if (d) this.held.down(d); }
  }
  keyup(code) { const d = DIRKEY[code]; if (d) this.held.up(d); }
  mousemove(p) { this.mouse = p; }
  mousedown(p, e) { this.mouse = p; this.kickBuf = 6; this.autoKick = e.button === 2; }
  releaseAll() { this.held.clear(); }
  pick(world, me) {
    // 离球更近的那台自动接管；手动换人后 1.5 秒内不自动切
    if (world.tick - this.manualAt < 30) return;
    const b = world.ball;
    const d = [0, 1].map((s) => { const p = world.players[me * 2 + s]; return Math.hypot(p.x - b.x, p.y - b.y); });
    if (d[1 - this.slot] + 50 < d[this.slot]) this.slot = 1 - this.slot;
  }
  action(world, me, { mate }) {
    this.pick(world, me);
    const team = Array.isArray(mate) ? mate.map((x) => (x && typeof x === 'object' ? x : {})) : [{}, {}];
    while (team.length < 2) team.push({});
    const p = world.players[me * 2 + this.slot], b = world.ball;
    const [vx, vy] = this.held.vector();
    // 第二队的动作会被裁判左右镜像，这里先镜像回去，保证屏幕上按哪就往哪
    const a = { move: { x: me ? -vx : vx, y: vy } };
    if (this.dash) { a.dash = true; this.dash = false; }
    if (this.kickBuf > 0) {
      this.kickBuf--;
      if (Math.hypot(b.x - p.x, b.y - p.y) <= KICK_REACH + 2) {
        if (this.autoKick || !this.mouse) a.kick = true;
        else {
          const ang = Math.atan2(this.mouse.y - b.y, this.mouse.x - b.x);
          a.kick = me ? Math.PI - ang : ang;
        }
        this.kickBuf = 0;
        this.autoKick = false;
      }
    }
    team[this.slot] = a;
    return team;
  }
  drawOverlay(ctx, fr, time) {
    const w = this.live.world, me = this.live.me;
    const color = this.live.cfg.players[me].color;
    const k = me * 2 + this.slot;
    const p = lerpAt(fr, 'p', k) || w.players[k];
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.65 + Math.sin(time * 6) * 0.25;
    ctx.beginPath(); ctx.arc(p.x, p.y, 25, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(p.x, p.y - 30); ctx.lineTo(p.x - 6, p.y - 40); ctx.lineTo(p.x + 6, p.y - 40); ctx.closePath(); ctx.fill();
    const b = lerpBall(fr) || w.ball;
    if (this.mouse && Math.hypot(b.x - p.x, b.y - p.y) < 90) {
      const ang = Math.atan2(this.mouse.y - b.y, this.mouse.x - b.x);
      ctx.strokeStyle = withAlpha('#ffffff', 0.5);
      ctx.setLineDash([5, 7]);
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x + Math.cos(ang) * 120, b.y + Math.sin(ang) * 120); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
}

// —— 星球争霸：点自己的星球选中，再点目标派兵；拖拽也行。数字键调派兵比例 ——
class PlanetsControls {
  constructor(live) { this.live = live; this.sel = new Set(); this.frac = 0.5; this.orders = []; this.mouse = null; this.drag = null; }
  get keys() { return new Set(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'KeyA', 'Space']); }
  help = [['左键', '选中自己的星球 / 点目标派兵'], ['拖拽', '从星球拖到目标'], ['Shift', '多选'], ['A', '全选'], ['1–9 0', '派出 10%–100%'], ['右键', '取消选中'], ['Esc', '暂停']];
  tip = '先点你的星球，再点要打的星球；滚轮或数字键调整派出比例';
  cursor = 'pointer';
  planetAt(p) {
    let best = null, bd = Infinity;
    for (const pl of this.live.world.planets) {
      const d = Math.hypot(pl.x - p.x, pl.y - p.y);
      if (d < pl.radius + 14 && d < bd) { best = pl; bd = d; }
    }
    return best;
  }
  keydown(code) {
    const m = code.match(/^Digit(\d)$/);
    if (m) { this.frac = m[1] === '0' ? 1 : Number(m[1]) / 10; return; }
    if (code === 'KeyA') for (const pl of this.live.world.planets) if (pl.owner === this.live.me) this.sel.add(pl.id);
  }
  wheel(dy) { this.frac = clamp(Math.round((this.frac + (dy < 0 ? 0.1 : -0.1)) * 10) / 10, 0.1, 1); }
  mousemove(p) { this.mouse = p; if (this.drag) this.drag.moved ||= Math.hypot(p.x - this.drag.x, p.y - this.drag.y) > 12; }
  mousedown(p, e) {
    this.mouse = p;
    const me = this.live.me;
    if (e.button === 2) { this.sel.clear(); return; }
    const pl = this.planetAt(p);
    if (!pl) { if (!e.shiftKey) this.sel.clear(); return; }
    if (pl.owner !== me || (e.ctrlKey && this.sel.size)) { this.send(pl.id); return; } // 打别人，或 Ctrl+点自己的星球增援
    if (e.shiftKey) { if (this.sel.has(pl.id)) this.sel.delete(pl.id); else this.sel.add(pl.id); return; }
    if (!this.sel.has(pl.id)) { this.sel.clear(); this.sel.add(pl.id); }
    this.drag = { from: pl.id, x: p.x, y: p.y, moved: false };
  }
  mouseup(p) {
    const d = this.drag;
    this.drag = null;
    if (!d?.moved) return;
    const pl = this.planetAt(p);
    if (pl && pl.id !== d.from) this.send(pl.id);
  }
  send(to) {
    for (const from of this.sel) if (from !== to) this.orders.push({ from, to, frac: this.frac });
  }
  releaseAll() { this.drag = null; }
  action(world, me) {
    // 丢掉已经不归我的星球
    for (const id of [...this.sel]) if (world.planets[id].owner !== me) this.sel.delete(id);
    const out = [];
    for (const o of this.orders.splice(0)) {
      const from = world.planets[o.from];
      if (from.owner !== me) continue;
      const ships = Math.max(1, Math.floor(from.ships * o.frac));
      if (ships <= from.ships) out.push({ from: o.from, to: o.to, ships });
    }
    return out;
  }
  drawOverlay(ctx, fr, time) {
    const w = this.live.world, me = this.live.me;
    const color = this.live.cfg.players[me].color;
    ctx.save();
    for (const id of this.sel) {
      const pl = w.planets[id];
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.7 + Math.sin(time * 5) * 0.25;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -time * 20;
      ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.radius + 9, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    const hover = this.mouse && this.planetAt(this.mouse);
    if (hover && !this.sel.has(hover.id)) {
      ctx.strokeStyle = withAlpha('#ffffff', 0.55);
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(hover.x, hover.y, hover.radius + 7, 0, Math.PI * 2); ctx.stroke();
    }
    // 瞄准线：每个选中的星球连到目标，标出这次要派多少
    const target = hover && (!this.sel.has(hover.id) || this.drag?.moved) ? hover : null;
    const tx = target ? target.x : this.drag?.moved ? this.mouse.x : null;
    if (tx != null && this.sel.size) {
      const ty = target ? target.y : this.mouse.y;
      let total = 0;
      for (const id of this.sel) {
        const pl = w.planets[id];
        if (target && pl.id === target.id) continue;
        total += Math.max(1, Math.floor(pl.ships * this.frac));
        const ang = Math.atan2(ty - pl.y, tx - pl.x);
        const ex = tx - Math.cos(ang) * ((target?.radius || 0) + 8), ey = ty - Math.sin(ang) * ((target?.radius || 0) + 8);
        ctx.strokeStyle = withAlpha(color, 0.7);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(pl.x + Math.cos(ang) * (pl.radius + 4), pl.y + Math.sin(ang) * (pl.radius + 4)); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - Math.cos(ang - 0.4) * 10, ey - Math.sin(ang - 0.4) * 10); ctx.lineTo(ex - Math.cos(ang + 0.4) * 10, ey - Math.sin(ang + 0.4) * 10); ctx.closePath(); ctx.fill();
      }
      if (target && total) {
        ctx.font = '700 13px system-ui';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        ctx.fillText(`派 ${total}`, target.x, target.y - target.radius - 14);
      }
    }
    if (this.mouse) {
      ctx.font = '700 11px system-ui';
      ctx.textAlign = 'left';
      ctx.fillStyle = withAlpha('#ffffff', 0.75);
      ctx.fillText(`${Math.round(this.frac * 100)}%`, this.mouse.x + 14, this.mouse.y + 18);
    }
    ctx.restore();
  }
}

// —— 灵晶矿湾：艇默认自己采矿回港；点艇选中、再点格子指派去那里采；B 开关自动造艇，O 建前哨 ——
class CrystalControls {
  constructor(live) { this.live = live; this.sel = new Set(); this.targets = new Map(); this.homeNow = new Set(); this.outpost = new Set(); this.autoBuild = true; this.mouse = null; }
  get keys() { return new Set(['KeyA', 'KeyB', 'KeyO', 'KeyH', 'Space']); }
  help = [['左键', '选中自己的艇 / 点格子指派去采'], ['Shift', '多选'], ['A', '全选'], ['H', '选中的艇立刻回港'], ['O', '选中的艇改建前哨'], ['B', '自动造艇 开/关'], ['右键', '取消选中'], ['Esc', '暂停']];
  tip = '艇会自己采矿回港；点艇再点格子可以指派矿点，B 开关自动造艇';
  cursor = 'pointer';
  get C() { return this.live.world?.cell || 30; }
  cellOf(p) { const C = 30; return [Math.floor(p.x / C), Math.floor(p.y / C)]; }
  shipAt(p) {
    const w = this.live.world, [x, y] = this.cellOf(p);
    return w.ships.find((s) => s.owner === this.live.me && s.x === x && s.y === y) || null;
  }
  keydown(code) {
    const w = this.live.world, me = this.live.me;
    if (code === 'KeyA') for (const s of w.ships) if (s.owner === me) this.sel.add(s.id);
    if (code === 'KeyB') this.autoBuild = !this.autoBuild;
    if (code === 'KeyH') for (const id of this.sel) { this.homeNow.add(id); this.targets.delete(id); }
    if (code === 'KeyO') for (const id of this.sel) this.outpost.add(id);
  }
  mousemove(p) { this.mouse = p; }
  mousedown(p, e) {
    this.mouse = p;
    if (e.button === 2) { this.sel.clear(); return; }
    const s = this.shipAt(p);
    if (s) {
      if (e.shiftKey) { if (this.sel.has(s.id)) this.sel.delete(s.id); else this.sel.add(s.id); }
      else { this.sel.clear(); this.sel.add(s.id); }
      return;
    }
    const [x, y] = this.cellOf(p), w = this.live.world;
    if (x < 0 || y < 0 || x >= 32 || y >= 20 || w.wall[y * 32 + x]) return;
    for (const id of this.sel) { this.targets.set(id, y * 32 + x); this.homeNow.delete(id); }
  }
  mouseup() {}
  releaseAll() {}
  action(world, me) {
    const Wd = 32, Ht = 20, N = Wd * Ht;
    const mine = world.ships.filter((s) => s.owner === me);
    const alive = new Set(mine.map((s) => s.id));
    for (const set of [this.sel, this.homeNow, this.outpost]) for (const id of [...set]) if (!alive.has(id)) set.delete(id);
    for (const id of [...this.targets.keys()]) if (!alive.has(id)) this.targets.delete(id);
    const DIRS = [['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]];
    const ok = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Ht && !world.wall[y * Wd + x];
    const bfs = (srcs) => {
      const d = new Int16Array(N).fill(-1), q = [];
      for (const k of srcs) if (d[k] < 0) { d[k] = 0; q.push(k); }
      for (let h = 0; h < q.length; h++) {
        const k = q[h], x = k % Wd, y = (k / Wd) | 0;
        for (const [, dx, dy] of DIRS) { const nx = x + dx, ny = y + dy; if (!ok(nx, ny)) continue; const nk = ny * Wd + nx; if (d[nk] < 0) { d[nk] = d[k] + 1; q.push(nk); } }
      }
      return d;
    };
    const depots = [world.bases[me][1] * Wd + world.bases[me][0], ...world.outposts.filter((o) => o.owner === me).map((o) => o.y * Wd + o.x)];
    const home = bfs(depots);
    const moves = {}, reserved = new Set(), claimed = new Set();
    // 还没轮到的自己人站着的格子不能进（它可能原地不动，进去就相撞）
    const waiting = new Map(mine.map((s) => [s.y * Wd + s.x, s.id]));
    const stepTo = (s, field) => {
      const k = s.y * Wd + s.x;
      let best = null;
      for (const [dir, dx, dy] of DIRS) {
        const nx = s.x + dx, ny = s.y + dy;
        if (!ok(nx, ny)) continue;
        const nk = ny * Wd + nx;
        if (field[nk] < 0 || field[nk] >= field[k] || reserved.has(nk) || (waiting.has(nk) && waiting.get(nk) !== s.id)) continue;
        if (!best || field[nk] < best[0]) best = [field[nk], dir, nk];
      }
      if (best) { moves[s.id] = best[1]; reserved.add(best[2]); } else { moves[s.id] = 'X'; reserved.add(k); }
    };
    // 原地采的先占格子
    const order = [...mine].sort((a, b) => b.cargo - a.cargo);
    for (const s of order) {
      const k = s.y * Wd + s.x;
      waiting.delete(k);
      if (this.outpost.has(s.id)) { this.outpost.delete(s.id); moves[s.id] = 'O'; continue; }
      const tgt = this.targets.get(s.id);
      if (this.homeNow.has(s.id)) { if (depots.includes(k)) this.homeNow.delete(s.id); else { stepTo(s, home); continue; } }
      if (s.cargo >= 90) { stepTo(s, home); continue; }
      if (tgt != null && tgt !== k) { stepTo(s, bfs([tgt])); continue; }
      if (tgt === k && (world.crystal[k] < 5)) this.targets.delete(s.id);
      if (world.crystal[k] >= (tgt === k ? 1 : 20) && !claimed.has(k) && !reserved.has(k)) { moves[s.id] = 'X'; reserved.add(k); claimed.add(k); continue; }
      // 自动：去最近的富矿
      const d = bfs([k]);
      let best = -1, bd = 1e9;
      for (let i = 0; i < N; i++) if (world.crystal[i] >= 40 && d[i] >= 0 && !claimed.has(i) && d[i] < bd) { bd = d[i]; best = i; }
      if (best < 0) { if (s.cargo) stepTo(s, home); else { moves[s.id] = 'X'; reserved.add(k); } continue; }
      claimed.add(best);
      stepTo(s, bfs([best]));
    }
    const baseK = depots[0];
    const build = this.autoBuild && world.banks[me] >= 150 && mine.length < 12 && world.tick < 240 && !reserved.has(baseK);
    return { moves, build };
  }
  drawOverlay(ctx, fr, time) {
    const w = this.live.world, me = this.live.me, C = 30;
    const color = this.live.cfg.players[me].color;
    ctx.save();
    for (const s of w.ships) {
      if (s.owner !== me) continue;
      const x = s.x * C + C / 2, y = s.y * C + C / 2;
      const tgt = this.targets.get(s.id);
      if (tgt != null) {
        const tx = (tgt % 32) * C + C / 2, ty = Math.floor(tgt / 32) * C + C / 2;
        ctx.strokeStyle = withAlpha(color, 0.5); ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
        ctx.strokeRect(tx - C / 2 + 3, ty - C / 2 + 3, C - 6, C - 6);
      }
      if (this.sel.has(s.id)) {
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.globalAlpha = 0.7 + Math.sin(time * 5) * 0.25;
        ctx.setLineDash([5, 4]); ctx.lineDashOffset = -time * 16;
        ctx.beginPath(); ctx.arc(x, y, C * 0.55, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
    }
    if (this.mouse) {
      const [mx, my] = this.cellOf(this.mouse);
      ctx.strokeStyle = withAlpha('#ffffff', 0.35); ctx.lineWidth = 1;
      ctx.strokeRect(mx * C + 1, my * C + 1, C - 2, C - 2);
    }
    ctx.font = '700 12px system-ui'; ctx.textAlign = 'left';
    ctx.fillStyle = withAlpha('#ffffff', 0.7);
    ctx.fillText(`自动造艇：${this.autoBuild ? '开' : '关'}（B）`, 6, -6);
    ctx.restore();
  }
}

// —— 遗迹迷雾：点选斥候、点格子派过去；没命令的自动去抢最近的遗迹，贴身的敌人自动打 ——
class RelicControls {
  constructor(live) {
    this.live = live; this.sel = new Set(); this.targets = new Map(); this.hold = new Set(); this.flare = false; this.auto = true; this.mouse = null;
    live.renderer?.setFog?.(live.me);
  }
  get keys() { return new Set(['KeyA', 'KeyF', 'KeyH', 'KeyG', 'KeyT', 'Digit1', 'Digit2', 'Digit3', 'Digit4']); }
  help = [['左键', '选中斥候 / 点格子派过去'], ['Shift', '多选'], ['1–4 / A', '选第几名 / 全选'], ['G', '选中的原地驻守'], ['H', '选中的回营地养伤'], ['F', '照明弹（全图 3 回合）'], ['T', '自动抢遗迹 开/关'], ['右键', '取消选中'], ['Esc', '暂停']];
  tip = '贴身的敌人会自动攻击；没命令的斥候自动去抢最近的遗迹，F 照明弹看清全图';
  cursor = 'pointer';
  mine() { const w = this.live.world; return w.units.filter((u) => u.owner === this.live.me); }
  cellOf(p) { return [Math.floor(p.x / 30), Math.floor(p.y / 30)]; }
  keydown(code) {
    const me = this.mine();
    if (code === 'KeyA') for (const u of me) if (!u.dead) this.sel.add(u.id);
    if (code.startsWith('Digit')) { const u = me[Number(code.slice(5)) - 1]; if (u) { this.sel.clear(); this.sel.add(u.id); } }
    if (code === 'KeyF') this.flare = true;
    if (code === 'KeyT') this.auto = !this.auto;
    if (code === 'KeyG') for (const id of this.sel) { this.hold.add(id); this.targets.delete(id); }
    if (code === 'KeyH') { const [bx, by] = this.live.world.bases[this.live.me]; for (const id of this.sel) { this.targets.set(id, by * 26 + bx); this.hold.delete(id); } }
  }
  mousemove(p) { this.mouse = p; }
  mousedown(p, e) {
    this.mouse = p;
    if (e.button === 2) { this.sel.clear(); return; }
    const [x, y] = this.cellOf(p), w = this.live.world;
    const u = this.mine().find((s) => !s.dead && s.x === x && s.y === y);
    if (u) {
      if (e.shiftKey) { if (this.sel.has(u.id)) this.sel.delete(u.id); else this.sel.add(u.id); }
      else { this.sel.clear(); this.sel.add(u.id); }
      return;
    }
    if (x < 0 || y < 0 || x >= 26 || y >= 16 || w.wall[y * 26 + x]) return;
    for (const id of this.sel) { this.targets.set(id, y * 26 + x); this.hold.delete(id); }
  }
  mouseup() {}
  releaseAll() {}
  action(world, me) {
    const Wd = 26, Ht = 16, N = Wd * Ht;
    const DIRS = [['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]];
    const ok = (x, y) => x >= 0 && y >= 0 && x < Wd && y < Ht && !world.wall[y * Wd + x];
    const bfs = (src) => {
      const d = new Int16Array(N).fill(-1), q = [src]; d[src] = 0;
      for (let h = 0; h < q.length; h++) {
        const k = q[h], x = k % Wd, y = (k / Wd) | 0;
        for (const [, dx, dy] of DIRS) { const nx = x + dx, ny = y + dy; if (!ok(nx, ny)) continue; const nk = ny * Wd + nx; if (d[nk] < 0) { d[nk] = d[k] + 1; q.push(nk); } }
      }
      return d;
    };
    // 只用自己看得见的信息：贴身（距离 1）的敌人一定在视野里
    const foes = world.units.filter((u) => u.owner !== me && !u.dead);
    const mine = world.units.filter((u) => u.owner === me);
    for (const u of mine) if (u.dead) { this.sel.delete(u.id); this.targets.delete(u.id); this.hold.delete(u.id); }
    const moves = {}, taken = new Set(mine.filter((u) => !u.dead).map((u) => u.y * Wd + u.x));
    const claimed = new Set();
    const stepTo = (u, goal) => {
      const d = bfs(goal), k = u.y * Wd + u.x;
      let best = null;
      for (const [dir, dx, dy] of DIRS) {
        const nx = u.x + dx, ny = u.y + dy;
        if (!ok(nx, ny)) continue;
        const nk = ny * Wd + nx;
        if (d[nk] < 0 || d[nk] >= d[k] || taken.has(nk)) continue;
        if (!best || d[nk] < best[0]) best = [d[nk], dir, nk];
      }
      if (best) { moves[u.id] = best[1]; taken.delete(k); taken.add(best[2]); } else moves[u.id] = 'X';
    };
    for (const u of mine) {
      if (u.dead) continue;
      const k = u.y * Wd + u.x;
      const foe = foes.filter((f) => Math.abs(f.x - u.x) + Math.abs(f.y - u.y) === 1).sort((a, b) => a.hp - b.hp)[0];
      if (foe) { moves[u.id] = foe.x > u.x ? 'E' : foe.x < u.x ? 'W' : foe.y > u.y ? 'S' : 'N'; continue; }
      const tgt = this.targets.get(u.id);
      if (tgt != null) { if (tgt === k) { this.targets.delete(u.id); this.hold.add(u.id); moves[u.id] = 'X'; } else stepTo(u, tgt); continue; }
      if (this.hold.has(u.id) || !this.auto) { moves[u.id] = 'X'; continue; }
      // 自动：最近的不归我的遗迹；都归我就守着离敌营最近的那座
      const d = bfs(k);
      let best = -1, bd = 1e9;
      world.relics.forEach((rk, r) => { if (world.owner[r] !== me && !claimed.has(rk) && d[rk] >= 0 && d[rk] < bd) { bd = d[rk]; best = rk; } });
      if (best < 0) { moves[u.id] = 'X'; continue; }
      claimed.add(best);
      if (best === k) moves[u.id] = 'X'; else stepTo(u, best);
    }
    const flare = this.flare && world.flareCd[me] === 0;
    this.flare = false;
    return { moves, flare };
  }
  drawOverlay(ctx, fr, time) {
    const w = this.live.world, me = this.live.me, C = 30;
    const color = this.live.cfg.players[me].color;
    ctx.save();
    const mine = w.units.filter((u) => u.owner === me);
    mine.forEach((u, n) => {
      if (u.dead) return;
      const x = u.x * C + C / 2, y = u.y * C + C / 2;
      const tgt = this.targets.get(u.id);
      if (tgt != null) {
        const tx = (tgt % 26) * C + C / 2, ty = Math.floor(tgt / 26) * C + C / 2;
        ctx.strokeStyle = withAlpha(color, 0.5); ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
        ctx.strokeRect(tx - C / 2 + 3, ty - C / 2 + 3, C - 6, C - 6);
      }
      if (this.sel.has(u.id)) {
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.globalAlpha = 0.7 + Math.sin(time * 5) * 0.25;
        ctx.setLineDash([5, 4]); ctx.lineDashOffset = -time * 16;
        ctx.beginPath(); ctx.arc(x, y, C * 0.6, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
      ctx.font = '700 10px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = withAlpha('#ffffff', 0.75);
      ctx.fillText(String(n + 1), x + C * 0.42, y + C * 0.48);
      if (this.hold.has(u.id)) { ctx.fillStyle = withAlpha(color, 0.9); ctx.fillText('守', x - C * 0.42, y + C * 0.48); }
    });
    if (this.mouse) {
      const [mx, my] = this.cellOf(this.mouse);
      ctx.strokeStyle = withAlpha('#ffffff', 0.35); ctx.lineWidth = 1;
      ctx.strokeRect(mx * C + 1, my * C + 1, C - 2, C - 2);
    }
    const cd = w.flareCd[me];
    ctx.font = '700 12px system-ui'; ctx.textAlign = 'right';
    ctx.fillStyle = withAlpha('#ffffff', 0.7);
    ctx.fillText(`照明弹：${cd ? `冷却 ${cd}` : '就绪（F）'} · 自动抢遗迹：${this.auto ? '开' : '关'}（T）`, 26 * C - 6, 16 * C - 8);
    ctx.restore();
  }
}

// 设置页用：不开局也能拿到这个模式的按键说明
export function controlsInfo(modeId) {
  const c = makeControls(modeId, {});
  return { help: c.help, tip: c.tip };
}
