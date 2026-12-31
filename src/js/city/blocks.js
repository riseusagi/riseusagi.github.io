// 折れて落ちるビルの塊の物理。塊どうし・残っている建物・地面に当たって倒れ、転がる（重さは体積 m³ をそのまま使う）。
// モビルスーツは「出せる力に上限のある箱」としてこの世界に入る: 上限までなら塊を支え、超えると押し負ける
import * as THREE from 'three';
import { World, Body, boxInertia, boxBox, BB } from './physics.js';
import { heightAt } from './world.js';

const V = THREE.Vector3, G = 9.81;
const SOFT = 2.2; // 強くぶつかったときの柔らかさ: はね返らず、つぶれながら めり込んで止まる
const _v = new V(), _g = { h: 0, nx: 0, ny: 1, nz: 0 };

export class BlockWorld extends World {
  constructor(chunks) {
    super({ ground: (x, z) => { _g.h = heightAt(x, z); return _g; }, queryStatics: (a, b, c, d, e, f, cb) => chunks.queryStatics(a, b, c, d, e, f, (s) => { if (s.building) cb(s); }) });
    this.iterations = 12; this.dt = 1 / 90; this.onStatic = this.onGround = this.onCrash = null;
  }
  step(dt) {
    this.dt = dt;
    for (const b of this.bodies) if (b.F && !b.kinematic) { if (b.sleeping) { b.v.set(0, 0, 0); b.w.set(0, 0, 0); } else this.drive(b, b.F); }
    super.step(dt);
    for (let k = 0; k < this.nc; k++) { const c = this.pool[k], m = c.a.ms ? c.a : c.b && c.b.ms ? c.b : null; if (m) m.load += c.jn / dt / G; }
  }
  // 折れ目のふちを軸に倒れている間: 折れ目の側へ倒す力（残った柱がつぶれていく分）
  drive(b, F) {
    if (!F.hinge) return;
    b.localToWorld(F.hl.x, F.hl.y, F.hl.z, _v);
    if (F.a > 0.6 || _v.distanceTo(F.hp) > 1.6) { F.hinge = false; return; }
    const L = (b.pos.x - F.hp.x) * F.dx + (b.pos.z - F.hp.z) * F.dz, t = b.mass * G * (Math.max(0, -L) + F.H * 0.08);
    b.t.x += F.ax.x * t; b.t.z += F.ax.z * t;
  }
  staticContacts(b) {
    const F = b.F; if (!F) return;
    F.leanT = F.lean2 && this.time - F.held > 0.4 ? (F.leanT || 0) + this.dt : 0; F.lean2 = false; // もたれている時間: 重みで相手が少しずつくだける
    if (F.hinge) for (const s of [1, -1]) {
      const c = this.contact(); c.a = b; c.n.set(0, 1, 0); c.depth = 0; c.mu = 4; c.e = 0; c.isStatic = true;
      c.p.set(F.hp.x + F.ax.x * F.wd * 0.35 * s, F.hp.y, F.hp.z + F.ax.z * F.wd * 0.35 * s);
    }
    this.queryStatics(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, (s) => {
      for (const sh of b.shapes) for (const part of s.pcs || [s]) {
        const n = boxBox(sh.wc, b.ax, sh.h, part.c, part.ax, part.h); if (!n) continue;
        let vn = 0, kb = 0;
        for (let k = 0; k < n; k++) { const p = BB.pts[k]; b.velAt(p.x, p.y, p.z, _v); const u = _v.x * BB.nx + _v.y * BB.ny + _v.z * BB.nz; if (u < vn) { vn = u; kb = k; } }
        const hard = vn < -4.5; // 強くぶつかった: 相手の建物がくだけて、勢いの一部だけを受け止める
        for (let k = 0; k < n; k++) {
          const c = this.contact(); c.a = b; c.p.copy(BB.pts[k]); c.n.set(BB.nx, BB.ny, BB.nz);
          c.depth = hard ? 0 : BB.depth[k]; c.mu = 0.6; c.e = 0; c.isStatic = true;
          if (hard) c.max = b.mass * -vn * SOFT * this.dt / n; else if (c.depth > 0.5) c.depth = 0; // めり込んだ所は押し返さない
        }
        let deep = 0; for (let k = 0; k < n; k++) if (BB.depth[k] > deep) { deep = BB.depth[k]; if (!hard) kb = k; }
        const lean = !F.W.sts.includes(s) && F.a > 0.08; if (lean) F.lean2 = true;
        if ((hard || (deep > 1.8 && !F.hinge) || (lean && F.leanT > 0.7)) && this.onStatic) { F.leanT = 0; this.onStatic(F, BB.pts[kb], Math.max(-vn, 6), -vn); } // ゆっくりでも深くめり込んだら、相手がくだける
      }
    });
  }
  groundContacts(b) {
    if (!b.F) return;
    const n0 = this.nc; super.groundContacts(b);
    let sp = 0, q = null; const n = this.nc - n0;
    for (let k = n0; k < this.nc; k++) { const c = this.pool[k], p = c.p; b.velAt(p.x, p.y, p.z, _v); if (-_v.y > sp) { sp = -_v.y; q = p; } if (_v.y < -6) { c.max = b.mass * -_v.y * SOFT * 2 * this.dt / n; c.depth = 0; } else if (c.depth > 0.5) c.depth = 0.05; }
    if (this.nc > n0) b.F.touch = true;
    if (sp > 3 && this.onGround) this.onGround(b.F, q, sp);
  }
  bodyContacts(a, b) {
    const m = a.ms ? a : b.ms ? b : null, o = m === a ? b : a;
    if (m && (o.ms || !o.F || (m.skipT > 0 && m.skip === o.F))) return;
    const n0 = this.nc, sa = a.sleeping, sb = b.sleeping; super.bodyContacts(a, b);
    const n = this.nc - n0; if (!n) return;
    // 止まっている塊は、速い物がぶつかったときだけ起こす（ゆっくり触れているだけなら動かない台として扱う）
    if (sa && b.v.lengthSq() < 1) a.sleeping = true;
    if (sb && a.v.lengthSq() < 1) b.sleeping = true;
    if (m) {
      const sg = m === a ? 1 : -1;
      // 塊の上に立っている（足もとで当たっていて、上へ押される向き）: 乗った重さだけをかける
      let up = 0, low = 0; for (let k = n0; k < this.nc; k++) { up += this.pool[k].n.y * sg / n; low += this.pool[k].p.y / n; }
      if (up > 0.45 && low < m.pos.y) {
        for (let k = n0; k < this.nc; k++) { const c = this.pool[k]; m.sp = Math.max(m.sp, c.depth); c.max = 400 * G * this.dt / n; c.mu = 0; c.e = 0; c.depth = 0; }
        m.stand = o.F; return;
      }
      for (let k = n0; k < this.nc; k++) {
        const c = this.pool[k]; c.max = m.cap * G * this.dt / n; c.mu = 0.9; c.e = 0;
        if (c.depth > m.pen) { m.pen = c.depth; m.pn.copy(c.n).multiplyScalar(sg); m.pp.copy(c.p); }
        c.depth = (m.sl || 0) < 0.8 ? Math.max(0, c.depth - 0.38) : 0; // 力に余裕があれば塊を押し戻す。足りなければ wreck.js でモビルスーツの側が下がる
      }
      m.F = o.F; o.F.held = this.time;
      return;
    }
    const c = this.pool[n0]; this.relVel2(a, b, c.p);
    const vn = -_v.dot(c.n);
    // はね返らず、互いにつぶれながら めり込む
    const mu = a.mass * b.mass / (a.mass + b.mass);
    for (let k = n0; k < this.nc; k++) { const c = this.pool[k]; c.e = 0; if (vn > 3.5) { c.max = mu * vn * SOFT * this.dt / n; c.depth = 0; } else if (c.depth > 0.5) c.depth = 0; }
    if (vn > 4 && this.onCrash) this.onCrash(a.F, b.F, c.p, vn);
  }
  relVel2(a, b, p) { b.velAt(p.x, p.y, p.z, _v); const x = _v.x, y = _v.y, z = _v.z; a.velAt(p.x, p.y, p.z, _v); _v.x -= x; _v.y -= y; _v.z -= z; }
}

// boxes: [{ c: 世界の中心, h: [x, y, z], yaw }] から剛体を作る。yaw: 体の向き
export function blockBody(boxes, yaw) {
  let M = 0; const o = new V();
  for (const b of boxes) { b.m = 8 * b.h[0] * b.h[1] * b.h[2] * (b.d || 1); M += b.m; o.addScaledVector(b.c, b.m); }
  o.multiplyScalar(1 / M);
  const q = new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), yaw), qi = q.clone().invert(), I = new V(), shapes = [];
  for (const b of boxes) {
    const c = b.c.clone().sub(o).applyQuaternion(qi), r = b.yaw - yaw, C = Math.abs(Math.cos(r)), S = Math.abs(Math.sin(r)), k = C > 0.98 || S > 0.98 ? 1 : 0.85;
    const h = new V((C * b.h[0] + S * b.h[2]) * k, b.h[1], (S * b.h[0] + C * b.h[2]) * k), i = boxInertia(b.m, h.x, h.y, h.z);
    I.x += i.x + b.m * (c.y * c.y + c.z * c.z); I.y += i.y + b.m * (c.x * c.x + c.z * c.z); I.z += i.z + b.m * (c.x * c.x + c.y * c.y);
    shapes.push({ c, h });
  }
  const mk = () => { const b = new Body({ mass: M, shapes, inertia: I, friction: 0.75, restitution: 0, kind: 'block' }); b.vMax = 60; b.setPose(o, q); return b; };
  return { body: mk(), ghost: mk(), q0i: qi, com: o };
}
export function msBody() {
  const b = new Body({ mass: 1, shapes: [{ c: new V(), h: new V(1, 1, 1), ground: false }], inertia: new V(1, 1, 1), friction: 0.9, restitution: 0, kind: 'ms' });
  b.setKinematic(); b.ms = true; b.cap = 1; b.load = 0; b.pen = 0; b.pn = new V(); b.pp = new V(); b.F = null; b.skip = null; b.skipT = 0; b.stand = null; b.sp = 0; b.squat = 0; b.k = 0; b.last = null;
  return b;
}
