// 手绘羊皮纸地图（SVG）。地块多边形来自引擎：单位圆坐标，边是直线（Voronoi）。
// 画之前先把所有点过一遍同一个平滑扭曲，让边界像手绘的。扭曲按人数旋转对称，所以各扇区看起来仍然一样公平；
// 相邻地块的公共边用同一组点，扭曲后照样严丝合缝。只改画面，坐标和相邻关系仍以引擎为准。
// renderMap(map, opts) 返回 { el, update(frame), regions }；update 只改颜色、疆界和叠加层。
import { s } from './ui.js';

const ICON = { capital: 'capital', farm: 'farm', river: 'river', hills: 'hills', forest: 'forest', ruins: 'ruins', spring: 'spring', hub: 'hub', lair: 'lair', grounds: 'grounds', dragon: 'dragon', dragonfell: 'dragonfell' };
const SPELL_ICON = { storm: 'storm', blight: 'blight', scry: 'scry', bless: 'bless', ward: 'ward' };
// 每种地形一种墨色
const INK = { capital: '#3b2a1a', farm: '#7a5810', river: '#285a70', hills: '#6b4424', forest: '#32502b', ruins: '#5a4e44', spring: '#4a4596', hub: '#7b3d1f', lair: '#8c2a1c', grounds: '#5c6a26', dragon: '#8c2a1c', dragonfell: '#5a4e44' };
// 地块空白处点缀的小符号（地图坐标）
const GLYPH = {
  forest: { d: 'M0 -0.018 L0.01 0.003 L-0.01 0.003 Z M0 0.003 V0.011', fill: true },
  hills: { d: 'M-0.019 0.007 Q-0.0095 -0.012 0 0.007 M-0.006 0.007 Q0.0055 -0.018 0.017 0.007 M0.003 -0.002 l0.005 0.006' },
  farm: { d: 'M-0.016 0.007 L-0.008 -0.007 M-0.005 0.009 L0.003 -0.005 M0.006 0.007 L0.014 -0.007' },
  river: { d: 'M-0.02 -0.002 q0.01 -0.008 0.02 0 t0.02 0 M-0.013 0.008 q0.0065 -0.005 0.013 0 t0.013 0' },
  spring: { d: 'M0 -0.012 V0.012 M-0.012 0 H0.012 M-0.006 -0.006 l0.012 0.012 M0.006 -0.006 l-0.012 0.012' },
  ruins: { d: 'M-0.012 0.009 H0.012 M-0.006 0.009 V-0.008 M0.004 0.009 V-0.001 M-0.01 -0.008 H-0.002' },
  hub: { d: 'M-0.02 0.006 Q0 -0.012 0.02 0.006', dash: '0.004 0.003' },
  lair: { d: 'M-0.007 -0.007 L0.007 0.007 M0.007 -0.007 L-0.007 0.007 M-0.01 -0.008 h0.004 M0.006 -0.008 h0.004' },
  grounds: { d: 'M-0.009 0.007 L-0.006 -0.004 M0 0.007 V-0.009 M0.009 0.007 L0.006 -0.004' },
  dragonfell: { d: 'M-0.012 0.006 Q0 -0.01 0.012 0.006 M-0.006 0.006 V0.001 M0 0.006 V-0.002 M0.006 0.006 V0.001' },
};

const STEP = 0.012;
const f4 = (v) => Math.round(v * 10000) / 10000;
const toD = (pts, close) => `M${pts.map(([x, y]) => `${f4(x)},${f4(y)}`).join('L')}${close ? 'Z' : ''}`;
let uid = 0;

// 伪随机：只依赖地图本身，所以同一张地图每次画得一样
function lcg(seed) {
  let x = Math.floor(Math.abs(seed) * 2654435761) % 2147483647 || 12345;
  return () => (x = (x * 48271) % 2147483647) / 2147483647;
}

// 旋转对称的平滑扭曲：角向频率都是人数的整数倍；离岛心越近幅度越小，岛心不动
function makeWarp(map) {
  const n = map.n || 4;
  const rnd = lcg(map.rotation * 1000 + n * 17 + 3);
  const ang = (F) => Math.max(1, Math.round(F / n)) * n;
  const terms = [
    { tan: true, a: 0.017, m: ang(10), f: 13, p: rnd() * 6.283 },
    { tan: true, a: 0.007, m: ang(23), f: 29, p: rnd() * 6.283 },
    { tan: false, a: 0.014, m: ang(12), f: 11, p: rnd() * 6.283 },
    { tan: false, a: 0.006, m: ang(27), f: 31, p: rnd() * 6.283 },
  ];
  return (x, y) => {
    const r = Math.hypot(x, y);
    if (r < 1e-6) return [x, y];
    const th = Math.atan2(y, x);
    const fade = Math.min(1, r / 0.6);
    let dr = 0, dt = 0;
    for (const t of terms) {
      const v = t.a * Math.sin(t.m * th + t.f * r + t.p);
      if (t.tan) dt += v; else dr += v;
    }
    const r2 = r + dr * fade;
    const th2 = th + (dt * fade) / r;
    return [r2 * Math.cos(th2), r2 * Math.sin(th2)];
  };
}

// a 到 b 之间按步长插点（含 a、不含 b）
function densify(a, b) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const k = Math.max(1, Math.ceil(len / STEP));
  const out = [];
  for (let i = 0; i < k; i++) out.push([a[0] + ((b[0] - a[0]) * i) / k, a[1] + ((b[1] - a[1]) * i) / k]);
  return out;
}

function inPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function edgeDist(poly, x, y) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

// 地块里放点缀符号的空位：避开中间的图标、名字和编号，离边界够远
function glyphSpots(r) {
  const spots = [];
  for (const rad of [0.092, 0.07, 0.118]) {
    for (let k = 0; k < 10; k++) {
      if (spots.length >= 3) return spots;
      const t = (k / 10) * Math.PI * 2 + rad * 9;
      const x = r.cx + rad * Math.cos(t), y = r.cy + rad * Math.sin(t);
      const dx = Math.abs(x - r.cx);
      if ((y > r.cy && y < r.cy + 0.09 && dx < 0.095) || (y >= r.cy - 0.085 && y <= r.cy && dx < 0.055)) continue;
      if (!inPoly(r.poly, x, y) || edgeDist(r.poly, x, y) < 0.028) continue;
      if (spots.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 0.055)) continue;
      spots.push([x, y]);
    }
  }
  return spots;
}

export function renderMap(map, opts = {}) {
  const k = `m${++uid}`;
  const mini = !!opts.mini;
  const R = mini ? 1.2 : 1.25;
  const W = makeWarp(map);
  const P = (p) => W(p[0], p[1]);
  const ring = (poly) => poly.flatMap((p, i) => densify(p, poly[(i + 1) % poly.length])).map(P);

  // —— 几何 ——
  const coastPts = ring(map.coast);
  const coastD = toD(coastPts, true);
  const scaled = (f) => toD(coastPts.map(([x, y]) => [x * f, y * f]), true);
  const byId = {};
  const geo = {};
  for (const r of map.regions) {
    byId[r.id] = r;
    const edges = [];
    for (let v = 0; v < r.poly.length; v++) {
      const a = r.poly[v], b = r.poly[(v + 1) % r.poly.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      edges.push({ a, b, len, pts: densify(a, b).map(P), end: P(b) });
    }
    const [wx, wy] = W(r.cx, r.cy);
    geo[r.id] = { edges, d: toD(edges.flatMap((e) => e.pts), true), wx, wy, spots: glyphSpots(r).map(P) };
  }
  // 每条边对面是哪块地（null = 海岸）
  for (const r of map.regions) {
    for (const e of geo[r.id].edges) {
      const mx = (e.a[0] + e.b[0]) / 2, my = (e.a[1] + e.b[1]) / 2;
      const o = Math.min(0.004, e.len * 0.3);
      const nx = (-(e.b[1] - e.a[1]) / e.len) * o, ny = ((e.b[0] - e.a[0]) / e.len) * o;
      let ox = mx + nx, oy = my + ny;
      if (inPoly(r.poly, ox, oy)) { ox = mx - nx; oy = my - ny; }
      e.nb = map.regions.find((q) => q !== r && inPoly(q.poly, ox, oy))?.id || null;
      e.d = toD([...e.pts, e.end], false);
    }
  }
  const at = (rid) => geo[rid] ? [geo[rid].wx, geo[rid].wy] : [0, 0];

  const svg = s('svg', { class: `map${mini ? ' mini' : ''}`, viewBox: `${-R} ${-R} ${2 * R} ${2 * R}`, role: 'img', 'aria-label': '城邦地图' });
  const defs = s('defs');
  svg.append(defs);
  defs.append(
    s('clipPath', { id: `${k}-land` }, s('path', { d: coastD })),
    s('clipPath', { id: `${k}-sheet` }, mini ? s('circle', { r: R - 0.035 }) : s('rect', { x: -R + 0.062, y: -R + 0.062, width: 2 * R - 0.124, height: 2 * R - 0.124 })),
    s('pattern', { id: `${k}-hatch`, width: 0.026, height: 0.026, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(35)' },
      s('path', { d: 'M0 0 V0.026', stroke: 'rgba(140,42,28,0.42)', 'stroke-width': 0.005 })),
    s('radialGradient', { id: `${k}-vig`, cx: 0, cy: 0, r: R * 1.42, gradientUnits: 'userSpaceOnUse' },
      s('stop', { offset: '0.55', 'stop-color': 'rgb(110,70,25)', 'stop-opacity': 0 }),
      s('stop', { offset: '1', 'stop-color': 'rgb(110,70,25)', 'stop-opacity': 0.42 })),
    s('radialGradient', { id: `${k}-stain` },
      s('stop', { offset: '0', 'stop-color': 'rgb(130,85,30)', 'stop-opacity': 0.16 }),
      s('stop', { offset: '0.7', 'stop-color': 'rgb(130,85,30)', 'stop-opacity': 0.05 }),
      s('stop', { offset: '1', 'stop-color': 'rgb(130,85,30)', 'stop-opacity': 0 })),
  );
  for (const r of map.regions) defs.append(s('clipPath', { id: `${k}-c-${r.id}` }, s('path', { d: geo[r.id].d })));
  const markerFor = new Map();
  const marker = (color) => {
    if (markerFor.has(color)) return markerFor.get(color);
    const id = `${k}-arr-${markerFor.size}`;
    defs.append(s('marker', { id, viewBox: '0 0 10 10', refX: 6, refY: 5, markerWidth: 3.6, markerHeight: 3.6, orient: 'auto-start-reverse' },
      s('path', { d: 'M0 0.6 L10 5 L0 9.4 L2.6 5 z', fill: color, stroke: 'rgba(40,25,10,0.7)', 'stroke-width': 0.8, 'stroke-linejoin': 'round' })));
    markerFor.set(color, id);
    return id;
  };

  // —— 纸面与海 ——
  const rnd = lcg(map.rotation * 777 + 11);
  const sheet = s('g', { 'clip-path': `url(#${k}-sheet)` });
  svg.append(sheet);
  sheet.append(mini ? s('circle', { class: 'sheet', r: R }) : s('rect', { class: 'sheet', x: -R, y: -R, width: 2 * R, height: 2 * R }));
  for (let i = 0; i < 5; i++) {
    const a = rnd() * 6.283, d = 0.3 + rnd() * 1.1;
    sheet.append(s('ellipse', { cx: Math.cos(a) * d, cy: Math.sin(a) * d, rx: 0.18 + rnd() * 0.3, ry: 0.14 + rnd() * 0.22, fill: `url(#${k}-stain)`, transform: `rotate(${Math.round(rnd() * 180)} ${Math.cos(a) * d} ${Math.sin(a) * d})` }));
  }
  // 近岸的一圈水色，越往外越淡
  for (const [w, o] of [[0.3, 0.07], [0.17, 0.1], [0.08, 0.14], [0.035, 0.18]]) sheet.append(s('path', { class: 'wash', d: coastD, 'stroke-width': w, 'stroke-opacity': o }));
  // 水纹线：海岸线向外一圈圈描
  [[1.014, 0.0042, 0.6], [1.036, 0.0032, 0.42], [1.062, 0.0026, 0.3], [1.094, 0.0022, 0.2], [1.132, 0.0018, 0.12]].forEach(([f, w, o]) => {
    sheet.append(s('path', { class: 'wline', d: scaled(f), 'stroke-width': w, 'stroke-opacity': o }));
  });
  if (!mini) seaDecor(sheet, k, R, rnd);

  // —— 陆地 ——
  sheet.append(s('path', { class: 'land', d: coastD }));
  sheet.append(s('path', { class: 'burn', d: coastD, 'clip-path': `url(#${k}-land)` }));

  const gTint = s('g', { class: 'tint' });
  const gBand = s('g', { class: 'bands' });
  const gBorder = s('g');
  const gGlyph = s('g', { class: 'glyphs' });
  const gIcons = s('g');
  const gLabels = s('g');
  const gOver = s('g');
  sheet.append(gTint, gBand);
  sheet.append(s('rect', { x: -R, y: -R, width: 2 * R, height: 2 * R, fill: `url(#${k}-vig)`, 'pointer-events': 'none' }));
  sheet.append(gBorder);
  sheet.append(s('path', { class: 'coast', d: coastD }));
  sheet.append(gGlyph, gIcons, gLabels);
  // 会动的东西（进攻箭头、战火、法术、航线和船）放在单独一张透明 SVG 里叠在上面。
  // 以前它们和整张地图在同一个 SVG 里：每一帧动画都让浏览器重画整张地图（几百个地块、正片叠底的疆域色带），
  // 高刷屏上显卡来不及，地图会整块消失/只剩一半，就是中档以上的闪屏。分开后底图画一次就不动了。
  let overlay = null;
  if (mini) sheet.append(gOver);
  else {
    overlay = s('svg', { class: 'map map-ov', viewBox: `${-R} ${-R} ${2 * R} ${2 * R}`, 'aria-hidden': 'true' });
    overlay.append(s('g', { 'clip-path': `url(#${k}-sheet)` }, gOver));
  }
  if (mini) {
    svg.append(s('circle', { class: 'frame-line', r: R - 0.012, 'stroke-width': 0.008 }));
    svg.append(s('circle', { class: 'frame-check', r: R - 0.024, 'stroke-width': 0.012, 'stroke-dasharray': `${(Math.PI * 2 * (R - 0.024)) / 96}` }));
    svg.append(s('circle', { class: 'frame-line', r: R - 0.036, 'stroke-width': 0.003 }));
  } else frame(svg, R);

  const els = {};
  for (const r of map.regions) {
    const p = s('path', { class: 'reg', d: geo[r.id].d, fill: 'transparent', 'data-id': r.id });
    if (opts.onHover) {
      p.addEventListener('mousemove', (e) => opts.onHover(r.id, e));
      p.addEventListener('mouseleave', () => opts.onHover(null));
    }
    if (opts.onClick) p.addEventListener('click', () => opts.onClick(r.id));
    gTint.append(p);
    els[r.id] = p;
  }

  function drawPolitics(frame) {
    gBand.replaceChildren();
    gBorder.replaceChildren();
    const owner = (rid) => (rid ? frame.owners?.[rid] || null : null);
    // 每个城邦：疆域内侧一条城邦色的宽带（裁在疆域里面，就只露出内侧一半）
    const per = {};
    for (const r of map.regions) {
      const o = owner(r.id);
      if (!o || !frame.cities?.[o]) continue;
      (per[o] ||= { regions: [], edges: [] }).regions.push(r.id);
      for (const e of geo[r.id].edges) if (owner(e.nb) !== o) per[o].edges.push(e.d);
    }
    for (const [o, t] of Object.entries(per)) {
      const c = frame.cities[o];
      const cid = `${k}-terr-${o}`;
      gBand.append(
        s('clipPath', { id: cid }, t.regions.map((rid) => s('path', { d: geo[rid].d }))),
        s('path', { class: 'band', d: t.edges.join(''), stroke: c.color, 'clip-path': `url(#${cid})`, opacity: c.alive === false ? 0.3 : 1 }),
      );
    }
    // 国界：两边主人不同、至少一边有主的公共边，画一条点划线（每条边只画一次）
    const lines = [];
    for (const r of map.regions) {
      for (const e of geo[r.id].edges) {
        if (!e.nb || e.nb < r.id) continue;
        const a = owner(r.id), b = owner(e.nb);
        if (a !== b && (a || b)) lines.push(e.d);
      }
    }
    if (lines.length) gBorder.append(s('path', { class: 'border', d: lines.join('') }));
  }

  function drawIcons(frame) {
    gGlyph.replaceChildren();
    gIcons.replaceChildren();
    gLabels.replaceChildren();
    for (const r of map.regions) {
      const type = frame.types?.[r.id] || r.type;
      const owner = frame.owners?.[r.id];
      const { wx, wy, spots } = geo[r.id];
      const ink = INK[type] || INK.capital;
      const sz = mini ? 0.09 : 0.072;
      const gl = GLYPH[type];
      if (gl && !mini) {
        for (const [x, y] of spots) gGlyph.append(s('path', { d: gl.d, transform: `translate(${f4(x)} ${f4(y)})`, stroke: ink, fill: gl.fill ? ink : 'none', 'fill-opacity': gl.fill ? 0.28 : null, 'stroke-dasharray': gl.dash || null }));
      }
      if (type === 'capital') {
        const home = frame.cities?.[r.home];
        if (!mini && home) {
          // 首都：印环 + 纹章 + 城名
          const cy = wy - 0.03;
          const ringColor = owner ? frame.cities[owner]?.color || home.color : home.color;
          gIcons.append(
            s('circle', { class: 'seal-bg', cx: wx, cy, r: 0.064 }),
            s('circle', { class: 'seal-ring', cx: wx, cy, r: 0.064, stroke: ringColor }),
            s('circle', { class: 'seal-ring2', cx: wx, cy, r: 0.074 }),
            shieldGlyph(r.home, home, wx, cy + 0.004, 0.072, k),
          );
          gLabels.append(s('text', { class: 'cap-name', x: wx, y: wy + 0.088 }, home.name));
          if (owner && owner !== r.home) gLabels.append(s('text', { class: 'cap-lost', x: wx, y: wy + 0.12 }, `已被${frame.cities[owner].name}攻占`));
        } else gIcons.append(s('use', { href: '#i-capital', class: 'ico', x: wx - sz / 2, y: wy - sz / 2, width: sz, height: sz, style: `stroke:${ink}` }));
        continue;
      }
      const monster = (type === 'lair' || type === 'dragon') && !owner;
      const big = type === 'dragon' || type === 'dragonfell';
      const isz = big && !mini ? sz * 1.35 : sz;
      gIcons.append(s('use', { href: `#i-${ICON[type] || 'ruins'}`, class: `ico${monster ? ' monster' : ''}`, x: wx - isz / 2, y: wy - isz * 0.85, width: isz, height: isz, style: `stroke:${ink}` }));
      if (!mini) {
        gLabels.append(s('text', { class: `lbl${big ? ' big' : ''}`, x: wx, y: wy + (big ? 0.06 : 0.044) }, r.name));
        gLabels.append(s('text', { class: 'rid', x: wx, y: wy + (big ? 0.088 : 0.07) }, r.id));
      }
    }
  }

  function update(frame) {
    for (const r of map.regions) {
      const owner = frame.owners?.[r.id];
      const type = frame.types?.[r.id] || r.type;
      const city = owner ? frame.cities?.[owner] : null;
      const p = els[r.id];
      if (city) {
        p.setAttribute('fill', city.color);
        p.setAttribute('fill-opacity', city.alive === false ? '0.18' : '0.52');
      } else if (type === 'lair' || type === 'dragon') {
        p.setAttribute('fill', `url(#${k}-hatch)`);
        p.setAttribute('fill-opacity', '1');
      } else {
        p.setAttribute('fill', 'transparent');
        p.setAttribute('fill-opacity', '1');
      }
      p.classList.toggle('hl', (frame.highlight || []).includes(r.id));
    }
    drawPolitics(frame);
    drawIcons(frame);
    drawOverlays(frame);
  }

  function capitalOf(cid) {
    const cap = map.regions.find((r) => r.type === 'capital' && r.home === cid);
    return cap ? at(cap.id) : null;
  }

  // 港口：首都离海岸最近的那一点，往海里挪一点放码头
  const dockCache = {};
  const coastMax = Math.max(...coastPts.map(([x, y]) => Math.hypot(x, y)));
  function dockOf(cid) {
    if (dockCache[cid]) return dockCache[cid];
    const c = capitalOf(cid);
    if (!c) return null;
    let best = null, bd = Infinity;
    for (const p of coastPts) { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2; if (d < bd) { bd = d; best = p; } }
    const L = Math.hypot(best[0], best[1]) || 1;
    return (dockCache[cid] = [best[0] + (best[0] / L) * 0.035, best[1] + (best[1] / L) * 0.035, c]);
  }
  function drawSea(frame) {
    const routes = frame.seaRoutes || [];
    routes.forEach(([a, b], n) => {
      const A = dockOf(a), B = dockOf(b);
      if (!A || !B) return;
      // 航线沿外海环行：按极角走较短的那段弧，半径从港口渐出到外海航道再渐入；多条航线分道
      const a0 = Math.atan2(A[1], A[0]);
      let da = Math.atan2(B[1], B[0]) - a0;
      if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
      const rA = Math.hypot(A[0], A[1]), rB = Math.hypot(B[0], B[1]);
      const lane = coastMax + 0.06 + (n % 4) * 0.022;
      const pts = [];
      for (let j = 0; j <= 28; j++) {
        const t = j / 28, ease = Math.min(1, Math.min(t, 1 - t) * 5);
        const base = rA + (rB - rA) * t;
        const r = base + (lane - base) * (ease * ease * (3 - 2 * ease));
        pts.push([Math.cos(a0 + da * t) * r, Math.sin(a0 + da * t) * r]);
      }
      const d = toD(pts, false);
      const id = `${k}-route-${n}`;
      gOver.append(s('path', { class: 'sea-route-halo', d }), s('path', { class: 'sea-route', d, id }));
      if (!mini) {
        for (const [dir, beg] of [[0, 0], [1, 4]]) {
          const ship = s('g', { class: 'sea-ship' },
            s('path', { d: 'M-0.016,0 L0.016,0 L0.01,0.008 L-0.012,0.008 Z', fill: '#5a3d22' }),
            s('path', { d: 'M0,-0.022 L0,0 M0,-0.021 L0.012,-0.004 L0,-0.004 Z', fill: '#f3e6c4', stroke: '#5a3d22', 'stroke-width': 0.002 }));
          ship.append(s('animateMotion', { dur: `${9 + n * 1.3}s`, repeatCount: 'indefinite', rotate: 'auto', begin: `${beg + n * 0.7}s`, keyPoints: dir ? '1;0' : '0;1', keyTimes: '0;1', calcMode: 'linear' }, s('mpath', { href: `#${id}` })));
          gOver.append(ship);
        }
      }
    });
    for (const cid of frame.harbors || []) {
      const D = dockOf(cid), city = frame.cities?.[cid];
      if (!D || !city) continue;
      const [x, y, c] = D;
      gOver.append(s('path', { class: 'dock-pier', d: `M${f4(c[0] + (x - c[0]) * 0.55)},${f4(c[1] + (y - c[1]) * 0.55)} L${f4(x)},${f4(y)}` }));
      gOver.append(s('g', { class: 'dock', transform: `translate(${f4(x)} ${f4(y)})` },
        s('circle', { r: 0.03, class: 'dock-bg', stroke: city.color }),
        s('path', { class: 'dock-anchor', d: 'M0,-0.017 L0,0.016 M-0.009,-0.007 L0.009,-0.007 M-0.015,0.004 Q-0.012,0.017 0,0.017 Q0.012,0.017 0.015,0.004', fill: 'none' }),
        s('circle', { class: 'dock-anchor', cx: 0, cy: -0.02, r: 0.004, fill: 'none' })));
    }
  }

  function drawOverlays(frame) {
    gOver.replaceChildren();
    drawSea(frame);
    for (const rid of frame.newRegions || []) {
      if (geo[rid]) gOver.append(s('path', { class: 'newland', d: geo[rid].d, 'clip-path': `url(#${k}-c-${rid})` }));
    }
    for (const id of frame.warded || []) {
      const c = capitalOf(id);
      if (c) gOver.append(s('circle', { class: 'ward-ring', cx: c[0], cy: c[1] - 0.03, r: 0.098 }), s('circle', { class: 'ward-ring outer', cx: c[0], cy: c[1] - 0.03, r: 0.112 }));
    }
    // 进攻箭头
    for (const b of frame.battles || []) {
      const city = frame.cities?.[b.attacker];
      if (!geo[b.from] || !geo[b.to] || !city) continue;
      const [x1, y1] = at(b.from), [x2, y2] = at(b.to);
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const sx = x1 + ux * 0.05, sy = y1 + uy * 0.05;
      const ex = x2 - ux * 0.065, ey = y2 - uy * 0.065;
      const bend = 0.18 * len * (b.attacker.charCodeAt(0) % 2 ? 1 : -1);
      const mx = (sx + ex) / 2 - uy * bend, my = (sy + ey) / 2 + ux * bend;
      const d = `M${f4(sx)},${f4(sy)} Q${f4(mx)},${f4(my)} ${f4(ex)},${f4(ey)}`;
      gOver.append(s('path', { class: 'arrow-halo', d }));
      gOver.append(s('path', { class: 'arrow-ink', d }));
      gOver.append(s('path', { class: `arrow${b.win ? '' : ' fail'}`, d, stroke: city.color, 'marker-end': `url(#${marker(city.color)})` }));
      const w = 0.027 + Math.min(0.02, b.troops / 1500);
      const qx = 0.25 * sx + 0.5 * mx + 0.25 * ex, qy = 0.25 * sy + 0.5 * my + 0.25 * ey; // 曲线中点
      gOver.append(s('g', { class: 'boom', transform: `translate(${f4(qx)} ${f4(qy)})` },
        s('circle', { r: w + 0.006, fill: '#f3e6c4', stroke: 'rgba(40,25,10,0.65)', 'stroke-width': 0.003 }),
        s('circle', { r: w, fill: city.color }),
        s('text', { y: 0.0095, 'text-anchor': 'middle', 'font-size': 0.027, fill: '#fff', 'font-weight': 700, 'font-family': 'Segoe UI, sans-serif', 'paint-order': 'stroke', stroke: 'rgba(0,0,0,0.35)', 'stroke-width': 0.004 }, String(b.troops)),
      ));
      // 战火：交战地冒烟、飘火星（纯 CSS 动画，画质低时样式表会关掉）
      if (!mini) {
        const fire = s('g', { class: `warfire${b.win ? ' won' : ''}`, transform: `translate(${f4(x2)} ${f4(y2 - 0.01)})` });
        for (let i = 0; i < 3; i++) fire.append(s('circle', { class: 'smoke', r: 0.03 + i * 0.01, cx: (i - 1) * 0.016, style: `--i:${i}` }));
        for (let i = 0; i < 5; i++) fire.append(s('circle', { class: 'ember', r: 0.006, cx: (i - 2) * 0.01, style: `--i:${i}` }));
        gOver.insertBefore(fire, gOver.firstChild);
      }
      // 巨龙随军：箭头中点旁挂一枚龙徽
      if (b.dragon) gOver.append(s('g', { class: 'spellmark', transform: `translate(${f4(qx + w + 0.03)} ${f4(qy - w - 0.01)})` },
        s('circle', { r: 0.029, fill: '#c2401f', stroke: '#f3e6c4', 'stroke-width': 0.005 }),
        s('use', { href: '#i-dragon', x: -0.019, y: -0.019, width: 0.038, height: 0.038, class: 'ico', style: 'stroke:#fff;stroke-width:2' })));
      if (b.captured || (b.monster && b.win)) {
        gOver.append(s('g', { class: 'flag-pop', transform: `translate(${f4(x2 + 0.052)} ${f4(y2 - 0.07)})` },
          s('circle', { r: 0.028, fill: '#f5e3b0', stroke: city.color, 'stroke-width': 0.006 }),
          s('use', { href: '#i-claim', x: -0.02, y: -0.02, width: 0.04, height: 0.04, class: 'ico' })));
      } else if (!b.win) {
        gOver.append(s('g', { transform: `translate(${f4(ex)} ${f4(ey)})` },
          s('path', { d: 'M-0.018 -0.018 L0.018 0.018 M0.018 -0.018 L-0.018 0.018', stroke: '#f3e6c4', 'stroke-width': 0.016, 'stroke-linecap': 'round' }),
          s('path', { d: 'M-0.018 -0.018 L0.018 0.018 M0.018 -0.018 L-0.018 0.018', stroke: '#8c2a1c', 'stroke-width': 0.008, 'stroke-linecap': 'round' })));
      }
    }
    // 龙焰焚城：从龙主首都飞向目标首都的火线，目标城头起火
    for (const df of frame.dragonfire || []) {
      const A = capitalOf(df.from), B = capitalOf(df.target);
      if (!A || !B) continue;
      const mx = (A[0] + B[0]) / 2 * 0.6, my = (A[1] + B[1]) / 2 * 0.6 - 0.12;
      const d = `M${f4(A[0])},${f4(A[1] - 0.04)} Q${f4(mx)},${f4(my)} ${f4(B[0])},${f4(B[1] - 0.04)}`;
      gOver.append(s('path', { class: 'arrow-halo', d }));
      gOver.append(s('path', { d, fill: 'none', stroke: df.blocked ? '#9a8f80' : '#e0622a', 'stroke-width': 0.012, 'stroke-dasharray': '0.03 0.018', 'stroke-linecap': 'round' }));
      const qx = 0.25 * A[0] + 0.5 * mx + 0.25 * B[0], qy = 0.25 * (A[1] - 0.04) + 0.5 * my + 0.25 * (B[1] - 0.04);
      gOver.append(s('g', { class: 'spellmark', transform: `translate(${f4(qx)} ${f4(qy)})` },
        s('circle', { r: 0.034, fill: df.blocked ? '#6f6760' : '#c2401f', stroke: '#f3e6c4', 'stroke-width': 0.006 }),
        s('use', { href: '#i-dragon', x: -0.023, y: -0.023, width: 0.046, height: 0.046, class: 'ico', style: 'stroke:#fff;stroke-width:2' })));
      if (!mini && !df.blocked) {
        const fire = s('g', { class: 'warfire won', transform: `translate(${f4(B[0])} ${f4(B[1] - 0.02)})` });
        for (let i = 0; i < 3; i++) fire.append(s('circle', { class: 'smoke', r: 0.035 + i * 0.012, cx: (i - 1) * 0.02, style: `--i:${i}` }));
        for (let i = 0; i < 6; i++) fire.append(s('circle', { class: 'ember', r: 0.007, cx: (i - 2.5) * 0.012, style: `--i:${i}` }));
        gOver.insertBefore(fire, gOver.firstChild);
      }
    }
    // 法术标记
    const stacked = {};
    for (const sp of frame.spells || []) {
      if (sp.spell === 'ward' || !SPELL_ICON[sp.spell]) continue;
      const c = capitalOf(sp.target);
      if (!c) continue;
      const n = (stacked[sp.target] = (stacked[sp.target] || 0) + 1);
      const x = c[0] - 0.1 + (n - 1) * 0.056, y = c[1] - 0.115;
      gOver.append(s('g', { class: 'spellmark', transform: `translate(${f4(x)} ${f4(y)})` },
        s('circle', { r: 0.027, fill: sp.blocked ? 'rgba(120,110,140,0.9)' : '#7a62d6' }),
        s('use', { href: `#i-${SPELL_ICON[sp.spell]}`, x: -0.017, y: -0.017, width: 0.034, height: 0.034, class: 'ico', style: 'stroke:#fff;stroke-width:2' })));
    }
  }

  return { el: svg, overlay, update, regions: byId };
}

// —— 海上的装饰：海名、罗盘、帆船、海蛇、浪花 ——
function seaDecor(g, k, R, rnd) {
  // 海名沿左上角的弧线写
  const arc = (rad, a0, a1) => {
    const p = (a) => [rad * Math.cos((a * Math.PI) / 180), rad * Math.sin((a * Math.PI) / 180)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `M${f4(x0)},${f4(y0)} A${rad},${rad} 0 0 1 ${f4(x1)},${f4(y1)}`;
  };
  g.append(
    s('path', { id: `${k}-sea1`, d: arc(1.345, 208, 242), fill: 'none' }),
    s('path', { id: `${k}-sea2`, d: arc(1.262, 212, 238), fill: 'none' }),
    s('text', { class: 'sea-name' }, s('textPath', { href: `#${k}-sea1`, startOffset: '50%', 'text-anchor': 'middle' }, '灰 烬 海')),
    s('text', { class: 'sea-latin' }, s('textPath', { href: `#${k}-sea2`, startOffset: '50%', 'text-anchor': 'middle' }, 'MARE · CINEREUM')),
  );
  g.append(compassRose(R - 0.255, R - 0.255, 0.15));
  g.append(ship(-R + 0.27, R - 0.25, 0.046));
  g.append(serpent(R - 0.3, -R + 0.27, 0.05));
  // 浪花：只撒在四角的开阔海面上
  const avoid = [[R - 0.255, R - 0.255, 0.24], [-R + 0.27, R - 0.25, 0.14], [R - 0.3, -R + 0.27, 0.15], [-0.92, -0.92, 0.2]];
  let placed = 0;
  for (let i = 0; i < 160 && placed < 16; i++) {
    const x = (rnd() * 2 - 1) * (R - 0.12), y = (rnd() * 2 - 1) * (R - 0.12);
    const d = Math.hypot(x, y);
    if (d < 1.27) continue;
    if (avoid.some(([ax, ay, ar]) => Math.hypot(x - ax, y - ay) < ar)) continue;
    g.append(s('path', { class: 'wave', d: 'M-0.022 0 q0.011 -0.012 0.022 0 q0.011 -0.012 0.022 0', transform: `translate(${f4(x)} ${f4(y)})` }));
    placed++;
  }
}

function compassRose(x, y, size) {
  const g = s('g', { class: 'compass', transform: `translate(${x} ${y}) scale(${size})` });
  g.append(
    s('circle', { r: 1.0, class: 'cr-line', 'stroke-width': 0.035 }),
    s('circle', { r: 0.93, class: 'cr-tick', 'stroke-width': 0.1, 'stroke-dasharray': `${(Math.PI * 2 * 0.93) / 64}` }),
    s('circle', { r: 0.86, class: 'cr-line', 'stroke-width': 0.02 }),
    s('circle', { r: 0.42, class: 'cr-line', 'stroke-width': 0.02 }),
  );
  const point = (deg, len, w, dark) => {
    const a = (deg * Math.PI) / 180;
    const tip = [len * Math.cos(a), len * Math.sin(a)];
    const l = [w * Math.cos(a - Math.PI / 2), w * Math.sin(a - Math.PI / 2)];
    const r = [w * Math.cos(a + Math.PI / 2), w * Math.sin(a + Math.PI / 2)];
    return [
      s('path', { d: `M0 0 L${f4(tip[0])} ${f4(tip[1])} L${f4(l[0])} ${f4(l[1])} Z`, class: dark ? 'cr-dark' : 'cr-light' }),
      s('path', { d: `M0 0 L${f4(tip[0])} ${f4(tip[1])} L${f4(r[0])} ${f4(r[1])} Z`, class: dark ? 'cr-light' : 'cr-dark' }),
    ];
  };
  for (const d of [-45, 45, 135, 225]) g.append(...point(d, 0.72, 0.12, true));
  for (const d of [-90, 0, 90, 180]) g.append(...point(d, 1.12, 0.17, false));
  g.append(s('circle', { r: 0.07, class: 'cr-dark' }));
  g.append(s('text', { class: 'cr-n', y: -1.2, 'text-anchor': 'middle' }, 'N'));
  return g;
}

function ship(x, y, sc) {
  return s('g', { class: 'ship', transform: `translate(${x} ${y}) scale(${sc})` },
    s('path', { class: 'wake', d: 'M-1.5 0.62 q0.22 -0.14 0.44 0 M-0.9 0.78 q0.2 -0.12 0.4 0 M0.95 0.62 q0.22 -0.14 0.44 0' }),
    s('path', { class: 'hull', d: 'M-1.05 -0.05 L1.15 -0.05 Q0.85 0.5 0 0.5 Q-0.75 0.5 -1.05 -0.05 Z' }),
    s('path', { class: 'mast', d: 'M0 -0.05 V-1.75 M-0.55 -0.05 V-1.2' }),
    s('path', { class: 'sail', d: 'M0.06 -1.62 Q0.75 -1.05 0.06 -0.25 Z' }),
    s('path', { class: 'sail', d: 'M-0.5 -1.1 Q-0.05 -0.7 -0.5 -0.25 Z' }),
    s('path', { class: 'mast', d: 'M0 -1.75 l0.42 0.12 -0.42 0.12' }),
  );
}

function serpent(x, y, sc) {
  return s('g', { class: 'serpent', transform: `translate(${x} ${y}) scale(${sc})` },
    s('path', { class: 'body', d: 'M-1.7 0.1 q0.28 -0.85 0.56 0 M-0.9 0.1 q0.3 -1 0.6 0 M-0.05 0.1 q0.24 -0.7 0.48 0' }),
    s('path', { class: 'body', d: 'M0.7 0.1 C0.68 -0.75 0.98 -1.05 1.32 -0.9 L1.6 -0.72 L1.25 -0.62 C1.08 -0.55 1.02 -0.28 1.08 0.1' }),
    s('circle', { class: 'eye', cx: 1.26, cy: -0.8, r: 0.05 }),
    s('path', { class: 'water', d: 'M-1.95 0.12 H1.45' }),
  );
}

// 图框：外粗线 + 黑白相间的刻度带 + 内细线，四角各一个小方块
function frame(svg, R) {
  const rect = (inset, cls, w, extra = {}) => s('rect', { class: cls, x: -R + inset, y: -R + inset, width: 2 * (R - inset), height: 2 * (R - inset), 'stroke-width': w, ...extra });
  const mat = `M${-R},${-R}H${R}V${R}H${-R}Z M${-R + 0.062},${-R + 0.062}V${R - 0.062}H${R - 0.062}V${-R + 0.062}Z`;
  svg.append(
    s('path', { class: 'mat', d: mat, 'fill-rule': 'evenodd' }),
    rect(0.022, 'frame-line', 0.008),
    rect(0.04, 'frame-check', 0.014, { 'stroke-dasharray': '0.1' }),
    rect(0.04, 'frame-line', 0.0022),
    rect(0.058, 'frame-line', 0.004),
  );
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    svg.append(s('rect', { class: 'frame-corner', x: sx * (R - 0.04) - 0.018, y: sy * (R - 0.04) - 0.018, width: 0.036, height: 0.036 }));
  }
}

function shieldGlyph(id, city, x, y, size, k) {
  const sc = size / 24;
  const outline = 'M2 2 H22 V12 C22 19 17 23.5 12 26 C7 23.5 2 19 2 12 Z';
  const ord = {
    chevron: 'M4 19 L12 10 L20 19 L20 15.4 L12 6.4 L4 15.4 Z',
    bend: 'M2 4.5 L5 2 L22 19 L22 23 Z',
    cross: 'M10 2 H14 V11 H22 V15 H14 V27 H10 V15 H2 V11 H10 Z',
    saltire: 'M2 4 L5 2 L12 10.6 L19 2 L22 4 L14.4 13 L22 22.5 L19 25 L12 15.6 L5 25 L2 22.5 L9.6 13 Z',
    pale: 'M9.5 2 H14.5 V27 H9.5 Z',
    fess: 'M2 10.5 H22 V15.5 H2 Z',
  }[city.crest] || '';
  const cid = `${k}-sh-${id}`;
  return s('g', { transform: `translate(${f4(x - size / 2)} ${f4(y - size * 0.6)}) scale(${sc})`, 'pointer-events': 'none' },
    s('clipPath', { id: cid }, s('path', { d: outline })),
    s('path', { d: outline, fill: city.color, stroke: '#2a1d10', 'stroke-width': 1.6 }),
    s('g', { 'clip-path': `url(#${cid})` }, s('path', { d: ord, fill: '#f4ead2', opacity: 0.92 }), s('path', { d: 'M2 2 H22 V8 H2 Z', fill: 'rgba(0,0,0,0.14)' })),
    s('path', { d: outline, fill: 'none', stroke: '#e9c97a', 'stroke-width': 0.9 }),
  );
}
