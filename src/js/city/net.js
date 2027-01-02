// オンラインモード: 部屋を作った人（ホスト）に、ほかの人がブラウザどうし（WebRTC の DataChannel）でつながる。
// ホストがみんなの位置・出来事を中継する（星形。最大 8 人）。最初につなぐときの SDP だけ market の /api/net が受け渡す。
// 同じにするのは「人（位置・姿勢・見た目）・乗っている乗り物・撃ち合い・チャット」。街の車・人・警察は networld.js、
// 時刻・天気・電車・壊れた物・爆発・砲弾・ジム・ドム・車どうしの当たり・落とし物と、参加したときの世界の合わせは netsync.js。
import { condBits } from './carfree.js';
import { EMOTES, EMOTE_N } from './emotes.js';
import * as THREE from 'three';
import { isOpen, sitIn } from './opencab.js';
import { makePerson, stepAnim } from './human.js';
import { Vehicle } from './vehicle.js';
import { CARS } from './cars.js';
import { RIDES, makeRide } from './aircraft.js';
import { clamp } from './noise.js';
import { WEAPONS } from './weapons.js';
import { floorAt } from './world.js';
import { NetWorld, safeLook, svcKind, dressCar } from './networld.js';
import { NetSync } from './netsync.js';
import { MS_KEYS } from './ms7.js';
import { MS_INFO } from './msmodel.js';
import { Canopy } from './rides.js';
import { applyMods, cleanMods, modsKey, packMods } from './tuning.js';
import { BOATS, Boat } from './boat.js';
import { Voice, addVoiceSlots, openVoiceSlots, packSdp, unpackSdp } from './voice.js';

const API = 'https://jg2-market.vercel.app/api/net';
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];
const SEND_HZ = 12;
const VER = (/[?&]v=([0-9a-f]+)/.exec(import.meta.url) || [])[1] || ''; // ゲームの版（build.py が付ける。更新のたびに変わる）
const V = THREE.Vector3;
const rid = () => Math.random().toString(36).slice(2, 8);
// サーバー設定（ホストが決めて、みんなに配る）
export const CFG_DEF = { pvp: true, police: true, cheats: true, time: 1, weather: 'auto', cars: 1, peds: 1, area: 1, max: 8, wreck: 'sink' }; // wreck: 建物の崩れ方（sink 沈み込む / phys 物理演算）
export const CFG_TIMES = [0, 0.5, 1, 3, 10], CFG_WEATHERS = ['auto', 'clear', 'cloudy', 'rain', 'storm', 'fog'];
export function cleanCfg(c) {
  const o = { ...CFG_DEF };
  if (!c || typeof c !== 'object') return o;
  for (const k of ['pvp', 'police', 'cheats']) if (typeof c[k] === 'boolean') o[k] = c[k];
  if (c.wreck === 'phys') o.wreck = 'phys';
  if (CFG_TIMES.includes(c.time)) o.time = c.time;
  if (CFG_WEATHERS.includes(c.weather)) o.weather = c.weather;
  for (const k of ['cars', 'peds']) if (Number.isFinite(c[k])) o[k] = clamp(Math.round(c[k] * 4) / 4, 0, 3);
  if ([0, 1, 2].includes(c.area)) o.area = c.area;
  if (Number.isInteger(c.max)) o.max = clamp(c.max, 2, 8);
  return o;
}
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>&"'`]/g, '').trim().slice(0, 16) || 'だれか';
// 戦車の砲塔・砲身（影の戦車に、持ち主の向きを写す）
export function tankPose(c, tk, dt) {
  const M = c.model;
  if (!M || !M.turret) return;
  if (Array.isArray(tk) && tk.length === 3 && tk.every(Number.isFinite)) {
    const k = 1 - Math.exp(-14 * dt);
    let d = tk[0] - M.turret.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
    M.turret.rotation.y += d * k; M.gun.rotation.x += (tk[1] - M.gun.rotation.x) * k; M.barrel.position.z = clamp(tk[2], -1, 0.2);
  }
  if (M.roadSpin && c.wheels && c.wheels[0]) for (const w of M.roadSpin) w.rotation.x = c.wheels[0].angle || 0;
}
function waitIce(pc, ms = 3000) {
  return new Promise((ok) => {
    if (pc.iceGatheringState === 'complete') return ok();
    const t = setTimeout(ok, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } });
  });
}

export class Net {
  constructor(GM) {
    this.GM = GM;
    this.id = rid();
    this.role = null;          // null | 'host' | 'guest'
    this.code = null; this.token = null;
    this.peers = new Map();    // ピアID → { pc, dc（速さ優先）, dr（確実）, id（相手のプレイヤーID） }
    this.remotes = new Map();  // プレイヤーID → 相手の状態と見た目
    this.log = [];             // チャットと出来事（スマホのタブに出す）
    this.sendT = 0; this.pollT = 0; this.worldT = 0; this.status = '';
    this.lastHit = null;       // 最後に撃ってきた相手（たおされたときに知らせる）
    this.tags = null;
    this.onChange = null;
    this.world = new NetWorld(this); // 街の車・人・警察（networld.js）
    this.sync = new NetSync(this);   // 世界まるごと（netsync.js）
    this.voice = new Voice(this);    // ボイスチャット（voice.js）
    this.cfg = { ...CFG_DEF };       // サーバー設定（ホストが決める）
  }
  // ホストならみんなへ、参加者ならホストへ
  out(m, reliable) { if (this.role === 'host') this.broadcast(m, reliable); else { const h = this.peers.get('host'); if (h) this.sendTo(h, m, reliable); } }
  // 影の車とほかの人の車（交通・人がよける・ひかれる）
  cars() { const L = this.world.cars(); for (const r of this.remotes.values()) if (r.car) L.push(r.car); return L; }
  get on() { return !!this.role; }
  get count() { return 1 + this.remotes.size; }
  async api(op, body = {}) {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, ...body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || String(r.status));
    return j;
  }
  say(text) { this.log.push(text); if (this.log.length > 30) this.log.shift(); if (this.onChange) this.onChange(); }
  name() { return cleanName(this.GM.CS.netName); }

  // ---------------------------------------------------------------- 部屋
  async host(pub = true) {
    if (this.role) return;
    this.status = '部屋を作っています…';
    const r = await this.api('host', { name: this.name(), pub });
    this.role = 'host'; this.code = r.code; this.token = r.token; this.pub = pub;
    this.cfg = cleanCfg(this.GM.CS.srvCfg); this.applyCfg();
    this.status = `部屋 ${r.code}（あなたがホスト）`;
    this.say(`部屋 ${r.code} を作った。友だちに部屋コードを教えよう`);
  }
  async list() { const r = await this.api('list'); return r.rooms || []; }
  async join(code) {
    if (this.role) return;
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (code.length !== 4) throw new Error('部屋コードは 4 文字');
    this.status = `部屋 ${code} につないでいます…`; if (this.onChange) this.onChange();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const peer = this.addPeer('host', pc);
    peer.dc = pc.createDataChannel('s', { ordered: false, maxRetransmits: 0 });
    peer.dr = pc.createDataChannel('r', { ordered: true });
    addVoiceSlots(pc); // ボイスチャットの通り道（voice.js）
    this.wire(peer);
    await pc.setLocalDescription(await pc.createOffer());
    await waitIce(pc);
    let gid;
    try { gid = (await this.api('join', { code, offer: await packSdp(pc.localDescription), name: this.name() })).gid; }
    catch (e) { this.dropPeer('host'); this.status = ''; throw new Error(e.message === 'room' ? 'その部屋はない' : e.message === 'full' ? '満員' : 'つなげなかった'); }
    this.role = 'guest'; this.code = code;
    // ホストの返事を待つ（最大 40 秒）
    for (let k = 0; k < 40 && this.role === 'guest'; k++) {
      await new Promise((ok) => setTimeout(ok, 1000));
      const a = await this.api('get', { code, gid }).catch(() => ({}));
      if (a.sdp) { await pc.setRemoteDescription(await unpackSdp(a.sdp)); this.status = `部屋 ${code} につないでいます…（あと少し）`; if (this.onChange) this.onChange(); break; }
    }
    // つながるまで待つ（最大 15 秒）
    for (let k = 0; k < 30; k++) {
      if (peer.dr.readyState === 'open') { this.status = `部屋 ${code}`; this.say(`部屋 ${code} に入った`); if (this.onChange) this.onChange(); return; }
      await new Promise((ok) => setTimeout(ok, 500));
    }
    this.leave(true);
    throw new Error('つなげなかった（回線の種類によってはつながらないことがある）');
  }
  leave(quiet) {
    if (!this.role) return;
    this.broadcast({ t: 'bye', id: this.id }, true);
    if (this.role === 'host' && this.token) this.api('close', { code: this.code, token: this.token }).catch(() => {});
    for (const k of [...this.peers.keys()]) this.dropPeer(k);
    for (const id of [...this.remotes.keys()]) this.removeRemote(id);
    this.world.clear(); this.sync.clear(); this.voice.clear();
    this.cfg = { ...CFG_DEF };
    this.role = null; this.code = null; this.token = null; this.status = '';
    if (!quiet) this.say('オンラインを抜けた');
  }

  // ---------------------------------------------------------------- ピア
  addPeer(key, pc) {
    const peer = { key, pc, dc: null, dr: null, id: null };
    this.peers.set(key, peer);
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
        setTimeout(() => { if (pc.connectionState !== 'connected') this.peerGone(key); }, pc.connectionState === 'disconnected' ? 4000 : 0);
      }
    });
    return peer;
  }
  wire(peer) {
    const hook = (ch) => {
      ch.binaryType = 'arraybuffer'; ch.onmessage = (ev) => { if (typeof ev.data !== 'string') { if (this.role === 'guest' && peer.key === 'host' && this.hostId) this.world.onBin(this.hostId, ev.data); return; } let m; try { m = JSON.parse(ev.data); } catch { return; } this.recv(peer, m); };
      if (ch.label === 'r') ch.onopen = () => this.sendTo(peer, this.hello(), true);
    };
    if (peer.dc) hook(peer.dc);
    if (peer.dr) hook(peer.dr);
    peer.pc.ondatachannel = (ev) => { if (ev.channel.label === 's') peer.dc = ev.channel; else peer.dr = ev.channel; hook(ev.channel); };
  }
  dropPeer(key) {
    const p = this.peers.get(key);
    if (!p) return;
    try { p.pc.close(); } catch { /* 閉じている */ }
    this.peers.delete(key);
  }
  peerGone(key) {
    const p = this.peers.get(key);
    if (!p) return;
    this.dropPeer(key);
    if (this.role === 'guest') { this.say('ホストとの接続が切れた'); this.leave(true); this.GM.toast('オンライン: ホストとの接続が切れた', 3); return; }
    if (p.id) { this.relay(p, { t: 'bye', id: p.id }); this.removeRemote(p.id); }
  }
  hello() { return { t: 'h', id: this.id, name: this.name(), look: this.GM.CS.look, host: this.role === 'host' ? 1 : 0, v: VER }; }
  // s: 文字にした m（何人にも送るとき、1 回だけ作る）
  sendTo(peer, m, reliable, s) {
    const ch = reliable ? peer.dr : peer.dc || peer.dr;
    if (!ch || ch.readyState !== 'open') return;
    if (!reliable && ch.bufferedAmount > 48000) return; // 回線が詰まっている: 位置は次の新しい物だけ送る（古い物をためると、ずっと遅れて見える）
    try { ch.send(m instanceof ArrayBuffer ? m : s || JSON.stringify(m)); } catch { /* いっぱい */ }
  }
  broadcast(m, reliable, skip = null) { if (!this.peers.size) return; const s = JSON.stringify(m); for (const p of this.peers.values()) if (p !== skip) this.sendTo(p, m, reliable, s); }
  // ホスト: ある人から来たものを、ほかの人へ
  relay(from, m, reliable = true) { if (this.role === 'host' && this.peers.size > 1) this.broadcast(m, reliable, from); }

  // ---------------------------------------------------------------- ホストの見回り（新しく来た人に答える）
  async pollHost() {
    if (this.role !== 'host' || this.polling) return;
    this.polling = true;
    try {
      const r = await this.api('poll', { code: this.code, token: this.token, n: this.count });
      for (const o of r.offers || []) this.answer(o).catch(() => {});
    } catch (e) { if (e.message === 'room') { this.say('部屋が消えた'); this.leave(true); } }
    this.polling = false;
  }
  async answer(o) {
    if (this.peers.size >= this.cfg.max - 1) return; // 最大人数（サーバー設定）
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const peer = this.addPeer(o.g, pc);
    this.wire(peer);
    await pc.setRemoteDescription(await unpackSdp(o.o));
    openVoiceSlots(pc);
    await pc.setLocalDescription(await pc.createAnswer());
    await waitIce(pc);
    await this.api('answer', { code: this.code, token: this.token, gid: o.g, sdp: await packSdp(pc.localDescription) });
    setTimeout(() => { if (this.peers.get(o.g) === peer && !peer.id) this.dropPeer(o.g); }, 30000); // つながらなかった
  }

  // ---------------------------------------------------------------- 受け取り
  recv(peer, m) {
    const GM = this.GM;
    if (!m || typeof m !== 'object') return;
    if (m.t === 'h') {
      if (typeof m.id !== 'string') return;
      if (this.role === 'host' && !peer.id) {
        peer.id = m.id;
        // 新しい人に、いまいる人たちと時刻を教える
        this.sendTo(peer, this.hello(), true);
        for (const r of this.remotes.values()) this.sendTo(peer, { t: 'h', id: r.id, name: r.name, look: r.look, v: r.ver }, true);
        this.sendTo(peer, { t: 'w', hour: GM.hour }, true);
        this.sync.welcome(peer); // 時刻・天気・電車・壊れた物（参加者は自分の世界を片づけてから合わせる）
        this.sendTo(peer, { t: 'cfg', c: this.cfg }, true); // サーバー設定
      }
      if (this.role === 'guest' && m.host === 1) this.hostId = m.id; // サーバー（ホスト）の ID: 車・人はここが持つ
      const known = this.remotes.has(m.id);
      const r = this.remote(m.id);
      r.ver = typeof m.v === 'string' ? m.v.slice(0, 12) : '';
      if (!known && VER && r.ver !== VER) setTimeout(() => { const s = `${r.name} とゲームの版がちがう。2 人ともページを読み込み直すと直る`; this.say(s); GM.toast(s, 6); }, 3000); // 開きっぱなしの古い画面: 新しい動きが伝わらない
      r.name = cleanName(m.name); r.look = safeLook(m.look);
      r.person = makePerson(r.look); r.person.look = r.look;
      if (r.tag) r.tag.textContent = r.name;
      if (!known) { this.say(`${r.name} が来た`); GM.toast(`オンライン: ${r.name} が来た`, 2.5); }
      this.relay(peer, m);
      return;
    }
    if (m.t === 's') { const r = this.remotes.get(m.id); if (r) this.applyState(r, m); this.relay(peer, m, false); return; }
    if (m.t === 'md') { const r = this.remotes.get(m.id); if (r && Number.isFinite(m.h)) { if (!r.mdL || r.mdL.h !== m.h) r.mdL = { h: m.h, md: cleanMods(m.md) }; } this.relay(peer, m, true); return; }
    if (m.t === 'bye') { const r = this.remotes.get(m.id); if (r) { this.say(`${r.name} が抜けた`); GM.toast(`オンライン: ${r.name} が抜けた`, 2.5); this.removeRemote(m.id); } this.relay(peer, m); return; }
    if (m.t === 'c') { const r = this.remotes.get(m.id); const text = String(m.text || '').slice(0, 80); if (r && text) { this.say(`${r.name}: ${text}`); GM.toast(`${r.name}: ${text}`, 4); } this.relay(peer, m); return; }
    if (m.t === 'f') { // 撃った（弾の線・発砲炎・音だけ）
      const a = m.a, b = m.b, A = GM.arms;
      if (Array.isArray(a) && Array.isArray(b) && a.length === 3 && b.length === 3 && [...a, ...b].every(Number.isFinite) && this.remotes.has(m.id)) {
        const va = new V(a[0], a[1], a[2]), vb = new V(b[0], b[1], b[2]);
        GM.peds.alarm(va, 48, 1);
        if (va.distanceTo(GM.focusPos()) < 260) { A.tracer(va, vb, 1); A.muzzleFx(va, vb.clone().sub(va).normalize()); A.sound(typeof m.w === 'string' && WEAPONS[m.w] && WEAPONS[m.w].gun ? m.w : 'pistol', va, 0.8); }
      }
      this.relay(peer, m, false);
      return;
    }
    // ホストからだけ受けるもの（ほかの参加者が送ってきても聞かない・中継しない）
    if (m.t === 'cfg' || m.t === 'kick' || m.t === 'wr') {
      if (this.role !== 'guest' || peer.key !== 'host') return;
      if (m.t === 'cfg') { const first = !this.cfgGot; this.cfgGot = true; this.cfg = cleanCfg(m.c); this.applyCfg(); if (!first) GM.toast('オンライン: ホストがサーバー設定を変えた', 2.5); if (this.onChange) this.onChange(); }
      else if (m.t === 'kick') { this.leave(true); this.say('ホストに部屋から出された'); GM.toast('オンライン: ホストに部屋から出された', 4); }
      else { this.sync.worldReset(); GM.toast('ホストがワールドをリセットした', 3); }
      return;
    }
    if (m.t === 'vm') { if (this.role === 'guest' && peer.key === 'host') this.voice.onMap(m.m); return; } // ボイスチャット: どの通り道がだれの声か
    if (m.t === 'n') { this.world.onState(m); this.relay(peer, m, !!(m.gc || m.gp)); return; }
    if (NetSync.TYPES.has(m.t)) {
      if (!m.to || m.to === this.id) this.sync.onMsg(m);
      if (m.to !== this.id && m.t !== 'wj' && m.t !== 'bkl' && m.t !== 'ws') this.relay(peer, m, m.t !== 'm');
      return;
    }
    if (m.t === 'g' || m.t === 'nh' || m.t === 'nk' || m.t === 'ch' || m.t === 'hh' || m.t === 'tk' || m.t === 'tn') { this.world.onMsg(m); if (m.t === 'g' || m.to !== this.id) this.relay(peer, m); return; }
    if (m.t === 'x') { // 撃たれた・殴られた
      if (m.to === this.id) this.gotHit(m);
      else this.relay(peer, m);
      return;
    }
    if (m.t === 'k') { // だれかがたおされた
      const a = m.by === this.id ? this.name() : this.remotes.get(m.by)?.name, b = this.remotes.get(m.id)?.name;
      if (b) { this.say(`${a || '?'} が ${b} をたおした`); GM.toast(`${a || '?'} が ${b} をたおした`, 3); }
      if (m.by === this.id) GM.reward(300, `${b || '相手'}をたおした`);
      this.relay(peer, m);
      return;
    }
    if (m.t === 'w' && this.role === 'guest' && Number.isFinite(m.hour)) {
      if (Math.abs(((GM.hour - m.hour + 36) % 24) - 12) > 0.25) { GM.hour = m.hour % 24; GM.envDirty(); } // 15 分以上ずれていたらホストに合わせる
    }
  }
  gotHit(m) {
    const GM = this.GM, P = GM.P, r = this.remotes.get(m.from);
    if (!r || P.dead || this.cfg.pvp === false) return; // 撃ち合いなし（サーバー設定）
    const one = m.one === 1 && this.cfg.cheats !== false; // パンチ一撃（チート）: 乗り物ごと・防弾チョッキの上からでも 1 発
    const dmg = one ? 99999 : clamp(Number(m.dmg) || 0, 0, 200);
    this.lastHit = { id: m.from, t: GM.time };
    if (one && P.car) { if (P.car.boat || P.car.bicycle) GM.damagePlayer(dmg, { from: r.pos.clone() }); else GM.explodeCar(P.car, false); }
    else if (P.car && (m.car || !P.car.bike)) GM.hurtCar(P.car, dmg * 1.6, false);
    else if (P.car) GM.damagePlayer(dmg, { from: r.pos.clone() }); // バイク・自転車は乗り手に当たる
    else if (!P.car) {
      GM.damagePlayer(dmg, { from: r.pos.clone() });
      if (m.melee && P.ragT <= 0) GM.knockPlayer(new V(P.pos.x - r.pos.x, 0, P.pos.z - r.pos.z).normalize(), 2.5, 1);
    }
  }
  remote(id) {
    let r = this.remotes.get(id);
    if (r) return r;
    r = { id, name: '…', look: safeLook(null), person: null, pos: new V(), tgt: new V(), vel: new V(), yaw: 0, tyaw: 0, st: null, seen: 0, car: null, carKey: '', tag: null, blip: true };
    r.person = makePerson(r.look);
    this.remotes.set(id, r);
    return r;
  }
  removeRemote(id) {
    const r = this.remotes.get(id);
    if (!r) return;
    this.dropCar(r);
    if (r.canopy) { r.canopy.dispose(); r.canopy = null; }
    this.world.late.drop(id); this.world.dropOwner(id); this.sync.dropOwner(id);
    if (r.tag) r.tag.remove();
    this.remotes.delete(id);
    if (this.onChange) this.onChange();
  }
  applyState(r, m) {
    const ok = [m.x, m.y, m.z, m.yaw].every(Number.isFinite);
    if (!ok) return;
    // 追いこされて遅れて届いた古い位置は使わない（入り直した人は番号が大きく戻るので受ける）
    if (Number.isFinite(m.q)) { if (r.sq !== undefined && m.q <= r.sq && r.sq - m.q < 200) return; r.sq = m.q; }
    const first = r.seen === 0;
    // 自分の車に乗ってきた・降りた
    const was = r.st && r.st.pass === this.id, now = m.pass === this.id;
    if (now && !was) this.GM.toast(`${r.name} が乗ってきた`, 2.5); else if (was && !now) this.GM.toast(`${r.name} が降りた`, 2);
    r.tgt.set(m.x, m.y, m.z); r.tyaw = m.yaw;
    r.vel.set(Number(m.vx) || 0, Number(m.vy) || 0, Number(m.vz) || 0);
    if (first || r.pos.distanceTo(r.tgt) > 25) { r.pos.copy(r.tgt); r.yaw = r.tyaw; }
    if (m.rp !== undefined && !(Array.isArray(m.rp) && m.rp.length === 51 && m.rp.every((v) => Number.isFinite(v) && Math.abs(v) < 60))) delete m.rp; // ラグドールの形
    if (m.ra !== undefined && m.ra !== 1) delete m.ra; // 車内ラジオがオン（助手席の人も同じ曲を鳴らす）
    if (this.role === 'guest' && Number.isFinite(m.rt) && this.GM.radio) this.GM.radio.syncTo(m.rt); // ラジオの時計はホストに合わせる
    r.st = m; r.seen = this.GM.time; r.age = this.world.late.of(r.id, m.T);
  }

  // ---------------------------------------------------------------- 毎フレーム
  update(dt) {
    if (!this.role) return;
    const GM = this.GM, P = GM.P;
    // 自分の状態を送る
    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 1 / SEND_HZ;
      const s = this.myState(); s.q = this.sq = (this.sq || 0) + 1; s.T = Math.round(performance.now());
      if (this.role === 'host') this.broadcast(s, false); else { const h = this.peers.get('host'); if (h) this.sendTo(h, s, false); }
    }
    if (this.role === 'host') {
      this.pollT -= dt; if (this.pollT <= 0) { this.pollT = 2.5; this.pollHost(); }
      // 時刻・天気・電車は netsync.js が 2 秒ごとに配る
    }
    // たおされた: 最後に撃ってきた相手（5 秒以内）を知らせる
    if (P.dead && !this.deadSent) {
      this.deadSent = true;
      if (this.lastHit && GM.time - this.lastHit.t < 5) this.broadcast({ t: 'k', id: this.id, by: this.lastHit.id }, true);
    }
    if (!P.dead) this.deadSent = false;
    // 相手を動かす（届いた位置へなめらかに。少し先を読む）
    for (const r of this.remotes.values()) {
      r.age = (r.age || 0) + dt;
      if (!r.st) continue;
      if (GM.time - r.seen > 8) continue;
      const ex = Math.min(r.age, 0.25);
      const tx = r.tgt.x + r.vel.x * ex, ty = r.tgt.y + r.vel.y * ex, tz = r.tgt.z + r.vel.z * ex;
      const k = 1 - Math.exp(-14 * dt);
      r.pos.x += (tx - r.pos.x) * k; r.pos.y += (ty - r.pos.y) * k; r.pos.z += (tz - r.pos.z) * k;
      let dy = r.tyaw - r.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); r.yaw += dy * k;
      this.syncCar(r, dt);
    }
    this.world.update(dt);
    this.sync.update(dt);
    try { this.voice.update(dt); } catch (e) { if (!this.vErr) { this.vErr = 1; console.error(e); } } // ボイスチャットがこけてもゲームは止めない
  }
  myState() {
    const GM = this.GM, P = GM.P, ps = P.person;
    const m = { t: 's', id: this.id };
    const c = P.car;
    if (c) {
      const b = c.body;
      m.x = b.pos.x; m.y = b.pos.y; m.z = b.pos.z; m.vx = b.v.x; m.vy = b.v.y; m.vz = b.v.z;
      m.yaw = Math.atan2(b.ax[2].x, b.ax[2].z);
      m.car = c.type; m.col = c.color; m.q = [b.q.x, b.q.y, b.q.z, b.q.w].map((v) => Math.round(v * 1e4) / 1e4);
      if (c.board) m.sk = c.pack(); // スケボーの技の見た目
      if (c.bike) { m.lean = c.lean || 0; m.wh = c.wheelie || 0; }
      const sv = svcKind(c); if (sv) m.sv = sv; // パトカー・救急車（ほかの人の画面でもランプと塗り分けを付ける）
      if (c._pc) { const b = condBits(c); if (b) m.cb = b; } // 条件で動く自由パーツ
      if (c.mods) this.modState(c, m); // 改造（tuning.js）
      if (c.health < 450) m.hp = Math.round(c.health); // 煙・火（ほかの人の画面にも）
      if (c.burnT > 0) m.bu = 1;
      if (c.rocketOn > 0.05) m.rk = Math.round(c.rocketOn * 100) / 100; // ロケットの炎
      const M = c.model; if (M && M.turret) m.tk = [Math.round(M.turret.rotation.y * 1000) / 1000, Math.round(M.gun.rotation.x * 1000) / 1000, Math.round(M.barrel.position.z * 100) / 100];
    } else {
      const p = P.mech ? P.mech.pos : P.pos;
      m.x = p.x; m.y = p.y; m.z = p.z; m.vx = P.vel.x; m.vy = P.vel.y; m.vz = P.vel.z; m.yaw = P.yaw;
      m.sp = Math.round((ps.speed || 0) * 100) / 100; m.air = ps.air ? 1 : 0; m.cr = Math.round((ps.crouch || 0) * 100) / 100;
      m.aim = Math.round((ps.aim || 0) * 100) / 100; m.gun = ps.gun || 0; m.ap = Math.round((ps.aimPitch || 0) * 100) / 100;
      m.lie = Math.round((ps.lie || 0) * 100) / 100; m.pu = Math.round((ps.punch || 0) * 100) / 100; m.ch = P.chute ? 1 : 0; if (ps.swim > 0) { m.sw = Math.round(ps.swim * 100) / 100; m.swp = Math.round((ps.swimP || 0) * 100) / 100; } if (ps.climb > 0) { m.cl = Math.round(ps.climb * 100) / 100; m.clh = Math.round((ps.climbH || 1.5) * 10) / 10; } if (ps.ladder) m.ld = Math.round(ps.ladY * 100) / 100; if (P.climb && P.climb.lift && GM.tower.ride && GM.tower.ride.st === 'go') m.lf = 1; if (P.chute) m.ct = Math.round((P.chuteTurn || 0) * 100) / 100;
      if (P.em) m.em = [EMOTE_N[P.em.id], Math.round(P.em.t * 100) / 100];
      const tag = this.GM.interiors && this.GM.interiors.netTag(); if (tag) m.in = tag; // 建物の中（ほかの人の画面にも部屋を作る）
      const ar = this.GM.airways && this.GM.airways.netTag(); if (ar) m.ar = ar; // 旅客機の中（機体の番号と機内の位置）
      const rl = this.GM.rail && this.GM.rail.netTag(); if (rl) m.rl = rl; // 電車の中
      if (P.mech) m.mech = P.mech.isMs ? 10 + MS_KEYS.indexOf(P.mech.msk) : P.mech.isF91 ? 3 : P.mech.isRaf ? 2 : 1; // ジムに乗っている（人は描かない。ジムは netsync.js が送る）
    }
    for (const k of ['x', 'y', 'z']) m[k] = Math.round(m[k] * 100) / 100;
    for (const k of ['vx', 'vy', 'vz']) m[k] = Math.round(m[k] * 10) / 10;
    m.yaw = Math.round(m.yaw * 1000) / 1000;
    if (P.pass) m.pass = P.pass.id; // ほかの人の車の助手席（描かない・当たらない）
    if (P.dead && !P.busted && P.person.rag) {
      m.dead = 1; // たおれた: ほかの人の画面でも体が崩れ落ちる（ラグドール）
      // 崩れた体の形（17 点。自分の位置からのずれ）。ほかの人の画面も同じ倒れ方になる
      const R = P.person.rag;
      if (R.ready && R.p && R.p.length === 17) { const a = m.rp = []; for (const p of R.p) a.push(Math.round((p.x - m.x) * 100) / 100, Math.round((p.y - m.y) * 100) / 100, Math.round((p.z - m.z) * 100) / 100); }
    }
    const R = this.GM.radio;
    if (R && R.on && this.GM.hasRadio(P.car)) m.ra = 1; // 車内ラジオがオン
    if (R && this.role === 'host') m.rt = Math.round(R.clock() * 10) / 10; // ラジオの時計（参加者が合わせる。全員同じ曲の同じところ）
    if (this.voice.talking) m.vo = 1; // マイクを入れている（ホストが声を中継する）
    return m;
  }
  // 改造の中身: 小さければ位置と一緒に、自由パーツやステッカーで大きいときは番号だけを位置に付け、中身は確実に届く方で変わったときと 4 秒ごとに送る
  modState(c, m) {
    const A = this._ms || (this._ms = {});
    if (A.mods !== c.mods) { A.mods = c.mods; A.pk = packMods(c.mods); const s = JSON.stringify(A.pk); A.h = 0; if (s.length > 260) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; A.h = h || 1; A.t = -9; } }
    if (!A.h) { m.md = A.pk; return; }
    m.mh = A.h; const t = performance.now() / 1000, n = this.peers.size; if (t - A.t > 4 || n !== A.n) { A.t = t; A.n = n; this.broadcast({ t: 'md', id: this.id, h: A.h, md: A.pk }, true); }
  }
  // 相手の乗り物（物理なしの見た目だけ）
  syncCar(r, dt) {
    const s = r.st; // 大きい改造（番号だけ来る）は、中身が届くまで前のまま
    if (s.mh) { if (r.mdL && r.mdL.h === s.mh) r.mdC = r.mdL.md; else if (r.mdCar !== s.car) r.mdC = null; r.mdS = 0; } else if (s.md !== r.mdS) { r.mdS = s.md; r.mdC = cleanMods(s.md); }
    r.mdCar = s.car; if (r.mdKo !== r.mdC) { r.mdKo = r.mdC; r.mdK = modsKey(r.mdC); }
    const md = s.car ? r.mdC : null, sv = s.sv === 1 || s.sv === 2 ? s.sv : 0, key = s.car ? `${s.car}:${s.col}:${sv}:${md ? r.mdK : ''}` : '';
    if (key !== r.carKey) {
      this.dropCar(r);
      r.carKey = key;
      if (s.car) {
        const GM = this.GM, col = Number.isFinite(s.col) ? s.col : 0x888888;
        try {
          if (RIDES[s.car]) r.car = makeRide(s.car, col, GM.scene);
          else if (BOATS[s.car]) r.car = new Boat(s.car, col, GM.scene);
          else if (CARS[s.car]) r.car = new Vehicle(s.car, CARS[s.car], { color: col, scene: GM.scene, plateTex: GM.M.plateTex });
        } catch { r.car = null; }
        // 物理に入れる: 自分では動かないが、当たりは本物の重さで解く（受けた力は持ち主へ送る: netsync.js）
        if (r.car) dressCar(GM, r.car, sv, col);
        if (r.car && md) applyMods(r.car, md);
        if (r.car) { r.car.remote = true; r.car.netOwner = r; r.car.body.setKinematic(true); r.car.body.netOwnerId = r.id; GM.world.add(r.car.body); }
      }
    }
    const c = r.car;
    if (!c) return;
    const b = c.body; c._cb = Number.isFinite(s.cb) ? s.cb | 0 : 0;
    b.pos.copy(r.pos);
    if (Array.isArray(s.q) && s.q.every(Number.isFinite)) { const q = new THREE.Quaternion(s.q[0], s.q[1], s.q[2], s.q[3]).normalize(); b.q.slerp(q, 1 - Math.exp(-14 * dt)); }
    b.prevPos.copy(b.pos); b.prevQ.copy(b.q); b.updateDerived();
    b.v.copy(r.vel); b.w.set(0, 0, 0);
    c.speed = r.vel.length();
    if (c.heli) { c.rotorK = 1; c.rotA = (c.rotA || 0) + 44 * dt; c.tailA = (c.tailA || 0) + 130 * dt; }
    if (c.jet) { c.thr = 0.8; c.time = (c.time || 0) + dt; } // 戦闘機の炎
    // 傷んだ車の煙・火、ロケットの炎
    const GM = this.GM, hp = Number(s.hp);
    c.health = Number.isFinite(hp) ? clamp(hp, 0, 1000) : 1000; c.burnT = s.bu ? 1 : 0;
    if (c.health < 450 && (b.pos.x - GM.camera.position.x) ** 2 + (b.pos.z - GM.camera.position.z) ** 2 < 200 * 200) GM.effects.damageFx(c, dt);
    if (c.spec.rocket && GM.toys) GM.toys.rocketFx(c, clamp(Number(s.rk) || 0, 0, 1), dt);
    if (c.bike) { c.lean = Number(s.lean) || 0; c.spinA = (c.spinA || 0) + c.speed / 0.33 * dt; c.pedalA = (c.pedalA || 0) + c.speed * dt * 0.9; if (c.board) c.unpack(s.sk, dt); }
    for (const w of c.wheels || []) { w.omega = c.speed / (w.R || 0.35); w.angle = (w.angle || 0) + w.omega * dt; w.contact = true; w.comp = w.rest * 0.5; w.steer = 0; }
    tankPose(c, s.tk, dt);
    try { c.syncVisual(1); } catch { /* 見た目だけ */ }
  }
  dropCar(r) { if (r.car) { this.GM.world.remove(r.car.body); try { r.car.dispose(); } catch { /* 消えている */ } r.car = null; } r.carKey = ''; }

  // 人を描く（main.js の crowd に足す）。乗り物に乗っているときは描かない（バイクは乗り手を出す）
  draw(crowd, dt, camera, box) {
    if (!this.role) return;
    if (!this.tags) { this.tags = document.createElement('div'); this.tags.className = 'oc-nettags'; box.appendChild(this.tags); }
    const W = box.clientWidth, H = box.clientHeight, _v = this._v || (this._v = new V());
    for (const r of this.remotes.values()) {
      const s = r.st;
      let show = !!s && this.GM.time - r.seen < 8;
      const ps = r.person;
      if (s && (s.car || s.mech || s.pass || s.dead)) ps.em = ''; // 乗った・倒れた: 動作はやめる
      // たおれた: 自分の画面でも物理で崩れ落ちる（ragdoll.js。持ち主の画面と同じ作り）。生き返ったら消す
      if (show && s.dead && !s.car && !s.mech && !s.pass) {
        if (!ps.rag) {
          ps.x = r.pos.x; ps.y = r.pos.y; ps.z = r.pos.z; ps.yaw = r.yaw; ps.sit = 0; ps.bike = 0; ps.chute = 0; ps.air = 0; ps.speed = 0;
          const push = new V(-Math.sin(r.yaw), 0, -Math.cos(r.yaw)).multiplyScalar(1.6 + Math.random() * 0.8);
          const vel = r.vel ? new V(r.vel.x, Math.max(0, r.vel.y), r.vel.z) : new V();
          if (vel.length() > 14) vel.setLength(14);
          const ch = this.GM.chunks;
          const wl = this.GM.world;
          ps.rag = { ready: false, vel, push, ground: (x, z, y) => floorAt(x, z, y), query: (a, b, c, d, e, f, cb) => ch.queryStatics(a, b, c, d, e, f, cb),
            bodies: (a, b, c, d, e, f, cb) => { for (const x of wl.bodies) if (x.max.x > a && x.min.x < d && x.max.y > b && x.min.y < e && x.max.z > c && x.min.z < f) cb(x); } };
        }
        // 持ち主の画面の倒れ方が届いたら、それに合わせる（届くまでは自分の画面で物理）
        if (s.rp) {
          const R = ps.rag, T = R.tgt || (R.tgt = Array.from({ length: 17 }, () => new V()));
          for (let i = 0; i < 17; i++) T[i].set(s.x + s.rp[i * 3], s.y + s.rp[i * 3 + 1], s.z + s.rp[i * 3 + 2]);
        }
        stepAnim(ps, dt);
        crowd.add(ps);
      } else if (ps.rag) { this.GM.leaveCorpse(ps, r); ps.rag = null; } // 生き返った: 体はしばらく残る（持ち主の 'cp' が届くまでの仮の体）
      if (show && s.dead && !s.car && !s.mech && !s.pass) { /* 上で描いた */ }
      else if (show && !s.mech && !s.pass && (!s.car || (r.car && (r.car.bike || isOpen(r.car))))) {
        if (s.car && r.car && r.car.bike) { r.car.riderPose(ps); }
        else if (s.car && r.car) sitIn(ps, r.car);
        else {
          ps.x = r.pos.x; ps.y = r.pos.y; ps.z = r.pos.z; ps.yaw = r.yaw;
          ps.sit = 0; ps.bike = 0; ps.chute = s.ch ? 1 : 0; ps._roll = s.ch ? clamp(Number(s.ct) || 0, -1, 1) * 0.3 : 0;
          ps.speed = Number(s.sp) || 0; ps.air = s.air ? 1 : 0; ps.crouch = Number(s.cr) || 0;
          ps.aim = Number(s.aim) || 0; ps.gun = Number(s.gun) || 0; ps.aimPitch = Number(s.ap) || 0;
          ps.lie = Number(s.lie) || 0; ps.punch = Number(s.pu) || 0; ps.swim = clamp(Number(s.sw) || 0, 0, 1); ps.swimP = clamp(Number(s.swp) || 0, -1.5, 1.5);
          ps.climb = clamp(Number(s.cl) || 0, 0, 1); ps.climbH = clamp(Number(s.clh) || 1.5, 0.3, 2.6); // よじ登り
          ps.ladder = Number.isFinite(s.ld) ? 1 : 0; if (ps.ladder) ps.ladY = clamp(s.ld + (ps.y - (Number(s.y) || 0)), -2, 400); // 梯子
          { const e = Array.isArray(s.em) && EMOTES[s.em[0]]; ps.em = e ? e.id : ''; if (e) ps.emT = clamp(Number(s.em[1]) || 0, 0, 1e5) + (r.age || 0); } // エモート
          if (s.ar && this.GM.airways) this.GM.airways.remotePlace(s.ar, ps); // 旅客機の中: 自分の画面の同じ機体に置く
          if (s.rl && this.GM.rail) this.GM.rail.remotePlace(s.rl, ps, r.pos); // 電車の中
        }
        stepAnim(ps, dt);
        crowd.add(ps);
      }
      if (r.car) r.car.model.group.visible = show && !!s.car;
      // パラシュートの傘（根元は両手）
      const chOn = !!(show && s.ch && !s.car && !s.mech && !s.pass && !s.dead);
      if (chOn || r.canopy) { r.canopy ||= new Canopy(this.GM.scene); r.canopy.draw(chOn, ps, r.pos.x, r.pos.y, r.pos.z, r.yaw, clamp(Number(s.ct) || 0, -1, 1) * 0.35, dt); }
      // 名前（頭の上）
      if (!r.tag) { r.tag = document.createElement('div'); r.tag.className = 'oc-nettag'; r.tag.textContent = r.name; this.tags.appendChild(r.tag); }
      let vis = false;
      if (show) {
        _v.set(r.pos.x, r.pos.y + (s.mech ? (s.mech === 2 ? 40 : s.mech === 3 ? 17.5 : MS_KEYS[s.mech - 10] ? MS_INFO[MS_KEYS[s.mech - 10]].h + 2 : 19.5) : s.car ? 2.6 : s.pass ? 3.2 : 2.15), r.pos.z);
        const d = _v.distanceTo(camera.position);
        _v.project(camera);
        if (_v.z < 1 && d < 220 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1) {
          vis = true;
          r.tag.style.transform = `translate(${((_v.x + 1) / 2 * W).toFixed(1)}px, ${((1 - _v.y) / 2 * H).toFixed(1)}px) translate(-50%, -100%)`;
          r.tag.style.opacity = String(clamp(1.3 - d / 180, 0.35, 1));
        }
      }
      r.tag.style.display = vis ? '' : 'none';
      r.tag.classList.toggle('talk', !!r.talk); // 話している
    }
    // 自分のマイク
    const VC = this.voice;
    if (!this.micEl) { this.micEl = document.createElement('div'); this.micEl.className = 'oc-netmic'; this.tags.appendChild(this.micEl); }
    this.micEl.style.display = VC.on ? '' : 'none';
    if (VC.on) { const t = VC.muted ? '🎤 ミュート中' : '🎤'; if (this.micEl.textContent !== t) this.micEl.textContent = t; this.micEl.classList.toggle('talk', VC.level > 0.02); this.micEl.classList.toggle('mute', VC.muted); }
    if (this.tags) this.tags.style.display = '';
    this.world.draw(crowd, dt, camera);
  }

  // ---------------------------------------------------------------- 当たり（weapons.js の ray から）
  // 線分 o + d*t で当たる相手（歩いている人は円柱、乗り物は球）
  rayHit(o, d, best, tmin) {
    let hit = null;
    const dxz = d.x * d.x + d.z * d.z;
    for (const r of this.remotes.values()) {
      const s = r.st;
      if (!s || s.mech || s.pass || this.cfg.pvp === false || this.GM.time - r.seen > 3) continue; // ジムに乗っている人はジム（netsync.js）で、助手席の人は運転している人の車で当たる
      if (s.car) {
        if (r.car && r.car.air) { // 飛行機: 胴体・翼の形で調べる
          const b = r.car.body;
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
            if (ok && t0 > tmin && t0 < best) { best = t0; hit = { kind: 'remote', t: t0, obj: r, car: true }; }
          }
          continue;
        }
        const rad = s.car === 'heli' ? 2.6 : RIDES[s.car] ? 1 : 2.1;
        const qx = r.pos.x - o.x, qy = r.pos.y - o.y, qz = r.pos.z - o.z, along = qx * d.x + qy * d.y + qz * d.z;
        if (along < tmin || along > best) continue;
        const perp2 = qx * qx + qy * qy + qz * qz - along * along;
        if (perp2 > rad * rad) continue;
        const t = along - Math.sqrt(rad * rad - perp2);
        if (t > tmin && t < best) { best = t; hit = { kind: 'remote', t, obj: r, car: !RIDES[s.car] || s.car === 'heli' }; }
        continue;
      }
      if (dxz < 1e-6) continue;
      const lying = (Number(s.lie) || 0) > 0.5;
      const t0 = ((r.pos.x - o.x) * d.x + (r.pos.z - o.z) * d.z) / dxz;
      if (t0 < tmin || t0 > best + 1) continue;
      const cx = o.x + d.x * t0 - r.pos.x, cz = o.z + d.z * t0 - r.pos.z, h2 = cx * cx + cz * cz, rr = lying ? 0.7 : 0.35;
      if (h2 > rr * rr) continue;
      const t = t0 - Math.sqrt(rr * rr - h2) / Math.sqrt(dxz);
      const y = o.y + d.y * Math.max(t, t0 * 0.5 + t * 0.5) - r.pos.y;
      if (lying ? (y < -0.1 || y > 0.6) : (y < 0 || y > 1.85)) continue;
      if (t < best && t > tmin) { best = t; hit = { kind: 'remote', t, obj: r, head: !lying && y > 1.52 }; }
    }
    const h2 = this.world.rayHit(o, d, best, tmin);
    return h2 || hit;
  }
  // ---------------------------------------------------------------- サーバー設定（ホスト）
  setCfg(k, v) {
    if (this.role !== 'host') return;
    this.cfg = cleanCfg({ ...this.cfg, [k]: v });
    this.GM.CS.srvCfg = { ...this.cfg }; this.GM.save();
    this.applyCfg();
    this.broadcast({ t: 'cfg', c: this.cfg }, true);
  }
  applyCfg() {
    const GM = this.GM, c = this.cfg;
    if (c.police === false && GM.police.level > 0) GM.police.clear(null);
    if (this.role === 'host') {
      if (c.weather !== 'auto') { GM.setWeather(c.weather); GM.weather.nextT = 1e9; }
      else if (GM.weather.nextT > 1e8) GM.weather.nextT = 30 + Math.random() * 60;
    }
  }
  // ホスト: 参加者を部屋から出す
  kick(id) {
    if (this.role !== 'host') return;
    for (const [k, p] of this.peers) if (p.id === id) {
      this.sendTo(p, { t: 'kick' }, true);
      const r = this.remotes.get(id);
      setTimeout(() => { this.peerGone(k); }, 400);
      if (r) this.say(`${r.name} を部屋から出した`);
    }
  }
  hit(r, dmg, opt = {}) {
    const m = { t: 'x', to: r.id, from: this.id, dmg: Math.round(dmg * (opt.head ? 2.2 : 1)), car: opt.car ? 1 : 0, melee: opt.melee ? 1 : 0 };
    if (opt.one) m.one = 1;
    if (this.role === 'host') { for (const p of this.peers.values()) if (p.id === r.id) this.sendTo(p, m, true); }
    else { const h = this.peers.get('host'); if (h) this.sendTo(h, m, true); }
  }
  shot(w, a, b) {
    const r2 = (v) => Math.round(v * 100) / 100;
    this.broadcast({ t: 'f', id: this.id, w, a: [r2(a.x), r2(a.y), r2(a.z)], b: [r2(b.x), r2(b.y), r2(b.z)] }, false);
  }
  chat(text) {
    text = String(text || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);
    if (!text || !this.role) return;
    this.broadcast({ t: 'c', id: this.id, text }, true);
    this.say(`${this.name()}: ${text}`);
  }
}
