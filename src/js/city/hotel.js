// リゾートホテルの 1 階（ガラスのロビー・車寄せの屋根）と、プールサイド（丸いパラソル・寝いす・ヤシの木・水の中の明かり）
// 形は区画のメッシュ（walk / bld / neon）にまとめて足すだけなので、描く回数は増えない
import { l2w, n2w, boxPart } from './chunks.js';
import { TILE } from './textures.js';
import { smoothHeightAt, CURB } from './world.js';

const TAU = Math.PI * 2, WHITE = [1, 1, 1];
const gy = (x, z) => smoothHeightAt(x, z) + CURB;
const CLOTH = [[0.95, 0.3, 0.27], [0.16, 0.45, 0.8], [0.98, 0.78, 0.25], [0.2, 0.62, 0.55]];

// ホテルの 1 階。fp: 建物、fx/fz: 正面（道の側）の向き、len: 正面の長さ
export function hotelBase(cm, B, fp, yb, fx, fz, len, seed, { cbox, slab }) {
  const X = fx === 0, half = len / 2, dep = 7, w = B.walk, N = B.neon;
  // t: 正面に沿う位置、d: 建物の中心から正面へ
  const box = (t, d, ht, hd) => X ? { x: fp.x + t, z: fp.z + fz * d, hx: ht, hz: hd, yaw: 0 } : { x: fp.x + fx * d, z: fp.z + t, hx: hd, hz: ht, yaw: 0 };
  const FR = [0.2, 0.2, 0.21], ST = [0.86, 0.8, 0.7], WH = [0.97, 0.96, 0.93], WARM = [1.0, 0.72, 0.42];
  boxPart(B.bld, fp, yb, yb + 4.6, TILE.GLASS, null, yb + 0.6, seed, [0.9, 1, 1]);
  for (const s of [1, -1]) { // 表と裏
    for (const e of [1, -1]) cbox(w, box(e * (half - 1.5), s * (dep + 0.09), 1.5, 0.12), yb, yb + 4.6, ST); // 石張りの端
    slab(w, box(0, s * (dep + 0.2), half + 0.1, 0.25), yb + 4.3, yb + 4.75, WH);
    cbox(w, box(0, s * (dep + 0.06), half - 3, 0.08), yb, yb + 0.75, [0.5, 0.48, 0.45]);
    const n = Math.max(2, Math.round((half * 2 - 6) / 3.2));
    for (let k = 0; k <= n; k++) { const t = -half + 3 + (half * 2 - 6) * k / n; if (Math.abs(t) > 2.9) cbox(w, box(t, s * (dep + 0.07), 0.06, 0.1), yb + 0.75, yb + 4.3, FR); }
    // 玄関: 明るいロビーが見える自動ドア
    const y0 = Math.max(yb, gy(box(0, s * (dep + 0.4), 0, 0).x, box(0, s * (dep + 0.4), 0, 0).z)) + 0.02;
    cbox(N, box(0, s * (dep + 0.08), 2.7, 0.06), y0, y0 + 2.75, [0.62, 0.45, 0.28]);
    for (const t of [-2.75, -1.35, 0, 1.35, 2.75]) cbox(w, box(t, s * (dep + 0.12), t === 0 ? 0.035 : 0.05, 0.08), y0, y0 + 2.8, FR);
    cbox(w, box(0, s * (dep + 0.12), 2.8, 0.09), y0 + 2.75, y0 + 2.95, FR);
    for (const t of [-0.16, 0.16]) cbox(w, box(t, s * (dep + 0.22), 0.02, 0.03), y0 + 0.8, y0 + 1.7, [0.9, 0.9, 0.92]);
  }
  // 車寄せの屋根と柱、足もとのマット
  const cp = box(0, dep + 2.35, 6, 2.1);
  slab(w, cp, yb + 3.75, yb + 4.15, WH); cm.deco(B, cp, yb + 3.75, yb + 4.15);
  cbox(N, box(0, dep + 4.47, 6.02, 0.03), yb + 3.86, yb + 3.96, WARM);
  for (const t of [-5.4, 5.4]) {
    const c = box(t, dep + 3.9, 0.28, 0.28), g = gy(c.x, c.z) - 0.1;
    cbox(w, c, g, yb + 3.76, ST); cbox(w, box(t, dep + 3.9, 0.36, 0.36), g, g + 0.55, [0.45, 0.42, 0.38]); cm.deco(B, c, g, yb + 3.75);
  }
  for (const t of [-3.6, 0, 3.6]) { const l = box(t, dep + 2.35, 0.22, 0.22); slab(N, l, yb + 3.71, yb + 3.745, WARM); }
  const mt = box(0, dep + 1.5, 1.7, 1.1), my = gy(mt.x, mt.z); cbox(w, mt, my - 0.05, my + 0.035, [0.35, 0.1, 0.1]);
  // 植えこみ
  for (const s of [1, -1]) for (const e of [1, -1]) {
    const L = Math.min(5, half / 2 - 2.6); if (L < 1.2) continue;
    const c = box(e * (6.6 + L), s * (dep + (s > 0 ? 1.1 : 2.6)), L, 0.55), g = gy(c.x, c.z);
    cbox(w, c, g - 0.2, g + 0.45, ST); cm.deco(B, c, g - 0.2, g + 0.45);
    for (let k = 0, m = Math.round(L * 1.4); k < m; k++) { const t = -L + 0.5 + (2 * L - 1) * k / Math.max(1, m - 1), q = X ? [c.x + t, c.z] : [c.x, c.z + t]; B.trees.bush.push({ x: q[0], y: g + 0.35, z: q[1], s: 0.62, yaw: k * 1.7, r: 0.85, g: 1, b: 0.85 }); }
  }
}

// ヤシの木: ゆるく曲がった幹と、垂れる葉
export function palm(cm, B, x, z, h, R, makeStatic) {
  const w = B.walk, y = gy(x, z), a0 = R() * TAU, bend = 0.5 + R() * 0.9, V = (t) => [x + Math.cos(a0) * bend * t * t, y - 0.15 + (h + 0.15) * t, z + Math.sin(a0) * bend * t * t];
  const n = 6, S = 6; w.col = [0.55, 0.45, 0.33];
  for (let k = 0; k < S; k++) {
    const p = V(k / S), q = V((k + 1) / S), r0 = 0.2 - 0.09 * k / S + (k ? 0 : 0.06), r1 = 0.2 - 0.09 * (k + 1) / S;
    for (let i = 0; i < n; i++) {
      const c0 = Math.cos(i / n * TAU), s0 = Math.sin(i / n * TAU), c1 = Math.cos((i + 1) / n * TAU), s1 = Math.sin((i + 1) / n * TAU);
      w.face([p[0] + c0 * r0, p[1], p[2] + s0 * r0], [p[0] + c1 * r0, p[1], p[2] + s1 * r0], [q[0] + c1 * r1, q[1], q[2] + s1 * r1], [q[0] + c0 * r1, q[1], q[2] + s0 * r1], (c0 + c1) / 2, 0, (s0 + s1) / 2, [0, k * 0.4, 0.3, k * 0.4, 0.3, k * 0.4 + 0.4, 0, k * 0.4 + 0.4]);
    }
  }
  const T = V(1), NF = 16;
  for (let f = 0; f < NF; f++) {
    const a = f / NF * TAU + R() * 0.35, L = 2.2 + R() * 0.7, up = 0.25 + R() * 0.75, c = Math.cos(a), s = Math.sin(a), g = 0.8 + R() * 0.4;
    const P = (t) => [T[0] + c * L * t, T[1] + L * (up * t - 1.15 * t * t), T[2] + s * L * t], wd = (t) => 0.27 * Math.sin(Math.PI * Math.min(1, 0.14 + t * 0.86)) + 0.02;
    w.col = [0.2 * g, 0.42 * g, 0.12 * g];
    for (let k = 0; k < 4; k++) for (const o of [1, -1]) { // 中の筋から左右へ下がる 2 枚
      const t0 = k / 4, t1 = (k + 1) / 4, p = P(t0), q = P(t1), w0 = wd(t0), w1 = wd(t1);
      const pe = [p[0] - s * w0 * o, p[1] - w0 * 0.55, p[2] + c * w0 * o], qe = [q[0] - s * w1 * o, q[1] - w1 * 0.55, q[2] + c * w1 * o], U = [0, 0, 0.2, 0, 0.2, 0.2, 0, 0.2];
      w.face(p, q, qe, pe, -s * o * 0.4, 0.9, c * o * 0.4, U); w.face(p, q, qe, pe, s * o * 0.4, -0.9, -c * o * 0.4, U);
    }
  }
  B.statics.push(makeStatic(x, y + h / 2, z, 0.2, h / 2, 0.2, 0, { tree: true, friction: 0.4 }));
}

// 丸いパラソル（8 枚の布、ふちに垂れ、下からも見える）と丸テーブル
function parasol(cm, B, x, z, col, { cbox }) {
  const w = B.walk, y = gy(x, z), r = 1.45, y0 = y + 2.15, y1 = y + 2.72, n = 8, U = [0, 0, 0.4, 0, 0.4, 0.4, 0, 0.4];
  cbox(w, { x, z, hx: 0.028, hz: 0.028, yaw: 0 }, y, y1 + 0.08, [0.92, 0.92, 0.9]); cbox(w, { x, z, hx: 0.24, hz: 0.24, yaw: 0.4 }, y - 0.05, y + 0.09, [0.55, 0.55, 0.55]);
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU, b = (i + 1) / n * TAU, m = (a + b) / 2, A = [x + Math.cos(a) * r, y0, z + Math.sin(a) * r], C = [x + Math.cos(b) * r, y0, z + Math.sin(b) * r], T = [x, y1, z];
    w.col = i % 2 ? [0.97, 0.96, 0.92] : col;
    w.triFace(A, C, T, Math.cos(m) * 0.36, 0.93, Math.sin(m) * 0.36, [0, 0, 0.4, 0, 0.2, 0.4]); w.triFace(A, C, T, -Math.cos(m) * 0.36, -0.93, -Math.sin(m) * 0.36, [0, 0, 0.4, 0, 0.2, 0.4]);
    const A2 = [A[0], y0 - 0.2, A[2]], C2 = [C[0], y0 - 0.2, C[2]];
    w.face(A2, C2, C, A, Math.cos(m), 0, Math.sin(m), U); w.face(A2, C2, C, A, -Math.cos(m), 0, -Math.sin(m), U);
  }
  w.col = [0.96, 0.95, 0.92];
  for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + 1) / n * TAU; w.triFace([x, y + 0.62, z], [x + Math.cos(a) * 0.36, y + 0.62, z + Math.sin(a) * 0.36], [x + Math.cos(b) * 0.36, y + 0.62, z + Math.sin(b) * 0.36], 0, 1, 0, [0, 0, 0.2, 0, 0.2, 0.2]); }
  cm.deco(B, { x, z, hx: 0.06, hz: 0.06 }, y, y0, { building: false }); cm.deco(B, { x, z, hx: 1.1, hz: 1.1 }, y0 + 0.1, y1 - 0.2, { building: false });
}
// 寝いす: 背もたれを起こした白い枠と、色のクッション。yaw: 足の向き（ローカル +z）
function lounger(cm, B, x, z, yaw, col, { cbox }) {
  const w = B.walk, fp = { x, z, yaw, hx: 0.34, hz: 0.95 }, y = gy(x, z), W = [0.95, 0.95, 0.93], U = [0, 0, 0.3, 0, 0.3, 0.5, 0, 0.5];
  const at = (a, b) => { const p = l2w(fp, a, 0, b); return { x: p[0], z: p[2], yaw }; };
  for (const a of [-0.3, 0.3]) for (const b of [-0.75, 0.8]) cbox(w, { ...at(a, b), hx: 0.025, hz: 0.025 }, y, y + 0.3, W);
  cbox(w, { ...at(0, 0.25), hx: 0.34, hz: 0.72 }, y + 0.26, y + 0.31, W); cbox(w, { ...at(0, 0.27), hx: 0.29, hz: 0.68 }, y + 0.31, y + 0.38, col);
  const b0 = -0.42, b1 = -0.98, y0 = y + 0.33, y1 = y + 0.86;
  for (const [o, c, s] of [[0.045, col, 1], [-0.03, W, -1]]) { // 背もたれの表と裏
    const n = n2w(fp, 0, 0.72 * s, 0.69 * s); w.col = c;
    w.face(l2w(fp, -0.3, y0 + o, b0 + o), l2w(fp, 0.3, y0 + o, b0 + o), l2w(fp, 0.3, y1 + o, b1 + o), l2w(fp, -0.3, y1 + o, b1 + o), n[0], n[1], n[2], U);
  }
  cbox(w, { ...at(0, -0.92), hx: 0.2, hz: 0.07 }, y + 0.84, y + 0.93, [0.98, 0.98, 0.96]);
  cm.deco(B, fp, y, y + 0.38, { building: false });
}

// プールサイド。p: プール（坂で作れなかったら null）、cx, cz: その場所の中心
export function poolSide(cm, B, p, cx, cz, alongX, R, tools, makeStatic) {
  const x0 = p ? p.x0 : cx - 9, x1 = p ? p.x1 : cx + 9, z0 = p ? p.z0 : cz - 4, z1 = p ? p.z1 : cz + 4, col = CLOTH[Math.floor(R() * CLOTH.length)];
  for (const [z, s] of [[z0 - 2.9, 1], [z1 + 2.9, -1]]) for (let k = 0; k < 4; k++) {
    const x = x0 + 2.4 + k * (x1 - x0 - 4.8) / 3, yaw = s > 0 ? 0 : Math.PI; // 足をプールへ
    lounger(cm, B, x - 0.95, z, yaw, col, tools); lounger(cm, B, x + 0.95, z, yaw, col, tools);
    if ((k + (s > 0 ? 0 : 1)) % 2 === 0 || k === 1) parasol(cm, B, x, z - s * 0.45, col, tools);
  }
  for (const [x, z] of [[x1 + 4.6, z0 - 3.4], [x1 + 4.6, (z0 + z1) / 2 + 1], ...(alongX ? [[x0 - 4.6, z1 + 1]] : []), [x0 + 0.5, z1 + 5.6], [x1 + 4.6, z1 + 5], [(x0 + x1) / 2, z1 + 6.2]]) palm(cm, B, x, z, 5.2 + R() * 2.2, R, makeStatic);
  if (!p) return;
  const N = B.neon, y = p.L - 0.55; // 水の中の丸い照明（夜に光る）
  for (let k = 0; k < 4; k++) for (const [z, n] of [[p.z0, 1], [p.z1, -1]]) {
    const x = p.x0 + 3 + k * (p.x1 - p.x0 - 5) / 3, U = [0, 0, 0.1, 0, 0.1, 0.1];
    for (const [r, o, c] of [[0.17, 0.02, [0.5, 0.55, 0.55]], [0.12, 0.03, [0.75, 1.0, 1.0]]]) { N.col = c; for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, b = (i + 1) / 8 * TAU; N.triFace([x, y, z + n * o], [x + Math.cos(a) * r, y + Math.sin(a) * r, z + n * o], [x + Math.cos(b) * r, y + Math.sin(b) * r, z + n * o], 0, 0, n, U); } }
  }
}
