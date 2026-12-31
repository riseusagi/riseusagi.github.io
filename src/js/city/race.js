// レースの相手の走り。車線の上に走行ラインを引き、曲がれる限界の速さで走る。順位もこのラインの道のりで比べる
import { heightAt, lanePoint, lineCenter, lineClass, nodeS, ROADS } from './world.js';
import { clamp } from './noise.js';
const STEP = 3, _l = { x: 0, z: 0, dx: 0, dz: 0 }, _c = { x: 0, z: 0 };

// st: 出発 { x, z, a, i, s, dir }、nodes: 通る交差点 → { P: [{ x, z, rt（右へ寄れる幅）, lt, k（曲がり） }], len }
export function raceLine(st, nodes) {
  const raw = [], E = []; // E: 辺ごとの { a, i, dir, s0, s1 }
  let px = null, pz = null;
  nodes.forEach(([cx, cz], j) => {
    const a = j ? (px === cx ? 0 : 1) : st.a, i = a === 0 ? cx : cz, k = a === 0 ? cz : cx, s1 = nodeS(a, i, k), s0 = j ? nodeS(a, i, a === 0 ? pz : px) : st.s;
    E.push({ a, i, s0, s1, dir: j ? Math.sign(s1 - s0) : st.dir }); px = cx; pz = cz;
  });
  const I = E.map((e) => { const R = ROADS[lineClass(e.i)]; return { hw: R.hw, lx: R.median + R.laneW / 2, lw: R.laneW, one: R.lanes < 2 }; });
  // 道の中心から右へ off ずらした点
  const at = (e, s, off) => { lineCenter(e.a, e.i, s, _c); lanePoint(e.a, e.i, s, e.dir, 0, _l); return { x: _c.x - _l.dz * off, z: _c.z + _l.dx * off }; };
  // 曲がる側（1 右・-1 左・0 まっすぐ）と、外側から入って外側へ出る位置。中央分離帯のある道では反対側へはみ出さない
  const side = E.map((e, j) => { const n = E[j + 1]; if (!n || n.a === e.a) return 0; const dx = e.a ? e.dir : 0, dz = e.a ? 0 : e.dir, nx = n.a ? n.dir : 0, nz = n.a ? 0 : n.dir; return dx * nz - dz * nx > 0 ? 1 : -1; });
  const out = (q, t) => (!t ? q.lx : q.one ? -t * (q.hw - 2.1) : t > 0 ? q.lx : q.lx + q.lw);
  let cut = -45; // この辺の始めで切り落とす長さ（出発は 45m うしろから）
  E.forEach((e, j) => {
    const n = E[j + 1], q = I[j], w = I[j + 1], t = side[j], len = Math.abs(e.s1 - e.s0), o0 = j && side[j - 1] ? out(q, side[j - 1]) : q.lx, o1 = out(q, t), oo = t ? out(w, t) : 0; let L = 0;
    if (t) {
      const room = Math.min(q.hw - t * o1, w.hw - t * oo) - 1.4; L = 3.7 * room;
      if (t < 0) { if (!q.one) L = Math.min(L, w.hw + oo); if (!w.one) L = Math.min(L, q.hw + o1); }
      L = clamp(L, 7, Math.min(30, len * 0.4));
    }
    const end = len + (t ? -t * oo - L : -0.1), offAt = (s) => { const k = clamp((s - Math.max(0, cut) - 4) / Math.max(20, Math.min(70, end - 12)), 0, 1); return o0 + (o1 - o0) * k * k * (3 - 2 * k); };
    for (let s = cut; s < end; s += STEP) { const o = offAt(s); raw.push({ ...at(e, e.s0 + e.dir * s, o), rt: Math.max(0, q.hw - o - 1.6), lt: Math.max(0, q.one ? q.hw + o - 1.6 : o - q.lx) }); }
    cut = 0;
    if (t) { // 線どうしが交わる点 C をはさんで、前後 L を丸くつなぐ
      const A = at(e, e.s0 + e.dir * end, o1), C = at(e, e.s0 + e.dir * (len - t * oo), o1), b0 = L + t * o1, B = at(n, n.s0 + n.dir * b0, oo), m = Math.ceil(L * 1.7 / STEP);
      for (let k = 0; k < m; k++) { const h = k / m, u = 1 - h; raw.push({ x: u * u * A.x + 2 * u * h * C.x + h * h * B.x, z: u * u * A.z + 2 * u * h * C.z + h * h * B.z, rt: 0, lt: 0 }); }
      cut = Math.max(0, b0);
    }
  });
  // 等間隔に並べ直して、曲がりを出す
  const P = [raw[0]]; let acc = 0;
  for (let j = 1; j < raw.length; j++) { let a = raw[j - 1]; const b = raw[j]; let d = Math.hypot(b.x - a.x, b.z - a.z), t0 = STEP - acc; while (t0 <= d) { const t = t0 / d; P.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, rt: b.rt, lt: b.lt }); t0 += STEP; } acc = d - (t0 - STEP); }
  const n = P.length, dir = (j) => { const a = P[Math.max(0, j - 2)], b = P[Math.min(n - 1, j + 2)]; return Math.atan2(b.x - a.x, b.z - a.z); };
  for (let j = 0; j < n; j++) { let d = dir(Math.min(n - 1, j + 2)) - dir(Math.max(0, j - 2)); d = Math.atan2(Math.sin(d), Math.cos(d)); P[j].k = Math.abs(d) / (STEP * 4); P[j].dx = Math.sin(dir(j)); P[j].dz = Math.cos(dir(j)); }
  for (let pass = 0; pass < 4; pass++) for (let j = 1; j < n - 1; j++) { P[j].rt = Math.min(P[j].rt, P[j - 1].rt + 0.35, P[j + 1].rt + 0.35); P[j].lt = Math.min(P[j].lt, P[j - 1].lt + 0.35, P[j + 1].lt + 0.35); }
  return { P, len: (n - 1) * STEP };
}
// 位置 → ラインの道のり（m）。前の位置 s のまわりだけを探す
export function along(L, x, z, s, back = 20, fwd = 45) {
  const P = L.P, a = Math.max(0, Math.floor((s - back) / STEP)), b = Math.min(P.length - 1, Math.ceil((s + fwd) / STEP)); let bd = 1e9, bs = s;
  for (let j = a; j <= b; j++) { const p = P[j], rx = x - p.x, rz = z - p.z, d = rx * rx + rz * rz; if (d < bd) { bd = d; bs = j * STEP + clamp(rx * p.dx + rz * p.dz, -STEP, STEP); } }
  return { s: Math.max(0, bs), d: Math.sqrt(bd) };
}
const power = (c) => { if (!c._pMax) for (const [n, t] of c.spec.torque || []) c._pMax = Math.max(c._pMax || 0, n * t / (60 / (2 * Math.PI)) * 0.9); return (c._pMax || 9e4) * (c.tuneE || 1) / c.body.mass; };
// 自分の車に見合う力にする（j: 0 がいちばん速い）
export function matchCar(c, me, j) {
  const base = power(c), want = clamp(power(me) * (1.04 - j * 0.07), base * 1.3, base * 3.4);
  c.tuneE = want / base; c.tuneG = clamp((me.spec.mu || 1) * (me.tuneG || 1) / c.spec.mu * 1.08, 1.3, 1.9); c.tuneB = 1.5;
  c.rival = { s: 0, off: 0, skill: 1.03 - j * 0.045, e: c.tuneE, done: false, stuck: 0, rev: 0 };
}

// mine: 自分の道のり、cars: ほかの車（よける相手）
export function raceDrive(c, L, dt, mine, cars) {
  const r = c.rival, b = c.body, pos = b.pos, f = b.ax[2], l = b.ax[0], I = c.input, P = L.P, v = Math.max(0, c.vf);
  const q = along(L, pos.x, pos.z, r.s); r.s = q.s;
  // 自分より遅れたら少し速く、離しすぎたら少し待つ
  const gap = r.s - mine, k = clamp(gap < 0 ? 1 - gap / 400 : 1 - Math.max(0, gap - 40) / 550, 0.8, 1.2); c.tuneE = r.e * (k > 1 ? 1 + (k - 1) * 1.6 : k);
  const g = c.spec.mu * c.tuneG * 9.81 * 0.75 * r.skill * r.skill * Math.min(k, 1.07), j0 = Math.floor(r.s / STEP);
  let vt = 75; const far = Math.ceil((v * v / 14 + 25) / STEP);
  for (let j = j0; j < Math.min(P.length, j0 + far); j++) { const vc2 = g / Math.max(P[j].k, 1e-4), d = Math.max(0, (j - j0) * STEP - 2); vt = Math.min(vt, Math.sqrt(vc2 + 2 * 7.5 * d)); }
  // 前の車をよける
  const here = P[Math.min(P.length - 1, j0 + Math.ceil(v * 0.4 / STEP))]; let want = 0, near = 8 + v * 0.8;
  for (const o of cars) {
    if (o === c || !o.body) continue; const rx = o.body.pos.x - pos.x, rz = o.body.pos.z - pos.z, on = rx * f.x + rz * f.z, ol = rx * l.x + rz * l.z;
    if (on < 0.5 || on > near || Math.abs(ol) > 2.6 || (o.vf > v + 1 && on > 6)) continue;
    near = on; const cur = r.off; want = ol > 0 || here.lt < 0.5 ? Math.min(here.rt, cur + 2.8 + ol) : Math.max(-here.lt, cur - 2.8 + ol);
    if (on < 7 && Math.abs(ol) < 1.7 && !(o.rival && o.rival.s <= r.s + 2)) vt = Math.min(vt, Math.max(4, (o.vf || 0) + 1.5));
  }
  want = clamp(want, -here.lt, here.rt); r.off += clamp(want - r.off, -4 * dt, 4 * dt);
  const Ld = 5 + v * 0.34, t = P[Math.min(P.length - 1, Math.round((r.s + Ld) / STEP))], tx = t.x - t.dz * r.off, tz = t.z + t.dx * r.off;
  const dx = tx - pos.x, dz = tz - pos.z, D = Math.max(3, Math.hypot(dx, dz)), lat = dx * l.x + dz * l.z, on = dx * f.x + dz * f.z;
  let st = clamp(-Math.atan(c.spec.geo.wb * 2 * lat / (D * D)) / c.maxSteer(), -1, 1); if (on < 0) st = lat > 0 ? -1 : 1;
  I.hand = 0;
  if (r.rev > 0) { r.rev -= dt; I.up = 0; I.down = 1; I.steer = -st; return; }
  if (on < 0) vt = Math.min(vt, 7);
  const err = vt - v; I.up = clamp(err * 0.5 + 0.3, 0, 1); I.down = err < -0.8 ? clamp(-err * 0.35, 0, 1) : 0; if (I.down) I.up = 0; I.steer = st;
  r.stuck = v < 1.5 ? r.stuck + dt : Math.max(0, r.stuck - dt * 2); r.lost = v > 4 && q.d < 14 && b.ax[1].y > 0.3 ? 0 : (r.lost || 0) + dt;
  if (r.stuck > 1.6 && r.lost < 3) { r.stuck = 0.8; r.rev = 1.1; }
  if (r.lost > 3.5) { r.s += 15; const p = P[clamp(Math.round(r.s / STEP), 0, P.length - 1)]; c.spawn(p.x, heightAt(p.x, p.z), p.z, Math.atan2(p.dx, p.dz), 6); r.lost = r.stuck = r.off = 0; } // 動けなくなったら、少し先のラインに戻す
}
