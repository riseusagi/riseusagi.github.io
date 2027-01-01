// モビルスーツの「見た目どおり」の当たり判定。模型そのものから作るので、機体・ポーズ・武器が変わってもそのまま合う
//  弾・ビーム・人: 模型の三角形にそのまま当てる（三角形は木にまとめてあり、必要な所だけ調べる）
//  車・船・小物:   模型を小さな升目で埋めて箱にまとめた形（中が詰まっている）で押す
import * as THREE from 'three';
import { Body } from './physics.js';
const V = THREE.Vector3, LEAF = 8;
const _o = new V(), _d = new V(), _p = new V(), _s = new V(), _n = new V(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

// ---------------------------------------------------------------- 三角形の木
class Tris {
  constructor(geo) {
    const P = geo.attributes.position, X = geo.index, n = (X ? X.count : P.count) / 3 | 0, raw = new Float32Array(n * 9), cen = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) { const v = X ? X.getX(i) : i; raw[i * 3] = P.getX(v); raw[i * 3 + 1] = P.getY(v); raw[i * 3 + 2] = P.getZ(v); }
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) cen[i * 3 + a] = raw[i * 9 + a] + raw[i * 9 + 3 + a] + raw[i * 9 + 6 + a];
    const id = Uint32Array.from({ length: n }, (_, i) => i), B = [], N = []; // B: 箱 6 個ずつ、N: [左の子・右の子] か [-1 - 始め, 数]
    const build = (s, e) => {
      const k = N.length / 2; N.push(0, 0); const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], c = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      for (let i = s; i < e; i++) { const t = id[i]; for (let j = 0; j < 9; j++) { const v = raw[t * 9 + j], a = j % 3; if (v < b[a]) b[a] = v; if (v > b[a + 3]) b[a + 3] = v; } for (let a = 0; a < 3; a++) { const v = cen[t * 3 + a]; if (v < c[a]) c[a] = v; if (v > c[a + 3]) c[a + 3] = v; } }
      B.push(...b); if (e - s <= LEAF) { N[k * 2] = -1 - s; N[k * 2 + 1] = e - s; return k; }
      let ax = 0; for (let a = 1; a < 3; a++) if (c[a + 3] - c[a] > c[ax + 3] - c[ax]) ax = a;
      const mid = (c[ax] + c[ax + 3]) / 2; let i = s, j = e - 1; while (i <= j) { if (cen[id[i] * 3 + ax] < mid) i++; else { const t = id[i]; id[i] = id[j]; id[j--] = t; } }
      if (i === s || i === e) i = (s + e) >> 1;
      const l = build(s, i), r = build(i, e); N[k * 2] = l; N[k * 2 + 1] = r; return k;
    };
    if (n) build(0, n); this.n = n; this.B = new Float32Array(B); this.N = new Int32Array(N); this.T = new Float32Array(n * 9); for (let i = 0; i < n; i++) this.T.set(raw.subarray(id[i] * 9, id[i] * 9 + 9), i * 9);
    this.st = new Int32Array(128);
  }
  // 光線（裏表なし）。戻り値 t（なければ -1）。NRM に面の向き
  ray(ox, oy, oz, dx, dy, dz, best) {
    if (!this.n) return -1; const { B, N, T, st } = this, ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12); let sp = 0, hit = -1; st[sp++] = 0;
    while (sp) {
      const k = st[--sp], b = k * 6; let a = (B[b] - ox) * ix, c = (B[b + 3] - ox) * ix, t0 = Math.min(a, c), t1 = Math.max(a, c);
      a = (B[b + 1] - oy) * iy; c = (B[b + 4] - oy) * iy; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c)); a = (B[b + 2] - oz) * iz; c = (B[b + 5] - oz) * iz; t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
      if (t1 < Math.max(0, t0) || t0 > best) continue;
      const l = N[k * 2]; if (l >= 0) { st[sp++] = l; st[sp++] = N[k * 2 + 1]; continue; }
      for (let i = -1 - l, e = i + N[k * 2 + 1]; i < e; i++) {
        const o = i * 9, ax = T[o], ay = T[o + 1], az = T[o + 2], ex = T[o + 3] - ax, ey = T[o + 4] - ay, ez = T[o + 5] - az, fx = T[o + 6] - ax, fy = T[o + 7] - ay, fz = T[o + 8] - az;
        const px = dy * fz - dz * fy, py = dz * fx - dx * fz, pz = dx * fy - dy * fx, det = ex * px + ey * py + ez * pz; if (Math.abs(det) < 1e-12) continue;
        const sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) / det; if (u < 0 || u > 1) continue;
        const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, v = (dx * qx + dy * qy + dz * qz) / det; if (v < 0 || u + v > 1) continue;
        const t = (fx * qx + fy * qy + fz * qz) / det; if (t > 0 && t < best) { best = hit = t; NRM.set(ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx); }
      }
    }
    return hit;
  }
  // いちばん近い面の点（r2: これより近いものだけ）。戻り値 距離²（なければ -1）。CP に点
  close(x, y, z, r2) {
    if (!this.n) return -1; const { B, N, T, st } = this; let sp = 0, best = -1; st[sp++] = 0;
    while (sp) {
      const k = st[--sp], b = k * 6, dx = Math.max(B[b] - x, 0, x - B[b + 3]), dy = Math.max(B[b + 1] - y, 0, y - B[b + 4]), dz = Math.max(B[b + 2] - z, 0, z - B[b + 5]); if (dx * dx + dy * dy + dz * dz >= r2) continue;
      const l = N[k * 2]; if (l >= 0) { st[sp++] = l; st[sp++] = N[k * 2 + 1]; continue; }
      for (let i = -1 - l, e = i + N[k * 2 + 1]; i < e; i++) {
        const o = i * 9; TRI.a.set(T[o], T[o + 1], T[o + 2]); TRI.b.set(T[o + 3], T[o + 4], T[o + 5]); TRI.c.set(T[o + 6], T[o + 7], T[o + 8]);
        TRI.closestPointToPoint(_c.set(x, y, z), _c2); const q = _c2.distanceToSquared(_c); if (q < r2) { r2 = best = q; CP.copy(_c2); }
      }
    }
    return best;
  }
}
const NRM = new V(), CP = new V(), _c = new V(), _c2 = new V(), TRI = new THREE.Triangle();

// ---------------------------------------------------------------- 升目で埋めた箱（m 単位・中が詰まっている）
function solid(T, s) {
  const b = T.B, lo = [b[0] * s, b[1] * s, b[2] * s], ex = [0, 1, 2].map((a) => (b[a + 3] - b[a]) * s), cell = Math.max(0.4, Math.max(...ex) / 44), D = ex.map((e) => Math.ceil(e / cell) + 2), W = D[0], H = D[1], L = D[2], n = W * H * L;
  const G = new Uint8Array(n), mn = new Float32Array(n * 3).fill(1e9), mx = new Float32Array(n * 3).fill(-1e9), at = (i, j, k) => i + W * (j + H * k), org = lo.map((v, a) => v - cell - (D[a] * cell - 2 * cell - ex[a]) / 2);
  const put = (x, y, z) => { const k = at(Math.min(W - 2, Math.max(1, (x - org[0]) / cell | 0)), Math.min(H - 2, Math.max(1, (y - org[1]) / cell | 0)), Math.min(L - 2, Math.max(1, (z - org[2]) / cell | 0))) * 3; G[k / 3] = 1; mn[k] = Math.min(mn[k], x); mn[k + 1] = Math.min(mn[k + 1], y); mn[k + 2] = Math.min(mn[k + 2], z); mx[k] = Math.max(mx[k], x); mx[k + 1] = Math.max(mx[k + 1], y); mx[k + 2] = Math.max(mx[k + 2], z); };
  const P = T.T; for (let i = 0; i < T.n; i++) {
    const o = i * 9, ax = P[o] * s, ay = P[o + 1] * s, az = P[o + 2] * s, ux = P[o + 3] * s - ax, uy = P[o + 4] * s - ay, uz = P[o + 5] * s - az, vx = P[o + 6] * s - ax, vy = P[o + 7] * s - ay, vz = P[o + 8] * s - az;
    const m = Math.max(1, Math.ceil(Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2)) / (cell * 0.7)));
    for (let a = 0; a <= m; a++) for (let c = 0; c <= m - a; c++) { const u = a / m, v = c / m; put(ax + ux * u + vx * v, ay + uy * u + vy * v, az + uz * u + vz * v); }
  }
  // 外がわから塗りつぶし、届かない所は中身
  const st = [0]; G[0] = 2; while (st.length) { const q = st.pop(), i = q % W, j = (q / W | 0) % H, k = q / (W * H) | 0; if (i > 0 && !G[q - 1]) { G[q - 1] = 2; st.push(q - 1); } if (i < W - 1 && !G[q + 1]) { G[q + 1] = 2; st.push(q + 1); } if (j > 0 && !G[q - W]) { G[q - W] = 2; st.push(q - W); } if (j < H - 1 && !G[q + W]) { G[q + W] = 2; st.push(q + W); } const w = W * H; if (k > 0 && !G[q - w]) { G[q - w] = 2; st.push(q - w); } if (k < L - 1 && !G[q + w]) { G[q + w] = 2; st.push(q + w); } }
  // となりどうしをまとめて箱に
  const out = [], free = (i, j, k) => G[at(i, j, k)] < 2;
  for (let j = 0; j < H; j++) for (let k = 0; k < L; k++) for (let i = 0; i < W; i++) {
    if (!free(i, j, k)) continue; let a = i, c = k, e = j; while (a + 1 < W && free(a + 1, j, k)) a++;
    grow: while (c + 1 < L) { for (let x = i; x <= a; x++) if (!free(x, j, c + 1)) break grow; c++; }
    up: while (e + 1 < H) { for (let z = k; z <= c; z++) for (let x = i; x <= a; x++) if (!free(x, e + 1, z)) break up; e++; }
    const l = [1e9, 1e9, 1e9], h = [-1e9, -1e9, -1e9];
    for (let z = k; z <= c; z++) for (let y = j; y <= e; y++) for (let x = i; x <= a; x++) { const q = at(x, y, z), g = [x, y, z]; for (let t = 0; t < 3; t++) { const f = G[q] ? mn[q * 3 + t] : org[t] + g[t] * cell, u = G[q] ? mx[q * 3 + t] : f + cell; if (f < l[t]) l[t] = f; if (u > h[t]) h[t] = u; } G[q] = 3; }
    out.push({ c: new V((l[0] + h[0]) / 2, (l[1] + h[1]) / 2, (l[2] + h[2]) / 2), h: new V(Math.max(0.04, (h[0] - l[0]) / 2), Math.max(0.04, (h[1] - l[1]) / 2), Math.max(0.04, (h[2] - l[2]) / 2)), ground: false });
  }
  return out;
}

// ---------------------------------------------------------------- 機体ごと
const triOf = new WeakMap(), boxOf = new WeakMap();
const modelOf = (m) => m.m || (m.netProxy && m.netProxy.m);
const vis = (o, top) => { for (; o && o !== top; o = o.parent) if (!o.visible) return false; return true; };
function parts(M) {
  if (M.hitP) return M.hitP; const L = M.hitP = [], tf = M.tf ? new Set(M.tf.parts.map((e) => e.o)) : null; // 変形の途中だけ出る細かい部品は使わない
  M.root.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && (o.castShadow || o.name === 'dome') && !(tf && tf.has(o))) L.push({ o, stand: !!(M.tf && M.tf.stand.includes(o)), pos: new V(), q: new THREE.Quaternion(), inv: new THREE.Matrix4(), s: 1, c: new V(), r: 0, on: false, was: false, v: new V(), w: new V(), body: null }); });
  return L;
}
// 部品の位置を今のポーズに合わせる（1 フレームに 1 回）
function sync(m, dt) {
  const M = modelOf(m); if (!M) return null; const L = parts(M), H = m.isRaf ? 45 : (m.height || 18) * 1.05, cy = m.isRaf ? 18 : H * 0.48, mid = M.tf && M.tf.x > 0 && M.tf.x < 1;
  M.root.updateMatrixWorld(true); M.hitR = H; M.hitY = cy; m._hitM = M;
  for (const e of L) {
    const o = e.o; e.on = mid && e.stand ? !(M.noSh && o.userData.sh) : vis(o, M.root.parent); if (!e.on) { e.was = false; continue; }
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    _p.copy(e.pos); _q.copy(e.q); o.matrixWorld.decompose(e.pos, e.q, _s); e.s = Math.abs(_s.x); e.inv.copy(o.matrixWorld).invert(); const B = o.geometry.boundingSphere; e.c.copy(B.center).applyMatrix4(o.matrixWorld); e.r = B.radius * e.s;
    if (Math.hypot(e.c.x - m.pos.x, e.c.y - m.pos.y - cy, e.c.z - m.pos.z) > H * 1.4) { e.on = e.was = false; continue; } // 機体を離れた物（ファンネル・外れた装甲）
    if (e.was && dt > 0) {
      e.v.subVectors(e.pos, _p).divideScalar(dt).clampLength(0, 28); _q2.copy(e.q).multiply(_q.invert()); if (_q2.w < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w); e.w.set(_q2.x, _q2.y, _q2.z).multiplyScalar(2 / dt).clampLength(0, 6);
    } else { e.v.set(0, 0, 0); e.w.set(0, 0, 0); }
    e.was = true; M.hitOk = true;
  }
  return M;
}
const tris = (e) => { const g = e.o.geometry; let t = triOf.get(g); if (!t) triOf.set(g, t = new Tris(g)); return t; };
const boxes = (e) => { const g = e.o.geometry; let b = boxOf.get(g); if (!b) boxOf.set(g, b = solid(tris(e), e.s)); return b; };
const ready = (m) => { const M = modelOf(m); return M && M.root ? (M.hitOk ? M : sync(m, 0)) : null; };

export function msRay(m, o, d, best) {
  if (!m.ready || m.dead) return -1; const M = ready(m); if (!M) return -1;
  { const x = m.pos.x - o.x, y = m.pos.y + M.hitY - o.y, z = m.pos.z - o.z, b = x * d.x + y * d.y + z * d.z, R = M.hitR * 1.6; if (x * x + y * y + z * z - b * b > R * R || b < -R || b > best + R) return -1; }
  let hit = -1;
  for (const e of M.hitP) {
    if (!e.on) continue; const x = e.c.x - o.x, y = e.c.y - o.y, z = e.c.z - o.z, b = x * d.x + y * d.y + z * d.z; if (x * x + y * y + z * z - b * b > e.r * e.r || b < -e.r || b - e.r > best) continue;
    _o.copy(o).applyMatrix4(e.inv); _d.copy(d).transformDirection(e.inv); const t = tris(e).ray(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, best / e.s);
    if (t > 0) { best = hit = t * e.s; HITN.copy(NRM).transformDirection(e.o.matrixWorld); HITN.e = e; }
  }
  return hit;
}
const HITN = new V();
export function msNear(m, p, pad = 0) {
  if (!m.ready || m.dead) return false; const M = ready(m); if (!M) return false; pad = Math.max(pad, 0.3);
  if (Math.hypot(p.x - m.pos.x, p.y - m.pos.y - M.hitY, p.z - m.pos.z) > M.hitR * 1.6 + pad) return false;
  for (const e of M.hitP) { if (!e.on || e.c.distanceToSquared(p) > (e.r + pad) ** 2) continue; _p.copy(p).applyMatrix4(e.inv); const r = pad / e.s; if (tris(e).close(_p.x, _p.y, _p.z, r * r) >= 0) return true; }
  return false;
}

// ---------------------------------------------------------------- 人と車
const L = []; // 今いる機体
export class MechHit {
  constructor(GM, world) { this.GM = GM; this.world = world; this.crush = new Set(); world.onCrush = (o) => { const c = o.userData; if (c && c.spec) this.crush.add(c); }; }
  // 1 フレームに 1 回、機体が動いたあと・物理の前
  update(dt) {
    const GM = this.GM, W = this.world, old = L.slice(); L.length = 0;
    const cr = [...this.crush]; this.crush.clear(); for (const c of cr) if (c.spec && !c.exploded && !c.netProxy) GM.hurtCar(c, dt * 900, !!GM.P.mech); // 上から踏まれている車
    for (const m of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) if (!m.gone && sync(m, dt)) L.push(m);
    for (const m of old) if (!L.includes(m)) this.drop(m);
    const dyn = []; if (L.length) for (const b of W.bodies) if (!b.kinematic && !b.ms) dyn.push(b);
    for (const m of L) {
      const M = modelOf(m), R = M.hitR + 6, N = []; for (const b of dyn) if (Math.abs(b.pos.x - m.pos.x) < R && Math.abs(b.pos.z - m.pos.z) < R && Math.abs(b.pos.y - m.pos.y - M.hitY) < R + 4) N.push(b);
      for (const e of M.hitP) {
        let on = false; if (e.on && N.length && m.ready) for (const b of N) {
          const r = e.r + 1.2, dx = Math.max(b.min.x - e.c.x, 0, e.c.x - b.max.x), dy = Math.max(b.min.y - e.c.y, 0, e.c.y - b.max.y), dz = Math.max(b.min.z - e.c.z, 0, e.c.z - b.max.z);
          if (dx * dx + dy * dy + dz * dz < r * r) { on = true; if (b.sleeping && (e.v.lengthSq() > 0.05 || e.w.lengthSq() > 0.01)) b.wake(); }
        }
        if (on) {
          if (!e.body) { e.body = new Body({ mass: 1e6, shapes: boxes(e), inertia: new V(1, 1, 1), friction: 0.6, restitution: 0.05, kind: 'ms' }); e.body.setKinematic(); e.body.ms = true; }
          e.body.setPose(e.pos, e.q); e.body.v.copy(e.v); e.body.w.copy(e.w); if (!e.inW) { e.inW = true; W.add(e.body); }
        } else if (e.inW) { e.inW = false; W.remove(e.body); }
      }
    }
  }
  drop(m) { const M = modelOf(m) || m._hitM; if (M && M.hitP) for (const e of M.hitP) if (e.inW) { e.inW = false; this.world.remove(e.body); } }
}
// 機体に乗っている人を、いっしょに運ぶ（moveHuman の始めと、機体が動いたすぐあと）。速く動いても、傾いても、変形しても落とさない
const upOf = (R) => _n.set(R.nx, R.ny, R.nz).transformDirection(R.e.o.matrixWorld).y;
export function msCarry(h) {
  const R = h.msr; if (!R) return; const m = R.m, M = modelOf(m); if (!M || m.dead || !m.ready || !L.includes(m)) { h.msr = null; return; }
  const part = R.e.on && upOf(R) > 0.12; if (part) _p.set(R.x, R.y, R.z).applyMatrix4(R.e.o.matrixWorld); else _p.set(R.rx, R.ry, R.rz).applyMatrix4(M.root.matrixWorld);
  if (_p.distanceTo(h.pos) > 6 + M.hitR * 0.6 + Math.hypot(m.pos.x - R.mx, m.pos.y - R.my, m.pos.z - R.mz)) { h.msr = null; return; } // 人のほうが別の場所へ移った
  if (!part && !seat(R, M, _p)) { h.msr = null; return; } // 立っていた所が変形でなくなった・裏返った: 近くの上の面へ移す
  R.mx = m.pos.x; R.my = m.pos.y; R.mz = m.pos.z;
  h.pos.copy(_p); const a = m.yaw || 0, d = a - R.yaw; R.yaw = a; if (h.yaw !== undefined) h.yaw += Math.atan2(Math.sin(d), Math.cos(d));
}
function seat(R, M, p) {
  const m = R.m, x0 = p.x, y0 = p.y, z0 = p.z;
  for (const k of [1, 0.7, 0.4, 0.15, 0]) {
    const x = m.pos.x + (x0 - m.pos.x) * k, z = m.pos.z + (z0 - m.pos.z) * k; let best = null, by = 0;
    for (const e of M.hitP) {
      if (!e.on || Math.hypot(e.c.x - x, e.c.z - z) > e.r) continue; const top = y0 + 14; _o.set(x, top, z).applyMatrix4(e.inv); _d.set(0, -1, 0).transformDirection(e.inv); const t = tris(e).ray(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, 32 / e.s);
      if (t > 0 && Math.abs(_n.copy(NRM).transformDirection(e.o.matrixWorld).y) > 0.4) { const y = top - t * e.s, q = _n.y < 0 ? -1 : 1; if (!best || y > by) { by = y; best = e; R.wx = _n.x * q; R.wy = _n.y * q; R.wz = _n.z * q; } } // いちばん上の面
    }
    if (best) { p.set(x, by, z); keep(R, best, M, p, R.wx, R.wy, R.wz); return true; }
  }
  return false;
}
const _k = new V(), _kn = new V(), _km = new THREE.Matrix4();
function keep(R, e, M, p, nx, ny, nz) { // 立っている所を、部品と機体の両方の座標で覚える
  R.e = e; _k.copy(p).applyMatrix4(e.inv); R.x = _k.x; R.y = _k.y; R.z = _k.z; _kn.set(nx, ny, nz).transformDirection(e.inv); R.nx = _kn.x; R.ny = _kn.y; R.nz = _kn.z;
  _k.copy(p).applyMatrix4(_km.copy(M.root.matrixWorld).invert()); R.rx = _k.x; R.ry = _k.y; R.rz = _k.z;
}
// 人: 模型の面に乗る・ぶつかる。戻り値 = 足もとの高さ
export const MSH = { ux: 0, uy: 1, uz: 0, sp: 0, nx: 0, nz: 0, e: null, m: null, ceil: Infinity };
export function msHuman(h, r, tall, floor, y0) {
  MSH.sp = 0; MSH.ceil = Infinity; MSH.e = MSH.m = null; const p = h.pos, v = h.vel, R = h.msr, ride = R && R.e, still = R && v.y <= 0 && Math.hypot(v.x, v.z) < 0.3;
  for (const m of L) {
    const M = modelOf(m); if (!M || !m.ready || Math.hypot(p.x - m.pos.x, p.y + 1 - m.pos.y - M.hitY, p.z - m.pos.z) > M.hitR * 1.3) continue;
    const mine = R && R.m === m; if (mine && still && y0 > floor - 0.05) { floor = Math.max(floor, y0); MSH.e = R.e; MSH.m = m; upOf(R); MSH.ux = _n.x; MSH.uy = _n.y; MSH.uz = _n.z; continue; } // 立ち止まっている間は、足もとにくっついている（腕などにも押されない）
    for (const e of M.hitP) {
      if (!e.on || Math.hypot(e.c.x - p.x, e.c.y - p.y - 1, e.c.z - p.z) > e.r + 2.2) continue; const T = tris(e), k = 1 / e.s;
      // 足もと: ひざの高さから下へ
      const up = Math.max(p.y, y0) + 0.55; _o.set(p.x, up, p.z).applyMatrix4(e.inv); _d.set(0, -1, 0).transformDirection(e.inv); const t = T.ray(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, (up - p.y + 0.5) * k);
      if (t > 0) { _n.copy(NRM).transformDirection(e.o.matrixWorld); const y = up - t * e.s; if (Math.abs(_n.y) > (mine ? 0.3 : 0.55) && y > floor) { const q = _n.y < 0 ? -1 : 1; floor = y; MSH.e = e; MSH.m = m; MSH.ux = _n.x * q; MSH.uy = _n.y * q; MSH.uz = _n.z * q; } }
      // 頭の上（またの下でジャンプした・足やひじの下）
      _o.set(p.x, p.y + 0.9, p.z).applyMatrix4(e.inv); _d.set(0, 1, 0).transformDirection(e.inv); const tu = T.ray(_o.x, _o.y, _o.z, _d.x, _d.y, _d.z, (tall - 0.85) * k); if (tu > 0) MSH.ceil = Math.min(MSH.ceil, p.y + 0.9 + tu * e.s);
      // 横: 体の 3 か所
      for (const q of [0.75, 1.15, 1.55]) {
        _p.set(p.x, p.y + q, p.z).applyMatrix4(e.inv); const d2 = T.close(_p.x, _p.y, _p.z, r * r * k * k); if (d2 < 0) continue;
        _n.set(p.x, p.y + q, p.z).sub(CP.applyMatrix4(e.o.matrixWorld)); const hl = Math.hypot(_n.x, _n.z), d = Math.sqrt(d2) * e.s; if (hl < 0.02 || hl < Math.abs(_n.y) * 0.5) continue;
        pushOut(p, v, e, ride, _n.x / hl, _n.z / hl, r - d);
      }
      // 中へ入りこんだ（足が速く動いてきた）: 近い横の面から外へ
      if (e.r < 40) for (const s of boxes(e)) {
        _p.set(p.x - e.pos.x, p.y + 0.95 - e.pos.y, p.z - e.pos.z).applyQuaternion(_q.copy(e.q).invert()).sub(s.c); const ix = s.h.x - Math.abs(_p.x), iy = s.h.y - Math.abs(_p.y), iz = s.h.z - Math.abs(_p.z); if (ix < 0.12 || iy < 0.12 || iz < 0.12) continue;
        if (ix < iz) _n.set(Math.sign(_p.x) || 1, 0, 0); else _n.set(0, 0, Math.sign(_p.z) || 1); _n.applyQuaternion(e.q); const hl = Math.hypot(_n.x, _n.z) || 1; pushOut(p, v, e, ride, _n.x / hl, _n.z / hl, Math.min(0.8, Math.min(ix, iz) + r)); break;
      }
    }
  }
  if (R && MSH.m === R.m) MSH.sp = 0; // 乗っている機体の手足では、はね飛ばされない
  return floor;
}
function pushOut(p, v, e, ride, nx, nz, d) {
  p.x += nx * d; p.z += nz * d; const vx = e.v.x + e.w.y * (p.z - e.pos.z) - e.w.z * (p.y + 1 - e.pos.y), vz = e.v.z + e.w.x * (p.y + 1 - e.pos.y) - e.w.y * (p.x - e.pos.x), c = (vx - (ride ? ride.v.x : 0)) * nx + (vz - (ride ? ride.v.z : 0)) * nz; if (c > MSH.sp) { MSH.sp = c; MSH.nx = nx; MSH.nz = nz; }
  const vn = v.x * nx + v.z * nz - c; if (vn < 0) { v.x -= vn * nx; v.z -= vn * nz; }
}
export function msStand(h, on) {
  if (on && MSH.e) { const m = MSH.m, R = h.msr && h.msr.m === m ? h.msr : (h.msr = { m }); keep(R, MSH.e, modelOf(m), h.pos, MSH.ux, MSH.uy, MSH.uz); R.yaw = m.yaw || 0; R.mx = m.pos.x; R.my = m.pos.y; R.mz = m.pos.z; }
  else if (h.msr) { const m = h.msr.m, v = m.vel || (m.netProxy && m.netProxy.vel) || h.msr.e.v; h.vel.x += v.x; h.vel.z += v.z; if (v.y > 0) h.vel.y += v.y; h.msr = null; } // 降りた・跳んだ: 機体の勢いを引きつぐ（車の屋根と同じ）
}
