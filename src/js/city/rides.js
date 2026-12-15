// ヘリ・飛行機・バイク・自転車を街に置く（近くに数台ずつ、遠くなったら片づける）。ヘリの音と砂ぼこり、パラシュートの傘
import * as THREE from 'three';
import { Heli, Plane, Bike } from './aircraft.js';
import { heightAt, waterAt, roadQuery } from './world.js';
import { clamp } from './noise.js';

const TAU = Math.PI * 2;
const V = THREE.Vector3;
const MOTO_COLORS = [0xc81e1e, 0x101114, 0x1f5fd0, 0xf2f2f0, 0xf0b400, 0x1f9a4a];
const BIKE_COLORS = [0x2a7aff, 0xd23a3a, 0x2b2f36, 0xf4f4f0, 0x27b36a, 0xff8a1e, 0x9a5adf];
const HELI_COLORS = [0xf2f2f0, 0x1d2a44, 0xc81e1e, 0xf0b400, 0x2b2f36];
const PLANE_COLORS = [0xc81e1e, 0x1f4f8a, 0x2b2f36, 0x1f9a4a, 0xf0b400];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class Rides {
  constructor(GM, world, chunks) {
    this.GM = GM; this.world = world; this.chunks = chunks;
    this.list = [];
    this.bikeT = 1.5; this.airT = 3; this.airTold = false;
    // パラシュートの傘（ラムエア型: 少し曲がった横長の翼）と、ひも
    const g = new THREE.Group();
    const cells = 7, span = 7.6, chord = 2.6;
    const mats = [new THREE.MeshStandardMaterial({ color: 0xff5a1e, roughness: 0.7, side: THREE.DoubleSide }), new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.7, side: THREE.DoubleSide })];
    for (let i = 0; i < cells; i++) {
      const a = (i + 0.5) / cells - 0.5, ang = a * 1.1;
      const m = new THREE.Mesh(new THREE.BoxGeometry(span / cells * 1.02, 0.32, chord), mats[i % 2]);
      m.position.set(Math.sin(ang) * 4.2, Math.cos(ang) * 4.2 - 4.2, 0); m.rotation.z = -ang; m.castShadow = true;
      g.add(m);
    }
    const lp = [];
    for (let i = 0; i <= cells; i += 1) {
      const a = i / cells - 0.5, ang = a * 1.1, x = Math.sin(ang) * 4.2, y = Math.cos(ang) * 4.2 - 4.2 - 0.16;
      for (const z of [0.9, -0.9]) lp.push(x, y, z, 0, -6.2, 0);
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.6 })));
    g.visible = false; g.scale.setScalar(0.01);
    this.canopy = g; GM.scene.add(g);
    this.chuteK = 0;
  }

  add(kind, x, z, yaw, opt = {}) {
    const GM = this.GM, sc = GM.scene;
    const c = kind === 'heli' ? new Heli(pick(HELI_COLORS), sc) : kind === 'plane' ? new Plane(pick(PLANE_COLORS), sc)
      : new Bike(kind, pick(kind === 'moto' ? MOTO_COLORS : BIKE_COLORS), sc);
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

  // 地面が平らで、建物・木・柱・水がない（x0..x1, z0..z1 の四角、高さ h0 から top まで）
  clearBox(x0, x1, z0, z1, h0, top) {
    let n = 0;
    this.chunks.queryStatics(x0, h0 + 0.25, z0, x1, h0 + top, z1, () => { n++; });
    return n === 0;
  }
  flatAt(x, z, h0, tol) {
    const h = heightAt(x, z);
    if (Math.abs(h - h0) > tol) return false;
    const w = waterAt(x, z); if (w && w.level > h - 0.3) return false;
    const mf = this.GM.mechFloor; if (mf && mf(x, z) > h + 0.5) return false;
    return true;
  }
  // ヘリを置ける所: 12m 四方が平らで何もない、道から少し離れている
  heliSpot(x, z) {
    const h0 = heightAt(x, z);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) if (!this.flatAt(x + i * 6, z + k * 6, h0, 0.9)) return null;
    const rq = roadQuery(x, z, 30); if (rq && rq.perp < rq.hw + 4) return null;
    if (!this.clearBox(x - 6.5, x + 6.5, z - 6.5, z + 6.5, h0, 5)) return null;
    return { x, z, h: h0 };
  }
  // 飛行機を置ける所: 東西南北のどれかに 360m まっすぐ平らで、胴体（幅 2.4m）と翼（幅 12m、高さ 1.9〜2.8m）に当たる物がない
  runwaySpot(x, z) {
    const h0 = heightAt(x, z);
    if (!this.flatAt(x, z, h0, 0.6)) return null;
    const dirs = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    for (const d of dirs) {
      const dx = [0, 1, 0, -1][d], dz = [1, 0, -1, 0][d];
      let ok = true, ph = h0;
      for (let s = -10; s <= 360 && ok; s += 10) {
        const px = x + dx * s, pz = z + dz * s, h = heightAt(px, pz);
        if (Math.abs(h - ph) > 1.0 || Math.abs(h - h0) > 4 || !this.flatAt(px, pz, h, 0.6)) ok = false;
        ph = h;
      }
      if (!ok) continue;
      // 当たる物（10m ごとの区間）
      for (let s = -10; s < 360 && ok; s += 10) {
        const ax = x + dx * s, az = z + dz * s, bx = ax + dx * 10, bz = az + dz * 10;
        const hx = dx ? 0 : 1, hz = dz ? 0 : 1; // 横の向き
        const h = heightAt(ax, az);
        if (!this.clearBox(Math.min(ax, bx) - hx * 1.2, Math.max(ax, bx) + hx * 1.2, Math.min(az, bz) - hz * 1.2, Math.max(az, bz) + hz * 1.2, h, 3.2)) ok = false;
        else if (!this.clearBox(Math.min(ax, bx) - hx * 6.2, Math.max(ax, bx) + hx * 6.2, Math.min(az, bz) - hz * 6.2, Math.max(az, bz) + hz * 6.2, h + 1.6, 1.4)) ok = false;
      }
      if (ok) return { x, z, h: h0, yaw: Math.atan2(dx, dz) };
    }
    return null;
  }

  update(dt) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos();
    for (const c of this.list) c.occupied = c === P.car;
    if ((P.car || P.mech) && (P.chute || this.chuteK > 0)) { P.chute = false; this.drawCanopy(false, 0, 0, 0, 0, 0, 1); }
    // 遠くの物を片づける（乗っている物・目印にした物は別）
    for (const c of [...this.list]) {
      if (c === P.car) continue;
      const d = Math.hypot(c.body.pos.x - fp.x, c.body.pos.z - fp.z);
      if (d > (c.air ? 1500 : 450) || (c.exploded && d > 200)) this.remove(c);
    }
    // バイク・自転車: 歩道に止めておく（近くに 2 台ずつ）
    this.bikeT -= dt;
    if (this.bikeT <= 0) {
      this.bikeT = 2.5;
      for (const kind of ['moto', 'bicycle']) {
        if (this.near((c) => c.type === kind, fp.x, fp.z, 320) >= 2) continue;
        const s = GM.places.sidewalkSpot(70, 170);
        if (!s || Math.hypot(s.x - fp.x, s.z - fp.z) < 50) continue;
        const rq = roadQuery(s.x, s.z, 40);
        const yaw = rq ? Math.atan2(rq.tx, rq.tz) + (Math.random() < 0.5 ? Math.PI : 0) : Math.random() * TAU;
        this.add(kind, s.x, s.z, yaw);
      }
    }
    // ヘリ・飛行機: 開けた平らな所に 1 機ずつ（地図に出す）
    this.airT -= dt;
    if (this.airT <= 0) {
      this.airT = 4;
      for (const kind of ['heli', 'plane']) {
        if (this.near((c) => c.type === kind && !c.exploded, fp.x, fp.z, 1300) >= 1) continue;
        for (let t = 0; t < 14; t++) {
          const a = Math.random() * TAU, r = 140 + Math.random() * 200, x = fp.x + Math.cos(a) * r, z = fp.z + Math.sin(a) * r;
          const s = kind === 'heli' ? this.heliSpot(x, z) : this.runwaySpot(x, z);
          if (!s) continue;
          this.add(kind, s.x, s.z, s.yaw ?? Math.random() * TAU, { y: s.h });
          if (!this.airTold && !P.car) { this.airTold = true; GM.toast(`近くに${kind === 'heli' ? 'ヘリ' : '飛行機'}が止まっている（地図の ${kind === 'heli' ? 'H' : '✈'}）`, 3.5); }
          break;
        }
      }
    }
    // ヘリの砂ぼこり（地面・水の近くでローターが回っている）
    const fx = GM.effects;
    for (const c of this.list) {
      if (!c.heli || c.rotorK < 0.6 || c.alt > 18) continue;
      const b = c.body, gh = b.groundH, w = waterAt(b.pos.x, b.pos.z), wl = w && w.level > gh ? w.level : gh;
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
  drawCanopy(on, x, y, z, yaw, roll, dt) {
    this.chuteK = clamp(this.chuteK + (on ? dt * 1.6 : -dt * 3), 0, 1);
    const g = this.canopy, k = this.chuteK;
    g.visible = k > 0.01;
    if (!g.visible) return;
    const e = 1 - (1 - k) * (1 - k);
    g.scale.set(0.2 + 0.8 * e, 0.3 + 0.7 * e, 0.4 + 0.6 * e);
    g.position.set(x, y + 1.9 + 6.2 * e, z);
    g.rotation.set(on ? -0.12 : 0.4 * (1 - k), yaw, roll, 'YXZ');
  }
}
