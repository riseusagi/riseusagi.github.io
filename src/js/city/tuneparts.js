// 改造の見た目: 塗装の模様（シェーダー）・外装の部品・ホイールのデザイン・ナンバー
import * as THREE from 'three';
import { mergeParts } from './carmodel.js';

let neonTex = null;
export function neonTexture() {
  if (neonTex) return neonTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  neonTex = new THREE.CanvasTexture(c);
  return neonTex;
}
export function plateTexture(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#f4f4ef'; x.fillRect(0, 0, 256, 128); x.strokeStyle = '#1d3a6e'; x.lineWidth = 8; x.strokeRect(6, 6, 244, 116);
  x.fillStyle = '#111'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let s = 78; do { x.font = `bold ${s}px sans-serif`; s -= 4; } while (x.measureText(text).width > 222 && s > 16);
  x.fillText(text, 128, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------------------------------------------------------------- 塗装の模様・パール
// 車の座標（+Z 前・+X 左・+Y 上）で決めるので、へこんでも模様がずれない
const PAT = `
varying vec3 vPp; varying vec3 vPn; uniform float uPt; uniform float uPs; uniform vec3 uPc; uniform vec4 uPearl; uniform vec4 uPz;
float ph2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float pn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(ph2(i), ph2(i + vec2(1, 0)), f.x), mix(ph2(i + vec2(0, 1)), ph2(i + vec2(1, 1)), f.x), f.y); }
float pStep(float d){ float w = max(fwidth(d), 1e-4); return 1.0 - smoothstep(-w, w, d); }
float paintMask(){
  vec3 p = vPp, n = abs(normalize(vPn)); float s = uPs, k = uPt;
  vec2 q = n.y > 0.6 ? p.xz : n.x > n.z ? p.zy : p.xy;
  if (k < 1.5) return pStep(abs(abs(p.x) - 0.17 * s) - 0.09 * s);
  if (k < 2.5) return pStep(min(abs(p.y - uPz.z) - 0.05 * s, abs(p.y - uPz.z - 0.1 * s) - 0.015 * s));
  if (k < 3.5) return pStep(p.y - uPz.z - 0.05 * (s - 1.0) * 4.0 - 0.06 * sin(p.z * 0.9));
  if (k < 4.5) return smoothstep(-0.5, 0.5, (p.z - (uPz.x + uPz.y) * 0.5) / ((uPz.x - uPz.y) * s));
  if (k < 5.5) { vec2 c = q / (0.26 * s), w = max(fwidth(c), 1e-4), t = 2.0 * (abs(fract((c - 0.5 * w) * 0.5) - 0.5) - abs(fract((c + 0.5 * w) * 0.5) - 0.5)) / w; return 0.5 - 0.5 * t.x * t.y; }
  if (k < 6.5) { vec2 c = q * 2.6 / s; return pStep(0.52 - (pn2(c) * 0.65 + pn2(c * 2.3 + 7.0) * 0.35)); }
  if (k < 7.5) { float m = uPz.x - p.z, l = n.y > 0.6 ? p.x * 1.0 : p.y * 1.7;
    float e = 0.55 + 0.75 * pow(abs(sin(l * 6.0 + 0.6 * sin(m * 3.0))), 1.6) + 0.45 * pow(abs(sin(l * 13.0 + 1.3 + 0.8 * sin(m * 4.0))), 3.0); return pStep(m - e * s); }
  if (k < 8.5) return pStep(sin((n.y > 0.6 ? p.z : p.z + p.y * 0.5) * 13.0 / s + 4.5 * pn2(q * 2.2 / s)));
  if (k < 9.5) { vec2 c = q / (0.3 * s); c.x += 0.5 * mod(floor(c.y), 2.0); return pStep(length(fract(c) - 0.5) - 0.3); }
  return pStep(p.z * 0.75 + p.y - uPz.z - (s - 1.0));
}`;
export function patchPaint(mat, g, S) {
  const U = { uPt: { value: 0 }, uPs: { value: 1 }, uPc: { value: new THREE.Color() }, uPearl: { value: new THREE.Vector4(1, 1, 1, 0) }, uPz: { value: new THREE.Vector4(S.zF, S.zR, g.clear + (g.yBelt - g.clear) * 0.55, g.yBelt) } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPp; varying vec3 vPn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPp = position; vPn = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PAT)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat pMask = uPt > 0.5 ? paintMask() : 0.0;\ndiffuseColor.rgb = mix(diffuseColor.rgb, uPc, pMask);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (pMask > 0.0) { float el = max(emissive.r, max(emissive.g, emissive.b)), dl = max(diffuse.r, max(diffuse.g, diffuse.b)); totalEmissiveRadiance = mix(totalEmissiveRadiance, uPc * el / max(dl, 0.05), pMask); }')
      .replace('#include <lights_physical_fragment>', '{ float pf = 1.0 - abs(dot(normalize(vViewPosition), normal)); diffuseColor.rgb = mix(diffuseColor.rgb, uPearl.rgb, uPearl.a * smoothstep(0.15, 0.85, pf)); }\n#include <lights_physical_fragment>');
  };
  mat.customProgramCacheKey = () => 'paint-pat1'; mat.needsUpdate = true;
  return U;
}
export function setPattern(U, M) {
  U.uPt.value = M.pt; U.uPs.value = M.ps / 100; U.uPc.value.setHex(M.pc);
  if (M.pe >= 0) { const c = new THREE.Color(M.pe); U.uPearl.value.set(c.r, c.g, c.b, 0.9); } else U.uPearl.value.w = 0;
}

// ---------------------------------------------------------------- 部品の材質
let mats = null, carbonTex = null;
function carbon() {
  if (carbonTex) return carbonTex;
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 4 < 2 ? '#2b2d30' : '#141517'; x.fillRect(i * 8, j * 8, 8, 8); }
  carbonTex = new THREE.CanvasTexture(c); carbonTex.colorSpace = THREE.SRGBColorSpace; carbonTex.wrapS = carbonTex.wrapT = THREE.RepeatWrapping; carbonTex.repeat.set(10, 6); carbonTex.anisotropy = 4;
  return carbonTex;
}
function M0() {
  if (mats) return mats;
  const S = (o) => new THREE.MeshStandardMaterial(o);
  return (mats = {
    black: S({ color: 0x0d0e10, roughness: 0.45, metalness: 0.2 }), chrome: S({ color: 0xd8dade, roughness: 0.12, metalness: 1 }),
    carbon: new THREE.MeshPhysicalMaterial({ map: carbon(), roughness: 0.4, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }),
    steel: S({ color: 0x6d7278, roughness: 0.4, metalness: 0.9 }), lamp: S({ color: 0xffffff, emissive: 0xfff0c8, emissiveIntensity: 2.4, roughness: 0.3 }),
    gold: S({ color: 0xe8b23a, roughness: 0.2, metalness: 1 }), red: S({ color: 0xc01c22, roughness: 0.6 }), tan: S({ color: 0x9a6a3c, roughness: 0.8 }), white: S({ color: 0xf2efe6, roughness: 0.5 }), blue: S({ color: 0x2a78c8, roughness: 0.4 }), pink: S({ color: 0xf08aa8, roughness: 0.7 }),
  });
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1);

// 外装の部品を作る。同じ材質は 1 つにまとめる（形は車の座標に焼きこむので、塗装の模様も続く）
export function buildParts(M, g, S, paint) {
  const T = M0(), L = new Map(), out = [], own = [];
  let kit = [paint, T.black, T.carbon, T.chrome][M.kc];
  if (M.kc === 4) { kit = new THREE.MeshPhysicalMaterial({ color: M.kk, roughness: 0.3, metalness: 0.4, clearcoat: 1 }); own.push(kit); }
  const P = (mat, geo, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const mx = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _one);
    let l = L.get(mat); if (!l) L.set(mat, l = []); l.push({ geo, matrix: mx });
  };
  const box = (mat, w, h, d, x, y, z, rx, ry, rz) => P(mat, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  const cyl = (mat, r0, r1, h, x, y, z, rx, ry, rz, n = 12, open = false) => P(mat, new THREE.CylinderGeometry(r0, r1, h, n, 1, open), x, y, z, rx, ry, rz);
  // a→b をつなぐ丸い棒
  const rod = (mat, r, a, b) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
    const mx = new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), _one);
    let l = L.get(mat); if (!l) L.set(mat, l = []); l.push({ geo: new THREE.CylinderGeometry(r, r, len, 8), matrix: mx });
  };
  const { zF, zR, hw, yt, yb } = S, W = g.W, R = g.wheelR, ra = R + 0.075;
  const rk = g.truck || g.rack || g.taxi ? 1 : M.rh / 100, roofY = g.yBelt + (g.roofH - g.yBelt) * rk + 0.01, zm = (g.zB + g.zC) / 2, rl = Math.max(0.7, g.zB - g.zC), rw = hw(zm) * g.tumble;
  // 車体のふちに沿った帯（前・後ろ）: z0 から端まで両側と正面
  const band = (zEnd, dir, len, y, h, t, outw) => {
    const pts = [], n = 5;
    for (let i = 0; i <= n; i++) { const z = zEnd - dir * len * (1 - i / n); pts.push([hw(z) + outw, z + (i === n ? dir * (0.05 + outw) : 0)]); }
    const all = [...pts, ...pts.slice().reverse().map(([x, z]) => [-x, z])];
    for (let i = 0; i + 1 < all.length; i++) {
      const [x0, z0] = all[i], [x1, z1] = all[i + 1], l = Math.hypot(x1 - x0, z1 - z0); if (l < 0.01) continue;
      box(kit, t, h, l + t * 0.7, (x0 + x1) / 2, y, (z0 + z1) / 2, 0, Math.atan2(x1 - x0, z1 - z0), 0);
    }
  };
  const fLen = Math.max(0.12, g.ovF - ra - 0.05), rLen = Math.max(0.12, g.L - g.wb - g.ovF - ra - 0.05);
  const yF = yb(zF) + 0.01, yR = yb(zR) + 0.01;
  // ---- 前
  if (M.fb === 1 || M.fb === 3) band(zF, 1, fLen, yF, 0.09, 0.05, 0.015);
  if (M.fb === 2 || M.fb === 3) {
    box(kit, hw(zF - 0.1) * 2 + 0.16, 0.025, 0.5, 0, yF - 0.05, zF - 0.06);
    for (const s of [1, -1]) rod(T.steel, 0.01, [s * W * 0.24, yF - 0.04, zF + 0.16], [s * W * 0.24, yF + 0.14, zF + 0.05]);
  }
  if (M.fb === 3) for (const s of [1, -1]) for (const [dy, dz] of [[0.12, 0.28], [0.24, 0.34]]) { const z = zF - dz; box(kit, 0.16, 0.018, 0.22, s * (hw(z) + 0.05), yF + dy, z, 0.18, s * 0.25, s * 0.2); }
  if (M.fb === 4) {
    const y0 = yF + 0.05, y1 = yt(zF - 0.05) + 0.12, z = zF + 0.2, w = W * 0.34;
    for (const s of [1, -1]) { rod(T.steel, 0.035, [s * w, y0, z], [s * w * 0.8, y1, z - 0.02]); rod(T.steel, 0.03, [s * w, y0 + 0.08, z], [s * w, y0 + 0.08, zF - 0.1]); }
    rod(T.steel, 0.035, [w * 0.8, y1, z - 0.02], [-w * 0.8, y1, z - 0.02]); rod(T.steel, 0.03, [w, y0 + 0.02, z], [-w, y0 + 0.02, z]); rod(T.steel, 0.025, [w * 0.9, (y0 + y1) / 2, z], [-w * 0.9, (y0 + y1) / 2, z]);
  }
  // ---- 横
  const z1 = g.wb / 2 - ra - 0.04, z0 = -g.wb / 2 + ra + 0.04, zc = (z0 + z1) / 2, zl = z1 - z0;
  for (const s of [1, -1]) {
    const x = s * hw(zc) * 0.97;
    if (M.ss === 1) box(kit, 0.06, 0.12, zl, x, g.clear + 0.03, zc);
    if (M.ss === 2) { box(kit, 0.2, 0.05, zl, x + s * 0.05, g.clear + 0.02, zc); box(kit, 0.04, 0.16, 0.5, x + s * 0.12, g.clear + 0.1, z0 + 0.27, 0, 0, 0); }
    if (M.ss === 3) { rod(T.steel, 0.04, [x + s * 0.13, g.clear + 0.02, z0 + 0.05], [x + s * 0.13, g.clear + 0.02, z1 - 0.05]); for (const k of [0.15, 0.5, 0.85]) rod(T.steel, 0.022, [x + s * 0.13, g.clear + 0.02, z0 + zl * k], [x - s * 0.1, g.clear + 0.08, z0 + zl * k]); }
  }
  // ---- 後ろ
  if (M.rb === 1 || M.rb === 2) band(zR, -1, rLen, yR, 0.1, 0.05, 0.012);
  if (M.rb === 2) { box(kit, W * 0.62, 0.02, 0.5, 0, yR - 0.01, zR + 0.08, 0.28); for (let k = -2; k <= 2; k++) box(kit, 0.018, 0.17, 0.44, k * W * 0.13, yR - 0.02, zR + 0.02); }
  if (M.rb === 3) { const y = yR + 0.12, z = zR - 0.17, w = W * 0.4; rod(T.steel, 0.04, [w, y, z], [-w, y, z]); rod(T.steel, 0.03, [w * 0.8, y + 0.2, z], [-w * 0.8, y + 0.2, z]); for (const s of [1, -1]) { rod(T.steel, 0.03, [s * w * 0.8, y, z], [s * w * 0.8, y + 0.2, z]); rod(T.steel, 0.03, [s * w * 0.6, y, z], [s * w * 0.6, y + 0.03, zR + 0.1]); } }
  // ---- オーバーフェンダー
  if (M.of) {
    const w = M.of === 1 ? 0.09 : 0.17, n = 11, r = ra + 0.035;
    for (const zw of [g.wb / 2, -g.wb / 2]) for (const s of [1, -1]) for (let i = 0; i < n; i++) {
      const a = -0.12 + (Math.PI + 0.24) * (i + 0.5) / n, z = zw + Math.cos(a) * r, y = R + Math.sin(a) * r;
      if (y > yt(z) + 0.02 && !g.truck) continue;
      const x = s * (hw(z) * S.side(Math.min(y, g.yBelt)) - 0.03 + w / 2);
      box(kit, w, 0.07, r * (Math.PI + 0.24) / n + 0.02, x, y, z, Math.PI / 2 - a, 0, 0);
      if (M.of === 3 && i % 2 === 0) cyl(T.chrome, 0.014, 0.014, 0.012, x + s * (w / 2 + 0.004), y, z, 0, 0, Math.PI / 2, 6);
    }
  }
  // ---- ボンネット
  const hz = (g.zA + zF) / 2, hl = zF - g.zA, hy = yt(hz) + 0.022 * W;
  const tilt = Math.atan2(yt(hz - 0.2) - yt(hz + 0.2), 0.4);
  if (M.ho === 1) { box(kit, 0.5, 0.12, hl * 0.42, 0, hy + 0.03, hz, tilt); box(T.black, 0.42, 0.07, 0.02, 0, hy + 0.045 - Math.sin(tilt) * hl * 0.21, hz + hl * 0.21, tilt); }
  if (M.ho === 2) for (const s of [1, -1]) for (let k = 0; k < 3; k++) { const z = hz + (k - 1) * 0.15; box(T.black, 0.3, 0.015, 0.09, s * W * 0.2, yt(z) + 0.02 * W, z, tilt + 0.12); box(kit, 0.32, 0.02, 0.03, s * W * 0.2, yt(z) + 0.02 * W + 0.015, z + 0.05, tilt); }
  if (M.ho === 4) { const b = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2); b.scale(0.32, 0.12, hl * 0.4); P(kit, b, 0, hy - 0.02, hz, tilt); }
  if (M.ho === 3) {
    box(T.steel, 0.46, 0.2, 0.62, 0, hy + 0.06, hz, tilt); box(T.chrome, 0.36, 0.2, 0.5, 0, hy + 0.25, hz, tilt);
    for (let k = 0; k < 5; k++) box(T.black, 0.37, 0.012, 0.02, 0, hy + 0.355, hz - 0.2 + k * 0.1, tilt);
    box(T.red, 0.42, 0.13, 0.3, 0, hy + 0.42, hz + 0.02, tilt - 0.1); for (const s of [-1, 0, 1]) cyl(T.black, 0.05, 0.05, 0.02, s * 0.13, hy + 0.43, hz + 0.18, Math.PI / 2 - 0.1);
    for (const y of [0.1, 0.27]) cyl(T.black, 0.09, 0.09, 0.05, 0, hy + y, hz + 0.34, Math.PI / 2, 0, 0, 16);
    for (const s of [1, -1]) for (let k = 0; k < 4; k++) rod(T.chrome, 0.028, [s * 0.22, hy + 0.08, hz - 0.22 + k * 0.15], [s * 0.42, hy + 0.02, hz - 0.3 + k * 0.15]);
  }
  // ---- 屋根
  if (M.ro === 1 || M.ro === 5) {
    const w = rw * 0.86, l = rl * 0.42, y = roofY + 0.1;
    for (const s of [1, -1]) { rod(T.black, 0.02, [s * w, y, zm - l], [s * w, y, zm + l]); for (const k of [-0.8, 0.8]) rod(T.black, 0.018, [s * w, y, zm + l * k], [s * w * 0.98, roofY - 0.03, zm + l * k]); }
    for (let k = -2; k <= 2; k++) rod(T.black, 0.014, [w, y, zm + l * k / 2], [-w, y, zm + l * k / 2]);
    if (M.ro === 5) { box(T.tan, w * 0.95, 0.26, l * 0.8, w * 0.4, y + 0.14, zm + l * 0.35); box(T.blue, w * 0.7, 0.2, l * 0.7, -w * 0.5, y + 0.11, zm + l * 0.4, 0, 0.12); cyl(T.red, 0.13, 0.13, w * 1.5, 0, y + 0.14, zm - l * 0.5, 0, 0, Math.PI / 2); box(T.black, w * 0.97, 0.02, 0.04, w * 0.4, y + 0.28, zm + l * 0.35); }
  }
  if (M.ro === 2) { box(kit, 0.4, 0.12, 0.45, 0, roofY + 0.05, zm + rl * 0.18, -0.06); box(T.black, 0.33, 0.07, 0.02, 0, roofY + 0.06, zm + rl * 0.18 + 0.226); }
  if (M.ro === 3) { const z = g.zB - 0.12, y = roofY + 0.12; rod(T.black, 0.022, [rw * 0.8, y - 0.09, z], [-rw * 0.8, y - 0.09, z]); for (const k of [-0.6, -0.2, 0.2, 0.6]) { cyl(T.black, 0.085, 0.07, 0.07, k * rw, y, z, Math.PI / 2, 0, 0, 16); cyl(T.lamp, 0.07, 0.07, 0.015, k * rw, y, z + 0.04, Math.PI / 2, 0, 0, 16); } }
  if (M.ro === 4) for (let k = -3; k <= 3; k++) box(kit, 0.012, 0.09, 0.22, k * rw * 0.24, roofY + 0.03, g.zC + 0.12, 0.12);
  if (M.ro === 6) {
    const b = new THREE.SphereGeometry(1, 20, 10); b.scale(0.27, 0.035, Math.min(1.25, g.L * 0.27)); P(T.white, b, 0, roofY + 0.13, zm, -0.02);
    const b2 = new THREE.SphereGeometry(1, 12, 6); b2.scale(0.05, 0.037, Math.min(1.2, g.L * 0.26)); P(T.blue, b2, 0, roofY + 0.133, zm, -0.02);
    for (const k of [-0.3, 0.3]) { rod(T.black, 0.018, [rw * 0.75, roofY + 0.08, zm + rl * k], [-rw * 0.75, roofY + 0.08, zm + rl * k]); }
    box(T.blue, 0.015, 0.16, 0.12, 0, roofY + 0.22, zm - Math.min(1.05, g.L * 0.22), -0.3);
  }
  // ---- スポイラー（後ろが屋根まである車は屋根の上に付ける）
  if (M.s) {
    const wag = g.truck || g.zC - zR < 1;
    const zs = g.truck ? zR + 0.4 : wag ? g.zC + 0.12 : zR + 0.24, ys = g.truck ? g.boxH - 0.17 : wag ? roofY : yt(zs) + 0.015 * W;
    const hh = [0, 0.12, 0.34, 0.5, 0, 0.5, 0][M.s] * M.sh / 100, w = W * [0, 0.8, 0.9, 0.98, 0.86, 0.94, 0.8][M.s] * M.sw / 100;
    if (M.s === 4) box(kit, w, 0.07, 0.24, 0, ys + 0.05, zs - 0.08, 0.42);
    else if (M.s === 6) { const zz = g.truck ? zR - 0.02 : g.zC - 0.04, yy = (g.truck ? g.boxH - 0.17 : roofY) - 0.01; box(kit, Math.min(w, rw * 2), 0.04, 0.34, 0, yy, zz, 0.1); }
    else {
      const d = [0, 0.26, 0.38, 0.36, 0, 0.32][M.s], lv = M.s === 5 ? [1, 0.55] : [1];
      for (const k of lv) { box(kit, w, 0.035, d, 0, ys + hh * k, zs, 0.1); box(kit, w, 0.05, 0.02, 0, ys + hh * k + 0.035, zs - d / 2, 0.1); }
      for (const s of [1, -1]) {
        box(M.s === 3 ? T.steel : kit, 0.03, hh + 0.02, 0.13, s * w * 0.3, ys + hh / 2 - 0.01, zs);
        if (M.s > 1) box(kit, 0.02, M.s === 5 ? hh * 0.6 + 0.12 : 0.2, d + 0.08, s * w / 2, ys + hh * (M.s === 5 ? 0.8 : 1) + 0.02, zs);
      }
    }
  }
  // ---- マフラー（内側は黒）
  const pipe = (r, l, x, y, z, rx = Math.PI / 2, ry = 0, rz = 0) => { cyl(T.chrome, r, r, l, x, y, z, rx, ry, rz, 16, true); cyl(T.chrome, r * 0.99, r * 0.86, l, x, y, z, rx, ry, rz, 16, true); cyl(T.black, r * 0.85, r * 0.85, l * 0.8, x, y, z, rx, ry, rz, 12); };
  const ye = yR + 0.05;
  if (M.ex === 1) for (const s of [1, -1]) pipe(0.055, 0.28, s * W * 0.26, ye, zR - 0.04);
  if (M.ex === 2) for (const s of [1, -1]) for (const k of [0, 0.13]) pipe(0.055, 0.28, s * (W * 0.22 + k), ye, zR - 0.04);
  if (M.ex === 3) pipe(0.12, 0.42, -W * 0.24, ye + 0.03, zR - 0.08);
  if (M.ex === 4) for (const s of [1, -1]) { rod(T.chrome, 0.045, [s * (W / 2 + 0.02), g.clear + 0.02, z1 - 0.1], [s * (W / 2 + 0.02), g.clear + 0.02, z0 + 0.25]); pipe(0.055, 0.2, s * (W / 2 + 0.05), g.clear + 0.02, z0 + 0.18, Math.PI / 2, s * -0.5); }
  if (M.ex === 5) for (const s of [1, -1]) { const x = s * hw(g.zC) * 0.98, h = roofY - g.yBelt + 0.6; pipe(0.055, h, x, g.yBelt - 0.1 + h / 2, g.zC - 0.12, 0); cyl(T.steel, 0.075, 0.075, h * 0.45, x, g.yBelt + h * 0.35, g.zC - 0.12); }
  if (M.ex === 6) for (const s of [1, -1]) for (const k of [0, 0.14]) { const l = 1.7 - k * 2, a = -0.62; pipe(0.045, l, s * (W * 0.24 + k), ye + 0.05 + Math.cos(a) * l / 2, zR - 0.1 + Math.sin(a) * l / 2, a); }
  // ---- 飾り
  if (M.ac === 1) { const x = W * 0.36, z = zR + 0.25, y = yt(z); rod(T.black, 0.009, [x, y, z], [x, y + 1.25, z - 0.1]); box(M.kc === 4 ? kit : T.red, 0.012, 0.24, 0.42, x, y + 1.12, z - 0.31); }
  if (M.ac === 2) for (const s of [1, -1]) { const e = new THREE.ConeGeometry(0.17, 0.3, 4); e.scale(1, 1, 0.45); P(kit, e, s * rw * 0.55, roofY + 0.12, g.zB - 0.22, 0, 0, -s * 0.2); const e2 = new THREE.ConeGeometry(0.1, 0.2, 4); e2.scale(1, 1, 0.45); P(T.pink, e2, s * rw * 0.55, roofY + 0.1, g.zB - 0.18, 0, 0, -s * 0.2); }
  if (M.ac === 3) { const n = 8, r = 0.24; cyl(T.gold, r, r * 0.94, 0.14, 0, roofY + 0.07, zm, 0, 0, 0, 24, true); cyl(T.gold, r * 0.95, r * 0.9, 0.05, 0, roofY + 0.03, zm, 0, 0, 0, 24); for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; P(T.gold, new THREE.ConeGeometry(0.075, 0.16, 6), Math.cos(a) * r, roofY + 0.2, zm + Math.sin(a) * r); P(k % 2 ? T.red : T.blue, new THREE.SphereGeometry(0.03, 8, 6), Math.cos(a) * r, roofY + 0.3, zm + Math.sin(a) * r); } }
  if (M.ac === 4) { const y = (yR + yt(zR)) / 2 + 0.12; rod(T.gold, 0.035, [0, y, zR + 0.05], [0, y, zR - 0.4]); for (const s of [1, -1]) P(T.gold, new THREE.TorusGeometry(0.16, 0.04, 8, 20), s * 0.19, y, zR - 0.42); }
  if (M.ac === 5) { const sh = new THREE.Shape(); sh.moveTo(0.45, 0); sh.quadraticCurveTo(0.12, 0.42, -0.3, 0.55); sh.quadraticCurveTo(-0.12, 0.22, -0.22, 0); const e = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 }); P(kit, e, 0.025, roofY - 0.02, zm, 0, -Math.PI / 2, 0); }
  if (M.ac === 6) for (const s of [1, -1]) { const z = zF - 0.25, y = yt(z); cyl(T.white, 0.045, 0.07, 0.24, s * W * 0.27, y + 0.1, z, 0.1, 0, -s * 0.9); P(T.white, new THREE.ConeGeometry(0.045, 0.34, 10), s * (W * 0.27 + 0.13), y + 0.31, z + 0.03, 0.15, 0, -s * 0.15); }

  for (const [mat, list] of L) {
    const o = new THREE.Mesh(mergeParts(list, false), mat);
    for (const it of list) it.geo.dispose();
    o.castShadow = true; o.receiveShadow = true; o.userData.own = true; if (own.includes(mat)) o.userData.ownMat = true;
    out.push(o);
  }
  return out;
}

// ---------------------------------------------------------------- ホイール（明るい所が選んだ色、奥は暗い色）
const wheelC = new Map();
export function wheelDesign(R, W, sporty, d) {
  const key = [R, W, sporty ? 1 : 0, d].join('_');
  if (wheelC.has(key)) return wheelC.get(key);
  const rr = R * (sporty ? 0.72 : 0.64), A = new THREE.Color(1, 1, 1), D = new THREE.Color(0.1, 0.1, 0.11), G = new THREE.Color(0.35, 0.36, 0.38), L = [], TAU = Math.PI * 2;
  const p = (geo, color = A) => L.push({ geo, color }), X = Math.PI / 2;
  p(new THREE.CylinderGeometry(rr, rr, W * 0.9, 28, 1, true).rotateZ(X), d === 4 ? A : D);
  const face = d === 4 ? 0.02 : 0.28;
  p(new THREE.CylinderGeometry(rr * 0.99, rr * 0.99, 0.02, 28).rotateZ(X).translate(W * (face - 0.02), 0, 0), D);
  p(new THREE.CylinderGeometry(rr * 0.78, rr * 0.78, 0.025, 20).rotateZ(X).translate(W * 0.0, 0, 0), G);
  p(new THREE.TorusGeometry(rr * 0.97, d === 4 ? 0.022 : 0.013, 6, 32).rotateY(X).translate(W * 0.42, 0, 0));
  const fx = W * (face + 0.07), sp = (n, w, t, f) => { for (let k = 0; k < n; k++) p(f(new THREE.BoxGeometry(t, w, rr * 0.84)).translate(fx, 0, rr * 0.52).rotateX(k / n * TAU)); };
  const id = (g) => g;
  if (d === 0) sp(sporty ? 10 : 5, sporty ? 0.03 : 0.06, 0.035, id);
  if (d === 1) sp(5, rr * 0.27, 0.05, id);
  if (d === 2) for (const s of [1, -1]) sp(12, 0.02, 0.022, (g) => g.rotateX(s * 0.42));
  if (d === 3) { p(new THREE.CylinderGeometry(rr * 0.93, rr * 0.96, 0.03, 32).rotateZ(X).translate(fx, 0, 0)); for (let k = 0; k < 10; k++) p(new THREE.CylinderGeometry(rr * 0.075, rr * 0.075, 0.012, 12).rotateZ(X).translate(fx + 0.016, 0, rr * 0.72).rotateX(k / 10 * TAU), D); }
  if (d === 4) sp(6, rr * 0.2, 0.04, id);
  if (d === 5) { const s = new THREE.Shape(); for (let k = 0; k < 10; k++) { const a = k / 10 * TAU, r = k % 2 ? rr * 0.42 : rr * 0.96; s[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } p(new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }).rotateY(X).translate(fx - 0.015, 0, 0)); }
  if (d === 6) for (const s of [1, -1]) sp(20, 0.008, 0.008, (g) => g.rotateX(s * 0.16).translate(s * 0.012, 0, 0));
  if (d === 7) sp(16, 0.05, 0.012, (g) => g.rotateZ(0.6));
  p(new THREE.CylinderGeometry(rr * 0.19, rr * 0.22, 0.05, 14).rotateZ(X).translate(fx + 0.01, 0, 0));
  const out = mergeParts(L, true); for (const l of L) l.geo.dispose();
  wheelC.set(key, out); return out;
}
