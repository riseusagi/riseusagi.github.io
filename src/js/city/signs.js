// 街の看板: 屋上の大看板（支柱・足場・照明つき）・袖看板・店の横長看板・突き出し看板・立て看板
// 絵柄は assets/signs.webp（tools/signs/signs.html で作る。店名・商品はすべて架空）
// すべて B.neon に入れるので、建物が壊れると看板も一緒に壊れる。uv.x の帯で塗り分ける:
//   0〜 = 頂点カラーがそのまま光る（これまでのネオン） / 100〜101 = 絵柄（夜は中から光る） / 120〜121 = 絵柄（光らない） / 200 = 光らない塗装・金属
import * as THREE from 'three';
import { smoothHeightAt, CURB } from './world.js';
import { l2w } from './chunks.js';

const AW = 4096, AH = 4096;
const BB = (i) => (i < 12 ? [(i % 2) * 1024, (i >> 1) * 341, 1024, 341] : [(i % 4) * 1024, 2048 + Math.floor((i - 12) / 4) * 341, 1024, 341]), N_BB = 24; // 12〜23 は面白広告
const VS = (i) => [2048 + i * 128, 0, 128, 768], N_VS = 16;
const FS = (i) => (i < 27 ? [2048 + (i % 3) * 682, 768 + Math.floor(i / 3) * 112, 682, 112] : [((i - 27) % 6) * 682, 3072 + Math.floor((i - 27) / 6) * 112, 682, 112]); // 0〜20 が店、21〜26 は施設、27〜38 は小ネタ
const SS = (i) => (i < 16 ? [2048 + i * 128, 1776, 128, 128] : [(i - 16) * 128, 3440, 128, 128]), N_SS = 32; // 16〜 は小ネタ
const AB = (i) => (i < 18 ? [2048 + i * 96, 1904, 96, 144] : [(i - 18) * 96, 3296, 96, 144]), N_AB = 34; // 18〜 は小ネタ
export const FSI = { road: 10, hotel: 21, police: 22, fire: 23, super: 24, gas: 25, mall: 26 };
const PRICE = [2048 + 18 * 96, 1904, 288, 144], PARK = 5;
// 入れる店（places.js の SHOPS）: 横長・正方形・立て看板
const SHOP = { gun: 0, cloth: 1, food: 2, garage: 3, dealer: 4, hospital: 5, home: 6 };
const SF = (i) => (i < 5 ? [i * 816, 3584, 816, 256] : [(i - 5) * 816, 3840, 816, 256]), SQ = (i) => [1632 + i * 256, 3840, 256, 256], SA = (i) => [3424 + i * 96, 3840, 96, 144], SF_R = 816 / 256;
const STEEL = [0.3, 0.31, 0.33], DARK = [0.09, 0.095, 0.1], BACK = [0.5, 0.51, 0.52], ALU = [0.62, 0.63, 0.65];
const MAT = [200, 0, 200, 0, 200, 0, 200, 0], GLOW = [0, 0, 0, 0, 0, 0, 0, 0];
const h1 = (s, k) => { const v = Math.sin(s * 127.1 + k * 311.7 + 1.3) * 43758.5453; return v - Math.floor(v); };

// 店の横長看板を 1 つ選ぶ（r = 0〜1）。施設と標示は選ばない
export function shopSign(r) { const i = Math.floor(r * 32); return i < 20 ? (i === FSI.road ? 20 : i) : i + 7; }

// 絵柄の一部（f0〜f1 = 横の範囲）の uv。となりの絵がにじまないよう内側へ寄せる
function uvOf(c, dim, f0 = 0, f1 = 1) {
  const o = dim ? 120 : 100, u0 = o + (c[0] + 3 + (c[2] - 6) * f0) / AW, u1 = o + (c[0] + 3 + (c[2] - 6) * f1) / AW, v0 = 1 - (c[1] + c[3] - 3) / AH, v1 = 1 - (c[1] + 3) / AH;
  return [u0, v0, u1, v0, u1, v1, u0, v1];
}
// 光らない箱
export function mbox(mb, fp, y0, y1, col, bottom = true) {
  mb.col = col;
  for (const [nx, nz, d, h] of [[1, 0, fp.hx, fp.hz], [-1, 0, fp.hx, fp.hz], [0, 1, fp.hz, fp.hx], [0, -1, fp.hz, fp.hx]]) {
    const cx = nx * d, cz = nz * d, rx = nz * h, rz = -nx * h;
    mb.face(l2w(fp, cx - rx, y0, cz - rz), l2w(fp, cx + rx, y0, cz + rz), l2w(fp, cx + rx, y1, cz + rz), l2w(fp, cx - rx, y1, cz - rz), nx, 0, nz, MAT);
  }
  const P = (y) => [l2w(fp, -fp.hx, y, -fp.hz), l2w(fp, fp.hx, y, -fp.hz), l2w(fp, fp.hx, y, fp.hz), l2w(fp, -fp.hx, y, fp.hz)];
  let p = P(y1); mb.face(p[0], p[1], p[2], p[3], 0, 1, 0, MAT);
  if (bottom) { p = P(y0); mb.face(p[0], p[1], p[2], p[3], 0, -1, 0, MAT); }
}
// 斜めの鋼材（n-y 平面の中だけ）
function strut(mb, a, b, t, r) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]), w = [d[0] / l, d[1] / l, d[2] / l];
  const s = [r[0], 0, r[1]], q = [w[1] * s[2] - w[2] * s[1], w[2] * s[0] - w[0] * s[2], w[0] * s[1] - w[1] * s[0]];
  for (const [n, m] of [[s, q], [q, s]]) for (const g of [1, -1]) {
    const P = (e, f) => [0, 1, 2].map((k) => e[k] + (n[k] * g + m[k] * f) * t);
    mb.face(P(a, -1), P(a, 1), P(b, 1), P(b, -1), n[0] * g, n[1] * g, n[2] * g, MAT);
  }
}
// 壁に向かう座標: c = 面の中心, n = 正面の向き。t = 横, d = 手前
const frame = (x, z, nx, nz) => ({ x, z, nx, nz, rx: nz, rz: -nx, at: (t, d) => [x + nz * t + nx * d, z - nx * t + nz * d] });
function fbox(mb, F, t, d, ht, hd, y0, y1, col) { const [x, z] = F.at(t, d); mbox(mb, F.nx === 0 ? { x, z, hx: ht, hz: hd, yaw: 0 } : { x, z, hx: hd, hz: ht, yaw: 0 }, y0, y1, col); }
function art(mb, F, t0, t1, d, y0, y1, uv, k = 1, back = false) {
  const a = F.at(back ? t1 : t0, d), b = F.at(back ? t0 : t1, d), s = back ? -1 : 1; mb.col = [k, k, k];
  mb.face([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], F.nx * s, 0, F.nz * s, uv);
}

// 入れる店の看板と重なる飾りの看板は出さない（区画を組む前に setShop、終わったら null）
let shop = null;
export function setShop(s) { shop = s; }
function taken(x, z, nx, nz, half) {
  if (!shop || nx * shop.fx + nz * shop.fz < 0.5) return false;
  const lat = shop.fx ? Math.abs(z - shop.z) : Math.abs(x - shop.x), dep = Math.abs(shop.fx ? x - shop.x : z - shop.z);
  return dep < 10 && lat < half + 4.6;
}

// 横長看板: 箱の表に絵柄。幅が余ったら左右は地の色をのばす
export function fascia(mb, x, z, nx, nz, half, y0, y1, i, { dep = 0.18, dim = false, col = DARK } = {}) {
  if (taken(x, z, nx, nz, half)) return;
  const F = frame(x, z, nx, nz), c = FS(i), h = y1 - y0, w = Math.min(half, h * c[2] / c[3] / 2);
  fbox(mb, F, 0, dep / 2, half + 0.05, dep / 2, y0 - 0.05, y1 + 0.05, col);
  const d = dep + 0.012;
  art(mb, F, -w, w, d, y0, y1, uvOf(c, dim));
  if (half - w > 0.02) { art(mb, F, -half, -w, d, y0, y1, uvOf(c, dim, 0, 0.004)); art(mb, F, w, half, d, y0, y1, uvOf(c, dim, 0.996, 1)); }
}
// 壁から直角に突き出す看板（両面）。w = 幅
function jut(mb, F, t, w, y0, y1, cell, arms) {
  const [x, z] = F.at(t, 0.22 + w / 2), S = frame(x, z, F.rx, F.rz), D = 0.13;
  fbox(mb, S, 0, 0, w / 2 + 0.035, D, y0 - 0.035, y1 + 0.035, ALU);
  art(mb, S, -w / 2, w / 2, D + 0.012, y0, y1, uvOf(cell, false)); art(mb, S, -w / 2, w / 2, -D - 0.012, y0, y1, uvOf(cell, false), 1, true);
  for (let k = 0; k < arms; k++) { const y = y0 + (y1 - y0) * (arms === 1 ? 0.5 : 0.08 + 0.84 * k / (arms - 1)); fbox(mb, F, t, 0.12, 0.05, 0.14, y - 0.05, y + 0.05, STEEL); }
}
export function sleeve(mb, x, z, nx, nz, t, y0, y1, s) {
  if (taken(x + nz * t, z - nx * t, nx, nz, 0)) return;
  const F = frame(x, z, nx, nz), H = y1 - y0;
  if (H < 4.2) { const w = Math.min(1.15, H); if (w > 0.6) jut(mb, F, t, w, y0, y0 + w, SS(Math.floor(h1(s, 1) * N_SS)), 1); return; }
  const w = Math.min(1.4, H / 6), h = w * 6; jut(mb, F, t, w, y0, y0 + h, VS(Math.floor(h1(s, 2) * N_VS)), 4);
}
export function smallSign(mb, x, z, nx, nz, t, y, s, w = 0.95) { if (taken(x + nz * t, z - nx * t, nx, nz, 0)) return; jut(mb, frame(x, z, nx, nz), t, w, y, y + w, SS(Math.floor(h1(s, 3) * N_SS)), 1); }

// 屋上の大看板。x,z = 正面の軒の中心、half = 使える横幅の半分、y = 屋上の高さ
export function billboard(mb, x, z, nx, nz, half, y, h, s) {
  let i = Math.floor(h1(s, 4) * N_BB); if (i === 11) i = Math.floor(h1(s, 12) * N_BB); // 「広告募集中」は少なめ
  const c = BB(i), F = frame(x - nx * 1.6, z - nz * 1.6, nx, nz);
  const w = Math.min(half, h * 1.5); h = w / 1.5;
  const y0 = y + 1.5, y1 = y0 + h, np = Math.max(2, Math.round(w / 2.4) + 1);
  fbox(mb, F, 0, 0, w + 0.14, 0.12, y0 - 0.14, y1 + 0.14, DARK);
  art(mb, F, -w, w, 0.135, y0, y1, uvOf(c, false), 1);
  fbox(mb, F, 0, -0.14, w + 0.02, 0.025, y0, y1, BACK);
  for (let k = 0; k < np; k++) { // 支柱と斜めの控え
    const t = (np === 1 ? 0 : -1 + 2 * k / (np - 1)) * (w - 0.35);
    fbox(mb, F, t, -0.26, 0.09, 0.1, y - 0.1, y1, STEEL);
    const a = F.at(t, -0.3), b = F.at(t, -0.3 - Math.min(2.6, h * 0.55)), r = [F.rx, F.rz];
    strut(mb, [a[0], y0 + h * 0.78, a[1]], [b[0], y, b[1]], 0.06, r); strut(mb, [a[0], y0 + h * 0.3, a[1]], [(a[0] + b[0]) / 2, y0 + h * 0.3 - (y0 + h * 0.3 - y) * 0.35, (a[1] + b[1]) / 2], 0.045, r);
  }
  for (const f of [0.18, 0.82]) fbox(mb, F, 0, -0.2, w, 0.05, y0 + h * f - 0.07, y0 + h * f + 0.07, STEEL);
  // 点検用の足場と手すり
  fbox(mb, F, 0, 0.52, w, 0.34, y0 - 0.4, y0 - 0.33, STEEL);
  fbox(mb, F, 0, 0.84, w, 0.02, y0 - 0.02, y0 + 0.02, STEEL);
  for (let k = 0; k < np; k++) fbox(mb, F, (-1 + 2 * k / (np - 1)) * (w - 0.05), 0.84, 0.02, 0.02, y0 - 0.33, y0, STEEL);
  // 下から照らす照明
  const nl = Math.max(2, Math.round(w / 1.7));
  for (let k = 0; k < nl; k++) {
    const t = (-1 + (2 * k + 1) / nl) * w; fbox(mb, F, t, 0.98, 0.03, 0.18, y0 - 0.33, y0 - 0.28, STEEL); fbox(mb, F, t, 1.16, 0.17, 0.09, y0 - 0.36, y0 - 0.22, DARK);
    const p = F.at(t - 0.13, 1.1), q = F.at(t + 0.13, 1.1), p2 = F.at(t - 0.13, 1.22), q2 = F.at(t + 0.13, 1.22); mb.col = [1, 0.93, 0.78];
    mb.face([p[0], y0 - 0.215, p[1]], [q[0], y0 - 0.215, q[1]], [q2[0], y0 - 0.215, q2[1]], [p2[0], y0 - 0.215, p2[1]], 0, 1, 0, GLOW);
  }
}
// 立て看板（A 型、両面）
function aboard(mb, x, z, yaw, s, cell = AB(Math.floor(h1(s, 5) * N_AB))) {
  const y = smoothHeightAt(x, z) + CURB, f = { x, z, yaw }, w = 0.3, h = 0.92, b = 0.24, uv = uvOf(cell, true), P = (a, c, d) => l2w(f, a, y + c, d);
  const c = Math.cos(yaw), q = Math.sin(yaw), nl = Math.hypot(h, b);
  for (const g of [1, -1]) {
    mb.col = [1, 1, 1]; mb.face(P(-w * g, 0.05, b * g), P(w * g, 0.05, b * g), P(w * g, h, 0.02 * g), P(-w * g, h, 0.02 * g), q * g * h / nl, b / nl, c * g * h / nl, uv);
    mb.col = [0.2, 0.13, 0.08]; mb.triFace(P(w * g, 0, b), P(w * g, 0, -b), P(w * g, h, 0), c * g, 0, -q * g, MAT);
  }
}
// 1 階の店の並び: 道に面した側だけ、間口 7m くらいごとに看板・突き出し・立て看板
export function shopfronts(B, fp, y0, y1, ir, s, rate = 0.75) {
  const mb = B.neon;
  [[1, 0, fp.x + fp.hx, ir.x1], [-1, 0, fp.x - fp.hx, ir.x0], [0, 1, fp.z + fp.hz, ir.z1], [0, -1, fp.z - fp.hz, ir.z0]].forEach(([nx, nz, a, e], q) => {
    if (Math.abs(a - e) > 3.2) return;
    const L = nx ? fp.hz : fp.hx, n = Math.max(1, Math.round(L * 2 / 7.5)), F = frame(nx ? a : fp.x, nz ? a : fp.z, nx, nz), sg = L / n; let pv = -1;
    for (let k = 0; k < n; k++) {
      const v = s + q * 7.7 + k * 1.37, t = -L + sg * (2 * k + 1); if (h1(v, 6) > rate && pv !== 27) continue;
      const [x, z] = F.at(t, 0); const i = pv === 27 ? 28 : shopSign(h1(v, 7)); pv = i; // 「元祖 ラーメン本家」の隣は必ず「本家 ラーメン元祖」
      fascia(mb, x, z, nx, nz, sg - 0.25, y0, y1, i, { dep: 0.14 });
      if (h1(v, 8) < 0.3) smallSign(mb, F.x, F.z, nx, nz, t + sg - 0.5, y1 + 0.15, v);
      if (h1(v, 9) < 0.32) { const p = F.at(t + (h1(v, 10) - 0.5) * sg, 0.55); if (!taken(p[0], p[1], nx, nz, 0)) aboard(mb, p[0], p[1], Math.atan2(nx, nz) + 1.2 * (h1(v, 11) < 0.5 ? 1 : -1), v); }
    }
  });
}
// 入れる店の看板。壁があれば入口の真上に大きな看板と突き出し、なければ（車の店はいつも）歩道のきわに柱の看板。b = 区画
export function shopSigns(B, s, b, makeStatic) {
  const mb = B.neon, i = SHOP[s.kind]; if (i === undefined) return;
  const y = smoothHeightAt(s.x, s.z) + CURB, fx = s.fx, fz = s.fz, o = shop; shop = null;
  const lat = fx ? s.z : s.x, sg = fx ? fx : fz, edge = fx ? (fx > 0 ? b.x1 : b.x0) : (fz > 0 ? b.z1 : b.z0), at0 = edge - sg * (b.sw - 0.7); // 入口の目印がある歩道の奥
  // 入口の正面にある壁
  let best = null;
  for (const w of B.statics) {
    if (!w.building || w.deco || w.maxY < y + 5.75 || w.minY > y + 3) continue;
    const face = fx ? (fx > 0 ? w.maxX : w.minX) : (fz > 0 ? w.maxZ : w.minZ), d = (at0 - face) * sg, lo = fx ? w.minZ : w.minX, hi = fx ? w.maxZ : w.maxX;
    if (d < -0.6 || d > 6 || Math.min(hi, lat + 3) - Math.max(lo, lat - 3) < 2.6 || hi - lo < 4.6) continue;
    if (!best || d < best.d) best = { d, face, lo, hi };
  }
  if (best) {
    const hw = Math.min(3.2, (best.hi - best.lo) / 2 - 0.15), c = Math.max(best.lo + hw + 0.1, Math.min(best.hi - hw - 0.1, lat)), h = hw * 2 / SF_R, y0 = y + 3.55;
    const F = fx ? frame(best.face, c, fx, 0) : frame(c, best.face, 0, fz);
    fbox(mb, F, 0, 0.2, hw + 0.07, 0.2, y0 - 0.07, y0 + h + 0.07, DARK); art(mb, F, -hw, hw, 0.412, y0, y0 + h, uvOf(SF(i), false));
    for (const t of [-0.6, 0, 0.6]) { fbox(mb, F, t * hw, 0.62, 0.02, 0.22, y0 + h + 0.18, y0 + h + 0.22, STEEL); fbox(mb, F, t * hw, 0.84, 0.2, 0.07, y0 + h + 0.12, y0 + h + 0.24, DARK); } // 上から照らす照明
    const e = F.rx * (fx ? 0 : 1) + F.rz * (fx ? 1 : 0), room = e > 0 ? best.hi - c - hw : c - hw - best.lo; // 突き出しは壁の残りがある側
    const t = room > 0.5 ? hw + 0.3 : -hw - 0.3; if (room > 0.5 || (e > 0 ? c - hw - best.lo : best.hi - c - hw) > 0.5) jut(mb, F, t, 1.35, y0 + 0.35, y0 + 1.7, SQ(i), 2);
    const p = F.at(hw * 0.8, Math.max(0.6, best.d - 0.3)); aboard(mb, p[0], p[1], Math.atan2(fx, fz) + 0.5, 0, SA(i));
  }
  if (!best || s.car || s.kind === 'dealer') {
    // 走る車から見えるよう、道の向きに両面
    const inset = best ? b.sw - 1.45 : b.sw - 0.3, l = lat + 5.2, q = edge - sg * inset, x = fx ? q : l, z = fx ? l : q, g = smoothHeightAt(x, z) + CURB;
    const S = fx ? frame(x, z, 0, 1) : frame(x, z, 1, 0), w = 1.25, hf = w * 2 / SF_R, a = g + 3.3;
    fbox(mb, S, 0, 0, 0.13, 0.13, g - 0.2, a, STEEL); fbox(mb, S, 0, 0, w + 0.07, 0.17, a - 0.07, a + hf + 0.1 + w * 2 + 0.07, DARK);
    for (const k of [false, true]) { const d = k ? -0.182 : 0.182; art(mb, S, -w, w, d, a, a + hf, uvOf(SF(i), false), 1, k); art(mb, S, -w, w, d, a + hf + 0.1, a + hf + 0.1 + w * 2, uvOf(SQ(i), false), 1, k); }
    B.statics.push(makeStatic(x, g + 1.6, z, 0.16, 1.8, 0.16, 0, { friction: 0.3 }));
  }
  shop = o;
}
// 給油所の柱看板（社名と値段）・駐車場の P
export function gasPole(mb, x, z, nx, nz, y0) {
  const F = frame(x, z, nx, nz), w = 1.6;
  fbox(mb, F, 0, 0, w + 0.06, 0.2, y0 - 0.06, y0 + 2.42, DARK);
  for (const g of [false, true]) { const d = g ? -0.212 : 0.212; art(mb, F, -w, w, d, y0, y0 + 1.6, uvOf(PRICE, false), 1, g); art(mb, F, -w, w, d, y0 + 1.68, y0 + 2.36, uvOf(FS(FSI.gas), false, 0.06, 0.94), 1, g); }
}
export function parkSign(mb, x, z, nx, nz, y0, y1) { const F = frame(x, z, nx, nz), w = (y1 - y0) / 2; fbox(mb, F, 0, 0.08, w + 0.05, 0.08, y0 - 0.05, y1 + 0.05, DARK); art(mb, F, -w, w, 0.175, y0, y1, uvOf(SS(PARK), false)); }
// 歩道橋の横断幕がわりの標示板
export function roadBoard(mb, x, z, nx, nz, half, y0, y1) { fascia(mb, x, z, nx, nz, half, y0, y1, FSI.road, { dep: 0.05, dim: true, col: ALU }); }

let shared = null; // 街と地下鉄で 1 枚を使い回す
export function signTexture() {
  if (shared) return shared;
  const t = shared = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter;
  const cv = document.createElement('canvas'); cv.width = cv.height = 4; const g = cv.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 4, 4); t.image = cv; t.needsUpdate = true;
  const im = new Image();
  im.onload = () => {
    let src = im;
    if (globalThis.JG_LOWTEX || matchMedia('(pointer: coarse)').matches) { src = document.createElement('canvas'); src.width = AW / 2; src.height = AH / 2; const c = src.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(im, 0, 0, AW / 2, AH / 2); } // スマホと、低い画質の PC は半分（メモリ 85MB → 21MB）の大きさ
    t.dispose(); t.image = src; t.needsUpdate = true; // 大きさが変わるので作り直す
  };
  im.src = new URL('./assets/signs.webp?v=2', import.meta.url).href;
  return t;
}
