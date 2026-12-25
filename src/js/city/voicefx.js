// ボイスチャットの声のエフェクト（服屋・クローゼットの「ボイス」）。送る前の自分の声にかけるので、相手は何もしなくてよい。
// 1 種 = 部品をつなぐ順の表。行を足せば増える
import { clamp } from './noise.js';

export const VOICE_FX = [
  ['高さを変える', [
    ['low', '低い声', [['pitch', -4]]], ['high', '高い声', [['pitch', 4]]], ['child', '子ども', [['pitch', 6], ['peak', 3000, 5]]], ['helium', 'ヘリウム', [['pitch', 11]]],
    ['giant', '巨人', [['pitch', -9], ['peak', 140, 7], ['rev', 0.9, 0.25]]], ['kaiju', '怪獣', [['layer', [-12, 1], [-17, 0.8]], ['drive', 6], ['low', 2200], ['rev', 1.4, 0.3]]],
  ]],
  ['キャラクター', [
    ['robot', 'ロボット', [['ring', 48, 'square'], ['comb', 9, 0.6], ['high', 160]]], ['cyborg', 'サイボーグ', [['layer', [0, 0.8], [-5, 0.8]], ['comb', 5, 0.7], ['peak', 1800, 6]]], ['mask', 'マスク越し', [['pitch', -3], ['comb', 2.6, 0.55], ['peak', 900, 5], ['low', 4200], ['rev', 0.5, 0.18]]],
    ['aku', 'メタル', [['pitch', -2], ['comb', 4.4, 0.62], ['band', 220, 4500], ['drive', 2], ['echo', 90, 0.25, 0.3]]], ['demon', '悪魔', [['layer', [-5, 1], [-12, 0.9], [-11.6, 0.5]], ['drive', 3], ['rev', 1.8, 0.35]]], ['alien', '宇宙人', [['pitch', 5], ['ring', 190, 'sine', 0.6], ['vib', 6, 2.2]]],
    ['ghost', '幽霊', [['pitch', 2], ['vib', 4.5, 3], ['trem', 3, 0.5], ['rev', 3, 0.7]]], ['bug', '虫', [['pitch', 10], ['trem', 32, 0.85], ['high', 500]]], ['duo', '二人組', [['layer', [4, 0.9], [-4, 0.9]]]], ['choir', '大合唱', [['layer', [0, 0.8], [0.25, 0.7], [-0.3, 0.7], [12, 0.35], [-12, 0.5], [7, 0.3]], ['rev', 2.2, 0.4]]],
  ]],
  ['機械', [
    ['radio', '無線', [['band', 500, 2600], ['drive', 5], ['noise', 0.012]]], ['phone', '電話', [['band', 320, 3300], ['peak', 1500, 5]]], ['mega', '拡声器', [['band', 600, 4500], ['drive', 9], ['echo', 130, 0.2, 0.25]]], ['old', '古いラジオ', [['band', 350, 2300], ['vib', 0.9, 1.5], ['drive', 3], ['noise', 0.02]]],
    ['bit', '8 ビット', [['crush', 7], ['low', 3500]]], ['broken', '壊れたスピーカー', [['drive', 28], ['trem', 13, 0.7], ['band', 250, 3000]]], ['fan', '扇風機', [['trem', 11, 0.8], ['vib', 11, 1.2]]],
  ]],
  ['場所', [
    ['echo', 'こだま', [['echo', 330, 0.5, 0.6]]], ['cave', '洞窟', [['rev', 3.2, 0.6], ['echo', 210, 0.35, 0.3]]], ['hall', '大ホール', [['rev', 2.2, 0.45]]], ['tunnel', 'トンネル', [['echo', 75, 0.62, 0.5], ['peak', 420, 5], ['rev', 1.2, 0.3]]], ['water', '水中', [['low', 620], ['vib', 2.3, 3], ['peak', 380, 6]]],
  ]],
];
// 音量をそろえる倍率（同じ声を通して測った値から）
const LV = { kaiju: 0.33, aku: 0.35, demon: 0.43, radio: 0.38, mega: 0.36, old: 0.38, robot: 0.85, alien: 1.8, ghost: 1.8, bug: 2.2, choir: 1.8, fan: 1.6, cave: 1.5, tunnel: 0.7, water: 0.7, duo: 1.3, echo: 0.8 };
const BY = new Map(VOICE_FX.flatMap(([, L]) => L).map((f) => [f[0], f]));
export function safeVfx(v) {
  const o = v && typeof v === 'object' ? v : {}, n = (x, d) => (Number.isFinite(Number(x ?? d)) ? Number(x ?? d) : d);
  return { k: BY.has(o.k) ? o.k : '', p: clamp(Math.round(n(o.p, 0)), -12, 12), w: clamp(Math.round(n(o.w, 100)), 10, 100) };
}
export const hasVfx = (v) => { const c = safeVfx(v); return !!(c.k || c.p); };

// input: 声の入り口のノード。{ out, stop } を返す
export function buildVoiceFx(ctx, input, cfg) {
  const c = safeVfx(cfg), run = [], nodes = [], N = (n) => (nodes.push(n), n), t0 = ctx.currentTime + 0.02;
  const gain = (v) => { const g = N(ctx.createGain()); g.gain.value = v; return g; };
  const osc = (hz, type = 'sine') => { const o = N(ctx.createOscillator()); o.type = type; o.frequency.value = hz; o.start(t0); run.push(o); return o; };
  const filt = (type, hz, q = 0.8, db = 0) => { const f = N(ctx.createBiquadFilter()); f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = db; return f; };
  const loop = (buf, off = 0) => { const s = N(ctx.createBufferSource()); s.buffer = buf; s.loop = true; s.start(t0, off); run.push(s); return s; };
  const shape = (fn) => { const w = N(ctx.createWaveShaper()), a = new Float32Array(2049); for (let i = 0; i < 2049; i++) a[i] = fn(i / 1024 - 1); w.curve = a; return w; };
  const chain = (...a) => { for (let i = 0; i + 1 < a.length; i++) a[i].connect(a[i + 1]); return a[a.length - 1]; };
  // 声の高さ: 長さの変わる遅れ 2 本を、交互に重ねて切れ目を消す（半音 st）
  const pitch = (x, st) => {
    if (Math.abs(st) < 0.01) return x;
    const r = 2 ** (clamp(st, -24, 24) / 12), T = 0.085, len = Math.round(T * ctx.sampleRate), D = Math.abs(1 - r) * T, out = gain(1);
    const ramp = ctx.createBuffer(1, len, ctx.sampleRate), win = ctx.createBuffer(1, len, ctx.sampleRate), a = ramp.getChannelData(0), b = win.getChannelData(0);
    for (let i = 0; i < len; i++) { const u = i / len; a[i] = 0.004 + (r > 1 ? 1 - u : u) * D; b[i] = Math.sin(Math.PI * u) ** 2; }
    for (const off of [0, T / 2]) { const d = N(ctx.createDelay(1)), g = gain(0); d.delayTime.value = 0; loop(ramp, off).connect(d.delayTime); loop(win, off).connect(g.gain); chain(x, d, g, out); }
    return out;
  };
  const B = {
    pitch: (x, st) => pitch(x, st),
    layer: (x, ...L) => { const o = gain(1 / Math.sqrt(L.length)); for (const [st, v] of L) { const g = gain(v); pitch(x, st).connect(g); g.connect(o); } return o; },
    ring: (x, hz, type, wet = 1) => { const g = gain(0), o = gain(1), dry = gain(1 - wet), k = gain(wet * 1.3); osc(hz, type).connect(g.gain); chain(x, g, k, o); chain(x, dry, o); return o; },
    comb: (x, ms, fb) => { const o = gain(0.75), d = N(ctx.createDelay(0.2)), g = gain(fb); d.delayTime.value = Math.max(ms / 1000, 0.0001); x.connect(o); chain(x, d, o); chain(d, g, d); return o; },
    echo: (x, ms, fb, wet) => { const o = gain(1), d = N(ctx.createDelay(1)), g = gain(fb), w = gain(wet); d.delayTime.value = ms / 1000; x.connect(o); chain(x, d, w, o); chain(d, g, d); return o; },
    rev: (x, sec, wet) => {
      const n = Math.round(sec * ctx.sampleRate), ir = ctx.createBuffer(1, n, ctx.sampleRate), a = ir.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2.6;
      const cv = N(ctx.createConvolver()), o = gain(1), w = gain(wet * 1.6), dry = gain(1 - wet * 0.5); cv.buffer = ir; chain(x, cv, w, o); chain(x, dry, o); return o;
    },
    trem: (x, hz, k) => { const g = gain(1 - k / 2), m = gain(k / 2); chain(osc(hz), m).connect(g.gain); return chain(x, g); },
    vib: (x, hz, ms) => { const d = N(ctx.createDelay(0.1)), m = gain(ms / 1000); d.delayTime.value = ms / 1000 + 0.004; chain(osc(hz), m).connect(d.delayTime); return chain(x, d); },
    band: (x, lo, hi) => chain(x, filt('highpass', lo), filt('highpass', lo), filt('lowpass', hi), filt('lowpass', hi)),
    low: (x, hz) => chain(x, filt('lowpass', hz), filt('lowpass', hz)), high: (x, hz) => chain(x, filt('highpass', hz)), peak: (x, hz, db) => chain(x, filt('peaking', hz, 1.1, db)),
    drive: (x, k) => chain(x, gain(1 + k * 0.5), shape((v) => Math.tanh(v * (1 + k * 0.5))), gain(1 / (1 + k * 0.09))),
    crush: (x, n) => chain(x, gain(2), shape((v) => Math.round(v * n) / n), gain(0.6)),
    noise: (x, v) => { const n = ctx.sampleRate, b = ctx.createBuffer(1, n, n), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = Math.random() * 2 - 1; const o = gain(1); x.connect(o); chain(loop(b), filt('bandpass', 1800, 0.6), gain(v), o); return o; },
  };
  let x = gain(1); input.connect(x); const src = x;
  x = pitch(x, c.p); const base = x;
  if (c.k) for (const [b, ...a] of BY.get(c.k)[2]) x = B[b](x, ...a);
  if (LV[c.k]) x = chain(x, gain(LV[c.k]));
  const out = N(ctx.createDynamicsCompressor()); out.threshold.value = -16; out.ratio.value = 5; out.attack.value = 0.004; out.release.value = 0.12;
  if (c.k && c.w < 100) { const k = c.w / 100, a = gain(k), b = gain(1 - k); chain(x, a, out); chain(base, b, out); } else x.connect(out);
  return { out, stop() { try { input.disconnect(src); } catch { /* 外れている */ } for (const s of run) try { s.stop(); } catch { /* 止まっている */ } for (const n of nodes) try { n.disconnect(); } catch { /* 外れている */ } } };
}
