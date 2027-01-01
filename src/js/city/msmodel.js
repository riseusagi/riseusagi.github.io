// 追加の MS 7 機のモデル（読み込みと組み立て）。元のモデルはどれも CC BY 4.0（作者は MS_INFO）。骨への割り当て・軽量化・大きさ・形式を変更
// 単位 m・足の裏が原点・骨の中は -Z が前（F91 と同じ）
import { initClips } from './msclip.js';
import * as THREE from 'three';
import { addEyes } from './eyes.js';
import { msFog } from './materials.js';

const SK = 'https://sketchfab.com/3d-models/none-';
export const MS_INFO = {
  nu: { name: 'νガンダム', h: 22, by: 'JUSTGAME', url: SK + '9a25bd30a2f2425d9a118ca107da4dd0' },
  sinanju: { name: 'シナンジュ', h: 22.6, by: 'Mr.Kimono', url: SK + '01703db211c44aca8c378dd2f8296f94' },
  xi: { name: 'Ξガンダム', h: 26, by: 'Mr.Kimono', url: SK + '84ebc5ac5c8248a1b86a72ffd12b84d6' },
  god: { name: 'ゴッドガンダム', h: 16.6, by: 'JUSTGAME', url: SK + '4ace06209e3a4517ae60e34f6e0c01ff' },
  gouf: { name: 'グフカスタム', h: 18.2, by: 'Ryanwill679', url: SK + 'bbde710f82294133950139d80a32875f' },
  fau: { name: 'フルアーマー・ユニコーン', h: 19.7, by: 'JUSTGAME', url: SK + 'e1f5ecac3fb248edb3fca1e321d60e86' },
  acguy: { name: 'アッガイ', h: 19.2, by: 'JUSTGAME', url: SK + '9dec0ae9c174437abd4afd4b68635729' },
  zeta: { name: 'Ζガンダム', h: 19.85, by: '零出M子(LH/M.S.M.C)様', wp: { n: 'ハイパー・メガ・ランチャー', by: 'Kanin Pungeen', url: SK + '4c040c9c150844fa829ee7c8cf30172d' } },
  // vc: 絵を使わず、頂点の色で塗る機体。cheat: チートコードだけで出す（店で売らない・登録もできない）
  bigzam: { name: 'ビグ・ザム', h: 59.6, by: 'hkm', url: SK.replace('none-', 'big-zam-') + '158d5741f753467b8c78966f9696e546', vc: true, cheat: true },
  psycho: { name: 'サイコガンダム', h: 40, by: 'Atherin', from: '3D Warehouse', vc: true, cheat: true },
};
// hml: ハイパー・メガ・ランチャーをコードで装備しているか。その作者は、装備しているときだけ出す
export const msCredit = (I, hml) => I.from ? `3D モデル: ${I.by}（${I.from}・改変）` : I.wp ? !hml ? `3D モデル: ${I.by}` : `3D モデル: ${I.by}／${I.wp.n}:${I.wp.by}（CC BY 4.0・改変）` : `3D モデル: ${I.by}（CC BY 4.0・改変）`;
const cache = {};
// 盾が武器と一体の機体（グフの左腕のガトリング、フルアーマー・ユニコーンの両腕）: つながった部品ごとに調べて、盾の板だけを分ける。[骨, 盾か（y の上端, u の上端, v の上端）]
const SPLIT = { gouf: [['gat'], (y, u, v) => y > 1.9 && u < 0.5 && v > 0.73], fau: [['armsL', 'armsR'], (y, u, v) => v > 0.36] };
function splitShield(q, is) {
  const P = q.attributes.position, U = q.attributes.uv, X = q.index.array, id = new Map(), w = new Int32Array(P.count), up = [];
  for (let i = 0; i < P.count; i++) { const k = [P.getX(i), P.getY(i), P.getZ(i)].map((e) => Math.round(e * 50)).join(); let n = id.get(k); if (n === undefined) { id.set(k, n = up.length); up.push(n); } w[i] = n; }
  const f = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }, B = new Map(), on = [], off = [];
  for (let i = 0; i < X.length; i += 3) { const a = f(w[X[i]]); up[f(w[X[i + 1]])] = a; up[f(w[X[i + 2]])] = f(a); }
  for (let i = 0; i < X.length; i++) { const k = f(w[X[i]]); let b = B.get(k); if (!b) B.set(k, b = [-1e9, -1e9, -1e9]); b[0] = Math.max(b[0], P.getY(X[i])); b[1] = Math.max(b[1], U.getX(X[i])); b[2] = Math.max(b[2], U.getY(X[i])); }
  for (let i = 0; i < X.length; i += 3) (is(...B.get(f(w[X[i]]))) ? on : off).push(X[i], X[i + 1], X[i + 2]);
  return [off, on].map((L) => { const g = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'uv']) g.setAttribute(n, q.attributes[n]); g.setIndex(L); return g; });
}
// 盾を付ける・外す（こわれた盾）。変形する機体は、立ち姿・変形の途中・変形しきった姿の全部で外す
export function setShield(M, off) {
  off = !!off; if (!!M.noSh === off) return; M.noSh = off; for (const o of M.sh) o.visible = !off;
  const F = M.tf; if (!F) return; const w = F.wr.isMesh ? F.wr : F.wr.children[0]; F.wq ||= w.geometry; w.geometry = off ? M.wrN() : F.wq; const x = F.x; F.x = -1; morphMs(M, x);
}
export function loadMsAsset(k) {
  if (cache[k]) return cache[k];
  const base = new URL('./assets/', import.meta.url);
  const p = cache[k] = Promise.all([
    fetch(new URL(`ms_${k}.bin?v=${MS_INFO[k].vc ? 4 : 9}`, base)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }),
    MS_INFO[k].vc ? null : new THREE.TextureLoader().loadAsync(new URL(`ms_${k}.webp?v=5`, base).href),
  ]).then(([buf, tex]) => {
    if (!tex) return unpackV(buf, k);
    tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 8;
    const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n;
    if (head.parts) return { anim: head.anim && { ...head.anim, d: new Int16Array(buf, at + head.anim.o) }, k, h: head.h, bones: head.bones, tex, geo: [], ...unpack(head, buf, at) };
    const SP = SPLIT[k], geo = head.geo.flatMap((g) => {
      const q = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(new Float32Array(buf, at + g.o, g.v * 8), 8);
      q.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0)); q.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 3)); q.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 6));
      q.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, at + g.o + g.v * 32, g.i), 1));
      if (SP && SP[0].includes(g.b)) return splitShield(q, SP[1]).map((e, i) => ({ b: g.b, t: g.t, q: e, s: i }));
      return { b: g.b, t: g.t, q };
    });
    return { k, h: head.h, bones: head.bones, geo, tex };
  });
  p.catch(() => { delete cache[k]; });
  return p;
}
// 頂点の色で塗った機体（ビグ・ザム、サイコガンダム）（模様は貼らない）
function unpackV(buf, k) {
  const n = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n, c = new THREE.Color();
  const geo = (L) => { // 同じ骨の部品を 1 つにまとめる
    let V = 0, I = 0; for (const g of L) { V += g.v; I += g.i; } const p = new Float32Array(V * 3), m = new Float32Array(V * 3), q = new Float32Array(V * 3), x = new Uint32Array(I); let a = 0, b = 0;
    for (const g of L) {
      const P = new Uint16Array(buf, at + g.p, g.v * 3), N = new Int8Array(buf, at + g.n, g.v * 3), C = new Uint8Array(buf, at + g.c, g.v * 3), X = new Uint16Array(buf, at + g.x, g.i);
      for (let i = 0; i < g.v; i++) {
        const o = (a + i) * 3, e = i * 3; for (let j = 0; j < 3; j++) { p[o + j] = g.lo[j] + P[e + j] / 65535 * g.e; m[o + j] = N[e + j] / 127; }
        c.setRGB(C[e] / 255, C[e + 1] / 255, C[e + 2] / 255, THREE.SRGBColorSpace).toArray(q, o);
      }
      for (let i = 0; i < g.i; i++) x[b + i] = X[i] + a; a += g.v; b += g.i;
    }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(p, 3)); G.setAttribute('normal', new THREE.BufferAttribute(m, 3)); G.setAttribute('color', new THREE.BufferAttribute(q, 3)); G.setIndex(new THREE.BufferAttribute(x, 1)); return G;
  };
  const by = {}, src = H.geo || H.cp; for (const g of src) (by[g.b + (g.t ? '*' : '')] ||= []).push(g);
  const one = Object.values(by).map((L) => ({ b: L[0].b, t: L[0].t, q: geo(L) }));
  const A = { k, h: H.h, bones: H.bones, vc: true, meta: H.meta, geo: H.cp ? [] : one };
  if (H.cp) { A.wrN = () => A.wn ||= (() => { // 盾の無い、変形しきった姿（盾がこわれたときに初めて作る）
    const O = {}, L = A.cp.filter((g) => g.b !== 'shield' && !g.t), m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), p = [], n = [], c = [], x = []; for (const b of H.bones) O[b.n] = b.o;
    for (const g of L) {
      const o = (H.T - 1) * 7, k = g.k, a = p.length / 3, P = g.q.attributes.position, N = g.q.attributes.normal, C = g.q.attributes.color, I = g.q.index.array; q.set(k[o + 3], k[o + 4], k[o + 5], k[o + 6]); m.compose(v.set(k[o] + O[g.b][0], k[o + 1] + O[g.b][1], k[o + 2] + O[g.b][2]), q, one);
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m); p.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyQuaternion(q); n.push(v.x, v.y, v.z); c.push(C.getX(i), C.getY(i), C.getZ(i)); } for (const i of I) x.push(i + a);
    }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); G.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); G.setIndex(x); return G;
  })(); A.T = H.T; A.sp = H.sp; A.stand = one; A.cp = H.cp.map((g) => ({ b: g.b, t: g.t, h: g.h, k: new Float32Array(buf, at + g.k, H.T * 7), q: geo([g]) })); A.wr = H.wr.map((g) => ({ t: g.t, q: geo([g]) })); }
  return A;
}
// 可変機（Ζ）: 部品のまとまりごとに変形の動きを持つ。立ち姿は骨ごと、変形しきった姿は 1 つにまとめて描く（重くなるのは変形の間だけ）
function unpack(head, buf, at) {
  const O = {}, T = head.T, m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1); for (const b of head.bones) O[b.n] = b.o;
  const mk = (p, n, u, x) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.setIndex(new THREE.BufferAttribute(x, 1)); return g; };
  const join = (L) => { let a = 0, b = 0; for (const e of L) { a += e.p.length; b += e.x.length; } const p = new Float32Array(a), n = new Float32Array(a), u = new Float32Array(a / 3 * 2), x = new Uint32Array(b); let i = 0, k = 0; for (const e of L) { p.set(e.p, i); n.set(e.n, i); u.set(e.u, i / 3 * 2); for (let j = 0; j < e.x.length; j++) x[k + j] = e.x[j] + i / 3; i += e.p.length; k += e.x.length; } return mk(p, n, u, x); };
  const parts = head.parts.map((g) => {
    const a = new Uint16Array(buf, at + g.p, g.v * 3), b = new Uint8Array(buf, at + g.n, g.v * 3), c = new Uint16Array(buf, at + g.u, g.v * 2);
    return { b: g.b, p: Float32Array.from(a, (e, i) => g.lo[i % 3] + e / 65535 * g.e), n: Float32Array.from(b, (e) => (e - 127) / 127), u: Float32Array.from(c, (e) => e / 65535), x: new Uint16Array(buf, at + g.x, g.i), k: new Float32Array(buf, at + g.k, T * 7) };
  });
  const by = {}; for (const e of parts) (by[e.b] ||= []).push(e);
  const wr = (L) => L.map((e) => { // 変形しきった姿
    const o = (T - 1) * 7, k = e.k, p = new Float32Array(e.p.length), n = new Float32Array(p.length); q.set(k[o + 3], k[o + 4], k[o + 5], k[o + 6]); m.compose(v.set(k[o] + O[e.b][0], k[o + 1] + O[e.b][1], k[o + 2] + O[e.b][2]), q, one);
    for (let i = 0; i < p.length; i += 3) { v.fromArray(e.p, i).applyMatrix4(m).toArray(p, i); v.fromArray(e.n, i).applyQuaternion(q).toArray(n, i); } return { ...e, p, n };
  });
  let wn = null; const wrN = () => wn ||= join(wr(parts.filter((e) => e.b !== 'hml' && e.b !== 'shield')));
  return { T, wrN, stand: Object.entries(by).map(([b, L]) => ({ b, q: join(L) })), parts: parts.map((e) => ({ b: e.b, k: e.k, q: mk(e.p, e.n, e.u, e.x) })), wr: join(wr(parts.filter((e) => e.b !== 'hml'))), wh: join(wr(parts.filter((e) => e.b === 'hml'))) };
}
const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion();
// 変形: x 0 立ち姿 〜 1 ウェイブライダー
export function morphMs(M, x) {
  const F = M.tf; if (!F || F.x === x) return; F.x = x;
  const sh = (o) => !(M.noSh && o.userData.sh);
  for (const o of F.stand) o.visible = x <= 0 && sh(o); F.wr.visible = x >= 1; const on = x > 0 && x < 1;
  const f = Math.min(F.T - 1.001, Math.max(0, x * (F.T - 1))), i = Math.floor(f), t = f - i;
  for (const e of F.parts) { e.o.visible = on && sh(e.o); if (!on) continue; const k = e.k, a = i * 7, b = a + 7; e.o.position.set(k[a] + (k[b] - k[a]) * t, k[a + 1] + (k[b + 1] - k[a + 1]) * t, k[a + 2] + (k[b + 2] - k[a + 2]) * t); e.o.quaternion.copy(_q0.fromArray(k, a + 3)).slerp(_q1.fromArray(k, b + 3), t); }
}
// サイコガンダムの盾: 左の前腕に上半分、右の前腕に下半分。継ぎ目はどちらも拳の側にあり、拳を突き合わせると継ぎ目どうしが合わさって 1 枚になる
// x: 変形の進み具合、w: 盾の骨が「突き合わせた拳の前」（J）にある度合い。合体のあとは w が 0 へ戻り、左腕のいつもの位置へすべる
const _mA = new THREE.Matrix4(), _mB = new THREE.Matrix4(), _vA = new THREE.Vector3(), _vS = new THREE.Vector3(), ONE3 = new THREE.Vector3(1, 1, 1), ZERO3 = new THREE.Vector3(), _qI = new THREE.Quaternion();
const JX = new THREE.Vector3(0, 1, 0.3).normalize(), JY = new THREE.Vector3(-1, 0, 0), SJ = new THREE.Matrix4().makeBasis(JX, JY, JX.clone().cross(JY));
SJ.setPosition(new THREE.Vector3(0.38, -0.8, -0.08).applyMatrix4(SJ).negate().add(new THREE.Vector3(0, 27, -9)));
export function shieldDock(M, x, w) {
  const F = M.tf, B = M.bones, S = B.shield; if (!F || !F.sp) return; S.position.copy(S.userData.p0); S.quaternion.identity();
  if (!(w > 0) && !(x > 0 && x < F.sp)) return; M.root.updateMatrixWorld(true);
  if (w > 0) { _mA.copy(B.elbowL.matrixWorld).invert().multiply(B.root.matrixWorld).multiply(SJ).decompose(_vA, _q0, _vS); S.position.lerp(_vA, w); S.quaternion.slerp(_q0, w); S.updateMatrixWorld(true); }
  if (!(x > 0 && x < F.sp)) return;
  const u = Math.min(1, Math.max(0, (0.22 - x) / 0.14)), t = u * u * (3 - 2 * u), g = Math.min(1, x / 0.07), gap = 2.4 * g * g * t, i = Math.ceil(F.sp * (F.T - 1)) * 7;
  for (const e of F.parts) {
    if (!e.h) continue; _vA.fromArray(e.k, i); _q0.fromArray(e.k, i + 3);
    if (e.h === 1) _mA.compose(_vA.add(F.off ||= M.restOff('shield', 'elbowR')), _q0, ONE3).premultiply(B.elbowR.matrixWorld).premultiply(_mB.copy(S.matrixWorld).invert()).decompose(_vA, _q0, _vS); // 右腕に付いた姿を、盾の骨の座標で見る
    e.o.position.copy(_vA.lerp(ZERO3, t)); e.o.position.y += e.h === 1 ? -gap : gap; e.o.quaternion.copy(_q0.slerp(_qI, t));
  }
}
// 盾の合体の構え: 胸の前で両手の拳を突き合わせる。e: 腕の上がり具合 0〜1、gap: 拳のすき間、b: ふだんの姿勢からの混ぜ具合
export function fistPose(M, e, gap, b) {
  const B = M.bones, P = (n) => B[n].userData.p0, body = _fb.set(0, 0, 0); for (let g = B.body; g && g.userData.p0; g = g.parent) body.add(g.userData.p0);
  for (const s of [-1, 1]) {
    const c = s < 0 ? 'L' : 'R', A = B['arm' + c + '1'], E = B['elbow' + c], p1 = P('elbow' + c), tip = _f0.copy(P('hand' + c)).add(_f1.set(0, -3.8, 0)); // 拳の先
    const l1 = p1.length(), l2 = tip.length(), T = _f2.set(s * gap, 27, -9).sub(body).sub(P('arm' + c + '1')), d = Math.min(T.length(), (l1 + l2) * 0.995), h = T.normalize(), a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const pole = _f3.set(s, -0.45, 0.1); pole.addScaledVector(h, -pole.dot(h)).normalize(); const el = _f4.copy(h).multiplyScalar(a).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - a * a)));
    _q0.setFromUnitVectors(_f1.copy(p1).normalize(), _f5.copy(el).normalize()); // 肩
    const f = _f5.copy(h).multiplyScalar(d).sub(el).normalize(), f0 = tip.normalize(); // 前腕の向き。盾の付く外側は下へ向けて、拳が前から見えるようにする
    basis(_mB, f0, _f1.set(s, 0, 0)); basis(_mA, f, _f1.set(0, -1, -0.3)); _q1.setFromRotationMatrix(_mA.multiply(_mB.transpose())).premultiply(_q0.clone().invert());
    A.quaternion.slerp(_fq.identity().slerp(_q0, e), b); E.quaternion.slerp(_fq.identity().slerp(_q1, e), b); B['hand' + c].quaternion.slerp(_fq.identity(), b);
  }
}
const [_fb, _f0, _f1, _f2, _f3, _f4, _f5, _f6, _f7] = Array.from({ length: 9 }, () => new THREE.Vector3()), _fq = new THREE.Quaternion();
const basis = (m, f, n) => { const y = _f6.copy(n).addScaledVector(f, -n.dot(f)).normalize(); m.makeBasis(f, y, _f7.crossVectors(f, y)); };
// Ξ の変形（フライト・フォーム）: t 0 立ち姿 〜 1 飛行形態。肩アーマーが貝のように開いて水平になり、サーベルをたたみ、背中の翼が横へ広がり、すねの羽が下を向く
const _qx = new THREE.Quaternion(), _qz = new THREE.Quaternion(), X1 = new THREE.Vector3(1, 0, 0), Z1 = new THREE.Vector3(0, 0, 1);
const XW = [-1, 1].map((s) => { const h = new THREE.Vector3(s * 0.95, 0.06, 0.3).normalize(), y = new THREE.Vector3(0, 0.12, -0.98); y.addScaledVector(h, -y.dot(h)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(h), y, h)); });
export function morphXi(M, t) {
  if (M.xt === t) return; M.xt = t;
  const B = M.bones, e = (a, b) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
  const pl = e(0.2, 0.75), sb = e(0, 0.35), md = e(0.15, 0.55), wg = e(0.3, 0.9), wt = e(0.5, 1), fn = e(0, 0.5);
  for (const [i, s, d] of [[0, 'L', -1], [1, 'R', 1]]) {
    _qz.setFromAxisAngle(Z1, -0.16 * d * pl);
    B['xf' + s].quaternion.setFromAxisAngle(X1, 1.72 * pl).multiply(_qz); B['xr' + s].quaternion.setFromAxisAngle(X1, -1.3 * pl).multiply(_qz);
    B['xm' + s].quaternion.setFromAxisAngle(Z1, -0.62 * d * md); B['xb' + s].quaternion.setFromAxisAngle(Z1, -0.92 * d * sb);
    if (wg > 0 || M.xw) B['wing' + s].quaternion.identity().slerp(XW[i], wg); B['wt' + s].quaternion.setFromAxisAngle(X1, -0.62 * wt); B['xl' + s].quaternion.setFromAxisAngle(X1, 2.75 * fn);
  }
  M.xw = wg > 0;
}
// アッガイの爪: x 0 腕の中 〜 1 出しきった姿
export function clawMs(M, i, x) { const e = M.claws[i]; e.k = x; e.g.visible = x > 0.02; e.g.position.copy(e.c).addScaledVector(e.ax, -2.7 * (1 - x)); const r = 0.6 + 0.4 * Math.min(1, x * 1.6); e.g.scale.set(r, 1, r); }
export function buildMs(A) {
  const mat = A.vc ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 }) : new THREE.MeshStandardMaterial({ map: A.tex, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide });
  const glow = A.vc ? new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }) : new THREE.MeshStandardMaterial({ map: A.tex, emissiveMap: A.tex, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.5, side: THREE.DoubleSide });
  const root = new THREE.Group(), model = new THREE.Group(), bones = { root: new THREE.Group() }, at = { root: [0, 0, 0] };
  bones.root.userData.rest = bones.root.rotation.clone(); model.add(bones.root);
  for (const b of A.bones) {
    const g = bones[b.n] = new THREE.Group(), q = at[b.p]; at[b.n] = b.o; g.name = b.n; g.rotation.order = 'ZYX';
    g.position.set(b.o[0] - q[0], b.o[1] - q[1], b.o[2] - q[2]); g.userData.rest = g.rotation.clone(); g.userData.p0 = g.position.clone(); bones[b.p].add(g);
  }
  for (const g of A.geo) { const m = new THREE.Mesh(g.q, g.t ? glow : mat); m.castShadow = m.receiveShadow = true; bones[g.b].add(m); if (g.s || g.b === 'shield') m.userData.sh = true; }
  const M = { root, model, bones, mat, mats: [mat, glow], scale: 1, meta: A.meta }, k = A.k, z = A.h / 18;
  if (A.cp) { // サイコガンダムの変形: 立ち姿の部品がそれぞれ動いて、モビルフォートレスの形になる
    const add = (to, g) => { const m = new THREE.Mesh(g.q, g.t ? glow : mat); m.castShadow = m.receiveShadow = true; to.add(m); return m; }, wr = new THREE.Group(), wh = new THREE.Group(); bones.root.add(wr, wh);
    for (const g of A.wr) add(wr, g); M.tf = { x: -1, T: A.T, sp: A.sp, stand: A.stand.map((g) => add(bones[g.b], g)), parts: A.cp.map((g) => ({ o: add(bones[g.b], g), h: g.h, k: g.k })), wr, wh }; morphMs(M, 0);
    const O = (n) => A.bones.find((q) => q.n === n).o; M.restOff = (a, b) => new THREE.Vector3(...O(a)).sub(new THREE.Vector3(...O(b)));
  }
  if (A.parts) {
    const add = (b, q) => { const m = new THREE.Mesh(q, mat); m.castShadow = m.receiveShadow = true; bones[b].add(m); return m; };
    M.tf = { x: -1, T: A.T, stand: A.stand.map((g) => add(g.b, g.q)), parts: A.parts.map((g) => ({ o: add(g.b, g.q), k: g.k })), wr: add('root', A.wr), wh: add('root', A.wh) }; M.tf.wh.visible = false; initClips(M, A.anim); morphMs(M, 0);
  }
  if (M.tf) for (const o of bones.shield ? bones.shield.children : []) if (o.isMesh) o.userData.sh = true;
  M.sh = []; root.add(model); root.traverse((o) => { if (o.userData.sh) M.sh.push(o); }); M.wrN = A.wrN;
  if (k === 'acguy') { // 爪は収納式: 手のビーム砲だけ残し、6 本の爪を分けて腕の中へ引き込めるようにする
    M.claws = ['L', 'R'].map((s) => {
      const o = bones['claw' + s].children.find((e) => e.isMesh), q = o.geometry, P = q.attributes.position, X = q.index.array, d = s === 'R' ? 1 : -1, ax = new THREE.Vector3(0.4357 * d, -0.9001, 0), c = new THREE.Vector3(-0.16 * d, -0.08, 0), v = new THREE.Vector3();
      const core = (i) => { v.fromBufferAttribute(P, i).sub(c); return v.addScaledVector(ax, -v.dot(ax)).length() < 0.72; }, A = [], Z = [];
      for (let i = 0; i < X.length; i += 3) (core(X[i]) && core(X[i + 1]) && core(X[i + 2]) ? Z : A).push(X[i], X[i + 1], X[i + 2]);
      const sub = (L) => { const g = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'uv']) g.setAttribute(n, q.attributes[n]); g.setIndex(L); return g; };
      o.geometry = sub(Z); const g = new THREE.Group(), m = new THREE.Mesh(sub(A), o.material); m.castShadow = m.receiveShadow = true;
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ax); m.quaternion.copy(g.quaternion).invert(); m.position.copy(c).negate().applyQuaternion(m.quaternion); g.add(m); bones['claw' + s].add(g);
      return { g, ax, c, k: 0 };
    });
    clawMs(M, 0, 0); clawMs(M, 1, 0);
  }
  const part = (n, p, x, y, w, rx = 0) => { const g = bones[n] = new THREE.Group(); g.name = n; g.rotation.order = 'ZYX'; g.position.set(x, y, w); g.rotation.x = rx; g.userData.rest = g.rotation.clone(); g.userData.p0 = g.position.clone(); bones[p].add(g); g.visible = false; return g; };
  if (k !== 'gouf' && k !== 'acguy' && !A.vc) { // ビームサーベル（右手の中。ふだんは出さない）
    const c = { sinanju: [0xffe0ec, 0xff3a78], xi: [0xffe0f4, 0xff4ac0], fau: [0xffe0ec, 0xff4a7a], god: [0xe0ffe8, 0x3cf07a] }[k] || [0xd8ffe0, 0x16f04a], sb = part('saber', bones.x_handR2 ? 'x_handR2' : 'handR', 0.1, -0.9 * z, -0.4 * z, -1.45);
    const cyl = (r, l, m, y) => { const q = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8 * z, r * z, l * z, 10), m); q.position.y = y * z; sb.add(q); };
    cyl(0.15, 1.5, new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.5 }), 0);
    cyl(0.1, 10, new THREE.MeshBasicMaterial({ color: c[0], toneMapped: false }), 5.7);
    cyl(0.34, 10.2, new THREE.MeshBasicMaterial({ color: c[1], transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false }), 5.75);
  }
  if (k === 'nu') { // ファンネルのバリア（全身を囲む四面体。4 つの頂点にファンネルが来る）
    const g = part('barrier', 'root', 0, 0, 0), T = M.tetra = [0, 1, 2].map((i) => new THREE.Vector3(Math.sin(i * 2.0944) * 27.7, 0.5, Math.cos(i * 2.0944) * 27.7)).concat(new THREE.Vector3(0, 39.7, 0)), q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 3, 1, 2, 3, 2, 0, 3, 0, 2, 1].flatMap((i) => T[i].toArray()), 3)); q.computeVertexNormals();
    M.barMat = new THREE.MeshBasicMaterial({ color: 0x3df0b0, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    g.add(new THREE.Mesh(q, M.barMat));
    const lm = M.barLine = new THREE.MeshBasicMaterial({ color: 0x9dffe0, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false });
    for (const [a, b] of [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]]) { const l = T[a].distanceTo(T[b]), c = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, l, 6), lm); c.position.lerpVectors(T[a], T[b], 0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), T[b].clone().sub(T[a]).normalize()); g.add(c); }
  }
  if (k === 'xi') { // 飛行形態の前に張る、うすいビームのバリア（空気を切り分ける）
    const L = [], C = [], N = 28; for (let i = 0; i <= 9; i++) { const u = i / 9; L.push(new THREE.Vector2(0.02 + 10.5 * Math.sqrt(u), -13 * u)); }
    const q = new THREE.LatheGeometry(L, N), P = q.attributes.position; for (let i = 0; i < P.count; i++) { const u = -P.getY(i) / 13, a = (1 - u) ** 2 * 0.9; C.push(0.75 * a, 0.9 * a, a); }
    q.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); const g = part('bar', 'body', 0, 1.5, -13, -Math.PI / 2);
    M.barX = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, fog: false }); g.add(new THREE.Mesh(q, M.barX)); // 画面の透明度は変えずに、光だけを足す
  }
  if (k === 'god') { // 必殺技で光る右手
    const g = part('orb', 'handR', 0, -1.1, -0.4), ball = (r, c, o) => g.add(new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, toneMapped: false })));
    ball(1.1, 0xfff2c0, 0.75); ball(1.7, 0xffa030, 0.4); ball(2.5, 0xff5a10, 0.2);
  }
  model.rotation.y = Math.PI; root.add(model); msFog(root);
  return addEyes(M, k);
}
