// 人が乗る機体のエイムアシスト（ラフレシア・F91）。me: 機体、far: 届く距離、h: 撃つ所の高さ
import * as THREE from 'three';
import { clamp } from './noise.js';
import { finsOf } from './fins.js';

const V = THREE.Vector3;
// エイムアシスト: 照準を合わせている相手、いなければ照準のすぐ近く（約 7°）の相手を選ぶ。撃つ瞬間の向きを合わせるだけで、弾は曲がらない
// lock: ロックオン用（少し広めに拾い、歩いている市民は選ばない）
export function aimAssist(me, far, h, lock = false) {
  if (me.cpu) return me.cpu.lock(lock); // CPU が操縦する機体（mscpu.js）
  const GM = me.GM, o = GM.aimRay.o, d = GM.aimRay.d, net = GM.net && GM.net.on ? GM.net : null, L = [];
  const look = (o1, pos, up, vel, size, w) => {
    const x = pos.x - o.x, y = pos.y + up - o.y, z = pos.z - o.z, l = Math.hypot(x, y, z), al = (x * d.x + y * d.y + z * d.z);
    if (al < 8 || Math.hypot(pos.x - me.pos.x, pos.y + up - me.pos.y - h, pos.z - me.pos.z) > far) return;
    const off = Math.acos(clamp(al / l, -1, 1)) - Math.atan(size / l); // 相手の大きさのぶんは「合っている」とみなす
    if (off < (lock ? 0.16 : 0.12)) L.push({ o: o1, s: (Math.max(0, off) + 0.004) * w * (1 + l / 1500), pos, up, vel });
  };
  for (const m of net ? GM.police.mechs.concat(net.sync.mechList()) : GM.police.mechs) if (m !== me && m.ready && !m.dead && !m.gone) { const n = L.length; look(m, m.pos, m.isRaf ? 26 : (m.isMs && m.S.mid) || 10, m.vel || (m.netProxy && m.netProxy.vel), m.isRaf || (m.isMs && m.S.mid) ? 9 : 5, 0.6); const g = L.length > n && m.isF91 && !(Math.floor(me.t * 4) % 2 === 0 && m.pos.distanceToSquared(me.pos) < 90 * 90) ? m.decoy(me.t * 4) : null; if (g) { L[n].pos = g.clone(); L[n].vel = null; } } // 最大稼働の F91: 残像をねらってしまう（すぐ近くでは、半分は本体も見つける）
  for (const f of finsOf(GM, me)) look(f, f.pos, 0, f.vel, 2.5, 0.9); // ν のファンネル（自分のものは除く）
  const H = GM.police.heli; if (H && !H.down) look(H, H.pos, 0, H.vel, 3, 0.7);
  for (const c of net ? GM.allCars().concat(net.cars()) : GM.allCars()) if (!c.exploded) look(c, c.body.pos, 0.3, c.body.v, c.air ? 4 : 2, c.air ? 0.7 : c.body.v.lengthSq() > 4 ? 1 : 1.7);
  for (const p of GM.peds.list) if (p.state !== 'dead' && (!lock || p.role === 'cop' || p.role === 'gang')) look(p, p.pos, 1, p.vel, 0.7, 1.5);
  if (net) {
    for (const r of net.remotes.values()) { const st = r.st; if (st && !st.car && !st.pass && !st.mech && !st.dead && GM.time - r.seen < 3) look(r, r.pos, 1, null, 0.7, 0.8); }
    if (net.world) for (const x of net.world.ph.values()) if (!x.down) look(x, x.pos, 0, null, 3, 0.7);
  }
  L.sort((a, b) => a.s - b.s);
  for (const t of L.slice(0, 6)) { // 建物のかげの相手は選ばない
    const p = new V(t.pos.x, t.pos.y + t.up, t.pos.z);
    if (GM.lineClear(me.pos.x, me.pos.y + h + 5, me.pos.z, p.x, p.y + 0.5, p.z) || GM.lineClear(o.x, o.y, o.z, p.x, p.y + 0.5, p.z)) { t.p = p; return t; }
  }
  return null;
}
// 着くまでの時間ぶん、相手の動く先をねらう（t: aimAssist の結果、speed: 弾の速さ、wait: 撃つまでの時間）
export function leadAim(t, from, out, speed, wait = 0) {
  out.copy(t.p);
  if (t.vel) for (let k = 0; k < 2; k++) out.copy(t.p).addScaledVector(t.vel, wait + from.distanceTo(out) / speed);
  return out;
}
// ロックオンした相手がまだいるか（me の持ち主から見て far 以内）
export function lockAlive(me, t, far) {
  if (me.cpu) { const q = me.cpu.target(); return !!q && !!t && q.o === t.o; }
  const o = t && t.o, GM = me.GM, net = GM.net && GM.net.on ? GM.net : null;
  if (!o || o.dead || o.gone || o.exploded || o.down || o.state === 'dead') return false;
  if (Math.hypot(t.pos.x - me.pos.x, t.pos.y - me.pos.y, t.pos.z - me.pos.z) > far) return false;
  if (o.isFin || o === GM.police.heli || GM.police.mechs.includes(o) || GM.peds.list.includes(o) || GM.allCars().includes(o)) return true;
  if (!net) return false;
  if (net.sync.mechList().includes(o) || net.cars().includes(o) || (net.world && [...net.world.ph.values()].includes(o))) return true;
  const st = o.st; return !!st && [...net.remotes.values()].includes(o) && !st.car && !st.pass && !st.mech && !st.dead && GM.time - o.seen < 3;
}
