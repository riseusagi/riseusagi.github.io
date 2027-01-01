// モデルに付いていた元のアニメーションを動かす（Ζガンダム）。
// 元に無い動き（サーベル・ランチャーの構え・盾・倒れる姿・呼吸）は、ここで上から足す。自分の画面でも、オンラインの影でも同じ式で動く
import * as THREE from 'three';
import { slashFlow } from './slash.js';
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, _e = new THREE.Euler(0, 0, 0, 'ZYX'), _q = new Q4(), _r = new Q4(), _s = new Q4(), _a = new V3(), _b = new V3(), _c = new V3(), ONE = new Q4(), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const HOLD = new V3(-0.5, -1.7, 0.4); // 左手から見たランチャーの位置（機体の右・上・前）
export function initClips(M, a) {
  const B = a.b.map((n) => M.bones[n]), N = B.length, up = (n) => { const L = []; for (let g = M.bones[n]; g && g !== M.bones.body; g = g.parent) L.push(g); return L; };
  M.clip = { a, B, names: Object.keys(a.c), cur: new Float32Array(N * 7), from: new Float32Array(N * 7), c: null, fade: 1, t: 0, w: { R: 0, L: 0, leg: 0, m: 0 }, low: 0, armR: up('handR'), armL: up('handL'), ax: new V3(...a.ax), u: 0 };
  clipPose(M, { c: 'park', t: 0 }, 0);
}
function sample(C, n, t, out) {
  const { d, c } = C.a, N = C.B.length;
  if (!n) { for (let i = 0, o = 0; i < N; i++, o += 7) { const p = C.B[i].userData.p0; out[o] = p.x; out[o + 1] = p.y; out[o + 2] = p.z; out[o + 3] = out[o + 4] = out[o + 5] = 0; out[o + 6] = 1; } return; } // 変形の前後は、まっすぐ立った姿
  const [f0, m, len] = c[n]; let x = 0, i1 = 0; if (m > 1) { if (n === 'land') x = clamp(t / len, 0, 1) * (m - 1); else { x = t / len; x = (x - Math.floor(x)) * m; } }
  const i = Math.min(m - 1, Math.floor(x)), f = x - i; i1 = n === 'land' ? Math.min(m - 1, i + 1) : (i + 1) % m;
  const a = (f0 + i) * N * 7, b = (f0 + i1) * N * 7;
  for (let k = 0; k < N; k++) {
    const p = a + k * 7, q = b + k * 7, o = k * 7; for (let j = 0; j < 3; j++) out[o + j] = (d[p + j] + (d[q + j] - d[p + j]) * f) / 1000;
    _q.set(d[p + 3], d[p + 4], d[p + 5], d[p + 6]).normalize(); if (f > 0) _q.slerp(_r.set(d[q + 3], d[q + 4], d[q + 5], d[q + 6]).normalize(), f); _q.toArray(out, o + 3);
  }
}
const set = (g, x, y, z, w) => { if (g && w > 0) { g.quaternion.slerp(_q.setFromEuler(_e.set(x, y, z)), w); g.position.lerp(g.userData.p0, w); } }; // 置きかえ
const add = (g, x, y, z) => { if (g) g.quaternion.multiply(_q.setFromEuler(_e.set(x, y, z))); }; // 足す
const arm = (L, S, E, s, e, w) => { if (w > 0) for (const g of L) if (g === S) set(g, s[0], s[1], s[2], w); else if (g === E) set(g, e, 0, 0, w); else set(g, 0, 0, 0, w); };
export function clipPose(M, V, dt) {
  const C = M.clip, B = M.bones, W = C.w, cur = C.cur, E = (k) => 1 - Math.exp(-k * dt), sm = (n, v, k) => (W[n] += (v - W[n]) * E(k));
  if (C.c !== V.c) { if (C.c !== null) { C.from.set(cur); C.fade = 0; } C.c = V.c; }
  C.fade = Math.min(1, C.fade + dt / 0.2); sample(C, V.c, V.t, cur); C.u += dt; const f = C.fade * C.fade * (3 - 2 * C.fade); // 切りかえは 0.2 秒（元の設定と同じ）
  C.B.forEach((g, i) => {
    const o = i * 7; g.position.set(cur[o], cur[o + 1], cur[o + 2]); _s.fromArray(cur, o + 3);
    if (f < 1) { g.position.lerp(_a.fromArray(C.from, o), 1 - f); _s.slerp(_r.fromArray(C.from, o + 3), 1 - f); g.position.toArray(cur, o); _s.toArray(cur, o + 3); }
    g.quaternion.copy(_s);
  });
  const mx = clamp((M.tf.x || 0) / 0.45, 0, 1), mw = mx * mx * (3 - 2 * mx), m = V.m || 0, sa = V.sa || 0, sub = V.sub || 0, e = V.c && mw < 1 ? sub * sub * (3 - 2 * sub) : 0, aR = V.aR || 0, limp = V.limp || 0, rest = !V.c || mw >= 1; // mw 変形で元の姿勢がほどける割合（下の morphing）
  if (m) W.m = m; const slash = m > 4, Z = slash ? (C.z = slashFlow(C.sf ||= {}, m - 5, sa)) : C.z, cut = W.m > 4 && Z; if (!slash && C.sf) C.sf.on = false; // m 5〜8: サーベルの切り方
  sm('R', slash || m === 4 ? 1 : 0, slash ? 26 : 10); sm('L', slash || m === 3 || m === 4 ? 1 : 0, 16); sm('leg', (slash && !V.air) || m === 4 ? 1 : 0, 14);
  // ---- 体
  const br = rest || limp ? 0 : Math.sin(C.u * 1.7), wS = cut ? W.R : 0, tw = cut ? Z.by * 0.74 * wS : 0;
  add(B.body, (cut ? Z.lean * 0.6 * wS : 0) + 0.012 * br - 0.07 * e + (V.hit || 0) * 0.16 + (V.kick || 0) * 0.05 * (e + aR) - 0.32 * limp, tw + clamp(V.rel || 0, -0.7, 0.7) * 0.6 * Math.max(aR, e) + 0.18 * e, cut ? Z.roll * 0.6 * wS : 0);
  add(B.waist, 0, tw * 0.35, 0);
  if (V.look) add(B.head, clamp(V.pit || 0, -0.8, 0.8) * 0.55 - 0.01 * br, clamp(V.rel || 0, -1, 1) * 0.7 - tw * 0.8, 0); if (limp) add(B.head, -0.45 * limp, 0, 0.12 * limp);
  if (B.root) { const z = (C.rl = (C.rl || 0) + ((rest ? 0 : (V.roll || 0) * 0.7) - (C.rl || 0)) * E(6)); B.root.rotation.set(0, 0, z); B.root.position.set(Math.sin(z) * 12, (1 - Math.cos(z)) * 12 + (V.c && V.c.startsWith('fly') ? Math.sin(C.u * 1.3) * 0.22 : 0), 0); }
  add(B.armL1, 0.02 * br, 0, 0); add(B.armR1, 0.02 * br, 0, 0);
  // ---- サーベル（ふりかぶり sa 1 → ふり抜き -1）・建物を支える・盾
  if (W.R > 0.002) {
    if (W.m === 4) arm(C.armR, B.armR1, B.elbowR, [1.35 + 1.4 * sa, 0, 0.12], 0.25 + (V.sq || 0) * 0.8, W.R);
    else if (cut) arm(C.armR, B.armR1, B.elbowR, [Z.ax, Z.ay, Z.az], Z.ex, W.R);
    if (B.saber && cut) B.saber.rotation.x = Z.sx;
  }
  if (W.L > 0.002) {
    if (W.m === 4) arm(C.armL, B.armL1, B.elbowL, [1.35 + 1.4 * sa, 0, -0.12], 0.25 + (V.sq || 0) * 0.8, W.L);
    else if (W.m === 3) arm(C.armL, B.armL1, B.elbowL, [0.95, -0.55, -0.1], 1.05, W.L);
    else if (cut) arm(C.armL, B.armL1, B.elbowL, [Z.bx, 0, Z.bz], Z.fx, W.L);
  }
  // ---- 足: ふみこみ・ふんばり。腰を落とした分だけ体を下げる
  C.low = 0;
  if (W.leg > 0.002) {
    let low = 9; const sq = V.sq || 0;
    for (const [h, k, f2, q] of [['Lleg', 'Lknee', 'bone4', 1], ['Rleg', 'Rknee', 'bone5', -1]]) {
      const hx = W.m === 4 ? 0.75 * sq : cut ? (q > 0 ? Z.lh : Z.rh) : 0, kx = W.m === 4 ? -1.5 * sq : cut ? (q > 0 ? Z.lk : Z.rk) : 0, w = W.leg;
      for (let g = B[h]; g && g !== B.waist; g = g.parent) set(g, g === B[h] ? hx : 0, 0, g === B[h] ? -q * 0.1 : 0, w);
      for (let g = B[f2]; g && g !== B[h]; g = g.parent) set(g, g === B[f2] ? -(hx + kx) * 0.95 : g === B[k] ? kx : 0, 0, 0, w);
      low = Math.min(low, 3.3 * (1 - Math.cos(hx)) + 8.4 * (1 - Math.cos(hx + kx)));
    }
    C.low = low * W.leg;
  }
  if (e > 0) arm(C.armL, B.armL1, B.elbowL, [0.12, 0, -0.12], 1.4, e);
  // ---- ライフル: 元の構えのまま、銃身がちょうど照準を向くように肩で合わせる
  const kA = aR * (1 - W.R);
  const dir = (o, p, r) => o.set(Math.sin(r) * Math.cos(p), Math.sin(p), Math.cos(r) * Math.cos(p)).applyQuaternion(M.root.quaternion);
  if (kA > 0.01 && B.gun) {
    M.root.updateMatrixWorld(true); const S = B.armR1, pq = S.parent.getWorldQuaternion(new Q4());
    _b.copy(C.ax).applyQuaternion(B.gun.getWorldQuaternion(_q)).normalize(); dir(_a, (V.pit || 0) + (V.kick || 0) * 0.1, V.rel || 0);
    _s.setFromUnitVectors(_b, _a); if (kA < 1) _s.slerp(ONE, 1 - kA); // 世界で回す分 → 肩の中で回す分
    S.quaternion.premultiply(_s.premultiply(_r.copy(pq).invert()).multiply(pq));
  }
  // ---- 変形（morphing）: いったん直立に戻さず、走る・飛ぶ・構えるなどの姿勢を、部品が動くのに合わせて少しずつほどく（戻るときは逆）
  if (mw > 0) {
    for (const g of C.B) { g.position.lerp(g.userData.p0, mw); g.quaternion.slerp(ONE, mw); }
    if (B.root) { B.root.position.multiplyScalar(1 - mw); B.root.rotation.z *= 1 - mw; }
    C.low *= 1 - mw;
  }
  // ---- ハイパー・メガ・ランチャー: 構えたときだけ出て、左手で腰だめに持つ（元の動きの邪魔にならないように、ふだんはしまっておく）
  const g = B.hml, wf = M.tf.x >= 1; g.visible = e > 0.02; M.tf.wh.visible = wf && sub > 0.02;
  if (e > 0) {
    M.root.updateMatrixWorld(true); g.scale.setScalar(Math.max(0.05, e));
    _e.order = 'YXZ'; _s.setFromEuler(_e.set(-Math.PI / 2 + (V.pit || 0) + (V.kick || 0) * 0.05, V.rel || 0, 0)); _e.order = 'ZYX'; M.model.getWorldQuaternion(_r); _s.premultiply(_r);
    g.quaternion.copy(_s).premultiply(g.parent.getWorldQuaternion(_r).invert());
    _a.copy(HOLD).applyQuaternion(M.root.quaternion); g.position.copy(g.parent.worldToLocal(B.handL.getWorldPosition(_b).add(_a)));
  }
}
// オンライン: 動きの番号と時刻、足した動きの強さだけを送る
export function packClip(M, V, L) { const r = (v) => Math.round((v || 0) * 100) / 100; if (V) L.push(V.c ? M.clip.names.indexOf(V.c) : -1, r(V.t % 1000), r(V.aR), r(V.pit), r(V.rel), V.m || 0, r(V.sa), r(V.roll), r(V.limp), r(V.sq), V.air || 0, V.look || 0); }
export function unpackClip(M, x, dt) {
  const V = M.clip.v ||= { c: 'park', t: 0, sub: 0 }, n = (i) => (Number.isFinite(x[i]) ? clamp(x[i], -9, 1000) : 0), k = 1 - Math.exp(-14 * dt), q = M.clip.a.c;
  V.sub += (clamp(n(0), 0, 1) - V.sub) * k; if (x.length < 15) return V;
  const c = M.clip.names[x[3]] || (x[3] === -1 ? '' : 'park'), len = (q[c] && q[c][2]) || 1, t = n(4); if (c !== V.c) { V.c = c; V.t = t; }
  else { V.t += dt; let d = t - V.t; if (c !== 'land') d -= Math.round(d / len) * len; V.t += d * k * 0.6; }
  ['aR', 'pit', 'rel'].forEach((s, i) => { V[s] = (V[s] || 0) + (clamp(n(5 + i), -1.3, 1.3) - (V[s] || 0)) * k; }); const m0 = V.m; V.m = clamp(n(8) | 0, 0, 8);
  if (V.m > 4) { const g = clamp(n(9), 0, 1); if (V.m !== m0) V.sa = g; else { V.sa += dt; if (g !== V.sg) V.sa += (g - V.sa) * (Math.abs(g - V.sa) > 0.2 ? 1 : 0.35); } V.sg = g; V.sa = Math.min(V.sa, 0.95); } // サーベル: 時間は自分で進め、届いた値へ寄せる
  else V.sa = (V.sa || 0) + (clamp(n(9), -1, 1) - (V.sa || 0)) * (1 - Math.exp(-25 * dt));
  V.roll = clamp(n(10), -1, 1); V.limp = clamp(n(11), 0, 1); V.sq = clamp(n(12), 0, 1); V.air = n(13); V.look = n(14); return V;
}
