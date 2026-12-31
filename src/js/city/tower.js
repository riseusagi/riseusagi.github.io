// 街のシンボルの電波塔（施設 'tower'）。初期位置から見える大通り沿いに 1 本だけ建つ。
// 白い 3 枚の羽根がねじれながら昇り、上でつぼみのようにふくらむ独自の形（実在の塔に似せない）。
// 真ん中のエレベーターで展望台へ、そこから先は梯子（ladder.js）をつないで先端の足場まで登れる。地面から梯子だけでも登れる。
// 見た目は区画に関係なくいつも出す（遠くからも見える）。近くは細かい形 1 回、遠くは面を減らした軽い形 1 回で描く。当たり判定と梯子は区画（chunks.js）が持つ
import * as THREE from 'three';
import { G, CURB, cellInfo, smoothHeightAt, TOWER_CELL } from './world.js';
import { clamp, smooth, lerp } from './noise.js';
import { MSFOG } from './materials.js';

// 高さ（足もとから）
export const TW = { deck: 120, ceil: 125.2, roof: 126, top: 196, topCeil: 199.9, topRoof: 200.4, gal: 228, nest: 246, tip: 264 };
const DECK = 13, TOP = 5.6, GAL = 3, NEST = 0.95, SH = 1.6; // 展望台・特別展望台・足場の半径、エレベーターの塔の半分の幅
// 羽根の中心からの距離: 足もとで広く、展望台の下でくびれ、その上でふくらんで先で閉じる
const PROF = [[0, 30], [20, 22.5], [45, 15], [75, 9.8], [100, 7.8], [126, 8.4], [155, 11.2], [178, 11.4], [200, 8.8], [216, 5.6], [228, 3.4]];
const ACC = [0.006, 0.15, 0.27], WHT = [0.84, 0.85, 0.86], GRY = [0.3, 0.31, 0.33], CON = [0.5, 0.5, 0.48], DRK = [0.1, 0.11, 0.13], FLR = [0.42, 0.4, 0.37];
function half(y) { // なめらかにつなぐ（Catmull-Rom）
  const P = PROF, n = P.length; let i = 1; while (i < n - 1 && y > P[i][0]) i++;
  const [a, p] = P[i - 1], [b, q] = P[i], t = clamp((y - a) / (b - a), 0, 1), m = (k) => (k <= 0 ? (P[1][1] - P[0][1]) / (P[1][0] - P[0][0]) : k >= n - 1 ? (P[n - 1][1] - P[n - 2][1]) / (P[n - 1][0] - P[n - 2][0]) : (P[k + 1][1] - P[k - 1][1]) / (P[k + 1][0] - P[k - 1][0]));
  const h = b - a, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * p + (t3 - 2 * t2 + t) * h * m(i - 1) + (3 * t2 - 2 * t3) * q + (t3 - t2) * h * m(i);
}
const ang = (y, k) => Math.PI / 4 + k * Math.PI / 3 + 4.2 * y / TW.gal; // k: 偶数が太い羽根、奇数が細い柱
const finW = (y, k) => (k % 2 ? lerp(1, 0.4, y / TW.gal) : lerp(7, 2, Math.pow(y / TW.gal, 0.6)) * lerp(1, 0.4, smooth(200, TW.gal, y))), finT = (y, k) => (k % 2 ? finW(y, k) : lerp(1.7, 0.55, y / TW.gal));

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
// 穴のあいた丸い床を、横の帯に分ける。[z0, z1, 左端(z0), 右端(z0), 左端(z1), 右端(z1)]
function floorRects(h, holes, n = 12) {
  const zs = new Set(); for (let i = 0; i <= n; i++) zs.add(+(-h * Math.cos(Math.PI * i / n)).toFixed(4)); for (const [, , c, d] of holes) { zs.add(c); zs.add(d); }
  const Z = [...zs].sort((a, b) => a - b), X = (z) => Math.sqrt(Math.max(0, h * h - z * z)), o = [];
  for (let i = 0; i + 1 < Z.length; i++) {
    const a = Z[i], b = Z[i + 1]; if (b - a < 1e-3) continue; const H = holes.find(([, , c, d]) => c < b - 1e-4 && d > a + 1e-4);
    if (!H) o.push([a, b, -X(a), X(a), -X(b), X(b)]); else o.push([a, b, -X(a), H[0], -X(b), H[0]], [a, b, H[1], X(a), H[1], X(b)]);
  }
  return o;
}
// 高さ y の柱の場所と強さ [x, z, 強さ]（towerwreck.js の支えの計算）
export function finSpots(y) {
  const o = [];
  for (let k = 0; k < 6; k++) {
    const { a, u, v } = pt(y, k), w = finW(y, k), t = finT(y, k), n = Math.max(1, Math.round(w / 1.2)), c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i < n; i++) { const d = ((i + 0.5) / n - 0.5) * w; o.push([u + c * d, v + s * d, w * t / n]); }
  }
  return o;
}
const FLOORS = [ // 高さ（上の面）・厚さ・半分の幅・穴
  [TW.deck, 0.5, DECK, [holeOf(LAD[0])]], [TW.roof, 0.8, DECK, [holeOf(LAD[1])]], [TW.top, 0.4, TOP, [holeOf(LAD[2])]], [TW.topRoof, 0.5, TOP, [holeOf(LAD[3])]], [TW.gal, 0.15, GAL, [holeOf(LAD[4])]], [TW.nest, 0.12, NEST, [[-1, 1, 0.38, 0.95]]],
];

// ---------------------------------------------------------------- 当たり判定と梯子（chunks.js の施設から）
const BEDS = [[-12, -25, 3, 1], [-12, 25, 3, 1], [12, 25, 3, 1], [-25, -12, 1, 3], [25, -12, 1, 3], [25, 12, 1, 3]]; // 広場の花壇
export function buildTower(cm, ch, B, ir, makeStatic, paint) {
  const { x, z, y } = towerAt(), n0 = B.statics.length;
  const ST = (x0, x1, y0, y1, z0, z1, bl) => B.statics.push(makeStatic(x + (x0 + x1) / 2, y + (y0 + y1) / 2, z + (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, 0, bl ? { building: true, heliport: true, friction: 0.5 } : { walkway: true, friction: 0.5 })); // bl: カメラと弾も止まる（鉄骨は隙間だらけなので人と乗り物だけ）
  for (let k = 0; k < 6; k++) { // 羽根はねじれているので、向きを変えた箱を積む。細い柱は下だけ
    const { u, v, a } = pt(0, k), b = k % 2 ? 1 : 3.8; B.statics.push(makeStatic(x + u, y, z + v, b, k % 2 ? 0.8 : 1.4, b, -a, { walkway: true, steel: true, friction: 0.5 }));
    for (let q = 0, st; q < (k % 2 ? 36 : TW.gal); q += st) {
      st = q < 45 ? 3 : 6; const m = pt(q + st / 2, k), e = Math.min(q + st, TW.gal), da = Math.abs(ang(e, k) - ang(q, k));
      B.statics.push(makeStatic(x + m.u, y + (q + e) / 2, z + m.v, finW(q, k) / 2 + Math.abs(half(q) - half(e)) / 2, (e - q) / 2, finT(q, k) / 2 + half(q) * da / 2, -m.a, { walkway: true, steel: true, friction: 0.5 }));
    }
  }
  for (const [t, th, h, hs] of FLOORS) for (const [z0, z1, a, b, c, d] of floorRects(h, hs)) ST((a + c) / 2, (b + d) / 2, t - th, t, z0, z1, 1);
  for (const [f, c, h] of [[TW.deck, TW.ceil, DECK], [TW.top, TW.topCeil, TOP]]) for (let i = 0; i < 16; i++) { const a = (i + 0.5) * Math.PI / 8; B.statics.push(makeStatic(x + Math.cos(a) * h * 0.985, y + (f + c) / 2, z + Math.sin(a) * h * 0.985, 0.15, (c - f) / 2, h * 0.2, -a, { building: true, heliport: true, friction: 0.5 })); } // 窓
  ST(-SH, SH, 0, 4.4, -SH, SH, 1); ST(-SH, SH, TW.deck, TW.ceil, -SH, SH, 1); // エレベーターの乗り口
  ST(-9, 9, 4.4, 4.9, -10, 2.4, 1); for (const u of [-8.4, 8.4]) for (const v of [-9.4, 1.8]) ST(u - 0.25, u + 0.25, -1, 4.4, v - 0.25, v + 0.25); // 入口の屋根
  ST(-0.35, 0.35, TW.gal, TW.nest - 0.2, -0.35, 0.35);
  // 広場: 色を変えた石畳の道・花壇・ベンチと街灯（parkPaths から）
  const P = [0.6, 0.53, 0.46], D = [0.46, 0.4, 0.36];
  paint(B, x - 3, ir.z0, x + 3, z - 17, P); paint(B, x - 3, z + 17, x + 3, ir.z1, P); paint(B, ir.x0, z - 3, x - 17, z + 3, P); paint(B, x + 17, z - 3, ir.x1, z + 3, P);
  paint(B, x - 17, z - 17, x + 17, z + 17, P); for (const k of [-1, 1]) { paint(B, x - 17.6, z + k * 17.3 - 0.3, x + 17.6, z + k * 17.3 + 0.3, D, 0.035); paint(B, x + k * 17.3 - 0.3, z - 17, x + k * 17.3 + 0.3, z + 17, D, 0.035); }
  for (const [u, v, a, b] of BEDS) ST(u - a, u + a, -0.6, 0.55, v - b, v + b);
  ch.parkPaths.push({ cx: x, cz: z, ir, r: 15 });
  for (const [u, v, a, b] of LAD) { const g = y + a, y1 = y + b, n = Math.floor((y1 - g - 0.2) / 0.3); B.ladders.push({ x: x + u, z: z + v, nx: 0, nz: 1, g, y0: y1 - n * 0.3, y1, yaw: 0, s: { dead: false } }); }
  B.tower = B.statics.slice(n0); // 壊せる塔の当たり判定（wreck.js）
  for (const [u, v] of [[-20, -36], [20, -36], [-8, -36], [-36, -8], [36, 8], [36, -8], [-20, 36], [20, 36], [-8, 36], [8, 36], [-36, 20], [36, -20], [-36, -20], [36, 20]]) cm.tree(B, x + u, z + v, 0.8, false);
}
const pt = (y, k, dr = 0) => { const a = ang(y, k), r = half(y) + dr; return { a, u: Math.cos(a) * r, v: Math.sin(a) * r }; };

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
const RN = 24, rp = (r, y, i, n = RN) => [Math.cos(i * Math.PI * 2 / n) * r, y, Math.sin(i * Math.PI * 2 / n) * r];
// 丸い面: 下の輪から上の輪へ（外向き。inn: 内向き）
function loft(S, r0, y0, r1, y1, col, n = RN, inn = false) { for (let i = 0; i < n; i++) { const a = rp(r0, y0, i, n), b = rp(r0, y0, i + 1, n), c = rp(r1, y1, i + 1, n), d = rp(r1, y1, i, n); if (inn) S.quad(a, b, c, d, col); else S.quad(b, a, d, c, col); } }
const hoop = (S, r, y, t, col, n = RN) => { for (let i = 0; i < n; i++) S.bar(rp(r, y, i, n), rp(r, y, i + 1, n), t, col); };
function frame(S, far) {
  const st = far ? 9 : 3;
  for (let k = 0; k < 6; k++) {
    if (k % 2 && far) { for (let y = 0; y < TW.gal; y += 12) { const a = pt(y, k), e = Math.min(TW.gal, y + 12), b = pt(e, k); S.bar([a.u, y, a.v], [b.u, e, b.v], 0.8, WHT); } continue; }
    const C = (y) => { const { a } = pt(y, k), r = half(y), w = finW(y, k) / 2 * (far ? 1.15 : 1), t = finT(y, k) / 2 * (far ? 1.4 : 1), c = Math.cos(a), s = Math.sin(a), q = (dr, dt) => [c * (r + dr) - s * dt, y, s * (r + dr) + c * dt]; return [q(w, -t), q(w, t), q(-w, t), q(-w, -t)]; };
    for (let y = 0; y < TW.gal; y += st) { const A = C(y), B = C(Math.min(TW.gal, y + st)); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; S.quad(A[j], A[i], B[i], B[j], !(i % 2) && !(k % 2) ? ACC : WHT); } } // 外と内の面は青、横の面は白（ねじれて交互に見える）
  }
  // 輪と、真ん中の昇降路・梯子をつなぐ梁
  for (let y = 16; y < TW.gal - 3; y += far ? 24 : 12) {
    if (y > TW.deck - 9 && y < TW.roof + 3 || y > TW.top - 5 && y < TW.topRoof + 3) continue;
    const r = half(y); hoop(S, r, y, far ? 0.6 : 0.34, WHT, far ? 12 : RN); if (far) continue;
    if (y < TW.deck) for (let k = 0; k < 6; k += 2) { const p = pt(y, k), m = SH * 1.2; S.bar([p.u, y, p.v], [Math.cos(p.a) * m, y, Math.sin(p.a) * m], 0.16, WHT); }
    else { const v = -0.06, w = Math.sqrt(r * r - v * v); S.bar([-w, y, v], [w, y, v], 0.14, WHT); }
  }
  for (let k = 0; k < 6; k += far ? 2 : 1) for (const [y, r] of [[TW.top - 0.3, TOP], [TW.topRoof - 0.2, TOP]]) { const p = pt(y, k); S.bar([p.u, y, p.v], [Math.cos(p.a) * r, y, Math.sin(p.a) * r], 0.26, WHT); } // 上の展望台を羽根に留める
}
// 丸い展望台（窓は W）
function deck(S, W, f, c, r, h, inner, far) {
  const n = far ? 12 : RN, D = (h - inner) * 0.42; let p = [inner, f - 0.5 - D];
  for (const t of far ? [1] : [0.35, 0.7, 1]) { const q = [lerp(inner, h, t), f - 0.5 - D * (1 - Math.pow(t, 1.8))]; loft(S, p[0], p[1], q[0], q[1], WHT, n); p = q; } // 下は浅い皿の形
  const o = h + 0.14, i = h - 0.12;
  loft(S, h, f - 0.5, o, f - 0.2, ACC, n); loft(S, o, f - 0.2, o, f + 0.2, ACC, n); loft(S, o, f + 0.2, o, f + 0.75, WHT, n); loft(S, i, f, i, f + 0.75, WHT, n, true); loft(S, o, f + 0.75, i, f + 0.75, WHT, n);
  loft(S, o, c - 0.35, o, r + 0.2, WHT, n); loft(S, i, c - 0.35, i, r + 0.2, WHT, n, true); loft(S, i, c - 0.35, o, c - 0.35, WHT, n); loft(S, o, r + 0.2, i, r + 0.2, ACC, n);
  loft(W, h, f + 0.75, h, c - 0.35, [1, 1, 1], n);
  if (!far) for (let k = 0; k < n * 2; k++) S.bar(rp(h, f + 0.7, k, n * 2), rp(h, c - 0.3, k, n * 2), k % 4 ? 0.07 : 0.16, WHT);
}
function build(far) {
  const S = new Shape(), W = new Shape();
  frame(S, far);
  for (let k = 0; k < 6; k++) { const { u, v } = pt(0, k), a = k % 2 ? 0.95 : 4.2, y = k % 2 ? 0.8 : 1.4, n = 12, P = (r, h, i) => { const q = rp(r, h, i, n); return [q[0] + u, h, q[2] + v]; }; for (let i = 0; i < n; i++) { S.quad(P(a * 1.12, -1.4, i + 1), P(a * 1.12, -1.4, i), P(a, y, i), P(a, y, i + 1), CON); S.quad(P(a, y, i + 1), P(a, y, i), [u, y, v], [u, y, v], CON); } } // 丸い台
  loft(W, 2.75, 4.9, 2.75, TW.deck - 3.2, [1, 1, 1], far ? 8 : 16); // ガラスの昇降路
  deck(S, W, TW.deck, TW.ceil, TW.roof, DECK, 6, far); deck(S, W, TW.top, TW.topCeil, TW.topRoof, TOP, 2.6, far);
  for (const [t, th, h, hs] of FLOORS) {
    const top = t === TW.deck || t === TW.top ? FLR : t === TW.roof || t === TW.topRoof ? [0.7, 0.71, 0.72] : GRY, g = t === TW.nest || t === TW.gal ? WHT : [0.6, 0.6, 0.59];
    for (const [z0, z1, a, b, c, d] of floorRects(h, hs, far ? 8 : 24)) { S.quad([c, t, z1], [d, t, z1], [b, t, z0], [a, t, z0], top); S.quad([a, t - th, z0], [b, t - th, z0], [d, t - th, z1], [c, t - th, z1], g); }
    if (h < DECK && h !== TOP) loft(S, h, t - th, h, t, ACC, far ? 12 : RN);
    if (!far && h !== NEST) for (const [x0, x1, z0, z1] of hs) { S.box(x0, x0 + 0.05, t - th, t, z0, z1, GRY); S.box(x1 - 0.05, x1, t - th, t, z0, z1, GRY); S.box(x0, x1, t - th, t, z0, z0 + 0.05, GRY); S.box(x0, x1, t - th, t, z1 - 0.05, z1, GRY); }
  }
  // 先端の柱（赤と白）・アンテナ
  for (let y = TW.gal; y < TW.nest - 0.2; y += 3) {
    const b = Math.min(y + 3, TW.nest - 0.12), col = Math.floor((y - TW.gal) / 6) % 2 ? WHT : ACC;
    if (far) { S.box(-0.4, 0.4, y, b, -0.4, 0.4, col); continue; }
    for (let q = 0; q < 4; q++) { const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4], w = 0.33; S.bar([sx * w, y, sz * w], [sx * w, b, sz * w], 0.13, col); S.bar([sx * w, y, sz * w], [ex * w, b, ez * w], 0.06, col); S.bar([sx * w, b, sz * w], [ex * w, b, ez * w], 0.06, col); }
  }
  for (let y = TW.nest; y < TW.tip; y += 4.5) S.bar([0, y, -0.8], [0, Math.min(TW.tip, y + 4.5), -0.8], (far ? 0.5 : 0.26) * (1 - (y - TW.nest) / 30), Math.round((y - TW.nest) / 4.5) % 2 ? WHT : ACC);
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
    
    // 乗り口（扉は −z の側）
    for (const [y0, y1] of [[0, 4.4], [TW.deck, TW.ceil]]) { S.box(-SH, SH, y0, y1, -SH, SH, [0.62, 0.62, 0.6]); S.box(-1, 1, y0, y0 + 2.5, -SH - 0.04, -SH, DRK); S.box(-0.95, -0.02, y0 + 0.04, y0 + 2.45, -SH - 0.07, -SH - 0.03, [0.55, 0.57, 0.6]); S.box(0.02, 0.95, y0 + 0.04, y0 + 2.45, -SH - 0.07, -SH - 0.03, [0.55, 0.57, 0.6]); S.box(-0.5, 0.5, y0 + 2.7, y0 + 2.95, -SH - 0.06, -SH, ACC); }
    // 入口の屋根
    S.box(-9, 9, 4.4, 4.9, -10, 2.4, WHT, GRY, [0.7, 0.7, 0.68]); S.box(-9.05, 9.05, 4.55, 4.75, -10.05, 2.45, ACC); for (const u of [-8.4, 8.4]) for (const v of [-9.4, 1.8]) S.box(u - 0.25, u + 0.25, -1, 4.4, v - 0.25, v + 0.25, WHT);
    // 展望台の中: 柱・望遠鏡・ベンチ
    // 展望台の中の望遠鏡
    for (let k = 0; k < 10; k++) { const a = (k + 0.5) * Math.PI / 5, x = Math.cos(a) * 11.7, z = Math.sin(a) * 11.7, q = 0.09; S.box(x - q, x + q, TW.deck, TW.deck + 1.15, z - q, z + q, GRY); S.bar([x - Math.cos(a) * 0.3, TW.deck + 1.24, z - Math.sin(a) * 0.3], [x + Math.cos(a) * 0.34, TW.deck + 1.34, z + Math.sin(a) * 0.34], 0.26, ACC); }
    for (const s of [-1, 1]) S.box(s * 9.6 - 0.25, s * 9.6 + 0.25, TW.deck + 0.1, TW.deck + 0.48, -3, 3, [0.35, 0.2, 0.1]);
  }
  return { body: S.geo(), win: W.geo() };
}
function signTex() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 96; const g = c.getContext('2d');
  g.fillStyle = '#0a4a57'; g.fillRect(0, 0, 1024, 96); g.fillStyle = '#fff'; g.font = '800 62px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('C E N T R A L   T O W E R', 512, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class SymbolTower {
  constructor(GM, scene, uNight) {
    this.GM = GM; const at = this.at = towerAt(); this.uNight = uNight;
    // 街のシンボルなので、霧を薄くして遠くからも見せる（モビルスーツと同じ）
    const fog = (sh) => { sh.uniforms.uMsK = MSFOG.uMsK; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uMsK;').replace('#include <fog_fragment>', '#ifdef USE_FOG\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 0.45 * smoothstep(fogNear * uMsK, fogFar * uMsK, vFogDepth));\n#endif'); };
    const mat = this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
    mat.onBeforeCompile = (sh) => { // 夜は下から照らされて光る
      sh.uniforms.uTwN = uNight; fog(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTwN;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * vec3(0.86, 0.95, 1.0) * uTwN * 0.55;');
    };
    this.glass = new THREE.MeshStandardMaterial({ color: 0x8fb4c8, roughness: 0.08, metalness: 0.5, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false, emissive: 0xffd9a0, emissiveIntensity: 0 });
    const g = this.grp = new THREE.Group(); g.position.set(at.x, at.y, at.z); scene.add(g); g.userData.city = true;
    const N = build(false), F = build(true); this.near = new THREE.Group(); this.far = new THREE.Group(); g.add(this.near, this.far);
    const add = (p, geo, m, cast) => { const o = new THREE.Mesh(geo, m); o.castShadow = cast; o.receiveShadow = cast; p.add(o); return o; };
    const b0 = add(this.near, N.body, mat, true), w0 = add(this.near, N.win, this.glass, false); w0.renderOrder = 3;
    const fm = new THREE.MeshStandardMaterial({ color: 0x5c7686, roughness: 0.3, metalness: 0.4, side: THREE.DoubleSide, emissive: 0xffd9a0, emissiveIntensity: 0 }); this.farWin = fm; fm.onBeforeCompile = fog;
    add(this.far, F.body, mat, false); add(this.far, F.win, fm, false);
    const sg = add(this.near, new THREE.PlaneGeometry(12, 1.12), this.sign = new THREE.MeshStandardMaterial({ map: signTex(), roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0 }), false); sg.rotation.y = Math.PI; sg.position.set(0, 5.5, -9.98); this.sign.emissiveMap = this.sign.map; { const b = add(this.near, sg.geometry, this.sign, false); b.position.set(4.9, 5.26, 2.38); b.scale.setScalar(0.6); this.solid = [b0, w0, sg, b]; this.solid.forEach((o, i) => (o.userData.wk = Math.min(i, 2))); } // 裏は梯子をよけて小さく
    // エレベーターのかご
    const S = new Shape(), h = 1.35; S.box(-h, h, 0, 0.12, -h, h, GRY, FLR); S.box(-h, h, 2.6, 2.8, -h, h, WHT); for (const [sx, sz] of C4) S.box(sx * h - 0.06, sx * h + 0.06, 0.1, 2.6, sz * h - 0.06, sz * h + 0.06, ACC); for (const y of [0.95]) for (let q = 0; q < 4; q++) { const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4]; S.bar([sx * h, y, sz * h], [ex * h, y, ez * h], 0.06, WHT); }
    this.car = new THREE.Group(); add(this.car, S.geo(), mat, true); const W = new Shape(); for (let q = 0; q < 4; q++) { const [sx, sz] = C4[q], [ex, ez] = C4[(q + 1) % 4]; W.quad([sx * h, 0.1, sz * h], [ex * h, 0.1, ez * h], [ex * h, 2.6, ez * h], [sx * h, 2.6, sz * h], [1, 1, 1]); } add(this.car, W.geo(), this.glass, false).renderOrder = 3; this.near.add(this.car);
    // 先端の赤い灯
    this.lamps = [[0, TW.tip + 0.1, -0.8], [GAL, TW.gal + 0.3, GAL], [-GAL, TW.gal + 0.3, -GAL]].map(([x, y, z]) => { const m = new THREE.Mesh(this.lg || (this.lg = new THREE.SphereGeometry(0.28, 8, 6)), this.lm || (this.lm = new THREE.MeshBasicMaterial({ color: 0xff2a18 }))); m.position.set(x, y, z); g.add(m); return m; });
    g.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; }); this.car.matrixAutoUpdate = true;
    this.mats = [mat, this.glass, this.sign]; this.rest = null; this.lift = true; // rest: 壊れたあとの形
    this.cy = 0; this.v = 0; this.ride = null; this.t = 0;
  }
  // 壊れたあとの形に差しかえる（wreck.js）。null: 元どおり
  setRest(g) {
    if (this.rest) { this.GM.scene.remove(this.rest); this.rest.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    this.rest = g; for (const o of this.solid) o.visible = !g;
    if (g) { g.userData.city = true; this.GM.scene.add(g); } else this.damage(true, () => true);
  }
  // lift: エレベーターが動くか、ok(x, y, z): そこがまだ残っているか
  damage(lift, ok) {
    this.lift = lift; if (lift) this.hang(null); const R = this.ride;
    if (!lift) { // 動いているかごから下が無事なら、そのまま地上まで降ろす。かごの所が落ちたら、かごごと落ちる（liftStep）
      const go = !!R && R.st === 'go' || !!this.brk, open = (a, c) => { for (let y = a; y < c; y += 2) for (const u of [-1, 1]) for (const v of [-1, 1]) if (!ok(u, y, v)) return false; return true; };
      const here = go && open(this.cy + 1, this.cy + 3); this.brk = here; if (R) R.hold = 0;
      if (!here) { this.ride = null; this.v = 0; }
      else if (open(1, this.cy + 1)) { if (R) R.to = 0; } else if (open(this.cy + 3, TW.ceil)) { if (R) R.to = 1; } // 下が無事なら地上へ、だめなら展望台へ
      else if (R) { R.hold = 4; this.v = 0; } // 上も下も切れている: かごは止まる
    } else this.brk = false;
    this.car.visible = lift || !!this.brk || !!this.hung; for (const l of this.lamps) l.userData.off = !ok(l.position.x, l.position.y - 0.3, l.position.z);
  }
  // かごが塊といっしょに落ちている（towerride.js）。p: 足もとからの位置、null: おわり
  hang(p, q) {
    if (!p) { if (this.hung) { this.hung = false; this.car.position.set(0, this.cy, 0); this.car.quaternion.identity(); this.car.visible = this.lift; } return; }
    this.hung = true; this.car.visible = true; this.car.position.copy(p); this.car.quaternion.copy(q);
  }
  // 近くの乗り口。0: 地上 / 1: 展望台
  stop(p) { if (!this.lift) return -1; const u = p.x - this.at.x, v = p.z - this.at.z; if (Math.abs(u) > 1.5 || v > -SH || v < -SH - 2.2) return -1; const y = p.y - this.at.y; return Math.abs(y) < 1 ? 0 : Math.abs(y - TW.deck) < 1 ? 1 : -1; }
  begin(k, pos, yaw) { this.ride = { to: k ? 0 : 1, st: 'in', t: 0, from: pos.clone(), yaw }; }
  // 乗っている間の 1 フレーム。pos を動かす。終わったら false
  step(dt, pos) {
    const R = this.ride, { x, y, z } = this.at; R.t += dt; const lv = (k) => (k ? TW.deck : 0);
    if (R.st === 'in') { const wait = Math.abs(this.cy - lv(1 - R.to)) > 0.02; if (wait) R.t = 0; const k = smooth(0, 1, R.t / 0.9); pos.set(lerp(R.from.x, x, k), y + lv(1 - R.to) + 0.12 * k, lerp(R.from.z, z, k)); if (k >= 1) { R.st = 'go'; R.t = 0; } } // かごが来てから乗る
    else if (R.st === 'go' && R.hold > 0) { pos.set(x, y + this.cy + 0.12, z); if ((R.hold -= dt) <= 0) { this.ride = null; this.brk = false; this.car.visible = false; return false; } }
    else if (R.st === 'go') { pos.set(x, y + this.cy + 0.12, z); if (Math.abs(this.cy - lv(R.to)) < 0.02) { R.st = 'out'; R.t = 0; } }
    else { const k = smooth(0, 1, R.t / 0.9); pos.set(x, y + lv(R.to) + 0.12 * (1 - k), lerp(z, z - SH - 1.7, k)); if (k >= 1) { this.ride = null; if (this.brk) { this.brk = false; this.car.visible = false; } return false; } }
    return true;
  }
  update(dt, cam, P) {
    this.t += dt; const d = Math.hypot(cam.x - this.at.x, cam.z - this.at.z), far = d > 620; this.near.visible = !far; this.far.visible = far && !this.rest;
    const n = this.uNight.value; this.glass.emissiveIntensity = n * 0.06; this.farWin.emissiveIntensity = n * 0.9; this.sign.emissiveIntensity = 0.15 + n * 0.7;
    this.lm.color.setRGB(...(this.t % 2 < 1 ? [2.4, 0.16, 0.08] : [0.25, 0.02, 0.01])); for (const l of this.lamps) l.visible = d < 2600 && !l.userData.off;
    if (far || this.hung) return;
    // かご: 乗っている人の行き先へ。だれも乗っていなければ、近くの人のいる階で待つ
    let to = null; const R = this.ride, net = this.GM.net;
    if (R && R.hold > 0) to = null; else if (R) to = R.st === 'in' ? (R.to ? 0 : TW.deck) : R.to ? TW.deck : 0;
    else { let r = null; if (net && net.on) for (const q of net.remotes.values()) if (q.st && q.st.lf) r = q; if (r) { this.cy = clamp(r.pos.y - this.at.y - 0.12, 0, TW.deck); this.v = 0; } else if (d < 60) to = P.pos.y - this.at.y > 60 ? TW.deck : 0; }
    if (to !== null) { const g = to - this.cy, w = Math.min(R && R.st !== 'in' ? 11 : 24, Math.sqrt(2 * 5 * Math.abs(g)) + 0.15), tv = Math.sign(g) * w; this.v += clamp(tv - this.v, -9 * dt, 9 * dt); if (Math.abs(g) < 0.03 || Math.abs(this.v * dt) >= Math.abs(g) && Math.sign(this.v) === Math.sign(g)) { this.cy = to; this.v = 0; } else this.cy += this.v * dt; }
    this.car.position.y = this.cy;
  }
}
// 塔ぜんたいを囲む箱（wreck.js が「壊せる建物」として数える。当たり判定には使わない）
export function towerBox() { const { x, y, z } = towerAt(); return { tower: true, building: true, c: { x, y: y + 132, z }, h: [36, 134, 36], ax: [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }], minX: x - 36, maxX: x + 36, minY: y - 2, maxY: y + 266, minZ: z - 36, maxZ: z + 36, dead: false }; }
export const inTowerCell = (cx, cz) => cx === TOWER_CELL[0] && cz === TOWER_CELL[1];
export { G };
