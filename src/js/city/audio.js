// 音: エンジン（気筒ごとの排気パルスを合成したループを回転数で再生）、タイヤの鳴き、風、路面、衝突、クラクション
import { clamp } from './noise.js';

const R0 = 1200; // エンジン音ループの基準回転数
const MAX_LIVE = 110; // 単発の音（音源）を同時に鳴らす上限。超えた分は鳴らさない（音の処理が追いつかなくなるのを防ぐ）

export class GameAudio {
  constructor() { this.ctx = null; this.vol = 0.8; this.bufs = new Map(); this.npcVoices = []; this.hydrantD = Infinity; this.live = 0; this.lp = null; this.userPaused = false; this.watchT = 0; this.resumeT = 0; this.resets = 0; }

  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.vol;
    this.buildOut();
    this.sfx = ctx.createGain(); this.sfx.gain.value = 1; this.sfx.connect(this.master);
    // ノイズ
    const sr = ctx.sampleRate, n = sr * 2;
    this.white = ctx.createBuffer(1, n, sr); this.brown = ctx.createBuffer(1, n, sr);
    { const w = this.white.getChannelData(0), b = this.brown.getChannelData(0); let last = 0;
      for (let i = 0; i < n; i++) { const r = Math.random() * 2 - 1; w[i] = r; last = (last + 0.02 * r) / 1.02; b[i] = last * 3.5; } }
    const loop = (buf, ...chain) => {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = Math.random();
      let node = s; for (const c of chain) { node.connect(c); node = c; }
      s.start(0, Math.random() * 1.5);
      return s;
    };
    const filt = (type, f, q = 1) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const gain = (g = 0) => { const x = ctx.createGain(); x.gain.value = g; return x; };
    this.filt = filt; this.gainNode = gain;
    // 環境音・タイヤ
    this.squealBP = filt('bandpass', 950, 7); this.squealG = gain(); loop(this.white, this.squealBP, this.squealG); this.squealG.connect(this.master);
    this.squealOsc = ctx.createOscillator(); this.squealOsc.type = 'sawtooth'; this.squealOsc.frequency.value = 720;
    this.squealOG = gain(); const sb2 = filt('bandpass', 1400, 3); this.squealOsc.connect(sb2).connect(this.squealOG).connect(this.master); this.squealOsc.start();
    this.roadG = gain(); loop(this.brown, filt('lowpass', 180, 0.7), this.roadG); this.roadG.connect(this.master);
    this.gravelG = gain(); this.gravelF = filt('bandpass', 700, 0.8); loop(this.white, this.gravelF, this.gravelG); this.gravelG.connect(this.master);
    this.windG = gain(); this.windF = filt('bandpass', 600, 0.6); loop(this.white, this.windF, this.windG); this.windG.connect(this.master);
    this.scrapeG = gain(); this.scrapeF = filt('bandpass', 2600, 1.6); loop(this.white, this.scrapeF, this.scrapeG); this.scrapeG.connect(this.master);
    this.hissG = gain(); loop(this.white, filt('highpass', 1800, 0.7), this.hissG); this.hissG.connect(this.master);
    this.whineOsc = ctx.createOscillator(); this.whineOsc.type = 'sine'; this.whineG = gain(); this.whineOsc.connect(this.whineG).connect(this.master); this.whineOsc.start();
    this.turboOsc = ctx.createOscillator(); this.turboOsc.type = 'sine'; this.turboG = gain(); this.turboOsc.connect(this.turboG).connect(this.master); this.turboOsc.start();
    // クラクション
    this.hornG = gain(); const hf = filt('lowpass', 2200, 0.8); hf.connect(this.hornG).connect(this.master);
    this.hornO = [415, 523, 0].map((f) => { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; const g = gain(f ? 0.25 : 0); o.connect(g).connect(hf); o.start(); return { o, g }; });
    // 自車のエンジン
    this.eng = this.makeVoice(false);
    for (let i = 0; i < 4; i++) this.npcVoices.push(this.makeVoice(true));
  }

  // 最後の段（コンプレッサー → 見張り → スピーカー）。コンプレッサーは NaN を一度受けると無音のまま戻らないので、見張って作り直す
  buildOut() {
    const ctx = this.ctx;
    if (this.comp) { try { this.master.disconnect(); this.comp.disconnect(); this.tap.disconnect(); } catch (e) { /* 切断済み */ } }
    const comp = this.comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    const tap = this.tap = ctx.createAnalyser(); tap.fftSize = 256;
    this.tapBuf = new Float32Array(tap.fftSize);
    this.master.connect(comp).connect(tap).connect(ctx.destination);
  }
  watch(dt) {
    this.watchT -= dt;
    if (this.watchT > 0) return;
    this.watchT = 0.5;
    this.tap.getFloatTimeDomainData(this.tapBuf);
    let bad = false;
    for (let i = 0; i < this.tapBuf.length; i += 4) if (!Number.isFinite(this.tapBuf[i])) { bad = true; break; }
    if (!bad) return;
    this.resets++;
    this.buildOut();
    // 続けて壊れる（ループの音がこわれている）: 全部作り直す
    if (this.resets >= 3) this.rebuildAll();
  }
  rebuildAll() {
    const old = this.ctx;
    this.resets = 0; this.live = 0; this.ctx = null; this.comp = null; this.bufs = new Map(); this.npcVoices = [];
    try { old.close(); } catch (e) { /* 閉じ済み */ }
    this.init();
    if (this.onRebuild) this.onRebuild();
  }

  // 気筒ごとの排気パルスで 1 ループ分を作る
  engineBuffer(spec) {
    const key = `${spec.cyl}-${spec.tone}-${spec.diesel ? 1 : 0}-${spec.geo.sporty ? 1 : 0}`;
    if (this.bufs.has(key)) return this.bufs.get(key);
    const ctx = this.ctx, sr = ctx.sampleRate;
    const cycle = 120 / R0, N = 12;
    const len = Math.round(sr * cycle * N);
    const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    const cyl = spec.cyl;
    let seed = cyl * 977 + Math.round(spec.tone * 100);
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const f1 = (spec.diesel ? 62 : cyl >= 8 ? 78 : cyl === 6 ? 102 : 128) * (0.9 + 0.2 * (1 - spec.tone));
    const f2 = f1 * (spec.geo.sporty ? 2.7 : 2.3);
    const decay = (spec.diesel ? 260 : 190) * (cyl / 6) ** 0.5;
    const bias = []; for (let k = 0; k < cyl; k++) bias.push(0.85 + rnd() * 0.3);
    // クロスプレーン V8 は不等間隔（ドロドロ）
    const uneven = cyl === 8 && spec.tone >= 0.85 ? [0, 0.9, 2.15, 2.95, 4.05, 4.9, 6.1, 7.0] : null;
    const plen = Math.round(sr * 0.05);
    for (let c = 0; c < N; c++) for (let k = 0; k < cyl; k++) {
      const pos = uneven ? uneven[k] : k;
      const t0 = (c + (pos + (rnd() - 0.5) * 0.06) / cyl) * cycle;
      const st = Math.round(t0 * sr);
      const amp = bias[k] * (0.85 + rnd() * 0.3);
      const ph = rnd() * 6.28;
      for (let i = 0; i < plen; i++) {
        const t = i / sr;
        const env = Math.exp(-t * decay) * (1 - Math.exp(-t * 4000));
        let v = Math.sin(6.2832 * f1 * t) * 0.62 + Math.sin(6.2832 * f2 * t + ph) * 0.28 + (rnd() * 2 - 1) * (spec.diesel ? 0.5 : 0.22) * Math.exp(-t * decay * 1.6);
        d[(st + i) % len] += amp * env * v;
      }
    }
    let pk = 0; for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(d[i]));
    for (let i = 0; i < len; i++) d[i] = d[i] / pk * 0.9;
    this.bufs.set(key, buf);
    return buf;
  }

  makeVoice(spatial) {
    const ctx = this.ctx;
    const v = { src: null, spec: null, car: null, spatial };
    v.out = this.gainNode(0);
    v.load = this.gainNode(0); v.off = this.gainNode(0);
    v.loadF = this.filt('lowpass', 3000, 0.8); v.offF = this.filt('lowpass', 500, 0.7);
    const ws = ctx.createWaveShaper();
    const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2); }
    ws.curve = curve;
    v.in = this.gainNode(1);
    v.in.connect(ws).connect(v.loadF).connect(v.load).connect(v.out);
    v.in.connect(v.offF).connect(v.off).connect(v.out);
    if (spatial) {
      v.pan = ctx.createPanner(); v.pan.panningModel = 'equalpower'; v.pan.distanceModel = 'inverse'; v.pan.refDistance = 7; v.pan.rolloffFactor = 1.3; v.pan.maxDistance = 400;
      v.out.connect(v.pan).connect(this.master);
    } else v.out.connect(this.master);
    return v;
  }
  setVoiceCar(v, car) {
    if (v.car === car && v.src && (!car || v.spec === car.spec)) return;
    v.car = car;
    if (v.src) { try { v.src.stop(); } catch (e) { /* 停止済み */ } v.src.disconnect(); v.src = null; }
    if (!car) { v.out.gain.value = 0; return; }
    const s = this.ctx.createBufferSource(); s.buffer = this.engineBuffer(car.spec); s.loop = true;
    s.connect(v.in); s.start(0, Math.random());
    v.src = s; v.spec = car.spec;
  }
  driveVoice(v, car, gainMul) {
    if (!v.src) return;
    const t = this.ctx.currentTime, sp = car.spec;
    const rpm = car.engineDead ? 0 : Math.max(car.rpm, sp.idle * 0.95);
    v.src.playbackRate.setTargetAtTime(Math.max(0.05, rpm / R0 * (car.mods ? car.mods.ep / 100 : 1)), t, 0.02);
    const load = clamp(car.throttle * (car.gear === 0 || car.shiftT > 0 ? 0.6 : 1), 0, 1);
    const r = rpm / sp.redline;
    const base = (0.28 + 0.5 * r) * (0.75 + 0.35 * sp.tone) * gainMul * (car.engineDead || sp.silent ? 0 : 1); // 自転車は音なし
    v.load.gain.setTargetAtTime(base * (0.25 + 0.95 * load), t, 0.03);
    v.off.gain.setTargetAtTime(base * 0.9 * (1 - load * 0.7), t, 0.04);
    v.loadF.frequency.setTargetAtTime(900 + 4200 * r * (0.5 + 0.5 * load) * (0.7 + 0.3 * sp.tone), t, 0.03);
    v.offF.frequency.setTargetAtTime(260 + 900 * r, t, 0.05);
    v.out.gain.setTargetAtTime(1, t, 0.1);
  }

  setVolume(x) { this.vol = x; if (this.master) this.master.gain.value = x; }
  suspend(on) { this.userPaused = on; if (!this.ctx) return; if (on) this.ctx.suspend(); else this.ctx.resume(); }

  // 毎フレーム: 自車と近くの交通
  update(dt, player, cars, cam, horn) {
    if (!this.ctx) return;
    if (this.ctx.state !== 'running') {
      // 一時停止していないのに止まっている（機器の切りかえなど）: ときどき再開を試す
      this.resumeT -= dt;
      if (!this.userPaused && this.resumeT <= 0) { this.resumeT = 1; this.ctx.resume().catch(() => {}); }
      return;
    }
    this.watch(dt);
    this.lp = cam.position;
    const ctx = this.ctx, t = ctx.currentTime;
    const L = ctx.listener;
    const f = cam.getWorldDirection(this._f || (this._f = cam.position.clone()));
    if (L.positionX) {
      L.positionX.value = cam.position.x; L.positionY.value = cam.position.y; L.positionZ.value = cam.position.z;
      L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else { L.setPosition(cam.position.x, cam.position.y, cam.position.z); L.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
    if (!player) {
      // 歩いているとき: 自車の音は止める
      this.setVoiceCar(this.eng, null);
      for (const g of [this.squealG, this.squealOG, this.roadG, this.gravelG, this.windG, this.whineG, this.turboG, this.hornG, this.scrapeG]) g.gain.setTargetAtTime(0, t, 0.08);
      this.scrapeLevel = 0;
    } else {
    // 自車のエンジン
    this.setVoiceCar(this.eng, player);
    const camD = cam.position.distanceTo(player.body.pos);
    const vol = clamp(9 / Math.max(camD, 4), 0.35, 1.25);
    this.driveVoice(this.eng, player, vol);
    // タイヤ・路面
    let squeal = 0, gravel = 0, paved = 0;
    for (const w of player.wheels) {
      if (!w.contact) continue;
      if (w.surf <= 1) { squeal = Math.max(squeal, clamp((w.slipV - 3.5) / 9, 0, 1)); paved++; }
      else gravel += 0.25;
    }
    const spd = player.speed;
    this.squealG.gain.setTargetAtTime(squeal * 0.5 * vol, t, 0.05);
    this.squealBP.frequency.setTargetAtTime(820 + squeal * 380 + Math.random() * 60, t, 0.05);
    this.squealOsc.frequency.setTargetAtTime(640 + squeal * 260 + Math.sin(t * 13) * 30, t, 0.03);
    this.squealOG.gain.setTargetAtTime(squeal * squeal * 0.08 * vol, t, 0.05);
    this.roadG.gain.setTargetAtTime(clamp(spd / 30, 0, 1.2) * 0.22 * (paved / 4) * vol, t, 0.1);
    this.gravelG.gain.setTargetAtTime(clamp(spd / 20, 0, 1.2) * gravel * 0.45 * vol, t, 0.08);
    this.gravelF.frequency.setTargetAtTime(500 + spd * 20, t, 0.1);
    const wv = clamp(spd / 55, 0, 1.4);
    this.windG.gain.setTargetAtTime(wv * wv * 0.3, t, 0.15);
    this.windF.frequency.setTargetAtTime(400 + spd * 18, t, 0.15);
    // バックのうなり・ターボ
    const rev = player.gear === -1 ? clamp(Math.abs(player.vf) / 8, 0, 1) : 0;
    this.whineOsc.frequency.setTargetAtTime(300 + Math.abs(player.vf) * 120, t, 0.05);
    this.whineG.gain.setTargetAtTime(rev * 0.05 * vol, t, 0.05);
    const tn = player.tn && player.tn.turbo;
    const turbo = tn || player.type === 'hatch' || player.spec.diesel ? (tn ? 1.6 : 1) * clamp(player.rpm / player.spec.redline, 0, 1) * player.throttle : 0;
    this.turboOsc.frequency.setTargetAtTime(2600 + 5200 * (player.rpm / player.spec.redline), t, 0.08);
    this.turboG.gain.setTargetAtTime(turbo * 0.018 * vol, t, 0.12);
    // クラクション（改造で音を変えられる）
    if (horn && !this.hornOn) this.hornT = t;
    this.hornOn = horn;
    if (horn) {
      const kind = player.mods ? player.mods.hn : 0, ht = t - this.hornT;
      let F = [[415, 523, 0], [147, 175, 220], [780, 930, 0], [392, 494, 587]][kind] || [0, 0, 0];
      if (kind === 4) { const s = 640 + 260 * Math.sin(ht * 5); F = [s, s * 1.01, 0]; }
      if (kind === 5) { const n = [523, 659, 784, 659, 880, 784, 659, 587][Math.floor(ht / 0.17) % 8]; F = [n, n * 1.25, 0]; }
      if (kind === 6) F = [98, 123, 147]; // 船の汽笛
      if (kind === 7) F = [311, 370, 466]; // 列車
      if (kind === 8) { const n = [660, 660, 880, 990, 1320, 990][Math.floor(ht / 0.09) % 6]; F = [n, n * 0.5, 0]; }
      if (kind === 9) { const i = Math.floor(ht / 0.14), n = [392, 392, 392, 523, 523, 659, 784, 784][Math.min(i, 7)]; F = [n, n * 1.26, n * 1.5]; }
      if (kind === 10) { const n = Math.floor(ht / 0.45) % 2 ? 466 : 622; F = [n, n * 1.005, 0]; }
      this.hornO.forEach((h, i) => { if (F[i]) h.o.frequency.setTargetAtTime(F[i], t, 0.004); h.g.gain.setTargetAtTime(F[i] ? 0.25 : 0, t, 0.004); });
    }
    this.hornG.gain.setTargetAtTime(horn ? 0.32 * vol : 0, t, 0.015);
    // 擦れ
    this.scrapeG.gain.setTargetAtTime(clamp(this.scrapeLevel || 0, 0, 1) * 0.35, t, 0.04);
    this.scrapeLevel = 0;
    }
    // 消火栓
    this.hissG.gain.setTargetAtTime(this.hydrantD < 200 ? clamp(6 / Math.max(3, this.hydrantD), 0, 1) * 0.35 : 0, t, 0.2);
    // 近くの交通（最大 4 台）
    const near = cars.filter((c) => c !== player).map((c) => [c.body.pos.distanceToSquared(cam.position), c]).filter((x) => x[0] < 140 * 140).sort((a, b) => a[0] - b[0]).slice(0, 4).map((x) => x[1]);
    const used = new Set();
    for (const v of this.npcVoices) if (v.car && near.includes(v.car)) used.add(v.car); else this.setVoiceCar(v, null);
    for (const c of near) if (!used.has(c)) { const v = this.npcVoices.find((x) => !x.car); if (v) { this.setVoiceCar(v, c); used.add(c); } }
    for (const v of this.npcVoices) {
      if (!v.car) continue;
      const p = v.car.body.pos;
      if (v.pan.positionX) { v.pan.positionX.value = p.x; v.pan.positionY.value = p.y; v.pan.positionZ.value = p.z; } else v.pan.setPosition(p.x, p.y, p.z);
      this.driveVoice(v, v.car, 0.55);
    }
  }
  setHydrant(d) { this.hydrantD = d; }
  scrape(level) { this.scrapeLevel = Math.max(this.scrapeLevel || 0, level); }

  // ------------------------------------------------ 単発の音
  out(pos) {
    if (this.live >= MAX_LIVE) return null;
    if (!pos) return this.sfx;
    if (!Number.isFinite(pos.x + pos.y + pos.z)) return null;
    if (this.lp && (pos.x - this.lp.x) ** 2 + (pos.z - this.lp.z) ** 2 > 450 * 450) return null; // 遠すぎて聞こえない
    const p = this.ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 8; p.rolloffFactor = 1.1;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
    p.connect(this.sfx);
    setTimeout(() => p.disconnect(), 4000);
    return p;
  }
  noiseBurst(dest, t0, dur, type, f0, f1, q, g) {
    const ctx = this.ctx;
    if (!dest || this.live >= MAX_LIVE || !(g > 0) || !(dur > 0)) return;
    const s = ctx.createBufferSource(); s.buffer = this.white; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    this.live++; s.onended = () => { this.live--; s.disconnect(); };
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t0); e.gain.exponentialRampToValueAtTime(g, t0 + 0.004); e.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(e).connect(dest); s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
  }
  tone(dest, t0, dur, type, f0, f1, g) {
    const ctx = this.ctx;
    if (!dest || this.live >= MAX_LIVE || !(g > 0) || !(dur > 0) || !(f0 > 0)) return;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0);
    this.live++; o.onended = () => { this.live--; o.disconnect(); }; o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t0 + dur);
    const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t0); e.gain.exponentialRampToValueAtTime(g, t0 + 0.005); e.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(e).connect(dest); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  metal(dest, t0, g, base = 1, dur = 0.7) {
    for (const r of [1, 2.76, 5.4, 8.93]) this.tone(dest, t0, dur * (1.2 - r * 0.08), 'sine', 380 * base * r * (0.95 + Math.random() * 0.1), 370 * base * r, g / r ** 0.6 * 0.5);
  }
  crash(vol, pos, metal = true) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    vol = clamp(vol, 0.05, 1.2);
    this.noiseBurst(d, t, 0.25 + vol * 0.3, 'lowpass', 3500, 250, 0.8, 0.9 * vol);
    this.tone(d, t, 0.3, 'sine', 90, 35, 1.0 * vol);
    if (metal) this.metal(d, t + 0.005, 0.35 * vol, 0.8 + Math.random() * 0.5, 0.5 + vol * 0.4);
    if (vol > 0.55) for (let k = 0; k < 6; k++) this.noiseBurst(d, t + 0.03 + Math.random() * 0.35, 0.06, 'highpass', 5000, 7000, 1, 0.15 * vol);
  }
  breakProp(kind, pos, vol) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    vol = clamp(vol, 0.2, 1);
    if (kind === 'lamp' || kind === 'signal' || kind === 'pole') { this.metal(d, t, 0.6 * vol, kind === 'pole' ? 0.6 : 0.9, 1.4); this.noiseBurst(d, t, 0.3, 'lowpass', 2500, 300, 0.7, 0.6 * vol); }
    else if (kind === 'hydrant' || kind === 'mailbox') { this.metal(d, t, 0.45 * vol, 1.6, 0.6); this.tone(d, t, 0.2, 'sine', 120, 50, 0.7 * vol); }
    else if (kind === 'trash') { this.noiseBurst(d, t, 0.25, 'lowpass', 1200, 200, 1, 0.7 * vol); this.tone(d, t, 0.15, 'triangle', 160, 90, 0.4 * vol); }
    else { // 木
      this.noiseBurst(d, t, 0.12, 'bandpass', 1800, 900, 1.5, 0.9 * vol); this.noiseBurst(d, t + 0.05, 0.4, 'lowpass', 900, 150, 0.7, 0.5 * vol); this.tone(d, t, 0.2, 'sine', 110, 60, 0.5 * vol);
    }
  }
  explosion(pos) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.noiseBurst(d, t, 2.6, 'lowpass', 1800, 60, 0.6, 1.3);
    this.tone(d, t, 1.2, 'sine', 70, 22, 1.5);
    this.noiseBurst(d, t, 0.5, 'highpass', 3000, 800, 0.7, 0.5);
    this.metal(d, t + 0.05, 0.3, 0.7, 1.5);
  }
  // 建物が崩れる音: 長い地鳴りと、割れる音の続き（g: 大きさ、dur: 秒）
  collapse(pos, g = 1, dur = 5) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.noiseBurst(d, t, dur + 2, 'lowpass', 420, 50, 0.7, 1.9 * g);
    this.tone(d, t, dur, 'sine', 48, 24, 1.1 * g);
    const n = Math.min(14, Math.round(dur * 2.5));
    for (let k = 0; k < n; k++) this.noiseBurst(d, t + dur * k / n + Math.random() * 0.15, 0.35, 'bandpass', 900 + Math.random() * 1600, 180, 0.8, (0.35 + Math.random() * 0.5) * g);
  }
  cannon(pos) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.noiseBurst(d, t, 1.6, 'lowpass', 2600, 70, 0.7, 1.5);
    this.tone(d, t, 0.7, 'sine', 95, 28, 1.6);
    this.noiseBurst(d, t, 0.18, 'highpass', 2500, 900, 0.7, 0.6);
  }
  // モビルスーツの足音: 低いドスン＋金属のガシャン＋油圧のプシュー
  msStep(pos, g = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.tone(d, t, 0.6, 'sine', 62, 26, 1.3 * g);
    this.noiseBurst(d, t, 0.5, 'lowpass', 900, 60, 0.8, 0.9 * g);
    this.metal(d, t + 0.02, 0.22 * g, 0.32, 0.5);
    this.noiseBurst(d, t + 0.12, 0.45, 'highpass', 5200, 2600, 0.6, 0.12 * g);
  }
  // サイコガンダムの盾の合体: ガシーン（重い当たり＋長く響く金属＋留め金のカチッ）
  dock(pos) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.tone(d, t, 0.45, 'sine', 85, 30, 1.3); this.noiseBurst(d, t, 0.16, 'highpass', 2400, 1200, 0.8, 0.6); this.noiseBurst(d, t, 0.5, 'lowpass', 1500, 120, 0.8, 0.9);
    this.metal(d, t + 0.01, 0.5, 0.42, 1.7); this.metal(d, t + 0.05, 0.3, 0.95, 1.1); this.noiseBurst(d, t + 0.2, 0.05, 'highpass', 4200, 3000, 1, 0.35); this.metal(d, t + 0.2, 0.16, 1.7, 0.3);
  }
  servo(pos, g = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.tone(d, t, 0.32, 'sawtooth', 190, 290, 0.05 * g);
    this.tone(d, t, 0.32, 'square', 95, 140, 0.03 * g);
  }
  beam(pos) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.tone(d, t, 0.55, 'sawtooth', 2400, 260, 0.35);
    this.tone(d, t, 0.4, 'sine', 900, 120, 0.4);
    this.noiseBurst(d, t, 0.35, 'bandpass', 6000, 1200, 2, 0.4);
  }
  boost(pos, dur = 0.9) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.noiseBurst(d, t, dur, 'bandpass', 1400, 500, 0.9, 0.9);
    this.noiseBurst(d, t, dur + 0.3, 'lowpass', 500, 80, 0.7, 0.8);
  }
  saber(pos) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.tone(d, t, 1.4, 'sawtooth', 118, 96, 0.12);
    this.tone(d, t, 1.4, 'sine', 236, 190, 0.1);
    this.noiseBurst(d, t + 0.32, 0.3, 'bandpass', 3200, 420, 1.2, 0.85); this.tone(d, t + 0.34, 0.32, 'sawtooth', 210, 62, 0.2); // ふり抜く瞬間に合わせる
  }
  shift(dir) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this.tone(this.sfx, t, 0.07, 'sine', dir > 0 ? 140 : 110, 60, 0.18);
    this.noiseBurst(this.sfx, t, 0.05, 'bandpass', 900, 500, 2, 0.06);
  }
  // 水しぶき。v: 強さ 0〜1
  splash(pos, v) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    this.noiseBurst(d, t, 0.18 + v * 0.3, 'lowpass', 1500, 260, 0.7, 0.9 * v);
    this.noiseBurst(d, t + 0.03, 0.5 + v * 0.7, 'bandpass', 3400, 900, 0.6, 0.42 * v);
    for (let k = 0; k < 3; k++) this.tone(d, t + 0.12 + k * 0.09 + Math.random() * 0.06, 0.09, 'sine', 420 + Math.random() * 300, 900 + Math.random() * 500, 0.07 * v); // ぽこぽこ
  }
  backfire(pos) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    const n = 1 + Math.floor(Math.random() * 3);
    for (let k = 0; k < n; k++) { const tk = t + k * (0.05 + Math.random() * 0.06); this.noiseBurst(d, tk, 0.09, 'lowpass', 1400, 200, 0.8, 0.8); this.tone(d, tk, 0.06, 'sine', 120, 50, 0.5); }
  }
  honkAt(pos, dur) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, d = this.out(pos);
    if (!d) return;
    const base = 330 + Math.random() * 160;
    for (const r of [1, 1.26]) {
      const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = base * r;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
      const e = this.ctx.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(0.12, t + 0.02); e.gain.setValueAtTime(0.12, t + dur); e.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
      o.connect(f).connect(e).connect(d); o.start(t); o.stop(t + dur + 0.1);
    }
  }
}
