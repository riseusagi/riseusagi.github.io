// 遠くの街（LOD）: 街を描く距離（チャンク）の外の建物。形と外壁は本物と同じ手順（chunks.farBlock）で作るので、近づいて本物に替わっても見た目が変わらない。
// 小さな飾り（細い柱・戸など）は省き、500m 四方の区画ごとに 1 つのメッシュにまとめる。少しずつ裏で作る。
import * as THREE from 'three';
import { G, cellInfo, smoothHeightAt } from './world.js';
import { lodMat } from './lodfade.js';
import { TILE } from './textures.js';

const T = 5, S = T * G; // 1 区画の街区の数と長さ
const MIN_A = 6;        // これより小さい面（m²）は省く
const FINE = 2600, MIN_FAR = 40; // これより遠い区画は、もっと大きな面だけにする（軽くするため）
// 地面の色（歩道・広場、道、芝生）。CON で割ると、コンクリートの絵に掛けたとき本物と同じ明るさになる（画面の色を測って合わせた値）
const CON = [1.52, 1.43, 1.21], WALK = [0.359, 0.341, 0.32], ROAD = [0.2, 0.195, 0.185], LAWN = [0.31, 0.6, 0.155];

export class FarCity {
  constructor(scene, chunks, mat) {
    this.scene = scene; this.chunks = chunks; this.mat = lodMat(mat, true);
    this.tiles = new Map(); // 区画 → { mesh, ver, x, z }
    this.ver = new Map();   // 区画ごとの版（建物が壊れたら上がる）
    this.hurt = new Map();  // 壊れた街区 → 残っている建物の箱
    this.job = null; this.credit = 0;
  }
  // 建物が壊れた・直った（wreck.js）: 残った形を覚えて、その区画を作り直す
  record(cx, cz, statics) {
    if (this.hurt.size > 4000) this.hurt.clear();
    this.hurt.set(cx + ',' + cz, statics.filter(big).map(boxOf));
    const k = Math.floor(cx / T) + ',' + Math.floor(cz / T);
    this.ver.set(k, (this.ver.get(k) || 0) + 1); if (this.job && this.job.k === k) this.job = null;
    this.idle = false;
  }

  // 1 つの街区の面を out（区画の配列）に足す
  cell(cx, cz, o, ox, oz, minA = MIN_A) {
    const info = cellInfo(cx, cz); if (!info.block) return;
    const B = this.chunks.farBlock(cx, cz, info), b = B.bld, dx = cx * G - ox, dz = cz * G - oz;
    const P = b.p, N = b.n, U = b.uv, C = b.c, E = b.e, I = b.idx;
    const put = (x, y, z, n, u, v, c, e) => { o.p.push(x, y, z); o.n.push(n[0] * 127, n[1] * 127, n[2] * 127, 0); o.u.push(u, v); o.c.push(Math.min(255, c[0] * 255), Math.min(255, c[1] * 255), Math.min(255, c[2] * 255), 255); o.e.push(e[0], e[1], e[2], e[3]); return o.count++; };
    // 壊れた建物の面を外す
    const left = this.hurt.get(cx + ',' + cz); let gone = null, extra = null;
    if (left) {
      const org = B.statics.filter(big).map(boxOf), same = (a, q) => { for (let i = 0; i < 7; i++) if (i !== 4 && Math.abs(a[i] - q[i]) > 0.05) return false; return true; };
      gone = org.filter((a) => !left.some((q) => same(a, q))); extra = left.filter((q) => !org.some((a) => same(a, q)));
      for (const g of gone) { g.st = null; g.sa = 0; }
    }
    const map = new Map();
    for (let t = 0; t < I.length; t += 6) { // 面は三角形 2 つずつ（face）。半端な三角形は次で見る
      const quad = I[t] === I[t + 3] && I[t + 2] === I[t + 4], n = quad ? 6 : 3, a = I[t] * 3, q = I[t + 1] * 3, r = I[t + 2] * 3, d = quad ? I[t + 5] * 3 : r;
      const ux = P[q] - P[a], uy = P[q + 1] - P[a + 1], uz = P[q + 2] - P[a + 2], vx = P[r] - P[a], vy = P[r + 1] - P[a + 1], vz = P[r + 2] - P[a + 2];
      const ar = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) * (quad ? 1 : 0.5);
      let skip = ar < minA;
      if (gone && gone.length) {
        const mx = (P[a] + P[r]) / 2 + cx * G, mz = (P[a + 2] + P[r + 2]) / 2 + cz * G, g = gone.find((w) => within(w, mx, mz, 0.7));
        if (g) { skip = true; if (quad && Math.abs(N[a + 1]) < 0.5 && ar > g.sa) { g.sa = ar; const y0 = Math.min(P[a + 1], P[q + 1], P[r + 1]), y1 = Math.max(P[a + 1], P[q + 1], P[r + 1]), va = [U[I[t] * 2 + 1], U[I[t + 1] * 2 + 1], U[I[t + 2] * 2 + 1]], i = I[t]; g.st = { y0, v0: Math.min(...va), dv: (Math.max(...va) - Math.min(...va)) / Math.max(0.1, y1 - y0), c: C.slice(i * 3, i * 3 + 3), e: E.slice(i * 4, i * 4 + 4) }; } }
      }
      if (!skip) for (let k = 0; k < n; k++) {
        const i = I[t + k]; let w = map.get(i);
        if (w === undefined) map.set(i, w = put(P[i * 3] + dx, P[i * 3 + 1], P[i * 3 + 2] + dz, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], U[i * 2], U[i * 2 + 1], [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]], [E[i * 4], E[i * 4 + 1], E[i * 4 + 2], E[i * 4 + 3]]));
        o.i.push(w);
      }
      if (!quad) t -= 3;
    }
    const face = (Q, n, uv, c, e) => { const k = Q.map((q, i) => put(q[0] - ox, q[1], q[2] - oz, n, uv[i][0], uv[i][1], c, e)); wind(o, k, n); };
    // 途中まで残ったビル: 元の外壁のまま、残った箱を描く
    if (extra) for (const q of extra) {
      const g = gone.find((w) => w.st && within(w, q[0], q[1], 1)), s = g ? g.st : { y0: q[5], v0: 0, dv: 1 / 8, c: [0.7, 0.68, 0.64], e: [TILE.CONCRETE.i, 1, 0, TILE.CONCRETE.fl] };
      const cs = Math.cos(q[4]), sn = Math.sin(q[4]), at = (u, w, y) => [q[0] + cs * q[2] * u + sn * q[3] * w, y, q[1] - sn * q[2] * u + cs * q[3] * w];
      for (const [A, W, nx, nz, len] of [[[-1, -1], [1, -1], 0, -1, q[2]], [[1, 1], [-1, 1], 0, 1, q[2]], [[1, -1], [1, 1], 1, 0, q[3]], [[-1, 1], [-1, -1], -1, 0, q[3]]]) {
        const u = len * 2 * s.dv, a = s.v0 + (q[5] - s.y0) * s.dv, z = s.v0 + (q[6] - s.y0) * s.dv;
        face([at(...A, q[5]), at(...W, q[5]), at(...W, q[6]), at(...A, q[6])], [nx * cs + nz * sn, 0, -nx * sn + nz * cs], [[0, a], [u, a], [u, z], [0, z]], s.c, s.e);
      }
      face([at(-1, -1, q[6]), at(1, -1, q[6]), at(1, 1, q[6]), at(-1, 1, q[6])], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [0.7, 0.68, 0.64], [TILE.CONCRETE.i, 1, 0, TILE.CONCRETE.fl]);
    }
    // 地面: 街区の広場（芝生）と、まわりの道。重ねずに並べる（遠くでちらつかない）
    const pz = info.lawn ? LAWN : WALK, k0 = info.lawn ? [1, 1, 1] : B.plaza, bk = info.block, e = [TILE.CONCRETE.i, 1, 0, TILE.CONCRETE.fl];
    const flat = (x0, x1, z0, z1, h, c) => {
      if (x1 - x0 < 1 || z1 - z0 < 1) return;
      const nx = x1 - x0 > 60 ? 2 : 1, nz = z1 - z0 > 60 ? 2 : 1;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const xa = x0 + (x1 - x0) * i / nx, xb = x0 + (x1 - x0) * (i + 1) / nx, za = z0 + (z1 - z0) * j / nz, zb = z0 + (z1 - z0) * (j + 1) / nz, H = (x, z) => [x, smoothHeightAt(x, z) + h, z];
        face([H(xa, za), H(xb, za), H(xb, zb), H(xa, zb)], [0, 1, 0], [[xa / 8, za / 8], [xb / 8, za / 8], [xb / 8, zb / 8], [xa / 8, zb / 8]], c, e);
      }
    };
    const X = cx * G, Z = cz * G, rc = ROAD.map((v, i) => v / CON[i]);
    flat(bk.x0, bk.x1, bk.z0, bk.z1, 0.1, pz.map((v, i) => Math.min(1, v * k0[i] / CON[i])));
    flat(X, X + G, Z, bk.z0, 0, rc); flat(X, X + G, bk.z1, Z + G, 0, rc); flat(X, bk.x0, bk.z0, bk.z1, 0, rc); flat(bk.x1, X + G, bk.z0, bk.z1, 0, rc);
  }

  mesh(o, ox, oz) {
    const g = new THREE.BufferGeometry(), at = (n, A, k, nz) => g.setAttribute(n, new THREE.BufferAttribute(A, k, nz));
    at('position', new Float32Array(o.p), 3); at('normal', new Int8Array(o.n), 4, true); at('uv', new Float32Array(o.u), 2); at('color', new Uint8Array(o.c), 4, true); at('atile', new Float32Array(o.e), 4);
    g.setIndex(new THREE.BufferAttribute(o.count > 65535 ? new Uint32Array(o.i) : new Uint16Array(o.i), 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.mat);
    m.position.set(ox, 0, oz); m.updateMatrix(); m.matrixAutoUpdate = false; m.updateMatrixWorld();
    m.castShadow = false; m.receiveShadow = false; m.renderOrder = 1; m.userData.city = true;
    return m;
  }

  // 毎フレーム: 半径 farR の中で、近くの街（holeR）の外にかかる区画を近い順に作る。1 フレームに平均 budget ms まで
  update(px, pz, holeR, farR, budget = 3) {
    // 必要な区画の一覧は、カメラが 25m 動くか距離が変わったときだけ作り直す
    const L = this.last; let need = this.need;
    if (!L || Math.hypot(px - L[0], pz - L[1]) > 25 || Math.abs(holeR - L[2]) > 5 || farR !== L[3]) {
    this.last = [px, pz, holeR, farR]; this.idle = false; need = this.need = new Map();
    if (farR > holeR + 50) {
      const x0 = Math.floor((px - farR) / S), x1 = Math.floor((px + farR) / S), z0 = Math.floor((pz - farR) / S), z1 = Math.floor((pz + farR) / S);
      for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
        const x = tx * S, z = tz * S, d = Math.hypot(Math.max(x - px, 0, px - x - S), Math.max(z - pz, 0, pz - z - S));
        if (d > farR) continue; // 遠すぎる
        const f = Math.hypot(Math.max(Math.abs(x - px), Math.abs(x + S - px)), Math.max(Math.abs(z - pz), Math.abs(z + S - pz)));
        need.set(tx + ',' + tz, { tx, tz, d, in: f < holeR - 5 }); // in: まるごと近くの街の中（隠すだけ）
      }
    }
    for (const [k, t] of this.tiles) {
      const q = need.get(k);
      if (!q) { this.drop(t); this.tiles.delete(k); } else if (t.mesh && t.mesh.visible === q.in) t.mesh.visible = !q.in;
    }
    }
    if (this.idle) return;
    // 作る（前のフレームで使いすぎた時間は次から引く）
    this.credit = Math.min(budget, this.credit + budget);
    while (this.credit > 0) {
      const t0 = performance.now();
      let J = this.job;
      if (J && !need.has(J.k)) J = this.job = null;
      if (!J) {
        let best = null, bd = Infinity;
        for (const [k, q] of need) { const t = this.tiles.get(k); if (t && t.ver === (this.ver.get(k) || 0) && !(t.far && q.d < FINE - 400)) continue; const d = q.d + (q.in ? 3000 : 0) + (t ? 400 : 0); if (d < bd) { bd = d; best = k; } }
        if (!best) { this.idle = true; return; }
        const q = need.get(best); J = this.job = { k: best, tx: q.tx, tz: q.tz, ver: this.ver.get(best) || 0, far: q.d > FINE, i: 0, o: { p: [], n: [], u: [], c: [], e: [], i: [], count: 0 } };
      }
      const ox = (J.tx + 0.5) * S, oz = (J.tz + 0.5) * S;
      if (J.i < T * T) { this.cell(J.tx * T + J.i % T, J.tz * T + Math.floor(J.i / T), J.o, ox, oz, J.far ? MIN_FAR : MIN_A); J.i++; }
      else {
        const old = this.tiles.get(J.k), m = J.o.count ? this.mesh(J.o, ox, oz) : null;
        if (old) this.drop(old);
        if (m) { m.visible = !need.get(J.k).in; this.scene.add(m); }
        this.tiles.set(J.k, { mesh: m, ver: J.ver, far: J.far }); this.job = null;
      }
      this.credit -= performance.now() - t0;
    }
  }
  drop(t) { if (t.mesh) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); } }
  clear() { for (const t of this.tiles.values()) this.drop(t); this.tiles.clear(); this.job = this.last = null; }
}

const big = (s) => s.building && !s.deco && s.h[0] >= 1.5 && s.h[2] >= 1.5 && s.h[1] * 2 >= 3;
const boxOf = (s) => [s.c.x, s.c.z, s.h[0], s.h[2], Math.atan2(s.ax[2].x, s.ax[2].z), s.minY, s.maxY];
function within(b, x, z, pad) { const c = Math.cos(b[4]), s = Math.sin(b[4]), dx = x - b[0], dz = z - b[1]; return Math.abs(dx * c - dz * s) < b[2] + pad && Math.abs(dx * s + dz * c) < b[3] + pad; }
// 4 点の面を、法線の側が表になる向きで足す
function wind(o, k, n) {
  const P = o.p, a = k[0] * 3, b = k[1] * 3, c = k[2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
  if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] >= 0) o.i.push(k[0], k[1], k[2], k[0], k[2], k[3]); else o.i.push(k[0], k[2], k[1], k[0], k[3], k[2]);
}
