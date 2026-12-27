// 街の小物（街灯・信号・消火栓・街路樹・光だまり…）を、チャンクごとではなく種類ごとに 1 回で描く。
// チャンクは「小物のならび」（PropList）だけを持ち、見えているチャンクの分をここで 1 つの InstancedMesh に詰める。
// 詰め直すのは、見えているチャンクが変わったときと、壊れた・信号の色が変わったときだけ
import * as THREE from 'three';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _b = new THREE.Box3();
const O = 512; // 描く原点の刻み（遠い所でも float32 の丸めでずれないように、カメラの近くの原点からの位置で持つ）

// チャンク 1 つ分・1 種類の小物。InstancedMesh と同じ呼び方で読み書きできる（壊す処理・信号の色）
class PropList {
  constructor(kind, ch, x0, z0, list, color) {
    this.kind = kind; this.ch = ch; this.x0 = x0; this.z0 = z0; this.n = list.length;
    this.a = new Float32Array(this.n * 16); this.c = color ? new Float32Array(this.n * 3).fill(1) : null;
    this.instanceMatrix = this.instanceColor = this; // needsUpdate = true で詰め直す
    this.y0 = Infinity; this.y1 = -Infinity;
    const bb = kind.geo.boundingBox || (kind.geo.computeBoundingBox(), kind.geo.boundingBox);
    for (let i = 0; i < this.n; i++) {
      const it = list[i];
      _m.compose(_p.set(it.x - x0, it.y, it.z - z0), _q.setFromAxisAngle(_up, it.yaw || 0), _s.setScalar(it.s || 1));
      _m.toArray(this.a, i * 16);
      if (it.y + bb.min.y < this.y0) this.y0 = it.y + bb.min.y;
      if (it.y + bb.max.y > this.y1) this.y1 = it.y + bb.max.y;
      if (it.parts) it.parts.push({ mesh: this, index: i });
    }
  }
  set needsUpdate(v) { this.kind.dirty = true; }
  getMatrixAt(i, m) { m.fromArray(this.a, i * 16); }
  setMatrixAt(i, m) { m.toArray(this.a, i * 16); }
  setColorAt(i, c) { c.toArray(this.c, i * 3); }
}

export class PropPool {
  constructor(scene) { this.scene = scene; this.kinds = new Map(); this.stamp = 0; }
  add(ch, x0, z0, geo, mat, list, { cast = true, receive = true, color = false } = {}) {
    if (!list.length) return null;
    const key = geo.uuid + mat.uuid;
    let k = this.kinds.get(key);
    if (!k) this.kinds.set(key, k = { geo, mat, cast, receive, color, lists: new Set(), im: null, cap: 0, dirty: true, sig: '', nS: 0 });
    const l = new PropList(k, ch, x0, z0, list, color);
    k.lists.add(l); (ch.plists || (ch.plists = [])).push(l);
    return l;
  }
  drop(ch) {
    if (!ch.plists) return;
    for (const l of ch.plists) { l.kind.lists.delete(l); l.kind.dirty = true; }
    ch.plists = null;
  }
  grow(k, n) {
    if (k.im) { this.scene.remove(k.im); k.im.dispose(); }
    k.cap = Math.ceil(n * 1.4 / 32) * 32;
    const im = k.im = new THREE.InstancedMesh(k.geo, k.mat, k.cap);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (k.color) { im.setColorAt(0, new THREE.Color(1, 1, 1)); im.instanceColor.setUsage(THREE.DynamicDrawUsage); }
    im.castShadow = k.cast; im.receiveShadow = k.receive; im.frustumCulled = false; im.matrixAutoUpdate = false; im.userData.city = true;
    // 影の地図には、影に入るチャンクの分（先頭に詰めてある）だけを描く
    if (k.cast) { im.onBeforeShadow = () => { im.count = k.nS; }; im.onAfterShadow = () => { im.count = k.n; }; }
    this.scene.add(im);
  }
  // 描く直前に呼ぶ。view: カメラの視錐台、shadow: 影のカメラの視錐台（影なしなら null）
  pack(chunks, cam, view, shadow) {
    const ox = Math.round(cam.x / O) * O, oz = Math.round(cam.z / O) * O;
    let h = (ox * 31 + oz) | 0;
    for (const ch of chunks.values()) {
      if (!ch.plists) continue;
      let v = 0;
      if (ch.props.visible) {
        const l = ch.plists[0]; _b.min.set(l.x0 - 9, ch.pymin, l.z0 - 9); _b.max.set(l.x0 + 109, ch.pymax, l.z0 + 109);
        if (view.intersectsBox(_b)) v = 1;
        if (shadow && shadow.intersectsBox(_b)) v |= 2;
      }
      ch._pv = v;
      if (v) h = (Math.imul(h ^ (ch.cx * 73856093 ^ ch.cz * 19349663 ^ v * 83492791), 16777619) + 1) | 0;
    }
    for (const k of this.kinds.values()) {
      if (!k.mat.visible) { if (k.im) k.im.visible = false; continue; }
      if (!k.dirty && k.sig === h) { if (k.im) k.im.visible = k.n > 0; continue; }
      k.dirty = false; k.sig = h;
      let n = 0; for (const l of k.lists) if (l.ch._pv && (k.cast || l.ch._pv & 1)) n += l.n;
      k.n = n; k.nS = 0;
      if (!n) { if (k.im) k.im.visible = false; continue; }
      if (n > k.cap) this.grow(k, n);
      const im = k.im, A = im.instanceMatrix.array, C = k.color ? im.instanceColor.array : null;
      let i = 0;
      for (let pass = 0; pass < 2; pass++) {
        for (const l of k.lists) {
          const v = l.ch._pv; if (!v || (!k.cast && !(v & 1)) || ((v & 2) !== 0) === (pass === 1)) continue;
          A.set(l.a, i * 16); if (C) C.set(l.c, i * 3);
          const dx = l.x0 - ox, dz = l.z0 - oz;
          for (let j = 0; j < l.n; j++, i++) { A[i * 16 + 12] += dx; A[i * 16 + 14] += dz; }
        }
        if (!pass) k.nS = i;
      }
      im.count = n; im.visible = true;
      if (im.position.x !== ox || im.position.z !== oz || !im.userData.at) { im.userData.at = 1; im.position.set(ox, 0, oz); im.updateMatrix(); }
      const a = im.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, n * 16); a.needsUpdate = true;
      if (C) { const c = im.instanceColor; c.clearUpdateRanges(); c.addUpdateRange(0, n * 3); c.needsUpdate = true; }
    }
  }
}
