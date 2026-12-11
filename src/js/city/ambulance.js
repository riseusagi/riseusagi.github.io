// 救急車: 近くで人が倒れると、サイレンを鳴らして駆けつけ、救急隊員 2 人が降りて手当てして生き返らせ、帰っていく
// 車は「カーゴ」（van）に白い塗装・赤い帯と十字・屋根の赤白の回転灯。プレイヤーが奪うこともできる
import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { CARS } from './cars.js';
import { findPath, navDrive } from './police.js';
import { heightAt, roadQuery, lanePoint, G } from './world.js';
import { randomLook } from './human.js';

const _lp = { x: 0, z: 0, dx: 0, dz: 1 };
const WHITE = 0xf2f3f1, RED = 0xd8161e;

export class Ambulance {
  constructor(GM) {
    this.GM = GM;
    this.list = [];   // 動いている救急車
    this.checkT = 3;  // 倒れた人をさがす間隔
    const em = (c, i) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.4 });
    this.mRed = new THREE.MeshStandardMaterial({ color: RED, roughness: 0.5 });
    this.mOn = [em(0xff1a24, 3.2), em(0xffffff, 2.6)];
    this.mOff = [em(0x5a0a0e, 0.2), em(0x8a8a8a, 0.1)];
    this.barGeo = new THREE.BoxGeometry(0.42, 0.14, 0.26);
    this.siren = null;
  }

  // 見た目（白い車体・赤い帯・十字・回転灯）
  livery(c) {
    const g = c.spec.geo, md = c.model;
    md.paint.color.setHex(WHITE); c.color = WHITE;
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); md.group.add(m); return m; };
    const len = g.zA - g.zD - 0.3, zc = (g.zA + g.zD) / 2 - 0.1;
    // 横の赤い帯
    const band = new THREE.BoxGeometry(0.02, 0.2, len);
    for (const s of [1, -1]) add(band, this.mRed, s * (g.W / 2 + 0.012), g.yBelt - 0.32, zc);
    // 横の十字
    const cv = new THREE.BoxGeometry(0.02, 0.62, 0.2), ch = new THREE.BoxGeometry(0.02, 0.2, 0.62);
    for (const s of [1, -1]) { const x = s * (g.W / 2 + 0.014), y = g.yBelt + 0.48, z = zc - 0.55; add(cv, this.mRed, x, y, z); add(ch, this.mRed, x, y, z); }
    // うしろの十字
    const bv = new THREE.BoxGeometry(0.18, 0.5, 0.02), bh = new THREE.BoxGeometry(0.5, 0.18, 0.02);
    add(bv, this.mRed, 0, g.yBelt + 0.35, -g.L / 2 - 0.015); add(bh, this.mRed, 0, g.yBelt + 0.35, -g.L / 2 - 0.015);
    // 屋根の回転灯（前に赤白、うしろに赤 2 つ）
    const y = g.roofH + 0.08;
    const lamps = [
      add(this.barGeo, this.mOff[0], 0.42, y, g.zA - 0.35), add(this.barGeo, this.mOff[1], -0.42, y, g.zA - 0.35),
      add(this.barGeo, this.mOff[0], 0.62, y, -g.L / 2 + 0.3), add(this.barGeo, this.mOff[0], -0.62, y, -g.L / 2 + 0.3),
    ];
    c.amb = { lamps, on: false, mode: 'go', path: null, pathT: 0, victim: null, medics: [], t: 0, stuckT: 0 };
  }
  setLamps(c, on, t) {
    const L = c.amb.lamps;
    if (!on) { L[0].material = this.mOff[0]; L[1].material = this.mOff[1]; L[2].material = this.mOff[0]; L[3].material = this.mOff[0]; return; }
    const a = Math.floor(t * 6) % 2 === 0, b = Math.floor(t * 9) % 2 === 0;
    L[0].material = a ? this.mOn[0] : this.mOff[0]; L[1].material = a ? this.mOff[1] : this.mOn[1];
    L[2].material = b ? this.mOn[0] : this.mOff[0]; L[3].material = b ? this.mOff[0] : this.mOn[0];
  }

  // 倒れた人のところへ 1 台出す
  dispatch(victim) {
    const GM = this.GM, fp = victim.pos, cam = GM.camera;
    for (let tries = 0; tries < 14; tries++) {
      const ang = Math.random() * Math.PI * 2, r = 110 + Math.random() * 90;
      const x = fp.x + Math.cos(ang) * r, z = fp.z + Math.sin(ang) * r;
      const rq = roadQuery(x, z, 25);
      if (!rq) continue;
      const fr = rq.s / G - Math.floor(rq.s / G);
      if (fr < 0.2 || fr > 0.8) continue;
      const dir = rq.tx * (fp.x - x) + rq.tz * (fp.z - z) >= 0 ? 1 : -1;
      lanePoint(rq.a, rq.i, rq.s, dir, 0, _lp);
      // 目の前には出さない
      const dd = Math.hypot(_lp.x - cam.position.x, _lp.z - cam.position.z);
      if (dd < 90) continue;
      let clear = true;
      for (const c of GM.allCars()) if ((c.body.pos.x - _lp.x) ** 2 + (c.body.pos.z - _lp.z) ** 2 < 14 * 14) { clear = false; break; }
      if (!clear) continue;
      const c = new Vehicle('van', CARS.van, { color: WHITE, scene: GM.scene, plateTex: GM.M.plateTex });
      c.spawn(_lp.x, heightAt(_lp.x, _lp.z), _lp.z, Math.atan2(_lp.dx, _lp.dz), 10);
      GM.world.add(c.body);
      c.assist.steer = false;
      this.livery(c);
      c.amb.victim = victim; c.amb.on = true;
      victim.ambTaken = true; victim.tag = victim.tag || 'victim'; // 運ばれるまで消さない
      this.list.push(c);
      return c;
    }
    return null;
  }
  remove(c) {
    const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1);
    for (const m of c.amb.medics) this.GM.peds.remove(m);
    if (c.amb.victim && c.amb.victim.tag === 'victim') c.amb.victim.tag = null;
    this.GM.world.remove(c.body); c.dispose();
  }
  // プレイヤーが乗った（救急車を奪った）
  detach(c) {
    const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1);
    const A = c.amb;
    for (const m of A.medics) { m.state = 'flee'; m.timer = 6; m.speed = 5; m.tag = null; m.threat.copy(this.GM.P.pos); }
    if (A.victim && A.victim.tag === 'victim') A.victim.tag = null;
    A.victim = null; A.medics = []; A.on = false;
    this.setLamps(c, false, 0);
    this.GM.traffic.adopt(c);
  }
  cars() { return this.list; }
  sirenCars() { return this.list.filter((c) => c.amb.on); }

  medicLook() {
    const l = randomLook();
    l.shirt = 0xeef0f0; l.pants = 0x24432f; l.shoes = 0x111111; l.jacket = false; l.sleeve = 0;
    if (l.hair === 3) l.hair = 0;
    return l;
  }

  update(dt) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos();
    // 近くで倒れている人をさがす（同時に 2 台まで）
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 2;
      if (this.list.length < 2) {
        for (const p of GM.peds.list) {
          if (p.state !== 'dead' || p.ambTaken || p.role === 'cop' || p.role === 'gang' || p.role === 'medic' || p.deadT < 5) continue;
          if (Math.hypot(p.pos.x - fp.x, p.pos.z - fp.z) > 160) continue;
          if (this.dispatch(p)) break;
        }
      }
    }
    for (const c of [...this.list]) this.updateCar(c, dt, fp);
    this.updateAudio(dt);
    void P;
  }

  updateCar(c, dt, fp) {
    const GM = this.GM, A = c.amb, b = c.body;
    A.t += dt;
    if (c.exploded || b.ax[1].y < 0.3) {
      // こわれた・ひっくり返った: 隊員は逃げる
      A.deadT = (A.deadT || 0) + dt;
      if (A.on) { A.on = false; this.setLamps(c, false, 0); for (const m of A.medics) { m.state = 'flee'; m.timer = 6; m.speed = 5; m.tag = null; } A.medics = []; }
      if (A.deadT > 4) { const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1); if (A.victim && A.victim.tag === 'victim') A.victim.tag = null; GM.traffic.adopt(c); }
      return;
    }
    this.setLamps(c, A.on, A.t);
    c.lights = GM.night > 0.45;
    const d = b.pos.distanceTo(fp);
    if (d > 450) { this.remove(c); return; }
    const V = A.victim;
    const I = c.input;
    if (A.mode === 'go') {
      if (!V || !GM.peds.list.includes(V) || A.t > 90) { A.mode = 'leave'; A.on = false; if (V && V.tag === 'victim') V.tag = null; return; }
      const dv = Math.hypot(V.pos.x - b.pos.x, V.pos.z - b.pos.z);
      A.pathT -= dt;
      if (A.pathT <= 0 || !A.path) {
        A.pathT = 2.5;
        const ah = c.speed > 3 ? 8 : 0;
        A.path = findPath(b.pos.x + b.ax[2].x * ah, b.pos.z + b.ax[2].z * ah, V.pos.x, V.pos.z, 2500);
      }
      // 近くまで来て道の上で止まったら（歩道へは乗り上げない）着いたことにする
      if (dv < 40 && c.speed < 1.5) A.slowT = (A.slowT || 0) + dt; else A.slowT = 0;
      if (dv < 13 || A.slowT > 1.5 || (dv < 60 && A.path && c.nav && c.nav.i >= A.path.length - 1 && c.speed < 3)) {
        // 着いた: 止まって隊員が降りる
        I.up = 0; I.down = c.vf > 0.5 ? 1 : 0; I.hand = c.speed < 1.5 ? 1 : 0; I.steer = 0;
        if (c.speed < 0.8) {
          A.mode = 'treat'; A.t2 = 0;
          for (const sd of [1, -1]) {
            const g = c.spec.geo, ax = b.ax[0], az = b.ax[2];
            const x = b.pos.x + ax.x * sd * (g.W / 2 + 0.6) - az.x * 1.6, z = b.pos.z + ax.z * sd * (g.W / 2 + 0.6) - az.z * 1.6;
            const m = GM.peds.add({ x, z, role: 'medic', state: 'goto', look: this.medicLook(), speed: 3.4, tag: 'medic', hp: 80,
              home: { x: V.pos.x + sd * 0.7, z: V.pos.z + 0.4 } });
            m.onArrive = (p) => { p.state = 'treat'; p.yaw = Math.atan2(V.pos.x - p.pos.x, V.pos.z - p.pos.z); };
            A.medics.push(m);
          }
        }
      } else if (A.path && A.path.length) {
        navDrive(c, A.path, dt, { vmax: 24, brakeAt: 10, avoid: GM.allCars(), strict: true });
        // 詰まったら少しバック（navDrive の中でも）
      } else { I.up = 0.4; I.down = 0; I.steer = 0; }
    } else if (A.mode === 'treat') {
      I.up = 0; I.down = 0; I.hand = 1; I.steer = 0;
      A.t2 += dt;
      const ok = A.medics.filter((m) => GM.peds.list.includes(m) && m.state !== 'dead' && m.state !== 'down' && m.state !== 'flee');
      if (!ok.length) { A.mode = 'leave'; A.on = false; return; }
      const treating = ok.filter((m) => m.state === 'treat');
      for (const m of treating) { m.person.crouch = 1; m.person.hands = 0.6 + Math.sin(A.t * 7 + m.pos.x) * 0.25; }
      if (treating.length) A.treatT = (A.treatT || 0) + dt;
      if (A.t2 > 25) A.treatT = 99; // 着けないときも打ち切る
      if (A.treatT > 6) {
        // 生き返った
        if (V && GM.peds.list.includes(V) && V.state === 'dead') {
          V.state = 'down'; V.timer = 1.2; V.hp = 50; V.deadT = 0;
          if (V.tag === 'victim') V.tag = null;
          GM.effects && GM.effects.glow && GM.effects.glow.emit(V.pos.x, V.pos.y + 0.5, V.pos.z, 0, 1.5, 0, 0.6, 1, 0.6, 0.8, 0.6, 1.4, 1, 0.8, 0);
        }
        for (const m of A.medics) {
          m.person.crouch = 0; m.person.hands = 0;
          m.state = 'goto'; m.home = new THREE.Vector3(b.pos.x - b.ax[2].x * 4.3, 0, b.pos.z - b.ax[2].z * 4.3); m.speed = 3.2;
          m.onArrive = (p) => { GM.peds.remove(p); A.medics = A.medics.filter((q) => q !== p); };
        }
        A.mode = 'back'; A.on = false;
      }
    } else if (A.mode === 'back') {
      I.up = 0; I.down = 0; I.hand = 1; I.steer = 0;
      A.medics = A.medics.filter((m) => GM.peds.list.includes(m));
      for (const m of A.medics) if (m.state === 'goto' && m.home) m.home.set(b.pos.x - b.ax[2].x * 4.3, 0, b.pos.z - b.ax[2].z * 4.3);
      A.t3 = (A.t3 || 0) + dt;
      if (!A.medics.length || A.t3 > 15) { for (const m of A.medics) GM.peds.remove(m); A.medics = []; A.mode = 'leave'; A.path = null; A.pathT = 0; }
    } else {
      // 帰る: 回転灯を消して、ふつうに走る車として流れに戻る（道の運転は交通 AI にまかせる）
      for (const m of A.medics) GM.peds.remove(m);
      A.medics = []; A.on = false; this.setLamps(c, false, 0);
      if (A.victim && A.victim.tag === 'victim') A.victim.tag = null;
      A.leaveT = (A.leaveT || 0) + dt;
      const onRoad = roadQuery(b.pos.x, b.pos.z, 5);
      if (onRoad || A.leaveT > 25) {
        const k = this.list.indexOf(c); if (k >= 0) this.list.splice(k, 1);
        GM.traffic.adoptDriving(c);
        return;
      }
      // 歩道などにいる: いちばん近い道へ出る
      A.pathT -= dt;
      if (A.pathT <= 0 || !A.path) {
        A.pathT = 3;
        const rq = roadQuery(b.pos.x, b.pos.z, 40);
        if (rq) { lanePoint(rq.a, rq.i, rq.s, rq.tx * b.ax[2].x + rq.tz * b.ax[2].z >= 0 ? 1 : -1, 0, _lp); A.path = [{ x: _lp.x, z: _lp.z }, { x: _lp.x + _lp.dx * 20, z: _lp.z + _lp.dz * 20 }]; }
      }
      if (A.path) navDrive(c, A.path, dt, { vmax: 6, avoid: GM.allCars(), strict: true });
    }
  }

  // サイレン（ピーポー: 960Hz と 770Hz を 0.65 秒ずつ）
  updateAudio() {
    const A = this.GM.audio;
    if (!A.ctx || A.ctx.state !== 'running') return;
    if (!this.siren) {
      const ctx = A.ctx;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 960;
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 962;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
      const g = ctx.createGain(); g.gain.value = 0;
      const g2 = ctx.createGain(); g2.gain.value = 0.18;
      const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 12; pan.rolloffFactor = 1.1;
      o.connect(f); o2.connect(g2).connect(f); f.connect(g).connect(pan).connect(A.master);
      o.start(); o2.start();
      this.siren = { o, o2, g, pan };
    }
    const S = this.siren, t = A.ctx.currentTime, fp = this.GM.focusPos();
    let near = null, nd = 1e9;
    for (const c of this.list) { if (!c.amb.on) continue; const d = c.body.pos.distanceTo(fp); if (d < nd) { nd = d; near = c; } }
    if (near) {
      const p = near.body.pos;
      if (S.pan.positionX) { S.pan.positionX.value = p.x; S.pan.positionY.value = p.y + 1.5; S.pan.positionZ.value = p.z; } else S.pan.setPosition(p.x, p.y + 1.5, p.z);
      const fr = (t % 1.3) < 0.65 ? 960 : 770;
      S.o.frequency.setTargetAtTime(fr, t, 0.008); S.o2.frequency.setTargetAtTime(fr * 1.002, t, 0.008);
      S.g.gain.setTargetAtTime(0.1, t, 0.1);
    } else S.g.gain.setTargetAtTime(0, t, 0.2);
  }
}
