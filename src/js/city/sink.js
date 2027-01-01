// 建物の崩れ方「沈み込む」（初期設定）。物理演算はしない:
// 合計ダメージが HP に届くまで見た目は変わらず、届いたら建物がまるごと「ズザー」と地面へ沈み、低いがれきの山だけが残る。
// ダメージの 1 は Ζ のビーム 1 発分。小さい一軒家は崩れない（軽量化）。壊れた形は wreck.js の仕組み（全部のマスがなくなった建物）で持つ
// オンライン: 攻めた人がダメージを知らせ（wd）、どの画面でも同じ合計で崩れる。取りこぼしに備えて「崩れた」も知らせる（wc）
import * as THREE from 'three';
import { heightAt } from './world.js';
import { clamp } from './noise.js';
import { MeshBuilder } from './meshbuilder.js';
import { makeStatic } from './chunks.js';

const V = THREE.Vector3, _v = new V(), _w = new V();
export const HP = 3.5, FAR = 400; // FAR: どのプレイヤーからもこれだけ離れた建物のダメージは忘れる（m）
const int = Number.isInteger, okKey = (k) => Array.isArray(k) && k.length === 3 && k.every(int) && k[2] >= 0 && k[2] < 2000;

export class Sinker {
  constructor(W) { this.W = W; this.GM = W.GM; this.dm = new Map(); this.sunk = new Map(); this.q = []; this.list = []; this.ft = 0; }
  get on() { const GM = this.GM, N = GM.net; return N && N.on ? N.cfg.wreck !== 'phys' : GM.CS.opt.wreck !== '1'; }
  has(k) { const s = this.sunk.get(this.W.chunks.key(k[0], k[1])); return !!s && s.has(k[2]); }
  reset() { this.dm.clear(); this.sunk.clear(); this.q.length = 0; for (const S of this.list) this.drop(S); this.list.length = 0; }
  // 街区の建物を、くっついている箱ごとにまとめた一覧
  blds(ch) {
    if (ch.sk) return ch.sk;
    const X = ch.wr || (ch.wr = this.W.survey(ch)), m = new Map();
    X.S.forEach((s, i) => { const c = X.cl[i]; let e = m.get(c); if (!e) m.set(c, e = { id: c, L: [], y0: 1e9, y1: -1e9, a: 0 }); e.L.push(s); e.y0 = Math.min(e.y0, s.minY); e.y1 = Math.max(e.y1, s.maxY); e.a += s.h[0] * s.h[2] * 4; });
    for (const e of m.values()) e.ok = e.y1 - e.y0 >= 9 || (e.y1 - e.y0 >= 6 && e.a >= 500); // 一軒家は 6〜8m
    return (ch.sk = [...m.values()]);
  }
  // 当たった: p のまわり r の建物にダメージ d。one: いちばん近い 1 棟だけ
  hit(p, r, d, { one = false, byPlayer = false } = {}) {
    const C = this.W.chunks, F = []; if (!(d > 0)) return false;
    for (let cz = Math.floor((p.z - r - 3) / 100); cz <= Math.floor((p.z + r + 3) / 100); cz++) for (let cx = Math.floor((p.x - r - 3) / 100); cx <= Math.floor((p.x + r + 3) / 100); cx++) {
      const ch = C.get(cx, cz); if (!ch || !ch.blds || !ch.blds.length) continue;
      for (const e of this.blds(ch)) {
        let b = 1e9; for (const s of e.L) {
          if (p.x < s.minX - r || p.x > s.maxX + r || p.y < s.minY - r || p.y > s.maxY + r || p.z < s.minZ - r || p.z > s.maxZ + r) continue;
          _v.set(p.x - s.c.x, p.y - s.c.y, p.z - s.c.z); b = Math.min(b, Math.hypot(...[0, 1, 2].map((a) => Math.max(0, Math.abs(_v.dot(s.ax[a])) - s.h[a]))));
        }
        if (b <= r && !this.has([cx, cz, e.id])) F.push({ b, e, k: [cx, cz, e.id] });
      }
    }
    if (!F.length) return false;
    F.sort((a, b) => a.b - b.b);
    for (const f of one ? F.slice(0, 1) : F) {
      if (!f.e.ok) continue;
      const N = this.GM.net; if (N && N.on) N.out({ t: 'wd', k: f.k, d: Math.round(d * 100) / 100 }, true);
      this.add(f.k, d, p.x, p.z, byPlayer, true);
    }
    return true;
  }
  add(k, d, x, z, by, mine) {
    if (this.has(k)) return;
    const s = k.join(), e = this.dm.get(s) || { d: 0 }; e.d += d; e.x = x; e.z = z; this.dm.set(s, e);
    if (e.d < HP - 1e-6) return;
    const N = this.GM.net; if (mine && N && N.on) N.out({ t: 'wc', k }, true);
    this.fall(k, by);
  }
  // 崩れると決まった。読みこんでいない街区は、読みこんだときに崩れた後の形で出る
  fall(k, by = false, quiet = false) {
    if (this.has(k)) return;
    const C = this.W.chunks, key = C.key(k[0], k[1]); let s = this.sunk.get(key); if (!s) this.sunk.set(key, s = new Set()); s.add(k[2]); this.dm.delete(k.join());
    const ch = C.get(k[0], k[1]);
    if (!ch) { this.W.farQ.set(key, quiet ? -9 : this.GM.time); return; }
    if (quiet) this.flat(ch, k[2]); else this.q.push({ ch, id: k[2], by });
  }
  // 崩れた後の形にする
  flat(ch, id) {
    const W = this.W.wOf(ch, id); if (!W) return null;
    for (const Q of W.G) Q.dead.fill(1);
    W.sunk = true; W.fallAt = 0; W.chT = this.GM.time; this.W.wait.delete(W); this.W.rebuild(W); if (W.tw) this.heap(W);
    return W;
  }
  replay(ch) { const s = this.sunk.get(this.W.chunks.key(ch.cx, ch.cz)); if (s) for (const id of s) this.flat(ch, id); }
  // 塔の跡のがれき（ふつうの建物は wreck.js の heap が作る）
  heap(W) {
    const g = W.tw.rest; if (!g || g.userData.hp) return; g.userData.hp = true;
    const Q = W.G[0], { x, z } = W.tw.at, b = new MeshBuilder({ color: true, extra: 'atile' }); b.ox = x; b.oz = z; const m = Q.n[0] / 2 - 0.5;
    for (let k = 0; k < Q.n[2]; k++) for (let i = 0; i < Q.n[0]; i++) {
      const d = Math.hypot(i - m, k - m); if (d > 5.5) continue;
      const h = 3.2 - d * 0.4; this.W.pile(b, Q, i, k, h); const p = this.W.world(Q, i + 0.5, 0, k + 0.5), y = heightAt(p[0], p[2]), s = makeStatic(p[0], y + h * 0.3, p[2], Q.cs[0] / 2, h * 0.3, Q.cs[2] / 2, 0, { friction: 0.7 });
      W.ch.index.add(s);
    }
    const o = new THREE.Mesh(b.build(), this.W.M.building); o.receiveShadow = true; g.add(o);
  }
  // 沈みはじめ: 見た目は 1 つの塊、当たりは元の箱。がれきは先に置いておき、建物が沈むと見えてくる
  start({ ch, id, by }) {
    const K = this.W, GM = this.GM; if (K.chunks.get(ch.cx, ch.cz) !== ch) return;
    const was = ch.wr && ch.wr.W.get(id), W = K.wOf(ch, id); if (!W) return;
    const src = W.tw ? (was ? W.sts : ch.twS) : was ? W.sts.filter((s) => s.building) : W.G.map((Q) => Q.s), L = [];
    for (const s of src) if (!(W.tw || was) || !s.dead) L.push({ ...s, c: s.c.clone(), h: s.h.slice(), dead: false, stamp: 0, building: true, breakable: false });
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9; for (const s of L) { x0 = Math.min(x0, s.minX); x1 = Math.max(x1, s.maxX); y0 = Math.min(y0, s.minY); y1 = Math.max(y1, s.maxY); z0 = Math.min(z0, s.minZ); z1 = Math.max(z1, s.maxZ); }
    if (!L.length) { this.flat(ch, id); return; }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, g = Math.min(heightAt(cx, cz), heightAt(x0, z0), heightAt(x1, z1), heightAt(x0, z1), heightAt(x1, z0));
    const grp = K.group(K.shape(W, () => true, cx, cz).B, 0, W.mats); grp.position.set(cx, 0, cz); K.scene.add(grp);
    this.flat(ch, id);
    for (const s of L) ch.index.add(s);
    const H = y1 - g, S = { ch, L, grp, by, cx, cz, x0, x1, y0, y1, z0, z1, g, H, t: 0, y: 0, v: 0, dT: 0, vm: H / clamp(2 + H / 32, 2.2, 7.5) * 1.3, hit: new Map() };
    this.list.push(S); this.room(S);
    if (GM.audio.collapse) GM.audio.collapse(new V(cx, g + Math.min(H, 20), cz), clamp(H * (x1 - x0) * (z1 - z0) / 60000, 0.35, 1), 1.5 + H / S.vm);
  }
  // 崩れる建物の店の中にいた: 外へ出てけが
  room(S) {
    const GM = this.GM, I = GM.interiors, R = I && I.cur; if (!R || R.s.x < S.x0 - 4 || R.s.x > S.x1 + 4 || R.s.z < S.z0 - 4 || R.s.z > S.z1 + 4) return;
    I.exit('建物が崩れた'); GM.damagePlayer(45);
  }
  drop(S) { S.grp.parent && S.grp.parent.remove(S.grp); S.grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); const D = new Set(S.L); for (const s of S.L) s.dead = true; for (const l of S.ch.index.b) { let n = 0; for (const s of l) if (!D.has(s)) l[n++] = s; l.length = n; } }
  update(dt) {
    if ((this.ft -= dt) <= 0) { this.ft = 2; this.forget(); }
    if (this.q.length) this.start(this.q.shift()); // 1 フレームに 1 棟
    for (let i = this.list.length - 1; i >= 0; i--) { const S = this.list[i]; if (this.step(S, dt)) { this.drop(S); this.list.splice(i, 1); } }
  }
  // どのプレイヤーからも離れた建物のダメージは忘れる（崩れた建物はそのまま）
  forget() {
    if (!this.dm.size) return;
    const GM = this.GM, N = GM.net, A = [GM.focusPos()]; if (N && N.on) for (const r of N.remotes.values()) if (r.pos) A.push(r.pos);
    for (const [k, e] of this.dm) if (A.every((p) => (p.x - e.x) ** 2 + (p.z - e.z) ** 2 > FAR * FAR)) this.dm.delete(k);
  }
  step(S, dt) {
    const K = this.W, GM = this.GM; if (K.chunks.get(S.ch.cx, S.ch.cz) !== S.ch) return true;
    S.t += dt; S.dT -= dt;
    if (S.t > 0.35) S.v = Math.min(S.vm, S.v + 7 * dt); // はじめにきしんでから、ゆっくり動きだす
    const d = S.v * dt, c = GM.camera.position, D = Math.hypot(S.cx - c.x, S.cz - c.z); S.y += d;
    S.grp.position.set(S.cx + (Math.random() - 0.5) * 0.14, -S.y, S.cz + (Math.random() - 0.5) * 0.14);
    S.grp.visible = !(GM.rail && GM.rail.under); // 地下鉄から、沈んだ建物が見えないように
    // 当たり: 見えている建物と同じだけ箱も下がる
    for (const s of S.L) { if (s.dead) continue; s.c.y -= d; s.minY -= d; s.maxY -= d; if (s.maxY < S.g - 1) s.dead = true; }
    for (const b of GM.world.bodies) if (b.sleeping && b.pos.x > S.x0 - 3 && b.pos.x < S.x1 + 3 && b.pos.z > S.z0 - 3 && b.pos.z < S.z1 + 3) b.wake();
    this.crush(S, dt);
    if (D < 900 && S.dT <= 0) { // すそから粉じんが吹き出す
      S.dT = 0.09; const k = clamp(S.H / 60, 0.35, 1), w = S.x1 - S.x0, l = S.z1 - S.z0;
      for (let i = 0; i < 4; i++) {
        const a = Math.random() < w / (w + l), sg = Math.random() < 0.5 ? 1 : -1, u = Math.random(), x = a ? S.x0 + w * u : sg > 0 ? S.x1 : S.x0, z = a ? sg > 0 ? S.z1 : S.z0 : S.z0 + l * u, nx = a ? 0 : sg, nz = a ? sg : 0, y = heightAt(x, z) + 1;
        K.dust(x, y, z, 1.6, 4, nx * (7 + 12 * k), 1 + 2 * k, nz * (7 + 12 * k), 3 + 2 * k, 9 + 9 * k, 3 + 2.5 * k);
        if (i < 2) K.bit(x, y + 1, z, nx * (4 + Math.random() * 9), 2 + Math.random() * 6, nz * (4 + Math.random() * 9), 0.25 + Math.random() * 0.8);
      }
      if (S.v > 1) GM.camShake(clamp(0.5 * k - D / 260, 0, 0.5) * 0.5);
    }
    return S.y > S.H + 1;
  }
  // 下敷き・中に入ってしまった物: 大きなけがをして、いちばん近い外へ出る
  crush(S, dt) {
    const GM = this.GM, P = GM.P; for (const [o, t] of S.hit) if (t > 0) S.hit.set(o, t - dt);
    const near = (p) => p.x > S.x0 - 1 && p.x < S.x1 + 1 && p.z > S.z0 - 1 && p.z < S.z1 + 1;
    const inBox = (p, h, out) => {
      if (!near(p)) return false;
      for (const s of S.L) {
        if (s.dead || s.slope || s.tilt || p.y > s.maxY - 1.2 || p.y + h < s.minY + 0.1) continue;
        _v.set(p.x - s.c.x, 0, p.z - s.c.z); const u = _v.dot(s.ax[0]), w = _v.dot(s.ax[2]), a = s.h[0] - Math.abs(u), b = s.h[2] - Math.abs(w); if (a < 0.35 || b < 0.35) continue;
        const A = a < b ? s.ax[0] : s.ax[2], g = a < b ? u : w; out.set(A.x, 0, A.z).multiplyScalar((g < 0 ? -1 : 1)); out.m = Math.min(a, b); return true;
      }
      return false;
    };
    const once = (o) => { if (S.hit.get(o) > 0) return false; S.hit.set(o, 0.7); return true; };
    if (!P.dead && !P.car && !P.mech && !P.pass && !GM.inside && inBox(P.pos, 1.8, _w)) { P.pos.addScaledVector(_w, Math.min(_w.m + 0.5, 30 * dt + 0.2)); if (once(P)) { GM.damagePlayer(55); if (!P.dead) GM.knockPlayer(_w.clone(), 6, 1.6); } }
    for (const p of GM.peds.list) if (p.state !== 'dead' && !p.netProxy && inBox(p.pos, 1.8, _w) && once(p)) { p.pos.addScaledVector(_w, Math.min(_w.m + 0.5, 3)); GM.peds.hurt(p, 90, { byPlayer: S.by, dir: _w.clone(), knock: 5 }); }
    for (const c of GM.allCars()) { const b = c.body; if (c.netProxy || b.kinematic || !inBox(b.pos, 1, _w)) continue; b.pos.addScaledVector(_w, Math.min(_w.m + 1.5, 20 * dt)); if (once(c)) { b.v.addScaledVector(_w, 8); if (!c.exploded) GM.hurtCar(c, 500, S.by); } }
    for (const m of GM.police.mechs) if (m.ready && !m.dead && !m.gone && !m.netProxy && inBox(m.pos, (m.height || 17) * 0.9, _w)) { m.pos.addScaledVector(_w, Math.min(_w.m + 2, 40 * dt)); if (once(m)) m.hurt(1500, false, new V(m.pos.x, m.pos.y + 9, m.pos.z)); }
  }
  // ------------------------------------------------------------ オンライン（netsync.js）
  onMsg(m) {
    if (m.t === 'wd') { if (okKey(m.k) && Number.isFinite(m.d) && this.on) this.add(m.k, clamp(m.d, 0, HP), m.k[0] * 100 + 50, m.k[1] * 100 + 50, false, false); }
    else if (m.t === 'wc') { if (okKey(m.k)) this.fall(m.k); }
    else if (m.t === 'wl' && Array.isArray(m.L)) { for (const k of m.L.slice(0, 300)) if (okKey(k)) this.fall(k, false, true); if (Array.isArray(m.D)) for (const e of m.D.slice(0, 300)) if (Array.isArray(e) && okKey(e.slice(0, 3)) && Number.isFinite(e[3])) this.dm.set(e.slice(0, 3).join(), { d: clamp(e[3], 0, HP - 0.01), x: e[0] * 100 + 50, z: e[1] * 100 + 50 }); }
  }
  state() { // 新しく来た人へ
    const L = [], D = [], out = []; for (const [key, s] of this.sunk) { const c = this.W.farKey(key); for (const id of s) L.push([c[0], c[1], id]); }
    for (const [k, e] of this.dm) D.push([...k.split(',').map(Number), Math.round(e.d * 100) / 100]);
    for (let i = 0; i < Math.max(L.length, D.length); i += 300) out.push({ t: 'wl', L: L.slice(i, i + 300), D: D.slice(i, i + 300) });
    return out;
  }
}
