// マシンバトル: 小さなベクトル・クォータニオンの計算（three を使わないところ用。配列 [x,y,z] / [x,y,z,w]）
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
export const q4 = {
  id: () => [0, 0, 0, 1],
  mul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
  },
  inv: (a) => [-a[0], -a[1], -a[2], a[3]],
  axis(ax, ang) { const s = Math.sin(ang / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)]; },
  rot(q, v) { // q で v を回す
    const [x, y, z, w] = q, [vx, vy, vz] = v;
    const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
  },
  norm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; },
  // a から b へ回す最小の回転（単位ベクトル）
  from(a, b) {
    const d = v3.dot(a, b);
    if (d > 0.999999) return [0, 0, 0, 1];
    if (d < -0.999999) { let ax = v3.cross([1, 0, 0], a); if (v3.len(ax) < 1e-6) ax = v3.cross([0, 1, 0], a); return q4.axis(v3.norm(ax), Math.PI); }
    const c = v3.cross(a, b);
    return q4.norm([c[0], c[1], c[2], 1 + d]);
  },
  // 軸 ax まわりの角度（q を ax のまわりのねじれに分けたとき）
  twist(q, ax) {
    const p = q[0] * ax[0] + q[1] * ax[1] + q[2] * ax[2];
    return 2 * Math.atan2(p, q[3]);
  },
  slerp(a, b, t) {
    let [bx, by, bz, bw] = b;
    let c = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
    if (c < 0) { c = -c; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    if (c > 0.9995) return q4.norm([a[0] + (bx - a[0]) * t, a[1] + (by - a[1]) * t, a[2] + (bz - a[2]) * t, a[3] + (bw - a[3]) * t]);
    const th = Math.acos(c), s = Math.sin(th), k0 = Math.sin((1 - t) * th) / s, k1 = Math.sin(t * th) / s;
    return [a[0] * k0 + bx * k1, a[1] * k0 + by * k1, a[2] * k0 + bz * k1, a[3] * k0 + bw * k1];
  },
};
// 姿勢（位置 p・回転 q）の合成: a の中の b
export const tf = {
  mul: (a, b) => ({ p: v3.add(a.p, q4.rot(a.q, b.p)), q: q4.mul(a.q, b.q) }),
  inv: (a) => { const qi = q4.inv(a.q); return { p: q4.rot(qi, v3.mul(a.p, -1)), q: qi }; },
  point: (a, v) => v3.add(a.p, q4.rot(a.q, v)),
};
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const DEG = Math.PI / 180;

// 向きつきの箱（中心 c・半分の大きさ h・回転 q）どうしが重なるか（分離軸）
export function obbHit(A, B, eps = 0.03) {
  const ax = [q4.rot(A.q, [1, 0, 0]), q4.rot(A.q, [0, 1, 0]), q4.rot(A.q, [0, 0, 1])];
  const bx = [q4.rot(B.q, [1, 0, 0]), q4.rot(B.q, [0, 1, 0]), q4.rot(B.q, [0, 0, 1])];
  const T = v3.sub(B.c, A.c);
  const axes = [...ax, ...bx];
  for (const a of ax) for (const b of bx) { const c = v3.cross(a, b); if (v3.len(c) > 1e-5) axes.push(v3.norm(c)); }
  for (const L of axes) {
    let ra = 0, rb = 0;
    for (let i = 0; i < 3; i++) { ra += (A.h[i] + eps) * Math.abs(v3.dot(ax[i], L)); rb += (B.h[i] + eps) * Math.abs(v3.dot(bx[i], L)); }
    if (Math.abs(v3.dot(T, L)) > ra + rb) return false;
  }
  return true;
}

// 決まった乱数（ステージの形をみんなで同じにする）
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
