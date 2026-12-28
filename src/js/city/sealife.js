// 海の中の景色: 海藻・岩・サンゴ・魚の群れ・差しこむ光。水の近くにいるときだけ、カメラのまわり 44m に置く
// 場所は座標から決まる（同じ所にはいつも同じ物）。湖は海藻と岩と魚だけ、プールと川には出ない
// 軽さ: 種類ごとに 1 回の描画（InstancedMesh）。置き直しは 8m 動くごと、ゆれと魚の尾は頂点シェーダー。水から離れれば何もしない
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { waterAt, smoothHeightAt } from './world.js';
import { hash01, simplex2, smooth, clamp } from './noise.js';

const V = THREE.Vector3, TAU = Math.PI * 2, R = 44, STEP = 3.2;
const paint = (g, f) => { // 頂点の色（f(x, y, z) → [r, g, b]）
  g = g.index ? g.toNonIndexed() : g; if (g.attributes.uv) g.deleteAttribute('uv'); const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.set(f(p.getX(i), p.getY(i), p.getZ(i)), i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
};
const lump = (g, k, s) => { if (!g.index) { g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-3); } const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + k * simplex2(x * s + z * 1.7, y * s - z * 2.3); p.setXYZ(i, x * n, y * n, z * n); } g.computeVertexNormals(); return g; };

function kelpGeo() { // 高さ 1: ねじれた帯 5 本
  const L = [];
  for (let k = 0; k < 5; k++) {
    const g = new THREE.PlaneGeometry(0.085, 1, 1, 7), p = g.attributes.position, h = 0.65 + 0.35 * ((k * 0.618) % 1), a0 = k * 1.26;
    for (let i = 0; i < p.count; i++) { const t = p.getY(i) + 0.5, w = p.getX(i) * (1 - t * 0.75) * (1 + 0.35 * Math.sin(t * 22 + k)), a = a0 + t * 1.8; p.setXYZ(i, Math.cos(a) * w + Math.cos(a0) * (0.05 + t * 0.07), t * h, Math.sin(a) * w + Math.sin(a0) * (0.05 + t * 0.07)); }
    g.computeVertexNormals(); L.push(paint(g, (x, y) => [0.35 + y * 0.6, 0.45 + y * 0.6, 0.25 + y * 0.2]));
  }
  return mergeGeometries(L);
}
function rockGeo() { return paint(lump(new THREE.IcosahedronGeometry(1, 2).scale(1, 0.62, 0.85), 0.28, 1.3), (x, y) => { const g = 0.72 + y * 0.45; return [g, g, g * 0.95]; }); }
function branchCoral() { // 枝サンゴ
  const L = [];
  const limb = (x, y, z, ax, az, l, r, d) => {
    const dir = new V(ax, 1, az).normalize(), g = new THREE.CylinderGeometry(r * 0.72, r, l, 5, 1, true); g.translate(0, l / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), dir)); g.translate(x, y, z);
    L.push(paint(g, (px, py) => { const k = 0.55 + py * 0.6; return [k, k, k]; }));
    const e = new V(x, y, z).addScaledVector(dir, l * 0.95);
    if (d > 0) for (let k = 0, n = d === 2 ? 3 : 2; k < n; k++) { const a = k / n * TAU + x * 9 + d; limb(e.x, e.y, e.z, ax * 0.6 + Math.cos(a) * 0.62, az * 0.6 + Math.sin(a) * 0.62, l * 0.72, r * 0.72, d - 1); }
    else { const t = new THREE.OctahedronGeometry(r * 0.95, 0); t.translate(e.x, e.y, e.z); L.push(paint(t, () => [1.25, 1.25, 1.2])); }
  };
  for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + 0.4; limb(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08, Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.34, 0.06, 2); }
  return mergeGeometries(L);
}
function tableCoral() { // テーブルサンゴ
  const top = lump(new THREE.CylinderGeometry(0.95, 0.6, 0.14, 18, 1), 0.12, 2.1).translate(0, 0.5, 0), top2 = lump(new THREE.CylinderGeometry(0.6, 0.35, 0.11, 14, 1), 0.14, 2.5).translate(0.32, 0.78, 0.12), leg = new THREE.CylinderGeometry(0.2, 0.32, 0.6, 7).translate(0, 0.2, 0);
  const c = (x, y, z) => { const e = Math.min(1.25, 0.6 + Math.hypot(x, z) * 0.6); return [e, e, e]; };
  return mergeGeometries([top, top2, leg].map((g) => paint(g, c)));
}
function brainCoral() { // 丸いサンゴ（しわ）
  let g = new THREE.IcosahedronGeometry(0.6, 4).scale(1, 0.72, 1); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-3); const w = (x, y, z) => Math.sin(x * 21 + Math.sin(z * 13) * 2.2) * 0.5 + 0.5; const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + 0.05 * w(x, y, z); p.setXYZ(i, x * n, y * n, z * n); }
  g.computeVertexNormals(); return paint(g, (x, y, z) => { const k = 0.6 + 0.5 * w(x, y, z); return [k, k, k]; });
}
function fishGeo() { // 頭は +z、長さ 1
  const body = new THREE.SphereGeometry(0.5, 10, 7).scale(0.24, 0.42, 0.84), p = body.attributes.position;
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i), k = z < 0 ? 1 + z * 1.5 : 1; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, z); }
  body.computeVertexNormals();
  const tri = (...a) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.computeVertexNormals(); return paint(g, () => [0.7, 0.7, 0.7]); };
  return mergeGeometries([
    paint(body, (x, y, z) => { if (z > 0.24 && z < 0.34 && Math.abs(y - 0.035) < 0.05 && Math.abs(x) > 0.05) return [0.03, 0.03, 0.03]; const k = y < -0.06 ? 1.35 : 0.85; return [k, k, k]; }),
    tri(0, 0, -0.32, 0, 0.24, -0.62, 0, 0.03, -0.5, 0, 0, -0.32, 0, 0.03, -0.5, 0, -0.24, -0.62), tri(0, 0.15, 0.12, 0, 0.17, -0.22, 0, 0.32, -0.12), tri(0, -0.13, 0.02, 0, -0.27, -0.16, 0, -0.12, -0.2),
  ]);
}
const COR = [[1.0, 0.36, 0.3], [1.0, 0.6, 0.25], [0.85, 0.35, 0.75], [0.98, 0.82, 0.45], [0.45, 0.55, 0.95], [0.95, 0.5, 0.6]];
const FISH = [ // 群れの種類: 色・大きさ・数・速さ
  { c: [0.95, 0.72, 0.15], s: 0.3, n: 16, v: 1.3 }, { c: [0.35, 0.62, 0.95], s: 0.24, n: 22, v: 1.7 }, { c: [0.75, 0.8, 0.86], s: 0.42, n: 14, v: 2.1 }, { c: [0.95, 0.38, 0.25], s: 0.36, n: 9, v: 1.0 }, { c: [0.6, 0.66, 0.72], s: 0.2, n: 26, v: 2.0 },
];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new V(), _s = new V(), _c = new THREE.Color(), _x = new V(), _y = new V(), _z = new V();

export class SeaLife {
  constructor(GM) { this.GM = GM; this.on = false; this.ready = false; this.t = 0; this.ox = this.oz = 1e9; this.u = { uLT: { value: 0 }, uLC: { value: new V() } }; }
  build() {
    this.ready = true; this.grp = new THREE.Group(); this.GM.scene.add(this.grp);
    const mat = (sway, o = {}) => {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, ...o });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uLT = this.u.uLT; sh.uniforms.uLC = this.u.uLC;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uLT; uniform vec3 uLC;').replace('#include <begin_vertex>', `vec3 transformed = position;
  vec3 iO = instanceMatrix[3].xyz; float ph = iO.x * 0.7 + iO.z * 0.9;
  ${sway === 1 ? 'float hh = position.y * position.y; transformed.x += hh * (0.13 * sin(uLT * 0.9 + ph + position.y * 2.5) + 0.05 * sin(uLT * 2.1 + ph * 1.7)); transformed.z += hh * 0.1 * cos(uLT * 0.7 + ph * 1.3 + position.y * 2.0);' : sway === 2 ? 'float tz = clamp(0.25 - position.z, 0.0, 1.0); transformed.x += tz * tz * 0.42 * sin(uLT * 9.0 + float(gl_InstanceID) * 2.4 + position.z * 4.0);' : ''}
  transformed *= ${sway === 2 ? '1.0' : `1.0 - smoothstep(${(R - 9).toFixed(1)}, ${(R - 1).toFixed(1)}, distance(iO.xz, uLC.xz))`}; // 遠くは小さくなって消える`);
      };
      m.customProgramCacheKey = () => 'sealife' + sway; return m;
    };
    const add = (geo, m, n) => { const im = new THREE.InstancedMesh(geo, m, n); im.setColorAt(0, _c.set(0xffffff)); im.count = 0; im.frustumCulled = false; im.receiveShadow = false; this.grp.add(im); return im; };
    const still = mat(0);
    this.k = { kelp: add(kelpGeo(), mat(1), 420), rock: add(rockGeo(), still, 220), br: add(branchCoral(), still, 110), tb: add(tableCoral(), still, 70), bn: add(brainCoral(), still, 90), fish: add(fishGeo(), mat(2, { roughness: 0.4, metalness: 0.15 }), 200) };
    this.k.fish.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 差しこむ光（上ほど明るい縦の帯）
    this.rayM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uC: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 vU; varying float vA; void main() { vU = uv; vA = instanceColor.r; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vU; varying float vA; uniform vec3 uC; void main() { float e = sin(vU.x * 3.14159); gl_FragColor = vec4(uC * vA * e * e * pow(vU.y, 1.3) * (0.7 + 0.3 * sin(vU.x * 17.0)), 1.0); }' });
    this.rays = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0), this.rayM, 12); this.rays.setColorAt(0, _c.set(0)); this.rays.frustumCulled = false; this.rays.renderOrder = 4; this.grp.add(this.rays);
    this.schools = [];
  }
  // まわりに置き直す
  place(cx, cz, lvl, sea) {
    const K = this.k, y0 = this.oy = lvl; this.ox = cx; this.oz = cz; this.grp.position.set(cx, y0, cz);
    for (const n of ['kelp', 'rock', 'br', 'tb', 'bn']) K[n].count = 0;
    const put = (im, x, y, z, sx, sy, sz, yaw, tilt, r, g, b) => { if (im.count >= im.instanceMatrix.count) return; _m.compose(_p.set(x - cx, y - y0, z - cz), _q.setFromEuler(_e.set(tilt, yaw, tilt * 0.6)), _s.set(sx, sy, sz)); im.setMatrixAt(im.count, _m); im.setColorAt(im.count++, _c.setRGB(r, g, b)); };
    const n = Math.ceil(R / STEP), I0 = Math.round(cx / STEP), J0 = Math.round(cz / STEP);
    for (let j = J0 - n; j <= J0 + n; j++) for (let i = I0 - n; i <= I0 + n; i++) {
      const h = hash01(i, j, 911), h2 = hash01(i, j, 912), x = (i + h * 0.9) * STEP, z = (j + h2 * 0.9) * STEP;
      if ((x - cx) ** 2 + (z - cz) ** 2 > R * R) continue;
      const kind = hash01(i, j, 913), reef = smooth(0.0, 0.5, simplex2(x * 0.021 + 7, z * 0.021 - 3)), weed = smooth(-0.05, 0.45, simplex2(x * 0.026 - 11, z * 0.026 + 5));
      const pr = 0.06 + reef * 0.22, pc = sea ? reef * 0.5 : 0, pk = 0.05 + weed * 0.55;
      if (kind > pr + pc + pk) continue;
      const w = waterAt(x, z); if (!w || w.level !== lvl) continue;
      const y = smoothHeightAt(x, z), dep = lvl - y; if (dep < 1.3) continue;
      const q = hash01(i, j, 914), yaw = q * TAU;
      if (kind < pr) { const s = Math.min(dep * 0.4, 0.35 + q * q * 1.5), g = 0.32 + h * 0.2; put(K.rock, x, y + s * 0.15, z, s * (0.8 + h2 * 0.6), s, s, yaw, (h - 0.5) * 0.5, g * 0.95, g, g * 0.92); }
      else if (kind < pr + pc) {
        if (dep > 17 || dep < 1.8) continue;
        const c = COR[Math.floor(h * 5.99)], t = hash01(i, j, 915), s = Math.min(dep * 0.45, 0.7 + q * 0.9);
        put(t < 0.45 ? K.br : t < 0.68 ? K.tb : K.bn, x, y - 0.06, z, s, s, s, yaw, (h2 - 0.5) * 0.25, c[0] * 0.62, c[1] * 0.55, c[2] * 0.55);
      } else { const H = Math.min(dep * 0.85, 1.1 + q * q * 5.5), t = 0.8 + h * 0.7; put(K.kelp, x, y - 0.08, z, 1.6 + H * 0.35, H, 1.6 + H * 0.35, yaw, 0, 0.3 * t, 0.42 * t, 0.12 * t); }
    }
    for (const nm of ['kelp', 'rock', 'br', 'tb', 'bn']) { const im = K[nm]; im.visible = im.count > 0; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; }
  }
  // 魚の群れ: まん中が水の中をゆっくり回り、1 匹ずつ少しずれてついていく。人が近づくと散る
  school(i, cx, cz, lvl) {
    for (let t = 0; t < 6; t++) {
      const a = Math.random() * TAU, d = 12 + Math.random() * 24, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, w = waterAt(x, z);
      if (!w || w.level !== lvl) continue; const f = smoothHeightAt(x, z); if (lvl - f < 2.2) continue;
      const D = FISH[Math.floor(Math.random() * FISH.length)];
      return { D, x, z, y: f + 0.8 + Math.random() * Math.min(5, lvl - f - 1.5), a: Math.random() * TAU, turn: 0, tt: 0, sc: 0, f: Array.from({ length: D.n }, () => ({ o: new V((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 2.6), p: null, yaw: 0, ph: Math.random() * TAU, s: 0.8 + Math.random() * 0.4 })) };
    }
    return null;
  }
  fish(dt, cx, cz, lvl, P) {
    const im = this.k.fish; im.count = 0;
    if (this.schools.length < 5 && Math.random() < dt * 4) { const s = this.school(0, cx, cz, lvl); if (s) this.schools.push(s); }
    for (const s of [...this.schools]) {
      if ((s.x - cx) ** 2 + (s.z - cz) ** 2 > 48 * 48 || s.lvl !== undefined && s.lvl !== lvl) { this.schools.splice(this.schools.indexOf(s), 1); continue; }
      s.lvl = lvl; s.tt -= dt;
      if (s.tt <= 0) { s.tt = 0.5; const ax = s.x + Math.sin(s.a) * 5, az = s.z + Math.cos(s.a) * 5, w = waterAt(ax, az), f = smoothHeightAt(ax, az); s.floor = f; s.turn = !w || w.level !== lvl || lvl - f < 2 ? 1.6 : (Math.random() - 0.5) * 0.7; }
      const px = s.x - P.x, py = s.y - P.y - 1, pz = s.z - P.z, near = px * px + pz * pz + py * py < 20;
      if (near) { s.sc = 1; s.a += Math.atan2(Math.sin(Math.atan2(px, pz) - s.a), Math.cos(Math.atan2(px, pz) - s.a)) * Math.min(1, dt * 5); } else { s.sc = Math.max(0, s.sc - dt * 0.6); s.a += s.turn * dt; }
      const v = s.D.v * (1 + s.sc * 2.2); s.x += Math.sin(s.a) * v * dt; s.z += Math.cos(s.a) * v * dt;
      s.y += (clamp(s.y, (s.floor ?? -1e9) + 0.9, lvl - 1) - s.y) * Math.min(1, dt * 1.5);
      const sa = Math.sin(s.a), ca = Math.cos(s.a), sp = 1 + s.sc * 0.9;
      for (const f of s.f) {
        const wx = Math.sin(this.t * 0.6 + f.ph) * 0.35, wy = Math.sin(this.t * 0.8 + f.ph * 2) * 0.2, ox = (f.o.x + wx) * sp, oz = f.o.z * sp;
        const tx = s.x + ox * ca + oz * sa, tz = s.z - ox * sa + oz * ca, ty = s.y + (f.o.y + wy) * sp;
        if (!f.p) { f.p = new V(tx, ty, tz); f.yaw = s.a; }
        const k = 1 - Math.exp(-dt * 2.4), lx = f.p.x, lz = f.p.z, ly = f.p.y; f.p.x += (tx - lx) * k + sa * v * dt * 0.6; f.p.z += (tz - lz) * k + ca * v * dt * 0.6; f.p.y = Math.min(lvl - 0.35, ly + (ty - ly) * k);
        const mx = f.p.x - lx, mz = f.p.z - lz; if (mx * mx + mz * mz > 1e-7) { const d = Math.atan2(mx, mz) - f.yaw; f.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 6); }
        if (im.count >= 200) break;
        const S = s.D.s * f.s; _m.compose(_p.set(f.p.x - this.ox, f.p.y - this.oy, f.p.z - this.oz), _q.setFromEuler(_e.set(0, f.yaw, 0)), _s.setScalar(S)); im.setMatrixAt(im.count, _m); im.setColorAt(im.count++, _c.setRGB(...s.D.c));
      }
    }
    im.visible = im.count > 0; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
  }
  update(dt, cam, sunDir) {
    const w = waterAt(cam.x, cam.z), lvl = w ? w.level : 0, kind = w ? w.kind : 0;
    const on = !!w && (kind === 1 || kind === 2) && cam.y < lvl + 2.5 && lvl - smoothHeightAt(cam.x, cam.z) > 1.2;
    if (!on) { if (this.on) { this.on = false; this.grp.visible = false; this.schools.length = 0; this.ox = 1e9; } return; }
    if (!this.ready) this.build();
    this.on = true; this.grp.visible = true; this.t += dt; this.u.uLT.value = this.t;
    if ((cam.x - this.ox) ** 2 + (cam.z - this.oz) ** 2 > 64 || this.oy !== lvl) this.place(Math.round(cam.x / 4) * 4, Math.round(cam.z / 4) * 4, lvl, kind === 1);
    this.u.uLC.value.set(cam.x - this.ox, 0, cam.z - this.oz);
    this.fish(Math.min(dt, 0.1), cam.x, cam.z, lvl, this.GM.P.pos);
    // 光の帯: 太陽の向きにかたむき、ゆっくり明るさが変わる。浅い所ほど、昼ほど強い
    const day = this.GM.day, vis = cam.y < lvl - 0.1 && day > 0.05; this.rays.visible = vis; if (!vis) return;
    const deep = clamp((lvl - cam.y) / 26, 0, 1); this.rayM.uniforms.uC.value.setRGB(0.16, 0.42, 0.42).multiplyScalar(day * (1 - deep * 0.75) * 0.55);
    _y.set(-sunDir.x, -Math.max(0.55, sunDir.y), -sunDir.z).normalize().negate();
    for (let i = 0; i < 12; i++) {
      const cell = 11, gx = Math.round(cam.x / cell) + (i % 4) - 1.5, gz = Math.round(cam.z / cell) + Math.floor(i / 4) - 1, h = hash01(Math.floor(gx), gz, 921), x = (gx + h) * cell, z = (gz + hash01(Math.floor(gx), gz, 922)) * cell;
      _z.set(cam.x - x, 0, cam.z - z); const d = _z.length(); _x.crossVectors(_y, _z).normalize(); _z.crossVectors(_x, _y);
      const L = 13 + h * 9; _m.makeBasis(_x, _y, _z).scale(_s.set(1.4 + h * 2.4, L, 1)); _m.setPosition(x - this.ox, 0, z - this.oz); this.rays.setMatrixAt(i, _m);
      _c.setRGB((0.35 + 0.65 * Math.max(0, Math.sin(this.t * (0.25 + h * 0.3) + h * 40))) * smooth(2, 7, d) * (1 - smooth(20, 30, d)), 0, 0); this.rays.setColorAt(i, _c);
    }
    this.rays.instanceMatrix.needsUpdate = true; this.rays.instanceColor.needsUpdate = true;
  }
}
