// 交通（NPC の車）: 道路網に沿った経路、純追従ステアリング、信号・前方車両に合わせた速度制御、衝突後の挙動
import * as THREE from 'three';
import {
  G, ROADS, lineClass, segExists, nodeS, nodePos, segAt, segFrac, nodeClear, nodeSignalized, nodeCrossing, signalState, lanePoint, roadQuery, urban, heightAt, groundAt, cellInfo,
} from './world.js';
import { clamp } from './noise.js';
import { HWY, hwyAt, hwyLane, hwyPick, hwySurf, hwyNear, RAMP_O, RAMP_W } from './hwy.js';
import { Vehicle } from './vehicle.js';
import { CARS, CAR_COLORS, SPORT_COLORS, TRAFFIC_MIX } from './cars.js';

const _lp = { x: 0, z: 0, dx: 0, dz: 0 };
const _np = { x: 0, z: 0 };
const GRID_C = 60, _near = [], _nearN = []; // まわりの車をさがすマス目の大きさ（m）
const _e = new THREE.Euler();

function pickType(u) {
  let tot = 0;
  const mix = TRAFFIC_MIX.map(([t, w]) => { let ww = w; if (t === 'taxi') ww *= u > 0.55 ? 1.5 : 0.1; if (t === 'pickup' || t === 'truck') ww *= u < 0.4 ? 2 : 1; tot += ww; return [t, ww]; });
  let r = Math.random() * tot;
  for (const [t, w] of mix) { r -= w; if (r <= 0) return t; }
  return 'sedan';
}

export class Traffic {
  constructor({ scene, world, M, audio }) {
    this.scene = scene; this.world = world; this.M = M; this.audio = audio;
    this.cars = [];
    this.density = 1;
    this.spawnCool = 0;
    this.time = 0;
    this.nodeRes = new Map(); // 信号のない交差点の「先に入る権利」
  }

  targetCount(u) { return Math.round(this.density * (this.densK ?? 1) * (this.srvK ?? 1) * 3 * (14 + 36 * clamp((u - 0.15) / 0.75, 0, 1))); }

  speedLimit(cls, x, z) {
    const u = urban(x, z);
    const f = u < 0.3 ? 1.18 : u < 0.5 ? 0.95 : 0.72;
    return ROADS[cls].speed * f;
  }

  // ---------------------------------------------------------------- 経路
  newPath(ai, a, i, s, dir, lane) {
    ai.path = []; ai.pi = 0;
    ai.edge = { a, i, k: segAt(a, i, s), dir, lane };
    ai.cursor = s;
    this.extend(ai);
  }
  pushPoint(ai, x, z, v, extra) {
    const p = { x, z, v, sig: null, node: null };
    if (extra) Object.assign(p, extra);
    const P = ai.path, n = P.length;
    // カーブの手前で減速（横 G 0.42 まで）
    if (n >= 2) {
      const A = P[n - 2], B = P[n - 1];
      const ax = B.x - A.x, az = B.z - A.z, bx = x - B.x, bz = z - B.z;
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la > 0.3 && lb > 0.3) {
        const cr = Math.abs(ax * bz - az * bx) / (la * lb), dt = (ax * bx + az * bz) / (la * lb);
        const ang = Math.atan2(cr, dt);
        if (ang > 0.01) { const R = (la + lb) / 2 / ang; const vc = Math.sqrt(4.1 * R); if (vc < B.v) B.v = vc; }
      }
    }
    P.push(p);
  }
  // ---- 高速道路。h: { P 線, f 点の番号, dir, lane, ramp 出口の坂 }
  hwyPath(ai, P, f, dir, lane) { ai.path = []; ai.pi = 0; ai.edge = null; ai.hw = { P, f, dir, lane, ramp: null }; this.extendHwy(ai); }
  extendHwy(ai) {
    const h = ai.hw, P = h.P, v = 25 * ai.drv, p = {};
    const put = (q, sp) => this.pushPoint(ai, q.x, q.z, sp);
    // 曲がり角をなめらかに（A から B へ、角は 2 つの向きの交点）
    const turn = (A, B, sp) => { const c = A.dx * B.dz - A.dz * B.dx, t = Math.abs(c) < 0.05 ? 0 : ((B.x - A.x) * B.dz - (B.z - A.z) * B.dx) / c, C = { x: A.x + A.dx * t, z: A.z + A.dz * t }; for (let k = 1; k <= 6; k++) { const q = k / 7, u = 1 - q; this.pushPoint(ai, u * u * A.x + 2 * u * q * C.x + q * q * B.x, u * u * A.z + 2 * u * q * C.z + q * q * B.z, sp); } put(B, sp + 2); };
    const ground = (A) => { // 一般道へ右に曲がって出る
      const x = A.x + A.dx * 6, z = A.z + A.dz * 6, rq = roadQuery(x, z, 12); if (!rq) { ai.state = 'wreck'; return; }
      const dir = -A.dz * rq.tx + A.dx * rq.tz > 0 ? 1 : -1, cls = lineClass(rq.i), ln = ROADS[cls].lanes - 1; ai.hw = null;
      lanePoint(rq.a, rq.i, rq.s + dir * 9, dir, ln, _lp); turn(A, { x: _lp.x, z: _lp.z, dx: _lp.dx, dz: _lp.dz }, 6);
      ai.edge = { a: rq.a, i: rq.i, k: segAt(rq.a, rq.i, rq.s + dir * 9), dir, lane: ln }; ai.cursor = rq.s + dir * 9;
    };
    for (let k = 0; k < 12; k++) {
      if (h.ramp) { // 出口の坂
        const r = h.ramp; let u = (h.f - r.bot) * r.dir; if (P.closed) u = ((u % P.n) + P.n + 20) % P.n - 20;
        if (u <= r.fl + 0.75) { const q = ai.path[ai.path.length - 1]; hwyAt(P, r.bot, p); return ground({ x: q.x, z: q.z, dx: p.tx * h.dir, dz: p.tz * h.dir }); }
        const w = clamp((r.len - u) / 5, 0, 1), o = r.sd * ((0.6 + 3.5 * 1.5) * (1 - w) + (RAMP_O + RAMP_W / 2) * w); hwyAt(P, h.f, p); this.pushPoint(ai, p.x - p.tz * o, p.z + p.tx * o, Math.min(v, 7 + u * 0.8)); h.f += h.dir * Math.min(1, Math.max(0.3, u - r.fl - 0.7)); continue;
      }
      hwyLane(P, h.f, h.dir, h.lane, p); put(p, v);
      const f0 = h.f; h.f += h.dir; if (P.closed) h.f = ((h.f % P.n) + P.n) % P.n;
      const passed = (g) => { let d = (g - f0) * h.dir; if (P.closed) d = ((d % P.n) + P.n) % P.n; return d >= 0 && d < 1; };
      if (P.closed && h.lane === 1) for (const Q of HWY) if (Q.j >= 0 && Q.sd === h.dir && passed(((Q.j - h.dir * 2 + P.n) % P.n)) && Math.random() < 0.3) { // 放射線へ
        const A = { x: p.x, z: p.z, dx: p.dx, dz: p.dz }, B = hwyLane(Q, 2, 1, 1, {}); turn(A, B, 9); h.P = Q; h.f = 3; h.dir = 1; return;
      }
      if (h.lane === 1) for (const r of P.ramps) if (r.sd === h.dir && r.dir === -h.dir && passed(r.top) && Math.random() < 0.3) { h.ramp = r; h.f = r.top; break; }
      if (!P.closed && h.dir < 0 && h.f < 2) { // 環状線へ合流（右へ）
        const A = { x: p.x, z: p.z, dx: p.dx, dz: p.dz }, N = HWY[0], d = P.sd, f = ((P.j + d * 2) % N.n + N.n) % N.n; turn(A, hwyLane(N, f, d, 1, {}), 9); h.P = N; h.dir = d; h.lane = 1; h.f = ((f + d) % N.n + N.n) % N.n; return;
      }
      if (!P.closed && h.dir > 0 && h.f > P.n - 1.7) return ground({ x: p.x, z: p.z, dx: p.dx, dz: p.dz });
      if (Math.random() < 0.012 && !P.ramps.some((r) => Math.abs(r.top - h.f) < 40)) h.lane = 1 - h.lane;
    }
  }
  // 現在の辺の残りを追加し、交差点で次の辺を選ぶ
  extend(ai) {
    if (ai.hw) return this.extendHwy(ai);
    const e = ai.edge;
    const cls = lineClass(e.i);
    const nodeK = e.dir > 0 ? e.k + 1 : e.k, sEnd = nodeS(e.a, e.i, nodeK);
    const cross = e.a === 0 ? nodeCrossing(e.i, nodeK) : nodeCrossing(nodeK, e.i);
    const clr = nodeClear(e.a, e.i, nodeK);
    const lim = this.speedLimit(cls, e.a === 0 ? e.i * G : sEnd, e.a === 0 ? sEnd : e.i * G) * ai.drv;
    const stopS = sEnd - e.dir * (cross ? clr + (urban(e.a === 0 ? e.i * G : sEnd, e.a === 0 ? sEnd : e.i * G) > 0.36 ? 4.6 : 1.0) : 0);
    // 辺に沿った点
    let s = ai.cursor;
    const step = 6;
    while ((stopS - s) * e.dir > 0.5) {
      s += e.dir * Math.min(step, Math.abs(stopS - s));
      lanePoint(e.a, e.i, s, e.dir, e.lane, _lp);
      this.pushPoint(ai, _lp.x, _lp.z, lim);
    }
    const nx = e.a === 0 ? e.i : nodeK, nz = e.a === 0 ? nodeK : e.i;
    const last = ai.path[ai.path.length - 1];
    if (last && cross) {
      last.node = { cx: nx, cz: nz, sig: nodeSignalized(nx, nz), axis: e.a };
    }
    // 次の辺
    const opts = [];
    const dx = e.a === 0 ? 0 : e.dir, dz = e.a === 0 ? e.dir : 0;
    const consider = (a, i, k, dir, kind) => { if (segExists(a, i, k)) opts.push({ a, i, k, dir, kind }); };
    consider(e.a, e.i, e.k + e.dir, e.dir, 'S');
    if (cross) {
      // 交差する線
      const ci = nodeK, along = e.i; // 交差線の番号、その線上での node の位置 = e.i
      const ca = 1 - e.a;
      for (const d2 of [1, -1]) {
        const k2 = d2 > 0 ? along : along - 1;
        const ndx = ca === 0 ? 0 : d2, ndz = ca === 0 ? d2 : 0;
        const crs = dx * ndz - dz * ndx;
        consider(ca, ci, k2, d2, crs > 0 ? 'R' : 'L');
      }
    }
    let next;
    if (!opts.length) next = { a: e.a, i: e.i, k: e.k, dir: -e.dir, kind: 'U' };
    else {
      const w = opts.map((o) => (o.kind === 'S' ? 0.55 : 0.225));
      let r = Math.random() * w.reduce((p, c) => p + c, 0);
      next = opts[opts.length - 1];
      for (let k = 0; k < opts.length; k++) { r -= w[k]; if (r <= 0) { next = opts[k]; break; } }
    }
    if (last && last.node) last.node.turn = next.kind;
    const ncls = lineClass(next.i), nl = ROADS[ncls].lanes;
    let lane = next.kind === 'R' ? nl - 1 : next.kind === 'L' ? 0 : Math.min(e.lane, nl - 1);
    if (next.kind === 'S' && nl > 1 && Math.random() < 0.15) lane = 1 - Math.min(lane, 1);
    const nextK = next.dir > 0 ? next.k : next.k + 1, nextS = nodeS(next.a, next.i, nextK); // 次の辺の出発 node の位置（next の線上）
    const nclr = cross || next.kind === 'U' ? nodeClear(next.a, next.i, nextK) : 0;
    const startS = nextS + next.dir * (nclr + (cross && next.kind !== 'S' ? 1.5 : 0));
    lanePoint(next.a, next.i, startS, next.dir, lane, _lp);
    const B = { x: _lp.x, z: _lp.z };
    if (last && (next.kind === 'L' || next.kind === 'R' || next.kind === 'U')) {
      const A = last;
      let C;
      if (next.kind === 'U') C = { x: (A.x + B.x) / 2 + (e.a === 0 ? 0 : e.dir * 8), z: (A.z + B.z) / 2 + (e.a === 0 ? e.dir * 8 : 0) };
      else C = e.a === 0 ? { x: A.x, z: B.z } : { x: B.x, z: A.z };
      const tv = next.kind === 'R' ? 6.5 : next.kind === 'L' ? 8.5 : 4;
      for (let k = 1; k <= 6; k++) {
        const t = k / 7, u = 1 - t;
        this.pushPoint(ai, u * u * A.x + 2 * u * t * C.x + t * t * B.x, u * u * A.z + 2 * u * t * C.z + t * t * B.z, tv);
      }
      if (A.v > tv) A.v = Math.max(tv, A.v * 0.6);
    }
    this.pushPoint(ai, B.x, B.z, this.speedLimit(ncls, B.x, B.z) * ai.drv);
    ai.edge = { a: next.a, i: next.i, k: next.k, dir: next.dir, lane };
    ai.cursor = startS;
  }

  // ---------------------------------------------------------------- 出現・消滅
  // at: 出す場所の中心（オンラインのホストが、ほかの人のまわりに出すとき）。なければ自分のまわり
  trySpawn(player, camera, at = null) {
    const pp = player.body.pos, o = at || pp;
    if (this.spawnHwy(player, camera, o)) return null;
    for (let tries = 0; tries < 10; tries++) {
      const ang = Math.random() * Math.PI * 2, r = 65 + Math.random() * 200;
      const x = o.x + Math.cos(ang) * r, z = o.z + Math.sin(ang) * r;
      const rq = roadQuery(x, z, 25);
      if (!rq) continue;
      const { a, i } = rq;
      const s = rq.s;
      const fr = segFrac(a, i, s);
      if (fr < 0.2 || fr > 0.8) continue;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const cls = lineClass(i);
      const lane = Math.floor(Math.random() * ROADS[cls].lanes);
      lanePoint(a, i, s, dir, lane, _lp);
      const px = _lp.x, pz = _lp.z;
      // 画面内の近くには出さない（オンラインのほかの人のまわりにも）
      if (this.avoid && this.avoid(px, pz, 90)) continue;
      const dxp = px - camera.position.x, dzp = pz - camera.position.z, dd = Math.hypot(dxp, dzp);
      const cf = camera.getWorldDirection(new THREE.Vector3());
      if (dd < 200 && (dxp * cf.x + dzp * cf.z) / dd > 0.25) continue;
      let clear = true;
      for (const c of this.cars) { const b = c.body.pos; if ((b.x - px) ** 2 + (b.z - pz) ** 2 < 18 * 18) { clear = false; break; } }
      if ((pp.x - px) ** 2 + (pp.z - pz) ** 2 < 32 * 32) clear = false;
      if (!clear) continue;
      const type = pickType(urban(px, pz));
      const spec = CARS[type];
      const color = type === 'taxi' ? 0xf2c21b : spec.geo.sporty ? SPORT_COLORS[Math.floor(Math.random() * SPORT_COLORS.length)] : type === 'truck' ? 0xe9e9e6 : CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)];
      // 消した車の見た目があれば使い回す（作り直しと GPU への送り直しを省く。参加者が走ると次々に出し消しするので効く）
      const pl = this.pool && this.pool.get(type);
      const car = new Vehicle(type, spec, { color, scene: this.scene, plateTex: this.M.plateTex, model: pl && pl.length ? pl.pop() : null });
      const yaw = Math.atan2(_lp.dx, _lp.dz);
      const ai = { drv: 0.88 + Math.random() * 0.22, state: 'drive', stunT: 0, stuckT: 0, waitT: 0, honkT: 0, path: [], pi: 0 };
      car.ai = ai;
      car.assist.steer = false;
      this.newPath(ai, a, i, s, dir, lane);
      const v0 = Math.min(ai.path[0]?.v ?? 10, 14) * 0.8;
      car.spawn(px, heightAt(px, pz), pz, yaw, v0);
      this.world.add(car.body);
      this.cars.push(car);
      if (this.onSpawn) this.onSpawn(car);
      return car;
    }
    return null;
  }
  // 高速道路の上に 1 台出す。自分が高速にいるときは多め
  spawnHwy(player, camera, o) {
    const on = o.y !== undefined && hwySurf(o.x, o.z, o.y + 0.5); if (Math.random() > (on ? 0.6 : 0.3)) return false;
    let have = 0; for (const c of this.cars) if (c.ai && c.ai.hw && (c.body.pos.x - o.x) ** 2 + (c.body.pos.z - o.z) ** 2 < 330 * 330) have++;
    const k = hwyPick(o.x, o.z, 90, 320); if (!k || have >= Math.min(on ? 26 : 12, k.n * (on ? 0.6 : 0.3)) * this.density * (this.srvK ?? 1)) return false;
    const { P, f } = k; if (!P.closed && (f < 8 || f > P.n - 25)) return false;
    const dir = Math.random() < 0.5 ? 1 : -1, lane = Math.random() < 0.55 ? 1 : 0, q = hwyLane(P, f, dir, lane), pp = player.body.pos;
    if (this.avoid && this.avoid(q.x, q.z, 90)) return false;
    const dx = q.x - camera.position.x, dz = q.z - camera.position.z, dd = Math.hypot(dx, dz), cf = camera.getWorldDirection(new THREE.Vector3());
    if (dd < 230 && (dx * cf.x + dz * cf.z) / dd > 0.25) return false;
    for (const c of this.cars) { const b = c.body.pos; if ((b.x - q.x) ** 2 + (b.z - q.z) ** 2 < 26 * 26) return false; }
    if ((pp.x - q.x) ** 2 + (pp.z - q.z) ** 2 < 40 * 40) return false;
    const ai = { drv: 0.86 + Math.random() * 0.26, state: 'drive', stunT: 0, stuckT: 0, waitT: 0, honkT: 0, path: [], pi: 0 };
    this.hwyPath(ai, P, f, dir, lane);
    const car = this.makeCar(q.x, q.z); car.ai = ai; car.assist.steer = false;
    car.spawn(q.x, q.y, q.z, Math.atan2(q.dx, q.dz), 20 * ai.drv);
    this.world.add(car.body); this.cars.push(car); if (this.onSpawn) this.onSpawn(car);
    return true;
  }
  makeCar(px, pz) {
    const type = pickType(urban(px, pz)), spec = CARS[type];
    const color = type === 'taxi' ? 0xf2c21b : spec.geo.sporty ? SPORT_COLORS[Math.floor(Math.random() * SPORT_COLORS.length)] : type === 'truck' ? 0xe9e9e6 : CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)];
    const pl = this.pool && this.pool.get(type);
    return new Vehicle(type, spec, { color, scene: this.scene, plateTex: this.M.plateTex, model: pl && pl.length ? pl.pop() : null });
  }
  ghostify(car) {
    const b = car.body;
    car.ghost = true; car.gv = Math.max(0, car.vf || 0); car.gyaw = Math.atan2(b.ax[2].x, b.ax[2].z);
    b.sleeping = true; b.sleepT = 0; b.w.set(0, 0, 0);
  }
  unghost(car) {
    const b = car.body;
    car.ghost = false;
    if (b.sleeping) {
      b.wake();
      b.v.copy(b.ax[2]).multiplyScalar(car.gv || 0); b.w.set(0, 0, 0);
      for (const w of car.wheels) { w.omega = (car.gv || 0) / w.R; w.comp = w.rest * 0.5; }
    }
  }
  // ゴースト: 目標速度 vt で道すじ（ai.path）の上をすべらせる
  ghostMove(car, vt, dt) {
    const ai = car.ai, b = car.body, P = ai.path;
    const gv = car.gv;
    car.gv = gv < vt ? Math.min(vt, gv + 2.4 * dt) : Math.max(vt, gv - 6 * dt);
    if (car.gv < 0) car.gv = 0;
    car.brake = vt < gv - 0.3 || vt < 0.3 ? 1 : 0;
    let s = car.gv * dt, x = b.pos.x, z = b.pos.z, k = ai.pi;
    const x0 = x, z0 = z;
    while (s > 1e-4 && k < P.length) {
      const dx = P[k].x - x, dz = P[k].z - z, l = Math.hypot(dx, dz);
      if (l <= s) { x = P[k].x; z = P[k].z; s -= l; k++; } else { x += dx / l * s; z += dz / l * s; s = 0; }
    }
    ai.pi = Math.min(k, P.length - 1);
    const mx = x - x0, mz = z - z0;
    if (mx * mx + mz * mz > 1e-6) {
      const ty = Math.atan2(mx, mz);
      let d = ty - car.gyaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      car.gyaw += d * Math.min(1, 9 * dt);
    }
    const fx = Math.sin(car.gyaw), fz = Math.cos(car.gyaw), hl = car.spec.geo.wb / 2;
    // 高速道路の上・下: いまの高さに近い床
    const near = hwyNear(x, z, 3), y0 = b.pos.y + 0.6, gh = (a, c) => (near ? groundAt(a, c, y0, false).h : heightAt(a, c));
    const hf = gh(x + fx * hl, z + fz * hl), hb = gh(x - fx * hl, z - fz * hl);
    const pitch = Math.atan2(hf - hb, hl * 2);
    _e.set(-pitch, car.gyaw, 0, 'YXZ');
    b.q.setFromEuler(_e);
    b.pos.set(x, (hf + hb) / 2 + car.cgH + 0.02, z);
    b.updateDerived();
    b.v.copy(b.ax[2]).multiplyScalar(car.gv);
    car.speed = car.gv; car.vf = car.gv;
    for (const w of car.wheels) { w.omega = car.gv / w.R; w.angle += w.omega * dt; w.steer = 0; w.contact = true; w.comp = w.rest * 0.5; }
  }
  remove(car) {
    this.world.remove(car.body);
    // へこみ・傷のない車の見た目は取っておく（車種ごとに 6 台まで）
    const pool = this.pool || (this.pool = new Map());
    let pl = pool.get(car.type); if (!pl) pool.set(car.type, pl = []);
    if (pl.length < 6 && car.release()) pl.push(car.model);
    else car.dispose();
    const i = this.cars.indexOf(car); if (i >= 0) this.cars.splice(i, 1);
  }
  clear() { while (this.cars.length) this.remove(this.cars[0]); }
  // プレイヤーが乗り込むときに交通から外す
  detach(car) { const i = this.cars.indexOf(car); if (i >= 0) this.cars.splice(i, 1); car.ai = null; car.assist.steer = true; }
  // 乗り捨てた車を交通の管理下（駐車）へ
  adopt(car) { car.ai = { state: 'parked', path: [], pi: 0, stunT: 0, drv: 1 }; car.input.up = 0; car.input.down = 0; car.input.steer = 0; car.input.hand = 1; car.assist.steer = false; if (!this.cars.includes(car)) this.cars.push(car); }
  // 道の上にいる車を、ふつうに走る車として交通に戻す（パトカーの帰り道など）
  adoptDriving(car) {
    const b = car.body, f = b.ax[2];
    const rq = roadQuery(b.pos.x, b.pos.z, 6);
    car.ai = { drv: 0.9 + Math.random() * 0.15, state: 'drive', stunT: 0, stuckT: 0, waitT: 0, honkT: 0, path: [], pi: 0 };
    car.assist.steer = false; car.input.hand = 0;
    if (!rq || b.ax[1].y < 0.6) car.ai.state = 'parked';
    else { const dir = rq.tx * f.x + rq.tz * f.z >= 0 ? 1 : -1; this.newPath(car.ai, rq.a, rq.i, rq.s + dir * 3, dir, ROADS[lineClass(rq.i)].lanes - 1); }
    if (!this.cars.includes(car)) this.cars.push(car);
  }

  // ---------------------------------------------------------------- 毎フレーム
  // centers: オンラインのホストのとき、ほかの人の位置（{x, z}）。ホスト（サーバー）がみんなのまわりの車を出して動かす。
  // srvGuest: オンラインの参加者。車はホストが出すので自分では出さない（自分の車・乗り捨てた車だけ持つ）
  update(dt, player, camera, simTime, night, extra = [], centers = null) {
    this.time = simTime;
    const pp = player.body.pos;
    const C = centers && centers.length ? centers : null;
    const dAll = (x, z) => { let m = Math.hypot(x - pp.x, z - pp.z); if (C) for (const c of C) { const d = Math.hypot(x - c.x, z - c.z); if (d < m) m = d; } return m; };
    // ほかの人（オンラインのホストが動かしている所）からの距離だけ。物理で動かすのは近く（60〜75m）だけにして軽くする
    const dRem = (x, z) => { let m = 1e9; if (C) for (const c of C) { const d = Math.hypot(x - c.x, z - c.z); if (d < m) m = d; } return m; };
    for (const c of [...this.cars]) {
      const d = dAll(c.body.pos.x, c.body.pos.z);
      // 遠くの車は物理を止めて道に沿って動かす（ぶつかられたら・近づいたら元に戻す）。
      // 自分からは 70〜85m、ほかの人からは 45〜55m（物理で動かす車 1 台ごとにタイヤ・車体の地面の問い合わせが毎秒 120 回 × 9 回あって重い。
      // 道に沿って動かす車との見た目の差は、この距離ではほぼ見えない。ほかの人の画面では影なので、物理はぶつかりそうな近くだけでよい）
      const ok = !c.keep && c.ai && c.ai.state === 'drive' && !c.exploded && c.health > 300 && c.body.ax[1].y > 0.9;
      const dMe = Math.hypot(c.body.pos.x - pp.x, c.body.pos.z - pp.z), dr = C ? dRem(c.body.pos.x, c.body.pos.z) : 1e9;
      const ga = this.srvArea || 1; // サーバー設定の「参加者のまわりを動かす広さ」
      if (c.ghost) { if (dMe < 70 || dr < 45 * ga || !ok || !c.body.sleeping) this.unghost(c); }
      else if (ok && dMe > 85 && dr > 55 * ga) this.ghostify(c);
      if (c.keep) continue;
      if (d > 360 || (c.ai.state === 'wreck' && d > 160) || (c.ai.state === 'parked' && d > 260)) this.remove(c);
    }
    this.spawnCool -= dt;
    if (!this.srvGuest) {
      // 中心（自分・ほかの人）ごとに、まわり 265m の台数が目標より少ないところへ出す
      let total = 0, best = null, need = 0;
      const one = (x, z, w) => {
        total += w;
        let have = 0; for (const c of this.cars) if ((c.body.pos.x - x) ** 2 + (c.body.pos.z - z) ** 2 < 265 * 265) have++;
        if (w - have > need) { need = w - have; best = { x, z }; }
      };
      one(pp.x, pp.z, this.targetCount(urban(pp.x, pp.z)) - (this.netCount || 0)); // オンライン: ほかの人の画面から来ている車の分だけ減らす
      if (C) for (const c of C) one(c.x, c.z, this.targetCount(urban(c.x, c.z)));
      if (best && this.spawnCool <= 0) { this.trySpawn(player, camera, best.x === pp.x && best.z === pp.z ? null : best); this.spawnCool = 0.025; }
      else if (this.cars.length > total + 4) {
        // 多すぎる分は、だれからも遠い順に
        let far = null, fd = 0;
        for (const c of this.cars) { const d = dAll(c.body.pos.x, c.body.pos.z); if (!c.keep && d > fd && d > 180) { fd = d; far = c; } }
        if (far) this.remove(far);
      }
    }
    const all = [player, ...extra, ...this.cars];
    // まわりの車は 60m のマス目からさがす（全部の車どうしを調べると、台数の 2 乗で重くなる）
    const grid = this.grid || (this.grid = new Map());
    for (const l of grid.values()) l.length = 0;
    for (const o of all) {
      const k = Math.floor(o.body.pos.x / GRID_C) * 100003 + Math.floor(o.body.pos.z / GRID_C);
      let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(o);
    }
    if (grid.size > 4000) for (const [k, l] of grid) if (!l.length) grid.delete(k);
    // 自分から 180m より遠いゴースト（物理で動かしていない車）は 3 フレームに 1 回、たまった時間でまとめて動かす
    const fn = (this.frameN = (this.frameN || 0) + 1);
    let idx = 0;
    for (const c of this.cars) {
      c.lights = night && !c.exploded;
      idx++;
      if (c.ghost && (c.body.pos.x - pp.x) ** 2 + (c.body.pos.z - pp.z) ** 2 > 180 * 180) {
        c.gdt = (c.gdt || 0) + dt;
        if ((fn + idx) % 3 !== 0 && c.gdt < 0.2) continue;
        const gd = c.gdt; c.gdt = 0; c.ddt = 0;
        this.drive(c, gd, all, player);
        continue;
      }
      c.gdt = 0;
      // 45m より遠い車: 判断（前の車・信号・曲がり方）は数フレームに 1 回。動きは毎フレームなめらかに
      c.ddt = (c.ddt || 0) + dt;
      if (c.ai.state === 'drive' && c.ai.vt !== undefined && (c.body.pos.x - pp.x) ** 2 + (c.body.pos.z - pp.z) ** 2 > 45 * 45 && (fn + idx) % (c.ghost ? 3 : 2) !== 0 && c.ddt < 0.1) {
        if (c.ghost) this.ghostMove(c, c.ai.vt, dt);
        continue;
      }
      const dd = c.ddt; c.ddt = 0;
      this.drive(c, dd, all, player, dt);
    }
  }

  // (x, z) のまわり（60m 以上）の車・人。結果は使い回しの配列（すぐ使うこと）
  nearby(x, z, out) {
    out.length = 0;
    const g = this.grid, ix = Math.floor(x / GRID_C), iz = Math.floor(z / GRID_C);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = g.get((ix + a) * 100003 + iz + b); if (l) for (const o of l) out.push(o); }
    return out;
  }
  // dt: 前に判断してからの時間、mdt: 動かす時間
  drive(car, dt, allCars, player, mdt = dt) {
    const ai = car.ai, b = car.body, I = car.input;
    const all = this.grid ? this.nearby(b.pos.x, b.pos.z, _near) : allCars; // 自分のまわり（前の車: 55m・交差点: 40m）
    const up = b.ax[1];
    if (ai.state === 'parked') { I.up = 0; I.down = 0.5; I.hand = 1; I.steer = 0; return; }
    if (ai.state === 'wreck') { I.up = 0; I.down = 1; I.hand = 1; I.steer = 0; return; }
    if (ai.state === 'stunned') {
      ai.stunT -= dt; I.up = 0; I.down = 0.6; I.steer = 0;
      if (ai.stunT <= 0) {
        if (up.y < 0.6 || car.health < 250) { ai.state = 'wreck'; return; }
        const f = b.ax[2], hs = hwySurf(b.pos.x, b.pos.z, b.pos.y + 0.5);
        if (hs && !hs.ramp) { hwyAt(hs.P, hs.f, _np); const d = _np.tx * f.x + _np.tz * f.z > 0 ? 1 : -1; this.hwyPath(ai, hs.P, hs.f + d, d, 1); ai.state = 'drive'; ai.stuckT = 0; return; }
        const rq = roadQuery(b.pos.x, b.pos.z, 4);
        if (!rq || hs) { ai.state = 'wreck'; return; }
        const tdir = rq.tx * f.x + rq.tz * f.z > 0 ? 1 : -1;
        const cls = lineClass(rq.i);
        this.newPath(ai, rq.a, rq.i, rq.s + tdir * 3, tdir, ROADS[cls].lanes - 1);
        ai.state = 'drive'; ai.stuckT = 0;
      }
      return;
    }
    const pos = b.pos, fwd = b.ax[2], left = b.ax[0];
    const P = ai.path;
    // 通過した点を進める
    while (ai.pi < P.length - 1) {
      const p = P[ai.pi];
      const dx = p.x - pos.x, dz = p.z - pos.z, ahead = dx * fwd.x + dz * fwd.z;
      // 停止線の点（交差点の手前）は、本当に越えるまで通り過ぎたことにしない（3m 以内で数えると、赤でじわじわ近づいた車が信号を見なくなって入ってしまう）
      if (p.node ? ahead < 0.3 : (ahead < 1.5 || dx * dx + dz * dz < 9)) ai.pi++; else break;
    }
    if (ai.pi > 30) { P.splice(0, ai.pi - 2); ai.pi = 2; }
    let guard = 0;
    while (P.length - ai.pi < 14 && guard++ < 4) this.extend(ai);
    // 先読み点
    const sp = car.speed;
    const Ld = clamp(5 + sp * 0.5, 6, 22);
    let tx = P[ai.pi].x, tz = P[ai.pi].z;
    {
      let acc = Math.hypot(tx - pos.x, tz - pos.z);
      for (let k = ai.pi + 1; k < P.length && acc < Ld; k++) {
        const seg = Math.hypot(P[k].x - P[k - 1].x, P[k].z - P[k - 1].z);
        if (acc + seg >= Ld) { const t = (Ld - acc) / seg; tx = P[k - 1].x + (P[k].x - P[k - 1].x) * t; tz = P[k - 1].z + (P[k].z - P[k - 1].z) * t; acc = Ld; break; }
        acc += seg; tx = P[k].x; tz = P[k].z;
      }
    }
    // サイレンを鳴らした車が後ろから来たら、右に寄って道をゆずる
    let yieldK = 0;
    if (this.sirens) for (const sc of this.sirens) {
      if (sc === car) continue;
      const rx = sc.body.pos.x - pos.x, rz = sc.body.pos.z - pos.z;
      if (rx * rx + rz * rz > 2025) continue;
      const along = rx * fwd.x + rz * fwd.z, same = sc.body.ax[2].x * fwd.x + sc.body.ax[2].z * fwd.z;
      if (along < 4 && along > -45 && same > 0.4 && sc.speed > 5) yieldK = Math.max(yieldK, 1 - Math.max(0, -along) / 45);
    }
    if (yieldK > 0) { tx -= left.x * 1.9 * yieldK; tz -= left.z * 1.9 * yieldK; }
    // サイレンの車が前を横切る・横切ろうとしている（交差点）: 止まって待つ
    let sirenStop = false;
    if (this.sirens) for (const sc of this.sirens) {
      if (sc === car) continue;
      const rx = sc.body.pos.x - pos.x, rz = sc.body.pos.z - pos.z;
      if (rx * rx + rz * rz > 1600) continue;
      const along = rx * fwd.x + rz * fwd.z, same = sc.body.ax[2].x * fwd.x + sc.body.ax[2].z * fwd.z;
      if (!(along > 2 && along < 38 && Math.abs(same) < 0.6)) continue;
      // こちらの進む線の上にいるか、そこへ向かってくるときだけ
      const lat = rx * left.x + rz * left.z, vl = sc.body.v.x * left.x + sc.body.v.z * left.z;
      if (Math.abs(lat) < 4 || (lat * vl < 0 && Math.abs(lat) < 30)) { sirenStop = true; break; }
    }
    const dx = tx - pos.x, dz = tz - pos.z;
    const dist = Math.max(3, Math.hypot(dx, dz));
    const lat = dx * left.x + dz * left.z;
    const kap = 2 * lat / (dist * dist);
    const delta = Math.atan(car.spec.geo.wb * kap);
    const maxA = car.maxSteer();
    I.steer = clamp(-delta / maxA, -1, 1);
    // 目標速度
    let vt = 30;
    let acc = 0, prev = pos;
    const decel = 3.2;
    for (let k = ai.pi; k < P.length && acc < 70; k++) {
      const p = P[k];
      acc += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p;
      vt = Math.min(vt, Math.sqrt(p.v * p.v + 2 * decel * acc));
      if (p.node) {
        let stop = false;
        const nd = p.node, nq = nodePos(nd.cx, nd.cz, _np), nxw = nq.x, nzw = nq.z;
        if (nd.sig) {
          const st = signalState(nd.cx, nd.cz, this.time, nd.axis), v = car.speed;
          // 黄: ふつうに止まれる（4m/s²）なら止まる。止まれないほど近ければそのまま行く。
          // 赤: 強いブレーキ（7m/s²）でも止まれないとき（黄で行くと決めて入りかけた車）だけ行く
          if (st === 2 ? acc > v * v / 14 + 0.5 : st === 1 && acc > v * v / 8 + 2) stop = true;
          else if (acc < 24) {
            // 青でも: 交差点の中を横切っている車がいれば待つ。右折（対向車線を横切る）は対向車をゆずる
            for (const o of this.grid ? this.nearby(nxw, nzw, _nearN) : all) {
              if (o === car || !o.body.ax) continue; // 道の上の歩行者（障害物）は向きがない
              const ox = o.body.pos.x - nxw, oz = o.body.pos.z - nzw, d2 = ox * ox + oz * oz;
              if (d2 > 1600) continue;
              const of = o.body.ax[2], same = of.x * fwd.x + of.z * fwd.z;
              if (d2 < 81 && o.speed > 1.5 && Math.abs(same) < 0.6) { stop = true; break; }
              if (nd.turn === 'L' && acc < 14 && same < -0.6 && o.speed > 2 && (o.body.v.x * -ox + o.body.v.z * -oz) > 0) { stop = true; break; }
            }
            if (stop) { ai.waitT += dt; if (ai.waitT > 9) stop = false; } else ai.waitT = 0;
          }
        } else if (acc < 26) {
          // 信号のない交差点: いちばん近い車だけが入れる（予約）。中に車がいれば待つ
          const key = nd.cx * 100003 + nd.cz;
          const myD = Math.hypot(pos.x - nxw, pos.z - nzw);
          const r = this.nodeRes.get(key);
          const stale = !r || r.car === car || this.time - r.t > 0.6 || r.car.ai?.state !== 'drive' || (r.d > myD + 1.5 && r.d > 9);
          if (stale) { this.nodeRes.set(key, { car, t: this.time, d: myD }); ai.res = key; ai.resX = nxw; ai.resZ = nzw; }
          else stop = true;
          if (!stop) for (const o of this.grid ? this.nearby(nxw, nzw, _nearN) : all) {
            if (o === car || o.ai) continue; // 予約しない車（プレイヤー・警察）が中にいれば待つ
            const ox = o.body.pos.x - nxw, oz = o.body.pos.z - nzw;
            if (ox * ox + oz * oz < 110 && o.speed > 1) { stop = true; break; }
          }
          if (stop) { ai.waitT += dt; if (ai.waitT > 7) stop = false; } else ai.waitT = 0;
        }
        if (stop) vt = Math.min(vt, Math.sqrt(2 * decel * Math.max(0, acc - 2)));
        if (stop) break;
      }
    }
    if (yieldK > 0) vt = Math.min(vt, 30 - 25 * yieldK);
    // 予約した交差点を抜けたら返す
    if (ai.res !== undefined) {
      const ox = pos.x - ai.resX, oz = pos.z - ai.resZ;
      if (ox * ox + oz * oz > 196 && ox * fwd.x + oz * fwd.z > 0) { const r = this.nodeRes.get(ai.res); if (r && r.car === car) this.nodeRes.delete(ai.res); ai.res = undefined; }
      else { const r = this.nodeRes.get(ai.res); if (r && r.car === car) { r.t = this.time; r.d = Math.sqrt(ox * ox + oz * oz); } }
    }
    // 前の車: これから走る経路（カーブ・右左折も）の上にいる車、または 1 秒後にそこへ来る車
    let blockedByPlayer = false;
    const look = Math.min(P.length, ai.pi + 16);
    const urgent = !!(car.cop || car.amb || ai.siren); // パトカー・救急車は前の人で止まらない
    for (const o of all) {
      if (o === car || o.noBlock || (urgent && o.isFoot)) continue;
      const rx = o.body.pos.x - pos.x, rz = o.body.pos.z - pos.z;
      if (rx * rx + rz * rz > 3025) continue;
      if (Math.abs(o.body.pos.y - pos.y) > 3) continue; // 上（歩道橋・橋）や下にいるものでは止まらない
      if (rx * fwd.x + rz * fwd.z < -1.5) continue; // 後ろの車は見ない
      const ow = o.spec.geo.W / 2 + car.spec.geo.W / 2 - 0.2;
      let best = 1e9;
      for (let q = 0; q < 2; q++) {
        const qx = o.body.pos.x + (q ? o.body.v.x * 0.9 : 0), qz = o.body.pos.z + (q ? o.body.v.z * 0.9 : 0);
        let accP = 0, ax0 = pos.x, az0 = pos.z;
        for (let k = ai.pi; k < look && accP < 55; k++) {
          const bx = P[k].x, bz = P[k].z, ex = bx - ax0, ez = bz - az0, ll = ex * ex + ez * ez;
          if (ll > 1e-4) {
            let t = ((qx - ax0) * ex + (qz - az0) * ez) / ll; t = t < 0 ? 0 : t > 1 ? 1 : t;
            const dx = qx - ax0 - ex * t, dz = qz - az0 - ez * t;
            if (dx * dx + dz * dz < ow * ow) { const a = accP + Math.sqrt(ll) * t; if (a < best) best = a; break; }
            accP += Math.sqrt(ll);
          }
          ax0 = bx; az0 = bz;
        }
      }
      if (best > 1e8) continue;
      if (best < 0.5 && (rx * fwd.x + rz * fwd.z) < 0) continue; // 真横・後ろ
      const gap = best - (car.spec.geo.L + o.spec.geo.L) / 2;
      const ov = Math.max(0, o.body.v.dot(fwd));
      // 人（歩いている自分）: 近くまでふつうに走り、2.5m 手前でしっかり止まる
      const v = o.isFoot ? Math.sqrt(2 * 6 * Math.max(0, gap - 2.5))
        : Math.max(0, Math.min(ov + (gap - 6) * 0.5, Math.sqrt(2 * 4.5 * Math.max(0, gap - 3.5))));
      if (v < vt) { vt = v; blockedByPlayer = o === player && gap < 12; }
    }
    if (sirenStop) vt = 0;
    ai.vt = vt;
    if (car.ghost) { this.ghostMove(car, vt, mdt); return; }
    const err = vt - car.vf;
    if (vt < 0.4 && car.vf < 1.2) { I.up = 0; I.down = 0.8; }
    else { I.up = clamp(err * 0.35 + 0.08, 0, 1); I.down = err < -0.8 ? clamp(-err * 0.25, 0, 1) : 0; }
    I.hand = 0;
    // 渋滞・クラクション
    if (blockedByPlayer && player.speed < 0.5) {
      ai.honkT += dt;
      if (ai.honkT > 2.5 && this.audio) { this.audio.honkAt(pos, 0.5 + Math.random() * 0.4); ai.honkT = -3 - Math.random() * 4; }
    } else ai.honkT = Math.min(ai.honkT, 0);
    if (vt > 3 && car.speed < 0.6) { ai.stuckT += dt; if (ai.stuckT > 12) ai.state = 'wreck'; } else ai.stuckT = 0;
  }

  // 衝突を受けた NPC
  hit(car, dv) {
    if (!car.ai) return;
    if (car.ai.state === 'drive' && dv > 3.5) { car.ai.state = 'stunned'; car.ai.stunT = 2 + Math.random() * 3; }
    else if (car.ai.state === 'parked' && dv > 2) car.input.hand = 0;
  }
}
