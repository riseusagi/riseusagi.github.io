// 高架の高速道路（環状線と放射 5 本）の線形。world.js から読むので、ここからは何も読みこまない（three.js も使わない）。
// 形のデータは hwydata.js（tools/hwy/gen.mjs が地形から計算）。見た目と当たり箱は hwybuild.js、走る車は traffic.js
import { HWY_DATA } from './hwydata.js';
export const HWY_W = 8.3, RAMP_W = 6.4, RAMP_O = HWY_W + 0.2, FLARE = 16;
const C = 50, G = 100, MERGE = 7; // MERGE: 坂の上の端で本線と同じ高さの区間（点 7 つ = 70m）
export const HWY = HWY_DATA.map((d) => {
  const a = d.p.slice(); for (let i = 3; i < a.length; i++) a[i] += a[i - 3];
  const n = a.length / 3, X = new Float64Array(n), Z = new Float64Array(n), Y = new Float64Array(n);
  for (let i = 0; i < n; i++) { X[i] = a[i * 3] / 10; Z[i] = a[i * 3 + 1] / 10; Y[i] = a[i * 3 + 2] / 100; }
  return { name: d.n, closed: !!d.c, j: d.j, sd: d.sd, n, segs: d.c ? n : n - 1, X, Z, Y, cuts: d.k, open: [],
    ramps: d.r.map(([sd, top, bot, yb, e, fl]) => ({ sd, top, bot, yb, e, fl, dir: Math.sign(top - bot), len: Math.abs(top - bot) })) };
});
const RING = HWY[0];
for (const P of HWY) if (P.j >= 0) RING.open.push({ f: P.j, sd: P.sd }); // 環状線の壁をあける所
const wrap = (P, i) => (P.closed ? ((i % P.n) + P.n) % P.n : i < 0 ? 0 : i > P.n - 1 ? P.n - 1 : i);
const dF = (P, f, g) => { let d = f - g; if (P.closed) { if (d > P.n / 2) d -= P.n; else if (d < -P.n / 2) d += P.n; } return d; };
// f（点の番号、小数）の所の中心・向き・高さ。右は (-tz, tx)
export function hwyAt(P, f, o = {}) {
  if (P.closed) f = ((f % P.n) + P.n) % P.n; else f = Math.max(0, Math.min(P.n - 1.0001, f));
  const i = Math.floor(f), t = f - i, j = wrap(P, i + 1), a = nodeDir(P, i, _a), b = nodeDir(P, j, _b);
  o.x = P.X[i] + (P.X[j] - P.X[i]) * t; o.z = P.Z[i] + (P.Z[j] - P.Z[i]) * t; o.y = P.Y[i] + (P.Y[j] - P.Y[i]) * t;
  const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, l = Math.hypot(x, z); o.tx = x / l; o.tz = z / l; o.f = f; return o;
}
const _a = [0, 0], _b = [0, 0];
function nodeDir(P, i, o) { const a = wrap(P, i - 1), b = wrap(P, i + 1), x = P.X[b] - P.X[a], z = P.Z[b] - P.Z[a], l = Math.hypot(x, z) || 1; o[0] = x / l; o[1] = z / l; return o; }
// 本線の半分の幅。放射線の付け根は環状線へ向けてラッパ形に広がる
export function hwyHalf(P, f) { if (P.closed || f > 3) return HWY_W; const u = 1 - f / 3; return HWY_W + FLARE * u * u; }
// 側壁をあけるか（合流の口・坂の付け根・終点）。side: +1 右 −1 左、0 は中央分離帯
export function hwyOpen(P, f, side) {
  for (const q of P.open) if ((side === 0 || side === q.sd) && Math.abs(dF(P, f, q.f)) < (HWY_W + FLARE - 0.3) / 10) return true;
  if (!P.closed) { if (side === 0 && (f < 3 || f > P.n - 3)) return true; if (f > P.n - 1.6) return true; }
  if (side) for (const r of P.ramps) if (r.sd === side) { const u = -dF(P, f, r.top) * r.dir; if (u > 0.5 && u < MERGE - 0.5) return true; }
  return false;
}
// 坂の高さ（f の所）。なければ null。u = 下の端からの長さ
export function rampY(P, r, f, pad = 0) {
  const u = dF(P, f, r.bot) * r.dir, L = r.len - MERGE;
  if (u < -pad || u > r.len + pad) return null;
  if (u <= r.fl) return r.yb;
  hwyAt(P, f, _r); const y = _r.y; if (u >= L) return y;
  const R = 0.2, k = 1 - R / 2, t = Math.max(0, (u - r.fl) / (L - r.fl)), e = t < 1 - R ? t / k : 1 - (1 - t) * (1 - t) / (2 * R * k);
  if (r.D === undefined) { hwyAt(P, r.bot + r.fl * r.dir, _r); r.D = _r.y - r.yb; }
  return y - r.D * (1 - e);
}
const _r = {};
// 坂の外側のふち（上の端で本線へ細くなる）
export function rampOut(P, r, f) { const u = r.len - dF(P, f, r.bot) * r.dir; return RAMP_O + RAMP_W * Math.max(0, Math.min(1, u / 3)); }

// ---------------------------------------------------------------- さがす
const key = (i, j) => (i + 5000) * 10007 + j + 5000;
const cells = new Map(), cutCells = new Map(), chunkSegs = new Map(), touch = new Set();
HWY.forEach((P, p) => {
  for (let i = 0; i < P.segs; i++) {
    const j = wrap(P, i + 1), x = (P.X[i] + P.X[j]) / 2, z = (P.Z[i] + P.Z[j]) / 2, r = 32, add = (M, c, m) => { for (let a = Math.floor((x - m) / c); a <= Math.floor((x + m) / c); a++) for (let b = Math.floor((z - m) / c); b <= Math.floor((z + m) / c); b++) M(a, b); };
    const id = p * 100000 + i;
    add((a, b) => { const k = key(a, b); let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(id); }, C, r);
    const ck = key(Math.floor(x / G), Math.floor(z / G)); let l = chunkSegs.get(ck); if (!l) chunkSegs.set(ck, l = []); l.push(id);
    add((a, b) => touch.add(key(a, b)), G, 18);
    for (let q = 0; q < P.cuts.length; q += 2) if (i >= P.cuts[q] - 4 && i <= P.cuts[q + 1] + 4) { add((a, b) => { const k = key(a, b); let l = cutCells.get(k); if (!l) cutCells.set(k, l = []); l.push(id); }, C, 62); break; }
  }
});
export const hwyChunkSegs = (cx, cz) => chunkSegs.get(key(cx, cz)) || null;
export const hwyTouches = (cx, cz) => touch.has(key(cx, cz));
export const hwyFar = (x, z) => !cells.has(key(Math.floor(x / C), Math.floor(z / C)));
// (x, z) が乗る面ごとに cb(P, f, o 右への距離, 高さ, 坂 or null)
function each(x, z, m, cb) {
  const L = cells.get(key(Math.floor(x / C), Math.floor(z / C))); if (!L) return;
  for (let q = 0; q < L.length; q++) {
    const P = HWY[Math.floor(L[q] / 100000)], i = L[q] % 100000, j = wrap(P, i + 1), ex = P.X[j] - P.X[i], ez = P.Z[j] - P.Z[i], l2 = ex * ex + ez * ez, dx = x - P.X[i], dz = z - P.Z[i];
    const t = (dx * ex + dz * ez) / l2; if (t < -0.25 || t > 1.25) continue;
    const o = (dz * ex - dx * ez) / Math.sqrt(l2), ao = Math.abs(o); if (ao > HWY_W + FLARE + m) continue;
    // 折れ目のすき間・重なり: 面のある方の区間だけ（曲がりの外側のくさびは少しだけのばす）
    const tol = 0.02 + ao * 0.006; if (t < -tol || t > 1 + tol) continue;
    const f = i + Math.max(0, Math.min(1, t)), y = P.Y[i] + (P.Y[j] - P.Y[i]) * Math.max(0, Math.min(1, t));
    if (ao < hwyHalf(P, f) + m) cb(P, f, o, y, null, (P.Y[j] - P.Y[i]) / Math.sqrt(l2), ex, ez, l2);
    if (P.ramps.length && ao > RAMP_O - 0.3 - m && ao < RAMP_O + RAMP_W + m) for (const r of P.ramps) {
      if (r.sd * o < 0) continue; const ry = rampY(P, r, f, m / 10); if (ry === null) continue;
      if (ao < rampOut(P, r, f) + m) { const r2 = rampY(P, r, f + 0.05, 1); cb(P, f, o, ry, r, r2 === null ? 0 : (r2 - ry) / 0.5, ex, ez, l2); }
    }
  }
}
// 足もと・タイヤの下の床。y がその床より 1.6m 以上低ければ下を通っているとみなす
const S = { h: 0, P: null, f: 0, o: 0, ramp: null, nx: 0, ny: 1, nz: 0 };
let _y = 0, _hit = false;
const surfCb = (P, f, o, y, r, sl, ex, ez, l2) => { if (_y < y - 1.6 || (_hit && y <= S.h)) return; _hit = true; S.h = y; S.P = P; S.f = f; S.o = o; S.ramp = r; const k = sl / Math.sqrt(l2), il = 1 / Math.sqrt(1 + sl * sl); S.nx = -ex * k * il; S.ny = il; S.nz = -ez * k * il; };
export function hwySurf(x, z, y) { _y = y; _hit = false; each(x, z, 0, surfCb); return _hit ? S : null; }
// 高速・坂の真上か真下か（m だけ広げて）。電柱・街灯・木・歩道橋・建物を置かない所
export function hwyNear(x, z, m = 0) { let r = false; each(x, z, m, () => { r = true; }); return r; }
// 地面を削る（切り通し・坂の下の端）。区間までの距離で斜面にするので、端でも段差にならない
const CUT_R = 42;
export function hwyCut(x, z, h) {
  const L = cutCells.get(key(Math.floor(x / C), Math.floor(z / C))); if (!L) return h;
  for (let q = 0; q < L.length; q++) {
    const P = HWY[Math.floor(L[q] / 100000)], i = L[q] % 100000, j = wrap(P, i + 1), ex = P.X[j] - P.X[i], ez = P.Z[j] - P.Z[i], l2 = ex * ex + ez * ez, l = Math.sqrt(l2), dx = x - P.X[i], dz = z - P.Z[i];
    const tr = (dx * ex + dz * ez) / l2, t = tr < 0 ? 0 : tr > 1 ? 1 : tr, al = Math.abs(tr - t) * l, o = (dz * ex - dx * ez) / l, ao = Math.abs(o); if (ao > HWY_W + CUT_R || al > CUT_R) continue;
    const f = i + t, y = P.Y[i] + (P.Y[j] - P.Y[i]) * t, lim = y - 0.32 + Math.max(0, Math.hypot(Math.max(0, ao - hwyHalf(P, f)), al) - 1.2) * 1.15; if (lim < h) h = lim;
    for (const r of P.ramps) {
      if (r.sd * o < 0) continue; const u = dF(P, f, r.bot) * r.dir; if (u < -1 || u > r.len + 1) continue;
      const ry = rampY(P, r, f, 1.01); if (ry === null) continue; const g = al + Math.max(0, -u, u - r.len) * 10;
      const lr = ry - 0.32 + Math.max(0, Math.hypot(Math.max(0, ao - RAMP_O - RAMP_W, RAMP_O - ao), g) - 1.2) * 1.15; if (lr < h) h = lr;
    }
  }
  return h;
}
export const hwyCutCell = (cx, cz) => { for (const a of [0, 1]) for (const b of [0, 1]) if (cutCells.has(key(cx * 2 + a, cz * 2 + b))) return true; return false; };
// 街区の中で、高速にかからないいちばん広い四角。狭ければ null
export function hwyFreeRect(ir, m = 5) {
  const n = 24, w = (ir.x1 - ir.x0) / n, d = (ir.z1 - ir.z0) / n, H = new Array(n).fill(0); let best = null, A = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) H[i] = hwyNear(ir.x0 + (i + 0.5) * w, ir.z0 + (j + 0.5) * d, m) ? 0 : H[i] + 1;
    for (let i = 0; i < n; i++) { let lo = 1e9; for (let k = i; k < n && H[k]; k++) { lo = Math.min(lo, H[k]); const W = (k - i + 1) * w, D = lo * d; if (Math.min(W, D) >= 22 && W * D > A) { A = W * D; best = { x0: ir.x0 + i * w, x1: ir.x0 + (k + 1) * w, z0: ir.z0 + (j + 1 - lo) * d, z1: ir.z0 + (j + 1) * d }; } } }
  }
  return best;
}
// 車線の点。dir +1: 番号の増える向き（右側通行）。lane 0 が内側
export function hwyLane(P, f, dir, lane, o = {}) { hwyAt(P, f, o); const q = dir * (0.6 + 3.5 * (lane + 0.5)); o.x -= o.tz * q; o.z += o.tx * q; o.dx = o.tx * dir; o.dz = o.tz * dir; return o; }
// (x, z) から r0〜r1 の所にある本線の点をてきとうに 1 つ
export function hwyPick(x, z, r0, r1) {
  const n = Math.ceil(r1 / G), cx = Math.floor(x / G), cz = Math.floor(z / G), L = [];
  for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) { const l = hwyChunkSegs(cx + a, cz + b); if (l) for (const id of l) { const P = HWY[Math.floor(id / 100000)], i = id % 100000, d = Math.hypot(P.X[i] - x, P.Z[i] - z); if (d > r0 && d < r1) L.push(id); } }
  if (!L.length) return null; const id = L[Math.floor(Math.random() * L.length)]; return { P: HWY[Math.floor(id / 100000)], f: id % 100000 + Math.random(), n: L.length };
}
export const hwyName = (P) => (P.closed ? '環状高速道路' : P.name + '高速道路');
// 高速の上どうしの道すじ（パトカーの追跡）。a, b は {x, y, z}。どちらかが高速の上でなければ null
export function hwyRoute(a, b) {
  const s = hwySurf(a.x, a.z, a.y + 0.6); if (!s) return null; const A = { P: s.P, f: s.f };
  const t = hwySurf(b.x, b.z, b.y + 0.6); if (!t) return null; const B = { P: t.P, f: t.f };
  const out = [], leg = (P, f, g) => { let d = dF(P, g, f); const dir = d >= 0 ? 1 : -1, n = Math.min(60, Math.floor(Math.abs(d))); for (let k = 1; k <= n; k++) { const q = hwyLane(P, f + k * dir, dir, 0, {}); out.push({ x: q.x, z: q.z }); } };
  if (A.P === B.P) leg(A.P, A.f, B.f);
  else { let f = A.f; if (!A.P.closed) { leg(A.P, f, 2); f = A.P.j; } if (B.P.closed) leg(B.P, f, B.f); else { leg(RING, f, B.P.j); leg(B.P, 2, B.f); } }
  out.push({ x: b.x, z: b.z }); return out;
}
