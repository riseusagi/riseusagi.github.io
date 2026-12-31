// 自作の剛体物理: 箱の合成形状、地形（高さ関数）・静的な箱・剛体どうしの衝突、逐次インパルス＋分離インパルス
import * as THREE from 'three';

const V = THREE.Vector3;
const GRAV = -9.81;

export class Body {
  constructor({ mass, shapes, inertia, friction = 0.5, restitution = 0.12, canSleep = false, kind = 'prop' }) {
    this.mass = mass; this.invMass = 1 / mass;
    this.shapes = shapes.map((s) => ({ c: s.c.clone(), h: [s.h.x, s.h.y, s.h.z], wc: new V(), ground: s.ground !== false }));
    this.invI = [1 / inertia.x, 1 / inertia.y, 1 / inertia.z];
    this.pos = new V(); this.q = new THREE.Quaternion(); this.v = new V(); this.w = new V();
    this.vp = new V(); this.wp = new V();
    this.f = new V(); this.t = new V();
    this.ax = [new V(1, 0, 0), new V(0, 1, 0), new V(0, 0, 1)];
    this.Iw = new Float64Array(9);
    this.min = new V(); this.max = new V();
    this.friction = friction; this.restitution = restitution;
    this.canSleep = canSleep; this.sleeping = false; this.sleepT = 0;
    this.kind = kind;
    this.prevPos = new V(); this.prevQ = new THREE.Quaternion();
    this.impact = 0; this.impactP = new V(); this.impactN = new V(); this.impactOther = null; this.impactStatic = false;
    this.scrape = 0; this.scrapeP = new V();
    this.groundH = 0;
    this.userData = null;
    this.ignore = null; this.ignoreT = 0;   // 一時的に当たらない相手
  }
  // 動かない（ほかの体を押すだけ）: オンラインのほかの人の車の影など。位置は外から決める。
  // net: 重さは本物のまま当たりを解き（ぶつけた側が本物どおりにはね返る）、受けた力を netJ に記録する（持ち主へ送る）。
  //      めり込みの押し戻しだけは動かない体として扱う（影は自分では動けないので）
  setKinematic(net = false) {
    this.kinematic = true;
    if (net) { this.netRec = true; this.netJ = new V(); this.netP = new V(); this.netW = 0; }
    else { this.invMass = 0; this.invI = [0, 0, 0]; }
    this.updateDerived();
  }
  setPose(p, q) { this.pos.copy(p); this.q.copy(q); this.prevPos.copy(p); this.prevQ.copy(q); this.updateDerived(); }
  updateDerived() {
    const { x, y, z, w } = this.q;
    const a = this.ax;
    a[0].set(1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y));
    a[1].set(2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x));
    a[2].set(2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y));
    const I = this.Iw, iv = this.invI;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      I[i * 3 + j] = a[0].getComponent(i) * iv[0] * a[0].getComponent(j) + a[1].getComponent(i) * iv[1] * a[1].getComponent(j) + a[2].getComponent(i) * iv[2] * a[2].getComponent(j);
    }
    let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
    for (const s of this.shapes) {
      s.wc.set(this.pos.x + a[0].x * s.c.x + a[1].x * s.c.y + a[2].x * s.c.z,
        this.pos.y + a[0].y * s.c.x + a[1].y * s.c.y + a[2].y * s.c.z,
        this.pos.z + a[0].z * s.c.x + a[1].z * s.c.y + a[2].z * s.c.z);
      const h = s.h;
      const ex = Math.abs(a[0].x) * h[0] + Math.abs(a[1].x) * h[1] + Math.abs(a[2].x) * h[2];
      const ey = Math.abs(a[0].y) * h[0] + Math.abs(a[1].y) * h[1] + Math.abs(a[2].y) * h[2];
      const ez = Math.abs(a[0].z) * h[0] + Math.abs(a[1].z) * h[1] + Math.abs(a[2].z) * h[2];
      mnx = Math.min(mnx, s.wc.x - ex); mxx = Math.max(mxx, s.wc.x + ex);
      mny = Math.min(mny, s.wc.y - ey); mxy = Math.max(mxy, s.wc.y + ey);
      mnz = Math.min(mnz, s.wc.z - ez); mxz = Math.max(mxz, s.wc.z + ez);
    }
    this.min.set(mnx, mny, mnz); this.max.set(mxx, mxy, mxz);
  }
  mulIw(x, y, z, out) {
    const I = this.Iw;
    out.set(I[0] * x + I[1] * y + I[2] * z, I[3] * x + I[4] * y + I[5] * z, I[6] * x + I[7] * y + I[8] * z);
    return out;
  }
  // r: 重心からの腕、J: インパルス
  applyImpulse(jx, jy, jz, rx, ry, rz) {
    const m = this.invMass;
    this.v.x += jx * m; this.v.y += jy * m; this.v.z += jz * m;
    const cx = ry * jz - rz * jy, cy = rz * jx - rx * jz, cz = rx * jy - ry * jx;
    const I = this.Iw;
    this.w.x += I[0] * cx + I[1] * cy + I[2] * cz; this.w.y += I[3] * cx + I[4] * cy + I[5] * cz; this.w.z += I[6] * cx + I[7] * cy + I[8] * cz;
  }
  applyPseudo(jx, jy, jz, rx, ry, rz) {
    const m = this.invMass;
    this.vp.x += jx * m; this.vp.y += jy * m; this.vp.z += jz * m;
    const cx = ry * jz - rz * jy, cy = rz * jx - rx * jz, cz = rx * jy - ry * jx;
    const I = this.Iw;
    this.wp.x += I[0] * cx + I[1] * cy + I[2] * cz; this.wp.y += I[3] * cx + I[4] * cy + I[5] * cz; this.wp.z += I[6] * cx + I[7] * cy + I[8] * cz;
  }
  addForceAtPoint(fx, fy, fz, px, py, pz) {
    this.f.x += fx; this.f.y += fy; this.f.z += fz;
    const rx = px - this.pos.x, ry = py - this.pos.y, rz = pz - this.pos.z;
    this.t.x += ry * fz - rz * fy; this.t.y += rz * fx - rx * fz; this.t.z += rx * fy - ry * fx;
  }
  velAt(px, py, pz, out) {
    const rx = px - this.pos.x, ry = py - this.pos.y, rz = pz - this.pos.z, w = this.w;
    return out.set(this.v.x + w.y * rz - w.z * ry, this.v.y + w.z * rx - w.x * rz, this.v.z + w.x * ry - w.y * rx);
  }
  localToWorld(lx, ly, lz, out) {
    const a = this.ax;
    return out.set(this.pos.x + a[0].x * lx + a[1].x * ly + a[2].x * lz, this.pos.y + a[0].y * lx + a[1].y * ly + a[2].y * lz, this.pos.z + a[0].z * lx + a[1].z * ly + a[2].z * lz);
  }
  wake() { this.sleeping = false; this.sleepT = 0; }
}

export function boxInertia(m, hx, hy, hz, k = 1) {
  return new V(m / 3 * (hy * hy + hz * hz) * k, m / 3 * (hx * hx + hz * hz) * k, m / 3 * (hx * hx + hy * hy) * k);
}

// ---------------------------------------------------------------- 箱 vs 箱（SAT ＋ クリッピング）
export const BB = { nx: 0, ny: 0, nz: 0, count: 0, pts: Array.from({ length: 8 }, () => new V()), depth: new Float64Array(8) };
const _R = new Float64Array(9), _AR = new Float64Array(9), _t = new Float64Array(3);
const polyA = Array.from({ length: 10 }, () => new V()), polyB = Array.from({ length: 10 }, () => new V());
const _a = new V(), _b = new V(), _c = new V(), _d = new V();

function clip(inp, nIn, out, nx, ny, nz, dist) {
  let n = 0;
  for (let k = 0; k < nIn; k++) {
    const A = inp[k], B = inp[(k + 1) % nIn];
    const da = nx * A.x + ny * A.y + nz * A.z - dist, db = nx * B.x + ny * B.y + nz * B.z - dist;
    if (da <= 0) out[n++].copy(A);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) out[n++].lerpVectors(A, B, da / (da - db));
    if (n >= 9) break;
  }
  return n;
}

// 参照面（ref の軸 ri、外向き法線 = sgn*uR[ri]）に対して inc の面をクリップ
function faceContacts(cR, uR, eR, ri, sgn, cI, uI, eI, flip) {
  const rnx = uR[ri].x * sgn, rny = uR[ri].y * sgn, rnz = uR[ri].z * sgn;
  let jb = 0, md = -1, sb = 1;
  for (let j = 0; j < 3; j++) {
    const d = uI[j].x * rnx + uI[j].y * rny + uI[j].z * rnz;
    if (Math.abs(d) > md) { md = Math.abs(d); jb = j; sb = d > 0 ? -1 : 1; }
  }
  const j1 = (jb + 1) % 3, j2 = (jb + 2) % 3;
  const fc = _a.copy(cI).addScaledVector(uI[jb], sb * eI[jb]);
  const u1 = uI[j1], u2 = uI[j2], e1 = eI[j1], e2 = eI[j2];
  polyA[0].copy(fc).addScaledVector(u1, e1).addScaledVector(u2, e2);
  polyA[1].copy(fc).addScaledVector(u1, -e1).addScaledVector(u2, e2);
  polyA[2].copy(fc).addScaledVector(u1, -e1).addScaledVector(u2, -e2);
  polyA[3].copy(fc).addScaledVector(u1, e1).addScaledVector(u2, -e2);
  let n = 4, inp = polyA, out = polyB;
  const i1 = (ri + 1) % 3, i2 = (ri + 2) % 3;
  for (const k of [i1, i2]) {
    const u = uR[k], c = u.x * cR.x + u.y * cR.y + u.z * cR.z;
    n = clip(inp, n, out, u.x, u.y, u.z, c + eR[k]); [inp, out] = [out, inp]; if (!n) return 0;
    n = clip(inp, n, out, -u.x, -u.y, -u.z, -c + eR[k]); [inp, out] = [out, inp]; if (!n) return 0;
  }
  let cnt = 0;
  for (let k = 0; k < n && cnt < 8; k++) {
    const p = inp[k];
    const s = rnx * (p.x - cR.x) + rny * (p.y - cR.y) + rnz * (p.z - cR.z);
    const pen = eR[ri] - s;
    if (pen > 0) {
      BB.pts[cnt].set(p.x + rnx * pen * 0.5, p.y + rny * pen * 0.5, p.z + rnz * pen * 0.5);
      BB.depth[cnt] = pen; cnt++;
    }
  }
  // flip=false: 参照面は A（法線 B→A は -refN）, flip=true: 参照面は B（法線 = refN）
  if (flip) { BB.nx = rnx; BB.ny = rny; BB.nz = rnz; } else { BB.nx = -rnx; BB.ny = -rny; BB.nz = -rnz; }
  BB.count = cnt;
  return cnt;
}

export function boxBox(cA, uA, eA, cB, uB, eB) {
  const Tx = cB.x - cA.x, Ty = cB.y - cA.y, Tz = cB.z - cA.z;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) { const r = uA[i].x * uB[j].x + uA[i].y * uB[j].y + uA[i].z * uB[j].z; _R[i * 3 + j] = r; _AR[i * 3 + j] = Math.abs(r) + 1e-6; }
    _t[i] = Tx * uA[i].x + Ty * uA[i].y + Tz * uA[i].z;
  }
  let minPen = Infinity, best = -1, sign = 1, axx = 0, axy = 0, axz = 0;
  for (let i = 0; i < 3; i++) {
    const rb = eB[0] * _AR[i * 3] + eB[1] * _AR[i * 3 + 1] + eB[2] * _AR[i * 3 + 2];
    const pen = eA[i] + rb - Math.abs(_t[i]);
    if (pen < 0) return 0;
    if (pen < minPen) { minPen = pen; best = i; sign = _t[i] > 0 ? 1 : -1; }
  }
  for (let j = 0; j < 3; j++) {
    const tb = Tx * uB[j].x + Ty * uB[j].y + Tz * uB[j].z;
    const ra = eA[0] * _AR[j] + eA[1] * _AR[3 + j] + eA[2] * _AR[6 + j];
    const pen = ra + eB[j] - Math.abs(tb);
    if (pen < 0) return 0;
    if (pen < minPen * 0.999) { minPen = pen; best = 3 + j; sign = tb > 0 ? 1 : -1; }
  }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const ux = uA[i].y * uB[j].z - uA[i].z * uB[j].y, uy = uA[i].z * uB[j].x - uA[i].x * uB[j].z, uz = uA[i].x * uB[j].y - uA[i].y * uB[j].x;
    const len = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (len < 1e-3) continue;
    const i1 = (i + 1) % 3, i2 = (i + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3;
    const ra = eA[i1] * _AR[i2 * 3 + j] + eA[i2] * _AR[i1 * 3 + j];
    const rb = eB[j1] * _AR[i * 3 + j2] + eB[j2] * _AR[i * 3 + j1];
    const tl = _t[i2] * _R[i1 * 3 + j] - _t[i1] * _R[i2 * 3 + j];
    const pen = (ra + rb - Math.abs(tl)) / len;
    if (pen < 0) return 0;
    if (pen * 1.08 + 0.008 < minPen) { minPen = pen; best = 6 + i * 3 + j; sign = tl > 0 ? 1 : -1; axx = ux / len; axy = uy / len; axz = uz / len; }
  }
  if (best < 3) return faceContacts(cA, uA, eA, best, sign, cB, uB, eB, false);
  if (best < 6) return faceContacts(cB, uB, eB, best - 3, -sign, cA, uA, eA, true);
  // 辺と辺
  const i = Math.floor((best - 6) / 3), j = (best - 6) % 3;
  const dx = axx * sign, dy = axy * sign, dz = axz * sign; // A→B
  const pA = _a.copy(cA), pB = _b.copy(cB);
  for (let k = 0; k < 3; k++) {
    if (k !== i) { const s = uA[k].x * dx + uA[k].y * dy + uA[k].z * dz; pA.addScaledVector(uA[k], s > 0 ? eA[k] : -eA[k]); }
    if (k !== j) { const s = uB[k].x * dx + uB[k].y * dy + uB[k].z * dz; pB.addScaledVector(uB[k], s > 0 ? -eB[k] : eB[k]); }
  }
  const d1 = uA[i], d2 = uB[j];
  const rx = pA.x - pB.x, ry = pA.y - pB.y, rz = pA.z - pB.z;
  const b = d1.x * d2.x + d1.y * d2.y + d1.z * d2.z, c = d1.x * rx + d1.y * ry + d1.z * rz, f = d2.x * rx + d2.y * ry + d2.z * rz;
  const den = 1 - b * b;
  let s = den > 1e-6 ? (b * f - c) / den : 0;
  s = Math.max(-eA[i], Math.min(eA[i], s));
  let t = b * s + f;
  t = Math.max(-eB[j], Math.min(eB[j], t));
  _c.copy(pA).addScaledVector(d1, s); _d.copy(pB).addScaledVector(d2, t);
  BB.pts[0].addVectors(_c, _d).multiplyScalar(0.5);
  BB.depth[0] = minPen;
  BB.nx = -dx; BB.ny = -dy; BB.nz = -dz;
  BB.count = 1;
  return 1;
}

// ---------------------------------------------------------------- ワールド
class Contact {
  constructor() {
    this.a = null; this.b = null; this.p = new V(); this.n = new V(); this.depth = 0;
    this.ra = new V(); this.rb = new V(); this.t1 = new V(); this.t2 = new V();
    this.kn = 0; this.kt1 = 0; this.kt2 = 0; this.jn = 0; this.jt1 = 0; this.jt2 = 0; this.jp = 0;
    this.bounce = 0; this.mu = 0.5; this.isStatic = false; this.max = Infinity; // max: 受け止められる力の上限
  }
}
const _tmp = new V(), _tmp2 = new V(), _va = new V(), _vb = new V();

function kAlong(body, r, nx, ny, nz) {
  if (!body) return 0;
  const cx = r.y * nz - r.z * ny, cy = r.z * nx - r.x * nz, cz = r.x * ny - r.y * nx;
  body.mulIw(cx, cy, cz, _tmp);
  const ex = _tmp.y * r.z - _tmp.z * r.y, ey = _tmp.z * r.x - _tmp.x * r.z, ez = _tmp.x * r.y - _tmp.y * r.x;
  return body.invMass + nx * ex + ny * ey + nz * ez;
}

const _one = [null];
export class World {
  constructor({ ground, queryStatics }) {
    this.bodies = [];
    this.ground = ground;           // (x,z) => GI {h,nx,ny,nz}
    this.queryStatics = queryStatics;
    this.pool = []; this.nc = 0;
    this.iterations = 9; this.pIterations = 4;
    this.onBreak = null;            // (static, body, relSpeed) => true なら壊れた
    this.groundMu = 0.65;
    this.time = 0;
    this.gravK = 1;                 // 重力の倍率（チートのふわふわ）
  }
  add(b) { b.updateDerived(); this.bodies.push(b); this.addN = (this.addN || 0) + 1; }
  remove(b) { const i = this.bodies.indexOf(b); if (i >= 0) { this.bodies.splice(i, 1); this.addN = (this.addN || 0) + 1; } }
  contact() {
    if (this.nc >= this.pool.length) this.pool.push(new Contact());
    const c = this.pool[this.nc++];
    c.jn = c.jt1 = c.jt2 = c.jp = 0; c.b = null; c.isStatic = false; c.max = Infinity;
    return c;
  }

  step(dt) {
    const B = this.bodies;
    this.time += dt;
    for (const b of B) {
      b.prevPos.copy(b.pos); b.prevQ.copy(b.q);
      b.impact = 0; b.impactOther = null; b.scrape = 0;
      // オンライン: ほかの人の画面でぶつけられた（持ち主として受け取った力）。車の傷・音に使う
      if (b.netImp) { b.impact = b.netImp; b.impactP.copy(b.netImpP); b.impactN.set(0, 0, 0); b.netImp = 0; }
      if (b.ignore && (b.ignoreT -= dt) <= 0) b.ignore = null;
      if (b.sleeping || b.kinematic) { b.f.set(0, 0, 0); b.t.set(0, 0, 0); continue; }
      b.v.x += b.f.x * b.invMass * dt; b.v.y += (b.f.y * b.invMass + GRAV * this.gravK) * dt; b.v.z += b.f.z * b.invMass * dt;
      b.mulIw(b.t.x, b.t.y, b.t.z, _tmp);
      b.w.addScaledVector(_tmp, dt);
      b.f.set(0, 0, 0); b.t.set(0, 0, 0);
      const wl = b.w.lengthSq(); if (wl > 900) b.w.multiplyScalar(30 / Math.sqrt(wl));
      const vm = b.vMax || 120, vl = b.v.lengthSq(); if (vl > vm * vm) b.v.multiplyScalar(vm / Math.sqrt(vl));
      b.updateDerived();
    }
    this.nc = 0;
    for (const b of B) { if (!b.sleeping && !b.kinematic) { this.groundContacts(b); this.staticContacts(b); } }
    // 体どうし: x の小さい順に並べ（前の刻みの順から並べ直すのでほぼ一瞬）、x が重なる組だけ調べる（全部の組だと台数の 2 乗で重い）
    const S = this._sorted || (this._sorted = []);
    if (S.length !== B.length || this._sortedSrc !== this.addN) { S.length = 0; for (const b of B) S.push(b); this._sortedSrc = this.addN; }
    for (let i = 1; i < S.length; i++) { const b = S[i], x = b.min.x; let j = i - 1; while (j >= 0 && S[j].min.x > x) { S[j + 1] = S[j]; j--; } S[j + 1] = b; }
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
      const a = S[i], b = S[j];
      if (b.min.x > a.max.x) break;
      // 動かない体どうし・止まった体どうしは調べない（ただし動いている影は止まった体を起こしてぶつかる）
      if ((a.sleeping || a.kinematic) && (b.sleeping || b.kinematic) && !((a.netRec && !b.kinematic && a.v.lengthSq() > 0.5) || (b.netRec && !a.kinematic && b.v.lengthSq() > 0.5))) continue;
      if (a.ignore === b || b.ignore === a) continue;
      if (a.max.x < b.min.x || a.min.x > b.max.x || a.max.z < b.min.z || a.min.z > b.max.z || a.max.y < b.min.y || a.min.y > b.max.y) continue;
      this.bodyContacts(a, b);
    }
    // 準備
    for (let k = 0; k < this.nc; k++) {
      const c = this.pool[k], a = c.a, b = c.b;
      if (b && a.netRec && b.sleeping) b.wake(); else if (b && b.netRec && a.sleeping) a.wake(); // 影がぶつかった止まっている体を起こす
      c.ra.subVectors(c.p, a.pos);
      if (b) c.rb.subVectors(c.p, b.pos); else c.rb.set(0, 0, 0);
      const n = c.n;
      c.kn = 1 / (kAlong(a, c.ra, n.x, n.y, n.z) + kAlong(b, c.rb, n.x, n.y, n.z));
      // めり込みの押し戻しは、影を動かない体として（自分の側だけ動く）
      c.kp = a.netRec || (b && b.netRec) ? 1 / ((a.netRec ? 0 : kAlong(a, c.ra, n.x, n.y, n.z)) + (b && !b.netRec ? kAlong(b, c.rb, n.x, n.y, n.z) : 0) || 1e9) : c.kn;
      this.relVel(c, _va);
      const vn = _va.dot(n);
      c.bounce = vn < -2 ? -vn * c.e : 0;
      _tmp2.copy(_va).addScaledVector(n, -vn);
      if (_tmp2.lengthSq() > 1e-6) c.t1.copy(_tmp2).normalize();
      else { if (Math.abs(n.y) < 0.9) c.t1.set(0, 1, 0).cross(n).normalize(); else c.t1.set(1, 0, 0).cross(n).normalize(); }
      c.t2.crossVectors(n, c.t1);
      c.kt1 = 1 / (kAlong(a, c.ra, c.t1.x, c.t1.y, c.t1.z) + kAlong(b, c.rb, c.t1.x, c.t1.y, c.t1.z));
      c.kt2 = 1 / (kAlong(a, c.ra, c.t2.x, c.t2.y, c.t2.z) + kAlong(b, c.rb, c.t2.x, c.t2.y, c.t2.z));
    }
    // 速度の解決
    for (let it = 0; it < this.iterations; it++) {
      for (let k = 0; k < this.nc; k++) {
        const c = this.pool[k];
        this.relVel(c, _va);
        const vn = _va.dot(c.n);
        let dj = (c.bounce - vn) * c.kn;
        const old = c.jn; c.jn = Math.min(c.max, Math.max(0, old + dj)); dj = c.jn - old;
        if (dj !== 0) this.apply(c, c.n, dj);
        const lim = c.mu * c.jn;
        this.relVel(c, _va);
        let dt1 = -_va.dot(c.t1) * c.kt1;
        const o1 = c.jt1; c.jt1 = Math.max(-lim, Math.min(lim, o1 + dt1)); dt1 = c.jt1 - o1;
        if (dt1 !== 0) this.apply(c, c.t1, dt1);
        this.relVel(c, _va);
        let dt2 = -_va.dot(c.t2) * c.kt2;
        const o2 = c.jt2; c.jt2 = Math.max(-lim, Math.min(lim, o2 + dt2)); dt2 = c.jt2 - o2;
        if (dt2 !== 0) this.apply(c, c.t2, dt2);
      }
    }
    // めり込みの解消（擬似速度）
    for (let it = 0; it < this.pIterations; it++) {
      for (let k = 0; k < this.nc; k++) {
        const c = this.pool[k], a = c.a, b = c.b, n = c.n;
        const target = Math.min(4, 0.25 / dt * Math.max(0, c.depth - 0.004));
        let vpn = (a.vp.x + a.wp.y * c.ra.z - a.wp.z * c.ra.y) * n.x + (a.vp.y + a.wp.z * c.ra.x - a.wp.x * c.ra.z) * n.y + (a.vp.z + a.wp.x * c.ra.y - a.wp.y * c.ra.x) * n.z;
        if (b) vpn -= (b.vp.x + b.wp.y * c.rb.z - b.wp.z * c.rb.y) * n.x + (b.vp.y + b.wp.z * c.rb.x - b.wp.x * c.rb.z) * n.y + (b.vp.z + b.wp.x * c.rb.y - b.wp.y * c.rb.x) * n.z;
        let dj = (target - vpn) * c.kp;
        const old = c.jp; c.jp = Math.max(0, old + dj); dj = c.jp - old;
        if (dj !== 0) {
          if (!a.netRec) a.applyPseudo(n.x * dj, n.y * dj, n.z * dj, c.ra.x, c.ra.y, c.ra.z);
          if (b && !b.netRec) b.applyPseudo(-n.x * dj, -n.y * dj, -n.z * dj, c.rb.x, c.rb.y, c.rb.z);
        }
      }
    }
    // 衝撃の記録
    for (let k = 0; k < this.nc; k++) {
      const c = this.pool[k];
      const tj = Math.abs(c.jt1) + Math.abs(c.jt2);
      for (const [bd, other] of [[c.a, c.b], [c.b, c.a]]) {
        if (!bd) continue;
        if (c.jn > bd.impact) { bd.impact = c.jn; bd.impactP.copy(c.p); bd.impactN.copy(c.n); if (bd === c.b) bd.impactN.negate(); bd.impactOther = other; bd.impactStatic = c.isStatic; }
        if (tj > bd.scrape) { bd.scrape = tj; bd.scrapeP.copy(c.p); }
      }
    }
    // 位置の積分
    for (const b of B) {
      if (b.kinematic) { b.vp.set(0, 0, 0); b.wp.set(0, 0, 0); continue; }
      if (b.sleeping) continue;
      const vx = b.v.x + b.vp.x, vy = b.v.y + b.vp.y, vz = b.v.z + b.vp.z;
      b.pos.x += vx * dt; b.pos.y += vy * dt; b.pos.z += vz * dt;
      const wx = (b.w.x + b.wp.x) * dt * 0.5, wy = (b.w.y + b.wp.y) * dt * 0.5, wz = (b.w.z + b.wp.z) * dt * 0.5;
      const q = b.q;
      const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
      q.x += wx * qw + wy * qz - wz * qy;
      q.y += wy * qw + wz * qx - wx * qz;
      q.z += wz * qw + wx * qy - wy * qx;
      q.w += -wx * qx - wy * qy - wz * qz;
      q.normalize();
      b.vp.set(0, 0, 0); b.wp.set(0, 0, 0);
      b.updateDerived();
      if (b.canSleep) {
        if (b.v.lengthSq() < 0.03 && b.w.lengthSq() < 0.05) { b.sleepT += dt; if (b.sleepT > 0.8) { b.sleeping = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); } }
        else b.sleepT = 0;
      }
    }
  }

  relVel(c, out) {
    const a = c.a, b = c.b, ra = c.ra;
    out.set(a.v.x + a.w.y * ra.z - a.w.z * ra.y, a.v.y + a.w.z * ra.x - a.w.x * ra.z, a.v.z + a.w.x * ra.y - a.w.y * ra.x);
    if (b) {
      const rb = c.rb;
      out.x -= b.v.x + b.w.y * rb.z - b.w.z * rb.y; out.y -= b.v.y + b.w.z * rb.x - b.w.x * rb.z; out.z -= b.v.z + b.w.x * rb.y - b.w.y * rb.x;
    }
    return out;
  }
  apply(c, d, j) {
    c.a.applyImpulse(d.x * j, d.y * j, d.z * j, c.ra.x, c.ra.y, c.ra.z);
    if (c.b) c.b.applyImpulse(-d.x * j, -d.y * j, -d.z * j, c.rb.x, c.rb.y, c.rb.z);
    // 影が受けた力を記録（オンラインで持ち主へ送る）
    if (c.a.netRec) { c.a.netJ.addScaledVector(d, j); const w = Math.abs(j); c.a.netP.addScaledVector(c.p, w); c.a.netW += w; if (c.b) { c.b.netHitBy = c.a.netOwnerId; c.b.netHitT = this.time; } }
    if (c.b && c.b.netRec) { c.b.netJ.addScaledVector(d, -j); const w = Math.abs(j); c.b.netP.addScaledVector(c.p, w); c.b.netW += w; c.a.netHitBy = c.b.netOwnerId; c.a.netHitT = this.time; }
  }

  groundContacts(b) {
    const g0 = this.ground(b.pos.x, b.pos.z, b.pos.y, true, b._gnc || (b._gnc = { ok: false }));
    const h0 = g0.h, nx = g0.nx, ny = g0.ny, nz = g0.nz;
    b.groundH = h0;
    if (b.min.y > h0 + 4) return;
    const a = b.ax;
    for (const s of b.shapes) {
      if (!s.ground) continue;
      const h = s.h;
      for (let k = 0; k < 8; k++) {
        const sx = (k & 1) ? 1 : -1, sy = (k & 2) ? 1 : -1, sz = (k & 4) ? 1 : -1;
        const px = s.wc.x + a[0].x * h[0] * sx + a[1].x * h[1] * sy + a[2].x * h[2] * sz;
        const py = s.wc.y + a[0].y * h[0] * sx + a[1].y * h[1] * sy + a[2].y * h[2] * sz;
        const pz = s.wc.z + a[0].z * h[0] * sx + a[1].z * h[1] * sy + a[2].z * h[2] * sz;
        // 平面近似で遠い角は省く
        const approx = h0 - (nx * (px - b.pos.x) + nz * (pz - b.pos.z)) / ny;
        if (py > approx + 0.4) continue;
        // まず高さだけ（法線なし・軽い）。角が地面より上なら当たっていない（法線 ny ≤ 1 なので、高さで上なら当たらない）
        if (py >= this.ground(px, pz, py, false).h) continue;
        const g = this.ground(px, pz, py);
        const d = (g.h - py) * g.ny;
        if (d <= 0) continue;
        const c = this.contact();
        c.a = b; c.p.set(px, py, pz); c.n.set(g.nx, g.ny, g.nz); c.depth = d;
        c.mu = Math.sqrt(b.friction * this.groundMu); c.e = b.restitution; c.isStatic = true;
      }
    }
  }

  staticContacts(b) {
    const sp = Math.sqrt(b.v.lengthSq());
    const m = 0.05 + sp * 0.01;
    this.queryStatics(b.min.x - m, b.min.y - m, b.min.z - m, b.max.x + m, b.max.y + m, b.max.z + m, (s) => {
      if (s.breakable && this.onBreak) {
        if (this.onBreak(s, b, sp)) return;
      }
      for (const sh of b.shapes) for (const q of s.pcs || (_one[0] = s, _one)) { // pcs: 屋根など、箱でない形
        const n = boxBox(sh.wc, b.ax, sh.h, q.c, q.ax, q.h);
        for (let k = 0; k < n; k++) {
          const c = this.contact();
          c.a = b; c.p.copy(BB.pts[k]); c.n.set(BB.nx, BB.ny, BB.nz); c.depth = BB.depth[k];
          c.mu = Math.sqrt(b.friction * s.friction); c.e = b.restitution; c.isStatic = true;
        }
      }
    });
  }

  // モビルスーツの部品（小さな箱がたくさん）と車など。上から踏んでいる分は押しつぶさず、横へ逃がす（onCrush で傷にする）
  msContacts(m, b) {
    const A = m.ax; let any = false;
    for (const sb of b.shapes) {
      const R = Math.hypot(sb.h[0], sb.h[1], sb.h[2]), dx = sb.wc.x - m.pos.x, dy = sb.wc.y - m.pos.y, dz = sb.wc.z - m.pos.z, x = dx * A[0].x + dy * A[0].y + dz * A[0].z, y = dx * A[1].x + dy * A[1].y + dz * A[1].z, z = dx * A[2].x + dy * A[2].y + dz * A[2].z;
      for (const s of m.shapes) {
        if (Math.abs(x - s.c.x) > s.h[0] + R || Math.abs(y - s.c.y) > s.h[1] + R || Math.abs(z - s.c.z) > s.h[2] + R) continue;
        const n = boxBox(sb.wc, b.ax, sb.h, s.wc, A, s.h); if (!n) continue;
        if (BB.ny < -0.6) { if (this.onCrush) this.onCrush(b); const l = Math.hypot(b.pos.x - s.wc.x, b.pos.z - s.wc.z) || 1; b.v.x += (b.pos.x - s.wc.x) / l * 0.25; b.v.z += (b.pos.z - s.wc.z) / l * 0.25; continue; }
        for (let k = 0; k < n; k++) { const c = this.contact(); c.a = b; c.b = m; c.p.copy(BB.pts[k]); c.n.set(BB.nx, BB.ny, BB.nz); c.depth = BB.depth[k]; c.mu = Math.sqrt(m.friction * b.friction); c.e = m.restitution; any = true; }
      }
    }
    if (any && b.sleeping) b.wake();
  }

  bodyContacts(a, b) {
    let any = false;
    if (a.ms || b.ms) return this.msContacts(a.ms ? a : b, a.ms ? b : a);
    for (const sa of a.shapes) for (const sb of b.shapes) {
      const n = boxBox(sa.wc, a.ax, sa.h, sb.wc, b.ax, sb.h);
      for (let k = 0; k < n; k++) {
        const c = this.contact();
        c.a = a; c.b = b; c.p.copy(BB.pts[k]); c.n.set(BB.nx, BB.ny, BB.nz); c.depth = BB.depth[k];
        c.mu = Math.sqrt(a.friction * b.friction); c.e = Math.max(a.restitution, b.restitution);
        any = true;
      }
    }
    if (any) { if (a.sleeping) a.wake(); if (b.sleeping) b.wake(); }
  }
}
