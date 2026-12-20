// マシンバトル: 対戦（カメラ・操作・画面の表示・ルール・オンラインの同期）
// ホスト（ひとり用ならその画面）がシミュレーションを動かし、参加者はキーと照準を送って、姿勢と出来事を受け取る。
import * as THREE from 'three';
import { Sim, DT } from './sim.js';
import { makeStage, STAGES } from './stagedefs.js';
import { setupScene, buildStage, FX, MachineView, DebrisView } from './view.js';
import { Bot } from './bots.js';
import { PARTS, keysOf, keyName } from './partdefs.js';
import { v3, q4 } from './m3.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const MODES = {
  ffa: { name: '乱戦', desc: '全員が敵。たおした数で勝負', respawn: true },
  team: { name: 'チーム戦', desc: '赤と青に分かれてたおした数で勝負', respawn: true },
  duel: { name: '1対1', desc: '先に 3 ラウンド取ったほうの勝ち', respawn: false },
  ladder: { name: 'CPU 連戦', desc: 'ステージの CPU を全部たおせばクリア', respawn: false },
  test: { name: '試運転', desc: '的を相手に動かしてみる', respawn: true },
};
export const TEAM_COLORS = ['#ff6a5a', '#5ab0ff'];
const TEAM_NAMES = ['赤', '青'];
const R2 = (x) => Math.round(x * 100) / 100, R3 = (x) => Math.round(x * 1000) / 1000;
const fmtT = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

// ---------------------------------------------------------------- 音（とても小さな合成）
class Sound {
  constructor() {
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { this.ctx = null; }
    if (!this.ctx) return;
    this.out = this.ctx.createGain(); this.out.gain.value = 0.5; this.out.connect(this.ctx.destination);
    const n = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, n, n);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.last = {};
  }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  play(kind, vol = 1) {
    const c = this.ctx;
    if (!c || vol < 0.03) return;
    const now = c.currentTime;
    if (this.last[kind] && now - this.last[kind] < (kind === 'mg' ? 0.05 : 0.02)) return;
    this.last[kind] = now;
    const g = c.createGain(); g.connect(this.out);
    const src = (dur, type, f0, f1, q = 1) => {
      const s = c.createBufferSource(); s.buffer = this.noise;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, now); f.frequency.exponentialRampToValueAtTime(f1, now + dur); f.Q.value = q;
      s.connect(f); f.connect(g); s.start(now, Math.random() * 0.5, dur + 0.05);
    };
    const osc = (dur, type, f0, f1) => { const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(f1, now + dur); o.connect(g); o.start(now); o.stop(now + dur + 0.02); };
    const env = (a, dur) => { g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(a * vol, now + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, now + dur); };
    if (kind === 'mg') { env(0.35, 0.09); src(0.09, 'bandpass', 1800, 600, 0.8); }
    else if (kind === 'cannon') { env(0.9, 0.5); src(0.5, 'lowpass', 1400, 90); osc(0.3, 'sine', 120, 40); }
    else if (kind === 'laser') { env(0.25, 0.25); osc(0.25, 'sawtooth', 1800, 200); }
    else if (kind === 'missile' || kind === 'rocket') { env(0.4, 0.45); src(0.45, 'bandpass', 600, 2400, 0.7); }
    else if (kind === 'flamer') { env(0.12, 0.12); src(0.12, 'lowpass', 900, 500); }
    else if (kind === 'boom') { env(1, 1.2); src(1.2, 'lowpass', 900, 50); osc(0.6, 'sine', 80, 30); }
    else if (kind === 'break') { env(0.5, 0.35); src(0.35, 'bandpass', 2600, 500, 1.5); }
    else if (kind === 'hit') { env(0.25, 0.06); osc(0.06, 'square', 1400, 900); }
    else if (kind === 'spark') { env(0.12, 0.05); src(0.05, 'highpass', 4000, 2500); }
  }
}

export class Battle {
  // app: { box, canvas, renderer, R }  cfg: { mode, stage, seed, time, goal, players:[{ id, name, team, bp, bot }], me, ladder }
  // net: NetRoom.Room かなし  hooks: { onEnd(res), onQuit(), garage? }
  constructor(app, cfg, net, hooks) {
    this.app = app; this.cfg = cfg; this.net = net; this.hooks = hooks;
    this.host = !net || net.isHost;
    this.mode = MODES[cfg.mode] || MODES.ffa;
    this.me = cfg.me;
    this.players = new Map(cfg.players.map((p) => [p.id, { ...p, score: 0, deaths: 0 }]));
    this.stage = makeStage(cfg.stage, cfg.seed || 1);
    const S = setupScene(app.renderer);
    this.S = S; this.scene = S.scene;
    this.scene.fog = new THREE.Fog(this.stage.sky, this.stage.fog[0], this.stage.fog[1]);
    this.scene.background = new THREE.Color(this.stage.sky);
    this.stageMesh = buildStage(this.stage);
    this.scene.add(this.stageMesh);
    this.solid = [];
    this.stageMesh.traverse((o) => { if (o.isMesh && o.geometry.type !== 'SphereGeometry') this.solid.push(o); });
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2000);
    this.fx = new FX(this.scene);
    this.snd = new Sound();
    this.views = new Map();
    for (const p of this.players.values()) this.addView(p);
    this.debris = new Map();
    this.keys = new Set(); this.aim = [0, 0, 0];
    this.yaw = 0; this.pitch = 0.18; this.zoom = 1;
    this.t = 0; this.acc = 0;
    this.time = cfg.time || 0; this.round = 1; this.roundWins = new Map(); this.roundT = 0;
    this.over = false; this.paused = false;
    this.feed = [];
    this.netT = 0; this.inT = 0; this.snaps = [];
    this.remoteIn = new Map();
    this.state = null;
    this.ui();
    this.bindInput();
    if (this.host) this.startSim();
    if (net) this.bindNet();
    const meP = this.players.get(this.me);
    if (meP) { const sp = this.spawnFor(meP, 0); this.yaw = sp ? sp.yaw : 0; }
    this.msg(this.cfg.mode === 'duel' ? 'ROUND 1' : this.cfg.mode === 'test' ? '試運転' : 'START', 1.6);
    this.showKeys();
  }
  addView(p) {
    const isMe = p.id === this.me;
    const col = this.cfg.mode === 'team' ? TEAM_COLORS[p.team] : '#ffd27a';
    const v = new MachineView(p.bp, { id: p.id, label: isMe ? null : p.name, labelColor: col });
    this.scene.add(v.group);
    this.views.set(p.id, v);
    let r = 1; for (const q of p.bp.parts) r = Math.max(r, Math.hypot(q.x[0], q.x[2]) + 0.8, q.x[1] + 1);
    v.radius = r;
  }
  // ---------------------------------------------------------------- シミュレーション（ホストだけ）
  startSim() {
    const R = this.app.R;
    this.sim = new Sim(R, this.stage, { friendlyFire: false });
    this.bots = new Map();
    let i = 0;
    for (const p of this.players.values()) {
      const team = this.cfg.mode === 'team' ? p.team : -1;
      this.sim.addMachine(p.id, p.bp, { team, name: p.name, spawn: this.spawnFor(p, i++) });
      if (p.bot != null) this.bots.set(p.id, new Bot(this.sim, p.id, p.bot));
    }
    this.handle(this.sim.takeEvents());
  }
  spawnFor(p, i) {
    const sps = this.stage.spawns, n = sps.length;
    if (this.cfg.mode === 'team') {
      const mates = [...this.players.values()].filter((q) => q.team === p.team);
      const k = Math.max(0, mates.indexOf(p));
      const base = p.team ? Math.floor(n / 2) : 0;
      return sps[(base + (k % Math.ceil(n / 2)) + n) % n];
    }
    if (this.cfg.mode === 'duel') return sps[i % 2 ? Math.floor(n / 2) : 0];
    if (this.cfg.mode === 'test') return p.id === this.me ? { p: [-16, this.stage.groundY(-16, -46), -46], yaw: 0 } : { p: [-16, this.stage.groundY(-16, -16), -16], yaw: Math.PI };
    return sps[i % n];
  }
  // 生きている敵からいちばん遠い出る場所
  bestSpawn(m) {
    if (this.cfg.mode === 'test') return this.spawnFor(this.players.get(m.id), 0);
    const enemies = [...this.sim.machines.values()].filter((o) => o !== m && o.alive && (this.cfg.mode !== 'team' || o.team !== m.team)).map((o) => { const t = o.root.body.translation(); return [t.x, t.y, t.z]; });
    let best = null, bd = -1;
    const sps = this.cfg.mode === 'team' ? this.stage.spawns.filter((_, i) => (i < this.stage.spawns.length / 2 ? 0 : 1) === m.team) : this.stage.spawns;
    for (const s of sps) {
      const d = enemies.length ? Math.min(...enemies.map((e) => v3.dist(e, s.p))) : Math.random() * 100;
      if (d > bd) { bd = d; best = s; }
    }
    return best;
  }
  hostStep() {
    const sim = this.sim;
    for (const [id, b] of this.bots) { const r = b.think(DT); sim.input(id, r.keys, r.aim); }
    if (this.sim.machines.has(this.me)) sim.input(this.me, this.over || this.paused ? new Set() : this.keys, this.aim);
    for (const [id, r] of this.remoteIn) sim.input(id, new Set(r.k), r.a);
    sim.step();
    const ev = sim.takeEvents();
    if (ev.length) { this.handle(ev); this.outEv.push(...ev); }
    if (this.over) return;
    // ルール
    const mode = this.cfg.mode;
    if (this.time > 0 && mode !== 'test') { this.time -= DT; if (this.time <= 0) this.finish('time'); }
    if (this.mode.respawn) {
      for (const m of sim.machines.values()) if (!m.alive && m.respawnT <= 0) sim.spawn(m, this.bestSpawn(m));
    } else if (mode === 'duel') {
      const alive = [...sim.machines.values()].filter((m) => m.alive);
      if (alive.length <= 1 && sim.machines.size >= 2) {
        if (!this.roundT) {
          this.roundT = 3;
          const w = alive[0];
          if (w) this.roundWins.set(w.id, (this.roundWins.get(w.id) || 0) + 1);
          this.sendInfo();
          if (w && this.roundWins.get(w.id) >= (this.cfg.goal || 3)) { this.finish('goal'); return; }
          this.announce(w ? `${this.players.get(w.id).name} がラウンドを取った` : '引き分け');
        }
        this.roundT -= DT;
        if (this.roundT <= 0) {
          this.roundT = 0; this.round++;
          let i = 0;
          for (const m of sim.machines.values()) sim.spawn(m, this.spawnFor(this.players.get(m.id), i++));
          this.announce(`ROUND ${this.round}`);
        }
      }
    } else if (mode === 'ladder') {
      const me = sim.machines.get(this.me);
      const bots = [...sim.machines.values()].filter((m) => m.id !== this.me);
      if (!me.alive) { this.endT = (this.endT || 2.5) - DT; if (this.endT <= 0) this.finish('lose'); }
      else if (bots.every((m) => !m.alive)) { this.endT = (this.endT || 2) - DT; if (this.endT <= 0) this.finish('win'); }
    }
    if (mode === 'ffa' || mode === 'team') {
      const goal = this.cfg.goal || (mode === 'team' ? 15 : 10);
      if (mode === 'ffa' && [...sim.machines.values()].some((m) => m.score >= goal)) this.finish('goal');
      if (mode === 'team') for (const t of [0, 1]) if (this.teamScore(t) >= goal) this.finish('goal');
    }
  }
  teamScore(t) { let s = 0; for (const p of this.players.values()) if (p.team === t) s += p.score; return s; }
  announce(text) { this.msg(text, 2); if (this.net) this.net.send({ t: 'msg', s: text }, true); }
  // ---------------------------------------------------------------- 出来事（ホストもほかの画面も同じ）
  handle(evs) {
    for (const e of evs) {
      const v = e.m != null ? this.views.get(e.m) : null;
      const vol = (p) => (p ? Math.max(0, 1 - this.camera.position.distanceTo(new THREE.Vector3(...p)) / 140) : 1);
      switch (e.k) {
        case 'spawn': if (v) v.reset(); if (e.m === this.me) this.dead = false; break;
        case 'hit': {
          if (v && v.parts[e.pi]) v.parts[e.pi].f = e.f;
          if (e.by === this.me && e.m !== this.me) { this.hitMark(); this.snd.play('hit', 0.6); }
          if (e.m === this.me) this.hurt();
          break;
        }
        case 'break': if (v) v.kill(e.pi); this.fx.boom(e.p, 0.7, false); this.snd.play('break', vol(e.p)); break;
        case 'debris': {
          const p = this.players.get(e.m);
          if (v) for (const pi of e.parts) v.kill(pi);
          if (p) { const d = new DebrisView(p.bp, e.parts, { p: e.p, q: e.q }); this.scene.add(d.group); this.debris.set(e.d, d); }
          break;
        }
        case 'undebris': { const d = this.debris.get(e.d); if (d) { this.scene.remove(d.group); this.debris.delete(e.d); } break; }
        case 'die': {
          this.fx.boom(e.p, 2.6, true); this.snd.play('boom', vol(e.p) + 0.2);
          const vp = this.players.get(e.m), kp = e.by != null ? this.players.get(e.by) : null;
          if (vp) vp.deaths++;
          if (kp && kp !== vp) kp.score++;
          this.addFeed(kp, vp, e.why);
          if (e.m === this.me) { this.dead = true; this.deadAt = e.p; this.killer = e.by; this.msg(kp && kp !== vp ? `${kp.name} にやられた` : e.why === 'fall' ? '落ちてしまった' : 'やられた', 2.4); }
          else if (e.by === this.me) this.msg('撃破！', 1.4);
          if (this.cfg.mode === 'test' && this.sim) { const m = this.sim.machines.get(e.m); if (m) m.respawnT = 1.5; }
          break;
        }
        case 'shot': this.fx.shot(e); this.snd.play(e.w, vol(e.p) * (e.m === this.me ? 0.8 : 1)); break;
        case 'beam': this.fx.beam(e); this.snd.play('laser', vol(e.a)); break;
        case 'spark': this.fx.spark(e); if (Math.random() < 0.3) this.snd.play('spark', vol(e.p)); break;
        case 'boom': this.fx.boom(e.p, e.r, false); this.snd.play('boom', vol(e.p) * 0.7); break;
      }
    }
  }
  addFeed(k, v, why) {
    if (!v) return;
    const nm = (p) => `<b style="color:${this.cfg.mode === 'team' ? TEAM_COLORS[p.team] : p.id === this.me ? '#ffe14a' : '#fff'}">${esc(p.name)}</b>`;
    const html = k && k !== v ? `${nm(k)} <i>▶</i> ${nm(v)}` : `${nm(v)} <i>${why === 'fall' ? '落下' : '大破'}</i>`;
    this.feed.unshift({ html, t: 6 });
    this.feed.length = Math.min(this.feed.length, 5);
    this.drawFeed();
  }
  // ---------------------------------------------------------------- 通信
  bindNet() {
    const N = this.net;
    this.outEv = [];
    N.onMsg = (from, m) => {
      if (!m || typeof m !== 'object') return;
      if (this.host) {
        if (m.t === 'i' && this.players.has(from) && Array.isArray(m.k)) this.remoteIn.set(from, { k: m.k.filter((x) => typeof x === 'string').slice(0, 24), a: Array.isArray(m.a) && m.a.length === 3 && m.a.every(Number.isFinite) ? m.a : null });
        return;
      }
      if (m.t === 's') { this.snaps.push({ at: performance.now(), s: m }); if (this.snaps.length > 30) this.snaps.shift(); this.info(m.g); }
      else if (m.t === 'e' && Array.isArray(m.e)) this.handle(m.e);
      else if (m.t === 'msg') this.msg(String(m.s).slice(0, 40), 2);
      else if (m.t === 'end') this.showEnd(m.r);
      else if (m.t === 'gone') this.removePlayer(m.id);
      else if (m.t === 'lobby' && this.hooks.onLobby) this.hooks.onLobby();
    };
    N.onLeave = (id) => { if (this.host) { this.removePlayer(id); N.broadcast({ t: 'gone', id }, true); } else this.removePlayer(id); };
    N.onClose = (why) => { this.netLost = why; this.quitMsg(why); };
  }
  removePlayer(id) {
    const v = this.views.get(id);
    if (v) { v.dispose(this.scene); this.views.delete(id); }
    this.players.delete(id);
    if (this.sim) { this.sim.removeMachine(id); this.remoteIn.delete(id); }
    this.drawScore();
  }
  // 送るための小さな形
  pack(st) {
    const ms = st.ms.map((m) => m.alive
      ? [m.id, 1, ...m.root.p.map(R2), ...m.root.q.map(R3), m.j.map(([pi, v]) => [pi, R3(v)]), m.w.map((w) => [w[0], R2(w[1]), R2(w[2]), R2(w[3])]), m.act, m.aim ? m.aim.map((x) => Math.round(x * 10) / 10) : null, m.v.map((x) => Math.round(x * 10) / 10)]
      : [m.id, 0]);
    return { t: 's', T: R3(st.t), ms, db: st.db.map((d) => [d.id, ...d.p.map(R2), ...d.q.map(R3)]), sh: st.sh.map((s) => [s[0], s[1], ...s.slice(2).map(R2)]), g: this.gameInfo() };
  }
  unpack(s) {
    const ms = s.ms.map((a) => (a[1] ? { id: a[0], alive: true, root: { p: a.slice(2, 5), q: a.slice(5, 9) }, j: a[9], w: a[10], act: a[11], aim: a[12], v: a[13] } : { id: a[0], alive: false }));
    return { t: s.T, ms, db: s.db.map((d) => ({ id: d[0], p: d.slice(1, 4), q: d.slice(4, 8) })), sh: s.sh };
  }
  gameInfo() {
    return { tl: Math.round(this.time), r: this.round, rw: [...this.roundWins], sc: [...this.players.values()].map((p) => [p.id, p.score, p.deaths]), rs: this.sim ? [...this.sim.machines.values()].filter((m) => !m.alive).map((m) => [m.id, Math.max(0, Math.round(m.respawnT * 10) / 10)]) : [] };
  }
  info(g) {
    if (!g) return;
    this.time = g.tl; this.round = g.r; this.roundWins = new Map(g.rw || []);
    for (const [id, s, d] of g.sc || []) { const p = this.players.get(id); if (p) { p.score = s; p.deaths = d; } }
    this.respawnInfo = new Map(g.rs || []);
  }
  sendInfo() { if (this.net && this.host) this.net.broadcast({ t: 's', ...this.pack(this.sim.state()) }, false); }
  // 参加者: 少し前の時刻で 2 つのスナップショットのあいだをとる
  interp() {
    const S = this.snaps;
    if (!S.length) return null;
    const rt = performance.now() - 110;
    let a = S[0], b = null;
    for (let i = 0; i < S.length; i++) { if (S[i].at <= rt) a = S[i]; else { b = S[i]; break; } }
    const A = this.unpack(a.s);
    if (!b || b === a) return A;
    const B = this.unpack(b.s), k = Math.max(0, Math.min(1, (rt - a.at) / Math.max(1, b.at - a.at)));
    const bm = new Map(B.ms.map((m) => [m.id, m]));
    A.ms = A.ms.map((m) => {
      const n = bm.get(m.id);
      if (!m.alive || !n || !n.alive) return n || m;
      const jb = new Map(n.j);
      return { ...n, root: { p: v3.lerp(m.root.p, n.root.p, k), q: q4.slerp(m.root.q, n.root.q, k) }, j: m.j.map(([pi, v]) => [pi, jb.has(pi) ? v + (jb.get(pi) - v) * k : v]), aim: m.aim && n.aim ? v3.lerp(m.aim, n.aim, k) : n.aim };
    });
    const bd = new Map(B.db.map((d) => [d.id, d]));
    A.db = A.db.map((d) => { const n = bd.get(d.id); return n ? { id: d.id, p: v3.lerp(d.p, n.p, k), q: q4.slerp(d.q, n.q, k) } : d; });
    A.sh = B.sh;
    return A;
  }
  // ---------------------------------------------------------------- 画面
  ui() {
    const el = document.createElement('div');
    el.className = 'mb-layer mb-hud';
    el.innerHTML = `
      <div class="mb-score" id="mbh-score"></div>
      <div class="mb-feed" id="mbh-feed"></div>
      <div class="mb-cross" id="mbh-cross"><i></i><i></i><i></i><i></i></div>
      <div class="mb-hitm" id="mbh-hitm"></div>
      <div class="mb-msg" id="mbh-msg"></div>
      <div class="mb-me" id="mbh-me"><div class="mb-core"><span>コア</span><i><b id="mbh-core"></b></i></div><div class="mb-parts" id="mbh-parts"></div><div class="mb-spd" id="mbh-spd"></div></div>
      <div class="mb-keys" id="mbh-keys"></div>
      <div class="mb-board" id="mbh-board" hidden></div>
      <button type="button" class="mb-pausebtn" id="mbh-pause" aria-label="メニュー">Ⅱ</button>
      <div class="mb-click" id="mbh-click" hidden>クリックで操作開始</div>`;
    this.app.box.append(el);
    this.el = el;
    this.$ = (s) => el.querySelector(s);
    this.$('#mbh-pause').addEventListener('click', () => this.pause(true));
    this.drawScore();
    if (window.G3D && window.G3D.touch) this.touchUI();
  }
  touchUI() {
    const el = document.createElement('div');
    el.className = 'g3d-touch mb-touch';
    el.innerHTML = '<div class="g3d-zone" id="mbt-zone"></div><div class="mb-look" id="mbt-look"></div><div class="mb-tbtns" id="mbt-btns"></div>';
    this.el.append(el);
    this.stick = window.G3D.stick(el.querySelector('#mbt-zone'), this.app.box);
    const look = el.querySelector('#mbt-look');
    let lp = null;
    look.addEventListener('pointerdown', (e) => { lp = { id: e.pointerId, x: e.clientX, y: e.clientY }; look.setPointerCapture(e.pointerId); });
    look.addEventListener('pointermove', (e) => { if (!lp || e.pointerId !== lp.id) return; this.yaw -= (e.clientX - lp.x) * 0.006; this.pitch = Math.max(-0.5, Math.min(1.2, this.pitch + (e.clientY - lp.y) * 0.005)); lp.x = e.clientX; lp.y = e.clientY; });
    const end = (e) => { if (lp && e.pointerId === lp.id) lp = null; };
    look.addEventListener('pointerup', end); look.addEventListener('pointercancel', end);
    // 自分のマシンのキーをボタンに
    const me = this.players.get(this.me);
    const drive = this.driveKeys(me.bp);
    this.touchDrive = drive;
    const used = new Map();
    for (const p of me.bp.parts) {
      const d = PARTS[p.t];
      if (['wheel', 'tread', 'leg', 'hover'].includes(d.kind)) continue;
      const k = keysOf(p);
      for (const kk of d.keys || []) { const code = k[kk.k]; if (code && !used.has(code)) used.set(code, kk.label + (d.kind === 'joint' ? `（${d.name}）` : '')); }
    }
    const btns = el.querySelector('#mbt-btns');
    this.touchHold = [];
    for (const [code, label] of [...used].slice(0, 8)) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label.replace('発射', '撃つ'); if (code === 'Mouse0') b.className = 'big';
      btns.append(b);
      this.touchHold.push({ code, st: window.G3D.hold(b) });
    }
  }
  driveKeys(bp) {
    const k = { fwd: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD' };
    for (const p of bp.parts) { const d = PARTS[p.t]; if (['wheel', 'tread', 'leg', 'hover'].includes(d.kind)) { Object.assign(k, keysOf(p)); break; } }
    return k;
  }
  showKeys() {
    const me = this.players.get(this.me);
    if (!me) return;
    const m = new Map();
    for (const p of me.bp.parts) {
      const d = PARTS[p.t], k = keysOf(p);
      for (const kk of d.keys || []) {
        const code = k[kk.k];
        if (!code) continue;
        const lab = ['wheel', 'tread', 'leg', 'hover'].includes(d.kind) ? '走る' : kk.label + (d.kind === 'joint' || d.kind === 'thruster' || d.kind === 'prop' || d.kind === 'wing' ? `（${d.name}）` : '');
        if (!m.has(lab)) m.set(lab, new Set());
        m.get(lab).add(keyName(code));
      }
    }
    const touch = window.G3D && window.G3D.touch;
    this.$('#mbh-keys').innerHTML = touch ? '' : [...m].map(([l, ks]) => `<span><b>${[...ks].join('/')}</b>${esc(l)}</span>`).join('') + '<span><b>マウス</b>視点・ねらう</span><span><b>Tab</b>順位</span><span><b>Esc</b>メニュー</span>';
    this.$('#mbh-keys').classList.add('show');
    setTimeout(() => this.$('#mbh-keys') && this.$('#mbh-keys').classList.remove('show'), 9000);
  }
  msg(text, t) {
    const el = this.$('#mbh-msg');
    el.textContent = text;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(this.msgT); this.msgT = setTimeout(() => el.classList.remove('show'), (t || 2) * 1000);
  }
  hitMark() { const h = this.$('#mbh-hitm'); h.classList.remove('show'); void h.offsetWidth; h.classList.add('show'); }
  hurt() { const b = this.app.box; if (this.hurtT && performance.now() - this.hurtT < 400) return; this.hurtT = performance.now(); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
  drawFeed() { this.$('#mbh-feed').innerHTML = this.feed.map((f) => `<p>${f.html}</p>`).join(''); }
  drawScore() {
    const mode = this.cfg.mode, el = this.$('#mbh-score');
    if (!el) return;
    const t = this.time > 0 && mode !== 'test' ? `<span class="mb-time">${fmtT(this.time)}</span>` : '';
    if (mode === 'team') el.innerHTML = `<span class="mb-tm" style="color:${TEAM_COLORS[0]}">${this.teamScore(0)}</span>${t}<span class="mb-tm" style="color:${TEAM_COLORS[1]}">${this.teamScore(1)}</span>`;
    else if (mode === 'duel') {
      const ps = [...this.players.values()];
      el.innerHTML = ps.map((p, i) => `${i ? `<span class="mb-time">ROUND ${this.round}</span>` : ''}<span class="mb-tm">${esc(p.name)} <b>${this.roundWins.get(p.id) || 0}</b></span>`).join('');
    } else if (mode === 'ladder') {
      const left = [...this.players.values()].filter((p) => p.id !== this.me).length - [...this.players.values()].filter((p) => p.id !== this.me && p.deaths > 0).length;
      el.innerHTML = `<span class="mb-tm">${esc(this.cfg.ladderName || '')}</span><span class="mb-time">のこり ${left} 機</span>`;
    } else if (mode === 'test') el.innerHTML = '<span class="mb-tm">試運転</span><span class="mb-dim">Esc でガレージへ</span>';
    else {
      const me = this.players.get(this.me);
      const rank = [...this.players.values()].sort((a, b) => b.score - a.score || a.deaths - b.deaths).indexOf(me) + 1;
      el.innerHTML = `<span class="mb-tm">${rank} 位</span>${t}<span class="mb-tm">${me ? me.score : 0} / ${this.cfg.goal || 10} キル</span>`;
    }
  }
  board(show) {
    const el = this.$('#mbh-board');
    el.hidden = !show;
    if (!show) return;
    const ps = [...this.players.values()].sort((a, b) => (this.cfg.mode === 'team' ? a.team - b.team : 0) || b.score - a.score || a.deaths - b.deaths);
    el.innerHTML = `<table><tr><th>名前</th><th>撃破</th><th>大破</th></tr>${ps.map((p) => `<tr class="${p.id === this.me ? 'me' : ''}"><td style="color:${this.cfg.mode === 'team' ? TEAM_COLORS[p.team] : ''}">${esc(p.name)}${p.bot != null ? ' <small>CPU</small>' : ''}</td><td>${p.score}</td><td>${p.deaths}</td></tr>`).join('')}</table>`;
  }
  // ---------------------------------------------------------------- 操作
  bindInput() {
    const cv = this.app.canvas, H = this.h = {};
    const ok = (e) => !(e.target && e.target.matches && e.target.matches('input, select, textarea'));
    H.kd = (e) => {
      if (!ok(e)) return;
      if (e.code === 'Tab') { e.preventDefault(); this.board(true); return; }
      if (e.code === 'Escape') { if (!document.pointerLockElement && performance.now() - (this.unlockT || 0) > 300) this.pause(!this.paused); return; }
      if (this.paused || this.over) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
    };
    H.ku = (e) => { if (e.code === 'Tab') this.board(false); this.keys.delete(e.code); };
    H.md = (e) => {
      this.snd.resume();
      if (this.paused || this.over) return;
      const touch = e.pointerType === 'touch' || (window.G3D && window.G3D.touch);
      if (!touch && !document.pointerLockElement && !this.noLock && cv.requestPointerLock) {
        // 最初のクリックは視点をつかむだけ（撃たない）
        try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => { this.noLock = true; }); } catch { this.noLock = true; }
        return;
      }
      if (!touch) this.keys.add('Mouse' + e.button);
      this.drag = e.button === 2 && !document.pointerLockElement ? { x: e.clientX, y: e.clientY } : null;
    };
    H.mu = (e) => { this.keys.delete('Mouse' + e.button); this.drag = null; };
    H.mm = (e) => {
      if (document.pointerLockElement === cv) { this.yaw -= e.movementX * 0.0024; this.pitch = Math.max(-0.5, Math.min(1.2, this.pitch + e.movementY * 0.002)); }
      else if (this.drag) { this.yaw -= (e.clientX - this.drag.x) * 0.005; this.pitch = Math.max(-0.5, Math.min(1.2, this.pitch + (e.clientY - this.drag.y) * 0.004)); this.drag.x = e.clientX; this.drag.y = e.clientY; }
    };
    H.wh = (e) => { e.preventDefault(); this.zoom = Math.max(0.5, Math.min(2.5, this.zoom * Math.exp(e.deltaY * 0.001))); };
    H.ctx = (e) => e.preventDefault();
    H.blur = () => { this.keys.clear(); };
    H.pl = () => {
      // Esc でポインターが外れたらメニューを出す
      if (!document.pointerLockElement && this.locked && !this.paused && !this.over) { this.unlockT = performance.now(); this.pause(true); }
      this.locked = !!document.pointerLockElement;
      const click = this.$('#mbh-click'); if (click) click.hidden = !!document.pointerLockElement || this.paused || this.over || (window.G3D && window.G3D.touch); };
    window.addEventListener('keydown', H.kd);
    window.addEventListener('keyup', H.ku);
    cv.addEventListener('pointerdown', H.md);
    window.addEventListener('pointerup', H.mu);
    window.addEventListener('mousemove', H.mm);
    cv.addEventListener('wheel', H.wh, { passive: false });
    cv.addEventListener('contextmenu', H.ctx);
    window.addEventListener('blur', H.blur);
    document.addEventListener('pointerlockchange', H.pl);
    H.pl();
  }
  pause(on) {
    if (this.over) return;
    this.paused = on;
    this.keys.clear();
    if (on && document.pointerLockElement) document.exitPointerLock();
    this.el.querySelectorAll('.mb-pause').forEach((x) => x.remove());
    if (on) {
      const p = document.createElement('div');
      p.className = 'g3d-ov mb-pause';
      const test = this.cfg.mode === 'test';
      p.innerHTML = `<div><h2>${test ? '試運転' : 'メニュー'}</h2>${this.net ? '<p class="nr-dim">オンライン中は止まりません</p>' : ''}
        <div class="mb-col"><button type="button" class="btn btn-primary" data-p="go">つづける</button>
        ${test ? '<button type="button" class="btn btn-gold" data-p="quit">ガレージにもどる</button>' : `<button type="button" class="btn btn-ghost" data-p="quit">${this.net ? '部屋から抜ける' : 'やめてメニューへ'}</button>`}</div></div>`;
      p.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (!b) return; if (b.dataset.p === 'go') this.pause(false); else this.quit(); });
      this.el.append(p);
    }
    this.h.pl();
  }
  quit() { this.dispose(); this.hooks.onQuit(); }
  quitMsg(why) {
    this.over = true;
    const p = document.createElement('div');
    p.className = 'g3d-ov mb-pause';
    p.innerHTML = `<div><h2>接続が切れました</h2><p>${esc(why || '')}</p><button type="button" class="btn btn-primary">メニューへ</button></div>`;
    p.querySelector('button').addEventListener('click', () => this.quit());
    this.el.append(p);
    if (document.pointerLockElement) document.exitPointerLock();
  }
  // ---------------------------------------------------------------- 終わり
  finish(why) {
    if (this.over) return;
    const mode = this.cfg.mode;
    const ps = [...this.players.values()];
    let rank;
    if (mode === 'duel') rank = ps.slice().sort((a, b) => (this.roundWins.get(b.id) || 0) - (this.roundWins.get(a.id) || 0));
    else rank = ps.slice().sort((a, b) => b.score - a.score || a.deaths - b.deaths);
    const res = { mode, why, rank: rank.map((p) => ({ id: p.id, name: p.name, team: p.team, score: p.score, deaths: p.deaths, rounds: this.roundWins.get(p.id) || 0, bot: p.bot != null })) };
    if (mode === 'team') { const a = this.teamScore(0), b = this.teamScore(1); res.win = a === b ? -1 : a > b ? 0 : 1; res.ts = [a, b]; }
    if (mode === 'ladder') res.win = why === 'win';
    if (this.net) { this.net.broadcast({ t: 's', ...this.pack(this.sim.state()) }, false); this.net.broadcast({ t: 'e', e: this.slimEv(this.outEv) }, true); this.outEv = []; this.net.broadcast({ t: 'end', r: res }, true); }
    this.showEnd(res);
  }
  showEnd(res) {
    if (this.endShown) return;
    this.endShown = true;
    this.over = true;
    this.keys.clear();
    if (document.pointerLockElement) document.exitPointerLock();
    setTimeout(() => {
      if (this.disposed) return;
      const p = document.createElement('div');
      p.className = 'g3d-ov mb-end';
      const me = res.rank.find((r) => r.id === this.me);
      const place = res.rank.indexOf(me) + 1;
      let title, coins = 0;
      if (res.mode === 'team') { const mine = this.players.get(this.me); title = res.win < 0 ? '引き分け' : mine && res.win === mine.team ? '勝利！' : '敗北…'; coins = res.win < 0 ? 12 : mine && res.win === mine.team ? 25 : 8; }
      else if (res.mode === 'ladder') { title = res.win ? 'ステージクリア！' : 'やられてしまった…'; coins = 0; }
      else if (res.mode === 'duel') { title = place === 1 ? '勝利！' : '敗北…'; coins = place === 1 ? 25 : 8; }
      else { title = place === 1 ? '1 位！' : `${place} 位`; coins = [30, 15, 10][place - 1] || 5; }
      if (me) coins += Math.min(20, me.score * 2);
      const r = this.hooks.onEnd ? this.hooks.onEnd(res, coins) : null;
      const rows = res.rank.map((x, i) => `<tr class="${x.id === this.me ? 'me' : ''}"><td>${i + 1}</td><td style="color:${res.mode === 'team' ? TEAM_COLORS[x.team] : ''}">${esc(x.name)}${x.bot ? ' <small>CPU</small>' : ''}</td><td>${res.mode === 'duel' ? x.rounds : x.score}</td><td>${x.deaths}</td></tr>`).join('');
      p.innerHTML = `<div class="mb-endbox"><h2>${title}</h2>${res.ts ? `<p class="mb-ts"><b style="color:${TEAM_COLORS[0]}">${TEAM_NAMES[0]} ${res.ts[0]}</b> − <b style="color:${TEAM_COLORS[1]}">${res.ts[1]} ${TEAM_NAMES[1]}</b></p>` : ''}
        ${r && r.note ? `<p>${r.note}</p>` : ''}
        <table class="mb-res"><tr><th></th><th>名前</th><th>${res.mode === 'duel' ? 'ラウンド' : '撃破'}</th><th>大破</th></tr>${rows}</table>
        <div class="mb-col">${(r && r.buttons) || ''}</div></div>`;
      p.addEventListener('click', (e) => { const b = e.target.closest('[data-end]'); if (b) { this.dispose(); this.hooks.onEndAction(b.dataset.end); } });
      this.el.append(p);
    }, 1800);
  }
  // ---------------------------------------------------------------- 毎フレーム
  slimEv(evs) {
    const r = (a) => (Array.isArray(a) ? a.map(R2) : a);
    return evs.map((e) => {
      const o = { ...e };
      for (const k of ['p', 'v', 'a', 'b']) if (o[k]) o[k] = r(o[k]);
      if (o.q) o.q = o.q.map(R3);
      if (o.f != null) o.f = R2(o.f);
      return o;
    });
  }
  frame(dt) {
    dt = Math.min(dt, 0.1);
    this.t += dt;
    // タッチのスティック → キー
    if (this.stick) {
      const d = this.touchDrive, s = this.stick;
      for (const c of [d.fwd, d.back, d.left, d.right]) this.keys.delete(c);
      if (s.on) { if (s.y > 0.3) this.keys.add(d.fwd); if (s.y < -0.3) this.keys.add(d.back); if (s.x < -0.3) this.keys.add(d.left); if (s.x > 0.3) this.keys.add(d.right); }
      for (const b of this.touchHold) { if (b.st.on) this.keys.add(b.code); else this.keys.delete(b.code); }
    }
    let st;
    if (this.host) {
      if (!this.paused || this.net) {
        this.acc += dt;
        let n = 0;
        if (!this.outEv) this.outEv = [];
        while (this.acc >= DT && n < 5) { this.hostStep(); this.acc -= DT; n++; }
        if (n >= 5) this.acc = 0;
      }
      st = this.sim.state();
      if (!this.net) this.outEv = [];
      if (this.net) {
        this.netT -= dt;
        if (this.outEv.length) { this.net.broadcast({ t: 'e', e: this.slimEv(this.outEv) }, true); this.outEv = []; }
        if (this.netT <= 0) { this.netT = 0.05; this.net.broadcast(this.pack(st), false); }
      }
      for (const m of this.sim.machines.values()) { const p = this.players.get(m.id); if (p) { p.score = m.score; p.deaths = m.deaths; } }
      this.respawnInfo = new Map([...this.sim.machines.values()].filter((m) => !m.alive).map((m) => [m.id, m.respawnT]));
    } else {
      st = this.interp();
      this.inT -= dt;
      if (this.inT <= 0 && this.net) { this.inT = 1 / 30; this.net.send({ t: 'i', k: this.over || this.paused ? [] : [...this.keys], a: this.aim.map((x) => Math.round(x * 10) / 10) }, false); }
    }
    if (st) {
      this.state = st;
      for (const m of st.ms) { const v = this.views.get(m.id); if (v) v.apply(m, dt, this.fx, this.scene); }
      for (const d of st.db) { const dv = this.debris.get(d.id); if (dv) { dv.group.position.set(...d.p); dv.group.quaternion.set(...d.q); dv.burn -= dt; if (dv.burn > 0 && Math.random() < dt * 8) this.fx.smokeAt(d.p, 0.12, 0.8); } }
      this.fx.syncTracked(st.sh);
    }
    this.cam(dt, st);
    this.fx.update(dt, this.camera);
    this.hud(dt, st);
    this.app.renderer.render(this.scene, this.camera);
  }
  cam(dt, st) {
    const meS = st && st.ms.find((m) => m.id === this.me);
    const v = this.views.get(this.me);
    let focus;
    if (meS && meS.alive) focus = new THREE.Vector3(meS.root.p[0], meS.root.p[1] + (v ? v.radius * 0.35 : 1) + 1, meS.root.p[2]);
    else if (this.deadAt) { focus = new THREE.Vector3(...this.deadAt); this.yaw += dt * 0.25; }
    else focus = new THREE.Vector3(0, 3, 0);
    this.focus = this.focus ? this.focus.lerp(focus, Math.min(1, dt * 14)) : focus;
    const r = (v ? v.radius : 2) * 1.6 + 5;
    const dist = r * this.zoom;
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    let d = dist;
    const ray = this.ray || (this.ray = new THREE.Raycaster());
    ray.set(this.focus, dir.clone().multiplyScalar(-1).normalize());
    ray.far = dist;
    // カメラが壁・柱・岩・地面にめりこまないように: 注目点から後ろへ見て、最初の面の手前で止める
    // （面の向こうへ押し出すと箱の中に入り、内側は描かれないので地面の下のように見える）
    const hit = ray.intersectObjects(this.solid, false)[0];
    if (hit) d = Math.max(0, hit.distance - 0.35);
    const cp = this.camera.position.copy(this.focus).addScaledVector(dir, -d);
    {
      // 足もとが近すぎたら少しだけ持ち上げる（上に物があるときは上げない）
      const dn = this.dnRay || (this.dnRay = new THREE.Raycaster());
      dn.set(new THREE.Vector3(cp.x, cp.y + 0.05, cp.z), new THREE.Vector3(0, -1, 0));
      dn.far = 0.6;
      const g = dn.intersectObjects(this.solid, false)[0];
      if (g) {
        const lift = g.point.y + 0.45 - cp.y;
        if (lift > 0) {
          dn.set(cp.clone(), new THREE.Vector3(0, 1, 0)); dn.far = lift + 0.15;
          const up = dn.intersectObjects(this.solid, false)[0];
          const y0 = cp.y;
          cp.y += up ? Math.max(0, up.distance - 0.15) : lift;
          // 上げた所から注目点まで、間に面があったら上げない（斜めの板の中に入らないように）
          // （注目点から見る: 面は表からしか当たらないので、箱に入るなら注目点がわの表に当たる）
          const go = cp.clone().sub(this.focus), bl = go.length();
          if (bl > 0.01) { dn.set(this.focus.clone(), go.normalize()); dn.far = bl; if (dn.intersectObjects(this.solid, false).length) cp.y = y0; }
        }
      }
    }
    this.camera.lookAt(this.focus.clone().addScaledVector(dir, 30));
    if (this.fx.shake > 0) { const s = this.fx.shake * 0.25; this.camera.position.x += (Math.random() - 0.5) * s; this.camera.position.y += Math.random() * s * 0.5; }
    this.S.follow(this.focus);
    // 照準: 画面のまん中の先（自分のマシンは無視）
    ray.set(this.camera.position, dir.clone().normalize());
    ray.far = 400;
    const targets = [this.stageMesh];
    for (const [id, mv] of this.views) if (id !== this.me && mv.alive) targets.push(mv.group);
    const hits = ray.intersectObjects(targets, true);
    const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    const h = hits.find((x) => x.distance > d + 0.5 && x.object.isMesh && !x.object.userData.sky && shown(x.object));
    const p = h ? h.point : this.camera.position.clone().addScaledVector(dir, 300);
    this.aim = [p.x, p.y, p.z];
    let on = false;
    if (h) for (let o = h.object; o; o = o.parent) if (o.userData.mid != null) { on = true; break; }
    this.aimOnEnemy = on;
  }
  hud(dt, st) {
    this.hudT = (this.hudT || 0) - dt;
    for (const f of this.feed) f.t -= dt;
    if (this.feed.length && this.feed[this.feed.length - 1].t <= 0) { this.feed.pop(); this.drawFeed(); }
    this.$('#mbh-cross').classList.toggle('on', !!this.aimOnEnemy);
    if (this.hudT > 0) return;
    this.hudT = 0.1;
    this.drawScore();
    const v = this.views.get(this.me), meS = st && st.ms.find((m) => m.id === this.me);
    if (v) {
      const core = v.parts.find((P) => P && P.p.t === 'core');
      const alive = v.parts.filter((P) => P && !P.dead).length, all = v.parts.filter(Boolean).length;
      this.$('#mbh-core').style.width = (meS && meS.alive && core ? Math.max(0, core.f) * 100 : 0) + '%';
      this.$('#mbh-parts').textContent = meS && meS.alive ? `パーツ ${alive} / ${all}` : '';
      this.$('#mbh-spd').textContent = meS && meS.alive && meS.v ? `${Math.round(Math.hypot(meS.v[0], meS.v[2]) * 3.6)} km/h` : '';
    }
    if (this.dead && !this.over) {
      const rs = this.respawnInfo && this.respawnInfo.get(this.me);
      const el = this.$('#mbh-msg');
      if (this.mode.respawn && rs != null && rs > 0) { el.textContent = `復活まで ${Math.ceil(rs)}`; el.classList.add('show'); clearTimeout(this.msgT); }
      else if (this.cfg.mode === 'duel' && !this.over) { el.textContent = '次のラウンドを待っています'; el.classList.add('show'); clearTimeout(this.msgT); }
    } else if (this.wasDead) this.$('#mbh-msg').classList.remove('show');
    this.wasDead = this.dead;
  }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const cv = this.app.canvas, H = this.h;
    window.removeEventListener('keydown', H.kd); window.removeEventListener('keyup', H.ku);
    cv.removeEventListener('pointerdown', H.md); window.removeEventListener('pointerup', H.mu); window.removeEventListener('mousemove', H.mm);
    cv.removeEventListener('wheel', H.wh); cv.removeEventListener('contextmenu', H.ctx); window.removeEventListener('blur', H.blur);
    document.removeEventListener('pointerlockchange', H.pl);
    if (document.pointerLockElement) document.exitPointerLock();
    if (this.net) { this.net.onMsg = null; this.net.onLeave = null; this.net.onClose = null; }
    this.el.remove();
    this.app.box.classList.remove('hit');
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    if (this.scene.environment) this.scene.environment.dispose();
    if (this.snd.ctx) this.snd.ctx.close();
    if (this.sim) { try { this.sim.world.free(); } catch { /* もう消えている */ } }
  }
}
export { STAGES };
