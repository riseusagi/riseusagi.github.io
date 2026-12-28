// 空港と旅客機（空の旅）。島の陸の上に空港が 5 つ（土地は airfield.js: 地形を平らにし、道・建物・木・水をどけてある）。
// 旅客機は時計（ラジオと同じ。オンラインはホストに合わせた時計）で決まる時刻表どおりに島をひと回りするので、
// だれの画面でも同じ所を飛ぶ（メッセージはいらない）。乗っている人だけ m.ar（機体の番号と機内の位置）を送る。
// 乗り方: ターミナル前のゲートに止まっている旅客機の階段を上がってドアへ。中を歩いて座れる。飛んでいる間はドアから飛び降りられる。
// 地上の動き: ゲート → 駐機場 → 平行誘導路 → 滑走路の内陸側の端で向きを変え、海へ向かって離陸。
// 着陸は海の側から内陸へ向かって降り、広い出口から誘導路へ出てゲートへ。
// 見た目: 空港ごとに 1 つのグループ。舗装と芝は重ならない四角に分けた 1 枚の面（ちらつかない）で、線や記号は絵（テクスチャ）に描く。
// 建物は材質ごとに 1 つにまとめ、灯火は InstancedMesh。遠いと描かない。
import * as THREE from 'three';
import { G, heightAt, floorHooks, SEA_Y } from './world.js';
import { makeStatic } from './chunks.js';
import { clamp } from './noise.js';
import { makePerson, randomLook, stepAnim } from './human.js';
import { AIRFIELDS, AF_LH, AF_WH, afLocal, afWorld, airfieldAt, paveAt, PAVE, RW_V, RW_HW, RW_U, TW_V, TW_HW, APRON, TERM, GATE_U, GATE_V, PARK_U } from './airfield.js';

const V = THREE.Vector3;
// 機体（ローカル: +Z 前、+X 左、+Y 上。原点は機体の真下の地面）
const R = 2.1, CY = 3.6, FLOOR = 2.6, DOOR_Z = 11, Z0 = -15, Z1 = 14;
const STAIR_L = 6.0;
const ROWS = []; for (let r = 0; r < 22; r++) ROWS.push(-12.3 + r * 0.92);
const SEAT_X = [1.25, 0.72, -0.72, -1.25];
// 時刻表
const S_GATE = 60, CRU = 900, VC = 330;        // ゲートにいる時間・巡航の高さ（海面からの高さ。航路の下の山は 200m 未満）・巡航の速さ
const RW_END = 890;                             // 滑走路の端の絵（400m）と真ん中の絵の境目

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- 旅客機の見た目
let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    white: new THREE.MeshStandardMaterial({ color: 0xf4f5f2, roughness: 0.35, metalness: 0.15, side: THREE.DoubleSide }),
    belly: new THREE.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide }),
    win: new THREE.MeshStandardMaterial({ color: 0x1a2a3a, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }),
    dark: new THREE.MeshStandardMaterial({ color: 0x25282e, roughness: 0.6, metalness: 0.3 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9aa1aa, roughness: 0.3, metalness: 0.85 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.9 }),
    carpet: new THREE.MeshStandardMaterial({ color: 0x3b4152, roughness: 0.95 }),
    bins: new THREE.MeshStandardMaterial({ color: 0xdfe2e6, roughness: 0.6 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x23366e, roughness: 0.85 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xfff6e0 }),
    red: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.2), toneMapped: false }),
    green: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 3, 0.4), toneMapped: false }),
  };
  return MATS;
}
// 胴体の一部（筒の角度 a0〜a1）。断面は x = R sin θ、y = -R cos θ（θ=0 が下）
function shell(g, mat, a0, a1, z0 = Z0, z1 = Z1) {
  const geo = new THREE.CylinderGeometry(R, R, z1 - z0, 30, 1, true, a0, a1 - a0).rotateX(Math.PI / 2).translate(0, CY, (z0 + z1) / 2);
  const m = new THREE.Mesh(geo, mat); m.castShadow = mat !== MATS.win; m.receiveShadow = true; g.add(m); return m;
}
function box(g, w, h, l, x, y, z, mat, rx = 0, ry = 0, rz = 0, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = shadow; m.receiveShadow = shadow; g.add(m); return m;
}
function cyl(g, r0, r1, h, x, y, z, mat, rx = 0, ry = 0, rz = 0, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m;
}
// 旅客機。o.cabin: 機内（座席・床・照明）を作る。o.tail: 尾翼の色。戻り値は Vehicle の model と同じ形も持つ（チートの操縦用）
export function buildAirliner(tailColor, o = {}) {
  const M = mats(), g = new THREE.Group();
  const tail = new THREE.MeshStandardMaterial({ color: tailColor, roughness: 0.4, metalness: 0.2, side: THREE.DoubleSide });
  // 胴体: 下（灰）・横（白）・帯（尾翼の色）・窓・上（白）
  const wa = Math.acos(0.0714), wb = Math.acos(-0.3095), T = Math.PI * 2;
  shell(g, M.belly, -1.1, 1.1);
  shell(g, M.white, 1.1, 1.36); shell(g, M.white, T - 1.36, T - 1.1);
  shell(g, tail, 1.36, wa); shell(g, tail, T - wa, T - 1.36);
  shell(g, M.win, wa, wb); shell(g, M.win, T - wb, T - wa);
  shell(g, M.white, wb, T - wb);
  // 機首（半球を前へのばす）と操縦席の窓
  const nose = new THREE.Mesh(new THREE.SphereGeometry(R, 26, 14, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), M.white);
  nose.scale.set(1, 1, 2.1); nose.position.set(0, CY, Z1); nose.castShadow = true; g.add(nose);
  box(g, 2.0, 0.45, 1.2, 0, CY + 1.05, Z1 + 1.6, M.dark, -0.55, 0, 0, false);
  // 後ろ（上へ反った円すい）
  const tc = new THREE.Mesh(new THREE.CylinderGeometry(0.45, R, 7, 26, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -3.5), M.white);
  tc.position.set(0, CY, Z0); tc.rotation.x = 0.13; tc.castShadow = true; g.add(tc);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), M.white); cap.position.set(0, CY + 0.91, Z0 - 6.94); g.add(cap);
  // 主翼（後退角・上反角）・ウイングレット・エンジン
  for (const s of [1, -1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(15, 0.36, 4.4).translate(s * 7.5, 0, 0), M.white);
    w.position.set(s * 1.2, 2.05, -0.6); w.rotation.set(0, s * 0.45, s * 0.07); w.castShadow = true; w.receiveShadow = true; g.add(w);
    const tipX = s * (1.2 + 15 * Math.cos(0.45)), tipZ = -0.6 - 15 * Math.sin(0.45);
    box(g, 0.2, 2.0, 1.6, tipX, 2.05 + 15 * 0.07 + 1.0, tipZ - 0.3, tail, -0.35, 0, s * 0.08);
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), s > 0 ? M.red : M.green); nav.position.set(tipX, 2.15 + 15 * 0.07, tipZ + 0.6); g.add(nav);
    cyl(g, 1.0, 0.85, 3.9, s * 5.6, 1.15, 1.4, M.metal, Math.PI / 2, 0, 0, 18);
    cyl(g, 0.82, 0.82, 0.06, s * 5.6, 1.15, 3.36, M.dark, Math.PI / 2, 0, 0, 18);
    box(g, 0.3, 0.9, 2.6, s * 5.6, 1.95, 0.6, M.belly);
    // 水平尾翼
    const h = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.22, 2.6).translate(s * 3.1, 0, 0), M.white);
    h.position.set(s * 0.5, CY + 0.75, Z0 - 5.4); h.rotation.set(0, s * 0.5, s * 0.05); h.castShadow = true; g.add(h);
  }
  // 垂直尾翼（色つき）
  box(g, 0.32, 6.6, 4.4, 0, CY + 4.1, Z0 - 4.6, tail, -0.55, 0, 0);
  // 脚
  const gear = new THREE.Group(); g.add(gear);
  cyl(gear, 0.12, 0.12, 1.9, 0, 1.2, 12.3, M.metal); cyl(gear, 0.42, 0.42, 0.5, 0, 0.42, 12.3, M.rubber, 0, 0, Math.PI / 2);
  for (const s of [1, -1]) {
    cyl(gear, 0.16, 0.16, 1.6, s * 2.9, 1.25, -1.2, M.metal);
    for (const z of [-0.65, -1.75]) cyl(gear, 0.55, 0.55, 0.9, s * 2.9, 0.55, z, M.rubber, 0, 0, Math.PI / 2);
  }
  // ドア（右側 = -X。開くと前へずれる）
  const door = box(g, 0.08, 1.9, 1.0, -R - 0.02, FLOOR + 0.95, DOOR_Z, M.white, 0, 0, 0, false);
  const strobe = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0 });
  const st = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), strobe); st.position.set(0, CY + 2.15, -4); g.add(st);
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dd, emissiveIntensity: 0 });
  box(g, 0.5, 0.2, 0.1, 0, 0.9, 12.75, headMat, 0, 0, 0, false);
  const out = { group: g, gear, door, strobe, headMat, tailMat: strobe, paint: tail, revMat: headMat };
  if (o.cabin) {
    // 床・荷物入れ・天井の照明・座席（InstancedMesh 2 つ）
    box(g, 3.6, 0.1, Z1 - Z0 + 1.5, 0, FLOOR - 0.05, (Z0 + Z1) / 2 + 0.6, M.carpet, 0, 0, 0, false);
    for (const s of [1, -1]) box(g, 0.62, 0.48, 21.5, s * 1.38, CY + 1.25, -2.3, M.bins, 0, 0, s * 0.35, false);
    box(g, 0.36, 0.03, 26, 0, CY + R - 0.06, -0.5, M.lamp, 0, 0, 0, false);
    box(g, 3.5, 2.6, 0.08, 0, FLOOR + 1.3, 12.8, M.bins, 0, 0, 0, false); // 操縦室の壁
    const n = ROWS.length * SEAT_X.length;
    const base = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 0.42, 0.5), M.seat, n), back = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 0.78, 0.12), M.seat, n);
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), -0.18), one = new V(1, 1, 1);
    let i = 0;
    for (const z of ROWS) for (const x of SEAT_X) {
      base.setMatrixAt(i, mm.makeTranslation(x, FLOOR + 0.24, z));
      back.setMatrixAt(i, mm.compose(new V(x, FLOOR + 0.78, z - 0.28), q, one)); i++;
    }
    g.add(base, back);
  }
  return out;
}


// ---------------------------------------------------------------- 絵（キャンバスのテクスチャ）
function canvas(w, h) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return [cv, cv.getContext('2d')]; }
function toTex(cv, repeat = true, aniso = 8) {
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
function speckle(x, w, h, n, a, sz = 2) { for (let i = 0; i < n; i++) { const v = Math.random() < 0.5 ? 255 : 0; x.fillStyle = `rgba(${v},${v},${v},${Math.random() * a})`; x.fillRect(Math.random() * w, Math.random() * h, sz, sz); } }
function signTex(text, sub, col) {
  const [cv, x] = canvas(1024, 256);
  x.fillStyle = '#10151f'; x.fillRect(0, 0, 1024, 256);
  x.fillStyle = '#' + col.toString(16).padStart(6, '0'); x.fillRect(0, 0, 1024, 18); x.fillRect(0, 238, 1024, 18);
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '110px "Dela Gothic One", "Hiragino Sans", "Yu Gothic", sans-serif'; x.fillText(text, 512, 112, 980);
  x.font = '700 44px "Chakra Petch", sans-serif'; x.fillText(sub, 512, 200, 980);
  return toTex(cv, false, 4);
}
const ASPH = '#2c2e32', WHITE = '#e9e9e3', YEL = '#e2b628';
// 滑走路の端 400m（46m × 400m）。y = 端からの距離。番号 num は、その端から降りる向き
function rwEndTex(num) {
  const W = 128, H = 1024, sx = W / 46, sy = H / 400;
  const [cv, x] = canvas(W, H);
  const r = (x0, y0, w, h, c) => { x.fillStyle = c; x.fillRect(x0 * sx, H - (y0 + h) * sy, w * sx, h * sy); };
  x.fillStyle = ASPH; x.fillRect(0, 0, W, H); speckle(x, W, H, 2500, 0.07);
  // 過走帯（黄色の山形）
  r(0, 0, 46, 40, '#38392f');
  x.strokeStyle = YEL; x.lineWidth = 1.2 * sx;
  for (const y0 of [4, 16, 28]) { x.beginPath(); x.moveTo(1 * sx, H - (y0 + 8) * sy); x.lineTo(23 * sx, H - y0 * sy); x.lineTo(45 * sx, H - (y0 + 8) * sy); x.stroke(); }
  r(1, 40, 44, 1.8, WHITE); // 滑走路の端の線
  for (let k = 0; k < 6; k++) { r(3 + k * 3.4, 47, 1.8, 30, WHITE); r(46 - 3 - 1.8 - k * 3.4, 47, 1.8, 30, WHITE); } // ピアノの鍵盤
  // 番号
  x.save(); x.fillStyle = WHITE; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.translate(23 * sx, H - 100 * sy); x.scale(1, sy / sx * 1.25);
  x.font = `700 ${Math.round(12 * sx)}px Arial, sans-serif`; x.fillText(String(num).padStart(2, '0'), 0, 0);
  x.restore();
  for (let y = 125; y < 400; y += 50) r(22.55, y, 0.9, 30, WHITE); // 中心線
  for (const e of [1, 44.1]) r(e, 41.8, 0.9, 400, WHITE);      // 両端の線
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) r(23 + s * (9 + k * 3) - (s < 0 ? 1.8 : 0), 150, 1.8, 22.5, WHITE); // 接地帯
    r(s < 0 ? 23 - 9 - 6 : 23 + 9, 300, 6, 45, WHITE);           // 目標点
  }
  return toTex(cv, false);
}
let TX = null;
function texs() {
  if (TX) return TX;
  TX = {};
  { // 滑走路の真ん中（46m × 50m、くり返し）
    const W = 128, H = 128, sx = W / 46, sy = H / 50; const [cv, x] = canvas(W, H);
    x.fillStyle = ASPH; x.fillRect(0, 0, W, H); speckle(x, W, H, 600, 0.07);
    x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(14 * sx, 0, 6 * sx, H); x.fillRect(26 * sx, 0, 6 * sx, H); // 車輪の跡
    x.fillStyle = WHITE; x.fillRect(22.55 * sx, H - 30 * sy, 0.9 * sx, 30 * sy); x.fillRect(1 * sx, 0, 0.9 * sx, H); x.fillRect(44.1 * sx, 0, 0.9 * sx, H);
    TX.rwMid = toTex(cv);
  }
  { // 誘導路（23m × 23m、くり返し）: 黄色の中心線と両端の線
    const W = 64, H = 64, s = W / 23; const [cv, x] = canvas(W, H);
    x.fillStyle = '#323438'; x.fillRect(0, 0, W, H); speckle(x, W, H, 300, 0.08);
    x.fillStyle = YEL; x.fillRect(11.2 * s, 0, 0.6 * s, H); x.fillRect(0.8 * s, 0, 0.35 * s, H); x.fillRect(21.85 * s, 0, 0.35 * s, H);
    TX.tw = toTex(cv);
  }
  { // 線のないアスファルト（10m）
    const [cv, x] = canvas(64, 64); x.fillStyle = '#34363a'; x.fillRect(0, 0, 64, 64); speckle(x, 64, 64, 300, 0.08); TX.asph = toTex(cv);
  }
  { // コンクリート（10m、5m ごとの目地）
    const [cv, x] = canvas(128, 128); x.fillStyle = '#9a9b97'; x.fillRect(0, 0, 128, 128); speckle(x, 128, 128, 900, 0.06);
    x.fillStyle = 'rgba(40,40,40,0.35)'; for (const p of [0, 64]) { x.fillRect(p, 0, 1, 128); x.fillRect(0, p, 128, 1); }
    TX.conc = toTex(cv);
  }
  { // 駐車場（2.5m × 16m: 駐車 5m・通路 6m・駐車 5m）
    const W = 32, H = 256, sx = W / 2.5, sy = H / 16; const [cv, x] = canvas(W, H);
    x.fillStyle = '#35373b'; x.fillRect(0, 0, W, H); speckle(x, W, H, 200, 0.08);
    x.fillStyle = WHITE; x.fillRect(0, H - 5 * sy, 0.15 * sx, 5 * sy); x.fillRect(0, 0, 0.15 * sx, 5 * sy);
    TX.park = toTex(cv);
  }
  { // 芝（50m: 刈った縞が 2 本）
    const [cv, x] = canvas(256, 256);
    x.fillStyle = '#6f8f48'; x.fillRect(0, 0, 256, 128); x.fillStyle = '#62823f'; x.fillRect(0, 128, 256, 128);
    speckle(x, 256, 256, 6000, 0.08, 3);
    TX.grass = toTex(cv);
  }
  { // ターミナルのガラスの壁（12m × 22m）: 縦の桟 3m ごと、床の帯
    const W = 128, H = 256, sx = W / 12, sy = H / 22; const [cv, x] = canvas(W, H);
    const gr = x.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#7ea4c2'); gr.addColorStop(1, '#3d5f7c'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,0.12)'; for (let i = 0; i < 4; i++) x.fillRect((i * 3 + 0.4) * sx, 0, 1.2 * sx, H);
    x.fillStyle = '#d9dcdf'; for (let i = 0; i <= 4; i++) x.fillRect(i * 3 * sx - 2, 0, 4, H);
    for (const y of [0, 7.5, 15]) x.fillRect(0, H - (y + 1) * sy, W, 1 * sy);
    x.fillRect(0, 0, W, 1.2 * sy);
    TX.facade = toTex(cv);
  }
  { // 格納庫の扉（縦の波板）
    const [cv, x] = canvas(64, 64); x.fillStyle = '#c4c8cc'; x.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 64; i += 4) { x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(i, 0, 2, 64); }
    x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(31, 0, 2, 64);
    TX.door = toTex(cv);
  }
  { // 金網（2.5m の高さ。透けるところは捨てる）
    const [cv, x] = canvas(64, 64); x.clearRect(0, 0, 64, 64); x.strokeStyle = 'rgba(60,66,70,1)'; x.lineWidth = 2;
    for (let i = -64; i < 128; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 64, 64); x.stroke(); x.beginPath(); x.moveTo(i + 64, 0); x.lineTo(i, 64); x.stroke(); }
    x.fillStyle = 'rgba(60,66,70,1)'; x.fillRect(0, 0, 64, 3); x.fillRect(0, 61, 64, 3);
    TX.fence = toTex(cv, true, 4);
  }
  return TX;
}
// 駐機場の絵（全部の空港で同じ配置なので 1 枚）: コンクリートの目地と、旅客機が通る黄色い線（実際の道すじから描く）
function apronTex(lines) {
  const W = 2048, H = 512, L = APRON.u1 - APRON.u0, D = APRON.v1 - APRON.v0, sx = W / L, sy = H / D;
  const [cv, x] = canvas(W, H);
  x.fillStyle = '#a3a49f'; x.fillRect(0, 0, W, H); speckle(x, W, H, 30000, 0.05);
  x.fillStyle = 'rgba(40,40,40,0.28)';
  for (let u = 0; u < L; u += 7.5) x.fillRect(u * sx, 0, 1, H);
  for (let v = 0; v < D; v += 7.5) x.fillRect(0, v * sy, W, 1);
  const P = (u, v) => [(u - APRON.u0) * sx, H - (v - APRON.v0) * sy];
  x.strokeStyle = YEL; x.lineWidth = 2.2; x.lineJoin = 'round';
  for (const pl of lines) { x.beginPath(); pl.forEach(([u, v], i) => { const [a, b] = P(u, v); if (i) x.lineTo(a, b); else x.moveTo(a, b); }); x.stroke(); }
  // ゲートの線と停止線（ほかのゲートも）
  for (const gu of [GATE_U, ...PARK_U]) {
    x.beginPath(); const [a0, b0] = P(gu + 90, GATE_V), [a1, b1] = P(gu - 60, GATE_V); x.moveTo(a0, b0); x.lineTo(a1, b1); x.stroke();
    x.fillStyle = YEL; const [c0, d0] = P(gu - 1, GATE_V + 5); x.fillRect(c0, d0, 2.5 * sx, 10 * sy);
    x.fillStyle = 'rgba(200,40,40,0.9)'; const [e0, f0] = P(gu + 25, GATE_V + 28); x.fillRect(e0, f0, 50 * sx, 0.5 * sy); // 安全線
  }
  // ターミナル前の車道（白の破線）
  x.fillStyle = WHITE; for (let u = APRON.u0; u < APRON.u1; u += 12) { const [a, b] = P(u, APRON.v1 - 8); x.fillRect(a, b, 6 * sx, 0.3 * sy); }
  return toTex(cv, false, 8);
}

// ---------------------------------------------------------------- まとめて描く（材質ごとに 1 つのメッシュ）
class Batch {
  constructor() { this.by = new Map(); }
  add(geo, mat, m4) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m4) g.applyMatrix4(m4);
    let l = this.by.get(mat); if (!l) this.by.set(mat, l = []); l.push(g);
  }
  // 部品（Object3D）をそのまま入れる（root からの位置で）
  addObject(obj, root) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), m = new THREE.Matrix4();
    obj.updateMatrixWorld(true);
    obj.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.visible) { m.multiplyMatrices(inv, o.matrixWorld); this.add(o.geometry, o.material, m); } });
  }
  build(group, shadow = true) {
    for (const [mat, list] of this.by) {
      let n = 0; for (const g of list) n += g.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      let o = 0;
      for (const g of list) {
        const c = g.attributes.position.count;
        pos.set(g.attributes.position.array, o * 3);
        if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
        if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
        o += c; g.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = shadow && !mat.transparent && !mat.alphaTest; mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.by.clear();
  }
}
const _bm = new THREE.Matrix4(), _bq = new THREE.Quaternion(), _be = new THREE.Euler(), _bs = new V(1, 1, 1), _bp = new V();
// 箱など: 位置 (x, y, z)・回転・大きさから行列
function M4(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) { return _bm.compose(_bp.set(x, y, z), _bq.setFromEuler(_be.set(rx, ry, rz)), _bs.set(sx, sy, sz)); }
// 箱の UV を面の大きさ（m）/ rep に合わせる（壁の絵をくり返す）
function boxUV(w, h, l, rep) {
  const g = new THREE.BoxGeometry(w, h, l), uv = g.attributes.uv;
  const size = [[l, h], [l, h], [w, l], [w, l], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * size[f][0] / rep[0], uv.getY(i) * size[f][1] / rep[1]); }
  return g;
}

// ---------------------------------------------------------------- 本体
const _v = new V(), _w = new V(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
// 旅客機の道すじ（空港の座標 u・v、高さ dy は空港の地面から（'C' は巡航の高さ）、速さ m/s（-1 は巡航の速さ））
const DEP = [ // ゲート → 誘導路 → 滑走路の内陸の端で向きを変えて → 海へ向かって離陸
  [GATE_U, GATE_V, 0, 0], [GATE_U - 90, GATE_V - 2, 0, 7], [GATE_U - 190, -15, 0, 10], [GATE_U - 270, -70, 0, 12], [GATE_U - 320, TW_V, 0, 13],
  [-1185, TW_V - 4, 0, 9], [-1240, -100, 0, 6], [-1262, -135, 0, 5], [-1245, -165, 0, 5], [-1205, RW_V, 0, 7],
  [-1100, RW_V, 0, 22], [-500, RW_V, 0, 62], [100, RW_V, 0, 82], [700, RW_V, 35, 92], [1600, RW_V, 120, 105], [3600, RW_V, 380, 150], [6500, RW_V, 'C', -1],
];
const ARR = [ // 海の側から降りて → 広い出口 → 誘導路 → ゲート
  [9000, RW_V, 'C', -1], [6400, RW_V, 470, 150], [4300, RW_V, 210, 100], [2300, RW_V, 60, 78], [1150, RW_V, 0, 70], [600, RW_V, 0, 45], [200, RW_V, 0, 18],
  [60, RW_V, 0, 12], [-20, -150, 0, 9], [-60, -112, 0, 9], [-120, TW_V - 2, 0, 11], [-250, TW_V, 0, 13], [GATE_U + 330, TW_V, 0, 13],
  [GATE_U + 250, -40, 0, 10], [GATE_U + 160, GATE_V - 6, 0, 8], [GATE_U + 70, GATE_V, 0, 5], [GATE_U, GATE_V, 0, 0],
];
let PM = null;
function portMats() {
  if (PM) return PM;
  const T = texs();
  const std = (color, roughness = 0.8, metalness = 0, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o });
  const flat = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  const glow = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });
  PM = {
    rwM: flat(T.rwMid), tw: flat(T.tw), asph: flat(T.asph), conc: flat(T.conc), park: flat(T.park), grass: flat(T.grass),
    wall: std(0xc9cac4, 0.85), white: std(0xeceeef, 0.45, 0.25), metal: std(0xa9b0b6, 0.42, 0.7), dark: std(0x2a2d31, 0.7), glass: std(0x6f94b4, 0.06, 0.8, { side: THREE.DoubleSide }),
    red: std(0xb3261e, 0.55), orange: std(0xff7a1a, 0.7, 0, { side: THREE.DoubleSide }), tank: std(0xf2f2ee, 0.5, 0.2),
    facade: new THREE.MeshStandardMaterial({ map: T.facade, roughness: 0.12, metalness: 0.55 }),
    door: new THREE.MeshStandardMaterial({ map: T.door, roughness: 0.55, metalness: 0.4 }),
    fence: new THREE.MeshStandardMaterial({ map: T.fence, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5 }),
    carGlass: std(0x1d2630, 0.1, 0.6),
    lWhite: glow(2.4, 2.2, 1.6), lBlue: glow(0.25, 0.6, 3), lGreen: glow(0.3, 3, 0.6), lRed: glow(3, 0.25, 0.2), lFlood: glow(3, 2.8, 2.2),
  };
  return PM;
}

export class Airways {
  constructor(GM) {
    this.GM = GM;
    this.ride = null; this.prompt = null; this.off = 0; this.told = new Set();
    this.ports = AIRFIELDS.map((af) => ({ af, key: af.key, name: af.name, col: af.col, H: af.H, ux: af.ux, uz: af.uz, vx: af.vx, vz: af.vz }));
    // 島をまわる順（角度の順）
    this.ports.sort((a, b) => Math.atan2(a.af.z, a.af.x) - Math.atan2(b.af.z, b.af.x));
    this.ports.forEach((ap, i) => {
      ap.i = i;
      [ap.stx, ap.stz] = this.w2(ap, GATE_U - DOOR_Z, GATE_V + R + 0.15 + STAIR_L / 2); // 乗りこみの階段の真ん中
      [ap.cx, ap.cz] = this.w2(ap, 0, 0);
    });
    const N = this.ports.length;
    // 区間（i → i+1）の道すじと、速さの割りあて。どの区間も同じ時間になるよう巡航の速さを合わせる
    this.legs = [];
    for (let i = 0; i < N; i++) this.legs.push(this.makeLeg(this.ports[i], this.ports[(i + 1) % N]));
    const Tmax = Math.max(...this.legs.map((L) => this.legTime(L, VC)));
    for (const L of this.legs) {
      let lo = 80, hi = VC;
      for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (this.legTime(L, mid) > Tmax) lo = mid; else hi = mid; }
      this.setSpeeds(L, hi);
    }
    this.T = Tmax; this.slot = S_GATE + this.T;
    // 2 機目（奇数の機体）のずれ: 1 機目の離陸・着陸（滑走路と、その先の海の上の進入路を使う時間）と重ならないように
    {
      const L = this.legs[0]; let d0 = null, d1 = 0, a0 = null, a1 = 0;
      for (let s = 0; s <= L.tot; s += 1) {
        const q = this.legAt(L, s), p = L.curve.getPointAt(q.s / L.len, _v), dep = q.s < L.mid;
        const [u, v] = this.loc(dep ? L.A : L.B, p.x, p.z);
        if (Math.abs(v - RW_V) < 60 && u > -1300 && u < 5000) { if (dep) { if (d0 === null) d0 = s; d1 = s; } else { if (a0 === null) a0 = s; a1 = s; } }
      }
      const lo = Math.max(d1 - d0, a1 - a0), hi = Math.min(a0 - d1, d0 + this.slot - a1);
      const dl = hi > lo ? (lo + hi) / 2 : this.slot / 2;
      this.poff = this.slot - dl; // 奇数の機体は dl 秒おくれて同じ時刻表を回る
    }
    // 機体: 空港の数 × 2（2 機目は滑走路で 1 機目と重ならない時間だけずらす）
    this.planes = [];
    for (let j = 0; j < N * 2; j++) {
      const col = this.ports[(j >> 1) % N].col;
      const m = buildAirliner(col, { cabin: true });
      m.group.visible = false; GM.scene.add(m.group);
      this.planes.push({ j, m, pos: new V(), q: new THREE.Quaternion(), yaw: 0, vel: new V(), speed: 0, at: 0, to: 1, gate: false, door: 0, alt: 0, pas: null, lt: 0 });
    }
    // 駐機場の黄色い線: 実際の道すじ（出発の最初と到着の最後）を空港の座標で
    const L0 = this.legs[0], lines = [[], []];
    for (let s = 0; s <= 2600; s += 3) {
      const a = L0.curve.getPointAt(s / L0.len, _v); lines[0].push(this.loc(L0.A, a.x, a.z));
      const b = L0.curve.getPointAt(1 - s / L0.len, _v); lines[1].push(this.loc(L0.B, b.x, b.z));
    }
    this.apronTex = apronTex(lines);
    for (const ap of this.ports) this.buildPort(ap);
    // 乗りこみの階段（人の足もと）
    floorHooks.push((x, z, y) => this.stairAt(x, z, y));
  }
  // 空港の座標（u: 滑走路の向き・海側が +、v: 左・ターミナルが +）→ ワールド
  w2(ap, u, v) { return afWorld(ap.af, u, v); }
  w3(ap, u, v, y) { const [x, z] = afWorld(ap.af, u, v); return new V(x, y, z); }
  loc(ap, x, z) { return afLocal(ap.af, x, z); }
  portAt(x, z) { const q = airfieldAt(x, z, 0); if (!q) return null; for (const ap of this.ports) if (ap.af === q.af) return ap; return null; }
  surfAt() { return null; } // （前の版の人工島の面。いまは地面そのものが空港）
  // 乗りこみの階段（ゲートの機体のドアから横へ）
  stairAt(x, z, y) {
    for (const ap of this.ports) {
      const dx = x - ap.stx, dz = z - ap.stz;
      if (dx * dx + dz * dz > 36) continue;
      const [u, v] = this.loc(ap, x, z);
      const du = u - (GATE_U - DOOR_Z), dv = v - (GATE_V + R + 0.15);
      if (Math.abs(du) > 0.95 || dv < -0.25 || dv > STAIR_L) continue;
      const h = ap.H + FLOOR * (1 - clamp(dv / STAIR_L, 0, 1));
      return y > h - 1.0 ? h : null;
    }
    return null;
  }

  // ------------------------------------------------------------ 空港の見た目
  // グループのローカル: x = u、z = -v、y = 空港の地面からの高さ。原点 = 土地の真ん中
  buildPort(ap) {
    const GM = this.GM, af = ap.af, g = new THREE.Group(), PMt = portMats(), M = mats(), T = texs();
    g.position.set(af.x, af.H, af.z); g.rotation.y = Math.atan2(-af.uz, af.ux);
    const B = new Batch();
    // --- 地面: 舗装の四角の辺で格子に切り、同じ種類が続く所はつなげる（重なりなし → ちらつかない）
    const us = new Set([-AF_LH, AF_LH, -RW_END, RW_END]), vs = new Set([-AF_WH, AF_WH]);
    for (const p of PAVE) { us.add(p.u0); us.add(p.u1); vs.add(p.v0); vs.add(p.v1); }
    const U = [...us].filter((u) => u >= -AF_LH && u <= AF_LH).sort((a, b) => a - b), Vv = [...vs].filter((v) => v >= -AF_WH && v <= AF_WH).sort((a, b) => a - b);
    const geo = {}; // 種類 → [位置, uv]
    const vtop = RW_V + RW_HW, vbot = RW_V - RW_HW;
    const uvOf = (k, u, v) => {
      switch (k) {
        case 'rwA': return [(vtop - v) / 46, (u + RW_U) / 400];
        case 'rwB': return [(v - vbot) / 46, (RW_U - u) / 400];
        case 'rwM': return [(vtop - v) / 46, u / 50];
        case 'tw': return [(v - (TW_V - TW_HW)) / 23, u / 23];
        case 'park': return [u / 2.5, (v - (TERM.v1 + 24)) / 16];
        case 'grass': return [u / 50, v / 50];
        default: return [u / 10, v / 10];
      }
    };
    const quad = (k, u0, u1, v0, v1) => {
      const q = geo[k] || (geo[k] = [[], []]);
      for (const [u, v] of [[u0, v0], [u1, v0], [u1, v1], [u0, v0], [u1, v1], [u0, v1]]) { q[0].push(u, 0, -v); q[1].push(...uvOf(k, u, v)); }
    };
    const kindAt = (u, v) => {
      const p = paveAt(u, v); if (!p) return 'grass';
      if (p.k === 'rw') return u < -RW_END ? 'rwA' : u > RW_END ? 'rwB' : 'rwM';
      if (p.k === 'tw') return 'tw';
      if (p.k === 'park') return 'park';
      if (p.k === 'ap') return 'ap';
      if (p.k === 'road' || p.k === 'tx') return 'asph';
      return 'conc';
    };
    for (let j = 0; j < Vv.length - 1; j++) {
      const v0 = Vv[j], v1 = Vv[j + 1], vm = (v0 + v1) / 2;
      let i = 0;
      while (i < U.length - 1) {
        const k = kindAt((U[i] + U[i + 1]) / 2, vm);
        let e = i + 1;
        while (e < U.length - 1 && kindAt((U[e] + U[e + 1]) / 2, vm) === k) e++;
        quad(k, U[i], U[e], v0, v1); i = e;
      }
    }
    const endTex = (dir) => { const hd = ((Math.atan2(af.ux * dir, -af.uz * dir) * 180 / Math.PI) + 360) % 360; return rwEndTex(Math.round(hd / 10) || 36); };
    const matOf = {
      rwA: new THREE.MeshStandardMaterial({ map: endTex(1), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
      rwB: new THREE.MeshStandardMaterial({ map: endTex(-1), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
      rwM: PMt.rwM, tw: PMt.tw, park: PMt.park, grass: PMt.grass, asph: PMt.asph, conc: PMt.conc,
      ap: new THREE.MeshStandardMaterial({ map: this.apronTex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
    };
    // 駐機場は 1 枚の絵を引きのばす
    const L = APRON.u1 - APRON.u0, D = APRON.v1 - APRON.v0;
    for (const k in geo) {
      const [p, uv] = geo[k];
      if (k === 'ap') for (let i = 0; i < uv.length; i += 2) { const u = p[i / 2 * 3], v = -p[i / 2 * 3 + 2]; uv[i] = (u - APRON.u0) / L; uv[i + 1] = (v - APRON.v0) / D; }
      const gg = new THREE.BufferGeometry();
      gg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      gg.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(p.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      gg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const m = new THREE.Mesh(gg, matOf[k]); m.receiveShadow = true; g.add(m);
    }
    // --- 建物（材質ごとにまとめる）
    const P3 = (u, y, v) => [u, y, -v];
    const bx = (mat, u0, u1, v0, v1, y0, y1, rep) => {
      const w = u1 - u0, l = v1 - v0, h = y1 - y0;
      const gg = rep ? boxUV(w, h, l, rep) : new THREE.BoxGeometry(w, h, l);
      B.add(gg, mat, M4((u0 + u1) / 2, (y0 + y1) / 2, -(v0 + v1) / 2)); gg.dispose();
    };
    const cy = (mat, u, v, r0, r1, y0, y1, seg = 16) => { const gg = new THREE.CylinderGeometry(r0, r1, y1 - y0, seg); B.add(gg, mat, M4(u, (y0 + y1) / 2, -v)); gg.dispose(); };
    const statics = [];
    const solid = (u0, u1, v0, v1, y0, y1) => statics.push([(u0 + u1) / 2, (v0 + v1) / 2, (y0 + y1) / 2, (u1 - u0) / 2, (v1 - v0) / 2, (y1 - y0) / 2]);
    // ターミナル: ガラスの壁・中央の高い吹き抜け・屋根のひさし・陸側の車寄せの屋根・柱
    const T0 = TERM;
    bx(PMt.facade, T0.u0, T0.u1, T0.v0, T0.v1, 0, T0.h, [12, 22]);
    bx(PMt.white, T0.u0 - 8, T0.u1 + 8, T0.v0 - 10, T0.v1 + 4, T0.h, T0.h + 1.6);
    bx(PMt.metal, T0.u0 - 8, T0.u1 + 8, T0.v0 - 10.4, T0.v0 - 9.6, T0.h - 1, T0.h + 1.8);
    const hu0 = -860, hu1 = -680;
    bx(PMt.facade, hu0, hu1, T0.v0 + 6, T0.v1 - 6, T0.h + 1.6, T0.h + 12, [12, 22]);
    bx(PMt.white, hu0 - 6, hu1 + 6, T0.v0, T0.v1, T0.h + 12, T0.h + 13.5);
    for (let u = T0.u0 - 4; u <= T0.u1 + 4; u += 30) { cy(PMt.metal, u, T0.v0 - 8, 0.5, 0.5, 0, T0.h); }
    bx(PMt.white, T0.u0, T0.u1, T0.v1, T0.v1 + 18, 8, 8.8);
    for (let u = T0.u0 + 10; u <= T0.u1 - 10; u += 25) cy(PMt.metal, u, T0.v1 + 16, 0.35, 0.35, 0, 8);
    // 屋上の設備
    for (let u = T0.u0 + 40; u < T0.u1 - 40; u += 90) if (u < hu0 - 20 || u > hu1 + 20) bx(PMt.wall, u, u + 14, T0.v0 + 20, T0.v0 + 30, T0.h + 1.6, T0.h + 4.6);
    // 当たりは見た目と同じ形に分ける: 本体・ひさし・柱・吹き抜け・その屋根・屋上の設備・車寄せの屋根・看板
    solid(T0.u0, T0.u1, T0.v0, T0.v1, 0, T0.h + 1.6);
    solid(T0.u0 - 8, T0.u1 + 8, T0.v0 - 10.4, T0.v1 + 4, T0.h, T0.h + 1.6);
    for (let u = T0.u0 - 4; u <= T0.u1 + 4; u += 30) solid(u - 0.5, u + 0.5, T0.v0 - 8.5, T0.v0 - 7.5, 0, T0.h);
    solid(hu0, hu1, T0.v0 + 6, T0.v1 - 6, T0.h, T0.h + 12);
    solid(hu0 - 6, hu1 + 6, T0.v0, T0.v1, T0.h + 12, T0.h + 13.5);
    for (let u = T0.u0 + 40; u < T0.u1 - 40; u += 90) if (u < hu0 - 20 || u > hu1 + 20) solid(u, u + 14, T0.v0 + 20, T0.v0 + 30, T0.h, T0.h + 4.6);
    solid(T0.u0, T0.u1, T0.v1, T0.v1 + 18, 8, 8.8);
    for (let u = T0.u0 + 10; u <= T0.u1 - 10; u += 25) solid(u - 0.35, u + 0.35, T0.v1 + 15.65, T0.v1 + 16.35, 0, 8);
    solid((hu0 + hu1) / 2 - 37, (hu0 + hu1) / 2 + 37, T0.v0 + 5.4, T0.v0 + 6.2, T0.h + 13.5, T0.h + 31.5);
    solid((T0.u0 + T0.u1) / 2 - 25, (T0.u0 + T0.u1) / 2 + 25, T0.v1 + 18, T0.v1 + 18.6, 8.8, 21.2);
    // 看板（駐機場側と陸側）
    const sm = new THREE.MeshBasicMaterial({ map: signTex(ap.name, 'AIRPORT', ap.col), toneMapped: false });
    const s1 = new THREE.Mesh(new THREE.PlaneGeometry(72, 18), sm); s1.position.set((hu0 + hu1) / 2, T0.h + 22.5, -(T0.v0 + 5.4)); g.add(s1);
    const s2 = new THREE.Mesh(new THREE.PlaneGeometry(48, 12), sm); s2.position.set((T0.u0 + T0.u1) / 2, 15, -(T0.v1 + 18.6)); s2.rotation.y = Math.PI; g.add(s2);
    bx(PMt.dark, (hu0 + hu1) / 2 - 37, (hu0 + hu1) / 2 + 37, T0.v0 + 5.6, T0.v0 + 6.2, T0.h + 13.5, T0.h + 31.5);
    bx(PMt.dark, (T0.u0 + T0.u1) / 2 - 25, (T0.u0 + T0.u1) / 2 + 25, T0.v1 + 18, T0.v1 + 18.4, 8.8, 21.2);
    // ほかのゲートの搭乗橋。そこに止まっている機体は乗れる旅客機（parkTick が置く）
    ap.parks = [];
    for (const pu of PARK_U) {
      const [px, pz] = afWorld(af, pu, GATE_V);
      ap.parks.push({ x: px, z: pz, yaw: Math.atan2(-af.ux, -af.uz), col: AIRFIELDS[(AIRFIELDS.indexOf(af) + 1 + PARK_U.indexOf(pu)) % AIRFIELDS.length].col, ride: null, away: true });
      // 搭乗橋（ターミナルからドアへ）
      const du = pu - DOOR_Z;
      bx(PMt.wall, du - 1.6, du + 1.6, GATE_V + R + 0.6, T0.v0, FLOOR - 0.2, FLOOR + 2.8);
      bx(PMt.glass, du - 1.65, du + 1.65, GATE_V + R + 4, T0.v0 - 2, FLOOR + 1.0, FLOOR + 2.0);
      bx(PMt.dark, du - 1.9, du + 1.9, GATE_V + R + 0.1, GATE_V + R + 2.6, FLOOR - 0.4, FLOOR + 3.0);
      cy(PMt.metal, du, GATE_V + R + 8, 0.3, 0.3, 0, FLOOR - 0.2);
      solid(du - 1.6, du + 1.6, GATE_V + 20, T0.v0, FLOOR - 0.2, FLOOR + 2.8); // 機体の翼が通る所（ドア側）は当たりなし
      bx(PMt.dark, du - 1.2, du + 1.2, GATE_V + R + 7, GATE_V + R + 9, 0, 0.9);
    }
    // 乗りこみの階段車（いまのゲートの機体のドアの横）
    const sv = GATE_V + R + 0.15, su = GATE_U - DOOR_Z, sa = Math.atan2(FLOOR, STAIR_L);
    { const gg = new THREE.BoxGeometry(1.8, 0.2, STAIR_L / Math.cos(sa)); B.add(gg, PMt.white, M4(su, FLOOR / 2, -(sv + STAIR_L / 2), -sa)); gg.dispose(); }
    for (const s of [-1, 1]) { const gg = new THREE.BoxGeometry(0.08, 0.08, STAIR_L / Math.cos(sa)); B.add(gg, PMt.dark, M4(su + s * 0.9, FLOOR / 2 + 1.0, -(sv + STAIR_L / 2), -sa)); gg.dispose(); }
    for (let k = 0; k <= 4; k++) { const t = k / 4; cy(PMt.dark, su + 0.9, sv + STAIR_L * t, 0.04, 0.04, FLOOR * (1 - t), FLOOR * (1 - t) + 1.0, 6); cy(PMt.dark, su - 0.9, sv + STAIR_L * t, 0.04, 0.04, FLOOR * (1 - t), FLOOR * (1 - t) + 1.0, 6); }
    const truck = new THREE.MeshStandardMaterial({ color: ap.col, roughness: 0.5 });
    // 車体は階段の横（降りた人の行く手をふさがない）
    bx(truck, su + 1.15, su + 3.55, sv + 1.0, sv + STAIR_L + 0.8, 0.3, 1.5);
    bx(PMt.carGlass, su + 1.25, su + 3.45, sv + STAIR_L - 1.0, sv + STAIR_L + 0.7, 1.5, 2.4);
    solid(su + 1.15, su + 3.55, sv + 1.0, sv + STAIR_L + 0.8, 0, 2.4);
    // 荷物の車と台車（飾り）
    for (let k = 0; k < 4; k++) bx(k ? PMt.metal : truck, GATE_U + 4 + k * 3.4, GATE_U + 6.8 + k * 3.4, GATE_V + 9, GATE_V + 10.6, 0.3, k ? 1.4 : 1.8);
    // 管制塔
    const tu = 65, tv = 65;
    bx(PMt.wall, tu - 18, tu + 18, tv - 8, tv + 14, 0, 9, null); solid(tu - 18, tu + 18, tv - 8, tv + 14, 0, 9);
    cy(PMt.white, tu, tv, 3.6, 4.6, 0, 46, 20); solid(tu - 4, tu + 4, tv - 4, tv + 4, 0, 46); solid(tu - 6.6, tu + 6.6, tv - 6.6, tv + 6.6, 45, 52.8); solid(tu - 2.6, tu + 2.6, tv - 2.6, tv + 2.6, 52.8, 54.5);
    cy(PMt.white, tu, tv, 5.2, 4.0, 43, 46.5, 12);
    cy(PMt.glass, tu, tv, 7.2, 5.6, 46.5, 51.5, 12);
    cy(PMt.white, tu, tv, 7.8, 7.8, 51.5, 52.8, 12);
    cy(PMt.dark, tu, tv, 3, 3, 52.8, 54.5, 12);
    cy(PMt.metal, tu + 2, tv, 0.15, 0.08, 54.5, 62, 6);
    const tl = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), PMt.lRed); tl.position.set(tu + 2, 62.2, -tv); g.add(tl);
    // 格納庫（かまぼこ屋根・前に大きな扉）
    const h0 = -290, h1 = -110, hv0 = 75, hv1 = 150, hh = 16;
    bx(PMt.wall, h0, h1, hv0, hv1, 0, hh, null);
    bx(PMt.door, h0 + 6, h1 - 6, hv0 - 0.5, hv0 + 0.1, 0, hh - 1, [8, 16]);
    { const gg = new THREE.CylinderGeometry(1, 1, h1 - h0, 28, 1, true, 0, Math.PI).rotateZ(Math.PI / 2); B.add(gg, PMt.metal, M4((h0 + h1) / 2, hh, -(hv0 + hv1) / 2, 0, 0, 0, 1, 12, (hv1 - hv0) / 2)); gg.dispose(); }
    { const gg = new THREE.CircleGeometry(1, 28, 0, Math.PI); for (const [u, ry] of [[h0, -Math.PI / 2], [h1, Math.PI / 2]]) B.add(gg, PMt.wall, M4(u, hh, -(hv0 + hv1) / 2, 0, ry, 0, (hv1 - hv0) / 2, 12, 1)); gg.dispose(); }
    solid(h0, h1, hv0, hv1, 0, hh);
    for (let k = 0; k < 6; k++) { const w = (hv1 - hv0) / 2 * Math.sqrt(1 - ((2 * k + 1) / 12) ** 2), m = (hv0 + hv1) / 2; solid(h0, h1, m - w, m + w, hh + 2 * k, hh + 2 * k + 2); } // かまぼこ屋根は 2m ずつの段で近づける
    // 燃料タンク
    for (const [u, v] of [[215, 155], [260, 155], [237, 197]]) { cy(PMt.tank, u, v, 15, 15, 0, 15, 28); cy(PMt.metal, u, v, 15.2, 15.2, 15, 15.6, 28); for (const [a, b] of [[14.2, 7.5], [11.2, 11.2], [7.5, 14.2]]) solid(u - a, u + a, v - b, v + b, 0, 15.6); }
    for (const [a0, a1, b0, b1] of [[180, 330, 120, 121], [180, 330, 229, 230], [180, 181, 120, 230], [329, 330, 120, 230]]) { bx(PMt.wall, a0, a1, b0, b1, 0, 1.2); solid(a0, a1, b0, b1, 0, 1.2); }
    // 消防署（赤い扉）
    bx(PMt.wall, -356, -304, 30, 58, 0, 10, null); solid(-356, -304, 30, 58, 0, 10);
    for (let k = 0; k < 4; k++) bx(PMt.red, -352 + k * 12, -344 + k * 12, 29.6, 30.2, 0, 6.5);
    // 吹き流し
    cy(PMt.metal, 420, RW_V - 60, 0.12, 0.12, 0, 7, 6);
    { const gg = new THREE.CylinderGeometry(0.25, 0.7, 4, 12, 1, true).rotateZ(Math.PI / 2); B.add(gg, PMt.orange, M4(422, 6.6, -(RW_V - 60))); gg.dispose(); }
    // 駐機場の照明塔
    for (const u of [-1130, -930, -670, -570, -410]) { cy(PMt.metal, u, 63, 0.4, 0.55, 0, 26, 8); bx(PMt.dark, u - 2.2, u + 2.2, 62.4, 63.4, 25, 27); solid(u - 0.6, u + 0.6, 62.4, 63.6, 0, 27); }
    // 塀（土地のまわり。陸側の道の所はあける）
    const fence = [];
    const fseg = (u0, v0, u1, v1) => fence.push([u0, v0, u1, v1]);
    const E = AF_LH - 3, W = AF_WH - 3;
    fseg(-E, -W, E, -W); fseg(E, -W, E, W); fseg(-E, W, -E, -W);
    fseg(E, W, -360, W); fseg(-440, W, -1100, W); fseg(-1180, W, -E, W);
    const fp = [], fu = [];
    for (const [u0, v0, u1, v1] of fence) {
      const len = Math.hypot(u1 - u0, v1 - v0);
      const n = Math.max(1, Math.round(len / 100));
      for (let k = 0; k < n; k++) {
        const a0 = k / n, a1 = (k + 1) / n;
        const pu0 = u0 + (u1 - u0) * a0, pv0 = v0 + (v1 - v0) * a0, pu1 = u0 + (u1 - u0) * a1, pv1 = v0 + (v1 - v0) * a1, l = len / n;
        for (const [a, b, c] of [[[pu0, 0, pv0], [pu1, 0, pv1], [pu1, 2.6, pv1]], [[pu0, 0, pv0], [pu1, 2.6, pv1], [pu0, 2.6, pv0]]]) for (const q of [a, b, c]) { fp.push(q[0], q[1], -q[2]); }
        const s0 = 0, s1 = l / 2.6;
        fu.push(s0, 0, s1, 0, s1, 1, s0, 0, s1, 1, s0, 1);
        if (Math.abs(u1 - u0) > Math.abs(v1 - v0)) solid(Math.min(pu0, pu1), Math.max(pu0, pu1), pv0 - 0.15, pv0 + 0.15, 0, 2.6);
        else solid(pu0 - 0.15, pu0 + 0.15, Math.min(pv0, pv1), Math.max(pv0, pv1), 0, 2.6);
        for (let d = 0; d < l; d += 25) { const t = d / len + a0; cy(PMt.metal, u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, 0.06, 0.06, 0, 2.7, 5); }
      }
    }
    { const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); gg.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2)); gg.computeVertexNormals(); const m = new THREE.Mesh(gg, PMt.fence); g.add(m); }
    B.build(g);
    // --- 灯火（光る小さな箱。種類ごとに InstancedMesh）
    const lights = { lWhite: [], lBlue: [], lGreen: [], lRed: [] };
    for (let u = -RW_U + 40; u <= RW_U - 40; u += 60) for (const s of [-1, 1]) lights.lWhite.push([u, RW_V + s * (RW_HW + 1.5), 0.3]);
    for (let v = vbot + 1; v <= vtop - 1; v += 3) { lights.lGreen.push([-RW_U + 40, v, 0.2]); lights.lGreen.push([RW_U - 40, v, 0.2]); }
    for (let u = -RW_U; u <= 1230; u += 30) for (const s of [-1, 1]) if (!paveAt(u, TW_V + s * (TW_HW + 1.5))) lights.lBlue.push([u, TW_V + s * (TW_HW + 1.5), 0.25]);
    // PAPI（接地点の左に 4 つ。2 つ赤・2 つ白）
    for (const [u, dir] of [[RW_U - 340, -1], [-RW_U + 340, 1]]) for (let k = 0; k < 4; k++) (k < 2 ? lights.lRed : lights.lWhite).push([u, dir > 0 ? vtop + 12 + k * 9 : vbot - 12 - k * 9, 0.6]);
    // 進入灯（海側の端の先。地面の高さに合わせた柱の上）
    const poles = [];
    for (let d = 60; d <= 720; d += 30) {
      const u = RW_U + d, [x, z] = afWorld(af, u, RW_V), gy = Math.max(heightAt(x, z), SEA_Y) - af.H;
      const y = Math.max(0.4, gy + 1.2);
      for (let k = -2; k <= 2; k++) lights.lWhite.push([u, RW_V + k * 1.6, y]);
      if (d === 300) for (let k = -7; k <= 7; k++) if (Math.abs(k) > 2) lights.lWhite.push([u, RW_V + k * 1.6, y]);
      poles.push([u, gy, y]);
    }
    for (const k in lights) {
      const L2 = lights[k]; if (!L2.length) continue;
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.35, 0.6), PMt[k], L2.length);
      L2.forEach(([u, v, y], i) => im.setMatrixAt(i, M4(u, y, -v)));
      g.add(im);
    }
    { const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.12, 1, 6), PMt.metal, poles.length); poles.forEach(([u, gy, y], i) => im.setMatrixAt(i, M4(u, (gy + y) / 2, -RW_V, 0, 0, 0, 1, Math.max(0.1, y - gy), 1))); g.add(im); }
    GM.scene.add(g); ap.g = g;
    // --- 当たり: 箱が重なる街区すべてに入れる
    const yw = Math.atan2(af.ux, af.uz);
    for (const [u, v, y, hu, hv, hy] of statics) {
      const [x, z] = afWorld(af, u, v);
      const st = makeStatic(x, af.H + y, z, hv, hy, hu, yw, { building: true, friction: 0.5, owner: this });
      const ch = GM.chunks;
      for (let cx = Math.floor(st.minX / G); cx <= Math.floor(st.maxX / G); cx++) for (let cz = Math.floor(st.minZ / G); cz <= Math.floor(st.maxZ / G); cz++) {
        const k = ch.key(cx, cz); let l = ch.foreign.get(k); if (!l) ch.foreign.set(k, l = []); l.push(st);
      }
    }
  }
  // ------------------------------------------------------------ 道すじ
  makeLeg(A, B) {
    const pts = [], sp = [];
    const p = (ap, [u, v, dy, s]) => { pts.push(this.w3(ap, u, v, dy === 'C' ? SEA_Y + CRU : ap.H + dy)); sp.push(s); };
    for (const w of DEP) p(A, w);
    for (const w of ARR) p(B, w);
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const n = pts.length - 1, est = pts.reduce((s, q, i) => s + (i ? q.distanceTo(pts[i - 1]) : 0), 0);
    const per = Math.max(20, Math.ceil(est / 12 / n)), div = per * n;
    curve.arcLengthDivisions = div;
    const lens = curve.getLengths(div);
    const s = pts.map((_, i) => lens[i * per]);
    return { A, B, curve, len: lens[div], s, sp0: sp, v: sp.slice(), t: [], tot: 0, mid: s[DEP.length - 1] + (s[DEP.length] - s[DEP.length - 1]) / 2 };
  }
  legTime(L, vc) { let T = 0; for (let i = 0; i < L.s.length - 1; i++) { const a = L.sp0[i] < 0 ? vc : L.sp0[i], b = L.sp0[i + 1] < 0 ? vc : L.sp0[i + 1]; T += 2 * (L.s[i + 1] - L.s[i]) / Math.max(1, a + b); } return T; }
  setSpeeds(L, vc) {
    L.v = L.sp0.map((x) => (x < 0 ? vc : x)); L.t = [0];
    for (let i = 0; i < L.s.length - 1; i++) L.t.push(L.t[i] + 2 * (L.s[i + 1] - L.s[i]) / Math.max(1, L.v[i] + L.v[i + 1]));
    L.tot = L.t[L.t.length - 1];
  }
  // 区間の τ 秒後: 道の長さ s と速さ
  legAt(L, tau) {
    tau = clamp(tau, 0, L.tot);
    let i = 0; while (i < L.t.length - 2 && L.t[i + 1] < tau) i++;
    const T = L.t[i + 1] - L.t[i], tt = tau - L.t[i], a = (L.v[i + 1] - L.v[i]) / Math.max(1e-6, T);
    return { s: clamp(L.s[i] + L.v[i] * tt + 0.5 * a * tt * tt, 0, L.len), v: L.v[i] + a * tt };
  }

  // ------------------------------------------------------------ 時刻
  clock() { const r = this.GM.radio; return (r ? r.clock() : performance.now() / 1000) + this.off; }
  // 機体 j の今: 空港にいるか（a: 空港）、飛んでいるか（leg）
  phase(j, t) {
    const N = this.ports.length, slot = this.slot;
    const tau = t + (j & 1) * this.poff + 1e6 * slot;
    const k = Math.floor(tau / slot), r = tau - k * slot;
    const a = (k + (j >> 1)) % N;
    return r < S_GATE ? { gate: true, a, r } : { gate: false, a, r: r - S_GATE, L: this.legs[a] };
  }
  // 機体の位置・向きを決める
  place(pl, t) {
    const ph = this.phase(pl.j, t);
    pl.gate = ph.gate; pl.at = ph.a; pl.to = (ph.a + 1) % this.ports.length;
    let yaw, pitch = 0, roll = 0, speed = 0, y;
    if (ph.gate) {
      const ap = this.ports[ph.a];
      const [x, z] = this.w2(ap, GATE_U, GATE_V);
      const r = ph.r;
      yaw = Math.atan2(-ap.ux, -ap.uz); // 機首は -u（ドアがターミナルの側）
      pl.door = r < 3 ? 0 : r < 6 ? (r - 3) / 3 : r < 50 ? 1 : r < 53 ? 1 - (r - 50) / 3 : 0;
      pl.pos.set(x, ap.H, z); y = ap.H; pl.gearK = 1; pl.gy = ap.H;
      pl.leftIn = S_GATE - r; // 出発まで
    } else {
      const L = ph.L, tau = ph.r * L.tot / this.T;
      const q = this.legAt(L, tau);
      const u = q.s / L.len;
      L.curve.getPointAt(u, pl.pos);
      const gy = q.s < L.mid ? L.A.H : L.B.H; // 近いほうの空港の地面
      if (pl.pos.y < gy) pl.pos.y = gy; else if (pl.pos.y > SEA_Y + CRU + 60) pl.pos.y = SEA_Y + CRU + 60;
      const tg = L.curve.getTangentAt(u, _v);
      yaw = Math.atan2(tg.x, tg.z);
      const air = pl.pos.y > gy + 0.5;
      pl.gy = gy;
      pitch = air ? Math.asin(clamp(tg.y, -1, 1)) + 0.05 : 0;
      if (air) {
        const u2 = Math.min(1, u + 60 / L.len), t2 = L.curve.getTangentAt(u2, _w);
        let dy = Math.atan2(t2.x, t2.z) - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        roll = -clamp(Math.atan(q.v * q.v * (dy / 60) / 9.81), -0.5, 0.5);
      }
      speed = q.v; pl.door = 0; y = pl.pos.y;
      pl.gearK = clamp((gy + 180 - y) / 50, 0, 1);
      pl.leftIn = 0; pl.tau = tau; pl.L = L;
    }
    pl.yaw = yaw; pl.pitch = pitch; pl.roll = roll; pl.speed = speed; pl.alt = y - pl.gy;
    _e.set(-pitch, yaw, roll); pl.q.setFromEuler(_e);
  }
  // 機体のローカル → ワールド
  toWorld(pl, lx, ly, lz, out) { return out.set(lx, ly, lz).applyQuaternion(pl.q).add(pl.pos); }

  // ------------------------------------------------------------ 毎フレーム
  update(dt, camPos) {
    const GM = this.GM, P = GM.P, t = this.clock();
    for (const pl of this.planes) {
      pl.prev = pl.prev || new V().copy(pl.pos); pl.prev.copy(pl.pos);
      this.place(pl, t);
      if (dt > 0) pl.vel.copy(pl.pos).sub(pl.prev).divideScalar(dt);
      if (pl.vel.lengthSq() > 1e6) pl.vel.set(0, 0, 0);
      const d = pl.pos.distanceTo(camPos), g = pl.m.group;
      g.visible = d < 9000;
      if (!g.visible) continue;
      g.position.copy(pl.pos); g.quaternion.copy(pl.q);
      pl.m.gear.visible = pl.gearK > 0.02; pl.m.gear.scale.y = Math.max(0.02, pl.gearK);
      pl.m.door.position.z = DOOR_Z + pl.door * 1.05; pl.m.door.position.x = -R - 0.02 - pl.door * 0.12;
      pl.m.strobe.emissiveIntensity = (t % 1.3) < 0.08 ? 6 : 0;
      pl.m.headMat.emissiveIntensity = pl.alt < 300 && !pl.gate ? 3 : 0;
    }
    this.parkT = (this.parkT || 0) - dt;
    if (this.parkT <= 0) { this.parkT = 1; this.parkTick(); }
    // 乗っている
    if (this.ride) this.rideTick();
    else if (!P.car && !P.mech && !P.pass && !P.dead) this.footInteract(dt);
    else this.prompt = null;
    // 空港の見た目は近いときだけ
    for (const a of this.ports) a.g.visible = Math.hypot(camPos.x - a.cx, camPos.z - a.cz) < 5200;
    // 空港に来た（地名は main.js が出す）
    const ap = this.portAt(P.pos.x, P.pos.z);
    if (ap && !this.told.has(ap.key) && !this.ride) { this.told.add(ap.key); GM.toast('旅客機で島のほかの空港へ行けます（ターミナル前のゲートの階段から）', 4); }
    if (!ap) this.told.clear();
  }
  // ほかのゲートの使われていない旅客機: 近くに来たら本物の乗り物（rides の liner）を置く。F で操縦席に乗って飛べる。
  // 持っていかれたら、いちど離れてから戻ると新しいのが来る（屋上のヘリと同じ）
  parkTick() {
    const GM = this.GM, P = GM.P, rides = GM.rides; if (!rides) return;
    const fp = GM.focusPos ? GM.focusPos() : P.pos, far = 700;
    for (const ap of this.ports) for (const k of ap.parks || []) {
      const d = Math.hypot(k.x - fp.x, k.z - fp.z), c = k.ride;
      if (c && (!rides.list.includes(c) || c === P.car || Math.hypot(c.body.pos.x - k.x, c.body.pos.z - k.z) > 20)) { c.padKey = null; k.ride = null; } // 乗っていかれた
      if (d > far) {
        k.away = true;
        if (k.ride) { rides.remove(k.ride); k.ride = null; }
      } else if (!k.ride && k.away && d < far - 50 && !(GM.net && GM.net.on && GM.net.world.proxyNear(k.x, k.z, 25))) { // オンライン: ほかの人の機体が置いてあれば出さない
        k.ride = rides.add('liner', k.x, k.z, k.yaw, { color: k.col, y: ap.H });
        k.ride.padKey = 'park'; k.away = false;
      }
    }
  }
  // 地上: 乗りこみ・ゲートの案内・動いている機体にぶつかる
  footInteract() {
    const GM = this.GM, P = GM.P;
    this.prompt = null;
    const ap = this.portAt(P.pos.x, P.pos.z); if (!ap) return;
    const [u, v] = this.loc(ap, P.pos.x, P.pos.z);
    // ゲートの機体
    const pl = this.planes.find((p) => p.gate && p.at === ap.i);
    const touch = GM.touch;
    const du = u - (GATE_U - DOOR_Z), dv = v - (GATE_V + R + 0.15);
    // 降りたばかり: 階段の上（乗る所）から一度離れるまでは乗らない（降りた所がそのまま乗る所なので、すぐまた乗っていた）
    if (this.exitLock && (Math.abs(du) > 1.2 || dv > 1.2 || P.pos.y < ap.H + FLOOR - 1)) this.exitLock = false;
    if (pl && !this.exitLock && pl.door > 0.85 && Math.abs(du) < 0.9 && dv < 0.7 && dv > -0.4 && P.pos.y > ap.H + FLOOR - 0.7) {
      this.ride = { pl, lx: -1.5, lz: DOOR_Z, lyaw: Math.PI / 2, sit: false, seat: 0 };
      P.vel.set(0, 0, 0);
      GM.toast(`${this.ports[pl.to].name}行きに乗った`, 2.5);
      return;
    }
    // 動いている・止まっている機体の胴体から押し出す
    for (const p of this.planes) {
      if (!p.m.group.visible || p.alt > 8) continue;
      const dx = P.pos.x - p.pos.x, dz = P.pos.z - p.pos.z;
      if (dx * dx + dz * dz > 900) continue;
      const cs = Math.cos(p.yaw), sn = Math.sin(p.yaw), lx = dx * cs - dz * sn, lz = dx * sn + dz * cs, ly = P.pos.y - p.pos.y;
      if (Math.abs(lx) > R + 0.3 || lz < Z0 - 6 || lz > Z1 + 3.5 || ly > CY + R || ly + 1.8 < CY - R) continue;
      const nx = (lx < 0 ? -1 : 1) * (R + 0.35) - lx;
      P.pos.x += nx * cs; P.pos.z += -nx * sn;
      if (p.speed > 4 && P.inv <= 0) { GM.knockPlayer && GM.knockPlayer(new V(Math.sin(p.yaw), 0.3, Math.cos(p.yaw)), p.speed * 0.6, 2); GM.damagePlayer(p.speed * 5); }
    }
    // 案内（人工島の上）
    const N = this.ports.length, to = this.ports[(ap.i + 1) % N].name;
    let wait = 1e9, board = false;
    for (const par of [0, 1]) {
      const tau = this.clock() + par * this.poff + 1e6 * this.slot, r = tau % this.slot;
      if (r >= 6 && r < 50) { board = true; wait = Math.min(wait, 50 - r); } else wait = Math.min(wait, r < 6 ? 6 - r : this.slot - r + 6);
    }
    const mmss = (s) => `${Math.floor(s / 60)}分${String(Math.floor(s % 60)).padStart(2, '0')}秒`;
    const nearGate = Math.hypot(du, dv - STAIR_L / 2) < 60;
    const inTerm = u > TERM.u0 - 60 && u < TERM.u1 + 60 && v > GATE_V - 30 && v < TERM.v1 + 170;
    if (nearGate || inTerm) this.prompt = { text: board ? `${to}行き　搭乗中（あと ${mmss(wait)}）　ゲートの階段を上がってドアへ` : `${ap.name}　次の${to}行きは あと ${mmss(wait)}（ターミナル前のゲートの階段から乗る）`, ride: false };
  }

  // ------------------------------------------------------------ 機内
  rideStep(dt, dx, dz, mag, run, act, skip) {
    const r = this.ride, GM = this.GM, P = GM.P, pl = r.pl;
    const cs = Math.cos(pl.yaw), sn = Math.sin(pl.yaw);
    const lvx = dx * cs - dz * sn, lvz = dx * sn + dz * cs;
    const nearDoor = Math.abs(r.lz - DOOR_Z) < 0.75 && r.lx < -1.1;
    if (mag > 0.05 && r.sit) { r.sit = false; r.lx = 0; }
    if (act) {
      if (!pl.gate && nearDoor && pl.alt > 30) { this.jump(); return false; }
      if (r.sit) { r.sit = false; r.lx = 0; }
      else if (r.lz < ROWS[ROWS.length - 1] + 0.5 && r.lz > ROWS[0] - 0.5) {
        let best = 0, bd = 1e9; for (let i = 0; i < ROWS.length; i++) { const d = Math.abs(ROWS[i] - r.lz); if (d < bd) { bd = d; best = i; } }
        r.sit = true; r.lz = ROWS[best] + 0.06; r.lx = r.lx >= 0 ? 0.72 : -0.72; r.lyaw = 0;
      }
    }
    if (!r.sit) {
      const sp = (run ? 3.2 : 1.8) * mag;
      r.lx += lvx * sp * dt; r.lz += lvz * sp * dt;
      if (mag > 0.05) r.lyaw = Math.atan2(lvx, lvz);
      const rows = r.lz > ROWS[0] - 0.45 && r.lz < ROWS[ROWS.length - 1] + 0.45;
      const xmax = rows ? 0.36 : 1.5, xmin = !rows && pl.gate && pl.door > 0.85 && Math.abs(r.lz - DOOR_Z) < 0.75 ? -2.0 : -xmax;
      r.lx = clamp(r.lx, xmin, xmax); r.lz = clamp(r.lz, Z0 + 0.8, Z1 - 1.4);
      // ドアから階段へ降りる
      if (pl.gate && pl.door > 0.85 && !rows && Math.abs(r.lz - DOOR_Z) < 0.75 && (r.lx < -1.85 || (r.lx < -1.3 && mag > 0.05 && lvx < -0.3))) {
        const w = this.toWorld(pl, -R - 0.6, FLOOR + 0.05, DOOR_Z, _v);
        P.pos.copy(w); P.vel.set(0, 0, 0); P.yaw = pl.yaw - Math.PI / 2; P.onGround = true;
        this.ride = null; this.prompt = null; this.exitLock = true;
        GM.toast(`${this.ports[pl.at].name}で降りた`, 2);
        return false;
      }
    }
    this.placeRider();
    return true;
  }
  jump() {
    const GM = this.GM, P = GM.P, pl = this.ride.pl;
    const w = this.toWorld(pl, -R - 2.5, FLOOR + 0.5, DOOR_Z, _v);
    P.pos.copy(w); P.vel.copy(pl.vel).multiplyScalar(0.18);
    P.vel.x -= Math.cos(pl.yaw) * 5; P.vel.z += Math.sin(pl.yaw) * 5; // 右（機体の -X）へ
    P.onGround = false; this.ride = null; this.prompt = null;
    GM.toast(GM.touch ? '飛び降りた！ 「ジャンプ」でパラシュート' : '飛び降りた！ Space でパラシュート', 3);
  }
  placeRider() {
    const r = this.ride, P = this.GM.P, pl = r.pl;
    this.toWorld(pl, r.lx, FLOOR, r.lz, P.pos);
    P.yaw = r.lyaw + pl.yaw; P.vel.set(0, 0, 0); P.onGround = true;
    const ps = P.person; ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw;
  }
  rideTick() {
    const r = this.ride, pl = r.pl, GM = this.GM, touch = GM.touch;
    this.placeRider();
    const E = touch ? '「入る」' : 'E', to = this.ports[pl.to].name;
    // 着いた
    if (pl.gate && !r.arrived && pl.at !== r.from && r.from !== undefined) { r.arrived = true; GM.banner(this.ports[pl.at].name, `${this.ports[pl.at].name}に到着`, 'small'); GM.beep(880); setTimeout(() => GM.beep(660), 180); }
    if (r.from === undefined) r.from = pl.gate ? pl.at : -1;
    if (!pl.gate) { r.from = -1; r.arrived = false; }
    const nearDoor = Math.abs(r.lz - DOOR_Z) < 0.75 && r.lx < -1.1;
    let text;
    if (pl.gate) text = pl.door > 0.5 ? (pl.leftIn > 15 && r.arrived ? `${this.ports[pl.at].name}　ドアから降りられます` : `${this.ports[pl.at].name}　${to}行き　まもなく出発　${r.sit ? `${E}: 立つ` : `${E}: 座る`}`) : `${to}行き　出発します`;
    else if (nearDoor && pl.alt > 30) text = `${E}: ドアから飛び降りる（パラシュート）　高度 ${Math.round(pl.alt)}m`;
    else text = `${to}行き　高度 ${Math.round(pl.alt)}m　${Math.round(pl.speed * 3.6)}km/h　${r.sit ? `${E}: 立つ` : `${E}: 座る`}`;
    this.prompt = { text, ride: true, label: nearDoor && !pl.gate ? '飛ぶ' : r.sit ? '立つ' : '座る' };
  }
  // 外からの視点（視点切り替え）: 機体のまわりを回るカメラの中心と距離
  camTarget() { const pl = this.ride.pl; return { x: pl.pos.x, y: pl.pos.y + CY, z: pl.pos.z, dist: 52 }; }
  clampCam(p) {
    if (!this.ride) return false;
    const pl = this.ride.pl;
    _q.copy(pl.q).invert();
    _v.copy(p).sub(pl.pos).applyQuaternion(_q);
    _v.x = clamp(_v.x, -1.6, 1.6); _v.y = clamp(_v.y, FLOOR + 0.35, FLOOR + 2.3); _v.z = clamp(_v.z, Z0 + 0.4, Z1 - 0.6);
    p.copy(_v.applyQuaternion(pl.q).add(pl.pos));
    return true;
  }
  // オンライン: 乗っている機体と機内の位置（ほかの人の画面で同じ機体の中に置く）
  netTag() { const r = this.ride; return r ? [r.pl.j, Math.round(r.lx * 100) / 100, Math.round(r.lz * 100) / 100, Math.round(r.lyaw * 100) / 100, r.sit ? 1 : 0] : null; }
  remotePlace(tag, ps) {
    if (!Array.isArray(tag) || tag.length < 5) return false;
    const pl = this.planes[tag[0] | 0]; if (!pl || ![tag[1], tag[2], tag[3]].every(Number.isFinite)) return false;
    this.toWorld(pl, clamp(tag[1], -2, 2), FLOOR, clamp(tag[2], Z0, Z1), _v);
    ps.x = _v.x; ps.y = _v.y; ps.z = _v.z; ps.yaw = pl.yaw + tag[3]; ps.sit = tag[4] ? 1 : 0;
    return true;
  }
  // 乗客（近い機体だけ）
  draw(crowd, camPos) { for (const pl of this.planes) if (pl.m.group.visible && pl.pos.distanceToSquared(camPos) < 160 * 160) this.drawPas(pl, crowd); }
  // 乗客（座っている人）
  drawPas(pl, crowd) {
    if (!pl.pas) {
      const rr = mulberry(pl.j * 7919 + 13);
      pl.pas = [];
      for (let i = 0; i < ROWS.length; i++) for (const x of SEAT_X) {
        if (rr() > 0.33) continue;
        const p = makePerson(randomLook(rr)); p.lx = x; p.lz = ROWS[i] + 0.06; p.sit = 1; p.hands = 0; p.speed = 0;
        if (rr() < 0.3) p.phone = 1;
        pl.pas.push(p);
      }
    }
    for (const p of pl.pas) {
      this.toWorld(pl, p.lx, FLOOR, p.lz, _v);
      p.x = _v.x; p.y = _v.y; p.z = _v.z; p.yaw = pl.yaw;
      stepAnim(p, 0); crowd.add(p);
    }
  }
  // 地図: 空港・航路・飛んでいる機体
  mapDraw(c, s, blip, photo = false) { // photo: 航空写真の上（滑走路は写っている）
    const N = this.ports.length;
    c.save(); c.strokeStyle = 'rgba(160,220,255,0.55)'; c.lineWidth = Math.max(2, 2 / s); c.setLineDash([18 / s, 14 / s]);
    for (let i = 0; i < N; i++) { const L = this.legs[i]; c.beginPath(); for (let k = 0; k <= 40; k++) { const q = L.curve.getPointAt(k / 40); if (k) c.lineTo(q.x, q.z); else c.moveTo(q.x, q.z); } c.stroke(); }
    c.restore();
    // 滑走路と誘導路（幅は実際の m）
    c.save(); c.lineCap = 'butt';
    if (!photo) for (const ap of this.ports) for (const [v, hw, u0, u1, col] of [[RW_V, RW_HW, -RW_U, RW_U, 'rgba(70,74,80,0.95)'], [TW_V, TW_HW, -RW_U, 1230, 'rgba(90,94,100,0.9)']]) {
      const [x0, z0] = this.w2(ap, u0, v), [x1, z1] = this.w2(ap, u1, v);
      c.strokeStyle = col; c.lineWidth = Math.max(hw * 2, 2 / s); c.beginPath(); c.moveTo(x0, z0); c.lineTo(x1, z1); c.stroke();
    }
    c.restore();
    for (const ap of this.ports) { const [x, z] = this.w2(ap, (TERM.u0 + TERM.u1) / 2, TERM.v0); blip(x, z, '#9fdcff', 9, '✈'); }
    for (const pl of this.planes) if (!pl.gate) blip(pl.pos.x, pl.pos.z, '#ffffff', 4);
  }
}
