// 見た目の効果: タイヤ痕、煙・砂ぼこり・火花・水・炎（Points）、壊れて飛ぶ小物（剛体）、車の炎上と爆発
import * as THREE from 'three';
import { Body, boxInertia } from './physics.js';
import { SURF } from './world.js';
import { clamp } from './noise.js';

const V = THREE.Vector3;
const _a = new V(), _b = new V(), _n = new V(), _s = new V(), _q = new THREE.Quaternion();

// ---------------------------------------------------------------- 粒子
const P_VERT = `
attribute vec4 pcol; attribute float psize; varying vec4 vCol; uniform float uScale;
#include <common>
#include <fog_pars_vertex>
void main(){
  vCol = pcol;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float dz = -mvPosition.z;
  // カメラのすぐ前の粒は画面いっぱいの大きな四角になるので、近いほど小さく薄く
  vCol.a *= smoothstep(0.6, 3.0, dz);
  gl_PointSize = min(psize * uScale / max(dz, 0.6), 512.0);
  gl_Position = projectionMatrix * mvPosition;
  // 壊れた値（NaN）の粒は描かない（光のにじみ処理で黒い四角に広がる）
  if (isnan(dz) || isnan(psize) || any(isnan(pcol))) { gl_PointSize = 0.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec4(0.0); }
  #include <fog_vertex>
}`;
const P_FRAG = `
uniform sampler2D map; uniform vec3 uLight; varying vec4 vCol;
#include <common>
#include <fog_pars_fragment>
void main(){
  vec4 t = texture2D(map, gl_PointCoord);
  gl_FragColor = vec4(clamp(vCol.rgb * uLight, 0.0, 16.0), clamp(t.a * vCol.a, 0.0, 1.0));
  if (!(gl_FragColor.a >= 0.004)) discard;
  #include <fog_fragment>
}`;

class Particles {
  constructor(scene, max, map, additive) {
    this.max = this.cap = max; this.n = 0; // cap: 画質に合わせた上限（減らすと、超えた分は次々に置きかわる）
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.rgb = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.drag = new Float32Array(max); this.grav = new Float32Array(max); this.fadeIn = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('pcol', this.aCol); g.setAttribute('psize', this.aSize);
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: map }, uScale: { value: 500 }, uLight: { value: new THREE.Color(1, 1, 1) } }]),
      vertexShader: P_VERT, fragmentShader: P_FRAG, fog: true,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mat.uniforms.map.value = map;
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2.5; // 水面（2）より後
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag = 1, grav = 0, fadeIn = 0) {
    if (!Number.isFinite(x + y + z + vx + vy + vz + s0 + s1 + a) || !(life > 0)) return; // 壊れた値は出さない
    let i = this.n;
    if (i >= this.cap) { i = Math.floor(Math.random() * Math.min(this.n, this.max)); } else this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.rgb[i * 3] = r; this.rgb[i * 3 + 1] = g; this.rgb[i * 3 + 2] = b;
    this.life[i] = 0; this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a;
    this.drag[i] = drag; this.grav[i] = grav; this.fadeIn[i] = fadeIn;
  }
  update(dt) {
    if (this.n > this.cap) this.n = this.cap; // 画質が下がったら、超えた分はすぐ消す
    let i = 0;
    while (i < this.n) {
      this.life[i] += dt;
      const t = this.life[i] / this.maxLife[i];
      if (t >= 1) {
        const j = --this.n;
        if (i !== j) {
          for (let k = 0; k < 3; k++) { this.pos[i * 3 + k] = this.pos[j * 3 + k]; this.vel[i * 3 + k] = this.vel[j * 3 + k]; this.rgb[i * 3 + k] = this.rgb[j * 3 + k]; }
          this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j]; this.s0[i] = this.s0[j]; this.s1[i] = this.s1[j];
          this.a0[i] = this.a0[j]; this.drag[i] = this.drag[j]; this.grav[i] = this.grav[j]; this.fadeIn[i] = this.fadeIn[j];
        }
        continue;
      }
      const d = Math.exp(-this.drag[i] * dt);
      const i3 = i * 3;
      this.vel[i3] *= d; this.vel[i3 + 1] = this.vel[i3 + 1] * d + this.grav[i] * dt; this.vel[i3 + 2] *= d;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const fi = this.fadeIn[i] > 0 ? Math.min(1, t / this.fadeIn[i]) : 1;
      const a = this.a0[i] * fi * (1 - t) * (1 - t * 0.3);
      const i4 = i * 4;
      this.col[i4] = this.rgb[i3]; this.col[i4 + 1] = this.rgb[i3 + 1]; this.col[i4 + 2] = this.rgb[i3 + 2]; this.col[i4 + 3] = a;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t);
      i++;
    }
    this.points.geometry.setDrawRange(0, this.n);
    // 生きている粒の分だけ GPU に送る。0 個なら描かない
    this.points.visible = this.n > 0;
    if (!this.n) return;
    for (const [a, k] of [[this.aPos, 3], [this.aCol, 4], [this.aSize, 1]]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * k); a.needsUpdate = true; }
  }
  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }
}

// ---------------------------------------------------------------- タイヤ痕
class Skids {
  constructor(scene, max = 4000) {
    this.max = max; this.head = 0; this.count = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 4 * 3);
    this.col = new Float32Array(max * 4 * 4);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) { const v = i * 4; idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6); }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('color', this.aCol);
    g.setDrawRange(0, 0);
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.lo = Infinity; this.hi = -1;
  }
  // 車輪ごとに前回の端点を覚えて帯をつなげる
  add(w, px, py, pz, nx, ny, nz, dx, dz, width, alpha, r, g, b) {
    const st = w.skid || (w.skid = { on: false, x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, a: 0 });
    // 横方向 = 法線 × 進行方向
    _n.set(nx, ny, nz); _a.set(dx, 0, dz).normalize(); _s.crossVectors(_n, _a).normalize().multiplyScalar(width / 2);
    const lx = px + _s.x, ly = py + _s.y, lz = pz + _s.z, rx = px - _s.x, ry = py - _s.y, rz = pz - _s.z;
    if (!st.on) { Object.assign(st, { on: true, x: px, y: py, z: pz, lx, ly, lz, rx, ry, rz, a: alpha }); return; }
    const dd = (px - st.x) ** 2 + (pz - st.z) ** 2;
    if (dd < 0.09) return;
    if (dd > 16) { Object.assign(st, { x: px, y: py, z: pz, lx, ly, lz, rx, ry, rz, a: alpha }); return; }
    const i = this.head;
    const P = this.pos, C = this.col, o = i * 12, c = i * 16;
    P[o] = st.lx; P[o + 1] = st.ly; P[o + 2] = st.lz; P[o + 3] = st.rx; P[o + 4] = st.ry; P[o + 5] = st.rz;
    P[o + 6] = lx; P[o + 7] = ly; P[o + 8] = lz; P[o + 9] = rx; P[o + 10] = ry; P[o + 11] = rz;
    for (let k = 0; k < 4; k++) { C[c + k * 4] = r; C[c + k * 4 + 1] = g; C[c + k * 4 + 2] = b; C[c + k * 4 + 3] = k < 2 ? st.a : alpha; }
    Object.assign(st, { x: px, y: py, z: pz, lx, ly, lz, rx, ry, rz, a: alpha });
    this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i);
    this.head = (i + 1) % this.max;
    this.count = Math.min(this.max, this.count + 1);
  }
  end(w) { if (w.skid) w.skid.on = false; }
  flush() {
    if (this.hi < 0) return;
    this.aPos.clearUpdateRanges(); this.aCol.clearUpdateRanges();
    this.aPos.addUpdateRange(this.lo * 12, (this.hi - this.lo + 1) * 12);
    this.aCol.addUpdateRange(this.lo * 16, (this.hi - this.lo + 1) * 16);
    this.aPos.needsUpdate = true; this.aCol.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, this.count * 6);
    this.lo = Infinity; this.hi = -1;
  }
  clear() { this.count = 0; this.head = 0; this.mesh.geometry.setDrawRange(0, 0); }
}

// ---------------------------------------------------------------- 本体
// 壊れたときの手応え（この速さ m/s 未満では壊れずに止まる）
export const BREAK_SPEED = { lamp: 6, signal: 8, pedPole: 4, hydrant: 3.5, trash: 1.2, bench: 2.2, mailbox: 1.2, pole: 13, streetTree: 7, cone: 0.5 };

export class Effects {
  constructor({ scene, M, props, world, audio }) {
    this.scene = scene; this.M = M; this.P = props; this.world = world; this.audio = audio;
    this.smoke = new Particles(scene, 2600, M.smokeTex, false);
    this.glow = new Particles(scene, 1600, M.glowTex, true);
    this.skids = new Skids(scene);
    this.debris = [];
    this.hydrants = [];
    this.light = new THREE.Color(1, 1, 1);
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.6, metalness: 0.3 });
    this.time = 0;
  }
  setScale(s) { this.smoke.mat.uniforms.uScale.value = s; this.glow.mat.uniforms.uScale.value = s; }
  setLight(day) {
    // 煙の明るさ（夜は暗く）
    const l = 0.12 + 0.88 * day;
    this.smoke.mat.uniforms.uLight.value.setRGB(l, l * 0.98 + 0.02 * (1 - day), l + 0.04 * (1 - day));
    this.skids.mat.color.setScalar(1);
  }

  // ------------------------------------------------ 小物が壊れた
  spawnDebris(s, car, carVel, contactP) {
    const def = this.P[s.kind];
    if (!def) return;
    const body = new Body({ mass: def.mass, shapes: [{ c: new V(0, 0, 0), h: new V(def.half[0], def.half[1], def.half[2]) }], inertia: boxInertia(def.mass, def.half[0], def.half[1] * 0.85, def.half[2]), friction: 0.6, restitution: 0.15, canSleep: true, kind: 'debris' });
    _q.setFromAxisAngle(_a.set(0, 1, 0), s.yaw || 0);
    body.setPose(new V(s.c.x, s.c.y + 0.02, s.c.z), _q);
    const sp = carVel.length();
    const tall = def.half[1] > 1.2;
    const k = tall ? 0.55 : 1.15;
    body.v.set(carVel.x * k + (Math.random() - 0.5) * 1.5, (tall ? 0.6 : 1.5 + sp * 0.08) + Math.random(), carVel.z * k + (Math.random() - 0.5) * 1.5);
    _a.set(carVel.x, 0, carVel.z); if (_a.lengthSq() > 1e-6) _a.normalize();
    const wv = new V(0, 1, 0).cross(_a).multiplyScalar(tall ? sp * 0.09 : sp * 0.25);
    body.w.copy(wv).add(new V((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2));
    const grp = new THREE.Group();
    const mat = def.foliage ? this.M.foliage : this.M.prop;
    const m = new THREE.Mesh(def.geo, mat); m.position.y = -def.cy; m.castShadow = true; m.receiveShadow = true; grp.add(m);
    if (s.kind === 'lamp') { const bm = new THREE.Mesh(def.bulb, this.debrisMat); bm.position.y = -def.cy; grp.add(bm); }
    this.scene.add(grp);
    this.world.add(body);
    body.userData = { debris: true };
    if (car) { body.ignore = car; body.ignoreT = 0.35; }
    this.debris.push({ body, grp, t: 0, kind: s.kind });
    // 車側の運動量を減らす
    if (car) {
      // 運動量の保存: M·V = M·V' + m·u
      const f = def.mass / car.mass * 0.85;
      car.v.x -= body.v.x * f; car.v.z -= body.v.z * f;
      const J = def.mass * sp * 0.6;
      if (J > car.impact) { car.impact = J; car.impactP.copy(contactP); car.impactN.set(-_a.x, 0, -_a.z); car.impactStatic = true; }
    }
    // 破片の火花・ほこり
    for (let i = 0; i < 12; i++) this.glow.emit(contactP.x, contactP.y, contactP.z, carVel.x * 0.5 + (Math.random() - 0.5) * 6, Math.random() * 4, carVel.z * 0.5 + (Math.random() - 0.5) * 6, 0.3 + Math.random() * 0.3, 0.05, 0.03, 5, 3.2, 1.2, 1, 1.5, -9.8);
    for (let i = 0; i < 5; i++) this.smoke.emit(s.c.x, s.baseY + 0.4, s.c.z, (Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2, 1.6, 0.6, 2.6, 0.55, 0.52, 0.48, 0.35, 1.2, 0.3);
    if (s.kind === 'hydrant') this.hydrants.push({ x: s.c.x, y: s.baseY + 0.3, z: s.c.z, t: 40 });
    if (this.audio) this.audio.breakProp(s.kind, s.c, Math.min(1, sp / 15));
    if (this.debris.length > 60) this.removeDebris(this.debris[0]);
  }
  removeDebris(d) {
    this.world.remove(d.body);
    this.scene.remove(d.grp);
    const i = this.debris.indexOf(d); if (i >= 0) this.debris.splice(i, 1);
  }
  clearDebris() { while (this.debris.length) this.removeDebris(this.debris[0]); this.hydrants.length = 0; this.smoke.clear(); this.glow.clear(); }

  // ------------------------------------------------ 毎フレーム
  // 傷んだ車の煙と炎（ほかの人の車にも net.js / networld.js から使う）
  damageFx(car, dt) {
    const S = this.smoke, Gl = this.glow, b = car.body;
    const g = car.spec.geo, sh = car.model && car.model.shape;
    if (sh && g.yCowl !== undefined) b.localToWorld(0, g.yCowl - car.cgH, (g.truck ? g.zA : sh.zF - 0.9) - car.comZ, _b);
    else _b.set(b.pos.x, b.pos.y + 0.6, b.pos.z);
    const sev = 1 - car.health / 450;
    const rate = (6 + sev * 30) * dt;
    const dark = car.health < 180 ? 0.12 : 0.55;
    for (let k = 0; k < rate + Math.random() - 0.5; k++) {
      const r = Math.random();
      S.emit(_b.x + (Math.random() - 0.5) * 0.5, _b.y + 0.1, _b.z + (Math.random() - 0.5) * 0.5, b.v.x * 0.6 + (Math.random() - 0.5), 1.2 + Math.random() * 1.5, b.v.z * 0.6 + (Math.random() - 0.5),
        2 + r * 2.5, 0.5, 3 + sev * 3, dark, dark, dark * 1.02, 0.3 + sev * 0.35, 0.8, 0.6, 0.05);
    }
    if (car.health < 100 || car.burnT > 0) {
      const fr = (car.exploded ? 6 : 28) * dt;
      for (let k = 0; k < fr + Math.random() - 0.5; k++) {
        Gl.emit(_b.x + (Math.random() - 0.5) * 0.9, _b.y + 0.05, _b.z + (Math.random() - 0.5) * 0.9, b.v.x * 0.8 + (Math.random() - 0.5) * 0.6, 1.5 + Math.random() * 2, b.v.z * 0.8 + (Math.random() - 0.5) * 0.6,
          0.35 + Math.random() * 0.35, 0.9, 0.25, 4.5, 1.5 + Math.random(), 0.3, 0.8, 1, 1.2, 0.15);
      }
    }
  }
  // fx: 車ごとのこのフレームの衝撃・擦れ { car, dv, p, scrape, sp }
  update(dt, cars, player, camPos, alpha, hits) {
    this.time += dt;
    const S = this.smoke, Gl = this.glow;
    for (const car of cars) {
      const b = car.body;
      const near = b.pos.distanceToSquared(camPos) < 200 * 200;
      const up = b.ax[1];
      // ボートの航跡（白い泡としぶき）
      if (car.boat) {
        if (near && car.wet > 0.3 && car.speed > 2.5) {
          const g = car.spec.geo, f = b.ax[2], l = b.ax[0];
          const rate = Math.min(1, car.speed / 14) * 40 * dt;
          for (let k = 0; k < rate + Math.random() - 0.5; k++) {
            const r = Math.random(), side = Math.random() < 0.5 ? -1 : 1;
            const bx = b.pos.x - f.x * g.L * 0.5 + l.x * side * g.W * 0.3, bz = b.pos.z - f.z * g.L * 0.5 + l.z * side * g.W * 0.3;
            S.emit(bx, b.pos.y - car.cgH + 0.15, bz, -f.x * 1.5 + l.x * side * 1.4 + (Math.random() - 0.5), 0.8 + Math.random() * 1.4, -f.z * 1.5 + l.z * side * 1.4 + (Math.random() - 0.5),
              1.1 + r * 0.9, 0.5, 2.2 + r * 1.5, 0.93, 0.95, 0.96, 0.32, 1.1, 0.5, 0.04);
          }
        }
        continue;
      }
      for (const w of car.wheels) {
        if (!w.contact || !near) { this.skids.end(w); continue; }
        const paved = w.surf === SURF.ASPHALT || w.surf === SURF.CONCRETE;
        const slip = w.slipV;
        // タイヤ痕
        const lateral = Math.abs(Math.sin(w.alpha)) * car.speed;
        const mark = paved ? (slip > 3.2 && (Math.abs(w.kappa) > 0.16 || lateral > 2.4)) : (car.speed > 2.5 || slip > 2);
        if (mark) {
          const a = paved ? clamp((slip - 3) / 8, 0.12, 0.75) : clamp(0.18 + slip * 0.04, 0.18, 0.5);
          const vx = b.v.x, vz = b.v.z;
          const dl = Math.hypot(vx, vz) > 0.5 ? 1 : 0;
          const dx = dl ? vx : b.ax[2].x, dz = dl ? vz : b.ax[2].z;
          const off = 0.025;
          if (paved) this.skids.add(w, w.cp.x + w.cn.x * off, w.cp.y + w.cn.y * off, w.cp.z + w.cn.z * off, w.cn.x, w.cn.y, w.cn.z, dx, dz, car.spec.geo.wheelW * 0.9, a, 0.02, 0.02, 0.022);
          else this.skids.add(w, w.cp.x + w.cn.x * off, w.cp.y + w.cn.y * off, w.cp.z + w.cn.z * off, w.cn.x, w.cn.y, w.cn.z, dx, dz, car.spec.geo.wheelW * 1.05, a, 0.11, 0.085, 0.055);
        } else this.skids.end(w);
        // タイヤの煙・ほこり
        if (paved && slip > 6) {
          const rate = clamp((slip - 6) / 12, 0, 1) * 32 * dt;
          for (let k = 0; k < rate + Math.random() - 0.5; k++) {
            const r = Math.random();
            S.emit(w.cp.x + (Math.random() - 0.5) * 0.3, w.cp.y + 0.25, w.cp.z + (Math.random() - 0.5) * 0.3,
              b.v.x * 0.25 + (Math.random() - 0.5) * 1.6, 0.5 + Math.random() * 0.7, b.v.z * 0.25 + (Math.random() - 0.5) * 1.6,
              1.6 + r * 1.6, 0.6, 3.0 + r * 1.6, ...(car.smokeC ? [car.smokeC.r, car.smokeC.g, car.smokeC.b, 0.4] : [0.86, 0.86, 0.88, 0.22]), 1.3, 0.12, 0.08);
          }
        } else if (!paved && (car.speed > 4 || slip > 3)) {
          const rate = clamp(car.speed / 25 + slip / 12, 0, 1.2) * (w.surf === SURF.DIRT ? 50 : 22) * dt;
          for (let k = 0; k < rate + Math.random() - 0.5; k++) {
            const r = Math.random();
            S.emit(w.cp.x, w.cp.y + 0.2, w.cp.z, b.v.x * 0.15 + (Math.random() - 0.5) * 1.5, 0.4 + Math.random() * 0.9, b.v.z * 0.15 + (Math.random() - 0.5) * 1.5,
              1.6 + r * 1.8, 0.5, 3.5 + r * 2, w.surf === SURF.DIRT ? 0.62 : 0.5, w.surf === SURF.DIRT ? 0.52 : 0.47, w.surf === SURF.DIRT ? 0.4 : 0.36, 0.26, 1.2, 0.1, 0.06);
          }
        }
      }
      // 損傷の煙と炎
      if (car.health < 450 && near) this.damageFx(car, dt);
    }
    // 衝突の火花
    for (const h of hits) {
      if (h.scrape > 1.2 && h.sp > 3) {
        const n = Math.min(14, h.scrape * 1.6 * dt * 60);
        for (let k = 0; k < n; k++) {
          Gl.emit(h.scrapeP.x, h.scrapeP.y, h.scrapeP.z, h.v.x * 0.7 + (Math.random() - 0.5) * 5, Math.random() * 3.5, h.v.z * 0.7 + (Math.random() - 0.5) * 5,
            0.25 + Math.random() * 0.4, 0.06, 0.03, 6, 3.6, 1.4, 1, 1.8, -9.8);
        }
      }
      if (h.dv > 5) {
        const n = Math.min(40, (h.dv - 4) * 4);
        for (let k = 0; k < n; k++) Gl.emit(h.p.x, h.p.y, h.p.z, (Math.random() - 0.5) * 9, Math.random() * 5, (Math.random() - 0.5) * 9, 0.3 + Math.random() * 0.5, 0.06, 0.03, 6, 3.8, 1.6, 1, 1.4, -9.8);
        for (let k = 0; k < n / 4; k++) S.emit(h.p.x, h.p.y, h.p.z, (Math.random() - 0.5) * 3, Math.random() * 1.5, (Math.random() - 0.5) * 3, 1.5 + Math.random(), 0.6, 2.8, 0.6, 0.58, 0.55, 0.3, 1.5, 0.2);
      }
    }
    // 消火栓の水
    for (let i = this.hydrants.length - 1; i >= 0; i--) {
      const hy = this.hydrants[i];
      hy.t -= dt;
      if (hy.t <= 0 || (hy.x - camPos.x) ** 2 + (hy.z - camPos.z) ** 2 > 300 * 300) { this.hydrants.splice(i, 1); continue; }
      const f = Math.min(1, hy.t / 5);
      for (let k = 0; k < 90 * dt * f; k++) {
        const r = Math.random();
        S.emit(hy.x + (Math.random() - 0.5) * 0.15, hy.y, hy.z + (Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 1.4, 10 + Math.random() * 4, (Math.random() - 0.5) * 1.4,
          1.5 + r * 0.6, 0.25, 1.6, 0.85, 0.9, 0.96, 0.55, 0.25, -9.8);
      }
      for (let k = 0; k < 25 * dt * f; k++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * 2.5;
        S.emit(hy.x + Math.cos(a) * r, hy.y - 0.2, hy.z + Math.sin(a) * r, Math.cos(a), 0.3, Math.sin(a), 1.2, 0.8, 2.2, 0.9, 0.93, 0.98, 0.18, 1, 0.1);
      }
    }
    if (this.audio) {
      let best = Infinity;
      for (const hy of this.hydrants) best = Math.min(best, Math.hypot(hy.x - camPos.x, hy.y - camPos.y, hy.z - camPos.z));
      this.audio.setHydrant(best);
    }
    // 壊れた小物（遠いものから消す）
    for (const d of [...this.debris]) {
      d.t += dt;
      const b = d.body;
      if ((b.pos.x - player.body.pos.x) ** 2 + (b.pos.z - player.body.pos.z) ** 2 > 320 * 320 || b.pos.y < -100) { this.removeDebris(d); continue; }
      d.grp.position.lerpVectors(b.prevPos, b.pos, alpha);
      d.grp.quaternion.slerpQuaternions(b.prevQ, b.q, alpha);
    }
    S.update(dt); Gl.update(dt); this.skids.flush();
  }

  // 爆発
  explode(p, v) {
    const S = this.smoke, Gl = this.glow;
    for (let k = 0; k < 140; k++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2, sp = 4 + Math.random() * 12;
      Gl.emit(p.x, p.y + 0.5, p.z, v.x + Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 2, v.z + Math.sin(a) * Math.cos(e) * sp, 0.5 + Math.random() * 0.8, 2.8, 1.0, 6, 2.4 + Math.random() * 1.5, 0.5, 1, 2.2, -1);
    }
    for (let k = 0; k < 60; k++) Gl.emit(p.x, p.y + 0.5, p.z, (Math.random() - 0.5) * 30, Math.random() * 18, (Math.random() - 0.5) * 30, 0.8 + Math.random(), 0.12, 0.05, 6, 4, 1.8, 1, 0.6, -9.8);
    for (let k = 0; k < 70; k++) {
      const r = Math.random();
      S.emit(p.x + (Math.random() - 0.5) * 2, p.y + 0.6 + Math.random() * 2, p.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 7, 2 + Math.random() * 5, (Math.random() - 0.5) * 7,
        4 + r * 4, 2.5, 9 + r * 6, 0.08, 0.075, 0.07, 0.7, 0.9, 0.5, 0.04);
    }
  }
  backfire(p, dir) {
    for (let k = 0; k < 8; k++) this.glow.emit(p.x, p.y, p.z, -dir.x * (3 + Math.random() * 4) + (Math.random() - 0.5), (Math.random() - 0.3), -dir.z * (3 + Math.random() * 4) + (Math.random() - 0.5), 0.08 + Math.random() * 0.08, 0.35, 0.15, 6, 2.4, 0.7, 1, 2, 0);
  }
}
