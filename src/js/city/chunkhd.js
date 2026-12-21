// ハイディテールモード: 近くのチャンクの建物に細かい部品をつける（chunks.js の buildBase が覚えた壁 ch.fac から作る）
// 各階の帯（コンクリート・石・金属）、屋上のふち（笠木）、古い建物の軒の飾り、雨どい、エアコンの室外機、
// 1 階の店のひさし、屋上の給水タンク・換気口・アンテナ。1 チャンク 1 メッシュ（頂点色）にまとめ、影は落とさない
import * as THREE from 'three';
import { MeshBuilder } from './meshbuilder.js';
import { TILE } from './textures.js';
import { G } from './world.js';

const BANDS = new Set([TILE.OFFICE.i, TILE.BRICK.i, TILE.STUCCO.i, TILE.DARK.i, TILE.WHITE.i, TILE.HBRICK.i, TILE.GLASS.i, TILE.PARKING.i]);
const OLD = new Set([TILE.BRICK.i, TILE.STUCCO.i, TILE.HBRICK.i]);           // 雨どい・軒の飾り・給水タンクが似合う古めの建物
const AC = new Set([TILE.BRICK.i, TILE.STUCCO.i, TILE.HBRICK.i, TILE.OFFICE.i, TILE.WHITE.i, TILE.SIDING.i]);
const PIPE = new Set([TILE.BRICK.i, TILE.STUCCO.i, TILE.HBRICK.i, TILE.SIDING.i, TILE.CONCRETE.i, TILE.WAREHOUSE.i]);
const AWN = [[0.55, 0.12, 0.1], [0.12, 0.3, 0.2], [0.14, 0.2, 0.38], [0.6, 0.45, 0.15], [0.2, 0.2, 0.22], [0.45, 0.1, 0.25], [0.85, 0.82, 0.75]];

function lcg(seed) { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export function buildChunkHD(ch, mat) {
  const fac = ch.fac;
  if (!fac || !ch.base) return null;
  const mb = new MeshBuilder({ color: true });
  mb.ox = ch.cx * G; mb.oz = ch.cz * G;
  let nBox = 0;
  const MAX_BOX = 5200; // 1 チャンクの上限（重くなりすぎないように）
  // 建物の向き（yaw）にそった箱。a: 壁にそった向き、o: 外向き（法線）、ローカル座標で
  const P = (f, lx, y, lz) => { const c = Math.cos(f.yaw), s = Math.sin(f.yaw); return [f.x + lx * c + lz * s, y, f.z - lx * s + lz * c]; };
  const N = (f, nx, ny, nz) => { const c = Math.cos(f.yaw), s = Math.sin(f.yaw); return [nx * c + nz * s, ny, -nx * s + nz * c]; };
  const UV = [0, 0, 1, 0, 1, 1, 0, 1];
  // 壁 side（nx, nz）に対して、横 u0..u1（右向き）・高さ y0..y1・外へ d0..d1 の箱。faces: 見える面だけ
  const sideBox = (f, sd, u0, u1, y0, y1, d0, d1, col, ends = false, bottom = true) => {
    if (nBox >= MAX_BOX) return; nBox++;
    mb.col = col;
    const [nx, nz, dist] = sd, rx = nz, rz = -nx;
    const at = (u, y, d) => P(f, nx * (dist + d) + rx * u, y, nz * (dist + d) + rz * u);
    const n = N(f, nx, 0, nz), r = N(f, rx, 0, rz);
    mb.face(at(u0, y0, d1), at(u1, y0, d1), at(u1, y1, d1), at(u0, y1, d1), n[0], 0, n[2], UV); // 前
    mb.face(at(u0, y1, d0), at(u1, y1, d0), at(u1, y1, d1), at(u0, y1, d1), 0, 1, 0, UV);      // 上
    if (bottom) mb.face(at(u0, y0, d0), at(u1, y0, d0), at(u1, y0, d1), at(u0, y0, d1), 0, -1, 0, UV);
    if (ends) {
      mb.face(at(u1, y0, d0), at(u1, y0, d1), at(u1, y1, d1), at(u1, y1, d0), r[0], 0, r[2], UV);
      mb.face(at(u0, y0, d0), at(u0, y0, d1), at(u0, y1, d1), at(u0, y1, d0), -r[0], 0, -r[2], UV);
    }
  };
  // ワールドの縦向きの箱（屋上の物）
  const box = (f, lx, lz, hx, hz, y0, y1, col) => {
    if (nBox >= MAX_BOX) return; nBox++;
    mb.col = col;
    const c = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [lx + a, lz + b]);
    const sides = [[0, 1, [0, -1]], [1, 2, [1, 0]], [2, 3, [0, 1]], [3, 0, [-1, 0]]];
    for (const [i, j, [nx, nz]] of sides) {
      const n = N(f, nx, 0, nz);
      mb.face(P(f, c[i][0], y0, c[i][1]), P(f, c[j][0], y0, c[j][1]), P(f, c[j][0], y1, c[j][1]), P(f, c[i][0], y1, c[i][1]), n[0], 0, n[2], UV);
    }
    mb.face(P(f, c[0][0], y1, c[0][1]), P(f, c[1][0], y1, c[1][1]), P(f, c[2][0], y1, c[2][1]), P(f, c[3][0], y1, c[3][1]), 0, 1, 0, UV);
  };
  // 縦の多角柱（給水タンク・脚）
  const prism = (f, lx, lz, rr, y0, y1, col, n = 10, top = true) => {
    if (nBox >= MAX_BOX) return; nBox++;
    mb.col = col;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
      const nn = N(f, Math.cos(am), 0, Math.sin(am));
      mb.face(P(f, lx + Math.cos(a0) * rr, y0, lz + Math.sin(a0) * rr), P(f, lx + Math.cos(a1) * rr, y0, lz + Math.sin(a1) * rr),
        P(f, lx + Math.cos(a1) * rr, y1, lz + Math.sin(a1) * rr), P(f, lx + Math.cos(a0) * rr, y1, lz + Math.sin(a0) * rr), nn[0], 0, nn[2], UV);
    }
    if (top) for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      const c0 = P(f, lx, y1 + rr * 0.35, lz);
      mb.triFace(c0, P(f, lx + Math.cos(a0) * rr * 1.04, y1, lz + Math.sin(a0) * rr * 1.04), P(f, lx + Math.cos(a1) * rr * 1.04, y1, lz + Math.sin(a1) * rr * 1.04), 0, 1, 0, [0, 0, 1, 0, 1, 1]);
    }
  };
  const mul = (t, k, add = 0) => [Math.min(1, t[0] * k + add), Math.min(1, t[1] * k + add), Math.min(1, t[2] * k + add)];

  for (const f of fac) {
    const T = f.tile, ti = T.i, H = f.y1 - f.y0;
    if (H < 2.2 || ti === TILE.MECH.i || ti === TILE.METAL.i) continue;
    const R = lcg(f.x * 73.1 + f.z * 19.7 + f.y0 * 3.3);
    const sides = [[1, 0, f.hx, f.hz], [-1, 0, f.hx, f.hz], [0, 1, f.hz, f.hx], [0, -1, f.hz, f.hx]];
    const glass = ti === TILE.GLASS.i, old = OLD.has(ti);
    const bandCol = glass ? [0.26, 0.28, 0.31] : ti === TILE.DARK.i ? [0.22, 0.22, 0.24] : old ? mul(f.tint, 0.82, 0.05) : mul(f.tint, 0.93, 0.03);
    // ---- 各階の帯（床の高さ = 模様の高さ / 階数）
    if (BANDS.has(ti)) {
      const fh = T.hm / T.fl, dep = glass ? 0.07 : 0.13, th = glass ? 0.1 : 0.16;
      const k0 = Math.ceil((f.y0 + 0.6 - f.vBase) / fh), k1 = Math.floor((f.y1 - 0.6 - f.vBase) / fh);
      const step = k1 - k0 > 70 ? 2 : 1;
      for (let k = k0; k <= k1; k += step) {
        const y = f.vBase + k * fh;
        for (const sd of sides) sideBox(f, sd, -sd[3] - dep, sd[3] + dep, y - th / 2, y + th / 2, 0, dep, bandCol);
      }
    }
    // ---- 屋上のふち（笠木）と、古い建物の軒の飾り
    if (f.roof) {
      const cap = glass ? [0.5, 0.52, 0.55] : mul(f.tint, 0.88, 0.06);
      for (const sd of sides) sideBox(f, sd, -sd[3] - 0.12, sd[3] + 0.12, f.y1, f.y1 + 0.42, -0.28, 0.1, cap, false, false);
      if (old && H < 45) for (const sd of sides) {
        sideBox(f, sd, -sd[3] - 0.34, sd[3] + 0.34, f.y1 - 0.55, f.y1 - 0.25, 0, 0.32, mul(cap, 0.95));
        sideBox(f, sd, -sd[3] - 0.22, sd[3] + 0.22, f.y1 - 0.82, f.y1 - 0.55, 0, 0.18, mul(cap, 0.9));
      }
    }
    // ---- 雨どい（角に 2 本）
    if (PIPE.has(ti) && H < 50 && f.roof) {
      const pc = [0.28, 0.29, 0.3];
      for (const [sx, sz] of [[1, 1], [-1, -1]]) {
        const lx = sx * (f.hx + 0.09), lz = sz * (f.hz - 0.35);
        box(f, lx, lz, 0.055, 0.055, f.y0 + 0.2, f.y1 - 0.1, pc);
        box(f, lx - sx * 0.04, lz, 0.1, 0.07, f.y1 - 0.35, f.y1 - 0.05, pc); // 受け口
      }
    }
    // ---- エアコンの室外機（低い階に、ところどころ）
    if (AC.has(ti) && !glass) {
      const fh = T.hm / T.fl, top = Math.min(f.y1 - 1.2, f.y0 + 42);
      for (const sd of sides) {
        const half = sd[3];
        for (let y = f.vBase + fh * Math.max(1, Math.ceil((f.y0 + 2.5 - f.vBase) / fh)); y < top; y += fh) {
          for (let u = -half + 2; u < half - 2; u += 4.5) {
            if (R() > 0.1) continue;
            const uu = u + R() * 2, yy = y + 0.25;
            sideBox(f, sd, uu - 0.42, uu + 0.42, yy, yy + 0.56, 0, 0.36, [0.82, 0.82, 0.8], true);
            sideBox(f, sd, uu - 0.3, uu + 0.12, yy + 0.08, yy + 0.48, 0.36, 0.37, [0.32, 0.33, 0.34], false, false); // ファンの格子
            sideBox(f, sd, uu - 0.36, uu + 0.36, yy - 0.06, yy, 0, 0.42, [0.4, 0.4, 0.4]);                      // 台
          }
        }
      }
    }
    // ---- 1 階の店のひさし
    if (ti === TILE.SHOP.i) {
      for (const sd of sides) {
        if (R() < 0.35) continue;
        const half = sd[3], col = AWN[Math.floor(R() * AWN.length)], w = 3 + R() * 2.5;
        for (let u = -half + 1.2; u + w < half - 0.8; u += w + 1 + R() * 2) {
          if (nBox >= MAX_BOX) break; nBox++;
          const [nx, nz, dist] = sd, rx = nz, rz = -nx, y0 = f.y0 + 3.05, y1 = f.y0 + 3.75, out = 1.25;
          const at = (uu, y, d) => P(f, nx * (dist + d) + rx * uu, y, nz * (dist + d) + rz * uu);
          const sl = N(f, nx * 0.5, 0.86, nz * 0.5), n = N(f, nx, 0, nz), r = N(f, rx, 0, rz);
          mb.col = col;
          mb.face(at(u, y1, 0.02), at(u + w, y1, 0.02), at(u + w, y0, out), at(u, y0, out), sl[0], sl[1], sl[2], UV);   // 斜めの布
          mb.face(at(u, y0, out), at(u + w, y0, out), at(u + w, y0 - 0.28, out), at(u, y0 - 0.28, out), n[0], 0, n[2], UV); // 前のたれ
          mb.col = mul(col, 0.6);
          mb.face(at(u, y1, 0.02), at(u, y0, out), at(u, y0 - 0.28, out), at(u, y0 - 0.1, 0.02), -r[0], 0, -r[2], UV);
          mb.face(at(u + w, y1, 0.02), at(u + w, y0, out), at(u + w, y0 - 0.28, out), at(u + w, y0 - 0.1, 0.02), r[0], 0, r[2], UV);
          mb.face(at(u, y0 - 0.1, 0.02), at(u + w, y0 - 0.1, 0.02), at(u + w, y0 - 0.28, out), at(u, y0 - 0.28, out), 0, -1, 0, UV); // 裏
        }
      }
    }
    // ---- 屋上: 古い建物は給水タンク、ほかは換気口とアンテナ
    if (f.roof && f.hx > 4 && f.hz > 4) {
      const y = f.y1;
      if (old && H < 45 && R() < 0.45) {
        const lx = (R() - 0.5) * f.hx, lz = (R() - 0.5) * f.hz, rr = 1.3 + R() * 0.5;
        for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) box(f, lx + a * rr * 0.6, lz + b * rr * 0.6, 0.09, 0.09, y, y + 2.4, [0.25, 0.22, 0.2]);
        box(f, lx, lz, rr * 0.8, rr * 0.8, y + 2.3, y + 2.45, [0.3, 0.27, 0.24]);
        prism(f, lx, lz, rr, y + 2.45, y + 5.2, [0.46, 0.34, 0.24]);
        for (let k = 0; k < 3; k++) prism(f, lx, lz, rr + 0.03, y + 2.9 + k * 0.85, y + 3.0 + k * 0.85, [0.2, 0.2, 0.2], 10, false); // たが
      }
      const nv = 1 + Math.floor(R() * 3);
      for (let k = 0; k < nv; k++) {
        const lx = (R() - 0.5) * f.hx * 1.4, lz = (R() - 0.5) * f.hz * 1.4;
        box(f, lx, lz, 0.25, 0.25, y, y + 0.7, [0.62, 0.63, 0.64]);
        box(f, lx, lz, 0.36, 0.36, y + 0.7, y + 0.82, [0.5, 0.51, 0.52]);
      }
      if (R() < 0.3) { const lx = (R() - 0.5) * f.hx, lz = (R() - 0.5) * f.hz; box(f, lx, lz, 0.04, 0.04, y, y + 3 + R() * 4, [0.3, 0.3, 0.32]); box(f, lx, lz, 0.5, 0.02, y + 2.5, y + 2.55, [0.3, 0.3, 0.32]); }
    }
  }
  if (mb.empty) return null;
  const m = new THREE.Mesh(mb.build(), mat);
  m.castShadow = false; m.receiveShadow = true; m.userData.own = true; m.matrixAutoUpdate = false;
  ch.base.add(m);
  return m;
}
