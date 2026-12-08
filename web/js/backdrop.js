// 动态背景：灰烬群岛的夜空。远处火山口的余光、层层翻涌的烟雾、往上飘的火星、一束斜照的光。
// 全部在一个片元着色器里程序化生成（没有贴图），按画质档位降分辨率/降帧率；
// 不支持 WebGL 或用户关掉动态背景时，退回 CSS 渐变（.bg-aurora）。

import { governor, onChange, reportGlitch, settings } from './gfx.js';

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
precision mediump float;
uniform vec2 res;
uniform float t;
uniform vec2 mouse;
uniform float q;        // 质量：0 精简 / 1 完整
uniform float scroll;   // 页面滚动（0..1），火光随之变暗
uniform vec3 accent;    // 主色（火光）

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) { if (float(i) > 2.0 + q * 2.0) break; v += a * noise(p); p = r * p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
// 一层火星：网格里每格一颗，往上飘，左右摆
float embers(vec2 uv, float scale, float speed, float seed){
  vec2 g = uv * scale;
  g.y -= t * speed;
  g.x += sin(g.y * 0.35 + seed) * 0.6;
  vec2 id = floor(g), f = fract(g) - 0.5;
  float h = hash(id + seed);
  if (h < 0.72) return 0.0;
  vec2 o = vec2(hash(id + 3.1 + seed), hash(id + 7.7 + seed)) - 0.5;
  float d = length(f - o * 0.7);
  float tw = 0.55 + 0.45 * sin(t * (2.0 + h * 5.0) + h * 40.0);
  return smoothstep(0.09, 0.0, d) * tw * (h - 0.72) * 3.6;
}
void main(){
  vec2 uv = gl_FragCoord.xy / res;
  float asp = res.x / res.y;
  vec2 p = vec2((uv.x - 0.5) * asp, uv.y);
  vec2 m = (mouse - 0.5) * vec2(0.06, 0.04);

  // 天空：上冷下暖
  vec3 sky = mix(vec3(0.030, 0.036, 0.055), vec3(0.012, 0.014, 0.022), uv.y);
  // 远处火山口的余光（画面下方偏右）
  vec2 vc = vec2(0.32 * asp * 0.5 + m.x * 0.5, -0.08);
  float glow = exp(-length((p - vc) * vec2(0.55, 1.6)) * 2.4);
  float heat = (1.0 - scroll * 0.7);
  sky += accent * glow * 0.42 * heat;
  sky += vec3(0.55, 0.16, 0.05) * exp(-length((p - vc) * vec2(1.4, 3.2)) * 3.0) * 0.35 * heat;

  // 烟雾：两层不同速度，近层跟鼠标多移一点（视差）
  vec2 sp = p * 1.6 + m * 2.0;
  float s1 = fbm(sp + vec2(t * 0.012, -t * 0.006));
  float s2 = fbm(sp * 2.1 + vec2(-t * 0.02, t * 0.004) + s1 * 0.8);
  float smoke = smoothstep(0.35, 0.95, s1 * 0.6 + s2 * 0.55);
  vec3 smokeCol = mix(vec3(0.07, 0.075, 0.09), accent * 0.35, glow * 1.2);
  sky = mix(sky, smokeCol, smoke * (0.28 + 0.25 * (1.0 - uv.y)));

  // 远山剪影：两层岛屿轮廓
  float ridge1 = 0.16 + 0.07 * fbm(vec2(p.x * 1.3 + m.x * 0.6, 3.0)) + 0.05 * exp(-pow((p.x - vc.x) * 3.0, 2.0));
  float ridge2 = 0.08 + 0.05 * fbm(vec2(p.x * 2.4 + m.x * 1.5, 9.0));
  vec3 land1 = vec3(0.022, 0.024, 0.032) + accent * glow * 0.10 * heat;
  sky = mix(sky, land1, smoothstep(ridge1 + 0.004, ridge1 - 0.004, uv.y));
  sky = mix(sky, vec3(0.012, 0.013, 0.018), smoothstep(ridge2 + 0.004, ridge2 - 0.004, uv.y));

  // 一束斜光（从左上照下来）
  if (q > 0.5) {
    float ray = smoothstep(0.32, 0.0, abs((p.x + 0.55 * asp * 0.5) - (1.0 - uv.y) * 0.55 + sin(t * 0.07) * 0.03));
    ray *= (0.6 + 0.4 * fbm(vec2(p.x * 3.0 + t * 0.03, uv.y * 2.0))) * smoothstep(0.1, 1.0, uv.y);
    sky += vec3(0.95, 0.80, 0.55) * ray * 0.035;
  }

  // 火星
  vec2 ep = p + m * 1.5;
  float e = embers(ep, 9.0, 0.06, 1.0) + embers(ep + 3.7, 15.0, 0.10, 7.0) * 0.8;
  if (q > 0.5) e += embers(ep * 0.7 + 1.9, 5.0, 0.035, 13.0) * 1.3;
  e *= smoothstep(1.1, 0.15, uv.y) * heat;
  sky += mix(accent, vec3(1.0, 0.45, 0.15), 0.5) * e * 1.1;

  // 暗角 + 抖动（消掉渐变色带）
  float vig = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(1.1, 1.3)));
  sky *= mix(0.55, 1.0, vig);
  sky += (hash(gl_FragCoord.xy + fract(t)) - 0.5) / 255.0;
  gl_FragColor = vec4(sky, 1.0);
}`;

let inst = null;

export function initBackdrop(host = document.querySelector('.bg-aurora'), { accent = [0.91, 0.62, 0.26] } = {}) {
  if (!host || inst) return inst;
  const canvas = document.createElement('canvas');
  canvas.className = 'bg-gl';
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);
  let gl = null, prog = null, U = {}, raf = 0, running = false, lastDraw = 0, t0 = performance.now();
  const mouse = [0.5, 0.5], mouseT = [0.5, 0.5];
  let cfg = settings();

  function setup() {
    gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false });
    if (!gl) return false;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    } catch (e) { console.warn('背景着色器编译失败，改用静态背景', e); gl = null; return false; }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['res', 't', 'mouse', 'q', 'scroll', 'accent']) U[n] = gl.getUniformLocation(prog, n);
    return true;
  }

  function size() {
    if (!gl) return;
    // 烟雾本来就是糊的：完整档 0.5 倍分辨率、精简档 0.33 倍，再用 CSS 拉伸
    const k = cfg.backdrop === 'full' ? 0.5 : 0.33;
    const w = Math.max(160, Math.round(innerWidth * k)), hgt = Math.max(100, Math.round(innerHeight * k));
    if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function draw(now) {
    mouse[0] += (mouseT[0] - mouse[0]) * 0.04;
    mouse[1] += (mouseT[1] - mouse[1]) * 0.04;
    const sc = Math.min(1, scrollY / Math.max(1, innerHeight * 1.2));
    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform1f(U.t, (now - t0) / 1000);
    gl.uniform2f(U.mouse, mouse[0], mouse[1]);
    gl.uniform1f(U.q, cfg.backdrop === 'full' ? 1 : 0);
    gl.uniform1f(U.scroll, sc);
    gl.uniform3f(U.accent, accent[0], accent[1], accent[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (document.hidden) return;
    // 大厅的 3D 主菜单盖住整屏时，背景不用画
    if (document.body.classList.contains('scene-on') && scrollY < innerHeight * 0.95) return;
    // 精简档 30fps
    if (now - lastDraw < (cfg.backdrop !== 'full' ? 32 : 15.5)) return; // 完整档最多 60fps
    lastDraw = now;
    governor.frame(now);
    draw(now);
  }

  function start() {
    cfg = settings();
    const mode = cfg.backdrop;
    host.dataset.bg = mode;
    if (mode === 'off') { stop(); canvas.style.display = 'none'; return; }
    if (!gl && !setup()) { canvas.style.display = 'none'; host.dataset.bg = 'css'; return; }
    canvas.style.display = '';
    size();
    if (mode === 'static') { stop(); draw(t0 + 40000); return; }
    if (!running) { running = true; raf = requestAnimationFrame(loop); }
  }
  function stop() { running = false; cancelAnimationFrame(raf); }

  const onMove = (e) => { mouseT[0] = e.clientX / innerWidth; mouseT[1] = 1 - e.clientY / innerHeight; };
  const onResize = () => { size(); if (cfg.backdrop === 'static' && gl) draw(t0 + 40000); };
  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('resize', onResize);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); gl = null; reportGlitch('背景画布'); });
  canvas.addEventListener('webglcontextrestored', () => start());
  const off = onChange(() => start());
  start();
  inst = { start, stop, destroy() { stop(); off(); removeEventListener('pointermove', onMove); removeEventListener('resize', onResize); canvas.remove(); inst = null; } };
  return inst;
}
