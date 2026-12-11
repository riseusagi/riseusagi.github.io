// 鉄道: 高架の「セントラル線」と地下鉄「メトロ1号線」。駅（ホーム・階段・地下の駅）と、中を歩ける電車
// 線路は幹線道路（a,i）の真上・真下を通る。s は道路に沿った座標
import * as THREE from 'three';
import { G, lineCenter, lineSlope, baseHeight, urban, coastDist, cellInfo, ROADS, lineClass, CURB, smoothHeightAt, floorHooks, placeName, streetName } from './world.js';
import { MeshBuilder } from './meshbuilder.js';
import { makeStatic } from './chunks.js';
import { hash01, clamp, smooth } from './noise.js';
import { makePerson, randomLook, stepAnim } from './human.js';

const TAU = Math.PI * 2;
const CAR_L = 20, CAR_GAP = 0.8, NCAR = 3, CAR_HW = 1.45, FLOOR = 1.1;
const TRAIN_L = NCAR * CAR_L + (NCAR - 1) * CAR_GAP;
const DOORS = [-6.5, 0, 6.5], DOOR_HW = 0.65;
const TRACK = 2.2, PLAT0 = 3.75;
const SEC = 400; // 見た目と当たり判定を作る区間の長さ
const CENTRAL = 'セントラル';

export const LINES = [
  { id: 0, name: 'セントラル線', a: 1, i: 0, elev: true, col: [0.12, 0.62, 0.32], seat: [0.18, 0.45, 0.3], hex: '#2fb565' },
  { id: 1, name: 'メトロ1号線', a: 0, i: 0, elev: false, col: [0.95, 0.5, 0.1], seat: [0.75, 0.25, 0.18], hex: '#ff8a1e' },
];

// ---------------------------------------------------------------- 線の形
const _f = { x: 0, z: 0, tx: 0, tz: 1, rx: 1, rz: 0 };
export function frame(L, s, o = _f) {
  lineCenter(L.a, L.i, s, o);
  const sl = lineSlope(L.a, L.i, s), inv = 1 / Math.sqrt(1 + sl * sl);
  if (L.a === 0) { o.tx = sl * inv; o.tz = inv; } else { o.tx = inv; o.tz = sl * inv; }
  o.rx = -o.tz; o.rz = o.tx; // +s へ進むときの右
  return o;
}
function roadY(L, s) { const f = frame(L, s, {}); return baseHeight(f.x, f.z, urban(f.x, f.z)) + 0.03; }
// レールの上面の高さ（道路の高さをならして、高架なら上・地下なら下）
export function railY(L, s) {
  const k = Math.floor(s / 10), t = s / 10 - k;
  return railYk(L, k) * (1 - t) + railYk(L, k + 1) * t;
}
function railYk(L, k) {
  let v = L.yc.get(k);
  if (v === undefined) {
    const ss = k * 10;
    let sum = 0, w = 0;
    for (const d of [-90, -60, -30, 0, 30, 60, 90]) { const ww = 1 - Math.abs(d) / 120; sum += roadY(L, ss + d) * ww; w += ww; }
    v = sum / w + (L.elev ? 9.5 : -13);
    if (L.elev) v = Math.max(v, roadY(L, ss) + 8.2);
    L.yc.set(k, v);
  }
  return v;
}
// 線の両側の街区
function sideCells(L, k) { return L.a === 1 ? [cellInfo(k, L.i - 1), cellInfo(k, L.i)] : [cellInfo(L.i - 1, k), cellInfo(L.i, k)]; }

const USED_NAMES = new Set();
function setupLine(L) {
  L.yc = new Map();
  const ok = (s) => { const f = frame(L, s, {}); return urban(f.x, f.z) > 0.27 && coastDist(f.x, f.z) > 650; };
  const scan = (sg) => { let last = 0, bad = 0; for (let s = 0; Math.abs(s) < 12000; s += sg * 100) { if (ok(s)) { bad = 0; last = s; } else if (++bad > 9) break; } return last; };
  const sA = scan(-1), sB = scan(1);
  // 駅: 中央（2 つの線の乗りかえ駅）から外へ約 900m ごと。両側に歩道のある街区があるところ
  const k0 = Math.ceil(sA / G) + 1, k1 = Math.floor(sB / G) - 2;
  const valid = (k) => { if (k < k0 || k > k1) return false; const [c0, c1] = sideCells(L, k); return c0.block && c1.block && !c0.park && !c1.park && c0.type >= 1 && c1.type >= 1; };
  let kc = null;
  for (const k of [0, -1, 1, -2, 2, -3]) if (valid(k)) { kc = k; break; }
  const ks = [];
  if (kc !== null) {
    ks.push(kc);
    for (const sg of [1, -1]) {
      let k = kc;
      for (;;) {
        const step = 8 + Math.floor(hash01(k, L.id, 71) * 3);
        let nk = null;
        for (let d = 0; d < 4; d++) { const c = k + sg * (step + d); if (valid(c)) { nk = c; break; } }
        if (nk === null) { if ((sg > 0 ? k + sg * step : k + sg * step) > k1 || k + sg * step < k0) break; k += sg * step; continue; }
        ks.push(nk); k = nk;
      }
    }
  }
  ks.sort((a, b) => a - b);
  const st = ks.map((k) => ({ s: k * G + G / 2, k }));
  const used = USED_NAMES;
  st.forEach((S, j) => {
    S.j = j;
    if (S.k === kc) { S.name = CENTRAL; return; }
    // その地区の名前。もう使われていたら交差する通りの名前
    const f = frame(L, S.s, {});
    const pn = placeName(f.x, f.z).name.split('・')[0];
    const cands = [pn];
    for (const kk of [S.k + 1, S.k, S.k + 2, S.k - 1]) cands.push(streetName(1 - L.a, kk));
    let nm = cands.find((c) => !used.has(c));
    if (!nm) nm = pn + '・' + ['ノース', 'サウス', 'イースト', 'ウエスト'][S.j % 4];
    used.add(nm); S.name = nm;
  });
  L.st = st;
  L.s0 = st.length ? st[0].s - 140 : 0; L.s1 = st.length ? st[st.length - 1].s + 140 : 0;
  L.ok = st.length >= 2;
}

// ---------------------------------------------------------------- 形を作る道具
function qf(mb, A, B, C, D, col, hx, hy, hz) {
  const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  if (nx * hx + ny * hy + nz * hz < 0) { nx = -nx; ny = -ny; nz = -nz; }
  mb.col = col;
  mb.face(A, B, C, D, nx, ny, nz, [0, 0, 1, 0, 1, 1, 0, 1]);
}
const P = (f, o, y) => [f.x + f.rx * o, y, f.z + f.rz * o];
// 線に沿った帯状の箱（f0→f1 の区間、横 oa..ob、高さ ya..yb）。faces: t 上 b 下 l 左(oa) r 右(ob)
function slab(mb, f0, f1, oa, ob, ya0, yb0, ya1, yb1, col, faces = 'tblr') {
  const tx = f1.x - f0.x, tz = f1.z - f0.z;
  if (faces.includes('t')) qf(mb, P(f0, oa, yb0), P(f0, ob, yb0), P(f1, ob, yb1), P(f1, oa, yb1), col, 0, 1, 0);
  if (faces.includes('b')) qf(mb, P(f0, oa, ya0), P(f0, ob, ya0), P(f1, ob, ya1), P(f1, oa, ya1), col, 0, -1, 0);
  if (faces.includes('l')) qf(mb, P(f0, oa, ya0), P(f1, oa, ya1), P(f1, oa, yb1), P(f0, oa, yb0), col, -f0.rx, 0, -f0.rz);
  if (faces.includes('r')) qf(mb, P(f0, ob, ya0), P(f1, ob, ya1), P(f1, ob, yb1), P(f0, ob, yb0), col, f0.rx, 0, f0.rz);
  void tx; void tz;
}
// 線の向きにそろえた箱（中心 o 横・s 縦の位置、半分の大きさ ho, hs）
function obox(mb, f, o, ds, ho, hs, y0, y1, col, faces = 'tlrfk') {
  const c = { x: f.x + f.rx * o + f.tx * ds, z: f.z + f.rz * o + f.tz * ds };
  const Q = (a, b, y) => [c.x + f.rx * a + f.tx * b, y, c.z + f.rz * a + f.tz * b];
  if (faces.includes('t')) qf(mb, Q(-ho, -hs, y1), Q(ho, -hs, y1), Q(ho, hs, y1), Q(-ho, hs, y1), col, 0, 1, 0);
  if (faces.includes('b')) qf(mb, Q(-ho, -hs, y0), Q(ho, -hs, y0), Q(ho, hs, y0), Q(-ho, hs, y0), col, 0, -1, 0);
  if (faces.includes('l')) qf(mb, Q(-ho, -hs, y0), Q(-ho, hs, y0), Q(-ho, hs, y1), Q(-ho, -hs, y1), col, -f.rx, 0, -f.rz);
  if (faces.includes('r')) qf(mb, Q(ho, -hs, y0), Q(ho, hs, y0), Q(ho, hs, y1), Q(ho, -hs, y1), col, f.rx, 0, f.rz);
  if (faces.includes('f')) qf(mb, Q(-ho, hs, y0), Q(ho, hs, y0), Q(ho, hs, y1), Q(-ho, hs, y1), col, f.tx, 0, f.tz);
  if (faces.includes('k')) qf(mb, Q(-ho, -hs, y0), Q(ho, -hs, y0), Q(ho, -hs, y1), Q(-ho, -hs, y1), col, -f.tx, 0, -f.tz);
  return c;
}
function ostatic(f, o, ds, ho, hs, y0, y1, extra) {
  const cx = f.x + f.rx * o + f.tx * ds, cz = f.z + f.rz * o + f.tz * ds;
  return makeStatic(cx, (y0 + y1) / 2, cz, ho, (y1 - y0) / 2, hs, Math.atan2(f.tx, f.tz), extra);
}

// 自分で光る（地下・車内が夜でも見える）材質
function selfLit(mat, u) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSelf = u;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSelf;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uSelf;');
  };
  mat.customProgramCacheKey = () => 'selflit' + mat.uuid;
  return mat;
}

// ---------------------------------------------------------------- 電車の形（ローカル: +Z 前, +X 左, y=0 レール面）
function buildCarGeo(L) {
  const body = new MeshBuilder({ color: true }), glass = new MeshBuilder(), lamp = new MeshBuilder();
  const SIL = [0.78, 0.8, 0.83], DARK = [0.18, 0.19, 0.21], IN = [0.9, 0.89, 0.84], FL = [0.42, 0.44, 0.47], ST = L.col, SEAT = L.seat;
  const B = (x0, x1, y0, y1, z0, z1, col, f = 'tblrfk') => {
    const fp = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 }, hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
    const Q = (a, b, y) => [fp.x + a, y, fp.z + b];
    if (f.includes('t')) qf(body, Q(-hx, -hz, y1), Q(hx, -hz, y1), Q(hx, hz, y1), Q(-hx, hz, y1), col, 0, 1, 0);
    if (f.includes('b')) qf(body, Q(-hx, -hz, y0), Q(hx, -hz, y0), Q(hx, hz, y0), Q(-hx, hz, y0), col, 0, -1, 0);
    if (f.includes('l')) qf(body, Q(-hx, -hz, y0), Q(-hx, hz, y0), Q(-hx, hz, y1), Q(-hx, -hz, y1), col, -1, 0, 0);
    if (f.includes('r')) qf(body, Q(hx, -hz, y0), Q(hx, hz, y0), Q(hx, hz, y1), Q(hx, -hz, y1), col, 1, 0, 0);
    if (f.includes('f')) qf(body, Q(-hx, hz, y0), Q(hx, hz, y0), Q(hx, hz, y1), Q(-hx, hz, y1), col, 0, 0, 1);
    if (f.includes('k')) qf(body, Q(-hx, -hz, y0), Q(hx, -hz, y0), Q(hx, -hz, y1), Q(-hx, -hz, y1), col, 0, 0, -1);
  };
  const HL = CAR_L / 2, W = CAR_HW, yF = FLOOR, ySill = yF + 0.95, yTop = yF + 1.95, yCeil = yF + 2.3, yRoof = yF + 2.65;
  // 床下・台車
  B(-W + 0.1, W - 0.1, 0.35, yF, -HL + 0.3, HL - 0.3, DARK, 'blrfk');
  for (const z of [-HL + 3, HL - 3]) { B(-1.2, 1.2, 0.05, 0.75, z - 1.3, z + 1.3, [0.12, 0.12, 0.13], 'tlrfk'); for (const zz of [z - 0.9, z + 0.9]) for (const x of [-0.8, 0.8]) B(x - 0.08, x + 0.08, 0, 0.85, zz - 0.43, zz + 0.43, [0.25, 0.25, 0.26], 'lrfk'); }
  // 床・天井・屋根
  qf(body, [-W + 0.05, yF, -HL + 0.1], [W - 0.05, yF, -HL + 0.1], [W - 0.05, yF, HL - 0.1], [-W + 0.05, yF, HL - 0.1], FL, 0, 1, 0);
  qf(body, [-W + 0.05, yCeil, -HL + 0.1], [W - 0.05, yCeil, -HL + 0.1], [W - 0.05, yCeil, HL - 0.1], [-W + 0.05, yCeil, HL - 0.1], IN, 0, -1, 0);
  qf(body, [-W + 0.25, yRoof, -HL], [W - 0.25, yRoof, -HL], [W - 0.25, yRoof, HL], [-W + 0.25, yRoof, HL], SIL, 0, 1, 0);
  for (const sx of [-1, 1]) qf(body, [sx * W, yRoof - 0.2, -HL], [sx * (W - 0.25), yRoof, -HL], [sx * (W - 0.25), yRoof, HL], [sx * W, yRoof - 0.2, HL], SIL, sx, 1, 0);
  for (const sx of [-1, 1]) for (const lx of [0.55]) qf(lamp, [sx * lx - 0.08, yCeil - 0.02, -HL + 0.6], [sx * lx + 0.08, yCeil - 0.02, -HL + 0.6], [sx * lx + 0.08, yCeil - 0.02, HL - 0.6], [sx * lx - 0.08, yCeil - 0.02, HL - 0.6], WHITE3, 0, -1, 0);
  // 側面: 窓とドア。sx=+1 左(閉じたまま), sx=-1 右(ホーム側で開く)
  const segs = [[-HL + 0.15, DOORS[0] - DOOR_HW], [DOORS[0] + DOOR_HW, DOORS[1] - DOOR_HW], [DOORS[1] + DOOR_HW, DOORS[2] - DOOR_HW], [DOORS[2] + DOOR_HW, HL - 0.15]];
  const wall = (sx, z0, z1, y0, y1, colOut) => {
    qf(body, [sx * W, y0, z0], [sx * W, y0, z1], [sx * W, y1, z1], [sx * W, y1, z0], colOut, sx, 0, 0);
    qf(body, [sx * (W - 0.06), y0, z0], [sx * (W - 0.06), y0, z1], [sx * (W - 0.06), y1, z1], [sx * (W - 0.06), y1, z0], IN, -sx, 0, 0);
  };
  for (const sx of [-1, 1]) {
    for (const [z0, z1] of segs) {
      wall(sx, z0, z1, 0.35, yF + 0.72, SIL);
      wall(sx, z0, z1, yF + 0.72, yF + 0.88, ST);
      wall(sx, z0, z1, yF + 0.88, ySill, SIL);
      wall(sx, z0, z1, yTop, yRoof - 0.2, SIL);
      // 窓の間の柱
      const len = z1 - z0, nw = len > 3 ? 2 : 1, pw = 0.22;
      const cuts = [z0, z0 + pw]; if (nw === 2) cuts.push((z0 + z1) / 2 - pw / 2, (z0 + z1) / 2 + pw / 2); cuts.push(z1 - pw, z1);
      for (let k = 0; k < cuts.length; k += 2) wall(sx, cuts[k], cuts[k + 1], ySill, yTop, SIL);
      for (let k = 1; k < cuts.length - 1; k += 2) qf(glass, [sx * (W - 0.02), ySill, cuts[k]], [sx * (W - 0.02), ySill, cuts[k + 1]], [sx * (W - 0.02), yTop, cuts[k + 1]], [sx * (W - 0.02), yTop, cuts[k]], WHITE3, sx, 0, 0);
      // 座席（ロングシート）とつり革のバー
      const sz0 = z0 + 0.25, sz1 = z1 - 0.25;
      B(sx > 0 ? W - 0.5 : -W + 0.06, sx > 0 ? W - 0.06 : -W + 0.5, yF, yF + 0.44, sz0, sz1, SEAT, 'tlrfk');
      B(sx > 0 ? W - 0.14 : -W + 0.06, sx > 0 ? W - 0.06 : -W + 0.14, yF + 0.44, yF + 0.95, sz0, sz1, SEAT, 'tlrfk');
      B(sx * 0.95 - 0.02, sx * 0.95 + 0.02, yF + 1.85, yF + 1.89, sz0, sz1, [0.7, 0.72, 0.75], 'tblr');
    }
    // ドアの上下と、左側は閉じたドア
    for (const dz of DOORS) {
      wall(sx, dz - DOOR_HW, dz + DOOR_HW, 0.35, yF, SIL);
      wall(sx, dz - DOOR_HW, dz + DOOR_HW, yTop + 0.1, yRoof - 0.2, SIL);
      if (sx > 0) { wall(sx, dz - DOOR_HW, dz + DOOR_HW, yF, yTop + 0.1, [0.72, 0.74, 0.77]); }
      for (const zz of [dz - DOOR_HW - 0.06, dz + DOOR_HW + 0.06]) B(sx * 1.25 - 0.025, sx * 1.25 + 0.025, yF, yCeil, zz - 0.025, zz + 0.025, [0.8, 0.82, 0.85], 'lrfk');
    }
  }
  // 端: 運転台の窓（両端）と貫通扉
  for (const sz of [-1, 1]) {
    const z = sz * HL;
    const endWall = (x0, x1, y0, y1, col) => {
      qf(body, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], col, 0, 0, sz);
      qf(body, [x0, y0, z - sz * 0.06], [x1, y0, z - sz * 0.06], [x1, y1, z - sz * 0.06], [x0, y1, z - sz * 0.06], IN, 0, 0, -sz);
    };
    endWall(-W, W, 0.35, ySill, SIL); endWall(-W, W, yTop, yRoof - 0.2, SIL);
    endWall(-W, -0.95, ySill, yTop, SIL); endWall(0.95, W, ySill, yTop, SIL);
    endWall(-0.95, W > 0 ? -0.9 : 0, ySill, yTop, SIL);
    qf(glass, [-0.9, ySill, z + sz * 0.02], [0.9, ySill, z + sz * 0.02], [0.9, yTop, z + sz * 0.02], [-0.9, yTop, z + sz * 0.02], WHITE3, 0, 0, sz);
    endWall(-W, W, yF + 0.72, yF + 0.88, ST);
    // 前照灯・尾灯
    for (const x of [-0.95, 0.95]) B(x - 0.12, x + 0.12, yF + 0.5, yF + 0.66, z + sz * 0.01, z + sz * 0.04, [1, 0.95, 0.75], 'tfk');
  }
  return { body: body.build(), glass: glass.build(), lamp: lamp.build() };
}
const WHITE3 = [1, 1, 1];

// ---------------------------------------------------------------- 本体
export class Rail {
  constructor(GM) {
    this.GM = GM;
    const scene = GM.scene;
    this.uSelf = { value: 0.25 };
    this.uUnder = { value: 0.5 };
    this.concrete = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
    this.underMat = selfLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 }), this.uUnder);
    this.trainMat = selfLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35 }), this.uSelf);
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0x8fa4b4, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xfff4dc });
    this.doorMat = new THREE.MeshStandardMaterial({ color: 0xc4c9ce, roughness: 0.35, metalness: 0.55 });
    this.doorGeo = new THREE.BoxGeometry(0.05, 1.95, DOOR_HW);
    this.sections = new Map();
    this.signs = [];
    this.trains = [];
    this.ride = null;   // { tr, k, lx, lz, lyaw, sit }
    this.under = null;  // { L, st }
    this.passengers = [];
    for (const L of LINES) {
      setupLine(L);
      if (!L.ok) continue;
      const g = buildCarGeo(L);
      L.geo = g;
      // 電車の本数: 駅 2 つに 1 編成くらい（片道の待ち時間を短く）
      const n = Math.max(2, Math.round(L.st.length * 0.75));
      for (let t = 0; t < n; t++) {
        const dir = t % 2 ? -1 : 1;
        const j = Math.floor((t / n) * L.st.length) % L.st.length;
        const tr = this.makeTrain(L, dir, j, scene);
        tr.state = 'dwell'; tr.t = Math.random() * 10;
        this.trains.push(tr);
      }
    }
    // 地下の床
    floorHooks.push((x, z, y) => this.underFloor(x, z, y));
  }

  makeTrain(L, dir, j, scene) {
    const tr = { L, dir, j, s: 0, v: 0, state: 'dwell', t: 0, door: 0, cars: [], vis: false, next: j };
    // 端の駅なら向きを内側に
    if (j === 0) tr.dir = 1; if (j === L.st.length - 1) tr.dir = -1;
    tr.s = L.st[j].s + tr.dir * TRAIN_L / 2;
    for (let k = 0; k < NCAR; k++) {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(L.geo.body, this.trainMat); body.castShadow = true; body.receiveShadow = true;
      const glass = new THREE.Mesh(L.geo.glass, this.glassMat); glass.renderOrder = 3;
      const lamp = new THREE.Mesh(L.geo.lamp, this.lampMat);
      const doors = new THREE.InstancedMesh(this.doorGeo, this.doorMat, DOORS.length * 2);
      doors.frustumCulled = false;
      grp.add(body, glass, lamp, doors);
      grp.visible = false;
      scene.add(grp);
      tr.cars.push({ grp, doors, k, s: 0, x: 0, y: 0, z: 0, yaw: 0, pas: null });
    }
    this.setDoors(tr, 0, true);
    return tr;
  }
  setDoors(tr, f, force = false) {
    if (!force && Math.abs(f - tr.doorDrawn) < 0.002) return;
    tr.doorDrawn = f;
    const m = new THREE.Matrix4();
    for (const c of tr.cars) {
      let i = 0;
      for (const dz of DOORS) for (const sg of [-1, 1]) {
        m.makeTranslation(-CAR_HW + 0.01, FLOOR + 0.975, dz + sg * (DOOR_HW / 2 + f * DOOR_HW * 0.95));
        c.doors.setMatrixAt(i++, m);
      }
      c.doors.instanceMatrix.needsUpdate = true;
    }
  }
  carCenterS(tr, k) { return tr.s - tr.dir * (CAR_L / 2 + k * (CAR_L + CAR_GAP)); }

  // ------------------------------------------------------------ 毎フレーム
  update(dt, camPos, night) {
    const GM = this.GM, P = GM.P;
    this.uSelf.value = 0.12 + night * 0.45;
    this.uUnder.value = 0.32;
    // 電車の運行
    for (const tr of this.trains) this.runTrain(tr, dt);
    // 電車の位置と見た目
    const underView = !!this.under || (this.ride && !this.ride.tr.L.elev);
    for (const tr of this.trains) {
      const near = Math.abs(this.carCenterS(tr, 1) - (tr.L.a === 1 ? camPos.x : camPos.z)) < 1400;
      const show = near && (tr.L.elev || underView);
      for (const c of tr.cars) {
        const s = this.carCenterS(tr, c.k);
        const f = frame(tr.L, s, {});
        const o = tr.dir * TRACK;
        c.x = f.x + f.rx * o; c.z = f.z + f.rz * o; c.y = railY(tr.L, s);
        c.yaw = Math.atan2(f.tx * tr.dir, f.tz * tr.dir);
        c.s = s;
        c.grp.visible = show;
        if (show) { c.grp.position.set(c.x, c.y, c.z); c.grp.rotation.y = c.yaw; c.grp.updateMatrixWorld(); }
      }
      if (show) this.setDoors(tr, tr.door);
    }
    // 区間（高架・駅・地下）の読み込み
    this.updateSections(camPos);
    this.updateSigns(camPos, underView);
    // 乗っている・地下にいる
    if (this.ride) this.rideTick(dt);
    else if (!P.car) this.footInteract(dt);
  }

  runTrain(tr, dt) {
    const L = tr.L, st = L.st;
    const vmax = L.elev ? 19 : 21, acc = 0.9, dec = 1.0;
    if (tr.state === 'dwell') {
      tr.t += dt;
      const term = tr.j === 0 || tr.j === st.length - 1;
      const dwell = term ? 26 : 15;
      tr.door = tr.t < 1 ? 0 : tr.t < 2.5 ? (tr.t - 1) / 1.5 : tr.t < dwell - 3.5 ? 1 : tr.t < dwell - 2 ? 1 - (tr.t - (dwell - 3.5)) / 1.5 : 0;
      if (tr.t >= dwell) {
        // 折り返し
        if ((tr.j === st.length - 1 && tr.dir > 0) || (tr.j === 0 && tr.dir < 0)) this.flip(tr);
        tr.next = tr.j + tr.dir;
        tr.state = 'run'; tr.t = 0; tr.door = 0;
      }
      return;
    }
    const tgt = st[tr.next].s + tr.dir * TRAIN_L / 2;
    const dist = (tgt - tr.s) * tr.dir;
    const vT = Math.min(vmax, Math.sqrt(Math.max(0, 2 * dec * (dist - 0.3))));
    tr.v += clamp(vT - tr.v, -dec * 2 * dt, acc * dt);
    if (tr.v < 0) tr.v = 0;
    tr.s += tr.dir * tr.v * dt;
    if (dist < 0.5 && tr.v < 0.6) {
      tr.s = tgt; tr.v = 0; tr.j = tr.next; tr.state = 'dwell'; tr.t = 0;
      if (this.ride && this.ride.tr === tr) {
        const S = st[tr.j];
        this.GM.banner(`${S.name}`, `${L.name}　${S.name}駅に到着`, 'small');
        this.GM.beep(880); setTimeout(() => this.GM.beep(660), 180);
      }
    }
  }
  flip(tr) {
    const S = tr.L.st[tr.j];
    tr.dir = -tr.dir;
    tr.s = S.s + tr.dir * TRAIN_L / 2;
    if (this.ride && this.ride.tr === tr) {
      const r = this.ride;
      r.k = NCAR - 1 - r.k; r.lx = -r.lx; r.lz = -r.lz; r.lyaw += Math.PI;
    }
  }

  // ------------------------------------------------------------ 区間
  updateSections(cam) {
    const want = new Set();
    for (const L of LINES) {
      if (!L.ok) continue;
      const sc = L.a === 1 ? cam.x : cam.z, oc = L.a === 1 ? cam.z : cam.x;
      if (Math.abs(oc - L.i * G) > 1600) continue;
      const r = L.elev ? 1300 : 700;
      const k0 = Math.floor(Math.max(L.s0, sc - r) / SEC), k1 = Math.floor(Math.min(L.s1, sc + r) / SEC);
      for (let k = k0; k <= k1; k++) want.add(L.id + ':' + k);
    }
    for (const [key, sec] of this.sections) if (!want.has(key)) { this.disposeSection(sec); this.sections.delete(key); }
    let built = 0;
    for (const key of want) {
      if (this.sections.has(key)) continue;
      if (built++ > 0) break; // 1 フレームに 1 区間
      const [li, ks] = key.split(':'), L = LINES[+li], k = +ks;
      this.sections.set(key, this.buildSection(L, k));
    }
    const underView = !!this.under || (this.ride && !this.ride.tr.L.elev);
    for (const sec of this.sections.values()) if (sec.under) sec.under.visible = underView;
  }
  addStatic(sec, s) {
    const ch = this.GM.chunks;
    const mx = (s.minX + s.maxX) / 2, mz = (s.minZ + s.maxZ) / 2;
    const key = ch.key(Math.floor(mx / G), Math.floor(mz / G));
    s.owner = sec;
    let l = ch.foreign.get(key); if (!l) ch.foreign.set(key, l = []);
    l.push(s); sec.keys.add(key);
  }
  disposeSection(sec) {
    const ch = this.GM.chunks;
    for (const k of sec.keys) { const l = ch.foreign.get(k); if (!l) continue; const r = l.filter((s) => s.owner !== sec); if (r.length) ch.foreign.set(k, r); else ch.foreign.delete(k); }
    for (const m of sec.meshes) { this.GM.scene.remove(m); m.geometry.dispose(); }
  }
  buildSection(L, k) {
    const sec = { L, k, keys: new Set(), meshes: [], under: null };
    const s0 = Math.max(L.s0, k * SEC), s1 = Math.min(L.s1, (k + 1) * SEC);
    const mb = new MeshBuilder({ color: true }), ub = new MeshBuilder({ color: true });
    if (s1 > s0) { if (L.elev) this.buildElev(L, sec, s0, s1, mb); else this.buildSub(L, sec, s0, s1, mb, ub); }
    const add = (b, mat, under) => {
      if (b.empty) return null;
      const m = new THREE.Mesh(b.build(), mat); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false;
      this.GM.scene.add(m); sec.meshes.push(m); return m;
    };
    add(mb, this.concrete);
    sec.under = add(ub, this.underMat, true);
    return sec;
  }
  stationAt(L, s, r = 46) { for (const S of L.st) if (Math.abs(s - S.s) < r) return S; return null; }

  // 高架: 桁・レール・橋脚・駅のホームと屋根・階段
  buildElev(L, sec, s0, s1, mb) {
    const CON = [0.72, 0.71, 0.68], BAL = [0.36, 0.34, 0.31], RAIL = [0.45, 0.42, 0.4], WALL = [0.82, 0.81, 0.78], PLAT = [0.66, 0.65, 0.63], ROOF = [0.55, 0.6, 0.62], EDGE = [0.95, 0.82, 0.2];
    const step = 5;
    for (let s = s0; s < s1 - 0.01; s += step) {
      const sb = Math.min(s1, s + step), f0 = frame(L, s, {}), f1 = frame(L, sb, {});
      const y0 = railY(L, s), y1 = railY(L, sb);
      const S = this.stationAt(L, (s + sb) / 2, 41);
      const W = S ? 7.3 : 4.7;
      // 桁
      slab(mb, f0, f1, -W, W, y0 - 1.7, y0 - 0.2, y1 - 1.7, y1 - 0.2, CON, 'blr');
      slab(mb, f0, f1, -3.6, 3.6, 0, y0 - 0.2, 0, y1 - 0.2, BAL, 't');
      slab(mb, f0, f1, -W, -3.6, 0, y0 - 0.2, 0, y1 - 0.2, CON, 't');
      slab(mb, f0, f1, 3.6, W, 0, y0 - 0.2, 0, y1 - 0.2, CON, 't');
      // レール
      for (const tk of [-TRACK, TRACK]) for (const g of [-0.75, 0.75]) slab(mb, f0, f1, tk + g - 0.04, tk + g + 0.04, y0 - 0.2, y0, y1 - 0.2, y1, RAIL, 'tlr');
      // まくら木
      for (let q = 0.3; q < sb - s; q += 1.2) { const fq = frame(L, s + q, {}), yq = railY(L, s + q); for (const tk of [-TRACK, TRACK]) obox(mb, fq, tk, 0, 1.25, 0.12, yq - 0.2, yq - 0.12, [0.3, 0.28, 0.26], 't'); }
      const seg = sb - s, fm = frame(L, (s + sb) / 2, {}), ym = (y0 + y1) / 2;
      this.addStatic(sec, ostatic(fm, 0, 0, W, seg / 2 + 0.05, ym - 1.7, ym - 0.2, { building: true }));
      if (!S) {
        // 防音壁
        for (const sd of [-1, 1]) {
          slab(mb, f0, f1, sd > 0 ? W - 0.25 : -W, sd > 0 ? W : -W + 0.25, y0 - 0.2, y0 + 1.1, y1 - 0.2, y1 + 1.1, WALL, 'tlr');
          this.addStatic(sec, ostatic(fm, sd * (W - 0.125), 0, 0.125, seg / 2 + 0.05, ym - 0.2, ym + 1.1, { barrier: true }));
        }
      } else {
        // ホーム（両側）
        const ps = (s + sb) / 2 - S.s;
        for (const sd of [-1, 1]) {
          const a = sd > 0 ? PLAT0 : -W, b = sd > 0 ? W : -PLAT0, yp0 = y0 + FLOOR, yp1 = y1 + FLOOR;
          slab(mb, f0, f1, a, b, y0 - 0.2, yp0, y1 - 0.2, yp1, PLAT, 'tlr');
          slab(mb, f0, f1, sd > 0 ? PLAT0 + 0.05 : -PLAT0 - 0.6, sd > 0 ? PLAT0 + 0.6 : -PLAT0 - 0.05, 0, yp0 + 0.005, 0, yp1 + 0.005, EDGE, 't');
          this.addStatic(sec, ostatic(fm, sd * (PLAT0 + W) / 2, 0, (W - PLAT0) / 2, seg / 2 + 0.05, ym - 0.2, ym + FLOOR, {}));
          // 外側の柵（階段の出入口はあける）
          const gap = ps > 21 && ps < 27;
          if (!gap) {
            slab(mb, f0, f1, sd > 0 ? W - 0.08 : -W, sd > 0 ? W : -W + 0.08, yp0, yp0 + 1.15, yp1, yp1 + 1.15, [0.5, 0.52, 0.55], 'tlr');
            this.addStatic(sec, ostatic(fm, sd * (W - 0.04), 0, 0.06, seg / 2 + 0.05, ym + FLOOR, ym + FLOOR + 1.2, { barrier: true }));
          }
          // 屋根
          slab(mb, f0, f1, sd > 0 ? PLAT0 - 0.4 : -W - 0.2, sd > 0 ? W + 0.2 : -PLAT0 + 0.4, yp0 + 3.5, yp0 + 3.7, yp1 + 3.5, yp1 + 3.7, ROOF, 'tblr');
          if (Math.round(ps) % 10 === 0) obox(mb, f0, sd * (W - 1.2), 0, 0.12, 0.12, yp0, yp0 + 3.5, [0.4, 0.42, 0.45]);
          // ベンチ
          if (Math.round(ps + 5) % 20 === 0) obox(mb, f0, sd * (W - 1.6), 0, 0.25, 1.2, yp0 + 0.4, yp0 + 0.48, [0.3, 0.45, 0.7], 'tlrfk');
        }
        // 端: ホームから線路へ下りる段
        for (const e of [-1, 1]) {
          const de = e * 40;
          if (Math.abs(ps - de) < 3) for (const sd of [-1, 1]) for (let q = 0; q < 2; q++) {
            const fs = frame(L, S.s + de + e * (0.5 + q * 0.6), {}), ys = railY(L, S.s + de);
            obox(mb, fs, sd * (PLAT0 + 1.6), 0, 1.4, 0.3, ys - 0.2, ys - 0.2 + (2 - q) * 0.43, PLAT);
            this.addStatic(sec, ostatic(fs, sd * (PLAT0 + 1.6), 0, 1.4, 0.3, ys - 0.2, ys - 0.2 + (2 - q) * 0.43, {}));
          }
        }
      }
      // 橋脚（交差点を避けて 25m ごと）
      for (let q = Math.ceil(s / 25) * 25; q < sb; q += 25) {
        const m100 = ((q % 100) + 100) % 100;
        if (m100 === 0) continue;
        const fq = frame(L, q, {}), yq = railY(L, q);
        const yg = Math.min(smoothHeightAt(fq.x, fq.z, true), roadY(L, q)) - 0.3;
        obox(mb, fq, 0, 0, 0.55, 0.7, yg, yq - 1.7, [0.68, 0.67, 0.64]);
        obox(mb, fq, 0, 0, W - 0.3, 0.8, yq - 2.6, yq - 1.7, [0.68, 0.67, 0.64], 'tblrfk');
        this.addStatic(sec, ostatic(fq, 0, 0, 0.55, 0.7, yg, yq - 1.7, { building: true }));
      }
    }
    // 階段（両側、歩道から屋根つきの踊り場へ）
    for (const S of L.st) {
      if (S.s < s0 || S.s >= s1) continue;
      this.signAt(L, S, 0);
      for (const sd of [-1, 1]) {
        const cells = sideCells(L, S.k), cell = cells[sd > 0 ? 1 : 0];
        const hw = ROADS[lineClass(L.i)].hw;
        const oc = sd * (hw + 1.4), sw = 0.9;
        const yTop = railY(L, S.s + 24) + FLOOR;
        const fb = frame(L, S.s + 11, {});
        const yBot = smoothHeightAt(fb.x + fb.rx * oc, fb.z + fb.rz * oc) + CURB;
        const n = Math.ceil((yTop - yBot) / 0.24), rise = (yTop - yBot) / n, run = 0.3;
        const sStart = S.s + 24 - n * run;
        for (let q = 0; q < n; q++) {
          const sq = sStart + q * run + run / 2, fq = frame(L, sq, {});
          const yt = yBot + (q + 1) * rise;
          obox(mb, fq, oc, 0, sw, run / 2, yBot - 0.3, yt, [0.75, 0.74, 0.7], 'tlrk');
          this.addStatic(sec, ostatic(fq, oc, 0, sw, run / 2 + 0.01, yBot - 0.3, yt, {}));
        }
        // 手すりの壁（両側）
        const fm = frame(L, sStart + n * run / 2, {});
        for (const ws of [-1, 1]) {
          obox(mb, fm, oc + ws * (sw + 0.06), 0, 0.06, n * run / 2, yBot, yTop + 1.0, [0.6, 0.62, 0.65], 'tlrfk');
          for (let q = 0; q < n * run - 0.01; q += 3) {
            const len = Math.min(3, n * run - q), fw = frame(L, sStart + q + len / 2, {}), yq = yBot + (q / run) * rise;
            this.addStatic(sec, ostatic(fw, oc + ws * (sw + 0.06), 0, 0.08, len / 2, yq - 0.5, yq + 1.0 + rise * 10, { barrier: true }));
          }
        }
        // 踊り場（ホームとつなぐ）
        const fl = frame(L, S.s + 25.2, {});
        const ia = sd * (7.3 - 0.1), ib = oc + sd * sw;
        obox(mb, fl, (ia + ib) / 2, 0, Math.abs(ib - ia) / 2, 1.2, yTop - 0.4, yTop, PLAT, 'tblrfk');
        this.addStatic(sec, ostatic(fl, (ia + ib) / 2, 0, Math.abs(ib - ia) / 2, 1.2, yTop - 0.4, yTop, {}));
        obox(mb, fl, (ia + ib) / 2, 0, Math.abs(ib - ia) / 2 + 0.3, 1.6, yTop + 3.2, yTop + 3.4, [0.55, 0.6, 0.62], 'tblrfk');
        // 踊り場の先と外側の壁
        obox(mb, fl, (ia + ib) / 2, 1.25, Math.abs(ib - ia) / 2, 0.06, yTop, yTop + 1.1, [0.6, 0.62, 0.65], 'tlrfk');
        this.addStatic(sec, ostatic(fl, (ia + ib) / 2, 1.25, Math.abs(ib - ia) / 2, 0.1, yTop - 0.3, yTop + 1.2, { barrier: true }));
        obox(mb, fl, ib + sd * 0.06, 0, 0.06, 1.2, yTop, yTop + 1.1, [0.6, 0.62, 0.65], 'tlrfk');
        this.addStatic(sec, ostatic(fl, ib + sd * 0.06, 0, 0.1, 1.2, yTop - 0.3, yTop + 1.2, { barrier: true }));
        obox(mb, fl, (ia + oc - sd * sw) / 2, -1.25, Math.abs(oc - sd * sw - ia) / 2, 0.06, yTop, yTop + 1.1, [0.6, 0.62, 0.65], 'tlrfk');
        this.addStatic(sec, ostatic(fl, (ia + oc - sd * sw) / 2, -1.25, Math.abs(oc - sd * sw - ia) / 2, 0.1, yTop - 0.3, yTop + 1.2, { barrier: true }));
        void cell;
        // 駅の入口の看板（歩道）
        S.stairs = S.stairs || [];
        S.stairs.push({ sd, x: fb.x + fb.rx * oc, z: fb.z + fb.rz * oc });
      }
    }
  }

  // 地下鉄: トンネル・地下の駅（見えるのは地下にいるときだけ）と地上の入口
  buildSub(L, sec, s0, s1, mb, ub) {
    const WALL = [0.82, 0.83, 0.85], TILEC = [0.9, 0.88, 0.82], BED = [0.3, 0.29, 0.28], RAIL = [0.5, 0.48, 0.45], CEIL = [0.75, 0.76, 0.78], PLAT = [0.7, 0.68, 0.64], EDGE = [0.95, 0.82, 0.2], DARKW = [0.35, 0.36, 0.38];
    const step = 5;
    for (let s = s0; s < s1 - 0.01; s += step) {
      const sb = Math.min(s1, s + step), f0 = frame(L, s, {}), f1 = frame(L, sb, {});
      const y0 = railY(L, s), y1 = railY(L, sb);
      const S = this.stationAt(L, (s + sb) / 2, 45);
      const W = S ? 8.0 : 4.4, H = S ? FLOOR + 3.9 : 5.2;
      const fm = frame(L, (s + sb) / 2, {}), ym = (y0 + y1) / 2, seg = sb - s;
      slab(ub, f0, f1, -W, W, 0, y0 - 0.2, 0, y1 - 0.2, BED, 't');
      for (const tk of [-TRACK, TRACK]) for (const g of [-0.75, 0.75]) slab(ub, f0, f1, tk + g - 0.04, tk + g + 0.04, y0 - 0.2, y0, y1 - 0.2, y1, RAIL, 'tlr');
      // 壁と天井
      for (const sd of [-1, 1]) {
        slab(ub, f0, f1, sd > 0 ? W : -W - 0.3, sd > 0 ? W + 0.3 : -W, y0 - 0.2, y0 + H, y1 - 0.2, y1 + H, S ? TILEC : DARKW, sd > 0 ? 'l' : 'r');
        this.addStatic(sec, ostatic(fm, sd * (W + 0.25), 0, 0.25, seg / 2 + 0.05, ym - 0.5, ym + H, { building: true }));
      }
      slab(ub, f0, f1, -W, W, y0 + H, y0 + H + 0.3, y1 + H, y1 + H + 0.3, S ? CEIL : DARKW, 'b');
      this.addStatic(sec, ostatic(fm, 0, 0, W + 0.5, seg / 2 + 0.05, ym + H, ym + H + 0.6, { building: true }));
      this.addStatic(sec, ostatic(fm, 0, 0, W, seg / 2 + 0.05, ym - 0.8, ym - 0.2, {}));
      if (S) {
        const ps = (s + sb) / 2 - S.s;
        for (const sd of [-1, 1]) {
          const a = sd > 0 ? PLAT0 : -W, b = sd > 0 ? W : -PLAT0, yp0 = y0 + FLOOR, yp1 = y1 + FLOOR;
          slab(ub, f0, f1, a, b, y0 - 0.2, yp0, y1 - 0.2, yp1, PLAT, 'tlr');
          slab(ub, f0, f1, sd > 0 ? PLAT0 + 0.05 : -PLAT0 - 0.6, sd > 0 ? PLAT0 + 0.6 : -PLAT0 - 0.05, 0, yp0 + 0.005, 0, yp1 + 0.005, EDGE, 't');
          this.addStatic(sec, ostatic(fm, sd * (PLAT0 + W) / 2, 0, (W - PLAT0) / 2, seg / 2 + 0.05, ym - 0.2, ym + FLOOR, {}));
          // 柱と照明
          if (Math.round(ps) % 10 === 5) {
            obox(ub, f0, sd * 6.2, 0, 0.3, 0.3, yp0, yp0 + 3.9, [0.92, 0.9, 0.86]);
            this.addStatic(sec, ostatic(f0, sd * 6.2, 0, 0.3, 0.3, yp0, yp0 + 3.9, { building: true }));
          }
          slab(ub, f0, f1, sd * 5.2 - 0.12, sd * 5.2 + 0.12, 0, y0 + H - 0.02, 0, y1 + H - 0.02, [1.6, 1.55, 1.4], 'b');
          if (Math.round(ps + 5) % 20 === 0 && Math.abs(ps) < 20) obox(ub, f0, sd * 7.3, 0, 0.25, 1.2, yp0 + 0.4, yp0 + 0.48, [0.75, 0.35, 0.2], 'tlrfk');
          // 線の色の帯
          slab(ub, f0, f1, sd > 0 ? W - 0.01 : -W, sd > 0 ? W : -W + 0.01, yp0 + 2.3, yp0 + 2.6, yp1 + 2.3, yp1 + 2.6, L.col, sd > 0 ? 'l' : 'r');
        }
        // 両端の壁（トンネルの口を残す）
        for (const e of [-1, 1]) {
          const de = e * 45;
          if (Math.abs(ps - de) < 3) {
            const fe = frame(L, S.s + de, {}), ye = railY(L, S.s + de);
            for (const sd of [-1, 1]) {
              obox(ub, fe, sd * 6.2, 0, 1.8, 0.2, ye - 0.2, ye + FLOOR + 3.9, TILEC, e > 0 ? 'k' : 'f');
              this.addStatic(sec, ostatic(fe, sd * 6.2, 0, 1.8, 0.25, ye - 0.2, ye + FLOOR + 3.9, { building: true }));
            }
            obox(ub, fe, 0, 0, 4.4, 0.2, ye + 5.2, ye + FLOOR + 3.9, TILEC, e > 0 ? 'k' : 'f');
            for (const sd of [-1, 1]) for (let q = 0; q < 2; q++) {
              const fs = frame(L, S.s + de - e * (0.8 + q * 0.6), {});
              obox(ub, fs, sd * (PLAT0 + 1.6), 0, 1.4, 0.3, ye - 0.2, ye - 0.2 + (2 - q) * 0.43, PLAT);
            }
          }
        }
      }
    }
    // 出口の階段（ホームの端、外側の壁ぞい）と地上の入口
    for (const S of L.st) {
      if (S.s < s0 || S.s >= s1) continue;
      this.signAt(L, S, 1);
      S.exits = [];
      for (const sd of [-1, 1]) {
        const yp = railY(L, S.s + 30) + FLOOR;
        const n = 8, rise = 0.25, run = 0.3; // 天井（ホーム +3.9m）に頭が当たらない高さで地上へ切りかえる
        for (let q = 0; q < n; q++) {
          const sq = S.s + 26 + q * run, fq = frame(L, sq, {});
          obox(ub, fq, sd * 7.1, 0, 0.9, run / 2, yp - 0.2, yp + (q + 1) * rise, [0.8, 0.79, 0.76], 'tlk');
          this.addStatic(sec, ostatic(fq, sd * 7.1, 0, 0.9, run / 2 + 0.01, yp - 0.2, yp + (q + 1) * rise, {}));
        }
        const fe = frame(L, S.s + 26 + n * run + 0.6, {});
        obox(ub, fe, sd * 7.1, 0, 0.9, 0.6, yp + n * rise - 0.2, yp + n * rise, [0.8, 0.79, 0.76], 'tlrfk');
        obox(ub, fe, sd * 7.1, 0, 0.9, 0.1, yp + n * rise, yp + 3.9, [0.1, 0.1, 0.12], 'k');
        obox(ub, fe, sd * 7.1, -0.6, 0.9, 0.05, yp + 3.0, yp + 3.6, [0.15, 0.55, 0.3], 'k');
        this.addStatic(sec, ostatic(fe, sd * 7.1, 0, 0.9, 0.6, yp + n * rise - 0.4, yp + n * rise, {}));
        // 地上の入口（歩道の上の小屋）
        const hw = ROADS[lineClass(L.i)].hw;
        const fk = frame(L, S.s + 30, {});
        const ok = sd * (hw + 1.5), gx = fk.x + fk.rx * ok, gz = fk.z + fk.rz * ok, gyv = smoothHeightAt(gx, gz) + CURB;
        obox(mb, fk, ok, 0, 0.85, 2.2, gyv - 0.2, gyv + 2.7, [0.3, 0.33, 0.36], 'lrf');
        obox(mb, fk, ok, 0, 1.0, 2.4, gyv + 2.7, gyv + 2.95, [0.25, 0.27, 0.3], 'tblrfk');
        obox(mb, fk, ok, -2.2, 0.85, 0.05, gyv + 2.2, gyv + 2.7, L.col, 'k');
        obox(mb, fk, ok, -2.0, 0.75, 0.05, gyv - 0.1, gyv + 0.02, [0.12, 0.12, 0.13], 't');
        obox(mb, fk, ok, 2.6, 0.08, 0.08, gyv, gyv + 3.9, [0.4, 0.4, 0.42]);
        obox(mb, fk, ok, 2.6, 0.5, 0.12, gyv + 3.4, gyv + 4.4, L.col, 'tlrfk');
        for (const sx of [-1, 1]) this.addStatic(sec, ostatic(fk, ok + sx * 0.8, 0.3, 0.06, 1.9, gyv - 0.2, gyv + 2.95, { building: true }));
        this.addStatic(sec, ostatic(fk, ok, 2.15, 0.85, 0.06, gyv - 0.2, gyv + 2.95, { building: true }));
        const fo = frame(L, S.s + 30 - 3.2, {});
        S.exits.push({ sd, x: fo.x + fo.rx * ok, z: fo.z + fo.rz * ok, kx: gx, kz: gz, yaw: Math.atan2(-fk.tx, -fk.tz), down: { s: S.s + 26 + n * run - 0.5, o: sd * 7.1, y: yp + n * rise, base: S.s + 23.5, yp } });
      }
    }
  }

  // 駅名の看板（キャンバスの文字）
  signAt(L, S, under) {
    if (S.signed) return;
    S.signed = true;
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#f4f4f0'; x.fillRect(0, 0, 512, 128);
    x.fillStyle = L.hex; x.fillRect(0, 96, 512, 32);
    x.fillStyle = '#1a1a1a'; x.textAlign = 'center'; x.font = 'bold 64px "Dela Gothic One", sans-serif'; x.fillText(S.name, 256, 72, 480);
    x.fillStyle = '#fff'; x.font = 'bold 22px sans-serif'; x.fillText(L.name, 256, 120);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    const geo = new THREE.PlaneGeometry(3.6, 0.9);
    const grp = new THREE.Group();
    for (const sd of [-1, 1]) for (const ds of [-15, 15]) {
      const f = frame(L, S.s + ds, {}), y = railY(L, S.s + ds) + FLOOR + 2.6;
      const m = new THREE.Mesh(geo, mat);
      const o = sd * (L.elev ? 6.9 : 7.95);
      m.position.set(f.x + f.rx * o, y, f.z + f.rz * o);
      m.rotation.y = Math.atan2(f.rx * -sd, f.rz * -sd);
      grp.add(m);
      // 裏側にも同じ向きの文字
      const m2 = new THREE.Mesh(geo, mat);
      m2.position.copy(m.position); m2.rotation.y = m.rotation.y + Math.PI;
      grp.add(m2);
    }
    this.GM.scene.add(grp);
    this.signs.push({ grp, L, S, under: !!under, x: S.s });
  }
  updateSigns(cam, underView) {
    for (const g of this.signs) {
      const sc = g.L.a === 1 ? cam.x : cam.z;
      g.grp.visible = Math.abs(sc - g.S.s) < 500 && (!g.under || underView);
    }
  }

  // ------------------------------------------------------------ 地下
  underFloor(x, z, y) {
    if (!this.under && !(this.ride && !this.ride.tr.L.elev)) return null;
    const L = LINES[1];
    if (!L.ok) return null;
    const s = L.a === 0 ? z : x, f = frame(L, s, {});
    const off = (x - f.x) * f.rx + (z - f.z) * f.rz;
    if (Math.abs(off) > 9 || s < L.s0 - 100 || s > L.s1 + 100) return null;
    const ry = railY(L, s);
    if (y > ry + 8) return null;
    return ry - 0.2;
  }
  // カメラを箱の中に（地下・車内）
  clampCam(p, head) {
    if (this.ride) {
      const c = this.ride.tr.cars[this.ride.k];
      const dx = p.x - c.x, dz = p.z - c.z, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
      let lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
      lx = clamp(lx, -CAR_HW + 0.25, CAR_HW - 0.25); lz = clamp(lz, -CAR_L / 2 + 0.3, CAR_L / 2 - 0.3);
      p.x = c.x + lx * cs + lz * sn; p.z = c.z - lx * sn + lz * cs;
      p.y = clamp(p.y, c.y + FLOOR + 0.4, c.y + FLOOR + 2.15);
      return true;
    }
    if (this.under) {
      const L = this.under.L;
      const s = L.a === 0 ? p.z : p.x, f = frame(L, s, {});
      const S = this.stationAt(L, s, 44);
      const W = S ? 7.7 : 4.1, ry = railY(L, s), H = S ? FLOOR + 3.6 : 4.9;
      let off = (p.x - f.x) * f.rx + (p.z - f.z) * f.rz;
      const cl = clamp(off, -W, W);
      if (cl !== off) { p.x += f.rx * (cl - off); p.z += f.rz * (cl - off); off = cl; }
      p.y = clamp(p.y, ry + 0.3, ry + H);
      void head;
      return true;
    }
    return false;
  }

  // 歩いているとき: 電車との当たり・乗りこみ・地下の出入り
  footInteract(dt) {
    const GM = this.GM, P = GM.P;
    if (P.dead) return;
    for (const tr of this.trains) {
      for (const c of tr.cars) {
        const dx = P.pos.x - c.x, dz = P.pos.z - c.z;
        if (dx * dx + dz * dz > 225) continue;
        const ly = P.pos.y - c.y;
        if (ly < -0.6 || ly > 3.9) continue;
        const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        if (Math.abs(lz) > CAR_L / 2 + 0.2 || Math.abs(lx) > CAR_HW + 0.25) continue;
        // 開いたドアから入る
        const door = DOORS.find((d) => Math.abs(lz - d) < DOOR_HW - 0.1);
        if (door !== undefined && tr.door > 0.85 && lx < 0 && ly > FLOOR - 0.5) {
          this.ride = { tr, k: c.k, lx: Math.max(lx, -1.2), lz, lyaw: P.yaw - c.yaw, sit: false, seat: 0 };
          P.vel.set(0, 0, 0);
          GM.toast(`${tr.L.name}に乗った（${tr.dir > 0 ? '' : ''}${tr.L.st[tr.next === tr.j ? tr.j : tr.next].name}方面）`, 2.5);
          return;
        }
        // 外へ押し出す（走っている電車にぶつかったら飛ばされる）
        const out = lx < 0 ? -1 : 1, nx = out * (CAR_HW + 0.3) - lx;
        P.pos.x += nx * cs; P.pos.z += -nx * sn;
        if (tr.v > 3 && P.inv <= 0) {
          const fx = Math.sin(c.yaw) * tr.dir, fz = Math.cos(c.yaw) * tr.dir;
          GM.knockPlayer && GM.knockPlayer(new THREE.Vector3(fx + out * cs * 0.5, 0, fz - out * sn * 0.5), tr.v * 0.8, 2);
          GM.damagePlayer(tr.v * 6);
        }
      }
    }
    // 地下鉄の入口・出口
    const L = LINES[1];
    if (!L.ok) return;
    if (!this.under) {
      for (const S of L.st) for (const e of S.exits || []) {
        if (Math.hypot(P.pos.x - e.kx, P.pos.z - e.kz) < 4.2 && Math.abs(P.pos.y - smoothHeightAt(e.kx, e.kz)) < 2) {
          this.prompt = { text: `${GM.touch ? '「入る」' : 'E'}: 地下鉄 ${S.name}駅へ`, go: () => this.goUnder(L, S, e) };
          return;
        }
      }
      this.prompt = null;
    } else {
      this.prompt = null;
      const S = this.under.S;
      // 出口の階段を上りきったら地上へ
      for (const S2 of L.st) for (const e of S2.exits || []) {
        const f = frame(L, e.down.s, {});
        const px = f.x + f.rx * e.down.o, pz = f.z + f.rz * e.down.o;
        if (Math.hypot(P.pos.x - px, P.pos.z - pz) < 1.6 && P.pos.y > e.down.y - 0.6) { this.goUp(S2, e); return; }
      }
      void S;
    }
  }
  goUnder(L, S, e) {
    const P = this.GM.P;
    const f = frame(L, e.down.base, {});
    this.under = { L, S };
    const o = e.down.o - Math.sign(e.down.o) * 1.6;
    P.pos.set(f.x + f.rx * o, e.down.yp + 0.05, f.z + f.rz * o);
    P.vel.set(0, 0, 0);
    P.yaw = Math.atan2(-f.tx, -f.tz);
    this.GM.camYawSet && this.GM.camYawSet(P.yaw);
    this.GM.toast(`地下鉄 ${S.name}駅（${L.name}）`, 2.5);
  }
  goUp(S, e) {
    const P = this.GM.P;
    this.under = null;
    const y = smoothHeightAt(e.x, e.z) + CURB;
    P.pos.set(e.x, y + 0.05, e.z);
    P.vel.set(0, 0, 0); P.yaw = e.yaw;
    this.GM.camYawSet && this.GM.camYawSet(P.yaw);
    this.GM.toast(`${S.name}駅 から地上へ出た`, 2);
  }

  // ------------------------------------------------------------ 車内
  // 入力（ワールドの向き dx,dz と大きさ）で車内を歩く。戻り値 true で乗車中
  rideStep(dt, dx, dz, mag, run, act) {
    const r = this.ride, GM = this.GM, P = GM.P;
    let tr = r.tr, c = tr.cars[r.k];
    const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    // ワールド → 車のローカル
    const lvx = dx * cs - dz * sn, lvz = dx * sn + dz * cs;
    if (mag > 0.05 && r.sit) r.sit = false;
    if (act) {
      if (r.sit) r.sit = false;
      else if (Math.abs(r.lx) > 0.55 && !DOORS.some((d) => Math.abs(r.lz - d) < DOOR_HW + 0.2)) { r.sit = true; r.seat = r.lx > 0 ? 1 : -1; }
    }
    const sp = (run ? 3.4 : 1.9) * mag;
    if (!r.sit) {
      r.lx += lvx * sp * dt; r.lz += lvz * sp * dt;
      if (mag > 0.05) r.lyaw = Math.atan2(lvx, lvz);
    } else {
      r.lx += (r.seat * 1.05 - r.lx) * Math.min(1, dt * 8);
      r.lyaw = r.seat > 0 ? -Math.PI / 2 : Math.PI / 2;
    }
    const inDoor = DOORS.find((d) => Math.abs(r.lz - d) < DOOR_HW - 0.12);
    const maxX = inDoor !== undefined ? 1.3 : 0.92, minX = inDoor !== undefined && tr.door > 0.85 ? -1.7 : -maxX;
    // 降りる（ホーム側のドアが開いているとき）
    if (inDoor !== undefined && tr.door > 0.85 && r.lx < -1.42) {
      const lx = -CAR_HW - 0.45, wx = c.x + lx * cs + r.lz * sn, wz = c.z - lx * sn + r.lz * cs;
      P.pos.set(wx, c.y + FLOOR + 0.05, wz); P.vel.set(0, 0, 0); P.yaw = r.lyaw + c.yaw; P.onGround = true;
      if (!tr.L.elev) this.under = { L: tr.L, S: tr.L.st[tr.j] };
      this.ride = null;
      GM.toast(`${tr.L.st[tr.j].name}駅で降りた`, 2);
      return false;
    }
    r.lx = clamp(r.lx, r.sit ? -1.1 : minX, r.sit ? 1.1 : maxX);
    // となりの車両へ（貫通路）
    if (r.lz > CAR_L / 2 - 0.35) {
      if (r.k > 0 && Math.abs(r.lx) < 0.5) { r.k--; r.lz -= CAR_L + CAR_GAP; } else r.lz = CAR_L / 2 - 0.35;
    } else if (r.lz < -CAR_L / 2 + 0.35) {
      if (r.k < NCAR - 1 && Math.abs(r.lx) < 0.5) { r.k++; r.lz += CAR_L + CAR_GAP; } else r.lz = -CAR_L / 2 + 0.35;
    }
    c = tr.cars[r.k];
    this.placeRider();
    void sp;
    return true;
  }
  placeRider() {
    const r = this.ride, P = this.GM.P, c = r.tr.cars[r.k];
    const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    P.pos.set(c.x + r.lx * cs + r.lz * sn, c.y + FLOOR, c.z - r.lx * sn + r.lz * cs);
    P.yaw = r.lyaw + c.yaw;
    P.vel.set(0, 0, 0); P.onGround = true;
  }
  rideTick() {
    const r = this.ride;
    if (!r) return;
    this.placeRider();
    const tr = r.tr, L = tr.L;
    const nx = tr.state === 'dwell' ? tr.j : tr.next;
    this.prompt = { text: tr.state === 'dwell' ? `${L.st[tr.j].name}駅　ドアが${tr.door > 0.5 ? '開いています' : '閉まります'}${r.sit ? '' : `　${this.GM.touch ? '「入る」' : 'E'}: 座る`}` : `次は ${L.st[nx].name}　${Math.round(tr.v * 3.6)} km/h${r.sit ? `　${this.GM.touch ? '「入る」' : 'E'}: 立つ` : `　${this.GM.touch ? '「入る」' : 'E'}: 座る`}`, go: null, ride: true };
  }

  // 乗客（近くの車両だけ）: crowd に追加
  drawPassengers(crowd, camPos) {
    for (const tr of this.trains) for (const c of tr.cars) {
      if (!c.grp.visible) { continue; }
      const d2 = (c.x - camPos.x) ** 2 + (c.z - camPos.z) ** 2;
      if (d2 > 70 * 70) continue;
      if (!c.pas) {
        const rr = mulberry(hash01(tr.L.id, this.trains.indexOf(tr) * 7 + c.k, 91) * 1e9);
        c.pas = [];
        const n = 3 + Math.floor(rr() * 6);
        for (let i = 0; i < n; i++) {
          const p = makePerson(randomLook(rr));
          const sit = rr() < 0.75, side = rr() < 0.5 ? 1 : -1;
          const seg = [[-9.3, -7.4], [-5.6, -0.9], [0.9, 5.6], [7.4, 9.3]][Math.floor(rr() * 4)];
          p.lz = seg[0] + rr() * (seg[1] - seg[0]);
          p.lx = sit ? side * 1.05 : (rr() - 0.5) * 1.2;
          p.lyaw = sit ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : rr() * TAU;
          p.sit = sit ? 1 : 0; p.hands = 0; p.speed = 0;
          if (!sit && rr() < 0.5) p.hold = 1; else if (!sit && rr() < 0.6) p.phone = 1;
          c.pas.push(p);
        }
      }
      const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
      for (const p of c.pas) {
        p.x = c.x + p.lx * cs + p.lz * sn; p.z = c.z - p.lx * sn + p.lz * cs; p.y = c.y + FLOOR;
        p.yaw = p.lyaw + c.yaw;
        stepAnim(p, 0);
        crowd.add(p);
      }
    }
  }
  // 地図用
  mapLines() { return LINES.filter((L) => L.ok); }
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
void smooth;
