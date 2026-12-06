// 回放的音效和配乐：全部用 Web Audio 现场合成，没有音频文件。
// 默认关着，播放器上的「音效」按钮打开（开关记在 localStorage）；录视频时声音一起录进去。
const KEY = 'arena.sound';
export const sound = { on: localStorage.getItem(KEY) === '1' };

let ac = null, master = null, sfxBus = null, musicBus = null, recDest = null, noiseBuf = null;
let verb = null, verbBus = null, ambBus = null, uiBus = null;
// 大厅/城邦的环境配乐和界面音：另一组开关（和回放音效分开），记在 localStorage
const AKEY = 'ca.audio.v1';
const aprefs = { music: false, ui: true, vol: 0.8, ...(() => { try { return JSON.parse(localStorage.getItem(AKEY) || '{}'); } catch { return {}; } })() };
export const audioPrefs = () => ({ ...aprefs, sfx: sound.on });
export function setAudioPrefs(patch) {
  if ('sfx' in patch) { setSound(!!patch.sfx); delete patch.sfx; }
  Object.assign(aprefs, patch);
  try { localStorage.setItem(AKEY, JSON.stringify(aprefs)); } catch {}
  if (ac) master.gain.setTargetAtTime(0.7 * aprefs.vol, ac.currentTime, 0.05);
  if ('music' in patch) { if (aprefs.music && wantAmb) startAmbient(wantAmb); else if (!aprefs.music) killAmbient(); }
}
// 浏览器要求先有一次点击/按键才能出声：第一次交互时把音频叫醒
addEventListener('pointerdown', () => { if (ac && ac.state !== 'running') ac.resume(); else if (!ac && (aprefs.music || aprefs.ui) && wantAmb) startAmbient(wantAmb); }, { passive: true });

function ensure() {
  if (ac) return ac;
  ac = new AudioContext();
  master = ac.createGain(); master.gain.value = 0.7 * aprefs.vol; master.connect(ac.destination);
  // 混响：现场生成的衰减噪声冲激响应（约 2.6 秒），配乐和界面音发一部分过去
  verb = ac.createConvolver();
  const len = Math.floor(ac.sampleRate * 2.6), ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2; }
  verb.buffer = ir;
  verbBus = ac.createGain(); verbBus.gain.value = 0.32; verbBus.connect(verb); verb.connect(master);
  ambBus = ac.createGain(); ambBus.gain.value = 0; ambBus.connect(master); ambBus.connect(verbBus);
  uiBus = ac.createGain(); uiBus.gain.value = 0.5; uiBus.connect(master); uiBus.connect(verbBus);
  sfxBus = ac.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
  musicBus = ac.createGain(); musicBus.gain.value = 0.2; musicBus.connect(master);
  noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ac;
}

export function setSound(on) {
  sound.on = on;
  localStorage.setItem(KEY, on ? '1' : '0');
  if (on) { ensure(); ac.resume(); } else stopMusic();
}

// 录视频用：把总输出接一份到 MediaStream
export function audioStream() {
  ensure();
  if (!recDest) { recDest = ac.createMediaStreamDestination(); master.connect(recDest); }
  return recDest.stream;
}

// —— 基本音色 ——
function env(g, t, vol, dur, attack = 0.005) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function tone(freq, dur, { type = 'square', vol = 0.1, to = null, at = 0, bus = sfxBus } = {}) {
  const t = ac.currentTime + at;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  env(g, t, vol, dur);
  o.connect(g).connect(bus);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, { vol = 0.2, freq = 1200, kind = 'lowpass', to = null, at = 0, bus = sfxBus } = {}) {
  const t = ac.currentTime + at;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; s.loop = true;
  f.type = kind; f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  env(g, t, vol, dur, 0.002);
  s.connect(f).connect(g).connect(bus);
  s.start(t); s.stop(t + dur + 0.02);
}

const boom = (big = 1) => { noise(0.45 * big, { vol: 0.45, freq: 1400, to: 120 }); tone(110, 0.4 * big, { type: 'sine', vol: 0.45, to: 35 }); };
const blip = (f, vol = 0.08) => tone(f, 0.05, { type: 'triangle', vol, to: f * 0.8 });
const chime = (fs, vol = 0.1, gap = 0.07) => fs.forEach((f, k) => tone(f, 0.18, { type: 'triangle', vol, at: k * gap }));
const whoosh = () => { noise(0.18, { vol: 0.12, freq: 600, kind: 'bandpass', to: 3500 }); };
const fall = () => { tone(520, 0.6, { type: 'sawtooth', vol: 0.12, to: 55 }); noise(0.35, { vol: 0.25, freq: 900, to: 150 }); };

// 事件类型 → 声音（六个模式的事件名都在这里）
const SFX = {
  fire: () => tone(900, 0.07, { vol: 0.06, to: 380 }),
  hit: () => { noise(0.1, { vol: 0.3, freq: 2400, to: 600 }); tone(200, 0.1, { vol: 0.12, to: 80 }); },
  explode: () => boom(1),
  bounce: () => blip(1300, 0.05), wall: () => blip(700, 0.06),
  spark: () => blip(1800, 0.04), fizzle: () => blip(1500, 0.03), clash: () => tone(1600, 0.08, { vol: 0.06, to: 2400 }),
  pickupSpawn: () => tone(520, 0.08, { type: 'sine', vol: 0.05 }),
  pickup: () => chime([660, 990], 0.1), powerup: () => chime([660, 880, 1320], 0.09),
  boost: whoosh, dash: whoosh, jump: () => { whoosh(); tone(300, 0.2, { type: 'sawtooth', vol: 0.05, to: 1200 }); },
  bomb: () => tone(240, 0.06, { vol: 0.08, to: 180 }),
  crate: () => noise(0.12, { vol: 0.18, freq: 1500, to: 300 }),
  burnPowerup: () => noise(0.15, { vol: 0.1, freq: 2500, kind: 'highpass' }),
  closeIn: () => tone(90, 0.05, { vol: 0.05 }), hazard: () => tone(70, 0.4, { type: 'sawtooth', vol: 0.08, to: 50 }),
  death: fall, crash: () => { boom(0.8); fall(); }, eliminated: fall,
  eat: () => blip(880, 0.07),
  kick: () => { noise(0.04, { vol: 0.25, freq: 3000 }); tone(180, 0.07, { type: 'sine', vol: 0.25, to: 90 }); },
  bump: () => tone(140, 0.06, { vol: 0.08, to: 90 }),
  goal: () => { chime([523, 659, 784, 1047], 0.13, 0.09); noise(0.9, { vol: 0.08, freq: 3000, kind: 'bandpass', at: 0.1 }); },
  capture: () => chime([523, 784], 0.07), launch: () => tone(330, 0.06, { type: 'sine', vol: 0.03, to: 520 }),
  battle: () => noise(0.06, { vol: 0.06, freq: 1800 }),
  end: () => chime([392, 523, 659, 784, 1047], 0.12, 0.11),
  start: () => { whoosh(); boom(0.55); },
  // 灵晶矿湾
  build: () => tone(440, 0.12, { type: 'sine', vol: 0.06, to: 660 }),
  unload: () => chime([1047, 1319], 0.05, 0.05),
  outpost: () => chime([523, 659, 784], 0.09),
  tide: () => { whoosh(); chime([392, 494, 587, 784], 0.07, 0.12); },
};

// 快进时同类声音会挤成一团：同类 45ms 内只响一次，整体每帧最多 6 个
const lastAt = new Map();
let frameCount = 0, frameStamp = 0;
export function playSfx(type) {
  if (!sound.on || !SFX[type]) return;
  ensure();
  if (ac.state !== 'running') return;
  const now = ac.currentTime;
  if (now - (lastAt.get(type) ?? -1) < 0.045) return;
  if (now - frameStamp > 0.016) { frameStamp = now; frameCount = 0; }
  if (++frameCount > 6) return;
  lastAt.set(type, now);
  SFX[type]();
}

// —— 配乐：小调四和弦循环，贝斯八分音符 + 五声音阶琶音 + 底鼓；每个模式速度不同 ——
const TEMPO = { tank: 118, cycles: 128, bomb: 112, soccer: 124, planets: 96, snake: 120, crystal: 104, relic: 100, brawl: 132 };
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
const PENTA = [0, 3, 5, 7, 10, 12];
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
let music = null;

export function startMusic(mode) {
  if (!sound.on || music) return;
  ensure();
  killAmbient();
  const spb = 60 / (TEMPO[mode] || 116) / 2; // 八分音符时长
  let step = 0, next = ac.currentTime + 0.1, seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const timer = setInterval(() => {
    while (next < ac.currentTime + 0.3) {
      const at = next - ac.currentTime;
      const ch = CHORDS[Math.floor(step / 16) % 4];
      tone(hz(ch[0] - 24), spb * 0.9, { type: 'sawtooth', vol: step % 2 ? 0.12 : 0.18, at, bus: musicBus });
      if (step % 4 === 0) tone(120, 0.18, { type: 'sine', vol: 0.5, to: 40, at, bus: musicBus });
      if (step % 8 === 4) noise(0.12, { vol: 0.12, freq: 2500, kind: 'bandpass', at, bus: musicBus });
      if (rnd() < 0.55) {
        const note = ch[0] + 12 + PENTA[Math.floor(rnd() * PENTA.length)];
        tone(hz(note), spb * 0.8, { type: 'triangle', vol: 0.07, at, bus: musicBus });
      }
      if (step % 16 === 0) ch.forEach((n) => tone(hz(n), spb * 14, { type: 'sine', vol: 0.035, at, bus: musicBus }));
      next += spb; step++;
    }
  }, 100);
  music = { timer };
}

export function stopMusic() {
  if (!music) return;
  clearInterval(music.timer);
  music = null;
  if (wantAmb && aprefs.music) setTimeout(() => !music && startAmbient(wantAmb), 800);
}

// —— 环境配乐（大厅：火山夜；城邦：中世纪鲁特琴 + 风笛式持续音），全部程序生成、无限不重复 ——
let amb = null, wantAmb = null;
const KS = (f, at, { vol = 0.12, decay = 0.985, bright = 3200 } = {}) => {
  // 拨弦：锯齿 + 方波，低通滤波器从亮迅速收暗，音量指数衰减（像鲁特琴/竖琴）
  const t = ac.currentTime + at, dur = 0.6 + (decay - 0.97) * 60;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
  lp.frequency.setValueAtTime(bright, t); lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.2, 200), t + 0.28);
  const g = ac.createGain(); env(g, t, vol, dur, 0.003);
  for (const [type, det, v] of [['sawtooth', 0, 1], ['square', 4, 0.35]]) {
    const o = ac.createOscillator(), og = ac.createGain(); o.type = type; o.frequency.value = f; o.detune.value = det; og.gain.value = v;
    o.connect(og).connect(lp); o.start(t); o.stop(t + dur + 0.05);
  }
  lp.connect(g).connect(ambBus);
};
const bell = (f, at, vol = 0.05, dur = 3.2) => {
  for (const [m, v] of [[1, 1], [2.76, 0.35], [5.4, 0.15], [0.5, 0.25]]) tone(f * m, dur / (m > 1 ? m * 0.6 : 1), { type: 'sine', vol: vol * v, at, bus: ambBus });
};
function pad(freqs, { type = 'sawtooth', cutoff = 380, vol = 0.04, lfo = 0.05 } = {}) {
  const g = ac.createGain(); g.gain.value = 0;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff; lp.Q.value = 0.7;
  const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = lfo; lg.gain.value = cutoff * 0.45; l.connect(lg).connect(lp.frequency); l.start();
  const oscs = freqs.flatMap((f) => [-6, 6].map((det) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(lp); o.start(); return o; }));
  lp.connect(g).connect(ambBus);
  g.gain.setTargetAtTime(vol, ac.currentTime, 2.5);
  return { stop: () => { g.gain.setTargetAtTime(0, ac.currentTime, 0.8); setTimeout(() => { [...oscs, l].forEach((o) => { try { o.stop(); } catch {} }); g.disconnect(); }, 4000); } };
}
function wind(vol = 0.03) {
  const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.8;
  const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 0.06; lg.gain.value = 350; l.connect(lg).connect(bp.frequency); l.start();
  const g = ac.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(vol, ac.currentTime, 3);
  src.connect(bp).connect(g).connect(ambBus); src.start();
  return { stop: () => { g.gain.setTargetAtTime(0, ac.currentTime, 0.8); setTimeout(() => { try { src.stop(); l.stop(); } catch {} g.disconnect(); }, 4000); } };
}

const AMB = {
  // 火山夜：A 小调五声，低沉持续音 + 风 + 远处闷雷 + 稀疏的钟片旋律 + 火星噼啪
  menu() {
    const layers = [pad([55, 82.4], { cutoff: 260, vol: 0.05, lfo: 0.04 }), pad([220, 329.6], { type: 'triangle', cutoff: 900, vol: 0.012, lfo: 0.03 }), wind(0.028)];
    const scale = [57, 60, 62, 64, 67, 69, 72, 74, 76];
    let idx = 4, next = ac.currentTime + 1.5, rumbleAt = ac.currentTime + 6;
    const timer = setInterval(() => {
      const now = ac.currentTime;
      while (next < now + 0.5) {
        const at = next - now;
        idx = Math.max(0, Math.min(scale.length - 1, idx + [-2, -1, -1, 1, 1, 2, 0][Math.floor(Math.random() * 7)]));
        bell(hz(scale[idx]), at, 0.035);
        if (Math.random() < 0.25) bell(hz(scale[Math.max(0, idx - 2)]), at + 0.02, 0.02);
        next += [0.9, 1.4, 1.8, 2.6, 3.4][Math.floor(Math.random() * 5)];
      }
      if (now > rumbleAt) { noise(3.5, { vol: 0.08, freq: 140, to: 60, bus: ambBus }); rumbleAt = now + 9 + Math.random() * 14; }
      if (Math.random() < 0.18) noise(0.02, { vol: 0.02 + Math.random() * 0.03, freq: 5000, kind: 'highpass', at: Math.random() * 0.2, bus: ambBus });
    }, 200);
    return { stop: () => { clearInterval(timer); layers.forEach((l) => l.stop()); } };
  },
  // 城邦：D 多利亚调式，三拍子鲁特琴分解和弦 + 持续五度 + 偶尔的教堂钟
  city() {
    const layers = [pad([73.4, 110], { cutoff: 520, vol: 0.03, lfo: 0.09 }), wind(0.012)];
    const prog = [[62, 65, 69], [60, 64, 67], [62, 65, 69], [57, 60, 64], [55, 59, 62], [60, 64, 67], [62, 65, 69], [57, 61, 64]];
    const scale = [62, 64, 65, 67, 69, 71, 72, 74, 76];
    const spb = 60 / 84;
    let step = 0, next = ac.currentTime + 0.6, mel = 4, bellAt = ac.currentTime + 14;
    const timer = setInterval(() => {
      const now = ac.currentTime;
      while (next < now + 0.5) {
        const at = next - now, bar = Math.floor(step / 3) % prog.length, beat = step % 3, ch = prog[bar];
        if (beat === 0) KS(hz(ch[0] - 12), at, { vol: 0.16, decay: 0.99, bright: 1800 });
        KS(hz(ch[(beat + 1) % 3]), at + spb * 0.5, { vol: 0.07, bright: 2600 });
        if (Math.random() < 0.5) {
          mel = Math.max(0, Math.min(scale.length - 1, mel + [-1, 1, -1, 1, 2, -2, 0][Math.floor(Math.random() * 7)]));
          KS(hz(scale[mel] + 12), at + (Math.random() < 0.3 ? spb * 0.5 : 0), { vol: 0.09, decay: 0.982, bright: 4200 });
        }
        next += spb; step++;
      }
      if (now > bellAt) { bell(hz(50), 0, 0.05, 6); bellAt = now + 25 + Math.random() * 30; }
    }, 150);
    return { stop: () => { clearInterval(timer); layers.forEach((l) => l.stop()); } };
  },
};

// kind: 'menu' | 'city' | null。没开背景音乐时只记下想要的，打开后再放
export function startAmbient(kind) {
  wantAmb = kind;
  if (!kind) return killAmbient();
  if (!aprefs.music || music) return;
  if (amb?.kind === kind) return;
  ensure();
  if (ac.state !== 'running') { ac.resume(); }
  killAmbient();
  ambBus.gain.cancelScheduledValues(ac.currentTime);
  ambBus.gain.setTargetAtTime(0.9, ac.currentTime, 1.2);
  amb = { kind, ...AMB[kind]() };
}
function killAmbient() {
  if (!amb) return;
  amb.stop(); amb = null;
}

// —— 界面音：悬停很轻的一声，点击一声木质的“嗒”，弹窗一阵风 ——
const UI = {
  hover: () => tone(2300, 0.035, { type: 'sine', vol: 0.02, to: 2600, bus: uiBus }),
  click: () => { tone(620, 0.07, { type: 'triangle', vol: 0.07, to: 930, bus: uiBus }); noise(0.025, { vol: 0.05, freq: 2600, kind: 'bandpass', bus: uiBus }); },
  open: () => { noise(0.35, { vol: 0.05, freq: 400, kind: 'bandpass', to: 2400, bus: uiBus }); tone(392, 0.4, { type: 'sine', vol: 0.03, to: 588, bus: uiBus }); },
  confirm: () => chimeBus([523, 784, 1047], 0.05),
};
const chimeBus = (fs, vol) => fs.forEach((f, k) => tone(f, 0.25, { type: 'triangle', vol, at: k * 0.06, bus: uiBus }));
let lastUi = 0;
export function uiSound(type) {
  if (!aprefs.ui || !UI[type]) return;
  if (!ac) { if (type === 'hover') return; ensure(); }
  if (ac.state !== 'running') return;
  if (type === 'hover' && ac.currentTime - lastUi < 0.06) return;
  lastUi = ac.currentTime;
  UI[type]();
}
// 给一个容器挂上界面音（事件委托）：selector 命中的元素悬停/点击时出声
export function bindUiSounds(root, selector) {
  let lastEl = null;
  root.addEventListener('pointerover', (e) => {
    const el = e.target.closest?.(selector);
    if (el && el !== lastEl && e.pointerType === 'mouse') uiSound('hover');
    lastEl = el;
  }, { passive: true });
  root.addEventListener('click', (e) => {
    const el = e.target.closest?.(selector);
    if (el) uiSound(el.matches('.primary, .gold, .btn-primary') ? 'confirm' : 'click');
  }, { passive: true });
}
