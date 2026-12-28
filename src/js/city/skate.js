// スケボー: 乗り物（RIDES.board）として動く。こぐ・跳ぶ（オーリー）・板を回す・体を回す・つかむ・ふちを滑る（グラインド）・前輪を上げる（マニュアル）と、技の得点。
// 体（Body）はいつも進む向きを向いたまま。空中の回転や板の回転は見た目だけ（this.off / this.fl）で、着地のときに向きが合っていなければ転ぶ。
// グラインドできるのは、街にあるほとんどの箱（ベンチ・柵・花壇・手すり・塀）の、上の長いふち。専用の物は置かない
import * as THREE from 'three';
import { RIDES, EXTRA_RIDES, Bike, put, tube, mats, model, leg, wheelStep } from './aircraft.js';
import { groundAt } from './world.js';
import { clamp } from './noise.js';

const V = THREE.Vector3, PI = Math.PI;
const _p = new V(), _q = new THREE.Quaternion(), _Y = new V(0, 1, 0), _X = new V(1, 0, 0);
const wrap = (a) => a - 2 * PI * Math.round(a / (2 * PI));

// ---------------------------------------------------------------- 板の絵柄（乗り物の色の番号で区別する。オンラインでもそのまま伝わる）
export const DECKS = [
  { c: 0xd8b27a, name: '木目', bg: '#d8b27a', f: (g) => { g.strokeStyle = 'rgba(120,80,40,.35)'; g.lineWidth = 2; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(4 + i * 7, 0); g.bezierCurveTo(i * 7 + 9, 80, i * 7 - 3, 170, i * 7 + 5, 256); g.stroke(); } } },
  { c: 0xe63a2e, name: '赤い稲妻', bg: '#e63a2e', f: (g) => { g.fillStyle = '#ffd23a'; g.beginPath(); for (const [x, y] of [[40, 20], [12, 140], [32, 134], [20, 240], [56, 104], [36, 110], [52, 20]]) g.lineTo(x, y); g.fill(); } },
  { c: 0x1f6fe0, name: '青い波', bg: '#1f6fe0', f: (g) => { for (let k = 0; k < 5; k++) { g.fillStyle = ['#0c3f9a', '#48a0ff', '#e8f4ff', '#48a0ff', '#0c3f9a'][k]; g.beginPath(); g.moveTo(0, 60 + k * 32); for (let x = 0; x <= 64; x += 4) g.lineTo(x, 60 + k * 32 + Math.sin(x / 10 + k) * 10); g.lineTo(64, 78 + k * 32); g.lineTo(0, 78 + k * 32); g.fill(); } } },
  { c: 0x16181d, name: '市松', bg: '#16181d', f: (g) => { g.fillStyle = '#f2f2ee'; for (let y = 0; y < 16; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) g.fillRect(x * 16, y * 16, 16, 16); } },
  { c: 0x7a35c8, name: '星空', bg: '#3a1470', f: (g) => { g.fillStyle = '#ffe27a'; for (let i = 0; i < 22; i++) { const x = (i * 37) % 60 + 2, y = (i * 83) % 250 + 3, r = 2 + (i * 7) % 5; g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * PI / 5, q = k % 2 ? r * 0.45 : r; g.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q); } g.fill(); } } },
  { c: 0xff7a1a, name: '炎', bg: '#17171b', f: (g) => { for (const [col, h, o] of [['#e8301a', 170, 0], ['#ff8a1e', 125, 5], ['#ffd84a', 80, 9]]) { g.fillStyle = col; g.beginPath(); g.moveTo(0, 256); for (let x = 0; x <= 64; x += 8) g.lineTo(x, 256 - h * (0.45 + 0.55 * Math.abs(Math.sin(x * 0.19 + o))) * (x / 8 % 2 ? 1 : 0.62)); g.lineTo(64, 256); g.fill(); } } },
  { c: 0xffd54a, name: '金', bg: '#e0a820', f: (g) => { const q = g.createLinearGradient(0, 0, 64, 256); q.addColorStop(0, '#fff3b0'); q.addColorStop(0.35, '#d99a14'); q.addColorStop(0.55, '#ffe98a'); q.addColorStop(1, '#b87a0a'); g.fillStyle = q; g.fillRect(0, 0, 64, 256); }, metal: true },
];
export const deckOf = (c) => DECKS.find((d) => d.c === c) || DECKS[0];
export function drawDeck(d, w = 64, h = 256) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.scale(w / 64, h / 256); g.fillStyle = d.bg; g.fillRect(0, 0, 64, 256); d.f(g); return cv;
}
const texs = new Map();
const deckTex = (d) => { let t = texs.get(d.c); if (!t) { t = new THREE.CanvasTexture(drawDeck(d)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; texs.set(d.c, t); } return t; };

// 板: 前後が反り上がった細長い板（上はざらざらの黒、下は絵柄）と、車輪 4 つ
const HL = 0.41, HW = 0.105, TOP = 0.112;
function deckGeo(y0, th) {
  const g = new THREE.PlaneGeometry(HW * 2, HL * 2, 6, 24); g.rotateX(-PI / 2);
  const a = g.attributes.position;
  for (let i = 0; i < a.count; i++) {
    let x = a.getX(i); const z = a.getZ(i), e = Math.max(0, Math.abs(z) - 0.27);
    if (e > 0) x *= Math.sqrt(Math.max(0, 1 - (e / (HL - 0.27)) ** 2 * 0.985)); // 先は丸く
    a.setXYZ(i, x, y0 + e * e * 3.2 + (x / HW) ** 2 * 0.006, z);
  }
  if (th < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } }
  g.computeVertexNormals(); return g;
}
export function boardModel(color) {
  const M = mats(0xc9a06a), g = new THREE.Group(), D = deckOf(color);
  const bot = new THREE.MeshStandardMaterial({ map: deckTex(D), roughness: D.metal ? 0.25 : 0.45, metalness: D.metal ? 0.7 : 0.05 });
  const deck = new THREE.Group(); deck.position.y = 0.095; g.add(deck); // ここを中心に回す
  put(deck, deckGeo(TOP - 0.095, 1), new THREE.MeshStandardMaterial({ color: 0x1b1b1e, roughness: 0.98 }));
  put(deck, deckGeo(TOP - 0.108, -1), bot);
  const wm = new THREE.MeshStandardMaterial({ color: 0xf1ead8, roughness: 0.5 }), wheels = [];
  for (const z of [0.235, -0.235]) {
    put(deck, new THREE.BoxGeometry(0.05, 0.035, 0.07), M.metal, 0, -0.018, z);
    tube(deck, -0.085, -0.05, z, 0.085, -0.05, z, 0.011, M.metal);
    for (const s of [1, -1]) { const w = put(deck, new THREE.CylinderGeometry(0.037, 0.037, 0.036, 12), wm, s * 0.09, -0.058, z, 0, 0, PI / 2); wheels.push(w); }
  }
  M.paint = wm; // 塗装の仕組みは使わない
  return Object.assign(model(g, M, { deck, tires: wheels }, 0.41, -0.41, []), {});
}

const CG = 0.62;
RIDES.board = Object.assign({}, RIDES.bicycle, { name: 'スケボー', board: true, mass: 72, cgH: CG, maxV: 9,
  geo: Object.assign({}, RIDES.bicycle.geo, { L: 0.85, W: 0.5, wb: 0.5, wheelR: 0.12, roofH: 1.5, yCowl: 1.4, seatY: 0.12, seatZ: 0, boxY: 0.52, boxH: 0.24 }) });
RIDES.board.buildModel = boardModel;

// 板を回す技: roll 板の長い軸の回転（回）、yaw 横回転（回）
const FLIPS = { n: { name: 'キックフリップ', p: 100, roll: 1, yaw: 0 }, l: { name: 'ヒールフリップ', p: 110, roll: -1, yaw: 0 }, r: { name: 'ポップショービット', p: 90, roll: 0, yaw: 0.5 }, d: { name: 'トレフリップ', p: 220, roll: 1, yaw: 1 } };
const FLIP_T = 0.4, GRIND_MIN = 1.4;

export class Board extends Bike {
  constructor(color, scene, type = 'board') { // スノーボード・スキー（snow.js）も同じ仕組み
    super(type, color, scene);
    this.board = true; this.FL = FLIPS; this.FLT = FLIP_T; this.bicycle = true;
    Object.defineProperty(this, 'health', { get: () => 1000, set() {} });
    this.airT = 0; this.gndT = 0; this.off = 0; this.base = 0; this.spin = 0; this.fl = null; this.flN = 0; this.grabT = 0; this.grind = null; this.push = 0; this.pushT = 0;
    this.crouch = 0; this.airK = 0; this.manual = 0; this.manT = 0; this.charge = 0; this.combo = []; this.comboT = 0; this.wasHand = false; this.noGrind = 0; this.popT = 9; this.leftT = 0; this.rideT0 = 0; this.flSeen = 0; this.used = {};
  }
  // 足もとの高さ: 地面と、上に乗れる箱（ベンチ・花壇・屋上など）の高いほう。近くの箱は 0.06 秒ごとに集め直す
  groundFn(x, y, z) {
    const gi = groundAt(x, z, y + 0.6, false), GM = this.GM; if (!GM || !this.occupied) { this.gh = this.gh2 = gi.h; return gi; }
    if (!(this.time - this.nearT < 0.06)) {
      this.nearT = this.time; const L = this.near = this.near || []; L.length = 0; const p = this.body.pos;
      GM.chunks.queryStatics(p.x - 1.3, p.y - CG - 1.2, p.z - 1.3, p.x + 1.3, p.y - CG + 0.4, p.z + 1.3, (s) => { if (!s.pedOnly && !s.dead && s.ax[1].y > 0.75 && L.length < 24) L.push(s); });
    }
    let h = gi.h;
    for (const s of this.near) {
      const U = s.ax[1], tx = s.c.x + U.x * s.h[1], ty = s.c.y + U.y * s.h[1], tz = s.c.z + U.z * s.h[1], t = ty - (U.x * (x - tx) + U.z * (z - tz)) / U.y; if (t <= h || t > y + 0.3) continue;
      const dx = x - tx, dy = t - ty, dz = z - tz; if (Math.abs(dx * s.ax[0].x + dy * s.ax[0].y + dz * s.ax[0].z) < s.h[0] + 0.03 && Math.abs(dx * s.ax[2].x + dy * s.ax[2].y + dz * s.ax[2].z) < s.h[2] + 0.03) h = t;
    }
    this.gh2 = this.gh; this.gh = h; // 前後の車輪の下の高さ（見た目を沈めないため）
    if (h === gi.h) return gi; const o = this._gi || (this._gi = {}); Object.assign(o, gi); o.h = h; o.surf = 1; return o;
  }
  get mine() { return this.GM && this.GM.P.car === this; }
  add(n, p, key = n) { // 同じ技をくり返すと点が下がる
    if (!this.mine) return; const u = this.used[key] = (this.used[key] || 0) + 1;
    const e = { n, p: Math.round(p / (1 + (u - 1) * 0.5)) }; this.combo.push(e); this.comboT = 1.3; this.GM.skate && this.GM.skate.trick(e, key, this); return e;
  }
  bank() { if (this.combo.length && this.GM.skate && this.mine) this.GM.skate.bank(this.combo); this.combo = []; this.used = {}; }
  pop(v) {
    const b = this.body; b.v.y = Math.max(0, b.v.y) + v; this.airT = 0.0001; this.gndT = 0; this.popT = 0; this.spin = 0; this.inAir = true; this.y0 = b.pos.y; this.legs[0].contact = this.legs[1].contact = false;
    this.snd(0.09, 1500, 500, 0.5); this.snd(0.05, 3200, 1600, 0.25);
  }
  snd(d, f0, f1, g) { const A = this.GM && this.GM.audio; if (A && A.ctx && A.ctx.state === 'running' && this.body.pos.distanceToSquared(this.GM.camera.position) < 3600) A.noiseBurst(A.out(this.body.pos), A.ctx.currentTime, d, 'bandpass', f0, f1, 1.1, g); }

  step(dt) {
    this.time += dt; this.fallT = 0;
    { // 壁や柱に当たった: 1 歩のあいだに水平の速さが大きく変わったら転ぶ（当たりの力は何点かに分かれるので、力では測れない）
      const v = this.body.v, q = this.pv || (this.pv = new V()), d = Math.hypot(v.x - q.x, v.z - q.z); if (this.occupied && this.time - this.rideT0 > 0.15 && d > 4.2) this.crash(d + 1.5); else if (!this.occupied) this.rideT0 = this.time;
    }
    const b = this.body, I = this.input, up = b.ax[1], fwd = b.ax[2], left = b.ax[0];
    this.vf = b.v.dot(fwd); this.speed = b.v.length(); this.rpm = this.spec.idle; this.throttle = 0; this.gear = 1; this.popT += dt; this.noGrind -= dt;
    const on = this.occupied, hs = Math.hypot(b.v.x, b.v.z);
    if (!on) { this.leftT += dt; this.grind = null; this.inAir = false; this.fl = null; } else this.leftT = 0;
    // 体は起こしておく。坂では板が地面にそう
    const roll = Math.asin(clamp(left.y, -1, 1)), pit = Math.asin(clamp(fwd.y, -1, 1));
    b.w.addScaledVector(fwd, (-roll * 20 - b.w.dot(fwd)) * Math.min(1, dt * 30));
    if (this.grind) { this.grindStep(dt); this.pose(dt, on); this.pv.copy(b.v); return; }

    // ---- 車輪（跳んだ直後は地面を離れるまで支えない）
    let nG = 0; const hold = on && I.hand > 0 && !this.inAir;
    let drive = 0;
    const thr = on ? I.up : 0, maxV = I.wheelie ? 11.5 : this.spec.maxV;
    // こぐ: 0.75 秒ごとに地面を蹴る
    if (thr > 0.3 && !this.inAir && !hold && !this.manual && this.vf < maxV && this.vf > -1) { this.pushT = (this.pushT + dt / 0.75) % 1; this.push = Math.sin(clamp((this.pushT - 0.1) / 0.6, 0, 1) * PI); drive = this.push * (this.vf < 3 ? 620 : 430) * (I.wheelie ? 1.35 : 1); }
    else { this.pushT = 0; this.push = Math.max(0, this.push - dt * 6); }
    if (on && I.down > 0 && this.vf < 0.4 && !this.inAir) drive = this.vf > -1.6 ? -140 : 0;
    const brake = on ? (this.vf > 0.4 ? I.down : 0) : 0.05;
    const st = (on && !this.inAir ? I.steer : 0) * 0.42 / (1 + Math.max(0, this.vf) * 0.13); this.steerA = st;
    if (!(this.inAir && this.popT < 0.16)) for (const w of this.legs) if (wheelStep(this, w, dt, drive * 0.5, brake * w.m * 6, w.steer ? st : 0, 1.05, true)) nG++;
    if (nG) {
      const s = clamp(fwd.y, -0.5, 0.5); if (Math.abs(s) > 0.015 && hs < 17) b.v.addScaledVector(fwd, -9.81 * s * dt); // 下り坂で速くなる
      const lim = 9.6 / Math.max(1, Math.abs(this.vf)), wy = clamp(-this.vf * Math.tan(st) / 0.95, -lim, lim);
      b.w.addScaledVector(up, (wy - b.w.dot(up)) * Math.min(1, dt * 12));
      if (this.inAir) this.land(on);
      this.inAir = false; this.airT = 0; this.gndT += dt; this.y0 = b.pos.y;
    } else {
      this.airT += dt;
      if (this.airT > 0.14 && !this.inAir && on) { this.inAir = true; this.spin = 0; } // 段から飛び出した
      b.w.addScaledVector(left, (pit * 5 - b.w.dot(left)) * Math.min(1, dt * 6)); b.w.addScaledVector(up, -b.w.dot(up) * Math.min(1, dt * 10));
    }
    // ---- 跳ぶ: 押してためて、離すと跳ぶ
    if (hold && nG) { this.charge = Math.min(1, this.charge + dt / 0.35); this.wasHand = true; }
    else if (this.wasHand && nG && on) { this.wasHand = false; this.manual = 0; this.pop(3.5 + 1.8 * this.charge); this.charge = 0; }
    else if (!nG) { this.wasHand = false; this.charge = 0; }
    if (on && this.inAir) {
      // 体の回転
      const sp = I.steer * -6.6 * dt * (I.grab ? 1.12 : 1); this.off += sp; this.spin += sp;
      // 板の回転
      if (I.flipN !== this.flSeen && !this.fl) { this.flSeen = I.flipN; const k = I.down > 0.4 ? 'd' : I.steer < -0.4 ? 'l' : I.steer > 0.4 ? 'r' : 'n'; this.fl = { k, t: 0 }; this.snd(0.06, 2400, 900, 0.3); }
      if (this.fl) { this.fl.t += dt / FLIP_T; if (this.fl.t >= 1) { const f = FLIPS[this.fl.k]; this.fl = null; this.add(f.name, f.p); } }
      if (I.grab && !this.fl) this.grabT += dt;
      if (this.noGrind <= 0 && this.airT > 0.08 && hs > GRIND_MIN && b.v.y < 1.6) this.findRail();
    } else {
      this.flSeen = I.flipN || 0;
      // マニュアル: 前輪を上げて走る
      if (on && I.grab && nG && this.vf > 1.2 && !hold && this.push < 0.1) {
        if (!this.manual) { this.manT = 0; this.manE = null; } this.manual = 1; this.manT += dt;
        if (this.manT > 0.35 && !this.manE) this.manE = this.add('マニュアル', 40);
        if (this.manE && this.manT < 4) { this.manE.p += 55 * dt; this.comboT = 1.3; }
      } else this.manual = 0;
      if (this.combo.length && !this.manual) { this.comboT -= dt; if (this.comboT <= 0) this.bank(); }
    }
    if (on && (Math.abs(roll) > 0.9 || Math.abs(pit) > 1)) this.crash(7);
    this.pose(dt, on); this.pv.copy(b.v);
  }
  // 着地: 板が回りきっていない・体の向きが横のままなら転ぶ
  land(on) {
    const n = Math.round(this.off / PI), res = this.off - n * PI, air = this.airT;
    if (!on) { this.off = 0; return; }
    if (air < 0.12) { this.off = n * PI; return; }
    if (this.fl && this.fl.t > 0.85) { const f = this.FL[this.fl.k]; this.fl = null; this.add(f.name, f.p); }
    if (this.fl || Math.abs(res) > 0.95) { this.fl = null; this.crash(5.5); return; }
    this.airTricks();
    this.base = ((n % 2) + 2) % 2; this.off = this.base * PI + res; this.snd(0.12, 900, 300, 0.55);
    const v = Math.hypot(this.body.v.x, this.body.v.z); if (v > 1 && this.vf < 0) this.body.v.multiplyScalar(0.9);
  }
  airTricks() {
    const deg = Math.round(Math.abs(this.spin) / PI) * 180;
    if (this.grabT > 0.22) this.add('グラブ', 60 + Math.min(1.5, this.grabT) * 160);
    if (deg >= 180) this.add(String(deg), deg === 180 ? 80 : deg === 360 ? 240 : deg * 1.1, 'spin' + deg);
    if (!this.combo.length && this.popT < 3 && this.airT > 0.45) this.add('オーリー', 20);
    if (this.y0 - this.body.pos.y > 2.2) this.add('大ジャンプ', 60 + (this.y0 - this.body.pos.y) * 30);
    this.grabT = 0; this.spin = 0;
  }
  // 足もとの近くにある箱の、上の長いふちを探す
  findRail() {
    const b = this.body, cm = this.GM.chunks, fy = b.pos.y - CG, vx = b.v.x, vz = b.v.z, vl = Math.hypot(vx, vz); let best = null, bd = 0.5;
    cm.queryStatics(b.pos.x - 0.6, fy - 0.45, b.pos.z - 0.6, b.pos.x + 0.6, fy + 0.5, b.pos.z + 0.6, (s) => {
      if (s.pedOnly || s.dead || s.ax[1].y < 0.8) return;
      for (const k of [0, 2]) {
        if (s.h[k] < 0.6) continue;
        const D = s.ax[k], o = k === 0 ? 2 : 0, N = s.ax[o], dl = Math.hypot(D.x, D.z), cs = (D.x * vx + D.z * vz) / vl / dl; if (Math.abs(cs) < 0.6) continue;
        const thin = s.h[o] < 0.2, tx = s.c.x + s.ax[1].x * s.h[1], ty = s.c.y + s.ax[1].y * s.h[1], tz = s.c.z + s.ax[1].z * s.h[1];
        for (const e of thin ? [0] : [1, -1]) {
          const ex = tx + N.x * s.h[o] * e, ey = ty + N.y * s.h[o] * e, ez = tz + N.z * s.h[o] * e;
          const u = (b.pos.x - ex) * D.x + (fy - ey) * D.y + (b.pos.z - ez) * D.z; if (Math.abs(u) > s.h[k] - 0.05) continue;
          const px = ex + D.x * u, py = ey + D.y * u, pz = ez + D.z * u, d = Math.hypot(px - b.pos.x, pz - b.pos.z), dy = fy - py;
          if (d < bd && dy > -0.22 && dy < 0.34) { bd = d; best = { s, sg: Math.sign(cs), u, L: s.h[k], D, ex, ey, ez }; }
        }
      }
    });
    if (!best) return;
    // 地面とほとんど同じ高さのふちは使わない
    const gi = groundAt(b.pos.x, b.pos.z, best.ey + 0.3, false); if (best.ey + best.D.y * best.u - gi.h < 0.16) return;
    this.airTricks(); this.fl = null;
    const q = Math.round(this.off / (PI / 2)), slide = Math.abs(q % 2) === 1; // 板を横にして乗るとスライド
    this.offT = q * PI / 2; best.v = clamp(vl, 2.2, 14); best.t = 0; best.slide = slide; this.grind = best; this.inAir = true;
    best.e = this.add(slide ? 'ボードスライド' : '50-50 グラインド', slide ? 80 : 60); best.len = 0; this.snd(0.14, 2600, 1300, 0.6);
  }
  grindStep(dt) {
    const G = this.grind, b = this.body, I = this.input, D = G.D, sg = G.sg;
    G.t += dt; G.v += (-9.81 * D.y * sg - 0.55) * dt; G.u += sg * G.v * dt; G.len += G.v * dt; this.comboT = 1.3;
    if (G.e) G.e.p += 90 * dt;
    if (this.mine && this.GM.skate) this.GM.skate.grind(G.len);
    this.off += (this.offT - this.off) * Math.min(1, dt * 14);
    const tx = G.ex + D.x * G.u, ty = G.ey + D.y * G.u + CG, tz = G.ez + D.z * G.u, k = Math.min(1 / dt, 16);
    b.v.set(D.x * sg * G.v + clamp((tx - b.pos.x) * k, -5, 5), D.y * sg * G.v + clamp((ty - b.pos.y) * k, -5, 5) + 9.81 * dt, D.z * sg * G.v + clamp((tz - b.pos.z) * k, -5, 5));
    const want = Math.atan2(D.x * sg, D.z * sg), yaw = Math.atan2(b.ax[2].x, b.ax[2].z), e = wrap(want - yaw), pit = Math.asin(clamp(b.ax[2].y, -1, 1));
    b.w.addScaledVector(b.ax[1], (e * 10 - b.w.dot(b.ax[1])) * Math.min(1, dt * 25)); b.w.addScaledVector(b.ax[0], ((pit - Math.asin(clamp(D.y * sg, -1, 1))) * 8 - b.w.dot(b.ax[0])) * Math.min(1, dt * 20));
    // 火花とこすれる音
    G.sp = (G.sp || 0) - dt;
    if (G.sp <= 0 && this.GM.effects) { G.sp = 0.05; const fx = this.GM.effects.glow; for (let i = 0; i < 2; i++) fx.emit(tx, ty - CG + 0.03, tz, -D.x * sg * 2 + (Math.random() - 0.5) * 2, 0.6 + Math.random() * 1.6, -D.z * sg * 2 + (Math.random() - 0.5) * 2, 0.22, 0.05, 0.015, 5, 3.4, 1.3, 1, 1.2, -9.8); if ((G.n = (G.n || 0) + 1) % 2) this.snd(0.13, 2300, 1900, 0.28); }
    const jump = I.hand > 0 && G.t > 0.12 && !G.h; if (!(I.hand > 0)) G.h = false; else if (G.t <= 0.12) G.h = true;
    const end = Math.abs(G.u) > G.L + 0.05;
    if (jump || end || G.v < 0.7 || G.s.dead) {
      this.grind = null; this.airT = 0.02; this.spin = 0; this.grabT = 0; this.y0 = b.pos.y; this.noGrind = jump ? 0.22 : end ? 0.05 : 0.6; this.popT = 0; this.off = this.offT;
      b.v.set(D.x * sg * G.v, D.y * sg * G.v, D.z * sg * G.v); if (jump) { b.v.y += 4.1; this.snd(0.09, 1500, 500, 0.5); } else if (end) b.v.y += 1.1;
      else { const N = b.ax[0]; b.v.x += N.x * 1.4; b.v.z += N.z * 1.4; b.v.y += 1; }
      if (G.slide) this.off -= Math.sign(wrap(this.off)) * PI / 2; // 降りるときは自然に前向きへ
    }
  }
  crash(dv) { if (!this.occupied) return; this.thrown = Math.max(this.thrown, dv); this.grind = null; this.inAir = false; this.fl = null; if (this.combo.length && this.mine && this.GM.skate) this.GM.skate.lose(this.combo); this.combo = []; this.used = {}; }
  handleImpact() {
    const b = this.body; if (b.impact <= 0) return 0; const dv = b.impact / b.mass;
    return dv;
  }
  // 見た目の動き（しゃがみ・傾き・向きの戻り）
  pose(dt, on) {
    if (!this.inAir && !this.grind) this.off += (this.base * PI - this.off) * Math.min(1, dt * 12);
    const a = this.inAir && !this.grind ? 1 : 0, I = this.input;
    this.airK += (a - this.airK) * Math.min(1, dt * 9);
    const c = this.charge > 0 ? 0.35 + this.charge * 0.6 : this.grind ? 0.45 : a ? (I.grab && this.grabT > 0 ? 0.95 : 0.3) : this.gndT < 0.22 && this.combo.length ? 0.6 : on && I.wheelie && this.push < 0.05 ? 0.4 : 0.1;
    this.crouch += (c - this.crouch) * Math.min(1, dt * 11); this.grabK = (this.grabK || 0) + ((a && I.grab && !this.fl ? 1 : 0) - (this.grabK || 0)) * Math.min(1, dt * 11);
    this.manK = (this.manK || 0) + (this.manual - (this.manK || 0)) * Math.min(1, dt * 10);
    const yr = this.body.w.dot(this.body.ax[1]), l = a || this.grind ? 0 : clamp(-Math.atan(this.vf * yr / 9.81), -0.55, 0.55); this.lean += (l - this.lean) * Math.min(1, dt * 7);
    this.spinA += this.vf / 0.037 * dt;
    this.dispY = this.off; this.flA = this.fl ? this.fl.t : 0; this.flK = this.fl ? this.fl.k : ''; this.pushK = this.push;
  }
  // オンライン: 見た目の値だけ送る・受けとる
  pack() { const r = (v) => Math.round(v * 100) / 100; return [r(wrap(this.off)), r(this.crouch), r(this.airK), r(this.push), r(this.grabK || 0), r(this.manK || 0), this.fl ? 'nlrd'.indexOf(this.fl.k) + 1 : 0, this.fl ? r(this.fl.t) : 0]; }
  unpack(a, dt) {
    if (!Array.isArray(a) || a.length !== 8 || !a.every(Number.isFinite)) return;
    const k = Math.min(1, dt * 14), m = (n, v, lo, hi) => { this[n] = (this[n] || 0) + (clamp(v, lo, hi) - (this[n] || 0)) * k; };
    this.off = wrap(this.off + wrap(a[0] - this.off) * k); m('crouch', a[1], 0, 1); m('airK', a[2], 0, 1); m('push', a[3], 0, 1); m('grabK', a[4], 0, 1); m('manK', a[5], 0, 1);
    const f = a[6] ? 'nlrd'[(a[6] | 0) - 1] : ''; if (f && this.FL[f]) { if (!this.fl || this.fl.k !== f) this.fl = { k: f, t: a[7] }; else this.fl.t = Math.min(1, this.fl.t + dt / this.FLT); } else this.fl = null;
  }
  syncVisual(alpha) {
    this.syncBase(alpha, this.lean);
    if (!this.inAir && !this.grind && this.gh !== undefined && !this.remote) { const q = this.model.group.position, h = (this.gh + this.gh2) / 2; if (h - q.y > 0 && h - q.y < 0.4) q.y = h; } // 着地でばねが縮んでも板は地面の上
    const D = this.model.deck, m = this.manK || 0, pk = this.popT < 0.3 ? Math.sin(this.popT / 0.3 * PI) * 0.55 : 0; // 跳ぶ瞬間は後ろを蹴って先が上がる
    let y = this.off, r = 0; const f = this.fl && FLIPS[this.fl.k]; if (f) { const t = this.fl.t; r = f.roll * t * 2 * PI; y += f.yaw * t * 2 * PI; }
    _q.setFromAxisAngle(_Y, y); D.quaternion.copy(_q); if (pk || m) D.quaternion.premultiply(_q.setFromAxisAngle(_X, -(pk + m * 0.3)));
    if (r) D.rotateZ(r);
    D.position.y = 0.095 + (f ? Math.sin(this.fl.t * PI) * -0.1 : 0) + m * 0.07;
    for (const w of this.model.tires) w.rotation.x = this.spinA;
    this.model.headMat.emissiveIntensity = 0;
  }
  riderPose(ps) {
    const grp = this.model.group, f = this.body.ax[2], y = Math.atan2(f.x, f.z) + this.off;
    _p.set(0, TOP + 0.015 + (this.airK || 0) * 0.02 + (this.fl ? Math.sin(this.fl.t * PI) * 0.16 : 0), 0).applyQuaternion(grp.quaternion).add(grp.position);
    ps.x = _p.x; ps.y = _p.y; ps.z = _p.z; ps.yaw = y - PI / 2; ps._roll = 0;
    const S = ps.sk || (ps.sk = {}); S.m = 0; S.q = null; S.c = this.crouch; S.air = this.airK; S.push = this.push; S.l = this.lean * Math.cos(this.off); S.grab = this.grabK || 0; S.look = Math.cos(this.off);
    ps.sit = 0; ps.bike = 3; ps.speed = 0; ps.air = 0; ps.lie = 0; ps.crouch = 0; ps.gun = 0; ps.aim = 0; ps.chute = 0; ps.steer = 0; ps.swim = 0; ps.climb = 0;
  }
}
EXTRA_RIDES.board = Board;

// ---------------------------------------------------------------- 得点の表示と記録（自分のぶんだけ）
export class Skate {
  constructor(GM, box) {
    this.GM = GM; this.run = 0; this.runT = 0; this.shown = '';
    this.el = document.createElement('div'); this.el.className = 'oc-skate'; this.el.hidden = true; this.el.innerHTML = '<b></b><span></span>'; box.appendChild(this.el);
  }
  get st() { return this.GM.stat; }
  trick(e, key) { const S = this.st; S.tr ||= {}; S.tr[key] = (S.tr[key] || 0) + 1; S.trN = (S.trN || 0) + 1; }
  grind(m) { const S = this.st; if (m > (S.grind || 0)) S.grind = Math.round(m * 10) / 10; }
  bank(L) {
    const sum = L.reduce((a, e) => a + e.p, 0), pts = Math.round(sum) * L.length, S = this.st, CS = this.GM.CS, pay = Math.min(3000, Math.round(pts / 20) * 2);
    this.GM.addMoney(pay); S.trSum = (S.trSum || 0) + pts;
    const rec = pts > (S.skBest || 0); if (rec) S.skBest = pts;
    this.flash(`${pts.toLocaleString()} 点${rec && pts >= 500 ? '　自己ベスト！' : ''}`, `+¥${pay.toLocaleString()}`, 'ok', 2); void CS;
  }
  lose() { this.flash('転んだ…', '点数なし', 'ng', 1.8); }
  flash(a, b, cls, sec) { this.el.className = 'oc-skate ' + cls; this.el.children[0].textContent = a; this.el.children[1].textContent = b; this.el.hidden = false; this.t = sec; this.shown = ''; }
  update(dt) {
    const c = this.GM.P.car, L = c && c.board ? c.combo : null;
    if (L && L.length) {
      const names = L.slice(-4).map((e) => e.n).join(' + '), s = `${L.length > 4 ? '… + ' : ''}${names}|${Math.round(L.reduce((a, e) => a + e.p, 0)).toLocaleString()} × ${L.length}`;
      if (s !== this.shown) { this.shown = s; const [a, b] = s.split('|'); this.el.className = 'oc-skate'; this.el.children[0].textContent = b; this.el.children[1].textContent = a; this.el.hidden = false; } this.t = 0.05;
    } else if (this.t > 0) { this.t -= dt; if (this.t <= 0) { this.el.hidden = true; this.shown = ''; } }
  }
}
