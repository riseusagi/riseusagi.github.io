// 車両の運動: レイキャスト式サスペンション、合成スリップのタイヤモデル、エンジン・クラッチ・変速機・差動、空力、損傷
import { tickCond } from './carfree.js';
import * as THREE from 'three';
import { Body } from './physics.js';
import { buildCarModel } from './carmodel.js';
import { dentModel, repairModel, smoothDents } from './carmesh.js';
import { groundInfo, groundAt, SURF_MU, SURF_RR } from './world.js';
import { clamp, damp } from './noise.js';
import { disposeMods } from './tuning.js';

const V = THREE.Vector3;
const _M = new V(), _P = new V(), _vel = new V(), _wf = new V(), _wl = new V(), _n = new V(), _tmp = new V();
const RPM = 60 / (2 * Math.PI);

function interp(curve, x) {
  if (x <= curve[0][0]) return curve[0][1] * (x / curve[0][0]);
  for (let i = 1; i < curve.length; i++) {
    if (x <= curve[i][0]) { const [x0, y0] = curve[i - 1], [x1, y1] = curve[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); }
  }
  return curve[curve.length - 1][1];
}
// 正規化スリップ s（ピーク=1）→ 摩擦の割合
function tireCurve(s) {
  if (s < 1) return Math.sin(s * Math.PI / 2);
  return 1 - 0.24 * (1 - Math.exp(-(s - 1) * 1.4));
}
// 横方向は縦より強く、すべり出してからも落ちにくい
const LAT_GRIP = 1.32;
function tireCurveLat(s) {
  if (s < 1) return Math.sin(s * Math.PI / 2);
  return 1 - 0.13 * (1 - Math.exp(-(s - 1) * 1.2));
}

// チートの NITRO（K = 3・6・10・100・1000 倍）: ふだんの加速の K-1 倍ぶんを車体に直接足す。1 刻みごとに呼ぶ
// エンジンの力を 3 倍にすると、タイヤが空転するか空転防止に消されて速くならないので、タイヤを通さない
export const NITRO_V = { 3: 240, 6: 340, 10: 450, 100: 800, 1000: 2600 }; // 速さの上限 m/s（ふつうは 120）
// 空の乗り物: 戦闘機・プロペラ機・旅客機は機首の向きへ推力ぶん、ヘリ・UFO などは水平に前後へ（上昇は aircraft.js の Heli が nitroK を見る）
function nitroAir(c, dt, K) {
  const b = c.body, I = c.input, f = b.ax[2];
  if (!c.occupied || c.engineDead) return;
  if (c.jet) {
    const T = (c.thr + c.ab * 0.6) * (c.airK ?? 1); // 空気の薄い所では弱い
    if (T > 0.02 && !(I.down > 0.1)) b.v.addScaledVector(f, (K - 1) * c.jp.thrust * T * dt);
    return;
  }
  const fw = I.up - I.down;
  if (Math.abs(fw) < 0.05 || c.rotorK < 0.6 || (!c.hover && c.alt < 0.35)) return;
  const a = c.hover ? 11 : c.blimp ? (c.spec.bp ? c.spec.bp.push : 1.6) : c.ufo ? 26 : 4.4, hl = Math.hypot(f.x, f.z) || 1;
  const dv = (K - 1) * a * fw * dt / hl;
  b.v.x += f.x * dv; b.v.z += f.z * dv;
}
export function nitroPush(c, dt, K = 3) {
  const b = c.body, sp = c.spec, I = c.input, m = b.mass, v = c.vf;
  if (c.air && !c.exploded) { nitroAir(c, dt, K); return; }
  if (c.exploded || (c.engineDead && !c.bicycle) || c.fallT > 0 || I.hand > 0.1) return;
  const back = c.gear < 0 && c.auto && !c.bike && !c.boat;
  const thr = back ? I.down : I.up;
  if (thr < 0.05 || (back ? I.up : I.down) > 0.1) return; // ブレーキ中は押さない
  let a;
  if (c.boat) a = sp.geo.thrust / m * Math.min(1, (c.wet || 0) * 1.6);
  else if (c.bike) a = c.legs.some((w) => w.contact) ? Math.min(sp.drive, sp.power / Math.max(2, Math.abs(v))) / m * clamp((Math.cbrt(K) - v / sp.maxV) / 0.4, 0, 1) : 0;
  else if (c.gear !== 0 && c.wheels.some((w) => w.contact)) {
    if (!c._pMax) for (const [n, t] of sp.torque) c._pMax = Math.max(c._pMax || 0, n * t / RPM * 0.9);
    a = Math.min(sp.mu * 9.81 * (sp.drive === 2 ? 1 : 0.55), c._pMax * (c.tuneE || 1) / (m * Math.max(3, Math.abs(v))));
    if (c.gear < 0) a *= -clamp(1.3 + v / 14, 0, 1); // バックは出しすぎない
  }
  if (!a) return;
  if (b.sleeping) b.wake();
  if (c.boat) {
    // 船: 水平に押す。速いとへさきが刺さって転覆するので、水平に保つ
    const u = b.ax[1], f = b.ax[2], hl = Math.hypot(f.x, f.z) || 1, dv = (K - 1) * a * thr * dt * clamp((u.y - 0.5) / 0.4, 0, 1) / hl;
    b.v.x += f.x * dv; b.v.z += f.z * dv;
    const q = Math.min(1, dt * 6), wy = b.w.y;
    b.w.x += (-u.z * 5 - b.w.x) * q; b.w.z += (u.x * 5 - b.w.z) * q; b.w.y = wy;
    if (K > 10 && b.v.y > 4) b.v.y = 4; // 波で高く飛び上がらない
    return;
  }
  // 倍率が大きいと 1 刻みで行きすぎるので、バイクの最高速・バックの速さで止める
  let dv = (K - 1) * a * thr * dt;
  if (c.bike) dv = Math.min(dv, Math.max(0, Math.cbrt(K) * sp.maxV - v));
  else if (dv < 0) dv = Math.max(dv, Math.min(0, -18 - v));
  b.v.addScaledVector(b.ax[2], dv);
}
// 速すぎて 1 コマで建物や地面を通り抜けないように: 前のコマからの線で建物に当たったら手前で止める。1 コマごとに呼ぶ
export function nitroSweep(c, GM) {
  const b = c.body, s = b.v.length(), p = c._nsw || (c._nsw = b.pos.clone()), h = c.air ? 0 : 0.6;
  if (s > 60 && c.spec.rocket !== 5) {
    const d = p.distanceTo(b.pos), f = d < 60 + s * 0.12 ? GM.segHit(p.x, p.y + h, p.z, b.pos.x, b.pos.y + h, b.pos.z) : 1; // 速さの割に離れすぎ: 置き直された
    if (f < 0.999 && f > 0) {
      b.pos.lerpVectors(p, b.pos, Math.max(0, f - 2 / Math.max(d, 2)));
      b.v.multiplyScalar(0.05); b.w.multiplyScalar(0.2); b.updateDerived();
      GM.camShake(1); GM.hurtCar(c, Math.min(900, s * 2), false);
    }
    const g = GM.world.ground ? GM.world.ground(b.pos.x, b.pos.z, b.pos.y + 2).h : -1e9;
    if (!c.boat && b.pos.y < g + 0.3) { b.pos.y = g + (c.cgH || 0.6); if (b.v.y < 0) b.v.y = 0; b.updateDerived(); }
  }
  p.copy(b.pos);
}

export class Vehicle {
  constructor(type, spec, { color, scene, plateTex = null, darkRims = false, model = null }) {
    this.type = type; this.spec = spec; this._mo = { plateTex, darkRims };
    const g = spec.geo;
    // model: 交通が消した車の見た目の使い回し（traffic.js の pool）。色だけ塗りなおす
    if (model) model.paint.color.setHex(color);
    this.model = model || (spec.buildModel ? spec.buildModel(color) : buildCarModel(spec, color, { plateTex, darkRims }));
    this.color = color;
    scene.add(this.model.group);
    this.scene = scene;
    this.cgH = spec.cgH;
    this.comZ = (spec.frontW - 0.5) * g.wb;
    const S = this.model.shape;
    const bodyBot = Math.max(g.clear, 0.17), bodyTop = g.yBelt;
    const len = (S.zF - S.zR) * 0.97, cz = (S.zF + S.zR) / 2;
    const shapes = [{ c: new V(0, (bodyBot + bodyTop) / 2 - this.cgH, cz - this.comZ), h: new V(g.W / 2 * 0.96, (bodyTop - bodyBot) / 2, len / 2) }];
    if (g.truck) {
      shapes.push({ c: new V(0, (g.yBelt + g.roofH) / 2 - this.cgH, (g.zA + g.zD) / 2 - this.comZ), h: new V(g.W / 2 * 0.9, (g.roofH - g.yBelt) / 2, (g.zA - g.zD) / 2 * 0.9) });
      const b0 = g.yBelt - 0.35;
      shapes.push({ c: new V(0, (b0 + g.boxH) / 2 - this.cgH, (g.boxZ + S.zR) / 2 - this.comZ), h: new V(g.W / 2 + 0.02, (g.boxH - b0) / 2, (g.boxZ - S.zR) / 2) });
    } else {
      shapes.push({ c: new V(0, (g.yBelt + g.roofH) / 2 - this.cgH, (g.zA + g.zD) / 2 - this.comZ), h: new V(g.W / 2 * g.tumble * 0.92, (g.roofH - g.yBelt) / 2, (g.zA - g.zD) / 2 * 0.86) });
    }
    const m = spec.mass, L = g.L, W = g.W, H = (g.truck ? g.boxH : g.roofH) * 0.7;
    const inertia = new V(m / 12 * (L * L + H * H) * 0.85, m / 12 * (L * L + W * W) * 0.9, m / 12 * (W * W + H * H) * 0.95);
    this.body = new Body({ mass: m, shapes, inertia, friction: 0.42, restitution: 0.1, kind: 'vehicle' });
    if (spec.vMax) this.body.vMax = spec.vMax; // 速さの上限（ふつうは 120 m/s。ロケットカーの上位版だけ上げる）
    this.body.userData = this;

    this.wheels = [];
    for (let i = 0; i < 4; i++) {
      const front = i < 2, left = i % 2 === 0;
      const share = front ? spec.frontW / 2 : (1 - spec.frontW) / 2;
      const k = front ? spec.k[0] : spec.k[1];
      const st = m * 9.81 * share / k;
      const driven = spec.drive === 2 ? true : spec.drive === 0 ? !front : front;
      this.wheels.push({
        i, front, left, driven,
        x: (left ? 1 : -1) * g.track / 2, y: g.wheelR + spec.rest - st - this.cgH, z: (front ? g.wb / 2 : -g.wb / 2) - this.comZ,
        k, c: front ? spec.c[0] : spec.c[1], rest: spec.rest, R: g.wheelR, I: 1.1 * (g.wheelR / 0.33) ** 2 * (g.truck ? 4 : 1) * (g.wheelI || 1),
        Fz0: m * 9.81 * share,
        omega: 0, angle: 0, steer: 0, comp: st, contact: false, Fz: 0, kappa: 0, alpha: 0, slipV: 0, surf: 0, absF: 1,
        cp: new V(), cn: new V(0, 1, 0), Fx: 0, Fy: 0, len: spec.rest,
      });
    }
    this.nDriven = this.wheels.filter((w) => w.driven).length;

    this.input = { up: 0, down: 0, steer: 0, hand: 0 };
    this.throttle = 0; this.brake = 0; this.hand = 0; this.steerAngle = 0;
    this.gear = 1; this.rpm = spec.idle; this.shiftT = 0; this.shiftCool = 0; this.clutch = 1;
    this.auto = true; this.revHold = 0; this.fwdHold = 0;
    this.assist = { abs: true, tcs: true, steer: true };
    this.tcsCut = 0;
    this.health = 1000; this.engineDead = false;
    this.lights = false; this.vf = 0; this.speed = 0;
    this.lastDent = 0; this.dentDirty = false; this.time = 0;
    this.slipMax = 0; this.onShift = null;
    this.ai = null;
  }

  spawn(x, y, z, yaw, speed = 0) {
    const q = new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), yaw);
    this.body.setPose(new V(x, y + this.cgH + 0.02, z), q);
    this.body.v.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
    this.body.w.set(0, 0, 0);
    for (const w of this.wheels) { w.omega = speed / w.R; w.comp = w.rest * 0.5; }
    this.gear = 1; this.rpm = this.spec.idle;
    this.syncVisual(1);
  }

  // 見た目を使い回しに出す（この車はもう使わない）。出せないときは false
  release() {
    if (this.exploded || this.lastDent > 0 || this.dented || this.dentDirty || this.health < 1000 || this.cop || this.spec.buildModel || this._pooled || this.mods) return false;
    this.setLod(false);
    this.scene.remove(this.model.group); this._imp = false;
    this._pooled = true;
    return true;
  }
  dispose() {
    if (this._pooled) return; // 見た目は使い回しに出した
    this.scene.remove(this.model.group); this._imp = false;
    this.model.group.traverse((o) => { if (o.isMesh && (o.userData.own || o.userData.merged)) o.geometry.dispose(); });
    disposeMods(this);
    this.model.paint.dispose(); this.model.headMat.dispose(); this.model.tailMat.dispose(); this.model.revMat.dispose();
  }

  get gearCount() { return this.spec.gears.length; }
  ratio(gear = this.gear) {
    if (gear === 0) return 0;
    const sp = this.spec;
    return (gear < 0 ? -sp.gears[0] * 1.05 : sp.gears[gear - 1]) * sp.final * (this.tn ? this.tn.gx : 1);
  }

  // 運転操作 → スロットル・ブレーキ・ギア
  driverLogic(dt) {
    const I = this.input, v = this.vf;
    let thr = 0, brk = 0;
    if (this.ai) {
      // 交通の車: ブレーキはそのままブレーキ（止まってもバックに入れない）
      thr = I.up; brk = I.down;
      if (this.gear < 1 && this.shiftT <= 0) this.gear = 1;
    } else if (this.auto) {
      if (this.gear >= 0) {
        thr = I.up; brk = I.down;
        if (I.down > 0.1 && v < 0.8 && I.up < 0.1) { this.revHold += dt; if (this.revHold > 0.22) { this.gear = -1; this.revHold = 0; } }
        else this.revHold = 0;
        if (this.gear === 0 && I.up > 0.1) this.gear = 1;
      } else {
        thr = I.down; brk = I.up;
        if (I.up > 0.1 && v > -0.8 && I.down < 0.1) { this.fwdHold += dt; if (this.fwdHold > 0.12) { this.gear = 1; this.fwdHold = 0; } }
        else this.fwdHold = 0;
      }
    } else { thr = I.up; brk = I.down; }
    if (this.engineDead) thr = 0;
    this.throttle = thr * (1 - this.tcsCut);
    this.brake = brk;
    this.hand = I.hand;
  }

  autoShift(dt) {
    const sp = this.spec;
    if (this.shiftT > 0) {
      this.shiftT -= dt;
      if (this.shiftT <= 0 && this.pendingGear !== undefined) { this.gear = this.pendingGear; this.pendingGear = undefined; this.shiftCool = 0.7; }
      return;
    }
    this.shiftCool -= dt;
    if (!this.auto || this.gear < 1 || this.shiftCool > 0) return;
    const wr = this.drivenOmega();
    const shaft = (g) => Math.abs(wr * this.ratio(g)) * RPM;
    const t = this.throttle;
    const up = sp.redline * (0.5 + 0.44 * t), down = sp.redline * (0.28 + 0.3 * t);
    const slipping = this.slipMax > 6;
    if (this.gear < this.gearCount && shaft(this.gear) > up && !slipping && this.vf > 1) this.shift(this.gear + 1);
    else if (this.gear > 1 && shaft(this.gear) < down && shaft(this.gear - 1) < sp.redline * 0.86) this.shift(this.gear - 1);
  }
  shift(g) {
    if (g === this.gear) return;
    this.pendingGear = g;
    this.shiftT = this.spec.geo.sporty ? 0.14 : 0.26;
    if (this.onShift) this.onShift(g > this.gear ? 1 : -1);
  }
  shiftUp() { if (this.shiftT > 0) return; if (this.gear < this.gearCount) this.shift(this.gear === -1 ? 0 : this.gear + 1); }
  shiftDown() { if (this.shiftT > 0) return; if (this.gear > -1) { if (this.gear === 1 && this.vf > 2) return; this.shift(this.gear - 1); } }

  // 速度に応じたハンドルの最大切れ角（高速では前輪が限界を大きく超えないように）
  maxSteer() { return this.spec.steer * (this.tn ? this.tn.sa : 1) * Math.max(0.22, 1 / (1 + (Math.abs(this.vf) / 15) ** 1.7)); }

  drivenOmega() {
    let s = 0;
    for (const w of this.wheels) if (w.driven) s += w.omega;
    return s / this.nDriven;
  }

  // さらに遠くではモデルをシーンから外す（carlod.js がまとめて描く）
  setImpostor(on) {
    if (!!this._imp === on || this._pooled) return;
    this._imp = on;
    if (on) this.scene.remove(this.model.group); else { this.scene.add(this.model.group); if (this._late) this.syncVisual(this._al); }
  }
  // 少し離れた車のタイヤの影は車体の影に隠れるので描かない
  setTireShadow(on) {
    if (this.model.tsh === on) return;
    this.model.tsh = on;
    for (const w of this.model.wheels) { const t = w.spin && w.spin.children[0]; if (t && t.isMesh) t.castShadow = on; }
  }
  // まとめて描く軽い影（carlod.js）を使うあいだは、本物の部品は影を落とさない
  setShadow(on) {
    const m = this.model; if ((m.shOff !== true) === on) return;
    m.shOff = !on; m.tsh = undefined;
    if (!m.casters) { m.casters = []; m.group.traverse((o) => { if (o.isMesh && o.castShadow) m.casters.push(o); }); }
    for (const o of m.casters) o.castShadow = on;
  }
  // 遠くでは細かい部品を描かない
  setLod(far) {
    if (this._far === far) return;
    this._far = far;
    // 見えないだけでなく親から外す（行列の更新もしない）
    for (const o of this.model.detail) {
      if (far) { if (o.parent) { o.userData.par = o.parent; o.parent.remove(o); } }
      else if (o.userData.par && !o.parent) o.userData.par.add(o);
    }
  }
  step(dt) {
    this.time += dt;
    if (this.ghost) return; // 遠くの交通: 物理なしで道に沿って動かす（traffic.js）
    const b = this.body, sp = this.spec, g = sp.geo;
    const left = b.ax[0], up = b.ax[1], fwd = b.ax[2];
    this.vf = b.v.dot(fwd);
    this.speed = b.v.length();
    this.driverLogic(dt);
    this.autoShift(dt);

    // ステアリング
    const as = Math.abs(this.vf);
    const maxA = this.maxSteer();
    let target = -this.input.steer * maxA;
    if (this.assist.steer && as > 4 && (!this.tn || this.tn.ca || this.ai)) {
      const vl = b.v.dot(left);
      const beta = Math.atan2(vl, Math.max(Math.abs(this.vf), 1));
      target += clamp(beta, -0.5, 0.5) * 0.45 * (1 - Math.abs(this.input.steer) * 0.5);
    }
    const T = this.tn, sm = sp.steer * (T ? T.sa : 1); // T: 改造のセッティング（tuning.js）
    target = clamp(target, -sm, sm);
    const rate = 2.6;
    this.steerAngle += clamp(target - this.steerAngle, -rate * dt, rate * dt);
    const d = this.steerAngle;
    if (Math.abs(d) > 1e-4) {
      const Rt = g.wb / Math.tan(Math.abs(d));
      const inner = Math.atan(g.wb / Math.max(0.5, Rt - g.track / 2)), outer = Math.atan(g.wb / (Rt + g.track / 2));
      const sgn = Math.sign(d);
      this.wheels[0].steer = sgn * (sgn > 0 ? inner : outer);
      this.wheels[1].steer = sgn * (sgn > 0 ? outer : inner);
    } else { this.wheels[0].steer = 0; this.wheels[1].steer = 0; }

    // エンジン・クラッチ
    const ratio = this.ratio(this.gear);
    const wavg = this.drivenOmega();
    const shaftRpm = Math.abs(wavg * ratio) * RPM;
    const shifting = this.shiftT > 0;
    let engTq = 0, engaged = false;
    const thr = this.throttle;
    const launch = sp.idle * 1.25 + thr * (sp.redline * 0.42 - sp.idle * 1.25);
    const tmax = interp(sp.torque, sp.redline * 0.7);
    const eb = tmax * 0.13 * (0.3 + 0.7 * this.rpm / sp.redline);
    const turbo = T && T.turbo ? (T.turbo === 3 ? 1.3 : 1 + (T.turbo === 1 ? 0.18 : 0.34) * clamp((this.rpm / sp.redline - 0.4) / 0.3, 0, 1)) : 1;
    const healthF = turbo * (this.health > 300 ? 1 : 0.45 + 0.55 * this.health / 300) * (this.tuneE || 1); // tuneE: 改造したエンジン
    if (this.gear === 0 || shifting) {
      const free = sp.idle + thr * (sp.redline * 1.02 - sp.idle);
      this.rpm = damp(this.rpm, shifting ? Math.max(sp.idle, shaftRpm * 0.85 + thr * 600) : free, shifting ? 14 : 6, dt);
    } else if (shaftRpm < launch) {
      // 半クラッチ（発進）
      this.rpm = damp(this.rpm, Math.max(launch, shaftRpm), 10, dt);
      // アクセルを踏んでいないときは押さない（クリープはなし。ユーザーの希望 2026-12-21）
      engTq = thr < 0.05 ? 0 : thr * interp(sp.torque, this.rpm) * healthF;
    } else {
      engaged = true;
      this.rpm = shaftRpm;
      engTq = thr * interp(sp.torque, this.rpm) * healthF - (1 - thr) * eb;
      if (this.rpm > sp.redline) { engTq = -eb; }
    }
    if (this.engineDead) engTq = Math.min(engTq, 0);
    this.engTq = engTq;
    const wheelTq = engTq * ratio * 0.9;
    const Ieng = engaged ? sp.ieng * ratio * ratio / this.nDriven : 0;

    // サスペンション（1 回目: 接地と縮み）
    for (const w of this.wheels) {
      b.localToWorld(w.x, w.y, w.z, _M);
      w.mx = _M.x; w.my = _M.y; w.mz = _M.z;
      const len = w.rest + w.R;
      if (up.y < 0.2) { w.contact = false; w.newComp = 0; continue; }
      // タイヤの真下（車の上下の向きに沿って）の地面。まっすぐ立っている車は前の刻みの高さで当たりをつけて 1 回だけ調べる
      let gi, t;
      const nc = w.nc || (w.nc = { ok: false });
      if (up.y > 0.85 && w.ghH !== undefined && (_M.x - w.ghX) ** 2 + (_M.z - w.ghZ) ** 2 < 1) t = (_M.y - w.ghH) / up.y;
      else { gi = groundAt(_M.x, _M.z, _M.y, false); t = (_M.y - gi.h) / up.y; }
      const px = _M.x - up.x * t, pz = _M.z - up.z * t;
      gi = groundAt(px, pz, _M.y, true, nc);
      w.ghH = gi.h; w.ghX = _M.x; w.ghZ = _M.z;
      const den = up.x * gi.nx + up.y * gi.ny + up.z * gi.nz;
      t = ((_M.x - px) * gi.nx + (_M.y - gi.h) * gi.ny + (_M.z - pz) * gi.nz) / den;
      if (t > len || t < -0.5) { w.contact = false; w.newComp = 0; w.len = w.rest; continue; }
      w.contact = true;
      w.newComp = Math.min(len - t, w.rest + 0.06);
      w.cp.set(_M.x - up.x * t, _M.y - up.y * t, _M.z - up.z * t);
      w.cn.set(gi.nx, gi.ny, gi.nz);
      w.surf = gi.surf;
      w.len = w.rest - w.newComp;
    }
    // スタビライザー
    const arb = [0, 0];
    for (let a = 0; a < 2; a++) {
      const L = this.wheels[a * 2], R = this.wheels[a * 2 + 1];
      arb[a] = (L.newComp - R.newComp) * sp.arb[a] * (T ? T.arb : 1);
    }
    // タイヤ
    let slipMax = 0, tcsK = 0;
    const rollF = sp.roll * (this.tn && this.tn.rk || 1), nIt = this.ai ? 9 : 14; // 街の車は少し粗く解く（誤差は最大の力の 0.4%）
    for (const w of this.wheels) {
      const comp = w.newComp;
      const cv = (comp - w.comp) / dt;
      w.comp = comp;
      let Td = 0;
      if (w.driven) {
        let share = 1 / this.nDriven;
        if (T ? T.drive === 2 : sp.drive === 2) { const fs = sp.frontSplit ?? 0.4; share = (w.front ? fs : 1 - fs) / 2; }
        Td = wheelTq * share;
      }
      // LSD（左右の回転差を抑える）
      if (w.driven) {
        const o = this.wheels[w.i ^ 1];
        Td -= clamp((w.omega - o.omega) * 40, -400, 400);
      }
      let Tb = this.brake * (w.front ? sp.brake[0] : sp.brake[1]) * (this.tuneB || 1) * (T ? (w.front ? T.bf : T.br) : 1);
      // ABS: ロックしかけたら圧を抜く（車輪ごとに 10Hz 程度で脈動）
      if (this.assist.abs && (!T || T.abs) && this.speed > 2.5 && !(this.hand > 0.1 && !w.front)) Tb *= w.absF;
      if (!w.front) Tb += this.hand * sp.hand;
      const I = w.I + (w.driven ? Ieng : 0);
      if (!w.contact) {
        w.omega += Td * dt / I;
        const st = Tb * dt / I * 3;
        w.omega = w.omega > 0 ? Math.max(0, w.omega - st) : Math.min(0, w.omega + st);
        w.omega *= 0.999;
        w.Fz = 0; w.slipV = 0; w.kappa = 0; w.alpha = 0; w.absF = 1;
        w.angle += w.omega * dt;
        continue;
      }
      let Fs = w.k * comp + w.c * clamp(cv, -2.2, 2.2) * (cv < 0 ? 1.35 : 1);
      if (comp > w.rest * 0.9) Fs += (comp - w.rest * 0.9) * w.k * 14;
      Fs += w.left ? arb[w.front ? 0 : 1] : -arb[w.front ? 0 : 1];
      Fs = Math.max(0, Fs);
      w.Fz = Fs;
      // タイヤ座標系
      const ca = Math.cos(w.steer), sa = Math.sin(w.steer);
      _wf.set(fwd.x * ca + left.x * sa, fwd.y * ca + left.y * sa, fwd.z * ca + left.z * sa);
      const n = w.cn;
      _wf.addScaledVector(n, -_wf.dot(n)).normalize();
      _wl.crossVectors(n, _wf);
      b.velAt(w.cp.x, w.cp.y, w.cp.z, _vel);
      const vx = _vel.dot(_wf), vy = _vel.dot(_wl);
      const Fz = Math.min(Fs, w.Fz0 * 3.2);
      const mu = sp.mu * (this.tuneG || 1) * (T ? (w.front ? T.gf : T.gr) : 1) * (T && T.off && w.surf > 1 ? 0.9 : SURF_MU[w.surf]) * (1 - 0.1 * (Fz / w.Fz0 - 1));
      const Fmax = mu * Fz;
      // 車輪の回転とタイヤ力を同時に解く（陰的）:
      //   ω' = ブレーキ(ω + Td·dt/I − Fx·R·dt/I)、κ' = (ω'R − vx)/vd、Fx = タイヤ(κ', 横滑り)
      const omD = w.omega + Td * dt / I;
      const stop = (Tb + SURF_RR[w.surf] * Fz * w.R * (1 + Math.abs(vx) * 0.01)) * dt / I;
      const vd = Math.max(Math.abs(vx), 1.5);
      const tanA = vy / Math.max(Math.abs(vx), 3);
      const kp = 0.11, ap = sp.geo.sporty ? 0.1 : 0.115;
      const sy = tanA / ap, sy2 = sy * sy;
      const RdtI = w.R * dt / I;
      const omAt = (F) => { const o = omD - F * RdtI; return o > 0 ? Math.max(0, o - stop) : Math.min(0, o + stop); };
      const fxAt = (k) => { const sx = k / kp, s = Math.sqrt(sx * sx + sy2); return s < 1e-6 ? 0 : Fmax * tireCurve(s) * sx / s; };
      let lo = -Fmax, hi = Fmax;
      for (let it = 0; it < nIt; it++) {
        const mid = (lo + hi) * 0.5;
        if (mid - fxAt((omAt(mid) * w.R - vx) / vd) > 0) hi = mid; else lo = mid;
      }
      let Fx = (lo + hi) * 0.5;
      const om = omAt(Fx);
      const kappa = (om * w.R - vx) / vd;
      const sx = kappa / kp, s = Math.sqrt(sx * sx + sy2);
      let Fy = s > 1e-6 ? -Fmax * LAT_GRIP * tireCurveLat(s) * sy / s : 0;
      const mEff = b.mass * 0.25;
      const lim = Math.abs(vy) * mEff / dt;
      if (Math.abs(Fy) > lim) Fy = Math.sign(Fy) * lim;
      w.omega = om;
      w.angle += w.omega * dt;
      w.kappa = kappa; w.alpha = Math.atan(tanA); w.Fx = Fx; w.Fy = Fy;
      w.slipV = Math.sqrt((om * w.R - vx) ** 2 + vy * vy);
      if (w.slipV > slipMax) slipMax = w.slipV;
      // ABS の圧（ロックしかけ = 強いマイナスのスリップ）
      if (kappa < -0.13 && this.brake > 0.1) w.absF = Math.max(0.15, w.absF - dt * 14); else w.absF = Math.min(1, w.absF + dt * 7);
      // TCS 用: 駆動方向の空転
      if (w.driven && Math.abs(vx) < 45) { const ks = kappa * Math.sign(wheelTq || 1); if (ks > tcsK) tcsK = ks; }
      // 力を加える（サス: 車体の上方向、タイヤ: 接地点を少し持ち上げてロールを抑える）
      b.addForceAtPoint(up.x * Fs, up.y * Fs, up.z * Fs, w.cp.x, w.cp.y, w.cp.z);
      const lift = (1 - rollF) * ((b.pos.x - w.cp.x) * up.x + (b.pos.y - w.cp.y) * up.y + (b.pos.z - w.cp.z) * up.z);
      const ax = w.cp.x + up.x * lift, ay = w.cp.y + up.y * lift, az = w.cp.z + up.z * lift;
      b.addForceAtPoint(_wf.x * Fx + _wl.x * Fy, _wf.y * Fx + _wl.y * Fy, _wf.z * Fx + _wl.z * Fy, ax, ay, az);
    }
    this.slipMax = slipMax;
    if (this.assist.tcs && (!T || T.tcs) && tcsK > 0.14 && Math.max(this.input.up, this.input.down) > 0.05) this.tcsCut = Math.min(0.9, this.tcsCut + dt * (3 + (tcsK - 0.14) * 30));
    else this.tcsCut = Math.max(0, this.tcsCut - dt * 2.2);
    // ニトロ（改造）: 使うと減り、離すとゆっくり戻る
    if (this.nitroMax) {
      const on = this.nosFire = !!this.nosOn && this.nitro > 0 && this.gear > 0 && !this.engineDead && this.wheels.some((w) => w.contact);
      if (on) { this.nitro = Math.max(0, this.nitro - dt / [0, 2.5, 4.5, 7][this.nitroMax]); b.v.addScaledVector(fwd, [0, 7, 11, 14][this.nitroMax] * clamp(1.15 - this.vf / 95, 0, 1) * dt); }
      else if (!this.nosOn) this.nitro = Math.min(1, this.nitro + dt / 14);
    }
    // 空力
    const v2 = b.v.lengthSq(), vl = Math.sqrt(v2);
    if (vl > 0.5) {
      const k = 0.5 * 1.225 * (sp.cda + (T ? T.cda : 0)) * vl;
      b.f.x -= b.v.x * k; b.f.y -= b.v.y * k; b.f.z -= b.v.z * k;
      const cl = sp.cl + (T ? T.cl : 0);
      if (cl > 0 && !this.flying) { // flying: ギャラクシーロケットが翼で飛んでいる（toys.js）
        const df = 0.5 * 1.225 * cl * this.vf * this.vf;
        b.localToWorld(0, 0, g.wb / 2 - this.comZ, _P); b.addForceAtPoint(-up.x * df * 0.45, -up.y * df * 0.45, -up.z * df * 0.45, _P.x, _P.y, _P.z);
        b.localToWorld(0, 0, -g.wb / 2 - this.comZ, _P); b.addForceAtPoint(-up.x * df * 0.55, -up.y * df * 0.55, -up.z * df * 0.55, _P.x, _P.y, _P.z);
      }
    }
  }

  // 衝突の処理（world.step の後に呼ぶ）
  handleImpact() {
    const b = this.body;
    if (b.impact <= 0) return 0;
    const dv = b.impact / b.mass;
    if (dv < 2.2) return dv;
    if (this.time - this.lastDent < 0.06) return dv;
    this.lastDent = this.time;
    const dmg = (dv - 2.2) * 28 * (this.spec.armor || 1);
    this.health = Math.max(0, this.health - dmg);
    if (this.health <= 0) this.engineDead = true;
    // 凹み（モデル座標へ）
    const q = b.q.clone().invert();
    const p = _tmp.copy(b.impactP).sub(b.pos).applyQuaternion(q);
    p.y += this.cgH; p.z += this.comZ;
    const dir = b.impactN.clone().applyQuaternion(q);
    const reach = 0.55 + Math.min(0.5, dv * 0.03);
    this.dent(p, dir, Math.min(0.22, (dv - 2.2) * 0.03), reach / 2, reach);
    return dv;
  }
  // へこませる（モデル座標）。攻撃からも呼ぶ
  dent(p, dir, amount, radius, reach = 0) {
    if (this._pooled || !this.model.deform.length || !dentModel(this.model, p, dir, amount, radius, reach)) return false;
    this.dentDirty = this.dented = true;
    return true;
  }
  // 爆発でへこむ: p（世界）にいちばん近い面が、車の中心の方へ。k: 強さ 0〜1
  dentBlast(p, k) {
    if (!(k > 0.08) || !this.model.deform.length) return;
    const g = this.spec.geo, S = this.model.shape, grp = this.model.group;
    const q = p.clone().sub(grp.position).applyQuaternion(grp.quaternion.clone().invert());
    q.set(clamp(q.x, -g.W / 2, g.W / 2), clamp(q.y, g.clear, g.truck ? g.boxH : g.roofH), clamp(q.z, S.zR, S.zF));
    const dir = new V(-q.x, g.yBelt * 0.6 - q.y, -q.z * 0.5);
    if (dir.lengthSq() < 0.01) dir.set(0, 1, 0);
    this.dent(q, dir.normalize(), 0.32 * Math.min(1, k), 0.35 + 0.3 * Math.min(1, k));
  }
  repair() { repairModel(this.model); this.dented = false; this.health = 1000; this.engineDead = false; }
  reset() {
    const b = this.body;
    const f = b.ax[2];
    const yaw = Math.atan2(f.x, f.z);
    const gi = groundInfo(b.pos.x, b.pos.z, false);
    this.spawn(b.pos.x, gi.h + 0.6, b.pos.z, yaw, 0);
  }

  // lite: まとめて描いている・隠れている車は、位置と向きだけ（車輪やライトは見えるようになったときに合わせる）
  syncVisual(alpha, lite = false) {
    if (this._pooled) return;
    const b = this.body, grp = this.model.group;
    const p = _tmp.lerpVectors(b.prevPos, b.pos, alpha);
    grp.quaternion.slerpQuaternions(b.prevQ, b.q, alpha);
    const off = _P.set(0, -this.cgH, -this.comZ).applyQuaternion(grp.quaternion);
    grp.position.copy(p).add(off);
    if (this._pc) tickCond(this); // 条件で動く自由パーツ（carfree.js）
    this._al = alpha; this._late = lite && !!this._imp; if (this._late) return;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], mw = this.model.wheels[i];
      const len = w.contact ? w.rest - w.comp : w.rest;
      mw.pivot.position.set(w.x, w.y - len + this.cgH, w.z + this.comZ);
      mw.pivot.rotation.y = w.steer;
      mw.spin.rotation.x = w.angle % (Math.PI * 2);
    }
    const night = this.lights;
    this.model.headMat.emissiveIntensity = night ? 3.2 : 0;
    this.model.tailMat.emissiveIntensity = (this.brake > 0.05 ? 3.5 : 0) + (night ? 0.9 : 0);
    this.model.revMat.emissiveIntensity = this.gear === -1 ? 2.2 : 0;
    if (this.dentDirty && this.time - this.lastDent > 0.05) {
      this.dentDirty = false;
      smoothDents(this.model);
    }
  }
}
