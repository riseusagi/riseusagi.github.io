// チャンク（100m 四方）の生成・読み込み・破棄。道路・街区・建物・地形・木・小物・当たり判定
import { towerBox } from './tower.js';
import { PropPool } from './proppool.js';
import * as THREE from 'three';
import {
  G, ROADS, CURB, lineClass, segExists, lineOffset, lineSlope, nodeS, nodePos, segAt, nodeClear, nodeArms, nodeCrossing, nodeSignalized,
  groundHoles, airSink, airHidden, cellInfo, smoothHeightAt, wildAt, groundInfo, baseHeight, roadHeight, urban, roadQuery, fieldType, forestDensity, clearing, signalState, heightAt,
  waterAt, shoreLevel, coastDist, pondAt, poolsOf, blobR, roadEnd, padAt, SEA_Y, BEACH_W, skiK, snowLine } from './world.js';
import { hashi, hash01, rng, smooth, clamp, simplex2 } from './noise.js';
import { airfieldAt } from './airfield.js';
import { boreHole, railClear } from './bores.js';
import { MeshBuilder } from './meshbuilder.js';
import { LOD, lodMat, lodGroup } from './lodfade.js';
import { buildRoadEnd } from './roadend.js';
import { roadU, ROAD_V_M, TILE } from './textures.js';
import { DistrictMethods } from './districts.js';
import { shopfronts, roadBoard, setShop, shopSigns } from './signs.js';
import { ownedWalkways, walkwayBlocked } from './walkways.js';
import { ladderGeos, ladderParts, ladderRoll, wallLadder, decoNear } from './ladder.js';

export const DETAIL_R = 270, DROP_R = 340, TREE_HI_R = 230;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Color();

// 区画 (cx, cz) が受け持つ道の区間・交差点。田園の幹線・県道は格子からずれるので、真ん中がこの区画にあるもの
function ownedSegs(cx, cz) {
  const L = [];
  for (let a = 0; a < 2; a++) {
    const c = a === 0 ? cx : cz, k0 = a === 0 ? cz : cx;
    if (c % 6 !== 0 && segExists(a, c, k0)) L.push([a, c, k0]);
    const f = Math.floor(c / 6) * 6;
    for (const i of [f, f + 6]) for (let k = segAt(a, i, k0 * G) - 1, e = segAt(a, i, k0 * G + G) + 1; k <= e; k++) {
      if (!segExists(a, i, k)) continue;
      const s = (nodeS(a, i, k) + nodeS(a, i, k + 1)) / 2;
      if (Math.floor(s / G) === k0 && Math.floor((i * G + lineOffset(a, i, s)) / G) === c) L.push([a, i, k]);
    }
  }
  return L;
}
function ownedNodes(cx, cz) {
  const L = [], p = { x: 0, z: 0 }, fx = Math.floor(cx / 6) * 6, fz = Math.floor(cz / 6) * 6;
  if (cx % 6 !== 0 || cz % 6 !== 0) L.push([cx, cz]);
  for (const nx of [fx, fx + 6]) for (const nz of [fz, fz + 6]) { nodePos(nx, nz, p); if (Math.floor(p.x / G) === cx && Math.floor(p.z / G) === cz) L.push([nx, nz]); }
  return L;
}
export function makeStatic(cx, cy, cz, hx, hy, hz, yaw, extra) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const ax = [new THREE.Vector3(c, 0, -s), new THREE.Vector3(0, 1, 0), new THREE.Vector3(s, 0, c)];
  const ex = Math.abs(c) * hx + Math.abs(s) * hz, ez = Math.abs(s) * hx + Math.abs(c) * hz;
  return Object.assign({
    c: new THREE.Vector3(cx, cy, cz), h: [hx, hy, hz], ax,
    minX: cx - ex, maxX: cx + ex, minY: cy - hy, maxY: cy + hy, minZ: cz - ez, maxZ: cz + ez,
    dead: false, stamp: 0, breakable: false, friction: 0.35,
  }, extra || null);
}

// ---- 箱のほかの形
// slope: [kx, kz] 切妻・四角すいの屋根。上の面は maxY − max(kx·|lx|, kz·|lz|)
// tilt: { kx, kz, t } 厚さ t のかたむいた板。上の面は c.y + t/2 − kx·lx − kz·lz
export function topAt(s, lx, lz) {
  if (s.slope) return s.maxY - Math.max(s.slope[0] * Math.abs(lx), s.slope[1] * Math.abs(lz));
  if (s.tilt) return s.c.y + s.tilt.t / 2 - s.tilt.kx * lx - s.tilt.kz * lz;
  return s.maxY;
}
export function botAt(s, lx, lz) { return s.tilt ? topAt(s, lx, lz) - s.tilt.t : s.minY; }
const cl = (v, h) => (v < -h ? -h : v > h ? h : v);
// ワールドの点の真下（真上）の上の面。外側の点は、いちばん近いふちで見る
export function topAtW(s, x, z) {
  if (!s.slope && !s.tilt) return s.maxY;
  const dx = x - s.c.x, dz = z - s.c.z;
  return topAt(s, cl(dx * s.ax[0].x + dz * s.ax[0].z, s.h[0]), cl(dx * s.ax[2].x + dz * s.ax[2].z, s.h[2]));
}
// 車・倒れるビル（箱どうしの物理）用: 屋根を、かたむいた板と中の箱に分ける
function slabs(s) {
  const X = s.ax[0], Z = s.ax[2], L = [];
  const plate = (lx, lz, y, hx, hz, kx, kz, t) => { // 中心（ローカル）・水平の半分の大きさ・かたむき。y は上の面の中心
    const a = new THREE.Vector3(X.x, -kx, X.z), b = new THREE.Vector3(Z.x, -kz, Z.z), la = a.length(), lb = b.length(); a.divideScalar(la); b.divideScalar(lb);
    const n = new THREE.Vector3().crossVectors(b, a).normalize(); // 上向き
    L.push({ c: new THREE.Vector3(s.c.x + X.x * lx + Z.x * lz - n.x * t / 2, y - n.y * t / 2, s.c.z + X.z * lx + Z.z * lz - n.z * t / 2), ax: [a, n, b], h: [hx * la, t / 2, hz * lb] });
  };
  if (s.tilt) { const T = s.tilt; plate(0, 0, s.c.y + T.t / 2, s.h[0], s.h[2], T.kx, T.kz, T.t); return L; }
  const [kx, kz] = s.slope, [hx, , hz] = s.h, H = s.maxY - s.minY;
  if (!kx) for (const g of [1, -1]) plate(0, g * hz / 2, s.maxY - kz * hz / 2, hx, hz / 2, 0, g * kz, Math.min(0.5, H * 0.4));
  // 中の箱（切妻は 1 段、四角すいは 4 段）
  const n = kx ? 4 : 1;
  for (let i = 0; i < n; i++) { const f = kx ? (i + 0.5) / n : 0.5, y0 = kx ? s.minY + H * i / n : s.minY, y1 = kx ? s.minY + H * (i + 1) / n : s.minY + H * 0.5; L.push({ c: new THREE.Vector3(s.c.x, (y0 + y1) / 2, s.c.z), ax: s.ax, h: [kx ? hx * (1 - f) : hx, (y1 - y0) / 2, hz * (1 - f)] }); }
  return L;
}
export function shaped(s) { s.pcs = slabs(s); return s; }

const _mv = { building: true, c: null, ax: null, h: null };
class StaticIndex {
  constructor(x0, z0) { this.x0 = x0 - 12; this.z0 = z0 - 12; this.cs = (G + 24) / 4; this.b = []; for (let i = 0; i < 16; i++) this.b.push([]); }
  ci(v) { const i = Math.floor(v / this.cs); return i < 0 ? 0 : i > 3 ? 3 : i; }
  add(s) {
    const i0 = this.ci(s.minX - this.x0), i1 = this.ci(s.maxX - this.x0), j0 = this.ci(s.minZ - this.z0), j1 = this.ci(s.maxZ - this.z0);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.b[j * 4 + i].push(s);
  }
  query(minX, minY, minZ, maxX, maxY, maxZ, stamp, cb) {
    const i0 = this.ci(minX - this.x0), i1 = this.ci(maxX - this.x0), j0 = this.ci(minZ - this.z0), j1 = this.ci(maxZ - this.z0);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const L = this.b[j * 4 + i];
      for (let k = 0; k < L.length; k++) {
        const s = L[k];
        if (s.stamp === stamp || s.dead) continue;
        s.stamp = stamp;
        if (s.maxX < minX || s.minX > maxX || s.maxZ < minZ || s.minZ > maxZ || s.maxY < minY || s.minY > maxY) continue;
        cb(s);
      }
    }
  }
}

// ---------------------------------------------------------------- 建物の部品
export function l2w(fp, lx, ly, lz) {
  const c = Math.cos(fp.yaw), s = Math.sin(fp.yaw);
  return [fp.x + lx * c + lz * s, ly, fp.z - lx * s + lz * c];
}
export function n2w(fp, nx, ny, nz) {
  const c = Math.cos(fp.yaw), s = Math.sin(fp.yaw);
  return [nx * c + nz * s, ny, -nx * s + nz * c];
}
export function setTile(mb, tile, seed, tint) { mb.ex = [tile.i, seed, 0, tile.fl]; mb.col = tint; }

// 箱の 4 面（fp: x,z,hx,hz,yaw）。vBase は窓の段の基準高さ
export function walls(mb, fp, y0, y1, tile, vBase, seed, tint) {
  setTile(mb, tile, seed, tint);
  const sides = [[1, 0, fp.hx, fp.hz], [-1, 0, fp.hx, fp.hz], [0, 1, fp.hz, fp.hx], [0, -1, fp.hz, fp.hx]];
  const v0 = (y0 - vBase) / tile.hm, v1 = (y1 - vBase) / tile.hm;
  for (const [nx, nz, dist, half] of sides) {
    // 面の中心（ローカル）と、外から見た右方向（ローカル）= up × n = (nz, -nx)
    const cx = nx * dist, cz = nz * dist, rx = nz, rz = -nx;
    const w = 2 * half;
    const LB = l2w(fp, cx - rx * half, y0, cz - rz * half), RB = l2w(fp, cx + rx * half, y0, cz + rz * half);
    const RT = l2w(fp, cx + rx * half, y1, cz + rz * half), LT = l2w(fp, cx - rx * half, y1, cz - rz * half);
    const n = n2w(fp, nx, 0, nz);
    const u1 = w / tile.wm;
    mb.face(LB, RB, RT, LT, n[0], 0, n[2], [0, v0, u1, v0, u1, v1, 0, v1]);
  }
}
export function roofTop(mb, fp, y, tile, seed, tint) {
  setTile(mb, tile, seed, tint);
  const P = [l2w(fp, -fp.hx, y, -fp.hz), l2w(fp, fp.hx, y, -fp.hz), l2w(fp, fp.hx, y, fp.hz), l2w(fp, -fp.hx, y, fp.hz)];
  const U = [-fp.hx / tile.wm, -fp.hz / tile.hm, fp.hx / tile.wm, -fp.hz / tile.hm, fp.hx / tile.wm, fp.hz / tile.hm, -fp.hx / tile.wm, fp.hz / tile.hm];
  mb.face(P[0], P[1], P[2], P[3], 0, 1, 0, U);
}
export function boxPart(mb, fp, y0, y1, wallTile, roof, vBase, seed, tint, roofTint) {
  walls(mb, fp, y0, y1, wallTile, vBase, seed, tint);
  if (roof) roofTop(mb, fp, y1, roof, seed, roofTint || tint);
}
// 切妻屋根（棟はローカル x 方向）
export function gable(mb, fp, y1, rise, oh, roofT, wallT, seed, roofTint, wallTint) {
  const hx = fp.hx + oh, hz = fp.hz + oh;
  const slope = rise / fp.hz;
  const ye = y1 - oh * slope;
  const len = Math.sqrt(hz * hz + (rise + oh * slope) ** 2);
  const ny = hz / len, nz = (rise + oh * slope) / len;
  setTile(mb, roofT, seed, roofTint);
  for (const sg of [1, -1]) {
    const A = l2w(fp, -hx, ye, sg * hz), B = l2w(fp, hx, ye, sg * hz), C = l2w(fp, hx, y1 + rise, 0), D = l2w(fp, -hx, y1 + rise, 0);
    const n = n2w(fp, 0, ny, sg * nz);
    const u = 2 * hx / roofT.wm, v = len / roofT.hm;
    mb.face(A, B, C, D, n[0], n[1], n[2], [0, 0, u, 0, u, v, 0, v]);
  }
  setTile(mb, wallT, seed, wallTint);
  for (const sg of [1, -1]) {
    const A = l2w(fp, sg * fp.hx, y1, -fp.hz), B = l2w(fp, sg * fp.hx, y1, fp.hz), C = l2w(fp, sg * fp.hx, y1 + rise, 0);
    const n = n2w(fp, sg, 0, 0);
    const v0 = 0.66, v1 = 0.66 + rise / wallT.hm;
    mb.triFace(A, B, C, n[0], 0, n[2], [0, v0, 2 * fp.hz / wallT.wm, v0, fp.hz / wallT.wm, v1]);
  }
}
export function minGround(fp, add = 0) {
  let m = Infinity;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
    const p = l2w(fp, a * fp.hx, 0, b * fp.hz);
    m = Math.min(m, smoothHeightAt(p[0], p[2]));
  }
  return m + add;
}

const PASTEL = [[0.95, 0.93, 0.88], [0.83, 0.88, 0.93], [0.93, 0.85, 0.78], [0.82, 0.9, 0.82], [0.95, 0.9, 0.75], [0.78, 0.78, 0.8], [0.9, 0.8, 0.82], [0.7, 0.76, 0.84]];
const ROOFC = [[0.45, 0.42, 0.4], [0.55, 0.32, 0.27], [0.32, 0.33, 0.36], [0.5, 0.45, 0.38], [0.3, 0.36, 0.42]];
const WHITE = [1, 1, 1];

// ---------------------------------------------------------------- マネージャー
export class ChunkManager {
  constructor(scene, M, geos, opts = {}) {
    this.scene = scene; this.M = M; this.P = geos.props; this.T = geos.trees;
    this.chunks = new Map();
    this.pool = new PropPool(scene); // 小物をまとめて描く
    this.radius = opts.radius || 620;
    this.stamp = 1;
    this.signalChunks = new Set();
    this.broken = new Set(); // 壊れた物（オンラインで元に戻すため）
    this.genTime = 0;
    this.foreign = new Map(); // 自分のチャンクの外にはみ出した当たり判定（曲がった道の壁・橋の欄干）
    // 軽量化: 画質ごとに、小物・細かい木・植え込みと路面の線を見せる距離
    this.propVis = opts.propVis || 270; this.treeHiR = opts.treeHiR || TREE_HI_R; this.detailVis = opts.detailVis || 300;
  }
  // チャンクの中身の見せる・隠す（距離で）
  showByDist(ch, d) {
    const hi = d < this.treeHiR;
    if (ch.treeHi !== hi) { ch.treeHi = hi; for (const m of ch.treeMeshes) m.visible = m.userData.hi === hi; }
    // 建物や山の陰に隠れているチャンクはまるごと描かない（cull）
    // 遠くの街と入れ替わる帯にかかる街区だけ、粒で消える素材にする（カメラと中心のずれのぶん 40m 早め）
    if (ch.base) { const lf = d + G * 1.42 + 40 > LOD.uLod.value.x; if (ch.lodF !== lf) { ch.lodF = ch.base.userData.lodF = lf; lodGroup(ch.base, lf); } }
    const show = !ch.occHidden && !ch.srvOnly; // srvOnly: オンラインのホストが、ほかの人のまわりの当たり判定のためだけに読んだチャンク（描かない）
    if (ch.base && ch.base.visible !== show) ch.base.visible = show;
    if (ch.props) { const pv = show && d < this.propVis; if (ch.props.visible !== pv) ch.props.visible = pv; }
    const dv = d < this.detailVis;
    if (ch.detailVis !== dv) { ch.detailVis = dv; for (const m of ch.details) m.visible = dv; }
  }
  key(cx, cz) { return (cx + 50000) * 100000 + (cz + 50000); }
  get(cx, cz) { return this.chunks.get(this.key(cx, cz)); }

  chunkDist(cx, cz, px, pz) {
    const dx = Math.max(cx * G - px, 0, px - (cx + 1) * G), dz = Math.max(cz * G - pz, 0, pz - (cz + 1) * G);
    return Math.sqrt(dx * dx + dz * dz);
  }

  // centers: オンラインのホストのとき、ほかの人の位置（{x, z}）。そのまわり srvR を当たり判定・小物つきで読みこむ（描かない）。
  // ホストがみんなのまわりの車・人を動かすので、建物・街灯などに正しく当たる
  update(px, pz, budgetMs = 6, centers = null) {
    const t0 = performance.now();
    // sr: ほかの人のまわりで読む半径。物理で動かす車はその人から 75m 以内、人は 170m くらいまでなので 190m（280m だと重かった）
    const r = this.radius, sr = this.srvR || 190, C = centers && centers.length ? centers : null;
    const dOther = (cx, cz) => { let m = Infinity; if (C) for (const c of C) { const d = this.chunkDist(cx, cz, c.x, c.z); if (d < m) m = d; } return m; };
    for (const ch of this.chunks.values()) {
      const d = this.chunkDist(ch.cx, ch.cz, px, pz), dO = dOther(ch.cx, ch.cz);
      ch.dist = d; ch.distO = dO;
      if (d > r + 60 && dO > sr + 60) { this.unload(ch); continue; }
      const so = d > r + 60;
      if (ch.srvOnly !== so) { ch.srvOnly = so; ch.occHidden = false; }
      if (ch.props && d > DROP_R && dO > DETAIL_R) this.dropProps(ch);
      this.showByDist(ch, d);
    }
    const R = Math.ceil(r / G), ccx = Math.floor(px / G), ccz = Math.floor(pz / G);
    const want = [];
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const cx = ccx + dx, cz = ccz + dz;
      const d = this.chunkDist(cx, cz, px, pz);
      if (d > r) continue;
      const ch = this.get(cx, cz);
      if (!ch) want.push([d, cx, cz, 0]);
      else if (!ch.props && d < Math.min(DETAIL_R, this.propVis + 40)) want.push([d + 30, cx, cz, 1]);
    }
    // ほかの人のまわり（自分のまわりより後回し）
    if (C) for (const c of C) {
      const R2 = Math.ceil(sr / G), ox = Math.floor(c.x / G), oz = Math.floor(c.z / G);
      for (let dz = -R2; dz <= R2; dz++) for (let dx = -R2; dx <= R2; dx++) {
        const cx = ox + dx, cz = oz + dz, d = this.chunkDist(cx, cz, c.x, c.z);
        if (d > sr || this.chunkDist(cx, cz, px, pz) <= r) continue;
        const ch = this.get(cx, cz);
        if (!ch) { if (!want.some((w) => w[1] === cx && w[2] === cz)) want.push([d + 150, cx, cz, 2]); }
        else if (!ch.props && d < 160) want.push([d + 180, cx, cz, 1]);
      }
    }
    want.sort((a, b) => a[0] - b[0]);
    let n = 0;
    for (const [d, cx, cz, kind] of want) {
      if (n > 0 && performance.now() - t0 > budgetMs && d > 60) break;
      if (kind === 0) this.load(cx, cz, d);
      else if (kind === 2) { const ch = this.load(cx, cz, 1e4, true); if (d - 150 < 160) this.buildProps(ch); this.showByDist(ch, 1e4); }
      else this.buildProps(this.get(cx, cz));
      n++;
    }
    this.missD = Infinity; for (let i = n; i < want.length; i++) if (want[i][3] === 0) { this.missD = want[i][0]; break; } // まだ読んでいないいちばん近い街区
    this.genTime = performance.now() - t0;
    return want.length;
  }

  load(cx, cz, d, srvOnly = false) {
    const ch = { cx, cz, dist: d, srvOnly, base: null, props: null, index: new StaticIndex(cx * G, cz * G), pindex: null, treeMeshes: [], treeHi: null, details: [], detailVis: null, lamps: [], signals: [], house: [], parkPaths: [] };
    this.chunks.set(this.key(cx, cz), ch);
    this.buildBase(ch);
    if (d < Math.min(DETAIL_R, this.propVis + 40)) this.buildProps(ch);
    this.showByDist(ch, d);
    return ch;
  }
  unload(ch) {
    if (this.onUnload) this.onUnload(ch); // 壊れた建物の形を覚える（wreck.js）
    this.dropProps(ch);
    if (ch.foreignKeys) for (const k of ch.foreignKeys) {
      const l = this.foreign.get(k); if (!l) continue;
      const r = l.filter((s) => s.owner !== ch);
      if (r.length) this.foreign.set(k, r); else this.foreign.delete(k);
    }
    if (ch.base) {
      this.scene.remove(ch.base);
      ch.base.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh && o.userData.own) o.geometry.dispose(); });
    }
    this.chunks.delete(this.key(ch.cx, ch.cz));
  }
  dropProps(ch) {
    for (const st of this.broken) if (st.chunk === ch) this.broken.delete(st);
    if (!ch.props) return;
    this.pool.drop(ch); ch.lensMeshes = null;
    ch.props = null; ch.pindex = null; ch.signals = [];
    this.signalChunks.delete(ch);
  }

  queryStatics(minX, minY, minZ, maxX, maxY, maxZ, cb) {
    const st = ++this.stamp;
    const x0 = Math.floor((minX - 12) / G), x1 = Math.floor((maxX + 12) / G);
    const z0 = Math.floor((minZ - 12) / G), z1 = Math.floor((maxZ + 12) / G);
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      const fl = this.foreign.get(this.key(cx, cz));
      if (fl) for (const s of fl) {
        if (s.stamp === st || s.dead) continue;
        s.stamp = st;
        if (s.maxX < minX || s.minX > maxX || s.maxZ < minZ || s.minZ > maxZ || s.maxY < minY || s.minY > maxY) continue;
        cb(s);
      }
      const ch = this.chunks.get(this.key(cx, cz));
      if (!ch) continue;
      ch.index.query(minX, minY, minZ, maxX, maxY, maxZ, st, cb);
      if (ch.pindex) ch.pindex.query(minX, minY, minZ, maxX, maxY, maxZ, st, cb);
    }
  }
  // 細い線分（カメラ用）が建物に当たる距離 (0..1)
  // pad: 建物の箱を太らせる量（カメラが壁にめり込まないように 0.4。弾は 0 で見た目どおり）
  // steel: 塔の鉄骨にも当たるか（弾だけ。カメラと見通しは通りぬける）
  segmentHit(ax, ay, az, bx, by, bz, pad = 0.4, steel = false) {
    let best = 1;
    const minX = Math.min(ax, bx), maxX = Math.max(ax, bx), minZ = Math.min(az, bz), maxZ = Math.max(az, bz);
    const minY = Math.min(ay, by), maxY = Math.max(ay, by);
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const test = (s) => {
      if (!s.building && !(steel && s.steel)) return;
      // 箱のローカル座標で slab テスト
      let t0 = 0, t1 = best;
      const ox = ax - s.c.x, oy = ay - s.c.y, oz = az - s.c.z;
      for (let k = 0; k < 3; k++) {
        const A = s.ax[k];
        const o = ox * A.x + oy * A.y + oz * A.z, d = dx * A.x + dy * A.y + dz * A.z, h = s.h[k] + pad;
        if (Math.abs(d) < 1e-9) { if (o < -h || o > h) return; continue; }
        let ta = (-h - o) / d, tb = (h - o) / d;
        if (ta > tb) { const t = ta; ta = tb; tb = t; }
        if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
        if (t0 > t1) return;
      }
      if (s.slope || s.tilt) { // ななめの面で切る: f(t) = 点の高さ − 上の面 ≤ pad
        const X = s.ax[0], Z = s.ax[2], lx = ox * X.x + oz * X.z, lz = ox * Z.x + oz * Z.z, vx = dx * X.x + dz * X.z, vz = dx * Z.x + dz * Z.z;
        const plane = (kx, kz, y, g) => { // g·(高さ − (y − kx·lx − kz·lz)) ≤ pad
          const a = g * (ay - y + kx * lx + kz * lz) - pad, b = g * (dy + kx * vx + kz * vz);
          if (Math.abs(b) < 1e-9) { if (a > 0) t0 = 2; return; }
          const t = -a / b; if (b > 0) { if (t < t1) t1 = t; } else if (t > t0) t0 = t;
        };
        if (s.tilt) { const T = s.tilt; plane(T.kx, T.kz, s.c.y + T.t / 2, 1); plane(T.kx, T.kz, s.c.y - T.t / 2, -1); }
        else { const [kx, kz] = s.slope; plane(0, kz, s.maxY, 1); plane(0, -kz, s.maxY, 1); if (kx) { plane(kx, 0, s.maxY, 1); plane(-kx, 0, s.maxY, 1); } }
        if (t0 > t1) return;
      }
      if (t0 < best) best = t0;
    };
    this.queryStatics(minX, minY, minZ, maxX, maxY, maxZ, test);
    // 倒れているとちゅうのビル（wreck.js）
    if (this.movers) for (const b of this.movers) {
      if (b.F && b.F.W.tw && b.F.W === this.inTw()) continue; // 塔の部屋の中にいる: 塊の箱の中なので、カメラを止めない
      if (b.max.x < minX || b.min.x > maxX || b.max.y < minY || b.min.y > maxY || b.max.z < minZ || b.min.z > maxZ) continue;
      for (const s of b.shapes) { _mv.c = s.wc; _mv.ax = b.ax; _mv.h = s.h; test(_mv); }
    }
    return best;
  }

  addMesh(grp, mb, mat, { cast = false, receive = true, normals = false } = {}) {
    if (mb.empty) return null;
    const m = new THREE.Mesh(mb.build(normals), grp.userData.lodF ? lodMat(mat) : mat);
    m.castShadow = cast; m.receiveShadow = receive; m.userData.own = true;
    m.matrixAutoUpdate = false;
    grp.add(m);
    return m;
  }
  addInstances(grp, geo, mat, list, { cast = true, receive = true, color = false, hi = null } = {}) {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      _q.setFromAxisAngle(_up, it.yaw || 0);
      _m.compose(_p.set(it.x - grp.position.x, it.y, it.z - grp.position.z), _q, _s.set(it.sx || it.s || 1, it.sy || it.s || 1, it.sz || it.s || 1));
      im.setMatrixAt(i, _m);
      if (color) im.setColorAt(i, _c.setRGB(it.r ?? 1, it.g ?? 1, it.b ?? 1));
      if (it.parts) it.parts.push({ mesh: im, index: i });
    }
    im.castShadow = cast; im.receiveShadow = receive;
    im.matrixAutoUpdate = false;
    im.computeBoundingSphere();
    if (hi !== null) im.userData.hi = hi;
    grp.add(im);
    return im;
  }

  // 遠くの街（farcity.js）用: 街区の建物の形だけを、本物と同じ手順で作る。{ bld, statics }
  farBlock(cx, cz, info) {
    const mk = (o) => { const b = new MeshBuilder(o); b.ox = cx * G; b.oz = cz * G; return b; };
    const B = { road: mk(), mark: mk(), walk: mk({ color: true }), ground: mk({ color: true, extra: 'wild', extraSize: 1 }), bld: mk({ color: true, extra: 'atile' }), water: mk({ extra: 'wd', extraSize: 1 }), neon: mk({ color: true }), brC: mk({ color: true }), brS: mk({ color: true }),
      trees: { dec0: [], dec1: [], con0: [], con1: [], bush: [] }, statics: [], ladders: [], R: rng(hashi(cx, cz, 1234)), far: true, plaza: null };
    const ch = { cx, cz, treeMeshes: [], details: [], lamps: [], signals: [], house: [], parkPaths: [] };
    this.buildBlock(ch, info, B); // 道は作らない（建物の形には関係しない）
    return B;
  }

  // ------------------------------------------------------------ 本体
  buildBase(ch) {
    const { cx, cz } = ch;
    const info = cellInfo(cx, cz);
    const x0 = cx * G, z0 = cz * G;
    const mk = (o) => { const b = new MeshBuilder(o); b.ox = x0; b.oz = z0; return b; };
    const B = {
      road: mk(), mark: mk(), walk: mk({ color: true }), ground: mk({ color: true, extra: 'wild', extraSize: 1 }),
      bld: mk({ color: true, extra: 'atile' }), water: mk({ extra: 'wd', extraSize: 1 }), neon: mk({ color: true }), brC: mk({ color: true }), brS: mk({ color: true }),
      trees: { dec0: [], dec1: [], con0: [], con1: [], bush: [] },
      statics: [], ladders: [], R: rng(hashi(cx, cz, 1234)),
    };
    this.buildRoads(ch, info, B);
    if (info.block) this.buildBlock(ch, info, B);
    else this.buildRural(ch, info, B);
    for (const w of ownedWalkways(cx, cz)) this.buildWalkway(B, w);

    const grp = new THREE.Group();
    grp.position.set(x0, 0, z0); grp.updateMatrix(); grp.matrixAutoUpdate = false;
    this.addMesh(grp, B.road, this.M.road, { normals: true });
    const mk1 = this.addMesh(grp, B.mark, this.M.roadMark, { normals: true }); if (mk1) ch.details.push(mk1);
    ch.mWalk = this.addMesh(grp, B.walk, this.M.walk, { cast: false });
    this.addMesh(grp, B.ground, this.M.ground);
    if (!B.brC.empty) { const bm = this.bridgeMats(); this.addMesh(grp, B.brC, bm.conc, { cast: true }); this.addMesh(grp, B.brS, bm.steel, { cast: true }); }
    ch.mBld = this.addMesh(grp, B.bld, this.M.building, { cast: true });
    ch.mNeon = this.addMesh(grp, B.neon, this.M.neon, { cast: false });
    // 壊せる建物（wreck.js）。屋上ヘリポートのビルは中を歩けるので壊れない
    const own = (s) => s.building && !s.deco && s.c.x > x0 && s.c.x < x0 + G && s.c.z > z0 && s.c.z < z0 + G;
    ch.blds = B.statics.filter((s) => own(s) && !s.heliport); ch.bldsX = B.statics.filter((s) => s.building && !s.deco && (s.heliport || !own(s))); ch.decos = B.statics.filter((s) => s.deco);
    if (B.tower) { ch.twS = B.tower; ch.blds.push(towerBox()); } // 街のシンボルの塔（towerwreck.js）
    ch.ladders = B.ladders.length ? B.ladders : null;
    if (this.M.water) { const wm = this.addMesh(grp, B.water, this.M.water, { receive: false }); if (wm) wm.renderOrder = 2; }
    const T = this.T, t = B.trees, FM = B.wild ? this.M.foliageWild : this.M.foliage;
    const push = (m) => { if (m) ch.treeMeshes.push(m); };
    push(this.addInstances(grp, T.dec[0], FM, t.dec0, { color: true, hi: true }));
    push(this.addInstances(grp, T.dec[1], FM, t.dec1, { color: true, hi: true }));
    push(this.addInstances(grp, T.con[0], FM, t.con0, { color: true, hi: true }));
    push(this.addInstances(grp, T.con[1], FM, t.con1, { color: true, hi: true }));
    push(this.addInstances(grp, T.decLo, FM, t.dec0.concat(t.dec1), { color: true, hi: false, cast: false }));
    push(this.addInstances(grp, T.conLo, FM, t.con0.concat(t.con1), { color: true, hi: false, cast: false }));
    const bu = this.addInstances(grp, T.bush, FM, t.bush, { color: true, cast: false }); if (bu) ch.details.push(bu);
    for (const s of B.statics) {
      const mx = (s.minX + s.maxX) / 2, mz = (s.minZ + s.maxZ) / 2;
      if (mx < x0 - 10 || mx > x0 + G + 10 || mz < z0 - 10 || mz > z0 + G + 10) {
        const k = this.key(Math.floor(mx / G), Math.floor(mz / G));
        s.owner = ch; let l = this.foreign.get(k); if (!l) this.foreign.set(k, l = []); l.push(s);
        (ch.foreignKeys || (ch.foreignKeys = new Set())).add(k);
      } else ch.index.add(s);
    }
    ch.base = grp;
    grp.userData.city = grp.userData.still = true; this.scene.add(grp);
    this.occInfo(ch, B, grp);
    if (this.onLoaded) this.onLoaded(ch);
  }

  // ------------------------------------------------------------ 隠れて見えない物を描かない（occlusion.js）
  // 高さの範囲・隠す物（建物の当たり箱）・地面（25m 角ごとの最低の高さ）を作っておく
  occInfo(ch, B, grp) {
    let y0 = Infinity, y1 = -Infinity;
    grp.traverse((o) => {
      if (!o.isMesh) return;
      let bb;
      if (o.isInstancedMesh) { o.computeBoundingBox(); bb = o.boundingBox; } else { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); bb = o.geometry.boundingBox; }
      if (bb && bb.min.y < y0) y0 = bb.min.y; if (bb && bb.max.y > y1) y1 = bb.max.y;
    });
    ch.ymin = (Number.isFinite(y0) ? y0 : 0) - 1; ch.ymax = (Number.isFinite(y1) ? y1 : 10) + 1;
    // 建物: 当たり箱を少し小さく（見た目より大きくならないように）
    const occ = [];
    for (const st of B.statics) {
      if (!st.building || st.deco || st.h[0] < 2 || st.h[2] < 2 || st.maxY - st.minY < 3.5) continue;
      const hx = st.h[0] - 0.4, hz = st.h[2] - 0.4, a = st.ax[0], c = st.ax[2];
      const xs = new Float32Array(4), zs = new Float32Array(4);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, w], k) => { xs[k] = st.c.x + a.x * hx * u + c.x * hz * w; zs[k] = st.c.z + a.z * hx * u + c.z * hz * w; });
      occ.push({ xs, zs, y0: st.minY + 0.3, y1: st.maxY - 0.4, s: st, x: st.c.x, z: st.c.z, r: Math.hypot(hx, hz) });
    }
    ch.occ = occ;
    // 地面: 三角形が重なる 25m 角すべての最低の高さ（地面・道・歩道・水面。穴やくぼみがあれば低くなる）
    const gm = new Float32Array(16).fill(Infinity);
    for (const mb of [B.ground, B.road, B.walk, B.water]) {
      const P = mb.p, I = mb.idx;
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
        const ymn = Math.min(P[a + 1], P[b + 1], P[c + 1]);
        const i0 = Math.max(0, Math.floor(Math.min(P[a], P[b], P[c]) / 25)), i1 = Math.min(3, Math.floor(Math.max(P[a], P[b], P[c]) / 25));
        const j0 = Math.max(0, Math.floor(Math.min(P[a + 2], P[b + 2], P[c + 2]) / 25)), j1 = Math.min(3, Math.floor(Math.max(P[a + 2], P[b + 2], P[c + 2]) / 25));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (ymn < gm[j * 4 + i]) gm[j * 4 + i] = ymn;
      }
    }
    ch.gmin = gm;
  }
  // 小物のまとまりの高さの範囲
  propsY(ch) {
    let y0 = ch.ymin, y1 = ch.ymax;
    for (const l of ch.plists || []) { if (l.y0 < y0) y0 = l.y0; if (l.y1 > y1) y1 = l.y1; }
    ch.pymin = y0 - 0.5; ch.pymax = y1 + 0.5;
  }
  // 地平線を作る（近くの建物と地面）→ チャンクごとに隠れているか。keep(box) が true のもの（影を落とすかもしれない）は隠さない
  cull(hz, px, pz, keep) {
    const XS = this._xs || (this._xs = new Float32Array(4)), ZS = this._zs || (this._zs = new Float32Array(4));
    for (const ch of this.chunks.values()) {
      ch._out = ch.srvOnly || hz.outside((ch.cx + 0.5) * G, (ch.cz + 0.5) * G, 85); // 画面に映らない方角のチャンクは調べない
      if (!ch.gmin || ch._out) continue;
      const dc = Math.hypot((ch.cx + 0.5) * G - hz.cx, (ch.cz + 0.5) * G - hz.cz);
      if (dc < 300) for (const o of ch.occ) if (!o.s.dead && !hz.outside(o.x, o.z, o.r)) hz.addOcc(o.xs, o.zs, o.y0, o.y1, false);
      if (dc < 520) {
        const x0 = ch.cx * G, z0 = ch.cz * G;
        if (dc > 240) {
          // 遠くの地面はチャンクまるごと 1 つ（いちばん低い所の高さ）
          let y = Infinity; for (let k = 0; k < 16; k++) if (ch.gmin[k] < y) y = ch.gmin[k];
          if (!Number.isFinite(y) || ch.gmin.some((v) => !Number.isFinite(v))) continue;
          XS[0] = XS[3] = x0; XS[1] = XS[2] = x0 + G; ZS[0] = ZS[1] = z0; ZS[2] = ZS[3] = z0 + G;
          hz.addOcc(XS, ZS, 0, y - 0.3, true);
          continue;
        }
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
          const y = ch.gmin[j * 4 + i];
          if (!Number.isFinite(y) || hz.outside(x0 + i * 25 + 12.5, z0 + j * 25 + 12.5, 17.7)) continue;
          XS[0] = XS[3] = x0 + i * 25; XS[1] = XS[2] = x0 + i * 25 + 25; ZS[0] = ZS[1] = z0 + j * 25; ZS[2] = ZS[3] = z0 + j * 25 + 25;
          hz.addOcc(XS, ZS, 0, y - 0.3, true);
        }
      }
    }
    let n = 0;
    for (const ch of this.chunks.values()) {
      const [x0, z0, x1, z1] = ch.box;
      let h = false;
      if (ch.gmin && ch.dist > 20 && !ch._out) {
        const y0 = ch.props ? Math.min(ch.ymin, ch.pymin ?? ch.ymin) : ch.ymin, y1 = ch.props ? Math.max(ch.ymax, ch.pymax ?? ch.ymax) : ch.ymax;
        h = hz.hidden(x0, x1, z0, z1, y0, y1) && !keep(x0, x1, y0, y1, z0, z1);
      }
      if (h) n++;
      if (ch.occHidden !== h) { ch.occHidden = h; this.showByDist(ch, ch.dist, true); }
    }
    return n;
  }
  uncull() { for (const ch of this.chunks.values()) if (ch.occHidden) { ch.occHidden = false; this.showByDist(ch, ch.dist, true); } }

  // ------------------------------------------------------------ 道路
  buildRoads(ch, info, B) {
    const { cx, cz } = ch;
    ch.box = [cx * G - 8, cz * G - 8, cx * G + G + 8, cz * G + G + 8]; // 遮蔽の判定に使う広さ（曲がった道は区画の外へはみ出す）
    for (const [a, i, k] of ownedSegs(cx, cz)) {
      this.roadSegment(B, a, i, k);
      if (lineClass(i) <= 1) for (let q = 0; q <= 4; q++) {
        const s0 = nodeS(a, i, k), s = s0 + (nodeS(a, i, k + 1) - s0) * q / 4, o = i * G + lineOffset(a, i, s), x = a === 0 ? o : s, z = a === 0 ? s : o, b = ch.box;
        b[0] = Math.min(b[0], x - 12); b[1] = Math.min(b[1], z - 12); b[2] = Math.max(b[2], x + 12); b[3] = Math.max(b[3], z + 12);
      }
    }
    for (const [nx, nz] of ownedNodes(cx, cz)) { if (nodeCrossing(nx, nz)) this.intersection(B, nx, nz); else { const e = roadEnd(nx, nz); if (e) buildRoadEnd(B, e, makeStatic); } }
  }
  roadSegment(B, a, i, k) {
    const cls = lineClass(i), Rd = ROADS[cls], hw = Rd.hw;
    const n0 = nodeS(a, i, k), n1 = nodeS(a, i, k + 1), s0 = n0 + nodeClear(a, i, k), s1 = n1 - nodeClear(a, i, k + 1);
    if (s1 - s0 < 0.5) return;
    let wig = false;
    if (cls <= 1) for (let f = 0.1; f < 1; f += 0.2) if (lineOffset(a, i, n0 + (n1 - n0) * f) !== 0) { wig = true; break; }
    const n = Math.max(2, Math.ceil((s1 - s0) / (wig ? 3.5 : 6)));
    const cols = cls === 0 ? 5 : 3;
    const mb = B.road, base = mb.count;
    const rows = [];
    for (let t = 0; t <= n; t++) {
      const s = s0 + (s1 - s0) * t / n;
      const off = wig ? lineOffset(a, i, s) : 0, sl = wig ? lineSlope(a, i, s) : 0;
      const inv = 1 / Math.sqrt(1 + sl * sl);
      const tx = a === 0 ? sl * inv : inv, tz = a === 0 ? inv : sl * inv;
      const rx = -tz, rz = tx;
      const cxw = a === 0 ? i * G + off : s, czw = a === 0 ? s : i * G + off;
      rows.push([cxw, czw, rx, rz]);
      for (let c = 0; c < cols; c++) {
        const f = c / (cols - 1), o = -hw + 2 * hw * f;
        const x = cxw + rx * o, z = czw + rz * o;
        mb.v(x, roadHeight(x, z) + 0.03, z, 0, 1, 0, roadU(cls, f), s / ROAD_V_M);
      }
    }
    for (let t = 0; t < n; t++) for (let c = 0; c < cols - 1; c++) {
      const A = base + t * cols + c;
      mb.quad(A, A + 1, A + cols + 1, A + cols);
    }
    this.bridge(B, rows, hw, cls);
    // 中央分離帯（コンクリート壁）。横断歩道のある交差点の手前では切る
    const zebraAt = (kk) => { const ncx = a === 0 ? i : kk, ncz = a === 0 ? kk : i; return nodeCrossing(ncx, ncz) && urban(ncx * G, ncz * G) >= 0.36; };
    const m0 = s0 + (zebraAt(k) ? 4.6 : 0), m1 = s1 - (zebraAt(k + 1) ? 4.6 : 0);
    if (cls === 0 && m1 - m0 > 6) {
      const w = B.walk; w.col = [0.82, 0.8, 0.76];
      const hb = 0.27, ht = 0.85;
      let prev = null;
      const nm = Math.max(2, Math.ceil((m1 - m0) / (wig ? 3.5 : 6)));
      const mrows = [];
      for (let t = 0; t <= nm; t++) {
        const sm = m0 + (m1 - m0) * t / nm;
        const off = wig ? lineOffset(a, i, sm) : 0, sl = wig ? lineSlope(a, i, sm) : 0;
        const inv = 1 / Math.sqrt(1 + sl * sl);
        const tx = a === 0 ? sl * inv : inv, tz = a === 0 ? inv : sl * inv;
        mrows.push([a === 0 ? i * G + off : sm, a === 0 ? sm : i * G + off, -tz, tx]);
      }
      for (let t = 0; t <= nm; t++) {
        const [x, z, rx, rz] = mrows[t];
        const y = roadHeight(x, z);
        const cur = { L: [x - rx * hb, y, z - rz * hb], R: [x + rx * hb, y, z + rz * hb], LT: [x - rx * hb * 0.5, y + ht, z - rz * hb * 0.5], RT: [x + rx * hb * 0.5, y + ht, z + rz * hb * 0.5], x, z, y };
        if (prev) {
          const s = (t - 1) * 2;
          w.face(prev.L, cur.L, cur.LT, prev.LT, -rx, 0.3, -rz, [s, 0, s + 2, 0, s + 2, 0.3, s, 0.3]);
          w.face(prev.R, cur.R, cur.RT, prev.RT, rx, 0.3, rz, [s, 0, s + 2, 0, s + 2, 0.3, s, 0.3]);
          w.face(prev.LT, cur.LT, cur.RT, prev.RT, 0, 1, 0, [s, 0, s + 2, 0, s + 2, 0.1, s, 0.1]);
          const mx = (prev.x + cur.x) / 2, mz = (prev.z + cur.z) / 2, len = Math.hypot(cur.x - prev.x, cur.z - prev.z);
          const yaw = Math.atan2(cur.x - prev.x, cur.z - prev.z);
          B.statics.push(makeStatic(mx, (prev.y + cur.y) / 2 + 0.4, mz, hb, 0.6, len / 2 + 0.05, yaw, { barrier: true, friction: 0.3 }));
        }
        prev = cur;
      }
      // 端の面
      for (const e of [mrows[0], mrows[nm]]) {
        const [x, z, rx, rz] = e; const y = roadHeight(x, z);
        const dirS = e === mrows[0] ? -1 : 1;
        w.face([x - rx * hb, y, z - rz * hb], [x + rx * hb, y, z + rz * hb], [x + rx * hb * 0.5, y + ht, z + rz * hb * 0.5], [x - rx * hb * 0.5, y + ht, z - rz * hb * 0.5], rz * dirS * 0 + (a === 0 ? 0 : dirS), 0, a === 0 ? dirS : 0, [0, 0, 1, 0, 1, 0.3, 0, 0.3]);
      }
    }
  }
  // 橋: 道の下の地面が低い（川・湖・谷）ところに、桁の側面・裏・欄干・橋脚をつける
  bridge(B, rows, hw, cls) {
    const n = rows.length;
    const deck = [], under = [];
    let any = false;
    for (let t = 0; t < n; t++) {
      const [x, z] = rows[t];
      const y = roadHeight(x, z) + 0.03;
      let lo = smoothHeightAt(x, z, true);
      const w = waterAt(x, z); if (w) lo = Math.min(lo, w.level);
      deck.push(y); under.push(lo);
      if (lo < y - 1.4) any = true;
    }
    if (!any) return;
    // 鋼のけた（I 型）を並べた橋: コンクリートの床版と壁高欄・鋼の手すり・横つなぎ・支承・橋脚・橋台・伸縮継ぎ目
    const C = B.brC, S = B.brS, PW = 0.32, SL = -0.38, GB = -1.5, isB = (t) => t >= 0 && t < n && under[t] < deck[t] - 1.4, on = (t) => (isB(t) || isB(t + 1)) && (isB(t - 1) || isB(t) || isB(t + 2));
    const CON = [0.93, 0.92, 0.89], PAINTS = [[0.1, 0.19, 0.17], [0.13, 0.19, 0.25], [0.15, 0.065, 0.035], [0.27, 0.29, 0.29]], PT = PAINTS[Math.floor(hash01(Math.round(rows[0][0] / 600), Math.round(rows[0][1] / 600), 733) * 4)], DK = PT.map((v) => v * 0.72), STEEL = [0.62, 0.64, 0.65];
    const ng = Math.max(3, Math.round((hw * 2 - 2) / 2.6) + 1), gir = Array.from({ length: ng }, (_, k) => -(hw - 1.1) + (hw - 1.1) * 2 * k / (ng - 1));
    const acc = [0]; for (let t = 1; t < n; t++) acc.push(acc[t - 1] + Math.hypot(rows[t][0] - rows[t - 1][0], rows[t][1] - rows[t - 1][1]));
    const V = (t, o, h, d = 0) => { const [x, z, rx, rz] = rows[t]; return [x + rx * o + rz * d, deck[t] + h, z + rz * o - rx * d]; }; // d: 線に沿って
    // t〜t+1 の間に、横断面の線分 (o0,h0)-(o1,h1) を引きのばす。u 横向き・v 上向きの法線
    const strip = (mb, t, o0, h0, o1, h1, u, v, col) => { const [, , rx, rz] = rows[t], l = Math.hypot(o1 - o0, h1 - h0), a = acc[t], b = acc[t + 1]; mb.col = col; mb.face(V(t, o0, h0), V(t + 1, o0, h0), V(t + 1, o1, h1), V(t, o1, h1), rx * u, v, rz * u, [a, h0, b, h0, b, h0 + l, a, h0 + l]); };
    // t の位置に置く箱（横 o0〜o1・高さ h0〜h1・線に沿って d0〜d1）
    const box = (mb, t, o0, o1, h0, h1, d0, d1, col, faces = 'tblrfk') => {
      const [, , rx, rz] = rows[t], P = (o, h, d) => V(t, o, h, d), f = (A, Bp, Cp, D, nx, ny, nz, w, h) => mb.face(A, Bp, Cp, D, nx, ny, nz, [0, 0, w, 0, w, h, 0, h]); mb.col = col;
      if (faces.includes('t')) f(P(o0, h1, d0), P(o1, h1, d0), P(o1, h1, d1), P(o0, h1, d1), 0, 1, 0, o1 - o0, d1 - d0);
      if (faces.includes('b')) f(P(o0, h0, d0), P(o1, h0, d0), P(o1, h0, d1), P(o0, h0, d1), 0, -1, 0, o1 - o0, d1 - d0);
      if (faces.includes('l')) f(P(o0, h0, d0), P(o0, h0, d1), P(o0, h1, d1), P(o0, h1, d0), -rx, 0, -rz, d1 - d0, h1 - h0);
      if (faces.includes('r')) f(P(o1, h0, d0), P(o1, h0, d1), P(o1, h1, d1), P(o1, h1, d0), rx, 0, rz, d1 - d0, h1 - h0);
      if (faces.includes('f')) f(P(o0, h0, d1), P(o1, h0, d1), P(o1, h1, d1), P(o0, h1, d1), rz, 0, -rx, o1 - o0, h1 - h0);
      if (faces.includes('k')) f(P(o0, h0, d0), P(o1, h0, d0), P(o1, h1, d0), P(o0, h1, d0), -rz, 0, rx, o1 - o0, h1 - h0);
    };
    const joint = (t) => { box(S, t, -hw + PW, hw - PW, 0, 0.012, -0.14, 0.14, [0.09, 0.09, 0.095], 't'); for (const d of [-0.17, 0.14]) box(S, t, -hw + PW, hw - PW, 0, 0.016, d, d + 0.03, [0.4, 0.4, 0.4], 't'); };
    let lastPier = -99;
    for (let t = 0; t < n - 1; t++) {
      if (!on(t)) continue;
      const [x0, z0, rx0, rz0] = rows[t], [x1, z1, rx1, rz1] = rows[t + 1], seg = acc[t + 1] - acc[t], y0 = deck[t], y1 = deck[t + 1];
      for (const sd of [-1, 1]) {
        const o = sd * hw, i = sd * (hw - PW);
        // 壁高欄（内側は下が広い）と床版のふち
        strip(C, t, o, SL, o, 0.72, sd, 0, CON); strip(C, t, i, 0, i + sd * 0.07, 0.2, -sd, 0.35, [0.86, 0.85, 0.82]); strip(C, t, i + sd * 0.07, 0.2, o - sd * 0.17, 0.72, -sd, 0.12, CON); strip(C, t, o - sd * 0.17, 0.72, o, 0.72, 0, 1, [1, 0.99, 0.96]);
        strip(C, t, o, SL, sd * (hw - 1.1), SL - 0.14, 0, -1, [0.72, 0.71, 0.69]);
        // 鋼の手すり
        for (const [a, b, u, v] of [[-0.04, 0.95, -1, 0], [0.04, 0.95, 1, 0]]) strip(S, t, o - sd * 0.09 + a, b, o - sd * 0.09 + a, b + 0.08, u, v, STEEL);
        strip(S, t, o - sd * 0.09 - 0.04, 1.03, o - sd * 0.09 + 0.04, 1.03, 0, 1, STEEL);
        for (let d = 0; d < seg - 0.5; d += seg / Math.max(1, Math.round(seg / 2))) box(S, t, o - sd * 0.09 - 0.03, o - sd * 0.09 + 0.03, 0.72, 0.96, d - 0.03, d + 0.03, STEEL, 'lrfk');
        const mx = (x0 + rx0 * (o + i) / 2 + x1 + rx1 * (o + i) / 2) / 2, mz = (z0 + rz0 * (o + i) / 2 + z1 + rz1 * (o + i) / 2) / 2;
        B.statics.push(makeStatic(mx, (y0 + y1) / 2 + 0.5, mz, PW / 2, 0.6, seg / 2 + 0.05, Math.atan2(x1 - x0, z1 - z0), { barrier: true, friction: 0.3 }));
      }
      strip(C, t, -(hw - 1.1), SL - 0.14, hw - 1.1, SL - 0.14, 0, -1, [0.68, 0.67, 0.65]); // 床版の裏
      gir.forEach((g, k) => { // けた
        strip(S, t, g - 0.02, GB, g - 0.02, SL - 0.14, -1, 0, PT); strip(S, t, g + 0.02, GB, g + 0.02, SL - 0.14, 1, 0, PT);
        strip(S, t, g - 0.22, GB, g + 0.22, GB, 0, -1, DK); strip(S, t, g - 0.22, GB + 0.04, g + 0.22, GB + 0.04, 0, 1, PT); strip(S, t, g - 0.22, GB, g - 0.22, GB + 0.04, -1, 0, PT); strip(S, t, g + 0.22, GB, g + 0.22, GB + 0.04, 1, 0, PT);
        if (!k || k === ng - 1) for (const d of [0, seg / 2]) box(S, t, k ? g + 0.02 : g - 0.18, k ? g + 0.18 : g - 0.02, GB + 0.04, SL - 0.14, d - 0.015, d + 0.015, PT, 'lrfk'); // 補剛材
        if (k) { box(S, t, gir[k - 1] + 0.02, g - 0.02, GB + 0.25, GB + 0.4, -0.05, 0.05, DK, 'bfk'); box(S, t, gir[k - 1] + 0.02, g - 0.02, SL - 0.45, SL - 0.3, -0.05, 0.05, DK, 'bfk'); }
      });
      // 橋台（橋のはし）
      for (const [q, e] of [[t, -1], [t + 1, 1]]) if (!on(e < 0 ? t - 1 : t + 1)) { const lo = Math.min(under[q], deck[q] - 1.6) - 2 - deck[q]; box(C, q, -hw - 0.1, hw + 0.1, lo, GB - 0.12, e < 0 ? -0.2 : -1.2, e < 0 ? 1.2 : 0.2, CON, 'tlrfk'); box(C, q, -hw - 0.1, hw + 0.1, GB - 0.2, SL, e < 0 ? -0.2 : -0.1, e < 0 ? 0.1 : 0.2, CON, 'lrfk'); joint(q); }
      // 橋脚: 張り出しばりと柱、けたの下の支承
      if (isB(t) && acc[t] - lastPier > 26 && under[t] < deck[t] - 3) {
        lastPier = acc[t]; const lo = under[t] - 2.5 - deck[t], ph = Math.min(hw * 0.75, 5), top = GB - 0.16, ce = hw - 0.6, k = Math.min(1.5, Math.max(0.5, top - lo - 2.6));
        for (const g of gir) box(S, t, g - 0.25, g + 0.25, top, GB, -0.25, 0.25, [0.16, 0.16, 0.17], 'lrfk');
        box(C, t, -ce, ce, top - 0.6, top, -0.95, 0.95, CON, 'tlrfk'); // はり
        for (const sd of [-1, 1]) for (const d of [-0.95, 0.95]) { const [, , rx, rz] = rows[t]; C.col = CON; C.face(V(t, 0, top - 0.6, d), V(t, sd * ce, top - 0.6, d), V(t, sd * ph * 0.62, top - 0.6 - k, d), V(t, 0, top - 0.6 - k, d), rz * d, 0, -rx * d, [0, k, ce, k, ph * 0.62, 0, 0, 0]); }
        for (const sd of [-1, 1]) { const [, , rx, rz] = rows[t], u = sd * k, v = -(ce - ph * 0.62), l = Math.hypot(u, v); C.col = [0.78, 0.77, 0.74]; C.face(V(t, sd * ce, top - 0.6, -0.95), V(t, sd * ce, top - 0.6, 0.95), V(t, sd * ph * 0.62, top - 0.6 - k, 0.95), V(t, sd * ph * 0.62, top - 0.6 - k, -0.95), rx * u / l, v / l, rz * u / l, [0, 0, 1.9, 0, 1.9, l, 0, l]); }
        box(C, t, -ph * 0.62, ph * 0.62, lo, top - 0.6 - k, -0.8, 0.8, CON, 'lrfk'); box(C, t, -ph * 0.62 - 0.35, ph * 0.62 + 0.35, lo, under[t] + 0.35 - deck[t], -1.15, 1.15, [0.7, 0.69, 0.66], 'tlrfk'); // 柱と、水ぎわの根固め
        this.addBuildingStatic(B, { x: x0, z: z0, hx: ph, hz: 0.8, yaw: Math.atan2(rx0, rz0) }, under[t] - 2.5, y0 - 1.25);
      }
    }
  }
  // 橋の上の交差点: 厚い床版・4 本の柱・道のない側の壁高欄
  bridgeNode(B, x, z, X0, X1, Z0, Z1, A) {
    const Y = (px, pz) => roadHeight(px, pz) + 0.03, low = (px, pz) => { let h = smoothHeightAt(px, pz, true); const w = waterAt(px, pz); if (w) h = Math.min(h, w.level); return h; };
    const c = [[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z1]], y = c.map(([a, b]) => Y(a, b)), lo = Math.min(...c.map(([a, b]) => low(a, b)), low(x, z)), yc = Y(x, z);
    if (lo > yc - 1.4) return;
    const C = B.brC, S = B.brS, T = 1.5, CON = [0.93, 0.92, 0.89], nrm = [[0, -1], [1, 0], [0, 1], [-1, 0]], arm = [A.S, A.E, A.N, A.W];
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4, a = c[k], b = c[j], [nx, nz] = nrm[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]), P = (q, h, d) => [q ? b[0] - nx * d : a[0] - nx * d, (q ? y[j] : y[k]) + h, q ? b[1] - nz * d : a[1] - nz * d], F = (mb, h0, h1, d, g, col) => { mb.col = col; mb.face(P(0, h0, d), P(1, h0, d), P(1, h1, d), P(0, h1, d), nx * g, 0, nz * g, [0, h0, L, h0, L, h1, 0, h1]); }, H = (mb, h, d0, d1, g, col) => { mb.col = col; mb.face(P(0, h, d0), P(1, h, d0), P(1, h, d1), P(0, h, d1), 0, g, 0, [0, 0, L, 0, L, d1 - d0, 0, d1 - d0]); };
      F(C, -T, arm[k] ? -0.02 : 0.72, 0, 1, CON); if (arm[k]) continue;
      F(C, 0, 0.72, 0.28, -1, CON); H(C, 0.72, 0, 0.28, 1, [1, 0.99, 0.96]);
      for (const [d, g] of [[0.05, 1], [0.13, -1]]) F(S, 0.95, 1.03, d, g, [0.62, 0.64, 0.65]); H(S, 1.03, 0.05, 0.13, 1, [0.62, 0.64, 0.65]);
      B.statics.push(makeStatic((a[0] + b[0]) / 2 - nx * 0.16, (y[k] + y[j]) / 2 + 0.5, (a[1] + b[1]) / 2 - nz * 0.16, 0.16, 0.6, L / 2, Math.atan2(b[0] - a[0], b[1] - a[1]), { barrier: true, friction: 0.3 }));
    }
    C.col = [0.72, 0.71, 0.69]; C.face(...c.map(([a, b], k) => [a, y[k] - T, b]), 0, -1, 0, [X0, Z0, X1, Z0, X1, Z1, X0, Z1]);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const px = x + u * (X1 - X0) * 0.32, pz = z + v * (Z1 - Z0) * 0.32, g = low(px, pz); if (g > yc - 2) continue;
      const box = (h, y0, y1, col) => { C.col = col; for (const [nx, nz] of nrm) { const q = (e, yy) => [px + nx * h + nz * h * e, yy, pz + nz * h + nx * h * e]; C.face(q(-1, y0), q(1, y0), q(1, y1), q(-1, y1), nx, 0, nz, [0, y0, h * 2, y0, h * 2, y1, 0, y1]); } };
      box(0.6, g - 2.5, yc - T + 0.2, CON); box(0.95, yc - T - 0.45, yc - T + 0.2, [0.85, 0.84, 0.81]); C.face([px - 0.95, yc - T - 0.45, pz - 0.95], [px + 0.95, yc - T - 0.45, pz - 0.95], [px + 0.95, yc - T - 0.45, pz + 0.95], [px - 0.95, yc - T - 0.45, pz + 0.95], 0, -1, 0, [0, 0, 2, 0, 2, 2, 0, 2]);
      this.addBuildingStatic(B, { x: px, z: pz, hx: 0.6, hz: 0.6, yaw: 0 }, g - 2.5, yc - 1.4);
    }
  }
  intersection(B, cx, cz) {
    const hwV = ROADS[lineClass(cx)].hw, hwH = ROADS[lineClass(cz)].hw;
    const np = nodePos(cx, cz), X0 = np.x - hwV, X1 = np.x + hwV, Z0 = np.z - hwH, Z1 = np.z + hwH;
    const mb = B.road, n = 4, base = mb.count;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = X0 + (X1 - X0) * i / n, z = Z0 + (Z1 - Z0) * j / n;
      mb.v(x, roadHeight(x, z) + 0.03, z, 0, 1, 0, roadU('plain', i / n), z / ROAD_V_M);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const A = base + j * (n + 1) + i;
      mb.quad(A, A + n + 1, A + n + 2, A + 1);
    }
    const A = nodeArms(cx, cz);
    this.bridgeNode(B, np.x, np.z, X0, X1, Z0, Z1, A);
    const u = urban(cx * G, cz * G);
    if (u < 0.36) return;
    const mk = B.mark;
    const strip = (xa, xb, za, zb, alongX, col, uRep) => {
      // alongX: 縞（u方向）が x に沿う
      const nn = 4, b0 = mk.count;
      for (let j = 0; j <= 1; j++) for (let i = 0; i <= nn; i++) {
        const f = i / nn;
        const x = alongX ? xa + (xb - xa) * f : xa + (xb - xa) * j;
        const z = alongX ? za + (zb - za) * j : za + (zb - za) * f;
        mk.v(x, roadHeight(x, z) + 0.045, z, 0, 1, 0, col === 'stop' ? roadU('stop', 0.5) : roadU(col, f), j * 0.999 + 0.0005);
      }
      for (let i = 0; i < nn; i++) {
        const a0 = b0 + i, b1 = b0 + i + 1, c1 = b0 + nn + 2 + i, d0 = b0 + nn + 1 + i;
        // 上向きになるよう巻きを判定
        const P = mk.p; const ox = mk.ox, oz = mk.oz;
        const ax = P[a0 * 3], az = P[a0 * 3 + 2], bx = P[b1 * 3], bz = P[b1 * 3 + 2], dx = P[d0 * 3], dz = P[d0 * 3 + 2];
        const cy = (bz - az) * (dx - ax) - (bx - ax) * (dz - az);
        if (cy > 0) mk.quad(a0, b1, c1, d0); else mk.quad(a0, d0, c1, b1);
      }
    };
    const R = ROADS[lineClass(cx)], H = ROADS[lineClass(cz)];
    if (A.N) { strip(X0, X1, Z1 + 0.6, Z1 + 3.6, true, 'zebra'); strip(cx * G + R.median, cx * G + hwV - R.edge, Z1 + 3.9, Z1 + 4.35, true, 'stop'); }
    if (A.S) { strip(X0, X1, Z0 - 3.6, Z0 - 0.6, true, 'zebra'); strip(cx * G - hwV + R.edge, cx * G - R.median, Z0 - 4.35, Z0 - 3.9, true, 'stop'); }
    if (A.E) { strip(X1 + 0.6, X1 + 3.6, Z0, Z1, false, 'zebra'); strip(X1 + 3.9, X1 + 4.35, cz * G - hwH + H.edge, cz * G - H.median, false, 'stop'); }
    if (A.W) { strip(X0 - 3.6, X0 - 0.6, Z0, Z1, false, 'zebra'); strip(X0 - 4.35, X0 - 3.9, cz * G + H.median, cz * G + hwH - H.edge, false, 'stop'); }
  }

  // 12m のマスでは地面の形を追えない街区か（川・湖の岸、空港のふち）
  rough(b, u) {
    if (u > 0.36 && !airfieldAt((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, 330)) return false;
    const n = 8, sx = (b.x1 - b.x0) / n, sz = (b.z1 - b.z0) / n, H = (i, j) => smoothHeightAt(b.x0 + i * sx, b.z0 + j * sz);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (Math.abs(H(i + 0.5, j + 0.5) - (H(i, j) + H(i + 1, j) + H(i, j + 1) + H(i + 1, j + 1)) / 4) > 0.1) return true;
    return false;
  }
  // ------------------------------------------------------------ 街区
  buildBlock(ch, info, B) {
    const b = info.block, R = B.R;
    const pond = info.park ? pondAt(ch.cx, ch.cz) : null;
    const gs = pond ? 1.8 : this.rough(b, info.u) ? 2.5 : 12;
    const grid = (a0, a1, s0, s1) => {
      const L = [a0]; if (s0) L.push(a0 + s0);
      const i0 = a0 + s0, i1 = a1 - s1, n = Math.max(1, Math.round((i1 - i0) / gs));
      for (let k = 1; k < n; k++) L.push(i0 + (i1 - i0) * k / n);
      if (s1) L.push(a1 - s1); L.push(a1); return L;
    };
    const sw = b.sw;
    let xs = grid(b.x0, b.x1, b.W ? sw : 0, b.E ? sw : 0), zs = grid(b.z0, b.z1, b.S ? sw : 0, b.N ? sw : 0);
    // 地下鉄の入口などの穴: 格子にその辺を足して、中のマスを描かない
    const holes = [...groundHoles.filter((h) => h.x1 > b.x0 && h.x0 < b.x1 && h.z1 > b.z0 && h.z0 < b.z1), ...poolsOf(info.cx, info.cz)];
    if (holes.length) {
      const addL = (L, vs, a0, a1) => { for (const v of vs) if (v > a0 + 0.05 && v < a1 - 0.05) L.push(v); return [...new Set(L)].sort((p, q) => p - q); };
      xs = addL(xs, holes.flatMap((h) => [h.x0, h.x1]), b.x0, b.x1);
      zs = addL(zs, holes.flatMap((h) => [h.z0, h.z1]), b.z0, b.z1);
    }
    const hgt = (x, z) => smoothHeightAt(x, z) + CURB;
    const lawnCol = [0.2, 0.36, 0.12];
    const ds = info.dist, fc = info.fac;
    const plaza = ds === 'ind' || ds === 'port' || fc === 'gas' || fc === 'parking' || fc === 'super' || fc === 'mall' ? [0.62, 0.62, 0.6]
      : ds === 'old' ? [0.93, 0.85, 0.74] : ds === 'ent' ? [0.8, 0.78, 0.8] : info.type === 3 ? [0.96, 0.95, 0.93] : [0.9, 0.88, 0.85];
    B.plaza = plaza; // 遠くの街（farBlock）は、地面を色だけで描くので細かい面を作らない
    if (!B.far) for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
      const xa = xs[i], xb = xs[i + 1], za = zs[j], zb = zs[j + 1];
      const mx = (xa + xb) / 2, mz = (za + zb) / 2;
      if (holes.length && holes.some((h) => mx > h.x0 && mx < h.x1 && mz > h.z0 && mz < h.z1)) continue;
      const inWalk = (b.W && mx - b.x0 < sw) || (b.E && b.x1 - mx < sw) || (b.S && mz - b.z0 < sw) || (b.N && b.z1 - mz < sw);
      let mb, us;
      if (inWalk || !info.lawn) { mb = B.walk; mb.col = inWalk ? WHITE : plaza; us = 3; }
      else {
        mb = B.ground; mb.col = lawnCol; us = 8;
        if (pond && Math.hypot(mx - pond.x, mz - pond.z) < blobR(pond, Math.atan2(mz - pond.z, mx - pond.x)) * 1.12 + 0.6) { const g = hgt(mx, mz); if (g < pond.L + 0.4) mb.col = g < pond.L - 0.1 ? [0.24, 0.23, 0.18] : [0.42, 0.4, 0.32]; }
      }
      mb.face([xa, hgt(xa, za), za], [xb, hgt(xb, za), za], [xb, hgt(xb, zb), zb], [xa, hgt(xa, zb), zb], 0, 1, 0,
        [xa / us, za / us, xb / us, za / us, xb / us, zb / us, xa / us, zb / us]);
    }
    // 縁石の立ち上がり
    const w = B.walk; w.col = [0.85, 0.84, 0.82];
    const curb = (xa, za, xb, zb, nx, nz) => {
      if (B.far) return;
      const len = Math.hypot(xb - xa, zb - za), n = Math.max(1, Math.ceil(len / 10));
      for (let k = 0; k < n; k++) {
        const f0 = k / n, f1 = (k + 1) / n;
        const x0 = xa + (xb - xa) * f0, z0 = za + (zb - za) * f0, x1 = xa + (xb - xa) * f1, z1 = za + (zb - za) * f1;
        const g0 = smoothHeightAt(x0, z0), g1 = smoothHeightAt(x1, z1);
        w.face([x0, g0 - 0.08, z0], [x1, g1 - 0.08, z1], [x1, g1 + CURB, z1], [x0, g0 + CURB, z0], nx, 0, nz, [f0 * len / 3, 0, f1 * len / 3, 0, f1 * len / 3, 0.07, f0 * len / 3, 0.07]);
      }
    };
    if (b.cW) curb(b.x0, b.z0, b.x0, b.z1, -1, 0);
    if (b.cE) curb(b.x1, b.z0, b.x1, b.z1, 1, 0);
    if (b.cS) curb(b.x0, b.z0, b.x1, b.z0, 0, -1);
    if (b.cN) curb(b.x0, b.z1, b.x1, b.z1, 0, 1);

    const ir = { x0: b.x0 + (b.W ? sw : 0) + 0.5, x1: b.x1 - (b.E ? sw : 0) - 0.5, z0: b.z0 + (b.S ? sw : 0) + 0.5, z1: b.z1 - (b.N ? sw : 0) - 0.5 };
    const shop = this.shopOf ? this.shopOf(info.cx, info.cz) : null; setShop(shop && shop.kind !== 'ms' ? shop : null); // 入れる店の看板（signs.js）
    if (info.park) this.park(ch, info, B, ir);
    else if (info.fac && this.facility(ch, info, B, ir)) { /* 施設 */ }
    else switch (info.dist) {
      case 'cbd': this.downtown(ch, info, B, ir); break;
      case 'old': this.oldtown(ch, info, B, ir); break;
      case 'ent': this.entertain(ch, info, B, ir); break;
      case 'ind': this.industrial(ch, info, B, ir); break;
      case 'port': this.port(ch, info, B, ir); break;
      case 'danchi': this.danchi(ch, info, B, ir); break;
      case 'rich': this.richHomes(ch, info, B, ir); break;
      case 'dense': this.denseHomes(ch, info, B, ir); break;
      case 'resort': this.resort(ch, info, B, ir); break;
      default:
        if (info.type === 3) this.downtown(ch, info, B, ir);
        else if (info.type === 2) this.midrise(ch, info, B, ir);
        else this.suburb(ch, info, B, ir);
    }
    this.railCut(B);
    if (shop) shopSigns(B, shop, b, makeStatic);
    setShop(null);
  }
  // 高架線が道から離れて街区を横切る所（bores.js の曲がり）: 線路にかかる建物と木を丸ごと取り除く
  // 建てたあとに取るので、乱数の順番が変わらず、ほかの建物はそのまま
  railCut(B) {
    const M = 7.5, all = B.statics.filter((s) => s.building && !s.deco), hit = new Set(); // M: 線路の中心から建物まであける幅
    const local = (s, x, z) => { const dx = x - s.c.x, dz = z - s.c.z; return [Math.abs(dx * s.ax[0].x + dz * s.ax[0].z) - s.h[0], Math.abs(dx * s.ax[2].x + dz * s.ax[2].z) - s.h[2]]; };
    const inside = (s, x, z, e) => { const q = local(s, x, z); return q[0] < e && q[1] < e; };
    for (const s of all) {
      const nx = Math.max(1, Math.ceil(s.h[0] / 3)), nz = Math.max(1, Math.ceil(s.h[2] / 3));
      for (let i = -nx; i <= nx && !hit.has(s); i++) for (let k = -nz; k <= nz; k++) {
        const u = s.h[0] * i / nx, v = s.h[2] * k / nz;
        if (railClear(s.c.x + s.ax[0].x * u + s.ax[2].x * v, s.c.z + s.ax[0].z * u + s.ax[2].z * v, M)) { hit.add(s); break; }
      }
    }
    for (const k of Object.keys(B.trees)) if (B.trees[k].some((t) => railClear(t.x, t.z, 7))) B.trees[k] = B.trees[k].filter((t) => !railClear(t.x, t.z, 7));
    if (B.statics.some((s) => s.tree && railClear(s.c.x, s.c.z, 7))) B.statics = B.statics.filter((s) => !(s.tree && railClear(s.c.x, s.c.z, 7)));
    if (!hit.size) return;
    for (let n = -1; n !== hit.size;) { n = hit.size; for (const s of all) if (!hit.has(s)) for (const h of hit) if (inside(h, s.c.x, s.c.z, 0) || inside(s, h.c.x, h.c.z, 0)) { hit.add(s); break; } } // 低層部と塔は一緒に
    const keep = all.filter((s) => !hit.has(s)), gone = (x, z, ix = x, iz = z) => { for (const s of hit) if (inside(s, ix, iz, 0)) return true; for (const s of keep) if (inside(s, x, z, 0.06)) return false; for (const s of hit) if (inside(s, x, z, 2.2)) return true; return false; };
    for (const m of [B.bld, B.neon, B.walk]) { // walk: 階の間の帯・屋上の縁も入っている（地面の面は残す）
      const I = m.idx, P = m.p, o = [];
      for (let q = 0; q < I.length; q += 3) {
        const a = I[q] * 3, c = I[q + 1] * 3, d = I[q + 2] * 3;
        // 面の 0.5m 内側の点で、どの建物の物かを決める（隣とくっついた壁・はみ出した屋上の縁）
        const x = (P[a] + P[c] + P[d]) / 3 + m.ox, z = (P[a + 2] + P[c + 2] + P[d + 2]) / 3 + m.oz;
        if (m === B.walk && Math.min(P[a + 1], P[c + 1], P[d + 1]) < smoothHeightAt(x, z) + CURB + 0.5) { o.push(I[q], I[q + 1], I[q + 2]); continue; }
        if (!gone(x, z, x - m.n[a] * 0.5, z - m.n[a + 2] * 0.5)) o.push(I[q], I[q + 1], I[q + 2]);
      }
      m.idx = o;
    }
    B.statics = B.statics.filter((s) => !hit.has(s) && !((s.building || s.deco) && gone(s.c.x, s.c.z)));
    B.ladders = B.ladders.filter((l) => !gone(l.x, l.z));
  }

  // ------------------------------------------------------------ 歩道橋・展望台（形は walkways.js）。材質は道路の橋と同じ
  buildWalkway(B, w) {
    const C = B.brC, S = B.brS, CON = [0.93, 0.92, 0.89], LOW = [0.78, 0.77, 0.74], FLOOR = [0.62, 0.61, 0.59], PT = [0.075, 0.2, 0.165], DK = PT.map((v) => v * 0.7), BAR = [0.3, 0.42, 0.38];
    const ST = (x0, x1, y0, y1, z0, z1) => { if (y1 - y0 < 0.02) return; B.statics.push(makeStatic((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, 0, { walkway: true, friction: 0.4 })); };
    // 箱（絵の大きさは m 単位）。f: t 上 b 下 l −x r +x k −z f +z
    const box = (mb, x0, x1, y0, y1, z0, z1, col, f = 'tblrfk') => {
      mb.col = col;
      if (f.includes('t')) mb.face([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], 0, 1, 0, [x0, z0, x1, z0, x1, z1, x0, z1]);
      if (f.includes('b')) mb.face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, -1, 0, [x0, z0, x1, z0, x1, z1, x0, z1]);
      if (f.includes('l')) mb.face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], -1, 0, 0, [z0, y0, z1, y0, z1, y1, z0, y1]);
      if (f.includes('r')) mb.face([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], 1, 0, 0, [z0, y0, z1, y0, z1, y1, z0, y1]);
      if (f.includes('k')) mb.face([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], 0, 0, -1, [x0, y0, x1, y0, x1, y1, x0, y1]);
      if (f.includes('f')) mb.face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1, [x0, y0, x1, y0, x1, y1, x0, y1]);
    };
    // 格子の手すり: 足もとの点 p → q（ななめも可）。当たり箱は別に作る
    const fence = (p, q) => {
      const dx = q[0] - p[0], dz = q[2] - p[2], l = Math.hypot(dx, dz); if (l < 0.15) return; const tx = dx / l, tz = dz / l, nx = -tz, nz = tx, sl = (q[1] - p[1]) / l, UV = [0, 0, 1, 0, 1, 1, 0, 1];
      const V = (a, h, o) => [p[0] + tx * a + nx * o, p[1] + sl * a + h, p[2] + tz * a + nz * o];
      const side = (a0, a1, h0, h1, o) => { for (const g of [1, -1]) S.face(V(a0, h0, o * g), V(a1, h0, o * g), V(a1, h1, o * g), V(a0, h1, o * g), nx * g, 0, nz * g, UV); };
      S.col = PT; side(0, l, 1.02, 1.09, 0.035); S.face(V(0, 1.09, -0.035), V(l, 1.09, -0.035), V(l, 1.09, 0.035), V(0, 1.09, 0.035), 0, 1, 0, UV); side(0, l, 0.09, 0.13, 0.02);
      const np = Math.max(1, Math.round(l / 2)); for (let k = 0; k <= np; k++) { const a = Math.min(l - 0.03, Math.max(0.03, l * k / np)); side(a - 0.03, a + 0.03, 0, 1.03, 0.03); for (const g of [1, -1]) S.face(V(a + g * 0.03, 0, -0.03), V(a + g * 0.03, 0, 0.03), V(a + g * 0.03, 1.03, 0.03), V(a + g * 0.03, 1.03, -0.03), tx * g, 0, tz * g, UV); }
      S.col = BAR; const nb = Math.round(l / 0.2); for (let k = 1; k < nb; k++) { const a = l * k / nb; side(a - 0.011, a + 0.011, 0.13, 1.02, 0.008); }
    };
    // 階段（部品 p: ax にそって ya → yb）。低い所はコンクリートの壁、高い所は鋼のけたで支えて下があく
    const stair = (p) => {
      const X = p.ax === 'x', L = X ? p.x1 - p.x0 : p.z1 - p.z0, n = Math.max(3, Math.ceil(Math.abs(p.yb - p.ya) / 0.18)), at = (t) => p.ya + (p.yb - p.ya) * t, gLow = Math.min(p.ya, p.yb) - 0.25;
      const s0 = X ? p.z0 : p.x0, s1 = X ? p.z1 : p.x1, a0 = X ? p.x0 : p.z0, P3 = (al, sd, y) => (X ? [al, y, sd] : [sd, y, al]), up = p.yb > p.ya, dn = up ? -1 : 1; // dn: 下りる向き
      const cross = (mb, l0, l1, y0, y1, nl, ny) => mb.face(P3(l0, s0, y0), P3(l1, s0, y1), P3(l1, s1, y1), P3(l0, s1, y0), X ? nl : 0, ny, X ? 0 : nl, [l0, s0, l1, s0, l1, s1, l0, s1]);
      const flank = (mb, sd, sg, l0, l1, y00, y10, y11, y01) => mb.face(P3(l0, sd, y00), P3(l1, sd, y10), P3(l1, sd, y11), P3(l0, sd, y01), X ? 0 : sg, 0, X ? sg : 0, [l0, y00, l1, y10, l1, y11, l0, y01]);
      const h = Math.abs(p.yb - p.ya) / n;
      for (let j = 0; j < n; j++) {
        const t0 = j / n, t1 = (j + 1) / n, y = at((t0 + t1) / 2), l0 = a0 + L * t0, l1 = a0 + L * t1, e = up ? l0 : l1; // e: 段の手前（低い側）のふち
        C.col = FLOOR; cross(C, l0, l1, y, y, 0, 1); S.col = [0.6, 0.45, 0.08]; cross(S, e - dn * 0.01, e - dn * 0.055, y + 0.004, y + 0.004, 0, 1); // 踏み面とすべり止め
        C.col = LOW; C.face(P3(e, s0, y - h * 1.6), P3(e, s1, y - h * 1.6), P3(e, s1, y), P3(e, s0, y), X ? dn : 0, 0, X ? 0 : dn, [s0, 0, s1, 0, s1, h, s0, h]); // けこみ
      }
      // 横のけた（段をかくす）と裏
      const D = 0.4;
      for (const [sd, g] of [[s0, -1], [s1, 1]]) {
        S.col = PT; flank(S, sd + g * 0.02, g, a0, a0 + L, p.ya - D, p.yb - D, p.yb + 0.14, p.ya + 0.14); flank(S, sd - g * 0.02, -g, a0, a0 + L, p.ya - 0.05, p.yb - 0.05, p.yb + 0.14, p.ya + 0.14);
        S.face(P3(a0, sd - g * 0.02, p.ya + 0.14), P3(a0 + L, sd - g * 0.02, p.yb + 0.14), P3(a0 + L, sd + g * 0.02, p.yb + 0.14), P3(a0, sd + g * 0.02, p.ya + 0.14), 0, 1, 0, [0, 0, 1, 0, 1, 1, 0, 1]);
        fence(P3(a0, sd, p.ya + 0.12), P3(a0 + L, sd, p.yb + 0.12));
      }
      S.col = DK; cross(S, a0, a0 + L, p.ya - D, p.yb - D, 0, -1);
      // 低い所の壁（高さ 2.3m まで）と、まん中の柱
      const tw = Math.min(1, 2.3 / Math.abs(p.yb - p.ya)), lo = up ? a0 : a0 + L, le = lo - dn * L * tw, yl = Math.min(p.ya, p.yb), yh = yl + Math.abs(p.yb - p.ya) * tw;
      C.col = CON; for (const [sd, g] of [[s0 + 0.03, -1], [s1 - 0.03, 1]]) flank(C, sd, g, lo, le, gLow, gLow, yh - D + 0.05, yl); C.face(P3(le, s0 + 0.03, gLow), P3(le, s1 - 0.03, gLow), P3(le, s1 - 0.03, yh - D + 0.05), P3(le, s0 + 0.03, yh - D + 0.05), X ? -dn : 0, 0, X ? 0 : -dn, [s0, gLow, s1, gLow, s1, yh, s0, yh]);
      C.face(P3(lo, s0, gLow), P3(lo, s1, gLow), P3(lo, s1, yl + h / 2), P3(lo, s0, yl + h / 2), X ? dn : 0, 0, X ? 0 : dn, [s0, 0, s1, 0, s1, 0.3, s0, 0.3]);
      if (Math.abs(p.yb - p.ya) > 4) { const tc = 0.76, lc = lo - dn * L * tc, yc = yl + Math.abs(p.yb - p.ya) * tc - D, m = (s0 + s1) / 2, bx = (a, b, y0, y1, hs, col, f) => (X ? box(C, lc - a, lc + b, y0, y1, m - hs, m + hs, col, f) : box(C, m - hs, m + hs, y0, y1, lc - a, lc + b, col, f)); bx(0.18, 0.18, gLow, yc + 0.1, 0.22, CON, 'lrfk'); bx(0.24, 0.24, yc - 0.32, yc - 0.02, 0.62, CON, 'blrfk'); if (X) ST(lc - 0.18, lc + 0.18, gLow, yc, m - 0.22, m + 0.22); else ST(m - 0.22, m + 0.22, gLow, yc, lc - 0.18, lc + 0.18); }
      // 当たり: 下の詰まった部分（低いところは歩いて上がれるので作らない。高いところは階段の厚みだけ）と手すり
      const m = 6;
      for (let j = 0; j < m; j++) {
        const t0 = j / m, t1 = (j + 1) / m, l0 = a0 + L * t0, l1 = a0 + L * t1, lw = Math.min(at(t0), at(t1)), hi = Math.max(at(t0), at(t1));
        if (lw - gLow > 0.7) { const y0 = lw - gLow > 2.5 ? lw - 0.5 : gLow; if (X) ST(l0, l1, y0, lw - 0.05, s0, s1); else ST(s0, s1, y0, lw - 0.05, l0, l1); }
        for (const sd of [s0, s1]) { if (X) ST(l0, l1, lw + 0.05, hi + 1.05, sd - 0.06, sd + 0.06); else ST(sd - 0.06, sd + 0.06, lw + 0.05, hi + 1.05, l0, l1); }
      }
    };
    // まっすぐな手すり: 格子と当たり箱
    const rail = (x0, x1, z0, z1, y) => { ST(x0, x1, y, y + 1.1, z0, z1); if (x1 - x0 > z1 - z0) fence([x0, y, (z0 + z1) / 2], [x1, y, (z0 + z1) / 2]); else fence([(x0 + x1) / 2, y, z0], [(x0 + x1) / 2, y, z1]); };
    if (w.kind === 'bridge') {
      const { a, uE, uW, vm, dh, SW, Yd } = w, R = (u0, u1, v0, v1) => (a === 0 ? [Math.min(u0, u1), Math.max(u0, u1), Math.min(v0, v1), Math.max(v0, v1)] : [Math.min(v0, v1), Math.max(v0, v1), Math.min(u0, u1), Math.max(u0, u1)]);
      const UF = { t: 't', b: 'b', l: a ? 'k' : 'l', r: a ? 'f' : 'r', k: a ? 'l' : 'k', f: a ? 'r' : 'f' }; // l/r: 道を横切る向き, k/f: 道にそう向き
      const bx = (mb, u0, u1, y0, y1, v0, v1, col, f = 'tblrfk') => { const [x0, x1, z0, z1] = R(u0, u1, v0, v1); box(mb, x0, x1, Yd + y0, Yd + y1, z0, z1, col, [...f].map((q) => UF[q]).join('')); };
      const rl = (u0, u1, v0, v1) => { const [x0, x1, z0, z1] = R(u0, u1, v0, v1); rail(x0, x1, z0, z1, Yd); }, uA = uW - SW / 2, uB = uE + SW / 2;
      // 床版と、その下の鋼のけた・横つなぎ・補剛材
      { const [x0, x1, z0, z1] = R(uA, uB, vm - dh, vm + dh); ST(x0, x1, Yd - 0.6, Yd, z0, z1); }
      bx(C, uA, uB, -0.18, 0, vm - dh, vm + dh, FLOOR, 't'); bx(C, uA, uB, -0.18, 0, vm - dh, vm + dh, CON, 'blrfk');
      for (const g of [-1, 1]) {
        const v = vm + g * (dh - 0.16); bx(S, uA + 0.1, uB - 0.1, -0.6, -0.18, v - 0.015, v + 0.015, PT, 'kflr'); bx(S, uA + 0.1, uB - 0.1, -0.62, -0.58, v - 0.12, v + 0.12, DK, 'tbkflr');
        for (let u = uA + 1.2; u < uB - 0.4; u += 1.6) bx(S, u - 0.012, u + 0.012, -0.58, -0.18, g > 0 ? v + 0.015 : v - 0.11, g > 0 ? v + 0.11 : v - 0.015, PT, 'lrkf');
      }
      for (let u = uA + 1.2; u < uB - 0.4; u += 3.2) bx(S, u - 0.05, u + 0.05, -0.48, -0.32, vm - dh + 0.18, vm + dh - 0.18, DK, 'blr');
      const t = 0.08; // 手すり（階段の口をあける）
      rl(uA, uE - SW / 2, vm + dh - t, vm + dh); rl(uW + SW / 2, uB, vm - dh, vm - dh + t); rl(uA, uA + t, vm - dh, vm + dh); rl(uB - t, uB, vm - dh, vm + dh);
      // 道の上の看板（両面、当たりなし）
      const uc = w.uc, hw = w.hw;
      for (const g of [1, -1]) { const v = vm + g * (dh + 0.02); if (a === 0) roadBoard(B.neon, uc, v, 0, g, hw - 1, Yd - 0.55, Yd + 0.35); else roadBoard(B.neon, v, uc, g, 0, hw - 1, Yd - 0.55, Yd + 0.35); }
      // 橋脚（歩道の上）: 柱・はり・根元
      for (const u of [uE, uW]) {
        const [px, , pz] = a === 0 ? [u, 0, vm] : [vm, 0, u], g = smoothHeightAt(px, pz) + CURB - Yd;
        bx(C, u - 0.26, u + 0.26, g - 0.2, -0.95, vm - 0.42, vm + 0.42, CON, 'lrkf'); bx(C, u - 0.34, u + 0.34, -0.97, -0.62, vm - dh + 0.05, vm + dh - 0.05, CON, 'tblrkf'); bx(C, u - 0.36, u + 0.36, g - 0.2, g + 0.12, vm - 0.52, vm + 0.52, LOW, 'tlrkf');
        const [x0, x1, z0, z1] = R(u - 0.26, u + 0.26, vm - 0.42, vm + 0.42); ST(x0, x1, Yd + g - 0.2, Yd - 0.6, z0, z1);
      }
      stair(w.pieces[1]); stair(w.pieces[2]);
    } else {
      const { px, pz, hs, Y, sx, xa, zs0, zs1, g } = w;
      box(C, px - hs, px + hs, Y - 0.25, Y, pz - hs, pz + hs, FLOOR, 't'); box(C, px - hs, px + hs, Y - 0.25, Y, pz - hs, pz + hs, CON, 'blrfk'); ST(px - hs, px + hs, Y - 0.4, Y, pz - hs, pz + hs);
      for (const q of [-1, 0, 1]) { box(S, px - hs + 0.1, px + hs - 0.1, Y - 0.5, Y - 0.25, pz + q * (hs - 0.4) - 0.07, pz + q * (hs - 0.4) + 0.07, PT, 'blrfk'); }
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const cxp = px + dx * (hs - 0.4), czp = pz + dz * (hs - 0.4), rxp = px + dx * (hs - 0.14), rzp = pz + dz * (hs - 0.14);
        box(C, cxp - 0.25, cxp + 0.25, g - 0.2, Y - 0.5, czp - 0.25, czp + 0.25, CON, 'lrfk'); ST(cxp - 0.25, cxp + 0.25, g - 0.2, Y - 0.4, czp - 0.25, czp + 0.25);
        box(S, rxp - 0.07, rxp + 0.07, Y, Y + 2.6, rzp - 0.07, rzp + 0.07, PT, 'lrfk'); ST(rxp - 0.07, rxp + 0.07, Y, Y + 2.6, rzp - 0.07, rzp + 0.07); // 屋根の柱は角に寄せる（階段の口をふさがない）
      }
      { // 四角すいの屋根
        const e = hs + 0.45, y0 = Y + 2.6, y1 = Y + 3.9; this.roof(B, { x: px, z: pz, hx: e, hz: e, yaw: 0 }, y0 + 0.12, y1 - y0 - 0.12, 0, true);
        const TL = [0.2, 0.1, 0.065]; box(S, px - e, px + e, y0, y0 + 0.12, pz - e, pz + e, [0.12, 0.07, 0.05], 'lrfk'); box(S, px - e, px + e, y0, y0 + 0.12, pz - e, pz + e, [0.5, 0.42, 0.33], 'b');
        const top = [px, y1, pz], q = [[-e, -e], [e, -e], [e, e], [-e, e]].map(([x, z]) => [px + x, y0 + 0.12, pz + z]), l = Math.hypot(e, y1 - y0); S.col = TL;
        q.forEach((c, k) => { const d = q[(k + 1) % 4], n = [[0, -1], [1, 0], [0, 1], [-1, 0]][k]; S.triFace(c, d, top, n[0] * (y1 - y0) / l, e / l, n[1] * (y1 - y0) / l, [0, 0, 1, 0, 0.5, 1]); });
      }
      const t = 0.08;
      // 手すり: 階段の口（x = xa の辺、z が zs0〜zs1）をあける
      rail(px - hs, px + hs, pz - hs, pz - hs + t, Y); rail(px - hs, px + hs, pz + hs - t, pz + hs, Y);
      const xo = px - sx * hs; // 階段のない辺
      rail(Math.min(xo, xo + sx * t), Math.max(xo, xo + sx * t), pz - hs, pz + hs, Y);
      const za = Math.min(zs0, zs1), zb = Math.max(zs0, zs1), x1r = Math.min(xa, xa - sx * t), x2r = Math.max(xa, xa - sx * t);
      if (za - (pz - hs) > 0.2) rail(x1r, x2r, pz - hs, za, Y);
      if (pz + hs - zb > 0.2) rail(x1r, x2r, zb, pz + hs, Y);
      stair(w.pieces[1]);
    }
  }

  addBuildingStatic(B, fp, y0, y1) {
    B.statics.push(makeStatic(fp.x, (y0 + y1) / 2, fp.z, fp.hx, (y1 - y0) / 2, fp.hz, fp.yaw, { building: true }));
  }
  // 屋上の設備・柱・ひさしなどの小さな部分。建物の本体（壊れ方・遠くの箱・隠れ判定）には数えない
  deco(B, fp, y0, y1, extra) {
    if (y1 - y0 < 0.02) return null;
    const s = makeStatic(fp.x, (y0 + y1) / 2, fp.z, fp.hx, (y1 - y0) / 2, fp.hz, fp.yaw || 0, { building: true, deco: true, ...extra });
    B.statics.push(s); return s;
  }
  // gable()・pyramid() と同じ形の屋根
  roof(B, fp, y1, rise, oh, pyr = false) {
    const kz = rise / fp.hz, y0 = y1 - oh * kz;
    shaped(this.deco(B, { ...fp, hx: fp.hx + oh, hz: fp.hz + oh }, y0, y1 + rise, { slope: [pyr ? rise / fp.hx : 0, kz] }));
  }
  // 円柱（タンク・煙突）: 向きを変えた細長い箱を重ねて、ほぼ丸にする
  round(B, x, z, r, y0, y1) {
    const n = r > 2 ? 6 : 4, a = Math.PI / n / 2, R = r * 1.01;
    for (let k = 0; k < n; k++) this.deco(B, { x, z, hx: R * Math.cos(a), hz: R * Math.sin(a), yaw: k * Math.PI / n }, y0, y1);
  }

  downtown(ch, info, B, ir) {
    const R = B.R;
    const lots = [];
    const split = (x0, x1, z0, z1, d) => {
      const w = x1 - x0, h = z1 - z0;
      if (d < 3 && (w > 46 || h > 46) && R() < 0.92) {
        if (w > h) { const m = x0 + w * (0.38 + R() * 0.24); split(x0, m, z0, z1, d + 1); split(m, x1, z0, z1, d + 1); }
        else { const m = z0 + h * (0.38 + R() * 0.24); split(x0, x1, z0, m, d + 1); split(x0, x1, m, z1, d + 1); }
      } else lots.push([x0, x1, z0, z1]);
    };
    split(ir.x0, ir.x1, ir.z0, ir.z1, 0);
    const hmax = 45 + 190 * smooth(0.7, 0.97, info.u);
    for (const [x0, x1, z0, z1] of lots) {
      const m = 0.6 + R() * 1.4;
      const fp = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2 - m, hz: (z1 - z0) / 2 - m, yaw: 0 };
      if (fp.hx < 4 || fp.hz < 4) continue;
      const H = 20 + Math.pow(R(), 1.6) * hmax;
      const yb = minGround(fp, CURB) - 0.6;
      const styles = [TILE.GLASS, TILE.GLASS, TILE.OFFICE, TILE.DARK, TILE.WHITE, TILE.GLASS];
      const st = styles[Math.floor(R() * styles.length)];
      const seed = R() * 100;
      const tint = st === TILE.GLASS ? [0.85 + R() * 0.2, 0.9 + R() * 0.15, 0.95 + R() * 0.1] : [0.92 + R() * 0.1, 0.92 + R() * 0.08, 0.9 + R() * 0.08];
      let top = fp, topY = yb + H, pod = 0; const s0 = B.statics.length;
      if (H > 45 && fp.hx > 9 && fp.hz > 9) {
        const ph = 9 + R() * 6; pod = ph;
        boxPart(B.bld, fp, yb, yb + 5.1, TILE.SHOP, null, yb + 0.6, seed, WHITE);
        shopfronts(B, fp, yb + 4.28, yb + 5.05, ir, seed, 0.6);
        boxPart(B.bld, fp, yb + 5.1, yb + ph, R() < 0.5 ? TILE.CONCRETE : TILE.OFFICE, TILE.ROOF, yb, seed, [0.9, 0.88, 0.85], WHITE);
        this.addBuildingStatic(B, fp, yb, yb + ph);
        const ins = 2.5 + R() * 4;
        const tw = { x: fp.x + (R() - 0.5) * 3, z: fp.z + (R() - 0.5) * 3, hx: Math.max(6, fp.hx - ins), hz: Math.max(6, fp.hz - ins), yaw: 0 };
        if (H > 100 && R() < 0.65) {
          const yc = yb + H * (0.72 + R() * 0.12);
          boxPart(B.bld, tw, yb + ph, yc, st, TILE.ROOF, yb, seed, tint, WHITE);
          const cr = { x: tw.x, z: tw.z, hx: Math.max(5, tw.hx - 2 - R() * 3), hz: Math.max(5, tw.hz - 2 - R() * 3), yaw: 0 };
          boxPart(B.bld, cr, yc, yb + H, st, TILE.ROOF, yb, seed, tint, WHITE);
          this.addBuildingStatic(B, tw, yb + ph, yc); this.addBuildingStatic(B, cr, yc, yb + H);
          top = cr;
        } else {
          boxPart(B.bld, tw, yb + ph, yb + H, st, TILE.ROOF, yb, seed, tint, WHITE);
          this.addBuildingStatic(B, tw, yb + ph, yb + H);
          top = tw;
        }
      } else {
        boxPart(B.bld, fp, yb, yb + 5.1, TILE.SHOP, null, yb + 0.6, seed, WHITE);
        shopfronts(B, fp, yb + 4.28, yb + 5.05, ir, seed, 0.6);
        boxPart(B.bld, fp, yb + 5.1, yb + H, st, TILE.ROOF, yb, seed, tint, WHITE);
        this.addBuildingStatic(B, fp, yb, yb + H);
      }
      // 屋上設備
      const nm = 1 + Math.floor(R() * 3);
      for (let k = 0; k < nm; k++) {
        const s = { x: top.x + (R() - 0.5) * top.hx, z: top.z + (R() - 0.5) * top.hz, hx: 1.5 + R() * 2.5, hz: 1.5 + R() * 2.5, yaw: 0 };
        s.hx = Math.min(s.hx, top.hx * 0.45); s.hz = Math.min(s.hz, top.hz * 0.45);
        const ym = topY + 2 + R() * 3;
        boxPart(B.bld, s, topY, ym, TILE.MECH, TILE.ROOF, topY, seed, [0.9, 0.9, 0.92], WHITE); this.deco(B, s, topY, ym);
      }
      // 隣の敷地との隙間の壁に、屋上までの梯子（高すぎないビルの一部）。低層部のあるビルは 2 本に分ける
      if (H < 100 && ladderRoll(fp.x, fp.z, 1) < 0.55) {
        const S = []; if (x0 > ir.x0 + 1) S.push([-1, 0]); if (x1 < ir.x1 - 1) S.push([1, 0]); if (z0 > ir.z0 + 1) S.push([0, -1]); if (z1 < ir.z1 - 1) S.push([0, 1]);
        if (S.length) {
          const sd = S[Math.floor(ladderRoll(fp.x, fp.z, 2) * S.length)], t = (ladderRoll(fp.x, fp.z, 3) - 0.5) * 0.9, L = [];
          if (pod) { L.push(wallLadder(fp, sd, t, null, yb + pod, B.statics[s0])); L.push(wallLadder(top, sd, t * 0.6, yb + pod, topY, B.statics[s0 + 1], decoNear(B.statics, s0, topY))); }
          else L.push(wallLadder(fp, sd, t, null, topY, B.statics[s0], decoNear(B.statics, s0, topY)));
          if (L.every(Boolean)) B.ladders.push(...L);
        }
      }
      if (H > 140 && R() < 0.5) {
        const a = { x: top.x, z: top.z, hx: 0.4, hz: 0.4, yaw: 0 };
        const ya = topY + 12 + R() * 25;
        boxPart(B.bld, a, topY, ya, TILE.METAL, TILE.METAL, topY, seed, [0.4, 0.4, 0.42]); this.deco(B, a, topY, ya);
      }
    }
  }

  midrise(ch, info, B, ir) {
    const R = B.R;
    const D = 13 + R() * 5;
    const rows = [];
    const W = ir.x1 - ir.x0, Hh = ir.z1 - ir.z0;
    if (Hh > 2 * D + 6 && W > 2 * D + 6) {
      rows.push([ir.x0, ir.x1, ir.z0, ir.z0 + D, 'x']); rows.push([ir.x0, ir.x1, ir.z1 - D, ir.z1, 'x']);
      rows.push([ir.x0, ir.x0 + D, ir.z0 + D, ir.z1 - D, 'z']); rows.push([ir.x1 - D, ir.x1, ir.z0 + D, ir.z1 - D, 'z']);
    } else rows.push([ir.x0, ir.x1, ir.z0, ir.z1, W > Hh ? 'x' : 'z']);
    const hm = 12 + 22 * smooth(0.5, 0.7, info.u);
    const styles = [TILE.BRICK, TILE.BRICK, TILE.STUCCO, TILE.STUCCO, TILE.OFFICE, TILE.WHITE, TILE.DARK, TILE.PARKING];
    for (const [x0, x1, z0, z1, ax] of rows) {
      const len = ax === 'x' ? x1 - x0 : z1 - z0;
      let p = 0;
      while (p < len - 6) {
        let w = 12 + R() * 16; if (len - p - w < 10) w = len - p;
        if (R() < 0.08) { p += w; continue; }
        const a0 = p, q0 = p + w < len - 1 && ladderRoll(x0 + p, z0 + w, 4) < 0.3, a1 = p + w - (q0 ? 1.8 : 0.3); p += w; // q0: 隣との間に路地を空けて、その壁に梯子を付ける
        const fp = ax === 'x'
          ? { x: x0 + (a0 + a1) / 2, z: (z0 + z1) / 2, hx: (a1 - a0) / 2, hz: (z1 - z0) / 2, yaw: 0 }
          : { x: (x0 + x1) / 2, z: z0 + (a0 + a1) / 2, hx: (x1 - x0) / 2, hz: (a1 - a0) / 2, yaw: 0 };
        if (fp.hx < 3 || fp.hz < 3) continue;
        const s0 = B.statics.length;
        const H = 8 + Math.pow(R(), 1.3) * hm;
        const yb = minGround(fp, CURB) - 0.6;
        const st = styles[Math.floor(R() * styles.length)];
        const seed = R() * 100;
        const tint = [0.9 + R() * 0.12, 0.88 + R() * 0.12, 0.86 + R() * 0.12];
        if (R() < 0.7 && st !== TILE.PARKING) {
          boxPart(B.bld, fp, yb, yb + 5.1, TILE.SHOP, null, yb + 0.6, seed, WHITE);
          shopfronts(B, fp, yb + 4.28, yb + 5.05, ir, seed, 0.8);
          boxPart(B.bld, fp, yb + 5.1, yb + H, st, TILE.ROOF, yb, seed, tint, WHITE);
        } else boxPart(B.bld, fp, yb, yb + H, st, TILE.ROOF, yb, seed, tint, WHITE);
        this.addBuildingStatic(B, fp, yb, yb + H);
        if (R() < 0.4) {
          const s = { x: fp.x + (R() - 0.5) * fp.hx, z: fp.z + (R() - 0.5) * fp.hz, hx: Math.min(2, fp.hx * 0.4), hz: Math.min(2, fp.hz * 0.4), yaw: 0 };
          boxPart(B.bld, s, yb + H, yb + H + 2.2, TILE.MECH, TILE.ROOF, yb, seed, WHITE, WHITE); this.deco(B, s, yb + H, yb + H + 2.2);
        }
        if (q0) { const l = wallLadder(fp, ax === 'x' ? [1, 0] : [0, 1], (ladderRoll(fp.x, fp.z, 5) - 0.5) * 0.6, null, yb + H, B.statics[s0], decoNear(B.statics, s0, yb + H)); if (l) B.ladders.push(l); }
      }
    }
    // 中庭の木
    if (rows.length === 4) {
      for (let k = 0; k < 4; k++) {
        const x = ir.x0 + D + 4 + R() * (W - 2 * D - 8), z = ir.z0 + D + 4 + R() * (Hh - 2 * D - 8);
        this.tree(B, x, z, 0.7, false);
      }
    }
  }

  suburb(ch, info, B, ir) {
    const R = B.R, b = info.block;
    const sides = [];
    const depthS = 24;
    if (b.S) sides.push({ yaw: Math.PI, ax: 'x', a0: ir.x0, a1: ir.x1, fixed: ir.z0, dir: 1 });
    if (b.N) sides.push({ yaw: 0, ax: 'x', a0: ir.x0, a1: ir.x1, fixed: ir.z1, dir: -1 });
    const zs0 = b.S ? ir.z0 + depthS : ir.z0, zs1 = b.N ? ir.z1 - depthS : ir.z1;
    if (b.W) sides.push({ yaw: -Math.PI / 2, ax: 'z', a0: zs0, a1: zs1, fixed: ir.x0, dir: 1 });
    if (b.E) sides.push({ yaw: Math.PI / 2, ax: 'z', a0: zs0, a1: zs1, fixed: ir.x1, dir: -1 });
    if (!sides.length) sides.push({ yaw: Math.PI, ax: 'x', a0: ir.x0, a1: ir.x1, fixed: ir.z0, dir: 1 });
    for (const sd of sides) {
      const len = sd.a1 - sd.a0;
      const n = Math.max(1, Math.floor(len / 21));
      const lot = len / n;
      for (let k = 0; k < n; k++) {
        const mid = sd.a0 + lot * (k + 0.5) + (R() - 0.5) * 2;
        const w = Math.min(lot - 7, 9 + R() * 4), d = 8 + R() * 3;
        const setback = 5.5 + R() * 2.5;
        const off = sd.fixed + sd.dir * (setback + d / 2);
        const fp = sd.ax === 'x' ? { x: mid, z: off, hx: w / 2, hz: d / 2, yaw: sd.yaw } : { x: off, z: mid, hx: w / 2, hz: d / 2, yaw: sd.yaw };
        if (w < 6) continue;
        this.house(B, fp, R);
        // 郵便受けの位置（歩道際）
        const mb = sd.ax === 'x' ? [mid + w * 0.3, sd.fixed + sd.dir * 0.8] : [sd.fixed + sd.dir * 0.8, mid + w * 0.3];
        ch.house.push({ x: mb[0], z: mb[1], yaw: sd.yaw });
        // 私道（コンクリート）
        const gx = w * 0.5 + 2.2;
        const dw = B.walk; dw.col = [0.86, 0.85, 0.82];
        const p0 = sd.ax === 'x' ? [mid + gx - 1.5, sd.fixed] : [sd.fixed, mid + gx - 1.5];
        const p1 = sd.ax === 'x' ? [mid + gx + 1.5, sd.fixed + sd.dir * (setback + d)] : [sd.fixed + sd.dir * (setback + d), mid + gx + 1.5];
        const xa = Math.min(p0[0], p1[0]), xb = Math.max(p0[0], p1[0]), za = Math.min(p0[1], p1[1]), zb = Math.max(p0[1], p1[1]);
        const hh = (x, z) => smoothHeightAt(x, z) + CURB + 0.02;
        dw.face([xa, hh(xa, za), za], [xb, hh(xb, za), za], [xb, hh(xb, zb), zb], [xa, hh(xa, zb), zb], 0, 1, 0, [xa / 3, za / 3, xb / 3, za / 3, xb / 3, zb / 3, xa / 3, zb / 3]);
        // 庭木
        const nt = R() < 0.7 ? 1 + Math.floor(R() * 2) : 0;
        for (let t = 0; t < nt; t++) {
          const back = setback + d + 4 + R() * 8;
          const lat = (R() - 0.5) * lot * 0.8;
          const p = sd.ax === 'x' ? [mid + lat, sd.fixed + sd.dir * back] : [sd.fixed + sd.dir * back, mid + lat];
          if (p[0] > ir.x0 + 1 && p[0] < ir.x1 - 1 && p[1] > ir.z0 + 1 && p[1] < ir.z1 - 1) this.tree(B, p[0], p[1], 0.75 + R() * 0.3, R() < 0.25);
        }
        if (R() < 0.5) {
          const lat = (R() < 0.5 ? -1 : 1) * (w / 2 + 1.5);
          const p = sd.ax === 'x' ? [mid + lat, sd.fixed + sd.dir * 2.5] : [sd.fixed + sd.dir * 2.5, mid + lat];
          if (!padAt(p[0], p[1], 1)) B.trees.bush.push({ x: p[0], y: smoothHeightAt(p[0], p[1]) + CURB, z: p[1], s: 0.8 + R() * 0.5, yaw: R() * 6, r: 0.9, g: 1, b: 0.9 });
        }
      }
    }
  }

  house(B, fp, R) {
    const floors = R() < 0.55 ? 2 : 1;
    const yb = minGround(fp, CURB) - 0.4;
    const wallH = floors * 3 + 0.5;
    const brick = R() < 0.3;
    const wt = brick ? TILE.HBRICK : TILE.SIDING;
    const tint = brick ? WHITE : PASTEL[Math.floor(R() * PASTEL.length)];
    const rt = ROOFC[Math.floor(R() * ROOFC.length)];
    const seed = R() * 100;
    walls(B.bld, fp, yb, yb + wallH, wt, yb + 0.5 - (floors === 1 ? 0 : 0), seed, tint);
    const rise = fp.hz * (0.55 + R() * 0.25); this.roof(B, fp, yb + wallH, rise, 0.45);
    gable(B.bld, fp, yb + wallH, rise, 0.45, TILE.SHINGLE, wt, seed, rt, tint);
    this.addBuildingStatic(B, fp, yb, yb + wallH);
    // 玄関ドア
    const door = { ...fp, hx: 0.55, hz: 0.08 };
    const dp = l2w(fp, (R() - 0.5) * fp.hx, 0, fp.hz + 0.06);
    door.x = dp[0]; door.z = dp[2];
    boxPart(B.bld, door, yb, yb + 0.5 + 2.15, TILE.CONCRETE, TILE.CONCRETE, yb, seed, [0.3, 0.2, 0.15]);
    // ガレージ
    if (R() < 0.45) {
      const gp = l2w(fp, fp.hx + 3.1, 0, fp.hz * 0.1);
      const g = { x: gp[0], z: gp[2], hx: 3, hz: fp.hz * 0.92, yaw: fp.yaw };
      boxPart(B.bld, g, yb, yb + 3.3, wt, TILE.ROOF, yb + 0.5, seed, tint, [0.5, 0.5, 0.5]);
      this.addBuildingStatic(B, g, yb, yb + 3.3);
      const gd = l2w(g, 0, 0, g.hz + 0.05);
      boxPart(B.bld, { x: gd[0], z: gd[2], hx: 2.4, hz: 0.06, yaw: fp.yaw }, yb + 0.4, yb + 2.8, TILE.METAL, null, yb, seed, [0.92, 0.92, 0.9]);
    }
    if (R() < 0.35) {
      const cp = l2w(fp, -fp.hx * 0.6, 0, -fp.hz * 0.3);
      boxPart(B.bld, { x: cp[0], z: cp[2], hx: 0.45, hz: 0.45, yaw: fp.yaw }, yb + wallH, yb + wallH + fp.hz * 0.8 + 1.2, TILE.HBRICK, TILE.ROOF, yb, seed, WHITE, [0.3, 0.3, 0.3]);
      this.deco(B, { x: cp[0], z: cp[2], hx: 0.45, hz: 0.45, yaw: fp.yaw }, yb + wallH, yb + wallH + fp.hz * 0.8 + 1.2);
    }
  }

  park(ch, info, B, ir) {
    const R = B.R;
    const cx = (ir.x0 + ir.x1) / 2, cz = (ir.z0 + ir.z1) / 2;
    const w = B.walk; w.col = [0.82, 0.78, 0.7];
    const hh = (x, z) => smoothHeightAt(x, z) + CURB + 0.02;
    const path = (xa, za, xb, zb) => {
      w.face([xa, hh(xa, za), za], [xb, hh(xb, za), za], [xb, hh(xb, zb), zb], [xa, hh(xa, zb), zb], 0, 1, 0, [xa / 3, za / 3, xb / 3, za / 3, xb / 3, zb / 3, xa / 3, zb / 3]);
    };
    const pond = pondAt(ch.cx, ch.cz);
    if (pond) {
      // 池: 水面（扇形）と、池をよける遊歩道
      const pr = pond.R0 * 1.45 + 3;
      path(ir.x0, cz - 1.6, pond.x - pr, cz + 1.6); path(pond.x + pr, cz - 1.6, ir.x1, cz + 1.6);
      path(cx - 1.6, ir.z0, cx + 1.6, pond.z - pr); path(cx - 1.6, pond.z + pr, cx + 1.6, ir.z1);
      ch.parkPaths.push({ cx: pond.x, cz: pond.z, ir, r: pr });
      const wm = B.water, n = 40, c0 = wm.v(pond.x, pond.L, pond.z, 0, 1, 0, 0, 0);
      wm.ex[0] = 1.2; wm.e[wm.e.length - 1] = 1.3;
      const ring = [];
      for (let k = 0; k < n; k++) {
        const a = k / n * Math.PI * 2, r = blobR(pond, a) * 1.16;
        const x = pond.x + Math.cos(a) * r, z = pond.z + Math.sin(a) * r;
        wm.ex[0] = pond.L - (smoothHeightAt(x, z) + CURB);
        ring.push(wm.v(x, pond.L, z, 0, 1, 0, 0, 0));
      }
      for (let k = 0; k < n; k++) wm.tri(c0, ring[(k + 1) % n], ring[k]);
      const m = 18 + Math.floor(R() * 8);
      for (let k = 0; k < m; k++) {
        const x = ir.x0 + 2 + R() * (ir.x1 - ir.x0 - 4), z = ir.z0 + 2 + R() * (ir.z1 - ir.z0 - 4);
        if (Math.abs(x - cx) < 3 || Math.abs(z - cz) < 3) continue;
        const a = Math.atan2(z - pond.z, x - pond.x);
        if (Math.hypot(x - pond.x, z - pond.z) < blobR(pond, a) * 1.25 + 1.5) continue;
        if (walkwayBlocked(x, z, 3)) continue;
        this.tree(B, x, z, 0.8 + R() * 0.5, R() < 0.25);
      }
      return;
    }
    path(ir.x0, cz - 1.6, ir.x1, cz + 1.6); path(cx - 1.6, ir.z0, cx + 1.6, ir.z1);
    ch.parkPaths.push({ cx, cz, ir });
    // 噴水
    const f = { x: cx, z: cz, hx: 4, hz: 4, yaw: 0 };
    const yb = minGround(f, CURB);
    boxPart(B.bld, f, yb - 0.3, yb + 0.6, TILE.CONCRETE, TILE.CONCRETE, yb, 1, [0.85, 0.84, 0.8]);
    const wt = { x: cx, z: cz, hx: 3.6, hz: 3.6, yaw: 0 };
    roofTop(B.bld, wt, yb + 0.62, TILE.GLASS, 3, [0.4, 0.55, 0.6]);
    boxPart(B.bld, { x: cx, z: cz, hx: 0.5, hz: 0.5, yaw: 0 }, yb + 0.6, yb + 2.2, TILE.CONCRETE, TILE.CONCRETE, yb, 1, [0.85, 0.84, 0.8]);
    this.addBuildingStatic(B, f, yb - 0.3, yb + 0.6); this.deco(B, { x: cx, z: cz, hx: 0.5, hz: 0.5 }, yb + 0.6, yb + 2.2);
    const n = 14 + Math.floor(R() * 10);
    for (let k = 0; k < n; k++) {
      const x = ir.x0 + 2 + R() * (ir.x1 - ir.x0 - 4), z = ir.z0 + 2 + R() * (ir.z1 - ir.z0 - 4);
      if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
      if (walkwayBlocked(x, z, 3)) continue;
      this.tree(B, x, z, 0.8 + R() * 0.5, R() < 0.3);
    }
  }

  tree(B, x, z, s, conifer, unbreakable = true) {
    const R = B.R;
    if (padAt(x, z, 2)) return; // 行き止まりの転回場所
    const y = smoothHeightAt(x, z) + (cellInfo(Math.floor(x / G), Math.floor(z / G)).block ? CURB : 0);
    const v = 0.85 + R() * 0.3;
    const it = { x, y: y - 0.1, z, s, sy: s * (0.9 + R() * 0.25), yaw: R() * 6.28, r: v * (0.9 + R() * 0.15), g: v, b: v * (0.85 + R() * 0.2) };
    const list = conifer ? (R() < 0.5 ? B.trees.con0 : B.trees.con1) : (R() < 0.5 ? B.trees.dec0 : B.trees.dec1);
    list.push(it);
    const tr = 0.28 * s;
    B.statics.push(makeStatic(x, y + 2 * s, z, tr, 2 * s, tr, 0, { tree: true, friction: 0.4 }));
  }

  // ------------------------------------------------------------ 田園
  buildRural(ch, info, B) {
    const { cx, cz } = ch, R = B.R;
    const x0 = cx * G, z0 = cz * G;
    const N = 40, st = G / N, W = N + 3;
    const H = new Float32Array(W * W);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) H[j * W + i] = smoothHeightAt(x0 + (i - 1) * st, z0 + (j - 1) * st, true);
    // 空港の土地: 中は空港の見た目（airport.js）が地面になるので、この地面は沈めて描かない
    const air = !!airfieldAt(x0 + G / 2, z0 + G / 2, 75); // 区画が空港の土地にかかる（まわり少しは木も置かない）
    if (air) for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) H[j * W + i] += airSink(x0 + (i - 1) * st, z0 + (j - 1) * st);
    const mb = B.ground, base = mb.count;
    const wc = Math.max(wildAt(x0 + G / 2, z0 + G / 2), wildAt(x0, z0), wildAt(x0 + G, z0 + G), wildAt(x0 + G, z0), wildAt(x0, z0 + G));
    B.wild = wc > 0.15;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = x0 + i * st, z = z0 + j * st;
      const h = H[(j + 1) * W + i + 1];
      const hx = H[(j + 1) * W + i + 2] - H[(j + 1) * W + i], hz = H[(j + 2) * W + i + 1] - H[j * W + i + 1];
      const il = 1 / Math.sqrt(hx * hx + 4 * st * st + hz * hz);
      const nx = -hx * il, ny = 2 * st * il, nz = -hz * il;
      const w = wc > 0 ? wildAt(x, z) : 0;
      mb.ex[0] = Math.min(1, w * 2.5);
      mb.col = this.groundColor(x, z, ny, h, w);
      mb.v(x, h, z, nx, ny, nz, x / 8, z / 8);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (air && airHidden(x0 + i * st, z0 + j * st, x0 + (i + 1) * st, z0 + (j + 1) * st)) continue;
      if (wc > 0 && boreHole(x0 + i * st, z0 + j * st, x0 + (i + 1) * st, z0 + (j + 1) * st)) continue; // 鉄道トンネルの口
      const A = base + j * (N + 1) + i;
      mb.quad(A, A + N + 1, A + N + 2, A + 1);
    }
    this.waterSurface(B, x0, z0, N, st, H, W);
    // 農家
    const excl = [];
    const dry = (x, z, m = 0.4) => { const sl = shoreLevel(x, z); return !sl || smoothHeightAt(x, z) > sl.level + (sl.kind === 1 ? 2.6 : m); };
    if (air) excl.push([x0 + G / 2, z0 + G / 2, 1e5]); // 空港の土地: 農家・岩・木なし
    if (info.h < 0.16 && wc < 0.08 && !air && dry(x0 + 50, z0 + 50) && !shoreLevel(x0 + 50, z0 + 50)) {
      const rq = roadQuery(x0 + 50, z0 + 50, 60);
      if (rq && rq.perp - rq.hw > 10) {
        const fx = x0 + 30 + R() * 40, fz = z0 + 30 + R() * 40;
        const q = roadQuery(fx, fz, 40);
        if (!q || q.perp - q.hw > 14) {
          const yaw = Math.floor(R() * 4) * Math.PI / 2;
          const hfp = { x: fx, z: fz, hx: 5 + R() * 2, hz: 4.5, yaw };
          this.house(B, hfp, R);
          const bp = l2w(hfp, 0, 0, -18);
          const barn = { x: bp[0], z: bp[2], hx: 7, hz: 9, yaw: yaw + Math.PI / 2 };
          const yb = minGround(barn) - 0.5;
          const red = R() < 0.6;
          walls(B.bld, barn, yb, yb + 6.5, TILE.METAL, yb, 5, red ? [0.62, 0.16, 0.12] : [0.6, 0.62, 0.62]);
          gable(B.bld, barn, yb + 6.5, 3.5, 0.4, TILE.METAL, TILE.METAL, 5, [0.35, 0.35, 0.36], red ? [0.62, 0.16, 0.12] : [0.6, 0.62, 0.62]);
          this.addBuildingStatic(B, barn, yb, yb + 6.5); this.roof(B, barn, yb + 6.5, 3.5, 0.4);
          excl.push([fx, fz, 26], [bp[0], bp[2], 16]);
        }
      }
    }
    // 山の岩
    if (wc > 0.2) this.rocks(B, x0, z0, wc, excl);
    // 森・木立
    const gs = 6.5;
    for (let gz = 0; gz < G / gs; gz++) for (let gx = 0; gx < G / gs; gx++) {
      const x = x0 + (gx + R()) * gs, z = z0 + (gz + R()) * gs;
      let dens = forestDensity(x, z), mtn = false, open = 0;
      if (wc > 0.05) {
        const w = wildAt(x, z);
        if (w > 0.05) {
          const g = groundInfo(x, z, true);
          const tl = 118 + 22 * simplex2(x * 0.004, z * 0.004);
          if (g.ny < 0.74 || g.h > tl + 14) continue;          // 崖と森林限界より上は木なし
          dens = Math.max(dens, (0.62 + 0.3 * simplex2(x * 0.006 + 9, z * 0.006)) * Math.min(1, w * 2)) * (1 - smooth(tl - 25, tl + 14, g.h) * 0.85);
          open = clearing(x, z) * Math.min(1, w * 3); dens *= 1 - open; // 草地・岩場
          mtn = g.h > 55;
        }
      }
      const p = dens * 0.85 + 0.012 * (1 - open * 0.8);
      if (R() > p) continue;
      let bad = false;
      for (const [ex, ez, er] of excl) if ((x - ex) ** 2 + (z - ez) ** 2 < er * er) { bad = true; break; }
      if (bad) continue;
      const q = roadQuery(x, z, 12);
      if (q && q.perp - q.hw < 4.5) continue;
      if (wc > 0 && railClear(x, z)) continue; // 線路ぎわ
      if (!dry(x, z)) continue;
      if (dens < 0.25 && R() < 0.5) {
        if (!padAt(x, z, 1.5)) B.trees.bush.push({ x, y: smoothHeightAt(x, z) - 0.1, z, s: 0.9 + R() * 0.8, yaw: R() * 6, r: 0.9 + R() * 0.2, g: 1, b: 0.9 });
        continue;
      }
      const conifer = mtn || simplex2(x * 0.0017 + 2.2, z * 0.0017 - 1.3) > 0.12 || baseHeight(x, z, 0) > 32;
      this.tree(B, x, z, (mtn ? 0.85 : 0.75) + R() * 0.6, conifer);
    }
  }
  // 岩（ごつごつした多面体を地面メッシュに足し、当たり判定の箱を置く）
  rocks(B, x0, z0, wc, excl) {
    const R = B.R, mb = B.ground;
    const n = Math.floor(wc * 9 + R() * 3);
    for (let k = 0; k < n; k++) {
      const x = x0 + 4 + R() * (G - 8), z = z0 + 4 + R() * (G - 8);
      const q = roadQuery(x, z, 14);
      if (q && q.perp - q.hw < 6) continue;
      if (railClear(x, z, 10)) continue;
      const wq = waterAt(x, z); if (wq && wq.level - smoothHeightAt(x, z) > 0.8) continue;
      let bad = false;
      for (const [ex, ez, er] of excl) if ((x - ex) ** 2 + (z - ez) ** 2 < er * er) { bad = true; break; }
      if (bad || (skiK(x, z) > 0.3 && R() < 0.85)) continue; // 雪山の斜面には少しだけ
      const s = R() < 0.15 ? 2 + R() * 2 : 0.6 + R() * 1.4;
      const y = smoothHeightAt(x, z) - s * 0.35;
      const sy = s * (0.55 + R() * 0.35), yaw = R() * 6.28;
      // 正二十面体の頂点をゆがめる
      const t = (1 + Math.sqrt(5)) / 2;
      const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
        .map(([a, b, c]) => { const l = Math.hypot(a, b, c), j = 0.75 + R() * 0.45; return [a / l * j, b / l * j, c / l * j]; });
      const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
      const cy = Math.cos(yaw), sn = Math.sin(yaw);
      const P = V.map(([a, b, c]) => [x + (a * cy - c * sn) * s, y + (b + 0.35) * sy, z + (a * sn + c * cy) * s]);
      const g = 0.36 + R() * 0.12;
      mb.ex[0] = 1;
      for (const [a, b, c] of F) {
        const A = P[a], Bp = P[b], C = P[c];
        const ux = Bp[0] - A[0], uy = Bp[1] - A[1], uz = Bp[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        const sh = 0.85 + 0.25 * Math.max(0, ny);
        mb.col = [g * sh * 1.02, g * sh, g * sh * 0.93];
        mb.triFace(A, Bp, C, nx, ny, nz, [A[0] / 3, A[2] / 3, Bp[0] / 3, Bp[2] / 3, C[0] / 3, C[2] / 3]);
      }
      B.statics.push(makeStatic(x, y + 0.35 * sy, z, s * 0.62, sy * 0.75, s * 0.62, yaw, { rock: true, friction: 0.5 }));
      excl.push([x, z, s + 1.5]);
    }
  }
  // 湖・川の水面（地形の格子に合わせる。海は Sea が描く）
  waterSurface(B, x0, z0, N, st, H, W) {
    const NV = N + 1, L = new Float32Array(NV * NV).fill(NaN);
    let any = false;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = x0 + i * st, z = z0 + j * st;
      const q = waterAt(x, z);
      if (!q || (q.kind === 1 && coastDist(x, z) < 10)) continue;
      L[j * NV + i] = q.level; any = true;
    }
    if (!any) return;
    // 岸の外側の頂点にも、となりの水面の高さを入れる（地形の下にもぐって岸がなめらかになる）
    const E = L.slice();
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      if (!isNaN(L[j * NV + i])) continue;
      let s = 0, c = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii > N || jj > N) continue;
        const v = L[jj * NV + ii]; if (!isNaN(v)) { s += v; c++; }
      }
      if (c) E[j * NV + i] = s / c;
    }
    const mb = B.water, idx = new Int32Array(NV * NV).fill(-1);
    const vtx = (i, j) => {
      const k = j * NV + i;
      if (idx[k] < 0) {
        const x = x0 + i * st, z = z0 + j * st;
        mb.ex[0] = E[k] - H[(j + 1) * W + i + 1];
        idx[k] = mb.v(x, E[k], z, 0, 1, 0, x / 8, z / 8);
      }
      return idx[k];
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * NV + i;
      if (isNaN(E[a]) || isNaN(E[a + 1]) || isNaN(E[a + NV]) || isNaN(E[a + NV + 1])) continue;
      if (isNaN(L[a]) && isNaN(L[a + 1]) && isNaN(L[a + NV]) && isNaN(L[a + NV + 1])) continue;
      mb.quad(vtx(i, j), vtx(i, j + 1), vtx(i + 1, j + 1), vtx(i + 1, j));
    }
  }
  groundColor(x, z, ny, h, w = 0) {
    const sl = shoreLevel(x, z);
    if (sl) {
      const n2 = simplex2(x * 0.15 + 3, z * 0.15) * 0.5 + 0.5;
      if (sl.kind === 1 && h < SEA_Y + 3.4) {
        // 砂浜（波打ちぎわは濡れて暗い）
        const wet = smooth(SEA_Y + 0.7, SEA_Y + 0.1, h), v = 0.9 + n2 * 0.1;
        const dry = smooth(SEA_Y + 3.4, SEA_Y + 2.2, h);
        const s = [0.8 * v, 0.72 * v, 0.53 * v];
        const c = [s[0] * (1 - 0.35 * wet), s[1] * (1 - 0.33 * wet), s[2] * (1 - 0.3 * wet)];
        if (dry >= 1) return c;
        const g = w > 0.08 ? this.mountainColor(x, z, ny, h, w) : this.landColor(x, z, ny, h);
        return [g[0] + (c[0] - g[0]) * dry, g[1] + (c[1] - g[1]) * dry, g[2] + (c[2] - g[2]) * dry];
      }
      if (sl.kind !== 1 && h < sl.level + 0.75) {
        // 岸の砂利と水底の泥
        const v = 0.9 + n2 * 0.15;
        if (h < sl.level - 0.15) return [0.27 * v, 0.25 * v, 0.19 * v];
        const t = smooth(sl.level + 0.75, sl.level + 0.2, h);
        const g = w > 0.08 ? this.mountainColor(x, z, ny, h, w) : this.landColor(x, z, ny, h);
        return [g[0] + (0.47 * v - g[0]) * t, g[1] + (0.43 * v - g[1]) * t, g[2] + (0.34 * v - g[2]) * t];
      }
      if (sl.kind === 1 && h < SEA_Y) return [0.5, 0.46, 0.34];
    }
    if (w > 0.08) return this.mountainColor(x, z, ny, h, w);
    return this.landColor(x, z, ny, h);
  }
  landColor(x, z, ny, h) {
    const n = simplex2(x * 0.03, z * 0.03) * 0.5 + 0.5, n2 = simplex2(x * 0.15 + 3, z * 0.15) * 0.5 + 0.5;
    let r = 0.2 + n * 0.06, g = 0.33 + n * 0.08, b = 0.11 + n2 * 0.04;
    const q = roadQuery(x, z, 6);
    if (q && q.perp - q.hw < 2.5) { const v = 0.36 + n2 * 0.06; return [v * 1.08, v, v * 0.85]; }
    const f = fieldType(x, z);
    const fd = forestDensity(x, z);
    if (fd > 0.45) { r *= 0.72; g *= 0.78; b *= 0.7; }
    else if (f === 1) { const s = 0.85 + 0.15 * Math.sin((x + z) * 2.1); r = 0.16 * s; g = 0.36 * s; b = 0.08 * s; }
    else if (f === 2) { const s = 0.82 + 0.18 * Math.sin((x * 0.7 - z * 0.7) * 2.6); r = 0.33 * s; g = 0.24 * s; b = 0.15 * s; }
    else if (f === 3) { const s = 0.9 + 0.1 * n2; r = 0.62 * s; g = 0.5 * s; b = 0.22 * s; }
    if (ny < 0.9) { const t = smooth(0.9, 0.75, ny); r += (0.34 - r) * t; g += (0.32 - g) * t; b += (0.29 - b) * t; }
    if (h > 55) { const t = smooth(55, 75, h) * 0.5; r += (0.4 - r) * t; g += (0.4 - g) * t; b += (0.36 - b) * t; }
    return [r, g, b];
  }

  // 山の地面: 森の下草・高原の草・岩肌・雪
  mountainColor(x, z, ny, h, w) {
    const n = simplex2(x * 0.03, z * 0.03) * 0.5 + 0.5, n2 = simplex2(x * 0.15 + 3, z * 0.15) * 0.5 + 0.5;
    let r = 0.17 + n * 0.05, g = 0.27 + n * 0.07, b = 0.1 + n2 * 0.04;
    const q = roadQuery(x, z, 6);
    if (q && q.perp - q.hw < 2.5) { const v = 0.36 + n2 * 0.06; return [v * 1.08, v, v * 0.85]; }
    const fd = forestDensity(x, z);
    if (fd > 0.3 || h < 90) { r *= 0.78; g *= 0.82; b *= 0.72; }
    const tl = 118 + 22 * simplex2(x * 0.004, z * 0.004);
    // 木のない草地は明るい色（ところどころ乾いた草）
    const op = clearing(x, z) * Math.min(1, w * 3);
    if (op > 0) { r += (0.27 + n2 * 0.09 - r) * op * 0.85; g += (0.36 + n * 0.05 - g) * op * 0.85; b += (0.13 - b) * op * 0.85; }
    // 森林限界より上は枯れ草色
    const al = smooth(tl - 20, tl + 20, h);
    r += (0.42 + n2 * 0.06 - r) * al; g += (0.38 + n2 * 0.05 - g) * al; b += (0.24 - b) * al;
    // 岩肌（急なところ）
    const rk = smooth(0.86, 0.66, ny) * (0.6 + 0.4 * smooth(20, 60, h));
    const rv = 0.33 + n2 * 0.08 + n * 0.04;
    r += (rv * 1.03 - r) * rk; g += (rv - g) * rk; b += (rv * 0.94 - b) * rk;
    // 雪（高くて平らなところ）
    const sl = snowLine(x, z);
    const sn = smooth(sl - 6, sl + 14, h) * smooth(0.55, 0.75, ny);
    const sv = 1 - 0.16 * n * n2; r += (0.9 * sv - r) * sn; g += (0.92 * sv - g) * sn; b += (0.95 * sv - b) * sn; // 吹きだまりの濃淡
    return [r, g, b];
  }

  // ------------------------------------------------------------ 小物レイヤー（近くのチャンクだけ）
  buildProps(ch) {
    if (!ch || ch.props) return;
    const { cx, cz } = ch;
    const info = cellInfo(cx, cz);
    const R = rng(hashi(cx, cz, 999));
    const x0 = cx * G, z0 = cz * G;
    const L = { lamp: [], signal: [], hydrant: [], trash: [], bench: [], mailbox: [], pole: [], streetTree: [], pool: [], poolWalk: [], lensR: [], lensY: [], lensG: [], pedPole: [], pedBox: [], pedR: [], pedG: [] };
    const statics = [];
    const P = this.P;
    const addProp = (kind, x, z, yaw, extra) => {
      if (padAt(x, z, 0.8) || walkwayBlocked(x, z, kind === 'lamp' || kind === 'streetTree' ? 1.6 : 0.6)) return { it: { parts: [], skip: true, y: 0 }, s: null };
      const y = heightAt(x, z);
      const def = P[kind];
      const it = { x, y, z, yaw, parts: [] };
      L[kind].push(it);
      const s = makeStatic(x, y + def.cy, z, def.half[0], def.half[1], def.half[2], yaw, { breakable: true, kind, inst: it, baseY: y, yaw, chunk: ch, ...extra });
      statics.push(s);
      return { it, s };
    };
    const b = info.block;
    if (b) {
      const sp = info.type === 1 ? 36 : 28;
      const sides = [];
      if (b.W) sides.push({ ax: 'z', fixed: b.x0 + 0.75, a0: b.z0, a1: b.z1, yaw: Math.PI, nx: -1, nz: 0 });
      if (b.E) sides.push({ ax: 'z', fixed: b.x1 - 0.75, a0: b.z0, a1: b.z1, yaw: 0, nx: 1, nz: 0 });
      if (b.S) sides.push({ ax: 'x', fixed: b.z0 + 0.75, a0: b.x0, a1: b.x1, yaw: Math.PI / 2, nx: 0, nz: -1 });
      if (b.N) sides.push({ ax: 'x', fixed: b.z1 - 0.75, a0: b.x0, a1: b.x1, yaw: -Math.PI / 2, nx: 0, nz: 1 });
      for (const sd of sides) {
        const len = sd.a1 - sd.a0;
        const n = Math.max(1, Math.floor((len - 10) / sp));
        const used = [];
        const at = (t, off) => sd.ax === 'x' ? [sd.a0 + t, sd.fixed - sd.nz * off] : [sd.fixed - sd.nx * off, sd.a0 + t];
        for (let k = 0; k <= n; k++) {
          const t = 5 + (len - 10) * (n ? k / n : 0.5);
          const [x, z] = at(t, 0);
          const { it: lampIt } = addProp('lamp', x, z, sd.yaw, {});
          used.push(t);
          const px = x + sd.nx * 2.9, pz = z + sd.nz * 2.9;
          // 光だまり: 車道の高さに 1 枚、歩道の高さにもう 1 枚（歩道は車道より CURB 高く、車道の 1 枚は歩道の下に隠れる）。
          // 歩道の 1 枚は向きをそろえ（ローカル +z が車道の方）、縁石より車道側は描かない（M.poolWalk）
          if (!lampIt.skip) {
            const yaw = Math.atan2(sd.nx, sd.nz);
            L.pool.push({ x: px, y: heightAt(px, pz) + 0.06, z: pz, s: 1, yaw, parts: lampIt.parts });
            L.poolWalk.push({ x: px, y: smoothHeightAt(px, pz) + CURB + 0.05, z: pz, s: 1, yaw, parts: lampIt.parts });
          }
          if (info.type >= 2 && k < n && R() < 0.65) {
            const tt = t + (len - 10) / n / 2;
            const [tx, tz] = at(tt, 0.4);
            addProp('streetTree', tx, tz, R() * 6, {});
            used.push(tt);
          }
        }
        const free = () => { for (let tries = 0; tries < 8; tries++) { const t = 4 + R() * (len - 8); if (used.every((u) => Math.abs(u - t) > 2.5)) { used.push(t); return t; } } return null; };
        let t = free(); if (t !== null && R() < 0.8) { const [x, z] = at(t, 0.1); addProp('hydrant', x, z, R() * 6, { hydrant: true }); }
        if (info.type >= 2) for (let k = 0; k < 2; k++) { t = free(); if (t !== null && R() < 0.6) { const [x, z] = at(t, 0.2); addProp('trash', x, z, R() * 6, {}); } }
        if (R() < 0.3) { t = free(); if (t !== null) { const [x, z] = at(t, -1.4); addProp('bench', x, z, sd.yaw + Math.PI / 2, {}); } }
      }
      for (const h of ch.house) addProp('mailbox', h.x, h.z, h.yaw, {});
      for (const pp of ch.parkPaths) {
        const r0 = pp.r ? pp.r + 1 : 12, r1 = pp.r ? pp.r + 7 : 22;
        for (let k = 0; k < 4; k++) {
          const a = k * Math.PI / 2 + (pp.r ? Math.PI / 4 : 0);
          const x = pp.cx + Math.cos(a) * r0 + Math.sin(a) * 2.4, z = pp.cz + Math.sin(a) * r0 - Math.cos(a) * 2.4;
          addProp('bench', x, z, -a + (pp.r ? Math.PI : 0), {});
          const lx = pp.cx + Math.cos(a) * r1 - Math.sin(a) * 2.2, lz = pp.cz + Math.sin(a) * r1 + Math.cos(a) * 2.2;
          addProp('lamp', lx, lz, -a + Math.PI / 2, {});
        }
      }
    } else {
      // 田舎道の電柱
      for (const [a, i, k] of ownedSegs(cx, cz)) {
        if (lineClass(i) > 2) continue;
        const cls = lineClass(i), hw = ROADS[cls].hw;
        const side = (i & 2) ? 1 : -1;
        for (let s = nodeS(a, i, k) + 8, e = nodeS(a, i, k + 1) - 4; s < e; s += 42) {
          const off = lineOffset(a, i, s), sl = lineSlope(a, i, s), inv = 1 / Math.sqrt(1 + sl * sl);
          const tx = a === 0 ? sl * inv : inv, tz = a === 0 ? inv : sl * inv;
          const cxw = a === 0 ? i * G + off : s, czw = a === 0 ? s : i * G + off;
          const o = side * (hw + 2.6);
          const x = cxw - tz * o, z = czw + tx * o;
          const q = roadQuery(x, z, 6);
          if (q && q.perp - q.hw < 1.5) continue;
          addProp('pole', x, z, Math.atan2(tx, tz) + Math.PI / 2, {});
        }
      }
    }
    // 信号機
    if (nodeSignalized(cx, cz)) {
      const A = nodeArms(cx, cz);
      const hwV = ROADS[lineClass(cx)].hw, hwH = ROADS[lineClass(cz)].hw;
      const X = cx * G, Z = cz * G, o = 1.0;
      const add = (x, z, yaw, axis) => {
        const { it } = addProp('signal', x, z, yaw, { axis });
        for (const k of ['lensR', 'lensY', 'lensG']) L[k].push({ x, y: it.y, z, yaw, parts: it.parts, sx: 1, s: 1 });
        ch.signals.push({ axis, idx: L.lensR.length - 1 }); return it;
      };
      // 角（sx, sz）の柱に、そこへ渡ってくる人へ向けた歩行者信号をつける。車の信号の柱がない角には低い柱を立てる
      ch.peds = [];
      const ped = (it, sx, sz) => {
        const ew = sz > 0 ? A.N : A.S, ns = sx > 0 ? A.E : A.W; if (!ew && !ns) return; // その角に横断歩道がない
        const x = X + sx * (hwV + o), z = Z + sz * (hwH + o); if (!it) it = addProp('pedPole', x, z, 0, {}).it; if (it.skip) return;
        for (const [on, yaw, axis] of [[ew, sx * Math.PI / 2, 1], [ns, sz > 0 ? 0 : Math.PI, 0]]) if (on) {
          for (const k of ['pedBox', 'pedR', 'pedG']) L[k].push({ x, y: it.y, z, yaw, parts: it.parts, sx: 1, s: 1 });
          ch.peds.push(axis);
        }
      };
      ped(A.S && add(X - hwV - o, Z + hwH + o, 0, 0), -1, 1);
      ped(A.N && add(X + hwV + o, Z - hwH - o, Math.PI, 0), 1, -1);
      ped(A.W && add(X + hwV + o, Z + hwH + o, Math.PI / 2, 1), 1, 1);
      ped(A.E && add(X - hwV - o, Z - hwH - o, -Math.PI / 2, 1), -1, -1);
    }

    // 描くのは proppool.js（見えているチャンクの分を種類ごとにまとめる）。grp は「見えているか」だけを持つ
    const grp = { visible: true }, M = this.M;
    const put = (geo, mat, list, o) => this.pool.add(ch, x0, z0, geo, mat, list, o);
    put(P.lamp.geo, M.prop, L.lamp);
    put(P.lamp.bulb, M.bulb, L.lamp, { cast: false });
    put(P.signal.geo, M.prop, L.signal);
    ch.lensMeshes = ch.pedMeshes = null;
    if (L.pedBox.length) {
      put(P.pedPole.geo, M.prop, L.pedPole); put(P.pedBox, M.prop, L.pedBox, { cast: false });
      ch.pedMeshes = [put(P.pedR, M.lens, L.pedR, { cast: false, receive: false, color: true }), put(P.pedG, M.lens, L.pedG, { cast: false, receive: false, color: true })];
    }
    if (L.lensR.length) {
      ch.lensMeshes = [
        put(P.lensR, M.lens, L.lensR, { cast: false, receive: false, color: true }),
        put(P.lensY, M.lens, L.lensY, { cast: false, receive: false, color: true }),
        put(P.lensG, M.lens, L.lensG, { cast: false, receive: false, color: true }),
      ];
      this.signalChunks.add(ch);
    }
    for (const k of ['hydrant', 'trash', 'bench', 'mailbox', 'pole']) put(P[k].geo, M.prop, L[k]);
    put(P.streetTree.geo, M.foliage, L.streetTree);
    this.putLadders(ch);
    if (L.pool.length) {
      const pg = this.poolGeo || (this.poolGeo = new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2));
      put(pg, M.pool, L.pool, { cast: false, receive: false });
      put(pg, M.poolWalk, L.poolWalk, { cast: false, receive: false });
    }
    ch.pindex = new StaticIndex(x0, z0);
    for (const s of statics) ch.pindex.add(s);
    // オンライン: ほかの人が壊した物は、読みこんだときから壊れている
    if (this.isBroken) { const ob = this.onBreak; this.onBreak = null; for (const s of statics) if (this.isBroken(s)) this.breakStatic(s); this.onBreak = ob; }
    ch.props = grp;
    this.propsY(ch);
  }

  // 外壁の梯子（ladder.js）
  putLadders(ch) {
    if (!ch.ladders) return;
    const g = this.ladGeo || (this.ladGeo = ladderGeos()), p = ladderParts(ch.ladders);
    ch.ladL = ['base', 'top'].map((k) => this.pool.add(ch, ch.cx * G, ch.cz * G, g[k], this.M.prop, p[k], { cast: k === 'base' })).filter(Boolean);
  }
  // 建物が壊れたら、その梯子もなくす
  dropLadders(ch, all = false) {
    if (!ch.ladders || !(all || ch.ladders.some((l) => l.s.dead))) return;
    ch.ladders = ch.ladders.filter((l) => !l.s.dead);
    if (!ch.props || !ch.ladL) return;
    for (const l of ch.ladL) { l.kind.lists.delete(l); l.kind.dirty = true; const i = ch.plists.indexOf(l); if (i >= 0) ch.plists.splice(i, 1); }
    this.putLadders(ch);
  }

  // 信号の灯色を更新
  updateSignals(t, px, pz) {
    for (const ch of this.signalChunks) {
      if (!ch.lensMeshes || ch.dist > 260 || !ch.props || !ch.props.visible) continue; // 見えていない信号は色を変えない
      const [mr, my, mg] = ch.lensMeshes;
      for (const s of ch.signals) {
        const st = signalState(ch.cx, ch.cz, t, s.axis);
        mr.setColorAt(s.idx, _c.setRGB(st === 2 ? 6 : 0.12, st === 2 ? 0.25 : 0.02, st === 2 ? 0.12 : 0.02));
        my.setColorAt(s.idx, _c.setRGB(st === 1 ? 6 : 0.12, st === 1 ? 3.2 : 0.08, st === 1 ? 0.2 : 0.02));
        mg.setColorAt(s.idx, _c.setRGB(st === 0 ? 0.2 : 0.02, st === 0 ? 5 : 0.1, st === 0 ? 2.6 : 0.06));
      }
      if (ch.pedMeshes) { // 歩行者信号: 人が渡り始めてよい間は青、残り 5 秒は青の点滅、ほかは赤（actors.js の渡り方と同じ）
        const [pr, pg] = ch.pedMeshes, W = [0, 1].map((ax) => (signalState(ch.cx, ch.cz, t, ax) ? 0 : signalState(ch.cx, ch.cz, t + 5, ax) ? 2 : 1));
        ch.peds.forEach((ax, i) => {
          const w = W[ax], g = w === 1 || (w === 2 && t % 0.8 < 0.4);
          pr.setColorAt(i, _c.setRGB(w ? 0.12 : 5, w ? 0.02 : 0.22, w ? 0.02 : 0.12)); pg.setColorAt(i, _c.setRGB(g ? 0.2 : 0.02, g ? 4.4 : 0.09, g ? 2.6 : 0.06));
        });
        pr.instanceColor.needsUpdate = pg.instanceColor.needsUpdate = true;
      }
      mr.instanceColor.needsUpdate = my.instanceColor.needsUpdate = mg.instanceColor.needsUpdate = true;
    }
  }

  // 小物を壊す: インスタンスを隠して情報を返す
  breakStatic(s) {
    if (s.dead) return null;
    s.dead = true;
    for (const p of s.inst.parts) {
      p.mesh.getMatrixAt(p.index, _m);
      p.m0 = _m.clone(); // 元の形（オンラインで元に戻すとき）
      p.mesh.setMatrixAt(p.index, _m.makeScale(0, 0, 0));
      p.mesh.instanceMatrix.needsUpdate = true;
    }
    this.broken.add(s);
    if (this.onBreak) this.onBreak(s); // オンライン: 壊れたことをみんなへ
    return s;
  }
  // 壊れた物を元に戻す（オンラインに入ったとき、ホストの世界に合わせる）
  restoreStatic(s) {
    if (!s.dead) return;
    s.dead = false;
    for (const p of s.inst.parts) if (p.m0) { p.mesh.setMatrixAt(p.index, p.m0); p.mesh.instanceMatrix.needsUpdate = true; }
    this.broken.delete(s);
  }
  // 壊れる物の場所のキー（どの画面でも同じ）
  static staticKey(s) { return Math.round(s.c.x * 4) + ',' + Math.round(s.c.z * 4); }
}

Object.assign(ChunkManager.prototype, DistrictMethods);
