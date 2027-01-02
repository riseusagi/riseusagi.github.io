// 車体の形（長さ・幅・高さ）とエンジンの載せ替え。車ごとに spec を作り直し、見た目・当たり・車輪の位置をそろえて変える
// 引きのばすのではなく、新しい寸法で作り直すので、車輪や丸い所はゆがまない
import * as THREE from 'three';
import { buildCarModel } from './carmodel.js';
import { readPo } from './carfree.js';

const V = THREE.Vector3;
// 改造できる車: ふつうの車と、ロケットカー・ツインロケットカー（中身はスポーツカーと同じ作り）
export const tunable = (sp) => !sp.buildModel || sp.rocket === true || sp.rocket === 2;
// パトカー・救急車はランプや塗り分けを後から付けているので、形は変えない
export const canShape = (c) => tunable(c.spec) && !(c.cop && c.cop.bar) && !c.amb;

export const ENGINES = [null,
  { torque: [[900, 45], [3000, 63], [5000, 62], [7800, 48]], idle: 900, redline: 7600, gears: [3.8, 2.3, 1.55, 1.12, 0.86], final: 4.6, cyl: 3, tone: 0.5, diesel: false },
  { torque: [[900, 150], [4000, 210], [6500, 240], [8500, 225], [9200, 190]], idle: 950, redline: 9000, gears: [3.3, 2.15, 1.6, 1.25, 1.0, 0.82], final: 4.4, cyl: 4, tone: 0.75, diesel: false },
  { torque: [[800, 380], [2500, 580], [4500, 660], [5800, 610], [6700, 520]], idle: 750, redline: 6600, gears: [2.97, 2.07, 1.43, 1.0, 0.84, 0.62], final: 3.73, cyl: 8, tone: 1.0, diesel: false },
  { torque: [[900, 420], [3000, 620], [5500, 740], [7500, 730], [9200, 640]], idle: 1000, redline: 9000, gears: [3.1, 2.2, 1.65, 1.3, 1.05, 0.86], final: 3.6, cyl: 12, tone: 1.15, diesel: false },
  { torque: [[700, 700], [1400, 1000], [2000, 980], [2500, 860], [2900, 720]], idle: 650, redline: 2800, gears: [5.2, 3.4, 2.3, 1.6, 1.15, 0.85], final: 1.9, cyl: 6, tone: 0.5, diesel: true },
  { torque: [[300, 900], [3500, 900], [8000, 470], [14000, 260]], idle: 400, redline: 13500, gears: [1, 0.62], final: 9, cyl: 12, tone: 2.2, diesel: false },
  { torque: [[600, 2600], [1500, 3200], [2400, 3000], [3000, 2500]], idle: 550, redline: 2900, gears: [4.2, 2.7, 1.8, 1.3, 0.95, 0.7], final: 1.9, cyl: 12, tone: 0.55, diesel: true },
];
const LONG = ['L', 'wb', 'ovF', 'zA', 'zB', 'zC', 'zD', 'boxZ'], TALL = ['yNose', 'yCowl', 'yBelt', 'yDeck', 'yTail', 'roofH', 'boxH'];
function scaleGeo(g, l, w, h) {
  const o = { ...g };
  for (const k of LONG) if (g[k] !== undefined) o[k] = g[k] * l;
  for (const k of TALL) if (g[k] !== undefined) o[k] = g.clear + (g[k] - g.clear) * h;
  o.W = g.W * w; o.track = g.track * w; return o;
}
// 部位ごと: 鼻先・後ろの長さと幅、ボンネット・トランクの高さ、キャビンの長さと位置、屋根の長さと幅、ライト・ミラー・荷台
function partGeo(g, M) {
  const p = (k) => M[k] / 100, o = g, arch = g.wheelR + 0.14, rear0 = g.L - g.wb - g.ovF, lim = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
  const ovF = Math.max(Math.min(arch, g.ovF), g.ovF * p('xf')), rear = Math.max(Math.min(arch, rear0), rear0 * p('xr')); o.ovF = ovF; o.L = g.wb + ovF + rear;
  const up = (k, s) => { o[k] = g.clear + (g[k] - g.clear) * s; }; up('yNose', p('xh')); up('yCowl', p('xh')); up('yDeck', p('xt')); up('yTail', p('xt'));
  o.noseW = lim(g.noseW * p('xn'), 0.25, 1.6); o.tailW = lim(g.tailW * p('xe'), 0.25, 1.6); o.tumble = g.tumble * p('xb');
  const zF = g.wb / 2 + ovF, zR = -(g.wb / 2 + rear), top = zF - 0.3, end = g.truck ? g.zD - 0.4 : zR + 0.1, c = (g.zA + g.zD) / 2 + M.xp / 100, s = p('xc');
  const A = lim(c + (g.zA - g.zD) / 2 * s, end + 0.7, top), D = lim(c - (g.zA - g.zD) / 2 * s, end, A - 0.6), f = (z) => D + (z - g.zD) / (g.zA - g.zD) * (A - D);
  const B = f(g.zB), C = f(g.zC), m = (B + C) / 2, h = (B - C) / 2 * p('xl'); o.zA = A; o.zD = D; o.zB = lim(m + h, D + 0.2, A - 0.04); o.zC = lim(m - h, D + 0.03, o.zB - 0.1);
  if (g.truck) { o.boxZ = Math.min(g.boxZ, D - 0.1); o.boxH = Math.max(g.yBelt + 0.2, g.yBelt + (g.boxH - g.yBelt) * p('xo')); }
  o.kHead = p('xd'); o.kTail = p('xg'); o.kMir = p('xm'); o.gone = M.hb; o.pos = null; for (const e of readPo(M.hp)) (o.pos ||= {})[e.b] = e; o.split = M.fc >= 0; return o;
}
// 形にかかわる項目: [キー, 元の値]
const KEYS = ['bl', 'bw', 'bh', 'xf', 'xr', 'xn', 'xe', 'xh', 'xt', 'xc', 'xp', 'xl', 'xb', 'xd', 'xg', 'xm', 'xo', 'hb', 'hp'], DEF = KEYS.map((k) => (k === 'hp' ? '' : k === 'xp' || k === 'hb' ? 0 : 100)).join();
// 当たりの箱と重さの広がり（vehicle.js の作りと同じ式）
export function hull(spec, S, cgH, comZ) {
  const g = spec.geo, bot = Math.max(g.clear, 0.17), L = [];
  L.push({ c: new V(0, (bot + g.yBelt) / 2 - cgH, (S.zF + S.zR) / 2 - comZ), h: new V(g.W / 2 * 0.96, (g.yBelt - bot) / 2, (S.zF - S.zR) * 0.97 / 2) });
  if (g.truck) {
    L.push({ c: new V(0, (g.yBelt + g.roofH) / 2 - cgH, (g.zA + g.zD) / 2 - comZ), h: new V(g.W / 2 * 0.9, (g.roofH - g.yBelt) / 2, (g.zA - g.zD) / 2 * 0.9) });
    const b0 = g.yBelt - 0.35;
    L.push({ c: new V(0, (b0 + g.boxH) / 2 - cgH, (g.boxZ + S.zR) / 2 - comZ), h: new V(g.W / 2 + 0.02, (g.boxH - b0) / 2, (g.boxZ - S.zR) / 2) });
  } else L.push({ c: new V(0, (g.yBelt + g.roofH) / 2 - cgH, (g.zA + g.zD) / 2 - comZ), h: new V(g.W / 2 * g.tumble * 0.92, (g.roofH - g.yBelt) / 2, (g.zA - g.zD) / 2 * 0.86) });
  const m = spec.mass, W = g.W, H = (g.truck ? g.boxH : g.roofH) * 0.7;
  return { shapes: L, inertia: new V(m / 12 * (g.L * g.L + H * H) * 0.85, m / 12 * (g.L * g.L + W * W) * 0.9, m / 12 * (W * W + H * H) * 0.95) };
}
// drop: 前の見た目に付けた部品・材質を片づける（tuning.js の disposeMods）
export function reshape(car, M, drop) {
  if (!car.wheels || car.wheels.length !== 4 || !tunable(car.spec)) return;
  const free = canShape(car), key = free ? KEYS.map((k) => M[k]).join() + (M.fc >= 0 ? 'f' : '') : DEF, en = ENGINES[M.en] ? M.en : 0;
  if (key === (car._shK || DEF) && en === (car._en || 0)) return;
  const base = car._sp0 || (car._sp0 = car.spec), same = key === (car._shK || DEF);
  const geo = same ? car.spec.geo : key === DEF ? base.geo : partGeo(scaleGeo(base.geo, M.bl / 100, M.bw / 100, M.bh / 100), M);
  car.spec = !en && geo === base.geo ? base : { ...base, ...(en ? ENGINES[en] : null), geo };
  car._shK = key; car._en = en; car._pMax = 0;
  car.gear = Math.min(car.gear, car.spec.gears.length); car.rpm = Math.min(car.rpm, car.spec.redline);
  if (same) return;
  // 見た目
  const old = car.model, sp = car.spec, inScene = !!old.group.parent;
  car.scene.remove(old.group); drop(car);
  old.group.traverse((o) => { if (o.isMesh && (o.userData.own || o.userData.merged)) o.geometry.dispose(); });
  for (const k of ['paint', 'headMat', 'tailMat', 'revMat']) old[k].dispose();
  car._glass = null; car._pu = null; car._ru = null;
  const mo = car._mo || {}, model = car.model = sp.buildModel ? sp.buildModel(car.color) : buildCarModel(sp, car.color, mo);
  if (inScene) car.scene.add(model.group);
  car.dented = false; car.dentDirty = false; car.lastDent = 0; car._imp = false;
  // 当たり・車輪の位置
  const g = sp.geo, H = hull(sp, model.shape, car.cgH, car.comZ = (sp.frontW - 0.5) * g.wb), b = car.body;
  b.shapes = H.shapes.map((s) => ({ c: s.c, h: [s.h.x, s.h.y, s.h.z], wc: new V(), ground: true }));
  if (!b.kinematic || b.netRec) b.invI = [1 / H.inertia.x, 1 / H.inertia.y, 1 / H.inertia.z];
  for (const w of car.wheels) { w.x = (w.left ? 1 : -1) * g.track / 2; w.z = (w.front ? g.wb / 2 : -g.wb / 2) - car.comZ; }
  b.updateDerived(); car.syncVisual(1);
}
