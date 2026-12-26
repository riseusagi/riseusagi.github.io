// 戦車（手配 ★5 で出てくる）。車と同じ物理で走り、砲塔が回ってプレイヤーをねらう
import * as THREE from 'three';

const T = (p) => p;

function tankModel(spec, color) {
  const g = spec.geo, group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.18 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d1e1c, roughness: 0.9, metalness: 0.25 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a3c38, roughness: 0.6, metalness: 0.55 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e6dc, roughness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x2a4050, roughness: 0.1, metalness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 0 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x661111, emissive: 0xff2a1a, emissiveIntensity: 0 });
  const revMat = new THREE.MeshStandardMaterial({ color: 0x334433, emissive: 0x33ff55, emissiveIntensity: 0 });
  const add = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };
  const box = (parent, w, h, l, x, y, z, mat, rx = 0) => add(parent, new THREE.BoxGeometry(w, h, l), mat, x, y, z, rx);
  const L = g.L, tx = g.track / 2;
  // 車体（キャタピラのあいだ）と上の甲板
  box(group, 2.1, 0.8, L * 0.9, 0, 0.8, 0, paint);
  box(group, g.W, 0.42, L * 0.74, 0, 1.38, -0.35, paint);
  box(group, g.W, 0.08, 1.55, 0, 1.32, L / 2 - 0.85, paint, 0.42);  // 前の斜めの装甲
  box(group, g.W - 0.1, 0.5, 0.12, 0, 1.15, -L / 2 + 0.25, paint); // 後ろ
  box(group, 1.5, 0.12, 0.9, 0, 1.64, -2.3, steel);                  // エンジンの網
  // キャタピラ・転輪・泥よけ
  const rw = new THREE.CylinderGeometry(0.4, 0.4, 0.5, 16); rw.rotateZ(Math.PI / 2);
  const sp = new THREE.CylinderGeometry(0.46, 0.46, 0.56, 14); sp.rotateZ(Math.PI / 2);
  const roadSpin = [];
  for (const s of [1, -1]) {
    const x = s * tx;
    box(group, 0.64, 0.09, L * 0.84, x, 0.05, 0, dark);              // 下のキャタピラ
    box(group, 0.64, 0.09, L * 0.8, x, 0.97, 0, dark);               // 上のキャタピラ
    for (const z of [L / 2 - 0.5, -L / 2 + 0.5]) roadSpin.push(add(group, sp, dark, x, 0.52, z));
    for (const z of [-1.1, 0, 1.1]) roadSpin.push(add(group, rw, steel, x, 0.44, z));
    box(group, 0.74, 0.06, L + 0.1, x, 1.07, 0, paint);              // 泥よけ
    box(group, 0.05, 0.42, L * 0.62, x + s * 0.35, 0.86, -0.2, paint); // 横のスカート
  }
  // ライト
  for (const s of [1, -1]) {
    box(group, 0.22, 0.14, 0.08, s * (g.W / 2 - 0.25), 1.2, L / 2 - 0.05, headMat);
    box(group, 0.2, 0.1, 0.05, s * (g.W / 2 - 0.25), 1.18, -L / 2 + 0.05, tailMat);
  }
  // 物理の 4 輪（転輪にまぎれる）
  const wheels = [];
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group(), spin = new THREE.Group();
    const m = new THREE.Mesh(rw, steel); m.castShadow = true; spin.add(m);
    pivot.add(spin); group.add(pivot); wheels.push({ pivot, spin });
  }
  // 砲塔
  const turret = new THREE.Group(); turret.position.set(0, 1.59, -0.3); group.add(turret);
  const tb = new THREE.CylinderGeometry(1.2, 1.38, 0.72, 8); tb.scale(1, 1, 1.25);
  add(turret, tb, paint, 0, 0.36, 0, 0, Math.PI / 8);
  box(turret, 2.0, 0.55, 0.9, 0, 0.42, -1.65, paint);                // 後ろの物入れ
  add(turret, new THREE.CylinderGeometry(0.34, 0.38, 0.28, 12), steel, 0.55, 0.86, -0.35);
  add(turret, new THREE.CylinderGeometry(0.36, 0.36, 0.05, 12), paint, 0.55, 1.02, -0.35);
  box(turret, 0.3, 0.2, 0.25, -0.6, 0.86, 0.2, steel);               // 照準器
  box(turret, 0.24, 0.1, 0.02, -0.6, 0.88, 0.33, glass);
  add(turret, new THREE.CylinderGeometry(0.015, 0.015, 1.8, 4), dark, -0.8, 1.6, -1.3);   // アンテナ
  for (const s of [1, -1]) box(turret, 0.02, 0.22, 0.9, s * 1.23, 0.42, -0.2, white);   // 白い帯
  // 砲（上下に動く）
  const gun = new THREE.Group(); gun.position.set(0, 0.4, 1.35); turret.add(gun);
  box(gun, 0.95, 0.55, 0.5, 0, 0, 0.1, paint);                      // 防盾
  const barrel = new THREE.Group(); gun.add(barrel);
  const bg = new THREE.CylinderGeometry(0.09, 0.11, 4.3, 12); bg.rotateX(Math.PI / 2);
  add(barrel, bg, steel, 0, 0, 2.45);
  const ev = new THREE.CylinderGeometry(0.17, 0.17, 0.9, 12); ev.rotateX(Math.PI / 2);
  add(barrel, ev, steel, 0, 0, 2.1);                                // 排煙器
  const mz = new THREE.CylinderGeometry(0.15, 0.15, 0.3, 12); mz.rotateX(Math.PI / 2);
  add(barrel, mz, dark, 0, 0, 4.55);
  return { group, paint, headMat, tailMat, revMat, shape: { zF: L / 2, zR: -L / 2 }, deform: [], detail: [], wheels, turret, gun, barrel, roadSpin, muzzleZ: 4.75 };
}

export const TANK = {
  name: '戦車', desc: '6 気筒ディーゼル・26t', tank: true, armor: 0.15, blast: 0.45, // blast: 砲弾・ロケット・ビームの爆発の効き（銃弾と衝突は armor のまま）
  geo: { L: 7.0, W: 3.4, wb: 4.4, ovF: 1.3, wheelR: 0.44, wheelW: 0.5, track: 2.74, clear: 0.3,
    yNose: 1.2, yCowl: 1.5, yBelt: 1.6, yDeck: 1.6, yTail: 1.4, roofH: 2.35,
    zA: 1.2, zB: 1.0, zC: -1.6, zD: -1.9, noseW: 1, tailW: 1, rf: 0, rr: 0, tumble: 0.82, wheelI: 16 },
  mass: 26000, cgH: 0.85, frontW: 0.5, k: [620000, 620000], c: [42000, 42000], rest: 0.25, arb: [250000, 250000],
  mu: 1.15, torque: T([[600, 2000], [1400, 2700], [2000, 2600], [2600, 2100]]),
  idle: 620, redline: 2600, gears: [5.2, 3.3, 2.2, 1.5], final: 3.2, drive: 2, frontSplit: 0.5, ieng: 2.4,
  brake: [48000, 48000], hand: 30000, cda: 7, cl: 0, steer: 0.5, roll: 0.55, cyl: 6, tone: 0.32, diesel: true,
};
TANK.buildModel = function (color) { return tankModel(this, color); };
