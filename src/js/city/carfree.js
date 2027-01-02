// 自由に置く部品（mods.pa）とステッカー（mods.dk）。どちらも 1 個ずつを数字の並びにした短い文字列で持つ（保存・通信・比べるのが楽）
// 部品はまとめて 1 台あたり最大 4 枚の形に、ステッカーは 1 枚の絵に焼いて塗装の中で貼る。いくつ付けても描く手間はほとんど増えない
import * as THREE from 'three';
import { mergeParts } from './carmodel.js';

const PI = Math.PI, V = THREE.Vector3, D2R = PI / 180;
export const MAX_PA = 40, MAX_DK = 30, PA_YEN = 800, DK_YEN = 300, PO_YEN = 500;
// 元から付いている物を動かす量（mods.hp）。b: 物の番号（tuning.js の GONE と同じ。13 は前のウィンカー、15 は後ろのウィンカー）
export const PO_F = [['b', 0, 15, 0], ['x', -600, 600, 0], ['y', -400, 900, 0], ['z', -1200, 1200, 0], ['s', 20, 1000, 100], ['rx', -180, 180, 0], ['ry', -180, 180, 0], ['rz', -180, 180, 0]];
// ---------------------------------------------------------------- 文字列 ⇔ 一覧
// [キー, 最小, 最大, 初め]。長さは cm、角度は度、大きさは %
export const PA_F = [['t', 0, 25, 0], ['x', -600, 600, 0], ['y', -50, 900, 130], ['z', -1200, 1200, 0], ['rx', -180, 180, 0], ['ry', -180, 180, 0], ['rz', -180, 180, 0], ['s', 10, 1000, 100], ['sx', 10, 800, 100], ['sy', 10, 800, 100], ['sz', 10, 800, 100], ['c', -1, 0xffffff, -1], ['m', 0, 4, 0], ['mi', 0, 1, 0], ['pm', 0, 100, 10], ['pe', 0, 100, 0], ['pr', 0, 100, 30]]; // pm・pe・pr: m が 4 のときの MER
// 条件で変わる部品: k 条件（COND）、kv 速度のしきい値 km/h、kt 変わる時間（0.1 秒）、d〜 条件のときの変化（ふだんの値に足す分）
export const DYN = ['x', 'y', 'z', 'rx', 'ry', 'rz', 's', 'sx', 'sy', 'sz', 'pm', 'pe', 'pr'];
export const COND = ['なし', '速度が出たとき', 'ブレーキ', 'アクセル', 'バック', 'ライト点灯', 'ニトロ', '左に曲がる', '右に曲がる', '空中', '左ウィンカー', '右ウィンカー', 'クラクション', 'サイドブレーキ', '自分が乗っているとき'];
PA_F.push(['k', 0, COND.length - 1, 0], ['kv', 5, 400, 80], ['kt', 0, 50, 5], ...DYN.map((k) => { const [, lo, hi] = PA_F.find((f) => f[0] === k); return ['d' + k, lo - hi, hi - lo, 0]; }));
// 条件のときの値（ふだんの値＋変化）
export const alt = (o) => { const r = { ...o }; for (const k of DYN) { const [, lo, hi] = PA_F.find((f) => f[0] === k); r[k] = Math.max(lo, Math.min(hi, o[k] + o['d' + k])); } return r; };
export const DK_F = [['t', 0, 19, 0], ['f', 0, 6, 0], ['x', -1200, 1200, 0], ['y', -400, 900, 70], ['s', 3, 600, 40], ['a', 10, 800, 100], ['r', -180, 180, 0], ['c', 0, 0xffffff, 0xffffff], ['o', -1, 0xffffff, -1], ['fo', 0, 3, 0],
  // 文字（tx）のあとに続く分。p: 貼る相手（0 車体、1〜 自由パーツの番号）。lx〜lz: 部品の中の位置 mm、na・ne: 面の向き（度）。m が 1 なら自分で決めた MER
  ['p', 0, 40, 0], ['lx', -3000, 3000, 0], ['ly', -3000, 3000, 0], ['lz', -3000, 3000, 0], ['na', -180, 180, 0], ['ne', -90, 90, 0], ['m', 0, 1, 0], ['pm', 0, 100, 10], ['pe', 0, 100, 0], ['pr', 0, 100, 30]];
const TXI = 10; // 文字が入る番号（前の版で保存した文字列も読めるように、動かさない）
export const cleanText = (s) => (typeof s === 'string' ? Array.from(s.replace(/[^\p{L}\p{N} ・ー\-!?！？♪★☆♥.&#+]/gu, '')).slice(0, 14).join('') : '');
const read = (str, F, max, text) => {
  if (typeof str !== 'string' || !str) return [];
  return str.slice(0, 12000).split(';').slice(0, max).filter(Boolean).map((e) => {
    const a = e.split(','), o = {};
    F.forEach(([k, lo, hi, d], i) => { const e = a[text && i >= TXI ? i + 1 : i], v = e === '' || e === undefined ? d : Number(e); o[k] = Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d; });
    if (text) o.tx = cleanText(a[TXI]); return o;
  });
};
const write = (L, F, text) => L.map((o) => { const a = F.map(([k, , , d]) => (o[k] === d || o[k] === undefined ? '' : o[k])); if (text) a.splice(TXI, 0, o.tx || ''); return a.join(','); }).map((s) => s.replace(/,+$/, '') || '0').join(';');
export const readPa = (s) => read(s, PA_F, MAX_PA), writePa = (L) => write(L, PA_F), readDk = (s) => read(s, DK_F, MAX_DK, true), writeDk = (L) => write(L, DK_F, true);
export const cleanPa = (s) => writePa(readPa(s)), cleanDk = (s) => writeDk(readDk(s));
export const readPo = (s) => read(s, PO_F, 16), writePo = (L) => write([...new Map(L.map((o) => [o.b, o])).values()].filter((o) => PO_F.some(([k, , , d]) => k !== 'b' && o[k] !== d)).sort((a, b) => a.b - b.b), PO_F), cleanPo = (s) => writePo(readPo(s));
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
export const PA_MAT = ['ツヤ', '金属', '光る', '車体と同じ', '自分で決める（MER）'];
// 1 個ごとに違う質感でも 1 回で描けるように、M・E・R は頂点に持たせる
function merMat() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), U = m.userData.mu = { uMk: { value: 0 }, uM2: { value: new THREE.Vector3() } }; // uMk・uM2: 条件で変わる部品の、変わったあとの質感と割合
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aMer; varying vec3 vMer; uniform float uMk; uniform vec3 uM2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMer = mix(aMer, uM2, uMk);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMer;').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = max(vMer.z, 0.02);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vMer.x;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vMer.y * 2.2;');
  };
  m.customProgramCacheKey = () => 'free-mer'; return m;
}
let mats = null;
const mat = (i, paint) => { mats ||= [new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide }), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 1, side: THREE.DoubleSide }), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }), null, merMat()]; return i === 3 ? paint : mats[i]; };
// 裏返し（左右の対）: 面の向きも直す
const flip = (g) => { const o = g.index ? g.toNonIndexed() : g.clone(); for (const n of ['position', 'normal', 'uv']) { const a = o.attributes[n]; if (!a) continue; const s = a.itemSize, d = a.array; for (let i = 0; i < d.length; i += s * 3) for (let k = 0; k < s; k++) { const t = d[i + s + k]; d[i + s + k] = d[i + s * 2 + k]; d[i + s * 2 + k] = t; } } return o; };
const _e = new THREE.Euler(), _q = new THREE.Quaternion();
export const partQuat = (o) => _q.setFromEuler(_e.set(o.rx * D2R, o.ry * D2R, o.rz * D2R));
export function buildFree(str, paint) {
  const own = [], B = [[], [], [], [], []], MX = new THREE.Matrix4().makeScale(-1, 1, 1);
  let no = 0;
  for (const o of readPa(str)) {
    const i = no++, P = PARTS[o.t]; if (!P) continue;
    const s = o.s / 100, m = new THREE.Matrix4().compose(new V(o.x / 100, o.y / 100, o.z / 100), partQuat(o), new V(s * o.sx / 100, s * o.sy / 100, s * o.sz / 100));
    const D = o.k ? [[], [], [], [], []] : null; // 条件で動く部品は、まとめずに自分の座標の形のまま持つ
    for (const [geo, fix, fm] of P[2]()) {
      const fx = fix !== undefined && fix !== null, k = o.m === 4 ? (fx && fm === GLOW ? GLOW : 4) : fx ? (fm || 0) : o.m || fm || 0, mer = [o.pm / 100, o.pe / 100, o.pr / 100], color = new THREE.Color(fix ?? (o.c >= 0 ? o.c : P[1])); if (k === GLOW) color.multiplyScalar(2.6);
      if (D) { D[k].push({ geo, color, mer }); continue; }
      B[k].push({ geo, matrix: m, color, mer, i, mi: false });
      if (o.mi) B[k].push({ geo: flip(geo), matrix: MX.clone().multiply(m), color, mer, i, mi: true });
    }
    if (D) D.forEach((L, k) => {
      if (!L.length) return;
      const g = mergeParts(L, k !== 3), n = g.attributes.position.count; if (k === 4) g.setAttribute('aMer', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => L[0].mer).flat(), 3)); for (const it of L) it.geo.dispose();
      const mt = k === 4 ? merMat() : k === 3 ? plain(paint) : mat(k, paint);
      for (const mi of o.mi ? [1, -1] : [1]) { const me = new THREE.Mesh(g, mt); me.castShadow = k !== GLOW; me.receiveShadow = true; Object.assign(me.userData, { own: true, free: true, ownMat: k > 2, rng: [[0, n, i, mi < 0]], pc: [i, mi] }); own.push(me); }
    });
  }
  const out = [];
  B.forEach((L, k) => { if (!L.length) return; let n0 = 0; const rng = L.map((it) => { const n = (it.geo.index || it.geo.attributes.position).count, r = [n0, n0 += n, it.i, it.mi]; return r; }), g = mergeParts(L, k !== 3); if (k === 4) g.setAttribute('aMer', new THREE.Float32BufferAttribute(L.flatMap((it) => Array.from({ length: (it.geo.index || it.geo.attributes.position).count }, () => it.mer).flat()), 3)); for (const it of L) it.geo.dispose(); const me = new THREE.Mesh(g, mat(k, paint)); me.castShadow = k !== GLOW; me.receiveShadow = true; me.userData.own = true; me.userData.free = true; me.userData.rng = rng; out.push(me); });
  return out.concat(own);
}
// 塗装と同じ色・質感で、模様やステッカーの仕組みを持たない材質
function plain(p) { const u = p.userData; p.userData = {}; const m = p.clone(); p.userData = u; return m; }
// ---------------------------------------------------------------- 条件で変わる部品を動かす
export const RIDE = { car: null }; // 自分が乗っている車（main.js が入れる）
// いまの車の状態 → 条件ごとの旗（COND の番号のビット）。オンラインの相手の車は、持ち主が送ってきた旗を使う
export function condBits(c) {
  if (c.remote) return c._cb | 0;
  const I = c.input || {}, W = c.wheels || [], bl = c.blink || 0; let b = 0; const on = (n, v) => { if (v) b |= 1 << n; };
  on(2, c.brake > 0.05); on(3, c.throttle > 0.05 && c.gear !== -1); on(4, c.gear === -1); on(5, c.lights); on(6, c.nosFire || c.nitroK > 0); on(7, I.steer < -0.3); on(8, I.steer > 0.3);
  on(9, W.length && !W.some((w) => w.contact)); on(10, bl === -1 || bl === 2); on(11, bl === 1 || bl === 2); on(12, c._honked && RIDE.car === c); on(13, c.hand > 0.1); on(14, RIDE.car === c); return b;
}
const pose = (o) => { const s = o.s / 100; return { p: new V(o.x / 100, o.y / 100, o.z / 100), q: partQuat(o).clone(), s: new V(s * o.sx / 100, s * o.sy / 100, s * o.sz / 100), m: new V(o.pm / 100, o.pe / 100, o.pr / 100) }; };
// 部品（とその上のステッカー）の形を受け取って、動く部品の一覧を作る
export function linkCond(car, pa, list, paint) {
  const by = new Map(), P = readPa(pa), T = car._pcT || (car._pcT = {});
  for (const me of list) if (me.userData.pc) {
    const [i, mi] = me.userData.pc, o = P[i]; let e = by.get(i);
    if (!e) { const B = alt(o); by.set(i, e = { i, o, a: pose(o), b: pose(B), L: [], t: T[i] || 0, d: -1, pt: null }); }
    me.matrixAutoUpdate = false; e.L.push([me, mi]); if (o.m === 3 && !me.userData.ownMap) e.pt = [me.material, paint];
    const mu = !me.userData.ownMap && me.material.userData.mu; if (mu) { mu.uM2.value.copy(e.b.m); e.mu = mu; }
  }
  car._pc = by.size ? [...by.values()] : null; car._pcN = 0; if (car._pc) tickCond(car);
}
const _pv = new V(), _pq = new THREE.Quaternion(), _ps = new V(), _pm = new THREE.Matrix4(), MIR = new THREE.Matrix4().makeScale(-1, 1, 1);
export function tickCond(car) {
  const L = car._pc; if (!L) return;
  const now = performance.now(), dt = Math.min(0.1, Math.max(0, now - (car._pcN || now)) / 1000); car._pcN = now;
  const ed = car._pcEd && car._pcEd(), b = ed ? 0 : condBits(car), v = (car.remote ? car.speed : Math.abs(car.vf || 0)) * 3.6; // ed: 改造の画面で見ている状態
  for (const e of L) {
    const o = e.o, on = ed ? ed.i === e.i && ed.on : o.k === 1 ? v > o.kv - (e.on ? 3 : 0) : !!(b >> o.k & 1); e.on = on;
    const g = on ? 1 : 0; if (e.t !== g) { const s = o.kt ? dt / (o.kt / 10) : 1; e.t = g > e.t ? Math.min(1, e.t + s) : Math.max(0, e.t - s); car._pcT[e.i] = e.t; }
    if (e.pt) { const [m, p] = e.pt; m.color.copy(p.color); m.emissive.copy(p.emissive); m.emissiveIntensity = p.emissiveIntensity; m.metalness = p.metalness; m.roughness = p.roughness; }
    if (e.d === e.t) continue; e.d = e.t;
    const k = e.t * e.t * (3 - 2 * e.t); _pm.compose(_pv.lerpVectors(e.a.p, e.b.p, k), _pq.slerpQuaternions(e.a.q, e.b.q, k), _ps.lerpVectors(e.a.s, e.b.s, k));
    for (const [me, mi] of e.L) { me.matrix.copy(_pm); if (mi < 0) me.matrix.premultiply(MIR); me.matrixWorldNeedsUpdate = true; }
    if (e.mu) e.mu.uMk.value = k;
  }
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
// 図形・文字 1 つを、いまの座標（高さ 1 ぶん）に描く。fl: 左右を裏返す
function glyph(x, o, fl, fill, line) {
  const D = DECALS[o.t]; x.scale(fl && D[1] ? -1 : 1, 1); x.fillStyle = fill; x.strokeStyle = line; x.lineWidth = 0.12;
  if (D[1]) { D[1](x); if (o.o >= 0) x.stroke(); x.fill(); }
  else { const t = o.tx || '文字'; x.scale(0.01, 0.01); x.font = FONT[o.fo].replace('1em', '100px'); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 14; if (o.o >= 0) x.strokeText(t, 0, 4); x.fillText(t, 0, 4); }
}
export const hasMer = (str) => readDk(str).some((o) => !o.p && o.m === 1);
// mer: 色のかわりに質感（赤 M・緑 E・青 R）を同じ並びで描く。上に重なったふつうのステッカーの所は消す
export function paintDecals(str, box, cv, mer) {
  const small = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, U = (small ? 256 : 512) / (mer ? 2 : 1), list = readDk(str).filter((o) => !o.p), rows = list.some((o) => o.f === 6) ? 3 : 2; // 底に貼ったときだけ、絵の下に欄を 1 段足す
  if (!cv || cv.height !== U * rows) { cv = document.createElement('canvas'); cv.width = U * 4; cv.height = U * rows; }
  const x = cv.getContext('2d'), [cz, hl, hw, H] = box; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height); x.lineJoin = 'round';
  // o: 1 枚、cell: 絵の中の [x, y, 幅]、(u, v): 面の中の位置 0〜1、(w, h): 面の大きさ m、mir: 進む向きが左
  const one = (o, cx, cy, cw, u, v, w, h, mir) => {
    const D = DECALS[o.t]; if (!D) return;
    x.save(); x.beginPath(); x.rect(cx + 2, cy + 2, cw - 4, U - 4); x.clip(); x.translate(cx + u * cw, cy + v * U); x.scale(cw / w, U / h);
    const s = o.s / 100, q = mer && `rgb(${[o.pm, o.pe, o.pr].map((v) => Math.round(v * 2.55)).join()})`; x.rotate((mir ? -1 : 1) * o.r * D2R); x.scale(s * o.a / 100, s);
    if (mer && o.m !== 1) x.globalCompositeOperation = 'destination-out';
    glyph(x, o, mir, q || hexs(o.c), q || hexs(o.o < 0 ? 0 : o.o));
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
export function decalTexture(cv, raw) { const t = new THREE.CanvasTexture(cv); if (!raw) t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true; t.anisotropy = 8; return t; }

// ---------------------------------------------------------------- 自由パーツに貼ったステッカー
// 部品の面のうち、ステッカーの四角に入る所だけを切り出して、少し浮かせて重ねる。何枚でも 1 台 1 回の描画
const DIR = (a, e, v = new V()) => v.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
const wide = (o) => { if (DECALS[o.t][1]) return 2.4; const x = (wide.x ||= document.createElement('canvas').getContext('2d')); x.font = FONT[o.fo].replace('1em', '100px'); return x.measureText(o.tx || '文字').width / 100 + 0.4; };
function clip(poly, k, lim, sg) { // poly の頂点: [x, y, z, nx, ny, nz, a, b, c]
  const out = [], f = (p) => sg * (lim - p[k]);
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], a = f(p), b = f(q); if (a >= 0) out.push(p); if ((a >= 0) !== (b >= 0)) { const t = a / (a - b); out.push(p.map((v, j) => v + (q[j] - v) * t)); } }
  return out;
}
function partDecalMat(map) {
  const m = merMat(), base = m.onBeforeCompile; m.map = map; m.vertexColors = false; m.transparent = true; m.depthWrite = false; m.side = THREE.FrontSide; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
  m.onBeforeCompile = (s) => { base(s); s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 dk = texture2D(map, vMapUv); diffuseColor = vec4(pow(clamp(dk.rgb / max(dk.a, 0.004), 0.0, 1.0), vec3(2.2)), dk.a); if (dk.a < 0.01) discard;'); };
  m.customProgramCacheKey = () => 'free-dk'; return m;
}
export function buildPartDecals(pa, dk) {
  const PL = readPa(pa), L = readDk(dk).filter((o) => o.p && PL[o.p - 1] && DECALS[o.t]); if (!L.length) return [];
  const small = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, n = Math.ceil(Math.sqrt(L.length)), size = (L.length === 1 ? 512 : 1024) / (small ? 2 : 1), cell = Math.floor(size / n), cv = document.createElement('canvas'); cv.width = cv.height = size;
  const BK2 = new Map(), x = cv.getContext('2d'), p = new V(), q = new V(), nn = new V(); x.lineJoin = 'round';
  L.forEach((o, i) => {
    const P = PL[o.p - 1], w = wide(o), h = 1.5, cx = i % n * cell, cy = Math.floor(i / n) * cell;
    x.save(); x.beginPath(); x.rect(cx + 2, cy + 2, cell - 4, cell - 4); x.clip(); x.translate(cx + cell / 2, cy + cell / 2); x.scale(cell / w, cell / h); glyph(x, o, false, hexs(o.c), hexs(o.o < 0 ? 0 : o.o)); x.restore();
    const s = P.s / 100, sv = new V(s * P.sx / 100, s * P.sy / 100, s * P.sz / 100), org = new V(P.x / 100, P.y / 100, P.z / 100), Q = partQuat(P).clone(), M = new THREE.Matrix4().compose(org, Q, sv);
    const geos = PARTS[P.t][2]().map(([g]) => { const r = (g.index ? g.toNonIndexed() : g).applyMatrix4(M); if (r !== g) g.dispose(); return r; });
    const C = new V(o.lx / 1000, o.ly / 1000, o.lz / 1000).multiply(sv).applyQuaternion(Q).add(org), N = DIR(o.na * D2R, o.ne * D2R).applyQuaternion(Q), U0 = (Math.abs(o.ne) > 70 ? new V(0, 0, 1) : new V(0, 1, 0)).applyQuaternion(Q), W = w * o.s / 100 * o.a / 100, H = h * o.s / 100, D = Math.max(0.06, Math.max(W, H) * 0.5), me = o.m === 1 ? [o.pm / 100, o.pe / 100, o.pr / 100] : [0.1, 0, 0.3];
    for (const mi of P.mi ? [1, -1] : [1]) {
      const key = P.k ? `${o.p - 1}:${mi}` : ''; if (!BK2.has(key)) BK2.set(key, { pos: [], nor: [], uv: [], mer: [], pc: P.k ? [o.p - 1, mi] : null, inv: P.k ? (mi < 0 ? MIR.clone().multiply(M) : M.clone()).invert() : null });
      const { pos, nor, uv, mer } = BK2.get(key);
      const c = C.clone(), d = N.clone(), up = U0.clone(); c.x *= mi; d.x *= mi; up.x *= mi; up.addScaledVector(d, -up.dot(d)).normalize();
      const rt = up.clone().cross(d), a = o.r * mi * D2R, u = rt.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, -Math.sin(a)), v = up.clone().multiplyScalar(Math.cos(a)).addScaledVector(rt, Math.sin(a)), fl = mi < 0 && DECALS[o.t][1];
      for (const g of geos) {
        const A = g.attributes.position, B = g.attributes.normal;
        for (let t = 0; t < A.count; t += 3) {
          let poly = []; nn.set(0, 0, 0);
          for (const j of mi > 0 ? [0, 1, 2] : [0, 2, 1]) { p.fromBufferAttribute(A, t + j); q.fromBufferAttribute(B, t + j); p.x *= mi; q.x *= mi; nn.add(q); const X = p.clone().sub(c); poly.push([p.x, p.y, p.z, q.x, q.y, q.z, X.dot(u) / W + 0.5, X.dot(v) / H + 0.5, X.dot(d)]); }
          if (nn.normalize().dot(d) < 0.08) continue;
          for (const [k, lim, sg] of [[6, 1, 1], [6, 0, -1], [7, 1, 1], [7, 0, -1], [8, D, 1], [8, -D, -1]]) if (poly.length) poly = clip(poly, k, lim, sg);
          for (let j = 1; j + 1 < poly.length; j++) for (const e of [poly[0], poly[j], poly[j + 1]]) { pos.push(e[0] + e[3] * 0.0015, e[1] + e[4] * 0.0015, e[2] + e[5] * 0.0015); nor.push(e[3], e[4], e[5]); uv.push((cx + (fl ? 1 - e[6] : e[6]) * cell) / size, 1 - (cy + (1 - e[7]) * cell) / size); mer.push(...me); }
        }
      }
    }
    for (const g of geos) g.dispose();
  });
  const mt = partDecalMat(decalTexture(cv, true)), out = [];
  for (const { pos, nor, uv, mer, pc, inv } of BK2.values()) {
  if (!pos.length) continue;
  const G = new THREE.BufferGeometry(); for (const [k, a, z] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['aMer', mer, 3]]) G.setAttribute(k, new THREE.Float32BufferAttribute(a, z));
  if (inv) G.applyMatrix4(inv); // 動く部品の上のものは、部品の座標で持って一緒に動かす
  const o = new THREE.Mesh(G, mt); o.receiveShadow = true; o.renderOrder = 1; Object.assign(o.userData, { own: true, ownMat: true, ownMap: true, free: true, ...(pc ? { pc } : null) }); out.push(o);
  }
  return out;
}
// 車の座標の点・面の向きを、部品の中の位置に直してステッカーに入れる
export function stickTo(o, P, i, p, n) {
  const s = P.s / 100, q = partQuat(P).clone().invert(), l = p.clone().sub(new V(P.x / 100, P.y / 100, P.z / 100)).applyQuaternion(q), m = n.clone().applyQuaternion(q), d = (v) => Math.round(v / D2R), c = (v) => Math.round(v * 1000);
  if (!o.p) { o.r = 0; o.f = 4; }
  o.p = i + 1; o.lx = c(l.x / (s * P.sx / 100)); o.ly = c(l.y / (s * P.sy / 100)); o.lz = c(l.z / (s * P.sz / 100)); o.ne = d(Math.asin(Math.max(-1, Math.min(1, m.y)))); o.na = Math.abs(o.ne) > 85 ? 0 : d(Math.atan2(m.x, m.z));
}
// 部品を選んだだけのとき: いちばん広い面のまん中に、収まる大きさで貼る
export function stickPart(o, P, i) {
  const s = P.s / 100, Q = partQuat(P).clone(), sv = new V(s * P.sx / 100, s * P.sy / 100, s * P.sz / 100), org = new V(P.x / 100, P.y / 100, P.z / 100), M = new THREE.Matrix4().makeScale(sv.x, sv.y, sv.z), L = PARTS[P.t][2]().map(([g]) => new THREE.Mesh(g.applyMatrix4(M), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))), bb = new THREE.Box3();
  for (const m of L) bb.expandByObject(m); const z = bb.getSize(new V()), c = bb.getCenter(new V()), out = new V(org.x, 0.9, org.z), ax = [[z.y * z.z, new V(1, 0, 0), z.y, z.z], [z.x * z.z, new V(0, 1, 0), z.z, z.x], [z.x * z.y, new V(0, 0, 1), z.y, z.x]].sort((a, b) => b[0] - a[0]), R = new THREE.Raycaster(); let hit = null;
  for (const [, d, h, w] of ax) { if (d.clone().applyQuaternion(Q).dot(out) < 0) d.negate(); R.set(c.clone().addScaledVector(d, 50), d.clone().negate()); hit = R.intersectObjects(L, false)[0]; if (hit) { hit = [hit.point, d, h, w]; break; } }
  if (!hit) hit = [c, ax[0][1], ax[0][2], ax[0][3]];
  for (const m of L) { m.geometry.dispose(); m.material.dispose(); }
  const keep = o.p; stickTo(o, P, i, hit[0].clone().applyQuaternion(Q).add(org), hit[1].clone().applyQuaternion(Q)); if (keep !== i + 1) o.s = Math.max(3, Math.round(Math.min(hit[2] * 60, hit[3] * 90 / wide(o) / (o.a / 100))));
}
