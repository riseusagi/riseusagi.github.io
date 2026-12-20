// マシンバトル: 物理シミュレーション（Rapier）。three を使わないので Node でも動く。
// ホスト（ひとり用ではその画面）だけがこれを動かし、ほかの画面へは姿勢と出来事を送る。
//
// 組み立て: パーツの当たり箱がふれ合っていれば「くっついている」。関節パーツは土台がわと先がわを別の点として、
// くっついた点のまとまり（セグメント）ごとに 1 つの物体を作り、関節（ヒンジ・回転台・ピストン）でつなぐ。
// タイヤは回る別の物体。全部の物体はマシンの座標系そのままで作る（出した瞬間は同じ姿勢）ので、
// 見た目は「根もとの物体の姿勢＋関節の値」から組み直せる（fk）。
import { PARTS, WEAPONS, paramsOf, optsOf, keysOf, statsOf, nodesOf } from './partdefs.js';
import { v3, q4, tf, clamp, DEG, obbHit } from './m3.js';

export const DT = 1 / 60;
const G = 9.81;
const WORLD_BIT = 15, DEBRIS_BIT = 14;
const grp = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);
const V = (a) => ({ x: a[0], y: a[1], z: a[2] });
const Q = (a) => ({ x: a[0], y: a[1], z: a[2], w: a[3] });
const A3 = (o) => [o.x, o.y, o.z];
const A4 = (o) => [o.x, o.y, o.z, o.w];

// ---------------------------------------------------------------- 組み立ての解析（物理なし。ガレージの表示にも使う）
export function analyze(bp) {
  const parts = bp.parts;
  const nodes = []; // { pi, side:'base'|'top', obb }
  parts.forEach((p, pi) => {
    const n = nodesOf(p);
    nodes.push({ pi, side: 'base', obb: n.base });
    if (n.top) nodes.push({ pi, side: 'top', obb: n.top });
  });
  // ふれ合う点を結ぶ（大まかな球で先にふるい落とす）
  const rad = nodes.map((n) => Math.hypot(...n.obb.h));
  const par = nodes.map((_, i) => i);
  const find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const edges = [];
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    if (nodes[i].pi === nodes[j].pi) continue;
    if (v3.dist(nodes[i].obb.c, nodes[j].obb.c) > rad[i] + rad[j] + 0.1) continue;
    if (!obbHit(nodes[i].obb, nodes[j].obb)) continue;
    edges.push([i, j]);
    par[find(i)] = find(j);
  }
  const segOf = nodes.map((_, i) => find(i));
  const coreNode = nodes.findIndex((n) => parts[n.pi].t === 'core');
  // 関節でつながるセグメントのグラフ
  const joints = [];
  parts.forEach((p, pi) => {
    if (PARTS[p.t].kind !== 'joint') return;
    const b = nodes.findIndex((n) => n.pi === pi && n.side === 'base'), t = nodes.findIndex((n) => n.pi === pi && n.side === 'top');
    joints.push({ pi, a: segOf[b], b: segOf[t], nb: b, nt: t, loop: segOf[b] === segOf[t] });
  });
  const reach = new Set([segOf[coreNode]]);
  for (let changed = true; changed;) {
    changed = false;
    for (const j of joints) {
      if (j.loop) continue;
      if (reach.has(j.a) && !reach.has(j.b)) { reach.add(j.b); changed = true; }
      if (reach.has(j.b) && !reach.has(j.a)) { reach.add(j.a); changed = true; }
    }
  }
  const floating = new Set();
  nodes.forEach((n, i) => { if (!reach.has(segOf[i])) floating.add(n.pi); });
  return { nodes, edges, segOf, coreNode, joints, floating, root: segOf[coreNode] };
}

// 関節のつながり（見た目とシミュレーションで同じ順・同じ向き）。物体のキー: セグメント番号 / 'r'+パーツ番号（タイヤ）
export function structure(bp, an) {
  const links = [];
  bp.parts.forEach((p, pi) => {
    if (an.floating.has(pi)) return;
    const d = PARTS[p.t];
    if (d.kind === 'joint') {
      const j = an.joints.find((x) => x.pi === pi);
      if (!j || j.loop) return;
      links.push({ pi, a: j.a, b: j.b, type: d.jt, ax: q4.rot(p.q, d.axis), anchor: p.x.slice() });
    }
  });
  const done = new Set([an.root]), tree = [];
  for (let changed = true; changed;) {
    changed = false;
    for (const L of links) {
      if (L.parent != null) continue;
      if (done.has(L.a) && !done.has(L.b)) { L.parent = L.a; L.child = L.b; done.add(L.b); tree.push(L); changed = true; }
      else if (done.has(L.b) && !done.has(L.a)) { L.parent = L.b; L.child = L.a; done.add(L.a); tree.push(L); changed = true; }
    }
  }
  return { links, tree };
}

// ---------------------------------------------------------------- シミュレーション
export class Sim {
  constructor(R, stage, opt = {}) {
    this.R = R;
    this.stage = stage;
    this.world = new R.World({ x: 0, y: -G, z: 0 });
    this.world.timestep = DT;
    this.world.numSolverIterations = 8;
    this.t = 0;
    this.machines = new Map(); // id → machine
    this.colPart = new Map();  // collider handle → { m, pi }
    this.shots = [];
    this.debris = [];
    this.ev = [];              // 出来事（見た目・通信用）
    this.ff = !!opt.friendlyFire;
    this.slotUsed = new Set();
    this.nextDebris = 1;
    this.buildStage();
  }
  emit(e) { this.ev.push(e); }
  takeEvents() { const e = this.ev; this.ev = []; return e; }

  buildStage() {
    const R = this.R, W = this.world, S = this.stage;
    const body = W.createRigidBody(R.RigidBodyDesc.fixed());
    const g = grp(1 << WORLD_BIT, 0xffff);
    for (const b of S.boxes) {
      let d = R.ColliderDesc.cuboid(...b.h).setTranslation(...b.c).setFriction(b.m === 'ice' ? 0.1 : 0.9).setCollisionGroups(g);
      if (b.q) d = d.setRotation(Q(b.q));
      W.createCollider(d, body);
    }
    if (S.hf) {
      const d = R.ColliderDesc.heightfield(S.hf.n, S.hf.n, S.hf.h, { x: S.hf.size, y: 1, z: S.hf.size }).setFriction(0.9).setCollisionGroups(g);
      W.createCollider(d, body);
    }
    this.groundBody = body;
  }

  // ---------------------------------------------------------------- マシンを出す
  addMachine(id, bp, info = {}) {
    if (this.machines.has(id)) this.removeMachine(id);
    let slot = 0; while (this.slotUsed.has(slot)) slot++;
    this.slotUsed.add(slot);
    const m = { id, bp, info, slot, team: info.team ?? -1, name: info.name || '', alive: false, keys: new Set(), prev: new Set(), aim: [0, 0, 0], hasAim: false,
      score: 0, deaths: 0, respawnT: 0, lastHit: null, parts: [], bodies: [], links: [], jstate: new Map(), active: new Set() };
    this.machines.set(id, m);
    this.spawn(m, info.spawn || { p: [0, 0, 0], yaw: 0 });
    return m;
  }
  removeMachine(id) {
    const m = this.machines.get(id);
    if (!m) return;
    this.clearBodies(m);
    this.slotUsed.delete(m.slot);
    this.machines.delete(id);
  }
  clearBodies(m) {
    for (const b of m.bodies) if (b && b.ctrl) { this.world.removeVehicleController(b.ctrl); b.ctrl = null; }
    for (const b of m.bodies) if (b && b.body) { for (let i = 0; i < b.body.numColliders(); i++) this.colPart.delete(b.body.collider(i).handle); this.world.removeRigidBody(b.body); }
    m.bodies = []; m.links = []; m.alive = false;
  }
  spawn(m, sp) {
    const R = this.R, W = this.world;
    this.clearBodies(m);
    const bp = m.bp, an = analyze(bp);
    m.an = an;
    // 出す高さ: いちばん下のパーツが地面から少し上に来るように
    let minY = Infinity;
    bp.parts.forEach((p, pi) => { if (an.floating.has(pi)) return; const n = nodesOf(p); for (const o of [n.base, n.top]) if (o) minY = Math.min(minY, o.c[1] - Math.hypot(...o.h));
      if (PARTS[p.t].kind === 'wheel') { const r = paramsOf(p).r; minY = Math.min(minY, p.x[1] - r); }
      if (PARTS[p.t].kind === 'leg') minY = Math.min(minY, p.x[1] - paramsOf(p).len); });
    const q0 = q4.axis([0, 1, 0], sp.yaw || 0);
    const pose = { p: [sp.p[0], sp.p[1] - minY + 0.4, sp.p[2]], q: q0 };
    m.spawnPose = pose;
    m.footDrop = Math.max(0.5, -minY);
    const memb = 1 << m.slot, filt = 0xffff & ~memb;
    const G0 = grp(memb, filt);
    // セグメント → 物体
    const segBody = new Map();
    const mkBody = () => {
      const d = R.RigidBodyDesc.dynamic().setTranslation(...pose.p).setRotation(Q(pose.q)).setLinearDamping(0.05).setAngularDamping(0.4).setCanSleep(false);
      const body = W.createRigidBody(d);
      const e = { body, parts: new Set() };
      m.bodies.push(e);
      return e;
    };
    const order = [an.root, ...[...new Set(an.segOf)].filter((s) => s !== an.root)];
    for (const s of order) {
      const reach = an.nodes.some((n, i) => an.segOf[i] === s && !an.floating.has(n.pi));
      if (reach) segBody.set(s, mkBody());
    }
    m.parts = bp.parts.map((p, pi) => {
      const d = PARTS[p.t], st = statsOf(p);
      return { pi, t: p.t, d, p, prm: paramsOf(p), opt: optsOf(p), key: keysOf(p), hp: st.hp, max: st.hp, mass: st.mass, alive: !an.floating.has(pi),
        cols: [], body: null, topBody: null, joint: null, rotor: null, cd: Math.random() * 0.2, val: 0, tgl: false };
    });
    for (const P of m.parts) {
      if (!P.alive) continue;
      const pi = P.pi, p = P.p, d = P.d;
      const nb = an.nodes.findIndex((n) => n.pi === pi && n.side === 'base');
      const nt = an.nodes.findIndex((n) => n.pi === pi && n.side === 'top');
      const bBase = segBody.get(an.segOf[nb]), bTop = nt >= 0 ? segBody.get(an.segOf[nt]) : null;
      P.body = bBase; bBase.parts.add(pi);
      if (bTop) { P.topBody = bTop; bTop.parts.add(pi); }
      const cols = d.col(P.prm);
      const nCol = cols.length;
      for (const c of cols) {
        let target = bBase;
        if (c.n === 'top') target = bTop || bBase;
        const lp = v3.add(p.x, q4.rot(p.q, c.p || [0, 0, 0]));
        const lq = c.q ? q4.mul(p.q, c.q) : p.q;
        this.addCol(m, P, target, c, lp, lq, Math.max(0.3, P.mass / nCol), G0);
      }
      if (d.kind === 'joint' && bTop && bTop !== bBase) {
        const ax = q4.rot(p.q, d.axis);
        const jd = d.jt === 'rev' ? R.JointData.revolute(V(p.x), V(p.x), V(ax)) : R.JointData.prismatic(V(p.x), V(p.x), V(ax));
        const j = W.createImpulseJoint(jd, bBase.body, bTop.body, true);
        j.setContactsEnabled(false);
        j.configureMotorModel(R.MotorModel.ForceBased);
        const o = P.opt;
        if (d.jt === 'pri') j.setLimits(0, P.prm.stroke);
        else if (o.mode !== 'spin' && o.mode !== 'loop') j.setLimits(clamp(o.min, -179, 0) * DEG, clamp(o.max, 0, 179) * DEG);
        P.joint = j; P.ax = ax; P.anchor = p.x.slice();
        P.hold = 0;
      }
      if (d.kind === 'wheel') {
        // タイヤ: 物体ごとの車両コントローラー（レイで地面を探すサスペンション）
        const ax = q4.rot(p.q, [0, 1, 0]);
        const c0 = v3.add(p.x, q4.rot(p.q, cols[1].p || [0, 0, 0]));
        if (Math.abs(ax[1]) < 0.7) {
          if (!bBase.ctrl) {
            bBase.ctrl = W.createVehicleController(bBase.body);
            bBase.ctrl.indexUpAxis = 1;
            bBase.ctrl.setIndexForwardAxis = 2;
            bBase.wheels = [];
          }
          const C = bBase.ctrl, i = C.numWheels(), rest = 0.3;
          // 車軸はそろえる（前 = 下向き×車軸。左右で逆にすると押す向きが打ち消し合う）
          P.axle = Math.abs(ax[0]) >= Math.abs(ax[2]) ? [-1, 0, 0] : [0, 0, -1];
          C.addWheel(V([c0[0], c0[1] + rest, c0[2]]), V([0, -1, 0]), V(P.axle), rest, P.prm.r);
          C.setWheelSuspensionStiffness(i, 38);
          C.setWheelSuspensionCompression(i, 3.2);
          C.setWheelSuspensionRelaxation(i, 3.8);
          C.setWheelMaxSuspensionTravel(i, 0.35);
          C.setWheelFrictionSlip(i, 2.2 * (1 + P.prm.w));
          C.setWheelSideFrictionStiffness(i, 1.2);
          P.wi = i; P.ctrlBody = bBase; P.ax = ax; P.anchor = c0;
          bBase.wheels.push(P);
        }
      }
    }
    // 根もと（コアの物体）を先頭に
    const coreBody = segBody.get(an.root);
    m.root = coreBody;
    m.bodies.sort((a, b) => (a === coreBody ? -1 : b === coreBody ? 1 : 0));
    for (const B of m.bodies) if (B.ctrl) for (const P of B.wheels) B.ctrl.setWheelMaxSuspensionForce(P.wi, (m.parts.reduce((a, x) => a + (x.alive ? x.mass : 0), 0) * G * 3) / B.wheels.length);
    const st = structure(bp, an);
    m.links = st.tree.map((L) => ({ ...L, parentB: segBody.get(L.parent), childB: segBody.get(L.child) })).filter((L) => L.parentB && L.childB);
    m.alive = true;
    m.respawnT = 0;
    m.totalMass = m.parts.reduce((a, P) => a + (P.alive ? P.mass : 0), 0);
    m.legs = m.parts.filter((P) => P.alive && P.d.kind === 'leg').length;
    m.hovers = m.parts.filter((P) => P.alive && P.d.kind === 'hover').length;
    m.gyros = m.parts.filter((P) => P.alive && P.d.kind === 'gyro').length;
    m.drivers = m.parts.filter((P) => P.alive && (P.d.kind === 'tread' || P.d.kind === 'leg' || P.d.kind === 'hover' || P.wi != null)).length;
    m.wheels = m.parts.filter((P) => P.alive && P.wi != null).length;
    this.emit({ k: 'spawn', m: m.id });
  }
  addCol(m, P, target, c, lp, lq, mass, G0) {
    const R = this.R;
    let d;
    if (c.s === 'box') d = R.ColliderDesc.cuboid(Math.max(0.02, c.h[0]), Math.max(0.02, c.h[1]), Math.max(0.02, c.h[2]));
    else if (c.s === 'cyl') d = R.ColliderDesc.cylinder(Math.max(0.02, c.hh), Math.max(0.02, c.r));
    else d = R.ColliderDesc.ball(c.r);
    d = d.setTranslation(...lp).setRotation(Q(lq)).setMass(mass).setFriction(c.fric ?? 0.7).setCollisionGroups(G0);
    if (c.sensor) d = d.setSensor(true);
    const col = this.world.createCollider(d, target.body);
    this.colPart.set(col.handle, { m: m.id, pi: P.pi });
    P.cols.push({ col, lp, lq, spec: c, mass, body: target });
  }
  // ---------------------------------------------------------------- 入力
  input(id, keys, aim) {
    const m = this.machines.get(id);
    if (!m) return;
    m.keys = keys instanceof Set ? keys : new Set(keys);
    if (aim) { m.aim = aim; m.hasAim = true; }
  }

  // ---------------------------------------------------------------- 1 こま
  step() {
    this.t += DT;
    for (const m of this.machines.values()) {
      if (!m.alive) { m.respawnT -= DT; continue; }
      // Rapier の力は次のこまにも残るので、毎こま消してからかけ直す
      for (const B of m.bodies) { B.body.resetForces(false); B.body.resetTorques(false); }
      this.control(m);
      m.prev = new Set(m.keys);
      for (const B of m.bodies) if (B.ctrl) B.ctrl.updateVehicle(DT, undefined, undefined, (c) => { if (c.isSensor()) return false; const cp = this.colPart.get(c.handle); return !cp || cp.m !== m.id; });
    }
    this.world.step();
    this.updateShots();
    for (const m of this.machines.values()) {
      if (!m.alive) continue;
      const p = m.root.body.translation();
      if (p.y < this.stage.killY) this.kill(m, m.lastHit && this.t - m.lastHit.t < 12 ? m.lastHit.by : null, 'fall');
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= DT;
      const p = d.body.translation();
      if (d.life <= 0 || p.y < this.stage.killY - 20) { for (let k = 0; k < d.body.numColliders(); k++) this.colPart.delete(d.body.collider(k).handle); this.world.removeRigidBody(d.body); this.debris.splice(i, 1); this.emit({ k: 'undebris', d: d.id }); }
    }
  }
  pose(b) { const t = b.translation(), r = b.rotation(); return { p: [t.x, t.y, t.z], q: [r.x, r.y, r.z, r.w] }; }
  // 部品のいまの世界での位置・向き
  partWorld(P, lp = P.p.x, lq = P.p.q) {
    const B = this.pose(P.body.body);
    return { p: tf.point(B, lp), q: q4.mul(B.q, lq) };
  }
  velAt(body, pt) {
    const v = body.linvel(), w = body.angvel(), c = body.worldCom();
    const r = [pt[0] - c.x, pt[1] - c.y, pt[2] - c.z];
    return v3.add([v.x, v.y, v.z], v3.cross([w.x, w.y, w.z], r));
  }
  down(m) { return q4.rot(this.pose(m.root.body).q, [0, -1, 0]); }
  ray(o, d, len, m, shot) {
    const R = this.R;
    const hit = this.world.castRayAndGetNormal(new R.Ray(V(o), V(d)), len, true, undefined, undefined, undefined, undefined,
      (c) => { if (c.isSensor() && !shot) return false; const cp = this.colPart.get(c.handle); if (shot && !cp && c.isSensor()) return false; return !cp || cp.m !== (m && m.id); });
    return hit ? { d: hit.timeOfImpact, n: A3(hit.normal), col: hit.collider } : null;
  }

  control(m) {
    const K = m.keys, P0 = m.prev;
    const has = (c) => !!c && K.has(c), pressed = (c) => !!c && K.has(c) && !P0.has(c);
    m.active.clear();
    const M = Math.max(50, m.totalMass);
    const rootPose = this.pose(m.root.body);
    const up = q4.rot(rootPose.q, [0, 1, 0]);
    let shield = 0;
    m.facing = m.hasAim && m.parts.some((P) => P.alive && P.d.kind === 'gyro' && P.opt.face);
    // 「歩く」関節はマシンで 1 つの時計にそろえる
    let wdir = 0, wsp = 0;
    for (const P of m.parts) if (P.alive && P.joint && P.opt.mode === 'walk') { wsp = Math.max(wsp, P.opt.speed || 1); wdir += (has(P.key.plus) ? 1 : 0) - (has(P.key.minus) ? 1 : 0); }
    if (wsp) {
      wdir = Math.sign(wdir);
      m.gait = (m.gait || 0) + DT * Math.PI * 2 * 0.85 * wsp * wdir;
      m.gaitAmp = clamp((m.gaitAmp || 0) + DT * (wdir ? 3 : -2.5), 0, 1);
    }
    for (const P of m.parts) {
      if (!P.alive) continue;
      const d = P.d, o = P.opt, k = P.key;
      const drive = () => {
        const t = (has(k.fwd) ? 1 : 0) - (has(k.back) ? 1 : 0), s = (has(k.left) ? 1 : 0) - (has(k.right) ? 1 : 0);
        return o.inv ? [-t, -s] : [t, s];
      };
      if (d.kind === 'wheel') {
        if (P.wi == null) continue;
        const [t, s] = drive();
        const C = P.ctrlBody.ctrl;
        const side = o.steer === false || Math.abs(P.p.x[0]) < 0.2 ? 0 : Math.sign(P.p.x[0]);
        const front = Math.abs(P.p.x[2]) < 0.3 ? 0 : Math.sign(P.p.x[2]);
        const n = Math.max(1, m.wheels);
        const vmax = 18 * (o.speed || 1);
        const vf = C.currentVehicleSpeed();
        const u = clamp(t - s * side * (t ? 0.6 : 1), -1, 1);
        const lim = clamp((vmax - Math.abs(vf)) / (vmax * 0.25), 0, 1);
        C.setWheelEngineForce(P.wi, u * lim * M * 9 * (o.power || 1) / n);
        C.setWheelSteering(P.wi, o.steer === false ? 0 : s * 0.42 * front);
        C.setWheelBrake(P.wi, !t && !s ? M * 0.06 / n : 0);
        if (u || s) m.active.add(P.pi);
      }
      else if (d.kind === 'tread' || d.kind === 'leg' || d.kind === 'hover') {
        this.ground(m, P, drive(), M, rootPose, up);
      } else if (d.kind === 'thruster' || d.kind === 'prop') {
        if (o.always || has(k.on)) {
          const W = this.partWorld(P);
          const dir = q4.rot(W.q, [0, 1, 0]);
          const f = d.kind === 'thruster' ? -4200 * (o.power || 1) * P.prm.size * P.prm.size : 1800 * (o.power || 1) * P.prm.r;
          P.body.body.addForceAtPoint(V(v3.mul(dir, f)), V(W.p), true);
          m.active.add(P.pi);
        }
      } else if (d.kind === 'wing') {
        const W = this.partWorld(P);
        let n = q4.rot(W.q, [1, 0, 0]);
        if (d.flap) {
          const a = ((has(k.plus) ? 1 : 0) - (has(k.minus) ? 1 : 0)) * (o.inv ? -1 : 1);
          P.val += (a - P.val) * Math.min(1, DT * 8);
          if (Math.abs(P.val) > 0.01) n = q4.rot(q4.axis(q4.rot(W.q, [0, 1, 0]), P.val * (o.angle || 25) * DEG), n);
        }
        const v = this.velAt(P.body.body, W.p), sp = v3.len(v);
        if (sp > 0.5) {
          const A = P.prm.span * P.prm.chord;
          const vn = v3.dot(v, n);
          const lift = v3.mul(n, -vn * sp * A * 0.75);
          const drag = v3.mul(v, -sp * A * 0.02);
          P.body.body.addForceAtPoint(V(v3.add(lift, drag)), V(W.p), true);
        }
      } else if (d.kind === 'gyro') {
        const b = m.root.body, w = b.angvel();
        const err = v3.cross(up, [0, 1, 0]);
        // 足まわりなしで立つマシン（関節の脚）は倒れやすいので強めに
        const gb = (o.power || 1) * (m.drivers ? 1 : 2);
        const kk = M * 30 * gb, cc = M * 7 * gb;
        const ng = m.gyros || 1;
        // 左右キー / 照準の方へ: 真上の軸まわりに回す（ジャイロの数で割る）
        // 脚・タイヤなど自分で曲がる足まわりがあるときは、キーでは回さない
        let turn = m.drivers ? 0 : (has(k.left) ? 1 : 0) - (has(k.right) ? 1 : 0), want = null;
        const steering = m.drivers && m.parts.some((x) => x.alive && x.key.left && (has(x.key.left) || has(x.key.right)) && x.d.kind !== 'gyro');
        if (!turn && !steering && o.face && m.hasAim) {
          const f = q4.rot(rootPose.q, [0, 0, 1]);
          const to = [m.aim[0] - rootPose.p[0], 0, m.aim[2] - rootPose.p[2]];
          if (Math.hypot(to[0], to[2]) > 1) { const e = Math.atan2(f[2] * to[0] - f[0] * to[2], f[0] * to[0] + f[2] * to[2]); want = clamp(e * 6, -2.2, 2.2); }
        }
        b.addTorque(V([err[0] * kk - w.x * cc, 0, err[2] * kk - w.z * cc]), true);
        if (turn || want != null) {
          // 体を回す力は全部の物体に分けてかける（足が地面をつかんでいても回れるように、1 つに集めると暴れる）
          const rate = want ?? turn * 1.7 * Math.sqrt(o.power || 1);
          const K = 7 * Math.sqrt(o.power || 1) / ng;
          for (const B of m.bodies) { const wb = B.body.angvel(); B.body.addTorque(V([0, (rate - wb.y) * B.body.mass() * K, 0]), true); }
        }
        if (turn) m.active.add(P.pi);
      } else if (d.kind === 'joint' && P.joint) {
        this.jointCtl(m, P, has, pressed);
      } else if (d.kind === 'weapon') {
        P.cd -= DT;
        const W = WEAPONS[d.w];
        const on = o.always || has(k.fire);
        if (W.melee) { if (on) { this.melee(m, P, W); m.active.add(P.pi); } }
        else if (on && P.cd <= 0) { this.fire(m, P, W); P.cd = W.cd; }
      } else if (d.kind === 'shield') shield++;
      else if (d.kind === 'repair') {
        // いちばん傷んでいるパーツを少しずつ
        let worst = null;
        for (const Q2 of m.parts) if (Q2.alive && Q2.hp < Q2.max && (!worst || Q2.hp / Q2.max < worst.hp / worst.max)) worst = Q2;
        if (worst && (!m.lastHit || this.t - m.lastHit.t > 1.5)) worst.hp = Math.min(worst.max, worst.hp + worst.max * 0.05 * DT);
      }
    }
    m.shield = shield >= 2 ? 0.45 : shield ? 0.3 : 0;
    if (wsp && m.gaitAmp > 0.05 && !m.drivers) this.walkAssist(m, wdir, wsp, M, rootPose, up);
  }
  // 「歩く」関節のマシン: 足が地面についている間、体を進む向きへ押す
  walkAssist(m, dir, sp, M, rootPose, up) {
    const body = m.root.body;
    const hit = this.ray(rootPose.p, [0, -1, 0], (m.footDrop || 2) + 0.8, m);
    if (!hit) return;
    const f = q4.rot(rootPose.q, [0, 0, 1]);
    const fw = v3.norm([f[0], 0, f[2]]);
    if (!Number.isFinite(fw[0])) return;
    const v = body.linvel();
    const vf = v.x * fw[0] + v.z * fw[2];
    const vmax = 4.2 * sp * m.gaitAmp;
    const F = clamp((dir * vmax - vf) * M * 2.5, -M * 5, M * 5);
    // 横すべりも少し止める
    const lat = [fw[2], 0, -fw[0]], vl = v.x * lat[0] + v.z * lat[2];
    const FL = clamp(-vl * M * 2, -M * 4, M * 4);
    body.addForce(V([fw[0] * F + lat[0] * FL, 0, fw[2] * F + lat[2] * FL]), true);
    void up;
  }

  // 地面をつかむ足まわり（キャタピラ・脚・ホバー）
  ground(m, P, [t, s], M, rootPose, up) {
    const d = P.d, o = P.opt, body = P.body.body;
    const W = this.partWorld(P);
    const n = d.kind === 'leg' ? m.legs : d.kind === 'hover' ? m.hovers : 1;
    const share = M / Math.max(1, d.kind === 'tread' ? m.parts.filter((x) => x.alive && x.d.kind === 'tread').length : n);
    let origin = W.p, reach, rest;
    if (d.kind === 'tread') { rest = P.prm.hgt / 2 + 0.05; reach = rest + 0.35; }
    else if (d.kind === 'leg') {
      // 足を置く所: 脚の向き（横づけなら外へ少し）＋真下
      const dir = q4.rot(W.q, [0, 1, 0]);
      const out = [dir[0], 0, dir[2]];
      const L = P.prm.len;
      origin = v3.add(W.p, v3.mul(out, P.prm.style === 'human' ? L * 0.05 : L * 0.35));
      rest = L * 0.85; reach = L * 1.35;
    } else { rest = o.height || 1.2; reach = rest * 1.8; }
    const hit = this.ray(origin, [0, -1, 0], reach, m);
    if (!hit) return;
    const v = this.velAt(body, origin);
    const fwd = q4.rot(rootPose.q, [0, 0, 1]);
    const gn = hit.n;
    const fwdG = v3.norm(v3.sub(fwd, v3.mul(gn, v3.dot(fwd, gn))));
    const lat = v3.norm(v3.cross(gn, fwdG));
    const contact = v3.add(origin, [0, -hit.d, 0]);
    const F = [0, 0, 0];
    if (d.kind !== 'tread') {
      // ばね（重さを支える）
      const k = (share * G) / (rest * 0.18), c = 2 * Math.sqrt(k * share) * 0.75;
      const x = rest - hit.d;
      const fs = clamp(k * x - c * v[1], 0, share * G * 4);
      F[1] += fs;
    }
    const sideSign = Math.abs(P.p.x[0]) < 0.2 ? 0 : Math.sign(P.p.x[0]);
    const vmax = (d.kind === 'hover' ? 13 : d.kind === 'leg' ? 6 : 11) * (o.speed || 1);
    let u = d.kind === 'tread' ? clamp(t - s * sideSign * (t ? 0.8 : 1), -1, 1) : t;
    const vf = v3.dot(v, fwdG), vl = v3.dot(v, lat);
    const grip = d.kind === 'hover' ? 1.2 : 7;
    const acc = (d.kind === 'hover' ? 7 : 9) * (o.power || 1);
    const fF = clamp((u * vmax - vf) * share * 3, -share * acc, share * acc) * (u || d.kind !== 'hover' ? 1 : 0.25);
    const fL = clamp(-vl * share * grip, -share * 12, share * 12);
    for (let i = 0; i < 3; i++) F[i] += fwdG[i] * fF + lat[i] * fL;
    body.addForceAtPoint(V(F), V(d.kind === 'tread' ? contact : origin), true);
    {
      // 曲がる（体ごと回す。キャタピラは左右の回転差の代わり）
      const w = body.angvel();
      const wy = v3.dot([w.x, w.y, w.z], up);
      const rate = d.kind === 'tread' ? 1.3 : 1.8;
      const k = d.kind === 'tread' ? share * (1 + P.prm.l * 0.6) * 1.6 : share * 2.2;
      // 照準へ向くジャイロがあるときは、キーを押していない間の向きはジャイロにまかせる
      if (s || (d.kind !== 'tread' && !m.facing)) body.addTorque(V(v3.mul(up, (s * rate * (o.speed || 1) - wy) * k)), true);
    }
    if (u || s) m.active.add(P.pi);
  }

  jointCtl(m, P, has, pressed) {
    const o = P.opt, k = P.key, j = P.joint, rev = P.d.jt === 'rev';
    const val = this.jointValue(P);
    P.val = val;
    const sp = (o.speed || 1) * (rev ? 2 : 1.6);
    const force = (rev ? 2600 : 4000) * (o.power || 1) * Math.sqrt(m.totalMass / 300 + 0.3);
    const lo = rev ? clamp(o.min ?? -90, -179, 0) * DEG : 0, hi = rev ? clamp(o.max ?? 90, 0, 179) * DEG : P.prm.stroke;
    const plus = has(k.plus), minus = has(k.minus);
    const pos = (target) => { j.configureMotorPosition(target, force * 2.5, force * 0.35); j.setMotorMaxForce(force); };
    const vel = (w) => { j.configureMotorVelocity(w, force * 3); j.setMotorMaxForce(force); };
    switch (o.mode) {
      case 'walk': {
        const mid = (lo + hi) / 2, amp = (hi - lo) / 2, rest0 = clamp(0, lo, hi);
        // 右がわ（-X）の関節は自動で半周ずらす（左右対称で作れば交互に歩く）
        const side = P.p.x[0] < -0.15 ? Math.PI : 0;
        const wave = mid + amp * Math.sin((m.gait || 0) + (o.phase || 0) * DEG + side);
        pos(rest0 + (wave - rest0) * (m.gaitAmp || 0));
        if (m.gaitAmp > 0.05) m.active.add(P.pi);
        break;
      }
      case 'aim': {
        if (!rev || !m.hasAim) { if (P.hold == null) P.hold = val; pos(P.hold); break; }
        const A = this.pose(P.body.body);
        const at = tf.point(A, P.anchor);
        const aL = q4.rot(q4.inv(A.q), v3.sub(m.aim, at));
        const ax = P.ax;
        let ref = [0, 0, 1];
        if (Math.abs(v3.dot(ref, ax)) > 0.9) ref = [0, 1, 0];
        const pr = (v) => v3.sub(v, v3.mul(ax, v3.dot(v, ax)));
        const r1 = pr(ref), a1 = pr(aL);
        if (v3.len(a1) < 0.3) { pos(clamp(val, lo, hi)); break; }
        const ang = Math.atan2(v3.dot(ax, v3.cross(r1, a1)), v3.dot(r1, a1));
        pos(clamp(ang, lo, hi));
        break;
      }
      case 'servo': pos(plus ? hi : minus ? lo : clamp(0, lo, hi)); break;
      case 'toggle': if (pressed(k.plus) || pressed(k.minus)) P.tgl = !P.tgl; pos(P.tgl ? hi : lo); break;
      case 'spin': vel(plus ? sp : minus ? -sp : 0); break;
      case 'auto': { const mid = (lo + hi) / 2, amp = (hi - lo) / 2; pos(mid + amp * Math.sin(this.t * sp * 1.2)); break; }
      case 'loop': vel(sp); break;
      default: // hold
        if (plus || minus) { vel(plus ? sp : -sp); P.hold = null; }
        else { if (P.hold == null) P.hold = val; pos(P.hold); }
    }
    if (plus || minus || o.mode === 'auto' || o.mode === 'loop') m.active.add(P.pi);
  }
  // 関節の今の値（回転は角度、ピストンはのび）
  jointValue(P) {
    const A = this.pose(P.body.body), B = this.pose((P.rotor || P.topBody).body);
    if (P.d.jt === 'pri') return v3.dot(q4.rot(q4.inv(A.q), v3.sub(B.p, A.p)), P.ax);
    return q4.twist(q4.mul(q4.inv(A.q), B.q), P.ax);
  }

  // ---------------------------------------------------------------- 武器
  enemyOf(m, o) { return o !== m && o.alive && (this.ff || m.team < 0 || o.team !== m.team); }
  aimDir(m, P, W) {
    const Wd = WEAPONS[P.d.w];
    const Wp = this.partWorld(P);
    const upv = q4.rot(Wp.q, [0, 1, 0]);
    if (P.d.turret) {
      const pivot = v3.add(Wp.p, v3.mul(upv, P.d.muzzle[1]));
      let dir = m.hasAim ? v3.norm(v3.sub(m.aim, pivot)) : q4.rot(Wp.q, [0, 0, 1]);
      const du = v3.dot(dir, upv);
      if (du < -0.2) dir = v3.norm(v3.add(dir, v3.mul(upv, -0.2 - du)));
      return { from: v3.add(pivot, v3.mul(dir, P.d.muzzle[2])), dir };
    }
    // 固定武器: 照準がつつの向きから 6° 以内なら、照準へまっすぐ（腕で狙う人型のため）
    const from = tf.point(Wp, P.d.muzzle), barrel = q4.rot(Wp.q, [0, 0, 1]);
    if (m.hasAim) {
      const to = v3.sub(m.aim, from), L = v3.len(to);
      if (L > 2) { const t = v3.mul(to, 1 / L); if (v3.dot(t, barrel) > Math.cos(6 * DEG)) return { from, dir: t }; }
    }
    return { from, dir: barrel };
    void Wd; void W;
  }
  fire(m, P, W) {
    const { from, dir } = this.aimDir(m, P, W);
    if (W.hitscan) {
      const hit = this.ray(from, dir, W.range, m, true);
      const end = hit ? v3.add(from, v3.mul(dir, hit.d)) : v3.add(from, v3.mul(dir, W.range));
      if (hit) this.hitCollider(hit.col, W.dmg, m, end);
      this.emit({ k: 'beam', a: from, b: end, w: P.d.w, m: m.id, pi: P.pi });
      return;
    }
    const sp = (W.spread || 0) * DEG;
    let d = dir;
    if (sp) { const r1 = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]; d = v3.norm(v3.add(dir, v3.mul(r1, sp * 2))); }
    const base = this.velAt(P.body.body, from);
    const s = { w: P.d.w, W, p: from, v: v3.add(v3.mul(d, W.speed), v3.mul(base, 0.6)), owner: m.id, life: W.life || W.range / W.speed + (W.homing ? 3 : 0.5), id: (this.nextShot = (this.nextShot || 0) + 1) };
    if (W.homing) {
      let best = null, bd = 0.82;
      for (const o of this.machines.values()) {
        if (!this.enemyOf(m, o)) continue;
        const c = A3(o.root.body.translation()), dd = v3.dot(v3.norm(v3.sub(c, from)), dir);
        if (dd > bd) { bd = dd; best = o; }
      }
      s.target = best && best.id;
    }
    this.shots.push(s);
    if (W.flame) { if (Math.random() < 0.3) this.emit({ k: 'shot', w: s.w, p: from, v: s.v, m: m.id }); }
    else this.emit({ k: 'shot', w: s.w, p: from, v: s.v, m: m.id, tg: s.target });
  }
  updateShots() {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i], W = s.W;
      s.life -= DT;
      if (W.homing && s.target != null) {
        const o = this.machines.get(s.target);
        if (o && o.alive) {
          const c = A3(o.root.body.translation());
          const want = v3.norm(v3.sub(c, s.p)), cur = v3.norm(s.v), sp = Math.min(W.maxSpeed, v3.len(s.v) + W.accel * DT);
          const k = Math.min(1, W.turn * DT);
          s.v = v3.mul(v3.norm(v3.lerp(cur, want, k)), sp);
        }
      } else if (W.accel) { const sp = Math.min(W.maxSpeed, v3.len(s.v) + W.accel * DT); s.v = v3.mul(v3.norm(s.v), sp); }
      if (W.grav) s.v[1] -= G * W.grav * DT;
      const step = v3.mul(s.v, DT), L = v3.len(step);
      const owner = this.machines.get(s.owner);
      const hit = L > 0 ? this.ray(s.p, v3.mul(step, 1 / L), L, owner, true) : null;
      if (hit) {
        const at = v3.add(s.p, v3.mul(step, hit.d / L));
        this.impact(s, at, hit.col, owner);
        this.shots.splice(i, 1);
        continue;
      }
      s.p = v3.add(s.p, step);
      if (s.life <= 0) { if (W.splash) this.impact(s, s.p, null, owner); this.shots.splice(i, 1); }
    }
  }
  impact(s, at, col, owner) {
    const W = s.W;
    if (W.splash) {
      this.splash(at, W.splash, W.dmg, owner, col);
      this.emit({ k: 'boom', p: at, r: W.splash, w: s.w });
    } else {
      if (col) this.hitCollider(col, W.dmg, owner, at);
      this.emit({ k: 'spark', p: at, w: s.w });
    }
  }
  hitCollider(col, dmg, by, at) {
    const cp = this.colPart.get(col.handle);
    if (!cp) return;
    const m = this.machines.get(cp.m);
    if (!m || !m.alive) return;
    if (by && !this.enemyOf(by, m) && by !== m) return;
    // 押す力
    const P = m.parts[cp.pi];
    const b = col.parent();
    if (b && at && by) { const dir = v3.norm(v3.sub(at, A3(by.root.body.translation()))); b.applyImpulseAtPoint(V(v3.mul(dir, dmg * 2.2)), V(at), true); }
    this.damage(m, P, dmg, by);
  }
  splash(at, r, dmg, by, direct) {
    const R = this.R, hitParts = new Map();
    this.world.intersectionsWithShape(V(at), { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(r), (c) => {
      const cp = this.colPart.get(c.handle);
      if (!cp) return true;
      const m = this.machines.get(cp.m);
      if (!m || !m.alive || (by && by !== m && !this.enemyOf(by, m)) || m === by) return true;
      const cpos = A3(c.translation());
      const dd = v3.dist(cpos, at);
      const f = c === direct ? 1 : clamp(1 - dd / (r + 0.5), 0.15, 0.85);
      const key = cp.m + ':' + cp.pi;
      if (!hitParts.has(key) || hitParts.get(key).f < f) hitParts.set(key, { m, P: m.parts[cp.pi], f, b: c.parent(), cpos });
      return true;
    });
    // 押してから傷める（傷めると当たり判定が消えることがある）
    const per = new Set();
    for (const h of hitParts.values()) {
      if (h.b && !per.has(h.b.handle)) { per.add(h.b.handle); const dir = v3.norm(v3.sub(h.cpos, at)); h.b.applyImpulseAtPoint(V(v3.mul(v3.add(dir, [0, 0.5, 0]), dmg * 6)), V(at), true); }
    }
    for (const h of hitParts.values()) this.damage(h.m, h.P, dmg * h.f, by);
  }
  melee(m, P, W) {
    const R = this.R;
    const Wp = this.partWorld(P);
    let center, shape;
    if (P.d.w === 'drill') { center = tf.point(Wp, [0, 0, P.prm.len / 2 + W.reach / 2]); shape = new R.Cuboid(0.28, 0.28, W.reach); }
    else if (P.d.w === 'saber') { center = tf.point(Wp, [0, 0, 0.22 + P.prm.len / 2]); shape = new R.Cuboid(0.14, 0.14, P.prm.len / 2); }
    else { center = Wp.p; shape = new R.Cylinder(0.12, P.prm.r + W.reach); }
    const rot = P.d.w === 'saw' ? q4.mul(Wp.q, q4.axis([0, 0, 1], Math.PI / 2)) : Wp.q;
    const seen = new Map();
    this.world.intersectionsWithShape(V(center), Q(rot), shape, (c) => {
      const cp = this.colPart.get(c.handle);
      if (!cp || cp.m === m.id || seen.has(cp.m + ':' + cp.pi)) return true;
      const o = this.machines.get(cp.m);
      if (!o || !this.enemyOf(m, o)) return true;
      seen.set(cp.m + ':' + cp.pi, { o, pi: cp.pi, at: A3(c.translation()) });
      return true;
    });
    for (const h of seen.values()) {
      if (Math.random() < 0.25) this.emit({ k: 'spark', p: h.at, w: P.d.w });
      this.damage(h.o, h.o.parts[h.pi], W.dps * DT, m);
    }
  }

  // ---------------------------------------------------------------- ダメージ・こわれる・ちぎれる
  damage(m, P, dmg, by) {
    if (!P || !P.alive || !m.alive) return;
    dmg *= 1 - (m.shield || 0);
    P.hp -= dmg;
    if (by && by !== m) m.lastHit = { by: by.id, t: this.t };
    this.emit({ k: 'hit', m: m.id, pi: P.pi, f: Math.max(0, P.hp / P.max), by: by ? by.id : null });
    if (P.hp <= 0) this.breakPart(m, P, by);
  }
  breakPart(m, P, by) {
    P.alive = false;
    const at = this.partWorld(P).p;
    for (const c of P.cols) { this.colPart.delete(c.col.handle); if (this.world.getCollider(c.col.handle)) this.world.removeCollider(c.col, true); }
    P.cols = [];
    if (P.joint) { try { this.world.removeImpulseJoint(P.joint, true); } catch { /* もうない */ } P.joint = null; }
    for (const L of m.links) if (L.pi === P.pi) L.dead = true;
    if (P.wi != null) this.dropWheel(m, P);
    this.emit({ k: 'break', m: m.id, pi: P.pi, p: at });
    if (P.d.kind === 'core') { this.kill(m, by ? by.id : null, 'core'); return; }
    this.reconnect(m);
  }
  // コアから届かなくなったパーツを外す（ちぎれる）
  reconnect(m) {
    const an = m.an, alive = (pi) => m.parts[pi].alive;
    const seen = new Set([an.coreNode]), st = [an.coreNode];
    const adj = new Map();
    const link = (a, b) => { if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []); adj.get(a).push(b); adj.get(b).push(a); };
    for (const [a, b] of an.edges) link(a, b);
    for (const j of an.joints) link(j.nb, j.nt);
    while (st.length) {
      const i = st.pop();
      if (!alive(an.nodes[i].pi)) continue;
      for (const k of adj.get(i) || []) {
        if (seen.has(k) || !alive(an.nodes[k].pi)) continue;
        // 関節の内側の線は、関節が生きている間だけ通る
        if (an.nodes[k].pi === an.nodes[i].pi && !m.parts[an.nodes[k].pi].joint && m.parts[an.nodes[k].pi].d.kind === 'joint') continue;
        seen.add(k); st.push(k);
      }
    }
    const lost = new Set();
    an.nodes.forEach((n, i) => { if (alive(n.pi) && !seen.has(i)) lost.add(n.pi); });
    // 関節パーツは土台か先のどちらかが届いていれば残る
    for (const pi of [...lost]) {
      const P = m.parts[pi];
      if (P.d.kind === 'joint' && an.nodes.some((n, i) => n.pi === pi && seen.has(i))) lost.delete(pi);
    }
    if (!lost.size) return;
    // 物体ごとに分けて破片にする
    const byBody = new Map();
    for (const pi of lost) {
      const P = m.parts[pi];
      for (const c of P.cols) { if (!byBody.has(c.body)) byBody.set(c.body, new Set()); byBody.get(c.body).add(pi); }
      if (P.joint) { try { this.world.removeImpulseJoint(P.joint, true); } catch { /* */ } P.joint = null; }
      for (const L of m.links) if (L.pi === pi) L.dead = true;
      if (P.wi != null) this.dropWheel(m, P);
    }
    for (const [body, set] of byBody) this.toDebris(m, body, [...set], false);
    for (const pi of lost) m.parts[pi].alive = false;
    m.totalMass = m.parts.reduce((a, P) => a + (P.alive ? P.mass : 0), 0);
    m.legs = m.parts.filter((P) => P.alive && P.d.kind === 'leg').length;
    m.hovers = m.parts.filter((P) => P.alive && P.d.kind === 'hover').length;
    m.gyros = m.parts.filter((P) => P.alive && P.d.kind === 'gyro').length;
    m.drivers = m.parts.filter((P) => P.alive && (P.d.kind === 'tread' || P.d.kind === 'leg' || P.d.kind === 'hover' || P.wi != null)).length;
    m.wheels = m.parts.filter((P) => P.alive && P.wi != null).length;
  }
  dropWheel(m, P) {
    const C = P.ctrlBody && P.ctrlBody.ctrl;
    if (C) { C.setWheelEngineForce(P.wi, 0); C.setWheelSuspensionRestLength(P.wi, 0); C.setWheelRadius(P.wi, 0.01); C.setWheelMaxSuspensionTravel(P.wi, 0); C.setWheelMaxSuspensionForce(P.wi, 0); }
    P.wi = null;
    m.wheels = m.parts.filter((x) => x.alive && x.wi != null).length;
  }
  // ある物体の、あるパーツたちの当たり判定を、新しい破片の物体へ移す（whole: 物体ごと破片に）
  toDebris(m, B, pis, whole) {
    const R = this.R, W = this.world;
    const ps = this.pose(B.body), lv = B.body.linvel(), av = B.body.angvel();
    let body;
    if (B.ctrl && (whole || !B.parts.size)) { this.world.removeVehicleController(B.ctrl); B.ctrl = null; }
    if (whole) {
      body = B.body;
      m.bodies = m.bodies.filter((x) => x !== B);
      for (const L of m.links) if (L.parentB === B || L.childB === B) L.dead = true;
    } else {
      body = W.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...ps.p).setRotation(Q(ps.q)).setLinvel(lv.x, lv.y + 2, lv.z).setAngvel({ x: av.x + (Math.random() - 0.5) * 3, y: av.y, z: av.z + (Math.random() - 0.5) * 3 }));
    }
    const g = grp(1 << DEBRIS_BIT, (1 << WORLD_BIT) | 0x3ff);
    const parts = [];
    for (const pi of pis) {
      const P = m.parts[pi];
      parts.push(pi);
      if (whole) { for (let k = 0; k < body.numColliders(); k++) { const c = body.collider(k); c.setCollisionGroups(g); this.colPart.delete(c.handle); } continue; }
      for (const c of P.cols.filter((c) => c.body === B)) {
        this.colPart.delete(c.col.handle);
        W.removeCollider(c.col, true);
        let d = c.spec.s === 'box' ? R.ColliderDesc.cuboid(...c.spec.h.map((x) => Math.max(0.02, x))) : c.spec.s === 'cyl' ? R.ColliderDesc.cylinder(Math.max(0.02, c.spec.hh), c.spec.r) : R.ColliderDesc.ball(c.spec.r);
        d = d.setTranslation(...c.lp).setRotation(Q(c.lq)).setMass(c.mass).setCollisionGroups(g).setFriction(0.8);
        W.createCollider(d, body);
      }
      P.cols = P.cols.filter((c) => c.body !== B);
    }
    if (!whole) {
      for (const pi of pis) B.parts.delete(pi);
      if (!B.parts.size || B.body.numColliders() === 0) {
        // 空になった物体は消す（関節もいっしょに消える）
        if (B.ctrl) { this.world.removeVehicleController(B.ctrl); B.ctrl = null; }
        W.removeRigidBody(B.body);
        m.bodies = m.bodies.filter((x) => x !== B);
        for (const L of m.links) if (L.parentB === B || L.childB === B) L.dead = true;
      }
    }
    if (!body.numColliders()) { W.removeRigidBody(body);  return; }
    const id = this.nextDebris++;
    this.debris.push({ id, body, life: 9 + Math.random() * 3, m: m.id, parts });
    
    this.emit({ k: 'debris', d: id, m: m.id, parts, ...this.pose(body) });
  }
  kill(m, byId, why) {
    if (!m.alive) return;
    const at = A3(m.root.body.translation());
    // 全部ばらばらに
    const all = m.parts.filter((P) => P.alive).map((P) => P.pi);
    for (const P of m.parts) if (P.joint) { try { this.world.removeImpulseJoint(P.joint, true); } catch { /* */ } P.joint = null; }
    for (const B of [...m.bodies]) {
      const pis = [...B.parts].filter((pi) => all.includes(pi));
      if (pis.length) this.toDebris(m, B, pis, true); else { this.world.removeRigidBody(B.body); }
    }
    for (const P of m.parts) P.alive = false;
    m.bodies = []; m.links = [];
    m.alive = false;
    m.deaths++;
    m.respawnT = 5;
    const by = byId != null ? this.machines.get(byId) : null;
    if (by && by !== m) by.score++;
    this.emit({ k: 'die', m: m.id, by: by ? by.id : null, why, p: at });
  }

  // ---------------------------------------------------------------- 状態（見た目・通信）
  // マシンごと: 根もとの姿勢＋関節の値（fk の順）＋動いているパーツ＋照準
  state() {
    const ms = [];
    for (const m of this.machines.values()) {
      if (!m.alive) { ms.push({ id: m.id, alive: false }); continue; }
      const root = this.pose(m.root.body);
      const j = [];
      for (const L of m.links) {
        if (L.dead) continue;
        const A = this.pose(L.parentB.body), B = this.pose(L.childB.body);
        j.push([L.pi, L.type === 'pri' ? v3.dot(q4.rot(q4.inv(A.q), v3.sub(B.p, A.p)), L.ax) : q4.twist(q4.mul(q4.inv(A.q), B.q), L.ax)]);
      }
      const w = [];
      for (const B of m.bodies) if (B.ctrl) for (const P of B.wheels) if (P.wi != null) w.push([P.pi, B.ctrl.wheelRotation(P.wi) || 0, B.ctrl.wheelSuspensionLength(P.wi) ?? 0.3, B.ctrl.wheelSteering(P.wi) || 0]);
      ms.push({ id: m.id, alive: true, root, j, w, act: [...m.active], aim: m.aim, v: A3(m.root.body.linvel()) });
    }
    const db = this.debris.map((d) => ({ id: d.id, ...this.pose(d.body) }));
    // 誘導弾・ロケットの位置（ほかの画面は追いかけ方を計算できないので）
    const sh = this.shots.filter((s) => s.W.homing || s.W.accel).map((s) => [s.id, s.w, ...s.p, ...s.v]);
    return { t: this.t, ms, db, sh };
  }
}

// 根もとの姿勢と関節の値から、物体（キー）ごとの姿勢を出す（ホストもほかの画面も同じ計算）
// tree: structure().tree、jv: Map(パーツ番号 → 値)。値がない関節の先は出さない（ちぎれた）
export function fkPoses(rootKey, root, tree, jv) {
  const out = new Map([[rootKey, root]]);
  for (const L of tree) {
    const P = out.get(L.parent);
    if (!P || !jv.has(L.pi)) continue;
    const v = jv.get(L.pi);
    let rel;
    if (L.type === 'pri') rel = { p: v3.mul(L.ax, v), q: [0, 0, 0, 1] };
    else { const r = q4.axis(L.ax, v); rel = { p: v3.sub(L.anchor, q4.rot(r, L.anchor)), q: r }; }
    out.set(L.child, tf.mul(P, rel));
  }
  return out;
}
