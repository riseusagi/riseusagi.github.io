// 道の地図（A*）・目的地へ走る運転・手配度と警察（パトカー・警官・ヘリ）・サイレン
import * as THREE from 'three';
import { G, ROADS, lineClass, segExists, lineCenter, roadQuery, lanePoint, heightAt, urban } from './world.js';
import { clamp } from './noise.js';
import { Vehicle } from './vehicle.js';
import { CARS } from './cars.js';

const V = THREE.Vector3;
const _a = { x: 0, z: 0 }, _b = { x: 0, z: 0 }, _lp = { x: 0, z: 0, dx: 0, dz: 0 };
const _v = new V();

// ---------------------------------------------------------------- 道の地図
export function nodeXZ(cx, cz, out = { x: 0, z: 0 }) {
  lineCenter(0, cx, cz * G, _a); lineCenter(1, cz, cx * G, _b);
  out.x = _a.x; out.z = _b.z; return out;
}
function arms(cx, cz) {
  const L = [];
  if (segExists(0, cx, cz)) L.push([cx, cz + 1, 0, cx, cz, 1]);
  if (segExists(0, cx, cz - 1)) L.push([cx, cz - 1, 0, cx, cz - 1, -1]);
  if (segExists(1, cz, cx)) L.push([cx + 1, cz, 1, cz, cx, 1]);
  if (segExists(1, cz, cx - 1)) L.push([cx - 1, cz, 1, cz, cx - 1, -1]);
  return L;
}
// 場所から近い道の両端の交差点
function ends(x, z) {
  const rq = roadQuery(x, z, 90);
  if (!rq) { const cx = Math.round(x / G), cz = Math.round(z / G); return { list: [[cx, cz, Math.hypot(cx * G - x, cz * G - z)]], a: -1 }; }
  const { a, i, s } = rq;
  const k = Math.floor(s / G);
  const n0 = a === 0 ? [i, k] : [k, i], n1 = a === 0 ? [i, k + 1] : [k + 1, i];
  return { list: [[n0[0], n0[1], s - k * G], [n1[0], n1[1], (k + 1) * G - s]], a, i, s, k };
}
const key = (cx, cz) => (cx + 30000) * 60000 + (cz + 30000);

// A*: (x0,z0) → (x1,z1) の道すじ（点の列）
export function findPath(x0, z0, x1, z1, maxExp = 4000) {
  const S = ends(x0, z0), T = ends(x1, z1);
  const pts = [];
  // 同じ区間
  if (S.a >= 0 && S.a === T.a && S.i === T.i && S.k === T.k) {
    const dir = T.s > S.s ? 1 : -1;
    for (let s = S.s; (T.s - s) * dir > 0; s += dir * 12) { lineCenter(S.a, S.i, s, _a); pts.push({ x: _a.x, z: _a.z }); }
    pts.push({ x: x1, z: z1 });
    return pts;
  }
  const goal = new Map(); for (const [cx, cz, c] of T.list) goal.set(key(cx, cz), c);
  const gx = x1 / G, gz = z1 / G;
  const open = [], came = new Map(), gs = new Map();
  const push = (n) => { open.push(n); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (open[p].f <= open[i].f) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
  const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < open.length && open[l].f < open[m].f) m = l; if (r < open.length && open[r].f < open[m].f) m = r; if (m === i) break; [open[m], open[i]] = [open[i], open[m]]; i = m; } } return top; };
  for (const [cx, cz, c] of S.list) { const k = key(cx, cz); gs.set(k, c); came.set(k, null); push({ cx, cz, g: c, f: c + (Math.abs(cx - gx) + Math.abs(cz - gz)) * G * 0.75 }); }
  let best = Infinity, bestK = null, exp = 0;
  while (open.length && exp++ < maxExp) {
    const n = pop();
    const k = key(n.cx, n.cz);
    if (n.g > (gs.get(k) ?? Infinity)) continue;
    if (n.f >= best) break;
    if (goal.has(k)) { const tot = n.g + goal.get(k); if (tot < best) { best = tot; bestK = n; } }
    for (const [nx, nz, a, i] of arms(n.cx, n.cz)) {
      const cls = lineClass(i);
      const g = n.g + G * (cls <= 1 ? 0.72 : cls === 2 ? 1 : 1.3);
      const nk = key(nx, nz);
      if (g < (gs.get(nk) ?? Infinity)) { gs.set(nk, g); came.set(nk, [n.cx, n.cz, a, i]); push({ cx: nx, cz: nz, g, f: g + (Math.abs(nx - gx) + Math.abs(nz - gz)) * G * 0.72 }); }
    }
  }
  if (!bestK) return [{ x: x1, z: z1 }];
  // 交差点の列を組み立てる
  const chain = [];
  let cur = [bestK.cx, bestK.cz];
  while (cur) { const c = came.get(key(cur[0], cur[1])); chain.push([cur[0], cur[1], c ? c[2] : -1, c ? c[3] : -1]); cur = c ? [c[0], c[1]] : null; }
  chain.reverse();
  // 出発点 → 最初の交差点
  if (S.a >= 0) {
    const n0 = chain[0], ns = S.a === 0 ? n0[1] * G : n0[0] * G;
    const dir = ns > S.s ? 1 : -1;
    for (let s = S.s; (ns - s) * dir > 6; s += dir * 12) { lineCenter(S.a, S.i, s, _a); pts.push({ x: _a.x, z: _a.z }); }
  }
  for (let j = 0; j < chain.length; j++) {
    const [cx, cz, a, i] = chain[j];
    if (j > 0) {
      const [px, pz] = chain[j - 1];
      const s0 = a === 0 ? pz * G : px * G, s1 = a === 0 ? cz * G : cx * G, dir = s1 > s0 ? 1 : -1;
      for (let s = s0 + dir * 12; (s1 - s) * dir > 6; s += dir * 12) { lineCenter(a, i, s, _a); pts.push({ x: _a.x, z: _a.z }); }
    }
    const q = nodeXZ(cx, cz); pts.push({ x: q.x, z: q.z, node: true });
  }
  // 最後の交差点 → 目的地
  if (T.a >= 0) {
    const nl = chain[chain.length - 1], ns = T.a === 0 ? nl[1] * G : nl[0] * G;
    const dir = T.s > ns ? 1 : -1;
    for (let s = ns + dir * 12; (T.s - s) * dir > 4; s += dir * 12) { lineCenter(T.a, T.i, s, _a); pts.push({ x: _a.x, z: _a.z }); }
  }
  pts.push({ x: x1, z: z1 });
  return pts;
}

// ---------------------------------------------------------------- 点の列に沿って走る（パトカー・レースの相手）
export function navDrive(car, pts, dt, { vmax = 30, aim = null, brakeAt = 0, avoid = null } = {}) {
  const N = car.nav || (car.nav = { i: 0, stuckT: 0, revT: 0, pts: null });
  if (N.pts !== pts) { N.pts = pts; N.i = 0; }
  const b = car.body, pos = b.pos, fwd = b.ax[2], left = b.ax[0], I = car.input;
  // 通り過ぎた点を進める
  while (N.i < pts.length - 1) {
    const p = pts[N.i], dx = p.x - pos.x, dz = p.z - pos.z;
    if (dx * fwd.x + dz * fwd.z < 2 || dx * dx + dz * dz < 64) N.i++; else break;
  }
  const sp = car.speed;
  // 先読み点
  let tx, tz;
  if (aim) { tx = aim.x; tz = aim.z; }
  else {
    const Ld = clamp(6 + sp * 0.45, 8, 26);
    tx = pts[N.i].x; tz = pts[N.i].z;
    let acc = Math.hypot(tx - pos.x, tz - pos.z);
    for (let k = N.i + 1; k < pts.length && acc < Ld; k++) {
      const seg = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
      if (acc + seg >= Ld) { const t = (Ld - acc) / seg; tx = pts[k - 1].x + (pts[k].x - pts[k - 1].x) * t; tz = pts[k - 1].z + (pts[k].z - pts[k - 1].z) * t; break; }
      acc += seg; tx = pts[k].x; tz = pts[k].z;
    }
  }
  // 前の車をよける（左から追い越す。詰まったら速度を落とす）
  let slowTo = Infinity;
  if (avoid) {
    let bestD = 22, bl = 0, bo = null;
    for (const o of avoid) {
      if (o === car || !o.body) continue;
      const ox = o.body.pos.x - pos.x, oz = o.body.pos.z - pos.z;
      const on = ox * fwd.x + oz * fwd.z; if (on < 1 || on > bestD) continue;
      const ol = ox * left.x + oz * left.z; if (Math.abs(ol) > 2.4) continue;
      bestD = on; bl = ol; bo = o;
    }
    if (bo) {
      const side = bl > 0.4 ? -1 : 1;
      const k = clamp(1 - (bestD - 4) / 18, 0, 1);
      tx += left.x * side * 3.4 * k; tz += left.z * side * 3.4 * k;
      if (bestD < 8) slowTo = Math.max(4, (bo.speed || 0) + 2);
    }
  }
  const dx = tx - pos.x, dz = tz - pos.z, dist = Math.max(3, Math.hypot(dx, dz));
  const lat = dx * left.x + dz * left.z, lon = dx * fwd.x + dz * fwd.z;
  const kap = 2 * lat / (dist * dist);
  let steer = clamp(-Math.atan(car.spec.geo.wb * kap) / car.maxSteer(), -1, 1);
  if (lon < 0 && !aim) steer = lat > 0 ? -1 : 1;
  // 目標速度: 先の曲がり角で落とす
  let vt = vmax;
  if (!aim) {
    let acc = 0, prev = pos;
    for (let k = N.i; k < pts.length - 1 && acc < 90; k++) {
      const p = pts[k], q = pts[k + 1];
      acc += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p;
      const ax = q.x - p.x, az = q.z - p.z;
      const bx = k > 0 ? p.x - pts[k - 1].x : ax, bz = k > 0 ? p.z - pts[k - 1].z : az;
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la < 0.1 || lb < 0.1) continue;
      const ang = Math.acos(clamp((ax * bx + az * bz) / (la * lb), -1, 1));
      const vc = ang > 1.1 ? 9 : ang > 0.6 ? 13 : ang > 0.25 ? 20 : vmax;
      vt = Math.min(vt, Math.sqrt(vc * vc + 2 * 6.5 * acc));
    }
    if (N.i >= pts.length - 1) vt = Math.min(vt, Math.sqrt(2 * 5 * Math.max(0, dist - brakeAt)));
  }
  vt = Math.min(vt, slowTo);
  // 後ろ向きに詰まった
  if (N.revT > 0) {
    N.revT -= dt;
    I.up = 0; I.down = 1; I.hand = 0; I.steer = -steer;
    return;
  }
  const err = vt - car.vf;
  I.up = clamp(err * 0.45 + 0.25, 0, 1); I.down = err < -1.5 ? clamp(-err * 0.3, 0, 1) : 0; I.hand = 0; I.steer = steer;
  if (Math.abs(steer) > 0.9 && sp > 18) I.up *= 0.4;
  if (I.up > 0.5 && sp < 1.2) { N.stuckT += dt; if (N.stuckT > 1.4) { N.stuckT = 0; N.revT = 1.2 + Math.random() * 0.6; } } else N.stuckT = Math.max(0, N.stuckT - dt * 2);
}

// ---------------------------------------------------------------- 警察
const LEVEL_HEAT = [0, 1, 5, 12, 24, 40];
export class Police {
  constructor(GM) {
    this.GM = GM;
    this.level = 0; this.heat = 0;
    this.cars = [];
    this.unseenT = 0; this.seenFlag = false; this.spawnT = 0;
    this.lastPos = new V();
    this.heli = null;
    this.mOn = [this.mat(0xff2030), this.mat(0x2050ff)];
    this.mOff = [this.mat(0x551010), this.mat(0x101a55)];
    this.barGeo = new THREE.BoxGeometry(0.5, 0.12, 0.24);
    this.baseGeo = new THREE.BoxGeometry(1.16, 0.06, 0.3);
    this.baseMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.5 });
    this.whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.35, metalness: 0.2 });
    this.flashT = 0;
    this.siren = null;
  }
  mat(c) { return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0, roughness: 0.3 }); }

  // 罪: points を heat に足す（手配なしなら目撃が必要なもの: kind で判断）
  crime(points, pos, kind) {
    if (points <= 0 && kind !== 'gun') return;
    const GM = this.GM;
    if (kind === 'gun') {
      // 発砲: 警官が近くで見ていれば手配
      if (this.level === 0 && this.copNear(pos, 45)) this.addHeat(2);
      return;
    }
    const serious = kind === 'kill' || kind === 'copkill' || kind === 'boom' || kind === 'copcar';
    if (this.level > 0 || serious || this.copNear(pos, 55)) this.addHeat(points);
    void GM;
  }
  addHeat(n) {
    this.heat += n;
    let L = 0; for (let k = 1; k < LEVEL_HEAT.length; k++) if (this.heat >= LEVEL_HEAT[k]) L = k;
    if (L > this.level) this.setLevel(L);
    this.unseenT = 0;
  }
  setLevel(L) {
    const GM = this.GM;
    const was = this.level;
    this.level = clamp(L, 0, 5);
    this.heat = Math.max(this.heat, LEVEL_HEAT[this.level]);
    if (this.level > was) { GM.ui.stars(this.level, true); this.unseenT = 0; this.lastPos.copy(GM.focusPos()); if (was === 0) GM.toast('警察に追われている！ 見られないように逃げきろう', 3); }
    if (this.level === 0 && was > 0) this.clear();
  }
  clear(msg = '手配が解除された') {
    const GM = this.GM;
    this.level = 0; this.heat = 0; this.unseenT = 0; GM.P.shotCop = false;
    GM.ui.stars(0);
    if (msg) GM.toast(msg, 2.5);
    // パトカーは帰る
    for (const c of [...this.cars]) {
      if (c.cop.out > 0) { c.cop.mode = 'wait'; continue; }
      this.release(c);
    }
    if (this.heli) this.heli.leave = true;
  }
  release(c) {
    const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1);
    c.cop.mode = 'patrol'; this.setBar(c, false);
    if (c.exploded) this.GM.traffic.adopt(c); else this.GM.traffic.adoptDriving(c);
  }
  copNear(pos, r) {
    const GM = this.GM;
    for (const c of this.cars) if (c.body.pos.distanceTo(pos) < r) return true;
    for (const c of GM.traffic.cars) if (c.cop && c.body.pos.distanceTo(pos) < r && GM.lineClear(c.body.pos.x, c.body.pos.y + 1.2, c.body.pos.z, pos.x, pos.y + 1, pos.z)) return true;
    for (const p of GM.peds.list) if (p.role === 'cop' && p.state !== 'dead' && p.pos.distanceTo(pos) < r) return true;
    return false;
  }
  spotted() { this.unseenT = 0; this.seenFlag = true; this.lastPos.copy(this.GM.focusPos()); }

  // ------------------------------------------------------------ パトカー
  livery(c) {
    const g = c.spec.geo;
    const bar = new THREE.Group();
    const base = new THREE.Mesh(this.baseGeo, this.baseMat); bar.add(base);
    const r = new THREE.Mesh(this.barGeo, this.mOff[0]); r.position.set(0.29, 0.08, 0); bar.add(r);
    const bl = new THREE.Mesh(this.barGeo, this.mOff[1]); bl.position.set(-0.29, 0.08, 0); bar.add(bl);
    bar.position.set(0, g.roofH + 0.02, (g.zA + g.zD) / 2);
    c.model.group.add(bar);
    // 白いドア（ツートン）
    const door = new THREE.BoxGeometry(0.02, Math.max(0.3, g.yBelt - 0.42), Math.max(1.2, (g.zA - g.zD) * 0.95));
    for (const s of [1, -1]) {
      const m = new THREE.Mesh(door, this.whiteMat);
      m.position.set(s * (g.W / 2 + 0.005), 0.42 + (g.yBelt - 0.42) / 2, (g.zA + g.zD) / 2 + 0.05);
      c.model.group.add(m);
    }
    c.cop = { mode: 'patrol', bar: [r, bl], path: null, pathT: 0, out: 0, crew: 2, seeT: 0, lostT: 0, stopT: 0 };
    c.model.paint.color.setHex(0x0d0f14);
    c.color = 0x0d0f14;
  }
  setBar(c, on) { c.cop.on = on; c.cop.bar[0].material = on ? this.mOn[0] : this.mOff[0]; c.cop.bar[1].material = on ? this.mOn[1] : this.mOff[1]; }
  makeCar(x, z, yaw, speed, type = 'sedan') {
    const GM = this.GM;
    const c = new Vehicle(type, CARS[type], { color: 0x0d0f14, scene: GM.scene, plateTex: GM.M.plateTex });
    c.spawn(x, heightAt(x, z), z, yaw, speed);
    GM.world.add(c.body);
    this.livery(c);
    c.assist.steer = false;
    return c;
  }
  // 交通のパトカーを追跡に加える
  recruit(c) {
    this.GM.traffic.detach(c);
    c.assist.steer = false;
    c.cop.mode = 'chase'; c.cop.pathT = 0;
    this.setBar(c, true);
    this.cars.push(c);
  }
  trySpawnChaser() {
    const GM = this.GM, fp = GM.focusPos(), cam = GM.camera;
    cam.getWorldDirection(_v);
    for (let tries = 0; tries < 10; tries++) {
      const ang = Math.random() * Math.PI * 2, r = (tries < 5 ? 95 : 140) + Math.random() * 80;
      const x = fp.x + Math.cos(ang) * r, z = fp.z + Math.sin(ang) * r;
      const rq = roadQuery(x, z, 25);
      if (!rq) continue;
      const fr = rq.s / G - Math.floor(rq.s / G);
      if (fr < 0.2 || fr > 0.8) continue;
      // プレイヤーへ向かう向き
      const tdx = fp.x - x, tdz = fp.z - z;
      const dir = rq.tx * tdx + rq.tz * tdz >= 0 ? 1 : -1;
      lanePoint(rq.a, rq.i, rq.s, dir, 0, _lp);
      const dd = Math.hypot(_lp.x - cam.position.x, _lp.z - cam.position.z);
      if (dd < 200 && ((_lp.x - cam.position.x) * _v.x + (_lp.z - cam.position.z) * _v.z) / dd > 0.3) continue;
      let clear = true;
      for (const c of GM.allCars()) if ((c.body.pos.x - _lp.x) ** 2 + (c.body.pos.z - _lp.z) ** 2 < 14 * 14) { clear = false; break; }
      if (!clear) continue;
      const type = this.level >= 4 && Math.random() < 0.4 ? 'suv' : this.level >= 3 && Math.random() < 0.45 ? 'muscle' : 'sedan';
      const c = this.makeCar(_lp.x, _lp.z, Math.atan2(_lp.dx, _lp.dz), 12, type);
      c.cop.mode = 'chase'; this.setBar(c, true);
      c.cop.crew = type === 'suv' ? 3 : 2;
      this.cars.push(c);
      return c;
    }
    return null;
  }
  removeCar(c) {
    const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1);
    this.GM.world.remove(c.body); c.dispose();
  }
  // プレイヤーが乗っ取った
  detach(c) { const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1); if (c.cop) { c.cop.mode = 'stolen'; this.setBar(c, false); } }
  boarded(p) {
    const c = p.car;
    if (c && c.cop && c.cop.out === 0 && c.cop.mode !== 'stolen') c.cop.mode = this.level > 0 ? 'chase' : 'wait';
  }
  deploy(c) {
    const GM = this.GM, b = c.body, g = c.spec.geo;
    c.cop.mode = 'stop'; c.cop.out = 0;
    for (let k = 0; k < c.cop.crew; k++) {
      const s = k % 2 === 0 ? 1 : -1;
      const x = b.pos.x + b.ax[0].x * s * (g.W / 2 + 0.7) + b.ax[2].x * (k > 1 ? -1.2 : 0.3);
      const z = b.pos.z + b.ax[0].z * s * (g.W / 2 + 0.7) + b.ax[2].z * (k > 1 ? -1.2 : 0.3);
      const w = this.level >= 4 ? (Math.random() < 0.5 ? 'rifle' : 'smg') : this.level >= 3 && Math.random() < 0.4 ? 'shotgun' : 'pistol';
      GM.peds.add({ role: 'cop', state: 'armed', x, z, weapon: w, car: c, speed: 5 });
      c.cop.out++;
    }
  }

  // ------------------------------------------------------------ ヘリ
  makeHeli() {
    const GM = this.GM;
    const grp = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: 0x15192a, roughness: 0.35, metalness: 0.5 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.4, metalness: 0.3 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0b1016, roughness: 0.05, metalness: 0.9 });
    const cab = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), body); cab.scale.set(1.15, 1.05, 2.1); grp.add(cab);
    const gl = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), glass); gl.scale.set(1.0, 0.9, 1.4); gl.rotation.x = Math.PI / 2.4; gl.position.set(0, 0.15, 1.1); grp.add(gl);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.28, 2.4), white); stripe.position.set(0, -0.25, -0.2); grp.add(stripe);
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.32, 5.2, 10), body); tail.rotation.x = Math.PI / 2; tail.position.set(0, 0.25, -4.2); grp.add(tail);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.7), body); fin.position.set(0, 0.7, -6.6); grp.add(fin);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.6, 8), body); mast.position.y = 1.25; grp.add(mast);
    const rotor = new THREE.Group(); rotor.position.y = 1.55;
    for (let k = 0; k < 4; k++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 5.4), body); bl.position.z = 2.7; const arm = new THREE.Group(); arm.rotation.y = k * Math.PI / 2; arm.add(bl); rotor.add(arm); }
    grp.add(rotor);
    const tr = new THREE.Group(); tr.position.set(0.2, 0.8, -6.6);
    for (let k = 0; k < 2; k++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.3, 0.12), body); bl.rotation.x = k * Math.PI / 2; tr.add(bl); }
    grp.add(tr);
    for (const s of [1, -1]) { const sk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6), white); sk.rotation.x = Math.PI / 2; sk.position.set(s * 0.95, -1.35, 0); grp.add(sk); }
    grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const spot = new THREE.SpotLight(0xf0f4ff, 0, 140, 0.16, 0.5, 1.2);
    spot.position.set(0, -1.2, 1.4); grp.add(spot); grp.add(spot.target);
    const fp = GM.focusPos();
    const ang = Math.random() * Math.PI * 2;
    const pos = new V(fp.x + Math.cos(ang) * 260, heightAt(fp.x, fp.z) + 70, fp.z + Math.sin(ang) * 260);
    grp.position.copy(pos);
    GM.scene.add(grp);
    this.heli = { grp, rotor, tr, spot, pos, vel: new V(), yaw: 0, hp: 650, fireT: 3, down: false, leave: false, t: 0, seeT: 0 };
  }
  hurtHeli(dmg, byPlayer) {
    const H = this.heli; if (!H || H.down) return;
    H.hp -= dmg;
    if (H.hp <= 0) {
      H.down = true; H.vel.y = -2;
      const GM = this.GM;
      GM.effects.explode(H.pos, H.vel); GM.audio.explosion(H.pos);
      if (byPlayer) { GM.reward(1500, 'ヘリを撃ち落とした'); this.addHeat(8); }
    }
  }
  updateHeli(dt) {
    const GM = this.GM, H = this.heli, fp = GM.focusPos();
    H.t += dt;
    H.rotor.rotation.y += dt * 32; H.tr.rotation.x += dt * 40;
    if (H.down) {
      H.vel.y -= 9.8 * dt; H.pos.addScaledVector(H.vel, dt); H.yaw += dt * 3;
      if (Math.random() < 0.6) GM.effects.smoke.emit(H.pos.x, H.pos.y, H.pos.z, 0, 1, 0, 2.5, 1.5, 5, 0.1, 0.1, 0.1, 0.6, 0.8, 0.3);
      const gh = heightAt(H.pos.x, H.pos.z);
      if (H.pos.y < gh + 1) { GM.effects.explode(H.pos, _v.set(0, 0, 0)); GM.audio.explosion(H.pos); GM.blast(H.pos, 14, false); this.killHeli(); return; }
    } else {
      // 目標: プレイヤーの上空をゆっくり回る
      const gh = heightAt(fp.x, fp.z);
      const a = H.t * 0.25;
      const tx = H.leave ? H.pos.x + (H.pos.x - fp.x) : fp.x + Math.cos(a) * 28, tz = H.leave ? H.pos.z + (H.pos.z - fp.z) : fp.z + Math.sin(a) * 28;
      const ty = H.leave ? H.pos.y + 20 : gh + 42;
      _v.set(tx - H.pos.x, ty - H.pos.y, tz - H.pos.z);
      const l = _v.length(), sp = Math.min(32, l * 0.6);
      if (l > 0.1) _v.multiplyScalar(sp / l);
      H.vel.lerp(_v, 1 - Math.exp(-1.2 * dt));
      H.pos.addScaledVector(H.vel, dt);
      const ty2 = Math.atan2(fp.x - H.pos.x, fp.z - H.pos.z);
      let d = ty2 - H.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); H.yaw += d * (1 - Math.exp(-1.5 * dt));
      if (H.leave && Math.hypot(H.pos.x - fp.x, H.pos.z - fp.z) > 400) { this.killHeli(); return; }
      // 見る・撃つ
      H.seeT -= dt;
      if (H.seeT <= 0) { H.seeT = 0.4; H.sees = !H.leave && GM.lineClear(H.pos.x, H.pos.y - 1.5, H.pos.z, fp.x, fp.y + 1.2, fp.z); if (H.sees) this.spotted(); }
      H.fireT -= dt;
      if (H.sees && H.fireT <= 0 && this.level >= 4 && !GM.P.dead) {
        H.fireT = 0.14; H.burst = (H.burst || 0) + 1;
        if (H.burst > 6) { H.burst = 0; H.fireT = 2.2 + Math.random() * 1.5; }
        const shooter = { pos: _v.set(H.pos.x, H.pos.y - 2.6, H.pos.z), yaw: Math.atan2(fp.x - H.pos.x, fp.z - H.pos.z), role: 'cop' };
        GM.arms.npcFire(shooter, 'rifle');
      }
    }
    H.grp.position.copy(H.pos);
    H.grp.rotation.set(clamp(H.vel.length() * 0.012, -0.3, 0.3), H.yaw, Math.sin(H.t * 0.7) * 0.04);
    // 夜はサーチライト
    H.spot.intensity = GM.night > 0.3 && !H.down ? 2600 * GM.night : 0;
    if (H.spot.intensity > 0) { H.grp.worldToLocal(H.spot.target.position.set(fp.x, fp.y, fp.z)); }
  }
  killHeli() { const H = this.heli; this.GM.scene.remove(H.grp); H.grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); this.heli = null; }

  // ------------------------------------------------------------ サイレン・ローター
  initAudio() {
    const A = this.GM.audio;
    if (!A.ctx || this.siren) return;
    const ctx = A.ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 800;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 803;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
    const g = ctx.createGain(); g.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 12; pan.rolloffFactor = 1.1;
    o.connect(f); o2.connect(g2).connect(f); f.connect(g).connect(pan).connect(A.master);
    o.start(); o2.start();
    // ヘリのローター
    const rs = ctx.createBufferSource(); rs.buffer = A.brown; rs.loop = true;
    const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 260;
    const rg = ctx.createGain(); rg.gain.value = 0;
    const am = ctx.createGain(); am.gain.value = 0.5;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 17;
    const lg = ctx.createGain(); lg.gain.value = 0.5;
    lfo.connect(lg).connect(am.gain);
    const rpan = ctx.createPanner(); rpan.panningModel = 'equalpower'; rpan.distanceModel = 'inverse'; rpan.refDistance = 30; rpan.rolloffFactor = 1;
    rs.connect(rf).connect(am).connect(rg).connect(rpan).connect(A.master);
    rs.start(); lfo.start();
    this.siren = { o, o2, g, pan, rg, rpan };
  }
  updateAudio(dt) {
    const A = this.GM.audio;
    if (!A.ctx || A.ctx.state !== 'running') return;
    this.initAudio();
    const S = this.siren, t = A.ctx.currentTime, fp = this.GM.focusPos();
    let near = null, nd = 1e9;
    for (const c of this.cars) { if (!c.cop.on) continue; const d = c.body.pos.distanceTo(fp); if (d < nd) { nd = d; near = c; } }
    if (near) {
      const p = near.body.pos;
      const set = (pn) => { if (pn.positionX) { pn.positionX.value = p.x; pn.positionY.value = p.y + 1; pn.positionZ.value = p.z; } else pn.setPosition(p.x, p.y + 1, p.z); };
      set(S.pan);
      const yelp = this.level >= 3;
      const ph = yelp ? (t * 3.2) % 1 : (Math.sin(t * Math.PI * 2 / 3.6) * 0.5 + 0.5);
      const fr = yelp ? 650 + 650 * (ph < 0.5 ? ph * 2 : 2 - ph * 2) : 620 + 640 * ph;
      S.o.frequency.setTargetAtTime(fr, t, 0.02); S.o2.frequency.setTargetAtTime(fr * 1.004, t, 0.02);
      S.g.gain.setTargetAtTime(0.11, t, 0.1);
    } else S.g.gain.setTargetAtTime(0, t, 0.2);
    const H = this.heli;
    if (H && !H.down) {
      const p = H.pos;
      if (S.rpan.positionX) { S.rpan.positionX.value = p.x; S.rpan.positionY.value = p.y; S.rpan.positionZ.value = p.z; } else S.rpan.setPosition(p.x, p.y, p.z);
      S.rg.gain.setTargetAtTime(1.4, t, 0.3);
    } else S.rg.gain.setTargetAtTime(0, t, 0.4);
  }

  // ------------------------------------------------------------ 毎フレーム
  update(dt) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos();
    const tgtCar = P.car;
    // サイレン中のパトカー（一般車がゆずる）
    GM.traffic.sirens = this.level > 0 ? this.cars.filter((c) => c.cop.on && c.cop.mode === 'chase') : null;
    // 光の点滅
    this.flashT += dt;
    const ph = Math.floor(this.flashT / 0.14) % 4;
    this.mOn[0].emissiveIntensity = ph === 0 || ph === 1 ? 6 : 0.2;
    this.mOn[1].emissiveIntensity = ph === 2 || ph === 3 ? 7 : 0.2;
    // 交通のパトカー（巡回中）
    if (this.level > 0) for (const c of [...GM.traffic.cars]) {
      if (!c.cop || c.exploded || c.cop.mode === 'stolen') continue;
      const d = c.body.pos.distanceTo(fp);
      if (d < 160 && (this.level >= 2 || d < 90)) this.recruit(c);
    }
    // 足りないパトカーを呼ぶ
    if (this.level > 0) {
      const want = [0, 1, 2, 3, 4, 5][this.level];
      let active = 0; for (const c of this.cars) if (c.cop.mode === 'chase') active++;
      this.spawnT -= dt;
      if (active < want && this.spawnT <= 0) { this.trySpawnChaser(); this.spawnT = this.level >= 3 ? 2.5 : 5; }
      if (this.level >= 4 && !this.heli) this.makeHeli();
    }
    // 見つかっているか
    this.seenFlag = false;
    for (const c of [...this.cars]) {
      const b = c.body;
      const d = b.pos.distanceTo(fp);
      if (c.exploded || b.ax[1].y < 0.3) {
        c.cop.deadT = (c.cop.deadT || 0) + dt;
        if (c.exploded || c.cop.deadT > 4) { const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1); this.setBar(c, false); GM.traffic.adopt(c); }
        continue;
      }
      c.cop.seeT -= dt;
      if (c.cop.seeT <= 0) { c.cop.seeT = 0.35 + Math.random() * 0.15; c.cop.sees = d < 110 && GM.lineClear(b.pos.x, b.pos.y + 1.2, b.pos.z, fp.x, fp.y + 1.2, fp.z); }
      if (c.cop.sees && this.level > 0) this.spotted();
      if (d > 420) { this.removeCar(c); continue; }
      const m = c.cop.mode;
      c.lights = GM.night > 0.45;
      if (m === 'chase' && this.level > 0) {
        if (!tgtCar && d < 16 && !P.dead) { c.input.up = 0; c.input.down = 1; if (c.speed < 2) this.deploy(c); continue; }
        // 近くで見えていれば直接ねらう
        if (d < 55 && c.cop.sees) {
          const tv = tgtCar ? tgtCar.body.v : P.vel;
          const lead = clamp(d / 25, 0.2, 1.2);
          _v.set(fp.x + tv.x * lead, 0, fp.z + tv.z * lead);
          // 手配 1 なら横につける（ぶつけない）
          if (this.level <= 1 && tgtCar) { const side = (b.pos.x - fp.x) * tgtCar.body.ax[0].x + (b.pos.z - fp.z) * tgtCar.body.ax[0].z > 0 ? 1 : -1; _v.x += tgtCar.body.ax[0].x * side * 3; _v.z += tgtCar.body.ax[0].z * side * 3; }
          navDrive(c, c.cop.path || [{ x: _v.x, z: _v.z }], dt, { vmax: this.level >= 3 ? 40 : 32, aim: _v, avoid: this.level >= 3 ? null : GM.traffic.cars });
          // 止まった車の横で降りて捕まえる
          if (tgtCar && tgtCar.speed < 1.5 && d < 12 && c.speed < 3) { c.cop.stopT += dt; if (c.cop.stopT > 0.8) { c.cop.stopT = 0; this.deploy(c); } }
          else c.cop.stopT = 0;
        } else {
          c.cop.pathT -= dt;
          if (c.cop.pathT <= 0 || !c.cop.path) { c.cop.pathT = 1.6 + Math.random() * 0.6; const tp = c.cop.sees || this.level === 0 ? fp : this.lastPos; c.cop.path = findPath(b.pos.x, b.pos.z, tp.x, tp.z, 2500); }
          navDrive(c, c.cop.path, dt, { vmax: this.level >= 3 ? 40 : 32, avoid: GM.traffic.cars });
        }
      } else if (m === 'stop' || m === 'wait') {
        c.input.up = 0; c.input.down = 0.5; c.input.hand = 1; c.input.steer = 0;
        if (m === 'wait' && c.cop.out === 0) this.release(c);
        else if (c.cop.out === 0 && this.level > 0) c.cop.mode = 'chase';
      } else if (this.level === 0) this.release(c);
    }
    // 手配の解除: しばらく見つからなければ
    if (this.heli) { this.updateHeli(dt); }
    if (this.level > 0) {
      if (!this.seenFlag) this.unseenT += dt;
      const need = 28 + this.level * 11; // 見つからずに逃げる時間（★1 で 39 秒、★5 で 83 秒）
      GM.ui.starsBlink(this.unseenT > 1.5);
      if (this.unseenT > need) this.clear();
    }
    this.updateAudio(dt);
  }
}
export { LEVEL_HEAT, urban };
