// ハンググライダー: 山の斜面・屋上・飛び降りた空中から飛べる。エンジンは無く、速さと高さを交換しながら滑空する。
// 上昇気流（斜面の上と、空のところどころにある暖かい空気の柱）に入ると高さをかせげる。着地か衝突でたたむ
import * as THREE from 'three';
import { RIDES, EXTRA_RIDES, Bike, put, tube, mats, model } from './aircraft.js';
import { heightAt, waterAt } from './world.js';
import { clamp, simplex2, smooth } from './noise.js';

const V = THREE.Vector3, PI = Math.PI, CG = 1.0;
export const GLIDE_COLORS = [0xff4b2b, 0x1f8fff, 0xffb800, 0x19b88a, 0xd63a9e];
const _p = new V(), _h = new V(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _e = new THREE.Euler(), _X = new V(1, 0, 0);
const SPAN = 4.9, NOSE = 1.55, KEEL = 1.9, TOP = 2.12; // 翼の半分の長さ・先端・竜骨・翼の高さ

// 帆: 左右それぞれ、前のふち（先端→翼の端）と後ろのふちの間をなめらかに張る。厚みは無く両面
function sail(side, color) {
  const nu = 14, nv = 7, P = [], C = [], I = [], a = new THREE.Color(color), w = new THREE.Color(0xf4f4f0), d = new THREE.Color(0x20242c);
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = i / nu, v = j / nv, x = u * SPAN, le = NOSE - u * 2.35 - u * u * 0.25, te = -0.95 - u * 0.95 + Math.sin(u * PI) * 0.28, z = le + (te - le) * v;
    P.push(side * x, TOP + 0.16 * Math.sin(v * PI * 0.85) * (1 - u * 0.55) + u * u * 0.3 - v * v * 0.02 + 0.1 * u * v, z);
    const c = v < 0.16 ? d : u > 0.72 ? w : v > 0.62 && u > 0.12 ? w : a; C.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const q = i * (nv + 1) + j, n = q + nv + 1; if (side > 0) I.push(q, q + 1, n, n, q + 1, n + 1); else I.push(q, n, q + 1, n, n + 1, q + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
function gliderModel(color) {
  const M = mats(color), g = new THREE.Group(), cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), T = TOP - 0.02;
  for (const s of [1, -1]) {
    put(g, sail(s, color), cloth, 0, 0, 0);
    tube(g, 0, T, NOSE, s * SPAN * 0.5, T + 0.07, NOSE - 1.24, 0.028, M.metal); tube(g, s * SPAN * 0.5, T + 0.07, NOSE - 1.24, s * SPAN, T + 0.3, NOSE - 2.6, 0.024, M.metal); // 前のふちの骨
    tube(g, 0, T - 0.03, 0.12, s * 2.7, T + 0.06, 0.13, 0.02, M.metal);
    tube(g, 0, T, 0.1, s * 0.62, 0.62, 0.36, 0.016, M.dark); // 三角の持ち手
    for (const [x, y, z] of [[0, T, NOSE], [0, T, -KEEL], [s * 2.7, T + 0.06, 0.13]]) tube(g, s * 0.62, 0.62, 0.36, x, y, z, 0.004, M.dark);
    tube(g, 0, T + 0.72, 0.05, s * 2.7, T + 0.1, 0.13, 0.004, M.dark);
  }
  tube(g, 0, T, NOSE, 0, T, -KEEL, 0.026, M.metal); tube(g, 0, T, 0.1, 0, T + 0.72, 0.05, 0.016, M.metal);
  tube(g, 0, T + 0.72, 0.05, 0, T, NOSE, 0.004, M.dark); tube(g, 0, T + 0.72, 0.05, 0, T, -KEEL, 0.004, M.dark);
  const bar = new THREE.Group(); g.add(bar); tube(bar, -0.62, 0.62, 0.36, 0.62, 0.62, 0.36, 0.017, M.dark);
  for (const z of [0.05, -0.28]) tube(g, 0, T, 0.0, 0, 1.02, z, 0.006, M.dark); // 体をつるす帯
  return model(g, M, { bar }, NOSE, -KEEL);
}
RIDES.glider = Object.assign({}, RIDES.bicycle, { name: 'ハンググライダー', mass: 105, cgH: CG, maxV: 25, geo: Object.assign({}, RIDES.bicycle.geo, { L: 3.4, W: 2.2, roofH: 2.3, yCowl: 1.4, seatY: 1, seatZ: 0, boxY: CG, boxH: 0.24 }) });
RIDES.glider.buildModel = gliderModel;

// 上昇気流（m/s）: 斜面は風が当たって持ち上がる。平地にも、ゆっくり動く暖かい空気の柱がある
export function liftAt(x, z, alt, t) {
  const e = 30, gx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), gz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e), s = Math.hypot(gx, gz);
  const ridge = smooth(0.16, 0.5, s) * 2.7 * (1 - smooth(70, 190, alt)), n = simplex2(x * 0.0036 + t * 0.004, z * 0.0036 + 31), th = smooth(0.42, 0.75, n) * 3.4 * smooth(8, 40, alt) * (1 - smooth(380, 560, alt));
  return ridge + th;
}

export class Glider extends Bike {
  constructor(color, scene) {
    super('glider', color, scene);
    this.glider = true; this.bicycle = true; Object.defineProperty(this, 'health', { get: () => 1000, set() {} });
    this.yaw = 0; this.bank = 0; this.pit = 0; this.as = 9; this.lift = 0; this.liftT = 0; this.h0 = 0; this.vy = 0; this.time0 = 0; this.landed = 0; this.pv = null; this.leftT = 0; this.cullR = 5;
  }
  get alt() { return this.h0; }
  launch(x, y, z, yaw, vy, speed) {
    this.spawn(x, y, z, yaw, 0); this.yaw = yaw; this.as = Math.max(9, speed); this.vy = vy; const b = this.body;
    b.v.set(Math.sin(yaw) * this.as, vy, Math.cos(yaw) * this.as); this.pv = b.v.clone(); this.time0 = this.time;
  }
  step(dt) {
    this.time += dt; const b = this.body, I = this.input, v = b.v, on = this.occupied; this.fallT = 0; this.rpm = this.spec.idle; this.throttle = 0; this.gear = 1; if (!on) { this.leftT += dt; return; }
    const age = this.time - this.time0, GM = this.GM;
    if (this.pv && age > 0.2) { // 物に当たった: 1 歩で速さが大きく変わる
      const d = Math.hypot(v.x - this.pv.x, v.z - this.pv.z); if (d > 3.5) { this.thrown = Math.max(this.thrown, d + 3); return; }
    }
    // 足もと: 地面・建物の上・水面
    const x = b.pos.x, y = b.pos.y, z = b.pos.z, gh = heightAt(x, z), w = waterAt(x, z), fl = Math.max(gh, w ? w.level : -1e9); this.h0 = y - CG - fl;
    let gap = this.h0; if (GM && gap > 0) { const L = 2.4, t = GM.chunks.segmentHit(x, y, z, x, y - L, z, 0); if (t < 1) gap = Math.min(gap, t * L - CG); }
    if (gap < 0.12 && age > 0.35) { const hard = -v.y > 5.5 || this.as > 17; if (hard && !(w && w.level > gh + 0.5)) this.thrown = Math.max(this.thrown, 5 + Math.max(-v.y, this.as * 0.5)); else this.landed = 1; return; }
    if ((this.liftT -= dt) <= 0) { this.liftT = 0.2; this.liftG = liftAt(x, z, this.alt, this.time); }
    this.lift += ((this.liftG || 0) - this.lift) * Math.min(1, dt * 1.5);
    // W 機首を下げて速く、S 機首を上げて遅く（高さをかせぐ・着地前のブレーキ）
    const up = I.up, dn = I.down, want = 11.5 + up * 11.5 - dn * 4.2, as0 = this.as; this.as += clamp(want - this.as, -7, 5.5) * dt * (dn ? 0.85 : 0.6);
    const sink = 0.95 + 0.0125 * Math.max(0, this.as - 11) ** 2 + (this.as < 8.2 ? (8.2 - this.as) * 2.2 : 0) + (1 / Math.cos(this.bank) - 1) * 2.4;
    const swap = -(this.as * (this.as - as0) / dt) / 9.81; // 速さと高さの交換
    this.vy += (clamp(swap, -9, 6.5) - sink + this.lift - this.vy) * Math.min(1, dt * 2.6);
    this.bank += (I.steer * 0.82 - this.bank) * Math.min(1, dt * 2.6); this.yaw -= 9.81 * Math.tan(this.bank) / Math.max(7, this.as) * dt;
    const hs = Math.sqrt(Math.max(9, this.as * this.as - this.vy * this.vy)); v.set(Math.sin(this.yaw) * hs, this.vy + 9.81 * dt, Math.cos(this.yaw) * hs);
    const pt = clamp(Math.atan2(this.vy, hs) * 0.75 + 0.05 + dn * 0.2 - up * 0.08, -0.65, 0.55); this.pit += (pt - this.pit) * Math.min(1, dt * 3.5);
    // 姿勢はそのまま決める（物理の回転は使わない）
    _e.set(-this.pit, this.yaw, this.bank, 'YXZ'); b.q.setFromEuler(_e); b.w.set(0, 0, 0); b.updateDerived();
    this.pv.set(v.x, 0, v.z); this.vf = this.speed = this.as; this.dist = (this.dist || 0) + hs * dt; if (GM && GM.P.car === this && GM.stat && !((this.sT = (this.sT || 0) + 1) % 120)) GM.stat.glide = Math.max(GM.stat.glide || 0, Math.round(this.dist)); this.steerA = I.steer;
    this.wind(on);
  }
  wind() { // 風の音
    const A = this.GM && this.GM.audio, mine = this.GM && this.GM.P.car === this; if (!mine || !A || !A.ctx || !A.brown || A.ctx.state !== 'running') return;
    if (!this.snd) { const s = A.ctx.createBufferSource(), f = A.ctx.createBiquadFilter(), g = A.ctx.createGain(); s.buffer = A.brown; s.loop = true; f.type = 'bandpass'; f.Q.value = 0.6; g.gain.value = 0; s.connect(f).connect(g).connect(A.master); s.start(); this.snd = { s, f, g }; }
    const t = A.ctx.currentTime; this.snd.f.frequency.setTargetAtTime(260 + this.as * 38, t, 0.15); this.snd.g.gain.setTargetAtTime(clamp((this.as - 5) / 40, 0, 0.45), t, 0.15);
  }
  dispose() { if (this.snd) { try { this.snd.s.stop(); this.snd.g.disconnect(); } catch { /* 止まっている */ } this.snd = null; } super.dispose(); }
  crash(dv) { this.thrown = Math.max(this.thrown, dv); }
  handleImpact() { return 0; }
  syncVisual(alpha) { this.syncBase(alpha, 0); this.model.headMat.emissiveIntensity = 0; }
  // つり下がってうつぶせ。体は持ち手に対して少し左右・前後へ動く
  riderPose(ps) {
    const grp = this.model.group, S = ps.sk || (ps.sk = {}), st = this.remote ? 0 : this.steerA, pu = this.remote ? 0 : this.input.up - this.input.down, lie = 1.4;
    _q.copy(grp.quaternion).multiply(_r.setFromAxisAngle(_X, lie));
    _h.set(-st * 0.2, 1.0, -0.12 + pu * 0.12); _p.copy(_h).applyQuaternion(grp.quaternion).add(grp.position); // 腰の位置
    ps.x = _p.x; ps.y = _p.y; ps.z = _p.z; _p.set(0, 0.98, 0).applyQuaternion(_q); ps.x -= _p.x; ps.y -= _p.y; ps.z -= _p.z;
    // 手: 持ち手の位置を、体から見た位置に直す
    _p.set(0, 0.62, 0.36).sub(_h).applyQuaternion(_r.invert()); const H = S.h || (S.h = [0, 0, 0]); H[0] = 0.27; H[1] = 0.98 + _p.y; H[2] = _p.z; S.hx = _p.x;
    S.m = 3; S.c = 0; S.q = (this.rq || (this.rq = new THREE.Quaternion())).copy(_q); S.air = S.push = S.grab = S.l = S.look = 0;
    ps.yaw = this.yaw; ps._roll = 0; ps.sit = 0; ps.bike = 3; ps.speed = 0; ps.air = 0; ps.lie = 0; ps.crouch = 0; ps.gun = 0; ps.aim = 0; ps.chute = 0; ps.steer = 0; ps.swim = 0; ps.climb = 0;
  }
}
EXTRA_RIDES.glider = Glider;
