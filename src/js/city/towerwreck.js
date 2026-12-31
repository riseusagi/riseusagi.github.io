// シンボルタワー（tower.js）が壊れる・倒れる。wreck.js の「マスに分けて削る」仕組みに、塔の形をのせる。
// ビルとちがって中身はほとんど空気なので、鉄骨のあるマスだけを数える（air = もともと何もないマス）。
// 支えは、羽根の太さから出した「その高さの強さ」と、鉄骨のつながりで決める: 羽根を 1 枚切っても持ちこたえ、さらに削ると、そこから上が切れた側へ倒れる
import * as THREE from 'three';
import { clamp, lerp } from './noise.js';
import { makeStatic } from './chunks.js';
import { cut } from './wreck.js';
import { TW, towerAt, finSpots } from './tower.js';

const V = THREE.Vector3, CS = 4, NX = 18, NY = 67, LOW = 2; // マス 4m、地面の 2m 下から
const VOL = 14000, LIMIT = 2.8; // VOL: 塔の重さ（ビルの体積 m³ に直した量）、LIMIT: 折れる力（無傷 = 1）
const at3 = (i, j, k) => i + NX * (k + NX * j);

// 塔をマスに分けた元の形。1 度だけ作る
let model = null;
function build(tower) {
  const at = towerAt(), H = NX * CS / 2, s = makeStatic(at.x, at.y - LOW + NY * CS / 2, at.z, H, NY * CS / 2, H, 0, { building: true });
  const air = new Uint8Array(NX * NY * NX).fill(1), polys = [];
  const mark = (v, lo, hi) => {
    if (lo[0] === hi[0] && lo[1] === hi[1] && lo[2] === hi[2]) { air[at3(...lo)] = 0; return; }
    let a = 0; for (let q = 1; q < 3; q++) if (hi[q] - lo[q] > hi[a] - lo[a]) a = q;
    const mid = (lo[a] + hi[a] + 1) >> 1, [x, y] = cut(v, a, mid);
    if (x) { const h = hi.slice(); h[a] = mid - 1; mark(x, lo, h); }
    if (y) { const l = lo.slice(); l[a] = mid; mark(y, l, hi); }
  };
  const p = new V(), n = new V(), n3 = new THREE.Matrix3();
  tower.solid.forEach((m) => {
    const g = m.geometry, A = g.attributes, I = g.index.array; n3.getNormalMatrix(m.matrix);
    for (let t = 0; t < I.length; t += 3) {
      const v = []; n.fromBufferAttribute(A.normal, I[t]).applyMatrix3(n3).normalize();
      for (let k = 0; k < 3; k++) {
        const i = I[t + k]; p.fromBufferAttribute(A.position, i).applyMatrix4(m.matrix);
        v.push([(p.x + H) / CS, (p.y + LOW) / CS, (p.z + H) / CS, A.uv ? A.uv.getX(i) : 0, A.uv ? A.uv.getY(i) : 0, ...(A.color ? [A.color.getX(i), A.color.getY(i), A.color.getZ(i)] : [1, 1, 1])]);
      }
      const N = [n.x, n.y, n.z]; const lo = [], hi = []; polys.push({ g: 0, kind: m.userData.wk, v, n: N, l: N, e: null, lo, hi }); // wreck.js の shape と同じ決め方（少しだけ面の内側のマスに入れる）
      for (let a = 0; a < 3; a++) { let mn = Infinity, mx = -Infinity; for (const q of v) { mn = Math.min(mn, q[a]); mx = Math.max(mx, q[a]); } const sh = N[a] * 0.02, M = a === 1 ? NY : NX; mn -= sh; mx -= sh; lo[a] = clamp(Math.floor(mn + 1e-3), 0, M - 1); hi[a] = Math.max(lo[a], clamp(Math.ceil(mx - 1e-3) - 1, 0, M - 1)); }
      mark(v, lo, hi);
    }
  });
  const bands = []; for (const P of polys) { const i = (P.lo[1] + P.hi[1]) >> 4, b = bands[i] || (bands[i] = { polys: [], lo: 99, hi: -1 }); b.polys.push(P); b.lo = Math.min(b.lo, P.lo[1]); b.hi = Math.max(b.hi, P.hi[1]); }
  // 高さごとの柱: [マス, x, z, 強さ]
  const cols = [], sum = [], c8 = NX / 2;
  for (let j = 0; j < NY; j++) {
    const y = clamp((j + 0.5) * CS - LOW, 0, TW.tip), L = new Map(), put = (u, v, w) => { const i = clamp(Math.floor((u + H) / CS), 0, NX - 1), k = clamp(Math.floor((v + H) / CS), 0, NX - 1), id = at3(i, j, k); if (air[id]) return; const c = L.get(id) || [id, 0, 0, 0]; c[1] += u * w; c[2] += v * w; c[3] += w; L.set(id, c); };
    if (y < TW.gal) for (const [u, v, w] of finSpots(y)) put(u, v, w); else for (const [i, k] of [[c8, c8], [c8 - 1, c8], [c8, c8 - 1], [c8 - 1, c8 - 1]]) put((i + 0.5) * CS - H, (k + 0.5) * CS - H, 0.1);
    const l = [...L.values()].map(([id, a, b, w]) => [id, a / w, b / w, w]); cols.push(l); sum.push(l.reduce((a, c) => a + c[3], 0));
  }
  // どこにもつながっていない小物は、いちばん近い鉄骨といっしょに落ちる
  const alive = []; for (let id = 0; id < air.length; id++) if (!air[id]) alive.push(id);
  const seen = flood(air, NY - 1), par = [], pos = (id) => [id % NX, Math.floor(id / (NX * NX)), Math.floor(id / NX) % NX], ok = alive.filter((id) => seen[id]);
  for (const id of alive) if (!seen[id]) { const a = pos(id); let b = -1, bd = 1e9; for (const o of ok) { const c = pos(o), d = (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2 + (a[2] - c[2]) ** 2; if (d < bd) { bd = d; b = o; } } par.push([id, b]); }
  return (model = { s, air, polys, bands: bands.filter(Boolean), cols, sum, par, cv: VOL / alive.length, n: alive.length });
}
// 先に作っておく（最初の 1 発で引っかからないように）
export function warmTower(tower) { if (!model) build(tower); }
// 作り直す帯
export function towerBands(W) {
  const D = W.G[0].dead; if (!W.was) return (W.bands = model.bands.map((b) => ({ ...b, m: null })));
  const ch = new Uint8Array(NY + 2); for (let id = 0; id < W.n; id++) if (D[id] !== W.was[id]) { const j = Math.floor(id / (NX * NX)); ch[j] = ch[j + 1] = ch[j + 2] = 1; } // ch[j + 1]: 高さ j のとなりまで
  return W.bands.filter((b) => { for (let j = b.lo; j <= b.hi; j++) if (ch[j + 1]) return true; return false; });
}
// 地面から鉄骨をたどる（となり 26 マス）。top: 登れるいちばん上の階
function flood(dead, top) {
  const seen = new Uint8Array(dead.length), st = [];
  for (let q = 0; q < NX * NX; q++) if (!dead[q]) { seen[q] = 1; st.push(q); }
  while (st.length) {
    const id = st.pop(), i = id % NX, j = Math.floor(id / (NX * NX)), k = Math.floor(id / NX) % NX;
    for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (let a = -1; a <= 1; a++) {
      const x = i + a, y = j + b, z = k + c; if (x < 0 || y < 0 || z < 0 || x >= NX || z >= NX || y > top) continue;
      const o = at3(x, y, z); if (!seen[o] && !dead[o]) { seen[o] = 1; st.push(o); }
    }
  }
  return seen;
}

export function openTower(ch, id, tower) {
  const M = model || build(tower), Q = { s: M.s, i: id, n: [NX, NY, NX], cs: [CS, CS, CS], off: 0, dead: M.air.slice(), air: M.air, base: false, cv: M.cv };
  return { ch, tw: tower, G: [Q], n: M.air.length, polys: M.polys, meshes: [], sts: [], falling: 0, fallAt: 0, id, last: null, link: [], adj: new Map(), held: null, vol: VOL, y0: M.s.minY, H: NY * CS, mats: tower.mats };
}

// 落ちるマス（1）の並び。落ちるものがなければ null
export function supportTower(W) {
  const M = model, D = W.G[0].dead, up = new Float32Array(NY + 1), up0 = new Float32Array(NY + 1), now = M.cols.map((L) => L.reduce((a, c) => a + (D[c[0]] ? 0 : c[3]), 0));
  for (let j = NY - 1; j >= 0; j--) { up[j] = up[j + 1] + now[j]; up0[j] = up0[j + 1] + M.sum[j]; }
  let top = NY - 1;
  for (let j = 0; j < NY - 1; j++) {
    if (!M.sum[j] || up[j + 1] < 0.01) continue; // 上に何も残っていない
    const w = now[j]; if (w < 1e-3) { top = j; break; }
    if (w > M.sum[j] * 0.999) continue;
    let x = 0, z = 0, r2 = 0; for (const [id, a, b, m] of M.cols[j]) { r2 += (a * a + b * b) * m; if (!D[id]) { x += a * m; z += b * m; } }
    x /= w; z /= w; r2 /= M.sum[j]; const e = Math.hypot(x, z) || 1e-6, ux = x / e, uz = z / e; let I = 0, c = 0;
    for (const [id, a, b, m] of M.cols[j]) if (!D[id]) { const q = (a - x) * ux + (b - z) * uz; I += q * q * m; c = Math.max(c, Math.abs(q)); }
    const load = lerp(0.45, 1, up[j + 1] / Math.max(1e-6, up0[j + 1]));
    if (M.sum[j] / w * (1 + e * c / (I / w + 0.2 * r2 + 0.5)) * load > LIMIT) { top = j; break; }
  }
  const S = flood(D, top), out = new Uint8Array(W.n); let n = 0;
  for (const [id, p] of M.par) if (!D[id] && !D[p] && S[p]) S[id] = 1;
  for (let id = 0; id < W.n; id++) if (!D[id] && !S[id]) { out[id] = 1; n++; }
  return n ? out : null;
}

// 爆発が、鉄骨のあるマスをかすめただけのとき: いちばん近い鉄骨が壊れる
export function nearSteel(Q, g, z, R) {
  const d = z.map((v, a) => v - g[a]), l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; let best = -1, bd = ((R + 1.5) / CS) ** 2;
  const m = Math.ceil(Math.sqrt(bd)), lo = g.map((v, a) => Math.max(0, Math.floor(Math.min(v, z[a])) - m)), hi = g.map((v, a) => Math.min(Q.n[a] - 1, Math.floor(Math.max(v, z[a])) + m));
  for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) for (let i = lo[0]; i <= hi[0]; i++) {
    const q = at3(i, j, k); if (Q.dead[q]) continue;
    const e = [i + 0.5 - g[0], j + 0.5 - g[1], k + 0.5 - g[2]], t = l2 ? clamp((e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) / l2, 0, 1) : 0, r = (e[0] - d[0] * t) ** 2 + (e[1] - d[1] * t) ** 2 + (e[2] - d[2] * t) ** 2;
    if (r < bd) { bd = r; best = q; }
  }
  return best;
}

// 落ちる塊を、高さで切った箱（6 つまで）で囲む
export function towerBoxes(W, top) {
  const L = [], s = W.G[0].s; let a = NY, b = -1;
  for (let id = 0; id < W.n; id++) if (top[id] === 1) { const j = Math.floor(id / (NX * NX)); a = Math.min(a, j); b = Math.max(b, j); }
  if (b < 0) return L;
  const st = Math.max(4, Math.ceil((b - a + 1) / 6));
  for (let j0 = a; j0 <= b; j0 += st) {
    const j1 = Math.min(b + 1, j0 + st); let n = 0, x0 = 99, x1 = -1, z0 = 99, z1 = -1;
    for (let j = j0; j < j1; j++) for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) if (top[at3(i, j, k)] === 1) { n++; x0 = Math.min(x0, i); x1 = Math.max(x1, i); z0 = Math.min(z0, k); z1 = Math.max(z1, k); }
    if (!n) continue;
    const f = 0.8, h = [(x1 - x0 + 1) * CS / 2 * f, (j1 - j0) * CS / 2 - 0.08, (z1 - z0 + 1) * CS / 2 * f], v = h[0] * h[1] * h[2];
    L.push({ c: new V(s.minX + (x0 + x1 + 1) / 2 * CS, s.minY + (j0 + j1) / 2 * CS, s.minZ + (z0 + z1 + 1) / 2 * CS), h, yaw: 0, v, d: n * W.G[0].cv / (8 * v) });
  }
  return L.sort((p, q) => q.v * q.d - p.v * p.d);
}

// 当たり判定・梯子・エレベーター・灯りを、残った形に合わせる
export function towerRest(W, chunks) {
  const Q = W.G[0], ch = W.ch, s0 = Q.s, cell = (x, y, z) => at3(clamp(Math.floor((x - s0.minX) / CS), 0, NX - 1), clamp(Math.floor((y - s0.minY) / CS), 0, NY - 1), clamp(Math.floor((z - s0.minZ) / CS), 0, NX - 1));
  const gone = (x, y, z) => { const c = cell(x, y, z); return Q.dead[c] && !Q.air[c]; }, add = [];
  // まわり（となりまで）に鉄骨があったのに、もう何も残っていない
  const bare = (x, y, z) => { const c = cell(x, y, z), i = c % NX, k = Math.floor(c / NX) % NX, o = c - i - NX * k; let was = false; for (let b = Math.max(0, k - 1); b <= Math.min(NX - 1, k + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(NX - 1, i + 1); a++) { const q = o + a + NX * b; if (!Q.dead[q]) return false; if (!Q.air[q]) was = true; } return was; };
  for (const s of new Set([...ch.twS, ...W.sts])) {
    if (s.dead) continue;
    if (s.ax[0].x > 0.9999 && s.h[1] < 3 && Math.max(s.h[0], s.h[2]) > 1.7) { // 床・屋根: 残った所だけに切り分ける
      const X = s.h[0] >= s.h[2], a0 = X ? s.minX : s.minZ, a1 = X ? s.maxX : s.maxZ, o = X ? s0.minX : s0.minZ, cs = [a0]; for (let e = (Math.floor((a0 - o) / CS) + 1) * CS + o; e < a1 - 0.05; e += CS) cs.push(e); cs.push(a1);
      const L = []; let any = false;
      for (let i = 0; i + 1 < cs.length; i++) { const m = (cs[i] + cs[i + 1]) / 2; if (gone(X ? m : s.c.x, s.c.y, X ? s.c.z : m)) { any = true; continue; } const l = L[L.length - 1]; if (l && Math.abs(l[1] - cs[i]) < 0.01) l[1] = cs[i + 1]; else L.push([cs[i], cs[i + 1]]); }
      if (!any) continue; s.dead = true;
      for (const [p, q] of L) add.push(makeStatic(X ? (p + q) / 2 : s.c.x, s.c.y, X ? s.c.z : (p + q) / 2, X ? (q - p) / 2 : s.h[0], s.h[1], X ? s.h[2] : (q - p) / 2, 0, { building: s.building, heliport: s.heliport, walkway: s.walkway, steel: s.steel, friction: s.friction }));
    } else for (const f of s.h[1] > 2.5 ? [-0.9, 0, 0.9] : [0]) if (gone(s.c.x, s.c.y + s.h[1] * f, s.c.z)) { s.dead = true; break; }
  }
  for (const s of add) ch.index.add(s);
  W.sts = [...new Set([...ch.twS, ...W.sts, ...add])].filter((s) => !s.dead);
  // 梯子: 切れた所から上はなくなる
  let lad = false;
  for (const l of ch.ladders || []) {
    if (l.s.dead) continue;
    let y = l.g + 0.3; while (y < l.y1 && !gone(l.x, y, l.z + 0.2) && !bare(l.x, y, l.z)) y += 1;
    if (y >= l.y1) continue;
    lad = true; const n = Math.floor((y - l.y0) / 0.3); if (n < 8) l.s.dead = true; else l.y1 = l.y0 + n * 0.3;
  }
  if (lad) chunks.dropLadders(ch, true);
  const at = W.tw.at; let lift = true;
  for (let y = 1; y < TW.ceil; y += CS / 2) for (const u of [-1, 1]) for (const v of [-1, 1]) if (gone(at.x + u, at.y + y, at.z + v)) lift = false;
  W.tw.damage(lift, (x, y, z) => !gone(at.x + x, at.y + y, at.z + z) && !bare(at.x + x, at.y + y, at.z + z));
}
