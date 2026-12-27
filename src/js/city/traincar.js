// 電車の車体（ローカル: +Z 前, +X 左, y=0 レール面）。絵は全路線で 1 枚を使い回し、遠くは 1 回で描ける簡単な形に切りかえる
import * as THREE from 'three';
import { MeshBuilder } from './meshbuilder.js';
import { rng } from './noise.js';

export const CAR_L = 20, CAR_HW = 1.45, FLOOR = 1.1, DOORS = [-6.5, 0, 6.5], DOOR_HW = 0.65;
const HL = CAR_L / 2, W = CAR_HW, yF = FLOOR, yB = 0.85, ySill = yF + 0.95, yTop = yF + 1.95, yCeil = yF + 2.3, yEave = yF + 2.45, yRoof = yF + 2.65, DH = 2.05;
const SEGS = [[-HL + 0.15, DOORS[0] - DOOR_HW], [DOORS[0] + DOOR_HW, DOORS[1] - DOOR_HW], [DOORS[1] + DOOR_HW, DOORS[2] - DOOR_HW], [DOORS[2] + DOOR_HW, HL - 0.15]];
const cutsOf = ([z0, z1]) => { const c = [z0, z0 + 0.22], m = (z0 + z1) / 2; if (z1 - z0 > 3) c.push(m - 0.11, m + 0.11); c.push(z1 - 0.22, z1); return c; };
const SIL = [0.86, 0.88, 0.9], DARK = [0.055, 0.058, 0.064], IN = [0.9, 0.89, 0.84], FLR = [0.42, 0.44, 0.47], BLACK = [0.02, 0.021, 0.024], WHITE = [1, 1, 1];

// ---------------------------------------------------------------- 絵（2048×1024）
// 0〜384 側面（車体の長さ 20m 分）/ 384〜512 屋根と金属の無地 / 512〜704 床下の機器 / 704〜 行先表示（路線ごと）・無地
const AW = 2048, AH = 1024, uvp = (x, y) => [x / AW, 1 - y / AH], PLAIN = uvp(1984, 960), METAL = uvp(1960, 448);
const sideUV = (sx, z, y) => uvp((sx > 0 ? HL - z : z + HL) / CAR_L * AW, 2 + (yEave - y) / (yEave - yB) * 380);
const signCell = (id) => [512 + (id > 2 ? 512 : 0), 704 + (id % 3) * 100, 512, 100];
let tex = null;
function atlas(lines) {
  if (tex) return tex;
  const c = document.createElement('canvas'); c.width = AW; c.height = AH; const x = c.getContext('2d'), r = rng(911), R = (col, a, b, w, h) => { x.fillStyle = col; x.fillRect(a, b, w, h); };
  const Z = (z) => (z + HL) / CAR_L * AW, Y = (y) => 2 + (yEave - y) / (yEave - yB) * 380;
  R('#fff', 0, 0, AW, AH);
  // ステンレスの側面: ヘアライン・ビード（横の筋）・板の継ぎ目・すその汚れ
  R('#c6cace', 0, 0, AW, 384);
  for (let k = 0; k < 900; k++) R(r() < 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(40,50,60,.05)', r() * AW - 200, r() * 384, 200 + r() * 700, 1);
  for (const [a, b] of [[yB + 0.06, yF + 0.66], [yTop + 0.12, yEave - 0.04]]) for (let y = a; y < b; y += 0.085) { R('rgba(30,38,46,.34)', 0, Y(y), AW, 2); R('rgba(255,255,255,.5)', 0, Y(y) + 2, AW, 2); }
  for (const s of SEGS) { const m = (s[0] + s[1]) / 2; for (const z of [s[0] + 0.04, s[1] - 0.04, ...(s[1] - s[0] > 3 ? [m] : [])]) R('rgba(30,36,42,.4)', Z(z) - 1, 0, 2, 384); }
  for (const z of DOORS) { R('#8d9398', Z(z - DOOR_HW) - 4, Y(yF + DH), 4, Y(yF) - Y(yF + DH)); R('#8d9398', Z(z + DOOR_HW), Y(yF + DH), 4, Y(yF) - Y(yF + DH)); R('#e8c21c', Z(z - DOOR_HW), Y(yF) + 1, Z(z + DOOR_HW) - Z(z - DOOR_HW), 4); R('#5b6166', Z(z - DOOR_HW) - 6, Y(yF + DH) - 6, Z(z + DOOR_HW) - Z(z - DOOR_HW) + 12, 5); }
  { const g = x.createLinearGradient(0, Y(yF + 0.5), 0, 384); g.addColorStop(0, 'rgba(70,58,44,0)'); g.addColorStop(1, 'rgba(70,58,44,.42)'); x.fillStyle = g; x.fillRect(0, Y(yF + 0.5), AW, 384); }
  for (let k = 0; k < 90; k++) { const h = 20 + r() * 70; R(`rgba(60,54,46,${0.03 + r() * 0.06})`, r() * AW, Y(yEave) + r() * 30, 2 + r() * 5, h); } // 雨だれ
  x.font = 'bold 26px "Arial Narrow",Arial,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#20262c';
  for (const z of [-8.3, 8.3]) x.fillText('JG 2047', Z(z), Y(yF + 0.45));
  // 窓: 黒いゴムのふち。中は半透明で塗り、遠くの形ではここを夜に光らせる
  for (const s of SEGS) { const q = cutsOf(s); for (let k = 1; k < q.length - 1; k += 2) { const a = Z(q[k]), w = Z(q[k + 1]) - a, b = Y(yTop), h = Y(ySill) - b; R('#15181b', a - 5, b - 5, w + 10, h + 10); x.clearRect(a, b, w, h); R('rgba(44,54,62,.5)', a, b, w, h); } }
  // 屋根: 波板と汚れ
  R('#9a9ea1', 0, 384, 1792, 128); for (let q = 0; q < 1792; q += 14) { R('rgba(30,34,38,.28)', q, 384, 3, 128); R('rgba(255,255,255,.16)', q + 3, 384, 3, 128); } for (let k = 0; k < 160; k++) R(`rgba(50,44,36,${r() * 0.12})`, r() * 1792, 384 + r() * 128, 10 + r() * 60, 4 + r() * 30);
  R('#c9cdd0', 1792, 384, 256, 128);
  // 床下の機器: ふた・放熱の口・配管・注意書き
  R('#3a3d40', 0, 512, 1024, 192);
  for (let q = 0; q < 1024;) { const w = 60 + Math.floor(r() * 110), t = r(), k = 46 + r() * 22; R(`rgb(${k},${k + 2},${k + 4})`, q + 3, 520, w - 6, 176); R('rgba(255,255,255,.12)', q + 3, 520, w - 6, 3); if (t < 0.4) for (let y = 536; y < 676; y += 9) { R('#141618', q + 12, y, w - 24, 5); R('rgba(255,255,255,.14)', q + 12, y + 5, w - 24, 1); } else if (t < 0.75) { R('rgba(0,0,0,.4)', q + 10, 532, w - 20, 2); R('rgba(0,0,0,.4)', q + 10, 680, w - 20, 2); R('#8a8f93', q + w / 2 - 8, 600, 16, 8); if (w > 90) { R('#d9b21c', q + 14, 546, 22, 16); R('#e4e4de', q + w - 40, 548, 26, 12); } } else { x.fillStyle = '#1b1d1f'; x.beginPath(); x.arc(q + w / 2, 608, Math.min(w / 2 - 8, 60), 0, 7); x.fill(); x.lineWidth = 3; x.strokeStyle = '#6a6e72'; x.stroke(); } q += w; }
  for (let k = 0; k < 120; k++) R(`rgba(96,74,50,${r() * 0.16})`, r() * 1024, 512 + r() * 192, 8 + r() * 40, 4 + r() * 24);
  // 行先表示（LED）
  for (const L of lines) {
    const [a, b, w, h] = signCell(L.id); R('#07080a', a, b, w, h); x.fillStyle = L.hex; x.fillRect(a + 10, b + 14, 116, 72); x.fillStyle = '#fff'; x.font = 'bold 40px "Yu Gothic UI","Noto Sans JP",sans-serif'; x.fillText('各停', a + 68, b + 52);
    x.fillStyle = '#ffb02e'; x.font = 'bold 50px "Yu Gothic UI","Noto Sans JP",sans-serif'; x.fillText(L.name, a + 318, b + 40, 366); x.font = 'bold 22px Arial,sans-serif'; x.fillText('LOCAL', a + 318, b + 82);
    for (let y = b; y < b + h; y += 4) R('rgba(0,0,0,.28)', a, y, w, 1);
  }
  let src = c; if (matchMedia('(pointer: coarse)').matches) { src = document.createElement('canvas'); src.width = AW / 2; src.height = AH / 2; src.getContext('2d').drawImage(c, 0, 0, AW / 2, AH / 2); }
  tex = new THREE.CanvasTexture(src); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return tex;
}
// 材質: 絵の上半分（側面・屋根）はステンレス、ほかは塗装と樹脂。車内は夜や地下でも見えるよう少し自分で光る
export function carMaterials(lines, uSelf, uWin) {
  const map = atlas(lines), body = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.55, metalness: 0.1 });
  body.onBeforeCompile = (sh) => {
    sh.uniforms.uSelf = uSelf; sh.uniforms.uWin = uWin;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSelf, uWin;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (vMapUv.y > .5) { metalnessFactor = .55; roughnessFactor = .36; }')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uSelf * (vMapUv.y > .5 ? .9 : 1.) + vec3(1., .93, .78) * uWin * step(diffuseColor.a, .6);');
  };
  body.customProgramCacheKey = () => 'traincar';
  return { body, lamp: new THREE.MeshBasicMaterial({ map, vertexColors: true }) };
}

// ---------------------------------------------------------------- 形
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
// 4 点の面。h: だいたいの向き、uv: 4 点分（省くと無地）
function quad(mb, A, B, C, D, col, h, uv = null) {
  const u = sub(C, A), v = sub(D, B); let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1, s = n[0] * h[0] + n[1] * h[1] + n[2] * h[2] < 0 ? -1 : 1; n = n.map((q) => q / l * s);
  mb.col = col; const t = uv || [PLAIN, PLAIN, PLAIN, PLAIN], id = [A, B, C, D].map((p, i) => mb.v(p[0], p[1], p[2], n[0], n[1], n[2], t[i][0], t[i][1])); if (s > 0) mb.quad(id[0], id[1], id[2], id[3]); else mb.quad(id[0], id[3], id[2], id[1]);
}
const all = (c) => [c, c, c, c], MT = all(METAL);
function box(mb, x0, x1, y0, y1, z0, z1, col, f = 'tblrfk', uv = null) {
  if (f.includes('t')) quad(mb, [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], col, [0, 1, 0], uv);
  if (f.includes('b')) quad(mb, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, [0, -1, 0], uv);
  if (f.includes('l')) quad(mb, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, [-1, 0, 0], uv);
  if (f.includes('r')) quad(mb, [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], col, [1, 0, 0], uv);
  if (f.includes('f')) quad(mb, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, [0, 0, 1], uv);
  if (f.includes('k')) quad(mb, [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], col, [0, 0, -1], uv);
}
// 表示板（lamp に貼る）。左下・右下・右上・左上（見る人から）
function sign(mb, id, P, h, k = 1.1) { const [a, b, w, q] = signCell(id); quad(mb, ...P, [k, k, k], h, [uvp(a + 1, b + q - 1), uvp(a + w - 1, b + q - 1), uvp(a + w - 1, b + 1), uvp(a + 1, b + 1)]); }

// 屋根（波板と丸み）
function roof(mb) {
  const e = W - 0.25, u = (z, x) => uvp((z + HL) / CAR_L * 1790 + 1, 388 + (x + W) / (2 * W) * 120), RC = [0.8, 0.81, 0.82];
  quad(mb, [-e, yRoof, -HL], [e, yRoof, -HL], [e, yRoof, HL], [-e, yRoof, HL], RC, [0, 1, 0], [u(-HL, -e), u(-HL, e), u(HL, e), u(HL, -e)]);
  for (const s of [-1, 1]) quad(mb, [s * W, yEave, -HL], [s * e, yRoof, -HL], [s * e, yRoof, HL], [s * W, yEave, HL], RC, [s, 1, 0], MT);
}
// 先頭の顔: 少しふくらんだ前面、黒い窓まわり、路線の色の帯。glass が null なら窓も黒く塗る（遠く用）
function face(mb, glass, lamp, sz, L, front) {
  const X = 1.02, zf = (y) => (y < 2 ? 0.34 : 0.34 - (y - 2) * 0.17), Z = (o) => sz * (HL + o), ys = [0.5, yF + 0.12, yF + 0.72, ySill - 0.1, yTop + 0.13, yEave], CREAM = [0.82, 0.83, 0.83], cols = [CREAM, CREAM, L.col, BLACK, BLACK], n = [0, 0, sz];
  for (let k = 0; k < 5; k++) {
    const a = ys[k], b = ys[k + 1], za = Z(zf(a)), zb = Z(zf(b)), c = cols[k];
    for (const s of [-1, 1]) quad(mb, [s * W, a, Z(0)], [s * X, a, za], [s * X, b, zb], [s * W, b, Z(0)], c, [s, 0, sz]);
    if (k !== 3 || !glass) { quad(mb, [-X, a, za], [X, a, za], [X, b, zb], [-X, b, zb], c, n); continue; }
    for (const [x0, x1] of [[-X, -X + 0.07], [0.3, 0.36], [X - 0.07, X]]) quad(mb, [x0, a, za], [x1, a, za], [x1, b, zb], [x0, b, zb], BLACK, n);
    quad(glass, [-X, a, za], [X, a, za], [X, b, zb], [-X, b, zb], WHITE, n);
    for (const x of [-0.75, 0.62]) quad(mb, [x, a, za + sz * 0.03], [x + 0.03, a, za + sz * 0.03], [x + 0.36, a + 0.62, Z(zf(a + 0.62) + 0.03)], [x + 0.33, a + 0.62, Z(zf(a + 0.62) + 0.03)], [0.03, 0.03, 0.03], n); // ワイパー
  }
  // 屋根とのつなぎ・スカート・連結器
  const e = W - 0.25, z5 = Z(zf(yEave)); quad(mb, [-X, yEave, z5], [X, yEave, z5], [e, yRoof, Z(0)], [-e, yRoof, Z(0)], SIL, [0, 1, sz], MT);
  for (const s of [-1, 1]) quad(mb, [s * W, yEave, Z(0)], [s * X, yEave, z5], [s * e, yRoof, Z(0)], [s * e, yRoof, Z(0)], SIL, [s, 1, sz], MT);
  const bz = (a, b) => [Math.min(Z(a), Z(b)), Math.max(Z(a), Z(b))]; box(mb, -1.15, 1.15, 0.16, 0.5, ...bz(-0.5, 0.2), [0.2, 0.21, 0.22]); box(mb, -0.16, 0.16, 0.6, 0.84, ...bz(0.3, 0.62), [0.09, 0.09, 0.095]);
  if (!lamp) return;
  const y0 = yEave - 0.31, y1 = yEave - 0.03, d = 0.012, a = Z(zf(y0) + d), b = Z(zf(y1) + d), g = sz * 0.72; sign(lamp, L.id, [[-g, y0, a], [g, y0, a], [g, y1, b], [-g, y1, b]], n);
  for (const s of [-1, 1]) { // 前照灯・尾灯
    const q = (x0, x1, h0, h1, c, d) => { const z = Z(zf(1) + d); quad(lamp, [s * x0, h0, z], [s * x1, h0, z], [s * x1, h1, z], [s * x0, h1, z], c, n); };
    q(0.5, 1.0, yF + 0.5, yF + 0.69, [0.05, 0.05, 0.055], 0.01); if (front) { q(0.54, 0.73, yF + 0.53, yF + 0.66, [2.2, 2.1, 1.85], 0.03); q(0.77, 0.96, yF + 0.53, yF + 0.66, [2.2, 2.1, 1.85], 0.03); } else q(0.54, 0.96, yF + 0.55, yF + 0.64, [1.8, 0.05, 0.04], 0.03);
  }
}
const cab = (k) => [k === 0, k === 2]; // 1 両目は前、3 両目は後ろが運転台

// 近くの形。k: 編成の何両目か（0〜2）
export function carGeo(L, k) {
  const body = new MeshBuilder({ color: true }), glass = new MeshBuilder(), lamp = new MeshBuilder({ color: true }), ST = L.col, SEAT = L.seat, B = (...a) => box(body, ...a);
  // 床下: 機器の箱と台車
  B(-W + 0.4, W - 0.4, 0.6, yF - 0.02, -HL + 0.2, HL - 0.2, DARK, 'blr');
  for (const [z0, z1, d] of [[-5.1, -3.2, 0], [-2.9, -0.5, 0.08], [-0.1, 2.1, 0.02], [2.5, 5, 0.1]]) for (const s of [-1, 1]) {
    const x = s * (W - 0.16 - d), y0 = 0.3 + d * 1.2, u = (z) => (z + 5.2) / 10.4 * 1020 + 2; quad(body, [x, y0, z0], [x, y0, z1], [x, yB, z1], [x, yB, z0], [0.75, 0.75, 0.76], [s, 0, 0], [uvp(u(z0), 700), uvp(u(z1), 700), uvp(u(z1), 516), uvp(u(z0), 516)]);
    B(Math.min(x, x - s * 0.5), Math.max(x, x - s * 0.5), y0, yB, z0, z1, [0.07, 0.073, 0.078], 'bfk');
  }
  for (const c of [-HL + 3, HL - 3]) for (const s of [-1, 1]) {
    const X = (a, b) => [Math.min(s * a, s * b), Math.max(s * a, s * b)]; B(...X(0.98, 1.1), 0.44, 0.62, c - 1.35, c + 1.35, [0.12, 0.122, 0.125]); B(...X(0.94, 1.16), 0.6, 0.86, c - 0.26, c + 0.26, [0.03, 0.03, 0.033], 'lrfk'); // 台車の枠と空気ばね
    for (const q of [-0.95, 0.95]) {
      B(...X(1.0, 1.17), 0.32, 0.56, c + q - 0.15, c + q + 0.15, [0.16, 0.162, 0.165]); const N = 14, R = 0.43, P = (i, x) => [s * x, R + Math.cos(i / N * Math.PI * 2) * R, c + q + Math.sin(i / N * Math.PI * 2) * R];
      for (let i = 0; i < N; i++) quad(body, P(i, 0.7), P(i, 0.83), P(i + 1, 0.83), P(i + 1, 0.7), [0.32, 0.31, 0.3], [0, Math.cos((i + 0.5) / N * Math.PI * 2), Math.sin((i + 0.5) / N * Math.PI * 2)]);
      for (let i = 0; i < N; i += 2) quad(body, [s * 0.83, R, c + q], P(i, 0.83), P(i + 1, 0.83), P(i + 2, 0.83), [0.13, 0.11, 0.095], [s, 0, 0]);
    }
  }
  // 床・天井・屋根・冷房装置
  const I = W - 0.05, zI = HL - 0.06; quad(body, [-I, yF, -zI], [I, yF, -zI], [I, yF, zI], [-I, yF, zI], FLR, [0, 1, 0]); quad(body, [-I, yCeil, -zI], [I, yCeil, -zI], [I, yCeil, zI], [-I, yCeil, zI], IN, [0, -1, 0]);
  roof(body);
  for (const c of [-4.6, 4.6]) { B(-0.85, 0.85, yRoof - 0.02, yRoof + 0.27, c - 1.6, c + 1.6, [0.62, 0.63, 0.64], 'tlrfk'); for (const d of [-0.8, 0.8]) B(-0.55, 0.55, yRoof + 0.27, yRoof + 0.285, c + d - 0.55, c + d + 0.55, [0.09, 0.09, 0.095], 't'); for (const s of [-1, 1]) for (const y of [0.07, 0.13, 0.19]) quad(body, [s * 0.853, yRoof + y, c - 1.4], [s * 0.853, yRoof + y, c + 1.4], [s * 0.853, yRoof + y + 0.03, c + 1.4], [s * 0.853, yRoof + y + 0.03, c - 1.4], [0.12, 0.12, 0.125], [s, 0, 0]); }
  for (const s of [-1, 1]) quad(lamp, [s * 0.55 - 0.08, yCeil - 0.02, -HL + 0.6], [s * 0.55 + 0.08, yCeil - 0.02, -HL + 0.6], [s * 0.55 + 0.08, yCeil - 0.02, HL - 0.6], [s * 0.55 - 0.08, yCeil - 0.02, HL - 0.6], [1, 0.91, 0.72], [0, -1, 0]);
  // 側面: 外は絵、内は樹脂の白
  const wall = (s, z0, z1, y0, y1, col) => {
    quad(body, [s * W, y0, z0], [s * W, y0, z1], [s * W, y1, z1], [s * W, y1, z0], col, [s, 0, 0], [sideUV(s, z0, y0), sideUV(s, z1, y0), sideUV(s, z1, y1), sideUV(s, z0, y1)]);
    if (y1 > yF) quad(body, [s * (W - 0.06), Math.max(y0, yF), z0], [s * (W - 0.06), Math.max(y0, yF), z1], [s * (W - 0.06), y1, z1], [s * (W - 0.06), y1, z0], IN, [-s, 0, 0]);
  };
  for (const s of [-1, 1]) {
    wall(s, -HL, -HL + 0.15, yB, yEave, SIL); wall(s, HL - 0.15, HL, yB, yEave, SIL);
    for (const S of SEGS) {
      const [z0, z1] = S, q = cutsOf(S); wall(s, z0, z1, yB, yF + 0.7, SIL); wall(s, z0, z1, yF + 0.7, yF + 0.88, ST); wall(s, z0, z1, yF + 0.88, ySill, SIL); wall(s, z0, z1, yTop, yTop + 0.09, ST); wall(s, z0, z1, yTop + 0.09, yEave, SIL);
      for (let i = 0; i < q.length; i += 2) wall(s, q[i], q[i + 1], ySill, yTop, SIL);
      for (let i = 1; i < q.length - 1; i += 2) { quad(glass, [s * (W - 0.03), ySill, q[i]], [s * (W - 0.03), ySill, q[i + 1]], [s * (W - 0.03), yTop, q[i + 1]], [s * (W - 0.03), yTop, q[i]], WHITE, [s, 0, 0]); const a = Math.min(s * W, s * (W - 0.06)), b = Math.max(s * W, s * (W - 0.06)); quad(body, [a, ySill, q[i]], [b, ySill, q[i]], [b, ySill, q[i + 1]], [a, ySill, q[i + 1]], DARK, [0, 1, 0]); }
      const c0 = z0 + 0.25, c1 = z1 - 0.25, X = (a, b) => [Math.min(s * a, s * b), Math.max(s * a, s * b)]; // 座席と手すりの棒
      B(...X(W - 0.5, W - 0.06), yF, yF + 0.44, c0, c1, SEAT, 'tlrfk'); B(...X(W - 0.14, W - 0.06), yF + 0.44, yF + 0.95, c0, c1, SEAT, 'tlrfk'); B(...X(0.93, 0.97), yF + 1.85, yF + 1.89, c0, c1, [0.7, 0.72, 0.75], 'tblr');
    }
    for (const d of DOORS) {
      wall(s, d - DOOR_HW, d + DOOR_HW, yB, yF, SIL); wall(s, d - DOOR_HW, d + DOOR_HW, yF + DH, yEave, SIL);
      if (s > 0) for (const g of [-1, 1]) { leaf(body, W - 0.035, yF, d + g * DOOR_HW / 2); quad(glass, [W - 0.03, yF + 0.85, d + g * 0.325 - 0.21], [W - 0.03, yF + 0.85, d + g * 0.325 + 0.21], [W - 0.03, yF + 1.8, d + g * 0.325 + 0.21], [W - 0.03, yF + 1.8, d + g * 0.325 - 0.21], WHITE, [1, 0, 0]); }
      for (const z of [d - DOOR_HW - 0.06, d + DOOR_HW + 0.06]) B(s * 1.25 - 0.025, s * 1.25 + 0.025, yF, yCeil, z - 0.025, z + 0.025, [0.8, 0.82, 0.85], 'lrfk');
    }
    const x = s * (W + 0.012), z = 1.95, g = -s * 0.66; sign(lamp, L.id, [[x, yTop + 0.13, z - g], [x, yTop + 0.13, z + g], [x, yEave - 0.12, z + g], [x, yEave - 0.12, z - g]], [s, 0, 0]);
  }
  // 両はし: 運転台か、となりの車両への通り道（ほろ）
  cab(k).forEach((isCab, i) => {
    const sz = i ? -1 : 1, z = sz * (HL - 0.06), hw = isCab ? 0.9 : 0.42, iw = (x0, x1, y0, y1, c = IN) => quad(body, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], c, [0, 0, -sz]);
    iw(-W, W, yF, ySill); iw(-W, W, yTop, yCeil); iw(-W, -hw, ySill, yTop); iw(hw, W, ySill, yTop); if (isCab) { face(body, glass, lamp, sz, L, !i); return; }
    const o = sz * HL, ow = (x0, x1, y0, y1) => quad(body, [x0, y0, o], [x1, y0, o], [x1, y1, o], [x0, y1, o], [0.72, 0.73, 0.74], [0, 0, sz], MT); ow(-W, -0.42, yB, yEave); ow(0.42, W, yB, yEave); ow(-0.42, 0.42, yB, ySill); ow(-0.42, 0.42, yTop, yEave); ow(-W + 0.25, W - 0.25, yEave, yRoof);
    for (const x of [-0.5, 0.47]) quad(body, [x, yF, z - sz * 0.005], [x + 0.03, yF, z - sz * 0.005], [x + 0.03, yTop + 0.1, z - sz * 0.005], [x, yTop + 0.1, z - sz * 0.005], [0.45, 0.46, 0.47], [0, 0, -sz]);
    quad(glass, [-0.42, ySill, z], [0.42, ySill, z], [0.42, yTop, z], [-0.42, yTop, z], WHITE, [0, 0, sz]); const a = Math.min(o, o + sz * 0.42), b = Math.max(o, o + sz * 0.42); box(body, -0.62, 0.62, yF - 0.12, yTop + 0.18, a, b, [0.06, 0.062, 0.066], 'tblr');
  });
  return { body: body.build(), glass: glass.build(), lamp: lamp.build() };
}
// ドア 1 枚（窓の所はあいている）。x まん中、y 下、z まん中
function leaf(mb, x, y, z) {
  const h = DOOR_HW / 2, D = [0.8, 0.82, 0.84], b = (y0, y1, z0, z1, f) => box(mb, x - 0.02, x + 0.02, y + y0, y + y1, z + z0, z + z1, D, f, MT);
  b(0, 0.85, -h, h, 'lr'); b(1.8, DH, -h, h, 'lr'); b(0.85, 1.8, -h, -0.21, 'lrf'); b(0.85, 1.8, 0.21, h, 'lrk'); b(0, DH, -h, h, 'fk');
  for (const s of [-1, 1]) for (const g of [-1, 1]) quad(mb, [x + s * 0.021, y, z + g * h], [x + s * 0.021, y, z + g * (h - 0.018)], [x + s * 0.021, y + DH, z + g * (h - 0.018)], [x + s * 0.021, y + DH, z + g * h], [0.03, 0.03, 0.032], [s, 0, 0]);
}
export function doorGeo() { const m = new MeshBuilder({ color: true }); leaf(m, 0, 0, 0); return m.build(); }
// 遠くの形: 窓も絵にして 1 回で描く
export function farGeo(L, k) {
  const b = new MeshBuilder({ color: true });
  for (const s of [-1, 1]) {
    quad(b, [s * W, yB, -HL], [s * W, yB, HL], [s * W, yEave, HL], [s * W, yEave, -HL], SIL, [s, 0, 0], [sideUV(s, -HL, yB), sideUV(s, HL, yB), sideUV(s, HL, yEave), sideUV(s, -HL, yEave)]);
    for (const [y0, y1] of [[yF + 0.7, yF + 0.88], [yTop, yTop + 0.09]]) quad(b, [s * (W + 0.015), y0, -HL], [s * (W + 0.015), y0, HL], [s * (W + 0.015), y1, HL], [s * (W + 0.015), y1, -HL], L.col, [s, 0, 0]);
  }
  roof(b); box(b, -W + 0.2, W - 0.2, 0.3, yB, -HL + 0.6, HL - 0.6, DARK, 'lrfkb'); for (const c of [-4.6, 4.6]) box(b, -0.85, 0.85, yRoof - 0.02, yRoof + 0.27, c - 1.6, c + 1.6, [0.62, 0.63, 0.64], 'tlrfk');
  cab(k).forEach((isCab, i) => { const sz = i ? -1 : 1; if (isCab) face(b, null, null, sz, L, !i); else { const o = sz * HL; quad(b, [-W, yB, o], [W, yB, o], [W, yEave, o], [-W, yEave, o], [0.7, 0.71, 0.72], [0, 0, sz], MT); box(b, -0.62, 0.62, yF - 0.12, yTop + 0.18, Math.min(o, o + sz * 0.42), Math.max(o, o + sz * 0.42), [0.06, 0.062, 0.066], 'tblr'); } });
  return b.build();
}
