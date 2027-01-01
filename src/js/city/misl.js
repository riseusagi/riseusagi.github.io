// Ξ のファンネル・ミサイルを撃ち落とす（弾のうち s.fun のあるもの）。当たりは撃った人の画面で決め、持ち主へは netsync.js の sx で知らせる
// ビーム: 通り道のものを全部落として、そのまま貫通する。着弾した所の爆風でも落ちる  バルカン・ガトリング: 弾が 1 発ずつ当たり、2 発ほどで落ちる  ν: 出ているファンネルが自動で撃ち落とす
import * as THREE from 'three';
const V = THREE.Vector3, _o = new V(), _e = new V(), _m = new V();
const HP = 60; let sndT = 0;
// me から見て落としてよいミサイルか（自分のもの・CPU どうしは除く）
export const foeMis = (s, me) => !!s.fun && !s.cut && (!me || s.from !== me) && !(me && me.cpu && s.from && s.from.cpu);
// 落とす。弾の一覧からは police.js の updateShells が次に回ったときに外す（一覧を回している途中でも呼べる）
export function cutMis(GM, s) {
  if (s.cut) return; s.cut = true; s.mesh.visible = false; const p = s.pos.clone();
  GM.effects.explode(p, new V()); const now = performance.now(); if (now - sndT > 70) { sndT = now; GM.audio.explosion(p); }
  if (GM.net && GM.net.on) GM.net.sync.swatOut(s, p, 1);
}
// ビームがこのコマに通った a → b。ミサイルも動いているので、動いた分を引いて比べる（速い弾どうしのすり抜けを防ぐ）
export function beamCut(GM, me, a, b, dt, r) {
  for (const s of GM.police.shells) {
    if (!foeMis(s, me)) continue;
    _o.subVectors(a, s.pos); _e.subVectors(b, s.pos).addScaledVector(s.vel, -dt).sub(_o);
    const l = _e.lengthSq(), t = l > 1e-6 ? Math.max(0, Math.min(1, -_o.dot(_e) / l)) : 0;
    if (_o.addScaledVector(_e, t).lengthSq() < r * r) cutMis(GM, s);
  }
}
// 着弾した所のまわり
export function blastCut(GM, me, p, r) { for (const s of GM.police.shells) if (foeMis(s, me) && s.pos.distanceToSquared(p) < r * r) cutMis(GM, s); }
// 線で当てる弾（バルカン・ガトリング）: いちばん手前の 1 発に当たる。当たった所までの距離を返す
export function bulletMis(GM, me, o, d, far, dmg) {
  let hit = null, best = far;
  for (const s of GM.police.shells) { if (!foeMis(s, me)) continue; _m.subVectors(s.pos, o); const t = _m.dot(d); if (t > 0 && t < best && _m.lengthSq() - t * t < 6.25) { best = t; hit = s; } }
  if (!hit) return null; hit.mhp = (hit.mhp ?? HP) - dmg; if (hit.mhp <= 0) cutMis(GM, hit); return best;
}
// ν のファンネル 1 基がねらうミサイル: 自分へ向かってくるものか近いもの。ほかの基がねらっているものは避ける
export function finMis(GM, me, f) {
  let hit = null, best = 160 * 160;
  for (const s of GM.police.shells) {
    if (!foeMis(s, me) || s.t < 0.35 || (s.aimBy && s.aimBy !== f && GM.time < s.aimT)) continue;
    const at = s.home && (s.home === me || (s.home.me && me === GM.P.mech)), q = s.pos.distanceToSquared(me.pos); if (!at && q > 70 * 70) continue;
    const l = s.pos.distanceToSquared(f.p); if (l < best && GM.lineClear(f.p.x, f.p.y, f.p.z, s.pos.x, s.pos.y, s.pos.z)) { best = l; hit = s; }
  }
  if (hit) { hit.aimBy = f; hit.aimT = GM.time + 0.5; } return hit;
}
