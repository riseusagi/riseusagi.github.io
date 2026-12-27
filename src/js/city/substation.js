// 地下鉄の駅とトンネル: タイル・石の床・道床などの素材、天井の蛍光灯の明るさ（画素ごとに計算）、柱・広告・駅名標・発車標・自販機・ベンチ、入口の階段
// 位置は線に沿った座標で書く: o 横（右が +）、h レール面からの高さ（階段だけは実際の高さ）、s 線に沿った位置
import * as THREE from 'three';
import { MeshBuilder } from './meshbuilder.js';
import { normalTex } from './textures.js';
import { rng, hash01 } from './noise.js';
import { frame, railY, entrances, stairFloor, ostatic } from './rail.js';

const FL = 1.1, W = 8, EDGE = 3.75, CEIL = 4.3, TOP = 5.0, HALF = 45, LAMP_O = 5.4; // ホームの高さ・壁・ホームの端・ホームの天井・線路の上の天井・駅の長さの半分・照明の位置
const TW = 4.4, TH = 5.2;
const JP = '"Hiragino Sans","Yu Gothic UI","Noto Sans JP","Meiryo",sans-serif';
const STEEL = [0.62, 0.64, 0.66], DARK = [0.1, 0.105, 0.11], WHITE = [1, 1, 1];

// ---------------------------------------------------------------- 素材
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function finish(t, m) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / m[0], 1 / m[1]); return t; }
// fn(x, y, o): o = [r, g, b, 高さ, ラフネス]（色は 0〜255、残りは 0〜1）。m: 絵 1 枚の大きさ（m）
export function surface(w, h, m, bump, fn) {
  const c = canvas(w, h), r = canvas(w, h), cx = c.getContext('2d'), rx = r.getContext('2d'), ci = cx.createImageData(w, h), ri = rx.createImageData(w, h), H = new Float32Array(w * h), o = [0, 0, 0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    fn(x, y, o); const i = y * w + x, j = i * 4;
    ci.data[j] = o[0]; ci.data[j + 1] = o[1]; ci.data[j + 2] = o[2]; ci.data[j + 3] = 255; H[i] = o[3];
    ri.data[j] = 255; ri.data[j + 1] = o[4] * 255; ri.data[j + 2] = 0; ri.data[j + 3] = 255;
  }
  cx.putImageData(ci, 0, 0); rx.putImageData(ri, 0, 0);
  const map = new THREE.CanvasTexture(c), rough = new THREE.CanvasTexture(r), touch = matchMedia('(pointer: coarse)').matches; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; rough.anisotropy = 4;
  return { map: finish(map, m), roughnessMap: finish(rough, m), ...(touch ? {} : { normalMap: finish(normalTex(H, w, h, bump), m) }) }; // スマホは凹凸の絵を使わない（軽量化）
}
export function noise(size, period, seed) { // つなぎ目のないノイズ
  const r = rng(seed), g = new Float32Array(period * period).map(() => r()), sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => { const fx = x / size * period, fy = y / size * period, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy), a = (i, j) => g[((j % period) + period) % period * period + ((i % period) + period) % period]; return (a(ix, iy) * (1 - tx) + a(ix + 1, iy) * tx) * (1 - ty) + (a(ix, iy + 1) * (1 - tx) + a(ix + 1, iy + 1) * tx) * ty; };
}
function makeTile() { // 20×10cm の釉薬タイル（0.8m 分）
  const r = rng(301), tone = [...Array(32)].map(() => [r(), r(), r()]), n = noise(512, 24, 302);
  return surface(512, 512, [0.8, 0.8], 5, (x, y, o) => {
    const i = x >> 7, j = y >> 6, u = x & 127, v = y & 63, e = Math.min(u, 127 - u, v, 63 - v), T = tone[j * 4 + i], g = e < 1.6;
    if (g) { const k = 142 + n(x, y) * 34; o[0] = k; o[1] = k - 2; o[2] = k - 8; o[3] = 0; o[4] = 0.85; return; }
    const k = 226 + T[0] * 15 + (n(x, y) - 0.5) * 8; o[0] = k; o[1] = k - 1 - T[1] * 3; o[2] = k - 6 - T[1] * 6; o[3] = Math.min(1, (e - 1.6) / 4) * 0.8 + (T[2] - 0.5) * (u / 127 - 0.5) * 0.3; o[4] = 0.16 + T[1] * 0.08;
  });
}
function makeFloor() { // 60cm 角の石の床（1.2m 分）
  const r = rng(311), tone = [r(), r(), r(), r()], sp = new Float32Array(512 * 512).map(() => r()), n = noise(512, 6, 312), n2 = noise(512, 60, 313);
  return surface(512, 512, [1.2, 1.2], 2.2, (x, y, o) => {
    const u = x & 255, v = y & 255, e = Math.min(u, 255 - u, v, 255 - v), q = sp[y * 512 + x], b = n2(x, y);
    if (e < 1.2) { o[0] = 96; o[1] = 94; o[2] = 90; o[3] = 0; o[4] = 0.8; return; }
    let k = 168 + tone[(y >> 8) * 2 + (x >> 8)] * 16 + (n(x, y) - 0.5) * 12 + (b - 0.5) * 20; if (q > 0.93) k -= 48; else if (q < 0.06) k += 30;
    o[0] = k; o[1] = k - 2; o[2] = k - 7; o[3] = 0.8; o[4] = 0.24 + n(x, y) * 0.16;
  });
}
function makeConc() { // 打ちっぱなしのコンクリート（4m 分、型枠の線と穴）
  const a = noise(512, 5, 321), b = noise(512, 22, 322), c = noise(512, 120, 323), d = noise(512, 9, 324);
  return surface(512, 512, [4, 4], 3, (x, y, o) => {
    const u = x & 255, v = y & 255, e = Math.min(u, v), hx = Math.abs((x & 127) - 64), hy = Math.abs((y & 127) - 64), hole = hx * hx + hy * hy < 10;
    const drip = Math.max(0, d(x, y * 0.12) - 0.6) * 90; let k = 150 + (a(x, y) - 0.5) * 34 + (b(x, y) - 0.5) * 22 + (c(x, y) - 0.5) * 16 - drip; if (e < 1.5) k -= 26; if (hole) k -= 60;
    o[0] = k; o[1] = k - 2; o[2] = k - 7; o[3] = (e < 1.5 ? 0.2 : 0.6) + c(x, y) * 0.3 - (hole ? 0.5 : 0); o[4] = 0.86;
  });
}
function makeTrack() { // 砂利と PC まくらぎ（横 2.6m × 線に沿って 1.3m に 2 本）
  const w = 512, h = 256, r = rng(331), H = new Float32Array(w * h), T = new Float32Array(w * h);
  for (let k = 0; k < 5200; k++) { // 石を 1 つずつ置く
    const x0 = r() * w, y0 = r() * h, R = 3 + r() * 5, z = r() * 0.5, t = r(), f = 0.6 + r() * 0.8;
    for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) { const q = 1 - (x * x * f + y * y / f) / (R * R); if (q <= 0) continue; const i = ((y0 + y + h * 2) % h | 0) * w + ((x0 + x + w * 2) % w | 0), v = z + Math.sqrt(q) * 0.45; if (v > H[i]) { H[i] = v; T[i] = t; } }
  }
  const n = noise(512, 40, 332);
  return surface(w, h, [2.6, 1.3], 7, (x, y, o) => {
    const v = (y & 127) - 64, a = Math.abs(v), i = y * w + x, rail = Math.min(Math.abs(x - (0.55 / 2.6) * w), Math.abs(x - (2.05 / 2.6) * w)), rust = Math.max(0, 1 - rail / 40);
    if (a < 24 && x > 30 && x < w - 30) { const k = 142 + (n(x, y) - 0.5) * 34 - rust * 34; o[0] = k + rust * 14; o[1] = k - 3; o[2] = k - 10 - rust * 10; o[3] = 1.5 - Math.max(0, a - 19) * 0.1; o[4] = 0.85; if (rail < 17 && a < 11) { o[0] = o[1] = o[2] = 52; o[3] = 1.7; o[4] = 0.5; } return; }
    const k = 34 + H[i] * 62 + T[i] * 34; o[0] = k + rust * 16 + 2; o[1] = k - 1; o[2] = k - 7 - rust * 8; o[3] = H[i]; o[4] = 0.95;
  });
}
function makeTactile() { // 点字ブロック（30cm 角、5×5 の点）
  const n = noise(128, 14, 341);
  return surface(128, 128, [0.3, 0.3], 5, (x, y, o) => {
    const u = ((x * 5 / 128) % 1 - 0.5) * 60, v = ((y * 5 / 128) % 1 - 0.5) * 60, d = Math.hypot(u, v), e = Math.min(x, y), p = Math.max(0, Math.min(1, (17 - d) / 5)), k = (n(x, y) - 0.5) * 22 + p * 14 - (e < 1 ? 60 : 0);
    o[0] = 216 + k; o[1] = 168 + k; o[2] = 34 + k * 0.5; o[3] = p; o[4] = 0.55;
  });
}

// 天井の照明: 2 本の長い光の列（階段は 1 本）からの明るさを、面の向きと距離から計算する。床やタイルには照明の映りこみも足す
// aL = [横, 高さ, 線に沿った位置（駅の中心から・階段は出口から）, 線の向き + 10 × 種類（0 駅とトンネル・1 階段）]
function lit(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aL;\nvarying vec4 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = aL;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vL;').replace('#include <aomap_fragment>', `#include <aomap_fragment>
    {
      float kd = floor((vL.w + 5.) / 10.), th = vL.w - kd * 10.; bool st = kd > .5;
      vec3 sT = vec3(sin(th), 0., cos(th)), sR = vec3(-cos(th), 0., sin(th));
      vec3 nw = inverseTransformDirection(normal, viewMatrix), vw = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
      vec3 nl = vec3(dot(nw, sR), nw.y, dot(nw, sT)), vl = vec3(dot(vw, sR), vw.y, dot(vw, sT));
      float LO = st ? 0. : ${LAMP_O.toFixed(2)}, LH = st ? 2.62 : ${(CEIL - 0.02).toFixed(2)}, HL = st ? 500. : 43., day = st ? smoothstep(-5., 3., vL.z) : 0.;
      float E = 0., F0 = 0.;
      for (int i = 0; i < 2; i++) {
        vec2 v = vec2((i == 0 ? LO : -LO) - vL.x, max(LH - vL.y, .05)); float d = max(length(v), .35); v /= d;
        float z1 = -HL - vL.z, z2 = HL - vL.z, q1 = inversesqrt(z1 * z1 + d * d), q2 = inversesqrt(z2 * z2 + d * d), F = .5 * (z2 * q2 - z1 * q1);
        F0 += F * .5; E += (max(dot(nl.xy, v), 0.) * (.3 + .7 * v.y) * F / d + max(nl.z * (q1 - q2) * sign(1.), 0.) * .8) * (st ? .75 : 1.75);
      }
      E += F0 * (.2 + .1 * max(-nl.y, 0.) + .04 * nl.y + .32 * abs(nl.z));
      float dz = abs(vL.z);
      if (!st) { // トンネルの壁の灯り（20m おき）
        float z = mod(dz - 45., 20.) - 10.; vec3 v = vec3((vL.x > 0. ? 4.05 : -4.05) - vL.x, 3.4 - vL.y, -z * sign(vL.z)); float d = length(v) + .25;
        E += step(45.02, dz) * (max(dot(nl, v / d), 0.) * 1.5 / (.5 + d * d) + .012);
      }
      // 角の暗がり
      float ao = 1.;
      if (!st && dz < 45.02) { float wd = 8. - abs(vL.x), fh = abs(vL.y - 1.1); ao = abs(nl.y) > .5 ? mix(.62, 1., smoothstep(0., .7, wd)) : mix(.6, 1., smoothstep(0., .6, fh)) * mix(.75, 1., smoothstep(0., .5, 4.3 - vL.y)); if (vL.y < .9) ao *= .55; }
      else if (st) ao = mix(.7, 1., smoothstep(0., .5, abs(nl.y) > .5 ? 1.2 - abs(vL.x) : vL.y));
      // 照明の映りこみ
      vec3 r = reflect(-vl, nl); float spec = 0.;
      if (r.y > .03 && vL.y < LH - .1) {
        float t = (LH - vL.y) / r.y, po = vL.x + r.x * t, pz = vL.z + r.z * t, w = .1 + min(t, 14.) * roughnessFactor * roughnessFactor * 1.6, a = (abs(po) - LO) / w, seg = abs(fract(pz / 2.5) - .5);
        spec = exp(-a * a) * min(1., .13 / w) * step(abs(pz), HL) * mix(smoothstep(.5, .44, seg), 1., clamp(w * 1.5, 0., 1.));
      }
      float fr = .04 + .96 * pow(1. - clamp(dot(nl, vl), 0., 1.), 5.) * (1. - roughnessFactor * .7);
      reflectedLight.directDiffuse *= day; reflectedLight.directSpecular *= day; reflectedLight.indirectDiffuse *= mix(.12, 1., day); reflectedLight.indirectSpecular *= mix(.35, 1., day);
      totalEmissiveRadiance += (diffuseColor.rgb * E * ao + spec * fr * 5.) * vec3(1., .985, .95) * (1. - day * .6);
    }`);
  };
  mat.customProgramCacheKey = () => 'sublit';
  return mat;
}

// ---------------------------------------------------------------- 共通の絵（自販機・券売機・路線図など）
export const ART = { vendA: [0, 0, 256, 512], vendB: [256, 0, 256, 512], door: [512, 0, 256, 512], hyd: [768, 0, 256, 256], bin: [768, 256, 256, 256], ticket: [0, 512, 512, 512], map: [512, 512, 512, 256], time: [512, 768, 256, 256], queue: [768, 768, 256, 128], no: [768, 896, 256, 128] };
function drawArt() {
  const c = canvas(1024, 1024), x = c.getContext('2d'), r = rng(351), B = (col, a, b, w, h, rr = 0) => { x.fillStyle = col; x.beginPath(); x.roundRect(a, b, w, h, rr); x.fill(); }, T = (s, a, b, px, col, al = 'center', w = 1e3) => { x.fillStyle = col; x.textAlign = al; x.font = `bold ${px}px ${JP}`; x.fillText(s, a, b, w); };
  x.textBaseline = 'middle';
  for (const [k, ttl, base, lab] of [['vendA', 'つめたい', '#c9202c', '#1f62c9'], ['vendB', 'あったか～い', '#1d5fb8', '#d2342c']]) { // 自動販売機
    const [X, Y] = ART[k]; B(base, X, Y, 256, 512); B('#f4f7f8', X + 14, Y + 40, 228, 300, 6); T(k === 'vendA' ? 'DRINK STAND' : 'HOT & COLD', X + 128, Y + 21, 22, '#fff');
    for (let j = 0; j < 3; j++) {
      B('#d5dbde', X + 18, Y + 122 + j * 98, 220, 16); for (let i = 0; i < 7; i++) {
        const cx = X + 24 + i * 31, cy = Y + 50 + j * 98, hue = Math.floor(r() * 360), can = r() < 0.5; B(`hsl(${hue} 72% 46%)`, cx, cy + (can ? 16 : 6), 22, can ? 54 : 64, 5); if (!can) B('#eee', cx + 6, cy, 10, 9, 2); B('rgba(255,255,255,.35)', cx + 3, cy + 18, 4, 48, 2); B('#fff', cx + 4, cy + 34, 14, 14, 2);
        B(r() < 0.12 ? '#d33' : '#2ea3ff', cx + 1, Y + 128 + j * 98, 20, 7, 2);
      }
      T(j === 2 && k === 'vendB' ? 'あったか～い' : ttl, X + 128, Y + 116 + j * 98 - 4, 0.1, lab);
      B(j < 2 && k === 'vendA' ? '#1f62c9' : lab, X + 18, Y + 138 + j * 98, 220, 8);
    }
    B('#20242a', X + 176, Y + 356, 62, 84, 5); B('#38f0a0', X + 184, Y + 364, 46, 18); T('130', X + 207, Y + 374, 15, '#04331e'); B('#777', X + 196, Y + 392, 22, 5); B('#3a4a63', X + 184, Y + 406, 46, 26, 4); T('IC', X + 207, Y + 419, 15, '#fff');
    B('#15181c', X + 26, Y + 440, 140, 50, 8); B('#2b3036', X + 34, Y + 447, 124, 34, 5); T('PUSH', X + 96, Y + 465, 16, '#8a929a');
  }
  { const [X, Y] = ART.door; B('#a9afb3', X, Y, 256, 512); B('#959b9f', X + 12, Y + 12, 232, 500); B('#b7bdc0', X + 16, Y + 16, 224, 496); B('#5d6368', X + 206, Y + 262, 20, 48, 4); B('#dfe3e5', X + 211, Y + 276, 28, 8, 3); B('#fff', X + 60, Y + 120, 136, 60, 4); T('関係者以外', X + 128, Y + 140, 22, '#b01818'); T('立入禁止', X + 128, Y + 164, 20, '#b01818'); for (let i = 0; i < 8; i++) B('#8d9397', X + 60, Y + 410 + i * 9, 136, 4); }
  { const [X, Y] = ART.hyd; B('#b5bbbe', X, Y, 256, 256); B('#c8cdd0', X + 8, Y + 8, 240, 240, 4); B('#b81414', X + 24, Y + 96, 208, 60, 3); T('消火栓', X + 128, Y + 127, 44, '#fff'); x.fillStyle = '#ff3a24'; x.beginPath(); x.arc(X + 60, Y + 50, 24, 0, 7); x.fill(); x.fillStyle = '#ffb0a0'; x.beginPath(); x.arc(X + 54, Y + 43, 8, 0, 7); x.fill(); B('#d8d8d0', X + 150, Y + 26, 52, 52, 26); T('押', X + 176, Y + 53, 26, '#b81414'); B('#6b7175', X + 214, Y + 186, 12, 40, 3); T('非常の時は扉を開けて使用', X + 112, Y + 204, 15, '#333'); }
  { const [X, Y] = ART.bin; B('#8d9498', X, Y, 256, 256); const L = [['ビン・カン', '#2a68c8'], ['ペットボトル', '#2b9a58'], ['その他', '#6a6f74']]; L.forEach(([s, col], i) => { const q = X + 6 + i * 83; B('#a7aeb2', q, Y + 8, 78, 244, 4); B(col, q + 4, Y + 14, 70, 34, 3); T(s, q + 39, Y + 32, 15, '#fff', 'center', 64); x.fillStyle = '#14171a'; x.beginPath(); x.arc(q + 39, Y + 88, 21, 0, 7); x.fill(); B('#969da1', q + 10, Y + 130, 58, 110, 3); }); }
  { const [X, Y] = ART.ticket; B('#d7dbdd', X, Y, 512, 512); B('#1b5ea8', X, Y, 512, 54); T('きっぷ・チャージ', X + 200, Y + 28, 32, '#fff'); T('Tickets', X + 440, Y + 28, 22, '#cfe2ff'); for (let i = 0; i < 2; i++) { const q = X + 14 + i * 250; B('#b9bfc3', q, Y + 66, 234, 446, 6); B('#0c1c30', q + 16, Y + 82, 202, 150, 4); for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) { B(['#2f7bd8', '#2f9f6a', '#d8892f'][b], q + 24 + a * 48, Y + 92 + b * 44, 42, 36, 3); T(String(180 + a * 40 + b * 160), q + 45 + a * 48, Y + 111 + b * 44, 17, '#fff'); } B('#24282d', q + 20, Y + 250, 90, 26, 4); B('#3aff9a', q + 24, Y + 254, 14, 18, 2); B('#24282d', q + 130, Y + 250, 86, 70, 5); T('IC', q + 173, Y + 286, 28, '#7fc4ff'); B('#2a2f35', q + 30, Y + 340, 174, 34, 6); B('#8c9398', q + 14, Y + 400, 206, 100, 4); } }
  { const [X, Y] = ART.map; B('#f7f8f6', X, Y, 512, 256); T('路線図', X + 52, Y + 20, 22, '#222'); T('Route Map', X + 130, Y + 21, 14, '#777'); const ln = [['#ff8a1e', 128, 40], ['#a356f0', 128, 76], ['#19b8cf', 128, 184], ['#2fb565', 0, 0], ['#2f7bff', 0, 1], ['#e8344f', 0, 2]]; x.lineWidth = 7; x.lineCap = 'round'; const xs = [256, 130, 400], ys = [140, 82, 206]; xs.forEach((q, i) => { x.strokeStyle = ln[i][0]; x.beginPath(); x.moveTo(X + q - 14, Y + 40); x.lineTo(X + q - 14, Y + 90); x.lineTo(X + q + 10, Y + 122); x.lineTo(X + q + 10, Y + 240); x.stroke(); }); ys.forEach((q, i) => { x.strokeStyle = ln[i + 3][0]; x.beginPath(); x.moveTo(X + 24, Y + q); x.lineTo(X + 488, Y + q); x.stroke(); }); for (const q of ys) for (let i = 0; i < 12; i++) { x.fillStyle = '#fff'; x.strokeStyle = '#333'; x.lineWidth = 2; x.beginPath(); x.arc(X + 40 + i * 39, Y + q, 4.5, 0, 7); x.fill(); x.stroke(); } B('#fff', X + 236, Y + 126, 60, 28, 8); T('現在地', X + 266, Y + 141, 16, '#d22'); }
  { const [X, Y] = ART.time; B('#f7f8f6', X, Y, 256, 256); B('#22324a', X, Y, 256, 30); T('時刻表  平日', X + 128, Y + 16, 18, '#fff'); for (let i = 0; i < 18; i++) { if (i % 2) B('#e4e9ee', X, Y + 32 + i * 12, 256, 12); T(String(i + 5), X + 16, Y + 38 + i * 12, 10, '#22324a'); x.textAlign = 'left'; x.font = `9px ${JP}`; x.fillStyle = '#222'; let s = ''; for (let m = i % 3; m < 60; m += 5) s += String(m).padStart(2, '0') + ' '; x.fillText(s, X + 32, Y + 38 + i * 12, 216); } }
  { const [X, Y] = ART.queue; B('#5f8f6a', X, Y, 256, 128); B('#6fa57b', X + 6, Y + 6, 244, 116); T('▲ 乗車位置 ▲', X + 128, Y + 42, 30, '#fff'); T('2 列に並んでお待ちください', X + 128, Y + 88, 17, '#eaffef'); }
  { const [X, Y] = ART.no; B('#f2c21a', X, Y, 256, 128); B('#111', X + 6, Y + 6, 244, 116); B('#f2c21a', X + 11, Y + 11, 234, 106); T('この先 立入禁止', X + 128, Y + 48, 29, '#111'); T('Do Not Enter', X + 128, Y + 88, 22, '#111'); }
  return c;
}

// 駅ごとの絵: 駅名標（2 方向）・のりば案内・出口・柱の駅名・入口の看板
export const CELL = { name: (i) => [0, i * 256, 1024, 256], plat: (i) => [0, 512 + i * 128, 1024, 128], exit: (i) => [i * 512, 768, 512, 128], col: [0, 896, 512, 128], gate: [512, 896, 512, 128] };
const lineNo = (L) => ({ 0: 'C', 1: 'M1', 2: 'N', 3: 'S', 4: 'M2', 5: 'M3' })[L.id], code = (S) => String(S.j + 1).padStart(2, '0');
const terminal = (L, S, sd) => { const T = sd > 0 ? L.st[L.st.length - 1] : L.st[0]; return T === S ? null : T.name; };
export function drawStation(L, S) {
  const c = canvas(1024, 1024), x = c.getContext('2d'), n = lineNo(L), T = (s, a, b, px, col, al = 'center', w = 1e3, wt = 'bold') => { x.fillStyle = col; x.textAlign = al; x.font = `${wt} ${px}px ${JP}`; x.fillText(s, a, b, w); };
  x.textBaseline = 'middle';
  const badge = (a, b, R, num) => { x.fillStyle = '#fff'; x.beginPath(); x.arc(a, b, R, 0, 7); x.fill(); x.lineWidth = R * 0.24; x.strokeStyle = L.hex; x.beginPath(); x.arc(a, b, R * 0.86, 0, 7); x.stroke(); T(n, a, num ? b - R * 0.3 : b, R * (num ? 0.62 : 0.8), '#222'); if (num) T(num, a, b + R * 0.32, R * 0.66, '#222'); };
  [1, -1].forEach((sd, i) => {
    const y = i * 256, nx = L.st[S.j + sd], pv = L.st[S.j - sd];
    x.fillStyle = '#fbfbf8'; x.fillRect(0, y, 1024, 256); x.fillStyle = L.hex; x.fillRect(0, y + 168, 1024, 40); if (nx) { x.beginPath(); x.moveTo(6, y + 188); x.lineTo(46, y + 152); x.lineTo(46, y + 224); x.fill(); }
    badge(150, y + 84, 56, code(S)); T(S.name, 580, y + 84, 92, '#16181a', 'center', 700);
    if (nx) T(nx.name, 60, y + 188, 30, '#fff', 'left', 420); if (pv) T(pv.name, 1000, y + 188, 26, 'rgba(255,255,255,.8)', 'right', 400);
    T(L.name, 512, y + 232, 24, '#555');
    const p = 512 + i * 128, to = terminal(L, S, sd); x.fillStyle = '#17191c'; x.fillRect(0, p, 1024, 128); x.fillStyle = L.hex; x.fillRect(0, p + 116, 1024, 12);
    T(String(i + 1), 66, p + 58, 92, '#fff'); T('番線', 158, p + 74, 34, '#fff'); badge(262, p + 58, 42); T(to ? `${to} 方面` : '当駅止まり', 330, p + 58, 54, '#fff', 'left', 660);
    x.fillStyle = '#f5c518'; x.fillRect(i * 512, 768, 512, 128); T('出口', i * 512 + 128, 834, 70, '#15171a'); T('Exit', i * 512 + 262, 846, 34, '#15171a'); T(String(i + 1), i * 512 + 350, 834, 82, '#15171a'); T('↑', i * 512 + 442, 830, 84, '#15171a');
  });
  x.fillStyle = '#fbfbf8'; x.fillRect(0, 896, 512, 128); x.fillStyle = L.hex; x.fillRect(0, 1004, 512, 20); badge(66, 950, 46, code(S)); T(S.name, 310, 952, 62, '#16181a', 'center', 370);
  x.fillStyle = '#14305c'; x.fillRect(512, 896, 512, 128); x.fillStyle = L.hex; x.fillRect(512, 1010, 512, 14); badge(572, 952, 42); T(`${S.name}駅`, 640, 938, 50, '#fff', 'left', 360); T(`${L.elev ? '高架鉄道' : '地下鉄'} ${L.name}`, 640, 984, 26, '#cfe0ff', 'left', 360);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ---------------------------------------------------------------- 形を作る道具
export class Pen {
  // org: aL の s の原点、oc: aL の横の原点、ref: 床の線（階段。あれば高さは実際の値で書く）
  constructor(L, org, oc = 0, ref = null) { this.L = L; this.org = org; this.oc = oc; this.ref = ref; this.fc = new Map(); }
  f(s) { let f = this.fc.get(s); if (!f) { f = frame(this.L, s, {}); f.y = railY(this.L, s); f.th = Math.atan2(f.tx, f.tz); this.fc.set(s, f); } return f; }
  // 4 点 [o, h, s] の面。n = [横, 上, 線に沿って]
  face(mb, P, n, col, uv) {
    const id = [], X = [];
    P.forEach(([o, h, s], i) => { const f = this.f(s), y = this.ref ? h : f.y + h, x = f.x + f.rx * o, z = f.z + f.rz * o; mb.col = col; mb.ex = this.tun ? [o, h, Math.min(s - this.tun[0], this.tun[1] - s), f.th + 20] : [o - this.oc, y - (this.ref ? this.ref(s) : f.y), s - this.org, f.th + (this.ref ? 10 : 0)]; X.push([x, y, z]); id.push(mb.v(x, y, z, f.rx * n[0] + f.tx * n[2], n[1], f.rz * n[0] + f.tz * n[2], uv[i * 2], uv[i * 2 + 1])); });
    const [a, b, c, d] = X, ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2], /* 対角線で向きを決める（3 角につぶれた面でも裏返らない） */ f = this.f(P[0][2]), nx = f.rx * n[0] + f.tx * n[2], nz = f.rz * n[0] + f.tz * n[2];
    if ((uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * nz >= 0) mb.quad(id[0], id[1], id[2], id[3]); else mb.quad(id[0], id[3], id[2], id[1]);
  }
  // 箱。長いものは 5m ごとに分けて線の曲がりに沿わせる。uv は m 単位（k で拡大）
  box(mb, o0, o1, h0, h1, s0, s1, col, faces = 'tlrfk', k = 1) {
    const cut = [s0]; for (let q = Math.ceil((s0 + 0.01) / 5) * 5; q < s1 - 0.01; q += 5) if (s1 - s0 > 5) cut.push(q); cut.push(s1);
    for (let i = 0; i + 1 < cut.length; i++) {
      const a = cut[i], b = cut[i + 1], A = a * k, B = b * k, o = o0 * k, O = o1 * k, l = h0 * k, H = h1 * k;
      if (faces.includes('t')) this.face(mb, [[o0, h1, a], [o1, h1, a], [o1, h1, b], [o0, h1, b]], [0, 1, 0], col, [o, A, O, A, O, B, o, B]);
      if (faces.includes('b')) this.face(mb, [[o0, h0, a], [o1, h0, a], [o1, h0, b], [o0, h0, b]], [0, -1, 0], col, [o, A, O, A, O, B, o, B]);
      if (faces.includes('l')) this.face(mb, [[o0, h0, a], [o0, h0, b], [o0, h1, b], [o0, h1, a]], [-1, 0, 0], col, [A, l, B, l, B, H, A, H]);
      if (faces.includes('r')) this.face(mb, [[o1, h0, a], [o1, h0, b], [o1, h1, b], [o1, h1, a]], [1, 0, 0], col, [A, l, B, l, B, H, A, H]);
    }
    if (faces.includes('f')) this.face(mb, [[o0, h0, s1], [o1, h0, s1], [o1, h1, s1], [o0, h1, s1]], [0, 0, 1], col, [o0 * k, h0 * k, o1 * k, h0 * k, o1 * k, h1 * k, o0 * k, h1 * k]);
    if (faces.includes('k')) this.face(mb, [[o0, h0, s0], [o1, h0, s0], [o1, h1, s0], [o0, h1, s0]], [0, 0, -1], col, [o0 * k, h0 * k, o1 * k, h0 * k, o1 * k, h1 * k, o0 * k, h1 * k]);
  }
  // 絵を貼る。dir: 'l' 壁（−横 を向く）'r'（+横）'f'（+s）'k'（−s）'t' 床。c 絵の中心 [o, h, s]、w,h 大きさ
  art(mb, dir, c, w, h, cell, dim = 0.85, AW = 1024, AH = 1024) {
    const [o, y, s] = c, a = w / 2, b = h / 2, u0 = (cell[0] + 1) / AW, u1 = (cell[0] + cell[2] - 1) / AW, v0 = 1 - (cell[1] + cell[3] - 1) / AH, v1 = 1 - (cell[1] + 1) / AH, uv = [u0, v0, u1, v0, u1, v1, u0, v1], col = [dim, dim, dim];
    // 見る人から見て左下・右下・右上・左上
    if (dir === 'l') this.face(mb, [[o, y - b, s + a], [o, y - b, s - a], [o, y + b, s - a], [o, y + b, s + a]], [-1, 0, 0], col, uv);
    else if (dir === 'r') this.face(mb, [[o, y - b, s - a], [o, y - b, s + a], [o, y + b, s + a], [o, y + b, s - a]], [1, 0, 0], col, uv);
    else if (dir === 'f') this.face(mb, [[o + a, y - b, s], [o - a, y - b, s], [o - a, y + b, s], [o + a, y + b, s]], [0, 0, 1], col, uv);
    else if (dir === 'k') this.face(mb, [[o - a, y - b, s], [o + a, y - b, s], [o + a, y + b, s], [o - a, y + b, s]], [0, 0, -1], col, uv);
    else { const g = o > 0 ? 1 : -1; this.face(mb, [[o + g * b, y, s - g * a], [o + g * b, y, s + g * a], [o - g * b, y, s + g * a], [o - g * b, y, s - g * a]], [0, 1, 0], col, uv); }
  }
}

const NAMES = ['tile', 'floor', 'conc', 'track', 'tac', 'metal', 'paint', 'glow', 'art', 'ads', 'own'];
export class SubStations {
  constructor(rail, signTex) {
    this.rail = rail; this.mats = null; this.signTex = signTex; this.boards = [];
    this.black = new THREE.Mesh(new THREE.SphereGeometry(640, 12, 8), new THREE.MeshBasicMaterial({ color: 0x020203, side: THREE.BackSide, fog: false })); this.black.visible = false; this.black.frustumCulled = false; rail.GM.scene.add(this.black); // トンネルの先（外の空が見えないように）
  }
  materials() {
    if (this.mats) return this.mats;
    const S = (n, o) => lit(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, fog: false, ...o })), at = new THREE.CanvasTexture(drawArt()); at.colorSpace = THREE.SRGBColorSpace; at.anisotropy = 8;
    const B = (map) => new THREE.MeshBasicMaterial({ map, vertexColors: true, fog: false });
    // 素材の絵は 1 枚ずつ間をあけて作り、できたものから差しかえる（始まるときに止まらないように）
    const dot = (r, g, b, srgb) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }, touch = matchMedia('(pointer: coarse)').matches, jobs = [];
    this.skins = {}; // 名前 → { k 仮の明るさ, ms 使っている材質, o できた絵 }
    this.skin = (name, mk, make, k = 190) => {
      const q = this.skins[name] ||= { k, ms: [], o: null }, m = mk(q.o || { map: dot(q.k, q.k, q.k, true), roughnessMap: dot(255, 160, 0), ...(touch ? {} : { normalMap: dot(128, 128, 255) }) });
      if (!q.o) q.ms.push(m);
      if (make) { jobs.push([q, make]); if (jobs.length === 1) setTimeout(next, 60); }
      return m;
    };
    const T = (name, k, make) => this.skin(name, (o) => S(k, o), make, k);
    const next = () => { const [q, make] = jobs[0]; q.o = make(); for (const m of q.ms) for (const n in q.o) { m[n].dispose(); m[n] = q.o[n]; } q.ms = []; jobs.shift(); if (jobs.length) setTimeout(next, 120); };
    return this.mats = { tile: T('tile', 222, makeTile), floor: T('floor', 166, makeFloor), conc: T('conc', 140, makeConc), track: T('track', 90, makeTrack), tac: T('tac', 200, makeTactile), metal: S('m', { roughness: 0.32, metalness: 0.35 }), paint: S('m', { roughness: 0.6 }), glow: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), art: B(at), ads: B(this.signTex), own: null };
  }
  set() { const o = {}; for (const n of NAMES) o[n] = new MeshBuilder({ color: true, extra: 'aL', extraSize: 4 }); return o; }
  // 1 区間（s0〜s1）
  build(L, sec, s0, s1) {
    const cut = new Set([s0, s1]); for (let q = Math.ceil(s0 / 5) * 5; q < s1; q += 5) cut.add(q);
    const near = (s) => L.st.reduce((a, b) => (Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a));
    for (const S of L.st) for (const e of [-HALF, HALF]) if (S.s + e > s0 && S.s + e < s1) cut.add(S.s + e);
    const q = [...cut].sort((a, b) => a - b), U = this.set(), pens = new Map(), pen = (S) => { let p = pens.get(S); if (!p) pens.set(S, p = new Pen(L, S.s)); return p; };
    const f0 = frame(L, (s0 + s1) / 2, {}); for (const n of NAMES) { U[n].ox = f0.x; U[n].oz = f0.z; }
    for (let i = 0; i + 1 < q.length; i++) { const a = q[i], b = q[i + 1]; if (b - a < 0.02) continue; const S = near((a + b) / 2); this.shell(L, S, pen(S), U, sec, a, b, Math.abs((a + b) / 2 - S.s) < HALF); }
    for (const S of L.st) if (S.s >= s0 && S.s < s1) {
      const own = new THREE.MeshBasicMaterial({ map: drawStation(L, S), vertexColors: true, fog: false }); (sec.own ||= []).push(own);
      this.fixtures(L, S, pen(S), U, sec);
      const H = this.set(); for (const n of NAMES) { H[n].ox = f0.x; H[n].oz = f0.z; }
      entrances(L, S).forEach((e) => this.stairs(L, S, e, H, sec));
      this.add(sec, H, own, false, f0, null, S.s); this.add(sec, U, own, true, f0, ['own']);
    }
    this.add(sec, U, null, true, f0);
  }
  add(sec, B, own, under, f0, only, at = 0) {
    const M = this.materials();
    for (const n of only || NAMES) {
      const b = B[n]; if (b.empty || b.done) continue; b.done = true;
      const m = new THREE.Mesh(b.build(), n === 'own' ? own : M[n]); m.position.set(f0.x, 0, f0.z); m.updateMatrix(); m.matrixAutoUpdate = false; m.receiveShadow = !under; m.castShadow = false;
      this.rail.GM.scene.add(m); sec.meshes.push(m); if (under) (sec.unders ||= []).push(m); else if (n !== 'own') (sec.near ||= []).push([m, at, 130]); // 階段は近くだけ
    }
  }
  // 壁・天井・床・線路と、その当たり判定
  shell(L, S, p, U, sec, a, b, st) {
    const R = this.rail, seg = (b - a) / 2 + 0.05, m = (a + b) / 2, fm = frame(L, m, {}), ym = railY(L, m), ds = m - S.s, w = st ? W : TW, H = st ? TOP : TH, stat = (o, ho, y0, y1, x) => R.addStatic(sec, ostatic(fm, o, 0, ho, seg, ym + y0, ym + y1, x || {}));
    // 線路: まくらぎと砂利、レール、まん中の溝
    for (const t of [-2.2, 2.2]) {
      p.face(U.track, [[t - 1.3, -0.2, a], [t + 1.3, -0.2, a], [t + 1.3, -0.2, b], [t - 1.3, -0.2, b]], [0, 1, 0], WHITE, [0, a, 2.6, a, 2.6, b, 0, b]);
      for (const g of [-0.75, 0.75]) { p.box(U.paint, t + g - 0.035, t + g + 0.035, -0.19, -0.02, a, b, [0.24, 0.15, 0.1], 'lr'); p.box(U.metal, t + g - 0.037, t + g + 0.037, -0.05, 0, a, b, [0.78, 0.79, 0.8], 'tlr'); }
      const g = Math.sign(t) * 3.68; p.box(U.paint, g - 0.07, g + 0.07, 0.02, 0.1, a, b, [0.72, 0.66, 0.42], 'tlr'); // 電気を取るレールのおおい
    }
    p.box(U.conc, -0.9, -0.22, -0.3, -0.16, a, b, [0.62, 0.61, 0.6], 'tr'); p.box(U.conc, 0.22, 0.9, -0.3, -0.16, a, b, [0.62, 0.61, 0.6], 'tl'); p.box(U.conc, -0.22, 0.22, -0.4, -0.3, a, b, [0.25, 0.25, 0.25], 't');
    stat(0, w, -0.8, -0.2); stat(0, w + 0.5, H, H + 0.6, { building: true });
    const ents = entrances(L, S);
    for (const sd of [-1, 1]) {
      const inn = sd > 0 ? 'l' : 'r', X = (u, v) => (sd > 0 ? [u, v] : [-v, -u]), e = st ? ents.find((q) => q.sd === sd) : null;
      const wall = (u, v, lo) => { // 当たり判定（出入り口の上は lo から）
        if (v - u < 0.05) return; const c = (u + v) / 2, yc = railY(L, c); R.addStatic(sec, ostatic(frame(L, c, {}), sd * (w + 0.25), 0, 0.25, (v - u) / 2 + 0.05, yc + (lo ?? -0.5), yc + H, { building: true }));
        if (!st) return;
        const [k0, k1] = X(W, W + 0.3), tint = L.col.map((q) => 0.32 + q * 0.4);
        if (lo == null) { p.box(U.paint, ...X(W - 0.015, W + 0.3), FL, FL + 0.14, u, v, [0.14, 0.145, 0.15], inn + 't'); p.box(U.tile, k0, k1, FL + 0.14, FL + 0.84, u, v, tint, inn); p.box(U.metal, ...X(W - 0.02, W + 0.3), FL + 0.84, FL + 0.88, u, v, STEEL, inn + 't'); }
        p.box(U.tile, k0, k1, Math.max(lo ?? 0, FL + 0.88), CEIL, u, v, [0.96, 0.95, 0.92], inn, 1);
        p.box(U.paint, ...X(W - 0.012, W + 0.3), 3.5, 3.72, u, v, L.col, inn);
      };
      if (e && e.d0 < b && e.d1 > a) { wall(a, Math.max(a, e.d0)); wall(Math.min(b, e.d1), b); wall(Math.max(a, e.d0), Math.min(b, e.d1), FL + 2.3); } else wall(a, b);
      if (st) {
        // ホーム: 石の床・端の白線とすべり止め・点字ブロック・側面
        p.box(U.floor, ...X(EDGE + 0.32, W), 0, FL, a, b, WHITE, 't'); p.box(U.conc, ...X(EDGE, EDGE + 0.14), FL - 0.24, FL, a, b, [0.95, 0.95, 0.93], sd > 0 ? 'tlb' : 'trb'); p.box(U.paint, ...X(EDGE + 0.14, EDGE + 0.32), FL - 0.1, FL + 0.003, a, b, [0.13, 0.13, 0.14], 't');
        p.box(U.conc, ...X(EDGE + 0.4, EDGE + 0.5), -0.25, FL - 0.2, a, b, [0.6, 0.59, 0.57], inn); p.box(U.tac, ...X(4.6, 4.9), 0, FL + 0.006, a, b, WHITE, 't');
        stat(sd * (EDGE + W) / 2, (W - EDGE) / 2, -0.2, FL);
        // 天井: 金属パネル・照明・点検口の目地・線路側の見切り
        for (const [u, v] of [[3.9, LAMP_O - 0.14], [LAMP_O + 0.14, 6.9], [6.95, W]]) p.box(U.metal, ...X(u, v), CEIL, CEIL + 0.05, a, b, [0.8, 0.81, 0.8], 'b'); p.box(U.paint, ...X(6.88, 6.97), CEIL + 0.03, CEIL + 0.06, a, b, DARK, 'b');
        p.box(U.paint, ...X(LAMP_O - 0.14, LAMP_O + 0.14), CEIL + 0.06, CEIL + 0.1, a, b, [0.5, 0.5, 0.5], 'b');
        p.box(U.metal, ...X(3.86, 3.9), CEIL - 0.1, TOP, a, b, [0.72, 0.74, 0.75], 'lrb'); p.box(U.paint, ...X(3.85, 3.91), CEIL + 0.02, CEIL + 0.14, a, b, L.col, inn);
        for (let q = Math.ceil((a - S.s) / 2.5) * 2.5 + S.s; q < b - 0.01; q += 2.5) { if (Math.abs(q + 1.25 - S.s) < 43) p.box(U.glow, ...X(LAMP_O - 0.1, LAMP_O + 0.1), CEIL - 0.01, CEIL + 0.05, q + 0.12, q + 2.38, [2.1, 2.05, 1.95], 'blr'); p.box(U.paint, ...X(3.9, W), CEIL - 0.002, CEIL + 0.02, q - 0.008, q + 0.008, [0.35, 0.35, 0.35], 'b'); }
      } else {
        // トンネル: コンクリートの壁、ケーブル、配管、灯り
        p.box(U.conc, ...X(TW, TW + 0.3), -0.2, TH, a, b, [0.8, 0.79, 0.77], inn);
        [2.05, 2.17, 2.29, 2.6].forEach((h, i) => p.box(U.paint, ...X(TW - 0.12, TW - 0.05), h, h + (i === 3 ? 0.13 : 0.06), a, b, i === 3 ? [0.45, 0.2, 0.14] : [0.09, 0.09, 0.1], inn + 'tb'));
        p.box(U.conc, ...X(TW - 0.16, TW), -0.2, TH, a, a + 0.35, [0.72, 0.71, 0.69], inn + 'fk'); p.box(U.metal, ...X(TW - 0.2, TW), 1.9, 2.8, a + 0.15, a + 0.2, STEEL, inn + 'fk');
        for (let k = Math.ceil((Math.abs(ds) - (b - a) / 2 - 55) / 20), z; (z = 55 + k * 20) < Math.abs(ds) + (b - a) / 2; k++) { const q = S.s + Math.sign(ds) * z; if (k < 0 || q < a || q >= b) continue; p.box(U.paint, ...X(TW - 0.2, TW), 3.28, 3.52, q - 0.42, q + 0.42, [0.3, 0.3, 0.3], 'tbfk'); p.box(U.glow, ...X(TW - 0.21, TW), 3.31, 3.49, q - 0.38, q + 0.38, [1.7, 1.55, 1.25], inn); }
      }
    }
    // 線路の上の天井と梁・ダクト
    if (st) { p.box(U.conc, -3.9, 3.9, TOP, TOP + 0.3, a, b, [0.62, 0.62, 0.61], 'b'); p.box(U.conc, -3.86, 3.86, TOP - 0.32, TOP, a - 0.02, a + 0.36, [0.7, 0.7, 0.68], 'bfk'); for (const o of [-3.1, 3.1]) p.box(U.metal, o - 0.28, o + 0.28, TOP - 0.62, TOP - 0.3, a, b, [0.5, 0.52, 0.53], 'blr'); }
    else { p.box(U.conc, -TW, TW, TH, TH + 0.3, a, b, [0.7, 0.69, 0.67], 'b'); p.box(U.conc, -TW, TW, TH - 0.16, TH, a, a + 0.35, [0.72, 0.71, 0.69], 'bfk'); }
  }
  // 駅の設備
  fixtures(L, S, p, U, sec) {
    const R = this.rail, s = S.s, solid = (o, ds, ho, hs, h0, h1, building = true) => { const f = frame(L, s + ds, {}), y = railY(L, s + ds); R.addStatic(sec, ostatic(f, o, 0, ho, hs, y + h0, y + h1, building ? { building: true } : {})); }, h = (k) => hash01(S.k, L.id, 400 + k);
    // 線路のあいだの柱
    for (let ds = -42.5; ds < 45; ds += 5) { p.box(U.conc, -0.2, 0.2, -0.3, TOP - 0.3, s + ds - 0.28, s + ds + 0.28, [0.86, 0.86, 0.84]); solid(0, ds, 0.2, 0.28, -0.3, TOP); }
    for (const sd of [-1, 1]) {
      const i = sd > 0 ? 0 : 1, inn = sd > 0 ? 'l' : 'r', X = (u, v) => (sd > 0 ? [u, v] : [-v, -u]);
      // ホームの柱
      for (let ds = -35; ds <= 35; ds += 10) {
        const o = sd * 6.35, q = s + ds; p.box(U.paint, o - 0.32, o + 0.32, FL, FL + 0.16, q - 0.32, q + 0.32, [0.14, 0.145, 0.15], 'lrfkt'); p.box(U.tile, o - 0.3, o + 0.3, FL + 0.16, CEIL, q - 0.3, q + 0.3, [0.93, 0.93, 0.91], 'lrfk'); p.box(U.paint, o - 0.306, o + 0.306, 3.5, 3.72, q - 0.306, q + 0.306, L.col, 'lrfk');
        for (const c of [-1, 1]) for (const d of [-1, 1]) p.box(U.metal, o + c * 0.29 - 0.022, o + c * 0.29 + 0.022, FL + 0.16, 2.9, q + d * 0.29 - 0.022, q + d * 0.29 + 0.022, STEEL, 'lrfk');
        for (const [d, c] of [['f', [o, 3.2, q + 0.312]], ['k', [o, 3.2, q - 0.312]], [inn, [o - sd * 0.312, 3.2, q]]]) p.art(U.own, d, c, 0.58, 0.145, CELL.col, 0.85);
        solid(o, ds, 0.31, 0.31, FL, CEIL);
      }
      // 壁: 5m ごとに広告・駅名標・路線図・消火栓
      const wo = sd * W, on = (d) => sd * (W - d), used = new Set();
      const board = (ds, w, hh, y, col = [0.55, 0.57, 0.59]) => p.box(U.metal, ...X(W - 0.09, W), y - hh / 2 - 0.05, y + hh / 2 + 0.05, s + ds - w / 2 - 0.05, s + ds + w / 2 + 0.05, col, inn + 'tbfk');
      for (let ds = -42.5; ds < 45; ds += 5) {
        if (ds === 17.5) continue;
        if (ds === -32.5 || ds === -2.5 || ds === 32.5) { board(ds, 3.2, 0.8, 2.72); p.art(U.own, inn, [on(0.095), 2.72, s + ds], 3.2, 0.8, CELL.name(i), 0.95); continue; }
        if (ds === 12.5) { board(ds, 2.0, 1.0, 2.66); p.art(U.art, inn, [on(0.095), 2.66, s + ds + sd * 0.52], 0.96, 0.96, ART.time, 0.85); p.art(U.art, inn, [on(0.095), 2.9, s + ds - sd * 0.5], 0.98, 0.49, ART.map, 0.85); p.art(U.art, inn, [on(0.095), 2.4, s + ds - sd * 0.5], 0.98, 0.49, ART.map, 0.85); continue; }
        if (ds === -17.5) { p.box(U.metal, ...X(W - 0.14, W), 1.5, 2.6, s + ds - 0.55, s + ds + 0.55, [0.6, 0.62, 0.64], 'tbfk'); p.art(U.art, inn, [on(0.142), 2.05, s + ds], 1.1, 1.1, ART.hyd, 0.62); continue; }
        if (ds === 22.5) continue;
        let k; do k = Math.floor(h(used.size * 7 + ds + 60 * i + (used.last = (used.last || 0) + 1)) * 24); while (used.has(k)); used.add(k);
        const c = k < 12 ? [(k % 2) * 1024, (k >> 1) * 341, 1024, 341] : [(k % 4) * 1024, 2048 + ((k - 12) >> 2) * 341, 1024, 341];
        board(ds, 3.3, 1.1, 2.72, [0.2, 0.21, 0.22]); p.art(U.ads, inn, [on(0.095), 2.72, s + ds], 3.3, 1.1, [c[0] + 3, c[1] + 3, 1018, 335], 1.05, 4096, 4096);
      }
      // 自動販売機とごみ箱
      [['vendA', 21.6], ['vendB', 22.75]].forEach(([k, ds]) => { const dk = k === 'vendA' ? [0.55, 0.06, 0.08] : [0.06, 0.17, 0.42]; p.box(U.metal, ...X(W - 0.72, W), FL, FL + 1.85, s + ds - 0.52, s + ds + 0.52, dk, 'tfk'); p.art(U.art, inn, [on(0.722), FL + 0.925, s + ds], 1.04, 1.85, ART[k], 1.0); solid(on(0.36), ds, 0.36, 0.52, FL, FL + 1.85); });
      p.box(U.metal, ...X(W - 0.42, W), FL, FL + 0.9, s + 23.5, s + 24.5, [0.5, 0.52, 0.54], 'tfk'); p.art(U.art, inn, [on(0.422), FL + 0.45, s + 24], 1.0, 0.9, ART.bin, 0.55); solid(on(0.21), 24, 0.21, 0.5, FL, FL + 0.9, false);
      // ベンチ（1 人ずつの座面）
      for (const ds of [-27.5, -7.5, 7.5, 27.5]) {
        const col = L.seat; p.box(U.metal, ...X(W - 0.5, W - 0.42), FL + 0.33, FL + 0.39, s + ds - 1.3, s + ds + 1.3, STEEL);
        for (const d of [-1.0, 0, 1.0]) p.box(U.metal, ...X(W - 0.49, W - 0.43), FL, FL + 0.33, s + ds + d - 0.03, s + ds + d + 0.03, STEEL, 'lrfk');
        for (let q = 0; q < 5; q++) { const c = s + ds - 1.06 + q * 0.53; p.box(U.paint, ...X(W - 0.68, W - 0.22), FL + 0.39, FL + 0.44, c - 0.235, c + 0.235, col, 'tblrfk'); p.box(U.paint, ...X(W - 0.24, W - 0.17), FL + 0.42, FL + 0.84, c - 0.225, c + 0.225, col, 'tlrfk'); }
        solid(on(0.42), ds, 0.27, 1.32, FL, FL + 0.44, false);
      }
      // 乗車位置（ドアの止まる所）
      for (const c of [-20.8, 0, 20.8]) for (const d of [-6.5, 0, 6.5]) p.art(U.art, 't', [sd * 5.3, FL + 0.006, s + c + d], 1.3, 0.62, ART.queue, 0.5);
      // つり下げの案内: のりば・出口・発車標・防犯カメラ・スピーカー
      const hang = (ds, w, hh, o = 5.6) => { p.box(U.paint, sd * o - w / 2 - 0.03, sd * o + w / 2 + 0.03, 3.86 - hh / 2 - 0.03, 3.86 + hh / 2 + 0.03, s + ds - 0.07, s + ds + 0.07, [0.07, 0.075, 0.08], 'tblrfk'); for (const q of [-1, 1]) p.box(U.metal, sd * o + q * w * 0.36 - 0.015, sd * o + q * w * 0.36 + 0.015, 3.86 + hh / 2, CEIL, s + ds - 0.015, s + ds + 0.015, STEEL, 'lrfk'); };
      for (const ds of [-22, 28]) { hang(ds, 2.9, 0.36); p.art(U.own, 'f', [sd * 5.6, 3.86, s + ds + 0.072], 2.9, 0.36, CELL.plat(i), 1.05); p.art(U.own, 'k', [sd * 5.6, 3.86, s + ds - 0.072], 2.9, 0.36, CELL.plat(i), 1.05); }
      for (const [ds, d] of [[11, 'k'], [24.8, 'f'], [-12, 'k']]) { hang(ds, 1.6, 0.4, 6.6); p.art(U.own, d, [sd * 6.6, 3.86, s + ds + (d === 'f' ? 0.072 : -0.072)], 1.6, 0.4, CELL.exit(i), 1.05); }
      p.box(U.paint, ...X(W - 0.13, W), 3.44, 3.98, s + 16.4, s + 18.6, [0.07, 0.075, 0.08], inn + 'tbfk'); p.art(U.own, inn, [on(0.132), 3.71, s + 17.5], 2.16, 0.54, CELL.exit(i), 1.1); // 出入り口の上
      for (const ds of [-30, 0, 30]) { p.box(U.paint, sd * 7.3 - 0.09, sd * 7.3 + 0.09, CEIL - 0.12, CEIL, s + ds - 0.09, s + ds + 0.09, [0.85, 0.85, 0.84], 'blrfk'); p.box(U.paint, sd * 7.3 - 0.05, sd * 7.3 + 0.05, CEIL - 0.19, CEIL - 0.12, s + ds - 0.05, s + ds + 0.05, DARK, 'blrfk'); }
      this.board(L, S, sd, sec, [-10, 3.5], 5.6, 3.86, (ds) => hang(ds, 2.9, 0.48));
      // ホームの端: 壁・係員の扉・柵
      for (const e of [-1, 1]) {
        const c = s + e * HALF, d = e > 0 ? 'k' : 'f', lo = e > 0 ? c : c - 0.3, q = s + e * 43.6;
        p.box(U.tile, ...X(TW, W), -0.2, CEIL + 0.1, lo, lo + 0.3, [0.93, 0.92, 0.9], d); p.box(U.tile, ...X(TW - 0.02, TW), -0.2, TOP, lo, lo + 0.3, [0.8, 0.8, 0.78], inn); p.art(U.art, d, [sd * 7.1, FL + 1.03, c - e * 0.01], 1.0, 2.06, ART.door, 0.6);
        solid(sd * 6.2, e * HALF, 1.8, 0.25, -0.2, TOP);
        for (const o of [4.0, 4.75, 5.5]) p.box(U.metal, sd * o - 0.025, sd * o + 0.025, FL, FL + 1.15, q - 0.025, q + 0.025, STEEL, 'lrfk'); for (const y of [0.35, 0.72, 1.1]) p.box(U.metal, ...X(3.98, 5.52), FL + y, FL + y + 0.045, q - 0.02, q + 0.02, STEEL, 'tblrfk'); p.art(U.art, d, [sd * 4.75, FL + 0.78, q - e * 0.03], 0.9, 0.45, ART.no, 0.8);
        solid(sd * 4.75, e * 43.6, 0.78, 0.05, FL, FL + 1.15, false);
      }
      void wo;
    }
    for (const e of [-1, 1]) { const c = s + e * HALF, lo = e > 0 ? c : c - 0.3; p.box(U.conc, -TW, TW, TH - 0.25, TH + 0.2, lo, lo + 0.3, [0.6, 0.6, 0.6], e > 0 ? 'k' : 'f'); for (const sd of [-1, 1]) { const g = sd * e > 0, y = 3.0; p.box(U.paint, sd * 4.1 - 0.13, sd * 4.1 + 0.13, y - 0.3, y + 0.3, c + e * 1.2 - 0.1, c + e * 1.2 + 0.1, [0.05, 0.05, 0.055]); p.box(U.glow, sd * 4.1 - 0.06, sd * 4.1 + 0.06, y + (g ? 0.08 : -0.2), y + (g ? 0.2 : -0.08), c + e * 1.2 - 0.105, c + e * 1.2 + 0.105, g ? [0.1, 2.2, 0.7] : [2.4, 0.14, 0.08], 'fk'); } }
  }
  // 入口の階段: 地上の小屋の中から下りて、ホームの横の通路へ
  stairs(L, S, e, H, sec) {
    const { oc, sd, yp, gy, hw } = e, line = (s) => (s <= e.sBot ? yp : Math.min(gy, yp + (s - e.sBot) / e.run * e.rise)), top = (s) => (s <= e.sBot ? yp + 2.65 : Math.min(line(s) + 2.75, gy - 0.3)), p = new Pen(L, e.sOpen, oc, line), i = sd > 0 ? 0 : 1;
    // 段: 石の踏み面・すべり止め
    for (let q = 0; q < e.n; q++) { const b = e.sTop - q * e.run, a = b - e.run, y = gy - (q + 1) * e.rise; p.box(H.floor, oc - hw, oc + hw, y - e.rise, y, a, b, [0.92, 0.91, 0.89], 't'); if (q < e.n) p.box(H.floor, oc - hw, oc + hw, y, y + e.rise, b, b + 0.01, [0.62, 0.61, 0.6], 'k'); p.box(H.paint, oc - hw, oc + hw, y, y + 0.004, a + 0.015, a + 0.06, [0.78, 0.6, 0.12], 't'); }
    p.box(H.floor, oc - hw, oc + hw, yp - 0.1, yp, e.sEnd, e.sBot, WHITE, 't'); p.box(H.tac, oc - hw, oc + hw, yp - 0.1, yp + 0.005, e.sBot - 0.32, e.sBot - 0.02, WHITE, 't'); p.box(H.tac, oc - hw, oc + hw, gy - 0.1, gy + 0.012, e.sTop + 0.05, e.sTop + 0.35, WHITE, 't');
    // 壁と天井（階段と同じかたむき）
    const cut = [e.sEnd, e.d0, e.d1, e.sBot]; for (let q = e.sBot + 1.5; q < e.sOpen - 0.4; q += 1.5) cut.push(q); const sW = e.sTop - 0.84 / e.rise * e.run; cut.push(e.sOpen, sW, e.sTop); // sW: 腰の板の上の端が地面に届く所（ここから上に白いタイルはない）
    const outer = oc + sd * hw, inner = oc - sd * hw, tint = L.col.map((q) => 0.32 + q * 0.4);
    for (let k = 0; k + 1 < cut.length; k++) {
      const a = cut[k], b = cut[k + 1], open = a >= e.sOpen - 0.01, ta = open ? gy : top(a), tb = open ? gy : top(b), la = line(a), lb = line(b);
      for (const [o, n] of [[outer, -sd], [inner, sd]]) {
        const strip = (mb, y0, y1, col, d = 0) => { const Y = (s, l, t, v) => (v === 'top' ? t : l + v); const q0 = Y(a, la, ta, y0), q1 = Y(b, lb, tb, y0), r0 = Y(a, la, ta, y1), r1 = Y(b, lb, tb, y1), x = o + n * d; p.face(mb, [[x, q0, a], [x, q1, b], [x, r1, b], [x, r0, a]], [n, 0, 0], col, [a, q0 - yp, b, q1 - yp, b, r1 - yp, a, r0 - yp]); };
        const door = o === inner && a >= e.d0 - 0.01 && b <= e.d1 + 0.01; if (door) { strip(H.tile, 2.3, 'top', [0.95, 0.94, 0.91]); continue; }
        strip(H.paint, -0.35, 0.14, [0.14, 0.145, 0.15]); strip(H.tile, 0.14, 0.84, tint); if (a < sW - 0.01) strip(H.tile, 0.84, 'top', [0.95, 0.94, 0.91]);
        if (a >= e.sBot - 0.01) { // 手すり
          for (const y of [0.62, 0.86]) for (const [u, v, w] of [[0.05, 0.05, 1], [0.05, 0.09, 0], [0.09, 0.05, -1]]) { const x0 = o + n * (w === 0 ? 0.05 : w > 0 ? 0.095 : 0.05), x1 = o + n * 0.095; if (w === 1) p.face(H.metal, [[x0, la + y, a], [x0, lb + y, b], [x0, lb + y + 0.045, b], [x0, la + y + 0.045, a]], [n, 0, 0], STEEL, [0, 0, 1, 0, 1, 1, 0, 1]); else p.face(H.metal, [[x0, la + y + (w ? 0 : 0.045), a], [x0, lb + y + (w ? 0 : 0.045), b], [x1, lb + y + (w ? 0 : 0.045), b], [x1, la + y + (w ? 0 : 0.045), a]], [0, w ? -1 : 1, 0], STEEL, [0, 0, 1, 0, 1, 1, 0, 1]); void u; void v; }
          p.box(H.metal, Math.min(o, o + n * 0.09), Math.max(o, o + n * 0.09), la + 0.6, la + 0.9, a + 0.02, a + 0.05, STEEL, 'lrfk');
        }
      }
      if (!open) { const sl = (tb - ta) / (b - a), nl = Math.hypot(1, sl); p.face(H.metal, [[oc - hw, ta, a], [oc + hw, ta, a], [oc + hw, tb, b], [oc - hw, tb, b]], [0, -1 / nl, sl / nl], [0.78, 0.79, 0.78], [0, 0, 1, 0, 1, 1, 0, 1]); const m = (a + b) / 2, g = Math.min(0.55, (b - a) * 0.4), y = (s) => ta + (s - a) * sl - 0.02; p.face(H.glow, [[oc - 0.1, y(m - g), m - g], [oc + 0.1, y(m - g), m - g], [oc + 0.1, y(m + g), m + g], [oc - 0.1, y(m + g), m + g]], [0, -1, 0], [2.0, 1.95, 1.85], [0, 0, 1, 0, 1, 1, 0, 1]); }
    }
    p.box(H.tile, oc - hw, oc + hw, yp - 0.1, yp + 2.65, e.sEnd - 0.1, e.sEnd, [0.95, 0.94, 0.91], 'f'); p.box(H.paint, oc - hw, oc + hw, top(e.sOpen), gy, e.sOpen, e.sOpen + 0.1, [0.3, 0.31, 0.33], 'f');
    // 券売機（奥の壁）と広告
    p.box(H.metal, oc - 0.95, oc + 0.95, yp, yp + 1.95, e.sEnd, e.sEnd + 0.22, [0.7, 0.72, 0.73], 'tlrf'); p.art(H.art, 'f', [oc, yp + 0.975, e.sEnd + 0.225], 1.9, 1.95, ART.ticket, 0.8);
    { const k = Math.floor(hash01(S.k, L.id, 480 + i) * 24), c = k < 12 ? [(k % 2) * 1024, (k >> 1) * 341] : [(k % 4) * 1024, 2048 + ((k - 12) >> 2) * 341]; p.art(H.ads, sd > 0 ? 'l' : 'r', [outer - sd * 0.02, yp + 1.6, (e.d0 + e.d1) / 2], 2.7, 0.9, [c[0] + 3, c[1] + 3, 1018, 335], 0.95, 4096, 4096); }
    // ホームへの通路と、改札の機械
    const pa = Math.min(sd * W, inner), pb = Math.max(sd * W, inner);
    p.box(H.floor, pa - 0.02, pb + 0.02, yp - 0.1, yp, e.d0, e.d1, WHITE, 't'); p.box(H.metal, pa, pb, yp + 2.3, yp + 2.4, e.d0, e.d1, [0.78, 0.79, 0.78], 'b'); p.box(H.tile, pa, pb, yp, yp + 2.3, e.d0 - 0.1, e.d0, [0.93, 0.92, 0.9], 'f'); p.box(H.tile, pa, pb, yp, yp + 2.3, e.d1, e.d1 + 0.1, [0.93, 0.92, 0.9], 'k');
    for (const [a, b] of [[e.d0, e.d0 + 0.26], [e.d1 - 0.26, e.d1]]) { const m = (a + b) / 2; p.box(H.metal, pa - 0.35, pb + 0.25, yp, yp + 1.0, a, b, [0.72, 0.74, 0.76]); for (const x of [pa - 0.1, pb]) p.box(H.glow, x - 0.1, x + 0.1, yp + 1.0, yp + 1.012, m - 0.09, m + 0.09, [0.15, 0.7, 2.0], 't'); this.rail.addStatic(sec, ostatic(frame(L, m, {}), (pa + pb) / 2 - 0.05, 0, (pb - pa) / 2 + 0.3, 0.13, yp, yp + 1.0, {})); }
    // 地上の看板
    p.box(H.paint, oc - hw - 0.2, oc + hw + 0.2, gy + 2.06, gy + 2.7, e.sTop + 0.5, e.sTop + 0.62, [0.06, 0.12, 0.24], 'f'); /* 裏は描かない（上がってくるときに視界をふさぐ） */ p.art(H.own, 'f', [oc, gy + 2.38, e.sTop + 0.625], 2.4, 0.6, CELL.gate, 0.95);
    { const c = oc + sd * 0.7, q = e.sTop + 1.6; for (const d of [1, -1]) p.art(H.own, d > 0 ? 'f' : 'k', [c, gy + 3.39, q + d * 0.076], 1.16, 0.29, CELL.gate, 1); } // 案内の柱の駅名
    void stairFloor;
  }
  // 発車標の板（両面）を ds の位置に置く
  board(L, S, sd, sec, at, o, h, hang, k = 1) {
    const bd = { L, S, sd, i: sd > 0 ? 0 : 1, cv: canvas(768, 128), t: 0 }; bd.tex = new THREE.CanvasTexture(bd.cv); bd.tex.colorSpace = THREE.SRGBColorSpace; bd.mat = new THREE.MeshBasicMaterial({ map: bd.tex, fog: false });
    for (const ds of at) {
      hang(ds); const s = S.s + ds, f = frame(L, s, {}), y = railY(L, s) + h;
      for (const g of [-1, 1]) {
        const m = new THREE.Mesh(this.bdGeo ||= new THREE.PlaneGeometry(2.86, 0.477), bd.mat); m.scale.set(k, k, 1); m.position.set(f.x + f.rx * sd * o + f.tx * 0.075 * g, y, f.z + f.rz * sd * o + f.tz * 0.075 * g); m.rotation.y = Math.atan2(f.tx * g, f.tz * g); m.updateMatrix(); m.matrixAutoUpdate = false; m.visible = false; this.rail.GM.scene.add(m);
        (sec.boardM ||= []).push(m); if (L.elev) { m.userData.city = true; (sec.near ||= []).push([m, S.s, 140]); } else (sec.unders ||= []).push(m);
      }
    }
    this.boards.push(bd); (sec.boards ||= []).push(bd);
  }
  // 発車標: 次と、その次の電車
  drawBoard(b) {
    const { L, S, sd } = b, x = b.cv.getContext('2d'), stop = S.s + sd * 31.8 - sd * 0.8, A = [];
    for (const tr of this.rail.trains) { if (tr.L !== L || tr.dir !== sd) continue; const d = (stop - tr.s) * sd; if (tr.state === 'dwell' && tr.j === S.j) { A.push([0, '停車中']); continue; } if (d < 1) continue; const n = Math.max(0, Math.abs(S.j - tr.next)), t = d / 27 + n * 22 + 6; A.push([t, d < 420 && !n ? 'まもなく到着' : `約 ${Math.max(1, Math.round(t / 60))} 分`]); }
    A.sort((p, q) => p[0] - q[0]); const to = terminal(L, S, sd), h = this.rail.GM.hour || 0, key = A.slice(0, 2).map((a) => a[1]).join() + Math.floor(h * 60); if (key === b.key) return; b.key = key;
    x.fillStyle = '#07080a'; x.fillRect(0, 0, 768, 128); x.textBaseline = 'middle'; const T = (s, a, c, px, col, al = 'left', w = 400) => { x.fillStyle = col; x.textAlign = al; x.font = `bold ${px}px ${JP}`; x.fillText(s, a, c, w); };
    T(`${b.i + 1}番線`, 14, 20, 24, '#fff'); T(L.name, 110, 20, 22, L.hex); T(`${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor(h % 1 * 60)).padStart(2, '0')}`, 754, 20, 26, '#7dff8a', 'right');
    ['先発', '次発'].forEach((k, i) => { const y = 58 + i * 42, a = A[i]; T(k, 14, y, 26, '#ff5a3c'); T(a ? (to ? `${to} 行` : '当駅止まり') : '―', 90, y, 30, '#ffb02e', 'left', 400); if (a) T(a[1], 754, y, 30, a[1][0] === '約' ? '#7dff8a' : '#ff5a3c', 'right', 250); });
    b.tex.needsUpdate = true;
  }
  update(dt, cam, underView, open) {
    this.black.visible = underView && !open; if (this.black.visible) this.black.position.copy(cam);
    for (const b of this.boards) { if (!b.L.elev !== underView) continue; b.t -= dt; if (b.t > 0 || Math.abs(b.S.s - (b.L.a ? cam.x : cam.z)) > 160 || Math.abs((b.L.a ? cam.z : cam.x) - b.L.i * 100) > 200) continue; b.t = 1; this.drawBoard(b); }
  }
  dispose(sec) {
    if (sec.own) for (const m of sec.own) { m.map.dispose(); m.dispose(); }
    if (sec.boards) for (const b of sec.boards) { b.tex.dispose(); b.mat.dispose(); this.boards.splice(this.boards.indexOf(b), 1); }
    if (sec.boardM) for (const m of sec.boardM) this.rail.GM.scene.remove(m);
  }
}
