// ボイスチャット（オンライン）。つないでいる WebRTC に、最初から音声の通り道を 8 本作っておく（あとで話し合い直さなくてよい）。
// 参加者 → ホスト: 0 番に自分のマイク。ホスト → 参加者: 0 番にホストのマイク、1〜7 番にほかの参加者の声をそのまま中継する。
// どの番がだれの声かは、ホストが 'vm' で教える。聞こえる大きさは近い人ほど大きく（設定で同じにもできる）。
// 最後の 7 番は車内ラジオ専用（radio.js）: 運転している人 → ホスト → 同じ車の助手席の人。声は 0〜6 番（8 人で足りる）。
import { clamp } from './noise.js';

export const VSLOTS = 8, RSLOT = VSLOTS - 1;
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
// 相手が受けられる音を「ステレオ・高めのビットレート」にする（ラジオの音楽用。声はもともと 1ch なので変わらない）
function hiFi(d) {
  try { if (d && typeof d.sdp === 'string') d.sdp = d.sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)(?![^\r\n]*stereo)/g, '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000'); } catch { /* そのまま */ }
  return d;
}
export async function unpackSdp(s) {
  s = String(s || '');
  if (!s.startsWith('z:')) return hiFi(JSON.parse(s));
  const bin = atob(s.slice(2)), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const txt = await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  return hiFi(JSON.parse(txt));
}

const _buf = new Uint8Array(512);
function level(an) {
  an.getByteTimeDomainData(_buf);
  let s = 0; for (let i = 0; i < _buf.length; i++) { const v = (_buf[i] - 128) / 128; s += v * v; }
  return Math.sqrt(s / _buf.length);
}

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

  async start() {
    if (this.track) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('このブラウザではマイクを使えない');
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { throw new Error(e && e.name === 'NotAllowedError' ? 'マイクが許可されなかった' : 'マイクが見つからない'); }
    this.stream = s; this.track = s.getAudioTracks()[0]; this.muted = false;
    if (!this.track) { this.stop(); throw new Error('マイクが見つからない'); }
    this.track.addEventListener('ended', () => this.stop());
    const ctx = this.ctx();
    if (ctx) { this.micSrc = ctx.createMediaStreamSource(s); this.micAn = ctx.createAnalyser(); this.micAn.fftSize = 512; this.micSrc.connect(this.micAn); }
    this.sendMine();
  }
  stop() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null; this.track = null; this.level = 0;
    if (this.micSrc) { try { this.micSrc.disconnect(); } catch { /* 外れている */ } this.micSrc = null; this.micAn = null; }
    this.sendMine();
  }
  setMute(m) { this.muted = !!m; if (this.track) this.track.enabled = !this.muted; }
  // オンラインを抜けた
  clear() {
    this.stop();
    for (const o of this.outs.values()) this.dropOut(o);
    this.outs.clear(); this.map.clear();
    if (this.GM.radio) this.GM.radio.hear(null);
  }
  // 車内ラジオ（radio.js）を 7 番で送る・中継する・聞く
  radio() {
    const N = this.net, GM = this.GM, R = GM.radio, P = GM.P;
    if (!R) return;
    const mine = R.airing && R.track ? R.track : null;
    const put = (tx, tr) => { if (tx && tx.sender.track !== tr) tx.sender.replaceTrack(tr).catch(() => {}); };
    const peerOf = (id) => { for (const p of N.peers.values()) if (p.id === id) return p; return null; };
    const drv = P.pass ? N.remotes.get(P.pass.id) : null, ra = drv && drv.st && drv.st.ra ? drv.st.ra : '';
    let hear = null;
    if (N.role === 'guest') {
      const h = N.peers.get('host'), tx = h ? audioTx(h.pc)[RSLOT] : null;
      let rider = false; if (mine) for (const r of N.remotes.values()) if (r.st && r.st.pass === N.id) { rider = true; break; }
      put(tx, rider ? mine : null); // 助手席にだれかいるときだけ送る
      if (ra && tx) hear = tx.receiver.track;
    } else {
      for (const p of N.peers.values()) {
        const tx = audioTx(p.pc)[RSLOT]; if (!p.id || !tx) continue;
        const r = N.remotes.get(p.id), d = r && r.st ? r.st.pass : null;
        let tr = null;
        if (d === N.id) tr = mine;
        else if (d) { const q = peerOf(d), dr = N.remotes.get(d); if (q && dr && dr.st && dr.st.ra) { const qt = audioTx(q.pc)[RSLOT]; tr = qt ? qt.receiver.track : null; } }
        put(tx, tr);
      }
      if (ra && drv) { const q = peerOf(drv.id), qt = q ? audioTx(q.pc)[RSLOT] : null; if (qt) hear = qt.receiver.track; }
    }
    R.hear(hear, ra, drv && drv.name);
  }
  // 参加者: ホストから「この番はこの人」
  onMap(m) {
    if (!m || typeof m !== 'object') return;
    this.map.clear();
    for (const [id, k] of Object.entries(m)) if (typeof id === 'string' && Number.isInteger(k) && k >= 0 && k < VSLOTS) this.map.set(id, k);
  }

  // 自分のマイクを 0 番に（ホストなら参加者みんなへ、参加者ならホストへ）
  sendMine() {
    const tr = this.track || null;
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
        if (q === p || k >= RSLOT) continue;
        const src = audioTx(q.pc)[0], r = N.remotes.get(q.id);
        if (!src) continue;
        const tr = r && r.st && r.st.vo ? src.receiver.track : null;
        if (tx[k].sender.track !== tr) tx[k].sender.replaceTrack(tr).catch(() => {});
        m[q.id] = k; k++;
      }
      for (; k < RSLOT && k < tx.length; k++) if (tx[k].sender.track) tx[k].sender.replaceTrack(null).catch(() => {});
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
      this.radio();
      const w = this.wantTracks();
      for (const [id, o] of [...this.outs]) if (w.get(id) !== o.track) { this.dropOut(o); this.outs.delete(id); }
      for (const [id, tr] of w) if (tr && !this.outs.has(id)) { const o = this.makeOut(tr); if (o) this.outs.set(id, o); }
    }
    const GM = this.GM, P = GM.P, CS = GM.CS, vol = clamp(Number(CS.voiceVol ?? 1) || 0, 0, 2), near = CS.voiceNear !== false;
    for (const [id, o] of this.outs) {
      const r = N.remotes.get(id);
      let k = vol;
      if (near && r && r.st) { const d = Math.hypot(r.pos.x - P.pos.x, r.pos.y - P.pos.y, r.pos.z - P.pos.z); k *= clamp(1.2 - d / 150, 0.2, 1); }
      o.g.gain.setTargetAtTime(k, o.g.context.currentTime, 0.1);
      o.lvl = o.lvl * 0.7 + level(o.an) * 0.3;
      if (r) r.talk = o.lvl > 0.015 && !!(r.st && r.st.vo);
    }
    this.level = this.micAn && !this.muted ? this.level * 0.7 + level(this.micAn) * 0.3 : 0;
  }
}
