// ウィンカー: 全部の車の灯を 1 回の描画でまとめて出す。car.blink = -1 左・1 右・2 両方（事故のハザード）
import { upload } from './instup.js';
import * as THREE from 'three';
const _m = new THREE.Matrix4(), _o = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), CAP = 160;
export const blinkOf = (c) => (c.exploded || c.special || c.boat || c.air || c.spec.tank ? 0 : c.ai && c.ai.state !== 'drive' ? (c.ai.state === 'stunned' ? 2 : 0) : c.blink || 0);

// 灯の位置（車種ごとに 1 回だけ計算）: [x, y, z] 前・後ろ。左が +x
const SPOT = new WeakMap(); // 形を変えた車は geo が別
function spots(c) {
  let L = SPOT.get(c.spec.geo); if (L) return L;
  const g = c.spec.geo, S = c.model.shape, hz = S.zF - Math.min(0.16, (g.rf || 0.3) * 0.4), tz = S.zR + 0.035;
  L = S.hw && S.yt ? [[S.hw(hz) * 0.93, S.yt(hz) - 0.085, hz], [S.hw(tz) * 0.9, S.yt(tz) - (g.truck ? 0.5 : 0.11), S.zR - 0.02]] : [[g.W * 0.42, 0.65, S.zF], [g.W * 0.42, 0.65, S.zR]];
  // 動かした分（元の位置は posBase に残す。改造の画面で使う）
  const B = c.model.posBase, pos = g.pos || {};
  L = L.map(([x, y, z], i) => { if (B) B[i ? 15 : 13] = { x, y, z, pair: true }; const p = pos[i ? 15 : 13]; return p ? [x + p.x / 100, y + p.y / 100, z + p.z / 100, p.s / 100] : [x, y, z, 1]; });
  SPOT.set(c.spec.geo, L); return L;
}
// 改造の画面: ウィンカーはふだん消えていて見えないので、場所を選んでいるあいだだけ見本を出す（i: 0 前・1 後ろ、-1 消す）
export function markBlink(c, i, alive) {
  const G = c.model.group, old = G.getObjectByName('bkpv'); if (old) { G.remove(old); old.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); }
  if (i < 0) return;
  SPOT.delete(c.spec.geo); const [x, y, z, k] = spots(c)[i], H = new THREE.Group(), m = new THREE.MeshBasicMaterial(); m.color.setRGB(5, 1.7, 0.08); H.name = 'bkpv';
  for (const s of [1, -1]) { const o = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.085, 0.12), m); o.position.set(x * s, y, z); o.scale.setScalar(k); o.userData.free = true; o.onBeforeRender = () => { if (!alive()) H.visible = false; }; H.add(o); }
  G.add(H);
}

export class Blinkers {
  constructor(scene) {
    const mat = new THREE.MeshBasicMaterial({ toneMapped: true }); mat.color.setRGB(5, 1.7, 0.08);
    this.im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.085, 0.12), mat, CAP); this.im.frustumCulled = false; this.im.count = 0; this.im.visible = false; scene.add(this.im);
  }
  begin(o, t) { this.n = 0; this.t = t; this.im.position.set(Math.round(o.x / 16) * 16, Math.round(o.y / 16) * 16, Math.round(o.z / 16) * 16); }
  add(c, d2) {
    const b = blinkOf(c); if (!b || c.spec.geo && c.spec.geo.gone >> 13 & 1 || d2 > 170 * 170 || (this.t + (c.blinkP ??= Math.random())) % 0.74 > 0.39) return; // 1 分に約 80 回。車ごとに少しずれる
    const grp = c.model.group, O = this.im.position, k = Math.min(2, 1 + Math.sqrt(d2) / 110); grp.updateMatrix(); _o.copy(grp.matrix);
    _o.elements[12] -= O.x; _o.elements[13] -= O.y; _o.elements[14] -= O.z;
    for (const s of b === 2 ? [1, -1] : [-b]) for (const q of spots(c)) if (this.n < CAP) this.im.setMatrixAt(this.n++, _m.compose(_p.set(q[0] * s, q[1], q[2]), _q.identity(), _s.setScalar(k * q[3])).premultiply(_o));
  }
  end() { const im = this.im; im.count = this.n; im.visible = this.n > 0; if (this.n) { upload(im.instanceMatrix, this.n); } }
}

// 自分の車: , と . で出す。ゆっくり曲がるときは自動で出て、ハンドルを戻すと消える
export function playerBlink(c, dt, left, right, tgt) {
  const S = c.bk || (c.bk = { on: 0, t: 0, off: 0, turned: false, k: 0 }), key = left ? -1 : right ? 1 : 0;
  if (key && !S.k) { S.on = S.on === key ? 0 : key; S.man = true; S.turned = false; S.off = 0; }
  S.k = key;
  const v = c.vf || 0; S.t = tgt && v > 1 && v < 13 ? (S.dir === tgt ? S.t + dt : 0) : 0; S.dir = tgt;
  if (S.t > 0.35) { if (!S.on) { S.on = tgt; S.man = false; } if (S.on === tgt) { S.turned = true; S.off = 0; } }
  if (S.on && S.turned && tgt !== S.on && (S.off += dt) > 0.8) { S.on = 0; S.turned = false; S.off = 0; }
  c.blink = S.on;
}
