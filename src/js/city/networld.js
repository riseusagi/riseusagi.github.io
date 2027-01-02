// オンライン: 街の車・人・警察を、みんなの画面で同じにする（net.js の上に乗る）
//
// サーバーの形（2026-12-17）: ホストがサーバー。ホストは自分とみんなのまわり（半径 数百 m）を読みこみ（chunks.update の centers）、
// そこに車・人を出して本物として動かす（traffic.update・peds.update の centers）。参加者は自分では車・人を出さず（srvGuest）、
// ホストから 1 秒に 8 回届く位置と姿勢を「影」として描く（車の影は本物の重さで当たりを解くので、ぶつかれば正しく跳ね返る。受けた力はホストへ: netsync.js）。
// 参加者が乗りこんだ車はその人に渡し（tk）、乗り捨てて離れたらホストへ返す（handoff）。
// 影を撃つ・殴る・奪うと持ち主に知らせ、持ち主が本物に反映する。警察（パトカー・警官・ヘリ）は追われている人の画面のものを影として見せる。
// 同じ場所に両方の車が重なったら、ID の大きい側が自分の車を消す。ほかの人の目の前には新しい車・人を出さない（net.js の nearRemote）。
import { pack, unpack, older, Late } from './netpack.js';
import { HAIR_NAMES, GLASS_NAMES } from './wear.js';
import { COSTUMES, EFFECTS } from './costumes.js';
import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { CARS } from './cars.js';
import { RIDES, makeRide } from './aircraft.js';
import { BOATS, Boat } from './boat.js';
import { tankPose } from './net.js';
import { makePerson, stepAnim } from './human.js';
import { nearestRoute } from './actors.js';
import { blinkOf } from './blinker.js';
import { clamp } from './noise.js';
import { applyMods, cleanMods, modsKey, packMods } from './tuning.js';

const V = THREE.Vector3;
// R_CAR・R_PED: 送る範囲（いちど送った物は +40m / +25m まで送り続ける＝境目で出たり消えたりしない）。
// 遠い物（150m より先）は 2 回に 1 回だけ送る。KEEP: 届かなくなってから影を消すまで（知らせが少し欠けても消えない）
const TICK = 1 / 8, R_CAR = 380, R_PED = 175, KEEP = 2.6;
const ROLE = { civ: 0, cop: 1, gang: 2 }, ROLES = ['civ', 'cop', 'gang', 'other'];
const GIVE_ST = new Set(['walk', 'idle', 'wait', 'cross', 'flee', 'cower']);
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, r4 = (v) => Math.round(v * 1e4) / 1e4;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

const LOOK_KEYS = { s: 'n', w: 'n', fem: 'b', skin: 'n', hairC: 'n', shirt: 'n', pants: 'n', shoes: 'n', hair: 'n', sleeve: 'n', capC: 'n', jacket: 'b', cop: 'b', glass: 'n', hat: 'n', hatC: 'n', jk: 'n', jkC: 'n', pack: 'n', packC: 'n', cos: 'n', fx: 'n' };
export function safeLook(l) {
  const o = { s: 1, w: 1, fem: false, skin: 0xc89070, hairC: 0x222222, shirt: 0x3355aa, pants: 0x222233, shoes: 0x111111, hair: 0, sleeve: 1, capC: 0x222222, jacket: false };
  if (l && typeof l === 'object') for (const [k, t] of Object.entries(LOOK_KEYS)) { const v = l[k]; if (t === 'n' && num(v)) o[k] = v; if (t === 'b' && typeof v === 'boolean') o[k] = v; }
  o.s = clamp(o.s, 0.8, 1.2); o.w = clamp(o.w, 0.8, 1.25); o.hair = clamp(Math.round(o.hair), 0, HAIR_NAMES.length - 1);
  o.cos = clamp(Math.round(o.cos || 0), 0, COSTUMES.length - 1); o.fx = clamp(Math.round(o.fx || 0), 0, EFFECTS.length - 1); // コスチューム・エフェクト
  o.glass = clamp(Math.round(o.glass || 0), 0, GLASS_NAMES.length - 1); o.hat = clamp(Math.round(o.hat || 0), 0, 3); o.jk = o.jk ? 1 : 0; o.pack = o.pack ? 1 : 0;
  return o;
}

// パトカー（1）・救急車（2）の見た目を付ける。塗り替えてあれば、その色にする
export const svcKind = (c) => (c.cop && c.cop.bar ? 1 : c.amb ? 2 : 0);
export function dressCar(GM, c, kind, color) {
  if (!kind || !CARS[c.type]) return;
  try { (kind === 1 ? GM.police : GM.amb).livery(c); } catch { return; /* 形が違う */ }
  if (num(color) && c.model.paint) { c.color = color; c.model.paint.color.setHex(color); }
}

export class NetWorld {
  constructor(net) {
    this.net = net; this.GM = net.GM;
    this.serial = 0; this.t = 0; this.xferT = 0;
    this.pc = new Map();   // 車の影   キー（持ち主:番号）→ { car, tgt, q, vel, pos, ... }
    this.pp = new Map();   // 人の影
    this.ph = new Map();   // 警察のヘリの影（持ち主 → ...）
    this.tomb = new Map(); // 引き渡したキー（遅れて届いた古い位置で影を作らない）
    this.late = new Late(); this.seq = 0;
    this.pending = null;   // 乗りこもうとしている影の車
    this.sentC = new Map(); this.sentP = new Map(); // 送った車・人の番号 → 時刻（消えたら「消えた」と送る）
  }
  nid(e) { return e.nid || (e.nid = ++this.serial); }
  now() { return performance.now() / 1000; }
  remotes() { const L = []; for (const r of this.net.remotes.values()) if (r.st && this.GM.time - r.seen < 3) L.push(r); return L; }
  nearR(x, z, R, L) {
    let best = null, bd = R * R;
    for (const r of L) { const d = (r.pos.x - x) ** 2 + (r.pos.z - z) ** 2; if (d < bd) { bd = d; best = r; } }
    return best ? { r: best, d: Math.sqrt(bd) } : null;
  }
  nearRemote(x, z, R) { return !!this.nearR(x, z, R, this.remotes()); }
  // 影の車（ヘリポートに重ねて出さないため）
  proxyNear(x, z, R) { for (const p of this.pc.values()) if ((p.pos.x - x) ** 2 + (p.pos.z - z) ** 2 < R * R) return true; return false; }
  cars() { const L = []; for (const p of this.pc.values()) if (p.car) L.push(p.car); return L; }

  // ---------------------------------------------------------------- 毎フレーム
  update(dt) {
    const GM = this.GM, now = this.now();
    const L = this.remotes();
    this.t -= dt;
    if (this.t <= 0) { this.t = TICK; if (L.length) this.send(L); }
    this.xferT -= dt;
    if (this.xferT <= 0) {
      this.xferT = 0.5;
      if (L.length) { this.handoff(L); this.dedupe(); }
      this.counts(L);
      for (const [k, t] of this.tomb) if (now - t > 4) this.tomb.delete(k);
      if (this.pending && now - this.pending.t > 4) { this.pending = null; GM.toast('乗れなかった（返事がない）。もう一度 F で', 2.5); }
    }
    let budget = 4; // 1 フレームに作る車の数（形を作るのが重いので）
    for (const [k, x] of this.pc) {
      if (now - x.seen > KEEP) { this.dropCar(x); this.pc.delete(k); continue; }
      if (!x.car) { if (budget-- <= 0) continue; this.makeCar(x); if (!x.car) { this.pc.delete(k); continue; } }
      this.moveCar(x, dt);
    }
    for (const [k, x] of this.pp) { if (now - x.seen > KEEP) { this.pp.delete(k); continue; } this.movePed(x, dt); }
    for (const [k, x] of this.ph) { if (now - x.seen > KEEP) { this.dropHeli(x); this.ph.delete(k); continue; } this.moveHeli(x, dt); }
  }

  // ---------------------------------------------------------------- 送る
  send(L) {
    const GM = this.GM, P = GM.P, me = this.net.id;
    const cars = [], peds = [], now = GM.time, odd = (this.tickN = (this.tickN || 0) + 1) & 1, host = this.net.role === 'host';
    const q = this.seq = (this.seq + 1) & 65535, T = Math.round(performance.now());
    for (const c of GM.allCars()) {
      if (c === P.car || c.netProxy || !(CARS[c.type] || RIDES[c.type] || BOATS[c.type])) continue;
      const b = c.body;
      const nr = this.nearR(b.pos.x, b.pos.z, c._nsT !== undefined && now - c._nsT < 1 ? (c.npc ? 1300 : R_CAR + 40) : c.npc ? 1200 : R_CAR, L); // NPC の飛行船は遠くからも見える
      if (!nr) continue;
      if (nr.d > 150 && odd && c._nsT !== undefined && now - c._nsT < 0.5) continue; // 遠い車は 1 秒に 4 回
      if (!host) c._nsT = now; this.sentC.set(this.nid(c), now);
      const f = (c.lights ? 1 : 0) | (c.brake > 0.05 ? 2 : 0) | (c.cop && c.cop.on ? 4 : 0) | (svcKind(c) === 1 ? 8 : 0) | (c.exploded ? 16 : 0) | ((c.heli && c.rotorK > 0.2) || (c.jet && c.thr > 0.05) ? 32 : 0)
        | (c.health < 450 ? 64 : 0) | (c.health < 100 || c.burnT > 0 ? 128 : 0) | (c.rocketOn > 0.05 ? 256 : 0) // 煙・火・ロケットの炎
        | (c.amb ? 512 : 0) | (c.amb && c.amb.on ? 1024 : 0) | ((blinkOf(c) & 3) << 11); /* ウィンカー */ // 救急車・回転灯
      const e = [this.nid(c), c.type, num(c.color) ? c.color : 0x888888, f, r2(b.pos.x), r2(b.pos.y), r2(b.pos.z), r4(b.q.x), r4(b.q.y), r4(b.q.z), r4(b.q.w), r1(b.v.x), r1(b.v.y), r1(b.v.z)];
      const M = c.model; if (M && M.turret) e.push([Math.round(M.turret.rotation.y * 1000) / 1000, Math.round(M.gun.rotation.x * 1000) / 1000, r2(M.barrel.position.z)]); // 戦車の砲塔
      if (c.mods) { if (e.length < 15) e.push(0); e.push(packMods(c.mods)); } // 改造（tuning.js）
      e.npc = !!c.npc; cars.push(e);
    }
    for (const p of GM.peds.list) {
      const nr = this.nearR(p.pos.x, p.pos.z, p._nsT !== undefined && now - p._nsT < 1 ? R_PED + 25 : R_PED, L);
      if (!nr) continue;
      if (nr.d > 90 && odd && p._nsT !== undefined && now - p._nsT < 0.5) continue; // 遠い人は 1 秒に 4 回
      if (!host) p._nsT = now; this.sentP.set(this.nid(p), now);
      const ps = p.person;
      const e = [this.nid(p), r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r2(p.yaw), r1(ps.speed || 0), r2(ps.lie || 0), ps.lieDir < 0 ? -1 : 1, r2(ps.aim || 0), ps.gun || 0, r2(ps.hands || 0), r2(ps.crouch || 0), r2(ps.phone || 0), r2(ps.umb || 0), ROLE[p.role] ?? 3, p.state === 'dead' ? 1 : 0];
      if (host) { e.ps = ps; peds.push(e); continue; }
      p._lk = (p._lk ?? 0) - 1;
      if (p._lk < 0) { p._lk = 16; e.push({ ...ps.look, umbC: ps.umbC, bag: ps.bag || 0 }); } // 見た目は 2 秒に 1 回
      peds.push(e);
    }
    const H = GM.police.heli;
    const h = H && H.grp ? [r2(H.pos.x), r2(H.pos.y), r2(H.pos.z), r2(H.yaw || 0), H.down ? 1 : 0] : null;
    // 大きすぎないように分ける
    const parts = [];
    // 送っていた車・人が消えた（片づけ・爆発のあと・引き渡し）: すぐ影を消してもらう
    const gc = [], gp = [], aC = new Set(), aP = new Set();
    for (const c of GM.allCars()) if (c.nid !== undefined && c !== P.car) aC.add(c.nid); // 乗った車は自分の姿として送るので、影は消してもらう
    for (const p of GM.peds.list) if (p.nid !== undefined) aP.add(p.nid);
    for (const [n, t] of this.sentC) { if (!aC.has(n)) { gc.push(n); this.sentC.delete(n); } else if (now - t > 3) this.sentC.delete(n); }
    for (const [n, t] of this.sentP) { if (!aP.has(n)) { gp.push(n); this.sentP.delete(n); } else if (now - t > 3) this.sentP.delete(n); }
    if (gc.length || gp.length) this.net.out({ t: 'n', id: me, gc: gc.slice(0, 200), gp: gp.slice(0, 200) }, true);
    const hs = h || this.hadH; this.hadH = !!h; // ヘリがいるあいだと、消えた直後だけ送る
    if (host) { for (const p of this.net.peers.values()) { const r = p.id && this.net.remotes.get(p.id); if (r && L.includes(r)) this.sendNear(p, r, cars, peds, hs ? h : undefined, q, T, odd, now); } return; }
    this.split(parts, 'c', cars); this.split(parts, 'p', peds);
    if (hs) { if (!parts.length) parts.push({ t: 'n', id: me }); parts[0].h = h; }
    for (const m of parts) { m.q = q; m.T = T; this.net.out(m, false); }
  }
  // 1 つの知らせは小さく（大きいと分けて送られ、どれか 1 つ欠けると全部捨てられる）
  split(parts, k, list) {
    let a = null, n = 0;
    for (const e of list) { const l = JSON.stringify(e).length + 1; if (!a || n + l > 1000) { parts.push({ t: 'n', id: this.net.id, [k]: a = [] }); n = 0; } a.push(e); n += l; }
  }
  // ホスト → 参加者 1 人: その人の近くの車・人だけを送る。
  // 車種・色・改造・服の入った全部入りは、はじめの 3 回と 4 秒に 1 回だけ。あとは位置だけの小さなバイナリ（netpack.js）。
  // 変わらない物は 3 回送ったら止め、0.8 秒ごとに「まだいる」とだけ知らせる
  sendNear(peer, r, cars, peds, h, q, T, odd, now) {
    const X = peer._nc || (peer._nc = { c: new Map(), p: new Map() }), C = [], D = [], c = [], p = [];
    const pick = (M, n, x, z, R, far, st, mv) => { // 0: 送らない 1: 位置だけ 2: 全部入り
      let s = M.get(n); if (s && now - s.seen > 1.5) { M.delete(n); s = null; }
      const d = (r.pos.x - x) ** 2 + (r.pos.z - z) ** 2, lim = s ? R + 30 : R; if (d > lim * lim) return 0;
      if (!s) M.set(n, s = { t: -9, seen: now, full: -9, k: 0, st: '', mv: '', same: 0 });
      s.seen = now; if (d > far * far && odd && s.k > 0) return 0; // 遠い物は 1 秒に 4 回
      if (s.mv === mv) s.same++; else { s.mv = mv; s.same = 0; }
      if (s.st !== st) { s.st = st; s.k = 0; }
      const full = s.k < 3 || now - s.full > 4;
      if (!full && s.same >= 3 && now - s.t < 0.8) return 0;
      s.t = now; if (full) { s.k++; s.full = now; } return full ? 2 : 1;
    };
    for (const e of cars) {
      if (!e.mv) { e.mv = e.slice(3, 14).join(); e.st = e[1] + e[2] + (e[15] ? JSON.stringify(e[15]) : '') + (e[14] ? JSON.stringify(e[14]) : ''); } // 戦車は砲塔が動くたびに全部入り
      const k = pick(X.c, e[0], e[4], e[6], e.npc ? 1200 : R_CAR, 150, e.st, e.mv);
      if (k === 2) C.push(e); else if (k) c.push([e[0], ...e.slice(3, 14)]);
    }
    for (const e of peds) {
      if (!e.mv) e.mv = e.slice(1, 16).join();
      const k = pick(X.p, e[0], e[1], e[3], R_PED, 90, '', e.mv);
      if (k === 2) D.push(e.fl || (e.fl = [...e, { ...e.ps.look, umbC: e.ps.umbC, bag: e.ps.bag || 0 }])); else if (k) p.push(e);
    }
    if ((this.tickN & 31) === 0) for (const M of [X.c, X.p]) for (const [n, s] of M) if (now - s.seen > 3) M.delete(n);
    const parts = []; this.split(parts, 'c', C); this.split(parts, 'p', D);
    if (h !== undefined) { if (!parts.length) parts.push({ t: 'n', id: this.net.id }); parts[0].h = h; }
    for (const m of parts) { m.q = q; m.T = T; this.net.sendTo(peer, m, false); }
    for (const b of pack(c, p, q, T)) this.net.sendTo(peer, b, false);
  }

  // ---------------------------------------------------------------- 受け取る
  onState(m) {
    const own = m.id;
    if (!this.net.remotes.has(own)) return;
    const now = this.now();
    if (Array.isArray(m.gc)) for (const n of m.gc) { const key = own + ':' + n, x = this.pc.get(key); this.tomb.set(key, now - 3.3); if (x) { this.dropCar(x); this.pc.delete(key); } }
    if (Array.isArray(m.gp)) for (const n of m.gp) { const key = own + ':' + n; this.tomb.set(key, now - 3.3); this.pp.delete(key); }
    const q = num(m.q) ? m.q & 65535 : undefined, lt = this.late.of(own, m.T);
    if (Array.isArray(m.c)) for (const e of m.c) this.carIn(own, e, now, q, lt);
    if (Array.isArray(m.p)) for (const e of m.p) this.pedIn(own, e, now, q);
    if ('h' in m) this.heliIn(own, m.h, now);
  }
  // 位置だけの知らせ（ホストから）。まだ全部入りが届いていない物は待つ
  onBin(own, buf) {
    const m = this.net.remotes.has(own) && unpack(buf); if (!m) return;
    const now = this.now(), lt = this.late.of(own, m.T);
    for (const e of m.c) { const x = this.pc.get(own + ':' + e[0]); if (x && !older(m.q, x.sq)) { x.sq = m.q; this.carSet(x, e, 1, now, lt); } }
    for (const e of m.p) { const x = this.pp.get(own + ':' + e[0]); if (x && !older(m.q, x.sq)) { x.sq = m.q; this.pedSet(x, e, now); } }
  }
  carSet(x, e, i, now, lt) { // i: 印の場所。そのあとに位置・向き・速さ
    x.tgt.set(e[i + 1], e[i + 2], e[i + 3]); x.q.set(e[i + 4], e[i + 5], e[i + 6], e[i + 7]).normalize(); x.vel.set(e[i + 8], e[i + 9], e[i + 10]);
    x.f = e[i] | 0; x.cop = !!(x.f & 8); x.seen = now; x.age = lt || 0;
  }
  pedSet(x, e, now) {
    x.tgt.set(e[1], e[2], e[3]); x.e = e; x.role = ROLES[e[14]] || 'other'; x.dead = e[15] === 1; x.seen = now;
    if (x.pos.distanceToSquared(x.tgt) > 400) x.pos.copy(x.tgt);
  }
  carIn(own, e, now, sq, lt) {
    if (!Array.isArray(e) || e.length < 14 || typeof e[1] !== 'string' || !(CARS[e[1]] || RIDES[e[1]] || BOATS[e[1]])) return;
    for (let i = 2; i < 14; i++) if (i !== 1 && !num(e[i])) return;
    const key = own + ':' + e[0];
    if (this.tomb.has(key)) return;
    let x = this.pc.get(key);
    if (x && sq !== undefined) { if (older(sq, x.sq)) return; x.sq = sq; }
    if (x && (x.type !== e[1] || x.color !== e[2])) { this.dropCar(x); this.pc.delete(key); x = null; }
    if (!x) {
      x = { key, owner: own, n: e[0], type: e[1], color: e[2], car: null, tgt: new V(), q: new THREE.Quaternion(), vel: new V(), pos: new V(), f: 0, age: 0, seen: now, sq };
      this.pc.set(key, x);
    }
    this.carSet(x, e, 3, now, lt); x.tk = e[14] || null;
    const md = cleanMods(e[15]), mk = modsKey(md);
    if (mk !== (x.mk || '')) { x.mk = mk; x.md = md; if (x.car) applyMods(x.car, md); }
    if (!x.car) x.pos.copy(x.tgt);
  }
  pedIn(own, e, now, sq) {
    if (!Array.isArray(e) || e.length < 16) return;
    for (let i = 0; i < 16; i++) if (!num(e[i])) return;
    const key = own + ':' + e[0];
    if (this.tomb.has(key)) return;
    let x = this.pp.get(key);
    if (x && sq !== undefined) { if (older(sq, x.sq)) return; x.sq = sq; }
    if (!x) { x = { key, owner: own, sq, n: e[0], person: null, pos: new V(e[1], e[2], e[3]), tgt: new V(), yaw: e[4], e, seen: now }; this.pp.set(key, x); }
    if (e.length > 16 && e[16] && typeof e[16] === 'object') {
      const lk = safeLook(e[16]);
      if (!x.person || JSON.stringify(lk) !== JSON.stringify(x.person.look)) {
        x.person = makePerson(lk);
        if (num(e[16].umbC)) x.person.umbC = e[16].umbC;
        if (num(e[16].bag) && e[16].bag) x.person.bag = e[16].bag;
      }
    }
    this.pedSet(x, e, now);
  }
  heliIn(own, h, now) {
    let x = this.ph.get(own);
    if (!Array.isArray(h) || h.length < 5 || !h.every(num)) { if (x) { this.dropHeli(x); this.ph.delete(own); } return; }
    if (!x) {
      const M = this.GM.police.buildHeliModel();
      this.GM.scene.add(M.grp);
      x = { owner: own, M, pos: new V(h[0], h[1], h[2]), tgt: new V(), yaw: h[3], seen: now };
      this.ph.set(own, x);
    }
    x.tgt.set(h[0], h[1], h[2]); x.tyaw = h[3]; x.down = h[4] === 1; x.seen = now;
  }

  // ---------------------------------------------------------------- 影
  makeCar(x) {
    const GM = this.GM;
    let c;
    try {
      if (RIDES[x.type]) c = makeRide(x.type, x.color, GM.scene);
      else if (BOATS[x.type]) c = new Boat(x.type, x.color, GM.scene);
      else c = new Vehicle(x.type, CARS[x.type], { color: x.color, scene: GM.scene, plateTex: GM.M.plateTex, darkRims: !!CARS[x.type].geo.sporty });
    } catch { return; }
    dressCar(GM, c, x.cop ? 1 : x.f & 512 ? 2 : 0, x.color);
    c.netProxy = x; c.remote = true; c.health = 1000;
    if (GM.seen) GM.seen(x.type); // 図鑑: ほかの人が出した物も見たことになる
    if (x.md) applyMods(c, x.md);
    const b = c.body;
    b.setKinematic(true); b.netOwnerId = x.owner; b.setPose(x.tgt, x.q); GM.world.add(b);
    x.car = c; x.pos.copy(x.tgt);
  }
  dropCar(x) {
    if (!x.car) return;
    this.GM.world.remove(x.car.body);
    try { x.car.dispose(); } catch { /* 消えている */ }
    x.car = null;
  }
  moveCar(x, dt) {
    const GM = this.GM, c = x.car, b = c.body, k = 1 - Math.exp(-12 * dt);
    x.age += dt;
    const ex = Math.min(x.age, 0.3);
    const tx = x.tgt.x + x.vel.x * ex, ty = x.tgt.y + x.vel.y * ex, tz = x.tgt.z + x.vel.z * ex;
    if ((x.pos.x - tx) ** 2 + (x.pos.z - tz) ** 2 > 400) x.pos.set(tx, ty, tz);
    x.pos.x += (tx - x.pos.x) * k; x.pos.y += (ty - x.pos.y) * k; x.pos.z += (tz - x.pos.z) * k;
    b.q.slerp(x.q, k);
    b.pos.copy(x.pos); b.prevPos.copy(b.pos); b.prevQ.copy(b.q);
    b.v.copy(x.vel); b.w.set(0, 0, 0);
    b.updateDerived();
    c.speed = c.vf = x.vel.length();
    c.lights = !!(x.f & 1); c.brake = x.f & 2 ? 1 : 0; { const k = (x.f >> 11) & 3; c.blink = k === 3 ? -1 : k; }
    if (c.cop && c.cop.bar && !!(x.f & 4) !== !!c.cop.on) GM.police.setBar(c, !!(x.f & 4));
    if (c.amb) { const on = !!(x.f & 1024); if (on || c.amb.on) GM.amb.setLamps(c, on, GM.time); c.amb.on = on; }
    if ((x.f & 16) && !c.exploded) {
      c.exploded = true;
      GM.effects.explode(b.pos, x.vel); GM.audio.explosion(b.pos);
      if (c.model.paint) { c.model.paint.color.setHex(0x161616); c.model.paint.emissiveIntensity = 0; }
    }
    const cam = GM.camera.position, vr = GM.chunks.radius + 120; if ((b.pos.x - cam.x) ** 2 + (b.pos.z - cam.z) ** 2 > vr * vr && !c.heli && !c.jet && !c.npc) return; // 描かない遠くの車は、当たりの位置だけ
    for (const w of c.wheels || []) { w.omega = c.speed / (w.R || 0.35); w.angle = (w.angle || 0) + w.omega * dt; w.contact = true; w.comp = w.rest * 0.5; w.steer = 0; }
    tankPose(c, x.tk, dt);
    if (c.heli) { const on = x.f & 32 ? 1 : 0; c.rotorK = on; c.rotA += on * 44 * dt; c.tailA += on * 130 * dt; }
    if (c.jet) c.thr = x.f & 32 ? 0.7 : 0; // 戦闘機の炎
    // 傷んだ車の煙・火、ロケットの炎（持ち主の画面と同じに見せる）
    const near = (b.pos.x - GM.camera.position.x) ** 2 + (b.pos.z - GM.camera.position.z) ** 2 < 200 * 200;
    if (!c.exploded) { c.health = x.f & 128 ? 50 : x.f & 64 ? 300 : 1000; c.burnT = x.f & 128 ? 1 : 0; }
    if (near && (x.f & 64 || c.exploded)) GM.effects.damageFx(c, dt);
    if (c.spec.rocket && GM.toys) GM.toys.rocketFx(c, x.f & 256 ? 0.9 : 0, dt);
    if (c.bike) c.spinA += c.speed / 0.33 * dt;
    if (CARS[x.type] && c.setLod) { const cp = GM.camera.position, iD = GM.Q.impD; c.setLod((b.pos.x - cp.x) ** 2 + (b.pos.z - cp.z) ** 2 > (iD - 15) * (iD - 15)); }
    try { c.syncVisual(1); } catch { /* 見た目だけ */ }
  }
  movePed(x, dt) {
    const k = 1 - Math.exp(-12 * dt), e = x.e;
    // 少し先を読む（向きと速さから）
    const sp = e[5], fx = Math.sin(e[4]) * sp * 0.12, fz = Math.cos(e[4]) * sp * 0.12;
    x.pos.x += (x.tgt.x + fx - x.pos.x) * k; x.pos.y += (x.tgt.y - x.pos.y) * k; x.pos.z += (x.tgt.z + fz - x.pos.z) * k;
    let dy = e[4] - x.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); x.yaw += dy * k;
  }
  moveHeli(x, dt) {
    const k = 1 - Math.exp(-10 * dt), M = x.M;
    x.pos.lerp(x.tgt, k);
    let dy = x.tyaw - x.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); x.yaw += dy * k;
    M.grp.position.copy(x.pos); M.grp.rotation.set(0, x.yaw, 0);
    M.rotor.rotation.y += (x.down ? 8 : 42) * dt; M.tr.rotation.x += 60 * dt;
  }
  dropHeli(x) { this.GM.scene.remove(x.M.grp); x.M.grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }

  // 人の影を描く（main.js の crowd に足す）
  draw(crowd, dt, camera) {
    const vis = this.GM.Q.pedVis || 120;
    for (const x of this.pp.values()) {
      const ps = x.person;
      if (!ps) continue;
      const dx = x.pos.x - camera.position.x, dz = x.pos.z - camera.position.z;
      if (dx * dx + dz * dz > vis * vis) continue;
      const e = x.e;
      ps.x = x.pos.x; ps.y = x.pos.y; ps.z = x.pos.z; ps.yaw = x.yaw;
      ps.speed = e[5]; ps.lie = e[6]; ps.lieDir = e[7]; ps.aim = e[8]; ps.gun = e[9]; ps.hands = e[10]; ps.crouch = e[11];
      ps.phone = e[12]; ps.umb = e[13]; ps.air = 0; ps.sit = 0; ps.bike = 0;
      stepAnim(ps, dt);
      crowd.add(ps);
    }
  }

  // ---------------------------------------------------------------- 持ち主の入れ替え
  handoff(L) {
    const GM = this.GM, fp = GM.focusPos();
    let n = 0;
    // サーバーの形: ホストがみんなのまわりの車・人を持って動かす。ホストは渡さない。
    // 参加者は自分で車・人を出さず、手元に残った車（乗り捨てた・乗りこんで奪った車）と人は、少し離れたらホストへ渡す
    if (this.net.role === 'host') return;
    const host = this.net.hostId;
    if (!host || !this.net.remotes.has(host)) return;
    for (const c of [...GM.traffic.cars]) {
      if (n >= 6) break;
      if (c === GM.P.car || c.keep || c.owned || c.exploded || !c.ai || (c.ai.state !== 'drive' && c.ai.state !== 'parked') || !CARS[c.type]) continue;
      const b = c.body;
      if (Math.hypot(b.pos.x - fp.x, b.pos.z - fp.z) < 40 || b.v.lengthSq() > 4) continue; // 近く・動いているあいだは自分で（ぶつかった直後など）
      this.giveCar(c, host, false); n++;
    }
    for (const p of [...GM.peds.list]) {
      if (n >= 10) break;
      if (p.role !== 'civ' || p.tag || !GIVE_ST.has(p.state)) continue;
      if (Math.hypot(p.pos.x - fp.x, p.pos.z - fp.z) < 30) continue;
      this.givePed(p, host); n++;
    }
  }
  giveCar(c, to, enter) {
    const b = c.body;
    const d = {
      type: c.type, color: num(c.color) ? c.color : 0x888888, cop: c.cop ? 1 : 0, amb: c.amb ? 1 : 0, hp: Math.round(c.health || 1000), park: c.ai && c.ai.state === 'parked' ? 1 : 0,
      p: [r2(b.pos.x), r2(b.pos.y), r2(b.pos.z)], q: [r4(b.q.x), r4(b.q.y), r4(b.q.z), r4(b.q.w)], v: [r1(b.v.x), r1(b.v.y), r1(b.v.z)], w: [r2(b.w.x), r2(b.w.y), r2(b.w.z)],
      tank: c.tank ? 1 : 0, cheat: c.cheat ? 1 : 0, md: packMods(c.mods) || 0,
    };
    this.net.out({ t: 'g', to, from: this.net.id, k: 'c', n: this.nid(c), d, enter: enter ? 1 : 0 }, true);
    const R = this.GM.rides;
    if (R && R.list.includes(c)) R.remove(c); else this.GM.traffic.remove(c);
  }
  givePed(p, to) {
    const ps = p.person;
    const d = { look: { ...ps.look }, umbC: ps.umbC, bag: ps.bag || 0, p: [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z)], yaw: r2(p.yaw), hp: Math.round(p.hp), st: p.state === 'flee' ? 'flee' : 'walk' };
    this.net.out({ t: 'g', to, from: this.net.id, k: 'p', n: this.nid(p), d }, true);
    this.GM.peds.remove(p);
  }
  // 引き渡しを受け取る（ほかの人は影を消すだけ）
  recvGive(m) {
    const key = m.from + ':' + m.n;
    this.tomb.set(key, this.now());
    if (m.k === 'c') { const x = this.pc.get(key); if (x) { this.dropCar(x); this.pc.delete(key); } }
    else this.pp.delete(key);
    if (m.to !== this.net.id || !m.d || typeof m.d !== 'object') return;
    if (m.k === 'c') this.takeCar(m.d, m.enter === 1 && this.pending && this.pending.key === key);
    else this.takePed(m.d);
  }
  takeCar(d, enter) {
    const GM = this.GM, T = GM.traffic;
    if (!(CARS[d.type] || RIDES[d.type]) || ![d.p, d.q, d.v, d.w].every((a) => Array.isArray(a) && a.every(num))) return;
    if (RIDES[d.type]) { // ヘリ・バイク・自転車・UFO
      if (!GM.rides) return;
      const c = GM.rides.add(d.type, d.p[0], d.p[2], 0, { color: num(d.color) ? d.color : undefined, y: d.p[1] });
      const b = c.body;
      b.setPose(new V(d.p[0], d.p[1], d.p[2]), new THREE.Quaternion(d.q[0], d.q[1], d.q[2], d.q[3]).normalize());
      b.v.set(d.v[0], d.v[1], d.v[2]); b.w.set(d.w[0], d.w[1], d.w[2]);
      c.health = clamp(Number(d.hp) || 1000, 1, 1000);
      c.syncVisual(1);
      if (enter) { this.pending = null; const P = GM.P; if (!P.car && !P.mech && !P.dead && Math.hypot(b.pos.x - P.pos.x, b.pos.z - P.pos.z) < 20) GM.enterCar(c); }
      return;
    }
    const c = new Vehicle(d.type, CARS[d.type], { color: num(d.color) ? d.color : 0x888888, scene: GM.scene, plateTex: GM.M.plateTex, darkRims: !!CARS[d.type].geo.sporty });
    c.assist.steer = false;
    const md = cleanMods(d.md); if (md) applyMods(c, md);
    const b = c.body;
    b.setPose(new V(d.p[0], d.p[1], d.p[2]), new THREE.Quaternion(d.q[0], d.q[1], d.q[2], d.q[3]).normalize());
    b.v.set(d.v[0], d.v[1], d.v[2]); b.w.set(d.w[0], d.w[1], d.w[2]);
    for (const w of c.wheels) { w.omega = b.v.length() / w.R; w.comp = w.rest * 0.5; }
    c.health = clamp(Number(d.hp) || 1000, 1, 1000);
    dressCar(GM, c, d.cop ? 1 : d.amb ? 2 : 0, d.color);
    if (d.tank && c.spec.tank) c.tank = { fireT: 0, seeT: 0, sees: false, path: null, pathT: 0, recoil: 0, deadT: 0, paid: false };
    if (d.cheat) { c.owned = true; c.cheat = true; } // チートで出した車: 乗った人のものに
    c.syncVisual(1);
    GM.world.add(b);
    if (d.park) T.adopt(c); else T.adoptDriving(c);
    if (enter) {
      this.pending = null;
      const P = GM.P;
      if (!P.car && !P.mech && !P.dead && Math.hypot(b.pos.x - P.pos.x, b.pos.z - P.pos.z) < 20) GM.enterCar(c);
    }
  }
  takePed(d) {
    const GM = this.GM;
    if (!Array.isArray(d.p) || !d.p.every(num)) return;
    const [x, y, z] = d.p;
    const nr = nearestRoute(x, z);
    const p = GM.peds.add({ x, y, z, look: safeLook(d.look), hp: clamp(Number(d.hp) || 60, 1, 300), yaw: num(d.yaw) ? d.yaw : 0, route: nr || undefined });
    if (num(d.umbC)) p.person.umbC = d.umbC;
    p.person.bag = num(d.bag) && d.bag ? d.bag : undefined;
    if (d.st === 'flee') { p.state = 'flee'; p.timer = 5; p.speed = 5; p.threat.set(x - Math.sin(p.yaw) * 5, y, z - Math.cos(p.yaw) * 5); }
  }

  // 同じ所に自分の車と影の車が重なった: ID の大きい側が自分のを消す
  dedupe() {
    const GM = this.GM, me = this.net.id;
    for (const x of this.pc.values()) {
      if (!x.car || me < x.owner) continue;
      for (const c of GM.traffic.cars) {
        if (c.keep || c.owned || c === GM.P.car) continue;
        const b = c.body;
        if ((b.pos.x - x.pos.x) ** 2 + (b.pos.z - x.pos.z) ** 2 < 16 && Math.abs(b.pos.y - x.pos.y) < 3) { GM.traffic.remove(c); break; }
      }
    }
  }
  // 出す数を、影の分だけ減らす・ほかの人の近くの人はひかれる判定をする
  counts(L) {
    const GM = this.GM, fp = GM.focusPos();
    let nc = 0, np = 0;
    for (const x of this.pc.values()) if ((x.pos.x - fp.x) ** 2 + (x.pos.z - fp.z) ** 2 < 260 * 260 && CARS[x.type]) nc++;
    for (const x of this.pp.values()) if (x.role === 'civ' && (x.pos.x - fp.x) ** 2 + (x.pos.z - fp.z) ** 2 < 150 * 150) np++;
    GM.traffic.netCount = nc; GM.peds.netCount = np;
    for (const p of GM.peds.list) p.netNear = L.length > 0 && !!this.nearR(p.pos.x, p.pos.z, 70, L); // ほかの人の近く: 自分の近くと同じにていねいに動かす
  }

  // ---------------------------------------------------------------- 影に何かする
  // 線分 o + d*t で当たる影（人は円柱、車は箱、ヘリは球）
  rayHit(o, d, best, tmin) {
    let hit = null;
    const dxz = d.x * d.x + d.z * d.z;
    for (const x of this.pp.values()) {
      if (!x.person || dxz < 1e-6) continue;
      const lying = x.e[6] > 0.5;
      if (lying && x.dead && x.e[6] > 0.9) continue;
      const t0 = ((x.pos.x - o.x) * d.x + (x.pos.z - o.z) * d.z) / dxz;
      if (t0 < tmin || t0 > best + 1) continue;
      const cx = o.x + d.x * t0 - x.pos.x, cz = o.z + d.z * t0 - x.pos.z, h2 = cx * cx + cz * cz, rr = lying ? 0.7 : 0.33;
      if (h2 > rr * rr) continue;
      const t = t0 - Math.sqrt(rr * rr - h2) / Math.sqrt(dxz);
      const y = o.y + d.y * Math.max(t, t0 * 0.5 + t * 0.5) - x.pos.y;
      if (lying ? (y < -0.1 || y > 0.6) : (y < 0 || y > 1.85)) continue;
      if (t < best && t > tmin) { best = t; hit = { kind: 'npc', t, obj: x, sub: 'ped', head: !lying && y > 1.52 }; }
    }
    for (const x of this.pc.values()) {
      const c = x.car;
      if (!c) continue;
      const b = c.body;
      const qx = b.pos.x - o.x, qy = b.pos.y - o.y, qz = b.pos.z - o.z, along = qx * d.x + qy * d.y + qz * d.z;
      const R = Math.max(4, c.cullR || 0, c.hitR || 0);
      if (along < -R - 1 || along > best + R + 1 || qx * qx + qy * qy + qz * qz - along * along > R * R) continue;
      for (const sh of b.shapes) {
        let t0 = -Infinity, t1 = Infinity, ok = true;
        const ox = o.x - sh.wc.x, oy = o.y - sh.wc.y, oz = o.z - sh.wc.z;
        for (let k = 0; k < 3; k++) {
          const A = b.ax[k], oo = ox * A.x + oy * A.y + oz * A.z, dd = d.x * A.x + d.y * A.y + d.z * A.z, h = sh.h[k];
          if (Math.abs(dd) < 1e-9) { if (oo < -h || oo > h) { ok = false; break; } continue; }
          let ta = (-h - oo) / dd, tb = (h - oo) / dd;
          if (ta > tb) { const tt = ta; ta = tb; tb = tt; }
          if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
          if (t0 > t1) { ok = false; break; }
        }
        if (ok && t0 > tmin && t0 < best) { best = t0; hit = { kind: 'npc', t: t0, obj: x, sub: 'car' }; }
      }
    }
    for (const x of this.ph.values()) {
      if (x.down) continue;
      const qx = x.pos.x - o.x, qy = x.pos.y - o.y, qz = x.pos.z - o.z, along = qx * d.x + qy * d.y + qz * d.z;
      if (along < tmin || along > best) continue;
      const perp2 = qx * qx + qy * qy + qz * qz - along * along;
      if (perp2 < 2.6 * 2.6) { best = along - Math.sqrt(2.6 * 2.6 - perp2); hit = { kind: 'npc', t: best, obj: x, sub: 'heli' }; }
    }
    return hit;
  }
  // 撃った・殴った（持ち主に知らせる。自分の罪は自分の画面の警察へ）
  hurt(h, dmg, dir, opt = {}) {
    const x = h.obj, GM = this.GM, from = this.net.id;
    if (h.sub === 'ped') {
      if (x.dead) return;
      this.net.out({ t: 'nh', to: x.owner, from, n: x.n, dmg: Math.round(dmg), dx: r2(dir.x), dz: r2(dir.z), knock: opt.knock || 0, head: h.head ? 1 : 0 }, true);
      if (x.role === 'cop' || x.role === 'civ') GM.onPedHurt({ role: x.role, pos: x.pos.clone() }, dmg);
    } else if (h.sub === 'car') this.net.out({ t: 'ch', to: x.owner, from, n: x.n, dmg: Math.round(dmg) }, true);
    else if (h.sub === 'heli') this.net.out({ t: 'hh', to: x.owner, from, dmg: Math.round(dmg) }, true);
  }
  // 殴る: 目の前の人の影
  punch(pos, fx, fz, dmg) {
    for (const x of this.pp.values()) {
      if (x.dead || !x.person) continue;
      const dx = x.pos.x - pos.x, dz = x.pos.z - pos.z, d = Math.hypot(dx, dz);
      if (d > 1.6 || d < 0.01 || (dx * fx + dz * fz) / d < 0.4 || Math.abs(x.pos.y - pos.y) > 1.3) continue;
      this.hurt({ obj: x, sub: 'ped' }, dmg, { x: fx, z: fz }, { knock: dmg > 500 ? 4 : dmg > 25 ? 1.5 : 0 });
      return x;
    }
    return null;
  }
  // 影の車に乗りこむ（持ち主に頼んで引き渡してもらう）
  take(x) {
    if (this.pending && this.now() - this.pending.t < 4) return;
    this.pending = { key: x.key, t: this.now() };
    this.net.out({ t: 'tk', to: x.owner, from: this.net.id, n: x.n }, true);
  }
  nearestProxyCar(pos) {
    let best = null, bd = 1e9;
    for (const x of this.pc.values()) {
      const c = x.car;
      if (!c || c.exploded || !(CARS[x.type] || RIDES[x.type])) continue; // サイレンを鳴らしているパトカーにも乗れる
      const b = c.body, dx = b.pos.x - pos.x, dz = b.pos.z - pos.z;
      const lx = Math.abs(dx * b.ax[0].x + dz * b.ax[0].z) - c.spec.geo.W / 2, lz = Math.abs(dx * b.ax[2].x + dz * b.ax[2].z) - c.spec.geo.L / 2;
      const d = Math.hypot(Math.max(0, lx), Math.max(0, lz));
      if (d < 2.2 && d < bd && Math.abs(b.pos.y - pos.y) < 2.5) { bd = d; best = c; }
    }
    return best ? { car: best, d: bd } : null;
  }

  // ---------------------------------------------------------------- 持ち主として頼まれごとを受ける
  onMsg(m) {
    const GM = this.GM, me = this.net.id;
    if (m.t === 'g') { this.recvGive(m); return; }
    if (m.to !== me) return;
    if (m.t === 'nh') {
      const p = GM.peds.list.find((q) => q.nid === m.n);
      if (!p || p.state === 'dead') return;
      const l = Math.hypot(Number(m.dx) || 0, Number(m.dz) || 0) || 1;
      const dead = GM.peds.hurt(p, clamp(Number(m.dmg) || 0, 0, 999), { byPlayer: false, dir: new V((Number(m.dx) || 0) / l, 0, (Number(m.dz) || 0) / l), knock: clamp(Number(m.knock) || 0, 0, 4), head: m.head === 1 });
      if (dead) this.net.out({ t: 'nk', to: m.from, from: me, role: p.role, x: r2(p.pos.x), y: r2(p.pos.y), z: r2(p.pos.z) }, true);
    } else if (m.t === 'nk') {
      if ([m.x, m.y, m.z].every(num) && (m.role === 'cop' || m.role === 'civ' || m.role === 'gang')) GM.onPedKilled({ role: m.role, pos: new V(m.x, m.y, m.z), boss: false });
    } else if (m.t === 'ch') {
      const c = GM.allCars().find((q) => q.nid === m.n);
      if (c && c !== GM.P.car) {
        if (m.ex === 1) { if (!c.exploded && !c.boat) GM.explodeCar(c, false); } // ほかの人の DOKAN（チート）
        else GM.hurtCar(c, clamp(Number(m.dmg) || 0, 0, 300) * 1.6, false);
      }
    } else if (m.t === 'hh') {
      GM.police.hurtHeli(clamp(Number(m.dmg) || 0, 0, 900), false); // ロケランは 1 発で落ちる
    } else if (m.t === 'tk') {
      // ほかの人が乗りこむ: 街の車・パトカー・戦車・救急車・だれかの車・チートで出した車・乗り物（ヘリ・バイク・UFO など）を渡す
      // 渡せないときも理由を返す（返さないと相手は「乗りこんでいます…」のまま待ち続けていた）
      const c = GM.allCars().find((q) => q.nid === m.n), R = GM.rides;
      const ride = c && RIDES[c.type];
      const no = !c || c.exploded || c.netProxy ? '車が見つからなかった' : c === GM.P.car ? 'だれかが運転している'
        : c.rival || c.keep ? 'レースの車には乗れない' : !(CARS[c.type] || ride) ? 'この乗り物には乗れない'
          : ride && !(R && R.list.includes(c)) ? '乗り物が見つからなかった' : ride && c.occupied ? 'だれかが乗っている' : '';
      if (no) { this.net.out({ t: 'tn', to: m.from, from: me, n: m.n, r: no }, true); return; }
      // 警察・救急・仕事の車の受け持ちから外してから渡す
      const po = GM.police; if (po && (po.cars.includes(c) || c === po.tankC)) po.detach(c);
      if (GM.amb && GM.amb.list && GM.amb.list.includes(c)) GM.amb.detach(c);
      const jc = GM.places && GM.places.jobCars; if (jc) { const i = jc.indexOf(c); if (i >= 0) jc.splice(i, 1); }
      this.giveCar(c, m.from, true);
    } else if (m.t === 'tn') {
      // 持ち主に断られた
      if (this.pending && typeof m.from === 'string' && this.pending.key === m.from + ':' + m.n) { this.pending = null; GM.toast(typeof m.r === 'string' ? m.r.slice(0, 30) : '乗れなかった', 2.5); }
    }
  }

  // 持ち主が抜けた・自分が抜けた
  dropOwner(id) {
    for (const [k, x] of this.pc) if (x.owner === id) { this.dropCar(x); this.pc.delete(k); }
    for (const [k, x] of this.pp) if (x.owner === id) this.pp.delete(k);
    const h = this.ph.get(id); if (h) { this.dropHeli(h); this.ph.delete(id); }
  }
  clear() {
    for (const x of this.pc.values()) this.dropCar(x);
    for (const x of this.ph.values()) this.dropHeli(x);
    this.pc.clear(); this.pp.clear(); this.ph.clear(); this.tomb.clear(); this.pending = null;
    const GM = this.GM;
    GM.traffic.netCount = 0; GM.peds.netCount = 0;
    for (const p of GM.peds.list) p.netNear = false;
  }
}
