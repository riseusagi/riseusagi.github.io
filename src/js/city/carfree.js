// 自由に置く部品（mods.pa）とステッカー（mods.dk）。どちらも 1 個ずつを数字の並びにした短い文字列で持つ（保存・通信・比べるのが楽）
// 部品はまとめて 1 台あたり最大 4 枚の形に、ステッカーは 1 枚の絵に焼いて塗装の中で貼る。いくつ付けても描く手間はほとんど増えない
import * as THREE from 'three';
import { mergeParts } from './carmodel.js';

const PI = Math.PI, V = THREE.Vector3, D2R = PI / 180;
export const MAX_PA = 40, MAX_DK = 30, PA_YEN = 800, DK_YEN = 300;
// ---------------------------------------------------------------- 文字列 ⇔ 一覧
// [キー, 最小, 最大, 初め]。長さは cm、角度は度、大きさは %
export const PA_F = [['t', 0, 25, 0], ['x', -600, 600, 0], ['y', -50, 900, 130], ['z', -1200, 1200, 0], ['rx', -180, 180, 0], ['ry', -180, 180, 0], ['rz', -180, 180, 0], ['s', 10, 1000, 100], ['sx', 10, 800, 100], ['sy', 10, 800, 100], ['sz', 10, 800, 100], ['c', -1, 0xffffff, -1], ['m', 0, 3, 0], ['mi', 0, 1, 0]];
export const DK_F = [['t', 0, 19, 0], ['f', 0, 6, 0], ['x', -1200, 1200, 0], ['y', -400, 900, 70], ['s', 3, 600, 40], ['a', 10, 800, 100], ['r', -180, 180, 0], ['c', 0, 0xffffff, 0xffffff], ['o', -1, 0xffffff, -1], ['fo', 0, 3, 0]];
export const cleanText = (s) => (typeof s === 'string' ? Array.from(s.replace(/[^\p{L}\p{N} ・ー\-!?！？♪★☆♥.&#+]/gu, '')).slice(0, 14).join('') : '');
const read = (str, F, max, text) => {
  if (typeof str !== 'string' || !str) return [];
  return str.slice(0, 12000).split(';').slice(0, max).filter(Boolean).map((e) => {
    const a = e.split(','), o = {};
    F.forEach(([k, lo, hi, d], i) => { const v = a[i] === '' || a[i] === undefined ? d : Number(a[i]); o[k] = Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d; });
    if (text) o.tx = cleanText(a[F.length]); return o;
  });
};
const write = (L, F, text) => L.map((o) => F.map(([k, , , d]) => (o[k] === d ? '' : o[k])).join(',') + (text && o.tx ? ',' + o.tx : '')).map((s) => s.replace(/,+$/, '') || '0').join(';');
export const readPa = (s) => read(s, PA_F, MAX_PA), writePa = (L) => write(L, PA_F), readDk = (s) => read(s, DK_F, MAX_DK, true), writeDk = (L) => write(L, DK_F, true);
export const cleanPa = (s) => writePa(readPa(s)), cleanDk = (s) => writeDk(readDk(s));
// 前と比べて、新しい・変わった物の数（値段用）
export function changed(a, b) { if (a === b) return 0; const L = (a || '').split(';'); let n = 0; for (const e of (b || '').split(';')) { if (!e) continue; const i = L.indexOf(e); if (i < 0) n++; else L.splice(i, 1); } return n; }

// ---------------------------------------------------------------- 部品の形（原点が取り付ける所、+Y が外向き、+Z が前）
const at = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); return g.translate(x, y, z); };
const box = (w, h, d, ...a) => at(new THREE.BoxGeometry(w, h, d), ...a), cyl = (r0, r1, h, ...a) => at(new THREE.CylinderGeometry(r0, r1, h, 20), ...a), cone = (r, h, ...a) => at(new THREE.ConeGeometry(r, h, 18), ...a), sph = (r, ...a) => at(new THREE.SphereGeometry(r, 20, 14), ...a), tor = (r, t, ...a) => at(new THREE.TorusGeometry(r, t, 10, 30), ...a);
const flat = (pts, d, ...a) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => s[i ? 'lineTo' : 'moveTo'](x, y)); s.closePath(); return at(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2), ...a); };
const star = (n, r, q) => Array.from({ length: n * 2 }, (_, k) => { const a = PI / 2 + k / n * PI, l = k % 2 ? q : r; return [Math.cos(a) * l, Math.sin(a) * l]; });
const heart = () => Array.from({ length: 36 }, (_, k) => { const t = k / 36 * PI * 2; return [0.0125 * 16 * Math.sin(t) ** 3, 0.0125 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]; });
const BK = 0x121316, ST = 0x8a9097, GLOW = 2;
// [名前, 初めの色, 作り方 → [形, 決まった色（なければ選んだ色）, 決まった質感]]
export const PARTS = [
  ['箱', 0xd8dade, () => [[box(0.4, 0.4, 0.4, 0, 0.2)]]],
  ['球', 0xd8dade, () => [[sph(0.2, 0, 0.2)]]],
  ['円柱', 0xd8dade, () => [[cyl(0.2, 0.2, 0.4, 0, 0.2)]]],
  ['円すい', 0xd8dade, () => [[cone(0.2, 0.4, 0, 0.2)]]],
  ['くさび', 0xd8dade, () => [[flat([[-0.2, 0], [0.2, 0], [-0.2, 0.25]], 0.4, 0, 0, 0, 0, -PI / 2)]]],
  ['輪', 0xd8dade, () => [[tor(0.2, 0.04, 0, 0.22)]]],
  ['半球', 0xd8dade, () => [[new THREE.SphereGeometry(0.22, 22, 10, 0, PI * 2, 0, PI / 2)], [cyl(0.22, 0.22, 0.004)]]],
  ['ウイング', BK, () => [[box(1.5, 0.035, 0.32, 0, 0.34, 0, -0.12)], [box(0.025, 0.24, 0.4, 0.75, 0.34)], [box(0.025, 0.24, 0.4, -0.75, 0.34)], [box(0.03, 0.34, 0.1, 0.42, 0.17), ST], [box(0.03, 0.34, 0.1, -0.42, 0.17), ST]]],
  ['ヒレ', 0xc4161c, () => [[flat([[0.3, 0], [-0.3, 0], [-0.38, 0.42], [-0.22, 0.4]], 0.03, 0, 0, 0, 0, -PI / 2)]]],
  ['丸ライト', 0xfff0c8, () => [[cyl(0.13, 0.09, 0.12, 0, 0.18, -0.02, PI / 2), BK], [cyl(0.112, 0.112, 0.02, 0, 0.18, 0.045, PI / 2), null, GLOW], [box(0.03, 0.1, 0.03, 0, 0.05), BK]]],
  ['ライトバー', 0xfff0c8, () => [[box(1.1, 0.11, 0.09, 0, 0.12), BK], [box(1.04, 0.065, 0.02, 0, 0.12, 0.045), null, GLOW], [box(0.04, 0.08, 0.05, 0.4, 0.035), BK], [box(0.04, 0.08, 0.05, -0.4, 0.035), BK]]],
  ['マフラー', 0xd8dade, () => [[at(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 20, 1, true), 0, 0.08, 0, PI / 2), null, 1], [cyl(0.06, 0.06, 0.4, 0, 0.08, 0.03, PI / 2), BK], [at(new THREE.TorusGeometry(0.067, 0.009, 8, 24), 0, 0.08, -0.25), null, 1]]],
  ['煙突', 0xd8dade, () => [[cyl(0.06, 0.06, 0.8, 0, 0.4), null, 1], [cyl(0.085, 0.085, 0.36, 0, 0.3), ST], [cyl(0.05, 0.05, 0.012, 0, 0.8), BK]]],
  ['ロケット', 0xf2efe6, () => [[cyl(0.14, 0.14, 0.9, 0, 0.17, 0, PI / 2)], [cone(0.14, 0.32, 0, 0.17, 0.61, PI / 2), 0xc4161c], [cyl(0.15, 0.1, 0.16, 0, 0.17, -0.52, PI / 2), ST, 1], ...[0, 1, 2].map((k) => [flat([[0.13, 0.12], [0.13, -0.2], [0.34, -0.26], [0.34, -0.12]], 0.02, 0, 0, 0, PI / 2, 0, k * PI * 2 / 3 + PI / 2).translate(0, 0.17, -0.3), 0xc4161c])]],
  ['角', 0xf2efe6, () => [[at(new THREE.TorusGeometry(0.34, 0.05, 10, 16, 0.9), -0.34, 0.02, 0)], [cone(0.05, 0.18, -0.34 + Math.cos(0.98) * 0.34 - 0.06, 0.02 + Math.sin(0.98) * 0.34 + 0.03, 0, 0, 0, 0.95)]]],
  ['星', 0xffd23c, () => [[flat(star(5, 0.22, 0.095), 0.06, 0, 0.2)]]],
  ['ハート', 0xff2a6a, () => [[flat(heart(), 0.08, 0, 0.21)]]],
  ['王冠', 0xe8b23a, () => [[at(new THREE.CylinderGeometry(0.22, 0.2, 0.14, 24), 0, 0.07), null, 1], ...Array.from({ length: 8 }, (_, k) => [cone(0.06, 0.16, Math.cos(k * PI / 4) * 0.18, 0.2, Math.sin(k * PI / 4) * 0.18), null, 1]), ...Array.from({ length: 4 }, (_, k) => [sph(0.028, Math.cos(k * PI / 2) * 0.215, 0.08, Math.sin(k * PI / 2) * 0.215), 0xc01c3a])]],
  ['アヒル', 0xffd21c, () => [[sph(1).scale(0.2, 0.15, 0.28).translate(0, 0.14, 0)], [sph(0.13, 0, 0.35, 0.15)], [cone(0.07, 0.14, 0, 0.1, -0.29, -0.9)], [sph(1).scale(0.07, 0.025, 0.08).translate(0, 0.33, 0.29), 0xff7a1a], [sph(0.022, 0.06, 0.39, 0.25), BK], [sph(0.022, -0.06, 0.39, 0.25), BK]]],
  ['ネコ耳', BK, () => [[at(new THREE.ConeGeometry(0.16, 0.3, 4).rotateY(PI / 4).scale(1, 1, 0.4), 0, 0.15)], [at(new THREE.ConeGeometry(0.1, 0.19, 4).rotateY(PI / 4).scale(1, 1, 0.3), 0, 0.11, 0.045), 0xf08aa8]]],
  ['旗', 0xc4161c, () => [[cyl(0.01, 0.012, 1.2, 0, 0.6), ST], [box(0.012, 0.28, 0.46, 0, 1.05, -0.24)], [sph(0.022, 0, 1.21), 0xe8b23a]]],
  ['タイヤ', BK, () => [[at(new THREE.TorusGeometry(0.24, 0.085, 12, 30), 0, 0.085, 0, PI / 2)], [cyl(0.17, 0.17, 0.09, 0, 0.085), ST, 1], [cyl(0.05, 0.05, 0.12, 0, 0.085), BK]]],
  ['スピーカー', BK, () => [[box(0.42, 0.6, 0.34, 0, 0.3)], [cyl(0.15, 0.15, 0.02, 0, 0.2, 0.172, PI / 2), ST], [cone(0.13, 0.05, 0, 0.2, 0.17, -PI / 2), 0x2b2d31], [cyl(0.075, 0.075, 0.02, 0, 0.46, 0.172, PI / 2), ST]]],
  ['プロペラ', 0xffd23c, () => [[cyl(0.02, 0.02, 0.3, 0, 0.15), ST], [box(0.62, 0.015, 0.1, 0, 0.3, 0, 0.15)], [sph(0.045, 0, 0.31), 0xc4161c]]],
  ['トゲの列', 0xd8dade, () => Array.from({ length: 5 }, (_, k) => [cone(0.045, 0.24, 0, 0.12, (k - 2) * 0.13), null, 1])],
  ['翼', 0xf2efe6, () => Array.from({ length: 6 }, (_, k) => { const l = 0.95 - k * 0.11, a = 0.95 - k * 0.24; return [sph(1).scale(l / 2, 0.02, 0.085).rotateZ(a).translate(Math.cos(a) * l / 2, 0.06 + Math.sin(a) * l / 2, -k * 0.05)]; })],
];
export const PA_MAT = ['ツヤ', '金属', '光る', '車体と同じ'];
let mats = null;
const mat = (i, paint) => { mats ||= [new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 1, side: THREE.DoubleSide }), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide })]; return i === 3 ? paint : mats[i]; };
// 裏返し（左右の対）: 面の向きも直す
const flip = (g) => { const o = g.index ? g.toNonIndexed() : g.clone(); for (const n of ['position', 'normal', 'uv']) { const a = o.attributes[n]; if (!a) continue; const s = a.itemSize, d = a.array; for (let i = 0; i < d.length; i += s * 3) for (let k = 0; k < s; k++) { const t = d[i + s + k]; d[i + s + k] = d[i + s * 2 + k]; d[i + s * 2 + k] = t; } } return o; };
const _e = new THREE.Euler(), _q = new THREE.Quaternion();
export const partQuat = (o) => _q.setFromEuler(_e.set(o.rx * D2R, o.ry * D2R, o.rz * D2R));
export function buildFree(str, paint) {
  const B = [[], [], [], []], MX = new THREE.Matrix4().makeScale(-1, 1, 1);
  for (const o of readPa(str)) {
    const P = PARTS[o.t]; if (!P) continue;
    const s = o.s / 100, m = new THREE.Matrix4().compose(new V(o.x / 100, o.y / 100, o.z / 100), partQuat(o), new V(s * o.sx / 100, s * o.sy / 100, s * o.sz / 100));
    for (const [geo, fix, fm] of P[2]()) {
      const k = fix !== undefined && fix !== null ? (fm || 0) : o.m || fm || 0, color = new THREE.Color(fix ?? (o.c >= 0 ? o.c : P[1])); if (k === GLOW) color.multiplyScalar(2.6);
      B[k].push({ geo, matrix: m, color });
      if (o.mi) B[k].push({ geo: flip(geo), matrix: MX.clone().multiply(m), color });
    }
  }
  const out = [];
  B.forEach((L, k) => { if (!L.length) return; const g = mergeParts(L, k !== 3); for (const it of L) it.geo.dispose(); const me = new THREE.Mesh(g, mat(k, paint)); me.castShadow = k !== GLOW; me.receiveShadow = true; me.userData.own = true; me.userData.free = true; out.push(me); });
  return out;
}

// ---------------------------------------------------------------- ステッカー
// 絵の並び（2 × 2）: 左の面・上 / 右の面・前と後ろ。塗装のシェーダーが、面の向きで選んで貼る（tuneparts.js）
const P2 = (x, pts) => { x.beginPath(); pts.forEach(([a, b], i) => x[i ? 'lineTo' : 'moveTo'](a, b)); x.closePath(); };
const circ = (x, a, b, r) => { x.moveTo(a + r, b); x.arc(a, b, r, 0, PI * 2); };
// 高さ 1・まん中が原点・右が車の前・下が +
export const DECALS = [
  ['文字', null],
  ['丸', (x) => { x.beginPath(); circ(x, 0, 0, 0.5); }], ['四角', (x) => { x.beginPath(); x.rect(-0.5, -0.5, 1, 1); }], ['三角', (x) => P2(x, [[0, -0.5], [0.55, 0.45], [-0.55, 0.45]])],
  ['星', (x) => P2(x, star(5, 0.5, 0.2).map(([a, b]) => [a, -b]))], ['ハート', (x) => P2(x, heart().map(([a, b]) => [a * 2.5, -b * 2.5]))],
  ['輪', (x) => { x.beginPath(); x.arc(0, 0, 0.5, 0, PI * 2); x.moveTo(0.34, 0); x.arc(0, 0, 0.34, 0, PI * 2, true); }],
  ['矢印', (x) => P2(x, [[-0.6, -0.17], [0.05, -0.17], [0.05, -0.45], [0.65, 0], [0.05, 0.45], [0.05, 0.17], [-0.6, 0.17]])],
  ['稲妻', (x) => P2(x, [[0.12, -0.5], [-0.34, 0.08], [-0.04, 0.08], [-0.16, 0.5], [0.34, -0.12], [0.04, -0.12], [0.3, -0.5]])],
  ['炎', (x) => { x.beginPath(); x.moveTo(0.75, -0.4); x.bezierCurveTo(0.1, -0.5, -0.1, -0.2, -0.75, -0.46); x.bezierCurveTo(-0.3, -0.2, -0.2, -0.14, -0.1, -0.1); x.bezierCurveTo(-0.4, -0.12, -0.6, -0.1, -1, 0.02); x.bezierCurveTo(-0.5, 0, -0.35, 0.06, -0.15, 0.1); x.bezierCurveTo(-0.4, 0.12, -0.5, 0.25, -0.8, 0.46); x.bezierCurveTo(-0.2, 0.25, 0.1, 0.5, 0.75, 0.4); x.closePath(); }],
  ['帯', (x) => { x.beginPath(); x.rect(-2, -0.5, 4, 1); }], ['斜めの帯', (x) => P2(x, [[-0.2, -0.5], [0.6, -0.5], [0.2, 0.5], [-0.6, 0.5]])],
  ['チェッカー', (x) => { x.beginPath(); for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) x.rect(-1 + i * 0.25, -0.5 + j * 0.25, 0.25, 0.25); }],
  ['六角形', (x) => P2(x, Array.from({ length: 6 }, (_, k) => [Math.cos(k * PI / 3) * 0.5, Math.sin(k * PI / 3) * 0.5]))],
  ['肉球', (x) => { x.beginPath(); x.ellipse(0, 0.18, 0.28, 0.23, 0, 0, PI * 2); for (const [a, b] of [[-0.36, -0.06], [-0.14, -0.28], [0.14, -0.28], [0.36, -0.06]]) { x.moveTo(a + 0.1, b); x.ellipse(a, b, 0.1, 0.14, 0, 0, PI * 2); } }],
  ['花', (x) => { x.beginPath(); for (let k = 0; k < 6; k++) circ(x, Math.cos(k * PI / 3) * 0.3, Math.sin(k * PI / 3) * 0.3, 0.19); circ(x, 0, 0, 0.16); }],
  ['爆発', (x) => P2(x, star(12, 0.5, 0.3))],
  ['目', (x) => { x.beginPath(); x.moveTo(-0.7, 0.1); x.quadraticCurveTo(0, -0.75, 0.7, -0.2); x.quadraticCurveTo(0.2, 0.55, -0.7, 0.1); x.moveTo(0.33, -0.08); x.arc(0.12, -0.08, 0.21, 0, PI * 2, true); }],
  ['牙の口', (x) => { const n = 9, a = [], b = []; for (let i = 0; i <= n * 2; i++) { const u = i / (n * 2), X = -1 + u * 2, c = 0.42 * Math.sin(u * PI); a.push([X, -c + (i % 2 ? 0.26 * Math.sin(u * PI) : 0)]); b.push([X, c - (i % 2 ? 0.26 * Math.sin(u * PI) : 0)]); } P2(x, [...a, ...b.reverse()]); }],
  ['しぶき', (x) => { x.beginPath(); circ(x, 0, 0, 0.26); for (let k = 0; k < 17; k++) { const a = k * 2.4, d = 0.24 + (k * 37 % 17) / 17 * 0.24; circ(x, Math.cos(a) * d, Math.sin(a) * d, 0.035 + (k * 53 % 11) / 11 * 0.07); } }],
];
export const DK_FACE = ['左右の横', '左だけ', '右だけ', '上', '前', '後ろ', '底'], DK_FONT = ['太字', '斜め', '明朝', '丸文字'];
const FONT = ['900 1em sans-serif', 'italic 900 1em sans-serif', '900 1em "Yu Mincho", "Hiragino Mincho ProN", serif', '900 1em "M PLUS Rounded 1c", "Hiragino Maru Gothic ProN", "HGMaruGothicMPRO", sans-serif'];
// 車の大きさ: [前後のまん中, 前後の半分, 左右の半分, 高さ]
export const decalBox = (g, S, top) => [(S.zF + S.zR) / 2, (S.zF - S.zR) / 2 + 0.05, g.W / 2 + 0.05, top + 0.05];
const hexs = (c) => '#' + (c & 0xffffff).toString(16).padStart(6, '0');
export function paintDecals(str, box, cv) {
  const small = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, U = small ? 256 : 512, list = readDk(str), rows = list.some((o) => o.f === 6) ? 3 : 2; // 底に貼ったときだけ、絵の下に欄を 1 段足す
  if (!cv || cv.height !== U * rows) { cv = document.createElement('canvas'); cv.width = U * 4; cv.height = U * rows; }
  const x = cv.getContext('2d'), [cz, hl, hw, H] = box; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height); x.lineJoin = 'round';
  // o: 1 枚、cell: 絵の中の [x, y, 幅]、(u, v): 面の中の位置 0〜1、(w, h): 面の大きさ m、mir: 進む向きが左
  const one = (o, cx, cy, cw, u, v, w, h, mir) => {
    const D = DECALS[o.t]; if (!D) return;
    x.save(); x.beginPath(); x.rect(cx + 2, cy + 2, cw - 4, U - 4); x.clip(); x.translate(cx + u * cw, cy + v * U); x.scale(cw / w, U / h);
    const s = o.s / 100; x.rotate((mir ? -1 : 1) * o.r * D2R); x.scale(s * o.a / 100 * (mir && D[1] ? -1 : 1), s); x.fillStyle = hexs(o.c); x.strokeStyle = hexs(o.o < 0 ? 0 : o.o); x.lineWidth = 0.12;
    if (D[1]) { D[1](x); if (o.o >= 0) x.stroke(); x.fill(); }
    else { const t = o.tx || '文字'; x.scale(0.01, 0.01); x.font = FONT[o.fo].replace('1em', '100px'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 14; if (o.o >= 0) x.strokeText(t, 0, 4); x.fillText(t, 0, 4); }
    x.restore();
  };
  for (const o of list) {
    const X = o.x / 100, Y = o.y / 100, L = hl * 2, W = hw * 2, v = (H - Y) / H;
    if (o.f === 0 || o.f === 1) one(o, 0, 0, U * 2, (cz + hl - X) / L, v, L, H, true);
    if (o.f === 0 || o.f === 2) one(o, 0, U, U * 2, (X - cz + hl) / L, v, L, H, false);
    if (o.f === 3) one(o, U * 2, 0, U * 2, (X - cz + hl) / L, (hw - Y) / W, L, W, false);
    if (o.f === 6) one(o, 0, U * 2, U * 2, (X - cz + hl) / L, (hw + Y) / W, L, W, false); // 下から見た向き
    if (o.f === 4) one(o, U * 2, U, U, (X + hw) / W, v, W, H, false);
    if (o.f === 5) one(o, U * 3, U, U, (hw - X) / W, v, W, H, false);
  }
  return cv;
}
export function decalTexture(cv) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true; t.anisotropy = 8; return t; }
