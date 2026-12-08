// 群岛争霸 · 画面增强（独立于游戏逻辑，删掉这个文件和 theme.css 就回到原样）
// 挂在灰烬群岛大服务里（/city/）时，复用试炼场的画质系统、动态背景和画面设置（/js/gfx.js 等，同源共享设置）；
// 单独运行城邦服务时那些文件不存在，就只用 CSS 层，不报错。
// 地图增强：给每张 .mapwrap 加一层烛光 + 云影 + 高光（纯 CSS 动画，不碰 SVG 内容）。

let gfx = null;

async function loadShared() {
  if (!location.pathname.startsWith('/city')) return; // 单独运行：没有共享文件
  try {
    gfx = await import('/js/gfx.js');
    const { initBackdrop } = await import('/js/backdrop.js');
    import('/js/audio.js').then(({ startAmbient, bindUiSounds }) => {
      startAmbient('city');
      bindUiSounds(document, '.btn, .kinds button, .seg button, .nav a, .tabs button, .vic, .seat.add, .yr, button.pill, .realm a');
    }).catch(() => {});
    initBackdrop(document.querySelector('.bg'), { accent: [0.88, 0.58, 0.26] });
    const right = document.querySelector('.top-right');
    if (right && !document.getElementById('gfx-pill')) {
      const b = document.createElement('button');
      b.className = 'pill gfx-pill';
      b.id = 'gfx-pill';
      b.title = '画面设置：画质、特效、界面风格（和试炼场共用）';
      b.innerHTML = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="3" width="13" height="9" rx="1.5"/><path d="M5.5 14.5h5M8 12v2.5"/></svg><span class="label">画面</span>';
      b.onclick = async () => (await import('/js/gfx-ui.js')).openGfx();
      right.prepend(b);
    }
  } catch (e) { console.info('画面增强：共享画质系统不可用，只用样式层', e?.message || e); }
}

function decorateMaps(root = document) {
  for (const w of root.querySelectorAll('.mapwrap:not([data-fx])')) {
    w.dataset.fx = '1';
    const fx = document.createElement('div');
    fx.className = 'map-fx';
    fx.setAttribute('aria-hidden', 'true');
    fx.innerHTML = '<div class="clouds"></div><div class="candle"></div><div class="sheen"></div>';
    w.append(fx);
  }
}

// 首页头图：外圈慢慢转动的符文环（SVG 环形文字 + 刻度）
function decorateHero(root = document) {
  for (const m of root.querySelectorAll('.hero-map:not([data-fx])')) {
    m.dataset.fx = '1';
    const ring = document.createElement('div');
    ring.className = 'rune-ring';
    ring.setAttribute('aria-hidden', 'true');
    const ticks = Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * Math.PI * 2, r1 = i % 6 ? 96.5 : 95, r2 = 98;
      return `<line x1="${(100 + Math.cos(a) * r1).toFixed(2)}" y1="${(100 + Math.sin(a) * r1).toFixed(2)}" x2="${(100 + Math.cos(a) * r2).toFixed(2)}" y2="${(100 + Math.sin(a) * r2).toFixed(2)}"/>`;
    }).join('');
    const txt = 'THE ASHEN ISLES ✦ 灰烬群岛 ✦ SIX CROWNS ONE ISLE ✦ 书信 · 条约 · 战争 · 霸业 ✦ ';
    ring.innerHTML = `<svg viewBox="0 0 200 200"><defs><path id="rr-path" d="M100,100 m-90,0 a90,90 0 1,1 180,0 a90,90 0 1,1 -180,0"/></defs>
      <g class="ticks">${ticks}</g><circle cx="100" cy="100" r="93" class="band"/>
      <text><textPath href="#rr-path" textLength="563">${txt}</textPath></text></svg>`;
    m.append(ring);
  }
}

// 烛光跟鼠标
let lightRaf = 0, lightEv = null;
addEventListener('pointermove', (e) => {
  lightEv = e;
  if (lightRaf) return;
  lightRaf = requestAnimationFrame(() => {
    lightRaf = 0;
    const w = lightEv.target.closest?.('.mapwrap');
    if (!w || gfx?.cur?.().level === 'low') return;
    // 变量写在烛光层自己身上：写在 .mapwrap 上会让整张 SVG 地图每次挪鼠标都重算样式
    const c = w.querySelector('.map-fx .candle');
    if (!c) return;
    const r = w.getBoundingClientRect();
    c.style.setProperty('--lx', `${(((lightEv.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
    c.style.setProperty('--ly', `${(((lightEv.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
  });
}, { passive: true });

// 换页：顶栏下方扫过一道熔金光
addEventListener('hashchange', () => {
  if (gfx?.cur?.().level === 'low' || document.documentElement.dataset.motion === 'reduced') return;
  let el = document.querySelector('.route-sweep');
  if (!el) { el = document.createElement('div'); el.className = 'route-sweep'; el.setAttribute('aria-hidden', 'true'); document.body.append(el); }
  el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
});

// 顶栏滚动变玻璃
const bar = document.querySelector('.topbar');
const onScroll = () => bar?.classList.toggle('scrolled', scrollY > 8);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// 页面是动态渲染的：观察新出现的地图
let pending = false;
new MutationObserver(() => {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; decorateMaps(); decorateHero(); });
}).observe(document.getElementById('view') || document.body, { childList: true, subtree: true });
decorateMaps();
decorateHero();
loadShared();
