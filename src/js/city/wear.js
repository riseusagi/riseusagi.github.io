// 服屋の髪型と小物（メガネ・帽子・キャップ・上着・リュック）の形。human.js の Crowd が使ったときだけ作る
// 座標は頭の中心（リュックと上着は胸の骨）から。+Z が前、+X が左、単位は m。頂点の色は濃淡で、上から髪や布の色をかける
import * as THREE from 'three';

const PI = Math.PI, TAU = PI * 2;
const RX = 0.093, RY = 0.118, RZ = 0.105; // 頭のだ円
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mixT = (T, u) => { for (let i = 1; i < T.length; i++) if (u <= T[i][0]) { const a = T[i - 1], b = T[i], f = (u - a[0]) / (b[0] - a[0]), k = f * f * (3 - 2 * f); return a[1] + (b[1] - a[1]) * k; } return T[T.length - 1][1]; };
const rnd = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const sst = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 形をまとめる。list: [形, 濃さ(数か [r,g,b]、形が色を持つなら無視), 行列]
function merge(list) {
  const pos = [], nor = [], col = [], idx = []; let off = 0;
  for (const [g0, c = 1, m] of list) {
    const g = m ? g0.clone().applyMatrix4(m) : g0, p = g.attributes.position, n = g.attributes.normal, k = g.attributes.color, rgb = Array.isArray(c) ? c : [c, c, c];
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); if (k) col.push(k.getX(i), k.getY(i), k.getZ(i)); else col.push(...rgb); }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + off); else for (let i = 0; i < p.count; i++) idx.push(i + off);
    off += p.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); return g;
}
const at = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(sx, sy, sz));

// 頭をおおう殻。a: 向き（0 前、±π 後ろ）、u = |a|/π
// edge(u, a): 下のふちの高さ、th(a, f, u): 厚み（f: 0 つむじ → 1 ふち）、drop: 耳より下を 0 頭にそわせる 1 まっすぐ垂らす、top: 上のふち（帯にするとき）
function shell({ edge, th, drop = 0, flare = 0, n = 0, g = 0, sw = 0, top = null, N = 56, R = 16, c = [0.62, 1], inner = 0.012 }) {
  const pos = [], col = [], idx = [];
  const phiOf = (y) => (y >= 0 ? Math.acos(Math.min(1, y / RY)) : PI / 2 + (1 - drop) * Math.asin(Math.min(1, -y / RY)) + drop * (-y / RY));
  for (let i = 0; i <= R + 1; i++) for (let j = 0; j < N; j++) {
    const a = -PI + (j / N) * TAU, u = Math.abs(a) / PI, p1 = phiOf(edge(u, a)), p0 = top ? phiOf(top(u, a)) : 0, f = Math.min(1, i / R), phi = p0 + (p1 - p0) * f;
    const wave = n ? Math.sin(a * n + sw * phi) * 0.7 + Math.sin(a * n * 0.37 + 1.7 + sw * phi) * 0.3 : 0, fade = Math.min(1, phi * 1.4);
    let t = th(a, f, u) + g * wave * fade; if (i > R) t -= inner;
    let y, k, ny, nk;
    if (phi <= PI / 2) { ny = Math.cos(phi); nk = Math.sin(phi); y = RY * ny; k = nk; }
    else { const e = phi - PI / 2, e1 = Math.min(e, 1.5); y = -RY * ((1 - drop) * Math.sin(e1) + drop * e); k = (1 - drop) * Math.cos(e1) + drop * (1 + flare * e); ny = -(1 - drop) * Math.sin(e1); nk = (1 - drop) * Math.cos(e1) + drop; }
    pos.push(Math.sin(a) * (RX * k + t * nk), y + t * ny, Math.cos(a) * (RZ * k + t * nk));
    const s = (c[0] + (c[1] - c[0]) * (0.5 + 0.5 * wave)) * (i > R ? 0.6 : 1); col.push(s, s, s);
  }
  for (let i = 0; i <= R; i++) for (let j = 0; j < N; j++) { const p = i * N + j, q = i * N + (j + 1) % N; idx.push(p, p + N, q, q, p + N, q + N); }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); G.setIndex(idx); G.computeVertexNormals(); return G;
}
// 毛束・ひも: 点を通る先細りの管
function lock(pts, r, { seg = 10, rad = 7, n = 0, g = 0, flat = 1, c = [0.65, 1], tw = 0 } = {}) {
  const cv = new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), F = cv.computeFrenetFrames(seg, false), pos = [], col = [], idx = [];
  const X = V(1, 0, 0), N0 = V(), B0 = V();
  for (let i = 0; i <= seg; i++) {
    const f = i / seg, p = cv.getPointAt(f), T = F.tangents[i], q = r(f);
    B0.crossVectors(T, Math.abs(T.x) > 0.9 ? V(0, 0, 1) : X).normalize(); N0.crossVectors(B0, T).normalize();
    for (let j = 0; j < rad; j++) { const a = j / rad * TAU, w = n ? Math.sin(a * n + tw * f) : 0, k = q * (1 + g * w), cx = Math.cos(a) * k, cy = Math.sin(a) * k * flat; pos.push(p.x + N0.x * cx + B0.x * cy, p.y + N0.y * cx + B0.y * cy, p.z + N0.z * cx + B0.z * cy); const s = c[0] + (c[1] - c[0]) * (n ? 0.5 + 0.5 * w : 0.7 + 0.3 * Math.sin(a)); col.push(s, s, s); }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) { const a = i * rad + j, b = i * rad + (j + 1) % rad; idx.push(a, a + rad, b, b, a + rad, b + rad); }
  const e = [pts[0], pts[pts.length - 1]];
  e.forEach((p, k) => { const o = pos.length / 3; pos.push(...p); col.push(c[0], c[0], c[0]); const b = k ? seg * rad : 0; for (let j = 0; j < rad; j++) k ? idx.push(o, b + (j + 1) % rad, b + j) : idx.push(o, b + j, b + (j + 1) % rad); });
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); G.setIndex(idx); G.computeVertexNormals(); return G;
}
// 頭の表面の点（外へ d）
const on = (a, phi, d = 0) => { const k = Math.sin(phi), y = Math.cos(phi); return [Math.sin(a) * k * (RX + d), y * (RY + d), Math.cos(a) * k * (RZ + d)]; };
// 生えぎわ: 額・こめかみ・もみあげ・耳・えりあし
const LINE = [[0, 0.06], [0.2, 0.052], [0.31, 0.022], [0.4, -0.03], [0.46, -0.022], [0.53, 0.004], [0.63, -0.045], [0.78, -0.08], [1, -0.088]];
const line = (dy = 0) => (u) => mixT(LINE, u) + dy * (u < 0.35 ? 1 : 0);
const jag = (a, n, h) => h * (Math.abs(((a * n / TAU + 100.25) % 1) * 2 - 1) - 0.5 + 0.5 * Math.sin(a * n * 0.41)); // ぎざぎざの毛先
const spike = (a, phi, len, r, la = 0, lp = 0) => { const b = on(a, phi, -0.004), m = on(a + la * 0.5, phi + lp * 0.5, len * 0.6), t = on(a + la, phi + lp, len); return lock([b, m, t], (f) => r * (1 - f) ** 0.8 + 0.0008, { seg: 5, rad: 6 }); };

const HAIR = {
  // ショート・ロング（街の人も使うので、遠くの人用の粗い形もある）
  0: (lo) => shell({ N: lo ? 14 : 56, R: lo ? 5 : 16, n: lo ? 0 : 15, g: 0.0016, sw: 1.8, edge: (u, a) => mixT(LINE, u) + (lo ? 0 : 0.006 * Math.sin(a * 5 + 0.6) * (u < 0.27 ? 1 : 0) + jag(a, 21, 0.004)), th: (a, f, u) => 0.009 + 0.012 * Math.sin(PI * Math.min(1, f * 0.9)) - 0.003 * f }),
  1: (lo) => shell({ N: lo ? 18 : 72, R: lo ? 7 : 26, drop: 0.95, flare: 0.03, n: lo ? 0 : 23, g: 0.0014, sw: 0.8, edge: (u, a) => mixT([[0, 0.06], [0.13, 0.05], [0.24, 0.012], [0.33, -0.06], [0.42, -0.15], [1, -0.185]], u) + (!lo && u > 0.35 ? jag(a, 23, 0.007) : 0), th: (a, f, u) => 0.011 + 0.008 * Math.sin(PI * Math.min(1, f * 0.9)) + 0.003 * u }),
  // 七三分け: 分け目から左右へ流す
  4: () => merge([[shell({ edge: (u, a) => mixT(LINE, u) - (a > -0.5 && a < 1 ? 0.014 * Math.sin((a + 0.5) / 1.5 * PI) : 0), n: 15, g: 0.0014, sw: 2.6, th: (a, f, u) => { const x = Math.sin(a) * Math.sin(f * 1.7), z = Math.cos(a) * Math.sin(f * 1.7); return 0.009 + 0.021 * sst(-0.42, -0.2, x) * sst(-0.7, 0.3, z) * (1 - sst(0.75, 1, f)) + 0.006 * (1 - f) - 0.007 * Math.exp(-(((x + 0.42) / 0.07) ** 2)) * sst(-0.3, 0.1, z) - 0.005 * f * u; } })]]),
  // ツンツン
  5: () => { const L = [[shell({ edge: line(), th: (a, f) => 0.012 - 0.007 * f, n: 11, g: 0.0015 })]]; let k = 0; for (const [phi, n, len] of [[0.12, 3, 0.062], [0.5, 9, 0.06], [0.88, 13, 0.052]]) for (let i = 0; i < n; i++) { const a = (i + rnd(++k) * 0.5) / n * TAU - PI; L.push([spike(a, phi, len * (0.8 + rnd(k + 9) * 0.45), 0.021, (rnd(k + 20) - 0.5) * 0.3, phi > 1 ? 0.16 : -0.1)]); } return merge(L); },
  // オールバック
  6: () => shell({ R: 22, N: 84, edge: line(0.006), n: 21, g: 0.0022, sw: 0.5, c: [0.5, 1], th: (a, f, u) => 0.007 + 0.026 * Math.sin(Math.min(1, f * 1.08) * PI) ** 0.8 * (1 - sst(0.12, 0.42, u)) + 0.009 * Math.sin(PI * f) * sst(0.3, 0.6, u) + 0.006 * sst(0.7, 1, u) * f }),
  // モヒカン: 横は刈りあげ
  7: () => { const L = [[shell({ edge: line(), th: () => 0.0022, n: 40, g: 0.0003, c: [0.36, 0.44], inner: 0.004 })]]; for (let i = 0; i < 11; i++) { const p = -1.02 + i * 0.27, y = Math.cos(p), z = -Math.sin(p), len = 0.078 * (1 - (Math.abs(p - 0.1) / 2.6) ** 2); for (const x of [-0.008, 0.008]) L.push([lock([[x, y * RY * 0.96, z * RZ * 0.96], [x * 1.1, y * (RY + len * 0.55), z * (RZ + len * 0.55)], [x * 0.3, y * (RY + len) + 0.004, z * (RZ + len) - 0.01]], (f) => 0.0185 * (1 - f) ** 0.6 + 0.001, { seg: 6, rad: 7, flat: 0.7 })]); } return merge(L); },
  // アフロ
  8: () => shell({ N: 72, R: 26, edge: line(0.004), inner: 0.05, c: [0.7, 1], n: 0, th: (a, f, u) => { const x = Math.sin(a) * f * 9, z = Math.cos(a) * f * 9, y = f * 14; return (0.076 + 0.0035 * (Math.sin(x * 2.3 + y) + Math.sin(z * 2.7 - y * 1.3) + Math.sin(x * 3.1 - z * 2.2))) * (1 - 0.45 * sst(0.72, 1, f) * (1 - sst(0.2, 0.5, u))) * (1 - 0.35 * sst(0.8, 1, f)); } }),
  // ドレッド
  9: () => { const L = [[shell({ edge: line(), th: (a, f) => 0.009 - 0.003 * f, n: 13, g: 0.002, c: [0.45, 0.9] })]]; for (let r = 0; r < 2; r++) for (let i = 0; i < 17; i++) { const a = 0.95 + (i + r * 0.5) / 17 * (TAU - 1.9), p = 0.75 + r * 0.42, e = 0.012 + rnd(i + r * 31) * 0.012, len = 0.13 + rnd(i * 3 + r) * 0.05, s = on(a, p, 0), m = on(a, 1.35, 0.012), q = on(a, 1.57, e + 0.004); L.push([lock([s, m, q, [q[0] * 1.04, -len * 0.55, q[2] * 1.04], [q[0] * 1.02, -len, q[2] * 1.02]], (f) => 0.0095 * (1 - 0.35 * f), { seg: 12, rad: 6, n: 2, g: 0.16, tw: 34, c: [0.5, 1] })]); } return merge(L); },
  // ボブ: 内巻き
  10: () => merge([[shell({ R: 22, N: 72, drop: 0.93, flare: 0.02, n: 23, g: 0.0013, edge: (u, a) => mixT([[0, 0.028], [0.22, 0.02], [0.3, -0.05], [0.36, -0.115], [0.6, -0.125], [1, -0.118]], u) + jag(a, 25, 0.004), th: (a, f, u) => 0.013 + 0.012 * Math.sin(PI * Math.min(1, f * 0.95)) - 0.013 * sst(0.84, 1, f) * sst(0.3, 0.4, u) })]]),
  // ぱっつんロング
  11: () => merge([[shell({ R: 26, N: 80, drop: 0.96, flare: 0.015, n: 27, g: 0.0012, edge: (u, a) => mixT([[0, 0.022], [0.23, 0.02], [0.27, -0.06], [0.33, -0.1], [0.36, -0.2], [0.55, -0.235], [1, -0.245]], u) + (u > 0.3 ? jag(a, 31, 0.006) : 0), th: (a, f, u) => 0.013 + 0.007 * Math.sin(PI * Math.min(1, f * 0.9)) + 0.004 * u })]]),
  // ウェーブロング
  12: () => merge([[shell({ R: 34, N: 84, drop: 0.96, flare: 0.07, n: 13, g: 0.0028, sw: 5, edge: (u, a) => mixT([[0, 0.066], [0.14, 0.05], [0.25, 0], [0.32, -0.1], [0.4, -0.2], [1, -0.23]], u) + (u > 0.3 ? jag(a, 17, 0.012) : 0), th: (a, f, u) => 0.013 + 0.007 * f + 0.006 * Math.sin(f * 17 + Math.cos(a * 3) * 0.8) * sst(0.3, 0.6, f) * sst(0.15, 0.35, u) - 0.006 * Math.exp(-((Math.sin(a) * f * 6) ** 2)) * (1 - u) })]]),
  // ポニーテール
  13: () => merge([[shell({ edge: line(-0.006), n: 21, g: 0.0011, sw: 0.4, th: (a, f, u) => 0.008 + 0.005 * Math.sin(PI * f) - 0.003 * f * (1 - u) })],
    [lock([[0, 0.062, -0.1], [0, 0.086, -0.142], [0, 0.06, -0.18], [0, -0.04, -0.19], [0, -0.14, -0.168], [0.006, -0.215, -0.176]], (f) => 0.012 + 0.024 * Math.sin(PI * Math.min(1, f * 0.95 + 0.04)) ** 0.8 * (1 - 0.35 * f) - 0.01 * f, { seg: 22, rad: 14, n: 5, g: 0.09, tw: 3 })], [new THREE.TorusGeometry(0.0155, 0.006, 6, 14), 0.25, at(0, 0.074, -0.118, 0.45)],
    ...[1, -1].map((s) => [lock([[s * 0.062, 0.045, 0.078], [s * 0.085, 0, 0.058], [s * 0.086, -0.07, 0.05]], (f) => 0.0075 * (1 - f * 0.75), { flat: 0.6 })])]),
  // ツインテール
  14: () => merge([[shell({ edge: (u, a) => mixT([[0, 0.024], [0.2, 0.03], [0.3, 0.0], [0.4, -0.05], [0.5, 0], [0.63, -0.045], [1, -0.08]], u) + (u < 0.24 ? jag(a, 17, 0.012) : 0), n: 19, g: 0.0012, th: (a, f, u) => 0.01 + 0.007 * Math.sin(PI * f) - 0.004 * Math.exp(-((Math.sin(a) * 12) ** 2)) * u })],
    ...[1, -1].flatMap((s) => [[lock([[s * 0.083, 0.062, -0.045], [s * 0.128, 0.076, -0.06], [s * 0.15, 0.02, -0.06], [s * 0.148, -0.09, -0.045], [s * 0.142, -0.2, -0.03], [s * 0.15, -0.26, -0.03]], (f) => 0.011 + 0.021 * Math.sin(PI * Math.min(1, f * 0.95 + 0.04)) ** 0.8 * (1 - 0.3 * f) - 0.0095 * f, { seg: 22, rad: 12, n: 4, g: 0.1, tw: 4 * s })], [new THREE.TorusGeometry(0.0145, 0.0065, 6, 14), 0.25, at(s * 0.1, 0.071, -0.052, 0, PI / 2, 0)]])]),
  // お団子
  15: () => merge([[shell({ edge: line(), n: 21, g: 0.0011, th: (a, f) => 0.008 + 0.004 * Math.sin(PI * f) })], [new THREE.TorusGeometry(0.026, 0.0075, 7, 18), 0.55, at(0, 0.124, -0.036, PI / 2 - 0.3)],
    ...[0, 1, 2, 3].map((i) => [new THREE.TorusGeometry(0.022, 0.017, 8, 18), i % 2 ? 0.95 : 0.75, at(0, 0.152, -0.044, i * 0.8, i * 0.75, 0.3)])]),
  // マッシュ
  16: () => shell({ R: 20, N: 72, drop: 0.7, n: 25, g: 0.0012, edge: (u, a) => mixT([[0, 0.022], [0.25, 0.018], [0.4, -0.004], [0.55, -0.012], [0.75, -0.05], [1, -0.066]], u) + jag(a, 27, 0.007), th: (a, f, u) => 0.013 + 0.017 * Math.sin(PI * Math.min(1, f * 0.82)) - 0.006 * sst(0.85, 1, f) - 0.004 * u * f }),
  // ツーブロック
  17: () => merge([[shell({ edge: line(), th: () => 0.0025, n: 40, g: 0.0003, c: [0.4, 0.5], inner: 0.004 })], [shell({ edge: (u, a) => mixT([[0, 0.052], [0.2, 0.05], [0.5, 0.044], [1, 0.02]], u) + jag(a, 15, 0.01), n: 13, g: 0.0022, sw: 3, th: (a, f, u) => 0.01 + 0.022 * Math.sin(PI * Math.min(1, f * 0.94)) * (1.15 - 0.5 * u) - 0.004 * f, inner: 0.012 })]]),
  // リーゼント
  18: () => { const L = [[shell({ edge: line(0.004), n: 19, g: 0.0014, th: (a, f, u) => 0.012 + 0.012 * Math.sin(PI * f) * sst(0.25, 0.5, u) - 0.003 * f })]]; for (let i = 0; i < 7; i++) { const x = (i - 3) * 0.0165, k = 1 - Math.abs(i - 3) * 0.055; L.push([lock([[x * 0.95, 0.055, 0.082], [x * 1.1, 0.08, 0.15 * k], [x * 1.15, 0.125, 0.178 * k], [x * 1.1, 0.16, 0.14 * k], [x, 0.158, 0.06], [x * 0.9, 0.125, -0.02], [x * 0.7, 0.07, -0.085]], (f) => 0.0225 * Math.sin(PI * Math.min(1, 0.22 + f * 0.75)) ** 0.7, { seg: 20, rad: 9, c: i % 2 ? [0.6, 0.95] : [0.72, 1] })]); } return merge(L); },
};
const under = (lo) => shell({ N: lo ? 14 : 48, R: lo ? 4 : 12, edge: line(), th: () => 0.005, n: lo ? 0 : 21, g: 0.0008, inner: 0.007 }); // 帽子の下に見える髪
export const HAIR_NAMES = ['ショート', 'ロング', 'ボウズ', 'キャップ', '七三分け', 'ツンツン', 'オールバック', 'モヒカン', 'アフロ', 'ドレッド', 'ボブ', 'ぱっつんロング', 'ウェーブロング', 'ポニーテール', 'ツインテール', 'お団子', 'マッシュ', 'ツーブロック', 'リーゼント'];
export const GLASS_NAMES = ['なし', 'メガネ', 'サングラス', '丸メガネ', 'ティアドロップ'];
// 帽子をかぶっても後ろに垂れる髪
export const LONG_HAIR = new Set([1, 9, 10, 11, 12, 13, 14]);

// ---- メガネ: 1 四角 2 サングラス 3 丸 4 ティアドロップ
const LENS = {
  1: (a) => { const c = Math.cos(a), s = Math.sin(a), p = 0.55; return [Math.sign(c) * Math.abs(c) ** p * 0.0255, Math.sign(s) * Math.abs(s) ** p * 0.0165]; },
  2: (a) => { const c = Math.cos(a), s = Math.sin(a), p = 0.62, y = Math.sign(s) * Math.abs(s) ** p * 0.0195; return [Math.sign(c) * Math.abs(c) ** p * (0.0265 + y * 0.18) + 0.001, y + c * 0.0022]; },
  3: (a) => [Math.cos(a) * 0.0215, Math.sin(a) * 0.0215],
  4: (a) => { const c = Math.cos(a), s = Math.sin(a), y = s * (s > 0 ? 0.015 : 0.024); return [c * (0.0255 + y * 0.22) + (s < 0 ? -s * 0.003 : 0), y]; },
};
const lensAt = (k, side, a, d = 0, e = 1) => { const [u, v] = LENS[k](a), w = u * e, r = 0.24; return [side * (0.0335 + w * Math.cos(r)), 0.012 + v * e, 0.1075 + d - w * Math.sin(r)]; };
function glassFrame(k, lo) {
  const r = { 1: 0.0021, 2: 0.0032, 3: 0.0014, 4: 0.0013 }[k], N = lo ? 10 : 30, L = [];
  for (const s of [1, -1]) {
    const cv = new THREE.CatmullRomCurve3(Array.from({ length: N }, (_, i) => V(...lensAt(k, s, i / N * TAU))), true); L.push([new THREE.TubeGeometry(cv, lo ? 10 : 40, r, lo ? 3 : 6, true)]);
    const o = lensAt(k, s, 0.35), y = o[1]; L.push([lock([[o[0], y, o[2]], [s * 0.074, y, 0.086], [s * 0.0945, y - 0.001, 0.04], [s * 0.099, y - 0.004, -0.012], [s * 0.096, y - 0.024, -0.03]], () => Math.max(0.0015, r * 0.85), { seg: lo ? 5 : 14, rad: lo ? 3 : 6, c: [1, 1] })]); // つる
    if (!lo) L.push([lock([[s * 0.0095, 0.008, 0.112], [s * 0.0105, 0.002, 0.106], [s * 0.012, -0.004, 0.102]], () => 0.0015, { seg: 4, rad: 5, c: [1, 1] })]); // 鼻あて
  }
  const b = lensAt(k, 1, k === 4 ? 2.6 : 2.85); L.push([lock([[-b[0], b[1], b[2]], [0, b[1] + 0.0035, b[2] + 0.002], [b[0], b[1], b[2]]], () => r * 0.95, { seg: 6, rad: 6, c: [1, 1] })]);
  if (k === 4) { const t = lensAt(4, 1, 1.9); L.push([lock([[-t[0], t[1], t[2]], [0, t[1] + 0.001, t[2] + 0.002], [t[0], t[1], t[2]]], () => r, { seg: 4, rad: 5, c: [1, 1] })]); }
  return merge(L);
}
function glassLens(k) { // 少しふくらんだレンズ
  const pos = [], col = [], idx = [], N = 28, dark = k === 2 || k === 4;
  for (const s of [1, -1]) { const o = pos.length / 3; for (const [e, d] of [[0, 0.0028], [0.6, 0.0019], [0.98, 0]]) for (let i = 0; i < N; i++) { const p = lensAt(k, s, i / N * TAU, d, e); pos.push(...p); const c = dark ? 1 - sst(-0.004, 0.028, p[1]) * 0.6 : 1; col.push(c, c, c); } for (let r = 0; r < 2; r++) for (let i = 0; i < N; i++) { const a = o + r * N + i, b = o + r * N + (i + 1) % N; s > 0 ? idx.push(a, a + N, b, b, a + N, b + N) : idx.push(a, b, a + N, b, b + N, a + N); } }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); G.setIndex(idx); G.computeVertexNormals(); return G;
}

// ---- 帽子など
const lathe = (pts, seg, ox = 1, oz = 1) => { const g = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg); g.scale(ox, 1, oz); g.computeVertexNormals(); return g; };
const knit = (lo) => { const N = lo ? 18 : 108, q = lo ? 0 : 1, e = (u) => mixT([[0, 0.034], [0.5, 0], [1, -0.022]], u); return merge([
  [shell({ N, R: lo ? 6 : 14, edge: e, n: q * 27, g: 0.0011, c: [0.72, 1], th: (a, f) => 0.02 + 0.004 * Math.exp(-((f * 2.4) ** 2)) })],
  [shell({ N, R: lo ? 2 : 6, top: (u) => e(u) + 0.04, edge: (u) => e(u) - 0.004, n: q * 27, g: 0.0016, c: [0.68, 0.96], inner: 0.02, th: (a, f) => 0.021 + 0.0075 * Math.sin(PI * f) ** 0.5 })]]); };
const hat = (lo) => { const S = lo ? 14 : 40, crown = lathe([[0.1035, 0], [0.104, 0.02], [0.101, 0.05], [0.094, 0.082], [0.084, 0.1], [0.07, 0.107], [0.045, 0.1], [0.0001, 0.093]].reverse(), S, 0.97, 1.09), p = crown.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = sst(0.04, 0.1, y) * sst(0.01, 0.08, z); p.setX(i, x * (1 - 0.3 * k)); p.setY(i, y - 0.018 * Math.exp(-((x / 0.022) ** 2)) * sst(0.08, 0.1, y)); } crown.computeVertexNormals(); // 前をつまんだ形
  const brim = lathe([[0.1, 0.003], [0.13, 0.0], [0.158, 0.002], [0.176, 0.01], [0.178, 0.007], [0.158, -0.003], [0.13, -0.005], [0.1, -0.003]].reverse(), S, 0.96, 1.08), b = brim.attributes.position;
  for (let i = 0; i < b.count; i++) { const x = b.getX(i), z = b.getZ(i), r = Math.hypot(x, z); b.setY(i, b.getY(i) + sst(0.11, 0.18, r) * (0.016 * (x / r) ** 2 - 0.012 * Math.max(0, z / r))); } brim.computeVertexNormals();
  return merge([[crown], [brim, 0.92], [lathe([[0.1055, 0.026], [0.107, 0.024], [0.1075, 0.003], [0.1045, 0]], S, 0.97, 1.09), 0.22]]).applyMatrix4(at(0, 0.052, -0.004, -0.06)); };
const helmet = (lo) => { const N = lo ? 16 : 56, e = (u) => mixT([[0, 0.05], [0.24, 0.045], [0.36, -0.03], [0.44, -0.098], [1, -0.1]], u), B = { drop: 0.75, N };
  const vis = []; const M = lo ? 6 : 24, pos = [], idx = []; for (let i = 0; i <= 5; i++) for (let j = 0; j <= M; j++) { const a = (j / M - 0.5) * 2.4, y = 0.062 - i / 5 * (0.11 - 0.045 * (a / 1.2) ** 2), k = Math.sqrt(1 - (y / 0.2) ** 2); pos.push(Math.sin(a) * (RX + 0.037) * k, y, Math.cos(a) * (RZ + 0.04) * k + 0.004); } for (let i = 0; i < 5; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); vis.push([g, 0.035]);
  return merge([[shell({ ...B, R: lo ? 6 : 18, edge: e, c: [1, 1], inner: 0.03, th: (a, f, u) => 0.034 + 0.004 * u })], [shell({ ...B, R: 3, top: (u) => e(u) + 0.007, edge: (u) => e(u) - 0.004, c: [0.1, 0.1], inner: 0.03, th: () => 0.0385 })], ...vis, ...[1, -1].map((s) => [new THREE.CylinderGeometry(0.013, 0.015, 0.009, lo ? 6 : 16), 0.12, at(s * 0.128, 0.022, 0.026, 0, 0, s * PI / 2)])]); };
const cap = (lo) => { const N = lo ? 16 : 60, e = (u) => mixT([[0, 0.043], [0.5, 0.03], [1, 0.012]], u), W = lo ? 6 : 20, D = lo ? 2 : 6, pos = [], idx = [];
  for (const t of [0, 1]) for (let i = 0; i <= D; i++) for (let j = 0; j <= W; j++) { const q = j / W * 2 - 1, a = q * 0.98, f = i / D, o = f * 0.078 * Math.sqrt(Math.max(0, 1 - Math.abs(q) ** 3)), x = Math.sin(a) * (RX + 0.012), z = Math.cos(a) * (RZ + 0.012) + o; pos.push(x * (1 + 0.03 * f), 0.047 - 10 * x * x * f * 0.35 - 0.02 * f * f - 1.2 * x * x - t * 0.003, z); }
  const n = (W + 1) * (D + 1); for (const t of [0, 1]) for (let i = 0; i < D; i++) for (let j = 0; j < W; j++) { const a = t * n + i * (W + 1) + j, b = a + W + 1; t ? idx.push(a, a + 1, b, a + 1, b + 1, b) : idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const top = shell({ N, R: lo ? 6 : 14, edge: e, c: [1, 1], inner: 0.012, th: (a, f, u) => 0.013 + 0.012 * Math.sin(PI * Math.min(1, f * 0.9)) * (1 - 0.4 * u) }), c = top.attributes.color; // 6 枚はぎの縫い目
  if (!lo) for (let i = 0; i < c.count; i++) if ((i % N) % 10 === 0) c.setXYZ(i, 0.6, 0.6, 0.6);
  return merge([[top], [g, 0.88], [shell({ N, R: 1, top: (u) => e(u) + 0.004, edge: (u) => e(u) - 0.001, c: [0.6, 0.6], inner: 0.008, th: () => 0.0145 })], [new THREE.SphereGeometry(0.007, 8, 5), 0.8, at(0, 0.134, 0, 0, 0, 0, 1, 0.6, 1)]]); };

// ---- 上着: 前をあけた身ごろ・えり・すそ（胸の骨から。w・s は使うときに掛ける）
function jacket(lo) {
  const S = lo ? 12 : 36, gap = 0.36, P = [[0.128, 0.028], [0.147, 0.0], [0.153, 0.012], [0.178, 0.07], [0.196, 0.17], [0.199, 0.26], [0.193, 0.33], [0.172, 0.385], [0.13, 0.415], [0.07, 0.436]];
  const body = new THREE.LatheGeometry(P.map(([x, y]) => new THREE.Vector2(x * 1.02 + 0.012 * (1 - y / 0.44), y)), S, gap, TAU - gap * 2); body.scale(1, 1, 0.64); body.computeVertexNormals();
  const L = [[body]];
  if (!lo) {
    for (const s of [1, -1]) {
      const pt = (x, y, o = 0.002) => [s * Math.sin(gap) * (x + o), y, Math.cos(gap) * x * 0.64 + o];
      L.push([lock([pt(0.162, 0.004), pt(0.189, 0.07), pt(0.204, 0.17), pt(0.203, 0.26), pt(0.196, 0.34)], () => 0.0042, { seg: 14, rad: 5, c: [0.35, 0.4] })]);           // 前立て
      L.push([lock([[s * 0.062, 0.3, 0.121], [s * 0.066, 0.36, 0.108], [s * 0.062, 0.415, 0.07], [s * 0.05, 0.45, 0.01], [0, 0.462, -0.045]], (f) => 0.006 + 0.012 * Math.sin(PI * Math.min(1, f * 0.8 + 0.1)), { seg: 16, rad: 8, flat: 0.45, c: [0.72, 0.95] })]); // えり
      L.push([lock([[s * 0.105, 0.1, 0.111], [s * 0.148, 0.085, 0.088]], () => 0.003, { seg: 3, rad: 5, c: [0.4, 0.45] })]);  // ポケット
    }
  }
  return merge(L);
}
// ---- リュック（胸の骨から。肩ひもつき）
function pack(lo) {
  const rb = (w, h, d, r) => { const g = new THREE.BoxGeometry(w, h, d, lo ? 2 : 6, lo ? 2 : 6, lo ? 2 : 6), p = g.attributes.position, v = V(), q = V(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); q.set(Math.max(-w / 2 + r, Math.min(w / 2 - r, v.x)), Math.max(-h / 2 + r, Math.min(h / 2 - r, v.y)), Math.max(-d / 2 + r, Math.min(d / 2 - r, v.z))); v.sub(q); if (v.lengthSq() > 1e-10) v.normalize().multiplyScalar(r); v.add(q); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; };
  const L = [[rb(0.27, 0.35, 0.13, 0.05), 1, at(0, 0.235, -0.178)], [rb(0.2, 0.15, 0.06, 0.026), 0.82, at(0, 0.155, -0.248)]];
  for (const s of [1, -1]) L.push([lock([[s * 0.085, 0.37, -0.125], [s * 0.095, 0.424, -0.05], [s * 0.1, 0.424, 0.03], [s * 0.105, 0.36, 0.106], [s * 0.115, 0.24, 0.12], [s * 0.15, 0.12, 0.085], [s * 0.16, 0.08, -0.02], [s * 0.115, 0.085, -0.13]], () => 0.0075, { seg: lo ? 8 : 26, rad: lo ? 4 : 8, flat: 2.3, c: [0.55, 0.65] })]);
  if (!lo) { for (const s of [1, -1]) L.push([rb(0.035, 0.13, 0.07, 0.015), 0.7, at(s * 0.142, 0.13, -0.18)]);
    L.push([lock([[-0.125, 0.25, -0.232], [-0.11, 0.35, -0.222], [0, 0.378, -0.215], [0.11, 0.35, -0.222], [0.125, 0.25, -0.232]], () => 0.0032, { seg: 20, rad: 5, c: [0.2, 0.25] })]);
    L.push([lock([[-0.085, 0.207, -0.278], [0, 0.212, -0.281], [0.085, 0.207, -0.278]], () => 0.003, { seg: 6, rad: 5, c: [0.2, 0.25] })]);
    L.push([lock([[-0.03, 0.405, -0.16], [-0.02, 0.432, -0.16], [0.02, 0.432, -0.16], [0.03, 0.405, -0.16]], () => 0.005, { seg: 10, rad: 6, c: [0.5, 0.6] })]); }
  return merge(L);
}

const mats = new Map();
const mat = (k) => { let m = mats.get(k); if (m) return m;
  const O = { hair: { roughness: 0.58, side: THREE.DoubleSide }, cloth: { roughness: 0.9, side: THREE.DoubleSide }, frame: { roughness: 0.28, metalness: 0.55 }, helm: { roughness: 0.16, metalness: 0.25, side: THREE.DoubleSide }, shade: { roughness: 0.06, metalness: 0.55 }, clear: { roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.26, depthWrite: false } }[k];
  mats.set(k, m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, ...O })); return m; };
const GEAR = { knit: [knit, 'cloth'], hat: [hat, 'cloth'], helmet: [helmet, 'helm'], cap: [cap, 'cloth'], jacket: [jacket, 'cloth'], pack: [pack, 'cloth'] };
// key: 'h4'… 髪型、'f1'… メガネのふち、'l1'… レンズ、GEAR の名前。戻り値: { geo, lo（遠くの人用。なければ null）, mat, shadow }
export function wearDef(key) {
  const n = +key.slice(1);
  if (key === 'under') return { geo: under(false), lo: under(true), mat: mat('hair'), shadow: false };
  if (key[0] === 'h' && HAIR[n]) return { geo: HAIR[n](), lo: n < 2 ? HAIR[n](true) : null, mat: mat('hair'), shadow: true };
  if (key[0] === 'f' && LENS[n]) return { geo: glassFrame(n), lo: glassFrame(n, true), mat: mat('frame'), shadow: false };
  if (key[0] === 'l' && LENS[n]) return { geo: glassLens(n), lo: null, mat: mat(n === 2 || n === 4 ? 'shade' : 'clear'), shadow: false };
  const G = GEAR[key]; return { geo: G[0](false), lo: G[0](true), mat: mat(G[1]), shadow: true };
}
