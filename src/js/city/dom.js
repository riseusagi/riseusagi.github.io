// ドム（黒い三連星）。隠し要素: ジム部隊をジムに乗ってたおすと、1 分後に警察がジオン軍を呼ぶ（police.js の callZeon）。
// ホバー走行: 足のスカートの熱核ジェットでほんの少し浮いて滑る（足は接地して見える）。推力に上限があるので曲がると外へ流れ、
// 加速で前に、曲がるときは内側へ少し傾く。中腰で足を開いた構え。水の上も走れる。
// 武器: ジャイアント・バズ（右手。手のひらの所を軸に狙う向きへ回す）、ヒート・サーベル（背中→左手、赤く熱する）、
// 胸の拡散ビーム砲（目くらまし: 画面が白くなる）。モノアイは左右に動いて探し、見つけると相手を追う。
// 3 機（ガイア・マッシュ・オルテガ）は DomSquad がまとめて動かし、ときどきジェットストリームアタック（縦一列の突撃）。
// モデルは tools/bbmodel_city.py で変換した assets/dom.json。肩アーマー（rightarm/leftarm）は X 軸だけ回し、二の腕（4/14）は自由。
import { msRay, msNear } from './mshit.js';
import { finPick } from './fins.js';
import * as THREE from 'three';
import { waterAt, heightAt } from './world.js';
import { findPath } from './police.js';
import { clamp } from './noise.js';
import { msFog } from './materials.js';

const V = THREE.Vector3;
const HEIGHT = 18.6, TOP = 282, FOOT = -2; // 頭のてっぺんと足の裏（Blockbench の単位）
const HOVER = 0.15; // ほんの少し浮くだけ（足は接地して見える）
const ANKLE = 28;  // 足首から足の裏まで（Blockbench の単位）
const HP = 5200;
const JUMP_MAX = 50, GRAV = 22; // 跳びこえる建物の高さの上限（m）と落ちる速さ
const SHELL_V = 125, SHELL_G = 5;
const NAMES = ['ガイア', 'マッシュ', 'オルテガ'];
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// _tg: ねらう所（ほかの計算で使う _h と分ける。同じ入れ物だと撃つ瞬間に砲口の位置で上書きされていた）
const _tg = new V(), _m = new V(), FLAME = [2.4, 3.6, 6];
const _v = new V(), _w = new V(), _h = new V(), _d = new V(), _o = new V(), _up = new V(0, 1, 0), _Y = new V(0, 1, 0);
const _q = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _m4 = new THREE.Matrix4();

let asset = null;
function loadAsset() {
  if (asset) return asset;
  const base = new URL('./assets/', import.meta.url);
  const tl = new THREE.TextureLoader();
  const tex = (n) => new Promise((ok, ng) => tl.load(new URL(n, base).href, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = true; ok(t); }, undefined, ng));
  asset = Promise.all([fetch(new URL('dom.json?v=2', base)).then((r) => r.json()), tex('dom.png'), tex('dom_emit.png')]);
  return asset;
}

export { loadAsset as loadDomAsset };

export function buildDom([data, map, emit]) {
  const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: emit, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide });
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.45, 1.5), toneMapped: false, side: THREE.DoubleSide });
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
    const m = new THREE.Mesh(geo, gd.glow ? eyeMat : mat); m.castShadow = !gd.glow; m.receiveShadow = !gd.glow;
    bones[gd.b].add(m);
  }
  const by = {}; bones.forEach((g) => { by[g.name] = g; });
  const s = HEIGHT / (TOP - FOOT);
  const root = new THREE.Group();
  model.scale.setScalar(s); model.position.y = -FOOT * s;
  model.rotation.y = Math.PI; // モデルは -Z が前
  root.add(model);
  // 手に持つヒート・サーベル（メートル単位。柄から +y へ刃。背中の細い棒の代わりに出す）
  const hold = new THREE.Group(); hold.position.set(-6, 4, 0.2); hold.scale.setScalar(1 / s); hold.visible = false; by['16'].add(hold);
  const hiltMat = new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.6, metalness: 0.5 });
  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.6, 8).translate(0, 0.1, 0), hiltMat);
  const bladeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.8, 0.2), toneMapped: false });
  const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.34, 8.6, 6).translate(0, 5.2, 0), bladeMat); blade.scale.z = 0.45;
  const haloMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.35, 0.06), toneMapped: false, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.75, 9.2, 8).translate(0, 5.3, 0), haloMat);
  hilt.castShadow = true;
  hold.add(hilt, blade, halo);
  msFog(root); // 3km 先まで見える
  return { root, model, bones: by, mat, eyeMat, hold, bladeMat, haloMat, hiltMat, s, eye0: by.eye.position.x };
}

// ---------------------------------------------------------------- 1 機
// 胸の拡散ビーム砲の光（見た目だけ）
export function scatterFx(GM, p, yaw) {
  const fx = GM.effects, s = Math.sin(yaw), c = Math.cos(yaw);
  for (let k = 0; k < 70; k++) {
    const a = (Math.random() - 0.5) * 1.3, e = (Math.random() - 0.4) * 0.7, sp = 30 + Math.random() * 60;
    fx.glow.emit(p.x, p.y, p.z, Math.sin(yaw + a) * sp, e * sp * 0.5, Math.cos(yaw + a) * sp, 0.25 + Math.random() * 0.3, 2.4, 0.8, 5, 2.2, 4.5, 1, 1.6, 0);
  }
  for (let k = 0; k < 6; k++) fx.glow.emit(p.x + s * 2, p.y, p.z + c * 2, 0, 0, 0, 0.35, 9 + k * 3, 2, 6, 4, 6, 1, 1, 0);
  GM.audio.beam(p); GM.audio.beam(p);
}
// 前にいる自分の画面を白くする
export function dazzle(GM, p, yaw) {
  const f = GM.focusPos(), dx = f.x - p.x, dz = f.z - p.z, d = Math.hypot(dx, dz) || 1;
  if (d < 100 && (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d > 0.55 && GM.lineClear(p.x, p.y, p.z, f.x, f.y + 2, f.z)) GM.ui.flash(clamp(1.25 - d / 100, 0.45, 1));
}
export class Dom {
  constructor(GM, squad, idx, x, z, yaw) {
    this.GM = GM; this.squad = squad; this.idx = idx; this.name = NAMES[idx];
    this.isMech = true; this.isDom = true; this.pilot = false; this.empty = false; this.leave = false;
    this.ready = false; this.dead = false; this.gone = false; this.state = 'hover';
    this.pos = new V(x, this.floorAt(x, z) + HOVER, z); this.vel = new V(); this.vy = 0; this.yaw = yaw; this.face = yaw;
    this.hp = HP; this.maxHp = HP;
    this.want = new V(); this.amax = 24; this.aimAt = null; this.acc = new V();
    this.t = Math.random() * 10; this.sp = {}; this.sv = {};
    this.lean = 0; this.roll = 0; this.aimK = 0; this.recoil = 0; this.flinch = 0; this.boot = 1.5; this.eyeX = 0;
    this.saber = false; this.drawT = -1; this.heat = 0; this.sweep = null; this.bd = new V(-0.15, 0.55, -0.82).normalize();
    this.la = { lp: 0.3, ly: 0, lz: 1.25, el: -Math.PI / 2 };
    this.fireT = 3 + idx * 1.5; this.seeT = Math.random() * 0.3; this.sees = false; this.pathT = 0; this.path = null; this.pi = 0; this.direct = true;
    this.bumpT = 0; this.bsT = 0; this.fallT = 0; this.onWater = false;
    loadAsset().then((a) => {
      if (this.gone) return;
      this.m = buildDom(a);
      GM.scene.add(this.m.root);
      this.ready = true;
      if (GM.seen) GM.seen('dom'); // 図鑑
      this.place();
    });
  }
  // 足もとの高さ（地形・低い屋根・水面）
  floorAt(x, z) {
    let h = this.GM.mechFloor(x, z);
    const w = waterAt(x, z);
    this.onWater = !!(w && w.level >= h - 0.01);
    if (w && w.level > h) h = w.level;
    return h;
  }
  // 撃たれた位置: 下はスカートで太い柱、上は胴
  rayHit(o, d, best) { return msRay(this, o, d, best); } // 見た目どおり（mshit.js）
  near(p, pad = 0) { return msNear(this, p, pad); } // 見た目どおり（mshit.js）
  hurt(dmg, byPlayer, at) {
    if (this.dead || !this.ready || this.gone) return;
    this.hp -= dmg; this.flinch = Math.min(1, this.flinch + dmg / 1500);
    const E = this.GM.effects;
    if (at) for (let k = 0; k < 12; k++) E.glow.emit(at.x, at.y, at.z, (Math.random() - 0.5) * 12, Math.random() * 7, (Math.random() - 0.5) * 12, 0.3 + Math.random() * 0.3, 0.12, 0.04, 6, 3.6, 1.4, 1, 1.5, -9.8);
    if (this.hp <= 0) {
      this.dead = true; this.state = 'fall'; this.fallT = 0; this.sweep = null;
      this.squad.onDown(this, byPlayer);
    }
  }
  spr(key, target, k, c, dt) {
    const v = (this.sv[key] || 0) + ((target - (this.sp[key] ?? target)) * k - (this.sv[key] || 0) * c) * dt;
    this.sv[key] = v; this.sp[key] = (this.sp[key] ?? target) + v * dt;
    return this.sp[key];
  }
  // 目標の地点へ（まっすぐ行けなければ道をさがす）。near の内側では減速して止まる
  seek(tx, tz, sp, dt, stop = 0) {
    this.pathT -= dt;
    if (this.pathT <= 0) {
      this.pathT = 0.6;
      // 低い建物（JUMP_MAX まで）は回りこまずにまっすぐ行く（前に来たら跳びこえる）
      this.direct = this.GM.lineClear(this.pos.x, this.pos.y + 5, this.pos.z, tx, this.pos.y + 5, tz) ||
        this.GM.lineClear(this.pos.x, this.pos.y + JUMP_MAX - 2, this.pos.z, tx, this.pos.y + JUMP_MAX - 2, tz);
      if (!this.direct) {
        const old = this.pathTo;
        if (!this.path || !old || Math.hypot(old.x - tx, old.z - tz) > 30 || (this.pathAge = (this.pathAge || 0) + 0.6) > 2.4) {
          this.path = findPath(this.pos.x, this.pos.z, tx, tz, 2500); this.pi = 0; this.pathTo = { x: tx, z: tz }; this.pathAge = 0;
        }
      }
    }
    let gx = tx, gz = tz;
    if (!this.direct && this.path && this.path.length) {
      while (this.pi < this.path.length - 1 && Math.hypot(this.path[this.pi].x - this.pos.x, this.path[this.pi].z - this.pos.z) < 12) this.pi++;
      gx = this.path[this.pi].x; gz = this.path[this.pi].z;
    }
    const dx = gx - this.pos.x, dz = gz - this.pos.z, d = Math.hypot(dx, dz) || 1;
    const dd = Math.hypot(tx - this.pos.x, tz - this.pos.z);
    const v = stop > 0 ? Math.min(sp, Math.max(0, (dd - stop * 0.3) * 1.3)) : sp;
    this.want.set(dx / d * v, 0, dz / d * v);
  }
  // ---- 武器
  drawSaber(on) {
    if (on === this.saber || this.dead) return;
    this.saber = on;
    if (on) { this.drawT = 0; this.GM.audio.servo(this.pos, 1.2); }
    else if (this.m) { this.m.hold.visible = false; this.m.bones.bone14.visible = true; this.heat = 0; this.drawT = -1; }
  }
  startSweep() {
    if (this.sweep || !this.saber || this.dead) return;
    this.sweep = { t: 0, hit: false };
    this.GM.audio.saber(this.pos); this.GM.audio.boost(this.pos, 0.5);
  }
  fireBazooka(target, tv) {
    const GM = this.GM, B = this.m.bones, fq = finPick(GM, this, 14, 350, 0.35); if (fq) { target = fq.pos; tv = fq.vel; } // ν のファンネルもねらう
    B.bone13.getWorldPosition(_h);
    // 動いている相手は飛ぶ時間ぶん先をねらう（2 回くり返して合わせる）＋重力で落ちる分だけ上へ
    let tof = _h.distanceTo(target) / SHELL_V;
    for (let k = 0; k < 2; k++) { _m.set(target.x + tv.x * tof, target.y, target.z + tv.z * tof); tof = _h.distanceTo(_m) / SHELL_V; }
    _d.set(_m.x - _h.x, _m.y + 0.5 * SHELL_G * tof * tof - _h.y, _m.z - _h.z).normalize();
    this.shoot(_h, _d, SHELL_V, { g: SHELL_G, dmg: 1100, byPlayer: false });
  }
  // バズーカの弾と、前後の噴射（人が乗るドム domride.js と共通）
  shoot(_h, _d, v, o) {
    const GM = this.GM, B = this.m.bones, fx = GM.effects;
    GM.police.addShell(_h.clone(), _d.clone().multiplyScalar(v), { from: this, r: 9, rocket: true, snd: 'cannon', ...o });
    for (let k = 0; k < 18; k++) fx.glow.emit(_h.x, _h.y, _h.z, _d.x * (8 + Math.random() * 14) + (Math.random() - 0.5) * 4, _d.y * 10 + (Math.random() - 0.5) * 4, _d.z * (8 + Math.random() * 14) + (Math.random() - 0.5) * 4, 0.1 + Math.random() * 0.12, 2.2, 0.5, 6, 3, 1, 1, 2, 0);
    for (let k = 0; k < 14; k++) fx.smoke.emit(_h.x, _h.y, _h.z, _d.x * (3 + Math.random() * 7) + (Math.random() - 0.5) * 3, _d.y * 4 + Math.random() * 1.5, _d.z * (3 + Math.random() * 7) + (Math.random() - 0.5) * 3, 1.5 + Math.random() * 1.5, 1.5, 6, 0.42, 0.4, 0.38, 0.55, 0.85, 0.2);
    // うしろの噴射（バズーカの後ろ）
    B.bazooka.localToWorld(_w.set(0, 8, 125));
    for (let k = 0; k < 16; k++) fx.smoke.emit(_w.x, _w.y, _w.z, -_d.x * (6 + Math.random() * 10) + (Math.random() - 0.5) * 4, -_d.y * 5 + Math.random() * 2, -_d.z * (6 + Math.random() * 10) + (Math.random() - 0.5) * 4, 1.2 + Math.random(), 1.8, 7, 0.6, 0.58, 0.55, 0.5, 0.86, 0);
    for (let k = 0; k < 8; k++) fx.glow.emit(_w.x, _w.y, _w.z, -_d.x * 14 + (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 4, -_d.z * 14 + (Math.random() - 0.5) * 5, 0.15, 2.6, 0.6, 6, 2.8, 0.9, 1, 2, 0);
    GM.audio.cannon(_h);
    this.recoil = 1; this.kickT = 0.4;
  }
  // 胸の拡散ビーム砲: 前に向けて光をまき散らす。見た人は目がくらむ
  chestPos(o) { this.m.bones.door.localToWorld(o.set(0, 10, -6)); return o; }
  flashBeam() { const p = this.chestPos(_h); scatterFx(this.GM, p, this.yaw); dazzle(this.GM, p, this.yaw); }
  // サーベルが当たったか（左側を横に払う）
  sweepHit() {
    const GM = this.GM, P = GM.P;
    if (P.dead || GM.playerDown()) return;
    const fp = GM.focusPos();
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const rx = fp.x - this.pos.x, rz = fp.z - this.pos.z;
    const f = rx * s + rz * c, l = rx * c - rz * s; // 前・左
    const ty = (P.mech ? fp.y + 8 : fp.y + 1) - this.pos.y;
    if (Math.abs(f) > 8 || l < -2.5 || l > 14 || ty < -3 || ty > 17) return;
    const fx = GM.effects;
    _h.set(fp.x, fp.y + (P.mech ? 8 : 1), fp.z);
    for (let k = 0; k < 50; k++) fx.glow.emit(_h.x, _h.y, _h.z, (Math.random() - 0.5) * 24, Math.random() * 12, (Math.random() - 0.5) * 24, 0.3 + Math.random() * 0.4, 1.6, 0.3, 6, 2.2, 0.6, 1, 1.4, -9);
    GM.audio.explosion(_h); GM.camShake(1.2);
    const lx = c, lz = -s;
    if (P.mech) P.mech.hurt(1800, false, _h);
    else if (P.car) { GM.hurtCar(P.car, 1400, false); P.car.body.v.x += lx * 10; P.car.body.v.z += lz * 10; }
    else { GM.knockPlayer(new V(lx, 0, lz), 9, 2.2); GM.damagePlayer(55, { from: this.pos }); }
  }

  update(dt) {
    if (!this.ready) return;
    const GM = this.GM, B = this.m.bones, pos = this.pos, vel = this.vel;
    this.t += dt; this.bumpT -= dt;
    const fx = GM.effects;
    if (this.state === 'fall') { this.updateFall(dt); return; }
    // ---- プレイヤーの弾（ビーム・砲弾）をよける
    this.watchShells(dt);
    const dg = this.dodge;
    // ---- 推力（上限つき = すべる）。よけるときは横へ強くふかす
    const wx = dg ? dg.x * 58 + this.want.x * 0.25 : this.want.x, wz = dg ? dg.z * 58 + this.want.z * 0.25 : this.want.z;
    const amax = dg ? 125 : this.amax;
    let ax = (wx - vel.x) * (dg ? 6 : 2.4), az = (wz - vel.z) * (dg ? 6 : 2.4);
    const am = Math.hypot(ax, az); if (am > amax) { ax *= amax / am; az *= amax / am; }
    vel.x += ax * dt; vel.z += az * dt;
    this.acc.set(ax, 0, az);
    this.move(dt);
    // ---- 向き
    const yt = this.yaw + clamp(wrapA(this.face - this.yaw), -1.3, 1.3);
    this.yaw = wrapA(this.spr('yaw', yt, 10, 5.5, dt)); this.sp.yaw = this.yaw;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const aF = ax * s + az * c, aR = -ax * c + az * s, vF = vel.x * s + vel.z * c;
    const spd = Math.hypot(vel.x, vel.z);
    // 速さ・加速による傾きは控えめ
    this.lean = this.spr('lean', clamp(aF * 0.004 + vF * 0.0012, -0.08, 0.1) - this.recoil * 0.04 + (this.sweep ? 0.06 : 0), 30, 8, dt);
    this.roll = this.spr('roll', clamp(aR * 0.004, -0.1, 0.1), 30, 8, dt);
    this.m.root.updateMatrixWorld(true);
    this.hoverFx(dt, aF, aR, spd, this.vy > 0);
    // ---- 車を跳ねとばす・歩いている人をはねる
    if (spd > 6) for (const car of GM.allCars()) {
      if (car.exploded || Math.abs(car.body.pos.y - pos.y) > 4) continue;
      const rx = car.body.pos.x - pos.x, rz = car.body.pos.z - pos.z, dd = rx * rx + rz * rz;
      if (dd < 4.6 * 4.6) { const r = Math.sqrt(dd) || 1; GM.hurtCar(car, dt * (300 + spd * 40), false); car.body.v.x += (rx / r * 8 + vel.x * 0.3) * dt * 4; car.body.v.z += (rz / r * 8 + vel.z * 0.3) * dt * 4; car.body.v.y += dt * 6; }
    }
    const P = GM.P;
    if (spd > 12 && !P.car && !P.mech && !P.dead && !GM.playerDown()) {
      const rx = P.pos.x - pos.x, rz = P.pos.z - pos.z;
      if (rx * rx + rz * rz < 3.8 * 3.8 && Math.abs(P.pos.y - pos.y) < 5) { const r = Math.hypot(rx, rz) || 1; GM.knockPlayer(new V(rx / r + vel.x / spd, 0, rz / r + vel.z / spd).normalize(), 9, 2); GM.damagePlayer(30, { from: pos }); }
    }
    // ---- サーベル: 抜く → 熱する
    if (this.drawT >= 0) {
      this.drawT += dt;
      if (this.drawT > 0.3 && !this.m.hold.visible) { this.m.hold.visible = true; B.bone14.visible = false; }
      if (this.drawT > 0.55) this.drawT = -1;
    }
    this.heat = this.saber && this.m.hold.visible ? Math.min(1, this.heat + dt * 1.4) : 0;
    if (this.sweep) {
      const S = this.sweep; S.t += dt / 0.42;
      if (S.t >= 0.46 && !S.hit) { S.hit = true; this.sweepHit(); }
      if (S.t >= 1) this.sweep = null;
    }
    this.recoil = Math.max(0, this.recoil - dt * 2.2);
    this.flinch = Math.max(0, this.flinch - dt * 2.5);
    this.boot = Math.max(0, this.boot - dt * 0.8);
    this.pose(dt);
    this.placeGrounded();
    this.aimWeapons(dt);
    // 刃のあと
    if (this.sweep && this.m.hold.visible) for (let j = 0; j < 4; j++) {
      this.m.hold.localToWorld(_v.set(0, 2.5 + j * 2.1, 0));
      fx.glow.emit(_v.x, _v.y, _v.z, 0, 0, 0, 0.22, 1.8, 0.4, 5, 1.4, 0.3, 1, 1, 0);
    }
  }
  // 足のジェット・砂ぼこり・水しぶき
  hoverFx(dt, aF, aR, spd, rise) {
    const B = this.m.bones, fx = this.GM.effects, GM = this.GM, pos = this.pos, vel = this.vel;
    const k = clamp(spd / 40, 0, 1);
    const air = pos.y > this.fl + 2; // 跳んでいる: 足のジェットを強く
    const g = 0.45 + k * 0.8 + clamp(aF / 30, 0, 0.6) + (air ? (rise ? 1.6 : 0.7) : 0);
    for (const n of ['13', '3']) this.flame(B[n], 0, -20, 6, 0, -1, 0.55, g, 0.55);
    if (aF > 12 || spd > 35) for (const sx of [14, -14]) this.flame(B.body, sx, -6, 56, 0, -0.2, 1, 1, 0.9);
    if (!air && Math.random() < 0.35 + k * 0.6) {
      const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 2, out = 3 + spd * 0.15;
      const ex = pos.x + Math.cos(a) * r, ez = pos.z + Math.sin(a) * r;
      if (this.onWater) fx.smoke.emit(ex, this.fl + 0.2, ez, Math.cos(a) * out - vel.x * 0.15, 2 + Math.random() * 4 + k * 3, Math.sin(a) * out - vel.z * 0.15, 0.9 + Math.random() * 0.6, 1.4, 5, 0.86, 0.9, 0.94, 0.55, 0.9, 6);
      else fx.smoke.emit(ex, this.fl + 0.3, ez, Math.cos(a) * out - vel.x * 0.2, 0.4 + Math.random() * 1.2, Math.sin(a) * out - vel.z * 0.2, 1.2 + Math.random() * 1.4, 1.8, 7 + k * 4, 0.56, 0.53, 0.49, 0.5, 0.88, 0);
    }
    this.bsT -= dt;
    if (this.bsT <= 0 && (aF > 14 || Math.abs(aR) > 16)) { this.bsT = 1.2; GM.audio.boost(pos, 1.1); }
  }
  // プレイヤーの弾が当たりそうなら、気づいてから少しおいて横へ跳ぶ（通り道から 7.5m 以上はなれるまで）。
  // 当たるのは体（半径 3.6m）と爆発（体から 2m）なので、通り道の横 7m 以内に来る弾をよける。
  // 気づく速さは機体ごと（ガイア 0.12 秒・マッシュ 0.16 秒・オルテガ 0.2 秒）。5 発に 1 発は気づかない。サーベルを振っている間はよけない。
  // ビーム（秒速 200m）なら、気づいた弾は 100m より遠くからだとよけきり、60m より近いと間に合わない
  watchShells(dt) {
    const GM = this.GM, S = GM.police.shells;
    if (this.dodge) { this.dodge.t -= dt; if (this.dodge.t <= 0) this.dodge = null; }
    if (this.dodge || this.sweep || !S.length) return;
    const seen = this.seenShells || (this.seenShells = new WeakMap());
    const cy = this.pos.y + 8;
    let best = null;
    for (const s of S) {
      if (!(s.byPlayer || s.ghost) || s.meteor) continue; // ghost: オンラインでほかの人が撃った弾（ドムを動かすホストには参加者の弾だけが届く）
      // 自分も動いているので、自分から見た弾の速さで考える（先読みして撃たれた弾にも気づく）
      const vx = s.vel.x - this.vel.x, vy = s.vel.y, vz = s.vel.z - this.vel.z, v2 = vx * vx + vy * vy + vz * vz;
      if (v2 < 100) continue;
      const rx = this.pos.x - s.pos.x, ry = cy - s.pos.y, rz = this.pos.z - s.pos.z;
      const tc = (rx * vx + ry * vy + rz * vz) / v2; // いちばん近づくまでの時間
      if (tc < 0 || tc > 1.6) continue;
      const qx = s.pos.x + vx * tc - this.pos.x, qz = s.pos.z + vz * tc - this.pos.z, qy = s.pos.y + vy * tc - cy;
      const miss = Math.hypot(qx, qz);
      if (miss > 7 || Math.abs(qy) > 13) continue;
      // 気づいた時刻をおぼえて、反応の時間がたったら跳ぶ
      // 5 発に 1 発は気づかない（遠くからでもたまには当たる）
      let t0 = seen.get(s); if (t0 === undefined) { t0 = Math.random() < 0.2 ? Infinity : this.t; seen.set(s, t0); }
      if (this.t - t0 < 0.12 + this.idx * 0.04) continue;
      if (!best || tc < best.tc) best = { s, tc, qx, qz, vx, vz };
    }
    if (!best) return;
    // 弾の進む向きに直角な横。いまいる側へ（真ん中なら、壁がない方か、たまたまの方）
    const hl = Math.hypot(best.vx, best.vz) || 1;
    let px = -best.vz / hl, pz = best.vx / hl;
    if (hl < 1) { px = 1; pz = 0; }
    let side = -(best.qx * px + best.qz * pz);
    const can = (sg) => this.floorAt(this.pos.x + px * sg * 9, this.pos.z + pz * sg * 9) < this.pos.y + 2.5;
    // 真ん中に来る: 今の動きのまま横へ加速する（先読みの狙いを追いこす）。止まっていれば壁のない方か、たまたまの方
    const vs = this.vel.x * px + this.vel.z * pz;
    if (Math.abs(side) < 1.5) side = Math.abs(vs) > 4 && can(Math.sign(vs)) ? vs : can(1) && can(-1) ? (Math.random() < 0.5 ? 1 : -1) : can(1) ? 1 : -1;
    let sg = side > 0 ? 1 : -1;
    if (!can(sg) && can(-sg)) sg = -sg;
    this.dodge = { x: px * sg, z: pz * sg, t: 0.5 };
    this.GM.audio.boost(this.pos, 1.3);
    this.bsT = 1.2;
  }
  // 位置を進める（建物: 体より 2.5m 以上高い所へは入れない。壁にそってすべる・はね返る）
  move(dt) {
    const GM = this.GM, pos = this.pos, vel = this.vel;
    // ジャンプ: 前（速さに合わせて 30m 先まで）に登れない高さ（建物・壁など）があり、JUMP_MAX までなら、屋根より 5m 上まで跳ぶ
    this.jumpT = Math.max(0, (this.jumpT || 0) - dt);
    const hs = Math.hypot(vel.x, vel.z), onGround = pos.y < (this.fl ?? pos.y) + 1.5;
    if (onGround && hs > 4 && this.jumpT <= 0 && this.state !== 'fall') {
      const ux = vel.x / hs, uz = vel.z / hs, reach = Math.min(30, 8 + hs * 0.7);
      let top = -Infinity, near = Infinity;
      for (let d = 3; d <= reach; d += 3) {
        const h = this.floorAt(pos.x + ux * d, pos.z + uz * d);
        if (h > pos.y + 2.5) { top = Math.max(top, h); near = Math.min(near, d); }
      }
      // 壁まで、上りきる前に着かない距離になったら跳ぶ
      if (top > -Infinity && top - pos.y < JUMP_MAX) {
        const H = top - pos.y + 5, vy = Math.sqrt(2 * GRAV * H), tUp = vy / GRAV;
        if (near <= hs * tUp * 0.6 + 6) { this.vy = vy; this.jumpT = 0.6; GM.audio.boost(pos, 1.6); this.bsT = 1.2; }
      }
    }
    const nx = pos.x + vel.x * dt, nz = pos.z + vel.z * dt;
    const can = (x, z) => this.floorAt(x, z) < pos.y + 2.5;
    if (can(nx, nz)) { pos.x = nx; pos.z = nz; }
    else if (this.vy > 0 && pos.y > (this.fl ?? pos.y) + 0.5) {
      // 跳んで上っている途中: 壁の前で、上に出るまで待つ（はね返らない）
      if (can(nx, pos.z)) pos.x = nx; else if (can(pos.x, nz)) pos.z = nz;
    } else {
      const sp = Math.hypot(vel.x, vel.z);
      if (can(nx, pos.z)) { pos.x = nx; vel.z *= -0.25; }
      else if (can(pos.x, nz)) { pos.z = nz; vel.x *= -0.25; }
      else { vel.x *= -0.35; vel.z *= -0.35; }
      if (sp > 15 && this.bumpT <= 0) { this.bumpT = 0.6; GM.audio.crash(Math.min(1.2, sp / 40), pos); this.kickRoll = (Math.random() - 0.5) * 3; this.sv.roll = (this.sv.roll || 0) + this.kickRoll; }
    }
    // 高さ: 地面の 0.9m 上にばねで浮く。段差から飛び出したら落ちる
    const fl = this.floorAt(pos.x, pos.z); this.fl = fl;
    const ty = fl + HOVER;
    if (pos.y > ty + 1.5 || this.jumpT > 0) this.vy -= GRAV * dt;
    else this.vy += ((ty - pos.y) * 55 - this.vy * 11) * dt;
    pos.y += this.vy * dt;
    if (pos.y < fl + 0.25) {
      if (this.GM.wreck) this.GM.wreck.stomp({ x: pos.x, y: fl, z: pos.z }, -this.vy, 1.3);
      if (this.vy < -10) { this.GM.audio.msStep(pos, 1.2); const fp = this.GM.focusPos(); if (Math.hypot(fp.x - pos.x, fp.z - pos.z) < 120) this.GM.camShake(0.5); }
      pos.y = fl + 0.25; this.vy = Math.max(0, this.vy);
    }
  }
  flame(bone, lx, ly, lz, dx, dy, dz, g, w = 1) { // スラスターの炎（flames.js）
    const F = this.GM.flames; if (!F || !(g > 0.05)) return;
    bone.localToWorld(_v.set(lx, ly, lz)); bone.localToWorld(_w.set(lx + dx, ly + dy, lz + dz)).sub(_v).normalize(); F.add(_v, _w, g, w, FLAME, lx + ly);
  }
  jet(bone, lx, ly, lz, dx, dy, dz, n = 2, big = 1) {
    const fx = this.GM.effects;
    bone.localToWorld(_v.set(lx, ly, lz));
    bone.localToWorld(_w.set(lx + dx, ly + dy, lz + dz)).sub(_v).normalize();
    for (let k = 0; k < n; k++) fx.glow.emit(_v.x, _v.y, _v.z, _w.x * 20 + (Math.random() - 0.5) * 3, _w.y * 20 + (Math.random() - 0.5) * 3, _w.z * 20 + (Math.random() - 0.5) * 3, 0.14 + Math.random() * 0.12, 2.2 * big, 0.5, 2.4, 3, 5.6, 1, 1, 0);
  }
  pose(dt) {
    const B = this.m.bones, fp = this.aimAt;
    // 足: 中腰で開く。胴は前に倒し、腰の装甲は戻す（足の向きは世界に対して決める）。足首は腰の真下で重心は前。
    // 速いほど少し深く、ブレーキでは足を前へ出して踏んばる
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const aF = this.acc.x * s + this.acc.z * c, spd = Math.hypot(this.vel.x, this.vel.z);
    const brake = clamp(-aF * 0.005, 0, 0.12);
    const tt = this.spr('hip', 0.75 + clamp(spd / 60, 0, 0.03) + brake + (this.sweep ? 0.1 : 0), 40, 9, dt);
    const ts = this.spr('shin', -0.6 - clamp(spd / 60, 0, 0.03) + brake * 0.6, 40, 9, dt);
    const beta = 0.22 + clamp(spd / 60, 0, 0.02) - brake * 0.4, SP = 0.35; // 足の開き（肩アーマーの幅くらい）
    B.leftleg.rotation.set(tt, 0, -SP, 'ZYX'); B['12'].rotation.set(ts - tt, 0, 0, 'ZYX'); B['13'].rotation.set(-ts, 0, SP, 'ZYX');
    B.rightleg.rotation.set(tt, 0, SP, 'ZYX'); B['2'].rotation.set(ts - tt, 0, 0, 'ZYX'); B['3'].rotation.set(-ts, 0, -SP, 'ZYX');
    // 胴と首は相手の方へ
    let rel = 0;
    if (fp) rel = wrapA(Math.atan2(fp.x - this.pos.x, fp.z - this.pos.z) - this.yaw);
    const a = this.aimK = this.aimK + ((fp ? 1 : 0) - this.aimK) * (1 - Math.exp(-3 * dt));
    const by = this.spr('by', clamp(rel, -0.6, 0.6) * a, 60, 11, dt);
    const hy = this.spr('hy', clamp(rel, -1.0, 1.0) * 0.8 * (fp ? 1 : 0), 90, 13, dt);
    B.body.rotation.set(-beta + this.flinch * 0.2, by, 0, 'ZYX');
    // 腰から下は胴の傾き・ひねりを打ち消す（胴 = Ry·Rx の逆 = Rx·Ry）
    B.waist.rotation.set(beta - this.flinch * 0.2, -by, 0, 'XYZ');
    B.head.rotation.set(0.08, hy - by, 0, 'ZYX');
    // モノアイ: 探すときは左右に、見つけたら相手の方へ
    const ex = fp ? -clamp(rel * 22, -9, 9) : Math.sin(this.t * 1.7) * 9;
    this.eyeX += (ex - this.eyeX) * (1 - Math.exp(-(fp ? 12 : 4) * dt));
    B.eye.position.x = this.m.eye0 + this.eyeX;
    const eb = 0.8 + 0.2 * Math.sin(this.t * 3) + this.boot * 0.8 + (this.sweep ? 0.6 : 0);
    this.m.eyeMat.color.setRGB(5 * eb, 0.45 * eb, 1.5 * eb);
    // 右腕（バズーカ）: 肩アーマーは X 軸だけ
    B.rightarm.rotation.set(0.3 + 0.35 * a + this.recoil * 0.15, 0, 0, 'XYZ');
    B['4'].rotation.set(0, 0, -1.25 + 0.05 * a - this.recoil * 0.1, 'YZX');
    B['5'].rotation.set(0, Math.PI / 2 - 0.25 * a + this.recoil * 0.3, 0, 'YZX'); // ホバー中の肘は 90 度
    // 左腕（サーベル）
    let T = { lp: 0.3, ly: 0, lz: 1.25, el: -Math.PI / 2 }, dir = null, st = 1 - Math.exp(-12 * dt);
    if (this.drawT >= 0) T = { lp: 0.3, ly: -0.5, lz: -1.0, el: -0.9 }; // 抜く: 腕を上げて背中の柄へ
    else if (this.sweep) {
      const psi = -1.1 + clamp(this.sweep.t, 0, 1) * 2.4; // 前 → 左 → 後ろ
      T = { lp: 0.3, ly: psi, lz: 0.3, el: -0.2 }; dir = _d.set(-Math.cos(psi), -0.08, Math.sin(psi)); st = 1;
    } else if (this.saber) { T = { lp: 0.45, ly: -0.4, lz: 1.15, el: -0.9 }; dir = _d.set(-0.15, 0.55, -0.82); } // 構え: 切っ先を前・上へ
    for (const key in T) this.la[key] += (T[key] - this.la[key]) * st;
    B.leftarm.rotation.set(this.la.lp, 0, 0, 'XYZ');
    B['14'].rotation.set(0, this.la.ly, this.la.lz, 'YZX');
    B['15'].rotation.set(0, this.la.el, 0, 'YZX');
    if (dir) { dir.normalize(); if (st >= 1) this.bd.copy(dir); else this.bd.lerp(dir, st).normalize(); }
    // サーベルの熱
    const ht = this.heat * (0.9 + 0.1 * Math.sin(this.t * 37));
    this.m.bladeMat.color.setRGB(0.55 + 4 * ht, 0.42 + 0.8 * ht, 0.12 + 0.12 * ht);
    this.m.haloMat.opacity = 0.45 * ht;
  }
  // バズーカとサーベルの向き（骨の行列ができてから。世界の向きを親の向きで割って子の向きにする）
  aimWeapons() {
    const B = this.m.bones;
    this.m.root.updateMatrixWorld(true);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    B.bazooka.getWorldPosition(_o);
    if (this.aimAt) _d.set(this.aimAt.x - _o.x, this.aimAt.y - _o.y, this.aimAt.z - _o.z).normalize();
    else _d.set(s, -0.25, c).normalize();
    // 体の前からはずれすぎない
    const fd = _d.x * s + _d.z * c;
    if (fd < 0.5) { _d.x += s * (0.5 - fd); _d.z += c * (0.5 - fd); _d.normalize(); }
    _d.y = clamp(_d.y, -0.6, 0.7); _d.normalize();
    const cd = this.cd || (this.cd = _d.clone());
    cd.lerp(_d, 1 - Math.exp(-10 / 60)).normalize();
    _m4.lookAt(_v.set(0, 0, 0), cd, _up); _qd.setFromRotationMatrix(_m4);
    B['6'].getWorldQuaternion(_q);
    B.bazooka.quaternion.copy(_q.invert().multiply(_qd));
    B.bazooka.updateMatrixWorld(true);
    if (this.m.hold.visible) {
      this.m.model.getWorldQuaternion(_q); _v.copy(this.bd).applyQuaternion(_q);
      _qd.setFromUnitVectors(_Y, _v);
      B['16'].getWorldQuaternion(_q);
      this.m.hold.quaternion.copy(_q.invert().multiply(_qd));
      this.m.hold.updateMatrixWorld(true);
    }
  }
  updateFall(dt) {
    const GM = this.GM, pos = this.pos, vel = this.vel;
    this.fallT += dt;
    // 勢いのまま滑って、前にのめって倒れる
    const f = Math.exp(-(this.fallT > 1.2 ? 1.6 : 0.5) * dt); vel.x *= f; vel.z *= f;
    this.want.set(0, 0, 0);
    this.move(dt);
    this.lean += (Math.min(1.45, this.fallT * 0.9) - this.lean) * (1 - Math.exp(-3 * dt));
    this.roll += ((this.idx - 1) * 0.25 - this.roll) * (1 - Math.exp(-2 * dt));
    const fx = GM.effects, spd = Math.hypot(vel.x, vel.z);
    if (this.fallT > 1.1 && spd > 3) for (let k = 0; k < 3; k++) fx.glow.emit(pos.x + (Math.random() - 0.5) * 6, this.fl + 0.3, pos.z + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8 - vel.x * 0.3, Math.random() * 5, (Math.random() - 0.5) * 8 - vel.z * 0.3, 0.3, 0.5, 0.1, 6, 3, 1, 1, 1.2, -9);
    if (Math.random() < dt * 3) this.jet(this.m.bones.body, (Math.random() - 0.5) * 50, 40 + Math.random() * 40, (Math.random() - 0.5) * 30, 0, 1, 0, 4, 0.6);
    if (Math.random() < dt * 2.2) { _h.set(pos.x + (Math.random() - 0.5) * 6, pos.y + 3 + Math.random() * 9, pos.z + (Math.random() - 0.5) * 6); fx.explode(_h, _w.set(0, 0, 0)); GM.audio.explosion(_h); }
    if (this.fallT > 1.3 && !this.thud) { this.thud = true; GM.audio.msStep(pos, 1.8); GM.camShake(0.8); }
    if (this.fallT > 2.4 && !this.boomed) {
      this.boomed = true;
      _h.set(pos.x + Math.sin(this.yaw) * 8, pos.y + 2, pos.z + Math.cos(this.yaw) * 8);
      GM.boom(_h.clone(), 13, false); GM.camShake(1.3);
    }
    this.m.eyeMat.color.setRGB(Math.max(0, 1 - this.fallT), 0.05, 0.1);
    this.m.hold.visible = false;
    this.drop = this.drop || 0;
    this.place();
    if (this.fallT > 10) this.gone = true;
  }
  // 足の裏を地面に合わせて置く（足首の位置を測る。段差から飛んでいるときは体の下 0.15m）
  placeGrounded() {
    const m = this.m;
    m.root.position.copy(this.pos); m.root.rotation.set(this.lean, this.yaw, this.roll, 'YXZ');
    m.root.updateMatrixWorld(true);
    let sole = Infinity;
    for (const n of ['13', '3']) { m.bones[n].getWorldPosition(_v); sole = Math.min(sole, _v.y - ANKLE * m.s); }
    const want = Math.max(this.fl, this.pos.y - HOVER) + 0.03;
    this.drop = sole - want;
    m.root.position.y = this.pos.y - this.drop;
  }
  place() {
    const m = this.m; if (!m) return;
    m.root.position.set(this.pos.x, this.pos.y - (this.drop || 0), this.pos.z);
    m.root.rotation.set(this.lean, this.yaw, this.roll, 'YXZ');
  }
  dispose() {
    this.gone = true;
    if (this.m) {
      this.GM.scene.remove(this.m.root);
      this.m.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
      for (const k of ['mat', 'eyeMat', 'bladeMat', 'haloMat', 'hiltMat']) this.m[k].dispose();
    }
  }
}

// ---------------------------------------------------------------- 3 機の連携
export class DomSquad {
  // spawns: 縦一列の 3 か所 { x, z, yaw }
  constructor(GM, police, spawns) {
    this.GM = GM; this.police = police;
    this.doms = spawns.map((p, i) => {
      // 建物の中なら先頭と同じ所に（重なりは police の押しあいで離れる）
      const ok = GM.mechFloor(p.x, p.z) - heightAt(p.x, p.z) < 1;
      const q = ok ? p : { x: spawns[0].x + (i - 1) * 3, z: spawns[0].z + (i - 1) * 3, yaw: p.yaw };
      return new Dom(GM, this, i, q.x, q.z, q.yaw);
    });
    for (const d of this.doms) police.mechs.push(d);
    this.phase = 'arrive'; this.pt = 0; this.jsaT = 3; this.gap = 0; this.trail = []; this.leaving = false; this.leaveT = 0; this.jsaN = 0; this.over = false;
  }
  get live() { return this.doms.filter((d) => !d.dead && !d.gone); }
  leave() { this.leaving = true; this.leaveT = 0; }
  onDown(d, byPlayer) {
    const GM = this.GM, L = this.live.filter((o) => o !== d);
    if (byPlayer) GM.reward(20000, `${d.name}のドムをたおした！`);
    if (!L.length) {
      GM.ui.big('黒い三連星 撃破', 'ジェットストリームアタックを破った！', 'zeon', 4.5);
      if (byPlayer) GM.reward(30000, '黒い三連星をたおした！');
      this.police.addHeat(20);
    } else GM.ui.big(`${d.name} 撃破`, `${L[0].name}「${d.name}！」`, 'zeon', 2.6);
    for (const o of L) o.drawSaber(false);
    if (this.phase === 'charge' || this.phase === 'form') this.endCharge();
  }
  // 足あと（先頭の通った所）にそって s m うしろの点
  trailPoint(s, out) {
    const T = this.trail;
    let acc = 0;
    for (let i = T.length - 1; i > 0; i--) {
      const a = T[i], b = T[i - 1], l = Math.hypot(a.x - b.x, a.z - b.z);
      if (acc + l >= s) { const f = (s - acc) / (l || 1); out.x = a.x + (b.x - a.x) * f; out.z = a.z + (b.z - a.z) * f; return out; }
      acc += l;
    }
    const e = T[0] || { x: 0, z: 0 }; out.x = e.x; out.z = e.z; return out;
  }
  pushTrail(lead) {
    const T = this.trail, e = T[T.length - 1];
    if (!e || Math.hypot(e.x - lead.pos.x, e.z - lead.pos.z) > 2) { T.push({ x: lead.pos.x, z: lead.pos.z }); if (T.length > 150) T.shift(); }
  }
  // 突撃の向き: プレイヤーから外へ、建物にさえぎられない線（長いほどよい・先頭に近いほどよい）
  pickLine(fp, lead) {
    const GM = this.GM, base = Math.atan2(lead.pos.z - fp.z, lead.pos.x - fp.x), fy = lead.floorAt(fp.x, fp.z) + 5;
    let best = null;
    for (let k = 0; k < 16; k++) {
      const a = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
      for (const len of [170, 135, 105]) {
        const ex = fp.x + Math.cos(a) * len, ez = fp.z + Math.sin(a) * len, ey = lead.floorAt(ex, ez);
        if (Math.abs(ey + 5 - fy) > 18) continue;
        if (!GM.lineClear(fp.x, fy, fp.z, ex, ey + 5, ez)) continue;
        if (!best || len > best.len) best = { ux: Math.cos(a), uz: Math.sin(a), len };
        break;
      }
      if (best && best.len >= 135) break;
    }
    return best;
  }
  endCharge() { this.phase = 'circle'; this.jsaT = 13 + Math.random() * 6; this.stowT = 1.6; }
  update(dt) {
    const GM = this.GM, P = GM.P;
    this.doms = this.doms.filter((d) => !d.gone);
    if (!this.doms.length) { this.over = true; this.stopAudio(); return; }
    const L = this.live, fp = GM.focusPos();
    const dc = P.mech && P.mech.isF91 ? P.mech.decoy(GM.time * 3) : null; // 残像にだまされる
    const tv = dc ? _o.set(0, 0, 0) : P.car ? P.car.body.v : P.mech ? (P.mech.vel || _o.set(0, 0, 0)) : P.vel;
    const tgt = _tg.set((dc || fp).x, (dc || fp).y + (P.mech ? 9 : 1.2), (dc || fp).z);
    this.gap -= dt; this.pt += dt;
    this.updateAudio(dt, L);
    if (!L.length) return;
    // ---- 帰る
    if (this.leaving) {
      this.leaveT += dt;
      for (const d of L) {
        d.aimAt = null; d.drawSaber(false); d.amax = 30;
        let ax = d.pos.x - fp.x, az = d.pos.z - fp.z; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
        d.seek(d.pos.x + ax * 200, d.pos.z + az * 200, 60, dt);
        d.face = Math.atan2(d.vel.x, d.vel.z);
        if (l > 700 || this.leaveT > 16) d.gone = true;
      }
      return;
    }
    // 見えているか（0.35 秒ごと）
    for (const d of L) { d.seeT -= dt; if (d.seeT <= 0) { d.seeT = 0.35; d.sees = GM.lineClear(d.pos.x, d.pos.y + 14, d.pos.z, tgt.x, tgt.y, tgt.z); if (d.sees && Math.hypot(d.pos.x - fp.x, d.pos.z - fp.z) < 200) this.police.spotted(); } }
    const lead = L[0];
    this.pushTrail(lead);
    const canHit = !P.dead && !GM.playerDown();
    if (this.phase === 'arrive') {
      // 遠くから縦一列で来る
      lead.amax = 26; lead.seek(fp.x, fp.z, 50, dt); lead.face = Math.atan2(lead.vel.x, lead.vel.z); lead.aimAt = null;
      L.forEach((d, i) => {
        if (!i) return;
        const p = this.trailPoint(26 * i, _w);
        d.amax = 30; d.seek(p.x, p.z, Math.min(75, Math.hypot(lead.vel.x, lead.vel.z) + Math.hypot(p.x - d.pos.x, p.z - d.pos.z) * 1.2), dt);
        d.face = Math.atan2(d.vel.x, d.vel.z); d.aimAt = null;
      });
      if (Math.hypot(lead.pos.x - fp.x, lead.pos.z - fp.z) < 150 || this.pt > 40) { this.phase = 'circle'; this.pt = 0; }
      return;
    }
    if (this.phase === 'circle') {
      this.stowT = (this.stowT || 0) - dt;
      L.forEach((d, i) => {
        if (this.stowT <= 0) d.drawSaber(false);
        const dx = d.pos.x - fp.x, dz = d.pos.z - fp.z, dist = Math.hypot(dx, dz);
        const R = 70 + 16 * i, dir = i % 2 ? -1 : 1;
        d.amax = 22;
        if (dist > R + 60) d.seek(fp.x, fp.z, 42, dt);
        else { const a = Math.atan2(dz, dx) + dir * 0.45; d.seek(fp.x + Math.cos(a) * R, fp.z + Math.sin(a) * R, 27, dt); }
        // 相手を向いたまま横へ滑る
        d.face = Math.atan2(fp.x - d.pos.x, fp.z - d.pos.z); d.aimAt = dist < 230 ? tgt : null;
        d.fireT -= dt;
        if (d.fireT <= 0 && this.gap <= 0 && d.sees && dist < 170 && canHit && d.aimK > 0.8 && Math.abs(wrapA(d.face - d.yaw)) < 0.3) {
          d.fireBazooka(tgt, tv); d.fireT = 6 + Math.random() * 3; this.gap = 2.2;
        }
      });
      this.jsaT -= dt;
      if (this.jsaT <= 0 && !P.dead) {
        const line = this.pickLine(fp, lead);
        if (!line) this.jsaT = 5;
        else { this.phase = 'form'; this.pt = 0; this.line = line; this.D0 = clamp(line.len - 55, 45, 110); for (const d of L) d.drawSaber(d === lead || (d === L[L.length - 1] && L.length > 1)); }
      }
      return;
    }
    const U = this.line;
    if (this.phase === 'form') {
      // 縦一列に並ぶ（相手から外へ D0, +26, +52 m。相手が動けば場所もいっしょに動く）。相手を向いて待つ。
      // 3 機とも自分の場所にぴたりと止まって（相手と同じ速さで）から突撃する（向かいながらそろえるとずれる）
      let ready = true;
      const pvx = tv.x || 0, pvz = tv.z || 0;
      L.forEach((d, i) => {
        const sx = fp.x + U.ux * (this.D0 + 26 * i), sz = fp.z + U.uz * (this.D0 + 26 * i);
        const dd = Math.hypot(sx - d.pos.x, sz - d.pos.z);
        d.amax = 32;
        if (dd < 30) { let wx = (sx - d.pos.x) * 1.4, wz = (sz - d.pos.z) * 1.4; const wl = Math.hypot(wx, wz); if (wl > 40) { wx *= 40 / wl; wz *= 40 / wl; } d.want.set(wx + pvx, 0, wz + pvz); }
        else d.seek(sx, sz, 55, dt);
        d.face = Math.atan2(fp.x - d.pos.x, fp.z - d.pos.z); d.aimAt = null;
        if (dd > 2.5 || Math.hypot(d.vel.x - pvx, d.vel.z - pvz) > 4 || Math.abs(wrapA(d.face - d.yaw)) > 0.2) ready = false;
      });
      if ((ready && this.pt > 1.2) || this.pt > 14) {
        this.phase = 'charge'; this.pt = 0; this.jsaN++;
        // 足あとを、先頭のうしろの線の上に作りなおす（後ろの 2 機はこの線にそって続く）
        this.trail = [];
        for (let s2 = 90; s2 >= 0; s2 -= 3) this.trail.push({ x: lead.pos.x + U.ux * s2, z: lead.pos.z + U.uz * s2 });
        { const cx = fp.x - lead.pos.x, cz = fp.z - lead.pos.z, cl = Math.hypot(cx, cz) || 1; this.cdir = { x: cx / cl, z: cz / cl }; } this.locked = false; // 列の向き = 先頭から相手へ
        for (const d of L) { d.done = false; d.ahead = false; d.flashed = false; d.fired = false; d.swept = false; }
        const who = lead.name, n = L.length;
        const sub = n >= 3 ? (lead.idx === 0 ? 'ガイア「オルテガ！ マッシュ！ ジェットストリームアタックをかけるぞ！」' : `${who}「ジェットストリームアタックをかけるぞ！」`) : n === 2 ? `${who}「2 機でも やってやる！」` : `${who}「おのれ…！」`;
        GM.toast(sub, 3.5); // セリフだけ（戦車が出たときと同じ小さい表示）
        for (const d of L) GM.audio.boost(d.pos, 1.6);
      }
      return;
    }
    if (this.phase === 'charge') {
      const C = this.cdir, n = L.length;
      // 右を通るように相手の右 6m をねらう（サーベルは左手）。40m までは追いかけ、そこから線を固定
      const dl = Math.hypot(lead.pos.x - fp.x, lead.pos.z - fp.z);
      if (!this.locked) {
        // 遠いうちは相手そのものをねらい（列が相手からまっすぐ重なって見える）、70m から 40m で右 6m へずらす。
        // 向きはゆっくり変える（列は棒のようにいっしょに回る）
        const rx = -C.z, rz = C.x, sideM = 6 * clamp((70 - dl) / 30, 0, 1); // 進む向きの右
        let ax = fp.x + rx * sideM - lead.pos.x, az = fp.z + rz * sideM - lead.pos.z; const l = Math.hypot(ax, az) || 1;
        C.x += (ax / l - C.x) * Math.min(1, dt * 1.5); C.z += (az / l - C.z) * Math.min(1, dt * 1.5);
        const cl = Math.hypot(C.x, C.z) || 1; C.x /= cl; C.z /= cl;
        this.A = { x: fp.x + rx * sideM, z: fp.z + rz * sideM };
        if (dl < 40) this.locked = true;
      }
      const cyaw = Math.atan2(C.x, C.z);
      L.forEach((d, i) => {
        const rx = fp.x - d.pos.x, rz = fp.z - d.pos.z, f = rx * C.x + rz * C.z, dist = Math.hypot(rx, rz);
        d.amax = i ? 46 : 36; d.face = f > 20 ? Math.atan2(rx, rz) : cyaw; d.aimAt = null;
        if (i === 0) {
          // 先頭: 線にそって突っこむ
          const A = this.A, qx = A.x + C.x * ((d.pos.x - A.x) * C.x + (d.pos.z - A.z) * C.z), qz = A.z + C.z * ((d.pos.x - A.x) * C.x + (d.pos.z - A.z) * C.z);
          const gx = qx + C.x * 30 - d.pos.x, gz = qz + C.z * 30 - d.pos.z, gl = Math.hypot(gx, gz) || 1;
          d.want.set(gx / gl * 58, 0, gz / gl * 58);
          if (!d.flashed && dist < 75 && f > 25) { d.flashed = true; if (canHit) d.flashBeam(); }
        } else {
          const back = i === n - 1 && n >= 2 && !(n === 3 && i === 1);
          // 先頭が相手の 30m 手前に来るまでは、先頭の真うしろ（進む向きの線の上）26m・52m に並んだまま突っこむ。
          // 列は相手に向かっているので、正面から見ると 3 機が重なって 1 機に見える。そのあとは先頭の通った跡を追う
          const lf = (fp.x - lead.pos.x) * C.x + (fp.z - lead.pos.z) * C.z;
          let p;
          const ex = -C.x, ez = -C.z;
          const onRay = lf > 30 && !(back && f > 6 && dist < 50);
          if (onRay) p = _w.set(lead.pos.x + ex * 26 * i, 0, lead.pos.z + ez * 26 * i);
          else p = this.trailPoint(26 * i, _w);
          // 最後の 1 機: よけた相手を追って右側から斬りにいく
          if (back && f > 6 && dist < 50) { const rx2 = -C.z, rz2 = C.x; p = _w.set(fp.x + rx2 * 6, 0, fp.z + rz2 * 6); }
          // 先頭と同じ速さ＋ずれの分だけ足す（位置だけ追うと、滑るぶん遅れて横にずれる）
          let wx = lead.vel.x + (p.x - d.pos.x) * 2.5, wz = lead.vel.z + (p.z - d.pos.z) * 2.5;
          if (onRay) {
            // 線から横へのずれは強く戻し、横の速さの差は消す（ふらつかずに線をなぞる）
            const qx = p.x - d.pos.x, qz = p.z - d.pos.z, al = qx * ex + qz * ez, lx = qx - ex * al, lz = qz - ez * al;
            const rl = (d.vel.x - lead.vel.x) * -ez + (d.vel.z - lead.vel.z) * ex;
            wx = lead.vel.x + ex * al * 2.5 + lx * 16 - ez * -rl * 1.5; wz = lead.vel.z + ez * al * 2.5 + lz * 16 - ex * rl * 1.5;
          }
          const wl = Math.hypot(wx, wz);
          if (wl > 85) { wx *= 85 / wl; wz *= 85 / wl; }
          d.want.set(wx, 0, wz);
          // 線の上にいるあいだは推力を強めて、すべらずに線をなぞる（位置を直接動かすと瞬間移動に見える）
          if (onRay) d.amax = 70;
          // 2 番目（3 機のとき）: 近くでバズーカ
          if (n === 3 && i === 1 && !d.fired && dist < 62 && f > 18 && canHit) { d.fired = true; d.aimAt = tgt; d.fireBazooka(tgt, tv); }
        }
        // サーベルを持っている機体: すれちがいざまに横に払う
        if (d.saber && !d.swept && f < 15 && f > -4 && dist < 22) { d.swept = true; if (canHit) d.startSweep(); }
        if (f > 5) d.ahead = true; // 相手の手前を通ってから
        if (d.ahead && f < -45) d.done = true;
      });
      if (L[L.length - 1].done || this.pt > 10) this.endCharge();
    }
  }
  // ホバーの音（いちばん近い 1 機）: 低いうなり＋ジェットのヒュー
  updateAudio(dt, L) {
    const A = this.GM.audio;
    if (!A.ctx || A.ctx.state !== 'running' || !A.brown) return;
    if (!this.snd || this.snd.ctx !== A.ctx) {
      const ctx = A.ctx;
      const src = ctx.createBufferSource(); src.buffer = A.brown; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 400; bp.Q.value = 0.7;
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 140;
      const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 900;
      const og = ctx.createGain(); og.gain.value = 0.06;
      const g = ctx.createGain(); g.gain.value = 0;
      const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 25; pan.rolloffFactor = 1;
      src.connect(bp).connect(g); osc.connect(of).connect(og).connect(g); g.connect(pan).connect(A.master);
      src.start(); osc.start();
      this.snd = { ctx, src, osc, bp, g, pan };
    }
    const S = this.snd, t = A.ctx.currentTime, fp = this.GM.focusPos();
    let near = null, nd = 1e9;
    for (const d of L) { const dd = Math.hypot(d.pos.x - fp.x, d.pos.z - fp.z); if (dd < nd) { nd = dd; near = d; } }
    if (!near || this.over) { S.g.gain.setTargetAtTime(0, t, 0.3); return; }
    const p = near.pos, sp = Math.hypot(near.vel.x, near.vel.z);
    if (S.pan.positionX) { S.pan.positionX.value = p.x; S.pan.positionY.value = p.y + 2; S.pan.positionZ.value = p.z; } else S.pan.setPosition(p.x, p.y + 2, p.z);
    S.g.gain.setTargetAtTime(1.1 * clamp(0.35 + sp / 45, 0, 1.2), t, 0.15);
    S.bp.frequency.setTargetAtTime(260 + sp * 14, t, 0.15);
    S.osc.frequency.setTargetAtTime(110 + sp * 3.5, t, 0.15);
  }
  stopAudio() {
    const S = this.snd; if (!S) return;
    try { S.src.stop(); S.osc.stop(); S.g.disconnect(); S.pan.disconnect(); } catch (e) { /* もう止まっている */ }
    this.snd = null;
  }
}
