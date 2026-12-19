// 空港と旅客機（空の旅）。島のまわりの海に、人工島の空港が 4 つ。どれも岸の幹線道路の端から橋でつながる。
// 旅客機は時計（ラジオと同じ。オンラインはホストに合わせた時計）で決まる時刻表どおりに島をひと回りするので、
// だれの画面でも同じ所を飛ぶ（メッセージはいらない）。乗っている人だけ m.ar（機体の番号と機内の位置）を送る。
// 乗り方は電車と同じ: 止まっている旅客機の階段を上がってドアへ。中を歩いて座れる。飛んでいる間はドアから飛び降りられる。
// 軽さ: 空港の見た目は空港ごとに 1 つのグループ（遠いと描かない）、座席は InstancedMesh、機体の位置は時刻から計算するだけ（物理なし）。
import * as THREE from 'three';
import { G, segExists, lineClass, coastDist, heightAt, cliffK, SEA_Y, groundHooks, floorHooks } from './world.js';
import { makeStatic } from './chunks.js';
import { clamp } from './noise.js';
import { makePerson, randomLook, stepAnim } from './human.js';

const V = THREE.Vector3;
export const PY = SEA_Y + 4.5;                 // 空港の地面（海面の 4.5m 上）
const PLAT_L = 2500, PLAT_HW = 300;            // 人工島の長さ・半分の幅
const BR_HW = 9.3;                             // 橋の半分の幅（車道＋歩道）
const RW_V = -40, RW_HW = 23;                  // 滑走路の中心（横）と半分の幅
const GATE = 330;                              // 人工島のはしから、止まる所まで
const TERM = { u0: 30, u1: 230, v0: 40, v1: 130, h: 17 }; // ターミナルビル
// 機体（ローカル: +Z 前、+X 左、+Y 上。原点は機体の真下の地面）
const R = 2.1, CY = 3.6, FLOOR = 2.6, DOOR_Z = 11, Z0 = -15, Z1 = 14;
const STAIR_L = 6.0;
const ROWS = []; for (let r = 0; r < 22; r++) ROWS.push(-12.3 + r * 0.92);
const SEAT_X = [1.25, 0.72, -0.72, -1.25];
// 時刻表
const S_GATE = 60, CRU = 900, VC = 330;        // 空港にいる時間・巡航の高さ・巡航の速さ
const NAMES = { E: 'イーストベイ空港', N: 'ノースポート空港', W: 'ウエストサンズ空港', S: 'サウスケープ空港' };
const COLS = { E: 0x1f6fd0, N: 0xd0342c, W: 0x18a058, S: 0xf0a020 };

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- 空港の場所（幹線道路が海へ出る所）
// dir: N/S は南北の幹線（x 一定）、E/W は東西の幹線（z 一定）を、島の中心から外へたどって道が終わる所
function findSite(key) {
  const [a, sg] = { N: [0, 1], S: [0, -1], E: [1, 1], W: [1, -1] }[key];
  let best = null;
  for (let i = -96; i <= 96; i += 6) {
    if (lineClass(i) !== 0) continue;
    let last = null;
    for (let n = 0; n < 400; n++) { const kk = sg > 0 ? n : -n - 1; if (!segExists(a, i, kk)) break; last = kk; }
    if (last === null) continue;
    const endS = sg > 0 ? (last + 1) * G : last * G, L = i * G;
    const pt = (s, v = 0) => (a === 0 ? [L + v, s] : [s, L + v]);
    const [ex, ez] = pt(endS);
    if (cliffK(ex, ez) > 0.1) continue;
    let o = null;
    for (let d = 0; d < 1500; d += 10) { const [x, z] = pt(endS + sg * d); if (coastDist(x, z) < -120) { o = d; break; } }
    if (o === null || o > 900) continue;
    const u0 = o + 120;
    let ok = true;
    for (let u = 0; u <= PLAT_L && ok; u += 100) for (let v = -PLAT_HW - 60; v <= PLAT_HW + 60; v += 60) {
      const [x, z] = pt(endS + sg * (u0 + u), v); if (coastDist(x, z) > -50) { ok = false; break; }
    }
    if (!ok) continue;
    const score = Math.abs(i) + o * 0.05;
    if (!best || score < best.score) best = { score, ex, ez, u0, ux: a === 0 ? 0 : sg, uz: a === 0 ? sg : 0 };
  }
  return best;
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

// ---------------------------------------------------------------- 文字の看板
function signTex(text, sub, col) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
  const x = cv.getContext('2d');
  x.fillStyle = '#10151f'; x.fillRect(0, 0, 1024, 256);
  x.fillStyle = '#' + col.toString(16).padStart(6, '0'); x.fillRect(0, 0, 1024, 18); x.fillRect(0, 238, 1024, 18);
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '110px "Dela Gothic One", "Hiragino Sans", "Yu Gothic", sans-serif'; x.fillText(text, 512, 112, 980);
  x.font = '700 44px "Chakra Petch", sans-serif'; x.fillText(sub, 512, 200, 980);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
let RW_TEX = null;
function runwayTex() {
  if (RW_TEX) return RW_TEX;
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256;
  const x = cv.getContext('2d');
  x.fillStyle = '#2a2c30'; x.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; x.fillRect(Math.random() * 128, Math.random() * 256, 2, 2); }
  x.fillStyle = '#e8e8e2'; x.fillRect(3, 0, 3, 256); x.fillRect(122, 0, 3, 256); x.fillRect(62, 0, 4, 120);
  RW_TEX = new THREE.CanvasTexture(cv); RW_TEX.wrapT = THREE.RepeatWrapping; RW_TEX.colorSpace = THREE.SRGBColorSpace; RW_TEX.anisotropy = 8;
  return RW_TEX;
}

// ---------------------------------------------------------------- 本体
const _v = new V(), _w = new V(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _m = new THREE.Matrix4();
export class Airways {
  constructor(GM) {
    this.GM = GM;
    this.ride = null; this.prompt = null; this.off = 0; this.told = new Set();
    this.ports = [];
    for (const k of ['E', 'N', 'W', 'S']) {
      const s = findSite(k); if (!s) continue;
      const vx = s.uz, vz = -s.ux; // 左（+u を向いたとき）
      const ap = { key: k, name: NAMES[k], col: COLS[k], ox: s.ex, oz: s.ez, ux: s.ux, uz: s.uz, vx, vz, u0: s.u0, y0: heightAt(s.ex, s.ez) };
      // 橋の高さ（10m ごと）: 道の端の高さから空港の高さへ。地面より下にはしない
      ap.bh = [];
      for (let u = 0; u <= ap.u0 + 10; u += 10) {
        const t = clamp(u / ap.u0, 0, 1), k2 = t * t * (3 - 2 * t);
        const [x, z] = this.w2(ap, u, 0);
        ap.bh.push(Math.max(ap.y0 + (PY - ap.y0) * k2, heightAt(x, z) + 0.4));
      }
      // 当たりを調べる箱（x,z）
      const cs = [[-5, -PLAT_HW - 20], [-5, PLAT_HW + 20], [ap.u0 + PLAT_L + 5, -PLAT_HW - 20], [ap.u0 + PLAT_L + 5, PLAT_HW + 20]].map(([u, v]) => this.w2(ap, u, v));
      ap.x0 = Math.min(...cs.map((c) => c[0])); ap.x1 = Math.max(...cs.map((c) => c[0])); ap.z0 = Math.min(...cs.map((c) => c[1])); ap.z1 = Math.max(...cs.map((c) => c[1]));
      ap.cx = (ap.x0 + ap.x1) / 2; ap.cz = (ap.z0 + ap.z1) / 2;
      this.ports.push(ap);
    }
    // 島をまわる順（角度の順）
    this.ports.sort((a, b) => Math.atan2(a.cz, a.cx) - Math.atan2(b.cz, b.cx));
    this.ports.forEach((ap, i) => { ap.i = i; });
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
    // 機体: 空港の数 × 2（半分ずつずらす）
    this.planes = [];
    for (let j = 0; j < N * 2; j++) {
      const col = this.ports[(j >> 1) % N].col;
      const m = buildAirliner(col, { cabin: true });
      m.group.visible = false; GM.scene.add(m.group);
      this.planes.push({ j, m, pos: new V(), q: new THREE.Quaternion(), yaw: 0, vel: new V(), speed: 0, at: 0, to: 1, gate: false, door: 0, alt: 0, pas: null, lt: 0 });
    }
    // 空港の見た目と当たり
    for (const ap of this.ports) this.buildPort(ap);
    // 面: 車（groundHooks）と人（floorHooks）
    const GI = { h: 0, surf: 1, onRoad: true, roadM: -1, u: 0, wild: 0, nx: 0, ny: 1, nz: 0 };
    groundHooks.push((x, z, y, normal) => {
      const s = this.surfAt(x, z); if (!s) return null;
      if (y !== undefined && y < s.h - 2.5) return null;
      GI.h = s.h; GI.surf = s.bridge ? 0 : s.run ? 0 : 1; GI.onRoad = true;
      if (normal) { GI.nx = s.nx; GI.ny = s.ny; GI.nz = s.nz; } else { GI.nx = 0; GI.ny = 1; GI.nz = 0; }
      return GI;
    });
    floorHooks.push((x, z, y) => {
      const st = this.stairAt(x, z, y); if (st !== null) return st;
      const s = this.surfAt(x, z); if (!s || y < s.h - 1.5) return null;
      return s.h;
    });
  }
  // 空港の座標（u: 道の端から沖へ、v: 左）→ ワールド
  w2(ap, u, v) { return [ap.ox + ap.ux * u + ap.vx * v, ap.oz + ap.uz * u + ap.vz * v]; }
  w3(ap, u, v, y) { const [x, z] = this.w2(ap, u, v); return new V(x, y, z); }
  loc(ap, x, z) { const dx = x - ap.ox, dz = z - ap.oz; return [dx * ap.ux + dz * ap.uz, dx * ap.vx + dz * ap.vz]; }
  portAt(x, z) { for (const ap of this.ports) if (x >= ap.x0 && x <= ap.x1 && z >= ap.z0 && z <= ap.z1) return ap; return null; }
  // 橋と人工島の上面
  surfAt(x, z) {
    const ap = this.portAt(x, z); if (!ap) return null;
    const [u, v] = this.loc(ap, x, z);
    const S = this._s || (this._s = { h: 0, nx: 0, ny: 1, nz: 0, bridge: false, run: false, ap: null });
    S.ap = ap;
    if (u >= ap.u0 && u <= ap.u0 + PLAT_L && Math.abs(v) <= PLAT_HW) { S.h = PY; S.nx = 0; S.ny = 1; S.nz = 0; S.bridge = false; S.run = Math.abs(v - RW_V) < RW_HW; return S; }
    if (u >= -2 && u < ap.u0 && Math.abs(v) <= BR_HW) {
      const f = Math.max(0, u) / 10, i = Math.min(ap.bh.length - 2, Math.floor(f)), t = f - i;
      const h = ap.bh[i] + (ap.bh[i + 1] - ap.bh[i]) * t, sl = (ap.bh[i + 1] - ap.bh[i]) / 10;
      const il = 1 / Math.sqrt(1 + sl * sl);
      S.h = h; S.nx = -sl * ap.ux * il; S.ny = il; S.nz = -sl * ap.uz * il; S.bridge = true; S.run = false;
      return S;
    }
    return null;
  }
  // 乗りこみの階段（ゲートの機体のドアから横へ）
  stairAt(x, z, y) {
    const ap = this.portAt(x, z); if (!ap) return null;
    const [u, v] = this.loc(ap, x, z);
    const du = u - (ap.u0 + GATE - DOOR_Z), dv = v - (RW_V + R + 0.15);
    if (Math.abs(du) > 0.95 || dv < -0.25 || dv > STAIR_L) return null;
    const h = PY + FLOOR * (1 - clamp(dv / STAIR_L, 0, 1));
    return y > h - 1.0 ? h : null;
  }

  // ------------------------------------------------------------ 空港の見た目
  buildPort(ap) {
    const GM = this.GM, g = new THREE.Group(), M = mats();
    const yaw = Math.atan2(ap.ux, ap.uz);
    // g のローカル: +Z = u（沖）、+X = v（左）。原点 = 道の端
    g.position.set(ap.ox, 0, ap.oz); g.rotation.y = yaw;
    const conc = new THREE.MeshStandardMaterial({ color: 0x6c7074, roughness: 0.92 });
    const wall = new THREE.MeshStandardMaterial({ color: 0x6d6a62, roughness: 0.95 });
    const asph = new THREE.MeshStandardMaterial({ color: 0x45484d, roughness: 0.88 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x5f87a8, roughness: 0.08, metalness: 0.75 });
    const roof = new THREE.MeshStandardMaterial({ color: 0xe8e9ea, roughness: 0.5, metalness: 0.3 });
    const add = (w, h, l, x, y, z, mat, rx = 0, sh = true) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = sh; m.receiveShadow = true; g.add(m); return m; };
    // 人工島（岸壁）と上面
    add(PLAT_HW * 2, 14, PLAT_L, 0, PY - 7.02, ap.u0 + PLAT_L / 2, wall, 0, false);
    add(PLAT_HW * 2 - 2, 0.1, PLAT_L - 2, 0, PY - 0.03, ap.u0 + PLAT_L / 2, conc, 0, false);
    // 滑走路
    const rw = new THREE.Mesh(new THREE.PlaneGeometry(RW_HW * 2, PLAT_L - 120).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: runwayTex(), roughness: 0.85 }));
    rw.material.map = runwayTex().clone(); rw.material.map.repeat.set(1, (PLAT_L - 120) / 60); rw.material.map.needsUpdate = true;
    rw.position.set(RW_V, PY + 0.02, ap.u0 + PLAT_L / 2 + 40); rw.receiveShadow = true; g.add(rw);
    const stripe = new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.6 });
    for (const e of [ap.u0 + 125, ap.u0 + PLAT_L - 45]) for (let k = -5; k <= 5; k++) if (k) add(2, 0.04, 26, RW_V + k * 3.6, PY + 0.04, e, stripe, 0, false);
    // 駐機場（ターミナルの前）
    add(210, 0.06, 230, 60, PY + 0.01, ap.u0 + 140, asph, 0, false);
    // 誘導灯（滑走路のふち。光源なしの光る箱を 1 つの InstancedMesh で）
    const n = Math.floor((PLAT_L - 140) / 50) * 2;
    const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.25, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.0, 1.4), toneMapped: false }), n);
    let li = 0; const mm = new THREE.Matrix4();
    for (let u = ap.u0 + 120; li < n; u += 50) for (const s of [-1, 1]) if (li < n) lights.setMatrixAt(li++, mm.makeTranslation(RW_V + s * (RW_HW + 1), PY + 0.15, u));
    g.add(lights);
    // 橋（10m ごとの板・柱・手すり）
    for (let i = 0; i < ap.bh.length - 1; i++) {
      const u = i * 10 + 5; if (u > ap.u0) break;
      const h = (ap.bh[i] + ap.bh[i + 1]) / 2, sl = Math.atan2(ap.bh[i + 1] - ap.bh[i], 10);
      add(BR_HW * 2, 1.2, 10.3, 0, h - 0.6, u, conc, -sl, false);
      if (i % 4 === 0) { const [x, z] = this.w2(ap, u, 0); const gh = Math.min(heightAt(x, z), SEA_Y - 8); const ph = h - gh; if (ph > 1.5) for (const s of [-1, 1]) add(1.6, ph, 1.6, s * (BR_HW - 2.5), gh + ph / 2 - 0.6, u, wall, 0, false); }
      for (const s of [-1, 1]) add(0.25, 1.0, 10.3, s * (BR_HW - 0.15), h + 0.5, u, roof, -sl, false);
    }
    // ターミナル（ガラスの箱と屋根）・管制塔・看板
    const tw = TERM.v1 - TERM.v0, tl = TERM.u1 - TERM.u0, tvc = (TERM.v0 + TERM.v1) / 2, tuc = ap.u0 + (TERM.u0 + TERM.u1) / 2;
    add(tw, TERM.h, tl, tvc, PY + TERM.h / 2, tuc, glass);
    add(tw + 10, 1.2, tl + 10, tvc, PY + TERM.h + 0.6, tuc, roof);
    for (let k = 0; k < 9; k++) add(0.6, TERM.h, 0.6, TERM.v0 - 0.3, PY + TERM.h / 2, ap.u0 + TERM.u0 + 10 + k * 22.5, roof, 0, false);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(64, 16), new THREE.MeshBasicMaterial({ map: signTex(ap.name, 'AIRPORT', ap.col), toneMapped: false }));
    sign.position.set(TERM.v0 - 0.5, PY + TERM.h + 9.5, tuc); sign.rotation.y = -Math.PI / 2; g.add(sign);
    add(1, 9, 64, TERM.v0, PY + TERM.h + 5, tuc, roof, 0, false);
    const tx = TERM.v1 + 30, tz = ap.u0 + 280;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 38, 16), roof); tower.position.set(tx, PY + 19, tz); tower.castShadow = true; g.add(tower);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 5, 5.5, 12), glass); cab.position.set(tx, PY + 40.5, tz); g.add(cab);
    const cr = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 1, 12), roof); cr.position.set(tx, PY + 43.7, tz); g.add(cr);
    // 乗りこみの階段車（ゲートの機体のドアの横）
    const sv = RW_V + R + 0.15, su = ap.u0 + GATE - DOOR_Z;
    const sa = Math.atan2(FLOOR, STAIR_L);
    const steps = new THREE.Mesh(new THREE.BoxGeometry(STAIR_L / Math.cos(sa), 0.2, 1.8), roof);
    steps.position.set(sv + STAIR_L / 2, PY + FLOOR / 2, su); steps.rotation.z = -sa; g.add(steps);
    for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(STAIR_L / Math.cos(sa), 0.08, 0.08), M.dark); r.position.set(sv + STAIR_L / 2, PY + FLOOR / 2 + 1.0, su + s * 0.9); r.rotation.z = -sa; g.add(r); }
    add(2.4, 1.3, 4.5, sv + STAIR_L + 1.5, PY + 0.75, su, new THREE.MeshStandardMaterial({ color: ap.col, roughness: 0.5 }));
    GM.scene.add(g); ap.g = g;
    // 当たり（ターミナル・管制塔・階段車）: 箱が重なる街区すべてに入れる
    const yw = Math.atan2(ap.ux, ap.uz);
    const put = (u, v, y, hu, hv, hy) => {
      const [x, z] = this.w2(ap, u, v);
      const st = makeStatic(x, y, z, hv, hy, hu, yw, { building: true, friction: 0.5, owner: this });
      const ch = GM.chunks;
      for (let cx = Math.floor(st.minX / G); cx <= Math.floor(st.maxX / G); cx++) for (let cz = Math.floor(st.minZ / G); cz <= Math.floor(st.maxZ / G); cz++) {
        const k = ch.key(cx, cz); let l = ch.foreign.get(k); if (!l) ch.foreign.set(k, l = []); l.push(st);
      }
    };
    put(tuc, tvc, PY + TERM.h / 2, tl / 2, tw / 2, TERM.h / 2);
    put(tz, tx, PY + 22, 4, 4, 22);
    put(su, sv + STAIR_L + 1.5, PY + 0.75, 2.25, 1.2, 0.75);
  }

  // ------------------------------------------------------------ 道すじ
  makeLeg(A, B) {
    const pts = [], sp = [];
    const p = (ap, u, y, v) => { pts.push(this.w3(ap, ap.u0 + GATE + u, RW_V, y)); sp.push(v); };
    p(A, 0, PY, 0); p(A, 1100, PY, 80); p(A, 2600, PY + 110, 105); p(A, 4600, PY + 400, 165); p(A, 6500, PY + CRU, -1);
    p(B, 9000, PY + CRU, -1); p(B, 6400, PY + 470, 150); p(B, 4300, PY + 210, 100); p(B, 1700, PY, 72); p(B, 450, PY, 28); p(B, 0, PY, 9);
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const n = pts.length - 1, est = pts.reduce((s, q, i) => s + (i ? q.distanceTo(pts[i - 1]) : 0), 0);
    const per = Math.max(20, Math.ceil(est / 12 / n)), div = per * n;
    curve.arcLengthDivisions = div;
    const lens = curve.getLengths(div);
    const s = pts.map((_, i) => lens[i * per]);
    return { A, B, curve, len: lens[div], s, sp0: sp, v: sp.slice(), t: [], tot: 0 };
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
    const tau = t + (j & 1) * slot / 2 + 1e6 * slot;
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
      const [x, z] = this.w2(ap, ap.u0 + GATE, RW_V);
      const y0 = Math.atan2(-ap.ux, -ap.uz), r = ph.r;
      const k = clamp((r - 45) / 12, 0, 1); yaw = y0 + Math.PI * (k * k * (3 - 2 * k));
      pl.door = r < 3 ? 0 : r < 6 ? (r - 3) / 3 : r < 42 ? 1 : r < 45 ? 1 - (r - 42) / 3 : 0;
      pl.pos.set(x, PY, z); y = PY; pl.gearK = 1;
      pl.leftIn = 57 - r; // 出発まで
    } else {
      const L = ph.L, tau = ph.r * L.tot / this.T;
      const q = this.legAt(L, tau);
      const u = q.s / L.len;
      L.curve.getPointAt(u, pl.pos);
      if (pl.pos.y < PY) pl.pos.y = PY; else if (pl.pos.y > PY + CRU + 60) pl.pos.y = PY + CRU + 60;
      const tg = L.curve.getTangentAt(u, _v);
      yaw = Math.atan2(tg.x, tg.z);
      const air = pl.pos.y > PY + 0.5;
      pitch = air ? Math.asin(clamp(tg.y, -1, 1)) + 0.05 : 0;
      if (air) {
        const u2 = Math.min(1, u + 60 / L.len), t2 = L.curve.getTangentAt(u2, _w);
        let dy = Math.atan2(t2.x, t2.z) - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        roll = -clamp(Math.atan(q.v * q.v * (dy / 60) / 9.81), -0.5, 0.5);
      }
      speed = q.v; pl.door = 0; y = pl.pos.y;
      pl.gearK = clamp((PY + 180 - y) / 50, 0, 1);
      pl.leftIn = 0; pl.tau = tau; pl.L = L;
    }
    pl.yaw = yaw; pl.pitch = pitch; pl.roll = roll; pl.speed = speed; pl.alt = y - PY;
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
      g.visible = d < 14000;
      if (!g.visible) continue;
      g.position.copy(pl.pos); g.quaternion.copy(pl.q);
      pl.m.gear.visible = pl.gearK > 0.02; pl.m.gear.scale.y = Math.max(0.02, pl.gearK);
      pl.m.door.position.z = DOOR_Z + pl.door * 1.05; pl.m.door.position.x = -R - 0.02 - pl.door * 0.12;
      pl.m.strobe.emissiveIntensity = (t % 1.3) < 0.08 ? 6 : 0;
      pl.m.headMat.emissiveIntensity = pl.alt < 300 && !pl.gate ? 3 : 0;
    }
    // 乗っている
    if (this.ride) this.rideTick();
    else if (!P.car && !P.mech && !P.pass && !P.dead) this.footInteract(dt);
    else this.prompt = null;
    // 空港に来た
    const ap = this.portAt(P.pos.x, P.pos.z);
    if (ap && !this.told.has(ap.key) && !this.ride) { this.told.add(ap.key); GM.banner(ap.name, '旅客機で島のほかの空港へ行けます', 'small'); }
    if (!ap) this.told.clear();
  }
  // 地上: 乗りこみ・ゲートの案内・動いている機体にぶつかる
  footInteract() {
    const GM = this.GM, P = GM.P;
    this.prompt = null;
    const ap = this.portAt(P.pos.x, P.pos.z); if (!ap) return;
    const [u, v] = this.loc(ap, P.pos.x, P.pos.z);
    if (u < ap.u0) return;
    // ゲートの機体
    const pl = this.planes.find((p) => p.gate && p.at === ap.i);
    const touch = GM.touch;
    const du = u - (ap.u0 + GATE - DOOR_Z), dv = v - (RW_V + R + 0.15);
    if (pl && pl.door > 0.85 && Math.abs(du) < 0.9 && dv < 0.7 && dv > -0.4 && P.pos.y > PY + FLOOR - 0.7) {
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
      const tau = this.clock() + par * this.slot / 2 + 1e6 * this.slot, r = tau % this.slot;
      if (r >= 6 && r < 42) { board = true; wait = Math.min(wait, 42 - r); } else wait = Math.min(wait, r < 6 ? 6 - r : this.slot - r + 6);
    }
    const mmss = (s) => `${Math.floor(s / 60)}分${String(Math.floor(s % 60)).padStart(2, '0')}秒`;
    const nearGate = Math.hypot(du, dv - STAIR_L / 2) < 60;
    if (nearGate || u < ap.u0 + TERM.u1 + 40) this.prompt = { text: board ? `${to}行き　搭乗中（あと ${mmss(wait)}）　階段を上がってドアへ` : `${ap.name}　次の${to}行きは あと ${mmss(wait)}（滑走路のはしの階段から乗る）`, ride: false };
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
    // 早送り（ひとりのときだけ。座って飛んでいる間）
    if (skip && r.sit && !pl.gate && !(GM.net && GM.net.on) && pl.L) {
      const L = pl.L, target = L.t[7] - 5;
      if (pl.tau < target) { this.off += (target - pl.tau) * this.T / L.tot; GM.toast('まもなく着陸します', 2); }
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
        this.ride = null; this.prompt = null;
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
    else text = `${to}行き　高度 ${Math.round(pl.alt)}m　${Math.round(pl.speed * 3.6)}km/h　${r.sit ? `${E}: 立つ${!(GM.net && GM.net.on) ? `　${touch ? '「ジャンプ」' : 'Space'}: 着陸まで飛ばす` : ''}` : `${E}: 座る`}`;
    this.prompt = { text, ride: true, label: nearDoor && !pl.gate ? '飛ぶ' : r.sit ? '立つ' : '座る' };
  }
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
  mapDraw(c, s, blip) {
    const N = this.ports.length;
    c.save(); c.strokeStyle = 'rgba(160,220,255,0.55)'; c.lineWidth = Math.max(2, 2 / s); c.setLineDash([18 / s, 14 / s]);
    for (let i = 0; i < N; i++) { const L = this.legs[i]; c.beginPath(); for (let k = 0; k <= 40; k++) { const q = L.curve.getPointAt(k / 40); if (k) c.lineTo(q.x, q.z); else c.moveTo(q.x, q.z); } c.stroke(); }
    c.restore();
    for (const ap of this.ports) { const [x, z] = this.w2(ap, ap.u0 + PLAT_L / 2, 0); blip(x, z, '#9fdcff', 9, '✈'); }
    for (const pl of this.planes) if (!pl.gate) blip(pl.pos.x, pl.pos.z, '#ffffff', 4);
  }
}
