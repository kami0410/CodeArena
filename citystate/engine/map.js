// 地图：圆形岛屿，按人数做旋转对称的 Voronoi 分区。
// 每位城主一个扇区 7 块地，岛心是龙巢。所有扇区的形状、地形、相邻关系完全一样，只是名字不同。
import { rng } from './rng.js';
import { SEATS } from './constants.js';

const NAMES = {
  farm: ['金麦原', '黑麦坡', '磨坊镇', '蜂蜜庄', '燕麦田', '葡萄丘', '苹果谷', '牧草原'],
  river: ['鹿角河谷', '银柳渡', '白鸦渡', '石桥镇', '鳟鱼溪', '双河口', '芦苇湾', '柳岸'],
  hills: ['铁杉岭', '黑曜坑', '铜钟岭', '灰石矿', '锡山', '硫磺坡', '银脉岭', '赤岩'],
  forest: ['狼嚎林', '橡木林', '雾松林', '猎人林', '荆棘林', '鹿鸣林', '黑桦林', '苔藓林'],
  ruins: ['旧王陵', '断塔遗址', '沉钟修院', '石环古迹', '无名神殿', '骑士墓园', '倾颓圣堂', '古战场'],
  lair: ['哥布林洞', '蛛母巢', '狼人窟', '巨魔桥', '食人魔丘', '蝙蝠岩', '石像鬼塔', '毒沼'],
  spring: ['月泉', '星泪池', '幽蓝泉', '秘银泉', '灵雾泉', '晨露泉', '霜语泉', '紫晶泉'],
  hub: ['十字集市', '盐商驿', '香料渡口', '羊毛市', '双塔关', '商旅坡', '琥珀道', '银币桥'],
};

// 每个扇区的 7 个位置：极坐标半径 r，角度偏移 off（以扇区宽度为单位，0 是扇区中线，0.5 是与下一扇区的交界）
function wedgeSlots(R) {
  const j = () => R.float(-1, 1);
  const innerLeft = R.next() < 0.5 ? 'ruins' : 'lair';
  const innerRight = R.next() < 0.6 ? 'hills' : 'forest';
  return [
    { type: 'capital', r: 0.7 + 0.02 * j(), off: 0.02 * j() },
    { type: 'farm', r: 0.86 + 0.03 * j(), off: -0.26 + 0.03 * j() },
    { type: 'river', r: 0.86 + 0.03 * j(), off: 0.24 + 0.03 * j() },
    { type: innerLeft, r: 0.47 + 0.03 * j(), off: -0.2 + 0.03 * j() },
    { type: innerRight, r: 0.47 + 0.03 * j(), off: 0.18 + 0.03 * j() },
    { type: 'hub', r: 0.83 + 0.03 * j(), off: 0.5 },
    { type: 'spring', r: 0.39 + 0.03 * j(), off: 0.5 },
  ];
}

function coastline(R, n) {
  const harmonics = [1, 2, 3].map((k) => ({ m: k * n, a: [0.035, 0.022, 0.012][k - 1] * R.float(0.6, 1.2), ph: R.float(0, Math.PI * 2) }));
  // 2 人局只有 2/4/6 次谐波，看着太规整，再叠一层更细的
  if (n <= 2) harmonics.push({ m: 5 * n, a: 0.01, ph: R.float(0, Math.PI * 2) });
  const pts = [];
  const N = 192;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    let r = 1;
    for (const h of harmonics) r += h.a * Math.sin(h.m * t + h.ph);
    pts.push([r * Math.cos(t), r * Math.sin(t)]);
  }
  return pts;
}

// Sutherland–Hodgman：保留 (p - m)·d <= 0 的一侧
function clip(poly, mx, my, dx, dy) {
  const out = [];
  const side = (p) => (p[0] - mx) * dx + (p[1] - my) * dy;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const sa = side(a);
    const sb = side(b);
    if (sa <= 0) out.push(a);
    if ((sa <= 0) !== (sb <= 0)) {
      const t = sa / (sa - sb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function centroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  a /= 2;
  return Math.abs(a) < 1e-9 ? poly[0] : [cx / (6 * a), cy / (6 * a)];
}

const r3 = (v) => Math.round(v * 1000) / 1000;

export function generateMap(seed, n) {
  const R = rng(seed, 'map');
  const slots = wedgeSlots(R);
  const rotation = -Math.PI / 2 + R.float(-0.25, 0.25); // A 城大致在正上方
  const W = (Math.PI * 2) / n;
  const coast = coastline(R, n);

  const sites = [];
  for (let k = 0; k < n; k++) {
    slots.forEach((s, slot) => {
      const t = rotation + (k + s.off) * W;
      sites.push({ wedge: k, slot, type: s.type, x: s.r * Math.cos(t), y: s.r * Math.sin(t) });
    });
  }
  sites.push({ wedge: -1, slot: -1, type: 'dragon', x: 0, y: 0 });

  const polys = sites.map((s, i) => {
    let poly = coast;
    sites.forEach((o, j) => {
      if (i === j) return;
      poly = clip(poly, (s.x + o.x) / 2, (s.y + o.y) / 2, o.x - s.x, o.y - s.y);
    });
    return poly;
  });

  // 相邻：i 的多边形上有一条落在 i、j 垂直平分线上、长度足够的边
  const adj = sites.map(() => new Set());
  sites.forEach((s, i) => {
    const poly = polys[i];
    sites.forEach((o, j) => {
      if (i === j) return;
      const mx = (s.x + o.x) / 2, my = (s.y + o.y) / 2;
      let dx = o.x - s.x, dy = o.y - s.y;
      const len = Math.hypot(dx, dy);
      dx /= len; dy /= len;
      for (let v = 0; v < poly.length; v++) {
        const a = poly[v], b = poly[(v + 1) % poly.length];
        const da = Math.abs((a[0] - mx) * dx + (a[1] - my) * dy);
        const db = Math.abs((b[0] - mx) * dx + (b[1] - my) * dy);
        if (da < 1e-7 && db < 1e-7 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.03) {
          adj[i].add(j); adj[j].add(i);
          break;
        }
      }
    });
  });
  // 浮点误差可能让对称性差一条边：按旋转取并集，保证每个扇区的相邻关系一模一样
  const per = slots.length;
  const rot = (i, k) => (sites[i].wedge < 0 ? i : ((sites[i].wedge + k) % n) * per + sites[i].slot);
  const pairs = [];
  adj.forEach((set, i) => set.forEach((j) => pairs.push([i, j])));
  for (const [i, j] of pairs) for (let k = 1; k < n; k++) { adj[rot(i, k)].add(rot(j, k)); adj[rot(j, k)].add(rot(i, k)); }

  // 名字：每种地形一个打乱的名字池，按出现顺序取
  const pools = {};
  for (const [t, list] of Object.entries(NAMES)) pools[t] = rng(seed, 'names', t).shuffle(list);
  const used = {};
  const id = (i) => `R${String(i + 1).padStart(2, '0')}`;
  const regions = sites.map((s, i) => {
    let name;
    if (s.type === 'capital') name = SEATS[s.wedge].name;
    else if (s.type === 'dragon') name = '灰烬龙巢';
    else { used[s.type] = (used[s.type] || 0) + 1; name = pools[s.type][(used[s.type] - 1) % pools[s.type].length]; }
    const [cx, cy] = centroid(polys[i]);
    return {
      id: id(i),
      name,
      type: s.type,
      wedge: s.wedge,
      slot: s.slot,
      home: s.wedge >= 0 ? SEATS[s.wedge].id : null,
      x: r3(s.x), y: r3(s.y), cx: r3(cx), cy: r3(cy),
      poly: polys[i].map(([x, y]) => [r3(x), r3(y)]),
      adj: [...adj[i]].sort((a, b) => a - b).map(id),
    };
  });
  return { n, rotation: r3(rotation), coast: coast.map(([x, y]) => [r3(x), r3(y)]), regions };
}
