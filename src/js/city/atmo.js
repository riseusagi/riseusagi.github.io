// 空の大気: レイリー散乱（空の青・夕焼けの赤）とミー散乱（太陽のまわりのかすみ）を、地球の大気の数字で計算する。
// 空のシェーダー（GLSL）と、霧の色を決める JS で同じ式を使う（地平線の空と霧の色がそろう）
export const SUN_I = 22; // 太陽の明るさ（昼の天頂が今までの空と同じくらいの明るさになる値）

export const ATMO_GLSL = `
#ifndef ATMO_N
#define ATMO_N 12
#endif
const float A_PR = 6360e3, A_PA = 6420e3, A_HR = 8000.0, A_HM = 1200.0, A_G = 0.76;
const vec3 A_BR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const float A_BM = 8e-6;
const vec3 A_BO = vec3(0.65e-6, 1.88e-6, 0.085e-6); // オゾン（夕方・明け方の空の青さ）
vec2 aRay(vec3 o, vec3 d, float r) { float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c; if (h < 0.0) return vec2(1e9, -1e9); h = sqrt(h); return vec2(-b - h, -b + h); }
// 高さ camH（m）から向き d を見たときの、向き s の光（明るさ 1）が散乱して届く色
vec3 atmo(vec3 d, vec3 s, float camH) {
  vec3 o = vec3(0.0, A_PR + camH, 0.0);
  float tmax = aRay(o, d, A_PA).y;
  vec2 gh = aRay(o, d, A_PR); if (gh.x > 0.0) tmax = min(tmax, gh.x);
  float odR = 0.0, odM = 0.0, t0 = 0.0;
  vec3 sR = vec3(0.0), sM = vec3(0.0);
  float mu = dot(d, s);
  float pR = 0.0596831 * (1.0 + mu * mu);
  float pM = 0.1193662 * ((1.0 - A_G * A_G) * (1.0 + mu * mu)) / ((2.0 + A_G * A_G) * pow(1.0 + A_G * A_G - 2.0 * A_G * mu, 1.5));
  for (int i = 0; i < ATMO_N; i++) {
    float u1 = (float(i) + 1.0) / float(ATMO_N), t1 = tmax * u1 * u1, seg = t1 - t0, tm = 0.5 * (t0 + t1); t0 = t1;
    vec3 p = o + d * tm;
    float hh = length(p) - A_PR;
    float hr = exp(-hh / A_HR) * seg, hm = exp(-hh / A_HM) * seg;
    odR += hr; odM += hm;
    float sl = aRay(p, s, A_PA).y / 4.0, lR = 0.0, lM = 0.0; bool lit = true;
    for (int j = 0; j < 4; j++) {
      vec3 q = p + s * (sl * (float(j) + 0.5));
      float hq = length(q) - A_PR;
      if (hq < 0.0) { lit = false; break; }
      lR += exp(-hq / A_HR) * sl; lM += exp(-hq / A_HM) * sl;
    }
    if (lit) { vec3 att = exp(-((A_BR + A_BO) * (odR + lR) + A_BM * 1.1 * (odM + lM))); sR += att * hr; sM += att * hm; }
  }
  return sR * A_BR * pR + sM * A_BM * pM;
}
`;

// 同じ計算（JS）。out に [r, g, b]
const PR = 6360e3, PA = 6420e3, HR = 8000, HM = 1200, G = 0.76, BR = [5.8e-6, 13.5e-6, 33.1e-6], BM = 8e-6, BO = [0.65e-6, 1.88e-6, 0.085e-6];
function ray(ox, oy, oz, dx, dy, dz, r) {
  const b = ox * dx + oy * dy + oz * dz, c = ox * ox + oy * oy + oz * oz - r * r, h = b * b - c;
  if (h < 0) return null; const s = Math.sqrt(h); return [-b - s, -b + s];
}
export function atmoJS(dx, dy, dz, sx, sy, sz, camH, out) {
  const ox = 0, oy = PR + camH, oz = 0;
  let tmax = ray(ox, oy, oz, dx, dy, dz, PA)[1];
  const g = ray(ox, oy, oz, dx, dy, dz, PR); if (g && g[0] > 0) tmax = Math.min(tmax, g[0]);
  const N = 12, mu = dx * sx + dy * sy + dz * sz;
  const pR = 0.0596831 * (1 + mu * mu);
  const pM = 0.1193662 * ((1 - G * G) * (1 + mu * mu)) / ((2 + G * G) * Math.pow(1 + G * G - 2 * G * mu, 1.5));
  let odR = 0, odM = 0, t0 = 0; const sR = [0, 0, 0], sM = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    const u1 = (i + 1) / N, t1 = tmax * u1 * u1, seg = t1 - t0, t = 0.5 * (t0 + t1); t0 = t1;
    const px = ox + dx * t, py = oy + dy * t, pz = oz + dz * t;
    const hh = Math.hypot(px, py, pz) - PR, hr = Math.exp(-hh / HR) * seg, hm = Math.exp(-hh / HM) * seg;
    odR += hr; odM += hm;
    const sl = ray(px, py, pz, sx, sy, sz, PA)[1] / 4; let lR = 0, lM = 0, lit = true;
    for (let j = 0; j < 4; j++) {
      const u = sl * (j + 0.5), hq = Math.hypot(px + sx * u, py + sy * u, pz + sz * u) - PR;
      if (hq < 0) { lit = false; break; }
      lR += Math.exp(-hq / HR) * sl; lM += Math.exp(-hq / HM) * sl;
    }
    if (!lit) continue;
    for (let k = 0; k < 3; k++) { const a = Math.exp(-((BR[k] + BO[k]) * (odR + lR) + BM * 1.1 * (odM + lM))); sR[k] += a * hr; sM[k] += a * hm; }
  }
  for (let k = 0; k < 3; k++) out[k] = sR[k] * BR[k] * pR + sM[k] * BM * pM;
  return out;
}
