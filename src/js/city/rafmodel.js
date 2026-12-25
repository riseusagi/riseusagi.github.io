// ラフレシア（全高 37m）の形。設定画を測って（630px = 37m）作った手続きモデル。
// 5 枚の花弁（リーフ）・胴・尾・てっぺんの緑のコックピット。触手は raf.js が動かす
import * as THREE from 'three';
import { msFog } from './materials.js';

const V = THREE.Vector3;
const TAU = Math.PI * 2;
export const RAF_H = 37;
const RED = 0xa80f38, RED2 = 0x6c0822, DARK = 0x2e1a4c, LILAC = 0x9a68cc, TEAL = 0x12857e, GOLD = 0xe0b02c, BLK = 0x17131f;
const lerp = (a, b, t) => a + (b - a) * t;

// 折れ線をなめらかに（Catmull-Rom）。P: [[..数..], ...]、t: 0..1
function spline(P, t) {
  const n = P.length - 1, x = Math.min(n - 1e-6, Math.max(0, t * n)), i = Math.floor(x), f = x - i;
  const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n, i + 2)];
  return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f));
}

// 三角形をためて、材料ごとに 1 つの形にまとめる
class Bag {
  constructor() { this.b = {}; }
  get(k) { return this.b[k] || (this.b[k] = { p: [], n: [], c: [], u: [] }); }
  // rows: 点の列の列（V）。uv(i, j) を渡せる。smooth: 列の向きにも法線をならす
  grid(k, rows, color, { flip = false, uv = null, smooth = true, colorAt = null } = {}) {
    const B = this.get(k), R = rows.length, C = rows[0].length, col = new THREE.Color();
    const fn = (i, j) => {
      const i0 = Math.max(0, i - 1), i1 = Math.min(R - 1, i + 1);
      const j0 = smooth === true ? Math.max(0, j - 1) : j, j1 = smooth === true ? Math.min(C - 1, j + 1) : j;
      const a = new V().subVectors(rows[i1][j], rows[i0][j]), b = new V().subVectors(rows[i][j1], rows[i][j0]);
      return a.cross(b);
    };
    for (let j = 0; j < C - 1; j++) for (let i = 0; i < R - 1; i++) {
      const id = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]];
      if (flip) { [id[1], id[2]] = [id[2], id[1]]; [id[4], id[5]] = [id[5], id[4]]; }
      for (const [a, b] of id) {
        const p = rows[a][b]; let n;
        if (smooth === true) n = fn(a, b);
        else { // 列の境目は角を立てる（縦の帯ごとの面）
          const i0 = Math.max(0, a - 1), i1 = Math.min(R - 1, a + 1);
          n = new V().subVectors(rows[i1][b], rows[i0][b]).cross(new V().subVectors(rows[a][j + 1], rows[a][j]));
        }
        if (n.lengthSq() < 1e-12) n.set(0, 1, 0); n.normalize(); if (flip) n.negate();
        B.p.push(p.x, p.y, p.z); B.n.push(n.x, n.y, n.z);
        col.setHex(colorAt ? colorAt(a, b) : color); B.c.push(col.r, col.g, col.b);
        const q = uv ? uv(a, b) : [0, 0]; B.u.push(q[0], q[1]);
      }
    }
  }
  geo(k, g, m, color) {
    const B = this.get(k), q = g.index ? g.toNonIndexed() : g, p = q.attributes.position, n = q.attributes.normal, u = q.attributes.uv, col = new THREE.Color(color);
    const v = new V(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); B.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); B.n.push(v.x, v.y, v.z);
      B.c.push(col.r, col.g, col.b); B.u.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
  }
  build(mats, to) {
    for (const k in this.b) {
      const B = this.b[k], g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.u, 2));
      const m = new THREE.Mesh(g, mats[k]); m.name = k; m.castShadow = m.receiveShadow = k !== 'dome'; to.add(m);
    }
  }
}
const _y = new V(0, 1, 0);
const frame = (pos, dir) => new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromUnitVectors(_y, dir.clone().normalize()), new V(1, 1, 1));

// 噴射口・砲（+Y に開いた朝顔形）。lens: 中が薄紫の目玉のような砲口、なければ黒い芯
function bell(bag, pos, dir, r, len, lens) {
  const m = frame(pos, dir), pr = [[0, 0], [r * 0.62, 0], [r * 0.7, len * 0.06]];
  if (lens) pr.push([r * 0.74, len * 0.3], [r * 0.8, len * 0.34], [r * 0.98, len * 0.86], [r, len], [r * 0.9, len]);
  else { for (let i = 0; i < 4; i++) { const a = len * (0.1 + i * 0.13), q = r * (0.7 + i * 0.05); pr.push([q + r * 0.07, a], [q + r * 0.07, a + len * 0.07], [q, a + len * 0.08], [q, a + len * 0.12]); } pr.push([r, len * 0.72], [r * 1.04, len], [r * 0.9, len], [r * 0.6, len * 0.5]); }
  bag.geo('dark', new THREE.LatheGeometry(pr.map(([a, b]) => new THREE.Vector2(a, b)), 18).toNonIndexed(), m, DARK);
  if (lens) {
    const g = new THREE.ConeGeometry(r * 0.92, len * 0.4, 24, 1, true); g.rotateX(Math.PI); g.translate(0, len * 0.76, 0);
    // 上から見た円の uv
    const p = g.attributes.position, u = g.attributes.uv, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { u.setXY(i, 0.5 + p.getX(i) / (r * 1.84), 0.5 + p.getZ(i) / (r * 1.84)); n.setXYZ(i, -p.getX(i) * 0.4, 1, -p.getZ(i) * 0.4); }
    bag.geo('lens', g, m, 0xffffff);
  } else {
    const c = new THREE.ConeGeometry(r * 0.42, len * 0.85, 12); c.translate(0, len * 0.72, 0); bag.geo('dark', c, m, BLK);
  }
}
function rod(bag, a, b, r0, r1, color, k = 'dark', seg = 8) {
  const d = new V().subVectors(b, a), g = new THREE.CylinderGeometry(r1, r0, d.length(), seg); g.translate(0, d.length() / 2, 0);
  bag.geo(k, g, frame(a, d), color);
}
function tube(bag, pts, r, color, k = 'teal', seg = 5, n = 10) {
  bag.geo(k, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n, r, seg), new THREE.Matrix4(), color);
}

// ---------------------------------------------------------------- 絵（パネルの線・砲口・紋章）
function canvasTex(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const line = (g, pts, close) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (close) g.closePath(); g.stroke(); };
function petalTex() {
  return canvasTex(512, 1024, (g, W, H) => { // 横 = 花弁の幅、下から上 = 付け根 → 先（flipY で上が先）
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(30,0,14,.75)'; g.lineWidth = 3; g.lineJoin = 'round';
    const X = (u) => (u + 1) / 2 * W, Y = (t) => (1 - t) * H;
    for (const s of [1, -1]) {
      line(g, [[X(0.62 * s), Y(0)], [X(0.66 * s), Y(0.4)], [X(0.5 * s), Y(0.56)], [X(0.46 * s), Y(0.97)]]);
      line(g, [[X(0.66 * s), Y(0.4)], [X(0.98 * s), Y(0.46)]]);
      line(g, [[X(0.48 * s), Y(0.74)], [X(0.98 * s), Y(0.79)]]);
      g.fillStyle = 'rgba(25,0,12,.8)'; for (let i = 0; i < 3; i++) g.fillRect(X(0.74 * s) - 14 + i * 11, Y(0.62), 6, 20);
    }
    line(g, [[X(-0.5), Y(0.57)], [X(0.5), Y(0.57)]]); line(g, [[X(-0.47), Y(0.9)], [X(0.47), Y(0.9)]]);
  });
}
function trunkTex() {
  return canvasTex(2048, 1024, (g, W, H) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(30,0,14,.7)'; g.lineWidth = 3;
    for (let i = 0; i < 5; i++) { // 角度 = 横。ridge が 0・72…、花弁が 36…
      const x = (i + 0.5) / 5 * W;
      for (const s of [1, -1]) line(g, [[x + s * 60, H * 0.12], [x + s * 95, H * 0.3], [x + s * 70, H * 0.48], [x + s * 40, H * 0.55]]);
      for (const s of [1, -1]) line(g, [[x + s * 130, H * 0.68], [x + s * 90, H * 0.9]]);
    }
    for (const y of [0.545, 0.93]) line(g, [[0, H * y], [W, H * y]]);
  });
}
function lensTex() {
  return canvasTex(256, 256, (g) => {
    g.translate(128, 128); g.fillStyle = '#b487e0'; g.beginPath(); g.arc(0, 0, 128, 0, TAU); g.fill();
    g.strokeStyle = '#2a1648'; g.lineWidth = 4; for (let i = 0; i < 26; i++) { const a = i / 26 * TAU; line(g, [[Math.cos(a) * 78, Math.sin(a) * 78], [Math.cos(a) * 122, Math.sin(a) * 122]]); }
    for (const [r, c] of [[80, '#2a1648'], [73, '#c9a2ee'], [44, '#2a1648'], [38, '#8a58c0'], [20, '#1b0d30']]) { g.fillStyle = c; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); }
    g.fillStyle = '#efe2ff'; g.beginPath(); g.arc(-8, -8, 7, 0, TAU); g.fill();
  });
}
function crestTex() { // 盾の紋章
  return canvasTex(128, 160, (g) => {
    const sh = (k) => { g.beginPath(); g.moveTo(64 - 58 * k, 80 - 70 * k); g.quadraticCurveTo(64, 80 - 86 * k, 64 + 58 * k, 80 - 70 * k); g.lineTo(64 + 54 * k, 80 + 22 * k); g.quadraticCurveTo(64 + 40 * k, 80 + 56 * k, 64, 80 + 76 * k); g.quadraticCurveTo(64 - 40 * k, 80 + 56 * k, 64 - 54 * k, 80 + 22 * k); g.closePath(); };
    g.fillStyle = '#e8b830'; sh(1); g.fill(); g.fillStyle = '#17120c'; sh(0.86); g.fill();
    g.strokeStyle = '#f0c23a'; g.lineWidth = 9; g.lineCap = 'round'; line(g, [[34, 38], [94, 116]]); line(g, [[94, 38], [34, 116]]); line(g, [[64, 28], [64, 128]]);
    g.fillStyle = '#f0c23a'; g.beginPath(); g.arc(64, 76, 13, 0, TAU); g.fill();
  });
}
let TEX = null;
const texs = () => TEX || (TEX = { petal: petalTex(), trunk: trunkTex(), lens: lensTex(), crest: crestTex() });

// ---------------------------------------------------------------- 花弁
// [外への距離 z, 高さ y, 半分の幅, ふちの下がり]（付け根が原点）
const PET = [[-1.0, 1.0, 2.6, 2.0], [1.4, 2.75, 3.9, 2.9], [4.4, 2.7, 4.75, 3.5], [7.2, 0.7, 4.95, 3.5], [9.9, -2.9, 4.4, 3.1], [12.2, -7.2, 3.3, 2.2], [14.0, -11.4, 1.75, 1.1], [14.7, -13.3, 0.35, 0.3]];
const US = [-1, -0.84, -0.56, -0.22, 0, 0.22, 0.56, 0.84, 1], DR = [1, 0.5, 0.15, 0.03, 0, 0.03, 0.15, 0.5, 1];
function drop(u) { const a = Math.abs(u); for (let i = 4; i < 8; i++) if (a <= US[i + 1]) return lerp(DR[i], DR[i + 1], (a - US[i]) / (US[i + 1] - US[i])); return 1; }
// 花弁の面の点。off: 面から外へ
function petal(u, t, off = 0) {
  const [z, y, w, d] = spline(PET, t), a = spline(PET, Math.max(0, t - 0.01)), b = spline(PET, Math.min(1, t + 0.01));
  let tz = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tz, ty) || 1; tz /= l; ty /= l;
  const nz = -ty, ny = tz, h = off - drop(u) * d; // 面の外向き（上・外）
  return new V(u * w, y + ny * h, z + nz * h);
}
const petalN = (t) => { const a = petal(0, Math.max(0, t - 0.01)), b = petal(0, Math.min(1, t + 0.01)); return new V(0, b.z - a.z, -(b.y - a.y)).normalize(); };
const petalT = (t) => petal(0, Math.min(1, t + 0.01)).sub(petal(0, Math.max(0, t - 0.01))).normalize();
// 面の上に貼る板（まわりは斜めに落とす）。w0/w1: 付け根側・先側の半分の幅（u）
function plate(bag, k, uc, w0, w1, t0, t1, h, color, opt = {}) {
  const N = 8, rows = [];
  for (let i = 0; i <= N + 2; i++) {
    const e = i === 0 || i === N + 2, f = Math.min(1, Math.max(0, (i - 1) / N)), t = lerp(t0, t1, f), w = lerp(w0, w1, f), row = [], b = e ? 1 : 0.88;
    const tt = i === 0 ? t0 - 0.012 : i === N + 2 ? t1 + 0.012 : t;
    for (const [s, q] of [[-1, -0.05], [-b, h], [-b * 0.5, h], [0, h], [b * 0.5, h], [b, h], [1, -0.05]]) row.push(petal(uc + s * w, tt, e ? -0.05 : q));
    rows.push(row);
  }
  bag.grid(k, rows, color, { smooth: 'strip', uv: opt.uv ? (i, j) => [j / 6, Math.min(1, Math.max(0, (i - 1) / N))] : null });
}
function buildPetal(idx, mats, group) {
  const bag = new Bag(), N = 30, rows = [], inn = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, ro = [], ri = [];
    for (const u of US) { ro.push(petal(u, t)); ri.push(petal(u * 0.93, t, -0.45)); }
    rows.push(ro); inn.push(ri);
  }
  const uv = (i, j) => [(US[j] + 1) / 2, i / N];
  bag.grid('petal', rows, RED, { smooth: 'strip', uv, colorAt: (i, j) => (j === 0 || j === 8 ? RED2 : RED) });
  bag.grid('flat', inn, 0x3a0a1c, { flip: true });
  // ふち（外と内のあいだ）と付け根のふた
  for (const j of [0, 8]) bag.grid('flat', rows.map((r, i) => [r[j], inn[i][j]]), RED2, { flip: j !== 0 });
  bag.grid('flat', [rows[0], inn[0]], RED2, { flip: true, smooth: 'strip' });
  // 頭の装甲板（段つき）と排気口
  plate(bag, 'flat', 0, 0.6, 0.66, 0.1, 0.36, 0.5, RED);
  plate(bag, 'flat', 0, 0.42, 0.5, 0.13, 0.3, 0.85, RED);
  for (let i = 0; i < 4; i++) plate(bag, 'dark', 0.02, 0.3, 0.31, 0.225 + i * 0.016, 0.232 + i * 0.016, 0.93, BLK);
  plate(bag, 'flat', 0, 0.12, 0.05, 0.6, 0.9, 0.16, RED);
  if (idx === 0) plate(bag, 'crest', -0.02, 0.2, 0.2, 0.312, 0.43, 0.72, 0xffffff, { uv: true });
  // てっぺんの噴射口
  bell(bag, petal(0, 0.135, 0.6), new V(0, 1, -0.12), 1.25, 2.5, false);
  // 目玉のような砲 2 門
  for (const s of [1, -1]) {
    const t = 0.47, n = petalN(t), dir = n.clone().multiplyScalar(0.75).add(new V(s * 0.12, -0.12, 0.7));
    const p = petal(s * 0.36, t, -0.15);
    const col = new THREE.CylinderGeometry(1.15, 1.5, 0.9, 12); bag.geo('flat', col, frame(p.clone().addScaledVector(dir, 0.2), dir), RED);
    bell(bag, p.clone().addScaledVector(dir, 0.35), dir, 1.25, 1.35, true);
  }
  // 横のふちの噴射口（正面から見て外側の横）
  const sd = [1, -1, 0, 1, -1][idx]; // 花弁ごとの向き
  for (const s of sd ? [sd] : [1, -1]) bell(bag, petal(s * 0.9, 0.42, -0.1), new V(s * 0.9, -0.15, 0.55), 1.1, 2.5, false);
  // 先の砲
  { const s = sd || 1, t = 0.84, T = petalT(t), a = petal(s * 0.5, t, 0.2); rod(bag, a.clone().addScaledVector(T, -1.1), a.clone().addScaledVector(T, 0.5), 0.42, 0.34, DARK); rod(bag, a, a.clone().addScaledVector(T, 4.2).addScaledVector(petalN(t), 0.5), 0.17, 0.13, BLK); }
  // 裏にたたんだ触手の束
  for (let i = 0; i < 11; i++) {
    const u0 = -0.8 + i * 0.16, pts = [];
    for (let k = 0; k <= 9; k++) { const t = 0.1 + k * 0.086; pts.push(petal(u0 * (1 - k * 0.02) + Math.sin(k * 1.7 + i * 2.3) * 0.05, t, -0.95 - Math.abs(Math.sin(i * 1.9 + k * 0.5)) * 0.35)); }
    tube(bag, pts, 0.36, i % 3 ? TEAL : 0x0c5f60, 'teal', 5, 18);
  }
  bag.build(mats, group);
}

// ---------------------------------------------------------------- 胴
const TR = [[1.15, 2.2], [1.3, 2.4], [1.95, 4.4], [2.6, 7.2], [3.0, 9.6], [3.06, 11.0], [2.95, 11.9], [2.7, 14.1], [2.2, 15.6], [2.35, 17], [2.95, 19.4], [4.0, 22.8], [5.0, 26.2], [5.4, 28.8], [5.15, 30.6], [4.8, 31.0]];
function trunkR(y) { for (let i = 0; i < TR.length - 1; i++) if (y <= TR[i + 1][1]) return lerp(TR[i][0], TR[i + 1][0], Math.max(0, (y - TR[i][1]) / (TR[i + 1][1] - TR[i][1]))); return 4.8; }
const polar = (a, r, y) => new V(Math.sin(a) * r, y, Math.cos(a) * r);
// 胴に貼る板。prof: [y, 半分の幅(m), 出っぱり]
function slab(bag, k, a, prof, color, colorAt) {
  const rows = prof.map(([y, w, h]) => { const r = trunkR(y), da = (q) => q / r; return [polar(a - da(w), r - 0.1, y), polar(a - da(w * 0.8), r + h, y), polar(a, r + h * 1.08, y), polar(a + da(w * 0.8), r + h, y), polar(a + da(w), r - 0.1, y)]; });
  bag.grid(k, rows, color, { smooth: 'strip', colorAt });
}
function buildBody(mats, group) {
  const bag = new Bag(), N = 40;
  const rows = TR.map(([r, y]) => { const L = []; for (let j = 0; j <= N; j++) L.push(polar(j / N * TAU, r, y)); return L; });
  bag.grid('trunk', rows, RED, { flip: true, uv: (i, j) => [j / N, TR[i][1] / 31] });
  // 黄色い帯
  bag.grid('flat', [[2.9, 11.75], [3.18, 11.95], [3.0, 13.95], [2.7, 14.15]].map(([r, y]) => { const L = []; for (let j = 0; j <= N; j++) L.push(polar(j / N * TAU, r, y)); return L; }), GOLD, { flip: true });
  // 尾の先: つけ根の輪と 3 本の砲身、まわりの小さな穴
  rod(bag, new V(0, 2.5, 0), new V(0, 1.7, 0), 1.2, 1.0, DARK, 'dark', 14);
  for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; rod(bag, polar(a, 0.42, 2.2), polar(a, 0.42, 0), 0.32, 0.26, DARK); rod(bag, polar(a, 0.42, 0.75), polar(a, 0.42, 0.35), 0.4, 0.4, BLK); }
  for (let i = 0; i < 10; i++) { const a = (i + 0.5) / 10 * TAU, y = 4.3 + (i % 2) * 0.8, g = new THREE.SphereGeometry(1, 8, 6); g.scale(0.26, 0.62, 0.12); g.rotateX(-0.22); g.rotateY(a); bag.geo('dark', g, new THREE.Matrix4().makeTranslation(...polar(a, trunkR(y) + 0.02, y).toArray()), BLK); }
  for (let i = 0; i < 5; i++) {
    const ap = (i + 0.5) / 5 * TAU, ar = i / 5 * TAU; // 花弁の下・花弁のあいだ
    // 花弁の下の長い装甲
    slab(bag, 'flat', ap, [[29, 1.0, 0.3], [26, 1.3, 0.45], [22.5, 1.6, 0.5], [19.5, 1.45, 0.5], [17.4, 0.8, 0.3], [16.8, 0.4, 0.05]], RED);
    { const p = polar(ap, trunkR(18.3) + 0.55, 18.3), g = new THREE.ConeGeometry(0.42, 0.7, 3); g.rotateX(Math.PI); g.scale(1, 1, 0.25); g.rotateY(ap); bag.geo('dark', g, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), BLK); }
    // 花弁のあいだの背骨（てっぺんから下へ）
    slab(bag, 'flat', ar, [[31, 0.95, 1.3], [29, 0.95, 1.9], [26, 1.0, 1.9], [23.5, 0.95, 1.6], [21.6, 0.8, 0.8], [20.8, 0.4, 0.1]], RED);
    { const g = new THREE.SphereGeometry(1, 14, 10); g.scale(1.15, 2.3, 2.0); g.rotateY(ar); const p = polar(ar, 5.0, 31.4); bag.geo('flat', g, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), RED); }
    { const g = new THREE.ConeGeometry(0.75, 3.6, 8); g.rotateX(-Math.PI / 2); g.scale(1, 0.7, 1); g.rotateY(ar); const p = polar(ar, 3.4, 31.7); bag.geo('flat', g, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), RED); }
    { const p = polar(ar, 5.3, 33.0); rod(bag, p, p.clone().add(polar(ar, 0.25, 3.6)), 0.24, 0.19, BLK); rod(bag, p, p.clone().add(new V(0, 0.9, 0)), 0.36, 0.3, DARK); }
    // 紫のひだ（背骨の両わき。下へ細くなる）
    for (const s of [1, -1]) {
      const pr = []; for (let q = 0; q <= 22; q++) { const f = q / 22, y = 30.4 - f * 9; pr.push([y, lerp(0.85, 0.08, f * f * 0.6 + f * 0.4), q % 2 ? 0.8 : 0.45]); }
      slab(bag, 'flat', ar + s * 0.375, pr, LILAC, (a) => (a % 2 ? LILAC : 0x4a2a78));
    }
    // 背骨の下: 目玉の砲と噴射口
    { const d = polar(ar, 0.9, -0.25); bell(bag, polar(ar, trunkR(25.4) + 1.6, 25.4), d, 1.35, 1.6, true); }
    { const d = polar(ar, 0.6, -0.8), p = polar(ar, trunkR(22.4) + 0.7, 22.6); bell(bag, p, d, 1.15, 2.8, false); }
    // 花弁の付け根から首へ降りる触手のケーブル
    for (const s of [1, -1]) {
      for (let q = 0; q < 4; q++) { const o = s * (0.19 - q * 0.045); tube(bag, [polar(ap + o * 0.95, 5.5, 28.6), polar(ap + o, trunkR(24.5) + 0.95, 24.5), polar(ap + o * 1.9, trunkR(20.5) + 0.8, 20.5), polar(ap + o * 2.2, 3.05, 17.6), polar(ap + o * 2.2, 2.3, 16)], 0.17, q % 2 ? TEAL : 0x169a8e, 'teal', 5, 12); }
      { const g = new THREE.BoxGeometry(0.95, 1.1, 0.3); g.rotateY(ap + s * 0.32); const p = polar(ap + s * 0.32, 2.35, 16.1); bag.geo('dark', g, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), BLK); }
    }
    // 花弁のつなぎ
    rod(bag, polar(ap, 3.8, 30.3), polar(ap, 6.2, 30.9), 0.85, 0.85, RED2, 'flat', 10);
  }
  // 上の面: 紫のひだの円盤・ふち
  const deck = []; for (let q = 0; q <= 14; q++) { const r = lerp(1.6, 4.75, q / 14), L = []; for (let j = 0; j <= N; j++) L.push(polar(j / N * TAU, r, 31.05 + (q % 2 ? 0.14 : 0) - q * 0.012)); deck.push(L); }
  bag.grid('flat', deck, LILAC, { colorAt: (i) => (i % 2 ? 0x8450bc : 0x4f2c88), flip: false });
  { const g = new THREE.TorusGeometry(4.85, 0.42, 8, 40); g.rotateX(Math.PI / 2); bag.geo('flat', g, new THREE.Matrix4().makeTranslation(0, 31, 0), RED); }
  { const g = new THREE.TorusGeometry(1.75, 0.2, 8, 28); g.rotateX(Math.PI / 2); bag.geo('dark', g, new THREE.Matrix4().makeTranslation(0, 31.25, 0), DARK); }
  // コックピット（緑のガラス）
  { const g = new THREE.SphereGeometry(1.7, 28, 16, 0, TAU, 0, Math.PI * 0.55); g.scale(1, 1.55, 1); bag.geo('dome', g, new THREE.Matrix4().makeTranslation(0, 31.4, 0), 0xffffff); }
  { const g = new THREE.BoxGeometry(0.7, 0.3, 0.7); bag.geo('dark', g, new THREE.Matrix4().makeTranslation(0, 31.35, -0.05), BLK); const b = new THREE.BoxGeometry(0.7, 1.1, 0.16); bag.geo('dark', b, new THREE.Matrix4().makeTranslation(0, 31.95, -0.42), BLK); }
  bag.build(mats, group);
}

export function tealMat() { return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.45, emissive: 0x04302e, emissiveIntensity: 0.6 }); }

// 触手の根もと（花弁の裏）。[花弁, u, t]
export const ROOTS = [];
for (let p = 0; p < 5; p++) for (const [u, t] of [[-0.45, 0.42], [0.45, 0.42], [-0.32, 0.66], [0.32, 0.66]]) ROOTS.push({ p, pos: petal(u, t, -1.3), dir: petalN(t).negate().add(petalT(t).multiplyScalar(0.7)).normalize() });

export function buildRaf() {
  const T = texs(), S = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.1, ...o });
  const mats = {
    flat: S({}), petal: S({ map: T.petal }), trunk: S({ map: T.trunk }), dark: S({ roughness: 0.35, metalness: 0.55 }), teal: tealMat(),
    lens: S({ map: T.lens, emissive: 0xffffff, emissiveMap: T.lens, emissiveIntensity: 0.35, side: THREE.DoubleSide }), crest: S({ map: T.crest }),
    dome: new THREE.MeshPhysicalMaterial({ color: 0x0c9a48, emissive: 0x08a040, emissiveIntensity: 0.6, roughness: 0.08, metalness: 0, envMapIntensity: 0.5, transparent: true, opacity: 0.66, side: THREE.DoubleSide, depthWrite: false }),
  };
  const root = new THREE.Group(), model = new THREE.Group(), bones = {};
  root.add(model);
  const body = new THREE.Group(); body.name = 'body'; model.add(body); bones.body = body;
  buildBody(mats, body);
  for (let i = 0; i < 5; i++) {
    const hub = new THREE.Group(); const a = (i + 0.5) / 5 * TAU; hub.rotation.y = a; hub.position.copy(polar(a, 5.3, 31)); body.add(hub);
    const b = new THREE.Group(); b.name = 'petal' + i; hub.add(b); bones[b.name] = b; buildPetal(i, mats, b);
  }
  for (const k in bones) bones[k].userData.rest = bones[k].rotation.clone();
  root.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(model), s = RAF_H / (bb.max.y - bb.min.y);
  model.scale.setScalar(s); model.position.y = -bb.min.y * s;
  msFog(root);
  return { root, model, bones, mats, mat: mats.lens, scale: s, seatY: (31.55 - bb.min.y) * s, eyeY: (37.3 - bb.min.y) * s, dome: body.getObjectByName('dome') };
}
