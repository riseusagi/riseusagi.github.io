// 空を飛ぶ乗り物（ヘリ・小型飛行機）と二輪（バイク・自転車）。
// どれも Vehicle を継承するので、乗る・降りる・壊れる・燃える・爆発は車と同じしくみ。物理（Body）は自前の形と力で動かす
import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { Body } from './physics.js';
import { groundAt } from './world.js';
import { clamp } from './noise.js';

const V = THREE.Vector3;
const _w = new V(), _v = new V(), _n = new V(), _a = new V(), _q = new THREE.Quaternion(), _Z = new V(0, 0, 1);

// ---------------------------------------------------------------- 見た目の部品
function mats(color) {
  return {
    paint: new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.2 }),
    white: new THREE.MeshStandardMaterial({ color: 0xedeee9, roughness: 0.45, metalness: 0.1 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1c1e23, roughness: 0.6, metalness: 0.2 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.3, metalness: 0.85 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x121315, roughness: 0.92 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x23323f, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.55 }),
    headMat: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 0 }),
    tailMat: new THREE.MeshStandardMaterial({ color: 0x661111, emissive: 0xff2a1a, emissiveIntensity: 0.3 }),
    revMat: new THREE.MeshStandardMaterial({ color: 0x334433, emissive: 0x33ff55, emissiveIntensity: 0 }),
  };
}
// 細かい部品（DET.on のあいだに作った物）は影を落とさず、遠くでは外す（Vehicle.setLod）
const DET = { on: false, list: null };
function put(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = !DET.on; m.receiveShadow = !DET.on;
  parent.add(m);
  if (DET.on && DET.list) DET.list.push(m);
  return m;
}
function detail(list, f) { DET.on = true; DET.list = list; f(); DET.on = false; DET.list = null; }
// 2 点を結ぶ丸い棒
function tube(parent, ax, ay, az, bx, by, bz, r, mat) {
  const a = new V(ax, ay, az), b = new V(bx, by, bz), L = a.distanceTo(b);
  const m = put(parent, new THREE.CylinderGeometry(r, r, L, 8), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new V(0, 1, 0), b.sub(a).normalize());
  return m;
}
function model(group, M, extra, zF, zR, det = []) {
  return Object.assign({ group, paint: M.paint, headMat: M.headMat, tailMat: M.tailMat, revMat: M.revMat, shape: { zF, zR }, deform: [], detail: det, wheels: [] }, extra);
}

// ヘリ（小型の民間機）。原点はスキッドの下、+Z が前
function heliModel(color) {
  const M = mats(color), g = new THREE.Group();
  const cab = put(g, new THREE.SphereGeometry(1, 24, 16), M.paint, 0, 1.42, 0.3); cab.scale.set(0.95, 0.9, 1.55);
  const ws = put(g, new THREE.SphereGeometry(1.012, 24, 16, Math.PI / 2 - 0.85, 1.7, 0.32, 1.25), M.glass, 0, 1.42, 0.3); ws.scale.copy(cab.scale);
  for (const ph of [2.45, 0.12]) { const sw = put(g, new THREE.SphereGeometry(1.012, 12, 10, ph, 0.6, 0.55, 0.75), M.glass, 0, 1.42, 0.3); sw.scale.copy(cab.scale); }
  put(g, new THREE.BoxGeometry(1.25, 0.32, 2.1), M.white, 0, 0.78, 0.1);              // 下の白い帯
  put(g, new THREE.BoxGeometry(0.75, 0.42, 1.35), M.paint, 0, 2.22, -0.35);           // エンジンのこぶ
  put(g, new THREE.CylinderGeometry(0.3, 0.12, 4.7, 12), M.paint, 0, 1.68, -3.25, Math.PI / 2); // テールブーム
  put(g, new THREE.BoxGeometry(0.07, 1.15, 0.8), M.paint, 0, 2.2, -5.45, -0.35);      // 縦の尾翼
  put(g, new THREE.BoxGeometry(1.6, 0.06, 0.38), M.paint, 0, 1.68, -4.55);            // 水平の尾翼
  const tailRotor = new THREE.Group(); tailRotor.position.set(0.2, 2.25, -5.6); g.add(tailRotor);
  put(tailRotor, new THREE.BoxGeometry(0.03, 1.25, 0.12), M.dark);
  put(tailRotor, new THREE.BoxGeometry(0.03, 0.12, 1.25), M.dark);
  put(g, new THREE.CylinderGeometry(0.09, 0.11, 0.55, 10), M.metal, 0, 2.62, 0);      // マスト
  const rotor = new THREE.Group(); rotor.position.set(0, 2.9, 0); g.add(rotor);
  put(rotor, new THREE.CylinderGeometry(0.22, 0.22, 0.12, 12), M.metal);
  for (const s of [1, -1]) put(rotor, new THREE.BoxGeometry(0.3, 0.035, 4.45), M.dark, 0, 0, s * 2.3);
  const discMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(4.55, 40), discMat); disc.rotation.x = -Math.PI / 2; disc.position.y = 2.9; g.add(disc);
  const det = [];
  for (const s of [1, -1]) put(g, new THREE.CylinderGeometry(0.055, 0.055, 3.1, 8), M.metal, s * 0.88, 0.07, 0.25, Math.PI / 2);
  detail(det, () => {
    for (const s of [1, -1]) {
      tube(g, s * 0.88, 0.07, -0.45, s * 0.55, 0.72, -0.45, 0.045, M.metal);
      tube(g, s * 0.88, 0.07, 1.0, s * 0.55, 0.72, 1.0, 0.045, M.metal);
    }
    put(g, new THREE.BoxGeometry(0.18, 0.1, 0.08), M.headMat, 0, 0.75, 1.72);
    put(g, new THREE.SphereGeometry(0.07, 8, 6), M.tailMat, 0, 2.82, -5.5);
    put(g, new THREE.BoxGeometry(0.07, 0.55, 0.5), M.paint, 0, 1.3, -5.45, 0.4);
  });
  return model(g, M, { rotor, disc, tailRotor }, 1.85, -5.7, det);
}

// 小型飛行機（高翼の単発機）。原点は車輪の下、+Z が前
function planeModel(color) {
  const M = mats(color), g = new THREE.Group(), det = [];
  put(g, new THREE.BoxGeometry(1.15, 1.2, 2.7), M.white, 0, 1.5, 0.55);                // 客室
  put(g, new THREE.BoxGeometry(1.17, 0.18, 2.72), M.paint, 0, 1.18, 0.55);             // 帯
  put(g, new THREE.BoxGeometry(1.18, 0.48, 1.55), M.glass, 0, 1.82, 0.62);             // 横の窓
  put(g, new THREE.BoxGeometry(1.02, 0.55, 0.06), M.glass, 0, 1.86, 1.85, -0.95);     // 前の窓
  put(g, new THREE.CylinderGeometry(0.44, 0.58, 1.05, 16), M.white, 0, 1.42, 2.4, Math.PI / 2); // エンジン
  put(g, new THREE.ConeGeometry(0.17, 0.38, 12), M.paint, 0, 1.42, 3.08, Math.PI / 2); // スピナー
  const prop = new THREE.Group(); prop.position.set(0, 1.42, 3.02); g.add(prop);
  put(prop, new THREE.BoxGeometry(0.13, 1.9, 0.05), M.dark);
  const pdMat = new THREE.MeshBasicMaterial({ color: 0x202020, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const pdisc = new THREE.Mesh(new THREE.CircleGeometry(0.96, 28), pdMat); pdisc.position.set(0, 1.42, 3.0); g.add(pdisc);
  put(g, new THREE.CylinderGeometry(0.58, 0.16, 4.4, 14), M.white, 0, 1.6, -2.95, Math.PI / 2 - 0.04); // 胴体の後ろ
  put(g, new THREE.BoxGeometry(0.3, 0.14, 4.0), M.paint, 0, 1.25, -2.6, -0.06);
  for (const s of [1, -1]) {
    put(g, new THREE.BoxGeometry(5.5, 0.13, 1.5), M.white, s * 2.8, 2.2 + 0.05, 0.45, 0, 0, s * 0.035); // 主翼
    put(g, new THREE.BoxGeometry(0.4, 0.15, 1.5), M.paint, s * 5.45, 2.36, 0.45, 0, 0, s * 0.035);
    detail(det, () => {
      tube(g, s * 0.55, 1.05, 0.5, s * 2.7, 2.12, 0.5, 0.045, M.white);                    // 支柱
      tube(g, s * 0.45, 0.95, -0.3, s * 1.2, 0.3, -0.4, 0.05, M.white);                     // 主脚
    });
    put(g, new THREE.CylinderGeometry(0.3, 0.3, 0.17, 14), M.rubber, s * 1.22, 0.3, -0.4, 0, 0, Math.PI / 2);
  }
  put(g, new THREE.BoxGeometry(3.6, 0.08, 0.85), M.white, 0, 1.68, -4.85);             // 水平尾翼
  put(g, new THREE.BoxGeometry(0.08, 1.45, 1.1), M.paint, 0, 2.35, -4.95, 0.38);       // 垂直尾翼
  put(g, new THREE.CylinderGeometry(0.27, 0.27, 0.14, 14), M.rubber, 0, 0.27, 2.3, 0, 0, Math.PI / 2);
  detail(det, () => {
    tube(g, 0, 1.0, 2.3, 0, 0.3, 2.3, 0.05, M.metal);                                   // 前脚
    put(g, new THREE.SphereGeometry(0.07, 8, 6), M.tailMat, 5.62, 2.42, 0.45);         // 左の翼端（赤）
    put(g, new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0x33ff66 }), -5.62, 2.42, 0.45);
    put(g, new THREE.BoxGeometry(0.2, 0.08, 0.06), M.headMat, 0, 1.08, 2.85);
  });
  return model(g, M, { prop, pdisc }, 3.25, -5.5, det);
}

// 車輪（輪と中心）。X 軸まわりに回す
function wheel(parent, R, w, M, bicycle) {
  const grp = new THREE.Group(); parent.add(grp);
  put(grp, new THREE.TorusGeometry(R - (bicycle ? 0.02 : 0.06), bicycle ? 0.022 : 0.065, 8, 26), M.rubber, 0, 0, 0, 0, Math.PI / 2);
  if (bicycle) {
    put(grp, new THREE.CylinderGeometry(0.035, 0.035, 0.1, 8), M.metal, 0, 0, 0, 0, 0, Math.PI / 2);
    for (let k = 0; k < 4; k++) put(grp, new THREE.BoxGeometry(0.008, R * 2 - 0.06, 0.008), M.metal, 0, 0, 0, k * Math.PI / 4);
  } else {
    put(grp, new THREE.CylinderGeometry(R * 0.62, R * 0.62, w * 0.7, 18), M.dark, 0, 0, 0, 0, 0, Math.PI / 2);
    put(grp, new THREE.CylinderGeometry(R * 0.2, R * 0.2, w * 0.9, 10), M.metal, 0, 0, 0, 0, 0, Math.PI / 2);
  }
  return grp;
}
// バイク（オートバイ）。ハンドルの部品（steer）は前の車軸が原点で、キャスター角ぶん後ろへ傾けて Y 軸で切る
function motoModel(color) {
  const M = mats(color), g = new THREE.Group(), R = 0.32, det = [];
  const rear = wheel(g, R, 0.16, M); rear.position.set(0, R, -0.71);
  const steer = new THREE.Group(); steer.position.set(0, R, 0.71); steer.rotation.x = -0.42; g.add(steer);
  const front = wheel(steer, R, 0.12, M);
  for (const s of [1, -1]) tube(steer, s * 0.09, 0, 0, s * 0.09, 0.72, 0, 0.035, M.metal);
  tube(steer, -0.36, 0.8, -0.03, 0.36, 0.8, -0.03, 0.022, M.dark);
  put(steer, new THREE.SphereGeometry(0.1, 12, 8), M.headMat, 0, 0.58, 0.12);
  put(steer, new THREE.BoxGeometry(0.16, 0.05, 0.5), M.paint, 0, R + 0.06, 0, 0.1);
  put(g, new THREE.BoxGeometry(0.36, 0.26, 0.6), M.paint, 0, 0.93, 0.15, 0.18);        // タンク
  put(g, new THREE.BoxGeometry(0.3, 0.1, 0.62), M.rubber, 0, 0.86, -0.36);            // シート
  put(g, new THREE.BoxGeometry(0.38, 0.22, 0.5), M.paint, 0, 0.7, -0.45);              // 後ろのカウル
  put(g, new THREE.BoxGeometry(0.33, 0.33, 0.46), M.dark, 0, 0.52, 0.02);              // エンジン
  detail(det, () => {
    put(g, new THREE.CylinderGeometry(0.13, 0.13, 0.34, 12), M.metal, 0, 0.5, 0.05, 0, 0, Math.PI / 2);
    tube(g, 0.16, 0.36, 0.05, 0.22, 0.55, -0.82, 0.045, M.metal);                      // マフラー
    tube(g, 0, 0.5, -0.1, 0, R, -0.71, 0.05, M.dark);                                  // スイングアーム
    tube(g, 0, 0.92, 0.5, 0, 0.55, -0.1, 0.05, M.dark);                                // フレーム
    put(g, new THREE.BoxGeometry(0.14, 0.06, 0.04), M.tailMat, 0, 0.84, -0.76);
  });
  return model(g, M, { rear, front, steer }, 1.05, -1.05, det);
}
// 自転車
function bicycleModel(color) {
  const M = mats(color), g = new THREE.Group(), R = 0.34, det = [];
  const rear = wheel(g, R, 0.04, M, true); rear.position.set(0, R, -0.52);
  const P = { bb: [0, 0.3, -0.02], st: [0, 0.86, -0.2], ht: [0, 0.9, 0.36], hb: [0, 0.72, 0.42], ra: [0, R, -0.52] };
  const T = (a, b, r = 0.022) => tube(g, a[0], a[1], a[2], b[0], b[1], b[2], r, M.paint);
  T(P.bb, P.st); T(P.st, P.ht); T(P.bb, P.hb, 0.026); T(P.ht, P.hb, 0.026); T(P.bb, P.ra, 0.016); T(P.st, P.ra, 0.014);
  const steer = new THREE.Group(); steer.position.set(0, R, 0.52); steer.rotation.x = -0.3; g.add(steer);
  const front = wheel(steer, R, 0.04, M, true);
  tube(steer, 0, 0, 0, 0, 0.5, 0, 0.018, M.metal);
  tube(steer, 0, 0.5, 0, 0, 0.66, -0.05, 0.018, M.metal);
  tube(steer, -0.28, 0.66, -0.07, 0.28, 0.66, -0.07, 0.016, M.dark);
  put(g, new THREE.BoxGeometry(0.14, 0.05, 0.27), M.rubber, 0, 0.92, -0.22);          // サドル
  const crank = new THREE.Group(); crank.position.set(0, 0.3, -0.02); g.add(crank);
  detail(det, () => {
    tube(g, 0, 0.86, -0.2, 0, 0.92, -0.22, 0.015, M.metal);
    put(g, new THREE.CylinderGeometry(0.09, 0.09, 0.02, 16), M.metal, 0.05, 0.3, -0.02, 0, 0, Math.PI / 2);
    put(g, new THREE.BoxGeometry(0.08, 0.04, 0.03), M.tailMat, 0, 0.72, -0.62);
    for (const s of [1, -1]) {
      put(crank, new THREE.BoxGeometry(0.02, 0.17, 0.03), M.metal, s * 0.08, s * 0.085, 0);
      put(crank, new THREE.BoxGeometry(0.1, 0.02, 0.06), M.dark, s * 0.13, s * 0.17, 0);
    }
  });
  return model(g, M, { rear, front, steer, crank }, 0.95, -0.9, det);
}

// ---------------------------------------------------------------- 性能
const BASE = { frontW: 0.5, k: [30000, 30000], c: [2000, 2000], rest: 0.2, arb: [0, 0], mu: 1, gears: [1], final: 1, drive: 0, ieng: 0.1, brake: [0, 0], hand: 0, cda: 0.5, cl: 0, steer: 0.5, roll: 1 };
const geo = (o) => Object.assign({ wb: 2, clear: 0.2, yNose: 0.8, yCowl: 1.2, yBelt: 0.9, roofH: 1.6, zA: 0.5, zB: -0.3, zC: -0.8, zD: -1.2, tumble: 0.8, track: 1.2, wheelR: 0.3, wheelW: 0.2 }, o);
export const RIDES = {
  heli: Object.assign({}, BASE, { name: 'ヘリ', air: true, mass: 1400, cgH: 1.25, idle: 2600, redline: 6200, cyl: 8, tone: 1.5, torque: [[800, 200], [6000, 260]],
    geo: geo({ L: 9.2, W: 2.0, roofH: 2.9, yCowl: 1.3, zB: 0.75, yNose: 0.8 }) }),
  plane: Object.assign({}, BASE, { name: '飛行機', air: true, mass: 1100, cgH: 1.25, idle: 900, redline: 2700, cyl: 4, tone: 0.7, torque: [[800, 200], [3000, 260]], thrust: 4.3,
    geo: geo({ L: 8.7, W: 1.6, roofH: 2.4, yCowl: 1.45, zB: 0.95, yNose: 1.1 }) }),
  moto: Object.assign({}, BASE, { name: 'バイク', bike: true, mass: 240, cgH: 0.62, idle: 1300, redline: 11000, cyl: 2, tone: 1.35, torque: [[800, 60], [9000, 90]], power: 62000, drive: 2600, maxV: 62,
    geo: geo({ L: 2.1, W: 0.8, wb: 1.42, wheelR: 0.32, roofH: 1.25, yCowl: 1.0, zB: -0.2, yNose: 0.9, seatY: 0.86, seatZ: -0.3, boxY: 0.62, boxH: 0.24 }) }),
  bicycle: Object.assign({}, BASE, { name: '自転車', bike: true, silent: true, mass: 95, cgH: 0.7, idle: 600, redline: 2000, cyl: 1, tone: 1, torque: [[800, 10], [2000, 10]], power: 1600, drive: 300, maxV: 10.5,
    geo: geo({ L: 1.8, W: 0.6, wb: 1.04, wheelR: 0.34, roofH: 1.3, yCowl: 1.05, zB: -0.3, yNose: 0.7, seatY: 0.93, seatZ: -0.22, boxY: 0.68, boxH: 0.22 }) }),
};
RIDES.heli.buildModel = heliModel; RIDES.plane.buildModel = planeModel; RIDES.moto.buildModel = motoModel; RIDES.bicycle.buildModel = bicycleModel;

// 車輪 1 つ: 体に固定した点から真下の地面を見て、ばねで押し返す。横すべりは摩擦で止め、前後は駆動・ブレーキ・転がり抵抗
// steer: + で右へ切る。戻り値: 地面についているか
function wheelStep(car, w, dt, drive, brake, steer, mu = 1, atCom = false) {
  const b = car.body;
  b.localToWorld(w.x, w.y, w.z, _w);
  const gi = groundAt(_w.x, _w.z, _w.y + 0.5, false);
  const comp = gi.h - (_w.y - w.R);
  w.contact = comp > 0;
  if (!w.contact) { w.N = 0; return false; }
  b.velAt(_w.x, gi.h, _w.z, _v);
  const N = Math.max(0, w.k * Math.min(comp, 0.35) - w.c * _v.y);
  const yaw = Math.atan2(b.ax[2].x, b.ax[2].z) - steer;
  const ex = Math.sin(yaw), ez = Math.cos(yaw), lx = ez, lz = -ex;
  const vlong = _v.x * ex + _v.z * ez, vlat = _v.x * lx + _v.z * lz;
  let Flat = -vlat * w.m / dt * 0.5;
  let Flong = drive - Math.sign(vlong) * Math.min(Math.abs(vlong) * w.m / dt * 0.5, brake + N * 0.015);
  const Fmax = mu * (gi.surf >= 2 ? 0.75 : 1) * N, F = Math.hypot(Flat, Flong);
  w.slip = F > Fmax;
  if (w.slip) { Flat *= Fmax / F; Flong *= Fmax / F; }
  if (atCom) { b.addForceAtPoint(0, N, 0, _w.x, gi.h, _w.z); b.addForceAtPoint(ex * Flong + lx * Flat, 0, ez * Flong + lz * Flat, _w.x, b.pos.y, _w.z); }
  else b.addForceAtPoint(ex * Flong + lx * Flat, N, ez * Flong + lz * Flat, _w.x, gi.h, _w.z);
  w.N = N;
  return true;
}
// y: 車輪の中心（見た目）。止まっているとき sink だけ縮むので、その分下げて見た目の車輪が地面に乗るようにする
function leg(x, y, z, R, m, sink, ratio = 0.6) {
  const k = m * 9.81 / sink;
  return { x, y: y - sink, z, R, m, k, c: 2 * Math.sqrt(k * m) * ratio, N: 0, contact: false, slip: false };
}

// ---------------------------------------------------------------- 共通
class Craft extends Vehicle {
  constructor(type, color, scene) {
    super(type, RIDES[type], { color, scene });
    this.special = true; this.wheels = []; this.occupied = false; this.boom = false;
    this.cullR = type === 'plane' ? 6 : type === 'heli' ? 5 : 1.4; // 隠れているかを調べる箱の半径（翼・ローターまで）
  }
  makeBody(shapes, inertia, friction, restitution) {
    this.body = new Body({ mass: this.spec.mass, shapes, inertia, friction, restitution, kind: 'vehicle' });
    this.body.userData = this; this.comZ = 0;
  }
  maxSteer() { return 0.5; }
  repair() { this.health = 1000; this.engineDead = false; this.boom = false; }
  dispose() {
    this.scene.remove(this.model.group); this._imp = false;
    this.model.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  }
  syncBase(alpha, lean = 0) {
    const b = this.body, grp = this.model.group;
    grp.quaternion.slerpQuaternions(b.prevQ, b.q, alpha);
    grp.position.lerpVectors(b.prevPos, b.pos, alpha).addScaledVector(_w.set(0, -this.cgH, 0).applyQuaternion(grp.quaternion), 1);
    if (lean) grp.quaternion.multiply(_q.setFromAxisAngle(_Z, lean)); // 足もと（原点）を軸に傾ける
  }
  impactDamage(th, k, boomAt) {
    const b = this.body;
    if (b.impact <= 0) return 0;
    const dv = b.impact / b.mass;
    if (dv > th && this.time - this.lastDent > 0.1) {
      this.lastDent = this.time;
      this.health = Math.max(0, this.health - (dv - th) * k);
      if (dv > boomAt) this.boom = true;
      if (this.health <= 0) this.engineDead = true;
    }
    return dv;
  }
  // 地面からの高さ（いちばん低い所）
  get alt() { return this.body.min.y - this.body.groundH; }
}

// ---------------------------------------------------------------- ヘリ
// 上下は上昇・下降の速さをねらう（何もしなければその高さで止まる）。前後に傾けて進み、A/D で向きを変える
export class Heli extends Craft {
  constructor(color, scene) {
    super('heli', color, scene);
    this.air = true; this.heli = true;
    const cg = this.cgH;
    this.makeBody([
      { c: new V(0, 1.38 - cg, 0.25), h: new V(0.85, 0.7, 1.45) },
      { c: new V(0, 0.1 - cg, 0.25), h: new V(0.95, 0.1, 1.5) },
      { c: new V(0, 1.72 - cg, -3.5), h: new V(0.22, 0.32, 2.2) },
    ], new V(5200, 5600, 1500), 0.65, 0.05);
    this.rotorK = 0; this.rotA = 0; this.tailA = 0; this.strikeT = 0;
  }
  step(dt) {
    this.time += dt;
    const b = this.body, I = this.input, m = this.spec.mass, sp = this.spec;
    const left = b.ax[0], up = b.ax[1], fwd = b.ax[2];
    this.vf = b.v.dot(fwd); this.speed = b.v.length();
    const on = this.occupied && !this.engineDead;
    this.rotorK = clamp(this.rotorK + (on ? 0.4 : -0.2) * dt, 0, 1);
    const R = this.rotorK, eff = clamp((R - 0.55) / 0.45, 0, 1); // 回りきるまで浮かない
    const ground = this.alt < 0.35;
    const fw = on ? I.up - I.down : 0, yawIn = on ? I.steer : 0, lift = on ? I.lift || 0 : 0;
    let a;
    if (on) {
      let vyT = lift > 0 ? lift * 9 : Math.max(lift * 8, -(1.2 + this.alt * 0.45)); // 地面が近いとゆっくり降りる
      const top = b.groundH + 650; if (b.pos.y > top) vyT = Math.min(vyT, (top - b.pos.y) * 0.5);
      a = 9.81 + (vyT - b.v.y) * 2.4;
      if (ground && lift <= 0) a = 9.81 * 0.5; // 地面では軽く押しつける
      a = clamp(a, 0, 26) * eff / Math.max(0.55, up.y);
    } else a = 9.81 * 0.92 * R * R * R; // 乗っていない: ローターが止まっていき、落ちる
    b.f.addScaledVector(up, m * a);
    // 姿勢
    if (!ground || lift > 0) {
      const pitch = Math.asin(clamp(-fwd.y, -1, 1)), roll = Math.asin(clamp(left.y, -1, 1));
      const hs = Math.hypot(b.v.x, b.v.z);
      const tp = fw * 0.42, tr = yawIn * 0.25 * clamp(hs / 14, 0, 1);
      const wp = (tp - pitch) * 2.8, wr = (tr - roll) * 2.8, wy = -yawIn * 1.3;
      const k = (1 - Math.exp(-7 * dt)) * (on ? Math.max(eff, 0.15) : 0.25 * R);
      const cp = b.w.dot(left), cr = b.w.dot(fwd), cy = b.w.dot(up);
      b.w.addScaledVector(left, (wp - cp) * k).addScaledVector(fwd, (wr - cr) * k).addScaledVector(up, (wy - cy) * k);
    }
    // 空気の抵抗
    const s = this.speed;
    if (s > 0.01) { const d = (0.05 + 0.0011 * s) * m; b.f.x -= b.v.x * d; b.f.y -= b.v.y * d * 0.6; b.f.z -= b.v.z * d; }
    this.rotA += R * 44 * dt; this.tailA += R * 130 * dt;
    // ローターが建物・木・地面に当たる
    this.strikeT -= dt;
    if (R > 0.45 && this.strikeT <= 0 && this.GM) {
      this.strikeT = 0.1;
      b.localToWorld(0, 2.9 - this.cgH, 0, _a);
      for (let k = 0; k < 6; k++) {
        const t = k / 6 * Math.PI * 2;
        _n.copy(left).multiplyScalar(Math.cos(t) * 4.4).addScaledVector(fwd, Math.sin(t) * 4.4).add(_a);
        const hit = this.GM.segHit(_a.x, _a.y, _a.z, _n.x, _n.y, _n.z) < 1 || _n.y < groundAt(_n.x, _n.z, _n.y).h;
        if (hit) {
          this.health = Math.max(0, this.health - 240); this.rotorK *= 0.75;
          b.w.addScaledVector(fwd, (Math.random() - 0.5) * 3).addScaledVector(up, (Math.random() - 0.5) * 2);
          if (this.health <= 0) this.engineDead = true;
          this.rotorHit = _n.clone();
          break;
        }
      }
    }
    this.rpm = sp.idle + (sp.redline - sp.idle) * R * (0.8 + 0.2 * Math.max(0, lift));
    this.throttle = R * (0.45 + 0.55 * Math.max(0, lift)); this.gear = 1;
  }
  handleImpact() { return this.impactDamage(3.5, 70, 13); }
  syncVisual(alpha) {
    this.syncBase(alpha);
    const M = this.model, R = this.rotorK;
    M.rotor.rotation.y = this.rotA; M.tailRotor.rotation.x = this.tailA;
    M.disc.material.opacity = clamp((R - 0.35) * 0.45, 0, 0.26);
    M.tailMat.emissiveIntensity = R > 0.05 && (this.time % 1.1) < 0.12 ? 5 : 0.3;
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
  }
}

// ---------------------------------------------------------------- 飛行機
// W/S でスロットルを上げ下げ（離すとそのまま）、Space/Shift で機首を上げ下げ、A/D で傾けて曲がる。
// 揚力は速さの 2 乗×迎え角（大きすぎると失速）、何もしなければ迎え角 0.04 を保つ（速さが足りれば水平に飛ぶ）
export class Plane extends Craft {
  constructor(color, scene) {
    super('plane', color, scene);
    this.air = true; this.plane = true;
    const cg = this.cgH, m = this.spec.mass;
    this.makeBody([
      { c: new V(0, 1.48 - cg, 0.5), h: new V(0.58, 0.55, 2.55) },
      { c: new V(0, 1.6 - cg, -3.3), h: new V(0.3, 0.36, 1.8) },
      { c: new V(0, 2.22 - cg, 0.45), h: new V(5.55, 0.08, 0.75) },
      { c: new V(0, 2.2 - cg, -4.9), h: new V(0.12, 0.62, 0.5) },
    ], new V(1900, 2800, 1300), 0.5, 0.05);
    // 前脚 2.3m・主脚 -0.4m（重心より後ろ）。重さの分担は てこの比
    const fn = 0.4 / 2.7;
    this.legs = [leg(0, 0.27 - cg, 2.3, 0.27, m * fn, 0.07), leg(1.22, 0.3 - cg, -0.4, 0.3, m * (1 - fn) / 2, 0.07), leg(-1.22, 0.3 - cg, -0.4, 0.3, m * (1 - fn) / 2, 0.07)];
    this.legs[0].steer = true;
    this.thr = 0; this.propA = 0; this.stall = false; this.grounded = true;
  }
  step(dt) {
    this.time += dt;
    const b = this.body, I = this.input, sp = this.spec, m = sp.mass;
    const left = b.ax[0], up = b.ax[1], fwd = b.ax[2];
    const on = this.occupied && !this.engineDead;
    this.vf = b.v.dot(fwd); this.speed = b.v.length();
    if (on) this.thr = clamp(this.thr + (I.up - I.down) * 0.55 * dt, 0, 1); else this.thr = Math.max(0, this.thr - dt * 0.4);
    const pitchIn = on ? I.lift || 0 : 0, steer = on ? I.steer : 0;
    // 車輪（S を押したまま、スロットル 0 でブレーキ）
    const brake = !this.occupied || (on && I.down > 0 && this.thr < 0.02) ? 1 : 0.02;
    let nG = 0;
    for (const w of this.legs) if (wheelStep(this, w, dt, 0, brake * w.m * 6, w.steer ? steer * 0.45 * clamp(1 - this.vf / 30, 0.15, 1) : 0)) nG++;
    this.grounded = nG > 0;
    // 推力
    b.f.addScaledVector(fwd, this.thr * sp.thrust * m * (on ? 1 : 0));
    const s = this.speed;
    let auth = 0, alpha = 0;
    if (s > 1) {
      const vf = this.vf, vu = b.v.dot(up), vl = b.v.dot(left);
      alpha = Math.atan2(-vu, Math.max(1, vf));
      let cl = (alpha + 0.06) * 5.7;
      if (alpha > 0.27) cl = Math.max(0.45, 1.88 - (alpha - 0.27) * 6); // 失速
      cl = clamp(cl, -1.2, 1.9);
      this.stall = !this.grounded && alpha > 0.27 && s > 8;
      _n.copy(b.v).multiplyScalar(1 / s);
      _a.copy(up).addScaledVector(_n, -up.dot(_n)).normalize();
      b.f.addScaledVector(_a, 0.011 * Math.max(0, vf) ** 2 * cl * m);
      b.f.addScaledVector(_n, -(0.0008 + 0.0003 * cl * cl) * s * s * m);
      b.f.addScaledVector(left, -vl * m * 1.2 * clamp(s / 20, 0.2, 1));
      auth = clamp((s - 6) / 24, 0, 1);
      // 操縦（舵の効きは速さしだい）
      if (!this.grounded || auth > 0.25 || pitchIn) {
        const roll = Math.atan2(left.y, up.y), pitchNow = Math.asin(clamp(-fwd.y, -1, 1)); // 背面でもわかる傾き
        const a2 = clamp(alpha, -0.9, 0.9);
        // 手を離すと水平へ戻る（宙返りのあと・急降下からも立て直す）
        const level = pitchIn || up.y < 0.3 ? 0 : -pitchNow * 0.6;
        const wpT = (-pitchIn * 1.05 + (a2 - 0.04) * 1.6 - Math.abs(Math.sin(roll)) * 0.45 + level) * auth;
        const wrT = (steer * 0.85 - roll) * 2.4 * auth; // A/D: その角度まで傾ける（離すと水平に戻る）
        const wyT = ((vl / Math.max(s, 1)) * 3 - steer * 0.12) * auth;
        const k = (1 - Math.exp(-4 * dt)) * Math.max(auth, 0.2);
        const cp = b.w.dot(left), cr = b.w.dot(fwd), cy = b.w.dot(up);
        b.w.addScaledVector(left, (wpT - cp) * k).addScaledVector(fwd, (wrT - cr) * k).addScaledVector(up, (wyT - cy) * k);
      }
    }
    this.alpha = alpha;
    this.propA += ((on ? 14 : 0) + this.thr * 60) * dt;
    this.rpm = sp.idle + (sp.redline - sp.idle) * (on ? 0.15 + 0.85 * this.thr : 0);
    this.throttle = this.thr; this.gear = 1;
  }
  handleImpact() { return this.impactDamage(5, 75, 15); }
  syncVisual(alpha) {
    this.syncBase(alpha);
    const M = this.model, sp = this.occupied ? 14 + this.thr * 60 : 0;
    M.prop.rotation.z = this.propA; M.prop.visible = sp < 30;
    M.pdisc.material.opacity = clamp((sp - 20) / 120, 0, 0.3);
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
    M.tailMat.emissiveIntensity = this.occupied ? 2 : 0.3;
  }
}

// ---------------------------------------------------------------- バイク・自転車
// 前後 2 つの車輪（ばね）で走り、倒れないように支える（曲がるときの傾きは見た目だけ）。
// ハンドルの切れ角から二輪の幾何で向きが変わる。バイクは Shift でウィリー、自転車は Shift で立ちこぎ
const GEAR_TOP = [11, 19, 27, 36, 46, 62];
export class Bike extends Craft {
  constructor(type, color, scene) {
    super(type, color, scene);
    this.bike = true; this.bicycle = type === 'bicycle';
    const sp = this.spec, g = sp.geo, cg = this.cgH, m = sp.mass;
    this.makeBody([{ c: new V(0, g.boxY - cg, 0), h: new V(0.2, g.boxH, g.L * 0.4) }], new V(m * 0.3, m * 0.25, m * 0.1), 0.55, 0.05);
    this.legs = [leg(0, g.wheelR - cg, g.wb / 2, g.wheelR, m * 0.5, 0.05, 0.75), leg(0, g.wheelR - cg, -g.wb / 2, g.wheelR, m * 0.5, 0.05, 0.75)];
    this.legs[0].steer = true; this.legs[1].drive = true;
    this.lean = 0; this.spinA = 0; this.pedalA = 0; this.fallT = 0; this.steerA = 0; this.thrown = 0; this.wheelie = 0;
  }
  step(dt) {
    this.time += dt;
    const b = this.body, I = this.input, sp = this.spec, g = sp.geo, m = sp.mass;
    const left = b.ax[0], up = b.ax[1], fwd = b.ax[2];
    this.vf = b.v.dot(fwd); this.speed = b.v.length();
    if (this.fallT > 0) {
      // 倒れている: しばらくしたら起こしておく（また乗れる）
      this.fallT -= dt;
      if (this.fallT <= 0 && !this.occupied) { this.fallT = 0; this.spawn(b.pos.x, b.groundH, b.pos.z, Math.atan2(fwd.x, fwd.z), 0); }
      this.rpm = sp.idle; this.throttle = 0;
      return;
    }
    const on = this.occupied;
    const dead = this.engineDead && !this.bicycle;
    const thr = on && !dead ? I.up : 0, boost = on && !!I.wheelie;
    const maxV = this.bicycle && boost ? sp.maxV * 1.3 : sp.maxV;
    let drive = 0, brake = on ? (this.vf > 0.4 ? I.down : 0) + (I.hand || 0) : 1;
    if (thr > 0 && this.vf < maxV) drive = Math.min(sp.drive * (this.bicycle && boost ? 1.5 : 1), sp.power / Math.max(2, Math.abs(this.vf))) * thr;
    if (on && I.down > 0 && this.vf < 0.5 && thr === 0) { brake = 0; drive = this.vf > -2.2 ? -sp.drive * 0.3 : 0; } // 止まってから S で少し下がる
    const st = (on ? I.steer : 0) * 0.5 / (1 + Math.max(0, this.vf) * 0.16);
    this.steerA = st;
    const wantW = !this.bicycle && boost && thr > 0 && this.legs[1].contact && this.vf > 2 && this.vf < 34;
    let nG = 0;
    for (const w of this.legs) {
      if (w.steer && wantW) { w.contact = false; continue; } // ウィリー中は前輪で支えない
      if (wheelStep(this, w, dt, w.drive ? drive : 0, brake * w.m * 8, w.steer ? st : 0, 1.1, true)) nG++;
    }
    const roll = Math.asin(clamp(left.y, -1, 1)), pitchUp = Math.asin(clamp(fwd.y, -1, 1));
    // 倒れないように支える
    const cr = b.w.dot(fwd);
    b.w.addScaledVector(fwd, (-roll * 20 - cr) * Math.min(1, dt * 30));
    if (nG) {
      const lim = 1.1 * 9.81 * 0.95 / Math.max(1, Math.abs(this.vf)); // タイヤの摩擦で曲がれる限界
      const wyT = clamp(-this.vf * Math.tan(st) / g.wb, -lim, lim), cy = b.w.dot(up);
      b.w.addScaledVector(up, (wyT - cy) * Math.min(1, dt * 10));
    }
    // ウィリー（バイク）
    if (wantW || (pitchUp > 0.08 && !this.legs[0].contact && this.legs[1].contact)) {
      const tgt = wantW ? 0.55 : 0, cp = b.w.dot(left);
      b.w.addScaledVector(left, (clamp(-(tgt - pitchUp) * 4, -2.5, 2.5) - cp) * Math.min(1, dt * 25));
    }
    this.wheelie = pitchUp;
    // ひっくり返った・後ろにまくれた → 投げ出される
    if (on && (Math.abs(roll) > 0.9 || pitchUp > 1.05)) this.crash(8);
    // 見た目
    const yr = b.w.dot(up);
    const leanT = on || this.speed > 0.5 ? clamp(-Math.atan(this.vf * yr / 9.81), -0.85, 0.85) : -0.16; // 止めると左のスタンドに傾ける
    this.lean += (leanT - this.lean) * Math.min(1, dt * 8);
    this.spinA += this.vf / g.wheelR * dt;
    if (this.bicycle) this.pedalA += (thr > 0 ? Math.max(this.vf, 2.5) * (boost ? 1.4 : 1.1) : 0) * dt;
    if (this.bicycle) { this.rpm = sp.idle; this.throttle = 0; }
    else {
      let gi = 0; while (gi < GEAR_TOP.length - 1 && this.vf > GEAR_TOP[gi]) gi++;
      const fr = clamp(this.vf / GEAR_TOP[gi], 0, 1);
      this.rpm = sp.idle + (sp.redline - sp.idle) * Math.max(fr * 0.9, thr * 0.25, on ? 0.04 : 0);
      this.throttle = thr;
    }
    this.gear = 1;
  }
  crash(dv) {
    if (this.fallT > 0) return;
    this.fallT = 4; this.thrown = Math.max(this.thrown, dv);
    const b = this.body;
    b.w.addScaledVector(b.ax[2], (Math.random() < 0.5 ? -1 : 1) * 2.5);
  }
  handleImpact() {
    const b = this.body;
    if (b.impact <= 0) return 0;
    const dv = b.impact / b.mass;
    if (dv > 3 && this.time - this.lastDent > 0.1) { this.lastDent = this.time; this.health = Math.max(0, this.health - (dv - 3) * (this.bicycle ? 0 : 40)); if (this.health <= 0 && !this.bicycle) this.engineDead = true; }
    if (this.occupied && dv > (this.bicycle ? 4.5 : 6)) this.crash(dv);
    return dv;
  }
  syncVisual(alpha) {
    this.syncBase(alpha, this.fallT > 0 ? 0 : this.lean);
    const M = this.model;
    M.rear.rotation.x = this.spinA; M.front.rotation.x = this.spinA;
    M.steer.rotation.y = this.steerA * 0.9;
    if (M.crank) M.crank.rotation.x = this.pedalA * 1.6;
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
    M.tailMat.emissiveIntensity = this.lights ? 1.4 : 0.3;
  }
  // 乗っている人の姿勢（main.js の P.person に入れる）
  riderPose(ps) {
    const g = this.spec.geo, grp = this.model.group, f = this.body.ax[2];
    _w.set(0, g.seatY, g.seatZ).applyQuaternion(grp.quaternion).add(grp.position);
    ps.x = _w.x; ps.y = _w.y - 0.46; ps.z = _w.z;
    ps.yaw = Math.atan2(f.x, f.z); ps._roll = this.fallT > 0 ? 0 : this.lean;
    ps.sit = 1; ps.bike = this.bicycle ? 2 : 1; ps.pedal = this.pedalA * 1.6;
    ps.steer = this.input.steer; ps.speed = 0; ps.air = 0; ps.lie = 0; ps.crouch = 0; ps.gun = 0; ps.aim = 0; ps.chute = 0;
  }
}
