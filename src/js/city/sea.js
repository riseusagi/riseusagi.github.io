// 水の描画: 海（島のまわり。カメラについて動く板）と、湖・川・池（チャンクごとのメッシュ）
// 海は「海岸線までの距離」を小さなテクスチャに焼いておき、陸の上は描かず、浅いところを明るく・波打ちぎわを泡立てる
import * as THREE from 'three';
import { SEA_Y, coastDist, ISLAND_R } from './world.js';
import { FOGU, WILD_FOG } from './materials.js';

const TN = 240, TS = 30, HALF = TN * TS / 2; // 7.2km 四方を 30m のマスで

// 波で法線をゆらす（海と湖で共通）
const WAVES = (amp) => `{
  vec2 p = vWatW.xz;
  float t = uTime;
  vec2 g = vec2(0.0);
  g += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.21 + t * 1.3) * ${(0.06 * amp).toFixed(3)};
  g += vec2(-0.4, 0.9) * cos(dot(p, vec2(-0.4, 0.9)) * 0.47 + t * 1.9) * ${(0.04 * amp).toFixed(3)};
  g += vec2(0.95, -0.3) * cos(dot(p, vec2(0.95, -0.3)) * 1.13 + t * 2.7) * ${(0.025 * amp).toFixed(3)};
  g += vec2(0.2, 0.98) * cos(dot(p, vec2(0.2, 0.98)) * 2.9 + t * 3.6) * ${(0.014 * amp).toFixed(3)};
  g += vec2(-0.7, -0.7) * cos(dot(p, vec2(-0.7, -0.7)) * 6.1 + t * 4.4) * ${(0.008 * amp).toFixed(3)};
  vec3 nW = normalize(vec3(-g.x, 1.0, -g.y));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`;

// 湖・川・池: 頂点ごとの深さ wd（浅いほど透明）と流れ wf（川は下流へ模様が流れる）
export function makeWaterMaterial(uTime) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x235a5e, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.88, depthWrite: false });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.uniforms.uFarCap = FOGU.uFarCap;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wd;\nvarying float vWd;\nvarying vec3 vWatW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWd = wd;\nvWatW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWd; varying vec3 vWatW; uniform float uTime; uniform float uFarCap;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + WAVES(0.55))
      .replace('#include <fog_fragment>', WILD_FOG.replace('WILDV', '1.0'))
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float sh = smoothstep(0.0, 1.6, vWd);
  diffuseColor.rgb = mix(vec3(0.24, 0.4, 0.36), diffuseColor.rgb, sh);
  diffuseColor.a = mix(0.4, 0.9, sh);
}`);
  };
  mat.customProgramCacheKey = () => 'water1';
  return mat;
}

export class Sea {
  constructor(scene) {
    this.uTime = { value: 0 };
    this.texs = [0, 1].map(() => {
      const d = new Uint8Array(TN * TN);
      const t = new THREE.DataTexture(d, TN, TN, THREE.RedFormat, THREE.UnsignedByteType);
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
      return { t, d, cx: 1e9, cz: 1e9 };
    });
    this.uCoast = { value: this.texs[0].t };
    this.uCoastO = { value: new THREE.Vector2() };
    const mat = new THREE.MeshStandardMaterial({ color: 0x1b5670, roughness: 0.07, metalness: 0.15, transparent: true, opacity: 0.9, depthWrite: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.uniforms.uFarCap = FOGU.uFarCap;
      sh.uniforms.uCoast = this.uCoast;
      sh.uniforms.uCoastO = this.uCoastO;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWatW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWatW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWatW; uniform float uTime; uniform float uFarCap; uniform sampler2D uCoast; uniform vec2 uCoastO;`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
vec2 cuv = (vWatW.xz - uCoastO) / ${(TN * TS).toFixed(1)};
if (cuv.x < 0.0 || cuv.y < 0.0 || cuv.x > 1.0 || cuv.y > 1.0) discard;
float off = texture2D(uCoast, cuv).r * 220.0 - 20.0; // 海岸線から沖への距離(m)
if (off < -12.0) discard;`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + WAVES(1.0))
        .replace('#include <fog_fragment>', WILD_FOG.replace('WILDV', '1.0'))
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  float shallow = smoothstep(140.0, 15.0, off);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.55, 0.58), shallow * 0.75);
  float foam = smoothstep(46.0, 22.0, off) * (0.55 + 0.45 * sin(off * 0.55 - uTime * 1.7));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.95, 0.97), clamp(foam, 0.0, 1.0) * 0.75);
  diffuseColor.a = mix(diffuseColor.a, 0.42, smoothstep(60.0, 18.0, off));
}`);
    };
    mat.customProgramCacheKey = () => 'sea2';
    const g = new THREE.PlaneGeometry(TN * TS, TN * TS, 1, 1);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.cur = -1; this.job = null;
  }
  // 海岸線の距離テクスチャを裏で作り直す（1 フレームに budget ms まで）
  update(dt, camX, camZ, budget = 1.5) {
    this.uTime.value += dt;
    const near = camX * camX + camZ * camZ > (ISLAND_R * 0.62 - HALF - 1500) ** 2 && coastDist(camX, camZ) < HALF + 600;
    if (!near) { this.mesh.visible = false; return; }
    const cx = Math.round(camX / 1200) * 1200, cz = Math.round(camZ / 1200) * 1200;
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
    this.mesh.visible = this.cur >= 0;
  }
}
