// ν のフィン・ファンネルの展開した姿。まん中の部品と、関節で曲がる長い板 2 枚に分け、飛び立つとコの字に折れる
// 向き: +Z が開いている側（ビームが出る方）、Y が板をのばしたときの長い向き。原点はまん中の部品
import * as THREE from 'three';

const V = THREE.Vector3, PY = 1.2, PZ = 0.4; // 関節の位置
const FOLD = [1, 0, 1, 1, 1, 0]; // 背中で半分に折りたたんでいるもの（下の板が 180° 折れている）
const Y = new V(0.068, 0.923, -0.378).normalize(), Z = new V(0.02, 0.377, 0.926), X = new V().crossVectors(Y, Z).normalize(); Z.crossVectors(X, Y);
const M4 = new THREE.Matrix4().makeBasis(X, Y, Z), INV = M4.clone().invert();
// 背中での向き（6 基とも少しずつ違う）: [Y, Z]。元の形から測った値（誤差 6mm 以内）
const REST = [[0, 0.93, -0.369, -0.003, 0.369, 0.93], [0.068, 0.923, -0.378, 0.02, 0.378, 0.926], [0.149, 0.917, -0.37, 0.03, 0.37, 0.929], [0.234, 0.902, -0.362, 0.029, 0.366, 0.93], [0.296, 0.891, -0.343, 0.023, 0.353, 0.935], [0.369, 0.861, -0.35, 0.042, 0.361, 0.931]]
  .map((a) => { const y = new V(a[0], a[1], a[2]).normalize(), z = new V(a[3], a[4], a[5]), x = new V().crossVectors(y, z).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z.crossVectors(x, y))); });
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _x = new V(), _y = new V();

// のばした形のファンネル（fn1）を、つながった部品ごとに [まん中, 上の板, 下の板] へ分ける
function split(src) {
  if (src.userData.fin) return src.userData.fin;
  const p = src.attributes.position, n = src.attributes.normal, u = src.attributes.uv, ix = src.index, N = p.count, P = [], par = [], at = new Map();
  const find = (i) => { while (par[i] !== i) i = par[i]; return i; };
  for (let i = 0; i < N; i++) { const v = new V().fromBufferAttribute(p, i).applyMatrix4(INV); P.push(v); par.push(i); const k = v.toArray().map((e) => e.toFixed(2)).join(); if (at.has(k)) par[i] = find(at.get(k)); else at.set(k, i); }
  for (let i = 0; i < ix.count; i += 3) { const a = find(ix.getX(i)); par[find(ix.getX(i + 1))] = a; par[find(ix.getX(i + 2))] = a; }
  const top = new Map(); for (let i = 0; i < N; i++) { const r = find(i); if (Math.abs(P[i].y) > Math.abs(top.get(r) || 0)) top.set(r, P[i].y); }
  const L = [[], [], []]; for (let i = 0; i < ix.count; i++) { const j = ix.getX(i), t = top.get(find(j)) || 0; L[t > 4 ? 1 : t < -4 ? 2 : 0].push(j); }
  const v = new V();
  return (src.userData.fin = L.map((I, k) => {
    const g = new THREE.BufferGeometry(), a = [], b = [], c = [], oy = k === 1 ? PY : k === 2 ? -PY : 0, oz = k ? PZ : 0;
    for (const j of I) { a.push(P[j].x, P[j].y - oy, P[j].z - oz); v.fromBufferAttribute(n, j).transformDirection(INV); b.push(v.x, v.y, v.z); c.push(u.getX(j), u.getY(j)); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(c, 2)); g.computeBoundingSphere(); return g;
  }));
}
export function buildFin(bone, i) {
  const s = bone.children.find((o) => o.isMesh), f = new THREE.Group();
  f.userData.arm = split(s.geometry).map((g, k) => { const m = new THREE.Mesh(g, s.material); m.castShadow = m.receiveShadow = true; if (k) m.position.set(0, k === 1 ? PY : -PY, PZ); f.add(m); return m; }).slice(1);
  f.userData.fold = FOLD[i] ? Math.PI : 0; f.userData.q0 = REST[i]; return f;
}
// 背中についていた向きと形へ戻す（飛び立つ瞬間）
export function restFin(f, bone) { bone.getWorldPosition(f.position); f.quaternion.copy(bone.getWorldQuaternion(_q)).multiply(f.userData.q0); poseFin(f, 0); }
// k: 0 背中の形 → 1 コの字
export function poseFin(f, k) {
  if (f.userData.k === k) return; f.userData.k = k; const e = k * k * (3 - 2 * k), [a, b] = f.userData.arm, R = Math.PI / 2, F = f.userData.fold;
  a.rotation.x = R * e; b.rotation.x = -(F + (R - F) * e);
}
// 開いている側を d へ向ける。ひねりは今の向きを引きつぐ（急に回らない）
export function aimFin(f, d, k) {
  _y.set(0, 1, 0).applyQuaternion(f.quaternion); _y.addScaledVector(d, -_y.dot(d)); if (_y.lengthSq() < 0.02) { _y.set(1, 0, 0).applyQuaternion(f.quaternion); _y.addScaledVector(d, -_y.dot(d)); }
  _x.crossVectors(_y.normalize(), d); _q.setFromRotationMatrix(_m.makeBasis(_x, _y, d)); if (k >= 1) f.quaternion.copy(_q); else f.quaternion.slerp(_q, k);
}
