// スクリーンスペース反射（SSR）: 前のフレームの「色＋奥行き」を半分の大きさで取っておき、
// 水・ぬれた道・車・建物の材質が、空の映りこみ（環境マップ）の代わりにそこから映りこみを拾う。
// 材質の中で計算するので、フレネル・粗さ・半透明の水にもそのまま効く。画面に映っていない物は拾えない → 空の映りこみへなめらかに戻す
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// すべての標準マテリアルで共有する値。three は uniforms を材質ごとに複製するが、ふつうのオブジェクトは参照のまま渡る
const SHARED = { map: null, rv: new THREE.Matrix4(), proj: new THREE.Matrix4(), p: new THREE.Vector4(0, 24, 0, 0), k: new THREE.Vector4(1, 1, 1, 1) };

// 材質の種類は defines.SSR_KIND で決める（0 水 / 1 道 / 3 建物・その他）。クリアコートのある材質は車（2）
const PARS = `
#ifndef SSR_KIND
  #ifdef USE_CLEARCOAT
    #define SSR_KIND 2
  #else
    #define SSR_KIND 3
  #endif
#endif
struct SsrU { sampler2D map; mat4 rv; mat4 proj; vec4 p; vec4 k; };
uniform SsrU uSsr;
float ssrDepth(vec2 uv) { ivec2 s = textureSize(uSsr.map, 0); return texelFetch(uSsr.map, clamp(ivec2(uv * vec2(s)), ivec2(0), s - 1), 0).a; }
float ssrEdge(vec2 uv) { vec2 e = smoothstep(vec2(0.0), vec2(0.07, 0.05), uv) * smoothstep(vec2(0.0), vec2(0.07, 0.05), 1.0 - uv); return e.x * e.y; }
// 画面の位置と奥行きから、前のフレームの視点での位置
vec3 ssrPos(vec2 uv, float w) { return vec3((uv * 2.0 - 1.0 + vec2(uSsr.proj[2][0], uSsr.proj[2][1])) * w / vec2(uSsr.proj[0][0], uSsr.proj[1][1]), -w); }
// 戻り値: rgb 映りこみの色、a どれだけ使うか
vec4 ssrTrace(vec3 V, vec3 N, float rough) {
  float rk = 1.0 - smoothstep(0.25, 0.5, rough);
  if (rk <= 0.0) return vec4(0.0);
  mat3 rot = mat3(uSsr.rv);
  vec3 O = (uSsr.rv * vec4(-vViewPosition, 1.0)).xyz, R = normalize(rot * reflect(-V, N));
  float d0 = -O.z;
  vec3 O0 = O, Nv = rot * N;
  O += Nv * (0.03 + d0 * 0.003);
  float len = 600.0;
  if (R.z > 0.0) len = min(len, (-0.15 - O.z) / R.z);
  if (len <= 0.0) return vec4(0.0);
  vec4 c0 = uSsr.proj * vec4(O, 1.0), c1 = uSsr.proj * vec4(O + R * len, 1.0);
  float k0 = 1.0 / c0.w, k1 = 1.0 / c1.w;
  vec2 s0 = c0.xy * k0 * 0.5 + 0.5, ds = c1.xy * k1 * 0.5 + 0.5 - s0;
  if (s0.x < 0.0 || s0.y < 0.0 || s0.x > 1.0 || s0.y > 1.0) return vec4(0.0);
  float tm = 1.0;
  if (abs(ds.x) > 1e-6) tm = min(tm, ((ds.x > 0.0 ? 1.0 : 0.0) - s0.x) / ds.x);
  if (abs(ds.y) > 1e-6) tm = min(tm, ((ds.y > 0.0 ? 1.0 : 0.0) - s0.y) / ds.y);
  float lod = min(rough * 9.0, 4.5);
  float n = uSsr.p.y, jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
#if SSR_KIND == 3
  jit = 0.5; // 平らなガラスでは、ばらつかせると点々に見える
#endif
  float tp = 0.0, wp = c0.w, bt = -1.0, dp = -1.0;
  for (int i = 0; i < 64; i++) {
    if (float(i) >= n) break;
    float t = tm * (float(i) + 0.5 + 0.5 * jit) / n;
    float w = 1.0 / mix(k0, k1, t), df = w - ssrDepth(s0 + ds * t) - w * 0.004 - 0.02; // 奥行きの細かさの分だけ余裕を見る
#if SSR_KIND == 0
    if (float(i) < 2.0 && df < w * 0.1) df = min(df, 0.0); // 水面は自分自身を拾わない
#elif SSR_KIND == 3
    // 平らな壁は、同じ壁の面にある物を拾わない（遠くの壁が点々になる）
    if (df > 0.0) { vec2 q = s0 + ds * t; if (dot(ssrPos(q, ssrDepth(q)) - O0, Nv) < 0.15 + d0 * 0.012) df = 0.0; }
#endif
    if (df > 0.0 && df < abs(w - wp) * 1.5 + 0.35 + w * 0.02) {
      // 当たった区間を半分ずつせばめて、ぴったりの位置へ
      float lo = tp, hi = t;
      for (int j = 0; j < 5; j++) { float m = (lo + hi) * 0.5; if (1.0 / mix(k0, k1, m) > ssrDepth(s0 + ds * m)) hi = m; else lo = m; }
      vec2 uv = s0 + ds * hi;
      w = 1.0 / mix(k0, k1, hi);
      if (abs(w - ssrDepth(uv)) < 0.4 + w * 0.03) return vec4(min(textureLod(uSsr.map, uv, lod).rgb, vec3(12.0)), ssrEdge(uv) * rk);
    }
    if (bt < 0.0 && df > 0.0 && dp <= 0.0 && w > d0 + 0.5) bt = t; // 手前の物の裏へ入った所
    tp = t; wp = w; dp = df;
  }
  // 何にも当たらない: はるか先（空・遠くの街）が画面に映っていれば、その色（雲も映る）
  vec4 e = uSsr.proj * vec4(R, 0.0);
  if (e.w > 0.0) {
    vec2 uv = e.xy / e.w * 0.5 + 0.5;
    if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0 && ssrDepth(uv) > d0 + 300.0) return vec4(min(textureLod(uSsr.map, uv, lod).rgb, vec3(4.0)), ssrEdge(uv) * rk);
  }
  // 何かの裏へ入ったきり出てこない: 空がのぞいて白く抜けないよう、入った所の色で埋める
#if SSR_KIND != 3
  if (bt > 0.0) { vec2 uv = s0 + ds * bt; return vec4(min(textureLod(uSsr.map, uv, lod + 1.0).rgb, vec3(4.0)), ssrEdge(uv) * rk * 0.85); }
#endif
  return vec4(0.0);
}
`;
const APPLY = `
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
if (uSsr.p.x > 0.5 && uSsr.k[SSR_KIND] > 0.5) {
  #ifdef USE_CLEARCOAT
    vec4 ssrC = ssrTrace(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness);
    clearcoatRadiance = mix(clearcoatRadiance, ssrC.rgb, ssrC.a);
  #else
    vec4 ssrC = ssrTrace(geometryViewDir, geometryNormal, material.roughness);
    radiance = mix(radiance, ssrC.rgb, ssrC.a);
  #endif
}
#endif
`;
// 材質が作られる（コンパイルされる）前に 1 回だけ呼ぶ
export function installSSR() {
  const C = THREE.ShaderChunk;
  if (C.lights_fragment_maps.includes('ssrTrace')) return;
  C.lights_physical_pars_fragment = PARS + C.lights_physical_pars_fragment;
  C.lights_fragment_maps += APPLY;
  THREE.ShaderLib.physical.uniforms.uSsr = { value: SHARED };
}

// 奥行きを読めるようにする（SSR と cine.js で使う。使わないときは今までどおりの軽さ）
export function useDepth(composer, on) {
  for (const t of [composer.renderTarget1, composer.renderTarget2]) {
    if (!!t.depthTexture === on) continue;
    t.dispose();
    if (t.depthTexture) t.depthTexture.dispose();
    t.depthTexture = on ? new THREE.DepthTexture(t.width, t.height, THREE.UnsignedIntType) : null;
  }
}

// 描いた直後（ブルームなどの前）の画面を、色＋奥行き(m) にして半分の大きさで残す
export class SSRPass extends Pass {
  constructor(composer, camera) {
    super();
    this.needsSwap = false; this.enabled = false;
    this.composer = composer; this.camera = camera;
    this.view = new THREE.Matrix4(); this.pr = new THREE.Matrix4(); this.ready = false; this.q = 0;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tC: { value: null }, tD: { value: null }, nf: { value: new THREE.Vector2(0.1, 3400) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tC; uniform sampler2D tD; uniform vec2 nf; varying vec2 vUv;
void main(){ vec3 c = texture2D(tC, vUv).rgb; if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
  float z = texture2D(tD, vUv).r * 2.0 - 1.0;
  gl_FragColor = vec4(clamp(c, 0.0, 64.0), 2.0 * nf.x * nf.y / (nf.y + nf.x - z * (nf.y - nf.x))); }`,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.quad = new FullScreenQuad(this.mat);
    this.rt = null; this.w = this.h = 2;
  }
  // q: 0 なし / 1 ふつう / 2 細かい、kinds: [水, 道, 車, 建物]
  set(q, kinds) {
    const on = q > 0;
    if (on !== this.enabled) {
      this.enabled = on; this.ready = false;
      if (on) this.rt = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
      else if (this.rt) { this.rt.dispose(); this.rt = null; }
    }
    this.q = q;
    SHARED.p.y = q > 1 ? 64 : 32;
    SHARED.k.set(...kinds.map((v) => (v ? 1 : 0)));
  }
  setSize(w, h) { this.w = Math.max(2, Math.round(w / 2)); this.h = Math.max(2, Math.round(h / 2)); if (this.rt) this.rt.setSize(this.w, this.h); }
  // 場面を描く直前・直後。図鑑などの別の画面（別の renderer）に前のフレームの絵を渡さないよう、描き終えたら外す
  begin() {
    const on = this.enabled && this.ready;
    SHARED.p.x = on ? 1 : 0; SHARED.map = on ? this.rt.texture : null;
    if (!on) return;
    this.camera.updateMatrixWorld();
    SHARED.rv.multiplyMatrices(this.view, this.camera.matrixWorld);
    SHARED.proj.copy(this.pr);
  }
  end() { SHARED.p.x = 0; SHARED.map = null; }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.mat.uniforms, cam = this.camera;
    this.end();
    u.tC.value = readBuffer.texture; u.tD.value = readBuffer.depthTexture; u.nf.value.set(cam.near, cam.far);
    renderer.setRenderTarget(this.rt);
    this.quad.render(renderer);
    this.view.copy(cam.matrixWorldInverse); this.pr.copy(cam.projectionMatrix); this.ready = true;
  }
}
