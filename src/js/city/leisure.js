// 水辺の遊び: 岸につないであるボート（水上バイク・モーターボート）と、釣り
import * as THREE from 'three';
import { Boat } from './boat.js';
import { waterAt, heightAt, coastDist } from './world.js';

const TAU = Math.PI * 2;
const V = THREE.Vector3;
const _up = new THREE.Vector3(0, 1, 0);

// 魚: [名前, 最小cm, 最大cm, 中くらいの値段, 出やすさ, 条件]  条件: d=深いところ（船）, n=夜に多い, o=沖, j=ごみ
const FISH = {
  sea: [
    ['アジ', 15, 32, 120, 30], ['サバ', 25, 45, 180, 22], ['メバル', 15, 30, 220, 12, 'n'], ['クロダイ', 25, 55, 600, 9],
    ['スズキ', 40, 90, 900, 7], ['ヒラメ', 35, 80, 1500, 4], ['マダイ', 30, 80, 1800, 4, 'd'], ['ブリ', 60, 100, 2500, 2.5, 'd'],
    ['マグロ', 120, 250, 12000, 0.5, 'o'], ['長ぐつ', 0, 0, 0, 4, 'j'], ['空きかん', 0, 0, 0, 3, 'j'],
  ],
  lake: [
    ['ブルーギル', 10, 22, 60, 26], ['フナ', 15, 35, 100, 24], ['ワカサギ', 8, 14, 40, 14], ['コイ', 40, 90, 500, 12],
    ['ブラックバス', 25, 60, 700, 12], ['ナマズ', 40, 90, 800, 6, 'n'], ['ニジマス', 25, 55, 600, 7], ['湖のヌシ', 110, 160, 15000, 0.35, 'd'],
    ['長ぐつ', 0, 0, 0, 4, 'j'],
  ],
  river: [
    ['オイカワ', 10, 16, 60, 24], ['ウグイ', 15, 35, 90, 22], ['アユ', 15, 28, 400, 14], ['ヤマメ', 18, 35, 700, 8],
    ['ニジマス', 25, 55, 600, 8], ['ウナギ', 40, 90, 1600, 4, 'n'], ['サケ', 60, 90, 3000, 1.2], ['空きかん', 0, 0, 0, 4, 'j'],
  ],
  pond: [
    ['ブルーギル', 10, 20, 60, 30], ['フナ', 15, 30, 100, 26], ['コイ', 40, 80, 500, 14], ['キンギョ', 6, 15, 300, 4], ['空きかん', 0, 0, 0, 5, 'j'],
  ],
};
export const FISH_KINDS = [...new Set(Object.values(FISH).flat().filter((f) => f[5] !== 'j').map((f) => f[0]))];
const WATER_OF = { 1: 'sea', 2: 'lake', 3: 'river', 4: 'pond' };

const JET_COLORS = [0xf2f4f5, 0xff5a2a, 0x2a7aff, 0xffd02a, 0x23c27a];
const BOAT_COLORS = [0xf4f4f0, 0x1f4f8a, 0xb02a2a, 0x2b2f36];

export class Leisure {
  constructor(GM, world) {
    this.GM = GM; this.world = world; this.boats = GM.boats;
    this.scanT = 1;
    // 釣り
    this.F = { state: 'idle', t: 0, at: new V(), level: 0, kind: 1, from: new V(), deep: 0 };
    const bob = new THREE.Group();
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 6, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xff3a2a, emissive: 0x551008, roughness: 0.5 }));
    const bot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 6, 0, TAU, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.5 }));
    bob.add(top, bot); bob.visible = false;
    this.bob = bob; GM.scene.add(bob);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0x2a2620 }));
    this.line.frustumCulled = false; this.line.visible = false;
    GM.scene.add(this.line);
    // 竿（長さ 1 の円柱を手から先へ伸ばす）
    const rg = new THREE.CylinderGeometry(0.006, 0.014, 1, 6, 1); rg.translate(0, 0.5, 0);
    this.rod = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0x1d1f24, roughness: 0.4, metalness: 0.3 }));
    this.rod.visible = false; GM.scene.add(this.rod);
    this._d = new V();
  }

  // ---------------------------------------------------------------- ボート
  makeBoat(type, x, z, yaw, level) {
    const cols = type === 'jetski' ? JET_COLORS : BOAT_COLORS;
    const b = new Boat(type, cols[Math.floor(Math.random() * cols.length)], this.GM.scene);
    b.spawn(x, level - 0.36, z, yaw, 0);
    this.world.add(b.body);
    this.boats.push(b);
    return b;
  }
  removeBoat(b) {
    this.world.remove(b.body);
    b.dispose();
    const i = this.boats.indexOf(b); if (i >= 0) this.boats.splice(i, 1);
  }
  // 岸の近く（5〜14m 先が陸）で、じゅうぶん深いところ
  findMooring(fx, fz) {
    const dry = (x, z) => { const q = waterAt(x, z); return !q || q.level - heightAt(x, z) < 0.2; };
    for (let k = 0; k < 30; k++) {
      const a = Math.random() * TAU, r = 45 + Math.random() * 170;
      const x = fx + Math.cos(a) * r, z = fz + Math.sin(a) * r;
      const q = waterAt(x, z);
      if (!q || q.kind === 4) continue;
      const depth = q.level - heightAt(x, z);
      if (depth < (q.kind === 3 ? 1.15 : 1.0)) continue;
      if (this.boats.some((o) => (o.body.pos.x - x) ** 2 + (o.body.pos.z - z) ** 2 < 45 * 45)) continue;
      let best = -1, bd = 99;
      for (let j = 0; j < 12; j++) {
        const b = j / 12 * TAU, cx = Math.cos(b), cz = Math.sin(b);
        for (const s of [4, 8, 13, 20, 28]) if (dry(x + cx * s, z + cz * s)) { if (s < bd) { bd = s; best = b; } break; }
      }
      if (best < 0 || bd < 8) continue;
      const big = depth > 2.1 && q.kind !== 3 && Math.random() < 0.45;
      return { x, z, yaw: -best, level: q.level, type: big ? 'motorboat' : 'jetski' };
    }
    return null;
  }
  updateBoats(dt) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos();
    this.scanT -= dt;
    if (this.scanT > 0) return;
    this.scanT = 2.5;
    let near = 0;
    for (const b of [...this.boats]) {
      const d2 = (b.body.pos.x - fp.x) ** 2 + (b.body.pos.z - fp.z) ** 2;
      if (b === P.car) continue;
      if (d2 > 700 * 700) { this.removeBoat(b); continue; }
      if (d2 < 280 * 280) near++;
    }
    if (near >= 2 || this.boats.length >= 5) return;
    const m = this.findMooring(fp.x, fp.z);
    if (m) this.makeBoat(m.type, m.x, m.z, m.yaw, m.level);
  }

  // ---------------------------------------------------------------- 釣り
  // 釣りができる場所（前の水面）を探す。ボートなら止まっているとき横に
  fishSpot() {
    const GM = this.GM, P = GM.P, F = this.F;
    if (P.dead) return null;
    let ox, oz, fx, fz, list;
    if (P.car) {
      if (!P.car.boat || P.car.speed > 1.5) return null;
      const b = P.car.body;
      ox = b.pos.x; oz = b.pos.z; fx = b.ax[0].x; fz = b.ax[0].z;
      list = [4, 6];
    } else {
      if (P.swim || !P.onGround || P.ragT > 0) return null;
      ox = P.pos.x; oz = P.pos.z; fx = Math.sin(P.yaw); fz = Math.cos(P.yaw);
      list = [5, 7, 9, 12];
    }
    for (const d of list) {
      const x = ox + fx * d, z = oz + fz * d;
      const q = waterAt(x, z);
      if (!q || (GM.airways && GM.airways.surfAt(x, z))) continue; // 空港の上は水ではない
      const depth = q.level - heightAt(x, z);
      if (depth < 0.5) continue;
      F.at.set(x, q.level, z); F.level = q.level; F.kind = q.kind; F.deep = depth;
      return F;
    }
    return null;
  }
  get busy() { return this.F.state !== 'idle'; }
  label() {
    const s = this.F.state;
    return s === 'bite' ? '引く！' : s === 'wait' || s === 'cast' ? 'やめる' : '釣りをする';
  }
  // 「釣る」ボタン / E
  act() {
    const F = this.F, GM = this.GM;
    if (F.state === 'idle') {
      if (!this.fishSpot()) return false;
      F.state = 'cast'; F.t = 0;
      F.wait = 3 + Math.random() * 9 * (F.kind === 4 ? 0.7 : 1);
      this.rodBase();
      F.cast0 = F.tip.clone();
      this.bob.visible = true; this.line.visible = true; this.rod.visible = true;
      return true;
    }
    if (F.state === 'bite') { this.catchFish(); return true; }
    this.stop(F.state === 'wait' ? 'まだかかっていなかった' : null);
    return true;
  }
  stop(msg) {
    const F = this.F;
    F.state = 'idle'; this.bob.visible = false; this.line.visible = false; this.rod.visible = false;
    if (msg) this.GM.toast(msg, 1.6);
  }
  // 手と竿の先
  rodBase() {
    const P = this.GM.P, F = this.F;
    let x, y, z, yaw, hy = 1.36;
    if (P.car) {
      // ボートでは座ったまま横へ出す
      const ps = P.person; x = ps.x; y = ps.y; z = ps.z; hy = 0.95;
      const b = P.car.body; yaw = Math.atan2(b.ax[0].x, b.ax[0].z);
    } else { x = P.pos.x; y = P.pos.y; z = P.pos.z; yaw = P.yaw; }
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    F.hand = F.hand || new V(); F.tip = F.tip || new V();
    F.hand.set(x + fx * 0.48, y + hy, z + fz * 0.48);
    F.tip.set(F.hand.x + fx * 1.45, F.hand.y + 1.75, F.hand.z + fz * 1.45);
    // 竿の向き
    const d = this._d.subVectors(F.tip, F.hand), len = d.length();
    this.rod.position.copy(F.hand);
    this.rod.quaternion.setFromUnitVectors(_up, d.divideScalar(len));
    this.rod.scale.set(1, len, 1);
  }
  pick(table, night, deep, offshore) {
    const L = table.map((f) => {
      let w = f[4];
      if (f[5] === 'n') w *= night ? 2.5 : 0.5;
      if (f[5] === 'd') w *= deep ? 1.6 : 0.15;
      if (f[5] === 'o') w *= offshore ? 3 : 0;
      return w;
    });
    let s = L.reduce((a, b) => a + b, 0) * Math.random();
    for (let i = 0; i < L.length; i++) { s -= L[i]; if (s <= 0) return table[i]; }
    return table[0];
  }
  catchFish() {
    const F = this.F, GM = this.GM, P = GM.P, CS = GM.CS;
    const table = FISH[WATER_OF[F.kind] || 'lake'];
    const fromBoat = !!(P.car && P.car.boat);
    const offshore = F.kind === 1 && coastDist(F.at.x, F.at.z) < -150;
    const f = this.pick(table, GM.night > 0.45, F.deep > 3 || fromBoat, offshore);
    // 大物ほど逃げやすい
    const big = f[3] >= 1500;
    if (Math.random() < (big ? 0.35 : 0.12)) { this.stop(big ? '大物に糸を切られた…' : '逃げられた…'); GM.beep && GM.beep(220); return; }
    this.stop();
    if (f[5] === 'j') { GM.toast(`${f[0]}を釣った…`, 2.2); return; }
    const r = Math.random();
    const cm = Math.round(f[1] + (f[2] - f[1]) * r * r * (0.6 + 0.4 * Math.random()) * 1.15) || f[1];
    const mid = (f[1] + f[2]) / 2;
    const pay = Math.max(10, Math.round(f[3] * (cm / mid) ** 2 / 10) * 10);
    const rec = CS.fish || (CS.fish = { n: 0, best: {} });
    rec.n++;
    const first = !(f[0] in rec.best);
    const best = !first && cm > rec.best[f[0]];
    if (first || best) rec.best[f[0]] = cm;
    const kinds = Object.keys(rec.best).length;
    GM.reward(pay, `${f[0]} ${cm}cm`, Math.max(1, Math.round(pay / 120)));
    if (first) GM.banner('新しい魚！', `${f[0]} ${cm}cm（${kinds}/${FISH_KINDS.length} 種類）`, 'ok', 2.5);
    else if (best) GM.toast(`${f[0]} の自己ベスト！ ${cm}cm`, 2.2);
    if (GM.J && GM.J.setBest) GM.J.setBest('cityFish', kinds);
  }
  updateFishing(dt) {
    const F = this.F, GM = this.GM, P = GM.P;
    if (F.state === 'idle') return;
    // 動いたら・乗り降りしたらやめる
    const moving = P.car ? (!P.car.boat || P.car.speed > 2) : (Math.hypot(P.vel.x, P.vel.z) > 0.8 || P.swim || P.dead);
    if (moving || (!!P.car !== F.inBoat && F.t > 0.1)) { this.stop('釣りをやめた'); return; }
    if (F.t === 0) F.inBoat = !!P.car;
    F.t += dt;
    if (!P.car) { P.person.aim = 1; P.person.aimPitch = 0.12; P.person.gun = 0; }
    this.rodBase();
    const bob = this.bob.position;
    const wave = Math.sin(GM.time * 2.1) * 0.02;
    if (F.state === 'cast') {
      const k = Math.min(1, F.t / 0.7);
      bob.lerpVectors(F.cast0, F.at, k);
      bob.y += Math.sin(k * Math.PI) * 2.5;
      if (k >= 1) { F.state = 'wait'; F.t = 0.01; F.wait = F.wait || 5; GM.toast('ウキが浮いている…', 1.2); }
    } else if (F.state === 'wait') {
      bob.set(F.at.x, F.level + 0.02 + wave, F.at.z);
      if (F.t > F.wait - 1.2 && Math.random() < dt * 3) bob.y -= 0.05; // つつく
      if (F.t > F.wait) { F.state = 'bite'; F.t = 0.01; GM.beep && GM.beep(980); GM.toast('かかった！ いま引け！', 1); }
    } else if (F.state === 'bite') {
      bob.set(F.at.x + Math.sin(F.t * 23) * 0.05, F.level - 0.12 + Math.sin(F.t * 17) * 0.05, F.at.z);
      if (F.t > 1.15) { F.state = 'wait'; F.t = 0.01; F.wait = 3 + Math.random() * 6; GM.toast('エサだけ取られた…', 1.3); }
    }
    const a = this.line.geometry.attributes.position;
    a.setXYZ(0, F.hand.x, F.hand.y, F.hand.z); a.setXYZ(1, F.tip.x, F.tip.y, F.tip.z); a.setXYZ(2, bob.x, bob.y + 0.06, bob.z);
    a.needsUpdate = true;
  }
  update(dt) {
    this.updateBoats(dt);
    this.updateFishing(dt);
  }
}
