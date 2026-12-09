// 海（半径 40km の島のまわり）。カメラについて動く大きな板で、陸の内側は描かない
import * as THREE from 'three';
import { WORLD_R, SEA_Y } from './world.js';
import { FOGU, WILD_FOG } from './materials.js';

export class Sea {
  constructor(scene) {
    this.uTime = { value: 0 };
    const mat = new THREE.MeshStandardMaterial({ color: 0x1d5a72, roughness: 0.08, metalness: 0.15, transparent: true, opacity: 0.86, depthWrite: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.uniforms.uFarCap = FOGU.uFarCap;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSeaW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSeaW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vSeaW; uniform float uTime; uniform float uFarCap;
float coastR(float a) { return ${WORLD_R.toFixed(1)} + 260.0 * sin(7.0 * a + 1.3) + 150.0 * sin(23.0 * a + 0.4) + 70.0 * sin(61.0 * a + 2.1); }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
float seaR = length(vSeaW.xz);
float seaCd = coastR(atan(vSeaW.z, vSeaW.x)) - seaR;
if (seaCd > 600.0) discard;`)
        // 波: 法線を少しゆらす
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec2 p = vSeaW.xz;
  float t = uTime;
  vec2 g = vec2(0.0);
  g += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.21 + t * 1.3) * 0.06;
  g += vec2(-0.4, 0.9) * cos(dot(p, vec2(-0.4, 0.9)) * 0.47 + t * 1.9) * 0.04;
  g += vec2(0.95, -0.3) * cos(dot(p, vec2(0.95, -0.3)) * 1.13 + t * 2.7) * 0.025;
  g += vec2(0.2, 0.98) * cos(dot(p, vec2(0.2, 0.98)) * 2.9 + t * 3.6) * 0.012;
  vec3 nW = normalize(vec3(-g.x, 1.0, -g.y));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`)
        // 遠くの海もかすむだけで見えるように
        .replace('#include <fog_fragment>', WILD_FOG.replace('WILDV', '1.0'))
        // 波打ちぎわは白く泡立つ
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  float foam = smoothstep(32.0, 15.0, -seaCd) * (0.55 + 0.45 * sin(seaCd * 0.9 - uTime * 1.6));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.95, 0.97), clamp(foam, 0.0, 1.0) * 0.7);
  diffuseColor.a = mix(diffuseColor.a, 0.5, smoothstep(55.0, 16.0, -seaCd));
}`);
    };
    mat.customProgramCacheKey = () => 'sea1';
    const g = new THREE.PlaneGeometry(12000, 12000, 1, 1);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  update(dt, camX, camZ) {
    this.uTime.value += dt;
    const near = camX * camX + camZ * camZ > (WORLD_R - 6500) ** 2;
    this.mesh.visible = near;
    if (near) this.mesh.position.set(Math.round(camX / 50) * 50, SEA_Y, Math.round(camZ / 50) * 50);
  }
}
