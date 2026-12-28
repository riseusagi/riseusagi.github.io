// ヘリ（ヘリポートのビルの屋上）・バイク・自転車（歩道）を街に置き、遠くなったら片づける。ヘリの音と砂ぼこり、パラシュートの傘
import * as THREE from 'three';
import { makeRide } from './aircraft.js';
import { KICK_COLORS } from './kick.js';
import { heliportOf } from './heliport.js';
import { G, heightAt, waterAt, roadQuery } from './world.js';
import { clamp } from './noise.js';

const TAU = Math.PI * 2;
const V = THREE.Vector3;
const MOTO_COLORS = [0xc81e1e, 0x101114, 0x1f5fd0, 0xf2f2f0, 0xf0b400, 0x1f9a4a];
const BIKE_COLORS = [0x2a7aff, 0xd23a3a, 0x2b2f36, 0xf4f4f0, 0x27b36a, 0xff8a1e, 0x9a5adf];
const HELI_COLORS = [0xf2f2f0, 0x1d2a44, 0xc81e1e, 0xf0b400, 0x2b2f36];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// パラシュートの傘（ラムエア型: 少し曲がった横長の翼）と、ひも。ひもの根元は持つ人の両手（human.js が p.chuteOff に置く）
const CH_L = 6.2; // 傘からひもの根元まで
let chuteMats = null;
const _cq = new THREE.Quaternion(), _ce = new THREE.Euler(), _cv = new V();
export class Canopy {
  constructor(scene) {
    const g = new THREE.Group();
    const cells = 7, span = 7.6, chord = 2.6;
    const mats = chuteMats || (chuteMats = [new THREE.MeshStandardMaterial({ color: 0xff5a1e, roughness: 0.7, side: THREE.DoubleSide }), new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.7, side: THREE.DoubleSide })]);
    for (let i = 0; i < cells; i++) {
      const a = (i + 0.5) / cells - 0.5, ang = a * 1.1;
      const m = new THREE.Mesh(new THREE.BoxGeometry(span / cells * 1.02, 0.32, chord), mats[i % 2]);
      m.position.set(Math.sin(ang) * 4.2, Math.cos(ang) * 4.2 - 4.2, 0); m.rotation.z = -ang; m.castShadow = true;
      g.add(m);
    }
    const lp = [];
    for (let i = 0; i <= cells; i += 1) {
      const a = i / cells - 0.5, ang = a * 1.1, x = Math.sin(ang) * 4.2, y = Math.cos(ang) * 4.2 - 4.2 - 0.16;
      const hx = a < 0 ? -0.17 : a > 0 ? 0.17 : 0; // 左半分は左手、右半分は右手へ
      for (const z of [0.9, -0.9]) lp.push(x, y, z, hx, -CH_L, 0);
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.6 })));
    g.visible = false; g.scale.setScalar(0.01);
    this.g = g; this.k = 0; scene.add(g);
  }
  // on: 開いている。p: 持つ人（human.js の person）。x,y,z は人の位置（手の位置が分からないときに使う）
  draw(on, p, x, y, z, yaw, roll, dt) {
    this.k = clamp(this.k + (on ? dt * 1.6 : -dt * 3), 0, 1);
    const g = this.g, k = this.k;
    g.visible = k > 0.01;
    if (!g.visible) return;
    const e = 1 - (1 - k) * (1 - k);
    const sy = 0.3 + 0.7 * e;
    g.scale.set(0.2 + 0.8 * e, sy, 0.4 + 0.6 * e);
    g.rotation.set(on ? -0.12 : 0.4 * (1 - k), yaw, roll, 'YXZ');
    // ひもの根元（両手のまん中）が、傘をどう傾けても手に来るように置く
    const o = p && p.chuteOff;
    _cv.set(0, -CH_L * sy, 0).applyQuaternion(_cq.setFromEuler(_ce.copy(g.rotation)));
    if (o) g.position.set(x + o.x - _cv.x, y + o.y - _cv.y, z + o.z - _cv.z);
    else g.position.set(x - _cv.x, y + 2.05 - _cv.y, z - _cv.z);
  }
  dispose() { this.g.removeFromParent(); for (const c of this.g.children) c.geometry.dispose(); }
}

export class Rides {
  constructor(GM, world, chunks) {
    this.GM = GM; this.world = world; this.chunks = chunks;
    this.list = [];
    this.bikeT = 1.5; this.airT = 1; this.airTold = false; this.pads = new Map();
    this.chuteC = new Canopy(GM.scene); // 自分のパラシュート
  }

  add(kind, x, z, yaw, opt = {}) {
    const GM = this.GM, sc = GM.scene;
    if (GM.seen && !opt.quiet) GM.seen(kind); // 図鑑（quiet: 出しただけでは記録しない＝隠してある物）
    const c = makeRide(kind, opt.color ?? pick(kind === 'heli' ? HELI_COLORS : kind === 'ufo' ? [0xb9c1ca] : kind === 'moto' ? MOTO_COLORS : kind === 'kick' ? KICK_COLORS : BIKE_COLORS), sc);
    c.GM = GM;
    c.spawn(x, opt.y ?? heightAt(x, z), z, yaw, opt.speed || 0);
    this.world.add(c.body);
    this.list.push(c);
    return c;
  }
  remove(c) {
    this.world.remove(c.body);
    c.dispose();
    const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1);
  }
  near(pred, x, z, r) { return this.list.filter((c) => pred(c) && Math.hypot(c.body.pos.x - x, c.body.pos.z - z) < r).length; }

  // 近くのヘリポートのビル（屋上にヘリを 1 機ずつ。持っていかれたら、いちど離れてから戻ると新しいのが来る）
  updatePads(fp) {
    const cm = this.chunks, P = this.GM.P, c0x = Math.floor(fp.x / G), c0z = Math.floor(fp.z / G), RR = 7;
    for (let j = -RR; j <= RR; j++) for (let i = -RR; i <= RR; i++) {
      const cx = c0x + i, cz = c0z + j, key = cx + ',' + cz;
      if (this.pads.has(key)) continue;
      const hp = heliportOf(cx, cz);
      if (hp) this.pads.set(key, { hp, cx, cz, heli: null, away: true });
    }
    const far = Math.min(640, (cm.radius || 620) - 15); // 屋上のチャンクが消える前に片づける（画質で描く距離が変わる）
    for (const [key, e] of this.pads) {
      const pad = e.hp.pad, d = Math.hypot(pad.x - fp.x, pad.z - fp.z);
      if (e.heli && (!this.list.includes(e.heli) || e.heli === P.car || Math.hypot(e.heli.body.pos.x - pad.x, e.heli.body.pos.z - pad.z) > 15)) { if (e.heli.padKey === key) e.heli.padKey = null; e.heli = null; }
      if (d > far) {
        e.away = true;
        if (e.heli) { this.remove(e.heli); e.heli = null; } // 読みこみの外になると屋上が消えて落ちるので、置いたままのは片づける
        if (d > 1200) this.pads.delete(key);
      } else if (!e.heli && e.away && d < far - 30 && cm.get && cm.get(e.cx, e.cz) && !(this.GM.net && this.GM.net.on && this.GM.net.world.proxyNear(pad.x, pad.z, 12))) { // オンライン: ほかの人のヘリが置いてあれば出さない // 屋上の当たり箱があるときだけ置く
        e.heli = this.add('heli', pad.x, pad.z, pad.yaw, { y: pad.y + 0.03 });
        e.heli.padKey = key; e.away = false;
        if (!this.airTold && !P.car && d < 450) { this.airTold = true; this.GM.toast('近くのビルの屋上にヘリがある（地図の H）。中の階段で屋上へ', 4); }
      }
    }
  }

  update(dt) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos();
    for (const c of this.list) c.occupied = c === P.car || !!c.npc; // npc: 飛行船（secrets.js が動かす）
    if ((P.car || P.mech) && (P.chute || this.chuteC.k > 0)) { P.chute = false; this.drawCanopy(false, 0, 0, 0, 0, 0, 1); }
    // 遠くの物を片づける（乗っている物・目印にした物は別）
    for (const c of [...this.list]) {
      if (c === P.car || c.padKey || c.npc) continue; // 屋上に置いたままのヘリは updatePads が片づける
      const d = Math.hypot(c.body.pos.x - fp.x, c.body.pos.z - fp.z);
      if ((c.board && c.leftT > 20) || (c.glider && c.leftT > 6)) { this.remove(c); continue; } // 転んで手放した板
      if (d > (c.air ? 1500 : 450) || (c.exploded && d > 200)) this.remove(c);
    }
    // バイク・自転車: 歩道に止めておく（近くに 2 台ずつ）
    this.bikeT -= dt;
    if (this.bikeT <= 0) {
      this.bikeT = 2.5;
      for (const kind of ['moto', 'bicycle', 'kick']) {
        if (this.near((c) => c.type === kind, fp.x, fp.z, 320) >= 2) continue;
        const s = GM.places.sidewalkSpot(70, 170);
        if (!s || Math.hypot(s.x - fp.x, s.z - fp.z) < 50) continue;
        const rq = roadQuery(s.x, s.z, 40);
        const yaw = rq ? Math.atan2(rq.tx, rq.tz) + (Math.random() < 0.5 ? Math.PI : 0) : Math.random() * TAU;
        this.add(kind, s.x, s.z, yaw);
      }
    }
    // ヘリ: ヘリポートのビルの屋上
    this.airT -= dt;
    if (this.airT <= 0) { this.airT = 2; this.updatePads(fp); }
    // ヘリの砂ぼこり（地面・水の近くでローターが回っている）
    const fx = GM.effects;
    for (const c of this.list) {
      if (!c.heli || c.rotorK < 0.6 || c.alt > 18) continue;
      const b = c.body, gh = Math.max(b.groundH, c.floorH ?? -1e9), w = waterAt(b.pos.x, b.pos.z), wl = w && w.level > gh ? w.level : gh;
      const k = clamp(1 - (b.pos.y - wl) / 20, 0, 1) * c.rotorK, n = k * 40 * dt;
      for (let i = 0; i < n + Math.random() - 0.5; i++) {
        const a = Math.random() * TAU, r = 2 + Math.random() * 3, ox = Math.cos(a), oz = Math.sin(a);
        if (wl > gh) fx.smoke.emit(b.pos.x + ox * r, wl + 0.2, b.pos.z + oz * r, ox * 9, 0.5 + Math.random(), oz * 9, 0.9 + Math.random() * 0.5, 1.2, 4, 0.86, 0.9, 0.94, 0.4, 0.9, 1);
        else fx.smoke.emit(b.pos.x + ox * r, gh + 0.3, b.pos.z + oz * r, ox * 10, 0.3 + Math.random() * 0.8, oz * 10, 1 + Math.random() * 0.8, 1.6, 6, 0.6, 0.57, 0.52, 0.4, 0.9, 0);
      }
    }
    this.updateAudio(dt);
  }

  // いちばん近いヘリのローター音（ブラウンノイズを羽根の回る速さで強弱）
  updateAudio() {
    const A = this.GM.audio;
    if (!A.ctx || !A.brown) return;
    const cam = this.GM.camera.position;
    let best = null, bd = 260;
    for (const c of this.list) if (c.heli && c.rotorK > 0.02) { const d = c.body.pos.distanceTo(cam); if (d < bd) { bd = d; best = c; } }
    if (!this.snd) {
      if (!best) return;
      const ctx = A.ctx;
      const src = ctx.createBufferSource(); src.buffer = A.brown; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
      const g = ctx.createGain(); g.gain.value = 0;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 10;
      const lg = ctx.createGain(); lg.gain.value = 0; lfo.connect(lg).connect(g.gain);
      const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 10; pan.rolloffFactor = 1.1;
      src.connect(f).connect(g).connect(pan).connect(A.master);
      src.start(); lfo.start();
      this.snd = { g, lg, lfo, pan, f };
    }
    const S = this.snd, t = A.ctx.currentTime;
    const R = best ? best.rotorK : 0;
    S.g.gain.setTargetAtTime(R * 0.55, t, 0.1); S.lg.gain.setTargetAtTime(R * 0.5, t, 0.1);
    S.lfo.frequency.setTargetAtTime(2 + R * 11, t, 0.2);
    S.f.frequency.setTargetAtTime(220 + R * 260, t, 0.2);
    if (best) { const p = best.body.pos; if (S.pan.positionX) { S.pan.positionX.value = p.x; S.pan.positionY.value = p.y + 2; S.pan.positionZ.value = p.z; } else S.pan.setPosition(p.x, p.y + 2, p.z); }
  }

  // パラシュートの傘を人の上に（k: 0 閉じる → 1 開く）
  drawCanopy(on, x, y, z, yaw, roll, dt) { this.chuteC.draw(on, this.GM.P.person, x, y, z, yaw, roll, dt); }
}
