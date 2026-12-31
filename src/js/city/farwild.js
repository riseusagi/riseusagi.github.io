// 遠くの田舎（LOD）: 近くの街（チャンク）の外に、道の路面と、木のかたまり（森）を描く。
// 道は遠くの街と同じ距離まで、森は中間（treeEnd）まで。その先の森は、遠くの地面（farland.js）を葉の色に染めて見せる
import * as THREE from 'three';
import { G, ROADS, lineClass, segExists, nodeS, lineCenter, lineSlope, roadHeight, roadQuery, cellInfo, smoothHeightAt, wildAt, waterAt, coastDist, forestDensity, clearing, baseHeight } from './world.js';
import { airfieldAt } from './airfield.js';
import { railClear } from './bores.js';
import { simplex2, smooth, hash01 } from './noise.js';
import { wildFog } from './materials.js';
import { lodPatch } from './lodfade.js';

const ROAD = [0.095, 0.094, 0.092];              // 近くの道の路面に合わせた色
const CON = [0.026, 0.084, 0.027], DEC = [0.055, 0.15, 0.028]; // 葉の色（props.js の木と同じ。光の計算に使う値）
const CELL = 20;                               // 木のかたまり 1 つの広さ（m）
const uTreeEnd = { value: 1000 };

// 森の濃さ 0〜1（chunks.js の「森・木立」と同じ決め方）。w: 山の度合い、ny: 地面の向き、h: 高さ
export function treeDens(x, z, w, ny, h) {
  let d = forestDensity(x, z);
  if (w > 0.05) {
    const tl = 118 + 22 * simplex2(x * 0.004, z * 0.004);
    if (ny < 0.74 || h > tl + 14) return 0;
    d = Math.max(d, (0.62 + 0.3 * simplex2(x * 0.006 + 9, z * 0.006)) * Math.min(1, w * 2)) * (1 - smooth(tl - 25, tl + 14, h) * 0.85);
    d *= 1 - clearing(x, z) * Math.min(1, w * 3);
  }
  return d;
}
export const isConifer = (x, z, w, h) => (w > 0.05 && h > 55) || simplex2(x * 0.0017 + 2.2, z * 0.0017 - 1.3) > 0.12 || baseHeight(x, z, 0) > 32;
// 遠くの地面の色 c に、森の葉の色を混ぜる（farland.js）
export function leafTint(c, x, z, w, ny, h) {
  const d = treeDens(x, z, w, ny, h); if (d < 0.12 || cellInfo(Math.floor(x / G), Math.floor(z / G)).block || airfieldAt(x, z, 60)) return c;
  const k = smooth(0.12, 0.5, d) * 0.95, L = isConifer(x, z, w, h) ? CON : DEC, v = 0.92 + 0.16 * simplex2(x * 0.011, z * 0.011);
  return [c[0] + (L[0] * v - c[0]) * k, c[1] + (L[1] * v - c[1]) * k, c[2] + (L[2] * v - c[2]) * k];
}
const fogWild = (x, z, w) => Math.max(Math.min(1, w * 2.5), coastDist(x, z) < 1600 ? 0.5 : 0);

// 木のかたまり。底は地面の下まで伸ばす（坂でも浮かない）
function clump(con) {
  const P = [], N = [], C = [], at = [[0, 0], [6.6, 3.2], [-2.8, 7], [-7, -2.4], [2.6, -6.8]], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const tri = (p, q, r, mx, mz, my, col) => { for (const v of [p, q, r]) { P.push(...v); const n = a.set(v[0] - mx, (v[1] - my) * 0.8 + 1.2, v[2] - mz).normalize(); N.push(n.x, n.y, n.z); const s = 0.62 + 0.5 * Math.min(1, Math.max(0, v[1] / 9)); C.push(col[0] * s, col[1] * s, col[2] * s); } };
  at.forEach(([x, z], i) => {
    const j = hash01(i, con ? 3 : 8, 77), n = con ? 3 : 4, col = (con ? CON : DEC).map((v) => v * (0.85 + 0.35 * j)), ring = (r, y, o) => Array.from({ length: n }, (_, k) => { const t = (k + o + j) / n * Math.PI * 2; return [x + Math.cos(t) * r, y, z + Math.sin(t) * r]; });
    if (con) { const H = 8.4 + j * 3.4, R = ring(4.6, -1.5, 0); for (let k = 0; k < n; k++) tri(R[k], [x, H, z], R[(k + 1) % n], x, z, 3, col); }
    else {
      const H = 7.2 + j * 2.4, B = ring(5, H * 0.42, 0), top = [x, H, z], bot = [x, -3, z]; // 上下 2 つの四角すい
      for (let k = 0; k < n; k++) { const m = (k + 1) % n; tri(B[k], top, B[m], x, z, 3, col); tri(bot, B[k], B[m], x, z, 3, col); }
    }
  });
  void b; void c;
  return { position: new THREE.BufferAttribute(new Float32Array(P), 3), normal: new THREE.BufferAttribute(new Float32Array(N), 3), color: new THREE.BufferAttribute(new Float32Array(C), 3) };
}

// 区画を近い順に少しずつ作る、共通の入れ物
class Tiles {
  constructor(scene, S, build) { this.scene = scene; this.S = S; this.build = build; this.tiles = new Map(); this.need = new Map(); this.job = null; this.last = null; this.idle = false; }
  update(px, pz, holeR, far, t1) {
    const S = this.S, L = this.last;
    if (!L || Math.hypot(px - L[0], pz - L[1]) > 25 || Math.abs(holeR - L[2]) > 5 || far !== L[3]) {
      this.last = [px, pz, holeR, far]; this.idle = false; const need = this.need; need.clear();
      if (far > holeR + 30) for (let z = Math.floor((pz - far) / S); z <= Math.floor((pz + far) / S); z++) for (let x = Math.floor((px - far) / S); x <= Math.floor((px + far) / S); x++) {
        const X = x * S, Z = z * S, d = Math.hypot(Math.max(X - px, 0, px - X - S), Math.max(Z - pz, 0, pz - Z - S)); if (d > far) continue;
        need.set(x + ',' + z, { x, z, d, in: Math.hypot(Math.max(Math.abs(X - px), Math.abs(X + S - px)), Math.max(Math.abs(Z - pz), Math.abs(Z + S - pz))) < holeR - 5 });
      }
      for (const [k, t] of this.tiles) { const q = need.get(k); if (!q && Math.hypot((t.x + 0.5) * S - px, (t.z + 0.5) * S - pz) > far + S * 1.3) { for (const m of t.m) { this.scene.remove(m); if (m.dispose) m.dispose(); m.geometry.dispose(); } this.tiles.delete(k); } else for (const m of t.m) m.visible = !!q && !q.in; }
    }
    while (!this.idle && performance.now() < t1) {
      if (this.job && !this.need.has(this.job.k)) this.job = null;
      if (!this.job) {
        let best = null, bd = Infinity; for (const [k, q] of this.need) { if (this.tiles.has(k)) continue; const d = q.d + (q.in ? 3000 : 0); if (d < bd) { bd = d; best = k; } }
        if (!best) { this.idle = true; break; } const q = this.need.get(best); this.job = { k: best, x: q.x, z: q.z, i: 0, o: null };
      }
      const m = this.build(this.job); if (!m) continue;
      const q = this.need.get(this.job.k); for (const e of m) { e.visible = !q.in; e.matrixAutoUpdate = false; e.updateMatrix(); e.updateMatrixWorld(); e.castShadow = e.receiveShadow = false; e.renderOrder = 1; e.userData.city = true; this.scene.add(e); }
      this.tiles.set(this.job.k, { x: this.job.x, z: this.job.z, m }); this.job = null;
    }
  }
}

export class FarWild {
  constructor(scene) {
    const std = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    this.roadMat = wildFog(std(), true, function farRoad(sh) { lodPatch(sh, true); });
    this.treeMat = wildFog(std(), true, function farTree(sh) {
      lodPatch(sh, true); sh.uniforms.uTreeEnd = uTreeEnd;
      sh.fragmentShader = sh.fragmentShader.replace('uniform vec2 uLod;', 'uniform vec2 uLod; uniform float uTreeEnd;')
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < smoothstep(uTreeEnd * 0.82, uTreeEnd, length(vLodP - cameraPosition.xz))) discard;');
    });
    this.geo = [clump(false), clump(true)];
    this.roads = new Tiles(scene, 16 * G, (J) => this.road(J)); this.trees = new Tiles(scene, 4 * G, (J) => this.wood(J));
  }
  // 道: 両がわとも街の区画（farcity.js が描く）なら省く。1 回に 16 区間ずつ
  road(J) {
    const o = J.o || (J.o = { p: [], w: [], i: [] }), S = 16 * G, ox = (J.x + 0.5) * S, oz = (J.z + 0.5) * S, a = J.i >> 4, c = {};
    const line = (a & 1 ? J.z : J.x) * 16 + (a >> 1), k0 = (a & 1 ? J.x : J.z) * 16;
    for (let k = k0; k < k0 + 16; k++) {
      const ax = a & 1; if (!segExists(ax, line, k)) continue;
      const A = ax ? cellInfo(k, line - 1) : cellInfo(line - 1, k), B = ax ? cellInfo(k, line) : cellInfo(line, k); if (A.block && B.block) continue;
      const s0 = nodeS(ax, line, k), s1 = nodeS(ax, line, k + 1), n = Math.max(2, Math.ceil((s1 - s0) / 16)), hw = ROADS[lineClass(line)].hw; let b = o.p.length / 3;
      for (let q = 0; q <= n; q++) {
        const s = s0 + (s1 - s0) * q / n; lineCenter(ax, line, s, c); const sl = lineSlope(ax, line, s), iv = hw / Math.sqrt(1 + sl * sl), nx = ax ? -sl * iv : iv, nz = ax ? iv : -sl * iv, w = fogWild(c.x, c.z, wildAt(c.x, c.z));
        for (const e of [-1, 1]) { const x = c.x + nx * e, z = c.z + nz * e; o.p.push(x - ox, roadHeight(x, z) + 0.2, z - oz); o.w.push(w); }
        if (q < n) { if (ax) o.i.push(b, b + 1, b + 3, b, b + 3, b + 2); else o.i.push(b, b + 3, b + 1, b, b + 2, b + 3); b += 2; }
      }
    }
    J.i += 16; if (J.i < 512) return null;
    if (!o.i.length) return [];
    const g = new THREE.BufferGeometry(), n = o.w.length, N = new Float32Array(n * 3), C = new Float32Array(n * 3); for (let k = 0; k < n; k++) { N[k * 3 + 1] = 1; C.set(ROAD, k * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(o.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('wild', new THREE.BufferAttribute(new Float32Array(o.w), 1));
    g.setIndex(o.i); g.computeBoundingSphere(); const m = new THREE.Mesh(g, this.roadMat); m.position.set(ox, 0, oz); return [m];
  }
  // 森。1 回に 1 列ずつ
  wood(J) {
    const S = 4 * G, n = S / CELL, o = J.o || (J.o = [[], []]), x0 = J.x * S, z0 = J.z * S, j = J.i++;
    if (j < n) {
      for (let i = 0; i < n; i++) {
        const a = J.x * n + i, b = J.z * n + j, x = x0 + (i + 0.3 + 0.4 * hash01(a, b, 911)) * CELL, z = z0 + (j + 0.3 + 0.4 * hash01(a, b, 912)) * CELL;
        if (cellInfo(Math.floor(x / G), Math.floor(z / G)).block) continue;
        const w = wildAt(x, z); if (w <= 0.05 && forestDensity(x, z) < 0.3) continue;
        const h = smoothHeightAt(x, z); let ny = 1; if (w > 0.05) { const hx = (smoothHeightAt(x + 6, z) - h) / 6, hz = (smoothHeightAt(x, z + 6) - h) / 6; ny = 1 / Math.sqrt(1 + hx * hx + hz * hz); }
        const d = treeDens(x, z, w, ny, h); if (d < 0.3 + 0.25 * hash01(a, b, 913) || railClear(x, z, 14)) continue;
        const q = roadQuery(x, z, 24); if (q && q.perp - q.hw < 11) continue;
        const wq = waterAt(x, z); if (wq && h < wq.level + 1) continue; if (airfieldAt(x, z, 85)) continue;
        o[isConifer(x, z, w, h) ? 1 : 0].push([x - x0 - S / 2, h, z - z0 - S / 2, 0.8 + 0.25 * d + 0.2 * hash01(a, b, 914), hash01(a, b, 915) * 6.283, 0.88 + 0.24 * hash01(a, b, 916), fogWild(x, z, w)]);
      }
      return null;
    }
    const out = [], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    o.forEach((L, t) => {
      if (!L.length) return;
      const g = new THREE.BufferGeometry(); for (const k in this.geo[t]) g.setAttribute(k, this.geo[t][k]); g.setAttribute('wild', new THREE.InstancedBufferAttribute(new Float32Array(L.map((e) => e[6])), 1));
      const m = new THREE.InstancedMesh(g, this.treeMat, L.length);
      L.forEach((e, k) => { M.compose(new THREE.Vector3(e[0], e[1], e[2]), Q.setFromAxisAngle(Y, e[4]), new THREE.Vector3(1.05, e[3], 1.05)); m.setMatrixAt(k, M); m.setColorAt(k, c.setRGB(e[5], e[5], e[5])); });
      m.computeBoundingSphere(); m.position.set(x0 + S / 2, 0, z0 + S / 2); out.push(m);
    });
    return out;
  }
  // far: 遠くの街を描く距離、near: 近くの街を描く距離の設定
  update(px, pz, holeR, far, near, budget = 1.5) {
    const te = far ? Math.min(2000, Math.max(far * 0.5, near * 1.3)) : 0; uTreeEnd.value = te; const t = performance.now();
    this.roads.update(px, pz, holeR, far, t + budget * 0.5); this.trees.update(px, pz, holeR, te, t + budget);
  }
}
