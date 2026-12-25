// 面白コスチュームとエフェクト（服屋・クローゼットの「コスチューム」）
// 1 着 = 部品の表。骨（human.js の M の番号）に形を付けるだけなので、行を足せば増やせる
import * as THREE from 'three';

const V2 = (x, y) => new THREE.Vector2(x, y);
// ---------------------------------------------------------------- 形
// YZ 平面の曲線に沿った太さの変わる筒（しっぽ・バナナ・馬の首）。pts: [y, z, 横の半径, 前後の半径]
function loft(pts, seg = 14, sub = 5) {
  const cv = new THREE.CatmullRomCurve3(pts.map(([y, z]) => new THREE.Vector3(0, y, z))), n = (pts.length - 1) * sub;
  const pos = [], idx = [], at = (t, k) => { const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), u = f - i; return pts[i][k] + (pts[i + 1][k] - pts[i][k]) * u; };
  for (let i = 0; i <= n; i++) {
    const t = i / n, c = cv.getPoint(t), T = cv.getTangent(t), rx = at(t, 2), ry = at(t, 3);
    for (let j = 0; j < seg; j++) { const a = j / seg * Math.PI * 2, s = Math.sin(a) * ry; pos.push(Math.cos(a) * rx, c.y + T.z * s, c.z - T.y * s); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + (j + 1) % seg; idx.push(a, a + seg, b, b, a + seg, b + seg); }
  for (const i of [0, n]) { const c = cv.getPoint(i / n), k = pos.length / 3; pos.push(0, c.y, c.z); for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + (j + 1) % seg; idx.push(k, i ? b : a, i ? a : b); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const plate = (pts, d, side) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => V2(x, y))), { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); if (side) g.rotateY(-Math.PI / 2); return g; }; // side: 絵の x を前後（z）に
const G = (t, a, w) => Math.exp(-(((t - a) / w) ** 2));
// 鉄仮面の顔: 球を、眉・目のくぼみ・ほお・鼻すじ・細くなって前に出るあごに変形
function maskGeo() {
  const g = new THREE.SphereGeometry(1, 48, 40), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const f = Math.max(0, z), ax = Math.abs(x), low = Math.min(1, Math.max(0, (-0.15 - y) / 0.6));
    z += f * (0.13 * G(y, 0.27, 0.08) * (0.6 + 0.6 * ax) - 0.24 * G(y, 0.1, 0.1) * G(ax, 0.42, 0.24) + 0.16 * G(ax, 0, 0.11) * G(y, -0.02, 0.22) + 0.1 * G(y, -0.16, 0.1) * G(ax, 0.5, 0.18) - 0.14 * G(y, -0.45, 0.14) * G(ax, 0.55, 0.16));
    if (z > -0.35) { z += low * 0.2 * f; x *= 1 - 0.36 * low; y -= low * 0.22; }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals(); return g;
}
function pumpGeo() {
  const g = new THREE.SphereGeometry(1, 48, 24), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(x, z), k = 0.86 + 0.14 * Math.sqrt(Math.abs(Math.sin(a * 5))), d = 1 - 0.25 * Math.exp(-((x * x + z * z) / 0.08)); p.setXYZ(i, x * k, y * d, z * k); }
  g.computeVertexNormals(); return g;
}
function crownGeo() {
  const g = new THREE.CylinderGeometry(1.08, 1, 1, 24, 1, true), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0 && i % 25 % 3 !== 0) p.setY(i, i % 25 % 3 === 1 ? 0.05 : 0.05);
  g.computeVertexNormals(); return g;
}
function capeGeo() {
  const g = new THREE.PlaneGeometry(1, 1, 24, 10), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) * 2, t = 0.5 - p.getY(i), w = 0.2 + 0.16 * t; p.setXYZ(i, u * w, -t, -0.1 + 0.1 * u * u * (1 - 0.4 * t) + 0.022 * t * Math.sin(u * 13)); }
  g.computeVertexNormals(); return g;
}
const arcPts = (r0, r1, a0, a1, dy, n = 14) => { const o = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; o.push([Math.cos(a) * r0, Math.sin(a) * r0]); } for (let i = n; i >= 0; i--) { const a = a0 + (a1 - a0) * i / n; o.push([Math.cos(a) * r1, Math.sin(a) * r1 + dy]); } return o; };
const starPts = Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.42 : 1; return [Math.cos(a) * r, Math.sin(a) * r]; });
const GEO = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  sph: () => new THREE.SphereGeometry(1, 22, 16),
  caps: () => new THREE.CapsuleGeometry(0.5, 1, 6, 16),
  cyl: () => new THREE.CylinderGeometry(1, 1, 1, 20),
  cone: () => new THREE.ConeGeometry(1, 1, 16),
  cone4: () => new THREE.ConeGeometry(1, 1, 4),
  tor: () => new THREE.TorusGeometry(1, 0.22, 10, 24).rotateX(Math.PI / 2),
  dome: () => new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
  flare: () => new THREE.CylinderGeometry(1, 0.62, 1, 24, 1, true),           // 上に開いた筒（えり）
  skirt: () => new THREE.CylinderGeometry(0.72, 1, 1, 24, 1, true),           // 下に開いた筒
  neckg: () => new THREE.CylinderGeometry(0.72, 1, 1, 24, 1, true, Math.PI * 0.32, Math.PI * 1.36), // かぶとのしころ（前は開く）
  tri: () => plate([[-1, -0.7], [1, -0.7], [0, 1]], 0.3),
  star: () => plate(starPts, 0.3),
  cres: () => plate(arcPts(1, 0.92, Math.PI * 1.06, Math.PI * 1.94, 0.3), 0.08),
  mask: maskGeo, pump: pumpGeo, crown: crownGeo, cape: capeGeo,
  crest: () => plate([[0.035, 0.205], [0.012, 0.33], [-0.05, 0.362], [-0.12, 0.345], [-0.185, 0.275], [-0.215, 0.17], [-0.2, 0.05], [-0.15, -0.02], [-0.1, 0.06], [-0.095, 0.14], [-0.06, 0.2], [-0.01, 0.222]], 0.016, true),
  comb: () => plate([[0.09, 0], [0.1, 0.06], [0.06, 0.08], [0.035, 0.045], [0.02, 0.1], [-0.02, 0.105], [-0.035, 0.05], [-0.06, 0.08], [-0.1, 0.06], [-0.1, 0]], 0.03, true),
  fin: () => plate([[0.12, 0], [0.02, 0.16], [-0.13, 0.26], [-0.1, 0.12], [-0.12, 0]], 0.035, true),
  wing: () => plate([[0.08, 0], [0.1, -0.15], [0.02, -0.33], [-0.02, -0.25], [-0.08, -0.29], [-0.09, -0.19], [-0.14, -0.19], [-0.1, 0]], 0.03, true),
  dtail: () => loft([[0.06, 0, 0.13, 0.13], [-0.06, -0.16, 0.11, 0.11], [-0.22, -0.34, 0.075, 0.075], [-0.3, -0.56, 0.045, 0.045], [-0.24, -0.76, 0.01, 0.01]]),
  banana: () => loft([[-0.42, 0.13, 0.03, 0.03], [-0.36, 0.07, 0.13, 0.11], [-0.1, -0.02, 0.2, 0.17], [0.25, -0.055, 0.21, 0.18], [0.55, -0.03, 0.18, 0.15], [0.82, 0.05, 0.1, 0.09], [0.94, 0.11, 0.035, 0.035], [1.04, 0.15, 0.035, 0.035]], 12),
  horse: () => loft([[-0.16, -0.05, 0.1, 0.13], [0.0, -0.01, 0.1, 0.13], [0.16, 0.03, 0.095, 0.125], [0.2, 0.13, 0.085, 0.1], [0.12, 0.25, 0.065, 0.075], [0.04, 0.35, 0.06, 0.062], [0.0, 0.4, 0.045, 0.045]]),
  mane: () => loft([[-0.14, -0.17, 0.02, 0.03], [0.02, -0.15, 0.025, 0.05], [0.2, -0.1, 0.028, 0.055], [0.31, 0.0, 0.03, 0.05], [0.25, 0.12, 0.018, 0.03]]),
};
const MAT = {
  c: () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, side: THREE.DoubleSide }),                    // 布
  m: () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.62, side: THREE.DoubleSide }),    // 金属
  s: () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0.05, side: THREE.DoubleSide }),   // つや
  g: () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.7, 1.7) }),                                         // 光る
};
const geoC = new Map();
export const costumeGeo = (k) => { let g = geoC.get(k); if (!g) geoC.set(k, g = GEO[k]()); return g; };
export const costumeMat = (k) => MAT[k]();

// ---------------------------------------------------------------- 部品の書き方
const PEL = 1, CH = 2, HD = 3, UA = [4, 6], FA = [5, 7], TH = [8, 10], SH = [9, 11], FT = [12, 13];
const p1 = (b, g, m, c, p, s, r, f) => [{ b, g, m, c, p, s: Array.isArray(s) ? s : [s, s, s], r: r || [0, 0, 0], f: f || 0 }];
const lr = (b, g, m, c, p, s, r, f) => [...p1(b, g, m, c, p, s, r, f), ...p1(b, g, m, c, [-p[0], p[1], p[2]], s, r ? [r[0], -r[1], -r[2]] : null, f)]; // 左右対称
const each = (bs, g, m, c, p, s, r, f) => bs.flatMap((b, i) => p1(b, g, m, c, i ? [-p[0], p[1], p[2]] : p, s, r && i ? [r[0], -r[1], -r[2]] : r, f)); // 左右の手足
const CAPE = 1; // f: マント（速いほどなびく。座ると描かない）
const suit = (c, k = 1.25) => [ // 着ぐるみのもこもこの手足
  ...each(UA, 'caps', 'c', c, [0, -0.14, 0], [0.13 * k, 0.12, 0.13 * k]), ...each(FA, 'caps', 'c', c, [0, -0.11, 0], [0.105 * k, 0.1, 0.105 * k]),
  ...each(TH, 'caps', 'c', c, [0, -0.2, 0], [0.175 * k, 0.16, 0.175 * k]), ...each(SH, 'caps', 'c', c, [0, -0.19, 0], [0.13 * k, 0.15, 0.13 * k])];
const beard = (c) => [...p1(HD, 'sph', 'c', c, [0, 0.0, 0.055], [0.088, 0.085, 0.07]), ...p1(HD, 'sph', 'c', c, [0, -0.07, 0.065], [0.06, 0.08, 0.045]), ...lr(HD, 'sph', 'c', c, [0.032, 0.052, 0.105], [0.038, 0.014, 0.016], [0, 0, -0.25])];
const tie = (c) => [...p1(CH, 'box', 'c', 0xf2f2f2, [0, 0.33, 0.1], [0.1, 0.17, 0.03], [-0.2, 0, 0]), ...p1(CH, 'box', 'c', c, [0, 0.28, 0.118], [0.035, 0.26, 0.012], [-0.05, 0, 0])];

const eyes = (y = 0.118, z = 0.094) => lr(HD, 'sph', 's', 0x16161a, [0.034, y, z], [0.011, 0.014, 0.01]);
const SKIN = -1; // c: 着ている人の肌の色
const GOLD = 0xd9a83a, IRON = 0xd3d7dc, NAVYP = 0x4b2f78;
// look: 服の色などの上書き（skin は手・首まで覆うときだけ）
export const COSTUMES = [null,
  { name: '鉄仮面', look: { shirt: 0x2c131f, pants: 0x271019, shoes: 0x120a0e, skin: 0xeeeeec }, parts: [
    ...p1(HD, 'mask', 'm', IRON, [0, 0.1, 0.0], [0.112, 0.142, 0.128]),
    ...p1(HD, 'crest', 'm', 0xc4c9d0, [0, 0, 0], 1),
    ...lr(HD, 'cyl', 'm', 0xb9bfc7, [0.112, 0.105, -0.012], [0.042, 0.03, 0.042], [0, 0, Math.PI / 2]), ...lr(HD, 'cyl', 'm', 0x8b929c, [0.128, 0.105, -0.012], [0.025, 0.012, 0.025], [0, 0, Math.PI / 2]),
    ...lr(HD, 'sph', 'c', 0x0b0d12, [0.045, 0.114, 0.092], [0.034, 0.016, 0.022], [0, 0.35, 0.22]), ...lr(HD, 'sph', 'g', 0x1f7bff, [0.045, 0.114, 0.1], [0.027, 0.0095, 0.018], [0, 0.35, 0.22]),
    ...p1(HD, 'cone4', 'c', 0x15161a, [0, 0.18, 0.106], [0.008, 0.05, 0.005], [2.5, 0, 0]), ...lr(HD, 'cone4', 'c', 0x15161a, [0.016, 0.183, 0.1025], [0.007, 0.042, 0.005], [2.5, 0, -0.45]), ...lr(HD, 'cone4', 'c', 0x15161a, [0.031, 0.19, 0.0925], [0.006, 0.036, 0.006], [2.5, 0.25, -0.9]), // 額の紋
    ...p1(HD, 'tri', 'c', 0x15161a, [0, 0.064, 0.137], [0.008, 0.012, 0.02]), ...p1(HD, 'box', 'c', 0x2a2d33, [0, 0.0, 0.1155], [0.05, 0.004, 0.013]), ...[-0.02, -0.007, 0.007, 0.02].flatMap((x) => p1(HD, 'box', 'c', 0x2a2d33, [x, 0.0, 0.1165 - Math.abs(x) * 0.22], [0.003, 0.036, 0.012], [0.32, 0, 0])), // 鼻・歯のような溝
    ...p1(CH, 'flare', 'c', 0x100b10, [0, 0.475, -0.015], [0.165, 0.15, 0.145], [-0.12, 0, 0]),                 // 黒い高いえり
    ...p1(CH, 'tor', 'c', NAVYP, [0, 0.415, 0.005], [0.115, 0.16, 0.1], [0.12, 0, 0]), ...p1(CH, 'tor', 'c', 0x5a3a8e, [0, 0.385, 0.01], [0.145, 0.16, 0.112], [0.2, 0, 0.05]), // 首まわりの紫の布
    ...p1(CH, 'cape', 'c', NAVYP, [0, 0.42, -0.02], [1.35, 1.12, 1.1], null, CAPE),
    ...lr(CH, 'box', 'm', GOLD, [0.036, 0.2, 0.098], [0.042, 0.27, 0.036]), ...lr(CH, 'box', 'm', 0xf0c65a, [0.036, 0.2, 0.108], [0.014, 0.25, 0.026]), ...p1(PEL, 'box', 'm', GOLD, [0, 0.06, 0.09], [0.13, 0.055, 0.04]), ...p1(PEL, 'cyl', 'c', 0x171017, [0, 0.06, 0], [0.172, 0.05, 0.116]), // 金の帯
    ...each(UA, 'sph', 'c', 0x3a1826, [0.015, 0.005, 0], [0.092, 0.06, 0.092]), ...each(UA, 'tor', 'm', GOLD, [0.02, -0.012, 0], [0.083, 0.05, 0.083], [0, 0, 0.25]), ...each(UA, 'sph', 's', 0xd0262a, [0.03, 0.045, 0.05], [0.018, 0.018, 0.018]), // 肩章
    ...each(FA, 'cyl', 'm', GOLD, [0, -0.185, 0], [0.05, 0.075, 0.05]), ...each(SH, 'caps', 'c', 0x120a0e, [0, -0.25, 0], [0.12, 0.11, 0.125])] },
  { name: '宇宙飛行士', look: { shirt: 0xe9ebee, pants: 0xe9ebee, shoes: 0xcfd3d8, skin: 0xd8dbdf }, parts: [...suit(0xe9ebee, 1.12),
    ...p1(CH, 'caps', 'c', 0xe9ebee, [0, 0.2, 0], [0.44, 0.22, 0.3]), ...p1(HD, 'sph', 's', 0xf2f4f6, [0, 0.1, -0.005], [0.165, 0.17, 0.165]), ...p1(HD, 'sph', 'm', 0xe0a030, [0, 0.1, 0.045], [0.135, 0.115, 0.14]), ...p1(CH, 'tor', 'm', 0xb8bec6, [0, 0.46, 0], [0.125, 0.13, 0.125]),
    ...p1(CH, 'box', 'c', 0xd4d8dc, [0, 0.24, -0.23], [0.38, 0.5, 0.2]), ...p1(CH, 'box', 's', 0x5a626c, [0, 0.24, 0.155], [0.2, 0.13, 0.05]), ...p1(CH, 'box', 'g', 0x3fd0ff, [-0.045, 0.265, 0.182], [0.07, 0.04, 0.01]), ...[[0.03, 0xff3a30], [0.055, 0xffc22a], [0.08, 0x38d860]].flatMap(([x, c]) => p1(CH, 'sph', 'g', c, [x, 0.265, 0.182], 0.01)),
    ...each(UA, 'cyl', 'c', 0xd8352a, [0, -0.12, 0], [0.088, 0.03, 0.088]), ...each(SH, 'cyl', 'c', 0x2a62c8, [0, -0.3, 0], [0.086, 0.03, 0.086]), ...each(FT, 'caps', 'c', 0xb8bec6, [0, -0.02, 0.045], [0.14, 0.09, 0.14], [Math.PI / 2, 0, 0])] },
  { name: '恐竜の着ぐるみ', look: { shirt: 0x3f9a4a, pants: 0x3f9a4a, shoes: 0x2f7a3a }, parts: [...suit(0x3f9a4a),
    ...p1(CH, 'caps', 'c', 0x3f9a4a, [0, 0.13, 0], [0.45, 0.28, 0.34]), ...p1(CH, 'sph', 'c', 0xe8dc9a, [0, 0.12, 0.075], [0.155, 0.25, 0.115]), ...p1(PEL, 'sph', 'c', 0x3f9a4a, [0, 0, 0], [0.215, 0.18, 0.185]),
    ...p1(HD, 'sph', 'c', 0x3f9a4a, [0, 0.13, -0.05], [0.142, 0.17, 0.135]), ...p1(HD, 'caps', 'c', 0x3f9a4a, [0, 0.265, 0.08], [0.21, 0.09, 0.12], [Math.PI / 2, 0, 0]), ...lr(HD, 'sph', 'c', 0xf6f6ee, [0.066, 0.33, 0.045], 0.036), ...lr(HD, 'sph', 's', 0x101010, [0.07, 0.336, 0.072], 0.017), ...lr(HD, 'sph', 'c', 0x1e5228, [0.03, 0.31, 0.198], 0.009),
    ...[-0.066, -0.033, 0, 0.033, 0.066].flatMap((x) => p1(HD, 'cone4', 'c', 0xfbfbf4, [x, 0.21, 0.18 - Math.abs(x) * 0.5], [0.014, 0.036, 0.012], [Math.PI, 0, 0])), ...p1(PEL, 'dtail', 'c', 0x3f9a4a, [0, 0, -0.08], 1), ...eyes(),
    ...[[HD, 0.31, -0.11, 0.6], [HD, 0.2, -0.205, 1.2], [CH, 0.38, -0.2, 1.4], [CH, 0.24, -0.215, 1.57], [CH, 0.1, -0.215, 1.6]].flatMap(([b, y, z, r]) => p1(b, 'cone4', 'c', 0xf0a030, [0, y, z], [0.02, 0.13, 0.055], [-r, 0, 0]))] },
  { name: '段ボールロボ', look: { shirt: 0x6b6f76, pants: 0x4a4e55, shoes: 0x2a2a2e }, parts: [
    ...p1(HD, 'box', 'c', 0xb98a55, [0, 0.12, 0], [0.31, 0.29, 0.29]), ...lr(HD, 'box', 'c', 0x17120c, [0.066, 0.16, 0.146], [0.064, 0.064, 0.006]), ...lr(HD, 'box', 'g', 0xffe04a, [0.066, 0.16, 0.149], [0.028, 0.028, 0.006]), ...p1(HD, 'box', 'c', 0x17120c, [0, 0.055, 0.146], [0.15, 0.036, 0.006]), ...[-0.045, -0.015, 0.015, 0.045].flatMap((x) => p1(HD, 'box', 'c', 0xb98a55, [x, 0.055, 0.149], [0.006, 0.036, 0.005])),
    ...p1(HD, 'box', 's', 0xd8bd86, [0, 0.266, 0], [0.055, 0.004, 0.294]), ...p1(HD, 'cyl', 'm', 0xaab0b8, [0, 0.33, 0], [0.007, 0.13, 0.007]), ...p1(HD, 'sph', 'g', 0xff3a30, [0, 0.4, 0], 0.022), ...lr(HD, 'cyl', 'c', 0x9a6f40, [0.165, 0.13, 0], [0.04, 0.03, 0.04], [0, 0, Math.PI / 2]),
    ...p1(CH, 'box', 'c', 0xb98a55, [0, 0.16, 0], [0.47, 0.46, 0.33]), ...p1(CH, 'box', 's', 0xd8bd86, [0, 0.391, 0], [0.07, 0.004, 0.334]), ...p1(CH, 'cyl', 'c', 0xf2f0e6, [0.1, 0.24, 0.166], [0.06, 0.006, 0.06], [Math.PI / 2, 0, 0]), ...p1(CH, 'box', 'c', 0xd02a24, [0.112, 0.255, 0.172], [0.006, 0.055, 0.004], [0, 0, -0.7]), ...[[-0.15, 0xe0392e], [-0.1, 0x3d8ae0], [-0.05, 0x4cb85a]].flatMap(([x, c]) => p1(CH, 'cyl', 's', c, [x, 0.26, 0.17], [0.019, 0.016, 0.019], [Math.PI / 2, 0, 0])), ...p1(CH, 'box', 'c', 0x3b2a17, [0, 0.07, 0.167], [0.32, 0.01, 0.003]), ...p1(CH, 'box', 'c', 0x3b2a17, [0, 0.03, 0.167], [0.32, 0.01, 0.003]),
    ...each(UA, 'box', 'c', 0xae7f4b, [0, -0.13, 0], [0.145, 0.19, 0.145]), ...each(FA, 'box', 'c', 0xb98a55, [0, -0.13, 0], [0.13, 0.2, 0.13]), ...each(TH, 'box', 'c', 0xae7f4b, [0, -0.25, 0], [0.185, 0.24, 0.19]), ...each(SH, 'box', 'c', 0xb98a55, [0, -0.23, 0], [0.17, 0.26, 0.17])] },
  { name: '忍者', look: { shirt: 0x1b1d26, pants: 0x1b1d26, shoes: 0x111217 }, parts: [
    ...p1(HD, 'sph', 'c', 0x1b1d26, [0, 0.105, -0.012], [0.108, 0.132, 0.114]), ...p1(HD, 'sph', 'c', 0x1b1d26, [0, 0.045, 0.012], [0.1, 0.08, 0.109]), ...p1(HD, 'sph', 'c', 0xdba985, [0, 0.118, 0.026], [0.079, 0.022, 0.083]), ...lr(HD, 'sph', 's', 0x101014, [0.034, 0.119, 0.1], [0.012, 0.007, 0.008], [0, 0.3, 0.2]), ...p1(HD, 'box', 'm', 0xb8bfc8, [0, 0.166, 0.094], [0.1, 0.034, 0.014], [-0.3, 0, 0]),
    ...p1(CH, 'tor', 'c', 0xc0232b, [0, 0.44, 0.005], [0.1, 0.17, 0.095]), ...lr(CH, 'cape', 'c', 0xc0232b, [0.055, 0.44, -0.115], [0.24, 0.62, 0.4], null, CAPE), ...p1(PEL, 'cyl', 'c', 0xc0232b, [0, 0.07, 0], [0.17, 0.045, 0.114]),
    ...p1(CH, 'box', 'c', 0x15161c, [0, 0.24, -0.145], [0.036, 0.72, 0.024], [0, 0, 0.72]), ...p1(CH, 'cyl', 'm', GOLD, [-0.243, 0.518, -0.145], [0.038, 0.012, 0.03], [0, 0, 0.72]), ...p1(CH, 'cyl', 'c', 0x7a1a20, [-0.31, 0.594, -0.145], [0.016, 0.2, 0.016], [0, 0, 0.72]),
    ...each(FA, 'cyl', 'c', 0x33363f, [0, -0.13, 0], [0.047, 0.17, 0.047]), ...each(SH, 'cyl', 'c', 0x33363f, [0, -0.2, 0], [0.066, 0.24, 0.066])] },
  { name: '侍の鎧', look: { shirt: 0x23262f, pants: 0x3a2028, shoes: 0x2a1e14, skin: 0x2a2320 }, parts: [
    ...p1(HD, 'sph', 's', 0x8c1a1e, [0, 0.06, 0.012], [0.099, 0.09, 0.106]), ...p1(HD, 'sph', 'c', 0x1a1412, [0, 0.128, 0.02], [0.088, 0.024, 0.09]), ...lr(HD, 'sph', 'g', 0xffd24a, [0.036, 0.13, 0.102], [0.013, 0.006, 0.008], [0, 0.3, 0.25]), ...p1(HD, 'sph', 's', 0xa8242a, [0, 0.085, 0.118], [0.015, 0.026, 0.02]), ...p1(HD, 'box', 'c', 0xf0ead8, [0, 0.032, 0.112], [0.06, 0.012, 0.012]),
    ...p1(HD, 'dome', 'm', 0x2a2d36, [0, 0.14, -0.008], [0.132, 0.13, 0.142]), ...p1(HD, 'cyl', 'm', 0x1c1e25, [0, 0.146, 0.115], [0.115, 0.01, 0.06], [0.35, 0, 0]), ...p1(HD, 'neckg', 's', 0x8c1a1e, [0, 0.09, -0.02], [0.205, 0.14, 0.2]), ...p1(HD, 'neckg', 's', 0x23262f, [0, 0.035, -0.02], [0.225, 0.07, 0.22]), ...p1(HD, 'cres', 'm', 0xf0c23c, [0, 0.33, 0.125], [0.16, 0.17, 0.1]), ...p1(HD, 'cyl', 'm', GOLD, [0, 0.185, 0.132], [0.026, 0.012, 0.026], [1.35, 0, 0]),
    ...p1(CH, 'caps', 's', 0x23262f, [0, 0.2, 0], [0.42, 0.2, 0.28]), ...[0.08, 0.17, 0.26].flatMap((y) => p1(CH, 'cyl', 's', 0x8c1a1e, [0, y, 0], [0.212, 0.03, 0.143])), ...p1(CH, 'star', 'm', GOLD, [0, 0.33, 0.13], [0.03, 0.03, 0.05]),
    ...each(UA, 'box', 's', 0x23262f, [0.055, -0.07, 0], [0.03, 0.26, 0.21], [0, 0, 0.16]), ...[0.0, -0.08, -0.16].flatMap((y) => each(UA, 'box', 's', 0x8c1a1e, [0.063 - y * 0.16, y, 0], [0.026, 0.022, 0.215], [0, 0, 0.16])), ...each(FA, 'cyl', 's', 0x23262f, [0, -0.13, 0], [0.05, 0.18, 0.05]),
    ...[0, 1, 2, 3, 4, 5].flatMap((i) => { const a = i * Math.PI / 3 + Math.PI / 6; return p1(PEL, 'box', 's', i % 2 ? 0x8c1a1e : 0x23262f, [Math.sin(a) * 0.185, -0.08, Math.cos(a) * 0.15], [0.15, 0.24, 0.018], [0.0, a, 0]); }), ...each(SH, 'cyl', 's', 0x23262f, [0, -0.2, 0.006], [0.07, 0.27, 0.072])] },
  { name: 'サメの着ぐるみ', look: { shirt: 0x5b7c96, pants: 0x5b7c96, shoes: 0x46637a }, parts: [...suit(0x5b7c96, 1.15),
    ...p1(CH, 'caps', 'c', 0x5b7c96, [0, 0.14, -0.01], [0.48, 0.28, 0.36]), ...p1(CH, 'sph', 'c', 0xf2f4f5, [0, 0.13, 0.08], [0.17, 0.27, 0.115]), ...p1(HD, 'sph', 'c', 0x5b7c96, [0, 0.14, -0.045], [0.16, 0.2, 0.145]), ...p1(HD, 'cone', 'c', 0x5b7c96, [0, 0.31, 0.075], [0.145, 0.3, 0.095], [0.95, 0, 0]),
    ...p1(HD, 'tor', 'c', 0xe0525a, [0, 0.105, 0.06], [0.115, 0.1, 0.14], [Math.PI / 2, 0, 0]), ...Array.from({ length: 11 }, (_, i) => { const a = -1.75 + i * 0.35; return p1(HD, 'cone4', 'c', 0xffffff, [Math.sin(a) * 0.098, 0.105 + Math.cos(a) * 0.12, 0.09], [0.016, 0.042, 0.01], [0, 0, Math.PI - a]); }).flat(), ...lr(HD, 'sph', 's', 0x0e0e12, [0.122, 0.255, 0.0], 0.022), ...eyes(),
    ...p1(CH, 'fin', 'c', 0x4f6e87, [0, 0.27, -0.13], [1.1, 1.1, 1.1], [-1.1, 0, 0]), ...p1(PEL, 'dtail', 'c', 0x5b7c96, [0, 0.02, -0.06], [0.9, 0.8, 0.85]), ...p1(PEL, 'fin', 'c', 0x4f6e87, [0, -0.17, -0.68], [1, 1.2, 1], [-0.5, 0, 0]), ...p1(PEL, 'fin', 'c', 0x4f6e87, [0, -0.17, -0.68], [1, 0.8, 1], [-2.7, 0, 0]), ...each(UA, 'fin', 'c', 0x4f6e87, [0.06, -0.08, -0.02], [0.9, 0.8, 0.9], [0, 0, -1.9])] },
  { name: 'バナナ', look: { shirt: 0xf2f2f2, pants: 0xf2f2f2, shoes: 0xd8a21e, skin: undefined }, parts: [
    ...p1(CH, 'banana', 's', 0xf6cf2e, [0, 0, 0], [1.15, 1, 1]), ...p1(CH, 'cyl', 'c', 0x5a4218, [0, 1.045, 0.152], [0.034, 0.03, 0.034], [0.35, 0, 0]), ...p1(CH, 'sph', 'c', 0x4a3614, [0, -0.425, 0.132], [0.034, 0.026, 0.034]),
    ...p1(CH, 'sph', 'c', SKIN, [0, 0.605, 0.055], [0.093, 0.118, 0.085]), ...lr(CH, 'sph', 's', 0x16161a, [0.033, 0.625, 0.132], [0.011, 0.015, 0.01]), ...p1(CH, 'box', 'c', 0x7a3030, [0, 0.56, 0.131], [0.045, 0.008, 0.01]),
    ...p1(CH, 'tor', 's', 0xe0b51c, [0, 0.605, 0.09], [0.098, 0.1, 0.125], [Math.PI / 2 - 0.1, 0, 0]), ...[[0.12, 0.3, 0.105], [-0.09, 0.12, 0.14], [0.05, -0.02, 0.148], [-0.13, 0.36, 0.085]].flatMap(([x, y, z]) => p1(CH, 'sph', 'c', 0x8a6420, [x, y, z], [0.013, 0.022, 0.008]))] },
  { name: 'テレビ頭', look: { shirt: 0x24262e, pants: 0x24262e, shoes: 0x101014 }, parts: [...tie(0xd0262a),
    ...p1(HD, 'box', 's', 0x6e4a2c, [0, 0.14, 0], [0.42, 0.32, 0.27]), ...p1(HD, 'box', 'c', 0x141416, [-0.035, 0.145, 0.136], [0.31, 0.25, 0.008]), ...[0xf2f2f2, 0xf0e030, 0x30d8e0, 0x30d040, 0xe040d0, 0xe83028, 0x2848e0].flatMap((c, i) => p1(HD, 'box', 'g', c, [-0.035 - 0.12 + i * 0.04, 0.145, 0.141], [0.04, 0.21, 0.006])),
    ...[0.21, 0.15].flatMap((y) => p1(HD, 'cyl', 'm', 0xc8ccd2, [0.168, y, 0.142], [0.019, 0.022, 0.019], [Math.PI / 2, 0, 0])), ...[0.09, 0.075, 0.06].flatMap((y) => p1(HD, 'box', 'c', 0x141416, [0.168, y, 0.137], [0.045, 0.005, 0.004])), ...lr(HD, 'cyl', 'm', 0xc8ccd2, [0.07, 0.385, 0], [0.005, 0.2, 0.005], [0, 0, -0.55]), ...lr(HD, 'sph', 'm', 0xc8ccd2, [0.123, 0.47, 0], 0.012)] },
  { name: '王様', look: { shirt: 0x7a1424, pants: 0xe9e2d0, shoes: 0x3a2014 }, keep: 1, parts: [...beard(0xf4f2ee), ...eyes(),
    ...p1(HD, 'crown', 'm', 0xf2c33a, [0, 0.232, -0.005], [0.105, 0.13, 0.115]), ...p1(HD, 'tor', 'm', 0xf2c33a, [0, 0.172, -0.005], [0.103, 0.05, 0.113]), ...[[-0.6, 0x2a62e0], [0, 0xe02030], [0.6, 0x20b050]].flatMap(([a, c]) => p1(HD, 'sph', 's', c, [Math.sin(a) * 0.105, 0.195, Math.cos(a) * 0.113], 0.015)), ...p1(HD, 'dome', 'c', 0x8a1428, [0, 0.19, -0.005], [0.092, 0.075, 0.1]),
    ...p1(CH, 'cape', 'c', 0xb01a2c, [0, 0.43, -0.02], [1.5, 1.2, 1.15], null, CAPE), ...p1(CH, 'cape', 'c', 0xf6f4ee, [0, 0.43, 0.0], [1.56, 1.26, 1.13], null, CAPE), ...p1(CH, 'tor', 'c', 0xf6f4ee, [0, 0.4, 0], [0.15, 0.24, 0.12], [0.12, 0, 0]), ...[[-0.1, 0.37, 0.1], [0, 0.355, 0.135], [0.1, 0.37, 0.1]].flatMap(([x, y, z]) => p1(CH, 'sph', 'c', 0x17171a, [x, y, z], [0.008, 0.016, 0.01])), ...p1(PEL, 'cyl', 'm', GOLD, [0, 0.07, 0], [0.173, 0.045, 0.116]), ...p1(CH, 'star', 'm', 0xf2c33a, [0, 0.2, 0.112], [0.045, 0.045, 0.05])] },
  { name: 'サンタクロース', look: { shirt: 0xc01e24, pants: 0xc01e24, shoes: 0x16161a }, parts: [...beard(0xffffff),
    ...p1(HD, 'cone', 'c', 0xc81e26, [0, 0.275, -0.045], [0.108, 0.23, 0.112], [-0.42, 0, 0]), ...p1(HD, 'tor', 'c', 0xffffff, [0, 0.172, -0.004], [0.1, 0.13, 0.108], [-0.08, 0, 0]), ...p1(HD, 'sph', 'c', 0xffffff, [0, 0.38, -0.105], 0.036), ...lr(HD, 'sph', 's', 0x1a1a1e, [0.034, 0.118, 0.095], [0.01, 0.012, 0.008]), ...p1(HD, 'sph', 'c', 0xf09a86, [0, 0.085, 0.108], 0.018),
    ...p1(CH, 'sph', 'c', 0xc01e24, [0, 0.11, 0.035], [0.215, 0.2, 0.165]), ...p1(CH, 'box', 'c', 0xffffff, [0, 0.2, 0.165], [0.045, 0.32, 0.05], [-0.18, 0, 0]), ...p1(CH, 'cyl', 'c', 0x16161a, [0, 0.04, 0.03], [0.218, 0.055, 0.17]), ...p1(CH, 'box', 'm', 0xf2c33a, [0, 0.04, 0.2], [0.075, 0.065, 0.016]), ...p1(PEL, 'tor', 'c', 0xffffff, [0, -0.09, 0], [0.175, 0.17, 0.14]), ...p1(CH, 'tor', 'c', 0xffffff, [0, 0.43, 0], [0.105, 0.14, 0.095]),
    ...each(FA, 'tor', 'c', 0xffffff, [0, -0.22, 0], [0.045, 0.1, 0.045]), ...p1(CH, 'sph', 'c', 0xd8c49a, [0.03, 0.25, -0.29], [0.23, 0.26, 0.19]), ...p1(CH, 'cone', 'c', 0xd8c49a, [0.06, 0.52, -0.2], [0.07, 0.14, 0.07], [Math.PI, 0, 0]), ...p1(CH, 'tor', 'c', 0x8a5a24, [0.055, 0.485, -0.21], [0.045, 0.06, 0.045])] },
  { name: 'カボチャ頭', look: { shirt: 0x1c1822, pants: 0x1c1822, shoes: 0x101014, skin: 0xe07a1c }, parts: [
    ...p1(HD, 'pump', 's', 0xee7d18, [0, 0.13, 0], [0.205, 0.175, 0.195]), ...p1(HD, 'cyl', 'c', 0x4a6a2a, [0.005, 0.315, -0.005], [0.022, 0.08, 0.022], [0.2, 0, 0.15]), ...lr(HD, 'tri', 'g', 0xffc61a, [0.075, 0.172, 0.158], [0.036, 0.034, 0.12], [-0.2, 0.42, 0.18]), ...p1(HD, 'tri', 'g', 0xffc61a, [0, 0.12, 0.182], [0.016, 0.018, 0.1]),
    ...[-0.105, -0.07, -0.035, 0, 0.035, 0.07, 0.105].flatMap((x, i) => p1(HD, 'box', 'g', 0xffc61a, [x, 0.052 + x * x * 3.2 + (i % 2 ? 0.012 : 0), 0.178 - x * x * 5], [0.037, 0.034, 0.03], [0.25, x * 4.5, 0])),
    ...p1(CH, 'flare', 'c', 0x4c1c6a, [0, 0.46, -0.01], [0.17, 0.09, 0.15]), ...p1(CH, 'cape', 'c', 0x26123a, [0, 0.43, -0.02], [1.45, 1.15, 1.1], null, CAPE)] },
  { name: '馬マスク', look: { shirt: 0x2a3348, pants: 0x2a3348, shoes: 0x14100c }, parts: [...tie(0x2a62c8),
    ...p1(HD, 'horse', 'c', 0x7a4a2a, [0, 0, 0], 1), ...p1(HD, 'mane', 'c', 0x1c1410, [0, 0, 0], 1), ...lr(HD, 'cone', 'c', 0x7a4a2a, [0.052, 0.335, 0.03], [0.028, 0.1, 0.018], [0, 0, -0.2]), ...lr(HD, 'sph', 'c', 0xf4f2ea, [0.078, 0.215, 0.135], [0.02, 0.026, 0.026]), ...lr(HD, 'sph', 's', 0x0c0a0a, [0.09, 0.213, 0.142], [0.013, 0.017, 0.017]), ...lr(HD, 'sph', 'c', 0x2a1610, [0.028, 0.065, 0.405], [0.012, 0.015, 0.012]), ...p1(HD, 'box', 'c', 0xf6f2e4, [0, -0.02, 0.37], [0.062, 0.02, 0.05], [0.65, 0, 0]), ...p1(HD, 'sph', 'c', 0xf0e8dc, [0, 0.225, 0.215], [0.022, 0.012, 0.09], [0.75, 0, 0])] },
  { name: 'まぐろ寿司', look: { shirt: 0xf6f4ee, pants: 0xf6f4ee, shoes: 0xf6f4ee }, parts: [
    ...p1(CH, 'caps', 'c', 0xf8f6f0, [0, 0.12, 0.02], [0.52, 0.36, 0.34]), ...Array.from({ length: 26 }, (_, i) => { const a = (i * 2.4) % 6.283, y = -0.26 + (i / 26) * 0.76; return p1(CH, 'caps', 's', 0xffffff, [Math.sin(a) * 0.25, y, 0.02 + Math.cos(a) * 0.162], [0.04, 0.026, 0.03], [a, i, i * 1.7]); }).flat(),
    ...p1(CH, 'caps', 's', 0xd9333c, [0, 0.2, -0.17], [0.56, 0.44, 0.17], [0.06, 0, 0]), ...p1(HD, 'caps', 's', 0xd9333c, [0, 0.17, -0.07], [0.42, 0.13, 0.2], [0.75, 0, 0]), ...[-0.14, 0.04, 0.22, 0.4].flatMap((y) => p1(CH, 'box', 's', 0xf2a29c, [0, y, -0.252 + Math.abs(y - 0.2) * 0.06], [0.4, 0.012, 0.012], [0, 0, 0.32])),
    ...eyes(), ...p1(CH, 'box', 's', 0x142018, [0, 0.1, -0.036], [0.585, 0.14, 0.475])] },
  { name: 'ヒーロー', look: { shirt: 0x1f4fc4, pants: 0x1f4fc4, shoes: 0xc8202a, skin: undefined }, keep: 1, parts: [
    ...p1(HD, 'sph', 's', 0x1f4fc4, [0, 0.12, 0.008], [0.0985, 0.036, 0.107]), ...lr(HD, 'sph', 'g', 0xffffff, [0.038, 0.12, 0.1], [0.018, 0.009, 0.012], [0, 0.35, 0.2]), ...p1(CH, 'cape', 'c', 0xd0222c, [0, 0.42, -0.02], [1.35, 1.15, 1.1], null, CAPE), ...p1(CH, 'tor', 'c', 0xd0222c, [0, 0.41, 0], [0.13, 0.1, 0.105], [0.15, 0, 0]),
    ...p1(CH, 'cyl', 's', 0xf6cf2e, [0, 0.27, 0.105], [0.082, 0.02, 0.07], [Math.PI / 2, 0, 0]), ...p1(CH, 'star', 's', 0xd0222c, [0, 0.27, 0.117], [0.055, 0.052, 0.05]), ...p1(PEL, 'cyl', 's', 0xf6cf2e, [0, 0.07, 0], [0.172, 0.045, 0.115]), ...p1(PEL, 'sph', 'c', 0xc8202a, [0, -0.03, 0], [0.172, 0.11, 0.115]),
    ...each(FA, 'cyl', 'c', 0xc8202a, [0, -0.15, 0], [0.046, 0.16, 0.046]), ...each(SH, 'cyl', 'c', 0xc8202a, [0, -0.26, 0], [0.062, 0.26, 0.062])] },
  { name: 'ニワトリ', look: { shirt: 0xfafaf6, pants: 0xf0a020, shoes: 0xf0a020 }, parts: [
    ...p1(CH, 'sph', 'c', 0xfafaf6, [0, 0.08, -0.03], [0.27, 0.32, 0.27]), ...p1(HD, 'sph', 'c', 0xfafaf6, [0, 0.12, -0.04], [0.14, 0.18, 0.135]), ...p1(HD, 'comb', 'c', 0xe0242a, [0, 0.27, -0.03], [1.3, 1.3, 1.3]), ...p1(HD, 'cone4', 's', 0xf6a81e, [0, 0.235, 0.12], [0.048, 0.12, 0.034], [Math.PI / 2 + 0.25, 0, 0]), ...lr(HD, 'sph', 's', 0x101010, [0.066, 0.25, 0.034], 0.018), ...eyes(0.125), ...lr(HD, 'sph', 'c', 0xe0242a, [0.018, 0.178, 0.112], [0.014, 0.03, 0.014]),
    ...each(UA, 'wing', 'c', 0xf0f0ea, [0.035, 0.04, 0], [1.4, 1.5, 1.35]), ...[-0.5, 0, 0.5].flatMap((r) => p1(PEL, 'fin', 'c', 0xf0f0ea, [Math.sin(r) * 0.05, 0.1, -0.22], [1.4, 1.2, 1.2], [-0.75, 0, r])), ...each(FT, 'cone4', 'c', 0xf0a020, [0, -0.035, 0.1], [0.075, 0.2, 0.02], [Math.PI / 2, 0, 0])] },
];
for (const C of COSTUMES) if (C) {
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const P of C.parts) P.mtx = new THREE.Matrix4().compose(new THREE.Vector3(...P.p), q.setFromEuler(e.set(...P.r)), new THREE.Vector3(...P.s));
  if (C.look.skin === undefined) delete C.look.skin;
}
// 着ている人の見た目: 元の見た目を下敷きに、服の色だけ上書き（髪・小物はしまう。keep は髪型を残す）
const dressed = new WeakMap();
export function dress(L) {
  const C = COSTUMES[L.cos | 0]; if (!C) return L;
  let D = dressed.get(L);
  if (!D || D._cos !== L.cos) { D = Object.assign(Object.create(L), { hat: 0, glass: 0, jk: 0, pack: 0, sleeve: 1 }, C.keep ? null : { hair: 2 }, C.look, { _cos: L.cos }); dressed.set(L, D); }
  return D;
}

// ---------------------------------------------------------------- エフェクト（見た目の fx）
export const EFFECTS = ['なし', '残像', '虹色の残像', 'キラキラ', '炎の足跡', '電気'];
export const isGhost = (fx) => fx === 1 || fx === 2;
const _c = new THREE.Color();
// 粒で描くエフェクト。fx: effects.js の Effects
export function personFx(ps, dt, effects) {
  const k = (ps.look.fx | 0), gl = effects.glow; if (k < 3 || ps.lie > 0 || ps.rag) return;
  ps._fxT = (ps._fxT || 0) + dt;
  const step = k === 4 ? 0.03 : k === 5 ? 0.05 : 0.06, r = () => Math.random() - 0.5;
  let n = 0;
  while (ps._fxT > step && n++ < 4) {
    ps._fxT -= step;
    if (k === 3) { _c.setHSL(Math.random(), 0.7, 0.6); gl.emit(ps.x + r() * 0.9, ps.y + 0.2 + Math.random() * 1.7, ps.z + r() * 0.9, r() * 0.3, 0.35, r() * 0.3, 0.8, 0.07, 0.01, _c.r * 2.4, _c.g * 2.4, _c.b * 2.4, 1, 0.5, 0); }
    else if (k === 4) { if (ps.speed > 0.6 && !ps.air) gl.emit(ps.x + r() * 0.35, ps.y + 0.06, ps.z + r() * 0.35, r() * 0.3, 0.7 + Math.random() * 0.8, r() * 0.3, 0.55 + Math.random() * 0.35, 0.22, 0.04, 2.6, 0.9 + Math.random() * 0.5, 0.15, 0.8, 0.6, 0); }
    else { const a = Math.random() * 6.283, y = 0.2 + Math.random() * 1.6; for (let i = 0; i < 5; i++) gl.emit(ps.x + Math.cos(a + i * 0.13 + r() * 0.12) * 0.42, ps.y + y + r() * 0.3, ps.z + Math.sin(a + i * 0.13 + r() * 0.12) * 0.42, 0, 0, 0, 0.09, 0.06, 0.03, 0.8, 1.7, 3.4, 1, 0, 0); }
  }
}
