// オンライン: net.js・networld.js に足りない「世界まるごと」の連携
//
// ・参加したとき: 自分の画面の車・人・警察・ジム・ドム・落とし物・がれき・壊れた物をいったん全部消し、
//   ホストの時刻・天気・電車・壊れた物の一覧に合わせる（参加前に出したものが残らない）。その後もホストが 2 秒ごとに時刻・天気・電車を配る
// ・壊れた物（街灯・信号・消火栓など）: 壊した人がみんなへ知らせる。ホストは一覧を持ち、あとから来た人・あとで読みこんだ場所にも効く
// ・砲弾・ビーム・バズーカ: 撃った人の画面だけで当たりを決め、ほかの人には見た目だけの弾を飛ばす。当たったら爆発をみんなへ
// ・爆発: 受け取った人は自分の画面の車・人・自分・ジムにだけ効かせる（それぞれの持ち主が自分のものを動かす）
// ・ジム・ドム（警察のもの・自分が乗っているもの）: 持ち主が骨の角度を送り、ほかの人は同じ形を描く（撃つ・斬ると持ち主に知らせる）
// ・車どうしの当たり: 影の車は本物の重さで当たりを解く。影が受けた力は持ち主に送り、持ち主の画面で見えていなかった当たりだけ本物に効かせる
// ・落とし物（お金・弾）: 出た・拾われたをみんなへ
import { older } from './netpack.js';
import * as THREE from 'three';
import { hasField } from './ifield.js';
import { eyeUpd } from './eyes.js';
import { Mech, buildMech, loadMechAsset } from './mech.js';
import { Dom, buildDom, dazzle, loadDomAsset, scatterFx } from './dom.js';
import { DomRide } from './domride.js';
import { Raf, Tentacles, disposeRaf } from './raf.js';
import { buildRaf } from './rafmodel.js';
import { RafDoom } from './rafdoom.js';
import { F91, Echo, setVsbr, disposeF91 } from './f91.js';
import { setMaxLook } from './f91model.js';
import { Ms, MS_KEYS, applyMs, dockFx, disposeMs } from './ms7.js';
import { MS_INFO, loadMsAsset, buildMs } from './msmodel.js';
import { loadF91Asset, buildF91 } from './f91model.js';
import { clamp } from './noise.js';

const V = THREE.Vector3;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const skey = (x, z) => Math.round(x * 4) + ',' + Math.round(z * 4);
const vec3 = (a) => Array.isArray(a) && a.length === 3 && a.every(num);
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const MAX_BROKEN = 6000, _w = new V();

export class NetSync {
  static TYPES = new Set(['wj', 'ws', 'bkl', 'bk', 'sl', 'sv', 'sx', 'bo', 'm', 'mh', 'ci', 'dp', 'dx', 'cx', 'mk', 'mg', 'mn', 'bw', 'bwl', 'bf', 'bb', 'bh', 'bs', 'cp', 'wd', 'wc', 'wl', 'fb', 'mx']);
  constructor(net) {
    this.net = net; this.GM = net.GM;
    this.serial = 0;
    this.broken = new Map(); // 壊れた物のキー → [x, y, z]
    this.mp = new Map();     // ジム・ドムの影（持ち主:番号 → ...）
    this.mute = false;       // 受け取った知らせで壊すときは、また知らせない
    this.wsT = 0; this.mT = 0; this.mFar = 0;
    this.hooked = false;
    this._v = new V(); this._q = new THREE.Quaternion();
  }
  get me() { return this.net.id; }

  // ---------------------------------------------------------------- フック（最初の 1 回）
  hook() {
    if (this.hooked) return;
    this.hooked = true;
    const GM = this.GM, ch = GM.chunks, peds = GM.peds;
    ch.onBreak = (s) => this.breakOut(s);
    ch.isBroken = (s) => this.net.on && this.broken.has(skey(s.c.x, s.c.z));
    // 落とし物
    const drop0 = peds.drop.bind(peds);
    peds.drop = (pos, amount, kind, nk) => {
      drop0(pos, amount, kind);
      const d = peds.drops[peds.drops.length - 1];
      if (!d) return;
      if (nk) { d.nk = nk; d.m.position.set(pos.x, d.m.position.y, pos.z); return; }
      if (!this.net.on) return;
      d.nk = this.me + ':' + (++this.serial);
      const p = d.m.position;
      this.net.out({ t: 'dp', k: d.nk, p: [r2(p.x), r2(p.y), r2(p.z)], a: amount, kd: kind === 'ammo' ? 'ammo' : 'cash' }, true);
    };
  }

  // ---------------------------------------------------------------- 毎フレーム（物理のあと）
  update(dt) {
    const net = this.net, GM = this.GM;
    this.hook();
    if (!net.on) return;
    // 参加者: 天気はホストが決める
    if (net.role === 'guest') GM.weather.nextT = 1e9;
    // ホスト: 時刻・天気・電車を配る
    if (net.role === 'host') {
      this.wsT -= dt;
      if (this.wsT <= 0) { this.wsT = 2; net.broadcast(this.worldState('ws'), true); }
    }
    this.sendImpulses();
    this.flushImpulses();
    // ジム・ドム
    this.mT -= dt; this.mFar -= dt;
    if (this.mT <= 0) { this.mT = 0.1; const far = this.mFar <= 0; if (far) this.mFar = 0.5; this.sendMechs(far); }
    const now = performance.now() / 1000;
    // ジムの乗りこみ: 持ち主から返事がないまま待たせない
    if (this.mPend && now - this.mPend.t > 2.5) { this.mPend = null; this.GM.toast('ジムに乗れなかった（返事がない）。もう一度 F で', 2.5); }
    for (const [k, x] of this.mp) {
      if (now - x.seen > 6) { this.dropMech(x); this.mp.delete(k); continue; } // 消えたときは mx で確実に知らせが来る。回線が少し途切れただけでは消さない
      this.moveMech(x, dt);
    }
  }

  // ---------------------------------------------------------------- 時刻・天気・電車
  worldState(t) {
    const GM = this.GM, W = GM.weather;
    const m = { t, hr: r3(GM.hour), wx: [W.kind, W.target.rain, W.target.fog, W.target.cloud, r3(W.rain), r3(W.fog), r3(W.cloud)] };
    const R = GM.rail;
    if (R) m.tc = r3(R.netClock()); // 電車の時計
    return m;
  }
  applyWorld(m, snap) {
    const GM = this.GM, W = GM.weather;
    if (num(m.hr)) {
      const d = ((GM.hour - m.hr + 36) % 24) - 12;
      if (snap || Math.abs(d) > 0.01) { GM.hour = ((m.hr % 24) + 24) % 24; if (snap || Math.abs(d) > 0.2) GM.envDirty(); }
    }
    const wx = m.wx;
    if (Array.isArray(wx) && wx.length === 7 && typeof wx[0] === 'string' && wx.slice(1).every(num)) {
      if (W.kind !== wx[0]) W.changed = true;
      W.kind = wx[0]; W.target = { rain: wx[1], fog: wx[2], cloud: wx[3] };
      if (snap || Math.abs(W.rain - wx[4]) > 0.12) W.rain = wx[4];
      if (snap || Math.abs(W.fog - wx[5]) > 0.12) W.fog = wx[5];
      if (snap || Math.abs(W.cloud - wx[6]) > 0.12) W.cloud = wx[6];
      if (snap) W.changed = true;
    }
    if (GM.rail && num(m.tc)) GM.rail.syncClock(m.tc, snap);
  }
  // ホスト: 新しく来た人に世界をまるごと送る
  welcome(peer) {
    const net = this.net, GM = this.GM;
    for (const s of GM.chunks.broken) { const k = skey(s.c.x, s.c.z); if (!this.broken.has(k)) this.broken.set(k, [r2(s.c.x), r2(s.c.y), r2(s.c.z)]); }
    net.sendTo(peer, this.worldState('wj'), true);
    const L = [...this.broken.values()];
    for (let i = 0; i < L.length; i += 300) net.sendTo(peer, { t: 'bkl', L: L.slice(i, i + 300) }, true);
    const H = GM.wreck.all().slice(-3000);
    for (let i = 0; i < H.length; i += 300) net.sendTo(peer, { t: 'bwl', L: H.slice(i, i + 300) }, true);
    for (const m of GM.wreck.sink.state()) net.sendTo(peer, m, true);
    for (const m of GM.corpseList()) net.sendTo(peer, m, true); // 残っている体
  }
  // 参加者: 参加前の自分の世界を片づける
  // full: ワールドリセット（チート）。チートで出した車も消す（乗っている物は残す）
  resetWorld(full = false) {
    this.pendCI = [];
    const GM = this.GM, P = GM.P, T = GM.traffic, po = GM.police;
    const keep = (c) => c === P.car || (c.owned && !(full && c.cheat));
    const tryDo = (f) => { try { f(); } catch (e) { console.warn('net reset', e); } };
    tryDo(() => { if (GM.places.job) GM.places.endJob(false, null, true); });
    tryDo(() => {
      po.clear(null);
      for (const c of [...po.cars]) if (!keep(c)) po.removeCar(c);
      po.tankC = null; po.tankT = 0;
      if (po.heli) po.killHeli();
      for (const m of [...po.mechs]) if (m !== P.mech) m.dispose();
      po.mechs = po.mechs.filter((m) => m === P.mech);
      po.zeon = null; po.zeonT = 0; po.zeonDone = false; po.mechMode = false;
      for (const s of po.shells) GM.scene.remove(s.mesh);
      po.shells.length = 0;
    });
    tryDo(() => { for (const c of [...T.cars]) if (!keep(c)) T.remove(c); });
    tryDo(() => { for (const c of [...GM.amb.list]) if (!keep(c)) GM.amb.remove(c); });
    tryDo(() => { for (const b of [...GM.boats]) if (!keep(b)) GM.leisure.removeBoat(b); });
    tryDo(() => { for (const p of [...GM.peds.list]) GM.peds.remove(p); for (const d of [...GM.peds.drops]) GM.peds.killDrop(d); });
    tryDo(() => GM.effects.clearDebris());
    tryDo(() => GM.wreck.reset());
    tryDo(() => GM.clearCorpses());
    tryDo(() => { for (const s of [...GM.chunks.broken]) GM.chunks.restoreStatic(s); });
    tryDo(() => { if (GM.rail) for (const tr of GM.rail.trains) for (const c of tr.cars) c.pas = null; });
    this.broken.clear();
  }

  // ワールドリセット（チート RISETTO）。ひとりなら自分で、オンラインではホストが呼び、参加者は 'wr' を受けて呼ぶ
  worldReset() { this.resetWorld(true); }

  // ---------------------------------------------------------------- 壊れた物
  breakOut(s) {
    if (!this.net.on) return;
    const k = skey(s.c.x, s.c.z);
    if (this.broken.has(k)) return;
    const p = [r2(s.c.x), r2(s.c.y), r2(s.c.z)];
    this.remember(k, p);
    if (!this.mute) this.net.out({ t: 'bk', p }, true);
  }
  remember(k, p) {
    this.broken.set(k, p);
    if (this.broken.size > MAX_BROKEN) this.broken.delete(this.broken.keys().next().value);
  }
  // 建物が壊れた（wreck.js）: 当たった場所と半径だけを送る。形はどの画面でも同じになる
  wreckOut(h) { this.net.out({ t: 'bw', h }, true); }
  wreckIn(h, fx) {
    if (!Array.isArray(h) || (h.length !== 4 && h.length !== 7) || !h.every(num)) return;
    const W = this.GM.wreck, r = clamp(h[3], 0, 16), to = h.length > 4 ? new V(h[4], h[5], h[6]) : null;
    if (to && to.distanceTo(_w.set(h[0], h[1], h[2])) > 400) return;
    if (fx) { W.raze(new V(h[0], h[1], h[2]), r, { remote: true, to }); return; }
    W.preload([h[0], h[1], h[2], r, ...h.slice(4)]);
  }
  // 壊れた形の答え合わせ（wreck.js）。ホストはみんなへ、参加者はホストへ短い数を送る
  wreckCheck() { this.digestOut(this.GM.wreck.digest()); }
  digestOut(L) { const net = this.net; if (net.role === 'guest' && !net.hostId) return; for (let i = 0; i < L.length; i += 80) net.out(net.role === 'host' ? { t: 'bh', L: L.slice(i, i + 80) } : { t: 'bh', to: net.hostId, L: L.slice(i, i + 80) }, true); }
  digestIn(m) {
    if (!Array.isArray(m.L) || m.L.length > 80 || !m.L.every((e) => Array.isArray(e) && e.length === 4 && e.every(Number.isInteger))) return;
    const net = this.net, D = this.GM.wreck.compare(m.L); if (!D.length) return;
    if (net.role === 'host') { this.digestOut(D); return; } // 自分の数を返す → 参加者が自分の形を送ってくる
    const now = performance.now(), Q = this.askT || (this.askT = new Map());
    for (const [cx, cz, id] of D.slice(0, 12)) { const k = cx + ',' + cz + ',' + id; if (now - (Q.get(k) || -1e9) < 5000) continue; Q.set(k, now); net.out({ t: 'bs', to: net.hostId, k: [cx, cz, id], ...this.GM.wreck.maskOf(cx, cz, id) }, true); }
  }
  maskIn(m) {
    if (!Array.isArray(m.k) || m.k.length !== 3 || !m.k.every(Number.isInteger) || !Number.isInteger(m.n) || m.n < 0 || m.n > 60000 || typeof m.d !== 'string' || m.d.length > 12000) return;
    const W = this.GM.wreck; W.maskIn(...m.k, m.n, m.d);
    if (this.net.role === 'host') { const o = W.maskOf(...m.k); if (o.n) this.net.out({ t: 'bs', k: m.k, ...o }, true); } // 合わせた形をみんなへ
  }
  breakIn(p, fx) {
    if (!vec3(p)) return;
    const k = skey(p[0], p[2]);
    if (this.broken.has(k)) return;
    this.remember(k, p);
    const GM = this.GM;
    let found = null;
    GM.chunks.queryStatics(p[0] - 0.6, p[1] - 30, p[2] - 0.6, p[0] + 0.6, p[1] + 30, p[2] + 0.6, (s) => { if (!found && s.breakable && !s.dead && skey(s.c.x, s.c.z) === k) found = s; });
    if (!found) return;
    this.mute = true;
    GM.chunks.breakStatic(found);
    this.mute = false;
    if (fx && found.c.distanceTo(GM.camera.position) < 160) {
      const a = Math.random() * 6.28;
      GM.effects.spawnDebris(found, null, new V(Math.cos(a) * 5, 0, Math.sin(a) * 5), found.c);
    }
  }

  // ---------------------------------------------------------------- 砲弾・爆発
  shellOut(s) {
    s.key = this.me + ':' + (++this.serial);
    if (this.hold) { this.hold.push(s); return; }
    const p = s.pos, v = s.vel;
    this.net.out({ t: 'sl', k: s.key, p: [r2(p.x), r2(p.y), r2(p.z)], v: [r2(v.x), r2(v.y), r2(v.z)], g: s.g || 0, f: (s.beam ? 1 : 0) | (s.rocket ? 2 : 0) | (s.meteor ? 4 : 0) | (s.scale ? 8 : 0) | (s.red ? 16 : 0) | (s.yel ? 32 : 0), snd: s.snd || '', h: this.homeOut(s.home), ...(s.fun ? { fo: [s.fun.o.x, s.fun.o.y, s.fun.o.z, s.fun.d.x, s.fun.d.y, s.fun.d.z].map(r2) } : null) }, true);
  }
  // 追いかけるミサイルの目標（人・人の乗ったモビルスーツ）。受けた側の画面でも同じように曲げる
  homeOut(o) { return !o ? '' : o.netProxy ? o.netProxy.owner : o.id && o.st ? o.id : o === this.GM.P.mech ? this.me : ''; }
  homeIn(h) {
    const GM = this.GM;
    if (typeof h !== 'string' || !h) return null;
    if (h === this.me) return { me: true, get up() { return GM.P.mech ? 8 : 0; }, get pos() { return GM.P.mech ? GM.P.mech.pos : GM.focusPos(); }, decoy: (n) => (GM.P.mech && GM.P.mech.isF91 ? GM.P.mech.decoy(n) : null) };
    const r = this.net.remotes.get(h); return r ? { id: h, get up() { return r.st && r.st.mech ? 8 : 0; }, get pos() { return r.pos; } } : null;
  }
  // 一度にたくさん撃つビーム（ビグ・ザムの周囲の砲など）: fn の中で撃った分を 1 通にまとめて送る
  volley(fn) {
    this.hold = []; try { fn(); } finally {
      const L = this.hold; this.hold = null;
      if (L.length) this.net.out({ t: 'sv', k: L.map((s) => s.key), L: L.map((s) => [s.pos.x, s.pos.y, s.pos.z, s.vel.x, s.vel.y, s.vel.z].map(r1)) }, true);
    }
  }
  volleyIn(m) { if (!Array.isArray(m.L) || !Array.isArray(m.k)) return; m.L.slice(0, 40).forEach((q, i) => { if (Array.isArray(q) && q.length === 6 && q.every(num)) this.shellIn({ k: m.k[i], p: q.slice(0, 3), v: q.slice(3), g: 0, f: 33, snd: i ? '' : 'beam' }); }); }
  shellIn(m) {
    const GM = this.GM;
    if (!vec3(m.p) || !vec3(m.v) || !num(m.g) || typeof m.k !== 'string') return;
    const p = new V(m.p[0], m.p[1], m.p[2]), v = new V(m.v[0], m.v[1], m.v[2]);
    if (p.distanceTo(GM.camera.position) > 3000) return;
    const fo = Array.isArray(m.fo) && m.fo.length === 6 && m.fo.every(num) ? m.fo : null, fd = fo && new V(fo[3], fo[4], fo[5]); // Ξ のミサイル: 持ち主の画面と同じ飛び方をさせる（撃ち落とせるように）
    GM.police.addShell(p, v, { ...(fo && { fun: { o: new V(fo[0], fo[1], fo[2]), d: fd, at: p.clone().addScaledVector(fd, 260) } }), ghost: true, key: m.k, beam: !!(m.f & 1), rocket: !!(m.f & 2), meteor: !!(m.f & 4), red: !!(m.f & 1) && !!(m.f & 16), yel: !!(m.f & 32), scale: m.f & 8 ? 0.3 : 0, g: clamp(m.g, 0, 30), home: this.homeIn(m.h), turn: 7 });
    if (m.snd === 'cannon') GM.audio.cannon(p); else if (m.snd === 'beam') GM.audio.beam(p);
    const d = v.clone().normalize(), fx = GM.effects;
    for (let k = 0; k < 12; k++) fx.glow.emit(p.x, p.y, p.z, d.x * (6 + Math.random() * 8) + (Math.random() - 0.5) * 4, d.y * 6 + (Math.random() - 0.5) * 4, d.z * (6 + Math.random() * 8) + (Math.random() - 0.5) * 4, 0.15, 1.2, 0.3, 6, 3, 1.2, 1);
  }
  // ラフレシアの触手が弾を落とした。ほかの人の弾なら、持ち主の画面でも消してもらう
  swatOut(s, p, by = 0) { if (s.key) this.net.out({ t: 'sx', k: s.key, p: [r2(p.x), r2(p.y), r2(p.z)], ...(by ? { b: 1 } : null) }, true); } // by: 触手ではなく、武器で撃ち落とした
  swatIn(m) {
    const GM = this.GM, po = GM.police;
    if (typeof m.k !== 'string' || !vec3(m.p)) return;
    const i = po.shells.findIndex((s) => s.key === m.k && !s.beam);
    if (i >= 0) { GM.scene.remove(po.shells[i].mesh); po.shells.splice(i, 1); }
    const p = new V(m.p[0], m.p[1], m.p[2]), R = GM.P.mech;
    if (!m.b && R && R.isRaf && !R.dead && p.distanceTo(R.pos) < 80) R.lunge(p); // 相手の画面で落とした分も、自分の触手を動かす
    if (p.distanceTo(GM.focusPos()) < 1500) { GM.effects.explode(p, new V()); GM.audio.explosion(p); }
  }
  // 爆発（main.js の GM.boom から）
  boomOut(p, r, pow, opt = {}) {
    const s = opt.shell, mk = opt.mech;
    const m = { t: 'bo', p: [r2(p.x), r2(p.y), r2(p.z)], r: r2(r), pw: r2(pow || 1), fx: opt.noFx ? 0 : 1 };
    // 直撃した乗り物（ほかの人の物の影）: 速い飛行機は持ち主の画面ではもう先にいるので、誰に当たったかと距離も知らせる
    const hc = opt.car, id = hc && (hc.netProxy ? [hc.netProxy.owner, hc.netProxy.n] : hc.netOwner ? [hc.netOwner.id, 0] : null);
    if (id) { m.hc = id; m.hd = r2(hc.air ? this.GM.hullDist(hc.body, p) : hc.body.pos.distanceTo(p)); }
    if (opt.burn) m.bn = r2(opt.burn);
    if (s) {
      m.sk = s.key || ''; m.dm = Math.round(s.dmg || 700);
      if (s.hand) m.pk = r2(s.hand); // 人が撃つロケット: 市民へのダメージの倍率
      if (s.burn) m.bn = r2(s.burn); // ロケットの直撃（持ち主の画面で車が爆発する）
      if (s.beam) m.bm = 1; // ビーム（I フィールドで防げる）
      m.fm = s.from && s.from.isMech ? (s.from.pilot ? 2 : 1) : 0;
      if (mk && mk.netProxy) m.hm = [mk.netProxy.owner, mk.netProxy.n];
      if (s.beam && mk && hasField(mk) && s.inF && s.inF.includes(mk)) m.bi = 1; // I フィールドの内側から当てた
    }
    this.net.out(m, true);
  }
  // 車の爆発・ヘリの墜落（GM.blast だけのもの）
  blastOut(p, r, kind) { this.net.out({ t: 'bo', p: [r2(p.x), r2(p.y), r2(p.z)], r: r2(r), pw: 1, fx: kind === 'car' ? 0 : 1 }, true); }
  boomIn(m) {
    const GM = this.GM, po = GM.police;
    if (!vec3(m.p) || !num(m.r)) return;
    if (typeof m.sk === 'string' && m.sk) po.dropGhost(m.sk);
    const p = new V(m.p[0], m.p[1], m.p[2]);
    if (p.distanceTo(GM.focusPos()) > 1500) return;
    const r = clamp(m.r, 0, 20), pw = clamp(num(m.pw) ? m.pw : 1, 0, 4);
    let hitCar = null;
    if (Array.isArray(m.hc) && m.hc[0] === this.me) { hitCar = (m.hc[1] === 0 ? GM.P.car : GM.allCars().find((q) => q.nid === m.hc[1])) || null; if (hitCar && hitCar.netProxy) hitCar = null; }
    this.mute = true;
    try { GM.boom(p, r, false, pw, { remote: true, hitCar, hd: clamp(Number(m.hd) || 0, 0, 20), noFx: m.fx === 0, pk: num(m.pk) ? clamp(m.pk, 0, 1) : 1, burn: clamp(Number(m.bn) || 0, 0, 4) }); } finally { this.mute = false; }
    // ジム・ドム（自分の画面のもの）
    const dm = clamp(Number(m.dm) || 0, 0, 3000);
    if (!dm) return;
    let direct = null;
    if (Array.isArray(m.hm) && m.hm[0] === this.me) direct = po.mechs.find((q) => q.nid === m.hm[1]);
    if (direct && !(m.bm && hasField(direct) && m.bi !== 1)) direct.hurt(dm, false, p);
    for (const q of po.mechs) {
      if (q === direct || (m.bm && hasField(q)) || !q.near(p, 2)) continue;
      if (m.fm === 1 && !q.pilot) continue; // 警察のジムの弾は警察のジムに当たらない
      q.hurt(dm, false, p);
    }
  }

  // ---------------------------------------------------------------- 車どうしの当たり
  // 影が受けた力を持ち主へ（物理のあと 1 フレームに 1 回）
  sendImpulses() {
    const net = this.net;
    const send = (b, to, n) => {
      if (!b || !b.netRec || b.netW <= 0) return;
      const J = b.netJ, t = this.GM.world.time;
      // 1 回の衝突につき 1 回だけ送る（影は毎フレーム持ち主の速さに戻るので、めり込んでいる間ずっと力が出つづける）
      if (J.lengthSq() > 40 * 40 && !(t - (b.netSentT ?? -9) < 0.6)) {
        b.netSentT = t;
        const w = b.netW, p = b.netP;
        net.out({ t: 'ci', to, from: this.me, n, j: [r1(J.x), r1(J.y), r1(J.z)], p: [r2(p.x / w), r2(p.y / w), r2(p.z / w)] }, true);
      }
      J.set(0, 0, 0); b.netP.set(0, 0, 0); b.netW = 0;
    };
    for (const x of net.world.pc.values()) if (x.car) send(x.car.body, x.owner, x.n);
    for (const r of net.remotes.values()) if (r.car) send(r.car.body, r.id, 0);
  }
  // 相手の画面で受けた力は少し待ってから効かせる。相手の画面の影は先読みで描くので、自分の画面で当たるより先に知らせが
  // 届くことがある。待つ間に自分の画面でも同じ相手に当たれば（もう跳ね返っている）捨てる（二重に飛ばされていた）
  impulseIn(m) {
    const GM = this.GM, P = GM.P;
    if (!vec3(m.j) || !vec3(m.p)) return;
    const c = m.n === 0 ? P.car : GM.allCars().find((q) => q.nid === m.n);
    if (!c || c.netProxy) return;
    const b = c.body, t = GM.world.time;
    if (b.netHitBy === m.from && t - b.netHitT < 0.6) return; // 自分の画面でも当たっていた
    if (b.netInBy === m.from && t - b.netInT < 0.6) return;   // 同じ相手からの続き
    const L = this.pendCI || (this.pendCI = []);
    if (L.some((q) => q.b === b && q.from === m.from)) return;
    L.push({ c, b, from: m.from, j: m.j.slice(0, 3), p: m.p.slice(0, 3), t });
  }
  flushImpulses() {
    const L = this.pendCI;
    if (!L || !L.length) return;
    const t = this.GM.world.time;
    for (let i = L.length - 1; i >= 0; i--) {
      const q = L[i], b = q.b;
      if (b.netHitBy === q.from && b.netHitT >= q.t - 0.6) { L.splice(i, 1); continue; } // 待つ間に自分でも当たった
      if (t - q.t < 0.25) continue;
      L.splice(i, 1);
      b.netInBy = q.from; b.netInT = t;
      this.applyImpulseIn(q.c, q);
    }
  }
  applyImpulseIn(c, m) {
    const GM = this.GM, b = c.body;
    if (!GM.world.bodies.includes(b)) return; // 待つ間に消えた車
    const J = this._v.set(m.j[0], m.j[1], m.j[2]);
    const max = b.mass * 14; if (J.length() > max) J.setLength(max);
    const rx = m.p[0] - b.pos.x, ry = m.p[1] - b.pos.y, rz = m.p[2] - b.pos.z;
    if (rx * rx + ry * ry + rz * rz > 225) return;
    if (b.sleeping) b.wake();
    b.applyImpulse(J.x, J.y, J.z, rx, ry, rz);
    b.netImp = Math.max(b.netImp || 0, J.length()); (b.netImpP || (b.netImpP = new V())).set(m.p[0], m.p[1], m.p[2]);
    if (c.ai && c.ai.state === 'parked' && J.length() > b.mass * 1.5) GM.traffic.hit(c, J.length() / b.mass);
  }

  // ---------------------------------------------------------------- ジム・ドム
  // その人が乗っている F91 の残像（最大稼働中だけ）
  decoyOf(id, n) { for (const x of this.mp.values()) if (x.owner === id && x.kind === 3 && x.obj.ready && x.obj.pilot) return x.obj.decoy(n); return null; }
  mechList() { const L = []; for (const x of this.mp.values()) if (x.obj.ready) L.push(x.obj); return L; }
  sendMechs(far) {
    const GM = this.GM, net = this.net, L = net.world.remotes();
    if (!L.length) return;
    const out = [], live = new Set(), sent = this.sentM || (this.sentM = new Set());
    for (const m of GM.police.mechs) if (m.nid !== undefined && !m.gone) live.add(m.nid);
    { const gone = []; for (const n of sent) if (!live.has(n)) { gone.push(n); sent.delete(n); } if (gone.length) net.out({ t: 'mx', id: this.me, L: gone }, true); }
    const q = this.mq = ((this.mq || 0) + 1) & 65535, T = Math.round(performance.now());
    for (const m of GM.police.mechs) {
      if (!m.ready || !m.m || m.gone) continue;
      const nr = net.world.nearR(m.pos.x, m.pos.z, 3500, L);
      if (!nr || (nr.d > 1500 && !far)) continue;
      const M = m.m, list = M.list || (M.list = Object.values(M.bones));
      const mv = m._mv || (m._mv = new Set());
      const b = [], hv = [];
      list.forEach((g, i) => {
        if (M.clip) { if (!g.visible) hv.push(i); return; } // 元のアニメーションを持つ機体は、動きの名前と時刻だけを送る（net()）
        const rs = g.userData.rest, r = g.rotation;
        if (!mv.has(i) && (Math.abs(r.x - rs.x) > 0.003 || Math.abs(r.y - rs.y) > 0.003 || Math.abs(r.z - rs.z) > 0.003)) mv.add(i);
        if (mv.has(i)) b.push(i, r3(r.x), r3(r.y), r3(r.z));
        if (!g.visible) hv.push(i);
      });
      const q = M.root.quaternion;
      const e = { n: net.world.nid(m), k: m.isMs ? 10 + MS_KEYS.indexOf(m.msk) : m.isF91 ? 3 : m.isRaf ? 2 : m.isDom || m.isDomP ? 1 : 0, rd: m.isDomP ? 1 : undefined, p: [r2(m.pos.x), r2(m.pos.y), r2(m.pos.z)], dy: r2(M.root.position.y - m.pos.y), q: [r3(q.x), r3(q.y), r3(q.z), r3(q.w)], b, hv, d: m.dead ? 1 : 0, pl: m.pilot ? 1 : 0, cp: m.cpu ? 1 : 0 };
      if (m.isRaf) { // 照準の先と触手の先 20 本（機体からの差、0.1m 単位）
        e.x = [Math.round(m.aim.x - m.pos.x), Math.round(m.aim.y - m.pos.y), Math.round(m.aim.z - m.pos.z)];
        for (const T of m.T.L) e.x.push(Math.round((T.tip.x - m.pos.x) * 10), Math.round((T.tip.y - m.pos.y) * 10), Math.round((T.tip.z - m.pos.z) * 10));
      } else if (m.isDom || m.isDomP) {
        const ec = M.eyeMat.color, bc = M.bladeMat.color;
        e.x = [r2(ec.r), r2(ec.g), r2(ec.b), r2(bc.r), r2(bc.g), r2(bc.b), r2(M.haloMat.opacity), r3(M.bones.eye.position.x), M.hold.visible ? 1 : 0]; if (M.hold.visible) for (const k of ['x', 'y', 'z', 'w']) e.x.push(r3(M.hold.quaternion[k])); // 刃の向き
      } else e.x = m.isMs ? m.net() : m.isF91 ? [m.maxOn ? 1 : 0, r2(m.vsK)] : [r2(M.mat.emissiveIntensity)];
      sent.add(e.n); out.push(e);
    }
    // 1 通は小さく（大きいと回線で分けられ、1 つ欠けると全部の機体が止まって見える）
    let L1 = [], len = 0; const send = () => { if (L1.length) net.out({ t: 'm', id: this.me, q, T, L: L1 }, false); L1 = []; len = 0; };
    for (const e of out) { const n = JSON.stringify(e).length; if (len + n > 1050) send(); L1.push(e); len += n; }
    send();
  }
  mechIn(m) {
    const own = m.id;
    if (!this.net.remotes.has(own) || !Array.isArray(m.L)) return;
    const now = performance.now() / 1000;
    const sq = num(m.q) ? m.q & 65535 : undefined, lt = this.net.world.late.of(own, m.T);
    for (const e of m.L) {
      if (!e || typeof e !== 'object' || !num(e.n) || !vec3(e.p) || !Array.isArray(e.q) || e.q.length !== 4 || !e.q.every(num) || !Array.isArray(e.b)) continue;
      const key = own + ':' + e.n, kind = e.k === 1 || e.k === 2 || e.k === 3 || MS_KEYS[e.k - 10] ? e.k : 0;
      if (this.mtomb && this.mtomb.has(key) && now - this.mtomb.get(key) < 4) continue; // 乗りこんだジム（遅れて届いた古い位置で影を作らない）
      let x = this.mp.get(key);
      if (x && x.kind !== kind) { this.dropMech(x); this.mp.delete(key); x = null; }
      if (!x) { x = this.makeMech(key, own, e.n, kind, e); this.mp.set(key, x); }
      if (sq !== undefined) { if (older(sq, x.sq)) continue; x.sq = sq; } // 追いこされて遅れて届いた古い姿勢
      // 速さ（位置の差と、送った時刻の差から。先読みに使う）
      const dtA = num(m.T) && num(x.T) ? (m.T - x.T) / 1000 : now - x.seen; x.T = m.T;
      if (dtA > 0.02 && dtA < 1) { const k = 0.5; x.vel.x += ((e.p[0] - x.tgt.x) / dtA - x.vel.x) * k; x.vel.y += ((e.p[1] - x.tgt.y) / dtA - x.vel.y) * k; x.vel.z += ((e.p[2] - x.tgt.z) / dtA - x.vel.z) * k; }
      x.tgt.set(e.p[0], e.p[1], e.p[2]); x.dy = num(e.dy) ? e.dy : 0;
      x.tq.set(e.q[0], e.q[1], e.q[2], e.q[3]).normalize();
      for (let i = 0; i + 3 < e.b.length; i += 4) if ([e.b[i], e.b[i + 1], e.b[i + 2], e.b[i + 3]].every(num)) x.bt.set(e.b[i] | 0, [e.b[i + 1], e.b[i + 2], e.b[i + 3]]);
      x.hv = Array.isArray(e.hv) ? new Set(e.hv.filter(num)) : new Set();
      x.ex = Array.isArray(e.x) && e.x.every(num) ? e.x : null;
      x.obj.dead = e.d === 1; x.obj.pilot = e.pl === 1; x.eyeOn = e.pl === 1 ? e.cp ? -1 : 1 : e.cp ? -1 : 0;
      x.seen = now; x.age = lt;
      if (x.pos.distanceToSquared(x.tgt) > 60 * 60) x.pos.copy(x.tgt);
    }
  }
  makeMech(key, owner, n, kind, e) {
    const GM = this.GM, sync = this;
    const x = { key, owner, n, kind, m: null, gone: false, pos: new V(e.p[0], e.p[1], e.p[2]), tgt: new V(e.p[0], e.p[1], e.p[2]), vel: new V(), dy: 0, tq: new THREE.Quaternion(), bt: new Map(), hv: new Set(), ex: null, seen: performance.now() / 1000, age: 0 };
    // 当たり判定だけの体（Mech / Dom の rayHit・near をそのまま使う）
    const msk = MS_KEYS[kind - 10];
    const obj = Object.create(msk ? Ms.prototype : kind === 3 ? F91.prototype : kind === 2 ? Raf.prototype : kind ? Dom.prototype : Mech.prototype);
    if (kind === 1 && e.rd === 1) obj.isDomP = true; // 人が乗るドム（敵の三連星と見分ける）
    Object.assign(obj, { GM, pos: x.pos, yaw: 0, ready: false, dead: false, gone: false, pilot: false, netProxy: x, isMech: kind !== 1, isDom: kind === 1, isRaf: kind === 2, isF91: kind === 3, isMs: !!msk, msk, name: msk ? MS_INFO[msk].name : ['ジム', 'ドム', 'ラフレシア', 'F91'][kind] });
    obj.hurt = (dmg, byPlayer, at) => {
      if (obj.dead || !byPlayer) return;
      sync.net.out({ t: 'mh', to: owner, from: sync.me, n, dmg: Math.round(clamp(dmg, 0, 16000)), one: dmg >= 99999 ? 1 : 0 }, true); // one: パンチ一撃
      if (at) for (let k = 0; k < 8; k++) GM.effects.glow.emit(at.x, at.y, at.z, (Math.random() - 0.5) * 10, Math.random() * 6, (Math.random() - 0.5) * 10, 0.3, 0.12, 0.04, 6, 3.6, 1.4, 1, 1, -4);
    };
    x.obj = obj;
    if (kind === 2) { x.m = buildRaf(); x.m.list = Object.values(x.m.bones); GM.scene.add(x.m.root); x.R = new Tentacles(GM.scene, x.m); obj.ready = true; return x; }
    // 形のデータが読めなかったら、少し待ってやり直す（名前だけ見えて機体が出ないのを防ぐ）
    const load = (left) => (msk ? loadMsAsset(msk) : kind === 3 ? loadF91Asset() : kind ? loadDomAsset() : loadMechAsset()).then((a) => {
      if (x.gone) return;
      x.m = msk ? buildMs(a) : kind === 3 ? buildF91(a) : kind ? buildDom(a) : buildMech(a);
      if (kind === 3) obj.echo = new Echo(GM.scene, x.m);
      x.m.list = Object.values(x.m.bones);
      GM.scene.add(x.m.root);
      obj.ready = true;
    }).catch(() => { if (left > 0 && !x.gone) setTimeout(() => load(left - 1), 2500); });
    load(4);
    return x;
  }
  moveMech(x, dt) {
    const k = 1 - Math.exp(-12 * dt);
    x.age += dt;
    const ex = Math.min(x.age, 0.25);
    const tx = x.tgt.x + x.vel.x * ex, ty = x.tgt.y + x.vel.y * ex, tz = x.tgt.z + x.vel.z * ex;
    x.pos.x += (tx - x.pos.x) * k; x.pos.y += (ty - x.pos.y) * k; x.pos.z += (tz - x.pos.z) * k;
    const M = x.m;
    if (!M) return;
    M.root.position.set(x.pos.x, x.pos.y + x.dy, x.pos.z); eyeUpd(M, x.obj.dead ? 0 : x.eyeOn || 0, dt);
    M.root.quaternion.slerp(x.tq, k);
    if (!M.clip) for (const [i, r] of x.bt) {
      const g = M.list[i]; if (!g) continue;
      g.rotation.x += wrapA(r[0] - g.rotation.x) * k; g.rotation.y += wrapA(r[1] - g.rotation.y) * k; g.rotation.z += wrapA(r[2] - g.rotation.z) * k;
    }
    M.list.forEach((g, i) => { g.visible = !x.hv.has(i); });
    const e = x.ex;
    if (x.R) {
      M.root.updateMatrixWorld(true); x.R.roots();
      if (e && e.length === 63) {
        const kt = 1 - Math.exp(-16 * dt);
        x.R.L.forEach((T, i) => {
          this._v.set(x.pos.x + e[3 + i * 3] / 10, x.pos.y + e[4 + i * 3] / 10, x.pos.z + e[5 + i * 3] / 10);
          if (this._v.distanceToSquared(x.pos) < 200 * 200) T.tip.lerp(this._v, kt);
          this._v.set(x.pos.x + e[0], x.pos.y + e[1], x.pos.z + e[2]).sub(T.tip); if (this._v.lengthSq() > 1) T.dir.lerp(this._v.normalize(), kt).normalize();
        });
      }
      if (x.obj.dead) { if (!x.doom) x.doom = new RafDoom(this.GM, M, x.R); x.doom.flail(dt, false); x.doom.update(dt); } // 最期の爆発
      x.R.draw(x.pos, dt);
      return;
    }
    if (x.obj.isMs) {
      applyMs(M, x.obj.msk, e && e.length >= 2 ? e : [0, 0], x.pos, dt); if (M.dock) dockFx(this.GM, M);
      if (x.obj.msk === 'nu' && e && e.length >= 2) { // ファンネルが新しく壊れた: 撃った人・見ている人の画面でも爆発させる（遅れて届いた古い知らせでは二度爆発しない）
        const b = (e[1] | 0) >> 1, nb = b & ~(x.fnB ?? b); x.fnB = b ? (x.fnB || 0) | b : 0;
        if (nb && M.fn) M.fn.forEach((f, i) => { if (nb >> i & 1) { this.GM.effects.explode(f.position, this._v.set(0, 0, 0)); this.GM.audio.explosion(f.position); } });
      }
      return;
    }
    if (x.kind === 3) { if (e && e.length >= 2) { x.vk = (x.vk || 0) + (clamp(e[1], 0, 1) - (x.vk || 0)) * k; setVsbr(M, x.vk); x.fk = (x.fk || 0) + ((e[0] === 1 ? 1 : 0) - (x.fk || 0)) * (1 - Math.exp(-8 * dt)); setMaxLook(M, x.fk); } x.obj.echo.update(dt, !!(e && e[0] === 1) && !x.obj.dead, x.pos); return; }
    if (e) {
      if (x.kind && e.length >= 9) {
        M.eyeMat.color.setRGB(e[0], e[1], e[2]); M.bladeMat.color.setRGB(e[3], e[4], e[5]); M.haloMat.opacity = e[6];
        M.bones.eye.position.x = e[7]; M.hold.visible = e[8] === 1; if (e.length >= 13) { const q = this._hq ||= new THREE.Quaternion(); q.set(e[9], e[10], e[11], e[12]); if (q.lengthSq() > 0.5) M.hold.quaternion.slerp(q.normalize(), k); }
      } else if (!x.kind && e.length >= 1) M.mat.emissiveIntensity = e[0];
    }
  }
  // ---------------------------------------------------------------- ほかの人のジムに乗りこむ
  // 乗りたい人 → 持ち主へ mk。持ち主はジムを消して mg（位置・向き・耐久）を返し、乗りたい人の画面に本物のジムを作って乗る
  takeMech(x) {
    const now = performance.now() / 1000;
    if (this.mPend && now - this.mPend.t < 2.5) return false;
    this.mPend = { key: x.key, t: now };
    this.net.out({ t: 'mk', to: x.owner, from: this.me, n: x.n }, true);
    return true;
  }
  mechGive(m) {
    const GM = this.GM, net = this.net;
    if (!num(m.n) || typeof m.from !== 'string' || !net.remotes.has(m.from)) return;
    const q = GM.police.mechs.find((k) => k.nid === m.n);
    // 渡せないときも返事をする（返さないと相手は「乗りこんでいます…」のまま待ち続ける）
    const no = !q || q.gone || !q.ready ? 'ジムが見つからなかった' : q.dead || q.state === 'fall' ? 'ジムがこわれている' : q.pilot || q === GM.P.mech ? 'もうだれかが乗っている' : q.state === 'drop' ? 'ジムが降りてくる途中' : '';
    if (no) { net.out({ t: 'mn', to: m.from, from: this.me, n: m.n, r: no }, true); return; }
    net.out({ t: 'mg', to: m.from, from: this.me, n: m.n, p: [r2(q.pos.x), r2(q.pos.y), r2(q.pos.z)], yaw: r3(q.yaw), hp: Math.round(q.hp), fb: q.fnB || 0, sh: GM.shieldHurt(q) ? r3(q.guardE) : undefined, e: q.empty ? 1 : 0, k: q.isMs ? 10 + MS_KEYS.indexOf(q.msk) : q.isF91 ? 3 : q.isRaf ? 2 : q.isDomP ? 1 : 0 }, true);
    q.gone = true; // police.update が片づける
    if (q.m) q.m.root.visible = false;
  }
  mechTake(m) {
    const GM = this.GM, P = GM.P;
    if (!num(m.n) || !vec3(m.p) || typeof m.from !== 'string') return;
    const key = m.from + ':' + m.n;
    (this.mtomb || (this.mtomb = new Map())).set(key, performance.now() / 1000);
    const x = this.mp.get(key); if (x) { this.dropMech(x); this.mp.delete(key); }
    this.mPend = null;
    const raf = m.k === 2, q = MS_KEYS[m.k - 10] ? new Ms(GM, MS_KEYS[m.k - 10], m.p[0], m.p[2], m.p[1]) : m.k === 3 ? new F91(GM, m.p[0], m.p[2], m.p[1]) : raf ? new Raf(GM, m.p[0], m.p[2], m.p[1]) : m.k === 1 ? new DomRide(GM, m.p[0], m.p[2], m.p[1]) : new Mech(GM, m.p[0], m.p[2]);
    q.pos.y = m.p[1]; q.yaw = num(m.yaw) ? m.yaw : 0; q.hp = clamp(Number(m.hp) || 4200, 1, raf ? 12000 : m.k === 3 || m.k === 1 || q.isMs ? q.maxHp : 4200);
    if (q.msk === 'nu' && num(m.fb)) q.fnB = m.fb & 63; // 壊れたファンネルは、乗る人が変わっても戻らない
    if (q.isMs && q.msk !== 'nu' && q.S.guard && num(m.sh)) { q.guardE = clamp(m.sh, 0, 1); q.shB = q.guardE <= 0; }
    q.state = 'walk'; q.empty = true; q.leave = false; q.noSell = true; // もとはほかの人の機体なので売れない
    GM.police.mechs.push(q);
    // 形を読みこんだら乗る（近くにいて、ほかの物に乗っていなければ）
    let tries = 0;
    const go = () => {
      if (q.gone || q.dead) return;
      if (!q.ready) { if (tries++ < 100) setTimeout(go, 100); return; }
      if (!P.car && !P.mech && !P.dead && Math.hypot(q.pos.x - P.pos.x, q.pos.z - P.pos.z) < 30 && GM.enterMech) GM.enterMech(q);
    };
    go();
  }
  dropMech(x) {
    x.gone = true; x.obj.ready = false;
    const M = x.m; if (!M) return;
    if (x.doom) { x.doom.dispose(); x.doom = null; }
    if (x.R) { x.R.dispose(); x.R = null; disposeRaf(this.GM.scene, M); x.m = null; return; }
    if (x.obj.isMs) { disposeMs(this.GM.scene, M); x.m = null; return; }
    if (x.kind === 3) { if (x.obj.echo) { x.obj.echo.dispose(); x.obj.echo = null; } disposeF91(this.GM.scene, M); x.m = null; return; }
    this.GM.scene.remove(M.root);
    M.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const k of ['mat', 'eyeMat', 'bladeMat', 'haloMat', 'hiltMat']) if (M[k]) M[k].dispose();
    x.m = null;
  }
  // ほかの人の ν のファンネルに当てた（壊すのは持ち主）
  flash(p, yaw) { this.net.out({ t: 'fb', from: this.me, p: [r2(p.x), r2(p.y), r2(p.z)], y: r3(yaw) }, true); }
  finHurt(x, i, dmg) { this.net.out({ t: 'mh', to: x.owner, from: this.me, n: x.n, dmg: Math.round(clamp(dmg, 0, 8000)), f: i + 1 }, true); }
  mechHurtIn(m) {
    const q = this.GM.police.mechs.find((o) => o.nid === m.n);
    if (m.f) { if (q && q.finHurt && num(m.f)) q.finHurt((m.f | 0) - 1, clamp(Number(m.dmg) || 0, 0, 8000)); return; }
    if (q && !q.dead) q.hurt(m.one === 1 && this.net.cfg.cheats !== false ? 99999 : clamp(Number(m.dmg) || 0, 0, 16000), false, new V(q.pos.x, q.pos.y + 9, q.pos.z));
  }

  // ---------------------------------------------------------------- 落とし物
  dropTaken(d) { if (d.nk && this.net.on) this.net.out({ t: 'dx', k: d.nk }, true); }
  dropIn(m) {
    const GM = this.GM;
    if (typeof m.k !== 'string' || !vec3(m.p) || !num(m.a)) return;
    const fp = GM.focusPos();
    if ((m.p[0] - fp.x) ** 2 + (m.p[2] - fp.z) ** 2 > 240 * 240) return;
    GM.peds.drop(new V(m.p[0], m.p[1], m.p[2]), clamp(m.a, 0, 100000), m.kd === 'ammo' ? 'ammo' : 'cash', m.k);
  }
  dropGoneIn(m) { const P = this.GM.peds, d = P.drops.find((q) => q.nk === m.k); if (d) P.killDrop(d); }

  // ---------------------------------------------------------------- 受け取り
  onMsg(m) {
    const net = this.net;
    switch (m.t) {
      case 'wj': if (net.role === 'guest') { this.resetWorld(); this.applyWorld(m, true); this.GM.toast('オンライン: ホストの世界に合わせた', 2.5); } break;
      case 'ws': if (net.role === 'guest') this.applyWorld(m, false); break;
      case 'bkl': if (Array.isArray(m.L)) for (const p of m.L) this.breakIn(p, false); break;
      case 'bwl': if (Array.isArray(m.L)) for (const h of m.L.slice(0, 300)) this.wreckIn(h, false); break;
      case 'bw': this.wreckIn(m.h, true); break;
      case 'wd': case 'wc': this.GM.wreck.sink.onMsg(m); break;
      case 'wl': if (net.role === 'guest') this.GM.wreck.sink.onMsg(m); break;
      case 'bf': if (Array.isArray(m.k) && m.k.length === 3 && m.k.every(num) && num(m.n) && vec3(m.c) && vec3(m.p) && vec3(m.v) && vec3(m.w) && Array.isArray(m.q) && m.q.length === 4 && m.q.every(num)) this.GM.wreck.poseIn(m); break;
      case 'bb': if (Array.isArray(m.k) && m.k.length === 3 && m.k.every(num) && num(m.n) && vec3(m.c) && num(m.m) && m.m <= 5 && num(m.s) && Array.isArray(m.h) && m.h.length <= 8 && m.h.every((h) => Array.isArray(h) && (h.length === 4 || h.length === 7) && h.every(num) && h[3] <= 20)) this.GM.wreck.breakIn(m); break;
      case 'fb': if (vec3(m.p) && num(m.y)) { const p = new THREE.Vector3(...m.p); scatterFx(this.GM, p, m.y); dazzle(this.GM, p, m.y); } break; // 友達のドムの目くらまし
      case 'bh': this.digestIn(m); break;
      case 'bs': this.maskIn(m); break;
      case 'cp': this.GM.corpseIn(m); break;
      case 'bk': this.breakIn(m.p, true); break;
      case 'sl': this.shellIn(m); break;
      case 'sv': this.volleyIn(m); break;
      case 'bo': this.boomIn(m); break;
      case 'sx': this.swatIn(m); break;
      case 'm': this.mechIn(m); break;
      case 'mh': this.mechHurtIn(m); break;
      case 'ci': this.impulseIn(m); break;
      case 'dp': this.dropIn(m); break;
      case 'dx': this.dropGoneIn(m); break;
      case 'mk': this.mechGive(m); break;
      case 'mx': if (Array.isArray(m.L)) for (const n of m.L.slice(0, 50)) if (num(n)) { const key = m.id + ':' + n, x = this.mp.get(key); (this.mtomb || (this.mtomb = new Map())).set(key, performance.now() / 1000); if (x) { this.dropMech(x); this.mp.delete(key); } } break;
      case 'mg': this.mechTake(m); break;
      case 'mn': // 持ち主に断られた
        if (this.mPend && typeof m.from === 'string' && this.mPend.key === m.from + ':' + m.n) { this.mPend = null; this.GM.toast(typeof m.r === 'string' ? m.r.slice(0, 30) : 'ジムに乗れなかった', 2.5); }
        break;
      case 'cx': // ほかの人のチートのおもちゃ・出来事（toys.js）
        if (typeof m.c === 'string' && [m.x, m.z, m.yaw, m.s].every(num) && this.GM.toys) {
          const fp = this.GM.focusPos();
          if (m.c === 'clear' || (m.x - fp.x) ** 2 + (m.z - fp.z) ** 2 < 2500 * 2500) this.GM.toys.run(m.c, { x: m.x, z: m.z, yaw: m.yaw, s: m.s }, true);
        }
        break;
    }
  }
  dropOwner(id) { for (const [k, x] of this.mp) if (x.owner === id) { this.dropMech(x); this.mp.delete(k); } }
  clear() {
    for (const x of this.mp.values()) this.dropMech(x);
    this.mp.clear(); this.broken.clear();
    const W = this.GM.weather; if (W.nextT > 1e8) W.nextT = 120 + Math.random() * 200; // 抜けたら天気はまた自分の画面で変わる
    for (const s of [...this.GM.police.shells]) if (s.ghost) this.GM.police.dropGhost(s.key);
  }
}
