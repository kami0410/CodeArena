// 回放播放器：插值渲染、事件特效、HUD、解说条、时间轴。
import { Fx } from './fx.js';
import { RENDERERS } from './render/index.js';
import { h, fmtClock, toast } from './ui.js';
import { sound, setSound, playSfx, startMusic, stopMusic, audioStream } from './audio.js';
import { buildCommentary } from './commentary.js';
import { governor, onChange as onGfx, settings as gfx } from './gfx.js';
import { PostFX } from './postfx.js';

const CAST_KEY = 'arena.commentary';
const castOn = () => localStorage.getItem(CAST_KEY) !== 'off';

const SPEEDS = [0.5, 1, 2, 4, 8];
const MODE_NAMES = { tank: 'TANK DUEL', cycles: 'LIGHT CYCLES', bomb: 'BOMB MAZE', soccer: 'MECH SOCCER', planets: 'PLANET WARS', snake: 'SNAKE DUEL', crystal: 'CRYSTAL HARBOR', relic: 'RELIC FOG', brawl: 'SERPENT BRAWL' };

export class Player {
  constructor(host, replay, opts = {}) {
    this.replay = replay;
    this.opts = { compact: false, autoplay: true, loop: false, speed: 1, ...opts };
    this.renderer = RENDERERS[replay.mode](replay);
    this.fx = new Fx();
    this.frames = replay.frames;
    this.events = replay.events;
    this.last = this.frames.length - 1;
    this.t = this.opts.start ? Math.floor(this.last * this.opts.start) : 0;
    this.evIdx = this.lowerBound(this.t);
    this.speed = this.opts.speed;
    this.playing = !!this.opts.autoplay;
    this.ended = false;
    this.visible = true;
    this.feedItems = [];
    this.cast = [];
    if (!this.opts.compact) { try { this.cast = buildCommentary(replay, this.renderer); } catch (e) { console.warn('解说生成失败', e); } }
    this.castIdx = this.castLowerBound(this.t);
    this.castShownAt = -1e9;
    this.build(host);
    if (!this.opts.compact && this.opts.autoplay && this.t === 0 && !this.opts.noIntro && gfx().intro) this.playIntro();
    this.raf = requestAnimationFrame((n) => this.loop(n));
    this.prevNow = performance.now();
    if (!this.opts.compact) startMusic(replay.mode);
  }

  build(host) {
    const { bounds } = this.renderer;
    const compact = this.opts.compact;
    this.canvas = h('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.stage = h('div', { class: `stage${compact ? ' compact' : ''}` }, this.canvas);
    if (!compact) {
      this.stage.style.aspectRatio = `${bounds.w} / ${bounds.h}`;
      // 高瘦的场地（爆破迷宫）按视口高度收窄，整块场地都留在一屏内
      this.stage.style.width = `min(100%, calc((100vh - 190px) * ${(bounds.w / bounds.h).toFixed(4)}))`;
      this.stage.style.justifySelf = 'center';
    }
    if (!compact) {
      this.hudEl = h('div', { class: 'hud' });
      this.feedEl = h('div', { class: 'feed' });
      this.bannerEl = h('div', { class: 'banner hidden' });
      this.subEl = h('div', { class: 'subtitle hidden' });
      this.stage.append(this.hudEl, this.feedEl, this.subEl, this.bannerEl);
      this.buildHud();
    }
    this.root = h('div', { class: compact ? '' : 'player' }, this.stage);
    if (!compact) this.root.append(this.buildControls());
    host.append(this.root);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.stage);
    this.io = new IntersectionObserver((es) => { this.visible = es[0].isIntersecting; });
    this.io.observe(this.stage);
    this.setupPost();
    this.resize();
    this.offGfx = onGfx(() => { this.setupPost(); this.resize(); });

    if (!compact) {
      this.onKey = (e) => {
        if (e.target.closest('input, textarea, select')) return;
        if (e.code === 'Space') { e.preventDefault(); this.toggle(); }
        else if (e.code === 'ArrowRight') this.seek(this.t + this.replay.tickRate * 5);
        else if (e.code === 'ArrowLeft') this.seek(this.t - this.replay.tickRate * 5);
        else if (this.renderer.onKey?.(e.code)) this.draw?.();
      };
      window.addEventListener('keydown', this.onKey);
    }
  }

  buildHud() {
    const ps = this.replay.players;
    const side = (i) => {
      const el = h('div', { class: `side${i ? ' r' : ''}` },
        h('div', { class: 'name', style: `color:${ps[i].color}` }, i ? [h('span', {}, ps[i].name), h('i', { style: `background:${ps[i].color}` })] : [h('i', { style: `background:${ps[i].color}` }), h('span', {}, ps[i].name)]),
        h('div', { class: 'bar hidden' }, h('i', { style: `background:linear-gradient(90deg, ${ps[i].color}, #fff)` })),
        h('div', { class: 'pips hidden', style: `color:${ps[i].color}` }),
        h('div', { class: 'val' }));
      return el;
    };
    this.hudSides = [side(0), side(1)];
    this.hudCenter = h('div', { class: 'center' }, h('div', { class: 'bigscore hidden' }), h('div', { class: 'clock' }, '0:00'), h('div', { class: 'modename' }, MODE_NAMES[this.replay.mode] || ''));
    // 多人混战（四人）：两侧名牌放不下，名次牌由渲染器画在场地旁边
    if (ps.length > 2) for (const el of this.hudSides) el.style.visibility = 'hidden';
    this.hudEl.append(this.hudSides[0], this.hudCenter, this.hudSides[1]);
  }

  buildControls() {
    this.playBtn = h('button', { class: 'play', title: '播放 / 暂停（空格）', onclick: () => this.toggle() });
    this.speedBtns = SPEEDS.map((s) => h('button', { class: s === this.speed ? 'on' : '', onclick: () => this.setSpeed(s) }, `${s}×`));
    this.fill = h('div', { class: 'fill' });
    this.knob = h('div', { class: 'knob' });
    this.timeline = h('div', { class: 'timeline' }, h('div', { class: 'track' }), this.fill);
    for (const m of this.renderer.markers?.(this.events) || []) {
      this.timeline.append(h('div', { class: 'mark', title: m.title || '', style: `left:${(m.t / this.last) * 100}%;background:${m.color}` }));
    }
    this.timeline.append(this.knob);
    const seekAt = (e) => {
      const r = this.timeline.getBoundingClientRect();
      this.seek(((e.clientX - r.left) / r.width) * this.last);
    };
    this.timeline.addEventListener('pointerdown', (e) => {
      this.timeline.setPointerCapture(e.pointerId);
      seekAt(e);
      const move = (ev) => seekAt(ev);
      const up = () => { this.timeline.removeEventListener('pointermove', move); this.timeline.removeEventListener('pointerup', up); };
      this.timeline.addEventListener('pointermove', move);
      this.timeline.addEventListener('pointerup', up);
    });
    this.timeEl = h('div', { class: 'time' });
    const fs = h('button', { class: 'btn small ghost', title: '全屏', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : this.stage.requestFullscreen()) }, '⛶');
    this.soundBtn = h('button', { class: 'btn small ghost', title: '音效和配乐（合成音色）', onclick: () => this.toggleSound() });
    this.recBtn = h('button', { class: 'btn small ghost', title: '从头播放并录成视频，放完自动下载', onclick: () => this.record() }, '录视频');
    this.castBtn = h('button', { class: `btn small ghost${castOn() ? ' on' : ''}`, title: '解说字幕', onclick: () => { localStorage.setItem(CAST_KEY, castOn() ? 'off' : 'on'); this.castBtn.classList.toggle('on', castOn()); if (!castOn()) this.hideSub(); } }, '解说');
    this.updatePlayBtn();
    this.updateSoundBtn();
    return h('div', { class: 'controls panel' }, this.playBtn, h('div', { class: 'speeds' }, this.speedBtns), this.timeline, this.timeEl, this.castBtn, this.soundBtn, this.recBtn, fs);
  }

  toggleSound() {
    setSound(!sound.on);
    if (sound.on) startMusic(this.replay.mode);
    this.updateSoundBtn();
  }

  updateSoundBtn() {
    if (!this.soundBtn) return;
    this.soundBtn.textContent = sound.on ? '音效 开' : '音效 关';
    this.soundBtn.classList.toggle('on', sound.on);
  }

  // 录视频：画布 + 声音（开着的话）用 MediaRecorder 录下来，从头放到尾自动停；再点一次提前结束
  record() {
    if (this.rec) { this.rec.stop(); return; }
    if (typeof MediaRecorder === 'undefined' || !this.canvas.captureStream) return toast('这个浏览器不支持录视频', 'err');
    const type = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const stream = (this.post?.canvas || this.canvas).captureStream(60); // 开着后期时录后期画面
    if (sound.on) for (const tr of audioStream().getAudioTracks()) stream.addTrack(tr);
    const chunks = [];
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 });
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getVideoTracks().forEach((t) => t.stop());
      this.rec = null;
      this.recBtn.textContent = '录视频';
      this.recBtn.classList.remove('danger');
      if (rec.discard || !chunks.length) return;
      const ext = (type || '').includes('mp4') ? 'mp4' : 'webm';
      const ps = this.replay.players || [];
      const a = h('a', { href: URL.createObjectURL(new Blob(chunks, { type: type || 'video/webm' })), download: `${ps.map((p) => p.name).join(' vs ') || 'replay'}-${this.replay.mode}.${ext}` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast(`视频已导出（.${ext}）`, 'ok');
    };
    this.rec = rec;
    this.recBtn.textContent = '■ 停止录制';
    this.recBtn.classList.add('danger');
    this.seek(0); this.hideBanner();
    this.playing = true; this.updatePlayBtn();
    rec.start(1000);
    toast(`开始录制${sound.on ? '（含声音）' : '（没开音效，视频无声）'}，放完自动下载；录制时别切走这个标签页`);
  }

  // 录视频时 HUD 是网页元素录不进去，在画布顶上补一条：双方名字、比分/血量、时间；结束时补胜负
  drawCaption(ctx) {
    const W = this.canvas.width, H = this.canvas.height, s = this.dpr, ps = this.replay.players || [];
    const i = Math.max(0, Math.min(this.last, Math.floor(this.t)));
    const hud = this.renderer.hud(this.frames[i]);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, 38 * s);
    ctx.font = `700 ${15 * s}px system-ui, "Microsoft YaHei", sans-serif`;
    ctx.textBaseline = 'middle';
    ps.forEach((p, k) => {
      ctx.fillStyle = p.color;
      ctx.textAlign = k ? 'right' : 'left';
      const v = hud.players[k]?.text;
      ctx.fillText(k ? `${v ? `${v}   ` : ''}${p.name}` : `${p.name}${v ? `   ${v}` : ''}`, k ? W - 14 * s : 14 * s, 19 * s);
    });
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(hud.center ? `${hud.center}   ${fmtClock(i / this.replay.tickRate)}` : fmtClock(i / this.replay.tickRate), W / 2, 19 * s);
    if (this.castText) {
      ctx.font = `600 ${16 * s}px system-ui, "Microsoft YaHei", sans-serif`;
      const tw = ctx.measureText(this.castText).width + 28 * s;
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      ctx.fillRect((W - tw) / 2, H - 52 * s, tw, 34 * s);
      ctx.fillStyle = '#f4e3b5';
      ctx.fillText(this.castText, W / 2, H - 35 * s);
    }
    if (this.ended) {
      const r = this.replay.result, win = ps[r.winner];
      ctx.font = `800 ${42 * s}px system-ui, "Microsoft YaHei", sans-serif`;
      ctx.fillStyle = win ? win.color : '#cfd8f5';
      ctx.fillText(win ? `${win.name} 胜` : '平局', W / 2, H / 2);
    }
  }

  updatePlayBtn() {
    if (!this.playBtn) return;
    this.playBtn.innerHTML = this.playing
      ? '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="2" y="1" width="3.5" height="12" rx="1" fill="currentColor"/><rect x="8.5" y="1" width="3.5" height="12" rx="1" fill="currentColor"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 1.5v11l9.5-5.5z" fill="currentColor"/></svg>';
  }

  toggle() {
    if (this.ended && !this.playing) { this.seek(0); this.hideBanner(); }
    this.playing = !this.playing;
    this.updatePlayBtn();
  }

  setSpeed(s) {
    this.speed = s;
    this.speedBtns?.forEach((b, i) => b.classList.toggle('on', SPEEDS[i] === s));
  }

  lowerBound(t) {
    const tick = Math.floor(t);
    let lo = 0, hi = this.events.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.events[mid].t <= tick) lo = mid + 1; else hi = mid; }
    return lo;
  }

  castLowerBound(tick) {
    let lo = 0, hi = this.cast.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.cast[mid].t < tick) lo = mid + 1; else hi = mid; }
    return lo;
  }

  showSub(line, now) {
    if (!this.subEl) return;
    this.castShownAt = now;
    this.castPri = line.pri;
    this.castText = line.text;
    this.subEl.className = `subtitle p${line.pri}`;
    this.subEl.replaceChildren(h('span', { class: 'who' }, '解说'), h('span', {}, line.text));
  }

  hideSub() {
    if (!this.subEl) return;
    this.subEl.className = 'subtitle hidden';
    this.castShownAt = -1e9;
    this.castPri = 0;
    this.castText = null;
  }

  seek(t) {
    this.t = Math.max(0, Math.min(this.last, t));
    this.evIdx = this.lowerBound(this.t);
    this.castIdx = this.castLowerBound(Math.floor(this.t) + (this.t > 0 ? 1 : 0));
    this.hideSub();
    this.fx.clear();
    this.renderer.reset?.();
    if (this.t < this.last) { this.ended = false; this.hideBanner(); }
    if (this.feedEl) { this.feedEl.innerHTML = ''; this.feedItems = []; }
  }

  // 后期管线：画面设置里开着、且是主播放器（或调用方明确要）才建；失败自动退回普通画布
  setupPost() {
    const s = gfx();
    const want = s.postfx && (!this.opts.compact || this.opts.postfx);
    if (want && !this.post) {
      const p = new PostFX(this.stage, this.canvas);
      this.post = p.ok ? p : null;
    } else if (!want && this.post) { this.post.dispose(); this.post = null; }
  }

  resize() {
    const r = this.stage.getBoundingClientRect();
    const cap = gfx().dprCap;
    const dpr = Math.min(this.opts.compact && !this.opts.postfx ? Math.min(cap, 1.5) : cap, window.devicePixelRatio || 1);
    this.cw = Math.max(1, r.width);
    this.ch = Math.max(1, r.height);
    // 画布像素封顶：4K 屏 × 高 DPR 时 2D 绘制和后期都按像素计费
    const budget = { low: 1.3e6, medium: 2.4e6, high: 4.2e6, ultra: 6.5e6 }[gfx().level] || 4.2e6;
    const fit = Math.sqrt(budget / (this.cw * this.ch));
    const d = Math.max(Math.min(1, fit), Math.min(dpr, fit));
    this.canvas.width = Math.round(this.cw * d);
    this.canvas.height = Math.round(this.ch * d);
    this.dpr = d;
  }

  loop(now) {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame((n) => this.loop(n));
    // rAF 的时间戳可能早于构造时记下的 performance.now()，dt 会是负数，必须夹到 ≥0
    const dt = Math.max(0, Math.min(0.05, (now - this.prevNow) / 1000));
    this.prevNow = now;
    if (!this.visible || document.hidden) return;
    if (!this.opts.compact || this.opts.postfx) governor.frame(now);

    if (this.playing && !(this.introUntil > now)) {
      this.t += dt * this.replay.tickRate * this.speed;
      if (this.t >= this.last) {
        this.t = this.last;
        if (this.opts.loop) {
          this.holdUntil ??= now + 1800;
          if (now >= this.holdUntil) { this.holdUntil = null; this.seek(0); }
        } else {
          this.playing = false;
          this.ended = true;
          this.updatePlayBtn();
          this.showResult();
          if (!this.opts.compact) playSfx('end');
          if (this.rec) setTimeout(() => this.rec?.stop(), 1800); // 留一点结果画面
          this.opts.onEnd?.();
        }
      }
    }
    const tick = Math.floor(this.t);
    while (this.evIdx < this.events.length && this.events[this.evIdx].t <= tick) {
      const ev = this.events[this.evIdx++];
      const ret = this.renderer.onEvent?.(ev, this.fx);
      if (!this.opts.compact && this.playing) playSfx(ev.type);
      if (!this.opts.compact) {
        const d = this.renderer.describe?.(ev);
        if (d) this.pushFeed(d);
        if (ret?.banner) this.flashBanner(ret.banner, ret.color);
      }
    }
    // 解说：到点的台词，重要的随时插进来，次要的要等上一句念完（快进时只念大场面）
    while (this.castIdx < this.cast.length && this.cast[this.castIdx].t <= tick) {
      const line = this.cast[this.castIdx++];
      if (this.opts.compact || !this.playing || !castOn()) continue;
      const gap = now - this.castShownAt;
      const minPri = this.speed >= 4 ? 3 : this.speed >= 2 ? 2 : 1;
      if (line.pri < minPri) continue;
      if (gap < 2600 && line.pri <= (this.castPri || 0)) continue;
      this.showSub(line, now);
    }
    if (this.subEl && this.castShownAt > 0 && now - this.castShownAt > 3600) this.hideSub();
    this.fx.update(this.playing ? dt * Math.min(this.speed, 2) : dt * 0.15);
    this.draw();
    if (!this.opts.compact && (!this.lastHud || now - this.lastHud > 80)) { this.lastHud = now; this.updateHud(); }
  }

  draw() {
    const { ctx, renderer } = this;
    const b = renderer.bounds;
    const i = Math.max(0, Math.min(this.last, Math.floor(this.t)));
    const a = Math.max(0, this.t - i);
    const f0 = this.frames[i], f1 = this.frames[Math.min(this.last, i + 1)];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = renderer.background || '#020308';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const scale = Math.min(this.cw / b.w, this.ch / b.h) * this.dpr;
    const ox = (this.canvas.width - b.w * scale) / 2, oy = (this.canvas.height - b.h * scale) / 2;
    const [sx, sy] = this.fx.shakeOffset();
    ctx.setTransform(scale, 0, 0, scale, ox + sx * scale, oy + sy * scale);
    ctx.translate(-b.x, -b.y);
    this.view = { scale, ox, oy, bx: b.x, by: b.y };
    renderer.draw(ctx, { i, a, f0, f1, t: this.t, fx: this.fx, time: performance.now() / 1000 });
    this.fx.draw(ctx);
    renderer.drawOver?.(ctx, { i, a, f0, f1, t: this.t });
    this.drawOverlay?.(ctx, { i, a, f0, f1 }); // 人类上场时画准星、选中框之类
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.fx.drawScreen(ctx, this.canvas.width, this.canvas.height);
    if (this.rec) this.drawCaption(ctx);
    if (this.post && !this.post.render(performance.now() / 1000)) { this.post.dispose(); this.post = null; }
  }

  updateHud() {
    const i = Math.max(0, Math.min(this.last, Math.floor(this.t)));
    const hud = this.renderer.hud(this.frames[i]);
    hud.players.forEach((p, k) => {
      const el = this.hudSides[k];
      const bar = el.querySelector('.bar'), pips = el.querySelector('.pips'), val = el.querySelector('.val');
      bar.classList.toggle('hidden', p.bar == null);
      if (p.bar != null) bar.firstChild.style.width = `${Math.max(0, Math.min(1, p.bar)) * 100}%`;
      pips.classList.toggle('hidden', !p.pips);
      if (p.pips) {
        if (pips.childElementCount !== p.pips.length) pips.replaceChildren(...p.pips.map(() => h('b')));
        p.pips.forEach((on, j) => pips.children[j].classList.toggle('on', !!on));
      }
      val.textContent = p.text || '';
      el.style.opacity = p.dead ? 0.45 : 1;
    });
    const big = this.hudCenter.querySelector('.bigscore');
    big.classList.toggle('hidden', !hud.center);
    if (hud.center) big.textContent = hud.center;
    const sec = i / this.replay.tickRate;
    this.hudCenter.querySelector('.clock').textContent = fmtClock(sec);
    if (this.fill) {
      const p = (this.t / this.last) * 100;
      this.fill.style.width = `${p}%`;
      this.knob.style.left = `${p}%`;
      this.timeEl.textContent = `${fmtClock(sec)} / ${fmtClock(this.last / this.replay.tickRate)}`;
    }
  }

  pushFeed(d) {
    const el = h('div', {}, d.text);
    if (d.color) el.style.borderLeft = `3px solid ${d.color}`;
    this.feedEl.append(el);
    this.feedItems.push(el);
    while (this.feedItems.length > 5) this.feedItems.shift().remove();
    setTimeout(() => { el.style.opacity = '0'; }, 3800);
    setTimeout(() => el.remove(), 4500);
  }

  flashBanner(text, color) {
    if (this.ended) return;
    this.bannerEl.className = 'banner flash';
    this.bannerEl.replaceChildren(h('div', { class: 'card' }, h('div', { class: 'big', style: `color:${color || '#fff'}` }, text)));
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.hideBanner(), 1300);
  }

  hideBanner() {
    if (!this.bannerEl) return;
    this.bannerEl.className = 'banner hidden';
  }

  // 开场：双方名牌从两侧切入，中间 VS 砸下来，约 1.9 秒后开打；点一下跳过
  playIntro() {
    const ps = this.replay.players || [];
    if (ps.length !== 2 || gfx().level === 'low') return;
    const dur = 2300;
    this.introUntil = performance.now() + dur;
    const side = (p, k) => h('div', { class: `vs-side s${k}`, style: `--pc:${p.color}` },
      h('div', { class: 'vs-slot' }, k === 0 ? 'P1' : 'P2'),
      h('div', { class: 'vs-name' }, p.name),
      p.ref ? h('div', { class: 'vs-ref' }, String(p.ref).replace(/^builtin:/, '内置 · ')) : null);
    const el = h('div', { class: 'vs-intro', onclick: () => { this.introUntil = 0; el.classList.add('out'); setTimeout(() => el.remove(), 450); } },
      h('div', { class: 'vs-band', style: `--c0:${ps[0].color};--c1:${ps[1].color}` }),
      side(ps[0], 0),
      h('div', { class: 'vs-mid' }, h('div', { class: 'vs-x' }, 'VS'), h('div', { class: 'vs-mode' }, MODE_NAMES[this.replay.mode] || '')),
      side(ps[1], 1));
    this.stage.append(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, dur - 350);
    if (!this.opts.compact) playSfx('start');
  }

  // 结算：胜者名字 + 旋转光束 + 双方成绩
  showResult() {
    if (!this.bannerEl) return;
    const r = this.replay.result, ps = this.replay.players;
    const reason = this.renderer.reasonText?.(r) || { ko: '击败对手', timeout: '时间到，按成绩判定', draw: '平局' }[r.reason] || '';
    const win = r.winner >= 0 ? ps[r.winner] : null;
    clearTimeout(this.bannerTimer);
    this.bannerEl.className = 'banner result-v2';
    const sc = (k) => h('div', { class: `rs-side${r.winner === k ? ' win' : ''}`, style: `--pc:${ps[k]?.color || '#ccc'}` }, h('b', {}, r.scores?.[k] ?? ''), h('span', {}, ps[k]?.name || ''));
    this.bannerEl.replaceChildren(h('div', { class: 'card', style: `--wc:${win ? win.color : '#cfd8f5'}` },
      h('div', { class: 'rs-rays' }),
      h('div', { class: 'rs-k' }, win ? 'VICTORY' : 'DRAW'),
      h('div', { class: 'big', style: `color:${win ? win.color : '#cfd8f5'}` }, win ? `${win.name} 胜` : '平局'),
      h('div', { class: 'sub' }, reason),
      ps.length === 2 ? h('div', { class: 'rs-scores' }, sc(0), h('i', {}, ':'), sc(1)) : null,
      ps.length > 2 && r.places ? h('div', { class: 'rs-places' }, ...ps.map((p, k) => ({ p, k, pl: r.places[k] })).sort((a, b) => a.pl - b.pl)
        .map(({ p, k, pl }) => h('div', { class: 'rs-place', style: `--pc:${p.color}` }, h('b', {}, `第 ${pl} 名`), h('span', {}, p.name), h('em', {}, `长度 ${r.scores?.[k] ?? ''}`)))) : null,
      h('button', { class: 'btn small', onclick: () => { this.seek(0); this.playing = true; this.updatePlayBtn(); } }, '再看一遍')));
  }

  destroy() {
    this.destroyed = true;
    if (this.rec) { this.rec.discard = true; this.rec.stop(); }
    if (!this.opts.compact) stopMusic();
    cancelAnimationFrame(this.raf);
    this.offGfx?.();
    this.post?.dispose();
    this.ro?.disconnect();
    this.io?.disconnect();
    if (this.onKey) window.removeEventListener('keydown', this.onKey);
    clearTimeout(this.bannerTimer);
    this.root.remove();
  }
}
