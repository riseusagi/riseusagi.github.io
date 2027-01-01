// 世界の定義（すべて座標からの決定的な関数）: 都市度・地形の高さ・道路網・街区・信号・地名
import { msShopOf } from './mslot.js';
import { simplex2, hash01, smooth } from './noise.js';
import { airfieldAt, paveAt, AF_M } from './airfield.js';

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

// ---------------------------------------------------------------- 島（平均半径 25km。形は角度ノイズ＋2D ノイズでいびつ）
export const ISLAND_R = 25000, SEA_Y = -40, BEACH_W = 80;
function ringNoise(a, f, o) { return simplex2(Math.cos(a) * f + o, Math.sin(a) * f - o * 0.7); }
export function coastR(a) {
  return ISLAND_R * (1 + 0.17 * ringNoise(a, 1.1, 3.7) + 0.09 * ringNoise(a, 2.3, 8.1) + 0.045 * ringNoise(a, 4.7, 1.9) + 0.02 * ringNoise(a, 9.5, 5.3));
}
const COAST_IN = ISLAND_R * 0.62;
// 海岸線までのおおよその距離（陸が正・海が負）。島の内側は大きな値
export function coastDist(x, z) {
  const r2 = x * x + z * z;
  if (r2 < COAST_IN * COAST_IN) return 1e4;
  return coastR(Math.atan2(z, x)) - Math.sqrt(r2)
    + 520 * simplex2(x * 0.00026 + 4.1, z * 0.00026 - 2.2) + 170 * simplex2(x * 0.0009 - 7.3, z * 0.0009 + 1.4) + 45 * simplex2(x * 0.0031 + 2.6, z * 0.0031 + 9.9);
}
// 海岸の高さ（砂浜はゆるやかに、海の中は沖へ深く）
function coastProfile(cd) { return cd >= 0 ? SEA_Y + 1.0 + cd * 0.018 : Math.max(SEA_Y - 28, SEA_Y + 1.0 + cd * 0.05); }
// 海岸の一部は崖（砂浜の代わりに岩の崖が海に落ちる）
export function cliffK(x, z) { return smooth(0.12, 0.42, simplex2(x * 0.00045 + 9.1, z * 0.00045 - 3.7)); }
function islandH(hb, cd, x, z) {
  if (cd >= 2600) return hb;
  let T = coastProfile(cd);
  if (cd > 0 && cd < 900) { const k = cliffK(x, z); if (k > 0) T += k * (22 + 10 * simplex2(x * 0.004, z * 0.004)) * smooth(4, 30, cd) * (1 - smooth(450, 900, cd)); } // 陸側はなだらかに消す
  return T + (hb - T) * smooth(BEACH_W, 2600, cd);
}

// ---------------------------------------------------------------- 山岳地帯（未開拓地）
// wildNoise が高いところは街にならず、山と森になる。道は 1200m ごとの幹線だけ
export function wildNoise(x, z) {
  return simplex2(x * 0.00019 - 21.7, z * 0.00019 + 14.9) * 0.8 + simplex2(x * 0.0006 + 8.1, z * 0.0006 - 2.6) * 0.2;
}
export function wildness(x, z, u = urban(x, z)) {
  return smooth(0.04, 0.32, wildNoise(x, z)) * (1 - smooth(0.12, 0.3, u)) * smooth(400, 1400, coastDist(x, z));
}
// 山の高さ（道からはなれるほど高くなる。道そのものは baseHeight のまま）
// ゆがめた座標で尾根（リッジ）ノイズを重ねる: 枝分かれした尾根と谷ができる
// 雪山（スキーで滑れる、なだらかな山）: [中心 x, z, 半径, 高さ]。道から離れた山地だけ
export const SKI = [[-1800, -1900, 430, 190], [-800, 4400, 640, 270], [-4200, -2500, 540, 235], [-2900, -4200, 540, 230], [4200, -5900, 540, 235], [-5400, 3000, 540, 235]];
export function skiAt(x, z) { for (const s of SKI) { const dx = x - s[0], dz = z - s[1], R = s[2] * 1.3; if (dx * dx + dz * dz < R * R) return s; } return null; }
export function skiK(x, z) { const s = skiAt(x, z); return s ? 1 - smooth(s[2] * 0.86, s[2] * 1.28, Math.hypot(x - s[0], z - s[1])) : 0; }
function skiHeight(x, z, s) { // 丸い頂上から、尾根と谷がゆるく波打ちながら下る
  const dx = x - s[0], dz = z - s[1], d = Math.hypot(dx, dz) || 1, t0 = d / s[2], nx = dx / d, nz = dz / d;
  const sp = simplex2(nx * 1.7 + s[0], nz * 1.7 + s[1]) * 0.17 + simplex2(nx * 3.6 - s[1], nz * 3.6) * 0.07, t = Math.max(0, t0 * (1 + sp * smooth(0.12, 0.6, t0))), q = Math.sqrt(t * t + 0.012) - 0.11;
  const f = q < 0.82 ? 1 - q * 1.03 : 0.1554 * (1 - smooth(0.82, 1.28, q)), k = smooth(0.1, 0.3, t0) * (1 - smooth(0.85, 1.1, t0));
  return s[3] * Math.max(0, f) + k * (simplex2(x * 0.0085, z * 0.0085) * 5.5 + simplex2(x * 0.027 + 9, z * 0.027) * 1.1);
}
// 雪が積もり始める高さ（この高さを境に、まだらに白くなる）
export function snowLine(x, z) { return 168 + 18 * simplex2(x * 0.003 + 7, z * 0.003) - 112 * skiK(x, z); }
export function mountainHeight(x, z, w) {
  if (w <= 0) return 0;
  const s = skiAt(x, z); if (!s) return ruggedHeight(x, z, w);
  const k = skiK(x, z), h = k > 0 ? skiHeight(x, z, s) * smooth(0, 0.4, w) : 0; return k >= 1 ? h : ruggedHeight(x, z, w) * (1 - k) + h * k;
}
function ruggedHeight(x, z, w) {
  const wx = x + 420 * simplex2(x * 0.00052 + 3.1, z * 0.00052 - 1.3), wz = z + 420 * simplex2(x * 0.00052 - 6.2, z * 0.00052 + 2.4);
  let sum = 0, amp = 1, f = 0.00085, wt = 1, norm = 0;
  for (let o = 0; o < 4; o++) {
    let n = 1 - Math.abs(simplex2(wx * f + o * 5.3, wz * f - o * 3.1)); n *= n; n *= wt;
    wt = n * 1.7; if (wt > 1) wt = 1;
    sum += n * amp; norm += amp; amp *= 0.48; f *= 2.05;
  }
  const ridge = sum / norm;
  let big = simplex2(x * 0.00038 + 2.2, z * 0.00038 + 6.1) * 0.5 + 0.5; big *= big;
  return w * (70 + 360 * big) * (0.84 * ridge + 0.16 * (simplex2(x * 0.009, z * 0.009) * 0.5 + 0.5));
}

// ---------------------------------------------------------------- 都市度・高さ
function urbanRaw(x, z) {
  const n = simplex2(x * 0.00034 + 11.3, z * 0.00034 - 7.1) * 0.7 + simplex2(x * 0.0009 - 3.3, z * 0.0009 + 5.5) * 0.3;
  let u = 0.43 + n * 0.95 - 0.7 * smooth(-0.02, 0.3, wildNoise(x, z));
  const d = Math.sqrt(x * x + z * z);
  const c = 0.95 - d / 2600;
  if (c > u) u = c;
  if (d > COAST_IN - 2000) u *= smooth(250, 1400, coastDist(x, z)); // 海の近くは田園
  return u < 0 ? 0 : u > 1 ? 1 : u;
}
export function urban(x, z) {
  let u = urbanRaw(x, z);
  if (u > 0 && RIVERS.length) { const rv = riverQuery(x, z, 200); if (rv) u -= 0.8 * smooth(rv.hw + 200, rv.hw + 95, rv.d); } // 川ぞいは緑地
  if (u > 0) { const lk = nearestLake(x, z); if (lk) u -= 0.8 * smooth(1.7, 1.15, lk.t); }
  return u < 0 ? 0 : u;
}

// 街は平ら・田園は起伏、の切りかわり（0 田園 〜 1 街）。街らしさをそのまま使うと、境目や川ぞいで道が崖のような坂になるので、
// 300m おきの値を 3 次 B スプラインで結んで、数百 m かけてなだらかに変える
const FD = 300, FN = 220, fGrid = new Float32Array(FN * FN).fill(-1);
function flatAt(i, j) {
  const I = i + FN / 2, J = j + FN / 2; if (I < 0 || J < 0 || I >= FN || J >= FN) return 0;
  const q = J * FN + I; let v = fGrid[q]; if (v < 0) v = fGrid[q] = smooth(0.3, 0.62, urban(i * FD, j * FD)); return v;
}
function flatness(x, z) {
  const X = x / FD, Z = z / FD, i = Math.floor(X), j = Math.floor(Z), s = X - i, t = Z - j, s2 = s * s, s3 = s2 * s, t2 = t * t, t3 = t2 * t;
  const a0 = (1 - 3 * s + 3 * s2 - s3) / 6, a1 = (4 - 6 * s2 + 3 * s3) / 6, a2 = (1 + 3 * s + 3 * s2 - 3 * s3) / 6, a3 = s3 / 6;
  const row = (n) => a0 * flatAt(i - 1, n) + a1 * flatAt(i, n) + a2 * flatAt(i + 1, n) + a3 * flatAt(i + 2, n);
  return ((1 - 3 * t + 3 * t2 - t3) * row(j - 1) + (4 - 6 * t2 + 3 * t3) * row(j) + (1 + 3 * t + 3 * t2 - 3 * t3) * row(j + 1) + t3 * row(j + 2)) / 6;
}
export function baseHeight(x, z, u, f = smooth(0.3, 0.62, u)) {
  const h = 24 * simplex2(x * 0.00042 + 1.7, z * 0.00042 + 9.2)
    + 9 * simplex2(x * 0.0012 - 4.1, z * 0.0012 + 2.3)
    + 3 * simplex2(x * 0.0033 + 7.7, z * 0.0033 - 6.6);
  let m = simplex2(x * 0.00025 - 5.5, z * 0.00025 + 3.3);
  m = m > 0 ? 42 * m * Math.sqrt(m) : 0;
  return islandH(h * (1 - 0.82 * f) + m * (1 - f), coastDist(x, z), x, z);
}

export function detailHeight(x, z) {
  return 4.5 * simplex2(x * 0.0062 + 3.3, z * 0.0062 - 1.1) + 1.2 * simplex2(x * 0.021 - 9.9, z * 0.021 + 4.4);
}

export function ruralFactor(u) { return 1 - smooth(0.2, 0.3, u); }

// ---------------------------------------------------------------- 道路網
const segCache = new Map();
// 速い入口: 整数の表（a, i, k → あり/なし）。外れたら Map を見る。タイヤ 1 本ごとに毎刻み何回も呼ばれるので軽くする
const SF_N = 1 << 15, SF_I = new Int32Array(SF_N), SF_K = new Int32Array(SF_N), SF_V = new Int8Array(SF_N); // V: 0 = 空, 1 = なし, 2 = あり（+4 で a=1）
export function segExists(a, i, k) {
  const h = ((Math.imul(i, 73856093) ^ Math.imul(k, 19349663) ^ (a * 83492791)) >>> 0) & (SF_N - 1);
  const sv = SF_V[h];
  if (sv !== 0 && SF_I[h] === i && SF_K[h] === k && (sv >> 2) === a) return (sv & 3) === 2;
  const v = segExistsSlow(a, i, k);
  SF_I[h] = i; SF_K[h] = k; SF_V[h] = (v ? 2 : 1) + (a << 2);
  return v;
}
function segExistsSlow(a, i, k) {
  const c = lineClass(i);
  const key = ((i + 1e6) * 2e6 + (k + 1e6)) * 2 + a;
  let v = segCache.get(key);
  if (v !== undefined) return v;
  const s = (k + 0.5) * G, L = i * G;
  const x = a === 0 ? L : s, z = a === 0 ? s : L;
  const e0x = a === 0 ? L : k * G, e0z = a === 0 ? k * G : L, e1x = a === 0 ? L : (k + 1) * G, e1z = a === 0 ? (k + 1) * G : L;
  if (x * x + z * z > (COAST_IN - 600) ** 2) {
    if (Math.min(coastDist(x, z), coastDist(e0x, e0z), coastDist(e1x, e1z)) < 230) { segCache.set(key, false); return false; }
  }
  // 空港の土地には道を通さない（まわりの道は土地のふちで行き止まり）。島の中ほどの空港もあるので、海の近くに限らず見る
  if (airfieldAt(x, z, 30) || airfieldAt(e0x, e0z, 30) || airfieldAt(e1x, e1z, 30)) { segCache.set(key, false); return false; }
  if (c <= 1) v = c === 0 ? !thinned(a, i, k) : countySpan(a, i, k);
  else {
    const u = urban(x, z);
    v = c === 2 ? u > 0.32 : u > 0.55;
    // 街の区画をそろえすぎない: ところどころ道を抜いて大きな街区・T 字路にする
    if (v) {
      const run = Math.floor(k / 2 + hash01(a, i, 611) * 2);
      const pr = c === 2 ? 0.05 : u > 0.7 ? 0.16 : 0.28;
      if (hash01(a * 7 + i, run, 612) < pr && Math.abs(i) > 2 && Math.abs(k) > 2) v = false;
    }
  }
  if (segCache.size > 400000) segCache.clear();
  segCache.set(key, v);
  return v;
}

// 600m 格子の node が山の中か（山の中は県道がなく、幹線だけが大きく曲がりくねる）
const nwCache = new Map();
function nodeWild(ix, iz) {
  const key = ix * 100003 + iz;
  let v = nwCache.get(key);
  if (v === undefined) {
    const x = ix * G, z = iz * G, u = urbanRaw(x, z);
    v = u < 0.2 && wildness(x, z, u) > 0.22;
    if (nwCache.size > 50000) nwCache.clear();
    nwCache.set(key, v);
  }
  return v;
}
// 県道（600m ごとの 2 車線）の区間があるか: 山の中と、田園でところどころ（T 字路・行き止まりのある自然な道に）
function countySpan(a, i, k) {
  const k6 = Math.floor(k / 6) * 6;
  const n0 = a === 0 ? nodeWild(i, k6) : nodeWild(k6, i), n1 = a === 0 ? nodeWild(i, k6 + 6) : nodeWild(k6 + 6, i);
  if (n0 || n1) return false;
  const x = a === 0 ? i * G : (k6 + 3) * G, z = a === 0 ? (k6 + 3) * G : i * G;
  if (hash01(a * 3 + i, k6, 613) < 0.24 && urbanRaw(x, z) < 0.16 && Math.abs(i) + Math.abs(k6) > 12) return false;
  return true;
}
// 田園の幹線の間引き: 1200m 区間ごと。両端の交差点（4 本）のどちらでも乱数が上位 2 本に入る区間だけ消すので、
// どの交差点にも 2 本以上残る。電車の通る線は消さない（駅・高架が道の上にある）
// 電車の通る線（rail.js の LINES と同じ [縦の線の番号], [横の線の番号]）
const RAIL_I = [new Set([0, -72, 108]), new Set([0, -108, 120])], thCache = new Map();
const thH = (a, i, j) => hash01(a * 5 + i, j, 617);
function thinned(a, i, k) {
  const j = Math.floor(k / 12), key = ((i + 5000) * 2 + a) * 100000 + (j + 50000);
  let v = thCache.get(key);
  if (v !== undefined) return v;
  v = false;
  if (!RAIL_I[a].has(i)) {
    const h = thH(a, i, j), t = i / 12;
    v = true;
    for (const q of [j, j + 1]) { // 端の交差点: この線の 2 本と、交わる線（番号 q*12）の 2 本
      let n = 0;
      if (thH(a, i, q === j ? j - 1 : j + 1) > h) n++;
      if (thH(1 - a, q * 12, t) > h) n++;
      if (thH(1 - a, q * 12, t - 1) > h) n++;
      if (n > 1) v = false;
    }
    for (let d = -100; v && d <= 1300; d += 100) { const s = j * 1200 + d; if (urban(a === 0 ? i * G : s, a === 0 ? s : i * G) >= 0.27) v = false; }
    // 真ん中の県道が片側だけなら、行き止まりになるので残す
    if (v) { const m = j * 12 + 6, o = 1 - a; if (countySpan(o, m, i) !== countySpan(o, m, i - 1)) v = false; }
  }
  if (thCache.size > 50000) thCache.clear();
  thCache.set(key, v);
  return v;
}
// 線 a,i の s の位置の node に、交差する道が来ているか
function crossAt(a, i, j) {
  return a === 0 ? (segExists(1, j, i) || segExists(1, j, i - 1)) : (segExists(0, j, i) || segExists(0, j, i - 1));
}
// 郊外の幹線は曲がりくねる（交差点では 0・傾き 0）。交差のない山の中は 1200m の区間で大きく曲がる
// 線にそって 50m ごとに「曲がり具合」と「山の度合い」をキャッシュして補間する（毎回 urban を呼ばない）
const lpCache = new Map();
function lineSample(a, i, n) {
  const key = ((i + 5000) * 2 + a) * 4000000 + (n + 2000000);
  let v = lpCache.get(key);
  if (v === undefined) {
    const s = n * 50, L = i * G, x = a === 0 ? L : s, z = a === 0 ? s : L;
    const u = urban(x, z);
    const r = u >= 0.2 ? 0 : Math.min(1, (0.2 - u) / 0.12);
    v = { r, w: r > 0 && lineClass(i) === 0 ? Math.min(1, wildness(x, z, u) * 1.6) : 0 };
    if (lpCache.size > 300000) lpCache.clear();
    lpCache.set(key, v);
  }
  return v;
}
// ---- 交差点のずらし: 田園の幹線・県道の交差点（600m 格子）を 1 つずつ動かして、道が平行な格子に見えないようにする
// ずれは交差点ごとに決まり、線はその間をなめらかに結ぶ（交差点では傾き 0 なので、交差点の形はまっすぐ直角のまま）。
// 街（urban 0.28 以上）に入る所までに 0 へ戻るので、街区・建物は元の格子のまま
const ND_MAX = 300, ndCache = new Map(), nrCache = new Map(), ND0 = { dx: 0, dz: 0, av: null };
// 隣どうしのずれの差が大きいと道が急に曲がる・交差点が近づきすぎるので、差が収まるように縮める
function nodeD(ix, iz) { // ix, iz は 600m 格子の番号
  const key = ix * 100003 + iz;
  let v = ndCache.get(key);
  if (v !== undefined) return v;
  v = nodeRaw(ix, iz);
  if (v.av) {
    let k = 1;
    for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const w = nodeRaw(ix + ux, iz + uz), al = Math.abs(ux ? w.dx - v.dx : w.dz - v.dz), pe = Math.abs(ux ? w.dz - v.dz : w.dx - v.dx);
      if (al > 230) k = Math.min(k, 230 / al);
      if (pe > 300) k = Math.min(k, 300 / pe);
    }
    if (k < 1) v = { dx: v.dx * k, dz: v.dz * k, av: v.av };
  }
  if (ndCache.size > 40000) ndCache.clear();
  ndCache.set(key, v);
  return v;
}
function nodeRaw(ix, iz) {
  const key = ix * 100003 + iz;
  let v = nrCache.get(key);
  if (v !== undefined) return v;
  const x = ix * ART, z = iz * ART;
  v = ND0;
  if (!RAIL_I[0].has(ix * 6) && !RAIL_I[1].has(iz * 6) && !airfieldAt(x, z, 650) && !(x * x + z * z > (COAST_IN - 1500) ** 2 && coastDist(x, z) < 1100) && urban(x, z) < 0.28) {
    let dx = ND_MAX * 1.6 * simplex2(x * 0.0008 + 7.3, z * 0.0008 - 3.1), dz = ND_MAX * 1.6 * simplex2(x * 0.0008 - 19.7, z * 0.0008 + 11.9);
    const l0 = Math.hypot(dx, dz); if (l0 > ND_MAX) { dx *= ND_MAX / l0; dz *= ND_MAX / l0; }
    const { av, mn } = cityGap(x, z, dx, dz);
    if (mn >= 100) {
      const l = Math.hypot(dx, dz), k = Math.min(1, 0.36 * mn / l);
      v = { dx: dx * k, dz: dz * k, av };
    }
  }
  if (nrCache.size > 40000) nrCache.clear();
  nrCache.set(key, v);
  return v;
}
// 4 方向（+x −x +z −z）に、街に当たるまでの長さ
function cityGap(x, z, dx, dz) {
    const av = [600, 600, 600, 600];
    let mn = 600;
    for (let q = 0; q < 4; q++) {
      const ux = q === 0 ? 1 : q === 1 ? -1 : 0, uz = q === 2 ? 1 : q === 3 ? -1 : 0;
      for (let t = 50; t <= 600; t += 50) {
        const px = x + ux * t, pz = z + uz * t;
        if (urban(px, pz) >= 0.28 || urban(px + uz * 55, pz + ux * 55) >= 0.3 || urban(px - uz * 55, pz - ux * 55) >= 0.3 || urban(px + dx, pz + dz) >= 0.28 || airfieldAt(px, pz, 260) || airfieldAt(px + dx, pz + dz, 260)) { av[q] = t - 50; break; }
      }
      mn = Math.min(mn, av[q]);
    }
    return { av, mn };
}
// 線 a,i の、600m 区間 j（交差点 j〜j+1）: 両端の位置 s0,s1（世界の座標）・横のずれ p0,p1・縦のずれ l0,l1・街に当たるまでの長さ
const SPN = 1 << 12, spI = new Int32Array(SPN), spJ = new Int32Array(SPN), spV = new Array(SPN).fill(null);
function lineSpan(a, i, j) {
  const h = (Math.imul(i, 40503) ^ Math.imul(j, 9973) ^ (a << 11)) & (SPN - 1), c = spV[h];
  if (c !== null && spI[h] === i && spJ[h] === j && c.a === a) return c;
  const i6 = i / 6, A = a === 0 ? nodeL(i6, j) : nodeL(j, i6), B = a === 0 ? nodeL(i6, j + 1) : nodeL(j + 1, i6);
  const p0 = a === 0 ? A.dx : A.dz, p1 = a === 0 ? B.dx : B.dz, l0 = a === 0 ? A.dz : A.dx, l1 = a === 0 ? B.dz : B.dx;
  const g0 = A.av ? A.av[a === 0 ? 2 : 0] : 600, g1 = B.av ? B.av[a === 0 ? 3 : 1] : 600, s0 = j * ART + l0, s1 = (j + 1) * ART + l1;
  const bow = !RAIL_I[a].has(i) && g0 >= 600 && g1 >= 600 && (A.av || B.av) ? 150 * simplex2(i * 5.13 + a * 31.7, j * 2.37 + 9.1) : 0;
  const v = { a, j, lk: undefined, bow, zero: !A.av && !B.av, s0, s1, p0, p1, l0, l1, g0, g1, L0: g0 >= 600 ? s1 - s0 : g0 - l0, L1: g1 >= 600 ? s1 - s0 : g1 + l1 };
  spI[h] = i; spJ[h] = j; spV[h] = v;
  return v;
}
function spanAt(a, i, s) {
  const j = Math.floor(s / ART); let v = lineSpan(a, i, j);
  if (s < v.s0) v = lineSpan(a, i, j - 1); else if (s >= v.s1) v = lineSpan(a, i, j + 1);
  return v;
}
// 線 a,i の k 番目の区切り（node）がある所（線に沿った世界の座標）。ずれていなければ k*G
export function nodeS(a, i, k) {
  if (i % 6 !== 0) return k * G;
  const j = Math.floor(k / 6), v = lineSpan(a, i, j), g = (k - j * 6) * G;
  if (v.zero) return k * G;
  return k * G + v.l0 * (1 - smooth(0, v.g0, g)) + v.l1 * smooth(600 - v.g1, 600, g);
}
// 線に沿った位置 s が何番目の区間か（segExists の k）
export function segAt(a, i, s) {
  let k = Math.floor(s / G);
  if (i % 6 !== 0 || spanAt(a, i, s).zero) return k;
  while (nodeS(a, i, k) > s) k--;
  while (nodeS(a, i, k + 1) <= s) k++;
  return k;
}
// 区間の中のどのあたりか（0〜1）
export function segFrac(a, i, s) { const k = segAt(a, i, s), s0 = nodeS(a, i, k); return (s - s0) / (nodeS(a, i, k + 1) - s0); }
// 交差点 (cx, cz) の中心
export function nodePos(cx, cz, out = { x: 0, z: 0 }) {
  // 片方の道しかない所では、ある道のほうの位置（交差のない所は曲がりの途中なので、2 本の線は同じ点を通らない）
  if (cx % 6 === 0 && (cz % 6 !== 0 || segExists(0, cx, cz) || segExists(0, cx, cz - 1))) { const s = nodeS(0, cx, cz); out.x = cx * G + lineOffset(0, cx, s); out.z = s; }
  else if (cz % 6 === 0) { const s = nodeS(1, cz, cx); out.x = s; out.z = cz * G + lineOffset(1, cz, s); }
  else { out.x = cx * G; out.z = cz * G; }
  return out;
}
// ---- 湖をよける: 岸から少し離れた線にそって道を曲げる（線路は動かさない）
const LKK = 1, shoreCache = new Map(); // LKK: 道のかたむきの上限
// 岸から m 外側の点の並び [x, z, …]
function shorePts(lk, m) {
  let c = shoreCache.get(lk); if (!c) shoreCache.set(lk, c = new Map());
  let P = c.get(m); if (P) return P;
  P = []; for (let q = 0; q < 144; q++) { const a = q / 144 * Math.PI * 2, r = blobR(lk, a) + m; P.push(lk.x + Math.cos(a) * r, lk.z + Math.sin(a) * r); }
  c.set(m, P); return P;
}
function lakesIn(x0, x1, z0, z1, out = []) {
  for (let iz = Math.floor((z0 - 600) / LK); iz <= Math.floor((z1 + 600) / LK); iz++) for (let ix = Math.floor((x0 - 600) / LK); ix <= Math.floor((x1 + 600) / LK); ix++) {
    const lk = lakeCell(ix, iz); if (!lk) continue; const r = lk.R0 * 1.42 + 60;
    if (lk.x + r > x0 && lk.x - r < x1 && lk.z + r > z0 && lk.z - r < z1) out.push(lk);
  }
  return out;
}
const lakeGap = (i) => ROADS[lineClass(i)].hw + 16;
// 交差点が湖の中・すぐそばなら、4 方向の道が岸をよけられる所まで動かす
const nlCache = new Map();
function nodeL(ix, iz) {
  const key = ix * 100003 + iz; let v = nlCache.get(key); if (v !== undefined) return v;
  v = nodeD(ix, iz);
  const x = ix * ART, z = iz * ART, lks = lakesIn(x - 500, x + 500, z - 500, z + 500);
  if (lks.length && !(Math.abs(x) > 1e6)) {
    const i = ix * 6, k = iz * 6, arm = [segExists(0, i, k), segExists(0, i, k - 1), segExists(1, k, i), segExists(1, k, i - 1)];
    if ((arm[0] || arm[1]) && (arm[2] || arm[3])) {
      const P = []; for (const lk of lks) P.push(shorePts(lk, Math.max(lakeGap(i), lakeGap(k)) + 6));
      const bad = (X, Z) => {
        let b = 0;
        for (let n = 0; n < lks.length; n++) {
          const lk = lks[n], S = P[n], d = Math.hypot(X - lk.x, Z - lk.z) - blobR(lk, Math.atan2(Z - lk.z, X - lk.x)); if (d < 60) b += 60 - d;
          const u = [-1e9, -1e9, -1e9, -1e9], w = [-1e9, -1e9, -1e9, -1e9];
          for (let q = 0; q < S.length; q += 2) {
            const dx = S[q] - X, dz = S[q + 1] - Z, ax = Math.abs(dx), az = Math.abs(dz), g = dz > 0 ? 0 : 1, h = dx > 0 ? 2 : 3;
            if (az < 700) { u[g] = Math.max(u[g], dx - LKK * az); w[g] = Math.max(w[g], -dx - LKK * az); }
            if (ax < 700) { u[h] = Math.max(u[h], dz - LKK * ax); w[h] = Math.max(w[h], -dz - LKK * ax); }
          }
          for (let g = 0; g < 4; g++) if (arm[g]) b += Math.max(0, Math.min(u[g], w[g]) + 30);
        }
        return b;
      };
      if (bad(x + v.dx, z + v.dz) > 0) {
        const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => { const w = nodeD(ix + a, iz + b); return [a * ART + w.dx, b * ART + w.dz, a]; });
        const av = cityGap(x, z, 0, 0).av; // 街までの長さ: その手前で元の線に戻れるように
        let best = Infinity, bx = v.dx, bz = v.dz;
        for (let dz = -480; dz <= 480; dz += 30) for (let dx = -480; dx <= 480; dx += 30) {
          let c = 0.5 * Math.hypot(dx, dz) + 0.5 * Math.hypot(dx - v.dx, dz - v.dz); if (c >= best) continue;
          for (const [nx, nz, h] of nb) { const L = h ? Math.abs(nx - dx) : Math.abs(nz - dz), D = h ? Math.abs(nz - dz) : Math.abs(nx - dx); c += 500 * Math.max(0, 1.5 * D / Math.max(L, 60) - 0.9); }
          for (let q = 0; q < 4; q++) if (av[q] < 600 && arm[q === 0 ? 2 : q === 1 ? 3 : q === 2 ? 0 : 1]) { const t = q === 0 ? dx : q === 1 ? -dx : q === 2 ? dz : -dz, D = Math.abs(q < 2 ? dz : dx); c += 500 * Math.max(0, 1.5 * D / Math.max(av[q] - t, 20) - 0.9) + (t > av[q] * 0.5 ? 4000 : 0); }
          if (c >= best) continue; c += 25 * bad(x + dx, z + dz); if (c >= best) continue;
          if (urban(x + dx, z + dz) >= 0.28 || airfieldAt(x + dx, z + dz, 260)) c += 4000;
          if (c < best) { best = c; bx = dx; bz = dz; }
        }
        v = { dx: bx, dz: bz, av, lake: true };
      }
    }
  }
  if (nlCache.size > 40000) nlCache.clear();
  nlCache.set(key, v); return v;
}
// 交差点から交差点までの道の、よけたあとのずれ（10m ごと）。よけなくてよければ null
const runCache = new Map();
function lakeRun(a, i, j) {
  const L = i * G, z0 = j * ART - 500, z1 = j * ART + 1100;
  if (!(a === 0 ? lakesIn(L - 560, L + 560, z0 - 1200, z1 + 1200) : lakesIn(z0 - 1200, z1 + 1200, L - 560, L + 560)).length) return null;
  let jA = j, jB = j + 1; while (j - jA < 3 && !crossAt(a, i, jA * 6)) jA--; while (jB - j < 4 && !crossAt(a, i, jB * 6)) jB++;
  const key = ((i + 5000) * 2 + a) * 40000 + jA + 20000; let R = runCache.get(key); if (R !== undefined) return R;
  R = null;
  const S0 = lineSpan(a, i, jA).s0, S1 = lineSpan(a, i, jB - 1).s1, n = Math.ceil((S1 - S0) / 10), H = (S1 - S0) / n, base = new Float64Array(n + 1), M = lakeGap(i);
  const lks = a === 0 ? lakesIn(L - 560, L + 560, S0, S1) : lakesIn(S0, S1, L - 560, L + 560);
  if (lks.length) {
    for (let q = 0; q <= n; q++) base[q] = lineOffset0(a, i, Math.min(S0 + q * H, S1 - 1e-3));
    let cur = base, hit = false;
    for (const lk of lks) {
      let on = false;
      for (let q = 0; q <= n && !on; q++) { const s = S0 + q * H, p = L + cur[q], dx = (a === 0 ? p : s) - lk.x, dz = (a === 0 ? s : p) - lk.z; if (Math.hypot(dx, dz) < blobR(lk, Math.atan2(dz, dx)) + M) on = true; }
      if (!on) continue;
      const P = shorePts(lk, M + 3); let best = null, bu = Infinity;
      for (const sg of [1, -1]) {
        const g = new Float64Array(n + 1).fill(-1e9);
        for (let q = 0; q < P.length; q += 2) { const s = P[a === 0 ? q + 1 : q], p = (P[a === 0 ? q : q + 1] - L) * sg, c = Math.round((s - S0) / H); if (c >= 0 && c <= n) g[c] = Math.max(g[c], p); else { const o = c < 0 ? 0 : n; g[o] = Math.max(g[o], p - LKK * Math.abs(c - o) * H); } }
        for (let q = 1; q <= n; q++) g[q] = Math.max(g[q], g[q - 1] - LKK * H);
        for (let q = n - 1; q >= 0; q--) g[q] = Math.max(g[q], g[q + 1] - LKK * H);
        let u = 0; for (let q = 0; q <= n; q++) { const c = cur[q] * sg, e = Math.max(0, g[q] - c); u = Math.max(u, e); if (q === 0 || q === n) u += e * 6; g[q] = (c + e) * sg; }
        if (u < bu) { bu = u; best = g; }
      }
      cur = best; hit = true;
    }
    if (hit) {
      // ならして、交差点では元のまま（まっすぐ直角）に戻す
      const d = new Float64Array(n + 1); let t = d; for (let q = 0; q <= n; q++) t[q] = cur[q] - base[q];
      for (let w = 0; w < 3; w++) { const o = new Float64Array(n + 1); for (let q = 0; q <= n; q++) { let sum = 0; for (let e = -2; e <= 2; e++) sum += t[clampI(q + e, n)]; o[q] = sum / 5; } t = o; }
      const eA = crossAt(a, i, jA * 6), eB = crossAt(a, i, jB * 6);
      for (let q = 0; q <= n; q++) t[q] *= (eA ? smooth(0, 60, q * H) : 1) * (eB ? smooth(0, 60, (n - q) * H) : 1);
      R = { S0, H, n, d: t };
    }
  }
  if (runCache.size > 4000) runCache.clear();
  runCache.set(key, R); return R;
}
const clampI = (q, n) => (q < 0 ? 0 : q > n ? n : q);
function runAt(R, s) { // なめらかな補間
  const t = (s - R.S0) / R.H, q = Math.floor(t), f = t - q, D = R.d, n = R.n, a = D[clampI(q - 1, n)], b = D[clampI(q, n)], c = D[clampI(q + 1, n)], d = D[clampI(q + 2, n)];
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
}
// 線路のずれ（湖の上はまっすぐ渡る）
export function railOffset(a, i, s) { const c = lineClass(i); return c > 1 ? 0 : lineWig(a, i, s, c, plainSpan(a, i, Math.floor(s / ART)), plainSpan); }
const plainSpan = (a, i, j) => ({ s0: j * ART, s1: (j + 1) * ART, l0: 0, bow: 0 });
export function lineOffset(a, i, s) {
  if (i % 6 !== 0) return 0;
  const v = spanAt(a, i, s);
  if (v.lk === undefined) v.lk = lakeRun(a, i, v.j);
  return v.lk === null ? lineOffset0(a, i, s) : lineOffset0(a, i, s) + runAt(v.lk, s);
}
function lineOffset0(a, i, s) {
  const c = lineClass(i);
  if (c > 1) return 0;
  const v = spanAt(a, i, s);
  if (v.zero) return lineWig(a, i, s, c, v);
  return lineWig(a, i, s, c, v) + v.p0 * (1 - smooth(0, v.L0, s - v.s0)) + v.p1 * smooth(v.s1 - v.L1, v.s1, s);
}
function lineWig(a, i, s, c, v, sp = lineSpan) {
  const n = Math.floor(s / 50), f = s / 50 - n;
  const p0 = lineSample(a, i, n), p1 = lineSample(a, i, n + 1);
  if (p0.r === 0 && p1.r === 0) return 0;
  const r = p0.r + (p1.r - p0.r) * f;
  const n2 = simplex2(i * 7.31 + a * 53.7, s * 0.0045);
  if (c === 0) {
    const j0 = Math.floor(Math.round((v.s0 - v.l0) / ART) / 2) * 2;
    if (!crossAt(a, i, j0 * 6 + 6)) {
      const s0 = sp(a, i, j0).s0, fl = (s - s0) / (sp(a, i, j0 + 1).s1 - s0), e = Math.sin(Math.PI * fl);
      const A = 40 + 150 * (p0.w + (p1.w - p0.w) * f);
      const n1 = simplex2(i * 3.17 + a * 11.3 + 40, s * 0.0008);
      return e * e * r * (A * n1 + 30 * n2);
    }
  }
  const w = Math.sin(Math.PI * (s - v.s0) / (v.s1 - v.s0));
  // 区間ごとの大きな曲がり（線路のある道と、街に近い区間はつけない）
  const B = v.bow;
  return w * w * r * (48 * n2 + B);
}
export function lineSlope(a, i, s) {
  if (lineClass(i) > 1) return 0;
  return (lineOffset(a, i, s + 0.75) - lineOffset(a, i, s - 0.75)) / 1.5;
}

export const RQ = { perp: 0, d: 0, hw: 0, cls: 0, a: 0, i: 0, s: 0, tx: 0, tz: 1 };
function testLine(a, i, p, s, best) {
  const k = segAt(a, i, s);
  if (!segExists(a, i, k)) return best;
  const off = lineOffset(a, i, s);
  const d = p - (i * G + off);
  if (d > 150 || d < -150) return best;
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
  for (const ax of [Math.floor(x / ART) * 6, Math.floor(x / ART) * 6 + 6]) if (ax < ix - 1 || ax > ix + 1) best = testLine(0, ax, x, z, best);
  const iz = Math.round(z / G);
  for (let j = iz - 1; j <= iz + 1; j++) best = testLine(1, j, z, x, best);
  for (const az of [Math.floor(z / ART) * 6, Math.floor(z / ART) * 6 + 6]) if (az < iz - 1 || az > iz + 1) best = testLine(1, az, z, x, best);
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
// 区画（G×G）が空港の土地（と 40m）にかかるか
function airCell(x0, z0) {
  if (!airfieldAt(x0 + G / 2, z0 + G / 2, AF_M + 200)) return false;
  for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) if (airfieldAt(x0 + i * G / 2, z0 + j * G / 2, 40)) return true;
  return false;
}
function cellType(u) { return u < 0.32 ? 0 : u < 0.5 ? 1 : u < 0.7 ? 2 : 3; } // 0田園 1郊外 2市街 3都心
export const TYPE_NAME = ['田園', '郊外', '市街地', 'ダウンタウン', '山岳地帯（未開拓地）', '海岸', '湖', '川',
  'オフィス街', '旧市街', '繁華街', '工業地帯', '港湾地区', '団地', '高級住宅街', '下町', 'リゾート', '住宅街', '商店街', '空港'];
// ---------------------------------------------------------------- 地区（街の性格）: 700m ごとのボロノイ。地区ごとに建物の作り・豊かさが変わる
export const DISTRICT_TYPE = { cbd: 8, old: 9, ent: 10, ind: 11, port: 12, danchi: 13, rich: 14, dense: 15, resort: 16, sub: 17, mixed: 18 };
const DS = 700, dsCache = new Map();
function distSite(ix, iz) {
  const key = ix * 100003 + iz;
  let s = dsCache.get(key);
  if (s) return s;
  const x = (ix + 0.15 + 0.7 * hash01(ix, iz, 801)) * DS, z = (iz + 0.15 + 0.7 * hash01(ix, iz, 802)) * DS;
  const d = Math.sqrt(x * x + z * z);
  s = { ix, iz, x, z, h: hash01(ix, iz, 803), w: hash01(ix, iz, 804), coast: d > COAST_IN - 1500 && coastDist(x, z) < 1300, core: d < 1400 };
  if (dsCache.size > 50000) dsCache.clear();
  dsCache.set(key, s);
  return s;
}
export function districtSite(x, z) {
  const ix = Math.floor(x / DS), iz = Math.floor(z / DS);
  let best = null, bd = Infinity;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const s = distSite(ix + i, iz + j), d = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
function districtKind(type, s) {
  const h = s.h;
  if (type >= 3) return s.core ? (h < 0.78 ? 'cbd' : 'ent') : h < 0.42 ? 'cbd' : h < 0.72 ? 'old' : 'ent';
  if (type === 2) return s.coast && h < 0.55 ? 'port' : h < 0.2 ? 'old' : h < 0.38 ? 'ind' : h < 0.56 ? 'danchi' : h < 0.66 ? 'ent' : 'mixed';
  if (type === 1) return s.coast && h < 0.5 ? 'resort' : h < 0.22 ? 'rich' : h < 0.34 ? 'ind' : h < 0.5 ? 'dense' : 'sub';
  return null;
}
// 豊かさ 0..1（高級住宅街は高く、下町・工業は低い）
function districtWealth(kind, s) {
  const w = s.w;
  return kind === 'rich' || kind === 'resort' ? 0.75 + w * 0.25 : kind === 'dense' || kind === 'ind' || kind === 'port' ? w * 0.35 : kind === 'cbd' ? 0.55 + w * 0.45 : 0.25 + w * 0.55;
}
// 施設（街区まるごと）
export const FAC_NAME = { gas: 'ガソリンスタンド', school: '学校', church: '教会', super: 'スーパー', parking: '駐車場', police: '警察署', fire: '消防署', mall: 'ショッピングモール', stadium: 'スタジアム', hospital: '病院', heliport: 'ヘリポート', tower: '電波塔' };
export const TOWER_CELL = [5, -1]; // 街のシンボルの塔（tower.js）が建つ区画。初期位置から大通りを東へ約 600m
function facilityOf(cx, cz, type, kind, b) {
  const hs = hash01(cx, cz, 555);
  // places.js の店（病院）と合わせる
  if ((type === 3 && hs >= 0.16 && hs < 0.175) || (type === 2 && hs >= 0.155 && hs < 0.17)) return 'hospital';
  if (hs < 0.18 && type >= 1) return null; // ほかの店がある街区
  const art = (b.W && lineClass(cx) <= 1) || (b.E && lineClass(cx + 1) <= 1) || (b.S && lineClass(cz) <= 1) || (b.N && lineClass(cz + 1) <= 1);
  const f = hash01(cx, cz, 93);
  if (art && f < 0.07 && kind !== 'old' && kind !== 'cbd') return 'gas';
  if (f < 0.07) return null;
  if (type <= 2 && f < 0.095 && kind !== 'ind' && kind !== 'port') return 'school';
  if (type <= 2 && f < 0.11 && kind !== 'ind' && kind !== 'port') return 'church';
  if (type <= 2 && f < 0.13 && (kind === 'sub' || kind === 'dense' || kind === 'mixed' || kind === 'danchi')) return 'super';
  if (type >= 2 && f >= 0.13 && f < 0.155) return 'parking';
  if (type >= 1 && f >= 0.155 && f < 0.162) return 'police';
  if (type >= 1 && f >= 0.162 && f < 0.169) return 'fire';
  if (type === 2 && f >= 0.169 && f < 0.18 && kind !== 'old') return 'mall';
  if (type === 2 && f >= 0.18 && f < 0.185) return 'stadium';
  if (type >= 2 && f >= 0.185 && f < 0.205 && kind !== 'ind' && kind !== 'port') return 'heliport'; // 屋上ヘリポートのビル（heliport.js）
  return null;
}
// 足もとの高さを上書きするもの（地下鉄の駅など）: f(x, z, y) が数値を返せばそれが床
export const floorHooks = [];
// 車・物の地面にも足す面（チートで置くジャンプ台など: toys.js）。(x, z, y) → 地面の情報 か null
export const groundHooks = [];
// 地面（街区の歩道・広場）をあける四角（地下鉄の入口など）。{ x0, x1, z0, z1 }
export const groundHoles = [];
// 歩道をふさぐ物（駅の入口・階段）。歩く人が横を通る。{ x, z, tx, tz 線の向き, hs 長さの半分, ho 幅の半分 }
export const walkBlocks = new Map();
// 山の地面を削るもの（鉄道の切り通し: bores.js）。(x, z, h) → 高さ
export const terrainCuts = [];
export function cellInfo(cx, cz) {
  const key = (cx + 1e6) * 2e6 + (cz + 1e6);
  let c = cellCache.get(key);
  if (c) return c;
  const x0 = cx * G, z0 = cz * G;
  const u = urban(x0 + G / 2, z0 + G / 2);
  const type = airCell(x0, z0) ? 0 : cellType(u); // 空港の土地にかかる区画は建物を建てない
  const h = hash01(cx, cz, 77);
  c = { cx, cz, u, type, h, park: false, lawn: false, block: null, dist: null, wealth: 0.5, fac: null };
  if (type > 0) {
    const site = districtSite(x0 + G / 2, z0 + G / 2);
    c.dist = districtKind(type, site); c.wealth = districtWealth(c.dist, site); c.site = site;
    c.park = h < (type === 1 ? 0.05 : c.dist === 'danchi' || c.dist === 'resort' ? 0.11 : 0.075) && Math.abs(cx) + Math.abs(cz) > 1;
    c.lawn = type === 1 || c.park;
    const W = segExists(0, cx, cz), E = segExists(0, cx + 1, cz), S = segExists(1, cz, cx), N = segExists(1, cz + 1, cx);
    const nb = (dx, dz) => cellType(urban(x0 + G / 2 + dx * G, z0 + G / 2 + dz * G)) > 0;
    const b = {
      x0: x0 + (W ? ROADS[lineClass(cx)].hw : 0), x1: x0 + G - (E ? ROADS[lineClass(cx + 1)].hw : 0),
      z0: z0 + (S ? ROADS[lineClass(cz)].hw : 0), z1: z0 + G - (N ? ROADS[lineClass(cz + 1)].hw : 0),
      W, E, S, N, cl: { W: lineClass(cx), E: lineClass(cx + 1), S: lineClass(cz), N: lineClass(cz + 1) },
      sw: type === 1 ? 2.6 : type === 2 ? 3.8 : 4.6,
    };
    // 段差（縁石）がある辺: 道路側、または隣が田園
    b.cW = W || !nb(-1, 0); b.cE = E || !nb(1, 0); b.cS = S || !nb(0, -1); b.cN = N || !nb(0, 1);
    c.block = b;
    if (cx === TOWER_CELL[0] && cz === TOWER_CELL[1]) c.fac = 'tower'; else if (msShopOf(cx, cz)) { c.fac = 'msshop'; c.park = false; } else if (!c.park) c.fac = facilityOf(cx, cz, type, c.dist, b);
    if (c.fac === 'school' || c.fac === 'church' || c.dist === 'danchi' || c.dist === 'rich' || c.dist === 'resort') c.lawn = true;
    if (c.dist === 'ind' || c.dist === 'port' || c.fac === 'gas' || c.fac === 'parking' || c.fac === 'msshop' || c.fac === 'super' || c.fac === 'mall') c.lawn = false;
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
// 山の中の、木のない場所（0〜1）: 広い草地と、小さな空き地
export function clearing(x, z) {
  const big = simplex2(x * 0.0042 + 31, z * 0.0042 - 17) + 0.28 * simplex2(x * 0.017 - 5, z * 0.017 + 8);
  const small = simplex2(x * 0.013 + 71, z * 0.013 + 23) + 0.2 * simplex2(x * 0.05, z * 0.05 + 4);
  return Math.max(smooth(0.2, 0.36, big), smooth(0.6, 0.72, small), smooth(0.3, 0.8, skiK(x, z)) * (0.8 + 0.2 * smooth(0.1, 0.5, simplex2(x * 0.011 + 3, z * 0.011)))); // 雪山は木がまばら
}
export function forestDensity(x, z) {
  return smooth(0.15, 0.45, simplex2(x * 0.0021 + 4.4, z * 0.0021 - 8.8)) * 0.9 + 0.1 * smooth(0.3, 0.6, simplex2(x * 0.01, z * 0.01));
}

// ---------------------------------------------------------------- 地面の問い合わせ
function surfH(x, z, u, mask, mm = 0, onRoad = false) {
  let h = landHeight(x, z, u);
  if (mask > 0 && x * x + z * z > (COAST_IN - 300) ** 2) { const cd = coastDist(x, z); if (cd < 800) mask *= smooth(BEACH_W + 20, 800, cd); }
  if (mask > 0) h += detailHeight(x, z) * mask;
  if (mm > 0) { h += mountainHeight(x, z, mm); if (!onRoad) for (let i = 0; i < terrainCuts.length; i++) h = terrainCuts[i](x, z, h); }
  if (u < 0.36) h += (carve(x, z, h, onRoad) - h) * (1 - smooth(0.28, 0.36, u));
  if (u >= 0.31) { h = carvePond(x, z, h); if (!onRoad) { const p = poolAt(x, z); if (p) return p.L - poolDepth(p, x) - CURB; } }
  return airBlend(x, z, h);
}
// 空港: 土地は平らに、まわり AF_M m で元の地形へなじませる
function airBlend(x, z, h) {
  const aq = airfieldAt(x, z);
  return aq ? (aq.d <= 0 ? aq.af.H : aq.af.H + (h - aq.af.H) * smooth(0, AF_M, aq.d)) : h;
}
// 湖のまわりの土地と道は、水面より 1.4m 以上高くする（岸から 45m までは平ら、その先は 9% でもとの土地へ下る）
function landHeight(x, z, u) {
  const h = baseHeight(x, z, 0, flatness(x, z));
  let top = -1e9;
  for (const lk of lakes9(x, z)) {
    const dx = x - lk.x, dz = z - lk.z, up = lk.L + 1.4 + 3; if (h > up) continue;
    const d0 = Math.sqrt(dx * dx + dz * dz); if (lk.L + 4.4 - 0.09 * (d0 - lk.R0 * 1.42 - 45) < h) continue;
    top = Math.max(top, lk.L + 1.4 - 0.09 * Math.max(0, d0 - blobR(lk, Math.atan2(dz, dx)) - 45));
  }
  const rv = riverQuery(x, z, 170); if (rv && rv.L > SEA_Y + 0.05) top = Math.max(top, rv.L + 1.4 - 0.09 * Math.max(0, rv.d - rv.hw - 15)); // 川も同じ
  if (top < h - 3) return h;
  const t = Math.max(0, 3 - Math.abs(top - h)) / 3, m = Math.max(h, top) + t * t * 0.75; // なめらかな最大値
  return m;
}
// 道の高さ（路面・橋・線路の見た目はこれで作る。baseHeight のままだと空港の近くで実際の地面とずれて、車が沈む）
export function roadHeight(x, z) { return airBlend(x, z, landHeight(x, z, urban(x, z))); }
// 地面のメッシュ用: 空港の土地の中（ふちから 6m より内側）は、空港の見た目（airport.js）の下へ沈める（重なってちらつかないように）
export function airSink(x, z) { const aq = airfieldAt(x, z, 0); return aq && aq.d < -6 ? -8 : 0; }
// 地面のメッシュの四角を描かないか（4 すみとも空港の土地の中）
export function airHidden(x0, z0, x1, z1) {
  return !!(airfieldAt(x0, z0, -0.5) && airfieldAt(x1, z0, -0.5) && airfieldAt(x0, z1, -0.5) && airfieldAt(x1, z1, -0.5));
}
// ---------------------------------------------------------------- 水（海・湖・川・池）
// 湖: 2300m 四方に 1 つあるかどうか。田園・山だけ
const LK = 2300, lakeCache = new Map();
function lakeCell(ix, iz) {
  const key = ix * 100003 + iz;
  if (lakeCache.has(key)) return lakeCache.get(key);
  let lk = null;
  if (hash01(ix, iz, 701) < 0.45) {
    const cx = (ix + 0.2 + 0.6 * hash01(ix, iz, 702)) * LK, cz = (iz + 0.2 + 0.6 * hash01(ix, iz, 703)) * LK;
    const R0 = 55 + 320 * hash01(ix, iz, 704) ** 2;
    const u = urbanRaw(cx, cz);
    if (u < 0.28 && coastDist(cx, cz) > 1700 && cx * cx + cz * cz > 2500 ** 2) {
      const L = baseHeight(cx, cz, u) - 0.8;
      lk = { kind: 2, x: cx, z: cz, R0, L, depth: Math.max(0.8, Math.min(R0 * 0.035 + 1.6, 9, L - SEA_Y - 0.6)), seed: hash01(ix, iz, 705) * 50 };
    }
  }
  if (lakeCache.size > 5000) lakeCache.clear();
  lakeCache.set(key, lk);
  return lk;
}
// 湖・池の岸の半径（角度 a）
export function blobR(lk, a) {
  return lk.R0 * (1 + 0.3 * simplex2(Math.cos(a) * 1.3 + lk.seed, Math.sin(a) * 1.3) + 0.12 * simplex2(Math.cos(a) * 3.2 + lk.seed * 2, Math.sin(a) * 3.2));
}
function lakeT(lk, x, z) {
  const dx = x - lk.x, dz = z - lk.z, d = Math.hypot(dx, dz);
  if (d > Math.max(lk.R0 * 3.2, lk.R0 * 1.45 + 275)) return 99; // 岸の影響は t = 2.2 と 260m まで（途中で切ると、そこが崖になる）
  return d / blobR(lk, Math.atan2(dz, dx));
}
function nearestLake(x, z) {
  if (x === nkX && z === nkZ) return nkV;
  let best = null, bt = 99;
  for (const lk of lakes9(x, z)) { const t = lakeT(lk, x, z); if (t < bt) { bt = t; best = lk; } }
  nkX = x; nkZ = z;
  return nkV = best ? { lk: best, t: bt } : null;
}
let nkX = NaN, nkZ = NaN, nkV = null;
// まわり 3×3 区画の湖
const l9 = new Map(); let l9K = NaN, l9V = null;
function lakes9(x, z) {
  const ix = Math.floor(x / LK), iz = Math.floor(z / LK), key = ix * 100003 + iz; if (key === l9K) return l9V;
  let v = l9.get(key); if (!v) { v = []; for (let j = iz - 1; j <= iz + 1; j++) for (let i = ix - 1; i <= ix + 1; i++) { const lk = lakeCell(i, j); if (lk) v.push(lk); } l9.set(key, v); }
  l9K = key; return l9V = v;
}

// 川: 島の中ほどから海へ向かって曲がりくねる折れ線（読み込み時に作る）
export const RIVERS = [];
const RCELL = 400, rIndex = new Map();
(function makeRivers() {
  const N = 8;
  for (let k = 0; k < N; k++) {
    const a0 = (k + 0.15 + 0.7 * hash01(k, 3, 811)) / N * Math.PI * 2;
    const r0 = 4800 + 5500 * hash01(k, 4, 812);
    let x = Math.cos(a0) * r0, z = Math.sin(a0) * r0;
    const pts = [];
    let L = baseHeight(x, z, urbanRaw(x, z)) - 1.5, len = 0;
    for (let i = 0; i < 900; i++) {
      const cd = coastDist(x, z);
      const ra = Math.atan2(z, x);
      const hb = baseHeight(x, z, urbanRaw(x, z));
      L = Math.max(SEA_Y, Math.min(L, hb - 2.2));
      pts.push({ x, z, L, hw: 5 + Math.min(24, len * 0.0013) });
      if (cd < -60) break;
      const ph = ra + 0.85 * simplex2(i * 0.018 + k * 13.1, k * 2.7) + 0.4 * simplex2(i * 0.07 + k * 5.3, 9.1 + k);
      x += Math.cos(ph) * 45; z += Math.sin(ph) * 45; len += 45;
    }
    const id = RIVERS.length;
    RIVERS.push({ id, pts, name: ['セントラル', 'クリスタル', 'ウィロー', 'シルバー', 'ブルー', 'グリーン', 'ストーン', 'エルム'][k] + '川' });
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1], m = Math.max(p.hw, q.hw) + 260;
      const x0 = Math.floor((Math.min(p.x, q.x) - m) / RCELL), x1 = Math.floor((Math.max(p.x, q.x) + m) / RCELL);
      const z0 = Math.floor((Math.min(p.z, q.z) - m) / RCELL), z1 = Math.floor((Math.max(p.z, q.z) + m) / RCELL);
      for (let zz = z0; zz <= z1; zz++) for (let xx = x0; xx <= x1; xx++) {
        const key = xx * 100003 + zz; let l = rIndex.get(key); if (!l) rIndex.set(key, l = []); l.push(id, i);
      }
    }
  }
})();
const RV = { d: 0, L: 0, hw: 0, river: null, tx: 0, tz: 0 };
// 最寄りの川（中心線からの距離 d、水面 L、半幅 hw）。maxM より遠ければ null
let rvX = NaN, rvZ = NaN, rvB = 0;
export function riverQuery(x, z, maxM = 260) {
  const l = rIndex.get(Math.floor(x / RCELL) * 100003 + Math.floor(z / RCELL));
  if (!l) return null;
  if (x === rvX && z === rvZ) return rvB < maxM ? RV : null; // 同じ場所は続けて何度も聞かれる
  let best = 1e9;
  for (let n = 0; n < l.length; n += 2) {
    const R = RIVERS[l[n]], p = R.pts[l[n + 1]], q = R.pts[l[n + 1] + 1];
    const ex = q.x - p.x, ez = q.z - p.z, ll = ex * ex + ez * ez;
    let t = ((x - p.x) * ex + (z - p.z) * ez) / ll; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - p.x - ex * t, dz = z - p.z - ez * t, d = Math.sqrt(dx * dx + dz * dz);
    const hw = p.hw + (q.hw - p.hw) * t;
    if (d - hw < best) { best = d - hw; RV.d = d; RV.hw = hw; RV.L = p.L + (q.L - p.L) * t; RV.river = R; const il = 1 / Math.sqrt(ll); RV.tx = ex * il; RV.tz = ez * il; }
  }
  rvX = x; rvZ = z; rvB = best;
  return best < maxM ? RV : null;
}
// 公園の池（市街地の公園セルの半分ほど）
export function pondAt(cx, cz) { return pondOf(cx, cz); }
function pondOf(cx, cz) {
  const c = cellInfo(cx, cz);
  if (!c.park || !c.block || hash01(cx, cz, 731) > 0.5) return null;
  if (c.pond !== undefined) return c.pond;
  const b = c.block, w = b.x1 - b.x0, h = b.z1 - b.z0;
  const px = (b.x0 + b.x1) / 2 + (hash01(cx, cz, 732) - 0.5) * w * 0.2, pz = (b.z0 + b.z1) / 2 + (hash01(cx, cz, 733) - 0.5) * h * 0.2;
  const R0 = Math.min(w, h) * (0.17 + 0.07 * hash01(cx, cz, 734));
  const hc = roadHeight(px, pz);
  // 市街のふちに半分だけ掛かる公園や、坂の公園には作らない（池の岸が崖になる）
  for (const [qx, qz] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) if (urban(qx, qz) < 0.37 || Math.abs(roadHeight(qx, qz) - hc) > 3.5) return c.pond = null;
  c.pond = { kind: 4, x: px, z: pz, R0, L: hc + CURB - 0.3, bed: hc - 1.3, seed: hash01(cx, cz, 735) * 40 };
  return c.pond;
}
// プール（リゾートのホテルと、高級住宅の裏庭）。x0..x1 が長い辺で、x0 側が浅く、階段で入れる
// { x0, x1, z0, z1 水の四角、dk まわりの石だたみの幅 [x, z]、L 水面、d0 浅い側・d1 深い側の深さ }
const NO_POOL = [], POOL_K = 0.1; // POOL_K: プールのある高級住宅の割合（場所ごとに決まる）
export function richLot(b, ir, i, n, j, m) { // 高級住宅の敷地と家の位置（districts.js の richHomes と共通）
  const W = ir.x1 - ir.x0, H = ir.z1 - ir.z0;
  const lx0 = ir.x0 + W * i / n, lx1 = ir.x0 + W * (i + 1) / n, lz0 = ir.z0 + H * j / m, lz1 = ir.z0 + H * (j + 1) / m;
  const front = j === 0 ? -1 : 1, cx = (lx0 + lx1) / 2, cz = (lz0 + lz1) / 2; // front: 道の側
  return { lx0, lx1, lz0, lz1, cz, front, fp: { x: cx + (hash01(Math.round(cx), Math.round(cz), 741) - 0.5) * 4, z: cz - front * 2, hx: Math.min(11, (lx1 - lx0) / 2 - 6), hz: Math.min(8, (lz1 - lz0) / 2 - 8), yaw: 0 } };
}
export function poolsOf(cx, cz) {
  const c = cellInfo(cx, cz);
  if (c.pools !== undefined) return c.pools;
  c.pools = NO_POOL; c.dry = NO_POOL; // dry: 割合で外れてプールを作らない所（庭の芝のまま）。下で地面の高さを聞く間は、プールなしの地面
  const b = c.block;
  if (!b || c.park || (c.dist !== 'resort' && c.dist !== 'rich')) return NO_POOL;
  const sw = b.sw, ir = { x0: b.x0 + (b.W ? sw : 0) + 0.5, x1: b.x1 - (b.E ? sw : 0) - 0.5, z0: b.z0 + (b.S ? sw : 0) + 0.5, z1: b.z1 - (b.N ? sw : 0) - 0.5 };
  const W = ir.x1 - ir.x0, H = ir.z1 - ir.z0, out = [];
  if (c.fac && W >= 40 && H >= 40) return NO_POOL; // 施設の街区
  const dry = [], add = (x, z, hx, hz, dkx, dkz, d0, d1, home) => {
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 2; j++) { const h = smoothHeightAt(x + (i / 2 - 1) * hx, z + (j - 1) * hz) + CURB; lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (hi - lo > 0.9) return; // 坂の土地には作らない
    (home && hash01(Math.round(x), Math.round(z), 977) >= POOL_K ? dry : out).push({ kind: 5, x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz, dk: [dkx, dkz], L: lo - 0.12, d0, d1 });
  };
  if (c.dist === 'resort') {
    const ax = W >= H;
    if ((ax ? H : W) >= 46) add(ax ? (ir.x0 + ir.x1) / 2 : ir.x0 + 34, ax ? ir.z0 + 34 : (ir.z0 + ir.z1) / 2, 9, 4, 3.4, 4.4, 1.1, 2.4);
  } else {
    const n = W > 60 ? 2 : 1, m = H > 60 ? 2 : 1;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const q = richLot(b, ir, i, n, j, m), pz = q.fp.z - q.front * (q.fp.hz + 6);
      if (q.fp.hx < 5 || q.fp.hz < 4 || Math.abs(pz - q.cz) >= (q.lz1 - q.lz0) / 2 - 3) continue;
      add(q.fp.x, pz, 5, 2.5, 1, 1, 1.0, 1.9, true);
    }
  }
  c.dry = dry; return c.pools = out.length ? out : NO_POOL;
}
function poolAt(x, z) {
  const P = poolsOf(Math.floor(x / G), Math.floor(z / G));
  for (let i = 0; i < P.length; i++) { const p = P[i]; if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return p; }
  return null;
}
// プールの底の深さ: 浅い側に 3 段の階段、まん中から深い側へなだらかに下がる
export const POOL_STEP = 0.45;
export function poolDepth(p, x) {
  const d = x - p.x0, k = Math.floor(d / POOL_STEP);
  return k < 3 ? p.d0 * (k + 1) / 4 : p.d0 + (p.d1 - p.d0) * clamp01((d / (p.x1 - p.x0) - 0.35) / 0.4);
}
const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
// 水: 水面の高さと種類（1 海 2 湖 3 川 4 池 5 プール）。t は 1 未満が水の中
export const WQ = { kind: 0, level: -1e9, t: 99, src: null };
export function waterAt(x, z) {
  WQ.kind = 0; WQ.level = -1e9; WQ.t = 99; WQ.src = null;
  const cd = coastDist(x, z);
  if (cd < 0) { WQ.kind = 1; WQ.level = SEA_Y; WQ.t = 0; return WQ; }
  if (airfieldAt(x, z, 20)) return null; // 空港の土地に水はない
  const lk = nearestLake(x, z);
  if (lk && lk.t < 1) { WQ.kind = 2; WQ.level = lk.lk.L; WQ.t = lk.t; WQ.src = lk.lk; return WQ; }
  const rv = riverQuery(x, z, 0);
  if (rv && rv.d < rv.hw && rv.L > SEA_Y + 0.05) { WQ.kind = 3; WQ.level = rv.L; WQ.t = rv.d / rv.hw; WQ.src = rv.river; return WQ; }
  if (rv && rv.d < rv.hw) { WQ.kind = 1; WQ.level = SEA_Y; WQ.t = rv.d / rv.hw; return WQ; }
  const pd = pondOf(Math.floor(x / G), Math.floor(z / G));
  if (pd) { const t = lakeT(pd, x, z); if (t < 1) { WQ.kind = 4; WQ.level = pd.L; WQ.t = t; WQ.src = pd; return WQ; } }
  const pl = poolAt(x, z);
  if (pl) { WQ.kind = 5; WQ.level = pl.L; WQ.t = 0; WQ.src = pl; return WQ; }
  return null;
}
// 岸の近くなら、その水の水面（色分け・木を置かない判定用）
const SHL = { kind: 0, level: 0 };
export function shoreLevel(x, z) {
  const cd = coastDist(x, z);
  if (cd < BEACH_W + 80) { SHL.kind = 1; SHL.level = SEA_Y; return SHL; }
  const lk = nearestLake(x, z);
  if (lk && lk.t < 1 + 14 / lk.lk.R0) { SHL.kind = 2; SHL.level = lk.lk.L; return SHL; }
  const rv = riverQuery(x, z, 9);
  if (rv) { SHL.kind = rv.L > SEA_Y + 0.05 ? 3 : 1; SHL.level = rv.L; return SHL; }
  const pd = pondOf(Math.floor(x / G), Math.floor(z / G));
  if (pd && lakeT(pd, x, z) < 1.2) { SHL.kind = 4; SHL.level = pd.L; return SHL; }
  return null;
}
// 地形を水の形に削る（道の上＝橋は削らない）
function carve(x, z, h, onRoad) {
  if (onRoad) return h;
  const lk = nearestLake(x, z);
  if (lk && lk.t < 2.2) {
    const L = lk.lk.L, t = lk.t;
    if (t < 1) h = L + 0.45 - (lk.lk.depth + 0.45) * Math.sqrt(1 - t * t); // もとの地面が低い側でも、底は同じ深さ（穴にしない）
    else { const bk = 0.25 + 0.012 * Math.max(0, h - L); h = (L + 0.45) + (h - (L + 0.45)) * smooth(1, 1 + Math.min(1.2, bk), t); }
  }
  const rv = riverQuery(x, z, 240);
  if (rv) {
    const L = rv.L, t = rv.d / rv.hw, dep = Math.min(1.6 + rv.hw * 0.12, L - SEA_Y + 3);
    if (t < 1) { const bed = L + 0.45 - (dep + 0.45) * (1 - t * t), lo = Math.min(h, bed); h = lo + (bed - lo) * smooth(SEA_Y + 0.2, SEA_Y + 3, L); } // 海へ出る所だけ、海の底のほうが深ければそのまま
    else { const bw = Math.min(230, 18 + 2.4 * Math.max(0, h - L)); h = (L + 0.45) + (h - (L + 0.45)) * smooth(rv.hw, rv.hw + bw, rv.d); }
  }
  return h;
}
function carvePond(x, z, h) {
  const pd = pondOf(Math.floor(x / G), Math.floor(z / G));
  if (!pd) return h;
  const t = lakeT(pd, x, z);
  const e = pd.L - 0.3 - CURB; // 水際の高さ
  if (t < 1) return pd.bed + (e - pd.bed) * smooth(0.6, 1, t);
  // 岸: 水際からまわりの地面まで、段差に合わせた幅でなだらかにつなぐ（がけだと地面の見た目が追いつかず、人が埋まる）
  if (t > 2.6) return h;
  const top = e + 0.5, w = (3.2 + 2.4 * Math.max(0, h - top)) / pd.R0, g = h > top ? h : top + (h - top) * smooth(1 + w, 1.75 + w, t);
  return e + (g - e) * smooth(1, 1 + w, t);
}
// 山が下がるところ（湖や川の岸までの距離）
function openDist(x, z) {
  let m = 1e9;
  const lk = nearestLake(x, z); if (lk) m = (lk.t - 1) * lk.lk.R0;
  const rv = riverQuery(x, z, 300); if (rv) m = Math.min(m, rv.d - rv.hw);
  return m;
}

// 山の高さのかかり方（道の近くは平ら、はなれるほど山）
// 県道・幹線（600m ごと）までの距離。山の中で道があるのはこれだけなので連続な距離になる
// 線 a,i の、道のある所までの距離（p: 線を横切る向き、s: 線に沿う向き、far: 探す長さ）。
// 道が途切れていたら端までの距離を返す（「道なし」にすると、途切れた所で山や起伏が急に立ち上がって崖になる）
function lineDist(a, i, p, s, far) {
  const k = segAt(a, i, s), hw = ROADS[lineClass(i)].hw;
  if (segExists(a, i, k)) return Math.abs(p - i * G - lineOffset(a, i, s)) - hw;
  let m = 1e9;
  for (let d = 1; (d - 1) * G <= far; d++) {
    if (segExists(a, i, k - d)) { const e = nodeS(a, i, k - d + 1); m = Math.min(m, Math.hypot(p - i * G - lineOffset(a, i, e), s - e) - hw); }
    if (segExists(a, i, k + d)) { const e = nodeS(a, i, k + d); m = Math.min(m, Math.hypot(p - i * G - lineOffset(a, i, e), s - e) - hw); }
    if (m < 1e9) break;
  }
  return m;
}
// 途切れた道の端が近いとき（22m 以内）の距離。なければ 99
function roadEndDist(x, z) {
  let m = 99;
  const i0 = Math.floor(x / ART) * 6, j0 = Math.floor(z / ART) * 6;
  for (let q = 0; q <= 6; q += 6) {
    const i = i0 + q, j = j0 + q;
    if (Math.abs(x - i * G) < 620 && !segExists(0, i, segAt(0, i, z))) m = Math.min(m, lineDist(0, i, x, z, 22));
    if (Math.abs(z - j * G) < 620 && !segExists(1, j, segAt(1, j, x))) m = Math.min(m, lineDist(1, j, z, x, 22));
  }
  return m;
}
function mainRoadDist(x, z) {
  let m = 1e9;
  const i0 = Math.floor(x / ART) * 6, j0 = Math.floor(z / ART) * 6;
  for (const i of [i0 - 6, i0, i0 + 6, i0 + 12]) {
    if (Math.abs(x - i * G) < 900) m = Math.min(m, lineDist(0, i, x, z, 270));
  }
  for (const j of [j0 - 6, j0, j0 + 6, j0 + 12]) {
    if (Math.abs(z - j * G) < 900) m = Math.min(m, lineDist(1, j, z, x, 270));
  }
  return m;
}
function mtnMask(x, z, u) {
  const w = wildness(x, z, u);
  if (w <= 0) return 0;
  const m = Math.min(mainRoadDist(x, z), openDist(x, z) + 10);
  return w * (0.45 * smooth(8, 110, m) + 0.55 * smooth(40, 260, m));
}
// 行き止まりの道（通り・生活道路）の先の、丸い転回場所。まわりが空いている所だけ open（それ以外は柵だけ）
// 円の中心は道の端から c だけ先。高さは歩道と同じで、道の端の 1.6m でゆるく上がる
const PADS = new Map(), PAD_OK = new Set(['sub', 'rich', null]);
export const PAD_RAMP = 1.6;
export function roadEnd(cx, cz) {
  const key = (cx + 1e6) * 2e6 + (cz + 1e6);
  let v = PADS.get(key); if (v !== undefined) return v;
  v = null;
  const A = nodeArms(cx, cz), n = +A.N + +A.S + +A.E + +A.W;
  if (n === 1) {
    const a = A.N || A.S ? 0 : 1, i = a === 0 ? cx : cz, cls = lineClass(i), hw = ROADS[cls].hw, p = nodePos(cx, cz, { x: 0, z: 0 }) || { x: cx * G, z: cz * G };
    const dx = A.W ? 1 : A.E ? -1 : 0, dz = A.S ? 1 : A.N ? -1 : 0, r = Math.max(6.4, hw * 1.5), c = r * 0.75;
    v = { a, i, cls, hw, x: p.x, z: p.z, dx, dz, r, c, px: p.x + dx * c, pz: p.z + dz * c, open: false };
    if (cls >= 2 && p.x === cx * G && p.z === cz * G) {
      let ok = true, lo = 1e9, hi = -1e9;
      for (const s of [-1, 1]) {
        const q = cellInfo(Math.floor((p.x + dx * 5 + dz * s * 5) / G), Math.floor((p.z + dz * 5 + dx * s * 5) / G));
        if (!PAD_OK.has(q.dist) || q.park || q.fac) ok = false;
      }
      for (let k = 0; k <= 8 && ok; k++) {
        const t = k / 8 * Math.PI * 2, R = k === 8 ? 0 : r + 1.5, x = v.px + Math.cos(t) * R, z = v.pz + Math.sin(t) * R, h = smoothHeightAt(x, z);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
        if (waterAt(x, z) || airfieldAt(x, z, 4)) ok = false;
        const rq = roadQuery(x, z, 1); if (rq && !(rq.a === a && rq.i === i)) ok = false;
      }
      v.open = ok && hi - lo < 1.8;
    }
  }
  if (PADS.size > 60000) PADS.clear();
  PADS.set(key, v);
  return v;
}
// (x, z) が転回場所（ふちから m 外まで）なら、その端。o: 道の端からの距離（道の上は負）
export const PQ = { e: null, o: 0 };
export function padAt(x, z, m = 0) {
  const cx = Math.round(x / G), cz = Math.round(z / G), fx = x - cx * G, fz = z - cz * G;
  if (fx > 20 || fx < -20 || fz > 20 || fz < -20) return null;
  const e = roadEnd(cx, cz);
  if (!e || !e.open) return null;
  const o = fx * e.dx + fz * e.dz, s = fx * e.dz + fz * e.dx;
  if (o < 0 ? o < -PAD_RAMP || Math.abs(s) > e.hw + m : (o - e.c) * (o - e.c) + s * s > (e.r + m) * (e.r + m)) return null;
  PQ.e = e; PQ.o = o; return PQ;
}
export const GI = { h: 0, nx: 0, ny: 1, nz: 0, surf: 0, onRoad: false, roadM: 99, u: 0, wild: 0 };
export function wildAt(x, z) { const u = urban(x, z); return ruralFactor(u) > 0 ? mtnMask(x, z, u) : 0; }
// 地面の高さ・法線・路面。normal=false なら法線を省く。
// nc（呼ぶ側ごとの入れ物）を渡すと、前に法線を計った所から 40cm 以内で、路面かどうかが同じなら法線を使い回す
// （法線は縁石を含まないなめらかな地面の傾きなので、少し動いただけではほぼ変わらない。高さは毎回きちんと計る）
export function groundInfo(x, z, normal = true, nc = null) {
  const u = urban(x, z);
  const rural = ruralFactor(u);
  const rq = roadQuery(x, z, 40);
  let roadM = 99;
  if (rq) roadM = rq.perp - rq.hw;
  const onRoad = roadM < 0;
  const mask = rural > 0 ? smooth(2, 18, rq ? Math.min(roadM, roadEndDist(x, z)) : roadEndDist(x, z)) * rural : 0;
  const mm = rural > 0 ? mtnMask(x, z, u) : 0;
  let h = surfH(x, z, u, mask, mm, onRoad);
  let surf;
  const pad = padAt(x, z);
  if (pad) { surf = SURF.ASPHALT; h += CURB * clamp01(1 + pad.o / PAD_RAMP); }
  else if (onRoad) surf = SURF.ASPHALT;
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
  if (!onRoad && !pad && mm > 0.2 && h > 30) surf = SURF.DIRT; // 山の斜面は土と岩
  if (!onRoad && h < SEA_Y + 2.6 && coastDist(x, z) < BEACH_W + 40) surf = SURF.DIRT; // 砂浜
  { const aq = airfieldAt(x, z, 0); if (aq) { const pv = paveAt(aq.u, aq.v); surf = pv ? (pv.s ? SURF.CONCRETE : SURF.ASPHALT) : SURF.GRASS; } } // 空港
  GI.h = h; GI.surf = surf; GI.onRoad = onRoad; GI.roadM = roadM; GI.u = u; GI.wild = mm;
  if (normal) {
    if (nc && nc.ok && nc.onRoad === onRoad && (x - nc.x) * (x - nc.x) + (z - nc.z) * (z - nc.z) < 0.16) { GI.nx = nc.nx; GI.ny = nc.ny; GI.nz = nc.nz; return GI; }
    const e = 0.7;
    const hx = surfH(x + e, z, u, mask, mm, onRoad) - surfH(x - e, z, u, mask, mm, onRoad);
    const hz = surfH(x, z + e, u, mask, mm, onRoad) - surfH(x, z - e, u, mask, mm, onRoad);
    const il = 1 / Math.sqrt(hx * hx + 4 * e * e + hz * hz);
    GI.nx = -hx * il; GI.ny = 2 * e * il; GI.nz = -hz * il;
    if (nc) { nc.ok = true; nc.x = x; nc.z = z; nc.onRoad = onRoad; nc.nx = GI.nx; nc.ny = GI.ny; nc.nz = GI.nz; }
  }
  return GI;
}
export function heightAt(x, z) { return groundInfo(x, z, false).h; }
// 物理用: y が道（橋）より 1.2m 以上低いなら橋の下の地面（川に落ちた車・橋をくぐるボート）
const UG = { h: 0, surf: SURF.DIRT, onRoad: false, roadM: 99, u: 0, wild: 0, nx: 0, ny: 1, nz: 0 };
export function groundAt(x, z, y, normal = true, nc = null) {
  for (let i = 0; i < groundHooks.length; i++) { const r = groundHooks[i](x, z, y, normal); if (r) { if (nc) nc.ok = false; return r; } }
  const g = groundInfo(x, z, normal, nc);
  if (y === undefined || !g.onRoad || y > g.h - 1.2) return g;
  const h = smoothHeightAt(x, z, true);
  if (h > g.h - 1.4) return g;
  UG.h = h; UG.u = g.u; UG.surf = SURF.DIRT;
  if (normal) {
    const e = 0.8, hx = smoothHeightAt(x + e, z, true) - smoothHeightAt(x - e, z, true), hz = smoothHeightAt(x, z + e, true) - smoothHeightAt(x, z - e, true);
    const il = 1 / Math.sqrt(hx * hx + 4 * e * e + hz * hz);
    UG.nx = -hx * il; UG.ny = 2 * e * il; UG.nz = -hz * il;
  } else { UG.nx = 0; UG.ny = 1; UG.nz = 0; }
  return UG;
}
// 人の足もとの高さ。橋の下（道より 1.2m 以上低いところ）にいるなら橋の下の地面
export function floorAt(x, z, y) {
  for (let i = 0; i < floorHooks.length; i++) { const v = floorHooks[i](x, z, y); if (v !== null) return v; }
  const g = groundInfo(x, z, false);
  if (y < g.h - 1.2 && g.onRoad) { const u = smoothHeightAt(x, z, true); if (u < g.h - 1.4) return u; }
  return g.h;
}
// 縁石を含まない高さ（メッシュ生成用）。under=true なら橋の下の地面（道の下も削る）
export function smoothHeightAt(x, z, under = false) {
  const u = urban(x, z);
  const rural = ruralFactor(u);
  let mask = 0, mm = 0, onRoad = false;
  const rq = roadQuery(x, z, 40);
  if (rq) onRoad = rq.perp - rq.hw < 0 && !under;
  if (rural > 0) { const rm = rq ? rq.perp - rq.hw : 99; mask = smooth(2, 18, Math.min(rm, roadEndDist(x, z))) * rural; mm = mtnMask(x, z, u); }
  return surfH(x, z, u, mask, mm, onRoad);
}

// ---------------------------------------------------------------- 信号
export function nodeSignalized(cx, cz) {
  const A = nodeArms(cx, cz);
  const n = (A.N ? 1 : 0) + (A.S ? 1 : 0) + (A.E ? 1 : 0) + (A.W ? 1 : 0);
  if (n < 3 || !(A.N || A.S) || !(A.E || A.W)) return false;
  return urban(cx * G, cz * G) > 0.45; // 信号は街の中だけ（ずれない所）
}
// 0=青 1=黄 2=赤。axis 0 は縦の線（z 方向に走る車）
export const SIGNAL_T = 30;
export function signalState(cx, cz, t, axis) {
  const off = hash01(cx, cz, 5) * SIGNAL_T;
  const p = ((t + off) % SIGNAL_T + SIGNAL_T) % SIGNAL_T;
  // 青 11 秒・黄 3 秒、そのあと 1 秒は両方赤（交差点に残った車が抜ける時間）
  if (axis === 0) return p < 11 ? 0 : p < 14 ? 1 : 2;
  return p < 15 ? 2 : p < 26 ? 0 : p < 29 ? 1 : 2;
}

// ---------------------------------------------------------------- 地名
const PRE = ['ヴァイン', 'ローズ', 'グレン', 'ハーバー', 'ミル', 'アッシュ', 'クレスト', 'エルム', 'サウス', 'ノース', 'レイク', 'パイン',
  'ストーン', 'メイプル', 'リバー', 'サニー', 'ブライト', 'オーク', 'シーダー', 'フォックス', 'ウィロー', 'コーラル', 'アイアン', 'ゴールド',
  'シルバー', 'ベイ', 'ロック', 'ハイ', 'グリーン', 'レッド', 'ブルー', 'ウエスト', 'イースト', 'キングス', 'クイーンズ', 'マーブル'];
const LAKE_PRE = ['ミラー', 'クリスタル', 'ウィロー', 'パイン', 'シルバー', 'ムーン', 'エメラルド', 'ローン', 'ブルー', 'ストーン', 'シーダー', 'スワン'];
const SUF = ['ウッド', 'フィールド', 'ヒル', 'ゲート', 'ポート', 'ベール', 'ブルック', 'ヘイブン', 'クロス', 'ビュー', 'ショア', 'リッジ', 'パーク', 'ミード'];
const KIND_WILD = ['マウンテン', 'ピーク', 'フォレスト', 'キャニオン', 'リッジ', 'ウィルダネス'];
const KIND = [['カントリー', 'ヴァレー', 'ファーム', 'ハイランド'], ['ハイツ', 'タウン', 'ガーデンズ', 'テラス'], ['シティ', 'ディストリクト', 'スクエア', 'センター'], ['ダウンタウン', 'ファイナンシャル', 'セントラル', 'タワーズ']];
export function placeName(x, z) {
  const rx = Math.floor(x / 500), rz = Math.floor(z / 500);
  const u = urban((rx + 0.5) * 500, (rz + 0.5) * 500);
  if (coastDist(x, z) < BEACH_W + 60) { const a = PRE[Math.floor(hash01(rx, rz, 996) * PRE.length)]; return { key: 'sea,' + rx + ',' + rz, name: a + '・ビーチ', type: 5 }; }
  const aq = airfieldAt(x, z, 0);
  if (aq) return { key: 'air' + aq.af.key, name: aq.af.name, type: 19 };
  const wq = waterAt(x, z);
  if (wq && wq.kind === 2) { const a = LAKE_PRE[Math.floor(hash01(Math.round(wq.src.x), Math.round(wq.src.z), 995) * LAKE_PRE.length)]; return { key: 'lake,' + wq.src.x, name: a + '・レイク', type: 6 }; }
  if (wq && wq.kind === 3) return { key: 'river,' + wq.src.id, name: wq.src.name, type: 7 };
  const wild = wildness((rx + 0.5) * 500, (rz + 0.5) * 500, u) > 0.5;
  const t = wild ? 4 : cellType(u);
  const h = hash01(rx, rz, 999);
  const a = PRE[Math.floor(h * PRE.length)];
  const b = SUF[Math.floor(hash01(rx, rz, 998) * SUF.length)];
  if (!wild && t > 0) {
    const s = districtSite(x, z), dk = districtKind(t, s);
    const da = PRE[Math.floor(s.h * 997 % 1 * PRE.length)], db = SUF[Math.floor(hash01(s.ix, s.iz, 998) * SUF.length)];
    return { key: 'd' + s.ix + ',' + s.iz + ',' + dk, name: da + db, type: DISTRICT_TYPE[dk] };
  }
  const k = wild ? KIND_WILD[Math.floor(hash01(rx, rz, 997) * KIND_WILD.length)] : KIND[t][Math.floor(hash01(rx, rz, 997) * 4)];
  return { key: rx + ',' + rz + ',' + t, name: a + b + '・' + k, type: t };
}
export function streetName(a, i) {
  const h = hash01(a, i, 4242);
  const cls = lineClass(i);
  const nm = PRE[Math.floor(h * PRE.length)];
  return cls === 0 ? nm + '・ハイウェイ' : cls === 1 ? nm + '・ロード' : cls === 2 ? nm + '・アベニュー' : nm + '・ストリート';
}
