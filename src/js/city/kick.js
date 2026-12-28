// 電動キックボード: 歩道に停めてある立ち乗りの乗り物。走りは自転車（Bike）と同じ作りで、小さい車輪・立った姿勢・電気モーターにする
import * as THREE from 'three';
import { RIDES, EXTRA_RIDES, Bike, put, tube, mats, model } from './aircraft.js';

const V = THREE.Vector3, PI = Math.PI;
export const KICK_COLORS = [0x19c2a0, 0xf2f2ee, 0x2f7bff, 0xffb21e, 0xe8445a, 0x24262b];
const FY = 0.165; // 足をのせる板の上の高さ
const _p = new V();

function wheelOf(parent, R, M) {
  const g = new THREE.Group(); parent.add(g);
  put(g, new THREE.TorusGeometry(R - 0.026, 0.028, 10, 26), M.rubber, 0, 0, 0, 0, PI / 2);
  put(g, new THREE.CylinderGeometry(R - 0.045, R - 0.045, 0.034, 20), M.dark, 0, 0, 0, 0, 0, PI / 2);
  for (let i = 0; i < 5; i++) { const a = i * PI * 2 / 5; put(g, new THREE.BoxGeometry(0.04, 0.02, R * 0.95), M.metal, 0, Math.sin(a) * 0.03, Math.cos(a) * 0.03, -a); }
  return g;
}
export function kickModel(color) {
  const M = mats(color), g = new THREE.Group(), R = 0.115, zF = 0.47, zR = -0.45;
  // 床（電池が入った厚い板）と、すべり止め・横の色の帯
  const sh = new THREE.Shape(); const w = 0.08, l = 0.31; sh.moveTo(-w, -l); sh.lineTo(-w, l - 0.05); sh.quadraticCurveTo(-w, l, -w * 0.5, l + 0.03); sh.lineTo(w * 0.5, l + 0.03); sh.quadraticCurveTo(w, l, w, l - 0.05); sh.lineTo(w, -l); sh.quadraticCurveTo(0, -l - 0.05, -w, -l);
  const dg = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 8 }); dg.rotateX(PI / 2);
  put(g, dg, M.dark, 0, FY - 0.012, -0.02);
  put(g, new THREE.BoxGeometry(0.135, 0.006, 0.5), new THREE.MeshStandardMaterial({ color: 0x0f1012, roughness: 1 }), 0, FY - 0.001, -0.05);
  for (const s of [1, -1]) put(g, new THREE.BoxGeometry(0.006, 0.022, 0.5), M.paint, s * 0.09, FY - 0.036, -0.03);
  // 後ろ: 泥よけ・尾灯・車輪
  tube(g, 0.055, FY - 0.03, -0.32, 0.055, R, zR, 0.013, M.metal); tube(g, -0.055, FY - 0.03, -0.32, -0.055, R, zR, 0.013, M.metal);
  const fender = put(g, new THREE.CylinderGeometry(R + 0.028, R + 0.028, 0.075, 18, 1, true, PI * 0.93, PI * 0.72), M.paint, 0, R, zR, 0, 0, PI / 2); fender.material.side = THREE.DoubleSide;
  put(g, new THREE.BoxGeometry(0.05, 0.028, 0.014), M.tailMat, 0, R + 0.07, zR - 0.122, -0.5);
  const rear = wheelOf(g, R, M); rear.position.set(0, R, zR);
  // 首: 床の前から斜めに上がって、ハンドルの柱につながる
  tube(g, 0, FY - 0.03, 0.28, 0, 0.32, 0.405, 0.03, M.paint);
  const steer = new THREE.Group(); steer.position.set(0, 0, 0.44); g.add(steer);
  const col = new THREE.Group(); col.rotation.x = -0.13; steer.add(col);
  tube(col, 0, 0.24, 0.02, 0, 1.1, 0.02, 0.021, M.paint); put(col, new THREE.CylinderGeometry(0.031, 0.031, 0.12, 14), M.dark, 0, 0.36, 0.02);
  for (const s of [1, -1]) tube(col, s * 0.045, 0.27, 0.02, s * 0.05, R + 0.004, 0.045, 0.013, M.dark);
  put(col, new THREE.BoxGeometry(0.11, 0.03, 0.05), M.dark, 0, 0.265, 0.02);
  tube(col, -0.245, 1.06, 0.0, 0.245, 1.06, 0.0, 0.013, M.metal);
  for (const s of [1, -1]) { put(col, new THREE.CylinderGeometry(0.018, 0.018, 0.11, 12), M.rubber, s * 0.2, 1.06, 0, 0, 0, PI / 2); tube(col, s * 0.12, 1.05, 0.03, s * 0.2, 1.045, 0.05, 0.006, M.dark); }
  put(col, new THREE.BoxGeometry(0.075, 0.022, 0.055), M.dark, 0, 1.078, 0.012, 0.35);
  put(col, new THREE.BoxGeometry(0.055, 0.004, 0.035), new THREE.MeshStandardMaterial({ color: 0x0a1a16, emissive: 0x37ffc2, emissiveIntensity: 0.9 }), 0, 1.09, 0.009, 0.35);
  put(col, new THREE.CylinderGeometry(0.026, 0.022, 0.04, 14), M.dark, 0, 0.98, 0.055, PI / 2); put(col, new THREE.CircleGeometry(0.021, 14), M.headMat, 0, 0.98, 0.077);
  const front = wheelOf(col, R, M); front.position.set(0, R, 0.045);
  const stand = new THREE.Group(); g.add(stand); tube(stand, 0.075, FY - 0.045, -0.1, 0.16, 0.015, -0.14, 0.008, M.metal); // スタンド
  return model(g, M, { steer, front, rear, stand }, 0.6, -0.58);
}
RIDES.kick = Object.assign({}, RIDES.bicycle, { name: '電動キックボード', mass: 92, cgH: 0.64, power: 1900, drive: 260, maxV: 7,
  geo: Object.assign({}, RIDES.bicycle.geo, { L: 1.2, W: 0.5, wb: 0.92, wheelR: 0.115, roofH: 1.55, yCowl: 1.4, seatY: FY, seatZ: 0, boxY: 0.6, boxH: 0.24 }) });
RIDES.kick.buildModel = kickModel;

export class Kick extends Bike {
  constructor(color, scene) {
    super('kick', color, scene);
    this.kick = true; this.bicycle = true; Object.defineProperty(this, 'health', { get: () => 1000, set() {} });
  }
  // 速さに合わせたモーターの細い音（自分が乗っているときだけ）
  step(dt) {
    super.step(dt); this.lean = Math.max(-0.5, Math.min(0.5, this.lean));
    const A = this.GM && this.GM.audio, on = this.occupied && this.GM && this.GM.P.car === this && !this.GM.paused;
    if (on && !this.hum && A && A.ctx && A.ctx.state === 'running' && A.master) {
      const o = A.ctx.createOscillator(), f = A.ctx.createBiquadFilter(), g = A.ctx.createGain(); o.type = 'triangle'; f.type = 'lowpass'; f.frequency.value = 1400; g.gain.value = 0; o.connect(f).connect(g).connect(A.master); o.start(); this.hum = { o, g };
    }
    if (this.hum) { const t = A.ctx.currentTime, v = Math.abs(this.vf); this.hum.o.frequency.setTargetAtTime(120 + v * 62, t, 0.05); this.hum.g.gain.setTargetAtTime(on ? Math.min(1, v / 2) * (0.012 + 0.016 * this.input.up) : 0, t, 0.08); }
  }
  syncVisual(a) { super.syncVisual(a); this.model.stand.visible = !this.occupied && !this.remote; }
  dispose() { if (this.hum) { try { this.hum.o.stop(); this.hum.g.disconnect(); } catch { /* 止まっている */ } this.hum = null; } super.dispose(); }
  riderPose(ps) {
    const grp = this.model.group, f = this.body.ax[2];
    _p.set(0, FY + 0.004, -0.03).applyQuaternion(grp.quaternion).add(grp.position);
    ps.x = _p.x; ps.y = _p.y; ps.z = _p.z; ps.yaw = Math.atan2(f.x, f.z); ps._roll = 0;
    const S = ps.sk || (ps.sk = {}); S.m = 2; S.c = Math.min(1, Math.max(0, this.input.down * 0.5 + (this.vf > 1 ? 0.12 : 0))); S.steer = this.steerA; S.q = (this.rq || (this.rq = new THREE.Quaternion())).copy(grp.quaternion); const H = S.h || (S.h = [0, 0, 0]), a = this.steerA * 0.9; H[0] = 0.2; H[1] = 0.92; H[2] = 0.36; S.hx = 0; S.hr = a; S.air = S.push = S.grab = S.l = 0; S.look = 0;
    ps.sit = 0; ps.bike = 3; ps.speed = 0; ps.air = 0; ps.lie = 0; ps.crouch = 0; ps.gun = 0; ps.aim = 0; ps.chute = 0; ps.steer = 0; ps.swim = 0; ps.climb = 0;
  }
}
EXTRA_RIDES.kick = Kick;
