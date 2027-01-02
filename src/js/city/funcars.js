// チートでしか出せない車（main.js の CHEATS → toys.js）。交通には混ざらない。
// 形は 2 通り: 自作のモデル（buildModel。戦車 tank.js と同じ形式）と、ふつうの車のモデル（carmodel.js）を大きさだけ変えたもの。
// モデル座標: 原点=地面・ホイールベース中央、+Z 前、+X 左、+Y 上
import * as THREE from 'three';
import { buildCarModel } from './carmodel.js';

const T = (p) => p;
const scaleT = (t, k) => t.map(([r, n]) => [r, n * k]);

// ---------------------------------------------------------------- 自作モデルの道具
function kit(color) {
  const M = {
    paint: new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.85, metalness: 0.2 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.35, metalness: 0.8 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.4 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x24384a, roughness: 0.08, metalness: 0.5, transparent: true, opacity: 0.75 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 }),
    headMat: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 0 }),
    tailMat: new THREE.MeshStandardMaterial({ color: 0x661111, emissive: 0xff2a1a, emissiveIntensity: 0 }),
    revMat: new THREE.MeshStandardMaterial({ color: 0x334433, emissive: 0x33ff55, emissiveIntensity: 0 }),
  };
  const group = new THREE.Group();
  const add = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };
  const box = (w, h, l, x, y, z, mat, rx = 0, ry = 0, rz = 0, parent = group) => add(parent, new THREE.BoxGeometry(w, h, l), mat, x, y, z, rx, ry, rz);
  const cyl = (r0, r1, h, x, y, z, mat, rx = 0, ry = 0, rz = 0, seg = 14, parent = group) => add(parent, new THREE.CylinderGeometry(r0, r1, h, seg), mat, x, y, z, rx, ry, rz);
  // 物理の 4 輪の見た目（位置は毎フレーム syncVisual が決める）
  const wheels = (R, W, hub = M.steel) => {
    const tg = new THREE.CylinderGeometry(R, R, W, 18).rotateZ(Math.PI / 2), hg = new THREE.CylinderGeometry(R * 0.55, R * 0.55, W + 0.02, 10).rotateZ(Math.PI / 2);
    const L = [];
    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Group(), spin = new THREE.Group();
      const t = new THREE.Mesh(tg, M.rubber); t.castShadow = true; spin.add(t);
      spin.add(new THREE.Mesh(hg, hub));
      pivot.add(spin); group.add(pivot); L.push({ pivot, spin });
    }
    return L;
  };
  const lights = (W, yH, zF, yT, zR) => {
    for (const s of [1, -1]) {
      box(0.22, 0.14, 0.06, s * (W / 2 - 0.22), yH, zF, M.headMat);
      box(0.2, 0.12, 0.05, s * (W / 2 - 0.22), yT, zR, M.tailMat);
    }
  };
  const done = (zF, zR, wh, extra = {}) => Object.assign({ group, paint: M.paint, headMat: M.headMat, tailMat: M.tailMat, revMat: M.revMat, shape: { zF, zR }, deform: [], detail: [], wheels: wh }, extra);
  return { M, group, add, box, cyl, wheels, lights, done };
}

// ---------------------------------------------------------------- 2026-12-19 追加（チートの乗り物）
// フォーミュラカー: 細い車体・前後の翼・むき出しのタイヤ・ドライバーの頭を守る輪
function f1Model(color) {
  const K = kit(color), { M, box, cyl } = K;
  box(0.55, 0.32, 3.6, 0, 0.32, 0.4, M.paint);                      // 胴
  box(0.4, 0.22, 1.2, 0, 0.3, 2.65, M.paint, 0.08);                  // ノーズ
  box(1.9, 0.05, 0.5, 0, 0.14, 2.95, M.paint);                       // 前の翼
  for (const s of [1, -1]) box(0.05, 0.22, 0.55, s * 0.95, 0.22, 2.95, M.dark);
  for (const s of [1, -1]) box(0.55, 0.38, 1.7, s * 0.55, 0.36, -0.2, M.paint); // サイドポッド
  box(0.5, 0.5, 1.3, 0, 0.62, -0.95, M.paint);                       // エンジンカバー
  box(1.1, 0.06, 0.45, 0, 0.98, -1.95, M.paint);                     // 後ろの翼
  for (const s of [1, -1]) box(0.05, 0.55, 0.6, s * 0.56, 0.78, -1.95, M.dark);
  box(0.36, 0.12, 0.5, 0, 0.55, 0.65, M.dark);                       // 操縦席のふち
  cyl(0.14, 0.14, 0.26, 0, 0.66, 0.42, M.white);                     // ヘルメット
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.03, 6, 16, Math.PI), M.dark); halo.position.set(0, 0.68, 0.5); halo.rotation.x = -Math.PI / 2; K.group.add(halo);
  const st = cyl(0.1, 0.1, 0.03, 0, 0.6, 0.85, M.dark, -1.2);
  K.lights(0.5, 0.3, 3.2, 0.6, -2.2);
  return K.done(3.2, -2.2, K.wheels(0.33, 0.36), { steerWheel: st });
}
// こたつ: 四角いふとん・天板・みかん
function kotatsuModel(color) {
  const K = kit(color), { M, box, add } = K;
  const futon = new THREE.MeshStandardMaterial({ color, roughness: 0.95 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.55 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xff8a12, roughness: 0.6 });
  box(1.7, 0.42, 1.7, 0, 0.52, 0, futon);                            // ふとん
  for (const s of [1, -1]) { box(0.08, 0.36, 1.85, s * 0.9, 0.42, 0, futon, 0, 0, s * 0.25); box(1.85, 0.36, 0.08, 0, 0.42, s * 0.9, futon, s * -0.25); }
  box(1.5, 0.06, 1.5, 0, 0.76, 0, wood);                             // 天板
  box(0.5, 0.06, 0.5, 0.35, 0.8, -0.3, M.white);                     // かご
  for (let i = 0; i < 4; i++) add(K.group, new THREE.SphereGeometry(0.07, 10, 8), orange, 0.27 + (i % 2) * 0.16, 0.88, -0.38 + Math.floor(i / 2) * 0.16);
  box(0.9, 0.12, 0.6, 0, 0.32, -0.95, futon);                        // 座ぶとん
  K.lights(1.4, 0.45, 0.88, 0.45, -0.88);
  return K.done(0.9, -0.9, K.wheels(0.17, 0.12));
}
// 屋台: 木の車・のれん・赤ちょうちん・湯気の鍋
function yataiModel(color) {
  const K = kit(color), { M, box, cyl, add } = K;
  const wood = new THREE.MeshStandardMaterial({ color: 0x9a6a3c, roughness: 0.7 });
  const noren = new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xd0301c, emissive: 0xff5a2a, emissiveIntensity: 1.4 });
  box(1.5, 0.9, 2.4, 0, 0.85, 0, wood);                              // 台
  box(1.6, 0.06, 2.5, 0, 1.33, 0, wood);                             // 台の上
  for (const s of [1, -1]) for (const z of [1.1, -1.1]) box(0.08, 1.2, 0.08, s * 0.72, 1.95, z, wood); // 柱
  box(1.9, 0.08, 2.8, 0, 2.58, 0, wood, 0, 0, 0.12);                 // 屋根
  for (let i = 0; i < 4; i++) box(0.02, 0.42, 0.55, 0.78, 2.3, -0.84 + i * 0.56, noren); // のれん
  add(K.group, new THREE.SphereGeometry(0.17, 12, 10), lamp, 0.85, 2.05, 1.25);
  cyl(0.28, 0.25, 0.3, -0.3, 1.5, 0.4, M.steel);                     // 鍋
  cyl(0.24, 0.24, 0.02, -0.3, 1.66, 0.4, M.white);
  for (const s of [1, -1]) box(0.08, 0.08, 0.9, s * 0.4, 0.6, 1.6, wood); // 引き手
  K.lights(1.3, 0.6, 1.21, 0.6, -1.21);
  return K.done(1.2, -1.2, K.wheels(0.36, 0.12, M.dark));
}
// 乗用の芝刈り機: 小さい車体・ボンネット・座席・刈り刃のカバー
function mowerModel(color) {
  const K = kit(color), { M, box, cyl } = K;
  box(0.95, 0.35, 1.0, 0, 0.62, 0.45, M.paint);                      // ボンネット
  box(0.9, 0.12, 1.8, 0, 0.38, 0, M.paint);                          // 床
  box(1.25, 0.12, 0.9, 0, 0.2, 0.15, M.dark);                        // 刃のカバー
  box(0.5, 0.12, 0.45, 0, 0.6, -0.4, M.dark);                        // 座席
  box(0.5, 0.45, 0.08, 0, 0.82, -0.65, M.dark, 0.2);                 // 背もたれ
  const st = cyl(0.16, 0.16, 0.03, 0, 0.98, 0.05, M.dark, -0.9);
  cyl(0.025, 0.025, 0.45, 0, 0.82, 0.12, M.steel, -0.6);
  box(0.6, 0.3, 0.4, 0, 0.55, -0.92, M.paint);                       // 後ろのかご
  K.lights(0.7, 0.68, 0.96, 0.55, -1.12);
  return K.done(0.96, -1.12, K.wheels(0.22, 0.2), { steerWheel: st });
}
// バギー: パイプのロールケージ・むき出しのエンジン・太いタイヤ
function buggyModel(color) {
  const K = kit(color), { M, box, cyl } = K;
  const bar = (ax, ay, az, bx, by, bz) => { const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz), L = a.distanceTo(b); const m = cyl(0.045, 0.045, L, 0, 0, 0, M.paint); m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize()); };
  box(1.3, 0.1, 2.6, 0, 0.5, 0, M.dark);                             // 床
  box(1.1, 0.3, 0.8, 0, 0.62, 1.25, M.paint, -0.2);                  // 前
  for (const s of [1, -1]) { bar(s * 0.65, 0.55, 0.9, s * 0.55, 1.65, 0.25); bar(s * 0.65, 0.55, -0.9, s * 0.55, 1.65, -0.45); bar(s * 0.55, 1.65, 0.25, s * 0.55, 1.65, -0.45); bar(s * 0.65, 0.55, 1.4, s * 0.65, 0.55, -1.2); }
  bar(0.55, 1.65, 0.25, -0.55, 1.65, 0.25); bar(0.55, 1.65, -0.45, -0.55, 1.65, -0.45);
  for (const s of [1, -1]) { box(0.45, 0.1, 0.45, s * 0.3, 0.6, -0.05, M.dark); box(0.45, 0.55, 0.08, s * 0.3, 0.85, -0.3, M.dark, 0.15); }
  box(0.7, 0.45, 0.6, 0, 0.8, -0.95, M.steel);                       // エンジン
  cyl(0.06, 0.06, 0.5, 0.3, 0.9, -1.3, M.dark, Math.PI / 2);
  const st = cyl(0.15, 0.15, 0.03, 0.3, 1.0, 0.45, M.dark, -1.0);
  K.lights(1.0, 0.75, 1.62, 0.6, -1.3);
  return K.done(1.62, -1.3, K.wheels(0.38, 0.32), { steerWheel: st });
}

// ゴーカート
function kartModel(color) {
  const K = kit(color), { M, box, cyl } = K;
  box(1.0, 0.06, 1.85, 0, 0.1, 0, M.dark);                         // 床
  box(1.2, 0.18, 0.35, 0, 0.18, 0.95, M.paint);                    // 前のバンパー
  box(0.8, 0.22, 0.45, 0, 0.28, 0.62, M.paint, -0.35);             // ノーズ
  box(1.3, 0.16, 0.25, 0, 0.2, -0.98, M.paint);                    // 後ろのバンパー
  box(0.5, 0.1, 0.5, 0, 0.25, -0.2, M.dark);                       // 座席
  box(0.5, 0.45, 0.08, 0, 0.47, -0.45, M.dark, 0.25);              // 背もたれ
  box(0.36, 0.32, 0.42, 0, 0.35, -0.75, M.steel);                  // エンジン
  cyl(0.05, 0.05, 0.4, -0.2, 0.42, -0.95, M.dark, Math.PI / 2);    // マフラー
  const st = cyl(0.17, 0.17, 0.04, 0, 0.55, 0.28, M.dark, -1.0);   // ハンドル
  for (const s of [1, -1]) box(0.08, 0.14, 0.9, s * 0.62, 0.2, 0, M.paint); // 横のポッド
  K.lights(0.9, 0.32, 1.1, 0.24, -1.11);
  return K.done(1.12, -1.12, K.wheels(0.14, 0.18), { steerWheel: st });
}

// お風呂カー: 白いバスタブに車輪。蛇口・シャワー・あわ
function tubModel(color) {
  const K = kit(color), { M, box, cyl, add } = K;
  const tub = new THREE.MeshStandardMaterial({ color: 0xfbfbf8, roughness: 0.18, metalness: 0.05 });
  const water = new THREE.MeshStandardMaterial({ color: 0x7fc8f0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.8 });
  box(1.2, 0.08, 2.3, 0, 0.32, 0, tub);                             // 底
  for (const s of [1, -1]) box(0.1, 0.55, 2.3, s * 0.6, 0.62, 0, tub);
  for (const s of [1, -1]) box(1.3, 0.55, 0.1, 0, 0.62, s * 1.15, tub);
  for (const s of [1, -1]) box(1.34, 0.08, 0.16, 0, 0.92, s * 1.15, tub); // ふち
  for (const s of [1, -1]) box(0.16, 0.08, 2.4, s * 0.62, 0.92, 0, tub);
  box(1.1, 0.04, 2.15, 0, 0.72, 0, water);                          // お湯
  for (let i = 0; i < 9; i++) add(K.group, new THREE.SphereGeometry(0.12 + (i % 3) * 0.05, 10, 8), M.white, (i % 3 - 1) * 0.3, 0.76, -0.6 + Math.floor(i / 3) * 0.35);
  cyl(0.04, 0.04, 0.45, 0, 1.1, -1.1, M.steel);                     // 蛇口
  cyl(0.04, 0.04, 0.3, 0, 1.3, -0.98, M.steel, Math.PI / 2);
  cyl(0.12, 0.08, 0.06, 0, 1.28, -0.82, M.steel, Math.PI / 2);      // シャワー
  const duck = new THREE.MeshStandardMaterial({ color: 0xffd21e, roughness: 0.5 });
  add(K.group, new THREE.SphereGeometry(0.13, 10, 8), duck, 0.35, 0.82, 0.5); add(K.group, new THREE.SphereGeometry(0.08, 10, 8), duck, 0.35, 0.98, 0.58);
  for (const s of [1, -1]) for (const z of [0.85, -0.85]) cyl(0.05, 0.03, 0.18, s * 0.5, 0.2, z, M.steel); // 猫足
  K.lights(1.0, 0.6, 1.21, 0.6, -1.21);
  void color;
  return K.done(1.25, -1.25, K.wheels(0.22, 0.16));
}

// ソファカー: 3 人がけのソファ・クッション・ひじかけ
function sofaModel(color) {
  const K = kit(color), { M, box } = K;
  const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.95 });
  box(1.95, 0.3, 1.0, 0, 0.42, 0, cloth);                            // 座面の台
  for (const x of [-0.6, 0, 0.6]) box(0.58, 0.16, 0.85, x, 0.64, 0.05, cloth); // クッション
  box(1.95, 0.75, 0.25, 0, 0.82, -0.45, cloth, -0.12);               // 背もたれ
  for (const s of [1, -1]) box(0.22, 0.45, 1.0, s * 0.95, 0.7, 0, cloth); // ひじかけ
  for (const s of [1, -1]) for (const z of [0.4, -0.4]) box(0.08, 0.2, 0.08, s * 0.85, 0.18, z, M.dark);
  box(0.4, 0.06, 0.4, 0.75, 0.74, 0.1, M.white, 0, 0.3);             // 雑誌
  K.lights(1.6, 0.4, 0.52, 0.4, -0.58);
  return K.done(0.6, -0.6, K.wheels(0.2, 0.14));
}

// バス: 箱型の車体・窓の帯・扉・行先表示
function busModel(color) {
  const K = kit(color), { M, box } = K;
  const L = 11, W = 2.5;
  box(W, 2.6, L, 0, 1.75, 0, M.paint);
  box(W + 0.02, 0.95, L * 0.82, 0, 2.35, -0.6, M.glass);             // 横の窓
  box(W * 0.9, 1.2, 0.04, 0, 2.2, L / 2 + 0.01, M.glass);            // 前の窓
  box(W * 0.9, 0.8, 0.04, 0, 2.4, -L / 2 - 0.01, M.glass);           // 後ろの窓
  box(W + 0.04, 0.25, L, 0, 0.62, 0, M.dark);                        // すそ
  box(W + 0.03, 0.12, L, 0, 1.55, 0, M.white);                       // 白い帯
  box(0.04, 2.0, 1.0, -W / 2 - 0.01, 1.45, 3.6, M.glass);            // 扉
  box(0.04, 2.0, 1.0, -W / 2 - 0.01, 1.45, -1.0, M.glass);
  const sign = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffa020, emissiveIntensity: 1.4 });
  box(1.6, 0.25, 0.05, 0, 2.9, L / 2 + 0.03, sign);                  // 行先
  box(1.4, 0.12, 2.2, 0, 3.1, -3, M.steel);                          // 屋根の機械
  K.lights(W, 0.9, L / 2 + 0.02, 0.9, -L / 2 - 0.02);
  return K.done(L / 2, -L / 2, K.wheels(0.5, 0.32));
}

// ブルドーザー: 黄色の車体・運転室・前の大きなブレード・キャタピラ風の車輪カバー
function dozerModel(color) {
  const K = kit(color), { M, box } = K;
  box(2.1, 1.1, 4.2, 0, 1.15, -0.2, M.paint);                        // 車体
  box(1.6, 1.4, 1.5, 0, 2.4, -0.9, M.glass);                         // 運転室
  box(1.7, 0.08, 1.6, 0, 3.12, -0.9, M.paint);                       // 屋根
  for (const x of [-0.78, 0.78]) for (const z of [-0.18, -1.62]) box(0.08, 1.4, 0.08, x, 2.4, z, M.dark);
  box(1.2, 0.4, 0.4, 0, 1.85, 1.2, M.dark);                          // エンジンの吸気
  for (const s of [1, -1]) box(0.75, 0.9, 5.0, s * 1.15, 0.55, 0, M.dark); // キャタピラ
  const blade = new THREE.Group(); blade.position.set(0, 0.85, 3.25); K.group.add(blade);
  box(3.4, 1.4, 0.2, 0, 0, 0, M.paint, -0.15, 0, 0, blade);
  box(3.4, 0.1, 0.35, 0, -0.68, 0.1, M.steel, 0, 0, 0, blade);       // 刃
  for (const s of [1, -1]) box(0.16, 0.16, 1.8, s * 0.9, 0.2, -0.9, M.dark, -0.2, 0, 0, blade); // アーム
  K.lights(1.9, 1.5, 1.92, 1.3, -2.32);
  return K.done(3.45, -2.4, K.wheels(0.55, 0.62, M.dark), { blade });
}

// 消防車: 赤い車体・はしご・放水銃（向きは toys.js が回す）
function fireModel(color) {
  const K = kit(color), { M, box, cyl } = K;
  box(2.3, 1.9, 2.0, 0, 1.55, 2.6, M.paint);                         // 運転席
  box(2.32, 0.8, 1.6, 0, 2.05, 2.75, M.glass);
  box(2.3, 2.0, 5.2, 0, 1.6, -1.2, M.paint);                         // 後ろの箱
  box(2.32, 0.12, 7.4, 0, 1.0, 0.0, M.white);                        // 白い帯
  for (const z of [-0.2, -1.4, -2.6]) box(2.34, 1.0, 1.0, 0, 1.5, z, M.steel); // 棚の扉
  box(0.9, 0.12, 6.2, 0, 2.95, -0.8, M.steel);                       // はしご
  for (let i = 0; i < 12; i++) box(0.9, 0.05, 0.05, 0, 3.02, 2.0 - i * 0.5, M.white);
  const red = new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff1010, emissiveIntensity: 0 });
  box(1.4, 0.15, 0.3, 0, 2.58, 3.0, red);                            // 赤いランプ
  const gun = new THREE.Group(); gun.position.set(0, 2.75, 1.4); K.group.add(gun);
  cyl(0.22, 0.22, 0.25, 0, 0.1, 0, M.steel, 0, 0, 0, 12, gun);
  const nz = new THREE.Group(); nz.position.set(0, 0.25, 0); gun.add(nz);
  cyl(0.07, 0.11, 1.3, 0, 0, 0.6, M.steel, Math.PI / 2, 0, 0, 10, nz);
  K.lights(2.1, 1.0, 3.61, 1.0, -3.81);
  return K.done(3.62, -3.82, K.wheels(0.5, 0.32), { gun, nozzle: nz, beacon: red });
}

// ロケットカー: ふつうのスポーツカーの後ろに噴射口と炎
function rocketModel(color) {
  const model = buildCarModel(this, color, { darkRims: true });
  const g = this.geo;
  const steel = new THREE.MeshStandardMaterial({ color: 0x55585e, roughness: 0.3, metalness: 0.9 });
  const fl = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.3, 0.3), toneMapped: false, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const jet = new THREE.Group(); jet.position.set(0, 0.68, -g.L / 2 + 0.1); model.group.add(jet);
  const n = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.6, 14).rotateX(Math.PI / 2), steel); n.position.z = 0.05; n.castShadow = true; jet.add(n);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.24, 2.2, 12).rotateX(-Math.PI / 2).translate(0, 0, -1.3), fl); flame.scale.setScalar(0.01); jet.add(flame);
  if (!(g.gone >> 14 & 1)) for (const s of [1, -1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.7), steel); f.position.set(s * 0.55, 1.15, -g.L / 2 + 0.45); f.castShadow = true; model.group.add(f); }
  model.flame = flame;
  return model;
}

// ロケットカーの上位版: 噴射口の数・炎の色・翼。o.n 本の噴射口、o.col は炎の色（HDR）、o.wing は大きな翼、o.pods はミサイルの筒
function rocketPlus(o) {
  return function (color) {
    const model = buildCarModel(this, color, { darkRims: true });
    const g = this.geo, grp = model.group;
    const steel = new THREE.MeshStandardMaterial({ color: 0x3e4148, roughness: 0.25, metalness: 0.95 });
    const trim = new THREE.MeshStandardMaterial({ color: o.trim, roughness: 0.35, metalness: 0.6, emissive: o.trim, emissiveIntensity: 0.35 });
    const fl = new THREE.MeshBasicMaterial({ color: new THREE.Color(...o.col), toneMapped: false, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const core = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 4, 4), toneMapped: false, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    model.flames = [];
    const q = [-0.66, -0.22, 0.22, 0.66];
    const xs = o.n === 1 ? [0] : o.n === 2 ? [-0.42, 0.42] : o.n === 3 ? [-0.55, 0, 0.55] : o.n === 8 ? q.concat(q) : q;
    xs.forEach((x, i) => {
      const y = o.n === 8 ? (i < 4 ? 0.6 : 1.08) : o.n === 3 && i === 1 ? 0.95 : o.n === 4 ? (i === 1 || i === 2 ? 0.98 : 0.68) : 0.7;
      const jet = new THREE.Group(); jet.position.set(x, y, -g.L / 2 + 0.1); grp.add(jet);
      const n = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.7, 16).rotateX(Math.PI / 2), steel); n.position.z = 0.05; n.castShadow = true; jet.add(n);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.035, 8, 20), trim); ring.position.z = -0.28; jet.add(ring);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.23, o.len, 14).rotateX(-Math.PI / 2).translate(0, 0, -o.len / 2 - 0.2), fl);
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.11, o.len * 0.55, 10).rotateX(-Math.PI / 2).translate(0, 0, -o.len * 0.275 - 0.2), core); flame.add(c2);
      flame.scale.setScalar(0.01); jet.add(flame); model.flames.push(flame);
    });
    // 後ろの翼（大きな板＋左右の縦板）
    const wingW = o.wing ? g.W + 1.8 : g.W * 0.95;
    const wing = new THREE.Mesh(new THREE.BoxGeometry(wingW, 0.06, o.wing ? 1.1 : 0.55), trim); wing.position.set(0, g.roofH * 0.95 + 0.15, -g.L / 2 + 0.55); wing.castShadow = true; const fin = !(g.gone >> 14 & 1); if (fin) grp.add(wing);
    if (fin) for (const s of [1, -1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, o.wing ? 1.1 : 0.6), steel); f.position.set(s * wingW * 0.48, g.roofH * 0.95 - 0.1, -g.L / 2 + 0.55); f.castShadow = true; grp.add(f); }
    if (o.wing) {
      // 横の翼（飛ぶ）
      for (const s of [1, -1]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.07, 1.6).translate(s * 0.75, 0, 0), trim); w.position.set(s * g.W / 2, 0.75, -0.4); w.rotation.z = s * 0.08; w.castShadow = true; grp.add(w);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: s > 0 ? 0xff3030 : 0x30ff60, toneMapped: false })); tip.position.set(s * (g.W / 2 + 1.5), 0.78 + 0.12, -0.4); grp.add(tip);
      }
    }
    if (o.pods) {
      // ミサイルの筒（屋根の左右）
      for (const s of [1, -1]) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.5, 12).rotateX(Math.PI / 2), steel); p.position.set(s * 0.62, g.roofH + 0.12, 0.1); p.castShadow = true; grp.add(p);
        const tipM = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.35, 12).rotateX(Math.PI / 2), trim); tipM.position.set(s * 0.62, g.roofH + 0.12, 0.98); grp.add(tipM);
      }
    }
    if (o.halo) {
      // 屋根の上の光の輪（ゆっくり回る）
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.05, 8, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.1, 0.8), toneMapped: false }));
      halo.rotation.x = Math.PI / 2; halo.position.set(0, g.roofH + 0.55, -0.2); grp.add(halo); model.halo = halo;
      if (o.halo === 2) { const h2 = halo.clone(); h2.scale.setScalar(1.4); h2.rotation.x = Math.PI / 2 + 0.5; halo.add(h2); h2.position.set(0, 0, 0); h2.rotation.set(0.6, 0, 0); }
    }
    model.flameMat = fl;
    model.flame = model.flames[0];
    return model;
  };
}

// ---------------------------------------------------------------- 車種
export function funCars(CARS) {
  const F = {};
  F.kart = {
    name: 'ゴーカート', desc: '単気筒 15ps・190kg', fun: true,
    geo: { L: 2.2, W: 1.35, wb: 1.2, ovF: 0.45, wheelR: 0.14, wheelW: 0.18, track: 1.15, clear: 0.06,
      yNose: 0.3, yCowl: 0.45, yBelt: 0.4, yDeck: 0.4, yTail: 0.4, roofH: 0.75,
      zA: 0.2, zB: -0.1, zC: -0.5, zD: -0.6, noseW: 1, tailW: 1, rf: 0, rr: 0, tumble: 0.6 },
    mass: 190, cgH: 0.24, frontW: 0.42, k: [6500, 7500], c: [520, 580], rest: 0.14, arb: [2500, 2500],
    mu: 1.25, torque: T([[1500, 18], [5000, 26], [9000, 24], [11500, 20]]),
    idle: 1700, redline: 11500, gears: [2.4, 1.7, 1.3, 1.05], final: 4.2, drive: 0, ieng: 0.02,
    brake: [600, 600], hand: 500, cda: 0.35, cl: 0.3, steer: 0.7, roll: 0.4, cyl: 1, tone: 1.6, buildModel: kartModel,
  };
  F.furo = {
    name: 'お風呂カー', desc: '猫足のバスタブ・あわつき', fun: true,
    geo: { L: 2.5, W: 1.35, wb: 1.6, ovF: 0.45, wheelR: 0.22, wheelW: 0.16, track: 1.25, clear: 0.15,
      yNose: 0.9, yCowl: 0.9, yBelt: 0.95, yDeck: 0.95, yTail: 0.95, roofH: 1.25,
      zA: 0.3, zB: 0.1, zC: -0.5, zD: -0.7, noseW: 1, tailW: 1, rf: 0, rr: 0, tumble: 0.7 },
    mass: 420, cgH: 0.42, frontW: 0.5, k: [16000, 16000], c: [1300, 1300], rest: 0.14, arb: [5000, 5000],
    mu: 0.95, torque: T([[800, 60], [3000, 95], [5000, 80], [5600, 70]]),
    idle: 800, redline: 5600, gears: [3.5, 2.2, 1.5, 1.1], final: 4.0, drive: 0, ieng: 0.05,
    brake: [1300, 900], hand: 900, cda: 0.7, cl: 0, steer: 0.62, roll: 0.8, cyl: 2, tone: 1.2, buildModel: tubModel,
  };
  F.sofa = {
    name: 'ソファカー', desc: '3 人がけ・リビングごと', fun: true,
    geo: { L: 1.25, W: 2.1, wb: 0.9, ovF: 0.17, wheelR: 0.2, wheelW: 0.14, track: 1.7, clear: 0.12,
      yNose: 0.6, yCowl: 0.7, yBelt: 0.7, yDeck: 0.7, yTail: 0.7, roofH: 1.15,
      zA: -0.2, zB: -0.3, zC: -0.5, zD: -0.6, noseW: 1, tailW: 1, rf: 0, rr: 0, tumble: 0.9 },
    mass: 320, cgH: 0.45, frontW: 0.5, k: [13000, 13000], c: [1100, 1100], rest: 0.12, arb: [5000, 5000],
    mu: 0.9, torque: T([[800, 45], [3000, 70], [5000, 60]]),
    idle: 800, redline: 5200, gears: [3.4, 2.1, 1.45, 1.1], final: 4.2, drive: 0, ieng: 0.05,
    brake: [1000, 800], hand: 800, cda: 0.9, cl: 0, steer: 0.6, roll: 0.8, cyl: 2, tone: 1.1, buildModel: sofaModel,
  };
  F.bus = {
    name: '路線バス', desc: 'ディーゼル 12t・定員 70 人', fun: true, armor: 0.6,
    geo: { L: 11, W: 2.5, wb: 6.2, ovF: 2.2, wheelR: 0.5, wheelW: 0.32, track: 2.1, clear: 0.32,
      yNose: 1.2, yCowl: 1.3, yBelt: 1.5, yDeck: 1.5, yTail: 1.5, roofH: 3.05,
      zA: 5.3, zB: 5.2, zC: -5.3, zD: -5.4, noseW: 1, tailW: 1, rf: 0, rr: 0, tumble: 1 },
    mass: 12000, cgH: 1.15, frontW: 0.4, k: [230000, 300000], c: [14000, 17000], rest: 0.3, arb: [90000, 80000],
    mu: 0.9, torque: T([[700, 1100], [1400, 1650], [2000, 1600], [2500, 1300], [2800, 1100]]),
    idle: 650, redline: 2800, gears: [6.4, 4.2, 2.8, 1.9, 1.35, 1.0], final: 4.6, drive: 0, ieng: 1.0,
    brake: [18000, 18000], hand: 13000, cda: 6, cl: 0, steer: 0.55, roll: 0.75, cyl: 6, tone: 0.45, diesel: true, buildModel: busModel,
  };
  F.dozer = {
    name: 'ブルドーザー', desc: 'ディーゼル 18t・ブレードで押す', fun: true, armor: 0.3,
    geo: { L: 5.2, W: 3.0, wb: 2.6, ovF: 1.3, wheelR: 0.55, wheelW: 0.62, track: 2.3, clear: 0.35,
      yNose: 1.6, yCowl: 1.7, yBelt: 1.7, yDeck: 1.7, yTail: 1.7, roofH: 3.1,
      zA: 0.0, zB: -0.2, zC: -1.6, zD: -1.7, noseW: 1, tailW: 1, rf: 0, rr: 0, tumble: 0.62, wheelI: 6 },
    mass: 18000, cgH: 1.0, frontW: 0.5, k: [450000, 450000], c: [32000, 32000], rest: 0.22, arb: [200000, 200000],
    mu: 1.2, torque: T([[600, 1500], [1400, 2100], [2000, 2000], [2600, 1600]]),
    idle: 620, redline: 2600, gears: [6.0, 4.0, 2.6], final: 3.6, drive: 2, frontSplit: 0.5, ieng: 2.0,
    brake: [36000, 36000], hand: 26000, cda: 6, cl: 0, steer: 0.5, roll: 0.5, cyl: 6, tone: 0.34, diesel: true, buildModel: dozerModel,
  };
  F.shoubou = {
    ...CARS.truck, name: '消防車', desc: 'ディーゼル・放水銃つき（攻撃で放水）', fun: true, fire: 'water', armor: 0.6,
    geo: { ...CARS.truck.geo, L: 7.6, wb: 4.4, boxZ: 1.6, boxH: 2.6, roofH: 2.5 }, mass: 9000, buildModel: fireModel,
    torque: scaleT(CARS.truck.torque, 1.4),
  };
  F.limo = {
    ...CARS.sedan, name: 'リムジン', desc: 'V8 400ps・全長 7.3m', fun: true,
    geo: { ...CARS.sedan.geo, L: 7.3, wb: 5.1, zA: 2.0, zB: 1.3, zC: -2.6, zD: -3.2 },
    mass: 2700, k: [60000, 62000], c: [4200, 4400], arb: [26000, 16000], torque: scaleT(CARS.sedan.torque, 2.1), drive: 0, cda: 0.85,
  };
  F.monster = {
    ...CARS.pickup, name: 'モンスタートラック', desc: 'V8 900ps・タイヤ直径 1.7m', fun: true, armor: 0.5,
    geo: { ...CARS.pickup.geo, W: 2.5, wheelR: 0.85, wheelW: 0.62, track: 2.35, clear: 1.0, wheelI: 3,
      yNose: 1.85, yCowl: 2.05, yBelt: 2.07, yDeck: 2.07, yTail: 2.05, roofH: 2.7 },
    mass: 3600, cgH: 1.4, k: [75000, 80000], c: [6500, 7000], rest: 0.45, arb: [30000, 24000], mu: 1.05, roll: 0.42,
    torque: scaleT(CARS.pickup.torque, 2.2), drive: 2, frontSplit: 0.45, gears: [3.6, 2.3, 1.6, 1.2, 0.95], final: 3.2,
  };
  F.rocket = {
    ...CARS.coupe, name: 'ロケットカー', desc: 'V8＋ロケット・アクセルで噴射', fun: true, rocket: true,
    torque: scaleT(CARS.coupe.torque, 1.6), roll: 0.45, cgH: 0.42, redline: 9000, gears: [3.0, 2.1, 1.6, 1.28, 1.02, 0.82, 0.66], final: 3.3, cda: 0.5, cl: 1.6, buildModel: rocketModel,
  };
  // ロケットカーの上位版。rocketT: 噴射の加速（m/s²）、rocketV: 噴射が効かなくなる速さ（m/s）、rocket: 段階
  F.rocket.rocketT = 11;
  F.rocket2 = {
    ...F.rocket, name: 'ツインロケットカー', desc: 'V12＋ロケット 2 本・空中で向きを変えられる', rocket: 2, rocketT: 22, rocketV: 185, vMax: 180, armor: 0.45,
    torque: scaleT(CARS.coupe.torque, 2.4), mu: 1.35, cl: 2.6, cda: 0.48, drive: 2, frontSplit: 0.35, brake: [5600, 3900], redline: 9200,
    buildModel: rocketPlus({ n: 2, col: [0.5, 1.6, 4], trim: 0x1f6fff, len: 3.2 }),
  };
  F.rocket3 = {
    ...F.rocket, name: 'ギャラクシーロケット', desc: 'ロケット 3 本・翼で空を飛ぶ・ミサイルつき', rocket: 3, rocketT: 42, rocketV: 255, vMax: 250, armor: 0.15, fire: 'missile',
    mass: 1500, torque: scaleT(CARS.coupe.torque, 3.4), mu: 1.5, cl: 3.2, cda: 0.45, drive: 2, frontSplit: 0.4, brake: [6500, 4600], redline: 9800,
    buildModel: rocketPlus({ n: 3, col: [3, 0.6, 4], trim: 0x9b3bff, len: 4.4, wing: true, pods: true }),
  };
  F.rocket4 = {
    ...F.rocket, name: 'ノヴァ・インフィニティ', desc: 'ロケット 4 本・その場で浮く・追いかけるミサイル・ぶつかった物を吹き飛ばす', rocket: 4, rocketT: 84, rocketV: 340, vMax: 335, armor: 0.02, fire: 'homing',
    mass: 1700, torque: scaleT(CARS.coupe.torque, 4.6), mu: 1.65, cl: 3.6, cda: 0.42, drive: 2, frontSplit: 0.42, brake: [8000, 5600], redline: 10500,
    buildModel: rocketPlus({ n: 4, col: [4, 3.2, 1.2], trim: 0xf2b630, len: 5.2, wing: true, pods: true, halo: true }),
  };
  // ノヴァ・インフィニティの 8 倍（加速・速さの上限・硬さ・上昇・体当たり・ミサイル）
  F.rocket5 = {
    ...F.rocket4, name: 'オメガ・ノヴァ', desc: 'ノヴァ・インフィニティの 8 倍・ロケット 8 本・マッハ 8', rocket: 5, rocketT: 84 * 8, rocketV: 4000, vMax: 335 * 8, armor: 0.02 / 8, fire: 'omega',
    mass: 1700, cda: 0.08, brake: [16000, 11000],
    buildModel: rocketPlus({ n: 8, col: [4, 1.2, 3.2], trim: 0x111116, len: 7, wing: true, pods: true, halo: 2 }),
  };
  F.hyper = {
    ...CARS.coupe, name: 'ハイパーカー', desc: 'W16 1500ps・4WD', fun: true,
    geo: { ...CARS.coupe.geo, roofH: 1.14, yBelt: 0.92, yCowl: 0.88, yNose: 0.5, clear: 0.1 },
    torque: scaleT(CARS.coupe.torque, 3), roll: 0.4, cgH: 0.42, mu: 1.4, cl: 2.4, cda: 0.55, drive: 2, frontSplit: 0.35,
    gears: [3.1, 2.2, 1.65, 1.3, 1.05, 0.86, 0.72], final: 3.5, redline: 8300, brake: [5200, 3600],
  };
  F.efuwan = {
    name: 'フォーミュラカー', desc: 'V6 ハイブリッド 1000ps・740kg', fun: true,
    geo: { L: 5.4, W: 2.0, wb: 3.6, ovF: 1.1, wheelR: 0.33, wheelW: 0.36, track: 1.6, clear: 0.05,
      yNose: 0.35, yCowl: 0.6, yBelt: 0.6, yDeck: 0.6, yTail: 0.9, roofH: 1.0,
      zA: 1.0, zB: 0.5, zC: -0.8, zD: -1.6, noseW: 0.6, tailW: 0.8, rf: 0, rr: 0, tumble: 0.5 },
    mass: 740, cgH: 0.28, frontW: 0.45, k: [70000, 80000], c: [4500, 5000], rest: 0.06, arb: [30000, 26000],
    mu: 1.8, torque: T([[3000, 300], [8000, 520], [11000, 560], [13000, 500], [15000, 440]]),
    idle: 3500, redline: 15000, gears: [3.2, 2.5, 2.05, 1.72, 1.48, 1.29, 1.14, 1.02], final: 3.0, drive: 0, ieng: 0.06,
    brake: [5200, 4200], hand: 2000, cda: 0.75, cl: 4.5, steer: 0.48, roll: 0.25, cyl: 6, tone: 1.8, buildModel: f1Model,
  };
  F.kotatsu = {
    ...F.sofa, name: 'こたつカー', desc: 'あったか・みかんつき', geo: { ...F.sofa.geo, L: 1.85, W: 1.85, wb: 1.3, ovF: 0.27, track: 1.5, wheelR: 0.17, roofH: 0.95 },
    mass: 260, buildModel: kotatsuModel,
  };
  F.yatai = {
    ...F.furo, name: '屋台カー', desc: 'ラーメンの屋台・赤ちょうちん', geo: { ...F.furo.geo, L: 2.6, W: 1.6, wb: 1.8, ovF: 0.4, track: 1.35, wheelR: 0.36, clear: 0.2, roofH: 2.7, yDeck: 1.35, yBelt: 1.35 },
    mass: 380, buildModel: yataiModel,
  };
  F.shibakari = {
    ...F.kart, name: '乗用芝刈り機', desc: '単気筒 20ps・刈り刃つき', geo: { ...F.kart.geo, L: 2.2, W: 1.3, wb: 1.4, ovF: 0.4, wheelR: 0.22, wheelW: 0.2, track: 1.05, clear: 0.12, roofH: 1.1 },
    mass: 260, torque: T([[1200, 30], [3000, 42], [3600, 38]]), redline: 3600, gears: [4.5, 3.0], final: 4.5, tone: 1.3, buildModel: mowerModel,
  };
  F.keitora = {
    ...CARS.pickup, name: '軽トラ', desc: '660cc 64ps・荷台つき', fun: true,
    geo: { ...CARS.pickup.geo, L: 3.4, W: 1.48, wb: 1.9, ovF: 0.6, wheelR: 0.29, wheelW: 0.17, track: 1.3, clear: 0.2, roofH: 1.78, yNose: 0.95, yCowl: 1.1, yBelt: 1.1, yDeck: 0.95, yTail: 0.95, zA: 1.3, zB: 1.15, zC: 0.25, zD: 0.15, noseW: 0.98, rf: 0.1 },
    mass: 760, cgH: 0.6, k: [24000, 26000], c: [1800, 2000], arb: [8000, 5000], torque: T([[1500, 70], [3500, 95], [5500, 85], [6500, 70]]),
    idle: 900, redline: 6500, gears: [3.9, 2.4, 1.6, 1.15, 0.9], final: 5.1, cda: 0.75, cyl: 3, tone: 1.3,
  };
  F.bagii = {
    ...CARS.pickup, name: 'バギー', desc: '4WD 200ps・ロールケージ', fun: true,
    geo: { L: 3.3, W: 1.85, wb: 2.2, ovF: 0.55, wheelR: 0.38, wheelW: 0.32, track: 1.55, clear: 0.42,
      yNose: 0.8, yCowl: 1.0, yBelt: 1.0, yDeck: 1.0, yTail: 1.0, roofH: 1.75,
      zA: 0.6, zB: 0.3, zC: -0.5, zD: -0.8, noseW: 1, tailW: 1, rf: 0, rr: 0, tumble: 0.7 },
    mass: 680, cgH: 0.55, k: [30000, 32000], c: [2600, 2800], rest: 0.35, arb: [6000, 5000], mu: 1.15,
    torque: T([[1500, 160], [4000, 230], [6500, 210], [7500, 180]]), idle: 1100, redline: 7500, gears: [3.4, 2.3, 1.7, 1.3, 1.05], final: 4.0,
    drive: 2, frontSplit: 0.45, brake: [2600, 2000], hand: 1800, cda: 0.7, roll: 0.5, cyl: 4, tone: 1.25, buildModel: buggyModel,
  };
  Object.assign(CARS, F);
}
