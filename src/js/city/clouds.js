// 立体の雲。空のシェーダーで雲の層（高さ CB〜CT m）を光線でたどり、太陽の光が雲の中をどれだけ通るかを計算して描く。
// 形は 2 枚のノイズで決める: 天気マップ（上から見た雲のある場所、2D）と、もこもこの凹凸（3D、つなぎ目なしでくり返す）。
// 地面の雲の影も同じ天気マップで出す（cloudShadeAt）。
import * as THREE from 'three';

export const CB = 1150, CT = 2400; // 雲の底と、いちばん高い雲の頂上（m）
export const WSCALE = 7000; // 天気マップ 1 枚が地面で何 m 四方か
const WN = 256, DN = 64;

// つなぎ目なしでくり返す値ノイズ（周期 per）
function tileNoise2(N, per, seed) {
  const g = new Float32Array(per * per);
  let s = seed;
  for (let i = 0; i < g.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; g[i] = s / 4294967296; }
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = (x / N) * per, fy = (y / N) * per, ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = g[(iy % per) * per + (ix % per)], b = g[(iy % per) * per + ((ix + 1) % per)];
    const c = g[((iy + 1) % per) * per + (ix % per)], d = g[((iy + 1) % per) * per + ((ix + 1) % per)];
    out[y * N + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }
  return out;
}

// 3D のつなぎ目なしワーリー（玉の並び）。1 - 近い点までの距離 で、もこもこの丸みになる
function tileWorley3(N, cells, seed) {
  const pts = new Float32Array(cells * cells * cells * 3);
  let s = seed;
  for (let i = 0; i < pts.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; pts[i] = s / 4294967296; }
  const out = new Float32Array(N * N * N), k = cells / N;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = (x + 0.5) * k, py = (y + 0.5) * k, pz = (z + 0.5) * k;
    const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
    let best = 9;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const gx = cx + dx, gy = cy + dy, gz = cz + dz;
      const i3 = ((((gz % cells) + cells) % cells) * cells * cells + (((gy % cells) + cells) % cells) * cells + (((gx % cells) + cells) % cells)) * 3;
      const ox = gx + pts[i3] - px, oy = gy + pts[i3 + 1] - py, oz = gz + pts[i3 + 2] - pz;
      const d2 = ox * ox + oy * oy + oz * oz;
      if (d2 < best) best = d2;
    }
    out[(z * N + y) * N + x] = 1 - Math.min(1, Math.sqrt(best));
  }
  return out;
}

let weather = null, weatherTex = null, detailTex = null;

function buildWeather() {
  const o = [[6, 0.5, 11], [12, 0.27, 23], [24, 0.14, 37], [48, 0.07, 51], [96, 0.03, 67]].map(([p, a, s]) => [tileNoise2(WN, p, s), a]);
  const w = new Float32Array(WN * WN);
  let lo = 9, hi = -9;
  for (let i = 0; i < w.length; i++) { let v = 0; for (const [n, a] of o) v += n[i] * a; w[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  const bytes = new Uint8Array(WN * WN);
  for (let i = 0; i < w.length; i++) { w[i] = (w[i] - lo) / (hi - lo); bytes[i] = Math.round(w[i] * 255); }
  weather = w;
  const t = new THREE.DataTexture(bytes, WN, WN, THREE.RedFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

function buildDetail() {
  const a = tileWorley3(DN, 4, 101), b = tileWorley3(DN, 8, 202), c = tileWorley3(DN, 16, 303);
  const bytes = new Uint8Array(DN * DN * DN);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(Math.min(1, Math.max(0, a[i] * 0.58 + b[i] * 0.29 + c[i] * 0.13)) * 255);
  const t = new THREE.Data3DTexture(bytes, DN, DN, DN);
  t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

export function cloudTextures() {
  if (!weatherTex) { weatherTex = buildWeather(); detailTex = buildDetail(); }
  return { weatherTex, detailTex };
}

// 雲の多さ uCloud（0.3〜0.95）から、天気マップのどこから上を雲にするか
export const covThr = (uc) => 1.2 - uc * 1.08 - Math.min(1, Math.max(0, (uc - 0.85) / 0.07)) * 0.3; // 雨・嵐は空一面の雲

// 地面のその場所が雲の影にどれだけ入っているか（0 = 日なた、1 = 濃い影）。sx, sz は太陽の向き（xz）/ 太陽の高さ
export function cloudShadeAt(x, z, wind, sun, uc) {
  if (!weather) return 0;
  const k = (CB + 300) / Math.max(0.15, sun.y);
  const u = (x + sun.x * k + wind.x) / WSCALE, v = (z + sun.z * k + wind.y) / WSCALE;
  const fx = (u - Math.floor(u)) * WN - 0.5, fy = (v - Math.floor(v)) * WN - 0.5;
  const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
  const at = (a, b) => weather[(((b % WN) + WN) % WN) * WN + (((a % WN) + WN) % WN)];
  const w = (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
  const t = covThr(uc), c = Math.min(1, Math.max(0, (w - t) / 0.3));
  return c * c * (3 - 2 * c);
}

// 空のシェーダーに入れる GLSL。CLOUD_Q: 0 = 平らな雲（軽い）、1 = 立体、2 = 立体（細かい）
export const CLOUD_GLSL = /* glsl */ `
uniform sampler2D uWeather;
uniform highp sampler3D uDetail;
uniform vec3 uCam;
uniform vec2 uWind;
#define CB ${CB.toFixed(1)}
#define CT ${CT.toFixed(1)}
#define WSCALE ${WSCALE.toFixed(1)}
float covThr(){ return 1.2 - uCloud * 1.08 - clamp((uCloud - 0.85) / 0.07, 0.0, 1.0) * 0.3; }
// p での雲の濃さ。fine = 細かい削り込みもするか
float cloudDen(vec3 p, float fine){
  float hf = (p.y - CB) / (CT - CB);
  if (hf < 0.0 || hf > 1.0) return 0.0;
  vec2 q = p.xz + uWind;
  float w = texture(uWeather, q / WSCALE).r;
  float thr = covThr();
  float c = clamp((w - thr) / 0.3, 0.0, 1.0);
  if (c <= 0.0) return 0.0;
  // 高さの形: 底は平らに、頂上は濃いところほど高く丸く
  float top = mix(0.18, mix(0.55, 1.0, smoothstep(0.6, 0.95, uCloud)), c);
  float prof = smoothstep(0.0, 0.16, hf) * (1.0 - smoothstep(top * 0.35, top, hf));
  float d = c * prof;
  if (d <= 0.0) return 0.0;
  vec3 dp = vec3(q.x, p.y - uWind.y * 0.15, q.y);
  float n = texture(uDetail, dp / 1300.0).r;
  d = clamp((d - (1.0 - n) * 0.55) / 0.45, 0.0, 1.0);
  if (fine > 0.0 && d > 0.0) {
    float m = texture(uDetail, dp / 330.0 + vec3(0.31, 0.17, 0.53)).r;
    float e = (1.0 - m) * mix(0.5, 0.3, hf) * fine;
    d = clamp((d - e) / (1.0 - e * 0.65), 0.0, 1.0);
  }
  return d;
}
float hgPhase(float c, float g){ float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5); }
// 雲を重ねた色を返す（col は雲の向こうの空の色）
vec3 cloudMarch(vec3 col, vec3 d, float sd){
  vec3 ro = uCam;
  float t0, t1;
  if (ro.y < CB) { if (d.y <= 0.01) return col; t0 = (CB - ro.y) / d.y; t1 = (CT - ro.y) / d.y; }
  else if (ro.y > CT) { if (d.y >= -0.01) return col; t0 = (CT - ro.y) / d.y; t1 = (CB - ro.y) / d.y; }
  else { t0 = 0.0; t1 = d.y > 0.01 ? (CT - ro.y) / d.y : d.y < -0.01 ? (CB - ro.y) / d.y : 30000.0; }
  if (t0 > 42000.0) return col;
  t1 = min(t1, t0 + MAXLEN);
  // 大きな歩幅で上から見た雲のある所（天気マップ）を探し、見つけたらそこだけ細かい歩幅でたどる。
  // 細かく進んでも雲が無いまましばらく続いたら、また大きな歩幅に戻る（手前の薄い所で歩数を使い切らないように）
  float cs = (t1 - t0) / 64.0, thr = covThr() - 0.04;
  float t = t0, dt = cs, jj = h21(gl_FragCoord.xy), tHit = -1.0;
  int fineLeft = 0, used = 0;
  bool day = uSun.y > -0.06;
  vec3 Ld = day ? uSun : uMoon;
  vec3 Lc = (uSunCol * 1.6 + vec3(0.05, 0.062, 0.09) * uNight * smoothstep(0.0, 0.25, uMoon.y)) * (1.0 - smoothstep(0.8, 0.95, uCloud) * 0.7); // 厚い雨雲の日は日が差さない
  float cth = dot(d, Ld);
  float ph = mix(hgPhase(cth, 0.62), hgPhase(cth, -0.2), 0.35);
  ph = min(ph, 6.0) * 0.5 + 0.5;
  float sigma = 0.022; // 薄めにして縁をやわらかく
  vec3 L = vec3(0.0); float T = 1.0;
  for (int i = 0; i < 64 + CSTEPS; i++) {
    if (fineLeft <= 0) {
      vec3 pc = ro + d * (t + cs * 0.5);
      if (texture(uWeather, (pc.xz + uWind) / WSCALE).r > thr) { fineLeft = 5; dt = clamp(t * STEPK, 1400.0 / float(CSTEPS), 260.0); }
      else { t += cs; if (t > t1) break; continue; }
    }
    vec3 p = ro + d * (t + dt * jj);
    float den = cloudDen(p, 1.0 - smoothstep(3500.0, 9000.0, t));
    used++;
    fineLeft--;
    if (den > 0.003) {
      fineLeft = 5;
      if (tHit < 0.0) tHit = t;
      float od = 0.0;
      for (int j = 1; j <= LSTEPS; j++) {
        float lt = float(j * j) * LSTEP;
        od += cloudDen(p + Ld * lt, 0.0) * float(2 * j - 1) * LSTEP;
      }
      od *= sigma;
      float lT = max(exp(-od), exp(-od * 0.2) * 0.75);
      float hf = clamp((p.y - CB) / (CT - CB), 0.0, 1.0);
      float pw = mix(1.0, 1.0 - exp(-od * 2.0 - den * 4.0), 0.55 * (1.0 - max(cth, 0.0)));
      // 影の側は空の青を受けて、うすい紫がかった灰色に
      vec3 amb = uCloudCol * mix(0.3, 0.58, hf) * vec3(0.88, 0.88, 1.0) + uZenith * mix(0.35, 0.5, hf);
      vec3 S = Lc * lT * ph * pw + amb;
      float ext = den * sigma;
      float tr = exp(-ext * dt);
      L += T * S * (1.0 - tr);
      T *= tr;
      if (T < 0.02) break;
    }
    t += dt;
    if (t > t1 || used >= CSTEPS) break;
  }
  if (tHit < 0.0) return col;
  float fade = 1.0 - smoothstep(12000.0, 40000.0, tHit);
  float a = (1.0 - T) * fade;
  vec3 cc = L / max(1.0 - T, 1e-3);
  cc = mix(cc, col, smoothstep(4000.0, 30000.0, tHit) * 0.55); // 遠くの雲は空の色にかすむ
  return mix(col, cc, a);
}
`;

export function cloudDefines(q) {
  return q >= 2 ? { CLOUD_Q: 2, CSTEPS: 44, LSTEPS: 4, LSTEP: '24.0', MAXLEN: '22000.0', STEPK: '0.009' } : q >= 1 ? { CLOUD_Q: 1, CSTEPS: 30, LSTEPS: 3, LSTEP: '38.0', MAXLEN: '18000.0', STEPK: '0.016' } : { CLOUD_Q: 0, CSTEPS: 1, LSTEPS: 1, LSTEP: '1.0', MAXLEN: '1.0', STEPK: '1.0' };
}
