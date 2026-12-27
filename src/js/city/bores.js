// 高架線が山で道からはなれて、トンネル・切り通しを通る所。線の曲げ方・トンネルの範囲・地面の削り方を決める（見た目は elevated.js）
// 山の中では道の上をはずれて斜面へ入り（bend）、レールより 8.5m 以上高い地面が続く所がトンネル（bore）になる
import { G, lineOffset, wildness, smoothHeightAt, terrainCuts, floorHooks, groundHooks, SURF } from './world.js';
import { smooth } from './noise.js';

const RAMP = 480, COVER = 8.5, MINLEN = 50, HW = 5.2;
export const BLOCK = [-2.7, 3.2]; // 坑門（入口のコンクリート）が、トンネルの端から外・中へのびる長さ
let RY = null; // rail.js の railY
const lines = [];

// 道の中心からのずれ（線の i*G から測った横の位置）。曲がりのない所は道のまま
export function railShift(L, s) {
  const off = lineOffset(L.a, L.i, s);
  if (L.bend) for (const b of L.bend) if (s > b.a && s < b.d) { const w = smooth(b.a, b.b, s) * smooth(b.d, b.c, s); return off + (b.D - off) * w; }
  return off;
}
export function bendAt(L, s) { return !!(L.bend && L.bend.some((b) => s > b.a && s < b.d)); }

// 曲げる所を選ぶ: 山が続く区間ごとに、いちばん長いトンネルになる横の位置を探す
export function planBends(L) {
  L.bend = []; L.bores = [];
  if (!L.elev || !L.ok) return;
  const free = (a, b) => a > L.s0 + 20 && b < L.s1 - 20 && !L.st.some((S) => S.s > a - 70 && S.s < b + 70), cand = [];
  const P = (s, c) => (L.a === 1 ? [s, L.i * G + c] : [L.i * G + c, s]);
  for (const D of [-150, -120, 120, 150]) {
    let r = null; const done = () => { if (r && r[1] - r[0] >= 80) cand.push({ D, r0: r[0], r1: r[1] }); r = null; };
    for (let s = Math.ceil(L.s0 / 20) * 20; s < L.s1; s += 20) {
      const [x, z] = P(s, D);
      if (wildness(x, z) > 0.15 && smoothHeightAt(x, z, true) - L.roadY(s) > 20) { if (!r || r[1] - r[0] > 420) { done(); r = [s, s]; } r[1] = s; } else done();
    }
    done();
  }
  cand.sort((p, q) => (q.r1 - q.r0) - (p.r1 - p.r0) || p.r0 - q.r0);
  for (const c of cand) {
    const b = { a: c.r0 - 40 - RAMP, b: c.r0 - 40, c: c.r1 + 40, d: c.r1 + 40 + RAMP, D: c.D };
    if (!free(b.a, b.d) || L.bend.some((q) => b.a < q.d + 60 && b.d > q.a - 60)) continue;
    L.bend.push(b);
  }
  L.bend.sort((p, q) => p.a - q.a);
}
// 曲げたあとの線の上で、トンネルになる範囲を決める
export function planBores(L, railY, frame) {
  RY = railY;
  for (const b of L.bend) {
    let r = null; const done = () => { if (r && r[1] - r[0] >= MINLEN) L.bores.push(r); r = null; };
    for (let s = Math.ceil(b.a / 5) * 5; s < b.d; s += 5) {
      const f = frame(L, s, {}), y = railY(L, s) + COVER;
      if ([-7.5, 0, 7.5].every((o) => smoothHeightAt(f.x + f.rx * o, f.z + f.rz * o, true) > y)) { r ||= [s, s]; r[1] = s; } else done();
    }
    done();
  }
  if (L.bend.length) lines.push(L);
}
export function boreAt(L, s, m = 0) { if (L.bores) for (const r of L.bores) if (s > r[0] - m && s < r[1] + m) return r; return null; }

// 世界の点 → 線の上の位置 { L, s, o }。曲がっている区間で横 r m 以内だけ
const Q = { L: null, s: 0, o: 0 };
function locate(x, z, r) {
  for (const L of lines) {
    const p = L.a === 1 ? x : z, c = (L.a === 1 ? z : x) - L.i * G;
    if (c > 420 || c < -420) continue;
    if (!L.bend.some((b) => p > b.a - 40 && p < b.d + 40)) continue;
    const d = c - railShift(L, p); if (d > r * 1.3 || d < -r * 1.3) continue;
    const sl = (railShift(L, p + 0.75) - railShift(L, p - 0.75)) / 1.5, q = 1 / (1 + sl * sl);
    Q.L = L; Q.s = p + d * sl * q; Q.o = d * Math.sqrt(q);
    return Q.o < r && Q.o > -r ? Q : null;
  }
  return null;
}
// トンネルの中か（車・人・カメラ用）
export function inBore(x, z, y, m = 0) {
  if (!lines.length) return null;
  const q = locate(x, z, HW + 0.4); if (!q) return null;
  const r = boreAt(q.L, q.s, -BLOCK[0] + m); if (!r) return null;
  const ry = RY(q.L, q.s); return y > ry - 2.2 && y < ry + 8 ? { L: q.L, s: q.s, o: q.o, y: ry, r } : null;
}
// 線路ぎわ（木・岩・家を置かない所）
export function railClear(x, z, m = 8) { if (!lines.length) return false; const q = locate(x, z, m); return !!q && !boreAt(q.L, q.s, -8); }
// 地面の四角がトンネルの口をふさぐか（切り通しの底と、トンネルの上の地面をつなぐ急な面）
export function boreHole(x0, z0, x1, z1) {
  if (!lines.length) return false;
  let i = 0, n = 0, near = false;
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) { const q = locate(x, z, 12); if (!q) return false; n++; if (boreAt(q.L, q.s)) i++; if (Math.abs(q.o) < HW + 0.2) near = true; }
  return near && i > 0 && i < n;
}
// 地面を削る: 線路のまわりは切り通し（外側 45°）、坑門の上は平らに
terrainCuts.push((x, z, h) => {
  if (!lines.length) return h;
  const q = locate(x, z, 60); if (!q) return h;
  const L = q.L, o = Math.abs(q.o), ry = RY(L, q.s); if (h < ry - 0.4) return h;
  const r = boreAt(L, q.s);
  if (!r) return Math.min(h, ry - 0.35 + Math.max(0, o - 5.6));
  const e = Math.min(q.s - r[0], r[1] - q.s); return e < 30 ? Math.min(h, ry + 8.8 + Math.max(0, e - 3) * 1.3 + Math.max(0, o - 9)) : h;
});
floorHooks.push((x, z, y) => { const b = inBore(x, z, y); return b ? b.y - 0.2 : null; });
const GB = { h: 0, surf: SURF.CONCRETE, onRoad: false, roadM: 99, u: 0, wild: 0, nx: 0, ny: 1, nz: 0 };
groundHooks.push((x, z, y) => { if (y === undefined) return null; const b = inBore(x, z, y); if (!b) return null; GB.h = b.y - 0.2; return GB; });

