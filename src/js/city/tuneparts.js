// 改造の見た目: 塗装の模様（シェーダー）・外装の部品・ホイールのデザイン・ナンバー
import * as THREE from 'three';
import { mergeParts } from './carmodel.js';
import { GLOW_MARK } from './carfree.js';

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
  if (k < 10.5) return pStep(p.z * 0.75 + p.y - uPz.z - (s - 1.0));
  if (k < 11.5) return pStep(abs(p.x) - 0.24 * s);
  if (k < 12.5) { float v = n.y > 0.6 ? p.x : p.y; return pStep(abs(fract((v + 0.06 * s * sin(p.z * 5.0 / s)) / (0.26 * s)) - 0.5) - 0.25); }
  if (k < 13.5) { vec2 c = q / (0.17 * s), r = vec2(1.0, 1.7320508), h = r * 0.5, a = mod(c, r) - h, b = mod(c - h, r) - h, g = dot(a, a) < dot(b, b) ? a : b; g = abs(g); return pStep(0.43 - max(dot(g, normalize(r)), g.x)); }
  if (k < 14.5) { float v = (n.y > 0.6 ? p.x * 0.8 : p.y - uPz.z), t = abs(fract(p.z / (0.9 * s)) - 0.5) * 2.0, w = 0.07 * s + 0.05 * s * fract(p.z / (0.45 * s)); return pStep(abs(v - (t - 0.5) * 0.34 * s) - w); }
  if (k < 15.5) { vec2 c = q * 5.0 / s; return pStep(0.62 - pn2(c) * (0.55 + 0.6 * pn2(c * 0.3 + 3.0)) - 0.18 * pn2(c * 3.7)); }
  if (k < 16.5) { vec2 c = abs(fract(q / (0.3 * s)) - 0.5); return pStep(0.44 - max(c.x, c.y)); }
  if (k < 17.5) return pStep(-p.x + (s - 1.0) * 0.4);
  { vec2 c = q / vec2(0.3 * s, 0.16 * s); float y = floor(c.y), o = 1.0 - fract(c.y); return pStep(abs(length(vec2((fract(c.x + 0.5 * mod(y, 2.0)) - 0.5) * 2.0, o)) - 1.0) - 0.1); }
}
uniform vec4 uLc; // 車体の下側の色と、その高さ（w）
uniform sampler2D uDk; uniform vec4 uDb; uniform float uDn; uniform float uDr; uniform sampler2D uDm; uniform float uDe; vec2 dkUv = vec2(0.0);
// ステッカー: 面の向きで、絵の左・右・上・前・後ろの欄を選ぶ（carfree.js の paintDecals と同じ並び）
vec4 decal(){
  vec3 n = normalize(vPn), a = abs(n); vec2 q; vec4 c; float z = (vPp.z - uDb.x) / (uDb.y * 2.0) + 0.5, x = vPp.x / (uDb.z * 2.0) + 0.5, y = vPp.y / uDb.w;
  if (n.y > (uDn > 1.5 && a.x > a.z ? 0.9 : 0.6)) { q = vec2(z, x); c = vec4(0.5, 0.5, 0.5, 0.5); }
  else if (n.y < -0.6) { if (uDr < 0.5) return vec4(0.0); q = vec2(z, 1.0 - x); c = vec4(0.0, -0.5, 0.5, 0.5); }
  else if (a.x > a.z) { if (n.x > 0.0) { q = vec2(1.0 - z, y); c = vec4(0.0, 0.5, 0.5, 0.5); } else { q = vec2(z, y); c = vec4(0.0, 0.0, 0.5, 0.5); } }
  else if (n.z > 0.0) { q = vec2(x, y); c = vec4(0.5, 0.0, 0.25, 0.5); }
  else { q = vec2(1.0 - x, y); c = vec4(0.75, 0.0, 0.25, 0.5); }
  if (q.x < 0.004 || q.x > 0.996 || q.y < 0.008 || q.y > 0.992) return vec4(0.0);
  vec2 t = c.xy + q * c.zw; if (uDr > 0.5) t.y = (t.y * 2.0 + 1.0) / 3.0; // uDr: 底の欄があって 3 段
  dkUv = t; return texture2D(uDk, t);
}`;
export function patchPaint(mat, g, S) {
  const U = { uLc: { value: new THREE.Vector4(0, 0, 0, -99) }, uDk: { value: null }, uDb: { value: new THREE.Vector4(0, 1, 1, 1) }, uDn: { value: 0 }, uDr: { value: 0 }, uDm: { value: null }, uDe: { value: 0 }, uPt: { value: 0 }, uPs: { value: 1 }, uPc: { value: new THREE.Color() }, uPearl: { value: new THREE.Vector4(1, 1, 1, 0) }, uPz: { value: new THREE.Vector4(S.zF, S.zR, g.clear + (g.yBelt - g.clear) * 0.55, g.yBelt) } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPp; varying vec3 vPn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPp = position; vPn = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PAT)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat lMask = uLc.w > -9.0 ? pStep(vPp.y - uLc.w) : 0.0;\ndiffuseColor.rgb = mix(diffuseColor.rgb, uLc.rgb, lMask);\nfloat pMask = uPt > 0.5 ? paintMask() : 0.0;\ndiffuseColor.rgb = mix(diffuseColor.rgb, uPc, pMask);\nvec4 dkC = uDn > 0.5 ? decal() : vec4(0.0);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (pMask + lMask > 0.0) { float el = max(emissive.r, max(emissive.g, emissive.b)), dl = max(diffuse.r, max(diffuse.g, diffuse.b)); totalEmissiveRadiance = mix(mix(totalEmissiveRadiance, uLc.rgb * el / max(dl, 0.05), lMask), uPc * el / max(dl, 0.05), pMask); }')
      .replace('#include <lights_physical_fragment>', '{ float pf = 1.0 - abs(dot(normalize(vViewPosition), normal)); diffuseColor.rgb = mix(diffuseColor.rgb, uPearl.rgb, uPearl.a * smoothstep(0.15, 0.85, pf)); }\ndiffuseColor.rgb = diffuseColor.rgb * (1.0 - dkC.a) + dkC.rgb; totalEmissiveRadiance *= 1.0 - dkC.a * 0.85;\nif (uDn > 1.5) { metalnessFactor *= 1.0 - dkC.a; roughnessFactor = mix(roughnessFactor, 0.45, dkC.a); diffuseColor.a = max(diffuseColor.a, dkC.a); }\nvec4 dkM = uDe > 0.5 && dkC.a > 0.0 ? texture2D(uDm, dkUv) : vec4(0.0); vec3 dkV = dkM.rgb / max(dkM.a, 0.01);\nif (dkM.a > 0.0) { metalnessFactor = mix(metalnessFactor, dkV.r, dkM.a); roughnessFactor = mix(roughnessFactor, max(dkV.b, 0.02), dkM.a); totalEmissiveRadiance += dkC.rgb * dkV.g * 2.2 * dkM.a; }\n#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - dkM.a * step(0.5, dkV.b);\n#endif')
      .replace('#include <opaque_fragment>', `float gmK = max(emissive.r, max(emissive.g, emissive.b)) / max(max(diffuse.r, max(diffuse.g, diffuse.b)), 0.02) / 2.2 * (1.0 - dkC.a * 0.85) + dkV.g * dkM.a;
#ifndef OPAQUE
{ vec3 gl = dkC.rgb * dkV.g * dkM.a; float l = dot(gl, vec3(0.2126, 0.7152, 0.0722)); outgoingLight += gl * clamp(1.1 * dkV.g / max(l, 0.02) - 2.2, 0.0, 8.0); } // 窓のステッカー: 印を書けないので、にじむ明るさまで上げる
#endif
#include <opaque_fragment>
#ifdef OPAQUE
${GLOW_MARK('gmK')}
#endif`);
  };
  mat.customProgramCacheKey = () => 'paint-pat9'; mat.needsUpdate = true;
  return U;
}
export function setPattern(U, M, low) {
  if (M.lc >= 0) { const c = new THREE.Color(M.lc); U.uLc.value.set(c.r, c.g, c.b, low); } else U.uLc.value.w = -99;
  U.uPt.value = M.pt; U.uPs.value = M.ps / 100; U.uPc.value.setHex(M.pc);
  if (M.pe >= 0) { const c = new THREE.Color(M.pe); U.uPearl.value.set(c.r, c.g, c.b, 0.9); } else U.uPearl.value.w = 0;
}

export function setDecals(U, tex, box, glass, mer) { U.uDk.value = tex; U.uDm.value = tex && mer || null; U.uDe.value = tex && mer ? 1 : 0; U.uDr.value = tex && tex.image.height * 2 > tex.image.width ? 1 : 0; U.uDn.value = tex ? (glass ? 2 : 1) : 0; /* glass: 窓とその柱。鏡の窓でもステッカーは反射させない */ U.uDb.value.set(...box); }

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
    titan: S({ color: 0x7a6cc8, roughness: 0.2, metalness: 1 }), yellow: S({ color: 0xf4c21c, roughness: 0.45 }), orange: S({ color: 0xe8741c, roughness: 0.6 }), cloth: S({ color: 0x5c7a4a, roughness: 0.95 }),
    steel: S({ color: 0x6d7278, roughness: 0.4, metalness: 0.9 }), lamp: S({ color: 0xffffff, emissive: 0xfff0c8, emissiveIntensity: 2.4, roughness: 0.3 }),
    gold: S({ color: 0xe8b23a, roughness: 0.2, metalness: 1 }), red: S({ color: 0xc01c22, roughness: 0.6 }), tan: S({ color: 0x9a6a3c, roughness: 0.8 }), white: S({ color: 0xf2efe6, roughness: 0.5 }), blue: S({ color: 0x2a78c8, roughness: 0.4 }), pink: S({ color: 0xf08aa8, roughness: 0.7 }),
  });
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1);

// 外装の部品を作る。同じ材質は 1 つにまとめる（形は車の座標に焼きこむので、塗装の模様も続く）
export function buildParts(M, g, S, paint) {
  const T = M0(), L = new Map(), out = [], own = [];
  let kit = [paint, T.black, T.carbon, T.chrome, null, T.gold, T.titan][M.kc];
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
  // 部位の大きさ: ここから作った物を、付け根（pipe: 左右それぞれの後ろの端、ほか: 下のまん中）を中心に k 倍する
  const sized = (k, pipe, make) => {
    const n0 = new Map([...L].map(([m, l]) => [m, l.length])); make(); if (k === 100) return;
    const A = [], bb = new THREE.Box3(), t = new THREE.Box3(), at = new THREE.Vector3(), s = k / 100;
    for (const [m, l] of L) for (const e of l.slice(n0.get(m) || 0)) { e.geo.computeBoundingBox(); A.push(e); bb.union(t.copy(e.geo.boundingBox).applyMatrix4(e.matrix)); }
    for (const e of A) { const x = t.copy(e.geo.boundingBox).applyMatrix4(e.matrix).getCenter(at).x; if (pipe) at.set(Math.abs(x) < 0.15 ? 0 : Math.sign(x) * W * 0.26, (bb.min.y + bb.max.y) / 2, bb.max.z); else at.set(0, bb.min.y, (bb.min.z + bb.max.z) / 2); e.matrix.premultiply(new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).scale(new THREE.Vector3(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z))); }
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
  if (M.fb === 5) { band(zF, 1, fLen, yF + 0.01, 0.17, 0.06, 0.02); box(T.black, W * 0.5, 0.07, 0.03, 0, yF + 0.02, zF + 0.1); box(kit, hw(zF - 0.1) * 2 + 0.1, 0.02, 0.34, 0, yF - 0.08, zF - 0.02); }
  if (M.fb === 6) for (const s of [1, -1]) for (const k of [0.17, 0.3]) { cyl(T.black, 0.075, 0.06, 0.07, s * W * k, yF + 0.17, zF + 0.11, Math.PI / 2, 0, 0, 16); cyl(T.lamp, 0.062, 0.062, 0.015, s * W * k, yF + 0.17, zF + 0.15, Math.PI / 2, 0, 0, 16); }
  const hook = (z, y, d) => { box(T.red, 0.05, 0.035, 0.22, W * 0.25, y, z); P(T.red, new THREE.TorusGeometry(0.055, 0.017, 8, 16), W * 0.25, y, z + d * 0.15, 0, Math.PI / 2, 0); };
  if (M.fb === 7) { band(zF, 1, fLen, yF, 0.07, 0.05, 0.012); hook(zF + 0.08, yF + 0.12, 1); }
  if (M.fb === 8) { const y = yF + 0.12, z = zF + 0.14; box(T.black, W * 0.78, 0.16, 0.16, 0, y, z); cyl(T.steel, 0.07, 0.07, 0.34, 0, y + 0.13, z, 0, 0, Math.PI / 2, 16); for (const s of [1, -1]) { box(T.steel, 0.05, 0.17, 0.17, s * 0.2, y + 0.13, z); rod(T.red, 0.022, [s * W * 0.28, y, z + 0.06], [s * W * 0.28, y, z + 0.14]); } rod(T.red, 0.016, [0, y + 0.1, z + 0.07], [0, y, z + 0.12]); }
  // ---- 横
  const z1 = g.wb / 2 - ra - 0.04, z0 = -g.wb / 2 + ra + 0.04, zc = (z0 + z1) / 2, zl = z1 - z0;
  for (const s of [1, -1]) {
    const x = s * hw(zc) * 0.97;
    if (M.ss === 1) box(kit, 0.06, 0.12, zl, x, g.clear + 0.03, zc);
    if (M.ss === 2) { box(kit, 0.2, 0.05, zl, x + s * 0.05, g.clear + 0.02, zc); box(kit, 0.04, 0.16, 0.5, x + s * 0.12, g.clear + 0.1, z0 + 0.27, 0, 0, 0); }
    if (M.ss === 4) { box(kit, 0.09, 0.05, zl, x + s * 0.02, g.clear + 0.02, zc); for (const k of [0.2, 0.5, 0.8]) box(kit, 0.02, 0.17, 0.24, x + s * 0.09, g.clear + 0.1, z0 + zl * k, 0.3, 0, 0); }
    if (M.ss === 5) { box(kit, 0.07, 0.2, zl, x + s * 0.01, g.clear + 0.02, zc); box(T.black, 0.1, 0.025, zl, x + s * 0.03, g.clear - 0.07, zc); }
    if (M.ss === 3) { rod(T.steel, 0.04, [x + s * 0.13, g.clear + 0.02, z0 + 0.05], [x + s * 0.13, g.clear + 0.02, z1 - 0.05]); for (const k of [0.15, 0.5, 0.85]) rod(T.steel, 0.022, [x + s * 0.13, g.clear + 0.02, z0 + zl * k], [x - s * 0.1, g.clear + 0.08, z0 + zl * k]); }
  }
  // ---- 後ろ
  if (M.rb === 1 || M.rb === 2) band(zR, -1, rLen, yR, 0.1, 0.05, 0.012);
  if (M.rb === 2) { box(kit, W * 0.62, 0.02, 0.5, 0, yR - 0.01, zR + 0.08, 0.28); for (let k = -2; k <= 2; k++) box(kit, 0.018, 0.17, 0.44, k * W * 0.13, yR - 0.02, zR + 0.02); }
  if (M.rb === 3) { const y = yR + 0.12, z = zR - 0.17, w = W * 0.4; rod(T.steel, 0.04, [w, y, z], [-w, y, z]); rod(T.steel, 0.03, [w * 0.8, y + 0.2, z], [-w * 0.8, y + 0.2, z]); for (const s of [1, -1]) { rod(T.steel, 0.03, [s * w * 0.8, y, z], [s * w * 0.8, y + 0.2, z]); rod(T.steel, 0.03, [s * w * 0.6, y, z], [s * w * 0.6, y + 0.03, zR + 0.1]); } }
  if (M.rb === 4) { band(zR, -1, rLen, yR, 0.13, 0.05, 0.016); box(kit, W * 0.84, 0.025, 0.72, 0, yR - 0.03, zR + 0.06, 0.34); for (let k = -3; k <= 3; k++) box(kit, 0.02, 0.24, 0.62, k * W * 0.125, yR - 0.03, zR - 0.03, 0.12); }
  if (M.rb === 5) { band(zR, -1, rLen, yR, 0.07, 0.05, 0.012); hook(zR - 0.08, yR + 0.12, -1); }
  // ---- オーバーフェンダー
  if (M.of) {
    const w = [0, 0.09, 0.17, 0.17, 0.22][M.of], n = 11, r = ra + 0.035;
    for (const zw of [g.wb / 2, -g.wb / 2]) for (const s of [1, -1]) for (let i = 0; i < n; i++) {
      const a = -0.12 + (Math.PI + 0.24) * (i + 0.5) / n, z = zw + Math.cos(a) * r, y = R + Math.sin(a) * r;
      if (y > yt(z) + 0.02 && !g.truck) continue;
      const x = s * (hw(z) * S.side(Math.min(y, g.yBelt)) - 0.03 + w / 2);
      box(kit, w, 0.07, r * (Math.PI + 0.24) / n + 0.02, x, y, z, Math.PI / 2 - a, 0, 0);
      if (M.of === 3 && i % 2 === 0) cyl(T.chrome, 0.014, 0.014, 0.012, x + s * (w / 2 + 0.004), y, z, 0, 0, Math.PI / 2, 6);
    }
  }
  // ---- ボンネット
  sized(M.hs, false, () => {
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
  if (M.ho === 5) for (const s of [1, -1]) { box(kit, 0.24, 0.1, hl * 0.36, s * W * 0.17, hy + 0.02, hz, tilt); box(T.black, 0.19, 0.055, 0.02, s * W * 0.17, hy + 0.035 - Math.sin(tilt) * hl * 0.18, hz + hl * 0.18, tilt); }
  if (M.ho === 6) for (let k = 0; k < 7; k++) { const z = hz + (k - 3) * hl * 0.1; box(T.black, W * 0.42, 0.012, 0.05, 0, yt(z) + 0.022 * W, z, tilt + 0.1); box(kit, W * 0.44, 0.02, 0.035, 0, yt(z) + 0.022 * W + 0.012, z + 0.04, tilt + 0.3); }
  if (M.ho === 7) for (const s of [1, -1]) { const z = zF - hl * 0.18, y = yt(z) + 0.012 * W; cyl(T.chrome, 0.045, 0.045, 0.012, s * W * 0.27, y + 0.01, z, tilt, 0, 0, 16); cyl(T.steel, 0.012, 0.012, 0.07, s * W * 0.27, y + 0.04, z, tilt, 0, 0, 8); rod(T.red, 0.007, [s * W * 0.27, y + 0.05, z], [s * W * 0.33, y + 0.02, z - 0.07]); }
  });
  // ---- 屋根
  sized(M.rs, false, () => {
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
  if (M.ro === 7 || M.ro === 9) for (const k of [-0.28, 0.28]) { rod(T.black, 0.018, [rw * 0.85, roofY + 0.07, zm + rl * k], [-rw * 0.85, roofY + 0.07, zm + rl * k]); for (const s of [1, -1]) rod(T.black, 0.018, [s * rw * 0.85, roofY + 0.07, zm + rl * k], [s * rw * 0.88, roofY - 0.03, zm + rl * k]); }
  if (M.ro === 7) { const l = Math.min(0.95, g.L * 0.2), b = new THREE.SphereGeometry(1, 24, 12); { const a = b.attributes.position; for (let i = 0; i < a.count; i++) { const f = (v) => Math.sign(v) * Math.abs(v) ** 0.45; a.setXYZ(i, f(a.getX(i)) * rw * 0.5, f(a.getY(i)) * 0.16, f(a.getZ(i)) * l); } b.computeVertexNormals(); } P(M.kc ? kit : T.black, b, 0, roofY + 0.24, zm); box(T.chrome, rw * 1.01, 0.014, l * 1.8, 0, roofY + 0.24, zm); }
  if (M.ro === 8) { const l = Math.min(1.9, rl * 1.05), w = rw * 0.9, h = 0.85, a = Math.atan2(w, h), sl = Math.hypot(w, h); box(T.black, w * 2, 0.08, l, 0, roofY + 0.07, zm); for (const s of [1, -1]) box(T.cloth, 0.03, sl, l, s * w / 2, roofY + 0.1 + h / 2, zm, 0, 0, s * a); const t = new THREE.Shape(); t.moveTo(-w, 0); t.lineTo(w, 0); t.lineTo(0, h); t.closePath(); for (const s of [1, -1]) P(T.orange, new THREE.ExtrudeGeometry(t, { depth: 0.02, bevelEnabled: false }), 0, roofY + 0.1, zm + s * (l / 2 - 0.05) - 0.01); }
  if (M.ro === 9) for (const [x, m] of [[-0.3, T.red], [-0.17, T.red], [0.17, T.yellow], [0.3, T.yellow]]) { const l = Math.min(1.75, g.L * 0.38); box(m, 0.085, 0.018, l, x, roofY + 0.1, zm); box(m, 0.085, 0.018, 0.2, x, roofY + 0.14, zm + l / 2 + 0.08, -0.45); box(T.black, 0.06, 0.05, 0.28, x, roofY + 0.13, zm); }
  if (M.ro === 10) { const w = rw * 0.8, z = zm, y = roofY + 0.33; box(T.black, w * 2, 0.62, 0.42, 0, y, z); for (const s of [1, -1]) { for (const d of [1, -1]) { cyl(T.steel, 0.23, 0.23, 0.03, s * w * 0.52, y - 0.03, z + d * 0.215, Math.PI / 2, 0, 0, 24); cyl(T.black, 0.19, 0.1, 0.035, s * w * 0.52, y - 0.03, z + d * 0.222, d * Math.PI / 2, 0, 0, 24); P(T.chrome, new THREE.SphereGeometry(0.06, 12, 8), s * w * 0.52, y - 0.03, z + d * 0.22); cyl(T.chrome, 0.05, 0.05, 0.03, s * w * 0.52, y + 0.24, z + d * 0.215, Math.PI / 2, 0, 0, 14); } } }
  });
  // ---- スポイラー（後ろが屋根まである車は屋根の上に付ける）
  if (M.s) {
    const wag = g.truck || g.zC - zR < 1;
    const zs = g.truck ? zR + 0.4 : wag ? g.zC + 0.12 : zR + 0.24, ys = g.truck ? g.boxH - 0.17 : wag ? roofY : yt(zs) + 0.015 * W;
    const hh = [0, 0.12, 0.34, 0.5, 0, 0.5, 0, 0.56, 0.72, 0][M.s] * M.sh / 100, w = W * [0, 0.8, 0.9, 0.98, 0.86, 0.94, 0.8, 1, 0.94, 0.84][M.s] * M.sw / 100;
    if (M.s === 4) box(kit, w, 0.07, 0.24, 0, ys + 0.05, zs - 0.08, 0.42);
    else if (M.s === 9) { box(kit, w, 0.12, 0.3, 0, ys + 0.05, zs + 0.02, 0.2); box(kit, w * 1.04, 0.04, 0.42, 0, ys + 0.16, zs - 0.1, -0.08); box(T.black, w * 1.05, 0.045, 0.05, 0, ys + 0.18, zs - 0.31); for (let k = 0; k < 4; k++) box(T.black, w * 0.6, 0.012, 0.025, 0, ys + 0.125 - k * 0.012, zs + 0.13 - k * 0.055 + 0.03, 0.2); }
    else if (M.s === 6) { const zz = g.truck ? zR - 0.02 : g.zC - 0.04, yy = (g.truck ? g.boxH - 0.17 : roofY) - 0.01; box(kit, Math.min(w, rw * 2), 0.04, 0.34, 0, yy, zz, 0.1); }
    else {
      const d = [0, 0.26, 0.38, 0.36, 0, 0.32, 0, 0.4, 0.3][M.s], lv = M.s === 5 ? [1, 0.55] : M.s === 8 ? [1, 0.68, 0.36] : [1];
      for (const k of lv) { box(kit, w, 0.035, d, 0, ys + hh * k, zs, 0.1); box(kit, w, 0.05, 0.02, 0, ys + hh * k + 0.035, zs - d / 2, 0.1); }
      for (const s of [1, -1]) {
        if (M.s === 7) { const x = s * w * 0.27; rod(T.steel, 0.022, [x, ys - 0.01, zs + 0.16], [x, ys + hh + 0.1, zs + 0.12]); rod(T.steel, 0.022, [x, ys + hh + 0.1, zs + 0.12], [x, ys + hh + 0.01, zs - 0.06]); }
        else box(M.s === 3 ? T.steel : kit, 0.03, hh + 0.02, 0.13, s * w * 0.3, ys + hh / 2 - 0.01, zs);
        if (M.s > 1) box(kit, 0.02, M.s === 5 ? hh * 0.6 + 0.12 : M.s === 8 ? hh * 0.72 + 0.1 : 0.2, d + 0.08, s * w / 2, ys + hh * (M.s === 5 ? 0.8 : M.s === 8 ? 0.68 : 1) + 0.02, zs);
      }
    }
  }
  // ---- マフラー（内側は黒）
  const pipe = (r, l, x, y, z, rx = Math.PI / 2, ry = 0, rz = 0) => { cyl(T.chrome, r, r, l, x, y, z, rx, ry, rz, 16, true); cyl(T.chrome, r * 0.99, r * 0.86, l, x, y, z, rx, ry, rz, 16, true); cyl(T.black, r * 0.85, r * 0.85, l * 0.8, x, y, z, rx, ry, rz, 12); };
  const ye = yR + 0.05;
  sized(M.xs, true, () => {
  if (M.ex === 1) for (const s of [1, -1]) pipe(0.055, 0.28, s * W * 0.26, ye, zR - 0.04);
  if (M.ex === 2) for (const s of [1, -1]) for (const k of [0, 0.13]) pipe(0.055, 0.28, s * (W * 0.22 + k), ye, zR - 0.04);
  if (M.ex === 3) pipe(0.12, 0.42, -W * 0.24, ye + 0.03, zR - 0.08);
  if (M.ex === 4) for (const s of [1, -1]) { rod(T.chrome, 0.045, [s * (W / 2 + 0.02), g.clear + 0.02, z1 - 0.1], [s * (W / 2 + 0.02), g.clear + 0.02, z0 + 0.25]); pipe(0.055, 0.2, s * (W / 2 + 0.05), g.clear + 0.02, z0 + 0.18, Math.PI / 2, s * -0.5); }
  if (M.ex === 5) for (const s of [1, -1]) { const x = s * hw(g.zC) * 0.98, h = roofY - g.yBelt + 0.6; pipe(0.055, h, x, g.yBelt - 0.1 + h / 2, g.zC - 0.12, 0); cyl(T.steel, 0.075, 0.075, h * 0.45, x, g.yBelt + h * 0.35, g.zC - 0.12); }
  if (M.ex === 6) for (const s of [1, -1]) for (const k of [0, 0.14]) { const l = 1.7 - k * 2, a = -0.62; pipe(0.045, l, s * (W * 0.24 + k), ye + 0.05 + Math.cos(a) * l / 2, zR - 0.1 + Math.sin(a) * l / 2, a); }
  if (M.ex === 7) for (const s of [1, -1]) pipe(0.07, 0.3, s * 0.085, ye + 0.02, zR - 0.05);
  if (M.ex === 8) for (const s of [1, -1]) for (const [dx, dy] of [[0, 0], [0.12, 0], [0.06, 0.1]]) pipe(0.05, 0.28, s * (W * 0.22 + dx), ye + dy, zR - 0.04);
  if (M.ex === 9) for (const s of [1, -1]) { box(T.chrome, 0.24, 0.11, 0.26, s * W * 0.27, ye + 0.01, zR - 0.03); box(T.black, 0.205, 0.078, 0.02, s * W * 0.27, ye + 0.01, zR - 0.153); }
  });
  // ---- 飾り
  sized(M.as, false, () => {
  if (M.ac === 1) { const x = W * 0.36, z = zR + 0.25, y = yt(z); rod(T.black, 0.009, [x, y, z], [x, y + 1.25, z - 0.1]); box(M.kc === 4 ? kit : T.red, 0.012, 0.24, 0.42, x, y + 1.12, z - 0.31); }
  if (M.ac === 2) for (const s of [1, -1]) { const e = new THREE.ConeGeometry(0.17, 0.3, 4); e.scale(1, 1, 0.45); P(kit, e, s * rw * 0.55, roofY + 0.12, g.zB - 0.22, 0, 0, -s * 0.2); const e2 = new THREE.ConeGeometry(0.1, 0.2, 4); e2.scale(1, 1, 0.45); P(T.pink, e2, s * rw * 0.55, roofY + 0.1, g.zB - 0.18, 0, 0, -s * 0.2); }
  if (M.ac === 3) { const n = 8, r = 0.24; cyl(T.gold, r, r * 0.94, 0.14, 0, roofY + 0.07, zm, 0, 0, 0, 24, true); cyl(T.gold, r * 0.95, r * 0.9, 0.05, 0, roofY + 0.03, zm, 0, 0, 0, 24); for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; P(T.gold, new THREE.ConeGeometry(0.075, 0.16, 6), Math.cos(a) * r, roofY + 0.2, zm + Math.sin(a) * r); P(k % 2 ? T.red : T.blue, new THREE.SphereGeometry(0.03, 8, 6), Math.cos(a) * r, roofY + 0.3, zm + Math.sin(a) * r); } }
  if (M.ac === 4) { const y = (yR + yt(zR)) / 2 + 0.12; rod(T.gold, 0.035, [0, y, zR + 0.05], [0, y, zR - 0.4]); for (const s of [1, -1]) P(T.gold, new THREE.TorusGeometry(0.16, 0.04, 8, 20), s * 0.19, y, zR - 0.42); }
  if (M.ac === 5) { const sh = new THREE.Shape(); sh.moveTo(0.45, 0); sh.quadraticCurveTo(0.12, 0.42, -0.3, 0.55); sh.quadraticCurveTo(-0.12, 0.22, -0.22, 0); const e = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 }); P(kit, e, 0.025, roofY - 0.02, zm, 0, -Math.PI / 2, 0); }
  if (M.ac === 6) for (const s of [1, -1]) { const z = zF - 0.25, y = yt(z); cyl(T.white, 0.045, 0.07, 0.24, s * W * 0.27, y + 0.1, z, 0.1, 0, -s * 0.9); P(T.white, new THREE.ConeGeometry(0.045, 0.34, 10), s * (W * 0.27 + 0.13), y + 0.31, z + 0.03, 0.15, 0, -s * 0.15); }

  if (M.ac === 7) for (const s of [1, -1]) for (let k = 0; k < 6; k++) { const l = 0.95 - k * 0.11, a = 0.95 - k * 0.24, e = new THREE.SphereGeometry(1, 10, 6); e.scale(l / 2, 0.02, 0.085); P(T.white, e, s * (rw * 0.55 + Math.cos(a) * l / 2), roofY + 0.06 + Math.sin(a) * l / 2, zm - 0.1 - k * 0.075, 0, 0, s * a); }
  if (M.ac === 8) for (const s of [1, -1]) { const e = new THREE.SphereGeometry(1, 14, 10); e.scale(0.1, 0.36, 0.06); P(T.white, e, s * rw * 0.35, roofY + 0.32, g.zB - 0.25, -0.15, 0, -s * 0.16); const e2 = new THREE.SphereGeometry(1, 12, 8); e2.scale(0.055, 0.27, 0.03); P(T.pink, e2, s * rw * 0.35, roofY + 0.32, g.zB - 0.205, -0.15, 0, -s * 0.16); }
  if (M.ac === 9) { cyl(T.black, 0.42, 0.42, 0.03, 0, roofY + 0.03, zm, 0, 0, 0, 28); cyl(T.black, 0.28, 0.25, 0.46, 0, roofY + 0.27, zm, 0, 0, 0, 28); cyl(T.red, 0.257, 0.254, 0.08, 0, roofY + 0.09, zm, 0, 0, 0, 28); }
  if (M.ac === 10) { const m = M.kc === 4 ? kit : T.pink; for (const s of [1, -1]) { const e = new THREE.ConeGeometry(0.2, 0.42, 16); e.scale(1, 1, 0.5); P(m, e, s * 0.22, roofY + 0.2, g.zB - 0.25, 0, 0, s * Math.PI / 2); box(m, 0.1, 0.34, 0.03, s * 0.12, roofY + 0.07, g.zB - 0.22, -0.3, 0, s * 0.5); } P(m, new THREE.SphereGeometry(0.085, 14, 10), 0, roofY + 0.2, g.zB - 0.23); }
  if (M.ac === 11) { const b = new THREE.SphereGeometry(1, 18, 12); b.scale(0.24, 0.17, 0.32); P(T.yellow, b, 0, roofY + 0.16, zm); P(T.yellow, new THREE.SphereGeometry(0.15, 16, 12), 0, roofY + 0.4, zm + 0.17); P(T.yellow, new THREE.ConeGeometry(0.09, 0.2, 10), 0, roofY + 0.24, zm - 0.33, -0.9); const k = new THREE.SphereGeometry(1, 12, 8); k.scale(0.07, 0.025, 0.09); P(T.orange, k, 0, roofY + 0.38, zm + 0.34); for (const s of [1, -1]) P(T.black, new THREE.SphereGeometry(0.02, 8, 6), s * 0.07, roofY + 0.45, zm + 0.295); }
  if (M.ac === 12) { rod(T.steel, 0.02, [0, roofY - 0.02, zm], [0, roofY + 0.3, zm]); P(T.red, new THREE.SphereGeometry(0.06, 12, 8), 0, roofY + 0.31, zm); for (const [s, m] of [[1, T.yellow], [-1, T.blue]]) box(m, 0.5, 0.02, 0.13, s * 0.28, roofY + 0.3, zm, s * 0.3); }
  });
  // ---- ボンネットの先の飾り
  if (M.em) { const z = zF - 0.16, y = yt(z) + 0.01; cyl(T.chrome, 0.018, 0.03, 0.05, 0, y + 0.02, z);
    if (M.em === 1) P(T.chrome, new THREE.SphereGeometry(0.05, 14, 10), 0, y + 0.085, z);
    if (M.em === 2) { const s = new THREE.Shape(); for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + k / 10 * Math.PI * 2, r = k % 2 ? 0.032 : 0.08; s[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } P(T.gold, new THREE.ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: false }), 0, y + 0.11, z - 0.008); }
    if (M.em === 3) for (const s of [1, -1]) for (let k = 0; k < 3; k++) box(T.chrome, 0.15 - k * 0.03, 0.012, 0.035, s * (0.07 - k * 0.012), y + 0.1 - k * 0.022, z - 0.03 - k * 0.03, 0, s * 0.45, s * 0.35);
    if (M.em === 4) for (const [x, h, r] of [[0, 0.16, 0], [0.035, 0.11, -0.3], [-0.035, 0.11, 0.3]]) { const e = new THREE.ConeGeometry(0.028, h, 10); P(x ? T.orange : T.red, e, x, y + 0.04 + h / 2, z, -0.35, 0, r); } }
  // ---- フロントガラスのひさし・泥よけ・シュノーケル・車の後ろ
  if (M.vz) { const d = M.vz === 1 ? 0.18 : 0.34; box(M.kc ? kit : T.black, rw * 1.86, 0.03, d + 0.1, 0, roofY + 0.055 - d * 0.1, g.zB + d * 0.5 - 0.04, 0.2); }
  if (M.mf) for (const zw of [g.wb / 2, -g.wb / 2]) for (const s of [1, -1]) { const z = zw - ra - 0.01, h = R * 0.8; box(M.mf === 2 ? T.red : T.black, Math.max(0.2, g.wheelW), h, 0.014, s * (hw(z) - g.wheelW * 0.55), R * 0.25 + h / 2, z, 0.06); }
  if (M.sn) { const x = hw(g.zA) * 0.97 + 0.03, y0 = g.yBelt - 0.12; rod(T.black, 0.042, [-x, y0, g.zA + 0.16], [-x, g.yBelt + 0.04, g.zA + 0.1]); rod(T.black, 0.042, [-x, g.yBelt + 0.04, g.zA + 0.1], [-rw - 0.05, roofY + 0.08, g.zB + 0.03]); box(T.black, 0.1, 0.12, 0.13, -rw - 0.05, roofY + 0.13, g.zB + 0.05); }
  if (M.bt) { const y = (yR + yt(zR)) / 2 + 0.16, z = zR - 0.17;
    if (M.bt === 1) { const t = new THREE.TorusGeometry(R * 0.72, R * 0.27, 12, 28); P(T.black, t, 0, y, z); cyl(T.steel, R * 0.5, R * 0.5, 0.1, 0, y, z, Math.PI / 2, 0, 0, 24); cyl(T.chrome, R * 0.16, R * 0.16, 0.14, 0, y, z - 0.02, Math.PI / 2, 0, 0, 12); box(T.black, 0.2, 0.2, 0.2, 0, y, zR - 0.04); }
    else for (const s of [1, -1]) { box(T.red, 0.3, 0.4, 0.15, s * 0.2, y, zR - 0.13); cyl(T.black, 0.03, 0.03, 0.05, s * 0.2 + 0.08, y + 0.22, zR - 0.13); rod(T.black, 0.014, [s * 0.2 - 0.07, y + 0.23, zR - 0.13], [s * 0.2 + 0.03, y + 0.23, zR - 0.13]); box(T.black, 0.31, 0.03, 0.16, s * 0.2, y - 0.05, zR - 0.13); } }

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
  if (d === 8) sp(10, rr * 0.12, 0.04, id);
  if (d === 9) for (let k = 0; k < 7; k++) { const a = k / 7 * TAU; p(new THREE.BoxGeometry(0.04, rr * 0.13, rr * 0.5).translate(fx, 0, rr * 0.36).rotateX(a)); for (const s of [1, -1]) p(new THREE.BoxGeometry(0.036, rr * 0.09, rr * 0.45).rotateX(s * 0.42).translate(fx, -s * rr * 0.09, rr * 0.75).rotateX(a)); }
  if (d === 10) sp(3, rr * 0.42, 0.05, id);
  if (d === 11) for (let k = 0; k < 6; k++) { p(new THREE.TorusGeometry(rr * 0.25, rr * 0.055, 8, 20).rotateY(X).translate(fx, 0, rr * 0.64).rotateX(k / 6 * TAU)); p(new THREE.BoxGeometry(0.03, rr * 0.1, rr * 0.3).translate(fx, 0, rr * 0.25).rotateX(k / 6 * TAU)); }
  if (d === 12) { p(new THREE.CylinderGeometry(rr * 0.94, rr * 0.96, 0.03, 32).rotateZ(X).translate(fx, 0, 0)); for (let k = 0; k < 8; k++) p(new THREE.CylinderGeometry(rr * 0.13, rr * 0.13, 0.012, 16).rotateZ(X).translate(fx + 0.016, 0, rr * 0.66).rotateX(k / 8 * TAU), D); }
  if (d === 13) for (let k = 0; k < 6; k++) for (let j = 0; j < 6; j++) { const r = rr * (0.24 + j * 0.13); p(new THREE.BoxGeometry(0.035, rr * 0.15, rr * 0.22).rotateX(0.75).translate(fx, 0, r).rotateX(k / 6 * TAU - j * 0.19)); }
  if (d === 7) sp(16, 0.05, 0.012, (g) => g.rotateZ(0.6));
  p(new THREE.CylinderGeometry(rr * 0.19, rr * 0.22, 0.05, 14).rotateZ(X).translate(fx + 0.01, 0, 0));
  const out = mergeParts(L, true); for (const l of L) l.geo.dispose();
  wheelC.set(key, out); return out;
}
