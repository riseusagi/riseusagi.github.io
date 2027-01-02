// ν のフィン・ファンネルの飛び方（finmodel.js は形、fins.js は的）
// 1. 機体の左側のものから順に、板のまま炎を引いて左へ飛び出す  2. パシパシと位置を変えながらコの字に折れる  3. 速さを落とさずに飛び、着いたらその場でピタッと止まる。攻撃中は止まらず、鋭く向きを変えながら敵の周りを飛び続ける
import * as THREE from 'three';
import { groundInfo } from './world.js';
import { clamp } from './noise.js';

const V = THREE.Vector3, GAP = 0.15, OUT = 0.3, END = 0.78, _w = new V(), _t = new V(), _m = new V(), _o = new V();
const SNAP = [[0.3, 0.46, 0.34], [0.46, 0.62, 0.68], [0.62, 0.78, 1]]; // 折れる 3 回: [始まり, 終わり, 折れ具合]
const lin = (x) => clamp(x, 0, 1), rnd = (a) => (Math.random() - 0.5) * 2 * a;

// 背中の 6 基から作る。左にあるものほど先に出る
export function launchFins(me, hp) {
  const B = me.m.bones, c = Math.cos(me.yaw), s = Math.sin(me.yaw); me.m.root.updateMatrixWorld(true);
  const F = [0, 1, 2, 3, 4, 5].map((i) => ({ p: B['fn' + i].getWorldPosition(new V()), d: new V(s, 0, c), v: new V(), t: 0, hp, k: -1, L: null, rel: new V(), w: new V(), key: null, at: false }));
  F.map((f, i) => [f, (f.p.x - me.pos.x) * c - (f.p.z - me.pos.z) * s, i]).filter((q) => !((me.fnB || 0) >> q[2] & 1)).sort((a, b) => b[1] - a[1]).forEach((q, n) => { q[0].rk = n; q[0].t = 0.15 + n * 0.1; });
  return F;
}
function jet(GM, f, x, y, z, n, big) { // 動く向きと反対へ炎を引く
  for (let i = 0; i < n; i++) { const u = Math.random(); GM.effects.glow.emit(f.p.x - x * (1.5 + u * 3), f.p.y - y * (1.5 + u * 3), f.p.z - z * (1.5 + u * 3), -x * 24 + rnd(2.5), -y * 24 + rnd(2.5), -z * 24 + rnd(2.5), 0.16 + Math.random() * 0.16, 2.1 * big, 0.3, 2.6, 3.8, 6.4, 1, 1, 0); }
}
// 出て、折れるまで。終わったら true
function deploy(me, f, i, age, dt) {
  const t = age - f.rk * GAP, c = Math.cos(me.yaw), s = Math.sin(me.yaw), GM = me.GM;
  if (t < 0) { f.p.copy(me.m.bones['fn' + i].getWorldPosition(_w)); f.v.copy(me.vel); f.k = -1; f.d.set(-s, 0.37, -c).normalize(); return false; } // まだ背中（開く側は真後ろ）
  if (t >= END) { f.k = 1; f.kT ??= age; return true; }
  if (!f.L) { // 機体から見た位置 [左, 上, 前] の並び
    const x = f.p.x - me.pos.x, z = f.p.z - me.pos.z, l = x * c - z * s, u = f.p.y - me.pos.y, w = x * s + z * c, q = f.rk % 2 ? -1 : 1, A = [l + 15 - f.rk * 2.1, u + 2 + f.rk * 0.5, w - 1];
    f.L = [[l, u, w], A, [A[0] + 3.5, A[1] + 4 * q, A[2] + 1], [A[0] + 1, A[1] + 6 + q, A[2] + 4.5], [A[0] + 4.5, A[1] + 3 - 3 * q, A[2] + 7]];
    GM.audio.boost(f.p, 0.45); GM.audio.servo(f.p, 2.2);
  }
  let a = f.L[0], b = f.L[1], e = lin(t / OUT), k = 0; const old = _o.copy(f.p);
  SNAP.forEach((q, n) => { if (t >= q[0]) { const x = lin((t - q[0]) / (q[1] - q[0])), k0 = n ? SNAP[n - 1][2] : 0; a = f.L[n + 1]; b = f.L[n + 2]; e = x; k = k0 + (q[2] - k0) * x; } });
  const l = a[0] + (b[0] - a[0]) * e, u = a[1] + (b[1] - a[1]) * e, w = a[2] + (b[2] - a[2]) * e;
  f.p.set(me.pos.x + l * c + w * s, me.pos.y + u, me.pos.z - l * s + w * c); f.k = k; { const e = lin((t - OUT * 0.5) / (END - OUT * 0.5)), h = e * e * (3 - 2 * e), a = me.yaw + Math.PI * (1 - h); f.d.set(Math.sin(a), 0.37 * (1 - h), Math.cos(a)).normalize(); } /* 折れながら、後ろ向きから正面へなめらかに回る */ f.v.subVectors(f.p, old).divideScalar(Math.max(dt, 1e-3));
  { const x = (b[0] - a[0]) * c + (b[2] - a[2]) * s, y = b[1] - a[1], z = -(b[0] - a[0]) * s + (b[2] - a[2]) * c, r = Math.hypot(x, y, z) || 1; jet(GM, f, x / r, y / r, z / r, t < OUT ? 5 : 3, t < OUT ? 1.25 : 0.9); }
  return false;
}
// 1 基を進める。t: ロックオンした相手、far: 囲む距離、i: 並びの番号（残り nf 基の中で）、home(i, v): 守りの位置。撃てるとき true
export function moveFin(me, f, k6, i, nf, t, far, home, age, dt) {
  if (!deploy(me, f, k6, age, dt)) return false;
  const GM = me.GM, key = t ? t.o : me, A = t ? _t.set(t.pos.x, t.pos.y + t.up, t.pos.z) : _t.copy(me.pos), base = t ? t.vel : me.vel;
  if (f.key !== key) { f.key = key; f.rel.subVectors(f.p, A); f.at = false; f.w.set(1e9, 0, 0); }
  f.v.set(0, 0, 0); if (base) f.v.copy(base);
  const near = f.rel.length() < far + 20;
  if (!t) { home(i, f.w).sub(me.pos); if (f.at) f.rel.copy(f.w); } // 守り: 着いたあとは、その場所から離れない
  if (!f.at || t) {
    let go = (t && near ? 90 : 210) * dt; _o.set(0, 0, 0); // この 1 コマで進む距離。加速も減速もしない
    for (let n = 0; n < 4 && go > 1e-4; n++) {
      if (t && (f.w.x > 1e8 || f.w.distanceToSquared(f.rel) < 1e-4)) { const a = i / nf * 6.283 + me.t * 0.9 + rnd(0.9), q = far * (0.82 + Math.random() * 0.18); f.w.set(Math.cos(a) * q, 8 + rnd(9), Math.sin(a) * q); }
      _m.subVectors(f.w, f.rel); const l = _m.length(); if (l <= go) { f.rel.copy(f.w); go -= l; if (!t) { f.at = true; break; } } else { _o.copy(_m).divideScalar(l); f.rel.addScaledVector(_o, go); go = 0; }
    }
    if (_o.lengthSq() > 0.5) { f.v.addScaledVector(_o, t && near ? 90 : 210); jet(GM, f, _o.x, _o.y, _o.z, t && near ? 1 : 3, 0.9); }
  }
  if (t) { const l = f.rel.length(), m = far * 0.82; if (l < m && l > 0.01) f.rel.multiplyScalar(Math.min(m, l + 130 * dt) / l); } // 目標のすぐそばは横切らず、回りこむ
  f.p.addVectors(A, f.rel); const g = groundInfo(f.p.x, f.p.z, false).h + 3; if (f.p.y < g) f.p.y = g;
  return !!t && near;
}
