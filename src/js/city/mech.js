// ジム（全高 18m）。戦車に乗ると警察が出してくる隠し要素。
// モデルは tools/bbmodel_city.py で Blockbench から変換した assets/gm.json（骨ごとの三角形）
import { msRay, msNear } from './mshit.js';
import * as THREE from 'three';
import { addEyes } from './eyes.js';
import { groundInfo, waterAt } from './world.js';
import { findPath } from './police.js';
import { clamp } from './noise.js';
import { msFog } from './materials.js';
import { finPick } from './fins.js';
import { hasField } from './ifield.js';
import { gymVulcan } from './vulcan.js';
const FLAME = [2.4, 3.6, 6];
import { COMBO_DMG, comboNext, comboStart, slashFlow, swayPose } from './slash.js';
const EASE = ['saber', 'armR1', 'elbowR', 'armL1', 'elbowL', 'Lleg', 'Rleg', 'Lknee', 'Rknee', 'bone4', 'bone5', 'body'];

const V = THREE.Vector3;
const HEIGHT = 18;
const _v = new V(), _w = new V(), _m = new V(), _n = new V(), _h = new V();
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _aimP = new V();

let asset = null;
function loadAsset() {
  if (asset) return asset;
  const base = new URL('./assets/', import.meta.url);
  const tl = new THREE.TextureLoader();
  const tex = (n) => new Promise((ok, ng) => tl.load(new URL(n, base).href, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = true; ok(t); }, undefined, ng));
  asset = Promise.all([fetch(new URL('gm.json?v=2', base)).then((r) => r.json()), tex('gm.png'), tex('gm_emit.png')]);
  return asset;
}

export { loadAsset as loadMechAsset };

export function buildMech([data, map, emit]) {
  const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: emit, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: 0.55, metalness: 0.3, side: THREE.DoubleSide });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xff9ae8, toneMapped: false, side: THREE.DoubleSide });
  const bones = data.bones.map((b) => {
    const g = new THREE.Group(); g.name = b.n;
    g.rotation.set(THREE.MathUtils.degToRad(b.r[0]), THREE.MathUtils.degToRad(b.r[1]), THREE.MathUtils.degToRad(b.r[2]), 'ZYX');
    g.userData.rest = g.rotation.clone();
    return g;
  });
  const model = new THREE.Group();
  data.bones.forEach((b, i) => {
    const g = bones[i];
    if (b.p < 0) { g.position.set(b.o[0], b.o[1], b.o[2]); model.add(g); }
    else { const p = data.bones[b.p].o; g.position.set(b.o[0] - p[0], b.o[1] - p[1], b.o[2] - p[2]); bones[b.p].add(g); }
  });
  for (const gd of data.geo) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(gd.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(gd.uv, 2));
    // 法線: 元モデル（Blockbench）の頂点のつながりでなめらかにしたもの。つながっていない面どうしは角が立つ
    if (gd.nrm) geo.setAttribute('normal', new THREE.Float32BufferAttribute(gd.nrm, 3)); else geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, gd.glow ? glowMat : mat); m.castShadow = !gd.glow; m.receiveShadow = !gd.glow;
    bones[gd.b].add(m);
  }
  const by = {}; bones.forEach((g) => { by[g.name] = g; });
  // 大きさ: 全高 18m・足の裏を原点に
  model.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(model);
  const s = HEIGHT / (bb.max.y - bb.min.y);
  const root = new THREE.Group();
  model.scale.setScalar(s); model.position.y = -bb.min.y * s;
  model.rotation.y = Math.PI; // モデルは -Z が前
  root.add(model);
  msFog(root); // 3km 先まで見える
  return addEyes({ root, model, bones: by, mat, scale: s }, 'gm');
}

// 水の中の動き（ジム・F91・モビルスーツ共通）。胸まで沈んだら泳ぐ。戻り値 = 泳いでいるか（水面の高さは m.wLvl）
export function mechSwim(m, H) {
  const w = m.wire ? null : waterAt(m.pos.x, m.pos.z), lvl = m.wLvl = w ? w.level : -1e9, on = !!w && m.pos.y + H * 0.5 < lvl;
  if (on !== !!m.swimming) {
    m.swimming = on;
    if (on) {
      if (m.vel.y < -14) m.vel.y = -14; // 水に入った勢いを止める
      if (m.pilot && !(m.swTip > performance.now())) { m.swTip = performance.now() + 60000; m.GM.toast(m.GM.touch ? '水の中: 上昇・下降で泳げる' : '水の中: Space で上へ・Q で下へ泳げる', 2.5); }
    }
  }
  return on;
}
export function swimY(m, H, C, up, idle, dt) {
  const vy = C.up ? up : C.down ? -up : idle; m.vel.y += (vy - m.vel.y) * (1 - Math.exp(-3 * dt));
  if (C.up && m.pos.y + H * 0.5 > m.wLvl - 1) m.vel.y = Math.max(m.vel.y, 26); // 水面から飛び上がる
}
export function swimBubbles(m, H) {
  if (m.speed > 8 || Math.abs(m.vel.y) > 8) for (let i = 0; i < 2; i++) m.GM.effects.smoke.emit(m.pos.x + (Math.random() - 0.5) * 6, m.pos.y + H * 0.4 + Math.random() * 8, m.pos.z + (Math.random() - 0.5) * 6, 0, 3, 0, 1.2, 0.5, 1.6, 0.8, 0.92, 1, 0.4, 0.8, 0);
}
export class Mech {
  constructor(GM, x, z, sub) { // sub: 形と動きは派生した機体が持つ（f91.js）
    this.GM = GM; this.ready = false; this.dead = false; this.gone = false; this.isMech = true;
    this.pos = new V(x, groundInfo(x, z, false).h + 110, z); this.yaw = 0;
    this.hp = 4200; this.state = 'drop'; this.t = 0; this.ph = 0; this.speed = 0;
    this.fireT = 4; this.seeT = 0; this.sees = false; this.path = null; this.pathT = 0; this.pi = 0;
    this.aimK = 0; this.fallT = 0; this.leave = false;
    this.beams = [];
    if (sub) return;
    loadAsset().then((a) => {
      if (this.gone) return;
      this.m = buildMech(a);
      GM.scene.add(this.m.root);
      this.ready = true;
      if (GM.seen) GM.seen('gym'); // 図鑑
      this.place();
    });
  }
  // 撃たれた位置: 足もとから頭までの太い柱で近似
  rayHit(o, d, best) { return msRay(this, o, d, best); } // 見た目どおり（mshit.js）
  // 点が体に近いか（砲弾）
  near(p, pad = 0) { return msNear(this, p, pad); } // 見た目どおり（mshit.js）
  hurt(dmg, byPlayer, at) {
    if (this.dead || !this.ready) return;
    // 自分が乗っているジムは自分の攻撃では傷つかない
    if (this.pilot && byPlayer) return;
    if (this.pilot) dmg /= 3;
    this.hp -= dmg; this.flinch = Math.min(1, (this.flinch || 0) + dmg / 600);
    if (this.pilot) { this.GM.ui.hurt(clamp(dmg / 2500, 0.15, 0.6)); this.GM.camShake(clamp(dmg / 900, 0.3, 1.2)); }
    const E = this.GM.effects;
    if (at) for (let k = 0; k < 10; k++) E.glow.emit(at.x, at.y, at.z, (Math.random() - 0.5) * 10, Math.random() * 6, (Math.random() - 0.5) * 10, 0.3 + Math.random() * 0.3, 0.12, 0.04, 6, 3.6, 1.4, 1, 1.5, -9.8);
    if (this.hp <= 0) {
      this.dead = true; this.state = 'fall'; this.fallT = 0;
      if (this.m) { this.m.bones.saber.visible = false; }
      this.fallDir = Math.random() < 0.5 ? 1 : -1;
      if (this.pilot) { this.GM.mechEject(true); this.GM.toast('ジムがこわれた！', 3); return; }
      if (this.empty) return;
      if (byPlayer && !this.wave) { this.GM.reward(10000, 'ジムをたおした！'); this.GM.police.addHeat(15); }
      this.GM.toast('ジムをたおした！', 3);
    }
  }
  // プレイヤーが乗る・降りる（隠し要素）
  board() {
    const B = this.m.bones;
    this.pilot = true; this.empty = false; this.leave = false; this.lv = null; this.tilt = 0;
    if (this.state !== 'fall') this.state = 'walk';
    this.pslash = null; this.boostE = 1; this.fireT = 0; this.vel = this.vel || new V(); this.vel.set(0, 0, 0);
    // 奪った最初の 1 回だけ 1400 直す（乗り降りをくり返して回復できないように）
    this.maxHp = 4200;
    if (!this.healed) { this.healed = true; this.hp = Math.min(this.maxHp, Math.max(this.hp, 700) + 1400); }
    B.saber.visible = false; B.beamgun.visible = true;
    this.boot = 1; this.GM.audio.servo(this.pos, 1.5);
  }
  unboard() {
    this.pilot = false; this.empty = true; this.ctl = null; this.boosting = false;
    if (this.m) { this.m.bones.saber.visible = false; this.m.bones.beamgun.visible = true; }
  }
  // プレイヤーのビームライフル: 照準の先へ
  firePlayer(aim) {
    const GM = this.GM;
    this.m.root.updateMatrixWorld(true);
    const mz = this.m.bones.beamgun.localToWorld(_m.set(0, -14, -18));
    _n.copy(aim).sub(mz).normalize();
    GM.police.addShell(mz, _n.clone().multiplyScalar(200), { from: this, beam: true, g: 0, r: 7.5, byPlayer: true, dmg: 1400, snd: 'beam' });
    for (let k = 0; k < 16; k++) GM.effects.glow.emit(mz.x, mz.y, mz.z, _n.x * 9 + (Math.random() - 0.5) * 5, _n.y * 9 + (Math.random() - 0.5) * 5, _n.z * 9 + (Math.random() - 0.5) * 5, 0.18, 2.4, 0.4, 4.5, 1.2, 3.6, 1, 1.5, 0);
    GM.audio.beam(mz); GM.camShake(0.35);
    this.recoil = 1;
  }
  // ばね（少し行きすぎてから止まる＝サーボの動き）
  spr(key, target, k, c, dt) {
    const v = (this.sv[key] || 0) + ((target - (this.sp[key] ?? target)) * k - (this.sv[key] || 0) * c) * dt;
    this.sv[key] = v; this.sp[key] = (this.sp[key] ?? target) + v * dt;
    return this.sp[key];
  }
  kick(key, v) { this.sv[key] = (this.sv[key] || 0) + v; }
  // スラスター（骨の上の点から、骨の向きで噴く）
  // スラスターの炎（flames.js）。g 噴射の強さ、w 太さと長さの倍率
  flame(bone, lx, ly, lz, dx, dy, dz, g, w = 1) {
    const F = this.GM.flames; if (!F || !(g > 0.05)) return;
    bone.localToWorld(_v.set(lx, ly, lz)); bone.localToWorld(_w.set(lx + dx, ly + dy, lz + dz)).sub(_v).normalize(); F.add(_v, _w, g, w, FLAME, lx + ly);
  }
  jet(bone, lx, ly, lz, dx, dy, dz, n = 3, big = 1) {
    const fx = this.GM.effects;
    bone.localToWorld(_v.set(lx, ly, lz));
    bone.localToWorld(_w.set(lx + dx, ly + dy, lz + dz)).sub(_v).normalize();
    for (let k = 0; k < n; k++) fx.glow.emit(_v.x, _v.y, _v.z, _w.x * 22 + (Math.random() - 0.5) * 3, _w.y * 22 + (Math.random() - 0.5) * 3, _w.z * 22 + (Math.random() - 0.5) * 3, 0.18 + Math.random() * 0.12, 2.4 * big, 0.5, 2.6, 3.4, 6, 1, 1, 0);
    if (Math.random() < 0.35 * big) fx.smoke.emit(_v.x, _v.y, _v.z, _w.x * 10, _w.y * 10, _w.z * 10, 1.8, 1.5, 6, 0.62, 0.62, 0.64, 0.45, 0.85, 0);
  }
  dust(x, z, n, sp) {
    const fx = this.GM.effects, gy = groundInfo(x, z, false).h;
    for (let k = 0; k < n; k++) { const a = Math.random() * Math.PI * 2, s = sp * (0.5 + Math.random()); fx.smoke.emit(x + Math.cos(a), gy + 0.4, z + Math.sin(a), Math.cos(a) * s, 0.4 + Math.random() * 1.2, Math.sin(a) * s, 1.6 + Math.random() * 1.6, 1.5, 6, 0.56, 0.53, 0.49, 0.55, 0.88, 0); }
  }
  update(dt) {
    if (!this.ready) return;
    const GM = this.GM, P = GM.P, B = this.m.bones;
    // 乗っているときは照準の先、空のときは前、それ以外はプレイヤーを見る
    const fp = this.pilot && this.ctl ? this.ctl.aim : this.empty ? _aimP.set(this.pos.x + Math.sin(this.yaw) * 60, this.pos.y + 13, this.pos.z + Math.cos(this.yaw) * 60) : GM.focusPos();
    if (!this.sp) {
      this.sp = {}; this.sv = {}; this.dashT = 3; this.boot = 1;
      B.saber.visible = false;
      for (const n of ['saber_backpack']) if (B[n]) B[n].visible = true;
    }
    this.t += dt;
    if (this.leave && this.state === 'drop') this.state = 'walk'; // 降下中に撤退: そのまま上がる
    const gh = groundInfo(this.pos.x, this.pos.z, false).h;
    const dx = fp.x - this.pos.x, dz = fp.z - this.pos.z, d = Math.hypot(dx, dz);
    const toYaw = Math.atan2(dx, dz);
    const dCam = this.pilot ? 25 : Math.hypot(GM.aimRay.o.x - this.pos.x, GM.aimRay.o.z - this.pos.z);
    const shake = (s) => { if (GM.camShake) GM.camShake(clamp(s * (1 - dCam / 140), 0, 1.2)); };
    const Q = { walk: 0, aim: 0, crouch: 0, lean: 0, roll: 0, thrust: 0, slashArm: 0, saber: 0, limp: 0 };
    let faceYaw = this.yaw, mv = 0, side = 0;
    this.m.root.updateMatrixWorld(true);
    if (this.state === 'drop') {
      const h = this.pos.y - gh;
      // 降下: 最後にスラスターをふかして減速
      const vy = -Math.max(5, Math.min(30, h * 0.75));
      this.pos.y += vy * dt; Q.thrust = h < 40 ? 1.6 : 0.6; Q.crouch = h < 25 ? 0.35 : 0.1;
      faceYaw = toYaw;
      if (this.pos.y <= gh) {
        this.pos.y = gh; this.state = 'walk'; this.kick('dip', 9);
        this.dust(this.pos.x, this.pos.z, 60, 10); shake(1.3);
        GM.audio.msStep(this.pos, 1.6); GM.audio.servo(this.pos, 1.5);
        this.boot = 1; // 目が光る
      }
    } else if (this.state === 'fall') {
      this.fallT += dt;
      Q.limp = clamp(this.fallT / 0.8, 0, 1);
      Q.crouch = Q.limp * 0.9;
      if (Math.random() < dt * 4) { this.jet(B.body, (Math.random() - 0.5) * 50, 40 + Math.random() * 60, (Math.random() - 0.5) * 30, 0, 1, 0, 6, 0.6); }
      if (Math.random() < dt * 2.5) { _h.set(this.pos.x + (Math.random() - 0.5) * 6, this.pos.y + 4 + Math.random() * 10, this.pos.z + (Math.random() - 0.5) * 6); GM.effects.explode(_h, _w.set(0, 0, 0)); GM.audio.explosion(_h); }
      if (this.fallT > 2.1 && !this.boomed) {
        this.boomed = true;
        const f = this.fallDir;
        _h.set(this.pos.x + Math.sin(this.yaw) * f * 9, this.pos.y + 1, this.pos.z + Math.cos(this.yaw) * f * 9);
        GM.boom(_h.clone(), 13, false); this.dust(_h.x, _h.z, 80, 14); shake(1.5);
      }
      if (this.fallT > 10) this.gone = true;
    } else if (this.pilot || this.empty) {
      // ---- プレイヤーが乗っている（空のときはその場で待つ）
      const C = this.pilot && this.ctl ? this.ctl : {};
      if (!this.vel) this.vel = new V();
      if (this.boostE === undefined) this.boostE = 1;
      const fl = GM.mechFloor ? GM.mechFloor(this.pos.x, this.pos.z, 2.5, this.pos.y) : gh;
      const swim = mechSwim(this, 17), air = this.pos.y > fl + 0.6 || swim;
      const mag = Math.min(1, Math.hypot(C.mx || 0, C.mz || 0));
      if (this.boostE < 0.02) this.over = true; else if (this.boostE > 0.3) this.over = false;
      const boost = !!C.boost && mag > 0.1 && !this.pslash && !(air && !swim && this.over); // 地上のブーストはゲージを使わない
      const fly = !!C.up && !this.over && !swim;
      const vmax = swim ? (boost ? 28 : 16) : boost ? 36 : 10;
      const tx = mag > 0.1 ? C.mx / mag * vmax * mag : 0, tz = mag > 0.1 ? C.mz / mag * vmax * mag : 0;
      const rate = boost ? 1.8 : air ? 0.7 : (mag > 0.1 ? 2.2 : 3.5);
      const kk = 1 - Math.exp(-rate * dt);
      this.vel.x += (tx - this.vel.x) * kk; this.vel.z += (tz - this.vel.z) * kk;
      if (swim) { swimY(this, 17, C, 14, this.pilot ? -2 : -6, dt); swimBubbles(this, 17); }
      else if (fly) this.vel.y = Math.min(this.vel.y + 30 * dt, 16); else this.vel.y -= 18 * dt;
      if (this.pos.y > fl + 55 && this.vel.y > 0) this.vel.y *= Math.exp(-4 * dt); // 高く上がりすぎない
      if (swim) { /* 泳ぐのにゲージは使わない */ } else if (fly || air) this.boostE = Math.max(0, this.boostE - dt * ((fly ? 0.16 : 0) + (mag > 0.1 && air ? (boost ? 0.04 : 0.02) : 0))); // 上昇と、空中の横移動（少し）で使う
      else this.boostE = Math.min(1, this.boostE + dt * 0.3);
      // 建物: 体より高い壁は越えられない（低い屋根には乗れる）
      const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
      const can = (x, z) => !GM.mechFloor || GM.mechFloor(x, z, 2.5, this.pos.y) < this.pos.y + 7;
      if (can(nx, nz)) { this.pos.x = nx; this.pos.z = nz; }
      else if (can(nx, this.pos.z)) { this.pos.x = nx; this.vel.z *= 0.3; }
      else if (can(this.pos.x, nz)) { this.pos.z = nz; this.vel.x *= 0.3; }
      else { this.vel.x *= -0.2; this.vel.z *= -0.2; }
      const fl2 = GM.mechFloor ? GM.mechFloor(this.pos.x, this.pos.z, 2.5, this.pos.y) : gh;
      const ny = this.pos.y + this.vel.y * dt;
      if (ny <= fl2) {
        if (GM.wreck) GM.wreck.stomp({ x: this.pos.x, y: fl2, z: this.pos.z }, -this.vel.y, 1.1);
        if (this.vel.y < -9) { this.kick('dip', Math.min(12, -this.vel.y * 0.6)); this.dust(this.pos.x, this.pos.z, 40, 8); shake(1.1); GM.audio.msStep(this.pos, 1.5); }
        this.pos.y = this.pos.y < fl2 - 3 ? this.pos.y + (fl2 - this.pos.y) * Math.min(1, dt * 8) : fl2; this.vel.y = Math.max(0, this.vel.y);
      } else this.pos.y = ny;
      this.speed = Math.hypot(this.vel.x, this.vel.z);
      const aiming = !!(C.aiming || C.fire) || (this.aimHold || 0) > 0;
      this.aimHold = Math.max(0, (this.aimHold || 0) - dt);
      // 向きはいつもカメラの向き。移動キーは前進・後ずさり・横移動（足どりは前後の速さで向きが変わる）
      faceYaw = C.camYaw !== undefined ? C.camYaw : this.yaw;
      const fs = Math.sin(faceYaw), fc = Math.cos(faceYaw);
      const vF = this.vel.x * fs + this.vel.z * fc, vL = this.vel.x * fc - this.vel.z * fs;
      this.walkV = air || boost ? 0 : Math.abs(vF) >= Math.abs(vL) * 0.7 ? Math.sign(vF || 1) * this.speed : this.speed;
      if (!air && !boost && Math.abs(vL) > 2 && Math.abs(vL) > Math.abs(vF)) side = Math.sign(vL) * 0.6;
      this.boosting = boost;
      Q.aim = aiming ? 1 : 0;
      Q.thrust = swim ? 0 : fly ? 1.6 : boost ? 1.3 : air ? 0.35 : 0;
      Q.crouch = this.empty ? 0.55 : boost ? 0.3 : air ? 0.2 : 0;
      Q.lean = boost ? -0.25 * clamp(vF / Math.max(1, this.speed), -1, 1) : 0;
      if (boost) {
        const lat = this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw);
        if (Math.abs(lat) > 8) side = Math.sign(lat);
        this.bsT = (this.bsT || 0) - dt;
        if (this.bsT <= 0) { this.bsT = 1.1; GM.audio.boost(this.pos, 1.2); }
        if (Math.random() < 0.5 && !air) this.dust(this.pos.x - Math.sin(this.yaw) * 4, this.pos.z - Math.cos(this.yaw) * 4, 2, 5);
      }
      if (fly && Math.random() < dt * 2) GM.audio.boost(this.pos, 0.8);
      // ビームライフル（左クリック）。向きがそろってから撃つ
      this.fireT -= dt;
      if (C.fire && this.fireT <= 0 && !this.pslash && Math.abs(wrapA(faceYaw - this.yaw)) < 0.3) { this.fireT = 0.75; this.aimHold = 1; this.firePlayer(C.aim); }
      // ビームサーベル（E）: 抜く → 踏みこむ → ふり下ろす
      const cut = (on) => { this.pslash = on ? 0.45 : 0; this.hitDone = false; comboStart(this, on); B.saber.visible = true; B.beamgun.visible = false; GM.audio.saber(this.pos); GM.audio.boost(this.pos, 0.6); };
      if (C.slash && this.pslash == null) cut(false);
      if (this.pslash != null) {
        const t = (this.pslash += dt * 1.4);
        Q.saber = 1; Q.aim = 0;
        if (C.camYaw !== undefined) faceYaw = C.camYaw;
        if (t < 0.7) { Q.slashArm = t / 0.7; Q.crouch = 0.15; }
        else if (t < 1.05) { Q.slashArm = 1; Q.crouch = 0.35; Q.lean = -0.15; Q.thrust = 1.4; this.pos.x += Math.sin(this.yaw) * 14 * dt; this.pos.z += Math.cos(this.yaw) * 14 * dt; }
        else if (t < 1.3) { Q.slashArm = 1 - (t - 1.05) / 0.25 * 2; Q.lean = -0.35; Q.crouch = 0.45; }
        else { const r = clamp((t - 1.3) / 0.8, 0, 1); Q.slashArm = -1 + r; Q.lean = -0.35 * (1 - r); Q.crouch = 0.45 * (1 - r); }
        if (t > 1.15 && !this.hitDone) {
          this.hitDone = true;
          _h.set(this.pos.x + Math.sin(this.yaw) * 9, this.pos.y + 1, this.pos.z + Math.cos(this.yaw) * 9);
          GM.boom(_h.clone(), 8, true); shake(1.1); this.kick('dip', 4);
          for (let k = 0; k < 40; k++) GM.effects.glow.emit(_h.x, _h.y + 1, _h.z, (Math.random() - 0.5) * 20, Math.random() * 10, (Math.random() - 0.5) * 20, 0.3, 1.4, 0.3, 4.5, 1.2, 3.6, 1, 1.4, -6);
          // 前にいるジムを斬る
          for (const o of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) {
            if (o === this || o.dead) continue;
            const ox = o.pos.x - this.pos.x, oz = o.pos.z - this.pos.z, od = Math.hypot(ox, oz);
            if (od < 17 && (ox * Math.sin(this.yaw) + oz * Math.cos(this.yaw)) > -2) o.hurt(1800 * COMBO_DMG[this.chain || 0], true, _w.set(o.pos.x, o.pos.y + 9, o.pos.z));
          }
        }
        if (comboNext(this, C, t < 1.15 ? t / 1.15 * 0.42 : 0.42 + (t - 1.15) / 0.95 * 0.53)) cut(true); else if (t > 2.1) { this.pslash = null; B.saber.visible = false; B.beamgun.visible = true; }
      }
    } else if (this.leave) {
      // 去る: 上空まで浮かぶ → 少し止まって向きを変える → 前に傾いて横へ加速し、地平線の彼方へ
      if (!this.lv) {
        const a = Math.atan2(this.pos.x - fp.x, this.pos.z - fp.z) + (Math.random() - 0.5) * 1.4;
        this.lv = { t: 0, yaw: a, v: 0, alt: Math.max(this.pos.y, gh) + 60 + Math.random() * 25, hold: 0, go: false };
        GM.audio.boost(this.pos, 1.4);
      }
      const L = this.lv; L.t += dt;
      if (!L.go) {
        const up = L.alt - this.pos.y;
        this.pos.y += clamp(up * 0.8, 1.5, 24) * dt;
        Q.thrust = 1.7; Q.crouch = 0.25;
        if (up < 6) { L.hold += dt; faceYaw = L.yaw; Q.thrust = 1.1; }
        if (L.hold > 1.4 || L.t > 12) { L.go = true; GM.audio.boost(this.pos, 2.2); }
      } else {
        L.v = Math.min(300, L.v + (10 + L.v * 0.55) * dt);
        this.pos.x += Math.sin(L.yaw) * L.v * dt; this.pos.z += Math.cos(L.yaw) * L.v * dt;
        this.pos.y += (L.v * 0.06 + 2) * dt; // 少しずつ上がりながら
        faceYaw = L.yaw; Q.thrust = 2.2; Q.crouch = 0.35;
      }
      this.tilt = (this.tilt || 0) + ((L.go ? Math.min(0.85, L.v / 110) : 0) - (this.tilt || 0)) * (1 - Math.exp(-2.5 * dt));
      if (Math.hypot(this.pos.x - fp.x, this.pos.z - fp.z) > 3000 || L.t > 60) this.gone = true;
    } else if (this.state === 'dash') {
      // ブーストで横にすべる
      this.actT += dt;
      const k = Math.sin(Math.min(1, this.actT / 0.9) * Math.PI);
      const sp = 26 * k;
      this.pos.x += Math.cos(this.yaw) * this.dashDir * sp * dt; this.pos.z -= Math.sin(this.yaw) * this.dashDir * sp * dt;
      this.pos.y += (gh - this.pos.y) * (1 - Math.exp(-8 * dt));
      Q.aim = 0.7; Q.crouch = 0.3; Q.roll = -this.dashDir * 0.22 * k; Q.thrust = 1.2 * k; side = this.dashDir;
      faceYaw = toYaw;
      if (Math.random() < k) this.dust(this.pos.x, this.pos.z, 2, 3);
      if (this.actT > 1.0) { this.state = 'walk'; this.kick('dip', 5); GM.audio.msStep(this.pos, 1.1); this.dust(this.pos.x, this.pos.z, 25, 6); }
    } else if (this.state === 'slash') {
      // ビームサーベル: 抜く → 踏みこむ → ふり下ろす
      this.actT += dt; const t = this.actT;
      Q.saber = 1; faceYaw = toYaw;
      if (t < 0.7) { Q.slashArm = t / 0.7; Q.crouch = 0.15; }
      else if (t < 1.05) {
        Q.slashArm = 1; Q.crouch = 0.35; Q.lean = -0.15; Q.thrust = 1.4;
        const sp = this.lunge * 3; this.pos.x += Math.sin(this.yaw) * sp * dt; this.pos.z += Math.cos(this.yaw) * sp * dt;
      } else if (t < 1.3) { Q.slashArm = 1 - (t - 1.05) / 0.25 * 2; Q.lean = -0.35; Q.crouch = 0.45; }
      else { Q.slashArm = -1 + clamp((t - 1.3) / 0.8, 0, 1); Q.lean = -0.35 * (1 - clamp((t - 1.3) / 0.8, 0, 1)); Q.crouch = 0.45 * (1 - clamp((t - 1.3) / 0.8, 0, 1)); }
      this.pos.y += (gh - this.pos.y) * (1 - Math.exp(-8 * dt));
      if (t > 1.15 && !this.hitDone) {
        this.hitDone = true;
        _h.set(this.pos.x + Math.sin(this.yaw) * 9, gh + 1, this.pos.z + Math.cos(this.yaw) * 9);
        GM.boom(_h.clone(), 8, false); shake(1.1); this.kick('dip', 4);
        for (let k = 0; k < 40; k++) GM.effects.glow.emit(_h.x, _h.y + 1, _h.z, (Math.random() - 0.5) * 20, Math.random() * 10, (Math.random() - 0.5) * 20, 0.3, 1.4, 0.3, 4.5, 1.2, 3.6, 1, 1.4, -6);
        // プレイヤーが乗ったジムを斬る
        const pm = P.mech;
        if (pm && !pm.dead && Math.hypot(pm.pos.x - _h.x, pm.pos.z - _h.z) < 12) pm.hurt(1500, false, _w.set(pm.pos.x, pm.pos.y + 9, pm.pos.z));
      }
      if (t > 2.1) { this.state = 'walk'; B.saber.visible = false; B.beamgun.visible = true; }
    } else {
      // 歩く・止まって撃つ
      this.seeT -= dt;
      if (this.seeT <= 0) { this.seeT = 0.4; this.sees = d < 170 && GM.lineClear(this.pos.x, this.pos.y + 15, this.pos.z, fp.x, fp.y + 1.5, fp.z); if (this.sees) GM.police.spotted(); }
      // 連続迎撃のジム: I フィールドつきの相手には外からビームが効かないので、中まで詰めて撃つ・切る。入れない間は頭部バルカン
      const fm = this.wave && hasField(P.mech) && !P.mech.dead ? P.mech : null, fr = fm ? fm.ifield || 20 : 0, inF = !fm || fm.inField(_w.set(this.pos.x, this.pos.y + 14, this.pos.z));
      if (fm) gymVulcan(this, dt, this.sees && !inF && !GM.playerDown(), fm);
      const stand = this.sees && d < (fm ? fr - 5 : 80);
      if (stand) { faceYaw = toYaw; Q.aim = 1; this.boosting = false; }
      else {
        this.pathT -= dt;
        if (this.pathT <= 0 || !this.path) { this.pathT = 3; this.path = findPath(this.pos.x, this.pos.z, fp.x, fp.z, 2500); this.pi = 0; }
        let tx = fp.x, tz = fp.z;
        if (this.path && this.path.length) {
          while (this.pi < this.path.length - 1 && Math.hypot(this.path[this.pi].x - this.pos.x, this.path[this.pi].z - this.pos.z) < 8) this.pi++;
          tx = this.path[this.pi].x; tz = this.path[this.pi].z;
        }
        faceYaw = Math.atan2(tx - this.pos.x, tz - this.pos.z);
        mv = d > 20 ? 1 : 0;
        Q.aim = this.sees ? 0.45 : 0;
        // 離れているときはブーストで地面すれすれを飛んで追う
        this.boosting = mv && d > (fm ? fr + 12 : 90);
      }
      if (this.boosting) {
        Q.thrust = 1.3; Q.crouch = 0.3; Q.lean = -0.25; Q.aim = 0;
        this.bsT = (this.bsT || 0) - dt;
        if (this.bsT <= 0) { this.bsT = 1.1; GM.audio.boost(this.pos, 1.2); }
        if (Math.random() < 0.5) this.dust(this.pos.x - Math.sin(this.yaw) * 4, this.pos.z - Math.cos(this.yaw) * 4, 2, 5);
      }
      this.speed += ((mv ? (this.boosting ? 34 : 7.5) : 0) - this.speed) * (1 - Math.exp(-(this.boosting ? 1.3 : 1.6) * dt));
      const turn = wrapA(faceYaw - this.yaw);
      const fwd = Math.max(0, Math.cos(turn));
      this.pos.x += Math.sin(this.yaw) * this.speed * fwd * dt; this.pos.z += Math.cos(this.yaw) * this.speed * fwd * dt;
      const hov = this.boosting ? 1.4 * clamp((this.speed - 8) / 20, 0, 1) : 0;
      this.pos.y += (gh + hov - this.pos.y) * (1 - Math.exp(-6 * dt));
      // 近い → サーベル、撃ちあい中 → ときどき横にブースト
      this.dashT -= dt;
      if (inF && this.sees && d < 24 && !P.dead && !GM.playerDown()) {
        this.state = 'slash'; this.actT = 0; this.hitDone = false; this.lunge = Math.max(0, d - 9);
        B.saber.visible = true; B.beamgun.visible = false; GM.audio.saber(this.pos); GM.audio.boost(this.pos, 0.6);
      } else if (stand && this.dashT <= 0 && this.aimK > 0.8) {
        this.dashT = 5 + Math.random() * 4;
        const dir = Math.random() < 0.5 ? 1 : -1;
        for (const s of [dir, -dir]) {
          const ex = this.pos.x + Math.cos(this.yaw) * s * 13, ez = this.pos.z - Math.sin(this.yaw) * s * 13;
          if (GM.lineClear(this.pos.x, this.pos.y + 6, this.pos.z, ex, this.pos.y + 6, ez)) { this.state = 'dash'; this.actT = 0; this.dashDir = s; GM.audio.boost(this.pos); break; }
        }
      }
      // ビーム
      this.fireT -= dt;
      if (inF && this.state === 'walk' && stand && this.aimK > 0.85 && Math.abs(wrapA(toYaw - this.yaw)) < 0.15 && this.fireT <= 0 && !P.dead && !GM.playerDown()) { this.fireT = 3 + Math.random() * 1.6; this.fire(fp, d); }
    }
    // 足もとの車をふみつぶす
    // 向き（重いので少し遅れて止まる）
    const yawT = this.yaw + clamp(wrapA(faceYaw - this.yaw), -0.9, 0.9);
    const ny = this.spr('yaw', yawT, 6, 4.2, dt);
    if (Math.abs(ny - this.yaw) > dt * 0.25 && Math.abs(this.sv.yaw) > 0.25 && Math.random() < dt * 1.5) GM.audio.servo(this.pos, 0.7);
    this.yaw = wrapA(ny); this.sp.yaw = this.yaw;
    this.aimK += (Q.aim - this.aimK) * (1 - Math.exp(-2.5 * dt));
    // 足どり（歩幅 7m）と着地
    const vs = this.pilot || this.empty ? clamp(this.walkV || 0, -10, 10) : this.state === 'walk' && !this.leave && !this.boosting ? Math.min(9, this.speed) * Math.max(0, Math.cos(wrapA(faceYaw - this.yaw))) : 0;
    const ph0 = this.ph;
    this.ph += vs / 7 * Math.PI * dt;
    this.walkK = (this.walkK || 0) + (clamp(Math.abs(vs) / 4, 0, 1) - (this.walkK || 0)) * (1 - Math.exp(-3 * dt));
    if (Math.floor(ph0 / Math.PI) !== Math.floor(this.ph / Math.PI) && this.walkK > 0.3) {
      // 足をついた: ドスン
      const f = Math.floor(this.ph / Math.PI) % 2 ? 1 : -1;
      const fx2 = this.pos.x + Math.cos(this.yaw) * f * 2.2, fz2 = this.pos.z - Math.sin(this.yaw) * f * 2.2;
      this.dust(fx2, fz2, 14, 4); GM.audio.msStep(_h.set(fx2, this.pos.y, fz2), 1); shake(0.45); this.kick('dip', 3.2);
    }
    const dip = this.spr('dip', 0, 40, 7, dt);
    this.recoil = Math.max(0, (this.recoil || 0) - dt * 2.2);
    this.flinch = Math.max(0, (this.flinch || 0) - dt * 2.5);
    this.boot = Math.max(0, this.boot - dt * 0.8);
    this.m.mat.emissiveIntensity = 1.6 + this.boot * 6 * (0.6 + 0.4 * Math.sin(this.t * 40));
    Q.crouch += clamp(dip * 0.12, -0.1, 0.8);
    Q.walk = this.walkK;
    this.pose(Q, fp, side); this.ease(dt, !!Q.saber && !Q.limp); swayPose(this, dt, Q.limp || this.holdK > 0.05 ? 0 : Q.saber ? 0.35 : 1, 1 - this.aimK, this.air, 0);
    if (Q.thrust > 0) {
      const g = Q.thrust;
      this.flame(B.body, 14, 55, 34, 0, -1, 0.4, g, 0.9);
      this.flame(B.body, -14, 55, 34, 0, -1, 0.4, g, 0.9);
      if (side) { this.flame(B.body, -side * 30, 60, 20, -side, -0.3, 0.3, 1, 0.6); }
      for (const n of ['bone4', 'bone5']) this.flame(B[n], 0, 4, 14, 0, -1, 0.3, g, 0.4);
    }
    const bob = -Q.crouch * 2.0 - Q.walk * 0.3 * (1 - Math.abs(Math.cos(this.ph)));
    this.m.root.position.set(this.pos.x, this.pos.y + bob, this.pos.z);
    if (this.state === 'fall') {
      const tl = clamp((this.fallT - 0.7) / 1.4, 0, 1);
      const tilt = tl * tl * (Math.PI / 2 - 0.08) * this.fallDir;
      this.m.root.rotation.set(tilt, this.yaw, 0, 'YXZ');
    } else this.m.root.rotation.set(this.tilt || 0, this.yaw, Q.roll + Q.walk * 0.035 * Math.sin(this.ph), 'YXZ');
  }
  pose(Q, fp, side) {
    if (this.holdK) Q.crouch = Math.max(Q.crouch, this.holdK * (0.15 + 0.85 * (this.squatK || 0)));
    const B = this.m.bones, R = (b) => b.userData.rest, s = Math.sin(this.ph), c = Math.cos(this.ph);
    const wk = Q.walk, cr = Q.crouch, st = this.pslash != null ? this.pslash : this.actT || 0, Z = Q.saber && !Q.limp ? slashFlow(this.sf ||= {}, this.pslash != null ? this.swing || 0 : 0, st < 1.15 ? st / 1.15 * 0.42 : 0.42 + (st - 1.15) / 0.95 * 0.53) : null; // ふり下ろし 1.15 秒に合わせる
    if (!Z && this.sf) this.sf.on = false;
    // 足（+x で前へ）。ひざを曲げて衝撃を吸う
    for (const [hip, knee, ank, sg] of [['Lleg', 'Lknee', 'bone4', 1], ['Rleg', 'Rknee', 'bone5', -1]]) {
      const ss = s * sg, cc = c * sg;
      let h = 0.36 * ss * wk + cr * 0.75, k = -(0.12 + 0.6 * Math.max(0, cc)) * wk - cr * 1.5;
      if (Z) { const w = Math.min(1, st / 0.3); h += ((sg > 0 ? Z.lh : Z.rh) * 0.65 - h) * w; k += ((sg > 0 ? Z.lk : Z.rk) * 0.65 - k) * w; }
      if (side) { h += side * sg * 0.12; }
      if (Q.limp) { h = Q.limp * 0.9; k = -Q.limp * 1.7; }
      // 足は少し開く（構えるともう少し）。足の裏は地面に平ら
      const spread = -sg * (0.085 + 0.05 * this.aimK + 0.04 * cr) * (1 - (Q.limp || 0));
      B[hip].rotation.x = R(B[hip]).x + h; B[hip].rotation.z = R(B[hip]).z + spread;
      B[knee].rotation.x = R(B[knee]).x + k;
      B[ank].rotation.x = R(B[ank]).x - (h + k) * 0.9; B[ank].rotation.z = R(B[ank]).z - spread;
    }
    const P = this.pos;
    const rel = wrapA(Math.atan2(fp.x - P.x, fp.z - P.z) - this.yaw);
    const pitch = Math.atan2(fp.y + 1 - (P.y + 13), Math.max(1, Math.hypot(fp.x - P.x, fp.z - P.z)));
    const a = this.aimK, dt = 1 / 60;
    // 胴と首はサーボ（少し遅れてピタッと止まる）
    const by = this.spr('by', clamp(rel, -0.7, 0.7) * a - s * 0.05 * wk + (Z ? Z.by * 0.5 : 0), Z ? 400 : 60, Z ? 36 : 11, dt);
    const hy = this.spr('hy', Q.limp ? 0.4 : clamp(rel, -1.1, 1.1) * 0.85, 90, 13, dt);
    B.body.rotation.set(R(B.body).x - 0.07 * wk + (Z ? Z.lean * 0.55 : Q.lean) + this.recoil * 0.1 + this.flinch * 0.18 + Q.limp * 0.5, R(B.body).y + by, Z ? Z.roll * 0.5 : 0, 'ZYX'); B.waist.rotation.copy(R(B.waist)); // 腰は動かさない（揺れもここで消す）
    B.head.rotation.set(R(B.head).x - pitch * 0.5 * a + Q.limp * 0.4, R(B.head).y + hy - by, 0, 'ZYX');
    // 右腕: ライフルを構える／サーベルをふりかぶる
    // 腕は同じ側の脚と逆に振る（左脚が前 = s > 0 のとき右腕が前）
    let rx = 0.25 * s * wk * (1 - a) + 0.25 + (Math.PI / 2 + pitch - 0.25) * a + this.recoil * 0.45;
    let ry = 0, rz = 0.1 * (1 - a), el = 0.55 * (1 - a) + 0.05;
    if (Z) { rx = Z.ax; ry = Z.ay; rz = Z.az; el = Z.ex; }
    B.saber.rotation.x = R(B.saber).x + (Z ? (Z.sx + 1.45) * 0.9 : 0); // 手首を返して、刃を腕の先へ伸ばす
    if (Q.limp) { rx = 0.1; rz = 0.25; el = 0.1; }
    B.armR1.rotation.set(rx, ry, rz, 'ZYX');
    B.elbowR.rotation.x = R(B.elbowR).x + el;
    // 左腕: 盾を前に
    const lx = Q.limp ? 0.05 : -0.25 * s * wk + 0.35 + a * 0.35;
    B.armL1.rotation.set(lx, 0, -0.14 - (Q.limp ? 0.2 : 0), 'ZYX');
    B.elbowL.rotation.x = R(B.elbowL).x + (Q.limp ? 0.1 : 0.7 + a * 0.3);
    if (Z) { B.armL1.rotation.set(Z.bx, 0, Z.bz, 'ZYX'); B.elbowL.rotation.x = R(B.elbowL).x + Z.fx; }
    const hk = this.holdK || 0;
    if (hk > 0 && !Q.limp) { // 倒れるビルを両手で支える
      const ha = 1.35 + 1.45 * (this.holdUp || 0), mix = (x, y) => x + (y - x) * hk;
      B.armR1.rotation.set(mix(B.armR1.rotation.x, ha), 0, mix(B.armR1.rotation.z, 0.12), 'ZYX'); B.armL1.rotation.set(mix(B.armL1.rotation.x, ha), 0, mix(B.armL1.rotation.z, -0.12), 'ZYX');
      B.elbowR.rotation.x = R(B.elbowR).x + mix(el, 0.3 + (this.squatK || 0) * 0.8); B.elbowL.rotation.x = R(B.elbowL).x + mix(0.7, 0.3 + (this.squatK || 0) * 0.8);
      B.head.rotation.x = R(B.head).x - 0.4 * (this.holdUp || 0) * hk;
    }
  }
  // サーベルを抜くとき・しまうときに、腕と足が一瞬で飛ばないように、前のコマの向きから追いかける
  ease(dt, on) {
    this.ezT = on ? 0.45 : Math.max(0, (this.ezT || 0) - dt); const E = this.ez ||= {}, k = this.ezT > 0 ? 1 - Math.exp(-(on ? 34 : 12 + (0.45 - this.ezT) * 90) * dt) : 1;
    for (const n of EASE) { const r = this.m.bones[n].rotation, e = E[n] ||= [r.x, r.y, r.z]; r.x = e[0] += (r.x - e[0]) * k; r.y = e[1] += (r.y - e[1]) * k; r.z = e[2] += (r.z - e[2]) * k; }
  }
  fire(fp, d) {
    const GM = this.GM, P = GM.P;
    this.m.root.updateMatrixWorld(true);
    const mz = this.m.bones.beamgun.localToWorld(_m.set(0, -14, -18));
    const tv = P.car ? P.car.body.v : P.vel;
    const tof = d / 160;
    const pm = P.mech, ty = pm ? 9 : 1, dc = pm && pm.isF91 ? pm.decoy(Math.random() * 99) : null; // 残像にだまされる
    const fq = dc ? null : finPick(GM, this, 14, 350, 0.35); // ν のファンネルもねらう
    if (dc) fp = dc; if (fq) fp = fq.pos;
    const vx = fq ? fq.vel.x : dc ? 0 : pm ? (pm.vel ? pm.vel.x : 0) : tv.x, vz = fq ? fq.vel.z : dc ? 0 : pm ? (pm.vel ? pm.vel.z : 0) : tv.z;
    _n.set(fp.x + vx * tof - mz.x, fp.y + (fq ? 0 : ty) - mz.y, fp.z + vz * tof - mz.z).normalize();
    GM.police.addShell(mz, _n.clone().multiplyScalar(160), { from: this, beam: true, g: 0, r: 7.5, byPlayer: false, snd: 'beam' });
    for (let k = 0; k < 16; k++) GM.effects.glow.emit(mz.x, mz.y, mz.z, _n.x * 9 + (Math.random() - 0.5) * 5, _n.y * 9 + (Math.random() - 0.5) * 5, _n.z * 9 + (Math.random() - 0.5) * 5, 0.18, 2.4, 0.4, 4.5, 1.2, 3.6, 1, 1.5, 0);
    GM.audio.beam(mz);
    this.recoil = 1;
  }
  place() {
    const m = this.m; if (!m) return;
    m.root.position.copy(this.pos);
    m.root.rotation.set(0, this.yaw, 0);
  }
  dispose() {
    this.gone = true;
    for (const b of this.beams) this.GM.scene.remove(b.mesh);
    this.beams.length = 0;
    if (this.m) { this.GM.scene.remove(this.m.root); this.m.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
  }
}
