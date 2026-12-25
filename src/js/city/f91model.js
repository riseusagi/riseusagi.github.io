// F91 のモデル。"F91 Gundam" by JUSTGAME（https://sketchfab.com/3d-models/f91-gundam-76de079c2d5e4c569884df89e6af63d1）CC BY 4.0
// 骨への割り当て・大きさ・形式を変更（tools/f91_city.py → assets/f91.bin）。単位 m・足の裏が原点・骨の中は -Z が前（ジムと同じ）
import * as THREE from 'three';
import { msFog } from './materials.js';

export const F91_H = 15.2;
let asset = null;
export function loadF91Asset() {
  if (asset) return asset;
  const base = new URL('./assets/', import.meta.url), tl = new THREE.TextureLoader();
  const tex = async (n) => { const t = await tl.loadAsync(new URL(n, base).href); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  asset = Promise.all([fetch(new URL('f91.bin?v=1', base)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }), tex('f91_0.webp?v=1'), tex('f91_1.webp?v=1')]).then(([buf, a, b]) => {
    const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n;
    const geo = head.geo.map((g) => {
      const q = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(new Float32Array(buf, at + g.o, g.v * 8), 8);
      q.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); q.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 3)); q.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 6));
      q.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, at + g.o + g.v * 32, g.i), 1));
      return { b: g.b, t: g.t, q };
    });
    return { bones: head.bones, geo, tex: [a, b] };
  });
  asset.catch(() => { asset = null; });
  return asset;
}
export function buildF91(A) {
  const mats = A.tex.map((map) => new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide }));
  const root = new THREE.Group(), model = new THREE.Group(), bones = { root: new THREE.Group() }, at = { root: [0, 0, 0] };
  bones.root.userData.rest = bones.root.rotation.clone(); model.add(bones.root);
  for (const b of A.bones) {
    const g = bones[b.n] = new THREE.Group(), q = at[b.p]; at[b.n] = b.o; g.name = b.n; g.rotation.order = 'ZYX';
    g.position.set(b.o[0] - q[0], b.o[1] - q[1], b.o[2] - q[2]); g.userData.rest = g.rotation.clone(); g.userData.p0 = g.position.clone(); bones[b.p].add(g);
  }
  for (const g of A.geo) { const m = new THREE.Mesh(g.q, mats[g.t]); m.castShadow = m.receiveShadow = true; bones[g.b].add(m); }
  // ビームサーベル（右手の中。ふだんは出さない）
  const sb = bones.saber = new THREE.Group(); sb.name = 'saber'; sb.position.set(0.23, -0.53, -0.12); sb.rotation.x = -1.45; sb.userData.rest = sb.rotation.clone(); bones.handR.add(sb); // にぎりの中心
  const cyl = (r, l, m, y) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r, l, 10), m); c.position.y = y; sb.add(c); return c; };
  cyl(0.14, 1.3, new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.5 }), 0);
  cyl(0.09, 8.5, new THREE.MeshBasicMaterial({ color: 0xd8ffe0, toneMapped: false }), 4.9);
  cyl(0.3, 8.7, new THREE.MeshBasicMaterial({ color: 0x16f04a, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false }), 4.95);
  sb.visible = false;
  // ビームシールド（左の前腕。防ぐときだけ出す）
  const sh = bones.shield = new THREE.Group(); sh.name = 'shield'; sh.rotation.order = 'ZYX'; sh.userData.rest = sh.rotation.clone(); sh.position.set(-0.4, -1.3, 0); bones.elbowL.add(sh);
  const hex = (k) => { const q = new THREE.Shape(); [[0, 4.6], [2.3, 2.9], [2.5, -1.6], [0, -5], [-2.5, -1.6], [-2.3, 2.9]].forEach(([x, y], i) => (i ? q.lineTo(x * k, y * k) : q.moveTo(x * k, y * k))); return new THREE.ShapeGeometry(q); };
  for (const [k, c, o] of [[1, 0x1fe56a, 0.34], [0.8, 0x5dff9a, 0.3], [0.4, 0xd8ffe6, 0.34]]) {
    const q = new THREE.Mesh(hex(k), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })); q.position.z = -1.5 - (1 - k) * 0.3; sh.add(q);
  }
  sh.visible = false;
  model.rotation.y = Math.PI; root.add(model); msFog(root);
  return { root, model, bones, mat: mats[1], mats, scale: 1 };
}
