// 道の地図（A*）・目的地へ走る運転・手配度と警察（パトカー・警官・ヘリ）・サイレン
import * as THREE from 'three';
import { hasField } from './ifield.js';
import { G, ROADS, lineClass, segExists, lineCenter, nodeS, nodePos, segAt, segFrac, roadQuery, lanePoint, heightAt, groundInfo, floorAt, urban, coastDist, waterAt } from './world.js';
import { clamp } from './noise.js';
import { Vehicle } from './vehicle.js';
import { CARS } from './cars.js';
import { Mech } from './mech.js';
import { DomSquad } from './dom.js';
import { finSeg } from './fins.js';
import { beamCut, blastCut } from './misl.js';

const V = THREE.Vector3;
const _a = { x: 0, z: 0 }, _b = { x: 0, z: 0 }, _lp = { x: 0, z: 0, dx: 0, dz: 0 };
const _v = new V();
const _mz = new V(), _dir = new V(), _n = new V(), _h = new V();
const SHELL_V = 95, SHELL_G = 4;
const MECH_TIME = 600; // ジムが引き上げるまでの秒数
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// 線分 a→b と点 p のいちばん近い所までの距離の 2 乗（t も返す）
function segDist2(a, b, p, o) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const L = ux * ux + uy * uy + uz * uz;
  const t = L > 1e-9 ? clamp(((p.x - a.x) * ux + (p.y - a.y) * uy + (p.z - a.z) * uz) / L, 0, 1) : 0;
  o.t = t;
  const x = a.x + ux * t - p.x, y = a.y + uy * t - p.y, z = a.z + uz * t - p.z;
  return x * x + y * y + z * z;
}
const _sd = { t: 0 };

// ---------------------------------------------------------------- 道の地図
export function nodeXZ(cx, cz, out = { x: 0, z: 0 }) {
  return nodePos(cx, cz, out);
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
  const k = segAt(a, i, s);
  const n0 = a === 0 ? [i, k] : [k, i], n1 = a === 0 ? [i, k + 1] : [k + 1, i];
  return { list: [[n0[0], n0[1], s - nodeS(a, i, k)], [n1[0], n1[1], nodeS(a, i, k + 1) - s]], a, i, s, k };
}
const key = (cx, cz) => (cx + 30000) * 60000 + (cz + 30000);

// A*: (x0,z0) → (x1,z1) の道すじ（点の列）
// block: 通りにくい交差点（key の Set。救急車が詰まった所をさける）
export function findPath(x0, z0, x1, z1, maxExp = 4000, block = null) {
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
      const nk = key(nx, nz);
      const g = n.g + G * (cls <= 1 ? 0.72 : cls === 2 ? 1 : 1.3) + (block && block.has(nk) ? G * 4 : 0);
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
    const n0 = chain[0], ns = nodeS(S.a, S.i, S.a === 0 ? n0[1] : n0[0]);
    const dir = ns > S.s ? 1 : -1;
    for (let s = S.s; (ns - s) * dir > 6; s += dir * 12) { lineCenter(S.a, S.i, s, _a); pts.push({ x: _a.x, z: _a.z }); }
  }
  for (let j = 0; j < chain.length; j++) {
    const [cx, cz, a, i] = chain[j];
    if (j > 0) {
      const [px, pz] = chain[j - 1];
      const s0 = nodeS(a, i, a === 0 ? pz : px), s1 = nodeS(a, i, a === 0 ? cz : cx), dir = s1 > s0 ? 1 : -1;
      for (let s = s0 + dir * 12; (s1 - s) * dir > 6; s += dir * 12) { lineCenter(a, i, s, _a); pts.push({ x: _a.x, z: _a.z }); }
    }
    const q = nodeXZ(cx, cz); pts.push({ x: q.x, z: q.z, node: true, key: key(cx, cz) });
  }
  // 最後の交差点 → 目的地
  if (T.a >= 0) {
    const nl = chain[chain.length - 1], ns = nodeS(T.a, T.i, T.a === 0 ? nl[1] : nl[0]);
    const dir = T.s > ns ? 1 : -1;
    for (let s = ns + dir * 12; (T.s - s) * dir > 4; s += dir * 12) { lineCenter(T.a, T.i, s, _a); pts.push({ x: _a.x, z: _a.z }); }
  }
  pts.push({ x: x1, z: z1 });
  return pts;
}

// ---------------------------------------------------------------- 点の列に沿って走る（パトカー・レースの相手）
export function navDrive(car, pts, dt, { vmax = 30, aim = null, brakeAt = 0, avoid = null, strict = false } = {}) {
  const N = car.nav || (car.nav = { i: 0, stuckT: 0, revT: 0, pts: null });
  if (N.pts !== pts) { N.pts = pts; N.i = 0; }
  const b = car.body, pos = b.pos, fwd = b.ax[2], left = b.ax[0], I = car.input;
  // 通り過ぎた点を進める
  while (N.i < pts.length - 1) {
    const p = pts[N.i], dx = p.x - pos.x, dz = p.z - pos.z;
    // strict: 遠くの点はうしろにあっても飛ばさない（向きが逆のときに道すじを全部飛ばさない）
    const d2 = dx * dx + dz * dz;
    if (d2 < 64 || (dx * fwd.x + dz * fwd.z < 2 && (!strict || d2 < 625))) N.i++; else break;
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
// ★3 から上は前（9, 18, 30）の 2 倍あばれないと上がらない（2026-12-20）
const LEVEL_HEAT = [0, 1, 4, 18, 36, 60];
const _fw = new THREE.Vector3();
export class Police {
  constructor(GM) {
    this.GM = GM;
    this.level = 0; this.heat = 0; this.calmT = 0;
    this.cars = [];
    this.unseenT = 0; this.seenFlag = false; this.spawnT = 0;
    this.lastPos = new V();
    this.heli = null;
    this.tankC = null; this.tankT = 0; this.shells = [];
    this.shellGeo = new THREE.CylinderGeometry(0.08, 0.08, 1.1, 6); this.shellGeo.rotateX(Math.PI / 2);
    this.shellMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, toneMapped: false });
    // ジャイアント・バズの弾（360mm のロケット弾。先が丸くとがり、うしろに 4 枚の羽）
    const prof = [[0, -1.5], [0.34, -1.5], [0.4, -1.2], [0.45, -0.9], [0.45, 0.55], [0.38, 1.0], [0.22, 1.35], [0, 1.5]].map(([x, y]) => new THREE.Vector2(x, y));
    const body = new THREE.LatheGeometry(prof, 10), fin = new THREE.BoxGeometry(1.5, 0.5, 0.06).translate(0, -1.2, 0), fin2 = fin.clone().rotateY(Math.PI / 2);
    const parts = [body.toNonIndexed(), fin.toNonIndexed(), fin2.toNonIndexed()], pos = [];
    for (const g of parts) pos.push(...g.attributes.position.array);
    this.rocketGeo = new THREE.BufferGeometry(); this.rocketGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.rocketGeo.computeVertexNormals(); this.rocketGeo.rotateX(Math.PI / 2);
    for (const g of [body, fin, fin2, ...parts]) g.dispose();
    this.rocketMat = new THREE.MeshStandardMaterial({ color: 0x4b5038, roughness: 0.55, metalness: 0.3 });
    this.beamGeo = new THREE.CylinderGeometry(0.28, 0.28, 7, 8); this.beamGeo.rotateX(Math.PI / 2);
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xff7ae0, toneMapped: false });
    this.yelMat = new THREE.MeshBasicMaterial({ color: 0xffd42a, toneMapped: false }); // 黄色のビーム（ビグ・ザム、サイコガンダム）
    // ラフレシアの長い赤いビーム: 先が原点、うしろへ 34m
    this.redGeo = new THREE.CylinderGeometry(0.3, 0.1, 34, 8).translate(0, -17, 0).rotateX(Math.PI / 2);
    this.redMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.5, 0.35), toneMapped: false });
    this.redGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.05, 0.05), toneMapped: false, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
    this.mechs = []; this.mechCall = false; this.mechT = 0; this.mechMode = false; this.mechAge = 0; this.mechNext = 0;
    this.zeon = null; this.zeonT = 0; this.zeonDone = false; // ドム（黒い三連星）: ジム部隊をジムでたおして 1 分後
    this.mOn = [this.mat(0xff2030), this.mat(0x2050ff)];
    this.mOff = [this.mat(0x551010), this.mat(0x101a55)];
    this.barGeo = new THREE.BoxGeometry(0.5, 0.12, 0.24);
    this.baseGeo = new THREE.BoxGeometry(1.16, 0.06, 0.3);
    this.baseMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.5 });
    this.whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.35, metalness: 0.2 });
    this.flashT = 0;
    this.siren = null;
    // ヘリのサーチライト。ライトの数が変わると全部の素材の描画プログラムが作り直されて長く止まるので、最初から 1 つ置いて使い回す
    this.spot = new THREE.SpotLight(0xf0f4ff, 0, 140, 0.16, 0.5, 1.2); GM.scene.add(this.spot, this.spot.target);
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
  // 警察が来ない: チート HEIWA か、オンラインのサーバー設定
  peace() { const GM = this.GM; return !!(GM.cheats && GM.cheats.peace) || !!(GM.net && GM.net.on && GM.net.cfg.police === false); }
  addHeat(n) {
    if (this.peace()) return;
    this.heat += n; this.calmT = 0;
    let L = 0; for (let k = 1; k < LEVEL_HEAT.length; k++) if (this.heat >= LEVEL_HEAT[k]) L = k;
    if (L > this.level) this.setLevel(L);
    this.unseenT = 0;
  }
  setLevel(L) {
    if (L > 0 && this.peace()) return;
    const GM = this.GM;
    const was = this.level;
    this.level = clamp(L, 0, 5);
    this.heat = Math.max(this.heat, LEVEL_HEAT[this.level]);
    if (this.level > was) { GM.ui.stars(this.level, true); this.unseenT = 0; this.lastPos.copy(GM.focusPos()); if (was === 0) GM.toast('警察に追われている！ 見られないように逃げきろう', 3); }
    if (this.level === 0 && was > 0) this.clear();
  }
  clear(msg = '手配が解除された') {
    this.mechMode = this.mechCall = false;
    this.zeonT = 0; this.zeonDone = false;
    if (this.zeon) this.zeon.leave();
    const GM = this.GM;
    this.level = 0; this.heat = 0; this.unseenT = 0; GM.P.shotCop = false;
    GM.ui.stars(0);
    if (msg) GM.toast(msg, 2.5);
    // パトカーは帰る
    for (const c of [...this.cars]) {
      if (c.tank) continue;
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
  // 道から離れた所（砂浜・山・水の上）: まわりを輪に広げて、いちばん近い道を探す
  farRoad(fp, rMin = 60) {
    for (let r = rMin; r <= 760; r += 40) {
      const n = Math.max(10, Math.round(r / 22)), a0 = Math.random() * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const a = a0 + k / n * Math.PI * 2, x = fp.x + Math.cos(a) * r, z = fp.z + Math.sin(a) * r;
        const rq = roadQuery(x, z, 40);
        if (rq) return { rq, x, z };
      }
    }
    return null;
  }
  trySpawnChaser() {
    const GM = this.GM, fp = GM.focusPos(), cam = GM.camera;
    cam.getWorldDirection(_v);
    let far = null;
    for (let tries = 0; tries < 14; tries++) {
      // 近くに道がない（砂浜など）ときは、いちばん近い道から出す
      if (tries >= 10 && !far) { far = this.farRoad(fp, 60) || {}; }
      const ang = Math.random() * Math.PI * 2, r = (tries < 5 ? 95 : 140) + Math.random() * 80;
      let x = fp.x + Math.cos(ang) * r, z = fp.z + Math.sin(ang) * r;
      if (tries >= 10) { if (!far.rq) break; x = far.x + (Math.random() - 0.5) * 30; z = far.z + (Math.random() - 0.5) * 30; }
      const rq = roadQuery(x, z, tries >= 10 ? 45 : 25);
      if (!rq) continue;
      const fr = segFrac(rq.a, rq.i, rq.s);
      if (tries < 10 && (fr < 0.2 || fr > 0.8)) continue;
      // プレイヤーへ向かう向き
      const tdx = fp.x - x, tdz = fp.z - z;
      const dir = rq.tx * tdx + rq.tz * tdz >= 0 ? 1 : -1;
      lanePoint(rq.a, rq.i, rq.s, dir, 0, _lp);
      const dd = Math.hypot(_lp.x - cam.position.x, _lp.z - cam.position.z);
      if (tries < 10 && dd < 200 && ((_lp.x - cam.position.x) * _v.x + (_lp.z - cam.position.z) * _v.z) / dd > 0.3) continue;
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
  detach(c) {
    const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1);
    if (c.cop) { c.cop.mode = 'stolen'; if (c.cop.bar) this.setBar(c, false); }
    if (c === this.tankC) { this.tankC = null; this.tankT = 40; }
  }
  // 戦車を奪った: ★5 にして、しばらくするとジムが来る
  stoleTank() {
    if (this.level < 5) this.setLevel(5);
    this.heat = Math.max(this.heat, LEVEL_HEAT[5]);
    if (!this.mechMode && this.mechT < 9) this.mechT = 9;
  }
  // 戦車を倒した（隠し要素）: 少したつとジムが来る。ジムが引き上げた・全滅したあとの休みの間は来ない
  tankDown() { if (!this.mechMode && !this.zeon && this.mechT <= 10) { this.mechCall = true; this.mechT = 5; } }
  spawnMech() {
    const GM = this.GM, fp = GM.focusPos(), cam = GM.camera;
    cam.getWorldDirection(_v);
    const base = Math.atan2(_v.z, _v.x);
    for (let tries = 0; tries < 20; tries++) {
      // なるべく画面の前に降りてくる
      const ang = base + (Math.random() - 0.5) * (tries < 10 ? 1.4 : 6), r = 100 + Math.random() * 50;
      const x = fp.x + Math.cos(ang) * r, z = fp.z + Math.sin(ang) * r;
      const rq = roadQuery(x, z, 30);
      if (!rq) continue;
      lanePoint(rq.a, rq.i, rq.s, 1, 0, _lp);
      this.addMech(_lp.x, _lp.z);
      return;
    }
    // 道がない所（砂浜・山など）: 近くの水でない地面に降りる
    for (let tries = 0; tries < 40; tries++) {
      const ang = base + (Math.random() - 0.5) * (tries < 20 ? 1.6 : 6), r = (tries < 30 ? 80 : 40) + Math.random() * 60;
      const x = fp.x + Math.cos(ang) * r, z = fp.z + Math.sin(ang) * r;
      if (coastDist(x, z) < 4 || waterAt(x, z)) continue;
      this.addMech(x, z);
      return;
    }
    this.addMech(fp.x + Math.cos(base) * 60, fp.z + Math.sin(base) * 60);
  }
  addMech(x, z) {
    const GM = this.GM;
    if (this.waveHp) { const m = new Mech(GM, x, z); m.wave = true; m.hp = m.maxHp = this.waveHp; this.mechs.push(m); this.waveL.push(m); return; } // 仕事（heavyjobs.js）の敵
    this.mechSpawned = (this.mechSpawned || 0) + 1;
    {
      this.mechs.push(new Mech(GM, x, z));
      const n = this.mechs.filter((m) => !m.isDom && !m.dead && !m.leave && !m.pilot && !m.empty).length;
      if (n === 1) GM.ui.big('ジム出撃', '警察がモビルスーツを出してきた！', '', 3.5);
      else GM.ui.big('ジム増援', `${n} 機目が来た！`, '', 2.5);
      return;
    }
  }
  // 10 分逃げきった: ジムは飛び去り、★4 に下がる（ここからはふつうに逃げきれる）
  mechRetreat() {
    const GM = this.GM;
    this.mechMode = false;
    for (const m of this.mechs) if (!m.isDom && !m.dead && !m.pilot && !m.empty) m.leave = true;
    this.level = 4; this.heat = LEVEL_HEAT[4]; this.unseenT = 0;
    this.mechT = 180; // 戦車に乗ったままでも、しばらくは来ない
    GM.ui.stars(4);
    GM.ui.big('ジム撤退', '10 分逃げきった！ 手配が ★4 に下がった', '', 3.5);
  }
  // ジオン軍（黒い三連星のドム 3 機）を呼ぶ: カメラの前の方、270〜330m 先の道から縦一列で来る
  callZeon() {
    const GM = this.GM, P = GM.P;
    this.zeonT = 0;
    if (this.zeon || P.dead) return false;
    if (this.level < 5) this.setLevel(5);
    this.heat = Math.max(this.heat, LEVEL_HEAT[5]); this.unseenT = 0;
    const fp = GM.focusPos();
    GM.camera.getWorldDirection(_v);
    const base = Math.atan2(_v.z, _v.x);
    let sx = null, sz = 0;
    for (let tries = 0; tries < 30 && sx === null; tries++) {
      const ang = base + (Math.random() - 0.5) * (tries < 15 ? 1.2 : 6), r = 270 + Math.random() * 60;
      const rq = roadQuery(fp.x + Math.cos(ang) * r, fp.z + Math.sin(ang) * r, 30);
      if (!rq) continue;
      lanePoint(rq.a, rq.i, rq.s, 1, 0, _lp); sx = _lp.x; sz = _lp.z;
    }
    if (sx === null) { sx = fp.x + Math.cos(base) * 280; sz = fp.z + Math.sin(base) * 280; }
    let ux = sx - fp.x, uz = sz - fp.z; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
    const yaw = Math.atan2(-ux, -uz);
    this.zeon = new DomSquad(GM, this, [0, 1, 2].map((k) => ({ x: sx + ux * 26 * k, z: sz + uz * 26 * k, yaw })));
    // ドムが来たら警察のジムは引き上げる（ドムがいる間はジムは来ない）
    if (this.mechMode) { this.mechMode = false; this.mechT = Math.max(this.mechT, 120); }
    GM.ui.big('警察がジオン軍を呼んだ！', '黒い三連星のドムが 3 機 来る！', 'zeon', 4.5);
    return true;
  }
  // ジムを奪った（隠し要素）: ★5 にして、しばらくすると警察のジムが増援に来る
  stoleMech() {
    if (this.level < 5) this.setLevel(5);
    this.heat = Math.max(this.heat, LEVEL_HEAT[5]); this.unseenT = 0;
    if (!this.mechMode && !this.zeon) { this.mechMode = true; this.mechAge = 0; this.mechNext = 20; this.mechSpawned = 0; }
  }
  // ジムの追撃を始める（ここからは 10 分逃げきるか、死ぬか捕まるまで★が下がらない）
  startMechs() {
    if (this.mechMode || this.zeon) return false; // ドムがいる間はジムは来ない
    this.mechMode = true; this.mechAge = 0; this.mechNext = 0; this.mechSpawned = 0;
    if (this.level < 5) this.setLevel(5);
    this.spawnMech();
    return true;
  }
  updateMechs(dt) {
    if (this.mechMode) {
      // 35 秒ごとに 1 機ずつ増えて、1 回の追跡で合計 3 機まで（たおしても次は来ない）。10 分逃げきると引き上げて★4 に下がる
      this.mechAge += dt; this.mechNext -= dt;
      if (this.mechAge >= MECH_TIME) { this.mechRetreat(); return; }
      const want = Math.min(3, 1 + Math.floor(this.mechAge / 35));
      let alive = 0; for (const m of this.mechs) if (!m.isDom && !m.wave && !m.dead && !m.leave && !m.pilot && !m.empty) alive++;
      const spawned = this.mechSpawned || 0;
      if (alive < want && this.mechNext <= 0 && spawned < 3 && !this.zeon) { this.mechNext = 6; this.spawnMech(); }
      else if (spawned >= 3 && alive === 0) {
        // 3 機ともたおした（奪った）: ジムの追撃はおしまい。★5 のままだが、ふつうに逃げきれる
        this.mechMode = false; this.mechT = 180;
        this.GM.ui.big('ジム部隊 全滅', 'もうジムは来ない。見つからずに逃げきろう', '', 3.5);
        // ジムに乗ってたおした: 1 分後に警察がジオン軍を呼ぶ（隠し要素）
        if (this.GM.P.mech && !this.GM.P.mech.dead && !this.zeon && !this.zeonDone) this.zeonT = 60;
      }
    }
    for (const m of [...this.mechs]) {
      if (!m.isDom && !m.wave && !this.mechMode && !m.dead && !m.pilot && !m.empty) m.leave = true;
      // 乗り捨てたジムは遠く（700m）で片づける
      if (m.empty && !m.pilot) { const fp = this.GM.focusPos(); if (Math.hypot(m.pos.x - fp.x, m.pos.z - fp.z) > 700) m.gone = true; }
      if (!m.isDom && m.dead && !m.counted) { m.counted = true; this.mechNext = Math.max(this.mechNext, 15); }
      // ジムどうしは重ならない
      for (const o of this.mechs) {
        if (o === m || o.dead || m.dead || Math.abs(o.pos.y - m.pos.y) > 25) continue;
        const dx = m.pos.x - o.pos.x, dz = m.pos.z - o.pos.z, dd = dx * dx + dz * dz;
        if (dd < 144 && dd > 1e-4) { const k = (12 - Math.sqrt(dd)) * 0.5 * Math.min(1, dt * 4) / Math.sqrt(dd); m.pos.x += dx * k; m.pos.z += dz * k; }
      }
      if (m.rise) m.rise(dt); else m.update(dt); // rise: 裏武器屋の地下から昇ってくる途中（msshop.js）
      if (m.gone) { m.dispose(); this.mechs.splice(this.mechs.indexOf(m), 1); }
    }
  }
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
    const { grp, rotor, tr } = this.buildHeliModel();
    const fp = GM.focusPos();
    const ang = Math.random() * Math.PI * 2;
    const pos = new V(fp.x + Math.cos(ang) * 260, heightAt(fp.x, fp.z) + 70, fp.z + Math.sin(ang) * 260);
    grp.position.copy(pos);
    GM.scene.add(grp);
    this.heli = { grp, rotor, tr, pos, vel: new V(), yaw: 0, hp: 650, fireT: 3, down: false, leave: false, t: 0, seeT: 0 };
  }
  // 警察のヘリの形（オンラインの影にも使う）
  buildHeliModel() {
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
    return { grp, rotor, tr };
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
      const gh = heightAt(H.pos.x, H.pos.z), q = H.pos, hb = GM.segHit(q.x - H.vel.x * dt, q.y - H.vel.y * dt, q.z - H.vel.z * dt, q.x, q.y - 1, q.z) < 0.999;
      if (hb) GM.wreck.raze(q.clone(), 7, {}); // 建物に墜落
      if (hb || H.pos.y < gh + 1) { GM.effects.explode(H.pos, _v.set(0, 0, 0)); GM.audio.explosion(H.pos); GM.blast(H.pos, 14, false); if (GM.net && GM.net.on) GM.net.sync.blastOut(H.pos, 14, 'heli'); this.killHeli(); return; }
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
    const sp = this.spot; sp.intensity = GM.night > 0.3 && !H.down ? 2600 * GM.night : 0;
    if (sp.intensity > 0) { H.grp.updateMatrixWorld(); H.grp.localToWorld(sp.position.set(0, -1.2, 1.4)); sp.target.position.set(fp.x, fp.y, fp.z); }
  }
  // ------------------------------------------------------------ 戦車
  spawnTank() {
    const GM = this.GM, fp = GM.focusPos(), cam = GM.camera;
    cam.getWorldDirection(_v);
    let far = null;
    for (let tries = 0; tries < 20; tries++) {
      if (tries >= 16 && !far) far = this.farRoad(fp, 120) || {};
      const ang = Math.random() * Math.PI * 2, r = 140 + Math.random() * 90;
      let x = fp.x + Math.cos(ang) * r, z = fp.z + Math.sin(ang) * r;
      if (tries >= 16) { if (!far.rq) break; x = far.x + (Math.random() - 0.5) * 30; z = far.z + (Math.random() - 0.5) * 30; }
      const rq = roadQuery(x, z, tries >= 16 ? 45 : 25);
      if (!rq) continue;
      const fr = segFrac(rq.a, rq.i, rq.s);
      if (tries < 16 && (fr < 0.25 || fr > 0.75)) continue;
      const dir = rq.tx * (fp.x - x) + rq.tz * (fp.z - z) >= 0 ? 1 : -1;
      lanePoint(rq.a, rq.i, rq.s, dir, 0, _lp);
      const dd = Math.hypot(_lp.x - cam.position.x, _lp.z - cam.position.z);
      if (tries < 16 && dd < 260 && ((_lp.x - cam.position.x) * _v.x + (_lp.z - cam.position.z) * _v.z) / dd > 0.3) continue;
      let clear = true;
      for (const o of GM.allCars()) if ((o.body.pos.x - _lp.x) ** 2 + (o.body.pos.z - _lp.z) ** 2 < 18 * 18) { clear = false; break; }
      if (!clear) continue;
      const c = new Vehicle('tank', CARS.tank, { color: 0x4d5636, scene: GM.scene });
      if (GM.seen) GM.seen('tank'); // 図鑑
      c.spawn(_lp.x, heightAt(_lp.x, _lp.z), _lp.z, Math.atan2(_lp.dx, _lp.dz), 6);
      GM.world.add(c.body);
      c.assist.steer = false;
      c.cop = { mode: 'tank', on: false, out: 0, crew: 0, seeT: 0, path: null, pathT: 0 };
      c.tank = { fireT: 3.5, seeT: 0, sees: false, path: null, pathT: 0, recoil: 0, deadT: 0, paid: false };
      this.cars.push(c); this.tankC = c;
      GM.toast('戦車が出てきた！ 砲撃に気をつけろ', 3.5);
      return c;
    }
    return null;
  }
  updateTank(c, dt, d) {
    const GM = this.GM, P = GM.P, b = c.body, T = c.tank, M = c.model, fp = GM.focusPos();
    const ang = c.wheels[0].angle; for (const w of M.roadSpin) w.rotation.x = ang;
    T.recoil = Math.max(0, T.recoil - dt * 1.4);
    M.barrel.position.z = -0.6 * T.recoil * T.recoil;
    if (c.exploded) {
      T.deadT += dt;
      if (!T.paid) { T.paid = true; if (c.lastHitBy) { GM.reward(3000, '戦車を倒した'); this.addHeat(10); this.tankDown(); } }
      if (this.tankC === c) { this.tankC = null; this.tankT = 35; }
      if (d > 300 || (T.deadT > 60 && d > 120)) this.removeCar(c);
      return;
    }
    const leave = this.level < 5;
    if (d > (this.level > 0 ? 900 : 450) || (leave && d > 230)) { this.removeCar(c); if (this.tankC === c) this.tankC = null; return; }
    c.lights = GM.night > 0.45;
    T.seeT -= dt;
    if (T.seeT <= 0) { T.seeT = 0.3; T.sees = !leave && d < 190 && GM.lineClear(b.pos.x, b.pos.y + 1.6, b.pos.z, fp.x, fp.y + 1.2, fp.z); }
    if (T.sees) this.spotted();
    // 走る（近くで見えていたら止まって撃つ）
    T.pathT -= dt;
    if (leave) {
      if (T.pathT <= 0 || !T.path) { T.pathT = 3; T.path = findPath(b.pos.x, b.pos.z, b.pos.x * 2 - fp.x, b.pos.z * 2 - fp.z, 2500); }
    } else if (T.pathT <= 0 || !T.path) {
      T.pathT = 2 + Math.random() * 0.8; const tp = T.sees ? fp : this.lastPos;
      T.path = findPath(b.pos.x, b.pos.z, tp.x, tp.z, 2500);
    }
    if (!leave && T.sees && d < 38) { c.input.up = 0; c.input.down = 0.5; c.input.hand = 1; c.input.steer = 0; }
    else if (T.path && T.path.length) { c.input.hand = 0; navDrive(c, T.path, dt, { vmax: !leave && T.sees && d < 70 ? 7 : 15 }); }
    else { c.input.up = 0; c.input.down = 0.5; c.input.steer = 0; }
    this.crush(c, dt, false);
    // 砲塔をまわす（動くものは少し先をねらう）
    const hullYaw = Math.atan2(b.ax[2].x, b.ax[2].z);
    const tv = P.car ? P.car.body.v : P.vel;
    const tof = d / SHELL_V;
    const tx = fp.x + tv.x * tof, tz = fp.z + tv.z * tof, ty = fp.y + 0.9;
    const want = leave ? 0 : Math.atan2(tx - b.pos.x, tz - b.pos.z) - hullYaw;
    const e = wrapA(want - M.turret.rotation.y), st = 0.8 * dt;
    M.turret.rotation.y = wrapA(M.turret.rotation.y + clamp(e, -st, st));
    const hd = Math.max(1, Math.hypot(tx - b.pos.x, tz - b.pos.z));
    const pit = leave ? 0 : Math.atan2(ty - (b.pos.y + 1.3), hd) + 0.5 * SHELL_G * tof * tof / hd;
    M.gun.rotation.x += (-clamp(pit, -0.14, 0.32) - M.gun.rotation.x) * (1 - Math.exp(-3 * dt));
    // 撃つ
    T.fireT -= dt;
    if (!leave && T.sees && T.fireT <= 0 && Math.abs(e) < 0.05 && d > 10 && !P.dead && !this.GM.playerDown()) {
      T.fireT = 4.2 + Math.random() * 2.3;
      this.fireTank(c, false);
    }
  }
  // ふれた車をつぶす
  crush(c, dt, byPlayer) {
    const GM = this.GM, b = c.body;
    if (c.speed <= 1.5) return;
    for (const o of GM.allCars()) {
      if (o === c || o.exploded || o.spec.tank) continue;
      const rx = o.body.pos.x - b.pos.x, rz = o.body.pos.z - b.pos.z;
      if (rx * rx + rz * rz > 64 || Math.abs(o.body.pos.y - b.pos.y) > 2.5) continue;
      const lx = Math.abs(rx * b.ax[0].x + rz * b.ax[0].z), lz = Math.abs(rx * b.ax[2].x + rz * b.ax[2].z);
      if (lx < 1.7 + o.spec.geo.W * 0.5 + 0.3 && lz < 3.5 + o.spec.geo.L * 0.3) GM.hurtCar(o, dt * (150 + c.speed * 40), byPlayer);
    }
  }
  fireTank(c, byPlayer) {
    const GM = this.GM, M = c.model, b = c.body;
    M.group.updateMatrixWorld(true);
    const mz = M.barrel.localToWorld(_mz.set(0, 0, M.muzzleZ));
    const dir = M.barrel.getWorldDirection(_dir);
    this.addShell(mz, dir.clone().multiplyScalar(SHELL_V), { from: c, byPlayer, g: SHELL_G, r: 8.5, dmg: 750, snd: 'cannon' });
    GM.audio.cannon(mz);
    const fx = GM.effects;
    for (let k = 0; k < 14; k++) fx.glow.emit(mz.x, mz.y, mz.z, dir.x * (6 + Math.random() * 10) + (Math.random() - 0.5) * 3, dir.y * 8 + (Math.random() - 0.5) * 3, dir.z * (6 + Math.random() * 10) + (Math.random() - 0.5) * 3, 0.08 + Math.random() * 0.1, 1.6, 0.4, 6, 3, 1, 1, 2, 0);
    for (let k = 0; k < 22; k++) fx.smoke.emit(mz.x, mz.y, mz.z, dir.x * (3 + Math.random() * 8) + (Math.random() - 0.5) * 3, dir.y * 4 + Math.random() * 1.5, dir.z * (3 + Math.random() * 8) + (Math.random() - 0.5) * 3, 1.6 + Math.random() * 1.6, 1, 4.5, 0.42, 0.4, 0.38, 0.55, 0.85, 0.2);
    b.v.addScaledVector(dir, -0.35);
    c.tank.recoil = 1;
    if (byPlayer && GM.camShake) GM.camShake(0.35);
  }
  // プレイヤーが乗っている戦車: 砲塔はカメラの向き、クリックで砲撃
  playerTank(c, dt, fire) {
    const GM = this.GM, b = c.body, T = c.tank, M = c.model;
    const ang = c.wheels[0].angle; for (const w of M.roadSpin) w.rotation.x = ang;
    T.recoil = Math.max(0, T.recoil - dt * 1.4);
    M.barrel.position.z = -0.6 * T.recoil * T.recoil;
    if (c.exploded) return;
    _dir.copy(GM.aimRay.d); // 前からの視点でも、ねらうのは戦車の前の方
    const hullYaw = Math.atan2(b.ax[2].x, b.ax[2].z);
    const e = wrapA(Math.atan2(_dir.x, _dir.z) - hullYaw - M.turret.rotation.y), st = 1.3 * dt;
    M.turret.rotation.y = wrapA(M.turret.rotation.y + clamp(e, -st, st));
    const pit = clamp(Math.asin(clamp(_dir.y, -1, 1)) + 0.2, -0.14, 0.32);
    M.gun.rotation.x += (-pit - M.gun.rotation.x) * (1 - Math.exp(-6 * dt));
    this.crush(c, dt, true);
    T.fireT -= dt;
    if (fire && T.fireT <= 0) { T.fireT = 1.6; this.fireTank(c, true); }
  }
  addShell(pos, vel, o) {
    if (o.meteor && !this.meteorGeo) { this.meteorGeo = new THREE.IcosahedronGeometry(1.6, 1); this.meteorMat = new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.95, emissive: 0xff5a10, emissiveIntensity: 1.2, flatShading: true }); }
    const mesh = o.meteor ? new THREE.Mesh(this.meteorGeo, this.meteorMat) : new THREE.Mesh(o.red ? this.redGeo : o.beam ? this.beamGeo : o.rocket ? this.rocketGeo : this.shellGeo, o.red ? this.redMat : o.yel ? this.yelMat : o.beam ? this.beamMat : o.rocket ? this.rocketMat : this.shellMat);
    mesh.position.copy(pos); mesh.lookAt(pos.x + vel.x, pos.y + vel.y, pos.z + vel.z);
    if (o.red) { const g = new THREE.Mesh(this.redGeo, this.redGlow); g.scale.set(2.8, 2.8, 1); mesh.add(g); mesh.scale.z = 0.02; } // 飛んだ分だけのびる
    if (o.scale) mesh.scale.setScalar(o.scale); // 人が撃つロケット（モビルスーツ用の弾を小さく）
    this.GM.scene.add(mesh);
    const s = { pos: pos.clone(), vel, t: 0, mesh, ...o };
    this.shells.push(s);
    // オンライン: 撃った人の画面だけで当たりを決め、ほかの人には見た目だけの弾（ghost）を飛ばす
    if (!o.ghost && this.GM.net && this.GM.net.on) this.GM.net.sync.shellOut(s);
    return s;
  }
  // ファンネル・ミサイル: 散らばって出たあと、1 発ずつ別の向きから回りこんで追う。相手が倒れたら次の相手を探し、建物は上へよける
  funnel(s, dt) {
    const GM = this.GM, F = s.fun, tg = s.home && (s.home.body ? s.home.body.pos : s.home.pos);
    if (s.home && (!tg || s.home.exploded || s.home.dead || s.home.gone || s.home.down)) s.home = null;
    if (!s.home && s.t > 0.4 && (F.scan = (F.scan || 0) - dt) <= 0) { F.scan = 0.25; s.home = (F.seek && F.seek(s)) || null; }
    const sp = Math.min(170, 60 + s.t * 60), w = _fw;
    if (s.t < 0.45) w.copy(s.vel); // 散らばる
    else {
      if (s.home && tg) { // 遠いうちは横へふくらみ、近づくほどまっすぐ
        const v = s.home.vel || (s.home.body && s.home.body.v) || (s.home.netProxy && s.home.netProxy.vel);
        w.set(tg.x, tg.y + (s.home.isRaf ? 20 : s.home.isMs && s.home.S.mid ? s.home.S.mid : s.home.isMech || s.home.isDom ? 8 : s.home.up || 0.6), tg.z); const l = w.distanceTo(s.pos), k = Math.max(0, Math.min(l - 25, 60)) * 0.55; if (v) w.addScaledVector(v, Math.min(1, l / sp));
        w.x += F.o.x * k; w.y += Math.abs(F.o.y) * k; w.z += F.o.z * k;
      } else w.copy(F.at).addScaledVector(F.o, 25); // 相手がいない: 照準の先へ
      w.sub(s.pos); const l = w.length() || 1; if (!s.home && l < 30) F.at.addScaledVector(F.d, 60); w.multiplyScalar(1 / l);
      if ((F.pr = (F.pr || 0) - dt) <= 0) { F.pr = 0.06; const q = Math.min(l - 6, 45); F.up = q > 8 && GM.segHit(s.pos.x, s.pos.y, s.pos.z, s.pos.x + w.x * q, s.pos.y + w.y * q, s.pos.z + w.z * q) < 0.999; }
      if (F.up) { w.x *= 0.25; w.z *= 0.25; w.y = 1; w.normalize(); }
    }
    s.vel.normalize().lerp(w.normalize(), Math.min(1, (s.home ? 7 + Math.max(0, s.t - 2) * 3 : 4) * dt)); if (s.vel.lengthSq() < 0.01) s.vel.copy(w); s.vel.setLength(sp);
    if (Math.random() < 0.7) GM.effects.glow.emit(s.pos.x, s.pos.y, s.pos.z, 0, 0, 0, 0.5, 0.8, 0.15, 5, 2.6, 1, 0.8, 1, 0); // 光の尾
  }
  redTrail(s, n) { s.mesh.scale.z = Math.min(1, s.vel.length() * s.t / 34 + 0.02); this.GM.effects.glow.emit(n.x, n.y, n.z, 0, 0, 0, 0.1, 1.5, 0.4, 6, 0.4, 0.3, 0.9, 1, 0); }
  // 隕石（チート）の炎と煙の尾
  meteorTrail(s, n, dt) {
    const fx = this.GM.effects;
    s.mesh.rotation.x += dt * 3; s.mesh.rotation.y += dt * 2;
    for (let k = 0; k < 3; k++) fx.glow.emit(n.x + (Math.random() - 0.5) * 2, n.y + (Math.random() - 0.5) * 2, n.z + (Math.random() - 0.5) * 2, -s.vel.x * 0.08, -s.vel.y * 0.08, -s.vel.z * 0.08, 0.45, 3, 0.6, 3, 1.2, 0.3, 0.9, 1, 0);
    fx.smoke.emit(n.x, n.y, n.z, -s.vel.x * 0.03, 1, -s.vel.z * 0.03, 3, 2.5, 7, 0.25, 0.22, 0.2, 0.6, 0.5, 0.4);
  }
  // オンライン: 見た目だけの弾を、持ち主の画面で当たったときに消す
  dropGhost(key) {
    const i = this.shells.findIndex((s) => s.ghost && s.key === key);
    if (i >= 0) { this.GM.scene.remove(this.shells[i].mesh); this.shells.splice(i, 1); }
  }
  updateShells(dt) {
    const GM = this.GM, P = GM.P, fx = GM.effects, net = GM.net && GM.net.on ? GM.net : null;
    // オンライン: ほかの人の画面のジム・ドム（影）にも当てる（傷は爆発の知らせで持ち主がつける）
    const mechs = net ? this.mechs.concat(net.sync.mechList()) : this.mechs;
    const cars = net ? GM.allCars().concat(net.cars()) : GM.allCars();
    const rafs = mechs.filter((m) => hasField(m) && m.ready && !m.dead && !m.gone);
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i]; if (!s) continue; if (s.cut) { GM.scene.remove(s.mesh); this.shells.splice(i, 1); continue; } s.t += dt; // cut: 撃ち落とされたミサイル（misl.js）
      s.vel.y -= (s.g || 0) * dt;
      // 追いかけるミサイル（ノヴァ・インフィニティ）: 目標へ向きを寄せる（速さはそのまま）
      if (s.home) {
        // 最大稼働中の F91: 残像の 1 つを本体と思いこみ、そこへ飛んでいって破裂する（もう本体は追わない）
        const H = s.home, dc = H.decoy ? H.decoy(i + s.t * 9) : H.id && net ? net.sync.decoyOf(H.id, i + s.t * 9) : null;
        if (dc) { s.fake = dc.clone(); s.fake.y += 7; s.fakeD = Infinity; s.home = null; }
      }
      if (s.fake) {
        const D = _v.subVectors(s.fake, s.pos), l = D.length() || 1, sp = s.vel.length();
        if (l < Math.max(3, sp * dt * 1.2) || (l < 30 && l > s.fakeD + 1)) { // 残像の所で破裂
          GM.scene.remove(s.mesh); this.shells.splice(i, 1);
          if (!s.ghost) GM.boom(s.pos.clone(), s.r || 7, !!s.byPlayer, s.pow || 1, { shell: s }); continue;
        }
        s.fakeD = l; s.vel.lerp(D.multiplyScalar(sp / l), Math.min(1, 9 * dt)).setLength(sp);
      }
      if (s.fun) this.funnel(s, dt); // Ξ のファンネル・ミサイル
      else if (s.home) {
        const tg = s.home.body ? s.home.body.pos : s.home.pos;
        if (!tg || s.home.exploded || s.home.dead || s.home.gone || s.home.down || (s.home.st && (s.home.st.dead || s.home.st.car || GM.time - s.home.seen > 3))) s.home = null; // プレイヤー（オンライン）: 倒れた・乗った・いなくなった
        else {
          const sp = s.vel.length(), dx = tg.x - s.pos.x, dy = tg.y + 1 - s.pos.y, dz = tg.z - s.pos.z, dl = Math.hypot(dx, dy, dz) || 1;
          const k = Math.min(1, (s.turn || 4) * dt);
          s.vel.x += (dx / dl * sp - s.vel.x) * k; s.vel.y += (dy / dl * sp - s.vel.y) * k; s.vel.z += (dz / dl * sp - s.vel.z) * k;
          s.vel.setLength(sp);
        }
      }
      const a = s.pos, n = _n.copy(a).addScaledVector(s.vel, dt);
      let hit = null, hitMech = false, hitCar = null;
      const f = GM.chunks.segmentHit(a.x, a.y, a.z, n.x, n.y, n.z, 0.4, true);
      if (f < 0.999) hit = _h.lerpVectors(a, n, Math.max(0, f - 0.02));
      if (!hit) {
        // 地下（地下鉄の駅・トンネル）では地下の床で当たる。トンネルの外へ出たら（土の中）地上の高さになるので、そこで当たる
        let gh = groundInfo(n.x, n.z, false).h;
        if (a.y < gh - 1.2) gh = floorAt(n.x, n.z, a.y);
        if (n.y < gh + 0.05) hit = _h.set(n.x, Math.max(n.y, gh + 0.2), n.z);
      }
      if (s.beam && !s.inF) s.inF = rafs.filter((m) => m.inField(s.pos)); // 撃った場所が I フィールドの内側だった機体（最初の 1 回だけ調べる）
      // ラフレシア（人が乗っているとき）: まわりに入ったミサイル・砲弾は触手がすべて落とす。ビームは I フィールドで散る（内側から撃たれたものは素通し）
      if (rafs.length) {
        let done = false;
        for (const m of rafs) {
          if (m === s.from || (m === P.mech && s.byPlayer && !s.ghost)) continue;
          if (!s.beam) {
            if (!m.isRaf) continue; // 弾を落とすのはラフレシアの触手だけ
            if (s.ghost && m.netProxy) continue; // ほかの人どうしのことは、その人たちの画面で決める
            if (m.inside(a, hit || n, _v)) { m.block(s, _v.clone()); done = true; break; }
          } else if (!s.inF.includes(m)) {
            const e = hit || n, steps = Math.max(1, Math.ceil(a.distanceTo(e) / 1.5));
            for (let k = 0; k <= steps && !done; k++) if (m.near(_v.lerpVectors(a, e, k / steps), 3)) { m.field(_v.clone(), s.vel); GM.scene.remove(s.mesh); this.shells.splice(i, 1); done = true; }
            if (done) break;
          }
        }
        if (done) continue;
      }
      if (s.beam && !s.ghost) beamCut(GM, s.from, a, hit || n, dt, s.cutR || 2.2); // Ξ のミサイルを落として貫通する
      // 見た目だけの弾: 建物・地面で消えるだけ（爆発は持ち主の知らせで起きる）
      if (s.ghost) {
        if (hit || s.t > (s.fun ? 9 : s.home ? 6 : 3.2)) { GM.scene.remove(s.mesh); this.shells.splice(i, 1); continue; }
        a.copy(n); s.mesh.position.copy(n); s.mesh.lookAt(n.x + s.vel.x, n.y + s.vel.y, n.z + s.vel.z);
        if (s.red) this.redTrail(s, n);
        else if (s.beam) fx.glow.emit(n.x, n.y, n.z, 0, 0, 0, 0.1, 1.2, 0.3, s.yel ? 5 : 4.5, s.yel ? 3.4 : 1.2, s.yel ? 0.5 : 3.6, 0.9, 1, 0);
        else if (s.meteor) this.meteorTrail(s, n, dt);
        else fx.glow.emit(n.x, n.y, n.z, 0, 0, 0, 0.12, 0.5, 0.1, 5, 2.4, 0.8, 0.8, 1, 0);
        continue;
      }
      if (!hit) for (const c of cars) {
        if (c === s.from || c.exploded) continue;
        const d2 = segDist2(a, n, c.body.pos, _sd);
        if (c.air) { // 飛行機: 胴体・翼の形で、弾の通り道を 1m きざみに調べる
          if (d2 > ((c.cullR || 5) + 6) ** 2) continue;
          const steps = Math.max(1, Math.ceil(a.distanceTo(n)));
          for (let k = 0; k <= steps && !hit; k++) if (GM.hullDist(c.body, _v.lerpVectors(a, n, k / steps)) < 1.6) hit = _h.copy(_v);
          if (!hit && c.type !== 'liner' && d2 < 4.5 * 4.5) hit = _h.lerpVectors(a, n, _sd.t);
        } else if (d2 < (c.spec.tank ? 2.6 : 1.9) ** 2) hit = _h.lerpVectors(a, n, _sd.t);
        else if (c.hitR && d2 < (c.hitR + 0.5) ** 2) { const st = Math.max(1, Math.ceil(a.distanceTo(n) / 0.5)); for (let k = 0; k <= st && !hit; k++) if (GM.hullDist(c.body, _v.lerpVectors(a, n, k / st)) < 0.3) hit = _h.copy(_v); } // 当たり判定のある自由パーツ
        if (hit) { hitCar = c; break; }
      }
      // 人が撃つロケット: 歩いている人に当たる
      if (!hit && s.peds) for (const p of GM.peds.list) {
        if (p.state === 'dead') continue;
        if (segDist2(a, n, _v.set(p.pos.x, p.pos.y + 1, p.pos.z), _sd) < 0.6 * 0.6) { hit = _h.lerpVectors(a, n, _sd.t); break; }
      }
      if (!hit && !s.byPlayer && !P.car && !P.mech && !P.dead && segDist2(a, n, _v.set(P.pos.x, P.pos.y + 1, P.pos.z), _sd) < 1.1 * 1.1) hit = _h.lerpVectors(a, n, _sd.t);
      // ほかの人（歩いている）にも当たる
      if (!hit && net) for (const r of net.remotes.values()) {
        const st = r.st; if (!st || st.car || st.pass || st.mech || GM.time - r.seen > 3) continue;
        if (segDist2(a, n, _v.set(r.pos.x, r.pos.y + 1, r.pos.z), _sd) < 1.1 * 1.1) { hit = _h.lerpVectors(a, n, _sd.t); break; }
      }
      // ジムの弾は味方のジムに当たらない（警察のジムどうし。人が乗った機体どうしは当たる）
      const fromMech = !!(s.from && s.from.isMech);
      const canHit = (m) => m !== s.from && (!fromMech || s.from.isRaf || !!m.pilot || !!s.from.pilot);
      // ν のファンネル: 当たった 1 基だけが壊れる
      let hitFin = null;
      if (!hit) { const q = finSeg(GM, s.from || (s.byPlayer ? P.mech : null), a, n, s.rocket ? 0.8 : 0.4); if (q) { hitFin = q.obj; hit = _h.lerpVectors(a, n, q.t / (a.distanceTo(n) || 1)); } }
      // ジムは弾の通り道（1.2m きざみ）で調べる（速い弾・重いときにすり抜けない）
      if (!hit) {
        const steps = Math.max(1, Math.ceil(a.distanceTo(n) / 1.2));
        outer: for (let k = 1; k <= steps; k++) {
          _v.lerpVectors(a, n, k / steps);
          for (const m of mechs) if (canHit(m) && m.near(_v, s.rocket ? 0.8 : 0.4)) { hit = _h.copy(_v); hitMech = m; break outer; }
        }
      }
      // 警察のヘリ: 自分（プレイヤー）が撃った弾だけ当たる（ロケランで撃ち落とせる）
      const H = this.heli;
      let hitHeli = false;
      if (!hit && s.byPlayer && H && !H.down && segDist2(a, n, H.pos, _sd) < 9 * 9) {
        // 機体の形（胴体＋尾＋ローターの円）で、弾の通り道を 0.5m きざみに調べる（ヘリの向きの座標で）
        const steps = Math.max(1, Math.ceil(a.distanceTo(n) / 0.5)), cy = Math.cos(H.yaw), sy = Math.sin(H.yaw);
        for (let k = 1; k <= steps; k++) {
          _v.lerpVectors(a, n, k / steps);
          const dx = _v.x - H.pos.x, dy = _v.y - H.pos.y, dz = _v.z - H.pos.z;
          const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;
          const inBody = Math.abs(lx) < 1.7 && dy > -1.7 && dy < 1.9 && lz > -7 && lz < 2.7;
          const inRotor = Math.abs(dy - 1.55) < 0.7 && lx * lx + lz * lz < 5.4 * 5.4;
          if (inBody || inRotor) { hit = _h.copy(_v); hitHeli = true; break; }
        }
      }
      // オンライン: ほかの人の画面の警察のヘリ（影）にも当たる（傷は持ち主へ知らせる）
      let hitPH = null;
      if (!hit && s.byPlayer && net && net.world) for (const x of net.world.ph.values()) {
        if (x.down || segDist2(a, n, x.pos, _sd) > 3.4 * 3.4) continue;
        hit = _h.lerpVectors(a, n, _sd.t); hitPH = x; break;
      }
      if (hitPH) net.world.hurt({ obj: hitPH, sub: 'heli' }, s.hand ? s.dmg : 900, _v.set(0, 0, 0));
      if (hit || s.t > (s.life || 2.8)) {
        if (hit && s.byPlayer && H && !H.down) {
          const dh = hit.distanceTo(H.pos), rr = (s.r || 8.5) * 0.6 + 3;
          if (hitHeli || dh < rr) this.hurtHeli(hitHeli ? Math.max(s.dmg || 700, s.hand ? 0 : 900) : (s.dmg || 700) * 0.5 * (1 - dh / rr), true);
        }
        if (hit) {
          if (s.beam) blastCut(GM, s.from, hit, s.r || 8.5);
          GM.boom(hit.clone(), s.r || 8.5, !!s.byPlayer, s.pow || 1, { shell: s, mech: hitMech, car: hitCar });
          if (hitFin) hitFin.hurt(s.dmg || 700, !!s.byPlayer, hit);
          else for (const m of mechs) if (!m.netProxy && canHit(m) && !(s.beam && hasField(m) && !s.inF.includes(m)) && (m === hitMech || m.near(hit, 2))) m.hurt(s.dmg || 700, !!s.byPlayer, hit);
        }
        GM.scene.remove(s.mesh); this.shells.splice(i, 1);
        continue;
      }
      a.copy(n); s.mesh.position.copy(n); s.mesh.lookAt(n.x + s.vel.x, n.y + s.vel.y, n.z + s.vel.z);
      if (s.red) this.redTrail(s, n);
      else if (s.beam) fx.glow.emit(n.x, n.y, n.z, 0, 0, 0, 0.1, 1.2, 0.3, s.yel ? 5 : 4.5, s.yel ? 3.4 : 1.2, s.yel ? 0.5 : 3.6, 0.9, 1, 0);
      else if (s.meteor) this.meteorTrail(s, n, dt);
      else if (s.rocket) {
        // うしろの噴射と煙の尾
        const vl = (s.vel.length() || 1) / (s.scale || 1), bx = n.x - s.vel.x / vl * 1.6, by = n.y - s.vel.y / vl * 1.6, bz = n.z - s.vel.z / vl * 1.6;
        fx.glow.emit(bx, by, bz, -s.vel.x * 0.05, -s.vel.y * 0.05, -s.vel.z * 0.05, 0.08, 1.4, 0.3, 6, 3, 1, 1, 1.2, 0);
        for (let k = 0; k < 2; k++) { const r = Math.random(); fx.smoke.emit(bx - s.vel.x * dt * r, by - s.vel.y * dt * r, bz - s.vel.z * dt * r, (Math.random() - 0.5) * 1.5, Math.random() * 0.8, (Math.random() - 0.5) * 1.5, 1.2 + Math.random() * 0.8, 1.1, 4, 0.75, 0.73, 0.7, 0.45, 0.9, 0.1); }
      } else fx.glow.emit(n.x, n.y, n.z, 0, 0, 0, 0.12, 0.5, 0.1, 5, 2.4, 0.8, 0.8, 1, 0);
    }
  }
  killHeli() { const H = this.heli; this.spot.intensity = 0; this.GM.scene.remove(H.grp); H.grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); this.heli = null; }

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
    // たまった罪（いまの星より上の分）は、8 秒なにもしなければ少しずつ減る（次の星までの分が 40 秒ほどで消える）
    this.calmT += dt;
    const floor = LEVEL_HEAT[this.level];
    if (this.calmT > 8 && this.heat > floor) {
      const gap = (LEVEL_HEAT[this.level + 1] ?? floor + 30) - floor;
      this.heat = Math.max(floor, this.heat - Math.max(0.25, gap / 40) * dt);
    }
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
      // ヘリは★4 だけ（★5 は戦車とジムにまかせて帰る）
      if (this.level === 4 && !this.heli) this.makeHeli();
      else if (this.level >= 5 && this.heli && !this.heli.down) this.heli.leave = true;
      // ★5 は戦車
      this.tankT -= dt;
      if (this.level >= 5 && !this.tankC && this.tankT <= 0 && !(P.car && P.car.spec.tank)) { this.tankT = 4; this.spawnTank(); }
      // 隠し要素: 戦車に乗っているか、戦車を倒すとジムが来る
      this.mechT -= dt;
      if ((this.mechCall || (P.car && P.car.spec.tank && !P.car.exploded)) && !this.mechMode && !this.zeon && this.mechT <= 0) { this.mechCall = false; this.mechT = 60; this.startMechs(); }
    }
    // 見つかっているか
    this.seenFlag = false;
    for (const c of [...this.cars]) {
      const b = c.body;
      const d = b.pos.distanceTo(fp);
      if (c.tank) { this.updateTank(c, dt, d); continue; }
      if (c.exploded || b.ax[1].y < 0.3) {
        c.cop.deadT = (c.cop.deadT || 0) + dt;
        if (c.exploded || c.cop.deadT > 4) { const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1); this.setBar(c, false); GM.traffic.adopt(c); }
        continue;
      }
      c.cop.seeT -= dt;
      if (c.cop.seeT <= 0) { c.cop.seeT = 0.35 + Math.random() * 0.15; c.cop.sees = d < 110 && GM.lineClear(b.pos.x, b.pos.y + 1.2, b.pos.z, fp.x, fp.y + 1.2, fp.z); }
      if (c.cop.sees && this.level > 0) this.spotted();
      if (d > (this.level > 0 && c.cop.mode === 'chase' ? 900 : 420)) { this.removeCar(c); continue; }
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
    if (this.zeonT > 0) { this.zeonT -= dt; if (this.zeonT <= 0) this.callZeon(); }
    if (this.zeon) { this.zeon.update(dt); if (this.zeon.over) { this.zeon = null; this.zeonDone = true; } }
    if (this.mechs.length || this.mechMode) this.updateMechs(dt);
    if (this.shells.length) this.updateShells(dt);
    if (this.level > 0) {
      if (!this.seenFlag) this.unseenT += dt;
      const need = 28 + this.level * 11; // 見つからずに逃げる時間（★1 で 39 秒、★5 で 83 秒）
      // ジムが出ているあいだは逃げきれない（死ぬか捕まるまで）
      const pinned = this.mechMode || !!(this.zeon && !this.zeon.leaving);
      GM.ui.starsBlink(this.unseenT > 1.5 && !pinned);
      if (this.unseenT > need && !pinned) this.clear();
    }
    this.updateAudio(dt);
  }
}
export { LEVEL_HEAT, urban };
