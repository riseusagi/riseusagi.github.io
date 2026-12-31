// 共有マテリアル（建物アトラス用シェーダー拡張を含む）
import * as THREE from 'three';
import { signTexture } from './signs.js';
import { makeRoadAtlas, makeSidewalkTex, makeGroundTex, makeBuildingAtlas, makeGlowTex, makeSmokeTex, makePlateTex } from './textures.js';

// 山（未開拓地）は遠くでもかすむだけで消えないようにする霧。
// perVertex: 頂点属性 wild（0〜1）で強さを変える。false ならいつも山用の霧
export const FOGU = { uFarCap: { value: 0.6 } };
export const WILD_FOG = `#ifdef USE_FOG
  float fogF = smoothstep(fogNear, fogFar, vFogDepth);
  float capF = min(1.0, uFarCap + (1.0 - uFarCap) * 0.6 * smoothstep(fogFar, fogFar * 7.0, vFogDepth));
  fogF = min(fogF, mix(1.0, capF, WILDV));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogF);
#endif`;
// モビルスーツ類（ジム・ドム）は霧を薄くして 3km 先まで見せる。uMsK = 3000 / ふつうの霧の距離（main.js が毎回入れる）
export const MSFOG = { uMsK: { value: 1 } };
export function msFog(root) {
  const done = new Set();
  root.traverse((o) => {
    const m = o.material;
    if (!m || done.has(m) || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return;
    done.add(m);
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uMsK = MSFOG.uMsK;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uMsK;')
        .replace('#include <fog_fragment>', `#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear * uMsK, fogFar * uMsK, vFogDepth));
#endif`);
    };
    const k = m.customProgramCacheKey();
    m.customProgramCacheKey = () => k + 'msfog';
    m.needsUpdate = true;
  });
}
// 地面の雪: 頂点の色が白いところは、草の模様と凹凸を消して白くする
function snowy(sh) {
  sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `float snK = smoothstep(0.52, 0.86, vColor.b); float snT = diffuseColor.g;
#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.65, 0.74) * (0.8 + 0.36 * snT) * (0.36 + 0.7 * vColor.b), snK);`)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, snK * 0.45));');
}
export function wildFog(m, perVertex, extra) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFarCap = FOGU.uFarCap;
    if (perVertex) sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wild;\nvarying float vWild;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWild = wild;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFarCap;' + (perVertex ? '\nvarying float vWild;' : ''))
      .replace('#include <fog_fragment>', WILD_FOG.replace('WILDV', perVertex ? 'vWild' : '1.0'));
    if (extra) extra(sh);
  };
  m.customProgramCacheKey = () => 'wildfog' + (perVertex ? 1 : 0) + (extra ? extra.name : '');
  return m;
}

// 木の葉（光の色合い「リアル」のときだけ）: 葉の集まりの濃淡と凹凸、ぎざぎざの輪郭、日の透け。近い所だけで、遠くは今までどおり
export const LEAF = { uLeaf: { value: 0 } };
function leafy(sh) {
  sh.uniforms.uLeaf = LEAF.uLeaf;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLeafP;')
    .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 lp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  lp = instanceMatrix * lp;
#endif
  vLeafP = (modelMatrix * lp).xyz; }`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uLeaf; varying vec3 vLeafP; float gLeaf;
float lh(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float ln(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(lh(i), lh(i + vec3(1, 0, 0)), f.x), mix(lh(i + vec3(0, 1, 0)), lh(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(lh(i + vec3(0, 0, 1)), lh(i + vec3(1, 0, 1)), f.x), mix(lh(i + vec3(0, 1, 1)), lh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
gLeaf = uLeaf * (1.0 - smoothstep(45.0, 90.0, length(vViewPosition))) * smoothstep(0.0, 0.04, diffuseColor.g - diffuseColor.r); // 緑の所だけ（幹はそのまま）
if (gLeaf > 0.01) {
  vec3 q = mod(vLeafP, 512.0);
  float a = ln(q * 9.0) * 0.45 + ln(q * 21.0) * 0.55, b = ln(q * 15.0 + 41.0), c = ln(q * 15.0 + 83.0), big = ln(q * 2.6);
  float rim = abs(dot(normal, normalize(vViewPosition)));
  if (rim < 0.42 * gLeaf * ln(q * 7.0 + 17.0) + 0.1 * gLeaf * a) discard;
  normal = normalize(normal + (vec3(a, b, c) - 0.5) * 1.7 * gLeaf);
  float s = 0.45 + 0.75 * a + 0.5 * (big - 0.5);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(s) * mix(vec3(0.92, 1.0, 0.8), vec3(1.25, 1.1, 0.7), b * b), gLeaf);
}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  if (gLeaf > 0.01) reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(0.9, 1.0, 0.45) * pow(max(dot(-geometryViewDir, directionalLights[0].direction), 0.0), 3.0) * 0.12 * gLeaf;
#endif`);
}

export function makeBuildingMaterial(atlas, night) {
  const m = new THREE.MeshStandardMaterial({
    map: atlas.albedo, roughnessMap: atlas.props, metalnessMap: atlas.props,
    vertexColors: true, roughness: 1, metalness: 1, emissive: 0xffffff, emissiveIntensity: 1,
    normalMap: atlas.normal || null,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night.uNight;
    sh.uniforms.uLitFrac = night.uLitFrac; sh.uniforms.uFarDim = night.uFarDim; // uFarDim は地図の撮影だけ 0 にする
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 atile;\nflat varying vec4 vTile;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTile = atile;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
flat varying vec4 vTile; uniform float uNight; uniform float uLitFrac; uniform float uFarDim;
vec4 gProps; float gWr; float gAA; vec2 gWin; vec2 gAuv; vec2 gGx; vec2 gGy;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`)
      .replace('#include <map_fragment>', `
{
  vec2 tuv = vMapUv;
  vec2 cell = fract(tuv);
  float ti = floor(vTile.x + 0.5);
  vec2 tileOrg = vec2(mod(ti, 4.0), floor(ti / 4.0));
  vec2 auv = (tileOrg + 0.006 + cell * 0.988) * 0.25;
  vec2 gx = dFdx(tuv) * 0.247, gy = dFdy(tuv) * 0.247;
  vec4 sampledDiffuseColor = textureGrad(map, auv, gx, gy);
  gAuv = auv; gGx = gx; gGy = gy;
  gProps = textureGrad(roughnessMap, auv, gx, gy);
  vec2 wq = tuv * vec2(4.0, vTile.w);
  vec2 fw = fwidth(wq);
  gAA = smoothstep(0.3, 0.85, max(fw.x, fw.y));   // 窓が画素より細かいときは平均へ
  gWin = floor(wq);
  gWr = hash12(gWin + vTile.y * 31.7);
  sampledDiffuseColor.rgb *= 1.0 - gProps.r * 0.35 * mix(gWr, 0.5, gAA);
  diffuseColor *= sampledDiffuseColor;
  diffuseColor.rgb *= 1.0 - uFarDim * smoothstep(0.5, 1.0, uNight) * smoothstep(90.0, 450.0, length(vViewPosition)); // 夜は足もとだけ明るくし、遠くのビルの壁は暗いまま（窓明かりの夜景を保つ）
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * max(gProps.g, 0.04);')
      // 凹凸はアトラスの中の位置で読む（ふつうの uv はタイルの外へはみ出す）。ガラスの面は平ら（枠の凹凸をにじませない）で、1 枚ずつほんの少しだけ傾ける。遠くは凹凸を消し、残ったゆらぎは粗さにまわす（反射がちらつかない）
      .replace('#include <normal_fragment_maps>', `#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = textureGrad(normalMap, gAuv, gGx, gGy).xyz * 2.0 - 1.0;
  float glass = smoothstep(0.25, 0.75, gProps.r) * (1.0 - smoothstep(0.1, 0.25, gProps.g));
  float px = max(length(gGx), length(gGy)) * 1024.0; // 1 画素に入る法線の画素数
  mapN.xy *= (1.0 - glass) * (1.0 - smoothstep(0.8, 3.0, px));
  mapN.xy += (vec2(hash12(gWin * 3.1 + vTile.y), hash12(gWin * 5.7 - vTile.y)) - 0.5) * 0.012 * glass * (1.0 - gAA);
  mapN.xy *= normalScale;
  normal = normalize(tbn * mapN);
  vec3 dnx = dFdx(normal), dny = dFdy(normal);
  roughnessFactor = sqrt(clamp(roughnessFactor * roughnessFactor + min(dot(dnx, dnx) + dot(dny, dny), 0.2), 0.0, 1.0));
#endif`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * gProps.b;')
      .replace('#include <emissivemap_fragment>', `{
  float frac = clamp(uLitFrac * (0.6 + 0.8 * fract(vTile.y * 7.13)), 0.0, 1.0);
  float lit = mix(step(gWr, frac), frac, gAA);
  float hue = mix(hash12(gWin * 1.7 + vTile.y), 0.5, gAA);
  vec3 wc = mix(vec3(1.0, 0.72, 0.42), vec3(0.82, 0.9, 1.0), mix(step(0.62, hue), 0.38, gAA));
  totalEmissiveRadiance = wc * gProps.r * lit * uNight * (0.35 + 0.5 * hue);
}`);
  };
  m.customProgramCacheKey = () => 'bldg-atlas-v6' + (m.normalMap ? 'n' : '');
  return m;
}

// 看板・ネオン（頂点カラーがそのまま光る。夜に強く）
function makeNeon(night) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 });
  const sg = { value: signTexture() };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night.uNight; sh.uniforms.uSign = sg;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSg;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSg = uv;');
    // uv.x の帯で塗り分ける（signs.js）: 100 = 光る絵柄 / 120 = 光らない絵柄 / 200 = 塗装・金属 / 300 = 部屋の中から見た窓（昼は空の明るさ、夜は暗い） / それ以外 = 頂点カラーで光る
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight; uniform sampler2D uSign; varying vec2 vSg; vec3 gEm;')
      .replace('#include <color_fragment>', `{
  vec3 a = texture2D(uSign, vec2(vSg.x - (vSg.x > 110.0 ? 120.0 : 100.0), vSg.y)).rgb;
  if (vSg.x > 250.0) { gEm = vColor.rgb * mix(0.62, 0.8, vSg.y) * mix(0.55, 0.035, uNight); diffuseColor.rgb *= vColor * 0.12; } // 部屋の中から見た窓
  else if (vSg.x > 150.0) { gEm = vec3(0.0); diffuseColor.rgb *= vColor; }
  else if (vSg.x > 50.0) { diffuseColor.rgb *= a * vColor; gEm = vSg.x > 110.0 ? a * 0.02 : a * (0.05 + uNight * 0.95); }
  else { diffuseColor.rgb *= vColor; gEm = vColor.rgb * (0.16 + uNight * 1.5); }
}`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = gEm;');
  };
  m.customProgramCacheKey = () => 'neon3';
  return m;
}
export { makeNeon };

// 道路: ぬれると全体が暗くなめらかに、くぼみ（ラフネスマップの r）には水たまり＝鏡のように平らに映る
function roadWet(m, wetU) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWet = wetU;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWet; float gPud; float gRgh;')
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec4 rt = texture2D(roughnessMap, vRoughnessMapUv);
  float th = 0.8 - 0.22 * uWet;
  float pf = smoothstep(th, th + 0.06, rt.r);
  gPud = pf * uWet;
  gRgh = mix(rt.g, mix(0.45, 0.03, pf), uWet);
  diffuseColor.rgb *= mix(1.0, 0.62, uWet) * (1.0 - 0.4 * gPud);
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRgh;')
      .replace('#include <normal_fragment_maps>', `#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
  mapN.xy *= normalScale * (1.0 - gPud);
  normal = normalize(tbn * mapN);
#endif`);
  };
  m.defines.SSR_KIND = 1; // ssr.js: 道（ぬれているときだけ映る）
  m.customProgramCacheKey = () => 'roadwet1' + (m.normalMap ? 'n' : '');
  return m;
}

export function createMaterials() {
  const night = { uNight: { value: 0 }, uLitFrac: { value: 0.35 }, uFarDim: { value: 0.68 } };
  const wetU = { value: 0 };
  const roadTex = makeRoadAtlas();
  const walkTex = makeSidewalkTex();
  const groundTex = makeGroundTex();
  const atlas = makeBuildingAtlas();
  const glow = makeGlowTex();
  const smoke = makeSmokeTex();
  const plate = makePlateTex();
  const M = {
    night, wet: wetU, glowTex: glow, smokeTex: smoke, plateTex: plate,
    road: roadWet(new THREE.MeshStandardMaterial({ map: roadTex, normalMap: roadTex.userData.normal, roughnessMap: roadTex.userData.rough, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), wetU),
    roadMark: roadWet(new THREE.MeshStandardMaterial({ map: roadTex, normalMap: roadTex.userData.normal, roughnessMap: roadTex.userData.rough, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), wetU),
    walk: new THREE.MeshStandardMaterial({ map: walkTex, normalMap: walkTex.userData.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.92, metalness: 0, vertexColors: true }),
    ground: wildFog(new THREE.MeshStandardMaterial({ map: groundTex, normalMap: groundTex.userData.normal, roughness: 0.97, metalness: 0, vertexColors: true }), true, snowy),
    building: makeBuildingMaterial(atlas, night),
    neon: makeNeon(night),
    prop: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.35 }),
    foliage: Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }), { onBeforeCompile: leafy, customProgramCacheKey: () => 'leafy1' }),
    foliageWild: wildFog(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }), false, leafy),
    groundTex,
    bulb: new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.3 }),
    lens: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    pool: new THREE.MeshBasicMaterial({ map: glow, color: 0xffb070, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -6 }),
    water: new THREE.MeshStandardMaterial({ color: 0x2a4a5a, roughness: 0.08, metalness: 0.6 }),
  };
  // 歩道の上の光だまり: 中心は街灯から車道側へ 2.9m、縁石は街灯の 0.75m 車道側（ローカル z = -2.15）。それより車道側は描かない
  M.poolWalk = M.pool.clone();
  M.poolWalk.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLz;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLz = position.z;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLz;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vLz > -2.1) discard;');
  };
  M.poolWalk.customProgramCacheKey = () => 'poolwalk1';
  return M;
}
