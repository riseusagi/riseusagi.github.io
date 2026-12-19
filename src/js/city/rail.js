// 鉄道: 高架 3 本（セントラル線・ノース線・サウス線）と地下鉄 3 本（メトロ1〜3号線）。島の端（海岸の手前）まで走り、町ごとに駅がある。駅（ホーム・階段・地下の駅）と、中を歩ける電車
// 線路は幹線道路（a,i）の真上・真下を通る。s は道路に沿った座標
import * as THREE from 'three';
import { G, lineCenter, lineSlope, baseHeight, urban, coastDist, cellInfo, ROADS, lineClass, CURB, smoothHeightAt, heightAt, floorHooks, groundHoles, placeName, streetName } from './world.js';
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
  { id: 0, name: 'セントラル線', a: 1, i: 0, elev: true, hub: true, col: [0.12, 0.62, 0.32], seat: [0.18, 0.45, 0.3], hex: '#2fb565' },
  { id: 1, name: 'メトロ1号線', a: 0, i: 0, elev: false, hub: true, col: [0.95, 0.5, 0.1], seat: [0.75, 0.25, 0.18], hex: '#ff8a1e' },
  { id: 2, name: 'ノース線', a: 1, i: -108, elev: true, col: [0.15, 0.45, 0.9], seat: [0.2, 0.3, 0.6], hex: '#2f7bff' },
  { id: 3, name: 'サウス線', a: 1, i: 120, elev: true, col: [0.85, 0.2, 0.3], seat: [0.55, 0.18, 0.22], hex: '#e8344f' },
  { id: 4, name: 'メトロ2号線', a: 0, i: -72, elev: false, col: [0.6, 0.3, 0.85], seat: [0.4, 0.22, 0.55], hex: '#a356f0' },
  { id: 5, name: 'メトロ3号線', a: 0, i: 108, elev: false, col: [0.1, 0.7, 0.8], seat: [0.12, 0.42, 0.5], hex: '#19b8cf' },
];
const SUBWAYS = () => LINES.filter((L) => !L.elev && L.ok);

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
  // 海岸の手前まで進んで、そこまでで最後に町だったところが終点（町と町のあいだは駅なしで走る）
  const scan = (sg) => {
    let last = 0;
    for (let s = 0; Math.abs(s) < 24000; s += sg * 100) {
      const f = frame(L, s, {});
      if (coastDist(f.x, f.z) < 650) break;
      if (urban(f.x, f.z) > 0.27) last = s;
    }
    return last;
  };
  const sA = scan(-1), sB = scan(1);
  // 駅: 中央（2 つの線の乗りかえ駅）から外へ約 900m ごと。両側に歩道のある街区があるところ
  const k0 = Math.ceil(sA / G) + 1, k1 = Math.floor(sB / G) - 2;
  const valid = (k) => { if (k < k0 || k > k1) return false; const [c0, c1] = sideCells(L, k); return c0.block && c1.block && !c0.park && !c1.park && c0.type >= 1 && c1.type >= 1; };
  let kc = null;
  for (let d = 0; d < 260 && kc === null; d++) for (const k of d ? [d, -d] : [0]) if (valid(k)) { kc = k; break; }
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
    if (S.k === kc && L.hub) { S.name = CENTRAL; return; }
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

// 地下鉄の入口（歩道から階段でホームの横の通路へ）。片側に 1 つずつ
const STEP_RUN = 0.3;
function entrances(L, S) {
  if (S.ent) return S.ent;
  const hw = ROADS[lineClass(L.i)].hw;
  S.ent = [-1, 1].map((sd) => {
    const oc = sd * (hw + 1.7), yp = railY(L, S.s + 17.5) + FLOOR, sBot = S.s + 19.5;
    const at = (q) => { const f = frame(L, q, {}); let h = -1e9; for (const d of [-0.8, 0, 0.8]) h = Math.max(h, heightAt(f.x + f.rx * (oc + d), f.z + f.rz * (oc + d))); return h; };
    let gy = at(sBot + 14.4);
    const n = Math.max(4, Math.round((gy - yp) / 0.25));
    const sTop = sBot + n * STEP_RUN;
    gy = at(sTop);
    return { sd, oc, hw: 1.2, yp, gy, n, rise: (gy - yp) / n, run: STEP_RUN, sBot, sTop, sOpen: sTop - 3.6, sEnd: S.s + 15.3, d0: S.s + 16, d1: S.s + 19 };
  });
  return S.ent;
}
function stairFloor(e, s) {
  if (s >= e.sTop) return e.gy;
  if (s <= e.sBot) return e.yp;
  return e.gy - Math.ceil((e.sTop - s) / e.run - 1e-6) * e.rise;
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
    GM.P.isPlayer = true;
    this.shaftMat = selfLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.02 }), { value: 0.1 });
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
      // 電車の本数: 1 往復にかかる時間から、どの駅でも 2 分おき（片道ずつ）に来るように決める。
      // 1 編成の 1 往復を先に走らせて記録し、その時間を n 等分した所に並べる（どれも同じ動きなので間隔はくずれない）
      const pro = { L, dir: 1, j: 0, s: L.st[0].s + TRAIN_L / 2, v: 0, state: 'dwell', t: 0, door: 0, next: 0 };
      const snaps = [], SDT = 0.5;
      let T = 0;
      for (let guard = 0; guard < 60000; guard++) {
        snaps.push({ dir: pro.dir, j: pro.j, s: pro.s, v: pro.v, state: pro.state, t: pro.t, next: pro.next });
        const wasBack = pro.dir < 0;
        this.runTrain(pro, SDT); T += SDT;
        if (wasBack && pro.dir > 0) break; // 1 往復
      }
      const n = Math.min(70, Math.max(2, Math.round(T / 120)));
      for (let t = 0; t < n; t++) {
        const q = snaps[Math.min(snaps.length - 1, Math.floor((t / n) * snaps.length))];
        const tr = this.makeTrain(L, q.dir, q.j, scene);
        Object.assign(tr, { dir: q.dir, j: q.j, s: q.s, v: q.v, state: q.state, t: q.t, next: q.next });
        this.trains.push(tr);
      }
    }
    // 地下鉄の入口の穴（歩道を描かない）。街を作る前に登録する
    for (const L1 of SUBWAYS()) for (const S of L1.st) for (const e of entrances(L1, S)) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const q of [e.sOpen, e.sTop]) for (const o of [e.oc - e.hw - 0.01, e.oc + e.hw + 0.01]) {
        const f = frame(L1, q, {}), x = f.x + f.rx * o, z = f.z + f.rz * o;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      groundHoles.push({ x0, x1, z0, z1 });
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
    this.uSelf.value = 0.04 + night * 0.1;
    this.uUnder.value = 0.1;
    // 電車の運行
    for (const tr of this.trains) this.runTrain(tr, dt);
    // 地下にいるか（位置で決める。死んだり捕まったりして地上へ移っても自然に戻る）
    if (P.car || this.ride) this.under = null;
    else { const zn = this.zone(P.pos.x, P.pos.z, P.pos.y + 0.05); this.under = zn && zn.deep ? zn : null; }
    // 電車の位置と見た目
    const underView = !!this.under || !!(this.ride && !this.ride.tr.L.elev);
    for (const tr of this.trains) {
      const near = Math.abs(this.carCenterS(tr, 1) - (tr.L.a === 1 ? camPos.x : camPos.z)) < 1400 && Math.abs((tr.L.a === 1 ? camPos.z : camPos.x) - tr.L.i * G) < 1400;
      const show = !!(near && (tr.L.elev || underView));
      // 遠い電車は位置を計算しない（近くの判定に引っかからないよう遠くへ）
      if (!near) { for (const c of tr.cars) { c.x = c.z = 1e9; if (c.grp.visible) c.grp.visible = false; } continue; }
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
    else if (!P.car && !P.mech) this.footInteract(dt);
  }

  runTrain(tr, dt) {
    const L = tr.L, st = L.st;
    const vmax = L.elev ? 30 : 33, acc = 1.15, dec = 1.25; // 2026-12-15 に速く（元は 19/21 m/s）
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
    const underView = !!this.under || !!(this.ride && !this.ride.tr.L.elev);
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
    const mb = new MeshBuilder({ color: true }), ub = new MeshBuilder({ color: true }), sb = new MeshBuilder({ color: true });
    if (s1 > s0) { if (L.elev) this.buildElev(L, sec, s0, s1, mb); else this.buildSub(L, sec, s0, s1, mb, ub, sb); }
    const add = (b, mat, under) => {
      if (b.empty) return null;
      const m = new THREE.Mesh(b.build(), mat); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false;
      this.GM.scene.add(m); sec.meshes.push(m); return m;
    };
    add(mb, this.concrete);
    sec.under = add(ub, this.underMat, true);
    add(sb, this.shaftMat);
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
  buildSub(L, sec, s0, s1, mb, ub, sb) {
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
        const dr = S ? entrances(L, S).find((e) => e.sd === sd) : null;
        const piece = (a, b, lo) => {
          if (b - a < 0.05) return;
          const fa = frame(L, a, {}), fb = frame(L, b, {}), ya = railY(L, a), yb = railY(L, b), fc = frame(L, (a + b) / 2, {}), yc = (ya + yb) / 2;
          slab(ub, fa, fb, sd > 0 ? W : -W - 0.3, sd > 0 ? W + 0.3 : -W, lo === null ? ya - 0.2 : ya + lo, ya + H, lo === null ? yb - 0.2 : yb + lo, yb + H, S ? TILEC : DARKW, sd > 0 ? 'l' : 'r');
          this.addStatic(sec, ostatic(fc, sd * (W + 0.25), 0, 0.25, (b - a) / 2 + 0.05, lo === null ? yc - 0.5 : yc + lo, yc + H, { building: true }));
        };
        // 入口の通路への出入り口
        if (dr && dr.d0 < sb && dr.d1 > s) { piece(s, dr.d0, null); piece(dr.d1, sb, null); piece(dr.d0, dr.d1, FLOOR + 2.3); }
        else piece(s, sb, null);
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
    // 入口: 歩道の小屋から階段を下りて、ホームの横の通路へ
    for (const S of L.st) {
      if (S.s < s0 || S.s >= s1) continue;
      this.signAt(L, S, 1);
      for (const e of entrances(L, S)) this.buildEntrance(L, S, e, sec, sb, mb);
    }
  }
  buildEntrance(L, S, e, sec, sb, mb) {
    const STEP = [0.52, 0.51, 0.49], RISER = [0.32, 0.31, 0.3], NOSE = [0.85, 0.7, 0.15], WALLC = [0.66, 0.66, 0.63], CEILC = [0.42, 0.43, 0.45], LAMP = [2.2, 2.1, 1.9], KIOSK = [0.3, 0.33, 0.36], ROOF = [0.25, 0.27, 0.3], GLASSY = [0.55, 0.6, 0.62];
    const F = (q) => frame(L, q, {});
    const { oc, sd, yp, gy } = e, hwS = e.hw;
    // 段
    for (let q = 0; q < e.n; q++) {
      const sa = e.sTop - (q + 1) * e.run, sz = e.sTop - q * e.run;
      const fq = F((sa + sz) / 2), top = gy - (q + 1) * e.rise;
      obox(sb, fq, oc, 0, hwS, e.run / 2, yp - 0.2, top, STEP, 't');
      obox(sb, fq, oc, 0, hwS, e.run / 2, top - e.rise, top, RISER, 'k');
      obox(sb, F(sa + 0.05), oc, 0, hwS, 0.04, top, top + 0.004, NOSE, 't');
    }
    // 下の踊り場と通路の床
    slab(sb, F(e.sEnd), F(e.sBot), oc - hwS, oc + hwS, 0, yp, 0, yp, STEP, 't');
    const pa = Math.min(sd * 7.9, oc - sd * hwS), pb = Math.max(sd * 7.9, oc - sd * hwS);
    slab(sb, F(e.d0), F(e.d1), pa, pb, 0, yp, 0, yp, STEP, 't');
    slab(sb, F(e.d0), F(e.d1), pa, pb, yp + 2.3, yp + 2.45, yp + 2.3, yp + 2.45, CEILC, 'b');
    obox(sb, F(e.d0 - 0.05), (pa + pb) / 2, 0, (pb - pa) / 2, 0.05, yp, yp + 2.3, WALLC, 'f');
    obox(sb, F(e.d1 + 0.05), (pa + pb) / 2, 0, (pb - pa) / 2, 0.05, yp, yp + 2.3, WALLC, 'k');
    for (const d of [e.d0 - 0.1, e.d1 + 0.1]) this.addStatic(sec, ostatic(F(d), (pa + pb) / 2, 0, (pb - pa) / 2, 0.1, yp - 0.3, yp + 2.4, { building: true }));
    // 地下の壁（外側はずっと、ホーム側は通路のところをあける）と天井
    const wall = (o, nrm, a, b, top) => {
      if (b - a < 0.05) return;
      slab(sb, F(a), F(b), nrm > 0 ? o - 0.2 : o, nrm > 0 ? o : o + 0.2, yp - 0.2, top, yp - 0.2, top, WALLC, nrm > 0 ? 'r' : 'l');
      this.addStatic(sec, ostatic(F((a + b) / 2), o + (nrm > 0 ? -0.1 : 0.1), 0, 0.1, (b - a) / 2 + 0.05, yp - 0.5, Math.min(top, gy - 0.35), { building: true }));
    };
    const outer = oc + sd * hwS, inner = oc - sd * hwS;
    wall(outer, -sd, e.sEnd, e.sOpen, gy - 0.3);
    wall(inner, sd, e.sEnd, e.d0, gy - 0.3);
    wall(inner, sd, e.d1, e.sOpen, gy - 0.3);
    // 天井: カメラが突き抜けないよう当たり判定をつける（ないと天井と地面のすき間に入り、内側しか描いていない壁・天井が穴に見えた）
    slab(sb, F(e.sEnd), F(e.sOpen), oc - hwS - 0.2, oc + hwS + 0.2, gy - 0.5, gy - 0.3, gy - 0.5, gy - 0.3, CEILC, 'tb');
    this.addStatic(sec, ostatic(F((e.sEnd + e.sOpen) / 2), oc, 0, hwS + 0.2, (e.sOpen - e.sEnd) / 2 + 0.1, gy - 0.5, gy - 0.3, { building: true }));
    for (let q = e.sEnd + 1.5; q < e.sOpen - 0.5; q += 3) obox(sb, F(q), oc, 0, 0.12, 0.5, gy - 0.53, gy - 0.5, LAMP, 'b');
    obox(sb, F(e.sEnd), oc, 0, hwS, 0.1, yp - 0.2, gy - 0.3, WALLC, 'f');
    this.addStatic(sec, ostatic(F(e.sEnd - 0.05), oc, 0, hwS + 0.1, 0.12, yp - 0.5, gy - 0.35, { building: true }));
    // 線の色の帯と案内
    slab(sb, F(e.sEnd), F(e.sOpen), outer + (sd > 0 ? -0.21 : 0.2), outer + (sd > 0 ? -0.2 : 0.21), yp + 1.4, yp + 1.6, gy - 1.6, gy - 1.4, L.col, sd > 0 ? 'l' : 'r');
    // 地上の小屋（屋根・横の壁・奥の壁）。手前（+s）が入口
    const len = e.sTop - e.sOpen, fmid = F((e.sOpen + e.sTop) / 2);
    for (const ws of [-1, 1]) {
      obox(sb, fmid, oc + ws * (hwS + 0.06), 0, 0.06, len / 2, yp - 0.2, gy, WALLC, ws > 0 ? 'l' : 'r');
      obox(mb, fmid, oc + ws * (hwS + 0.06), 0, 0.06, len / 2, gy, gy + 2.7, ws * sd > 0 ? KIOSK : GLASSY, 'lrtfk');
      this.addStatic(sec, ostatic(fmid, oc + ws * (hwS + 0.06), 0, 0.07, len / 2 + 0.05, yp - 0.5, gy + 2.95, { building: true }));
    }
    obox(sb, F(e.sOpen - 0.08), oc, 0, hwS + 0.12, 0.08, gy - 0.3, gy, WALLC, 'f');
    obox(mb, F(e.sOpen - 0.08), oc, 0, hwS + 0.12, 0.08, gy, gy + 2.7, KIOSK, 'lrtfk');
    this.addStatic(sec, ostatic(F(e.sOpen - 0.08), oc, 0, hwS + 0.12, 0.1, gy - 0.4, gy + 2.95, { building: true }));
    obox(mb, F((e.sOpen + e.sTop) / 2 + 0.2), oc, 0, hwS + 0.25, len / 2 + 0.45, gy + 2.7, gy + 2.95, ROOF, 'tblrfk');
    obox(mb, F(e.sTop + 0.6), oc, 0, hwS + 0.2, 0.05, gy + 2.2, gy + 2.7, L.col, 'f');
    obox(mb, F(e.sTop + 1.6), oc + sd * 0.7, 0, 0.08, 0.08, gy, gy + 3.9, [0.4, 0.4, 0.42], 'lrfk');
    obox(mb, F(e.sTop + 1.6), oc + sd * 0.7, 0, 0.5, 0.12, gy + 3.4, gy + 4.4, L.col, 'tlrfk');
    // 人（市民）は入らない（プレイヤーと警官だけ通れる）
    this.addStatic(sec, ostatic(F(e.sTop + 0.15), oc, 0, hwS + 0.1, 0.12, gy - 0.3, gy + 2.0, { pedOnly: true }));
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
      const oc = g.L.a === 1 ? cam.z : cam.x;
      g.grp.visible = Math.abs(sc - g.S.s) < 500 && Math.abs(oc - g.L.i * G) < 500 && (!g.under || underView);
    }
  }

  // ------------------------------------------------------------ 地下
  // 地下のどこにいるか（位置だけで決まる）。{ L, S, e（入口の階段にいる）, kind } か null
  zone(x, z, y) {
    if (y === undefined) return null;
    for (const L of SUBWAYS()) { const r = this.zoneL(L, x, z, y); if (r) return r; }
    return null;
  }
  zoneL(L, x, z, y) {
    const s = L.a === 0 ? z : x, cr = (L.a === 0 ? x : z) - L.i * G;
    if (Math.abs(cr) > 60 || s < L.s0 - 100 || s > L.s1 + 100) return null;
    const f = frame(L, s, {}), off = (x - f.x) * f.rx + (z - f.z) * f.rz;
    if (Math.abs(off) > 11.5) return null;
    const S = this.stationAt(L, s, 60);
    if (S) for (const e of entrances(L, S)) {
      if (Math.abs(off - e.oc) < e.hw + 0.1 && s > e.sEnd - 0.3 && s < e.sTop + 0.2) {
        if (s >= e.sOpen ? y < e.gy + 0.6 : y < e.gy - 0.6) return { L, S, e, kind: 'stair', floor: stairFloor(e, s), deep: y < e.gy - 1.0 };
        return null;
      }
      const lo = Math.min(e.sd * 7.9, e.oc - e.sd * e.hw), hi = Math.max(e.sd * 7.9, e.oc - e.sd * e.hw);
      if (off > lo && off < hi && s > e.d0 && s < e.d1 && y < e.yp + 3) return { L, S, e: null, kind: 'door', floor: e.yp, deep: true };
    }
    if (Math.abs(off) > 9) return null;
    const ry = railY(L, s);
    if (y > ry + 8) return null;
    return { L, S, e: null, kind: 'hall', floor: ry - 0.2, deep: true };
  }
  underFloor(x, z, y) {
    const zn = this.zone(x, z, y);
    return zn ? zn.floor : null;
  }
  // 外からの視点（視点切り替え）: 乗っている車両のまわりを回るカメラの中心と距離
  // 地下鉄はトンネルの中なので、最後の車両の後ろ（線路の上）に置いた追いかけるカメラ（cam）
  camTarget() {
    const tr = this.ride.tr, c = tr.cars[this.ride.k];
    if (tr.L.elev) return { x: c.x, y: c.y + 2.2, z: c.z, dist: 24 };
    let tail = tr.cars[0];
    for (const b of tr.cars) if ((b.s - tail.s) * tr.dir < 0) tail = b;
    const s = tail.s - tr.dir * (CAR_L / 2 + 10), f = frame(tr.L, s, {}), o = tr.dir * TRACK;
    return { x: tail.x, y: tail.y + 2.0, z: tail.z, cam: { x: f.x + f.rx * o, y: railY(tr.L, s) + 3.0, z: f.z + f.rz * o } };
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
    if (this.under && this.under.e) {
      const e = this.under.e, L = this.under.L;
      const s = L.a === 0 ? p.z : p.x, f = frame(L, s, {});
      const off = (p.x - f.x) * f.rx + (p.z - f.z) * f.rz;
      const o2 = clamp(off, e.oc - e.hw + 0.4, e.oc + e.hw - 0.4), s2 = clamp(s, e.sEnd + 0.35, e.sTop + 6);
      p.x += f.rx * (o2 - off) + f.tx * (s2 - s); p.z += f.rz * (o2 - off) + f.tz * (s2 - s);
      p.y = Math.max(p.y, stairFloor(e, s2) + 0.4);
      if (s2 < e.sOpen - 0.2) p.y = Math.min(p.y, e.gy - 0.55);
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
    this.prompt = null;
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
      this.ride = null; this.prompt = null;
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
    // 体の見た目も同じ所へ（電車が動いたあとにもう一度置くので、ずれるとガクガクして見えた）
    const ps = P.person; ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw;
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
  // 乗客の今の位置（車両のローカル → ワールド）
  pasPos(c, p, out) {
    const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    out.x = c.x + p.lx * cs + p.lz * sn; out.z = c.z - p.lx * sn + p.lz * cs; out.y = c.y + FLOOR;
    return out;
  }
  // 乗客を殴る・撃つ: 倒れる（体力が尽きたら起きない）、同じ車両の人は手を上げる
  hurtPassenger(c, p, dmg, dir) {
    const GM = this.GM;
    if (p.dead) return 0;
    p.hp = (p.hp ?? 60) - dmg;
    p.sit = 0; p.phone = 0; p.hold = 0; p.hands = 0;
    if (dir) { p.lyaw = Math.atan2(-dir.x, -dir.z) - c.yaw; }
    const pos = this.pasPos(c, p, {});
    if (p.hp <= 0) { p.dead = true; p.downT = 1e9; GM.onPedKilled({ role: 'civ', pos: new THREE.Vector3(pos.x, pos.y, pos.z) }); }
    else { p.downT = 2.5 + Math.random() * 2; GM.onPedHurt({ role: 'civ', pos: new THREE.Vector3(pos.x, pos.y, pos.z) }, dmg); }
    for (const q of c.pas) if (q !== p && !q.dead) { q.scareT = 8 + Math.random() * 6; q.phone = 0; }
    return p.dead ? 2 : 1;
  }
  // 殴る: 目の前の乗客
  punchPassenger(pos, fx, fz, dmg) {
    const w = {};
    for (const tr of this.trains) for (const c of tr.cars) {
      if (!c.pas || !c.grp.visible || (c.x - pos.x) ** 2 + (c.z - pos.z) ** 2 > 400) continue;
      for (const p of c.pas) {
        if (p.dead) continue;
        this.pasPos(c, p, w);
        const dx = w.x - pos.x, dz = w.z - pos.z, d = Math.hypot(dx, dz);
        if (d > 1.6 || d < 0.01 || (dx * fx + dz * fz) / d < 0.4 || Math.abs(w.y - pos.y) > 1.3) continue;
        this.hurtPassenger(c, p, dmg, { x: fx, z: fz });
        return w;
      }
    }
    return null;
  }
  // 弾: 線分 o + d*t で当たる乗客（立っている人は円柱、座っている・倒れている人は低い円柱）
  rayPassengers(o, d, best, tmin) {
    let hit = null;
    const dxz = d.x * d.x + d.z * d.z, w = {};
    if (dxz < 1e-6) return null;
    for (const tr of this.trains) for (const c of tr.cars) {
      if (!c.pas || !c.grp.visible) continue;
      const qx = c.x - o.x, qz = c.z - o.z, al = (qx * d.x + qz * d.z) / Math.sqrt(dxz);
      if (al < -15 || al > best + 15) continue;
      for (const p of c.pas) {
        this.pasPos(c, p, w);
        const t0 = ((w.x - o.x) * d.x + (w.z - o.z) * d.z) / dxz;
        if (t0 < tmin || t0 > best + 1) continue;
        const cx = o.x + d.x * t0 - w.x, cz = o.z + d.z * t0 - w.z, h2 = cx * cx + cz * cz, rr = p.lie > 0.5 ? 0.7 : 0.33;
        if (h2 > rr * rr) continue;
        const t = t0 - Math.sqrt(rr * rr - h2) / Math.sqrt(dxz);
        const y = o.y + d.y * Math.max(t, t0 * 0.5 + t * 0.5) - w.y;
        const top = p.lie > 0.5 ? 0.6 : p.sit ? 1.4 : 1.85;
        if (y < -0.1 || y > top) continue;
        if (t < best && t > tmin) { best = t; hit = { kind: 'pas', t, obj: p, car: c, head: p.lie < 0.5 && y > top - 0.33 }; }
      }
    }
    return hit;
  }

  drawPassengers(crowd, camPos, dt = 1 / 60) {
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
        // 殴られた・撃たれた: 倒れて、しばらくすると起きる。まわりの人は手を上げてしゃがむ
        if (p.downT > 0) { p.downT -= dt; p.lie = Math.min(1, p.lie + dt * 3.5); p.lieDir = 1; }
        else if (p.lie > 0) p.lie = Math.max(0, p.lie - dt * 1.6);
        if (p.scareT > 0) { p.scareT -= dt; p.sit = 0; p.hands = Math.min(1, p.hands + dt * 4); p.crouch = Math.min(1, p.crouch + dt * 3); }
        else if (p.hands > 0 && !p.downT) { p.hands = Math.max(0, p.hands - dt * 2); p.crouch = Math.max(0, p.crouch - dt * 2); }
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
