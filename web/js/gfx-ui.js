// 画面设置弹窗：画质档位、动态背景、后期特效、镜头震动、动效、界面风格、帧率显示。
import { capabilities, getPrefs, LEVEL_NAMES, LEVELS, setPrefs, settings } from './gfx.js';
import { h, modal, toast } from './ui.js';
import { audioPrefs, setAudioPrefs, uiSound } from './audio.js';

const LEVEL_DESC = {
  low: '关掉后期和动态背景，粒子减到三分之一。老电脑、核显或远程桌面用。',
  medium: '动态背景精简版、轻度泛光，不加胶片颗粒。笔记本省电用。',
  high: '完整动态背景、泛光、调色、暗角、胶片颗粒、卡片 3D 倾斜。',
  ultra: '再加色差、更多粒子和更高的渲染分辨率。需要独立显卡。',
};

export function openGfx() {
  modal((box, close) => {
    box.classList.add('gfx-modal');
    const body = h('div', { class: 'gfx-body' });
    const render = () => {
      const p = getPrefs(), s = settings(), c = capabilities();
      const seg = (items, cur, onPick) => h('div', { class: 'seg' }, items.map(([v, label]) => h('button', { class: cur === v ? 'on' : '', onclick: () => { onPick(v); render(); } }, label)));
      const sw = (key, label, hint) => h('label', { class: 'gfx-row toggle' },
        h('span', { class: 'gfx-k' }, h('b', {}, label), hint ? h('small', {}, hint) : null),
        h('input', { type: 'checkbox', checked: p[key], onchange: (e) => { setPrefs({ [key]: e.target.checked }); render(); } }),
        h('span', { class: 'knob' }));
      const a = audioPrefs();
      const asw = (key, label, hint) => h('label', { class: 'gfx-row toggle' },
        h('span', { class: 'gfx-k' }, h('b', {}, label), hint ? h('small', {}, hint) : null),
        h('input', { type: 'checkbox', checked: a[key], onchange: (e) => { setAudioPrefs({ [key]: e.target.checked }); uiSound('click'); render(); } }),
        h('span', { class: 'knob' }));
      const cur = p.mode === 'auto' ? 'auto' : p.level;
      body.replaceChildren(
        h('div', { class: 'gfx-row col' },
          h('span', { class: 'gfx-k' }, h('b', {}, '画质'), h('small', {}, p.mode === 'auto' ? `自动：当前「${LEVEL_NAMES[s.level]}」，持续掉帧会自动降一档` : LEVEL_DESC[s.level])),
          seg([['auto', '自动'], ...LEVELS.map((l) => [l, LEVEL_NAMES[l]])], cur, (v) => {
            if (v === 'auto') setPrefs({ mode: 'auto', autoLevel: null }); else setPrefs({ mode: 'manual', level: v });
          })),
        h('div', { class: 'gfx-levels' }, LEVELS.map((l) => h('div', { class: `gfx-lv${s.level === l ? ' on' : ''}` }, h('b', {}, LEVEL_NAMES[l]), h('span', {}, LEVEL_DESC[l])))),
        sw('backdrop', '动态背景', '大厅背后的火山夜空和飘飞的火星'),
        sw('postfx', '比赛画面后期', c.webgl ? '泛光、调色、暗角、颗粒（按画质档位）' : '这台设备不支持 WebGL，已自动关闭'),
        sw('shake', '镜头震动', '爆炸、进球时画面抖动'),
        h('div', { class: 'gfx-row col' },
          h('span', { class: 'gfx-k' }, h('b', {}, '动效'), h('small', {}, '「跟随系统」会遵守系统的"减少动态效果"设置')),
          seg([['system', '跟随系统'], ['full', '完整'], ['reduced', '减少']], p.motion, (v) => setPrefs({ motion: v }))),
        h('div', { class: 'gfx-row col' },
          h('span', { class: 'gfx-k' }, h('b', {}, '界面风格'), h('small', {}, '新界面有问题时可以切回升级前的经典界面')),
          seg([['ashen', '灰烬（新）'], ['classic', '经典']], p.ui, (v) => setPrefs({ ui: v }))),
        sw('safe', '防闪屏模式', '画面闪烁、出现色块时打开：关掉毛玻璃和混合特效，背景改静帧；显卡出错时会自动打开'),
        sw('fps', '显示帧率', '右下角显示当前帧率和画质档位'),
        h('div', { class: 'gfx-sec' }, '声音'),
        asw('music', '背景音乐', '大厅是火山夜的风声与钟片，城邦是鲁特琴；全部现场合成，不下载任何文件'),
        asw('ui', '界面音', '悬停、点击时很轻的提示音'),
        asw('sfx', '比赛音效与配乐', '回放里的爆炸、进球和节奏配乐（播放器上的「音效」按钮同一个开关）'),
        h('label', { class: 'gfx-row col' }, h('span', { class: 'gfx-k' }, h('b', {}, '音量'), h('small', {}, `${Math.round(a.vol * 100)}%`)),
          h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: a.vol, oninput: (e) => { setAudioPrefs({ vol: Number(e.target.value) }); e.target.previousSibling.lastChild.textContent = `${Math.round(e.target.value * 100)}%`; }, onchange: () => uiSound('click') })),
        h('div', { class: 'gfx-caps faint' }, `设备：${c.cores} 线程 · ${c.webgl2 ? 'WebGL 2' : c.webgl ? 'WebGL 1' : '无 WebGL'}${c.software ? '（软件渲染）' : ''}${c.renderer ? ` · ${c.renderer.replace(/ANGLE \(|\)$/g, '').slice(0, 64)}` : ''}`));
    };
    render();
    uiSound('open');
    box.append(h('h3', {}, '画面与声音'), h('div', { class: 'desc' }, '设置只保存在这台电脑的浏览器里，立即生效。'), body,
      h('div', { class: 'foot' },
        h('button', { class: 'btn ghost', onclick: () => { localStorage.removeItem('ca.gfx.v1'); location.reload(); } }, '恢复默认'),
        h('button', { class: 'btn primary', onclick: close }, '完成')));
  });
}

// 自动降档时提示一次
addEventListener('gfx-safe', () => toast('显卡刚才出了点问题（画面可能闪了一下），已自动打开「防闪屏模式」。可以在右上角「画面」里关掉。'));
addEventListener('gfx-downgrade', (e) => toast(`画面有点卡，已自动把画质降到「${LEVEL_NAMES[e.detail]}」。可以在右上角「画面」里调整。`));
