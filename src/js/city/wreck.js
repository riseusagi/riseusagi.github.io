// 建物が壊れる・崩れる。建物の当たり箱を小さなマスに分け、爆発の近くのマスをなくして、見た目と当たり判定を作り直す。
// 下から支えられなくなったマスは落ちる。たくさん失った建物は、上の階が下の階を順につぶしながら、まるごと崩れる。
// 結果は「当たった場所の一覧」だけで決まる（順番によらない）ので、離れて戻っても、オンラインのほかの人の画面でも同じ形になる。
// 保存はしない: ページを開きなおすと元に戻る
import * as THREE from 'three';
import { heightAt } from './world.js';
import { rng, hashi, clamp } from './noise.js';
import { MeshBuilder } from './meshbuilder.js';
import { TILE } from './textures.js';
import { makeStatic } from './chunks.js';

const V = THREE.Vector3;
const DIR = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const MAX_HITS = 600, SPAN = 3; // SPAN: 横にのびて持ちこたえられるマスの数
const h3 = (a, b, c, d) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + d * 53.3) * 43758.5453; return s - Math.floor(s); };
const DUST = [0.62, 0.58, 0.52];

// 2 つの箱が触れているか（すき間 g まで）
function touch(a, b, g) {
  if (a.minY > b.maxY + g || b.minY > a.maxY + g) return false;
  const dx = b.c.x - a.c.x, dz = b.c.z - a.c.z;
  for (const s of [a, b]) for (const k of [0, 2]) {
    const A = s.ax[k], pr = (q) => q.h[0] * Math.abs(q.ax[0].x * A.x + q.ax[0].z * A.z) + q.h[2] * Math.abs(q.ax[2].x * A.x + q.ax[2].z * A.z);
    if (Math.abs(dx * A.x + dz * A.z) > pr(a) + pr(b) + g) return false;
  }
  return true;
}
// 凸多角形を軸 a の値 m で 2 つに切る
function cut(P, a, m) {
  const L = [], H = [];
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], dp = p[a] - m, dq = q[a] - m;
    if (dp <= 1e-6) L.push(p); if (dp >= -1e-6) H.push(p);
    if ((dp < -1e-6 && dq > 1e-6) || (dp > 1e-6 && dq < -1e-6)) { const t = dp / (dp - dq), r = p.map((v, k) => v + (q[k] - v) * t); r[a] = m; L.push(r); H.push(r); }
  }
  return [L.length > 2 ? L : null, H.length > 2 ? H : null];
}

// 三角形の上で、ずらした量（マス単位）から模様の座標（uv）の変わり方を出す
function grad(v) {
  const e = [0, 1, 2].map((k) => v[1][k] - v[0][k]), f = [0, 1, 2].map((k) => v[2][k] - v[0][k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const ee = dot(e, e), ef = dot(e, f), ff = dot(f, f), D = ee * ff - ef * ef || 1e-9;
  return [...[0, 1, 2].map((k) => (ff * e[k] - ef * f[k]) / D), ...[0, 1, 2].map((k) => (ee * f[k] - ef * e[k]) / D), v[1][3] - v[0][3], v[1][4] - v[0][4], v[2][3] - v[0][3], v[2][4] - v[0][4]];
}

// 当たりの範囲 [minX, maxX, minY, maxY, minZ, maxZ]
function box6(h, r) { const o = []; for (let k = 0; k < 3; k++) { const e = h.length > 6 ? h[4 + k] : h[k]; o.push(Math.min(h[k], e) - r, Math.max(h[k], e) + r); } return o; }

export class Wreck {
  constructor(GM, scene, M, chunks) {
    this.GM = GM; this.scene = scene; this.M = M; this.chunks = chunks;
    this.store = new Map(); // 街区のキー → 当たった場所 [x, y, z, 半径] の並び
    this.dirty = new Set(); this.wait = new Set(); this.falls = []; this.fires = [];
    this.bits = []; this.im = null; this.q = 1;
    chunks.onLoaded = (ch) => this.replay(ch);
  }

  // ------------------------------------------------------------ 当たった
  // p: 場所、R: 壊れる半径（m）。opt.to: そこまでまっすぐつらぬく（ビームの風穴・飛行機の突入）
  raze(p, R, opt = {}) {
    const ch0 = this.chunks, G = 100, r = R + 3, e = opt.to || p, hit = (opt.to ? [p.x, p.y, p.z, R, e.x, e.y, e.z] : [p.x, p.y, p.z, R]).map((v) => Math.round(v * 100) / 100);
    let any = false;
    for (let cz = Math.floor((Math.min(p.z, e.z) - r) / G); cz <= Math.floor((Math.max(p.z, e.z) + r) / G); cz++) for (let cx = Math.floor((Math.min(p.x, e.x) - r) / G); cx <= Math.floor((Math.max(p.x, e.x) + r) / G); cx++) {
      const k = ch0.key(cx, cz), ch = ch0.get(cx, cz);
      if (!ch) { if (opt.remote) this.keep(k, hit); continue; }
      const L = this.strike(ch, hit);
      if (!L.length) continue;
      any = true; this.keep(k, hit);
      for (const W of L) {
        W.mine = !opt.remote; W.by = !!opt.byPlayer; W.last = hit;
        this.dirty.add(W);
        if (!W.fallAt && this.support(W)) { W.fallAt = this.GM.time + (W.H > 30 ? 1.1 : 0.35); this.wait.add(W); } // きしんでから落ちる
      }
    }
    if (!any) return false;
    if (!opt.remote && this.GM.net && this.GM.net.on) this.GM.net.sync.wreckOut(hit);
    if (!opt.quiet) this.burst(p, R);
    return true;
  }
  keep(k, hit) {
    let l = this.store.get(k); if (!l) this.store.set(k, l = []);
    if (l.length < MAX_HITS) l.push(hit);
  }
  // 参加したとき: ホストの世界で前に壊れた分（音や崩れる動きなし）
  preload(hit) {
    const r = hit[3] + 3, C = this.chunks, L = new Set(), b = box6(hit, r);
    for (let cz = Math.floor(b[4] / 100); cz <= Math.floor(b[5] / 100); cz++) for (let cx = Math.floor(b[0] / 100); cx <= Math.floor(b[1] / 100); cx++) {
      const ch = C.get(cx, cz); this.keep(C.key(cx, cz), hit);
      if (ch) for (const W of this.strike(ch, hit)) L.add(W);
    }
    for (const W of L) { for (let k = 0, m; k < 4 && (m = this.support(W)); k++) this.drop(W, m); this.dirty.add(W); }
  }
  all() { const S = new Set(); for (const l of this.store.values()) for (const h of l) S.add(h); return [...S]; }

  // 街区の中の建物に当てる → 形が変わった建物
  strike(ch, h) {
    const out = [], b = box6(h, h[3] + 1.5), off = (s) => s.minX > b[1] || s.maxX < b[0] || s.minY > b[3] || s.maxY < b[2] || s.minZ > b[5] || s.maxZ < b[4];
    if (!ch.blds || !ch.blds.length) return out;
    let near = false;
    for (const s of ch.blds) if (!off(s)) { near = true; break; }
    if (!near) return out;
    const X = ch.wr || (ch.wr = this.survey(ch)), done = new Set();
    X.S.forEach((s, i) => {
      if (off(s)) return;
      const c = X.cl[i]; if (done.has(c)) return; done.add(c);
      const W = X.W.get(c) || this.open(ch, X, c);
      if (this.bite(W, h)) out.push(W);
    });
    return out;
  }
  // 街区の建物を、くっついている箱ごとにまとめる
  survey(ch) {
    const S = ch.blds, cl = S.map((_, i) => i), root = (i) => (cl[i] === i ? i : (cl[i] = root(cl[i])));
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) if (touch(S[i], S[j], 0.12)) cl[root(j)] = root(i);
    return { S, cl: S.map((_, i) => root(i)), W: new Map(), own: null };
  }
  // 三角形がどの箱のものか（壁・屋根・屋上の設備・看板）
  owners(ch, X) {
    const all = X.S.concat(ch.bldsX || []);
    return [ch.mBld, ch.mNeon, ch.mWalk].map((m, kind) => {
      if (!m) return null;
      const I = m.geometry.index.array, P = m.geometry.attributes.position.array, O = new Int16Array(I.length / 3).fill(-1), ox = ch.cx * 100, oz = ch.cz * 100;
      for (let t = 0; t < O.length; t++) {
        const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
        const x = (P[a] + P[b] + P[c]) / 3 + ox, y = (P[a + 1] + P[b + 1] + P[c + 1]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3 + oz;
        let best = Infinity;
        for (let i = 0; i < all.length; i++) {
          const s = all[i]; if (x < s.minX - 3 || x > s.maxX + 3 || z < s.minZ - 3 || z > s.maxZ + 3) continue;
          const dx = x - s.c.x, dz = z - s.c.z;
          const u = Math.max(0, Math.abs(dx * s.ax[0].x + dz * s.ax[0].z) - s.h[0]), w = Math.max(0, Math.abs(dx * s.ax[2].x + dz * s.ax[2].z) - s.h[2]), d = Math.hypot(u, w);
          if (d > (kind === 2 ? 0.5 : 2.5) || (kind === 2 && y < s.minY + 2.5)) continue;
          const q = d + (y > s.maxY ? (y - s.maxY) * 0.05 : y < s.minY ? s.minY - y : 0);
          if (q < best) { best = q; O[t] = i < X.S.length ? i : -1; }
        }
      }
      return O;
    });
  }
  // 建物をマスに分け、街区のメッシュから三角形を抜きとる
  open(ch, X, c) {
    if (!X.own) X.own = this.owners(ch, X);
    const W = { ch, G: [], n: 0, polys: [], meshes: [], sts: [], falling: 0, fallAt: 0, id: c, last: null };
    const map = new Map();
    let vol = 0, y0 = Infinity, y1 = -Infinity;
    X.S.forEach((s, i) => { if (X.cl[i] === c) { vol += s.h[0] * s.h[1] * s.h[2] * 8; y0 = Math.min(y0, s.minY); y1 = Math.max(y1, s.maxY); } });
    const sc = Math.max(1, Math.cbrt(vol / (3.5 * 3.5 * 3.5) / 3600));
    X.S.forEach((s, i) => {
      if (X.cl[i] !== c) return;
      const n = [0, 1, 2].map((k) => Math.max(1, Math.round(s.h[k] * 2 / (3.5 * sc)))), cs = n.map((v, k) => s.h[k] * 2 / v);
      map.set(i, W.G.length);
      W.G.push({ s, i, n, cs, off: W.n, dead: new Uint8Array(n[0] * n[1] * n[2]), base: s.minY < Math.min(y0 + 2.5, 1e9) || s.minY < heightAt(s.c.x, s.c.z) + 1.5 });
      W.n += n[0] * n[1] * n[2];
    });
    W.vol = vol; W.y0 = y0; W.H = y1 - y0;
    [ch.mBld, ch.mNeon, ch.mWalk].forEach((m, kind) => {
      const O = X.own[kind]; if (!O) return;
      const g = m.geometry, I = g.index.array, A = g.attributes, ox = ch.cx * 100, oz = ch.cz * 100;
      let ch1 = false;
      for (let t = 0; t < O.length; t++) {
        const gi = map.get(O[t]); if (gi === undefined) continue;
        const Q = W.G[gi], s = Q.s, ia = I[t * 3], v = [];
        for (let k = 0; k < 3; k++) {
          const j = I[t * 3 + k], dx = A.position.getX(j) + ox - s.c.x, dz = A.position.getZ(j) + oz - s.c.z;
          v.push([(dx * s.ax[0].x + dz * s.ax[0].z + s.h[0]) / Q.cs[0], (A.position.getY(j) - s.minY) / Q.cs[1], (dx * s.ax[2].x + dz * s.ax[2].z + s.h[2]) / Q.cs[2], A.uv.getX(j), A.uv.getY(j), A.color.getX(j), A.color.getY(j), A.color.getZ(j)]);
        }
        const nx = A.normal.getX(ia), nz = A.normal.getZ(ia);
        W.polys.push({ g: gi, kind, v, n: [nx, A.normal.getY(ia), nz], l: [nx * s.ax[0].x + nz * s.ax[0].z, A.normal.getY(ia), nx * s.ax[2].x + nz * s.ax[2].z], e: A.atile ? [A.atile.getX(ia), A.atile.getY(ia), A.atile.getZ(ia), A.atile.getW(ia)] : null });
        I[t * 3 + 1] = I[t * 3 + 2] = ia; ch1 = true; // つぶれた三角形にして消す
      }
      if (ch1) g.index.needsUpdate = true;
    });
    // 別の箱どうしのつながり（塔と土台など）
    W.link = [];
    if (W.G.length > 1) for (const Q of W.G) this.each(Q, (i, j, k, id) => {
      for (const d of [[0, 0, 0], ...DIR]) {
        const e = [i, j, k].map((v, a) => v + d[a]);
        if (d.some((v) => v) && e.every((v, a) => v >= 0 && v < Q.n[a])) continue;
        const w = this.world(Q, i + 0.5 + d[0] * (0.5 + 0.8 / Q.cs[0]), j + 0.5 + d[1] * (0.5 + 0.8 / Q.cs[1]), k + 0.5 + d[2] * (0.5 + 0.8 / Q.cs[2]));
        for (const T of W.G) { if (T === Q) continue; const o = this.cellAt(T, w[0], w[1], w[2], 0.3); if (o >= 0) W.link.push([id, o, d[1]]); }
      }
    });
    W.adj = new Map();
    const ad = (a, b, up) => { let l = W.adj.get(a); if (!l) W.adj.set(a, l = []); l.push(b, up); };
    for (const [a, b, dy] of W.link) { ad(a, b, dy > 0 ? 1 : 0); ad(b, a, dy < 0 ? 1 : 0); }
    W.held = null; W.held = this.support(W, true); // もともと宙にある物（看板など）は落とさない
    X.W.set(c, W);
    for (const Q of W.G) Q.s.dead = true;
    return W;
  }
  each(Q, f) { const [a, b, c] = Q.n; let q = 0; for (let j = 0; j < b; j++) for (let k = 0; k < c; k++) for (let i = 0; i < a; i++, q++) f(i, j, k, Q.off + q, q); }
  world(Q, gx, gy, gz) {
    const s = Q.s, x = gx * Q.cs[0] - s.h[0], z = gz * Q.cs[2] - s.h[2];
    return [s.c.x + x * s.ax[0].x + z * s.ax[2].x, s.minY + gy * Q.cs[1], s.c.z + x * s.ax[0].z + z * s.ax[2].z];
  }
  grid(Q, x, y, z) {
    const s = Q.s, dx = x - s.c.x, dz = z - s.c.z;
    return [(dx * s.ax[0].x + dz * s.ax[0].z + s.h[0]) / Q.cs[0], (y - s.minY) / Q.cs[1], (dx * s.ax[2].x + dz * s.ax[2].z + s.h[2]) / Q.cs[2]];
  }
  cellAt(Q, x, y, z, tol) {
    const g = this.grid(Q, x, y, z);
    for (let a = 0; a < 3; a++) { const t = tol / Q.cs[a]; if (g[a] < -t || g[a] > Q.n[a] + t) return -1; g[a] = clamp(Math.floor(g[a]), 0, Q.n[a] - 1); }
    return Q.off + g[0] + Q.n[0] * (g[2] + Q.n[2] * g[1]);
  }
  // 爆発の近くのマスをなくす
  bite(W, h) {
    let n = 0;
    for (const Q of W.G) {
      const g = this.grid(Q, h[0], h[1], h[2]), R = h[3], cs = Q.cs, z = h.length > 6 ? this.grid(Q, h[4], h[5], h[6]) : g;
      const lo = g.map((v, a) => Math.max(0, Math.floor(Math.min(v, z[a]) - R * 1.2 / cs[a]))), hi = g.map((v, a) => Math.min(Q.n[a] - 1, Math.floor(Math.max(v, z[a]) + R * 1.2 / cs[a])));
      const D = g.map((v, a) => (z[a] - v) * cs[a]), L2 = D[0] * D[0] + D[1] * D[1] + D[2] * D[2];
      for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) for (let i = lo[0]; i <= hi[0]; i++) {
        const ex = (i + 0.5 - g[0]) * cs[0], ey = (j + 0.5 - g[1]) * cs[1], ez = (k + 0.5 - g[2]) * cs[2], t = L2 ? clamp((ex * D[0] + ey * D[1] + ez * D[2]) / L2, 0, 1) : 0;
        const d = Math.hypot(ex - D[0] * t, ey - D[1] * t, ez - D[2] * t);
        const q = i + Q.n[0] * (k + Q.n[2] * j);
        if (!Q.dead[q] && d < R * (0.85 + 0.35 * h3(i, j, k, Q.i))) { Q.dead[q] = 1; n++; }
      }
      // いちばん近いマス（つらぬいた線の通り道のマス）は必ず壊れる
      const N = L2 ? Math.ceil(Math.sqrt(L2)) : 0;
      for (let q0 = 0; q0 <= N; q0++) {
        const f = N ? q0 / N : 0, w = g.map((v, a) => v + (z[a] - v) * f), m = w.map((v, a) => clamp(v, 0, Q.n[a]));
        if (Math.hypot(...m.map((v, a) => (v - w[a]) * cs[a])) > (N ? 0.05 : 1.3)) continue;
        const c = m.map((v, a) => Math.min(Q.n[a] - 1, Math.floor(v))), q = c[0] + Q.n[0] * (c[2] + Q.n[2] * c[1]);
        if (!Q.dead[q]) { Q.dead[q] = 1; n++; }
      }
    }
    return n;
  }
  // 支えを調べる。落ちるマス（1）の並び。落ちるものがなければ null。全体が持たなければ .all = true
  support(W, first = false) {
    const D = new Uint8Array(W.n).fill(9), weak = [], info = new Array(W.n);
    let deadV = 0;
    for (const Q of W.G) {
      const A = Q.n[0] * Q.n[2], cv = Q.cs[0] * Q.cs[1] * Q.cs[2], wk = new Uint8Array(Q.n[1]);
      for (let j = 0; j < Q.n[1]; j++) { let a = 0; for (let q = j * A; q < (j + 1) * A; q++) if (Q.dead[q]) deadV += cv; else a++; wk[j] = a < A && (a / A < 0.55 || this.snaps(Q, j, a)) ? 1 : 0; } // 柱が足りない階は上を支えられない
      weak.push(wk);
      this.each(Q, (i, j, k, id, q) => { info[id] = Q.dead[q] ? null : [Q, i, j, k, wk[j]]; });
    }
    const lv = [[], [], [], []], put = (id, d) => { if (info[id] && d < D[id] && d <= SPAN) { D[id] = d; lv[d].push(id); } };
    for (const Q of W.G) if (Q.base) for (let q = 0; q < Q.n[0] * Q.n[2]; q++) put(Q.off + q, 0);
    if (W.held) for (let id = 0; id < W.n; id++) if (W.held[id]) put(id, 0);
    for (let d = 0; d <= SPAN; d++) while (lv[d].length) {
      const id = lv[d].pop(); if (D[id] !== d) continue;
      const [Q, i, j, k, wk] = info[id], nx = Q.n[0], A = nx * Q.n[2], st = first ? 0 : 1;
      if (j + 1 < Q.n[1] && !wk) put(id + A, d);
      if (j > 0) put(id - A, d + st);
      if (i > 0) put(id - 1, d + st); if (i + 1 < nx) put(id + 1, d + st);
      if (k > 0) put(id - nx, d + st); if (k + 1 < Q.n[2]) put(id + nx, d + st);
      const l = W.adj.get(id); if (l) for (let q = 0; q < l.length; q += 2) if (!(l[q + 1] && wk)) put(l[q], d + (l[q + 1] ? 0 : st));
    }
    const out = new Uint8Array(W.n); let n = 0;
    for (let id = 0; id < W.n; id++) if (info[id] && D[id] === 9) { out[id] = 1; n++; const c = info[id][0].cs; deadV += c[0] * c[1] * c[2]; }
    if (first) return n ? out : null;
    out.all = deadV > W.vol * 0.62 && deadV < W.vol * 0.9999;
    if (out.all) for (let id = 0; id < W.n; id++) if (info[id]) out[id] = 1;
    return n || out.all ? out : null;
  }
  // つながっていても、残りが細い・片寄っている階は曲げに負けて折れる。
  // 壊れる前を 1 とした力 = 圧縮 × (1 + 曲げ)。上が高くて細い建物ほど小さな力で折れる
  snaps(Q, j, a) {
    if (!a) return true;
    const nx = Q.n[0], nz = Q.n[2], A = nx * nz, cs = Q.cs;
    let sx = 0, sz = 0, xx = 0, zz = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      if (Q.dead[i + nx * (k + nz * j)]) continue;
      const x = (i + 0.5 - nx / 2) * cs[0], z = (k + 0.5 - nz / 2) * cs[2];
      sx += x; sz += z; xx += x * x; zz += z * z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    const f = (s, q, lo, hi, c) => { const e = s / a, I = q / a - e * e + c * c / 12; return Math.abs(e) * Math.max(hi + c / 2 - e, e - lo + c / 2) / I; };
    const bend = f(sx, xx, x0, x1, cs[0]) + f(sz, zz, z0, z1, cs[2]);
    const slim = clamp((Q.n[1] - 1 - j) * cs[1] / Math.min(nx * cs[0], nz * cs[2]) / 4, 0, 1);
    return A / a * (1 + bend) > 4 - 1.2 * slim;
  }
  drop(W, m) { for (const Q of W.G) for (let q = 0; q < Q.dead.length; q++) if (m[Q.off + q]) Q.dead[q] = 1; }

  // 読みこんだ街区に、前に壊れた分をまとめて効かせる
  replay(ch) {
    const L = this.store.get(this.chunks.key(ch.cx, ch.cz)); if (!L) return;
    const T = new Set();
    for (const h of L) for (const W of this.strike(ch, h)) T.add(W);
    for (const W of T) { for (let k = 0, m; k < 4 && (m = this.support(W)); k++) this.drop(W, m); this.rebuild(W); }
  }

  // ------------------------------------------------------------ 見た目と当たり箱を作る
  // on(id): 描くマスか。lay: 階ごとに三角形を分ける（上から順に消していくため）
  shape(W, on, ox, oz, { rubble = false, lay = false } = {}) {
    const mk = (o) => { const b = new MeshBuilder(o); b.ox = ox; b.oz = oz; return b; };
    const B = [mk({ color: true, extra: 'atile' }), mk({ color: true }), mk({ color: true })], tl = [];
    const lays = [];
    W.G.forEach((Q, gi) => {
      const [nx, ny, nz] = Q.n, A = nx * nz, cs = Q.cs, s = Q.s, st = new Uint8Array(nx * ny * nz), cc = new Map();
      const is = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && st[i + nx * (k + nz * j)] > 0;
      let any = false;
      this.each(Q, (i, j, k, id, q) => { if (!Q.dead[q] && on(id)) { st[q] = 1; any = true; } });
      const L0 = lays.length; if (lay) for (let j = 0; j < ny; j++) lays.push({ y: s.minY + (j + 1) * cs[1], s, end: 0 });
      if (any) {
        // 壊れたところのとなり（2）
        this.each(Q, (i, j, k, id, q) => {
          if (st[q] !== 1) return;
          for (let c = Math.max(0, j - 1); c <= Math.min(ny - 1, j + 1); c++) for (let b = Math.max(0, k - 1); b <= Math.min(nz - 1, k + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) if (!st[a + nx * (b + nz * c)]) { st[q] = 2; return; }
        });
        // マスの角: 壊れたところに触れる角はぎざぎざにずらし、すすで黒くする
        const corner = (i, j, k) => {
          const key = i + (nx + 1) * (k + (nz + 1) * j); let r = cc.get(key); if (r) return r;
          let d = 0; for (let c = 0; c < 2; c++) for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) { const u = i - a, v = j - c, w = k - b; if (u >= 0 && v >= 0 && w >= 0 && u < nx && v < ny && w < nz && !is(u, v, w)) d++; }
          r = d ? [i && i < nx ? (h3(i, j, k, gi) - 0.5) * 0.62 : 0, j && j < ny ? (h3(j, k, i, gi + 7) - 0.5) * 0.5 : 0, k && k < nz ? (h3(k, i, j, gi + 3) - 0.5) * 0.62 : 0, 0.4] : [0, 0, 0, 1];
          cc.set(key, r); return r;
        };
        const T = [0, 0, 0, 0];
        const warp = (p) => {
          const c = [0, 1, 2].map((a) => clamp(Math.floor(p[a]), 0, Q.n[a] - 1)), f = [0, 1, 2].map((a) => clamp(p[a] - c[a], 0, 1));
          T[0] = T[1] = T[2] = T[3] = 0;
          for (let q = 0; q < 8; q++) { const a = q & 1, b = (q >> 1) & 1, d = q >> 2, w = (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (d ? f[2] : 1 - f[2]); if (w < 1e-5) continue; const r = corner(c[0] + a, c[1] + b, c[2] + d); for (let k = 0; k < 4; k++) T[k] += r[k] * w; }
          return T;
        };
        const emit = (P, v, brk, j) => {
          const b = B[P.kind], i0 = b.count, n = P.n; if (P.e) b.ex = P.e;
          const J = brk && P.kind === 0 && P.v ? (P.J || (P.J = grad(P.v))) : null;
          for (const p of v) {
            const w = brk ? warp(p) : null, q = this.world(Q, p[0] + (w ? w[0] : 0), p[1] + (w ? w[1] : 0), p[2] + (w ? w[2] : 0)), d = w ? w[3] : 1;
            let u = p[3], z = p[4];
            if (w && J) { const a = w[0] * J[0] + w[1] * J[1] + w[2] * J[2], c = w[0] * J[3] + w[1] * J[4] + w[2] * J[5]; u += a * J[6] + c * J[8]; z += a * J[7] + c * J[9]; } // 模様は曲げず、ふちだけ欠けさせる
            b.col = [p[5] * d, p[6] * d, p[7] * d]; b.v(q[0], q[1], q[2], n[0], n[1], n[2], u, z);
          }
          const a = v[0], u1 = [0, 1, 2].map((k) => (v[1][k] - a[k]) * cs[k]), u2 = [0, 1, 2].map((k) => (v[2][k] - a[k]) * cs[k]), l = P.l;
          const flip = (u1[1] * u2[2] - u1[2] * u2[1]) * l[0] + (u1[2] * u2[0] - u1[0] * u2[2]) * l[1] + (u1[0] * u2[1] - u1[1] * u2[0]) * l[2] < 0;
          for (let t = 1; t < v.length - 1; t++) { if (flip) b.tri(i0, i0 + t + 1, i0 + t); else b.tri(i0, i0 + t, i0 + t + 1); if (P.kind === 0) tl.push(L0 + j); }
        };
        const split = (P, v, lo, hi) => {
          let m = 0;
          for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) for (let i = lo[0]; i <= hi[0]; i++) m |= 1 << st[i + nx * (k + nz * j)];
          if (m === 1) return;
          if ((m === 2 && !(lay && hi[1] > lo[1])) || (lo[0] === hi[0] && lo[1] === hi[1] && lo[2] === hi[2])) { emit(P, v, m !== 2, lo[1]); return; }
          let a = lay && hi[1] > lo[1] ? 1 : 0; if (a !== 1) for (let q = 1; q < 3; q++) if (hi[q] - lo[q] > hi[a] - lo[a]) a = q;
          const mid = (lo[a] + hi[a] + 1) >> 1, [x, y] = cut(v, a, mid);
          if (x) { const h = hi.slice(); h[a] = mid - 1; split(P, x, lo, h); }
          if (y) { const l = lo.slice(); l[a] = mid; split(P, y, l, hi); }
        };
        for (const P of W.polys) {
          if (P.g !== gi) continue;
          const lo = [], hi = [];
          for (let a = 0; a < 3; a++) {
            let mn = Infinity, mx = -Infinity; for (const p of P.v) { if (p[a] < mn) mn = p[a]; if (p[a] > mx) mx = p[a]; }
            const sh = P.l[a] * 0.02; mn -= sh; mx -= sh;
            lo[a] = clamp(Math.floor(mn + 1e-3), 0, Q.n[a] - 1); hi[a] = Math.max(lo[a], clamp(Math.ceil(mx - 1e-3) - 1, 0, Q.n[a] - 1));
          }
          split(P, P.v, lo, hi);
        }
        // 中の断面と、つき出た床
        const C = TILE.CONCRETE, ex = [C.i, 7, 0, C.fl];
        this.each(Q, (i, j, k, id, q) => {
          if (st[q] !== 2) return;
          for (const d of DIR) {
            const a = i + d[0], b = j + d[1], c = k + d[2];
            if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz || st[a + nx * (c + nz * b)]) continue;
            const ax = d[0] ? 0 : d[1] ? 1 : 2, e = ax === 0 ? 2 : 0, f = ax === 1 ? 2 : 1, o = [i, j, k]; o[ax] += (d[0] + d[1] + d[2]) > 0 ? 1 : 0;
            const pt = (u, w, g) => { const p = o.slice(); p[e] += u; p[f] += w; return [...p, u * cs[e] / 8, w * cs[f] / 8, g, g, g]; };
            const n = [d[0] * s.ax[0].x + d[2] * s.ax[2].x, d[1], d[0] * s.ax[0].z + d[2] * s.ax[2].z], g = 0.34 + 0.3 * h3(i, j, k, 5);
            emit({ kind: 0, n, l: d, e: ex }, [pt(0, 0, g), pt(1, 0, g), pt(1, 1, g), pt(0, 1, g)], true, j);
            if (d[1] || j === 0) continue;
            // 床の板: 壊れた側へ少しつき出る（長さはばらばら）
            const N = 2;
            for (let z = 0; z < N; z++) {
              const out = 0.12 + h3(i * 2 + z, j, k * 2 + ax, 9) * 0.4, sg = d[ax];
              const lo = [i, j, k], hi = [i, j, k]; lo[e] += z / N; hi[e] += (z + 1) / N; hi[1] = j + 0.32 / cs[1]; lo[ax] = o[ax] - (sg > 0 ? 0.32 : out); hi[ax] = o[ax] + (sg > 0 ? out : 0.32);
              const p = this.world(Q, (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), i0 = B[0].idx.length;
              this.box(B[0], p, [(hi[0] - lo[0]) * cs[0] / 2, (hi[1] - lo[1]) * cs[1] / 2, (hi[2] - lo[2]) * cs[2] / 2], s.ax, [0.72, 0.7, 0.67]);
              for (let t = i0; t < B[0].idx.length; t += 3) tl.push(L0 + j);
            }
          }
        });
      }
      if (rubble && Q.base) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const h = this.heap(W, Q, i, k); if (h) this.pile(B[0], Q, i, k, h); }
    });
    if (lay) {
      // 三角形を高い階が後ろになるように並べかえる（描く数を減らすだけで上から消せる）
      const O = lays.map((_, i) => i).sort((a, b) => lays[a].y - lays[b].y), by = lays.map(() => []), I = B[0].idx;
      for (let t = 0; t < tl.length; t++) by[tl[t]].push(I[t * 3], I[t * 3 + 1], I[t * 3 + 2]);
      const I2 = []; for (const i of O) { for (const v of by[i]) I2.push(v); lays[i].end = I2.length; }
      B[0].idx = I2;
      return { B, lays: O.map((i) => lays[i]) };
    }
    return { B };
  }
  // がれきの山の高さ（1 階がなくなった所）
  heap(W, Q, i, k) {
    const A = Q.n[0] * Q.n[2]; if (!Q.dead[i + Q.n[0] * k]) return 0;
    let n = 0; for (let j = 0; j < Q.n[1]; j++) if (Q.dead[i + Q.n[0] * k + A * j]) n++;
    if (!W.gone) { let v = 0, a = 0; for (const T of W.G) { let d = 0; for (const x of T.dead) d += x; v += d * T.cs[0] * T.cs[1] * T.cs[2]; if (T.base) a += T.s.h[0] * T.s.h[2] * 4; } W.gone = v / Math.max(1, a); }
    const e = Math.min(1, 0.45 + 0.3 * Math.min(i, Q.n[0] - 1 - i, k, Q.n[2] - 1 - k));
    return Math.min(7, 0.35 + Math.max(n * Q.cs[1], W.gone) * 0.04) * e * (0.75 + 0.5 * h3(i, k, Q.i, 2));
  }
  pile(b, Q, i, k, h) {
    const R = rng(hashi(i + Q.i * 31, k, 881)), m = 5 + Math.round(h * 2);
    const y0 = Q.s.minY, base = this.world(Q, i + 0.5, 0, k + 0.5), g = Math.max(y0, heightAt(base[0], base[2]) + 0.12);
    const _e = new THREE.Euler(), _m = new THREE.Matrix4(), ax = [new V(), new V(), new V()];
    const put = (x, y, z, hx, hy, hz, c, tilt) => { _m.makeRotationFromEuler(_e.set((R() - 0.5) * tilt, R() * 6.28, (R() - 0.5) * tilt)); _m.extractBasis(ax[0], ax[1], ax[2]); this.box(b, [x, y, z], [hx, hy, hz], ax, c); };
    const col = () => { const v = 0.42 + R() * 0.4, t = R(); return t < 0.15 ? [v * 0.8, v * 0.5, v * 0.4] : t < 0.25 ? [0.2, 0.21, 0.23] : [v, v * 0.97, v * 0.92]; };
    if (h > 0.8) put(base[0], g + h * 0.36, base[2], Q.cs[0] * 0.62, h * 0.36, Q.cs[2] * 0.62, [0.45, 0.43, 0.4], 0.35);
    for (let q = 0; q < m; q++) {
      const w = this.world(Q, i + R() * 1.3 - 0.15, 0, k + R() * 1.3 - 0.15), z = 0.35 + R() * R() * 1.7;
      put(w[0], g + h * 0.72 * R() + 0.1, w[2], z, Math.min(z, 0.12 + R() * 0.45), z * (0.4 + R() * 0.6), col(), 1.1);
    }
  }
  box(b, p, h, ax, col) {
    const C = TILE.CONCRETE; b.ex = [C.i, 3, 0, C.fl]; b.col = col;
    const P = (a, c, d) => [0, 1, 2].map((k) => { const n = k === 0 ? 'x' : k === 1 ? 'y' : 'z'; return p[k] + ax[0][n] * h[0] * a + ax[1][n] * h[1] * c + ax[2][n] * h[2] * d; });
    for (let k = 0; k < 3; k++) for (const s of [1, -1]) {
      const q = (u, w) => { const v = [0, 0, 0]; v[k] = s; v[(k + 1) % 3] = u; v[(k + 2) % 3] = w; return P(...v); }, a = h[(k + 1) % 3] / 4, c = h[(k + 2) % 3] / 4;
      b.face(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), ax[k].x * s, ax[k].y * s, ax[k].z * s, [0, 0, a, 0, a, c, 0, c]);
    }
  }
  rebuild(W) {
    const ch = W.ch; this.dirty.delete(W); W.gone = 0;
    if (this.chunks.get(ch.cx, ch.cz) !== ch || !ch.base) return;
    for (const m of W.meshes) { ch.base.remove(m); m.geometry.dispose(); }
    const { B } = this.shape(W, () => true, ch.cx * 100, ch.cz * 100, { rubble: !W.falling }), M = this.M;
    W.meshes = [[B[0], M.building, true], [B[1], M.neon, false], [B[2], M.walk, true]].map(([b, m, c]) => this.chunks.addMesh(ch.base, b, m, { cast: c })).filter(Boolean);
    for (const m of W.meshes) m.updateMatrixWorld(true);
    // 当たり箱: 残ったマスを大きな箱にまとめる
    for (const s of W.sts) s.dead = true;
    if (W.sts.length) for (const l of ch.index.b) { let n = 0; for (const s of l) if (!s.wk || !s.dead) l[n++] = s; l.length = n; }
    W.sts = [];
    const add = (s) => { s.wk = true; W.sts.push(s); ch.index.add(s); };
    for (const Q of W.G) {
      const [nx, ny, nz] = Q.n, u = Uint8Array.from(Q.dead), yaw = Math.atan2(Q.s.ax[2].x, Q.s.ax[2].z), at = (i, j, k) => i + nx * (k + nz * j);
      for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
        if (u[at(i, j, k)]) continue;
        let i1 = i, k1 = k, j1 = j;
        while (i1 + 1 < nx && !u[at(i1 + 1, j, k)]) i1++;
        const row = (jj, kk) => { for (let a = i; a <= i1; a++) if (u[at(a, jj, kk)]) return false; return true; };
        while (k1 + 1 < nz && row(j, k1 + 1)) k1++;
        const pl = (jj) => { for (let b = k; b <= k1; b++) if (!row(jj, b)) return false; return true; };
        while (j1 + 1 < ny && pl(j1 + 1)) j1++;
        for (let c = j; c <= j1; c++) for (let b = k; b <= k1; b++) for (let a = i; a <= i1; a++) u[at(a, c, b)] = 1;
        const p = this.world(Q, (i + i1 + 1) / 2, (j + j1 + 1) / 2, (k + k1 + 1) / 2);
        add(makeStatic(p[0], p[1], p[2], (i1 - i + 1) * Q.cs[0] / 2, (j1 - j + 1) * Q.cs[1] / 2, (k1 - k + 1) * Q.cs[2] / 2, yaw, { building: true }));
      }
      if (Q.base && !W.falling) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
        const h = this.heap(W, Q, i, k); if (h < 1.1) continue;
        const p = this.world(Q, i + 0.5, 0, k + 0.5), g = heightAt(p[0], p[2]);
        add(makeStatic(p[0], g + h * 0.3, p[2], Q.cs[0] / 2, h * 0.3, Q.cs[2] / 2, yaw, { friction: 0.7 }));
      }
    }
    if (this.onChange) this.onChange(ch.cx, ch.cz, ch.blds.filter((s) => !s.dead).concat(...[...ch.wr.W.values()].map((w) => w.sts.filter((s) => s.building))));
  }

  // ------------------------------------------------------------ 崩れる
  collapse(W) {
    this.wait.delete(W); W.fallAt = 0;
    const m = this.support(W); if (!m) return;
    // 上の塊と、つぶされる下の階に分ける
    let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, n = 0, vol = 0;
    const top = new Uint8Array(W.n);
    let yc = -Infinity;
    if (m.all) {
      // いちばん弱っている階から上が落ちる
      let bf = 2; for (const Q of W.G) { const A = Q.n[0] * Q.n[2]; if (Q.n[1] < 2 || A * Q.cs[0] * Q.cs[2] < 20) continue; for (let j = 0; j < Q.n[1]; j++) { let a = 0; for (let q = j * A; q < (j + 1) * A; q++) if (!Q.dead[q]) a++; if (a / A < bf) { bf = a / A; yc = Q.s.minY + j * Q.cs[1]; } } }
    }
    for (const Q of W.G) this.each(Q, (i, j, k, id, q) => {
      if (Q.dead[q] || !m[id]) return;
      const p = this.world(Q, i + 0.5, j, k + 0.5); if (p[1] < yc - 0.1) return;
      top[id] = 1; n++; vol += Q.cs[0] * Q.cs[1] * Q.cs[2];
      const r = (Q.cs[0] + Q.cs[2]) / 4;
      y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1] + Q.cs[1]); x0 = Math.min(x0, p[0] - r); x1 = Math.max(x1, p[0] + r); z0 = Math.min(z0, p[2] - r); z1 = Math.max(z1, p[2] + r);
    });
    const F = { W, t: 0, y: 0, v: 0, a: 0, w: 0, mine: W.mine, by: W.by, mode: 'drop', li: -1, dT: 0 };
    if (n) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, wd = Math.max(3, Math.min(x1 - x0, z1 - z0)), g = heightAt(cx, cz);
      Object.assign(F, { cx, cz, x0, x1, z0, z1, y0, y1, wd, g, vol, floor: y0 });
      // 傾く向き: 壊れた側
      let dx = 0, dz = 0, c = 0;
      for (const Q of W.G) this.each(Q, (i, j, k, id, q) => { if (!Q.dead[q]) return; const p = this.world(Q, i + 0.5, j, k + 0.5); if (Math.abs(p[1] - y0) > 9) return; dx += p[0] - cx; dz += p[2] - cz; c++; });
      if (c) { dx /= c; dz /= c; }
      const off = Math.hypot(dx, dz) / wd;
      if (off < 0.02 && W.last) { dx = W.last[0] - cx; dz = W.last[2] - cz; }
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      F.ax = new V(dz, 0, -dx); F.dx = dx; F.dz = dz; F.lean = Math.min(1, off * 3);
      F.high = y0 - g > 5;
      // 片側だけ壊れた: 折れ目のふちを軸に倒れる（根元なら建物ごと、途中ならポッキリ折れて上だけが落ちる）
      if (y1 - y0 > (F.high ? Math.max(7, wd * 0.7) : Math.max(13, wd * 1.6)) && off > (F.high ? 0.05 : 0.09) && (!F.high || !m.all) && vol > 150) F.mode = 'topple';
      const px = cx + (F.mode === 'topple' ? dx * wd / 2 : 0), pz = cz + (F.mode === 'topple' ? dz * wd / 2 : 0);
      const { B } = this.shape(W, (id) => top[id] === 1, px, pz);
      F.grp = this.group(B, y0); F.grp.position.set(px, y0, pz); F.py = y0;
      this.scene.add(F.grp);
    } else F.g = W.y0;
    if (m.all) {
      const { B, lays } = this.shape(W, (id) => !top[id], 0, 0, { lay: true });
      if (!B[0].empty && B[0].idx.length) { B[1].count = B[2].count = 0; F.low = this.group(B, 0); F.lays = lays; F.li = lays.length - 1; this.scene.add(F.low); }
      if (!n) return void this.finish(F, m);
    }
    this.drop(W, m); W.falling++;
    this.rebuild(W);
    this.falls.push(F);
    this.GM.audio.collapse && this.GM.audio.collapse(new V(F.cx, F.y0, F.cz), clamp(F.vol / 9000, 0.25, 1), 2 + Math.sqrt((F.y1 - F.g) / 4));
  }
  group(B, y) {
    const g = new THREE.Group(), M = this.M;
    [[B[0], M.building, true], [B[1], M.neon, false], [B[2], M.walk, true]].forEach(([b, mt, c]) => { if (b.empty) return; const m = new THREE.Mesh(b.build(), mt); m.castShadow = c; m.receiveShadow = true; m.position.y = -y; g.add(m); });
    return g;
  }
  finish(F) {
    for (const g of [F.grp, F.low]) if (g) { this.scene.remove(g); g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    F.grp = F.low = null;
    F.W.falling = Math.max(0, F.W.falling - 1);
    if (!F.W.falling) this.dirty.add(F.W);
  }
  // 粉じん
  dust(x, y, z, n, sp, vx, vy, vz, s0, s1, life, a = 0.9) {
    const S = this.GM.effects.smoke; n = Math.max(1, Math.round(n * 1.5 * this.q));
    for (let k = 0; k < n; k++) { const c = 0.85 + Math.random() * 0.2; S.emit(x + (Math.random() - 0.5) * sp, y + Math.random() * sp * 0.4, z + (Math.random() - 0.5) * sp, vx + (Math.random() - 0.5) * 5, vy + Math.random() * 3, vz + (Math.random() - 0.5) * 5, life * (0.7 + Math.random() * 0.6), s0, s1, DUST[0] * c, DUST[1] * c, DUST[2] * c, a, 0.7, 0.05, 0.04); }
  }
  burst(p, R) {
    if (p.distanceTo(this.GM.camera.position) > 700) return;
    this.dust(p.x, p.y, p.z, 5 + R * 1.5, R, 0, 1, 0, 1.5, 4 + R, 3.2);
    for (let k = 0; k < (4 + R * 2) * this.q; k++) this.bit(p.x + (Math.random() - 0.5) * R, p.y + (Math.random() - 0.5) * R, p.z + (Math.random() - 0.5) * R, (Math.random() - 0.5) * 16, Math.random() * 9, (Math.random() - 0.5) * 16, 0.12 + Math.random() * 0.45);
    if (R > 3) { if (this.fires.length > 7) this.fires.shift(); this.fires.push({ x: p.x, y: p.y, z: p.z, t: 14 + R * 2, r: Math.min(5, R * 0.6), e: 0 }); }
  }
  // ビーム: 建物をまっすぐつらぬいて風穴を開ける。d: 向き（長さ 1）、L: つらぬく長さ
  pierce(p, d, R, L, opt = {}) {
    const a = p.clone().addScaledVector(d, -0.6), b = p.clone().addScaledVector(d, L);
    const f = this.GM.segHit(b.x, b.y, b.z, a.x, a.y, a.z, 0); // 向こう側から見て、最初の壁 = 出口
    if (!this.raze(a, R, { ...opt, to: b })) return false;
    if (f > 0.001 && f < 0.999) this.spurt(b.clone().lerp(a, f), d, R);
    return true;
  }
  // 出口から吹き出す破片・火花・粉じん
  spurt(p, d, R) {
    if (p.distanceTo(this.GM.camera.position) > 700) return;
    const E = this.GM.effects;
    this.dust(p.x, p.y, p.z, 6 + R * 2, R, d.x * 12, d.y * 12, d.z * 12, 1.5, 4 + R, 2.6);
    for (let k = 0; k < 14 * this.q; k++) this.bit(p.x, p.y, p.z, d.x * (8 + Math.random() * 22) + (Math.random() - 0.5) * 9, d.y * 14 + Math.random() * 6, d.z * (8 + Math.random() * 22) + (Math.random() - 0.5) * 9, 0.12 + Math.random() * 0.4);
    for (let k = 0; k < 26 * this.q; k++) E.glow.emit(p.x, p.y, p.z, d.x * 26 + (Math.random() - 0.5) * 14, d.y * 26 + (Math.random() - 0.5) * 14, d.z * 26 + (Math.random() - 0.5) * 14, 0.4 + Math.random() * 0.5, 0.5, 0.1, 6, 3, 1.4, 1, 1, -9);
    if (this.fires.length > 11) this.fires.shift(); this.fires.push({ x: p.x - d.x, y: p.y - d.y, z: p.z - d.z, t: 9, r: 1.4, e: 0 });
  }
  // 重い物が屋上に速く着地した: 足もとが少し壊れる（v: 落ちる速さ、w: 足の幅）
  stomp(pos, v, w = 1) {
    if (!(v > 16) || pos.y < heightAt(pos.x, pos.z) + 2) return false;
    return this.raze(new V(pos.x, pos.y - 1, pos.z), clamp((1.5 + (v - 16) * 0.07) * w, 1.5, 5));
  }
  // 飛びちる破片
  bit(x, y, z, vx, vy, vz, s) {
    if (!this.im) {
      this.im = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 1.1, 1.5), new THREE.MeshStandardMaterial({ color: 0xa39d94, roughness: 0.95 }), 260);
      this.im.frustumCulled = false; this.im.count = 0; this.im.castShadow = false; this.im.receiveShadow = true; this.scene.add(this.im);
    }
    if (this.bits.length >= 260) this.bits.shift();
    this.bits.push({ x, y, z, vx, vy, vz, s, r: Math.random() * 6, w: (Math.random() - 0.5) * 9, a: Math.random() * 6, t: 0, g: heightAt(x, z), rest: false });
  }
  crush(F, y) { // 地面・下の階にぶつかった
    if (!F.mine) return;
    const p = new V(F.cx, y, F.cz), big = F.vol > 500;
    this.GM.boom(p.clone(), clamp(F.wd * 0.65, 5, 18), F.by, 0.8, { noFx: true, nobld: true });
    if (big && !F.lays && y > F.g + 4) this.raze(p, clamp(F.wd * 0.35, 3, 7), { byPlayer: F.by });
  }
  step(F, dt) {
    const E = this.GM, H = F.y1 - F.y0, G = F.grp;
    F.t += dt; F.dT -= dt;
    const near = Math.hypot(F.cx - E.camera.position.x, F.cz - E.camera.position.z) < 900;
    if (F.mode === 'topple') {
      F.w += 1.5 * 9.8 / H * Math.sin(F.a + 0.07) * dt; F.a += F.w * dt;
      G.quaternion.setFromAxisAngle(F.ax, F.a);
      // となりの建物にぶつかったら、そこを壊して下へ落ちる
      if (F.a > 0.12) for (const u of [0.5, 0.75, 1]) {
        const s = Math.sin(F.a) * H * u, x = G.position.x + F.dx * s, z = G.position.z + F.dz * s, y = G.position.y + Math.cos(F.a) * H * u;
        let hit = false; this.chunks.queryStatics(x - 0.5, y - 0.5, z - 0.5, x + 0.5, y + 0.5, z + 0.5, (q) => { if (q.building && !F.W.sts.includes(q)) hit = true; });
        if (hit) { if (F.mine) this.raze(new V(x, y, z), clamp(F.wd * 0.5, 3, 8), { byPlayer: F.by }); F.w *= 0.55; F.hits = (F.hits || 0) + 1; if (F.hits > 4) { F.mode = 'drop'; F.y = F.y0 - G.position.y; F.v = Math.max(4, F.v); F.lean = 0; } break; }
      }
      if (near && F.dT <= 0) { F.dT = 0.09; this.dust(G.position.x, F.g + 1, G.position.z, 4, F.wd, F.dx * 3, 1, F.dz * 3, 3, 12, 5); const u = Math.random() * H; this.bit(G.position.x + F.dx * Math.sin(F.a) * u, G.position.y + Math.cos(F.a) * u, G.position.z + F.dz * Math.sin(F.a) * u, F.dx * 4, 0, F.dz * 4, 0.3 + Math.random() * 0.6); }
      let land = F.a >= 1.5;
      if (F.high) {
        // 途中で折れた: かたむきが大きくなったら折れ目から離れ、回りながら落ちる
        if (F.a > 0.75 && !F.off) { F.off = true; F.v = 0; F.vx = Math.min(9, F.w * H * 0.35 + 2.5); F.w = Math.min(F.w, 0.8); }
        if (F.off) {
          F.w -= 1.5 * 9.8 / H * Math.sin(F.a + 0.07) * dt; // 空中では回る速さは変わらない
          F.v += 9.8 * dt; G.position.y -= F.v * dt; G.position.x += F.dx * F.vx * dt; G.position.z += F.dz * F.vx * dt;
        }
        const low = Math.min(G.position.y, G.position.y + Math.cos(F.a) * H) - Math.abs(Math.sin(F.a)) * F.wd * 0.4;
        land = F.off && low <= heightAt(G.position.x + F.dx * Math.sin(F.a) * H / 2, G.position.z + F.dz * Math.sin(F.a) * H / 2);
      }
      if (land) {
        // 地面に倒れた: 長さに沿って粉じんと衝撃
        const n = clamp(Math.ceil(H / 9), 2, 8);
        for (let i = 1; i <= n; i++) {
          const s = H * (i - 0.4) / n, x = G.position.x + F.dx * s, z = G.position.z + F.dz * s, y = heightAt(x, z) + 1;
          if (near) { this.dust(x, y, z, 22, F.wd, 0, 2, 0, 5, 20, 7); for (let k = 0; k < 8; k++) this.bit(x, y + 2, z, (Math.random() - 0.5) * 18, 3 + Math.random() * 7, (Math.random() - 0.5) * 18, 0.3 + Math.random() * 0.9); }
          if (F.mine) { const p = new V(x, y, z); E.boom(p, clamp(F.wd * 0.7, 6, 16), F.by, 0.9, { noFx: true, nobld: true }); this.raze(p, clamp(F.wd * 0.4, 3, 7), { byPlayer: F.by }); }
        }
        if (E.audio.explosion) E.audio.explosion(new V(F.cx, F.g, F.cz));
        E.camShake(clamp(1.5 - Math.hypot(F.cx - E.camera.position.x, F.cz - E.camera.position.z) / 160, 0, 1.4));
        F.mode = 'sink'; F.t = 0;
      }
      return false;
    }
    if (F.mode === 'sink') { // 倒れたあと、くだけて沈む
      if (!F.high) F.a = Math.min(1.571, F.a + dt); G.quaternion.setFromAxisAngle(F.ax, F.a); G.position.y -= dt * F.wd * 0.4;
      if (near && F.dT <= 0) { F.dT = 0.12; const s = Math.random() * H; this.dust(G.position.x + F.dx * s, F.g + 1, G.position.z + F.dz * s, 6, F.wd, 0, 1, 0, 4, 15, 5); }
      return F.t > 2.8;
    }
    // 落ちる（下の階をつぶすあいだは、少しゆっくり）
    F.v = Math.min(46, F.v + 9.8 * (F.low ? 0.62 : 0.9) * dt); F.y += F.v * dt;
    const bot = F.y0 - F.y;
    F.a = Math.max(F.a, Math.min(0.24 * F.lean, F.a + 0.05 * F.lean * dt * Math.min(F.t, 2)));
    G.position.y = F.py - F.y; G.quaternion.setFromAxisAngle(F.ax, F.a);
    G.position.x += (Math.random() - 0.5) * 0.04; G.position.z += (Math.random() - 0.5) * 0.04;
    if (F.low) {
      let end = -1;
      while (F.li >= 0 && F.lays[F.li].y > bot) {
        const L = F.lays[F.li--], s = L.s; end = F.li >= 0 ? F.lays[F.li].end : 0;
        if (near) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { // つぶれた階から、まわりへ粉じんが吹き出す
          const nx = s.ax[0].x * a + s.ax[2].x * b, nz = s.ax[0].z * a + s.ax[2].z * b, d = a ? s.h[0] : s.h[2], w = a ? s.h[2] : s.h[0], u = (Math.random() - 0.5) * w * 1.4;
          this.dust(s.c.x + nx * d - nz * u, L.y, s.c.z + nz * d + nx * u, 3, w, nx * 13, -F.v * 0.35, nz * 13, 4, 15, 6);
          if (Math.random() < 0.7) this.bit(s.c.x + nx * d - nz * u, L.y, s.c.z + nz * d + nx * u, nx * (5 + Math.random() * 9), -F.v * 0.4, nz * (5 + Math.random() * 9), 0.3 + Math.random() * 0.9);
        }
      }
      if (end >= 0) { const m = F.low.children[0]; if (m) m.geometry.setDrawRange(0, end); }
    } else if (near && F.dT <= 0) { F.dT = 0.07; this.dust(F.cx, bot, F.cz, 3, F.wd, 0, -F.v * 0.3, 0, 3, 11, 4); this.bit(F.cx + (Math.random() - 0.5) * F.wd, bot, F.cz + (Math.random() - 0.5) * F.wd, (Math.random() - 0.5) * 8, -F.v * 0.5, (Math.random() - 0.5) * 8, 0.25 + Math.random() * 0.6); }
    // 下に残った階の上に落ちた
    if (!F.lays && !F.land && F.t > 0.15 && F.vol > 60) {
      let h = -Infinity; this.chunks.queryStatics(F.cx - 1, F.g, F.cz - 1, F.cx + 1, F.y0, F.cz + 1, (q) => { if (q.building && q.maxY > h && q.maxY <= F.y0 + 0.5) h = q.maxY; });
      if (bot < h) { F.land = true; this.crush(F, h); F.v *= 0.5; if (near) this.dust(F.cx, h, F.cz, 14, F.wd, 0, 2, 0, 4, 13, 5); }
    }
    if (bot <= F.g) {
      if (!F.down) { F.down = true; F.sT = 0; this.crush(F, F.g + 1); E.camShake(clamp(1.3 * Math.min(1, F.vol / 3000) + 0.2 - Math.hypot(F.cx - E.camera.position.x, F.cz - E.camera.position.z) / 220, 0, 1.4)); if (E.audio.explosion) E.audio.explosion(new V(F.cx, F.g, F.cz)); }
      F.v = Math.max(9, F.v - 22 * dt);
      F.sT -= dt;
      if (near && F.sT <= 0) { // 地面を走る粉じん
        F.sT = 0.1; const k = clamp(F.vol / 6000, 0.3, 1);
        for (let i = 0; i < 7; i++) { const a = Math.random() * 6.283, d = F.wd * 0.55; this.dust(F.cx + Math.cos(a) * d, F.g + 1, F.cz + Math.sin(a) * d, 1 + k * 1.5, 4, Math.cos(a) * (8 + 20 * k), 1 + 3 * k, Math.sin(a) * (8 + 20 * k), 4 + 3 * k, 12 + 16 * k, 5 + 5 * k); }
        for (let i = 0; i < 3; i++) this.bit(F.cx + (Math.random() - 0.5) * F.wd, F.g + 2, F.cz + (Math.random() - 0.5) * F.wd, (Math.random() - 0.5) * 24, 2 + Math.random() * 8, (Math.random() - 0.5) * 24, 0.3 + Math.random() * 1.1);
      }
      if (F.y1 - F.y < F.g - 0.5) return true;
    }
    return false;
  }

  update(dt) {
    if (dt <= 0) return;
    const GM = this.GM;
    for (const W of this.wait) if (GM.time >= W.fallAt) { this.collapse(W); break; }
    for (const W of this.dirty) { this.rebuild(W); break; } // 1 フレームに 1 つまで
    for (let i = this.falls.length - 1; i >= 0; i--) { const F = this.falls[i]; if (this.step(F, dt)) { this.falls.splice(this.falls.indexOf(F), 1); this.finish(F); } }
    // 穴から出る火と煙
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.t -= dt; f.e -= dt; if (f.t <= 0) { this.fires.splice(i, 1); continue; }
      if (f.e > 0) continue; f.e = 0.16 / this.q;
      const k = Math.min(1, f.t / 8), x = f.x + (Math.random() - 0.5) * f.r, z = f.z + (Math.random() - 0.5) * f.r;
      GM.effects.smoke.emit(x, f.y + 0.6, z, 0.8, 2.6, 0.3, 5, 1, 7, 0.09, 0.085, 0.08, 0.5 * k, 0.3, 0.15, 0.1);
      GM.effects.glow.emit(x, f.y - 0.5, z, 0, 2, 0, 0.7, 1.4, 0.4, 5 * k, 2 * k, 0.5 * k, 0.8, 1, 0.5);
    }
    if (this.im) {
      const m = _m, q = _q, e = _e;
      let n = 0;
      for (let i = 0; i < this.bits.length; i++) {
        const b = this.bits[i]; b.t += dt; if (b.t > 16) continue;
        if (!b.rest) {
          b.vy -= 9.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.r += b.w * dt;
          if (b.y < b.g + 4) b.g = heightAt(b.x, b.z);
          if (b.y < b.g + b.s * 0.5) { b.y = b.g + b.s * 0.5; if (b.vy < -4) { b.vy *= -0.25; b.vx *= 0.5; b.vz *= 0.5; b.w *= 0.5; } else { b.rest = true; b.r = Math.round(b.r / Math.PI) * Math.PI + 0.15; } }
        }
        const s = b.s * Math.min(1, (16 - b.t) / 2);
        m.compose(_p.set(b.x, b.y, b.z), q.setFromEuler(e.set(b.r, b.a, b.rest ? 0 : b.r * 0.7)), _s.setScalar(Math.max(0.001, s))); this.im.setMatrixAt(n, m);
        this.bits[n++] = b;
      }
      this.bits.length = n; this.im.count = n; this.im.visible = n > 0; if (n) this.im.instanceMatrix.needsUpdate = true;
    }
  }
  // 全部元どおり（ワールドリセット・オンラインに入ったとき）
  reset() {
    this.store.clear(); this.dirty.clear(); this.wait.clear(); this.fires.length = 0; this.bits.length = 0;
    for (const F of this.falls) for (const g of [F.grp, F.low]) if (g) { this.scene.remove(g); g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    this.falls.length = 0;
    for (const ch of [...this.chunks.chunks.values()]) if (ch.wr && ch.wr.W.size) this.chunks.unload(ch); // 読みなおすと元の形になる
  }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new V(), _s = new V();
