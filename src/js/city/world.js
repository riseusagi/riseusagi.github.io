// 世界の定義（すべて座標からの決定的な関数）: 都市度・地形の高さ・道路網・街区・信号・地名
import { simplex2, hash01, smooth } from './noise.js';

export const G = 100;          // 道路グリッドの間隔(m)。1チャンク = 1セル = G×G
export const ART = 6 * G;      // 幹線道路の間隔
export const CURB = 0.15;      // 歩道の段差
export const SURF = { ASPHALT: 0, CONCRETE: 1, GRASS: 2, DIRT: 3 };
export const SURF_MU = [1.0, 0.92, 0.62, 0.55];
export const SURF_RR = [0.012, 0.014, 0.045, 0.06];

// 道路クラス: 0=4車線幹線(中央分離帯) 1=郊外の2車線幹線 2=2車線 3=生活道路
export const ROADS = [
  { lanes: 2, laneW: 3.5, median: 0.6, edge: 0.7, speed: 24, name: '幹線' },
  { lanes: 1, laneW: 3.7, median: 0.12, edge: 1.0, speed: 22, name: '県道' },
  { lanes: 1, laneW: 3.5, median: 0.12, edge: 1.0, speed: 14, name: '通り' },
  { lanes: 1, laneW: 3.1, median: 0.1, edge: 0.5, speed: 11, name: '生活道路' },
];
for (const r of ROADS) r.hw = r.median + r.lanes * r.laneW + r.edge;

export function lineClass(i) {
  if (((i % 6) + 6) % 6 !== 0) return (i & 1) ? 3 : 2;
  return (((i % 12) + 12) % 12 === 0) ? 0 : 1;
}

// ---------------------------------------------------------------- 世界の端（半径 40km の島。外は砂浜と海）
export const WORLD_R = 40000, SEA_Y = 0, BEACH_W = 95;
const COAST_IN2 = (WORLD_R - 1800) ** 2;
export function coastR(ang) {
  return WORLD_R + 260 * Math.sin(7 * ang + 1.3) + 150 * Math.sin(23 * ang + 0.4) + 70 * Math.sin(61 * ang + 2.1);
}
// 海岸線までの距離（陸側が正、海側が負）。島の内側は大きな値を返す
export function coastDist(x, z) {
  const r2 = x * x + z * z;
  if (r2 < COAST_IN2) return 1e4;
  return coastR(Math.atan2(z, x)) - Math.sqrt(r2);
}
// 海岸の高さ: 砂浜は海面の少し上、海の中は沖へ向かって深くなる
function coastProfile(cd) { return cd >= 0 ? 0.9 + cd * 0.012 : Math.max(-26, 0.9 + cd * 0.055); }
export function coastK(cd) { return smooth(BEACH_W, 650, cd); }

// ---------------------------------------------------------------- 山岳地帯（未開拓地）
// wildNoise が高いところは街にならず、山と森になる。道は 1200m ごとの幹線だけ
export function wildNoise(x, z) {
  return simplex2(x * 0.00019 - 21.7, z * 0.00019 + 14.9) * 0.8 + simplex2(x * 0.0006 + 8.1, z * 0.0006 - 2.6) * 0.2;
}
export function wildness(x, z, u = urban(x, z)) {
  return smooth(0.04, 0.32, wildNoise(x, z)) * (1 - smooth(0.12, 0.3, u)) * smooth(350, 1300, coastDist(x, z));
}
// 山の高さ（道からはなれるほど高くなる。道そのものは baseHeight のまま）
export function mountainHeight(x, z, w) {
  if (w <= 0) return 0;
  let r1 = 1 - Math.abs(simplex2(x * 0.0011 + 5.2, z * 0.0011 - 7.4)); r1 *= r1;
  let r2 = 1 - Math.abs(simplex2(x * 0.0029 - 1.9, z * 0.0029 + 3.7)); r2 *= r2;
  const big = simplex2(x * 0.00045 + 2.2, z * 0.00045 + 6.1) * 0.5 + 0.5;
  return w * (80 + 200 * big) * (0.55 * r1 + 0.3 * r2 + 0.15 * (simplex2(x * 0.009, z * 0.009) * 0.5 + 0.5));
}

// ---------------------------------------------------------------- 都市度・高さ
export function urban(x, z) {
  const n = simplex2(x * 0.00034 + 11.3, z * 0.00034 - 7.1) * 0.7 + simplex2(x * 0.0009 - 3.3, z * 0.0009 + 5.5) * 0.3;
  let u = 0.43 + n * 0.95 - 0.7 * smooth(-0.02, 0.3, wildNoise(x, z));
  const d = Math.sqrt(x * x + z * z);
  const c = 0.95 - d / 2600;
  if (c > u) u = c;
  if (d > WORLD_R - 1800) u *= smooth(300, 1500, coastDist(x, z)); // 海の近くは田園
  return u < 0 ? 0 : u > 1 ? 1 : u;
}

export function baseHeight(x, z, u) {
  const h = 24 * simplex2(x * 0.00042 + 1.7, z * 0.00042 + 9.2)
    + 9 * simplex2(x * 0.0012 - 4.1, z * 0.0012 + 2.3)
    + 3 * simplex2(x * 0.0033 + 7.7, z * 0.0033 - 6.6);
  const f = smooth(0.3, 0.62, u);
  let m = simplex2(x * 0.00025 - 5.5, z * 0.00025 + 3.3);
  m = m > 0 ? 42 * m * Math.sqrt(m) : 0;
  const hb = h * (1 - 0.82 * f) + m * (1 - f);
  const cd = coastDist(x, z);
  if (cd > 650) return hb;
  const pr = coastProfile(cd);
  return pr + (Math.max(hb, pr) - pr) * coastK(cd);
}

export function detailHeight(x, z) {
  return 4.5 * simplex2(x * 0.0062 + 3.3, z * 0.0062 - 1.1) + 1.2 * simplex2(x * 0.021 - 9.9, z * 0.021 + 4.4);
}

export function ruralFactor(u) { return 1 - smooth(0.2, 0.3, u); }

// ---------------------------------------------------------------- 道路網
const segCache = new Map();
export function segExists(a, i, k) {
  const c = lineClass(i);
  const s = (k + 0.5) * G, L = i * G;
  const x = a === 0 ? L : s, z = a === 0 ? s : L;
  // 海の近くで道は終わる（両端と中央で判定）
  if (x * x + z * z > COAST_IN2) {
    const e0x = a === 0 ? L : k * G, e0z = a === 0 ? k * G : L, e1x = a === 0 ? L : (k + 1) * G, e1z = a === 0 ? (k + 1) * G : L;
    if (Math.min(coastDist(x, z), coastDist(e0x, e0z), coastDist(e1x, e1z)) < 260) return false;
  }
  if (c <= 1) return true;
  const key = ((i + 1e6) * 2e6 + (k + 1e6)) * 2 + a;
  let v = segCache.get(key);
  if (v !== undefined) return v;
  const u = urban(x, z); v = c === 2 ? u > 0.32 : u > 0.55;
  if (segCache.size > 400000) segCache.clear();
  segCache.set(key, v);
  return v;
}

// 郊外の幹線は曲がりくねる（幹線どうしの交差点では 0・傾き 0）
export function lineOffset(a, i, s) {
  if (lineClass(i) > 1) return 0;
  const L = i * G;
  const u = a === 0 ? urban(L, s) : urban(s, L);
  if (u >= 0.2) return 0;
  const r = Math.min(1, (0.2 - u) / 0.12);
  const f = s / ART;
  const w = Math.sin(Math.PI * (f - Math.floor(f)));
  return w * w * r * 48 * simplex2(i * 7.31 + a * 53.7, s * 0.0045);
}
export function lineSlope(a, i, s) {
  if (lineClass(i) > 1) return 0;
  return (lineOffset(a, i, s + 0.75) - lineOffset(a, i, s - 0.75)) / 1.5;
}

export const RQ = { perp: 0, d: 0, hw: 0, cls: 0, a: 0, i: 0, s: 0, tx: 0, tz: 1 };
function testLine(a, i, p, s, best) {
  const k = Math.floor(s / G);
  if (!segExists(a, i, k)) return best;
  const off = lineOffset(a, i, s);
  const d = p - (i * G + off);
  if (d > 120 || d < -120) return best;
  const slope = off !== 0 ? lineSlope(a, i, s) : 0;
  const inv = 1 / Math.sqrt(1 + slope * slope);
  const perp = Math.abs(d) * inv;
  const cls = lineClass(i), hw = ROADS[cls].hw;
  const m = perp - hw;
  if (m < best) {
    best = m;
    RQ.perp = perp; RQ.d = d * inv; RQ.hw = hw; RQ.cls = cls; RQ.a = a; RQ.i = i; RQ.s = s;
    if (a === 0) { RQ.tx = slope * inv; RQ.tz = inv; } else { RQ.tx = inv; RQ.tz = slope * inv; }
    RQ.found = true;
  }
  return best;
}
// 最寄りの道路（路肩からの距離 perp-hw が maxM 未満のもの）。無ければ null
export function roadQuery(x, z, maxM = 60) {
  RQ.found = false;
  let best = maxM;
  const ix = Math.round(x / G);
  for (let i = ix - 1; i <= ix + 1; i++) best = testLine(0, i, x, z, best);
  const ax = Math.round(x / ART) * 6;
  if (ax < ix - 1 || ax > ix + 1) best = testLine(0, ax, x, z, best);
  const iz = Math.round(z / G);
  for (let j = iz - 1; j <= iz + 1; j++) best = testLine(1, j, z, x, best);
  const az = Math.round(z / ART) * 6;
  if (az < iz - 1 || az > iz + 1) best = testLine(1, az, z, x, best);
  return RQ.found ? RQ : null;
}

// 交差点の腕: N=+z方向, S=-z, E=+x, W=-x
export function nodeArms(cx, cz) {
  return {
    N: segExists(0, cx, cz), S: segExists(0, cx, cz - 1),
    E: segExists(1, cz, cx), W: segExists(1, cz, cx - 1),
  };
}
export function nodeCrossing(cx, cz) {
  const v = segExists(0, cx, cz) || segExists(0, cx, cz - 1);
  const h = segExists(1, cz, cx) || segExists(1, cz, cx - 1);
  return v && h;
}
// 線 a,i 上の node（s=k*G）で、交差道路に食われる長さ
export function nodeClear(a, i, k) {
  if (a === 0) { // 縦の線 i、node(i,k)、交差は横線 k
    return (segExists(1, k, i) || segExists(1, k, i - 1)) ? ROADS[lineClass(k)].hw : 0;
  }
  return (segExists(0, k, i) || segExists(0, k, i - 1)) ? ROADS[lineClass(k)].hw : 0;
}

export function lineCenter(a, i, s, out) {
  const off = lineOffset(a, i, s);
  if (a === 0) { out.x = i * G + off; out.z = s; } else { out.x = s; out.z = i * G + off; }
  return out;
}
export function laneOffset(cls, lane) { const R = ROADS[cls]; return R.median + R.laneW * (lane + 0.5); }
// 車線の中心点（dir=+1 で s 増加方向に走る。右側通行）
export function lanePoint(a, i, s, dir, lane, out) {
  lineCenter(a, i, s, out);
  const sl = lineSlope(a, i, s);
  const inv = 1 / Math.sqrt(1 + sl * sl);
  let tx, tz;
  if (a === 0) { tx = sl * inv; tz = inv; } else { tx = inv; tz = sl * inv; }
  tx *= dir; tz *= dir;
  const o = laneOffset(lineClass(i), lane);
  out.x += -tz * o; out.z += tx * o;
  out.dx = tx; out.dz = tz;
  return out;
}

// ---------------------------------------------------------------- セル（街区）
const cellCache = new Map();
function cellType(u) { return u < 0.32 ? 0 : u < 0.5 ? 1 : u < 0.7 ? 2 : 3; } // 0田園 1郊外 2市街 3都心
export const TYPE_NAME = ['田園', '郊外', '市街地', 'ダウンタウン', '山岳地帯（未開拓地）', '海岸（ここが世界の端）'];
export function cellInfo(cx, cz) {
  const key = (cx + 1e6) * 2e6 + (cz + 1e6);
  let c = cellCache.get(key);
  if (c) return c;
  const x0 = cx * G, z0 = cz * G;
  const u = urban(x0 + G / 2, z0 + G / 2);
  const type = cellType(u);
  const h = hash01(cx, cz, 77);
  c = { cx, cz, u, type, h, park: false, lawn: false, block: null };
  if (type > 0) {
    c.park = h < (type === 1 ? 0.05 : 0.075) && Math.abs(cx) + Math.abs(cz) > 1;
    c.lawn = type === 1 || c.park;
    const W = segExists(0, cx, cz), E = segExists(0, cx + 1, cz), S = segExists(1, cz, cx), N = segExists(1, cz + 1, cx);
    const nb = (dx, dz) => cellType(urban(x0 + G / 2 + dx * G, z0 + G / 2 + dz * G)) > 0;
    const b = {
      x0: x0 + (W ? ROADS[lineClass(cx)].hw : 0), x1: x0 + G - (E ? ROADS[lineClass(cx + 1)].hw : 0),
      z0: z0 + (S ? ROADS[lineClass(cz)].hw : 0), z1: z0 + G - (N ? ROADS[lineClass(cz + 1)].hw : 0),
      W, E, S, N,
      sw: type === 1 ? 2.6 : type === 2 ? 3.8 : 4.6,
    };
    // 段差（縁石）がある辺: 道路側、または隣が田園
    b.cW = W || !nb(-1, 0); b.cE = E || !nb(1, 0); b.cS = S || !nb(0, -1); b.cN = N || !nb(0, 1);
    c.block = b;
  }
  if (cellCache.size > 120000) cellCache.clear();
  cellCache.set(key, c);
  return c;
}

// 田園の土地利用（畑の区画）: 0草地 1緑の作物 2耕した土 3麦
export function fieldType(x, z) {
  const fx = Math.floor((x + 13) / 70), fz = Math.floor((z - 29) / 55);
  const r = hash01(fx, fz, 404);
  if (simplex2(x * 0.0021 + 4.4, z * 0.0021 - 8.8) > 0.25) return 0; // 森・牧草地
  return r < 0.35 ? 0 : r < 0.6 ? 1 : r < 0.8 ? 2 : 3;
}
export function forestDensity(x, z) {
  return smooth(0.15, 0.45, simplex2(x * 0.0021 + 4.4, z * 0.0021 - 8.8)) * 0.9 + 0.1 * smooth(0.3, 0.6, simplex2(x * 0.01, z * 0.01));
}

// ---------------------------------------------------------------- 地面の問い合わせ
function surfH(x, z, u, mask, mm = 0) {
  let h = baseHeight(x, z, u);
  if (mask > 0) { const cd = coastDist(x, z); if (cd < 650) mask *= coastK(cd); }
  if (mask > 0) h += detailHeight(x, z) * mask;
  if (mm > 0) h += mountainHeight(x, z, mm);
  return h;
}
// 山の高さのかかり方（道の近くは平ら、はなれるほど山）
// 県道・幹線（600m ごと）までの距離。山の中で道があるのはこれだけなので連続な距離になる
function mainRoadDist(x, z) {
  let m = 1e9;
  for (const i of [Math.floor(x / ART) * 6, Math.ceil(x / ART) * 6]) m = Math.min(m, Math.abs(x - i * G - lineOffset(0, i, z)) - ROADS[lineClass(i)].hw);
  for (const j of [Math.floor(z / ART) * 6, Math.ceil(z / ART) * 6]) m = Math.min(m, Math.abs(z - j * G - lineOffset(1, j, x)) - ROADS[lineClass(j)].hw);
  return m;
}
function mtnMask(x, z, u) {
  const w = wildness(x, z, u);
  if (w <= 0) return 0;
  const m = mainRoadDist(x, z);
  return w * (0.45 * smooth(8, 110, m) + 0.55 * smooth(40, 260, m));
}
export const GI = { h: 0, nx: 0, ny: 1, nz: 0, surf: 0, onRoad: false, roadM: 99, u: 0, wild: 0 };
export function wildAt(x, z) { const u = urban(x, z); return ruralFactor(u) > 0 ? mtnMask(x, z, u) : 0; }
// 地面の高さ・法線・路面。normal=false なら法線を省く
export function groundInfo(x, z, normal = true) {
  const u = urban(x, z);
  const rural = ruralFactor(u);
  const rq = roadQuery(x, z, 40);
  let roadM = 99;
  if (rq) roadM = rq.perp - rq.hw;
  const onRoad = roadM < 0;
  const mask = rural > 0 ? (rq ? smooth(2, 18, roadM) : 1) * rural : 0;
  const mm = rural > 0 ? mtnMask(x, z, u) : 0;
  let h = surfH(x, z, u, mask, mm);
  let surf;
  if (onRoad) surf = SURF.ASPHALT;
  else {
    const c = cellInfo(Math.floor(x / G), Math.floor(z / G));
    const b = c.block;
    if (b && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) {
      let e = 1;
      if (b.cW) e = Math.min(e, (x - b.x0) / 0.08);
      if (b.cE) e = Math.min(e, (b.x1 - x) / 0.08);
      if (b.cS) e = Math.min(e, (z - b.z0) / 0.08);
      if (b.cN) e = Math.min(e, (b.z1 - z) / 0.08);
      h += CURB * e;
      const sw = b.sw;
      const inWalk = (b.W && x - b.x0 < sw) || (b.E && b.x1 - x < sw) || (b.S && z - b.z0 < sw) || (b.N && b.z1 - z < sw);
      surf = inWalk || !c.lawn ? SURF.CONCRETE : SURF.GRASS;
    } else {
      surf = SURF.GRASS;
      if (rural > 0.5 && !c.block) { const f = fieldType(x, z); if (f === 2) surf = SURF.DIRT; }
    }
  }
  if (!onRoad && mm > 0.2 && h > 30) surf = SURF.DIRT; // 山の斜面は土と岩
  if (!onRoad && h < 2.4 && coastDist(x, z) < BEACH_W + 30) surf = SURF.DIRT; // 砂浜
  GI.h = h; GI.surf = surf; GI.onRoad = onRoad; GI.roadM = roadM; GI.u = u; GI.wild = mm;
  if (normal) {
    const e = 0.7;
    const hx = surfH(x + e, z, u, mask, mm) - surfH(x - e, z, u, mask, mm);
    const hz = surfH(x, z + e, u, mask, mm) - surfH(x, z - e, u, mask, mm);
    const il = 1 / Math.sqrt(hx * hx + 4 * e * e + hz * hz);
    GI.nx = -hx * il; GI.ny = 2 * e * il; GI.nz = -hz * il;
  }
  return GI;
}
export function heightAt(x, z) { return groundInfo(x, z, false).h; }
// 縁石を含まない高さ（メッシュ生成用）
export function smoothHeightAt(x, z) {
  const u = urban(x, z);
  const rural = ruralFactor(u);
  let mask = 0, mm = 0;
  if (rural > 0) { const rq = roadQuery(x, z, 40); mask = (rq ? smooth(2, 18, rq.perp - rq.hw) : 1) * rural; mm = mtnMask(x, z, u); }
  return surfH(x, z, u, mask, mm);
}

// ---------------------------------------------------------------- 信号
export function nodeSignalized(cx, cz) {
  const A = nodeArms(cx, cz);
  const n = (A.N ? 1 : 0) + (A.S ? 1 : 0) + (A.E ? 1 : 0) + (A.W ? 1 : 0);
  if (n < 3 || !(A.N || A.S) || !(A.E || A.W)) return false;
  return urban(cx * G, cz * G) > 0.45;
}
// 0=青 1=黄 2=赤。axis 0 は縦の線（z 方向に走る車）
export const SIGNAL_T = 30;
export function signalState(cx, cz, t, axis) {
  const off = hash01(cx, cz, 5) * SIGNAL_T;
  const p = ((t + off) % SIGNAL_T + SIGNAL_T) % SIGNAL_T;
  if (axis === 0) return p < 12 ? 0 : p < 15 ? 1 : 2;
  return p < 15 ? 2 : p < 27 ? 0 : 1;
}

// ---------------------------------------------------------------- 地名
const PRE = ['ヴァイン', 'ローズ', 'グレン', 'ハーバー', 'ミル', 'アッシュ', 'クレスト', 'エルム', 'サウス', 'ノース', 'レイク', 'パイン',
  'ストーン', 'メイプル', 'リバー', 'サニー', 'ブライト', 'オーク', 'シーダー', 'フォックス', 'ウィロー', 'コーラル', 'アイアン', 'ゴールド',
  'シルバー', 'ベイ', 'ロック', 'ハイ', 'グリーン', 'レッド', 'ブルー', 'ウエスト', 'イースト', 'キングス', 'クイーンズ', 'マーブル'];
const SUF = ['ウッド', 'フィールド', 'ヒル', 'ゲート', 'ポート', 'ベール', 'ブルック', 'ヘイブン', 'クロス', 'ビュー', 'ショア', 'リッジ', 'パーク', 'ミード'];
const KIND_WILD = ['マウンテン', 'ピーク', 'フォレスト', 'キャニオン', 'リッジ', 'ウィルダネス'];
const KIND = [['カントリー', 'ヴァレー', 'ファーム', 'ハイランド'], ['ハイツ', 'タウン', 'ガーデンズ', 'テラス'], ['シティ', 'ディストリクト', 'スクエア', 'センター'], ['ダウンタウン', 'ファイナンシャル', 'セントラル', 'タワーズ']];
export function placeName(x, z) {
  const rx = Math.floor(x / 500), rz = Math.floor(z / 500);
  const u = urban((rx + 0.5) * 500, (rz + 0.5) * 500);
  if (coastDist(x, z) < BEACH_W + 40) {
    const a = PRE[Math.floor(hash01(rx, rz, 996) * PRE.length)];
    return { key: 'sea,' + a, name: a + '・ビーチ', type: 5 };
  }
  const wild = wildness((rx + 0.5) * 500, (rz + 0.5) * 500, u) > 0.5;
  const t = wild ? 4 : cellType(u);
  const h = hash01(rx, rz, 999);
  const a = PRE[Math.floor(h * PRE.length)];
  const b = SUF[Math.floor(hash01(rx, rz, 998) * SUF.length)];
  const k = wild ? KIND_WILD[Math.floor(hash01(rx, rz, 997) * KIND_WILD.length)] : KIND[t][Math.floor(hash01(rx, rz, 997) * 4)];
  return { key: rx + ',' + rz + ',' + t, name: a + b + '・' + k, type: t };
}
export function streetName(a, i) {
  const h = hash01(a, i, 4242);
  const cls = lineClass(i);
  const nm = PRE[Math.floor(h * PRE.length)];
  return cls === 0 ? nm + '・ハイウェイ' : cls === 1 ? nm + '・ロード' : cls === 2 ? nm + '・アベニュー' : nm + '・ストリート';
}
