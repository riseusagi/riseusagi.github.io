// ボート（水上バイク・モーターボート）。Vehicle と同じように乗れる。水の上では浮力・推進・舵、陸では船体で止まる
import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { Body } from './physics.js';
import { waterAt, heightAt } from './world.js';

const V = THREE.Vector3;
const _w = new V(), _vv = new V(), _f = new V();
const T = (p) => p;

function boatModel(spec, color) {
  const g = spec.geo, group = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.15 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f1ee, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.7 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x223040, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.45 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 0 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x661111, emissive: 0xff2a1a, emissiveIntensity: 0 });
  const revMat = new THREE.MeshStandardMaterial({ color: 0x334433, emissive: 0x33ff55, emissiveIntensity: 0 });
  const L = g.L, W = g.W, H = g.hullH;
  // 上から見た船体の形（へさきがとがる）。y が前後（後で回して +Z が前）
  const outline = (w, l) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, l / 2);
    s.lineTo(w / 2, l / 2);
    s.lineTo(w / 2, -l * 0.12);
    s.quadraticCurveTo(w / 2, -l * 0.42, 0, -l / 2);
    s.quadraticCurveTo(-w / 2, -l * 0.42, -w / 2, -l * 0.12);
    s.closePath();
    return s;
  };
  const slab = (w, l, y0, y1, mat, bevel = 0.05) => {
    const geo = new THREE.ExtrudeGeometry(outline(w, l), { depth: y1 - y0, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 10 });
    geo.rotateX(-Math.PI / 2); geo.translate(0, y0, 0);
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; group.add(m);
    return m;
  };
  slab(W * 0.82, L * 0.94, 0.02, H * 0.45, dark, 0.04);          // 船底（喫水線より下は黒）
  slab(W, L, H * 0.42, H, paint, 0.05);                            // 船体
  slab(W * 0.9, L * 0.92, H, H + 0.04, white, 0);                  // デッキ
  const box = (w, h, l, x, y, z, mat, rx = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
    m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; group.add(m); return m;
  };
  if (g.jet) {
    // 水上バイク: シート・ハンドル
    const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 1.0, 4, 10), dark);
    seat.rotation.x = Math.PI / 2; seat.position.set(0, H + 0.2, -0.35); seat.castShadow = true; group.add(seat);
    box(0.5, 0.35, 0.55, 0, H + 0.2, 0.55, paint, -0.4);
    box(0.7, 0.05, 0.06, 0, H + 0.52, 0.42, dark);
    box(0.12, 0.08, 0.06, 0, H + 0.42, 0.95, headMat);
    box(0.25, 0.06, 0.04, 0, H + 0.12, -L / 2 + 0.05, tailMat);
  } else {
    // モーターボート: 操縦席・風よけ・座席・手すり
    box(0.8, 0.75, 0.6, 0.45, H + 0.4, 0.1, white);
    const ws = box(W * 0.86, 0.5, 0.05, 0, H + 0.6, 0.55, glass, -0.5);
    void ws;
    box(0.55, 0.42, 0.5, 0.45, H + 0.21, -0.55, dark); // 運転席
    box(W * 0.8, 0.35, 0.7, 0, H + 0.2, -1.2, dark);
    box(W * 0.8, 0.55, 0.15, 0, H + 0.4, -1.55, dark);
    for (const sx of [-1, 1]) box(0.04, 0.04, L * 0.55, sx * (W / 2 - 0.08), H + 0.35, 0.6, white);
    box(0.14, 0.08, 0.06, 0, H + 0.12, L / 2 - 0.25, headMat);
    box(0.3, 0.06, 0.04, 0, H + 0.12, -L / 2 + 0.03, tailMat);
    box(0.5, 0.6, 0.45, 0, H * 0.7, -L / 2 - 0.12, dark); // 船外機
  }
  return { group, paint, headMat, tailMat, revMat, shape: { zF: L / 2, zR: -L / 2 }, deform: [], detail: [], wheels: [] };
}

export const BOATS = {
  jetski: {
    name: '水上バイク', boat: true,
    geo: { L: 3.1, W: 1.15, hullH: 0.55, wb: 2.0, wheelR: 0.3, wheelW: 0.2, track: 1.0, clear: 0.1,
      yNose: 0.55, yCowl: 0.95, yBelt: 0.6, roofH: 1.05, zA: 0.3, zB: -0.35, zC: -0.8, zD: -1.2, tumble: 0.8, sporty: true, jet: true,
      thrust: 2700, maxV: 24, turn: 1.45 },
    mass: 420, cgH: 0.3, frontW: 0.5, k: [20000, 20000], c: [1500, 1500], rest: 0.2, arb: [0, 0],
    mu: 1, torque: T([[800, 90], [7500, 110]]), idle: 1500, redline: 7600, gears: [1], final: 1, drive: 0, ieng: 0.1,
    brake: [0, 0], hand: 0, cda: 0.5, cl: 0, steer: 0.5, roll: 1, cyl: 3, tone: 1.25,
  },
  motorboat: {
    name: 'モーターボート', boat: true,
    geo: { L: 5.8, W: 2.15, hullH: 0.85, wb: 3.5, wheelR: 0.3, wheelW: 0.2, track: 1.6, clear: 0.1,
      yNose: 0.8, yCowl: 1.35, yBelt: 0.9, roofH: 1.7, zA: 0.6, zB: -0.2, zC: -1.0, zD: -1.8, tumble: 0.8, jet: false,
      thrust: 7600, maxV: 21, turn: 0.9 },
    mass: 1450, cgH: 0.42, frontW: 0.5, k: [40000, 40000], c: [3000, 3000], rest: 0.2, arb: [0, 0],
    mu: 1, torque: T([[800, 200], [6000, 260]]), idle: 800, redline: 6000, gears: [1], final: 1, drive: 0, ieng: 0.2,
    brake: [0, 0], hand: 0, cda: 0.8, cl: 0, steer: 0.5, roll: 1, cyl: 6, tone: 0.8,
  },
};
for (const k in BOATS) BOATS[k].buildModel = function (color) { return boatModel(this, color); };

export class Boat extends Vehicle {
  constructor(type, color, scene) {
    const spec = BOATS[type];
    super(type, spec, { color, scene });
    this.boat = true;
    const g = spec.geo, m = spec.mass, L = g.L, W = g.W, H = g.hullH;
    // 当たり判定: 船体 1 つ（地面にも当たる）
    const shapes = [{ c: new V(0, H / 2 - this.cgH, 0), h: new V(W / 2 * 0.95, H / 2, L / 2 * 0.95) }];
    const inertia = new V(m / 12 * (L * L + H * H), m / 12 * (L * L + W * W), m / 12 * (W * W + H * H));
    this.body = new Body({ mass: m, shapes, inertia, friction: 0.5, restitution: 0.15, kind: 'vehicle' });
    this.body.userData = this;
    this.comZ = 0;
    // 浮力をはかる点（船底）
    this.bpts = [];
    for (const z of [-0.42, -0.14, 0.14, 0.38]) for (const x of [-0.38, 0.38]) this.bpts.push(new V(x * W, 0.05 - this.cgH, z * L));
    const draft = 0.22 + H * 0.12;
    this.kB = m * 9.81 / (this.bpts.length * draft);
    this.cB = 2 * Math.sqrt(this.kB * m / this.bpts.length) * 0.35;
    this.wet = 0;
  }
  maxSteer() { return 0.5; }
  // 陸に乗り上げたら近くの水に戻す
  toWater() {
    const b = this.body, f = b.ax[2];
    for (let r = 0; r <= 48; r += 3) for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2, x = b.pos.x + Math.cos(a) * r, z = b.pos.z + Math.sin(a) * r;
      const q = waterAt(x, z);
      if (!q || q.level - heightAt(x, z) < 1.1) continue;
      this.spawn(x, q.level - 0.36, z, r > 0 ? Math.atan2(x - b.pos.x, z - b.pos.z) : Math.atan2(f.x, f.z), 0);
      return true;
    }
    return false;
  }
  step(dt) {
    this.time += dt;
    const b = this.body, sp = this.spec, g = sp.geo, I = this.input;
    const fwd = b.ax[2], left = b.ax[0], up = b.ax[1];
    this.vf = b.v.dot(fwd); this.speed = b.v.length();
    const thr = this.engineDead ? 0 : I.up, rev = this.engineDead ? 0 : I.down;
    this.throttle = thr; this.brake = 0; this.gear = this.vf < -0.5 && rev > 0 ? -1 : 1;
    // 浮力（波でゆれる。速いとへさきが上がる）
    let wet = 0;
    const t = this.time;
    for (let k = 0; k < this.bpts.length; k++) {
      const p = this.bpts[k];
      b.localToWorld(p.x, p.y, p.z, _w);
      const q = waterAt(_w.x, _w.z);
      if (!q) continue;
      const amp = q.kind === 1 ? 0.16 : 0.05;
      const lvl = q.level + amp * Math.sin(t * 1.4 + _w.x * 0.21 + _w.z * 0.13) + amp * 0.5 * Math.sin(t * 2.3 - _w.z * 0.37);
      let d = lvl - _w.y;
      if (p.z > 0) d += Math.min(14, Math.max(0, this.vf)) * 0.016 * (p.z / g.L * 2); // 速いとへさきが上がる
      if (d <= 0) continue;
      wet++;
      b.velAt(_w.x, _w.y, _w.z, _vv);
      const F = Math.min(d, 0.9) * this.kB - _vv.y * this.cB;
      if (F > 0) b.addForceAtPoint(0, F, 0, _w.x, _w.y, _w.z);
    }
    const inW = wet / this.bpts.length;
    this.wet = inW;
    if (inW > 0.05) {
      // 推進（水平に）
      _f.set(fwd.x, 0, fwd.z).normalize();
      const thrust = (thr * g.thrust - rev * g.thrust * 0.45) * Math.min(1, inW * 1.6);
      b.localToWorld(0, -this.cgH + 0.1, -g.L * 0.42, _w);
      b.addForceAtPoint(_f.x * thrust, 0, _f.z * thrust, _w.x, b.pos.y, _w.z);
      // 水の抵抗（前後は速さの 2 乗、横はキールで強く）
      const cd = g.thrust / (g.maxV * g.maxV);
      const vl = b.v.dot(left);
      const drag = -this.vf * Math.abs(this.vf) * cd - this.vf * sp.mass * 0.08;
      b.addForceAtPoint(_f.x * drag, 0, _f.z * drag, b.pos.x, b.pos.y, b.pos.z);
      const kl = Math.min(1, dt * 2.6 * inW);
      b.v.addScaledVector(left, -vl * kl);
      // 舵: 速さに応じて向きが変わる（後進では逆）
      const sgn = this.vf < -0.5 ? -1 : 1;
      const yawT = -I.steer * g.turn * (0.25 + 0.75 * Math.min(1, Math.abs(this.vf) / 7)) * sgn;
      const wy = b.w.dot(up);
      b.w.addScaledVector(up, (yawT - wy) * Math.min(1, dt * 3.2 * inW));
      // 曲がるときは内側に傾く・ゆれは水がおさえる
      const rollW = b.w.dot(fwd);
      b.w.addScaledVector(fwd, (I.steer * Math.min(1, Math.abs(this.vf) / 12) * 0.5 - rollW) * Math.min(1, dt * 1.2 * inW) * 0.5);
      b.w.multiplyScalar(1 - Math.min(0.5, dt * 0.9 * inW));
      // ひっくり返っても戻る（起き上がり）
      if (up.y < 0.7) b.w.addScaledVector(_w.set(up.z, 0, -up.x), dt * 4);
    }
    // エンジン音用の回転数
    const load = Math.max(thr, rev * 0.6);
    this.rpm = sp.idle + (sp.redline - sp.idle) * Math.min(1, load * 0.55 + Math.abs(this.vf) / g.maxV * 0.5);
    b.impact = Math.max(0, b.impact);
  }
  handleImpact() {
    const b = this.body;
    if (b.impact <= 0) return 0;
    const dv = b.impact / b.mass;
    if (dv > 3 && this.time - this.lastDent > 0.1) { this.lastDent = this.time; this.health = Math.max(0, this.health - (dv - 3) * 22); if (this.health <= 0) this.engineDead = true; }
    return dv;
  }
  repair() { this.health = 1000; this.engineDead = false; }
  setLod() {}
  setHD() {}
  syncVisual(alpha) {
    const b = this.body, grp = this.model.group;
    grp.position.lerpVectors(b.prevPos, b.pos, alpha);
    grp.quaternion.slerpQuaternions(b.prevQ, b.q, alpha);
    grp.position.addScaledVector(_w.set(0, -this.cgH, 0).applyQuaternion(grp.quaternion), 1);
    const night = this.lights;
    this.model.headMat.emissiveIntensity = night ? 3 : 0;
    this.model.tailMat.emissiveIntensity = night ? 1.4 : 0.3;
  }
  dispose() {
    this.scene.remove(this.model.group); this._imp = false;
    this.model.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  }
}
