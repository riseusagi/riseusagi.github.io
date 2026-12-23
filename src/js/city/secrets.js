// 島に 1 つずつ隠してある物（戦闘機・ロケットカー・UFO・ホーミングランチャー）と、たまに空を通る NPC の飛行船
// 隠し要素: 場所は遊び方・図鑑・地図には出さない
import * as THREE from 'three';
import { heightAt } from './world.js';
import { WEAPONS } from './weapons.js';
import { clamp } from './noise.js';

const TAU = Math.PI * 2;
// 道から離れた平らな所。木などがあれば、すぐ近くの空いている所へずらす（clearSpot）。r: 空けておく半径
const SITES = [
  { key: 'jet', x: 24042, z: -2943, yaw: -0.54, r: 9, color: 0x3d4a3a },    // イーストベイ空港の先の砂浜（向きは海岸線ぞい＝そのまま離陸できる）
  { key: 'rocket', x: 2733, z: -1638, yaw: 0.6, r: 4, color: 0xe0560f },    // アッシュゲート・ヴァレーの野原
  { key: 'ufo', x: -2828, z: -4469, yaw: 0, r: 7, color: 0xb9c1ca },        // クレストゲート・キャニオンの谷（斜面だと少しずつすべるので平らな所）
  { key: 'homing', x: -3919, z: -1992, yaw: 0.3, r: 2 },                    // アイアンビュー・リッジの尾根
];
const NEAR = 230, AWAY = 420, AMMO = 6;
const BLIMP_COLORS = [0xc81e1e, 0x1f5fd0, 0xf0b400, 0x2f8a4a];

export class Secrets {
  // o: { makeCar(type, color, x, z, yaw)＝止めた車を作る, onLauncher()＝ランチャーを拾ったとき }
  constructor(GM, o) {
    this.GM = GM; this.o = o; this.t = 1;
    this.sites = SITES.map((s) => ({ ...s, obj: null, last: null, away: true }));
    this.blimp = null; this.blimpT = 50 + Math.random() * 70;
  }

  update(dt) {
    const GM = this.GM;
    this.pilot(dt);
    const box = this.sites[3];
    if (box.obj) this.crateTick(box);
    this.t -= dt;
    if (this.t > 0 || GM.inside) return;
    this.t = 0.7;
    const fp = GM.focusPos();
    for (const e of this.sites) this.siteTick(e, Math.hypot(e.x - fp.x, e.z - fp.z));
  }

  // 1 つの隠し場所。持っていかれたら、それが無くなって、いちど離れて戻るまで次は出ない（いつも 1 つだけ）
  siteTick(e, d) {
    const GM = this.GM, crate = e.key === 'homing';
    if (e.obj && !crate) {
      const p = e.obj.body.pos;
      if (!GM.allCars().includes(e.obj)) e.obj = null;
      else if (e.obj === GM.P.car || e.obj.exploded || Math.hypot(p.x - e.px, p.z - e.pz) > 15) { e.obj.hidden = false; e.last = e.obj; e.obj = null; }
    }
    if (d > AWAY) {
      e.away = true;
      if (crate && e.obj) this.dropCrate(e);
    }
    if (d > NEAR || e.obj || !e.away) return;
    if (e.last && GM.allCars().includes(e.last)) return;
    if (!GM.chunks.get(Math.floor(e.x / 100), Math.floor(e.z / 100))) return; // 木などの当たり箱ができてから
    const net = GM.net && GM.net.on ? GM.net : null;
    if (net && !crate && net.world.proxyNear(e.x, e.z, 40)) return; // オンライン: ほかの人の画面のものがもうある
    const s = this.clearSpot(e);
    e.px = s.x; e.pz = s.z; e.away = false; e.last = null;
    if (crate) e.obj = this.makeCrate(s, e.yaw);
    else {
      e.obj = e.key === 'rocket' ? this.o.makeCar('rocket', e.color, s.x, s.z, e.yaw) : GM.rides.add(e.key, s.x, s.z, e.yaw, { color: e.color, quiet: true });
      e.obj.hidden = true; // 地図に出さない
    }
  }
  clearSpot(e) {
    for (let k = 0; k < 60; k++) {
      const a = k * 2.4, q = Math.sqrt(k) * 5, x = e.x + Math.cos(a) * q, z = e.z + Math.sin(a) * q, y = heightAt(x, z);
      let hit = false;
      this.GM.chunks.queryStatics(x - e.r, y - 1, z - e.r, x + e.r, y + 5, z + e.r, () => { hit = true; });
      if (!hit) return { x, z };
    }
    return { x: e.x, z: e.z };
  }

  // ---------------------------------------------------------------- ホーミングランチャーの箱
  makeCrate(s, yaw) {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x4d5636, roughness: 0.85 }), dark = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.5, metalness: 0.5 });
    const put = (geo, m, x, y, z, rx = 0, rz = 0) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); q.rotation.set(rx, 0, rz); q.castShadow = q.receiveShadow = true; g.add(q); };
    put(new THREE.BoxGeometry(1.5, 0.4, 0.6), wood, 0, 0.2, 0);
    for (const x of [-0.5, 0.5]) put(new THREE.BoxGeometry(0.08, 0.44, 0.64), dark, x, 0.21, 0);
    put(new THREE.CylinderGeometry(0.085, 0.085, 1.25, 14), dark, 0, 0.49, 0, 0, Math.PI / 2);
    put(new THREE.CylinderGeometry(0.12, 0.085, 0.16, 14), dark, -0.68, 0.49, 0, 0, Math.PI / 2);
    put(new THREE.BoxGeometry(0.2, 0.12, 0.08), wood, 0.12, 0.6, 0.06);
    g.position.set(s.x, heightAt(s.x, s.z), s.z); g.rotation.y = yaw;
    this.GM.scene.add(g);
    return g;
  }
  dropCrate(e) {
    this.GM.scene.remove(e.obj);
    const ms = new Set(); e.obj.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); ms.add(m.material); } }); for (const m of ms) m.dispose();
    e.obj = null;
  }
  crateTick(e) {
    const P = this.GM.P, q = e.obj.position;
    if (P.car || P.mech || P.pass || P.dead || Math.hypot(P.pos.x - q.x, P.pos.z - q.z) > 1.7 || Math.abs(P.pos.y - q.y) > 2) return;
    this.dropCrate(e);
    const CS = this.GM.CS, W = WEAPONS.homing;
    CS.guns.homing = (CS.guns.homing || 0) + AMMO;
    P.weapon = 'homing'; P.reloadT = 0; P.clip.homing = Math.min(W.mag, CS.guns.homing);
    this.o.onLauncher(AMMO);
  }

  // ---------------------------------------------------------------- NPC の飛行船: 霧の向こうから来て、近くの空を通りすぎる
  pilot(dt) {
    const GM = this.GM, R = GM.rides, P = GM.P;
    let c = this.blimp;
    if (c && (!R.list.includes(c) || c === P.car || c.engineDead || c.exploded)) { c.npc = false; c = this.blimp = null; this.blimpT = 240 + Math.random() * 240; } // 落とされた・乗っ取られた
    if (!c) {
      if (GM.inside) return;
      this.blimpT -= dt;
      if (this.blimpT > 0) return;
      const net = GM.net && GM.net.on ? GM.net : null;
      if (GM.weather.rain > 0.3 || GM.weather.fog > 0.4 || (net && net.world.cars().some((x) => x.blimp))) { this.blimpT = 30; return; } // 天気が悪い・ほかの人の空にもういる
      this.spawnBlimp();
      return;
    }
    const b = c.body, I = c.input, fp = GM.focusPos();
    this.age += dt;
    // 行き先の少し手前の地面も見て、いつも地面から 230m くらいを飛ぶ
    this.altT -= dt;
    if (this.altT <= 0) { this.altT = 0.5; this.top = Math.max(heightAt(b.pos.x, b.pos.z), heightAt(b.pos.x + this.dx * 250, b.pos.z + this.dz * 250), -40) + 230; }
    I.up = 0.8; I.down = 0; I.lift = clamp((this.top - b.pos.y) * 0.03, -1, 1);
    const cr = b.ax[2].x * this.dz - b.ax[2].z * this.dx; // 進む向きからのずれ
    I.steer = clamp(cr * 3, -1, 1);
    c.lights = GM.night > 0.4;
    const d = Math.hypot(b.pos.x - fp.x, b.pos.z - fp.z);
    if (!c.met && d < 700) { c.met = true; GM.seen('blimp'); } // 図鑑
    if (d > this.far + 150 || (this.age > 600 && d > 700)) { R.remove(c); this.blimp = null; this.blimpT = 240 + Math.random() * 300; }
  }
  spawnBlimp() {
    const GM = this.GM, fp = GM.focusPos();
    const far = this.far = clamp(GM.scene.fog.far, 700, 2100), a = Math.random() * TAU, side = (Math.random() < 0.5 ? -1 : 1) * (90 + Math.random() * 200);
    const x = fp.x + Math.cos(a) * far, z = fp.z + Math.sin(a) * far;
    // プレイヤーの横 90〜290m を通る向き
    const tx = fp.x - Math.sin(a) * side - x, tz = fp.z + Math.cos(a) * side - z, l = Math.hypot(tx, tz);
    this.dx = tx / l; this.dz = tz / l; this.age = 0; this.altT = 0;
    const c = this.blimp = GM.rides.add('blimp', x, z, Math.atan2(this.dx, this.dz), { y: heightAt(x, z) + 230, speed: 14, quiet: true, color: BLIMP_COLORS[Math.floor(Math.random() * BLIMP_COLORS.length)] });
    c.npc = true; c.occupied = true; c.rotorK = 1;
  }
}
