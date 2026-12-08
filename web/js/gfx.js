// 画质系统：统一管理画质档位、特效开关和自动降级。
// 档位：ultra 极致 / high 高 / medium 中 / low 低；mode=auto 时按设备能力选初始档位，运行中掉帧会自动降一档。
// 页面上所有"重"效果（动态背景、后期、粒子密度、3D 倾斜、毛玻璃）都先问这里。
// 结果写到 <html data-gfx="high" data-motion="full|reduced" data-ui="ashen|classic">，CSS 也据此降级。

const KEY = 'ca.gfx.v1';
export const LEVELS = ['low', 'medium', 'high', 'ultra'];
export const LEVEL_NAMES = { low: '低', medium: '中', high: '高', ultra: '极致' };

// 每档的具体参数
const PRESET = {
  low:    { particles: 0.35, postfx: false, bloom: 0,    grain: false, aberration: false, backdrop: 'static', tilt: false, blur: false, dprCap: 1,   intro: false },
  medium: { particles: 0.7,  postfx: true,  bloom: 0.55, grain: false, aberration: false, backdrop: 'lite',   tilt: false, blur: true,  dprCap: 1.5, intro: true },
  high:   { particles: 1,    postfx: true,  bloom: 0.85, grain: true,  aberration: false, backdrop: 'full',   tilt: true,  blur: true,  dprCap: 2,   intro: true },
  ultra:  { particles: 1.4,  postfx: true,  bloom: 1,    grain: true,  aberration: true,  backdrop: 'full',   tilt: true,  blur: true,  dprCap: 2.5, intro: true },
};

const DEFAULTS = {
  mode: 'auto',        // auto | manual
  level: null,         // 手动档位（mode=manual 时生效）
  autoLevel: null,     // 自动档位（自动检测 + 掉帧降级的结果，会记住）
  backdrop: true,      // 动态背景
  postfx: true,        // 比赛画面后期（泛光、调色、暗角）
  shake: true,         // 镜头震动
  motion: 'system',    // system | full | reduced
  ui: 'ashen',         // ashen 新界面 | classic 经典界面（回退用）
  fps: false,          // 显示帧率
  safe: false,         // 防闪屏：关掉毛玻璃/混合模式/滤镜动画，背景只画静帧（显卡掉 WebGL 上下文时会自动打开）
};

let prefs = load();
const listeners = new Set();

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {} }

// —— 设备能力探测 ——
let caps = null;
export function capabilities() {
  if (caps) return caps;
  const c = { webgl2: false, webgl: false, renderer: '', software: false };
  try {
    const cv = document.createElement('canvas');
    let gl = cv.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (gl) c.webgl2 = c.webgl = true;
    else { gl = cv.getContext('webgl', { failIfMajorPerformanceCaveat: true }); c.webgl = !!gl; }
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      c.renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
      c.software = /swiftshader|llvmpipe|software|basic render/i.test(c.renderer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {}
  c.cores = navigator.hardwareConcurrency || 4;
  c.memory = navigator.deviceMemory || 8;
  c.saveData = !!navigator.connection?.saveData;
  c.mobile = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  c.backdropFilter = CSS.supports('backdrop-filter', 'blur(2px)') || CSS.supports('-webkit-backdrop-filter', 'blur(2px)');
  c.houdini = !!(window.CSS && CSS.registerProperty);
  return (caps = c);
}

function detectLevel() {
  const c = capabilities();
  if (!c.webgl || c.software || c.saveData) return 'low';
  if (c.mobile || c.cores <= 2 || c.memory <= 2) return 'medium';
  if (c.cores >= 8 && c.memory >= 8 && c.webgl2) return 'high'; // 极致只给手动选
  return 'high';
}

export function level() {
  if (prefs.mode === 'manual' && LEVELS.includes(prefs.level)) return prefs.level;
  if (!LEVELS.includes(prefs.autoLevel)) { prefs.autoLevel = detectLevel(); save(); }
  return prefs.autoLevel;
}

export function reducedMotion() {
  if (prefs.motion === 'reduced') return true;
  if (prefs.motion === 'full') return false;
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// 当前生效的设置：档位预设 × 用户开关 × 设备能力
export function settings() {
  const lv = level();
  const p = { ...PRESET[lv], level: lv };
  const c = capabilities();
  if (!prefs.backdrop || reducedMotion()) p.backdrop = prefs.backdrop ? 'static' : 'off';
  if (!c.webgl && p.backdrop !== 'off') p.backdrop = 'static';
  if (prefs.ui === 'classic') p.backdrop = 'off'; // 经典界面 = 升级前的样子，没有动态背景
  if (!prefs.postfx || !c.webgl) { p.postfx = false; p.bloom = 0; }
  if (reducedMotion()) { p.tilt = false; p.intro = false; p.aberration = false; }
  if (!c.backdropFilter) p.blur = false;
  if (prefs.safe) {
    p.blur = false; p.aberration = false; p.tilt = false;
    if (p.backdrop === 'full' || p.backdrop === 'lite') p.backdrop = 'static';
  }
  p.safe = !!prefs.safe;
  p.shake = prefs.shake && !reducedMotion();
  p.ui = prefs.ui;
  p.fps = prefs.fps;
  return p;
}

export function getPrefs() { return { ...prefs }; }
export function setPrefs(patch) {
  prefs = { ...prefs, ...patch };
  save();
  apply();
}
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// 把当前设置写到 <html> 上，通知订阅者
let cached = null;
// 热路径用：上一次 apply 时算好的设置（粒子、震动这类每帧都要问的）
export function cur() { return cached || (cached = settings()); }

export function apply() {
  const s = settings();
  cached = s;
  const root = document.documentElement;
  root.dataset.gfx = s.level;
  root.dataset.motion = reducedMotion() ? 'reduced' : 'full';
  root.dataset.ui = s.ui;
  root.dataset.blur = s.blur ? 'on' : 'off';
  root.dataset.safe = s.safe ? 'on' : 'off';
  // 经典界面：直接停用新主题样式表，完全回到升级前的样子
  for (const l of document.querySelectorAll('link[data-theme-css]')) l.disabled = s.ui === 'classic';
  fpsMeter(s.fps);
  for (const fn of listeners) { try { fn(s); } catch (e) { console.error(e); } }
  return s;
}

// —— 显卡出问题时自动进防闪屏模式 ——
// WebGL 上下文丢失 = 显卡驱动重置/显存不够/GPU 进程崩了，这时屏幕通常已经闪过黑屏或花屏。
// 同一页面里任何一块 WebGL 画布丢上下文，就打开防闪屏模式并记住（用户可以在「画面」里关回去）。
export function reportGlitch(reason = 'webgl-context-lost') {
  console.warn('画面：检测到显卡异常（' + reason + '），切到防闪屏模式');
  if (prefs.safe) return;
  prefs.safe = true;
  save(); apply();
  window.dispatchEvent(new CustomEvent('gfx-safe', { detail: reason }));
}

// —— 自动降级 ——
// 重画面（比赛、动态背景）在跑时调用 governor.frame(dt)。连续 4 秒平均低于 40fps 就降一档并记住，
// 只在 auto 模式下生效；每次降档后冷静 8 秒再判断，最低降到 low。
// 帧率监测：自己跑一个 rAF 测真实的帧间隔。以前由各个画布在自己的循环里调用 frame()，
// 两个画布同时动会把帧数算成两倍（掩盖卡顿），而 30fps 限速的画布又会被误判成卡顿。
export const governor = {
  acc: 0, n: 0, slow: 0, cool: 0, last: 0,
  frame() {}, // 兼容旧调用：现在由下面的 tick 统一测量
  tick(now = performance.now()) {
    const dt = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    fpsTick(dt);
    if (prefs.mode !== 'auto' || dt <= 0 || dt > 0.5 || document.hidden) return; // 切后台回来的大间隔不算
    if (this.cool > 0) { this.cool -= dt; return; }
    this.acc += dt; this.n++;
    if (this.acc >= 1) {
      const fps = this.n / this.acc;
      this.slow = fps < 40 ? this.slow + 1 : 0;
      this.acc = 0; this.n = 0;
      if (this.slow >= 4) {
        this.slow = 0; this.cool = 8;
        const i = LEVELS.indexOf(level());
        if (i > 0) {
          prefs.autoLevel = LEVELS[i - 1]; save(); apply();
          window.dispatchEvent(new CustomEvent('gfx-downgrade', { detail: prefs.autoLevel }));
        }
      }
    }
  },
  reset() { this.last = 0; this.acc = 0; this.n = 0; this.slow = 0; },
};
if (typeof requestAnimationFrame === 'function') {
  const loop = (now) => { governor.tick(now); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}

// —— 帧率显示 ——
let fpsEl = null, fpsAcc = 0, fpsN = 0;
function fpsMeter(on) {
  if (on && !fpsEl) {
    fpsEl = document.createElement('div');
    fpsEl.className = 'fps-meter';
    fpsEl.textContent = '— fps';
    document.body.append(fpsEl);
  } else if (!on && fpsEl) { fpsEl.remove(); fpsEl = null; }
}
function fpsTick(dt) {
  if (!fpsEl || dt <= 0 || dt > 0.5) return;
  fpsAcc += dt; fpsN++;
  if (fpsAcc >= 0.5) { fpsEl.textContent = `${Math.round(fpsN / fpsAcc)} fps · ${LEVEL_NAMES[level()]}`; fpsAcc = 0; fpsN = 0; }
}
// 没有重画面在跑时，帧率表自己采样
(function idleFps() {
  let last = 0;
  const loop = (t) => { if (fpsEl && governor.last < t - 200) { if (last) fpsTick((t - last) / 1000); } last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})();

// 页面最早期就同步一次（避免新旧主题闪一下）
apply();
matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => apply());
