// サメ: 陸からかなり離れた海（海岸から 1.5km より沖）で、泳いでいるかボートに乗っていると、サメが寄ってきて襲う（行ける範囲の自然な端）。
// 最初は背びれを見せてまわり、ときどき突っこんでくる。泳いでいれば体力を大きく減らし、ボートなら船を傷める（壊れたら泳ぐことになる）。
// 沖へ行くほど数が増える。岸へ戻るか水から上がると、もぐって去る。サメは自分の画面だけ（オンラインでは送らない）。
// 軽さ: 見た目は 1 匹 6 部品・まとめて 3 匹まで。海にいないときは何もしない
import * as THREE from 'three';
import { coastDist, SEA_Y } from './world.js';
import { clamp } from './noise.js';

const V = THREE.Vector3;
const FAR = 1500; // 海岸からこれより沖で出る
let GEO = null;
function geos() {
  if (GEO) return GEO;
  const body = new THREE.SphereGeometry(1, 18, 12); body.scale(0.55, 0.5, 2.1);
  const nose = new THREE.ConeGeometry(0.42, 1.1, 14).rotateX(Math.PI / 2).translate(0, -0.05, 2.35);
  const fin = new THREE.BufferGeometry();
  fin.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.55, 0, 0, -0.45, 0, 1.0, -0.65], 3)); fin.computeVertexNormals();
  const tail = new THREE.BufferGeometry();
  tail.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.2, 0, 1.0, -0.75, 0, 0.05, -0.2, 0, 0, 0.2, 0, 0.05, -0.2, 0, -0.65, -0.55], 3)); tail.computeVertexNormals();
  const side = new THREE.BoxGeometry(0.9, 0.06, 0.45);
  GEO = { body, nose, fin, tail, side };
  return GEO;
}

export class Sharks {
  constructor(GM) {
    this.GM = GM; this.list = []; this.danger = 0; this.told = false; this.calm = 0;
    this.mat = new THREE.MeshStandardMaterial({ color: 0x6f7c88, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide });
    this.belly = new THREE.MeshStandardMaterial({ color: 0xd8dde0, roughness: 0.6 });
  }
  make() {
    const G = geos(), g = new THREE.Group();
    const top = new THREE.Mesh(G.body, this.mat); top.castShadow = true; g.add(top);
    const bel = new THREE.Mesh(G.body, this.belly); bel.scale.set(0.92, 0.85, 0.96); bel.position.y = -0.08; g.add(bel);
    g.add(new THREE.Mesh(G.nose, this.mat));
    const fin = new THREE.Mesh(G.fin, this.mat); fin.position.set(0, 0.4, 0.2); g.add(fin);
    const tail = new THREE.Group(); tail.position.z = -2.05; g.add(tail);
    tail.add(new THREE.Mesh(G.tail, this.mat));
    for (const s of [1, -1]) { const p = new THREE.Mesh(G.side, this.mat); p.position.set(s * 0.7, -0.2, 0.7); p.rotation.set(0, s * -0.5, s * -0.35); g.add(p); }
    g.scale.setScalar(1.5);
    this.GM.scene.add(g);
    return { g, tail, pos: new V(), yaw: Math.random() * 6.28, state: 'circle', t: 7 + Math.random() * 5, ang: Math.random() * 6.28, wag: Math.random() * 6, leave: false };
  }
  // 襲う相手: 泳いでいる自分か、乗っているボート
  target() {
    const P = this.GM.P;
    if (P.dead) return null;
    if (P.car && P.car.boat && !P.car.exploded) return { x: P.car.body.pos.x, z: P.car.body.pos.z, boat: P.car };
    if (!P.car && !P.mech && P.swim) return { x: P.pos.x, z: P.pos.z, boat: null };
    return null;
  }
  update(dt) {
    const GM = this.GM, tg = this.target();
    const far = tg ? -coastDist(tg.x, tg.z) : 0;
    let want = tg && far > FAR ? (far > 5000 ? 3 : far > 3000 ? 2 : 1) : 0;
    this.inT = want ? (this.inT || 0) + dt : 0;
    if (this.inT < 2) want = 0; // 2 秒つづけて沖の水の中にいたら（テレポートの一瞬などでは出さない）
    if (!want && !this.list.length) { this.danger = 0; return; }
    if (want) {
      this.calm = 0;
      if (!this.told) { this.told = true; GM.toast('陸から離れすぎた…サメが寄ってくる！', 4); }
      while (this.list.length < want) {
        const s = this.make(), a = Math.random() * 6.28;
        s.pos.set(tg.x + Math.cos(a) * 70, SEA_Y - 1.2, tg.z + Math.sin(a) * 70);
        this.list.push(s);
      }
    } else {
      this.calm += dt;
      if (this.calm > 2) { for (const s of this.list) s.leave = true; this.told = false; }
    }
    for (const s of [...this.list]) this.step(s, tg, dt);
  }
  step(s, tg, dt) {
    const GM = this.GM, P = GM.P;
    s.wag += dt * (s.state === 'charge' ? 14 : 6);
    let tx, tz, sp, depth = -0.25; // depth: 背中の高さ（水面から）。背びれが水面から出る
    if (s.leave || !tg) {
      // もぐって去る
      s.pos.y -= dt * 1.2; sp = 8;
      tx = s.pos.x + Math.sin(s.yaw) * 10; tz = s.pos.z + Math.cos(s.yaw) * 10;
      if (s.pos.y < SEA_Y - 14) { this.remove(s); return; }
    } else if (s.state === 'circle') {
      s.ang += dt * 0.32; s.t -= dt;
      const r = 22 + 6 * Math.sin(s.wag * 0.07);
      tx = tg.x + Math.cos(s.ang) * r; tz = tg.z + Math.sin(s.ang) * r; sp = 8;
      if (s.t <= 0) { if (this.list.some((o) => o !== s && o.state === 'charge')) s.t = 2; else { s.state = 'charge'; s.t = 6; } } // 突っこむのは一度に 1 匹
    } else if (s.state === 'charge') {
      tx = tg.x; tz = tg.z; sp = 15; depth = -0.15; s.t -= dt;
      const d = Math.hypot(tg.x - s.pos.x, tg.z - s.pos.z);
      if (d < (tg.boat ? 3.2 : 1.9)) this.bite(s, tg);
      else if (s.t <= 0) { s.state = 'circle'; s.t = 5 + Math.random() * 5; }
    } else { // back: 少し離れる
      s.t -= dt; sp = 10;
      tx = s.pos.x + Math.sin(s.yaw) * 10; tz = s.pos.z + Math.cos(s.yaw) * 10;
      if (s.t <= 0) { s.state = 'circle'; s.t = 6 + Math.random() * 5; s.ang = Math.atan2(s.pos.z - tg.z, s.pos.x - tg.x); }
    }
    // 向きを変えて進む
    let dy = Math.atan2(tx - s.pos.x, tz - s.pos.z) - s.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    s.yaw += clamp(dy, -2.4 * dt, 2.4 * dt);
    s.pos.x += Math.sin(s.yaw) * sp * dt; s.pos.z += Math.cos(s.yaw) * sp * dt;
    if (!s.leave && tg) s.pos.y += (SEA_Y + depth - 0.75 - s.pos.y) * Math.min(1, dt * 2);
    s.g.position.copy(s.pos); s.g.rotation.set(0, s.yaw, Math.sin(s.wag * 0.5) * 0.08);
    s.tail.rotation.y = Math.sin(s.wag) * 0.45;
    // 背びれの水しぶき（近いときだけ）
    if (!s.leave && Math.random() < dt * 10 && P.pos.distanceToSquared(s.pos) < 120 * 120) {
      const fx = s.pos.x + Math.sin(s.yaw) * 0.6, fz = s.pos.z + Math.cos(s.yaw) * 0.6;
      GM.effects.smoke.emit(fx, SEA_Y + 0.1, fz, (Math.random() - 0.5) * 1.5, 1 + Math.random(), (Math.random() - 0.5) * 1.5, 0.6, 0.4, 1.1, 0.92, 0.96, 1, 0.5, 1.5, -6);
    }
  }
  bite(s, tg) {
    const GM = this.GM, P = GM.P;
    s.state = 'back'; s.t = 2.5; s.yaw += Math.PI * (0.7 + Math.random() * 0.6);
    for (let k = 0; k < 14; k++) GM.effects.smoke.emit(tg.x + (Math.random() - 0.5) * 2, SEA_Y + 0.2, tg.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 4, 3 + Math.random() * 4, (Math.random() - 0.5) * 4, 0.9, 0.5, 1.6, 0.92, 0.96, 1, 0.7, 1.4, -9.8);
    GM.camShake && GM.camShake(0.5);
    if (tg.boat) {
      GM.hurtCar(tg.boat, 260, false);
      tg.boat.body.v.y += 2.5; tg.boat.body.w.z += (Math.random() - 0.5) * 2;
      GM.toast(tg.boat.health > 100 ? 'サメがボートにかみついた！ 岸へ戻れ' : 'ボートがもう持たない！', 2.5);
    } else {
      P.inv = 0;
      GM.damagePlayer(30, { from: s.pos });
      if (!P.dead) GM.toast('サメにかまれた！ 岸へ泳げ', 2.5);
    }
  }
  remove(s) {
    s.g.removeFromParent();
    const i = this.list.indexOf(s); if (i >= 0) this.list.splice(i, 1);
  }
  clear() { for (const s of [...this.list]) this.remove(s); this.told = false; }
}
