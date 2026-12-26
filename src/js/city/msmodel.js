// 追加の MS 7 機のモデル（読み込みと組み立て）。元のモデルはどれも CC BY 4.0（作者は MS_INFO）。骨への割り当て・軽量化・大きさ・形式を変更
// 単位 m・足の裏が原点・骨の中は -Z が前（F91 と同じ）
import * as THREE from 'three';
import { msFog } from './materials.js';

const SK = 'https://sketchfab.com/3d-models/none-';
export const MS_INFO = {
  nu: { name: 'νガンダム', h: 22, by: 'JUSTGAME', url: SK + '9a25bd30a2f2425d9a118ca107da4dd0' },
  sinanju: { name: 'シナンジュ', h: 22.6, by: 'Mr.Kimono', url: SK + '01703db211c44aca8c378dd2f8296f94' },
  xi: { name: 'Ξガンダム', h: 26, by: 'Mr.Kimono', url: SK + '84ebc5ac5c8248a1b86a72ffd12b84d6' },
  god: { name: 'ゴッドガンダム', h: 16.6, by: 'JUSTGAME', url: SK + '4ace06209e3a4517ae60e34f6e0c01ff' },
  gouf: { name: 'グフカスタム', h: 18.2, by: 'Ryanwill679', url: SK + 'bbde710f82294133950139d80a32875f' },
  fau: { name: 'フルアーマー・ユニコーン', h: 19.7, by: 'JUSTGAME', url: SK + 'e1f5ecac3fb248edb3fca1e321d60e86' },
  acguy: { name: 'アッガイ', h: 19.2, by: 'JUSTGAME', url: SK + '9dec0ae9c174437abd4afd4b68635729' },
};
const cache = {};
export function loadMsAsset(k) {
  if (cache[k]) return cache[k];
  const base = new URL('./assets/', import.meta.url);
  const p = cache[k] = Promise.all([
    fetch(new URL(`ms_${k}.bin?v=3`, base)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }),
    new THREE.TextureLoader().loadAsync(new URL(`ms_${k}.webp?v=3`, base).href),
  ]).then(([buf, tex]) => {
    tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 8;
    const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n;
    const geo = head.geo.map((g) => {
      const q = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(new Float32Array(buf, at + g.o, g.v * 8), 8);
      q.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); q.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 3)); q.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 6));
      q.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, at + g.o + g.v * 32, g.i), 1));
      return { b: g.b, t: g.t, q };
    });
    return { k, h: head.h, bones: head.bones, geo, tex };
  });
  p.catch(() => { delete cache[k]; });
  return p;
}
export function buildMs(A) {
  const mat = new THREE.MeshStandardMaterial({ map: A.tex, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide });
  const glow = new THREE.MeshStandardMaterial({ map: A.tex, emissiveMap: A.tex, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.5, side: THREE.DoubleSide });
  const root = new THREE.Group(), model = new THREE.Group(), bones = { root: new THREE.Group() }, at = { root: [0, 0, 0] };
  bones.root.userData.rest = bones.root.rotation.clone(); model.add(bones.root);
  for (const b of A.bones) {
    const g = bones[b.n] = new THREE.Group(), q = at[b.p]; at[b.n] = b.o; g.name = b.n; g.rotation.order = 'ZYX';
    g.position.set(b.o[0] - q[0], b.o[1] - q[1], b.o[2] - q[2]); g.userData.rest = g.rotation.clone(); g.userData.p0 = g.position.clone(); bones[b.p].add(g);
  }
  for (const g of A.geo) { const m = new THREE.Mesh(g.q, g.t ? glow : mat); m.castShadow = m.receiveShadow = true; bones[g.b].add(m); }
  const M = { root, model, bones, mat, mats: [mat, glow], scale: 1 }, k = A.k, z = A.h / 18;
  const part = (n, p, x, y, w, rx = 0) => { const g = bones[n] = new THREE.Group(); g.name = n; g.rotation.order = 'ZYX'; g.position.set(x, y, w); g.rotation.x = rx; g.userData.rest = g.rotation.clone(); g.userData.p0 = g.position.clone(); bones[p].add(g); g.visible = false; return g; };
  if (k !== 'gouf' && k !== 'acguy') { // ビームサーベル（右手の中。ふだんは出さない）
    const c = { sinanju: [0xffe0ec, 0xff3a78], xi: [0xffe0f4, 0xff4ac0], fau: [0xffe0ec, 0xff4a7a], god: [0xe0ffe8, 0x3cf07a] }[k] || [0xd8ffe0, 0x16f04a], sb = part('saber', 'handR', 0.1, -0.9 * z, -0.4 * z, -1.45);
    const cyl = (r, l, m, y) => { const q = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8 * z, r * z, l * z, 10), m); q.position.y = y * z; sb.add(q); };
    cyl(0.15, 1.5, new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.5 }), 0);
    cyl(0.1, 10, new THREE.MeshBasicMaterial({ color: c[0], toneMapped: false }), 5.7);
    cyl(0.34, 10.2, new THREE.MeshBasicMaterial({ color: c[1], transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false }), 5.75);
  }
  if (k === 'nu') { // ファンネルのバリア（全身を囲む四面体。4 つの頂点にファンネルが来る）
    const g = part('barrier', 'root', 0, 0, 0), T = M.tetra = [0, 1, 2].map((i) => new THREE.Vector3(Math.sin(i * 2.0944) * 27.7, 0.5, Math.cos(i * 2.0944) * 27.7)).concat(new THREE.Vector3(0, 39.7, 0)), q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 3, 1, 2, 3, 2, 0, 3, 0, 2, 1].flatMap((i) => T[i].toArray()), 3)); q.computeVertexNormals();
    M.barMat = new THREE.MeshBasicMaterial({ color: 0x3df0b0, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    g.add(new THREE.Mesh(q, M.barMat));
    const lm = new THREE.MeshBasicMaterial({ color: 0x9dffe0, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false });
    for (const [a, b] of [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]]) { const l = T[a].distanceTo(T[b]), c = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, l, 6), lm); c.position.lerpVectors(T[a], T[b], 0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), T[b].clone().sub(T[a]).normalize()); g.add(c); }
  }
  if (k === 'god') { // 必殺技で光る右手
    const g = part('orb', 'handR', 0, -1.1, -0.4), ball = (r, c, o) => g.add(new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, toneMapped: false })));
    ball(1.1, 0xfff2c0, 0.75); ball(1.7, 0xffa030, 0.4); ball(2.5, 0xff5a10, 0.2);
  }
  model.rotation.y = Math.PI; root.add(model); msFog(root);
  return M;
}
