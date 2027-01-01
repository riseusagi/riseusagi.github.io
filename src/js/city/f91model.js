// F91 のモデル。"F91 Gundam" by JUSTGAME（https://sketchfab.com/3d-models/f91-gundam-76de079c2d5e4c569884df89e6af63d1）CC BY 4.0
// 骨への割り当て・大きさ・形式を変更（tools/f91_city.py → assets/f91.bin）。単位 m・足の裏が原点・骨の中は -Z が前（ジムと同じ）
import * as THREE from 'three';
import { addEyes } from './eyes.js';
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
// フェイスオープン: 元のモデルの口もとの板は左右 2 枚に分かれていて、奥に中の顔がある。板だけを取り出して動かせるようにする
// 口もとの板の三角形かどうか（絵の場所と位置で見分ける）。0 = ちがう, 1 / -1 = 骨の +x 側 / -x 側
function plateSide(P, U, a, b, c) {
  const x = (P.getX(a) + P.getX(b) + P.getX(c)) / 3, y = (P.getY(a) + P.getY(b) + P.getY(c)) / 3, z = (P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3;
  if (y < 0.13 || y > 0.8 || z > -0.2 || Math.abs(x - 0.02) > 0.45) return 0;
  const u = (U.getX(a) + U.getX(b) + U.getX(c)) / 3, v = (U.getY(a) + U.getY(b) + U.getY(c)) / 3;
  if (!((u < 0.0665 && v > 0.062 && v < 0.146) || (u > 0.09 && u < 0.108 && v > 0.155 && v < 0.205))) return 0;
  if (Math.abs(x - 0.02) > 0.004) return x > 0.02 ? 1 : -1;
  const ny = (P.getY(b) - P.getY(a)) * (P.getZ(c) - P.getZ(a)) - (P.getZ(b) - P.getZ(a)) * (P.getY(c) - P.getY(a)); // 合わせ目の面: 向きの反対側の板
  return ny > 0 ? -1 : 1;
}
function splitHead(g) {
  const P = g.attributes.position, U = g.attributes.uv, X = g.index, L = { 0: [], 1: [], '-1': [] };
  for (let i = 0; i < X.count; i += 3) { const a = X.getX(i), b = X.getX(i + 1), c = X.getX(i + 2); L[plateSide(P, U, a, b, c)].push(a, b, c); }
  return [0, 1, -1].map((k) => { const m = new Map(), ix = L[k].map((v) => { if (!m.has(v)) m.set(v, m.size); return m.get(v); }), o = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'uv']) { const A = g.attributes[n], z = A.itemSize, B = new Float32Array(m.size * z); for (const [v, w] of m) for (let q = 0; q < z; q++) B[w * z + q] = A.getComponent(v, q); o.setAttribute(n, new THREE.BufferAttribute(B, z)); }
    o.setIndex(ix); return o; });
}
// 中の顔に足す段: 頬の板（下の端が「Λ」形）と、赤いあごをまたぐ「Λ」形の唇の 2 段目
function faceSteps() {
  const pos = [], uv = [], lp = (T, x) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const a = T[i - 1], b = T[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return T[T.length - 1][1]; };
  const tri = (dark, ...v) => { for (const q of v) { pos.push(q[0], q[1], -q[2]); uv.push(...(dark === 2 ? [0.117, 0.103] : dark ? [0.087, 0.109] : [0.022, 0.087])); } };
  const quad = (dark, a, b, c, e) => { tri(dark, a, b, c); tri(dark, b, e, c); };
  const plate = (xs, top, bot, h, th, rows, bv) => { // bv: 段のふちを斜めにして、正面からも影の線として見せる幅（上, 下）
    for (const s of [1, -1]) {
      const at = xs.map((x) => { const a = lp(top, x), b = lp(bot, x); return Array.from({ length: rows + 1 }, (_, j) => { const y = a + (b - a) * j / rows; return [0.02 + s * x, y, h(x, y)]; }); }), back = (q, e = 0) => [q[0], q[1] + (e > 0 ? bv[0] : e < 0 ? -bv[1] : 0), q[2] - th];
      for (let i = 0; i + 1 < at.length; i++) {
        for (let j = 0; j < rows; j++) quad(false, at[i][j], at[i + 1][j], at[i][j + 1], at[i + 1][j + 1]);
        for (const j of [0, rows]) { const e = j ? -1 : 1; quad(j ? 1 : bv[0] ? 2 : 0, at[i][j], at[i + 1][j], back(at[i][j], e), back(at[i + 1][j], e)); }
      }
      const e = at[at.length - 1]; for (let j = 0; j < rows; j++) quad(true, e[j], e[j + 1], back(e[j]), back(e[j + 1]));
    }
  };
  plate([0, 0.06, 0.085, 0.12, 0.155, 0.2, 0.25, 0.29], [[0, 0.7], [0.29, 0.69]], [[0, 0.505], [0.085, 0.505], [0.155, 0.345], [0.2, 0.315], [0.29, 0.47]], (x, y) => 0.73 - 0.3 * Math.max(0, x - 0.06) - 0.12 * (0.7 - y), 0.08, 4, [0, 0.022]);
  plate([0, 0.04, 0.075, 0.1, 0.13, 0.165, 0.19], [[0, 0.435], [0.075, 0.435], [0.165, 0.24], [0.19, 0.225]], [[0, 0.345], [0.075, 0.345], [0.1, 0.165], [0.19, 0.165]], (x, y) => 0.655 + (y - 0.33) * (y > 0.33 ? 0.2 : 0.5) - 0.2 * Math.max(0, x - 0.08), 0.05, 2, [0.014, 0.01]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  return g;
}
let headGeo = null, stepGeo = null;
// 最大稼働の見た目（k 0〜1）: 口もとの板が左右に割れて頬の中へ入り、中の顔が出て、肩の開口部から放熱フィンが 3 枚ずつ滑り出る
export function setMaxLook(M, k) {
  const e = (a, b) => { const t = Math.min(1, Math.max(0, (k - a) / (b - a))); return t * t * (3 - 2 * t); };
  const o = e(0.05, 0.6), q = e(0.2, 0.95), f = e(0.1, 1);
  for (const m of M.mask) { const s = m.userData.s, c = 1 - 0.97 * q; m.visible = k < 0.96; m.scale.x = c; m.position.set((0.02 + s * 0.42) * (1 - c) + s * 0.03 * o, -0.07 * o, -0.03 * o * (1 - q)); }
  for (const s of ['L', 'R']) for (let i = 0; i < 3; i++) { const g = M.bones['fin' + s + i], p = g.userData.p0; g.position.set(p.x + (s === 'L' ? -1 : 1) * 1.65 * f, p.y, p.z); }
  M.steps.visible = k > 0.02;
  M.finMat.emissiveIntensity = f * 0.2;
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
  // 放熱フィン: 出ているあいだは少し熱を持った色になるので、材質を分ける
  const finMat = mats[1].clone(); finMat.emissive = new THREE.Color(0xff8a2a); finMat.emissiveIntensity = 0;
  for (const s of ['L', 'R']) for (let i = 0; i < 3; i++) bones['fin' + s + i].traverse((m) => { if (m.isMesh) m.material = finMat; });
  const hm = bones.head.children.find((o) => o.isMesh && o.material === mats[1]);
  headGeo ||= splitHead(hm.geometry); hm.geometry = headGeo[0];
  stepGeo ||= faceSteps();
  const steps = new THREE.Mesh(stepGeo, mats[1]); steps.castShadow = steps.receiveShadow = true; steps.visible = false; bones.head.add(steps);
  const mask = [1, -1].map((s, i) => { const m = new THREE.Mesh(headGeo[i + 1], mats[1]); m.userData.s = s; m.castShadow = m.receiveShadow = true; bones.head.add(m); return m; });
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
  return addEyes({ root, model, bones, mat: mats[1], mats, mask, steps, finMat, scale: 1 }, 'f91');
}
