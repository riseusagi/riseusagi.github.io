// 地区ごとの街区の作り（旧市街・繁華街・工業地帯・港・団地・高級住宅街・下町・リゾート）と施設
// ChunkManager のメソッドとして chunks.js から取りこむ（this = ChunkManager）
import { smoothHeightAt, CURB, poolsOf, poolDepth, richLot, POOL_STEP, padAt } from './world.js';
import { TILE, roadU } from './textures.js';
import { makeStatic, l2w, n2w, setTile, walls, roofTop, boxPart, gable, minGround } from './chunks.js';
import { hotelBase, poolSide } from './hotel.js';
import { heliportOf, buildHeliport } from './heliport.js';
import { buildTower } from './tower.js';
import { MS_LOTS } from './mslot.js';
import { fascia, sleeve, smallSign, billboard, shopfronts, gasPole, parkSign, shopSign, FSI } from './signs.js';

const TAU = Math.PI * 2;
const WHITE = [1, 1, 1];
const OLDC = [[0.95, 0.8, 0.66], [0.86, 0.62, 0.5], [0.96, 0.9, 0.78], [0.78, 0.7, 0.6], [0.92, 0.76, 0.6], [0.85, 0.8, 0.72], [0.98, 0.94, 0.86]];
const AWN = [[0.6, 0.12, 0.12], [0.12, 0.35, 0.2], [0.15, 0.22, 0.45], [0.75, 0.55, 0.15], [0.3, 0.3, 0.32], [0.55, 0.2, 0.35]];
const BOX = [[0.75, 0.2, 0.15], [0.15, 0.35, 0.6], [0.2, 0.5, 0.3], [0.85, 0.6, 0.15], [0.55, 0.55, 0.58], [0.9, 0.9, 0.88], [0.45, 0.2, 0.15], [0.2, 0.55, 0.6]];
const pick = (a, R) => a[Math.floor(R() * a.length)];
const gy = (x, z) => smoothHeightAt(x, z) + CURB;

// 色つきの箱（walk / neon 用、頂点カラー）
function cbox(mb, fp, y0, y1, col, top = true) {
  mb.col = col;
  const sides = [[1, 0, fp.hx, fp.hz], [-1, 0, fp.hx, fp.hz], [0, 1, fp.hz, fp.hx], [0, -1, fp.hz, fp.hx]];
  for (const [nx, nz, dist, half] of sides) {
    const cx = nx * dist, cz = nz * dist, rx = nz, rz = -nx;
    const A = l2w(fp, cx - rx * half, y0, cz - rz * half), Bp = l2w(fp, cx + rx * half, y0, cz + rz * half);
    const C = l2w(fp, cx + rx * half, y1, cz + rz * half), D = l2w(fp, cx - rx * half, y1, cz - rz * half);
    const n = n2w(fp, nx, 0, nz), w = half * 2 / 3, h = (y1 - y0) / 3;
    mb.face(A, Bp, C, D, n[0], 0, n[2], [0, 0, w, 0, w, h, 0, h]);
  }
  if (top) {
    const P = [l2w(fp, -fp.hx, y1, -fp.hz), l2w(fp, fp.hx, y1, -fp.hz), l2w(fp, fp.hx, y1, fp.hz), l2w(fp, -fp.hx, y1, fp.hz)];
    mb.face(P[0], P[1], P[2], P[3], 0, 1, 0, [0, 0, fp.hx / 1.5, 0, fp.hx / 1.5, fp.hz / 1.5, 0, fp.hz / 1.5]);
  }
}
// 頭の上に張り出す物（屋根・ベランダ・ひさし）: 下から見える底の面もつける
function slab(mb, fp, y0, y1, col) {
  cbox(mb, fp, y0, y1, col);
  const u = fp.hx / 1.5, v = fp.hz / 1.5;
  mb.face(l2w(fp, -fp.hx, y0, -fp.hz), l2w(fp, fp.hx, y0, -fp.hz), l2w(fp, fp.hx, y0, fp.hz), l2w(fp, -fp.hx, y0, fp.hz), 0, -1, 0, [0, 0, u, 0, u, v, 0, v]);
}
// アスファルト（道路アトラスの無地の列。12m ごとに繰り返す）
function asphalt(B, xa, za, xb, zb, dy = 0.03) {
  const mb = B.road, nx = Math.max(1, Math.ceil((xb - xa) / 12)), nz = Math.max(1, Math.ceil((zb - za) / 12));
  const u0 = roadU('plain', 0.06), u1 = roadU('plain', 0.94);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x0 = xa + (xb - xa) * i / nx, x1 = xa + (xb - xa) * (i + 1) / nx, z0 = za + (zb - za) * j / nz, z1 = za + (zb - za) * (j + 1) / nz;
    mb.face([x0, gy(x0, z0) + dy, z0], [x1, gy(x1, z0) + dy, z0], [x1, gy(x1, z1) + dy, z1], [x0, gy(x0, z1) + dy, z1], 0, 1, 0,
      [u0, z0 / 12, u1, z0 / 12, u1, z1 / 12, u0, z1 / 12]);
  }
}
// 白線（駐車場など）
function stripe(B, xa, za, xb, zb, dy = 0.05) {
  const mb = B.mark, u = roadU('stop', 0.5);
  mb.face([xa, gy(xa, za) + dy, za], [xb, gy(xb, za) + dy, za], [xb, gy(xb, zb) + dy, zb], [xa, gy(xa, zb) + dy, zb], 0, 1, 0, [u, 0.001, u, 0.001, u, 0.999, u, 0.999]);
}
// 地面に色を塗る（walk）
function paint(B, xa, za, xb, zb, col, dy = 0.025) {
  const mb = B.walk; mb.col = col;
  const nx = Math.max(1, Math.ceil((xb - xa) / 12)), nz = Math.max(1, Math.ceil((zb - za) / 12));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x0 = xa + (xb - xa) * i / nx, x1 = xa + (xb - xa) * (i + 1) / nx, z0 = za + (zb - za) * j / nz, z1 = za + (zb - za) * (j + 1) / nz;
    mb.face([x0, gy(x0, z0) + dy, z0], [x1, gy(x1, z0) + dy, z0], [x1, gy(x1, z1) + dy, z1], [x0, gy(x0, z1) + dy, z1], 0, 1, 0,
      [x0 / 3, z0 / 3, x1 / 3, z0 / 3, x1 / 3, z1 / 3, x0 / 3, z1 / 3]);
  }
}
// プール（形は world.js の poolsOf）: 石だたみ・ふち石・タイルの壁と底・階段・はしご・水面
function poolMesh(B, p) {
  const w = B.walk, { x0, x1, z0, z1, L } = p, ex = p.dk[0], ez = p.dk[1], lane = x1 - x0 > 12;
  const strip = (xa, za, xb, zb, col, dy) => { // 地面にそう板（6m ごと）
    const nx = Math.max(1, Math.ceil((xb - xa) / 6)), nz = Math.max(1, Math.ceil((zb - za) / 6)); w.col = col;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = xa + (xb - xa) * i / nx, b = xa + (xb - xa) * (i + 1) / nx, c = za + (zb - za) * j / nz, d = za + (zb - za) * (j + 1) / nz;
      w.face([a, gy(a, c) + dy, c], [b, gy(b, c) + dy, c], [b, gy(b, d) + dy, d], [a, gy(a, d) + dy, d], 0, 1, 0, [a / 3, c / 3, b / 3, c / 3, b / 3, d / 3, a / 3, d / 3]);
    }
  };
  const ring = (o0x, o0z, o1, col, dy) => { strip(x0 - o0x, z0 - o0z, x1 + o0x, z0 - o1, col, dy); strip(x0 - o0x, z1 + o1, x1 + o0x, z1 + o0z, col, dy); strip(x0 - o0x, z0 - o1, x0 - o1, z1 + o1, col, dy); strip(x1 + o1, z0 - o1, x1 + o0x, z1 + o1, col, dy); };
  ring(ex, ez, 0.2, [0.93, 0.9, 0.84], 0.03);
  ring(0.35, 0.35, 0, [1.12, 1.12, 1.1], 0.05); // ふち石
  const TL = [0.62, 1.0, 1.12], DK = [0.16, 0.42, 0.72], S = 0.8; // 小さなタイル
  const bot = (x) => L - poolDepth(p, x), rim = (x, z) => gy(x, z) + 0.05;
  // 長い辺にそった切れ目: 階段、浅い所、坂、深い所
  const cut = [x0]; for (let k = 1; k <= 3; k++) cut.push(x0 + k * POOL_STEP);
  const W = x1 - x0; cut.push(x0 + W * 0.35, x0 + W * 0.55, x0 + W * 0.75, x1);
  for (let k = 0; k < cut.length - 1; k++) {
    const a = cut[k], b = cut[k + 1], ya = bot(a + 1e-4), yb = bot(b - 1e-4);
    const bed = (c, d, col) => { w.col = col; w.face([a, ya, c], [b, yb, c], [b, yb, d], [a, ya, d], 0, 1, 0, [a / S, c / S, b / S, c / S, b / S, d / S, a / S, d / S]); };
    if (lane && k >= 3) { const c1 = z0 + (z1 - z0) / 3, c2 = z0 + (z1 - z0) * 2 / 3, q = 0.13; bed(z0, c1 - q, TL); bed(c1 - q, c1 + q, DK); bed(c1 + q, c2 - q, TL); bed(c2 - q, c2 + q, DK); bed(c2 + q, z1, TL); }
    else bed(z0, z1, k < 3 ? [0.8, 1.08, 1.12] : TL);
    if (k < 3) { const y2 = bot(b + 1e-4); w.col = [0.5, 0.85, 1.0]; w.face([b, y2, z0], [b, y2, z1], [b, yb, z1], [b, yb, z0], 1, 0, 0, [z0 / S, y2 / S, z1 / S, y2 / S, z1 / S, yb / S, z0 / S, yb / S]); }
    for (const [z, n] of [[z0, 1], [z1, -1]]) { // 長い壁（水ぎわに濃い青の帯）
      const g = L - 0.16;
      w.col = TL; w.face([a, ya, z], [b, yb, z], [b, Math.max(yb, g), z], [a, Math.max(ya, g), z], 0, 0, n, [a / S, ya / S, b / S, yb / S, b / S, g / S, a / S, g / S]);
      w.col = DK; w.face([a, g, z], [b, g, z], [b, rim(b, z), z], [a, rim(a, z), z], 0, 0, n, [a / S, g / S, b / S, g / S, b / S, rim(b, z) / S, a / S, rim(a, z) / S]);
    }
  }
  for (const [x, n, y] of [[x0, 1, bot(x0 + 1e-4)], [x1, -1, bot(x1 - 1e-4)]]) {
    const g = L - 0.16;
    w.col = TL; w.face([x, y, z0], [x, y, z1], [x, g, z1], [x, g, z0], n, 0, 0, [z0 / S, y / S, z1 / S, y / S, z1 / S, g / S, z0 / S, g / S]);
    w.col = DK; w.face([x, g, z0], [x, g, z1], [x, rim(x, z1), z1], [x, rim(x, z0), z0], n, 0, 0, [z0 / S, g / S, z1 / S, g / S, z1 / S, rim(x, z1) / S, z0 / S, rim(x, z0) / S]);
  }
  // はしご（深い側）
  const lz = z0 + 1.1, top = gy(x1, lz) + 0.75, ST = [0.95, 0.97, 1.0];
  for (const o of [-0.25, 0.25]) { cbox(w, { x: x1 - 0.12, z: lz + o, hx: 0.025, hz: 0.025, yaw: 0 }, L - 1.1, top, ST); cbox(w, { x: x1 + 0.12, z: lz + o, hx: 0.24, hz: 0.025, yaw: 0 }, top - 0.05, top, ST); cbox(w, { x: x1 + 0.34, z: lz + o, hx: 0.025, hz: 0.025, yaw: 0 }, gy(x1 + 0.34, lz), top, ST); }
  for (let k = 0; k < 4; k++) cbox(w, { x: x1 - 0.12, z: lz, hx: 0.03, hz: 0.25, yaw: 0 }, L - 1.0 + k * 0.28, L - 0.96 + k * 0.28, ST);
  // 水面（深さを頂点ごとに。50 を足すとプールの色になる）
  const m = B.water; let pa = -1, pb = -1;
  for (const x of [x0, x0 + POOL_STEP * 3, x0 + W * 0.35, x0 + W * 0.75, x1]) {
    m.ex[0] = 50 + poolDepth(p, Math.min(x1 - 1e-4, x + 1e-4));
    const a = m.v(x, L, z0, 0, 1, 0, x / 8, z0 / 8), b = m.v(x, L, z1, 0, 1, 0, x / 8, z1 / 8);
    if (pa >= 0) m.quad(pa, pb, b, a);
    pa = a; pb = b;
  }
}
// 駐車場（区画線つき）。along: 区画が並ぶ向き 'x' | 'z'
function parkingLot(B, xa, za, xb, zb, along = 'x') {
  asphalt(B, xa, za, xb, zb);
  if (along === 'x') {
    for (const [z0, z1] of [[za + 0.5, za + 5.5], [zb - 5.5, zb - 0.5]]) {
      if (z1 - z0 < 4 || zb - za < 12) continue;
      for (let x = xa + 1; x < xb - 1; x += 2.6) stripe(B, x - 0.06, z0, x + 0.06, z1);
    }
  } else {
    for (const [x0, x1] of [[xa + 0.5, xa + 5.5], [xb - 5.5, xb - 0.5]]) {
      if (xb - xa < 12) continue;
      for (let z = za + 1; z < zb - 1; z += 2.6) stripe(B, x0, z - 0.06, x1, z + 0.06);
    }
  }
}
// 円柱（タンク・煙突）。建物アトラスのタイル
function cyl(mb, x, z, r, y0, y1, tile, seed, tint, seg = 14, top = true) {
  setTile(mb, tile, seed, tint);
  const v0 = 0, v1 = (y1 - y0) / tile.hm;
  for (let k = 0; k < seg; k++) {
    const a0 = k / seg * TAU, a1 = (k + 1) / seg * TAU, am = (a0 + a1) / 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const u0 = a0 * r / tile.wm, u1 = a1 * r / tile.wm;
    mb.face([x + c0 * r, y0, z + s0 * r], [x + c1 * r, y0, z + s1 * r], [x + c1 * r, y1, z + s1 * r], [x + c0 * r, y1, z + s0 * r],
      Math.cos(am), 0, Math.sin(am), [u0, v0, u1, v0, u1, v1, u0, v1]);
    if (top) mb.triFace([x, y1, z], [x + c0 * r, y1, z + s0 * r], [x + c1 * r, y1, z + s1 * r], 0, 1, 0, [0, 0, c0 * r / tile.wm, s0 * r / tile.wm, c1 * r / tile.wm, s1 * r / tile.wm]);
  }
}
// 四角すいの屋根
function pyramid(mb, fp, y, rise, tile, seed, tint) {
  setTile(mb, tile, seed, tint);
  const T = l2w(fp, 0, y + rise, 0);
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k < 4; k++) {
    const a = C[k], b = C[(k + 1) % 4];
    const A = l2w(fp, a[0] * fp.hx, y, a[1] * fp.hz), Bp = l2w(fp, b[0] * fp.hx, y, b[1] * fp.hz);
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    const n = n2w(fp, mx * rise, Math.max(fp.hx, fp.hz), mz * rise);
    const l = Math.hypot(n[0], n[1], n[2]);
    mb.triFace(A, Bp, T, n[0] / l, n[1] / l, n[2] / l, [0, 0, 2 * fp.hx / tile.wm, 0, fp.hx / tile.wm, rise / tile.hm]);
  }
}

// 道路に面する辺（帯）。返り値: [x0,x1,z0,z1, 並びの向き, 正面の法線 nx, nz]
function frontRows(ir, D, b) {
  const W = ir.x1 - ir.x0, H = ir.z1 - ir.z0;
  if (H > 2 * D + 6 && W > 2 * D + 6) return [
    [ir.x0, ir.x1, ir.z0, ir.z0 + D, 'x', 0, -1], [ir.x0, ir.x1, ir.z1 - D, ir.z1, 'x', 0, 1],
    [ir.x0, ir.x0 + D, ir.z0 + D, ir.z1 - D, 'z', -1, 0], [ir.x1 - D, ir.x1, ir.z0 + D, ir.z1 - D, 'z', 1, 0],
  ];
  return W > H ? [[ir.x0, ir.x1, ir.z0, ir.z1, 'x', 0, b.S ? -1 : 1]] : [[ir.x0, ir.x1, ir.z0, ir.z1, 'z', b.W ? -1 : 1, 0]];
}
// 帯を幅 w0..w1 の区画に切る
function cutRow(row, R, w0, w1, gapP = 0.05) {
  const [x0, x1, z0, z1, ax] = row, len = ax === 'x' ? x1 - x0 : z1 - z0, out = [];
  let p = 0;
  while (p < len - 5) {
    let w = w0 + R() * (w1 - w0); if (len - p - w < w0 * 0.7) w = len - p;
    const a0 = p, a1 = p + w - 0.25; p += w;
    if (R() < gapP) continue;
    const fp = ax === 'x'
      ? { x: x0 + (a0 + a1) / 2, z: (z0 + z1) / 2, hx: (a1 - a0) / 2, hz: (z1 - z0) / 2, yaw: 0 }
      : { x: (x0 + x1) / 2, z: z0 + (a0 + a1) / 2, hx: (x1 - x0) / 2, hz: (a1 - a0) / 2, yaw: 0 };
    if (fp.hx >= 2.5 && fp.hz >= 2.5) out.push(fp);
  }
  return out;
}

export const DistrictMethods = {
  // 箱の建物＋当たり判定
  bx(B, fp, y0, y1, wallT, roofT, tint, roofTint, seed = 1, stat = true) {
    boxPart(B.bld, fp, y0, y1, wallT, roofT, y0, seed, tint, roofTint || tint);
    if (stat) this.addBuildingStatic(B, fp, y0, y1);
  },
  fence(B, xa, za, xb, zb, h = 1.8, col = [0.55, 0.57, 0.58]) {
    const len = Math.hypot(xb - xa, zb - za); if (len < 1) return;
    const fp = { x: (xa + xb) / 2, z: (za + zb) / 2, hx: 0.04, hz: len / 2, yaw: Math.atan2(xb - xa, zb - za) };
    const y = Math.min(gy(xa, za), gy(xb, zb), gy(fp.x, fp.z));
    cbox(B.walk, fp, y - 0.2, y + h, col);
    B.statics.push(makeStatic(fp.x, y + h / 2, fp.z, 0.08, h / 2 + 0.2, len / 2, fp.yaw, { barrier: true, friction: 0.3 }));
  },

  // ------------------------------------------------------------ 旧市街: 間口のせまい石・れんがの建物が通りにすき間なく並ぶ
  oldtown(ch, info, B, ir) {
    const R = B.R, b = info.block;
    const D = 13 + R() * 4;
    const rows = frontRows(ir, D, b);
    const hiF = info.type === 3 ? 7 : 5;
    for (const row of rows) {
      const nx = row[5], nz = row[6];
      for (const fp of cutRow(row, R, 6.5, 12, 0.02)) {
        const yb = minGround(fp, CURB) - 0.6;
        const floors = 3 + Math.floor(R() * (hiF - 2));
        const H = 4.6 + floors * 3.3;
        const st = pick([TILE.BRICK, TILE.STUCCO, TILE.STUCCO, TILE.HBRICK], R), seed = R() * 100;
        const tint = pick(OLDC, R);
        boxPart(B.bld, fp, yb, yb + 4.6, TILE.SHOP, null, yb + 0.1, seed, [0.95, 0.9, 0.82]);
        boxPart(B.bld, fp, yb + 4.6, yb + H, st, TILE.ROOF, yb, seed, tint, [0.6, 0.55, 0.5]);
        this.addBuildingStatic(B, fp, yb, yb + H);
        // 階の間の帯・軒（コーニス）
        const cor = { ...fp, hx: fp.hx + 0.35, hz: fp.hz + 0.35 };
        cbox(B.walk, cor, yb + H - 0.1, yb + H + 0.45, [tint[0] * 0.92, tint[1] * 0.9, tint[2] * 0.88]);
        cbox(B.walk, { ...fp, hx: fp.hx + 0.15, hz: fp.hz + 0.15 }, yb + 4.5, yb + 4.85, [0.88, 0.84, 0.78], false);
        this.deco(B, cor, yb + H - 0.1, yb + H + 0.45);
        // マンサード屋根（ときどき）
        const rf = R() < 0.35 ? (nx !== 0 ? { ...fp, hx: fp.hz, hz: fp.hx, yaw: Math.PI / 2 } : fp) : null, rh = rf ? 2.2 + R() * 1.5 : 0;
        if (rf) this.roof(B, rf, yb + H + 0.45, rh, 0.2);
        if (rf) gable(B.bld, rf, yb + H + 0.45, rh, 0.2, TILE.SHINGLE, st, seed, [0.32, 0.3, 0.32], tint);
        shopfronts(B, fp, yb + 3.62, yb + 4.4, ir, seed, 0.85);
        // 日よけ
        if (R() < 0.75) {
          const col = pick(AWN, R);
          const along = nx === 0 ? fp.hx : fp.hz;
          const fx = fp.x + nx * (nx ? fp.hx : 0), fz = fp.z + nz * (nz ? fp.hz : 0);
          const a = nx === 0 ? { x: fx, z: fz + nz * 0.7, hx: along * 0.85, hz: 0.7, yaw: 0 } : { x: fx + nx * 0.7, z: fz, hx: 0.7, hz: along * 0.85, yaw: 0 };
          slab(B.walk, a, yb + 3.15, yb + 3.4, col);
        }
        // 小さな看板（突き出し）
        if (R() < 0.4) {
          const off = (R() - 0.5) * (nx === 0 ? fp.hx : fp.hz);
          R(); smallSign(B.neon, fp.x + nx * fp.hx, fp.z + nz * fp.hz, nx, nz, nx === 0 ? off * nz : -off * nx, yb + 5.4, seed, 1.05);
        }
      }
    }
    // 中庭: 石畳と木
    if (rows.length === 4) {
      const W = ir.x1 - ir.x0, Hh = ir.z1 - ir.z0;
      for (let k = 0; k < 3; k++) this.tree(B, ir.x0 + D + 4 + R() * (W - 2 * D - 8), ir.z0 + D + 4 + R() * (Hh - 2 * D - 8), 0.65, false);
    }
  },

  // ------------------------------------------------------------ 繁華街: 中くらいの雑居ビル＋縦長の看板・屋上の大看板
  entertain(ch, info, B, ir) {
    const R = B.R, b = info.block;
    const D = 14 + R() * 5;
    const rows = frontRows(ir, D, b);
    const hm = info.type === 3 ? 55 : 30;
    for (const row of rows) {
      const nx = row[5], nz = row[6];
      for (const fp of cutRow(row, R, 8, 16, 0.04)) {
        const yb = minGround(fp, CURB) - 0.6;
        const H = 10 + Math.pow(R(), 1.4) * hm;
        const st = pick([TILE.OFFICE, TILE.DARK, TILE.WHITE, TILE.STUCCO, TILE.CONCRETE], R), seed = R() * 100;
        const tint = [0.85 + R() * 0.15, 0.85 + R() * 0.15, 0.85 + R() * 0.15];
        boxPart(B.bld, fp, yb, yb + 5.1, TILE.SHOP, null, yb + 0.6, seed, WHITE);
        boxPart(B.bld, fp, yb + 5.1, yb + H, st, TILE.ROOF, yb, seed, tint, WHITE);
        this.addBuildingStatic(B, fp, yb, yb + H);
        shopfronts(B, fp, yb + 4.28, yb + 5.05, ir, seed, 0.85);
        const along = nx === 0 ? fp.hx : fp.hz;
        const fx = fp.x + (nx ? nx * fp.hx : 0), fz = fp.z + (nz ? nz * fp.hz : 0);
        // 1 階の上の横長看板
        R(); const nf = along > 5.6 ? 2 : 1; // 間口が広ければ 2 軒ぶん
        for (let k = 0; k < nf; k++) { const t = nf === 1 ? 0 : (k ? 0.46 : -0.46) * along; fascia(B.neon, fx + nz * t, fz - nx * t, nx, nz, nf === 1 ? along * 0.9 : along * 0.44, yb + 5.25, yb + 6.4, shopSign((seed * 7.31 + k * 0.37) % 1)); }
        // 縦長の袖看板
        const ns = 1 + Math.floor(R() * 2);
        for (let k = 0; k < ns; k++) {
          const off = (k === 0 ? -0.7 : 0.7) * along;
          const top = Math.min(yb + H - 1, yb + 8 + R() * 10);
          R(); sleeve(B.neon, fx, fz, nx, nz, off, yb + 6.8, top, seed + k * 3.3);
        }
        // 屋上の大看板
        if (R() < 0.45 && along > 5) {
          const hb = 4 + R() * 2; R(); billboard(B.neon, fx, fz, nx, nz, along * 0.92, yb + H, hb, seed);
        }
      }
    }
    if (rows.length === 4) {
      const W = ir.x1 - ir.x0, Hh = ir.z1 - ir.z0;
      // 中庭は立体駐車場
      const fp = { x: (ir.x0 + ir.x1) / 2, z: (ir.z0 + ir.z1) / 2, hx: Math.max(4, W / 2 - D - 3), hz: Math.max(4, Hh / 2 - D - 3), yaw: 0 };
      const yb = minGround(fp, CURB) - 0.3;
      this.bx(B, fp, yb, yb + 3 + Math.floor(R() * 4) * 3, TILE.PARKING, TILE.CONCRETE, [0.9, 0.9, 0.88]);
    }
  },

  // ------------------------------------------------------------ 工業地帯: 倉庫・工場・煙突・タンク・フェンス
  industrial(ch, info, B, ir) {
    const R = B.R;
    const lots = [];
    const split = (x0, x1, z0, z1, d) => {
      const w = x1 - x0, h = z1 - z0;
      if (d < 2 && (w > 44 || h > 44) && R() < 0.85) {
        if (w > h) { const m = x0 + w * (0.4 + R() * 0.2); split(x0, m, z0, z1, d + 1); split(m, x1, z0, z1, d + 1); }
        else { const m = z0 + h * (0.4 + R() * 0.2); split(x0, x1, z0, m, d + 1); split(x0, x1, m, z1, d + 1); }
      } else lots.push([x0, x1, z0, z1]);
    };
    split(ir.x0, ir.x1, ir.z0, ir.z1, 0);
    for (const [x0, x1, z0, z1] of lots) {
      const w = x1 - x0, h = z1 - z0, seed = R() * 100;
      const kind = R();
      const m = 3 + R() * 3;
      const fp = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: w / 2 - m, hz: h / 2 - m, yaw: 0 };
      if (fp.hx < 4 || fp.hz < 4) continue;
      const yb = minGround(fp, CURB) - 0.4;
      if (kind < 0.45) {
        // 倉庫（のこぎり屋根）
        const H = 7 + R() * 5;
        const tint = pick([[0.85, 0.85, 0.82], [0.7, 0.75, 0.8], [0.85, 0.78, 0.65], [0.6, 0.68, 0.62]], R);
        this.bx(B, fp, yb, yb + H, TILE.WAREHOUSE, TILE.METAL, tint, [0.6, 0.6, 0.62], seed);
        const n = Math.max(1, Math.floor(fp.hx * 2 / 8));
        for (let k = 0; k < n; k++) {
          const sx = fp.x - fp.hx + (k + 0.5) * fp.hx * 2 / n;
          this.roof(B, { x: sx, z: fp.z, hx: fp.hz, hz: fp.hx / n, yaw: Math.PI / 2 }, yb + H, 2.2, 0);
          gable(B.bld, { x: sx, z: fp.z, hx: fp.hz, hz: fp.hx / n, yaw: Math.PI / 2 }, yb + H, 2.2, 0, TILE.METAL, TILE.WAREHOUSE, seed, [0.62, 0.63, 0.65], tint);
        }
        // 搬入口
        for (let k = 0; k < 3; k++) {
          const dx = fp.x - fp.hx * 0.6 + k * fp.hx * 0.6;
          boxPart(B.bld, { x: dx, z: fp.z - fp.hz - 0.05, hx: 1.8, hz: 0.06, yaw: 0 }, yb + 0.6, yb + 4.6, TILE.METAL, null, yb, seed, [0.75, 0.7, 0.4]);
        }
      } else if (kind < 0.8) {
        // 工場＋煙突＋タンク
        const H = 9 + R() * 8;
        const f2 = { ...fp, hx: fp.hx * 0.65, x: fp.x - fp.hx * 0.3 };
        this.bx(B, f2, yb, yb + H, R() < 0.5 ? TILE.BRICK : TILE.CONCRETE, TILE.METAL, [0.85, 0.8, 0.75], [0.5, 0.5, 0.5], seed);
        const cx = f2.x + f2.hx * 0.6, cz = f2.z + f2.hz * 0.5, cr = 1 + R() * 0.8, ch2 = yb + H + 14 + R() * 26;
        cyl(B.bld, cx, cz, cr, yb + H, ch2, TILE.BRICK, seed, [0.75, 0.55, 0.45], 12); this.round(B, cx, cz, cr, yb + H, ch2);
        cbox(B.walk, { x: cx, z: cz, hx: cr * 0.75, hz: cr * 0.75, yaw: 0 }, ch2 - 1.2, ch2 + 0.05, [0.85, 0.2, 0.15], false);
        const tx = fp.x + fp.hx * 0.62;
        for (let k = 0; k < 2; k++) {
          const tz = fp.z + (k ? 1 : -1) * fp.hz * 0.45, r = Math.min(fp.hx * 0.3, fp.hz * 0.4, 3 + R() * 3);
          if (r < 1.5) continue;
          const th = yb + 5 + R() * 7;
          cyl(B.bld, tx, tz, r, yb, th, TILE.METAL, seed, [0.92, 0.92, 0.9], 16);
          B.statics.push(makeStatic(tx, (yb + th) / 2, tz, r * 0.7, (th - yb) / 2, r * 0.7, 0, { building: true })); this.round(B, tx, tz, r, yb, th);
        }
        // 配管
        const pp = { x: (f2.x + f2.hx + tx) / 2, z: fp.z, hx: Math.abs(tx - f2.x - f2.hx) / 2 + 0.5, hz: 0.25, yaw: 0 };
        slab(B.walk, pp, yb + 4, yb + 4.5, [0.6, 0.55, 0.3]); this.deco(B, pp, yb + 4, yb + 4.5);
      } else {
        // 資材置き場（コンテナ・パレット）
        const n = 4 + Math.floor(R() * 6);
        for (let k = 0; k < n; k++) {
          const c = { x: fp.x + (R() - 0.5) * fp.hx * 1.4, z: fp.z + (R() - 0.5) * fp.hz * 1.4, hx: 1.22, hz: 3 + R() * 3, yaw: R() < 0.5 ? 0 : Math.PI / 2 };
          const y0 = minGround(c, CURB) - 0.05, hh = 2.6 * (1 + Math.floor(R() * 2));
          this.bx(B, c, y0, y0 + hh, TILE.METAL, TILE.METAL, pick(BOX, R), null, seed);
        }
        this.bx(B, { x: x0 + 6, z: z0 + 5, hx: 4, hz: 3, yaw: 0 }, yb, yb + 3, TILE.SIDING, TILE.METAL, [0.85, 0.85, 0.8], null, seed);
      }
      // まわりのフェンス（道路側だけ、入口をあける）
      const gate = (x0 + x1) / 2;
      this.fence(B, x0 + 1, z0 + 1, gate - 4, z0 + 1); this.fence(B, gate + 4, z0 + 1, x1 - 1, z0 + 1);
    }
  },

  // ------------------------------------------------------------ 港: コンテナヤード・ガントリークレーン・倉庫
  port(ch, info, B, ir) {
    const R = B.R, seed = R() * 100;
    const W = ir.x1 - ir.x0, H = ir.z1 - ir.z0;
    const along = W > H ? 'x' : 'z';
    // コンテナの列
    const rowsN = Math.floor((along === 'x' ? H : W) / 9);
    for (let r = 0; r < rowsN; r++) {
      const o = (along === 'x' ? ir.z0 : ir.x0) + 5 + r * 9;
      for (let p = (along === 'x' ? ir.x0 : ir.z0) + 4; p < (along === 'x' ? ir.x1 : ir.z1) - 10; p += 12.8) {
        if (R() < 0.15) continue;
        const stack = 1 + Math.floor(R() * 4);
        for (let lane = 0; lane < 2; lane++) {
          const c = along === 'x' ? { x: p + 6.1, z: o + lane * 2.5, hx: 6.1, hz: 1.22, yaw: 0 } : { x: o + lane * 2.5, z: p + 6.1, hx: 1.22, hz: 6.1, yaw: 0 };
          const y0 = minGround(c, CURB) - 0.05;
          const ns = Math.max(1, stack - Math.floor(R() * 2));
          for (let s = 0; s < ns; s++) boxPart(B.bld, c, y0 + s * 2.6, y0 + (s + 1) * 2.6 - 0.02, TILE.METAL, TILE.METAL, y0, seed + s, pick(BOX, R));
          this.addBuildingStatic(B, c, y0, y0 + ns * 2.6);
        }
      }
    }
    // ガントリークレーン
    if (R() < 0.55) {
      const col = R() < 0.5 ? [0.85, 0.3, 0.15] : [0.2, 0.4, 0.75];
      const cxm = (ir.x0 + ir.x1) / 2, czm = (ir.z0 + ir.z1) / 2;
      const span = (along === 'x' ? H : W) * 0.42;
      const yb = gy(cxm, czm);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const lx = along === 'x' ? cxm + sx * 6 : cxm + sz * span, lz = along === 'x' ? czm + sz * span : czm + sx * 6;
        const leg = { x: lx, z: lz, hx: 0.6, hz: 0.6, yaw: 0 };
        boxPart(B.bld, leg, yb - 0.3, yb + 32, TILE.METAL, null, yb, seed, col);
        this.addBuildingStatic(B, leg, yb - 0.3, yb + 32);
      }
      for (const g of [-1, 1]) {
        const bm = along === 'x' ? { x: cxm + g * 6, z: czm, hx: 1.2, hz: span + 14, yaw: 0 } : { x: cxm, z: czm + g * 6, hx: span + 14, hz: 1.2, yaw: 0 };
        boxPart(B.bld, bm, yb + 32, yb + 34, TILE.METAL, TILE.METAL, yb, seed, col); this.deco(B, bm, yb + 32, yb + 34);
      }
      const cab = { x: cxm, z: czm, hx: 4, hz: 3, yaw: 0 }; boxPart(B.bld, cab, yb + 30, yb + 32, TILE.METAL, TILE.METAL, yb, seed, [0.9, 0.9, 0.85]); this.deco(B, cab, yb + 30, yb + 32);
    }
    // 端に倉庫
    if (R() < 0.6) {
      const fp = along === 'x' ? { x: ir.x1 - 9, z: (ir.z0 + ir.z1) / 2, hx: 7, hz: H / 2 - 4, yaw: 0 } : { x: (ir.x0 + ir.x1) / 2, z: ir.z1 - 9, hx: W / 2 - 4, hz: 7, yaw: 0 };
      const yb = minGround(fp, CURB) - 0.4;
      this.bx(B, fp, yb, yb + 9, TILE.WAREHOUSE, TILE.METAL, [0.8, 0.82, 0.85], [0.55, 0.55, 0.58], seed);
    }
  },

  // ------------------------------------------------------------ 団地: 平行に並ぶ板状のアパート、ベランダ、間に駐車場と芝生
  danchi(ch, info, B, ir) {
    const R = B.R, seed = R() * 100;
    const W = ir.x1 - ir.x0, H = ir.z1 - ir.z0;
    const along = W >= H ? 'x' : 'z';
    const L = (along === 'x' ? W : H) - 10, cross = along === 'x' ? H : W;
    const gap = 27 + R() * 6, depth = 10;
    const n = Math.max(1, Math.floor((cross - 6) / gap));
    const tint = pick([[0.95, 0.93, 0.86], [0.9, 0.9, 0.92], [0.95, 0.88, 0.8], [0.85, 0.9, 0.88]], R);
    const floorsMax = info.type === 3 ? 16 : 11;
    for (let k = 0; k < n; k++) {
      const o = (along === 'x' ? ir.z0 : ir.x0) + 5 + depth / 2 + k * gap + (cross - 6 - n * gap) / 2;
      const len = Math.min(L, 40 + R() * 30);
      const fp = along === 'x' ? { x: (ir.x0 + ir.x1) / 2, z: o, hx: len / 2, hz: depth / 2, yaw: 0 } : { x: o, z: (ir.z0 + ir.z1) / 2, hx: depth / 2, hz: len / 2, yaw: 0 };
      const yb = minGround(fp, CURB) - 0.4;
      const floors = 5 + Math.floor(R() * (floorsMax - 4));
      const Hh = floors * 2.9 + 0.6;
      this.bx(B, fp, yb, yb + Hh, R() < 0.6 ? TILE.WHITE : TILE.CONCRETE, TILE.ROOF, tint, [0.6, 0.6, 0.6], seed);
      // ベランダ（南向き = -z / -x）
      for (let f = 1; f < floors; f++) {
        const y = yb + 0.6 + f * 2.9;
        const bal = along === 'x' ? { x: fp.x, z: fp.z - depth / 2 - 0.6, hx: len / 2 - 0.3, hz: 0.6, yaw: 0 } : { x: fp.x - depth / 2 - 0.6, z: fp.z, hx: 0.6, hz: len / 2 - 0.3, yaw: 0 };
        slab(B.walk, bal, y - 0.15, y + 0.05, [0.82, 0.82, 0.8]); this.deco(B, bal, y - 0.15, y + 0.05);
        const rail = along === 'x' ? { ...bal, z: bal.z - 0.55, hz: 0.05 } : { ...bal, x: bal.x - 0.55, hx: 0.05 };
        cbox(B.walk, rail, y + 0.05, y + 1.0, [tint[0] * 0.85, tint[1] * 0.85, tint[2] * 0.85], true); this.deco(B, rail, y + 0.05, y + 1.0);
      }
      // 階段室と屋上の給水塔
      const sc = along === 'x' ? { x: fp.x + (R() - 0.5) * len * 0.5, z: fp.z + depth / 2 + 1.2, hx: 1.6, hz: 1.2, yaw: 0 } : { x: fp.x + depth / 2 + 1.2, z: fp.z + (R() - 0.5) * len * 0.5, hx: 1.2, hz: 1.6, yaw: 0 };
      this.bx(B, sc, yb, yb + Hh + 2.5, TILE.CONCRETE, TILE.ROOF, tint, null, seed);
      const wt = { x: fp.x + (R() - 0.5) * len * 0.4, z: fp.z, hx: 1.6, hz: 1.6, yaw: 0 }; cbox(B.walk, wt, yb + Hh, yb + Hh + 3, [0.75, 0.75, 0.72]); this.deco(B, wt, yb + Hh, yb + Hh + 3);
      // 棟番号（屋上の側面）
      cbox(B.neon, along === 'x' ? { x: fp.x - len / 2 + 2, z: fp.z - depth / 2 - 0.05, hx: 1.2, hz: 0.05, yaw: 0 } : { x: fp.x - depth / 2 - 0.05, z: fp.z - len / 2 + 2, hx: 0.05, hz: 1.2, yaw: 0 }, yb + Hh - 2.5, yb + Hh - 0.5, [0.9, 0.9, 0.95], false);
      // 北側に駐車場
      if (k < n - 1 || cross - o > 18) {
        const p0 = o + depth / 2 + 3.5, p1 = Math.min(o + depth / 2 + 14, (along === 'x' ? ir.z1 : ir.x1) - 1);
        if (p1 - p0 > 8) {
          if (along === 'x') parkingLot(B, fp.x - len / 2, p0, fp.x + len / 2, p1, 'x');
          else parkingLot(B, p0, fp.z - len / 2, p1, fp.z + len / 2, 'z');
        }
      }
    }
    for (let k = 0; k < 6; k++) {
      const x = ir.x0 + 2 + R() * (W - 4), z = ir.z0 + 2 + R() * 4 + (R() < 0.5 ? 0 : H - 8);
      this.tree(B, x, z, 0.7 + R() * 0.3, false);
    }
  },

  // ------------------------------------------------------------ 高級住宅街: 大きな家・プール・生け垣
  richHomes(ch, info, B, ir) {
    const R = B.R, b = info.block;
    const W = ir.x1 - ir.x0, H = ir.z1 - ir.z0;
    const n = W > 60 ? 2 : 1, m = H > 60 ? 2 : 1, pools = poolsOf(info.cx, info.cz);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const { lx0, lx1, lz0, lz1, front, fp } = richLot(b, ir, i, n, j, m), seed = R() * 100; R();
      if (fp.hx < 5 || fp.hz < 4) continue;
      const yb = minGround(fp, CURB) - 0.3;
      if (R() < 0.55) {
        // モダン: 白い箱を 2 段ずらして重ねる・大きなガラス
        this.bx(B, fp, yb, yb + 3.6, TILE.WHITE, TILE.ROOF, [1, 0.99, 0.97], [0.85, 0.85, 0.85], seed);
        const up = { ...fp, x: fp.x + fp.hx * 0.25, hx: fp.hx * 0.7, z: fp.z + front * 1.2 };
        this.bx(B, up, yb + 3.6, yb + 7, TILE.GLASS, TILE.ROOF, [0.9, 0.95, 1], [0.85, 0.85, 0.85], seed);
        slab(B.walk, { ...up, hx: up.hx + 0.8, hz: up.hz + 0.8 }, yb + 7, yb + 7.3, [0.95, 0.95, 0.94]); this.deco(B, { ...up, hx: up.hx + 0.8, hz: up.hz + 0.8 }, yb + 7, yb + 7.3);
      } else {
        // 洋館: しっくい壁＋大きな切妻
        const tint = pick(OLDC, R);
        walls(B.bld, fp, yb, yb + 6.8, TILE.STUCCO, yb, seed, tint);
        gable(B.bld, fp, yb + 6.8, fp.hz * 0.6, 0.6, TILE.SHINGLE, TILE.STUCCO, seed, [0.4, 0.25, 0.2], tint);
        this.addBuildingStatic(B, fp, yb, yb + 6.8); this.roof(B, fp, yb + 6.8, fp.hz * 0.6, 0.6);
        for (const sx of [-0.6, 0.6]) { const q = { x: fp.x + sx * 1.6, z: fp.z + front * (fp.hz + 1.4), hx: 0.25, hz: 0.25, yaw: 0 }; cbox(B.walk, q, yb, yb + 6.4, [0.96, 0.95, 0.92]); this.deco(B, q, yb, yb + 6.4); }
        const cnp = { x: fp.x, z: fp.z + front * (fp.hz + 1.2), hx: 2.4, hz: 1.4, yaw: 0 }; slab(B.walk, cnp, yb + 6.4, yb + 6.8, [0.96, 0.95, 0.92]); this.deco(B, cnp, yb + 6.4, yb + 6.8);
      }
      // プール（家の裏）
      const pl = pools.find((p) => p.x0 < fp.x && p.x1 > fp.x && p.z0 > lz0 && p.z1 < lz1);
      if (pl) poolMesh(B, pl);
      const yard = pl || info.dry.find((p) => p.x0 < fp.x && p.x1 > fp.x && p.z0 > lz0 && p.z1 < lz1); // プールを作らなかった所も木は植えない（乱数の順番が変わって、ほかの家の形まで変わらないように）
      // 車寄せ・生け垣
      const edge = front < 0 ? lz0 : lz1;
      paint(B, fp.x + fp.hx - 3, Math.min(edge, fp.z + front * fp.hz), fp.x + fp.hx + 0.5, Math.max(edge, fp.z + front * fp.hz), [0.8, 0.78, 0.72], 0.02);
      for (let x = lx0 + 1.5; x < lx1 - 1; x += 2.2) {
        if (Math.abs(x - (fp.x + fp.hx - 1.2)) < 2.5) continue;
        if (!padAt(x, edge - front * 0.8, 1)) B.trees.bush.push({ x, y: gy(x, edge - front * 0.8), z: edge - front * 0.8, s: 0.75, yaw: R() * 6, r: 0.8, g: 1, b: 0.8 });
      }
      for (let t = 0; t < 4; t++) {
        const tx = lx0 + 2 + R() * (lx1 - lx0 - 4), tz = (front < 0 ? lz1 - 3 : lz0 + 3) - R() * 4 * -front, ts = 0.8 + R() * 0.4, tc = R() < 0.35;
        if (!yard || tx < yard.x0 - 2 || tx > yard.x1 + 2 || tz < yard.z0 - 2 || tz > yard.z1 + 2) this.tree(B, tx, tz, ts, tc); // プールの上には植えない
      }
      if (b) void 0;
    }
  },

  // ------------------------------------------------------------ 下町: 小さな家が詰まって並ぶ。くすんだ色・トタン屋根
  denseHomes(ch, info, B, ir) {
    const R = B.R, b = info.block;
    const sides = [];
    if (b.S || !b.N) sides.push({ yaw: Math.PI, ax: 'x', a0: ir.x0, a1: ir.x1, fixed: ir.z0, dir: 1 });
    if (b.N) sides.push({ yaw: 0, ax: 'x', a0: ir.x0, a1: ir.x1, fixed: ir.z1, dir: -1 });
    const zs0 = ir.z0 + 17, zs1 = ir.z1 - 17;
    if (b.W) sides.push({ yaw: -Math.PI / 2, ax: 'z', a0: zs0, a1: zs1, fixed: ir.x0, dir: 1 });
    if (b.E) sides.push({ yaw: Math.PI / 2, ax: 'z', a0: zs0, a1: zs1, fixed: ir.x1, dir: -1 });
    const DULL = [[0.75, 0.72, 0.66], [0.66, 0.68, 0.7], [0.78, 0.7, 0.6], [0.6, 0.62, 0.56], [0.82, 0.78, 0.7], [0.7, 0.6, 0.55]];
    for (const sd of sides) {
      const len = sd.a1 - sd.a0;
      const n = Math.max(1, Math.floor(len / 11));
      const lot = len / n;
      for (let k = 0; k < n; k++) {
        const mid = sd.a0 + lot * (k + 0.5);
        const w = Math.min(lot - 2, 6.5 + R() * 2.5), d = 7 + R() * 3, setback = 1.5 + R() * 2;
        const off = sd.fixed + sd.dir * (setback + d / 2);
        const fp = sd.ax === 'x' ? { x: mid, z: off, hx: w / 2, hz: d / 2, yaw: sd.yaw } : { x: off, z: mid, hx: w / 2, hz: d / 2, yaw: sd.yaw };
        const yb = minGround(fp, CURB) - 0.3, seed = R() * 100;
        const floors = R() < 0.4 ? 2 : 1, wh = floors * 2.8 + 0.4;
        const tint = pick(DULL, R);
        if (R() < 0.3) {
          // 平屋根のコンクリート
          this.bx(B, fp, yb, yb + wh, TILE.STUCCO, TILE.CONCRETE, tint, [0.6, 0.6, 0.58], seed);
          const q = { ...fp, hx: 0.6, hz: 0.6, x: fp.x + (R() - 0.5) * w * 0.5 }; cbox(B.walk, q, yb + wh, yb + wh + 1.4, [0.7, 0.7, 0.72]); this.deco(B, q, yb + wh, yb + wh + 1.4);
        } else {
          walls(B.bld, fp, yb, yb + wh, R() < 0.5 ? TILE.SIDING : TILE.HBRICK, yb, seed, tint);
          gable(B.bld, fp, yb + wh, d * 0.25, 0.3, R() < 0.5 ? TILE.METAL : TILE.SHINGLE, TILE.SIDING, seed, pick([[0.45, 0.3, 0.25], [0.35, 0.4, 0.45], [0.5, 0.5, 0.5], [0.55, 0.35, 0.2]], R), tint);
          this.addBuildingStatic(B, fp, yb, yb + wh); this.roof(B, fp, yb + wh, d * 0.25, 0.3);
        }
        // 低いブロック塀
        if (R() < 0.6) {
          const p0 = l2w(fp, -w / 2 - 0.5, 0, d / 2 + setback - 0.3), p1 = l2w(fp, w / 2 + 0.5, 0, d / 2 + setback - 0.3);
          this.fence(B, p0[0], p0[2], p1[0], p1[2], 1.1, [0.72, 0.7, 0.66]);
        }
        if (R() < 0.25) { const p = l2w(fp, (R() - 0.5) * w, 0, -d / 2 - 2.5); this.tree(B, p[0], p[2], 0.6 + R() * 0.2, false); }
      }
    }
    // 電柱
    for (const sd of sides) for (let a = sd.a0 + 4; a < sd.a1; a += 30) {
      const p = sd.ax === 'x' ? [a, sd.fixed + sd.dir * 0.4] : [sd.fixed + sd.dir * 0.4, a];
      const y = gy(p[0], p[1]);
      cbox(B.walk, { x: p[0], z: p[1], hx: 0.14, hz: 0.14, yaw: 0 }, y, y + 9, [0.55, 0.53, 0.5]);
      slab(B.walk, { x: p[0], z: p[1], hx: sd.ax === 'x' ? 0.06 : 0.9, hz: sd.ax === 'x' ? 0.9 : 0.06, yaw: 0 }, y + 8.2, y + 8.35, [0.4, 0.38, 0.35]);
      B.statics.push(makeStatic(p[0], y + 4.5, p[1], 0.15, 4.5, 0.15, 0, { friction: 0.4 }));
    }
  },

  // ------------------------------------------------------------ リゾート: 白いホテル・プール・ヤシ風の木・パラソル
  resort(ch, info, B, ir) {
    const R = B.R, seed = R() * 100;
    const W = ir.x1 - ir.x0, H = ir.z1 - ir.z0;
    const cxm = (ir.x0 + ir.x1) / 2, czm = (ir.z0 + ir.z1) / 2;
    const along = W >= H ? 'x' : 'z';
    const len = Math.min(along === 'x' ? W : H, 60) - 8;
    const fp = along === 'x' ? { x: cxm, z: ir.z0 + 12, hx: len / 2, hz: 7, yaw: 0 } : { x: ir.x0 + 12, z: czm, hx: 7, hz: len / 2, yaw: 0 };
    const yb = minGround(fp, CURB) - 0.4;
    const floors = 6 + Math.floor(R() * 10), Hh = floors * 3.1 + 4;
    hotelBase(this, B, fp, yb, along === 'x' ? 0 : -1, along === 'x' ? -1 : 0, len, seed, { cbox, slab });
    boxPart(B.bld, fp, yb + 4.6, yb + Hh, TILE.WHITE, TILE.ROOF, yb, seed, pick([[1, 0.97, 0.92], [0.95, 0.98, 1], [1, 0.93, 0.88]], R), WHITE);
    this.addBuildingStatic(B, fp, yb, yb + Hh);
    // 海側（+z / +x）のベランダ
    for (let f = 1; f < floors; f++) {
      const y = yb + 4.6 + f * 3.1;
      const bal = along === 'x' ? { x: fp.x, z: fp.z + 7.7, hx: len / 2 - 0.4, hz: 0.7, yaw: 0 } : { x: fp.x + 7.7, z: fp.z, hx: 0.7, hz: len / 2 - 0.4, yaw: 0 };
      const rl = along === 'x' ? { ...bal, z: bal.z + 0.65, hz: 0.05 } : { ...bal, x: bal.x + 0.65, hx: 0.05 };
      slab(B.walk, bal, y - 0.15, y + 0.05, [0.95, 0.95, 0.93]); this.deco(B, bal, y - 0.15, y + 0.05);
      cbox(B.walk, rl, y + 0.05, y + 1.0, [0.55, 0.75, 0.85]); this.deco(B, rl, y + 0.05, y + 1.0);
    }
    fascia(B.neon, along === 'x' ? fp.x : fp.x - 7, along === 'x' ? fp.z - 7 : fp.z, along === 'x' ? 0 : -1, along === 'x' ? -1 : 0, 7, yb + Hh - 3, yb + Hh - 0.7, FSI.hotel);
    // プールとプールサイド
    const px = along === 'x' ? cxm : ir.x0 + 34, pz = along === 'x' ? ir.z0 + 34 : czm, PL = poolsOf(info.cx, info.cz);
    for (const p of PL) poolMesh(B, p);
    if ((along === 'x' ? H : W) >= 46) poolSide(this, B, PL[0] || null, px, pz, along === 'x', R, { cbox, slab }, makeStatic);
    for (let k = 0; k < 10; k++) this.tree(B, ir.x0 + 2 + R() * (W - 4), ir.z1 - 2 - R() * 14, 0.7 + R() * 0.4, false);
  },

  // ------------------------------------------------------------ 施設
  facility(ch, info, B, ir) {
    const f = info.fac, R = B.R, b = info.block;
    const W = ir.x1 - ir.x0, H = ir.z1 - ir.z0;
    if (W < 40 || H < 40) return false;
    const cxm = (ir.x0 + ir.x1) / 2, czm = (ir.z0 + ir.z1) / 2, seed = R() * 100;
    // 正面（いちばん大きい道路の側）
    const sides = [['S', 0, -1, lineCls(b, 'S', info)], ['N', 0, 1, lineCls(b, 'N', info)], ['W', -1, 0, lineCls(b, 'W', info)], ['E', 1, 0, lineCls(b, 'E', info)]].filter((s) => b[s[0]]);
    sides.sort((a, c) => a[3] - c[3]);
    const [, fx, fz] = sides.length ? sides[0] : ['S', 0, -1];
    // 正面からの距離 d・横の位置 t をワールドに
    const at = (t, d) => fx === 0 ? [cxm + t, (fz < 0 ? ir.z0 : ir.z1) - fz * d] : [(fx < 0 ? ir.x0 : ir.x1) - fx * d, czm + t];
    const fw = fx === 0 ? W : H, fd = fx === 0 ? H : W; // 正面の幅・奥行き
    const box = (t, d, ht, hd) => { const p = at(t, d); return fx === 0 ? { x: p[0], z: p[1], hx: ht, hz: hd, yaw: 0 } : { x: p[0], z: p[1], hx: hd, hz: ht, yaw: 0 }; };
    const rect = (t0, d0, t1, d1) => { const a = at(t0, d0), c = at(t1, d1); return [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])]; };
    const lot = (t0, d0, t1, d1) => { const r = rect(t0, d0, t1, d1); parkingLot(B, r[0], r[1], r[2], r[3], fx === 0 ? 'x' : 'z'); };
    const sign = (t, d, y0, y1, half, i) => { const p = at(t, d + 0.12); fascia(B.neon, p[0], p[1], fx, fz, half, y0, y1, i, { dep: 0.24 }); };
    switch (f) {
      case 'gas': {
        lot(-fw / 2 + 1, 1, fw / 2 - 1, fd - 1);
        const cp = box(0, 14, 9, 6.5);
        const yb = minGround(cp, CURB);
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const p = { x: cp.x + sx * (cp.hx - 1.2), z: cp.z + sz * (cp.hz - 1.2), hx: 0.25, hz: 0.25, yaw: 0 };
          cbox(B.walk, p, yb, yb + 5.2, [0.92, 0.92, 0.9]); B.statics.push(makeStatic(p.x, yb + 2.6, p.z, 0.25, 2.6, 0.25, 0, { building: true }));
        }
        const brand = pick([[0.9, 0.15, 0.12], [0.1, 0.55, 0.3], [0.15, 0.35, 0.85], [1, 0.6, 0.1]], R);
        slab(B.walk, cp, yb + 5.2, yb + 6.18, [0.95, 0.95, 0.95]); this.deco(B, cp, yb + 5.2, yb + 6.2);
        cbox(B.neon, { ...cp, hx: cp.hx + 0.05, hz: cp.hz + 0.05 }, yb + 5.6, yb + 6.2, brand, false);
        for (const t of [-4, 4]) {
          const isl = box(t, 14, 0.7, 3.2), y = minGround(isl, CURB);
          cbox(B.walk, isl, y, y + 0.25, [0.8, 0.8, 0.78]);
          for (const dd of [-1.4, 1.4]) { const pp = box(t, 14 + dd, 0.35, 0.45); cbox(B.walk, pp, y + 0.25, y + 1.9, [0.95, 0.95, 0.95]); cbox(B.neon, { ...pp, hx: pp.hx + 0.01, hz: pp.hz + 0.01 }, y + 1.5, y + 1.9, brand, false); }
          B.statics.push(makeStatic(isl.x, y + 1, isl.z, isl.hx, 1, isl.hz, 0, { building: true }));
        }
        const shop = box(0, 31, 8, 5), ys = minGround(shop, CURB) - 0.3;
        boxPart(B.bld, shop, ys, ys + 4.4, TILE.SHOP, TILE.ROOF, ys + 0.1, seed, WHITE, WHITE); this.addBuildingStatic(B, shop, ys, ys + 4.4);
        sign(0, 25.9, ys + 4.4, ys + 5.3, 7, FSI.gas);
        const pole = box(fw / 2 - 4, 3, 0.25, 0.25); const yp = gy(pole.x, pole.z);
        cbox(B.walk, pole, yp, yp + 6.75, [0.6, 0.6, 0.6]); this.deco(B, pole, yp, yp + 6.75);
        { const p = at(fw / 2 - 4, 3); gasPole(B.neon, p[0], p[1], fx, fz, yp + 6.8); }
        return true;
      }
      case 'school': {
        // L 字の校舎・体育館・校庭
        const yb = minGround(box(0, 10, fw / 2 - 4, 8), CURB) - 0.4;
        const main = box(0, 12, Math.min(fw / 2 - 4, 34), 7.5);
        this.bx(B, main, yb, yb + 12.4, TILE.WHITE, TILE.ROOF, [0.96, 0.94, 0.88], [0.6, 0.6, 0.6], seed);
        const wing = box(-fw / 2 + 12, 30, 7.5, 12);
        this.bx(B, wing, yb, yb + 8.4, TILE.WHITE, TILE.ROOF, [0.96, 0.94, 0.88], [0.6, 0.6, 0.6], seed);
        // 時計
        cbox(B.walk, box(0, 4.4, 1.4, 0.1), yb + 12.4, yb + 14.6, [0.96, 0.94, 0.88]); this.deco(B, box(0, 4.4, 1.4, 0.1), yb + 12.4, yb + 14.6);
        cbox(B.neon, box(0, 4.3, 0.9, 0.08), yb + 12.8, yb + 14.2, [0.95, 0.95, 0.9], false);
        const gym = box(fw / 2 - 14, 32, 10, 9), yg = minGround(gym, CURB) - 0.3;
        this.bx(B, gym, yg, yg + 8, TILE.CONCRETE, null, [0.88, 0.88, 0.85], null, seed);
        const gr = fx === 0 ? gym : { ...gym, hx: gym.hz, hz: gym.hx, yaw: Math.PI / 2 }; this.roof(B, gr, yg + 8, 2.5, 0.4);
        gable(B.bld, gr, yg + 8, 2.5, 0.4, TILE.METAL, TILE.CONCRETE, seed, [0.3, 0.5, 0.65], [0.88, 0.88, 0.85]);
        // 校庭（土）とトラックの白線
        const r = rect(-fw / 2 + 22, 44, fw / 2 - 3, fd - 3);
        if (r[2] - r[0] > 20 && r[3] - r[1] > 15) {
          paint(B, r[0], r[1], r[2], r[3], [0.66, 0.54, 0.4], 0.03);
          stripe(B, r[0] + 3, r[1] + 3, r[2] - 3, r[1] + 3.12, 0.06); stripe(B, r[0] + 3, r[3] - 3.12, r[2] - 3, r[3] - 3, 0.06);
          stripe(B, r[0] + 3, r[1] + 3, r[0] + 3.12, r[3] - 3, 0.06); stripe(B, r[2] - 3.12, r[1] + 3, r[2] - 3, r[3] - 3, 0.06);
          const gx = (r[0] + r[2]) / 2;
          for (const gz of [r[1] + 5, r[3] - 5]) { const y = gy(gx, gz); slab(B.walk, { x: gx, z: gz, hx: 2.5, hz: 0.06, yaw: 0 }, y + 2.3, y + 2.42, [0.95, 0.95, 0.95]); for (const s of [-2.5, 2.5]) cbox(B.walk, { x: gx + s, z: gz, hx: 0.06, hz: 0.06, yaw: 0 }, y, y + 2.42, [0.95, 0.95, 0.95]); }
          this.fence(B, r[0], r[3] + 1, r[2], r[3] + 1, 2.2); this.fence(B, r[2] + 1, r[1], r[2] + 1, r[3], 2.2);
        }
        for (let k = 0; k < 5; k++) { const p = at(-fw / 2 + 3 + R() * (fw - 6), 2 + R() * 2); this.tree(B, p[0], p[1], 0.8, false); }
        return true;
      }
      case 'church': {
        const nave = box(0, 22, 7, 13), yb = minGround(nave, CURB) - 0.3, tint = pick(OLDC, R);
        const nv = fx === 0 ? { ...nave, hx: nave.hz, hz: nave.hx, yaw: Math.PI / 2 } : nave;
        walls(B.bld, nv, yb, yb + 9, R() < 0.5 ? TILE.STUCCO : TILE.BRICK, yb, seed, tint);
        gable(B.bld, nv, yb + 9, 5.5, 0.4, TILE.SHINGLE, TILE.STUCCO, seed, [0.3, 0.32, 0.36], tint);
        this.addBuildingStatic(B, nave, yb, yb + 9); this.roof(B, nv, yb + 9, 5.5, 0.4);
        const tw = box(0, 7, 3, 3);
        this.bx(B, tw, yb, yb + 20, TILE.STUCCO, null, tint, null, seed);
        this.roof(B, tw, yb + 20, 7, 0, true);
        pyramid(B.bld, tw, yb + 20, 7, TILE.SHINGLE, seed, [0.3, 0.32, 0.36]);
        cbox(B.walk, { ...tw, hx: 0.12, hz: 0.12 }, yb + 27, yb + 30, [0.85, 0.75, 0.4]);
        slab(B.walk, fx === 0 ? { ...tw, hx: 0.8, hz: 0.12 } : { ...tw, hx: 0.12, hz: 0.8 }, yb + 28.6, yb + 28.9, [0.85, 0.75, 0.4]);
        lot(-fw / 2 + 2, 38, fw / 2 - 2, Math.min(fd - 2, 60));
        for (let k = 0; k < 8; k++) { const p = at(-fw / 2 + 3 + R() * (fw - 6), 3 + R() * 30); if (Math.abs(p[0] - nave.x) > nave.hx + 3 || Math.abs(p[1] - nave.z) > nave.hz + 3) this.tree(B, p[0], p[1], 0.8 + R() * 0.3, R() < 0.4); }
        return true;
      }
      case 'super': {
        const st = box(0, fd - 20, Math.min(fw / 2 - 4, 28), 16), yb = minGround(st, CURB) - 0.3;
        boxPart(B.bld, st, yb, yb + 4.5, TILE.SHOP, null, yb, seed, WHITE);
        boxPart(B.bld, st, yb + 4.5, yb + 7.5, TILE.CONCRETE, TILE.ROOF, yb, seed, [0.93, 0.92, 0.88], [0.6, 0.6, 0.6]);
        this.addBuildingStatic(B, st, yb, yb + 7.5);
        R(); sign(0, fd - 36.2, yb + 4.95, yb + 7.2, 9, FSI.super);
        slab(B.walk, box(0, fd - 37.5, Math.min(fw / 2 - 4, 28) - 2, 1.5), yb + 4.2, yb + 4.5, [0.9, 0.9, 0.88]); this.deco(B, box(0, fd - 37.5, Math.min(fw / 2 - 4, 28) - 2, 1.5), yb + 4.2, yb + 4.5);
        lot(-fw / 2 + 1, 1, fw / 2 - 1, fd - 37);
        return true;
      }
      case 'parking': {
        if (R() < 0.5) {
          lot(-fw / 2 + 1, 1, fw / 2 - 1, fd - 1);
          for (let k = 0; k < 4; k++) { const p = at((k % 2 ? -1 : 1) * fw * 0.25, fd * (k < 2 ? 0.3 : 0.7)); const y = gy(p[0], p[1]); cbox(B.walk, { x: p[0], z: p[1], hx: 0.1, hz: 0.1, yaw: 0 }, y, y + 8, [0.5, 0.5, 0.52]); cbox(B.neon, { x: p[0], z: p[1], hx: 0.5, hz: 0.3, yaw: 0 }, y + 8, y + 8.25, [1, 0.95, 0.8]); }
        } else {
          const g = box(0, fd / 2, fw / 2 - 4, fd / 2 - 4), yb = minGround(g, CURB) - 0.3, lv = 3 + Math.floor(R() * 4);
          this.bx(B, g, yb, yb + lv * 3, TILE.PARKING, TILE.CONCRETE, [0.92, 0.9, 0.86], [0.55, 0.55, 0.55], seed);
          { const p = at(0, 4); parkSign(B.neon, p[0], p[1], fx, fz, yb + 4, yb + 6); }
        }
        return true;
      }
      case 'msshop': { // 裏武器屋（看板とハッチは msshop.js）
        lot(-fw / 2 + 1, 1, fw / 2 - 1, fd - 1);
        const o = box(0, fd * 0.8, 11, 5), yb = minGround(o, CURB) - 0.3; this.bx(B, o, yb, yb + 5.2, TILE.OFFICE, TILE.ROOF, [0.88, 0.92, 0.96], [0.6, 0.6, 0.6], seed);
        const q = at(0, fd * 0.8 - 5.2), q2 = box(0, fd * 0.8 - 4.95, 8.2, 0.18); cbox(B.walk, q2, yb + 5.2, yb + 8.9, [0.1, 0.11, 0.13]);
        for (const k of [-1, 1]) { const p = at(k * fw * 0.42, fd * 0.2), y = gy(p[0], p[1]); cbox(B.walk, { x: p[0], z: p[1], hx: 0.1, hz: 0.1, yaw: 0 }, y, y + 9, [0.5, 0.5, 0.52]); cbox(B.neon, { x: p[0], z: p[1], hx: 0.6, hz: 0.35, yaw: 0 }, y + 9, y + 9.25, [1, 0.95, 0.8]); }
        const hp = at(0, fd * 0.4), lr = rect(-fw / 2 + 1, 1, fw / 2 - 1, fd - 1);
        MS_LOTS.set(info.cx + ',' + info.cz, { hatch: hp, lot: lr, u: [roadU('plain', 0.06), roadU('plain', 0.94)], sign: [q[0], yb + 7.05, q[1]], yaw: Math.atan2(fx, fz) });
        return true;
      }
      case 'police': case 'fire': {
        const pol = f === 'police';
        const m = box(0, 14, Math.min(fw / 2 - 6, 22), 9), yb = minGround(m, CURB) - 0.4;
        this.bx(B, m, yb, yb + (pol ? 13 : 9), pol ? TILE.OFFICE : TILE.BRICK, TILE.ROOF, pol ? [0.85, 0.88, 0.95] : [1, 0.9, 0.85], [0.6, 0.6, 0.6], seed);
        sign(0, 4.9, yb + 3.4, yb + 4.4, Math.min(fw / 2 - 6, 22) - 1, pol ? FSI.police : FSI.fire);
        if (!pol) {
          for (const t of [-8, 0, 8]) boxPart(B.bld, box(t, 4.94, 3, 0.06), yb + 0.4, yb + 4.6 - 1.4, TILE.METAL, null, yb, seed, [0.85, 0.12, 0.1]);
          const tw = box(fw / 2 - 12, 22, 2.5, 2.5); this.bx(B, tw, yb, yb + 18, TILE.BRICK, TILE.ROOF, [1, 0.9, 0.85], null, seed);
        } else {
          const fpole = box(-fw / 2 + 8, 3, 0.08, 0.08), y = gy(fpole.x, fpole.z);
          cbox(B.walk, fpole, y, y + 10, [0.85, 0.85, 0.85]); this.deco(B, fpole, y, y + 10); cbox(B.walk, box(-fw / 2 + 9.1, 3, 1, 0.03), y + 8.6, y + 9.9, [0.2, 0.3, 0.7]);
        }
        lot(-fw / 2 + 2, 26, fw / 2 - 2, fd - 2);
        return true;
      }
      case 'mall': {
        const m = box(0, fd / 2 + 4, fw / 2 - 8, fd / 2 - 16), yb = minGround(m, CURB) - 0.4;
        lot(-fw / 2 + 1, 1, fw / 2 - 1, 14);
        boxPart(B.bld, m, yb, yb + 5.1, TILE.SHOP, null, yb + 0.6, seed, WHITE);
        boxPart(B.bld, m, yb + 5.1, yb + 13, TILE.CONCRETE, TILE.ROOF, yb, seed, [0.95, 0.92, 0.86], [0.7, 0.7, 0.7]);
        this.addBuildingStatic(B, m, yb, yb + 13);
        const at2 = box(0, 15.5, 8, 4); this.bx(B, at2, yb, yb + 15, TILE.GLASS, TILE.ROOF, [0.85, 0.95, 1], WHITE, seed);
        R(); sign(0, 11.3, yb + 11, yb + 13.3, 7, FSI.mall);
        for (let k = 0; k < 4; k++) sign((k - 1.5) * fw * 0.2, 15.9 + 0.2, yb + 5.4, yb + 6.4, 3, [9, 15, 11, 14][(k + Math.floor(seed)) % 4]), R();
        return true;
      }
      case 'stadium': {
        const c = { x: cxm, z: czm }, hx = W / 2 - 3, hz = H / 2 - 3;
        const yb = gy(c.x, c.z);
        paint(B, c.x - hx + 14, c.z - hz + 14, c.x + hx - 14, c.z + hz - 14, [0.22, 0.5, 0.2], 0.04);
        stripe(B, c.x - 0.06, c.z - hz + 16, c.x + 0.06, c.z + hz - 16, 0.07);
        for (let tier = 0; tier < 4; tier++) {
          const ins = 13 - tier * 3, y0 = yb + tier * 2, y1 = y0 + 2;
          for (const [sx, sz, lx, lz] of [[0, -1, hx - ins, 1.5], [0, 1, hx - ins, 1.5], [-1, 0, 1.5, hz - ins], [1, 0, 1.5, hz - ins]]) {
            const fp = { x: c.x + sx * (hx - ins - 1.5) * (sx ? 1 : 0), z: c.z + sz * (hz - ins - 1.5) * (sz ? 1 : 0), hx: lx, hz: lz, yaw: 0 };
            boxPart(B.bld, fp, y0, y1, TILE.CONCRETE, TILE.CONCRETE, yb, seed, tier % 2 ? [0.3, 0.45, 0.8] : [0.85, 0.85, 0.85]);
            this.addBuildingStatic(B, fp, y0, y1);
          }
        }
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const p = { x: c.x + sx * (hx - 1), z: c.z + sz * (hz - 1), hx: 0.4, hz: 0.4, yaw: 0 };
          cbox(B.walk, p, yb, yb + 30, [0.6, 0.6, 0.62]); B.statics.push(makeStatic(p.x, yb + 15, p.z, 0.4, 15, 0.4, 0, { building: true }));
          slab(B.neon, { ...p, hx: 2.2, hz: 2.2, yaw: Math.PI / 4 }, yb + 30, yb + 32, [1, 1, 0.92]); this.deco(B, { ...p, hx: 2.2, hz: 2.2, yaw: Math.PI / 4 }, yb + 30, yb + 32);
        }
        return true;
      }
      case 'tower': buildTower(this, ch, B, ir, makeStatic, paint); return true;
      case 'heliport': {
        const hp = heliportOf(info.cx, info.cz);
        if (!hp) return false;
        buildHeliport(this, B, hp);
        return true;
      }
      case 'hospital': {
        const m = box(0, 22, Math.min(fw / 2 - 8, 20), 12), yb = minGround(m, CURB) - 0.4;
        const fl = 6 + Math.floor(R() * 6), Hh = fl * 3.5;
        this.bx(B, m, yb, yb + Hh, TILE.WHITE, TILE.ROOF, [0.97, 0.98, 1], [0.75, 0.75, 0.75], seed);
        const wing = box(0, 6.5, Math.min(fw / 2 - 4, 28), 3.5); this.bx(B, wing, yb, yb + 4.5, TILE.GLASS, TILE.ROOF, [0.9, 0.96, 1], WHITE, seed);
        // 赤十字
        const cs = box(0, 9.9, 2.2, 0.15);
        cbox(B.neon, cs, yb + Hh - 5.5, yb + Hh - 4.5, [1, 0.12, 0.12], false);
        cbox(B.neon, box(0, 9.9, 0.5, 0.15), yb + Hh - 7.2, yb + Hh - 2.8, [1, 0.12, 0.12], false);
        // 屋上ヘリポート
        const hp = { x: m.x, z: m.z, hx: 6, hz: 6, yaw: 0 };
        cbox(B.walk, hp, yb + Hh, yb + Hh + 0.3, [0.35, 0.36, 0.38]);
        cbox(B.walk, { ...hp, hx: 0.4, hz: 2.6, x: hp.x - 1.4 }, yb + Hh + 0.3, yb + Hh + 0.33, [0.95, 0.95, 0.95]);
        cbox(B.walk, { ...hp, hx: 0.4, hz: 2.6, x: hp.x + 1.4 }, yb + Hh + 0.3, yb + Hh + 0.33, [0.95, 0.95, 0.95]);
        cbox(B.walk, { ...hp, hx: 1.4, hz: 0.35 }, yb + Hh + 0.3, yb + Hh + 0.33, [0.95, 0.95, 0.95]);
        lot(-fw / 2 + 2, 36, fw / 2 - 2, fd - 2);
        return true;
      }
    }
    return false;
  },
};

function lineCls(b, side) { return b.cl ? b.cl[side] : 2; } // 道の太さ（小さいほど太い）
