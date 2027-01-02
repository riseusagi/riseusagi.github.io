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
import { boxBox, BB } from './physics.js';
import { openTower, supportTower, towerBoxes, towerRest, towerBands, warmTower, nearSteel } from './towerwreck.js';
import { BlockWorld, blockBody, msBody } from './blocks.js';
import { Sinker } from './sink.js';
import { towerRide, leaveTower, hangLift } from './towerride.js';

const V = THREE.Vector3;
const DIR = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const DIR0 = [[0, 0, 0], ...DIR];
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
export function cut(P, a, m) {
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
    this.dirty = new Set(); this.wait = new Set(); this.falls = []; this.fires = []; this.jobs = []; this.fresh = new Set();
    this.bits = []; this.im = null; this.q = 1; this.maxF = 16; this.gap = 0.15; // 画質に合わせて setQ で変える
    this.sink = new Sinker(this); // 崩れ方「沈み込む」（sink.js。初期設定）
    chunks.onLoaded = (ch) => { this.replay(ch); this.sink.replay(ch); }; chunks.onUnload = (ch) => this.stash(ch);
    this.masks = new Map(); this.farQ = new Map(); this.farT = 0; this.hT = 0; this.hN = 0; // masks: 読みこみをやめた街区の壊れた形、farQ: 遠くで壊れた街区（遠景に写す）
    // 倒れるビルの物理（blocks.js）。chunks.movers: 弾・カメラ・人が当たる動く塊
    const bw = this.bw = new BlockWorld(chunks); this.ms = new Map(); this.acc = 0; this.sendT = 0; chunks.movers = []; this.inTw = null; chunks.inTw = () => this.inTw;
    chunks.onHuman = (h, dt, floor) => this.human(h, dt, floor);
    bw.onStatic = (F, p, sp, v) => this.hitBuilding(F, p, sp, v);
    bw.onGround = (F, p, sp) => this.hitGround(F, p, sp);
    bw.onCrash = (A, B, p, sp) => this.crash(A, B, p, sp);
  }

  // ------------------------------------------------------------ 当たった
  // p: 場所、R: 壊れる半径（m）。opt.to: そこまでまっすぐつらぬく（ビームの風穴・飛行機の突入）
  raze(p, R, opt = {}) {
    if (this.sink.on && !opt.remote) { // 沈み込む崩れ方: ダメージをためるだけで、形は変えない
      if (!this.sink.hit(p, opt.to ? 3 : R, opt.dmg ?? (opt.quiet ? 0.35 : R / 4), opt)) return false;
      if (!opt.quiet) this.puff(p, R); return true;
    }
    const ch0 = this.chunks, G = 100, r = R + 3, e = opt.to || p, hit = (opt.to ? [p.x, p.y, p.z, R, e.x, e.y, e.z] : [p.x, p.y, p.z, R]).map((v) => Math.round(v * 100) / 100);
    let any = false; const miss = [];
    for (let cz = Math.floor((Math.min(p.z, e.z) - r) / G); cz <= Math.floor((Math.max(p.z, e.z) + r) / G); cz++) for (let cx = Math.floor((Math.min(p.x, e.x) - r) / G); cx <= Math.floor((Math.max(p.x, e.x) + r) / G); cx++) {
      const k = ch0.key(cx, cz), ch = ch0.get(cx, cz);
      if (!ch) { if (opt.remote) { this.keep(k, hit); this.farQ.set(k, this.GM.time); } else miss.push(k); continue; }
      const L = this.strike(ch, hit);
      if (!L.length) { if (opt.remote) miss.push(k); continue; }
      any = true; this.keep(k, hit);
      for (const W of L) {
        W.chT = this.GM.time; W.mine = !opt.remote; W.by = !!opt.byPlayer; W.last = hit;
        this.dirty.add(W);
        if (!W.fallAt && this.support(W)) { W.fallAt = this.GM.time + (W.H > 30 ? 1.1 : 0.35); this.wait.add(W); } // きしんでから落ちる
      }
    }
    if (any || opt.remote) for (const k of miss) this.keep(k, hit); // 自分の画面にない街区・変化がなかった街区にも残す（読みなおすと同じ形になる）
    if (!opt.remote && !opt.own && this.hitBlocks(p, R, e)) { if (!any) { if (!opt.quiet) this.burst(p, R); return true; } }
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
      const ch = C.get(cx, cz); this.keep(C.key(cx, cz), hit); if (!ch) this.farQ.set(C.key(cx, cz), -9);
      if (ch) for (const W of this.strike(ch, hit)) L.add(W);
    }
    for (const W of L) { this.settle(W); this.dirty.add(W); }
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
      let W = X.W.get(c);
      if (s.tower && !W) { W = this.open(ch, X, c, false); if (!this.bite(W, h)) return; X.W.set(c, W); this.fresh.add(W); out.push(W); return; } // 塔: 鉄骨のすき間を抜けただけなら、何もしない
      if (!W) { W = this.open(ch, X, c); this.fresh.add(W); } // 元の見た目から外したので、1 マスも壊れなくても必ず作り直す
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
    // 壁から張り出した板（ベランダ・手すり）: まるごと 1 つの建物のすぐ外にある飾りは、その建物の一部として壊れる
    const juts = []; for (const d of ch.decos || []) {
      if (d.slope || d.tilt) continue; let bi = -1, bd = 1.8;
      X.S.forEach((s, i) => {
        if (s.tower || d.minY < s.minY + 2 || d.maxY > s.maxY + 1.5) return; let q = 0;
        for (const [u, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const x = d.c.x + d.ax[0].x * d.h[0] * u + d.ax[2].x * d.h[2] * w - s.c.x, z = d.c.z + d.ax[0].z * d.h[0] * u + d.ax[2].z * d.h[2] * w - s.c.z; q = Math.max(q, Math.hypot(Math.max(0, Math.abs(x * s.ax[0].x + z * s.ax[0].z) - s.h[0]), Math.max(0, Math.abs(x * s.ax[2].x + z * s.ax[2].z) - s.h[2]))); }
        if (q < bd) { bd = q; bi = i; }
      });
      if (bi >= 0 && bd > 0.3) juts.push([d, bi]);
    }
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
        if (kind === 2) for (const [d, i] of juts) { if (y < d.minY - 0.05 || y > d.maxY + 0.05 || x < d.minX - 0.1 || x > d.maxX + 0.1 || z < d.minZ - 0.1 || z > d.maxZ + 0.1) continue; const u = x - d.c.x, w = z - d.c.z; if (Math.abs(u * d.ax[0].x + w * d.ax[0].z) < d.h[0] + 0.06 && Math.abs(u * d.ax[2].x + w * d.ax[2].z) < d.h[2] + 0.06) { O[t] = i; break; } }
      }
      return O;
    });
  }
  // 建物をマスに分け、街区のメッシュから三角形を抜きとる
  open(ch, X, c, keep = true) {
    if (X.S[c].tower) { const W = openTower(ch, c, this.GM.tower); if (keep) X.W.set(c, W); return W; }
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
    if (W.G.length > 1) for (const Q of W.G) {
     const far = Math.max(...Q.cs) * 0.5 + 1.3, near = W.G.filter((T) => T !== Q && T.s.minX - far < Q.s.maxX && T.s.maxX + far > Q.s.minX && T.s.minY - far < Q.s.maxY && T.s.maxY + far > Q.s.minY && T.s.minZ - far < Q.s.maxZ && T.s.maxZ + far > Q.s.minZ);
     if (near.length) this.each(Q, (i, j, k, id) => {
      const c0 = this.world(Q, i + 0.5, j + 0.5, k + 0.5); let hit = false; // どの箱からも遠いマスは調べない
      for (const { s: t } of near) if (c0[0] > t.minX - far && c0[0] < t.maxX + far && c0[1] > t.minY - far && c0[1] < t.maxY + far && c0[2] > t.minZ - far && c0[2] < t.maxZ + far) { hit = true; break; }
      if (!hit) return;
      for (const d of DIR0) {
        const e = [i, j, k].map((v, a) => v + d[a]);
        if (d.some((v) => v) && e.every((v, a) => v >= 0 && v < Q.n[a])) continue;
        const w = this.world(Q, i + 0.5 + d[0] * (0.5 + 0.8 / Q.cs[0]), j + 0.5 + d[1] * (0.5 + 0.8 / Q.cs[1]), k + 0.5 + d[2] * (0.5 + 0.8 / Q.cs[2]));
        for (const T of W.G) { if (T === Q) continue; const o = this.cellAt(T, w[0], w[1], w[2], 0.3); if (o >= 0) W.link.push([id, o, d[1]]); }
      }
     });
    }
    W.adj = new Map();
    const ad = (a, b, up) => { let l = W.adj.get(a); if (!l) W.adj.set(a, l = []); l.push(b, up); };
    for (const [a, b, dy] of W.link) { ad(a, b, dy > 0 ? 1 : 0); ad(b, a, dy < 0 ? 1 : 0); }
    W.held = null; W.held = this.support(W, true); // もともと宙にある物（看板など）は落とさない
    X.W.set(c, W);
    for (const Q of W.G) Q.s.dead = true;
    // 屋根・屋上の設備・柱の当たりは、建物が壊れたらなくす（残った部分はマスの箱で作り直す）
    for (const d of ch.decos || []) if (!d.dead && W.G.some(({ s }) => { const x = d.c.x - s.c.x, z = d.c.z - s.c.z; return Math.abs(x * s.ax[0].x + z * s.ax[0].z) < s.h[0] + 2 && Math.abs(x * s.ax[2].x + z * s.ax[2].z) < s.h[2] + 2; })) d.dead = true;
    this.chunks.dropLadders(ch);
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
      const g = this.grid(Q, h[0], h[1], h[2]), R = h[3] * (W.tw && h.length < 7 ? 0.8 : 1), cs = Q.cs, z = h.length > 6 ? this.grid(Q, h[4], h[5], h[6]) : g;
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
      if (W.tw && !n) { const q = nearSteel(Q, g, z, R); if (q >= 0) { Q.dead[q] = 1; n++; } }
    }
    return n;
  }
  // 支えを調べる。落ちるマス（1）の並び。落ちるものがなければ null。全体が持たなければ .all = true
  support(W, first = false) {
    if (W.tw) return supportTower(W);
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
    const key = this.chunks.key(ch.cx, ch.cz), L = this.store.get(key), M = this.masks.get(key); if (!L && !M) return;
    const T = new Set();
    if (M) for (const [id, n, d] of M.L) { const W = this.wOf(ch, id); if (W && W.n === n) { this.orIn(W, d); T.add(W); } }
    if (L) for (const h of M ? L.slice(M.at) : L) for (const W of this.strike(ch, h)) T.add(W);
    for (const W of T) { this.settle(W); this.rebuild(W); }
  }
  // 落ちるものがなくなるまで落とす（その場で見ていた人と同じ結果になる）
  settle(W) { for (let k = 0, m; k < 40 && (m = this.support(W)); k++) this.drop(W, m); }
  // 読みこみをやめる街区: 今の形を覚えておき、戻ったときにそのまま出す
  stash(ch) {
    if (!ch.wr || !ch.wr.W.size) return;
    const key = this.chunks.key(ch.cx, ch.cz), L = [];
    for (const [id, W] of ch.wr.W) { if (W.sunk) { this.dirty.delete(W); if (W.tw && ch.base) { this.drawTower(W); this.sink.heap(W); } continue; } if (W.fallAt) { this.settle(W); W.fallAt = 0; } this.wait.delete(W); this.dirty.delete(W); L.push([id, W.n, this.bits8(W)]); if (W.tw && ch.base) this.drawTower(W); } // 塔は街区を読んでいなくても見えるので、最後の形を残す
    this.masks.set(key, { at: (this.store.get(key) || []).length, L });
  }

  // ------------------------------------------------------------ オンライン: 壊れた形の答え合わせ（netsync.js）
  // 当たった場所の知らせだけでは、読みこみ中・順番のちがいなどでずれることがある。落ちついた建物の形を短い数で比べ、
  // ちがっていたら壊れたマスの一覧を交換して「どちらかで壊れたマス」を全員で壊す（何度やっても同じ形に近づく）
  wOf(ch, id) { // 街区の中の建物。まだ壊れていなければ開く
    if (!ch.blds || !ch.blds.length || !Number.isInteger(id)) return null;
    const X = ch.wr || (ch.wr = this.survey(ch)); if (X.cl[id] !== id) return null;
    let W = X.W.get(id); if (!W) { W = this.open(ch, X, id); this.fresh.add(W); } return W;
  }
  bits8(W) { const a = new Uint8Array(Math.ceil(W.n / 8)); for (const Q of W.G) for (let q = 0; q < Q.dead.length; q++) if (Q.dead[q]) { const i = Q.off + q; a[i >> 3] |= 1 << (i & 7); } return a; }
  orIn(W, a) { let n = 0; for (const Q of W.G) for (let q = 0; q < Q.dead.length; q++) { const i = Q.off + q; if (!Q.dead[q] && a[i >> 3] & (1 << (i & 7))) { Q.dead[q] = 1; n++; } } return n; }
  hash(W) { if (W.hv && W.hAt === W.chT) return W.hv; let h = 2166136261 ^ W.n; for (const b of this.bits8(W)) h = Math.imul(h ^ b, 16777619); W.hAt = W.chT; return (W.hv = (h >>> 0) || 1); }
  calm(W) { return !W.fallAt && this.GM.time - (W.chT || 0) > 3; }
  // 比べる分の一覧: 変わった建物はすぐ、ほかは 12 秒ごとに
  digest() {
    const L = [], all = this.hN++ % 6 === 0;
    for (const ch of this.chunks.chunks.values()) if (ch.wr) for (const [id, W] of ch.wr.W) { if (!this.calm(W)) continue; const h = this.hash(W); if (all || W.hs !== h) { W.hs = h; L.push([ch.cx, ch.cz, id, h]); } }
    return L;
  }
  // 相手の数と比べる → ちがう建物 [cx, cz, id, 自分の数（壊れていなければ 0）]
  compare(L) {
    const out = [];
    for (const [cx, cz, id, h] of L) {
      const ch = this.chunks.get(cx, cz); if (!ch || !ch.blds || !(id < ch.blds.length)) continue;
      const W = ch.wr && ch.wr.W.get(id); if (W && !this.calm(W)) continue;
      const m = W ? this.hash(W) : 0; if (m !== h) out.push([cx, cz, id, m]);
    }
    return out;
  }
  maskOf(cx, cz, id) { const ch = this.chunks.get(cx, cz), W = ch && ch.wr && ch.wr.W.get(id); return W ? { n: W.n, d: btoa(String.fromCharCode(...this.bits8(W))) } : { n: 0, d: '' }; }
  maskIn(cx, cz, id, n, d) {
    const ch = this.chunks.get(cx, cz); if (!ch || !n) return false;
    const W = this.wOf(ch, id); if (!W || W.n !== n) return false;
    let a; try { a = Uint8Array.from(atob(d), (c) => c.charCodeAt(0)); } catch { return false; }
    if (!this.orIn(W, a)) return false;
    W.chT = this.GM.time; this.dirty.add(W);
    if (!W.fallAt && this.support(W)) { W.mine = false; W.fallAt = this.GM.time + 0.35; this.wait.add(W); }
    return true;
  }
  // 読みこんでいない遠くの街区が、ほかの人の画面で壊れた: 静かになってから一度だけ読みこみ、遠景（farcity.js）に写す
  farKey(k) { return [Math.floor(k / 100000) - 50000, k % 100000 - 50000]; } // chunks.key の逆
  farDraw() {
    const c = this.GM.camera.position; let best = null, bd = 2500 * 2500;
    for (const [k, t] of this.farQ) {
      const l = (this.store.get(k) || [])[0] || this.sink.sunk.has(k); if (!l) { this.farQ.delete(k); continue; }
      const cx = this.farKey(k), d = (cx[0] * 100 + 50 - c.x) ** 2 + (cx[1] * 100 + 50 - c.z) ** 2;
      if (this.chunks.get(cx[0], cx[1])) { this.farQ.delete(k); continue; } // もう読みこまれた（replay 済み）
      if (this.GM.time - t > 4 && d < bd) { bd = d; best = [k, cx]; }
    }
    if (best) { this.farQ.delete(best[0]); this.chunks.load(best[1][0], best[1][1], 1e4, true); }
  }

  // ------------------------------------------------------------ 見た目と当たり箱を作る
  // on(id): 描くマスか。lay: 階ごとに三角形を分ける（上から順に消していくため）
  shape(W, on, ox, oz, { rubble = false, lay = false, free = false, polys = W.polys } = {}) {
    const mk = (o) => { const b = new MeshBuilder(o); b.ox = ox; b.oz = oz; return b; };
    const B = [mk({ color: true, extra: 'atile' }), mk({ color: true }), mk({ color: true })], tl = [];
    const lays = [];
    W.G.forEach((Q, gi) => {
      const [nx, ny, nz] = Q.n, A = nx * nz, cs = Q.cs, s = Q.s, st = new Uint8Array(nx * ny * nz), cc = new Map(), jg = W.tw ? 0.45 : 0.62;
      const is = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && st[i + nx * (k + nz * j)] > 0;
      let any = false;
      this.each(Q, (i, j, k, id, q) => { if (Q.air && Q.air[q]) st[q] = 1; else if ((free || !Q.dead[q]) && on(id)) { st[q] = 1; any = true; } });
      const L0 = lays.length; if (lay) for (let j = 0; j < ny; j++) lays.push({ y: s.minY + (j + 1) * cs[1], s, end: 0 });
      if (any) {
        // 壊れたところのとなり（2）
        this.each(Q, (i, j, k, id, q) => {
          if (st[q] !== 1 || (Q.air && Q.air[q])) return;
          for (let c = Math.max(0, j - 1); c <= Math.min(ny - 1, j + 1); c++) for (let b = Math.max(0, k - 1); b <= Math.min(nz - 1, k + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) if (!st[a + nx * (b + nz * c)]) { st[q] = 2; return; }
        });
        // マスの角: 壊れたところに触れる角はぎざぎざにずらし、すすで黒くする
        const corner = (i, j, k) => {
          const key = i + (nx + 1) * (k + (nz + 1) * j); let r = cc.get(key); if (r) return r;
          let d = 0; for (let c = 0; c < 2; c++) for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) { const u = i - a, v = j - c, w = k - b; if (u >= 0 && v >= 0 && w >= 0 && u < nx && v < ny && w < nz && !is(u, v, w)) d++; }
          r = d ? [i && i < nx ? (h3(i, j, k, gi) - 0.5) * jg : 0, j && j < ny ? (h3(j, k, i, gi + 7) - 0.5) * 0.5 : 0, k && k < nz ? (h3(k, i, j, gi + 3) - 0.5) * jg : 0, 0.4] : [0, 0, 0, 1];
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
        for (const P of polys) {
          if (P.g !== gi) continue;
          if (P.lo) { split(P, P.v, P.lo, P.hi); continue; }
          const lo = [], hi = [];
          for (let a = 0; a < 3; a++) {
            let mn = Infinity, mx = -Infinity; for (const p of P.v) { if (p[a] < mn) mn = p[a]; if (p[a] > mx) mx = p[a]; }
            const sh = P.l[a] * 0.02; mn -= sh; mx -= sh;
            lo[a] = clamp(Math.floor(mn + 1e-3), 0, Q.n[a] - 1); hi[a] = Math.max(lo[a], clamp(Math.ceil(mx - 1e-3) - 1, 0, Q.n[a] - 1));
          }
          split(P, P.v, lo, hi);
        }
        if (W.tw) return; // 塔は鉄骨だけなので、中の断面はない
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
    return Math.min(W.sunk ? 2.6 : 7, 0.35 + Math.max(n * Q.cs[1], W.gone) * 0.04) * e * (0.75 + 0.5 * h3(i, k, Q.i, 2));
  }
  // ポリゴン数を抑える: 台の塊 1 つに、表に出る塊だけを少し大きめにのせる。下の面は作らない
  pile(b, Q, i, k, h) {
    const R = rng(hashi(i + Q.i * 31, k, 881)), m = Math.min(6, 2 + Math.round(h * 0.8)), big = h > 0.8, a0 = R() * 6.28;
    const y0 = Q.s.minY, base = this.world(Q, i + 0.5, 0, k + 0.5), g = Math.max(y0, heightAt(base[0], base[2]) + 0.12);
    const _e = new THREE.Euler(), _m = new THREE.Matrix4(), ax = [new V(), new V(), new V()];
    const put = (x, y, z, hx, hy, hz, c, tilt) => { _m.makeRotationFromEuler(_e.set((R() - 0.5) * tilt, R() * 6.28, (R() - 0.5) * tilt)); _m.extractBasis(ax[0], ax[1], ax[2]); this.box(b, [x, y, z], [hx, hy, hz], ax, c, true); };
    const col = () => { const v = 0.42 + R() * 0.4, t = R(); return t < 0.15 ? [v * 0.8, v * 0.5, v * 0.4] : t < 0.25 ? [0.2, 0.21, 0.23] : [v, v * 0.97, v * 0.92]; };
    { // 砕けたコンクリートの敷きつめ: でこぼこの面を 1 枚だけ（塊のすき間から地面が見えないように）
      const C = TILE.CONCRETE, c = (x, z) => { const e = x > 0 && z > 0 && x < Q.n[0] && z < Q.n[2], o = (a, n) => a + (a <= 0 ? -0.3 : a >= n ? 0.3 : 0), w = this.world(Q, o(x, Q.n[0]), 0, o(z, Q.n[2])); return [w[0], Math.max(y0, heightAt(w[0], w[2])) + (e ? 0.12 + 0.3 * h3(x, z, Q.i, 7) : 0.04), w[2]]; }, v = 0.27 + 0.1 * h3(i, k, Q.i, 11), u = 0.42, t = 0.48; // 模様はのばして、ほぼ 1 色にする
      b.ex = [C.i, 3, 0, C.fl]; b.col = [v, v * 0.96, v * 0.9]; b.face(c(i, k), c(i, k + 1), c(i + 1, k + 1), c(i + 1, k), 0, 1, 0, [u, u, u, t, t, t, t, u]);
    }
    if (big) put(base[0], g + h * 0.36, base[2], Q.cs[0] * 0.62, h * 0.36, Q.cs[2] * 0.62, [0.45, 0.43, 0.4], 0.35);
    for (let q = 0; q < m; q++) {
      const a = a0 + (q + R() * 0.7) / m * 6.28, r = 0.2 + R() * 0.45, w = this.world(Q, i + 0.5 + Math.cos(a) * r, 0, k + 0.5 + Math.sin(a) * r), z = (big ? 0.5 : 0.65) + R() * R() * 1.7;
      put(w[0], g + h * (big ? 0.72 * (0.45 + 0.55 * R()) : 0.5 * R()) + 0.1, w[2], z, Math.min(z, 0.12 + R() * 0.45), z * (0.4 + R() * 0.6), col(), 1.1);
    }
  }
  box(b, p, h, ax, col, top = false) {
    const C = TILE.CONCRETE; b.ex = [C.i, 3, 0, C.fl]; b.col = col;
    const P = (a, c, d) => [0, 1, 2].map((k) => { const n = k === 0 ? 'x' : k === 1 ? 'y' : 'z'; return p[k] + ax[0][n] * h[0] * a + ax[1][n] * h[1] * c + ax[2][n] * h[2] * d; });
    for (let k = 0; k < 3; k++) for (const s of [1, -1]) {
      if (top && k === 1 && s < 0) continue; // 下の面は見えない
      const q = (u, w) => { const v = [0, 0, 0]; v[k] = s; v[(k + 1) % 3] = u; v[(k + 2) % 3] = w; return P(...v); }, a = h[(k + 1) % 3] / 4, c = h[(k + 2) % 3] / 4;
      b.face(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), ax[k].x * s, ax[k].y * s, ax[k].z * s, [0, 0, a, 0, a, c, 0, c]);
    }
  }
  rebuild(W) {
    const ch = W.ch; this.dirty.delete(W); this.fresh.delete(W); W.gone = 0; W.rT = this.GM.time; this.wake();
    if (this.chunks.get(ch.cx, ch.cz) !== ch || !ch.base) return;
    if (W.tw) return this.drawTower(W);
    for (const m of W.meshes) { ch.base.remove(m); m.geometry.dispose(); }
    const { B } = this.shape(W, () => true, ch.cx * 100, ch.cz * 100, { rubble: !W.falling }), M = this.M;
    W.meshes = [[B[0], M.building, true], [B[1], M.neon, false], [B[2], M.walk, true]].map(([b, m, c]) => this.chunks.addMesh(ch.base, b, m, { cast: c })).filter(Boolean);
    for (const m of W.meshes) m.updateMatrixWorld(true); ch.base.userData.still = true;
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
    if (this.onChange) this.onChange(ch.cx, ch.cz, ch.blds.filter((s) => !s.dead && !s.tower).concat(...[...ch.wr.W.values()].map((w) => w.sts.filter((s) => s.building))));
  }

  warm() { warmTower(this.GM.tower); }
  drawTower(W) {
    // 高さで分けた帯のうち、壊れた所にかかる帯だけを作り直す
    const { x, z } = W.tw.at, D = W.G[0].dead; let g = W.tw.rest;
    if (!g || g.userData.W !== W) { g = new THREE.Group(); g.position.set(x, 0, z); g.userData.W = W; W.was = null; W.tw.setRest(g); }
    for (const b of towerBands(W)) {
      if (b.m) { g.remove(b.m); b.m.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
      b.m = this.group(this.shape(W, () => true, x, z, { polys: b.polys }).B, 0, W.mats); g.add(b.m);
    }
    W.was = D.slice(); towerRest(W, this.chunks);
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
      top[id] = 1; n++; vol += Q.cv || Q.cs[0] * Q.cs[1] * Q.cs[2];
      const r = (Q.cs[0] + Q.cs[2]) / 4;
      y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1] + Q.cs[1]); x0 = Math.min(x0, p[0] - r); x1 = Math.max(x1, p[0] + r); z0 = Math.min(z0, p[2] - r); z1 = Math.max(z1, p[2] + r);
    });
    if (W.tw && n) { // 塔: 倒れる軸は、折れた所の太さで決める（展望台や根元の広さではなく）
      x0 = z0 = Infinity; x1 = z1 = -Infinity;
      this.each(W.G[0], (i, j, k, id) => { if (top[id] !== 1) return; const p = this.world(W.G[0], i + 0.5, j, k + 0.5); if (p[1] > y0 + 9) return; x0 = Math.min(x0, p[0] - 2); x1 = Math.max(x1, p[0] + 2); z0 = Math.min(z0, p[2] - 2); z1 = Math.max(z1, p[2] + 2); });
    }
    const F = { W, t: 0, y: 0, v: 0, a: 0, w: 0, mine: W.mine, by: W.by, mode: 'drop', li: -1, dT: 0 };
    if (n) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, wd = Math.max(3, Math.min(x1 - x0, z1 - z0)), g = heightAt(cx, cz);
      Object.assign(F, { cx, cz, x0, x1, z0, z1, y0, y1, wd, g, vol, floor: y0 });
      // 傾く向き: 壊れた側
      let dx = 0, dz = 0, c = 0;
      for (const Q of W.G) this.each(Q, (i, j, k, id, q) => { if (!Q.dead[q] || (Q.air && Q.air[q])) return; const p = this.world(Q, i + 0.5, j, k + 0.5); if (Math.abs(p[1] - y0) > 9) return; dx += p[0] - cx; dz += p[2] - cz; c++; });
      if (c) { dx /= c; dz /= c; }
      const off = Math.hypot(dx, dz) / wd;
      if (off < 0.02 && W.last) { dx = W.last[0] - cx; dz = W.last[2] - cz; }
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      F.ax = new V(dz, 0, -dx); F.dx = dx; F.dz = dz; F.lean = Math.min(1, off * 3);
      F.high = y0 - g > 5;
      // 片側だけ壊れた: 折れ目のふちを軸に倒れる（根元なら建物ごと、途中ならポッキリ折れて上だけが落ちる）
      if (W.tw ? y1 - y0 > 20 : y1 - y0 > (F.high ? Math.max(7, wd * 0.7) : Math.max(13, wd * 1.6)) && off > (F.high ? 0.05 : 0.09) && (!F.high || !m.all) && vol > 150) F.mode = 'topple';
      const px = cx + (F.mode === 'topple' ? dx * wd / 2 : 0), pz = cz + (F.mode === 'topple' ? dz * wd / 2 : 0);
      const { B } = this.shape(W, (id) => top[id] === 1, px, pz);
      F.grp = this.group(B, y0, W.mats); F.grp.position.set(px, y0, pz); F.py = y0;
      this.scene.add(F.grp);
      F.top = top; F.H = y1 - y0; F.anchor = F.grp.position.clone(); F.gen = 0;
    } else F.g = W.y0;
    if (m.all) {
      const { B, lays } = this.shape(W, (id) => !top[id], 0, 0, { lay: true });
      if (!B[0].empty && B[0].idx.length) { B[1].count = B[2].count = 0; F.low = this.group(B, 0); F.lays = lays; F.li = lays.length - 1; this.scene.add(F.low); }
      if (!n) return void this.finish(F, m);
    }
    this.drop(W, m); W.falling++; W.chT = this.GM.time;
    if (this.support(W)) { W.fallAt = this.GM.time + 0.5; this.wait.add(W); } // 落ちたことで支えを失った所が、つづけて落ちる
    this.rebuild(W);
    if (F.vol > 60) this.embody(F, W, top, m.all && F.mode !== 'topple');
    this.falls.push(F);
    this.GM.audio.collapse && this.GM.audio.collapse(new V(F.cx, F.y0, F.cz), clamp(F.vol / 9000, 0.25, 1), 2 + Math.sqrt((F.y1 - F.g) / 4));
  }
  group(B, y, mats = [this.M.building, this.M.neon, this.M.walk]) {
    const g = new THREE.Group();
    [[B[0], mats[0], true], [B[1], mats[1], false], [B[2], mats[2], true]].forEach(([b, mt, c]) => { if (b.empty) return; const m = new THREE.Mesh(b.build(), mt); m.castShadow = c; m.receiveShadow = true; m.position.y = -y; if (mt.transparent) m.renderOrder = 3; g.add(m); });
    return g;
  }
  // 落ちる塊に剛体を付ける。script: 真下へつぶれる動き（位置は step が決め、ほかの物を押すだけ）
  embody(F, W, top, script) {
    const L = this.boxes(W, top); if (!L.length) return;
    const { body, ghost, q0i, com } = blockBody(L, L[0].yaw);
    body.F = F; ghost.F = F; ghost.setKinematic(); F.body = body; F.ghost = ghost; F.q0i = q0i; F.off = com.clone().sub(F.anchor); F.rc = com; F.rest = 0; F.hits = 0; F.hT = 0; F.held = -9;
    F.script = script || (F.mode !== 'topple' && !F.high) || !!F.low && F.mode !== 'topple';
    if (F.script) body.setKinematic();
    else {
      // 下に残りがあれば、折れ目のふちを軸に倒れはじめる。なければそのまま落ちる
      F.hp = new V(F.cx + F.dx * F.wd / 2, F.y0, F.cz + F.dz * F.wd / 2);
      let sup = !F.high || !!W.tw; if (!sup) this.chunks.queryStatics(F.cx - F.wd * 0.4, F.y0 - 1.5, F.cz - F.wd * 0.4, F.cx + F.wd * 0.4, F.y0 + 0.3, F.cz + F.wd * 0.4, (q) => { if (q.building || q.steel) sup = true; });
      F.hinge = sup; F.hr = F.hp.clone(); F.hl = F.hp.clone().sub(com).applyQuaternion(q0i); F.mode = 'free';
    }
    this.bw.add(body); this.GM.world.add(ghost); this.chunks.movers.push(ghost);
  }
  // 塊のマスを、建物の箱ごとに 1 つの箱で囲む（はみ出した少しのマスは数えない）
  boxes(W, top) {
    if (W.tw) return towerBoxes(W, top);
    const L = [];
    for (const Q of W.G) {
      const C = Q.n.map((n) => new Array(n).fill(0)); let any = false;
      this.each(Q, (i, j, k, id) => { if (top[id] !== 1) return; any = true; C[0][i]++; C[1][j]++; C[2][k]++; });
      if (!any) continue;
      const lo = [], hi = [];
      C.forEach((c, a) => { const m = Math.max(...c) * (a === 1 ? 0.5 : 0.4); let u = 0, v = c.length - 1; while (c[u] < m) u++; while (c[v] < m) v--; lo[a] = u; hi[a] = v; });
      const c = this.world(Q, (lo[0] + hi[0] + 1) / 2, (lo[1] + hi[1] + 1) / 2, (lo[2] + hi[2] + 1) / 2), h = [0, 1, 2].map((a) => (hi[a] - lo[a] + 1) * Q.cs[a] / 2 - 0.08);
      L.push({ c: new V(...c), h, yaw: Math.atan2(Q.s.ax[2].x, Q.s.ax[2].z), v: h[0] * h[1] * h[2] });
    }
    L.sort((a, b) => b.v - a.v); if (L.length > 6) L.length = 6;
    return L;
  }
  // ------------------------------------------------------------ 折れた塊がさらに壊れる
  // 世界の場所 → 倒れる前の建物の中の場所
  toRest(F, p) { return new V(p.x, p.y, p.z).sub(F.grp.position).applyQuaternion(_q.copy(F.grp.quaternion).invert()).add(F.anchor); }
  // 爆発・ビームが塊に当たった
  hitBlocks(p, R, e) {
    let any = false;
    for (const F of this.falls) {
      const b = F.mode === 'free' && F.body; if (!b) continue;
      if (Math.max(p.x, e.x) < b.min.x - R || Math.min(p.x, e.x) > b.max.x + R || Math.max(p.y, e.y) < b.min.y - R || Math.min(p.y, e.y) > b.max.y + R || Math.max(p.z, e.z) < b.min.z - R || Math.min(p.z, e.z) > b.max.z + R) continue;
      const u = this.toRest(F, p), h = [u.x, u.y, u.z, R]; if (e !== p) { const w = this.toRest(F, e); h.push(w.x, w.y, w.z); }
      const j = this.job(F); j.hits.push(h); any = true;
    }
    return any;
  }
  // 壊す予約（物理の計算の途中では形を変えない）
  job(F) { let j = this.jobs.find((j) => j.F === F); if (!j) this.jobs.push(j = { F, hits: [], n: 1, sp: 0 }); return j; }
  // 強くぶつかった: 当たった所がつぶれ、塊がいくつかに割れる
  smash(F, p, sp) {
    const T = this.bw.time, lim = 6.5 + F.gen * 2.5;
    if (!F.mine || !F.body || F.mode !== 'free' || F.vol < 160 || sp < (T - F.held < 0.5 ? lim : 3.5)) return; // 支えられている間は、強い衝撃でだけ壊れる
    if (T > (F.cT || 0)) { // 当たっている間、ぶつかった面から次々につぶれていく
      F.cT = T + Math.max(0.13, this.gap * 0.8); const u = this.toRest(F, p); this.job(F).hits.push([u.x, u.y, u.z, clamp(1.2 + sp * 0.2 + F.wd * 0.12, 2.2, 7.5)]);
    }
    if (sp < lim || T < (F.bT || 0)) return;
    F.bT = T + 0.5; F.hinge = false;
    const j = this.job(F);
    j.n = Math.max(j.n, clamp(Math.round(1.6 + (sp - lim) / 5 + F.vol / 16000), 2, F.gen ? 3 : 5)); j.sp = Math.max(j.sp, sp);
    if (!j.v) { j.v = F.body.v.clone(); j.w = F.body.w.clone(); } // ぶつかる直前の勢い: 割れた残りはそのまま落ちつづける
  }
  runJobs() {
    if (!this.jobs.length) return;
    const j = this.jobs.shift(), F = j.F; if (F.mode !== 'free' || !F.body || !this.falls.includes(F)) return;
    j.hits = j.hits.slice(0, 8).map((h) => h.map((v) => Math.round(v * 100) / 100)); j.s = (Math.random() * 1e6) | 0;
    const m = { t: 'bb', k: [F.W.ch.cx, F.W.ch.cz, F.W.id], n: Math.round(F.vol), c: F.rc.toArray().map((v) => Math.round(v * 10) / 10), h: j.hits, m: j.n, s: j.s };
    if (this.breakup(F, j) && this.GM.net && this.GM.net.on) this.GM.net.out(m, true);
  }
  findBlock(m) {
    let best = null, bd = 5;
    for (const F of this.falls) { if (F.mode !== 'free' || !F.body || F.W.ch.cx !== m.k[0] || F.W.ch.cz !== m.k[1] || F.W.id !== m.k[2] || Math.abs(F.vol - m.n) > m.n * 0.3) continue; const d = Math.hypot(F.rc.x - m.c[0], F.rc.y - m.c[1], F.rc.z - m.c[2]); if (d < bd) { bd = d; best = F; } }
    return best;
  }
  breakIn(m) { const F = this.findBlock(m); if (F) this.breakup(F, { hits: m.h, n: m.m, s: m.s, sp: 0 }); }
  // hits: なくなるマスの範囲（倒れる前の場所）、n: いくつに割るか、s: 乱数の種（みんなの画面で同じ割れ方になる）
  breakup(F, { hits, n, s, sp = 0, v = null, w = null }) {
    const W = F.W, top = F.top, P = [], ids = [], cv = [], lab = new Int16Array(W.n).fill(-1), R = rng(hashi(s, 7, 311)), lost = [];
    const A0 = W.G.reduce((a, q) => (q.s.h[0] * q.s.h[1] * q.s.h[2] > a.s.h[0] * a.s.h[1] * a.s.h[2] ? q : a), W.G[0]).s.ax, neck = new Map();
    let near = -1, nd = 1e9;
    for (const Q of W.G) this.each(Q, (i, j, k, id) => {
      if (top[id] !== 1) return;
      const c = this.world(Q, i + 0.5, j + 0.5, k + 0.5), key = Math.round(c[1]); let L = neck.get(key); if (!L) neck.set(key, L = [0, 0]); L[0]++;
      for (const h of hits) {
        const D = h.length > 6 ? [h[4] - h[0], h[5] - h[1], h[6] - h[2]] : [0, 0, 0], l2 = D[0] * D[0] + D[1] * D[1] + D[2] * D[2], e = [c[0] - h[0], c[1] - h[1], c[2] - h[2]], t = l2 ? clamp((e[0] * D[0] + e[1] * D[1] + e[2] * D[2]) / l2, 0, 1) : 0;
        const d = Math.hypot(e[0] - D[0] * t, e[1] - D[1] * t, e[2] - D[2] * t) - h[3] * (0.85 + 0.35 * h3(i, j, k, Q.i));
        if (d < nd) { nd = d; near = id; }
        if (d < 0) { lost.push([id, c]); return; }
      }
      L[1]++; lab[id] = 0; ids.push(id); P[id] = [c[0] * A0[0].x + c[2] * A0[0].z, c[1], c[0] * A0[2].x + c[2] * A0[2].z, i, j, k, c]; cv[id] = Q.cv || Q.cs[0] * Q.cs[1] * Q.cs[2];
    });
    if (!lost.length && near >= 0 && nd < 1.8) { lost.push([near, P[near][6]]); lab[near] = -1; }
    if (!lost.length && n < 2) return false;
    // 平らな面で割る（いちばん長い塊の、長い向きの途中で）。割れ目はマス 1 つ分ほどでこぼこ
    let nl = 1;
    const ext = (l) => { const a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]; let c = 0; for (const id of ids) if (lab[id] === l) { c++; for (let q = 0; q < 3; q++) { a[q] = Math.min(a[q], P[id][q]); b[q] = Math.max(b[q], P[id][q]); } } return [a, b, c]; };
    const cutAt = (l, a, at) => { const to = nl++, jag = (id) => (h3(P[id][3] + s % 97, P[id][4], P[id][5], a) - 0.5) * 3; let c = 0; for (const id of ids) if (lab[id] === l && P[id][a] + jag(id) > at) { lab[id] = to; c++; } return c; };
    // 細くなった階では、そこで折れる
    const ys = [...neck.keys()].sort((a, b) => a - b), mx = Math.max(...[...neck.values()].map((L) => L[0]));
    for (let q = 2; q < ys.length - 2; q++) { const L = neck.get(ys[q]); if (L[1] < L[0] && L[0] > mx * 0.35 && L[1] / L[0] < 0.4) { const to = nl++; for (const id of ids) if (lab[id] === 0 && P[id][1] > ys[q]) lab[id] = to; break; } }
    for (let q = 1; q < n; q++) {
      let bl = 0, bs = -1, be = null;
      for (let l = 0; l < nl; l++) { const e = ext(l), z = e[2] < 6 ? -1 : Math.max(e[1][0] - e[0][0], e[1][1] - e[0][1], e[1][2] - e[0][2]); if (z > bs) { bs = z; bl = l; be = e; } }
      if (bs < 7) break;
      const a = [0, 1, 2].reduce((x, y) => (be[1][y] - be[0][y] > be[1][x] - be[0][x] ? y : x), 0);
      cutAt(bl, a, be[0][a] + bs * (0.34 + R() * 0.32));
    }
    // つながっているマスごとにまとめる
    const seen = new Uint8Array(W.n), comps = [], QI = new Int16Array(W.n); W.G.forEach((Q, g) => QI.fill(g, Q.off, Q.off + Q.dead.length));
    for (const id0 of ids) {
      if (seen[id0] || lab[id0] < 0) continue;
      const st = [id0], C = { ids: [], vol: 0 }, l = lab[id0]; seen[id0] = 1;
      const go = (o) => { if (!seen[o] && lab[o] === l) { seen[o] = 1; st.push(o); } };
      while (st.length) {
        const id = st.pop(), Q = W.G[QI[id]], nx = Q.n[0], A = nx * Q.n[2], [, , , i, j, k] = P[id]; C.ids.push(id); C.vol += cv[id];
        if (i > 0) go(id - 1); if (i + 1 < nx) go(id + 1); if (k > 0) go(id - nx); if (k + 1 < Q.n[2]) go(id + nx); if (j > 0) go(id - A); if (j + 1 < Q.n[1]) go(id + A);
        if (W.tw) for (const b of [-1, 0, 1]) for (const c of [-1, 0, 1]) for (const a of [-1, 0, 1]) if (i + a >= 0 && i + a < nx && k + c >= 0 && k + c < Q.n[2] && j + b >= 0 && j + b < Q.n[1]) go(id + a + nx * c + A * b); // 鉄骨はななめにもつながる
        const ad = W.adj.get(id); if (ad) for (let q = 0; q < ad.length; q += 2) go(ad[q]);
      }
      comps.push(C);
    }
    comps.sort((a, b) => b.vol - a.vol);
    // なくなった所・小さすぎるかけらは、破片と粉じんになる
    const G = F.grp, b0 = F.body, out = (c) => _p.set(c[0], c[1], c[2]).sub(F.anchor).applyQuaternion(G.quaternion).add(G.position);
    const room = Math.max(1, this.maxF - this.falls.length + 1), keep = comps.filter((C, i) => i < room && C.vol > (i ? 70 : 45));
    for (const C of comps) if (!keep.includes(C)) for (const id of C.ids) lost.push([id, P[id][6]]);
    const st = Math.max(1, Math.ceil(lost.length / (26 * this.q)));
    if (G.position.distanceTo(this.GM.camera.position) < 800) for (let q = 0; q < lost.length; q += st) {
      const x = out(lost[q][1]); b0.velAt(x.x, x.y, x.z, _s); this.bit(x.x, x.y, x.z, _s.x * 0.6 + (Math.random() - 0.5) * 12, _s.y * 0.4 + Math.random() * 8, _s.z * 0.6 + (Math.random() - 0.5) * 12, 0.3 + Math.random() * 1.1);
      if (q % (st * 2) === 0) this.dust(x.x, x.y, x.z, 2, 5, _s.x * 0.2, 1, _s.z * 0.2, 3, 12, 4.5);
    }
    if (!keep.length) { F.gone = true; return true; }
    const old = { v: b0.v.clone(), w: b0.w.clone(), pos: b0.pos.clone() }, split = keep.length > 1, gen = F.gen, hinge = F.hinge && !split, q0 = G.quaternion.clone(), g0 = G.position.clone();
    this.unbody(F); this.scene.remove(G); G.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    keep.forEach((C, i) => {
      const N = i ? { W, t: 0, y: 0, v: 0, a: 0, w: 0, mine: F.mine, by: F.by, mode: 'free', li: -1, dT: 0, dx: F.dx, dz: F.dz, ax: F.ax, anchor: F.anchor, py: F.py, y0: F.y0, y1: F.y1, lean: F.lean } : F;
      if (i) { W.falling++; this.falls.push(N); }
      N.top = new Uint8Array(W.n); for (const id of C.ids) N.top[id] = 1;
      N.vol = C.vol; N.hinge = i ? false : hinge; if (split) N.gen = gen + 1;
      N.grp = this.group(this.shape(W, (id) => N.top[id] === 1, F.anchor.x, F.anchor.z, { free: true }).B, F.anchor.y, W.mats); N.grp.position.copy(g0); N.grp.quaternion.copy(q0); this.scene.add(N.grp);
      const L = this.boxes(W, N.top), { body, ghost, q0i, com } = blockBody(L, L[0].yaw);
      const h = L[0].h; N.wd = Math.max(2, Math.min(...h) * 2); N.H = Math.max(...h) * 2;
      body.F = ghost.F = N; ghost.setKinematic(); N.body = body; N.ghost = ghost; N.q0i = q0i; N.off = com.clone().sub(F.anchor); N.rc = com;
      body.q.copy(q0i).invert().premultiply(q0); body.pos.copy(N.off).applyQuaternion(q0).add(g0);
      // 勢い: 割れる直前の速さを引きつぎ、少し広がる
      const V0 = v || old.v, W0 = w || old.w, d = body.pos.clone().sub(old.pos), k = v ? 0.8 : 1;
      body.v.copy(V0).multiplyScalar(k).add(_n.crossVectors(W0, d).multiplyScalar(k)); body.w.copy(W0).multiplyScalar(k);
      if (split) { const z = Math.min(3, 0.8 + sp * 0.08); d.y *= 0.2; if (d.lengthSq() > 0.01) body.v.addScaledVector(d.normalize(), z); body.w.x += (R() - 0.5) * 0.35; body.w.z += (R() - 0.5) * 0.35; }
      body.updateDerived();
      N.g = heightAt(body.pos.x, body.pos.z); N.rest = 0; N.age = 0; N.hits = i ? 6 : F.hits; N.hT = 0.1; if (i) N.held = -9; N.bT = this.bw.time + (split ? 0.3 : 0); if (split) N.landed = false;
      if (N.hinge) N.hl = N.hr.clone().sub(com).applyQuaternion(q0i);
      this.bw.add(body); this.GM.world.add(ghost); this.chunks.movers.push(ghost); this.shadow(N);
    });
    if (split && this.GM.audio.collapse) this.GM.audio.collapse(old.pos, clamp(F.vol / 9000 + sp / 40, 0.25, 0.9), 1.5);
    return true;
  }
  wake() { for (const F of this.falls) if (F.body && F.body.sleeping) { F.body.wake(); F.still = 0; } }
  unbody(F) {
    if (!F.body) return;
    this.wake();
    this.bw.remove(F.body); this.GM.world.remove(F.ghost); const L = this.chunks.movers, i = L.indexOf(F.ghost); if (i >= 0) L.splice(i, 1);
    F.body = F.ghost = null;
  }
  finish(F) {
    this.unbody(F);
    for (const g of [F.grp, F.low]) if (g) { this.scene.remove(g); g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    F.grp = F.low = null;
    F.W.falling = Math.max(0, F.W.falling - 1);
    if (!F.W.falling) this.dirty.add(F.W);
  }
  // 粉じん
  // q: 粉じんと破片の量、maxF: 同時に落ちる塊の数、gap: 壊れた建物を作り直す間隔（秒）
  setQ(q, maxF, gap) { this.q = q; this.maxF = maxF; this.gap = gap; }
  dust(x, y, z, n, sp, vx, vy, vz, s0, s1, life, a = 0.9) {
    const S = this.GM.effects.smoke; n *= 1.5 * this.q; n = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); // 1 粒に満たない分は、ときどき出す
    for (let k = 0; k < n; k++) { const c = 0.85 + Math.random() * 0.2; S.emit(x + (Math.random() - 0.5) * sp, y + Math.random() * sp * 0.4, z + (Math.random() - 0.5) * sp, vx + (Math.random() - 0.5) * 5, vy + Math.random() * 3, vz + (Math.random() - 0.5) * 5, life * (0.7 + Math.random() * 0.6), s0, s1, DUST[0] * c, DUST[1] * c, DUST[2] * c, a, 0.7, 0.05, 0.04); }
  }
  // 沈み込む崩れ方で当たったとき: 壁の粉じんと小さな破片だけ
  puff(p, R) {
    if (p.distanceTo(this.GM.camera.position) > 700) return;
    this.dust(p.x, p.y, p.z, 2 + R, R * 0.7, 0, 1, 0, 1.2, 3 + R * 0.7, 2.2);
    for (let k = 0; k < 5 * this.q; k++) this.bit(p.x, p.y, p.z, (Math.random() - 0.5) * 14, Math.random() * 8, (Math.random() - 0.5) * 14, 0.12 + Math.random() * 0.3);
  }
  burst(p, R) {
    if (p.distanceTo(this.GM.camera.position) > 700) return;
    this.dust(p.x, p.y, p.z, 5 + R * 1.5, R, 0, 1, 0, 1.5, 4 + R, 3.2);
    for (let k = 0; k < (4 + R * 2) * this.q; k++) this.bit(p.x + (Math.random() - 0.5) * R, p.y + (Math.random() - 0.5) * R, p.z + (Math.random() - 0.5) * R, (Math.random() - 0.5) * 16, Math.random() * 9, (Math.random() - 0.5) * 16, 0.12 + Math.random() * 0.45);
    if (R > 3) { if (this.fires.length > 7) this.fires.shift(); this.fires.push({ x: p.x, y: p.y, z: p.z, t: 14 + R * 2, r: Math.min(5, R * 0.6), e: 0 }); }
  }
  // ビーム: 建物をまっすぐつらぬいて風穴を開ける。d: 向き（長さ 1）、L: つらぬく長さ
  pierce(p, d, R, L, opt = {}) {
    if (this.sink.on && !opt.remote) { if (!this.sink.hit(p, 3, opt.dmg ?? 1, { ...opt, one: true })) return false; this.puff(p, R); return true; }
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
    return this.raze(new V(pos.x, pos.y - 1, pos.z), clamp((1.5 + (v - 16) * 0.07) * w, 1.5, 5), { dmg: 0.15 * w });
  }
  // 飛びちる破片
  bit(x, y, z, vx, vy, vz, s) {
    if (!this.im) {
      this.im = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 1.1, 1.5), new THREE.MeshStandardMaterial({ color: 0xa39d94, roughness: 0.95 }), 260);
      this.im.frustumCulled = false; this.im.count = 0; this.im.castShadow = false; this.im.receiveShadow = true; this.scene.add(this.im);
    }
    if (this.bits.length >= 40 + 220 * this.q) this.bits.shift();
    this.bits.push({ x, y, z, vx, vy, vz, s, r: Math.random() * 6, w: (Math.random() - 0.5) * 9, a: Math.random() * 6, t: 0, g: heightAt(x, z), rest: false });
  }
  crush(F, y) { // 地面・下の階にぶつかった
    if (!F.mine) return;
    const p = new V(F.cx, y, F.cz), big = F.vol > 500;
    this.GM.boom(p.clone(), clamp(F.wd * 0.65, 5, 18), F.by, 0.8, { noFx: true, nobld: true });
    if (big && !F.lays && y > F.g + 4) this.raze(p, clamp(F.wd * 0.35, 3, 7), { byPlayer: F.by, own: true });
  }
  step(F, dt) {
    const E = this.GM, H = F.y1 - F.y0, G = F.grp;
    F.t += dt; F.dT -= dt;
    const near = Math.hypot(F.cx - E.camera.position.x, F.cz - E.camera.position.z) < 900;
    if (F.mode === 'free') return this.stepFree(F, dt, near);
    if (F.mode === 'sink') { // 倒れたあと、くだけて沈む
      F.v = Math.min(9, F.v + 5 * dt); G.position.y -= dt * F.v;
      if (near && F.dT <= 0) { F.dT = 0.12; const x = F.box[0] + Math.random() * F.box[1], z = F.box[2] + Math.random() * F.box[3]; this.dust(x, heightAt(x, z) + 1, z, 6, F.wd, 0, 1, 0, 4, 15, 5); }
      return F.t > F.sinkT;
    }
    // 落ちる（下の階をつぶすあいだは、少しゆっくり）。モビルスーツが下で支えていれば、その力の分だけ遅くなる
    F.v = clamp(F.v + 9.8 * ((F.low ? 0.62 : 0.9) - (F.body ? this.prop(F) / F.vol : 0)) * dt, 0, 46); F.y += F.v * dt;
    const bot = F.y0 - F.y;
    F.a = Math.max(F.a, Math.min(0.24 * F.lean, F.a + 0.05 * F.lean * dt * Math.min(F.t, 2)));
    G.position.y = F.py - F.y; G.quaternion.setFromAxisAngle(F.ax, F.a);
    G.position.x += (Math.random() - 0.5) * 0.04; G.position.z += (Math.random() - 0.5) * 0.04;
    if (F.body) { const b = F.body; b.pos.set(F.off.x, F.off.y, F.off.z).applyQuaternion(G.quaternion).add(G.position); b.q.copy(F.q0i).invert().premultiply(G.quaternion); b.v.set(0, -F.v, 0); b.w.set(0, 0, 0); b.updateDerived(); this.shadow(F); }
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
    if (!F.lays && !F.landed && F.t > 0.15 && F.vol > 60) {
      let h = -Infinity; this.chunks.queryStatics(F.cx - 1, F.g, F.cz - 1, F.cx + 1, F.y0, F.cz + 1, (q) => { if (q.building && q.maxY > h && q.maxY <= F.y0 + 0.5) h = q.maxY; });
      if (bot < h) { F.landed = true; this.crush(F, h); F.v *= 0.5; if (near) this.dust(F.cx, h, F.cz, 14, F.wd, 0, 2, 0, 4, 13, 5); }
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

  // ------------------------------------------------------------ 倒れるビルの物理
  // 本編の物理・弾・人が当たる影を、塊の今の位置に合わせる
  shadow(F) { const g = F.ghost, b = F.body; g.pos.copy(b.pos); g.q.copy(b.q); g.v.copy(b.v); g.w.copy(b.w); g.updateDerived(); F.cx = b.pos.x; F.cz = b.pos.z; }
  stepFree(F, dt, near) {
    if (F.gone) return true;
    const GM = this.GM, G = F.grp, b = F.body;
    F.hT -= dt;
    G.quaternion.copy(b.q).multiply(F.q0i); G.position.copy(F.off).applyQuaternion(G.quaternion).negate().add(b.pos);
    F.a = Math.acos(clamp(b.ax[1].y, -1, 1)); this.shadow(F);
    const sp = b.v.length() + b.w.length() * F.H * 0.3, held = this.bw.time - F.held < 0.4;
    if (near && F.dT <= 0 && sp > 0.8) {
      F.dT = 0.09; const s = b.shapes[0], u = (Math.random() - 0.5) * 2, w = (Math.random() - 0.5) * 2, A = b.ax, x = s.wc.x + A[0].x * s.h[0] * u + A[2].x * s.h[2] * w - A[1].x * s.h[1], y = s.wc.y + A[0].y * s.h[0] * u + A[2].y * s.h[2] * w - A[1].y * s.h[1], z = s.wc.z + A[0].z * s.h[0] * u + A[2].z * s.h[2] * w - A[1].z * s.h[1];
      this.dust(x, y, z, 3, F.wd * 0.5, b.v.x * 0.3, 0, b.v.z * 0.3, 3, 11, 4.5); this.bit(x, y, z, b.v.x + (Math.random() - 0.5) * 5, b.v.y * 0.6, b.v.z + (Math.random() - 0.5) * 5, 0.25 + Math.random() * 0.6);
    }
    // 近くの車: 起こす。下じきになった車はつぶれる
    for (const c of this.cars) {
      const q = c.body; if (!q || c.netProxy || c.exploded || q.max.x < b.min.x - 1 || q.min.x > b.max.x + 1 || q.max.z < b.min.z - 1 || q.min.z > b.max.z + 1 || q.max.y < b.min.y - 2 || q.min.y > b.max.y) continue;
      if (c.ghost && GM.traffic.unghost) GM.traffic.unghost(c); if (q.sleeping) q.wake();
      for (const s of b.shapes) { _p.subVectors(q.pos, s.wc); if (Math.abs(_p.dot(b.ax[0])) < s.h[0] - 0.2 && Math.abs(_p.dot(b.ax[1])) < s.h[1] - 0.2 && Math.abs(_p.dot(b.ax[2])) < s.h[2] - 0.2) { GM.hurtCar(c, 1e5, F.by); if (c.health <= 0 && !c.boat) GM.explodeCar(c, F.by); break; } }
    }
    // 止まった塊は物理を休ませる。支えが壊れる・ほかの塊がぶつかる・モビルスーツが近づくと動きだす（wake）
    F.still = sp < 0.35 && !F.hinge && !held && !this.ms.size ? (F.still || 0) + dt : 0;
    if (b.sleeping) { if (!F.still) b.wake(); } else if (F.still > 0.5) { b.sleeping = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); }
    if (held) { F.rest = 0; F.age = Math.min(F.age || 0, 20); return false; }
    F.age = (F.age || 0) + dt; F.rest = (!F.hinge || F.a > 0.1) && sp < 0.9 ? F.rest + dt : 0;
    if (F.mine && F.rest > 0.7 && !F.sag && F.H > F.wd * 1.7 && F.vol > 400 && !F.hinge && F.a > 0.5) { F.sag = true; const j = this.job(F); j.n = Math.max(j.n, 2); } // 橋のように引っかかった長い塊は、自分の重さで折れる
    if (F.rest > (F.landed ? 5 : 3.5) || F.age > 45 || b.pos.y < F.g - 40) { // 止まった: くだけて沈む
      F.box = [b.min.x, b.max.x - b.min.x, b.min.z, b.max.z - b.min.z]; const h = b.max.y - Math.min(heightAt(b.pos.x, b.pos.z), b.pos.y);
      F.sinkT = Math.min(8, Math.sqrt(h * 0.4) + h / 14 + 0.6); F.mode = 'sink'; F.t = 0; F.v = 0; this.unbody(F);
      GM.audio.collapse && GM.audio.collapse(new V(F.cx, F.g, F.cz), clamp(F.vol / 14000, 0.2, 0.8), 3);
    }
    return false;
  }
  // 残っている建物にぶつかった: 当たった所が壊れる
  hitBuilding(F, p, sp, v = sp) { // v: ほんとうの速さ（もたれているだけなら 0 に近い）
    if (F.hT > 0) return; F.hT = 0.14;
    const R = clamp(1.6 + sp * 0.22 + F.wd * 0.13, 3, 9);
    if (F.mine && F.hits++ < 40) this.raze(p.clone(), R, { byPlayer: F.by, own: true }); else this.burst(p, 3);
    this.smash(F, p, v - 2);
    this.thump(p, sp, F);
  }
  thump(p, sp, F) {
    const E = this.GM, k = clamp(F.vol / 6000, 0.2, 1) * clamp(sp / 14, 0.25, 1), d = p.distanceTo(E.camera.position);
    if (d < 700) this.dust(p.x, p.y, p.z, 10 + k * 14, F.wd * 0.6, 0, 2, 0, 4, 16, 6);
    E.camShake(clamp(1.3 * k - d / 190, 0, 1.2)); if (E.audio.collapse && sp > 5) E.audio.collapse(p.clone(), k * 0.8, 1.6);
  }
  // 倒れるビルどうし
  crash(A, B, p, sp) {
    if (!A || !B || (A.hT > 0 && B.hT > 0)) return; A.hT = B.hT = 0.14;
    this.thump(p, sp, A.vol > B.vol ? A : B); this.smash(A, p, sp - 1); this.smash(B, p, sp - 1);
    for (let k = 0; k < 14 * this.q; k++) this.bit(p.x, p.y, p.z, (Math.random() - 0.5) * 22, Math.random() * 10, (Math.random() - 0.5) * 22, 0.3 + Math.random() * 0.9);
  }
  hitGround(F, p, sp) {
    this.smash(F, p, sp);
    if (F.gT > this.bw.time) return; F.gT = this.bw.time + 0.4;
    this.thump(p, sp, F);
    if (sp < 7 || F.landed) return;
    F.landed = true;
    // はじめて強く地面に当たった: 地面に近い所に沿って衝撃
    const b = F.body, s = b.shapes[0], a = s.h[1] > Math.max(s.h[0], s.h[2]) ? 1 : s.h[0] > s.h[2] ? 0 : 2, n = clamp(Math.ceil(s.h[a] * 2 / 10), 2, 8), E = this.GM;
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) / n * 2 - 1) * s.h[a], x = s.wc.x + b.ax[a].x * u, y = s.wc.y + b.ax[a].y * u, z = s.wc.z + b.ax[a].z * u, g = heightAt(x, z);
      if (y - g > F.wd * 0.9 + 3) continue;
      const q = new V(x, g + 1, z); this.dust(x, g + 1, z, 20, F.wd, 0, 2, 0, 5, 20, 7); for (let k = 0; k < 6; k++) this.bit(x, g + 3, z, (Math.random() - 0.5) * 18, 3 + Math.random() * 7, (Math.random() - 0.5) * 18, 0.3 + Math.random() * 0.9);
      if (F.mine) { E.boom(q, clamp(F.wd * 0.6, 6, 14), F.by, 0.7, { noFx: true, nobld: true }); this.raze(q, clamp(F.wd * 0.4, 3, 7), { byPlayer: F.by, own: true }); }
    }
    if (E.audio.explosion) E.audio.explosion(new V(F.cx, F.g, F.cz));
  }
  // 人が倒れるビルに当たる・上に乗る（actors.js の moveHuman から）。戻り値: 床の高さ
  hangLift(h) { return hangLift(this, h); }
  human(h, dt, floor) {
    { const f = towerRide(this, h, dt); if (f !== null) return f; } // 塔の部屋の中にいたまま落ちる（towerride.js）
    const p = h.pos, v = h.vel, r = h.r || 0.3, GM = this.GM, me = h === GM.P; let on = null;
    h.mvT = (h.mvT || 0) - dt;
    for (const b of this.chunks.movers) {
      if (h.twOut > GM.time && b.F && b.F.W.tw) continue; // 塔の部屋から出たところ
      if (p.x < b.min.x - 1 || p.x > b.max.x + 1 || p.z < b.min.z - 1 || p.z > b.max.z + 1 || p.y > b.max.y + 1 || p.y + 1.8 < b.min.y) continue;
      const A = b.ax;
      for (const s of b.shapes) for (const e of [r, 1.35]) {
        _p.set(p.x, p.y + e, p.z).sub(s.wc);
        const l = [_p.dot(A[0]), _p.dot(A[1]), _p.dot(A[2])], c = l.map((x, k) => clamp(x, -s.h[k], s.h[k])), d = l.map((x, k) => x - c[k]), D = Math.hypot(...d);
        const feet = e === r, tol = feet && h.onMover === b ? 0.35 : 0; // 乗っている間は少し浮いても離れない
        if (D >= r + tol) continue;
        let n = _n, push;
        if (D > 1e-5) { n.set(0, 0, 0); for (let k = 0; k < 3; k++) n.addScaledVector(A[k], d[k] / D); push = r - D; }
        else { let a = 0, m = 1e9; for (let k = 0; k < 3; k++) { const q = s.h[k] - Math.abs(l[k]); if (q < m) { m = q; a = k; } } n.copy(A[a]).multiplyScalar(Math.sign(l[a]) || 1); push = m + r; }
        b.velAt(p.x, p.y, p.z, _s);
        const cl = (_s.x - v.x) * n.x + (_s.y - v.y) * n.y + (_s.z - v.z) * n.z;
        if (feet && n.y > 0.55) { // 上に立つ
          const y = p.y + push / n.y; if (y > floor) { floor = y; on = b; if (h.onMover !== b) h.mvy = _s.y; }
          if (n.y < 0.82) { p.x += n.x * 3 * dt; p.z += n.z * 3 * dt; } // かたむくとすべる
          continue;
        }
        if (push <= 0) continue;
        p.addScaledVector(n, push); if (n.y < 0 && p.y < floor) p.y = floor;
        if (cl > 0) { v.x += n.x * cl; v.z += n.z * cl; if (n.y > 0) v.y += n.y * cl; }
        const pin = n.y < -0.4 && p.y - floor < 0.4 && _s.y < -0.6; // 地面との間にはさまれた
        if ((cl > 5 || pin) && h.mvT <= 0) this.bump(h, me, pin ? 40 : cl, n, b.F);
      }
    }
    if (h.onMover && on === h.onMover) { // いっしょに動く。ビルが急に止まったら、その衝撃でけが
      on.velAt(p.x, p.y, p.z, _s); p.x += _s.x * dt; p.z += _s.z * dt; if (_s.y > 0) floor += _s.y * dt; else { floor += _s.y * dt; p.y = Math.min(p.y, floor + 0.02); }
      const dv = _s.y - (h.mvy ?? _s.y); if (dv > 7 && h.mvT <= 0) this.bump(h, me, dv, _n.set(0, 1, 0), on.F); h.mvy = _s.y;
    }
    h.onMover = on;
    return floor;
  }
  bump(h, me, sp, n, F) {
    const GM = this.GM; h.mvT = 0.7;
    if (me) { if (h.dead || h.inv > 0) return; GM.damagePlayer((sp - 4) * 5.5); if (!h.dead) GM.knockPlayer(new V(n.x, 0, n.z), Math.min(9, sp * 0.45), 1.6); GM.thud(h.pos, Math.min(30, sp)); return; }
    if (h.role !== undefined || h.state !== undefined) GM.peds.hurt(h, (sp - 3) * 9, { byPlayer: F && F.by, dir: new V(n.x, 0, n.z), knock: Math.min(8, sp * 0.4) });
  }
  // ---- モビルスーツ
  // 塊の下に入って支える力（真下へつぶれる動きのとき）
  prop(F) {
    let sum = 0; const b = F.body;
    for (const [m, B] of this.ms) {
      const s = B.shapes[0], top = B.pos.y + s.h[1];
      if (B.skipT > 0 || top < b.min.y || B.pos.y > b.max.y || B.pos.x < b.min.x || B.pos.x > b.max.x || B.pos.z < b.min.z || B.pos.z > b.max.z) continue;
      sum += B.cap; B.load += B.cap; B.pen = Math.max(B.pen, Math.min(4, top - b.min.y)); B.pn.set(0, -1, 0); B.pp.set(B.pos.x, top, B.pos.z); B.F = F; F.held = this.bw.time;
    }
    return sum;
  }
  mechs(dt) {
    const GM = this.GM, P = GM.police, seen = new Set();
    const L = this.chunks.movers.length ? P.mechs.concat(GM.net && GM.net.on ? GM.net.sync.mechList() : []) : [];
    for (const m of L) {
      if (!m.ready || m.dead || m.gone || m.state === 'fall' || m.wrOn) continue; // ウェイブライダーは支えられない
      let near = false; for (const b of this.chunks.movers) if (m.pos.x > b.min.x - 60 && m.pos.x < b.max.x + 60 && m.pos.z > b.min.z - 60 && m.pos.z < b.max.z + 60) near = true;
      if (!near) continue; seen.add(m);
      let B = this.ms.get(m); if (!B) { B = msBody(); B.last = m.pos.clone(); this.ms.set(m, B); this.bw.add(B); }
      const H = m.isRaf ? 35 : m.isF91 ? 15.6 : m.isMs ? m.height : 18, w = m.isRaf ? 8 : 2.6, C = m.ctl || {}, up = m.netProxy ? m.pilot : C.up || C.boost;
      // 支えられる重さ（建物の体積 m³）: 上昇・ブースト中は力が増す
      B.cap = (m.isRaf ? 90000 : m.isF91 ? 34000 : m.isMs ? m.S.cap : 24000) * (up ? 1.5 : 1) * (m.maxOn ? 1.4 : 1) * (!m.isRaf && m.pos.y < GM.mechFloor(m.pos.x, m.pos.z) + 0.8 ? 1.8 : 1); // 地面に足がついていれば踏んばれる
      const h = (H - B.squat + (m.isRaf ? 0 : 2.5 * B.k)) / 2, s = B.shapes[0]; s.h[0] = s.h[2] = w + (m.isRaf ? 0 : 1.1 * B.k); s.h[1] = h; B.H = H; // 支えている間は腕を上げている分だけ高い
      // 支えている間は、前へ進んでもゆっくり押す（押しすぎて割らない）
      B.v.subVectors(m.pos, B.last).multiplyScalar(1 / dt); { const mv = B.hF && B.hF.a < 0.07 ? 0 : B.k > 0.05 ? 1.2 : 2.5; if (B.v.length() > mv) B.v.setLength(mv); } (B.prev || (B.prev = new V())).copy(B.last); B.last.copy(m.pos);
      B.pos.set(m.pos.x, m.pos.y + h, m.pos.z); B.updateDerived(); B.pen = 0; B.load = 0; B.hF = B.F || (B.k > 0.05 ? B.hF : null); B.F = null; B.stand = null; B.sp = 0; B.skipT -= dt;
    }
    for (const [m, B] of this.ms) if (!seen.has(m)) { this.bw.remove(B); this.ms.delete(m); m.holdK = 0; m.squatK = 0; }
  }
  // (x, z) の真下にある塊の上の面（高さ y のすぐ下まで）。モビルスーツの足場
  floorAt(x, z, y) {
    let h = -1e9; this.fb = null;
    for (const b of this.chunks.movers) {
      if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z || b.min.y > y + 2.5) continue;
      for (const s of b.shapes) { // 真上から下ろした線と、かたむいた箱
        const dx = x - s.wc.x, dz = z - s.wc.z; let t0 = -1e9, t1 = 1e9, ny = 0;
        for (let a = 0; a < 3; a++) {
          const A = b.ax[a], o = dx * A.x + dz * A.z; if (Math.abs(A.y) < 1e-5) { if (Math.abs(o) > s.h[a]) { t1 = -2e9; break; } continue; }
          const u = (-s.h[a] - o) / A.y, v = (s.h[a] - o) / A.y; t0 = Math.max(t0, Math.min(u, v)); if (Math.max(u, v) < t1) { t1 = Math.max(u, v); ny = Math.abs(A.y); }
        }
        if (t1 < t0 || ny < 0.5) continue; const q = s.wc.y + t1; if (q <= y + 2.5 && q > h) { h = q; this.fb = b; }
      }
    }
    return h;
  }
  // モビルスーツは塊の中に入れない: 0.4m より深く入ったら、必ず外へ出す（力が足りないときは、これで押されて下がる）。
  // 戻り値: 地面や後ろの建物にはさまれて、逃げられなかった深さ
  keepOut(m, B, ground) {
    // 速く動いたとき: 通り道を 1.5m ずつたどり、最初に当たった所で止める（突き抜けない）
    const to = m.pos.clone(), L = B.prev ? to.distanceTo(B.prev) : 0, n = L > 1.5 && L < 25 ? Math.ceil(L / 1.5) : 1; let stuck = 0;
    for (let i = 1; i <= n; i++) { if (n > 1) m.pos.lerpVectors(B.prev, to, i / n); this.kept = false; stuck = this.pushOut(m, B, ground); if (this.kept) break; }
    return stuck;
  }
  pushOut(m, B, ground) {
    const GM = this.GM, s = B.shapes[0]; let stuck = 0;
    for (let it = 0; it < 4; it++) {
      B.pos.set(m.pos.x, m.pos.y + s.h[1], m.pos.z); B.updateDerived();
      let D = 0.4, n = null;
      for (const F of this.falls) {
        const b = F.mode === 'free' && F.body; if (!b || (B.skipT > 0 && B.skip === F)) continue;
        if (b.min.x > B.max.x || b.max.x < B.min.x || b.min.y > B.max.y || b.max.y < B.min.y || b.min.z > B.max.z || b.max.z < B.min.z) continue;
        for (const t of b.shapes) { const c = boxBox(s.wc, B.ax, s.h, t.wc, b.ax, t.h); for (let k = 0; k < c; k++) if (BB.depth[k] > D) { D = BB.depth[k]; n = _n.set(BB.nx, BB.ny, BB.nz); } }
      }
      if (!n) break;
      let d = D - 0.35; this.kept = true;
      const hz = Math.hypot(n.x, n.z); if (hz > 0.75) { d /= hz; n.set(n.x / hz, 0, n.z / hz); } // かたむいた壁: まっすぐ後ろへ戻す（壁に沿って上下にすべらない）
      if (n.y < -0.3 && ground) { // 上から押さえられている: 横へ逃がさず、ひざで受ける
        stuck = Math.max(stuck, d * -n.y); break;
      }
      const x = m.pos.x + n.x * d, z = m.pos.z + n.z * d;
      if (GM.mechFloor(x, z, 2.5, m.pos.y) < m.pos.y + 7) { m.pos.x = x; m.pos.z = z; } else stuck = Math.max(stuck, d);
      m.pos.y = Math.max(m.pos.y + n.y * d, GM.mechFloor(m.pos.x, m.pos.z, 2.5, m.pos.y));
      if (m.vel) { const v = m.vel.x * n.x + m.vel.y * n.y + m.vel.z * n.z; if (v < -1.5) m.vel.addScaledVector(n, -1.5 - v); } // 押しこむ速さは残す（ビルを押せる）
    }
    return stuck;
  }
  // 力の結果: 押し負けた分だけ下がる・ひざを曲げる。つぶれたら支えられない
  yield(dt, n) {
    const GM = this.GM;
    for (const [m, B] of this.ms) {
      // 塊の上に立っている: 支える扱いにせず、足場としていっしょに動く
      if (!m.netProxy) {
        if (B.stand && B.sp > 0.05) m.pos.y += Math.min(B.sp, 3) * Math.min(1, 12 * dt);
        const h = this.floorAt(m.pos.x, m.pos.z, m.pos.y), b = this.fb;
        if (b && m.pos.y < h + 1) { b.velAt(m.pos.x, h, m.pos.z, _s); m.pos.x += _s.x * dt; m.pos.z += _s.z * dt; m.pos.y = Math.max(h, m.pos.y + Math.min(0, _s.y) * dt); if (m.vel && m.vel.y < 0) m.vel.y = 0; }
      }
      if (B.stand) B.last.copy(m.pos);
      const on = !!B.F; B.k += ((on ? 1 : 0) - B.k) * (1 - Math.exp(-(on ? 12 : 4) * dt)); m.holdK = B.k < 0.02 ? 0 : B.k;
      if (on) B.up = clamp((B.pp.y - m.pos.y - B.H * 0.55) / (B.H * 0.3), 0, 1); m.holdUp = B.up || 0;
      const fl = m.isRaf ? heightAt(m.pos.x, m.pos.z) : GM.mechFloor(m.pos.x, m.pos.z), ground = m.pos.y < fl + 0.8;
      B.sl = (B.sl || 0) + ((on ? B.load / n / B.cap : 0) - (B.sl || 0)) * (1 - Math.exp(-6 * dt));
      // 壁に向かって進んでいる間は手でつかむ: 壁に沿って横へすべらない（横や後ろへ動かせば離れられる）
      if (on && !m.netProxy && B.prev && B.skipT <= 0) {
        const C = m.ctl || {}, l = Math.hypot(C.mx || 0, C.mz || 0), hz = Math.hypot(B.pn.x, B.pn.z);
        if (l > 0.1 && hz > 0.6) {
          const nx = B.pn.x / hz, nz = B.pn.z / hz, tx = -nz, tz = nx;
          if ((C.mx * nx + C.mz * nz) / l < -0.45) {
            const b = B.F.body, t = (m.pos.x - B.prev.x) * tx + (m.pos.z - B.prev.z) * tz; let u = 0; if (b) { b.velAt(m.pos.x, B.pp.y, m.pos.z, _s); u = (_s.x * tx + _s.z * tz) * dt; }
            if (Math.abs(t) < 8) { m.pos.x -= tx * (t - u); m.pos.z -= tz * (t - u); }
            if (m.vel) { const v = m.vel.x * tx + m.vel.z * tz; m.vel.x -= tx * v; m.vel.z -= tz * v; }
          }
        }
      }
      const press = m.netProxy || B.stand ? 0 : this.keepOut(m, B, ground);
      if (press > 0) B.squat += Math.min(press, 30 * dt); else if (!on || B.sl < 0.75) B.squat = Math.max(0, B.squat - dt * 2.2);
      B.last.copy(m.pos); // 押された分は、自分で動いた速さに数えない
      m.squatK = clamp(B.squat / (B.H * 0.4), 0, 1);
      if (!on) continue;
      const load = B.sl, me = m === GM.P.mech;
      if (!m.netProxy && m.pilot && !ground && m.vel && !(m.ctl && m.ctl.down)) m.vel.y = clamp(m.vel.y, 0, 3); // 空中で支えている間は、その場にとどまる
      B.fx = (B.fx || 0) - dt;
      if (B.fx <= 0) { B.fx = 0.12; const y = m.pos.y + (ground ? 0.5 : 2); this.dust(m.pos.x, y, m.pos.z, 2, 5, 0, ground ? 1 : -9, 0, 1.5, 6, 1.6, 0.6); this.dust(B.pp.x, B.pp.y, B.pp.z, 1, 2, 0, -2, 0, 1, 4, 1.8); if (Math.random() < load) for (let k = 0; k < 5; k++) GM.effects.glow.emit(B.pp.x, B.pp.y, B.pp.z, (Math.random() - 0.5) * 14, Math.random() * 6, (Math.random() - 0.5) * 14, 0.4, 0.2, 0.05, 6, 3.4, 1.2, 1, 1, -14); }
      if (me) {
        GM.camShake(0.12 + 0.3 * clamp(load, 0, 1)); B.say = (B.say || 0) - dt;
        if (B.say <= 0) { B.say = 1.2; GM.toast(load > 0.97 ? '重すぎる！ 押されている' : `ビルを支えている（力 ${Math.round(clamp(load, 0, 1) * 100)}%）`, 1.3); if (GM.audio.servo) GM.audio.servo(m.pos, 1.2); }
      }
      if (B.squat > B.H * 0.42) { // 支えきれない
        // 塊のほうに穴があき、そこを通って落ちてくる
        if (!m.netProxy) { const u = B.F, a = this.toRest(u, m.pos), e = this.toRest(u, new V(m.pos.x, m.pos.y + B.H + 4, m.pos.z)); if (u.mode === 'free' && u.body) this.job(u).hits.push([a.x, a.y, a.z, 6.5, e.x, e.y, e.z]); }
        B.skip = B.F; B.skipT = 1.2; B.squat = 0; B.k = 0;
        if (!m.netProxy) m.hurt(m.isRaf ? 1500 : 2400, false, B.pp.clone()); if (me) GM.toast('支えきれなかった！', 2);
      }
    }
  }
  physics(dt) {
    if (!this.bw.bodies.length && !this.ms.size) return;
    this.mechs(dt);
    if (this.falls.some((F) => F.mode === 'free')) {
      const n = clamp(Math.ceil(dt * 90), 1, 6), h = Math.min(dt, 0.066) / n;
      for (let i = 0; i < n; i++) this.bw.step(h);
      this.nn = n;
    } else { this.nn = 1; this.bw.time += dt; }
    // オンライン: 壊した人の画面の動きに合わせる
    const N = this.GM.net; this.sendT -= dt;
    if (N && N.on && this.sendT <= 0) {
      this.sendT = 0.12; const f = (v) => Math.round(v * 1000) / 1000;
      for (const F of this.falls.filter((F) => F.mine && F.mode === 'free' && F.body && F.vol > 300).sort((a, b) => b.vol - a.vol).slice(0, 6)) { const b = F.body, W = F.W; N.out({ t: 'bf', k: [W.ch.cx, W.ch.cz, W.id], n: Math.round(F.vol), c: F.rc.toArray().map(f), p: b.pos.toArray().map(f), q: b.q.toArray().map(f), v: b.v.toArray().map(f), w: b.w.toArray().map(f), h: this.bw.time - F.held < 0.3 ? 1 : 0 }, false); }
    }
  }
  poseIn(m) {
    const F = this.findBlock(m); if (!F || F.mine) return;
    const b = F.body, p = _p.fromArray(m.p), d = p.distanceTo(b.pos); if (d > 80) return;
    if (b.sleeping && (d > 0.3 || Math.hypot(...m.v) > 0.5)) { b.wake(); F.still = 0; } else if (b.sleeping) return;
    b.pos.lerp(p, d > 8 ? 0.7 : 0.3); b.q.slerp(_q.fromArray(m.q).normalize(), 0.3); b.v.fromArray(m.v).clampLength(0, 60); b.w.fromArray(m.w).clampLength(0, 5); b.updateDerived();
    if (m.h) F.held = this.bw.time;
  }

  update(dt) {
    if (dt <= 0) return;
    const GM = this.GM;
    this.physics(dt); this.runJobs(); this.sink.update(dt);
    if (this.farQ.size && (this.farT -= dt) <= 0) { this.farT = 0.7; this.farDraw(); }
    if (GM.net && GM.net.on && !this.sink.on && (this.hT -= dt) <= 0) { this.hT = 2; GM.net.sync.wreckCheck(); }
    for (const W of this.wait) if (GM.time >= W.fallAt) { this.collapse(W); break; }
    for (const W of this.fresh) this.rebuild(W); // はじめて壊れた建物は、消えて見えないようその場で
    for (const W of this.dirty) if (!(GM.time - W.rT < this.gap)) { this.rebuild(W); break; } // 1 フレームに 1 つまで。続けて壊れている建物は 0.15 秒ごとにまとめて作り直す
    this.cars = this.falls.length ? GM.allCars() : null;
    for (let i = this.falls.length - 1; i >= 0; i--) { const F = this.falls[i]; if (this.step(F, dt)) { this.falls.splice(this.falls.indexOf(F), 1); this.finish(F); } }
    if (this.ms.size) this.yield(dt, this.nn || 1);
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
    const sk = [...this.sink.sunk.keys()]; this.sink.reset(); for (const k of sk) { const c = this.farKey(k), ch = this.chunks.get(c[0], c[1]); if (ch && !(ch.wr && ch.wr.W.size)) this.chunks.unload(ch); }
    this.store.clear(); this.dirty.clear(); this.fresh.clear(); this.wait.clear(); this.fires.length = 0; this.bits.length = 0;
    this.jobs.length = 0; for (const F of this.falls) this.unbody(F);
    for (const F of this.falls) for (const g of [F.grp, F.low]) if (g) { this.scene.remove(g); g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    this.falls.length = 0;
    for (const ch of [...this.chunks.chunks.values()]) if (ch.wr && ch.wr.W.size) this.chunks.unload(ch); // 読みなおすと元の形になる
    leaveTower(this, this.GM.P, 0); this.masks.clear(); this.farQ.clear(); if (this.GM.tower) this.GM.tower.setRest(null);
  }
}
const _n = new V(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new V(), _s = new V();
