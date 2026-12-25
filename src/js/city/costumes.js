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
// ---- 鉄仮面。寸法は設定画から測った値（X = 顔の中心からの横、Y = 縦。頭のてっぺん 50・あご先 247 の目盛り）
const lut = (T) => (y) => { let i = 0; while (i < T.length - 2 && y > T[i + 1][0]) i++; const [a, b] = [T[i], T[i + 1]], u = Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0]))); return a[1] + (b[1] - a[1]) * u; };
const IK = 0.262 / 197, IY = (y) => 0.232 - (y - 50) * IK;
const iW = lut([[50, 0], [51, 13], [53, 22], [58, 35], [65, 47], [80, 61], [100, 71], [122, 74], [140, 73], [160, 68], [180, 61], [200, 52], [215, 45], [228, 33], [238, 23], [247, 17]]);
const iF = lut([[50, 0], [51, 0.02], [53, 0.035], [58, 0.053], [65, 0.068], [80, 0.086], [100, 0.1], [118, 0.106], [132, 0.103], [150, 0.102], [170, 0.101], [186, 0.1], [200, 0.104], [215, 0.11], [230, 0.114], [241, 0.112], [247, 0.106]]);
const iB = lut([[50, 0], [51, 0.022], [53, 0.038], [58, 0.058], [65, 0.076], [80, 0.097], [100, 0.112], [125, 0.117], [150, 0.11], [175, 0.09], [195, 0.05], [215, 0.015], [235, -0.03], [247, -0.05]]);
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const iBrow = lut([[0, 121], [8, 119], [18, 114.5], [30, 113], [42, 115.5], [52, 121], [62, 130]]); // まゆの線（X → Y）
// D: { ys, W, F, B: 高さごとの横幅・前・後ろ, X: 横 1 目盛りの m, Y: 目盛り→高さ, z: でこぼこ, q: 前面の平たさ }
function faceGeo(D) {
  const N = 120, pos = [], uv = [], idx = [], ys = D.ys, y0 = ys[0], y1 = ys[ys.length - 1];
  for (const y of ys) for (let j = 0; j <= N; j++) {
    const q = j / N * 2 - 1, a = Math.PI * (q * 0.52 + 0.48 * q * q * q), X = Math.abs(D.W(y) * Math.sin(a)), front = Math.abs(a) < Math.PI / 2, c = Math.abs(Math.cos(a));
    const z = front ? D.F(y) * c ** D.q(y) + D.z(X, y) * sst(0, 0.25, c) : -D.B(y) * c ** 0.9;
    pos.push(D.W(y) * Math.sin(a) * D.X, D.Y(y), z); uv.push(Math.min(0.998, Math.max(0.002, a / Math.PI + 0.5)), 1 - (y - y0) / (y1 - y0));
  }
  for (let i = 0; i < ys.length - 1; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const L = (ys.length - 1) * (N + 1), k = pos.length / 3; pos.push(0, D.Y(y1), D.F(y1) * 0.6); uv.push(0.002, 0.5); for (let j = 0; j < N; j++) idx.push(L + j, k, L + j + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const IRON = {
  ys: [50, 51, 53, 57, 62, 68, 75, 83, 92, 101, 109, ...Array.from({ length: 61 }, (_, i) => 112 + i * 2.2), 247], W: iW, F: iF, B: iB, X: IK, Y: IY, q: (y) => 0.95 - 0.25 * sst(130, 180, y),
  z: (X, y) => {
    let z = 0;
    {
      const br = iBrow(X), side = 1 - sst(50, 63, X);
      z -= 0.0135 * sst(br - 1, br + 3, y) * (1 - sst(136, 143, y)) * sst(7, 13, X) * side;            // 目のくぼみ
      z += 0.004 * sst(br - 16, br - 1, y) * (1 - sst(br - 1, br + 2, y)) * side;                         // まゆの張り出し
      z += (0.004 + 0.016 * sst(124, 155, y)) * sst(120, 126, y) * (1 - sst(155.5, 158.5, y)) * (1 - sst(4, 16, X)); // 鼻すじ
      z -= 0.014 * sst(155.5, 158.5, y) * (1 - sst(169, 174, y)) * (1 - sst(12, 15, X));                  // 鼻の穴
      z += 0.0045 * sst(141, 146, y) * (1 - sst(184, 188, y)) * sst(15, 18, X) * (1 - sst(39, 44, X));     // ほおの板
      z += 0.004 * sst(190, 198, y) * (1 - sst(222, 228, y)) * (1 - sst(3, 24, X)) + 0.005 * sst(219 + X, 222 + X, y) * (1 - sst(13, 17, X)); // 口の峰・あご
    }
    return z;
  },
};
// 顔の線・目・額の紋。左右対称に、測った座標で描く
function faceTex(W, y0, H, base, paint) {
  const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  const P = (X, Y, m) => { const a = Math.asin(Math.max(-1, Math.min(1, m * X / Math.max(1, W(Y))))); return [(a / Math.PI + 0.5) * S, (Y - y0) / H * S]; };
  const run = (pts, m, curve) => { // 点を細かく刻んで写す（curve: なめらかに）
    const o = []; const cr = curve && new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0))), n = (pts.length - 1) * 10;
    for (let i = 0; i <= n; i++) { if (cr) { const v = cr.getPoint(i / n); o.push(P(v.x, v.y, m)); } else { const f = i / 10, k = Math.min(pts.length - 2, f | 0), u = f - k; o.push(P(pts[k][0] + (pts[k + 1][0] - pts[k][0]) * u, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * u, m)); } }
    return o;
  };
  const draw = (pts, { w = 1.5, fill, c = '#14141a', curve, close } = {}) => { for (const m of [1, -1]) { g.beginPath(); run(close ? [...pts, pts[0]] : pts, m, curve).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (fill) { g.closePath(); g.fillStyle = fill; g.fill(); } if (w) { g.strokeStyle = c; g.lineWidth = w * 945 / H; g.lineCap = g.lineJoin = 'round'; g.stroke(); } } };
  paint(draw);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const maskTex = () => faceTex(iW, 50, 197, '#bdc2cf', (draw) => {
  const brow = [[0, 121], [8, 119], [18, 114.5], [30, 113], [42, 115.5], [52, 121], [62, 130]];
  draw([...brow, [54, 133], [44, 137.5], [30, 139], [18, 135], [9, 128.5], [0, 128]], { fill: '#8f97a3', w: 0 });             // 目の上の影
  draw([[11, 129], [19, 123.5], [30, 121.5], [41, 123.5], [51, 130], [42, 136], [31, 138], [20, 135.5], [11, 129]], { fill: '#17507f', w: 1.9, curve: true }); // 目
  draw([[14, 128.5], [22, 124.5], [31, 123], [41, 125], [48, 129.6], [40, 128.6], [30, 127.6], [21, 128]], { fill: '#0f3558', w: 0 });
  draw(brow, { w: 1.9, curve: true }); draw([[62, 130], [51, 130.5]], { w: 1.6 }); draw([[0, 121], [2.5, 127.5], [11, 129]], { w: 1.5 });
  draw([[0, 128], [0, 152]], { w: 1.3 }); draw([[10, 130], [13, 143], [16.5, 160], [14, 159]], { w: 1.6 });                       // 鼻
  draw([[0, 170], [14, 170], [16.5, 186], [0, 186]], { fill: '#b4bac5', w: 0 });
  draw([[0, 153], [14, 159], [14.5, 171], [0, 171]], { fill: '#08080b', w: 1.2 });
  draw([[14.5, 171], [16, 186]], { w: 1.4 }); draw([[9.5, 175], [4.5, 175], [4.5, 186]], { w: 1.5 });
  draw([[45, 147.5], [42, 149], [40, 166], [37, 184]], { w: 1.4 }); draw([[14, 186], [28, 186.5], [36, 190.5], [47, 178], [58, 172.5], [68, 168]], { w: 1.8 }); // ほお
  draw([[17, 190], [33, 194.5], [35, 206], [29, 215], [23, 211]], { w: 1.5 }); draw([[29, 215], [21, 224]], { w: 1.6 }); draw([[36, 190.5], [40, 205], [30, 216]], { w: 0.8, c: '#70757f' });
  draw([[0, 199], [9, 203.5], [23, 211.5]], { w: 1.7 }); draw([[0, 207], [6, 209], [17, 218]], { w: 2.3 }); draw([[0, 213.5], [6, 215], [16, 223]], { w: 2.1 }); // 口の山形の溝
  draw([[0, 219.5], [6, 222.5], [15.5, 234], [13, 241]], { w: 1.9 }); draw([[0, 241.5], [13, 241.5]], { w: 1.7 });
  draw([[0, 80], [5, 81.5], [8, 86], [5, 91], [4.2, 107]], { w: 1.4 }); draw([[0, 83], [4, 84], [5.5, 87], [3, 91], [1.2, 101], [0, 101]], { fill: '#0c0c10', w: 0.5 }); // 額の紋
  draw([[17, 89], [20.5, 92], [19, 96.5], [14, 99], [8.5, 108], [6.6, 107], [9, 97], [12.5, 90.5]], { fill: '#0c0c10', w: 0.8 });
});
// ---- 悪魔博士（宇宙忍者ゴームズ）。画像の目盛り: 目 225・口 450・あご先 640、顔の半分の幅 190
const aW = lut([[-40, 0], [-36, 25], [-20, 58], [10, 86], [75, 128], [130, 158], [180, 182], [230, 191], [320, 190], [420, 176], [500, 162], [560, 137], [610, 104], [640, 70]]);
const aF = lut([[-40, 0.01], [-20, 0.04], [10, 0.062], [75, 0.084], [170, 0.096], [320, 0.099], [450, 0.1], [560, 0.1], [640, 0.094]]);
const box2 = (X, y, x0, x1, y0, y1, e = 5) => sst(x0 - e, x0 + e, X) * (1 - sst(x1 - e, x1 + e, X)) * sst(y0 - e, y0 + e, y) * (1 - sst(y1 - e, y1 + e, y));
const AKU = {
  ys: Array.from({ length: 86 }, (_, i) => -40 + i * 8), W: aW, F: aF, B: () => 0.05, X: 0.00042, Y: (y) => 0.232 - y * 0.0004, q: () => 0.6,
  z: (X, y) => 0.012 * box2(X, y, 24, 168, 176, 276) - 0.016 * box2(X, y, 48, 146, 194, 257)                    // 四角い目の枠
    + (y > 236 && y < 352 ? 0.034 * ((y - 236) / 104) * Math.max(0, 1 - X / (6 + 46 * (y - 236) / 104)) * (1 - sst(342, 352, y)) : 0) // 三角の鼻
    - 0.012 * box2(X, y, -20, 90, 428, 474) + 0.004 * box2(X, y, -20, 98, 415, 428)          // 口
    - 0.004 * sst(128, 136, X) * sst(355, 380, y),
};
// 動くあご（下くちびるとあご先の板）と、開いた口の中。顔の表面にそわせて少し前に出す
function akuPatch(w, y0, y1, off, lip) {
  const pos = [], uv = [], idx = [], N = 26, R = 24;
  for (let i = 0; i <= R; i++) for (let j = 0; j <= N; j++) {
    const y = y0 + (y1 - y0) * Math.min(1, Math.max(0, (i - 1) / (R - 2))), q = Math.max(-1, Math.min(1, (j - 1) / (N - 2) * 2 - 1)), X = q * Math.min(w, aW(y) * 0.94), rim = i === 0 || i === R || j === 0 || j === N;
    pos.push(X * AKU.X, AKU.Y(y), aF(y) * Math.sqrt(1 - (X / aW(y)) ** 2) ** 0.6 + off + lip * (1 - sst(502, 510, y)) - (rim && lip ? 0.012 + lip * (1 - sst(502, 510, y)) : 0)); uv.push(Math.asin(X / aW(y)) / Math.PI + 0.5, 1 - (y + 40) / 680);
  }
  for (let i = 0; i < R; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// 口の開き m（0 = 閉じる〜1 = 全開、なし = 画像どおり）→ あごを上下させる量
export const jawY = (m) => (m === undefined ? 0 : (45 - 105 * m) * 0.0004);
export const AKU_TOP = 0.232 - 424 * 0.0004, holeK = (m) => 0.66 - jawY(m) / 0.04; // 口の中: 上のふちを止めて、あごの所まで伸ばす
const akuTex = () => faceTex(aW, -40, 680, '#7f919a', (draw) => {
  const L = 4.2;
  draw([[0, 75], [35, 72], [72, 55], [95, 40]], { w: L }); draw([[0, 75], [0, 240]], { w: L }); draw([[0, 352], [0, 420]], { w: L }); draw([[0, 510], [0, 640]], { w: L });
  for (const [x, y] of [[34, 93], [68, 88], [102, 78]]) draw(Array.from({ length: 9 }, (_, i) => [x + Math.cos(i * Math.PI / 4) * 6, y + Math.sin(i * Math.PI / 4) * 6]), { w: 3, fill: '#75868e' });
  draw([[22, 174], [170, 174], [170, 278], [22, 278]], { w: L, fill: '#90a0a8', close: true }); draw([[34, 184], [158, 184], [158, 268], [34, 268]], { w: 2.4, close: true });
  draw([[46, 192], [148, 192], [148, 259], [46, 259]], { w: L, fill: '#f0c39a', close: true }); draw(Array.from({ length: 17 }, (_, i) => [98 + Math.cos(i * Math.PI / 8) * 21, 222 + Math.sin(i * Math.PI / 8) * 21]), { w: 1, fill: '#060606' });
  draw([[22, 174], [34, 184]], { w: 2.4 }); draw([[170, 278], [158, 268]], { w: 2.4 }); draw([[22, 278], [34, 268]], { w: 2.4 }); draw([[170, 174], [158, 184]], { w: 2.4 });
  draw([[0, 238], [52, 350], [0, 350]], { w: L, fill: '#8a9ba3' }); draw([[0, 238], [0, 332]], { w: 3 }); draw([[0, 334], [50, 350]], { w: 3 });
  draw([[0, 420], [94, 424], [94, 474], [0, 474]], { w: L, fill: '#060608' }); draw([[0, 474], [98, 474], [100, 490], [96, 508], [0, 508]], { w: L, fill: '#8d9ea6' });
  draw([[94, 424], [94, 474]], { w: L }); draw([[95, 508], [94, 550], [106, 585]], { w: L });
  draw([[190, 316], [140, 363], [132, 440], [122, 545]], { w: L });
});
// 悪魔博士のずきん（顔のまわりに開いて、上はとがる）
const hW = lut([[-0.1, 0.165], [-0.03, 0.128], [0.05, 0.119], [0.1, 0.115], [0.17, 0.101], [0.225, 0.075], [0.262, 0.046], [0.285, 0.016], [0.29, 0]]), hB = lut([[-0.1, 0.14], [0, 0.118], [0.1, 0.125], [0.2, 0.108], [0.25, 0.082], [0.285, 0.035], [0.29, 0.02]]);
const hF = lut([[-0.1, 0.125], [-0.03, 0.104], [0.05, 0.088], [0.15, 0.084], [0.22, 0.078], [0.262, 0.05], [0.285, 0.01], [0.29, -0.01]]), hO = lut([[-0.1, 0], [-0.045, 0], [-0.028, 0.036], [0.0, 0.062], [0.04, 0.075], [0.1, 0.079], [0.15, 0.074], [0.19, 0.056], [0.225, 0.034], [0.243, 0], [0.29, 0]]);
function hoodGeo() {
  const pos = [], idx = [], N = 48, R = 44;
  for (let i = 0; i <= R; i++) for (let j = 0; j <= N; j++) {
    const y = -0.1 + 0.39 * i / R, q = j / N * 2 - 1, m = Math.sign(q) || 1, b = Math.min(1, Math.abs(q) / 0.72), e = sst(0.66, 1, Math.abs(q)), g = b * 1.95, w = 0.004 * Math.sin(Math.abs(q) * 14 + y * 18) * (1 - sst(0.2, 0.27, y));
    const x = Math.sin(g) * (hW(y) + w), z = Math.cos(g) * -(Math.cos(g) > 0 ? hB(y) + w : hF(y) * 1.3), k = Math.sin(e * Math.PI / 2);
    pos.push(m * (x + (hO(y) - x) * k), y, z + (hF(y) + 0.012 * Math.sin(e * Math.PI) - z) * e);
  }
  for (let i = 0; i < R; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const tipGeo = () => loft([[0.235, -0.03, 0.05, 0.05], [0.285, -0.055, 0.033, 0.04], [0.292, -0.11, 0.02, 0.03], [0.262, -0.15, 0.008, 0.013]], 14); // 後ろに折れた先
// ---- シャア。設定画の目盛り: 兜の上 50・目 118・あご先 167・体の中心から横へ X（1 目盛り = 0.0021m、体は 0.0019m）
const CK = 0.0021, cYh = (y) => 0.225 - (y - 50) * CK;
// 頬はマスクの幅の 85%、マスクの下のふちは 138、あご先は 176（正面の絵 3 枚の比率）
const chW = lut([[92, 34], [104, 37.5], [118, 38.5], [135, 38], [138.5, 33.2], [146, 32], [153, 29.3], [159, 25.5], [165, 20], [170, 14.5], [174, 9.5], [176, 6]]);
const cutY = lut([[0, 121], [4, 124], [10, 130], [17, 135.6], [24, 137.3], [40, 138.2]]);                       // マスクの下のふち
const CHAR = {
  ys: Array.from({ length: 85 }, (_, i) => 92 + i), W: chW, F: lut([[92, 0.095], [118, 0.1], [138, 0.096], [150, 0.095], [162, 0.095], [170, 0.092], [176, 0.085]]), B: () => 0.05, X: CK, Y: cYh, q: (y) => 0.72 - 0.1 * sst(140, 165, y),
  z: (X, y) => { const k = sst(-1.2, 1.2, y - cutY(X)); return 0.006 * (1 - k) + 0.017 * k * sst(122, 141, y) * (1 - sst(141.5, 145, y)) * Math.max(0, 1 - X / 6.5) + 0.003 * G(y, 153, 3.5) * G(X, 0, 8) + 0.003 * G(y, 169, 5) * G(X, 0, 9) - 0.004 * box2(X, y, 12, 24, 114.5, 121, 2); },
};
const charTex = () => faceTex(chW, 92, 84, '#e59c74', (draw) => {
  const cut = [[39, 138.2], [24, 137.3], [17, 135.6], [10, 130], [4, 124], [0, 121.3]];
  draw([[0, 90], [39, 90], ...cut], { fill: '#a3a6ba', w: 0 }); draw(cut, { w: 1.2 });
  draw([[7.5, 116.5], [17, 112.8], [28.5, 118.2], [18, 123]], { fill: '#fbffff', w: 1.3, close: true });
  draw([[0, 126], [2.5, 134], [5.2, 141], [0, 143.5]], { fill: '#c9805f', w: 0 }); draw([[0.4, 127], [0.4, 138]], { w: 0.5 }); draw([[1.5, 144], [3.4, 143.2]], { w: 0.8 });
  draw([[0, 152.4], [5, 152.2], [9, 151.4]], { w: 0.8 }); draw([[0, 158], [2.6, 158]], { w: 0.7, c: '#a8664c' });
});
const hrX = lut([[50, 0], [50.6, 9], [52.5, 17], [57, 25], [66, 32.5], [80, 39], [100, 44], [120, 47], [130, 50], [138, 58.5], [145, 68], [152, 79], [187, 82]]), hrB = lut([[50, 0], [50.6, 10], [52.5, 19], [57, 28], [66, 37], [80, 45], [100, 51], [125, 54], [150, 60], [187, 76]]);
const hzF = (y) => hrX(Math.min(y, 125)) * 1.19;
const hEdge = lut([[0, 111.5], [0.28, 108.5], [0.5, 106.5], [0.75, 109], [1.0, 119], [1.25, 133], [1.5, 148], [1.62, 153], [2.1, 171], [2.7, 184], [3.15, 187]]); // 角度（0 = 正面）→ ふちの高さ
function helmGeo() {
  const pos = [], idx = [], N = 96, R = 40;
  for (let i = 0; i <= R; i++) for (let j = 0; j <= N; j++) {
    const q = j / N * 2 - 1, a = Math.abs(q) * Math.PI, y = 50 + (hEdge(a) - 50) * (i / R) ** 1.6, c = Math.cos(a), out = i === R ? 1.015 : 1;
    pos.push(Math.sign(q) * Math.sin(a) * hrX(y) * out * CK, cYh(y), (c > 0 ? c * hzF(y) : c * hrB(y)) * out * CK);
  }
  for (let i = 0; i < R; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// 額の V 字の飾りと 2 本の角（外側と内側の線のあいだに板を張る）
function hornGeo() {
  const mk = (T) => new THREE.CatmullRomCurve3(T.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal'), O = mk([[0, 107], [15, 92.5], [30, 76], [31.5, 66], [26.5, 48], [14.5, 27.5]]), I = mk([[0, 87], [7, 78], [22.5, 69], [22.5, 60], [19.5, 46], [14, 27.5]]);
  const pos = [], idx = [], n = 36, zs = (x, y) => { const Y = Math.max(y, 74), x0 = Math.min(x, 28), X = x0 + (28 - x0) * (1 - sst(70, 88, y)); return hzF(Y) * Math.sqrt(Math.max(0.05, 1 - (X / hrX(Y)) ** 2)) - Math.max(0, 74 - y) * 0.53; }; // 角は額からまっすぐ、斜め後ろ上へ
  for (const m of [1, -1]) {
    const b0 = pos.length / 3;
    for (let i = 0; i <= n; i++) { const o = O.getPoint(i / n), q = I.getPoint(i / n), mx = (o.x + q.x) / 2, my = (o.y + q.y) / 2; for (const [p, d] of [[o, 1.5], [{ x: mx, y: my }, 6.5], [q, 1.5], [{ x: mx, y: my }, -5]]) pos.push(m * p.x * CK, cYh(p.y), (zs(p.x, p.y) + d * (1 - 0.6 * (i / n) ** 3)) * CK); }
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = b0 + i * 4 + k, b = b0 + i * 4 + (k + 1) % 4; if (m > 0) idx.push(a, b, a + 4, b, b + 4, a + 4); else idx.push(a, a + 4, b, b, a + 4, b + 4); }
  }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g = g.toNonIndexed(); g.computeVertexNormals(); return g;
}
const ridgeGeo = () => { const f = [74, 66, 58, 53].map((y) => [(hzF(y) + 2.5) * CK, cYh(y - 1)]), b = [53, 58, 66].map((y) => [-(hrB(y) + 1.5) * CK, cYh(y - 1)]); return plate([...f, [0, cYh(47.8)], ...b, [-0.04, 0.165], [0.04, 0.165]], 0.011, true); };
// 額のまん中の、縦に長いひし形
function kiteGeo() {
  const P = [[0, 59], [10, 87], [0, 104], [-10, 87]], z = (y, d) => (hzF(y) + d) * CK, c = [0, cYh(86), z(86, 13)], pos = [];
  for (let i = 0; i < 4; i++) { const A = P[i], B = P[(i + 1) % 4], a = [A[0] * CK, cYh(A[1]), z(A[1], A[0] ? 6 : 5)], b = [B[0] * CK, cYh(B[1]), z(B[1], B[0] ? 6 : 5)], a2 = [a[0], a[1], a[2] - 0.03], b2 = [b[0], b[1], b[2] - 0.03]; pos.push(...a, ...c, ...b, ...a, ...b, ...a2, ...b, ...b2, ...a2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}
// 前の上がとがった長いブーツ
const bootGeo = () => noCol(clothGeo(40, 10, (u, v) => { const a = u * Math.PI * 2, c = Math.max(0, Math.sin(a)), r = 0.079 - 0.024 * v; return [Math.cos(a) * r, (-0.035 + 0.075 * c * c) * (1 - v) - 0.43 * v, Math.sin(a) * (r + 0.004), 0]; }));
// 胸に下がるマントの前: 2 つのとがった先と金の紋章
const hem = lut([[0, 243], [6, 252], [13, 285], [19, 318], [24, 331], [30, 328], [42, 305], [54, 268], [62, 236], [66, 228]]);
function chestGeo() {
  const pos = [], uv = [], idx = [], N = 88, R = 24;
  for (let i = 0; i <= R; i++) for (let j = 0; j <= N; j++) { const X = (j / N * 2 - 1) * 66, ax = Math.abs(X), Y = 186 + (hem(ax) - 186) * i / R, x = X * 0.0022, y = 0.462 - (Y - 200) * 0.0021; pos.push(x, y, (y > 0.37 ? 0.16 - (y - 0.37) * 0.4 : 0.157 - (0.37 - y) * 0.1) - x * x * 1.1); uv.push(Math.asin(X / 70) / Math.PI + 0.5, 1 - (Y - 186) / 150); }
  for (let i = 0; i < R; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const chestTex = () => faceTex(() => 70, 186, 150, '#0b0b0e', (draw) => {
  draw([[0, 224], [3, 214], [18, 245], [21, 263], [27, 268], [30, 290], [32, 308], [38, 294], [45, 264], [47, 249], [30, 248], [21, 235], [52, 234], [59, 217], [27, 214], [26, 222], [16, 221], [8, 213], [13, 205], [0, 205]], { fill: '#e0a321', w: 0 });
  for (const l of [[[33, 220.5], [58, 222.5]], [[33, 227.5], [56, 229]], [[25.5, 254], [28, 270]], [[36, 258], [33.5, 284]]]) draw(l, { w: 2, c: '#0b0b0e' });
});
function colTex() { // えり: 金の地に赤、金の羽
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = '#e0a321'; g.fillRect(0, 0, 1024, 128);
  for (const m of [1, -1]) { const X = (x) => ((m * x) % 1024 + 1024) % 1024, R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(m > 0 ? X(x) : X(x) - w, y, w, h); }, red = '#c42a24', gd = '#e0a321';
    R(24, 16, 170, 92, red); R(52, 34, 16, 50, gd); for (const y of [34, 50, 66]) R(66, y, 74 - (y - 34) * 0.5, 9, gd); R(24, 78, 130, 9, gd); R(166, 30, 12, 60, gd); R(0, 0, 3, 128, '#6a4a10'); R(236, 0, 260, 128, red); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
// 肩の金のふさ
const fringGeo = () => noCol(clothGeo(60, 4, (u, v) => { const a = (u - 0.5) * 2.9, p = Math.sin(u * 60); return [Math.cos(a) * (0.062 + 0.04 * v), -0.085 * v * v - 0.012 * v + 0.006 * p * v, Math.sin(a) * (0.068 + 0.04 * v) + 0.004 * p * v, 0]; }));
const buckGeo = () => plate([[-0.074, 0.036], [-0.005, 0.042], [0.005, 0.042], [0.074, 0.036], [0.074, -0.02], [0, -0.046], [-0.074, -0.02]], 0.02);
// かぶとの後ろのすそ（しころ）: 前は開いて、下ほど外へ反る
function guardGeo() {
  const g = new THREE.BufferGeometry(), pos = [], idx = [], N = 40, R = 8;
  for (let i = 0; i <= R; i++) for (let j = 0; j <= N; j++) {
    const v = i / R, a = (j / N * 2 - 1), ang = Math.PI + a * (1.68 + 0.16 * v), k = v * v, sd = Math.abs(a) ** 6;
    pos.push(Math.sin(ang) * (0.094 + 0.036 * k), IY(158) - v * (0.092 + 0.012 * sd), Math.cos(ang) * (0.108 + 0.034 * k) + 0.002);
  }
  for (let i = 0; i < R; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// 頂点に色を付けた布（明るいひだと暗いひだ）。f(u, v) → [x, y, z, 明るさ 0..1]
const LAV = new THREE.Color(0x7c5ea2), PUR = new THREE.Color(0x3a2862), DPU = new THREE.Color(0x2a1d47);
function clothGeo(nu, nv, f) {
  const g = new THREE.BufferGeometry(), pos = [], col = [], idx = [], c = new THREE.Color();
  for (let i = 0; i <= nv; i++) for (let j = 0; j <= nu; j++) { const [x, y, z, l] = f(j / nu, i / nv); pos.push(x, y, z); if (l >= 0) c.copy(PUR).lerp(LAV, Math.min(1, l)); else c.copy(PUR).lerp(DPU, Math.min(1, -l)); col.push(c.r, c.g, c.b); }
  for (let i = 0; i < nv; i++) for (let j = 0; j < nu; j++) { const a = i * (nu + 1) + j, b = a + nu + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// 首に巻いて肩と胸へ垂れる布
const cX = lut([[0, 0.082], [0.22, 0.092], [0.4, 0.135], [0.62, 0.2], [1, 0.222]]), cZf = lut([[0, 0.08], [0.22, 0.092], [0.5, 0.125], [1, 0.15]]), cZb = lut([[0, 0.08], [0.22, 0.09], [0.6, 0.118], [1, 0.13]]);
const cYf = lut([[0, 0.5], [0.25, 0.435], [1, 0.245]]), cYs = lut([[0, 0.505], [0.25, 0.455], [0.6, 0.435], [1, 0.375]]), cYb = lut([[0, 0.51], [0.3, 0.44], [1, 0.33]]);
const cowlGeo = () => clothGeo(96, 64, (u, v) => {
  const a = u * Math.PI * 2 - Math.PI, c = Math.cos(a), s = Math.sin(a), k = c * c, y = cYs(v) * (1 - k) + (c > 0 ? cYf(v) : cYb(v)) * k;
  const w = Math.sin(v * 25 + Math.sin(a * 2.0 + 0.6) * 1.5), d = 0.007 * w * sst(0.1, 0.35, v);
  return [s * (cX(v) + d), y + d * 0.4, c * ((c > 0 ? cZf(v) : cZb(v)) + d), sst(0.05, 0.4, w) * sst(0.08, 0.2, v) * 0.95];
});
// 肩のひだ（上腕につく短いすそ）
const frillGeo = () => clothGeo(96, 8, (u, v) => { const a = u * Math.PI * 2, p = Math.sin(a * 13), r = 0.03 + 0.105 * v ** 0.6 + 0.013 * p * v; return [Math.cos(a) * r, 0.075 - 0.07 * v - 0.12 * v * v + 0.01 * p * v, Math.sin(a) * r, p * (0.35 + 0.5 * v)]; });
// 背中に垂れる布: 肩幅から腰へ細くなる / 首から垂れる細い布
const backGeo = () => clothGeo(40, 14, (u, v) => { const x = u * 2 - 1, p = Math.sin(x * 9 + v * 2 * Math.sign(x)); return [x * (0.2 - 0.09 * v), -v * (0.56 - 0.1 * x * x), -0.128 + 0.05 * x * x + 0.01 * p * v, p * 0.7]; });
const stoleGeo = () => clothGeo(20, 12, (u, v) => { const x = u * 2 - 1, p = Math.sin(x * 5 + 0.8); return [x * (0.085 + 0.02 * v) + 0.02 * v, -v * 0.6, -0.088 - 0.05 * sst(0, 0.22, v) + 0.01 * p * (0.3 + v), x < 0 ? -0.95 : -0.15 + 0.2 * p]; });
// 悪魔博士: 肩をおおうマントの上の部分 / すそのひだ
const noCol = (g) => { g.deleteAttribute('color'); return g; };
const mX = lut([[0, 0.085], [0.25, 0.13], [0.55, 0.23], [0.75, 0.285], [1, 0.295]]), mYs = lut([[0, 0.5], [0.25, 0.51], [0.55, 0.512], [0.75, 0.47], [1, 0.375]]), mYf = lut([[0, 0.49], [0.3, 0.45], [1, 0.37]]);
const mantleGeo = () => noCol(clothGeo(80, 16, (u, v) => { const a = u * Math.PI * 2 - Math.PI, c = Math.cos(a), s = Math.sin(a), f = Math.sin(a * 11) * 0.006 * v, k = c * c; return [s * (mX(v) + f), mYs(v) * (1 - k) + mYf(v) * k, c * (0.09 + (c > 0 ? 0.05 : 0.065) * v + 0.03 * s * s * c * c + f), 0]; }));
// 偽偽マフティーのカボチャ。高さ t（0 = てっぺん, 1 = 底）ごとの幅。画像の比率: 目 0.39〜0.54・鼻 0.54〜0.66・口 0.78〜0.97
const PKW = 0.122, PKH = 0.28, pkR = (t) => Math.sqrt(Math.max(0, 1 - Math.abs(2 * t - 1) ** (t < 0.5 ? 2 : 3.7)));
const gpumpGeo = () => {
  const pts = []; for (let i = 0; i <= 40; i++) { const t = 1 - i / 40; pts.push(new THREE.Vector2(PKW * pkR(t), 0.236 - PKH * t)); }
  const g = new THREE.LatheGeometry(pts, 72, -Math.PI, Math.PI * 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), k = 1 + 0.022 * (Math.abs(Math.cos(Math.atan2(x, z) * 7)) ** 0.6 - 0.8); p.setX(i, x * k); p.setZ(i, z * k * 1.03); }
  return g;
};
const gpumpTex = () => {
  const W = 2048, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#e79a58'); bg.addColorStop(0.3, '#e8893c'); bg.addColorStop(0.7, '#d9701f'); bg.addColorStop(1, '#a8501a'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 14; i++) { const x = (i + 0.5) / 14 * W, w = W / 60, l = g.createLinearGradient(x - w, 0, x + w, 0); l.addColorStop(0, 'rgba(130,55,10,0)'); l.addColorStop(0.5, 'rgba(130,55,10,.34)'); l.addColorStop(1, 'rgba(130,55,10,0)'); g.fillStyle = l; g.fillRect(x - w, 0, w * 2, H); }
  // 正面から見た形（X: -1〜1, t）を、円筒に巻いた絵の位置へ
  const at = (X, t) => [(Math.asin(Math.max(-0.99, Math.min(0.99, X / Math.max(0.05, pkR(t))))) / (Math.PI * 2) + 0.5) * W, t * H];
  const path = (P) => { g.beginPath(); P.forEach(([X, t], i) => { const [X2, t2] = P[(i + 1) % P.length]; for (let k = 0; k < 10; k++) { const q = at(X + (X2 - X) * k / 10, t + (t2 - t) * k / 10); if (i || k) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); } }); g.closePath(); };
  g.lineJoin = 'round';
  const hole = (P) => { path(P); g.lineWidth = 16; g.strokeStyle = '#b4581a'; g.stroke(); g.fillStyle = '#3a1405'; g.fill(); };
  for (const m of [1, -1]) hole([[m * 0.5, 0.378], [m * 0.17, 0.396], [m * 0.33, 0.535]]); // 目: 下向きの三角
  hole([[0, 0.555], [0.085, 0.65], [-0.085, 0.65]]); // 鼻
  const N = 16, up = [], lo = [];
  for (let i = 0; i <= N; i++) { const X = -0.66 + 1.32 * i / N, k = (X / 0.66) ** 2; up.push([X, 0.842 - 0.052 * k]); lo.push([X, 0.955 - 0.163 * k]); }
  hole([...up, ...lo.slice().reverse()]);
  // 下の歯: 淡い色のギザギザ（真ん中は切れこみ）
  const T = [[-0.63, 0.796], [-0.56, 0.8], [-0.5, 0.832], [-0.42, 0.818], [-0.34, 0.852], [-0.25, 0.842], [-0.15, 0.872], [-0.07, 0.868], [0, 0.93], [0.07, 0.868], [0.15, 0.872], [0.25, 0.842], [0.34, 0.852], [0.42, 0.818], [0.5, 0.832], [0.56, 0.8], [0.63, 0.796]];
  path([...T, ...lo.slice(1, -1).reverse().map(([X, t]) => [X, t - 0.004])]); g.fillStyle = '#e6dcae'; g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = THREE.RepeatWrapping; return t;
};
const coattGeo = () => noCol(clothGeo(48, 14, (u, v) => { const a = u * Math.PI * 2, k = 0.72 + 0.28 * v; return [Math.cos(a) * 0.225 * k, 0.07 - 0.34 * v, Math.sin(a) * 0.17 * k, 0]; })); // シャアの上着のすそ
const kiltGeo = () => noCol(clothGeo(72, 14, (u, v) => { const a = u * Math.PI * 2, p = Math.sin(a * 9) * 0.013 * v; return [Math.cos(a) * (0.172 + 0.07 * v + p), 0.1 - 0.4 * v, Math.sin(a) * (0.118 + (Math.sin(a) > 0 ? 0.085 : 0.0) * v + p), 0]; }));
// 肩章: 肩の上から前へ曲がる板
function epauGeo() {
  const pos = [], uv = [], idx = [], N = 14, M = 6, hw = (v) => 0.033 * (v < 0.72 ? 1 : Math.max(0.12, 1 - ((v - 0.72) / 0.28) ** 1.4 * 0.88));
  for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) { const v = i / N, x = j / M * 2 - 1, a = 0.35 - v * 1.75; pos.push(x * hw(v), Math.cos(a) * 0.115 - (x * x) * 0.004, -Math.sin(a) * 0.125); uv.push(0.5 + x * hw(v) / 0.066, 1 - v); }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function epauTex() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 320; const g = cv.getContext('2d'), tongue = (m) => { g.beginPath(); g.moveTo(m, m); g.lineTo(128 - m, m); g.lineTo(128 - m, 232); g.quadraticCurveTo(118 - m, 285, 64, 318 - m * 1.6); g.quadraticCurveTo(10 + m, 285, m, 232); g.closePath(); };
  g.fillStyle = '#e9b93c'; g.fillRect(0, 0, 128, 320); tongue(18); g.fillStyle = '#c21620'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#3a1408'; g.stroke();
  g.fillStyle = '#f0c448'; g.beginPath(); g.moveTo(64, 285); g.lineTo(54, 60); g.lineTo(64, 38); g.lineTo(74, 60); g.closePath(); g.fill(); // 葉の飾り
  for (const y of [105, 160, 215]) for (const m of [1, -1]) { g.beginPath(); g.moveTo(64, y + 30); g.quadraticCurveTo(64 + m * 26, y + 14, 64 + m * 36, y - 26); g.quadraticCurveTo(64 + m * 14, y - 8, 64, y); g.closePath(); g.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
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
  coatt: coattGeo, gpump: gpumpGeo,
  neckg: () => new THREE.CylinderGeometry(0.72, 1, 1, 24, 1, true, Math.PI * 0.32, Math.PI * 1.36), // かぶとのしころ（前は開く）
  tri: () => plate([[-1, -0.7], [1, -0.7], [0, 1]], 0.3),
  star: () => plate(starPts, 0.3),
  cres: () => plate(arcPts(1, 0.92, Math.PI * 1.06, Math.PI * 1.94, 0.3), 0.08),
  mask: () => faceGeo(IRON), aface: () => faceGeo(AKU), ajaw: () => akuPatch(99, 475, 640, 0.005, 0.007), amouth: () => akuPatch(97, 424, 524, 0.0015, 0), hood: hoodGeo, htip: tipGeo, cface: () => faceGeo(CHAR), helm: helmGeo, horn: hornGeo, ridge: ridgeGeo, kite: kiteGeo, boot: bootGeo, chest: chestGeo, fring: fringGeo, buck: buckGeo, colr: () => new THREE.CylinderGeometry(1, 1.06, 1, 40, 1, true), mantle: mantleGeo, kilt: kiltGeo, pump: pumpGeo, crown: crownGeo, cape: capeGeo,
  crest: () => plate([[0.068, 0.197], [0.091, 0.2], [0.087, 0.226], [0.1, 0.278], ...Array.from({ length: 22 }, (_, i) => { const a = 0.95 + i / 21 * 2.35; return [Math.cos(a) * 0.15 - 0.004, 0.168 + Math.sin(a) * 0.155]; }), [-0.118, 0.143], [-0.112, 0.17], [-0.085, 0.2], [-0.045, 0.222], [0, 0.226], [0.04, 0.218]], 0.018, true),
  guard: guardGeo, cowl: cowlGeo, frill: frillGeo, backc: backGeo, stole: stoleGeo, epau: epauGeo,
  comb: () => plate([[0.09, 0], [0.1, 0.06], [0.06, 0.08], [0.035, 0.045], [0.02, 0.1], [-0.02, 0.105], [-0.035, 0.05], [-0.06, 0.08], [-0.1, 0.06], [-0.1, 0]], 0.03, true),
  fin: () => plate([[0.12, 0], [0.02, 0.16], [-0.13, 0.26], [-0.1, 0.12], [-0.12, 0]], 0.035, true),
  wing: () => plate([[0.08, 0], [0.1, -0.15], [0.02, -0.33], [-0.02, -0.25], [-0.08, -0.29], [-0.09, -0.19], [-0.14, -0.19], [-0.1, 0]], 0.03, true),
  dtail: () => loft([[0.06, 0, 0.13, 0.13], [-0.06, -0.16, 0.11, 0.11], [-0.22, -0.34, 0.075, 0.075], [-0.3, -0.56, 0.045, 0.045], [-0.24, -0.76, 0.01, 0.01]]),
  banana: () => loft([[-0.42, 0.13, 0.03, 0.03], [-0.36, 0.07, 0.13, 0.11], [-0.1, -0.02, 0.2, 0.17], [0.25, -0.055, 0.21, 0.18], [0.55, -0.03, 0.18, 0.15], [0.82, 0.05, 0.1, 0.09], [0.94, 0.11, 0.035, 0.035], [1.04, 0.15, 0.035, 0.035]], 12),
  horse: () => loft([[-0.16, -0.05, 0.1, 0.13], [0.0, -0.01, 0.1, 0.13], [0.16, 0.03, 0.095, 0.125], [0.2, 0.13, 0.085, 0.1], [0.12, 0.25, 0.065, 0.075], [0.04, 0.35, 0.06, 0.062], [0.0, 0.4, 0.045, 0.045]]),
  mane: () => loft([[-0.14, -0.17, 0.02, 0.03], [0.02, -0.15, 0.025, 0.05], [0.2, -0.1, 0.028, 0.055], [0.31, 0.0, 0.03, 0.05], [0.25, 0.12, 0.018, 0.03]]),
};
const MAT = {
  q: () => new THREE.MeshStandardMaterial({ map: gpumpTex(), roughness: 0.62 }),                                               // 偽偽マフティーのカボチャ
  c: () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, side: THREE.DoubleSide }),                    // 布
  m: () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.62, side: THREE.DoubleSide }),    // 金属
  s: () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0.05, side: THREE.DoubleSide }),   // つや
  f: () => new THREE.MeshStandardMaterial({ map: maskTex(), roughness: 0.42, metalness: 0.05, side: THREE.DoubleSide }),      // 鉄仮面の顔
  d: () => new THREE.MeshStandardMaterial({ map: akuTex(), roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide }),       // 悪魔博士の顔
  h: () => new THREE.MeshStandardMaterial({ map: charTex(), roughness: 0.55, side: THREE.DoubleSide }),                       // シャアの顔とマスク
  k: () => new THREE.MeshStandardMaterial({ map: chestTex(), roughness: 0.8, side: THREE.DoubleSide }),                      // マントの前
  l: () => new THREE.MeshStandardMaterial({ map: colTex(), roughness: 0.6, side: THREE.DoubleSide }),                        // えり
  e: () => new THREE.MeshStandardMaterial({ map: epauTex(), roughness: 0.4, metalness: 0.15, side: THREE.DoubleSide }),      // 肩章
  v: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }),                  // 色つきの布
  g: () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.7, 1.7) }),                                         // 光る
};
const geoC = new Map();
export const costumeGeo = (k) => { let g = geoC.get(k); if (!g) geoC.set(k, g = GEO[k]()); return g; };
export const costumeMat = (k) => MAT[k]();
// 腰から下がる布: 太ももの角度（部品ごとの属性 leg = 左, 右）に合わせて曲げ、脚が突き抜けないようにする。骨盤の座標（m）
export const LEGGED = new Set(['kilt', 'coatt']);
export function legCloth(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec2 leg;
float skBack(float t) { return t > 0.0 ? t : t * 0.8 * smoothstep(0.8, 1.4, -t); }
float skA(vec3 p) {
  float wl = smoothstep(-0.12, 0.0, p.x), wr = 1.0 - smoothstep(0.0, 0.12, p.x);
  float f = min(min(leg.x, 0.0) * wl, min(leg.y, 0.0) * wr), bl = skBack(leg.x) * wl, br = skBack(leg.y) * wr;
  float b = max(max(bl, br), 0.0) + 0.5 * (min(bl, 0.0) + min(br, 0.0));
  return mix(b, f, smoothstep(-0.05, 0.04, p.z)) * (1.0 - smoothstep(-0.08, 0.07, p.y));
}`).replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
{ float a = skA(position), c = cos(a), s = sin(a); objectNormal = vec3(objectNormal.x, objectNormal.y * c - objectNormal.z * s, objectNormal.y * s + objectNormal.z * c); }`).replace('#include <begin_vertex>', `#include <begin_vertex>
{ float a = skA(position), c = cos(a), s = sin(a), y = transformed.y + 0.03, z = transformed.z; transformed.y = y * c - z * s - 0.03; transformed.z = y * s + z * c; }`);
}

// ---------------------------------------------------------------- 部品の書き方
const PEL = 1, CH = 2, HD = 3, UA = [4, 6], FA = [5, 7], TH = [8, 10], SH = [9, 11], FT = [12, 13];
const p1 = (b, g, m, c, p, s, r, f) => [{ b, g, m, c, p, s: Array.isArray(s) ? s : [s, s, s], r: r || [0, 0, 0], f: f || 0 }];
const lr = (b, g, m, c, p, s, r, f) => [...p1(b, g, m, c, p, s, r, f), ...p1(b, g, m, c, [-p[0], p[1], p[2]], s, r ? [r[0], -r[1], -r[2]] : null, f)]; // 左右対称
const each = (bs, g, m, c, p, s, r, f) => bs.flatMap((b, i) => p1(b, g, m, c, i ? [-p[0], p[1], p[2]] : p, s, r && i ? [r[0], -r[1], -r[2]] : r, f)); // 左右の手足
const HOLE = 3, JAW = 2; // f: ボイスチャットの音量で動くあご（person.mouth）
const CAPE = 1; // f: マント（速いほどなびく。座ると描かない）
const suit = (c, k = 1.25) => [ // 着ぐるみのもこもこの手足
  ...each(UA, 'caps', 'c', c, [0, -0.14, 0], [0.13 * k, 0.12, 0.13 * k]), ...each(FA, 'caps', 'c', c, [0, -0.11, 0], [0.105 * k, 0.1, 0.105 * k]),
  ...each(TH, 'caps', 'c', c, [0, -0.2, 0], [0.175 * k, 0.16, 0.175 * k]), ...each(SH, 'caps', 'c', c, [0, -0.19, 0], [0.13 * k, 0.15, 0.13 * k])];
const beard = (c) => [...p1(HD, 'sph', 'c', c, [0, 0.0, 0.055], [0.088, 0.085, 0.07]), ...p1(HD, 'sph', 'c', c, [0, -0.07, 0.065], [0.06, 0.08, 0.045]), ...lr(HD, 'sph', 'c', c, [0.032, 0.052, 0.105], [0.038, 0.014, 0.016], [0, 0, -0.25])];
const tie = (c) => [...p1(CH, 'box', 'c', 0xf2f2f2, [0, 0.33, 0.1], [0.1, 0.17, 0.03], [-0.2, 0, 0]), ...p1(CH, 'box', 'c', c, [0, 0.28, 0.118], [0.035, 0.26, 0.012], [-0.05, 0, 0])];

const eyes = (y = 0.118, z = 0.094) => lr(HD, 'sph', 's', 0x16161a, [0.034, y, z], [0.011, 0.014, 0.01]);
const SKIN = -1; // c: 着ている人の肌の色
const GOLD = 0xd9a83a, MASKC = 0xbdc2cf, GRN = 0x194a31, OLV = 0x65562a, ARM = 0x817d88, RED = 0xc4332a, MNT = 0xb4c6bf, BLD = 0xd2ab45;
// look: 服の色などの上書き（skin は手・首まで覆うときだけ）
export const COSTUMES = [null,
  { name: '鉄仮面', nohead: 1, look: { shirt: 0x1c1630, pants: 0x1c1630, shoes: 0x0b0a0f, skin: 0xf0f0ee }, parts: [
    ...p1(HD, 'mask', 'f', 0xffffff, [0, 0, 0], 1), ...p1(HD, 'crest', 's', MASKC, [0, 0, 0], 1), ...p1(HD, 'guard', 's', MASKC, [0, 0, 0], 1), ...p1(HD, 'guard', 'c', 0x08080c, [0, 0.0015, 0], [0.965, 1, 0.965]),
    ...lr(HD, 'sph', 's', MASKC, [0.094, IY(168), -0.004], [0.02, 0.041, 0.039]), ...lr(HD, 'cyl', 'c', 0x33363f, [0.1025, IY(168), -0.004], [0.0305, 0.0128, 0.0292], [0, 0, Math.PI / 2]), ...lr(HD, 'sph', 's', MASKC, [0.1, IY(168), -0.004], [0.0165, 0.0285, 0.0272]), // 耳の円盤
    ...p1(CH, 'cyl', 'c', 0x08080c, [0, 0.47, 0], [0.062, 0.14, 0.066]),
    ...p1(CH, 'cowl', 'v', 0xffffff, [0, 0, 0], 1), ...p1(CH, 'backc', 'v', 0xffffff, [0, 0.4, 0], 1, null, CAPE), ...p1(CH, 'stole', 'v', 0xffffff, [0, 0.45, 0], 1, null, CAPE),
    ...each(UA, 'frill', 'v', 0xffffff, [0.012, 0, 0], 1, [0, 0, 0.12]),
    ...lr(CH, 'epau', 'e', 0xffffff, [0.178, 0.372, 0.03], 1, [0, 0.12, -0.12]), ...lr(CH, 'sph', 'm', 0xe9b93c, [0.194, 0.312, 0.152], [0.031, 0.031, 0.014]), ...lr(CH, 'sph', 's', 0xc8101c, [0.195, 0.312, 0.159], [0.022, 0.022, 0.014]),
    ...lr(CH, 'box', 's', 0xe3b544, [0.032, 0.16, 0.103], [0.05, 0.25, 0.04]), ...p1(CH, 'box', 's', 0xe3b544, [0, 0.035, 0.1], [0.17, 0.05, 0.05]), ...p1(PEL, 'cyl', 's', 0xe3b544, [0, 0.07, 0], [0.174, 0.05, 0.12]), ...p1(PEL, 'box', 'c', 0x15101f, [0, 0.07, 0.114], [0.1, 0.034, 0.02]), ...p1(PEL, 'box', 's', 0xf0c75a, [0, 0.07, 0.12], [0.074, 0.018, 0.02]),
    ...each(FA, 'flare', 's', 0xe3b544, [0, -0.175, 0], [0.062, 0.12, 0.062]), ...each(FA, 'tor', 's', 0xf0c75a, [0, -0.118, 0], [0.06, 0.03, 0.06]), ...each(FA, 'tor', 's', 0xc4922c, [0, -0.232, 0], [0.041, 0.03, 0.041]),
    ...each(SH, 'cyl', 's', 0x0b0a0f, [0, -0.24, 0], [0.064, 0.35, 0.068])] },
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
  { name: '悪魔博士', nohead: 1, look: { shirt: OLV, pants: ARM, shoes: 0x716d78, skin: ARM }, parts: [
    ...p1(HD, 'aface', 'd', 0xffffff, [0, 0, 0], 1), ...p1(HD, 'amouth', 'c', 0x050506, [0, 0, 0], 1, null, HOLE), ...p1(HD, 'ajaw', 'd', 0xffffff, [0, 0, 0], 1, null, JAW), ...p1(HD, 'hood', 'c', GRN, [0, 0, 0], 1), ...p1(HD, 'htip', 'c', GRN, [-0.012, -0.004, 0], 1, [0, 0.35, 0]), ...p1(CH, 'cyl', 'c', 0x10261b, [0, 0.47, 0], [0.066, 0.14, 0.07]),
    ...p1(CH, 'mantle', 'c', GRN, [0, 0, 0], 1), ...p1(CH, 'cape', 'c', GRN, [0, 0.44, -0.035], [1.55, 1.05, 1.25], null, CAPE), ...lr(CH, 'cyl', 'm', 0x8a7a3a, [0.055, 0.425, 0.13], [0.018, 0.014, 0.018], [1.2, 0, 0]),
    ...p1(PEL, 'kilt', 'c', OLV, [0, 0, 0], 1), ...p1(PEL, 'cyl', 'c', 0x121114, [0, 0.085, 0], [0.185, 0.075, 0.13]), ...p1(PEL, 'box', 's', 0x9a8f78, [0, 0.085, 0.13], [0.12, 0.1, 0.024]), ...p1(PEL, 'box', 'c', 0x121114, [0, 0.085, 0.135], [0.08, 0.062, 0.022]), ...p1(PEL, 'box', 's', 0xb0a68e, [0.012, 0.085, 0.14], [0.045, 0.014, 0.02]),
    ...each(UA, 'sph', 's', ARM, [0, 0, 0], [0.072, 0.074, 0.074]), ...each(UA, 'caps', 's', ARM, [0, -0.13, 0], [0.132, 0.125, 0.132]), ...each(UA, 'tor', 's', 0x68646f, [0, -0.235, 0], [0.058, 0.06, 0.058]), ...each(FA, 'sph', 's', ARM, [0, 0, 0], [0.056, 0.05, 0.056]), ...each(FA, 'flare', 's', ARM, [0, -0.135, 0], [0.068, 0.17, 0.068]), ...each(FA, 'tor', 's', 0x68646f, [0, -0.05, 0], [0.067, 0.05, 0.067]), ...each(FA, 'tor', 's', 0x68646f, [0, -0.215, 0], [0.043, 0.05, 0.043]),
    ...each(SH, 'sph', 's', ARM, [0, 0.0, 0.012], [0.072, 0.078, 0.076]), ...each(SH, 'tor', 's', 0x68646f, [0, -0.07, 0.004], [0.066, 0.05, 0.068]), ...each(SH, 'caps', 's', ARM, [0, -0.2, 0], [0.142, 0.14, 0.146]), ...each(SH, 'tor', 's', 0x68646f, [0, -0.36, 0], [0.056, 0.07, 0.06])] },
  { name: 'シャア', nohead: 1, up: 0.072, look: { shirt: RED, pants: RED, shoes: MNT, skin: MNT }, parts: [
    ...p1(HD, 'cface', 'h', 0xffffff, [0, 0, 0], 1), ...p1(HD, 'helm', 's', MNT, [0, 0, 0], 1), ...p1(HD, 'helm', 'c', 0x0b0b0e, [0, -0.002, 0], [0.97, 0.985, 0.955]), ...p1(HD, 'horn', 's', MNT, [0, 0, 0], 1), ...p1(HD, 'ridge', 's', MNT, [0, 0, 0], 1), ...p1(HD, 'kite', 's', MNT, [0, 0, 0], 1),
    ...p1(HD, 'sph', 'c', BLD, [0, 0.045, -0.03], [0.074, 0.068, 0.068]), ...lr(HD, 'sph', 'c', BLD, [0.067, 0.026, -0.002], [0.017, 0.042, 0.034], [0.25, 0, 0]), ...lr(HD, 'sph', 'c', BLD, [0.058, -0.014, -0.02], [0.02, 0.032, 0.03], [0.5, 0, 0]), ...lr(HD, 'cone', 'c', BLD, [0.067, 0.008, 0.028], [0.01, 0.045, 0.012], [Math.PI - 0.3, 0, 0]),
    ...p1(CH, 'cyl', 'c', 0xe59c74, [0, 0.53, 0.0], [0.05, 0.14, 0.05]), ...p1(CH, 'colr', 'l', 0xffffff, [0, 0.508, 0.002], [0.066, 0.092, 0.07]),
    ...p1(CH, 'mantle', 'c', 0x0b0b0e, [0, -0.026, 0], [1, 1.02, 1]), ...p1(CH, 'chest', 'k', 0xffffff, [0, 0, 0], 1), ...p1(CH, 'cape', 'c', 0x0b0b0e, [0, 0.43, -0.03], [1.5, 0.52, 1.2], null, CAPE), ...p1(CH, 'cape', 'c', 0x3f4f36, [0, 0.4, -0.012], [1.4, 0.46, 1.15], null, CAPE),
    ...lr(CH, 'box', 's', 0xe0a321, [0.15, 0.506, 0], [0.13, 0.016, 0.05], [0, 0, -0.04]), ...lr(CH, 'fring', 's', 0xe0a321, [0.214, 0.504, 0], [1.12, 1.05, 1.15]), ...lr(CH, 'cyl', 's', 0xe0a321, [0.212, 0.506, 0], [0.064, 0.02, 0.07]),
    ...p1(CH, 'cyl', 'c', RED, [0, 0.03, 0], [0.166, 0.2, 0.106]), ...p1(PEL, 'coatt', 'c', RED, [0, 0, 0], 1), ...p1(PEL, 'cyl', 's', MNT, [0, 0.085, 0], [0.182, 0.07, 0.128]), ...p1(PEL, 'buck', 's', MNT, [0, 0.087, 0.13], 1), ...p1(PEL, 'buck', 's', 0x9fb0a9, [0, 0.082, 0.1385], [0.6, 0.6, 0.6]), ...p1(PEL, 'buck', 's', MNT, [0, 0.082, 0.14], [0.55, 0.55, 0.62]),
    ...lr(PEL, 'box', 's', MNT, [0.118, 0.085, 0.092], [0.07, 0.08, 0.05], [0, 0.62, 0]), ...lr(PEL, 'box', 's', 0x9fb0a9, [0.085, 0.085, 0.118], [0.01, 0.074, 0.03], [0, 0.4, 0]),
    ...each(FA, 'flare', 's', MNT, [0, -0.15, 0], [0.071, 0.22, 0.071]), ...each(SH, 'boot', 's', MNT, [0, 0, 0], 1),
    ...p1(PEL, 'box', 's', 0x9296a8, [-0.19, 0.05, 0.045], [0.045, 0.11, 0.05]), ...p1(PEL, 'cyl', 's', 0x9296a8, [-0.205, -0.16, 0.055], [0.017, 0.34, 0.017], [0.0, 0, -0.06]), ...p1(PEL, 'cyl', 's', 0x73778a, [-0.216, -0.36, 0.055], [0.011, 0.09, 0.011], [0, 0, -0.06]), ...p1(PEL, 'cyl', 's', 0x9296a8, [-0.187, 0.14, 0.05], [0.014, 0.09, 0.014])] },
  { name: '偽偽マフティー', nohead: 1, look: { shirt: 0x141a15, pants: 0x141a15, shoes: 0x0d0f0d, skin: undefined }, parts: [ // 黒い全身タイツにカボチャの頭。手は素手
    ...p1(HD, 'gpump', 'q', 0xffffff, [0, 0, 0], 1), ...p1(HD, 'cyl', 'c', 0xcfc49a, [0.002, 0.238, 0], [0.016, 0.03, 0.016], [0.1, 0, 0.12]),
    ...p1(CH, 'flare', 'c', 0x141a15, [0, 0.455, 0], [0.108, 0.12, 0.112])] },
];
for (const C of COSTUMES) if (C) {
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const P of C.parts) if (C.up && P.b === HD) P.p = [P.p[0], P.p[1] + C.up, P.p[2]]; // 首を長く（えりを見せる）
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
