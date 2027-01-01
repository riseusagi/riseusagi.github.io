// モビルスーツの目（ツインアイ・モノアイ・額のカメラ）を光らせる。絵はそのままで、頭の中の決まった範囲にある「色のついた所」だけを明るくする
import * as THREE from 'three';

// 機体ごと: 頭の骨から見た範囲 [左右の内, 左右の外, 下, 上]（左右対称）。p: 桃色・紫の目（ふつうは緑・青）、g: 1 つ目の範囲（目）の明るさ（ふつう 1.5。2 つ目からの額のカメラは 0.8）
const EYES = {
  nu: { b: [[0.13, 0.47, 0.56, 0.72], [0, 0.17, 1.57, 1.76]] },
  sinanju: { b: [[0, 0.16, 0.17, 0.37]] },
  xi: { b: [[0.08, 0.8, 0.8, 1.4]] },
  god: { b: [[0.1, 0.42, 0.66, 0.82], [0, 0.13, 1.07, 1.28], [0, 0.13, 1.56, 1.74]] },
  gouf: { b: [[0, 0.45, 0.5, 1.25]], p: 1 },
  fau: { b: [[0.08, 0.43, 0.76, 0.92], [0, 0.13, 1.58, 1.73]] },
  acguy: { b: [[0, 0.32, -0.1, 0.5]], p: 1 },
  zeta: { b: [[0.08, 0.45, 0.08, 0.26], [0, 0.13, 0.74, 1.14]] },
  bigzam: { b: [[0, 1.8, 1.4, 3]], p: 1, g: 0.8 },
  psycho: { b: [[0.05, 1, 1.55, 2.02]], p: 1, g: 1.1 },
  f91: { b: [[0.08, 0.44, 0.8, 0.98], [0, 0.15, 1.38, 1.7]] },
  gm: { b: [[0, 9.2, 8, 19], [0, 2.8, 23.4, 28.6]], g: 0.45 },
};
const BOX = 3, IDLE = 0.35;
function patch(mat, E, u) {
  const m = mat.clone(), box = { value: [0, 1, 2].map((i) => new THREE.Vector4(...(E.b[i] || [1, 0, 1, 0]))) }, pk = { value: E.p || 0 }, basic = m.isMeshBasicMaterial;
  m.userData.eyeOf = undefined; m.eyeOf = mat;
  m.onBeforeCompile = (s) => {
    s.uniforms.uEye = u; s.uniforms.uEyeB = box; s.uniforms.uEyeP = pk; s.uniforms.uEyeG = { value: E.g || 1.5 };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEyeP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEyeP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vEyeP; uniform float uEye, uEyeP, uEyeG; float eyeG = 1.0; uniform vec4 uEyeB[${BOX}];
float eyeMask(vec3 c) {
  float x = abs(vEyeP.x), k = 0.0, a = max(c.r, max(c.g, c.b)), d = min(c.r, min(c.g, c.b));
  for (int i = 0; i < ${BOX}; i++) { vec4 b = uEyeB[i]; if (x >= b.x && x <= b.y && vEyeP.y >= b.z && vEyeP.y <= b.w) k = i == 0 ? 1.0 : 2.0; }
  eyeG = k > 1.5 ? 0.8 : uEyeG; return vEyeP.z < 0.0 ? min(k, 1.0) * smoothstep(0.3, 0.5, 1.0 - d / max(a, 1e-4)) * (uEyeP > 0.5 ? step(c.g, a * 0.72) * step(a * 0.55, c.r) : step(c.r, a * 0.72)) * (uEyeP > 0.5 ? smoothstep(0.05, 0.12, a) : smoothstep(0.004, 0.02, a)) : 0.0;
}
vec3 eyeGlow(vec3 c) { float a = max(c.r, max(c.g, c.b)); return mix(c / max(a, 1e-4), vec3(1.0), 0.12) * (0.65 + 0.35 * smoothstep(0.0, 0.5, a)) * 3.4 * eyeG; }`)
      .replace(basic ? '#include <color_fragment>' : '#include <emissivemap_fragment>', basic ? `#include <color_fragment>
{ vec3 c = diffuseColor.rgb; float k = eyeMask(c); diffuseColor.rgb = mix(c, c * 0.3 + eyeGlow(c) * uEye, k); }` : `#include <emissivemap_fragment>
{ vec3 c = diffuseColor.rgb; float k = eyeMask(c); totalEmissiveRadiance = mix(totalEmissiveRadiance, eyeGlow(c) * uEye, k); }`);
  };
  m.customProgramCacheKey = () => 'eye' + (basic ? 1 : 0);
  return m;
}
// 組み立てたあとに 1 回。lit: 前から光っていた目（誰も乗せない敵も、うすく光る）
export function addEyes(M, k) {
  const E = EYES[k], h = M.bones.head; if (!E || !h) return M;
  const u = { value: 0 }, done = new Map(); M.eye = u; M.eyeLit = ['sinanju', 'xi', 'gouf', 'bigzam', 'psycho'].includes(k) ? IDLE : 0; u.value = M.eyeLit;
  for (const o of h.children) if (o.isMesh) { if (!done.has(o.material)) done.set(o.material, patch(o.material, E, u)); o.material = done.get(o.material); }
  return M;
}
// 毎コマ。on: 1 人が乗っている / 0 誰も乗っていない / -1 敵が動かしている
export function eyeUpd(M, on, dt) {
  const u = M && M.eye; if (!u) return;
  if (on > 0) { if (!M.eyeOn) { M.eyeOn = true; M.eyeT = 0; } M.eyeT += dt; const t = M.eyeT; u.value = t < 0.12 ? t / 0.12 : t < 0.24 ? 0.15 : 1 + 1.3 * Math.exp(-(t - 0.24) * 4); } // 乗った瞬間に 1 度またたき、強く光ってから落ち着く
  else { M.eyeOn = false; const w = on < 0 ? M.eyeLit : 0; u.value += (w - u.value) * (1 - Math.exp(-5 * dt)); }
}
