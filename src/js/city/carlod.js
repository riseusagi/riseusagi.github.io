// 遠くの車をまとめて描く（車種ごとに InstancedMesh 1 つ＋夜のライト 1 つ）。
// 近くの車はふつうのモデル。遠くでは車のモデルをシーンから外し、ここに 1 台分の行列と色を入れる
import * as THREE from 'three';
import { buildCarModel } from './carmodel.js';

const _m = new THREE.Matrix4(), _c = new THREE.Color(), _sp = new THREE.Sphere();

// 頂点を格子にまとめて面を減らす（遠くの車は 1 台 5000 面 → 数百面に）。つぶれた三角形と、同じ向きの重なりは捨てる
function simplify(geo, cell) {
  const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color;
  const n = P.count, key = new Array(n), sum = new Map();
  for (let i = 0; i < n; i++) {
    const k = Math.floor(P.getX(i) / cell) + ',' + Math.floor(P.getY(i) / cell) + ',' + Math.floor(P.getZ(i) / cell);
    key[i] = k;
    let a = sum.get(k); if (!a) sum.set(k, a = [0, 0, 0, 0]);
    a[0] += P.getX(i); a[1] += P.getY(i); a[2] += P.getZ(i); a[3]++;
  }
  const pos = [], nor = [], col = [], seen = new Set();
  for (let t = 0; t < n; t += 3) {
    const a = key[t], b = key[t + 1], c = key[t + 2];
    if (a === b || b === c || a === c) continue;
    // 回して同じなら同じ三角形
    const r = [a + '|' + b + '|' + c, b + '|' + c + '|' + a, c + '|' + a + '|' + b].sort()[0];
    if (seen.has(r)) continue;
    seen.add(r);
    for (let j = 0; j < 3; j++) {
      const i = t + j, q = sum.get(key[i]);
      pos.push(q[0] / q[3], q[1] / q[3], q[2] / q[3]);
      nor.push(N.getX(i), N.getY(i), N.getZ(i));
      col.push(C.getX(i), C.getY(i), C.getZ(i));
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.dispose();
  return out;
}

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

function concat(a, b) {
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) {
    const A = a.attributes[k].array, B = b.attributes[k].array, C = new Float32Array(A.length + B.length);
    C.set(A); C.set(B, A.length);
    out.setAttribute(k, new THREE.BufferAttribute(C, 3));
  }
  a.dispose(); b.dispose();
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
    // 車体は面を減らし、タイヤは 10 角の円柱に置きかえる（タイヤを格子でまとめると形がくずれる）
    const g = car.spec.geo, tires = [];
    for (const w of model.wheels) {
      const t = w.spin.children[0];
      const lp = new THREE.Mesh(new THREE.CylinderGeometry(g.wheelR, g.wheelR, g.wheelW, 10).rotateZ(Math.PI / 2), t.material);
      t.parent.add(lp); tires.push(lp);
    }
    for (const d of model.deform.slice(0, 2)) if (d.userData.tpl) d.geometry = d.userData.tpl.hi; // 減面は細かい形から（箱は軽い形のまま）
    const geo = concat(simplify(bake(model, [...model.deform]), 0.16), bake(model, tires));
    for (const t of tires) t.geometry.dispose();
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
    im.userData.city = lamp.userData.city = true; this.scene.add(im); this.scene.add(lamp);
    // モデルは形を取るためだけ
    model.paint.dispose(); model.headMat.dispose(); model.tailMat.dispose(); model.revMat.dispose();
    // 影だけを落とす分身: 画面には 0 台、影の地図を描くときだけ sn 台
    const sh = new THREE.InstancedMesh(geo, this.mat, 96);
    sh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    sh.count = 0; sh.frustumCulled = false; sh.castShadow = true; sh.receiveShadow = false; sh.visible = false; sh.userData.city = true;
    sh.onBeforeShadow = () => { sh.count = t.sn; }; sh.onAfterShadow = () => { sh.count = 0; };
    this.scene.add(sh);
    t = { im, lamp, sh, sn: 0 };
    this.T.set(car.type, t);
    return t;
  }
  // frustum: カメラに映らない車は描かない（true を返すのでふつうのモデルも出さない）
  // o: 描く原点（カメラの近く）。行列は原点からの位置で持つ（遠い所で float32 の丸めでガタガタしない）
  begin(frustum, o) {
    this.frustum = frustum || null;
    if (o) { this.ox = Math.round(o.x / 16) * 16; this.oy = Math.round(o.y / 16) * 16; this.oz = Math.round(o.z / 16) * 16; }
    for (const t of this.T.values()) { t.im.count = 0; t.lamp.count = 0; t.im.position.set(this.ox || 0, this.oy || 0, this.oz || 0); t.lamp.position.copy(t.im.position); t.sh.position.copy(t.im.position); t.sn = 0; }
  }
  add(car) {
    const t = this.typeOf(car), grp = car.model.group;
    if (this.frustum && !this.frustum.intersectsSphere(_sp.set(car.body.pos, Math.max(3, car.spec.geo.L * 0.6)))) return true;
    if (t.im.count >= this.cap) return false;
    grp.updateMatrix();
    _m.copy(grp.matrix);
    _m.elements[12] -= this.ox || 0; _m.elements[13] -= this.oy || 0; _m.elements[14] -= this.oz || 0;
    const i = t.im.count++;
    t.im.setMatrixAt(i, _m);
    t.im.setColorAt(i, car.model.paint.color);
    if (car.lights) { const j = t.lamp.count++; t.lamp.setMatrixAt(j, _m); }
    return true;
  }
  // 近くの車の影（1 台 9〜12 回の描画が、車種ごとに 1 回になる）。入りきらなければ false（本物の形で落とす）
  shadow(car) {
    const t = this.typeOf(car); if (t.sn >= 96) return false;
    const grp = car.model.group; grp.updateMatrix(); _m.copy(grp.matrix);
    _m.elements[12] -= this.ox || 0; _m.elements[13] -= this.oy || 0; _m.elements[14] -= this.oz || 0;
    t.sh.setMatrixAt(t.sn++, _m);
    return true;
  }
  end() {
    for (const t of this.T.values()) {
      t.sh.visible = t.sn > 0;
      if (t.sn) { const a = t.sh.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, t.sn * 16); a.needsUpdate = true; }
      // 使った分だけ GPU に送る。0 台の車種は描かない
      for (const im of [t.im, t.lamp]) {
        im.visible = im.count > 0;
        if (!im.count) continue;
        im.instanceMatrix.clearUpdateRanges(); im.instanceMatrix.addUpdateRange(0, im.count * 16); im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) { im.instanceColor.clearUpdateRanges(); im.instanceColor.addUpdateRange(0, im.count * 3); im.instanceColor.needsUpdate = true; }
      }
    }
  }
}
