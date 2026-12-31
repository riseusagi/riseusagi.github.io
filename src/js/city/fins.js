// ν のフィン・ファンネルを、1 基ずつ撃ち落とせる的として扱う（自分の画面の機体も、オンラインの影も同じ形で返す）
// 的: { isFin, me 持ち主の機体, i 何番目, pos, vel, dir 長い向き, dead, hurt(dmg, _, at) }
import * as THREE from 'three';

const V = THREE.Vector3, _p = new V(), _d = new V(), _w = new V(), L = [];
const AX = new V(-0.17, 0.92, -0.36).normalize(); // ms7.js の FN_AX と同じ
export const FIN_HP = 450; // ビーム 1 発で壊れる。バルカンなら数秒
class Fin {
  constructor(me, i) { this.isFin = true; this.me = me; this.i = i; this.dir = new V(0, 1, 0); this.zero = new V(); this.name = 'ファンネル'; }
  get f() { return this.me.fnOut && this.me.fnOut[this.i]; }
  get g() { const x = this.me.netProxy, F = x && x.m && x.m.fn; return F && F[this.i]; }
  get pos() { const s = this.me.netProxy ? this.g && this.g.position : this.f && this.f.p; return s ? (this.last = s) : this.last || this.me.pos; }
  get vel() { return this.f ? this.f.v : this.zero; }
  get dead() { const m = this.me; if (m.dead || m.gone || !m.ready) return true; return m.netProxy ? !(this.g && this.g.visible) : !this.f || !!((m.fnB || 0) >> this.i & 1); }
  axis() { return this.me.netProxy ? this.dir.copy(AX).applyQuaternion(this.g.quaternion) : this.f ? this.dir.copy(this.f.d) : this.dir; }
  hurt(dmg, by, at) {
    if (this.dead) return; const m = this.me, x = m.netProxy;
    if (x) m.GM.net.sync.finHurt(x, this.i, dmg); else m.finHurt(this.i, dmg, at);
  }
}
// me から見た、敵のファンネル（自分のものは入らない。CPU どうしも除く）
export function finsOf(GM, me) {
  L.length = 0; const net = GM.net && GM.net.on ? GM.net : null;
  for (const S of net ? [GM.police.mechs, net.sync.mechList()] : [GM.police.mechs]) for (const m of S) {
    if (m === me || m.msk !== 'nu' || !m.ready || m.dead || (m.cpu && me && me.cpu)) continue;
    if (!(m.netProxy ? m.netProxy.m && m.netProxy.m.fn : m.fnOut)) continue;
    const F = m.finT || (m.finT = [0, 1, 2, 3, 4, 5].map((i) => new Fin(m, i)));
    for (const f of F) if (!f.dead) L.push(f);
  }
  return L;
}
// 線 o + d*t が当たるファンネル（弾・バルカン）
export function finRay(GM, me, o, d, best, pad = 0) {
  let hit = null; const R = 1.7 + pad;
  for (const f of finsOf(GM, me)) {
    const p = f.pos, bx = p.x - o.x, by = p.y - o.y, bz = p.z - o.z, b = bx * d.x + by * d.y + bz * d.z;
    if (b < -8 || b > best + 8 || bx * bx + by * by + bz * bz - b * b > 81) continue;
    const u = f.axis();
    for (let k = -4; k <= 6; k++) { // 長い形にそって球を並べて調べる
      const x = bx + u.x * k, y = by + u.y * k, z = bz + u.z * k, t = x * d.x + y * d.y + z * d.z, q = x * x + y * y + z * z - t * t;
      if (q < R * R) { const e = t - Math.sqrt(R * R - q); if (e < best && t > 0) { best = Math.max(0, e); hit = { t: best, obj: f }; } }
    }
  }
  return hit;
}
// 弾の通り道 a → b
export function finSeg(GM, me, a, b, pad) { const l = _d.subVectors(b, a).length(); return l > 1e-4 ? finRay(GM, me, _p.copy(a), _w.copy(_d).divideScalar(l), l, pad) : null; }
// 敵の機体が、プレイヤーのファンネルをねらうか（prob の割合。見えているいちばん近いもの）
export function finPick(GM, me, h, far, prob) {
  const o = GM.P.mech; if (!o || !o.fnOut || Math.random() > prob) return null;
  let best = null, bd = far * far;
  for (const f of finsOf(GM, me)) if (f.me === o) { const p = f.pos, d = (p.x - me.pos.x) ** 2 + (p.y - me.pos.y - h) ** 2 + (p.z - me.pos.z) ** 2; if (d < bd) { bd = d; best = f; } }
  return best && GM.lineClear(me.pos.x, me.pos.y + h, me.pos.z, best.pos.x, best.pos.y, best.pos.z) ? best : null;
}
