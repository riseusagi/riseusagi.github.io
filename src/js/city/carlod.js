// 遠くの車をまとめて描く（車種ごとに InstancedMesh 1 つ＋夜のライト 1 つ）。
// 近くの車はふつうのモデル。遠くでは車のモデルをシーンから外し、ここに 1 台分の行列と色を入れる
import * as THREE from 'three';
import { buildCarModel } from './carmodel.js';

const _m = new THREE.Matrix4(), _c = new THREE.Color();

// モデルの面を、材質の色を頂点色にして 1 つの形にまとめる（塗装は白＝インスタンスの色になる）
function bake(model, pick) {
  const pos = [], nor = [], col = [];
  model.group.updateMatrixWorld(true);
  const nm = new THREE.Matrix3();
  for (const mesh of pick) {
    let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
    g.applyMatrix4(mesh.matrixWorld);
    nm.getNormalMatrix(mesh.matrixWorld);
    const P = g.attributes.position, N = g.attributes.normal;
    for (const gr of groups) {
      const mat = mats[gr.materialIndex] || mats[0];
      const c = mat === model.paint ? [1, 1, 1] : [mat.color.r, mat.color.g, mat.color.b];
      const end = Math.min(P.count, gr.start + gr.count);
      for (let i = gr.start; i < end; i++) {
        pos.push(P.getX(i), P.getY(i), P.getZ(i));
        if (N) nor.push(N.getX(i), N.getY(i), N.getZ(i)); else nor.push(0, 1, 0);
        col.push(c[0], c[1], c[2]);
      }
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

export class CarLOD {
  constructor(scene, cap = 220) {
    this.scene = scene; this.cap = cap; this.T = new Map();
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.45, roughness: 0.35 });
    this.lampMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  }
  typeOf(car) {
    let t = this.T.get(car.type);
    if (t) return t;
    // その車種の形をつくる（色は白）
    const model = buildCarModel(car.spec, 0xffffff, {});
    const parts = [...model.deform];
    for (const w of model.wheels) parts.push(w.spin.children[0]); // タイヤ
    const geo = bake(model, parts);
    // ライト（前は白、後ろは赤）
    const lampParts = [];
    model.group.traverse((o) => { if (o.isMesh && (o.material === model.headMat || o.material === model.tailMat)) lampParts.push(o); });
    const lg = bake(model, lampParts);
    const C = lg.attributes.color;
    for (let i = 0; i < C.count; i++) { const front = C.getX(i) > 0.5; C.setXYZ(i, front ? 3 : 2.2, front ? 2.8 : 0.15, front ? 2.4 : 0.08); }
    const im = new THREE.InstancedMesh(geo, this.mat, this.cap);
    im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
    im.setColorAt(0, _c.set(1, 1, 1));
    const lamp = new THREE.InstancedMesh(lg, this.lampMat, this.cap);
    lamp.count = 0; lamp.frustumCulled = false;
    this.scene.add(im); this.scene.add(lamp);
    // モデルは形を取るためだけ
    model.paint.dispose(); model.headMat.dispose(); model.tailMat.dispose(); model.revMat.dispose();
    t = { im, lamp };
    this.T.set(car.type, t);
    return t;
  }
  begin() { for (const t of this.T.values()) { t.im.count = 0; t.lamp.count = 0; } }
  add(car) {
    const t = this.typeOf(car), grp = car.model.group;
    if (t.im.count >= this.cap) return false;
    grp.updateMatrix();
    _m.copy(grp.matrix);
    const i = t.im.count++;
    t.im.setMatrixAt(i, _m);
    t.im.setColorAt(i, car.model.paint.color);
    if (car.lights) { const j = t.lamp.count++; t.lamp.setMatrixAt(j, _m); }
    return true;
  }
  end() {
    for (const t of this.T.values()) {
      t.im.instanceMatrix.needsUpdate = true; if (t.im.instanceColor) t.im.instanceColor.needsUpdate = true;
      t.lamp.instanceMatrix.needsUpdate = true;
    }
  }
}
