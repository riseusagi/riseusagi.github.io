// 高架の高速道路の見た目と当たり箱。チャンクごとに B（chunks.js の頂点のためこみ）へ足すので、描く回数は増えない。
// 遠くの分は FarHwy が全線を 1 枚の軽い帯で描く
import * as THREE from 'three';
import { MeshBuilder } from './meshbuilder.js';
import { roadU, ROAD_V_M } from './textures.js';
import { HWY, HWY_W, RAMP_W, RAMP_O, hwyAt, hwyHalf, hwyOpen, rampY, rampOut, hwyChunkSegs, hwyNear } from './hwy.js';
import { roadQuery, smoothHeightAt, roadHeight, waterAt } from './world.js';

const CON = [0.93, 0.92, 0.89], DARK = [0.56, 0.6, 0.66], CAP = [1, 0.99, 0.96], STEEL = [0.62, 0.64, 0.65], BOX = [0.3, 0.36, 0.38], BOXD = [0.2, 0.24, 0.26];
const PW = 0.32, SL = 0.42, GB = 1.75; // 壁高欄の厚み・床版の厚み・けたの下の高さ
const low = (x, z) => { let h = smoothHeightAt(x, z, true); const w = waterAt(x, z); if (w) h = Math.min(h, w.level); return h; };

export function buildHwy(B, cx, cz, makeStatic) {
  const L = hwyChunkSegs(cx, cz); if (!L) return;
  for (const id of L) segment(B, HWY[Math.floor(id / 100000)], id % 100000, makeStatic);
}
// 1 区間（約 10m）。a, b が両はしの断面
function segment(B, P, i, makeStatic) {
  const R = B.road, C = B.brC, S = B.brS, A = [hwyAt(P, i), hwyAt(P, P.closed || i + 1 < P.n - 1 ? i + 1 : P.n - 1.0001)], len = Math.hypot(A[1].x - A[0].x, A[1].z - A[0].z);
  const yaw = Math.atan2(A[1].x - A[0].x, A[1].z - A[0].z), fm = i + 0.5, s0 = i * 10, endK = !P.closed && i >= P.n - 3;
  const at = (k, o, y) => [A[k].x - A[k].tz * o, y, A[k].z + A[k].tx * o];
  const nr = (u) => [-(A[0].tz + A[1].tz) / 2 * u, (A[0].tx + A[1].tx) / 2 * u];
  // 断面の線分 (o,高さ)-(o,高さ) を区間にそって張る。O, Y は [手前, 奥]
  const strip = (mb, o0, y0, o1, y1, u, v, col) => { mb.col = col; const n = nr(u), l = Math.hypot(o1[0] - o0[0], y1[0] - y0[0]); mb.face(at(0, o0[0], y0[0]), at(1, o0[1], y0[1]), at(1, o1[1], y1[1]), at(0, o1[0], y1[0]), n[0], v, n[1], [s0, 0, s0 + 10, 0, s0 + 10, l, s0, l]); };
  const add2 = (a, d) => [a[0] + d, a[1] + d];
  // 路面。道にのる所（坂の下・終点）は道の高さに合わせる
  const road = (o0, o1, Y, col, f0, f1, cols) => {
    const base = R.count;
    for (let k = 0; k < 2; k++) for (let c = 0; c <= cols; c++) {
      const t = c / cols, o = o0[k] + (o1[k] - o0[k]) * t, p = at(k, o, Y[k]);
      let y = Y[k]; if (Y.land) { const q = roadQuery(p[0], p[2], 3); if (q && q.perp < q.hw + 0.2) y = roadHeight(p[0], p[2]) + 0.045; }
      R.v(p[0], y, p[2], 0, 1, 0, roadU(col, f0 + (f1 - f0) * t), (s0 + k * 10) / ROAD_V_M);
    }
    for (let c = 0; c < cols; c++) { const q = base + c; R.quad(q, q + 1, q + cols + 2, q + cols + 1); }
  };
  // 壁高欄: 外のふち o（右が +）。sd は外の向き
  const wall = (o, Y, sd, down, rail) => {
    const i0 = add2(o, -sd * PW), top = add2(Y, 0.92);
    strip(C, o, add2(Y, -down), o, top, sd, 0, CON); strip(C, i0, Y, add2(o, -sd * 0.18), top, -sd, 0.12, CON); strip(C, add2(o, -sd * 0.18), top, o, top, 0, 1, CAP);
    if (rail) { const r0 = add2(o, -sd * 0.13), r1 = add2(o, -sd * 0.05); strip(S, r0, add2(Y, 1.14), r0, add2(Y, 1.22), -sd, 0, STEEL); strip(S, r1, add2(Y, 1.14), r1, add2(Y, 1.22), sd, 0, STEEL); strip(S, r0, add2(Y, 1.22), r1, add2(Y, 1.22), 0, 1, STEEL);
      for (const t of [0.25, 0.75]) post(o, Y, sd, t); }
    const om = (o[0] + o[1]) / 2 - sd * PW / 2, m = mid(om);
    B.statics.push(makeStatic(m[0], (Y[0] + Y[1]) / 2 + 0.45, m[1], PW / 2, 0.8, Math.hypot(at(1, o[1], 0)[0] - at(0, o[0], 0)[0], at(1, o[1], 0)[2] - at(0, o[0], 0)[2]) / 2 + 0.05, o[0] === o[1] ? yaw : Math.atan2(at(1, o[1], 0)[0] - at(0, o[0], 0)[0], at(1, o[1], 0)[2] - at(0, o[0], 0)[2]), { barrier: true, friction: 0.3 }));
  };
  const mid = (o) => { const a = at(0, o, 0), b = at(1, o, 0); return [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2]; };
  const post = (o, Y, sd, t) => { S.col = STEEL; const q = o[0] + (o[1] - o[0]) * t - sd * 0.09, y = Y[0] + (Y[1] - Y[0]) * t + 0.92, a = at(0, q, 0), b = at(1, q, 0), x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t; for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) S.face([x + nx * 0.035 - nz * 0.035, y, z + nz * 0.035 - nx * 0.035], [x + nx * 0.035 + nz * 0.035, y, z + nz * 0.035 + nx * 0.035], [x + nx * 0.035 + nz * 0.035, y + 0.24, z + nz * 0.035 + nx * 0.035], [x + nx * 0.035 - nz * 0.035, y + 0.24, z + nz * 0.035 - nx * 0.035], nx, 0, nz, [0, 0, 0.07, 0, 0.07, 0.24, 0, 0.24]); };
  const Y = [A[0].y, A[1].y], hw = [hwyHalf(P, i), hwyHalf(P, i + 1)];
  Y.land = endK;
  const gnd = Math.max(low(...mid(0)), low(...mid(-7)), low(...mid(7))), clear = Math.min(Y[0], Y[1]) - gnd, solid = clear < 2.6; // 地面に近い所は盛り土の壁にする
  // ---- 本線
  road([-HWY_W, -HWY_W], [HWY_W, HWY_W], Y, 0, 0, 1, 4);
  if (hw[0] > HWY_W + 0.05) for (const sd of [-1, 1]) sd > 0 ? road([HWY_W, HWY_W], hw, Y, 'plain', 0, 1, 1) : road([-hw[0], -hw[1]], [-HWY_W, -HWY_W], Y, 'plain', 0, 1, 1);
  for (const sd of [-1, 1]) {
    const o = [sd * hw[0], sd * hw[1]], ramp = P.ramps.some((r) => r.sd === sd && rampY(P, r, fm) !== null && rampY(P, r, fm) > (Y[0] + Y[1]) / 2 - 0.02);
    if (!hwyOpen(P, fm, sd)) wall(o, Y, sd, solid ? clear + 3 : SL, !solid);
    else if (!ramp) strip(C, o, add2(Y, -SL), o, add2(Y, -0.01), sd, 0, CON);
    if (!solid) strip(C, o, add2(Y, -SL), [sd * 6.6, sd * 6.6], add2(Y, -SL - 0.18), 0, -1, DARK);
  }
  if (!solid) {
    // 鋼の箱げた 2 本
    strip(C, [-6.6, -6.6], add2(Y, -SL - 0.18), [6.6, 6.6], add2(Y, -SL - 0.18), 0, -1, DARK);
    for (const g of [-4.2, 4.2]) { const t = add2(Y, -SL - 0.18), b = add2(Y, -GB), q = (d) => [g + d, g + d]; strip(S, q(-1.7), t, q(-1.35), b, -1, -0.2, BOX); strip(S, q(1.7), t, q(1.35), b, 1, -0.2, BOX); strip(S, q(-1.35), b, q(1.35), b, 0, -1, BOXD); }
    const m = mid(0); B.statics.push(makeStatic(m[0], (Y[0] + Y[1]) / 2 - 1.15, m[1], HWY_W - 0.3, 0.6, len / 2, yaw, { barrier: true, friction: 0.3 }));
    if (i % 4 === 0) pier(0, Y[0], [[-4.2, 1.35], [4.2, 1.35]], 7.2, 1.6, GB);
  }
  // 伸縮継ぎ目
  if (i % 8 === 0 && !solid) { S.col = [0.09, 0.09, 0.095]; const q = (o, d) => { const p = at(0, o, Y[0] + 0.012); return [p[0] + A[0].tx * d, p[1], p[2] + A[0].tz * d]; }; S.face(q(-hw[0] + PW, -0.16), q(hw[0] - PW, -0.16), q(hw[0] - PW, 0.16), q(-hw[0] + PW, 0.16), 0, 1, 0, [0, 0, 16, 0, 16, 0.3, 0, 0.3]); }
  // ---- 中央分離帯
  if (!hwyOpen(P, fm, 0)) {
    const w = B.walk, k = 0.27, t = 0.13, h = add2(Y, 0.88), c = [0.82, 0.8, 0.76], m = mid(0);
    for (const u of [-1, 1]) strip(w, [u * k, u * k], Y, [u * t, u * t], h, u, 0.3, c); strip(w, [-t, -t], h, [t, t], h, 0, 1, c);
    B.statics.push(makeStatic(m[0], (Y[0] + Y[1]) / 2 + 0.42, m[1], k, 0.62, len / 2 + 0.05, yaw, { barrier: true, friction: 0.3 }));
  }
  // ---- 出入口の坂
  for (const r of P.ramps) {
    const y0 = rampY(P, r, i, 1), y1 = rampY(P, r, i + 1, 1); if (y0 === null || y1 === null) continue;
    const u0 = du(P, i, r), u1 = du(P, i + 1, r); if (Math.max(u0, u1) < 0.05 || Math.min(u0, u1) > r.len - 0.05) continue;
    const sd = r.sd, V = [y0, y1], a = [sd * RAMP_O, sd * RAMP_O], b = [sd * rampOut(P, r, i), sd * rampOut(P, r, i + 1)], u = (u0 + u1) / 2, merge = u > r.len - 7;
    V.land = u < r.fl + 2; if (merge) for (const q of [0, 1]) a[q] = sd * (HWY_W - 0.05);
    sd > 0 ? road(a, b, V, 'plain', 0, 1, 2) : road(b, a, V, 'plain', 0, 1, 2);
    const oc = sd * (RAMP_O + RAMP_W / 2), g = low(...mid(oc)), cl = Math.min(y0, y1) - g, sol = cl < 3;
    // 白線（外側）
    if (Math.abs(b[0]) > RAMP_O + 2 && Math.abs(b[1]) > RAMP_O + 2 && u > r.fl + 0.3) { const M = B.mark, q0 = M.count; for (let k = 0; k < 2; k++) for (const e of [0.55, 0.7]) { const p = at(k, b[k] - sd * e, V[k] + 0.02); M.v(p[0], p[1], p[2], 0, 1, 0, roadU('stop', 0.5), 0.5); } sd > 0 ? M.quad(q0, q0 + 2, q0 + 3, q0 + 1) : M.quad(q0, q0 + 1, q0 + 3, q0 + 2); }
    if (u > r.fl + 0.45 && Math.abs(b[0]) > RAMP_O + 0.6) wall(b, V, sd, sol ? Math.max(0.6, cl + 3) : SL, !sol);
    if (!merge && u > r.fl + 0.45) wall(a, V, -sd, sol ? Math.max(0.6, cl + 3) : SL, false);
    if (!sol) {
      strip(C, a, add2(V, -SL), b, add2(V, -SL), 0, -1, DARK);
      if (!merge) { const c = sd * (RAMP_O + 3.2), t = add2(V, -SL), bt = add2(V, -1.25), q = (d) => [c + d, c + d]; strip(S, q(-1.6), t, q(-1.3), bt, -1, -0.2, BOX); strip(S, q(1.6), t, q(1.3), bt, 1, -0.2, BOX); strip(S, q(-1.3), bt, q(1.3), bt, 0, -1, BOXD); }
      const m = mid(oc); B.statics.push(makeStatic(m[0], (y0 + y1) / 2 - 0.95, m[1], RAMP_W / 2 - 0.2, 0.3, len / 2, yaw, { barrier: true, friction: 0.3 }));
      if (i % 2 === 0 && !merge) pier(oc, y0, [[0, 1.3]], 2.2, 1.1, 1.25);
    }
  }
  // 橋脚: 張り出しばり（T 形）と八角の柱。道・線路の上に立つときはずらすか、道をまたぐ 2 本足にする
  function pier(o, y, seats, ce, pw, gb) {
    const free = (q) => { const p = at(0, q, 0); const g = roadQuery(p[0], p[2], 12); return !g || g.perp > g.hw + pw + 0.4; };
    let legs = null; if (free(o)) legs = [o]; else if (ce > 4) for (let d = 5; d < 17 && !legs; d += 1) if (free(o - d) && free(o + d)) legs = [o - d, o + d];
    if (!legs) return;
    const wide = legs.length > 1 ? Math.abs(legs[1] - legs[0]) / 2 + pw : ce, top = y - gb - 0.14, T = A[0].tx, U = A[0].tz, h = legs.length > 1 ? 1.7 : 1.3;
    const v = (q, yy, d) => { const p = at(0, q, yy); return [p[0] + T * d, yy, p[2] + U * d]; }, D = pw * 0.62;
    const box = (mb, q0, q1, y0, y1, d, col) => { mb.col = col; const F = (a, b, c, e, nx, ny, nz, w, hh) => mb.face(a, b, c, e, nx, ny, nz, [0, 0, w, 0, w, hh, 0, hh]); F(v(q0, y0, d), v(q1, y0, d), v(q1, y1, d), v(q0, y1, d), T, 0, U, q1 - q0, y1 - y0); F(v(q0, y0, -d), v(q1, y0, -d), v(q1, y1, -d), v(q0, y1, -d), -T, 0, -U, q1 - q0, y1 - y0); F(v(q0, y0, -d), v(q0, y0, d), v(q0, y1, d), v(q0, y1, -d), U, 0, -T, d * 2, y1 - y0); F(v(q1, y0, -d), v(q1, y0, d), v(q1, y1, d), v(q1, y1, -d), -U, 0, T, d * 2, y1 - y0); F(v(q0, y1, -d), v(q1, y1, -d), v(q1, y1, d), v(q0, y1, d), 0, 1, 0, q1 - q0, d * 2); F(v(q0, y0, -d), v(q1, y0, -d), v(q1, y0, d), v(q0, y0, d), 0, -1, 0, q1 - q0, d * 2); };
    for (const [c, w] of seats) for (const e of [-w * 0.7, w * 0.7]) box(S, o + c + e - 0.3, o + c + e + 0.3, top, top + 0.16, 0.3, [0.16, 0.16, 0.17]);
    box(C, o - wide, o + wide, top - h * (legs.length > 1 ? 1 : 0.55), top, D, CON);
    for (const q of legs) {
      const p = at(0, q, 0), g = low(p[0], p[2]) - 2, yt = top - h; if (yt < g + 2) { if (legs.length > 1) continue; }
      if (legs.length === 1) for (const d of [-D, D]) { C.col = CON; C.face(v(q - wide, top - h * 0.55, d), v(q + wide, top - h * 0.55, d), v(q + pw * 0.8, top - h * 1.7, d), v(q - pw * 0.8, top - h * 1.7, d), T * Math.sign(d), 0, U * Math.sign(d), [0, 0, 14, 0, 9, 2, 5, 2]); }
      if (legs.length === 1) for (const e of [-1, 1]) { C.col = DARK; C.face(v(q + e * wide, top - h * 0.55, -D), v(q + e * wide, top - h * 0.55, D), v(q + e * pw * 0.8, top - h * 1.7, D), v(q + e * pw * 0.8, top - h * 1.7, -D), -U * e * 0.4, -1, T * e * 0.4, [0, 0, 2, 0, 2, 6, 0, 6]); }
      // 八角の柱
      const rr = pw * 0.8, n = 8, yb = g, yh = top - h * (legs.length > 1 ? 0.9 : 1.6); C.col = CON;
      for (let k = 0; k < n; k++) { const a0 = (k - 0.5) / n * 6.2832, a1 = (k + 0.5) / n * 6.2832, am = k / n * 6.2832, X = (a) => p[0] + Math.cos(a) * rr * 1.08, Z = (a) => p[2] + Math.sin(a) * rr * 1.08; C.face([X(a0), yb, Z(a0)], [X(a1), yb, Z(a1)], [X(a1), yh, Z(a1)], [X(a0), yh, Z(a0)], Math.cos(am), 0, Math.sin(am), [k, yb, k + 1, yb, k + 1, yh, k, yh]); }
      if (yh - yb > 0.5) B.statics.push(makeStatic(p[0], (yb + yh) / 2, p[2], rr * 0.95, (yh - yb) / 2, rr * 0.95, yaw, { barrier: true, friction: 0.4 }));
    }
  }
}
const du = (P, f, r) => { let d = f - r.bot; if (P.closed) { if (d > P.n / 2) d -= P.n; else if (d < -P.n / 2) d += P.n; } return d * r.dir; };

// 街灯を置く所（中央分離帯の上、50m ごと）
export function hwyLamps(cx, cz) {
  const L = hwyChunkSegs(cx, cz), out = []; if (!L) return out;
  for (const id of L) { const P = HWY[Math.floor(id / 100000)], i = id % 100000; if (i % 5 || hwyOpen(P, i, 0) || hwyOpen(P, i + 0.5, 0)) continue; const a = hwyAt(P, i); for (const s of [-1, 1]) out.push({ x: a.x - a.tz * 0.02 * s, y: a.y + 0.1, z: a.z + a.tx * 0.02 * s, yaw: Math.atan2(-a.tz * s, a.tx * s), rx: -a.tz * s, rz: a.tx * s }); }
  return out;
}

// 遠くの高速: 全線をまとめた 1 枚（近くでは本物のけたの中にかくれる）
export function farHwy() {
  const mb = new MeshBuilder({ color: true });
  for (const P of HWY) {
    let prev = null;
    for (let q = 0; q <= P.segs; q += 3) {
      const a = hwyAt(P, Math.min(q, P.closed ? q : P.n - 1.0001)), p = (o, h) => [a.x - a.tz * o, a.y + h, a.z + a.tx * o], cur = [p(-7.9, -0.45), p(7.9, -0.45), p(7.9, -0.9), p(-7.9, -0.9)];
      if (prev) for (const [i, j, nx, ny, nz, c] of [[0, 1, 0, 1, 0, [0.2, 0.2, 0.21]], [1, 2, -a.tz, 0, a.tx, CON], [3, 0, a.tz, 0, -a.tx, CON], [2, 3, 0, -1, 0, DARK]]) { mb.col = c; mb.face(prev[i], prev[j], cur[j], cur[i], nx, ny, nz, [0, 0, 1, 0, 1, 1, 0, 1]); }
      prev = cur;
    }
  }
  const m = new THREE.Mesh(mb.build(false), new THREE.MeshLambertMaterial({ vertexColors: true })); m.name = 'farHwy'; m.matrixAutoUpdate = false; m.frustumCulled = false; return m;
}
export { hwyNear };
