// 塔（tower.js）の中や足場にいた人が、落ちる塊といっしょに動く。
// 塊の当たり判定は中の詰まった箱なので、そのままだと中の人は外へ押し出される。ここでは部屋の床・壁・天井だけを塊に合わせて動かし、人をその中にとどめる
import * as THREE from 'three';
import { heightAt } from './world.js';
import { TW, towerAt } from './tower.js';

const V = THREE.Vector3, _l = new V(), _n = new V(), _q = new THREE.Quaternion(), _a = new V(), _b = new V(), _c = new V();
const CS = 4, NX = 18, NY = 67, LOW = 2, SH = 1.6; // マス（towerwreck.js と同じ）、エレベーターの塔の半分の幅
// f 床・c 天井・R 半径（塔の足もとから）。open: 壁も天井もない足場、lift: エレベーターのかご（四角）
const ROOMS = [
  { f: TW.deck, c: TW.ceil, R: 12.65, sh: true }, { f: TW.top, c: TW.topCeil, R: 5.35 },
  { f: TW.roof, c: TW.roof + 3, R: 13, open: true }, { f: TW.topRoof, c: TW.topRoof + 3, R: 5.6, open: true }, { f: TW.gal, c: TW.gal + 3, R: 3, open: true }, { f: TW.nest, c: TW.nest + 3, R: 0.95, open: true },
];
// 床か天井の鉄骨が、この塊に残っているか（まわり 3×3 マス）
function has(F, r, l) {
  if (!F.grp || !F.top) return false; const H = NX * CS / 2, i = Math.floor((l.x + H) / CS), k = Math.floor((l.z + H) / CS);
  for (const y of r.lift ? [r.f, r.c] : r.open ? [r.f - 0.3] : [r.f - 0.3, r.c + 0.3]) {
    const j = Math.min(NY - 1, Math.floor((y + LOW) / CS));
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, z = k + b; if (x >= 0 && z >= 0 && x < NX && z < NX && F.top[x + NX * (z + NX * j)] === 1) return true; }
  }
  return false;
}
// 塊の姿勢と、塔の足もとを原点にした元の場所の行き来
const local = (o, q, F, p, out) => { const t = towerAt(); return out.copy(p).sub(o).applyQuaternion(_q.copy(q).invert()).add(F.anchor).sub(_c.set(t.x, t.y, t.z)); };
const world = (o, q, F, l, out) => { const t = towerAt(); return out.copy(l).add(_c.set(t.x, t.y, t.z)).sub(F.anchor).applyQuaternion(q).add(o); };
const inside = (r, l, m) => l.y > r.f - 0.7 && l.y < r.c + m && (r.lift ? Math.max(Math.abs(l.x), Math.abs(l.z)) < 1.35 + m : Math.hypot(l.x, l.z) < r.R + m);

function enter(h, F, r, tm) { h.twr = { W: F.W, F, r, o: F.grp.position.clone(), q: F.grp.quaternion.clone(), v: null, tm }; }
export function leaveTower(W, h, wait = 1.5) {
  const R = h.twr; if (!R) return; h.twr = null; h.twOut = W.GM.time + wait; // 出たあと少しの間は、同じ塔の塊に押されない
  if (h === W.GM.P) { W.inTw = null; if (R.r.lift) W.GM.tower.hang(null); }
}
// エレベーターに乗っていたとき、かごのある所が落ちたら、かごごと落ちる
export function hangLift(W, h) {
  const y = W.GM.tower.cy, r = { f: y + 0.12, c: y + 2.6, lift: true }; _l.set(0, y + 1, 0);
  for (const F of W.falls) if (F.W.tw && has(F, r, _l)) { enter(h, F, r, W.GM.time); return true; }
  return false;
}
// moveHuman から（wreck.human）。塔の部屋にいる間は床の高さを返し、いなければ null
export function towerRide(W, h, dt) {
  const GM = W.GM, p = h.pos, v = h.vel, me = h === GM.P, now = GM.time; let R = h.twr;
  if (!R) {
    if (!W.falls.length) return null;
    for (const F of W.falls) { // 落ちはじめ: 部屋にいる人をつかむ
      if (!F.W.tw || !F.grp || F.gen || F.t > 0.3 || F.mode === 'sink') continue;
      world(F.grp.position, F.grp.quaternion, F, _l.set(0, 0, 0), _a); if (p.distanceToSquared(_a) > 300 * 300) continue;
      local(F.grp.position, F.grp.quaternion, F, p, _l); const r = ROOMS.find((r) => inside(r, _l, r.open ? 0 : 0.3) && has(F, r, _l)); if (r) { enter(h, F, r, now); R = h.twr; break; }
    }
    if (!R) return null;
  }
  // 前のフレームの塊の中での位置
  const r = R.r; if (now - R.tm > 0.5) { leaveTower(W, h, 0); return null; } R.tm = now;
  local(R.o, R.q, R.F, p, _l);
  if (!W.falls.includes(R.F) || !has(R.F, r, _l)) { const F = W.falls.find((F) => F.W === R.W && has(F, r, _l)); if (!F) { leaveTower(W, h); return null; } R.F = F; } // 割れた: 自分のいる側の塊へ
  const F = R.F, G = F.grp, th = heightAt(p.x, p.z), sink = F.mode === 'sink';
  world(R.o, R.q, F, _l, _a); world(G.position, G.quaternion, F, _l, _b); _b.sub(_a); p.add(_b); R.o.copy(G.position); R.q.copy(G.quaternion);
  if (dt > 0) { // 部屋が急に止まった: その衝撃でけが（部屋が壊れながら受け止めるので、外で落ちるより軽い）
    _b.divideScalar(dt); if (R.v) { const d = _b.distanceTo(R.v); if (!sink && d > 8 && !(h.mvT > 0)) { h.mvT = 0.7; if (me) { if (!h.dead && !(h.inv > 0)) { GM.damagePlayer((d - 5) * 2); GM.thud(p, Math.min(30, d)); GM.camShake(Math.min(1.2, d / 25)); } } else W.bump(h, me, d, _n.set(0, 1, 0), F); } R.v.copy(_b); } else R.v = _b.clone();
  }
  const rad = h.r || 0.3; let floor = -1e9, crush = false;
  const push = (feet, x, y, z, d) => { // 部屋の中での向き (x, y, z) へ d だけ押す
    _n.set(x, y, z).applyQuaternion(G.quaternion);
    if (feet && _n.y > 0.55) { floor = Math.max(floor, p.y + d / _n.y); if (_n.y < 0.9) { p.x += _n.x * 4 * dt; p.z += _n.z * 4 * dt; } return; } // 立てる面。かたむくとすべる
    if (d <= 0) return; p.addScaledVector(_n, d); const c = v.dot(_n); if (c < 0) v.addScaledVector(_n, -c); if (_n.y < -0.3) crush = true;
  };
  for (let it = 0; it < 2; it++) for (const e of [rad, 1.35]) {
    local(G.position, G.quaternion, F, _a.set(p.x, p.y + e, p.z), _l); const feet = e === rad, up = feet ? 0.3 : 0; // up: 床から少し浮いていても立っているとみなす
    if (r.open) { if (feet) { if (Math.hypot(_l.x, _l.z) > r.R || _l.y < r.f - 1 || _l.y > r.f + 6) { leaveTower(W, h); return null; } if (_l.y < r.f + rad + up) push(true, 0, 1, 0, r.f + rad - _l.y); } continue; }
    if (_l.y < r.f + rad + up) push(feet, 0, 1, 0, r.f + rad - _l.y);
    if (_l.y > r.c - rad - up) push(feet, 0, -1, 0, _l.y - r.c + rad);
    if (r.lift) { for (const [k, x, z] of [['x', 1, 0], ['z', 0, 1]]) { const s = Math.sign(_l[k]) || 1, d = Math.abs(_l[k]) - 1.3 + rad; if (d > -up) push(feet, -s * x, 0, -s * z, d); } continue; }
    const D = Math.hypot(_l.x, _l.z); if (D > r.R - rad - up) push(feet, -_l.x / D, 0, -_l.z / D, D - r.R + rad);
    if (r.sh) { const a = SH + rad - Math.abs(_l.x), b = SH + rad - Math.abs(_l.z); if (a > -up && b > -up && (a > 0 || b > 0)) { if (a < b) push(feet, Math.sign(_l.x) || 1, 0, 0, a); else push(feet, 0, 0, Math.sign(_l.z) || 1, b); } }
  }
  if (me) { W.inTw = F.W; if (r.lift) { const t = towerAt(); world(G.position, G.quaternion, F, _l.set(0, r.f - 0.12, 0), _a).sub(_c.set(t.x, t.y, t.z)); GM.tower.hang(_a, G.quaternion); } }
  if (p.y < th || floor < th) { // 部屋の床が地面より下: 地面に立つ
    floor = Math.max(floor, th); if (p.y < th) p.y = th;
    if (sink && (crush || p.y - th < 0.1)) { leaveTower(W, h); return th; } // 部屋がくだけて沈んだ
  }
  h.onMover = null; return floor;
}
