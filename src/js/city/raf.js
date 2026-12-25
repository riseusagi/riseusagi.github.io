// ラフレシア（全高 37m。チートコードだけで出る隠し機体）。形は rafmodel.js
// 空を飛び、脳波コントロールの触手 20 本を照準の先へ動かす。左クリック: 触手をぶつける、右クリック: 触手の先からビーム
import * as THREE from 'three';
import { heightAt, waterAt } from './world.js';
import { clamp } from './noise.js';
import { buildRaf, tealMat, ROOTS } from './rafmodel.js';

const V = THREE.Vector3;
const N = ROOTS.length, SEG = 22, SIDE = 6, REACH = 115;
const HP = 12000, SPEED = 95, CLIMB = 52;
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _a = new V(), _b = new V(), _c = new V(), _d = new V(), _e = new V(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const _y = new V(0, 1, 0), _s = new V(1, 1, 1);

// ---------------------------------------------------------------- 触手の見た目（1 つの形を毎フレーム作り直す）
// 根もとは花弁の裏、先は tip。あいだは曲線＋うねり
export class Tentacles {
  constructor(scene, M) {
    this.M = M; this.scene = scene; this.t = Math.random() * 9;
    this.L = ROOTS.map((r, i) => ({ r, i, root: new V(), rdir: new V(), tip: new V(), vel: new V(), dir: new V(0, -1, 0), ph: Math.random() * 6.28, st: 0, t: 0, cool: 0, from: new V(), to: new V(), prev: new V(), mid: new V() }));
    const nv = N * (SEG + 1) * SIDE, g = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(nv * 3); this.nrm = new Float32Array(nv * 3);
    const col = new Float32Array(nv * 3), idx = [], c = new THREE.Color();
    for (let i = 0; i < N; i++) for (let k = 0; k <= SEG; k++) for (let j = 0; j < SIDE; j++) {
      const v = (i * (SEG + 1) + k) * SIDE + j;
      c.setHex(i % 3 === 0 ? 0x0d6f70 : 0x16978c).multiplyScalar(k % 2 ? 1 : 0.8); col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
      if (k < SEG) { const a = v, b = v - j + (j + 1) % SIDE, u = a + SIDE, w = b + SIDE; idx.push(a, u, b, b, u, w); }
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx);
    this.mat = tealMat(); this.mesh = new THREE.Mesh(g, this.mat);
    // 先の刃（返しのついた矢じり。+Y が先）
    const B = []; const tri = (...p) => { for (const q of p) B.push(...q); };
    const w = [[0, 0.28], [0.5, 0.95], [0.95, 0.62], [1.35, 0.78], [1.75, 0.5], [2.1, 0.58], [3.6, 0]], th = 0.24;
    for (let k = 0; k < w.length - 1; k++) for (const s of [1, -1]) for (const z of [1, -1]) {
      const [y0, w0] = w[k], [y1, w1] = w[k + 1], c0 = [0, y0, z * th * (1 - y0 / 4)], c1 = [0, y1, z * th * (1 - y1 / 3.6)], e0 = [s * w0, y0, 0], e1 = [s * w1, y1, 0];
      if (s * z > 0) { tri(c0, e0, c1); tri(e0, e1, c1); } else { tri(c0, c1, e0); tri(e0, c1, e1); }
    }
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(B, 3)); hg.computeVertexNormals();
    this.headMat = new THREE.MeshStandardMaterial({ color: 0x1aa79a, roughness: 0.28, metalness: 0.6, emissive: 0x04403a, emissiveIntensity: 0.7 });
    this.heads = new THREE.InstancedMesh(hg, this.headMat, N);
    for (const m of [this.mesh, this.heads]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); }
    this.org = new V(); // 遠い街でも座標の精度が落ちないように、機体の位置からの差で持つ
    this.ready = false;
  }
  roots() {
    for (const T of this.L) {
      const b = this.M.bones['petal' + T.r.p];
      T.root.copy(T.r.pos).applyMatrix4(b.matrixWorld);
      T.rdir.copy(T.r.dir).transformDirection(b.matrixWorld);
    }
    if (!this.ready) { this.ready = true; for (const T of this.L) { T.tip.copy(T.root).addScaledVector(T.rdir, 6); T.prev.copy(T.tip); } }
  }
  draw(center, dt) {
    this.t += dt; this.org.copy(center);
    this.mesh.position.copy(center); this.heads.position.copy(center);
    const P = this.pos, Nn = this.nrm, pt = Array.from({ length: SEG + 1 }, () => new V());
    for (const T of this.L) {
      const D = T.root.distanceTo(T.tip), h = Math.max(4, D * 0.42);
      const p1 = _a.copy(T.root).addScaledVector(T.rdir, h), p2 = _b.copy(T.tip).addScaledVector(T.dir, -h * 0.9);
      _c.subVectors(T.tip, T.root).normalize(); _d.crossVectors(_c, Math.abs(_c.y) > 0.9 ? _s.set(1, 0, 0) : _y).normalize(); _e.crossVectors(_c, _d);
      const amp = clamp(20 / (D + 6), 0.25, 1.5);
      for (let k = 0; k <= SEG; k++) {
        const s = k / SEG, q = 1 - s, w = 4 * s * q * amp, f = this.t * 2.6 + T.ph - s * 7;
        pt[k].set(0, 0, 0).addScaledVector(T.root, q * q * q).addScaledVector(p1, 3 * q * q * s).addScaledVector(p2, 3 * q * s * s).addScaledVector(T.tip, s * s * s)
          .addScaledVector(_d, Math.sin(f) * w).addScaledVector(_e, Math.cos(f * 0.8 + 1) * w).sub(center);
      }
      // 輪を並べる（ねじれないように前の輪の向きを引きつぐ）
      const nx = _c.set(0, 0, 0); let first = true;
      for (let k = 0; k <= SEG; k++) {
        const t = _a.subVectors(pt[Math.min(SEG, k + 1)], pt[Math.max(0, k - 1)]).normalize();
        if (first) { nx.crossVectors(t, Math.abs(t.y) > 0.9 ? _s.set(1, 0, 0) : _y).normalize(); first = false; } else nx.addScaledVector(t, -nx.dot(t)).normalize();
        const by = _b.crossVectors(t, nx), r = 0.4 * (1 - 0.45 * k / SEG);
        for (let j = 0; j < SIDE; j++) {
          const a = j / SIDE * 6.2832, c = Math.cos(a), s = Math.sin(a), o = ((T.i * (SEG + 1) + k) * SIDE + j) * 3;
          const x = nx.x * c + by.x * s, y = nx.y * c + by.y * s, z = nx.z * c + by.z * s;
          Nn[o] = x; Nn[o + 1] = y; Nn[o + 2] = z; P[o] = pt[k].x + x * r; P[o + 1] = pt[k].y + y * r; P[o + 2] = pt[k].z + z * r;
        }
      }
      _a.subVectors(pt[SEG], pt[SEG - 1]).normalize();
      this.heads.setMatrixAt(T.i, _m.compose(pt[SEG], _q.setFromUnitVectors(_y, _a), _s.set(1, 1, 1)));
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.normal.needsUpdate = true; this.heads.instanceMatrix.needsUpdate = true;
  }
  dispose() { for (const m of [this.mesh, this.heads]) { this.scene.remove(m); m.geometry.dispose(); } this.mat.dispose(); this.headMat.dispose(); this.heads.dispose(); }
}

export class Raf {
  constructor(GM, x, z, y) {
    this.GM = GM; this.isMech = true; this.isRaf = true; this.name = 'ラフレシア';
    this.pos = new V(x, y ?? Raf.floor(GM, x, z) + 1.2, z); this.vel = new V(); this.yaw = 0; this.sv = 0;
    this.hp = this.maxHp = HP; this.healed = true; this.dead = this.gone = false; this.empty = true; this.pilot = false; this.leave = false;
    this.state = 'walk'; this.t = 0; this.fireT = 0; this.open = 0.32; this.fallT = 0; this.flinch = 0; this.next = 0; this.beamI = 0; this.boomT = 0; this.sndT = 0;
    this.lean = new THREE.Vector2(); this.aim = new V(x, this.pos.y + 20, z + 60); this.beams = [];
    this.m = buildRaf(); GM.scene.add(this.m.root);
    this.T = new Tentacles(GM.scene, this.m); this.ready = true;
    this.place(0);
  }
  static floor(GM, x, z) { const w = waterAt(x, z), f = GM.mechFloor ? GM.mechFloor(x, z, 4) : heightAt(x, z); return w && w.level > f ? w.level : f; }
  // 弾の当たり: 尾・胴・花弁の 3 本の柱
  rayHit(o, d, best) {
    if (!this.ready || this.dead) return -1;
    let hitT = -1; const dxz = d.x * d.x + d.z * d.z;
    if (dxz < 1e-6) return -1;
    for (const [y0, y1, r] of [[0, 16, 3.2], [16, 25, 6.5], [22, 36, 11]]) {
      const px = this.pos.x - o.x, pz = this.pos.z - o.z, t0 = (px * d.x + pz * d.z) / dxz;
      if (t0 < 0 || t0 > best + r + 4) continue;
      const cx = o.x + d.x * t0 - this.pos.x, cz = o.z + d.z * t0 - this.pos.z;
      if (cx * cx + cz * cz > r * r) continue;
      const t = t0 - Math.sqrt(r * r - cx * cx - cz * cz) / Math.sqrt(dxz), y = o.y + d.y * t - this.pos.y;
      if (y < y0 || y > y1 || t <= 0) continue;
      if (hitT < 0 || t < hitT) hitT = t;
    }
    return hitT;
  }
  near(p, pad = 0) {
    if (!this.ready || this.dead) return false;
    const y = p.y - this.pos.y, dx = p.x - this.pos.x, dz = p.z - this.pos.z, r = (y < 16 ? 3.2 : y < 23 ? 6.5 : 11) + pad;
    return y > -1 && y < 36 && dx * dx + dz * dz < r * r;
  }
  hurt(dmg, byPlayer, at) {
    if (this.dead || !this.ready || (this.pilot && byPlayer)) return;
    const GM = this.GM, E = GM.effects;
    this.hp -= dmg; this.flinch = Math.min(1, this.flinch + dmg / 1200);
    if (this.pilot) { GM.ui.hurt(clamp(dmg / 2500, 0.1, 0.5)); GM.camShake(clamp(dmg / 1200, 0.2, 1)); }
    if (at) for (let k = 0; k < 10; k++) E.glow.emit(at.x, at.y, at.z, (Math.random() - 0.5) * 10, Math.random() * 6, (Math.random() - 0.5) * 10, 0.3 + Math.random() * 0.3, 0.12, 0.04, 6, 3.6, 1.4, 1, 1.5, -9.8);
    if (this.hp <= 0) {
      this.dead = true; this.state = 'fall'; this.fallT = 0; this.vel.y = Math.min(this.vel.y, 2);
      // 操縦席のまわりが爆発する
      for (let k = 0; k < 4; k++) { _a.set(this.pos.x + (Math.random() - 0.5) * 10, this.pos.y + 25 + k * 3, this.pos.z + (Math.random() - 0.5) * 10); E.explode(_a, _b.set(0, 0, 0)); }
      GM.audio.explosion(_a);
      if (this.pilot) GM.mechEject(true);
      GM.toast('ラフレシアが落ちた！', 3);
    }
  }
  board() { this.pilot = true; this.empty = false; this.vel.set(0, 0, 0); this.GM.audio.servo(this.pos, 1.5); this.GM.audio.boost(this.pos, 1.2); }
  unboard() { this.cockpit(false); this.view = 0; this.pilot = false; this.empty = true; this.ctl = null; }
  // コックピット（てっぺんの緑のガラスの中）
  seat(out, eye) { this.m.root.updateMatrixWorld(); return this.m.root.localToWorld(out.set(0, eye ? this.m.eyeY : this.m.seatY, 0)); }
  // コックピット視点: 顔の前の緑を薄くし、花弁より上から見わたせるようにガラスをのばす
  cockpit(on) {
    if (on === !!this.cp) return; this.cp = on;
    const d = this.m.dome, k = on ? 2.7 : 1; d.scale.setScalar(k); d.position.y = 31.4 * (1 - k);
    this.m.mats.dome.opacity = on ? 0.18 : 0.66; this.m.mats.dome.emissiveIntensity = on ? 0.15 : 0.6; this.m.mats.dome.envMapIntensity = on ? 0.1 : 0.5;
  }
  mode() { const C = this.pilot && this.ctl; return !C ? 0 : C.fire ? 1 : C.beam ? 2 : 0; }

  update(dt) {
    const GM = this.GM, C = this.pilot && this.ctl ? this.ctl : null;
    this.t += dt; this.fireT -= dt; this.boomT -= dt; this.flinch = Math.max(0, this.flinch - dt * 2.5);
    const fl = Raf.floor(GM, this.pos.x, this.pos.z);
    if (this.state === 'fall') return this.fall(dt, fl);
    // すぐ動いて、すぐ止まる
    const k = 1 - Math.exp(-6.5 * dt);
    const tx = C ? C.mx * SPEED : 0, tz = C ? C.mz * SPEED : 0;
    const ty = C ? ((C.up ? 1 : 0) - (C.down ? 1 : 0)) * CLIMB : clamp((fl + 1.2 - this.pos.y) * 1.5, -14, 14);
    this.vel.x += (tx - this.vel.x) * k; this.vel.z += (tz - this.vel.z) * k; this.vel.y += (ty - this.vel.y) * k;
    const can = (x, z) => Raf.floor(GM, x, z) < this.pos.y + 4; // 自分より高い建物には入れない
    const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    if (can(nx, nz) || !can(this.pos.x, this.pos.z)) { // もう重なっているときは抜け出せるように
      this.pos.x = nx; this.pos.z = nz; } else if (can(nx, this.pos.z)) { this.pos.x = nx; this.vel.z = 0; } else if (can(this.pos.x, nz)) { this.pos.z = nz; this.vel.x = 0; } else { this.vel.x = this.vel.z = 0; }
    const lo = Raf.floor(GM, this.pos.x, this.pos.z) + 1;
    this.pos.y = Math.min(900, this.pos.y + this.vel.y * dt);
    if (this.pos.y < lo) { this.pos.y += (lo - this.pos.y) * Math.min(1, dt * 10); if (this.vel.y < 0) this.vel.y = 0; }
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    // 向き: 視点（マウス）の方へ
    if (C) this.sv += (clamp(wrapA(C.camYaw - this.yaw) * 5, -2.2, 2.2) - this.sv) * (1 - Math.exp(-9 * dt)); else this.sv *= Math.exp(-5 * dt);
    this.yaw = wrapA(this.yaw + this.sv * dt);
    if (C) this.aim.copy(C.aim); else this.aim.set(this.pos.x + Math.sin(this.yaw) * 60, this.pos.y + 8, this.pos.z + Math.cos(this.yaw) * 60);
    this.lock = C && (C.fire || C.beam) ? this.assist() : null; if (this.lock) this.aim.copy(this.lock.p);
    // 花弁: 攻撃のときは大きく開き、乗っていないときはたたむ
    const mode = this.mode(), op = !C ? 0.32 : mode ? -0.42 : -0.06 - clamp(this.vel.y / CLIMB, -1, 1) * 0.12;
    this.cockpit(!!C && !!this.view);
    this.open += (op - this.open) * (1 - Math.exp(-3.5 * dt));
    this.place(dt);
    this.jets(mode);
    this.control(C, mode, dt);
    this.T.draw(this.pos, dt);
  }
  place(dt) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), R = this.m.root, k = 1 - Math.exp(-5 * dt);
    this.lean.x += ((this.vel.x * s + this.vel.z * c) / SPEED * 0.16 - this.lean.x) * k; this.lean.y += (-(this.vel.x * c - this.vel.z * s) / SPEED * 0.16 - this.lean.y) * k;
    R.position.set(this.pos.x, this.pos.y + Math.sin(this.t * 1.3) * 0.25, this.pos.z);
    R.rotation.set(this.lean.x + Math.sin(this.t * 40) * this.flinch * 0.02, this.yaw, this.lean.y, 'YXZ');
    for (let i = 0; i < 5; i++) this.m.bones['petal' + i].rotation.x = this.open + Math.sin(this.t * 1.1 + i * 1.7) * 0.035;
    R.updateMatrixWorld(true); this.T.roots();
  }
  jets(mode) {
    void mode;
    if (this.empty) return;
    const E = this.GM.effects, up = clamp(0.35 + this.vel.y / CLIMB * 0.6 + this.speed / SPEED * 0.4, 0.1, 1.3);
    for (let i = 0; i < 5; i++) {
      if (Math.random() > 0.75) continue;
      const a = i / 5 * 6.2832; _a.set(Math.sin(a) * 7.6, 20.4, Math.cos(a) * 7.6); this.m.root.localToWorld(_a);
      _b.set(Math.sin(a) * 0.6, -0.8, Math.cos(a) * 0.6).transformDirection(this.m.root.matrixWorld);
      E.glow.emit(_a.x, _a.y, _a.z, this.vel.x + _b.x * 20, this.vel.y + _b.y * 20, this.vel.z + _b.z * 20, 0.2, 1.7 * up, 0.4, 3.6, 1.8, 5.5, 1, 1, 0);
    }
    this.sndT -= 1 / 60; if (up > 0.7 && this.sndT <= 0) { this.sndT = 1.1; this.GM.audio.boost(this.pos, 1.1); }
  }

  // ---------------------------------------------------------------- 脳波コントロール
  control(C, mode, dt) {
    const GM = this.GM, L = this.T.L, ctr = _e.set(this.pos.x, this.pos.y + 26, this.pos.z).clone();
    const look = new V().subVectors(this.aim, ctr).normalize();
    if (C && C.fire && this.next <= 0) { // 手のあいた触手から順に突きだす
      let best = null;
      for (const T of L) if (T.st === 0 && T.cool <= 0 && (!best || T.root.distanceToSquared(this.aim) < best.root.distanceToSquared(this.aim))) best = T;
      if (best) this.strike(best), this.next = 0.075;
    }
    this.next -= dt;
    if (C && C.beam && this.fireT <= 0) { this.fireT = 0.11; this.beam(look); }
    if (C) this.guard();
    for (const T of L) {
      T.cool -= dt; T.prev.copy(T.tip);
      if (T.st === 3) { // 飛んでくる弾を落としにいく（弾の少し先をねらって追いかける）
        const s = T.shell; T.t += dt;
        if (!s || !C || T.t > 3 || !GM.police.shells.includes(s)) { if (s) s.swat = false; T.st = 0; T.shell = null; T.vel.set(0, 0, 0); continue; }
        const D = T.tip.distanceTo(s.pos), v = 330;
        _a.copy(s.pos).addScaledVector(s.vel, Math.min(0.5, D / (v + s.vel.length()))); // 出会う所
        _b.subVectors(_a, T.root); if (_b.length() > REACH) _a.copy(T.root).addScaledVector(_b, REACH / _b.length());
        _b.subVectors(_a, T.tip); const l = _b.length(), st = v * dt;
        if (l > 0.01) { T.dir.lerp(_c.copy(_b).divideScalar(l), 0.4).normalize(); T.tip.addScaledVector(_b, Math.min(1, st / l)); }
        // 届いた。または、もう機体のすぐそばまで来た
        const dx = s.pos.x - this.pos.x, dz = s.pos.z - this.pos.z, reach = 3 + s.vel.length() * dt;
        if (T.tip.distanceTo(s.pos) < reach || (dx * dx + dz * dz < 17 * 17 && s.pos.y < this.pos.y + 46)) { T.tip.copy(s.pos); this.swat(s); T.shell = null; T.st = 2; T.t = 0; T.vel.set(0, 0, 0); }
        continue;
      }
      if (T.st === 1) { // ため → 突き
        T.t += dt;
        if (T.t < 0.16) { const e = T.t / 0.16; T.tip.lerpVectors(T.from, T.mid, e * (2 - e)); T.dir.lerp(look, Math.min(1, dt * 20)).normalize(); continue; }
        const D = Math.max(20, T.mid.distanceTo(T.to)), e = Math.min(1, (T.t - 0.16) / (D / 300)), ee = e * e * (1.6 - 0.6 * e);
        T.tip.lerpVectors(T.mid, T.to, ee); T.dir.lerp(_a.subVectors(T.to, T.mid).normalize(), 0.5).normalize();
        const hit = this.sweep(T);
        if (hit || e >= 1) { T.st = 2; T.t = 0; T.vel.set(0, 0, 0); }
        continue;
      }
      if (T.st === 2) { T.t += dt; if (T.t > 0.12) { T.st = 0; T.cool = 0.35; } continue; }
      // 待っている間: 花弁の先からうねり、照準の方へ首を向ける
      const f = this.T.t, out = _a.set(T.root.x - this.pos.x, 0, T.root.z - this.pos.z).normalize(), g = _b;
      if (!C) g.copy(T.root).addScaledVector(out, 1.5 + Math.sin(f * 0.7 + T.ph) * 1.5).add(_c.set(Math.sin(f * 0.5 + T.ph) * 1.5, -Math.min(11, Math.max(3, T.root.y - this.pos.y - 3)), Math.cos(f * 0.6 + T.ph) * 1.5));
      else {
        const m2 = mode === 2 ? 1 : 0;
        g.copy(T.root).addScaledVector(out, 11 + m2 * 3 + Math.sin(f * 0.9 + T.ph) * 3).addScaledVector(look, 9 + m2 * 9)
          .add(_c.set(Math.sin(f * 1.1 + T.ph * 3) * 3.5, Math.sin(f * 0.8 + T.ph * 2) * 5 - 2 + m2 * 5, Math.cos(f * 0.9 + T.ph) * 3.5));
      }
      _d.subVectors(g, T.tip).multiplyScalar(C ? 26 : 9);
      T.vel.addScaledVector(_d, dt).multiplyScalar(Math.exp(-(C ? 7 : 5) * dt)); T.tip.addScaledVector(T.vel, dt).addScaledVector(this.vel, dt * 0.85); // 速く動いても置いていかれない
      const gy = heightAt(T.tip.x, T.tip.z) + 0.6; if (T.tip.y < gy) T.tip.y = gy;
      _c.copy(C ? _a.subVectors(this.aim, T.tip).normalize() : out.add(_a.set(0, -0.9, 0)).normalize());
      T.dir.lerp(_c, 1 - Math.exp(-(C ? 8 : 3) * dt)).normalize();
    }
    void GM;
  }
  // 脳波コントロールの守り: 向かってくるミサイル・ロケット・砲弾（ビームは除く）に、いちばん近い触手を 1 本ずつ向ける
  guard() {
    const S = this.GM.police.shells;
    for (const s of S) {
      if (s.beam || s.from === this || s.swat || (s.byPlayer && !s.ghost)) continue;
      const home = s.home && (s.home === this || s.home.me);
      const cx = this.pos.x - s.pos.x, cy = this.pos.y + 20 - s.pos.y, cz = this.pos.z - s.pos.z, d2 = cx * cx + cy * cy + cz * cz;
      if (d2 > (home ? 260 * 260 : 190 * 190)) continue;
      const v2 = s.vel.lengthSq() || 1, t = (cx * s.vel.x + cy * s.vel.y + cz * s.vel.z) / v2; // 最も近づくまでの時間
      if (!home) {
        if (t < 0 || t > 3) continue;
        const mx = cx - s.vel.x * t, my = cy - s.vel.y * t, mz = cz - s.vel.z * t;
        if (mx * mx + my * my + mz * mz > 38 * 38) continue; // 当たらない弾は放っておく
      }
      let best = null, bd = Infinity;
      for (const T of this.T.L) { if (T.st === 3) continue; const d = T.tip.distanceToSquared(s.pos) + (T.st ? 4e4 : 0); if (d < bd) { bd = d; best = T; } }
      if (!best) return;
      best.st = 3; best.t = 0; best.shell = s; s.swat = true;
    }
  }
  // 最後の守り: 機体のまわり（半径 20m の柱）に入った弾は、必ずいちばん近い触手がたたき落とす（police.updateShells から。a → b は弾の通り道）
  inside(a, b, out) {
    if (!this.ready || this.dead || !this.pilot) return false;
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / 5));
    for (let k = 0; k <= n; k++) {
      out.lerpVectors(a, b, k / n);
      const y = out.y - this.pos.y, dx = out.x - this.pos.x, dz = out.z - this.pos.z;
      if (y > -8 && y < 50 && dx * dx + dz * dz < 20 * 20) return true;
    }
    return false;
  }
  block(s, p) { s.pos.copy(p); this.lunge(p); this.swat(s); }
  // 触手を 1 本、その場所へ一気にのばす
  lunge(p) {
    const T0 = this.T || (this.netProxy && this.netProxy.R); if (!T0) return;
    let best = null, bd = Infinity;
    for (const T of T0.L) { const d = T.tip.distanceToSquared(p) + (T.st ? 900 : 0); if (d < bd) { bd = d; best = T; } }
    if (!best || best.root.distanceTo(p) > REACH + 60) return;
    best.dir.subVectors(p, best.root).normalize(); best.tip.copy(p); best.st = this.T ? 2 : 0; best.t = 0; best.shell = null; best.vel.set(0, 0, 0);
  }
  // I フィールド: ビームは機体の手前で散って消える
  field(p, v) {
    const E = this.GM.effects, n = _a.set(p.x - this.pos.x, 0, p.z - this.pos.z).normalize().clone(), u = new V(-n.z, 0, n.x), d = v.clone().normalize();
    for (let k = 0; k < 26; k++) {
      const a = k / 26 * 6.2832, c = Math.cos(a), s = Math.sin(a), sp = 13 + Math.random() * 5;
      E.glow.emit(p.x, p.y, p.z, u.x * c * sp + n.x * 2, s * sp, u.z * c * sp + n.z * 2, 0.28, 0.9, 0.3, 2.6, 1.2, 5.2, 1, 1, 0);
    }
    for (let k = 0; k < 10; k++) E.glow.emit(p.x, p.y, p.z, -d.x * 8 + (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, -d.z * 8 + (Math.random() - 0.5) * 22, 0.35, 0.5, 0.1, 4.5, 1.6, 4.2, 1, 1.4, 0);
    const now = performance.now(); if (now - (this.ifSnd || 0) > 90) { this.ifSnd = now; this.GM.audio.saber(p); }
  }
  // エイムアシスト: 照準を合わせている相手、いなければ照準のすぐ近く（約 7°）の相手を選ぶ。撃つ瞬間の向きを合わせるだけで、弾は曲がらない
  assist() {
    const GM = this.GM, C = this.ctl, o = GM.aimRay.o, d = GM.aimRay.d, net = GM.net && GM.net.on ? GM.net : null, L = [];
    const far = C.beam ? 900 : REACH + 25;
    const look = (pos, up, vel, size, w) => {
      const x = pos.x - o.x, y = pos.y + up - o.y, z = pos.z - o.z, l = Math.hypot(x, y, z), al = (x * d.x + y * d.y + z * d.z);
      if (al < 8 || Math.hypot(pos.x - this.pos.x, pos.y + up - this.pos.y - 26, pos.z - this.pos.z) > far) return;
      const off = Math.acos(clamp(al / l, -1, 1)) - Math.atan(size / l); // 相手の大きさのぶんは「合っている」とみなす
      if (off < 0.12) L.push({ s: (Math.max(0, off) + 0.004) * w * (1 + l / 1500), pos, up, vel });
    };
    for (const m of net ? GM.police.mechs.concat(net.sync.mechList()) : GM.police.mechs) if (m !== this && m.ready && !m.dead && !m.gone) { const n = L.length; look(m.pos, m.isRaf ? 26 : 10, m.vel || (m.netProxy && m.netProxy.vel), m.isRaf ? 9 : 5, 0.6); const g = L.length > n && m.isF91 && !(Math.floor(this.t * 4) % 2 === 0 && m.pos.distanceToSquared(this.pos) < 90 * 90) ? m.decoy(this.t * 4) : null; if (g) { L[n].pos = g.clone(); L[n].vel = null; } } // 最大稼働の F91: 残像をねらってしまう（すぐ近くでは、半分は本体も見つける）
    const H = GM.police.heli; if (H && !H.down) look(H.pos, 0, H.vel, 3, 0.7);
    for (const c of net ? GM.allCars().concat(net.cars()) : GM.allCars()) if (!c.exploded) look(c.body.pos, 0.3, c.body.v, c.air ? 4 : 2, c.air ? 0.7 : c.body.v.lengthSq() > 4 ? 1 : 1.7);
    for (const p of GM.peds.list) if (p.state !== 'dead') look(p.pos, 1, p.vel, 0.7, 1.5);
    if (net) {
      for (const r of net.remotes.values()) { const st = r.st; if (st && !st.car && !st.pass && !st.mech && !st.dead && GM.time - r.seen < 3) look(r.pos, 1, null, 0.7, 0.8); }
      if (net.world) for (const x of net.world.ph.values()) if (!x.down) look(x.pos, 0, null, 3, 0.7);
    }
    L.sort((a, b) => a.s - b.s);
    for (const t of L.slice(0, 6)) { // 建物のかげの相手は選ばない
      const p = new V(t.pos.x, t.pos.y + t.up, t.pos.z);
      if (GM.lineClear(this.pos.x, this.pos.y + 38, this.pos.z, p.x, p.y + 0.5, p.z) || GM.lineClear(o.x, o.y, o.z, p.x, p.y + 0.5, p.z)) { t.p = p; return t; }
    }
    return null;
  }
  // 着くまでの時間ぶん、相手の動く先をねらう
  lead(from, out, speed, wait) {
    const t = this.lock; if (!t) return out.copy(this.aim);
    out.copy(t.p);
    if (t.vel) for (let k = 0; k < 2; k++) out.copy(t.p).addScaledVector(t.vel, wait + from.distanceTo(out) / speed);
    return out;
  }
  // 弾を空中で落とす（爆発は見た目だけ）
  swat(s) {
    const GM = this.GM, po = GM.police, p = s.pos.clone(), i = po.shells.indexOf(s);
    if (i >= 0) { GM.scene.remove(s.mesh); po.shells.splice(i, 1); }
    GM.effects.explode(p, _a.set(0, 0, 0)); const now = performance.now(); if (now - (this.swSnd || 0) > 70) { this.swSnd = now; GM.audio.explosion(p); }
    GM.camShake(clamp(0.6 - p.distanceTo(GM.camera.position) / 160, 0, 0.5));
    if (GM.net && GM.net.on) GM.net.sync.swatOut(s, p);
  }
  strike(T) {
    T.st = 1; T.t = 0; T.from.copy(T.tip);
    const to = this.lead(T.root, new V(), 300, 0.16), j = this.lock ? 0.12 : 1;
    const d = _a.subVectors(to, T.root); const l = d.length() || 1; d.multiplyScalar(1 / l);
    T.to.copy(T.root).addScaledVector(d, Math.min(l + 3, REACH)); T.to.x += (Math.random() - 0.5) * 3 * j; T.to.y += (Math.random() - 0.5) * 2 * j; T.to.z += (Math.random() - 0.5) * 3 * j;
    T.mid.copy(T.root).addScaledVector(d, -4).add(_b.set(T.root.x - this.pos.x, 0, T.root.z - this.pos.z).normalize().multiplyScalar(9)); T.mid.y += 4 + Math.random() * 5;
    if (Math.random() < 0.5) this.GM.audio.servo(T.root, 1.3);
  }
  // 先が通った所に何かいれば、ぶつける
  sweep(T) {
    const GM = this.GM, d = _b.subVectors(T.tip, T.prev), len = d.length();
    if (len < 0.01) return false;
    d.multiplyScalar(1 / len);
    const dir = d.clone(), h = GM.arms.ray(T.prev, dir, len + 1.2, this, 0);
    if (!h.kind) return false;
    const p = T.prev.clone().addScaledVector(dir, h.t), E = GM.effects, o = h.obj, net = GM.net;
    T.tip.copy(p);
    if (h.kind === 'mech') o.hurt(1560, true, p);
    else if (h.kind === 'car') {
      GM.hurtCar(o, 3600, true); if (o.health <= 0 && !o.boat && !o.exploded) GM.explodeCar(o, true);
      if (o.dentBlast) o.dentBlast(p, 0.9);
      const b = o.body, k = Math.min(1, 2200 / (b.mass || 1500)); if (!b.kinematic) { b.v.addScaledVector(dir, 15 * k); b.v.y += 6 * k; b.w.x += (Math.random() - 0.5) * 3 * k; b.w.z += (Math.random() - 0.5) * 3 * k; if (b.sleeping) b.wake(); }
    } else if (h.kind === 'heli') GM.police.hurtHeli(1200, true);
    else if (h.kind === 'ped') GM.peds.hurt(o, 900, { byPlayer: true, dir: _c.set(dir.x, 0, dir.z).normalize().clone(), knock: 7 });
    else if (h.kind === 'remote') net.hit(o, 360, { car: h.car, melee: !h.car });
    else if (h.kind === 'npc') net.world.hurt(h, h.sub === 'ped' ? 900 : 1800, dir, { knock: 4 });
    else if (h.kind !== 'world' && h.kind !== 'ground') GM.arms.impact(h, p, dir, 900, true);
    // 飛び散る火花と粉じん。まわりの街灯・車・人も巻きこむ
    if (this.boomT <= 0) { this.boomT = 0.13; GM.boom(p.clone(), 5, true, 1.65, { noFx: true, burn: 2.4 }); GM.camShake(clamp(0.7 - p.distanceTo(GM.camera.position) / 160, 0, 0.6)); }
    GM.thud(p, 15);
    for (let k = 0; k < 12; k++) E.glow.emit(p.x, p.y, p.z, -dir.x * 8 + (Math.random() - 0.5) * 16, Math.random() * 10, -dir.z * 8 + (Math.random() - 0.5) * 16, 0.35, 0.22, 0.05, 6, 3.6, 1.4, 1, 1.4, -14);
    for (let k = 0; k < 7; k++) E.smoke.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 7, 1 + Math.random() * 3, (Math.random() - 0.5) * 7, 1.2 + Math.random(), 1, 5, 0.6, 0.57, 0.53, 0.55, 0.9, 0);
    return true;
  }
  beam(look) {
    const GM = this.GM, L = this.T.L;
    for (let n = 0; n < N; n++) {
      const T = L[(this.beamI = (this.beamI + 7) % N)];
      if (T.st || T.dir.dot(look) < 0.6) continue;
      const p = T.tip.clone().addScaledVector(T.dir, 3.8), d = this.lead(p, new V(), 230, 0).sub(p).normalize();
      GM.police.addShell(p, d.clone().multiplyScalar(230), { from: this, beam: true, g: 0, r: 5, pow: 2.4, burn: 2.4, byPlayer: true, dmg: 1260, snd: n % 2 ? '' : 'beam', scale: 0.55, peds: true, life: 5 });
      for (let k = 0; k < 8; k++) GM.effects.glow.emit(p.x, p.y, p.z, d.x * 12 + (Math.random() - 0.5) * 5, d.y * 12 + (Math.random() - 0.5) * 5, d.z * 12 + (Math.random() - 0.5) * 5, 0.14, 1.5, 0.3, 4.5, 1.2, 3.6, 1, 1.5, 0);
      if ((this.beamN = (this.beamN || 0) + 1) % 2) GM.audio.beam(p);
      T.vel.addScaledVector(d, -28); // 反動
      return;
    }
  }
  fall(dt, fl) {
    const GM = this.GM; this.fallT += dt;
    this.vel.y -= 9 * dt; this.vel.x *= Math.exp(-0.5 * dt); this.vel.z *= Math.exp(-0.5 * dt);
    this.pos.addScaledVector(this.vel, dt); this.yaw += dt * 0.5; this.open += (0.25 - this.open) * dt;
    if (Math.random() < dt * 4) { _a.set(this.pos.x + (Math.random() - 0.5) * 16, this.pos.y + 10 + Math.random() * 22, this.pos.z + (Math.random() - 0.5) * 16); GM.effects.explode(_a, _b.set(0, 0, 0)); GM.audio.explosion(_a); }
    this.place(dt); this.m.root.rotation.x += Math.min(0.5, this.fallT * 0.12); this.m.root.updateMatrixWorld(true); this.T.roots(); this.control(null, 0, dt); this.T.draw(this.pos, dt);
    if (this.pos.y < fl - 4 || this.fallT > 25) {
      for (let k = 0; k < 4; k++) GM.boom(new V(this.pos.x + (Math.random() - 0.5) * 14, fl + 2 + k * 7, this.pos.z + (Math.random() - 0.5) * 14), 14, false, 1.2);
      this.gone = true;
    }
  }
  dispose() { this.gone = true; this.ready = false; this.T.dispose(); disposeRaf(this.GM.scene, this.m); }
}
export function disposeRaf(scene, m) { scene.remove(m.root); m.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); for (const k in m.mats) m.mats[k].dispose(); }
