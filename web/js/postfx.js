// 比赛画面后期：把 2D 画布当贴图，在 WebGL 里做泛光（亮部提取 → 降采样 → 双向高斯模糊）、
// 电影调色（轻 S 曲线、暗部偏冷亮部偏暖）、暗角、胶片颗粒、边缘色差。
// 叠在原画布上面显示；原画布照常绘制（录视频、截图、降级时直接露出来）。
// 任何一步失败（不支持 WebGL、编译失败、上下文丢失）都会自动关掉，退回原画布。

import { reportGlitch, settings } from './gfx.js';

const VS = `attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

const BRIGHT = `precision mediump float; varying vec2 uv; uniform sampler2D src; uniform vec2 texel; uniform float thr;
void main(){
  // 4 点取样顺带降采样，减少闪烁
  vec3 c = texture2D(src, uv + texel * vec2(-1.0, -1.0)).rgb + texture2D(src, uv + texel * vec2(1.0, -1.0)).rgb
         + texture2D(src, uv + texel * vec2(-1.0, 1.0)).rgb + texture2D(src, uv + texel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(thr, thr + 0.35, l);
  gl_FragColor = vec4(c * k, 1.0);
}`;

const BLUR = `precision mediump float; varying vec2 uv; uniform sampler2D src; uniform vec2 dir;
void main(){
  vec3 c = texture2D(src, uv).rgb * 0.227027;
  c += texture2D(src, uv + dir * 1.384615).rgb * 0.316216;
  c += texture2D(src, uv - dir * 1.384615).rgb * 0.316216;
  c += texture2D(src, uv + dir * 3.230769).rgb * 0.070270;
  c += texture2D(src, uv - dir * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}`;

const COMPOSITE = `precision mediump float; varying vec2 uv; uniform sampler2D src; uniform sampler2D bloomA; uniform sampler2D bloomB;
uniform float bloom; uniform float grain; uniform float ab; uniform float vig; uniform float t; uniform vec2 res;
float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
void main(){
  vec2 d = uv - 0.5;
  vec3 c;
  if (ab > 0.0) {
    vec2 o = d * ab * 0.0035;
    c = vec3(texture2D(src, uv + o).r, texture2D(src, uv).g, texture2D(src, uv - o).b);
  } else c = texture2D(src, uv).rgb;
  vec3 b = texture2D(bloomA, uv).rgb * 0.65 + texture2D(bloomB, uv).rgb * 0.75;
  c += b * bloom;
  // 调色：暗部微冷、亮部微暖，轻 S 曲线，饱和度略升
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += mix(vec3(-0.004, 0.0, 0.012), vec3(0.018, 0.008, -0.01), smoothstep(0.15, 0.85, l));
  c = mix(vec3(l), c, 1.08);
  c = c / (1.0 + max(c - 1.0, 0.0));          // 柔和压高光，防止泛光烧白
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);   // S 曲线
  // 暗角
  c *= 1.0 - vig * smoothstep(0.35, 0.95, length(d * vec2(1.0, 0.85)) * 1.25);
  // 颗粒
  if (grain > 0.0) c += (hash(uv * res + fract(t * 7.13) * 100.0) - 0.5) * grain;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export class PostFX {
  static supported() {
    try { const c = document.createElement('canvas'); const g = c.getContext('webgl'); g?.getExtension('WEBGL_lose_context')?.loseContext(); return !!g; } catch { return false; }
  }

  constructor(stage, src) {
    this.src = src;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'postfx';
    this.canvas.setAttribute('aria-hidden', 'true');
    src.after(this.canvas);
    this.ok = this.init();
    if (!this.ok) this.dispose();
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; this.canvas.style.display = 'none'; if (!this.disposing) reportGlitch('比赛后期'); });
  }

  init() {
    const gl = this.gl = this.canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) return false;
    try {
      this.pBright = this.program(BRIGHT);
      this.pBlur = this.program(BLUR);
      this.pComp = this.program(COMPOSITE);
    } catch (e) { console.warn('后期着色器编译失败，退回普通画面', e); return false; }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.srcTex = this.texture();
    this.fbos = [];
    return true;
  }

  program(fs) {
    const gl = this.gl;
    const sh = (type, s) => { const o = gl.createShader(type); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  texture() {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  fbo(w, h) {
    const gl = this.gl, tex = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  }

  resize(w, h) {
    const gl = this.gl;
    if (this.canvas.width === w && this.canvas.height === h && this.fbos.length) return;
    this.canvas.width = w; this.canvas.height = h;
    for (const f of this.fbos) { gl.deleteFramebuffer(f.fb); gl.deleteTexture(f.tex); }
    // 两级泛光：1/4 分辨率（近光晕）和 1/8 分辨率（大范围辉光），每级两张做来回模糊
    const w4 = Math.max(8, w >> 2), h4 = Math.max(8, h >> 2), w8 = Math.max(4, w >> 3), h8 = Math.max(4, h >> 3);
    this.fbos = [this.fbo(w4, h4), this.fbo(w4, h4), this.fbo(w8, h8), this.fbo(w8, h8)];
  }

  pass(prog, target, setup) {
    const gl = this.gl;
    gl.useProgram(prog.p);
    if (target) { gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb); gl.viewport(0, 0, target.w, target.h); }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height); }
    setup(prog.u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  bind(unit, tex) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }

  render(time) {
    if (!this.ok) return false;
    const gl = this.gl, src = this.src;
    if (gl.isContextLost()) { this.ok = false; return false; }
    const s = settings();
    this.resize(src.width, src.height);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // 1. 上传当前帧
    this.bind(0, this.srcTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    const [a, b, c, d] = this.fbos;
    if (s.bloom > 0) {
      // 2. 亮部提取到 1/4
      this.pass(this.pBright, a, (u) => { this.bind(0, this.srcTex); gl.uniform1i(u.src, 0); gl.uniform2f(u.texel, 1 / src.width, 1 / src.height); gl.uniform1f(u.thr, 0.52); });
      // 3. 1/4 级模糊（横、竖）
      const blur = (from, to, dx, dy) => this.pass(this.pBlur, to, (u) => { this.bind(0, from.tex); gl.uniform1i(u.src, 0); gl.uniform2f(u.dir, dx / from.w, dy / from.h); });
      blur(a, b, 1, 0); blur(b, a, 0, 1);
      // 4. 1/8 级：从 1/4 结果降采样再模糊两轮，光晕更大更柔
      blur(a, c, 1.5, 0); blur(c, d, 0, 1.5);
      if (s.level === 'ultra' || s.level === 'high') { blur(d, c, 2.5, 0); blur(c, d, 0, 2.5); }
    }
    // 5. 合成到屏幕
    this.pass(this.pComp, null, (u) => {
      this.bind(0, this.srcTex); gl.uniform1i(u.src, 0);
      this.bind(1, a.tex); gl.uniform1i(u.bloomA, 1);
      this.bind(2, d.tex); gl.uniform1i(u.bloomB, 2);
      gl.uniform1f(u.bloom, s.bloom * 0.9);
      gl.uniform1f(u.grain, s.grain ? 0.035 : 0);
      gl.uniform1f(u.ab, s.aberration ? 1 : 0);
      gl.uniform1f(u.vig, 0.38);
      gl.uniform1f(u.t, time);
      gl.uniform2f(u.res, this.canvas.width, this.canvas.height);
    });
    return true;
  }

  show(on) { this.canvas.style.display = on ? '' : 'none'; }

  dispose() {
    const gl = this.gl;
    this.disposing = true; // 自己主动释放上下文也会触发 webglcontextlost，别当成显卡出错
    try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
    this.canvas.remove();
    this.ok = false;
  }
}
