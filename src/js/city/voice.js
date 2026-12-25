// ボイスチャット（オンライン）。つないでいる WebRTC に、最初から音声の通り道を 8 本作っておく（あとで話し合い直さなくてよい）。
// 参加者 → ホスト: 0 番に自分のマイク。ホスト → 参加者: 0 番にホストのマイク、1〜7 番にほかの参加者の声をそのまま中継する。
// どの番がだれの声かは、ホストが 'vm' で教える。聞こえる大きさは近い人ほど大きく（設定で同じにもできる）。
import { clamp } from './noise.js';
import { buildVoiceFx, hasVfx } from './voicefx.js';

export const VSLOTS = 8;
// 参加者: offer を作る前に通り道を作る
export function addVoiceSlots(pc) { try { for (let i = 0; i < VSLOTS; i++) pc.addTransceiver('audio', { direction: 'sendrecv' }); } catch { /* 音声なし */ } }
// ホスト: offer を受けたあと、answer を作る前に送れるようにする
export function openVoiceSlots(pc) { for (const t of audioTx(pc)) { try { t.direction = 'sendrecv'; } catch { /* 閉じている */ } } }
function audioTx(pc) { try { return pc.getTransceivers().filter((t) => t.receiver && t.receiver.track && t.receiver.track.kind === 'audio'); } catch { return []; } }

// 接続情報（SDP）は音声の分だけ長くなるので縮めて送る（同じ行のくり返しが多いのでよく縮む）
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
export async function packSdp(desc) {
  const txt = JSON.stringify(desc);
  if (typeof CompressionStream === 'undefined') return txt;
  try {
    const buf = await new Response(new Blob([txt]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    return 'z:' + b64(new Uint8Array(buf));
  } catch { return txt; }
}
export async function unpackSdp(s) {
  s = String(s || '');
  if (!s.startsWith('z:')) return JSON.parse(s);
  const bin = atob(s.slice(2)), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const txt = await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  return JSON.parse(txt);
}

const _buf = new Uint8Array(512);
function level(an) {
  an.getByteTimeDomainData(_buf);
  let s = 0; for (let i = 0; i < _buf.length; i++) { const v = (_buf[i] - 128) / 128; s += v * v; }
  return Math.sqrt(s / _buf.length);
}

const mouthOf = (lvl) => clamp((lvl - 0.008) * 7, 0, 1); // 声の大きさ → 口の開き（悪魔博士のコスチュームの口が動く）

export class Voice {
  constructor(net) {
    this.net = net;
    this.stream = null; this.track = null; this.muted = false;
    this.map = new Map();   // 参加者: プレイヤーID → 通り道の番号（ホストが教える）
    this.outs = new Map();  // プレイヤーID → 鳴らしているもの
    this.t = 0; this.level = 0;
  }
  get GM() { return this.net.GM; }
  get on() { return !!this.track; }
  get talking() { return this.on && !this.muted; }
  ctx() { const A = this.GM.audio; if (!A.ctx) { try { A.init(); } catch { /* まだ */ } } return A.ctx; }

  // ---- 声のエフェクト（voicefx.js）。マイク → 加工 → 送る音。ゲームの音とは別の AudioContext で
  fxContext() {
    if (!this.fxCtx) { const A = window.AudioContext || window.webkitAudioContext; try { this.fxCtx = A ? new A({ latencyHint: 'interactive' }) : null; } catch { this.fxCtx = null; } }
    if (this.fxCtx && this.fxCtx.state !== 'running') this.fxCtx.resume().catch(() => {});
    return this.fxCtx;
  }
  makeFx(stream) {
    const ctx = this.fxContext(); if (!ctx) return null;
    const src = ctx.createMediaStreamSource(stream), f = buildVoiceFx(ctx, src, this.GM.CS.vfx), dst = ctx.createMediaStreamDestination(); f.out.connect(dst);
    return { stream: dst.stream, track: dst.stream.getAudioTracks()[0], stop() { f.stop(); try { src.disconnect(); } catch { /* 外れている */ } dst.stream.getTracks().forEach((t) => t.stop()); } };
  }
  // 服屋で変えたとき・マイクを入れたときに作り直す
  setFx() {
    const old = this.fx; this.fx = null;
    if (this.stream && hasVfx(this.GM.CS.vfx)) { try { this.fx = this.makeFx(this.stream); } catch (e) { console.warn(e); } }
    this.sendMine(); if (old) old.stop();
  }
  outTrack() { // 加工の準備ができていないうちは、素の声が流れないように待つ（作れない端末だけ素の声）
    return this.fx ? this.fx.track : this.track;
  }
  // 試し聞き: 3 秒録って、加工した声を聞かせる。say(文) で進み具合を伝える
  async tryFx(say) {
    if (this.trying) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') { say('このブラウザでは試し聞きができません'); return; }
    if (this.on && this.muted) { say('ミュートを解除してから試してください'); return; }
    this.trying = true; let own = null, fx = null; const ctx = this.fxContext();
    try {
      let s = this.stream;
      if (!s) { say('マイクを準備しています…'); s = own = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
      if (ctx && ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 800))]);
      fx = this.makeFx(s); if (!fx) throw new Error('fx');
      const rec = new MediaRecorder(fx.stream), parts = []; rec.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
      const done = new Promise((r) => { rec.onstop = r; }); rec.start();
      for (let i = 3; i > 0; i--) { say(`録音中… 何か話してください（あと ${i} 秒）`); await new Promise((r) => setTimeout(r, 1000)); }
      rec.stop(); await done;
      if (own) { own.getTracks().forEach((t) => t.stop()); own = null; }
      const buf = await ctx.decodeAudioData(await new Blob(parts, { type: rec.mimeType }).arrayBuffer()), p = ctx.createBufferSource(); p.buffer = buf; p.connect(ctx.destination);
      say('再生中…'); const end = new Promise((r) => { p.onended = r; setTimeout(r, buf.duration * 1000 + 800); }); p.start(); await end; say('');
    } catch (e) { say(e && e.name === 'NotAllowedError' ? 'マイクが許可されていません' : e && e.name === 'NotFoundError' ? 'マイクが見つかりません' : '試し聞きができませんでした'); }
    finally { if (own) own.getTracks().forEach((t) => t.stop()); if (fx) fx.stop(); this.trying = false; }
  }

  async start() {
    if (this.track) return;
    if (hasVfx(this.GM.CS.vfx)) this.fxContext(); // タップの中で用意しておく
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('このブラウザではマイクを使えない');
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { throw new Error(e && e.name === 'NotAllowedError' ? 'マイクが許可されなかった' : 'マイクが見つからない'); }
    this.stream = s; this.track = s.getAudioTracks()[0]; this.muted = false;
    if (!this.track) { this.stop(); throw new Error('マイクが見つからない'); }
    this.track.addEventListener('ended', () => this.stop());
    const ctx = this.ctx();
    if (ctx) { this.micSrc = ctx.createMediaStreamSource(s); this.micAn = ctx.createAnalyser(); this.micAn.fftSize = 512; this.micSrc.connect(this.micAn); }
    this.setFx();
  }
  stop() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null; this.track = null; this.level = 0;
    if (this.fx) { this.fx.stop(); this.fx = null; }
    if (this.micSrc) { try { this.micSrc.disconnect(); } catch { /* 外れている */ } this.micSrc = null; this.micAn = null; }
    this.sendMine();
  }
  setMute(m) { this.muted = !!m; if (this.track) this.track.enabled = !this.muted; }
  // オンラインを抜けた
  clear() {
    this.stop();
    for (const o of this.outs.values()) this.dropOut(o);
    this.outs.clear(); this.map.clear();
    if (this.GM.P && this.GM.P.person) this.GM.P.person.mouth = undefined;
  }
  // 参加者: ホストから「この番はこの人」
  onMap(m) {
    if (!m || typeof m !== 'object') return;
    this.map.clear();
    for (const [id, k] of Object.entries(m)) if (typeof id === 'string' && Number.isInteger(k) && k >= 0 && k < VSLOTS) this.map.set(id, k);
  }

  // 自分のマイクを 0 番に（ホストなら参加者みんなへ、参加者ならホストへ）
  sendMine() {
    if (this.fx) this.fxContext(); // 止められていたら起こす
    const tr = this.outTrack() || null;
    for (const p of this.net.peers.values()) {
      const tx = audioTx(p.pc)[0];
      if (tx && tx.sender.track !== tr) tx.sender.replaceTrack(tr).catch(() => {});
    }
  }
  // ホスト: ほかの参加者の声を、それぞれの参加者へ中継する（話していない人の分は送らない）
  hostRoute() {
    const N = this.net, list = [...N.peers.values()].filter((p) => p.id);
    for (const p of list) {
      const tx = audioTx(p.pc);
      if (tx.length < 2) continue;
      const m = { [N.id]: 0 };
      let k = 1;
      for (const q of list) {
        if (q === p || k >= tx.length) continue;
        const src = audioTx(q.pc)[0], r = N.remotes.get(q.id);
        if (!src) continue;
        const tr = r && r.st && r.st.vo ? src.receiver.track : null;
        if (tx[k].sender.track !== tr) tx[k].sender.replaceTrack(tr).catch(() => {});
        m[q.id] = k; k++;
      }
      for (; k < tx.length; k++) if (tx[k].sender.track) tx[k].sender.replaceTrack(null).catch(() => {});
      const key = JSON.stringify(m);
      if (p.vmKey !== key) { p.vmKey = key; N.sendTo(p, { t: 'vm', m }, true); }
    }
  }
  // だれの声がどの受け口に来るか
  wantTracks() {
    const N = this.net, w = new Map();
    if (N.role === 'host') {
      for (const p of N.peers.values()) { const tx = audioTx(p.pc)[0]; if (p.id && tx) w.set(p.id, tx.receiver.track); }
    } else {
      const h = N.peers.get('host');
      if (h) { const tx = audioTx(h.pc); for (const [id, k] of this.map) if (tx[k] && id !== N.id) w.set(id, tx[k].receiver.track); }
    }
    return w;
  }
  makeOut(track) {
    const ctx = this.ctx();
    if (!ctx) return null;
    const ms = new MediaStream([track]);
    // Chrome は、受けた音を audio 要素にもつながないと Web Audio で無音になる（要素の音は消しておく）
    const el = new Audio(); el.muted = true; el.srcObject = ms; el.play().catch(() => {});
    const src = ctx.createMediaStreamSource(ms), an = ctx.createAnalyser(), g = ctx.createGain();
    an.fftSize = 512; g.gain.value = 0;
    src.connect(an); an.connect(g); g.connect(ctx.destination);
    return { track, el, src, an, g, lvl: 0 };
  }
  dropOut(o) { try { o.src.disconnect(); o.an.disconnect(); o.g.disconnect(); } catch { /* 外れている */ } try { o.el.pause(); o.el.srcObject = null; } catch { /* 消えている */ } }

  update(dt) {
    const N = this.net;
    if (!N.role) return;
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.5;
      this.sendMine();
      if (N.role === 'host') this.hostRoute();
      const w = this.wantTracks();
      for (const [id, o] of [...this.outs]) if (w.get(id) !== o.track) { this.dropOut(o); this.outs.delete(id); }
      for (const [id, tr] of w) if (tr && !this.outs.has(id)) { const o = this.makeOut(tr); if (o) this.outs.set(id, o); }
    }
    const GM = this.GM, P = GM.P, CS = GM.CS, vol = clamp(Number(CS.voiceVol ?? 1) || 0, 0, 2), near = CS.voiceNear !== false;
    for (const r of N.remotes.values()) if (r.person && !(r.st && r.st.vo)) r.person.mouth = undefined;
    for (const [id, o] of this.outs) {
      const r = N.remotes.get(id);
      let k = vol;
      if (near && r && r.st) { const d = Math.hypot(r.pos.x - P.pos.x, r.pos.y - P.pos.y, r.pos.z - P.pos.z); k *= clamp(1.2 - d / 150, 0.2, 1); }
      o.g.gain.setTargetAtTime(k, o.g.context.currentTime, 0.1);
      o.lvl = o.lvl * 0.7 + level(o.an) * 0.3;
      if (r) r.talk = o.lvl > 0.015 && !!(r.st && r.st.vo);
      if (r && r.person && r.st && r.st.vo) r.person.mouth = mouthOf(o.lvl);
    }
    this.level = this.micAn && !this.muted ? this.level * 0.7 + level(this.micAn) * 0.3 : 0;
    if (P.person) P.person.mouth = this.on ? mouthOf(this.level) : undefined; // マイクを切っているときは元の顔
  }
}
