// 主菜单场景：实时光线步进渲染的灰烬群岛。
// 夜海（波浪法线、菲涅尔反射、月光高光、熔岩倒影）、火山岛（高度场 + 熔岩裂隙自发光）、
// 火山口升起的烟柱（被熔岩从下面照亮）、远处小岛、星空、月亮、飘飞的火星。
// 全部程序化生成，无贴图。按画质档位调步数和分辨率；不支持 WebGL 时调用方退回静态背景。

import { cur as gfx, governor, onChange, reportGlitch } from './gfx.js';

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform vec2 res;
uniform float t;
uniform vec2 mouse;
uniform float q;      // 0 中 / 1 高
uniform float fade;   // 入场淡入
uniform float erupt;  // 0..1 喷发强度（点击菜单时一闪）

#define STEPS_HI 96
#define PI 3.14159265

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p){ return fract(sin(dot(p, vec3(17.1, 113.7, 51.3))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
const mat2 R2 = mat2(0.8, -0.6, 0.6, 0.8);
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * noise(p); p = R2 * p * 2.02 + 3.1; a *= 0.5; } return v; }
float fbm3(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ v += a * noise(p); p = R2 * p * 2.02 + 3.1; a *= 0.5; } return v; }
// 山脊噪声：做出火山的沟壑
float ridged(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ float n = 1.0 - abs(noise(p) * 2.0 - 1.0); v += a * n * n; p = R2 * p * 2.1 + 1.7; a *= 0.5; } return v; }

// —— 地形 ——
// 主岛：火山锥在 (0, 0, 6)，几座小岛散在海上
const vec3 VC = vec3(1.7, 0.0, 10.0);
float islandH(vec2 p, out float lavaMask){
  vec2 d = p - VC.xz;
  float r = length(d);
  float cone = 1.9 * exp(-r * r * 0.22) + 0.5 * exp(-r * r * 0.05);
  float crater = 0.5 * exp(-r * r * 4.0);
  float rid = ridged(d * 0.9 + 4.0);
  float h = cone - crater + (rid - 0.45) * 0.35 * smoothstep(0.0, 1.2, cone) + (fbm3(d * 2.3) - 0.5) * 0.08;
  // 熔岩：沿山脊之间的沟往下流，靠近山顶更亮
  float flow = smoothstep(0.78, 0.96, 1.0 - abs(noise(vec2(atan(d.y, d.x) * 2.6, r * 0.7)) * 2.0 - 1.0));
  lavaMask = flow * smoothstep(3.2, 0.3, r) * smoothstep(0.1, 0.5, cone) * 1.3 + smoothstep(0.42, 0.0, r) * 1.6;
  // 小岛
  h = max(h, 0.42 * exp(-dot(p - vec2(-5.5, 9.0), p - vec2(-5.5, 9.0)) * 0.35) + (fbm3(p * 1.7) - 0.5) * 0.12 - 0.05);
  h = max(h, 0.30 * exp(-dot(p - vec2(6.5, 11.0), p - vec2(6.5, 11.0)) * 0.25) + (fbm3(p * 2.1 + 5.0) - 0.5) * 0.10 - 0.06);
  h = max(h, 0.22 * exp(-dot(p - vec2(4.2, 3.6), p - vec2(4.2, 3.6)) * 0.9) + (fbm3(p * 2.7 + 9.0) - 0.5) * 0.08 - 0.06);
  return h - 0.12;
}
float terrain(vec2 p){ float l; return islandH(p, l); }

// —— 天空 ——
vec3 moonDir(){ return normalize(vec3(-0.55, 0.32, 1.0)); }
vec3 sky(vec3 rd, bool stars){
  float y = max(rd.y, 0.0);
  vec3 c = mix(vec3(0.075, 0.07, 0.085), vec3(0.012, 0.016, 0.035), pow(y, 0.45));
  // 地平线上被火山映红的一圈
  float toV = max(dot(normalize(vec3(rd.x, 0.0, rd.z)), vec3(0.0, 0.0, 1.0)), 0.0);
  c += vec3(0.55, 0.16, 0.05) * pow(toV, 6.0) * exp(-y * 9.0) * 0.55;
  vec3 md = moonDir();
  float m = dot(rd, md);
  c += vec3(0.75, 0.8, 0.9) * smoothstep(0.9993, 0.99965, m);           // 月盘
  c += vec3(0.25, 0.3, 0.42) * pow(max(m, 0.0), 60.0) * 0.6;            // 月晕
  c += vec3(0.12, 0.14, 0.2) * pow(max(m, 0.0), 6.0) * 0.25;
  if (stars && rd.y > 0.0) {
    vec2 sp = rd.xz / (rd.y + 0.35) * 120.0;
    vec2 id = floor(sp);
    float h = hash(id);
    float s = smoothstep(0.985, 1.0, h) * smoothstep(0.9, 0.0, length(fract(sp) - 0.5) * 2.4);
    s *= 0.6 + 0.4 * sin(t * (1.0 + h * 4.0) + h * 70.0);
    c += vec3(0.85, 0.88, 1.0) * s * smoothstep(0.02, 0.25, rd.y) * 0.9;
  }
  return c;
}

// —— 烟柱：火山口上方一个朝向相机的竖直面上的噪声体 ——
vec4 plume(vec3 ro, vec3 rd){
  float tp = (VC.z - ro.z) / rd.z;
  if (tp <= 0.0) return vec4(0.0);
  vec3 p = ro + rd * tp;
  float hgt = p.y - 1.55;
  if (hgt < -0.2) return vec4(0.0);
  float bend = hgt * hgt * 0.09 + hgt * 0.25;                // 烟被风吹向右边
  float x = p.x - VC.x - bend;
  float w = 0.3 + hgt * 0.55;
  float n = fbm(vec2(x * 1.3, hgt * 1.1 - t * 0.22)) * 0.7 + fbm(vec2(x * 3.1 + 7.0, hgt * 2.4 - t * 0.5)) * 0.4;
  float d = smoothstep(w, w * 0.15, abs(x) + (n - 0.55) * w * 1.6) * smoothstep(-0.2, 0.3, hgt) * smoothstep(7.5, 2.0, hgt);
  d *= 0.85 + erupt * 0.6;
  vec3 col = mix(vec3(0.95, 0.38, 0.1) * (1.6 + erupt * 2.0), vec3(0.07, 0.065, 0.07), smoothstep(-0.1, 1.4, hgt));
  col += vec3(0.25, 0.27, 0.32) * pow(max(dot(rd, moonDir()), 0.0), 3.0) * 0.15 * smoothstep(0.5, 3.0, hgt);
  return vec4(col, clamp(d * 0.92, 0.0, 1.0));
}

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y;
  // 相机：慢慢左右摇，鼠标带一点视差
  float sway = sin(t * 0.05) * 0.35;
  vec3 ro = vec3(sway + (mouse.x - 0.5) * 0.6, 0.62 + (mouse.y - 0.5) * 0.18 + sin(t * 0.21) * 0.015, -2.6);
  vec3 ta = vec3(0.9 + (mouse.x - 0.5) * 0.4, 0.95, 10.0);
  vec3 fw = normalize(ta - ro), rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw)), up = cross(fw, rt);
  vec3 rd = normalize(fw * 1.55 + rt * uv.x + up * uv.y);

  vec3 col;
  float tWater = rd.y < 0.0 ? -ro.y / rd.y : 1e9;
  float tMax = min(tWater, 30.0);
  // 步进地形
  float tt = 0.05, hit = -1.0;
  int steps = q > 0.5 ? STEPS_HI : 56;
  for (int i = 0; i < STEPS_HI; i++) {
    if (i >= steps) break;
    vec3 p = ro + rd * tt;
    float d = p.y - terrain(p.xz);
    if (d < 0.002 * tt) { hit = tt; break; }
    tt += max(0.006, d * 0.38);
    if (tt > tMax) break;
  }
  vec3 md = moonDir();
  vec3 lavaC = vec3(1.0, 0.36, 0.06);
  if (hit > 0.0) {
    vec3 p = ro + rd * hit;
    float lava;
    float h = islandH(p.xz, lava);
    vec2 e = vec2(0.01, 0.0);
    vec3 n = normalize(vec3(terrain(p.xz - e.xy) - terrain(p.xz + e.xy), 2.0 * e.x, terrain(p.xz - e.yx) - terrain(p.xz + e.yx)));
    vec3 rock = mix(vec3(0.02, 0.019, 0.022), vec3(0.075, 0.068, 0.07), fbm3(p.xz * 6.0));
    rock = mix(rock, vec3(0.16, 0.15, 0.13), smoothstep(0.05, 0.0, h) * 0.6);    // 海边湿沙
    vec3 kl = normalize(vec3(-0.75, 0.55, -0.35));   // 主光：左前方的冷月光
    float dif = max(dot(n, kl), 0.0);
    float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    col = rock * (0.05 + dif * vec3(0.55, 0.65, 0.95) * 1.6) + vec3(0.25, 0.3, 0.45) * rim * 0.08 * dif;
    // 火山口的光把附近岩石照红
    float rv = length(p.xz - VC.xz);
    col += rock * lavaC * (1.6 + erupt * 3.0) * exp(-rv * 2.2) * max(0.25, n.y);
    // 熔岩自发光，带脉动
    float pulse = 0.8 + 0.2 * sin(t * 1.7 + p.x * 3.0) + erupt;
    float lv = clamp(lava, 0.0, 1.5) * (0.6 + 0.4 * fbm3(p.xz * 9.0 - t * 0.15));
    vec3 emis = lavaC * lv * pulse * 2.2 + vec3(1.0, 0.8, 0.4) * pow(lv, 3.0) * 0.9;
    // 雾
    float fog = 1.0 - exp(-hit * 0.03);
    col = mix(col, sky(rd, false) * 0.9 + vec3(0.02, 0.018, 0.022), fog);
    col += emis * exp(-hit * 0.02);   // 熔岩自发光穿透雾
  } else if (rd.y < 0.0 && tWater < 30.0) {
    vec3 p = ro + rd * tWater;
    // 海浪法线：两层噪声
    vec2 wp = p.xz;
    float e = 0.04;
    float w0 = fbm3(wp * 1.8 + vec2(t * 0.12, t * 0.07)) + 0.5 * fbm3(wp * 5.0 - vec2(t * 0.25, -t * 0.18));
    float wx = fbm3((wp + vec2(e, 0.0)) * 1.8 + vec2(t * 0.12, t * 0.07)) + 0.5 * fbm3((wp + vec2(e, 0.0)) * 5.0 - vec2(t * 0.25, -t * 0.18));
    float wz = fbm3((wp + vec2(0.0, e)) * 1.8 + vec2(t * 0.12, t * 0.07)) + 0.5 * fbm3((wp + vec2(0.0, e)) * 5.0 - vec2(t * 0.25, -t * 0.18));
    float amp = 0.06 * smoothstep(30.0, 4.0, tWater);
    vec3 n = normalize(vec3(-(wx - w0) / e * amp, 1.0, -(wz - w0) / e * amp));
    vec3 rf = reflect(rd, n);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    vec3 refl = sky(rf, true);
    // 熔岩和火山口的倒影：反射方向指向火山时加橙光（拉长的光柱）
    vec3 toV = normalize(VC + vec3(0.0, 1.0, 0.0) - p);
    float vr = pow(max(dot(normalize(vec3(rf.x * 0.35, rf.y, rf.z)), normalize(vec3(toV.x * 0.35, toV.y, toV.z))), 0.0), 120.0);
    refl += lavaC * vr * (2.5 + erupt * 4.0);
    // 月光高光
    refl += vec3(0.85, 0.9, 1.0) * pow(max(dot(rf, md), 0.0), 600.0) * 3.0;
    vec3 deep = vec3(0.006, 0.014, 0.022);
    col = mix(deep, refl, fres);
    // 岸边浪花：离地形近的地方
    float shore = terrain(p.xz);
    col += vec3(0.5, 0.55, 0.6) * smoothstep(-0.05, 0.0, shore) * (0.4 + 0.6 * noise(p.xz * 12.0 + t)) * 0.25;
    float fog = 1.0 - exp(-tWater * 0.06);
    col = mix(col, sky(rd, false), fog * 0.85);
  } else {
    col = sky(rd, true);
  }
  // 烟柱叠在前面
  vec4 pl = plume(ro, rd);
  float tp = (VC.z - ro.z) / rd.z;
  if (hit < 0.0 || hit > tp) col = mix(col, pl.rgb, pl.a);

  // 火星（屏幕空间，三层）
  vec2 sp = gl_FragCoord.xy / res.y;
  float em = 0.0;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float sc = 7.0 + fk * 6.0;
    vec2 g = sp * sc + vec2(mouse.x * (0.5 + fk), 0.0);
    g.y -= t * (0.05 + fk * 0.035);
    g.x += sin(g.y * 0.4 + fk * 3.0) * 0.5;
    vec2 id = floor(g), f = fract(g) - 0.5;
    float h = hash(id + fk * 17.0);
    if (h > 0.8) {
      vec2 o = vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5;
      float d = length(f - o * 0.7);
      em += smoothstep(0.08, 0.0, d) * (0.5 + 0.5 * sin(t * (2.0 + h * 6.0) + h * 30.0)) * (h - 0.8) * 5.0;
    }
  }
  col += vec3(1.0, 0.5, 0.15) * em * (0.6 + erupt);

  // 色调：ACES 近似 + 暗角 + 抖动
  col *= 1.25;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  vec2 vq = gl_FragCoord.xy / res - 0.5;
  col *= 1.0 - dot(vq, vq) * 0.9;
  col = pow(col, vec3(0.92));
  col += (hash(gl_FragCoord.xy + fract(t) * 7.0) - 0.5) / 180.0;
  gl_FragColor = vec4(col * fade, 1.0);
}`;

export function initScene(host) {
  const s0 = gfx();
  if (s0.backdrop === 'off' || s0.level === 'low') return null;
  const canvas = document.createElement('canvas');
  canvas.className = 'scene-gl';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  // 不指定 powerPreference：同一页面里的几块 WebGL 画布偏好不一致时，多显卡/虚拟显示器的机器上 Chrome 可能把它们放到
  // 不同的适配器上，合成时跨卡拷贝，表现就是闪屏、花屏
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false });
  if (!gl) { canvas.remove(); return null; }
  const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) { console.warn('主菜单场景着色器失败，退回静态背景', e); canvas.remove(); return null; }
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  for (const n of ['res', 't', 'mouse', 'q', 'fade', 'erupt']) U[n] = gl.getUniformLocation(prog, n);

  let still = false, raf = 0, alive = true, visible = true, t0 = performance.now(), erupt = 0, lastFrame = 0;
  const mouse = [0.5, 0.5], target = [0.5, 0.5];
  let scale = 0.5;
  const size = () => {
    const s = gfx();
    scale = s.level === "ultra" ? 0.85 : s.level === "high" ? 0.66 : 0.45;
    const r = host.getBoundingClientRect();
    // 窄屏（手机）按比例会太糊：宽度至少 min(屏宽, 560) 像素
    const k = Math.max(scale, Math.min(1, 560 / Math.max(1, r.width)));
    // 光线步进按像素计费：再按总像素封顶，4K/超宽屏上不至于压垮显卡
    const budget = s.level === 'ultra' ? 2.4e6 : s.level === 'high' ? 1.4e6 : 0.6e6;
    const kk = Math.min(k, Math.sqrt(budget / Math.max(1, r.width * r.height)));
    const w = Math.max(200, Math.round(r.width * kk)), hh = Math.max(120, Math.round(r.height * kk));
    // 尺寸没变就别重设：给 canvas.width 赋值（哪怕同一个数）会把画面清成黑的，下一帧画上之前就是一次黑闪
    if (canvas.width === w && canvas.height === hh) return;
    canvas.width = w; canvas.height = hh;
    gl.viewport(0, 0, w, hh);
    lastFrame = 0; // 尺寸变了马上重画，不等节流
    if (!alive && still) stillFrame(); // 静帧模式下没有循环，自己补画一帧
  };
  const frame = (now) => {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) return;
    const s = gfx();
    if (now - lastFrame < (s.level === 'medium' ? 32 : 15.5)) return; // 中档 30fps，其余最多 60fps（高刷屏不多画）
    lastFrame = now;
    governor.frame(now);
    mouse[0] += (target[0] - mouse[0]) * 0.035;
    mouse[1] += (target[1] - mouse[1]) * 0.035;
    erupt *= 0.96;
    const tt = (now - t0) / 1000;
    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform1f(U.t, tt + 20);
    gl.uniform2f(U.mouse, mouse[0], mouse[1]);
    gl.uniform1f(U.q, s.level === 'medium' ? 0 : 1);
    gl.uniform1f(U.fade, Math.min(1, tt / 1.8));
    gl.uniform1f(U.erupt, erupt);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const onMove = (e) => { target[0] = e.clientX / innerWidth; target[1] = 1 - e.clientY / innerHeight; };
  addEventListener('pointermove', onMove, { passive: true });
  const ro = new ResizeObserver(size); ro.observe(host);
  const io = new IntersectionObserver((es) => { visible = es[0].isIntersecting; }); io.observe(host);
  const stillFrame = () => { alive = true; lastFrame = 0; frame(performance.now() + 30000); alive = false; cancelAnimationFrame(raf); };
  const off = onChange((s) => {
    if (s.level === 'low' || s.backdrop === 'off') return api.destroy();
    size();
    if (s.backdrop === 'static' && !still) { still = true; stillFrame(); } // 例如刚打开防闪屏模式
    else if (s.backdrop !== 'static' && still) { still = false; alive = true; raf = requestAnimationFrame(frame); }
  });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); api.destroy(); reportGlitch('主菜单场景'); });
  size();
  if (gfx().backdrop === 'static') { still = true; stillFrame(); }
  else raf = requestAnimationFrame(frame);
  const api = {
    erupt() { erupt = 1; },
    destroy() { alive = false; still = false; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); off(); removeEventListener('pointermove', onMove); canvas.remove(); },
  };
  return api;
}
