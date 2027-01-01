// サーベルの切り方: 全身の姿勢の流れ（けさ切り・横なぎ・切り上げ）と、刃の軌跡の光。
// 時間 t は 0〜0.95。当たるのは 0.42（ms7.js・f91.js・mech.js と同じ）
import * as THREE from 'three';
import { clamp } from './noise.js';

// [t, 右肩x, 右肩y, 右肩z, 右ひじ, 手首, 左肩x, 左肩z, 左ひじ, 胴のひねり, 前後（負が前）, 左右の傾き, 左もも, 左ひざ, 右もも, 右ひざ]
const KEYS = [
  [ // けさ切り: 右上にふりかぶり、左下へふり抜く
    [0, 1.2, 0, 0.2, 1.0, -2.2, 0.5, -0.2, 0.9, -0.2, 0, 0, 0.3, -0.5, -0.15, -0.4],
    [0.25, 2.65, -0.3, 0.45, 1.25, -2.0, 1.3, -0.15, 0.35, -0.8, 0.24, -0.1, 0.95, -1.35, -0.2, -0.55],
    [0.36, 2.8, -0.35, 0.5, 1.4, -1.85, 1.4, -0.15, 0.25, -0.95, 0.3, -0.12, 1.1, -1.3, -0.3, -0.5],
    [0.45, 0.85, 0.5, 0.05, 0.1, -2.95, -0.5, -0.5, 0.9, 0.65, -0.42, 0.1, 1.1, -1.15, -0.8, -0.25],
    [0.54, 0.25, 0.85, -0.05, 0.1, -3.05, -0.95, -0.6, 1.2, 1.0, -0.55, 0.16, 1.15, -1.25, -0.9, -0.2],
    [0.72, 0.2, 0.9, -0.05, 0.15, -3.05, -0.9, -0.55, 1.2, 1.02, -0.52, 0.16, 1.1, -1.2, -0.85, -0.25],
    [0.95, 0.5, 0.2, 0.1, 0.6, -2.3, 0, -0.2, 0.6, 0.15, -0.1, 0, 0.3, -0.5, -0.2, -0.3]],
  [ // 横なぎ: 体をねじってためて、左へ大きく払う
    [0, 1.1, -0.4, 0.1, 0.6, -2.8, 0.5, -0.2, 0.9, -0.3, 0, 0, 0.3, -0.5, -0.15, -0.4],
    [0.25, 1.4, -1.0, 0.15, 0.75, -3.5, 1.1, 0.25, 0.7, -1.05, -0.05, 0.08, 0.7, -1.1, -0.1, -0.7],
    [0.36, 1.42, -1.1, 0.15, 0.85, -3.6, 1.15, 0.3, 0.65, -1.2, -0.05, 0.1, 0.8, -1.2, -0.15, -0.7],
    [0.45, 1.4, 0.45, 0.1, 0.05, -3.1, -0.3, -0.7, 0.8, 0.6, -0.28, -0.1, 1.1, -1.25, -0.8, -0.3],
    [0.54, 1.35, 1.0, 0.1, 0.1, -3.0, -0.8, -0.85, 1.0, 1.1, -0.32, -0.16, 1.1, -1.3, -0.85, -0.3],
    [0.72, 1.3, 1.05, 0.1, 0.15, -3.0, -0.75, -0.8, 1.0, 1.12, -0.3, -0.15, 1.05, -1.25, -0.8, -0.3],
    [0.95, 0.6, 0.2, 0.1, 0.6, -2.3, 0, -0.2, 0.6, 0.15, -0.08, 0, 0.3, -0.5, -0.2, -0.3]],
  [ // 切り上げ: 左下に沈みこみ、のび上がりながら右上へ
    [0, 0.7, 0.5, 0.1, 0.4, -2.8, 0.3, -0.2, 0.9, 0.3, -0.1, 0, 0.5, -0.8, -0.2, -0.5],
    [0.25, 0.35, 0.95, 0, 0.3, -3.0, -0.5, -0.4, 1.1, 0.95, -0.42, 0.14, 1.15, -1.7, -0.3, -1.0],
    [0.36, 0.3, 1.0, 0, 0.35, -3.0, -0.6, -0.45, 1.2, 1.05, -0.48, 0.16, 1.25, -1.85, -0.35, -1.05],
    [0.45, 1.8, 0.1, 0.25, 0.05, -3.1, 0.3, -0.7, 0.7, -0.4, -0.05, -0.08, 0.9, -0.9, -0.6, -0.25],
    [0.54, 2.65, -0.4, 0.55, 0.15, -3.0, 0.1, -0.9, 0.5, -0.9, 0.16, -0.18, 0.7, -0.6, -0.65, -0.1],
    [0.72, 2.7, -0.42, 0.55, 0.2, -3.0, 0.1, -0.85, 0.55, -0.92, 0.16, -0.18, 0.7, -0.65, -0.6, -0.15],
    [0.95, 0.9, 0, 0.2, 0.6, -2.3, 0.1, -0.2, 0.6, -0.15, 0, 0, 0.3, -0.5, -0.2, -0.3]],
  [ // 返しの横なぎ: 左へ払った腕をそのまま返して、右へ払う
    [0, 1.1, 0.4, 0.1, 0.6, -2.8, 0.3, -0.2, 0.9, 0.3, 0, 0, 0.3, -0.5, -0.15, -0.4],
    [0.25, 1.35, 1.1, 0.1, 0.45, -3.1, -0.6, -0.6, 1.1, 1.0, -0.25, -0.12, 0.9, -1.3, -0.4, -0.7],
    [0.36, 1.35, 1.2, 0.1, 0.5, -3.15, -0.7, -0.65, 1.15, 1.15, -0.28, -0.14, 1.0, -1.4, -0.5, -0.7],
    [0.45, 1.4, -0.1, 0.15, 0.05, -3.1, 0.2, -0.75, 0.8, -0.35, -0.15, 0.06, 0.9, -1.0, -0.7, -0.3],
    [0.54, 1.45, -0.85, 0.25, 0.1, -3.0, 0.5, -0.8, 0.7, -0.95, -0.05, 0.12, 0.75, -0.75, -0.75, -0.2],
    [0.72, 1.5, -0.9, 0.25, 0.15, -3.0, 0.5, -0.75, 0.7, -0.98, -0.04, 0.12, 0.7, -0.7, -0.7, -0.2],
    [0.95, 0.9, -0.1, 0.15, 0.6, -2.3, 0.1, -0.2, 0.6, -0.15, 0, 0, 0.3, -0.5, -0.2, -0.3]],
];
const NAMES = ['ax', 'ay', 'az', 'ex', 'sx', 'bx', 'bz', 'fx', 'by', 'lean', 'roll', 'lh', 'lk', 'rh', 'rk'], OUT = {};
// 3 つ目の区間（ふり抜き）だけは、だんだん速くする。ほかは なめらかに止める
export function slashPose(kind, t, o = OUT) {
  const K = KEYS[kind] || KEYS[0]; let i = 0; while (i < K.length - 2 && t >= K[i + 1][0]) i++;
  const a = K[i], b = K[i + 1], x = clamp((t - a[0]) / (b[0] - a[0]), 0, 1), e = i === 2 ? x * x * (1.6 - 0.6 * x) : i === 3 ? 1 - (1 - x) * (1 - x) : x * x * (3 - 2 * x);
  for (let j = 0; j < NAMES.length; j++) o[NAMES[j]] = a[j + 1] + (b[j + 1] - a[j + 1]) * e;
  return o;
}
// 連続で振るとき: 切り方が変わった瞬間の姿勢 S.from から、次のふりかぶり（0.36）へ まっすぐつなぐ（素の構えには戻らない）
export function slashFlow(S, kind, t) {
  const o = S.o ||= {};
  if (S.on && S.kind !== kind) { S.from = { ...o }; S.t0 = Math.min(t, 0.3); } else if (!S.on) S.from = null;
  S.on = true; S.kind = kind;
  if (!S.from || t >= 0.36) return slashPose(kind, t, o);
  const x = clamp((t - S.t0) / (0.36 - S.t0), 0, 1), e = x * x * (3 - 2 * x), K = KEYS[kind][2];
  for (let j = 0; j < NAMES.length; j++) { const a = S.from[NAMES[j]]; o[NAMES[j]] = a + (K[j + 1] - a) * e; }
  return o;
}
// 連続攻撃: 振っている間にもう一度押す（押したままでもよい）と、ふり抜いた姿勢から次の切り方へつなぐ。3 回で終わり（押したままでも 4 回目は出ない。もう一度押すと新しい連撃）
export const COMBO_DMG = [1, 0.8, 1.2], COMBO_IN = 0.16;
const NEXT = [2, 3, 1, 0]; // けさ切り（左下で終わる）→ 切り上げ（右上で終わる）→ 横なぎ（左で終わる）→ 返しの横なぎ（右で終わる）→ けさ切り
export function comboStart(me, on) { const end = !on && me.chain === 2; me.chain = on ? Math.min(2, (me.chain || 0) + 1) : 0; me.cmb = false; if (!on && me.sf) me.sf.on = false; me.swing = me.cut1 && !end ? NEXT[me.swing || 0] : 0; me.cut1 = true; } // 間をあけて押しても、同じ切り方は続かない
export function comboNext(me, C, t) { // t: 0〜0.95 の時間。次を振り始めてよいとき true
  if (me.cpu || me.chain >= 2) return false; if (t > 0.08 && C.slash) me.cmb = true;
  return t > 0.56 && (me.cmb || !!C.slashH);
}
// ふりかぶり 1 → ふり抜き -1（Ζのように別の姿勢の作り方をする機体と、通信で使う）
export function slashSa(t) { return t < 0.25 ? 1 - (1 - t / 0.25) ** 2 : t < 0.36 ? 1 + (t - 0.25) * 1.2 : t < 0.5 ? 1.13 - ((t - 0.36) / 0.14) ** 1.6 * 2.23 : t < 0.7 ? -1.1 : -1.1 + clamp((t - 0.7) / 0.25, 0, 1) * 1.1; }

// ---- 刃の軌跡。刃先が速く動いている間だけ帯を引く（見た目の刃から作るので、オンラインのほかの人の機体にも出る）
const N = 14, SUB = 3, M = (N - 1) * SUB + 1, LIFE = 0.17, MAX = 6;
const _i = new THREE.Matrix4(), _b = new THREE.Box3(), _t = new THREE.Vector3(), _r = new THREE.Vector3(), _l = new THREE.Vector3(), _c = new THREE.Color();
export class SaberTrails {
  constructor(scene) { this.scene = scene; this.pool = []; this.map = new Map(); this.t = 0; }
  blade(m) { // 刃の根もとと先（刃の部品の中の座標）
    const M0 = m.m, n = M0.bones.saber || (m.S && m.S.sword && M0.bones.gun); if (!n) return null;
    if (M0.blade && M0.blade.n === n) return M0.blade;
    n.updateWorldMatrix(true, true); _i.copy(n.matrixWorld).invert(); const box = new THREE.Box3(); let col = null, far = 0;
    n.traverse((q) => {
      if (!q.isMesh || !q.geometry) return; if (!q.geometry.boundingBox) q.geometry.computeBoundingBox();
      box.union(_b.copy(q.geometry.boundingBox).applyMatrix4(q.matrixWorld).applyMatrix4(_i));
      const k = Array.isArray(q.material) ? q.material[0] : q.material, c = k && k.color; if (c && m.m.bones.saber) { const s = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b); if (s > far) { far = s; col = c.clone(); } }
    });
    if (box.isEmpty()) return null;
    const a = ['x', 'y', 'z'].reduce((p, q) => (Math.max(Math.abs(box.min[q]), Math.abs(box.max[q])) > Math.max(Math.abs(box.min[p]), Math.abs(box.max[p])) ? q : p), 'x');
    const tip = box.getCenter(new THREE.Vector3()); tip[a] = Math.abs(box.min[a]) > Math.abs(box.max[a]) ? box.min[a] : box.max[a];
    if (!col) col = new THREE.Color(1, 0.75, 0.45); const k = 1 / Math.max(col.r, col.g, col.b, 0.01); col.multiplyScalar(k);
    return (M0.blade = { n, tip, root: tip.clone().multiplyScalar(0.45), col });
  }
  take() {
    let r = this.pool.find((q) => !q.on); if (r || this.pool.length >= MAX) return r;
    const g = new THREE.BufferGeometry(), ix = []; for (let i = 0; i < M - 1; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(M * 6), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(M * 6), 3)); g.setIndex(ix);
    const me = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false })); me.frustumCulled = false; me.visible = false; me.renderOrder = 6; this.scene.add(me);
    r = { me, on: false, P: [] }; this.pool.push(r); return r;
  }
  update(list, dt) {
    if (!(dt > 0)) return; this.t += dt;
    for (const m of list) {
      const M0 = m.m; if (!M0 || !M0.root || !M0.bones) continue; const n = M0.bones.saber || (m.S && m.S.sword && M0.bones.gun); if (!n) continue;
      let r = this.map.get(m);
      if (!n.visible || !M0.root.visible || m.dead || m.gone) { M0.bt = null; continue; }
      const B = this.blade(m); if (!B) continue;
      n.updateWorldMatrix(true, false); _t.copy(B.tip).applyMatrix4(n.matrixWorld); _r.copy(B.root).applyMatrix4(n.matrixWorld);
      _l.copy(_t).sub(M0.root.position); const L = M0.bt || null, v = L ? _l.distanceTo(L) / dt : 0; M0.bt = (L || new THREE.Vector3()).copy(_l); // 機体の移動を引いた刃先の速さ
      if (v > 130 && v < 2500) { if (!r) { r = this.take(); if (!r) continue; r.on = true; r.P.length = 0; r.col = B.col; this.map.set(m, r); } }
      if (r && (v > 30 || !r.P.length)) { r.P.unshift({ a: _r.clone(), b: _t.clone(), t: this.t }); if (r.P.length > N) r.P.pop(); }
    }
    for (const [m, r] of this.map) {
      while (r.P.length && this.t - r.P[r.P.length - 1].t > LIFE) r.P.pop();
      if (r.P.length < 2) { r.me.visible = false; if (!r.P.length) { r.on = false; this.map.delete(m); } continue; }
      const P = r.P, p = r.me.geometry.attributes.position, c = r.me.geometry.attributes.color, n = P.length, cr = (a, b, d, e, u) => 0.5 * (2 * b + (d - a) * u + (2 * a - 5 * b + 4 * d - e) * u * u + (3 * b - a - 3 * d + e) * u * u * u);
      for (let i = 0; i < M; i++) {
        const f = Math.min(i / SUB, n - 1), k = Math.min(Math.floor(f), n - 2), u = f - k, A = P[Math.max(0, k - 1)], B = P[k], D = P[k + 1], E = P[Math.min(n - 1, k + 2)], w = clamp(1 - (this.t - (B.t + (D.t - B.t) * u)) / LIFE, 0, 1) ** 1.5;
        for (const [q, s, z] of [['a', 0, 0], ['b', 1, 1.9]]) {
          p.setXYZ(i * 2 + s, cr(A[q].x, B[q].x, D[q].x, E[q].x, u), cr(A[q].y, B[q].y, D[q].y, E[q].y, u), cr(A[q].z, B[q].z, D[q].z, E[q].z, u));
          _c.copy(r.col).multiplyScalar(w * z); if (s) _c.addScalar(0.5 * w * w); c.setXYZ(i * 2 + s, _c.r, _c.g, _c.b);
        }
      }
      p.needsUpdate = c.needsUpdate = true; r.me.visible = true;
    }
  }
}

// ---- 見た目だけの慣性（移動の速さには関わらない）
// 関節: 目標へ ばねで動く。少し遅れて動き出し、少し行き過ぎてから戻る
const SPRUNG = new Set(['waist', 'body', 'head', 'armR1', 'armL1', 'elbowR', 'elbowL', 'xsR', 'xsL', 'wingL', 'wingR']);
export const sprung = (n) => SPRUNG.has(n);
export function springTo(r, x, y, z, k, dt) {
  const w = k * 1.5, n = Math.min(12, Math.max(1, Math.ceil(w * dt / 0.3))), h = Math.min(dt, 0.05) / n, T = [x, y, z];
  for (let a = 0; a < 3; a++) { let p = r[a], v = r[a + 3] || 0; for (let i = 0; i < n; i++) { v += ((T[a] - p) * w * w - 2 * 0.52 * w * v) * h; p += v * h; } r[a] = p; r[a + 3] = v; }
}
// 体ぜんたい: 急に動く・止まる・曲がる・着地すると、上半身と腕が取り残されて揺れる。on: 効き（0〜1）、arm: 腕への効き（狙っている間は 0）
const SW = 7.5, SZ = 0.38;
export function swayPose(m, dt, on, arm, air, hip = 1) { // hip: 腰の揺れ（ジムは 0。上半身も半分）
  if (!(dt > 0)) return; const S = m.sway ||= { x: m.pos.x, y: m.pos.y, z: m.pos.z, vx: 0, vy: 0, vz: 0, yaw: m.yaw, w: 0, p: [0, 0, 0, 0], v: [0, 0, 0, 0], k: 0 };
  const P = m.pos, vx = (P.x - S.x) / dt, vy = (P.y - S.y) / dt, vz = (P.z - S.z) / dt, w = Math.atan2(Math.sin(m.yaw - S.yaw), Math.cos(m.yaw - S.yaw)) / dt, s = Math.sin(m.yaw), c = Math.cos(m.yaw), jump = Math.hypot(vx, vy, vz) > 700, d = (v) => (jump ? 0 : clamp(v, -45, 45));
  const ax = d(vx - S.vx), az = d(vz - S.vz), I = [(ax * s + az * c) * 0.07, (ax * c - az * s) * 0.06, clamp(w - S.w, -4, 4) * 0.75, d(vy - S.vy) * 0.05]; // 前後・左右・ひねり・上下
  S.x = P.x; S.y = P.y; S.z = P.z; S.vx = jump ? 0 : vx; S.vy = jump ? 0 : vy; S.vz = jump ? 0 : vz; S.yaw = m.yaw; S.w = w; S.k += (on - S.k) * Math.min(1, dt * 8);
  const n = Math.max(1, Math.ceil(dt / 0.02)), h = Math.min(dt, 0.1) / n;
  for (let i = 0; i < 4; i++) { let p = S.p[i], v = S.v[i] + I[i]; for (let j = 0; j < n; j++) { v += (-p * SW * SW - 2 * SZ * SW * v) * h; p += v * h; } const q = i === 2 ? 0.3 : 0.34; if (Math.abs(p) > q) { p = Math.sign(p) * q; v *= 0.5; } S.p[i] = p; S.v[i] = v; }
  const B = m.m.bones, k = S.k, [f, l, y, u] = S.p, add = (n, x, yy, z) => { const b = B[n]; if (b) { b.rotation.x += x * k; b.rotation.y += yy * k; b.rotation.z += z * k; } };
  if (k < 0.01) return; const A = arm * k;
  const b = 0.5 + 0.5 * hip; if (hip) add('waist', (f * 0.3 - u * 0.25) * hip, -y * 0.3 * hip, -l * 0.35 * hip); add('body', (f * 0.55 - u * 0.35) * b, -y * 0.7 * b, -l * 0.5 * b); add('head', (-f * 0.45 + u * 0.2) * b, y * 0.8 * b, l * 0.4 * b); // 首は前を見たまま
  if (A > 0.01) for (const [a, e, x, q] of [['armR1', 'elbowR', 'xsR', 1], ['armL1', 'elbowL', 'xsL', -1]]) {
    for (const n of [a, x]) if (B[n]) { B[n].rotation.x -= f * 1.1 * A; B[n].rotation.z += (-l * 0.7 + q * Math.max(-0.05, -u * 0.9 + Math.abs(y) * 0.5)) * A; }
    if (B[e]) B[e].rotation.x += clamp(-f * 0.9 + u * 0.8, -0.1, 0.5) * A;
  }
  if (air) { add('Lleg', -f * 0.6, 0, -l * 0.3); add('Rleg', -f * 0.6, 0, -l * 0.3); add('Lknee', -Math.abs(f) * 0.5, 0, 0); add('Rknee', -Math.abs(f) * 0.5, 0, 0); }
}
