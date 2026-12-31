// 水の描画: 海（島のまわり。カメラについて動く板）と、湖・川・池（チャンクごとのメッシュ）
// 海は「海岸線までの距離」を小さなテクスチャに焼いておき、陸の上は描かず、浅いところを明るく・波打ちぎわを泡立てる
import * as THREE from 'three';
import { SEA_Y, coastDist, ISLAND_R } from './world.js';
import { FOGU, WILD_FOG } from './materials.js';

const TN = 240; // 海岸線までの距離を焼くマスの数。1 マス 30m なら 7.2km 四方

// さざ波の模様（くり返しの継ぎ目なし）: rg = 傾き、b = 高さ。風の向きにそろった波をたくさん重ねて作る
let ripTex = null;
function rippleTex() {
  if (ripTex) return ripTex;
  const N = 256, W = 56, hx = new Float32Array(N * N), sx = new Float32Array(N * N), sy = new Float32Array(N * N);
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const cx = new Float32Array(N), sn = new Float32Array(N), cy = new Float32Array(N), sm = new Float32Array(N);
  for (let w = 0; w < W; w++) {
    const k = 2 + 26 * (w / W) ** 1.6, a = 0.5 + (rnd() + rnd() + rnd() - 1.5) * 1.5;
    const kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k), kl = Math.hypot(kx, ky); if (!kl) continue;
    const amp = kl ** -1.35, ph = rnd() * 6.2832, q = Math.PI * 2 / N;
    for (let i = 0; i < N; i++) { cx[i] = Math.cos(kx * i * q + ph); sn[i] = Math.sin(kx * i * q + ph); cy[i] = Math.cos(ky * i * q); sm[i] = Math.sin(ky * i * q); }
    for (let y = 0, o = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
      const c = cx[x] * cy[y] - sn[x] * sm[y], s = sn[x] * cy[y] + cx[x] * sm[y];
      hx[o] += amp * c; sx[o] -= amp * kx * s; sy[o] -= amp * ky * s;
    }
  }
  let ms = 0, mh = 0;
  for (let o = 0; o < N * N; o++) { ms = Math.max(ms, Math.abs(sx[o]), Math.abs(sy[o])); mh = Math.max(mh, Math.abs(hx[o])); }
  const d = new Uint8Array(N * N * 4);
  for (let o = 0; o < N * N; o++) { d[o * 4] = 127.5 + 127.5 * sx[o] / ms; d[o * 4 + 1] = 127.5 + 127.5 * sy[o] / ms; d[o * 4 + 2] = 127.5 + 127.5 * hx[o] / mh; d[o * 4 + 3] = 255; }
  const t = ripTex = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

// 海と湖で共通の水。sea: うねりがある。depthCode は wDep（水の深さ m）・wFoam（泡 0〜1）・wDeep / wShal（深い所・浅い所の色）を決める
// 光り方: 水面の反射（フレネル、反射率 2%）はそのままの明るさで、水の中の色だけ深さ×見る角度で濃くなる（浅い所・真下は底が透ける）
function waterShader(sh, uTime, sea, depthCode) {
  sh.uniforms.uTime = uTime; sh.uniforms.uFarCap = FOGU.uFarCap; sh.uniforms.uRip = { value: rippleTex() };
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vWatW; uniform float uTime; uniform float uFarCap; uniform sampler2D uRip;
float wDep, wFoam, wA, wDist, wHt; vec3 wV; vec2 wG;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 p = vWatW.xz; float t = uTime;
  wV = cameraPosition - vWatW; wDist = length(wV); wV /= wDist;
  // 向きと大きさのちがうさざ波を重ねる（回して重ねるので、くり返しが見えない）
  vec3 a = texture2D(uRip, p / 31.0 + t * vec2(0.031, 0.022)).xyz * 2.0 - 1.0;
  vec3 b = texture2D(uRip, mat2(0.8, 0.6, -0.6, 0.8) * p / 11.3 - t * vec2(-0.052, 0.061)).xyz * 2.0 - 1.0;
  vec3 c = texture2D(uRip, mat2(0.28, -0.96, 0.96, 0.28) * p / 3.1 + t * vec2(0.11, 0.085)).xyz * 2.0 - 1.0;
  float gust = 0.55 + 0.9 * texture2D(uRip, p / 410.0 + t * 0.0021).b; // 風のむら（さざ波の強い所・なめらかな所）
  wG = (a.xy * ${sea ? '0.24' : '0.075'} + mat2(0.8, -0.6, 0.6, 0.8) * b.xy * ${sea ? '0.20' : '0.075'} + mat2(0.28, 0.96, -0.96, 0.28) * c.xy * ${sea ? '0.15' : '0.07'}) * gust;
  wHt = a.z * 0.6 + b.z * 0.4;
${sea ? `  wG += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.16 + t * 1.15 + a.z * 0.7) * 0.075;
  wG += vec2(0.35, 0.94) * cos(dot(p, vec2(0.35, 0.94)) * 0.33 + t * 1.7 + b.z * 0.6) * 0.05;` : ''}
  vec3 wDeep, wShal; wFoam = 0.0;
  ${depthCode}
  wA = 1.0 - exp(-max(wDep, 0.0) * 0.6 / max(wV.y, 0.25));
  diffuseColor.rgb = mix(wShal, wDeep, 1.0 - exp(-max(wDep, 0.0) * 0.32));
  diffuseColor.rgb += wShal * 0.22 * smoothstep(0.1, 0.9, wHt) * (1.0 - wV.y); // 波の山は光が抜けて明るい
  wFoam = clamp(wFoam, 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.88, 0.9), wFoam);
  wA = max(wA, wFoam * 0.9);
}`)
    // 遠くの細かい波は 1 画素に何本も入る → 平らにして、そのぶん粗く（太陽の光が帯のように広がる）
    .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(${sea ? '0.06, 0.24' : '0.035, 0.12'}, smoothstep(20.0, 900.0, wDist)); roughnessFactor = mix(roughnessFactor, 0.8, wFoam);`)
    .replace('#include <normal_fragment_maps>', `{
  vec2 g = wG * mix(0.25, 1.0, smoothstep(0.0, 0.3, wV.y)) / (1.0 + wDist * 0.0016);
  vec3 nW = normalize(vec3(-g.x, 1.0, -g.y)), r = reflect(-wV, nW);
  if (r.y < 0.03) { r.y = 0.03 + (0.03 - r.y) * 0.3; nW = normalize(normalize(r) + wV); } // 水の中へ向かう反射は、次の波に当たって上へ返る
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`)
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.02);')
    .replace('#include <opaque_fragment>', `{
  float f = 0.02 + 0.98 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 5.0);
  float edge = smoothstep(0.0, 0.12, wDep + wFoam * 0.1);
  gl_FragColor = vec4(totalDiffuse * wA + min(totalSpecular, vec3(3.5)), 1.0 - (1.0 - wA) * (1.0 - f)) * edge;
}`)
    .replace('#include <fog_fragment>', WILD_FOG.replace('WILDV', '1.0').replace('mix(gl_FragColor.rgb, fogColor, fogF)', 'mix(gl_FragColor.rgb, fogColor * gl_FragColor.a, fogF)'));
}
const waterMat = () => {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, depthWrite: false });
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; // 反射を透明度で弱めない（色は掛け算ずみ）
  m.defines.SSR_KIND = 0;
  return m;
};

// 湖・川・池: 頂点ごとの深さ wd
export function makeWaterMaterial(uTime, uNight = { value: 0 }) {
  const mat = waterMat();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uPoolN = uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wd;\nvarying float vWd;\nvarying vec3 vWatW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWd = wd;\nvWatW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    waterShader(sh, uTime, false, `float pl = step(40.0, vWd); // プール（wd に 50 を足してある）: 澄んだ青い水、底まで透けて、光のあみ目がゆれる
  wDep = mix(vWd, (vWd - 50.0) * 0.26, pl); wDeep = mix(vec3(0.010, 0.045, 0.040), vec3(0.01, 0.20, 0.30), pl); wShal = mix(vec3(0.07, 0.17, 0.12), vec3(0.05, 0.38, 0.46), pl);
  if (pl > 0.5) { float n1 = texture2D(uRip, p / 5.1 + t * vec2(0.035, 0.02)).b, n2 = texture2D(uRip, p.yx / 4.3 - t * vec2(0.025, 0.04)).b; wShal += vec3(0.30, 0.42, 0.40) * pow(1.0 - abs(n1 - n2), 14.0); wG *= 0.7; }
  wFoam = (1.0 - pl) * smoothstep(0.22, 0.04, vWd + wHt * 0.05) * 0.12;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWd; uniform float uPoolN;')
      .replace('gl_FragColor = vec4(totalDiffuse * wA +', 'float pn = step(40.0, vWd) * uPoolN; // 夜のプール: 水の中の照明で光る\n  totalDiffuse += pn * (vec3(0.02, 0.26, 0.36) + diffuseColor.rgb * vec3(0.15, 0.55, 0.60)) / max(wA, 0.25);\n  gl_FragColor = vec4(totalDiffuse * wA +');
  };
  mat.customProgramCacheKey = () => 'water4';
  return mat;
}

// 水面を下から見た面（水面の板は上からしか見えないので、水の中にいるときだけ出す）
export class WaterUnder {
  constructor(scene, uTime) {
    this.u = { uRip: { value: rippleTex() }, uTime, uFog: { value: new THREE.Color() }, uLit: { value: new THREE.Color() }, uFar: { value: 120 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide,
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vW; uniform sampler2D uRip; uniform float uTime, uFar; uniform vec3 uFog, uLit;
void main() {
  vec3 d = cameraPosition - vW; float L = length(d), up = abs(d.y) / max(L, 0.01);
  float a = texture2D(uRip, vW.xz / 19.0 + uTime * vec2(0.03, 0.02)).b, b = texture2D(uRip, vW.zx / 7.3 - uTime * vec2(0.05, 0.03)).b;
  float w = smoothstep(0.35, 0.75, a * 0.6 + b * 0.4);
  vec3 c = mix(uFog * 1.4, uLit, (0.35 + 0.65 * w) * smoothstep(0.15, 0.75, up)); // 真上は明るく、ななめは水の色を映す
  gl_FragColor = vec4(mix(c, uFog, smoothstep(2.0, uFar, L)), 1.0);
}` });
    const g = new THREE.PlaneGeometry(2400, 2400); g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.userData.city = true; scene.add(this.mesh);
  }
  show(cam, lvl, fog, day, far) {
    this.mesh.visible = true; this.mesh.position.set(cam.x, lvl, cam.z); this.u.uFog.value.copy(fog); this.u.uFar.value = far;
    this.u.uLit.value.setRGB(0.25, 0.62, 0.68).multiplyScalar(0.06 + day * 0.94);
  }
}

export class Sea {
  // TS: 1 マスの大きさ（m）。near: 内側を受け持つ細かい海（遠くまで見せるとき、その外側だけを描く）
  constructor(scene, TS = 30, near = null) {
    this.TS = TS; this.inner = near;
    this.uTime = near ? near.uTime : { value: 0 };
    this.texs = [0, 1].map(() => {
      const d = new Uint8Array(TN * TN);
      const t = new THREE.DataTexture(d, TN, TN, THREE.RedFormat, THREE.UnsignedByteType);
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
      return { t, d, cx: 1e9, cz: 1e9 };
    });
    this.uCoast = { value: this.texs[0].t };
    this.uCoastO = { value: new THREE.Vector2() };
    const mat = waterMat();
    mat.depthWrite = true;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uCoast = this.uCoast;
      sh.uniforms.uCoastO = this.uCoastO;
      if (near) sh.uniforms.uInO = near.uCoastO;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWatW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWatW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      // off: 海岸線から沖への距離(m)。波打ちぎわは off 20〜30 のあたり。泡は岸へ寄せる線（模様でちぎれる）と、沖の小さな白波
      waterShader(sh, this.uTime, true, `wDep = 0.25 + max(0.0, off - 16.0) * 0.055;
  wDeep = vec3(0.006, 0.040, 0.066); wShal = vec3(0.045, 0.25, 0.25);
  float fn = texture2D(uRip, p / 5.3 + t * vec2(0.03, -0.02)).b * 0.6 + c.z * 0.2 + 0.1;
  float ln = sin(off * 0.33 + t * 0.75 + a.z * 2.2);
  wFoam = smoothstep(0.55, 1.0, ln) * smoothstep(52.0, 26.0, off) * smoothstep(0.28, 0.62, fn);
  wFoam += smoothstep(27.0, 19.0, off + a.z * 3.0) * smoothstep(0.2, 0.6, fn) * 0.8;
  wFoam += smoothstep(0.62, 0.9, wHt * gust) * smoothstep(0.42, 0.7, fn) * 0.55;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uCoast; uniform vec2 uCoastO;' + (near ? ' uniform vec2 uInO;' : ''))
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
vec2 cuv = (vWatW.xz - uCoastO) / ${(TN * TS).toFixed(1)};
if (cuv.x < 0.0 || cuv.y < 0.0 || cuv.x > 1.0 || cuv.y > 1.0) discard;${near ? `
vec2 iuv = (vWatW.xz - uInO) / ${(TN * near.TS).toFixed(1)};
if (iuv.x > 0.0 && iuv.y > 0.0 && iuv.x < 1.0 && iuv.y < 1.0) discard;` : ''}
float off = texture2D(uCoast, cuv).r * 220.0 - 20.0; // 海岸線から沖への距離(m)
if (off < -12.0) discard;`);
    };
    mat.customProgramCacheKey = () => 'sea3' + (near ? 'o' + TS : '');
    const g = new THREE.PlaneGeometry(TN * TS, TN * TS, 1, 1);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    this.mesh.userData.city = true; scene.add(this.mesh);
    this.cur = -1; this.job = null;
  }
  // 海岸線の距離テクスチャを裏で作り直す（1 フレームに budget ms まで）
  update(dt, camX, camZ, budget = 1.5) {
    const TS = this.TS, HALF = TN * TS / 2, SN = TS * 40; if (!this.inner) this.uTime.value += dt;
    const near = camX * camX + camZ * camZ > (ISLAND_R * 0.62 - HALF - 1500) ** 2 && coastDist(camX, camZ) < HALF + 600;
    if (!near) { this.mesh.visible = false; return; }
    const cx = Math.round(camX / SN) * SN, cz = Math.round(camZ / SN) * SN;
    const C = this.cur >= 0 ? this.texs[this.cur] : null;
    if (!this.job && (!C || C.cx !== cx || C.cz !== cz)) {
      const bi = this.cur === 0 ? 1 : 0;
      this.job = { b: this.texs[bi], bi, cx, cz, row: 0 };
    }
    if (this.job) {
      const J = this.job, t0 = performance.now(), x0 = J.cx - HALF, z0 = J.cz - HALF;
      while (performance.now() - t0 < budget) {
        const j = J.row, d = J.b.d;
        for (let i = 0; i < TN; i++) {
          const cd = coastDist(x0 + (i + 0.5) * TS, z0 + (j + 0.5) * TS);
          d[j * TN + i] = Math.max(0, Math.min(255, Math.round((20 - cd) / 220 * 255)));
        }
        if (++J.row >= TN) {
          J.b.cx = J.cx; J.b.cz = J.cz; J.b.t.needsUpdate = true;
          this.cur = J.bi; this.job = null;
          this.uCoast.value = J.b.t; this.uCoastO.value.set(x0, z0);
          this.mesh.position.set(J.cx, SEA_Y, J.cz);
          break;
        }
      }
    }
    this.mesh.visible = this.cur >= 0 && (!this.inner || this.inner.mesh.visible || coastDist(camX, camZ) >= this.inner.TS * TN / 2 + 600);
  }
  dispose(scene) { scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); for (const t of this.texs) t.t.dispose(); }
}
