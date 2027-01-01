// 人が乗るドム（裏武器屋で買える）。形・姿勢・ホバーの見た目は敵のドム（dom.js）と同じで、動かし方だけが違う
// 地面と水の上を滑って走る（ゲージは使わない）。上昇はゲージを使い、着地すると戻る
// 武器: ジャイアント・バズ（照準へまっすぐ）、ヒート・サーベル（左手。最大 3 連撃）、胸の拡散ビーム砲（目くらまし）
import * as THREE from 'three';
import { Dom, scatterFx } from './dom.js';
import { F91 } from './f91.js';
import { COMBO_DMG, COMBO_IN, comboNext, comboStart } from './slash.js';
import { clamp } from './noise.js';

const V = THREE.Vector3, _h = new V(), _d = new V(), _v = new V();
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const HOVER = 0.15, HP = 5200, GLIDE = 27, DASH = 48;
// 左腕と刃: [肩, 腕の向き（左右）, 腕の上げ下げ（負が上）, ひじ, 刃の左右（-π/2 が前、0 が左）, 刃の上下, 胴のひねり, 前後の傾き]
const REST = [0.45, -0.4, 1.15, -0.9, -1.39, 0.58, 0, 0];
const CUT = [
  [[0.3, -1.65, 0.35, -1.0, -1.95, 0.15, -0.55, 0], [0.3, 0.55, 0.3, -0.15, 0.75, -0.12, 0.6, 0.08]], // 右前から左へ払う
  [[0.3, 0.6, 0.2, -0.3, 0.95, 0.1, 0.65, 0], [0.3, -1.6, 0.35, -0.55, -2.0, -0.1, -0.55, 0.08]], // 返して右へ払う
  [[0.3, -1.25, -1.0, -0.6, -1.5, 2.0, -0.2, -0.05], [0.3, -1.4, 0.75, -0.1, -1.5, -0.5, 0.15, 0.16]], // 頭の上からふり下ろす
];

export class DomRide extends Dom {
  constructor(GM, x, z, y) {
    super(GM, { onDown() {} }, 1, x, z, 0);
    this.isDom = false; this.isDomP = true; this.name = 'ドム'; this.height = 18.6; this.state = 'walk'; this.empty = true;
    if (Number.isFinite(y)) this.pos.y = y;
    this.hp = this.maxHp = HP; this.fl = this.pos.y; this.boostE = 1; this.fireT = 0; this.chT = 0; this.stow = 0; this.pslash = null; this.kind = 2; this.arm = [...REST]; this.speed = 0;
  }
  floorAt(x, z) { // 倒れたビルの塊にも乗れるように、今の高さも渡す
    const h = super.floorAt(x, z); return this.onWater ? h : Math.max(h, this.GM.mechFloor(x, z, 2.5, this.pos ? this.pos.y : null));
  }
  slashTarget() { return F91.prototype.slashTarget.call(this); }
  hurt(dmg, byPlayer, at) {
    if (this.dead || !this.ready || this.gone || (this.pilot && byPlayer)) return;
    const GM = this.GM; if (this.pilot) dmg /= 3;
    this.hp -= dmg; this.flinch = Math.min(1, this.flinch + dmg / 1500);
    if (this.pilot) { GM.ui.hurt(clamp(dmg / 2500, 0.15, 0.6)); GM.camShake(clamp(dmg / 900, 0.3, 1.2)); }
    if (at) for (let k = 0; k < 12; k++) GM.effects.glow.emit(at.x, at.y, at.z, (Math.random() - 0.5) * 12, Math.random() * 7, (Math.random() - 0.5) * 12, 0.3 + Math.random() * 0.3, 0.12, 0.04, 6, 3.6, 1.4, 1, 1.5, -9.8);
    if (this.hp > 0) return;
    this.dead = true; this.state = 'fall'; this.fallT = 0; this.pslash = null; this.vy = 0;
    if (this.pilot) { GM.mechEject(true); GM.toast('ドムがこわれた！', 3); }
  }
  board() {
    this.pilot = true; this.empty = false; this.leave = false; this.pslash = null; this.boostE = 1; this.fireT = 0; this.vel.set(0, 0, 0); this.boot = 1.5;
    if (!this.healed) { this.healed = true; this.hp = Math.min(this.maxHp, Math.max(this.hp, 900) + 1700); }
    this.GM.audio.servo(this.pos, 1.3);
  }
  unboard() { this.pilot = false; this.empty = true; this.ctl = null; this.pslash = null; this.blade(false); }
  blade(on) { this.saber = on; this.drawT = -1; if (this.m) { this.m.hold.visible = on; this.m.bones.bone14.visible = !on; } if (!on) this.heat = 0; }

  // ---- 武器
  bazooka(aim) {
    this.m.root.updateMatrixWorld(true); this.m.bones.bone13.getWorldPosition(_h);
    _d.copy(aim).sub(_h).normalize(); this.shoot(_h, _d, 190, { g: 0, dmg: 1700, byPlayer: true }); this.GM.camShake(0.5);
  }
  scatter() { // 胸の拡散ビーム砲は目くらまし専用（ダメージなし）。敵のドムと同じ処理で、前にいる友達の画面が白くなる
    const GM = this.GM, p = this.chestPos(_h); scatterFx(GM, p, this.yaw);
    if (GM.net && GM.net.on) GM.net.sync.flash(p, this.yaw);
  }
  cut(on) {
    const end = !on && this.chain === 2; comboStart(this, on); this.kind = end ? 0 : (this.kind + 1) % 3;
    this.pslash = on ? COMBO_IN : 0; this.hitDone = false; this.hitStop = 0; this.slT = this.slashTarget(); this.from = [...this.arm]; this.t0 = this.pslash;
    if (!this.saber) this.blade(true); this.stow = 1.6; this.GM.audio.saber(this.pos); this.GM.audio.boost(this.pos, 0.7);
  }
  strike() {
    const GM = this.GM, s = Math.sin(this.yaw), c = Math.cos(this.yaw); _h.set(this.pos.x + s * 9, this.pos.y + 2, this.pos.z + c * 9);
    GM.boom(_h.clone(), 8, true); GM.camShake(0.9);
    for (let k = 0; k < 40; k++) GM.effects.glow.emit(_h.x, _h.y + 4, _h.z, (Math.random() - 0.5) * 24, Math.random() * 10, (Math.random() - 0.5) * 24, 0.3, 1.5, 0.3, 6, 2.2, 0.6, 1, 1.4, -6);
    for (const o of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) {
      if (o === this || o.dead || !o.ready || o.gone) continue;
      const x = o.pos.x - this.pos.x, z = o.pos.z - this.pos.z, d = Math.hypot(x, z);
      if (d > (o.isRaf ? 25 : 18 + Math.max(0, (o.height || 18) - 20) * 0.15) || Math.abs(o.pos.y + (o.isRaf ? 20 : 8) - this.pos.y - 8) > (o.isRaf ? 26 : 16) || x * s + z * c < -2) continue;
      this.hitStop = 0.1; GM.camShake(1.3); o.hurt((o.isRaf ? 1100 : 2400) * COMBO_DMG[this.chain || 0], true, _v.set(o.pos.x - s * 2, o.pos.y + 9, o.pos.z - c * 2).clone());
      if (o.isRaf) { this.vel.x = -x / (d || 1) * 60; this.vel.z = -z / (d || 1) * 60; }
    }
  }

  update(dt) {
    if (!this.ready || !(dt > 0)) return;
    this.t += dt; if (this.state === 'fall') { this.updateFall(dt); return; }
    const GM = this.GM, pos = this.pos, vel = this.vel, C = this.pilot && this.ctl ? this.ctl : {};
    for (const k of ['fireT', 'chT', 'bumpT', 'bsT']) this[k] = Math.max(0, this[k] - dt);
    let fy = C.camYaw !== undefined ? C.camYaw : this.yaw;
    // ---- 攻撃
    if (C.slash && this.pslash == null) this.cut(false);
    const sl = this.pslash != null, px = vel.x, pz = vel.z;
    if (C.fire && !sl && this.fireT <= 0 && Math.abs(wrapA(fy - this.yaw)) < 0.35) { this.fireT = 1.05; this.bazooka(C.aim); }
    if (C.max && !sl && this.chT <= 0) { this.chT = 5; this.scatter(); }
    // ---- 滑って走る
    const mag = Math.min(1, Math.hypot(C.mx || 0, C.mz || 0)), dash = !!C.boost && mag > 0.1 && !sl, vm = dash ? DASH : GLIDE, air0 = pos.y > this.fl + 1.2;
    const tx = mag > 0.1 ? C.mx * vm : 0, tz = mag > 0.1 ? C.mz * vm : 0, kk = 1 - Math.exp(-(mag > 0.1 ? dash ? 2.6 : 2.4 : 3.2) * (air0 ? 0.6 : 1) * dt);
    vel.x += (tx - vel.x) * kk; vel.z += (tz - vel.z) * kk;
    if (sl) {
      const t = (this.pslash += dt * ((this.hitStop = Math.max(0, this.hitStop - dt)) > 0 ? 0.06 : 1)), T = this.slT && !this.slT.dead && !this.slT.gone ? this.slT : null; this.stow = 1.6;
      if (t > (T ? 0.05 : 0.2) && t < 0.5 && !this.hitDone) { // 踏みこむ
        const q = Math.min(1, dt * 14);
        if (T) {
          const v = T.vel || (T.netProxy && T.netProxy.vel), x = T.pos.x - pos.x, z = T.pos.z - pos.z, d = Math.hypot(x, z) || 1, sp = clamp((d - (T.isRaf ? 16 : 10)) * 7, -10, 85), y = T.pos.y + (T.isRaf ? 12 : 0) - pos.y;
          vel.x += (x / d * sp + (v ? v.x : 0) - vel.x) * q; vel.z += (z / d * sp + (v ? v.z : 0) - vel.z) * q; if (y > 6) this.vy += (clamp(y * 4, -50, 50) - this.vy) * q; fy = Math.atan2(x, z);
        } else { vel.x += (Math.sin(this.yaw) * 46 - vel.x) * q; vel.z += (Math.cos(this.yaw) * 46 - vel.z) * q; }
      }
      if (t > 0.42 && !this.hitDone) { this.hitDone = true; this.strike(); }
      if (comboNext(this, C, t)) this.cut(true); else if (t > 0.95) this.pslash = null;
    } else if (this.saber && (this.stow -= dt) <= 0) this.blade(false);
    // ---- 上昇と高さ
    if (this.boostE < 0.02) this.over = true; else if (this.boostE > 0.3) this.over = false;
    const up = !!C.up && !this.over;
    if (up) this.vy = Math.min(this.vy + 36 * dt, 18); else this.vy -= 22 * dt;
    if (pos.y > this.fl + 55 && this.vy > 0) this.vy *= Math.exp(-4 * dt);
    if (up || air0) this.boostE = Math.max(0, this.boostE - dt * ((up ? 0.17 : 0) + (mag > 0.1 && air0 ? 0.03 : 0))); else this.boostE = Math.min(1, this.boostE + dt * 0.35);
    const nx = pos.x + vel.x * dt, nz = pos.z + vel.z * dt, can = (x, z) => this.floorAt(x, z) < pos.y + 7;
    if (can(nx, nz)) { pos.x = nx; pos.z = nz; } else {
      const sp = Math.hypot(vel.x, vel.z); if (can(nx, pos.z)) { pos.x = nx; vel.z *= 0.3; } else if (can(pos.x, nz)) { pos.z = nz; vel.x *= 0.3; } else { vel.x *= -0.2; vel.z *= -0.2; }
      if (sp > 18 && this.bumpT <= 0) { this.bumpT = 0.6; GM.audio.crash(Math.min(1, sp / 50), pos); }
    }
    const fl = this.fl = this.floorAt(pos.x, pos.z), ty = fl + HOVER;
    if (!air0 && !up && this.vy <= 0 && pos.y - ty < 2.5) { pos.y += (ty - pos.y) * (1 - Math.exp(-16 * dt)); this.vy = 0; } // 地面の起伏にそう
    else {
      pos.y += this.vy * dt;
      if (pos.y < ty) {
        if (GM.wreck) GM.wreck.stomp({ x: pos.x, y: fl, z: pos.z }, -this.vy, 1.3);
        if (this.vy < -10) { GM.audio.msStep(pos, 1.3); if (this.pilot) GM.camShake(0.7); }
        pos.y = ty - pos.y > 3 ? pos.y + (ty - pos.y) * Math.min(1, dt * 8) : ty; this.vy = Math.max(0, this.vy);
      }
    }
    vel.y = this.vy; this.speed = Math.hypot(vel.x, vel.z);
    // ---- 向き・傾き
    this.yaw = wrapA(this.yaw + wrapA(fy - this.yaw) * (1 - Math.exp(-10 * dt)));
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), ax = clamp((vel.x - px) / dt, -60, 60), az = clamp((vel.z - pz) / dt, -60, 60);
    this.acc.x += (ax - this.acc.x) * Math.min(1, dt * 10); this.acc.z += (az - this.acc.z) * Math.min(1, dt * 10);
    const aF = this.acc.x * s + this.acc.z * c, aR = -this.acc.x * c + this.acc.z * s, vF = vel.x * s + vel.z * c, vR = -vel.x * c + vel.z * s;
    this.lean = this.spr('lean', clamp(aF * 0.004 + vF * 0.002, -0.12, 0.16) - this.recoil * 0.04, 30, 8, dt);
    this.roll = this.spr('roll', clamp(aR * 0.003 + vR * 0.002, -0.14, 0.14), 30, 8, dt);
    this.m.root.updateMatrixWorld(true);
    if (this.pilot) this.hoverFx(dt, aF + (dash ? 14 : 0), aR, this.speed, up);
    if (this.pilot && this.speed > 6) for (const q of GM.allCars()) { // 車をはねとばす
      if (q.exploded || Math.abs(q.body.pos.y - pos.y) > 4) continue; const x = q.body.pos.x - pos.x, z = q.body.pos.z - pos.z, d2 = x * x + z * z;
      if (d2 < 21) { const r = Math.sqrt(d2) || 1; GM.hurtCar(q, dt * (300 + this.speed * 40), true); q.body.v.x += (x / r * 8 + vel.x * 0.3) * dt * 4; q.body.v.z += (z / r * 8 + vel.z * 0.3) * dt * 4; q.body.v.y += dt * 6; }
    }
    this.heat = this.saber ? Math.min(1, this.heat + dt * 5) : 0;
    this.recoil = Math.max(0, this.recoil - dt * 2.2); this.flinch = Math.max(0, this.flinch - dt * 2.5); this.boot = Math.max(0, this.boot - dt * 0.8);
    this.aimAt = this.pilot && C.aim ? C.aim : null;
    this.poseR(dt); this.placeGrounded(); this.aimWeapons();
  }
  // 敵のドムと同じ姿勢に、左腕のサーベルの動きを重ねる
  poseR(dt) {
    const B = this.m.bones, A = this.arm; super.pose(dt);
    if (!this.pilot) this.m.eyeMat.color.setRGB(0.12, 0.02, 0.05); // だれも乗っていない: モノアイは消える
    if (this.pslash != null) {
      const t = this.pslash, [w, e] = CUT[this.kind], sm = (x) => x * x * (3 - 2 * x);
      const mix = (a, b, k) => { for (let i = 0; i < 8; i++) A[i] = a[i] + (b[i] - a[i]) * k; };
      if (t < 0.36) mix(this.from, w, sm(clamp((t - this.t0) / (0.36 - this.t0), 0, 1)));
      else if (t < 0.54) { const x = (t - 0.36) / 0.18; mix(w, e, x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x)); }
      else mix(e, REST, sm(clamp((t - 0.7) / 0.25, 0, 1)));
      this.la = { lp: A[0], ly: A[1], lz: A[2], el: A[3] }; this.bd.set(-Math.cos(A[4]) * Math.cos(A[5]), Math.sin(A[5]), Math.sin(A[4]) * Math.cos(A[5])).normalize();
      B.leftarm.rotation.set(A[0], 0, 0, 'XYZ'); B['14'].rotation.set(0, A[1], A[2], 'YZX'); B['15'].rotation.set(0, A[3], 0, 'YZX');
      B.body.rotation.y += A[6]; B.waist.rotation.y -= A[6]; B.head.rotation.y -= A[6]; B.body.rotation.x -= A[7]; B.waist.rotation.x += A[7];
    } else { A[0] = this.la.lp; A[1] = this.la.ly; A[2] = this.la.lz; A[3] = this.la.el; A[4] = Math.atan2(this.bd.z, -this.bd.x); A[5] = Math.asin(clamp(this.bd.y, -1, 1)); A[6] = A[7] = 0; }
  }
}
