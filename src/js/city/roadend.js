// 行き止まり: 丸い転回場所（空いている所）と、車止めの柵・反射板・「行き止まり」の標識
import { smoothHeightAt, roadHeight, CURB, PAD_RAMP } from './world.js';
import { roadU, ROAD_V_M } from './textures.js';

const TAU = Math.PI * 2;
export function buildRoadEnd(B, e, makeStatic) {
  const { dx, dz, hw } = e, rx = dz, rz = dx; // 道の端から o だけ先、横に s
  const at = (o, s) => [e.x + dx * o + rx * s, e.z + dz * o + rz * s];
  const W = B.walk, road = B.road, mk = B.mark;
  const top = (o, s) => { const [x, z] = at(o, s); return smoothHeightAt(x, z) + CURB; };
  // 向きのついた箱: (o, s) を中心に、道の向き ho・横 hs（ang: 横へ回す角）
  const box = (mb, o, s, ho, hs, y0, y1, col, ang = 0) => {
    const ca = Math.cos(ang), sa = Math.sin(ang), P = (a, b, y) => { const q = at(o + a * ca - b * sa, s + a * sa + b * ca); return [q[0], y, q[1]]; };
    const N = (a, b) => { const oo = a * ca - b * sa, ss = a * sa + b * ca; return [dx * oo + rx * ss, dz * oo + rz * ss]; };
    mb.col = col; const U = [0, 0, 0.3, 0, 0.3, 0.3, 0, 0.3];
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = N(a, b), c = a ? [[a * ho, -hs], [a * ho, hs]] : [[-ho, b * hs], [ho, b * hs]]; mb.face(P(...c[0], y0), P(...c[1], y0), P(...c[1], y1), P(...c[0], y1), n[0], 0, n[1], U); }
    mb.face(P(-ho, -hs, y1), P(ho, -hs, y1), P(ho, hs, y1), P(-ho, hs, y1), 0, 1, 0, U);
  };
  const STEEL = [0.78, 0.8, 0.82], RED = [0.85, 0.1, 0.08], WH = [0.97, 0.97, 0.95];
  // 柵: 支柱 2 本と、赤白の板。中心 (o, s)、横に half
  const guard = (o, s, half, ang) => {
    const y = top(o, s), ca = Math.cos(ang), sa = Math.sin(ang), sub = (t, d = 0) => [o - t * sa + d * ca, s + t * ca + d * sa];
    for (const t of [-half + 0.12, half - 0.12]) { const q = sub(t); box(W, q[0], q[1], 0.05, 0.05, y - 0.3, y + 0.95, STEEL, ang); }
    const n = Math.max(3, Math.round(half * 2 / 0.42)); if (n < 1) return;
    for (let k = 0; k < n; k++) { const t = -half + (k + 0.5) * half * 2 / n, q = sub(t, -0.07); box(W, q[0], q[1], 0.025, half / n, y + 0.52, y + 0.86, k % 2 ? WH : RED, ang); }
    { const q = sub(0, -0.02); box(W, q[0], q[1], 0.03, half, y + 0.2, y + 0.32, STEEL, ang); }
    for (const t of [-half + 0.12, half - 0.12]) { const q = sub(t, -0.07); box(B.neon, q[0], q[1], 0.035, 0.05, y + 0.96, y + 1.06, [0.9, 0.42, 0.05], ang); }
    const [x, z] = at(o, s), yaw = Math.atan2(dx * ca + rx * sa, dz * ca + rz * sa);
    B.statics.push(makeStatic(x, y + 0.4, z, half, 0.6, 0.08, yaw, { barrier: true, friction: 0.4 }));
  };
  // 標識: 青い板に白い T 字の道、つきあたりが赤
  const sign = (o, s) => {
    const y = top(o, s) - (o < 0 ? 0 : 0); box(W, o, s, 0.035, 0.035, y - 0.2, y + 2.75, STEEL);
    const f = o - 0.05, face = (s0, s1, y0, y1, d, col) => { W.col = col; const p = (a, b) => { const q = at(f - d, a); return [q[0], b, q[1]]; }; W.face(p(s0, y0), p(s1, y0), p(s1, y1), p(s0, y1), -dx, 0, -dz, [0, 0, 0.2, 0, 0.2, 0.2, 0, 0.2]); };
    box(W, o - 0.045, s, 0.012, 0.36, y + 1.95, y + 2.7, WH);
    face(s - 0.33, s + 0.33, y + 1.98, y + 2.67, 0.014, [0.06, 0.2, 0.62]); face(s - 0.06, s + 0.06, y + 2.05, y + 2.42, 0.02, WH); face(s - 0.2, s + 0.2, y + 2.42, y + 2.56, 0.024, RED);
    const [x, z] = at(o, s); B.statics.push(makeStatic(x, y + 1.2, z, 0.05, 1.4, 0.05, 0, { building: true, deco: true }));
  };
  if (!e.open) { // 先に進めない所: 道のはばいっぱいの柵
    const half = Math.max(1, hw - 0.5) / 2; guard(-0.5, -half - 0.05, half - 0.1, 0); guard(-0.5, half + 0.05, half - 0.1, 0); sign(-0.25, 0);
    return;
  }
  const { r, c } = e, inC = (o) => Math.sqrt(Math.max(0, r * r - (o - c) * (o - c)));
  // 舗装: 横 9 × 奥 11 の格子（道の端の 1.6m は坂）
  const os = [-PAD_RAMP, -PAD_RAMP / 2, 0.001]; for (let k = 1; k <= 10; k++) os.push((c + r) * (1 - Math.cos(k / 10 * Math.PI)) / 2);
  const nS = 8, b0 = road.count;
  for (const o of os) for (let i = 0; i <= nS; i++) {
    const hs = o <= 0 ? hw : inC(o), s = hs * (i / nS * 2 - 1), [x, z] = at(o, s), h = o <= 0 ? roadHeight(x, z) + CURB * (1 + o / PAD_RAMP) + 0.034 : smoothHeightAt(x, z) + CURB + 0.036;
    road.v(x, h, z, 0, 1, 0, roadU('plain', 0.06 + 0.88 * (s + r) / (2 * r)), o / ROAD_V_M);
  }
  for (let j = 0; j < os.length - 1; j++) for (let i = 0; i < nS; i++) { const A = b0 + j * (nS + 1) + i; if (dx) road.quad(A, A + 1, A + nS + 2, A + nS + 1); else road.quad(A, A + nS + 1, A + nS + 2, A + 1); }
  // ふちの縁石と、内がわの白線。a: 道の向きから測った角（道とつながる所はあける）
  const a0 = Math.PI - Math.acos(Math.min(1, c / r)) - 0.02, n = 30, P = (R, a) => [c + Math.cos(a) * R, Math.sin(a) * R];
  for (let k = 0; k < n; k++) {
    const a = -a0 + 2 * a0 * k / n, b = -a0 + 2 * a0 * (k + 1) / n, V = (R, t, h) => { const [o, s] = P(R, t), q = at(o, s); return [q[0], smoothHeightAt(q[0], q[1]) + CURB + h, q[1]]; };
    const m = (a + b) / 2, nx = dx * Math.cos(m) + rx * Math.sin(m), nz = dz * Math.cos(m) + rz * Math.sin(m), U = [0, 0, 0.3, 0, 0.3, 0.1, 0, 0.1];
    W.col = [0.86, 0.86, 0.84];
    W.face(V(r, a, 0), V(r, b, 0), V(r, b, 0.12), V(r, a, 0.12), -nx, 0, -nz, U); W.face(V(r, a, 0.12), V(r, b, 0.12), V(r + 0.18, b, 0.12), V(r + 0.18, a, 0.12), 0, 1, 0, U); W.face(V(r + 0.18, a, -0.45), V(r + 0.18, b, -0.45), V(r + 0.18, b, 0.12), V(r + 0.18, a, 0.12), nx, 0, nz, U);
    const u = roadU('stop', 0.5), w0 = V(r - 0.62, a, 0.05), w1 = V(r - 0.62, b, 0.05), w2 = V(r - 0.48, b, 0.05), w3 = V(r - 0.48, a, 0.05); mk.face(w0, w1, w2, w3, 0, 1, 0, [u, k * 0.1, u, k * 0.1 + 0.1, u, k * 0.1 + 0.1, u, k * 0.1]);
  }
  for (const a of [-0.62, 0, 0.62]) { const [o, s] = P(r + 0.45, a); guard(o, s, 1.35, a); }
  sign(...P(r + 0.75, 0));
}
