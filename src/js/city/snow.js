// スキーとスノーボード: 雪山の斜面を滑る。技（回る・つかむ・宙返り）と得点はスケボー（skate.js）の仕組みを使う。
// 斜面にぴったりそって滑るので、車輪のばねは使わず、地面の傾きから速さを決める。雪の外（草・土・道）ではすぐ止まる
import * as THREE from 'three';
import { RIDES, EXTRA_RIDES, put, tube, mats, model } from './aircraft.js';
import { Board } from './skate.js';
import { groundAt, heightAt, snowLine } from './world.js';
import { clamp, smooth } from './noise.js';

const V = THREE.Vector3, PI = Math.PI, CG = 0.66;
const _n = new V(), _a = new V(), _p = new V(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _X = new V(1, 0, 0), _Y = new V(0, 1, 0);

// 雪の濃さ 0〜1。山の地面の色（chunks.js）と同じ式
export function snowAt(x, z, h, ny) { if (h < 30) return 0; const sl = snowLine(x, z); return h < sl - 6 ? 0 : smooth(sl - 6, sl + 14, h) * smooth(0.55, 0.75, ny); }
export function snowHere(x, z) { const e = 1.5, h = heightAt(x, z), a = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), b = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e); return snowAt(x, z, h, 1 / Math.sqrt(1 + a * a + b * b)); }
// ---------------------------------------------------------------- 形
// 先が丸くて反り上がった板。L 半分の長さ、W 半分の幅、waist まん中のくびれ
function planeGeo(L, W, tip, waist, y0, flip) {
  const g = new THREE.PlaneGeometry(W * 2, L * 2, 6, 40); g.rotateX(-PI / 2); const a = g.attributes.position;
  for (let i = 0; i < a.count; i++) {
    const z = a.getZ(i), u = Math.abs(z), t = tip[z > 0 ? 0 : 1], e = Math.max(0, u - (L - t)) / t;
    let x = a.getX(i) * (1 - waist * (1 - Math.min(1, u / (L - t)) ** 2)); if (e > 0) x *= Math.sqrt(Math.max(0, 1 - e * e * 0.98));
    a.setXYZ(i, x, y0 + e * e * t * 0.38, z);
  }
  if (flip) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } }
  g.computeVertexNormals(); return g;
}
const texs = new Map();
function topTex(color, ski) { // 表の絵柄: 色違いの斜めの帯
  const k = color + (ski ? 's' : 'b'); let t = texs.get(k); if (t) return t;
  const cv = document.createElement('canvas'); cv.width = ski ? 32 : 128; cv.height = 512; const g = cv.getContext('2d'), W = cv.width, c = new THREE.Color(color), css = (f) => '#' + c.clone().lerp(new THREE.Color(f > 0 ? 0xffffff : 0x0a0c14), Math.abs(f)).getHexString();
  g.fillStyle = css(0); g.fillRect(0, 0, W, 512);
  const band = (y, h, f) => { g.fillStyle = css(f); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y - W * 0.55); g.lineTo(W, y - W * 0.55 + h); g.lineTo(0, y + h); g.fill(); };
  band(70, 46, 0.85); band(128, 16, 0.85); band(300, 150, -0.72); band(330, 20, 0.85); band(362, 9, 0.85);
  t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; texs.set(k, t); return t;
}
export const SNOW_COLORS = [0xff4d2e, 0x1fa8ff, 0x9be01e, 0xffc21a, 0xe33bd0, 0x18c9b0];
function boardModel(color) {
  const M = mats(color), g = new THREE.Group(), deck = new THREE.Group(); g.add(deck);
  put(deck, planeGeo(0.78, 0.145, [0.26, 0.26], 0.14, 0.024, false), new THREE.MeshPhysicalMaterial({ map: topTex(color, false), roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 }));
  put(deck, planeGeo(0.78, 0.145, [0.26, 0.26], 0.14, 0.010, true), new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.4 }));
  for (const s of [1, -1]) { // 足をとめる金具: 土台・後ろの当て・帯 2 本
    const b = new THREE.Group(); b.position.set(0, 0.026, s * 0.27); deck.add(b);
    put(b, new THREE.CylinderGeometry(0.075, 0.08, 0.014, 18), M.dark, 0, 0.007, 0); put(b, new THREE.BoxGeometry(0.25, 0.016, 0.105), M.dark, 0, 0.02, 0);
    put(b, new THREE.BoxGeometry(0.018, 0.16, 0.1), M.dark, -0.12, 0.1, 0, 0, 0, 0.22);
    for (const [x, y] of [[0.075, 0.075], [-0.035, 0.12]]) put(b, new THREE.TorusGeometry(0.056, 0.011, 6, 14, PI), M.white, x, y - 0.05, 0, 0, PI / 2);
  }
  return model(g, M, { deck, tires: [] }, 0.78, -0.78, []);
}
function skiModel(color) {
  const M = mats(color), g = new THREE.Group(), deck = new THREE.Group(); g.add(deck);
  const top = new THREE.MeshPhysicalMaterial({ map: topTex(color, true), roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 }), bot = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.4 });
  for (const s of [1, -1]) {
    const k = new THREE.Group(); k.position.set(s * 0.115, 0, 0.06); deck.add(k);
    put(k, planeGeo(0.86, 0.046, [0.2, 0.09], 0.26, 0.024, false), top); put(k, planeGeo(0.86, 0.046, [0.2, 0.09], 0.26, 0.008, true), bot);
    put(k, new THREE.BoxGeometry(0.062, 0.03, 0.09), M.dark, 0, 0.035, 0.1); put(k, new THREE.BoxGeometry(0.066, 0.045, 0.1), M.dark, 0, 0.042, -0.19);
  }
  // 棒（ストック）。握りは手の位置（human.js の姿勢に合わせた）
  const poles = []; for (const s of [1, -1]) {
    const p = new THREE.Group(); p.position.set(s * 0.33, 0.93, 0.36); deck.add(p); poles.push(p); p.userData.s = s;
    put(p, new THREE.CylinderGeometry(0.017, 0.015, 0.12, 10), M.rubber, 0, 0.0, 0); put(p, new THREE.CylinderGeometry(0.0075, 0.006, 0.96, 8), M.paint, 0, -0.52, 0);
    put(p, new THREE.CylinderGeometry(0.045, 0.045, 0.006, 14), M.dark, 0, -0.93, 0); put(p, new THREE.ConeGeometry(0.006, 0.07, 8), M.metal, 0, -1.03, 0, PI);
  }
  return model(g, M, { deck, tires: [], poles }, 0.98, -0.82, []);
}
const G0 = RIDES.board.geo;
RIDES.snow = Object.assign({}, RIDES.board, { name: 'スノーボード', mass: 74, cgH: CG, maxV: 45, geo: Object.assign({}, G0, { L: 1.56, W: 0.5 }) }); RIDES.snow.buildModel = boardModel;
RIDES.ski = Object.assign({}, RIDES.snow, { name: 'スキー', geo: Object.assign({}, G0, { L: 1.8, W: 0.6 }) }); RIDES.ski.buildModel = skiModel;

const FL = { n: { name: 'バックフリップ', p: 320, roll: -1, yaw: 0 }, l: { name: 'バックフリップ', p: 320, roll: -1, yaw: 0 }, r: { name: 'バックフリップ', p: 320, roll: -1, yaw: 0 }, d: { name: 'フロントフリップ', p: 340, roll: 1, yaw: 0 } };
const FT = 0.78, PIV = 0.85;

class Snow extends Board {
  constructor(type, color, scene) {
    super(color, scene, type);
    this.snowy = true; this.ski = type === 'ski'; this.FL = FL; this.FLT = FT; this.brk = 0; this.sk = 1; this.skT = 0; this.sprT = 0; this.sndT = 0; this.tuck = 0; this.dist = 0;
  }
  step(dt) {
    this.time += dt; this.fallT = 0; const b = this.body, I = this.input, on = this.occupied, v = b.v;
    { const q = this.pv || (this.pv = new V()), d = Math.hypot(v.x - q.x, v.z - q.z); if (on && this.time - this.rideT0 > 0.15 && d > 4.2) this.crash(d + 1.5); else if (!on) this.rideT0 = this.time; }
    if (!on) { this.leftT += dt; this.inAir = false; this.fl = null; } else this.leftT = 0;
    const up = b.ax[1], fwd = b.ax[2], left = b.ax[0]; this.popT += dt; this.rpm = this.spec.idle; this.throttle = 0; this.gear = 1;
    const gi = groundAt(b.pos.x, b.pos.z, b.pos.y, true); _n.set(gi.nx, gi.ny, gi.nz); if (!(_n.y > 0.1)) _n.set(0, 1, 0);
    const gap = b.pos.y - CG - gi.h, vn = v.dot(_n), st = on ? I.steer : 0;
    if ((this.skT -= dt) <= 0) { this.skT = 0.1; this.sk = snowAt(b.pos.x, b.pos.z, gi.h, _n.y); }
    const S = this.sk, land = gap <= 0.02 || (!this.inAir && gap < 0.4 && this.popT > 0.2 && vn < 2.6), hold = on && I.hand > 0 && !this.inAir;
    if (land && this.popT > 0.12) {
      if (this.inAir) { if (vn < -11) this.crash(-vn * 0.8); this.land(on); this.inAir = false; }
      // 地面にそわせる: めりこむ・離れる向きの速さを消す（重力は毎回足されるので、斜面にそう分だけが残って加速する）
      v.addScaledVector(_n, -vn); b.pos.y += (gi.h + CG - b.pos.y) * Math.min(1, dt * (gap < 0 ? 60 : 24));
      this.airT = 0; this.gndT += dt; this.y0 = b.pos.y;
      // 前向きの速さと横すべり。エッジを立てると横すべりが前へ変わる
      _a.copy(fwd).addScaledVector(_n, -fwd.dot(_n)).normalize(); let f = v.dot(_a); const lx = v.x - _a.x * f, ly = v.y - _a.y * f, lz = v.z - _a.z * f, lat = Math.hypot(lx, ly, lz);
      this.brk += ((on && I.down > 0.2 && f > 0.5 ? 1 : 0) - this.brk) * Math.min(1, dt * 8); this.tuck += ((on && I.up > 0.3 && f > 4 && !this.brk ? 1 : 0) - this.tuck) * Math.min(1, dt * 5);
      const k = 1 - Math.exp(-dt * (2.6 + 3.4 * S) * (1 - this.brk * 0.3)); f += lat * k * 0.55 * Math.sign(f || 1);
      const drag = (9.81 * (0.03 * S + 0.24 * (1 - S)) + (on ? 0 : 3) + this.brk * 7.5 + Math.abs(st) * 0.5) * dt + (0.0052 - 0.0024 * this.tuck) * f * f * dt;
      f = Math.abs(f) <= drag ? 0 : f - Math.sign(f) * drag;
      if (on && I.up > 0.3 && f < 3.4 && !hold) f += 3.4 * dt; // 平らな所: 自分で押して進む
      if (on && I.down > 0.3 && f < 0.3 && f > -1.2) f -= 2.2 * dt;
      v.set(_a.x * f + lx * (1 - k), _a.y * f + ly * (1 - k), _a.z * f + lz * (1 - k));
      // 止まっているとき: 斜面で勝手にずり落ちない（板を横にして止まる）
      if (!on || (this.brk > 0.6 && v.length() < 0.8)) v.multiplyScalar(Math.max(0, 1 - dt * 14));
      const s = Math.abs(f), wy = -st * (s < 3 ? 0.9 + s * 0.35 : 2.1 / (1 + (s - 3) * 0.045)) * (f < -0.2 ? -1 : 1);
      // 板を斜面に合わせる
      _p.crossVectors(up, _n).multiplyScalar(13); b.w.lerp(_p.addScaledVector(_n, wy), Math.min(1, dt * 22));
      this.mvx = lat; this.dist += s * dt; if (this.mine && this.GM.stat && S > 0.4) this.GM.stat.snowM = (this.GM.stat.snowM || 0) + s * dt;
      this.spray(dt, s, lat, S, st);
      if (hold) { this.charge = Math.min(1, this.charge + dt / 0.4); this.wasHand = true; }
      else if (this.wasHand && on) { this.wasHand = false; const c = this.charge; this.charge = 0; this.pop(3.2 + 2.9 * c); }
      this.flSeen = I.flipN || 0; if (this.combo.length) { this.comboT -= dt; if (this.comboT <= 0) this.bank(); }
    } else {
      this.airT += dt; this.wasHand = false; this.charge = 0; this.brk *= 1 - Math.min(1, dt * 6);
      if (!this.inAir && this.airT > 0.12) { this.inAir = true; if (this.popT > 0.3) this.spin = 0; }
      const roll = Math.asin(clamp(left.y, -1, 1)), pit = Math.asin(clamp(fwd.y, -1, 1)), want = clamp(v.y * 0.03, -0.5, 0.2);
      b.w.addScaledVector(fwd, (-roll * 8 - b.w.dot(fwd)) * Math.min(1, dt * 12)); b.w.addScaledVector(left, ((pit - want) * 5 - b.w.dot(left)) * Math.min(1, dt * 8)); b.w.addScaledVector(up, -b.w.dot(up) * Math.min(1, dt * 10));
      if (on && this.inAir) {
        const sp = st * -6.2 * dt; this.off += sp; this.spin += sp;
        if (I.flipN !== this.flSeen && !this.fl) { this.flSeen = I.flipN; this.fl = { k: I.down > 0.4 ? 'd' : 'n', t: 0 }; }
        if (this.fl) { this.fl.t += dt / FT; if (this.fl.t >= 1) { const e = FL[this.fl.k]; this.fl = null; this.add(e.name, e.p); } }
        if (I.grab && !this.fl) this.grabT += dt;
      }
    }
    this.vf = v.dot(fwd); this.speed = v.length();
    this.pose(dt, on); this.pv.copy(v);
  }
  airTricks() { if (this.airT > 0.9 && !this.combo.length && this.popT > 0.9) this.add('エアー', 30 + this.airT * 40); super.airTricks(); }
  // 雪けむりと、すべる音
  spray(dt, s, lat, S, st) {
    const fx = this.GM && this.GM.effects; if (!fx || s < 2) return;
    this.sprT -= dt; const e = clamp(Math.abs(st) * s / 14 + lat / 6 + this.brk * s / 9, 0, 1.4);
    if (this.sprT <= 0 && S > 0.25) {
      this.sprT = 0.028; const b = this.body, L = b.ax[0], F = b.ax[2], y = b.pos.y - CG + 0.04, sd = Math.abs(st) > 0.15 ? Math.sign(st) : Math.random() < 0.5 ? 1 : -1, n = e > 0.5 ? 3 : e > 0.12 ? 2 : 1;
      for (let i = 0; i < n; i++) { const a = (Math.random() - 0.5) * 1.3, q = 0.3 + e; fx.smoke.emit(b.pos.x + F.x * a, y, b.pos.z + F.z * a, b.v.x * 0.45 + L.x * sd * q * 3 + (Math.random() - 0.5) * 1.5, 0.5 + q * 2.4 * Math.random(), b.v.z * 0.45 + L.z * sd * q * 3 + (Math.random() - 0.5) * 1.5, 0.45 + e * 0.4, 0.1 + e * 0.1, 0.4 + e * 1.1, 0.93, 0.96, 1, 0.22 + e * 0.35, 1.6, -5); }
    }
    this.sndT -= dt; if (this.sndT <= 0 && this.mine) { this.sndT = 0.11; this.snd(0.17, 700 + s * 40, 520 + s * 30, (S > 0.3 ? 0.05 : 0.12) + clamp(s / 60, 0, 0.12) + e * 0.16); }
  }
  pose(dt, on) {
    super.pose(dt, on);
    this.manK = this.brk; const c = Math.max(this.crouch, this.tuck * 0.62, this.brk * 0.45, this.occupied && this.speed > 3 && !this.inAir ? 0.28 : 0); this.crouch += (c - this.crouch) * Math.min(1, dt * 9);
    const yr = this.body.w.dot(this.body.ax[1]), l = this.inAir ? 0 : clamp(-Math.atan(this.vf * yr / 9.81) * 0.8, -0.8, 0.8); this.lean += (l - this.lean) * Math.min(1, dt * 7);
  }
  // 板の向き: 体を回した分 + ブレーキで横向き
  face() { return this.off + (this.manK || 0) * (this.ski ? 0 : 1.15) * Math.cos(this.off); }
  syncVisual(alpha) {
    this.syncBase(alpha, this.lean); if (!this.inAir) { const q = this.model.group.position, h = heightAt(q.x, q.z); if (h > q.y && h - q.y < 1.2) q.y = h; q.y += 0.035 + Math.abs(Math.sin(this.lean)) * (this.ski ? 0.17 : 0.15); } // 傾けても板が雪に埋まらない
    const D = this.model.deck, f = this.fl && FL[this.fl.k];
    D.position.set(0, 0, 0); D.quaternion.setFromAxisAngle(_Y, this.face());
    if (f) { _q.setFromAxisAngle(_X, f.roll * this.fl.t * 2 * PI); _p.set(0, -PIV, 0).applyQuaternion(_q); D.position.set(0, PIV + _p.y, _p.z); D.quaternion.premultiply(_q); }
    if (this.ski) {
      const b = this.manK || 0; D.children[0].rotation.y = -b * 0.3; D.children[1].rotation.y = b * 0.3; // ハの字で止まる
      const c = this.crouch, t = clamp((c - 0.28) / 0.34, 0, 1); for (const p of this.model.poles) { const s = p.userData.s; p.position.set(s * (0.34 - 0.08 * t), 0.98 - 0.26 * c, 0.36 + 0.16 * t); p.rotation.set(0.62 + 0.75 * t, 0, s * 0.16 * (1 - t)); }
    }
    this.model.headMat.emissiveIntensity = 0;
  }
  riderPose(ps) {
    super.riderPose(ps); const grp = this.model.group, D = this.model.deck, S = ps.sk;
    // 体は板に垂直。宙返りと傾きもそのまま受けつぐ
    _r.copy(grp.quaternion).multiply(D.quaternion); if (!this.ski) _r.multiply(_q.setFromAxisAngle(_Y, -PI / 2));
    _p.set(0, 0.042, 0).applyQuaternion(D.quaternion).add(D.position).applyQuaternion(grp.quaternion).add(grp.position);
    ps.x = _p.x; ps.y = _p.y; ps.z = _p.z; S.q = (this.rq || (this.rq = new THREE.Quaternion())).copy(_r); S.h = null; S.m = this.ski ? 1 : 0; S.push = 0; S.tuck = this.tuck; S.c = this.crouch;
    S.look = this.ski ? 0 : Math.cos(this.face()) * (1 - (this.manK || 0) * 0.55); ps.yaw = Math.atan2(this.body.ax[2].x, this.body.ax[2].z) + this.face() - (this.ski ? 0 : PI / 2);
  }
}
EXTRA_RIDES.snow = class extends Snow { constructor(c, s) { super('snow', c, s); } };
EXTRA_RIDES.ski = class extends Snow { constructor(c, s) { super('ski', c, s); } };
