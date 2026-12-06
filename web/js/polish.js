// 界面细节：顶栏滚动变玻璃、卡片 3D 倾斜、开场 Logo。都受画面设置控制，低画质/减少动效时自动不做。
import { cur as gfx } from './gfx.js';
import { bindUiSounds, startAmbient } from './audio.js';

// 换页：顶栏下方扫过一道熔金光，新页面自带 CSS 入场动画
export function routeSweep() {
  if (gfx().level === 'low' || document.documentElement.dataset.motion === 'reduced') return;
  let el = document.querySelector('.route-sweep');
  if (!el) { el = document.createElement('div'); el.className = 'route-sweep'; el.setAttribute('aria-hidden', 'true'); document.body.append(el); }
  el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
}

export function initPolish() {
  addEventListener('hashchange', routeSweep);
  // 声音：大厅环境配乐（打开「背景音乐」才响）+ 界面音
  startAmbient('menu');
  bindUiSounds(document, '.menu-item, .btn, .gcard, .nav a, .seg button, .mode-card, button.pill, .realm a, .tab, .chip-btn');
  // 顶栏：离开顶部后加 .scrolled
  const bar = document.querySelector('.topbar');
  const onScroll = () => bar?.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // 卡片倾斜：鼠标在卡片上时按位置算出 ±5° 的旋转，写到 --rx/--ry（CSS 在 :hover 时才用）
  let tiltRaf = 0, tiltEv = null;
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    tiltEv = e;
    if (tiltRaf) return;
    tiltRaf = requestAnimationFrame(() => {
      tiltRaf = 0;
      const ev = tiltEv;
      const card = ev.target.closest?.('.mode-card, .tilt');
      if (!card || !gfx().tilt) return;
      const r = card.getBoundingClientRect();
      const px = (ev.clientX - r.left) / r.width - 0.5, py = (ev.clientY - r.top) / r.height - 0.5;
      card.style.setProperty('--ry', `${(px * 7).toFixed(2)}deg`);
      card.style.setProperty('--rx', `${(-py * 5).toFixed(2)}deg`);
    });
  }, { passive: true });
}

// 开场：每个浏览器标签只放一次，约 1.4 秒，点击或按键立刻跳过
export function playIntro() {
  if (!gfx().intro || sessionStorage.getItem('ca.intro')) return;
  sessionStorage.setItem('ca.intro', '1');
  const el = document.createElement('div');
  el.className = 'intro';
  el.innerHTML = '<div class="mark"><img src="/img/icon.svg" alt=""><b>灰烬群岛</b><i></i><span>AI ARENA</span></div>';
  document.body.append(el);
  const done = () => { el.classList.add('out'); setTimeout(() => el.remove(), 800); removeEventListener('keydown', done); };
  el.addEventListener('click', done);
  addEventListener('keydown', done, { once: true });
  setTimeout(done, 1500);
}
