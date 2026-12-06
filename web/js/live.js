// 人类亲自上场：浏览器里跑同一份裁判程序（/engine/<模式>.js），对手程序在 Worker 里跑。
// 画面沿用回放播放器：每过一个 tick 往 frames 里追加一帧，播放头始终追着最新一帧。
import { Player } from './player.js';
import { h } from './ui.js';
import { playSfx } from './audio.js';
import { makeControls } from './controls.js';

const engines = new Map();
export async function loadEngine(modeId) {
  if (!engines.has(modeId)) engines.set(modeId, import(`/engine/${modeId}.js`).then((m) => m.default));
  return engines.get(modeId);
}

// —— 对手程序：每个 tick 发一次局面，下一个 tick 到来前拿到回复就用，拿不到就当这回合没动 ——
const MAX_LATE = 25; // 和服务器一样：累计 25 次没按时回复就判失控
class BotClient {
  constructor(code, label) {
    this.label = label;
    this.stats = { calls: 0, errors: 0, timeouts: 0, slow: 0, slowest: 0, disabled: false, compileError: null };
    this.errors = [];
    this.logs = [];
    this.ok = false;
    this.busySince = 0;
    this.result = null;
    this.queued = null;
    this.worker = new Worker(new URL('./botworker.js', import.meta.url));
    this.ready = new Promise((resolve) => {
      this.worker.onmessage = (e) => this.onMessage(e.data, resolve);
      this.worker.onerror = (e) => { this.stats.compileError ||= e.message || '程序加载失败'; resolve(); };
    });
    this.worker.postMessage({ type: 'init', code });
  }

  onMessage(m, resolveReady) {
    if (m.type === 'ready') {
      if (m.error) this.stats.compileError = m.error;
      this.ok = !m.error;
      resolveReady();
      return;
    }
    if (m.type !== 'act') return;
    this.busySince = 0;
    if (m.ms > this.stats.slowest) this.stats.slowest = m.ms;
    if (m.ms > 30) this.stats.slow++;
    for (const l of m.logs || []) if (this.logs.length < 50) this.logs.push(l);
    if (m.error) {
      this.stats.errors++;
      if (this.errors.length < 8 && !this.errors.some((x) => x.msg === m.error)) this.errors.push({ tick: m.seq, msg: m.error });
    }
    if (m.seq === this.want) this.result = { seq: m.seq, action: m.error ? null : m.action };
    if (this.queued) { const q = this.queued; this.queued = null; this.send(q.seq, q.state); }
  }

  request(seq, state) {
    if (!this.ok || this.stats.disabled) return;
    this.want = seq;
    if (this.busySince) { this.queued = { seq, state }; return; } // 上一回合还没算完，等它回来再发最新的
    this.send(seq, state);
  }

  send(seq, state) {
    this.busySince = performance.now();
    this.stats.calls++;
    this.worker.postMessage({ type: 'step', seq, state });
  }

  // 这一回合的回复到了，或者已经超过硬限（30 毫秒的 2 倍）不用再等了
  settled(seq, now) {
    if (!this.ok || this.stats.disabled || this.want !== seq) return true;
    if (this.result && this.result.seq === seq) return true;
    return !this.busySince || now - this.busySince > 60;
  }

  take(seq) {
    if (this.result && this.result.seq === seq) {
      const a = this.result.action;
      this.result = null;
      return a;
    }
    if (this.ok && !this.stats.disabled) {
      this.stats.timeouts++;
      if (this.stats.timeouts >= MAX_LATE && this.busySince && performance.now() - this.busySince > 2000) this.disable();
    }
    return null;
  }

  // 死循环之类卡住超过 3 秒：直接掐掉 Worker，这名选手之后原地不动
  watchdog(now) {
    if (this.busySince && now - this.busySince > 3000) this.disable();
  }

  disable() {
    if (this.stats.disabled) return;
    this.stats.disabled = true;
    this.worker.terminate();
    if (this.errors.length < 8) this.errors.push({ tick: this.want, msg: '程序卡死（单次调用超过 3 秒），已停止' });
  }

  report() {
    const s = this.stats;
    return { compileError: s.compileError, errors: s.errors, timeouts: s.timeouts, slow: s.slow, calls: s.calls, disabled: s.disabled, slowestMs: Math.round(s.slowest * 10) / 10, errorSamples: this.errors, logs: this.logs.slice(0, 20) };
  }

  destroy() {
    this.worker.terminate();
  }
}

const HUMAN_REPORT = { compileError: null, errors: 0, timeouts: 0, slow: 0, calls: 0, disabled: false, slowestMs: 0, errorSamples: [], logs: [] };
const ease = (p) => { const x = Math.min(1, Math.max(0, p / 0.6)); return x * x * (3 - 2 * x); };

// cfg: { modeId, engine, seed, me (0|1), players: [{name,color,ref}×2], botCode, mateCode?, speed, onEnd(result, replay) }
export class LiveMatch extends Player {
  constructor(host, cfg) {
    const world = cfg.engine.create(cfg.seed);
    const replay = {
      v: 1, mode: cfg.modeId, seed: cfg.seed, tickRate: cfg.engine.tickRate,
      header: cfg.engine.header(world), players: cfg.players,
      frames: [cfg.engine.snapshot(world)], events: [], result: null, botReports: null,
    };
    super(host, replay, { autoplay: false, live: cfg });
    this.cfg = cfg;
    this.engine = cfg.engine;
    this.world = world;
    this.me = cfg.me;
    this.foe = 1 - cfg.me;
    this.interval = 1000 / (cfg.engine.tickRate * (cfg.speed || 1));
    this.phase = 'loading';
    window.__liveMatch = this; // 调试用：控制台里能看到当前这局
    this.stage.classList.add('live');
    this.stage.tabIndex = 0;

    // 回放播放器的空格/方向键是看回放用的，上场时换成自己的按键
    window.removeEventListener('keydown', this.onKey);
    this.controls = makeControls(cfg.modeId, this);
    this.bindInput();

    this.bot = new BotClient(cfg.botCode, 'foe');
    this.mate = cfg.mateCode ? new BotClient(cfg.mateCode, 'mate') : null;
    Promise.all([this.bot.ready, this.mate?.ready]).then(() => {
      if (this.destroyed) return;
      if (!this.bot.ok) this.flashBanner('对手程序加载失败，它会原地不动', '#ff8a8a');
      this.requestBots();
      this.startCountdown();
    });
  }

  buildControls() {
    // 上场时没有时间轴：底下放操作说明和暂停
    this.helpEl = h('div', { class: 'live-keys' });
    this.pauseBtn = h('button', { class: 'btn small ghost', onclick: () => this.togglePause() }, '暂停');
    this.statusEl = h('div', { class: 'live-status faint' }, '加载对手程序…');
    this.soundBtn = h('button', { class: 'btn small ghost', title: '音效和配乐', onclick: () => this.toggleSound() });
    this.updateSoundBtn();
    return h('div', { class: 'controls panel live-bar' }, this.helpEl, h('div', { class: 'grow' }), this.statusEl, this.soundBtn, this.pauseBtn);
  }

  bindInput() {
    const c = this.controls;
    this.helpEl.replaceChildren(...c.help.map(([k, d]) => h('span', {}, ...k.split(' ').map((x) => h('kbd', {}, x)), h('em', {}, d))));
    const playing = () => this.phase === 'playing' || this.phase === 'countdown';
    this.onKeyDown = (e) => {
      if (e.target.closest?.('input, textarea, select')) return;
      if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); this.togglePause(); return; }
      if (!playing()) return;
      if (c.keys.has(e.code)) e.preventDefault();
      if (!e.repeat) c.keydown?.(e.code, e);
    };
    this.onKeyUp = (e) => { if (c.keys.has(e.code)) e.preventDefault(); c.keyup?.(e.code, e); };
    this.onBlur = () => { c.releaseAll?.(); if (this.phase === 'playing') this.togglePause(); };
    const pt = (e) => this.toWorld(e.clientX, e.clientY);
    this.onMove = (e) => c.mousemove?.(pt(e), e);
    this.onDown = (e) => { this.stage.focus({ preventScroll: true }); if (playing()) c.mousedown?.(pt(e), e); };
    this.onUp = (e) => c.mouseup?.(pt(e), e);
    this.onWheel = (e) => { if (c.wheel && playing()) { e.preventDefault(); c.wheel(e.deltaY); } };
    this.onMenu = (e) => e.preventDefault();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onMenu);
    this.canvas.style.cursor = c.cursor || 'default';
  }

  toWorld(cx, cy) {
    const r = this.canvas.getBoundingClientRect(), v = this.view;
    if (!v) return { x: 0, y: 0 };
    return { x: ((cx - r.left) * this.dpr - v.ox) / v.scale + v.bx, y: ((cy - r.top) * this.dpr - v.oy) / v.scale + v.by };
  }

  startCountdown() {
    this.phase = 'countdown';
    this.statusEl.textContent = '准备';
    let n = 3;
    const tick = () => {
      if (this.destroyed || this.phase !== 'countdown') return;
      if (n === 0) {
        this.flashBanner('开始！', this.cfg.players[this.me].color);
        this.phase = 'playing';
        this.nextTick = performance.now() + this.interval;
        this.statusEl.textContent = '';
        return;
      }
      this.bannerEl.className = 'banner flash';
      this.bannerEl.replaceChildren(h('div', { class: 'card' }, h('div', { class: 'big count' }, String(n)), n === 3 ? h('div', { class: 'sub' }, this.controls.tip || '') : null));
      n--;
      this.countTimer = setTimeout(tick, 800);
    };
    tick();
  }

  togglePause() {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.pauseBtn.textContent = '继续';
      this.controls.releaseAll?.();
      this.bannerEl.className = 'banner';
      this.bannerEl.replaceChildren(h('div', { class: 'card pause' }, h('div', { class: 'big' }, '暂停'), h('div', { class: 'sub' }, '按 Esc 或 P 继续'),
        h('button', { class: 'btn small', onclick: () => this.togglePause() }, '继续')));
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.pauseBtn.textContent = '暂停';
      this.hideBanner();
      this.nextTick = performance.now() + this.interval;
    }
  }

  botsReady(now) {
    const seq = this.world.tick;
    return [this.bot, this.mate].every((b) => !b || b.settled(seq, now));
  }

  requestBots() {
    const w = this.world;
    this.bot.request(w.tick, this.engine.observe(w, this.foe));
    this.mate?.request(w.tick, this.engine.observe(w, this.me));
  }

  doTick() {
    const w = this.world, E = this.engine;
    const acts = [null, null];
    const mate = this.mate ? this.mate.take(w.tick) : null;
    acts[this.me] = this.controls.action(w, this.me, { mate });
    acts[this.foe] = this.bot.take(w.tick);
    E.step(w, acts);
    const evs = w.events.splice(0);
    for (const e of evs) { e.t = w.tick; this.events.push(e); }
    const f = E.snapshot(w);
    this.frames.push(f);
    this.last = this.frames.length - 1;
    this.renderer.append?.(f, evs, this.last);
    if (E.isOver(w)) { this.finish(); return; }
    this.requestBots();
  }

  finish() {
    this.phase = 'over';
    const r = this.engine.result(this.world);
    this.replay.result = r;
    const reps = [null, null];
    reps[this.me] = HUMAN_REPORT;
    reps[this.foe] = this.bot.report();
    this.replay.botReports = reps;
    this.bot.destroy();
    this.mate?.destroy();
    this.controls.releaseAll?.();
    this.pauseBtn.disabled = true;
    this.t = this.last;
    this.cfg.onEnd?.(r, this.replay);
  }

  // 结果卡片由页面来放按钮（再来一局、看回放……）
  showOutcome(nodes) {
    clearTimeout(this.bannerTimer);
    this.bannerEl.className = 'banner';
    this.bannerEl.replaceChildren(h('div', { class: 'card' }, ...nodes));
  }

  loop(now) {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame((n) => this.loop(n));
    const dt = Math.max(0, Math.min(0.05, (now - this.prevNow) / 1000));
    this.prevNow = now;
    this.bot?.watchdog(now);
    this.mate?.watchdog(now);
    if (this.phase === 'playing') {
      // 每帧最多走一个 tick；对手这回合还在算、且没超过 60 毫秒硬限，就等它一下再走——
      // 和服务器上一样，程序总能拿到完整的思考时间，浏览器卡一下也不会白白判它超时
      if (now >= this.nextTick && this.botsReady(now)) {
        this.doTick();
        this.nextTick = Math.max(this.nextTick + this.interval, now + this.interval * 0.3);
        if (now - this.nextTick > this.interval * 3) this.nextTick = now + this.interval; // 卡顿太久就别补了
      }
      const prog = 1 - (this.nextTick - now) / this.interval;
      this.t = Math.max(0, this.last - 1 + ease(prog));
    } else if (this.phase === 'over') this.t = this.last;
    const tick = Math.floor(this.t + 1e-6);
    while (this.evIdx < this.events.length && this.events[this.evIdx].t <= tick) {
      const ev = this.events[this.evIdx++];
      const ret = this.renderer.onEvent?.(ev, this.fx);
      playSfx(ev.type);
      const d = this.renderer.describe?.(ev);
      if (d) this.pushFeed(d);
      if (ret?.banner && this.phase === 'playing') this.flashBanner(ret.banner, ret.color);
    }
    const running = this.phase === 'playing' || this.phase === 'over';
    this.fx.update(running ? dt : dt * 0.15);
    this.draw();
    if (!this.lastHud || now - this.lastHud > 80) { this.lastHud = now; this.updateHud(); }
  }

  drawOverlay(ctx, fr) {
    if (this.phase !== 'over') this.controls.drawOverlay?.(ctx, fr, performance.now() / 1000);
  }

  destroy() {
    if (window.__liveMatch === this) window.__liveMatch = null;
    clearTimeout(this.countTimer);
    this.bot?.destroy();
    this.mate?.destroy();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('pointerup', this.onUp);
    super.destroy();
  }
}
