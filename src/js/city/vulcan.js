// ガンダムの頭部バルカン（Z を押している間・スマホは「バルカン」）。頭の左右の 2 門から、小さな弾を続けて撃つ。
// ほかの武器と同時に使える。威力は低め: 車・ヘリ・ミサイルを払うための武器
import * as THREE from 'three';
import { bulletMis } from './misl.js';
const V = THREE.Vector3, _a = new V(), _b = new V(), _d = new V(), _f = new V();
// 銃口（頭の骨の中の位置。左右対称）
const AT = { nu: [0.85, 1.45, -1.25], xi: [1.3, 2.2, -1.2], god: [0.95, 1.5, -0.75], fau: [0.8, 1.45, -1.3], zeta: [0.62, 0.55, -0.8], f91: [0.68, 1.1, -0.95] };
const CD = 0.08, DMG = 32, RANGE = 550, SPREAD = 0.016;
// 連続迎撃のジム: I フィールドつきの相手にビームが通らない間、頭部バルカンを区切って撃つ
export function gymVulcan(m, dt, on, o) {
  const S = m.gv ||= { t: 0, k: 1, n: 0, d: 0, p: new V() }, GM = m.GM, A = GM.arms, h = m.m && m.m.bones.head;
  if (S.d && (!on || S.n % 6 === 0)) { if (!o.dead) o.hurt(S.d, false, S.p.clone()); S.d = 0; }
  if (!on || !h) return;
  if ((S.k -= dt) < -1.1) S.k = 1.6 + Math.random() * 1.4; if (S.k > 0 || (S.t -= dt) > 0) return; S.t = 0.09; S.n++;
  const mz = h.getWorldPosition(_a), s = Math.sin(m.yaw), c = Math.cos(m.yaw), g = S.n & 1 ? 0.7 : -0.7; mz.x += s * 1.6 + c * g; mz.z += c * 1.6 - s * g; mz.y += 0.8;
  const d = _d.set(o.pos.x, o.pos.y + (o.height || 30) * 0.5, o.pos.z).sub(mz).normalize(); if (d.x * s + d.z * c < 0) return;
  for (const q of ['x', 'y', 'z']) d[q] += (Math.random() - 0.5) * 0.06; d.normalize();
  let r = A.ray(mz, d, 260, m, 0.5); const mt = bulletMis(GM, m, mz, d, r.t, DMG); if (mt !== null) r = { kind: null, t: mt }; const q = _b.copy(mz).addScaledVector(d, r.t); A.tracer(mz, q, 1); GM.effects.glow.emit(mz.x, mz.y, mz.z, d.x * 9, d.y * 9, d.z * 9, 0.1, 0.9, 0.2, 6, 3.6, 1.3, 1, 1.5, 0);
  if (r.kind === 'mech') { if (r.obj === o) { S.d += 24; S.p.copy(q); } if (S.n % 3 === 0) A.ping(q, 0.5); }
  if (S.n % 2 === 0) A.sound('rifle', mz, 0.5);
}
export const hasVulcan = (m) => !!m && (!!AT[m.isF91 ? 'f91' : m.msk] || !!(m.isMs && m.S.hb));
export function vulcan(m, dt, on) {
  const p = AT[m.isF91 ? 'f91' : m.msk]; if (!p) return;
  const S = m.vul || (m.vul = { t: 0, n: 0, f: 0, D: new Map() }), GM = m.GM;
  S.t = Math.max(-dt, S.t - dt); S.f -= dt;
  if (S.f <= 0 && S.D.size) { S.f = 0.25; for (const [o, q] of S.D) if (!o.dead && q.d) o.hurt(q.d, !m.cpu, q.p.clone()); S.D.clear(); } // 機体への傷は 0.25 秒ごとにまとめる
  if (!on || !m.m || (m.msk === 'zeta' && m.wr)) return; // ウェイブライダーは頭をしまっている
  const h = m.m.bones.head, A = GM.arms; if (!h) return;
  for (let g = 0; S.t <= 0 && g < 3; g++) {
    S.t += CD; const i = S.n++, mz = h.localToWorld(_a.set(i & 1 ? -p[0] : p[0], p[1], p[2])), d = _d.copy(m.lock ? m.lock.p : m.aimV).sub(mz).normalize();
    if (d.x * Math.sin(m.yaw) + d.z * Math.cos(m.yaw) < 0.2) return; // 頭の向かない後ろへは撃たない
    d.x += (Math.random() - 0.5) * 2 * SPREAD; d.y += (Math.random() - 0.5) * 2 * SPREAD; d.z += (Math.random() - 0.5) * 2 * SPREAD; d.normalize();
    let r = A.ray(mz, d, RANGE, m, 0.5); const mt = bulletMis(GM, m, mz, d, r.t, DMG); if (mt !== null) r = { kind: null, t: mt }; const q = _b.copy(mz).addScaledVector(d, r.t), E = GM.effects.glow;
    A.tracer(mz, q, 1); for (let k = 0; k < 2; k++) E.emit(mz.x, mz.y, mz.z, d.x * 9 + (Math.random() - 0.5) * 3, d.y * 9 + (Math.random() - 0.5) * 3, d.z * 9 + (Math.random() - 0.5) * 3, 0.1, 0.9, 0.2, 6, 3.6, 1.3, 1, 1.5, 0);
    E.emit(q.x, q.y, q.z, 0, 1.5, 0, 0.1, 0.9, 0.15, 6, 3, 1, 1, 1, 0);
    if (r.kind === 'mech') { const u = S.D.get(r.obj) || { d: 0, p: new V() }; u.d += DMG; u.p.copy(q); S.D.set(r.obj, u); if (i % 3 === 0) A.ping(q, 0.5); }
    else if (r.kind) A.impact(r, q, d, DMG * 0.7, true);
    if (i % 2 === 0) A.sound('rifle', mz, 0.55);
    if (i % 4 === 0) { GM.crime(0, _f.copy(mz), 'gun'); if (GM.net && GM.net.on) GM.net.shot('rifle', mz, q); }
  }
}
