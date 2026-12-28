// 街のシンボルの電波塔（施設 'tower'）。初期位置の隣の区画に 1 本だけ建つ、赤と白の鉄骨の塔。
// 真ん中のエレベーターで展望台へ、そこから先は梯子（ladder.js）をつないで先端の足場まで登れる。地面から梯子だけでも登れる。
// 見た目は区画に関係なくいつも出す（遠くからも見える）。近くは細かい鉄骨 1 回、遠くは太い骨だけの軽い形 1 回で描く。当たり判定と梯子は区画（chunks.js）が持つ
import * as THREE from 'three';
import { G, CURB, cellInfo, smoothHeightAt, TOWER_CELL } from './world.js';
import { clamp, smooth, lerp } from './noise.js';
import { MSFOG } from './materials.js';

// 高さ（足もとから）
export const TW = { deck: 120, ceil: 125.2, roof: 126, top: 196, topCeil: 199.9, topRoof: 200.4, gal: 228, nest: 246, tip: 264 };
const DECK = 13, TOP = 5.6, GAL = 2.7, NEST = 0.95, SH = 1.6; // 展望台・特別展望台・足場の半分の幅、エレベーターの塔の半分の幅
const PROF = [[0, 33], [40, 17.5], [80, 11], [120, 8], [160, 5.6], [196, 3.9], [228, 2.3]];
const RED = [0.78, 0.085, 0.02], WHT = [0.84, 0.84, 0.82], GRY = [0.3, 0.31, 0.33], CON = [0.5, 0.5, 0.48], DRK = [0.1, 0.11, 0.13], FLR = [0.42, 0.4, 0.37];
function half(y) { for (let i = 1; i < PROF.length; i++) if (y <= PROF[i][0]) { const [a, p] = PROF[i - 1], [b, q] = PROF[i], t = (y - a) / (b - a); return p * Math.pow(q / p, t); } return 2.3; }
const band = (y) => (y < 56 ? RED : y < 74 ? WHT : y < 120 ? RED : Math.floor((y - 120) / 17) % 2 ? WHT : RED);

let _c = null;
export function towerAt() { // 真ん中の位置と足もとの高さ
  if (_c) return _c;
  const b = cellInfo(...TOWER_CELL).block, sw = b.sw;
  const x = (b.x0 + (b.W ? sw : 0) + b.x1 - (b.E ? sw : 0)) / 2, z = (b.z0 + (b.S ? sw : 0) + b.z1 - (b.N ? sw : 0)) / 2;
  return (_c = { x, z, y: smoothHeightAt(x, z) + CURB });
}
// 梯子: u 横の位置, v 壁の面, 下と上の高さ。登る人は +z の側
const LAD = [[0, 3.4, 0, TW.deck], [-5, 3.4, TW.deck, TW.roof], [2, 0, TW.roof, TW.top], [-2, 0, TW.top, TW.topRoof], [1.6, 0, TW.topRoof, TW.gal], [0, 0.4, TW.gal, TW.nest]];
const holeOf = ([u, v]) => [u - 0.75, u + 0.75, v - 0.02, v + 1.35];
// 穴のあいた四角い床を、長方形に分ける
function floorRects(h, holes) {
  let L = [[-h, h, -h, h]];
  for (const [a, b, c, d] of holes) L = L.flatMap(([x0, x1, z0, z1]) => {
    if (b <= x0 || a >= x1 || d <= z0 || c >= z1) return [[x0, x1, z0, z1]];
    const o = []; if (c > z0) o.push([x0, x1, z0, c]); if (d < z1) o.push([x0, x1, d, z1]);
    const q0 = Math.max(c, z0), q1 = Math.min(d, z1); if (a > x0) o.push([x0, a, q0, q1]); if (b < x1) o.push([b, x1, q0, q1]); return o;
  });
  return L;
}
const FLOORS = [ // 高さ（上の面）・厚さ・半分の幅・穴
  [TW.deck, 0.5, DECK, [holeOf(LAD[0])]], [TW.roof, 0.8, DECK, [holeOf(LAD[1])]], [TW.top, 0.4, TOP, [holeOf(LAD[2])]], [TW.topRoof, 0.5, TOP, [holeOf(LAD[3])]], [TW.gal, 0.15, GAL, [holeOf(LAD[4])]], [TW.nest, 0.12, NEST, [[-1, 1, 0.38, 1]]],
];

// ---------------------------------------------------------------- 当たり判定と梯子（chunks.js の施設から）
const BEDS = [[-12, -25, 3, 1], [12, -25, 3, 1], [-12, 25, 3, 1], [12, 25, 3, 1], [-25, -12, 1, 3], [-25, 12, 1, 3], [25, -12, 1, 3], [25, 12, 1, 3]]; // 広場の花壇
export function buildTower(cm, ch, B, ir, makeStatic, paint) {
  const { x, z, y } = towerAt();
  const ST = (x0, x1, y0, y1, z0, z1, bl) => B.statics.push(makeStatic(x + (x0 + x1) / 2, y + (y0 + y1) / 2, z + (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, 0, bl ? { building: true, heliport: true, friction: 0.5 } : { walkway: true, friction: 0.5 })); // bl: カメラと弾も止まる（鉄骨は隙間だらけなので人と乗り物だけ）
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ST(sx * 30.6 - 3.6, sx * 30.6 + 3.6, -1.5, 1.6, sz * 30.6 - 3.6, sz * 30.6 + 3.6); // 足の台
    for (let a = 1.6; a < TW.gal;) { // 足は斜めなので、低い箱を積む
      const st = a < 40 ? 4 : 9, m = a + st / 2, w = half(m), s = legW(m), b = Math.min(a + st, TW.gal), c = w - s / 2, h = s / 2 + (half(a) - half(b)) / 2;
      ST(sx * c - h, sx * c + h, a, b, sz * c - h, sz * c + h); a = b;
    }
  }
  for (const [t, th, h, hs] of FLOORS) for (const [x0, x1, z0, z1] of floorRects(h, hs)) ST(x0, x1, t - th, t, z0, z1, 1);
  for (const [f, c, h] of [[TW.deck, TW.ceil, DECK], [TW.top, TW.topCeil, TOP]]) { ST(-h, h, f, c, -h, -h + 0.2, 1); ST(-h, h, f, c, h - 0.2, h, 1); ST(-h, -h + 0.2, f, c, -h, h, 1); ST(h - 0.2, h, f, c, -h, h, 1); } // 窓
  ST(-SH, SH, 0, 4.4, -SH, SH, 1); ST(-SH, SH, TW.deck, TW.ceil, -SH, SH, 1); // エレベーターの乗り口
  ST(-9, 9, 4.4, 4.9, -10, 2.4, 1); for (const u of [-8.4, 8.4]) for (const v of [-9.4, 1.8]) ST(u - 0.25, u + 0.25, -1, 4.4, v - 0.25, v + 0.25); // 入口の屋根
  ST(-0.35, 0.35, TW.gal, TW.nest - 0.2, -0.35, 0.35);
  // 広場: 色を変えた石畳の道・花壇・ベンチと街灯（parkPaths から）
  const P = [0.6, 0.53, 0.46], D = [0.46, 0.4, 0.36];
  paint(B, x - 3, ir.z0, x + 3, z - 17, P); paint(B, x - 3, z + 17, x + 3, ir.z1, P); paint(B, ir.x0, z - 3, x - 17, z + 3, P); paint(B, x + 17, z - 3, ir.x1, z + 3, P);
  paint(B, x - 17, z - 17, x + 17, z + 17, P); for (const k of [-1, 1]) { paint(B, x - 17.6, z + k * 17.3 - 0.3, x + 17.6, z + k * 17.3 + 0.3, D, 0.035); paint(B, x + k * 17.3 - 0.3, z - 17, x + k * 17.3 + 0.3, z + 17, D, 0.035); }
  for (const [u, v, a, b] of BEDS) ST(u - a, u + a, -0.6, 0.55, v - b, v + b);
  ch.parkPaths.push({ cx: x, cz: z, ir, r: 20 });
  const s = { dead: false };
  for (const [u, v, a, b] of LAD) { const g = y + a, y1 = y + b, n = Math.floor((y1 - g - 0.2) / 0.3); B.ladders.push({ x: x + u, z: z + v, nx: 0, nz: 1, g, y0: y1 - n * 0.3, y1, yaw: 0, s }); }
  for (const [u, v] of [[-20, -36], [20, -36], [-8, -36], [8, -36], [-36, -8], [36, 8], [-36, 8], [36, -8], [-20, 36], [20, 36], [-8, 36], [8, 36], [-36, 20], [36, -20], [-36, -20], [36, 20]]) cm.tree(B, x + u, z + v, 0.8, false);
}
const legW = (y) => (y < 40 ? lerp(5.2, 2.2, y / 40) : lerp(1.1, 0.4, clamp((y - 40) / 180, 0, 1)));

// ---------------------------------------------------------------- 見た目
class Shape {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  quad(a, b, c, d, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const k = this.p.length / 3; for (const q of [a, b, c, d]) { this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); } this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  // a から b への角材（端のふたは無し）
  bar(a, b, t, col) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1; for (let k = 0; k < 3; k++) d[k] /= L;
    const r = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]]; const m = Math.hypot(...u); u = u.map((v) => v / m * t / 2);
    const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const q = (o, s, e) => [o[0] + u[0] * s + w[0] * e, o[1] + u[1] * s + w[1] * e, o[2] + u[2] * s + w[2] * e];
    const S = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    for (let k = 0; k < 4; k++) { const [s, e] = S[k], [s2, e2] = S[(k + 1) % 4]; this.quad(q(a, s, e), q(a, s2, e2), q(b, s2, e2), q(b, s, e), col); }
  }
  box(x0, x1, y0, y1, z0, z1, col, top = col, bot = col) {
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top); this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], bot);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col); this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col);
  }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i); g.computeBoundingSphere(); return g; }
}
const C4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
function frame(S, far) {
  // 段の高さ
  const Y = [0]; for (let y = 0; y < 40;) Y.push(y += 8);
  for (let y = 40; y < TW.deck;) { y = Math.min(TW.deck, y + Math.max(5.5, half(y) * 0.72) * (far ? 1.6 : 1)); if (TW.deck - y < 3) y = TW.deck; Y.push(y); }
  const steps = (y0, y1) => { const L = []; for (let y = y0; y < y1 - 2;) { L.push(y); y += Math.max(3.6, half(y) * 0.95) * (far ? 1.7 : 1); } L.push(y1); return L; }; // 展望台の中には筋交いを通さない
  const run = (L) => {
    for (let k = 0; k + 1 < L.length; k++) {
      const a = L[k], b = L[k + 1], wa = half(a), wb = half(b), col = band((a + b) / 2), t = legW(a), low = b <= 40.01;
      for (let q = 0; q < 4; q++) {
        const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4];
        if (low) { // 太い足は、4 本の柱と筋交いの組
          const sa = legW(a), sb = legW(b), P = (y, w, s, i, j) => [sx * (w - i * s), y, sz * (w - j * s)];
          const R = [[0, 0], [1, 0], [1, 1], [0, 1]];
          for (let r = 0; r < 4; r++) {
            const [i, j] = R[r], [i2, j2] = R[(r + 1) % 4];
            S.bar(P(a, wa, sa, i, j), P(b, wb, sb, i, j), far ? 1.1 : 0.62, col); if (far) continue;
            S.bar(P(b, wb, sb, i, j), P(b, wb, sb, i2, j2), 0.3, col);
            const ym = (a + b) / 2, wm = (wa + wb) / 2, sm = (sa + sb) / 2;
            for (const [y0, w0, s0, y1, w1, s1] of [[a, wa, sa, ym, wm, sm], [ym, wm, sm, b, wb, sb]]) { S.bar(P(y0, w0, s0, i, j), P(y1, w1, s1, i2, j2), 0.2, col); S.bar(P(y0, w0, s0, i2, j2), P(y1, w1, s1, i, j), 0.2, col); }
          }
        } else {
          S.bar([sx * wa, a, sz * wa], [sx * wb, b, sz * wb], t * (far ? 1.35 : 1), col);
          const th = t * (far ? 0.75 : 0.42);
          S.bar([sx * wa, a, sz * wa], [ex * wb, b, ez * wb], th, col); S.bar([ex * wa, a, ez * wa], [sx * wb, b, sz * wb], th, col);
          if (b !== TW.deck) S.bar([sx * wb, b, sz * wb], [ex * wb, b, ez * wb], th * 1.15, col);
          if (!far && a < 110) { // 大きなマスの中に細い筋交い
            const ym = (a + b) / 2, wm = (wa + wb) / 2, mx = (sx + ex) / 2, mz = (sz + ez) / 2;
            S.bar([sx * wm, ym, sz * wm], [ex * wm, ym, ez * wm], 0.18, col); S.bar([sx * wm, ym, sz * wm], [mx * wb, b, mz * wb], 0.16, col); S.bar([ex * wm, ym, ez * wm], [mx * wb, b, mz * wb], 0.16, col);
            S.bar([sx * wm, ym, sz * wm], [mx * wa, a, mz * wa], 0.16, col); S.bar([ex * wm, ym, ez * wm], [mx * wa, a, mz * wa], 0.16, col);
          }
        }
      }
    }
  };
  run(Y); run(steps(TW.roof, TW.top - 0.4)); run(steps(TW.topRoof, TW.gal));
  for (const [sx, sz] of C4) { const a = half(TW.top), b = half(TW.topRoof); S.bar([sx * a, TW.top - 0.5, sz * a], [sx * b, TW.topRoof, sz * b], legW(TW.top), WHT); }
  // 足と足の間: 40m の太い梁と、その下のアーチ
  for (let q = 0; q < 4; q++) {
    const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4], w = half(40), n = far ? 8 : 16;
    const at = (t, y, o = 0) => { const h = half(y) - o, k = t * 2 - 1; return [lerp(sx, ex, t) === sx && sx === ex ? sx * h : k * (ex - sx) / 2 * h, y, sz === ez ? sz * h : k * (ez - sz) / 2 * h]; };
    const arc = (t) => 12 + 22 * Math.sqrt(Math.max(0, 1 - (t * 2 - 1) ** 2)), T = (k) => 0.1 + 0.8 * k / n;
    for (const y of [36.4, 40]) S.bar(at(0, y), at(1, y), far ? 0.9 : 0.55, RED);
    for (let k = 0; k < n; k++) {
      const t0 = T(k), t1 = T(k + 1), u0 = (t0 - 0.1) / 0.8, u1 = (t1 - 0.1) / 0.8, y0 = arc(u0), y1 = arc(u1);
      S.bar(at(t0, y0), at(t1, y1), far ? 0.9 : 0.55, RED);
      if (!far) { S.bar(at(t0, y0), at(t0, 36.4), 0.2, RED); if (k) S.bar(at(t0, y0), at(k < n / 2 ? t1 : T(k - 1), 36.4), 0.18, RED); S.bar(at(k / n, 36.4), at((k + 0.5) / n, 40), 0.18, RED); S.bar(at((k + 0.5) / n, 40), at((k + 1) / n, 36.4), 0.18, RED); }
    }
    void w;
  }
}
// 展望台（窓は glass、床・天井・枠は S）
function deck(S, W, f, c, r, h, inner, far, fl) {
  // 下のすぼまり
  for (let q = 0; q < 4; q++) { const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4], b = f - (h - inner) * 0.55 - 0.5; S.quad([sx * inner, b, sz * inner], [ex * inner, b, ez * inner], [ex * h, f - 0.5, ez * h], [sx * h, f - 0.5, sz * h], WHT); S.quad([ex * inner, b, ez * inner], [sx * inner, b, sz * inner], [sx * h, f - 0.5, sz * h], [ex * h, f - 0.5, ez * h], GRY); }
  const o = h + 0.12;
  for (const [y0, y1, col] of [[f - 0.5, f + 0.75, WHT], [c - 0.35, r + 0.25, WHT], [r + 0.25, r + 0.5, RED]]) for (const [x0, x1, z0, z1] of [[-o, o, -o, -h + 0.1], [-o, o, h - 0.1, o], [-o, -h + 0.1, -h, h], [h - 0.1, o, -h, h]]) S.box(x0, x1, y0, y1, z0, z1, col);
  const n = Math.round(h * 2 / 1.9);
  for (let q = 0; q < 4; q++) {
    const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4];
    W.quad([sx * h, f + 0.75, sz * h], [ex * h, f + 0.75, ez * h], [ex * h, c - 0.35, ez * h], [sx * h, c - 0.35, sz * h], [1, 1, 1]);
    if (!far) for (let k = 0; k <= n; k++) { const t = k / n; S.bar([lerp(sx, ex, t) * h, f + 0.7, lerp(sz, ez, t) * h], [lerp(sx, ex, t) * h, c - 0.3, lerp(sz, ez, t) * h], k % 4 ? 0.1 : 0.2, WHT); }
  }
  void fl;
}
function build(far) {
  const S = new Shape(), W = new Shape();
  frame(S, far);
  for (const [sx, sz] of C4) S.box(sx * 30.6 - 3.6, sx * 30.6 + 3.6, -1.5, 1.6, sz * 30.6 - 3.6, sz * 30.6 + 3.6, CON);
  deck(S, W, TW.deck, TW.ceil, TW.roof, DECK, half(TW.deck - 3.3), far); deck(S, W, TW.top, TW.topCeil, TW.topRoof, TOP, half(TW.top - 1.4), far);
  for (const [t, th, h, hs] of FLOORS) for (const [x0, x1, z0, z1] of floorRects(h, hs)) S.box(x0, x1, t - th, t, z0, z1, t === TW.nest || t === TW.gal ? WHT : GRY, t === TW.deck || t === TW.top ? FLR : GRY, t === TW.roof || t === TW.topRoof ? [0.8, 0.8, 0.78] : GRY);
  // 先端の柱（赤と白）・アンテナ
  for (let y = TW.gal; y < TW.nest - 0.2; y += 3) {
    const b = Math.min(y + 3, TW.nest - 0.12), col = Math.floor((y - TW.gal) / 6) % 2 ? WHT : RED;
    if (far) { S.box(-0.4, 0.4, y, b, -0.4, 0.4, col); continue; }
    for (let q = 0; q < 4; q++) { const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4], w = 0.33; S.bar([sx * w, y, sz * w], [sx * w, b, sz * w], 0.13, col); S.bar([sx * w, y, sz * w], [ex * w, b, ez * w], 0.06, col); S.bar([sx * w, b, sz * w], [ex * w, b, ez * w], 0.06, col); }
  }
  for (let y = TW.nest; y < TW.tip; y += 4.5) S.bar([0, y, -0.8], [0, Math.min(TW.tip, y + 4.5), -0.8], (far ? 0.5 : 0.26) * (1 - (y - TW.nest) / 30), Math.round((y - TW.nest) / 4.5) % 2 ? WHT : RED);
  if (!far) {
    for (const [u, v, a, b] of BEDS) { // 花壇
      S.box(u - a, u + a, -0.6, 0.5, v - b, v + b, CON); S.box(u - a + 0.2, u + a - 0.2, 0.4, 0.78, v - b + 0.2, v + b - 0.2, [0.07, 0.2, 0.05]);
      for (let k = 0; k < 26; k++) { const r = (q) => { const s = Math.sin(k * 12.9 + q * 78.2 + u * 3.1 + v) * 43758.5; return s - Math.floor(s); }, x = u + (r(1) - 0.5) * (a * 2 - 0.8), z = v + (r(2) - 0.5) * (b * 2 - 0.8), c = [[0.8, 0.06, 0.05], [0.9, 0.75, 0.1], [0.85, 0.85, 0.82]][k % 3]; S.box(x - 0.09, x + 0.09, 0.78, 0.92, z - 0.09, z + 0.09, c); }
    }
    for (let k = 0; k < 5; k++) { const y = TW.gal + 4 + k * 2.6; for (const [a, b] of [[1, 0], [-1, 0], [0, -1]]) S.box(a * 0.62 - 0.12 - Math.abs(b) * 0.12, a * 0.62 + 0.12 + Math.abs(b) * 0.12, y, y + 1.7, b * 0.62 - 0.12 - Math.abs(a) * 0.12, b * 0.62 + 0.12 + Math.abs(a) * 0.12, WHT); }
    // エレベーターの通り道（柱と輪）と、梯子を支える柱
    for (const [sx, sz] of C4) S.bar([sx * SH, 0, sz * SH], [sx * SH, TW.deck - 0.5, sz * SH], 0.16, WHT);
    for (let y = 8; y < TW.deck - 1; y += 7) for (let q = 0; q < 4; q++) { const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4]; S.bar([sx * SH, y, sz * SH], [ex * SH, y, ez * SH], 0.1, WHT); }
    for (const [u, v, a, b] of LAD.slice(0, 5)) for (const s of [-0.23, 0.23]) { S.bar([u + s, a, v - 0.05], [u + s, b - 0.02, v - 0.05], 0.09, GRY); if (a === 0) for (let y = 8; y < b; y += 7) S.bar([u + s, y, v - 0.05], [u + s * 5, y, SH], 0.07, GRY); }
    for (let y = TW.roof + 6; y < TW.gal; y += 6) { const w = half(y), l = y < TW.top ? LAD[2] : y > TW.topRoof ? LAD[4] : null; if (l) S.bar([-w, y, l[1] - 0.06], [w, y, l[1] - 0.06], 0.12, band(y)); }
    // 乗り口（扉は −z の側）
    for (const [y0, y1] of [[0, 4.4], [TW.deck, TW.ceil]]) { S.box(-SH, SH, y0, y1, -SH, SH, [0.62, 0.62, 0.6]); S.box(-1, 1, y0, y0 + 2.5, -SH - 0.04, -SH, DRK); S.box(-0.95, -0.02, y0 + 0.04, y0 + 2.45, -SH - 0.07, -SH - 0.03, [0.55, 0.57, 0.6]); S.box(0.02, 0.95, y0 + 0.04, y0 + 2.45, -SH - 0.07, -SH - 0.03, [0.55, 0.57, 0.6]); S.box(-0.5, 0.5, y0 + 2.7, y0 + 2.95, -SH - 0.06, -SH, RED); }
    // 入口の屋根
    S.box(-9, 9, 4.4, 4.9, -10, 2.4, WHT, GRY, [0.7, 0.7, 0.68]); S.box(-9.05, 9.05, 4.55, 4.75, -10.05, 2.45, RED); for (const u of [-8.4, 8.4]) for (const v of [-9.4, 1.8]) S.box(u - 0.25, u + 0.25, -1, 4.4, v - 0.25, v + 0.25, WHT);
    // 展望台の中: 柱・望遠鏡・ベンチ
    for (const [sx, sz] of C4) S.box(sx * 8 - 0.3, sx * 8 + 0.3, TW.deck, TW.ceil, sz * 8 - 0.3, sz * 8 + 0.3, WHT), S.box(sx * 8 - 0.9, sx * 8 + 0.9, TW.deck, TW.deck + 0.45, sz * 8 - 0.9, sz * 8 + 0.9, [0.6, 0.6, 0.58]);
    for (const k of [-6, 0, 6]) for (const s of [-1, 1]) for (const ax of [0, 1]) { const P = (a, b) => (ax ? [b, a] : [a, b]), [x, z] = P(k, s * 11.9), q = 0.09; S.box(x - q, x + q, TW.deck, TW.deck + 1.15, z - q, z + q, GRY); const [w, d] = P(0.13, 0.32); S.box(x - w, x + w, TW.deck + 1.15, TW.deck + 1.45, z - d, z + d, RED); }
    for (const s of [-1, 1]) S.box(s * 9.6 - 0.25, s * 9.6 + 0.25, TW.deck + 0.1, TW.deck + 0.48, -3, 3, [0.35, 0.2, 0.1]);
  }
  return { body: S.geo(), win: W.geo() };
}
function signTex() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 96; const g = c.getContext('2d');
  g.fillStyle = '#b3180d'; g.fillRect(0, 0, 1024, 96); g.fillStyle = '#fff'; g.font = '800 62px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('C E N T R A L   T O W E R', 512, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class SymbolTower {
  constructor(GM, scene, uNight) {
    this.GM = GM; const at = this.at = towerAt(); this.uNight = uNight;
    // 街のシンボルなので、霧を薄くして遠くからも見せる（モビルスーツと同じ）
    const fog = (sh) => { sh.uniforms.uMsK = MSFOG.uMsK; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uMsK;').replace('#include <fog_fragment>', '#ifdef USE_FOG\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 0.6 * smoothstep(fogNear * uMsK, fogFar * uMsK, vFogDepth));\n#endif'); };
    const mat = this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
    mat.onBeforeCompile = (sh) => { // 夜は下から照らされて光る
      sh.uniforms.uTwN = uNight; fog(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTwN;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * vec3(1.0, 0.82, 0.55) * uTwN * 0.62;');
    };
    this.glass = new THREE.MeshStandardMaterial({ color: 0x8fb4c8, roughness: 0.08, metalness: 0.5, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false, emissive: 0xffd9a0, emissiveIntensity: 0 });
    const g = this.grp = new THREE.Group(); g.position.set(at.x, at.y, at.z); scene.add(g); g.userData.city = true;
    const N = build(false), F = build(true); this.near = new THREE.Group(); this.far = new THREE.Group(); g.add(this.near, this.far);
    const add = (p, geo, m, cast) => { const o = new THREE.Mesh(geo, m); o.castShadow = cast; o.receiveShadow = cast; p.add(o); return o; };
    add(this.near, N.body, mat, true); add(this.near, N.win, this.glass, false).renderOrder = 3;
    const fm = new THREE.MeshStandardMaterial({ color: 0x5c7686, roughness: 0.3, metalness: 0.4, side: THREE.DoubleSide, emissive: 0xffd9a0, emissiveIntensity: 0 }); this.farWin = fm; fm.onBeforeCompile = fog;
    add(this.far, F.body, mat, false); add(this.far, F.win, fm, false);
    const sg = add(this.near, new THREE.PlaneGeometry(12, 1.12), this.sign = new THREE.MeshStandardMaterial({ map: signTex(), roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0 }), false); sg.rotation.y = Math.PI; sg.position.set(0, 5.5, -9.98); this.sign.emissiveMap = this.sign.map; { const b = add(this.near, sg.geometry, this.sign, false); b.position.set(4.9, 5.26, 2.38); b.scale.setScalar(0.6); } // 裏は梯子をよけて小さく
    // エレベーターのかご
    const S = new Shape(), h = 1.35; S.box(-h, h, 0, 0.12, -h, h, GRY, FLR); S.box(-h, h, 2.6, 2.8, -h, h, WHT); for (const [sx, sz] of C4) S.box(sx * h - 0.06, sx * h + 0.06, 0.1, 2.6, sz * h - 0.06, sz * h + 0.06, RED); for (const y of [0.95]) for (let q = 0; q < 4; q++) { const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4]; S.bar([sx * h, y, sz * h], [ex * h, y, ez * h], 0.06, WHT); }
    this.car = new THREE.Group(); add(this.car, S.geo(), mat, true); const W = new Shape(); for (let q = 0; q < 4; q++) { const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4]; W.quad([sx * h, 0.1, sz * h], [ex * h, 0.1, ez * h], [ex * h, 2.6, ez * h], [sx * h, 2.6, sz * h], [1, 1, 1]); } add(this.car, W.geo(), this.glass, false).renderOrder = 3; this.near.add(this.car);
    // 先端の赤い灯
    this.lamps = [[0, TW.tip + 0.1, -0.8], [GAL, TW.gal + 0.3, GAL], [-GAL, TW.gal + 0.3, -GAL]].map(([x, y, z]) => { const m = new THREE.Mesh(this.lg || (this.lg = new THREE.SphereGeometry(0.28, 8, 6)), this.lm || (this.lm = new THREE.MeshBasicMaterial({ color: 0xff2a18 }))); m.position.set(x, y, z); g.add(m); return m; });
    g.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; }); this.car.matrixAutoUpdate = true;
    this.cy = 0; this.v = 0; this.ride = null; this.t = 0;
  }
  // 近くの乗り口。0: 地上 / 1: 展望台
  stop(p) { const u = p.x - this.at.x, v = p.z - this.at.z; if (Math.abs(u) > 1.5 || v > -SH || v < -SH - 2.2) return -1; const y = p.y - this.at.y; return Math.abs(y) < 1 ? 0 : Math.abs(y - TW.deck) < 1 ? 1 : -1; }
  begin(k, pos, yaw) { this.ride = { to: k ? 0 : 1, st: 'in', t: 0, from: pos.clone(), yaw }; }
  // 乗っている間の 1 フレーム。pos を動かす。終わったら false
  step(dt, pos) {
    const R = this.ride, { x, y, z } = this.at; R.t += dt; const lv = (k) => (k ? TW.deck : 0);
    if (R.st === 'in') { const wait = Math.abs(this.cy - lv(1 - R.to)) > 0.02; if (wait) R.t = 0; const k = smooth(0, 1, R.t / 0.9); pos.set(lerp(R.from.x, x, k), y + lv(1 - R.to) + 0.12 * k, lerp(R.from.z, z, k)); if (k >= 1) { R.st = 'go'; R.t = 0; } } // かごが来てから乗る
    else if (R.st === 'go') { pos.set(x, y + this.cy + 0.12, z); if (Math.abs(this.cy - lv(R.to)) < 0.02) { R.st = 'out'; R.t = 0; } }
    else { const k = smooth(0, 1, R.t / 0.9); pos.set(x, y + lv(R.to) + 0.12 * (1 - k), lerp(z, z - SH - 1.7, k)); if (k >= 1) { this.ride = null; return false; } }
    return true;
  }
  update(dt, cam, P) {
    this.t += dt; const d = Math.hypot(cam.x - this.at.x, cam.z - this.at.z), far = d > 620; this.near.visible = !far; this.far.visible = far;
    const n = this.uNight.value; this.glass.emissiveIntensity = n * 0.06; this.farWin.emissiveIntensity = n * 0.9; this.sign.emissiveIntensity = 0.15 + n * 0.7;
    this.lm.color.setRGB(...(this.t % 2 < 1 ? [2.4, 0.16, 0.08] : [0.25, 0.02, 0.01])); for (const l of this.lamps) l.visible = d < 2600;
    if (far) return;
    // かご: 乗っている人の行き先へ。だれも乗っていなければ、近くの人のいる階で待つ
    let to = null; const R = this.ride, net = this.GM.net;
    if (R) to = R.st === 'in' ? (R.to ? 0 : TW.deck) : R.to ? TW.deck : 0;
    else { let r = null; if (net && net.on) for (const q of net.remotes.values()) if (q.st && q.st.lf) r = q; if (r) { this.cy = clamp(r.pos.y - this.at.y - 0.12, 0, TW.deck); this.v = 0; } else if (d < 60) to = P.pos.y - this.at.y > 60 ? TW.deck : 0; }
    if (to !== null) { const g = to - this.cy, w = Math.min(R && R.st !== 'in' ? 11 : 24, Math.sqrt(2 * 5 * Math.abs(g)) + 0.15), tv = Math.sign(g) * w; this.v += clamp(tv - this.v, -9 * dt, 9 * dt); if (Math.abs(g) < 0.03 || Math.abs(this.v * dt) >= Math.abs(g) && Math.sign(this.v) === Math.sign(g)) { this.cy = to; this.v = 0; } else this.cy += this.v * dt; }
    this.car.position.y = this.cy;
  }
}
export const inTowerCell = (cx, cz) => cx === TOWER_CELL[0] && cz === TOWER_CELL[1];
export { G };
