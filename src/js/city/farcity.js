// 遠くの街（LOD）: 街を描く距離（チャンク）の外の建物を、色つきの箱だけで描く。夜は窓が光る
// 一度読みこんだ街区は本物の建物の当たり箱（building）を覚えて使い、まだ行っていない街区は地区の種類から形を決める（近づくと本物に替わる）。
// 800m 四方の区画ごとに 1 つのメッシュにまとめて、少しずつ裏で作る。チャンクが描いている内側は捨てる（farland.js と同じ穴）。
import * as THREE from 'three';
import { G, cellInfo, heightAt, waterAt } from './world.js';
import { rng, hashi, smooth } from './noise.js';
import { hwyFreeRect } from './hwy.js';
import { heliportOf, BW, BD } from './heliport.js';

const TILE = 8; // 1 区画のセル数（8 × 100m）
const PAL = {
  cbd: [[0.42, 0.5, 0.58], [0.55, 0.6, 0.66], [0.3, 0.38, 0.46], [0.66, 0.66, 0.64], [0.36, 0.42, 0.44]],
  mid: [[0.66, 0.63, 0.58], [0.58, 0.58, 0.58], [0.7, 0.66, 0.6], [0.5, 0.52, 0.55], [0.62, 0.56, 0.5]],
  old: [[0.55, 0.36, 0.28], [0.62, 0.5, 0.4], [0.5, 0.42, 0.36], [0.68, 0.62, 0.54]],
  ind: [[0.55, 0.56, 0.56], [0.42, 0.48, 0.52], [0.62, 0.58, 0.5]],
  home: [[0.82, 0.8, 0.74], [0.74, 0.7, 0.62], [0.66, 0.68, 0.7], [0.8, 0.74, 0.66]],
  danchi: [[0.84, 0.83, 0.8], [0.78, 0.78, 0.76]],
};
// 地区の種類 → [区画の分け方 nx, nz, 空き地の確率, 高さの関数, 色]
function plan(info, R) {
  const u = info.u, k = info.dist;
  if (info.fac) {
    const f = info.fac;
    if (f === 'parking' || f === 'gas') return { n: [1, 1], skip: 0, h: () => (f === 'gas' ? 5 : 8 + R() * 6), pal: PAL.ind, fill: 0.5 };
    if (f === 'heliport') return { n: [1, 1], skip: 0, h: () => 16, pal: [[0.6, 0.66, 0.72]], fill: 0.42 };
    return { n: [1, 1], skip: 0, h: () => 10 + R() * 22, pal: PAL.mid, fill: 0.7 };
  }
  switch (k) {
    case 'cbd': { const hm = 45 + 190 * smooth(0.7, 0.97, u); return { n: [2, 2], skip: 0.15, h: () => 20 + Math.pow(R(), 1.6) * hm, pal: PAL.cbd, fill: 0.75 }; }
    case 'old': return { n: [4, 3], skip: 0.12, h: () => 6 + R() * 10, pal: PAL.old, fill: 0.85 };
    case 'ent': return { n: [3, 2], skip: 0.1, h: () => 12 + R() * 26, pal: PAL.mid, fill: 0.85 };
    case 'ind': return { n: [2, 2], skip: 0.25, h: () => 7 + R() * 8, pal: PAL.ind, fill: 0.8 };
    case 'port': return { n: [2, 1], skip: 0.2, h: () => 9 + R() * 9, pal: PAL.ind, fill: 0.8 };
    case 'danchi': return { n: [1, 3], skip: 0.15, h: () => 14 + R() * 16, pal: PAL.danchi, fill: 0.55, slab: true };
    case 'rich': return { n: [3, 2], skip: 0.25, h: () => 6 + R() * 3, pal: PAL.home, fill: 0.5 };
    case 'dense': return { n: [4, 3], skip: 0.1, h: () => 6 + R() * 5, pal: PAL.home, fill: 0.75 };
    case 'resort': return { n: [2, 2], skip: 0.3, h: () => 15 + R() * 35, pal: PAL.home, fill: 0.6 };
  }
  if (info.type === 3) { const hm = 45 + 190 * smooth(0.7, 0.97, u); return { n: [2, 2], skip: 0.15, h: () => 20 + Math.pow(R(), 1.6) * hm, pal: PAL.cbd, fill: 0.75 }; }
  if (info.type === 2) return { n: [3, 2], skip: 0.1, h: () => 10 + Math.pow(R(), 1.3) * 28, pal: PAL.mid, fill: 0.8 };
  return { n: [3, 3], skip: 0.3, h: () => 6 + R() * 3, pal: PAL.home, fill: 0.55 };
}

export class FarCity {
  constructor(scene) {
    this.scene = scene;
    this.cache = new Map(); // 読みこんだ街区の本物の建物: キー → [x, z, hx, hz, yaw, y0, y1] の並び
    this.tiles = new Map(); // 区画 → { mesh, ver }
    this.ver = new Map();   // 区画ごとの版（本物を覚えたら上がる）
    this.uHole = { value: 400 }; this.uNight = { value: 0 };
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uHole = this.uHole; sh.uniforms.uNight = this.uNight;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float seed;\nvarying vec3 vFW;\nvarying vec3 vFN;\nvarying float vSeed;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvFN = normal;\nvSeed = seed;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vFW; varying vec3 vFN; varying float vSeed; uniform float uHole; uniform float uNight;
float fcHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (length(vFW.xz - cameraPosition.xz) < uHole) discard;')
        .replace('#include <color_fragment>', `#include <color_fragment>
float fcWin = 0.0, fcLit = 0.0;
if (abs(vFN.y) < 0.5) {
  float al = abs(vFN.x) > 0.5 ? vFW.z : vFW.x;
  vec2 g = vec2(al / 2.8, vFW.y / 3.4);
  vec2 f = fract(g);
  // 窓の縁を 1 ピクセルぶんぼかす（くっきりした縁は遠くでちらつく）
  vec2 fw = max(fwidth(g), vec2(1e-4));
  const vec2 lo = vec2(0.18, 0.3), hi = vec2(0.82, 0.8);
  vec2 a = smoothstep(lo - fw, lo + fw, f) * (1.0 - smoothstep(hi - fw, hi + fw, f));
  float w = a.x * a.y;
  float lit = step(fcHash(vec3(floor(g), vSeed)), 0.32);
  // 窓が 8 ピクセルより小さくなったら、だんだん平均の明るさにする（2.5 ピクセルで完全に平均）
  float k = smoothstep(0.12, 0.4, max(fw.x, fw.y));
  float avg = (hi.x - lo.x) * (hi.y - lo.y);
  fcWin = mix(w, avg, k); fcLit = mix(w * lit, avg * 0.32, k);
  diffuseColor.rgb *= 1.0 - fcWin * 0.32;
}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.78, 0.48) * fcLit * uNight * 1.8;');
    };
    mat.customProgramCacheKey = () => 'farcity2';
    this.mat = mat;
    this.job = null;
  }
  key(cx, cz) { return cx + ',' + cz; }
  tkey(tx, tz) { return tx + ',' + tz; }

  // 読みこんだ街区の本物の建物を覚える（chunks.js から）
  // hurt: 建物が壊れた（wreck.js）。残った形で覚えなおす
  record(cx, cz, statics, hurt = false) {
    const L = [];
    for (const s of statics) {
      if (!s.building || s.deco || s.h[0] < 1.5 || s.h[2] < 1.5 || s.h[1] * 2 < 3) continue;
      const yaw = Math.atan2(s.ax[2].x, s.ax[2].z);
      L.push([s.c.x, s.c.z, s.h[0], s.h[2], yaw, s.minY, s.maxY]);
    }
    for (let i = L.length - 1; i >= 0; i--) if (L.some((o, j) => j !== i && inside(L[i], o))) L.splice(i, 1);
    const k = this.key(cx, cz), old = this.cache.get(k);
    if (old && old.length === L.length && !hurt) return;
    if (this.cache.size > 30000) this.cache.clear();
    L.hurt = hurt; this.cache.set(k, L);
    const tk = this.tkey(Math.floor(cx / TILE), Math.floor(cz / TILE));
    this.ver.set(tk, (this.ver.get(tk) || 0) + 1);
  }

  // 1 つの街区の箱
  cellBoxes(cx, cz, out) {
    const info = cellInfo(cx, cz);
    if (info.type === 0 || info.park || !info.block) return;
    const R = rng(hashi(cx, cz, 4321));
    const P = plan(info, R);
    const pal = P.pal;
    const real = this.cache.get(this.key(cx, cz));
    const colOf = () => { const c = pal[Math.floor(R() * pal.length)], t = 0.9 + R() * 0.2; return [c[0] * t, c[1] * t, c[2] * t]; };
    if (real && real.hurt && !real.length) return; // 全部崩れた
    // ヘリポートのビル: 当たり箱がうすい壁ばかりで覚えられないので、本物と同じ場所・大きさの箱を出す
    const hp = info.fac === 'heliport' && !(real && real.hurt) ? heliportOf(cx, cz) : null;
    if (hp) { const r = hp.rect(-BW / 2, BW / 2, 0, BD); out.push({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, hx: (r.x1 - r.x0) / 2, hz: (r.z1 - r.z0) / 2, yaw: 0, y0: hp.gmin - 0.6, y1: hp.roofY + 1.1, col: colOf(), seed: R() * 100 }); return; }
    if (real && real.length) {
      // 重なっている箱は同じ色・同じ窓にする（同じ面どうしが前後を取りあっても見た目が変わらない＝ちらつかない）
      const grp = real.map((_, i) => i), root = (i) => (grp[i] === i ? i : (grp[i] = root(grp[i])));
      const rad = (q) => Math.hypot(q[2], q[3]);
      for (let i = 0; i < real.length; i++) for (let j = i + 1; j < real.length; j++) {
        const A = real[i], B = real[j];
        if (Math.hypot(A[0] - B[0], A[1] - B[1]) < rad(A) + rad(B) + 0.5) grp[root(j)] = root(i);
      }
      const look = new Map();
      for (let i = 0; i < real.length; i++) {
        const r = root(i); if (!look.has(r)) look.set(r, { col: colOf(), seed: R() * 100 });
        const b = real[i], L = look.get(r);
        out.push({ x: b[0], z: b[1], hx: b[2], hz: b[3], yaw: b[4], y0: b[5], y1: b[6], col: L.col, seed: L.seed });
      }
      return;
    }
    const b = info.block, sw = b.sw + 1;
    let x0 = b.x0 + sw, x1 = b.x1 - sw, z0 = b.z0 + sw, z1 = b.z1 - sw;
    if (info.hwy) { const q = hwyFreeRect({ x0, x1, z0, z1 }); if (!q) return; ({ x0, x1, z0, z1 } = q); }
    if (x1 - x0 < 8 || z1 - z0 < 8) return;
    if (waterAt((x0 + x1) / 2, (z0 + z1) / 2)) return;
    const [nx, nz] = P.n, lw = (x1 - x0) / nx, lh = (z1 - z0) / nz;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (R() < P.skip) continue;
      const cxl = x0 + (i + 0.5) * lw, czl = z0 + (j + 0.5) * lh;
      const fx = P.fill * (0.8 + R() * 0.2), fz = P.slab ? 0.35 : P.fill * (0.8 + R() * 0.2);
      const hx = lw * fx / 2, hz = lh * fz / 2;
      const y = Math.min(heightAt(cxl - hx, czl - hz), heightAt(cxl + hx, czl + hz), heightAt(cxl, czl));
      out.push({ x: cxl, z: czl, hx, hz, yaw: 0, y0: y - 1, y1: y + P.h(), col: colOf(), seed: R() * 100 });
    }
  }

  // 区画のメッシュを作る
  buildTile(tx, tz) {
    const boxes = [];
    for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) this.cellBoxes(tx * TILE + i, tz * TILE + j, boxes);
    const ox = (tx + 0.5) * TILE * G, oz = (tz + 0.5) * TILE * G;
    const nv = boxes.length * 30;
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), sd = new Float32Array(nv);
    let v = 0;
    const put = (x, y, z, n, c, s) => { pos[v * 3] = x - ox; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z - oz; nor[v * 3] = n[0]; nor[v * 3 + 1] = n[1]; nor[v * 3 + 2] = n[2]; col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2]; sd[v] = s; v++; };
    let ymin = Infinity, ymax = -Infinity;
    for (const b of boxes) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      b.hx = Math.max(1, b.hx - 0.5); b.hz = Math.max(1, b.hz - 0.5); b.y1 -= 0.5; // 本物の建物よりわずかに小さく（近くで重なっても本物が前に出る）
      // 角（上から見て反時計回り）
      const ax = [c * b.hx, -s * b.hx], az = [s * b.hz, c * b.hz];
      const K = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [b.x + ax[0] * p + az[0] * q, b.z + ax[1] * p + az[1] * q]);
      const roof = [b.col[0] * 0.78, b.col[1] * 0.78, b.col[2] * 0.78];
      for (let k = 0; k < 4; k++) {
        const A = K[k], B = K[(k + 1) % 4];
        let nx = B[1] - A[1], nz = -(B[0] - A[0]); const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        // 外向きにそろえる
        if (((A[0] + B[0]) / 2 - b.x) * nx + ((A[1] + B[1]) / 2 - b.z) * nz < 0) { nx = -nx; nz = -nz; }
        const n = [nx, 0, nz], sh = 0.86 + 0.14 * Math.abs(nx);
        const cc = [b.col[0] * sh, b.col[1] * sh, b.col[2] * sh];
        put(A[0], b.y0, A[1], n, cc, b.seed); put(B[0], b.y0, B[1], n, cc, b.seed); put(B[0], b.y1, B[1], n, cc, b.seed);
        put(A[0], b.y0, A[1], n, cc, b.seed); put(B[0], b.y1, B[1], n, cc, b.seed); put(A[0], b.y1, A[1], n, cc, b.seed);
      }
      const up = [0, 1, 0];
      put(K[0][0], b.y1, K[0][1], up, roof, b.seed); put(K[2][0], b.y1, K[2][1], up, roof, b.seed); put(K[1][0], b.y1, K[1][1], up, roof, b.seed);
      put(K[0][0], b.y1, K[0][1], up, roof, b.seed); put(K[3][0], b.y1, K[3][1], up, roof, b.seed); put(K[2][0], b.y1, K[2][1], up, roof, b.seed);
      ymin = Math.min(ymin, b.y0); ymax = Math.max(ymax, b.y1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
    // 裏表: 側面の向きで三角形の回りが変わるので、両面にする代わりに向きを直す
    fixWinding(pos, nor, v);
    const hy = isFinite(ymin) ? (ymax - ymin) / 2 : 1;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, isFinite(ymin) ? (ymin + ymax) / 2 : 0, 0), Math.hypot(TILE * G * 0.72, hy));
    const m = new THREE.Mesh(g, this.mat);
    m.position.set(ox, 0, oz); m.updateMatrix(); m.matrixAutoUpdate = false; m.updateMatrixWorld();
    m.castShadow = false; m.receiveShadow = false;
    m.renderOrder = 1;
    return m;
  }

  // 毎フレーム: 半径 farR の中で、穴（holeR）の外にかかる区画を用意する。1 フレームに 1 区画まで作る
  update(px, pz, holeR, farR, night) {
    this.uHole.value = Math.max(0, holeR - 20);
    this.uNight.value = night;
    const on = farR > holeR + 50;
    const T = TILE * G, need = new Set();
    if (on) {
      const t0x = Math.floor((px - farR) / T), t1x = Math.floor((px + farR) / T), t0z = Math.floor((pz - farR) / T), t1z = Math.floor((pz + farR) / T);
      for (let tz = t0z; tz <= t1z; tz++) for (let tx = t0x; tx <= t1x; tx++) {
        const x0 = tx * T, z0 = tz * T;
        const nxp = Math.max(x0, Math.min(px, x0 + T)), nzp = Math.max(z0, Math.min(pz, z0 + T));
        if (Math.hypot(nxp - px, nzp - pz) > farR) continue; // 遠すぎる
        const fx = Math.max(Math.abs(x0 - px), Math.abs(x0 + T - px)), fz = Math.max(Math.abs(z0 - pz), Math.abs(z0 + T - pz));
        if (Math.hypot(fx, fz) < holeR - 30) continue; // まるごと穴の中
        need.add(this.tkey(tx, tz));
      }
    }
    for (const [k, t] of this.tiles) if (!need.has(k)) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); this.tiles.delete(k); }
    // 近い順に 1 つ作る（作り直しも）
    let best = null, bd = Infinity;
    for (const k of need) {
      const t = this.tiles.get(k), ver = this.ver.get(k) || 0;
      if (t && t.ver === ver) continue;
      const [tx, tz] = k.split(',').map(Number);
      const d = Math.hypot((tx + 0.5) * T - px, (tz + 0.5) * T - pz) + (t ? 400 : 0); // 新しい区画を先に
      if (d < bd) { bd = d; best = k; }
    }
    if (best) {
      const [tx, tz] = best.split(',').map(Number);
      const m = this.buildTile(tx, tz);
      const old = this.tiles.get(best);
      if (old) { this.scene.remove(old.mesh); old.mesh.geometry.dispose(); }
      m.userData.city = true; this.scene.add(m);
      this.tiles.set(best, { mesh: m, ver: this.ver.get(best) || 0 });
    }
  }
  clear() { for (const t of this.tiles.values()) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); } this.tiles.clear(); }
}

// 箱 A [x, z, hx, hz, yaw, y0, y1] が箱 B の中にすっぽり入るか
function inside(A, B) {
  if (A[5] < B[5] - 0.2 || A[6] > B[6] + 0.2) return false;
  const c = Math.cos(B[4]), s = Math.sin(B[4]), ca = Math.cos(A[4]), sa = Math.sin(A[4]);
  for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = A[0] + ca * A[2] * p + sa * A[3] * q - B[0], z = A[1] - sa * A[2] * p + ca * A[3] * q - B[1];
    if (Math.abs(x * c - z * s) > B[2] + 0.2 || Math.abs(x * s + z * c) > B[3] + 0.2) return false;
  }
  return true;
}

// 三角形の回りを法線の向きにそろえる（表だけ描くので）
function fixWinding(pos, nor, nv) {
  for (let i = 0; i < nv; i += 3) {
    const a = i * 3, b = a + 3, c = a + 6;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nor[a] + cy * nor[a + 1] + cz * nor[a + 2] < 0) {
      for (let k = 0; k < 3; k++) { const t = pos[b + k]; pos[b + k] = pos[c + k]; pos[c + k] = t; }
    }
  }
}
