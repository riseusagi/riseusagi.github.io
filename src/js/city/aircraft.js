// 空を飛ぶ乗り物（ヘリ・小型飛行機）と二輪（バイク・自転車）。
// どれも Vehicle を継承するので、乗る・降りる・壊れる・燃える・爆発は車と同じしくみ。物理（Body）は自前の形と力で動かす
import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { Body } from './physics.js';
import { groundAt, waterAt } from './world.js';
import { buildAirliner } from './airport.js';
import { clamp } from './noise.js';

const V = THREE.Vector3;
const _w = new V(), _v = new V(), _n = new V(), _a = new V(), _q = new THREE.Quaternion(), _Z = new V(0, 0, 1);

// ---------------------------------------------------------------- 見た目の部品
export function mats(color) {
  return {
    paint: new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.2 }),
    white: new THREE.MeshStandardMaterial({ color: 0xedeee9, roughness: 0.45, metalness: 0.1 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1c1e23, roughness: 0.6, metalness: 0.2 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.3, metalness: 0.85 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x121315, roughness: 0.92 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x23323f, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.55 }),
    headMat: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 0 }),
    tailMat: new THREE.MeshStandardMaterial({ color: 0x661111, emissive: 0xff2a1a, emissiveIntensity: 0.3 }),
    revMat: new THREE.MeshStandardMaterial({ color: 0x334433, emissive: 0x33ff55, emissiveIntensity: 0 }),
  };
}
// 細かい部品（DET.on のあいだに作った物）は影を落とさず、遠くでは外す（Vehicle.setLod）
const DET = { on: false, list: null };
export function put(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = !DET.on; m.receiveShadow = !DET.on;
  parent.add(m);
  if (DET.on && DET.list) DET.list.push(m);
  return m;
}
function detail(list, f) { DET.on = true; DET.list = list; f(); DET.on = false; DET.list = null; }
// 2 点を結ぶ丸い棒
export function tube(parent, ax, ay, az, bx, by, bz, r, mat) {
  const a = new V(ax, ay, az), b = new V(bx, by, bz), L = a.distanceTo(b);
  const m = put(parent, new THREE.CylinderGeometry(r, r, L, 8), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new V(0, 1, 0), b.sub(a).normalize());
  return m;
}
export function model(group, M, extra, zF, zR, det = []) {
  return Object.assign({ group, paint: M.paint, headMat: M.headMat, tailMat: M.tailMat, revMat: M.revMat, shape: { zF, zR }, deform: [], detail: det, wheels: [] }, extra);
}

// ヘリ（小型の民間機）。原点はスキッドの下、+Z が前
function heliModel(color) {
  const M = mats(color), g = new THREE.Group();
  const cab = put(g, new THREE.SphereGeometry(1, 24, 16), M.paint, 0, 1.42, 0.3); cab.scale.set(0.95, 0.9, 1.55);
  const ws = put(g, new THREE.SphereGeometry(1.012, 24, 16, Math.PI / 2 - 0.85, 1.7, 0.32, 1.25), M.glass, 0, 1.42, 0.3); ws.scale.copy(cab.scale);
  for (const ph of [2.45, 0.12]) { const sw = put(g, new THREE.SphereGeometry(1.012, 12, 10, ph, 0.6, 0.55, 0.75), M.glass, 0, 1.42, 0.3); sw.scale.copy(cab.scale); }
  put(g, new THREE.BoxGeometry(1.25, 0.32, 2.1), M.white, 0, 0.78, 0.1);              // 下の白い帯
  put(g, new THREE.BoxGeometry(0.75, 0.42, 1.35), M.paint, 0, 2.22, -0.35);           // エンジンのこぶ
  put(g, new THREE.CylinderGeometry(0.3, 0.12, 4.7, 12), M.paint, 0, 1.68, -3.25, Math.PI / 2); // テールブーム
  put(g, new THREE.BoxGeometry(0.07, 1.15, 0.8), M.paint, 0, 2.2, -5.45, -0.35);      // 縦の尾翼
  put(g, new THREE.BoxGeometry(1.6, 0.06, 0.38), M.paint, 0, 1.68, -4.55);            // 水平の尾翼
  const tailRotor = new THREE.Group(); tailRotor.position.set(0.2, 2.25, -5.6); g.add(tailRotor);
  put(tailRotor, new THREE.BoxGeometry(0.03, 1.25, 0.12), M.dark);
  put(tailRotor, new THREE.BoxGeometry(0.03, 0.12, 1.25), M.dark);
  put(g, new THREE.CylinderGeometry(0.09, 0.11, 0.55, 10), M.metal, 0, 2.62, 0);      // マスト
  const rotor = new THREE.Group(); rotor.position.set(0, 2.9, 0); g.add(rotor);
  put(rotor, new THREE.CylinderGeometry(0.22, 0.22, 0.12, 12), M.metal);
  for (const s of [1, -1]) put(rotor, new THREE.BoxGeometry(0.3, 0.035, 4.45), M.dark, 0, 0, s * 2.3);
  const discMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(4.55, 40), discMat); disc.rotation.x = -Math.PI / 2; disc.position.y = 2.9; g.add(disc);
  const det = [];
  for (const s of [1, -1]) put(g, new THREE.CylinderGeometry(0.055, 0.055, 3.1, 8), M.metal, s * 0.88, 0.07, 0.25, Math.PI / 2);
  detail(det, () => {
    for (const s of [1, -1]) {
      tube(g, s * 0.88, 0.07, -0.45, s * 0.55, 0.72, -0.45, 0.045, M.metal);
      tube(g, s * 0.88, 0.07, 1.0, s * 0.55, 0.72, 1.0, 0.045, M.metal);
    }
    put(g, new THREE.BoxGeometry(0.18, 0.1, 0.08), M.headMat, 0, 0.75, 1.72);
    put(g, new THREE.SphereGeometry(0.07, 8, 6), M.tailMat, 0, 2.82, -5.5);
    put(g, new THREE.BoxGeometry(0.07, 0.55, 0.5), M.paint, 0, 1.3, -5.45, 0.4);
  });
  return model(g, M, { rotor, disc, tailRotor }, 1.85, -5.7, det);
}

// 小型飛行機（高翼の単発機）。原点は車輪の下、+Z が前
function wheel(parent, R, w, M, bicycle) {
  const grp = new THREE.Group(); parent.add(grp);
  put(grp, new THREE.TorusGeometry(R - (bicycle ? 0.02 : 0.06), bicycle ? 0.022 : 0.065, 8, 26), M.rubber, 0, 0, 0, 0, Math.PI / 2);
  if (bicycle) {
    put(grp, new THREE.CylinderGeometry(0.035, 0.035, 0.1, 8), M.metal, 0, 0, 0, 0, 0, Math.PI / 2);
    for (let k = 0; k < 4; k++) put(grp, new THREE.BoxGeometry(0.008, R * 2 - 0.06, 0.008), M.metal, 0, 0, 0, k * Math.PI / 4);
  } else {
    put(grp, new THREE.CylinderGeometry(R * 0.62, R * 0.62, w * 0.7, 18), M.dark, 0, 0, 0, 0, 0, Math.PI / 2);
    put(grp, new THREE.CylinderGeometry(R * 0.2, R * 0.2, w * 0.9, 10), M.metal, 0, 0, 0, 0, 0, Math.PI / 2);
  }
  return grp;
}
// バイク（オートバイ）。ハンドルの部品（steer）は前の車軸が原点で、キャスター角ぶん後ろへ傾けて Y 軸で切る
function motoModel(color) {
  const M = mats(color), g = new THREE.Group(), R = 0.32, det = [];
  const rear = wheel(g, R, 0.16, M); rear.position.set(0, R, -0.71);
  const steer = new THREE.Group(); steer.position.set(0, R, 0.71); steer.rotation.x = -0.42; g.add(steer);
  const front = wheel(steer, R, 0.12, M);
  for (const s of [1, -1]) tube(steer, s * 0.09, 0, 0, s * 0.09, 0.72, 0, 0.035, M.metal);
  tube(steer, -0.36, 0.8, -0.03, 0.36, 0.8, -0.03, 0.022, M.dark);
  put(steer, new THREE.SphereGeometry(0.1, 12, 8), M.headMat, 0, 0.58, 0.12);
  put(steer, new THREE.BoxGeometry(0.16, 0.05, 0.5), M.paint, 0, R + 0.06, 0, 0.1);
  put(g, new THREE.BoxGeometry(0.36, 0.26, 0.6), M.paint, 0, 0.93, 0.15, 0.18);        // タンク
  put(g, new THREE.BoxGeometry(0.3, 0.1, 0.62), M.rubber, 0, 0.86, -0.36);            // シート
  put(g, new THREE.BoxGeometry(0.38, 0.22, 0.5), M.paint, 0, 0.7, -0.45);              // 後ろのカウル
  put(g, new THREE.BoxGeometry(0.33, 0.33, 0.46), M.dark, 0, 0.52, 0.02);              // エンジン
  detail(det, () => {
    put(g, new THREE.CylinderGeometry(0.13, 0.13, 0.34, 12), M.metal, 0, 0.5, 0.05, 0, 0, Math.PI / 2);
    tube(g, 0.16, 0.36, 0.05, 0.22, 0.55, -0.82, 0.045, M.metal);                      // マフラー
    tube(g, 0, 0.5, -0.1, 0, R, -0.71, 0.05, M.dark);                                  // スイングアーム
    tube(g, 0, 0.92, 0.5, 0, 0.55, -0.1, 0.05, M.dark);                                // フレーム
    put(g, new THREE.BoxGeometry(0.14, 0.06, 0.04), M.tailMat, 0, 0.84, -0.76);
  });
  return model(g, M, { rear, front, steer }, 1.05, -1.05, det);
}
// 自転車
function bicycleModel(color) {
  const M = mats(color), g = new THREE.Group(), R = 0.34, det = [];
  const rear = wheel(g, R, 0.04, M, true); rear.position.set(0, R, -0.52);
  const P = { bb: [0, 0.3, -0.02], st: [0, 0.86, -0.2], ht: [0, 0.9, 0.36], hb: [0, 0.72, 0.42], ra: [0, R, -0.52] };
  const T = (a, b, r = 0.022) => tube(g, a[0], a[1], a[2], b[0], b[1], b[2], r, M.paint);
  T(P.bb, P.st); T(P.st, P.ht); T(P.bb, P.hb, 0.026); T(P.ht, P.hb, 0.026); T(P.bb, P.ra, 0.016); T(P.st, P.ra, 0.014);
  const steer = new THREE.Group(); steer.position.set(0, R, 0.52); steer.rotation.x = -0.3; g.add(steer);
  const front = wheel(steer, R, 0.04, M, true);
  tube(steer, 0, 0, 0, 0, 0.5, 0, 0.018, M.metal);
  tube(steer, 0, 0.5, 0, 0, 0.66, -0.05, 0.018, M.metal);
  tube(steer, -0.28, 0.66, -0.07, 0.28, 0.66, -0.07, 0.016, M.dark);
  put(g, new THREE.BoxGeometry(0.14, 0.05, 0.27), M.rubber, 0, 0.92, -0.22);          // サドル
  const crank = new THREE.Group(); crank.position.set(0, 0.3, -0.02); g.add(crank);
  detail(det, () => {
    tube(g, 0, 0.86, -0.2, 0, 0.92, -0.22, 0.015, M.metal);
    put(g, new THREE.CylinderGeometry(0.09, 0.09, 0.02, 16), M.metal, 0.05, 0.3, -0.02, 0, 0, Math.PI / 2);
    put(g, new THREE.BoxGeometry(0.08, 0.04, 0.03), M.tailMat, 0, 0.72, -0.62);
    for (const s of [1, -1]) {
      put(crank, new THREE.BoxGeometry(0.02, 0.17, 0.03), M.metal, s * 0.08, s * 0.085, 0);
      put(crank, new THREE.BoxGeometry(0.1, 0.02, 0.06), M.dark, s * 0.13, s * 0.17, 0);
    }
  });
  return model(g, M, { rear, front, steer, crank }, 0.95, -0.9, det);
}

// UFO（チートでしか出せない）: 銀の円盤・ガラスのドーム・回る光の輪・下の牽引ビーム（toys.js が出す）。原点は脚の下
function ufoModel(color) {
  const M = mats(color), g = new THREE.Group();
  const disc = put(g, new THREE.SphereGeometry(1, 36, 14), M.paint, 0, 1.25, 0); disc.scale.set(4.2, 0.55, 4.2);
  put(g, new THREE.CylinderGeometry(4.35, 4.35, 0.12, 40), M.metal, 0, 1.25, 0);
  const dome = put(g, new THREE.SphereGeometry(1.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), M.glass, 0, 1.6, 0); dome.scale.y = 0.9;
  put(g, new THREE.CylinderGeometry(1.2, 1.6, 0.35, 24), M.dark, 0, 0.62, 0);
  const lightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.4, 1.2), toneMapped: false });
  const ring = new THREE.Group(); ring.position.y = 1.25; g.add(ring);
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; put(ring, new THREE.SphereGeometry(0.16, 8, 6), lightMat, Math.cos(a) * 4.05, 0, Math.sin(a) * 4.05); }
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + 0.5; tube(g, Math.cos(a) * 2.2, 1.0, Math.sin(a) * 2.2, Math.cos(a) * 2.9, 0.05, Math.sin(a) * 2.9, 0.07, M.metal); }
  const beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2, 1), toneMapped: false, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 7, 40, 24, 1, true).translate(0, -20, 0), beamMat); beam.position.y = 0.5; beam.visible = false; g.add(beam);
  for (const s of [1, -1]) put(g, new THREE.BoxGeometry(0.3, 0.12, 0.08), M.headMat, s * 1.2, 1.2, 4.1);
  return model(g, M, { rotor: new THREE.Group(), disc: { material: {} }, tailRotor: new THREE.Group(), ring, beam, beamMat, lightMat }, 4.2, -4.2);
}


// 平らな板（形 pts は [横, 前] の点）。y の高さに水平に置く
function flat(parent, pts, th, mat, y) {
  const sh = new THREE.Shape(); sh.moveTo(pts[0][0], -pts[0][1]); for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], -pts[i][1]);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false }); geo.rotateX(-Math.PI / 2);
  return put(parent, geo, mat, 0, y, 0);
}
// 縦の板（形 pts は [前, 高さ] の点）。x の位置に立て、外へ cant だけ傾ける
function fin(parent, pts, th, mat, x, cant) {
  const sh = new THREE.Shape(); sh.moveTo(-pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) sh.lineTo(-pts[i][0], pts[i][1]);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false }); geo.translate(0, 0, -th / 2); geo.rotateY(Math.PI / 2);
  return put(parent, geo, mat, x, 0, 0, 0, 0, cant);
}
// 戦闘機（チートでしか出せない）: 細い胴体・三角の主翼・2 枚の垂直尾翼・2 つのノズル（アフターバーナーの炎）。原点は脚の下、+Z が前
function jetModel(color) {
  const M = mats(color), g = new THREE.Group(), det = [];
  put(g, new THREE.CylinderGeometry(0.85, 0.95, 10, 18), M.paint, 0, 2.0, 0.4, Math.PI / 2);     // 胴体
  put(g, new THREE.ConeGeometry(0.85, 3.4, 18), M.paint, 0, 2.0, 7.1, Math.PI / 2);               // 機首
  put(g, new THREE.ConeGeometry(0.2, 0.9, 8), M.dark, 0, 2.0, 9.1, Math.PI / 2);                  // ピトー管
  const cp = put(g, new THREE.SphereGeometry(1, 20, 12), M.glass, 0, 2.62, 3.8); cp.scale.set(0.58, 0.5, 1.9); // 風防
  put(g, new THREE.BoxGeometry(2.6, 0.95, 4.6), M.paint, 0, 1.75, -0.6);                          // 胴の張り出し
  for (const s of [1, -1]) {
    put(g, new THREE.BoxGeometry(0.75, 0.9, 3.2), M.dark, s * 1.35, 1.7, 2.1);                    // 空気取り入れ口
    flat(g, [[s * 1.2, 2.2], [s * 5.4, -2.6], [s * 5.4, -3.6], [s * 1.2, -4.3]], 0.14, M.paint, 1.72); // 主翼
    flat(g, [[s * 1.0, -4.1], [s * 3.0, -5.9], [s * 3.0, -6.6], [s * 1.0, -6.5]], 0.1, M.paint, 1.9);  // 水平尾翼
    fin(g, [[-3.4, 2.3], [-5.6, 5.0], [-6.5, 5.0], [-6.4, 2.3]], 0.1, M.paint, s * 0.95, s * 0.28); // 垂直尾翼
    put(g, new THREE.CylinderGeometry(0.56, 0.62, 1.1, 16), M.metal, s * 0.55, 1.95, -5.2, Math.PI / 2); // ノズル
    detail(det, () => {
      put(g, new THREE.CylinderGeometry(0.11, 0.11, 2.6, 8), M.white, s * 3.4, 1.52, -1.4, Math.PI / 2); // 翼の下のミサイル
      put(g, new THREE.ConeGeometry(0.11, 0.4, 8), M.dark, s * 3.4, 1.52, 0.05, Math.PI / 2);
      put(g, new THREE.SphereGeometry(0.09, 8, 6), M.tailMat, s * 5.4, 1.8, -3.1);                     // 翼端の灯
    });
  }
  // アフターバーナーの炎（スロットルで長さが変わる）
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.9, 0.35), toneMapped: false, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const fg = new THREE.ConeGeometry(0.46, 1, 14, 1, true); fg.translate(0, 0.5, 0); fg.rotateX(-Math.PI / 2);
  const flames = [1, -1].map((s) => { const f = new THREE.Mesh(fg, flameMat); f.position.set(s * 0.55, 1.95, -5.75); f.visible = false; g.add(f); return f; });
  // 脚（低いときだけ出す）
  const gear = new THREE.Group(); g.add(gear);
  for (const [x, z] of [[0, 4.6], [1.35, -1.2], [-1.35, -1.2]]) {
    put(gear, new THREE.CylinderGeometry(0.36, 0.36, 0.3, 14), M.rubber, x, 0.36, z, 0, 0, Math.PI / 2);
    tube(gear, x, 0.36, z, x * 0.6, 1.55, z, 0.08, M.metal);
  }
  put(g, new THREE.BoxGeometry(0.2, 0.08, 0.1), M.headMat, 0, 1.4, 6.0);
  return model(g, M, { flames, flameMat, gear }, 8.8, -6.6, det);
}
// 飛行船（チートでしか出せない）: 白い気球・横に「じゅうゲーマースとてもあほ」・下のゴンドラと 2 つのプロペラ。原点はゴンドラの下
let adTex = null;
function blimpAd() {
  if (adTex) return adTex;
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 160;
  const x = cv.getContext('2d');
  x.fillStyle = '#1b2a52'; x.fillRect(0, 0, 1024, 160);
  x.fillStyle = '#ffd23a'; x.fillRect(0, 0, 1024, 10); x.fillRect(0, 150, 1024, 10);
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '86px "Dela Gothic One", "Hiragino Sans", "Yu Gothic", sans-serif';
  x.fillText('じゅうゲーマースとてもあほ', 512, 84, 980);
  adTex = new THREE.CanvasTexture(cv); adTex.colorSpace = THREE.SRGBColorSpace; adTex.anisotropy = 4;
  return adTex;
}
function blimpModel(color) {
  const M = mats(color), g = new THREE.Group(), det = [];
  const env = put(g, new THREE.SphereGeometry(1, 36, 20), M.white, 0, 6.4, 0); env.scale.set(4.2, 4.2, 15); // 気球
  const band = put(g, new THREE.SphereGeometry(1.004, 36, 6, 0, Math.PI * 2, Math.PI * 0.47, Math.PI * 0.06), M.paint, 0, 6.4, 0); band.scale.copy(env.scale); // 帯
  const ad = new THREE.MeshStandardMaterial({ map: blimpAd(), roughness: 0.6 });
  for (const s of [1, -1]) { const p = put(g, new THREE.PlaneGeometry(11, 1.75), ad, s * 4.24, 6.9, 0.5, 0, s * Math.PI / 2); p.castShadow = false; }
  // 尾翼（十字）
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, f = new THREE.Group(); f.position.set(0, 6.4, -11.2); f.rotation.z = a; g.add(f);
    put(f, new THREE.BoxGeometry(0.18, 3.4, 3.6), M.paint, 0, 3.6, -0.6, -0.35);
  }
  // ゴンドラ
  put(g, new THREE.BoxGeometry(1.7, 1.45, 5.2), M.paint, 0, 1.25, 0.8);
  put(g, new THREE.BoxGeometry(1.74, 0.5, 4.2), M.glass, 0, 1.45, 1.1);
  const fr = put(g, new THREE.SphereGeometry(0.85, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.paint, 0, 1.25, 3.4, Math.PI / 2); fr.scale.set(1, 1, 0.8);
  tube(g, -0.6, 1.95, 2.2, -0.9, 2.6, 2.2, 0.06, M.metal); tube(g, 0.6, 1.95, 2.2, 0.9, 2.6, 2.2, 0.06, M.metal);
  tube(g, -0.6, 1.95, -1.0, -0.9, 2.6, -1.0, 0.06, M.metal); tube(g, 0.6, 1.95, -1.0, 0.9, 2.6, -1.0, 0.06, M.metal);
  put(g, new THREE.CylinderGeometry(0.3, 0.3, 0.25, 12), M.rubber, 0, 0.3, 0.2, 0, 0, Math.PI / 2); // 車輪
  // プロペラ
  const rotor = new THREE.Group(), tailRotor = new THREE.Group(); g.add(rotor);
  const props = [];
  for (const s of [1, -1]) {
    put(g, new THREE.CylinderGeometry(0.32, 0.4, 1.3, 12), M.dark, s * 1.55, 1.5, -0.6, Math.PI / 2);
    tube(g, s * 0.85, 1.5, -0.6, s * 1.4, 1.5, -0.6, 0.07, M.metal);
    const p = new THREE.Group(); p.position.set(s * 1.55, 1.5, -1.35); g.add(p); props.push(p);
    for (let k = 0; k < 3; k++) { const b = put(p, new THREE.BoxGeometry(0.16, 1.5, 0.05), M.dark, 0, 0, 0); b.rotation.z = k * Math.PI * 2 / 3; b.geometry.translate(0, 0.75, 0); }
  }
  put(g, new THREE.BoxGeometry(0.25, 0.12, 0.08), M.headMat, 0, 0.9, 3.95);
  detail(det, () => { put(g, new THREE.SphereGeometry(0.14, 8, 6), M.tailMat, 0, 10.65, 0); });
  return model(g, M, { rotor, tailRotor, disc: { material: {} }, props }, 15, -15, det);
}

// ---------------------------------------------------------------- 2026-12-19 追加（チートの乗り物）
// プロペラ機（小型の単発機）。原点は車輪の下
function propModel(color) {
  const M = mats(color), g = new THREE.Group(), det = [];
  put(g, new THREE.CylinderGeometry(0.62, 0.42, 6.2, 16), M.white, 0, 1.45, -0.2, Math.PI / 2);   // 胴体
  put(g, new THREE.CylinderGeometry(0.5, 0.62, 1.2, 16), M.paint, 0, 1.45, 3.4, Math.PI / 2);     // エンジン
  put(g, new THREE.CylinderGeometry(0.22, 0.4, 0.45, 12), M.dark, 0, 1.45, 4.2, Math.PI / 2);     // スピナー
  const cp = put(g, new THREE.SphereGeometry(1, 16, 10), M.glass, 0, 1.95, 1.4); cp.scale.set(0.55, 0.45, 1.2); // 風防
  put(g, new THREE.BoxGeometry(10.4, 0.14, 1.55), M.paint, 0, 2.15, 1.0);                         // 主翼（上）
  for (const s of [1, -1]) tube(g, s * 0.55, 1.2, 1.2, s * 2.4, 2.1, 1.0, 0.04, M.metal);         // 支柱
  put(g, new THREE.BoxGeometry(3.6, 0.1, 1.0), M.paint, 0, 1.6, -3.1);                            // 水平尾翼
  put(g, new THREE.BoxGeometry(0.1, 1.4, 1.2), M.paint, 0, 2.2, -3.2, -0.3);                      // 垂直尾翼
  const prop = new THREE.Group(); prop.position.set(0, 1.45, 4.45); g.add(prop);
  for (let k = 0; k < 2; k++) { const b = put(prop, new THREE.BoxGeometry(0.16, 1.9, 0.05), M.dark); b.rotation.z = k * Math.PI / 2; }
  const discMat = new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0, depthWrite: false });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.98, 24), discMat); disc.position.set(0, 1.45, 4.47); g.add(disc);
  const gear = new THREE.Group(); g.add(gear);
  for (const [x, z] of [[0, 2.6], [1.1, 0.2], [-1.1, 0.2]]) {
    put(gear, new THREE.CylinderGeometry(0.3, 0.3, 0.18, 12), M.rubber, x, 0.3, z, 0, 0, Math.PI / 2);
    tube(gear, x, 0.3, z, x * 0.4, 1.05, z, 0.05, M.metal);
  }
  detail(det, () => { for (const s of [1, -1]) put(g, new THREE.SphereGeometry(0.08, 8, 6), s > 0 ? M.tailMat : M.headMat, s * 5.2, 2.15, 1.0); });
  put(g, new THREE.BoxGeometry(0.2, 0.08, 0.08), M.headMat, 0.8, 2.08, 1.8);
  const flameMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 });
  return model(g, M, { flames: [], flameMat, gear, prop, disc }, 4.5, -3.7, det);
}
// 旅客機（空港の機体と同じ形。中は作らない）
function linerModel(color) {
  const m = buildAirliner(color, {}), M = mats(color);
  return Object.assign(model(m.group, M, { flames: [], flameMat: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }), gear: m.gear }, 18.5, -22), { paint: m.paint, headMat: m.headMat, tailMat: m.strobe });
}
// 熱気球: しま模様の気球・かご・バーナーの炎。原点はかごの下
function balloonModel(color) {
  const M = mats(color), g = new THREE.Group(), det = [];
  const N = 12;
  for (let i = 0; i < N; i++) {
    const p = put(g, new THREE.SphereGeometry(6.5, 4, 18, (i / N) * Math.PI * 2, Math.PI * 2 / N, 0, Math.PI * 0.82), i % 2 ? M.white : M.paint, 0, 13.5, 0);
    p.scale.y = 1.15; p.material.side = THREE.DoubleSide;
  }
  const wick = new THREE.MeshStandardMaterial({ color: 0x9a6b3a, roughness: 0.95 });
  put(g, new THREE.BoxGeometry(1.6, 1.1, 1.6), wick, 0, 0.55, 0);
  put(g, new THREE.BoxGeometry(1.7, 0.1, 1.7), M.dark, 0, 1.12, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) tube(g, sx * 0.78, 1.1, sz * 0.78, sx * 2.6, 6.6, sz * 2.6, 0.03, M.dark);
  put(g, new THREE.CylinderGeometry(0.3, 0.35, 0.45, 12), M.metal, 0, 2.7, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) tube(g, sx * 0.7, 1.15, sz * 0.7, sx * 0.25, 2.5, sz * 0.25, 0.025, M.metal);
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.2, 0.35), toneMapped: false, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.6, 12, 1, true).translate(0, 0.8, 0), flameMat); flame.position.set(0, 2.95, 0); flame.visible = false; g.add(flame);
  put(g, new THREE.BoxGeometry(0.15, 0.08, 0.08), M.headMat, 0, 1.0, 0.82);
  return model(g, M, { rotor: new THREE.Group(), tailRotor: new THREE.Group(), disc: { material: {} }, props: [], flame }, 6.5, -6.5, det);
}
// ホバークラフト: 黒いスカートの上の船体・操縦席・後ろの大きなファン
function hoverModel(color) {
  const M = mats(color), g = new THREE.Group(), det = [];
  const skirt = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.95 });
  const sk = put(g, new THREE.CylinderGeometry(1, 1.1, 0.75, 24), skirt, 0, 0.38, 0); sk.scale.set(1.9, 1, 3.4);
  const hull = put(g, new THREE.CylinderGeometry(1, 1, 0.45, 24), M.paint, 0, 0.95, 0); hull.scale.set(1.75, 1, 3.2);
  put(g, new THREE.BoxGeometry(2.1, 0.9, 2.4), M.white, 0, 1.6, 0.8);
  put(g, new THREE.BoxGeometry(2.14, 0.5, 2.0), M.glass, 0, 1.75, 0.95);
  const duct = put(g, new THREE.TorusGeometry(1.15, 0.16, 8, 24), M.paint, 0, 2.15, -2.3);
  void duct;
  for (const s of [1, -1]) tube(g, s * 1.0, 1.15, -2.3, s * 1.0, 1.8, -2.3, 0.07, M.metal);
  const fan = new THREE.Group(); fan.position.set(0, 2.15, -2.3); g.add(fan);
  for (let k = 0; k < 5; k++) { const b = put(fan, new THREE.BoxGeometry(0.2, 1.05, 0.04), M.dark); b.geometry.translate(0, 0.52, 0); b.rotation.z = k * Math.PI * 2 / 5; }
  for (const s of [1, -1]) put(g, new THREE.BoxGeometry(0.06, 1.3, 0.6), M.white, s * 0.45, 2.15, -2.85);
  put(g, new THREE.BoxGeometry(0.3, 0.1, 0.08), M.headMat, 0, 1.15, 3.2);
  return model(g, M, { rotor: new THREE.Group(), tailRotor: new THREE.Group(), disc: { material: {} }, fan }, 3.4, -3.4, det);
}

// ---------------------------------------------------------------- 性能
const BASE = { frontW: 0.5, k: [30000, 30000], c: [2000, 2000], rest: 0.2, arb: [0, 0], mu: 1, gears: [1], final: 1, drive: 0, ieng: 0.1, brake: [0, 0], hand: 0, cda: 0.5, cl: 0, steer: 0.5, roll: 1 };
const geo = (o) => Object.assign({ wb: 2, clear: 0.2, yNose: 0.8, yCowl: 1.2, yBelt: 0.9, roofH: 1.6, zA: 0.5, zB: -0.3, zC: -0.8, zD: -1.2, tumble: 0.8, track: 1.2, wheelR: 0.3, wheelW: 0.2 }, o);
export const RIDES = {
  heli: Object.assign({}, BASE, { name: 'ヘリ', air: true, mass: 1400, cgH: 1.25, idle: 2600, redline: 6200, cyl: 8, tone: 1.5, torque: [[800, 200], [6000, 260]],
    geo: geo({ L: 9.2, W: 2.0, roofH: 2.9, yCowl: 1.3, zB: 0.75, yNose: 0.8 }) }),
  moto: Object.assign({}, BASE, { name: 'バイク', bike: true, mass: 240, cgH: 0.62, idle: 1300, redline: 11000, cyl: 2, tone: 1.35, torque: [[800, 60], [9000, 90]], power: 62000, drive: 2600, maxV: 62,
    geo: geo({ L: 2.1, W: 0.8, wb: 1.42, wheelR: 0.32, roofH: 1.25, yCowl: 1.0, zB: -0.2, yNose: 0.9, seatY: 0.86, seatZ: -0.3, boxY: 0.62, boxH: 0.24 }) }),
  bicycle: Object.assign({}, BASE, { name: '自転車', bike: true, silent: true, mass: 95, cgH: 0.7, idle: 600, redline: 2000, cyl: 1, tone: 1, torque: [[800, 10], [2000, 10]], power: 1600, drive: 300, maxV: 10.5,
    geo: geo({ L: 1.8, W: 0.6, wb: 1.04, wheelR: 0.34, roofH: 1.3, yCowl: 1.05, zB: -0.3, yNose: 0.7, seatY: 0.93, seatZ: -0.22, boxY: 0.68, boxH: 0.22 }) }),
};
RIDES.ufo = Object.assign({}, RIDES.heli, { name: 'UFO', ufo: true, mass: 2200, idle: 3000, redline: 7000, tone: 2.2, geo: geo({ L: 8.4, W: 8.4, roofH: 2.6, yCowl: 1.6, zB: 0.2, yNose: 0.8 }) });
// 戦闘機: 左クリック（スマホは「砲撃」）で追いかけるミサイル。オメガ・ノヴァと同じ 4 発ずつ（toys.vehicleFire の omega）
RIDES.jet = Object.assign({}, BASE, { name: '戦闘機', air: true, jet: true, fire: 'omega', mass: 9000, cgH: 1.6, idle: 3200, redline: 9800, cyl: 1, tone: 0.75, torque: [[800, 200], [6000, 260]],
  geo: geo({ L: 15, W: 10.8, roofH: 3.4, yCowl: 2.2, zB: 3.8, yNose: 2.0 }) });
// 飛行船: ヘリと同じ操作で、ゆっくり・傾けずに進む
RIDES.blimp = Object.assign({}, RIDES.heli, { name: '飛行船', blimp: true, mass: 3200, cgH: 3, idle: 1100, redline: 2600, tone: 0.8, geo: geo({ L: 30, W: 8.4, roofH: 10.6, yCowl: 2, zB: 0, yNose: 6 }) });
RIDES.jet.buildModel = jetModel; RIDES.blimp.buildModel = blimpModel;
RIDES.heli.buildModel = heliModel; RIDES.ufo.buildModel = ufoModel; RIDES.moto.buildModel = motoModel; RIDES.bicycle.buildModel = bicycleModel;

// 2026-12-19 追加: プロペラ機・旅客機（戦闘機と同じ操作。jp: 推力・離陸の速さ・形・脚・曲がりやすさ）、熱気球・ホバークラフト
RIDES.prop = Object.assign({}, RIDES.jet, { name: 'プロペラ機', fire: null, mass: 1100, cgH: 1.2, idle: 1800, redline: 2700, cyl: 4, tone: 1.1,
  geo: geo({ L: 8.4, W: 10.4, roofH: 2.6, yCowl: 1.7, zB: 1.8, yNose: 1.45 }),
  jp: { thrust: 12, liftV: 30, turn: 1, ab: false, inertia: [3000, 4000, 1500],
    shapes: [{ c: [0, 1.45, 0.4], h: [0.6, 0.6, 3.8] }, { c: [0, 2.15, 1.0], h: [5.2, 0.1, 0.78] }],
    legs: [[0, 0.3, 2.6, 0.3, 0.2, true], [1.1, 0.3, 0.2, 0.3, 0.4], [-1.1, 0.3, 0.2, 0.3, 0.4]], fixedGear: true } });
RIDES.liner = Object.assign({}, RIDES.jet, { name: '旅客機', fire: null, mass: 60000, cgH: 3.0, idle: 2200, redline: 6000, cyl: 1, tone: 0.55,
  geo: geo({ L: 37, W: 30, roofH: 12, yCowl: 5.7, zB: 14, yNose: 3.6 }),
  jp: { thrust: 14, liftV: 68, turn: 0.45, ab: false, inertia: [6e6, 7e6, 1.6e6],
    shapes: [{ c: [0, 3.6, -1], h: [2.1, 2.1, 17] }, { c: [0, 2.1, -3], h: [14, 0.3, 2.6] }],
    legs: [[0, 0.42, 12.3, 0.42, 0.12, true], [2.9, 0.55, -1.2, 0.55, 0.44], [-2.9, 0.55, -1.2, 0.55, 0.44]] } });
RIDES.balloon = Object.assign({}, RIDES.blimp, { name: '熱気球', balloon: true, mass: 700, cgH: 1, idle: 600, redline: 1600, tone: 0.6,
  geo: geo({ L: 13, W: 13, roofH: 21, yCowl: 1.2, zB: 0, yNose: 1 }),
  bp: { push: 0.35, shapes: [{ c: [0, 14, 0], h: [5.6, 6.5, 5.6] }, { c: [0, 0.55, 0], h: [0.8, 0.55, 0.8] }], inertia: [60000, 40000, 60000] } });
RIDES.hover = Object.assign({}, RIDES.heli, { name: 'ホバークラフト', hover: true, mass: 1600, cgH: 0.8, idle: 1500, redline: 5200, cyl: 4, tone: 0.9,
  geo: geo({ L: 7, W: 3.8, roofH: 2.5, yCowl: 1.6, zB: 0.8, yNose: 1 }) });
RIDES.prop.buildModel = propModel; RIDES.liner.buildModel = linerModel; RIDES.balloon.buildModel = balloonModel; RIDES.hover.buildModel = hoverModel;

// 車輪 1 つ: 体に固定した点から真下の地面を見て、ばねで押し返す。横すべりは摩擦で止め、前後は駆動・ブレーキ・転がり抵抗
// steer: + で右へ切る。戻り値: 地面についているか
export function wheelStep(car, w, dt, drive, brake, steer, mu = 1, atCom = false) {
  const b = car.body;
  b.localToWorld(w.x, w.y, w.z, _w);
  const gi = car.groundFn ? car.groundFn(_w.x, _w.y - w.R, _w.z) : groundAt(_w.x, _w.z, _w.y + 0.5, false);
  const comp = gi.h - (_w.y - w.R);
  w.contact = comp > 0;
  if (!w.contact) { w.N = 0; return false; }
  b.velAt(_w.x, gi.h, _w.z, _v);
  const N = Math.max(0, w.k * Math.min(comp, 0.35) - w.c * _v.y);
  const yaw = Math.atan2(b.ax[2].x, b.ax[2].z) - steer;
  const ex = Math.sin(yaw), ez = Math.cos(yaw), lx = ez, lz = -ex;
  const vlong = _v.x * ex + _v.z * ez, vlat = _v.x * lx + _v.z * lz;
  let Flat = -vlat * w.m / dt * 0.5;
  let Flong = drive - Math.sign(vlong) * Math.min(Math.abs(vlong) * w.m / dt * 0.5, brake + N * 0.015);
  const Fmax = mu * (gi.surf >= 2 ? 0.75 : 1) * N, F = Math.hypot(Flat, Flong);
  w.slip = F > Fmax;
  if (w.slip) { Flat *= Fmax / F; Flong *= Fmax / F; }
  if (atCom) { b.addForceAtPoint(0, N, 0, _w.x, gi.h, _w.z); b.addForceAtPoint(ex * Flong + lx * Flat, 0, ez * Flong + lz * Flat, _w.x, b.pos.y, _w.z); }
  else b.addForceAtPoint(ex * Flong + lx * Flat, N, ez * Flong + lz * Flat, _w.x, gi.h, _w.z);
  w.N = N;
  return true;
}
// y: 車輪の中心（見た目）。止まっているとき sink だけ縮むので、その分下げて見た目の車輪が地面に乗るようにする
export function leg(x, y, z, R, m, sink, ratio = 0.6) {
  const k = m * 9.81 / sink;
  return { x, y: y - sink, z, R, m, k, c: 2 * Math.sqrt(k * m) * ratio, N: 0, contact: false, slip: false };
}

// ---------------------------------------------------------------- 共通
class Craft extends Vehicle {
  constructor(type, color, scene) {
    super(type, RIDES[type], { color, scene });
    this.special = true; this.wheels = []; this.occupied = false; this.boom = false;
    this.cullR = type === 'heli' ? 5 : 1.4; // 隠れているかを調べる箱の半径（翼・ローターまで）
  }
  makeBody(shapes, inertia, friction, restitution) {
    this.body = new Body({ mass: this.spec.mass, shapes, inertia, friction, restitution, kind: 'vehicle' });
    this.body.userData = this; this.comZ = 0;
  }
  maxSteer() { return 0.5; }
  repair() { this.health = 1000; this.engineDead = false; this.boom = false; }
  dispose() {
    this.scene.remove(this.model.group); this._imp = false;
    this.model.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  }
  syncBase(alpha, lean = 0) {
    const b = this.body, grp = this.model.group;
    grp.quaternion.slerpQuaternions(b.prevQ, b.q, alpha);
    grp.position.lerpVectors(b.prevPos, b.pos, alpha).addScaledVector(_w.set(0, -this.cgH, 0).applyQuaternion(grp.quaternion), 1);
    if (lean) grp.quaternion.multiply(_q.setFromAxisAngle(_Z, lean)); // 足もと（原点）を軸に傾ける
  }
  impactDamage(th, k, boomAt) {
    const b = this.body;
    if (b.impact <= 0) return 0;
    const dv = b.impact / b.mass;
    if (dv > th && this.time - this.lastDent > 0.1) {
      this.lastDent = this.time;
      this.health = Math.max(0, this.health - (dv - th) * k);
      if (dv > boomAt) { this.boom = true; this.boomP = b.impactP.clone(); }
      if (this.health <= 0) this.engineDead = true;
    }
    return dv;
  }
  // 地面からの高さ（いちばん低い所）
  get alt() { return this.body.min.y - Math.max(this.body.groundH, this.floorH ?? -1e9); }
}

// ---------------------------------------------------------------- ヘリ
// 上下は上昇・下降の速さをねらう（何もしなければその高さで止まる）。前後に傾けて進み、A/D で向きを変える
export class Heli extends Craft {
  constructor(color, scene, type = 'heli') {
    super(type, color, scene);
    this.air = true; this.heli = true;
    const cg = this.cgH;
    this.makeBody([
      { c: new V(0, 1.38 - cg, 0.25), h: new V(0.85, 0.7, 1.45) },
      { c: new V(0, 0.1 - cg, 0.25), h: new V(0.95, 0.1, 1.5) },
      { c: new V(0, 1.72 - cg, -3.5), h: new V(0.22, 0.32, 2.2) },
    ], new V(5200, 5600, 1500), 0.65, 0.05);
    this.rotorK = 0; this.rotA = 0; this.tailA = 0; this.strikeT = 0;
  }
  step(dt) {
    this.time += dt;
    const b = this.body, I = this.input, m = this.spec.mass, sp = this.spec;
    const left = b.ax[0], up = b.ax[1], fwd = b.ax[2];
    this.vf = b.v.dot(fwd); this.speed = b.v.length();
    const on = this.occupied && !this.engineDead;
    this.rotorK = clamp(this.rotorK + (on ? 0.4 : -0.2) * dt, 0, 1);
    // 下の屋根（屋上のヘリポート）の高さ。0.15 秒ごと
    this.roofT = (this.roofT || 0) - dt;
    if (this.roofT <= 0 && this.GM && this.GM.roofAt) { this.roofT = 0.15; this.floorH = this.GM.roofAt(b.pos.x, b.pos.z, b.min.y + 0.6); }
    const R = this.rotorK, eff = clamp((R - 0.55) / 0.45, 0, 1); // 回りきるまで浮かない
    const ground = this.alt < 0.35;
    const fw = on ? I.up - I.down : 0, yawIn = on ? I.steer : 0, lift = on ? I.lift || 0 : 0;
    let a;
    if (on) {
      const nk = Math.sqrt(this.nitroK || 1); // チートの NITRO: 上昇・下降も速く
      let vyT = lift > 0 ? lift * 9 * nk : Math.max(lift * 8 * nk, -(1.2 + this.alt * 0.45)); // 地面が近いとゆっくり降りる
      const top = b.groundH + 650; if (b.pos.y > top) vyT = Math.min(vyT, (top - b.pos.y) * 0.5);
      a = 9.81 + (vyT - b.v.y) * 2.4;
      if (ground && lift <= 0) a = 9.81 * 0.5; // 地面では軽く押しつける
      a = clamp(a, 0, 26 * nk) * eff / Math.max(0.55, up.y);
    } else a = 9.81 * 0.92 * R * R * R; // 乗っていない: ローターが止まっていき、落ちる
    b.f.addScaledVector(up, m * a);
    // 姿勢
    if (!ground || lift > 0) {
      const pitch = Math.asin(clamp(-fwd.y, -1, 1)), roll = Math.asin(clamp(left.y, -1, 1));
      const hs = Math.hypot(b.v.x, b.v.z);
      const tp = fw * 0.42, tr = yawIn * 0.25 * clamp(hs / 14, 0, 1);
      const wp = (tp - pitch) * 2.8, wr = (tr - roll) * 2.8, wy = -yawIn * 1.3;
      const k = (1 - Math.exp(-7 * dt)) * (on ? Math.max(eff, 0.15) : 0.25 * R);
      const cp = b.w.dot(left), cr = b.w.dot(fwd), cy = b.w.dot(up);
      b.w.addScaledVector(left, (wp - cp) * k).addScaledVector(fwd, (wr - cr) * k).addScaledVector(up, (wy - cy) * k);
    }
    // 空気の抵抗
    const s = this.speed;
    if (s > 0.01) { const d = (0.05 + 0.0011 * s) * m; b.f.x -= b.v.x * d; b.f.y -= b.v.y * d * 0.6; b.f.z -= b.v.z * d; }
    this.rotA += R * 44 * dt; this.tailA += R * 130 * dt;
    // ローターが建物・木・地面に当たる
    this.strikeT -= dt;
    if (R > 0.45 && this.strikeT <= 0 && this.GM && !this.ufo && !this.blimp) {
      this.strikeT = 0.1;
      b.localToWorld(0, 2.9 - this.cgH, 0, _a);
      for (let k = 0; k < 6; k++) {
        const t = k / 6 * Math.PI * 2;
        _n.copy(left).multiplyScalar(Math.cos(t) * 4.4).addScaledVector(fwd, Math.sin(t) * 4.4).add(_a);
        const hit = this.GM.segHit(_a.x, _a.y, _a.z, _n.x, _n.y, _n.z) < 1 || _n.y < groundAt(_n.x, _n.z, _n.y).h;
        if (hit) {
          this.health = Math.max(0, this.health - 240); this.rotorK *= 0.75;
          b.w.addScaledVector(fwd, (Math.random() - 0.5) * 3).addScaledVector(up, (Math.random() - 0.5) * 2);
          if (this.health <= 0) this.engineDead = true;
          this.rotorHit = _n.clone();
          break;
        }
      }
    }
    this.rpm = sp.idle + (sp.redline - sp.idle) * R * (0.8 + 0.2 * Math.max(0, lift));
    this.throttle = R * (0.45 + 0.55 * Math.max(0, lift)); this.gear = 1;
  }
  handleImpact() { return this.impactDamage(3.5, 70, 11); }
  syncVisual(alpha) {
    this.syncBase(alpha);
    const M = this.model, R = this.rotorK;
    M.rotor.rotation.y = this.rotA; M.tailRotor.rotation.x = this.tailA;
    M.disc.material.opacity = clamp((R - 0.35) * 0.45, 0, 0.26);
    M.tailMat.emissiveIntensity = R > 0.05 && (this.time % 1.1) < 0.12 ? 5 : 0.3;
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
  }
}

// UFO: ヘリと同じ操作で、ずっと速く・まっすぐ飛ぶ（傾けずに進む）。攻撃で下の牽引ビーム（toys.js）
export class Ufo extends Heli {
  constructor(color, scene) {
    super(color, scene, 'ufo');
    this.ufo = true; this.cullR = 5;
    const cg = this.cgH;
    this.makeBody([
      { c: new V(0, 1.25 - cg, 0), h: new V(3.6, 0.35, 3.6) },
      { c: new V(0, 1.7 - cg, 0), h: new V(1.4, 0.5, 1.4) },
      { c: new V(0, 0.5 - cg, 0), h: new V(1.5, 0.45, 1.5) },
    ], new V(9000, 16000, 9000), 0.5, 0.1);
    this.spinA = 0; this.beamOn = 0;
  }
  step(dt) {
    super.step(dt);
    const b = this.body, I = this.input, on = this.occupied && !this.engineDead;
    if (!on || this.rotorK < 0.6) return;
    // 傾きを戻して、向いている方へ水平に押す
    const fw = I.up - I.down, f = b.ax[2];
    const hx = f.x, hz = f.z, hl = Math.hypot(hx, hz) || 1;
    const m = this.spec.mass;
    b.f.x += hx / hl * fw * m * 22; b.f.z += hz / hl * fw * m * 22;
    const left = b.ax[0], pitch = Math.asin(clamp(-f.y, -1, 1)), roll = Math.asin(clamp(left.y, -1, 1));
    b.w.addScaledVector(left, -pitch * 6 * dt).addScaledVector(f, -roll * 6 * dt);
  }
  syncVisual(alpha) {
    this.syncBase(alpha);
    const M = this.model, R = this.rotorK;
    this.spinA += (0.6 + R * 4) * (1 / 60);
    M.ring.rotation.y = this.spinA;
    M.lightMat.color.setRGB(0.4 + 0.6 * Math.sin(this.spinA * 3) ** 2, 1 + 1.4 * R, 0.6 + 0.8 * R);
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
    M.beam.visible = this.beamOn > 0.02; M.beamMat.opacity = 0.22 * this.beamOn;
  }
}
// ---------------------------------------------------------------- 飛行船
export class Blimp extends Heli {
  constructor(color, scene, type = 'blimp') {
    super(color, scene, type);
    this.blimp = true; this.cullR = 15;
    const cg = this.cgH, bp = this.spec.bp;
    if (bp) this.makeBody(bp.shapes.map((o) => ({ c: new V(o.c[0], o.c[1] - cg, o.c[2]), h: new V(...o.h) })), new V(...bp.inertia), 0.6, 0.05);
    else this.makeBody([
      { c: new V(0, 6.4 - cg, 0), h: new V(3.6, 3.6, 13) },
      { c: new V(0, 1.2 - cg, 0.8), h: new V(0.85, 0.75, 2.6) },
      { c: new V(0, 0.15 - cg, 0.2), h: new V(0.5, 0.15, 0.5) },
    ], new V(260000, 260000, 60000), 0.6, 0.05);
  }
  step(dt) {
    // ヘリの動きを、傾けずに・ゆっくり使う（前後はここで水平に押す）
    const I = this.input, fw = I.up - I.down, st = I.steer, li = I.lift || 0;
    I.up = 0; I.down = 0; I.steer = st * 0.35; I.lift = li * 0.45;
    super.step(dt);
    I.up = Math.max(0, fw); I.down = Math.max(0, -fw); I.steer = st; I.lift = li;
    const b = this.body, on = this.occupied && !this.engineDead;
    if (!on || this.rotorK < 0.6) return;
    const f = b.ax[2], hl = Math.hypot(f.x, f.z) || 1, m = this.spec.mass;
    const push = this.spec.bp ? this.spec.bp.push : 1.6;
    b.f.x += f.x / hl * fw * m * push; b.f.z += f.z / hl * fw * m * push;
  }
  syncVisual(alpha) {
    this.syncBase(alpha);
    const M = this.model, R = this.rotorK;
    for (const p of M.props) p.rotation.z = this.rotA * 0.6;
    M.tailMat.emissiveIntensity = R > 0.05 && (this.time % 1.4) < 0.15 ? 5 : 0.3;
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
  }
}

// ---------------------------------------------------------------- 戦闘機
// W/S でスロットルを上げ下げ（離すとそのまま。いちばん上で W を押し続けるとアフターバーナー）、Space/Shift で機首を上げ下げ、A/D で傾けて曲がる。
// 機首の向きへ速度が向く（ゲームらしい飛び方）。55m/s をこえると重力を打ち消すので、道路を走って Space で離陸
// 高い所ほど空気が薄くなり、エンジンの力・翼の揚力・舵の効きが弱まる。登れなくなった高さが、その機体の上限になる
// [力が約 37% に落ちる高さ, 水平に飛び続けられるおよその上限]（m）。ゲームの空に合わせて実際より低く縮めてある
const AIR_H = { prop: [750, 1200], liner: [2300, 2500], jet: [2000, 4000] };
export class Jet extends Craft {
  constructor(color, scene, type = 'jet') {
    super(type, color, scene);
    this.air = true; this.jet = true; this.cullR = type === 'liner' ? 22 : 8;
    const cg = this.cgH, jp = this.spec.jp, m = this.spec.mass;
    this.jp = jp || { thrust: 26, liftV: 55, turn: 1, ab: true };
    if (jp) {
      this.makeBody(jp.shapes.map((o) => ({ c: new V(o.c[0], o.c[1] - cg, o.c[2]), h: new V(...o.h) })), new V(...jp.inertia), 0.3, 0.05);
      this.legs = jp.legs.map(([x, y, z, R, k, st]) => { const l = leg(x, y - cg, z, R, m * k, 0.1); l.steer = !!st; return l; });
    } else {
      this.makeBody([
        { c: new V(0, 2.0 - cg, 0.8), h: new V(0.9, 0.7, 7.2) },
        { c: new V(0, 1.8 - cg, -1.8), h: new V(4.6, 0.12, 2.2) },
      ], new V(170000, 190000, 60000), 0.3, 0.05);
      // 脚（ばねの車輪。地上ではこれで支えて転がる）
      this.legs = [leg(0, 0.36 - cg, 4.6, 0.36, m * 0.2, 0.08), leg(1.35, 0.36 - cg, -1.2, 0.36, m * 0.4, 0.08), leg(-1.35, 0.36 - cg, -1.2, 0.36, m * 0.4, 0.08)];
      this.legs[0].steer = true;
    }
    this.thr = 0; this.ab = 0; this.gearK = 1;
  }
  step(dt) {
    this.time += dt;
    const b = this.body, I = this.input, m = this.spec.mass, left = b.ax[0], up = b.ax[1], fwd = b.ax[2];
    const on = this.occupied && !this.engineDead;
    this.vf = b.v.dot(fwd); this.speed = b.v.length();
    if (on) this.thr = clamp(this.thr + ((I.up > 0.1 ? 1 : 0) - (I.down > 0.1 ? 1 : 0)) * 0.8 * dt, 0, 1);
    else this.thr = Math.max(0, this.thr - dt * 0.5);
    this.ab = clamp(this.ab + (on && this.jp.ab && this.thr > 0.98 && I.up > 0.1 ? 3 : -3) * dt, 0, 1);
    // 空気の濃さ（1 = 地上）。0.05 より薄い所は、勢いで上がり続けないように押し戻す
    const [AH, top] = AIR_H[this.type] || AIR_H.jet, ad = this.airK = Math.min(1, Math.exp(-b.pos.y / AH)), over = b.pos.y - AH * 3;
    this.airTop = b.pos.y > top * 0.92;
    if (over > 0 && b.v.y > 0) b.f.y -= m * b.v.y * Math.min(20, over / 100);
    const T = (this.thr + this.ab * 0.6) * ad, s = this.speed, gk = this.GM && this.GM.world ? (this.GM.world.gravK ?? 1) : 1;
    const JP = this.jp; b.f.addScaledVector(fwd, m * JP.thrust * T);
    if (s > 0.01) { const d = (0.02 + 0.0011 * s * Math.max(0.35, ad)) * m; b.f.x -= b.v.x * d; b.f.y -= b.v.y * d; b.f.z -= b.v.z * d; }
    // 揚力: 前へ 55m/s で重力をちょうど打ち消す
    const lf = clamp((Math.max(0, this.vf) / JP.liftV) ** 2 * ad, 0, 1);
    b.f.y += m * 9.81 * gk * lf;
    const pin = on ? I.lift || 0 : 0, st = on ? I.steer : 0;
    this.gearK = JP.fixedGear ? 1 : clamp(this.gearK + (this.alt < 30 ? 1 : -1) * 1.5 * dt, 0, 1); // 低いときだけ脚を出す
    // 脚が出ていれば車輪で支える（ブレーキはスロットル 0 で S。前輪で向きを変える）
    let ground = false;
    if (this.gearK > 0.5) {
      const br = on && this.thr < 0.03 && I.down > 0.1 ? m * 4 : 0, sa = st * 0.45 * clamp(1 - Math.abs(this.vf) / (JP.liftV * 0.8), 0.08, 1);
      for (const w of this.legs) if (wheelStep(this, w, dt, 0, br * w.m / m, w.steer ? sa : 0, 1.1)) ground = true;
    }
    this.onGround = ground;
    const roll = Math.asin(clamp(left.y, -1, 1)), pitch = Math.asin(clamp(fwd.y, -1, 1));
    let wp, wr, wy;
    if (ground) {
      // 地上: 向きは車輪まかせ。傾きは戻し、速ければ Space で機首を上げて離陸
      wp = this.vf > JP.liftV * 0.82 && pin > 0 ? -0.55 * Math.min(1, JP.turn * 1.6) : b.w.dot(left); wr = -roll * 3; wy = b.w.dot(up);
      void pitch;
    } else {
      const ctl = clamp(s * Math.sqrt(ad) / (JP.liftV * 0.82), 0.15, 1) * JP.turn; // 遅いと舵が効かない（空気が薄くても）
      wp = -pin * 1.25 * ctl;
      if (on && pitch > -0.35) wp += (1 - lf) * (1 - ad) * 1.6; // 空気が薄くて支えきれない: 機首が下がる
      wr = st * 2.4 * ctl;
      wy = -st * 0.22 * ctl;
    }
    const k = 1 - Math.exp(-6 * dt);
    _a.copy(left).multiplyScalar(wp).addScaledVector(fwd, wr).addScaledVector(up, wy);
    if (!ground) _a.y -= Math.sin(roll) * 1.05 * clamp(s / (JP.liftV * 0.82), 0, 1) * Math.cos(pitch); // 傾けると曲がる
    b.w.lerp(_a, on || ground ? k : k * 0.2);
    // 空中: 速度が機首の向きへ寄る
    const s0 = JP.liftV * 0.45;
    if (!ground && s > s0) { _v.copy(fwd).multiplyScalar(s); b.v.lerp(_v, (1 - Math.exp(-2.2 * dt * Math.max(0.25, ad))) * clamp((s - s0) / (s0 * 1.4), 0, 1)); }
    this.rpm = this.spec.idle + (this.spec.redline - this.spec.idle) * clamp(T / 1.6, 0, 1);
    this.throttle = clamp(T / 1.6 + 0.2, 0, 1); this.gear = 1;
  }
  handleImpact() { return this.impactDamage(5, 55, 16); }
  syncVisual(alpha) {
    this.syncBase(alpha);
    const M = this.model, T = (this.thr + this.ab * 0.6) * (this.airK ?? 1);
    const vis = T > 0.04;
    for (const f of M.flames) { f.visible = vis; f.scale.set(0.85 + this.ab * 0.3, 0.85 + this.ab * 0.3, 0.6 + T * 2.2 + this.ab * 1.5 + Math.random() * 0.25); }
    M.flameMat.color.setRGB(1.2 + this.ab * 0.8, 0.55 + this.ab * 0.5, 0.25 + this.ab * 0.9);
    M.flameMat.opacity = clamp(0.25 + T * 0.45, 0, 0.9);
    M.gear.visible = this.gearK > 0.02; M.gear.scale.y = Math.max(0.02, this.gearK);
    if (M.prop) { this.propA = (this.propA || 0) + (this.occupied && !this.engineDead ? 8 + T * 50 : 0) * (1 / 60); M.prop.rotation.z = this.propA; M.disc.material.opacity = clamp(T * 0.35, 0, 0.3); }
    M.tailMat.emissiveIntensity = (this.time % 1.2) < 0.1 ? 5 : 0.6;
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
  }
}

// ---------------------------------------------------------------- 熱気球
// Space でバーナー（上がる）・Shift で弁（下がる）。W/S・A/D はほんの少しだけ効く（ほぼ風まかせ）
export class Balloon extends Blimp {
  constructor(color, scene) { super(color, scene, 'balloon'); this.balloon = true; this.cullR = 8; this.burn = 0; }
  step(dt) {
    super.step(dt);
    const I = this.input, on = this.occupied && !this.engineDead;
    this.burn = on && (I.lift || 0) > 0.1 ? 1 : Math.max(0, this.burn - dt * 4);
    // ゆるい風（東へ少し）
    if (this.alt > 20) this.body.f.x += this.spec.mass * 0.25;
  }
  syncVisual(alpha) {
    this.syncBase(alpha);
    const M = this.model;
    M.flame.visible = this.burn > 0.05; M.flame.scale.set(1, 0.6 + Math.random() * 0.5, 1);
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
  }
}
// ---------------------------------------------------------------- ホバークラフト
// 地面の上も水の上も 1m ほど浮いて走る。W/S 前後・A/D 向き。すべるように曲がる
export class Hover extends Heli {
  constructor(color, scene) {
    super(color, scene, 'hover');
    this.hover = true; this.cullR = 4;
    const cg = this.cgH;
    this.makeBody([
      { c: new V(0, 0.6 - cg, 0), h: new V(1.85, 0.55, 3.3) },
      { c: new V(0, 1.6 - cg, 0.8), h: new V(1.05, 0.45, 1.2) },
    ], new V(6000, 9000, 3500), 0.4, 0.1);
  }
  step(dt) {
    this.time += dt;
    const b = this.body, I = this.input, m = this.spec.mass, sp = this.spec;
    const fwd = b.ax[2], left = b.ax[0];
    const on = this.occupied && !this.engineDead;
    this.vf = b.v.dot(fwd); this.speed = b.v.length();
    this.rotorK = clamp(this.rotorK + (on ? 0.7 : -0.35) * dt, 0, 1);
    const R = this.rotorK, w = waterAt(b.pos.x, b.pos.z);
    const base = Math.max(b.groundH, w && w.kind ? w.level : -1e9), h = b.min.y - base;
    // 浮く力（高さ 0.9m をねらう）
    if (R > 0.3) {
      const a = 9.81 + clamp((0.9 - h) * 14 - b.v.y * 5, -9.81, 30);
      if (h < 3) b.f.y += m * a * clamp((R - 0.3) / 0.4, 0, 1);
    }
    // 進む・曲がる
    const fw = on ? I.up - I.down : 0, st = on ? I.steer : 0;
    const hl = Math.hypot(fwd.x, fwd.z) || 1;
    b.f.x += fwd.x / hl * fw * m * 11 * R; b.f.z += fwd.z / hl * fw * m * 11 * R;
    const k = 1 - Math.exp(-6 * dt), up = b.ax[1];
    const pitch = Math.asin(clamp(-fwd.y, -1, 1)), roll = Math.asin(clamp(left.y, -1, 1));
    _a.copy(left).multiplyScalar(-pitch * 4).addScaledVector(fwd, -roll * 4).addScaledVector(up, -st * 1.5);
    b.w.lerp(_a, k);
    // 抵抗（横すべりは少しだけ止める）
    const vs = b.v.dot(left);
    b.f.addScaledVector(left, -vs * m * 0.8);
    const s = this.speed; if (s > 0.01) { const d = (0.12 + 0.004 * s) * m; b.f.x -= b.v.x * d; b.f.z -= b.v.z * d; }
    this.fanA = (this.fanA || 0) + R * (10 + Math.abs(fw) * 30) * dt;
    this.rpm = sp.idle + (sp.redline - sp.idle) * R * (0.5 + 0.5 * Math.abs(fw)); this.throttle = R * (0.4 + 0.6 * Math.abs(fw)); this.gear = 1;
  }
  syncVisual(alpha) {
    this.syncBase(alpha);
    const M = this.model;
    M.fan.rotation.z = this.fanA || 0;
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
  }
}

// 乗り物を種類から作る（rides.js・オンラインの影）
// ほかのファイルで足す乗り物（skate.js のスケボー）
export const EXTRA_RIDES = {};
export function makeRide(type, color, scene) {
  if (EXTRA_RIDES[type]) return new EXTRA_RIDES[type](color, scene);
  if (type === 'heli') return new Heli(color, scene);
  if (type === 'ufo') return new Ufo(color, scene);
  if (type === 'jet') return new Jet(color, scene);
  if (type === 'blimp') return new Blimp(color, scene);
  if (type === 'prop' || type === 'liner') return new Jet(color, scene, type);
  if (type === 'balloon') return new Balloon(color, scene);
  if (type === 'hover') return new Hover(color, scene);
  return new Bike(type, color, scene);
}

// ---------------------------------------------------------------- 飛行機
// W/S でスロットルを上げ下げ（離すとそのまま）、Space/Shift で機首を上げ下げ、A/D で傾けて曲がる。
// 揚力は速さの 2 乗×迎え角（大きすぎると失速）、何もしなければ迎え角 0.04 を保つ（速さが足りれば水平に飛ぶ）
const GEAR_TOP = [11, 19, 27, 36, 46, 62];
export class Bike extends Craft {
  constructor(type, color, scene) {
    super(type, color, scene);
    this.bike = true; this.bicycle = type === 'bicycle';
    if (this.bicycle) Object.defineProperty(this, 'health', { get: () => 1000, set() {} }); // 自転車はエンジンが無い: 撃たれても爆風でも壊れず、煙も火も出ない
    const sp = this.spec, g = sp.geo, cg = this.cgH, m = sp.mass;
    this.makeBody([{ c: new V(0, g.boxY - cg, 0), h: new V(0.2, g.boxH, g.L * 0.4) }], new V(m * 0.3, m * 0.25, m * 0.1), 0.55, 0.05);
    this.legs = [leg(0, g.wheelR - cg, g.wb / 2, g.wheelR, m * 0.5, 0.05, 0.75), leg(0, g.wheelR - cg, -g.wb / 2, g.wheelR, m * 0.5, 0.05, 0.75)];
    this.legs[0].steer = true; this.legs[1].drive = true;
    this.lean = 0; this.spinA = 0; this.pedalA = 0; this.fallT = 0; this.steerA = 0; this.thrown = 0; this.wheelie = 0;
  }
  step(dt) {
    this.time += dt;
    const b = this.body, I = this.input, sp = this.spec, g = sp.geo, m = sp.mass;
    const left = b.ax[0], up = b.ax[1], fwd = b.ax[2];
    this.vf = b.v.dot(fwd); this.speed = b.v.length();
    if (this.fallT > 0) {
      // 倒れている: しばらくしたら起こしておく（また乗れる）
      this.fallT -= dt;
      if (this.fallT <= 0 && !this.occupied) { this.fallT = 0; this.spawn(b.pos.x, b.groundH, b.pos.z, Math.atan2(fwd.x, fwd.z), 0); }
      this.rpm = sp.idle; this.throttle = 0;
      return;
    }
    const on = this.occupied;
    const dead = this.engineDead && !this.bicycle;
    const thr = on && !dead ? I.up : 0, boost = on && !!I.wheelie;
    const maxV = this.bicycle && boost ? sp.maxV * 1.3 : sp.maxV;
    let drive = 0, brake = on ? (this.vf > 0.4 ? I.down : 0) + (I.hand || 0) : 1;
    if (thr > 0 && this.vf < maxV) drive = Math.min(sp.drive * (this.bicycle && boost ? 1.5 : 1), sp.power / Math.max(2, Math.abs(this.vf))) * thr;
    if (on && I.down > 0 && this.vf < 0.5 && thr === 0) { brake = 0; drive = this.vf > -2.2 ? -sp.drive * 0.3 : 0; } // 止まってから S で少し下がる
    const st = (on ? I.steer : 0) * 0.5 / (1 + Math.max(0, this.vf) * 0.16);
    this.steerA = st;
    const wantW = !this.bicycle && boost && thr > 0 && this.legs[1].contact && this.vf > 2 && this.vf < 34;
    let nG = 0;
    for (const w of this.legs) {
      if (w.steer && wantW) { w.contact = false; continue; } // ウィリー中は前輪で支えない
      if (wheelStep(this, w, dt, w.drive ? drive : 0, brake * w.m * 8, w.steer ? st : 0, 1.1, true)) nG++;
    }
    const roll = Math.asin(clamp(left.y, -1, 1)), pitchUp = Math.asin(clamp(fwd.y, -1, 1));
    // 倒れないように支える
    const cr = b.w.dot(fwd);
    b.w.addScaledVector(fwd, (-roll * 20 - cr) * Math.min(1, dt * 30));
    if (nG) {
      const lim = 1.1 * 9.81 * 0.95 / Math.max(1, Math.abs(this.vf)); // タイヤの摩擦で曲がれる限界
      const wyT = clamp(-this.vf * Math.tan(st) / g.wb, -lim, lim), cy = b.w.dot(up);
      b.w.addScaledVector(up, (wyT - cy) * Math.min(1, dt * 10));
    }
    // ウィリー（バイク）
    if (wantW || (pitchUp > 0.08 && !this.legs[0].contact && this.legs[1].contact)) {
      const tgt = wantW ? 0.55 : 0, cp = b.w.dot(left);
      b.w.addScaledVector(left, (clamp(-(tgt - pitchUp) * 4, -2.5, 2.5) - cp) * Math.min(1, dt * 25));
    }
    this.wheelie = pitchUp;
    // ひっくり返った・後ろにまくれた → 投げ出される
    if (on && (Math.abs(roll) > 0.9 || pitchUp > 1.05)) this.crash(8);
    // 見た目
    const yr = b.w.dot(up);
    const leanT = on || this.speed > 0.5 ? clamp(-Math.atan(this.vf * yr / 9.81), -0.85, 0.85) : -0.16; // 止めると左のスタンドに傾ける
    this.lean += (leanT - this.lean) * Math.min(1, dt * 8);
    this.spinA += this.vf / g.wheelR * dt;
    if (this.bicycle) this.pedalA += (thr > 0 ? Math.max(this.vf, 2.5) * (boost ? 1.4 : 1.1) : 0) * dt;
    if (this.bicycle) { this.rpm = sp.idle; this.throttle = 0; }
    else {
      let gi = 0; while (gi < GEAR_TOP.length - 1 && this.vf > GEAR_TOP[gi]) gi++;
      const fr = clamp(this.vf / GEAR_TOP[gi], 0, 1);
      this.rpm = sp.idle + (sp.redline - sp.idle) * Math.max(fr * 0.9, thr * 0.25, on ? 0.04 : 0);
      this.throttle = thr;
    }
    this.gear = 1;
  }
  crash(dv) {
    if (this.fallT > 0) return;
    this.fallT = 4; this.thrown = Math.max(this.thrown, dv);
    const b = this.body;
    b.w.addScaledVector(b.ax[2], (Math.random() < 0.5 ? -1 : 1) * 2.5);
  }
  handleImpact() {
    const b = this.body;
    if (b.impact <= 0) return 0;
    const dv = b.impact / b.mass;
    if (dv > 3 && this.time - this.lastDent > 0.1) { this.lastDent = this.time; this.health = Math.max(0, this.health - (dv - 3) * 40); if (this.health <= 0 && !this.bicycle) this.engineDead = true; }
    if (this.occupied && dv > (this.bicycle ? 4.5 : 6)) this.crash(dv);
    return dv;
  }
  syncVisual(alpha) {
    this.syncBase(alpha, this.fallT > 0 ? 0 : this.lean);
    const M = this.model;
    M.rear.rotation.x = this.spinA; M.front.rotation.x = this.spinA;
    M.steer.rotation.y = this.steerA * 0.9;
    if (M.crank) M.crank.rotation.x = this.pedalA * 1.6;
    M.headMat.emissiveIntensity = this.lights ? 3 : 0;
    M.tailMat.emissiveIntensity = this.lights ? 1.4 : 0.3;
  }
  // 乗っている人の姿勢（main.js の P.person に入れる）
  riderPose(ps) {
    const g = this.spec.geo, grp = this.model.group, f = this.body.ax[2];
    _w.set(0, g.seatY, g.seatZ).applyQuaternion(grp.quaternion).add(grp.position);
    ps.x = _w.x; ps.y = _w.y - 0.46; ps.z = _w.z;
    ps.yaw = Math.atan2(f.x, f.z); ps._roll = this.fallT > 0 ? 0 : this.lean;
    ps.sit = 1; ps.bike = this.bicycle ? 2 : 1; ps.pedal = this.pedalA * 1.6;
    ps.steer = this.input.steer; ps.speed = 0; ps.air = 0; ps.lie = 0; ps.crouch = 0; ps.gun = 0; ps.aim = 0; ps.chute = 0;
  }
}
