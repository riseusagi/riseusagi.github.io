// 屋上ヘリポートのビル（施設 'heliport'）。4 階建て＋屋上。中は折り返し階段で屋上の階段室まで上がれる。
// 形は座標から決まる（heliportOf: 読みこみに関係なく、ヘリを置く場所・床の高さをいつでも出せる）。
// 各階の床・屋上・壁・柱・手すりは当たり箱（人は「ひざより低い箱」に乗れる＝床になる。カメラ・弾・ヘリも止まる）。
// 斜めの階段だけ world.js の floorHooks（人だけ）。
import { G, CURB, cellInfo, smoothHeightAt, floorHooks } from './world.js';
import { TILE } from './textures.js';
import { makeStatic, setTile } from './chunks.js';

export const STORY = 4;                 // 1 階の高さ
export const LEVELS = 4;                // 中の階の数（屋上は LEVELS 階の床）
export const BW = 26, BD = 22, SB = 7, T = 0.3; // 幅（正面）・奥行き・道からの下がり・壁の厚さ
const LF = STORY / 0.55;                 // 階段 1 本の長さ
const UA = BW / 2 - T - 2.2 - LF, UB = UA + LF; // 階段の横の範囲（左右に 2.2m の踊り場）
const LANE_A = [BD - T - 1.5, BD - T], WALL_C = [BD - T - 1.65, BD - T - 1.5], LANE_B = [BD - T - 3.15, BD - T - 1.65], WALL_S = [BD - T - 3.3, BD - T - 3.15];
const cache = new Map();
const ckey = (cx, cz) => (cx + 1e6) * 2e6 + (cz + 1e6);

export function heliportOf(cx, cz) {
  const key = ckey(cx, cz);
  if (cache.has(key)) return cache.get(key);
  let hp = null;
  const info = cellInfo(cx, cz);
  if (info.fac === 'heliport' && info.block && !info.park) hp = layout(info);
  if (cache.size > 20000) cache.clear();
  cache.set(key, hp);
  return hp;
}

function layout(info) {
  const b = info.block, sw = b.sw;
  const ir = { x0: b.x0 + (b.W ? sw : 0) + 0.5, x1: b.x1 - (b.E ? sw : 0) - 0.5, z0: b.z0 + (b.S ? sw : 0) + 0.5, z1: b.z1 - (b.N ? sw : 0) - 0.5 };
  if (ir.x1 - ir.x0 < 40 || ir.z1 - ir.z0 < 40) return null;
  // 正面（いちばん太い道の側。districts.js の施設と同じ決め方）
  const cl = (s) => (b.cl ? b.cl[s] : 2);
  const sides = [['S', 0, -1], ['N', 0, 1], ['W', -1, 0], ['E', 1, 0]].filter((s) => b[s[0]]).sort((p, q) => cl(p[0]) - cl(q[0]));
  const [, fx, fz] = sides.length ? sides[0] : ['S', 0, -1];
  const cxm = (ir.x0 + ir.x1) / 2, czm = (ir.z0 + ir.z1) / 2;
  // ローカル (u: 正面にそって, d: 正面から奥へ) → ワールド
  let map;
  if (fx === 0) { const zf = fz < 0 ? ir.z0 + SB : ir.z1 - SB, s = fz < 0 ? 1 : -1; map = (u, d) => [cxm + u * s, zf + d * s]; }
  else { const xf = fx < 0 ? ir.x0 + SB : ir.x1 - SB, s = fx < 0 ? 1 : -1; map = (u, d) => [xf + d * s, czm - u * s]; }
  // 地面（平らでない街区には建てない）
  let gmax = -Infinity, gmin = Infinity;
  for (const u of [-BW / 2, 0, BW / 2]) for (const d of [0, BD / 2, BD]) { const p = map(u, d), h = smoothHeightAt(p[0], p[1]); gmax = Math.max(gmax, h); gmin = Math.min(gmin, h); }
  if (gmax - gmin > 1.6) return null;
  const y0 = gmax + CURB + 0.12;
  const dp = map(0, -3.2), gDoor = smoothHeightAt(dp[0], dp[1]) + CURB;
  const hp = { info, map, fx, fz, y0, gmin, gDoor, roofY: y0 + LEVELS * STORY, ramps: [] };
  hp.rect = (u0, u1, d0, d1) => {
    const a = map(u0, d0), c = map(u1, d1);
    return { x0: Math.min(a[0], c[0]), x1: Math.max(a[0], c[0]), z0: Math.min(a[1], c[1]), z1: Math.max(a[1], c[1]) };
  };
  // u の向きがワールドの x か z か、u が増えるとワールドの値も増えるか
  const e = map(1, 0), o = map(0, 0);
  hp.uAx = Math.abs(e[0] - o[0]) > 0.5 ? 'x' : 'z'; hp.uSign = hp.uAx === 'x' ? Math.sign(e[0] - o[0]) : Math.sign(e[1] - o[1]);
  const ed = map(0, 1);
  hp.dAx = hp.uAx === 'x' ? 'z' : 'x'; hp.dSign = hp.dAx === 'x' ? Math.sign(ed[0] - o[0]) : Math.sign(ed[1] - o[1]);
  // 階段（斜めの床）: 偶数の段は A 列を u の +向き、奇数は B 列を −向き
  const ramp = (u0, u1, ya, yb, lane, ax) => {
    const r = hp.rect(Math.min(u0, u1), Math.max(u0, u1), lane[0], lane[1]);
    // ya: u0 側の高さ、yb: u1 側 → ワールドで小さい側・大きい側に
    const s = ax === 'u' ? hp.uSign : hp.dSign;
    const lo = (u0 < u1) === (s > 0) ? ya : yb, hi = lo === ya ? yb : ya;
    hp.ramps.push({ ...r, ramp: true, ax: ax === 'u' ? hp.uAx : hp.dAx, ya: lo, yb: hi });
  };
  for (let k = 0; k < LEVELS; k++) {
    const yk = y0 + k * STORY, yn = yk + STORY;
    if (k % 2 === 0) ramp(UA, UB, yk, yn, LANE_A, 'u'); else ramp(UB, UA, yk, yn, LANE_B, 'u');
  }
  // 入口のスロープ（歩道から 1 階の床へ）
  if (y0 - gDoor > 0.06) {
    const r = hp.rect(-2.6, 2.6, -3.2, 0);
    const s = hp.dSign; // d が増える向き = ワールドで s
    hp.ramps.push({ ...r, ramp: true, ax: hp.dAx, ya: s > 0 ? gDoor : y0, yb: s > 0 ? y0 : gDoor, entry: true });
  }
  // ヘリを置く所（屋上の真ん中より少し左・手前。機首は道の側）
  const pc = map(-3, 9.5);
  const fw = map(-3, 8.5);
  hp.pad = { x: pc[0], z: pc[1], y: hp.roofY, yaw: Math.atan2(fw[0] - pc[0], fw[1] - pc[1]) };
  const r = hp.rect(-BW / 2 - 4, BW / 2 + 4, -4, BD + 1);
  hp.x0 = r.x0; hp.x1 = r.x1; hp.z0 = r.z0; hp.z1 = r.z1;
  return hp;
}

// 近くのヘリポートのビル（そのセルだけ。ビルはセルの中に収まる）
export function heliportAt(x, z) { return heliportOf(Math.floor(x / G), Math.floor(z / G)); }

// 階段の床（人だけ）
function surf(p, x, z) {
  const t = p.ax === 'x' ? (x - p.x0) / (p.x1 - p.x0) : (z - p.z0) / (p.z1 - p.z0);
  return p.ya + (p.yb - p.ya) * Math.min(1, Math.max(0, t));
}
floorHooks.push((x, z, y) => {
  const hp = heliportAt(x, z);
  if (!hp || x < hp.x0 || x > hp.x1 || z < hp.z0 || z > hp.z1) return null;
  let best = null;
  for (const p of hp.ramps) {
    if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) continue;
    const s = surf(p, x, z);
    if (y >= s - 0.6 && (best === null || s > best)) best = s;
  }
  return best;
});

// ---------------------------------------------------------------- 見た目と当たり箱（chunks.js の施設から呼ぶ）
const FLOOR_COL = [[0.88, 0.86, 0.82], [0.44, 0.47, 0.52], [0.5, 0.45, 0.4], [0.44, 0.47, 0.52]];
const WALL_IN = [0.93, 0.92, 0.89], CEIL = [0.96, 0.96, 0.95], STAIR = [0.78, 0.77, 0.74], RAIL = [0.35, 0.37, 0.4];
const ROOF = [0.55, 0.56, 0.57], PAD = [0.3, 0.31, 0.33], YEL = [1, 0.8, 0.1], WHT = [0.97, 0.97, 0.97];

export function buildHeliport(cm, B, hp) {
  const R = B.R, mb = B.walk, us = 3;
  const { map, y0, roofY } = hp;
  const ST = (r, ya, yb) => { if (yb - ya < 0.02) return; B.statics.push(makeStatic((r.x0 + r.x1) / 2, (ya + yb) / 2, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2, (yb - ya) / 2, (r.z1 - r.z0) / 2, 0, { building: true, heliport: true })); };
  // ビルの外側の面は描かない: 外壁の絵（facade）が 1cm 手前に重なるので、遠くから見るとちらついていた
  const OUT = hp.rect(-BW / 2, BW / 2, 0, BD), on = (a, b, y) => Math.abs(a - b) < 1e-4 && y < roofY + 1.11; // 屋上の階段室は絵が無いので描く
  // 箱（ローカルの範囲で）
  const box = (u0, u1, ya, yb, d0, d1, col, st = true, m = mb) => {
    const r = hp.rect(u0, u1, d0, d1), { x0, x1, z0, z1 } = r;
    m.col = col;
    m.face([x0, yb, z0], [x1, yb, z0], [x1, yb, z1], [x0, yb, z1], 0, 1, 0, [x0 / us, z0 / us, x1 / us, z0 / us, x1 / us, z1 / us, x0 / us, z1 / us]);
    m.face([x0, ya, z0], [x1, ya, z0], [x1, ya, z1], [x0, ya, z1], 0, -1, 0, [x0 / us, z0 / us, x1 / us, z0 / us, x1 / us, z1 / us, x0 / us, z1 / us]);
    if (!on(x0, OUT.x0, yb)) m.face([x0, ya, z0], [x0, ya, z1], [x0, yb, z1], [x0, yb, z0], -1, 0, 0, [z0 / us, ya / us, z1 / us, ya / us, z1 / us, yb / us, z0 / us, yb / us]);
    if (!on(x1, OUT.x1, yb)) m.face([x1, ya, z0], [x1, ya, z1], [x1, yb, z1], [x1, yb, z0], 1, 0, 0, [z0 / us, ya / us, z1 / us, ya / us, z1 / us, yb / us, z0 / us, yb / us]);
    if (!on(z0, OUT.z0, yb)) m.face([x0, ya, z0], [x1, ya, z0], [x1, yb, z0], [x0, yb, z0], 0, 0, -1, [x0 / us, ya / us, x1 / us, ya / us, x1 / us, yb / us, x0 / us, yb / us]);
    if (!on(z1, OUT.z1, yb)) m.face([x0, ya, z1], [x1, ya, z1], [x1, yb, z1], [x0, yb, z1], 0, 0, 1, [x0 / us, ya / us, x1 / us, ya / us, x1 / us, yb / us, x0 / us, yb / us]);
    if (st) ST(r, ya, yb);
  };
  // 床・天井の板（上は床の色、下は天井、まわりの縁）
  const slab = (u0, u1, d0, d1, y, top) => {
    if (u1 - u0 < 0.05 || d1 - d0 < 0.05) return;
    const r = hp.rect(u0, u1, d0, d1), { x0, x1, z0, z1 } = r, ya = y - 0.3;
    mb.col = top;
    mb.face([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], 0, 1, 0, [x0 / us, z0 / us, x1 / us, z0 / us, x1 / us, z1 / us, x0 / us, z1 / us]);
    mb.col = CEIL;
    mb.face([x0, ya, z0], [x1, ya, z0], [x1, ya, z1], [x0, ya, z1], 0, -1, 0, [0, 0, 1, 0, 1, 1, 0, 1]);
    mb.col = [0.7, 0.7, 0.68];
    if (!on(x0, OUT.x0, y)) mb.face([x0, ya, z0], [x0, ya, z1], [x0, y, z1], [x0, y, z0], -1, 0, 0, [0, 0, 1, 0, 1, 0.1, 0, 0.1]);
    if (!on(x1, OUT.x1, y)) mb.face([x1, ya, z0], [x1, ya, z1], [x1, y, z1], [x1, y, z0], 1, 0, 0, [0, 0, 1, 0, 1, 0.1, 0, 0.1]);
    if (!on(z0, OUT.z0, y)) mb.face([x0, ya, z0], [x1, ya, z0], [x1, y, z0], [x0, y, z0], 0, 0, -1, [0, 0, 1, 0, 1, 0.1, 0, 0.1]);
    if (!on(z1, OUT.z1, y)) mb.face([x0, ya, z1], [x1, ya, z1], [x1, y, z1], [x0, y, z1], 0, 0, 1, [0, 0, 1, 0, 1, 0.1, 0, 0.1]);
    ST(r, ya, y);
  };
  // 外壁の外の面（窓のタイル）。side: 'front' | 'back' | 'left' | 'right'
  const seed = R() * 100;
  const facade = (side, a0, a1, ya, yb, tile, tint) => {
    setTile(B.bld, tile, seed, tint);
    let P, n;
    const q = (u, d, y) => { const p = map(u, d); return [p[0], y, p[1]]; };
    const off = 0.012;
    if (side === 'front') P = [q(a1, -off, ya), q(a0, -off, ya), q(a0, -off, yb), q(a1, -off, yb)], n = map(0, -1);
    else if (side === 'back') P = [q(a0, BD + off, ya), q(a1, BD + off, ya), q(a1, BD + off, yb), q(a0, BD + off, yb)], n = map(0, BD + 1);
    else if (side === 'left') P = [q(-BW / 2 - off, a0, ya), q(-BW / 2 - off, a1, ya), q(-BW / 2 - off, a1, yb), q(-BW / 2 - off, a0, yb)], n = map(-BW / 2 - 1, 0);
    else P = [q(BW / 2 + off, a1, ya), q(BW / 2 + off, a0, ya), q(BW / 2 + off, a0, yb), q(BW / 2 + off, a1, yb)], n = map(BW / 2 + 1, 0);
    const o = side === 'front' ? map(0, 0) : side === 'back' ? map(0, BD) : side === 'left' ? map(-BW / 2, 0) : map(BW / 2, 0);
    const nx = n[0] - o[0], nz = n[1] - o[1];
    const w = (a1 - a0) / tile.wm, v0 = (ya - y0) / tile.hm, v1 = (yb - y0) / tile.hm;
    B.bld.face(P[0], P[1], P[2], P[3], nx, 0, nz, [0, v0, w, v0, w, v1, 0, v1]);
  };
  const top = roofY + 1.1; // 屋上の手すり壁の上
  // ---- 外壁（正面は入口をあける）
  const DOOR = 1.7, DH = 2.9;
  box(-BW / 2, -DOOR, y0 - 0.6, top, 0, T, WALL_IN); box(DOOR, BW / 2, y0 - 0.6, top, 0, T, WALL_IN);
  box(-DOOR, DOOR, y0 + DH, top, 0, T, WALL_IN);
  box(-BW / 2, BW / 2, y0 - 0.6, top, BD - T, BD, WALL_IN);
  box(-BW / 2, -BW / 2 + T, y0 - 0.6, top, T, BD - T, WALL_IN); box(BW / 2 - T, BW / 2, y0 - 0.6, top, T, BD - T, WALL_IN);
  // 外の面: 1 階はガラスの店がまえ、上はガラスのオフィス、てっぺんはコンクリート
  const tint = [0.86, 0.92, 1];
  facade('front', -BW / 2, -DOOR, y0, y0 + STORY, TILE.SHOP, [1, 1, 1]); facade('front', DOOR, BW / 2, y0, y0 + STORY, TILE.SHOP, [1, 1, 1]);
  facade('front', -DOOR, DOOR, y0 + DH, y0 + STORY, TILE.CONCRETE, [0.85, 0.85, 0.85]);
  for (const s of ['back', 'left', 'right']) facade(s, s === 'back' ? -BW / 2 : 0, s === 'back' ? BW / 2 : BD, y0, y0 + STORY, TILE.CONCRETE, [0.82, 0.82, 0.8]);
  for (const s of ['front', 'back', 'left', 'right']) {
    const a0 = s === 'front' || s === 'back' ? -BW / 2 : 0, a1 = s === 'front' || s === 'back' ? BW / 2 : BD;
    facade(s, a0, a1, y0 + STORY, roofY, TILE.GLASS, tint);
    facade(s, a0, a1, roofY, top, TILE.CONCRETE, [0.8, 0.8, 0.8]);
    facade(s, a0, a1, y0 - 0.6, y0, TILE.CONCRETE, [0.7, 0.7, 0.68]);
  }
  // 入口の枠と庇
  box(-DOOR - 0.15, -DOOR, y0, y0 + DH, -0.05, T + 0.05, RAIL); box(DOOR, DOOR + 0.15, y0, y0 + DH, -0.05, T + 0.05, RAIL);
  box(-DOOR - 1.2, DOOR + 1.2, y0 + DH + 0.3, y0 + DH + 0.5, -2.4, 0, [0.85, 0.85, 0.86], false);
  cmSign(B, hp, box);
  // 入口のスロープ
  const ent = hp.ramps.find((p) => p.entry);
  if (ent) {
    mb.col = [0.8, 0.79, 0.76];
    const q = (u, d) => { const p = map(u, d); return p; };
    const a = q(-2.6, -3.2), c = q(2.6, -3.2), d1 = q(2.6, 0), d0 = q(-2.6, 0);
    const gd = hp.gDoor;
    const up = map(0, -1), o = map(0, 0);
    const ln = Math.hypot(3.2, y0 - gd), ny = 3.2 / ln, nh = (y0 - gd) / ln;
    mb.face([a[0], gd, a[1]], [c[0], gd, c[1]], [d1[0], y0, d1[1]], [d0[0], y0, d0[1]], (up[0] - o[0]) * nh, ny, (up[1] - o[1]) * nh, [0, 0, 1.7, 0, 1.7, 1, 0, 1]);
    for (const s of [-2.6, 2.6]) {
      const p0 = q(s, -3.2), p1 = q(s, 0);
      const sn = map(Math.sign(s), 0);
      mb.face([p0[0], gd - 0.2, p0[1]], [p1[0], gd - 0.2, p1[1]], [p1[0], y0, p1[1]], [p0[0], gd, p0[1]], sn[0] - o[0], 0, sn[1] - o[1], [0, 0, 1, 0, 1, 0.1, 0, 0.1]);
    }
  }
  // ---- 床（1 階は全面、上の階は階段の穴をあける）
  const iu0 = -BW / 2 + T, iu1 = BW / 2 - T, id0 = T, id1 = BD - T;
  slab(-BW / 2, BW / 2, 0, BD, y0, FLOOR_COL[0]);
  B.statics.push(makeStatic(...(() => { const r = hp.rect(-BW / 2, BW / 2, 0, BD); return [(r.x0 + r.x1) / 2, (hp.gmin - 0.6 + y0 - 0.3) / 2, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2, (y0 - 0.3 - hp.gmin + 0.6) / 2, (r.z1 - r.z0) / 2]; })(), 0, { building: true, heliport: true }));
  for (let m = 1; m <= LEVELS; m++) {
    const y = y0 + m * STORY, lane = (m - 1) % 2 === 0 ? LANE_A : LANE_B;
    const col = m === LEVELS ? ROOF : FLOOR_COL[m % FLOOR_COL.length];
    slab(iu0, iu1, id0, lane[0], y, col);
    slab(iu0, iu1, lane[1], id1, y, col);
    slab(iu0, UA, lane[0], lane[1], y, col);
    slab(UB, iu1, lane[0], lane[1], y, col);
  }
  // ---- 階段（段・けこみ・側面）と、まわりの壁・手すり
  for (let k = 0; k < LEVELS; k++) {
    const ya = y0 + k * STORY, lane = k % 2 === 0 ? LANE_A : LANE_B;
    const n = Math.ceil(STORY / 0.18);
    for (let j = 0; j < n; j++) {
      const t0 = j / n, t1 = (j + 1) / n;
      const ua = k % 2 === 0 ? UA + LF * t0 : UB - LF * t1, ub2 = k % 2 === 0 ? UA + LF * t1 : UB - LF * t0;
      const yt = ya + STORY * (j + 0.5) / n;
      box(ua, ub2, yt - 0.25, yt, lane[0], lane[1], STAIR, false);
    }
  }
  box(UA, UB, y0, top, WALL_C[0], WALL_C[1], WALL_IN);       // 真ん中の壁
  box(UA, UB, y0, roofY + 2.8, WALL_S[0], WALL_S[1], WALL_IN); // 階段室の壁（屋上では階段室の正面）
  for (let m = 1; m <= LEVELS; m++) {
    const y = y0 + m * STORY;
    if ((m - 1) % 2 === 0) box(UA - 0.08, UA, y, y + 1.1, LANE_A[0], LANE_A[1], RAIL); // 上がってきた階段の下の端
    else box(UB, UB + 0.08, y, y + 1.1, LANE_B[0], LANE_B[1], RAIL);
  }
  // ---- 屋上の階段室（左の踊り場に出入り口）
  const pu0 = UA - 2.45, pu1 = UB + 0.15, ph = roofY + 2.8;
  box(pu0, pu0 + 0.15, roofY, ph, WALL_S[0], BD - T, WALL_IN);
  box(pu1 - 0.15, pu1, roofY, ph, WALL_S[0], BD - T, WALL_IN);
  box(pu0, UA - 2.2 + 0.05, roofY, ph, WALL_S[0], WALL_S[1], WALL_IN);
  box(UA - 0.3, UA, roofY, ph, WALL_S[0], WALL_S[1], WALL_IN);
  box(UA - 2.2, UA - 0.3, roofY + 2.3, ph, WALL_S[0], WALL_S[1], WALL_IN);
  box(pu0, pu1, top, ph, BD - T, BD, WALL_IN);
  box(pu0 - 0.2, pu1 + 0.2, ph, ph + 0.25, WALL_S[0] - 0.2, BD + 0.1, [0.7, 0.7, 0.7]);
  box(UA - 1.6, UA - 0.9, roofY + 2.35, roofY + 2.45, WALL_S[0] - 0.08, WALL_S[0], [0.3, 1, 0.45], false, B.neon); // 非常口の灯り
  // ---- 柱（各階を通す）
  for (const [u, d] of [[-7, 6], [-7, 14], [0, 6], [0, 14]]) box(u - 0.3, u + 0.3, y0, roofY - 0.3, d - 0.3, d + 0.3, [0.9, 0.89, 0.86]);
  // ---- 中の壁の色（外壁の内側）と、窓（明るい帯）と、天井の灯り
  for (let m = 0; m < LEVELS; m++) {
    const y = y0 + m * STORY;
    const win = [0.62, 0.78, 0.92], G = { set col(c) { B.neon.col = c; }, face: (a, b, c, d, x, y, z) => B.neon.face(a, b, c, d, x, y, z, [300, 0, 300, 0, 300, 1, 300, 1]) }, FR = [0.3, 0.32, 0.35];
    // 窓ガラスと枠（約 2.4m ごとの縦の枠）。side が true なら左右の壁（奥行きの向きにのびる）
    const pane = (a0, a1, w0, w1, d0, d1, side) => {
      const bx = (p0, p1, ya, yb, e0, e1, col, mt) => (side ? box(e0, e1, ya, yb, p0, p1, col, false, mt) : box(p0, p1, ya, yb, e0, e1, col, false, mt)), n = Math.max(1, Math.round((a1 - a0) / 2.4));
      bx(a0, a1, w0, w1, d0, d1, win, G);
      for (let i = 0; i <= n; i++) { const p = a0 + (a1 - a0) * i / n; bx(p - 0.035, p + 0.035, w0, w1, d0 - 0.02, d1 + 0.02, FR, mb); }
      for (const h of [w0, w1]) bx(a0, a1, h - 0.035, h + 0.035, d0 - 0.02, d1 + 0.02, FR, mb);
    };
    // 窓の帯（前・後ろ・左右の内側）
    const wy0 = m === 0 ? y + 0.4 : y + 1, wy1 = m === 0 ? y + 2.7 : y + 2.9;
    for (const [a0, a1] of m === 0 ? [[-BW / 2 + T, -DOOR - 0.2], [DOOR + 0.2, BW / 2 - T]] : [[-BW / 2 + T, BW / 2 - T]]) pane(a0 + 0.3, a1 - 0.3, wy0, wy1, T, T + 0.02);
    pane(-BW / 2 + T + 0.3, UA - 2.6, y + 1, y + 2.9, BD - T - 0.02, BD - T);
    for (const s of [-1, 1]) {
      const u = s * (BW / 2 - T) - (s > 0 ? 0.02 : 0);
      pane(1, (s > 0 ? WALL_S[0] : BD - T) - 0.6, y + 1, y + 2.9, u, u + 0.02, true);
    }
    // 天井の灯り
    const yc = y + STORY - 0.31;
    for (let u = -10; u <= 10; u += 5) for (let d = 3; d <= 15; d += 4.5) box(u - 0.6, u + 0.6, yc - 0.03, yc, d - 0.2, d + 0.2, [1, 0.98, 0.9], false, B.neon);
    // エレベーター（飾り）
    box(-11, -8.6, y, y + 2.4, BD - T - 0.06, BD - T, [0.62, 0.64, 0.68], false);
    box(-9.83, -9.77, y, y + 2.4, BD - T - 0.08, BD - T - 0.06, [0.3, 0.3, 0.32], false);
    box(-8.3, -8.1, y + 1.2, y + 1.4, BD - T - 0.05, BD - T, [1, 0.7, 0.3], false, B.neon);
  }
  // ---- 1 階: ロビー（受付・ソファ・植木・案内板）
  {
    const y = y0;
    box(-9, -3, y, y + 1.1, 11, 11.8, [0.32, 0.26, 0.22]);
    box(-9.1, -2.9, y + 1.1, y + 1.16, 10.9, 11.9, [0.9, 0.88, 0.84], false);
    box(-8, -4, y + 2.2, y + 3.2, 13.6, 13.7, [0.2, 0.6, 1], false, B.neon); // 受付のうしろのロゴ
    box(-8, -4, y + 2.1, y + 3.3, 13.7, 13.9, [0.15, 0.16, 0.18], false);
    for (const [u, d, w] of [[-10.5, 3.5, 2.4], [-5.5, 3.5, 2.4], [5, 3.5, 2.4]]) {
      box(u - w / 2, u + w / 2, y, y + 0.45, d - 0.45, d + 0.45, [0.25, 0.3, 0.45]);
      box(u - w / 2, u + w / 2, y + 0.45, y + 0.9, d - 0.45, d - 0.25, [0.25, 0.3, 0.45], false);
    }
    box(-8.2, -7.2, y, y + 0.4, 5.3, 6.3, [0.4, 0.3, 0.22]); // ローテーブル
    for (const [u, d] of [[-12, 1], [12, 1], [-1.2, 15.5], [11.5, 16]]) {
      box(u - 0.35, u + 0.35, y, y + 0.6, d - 0.35, d + 0.35, [0.85, 0.85, 0.82]);
      box(u - 0.5, u + 0.5, y + 0.6, y + 1.7, d - 0.5, d + 0.5, [0.2, 0.5, 0.22], false);
    }
    box(9, 11.5, y + 1.2, y + 2.6, T, T + 0.06, [0.15, 0.17, 0.2], false); // 案内板
    box(9.1, 11.4, y + 1.3, y + 2.5, T + 0.06, T + 0.08, [0.3, 0.8, 1], false, B.neon);
  }
  // ---- 2〜4 階: オフィス（机・いす・モニター）、会議室のテーブル
  for (let m = 1; m < LEVELS; m++) {
    const y = y0 + m * STORY;
    for (let u = -11.5; u <= -2; u += 3.2) for (let d = 3; d <= 15.5; d += 2.6) {
      if (R() < 0.12) continue;
      box(u - 0.8, u + 0.8, y, y + 0.75, d - 0.4, d + 0.4, [0.82, 0.8, 0.76]);
      box(u - 0.3, u + 0.3, y + 0.75, y + 1.15, d + 0.1, d + 0.16, [0.08, 0.08, 0.1], false);
      box(u - 0.27, u + 0.27, y + 0.78, y + 1.12, d + 0.08, d + 0.1, [0.25, 0.45, 0.7], false, B.neon);
      box(u - 0.25, u + 0.25, y, y + 0.5, d - 0.95, d - 0.45, [0.15, 0.16, 0.2], false);
      box(u - 0.25, u + 0.25, y + 0.5, y + 1.1, d - 1, d - 0.92, [0.15, 0.16, 0.2], false);
    }
    box(2.5, 9.5, y, y + 0.75, 6, 9, [0.45, 0.32, 0.22]); // 会議机
    for (let u = 3; u <= 9; u += 1.5) for (const d of [5.3, 9.7]) box(u - 0.25, u + 0.25, y, y + 0.5, d - 0.25, d + 0.25, [0.2, 0.2, 0.24], false);
    box(3, 9, y + 1, y + 2.4, T, T + 0.05, [0.95, 0.95, 0.95], false); // ホワイトボード
    // 会議室のガラスの仕切り（当たりあり）
    box(1, 11.5, y, y + 2.7, 11.6, 11.7, [0.55, 0.7, 0.8], true);
    for (let u = 3; u <= 11; u += 4) box(u - 0.4, u + 0.4, y, y + 1.6, 16.3, 16.9, [0.5, 0.52, 0.55]); // 棚
  }
  // ---- 屋上: ヘリポート（四角・黄色い輪・H）、灯り、吹き流し、赤い障害灯
  {
    const y = roofY, P = { u: -3, d: 9.5 };
    box(P.u - 6, P.u + 6, y, y + 0.02, P.d - 6, P.d + 6, PAD, false);
    for (let k = 0; k < 28; k++) {
      const a = k / 28 * Math.PI * 2, a2 = (k + 1) / 28 * Math.PI * 2, rr = 4.6;
      const u0 = P.u + Math.cos(a) * rr, d0 = P.d + Math.sin(a) * rr, u1 = P.u + Math.cos(a2) * rr, d1 = P.d + Math.sin(a2) * rr;
      box(Math.min(u0, u1) - 0.18, Math.max(u0, u1) + 0.18, y + 0.02, y + 0.035, Math.min(d0, d1) - 0.18, Math.max(d0, d1) + 0.18, YEL, false);
    }
    // H（正面から読める向き: 縦棒は d にそう）
    box(P.u - 1.7, P.u - 1.1, y + 0.02, y + 0.04, P.d - 2.3, P.d + 2.3, WHT, false);
    box(P.u + 1.1, P.u + 1.7, y + 0.02, y + 0.04, P.d - 2.3, P.d + 2.3, WHT, false);
    box(P.u - 1.1, P.u + 1.1, y + 0.02, y + 0.04, P.d - 0.3, P.d + 0.3, WHT, false);
    for (let k = 0; k < 12; k++) {
      const s = k % 4, t = Math.floor(k / 4) - 1;
      const u = s === 0 ? P.u - 6 : s === 1 ? P.u + 6 : P.u + t * 5, d = s === 2 ? P.d - 6 : s === 3 ? P.d + 6 : P.d + t * 5;
      box(u - 0.12, u + 0.12, y, y + 0.14, d - 0.12, d + 0.12, [0.3, 1, 0.4], false, B.neon);
    }
    for (const [u, d] of [[-BW / 2, 0], [BW / 2, 0], [-BW / 2, BD], [BW / 2, BD]]) box(u - 0.15, u + 0.15, top, top + 0.3, d - 0.15, d + 0.15, [1, 0.1, 0.05], false, B.neon);
    // 吹き流し
    box(-11.9, -11.8, y, y + 4, 1.4, 1.5, [0.8, 0.8, 0.8]);
    box(-11.85, -10.5, y + 3.4, y + 3.9, 1.25, 1.65, [1, 0.45, 0.1], false);
    // 室外機
    for (const u of [5, 8]) box(u - 1, u + 1, y, y + 1.3, 3, 4.4, [0.75, 0.75, 0.73]);
  }
  // ---- 前の広場と木
  const pr = hp.rect(-BW / 2 - 3, BW / 2 + 3, -SB + 0.6, -0.01);
  mb.col = [0.78, 0.77, 0.74];
  const gy = (x, z) => smoothHeightAt(x, z) + CURB + 0.03;
  mb.face([pr.x0, gy(pr.x0, pr.z0), pr.z0], [pr.x1, gy(pr.x1, pr.z0), pr.z0], [pr.x1, gy(pr.x1, pr.z1), pr.z1], [pr.x0, gy(pr.x0, pr.z1), pr.z1], 0, 1, 0, [pr.x0 / us, pr.z0 / us, pr.x1 / us, pr.z0 / us, pr.x1 / us, pr.z1 / us, pr.x0 / us, pr.z1 / us]);
  for (const u of [-11, -7, 7, 11]) { const p = map(u, -2.5); cm.tree(B, p[0], p[1], 0.75, false); }
  for (let k = 0; k < 6; k++) { const p = map(-BW / 2 + R() * BW, BD + 4 + R() * 6); cm.tree(B, p[0], p[1], 0.8 + R() * 0.3, R() < 0.3); }
}

// 正面の屋上の手すり壁に光る「H」の看板
function cmSign(B, hp, box) {
  const y = hp.roofY - 2.8;
  box(-1.6, 1.6, y, y + 2.6, -0.2, 0, [0.12, 0.13, 0.15], false);
  box(-1.2, -0.75, y + 0.3, y + 2.3, -0.24, -0.2, [0.2, 0.75, 1], false, B.neon);
  box(0.75, 1.2, y + 0.3, y + 2.3, -0.24, -0.2, [0.2, 0.75, 1], false, B.neon);
  box(-0.75, 0.75, y + 1.08, y + 1.52, -0.24, -0.2, [0.2, 0.75, 1], false, B.neon);
}
