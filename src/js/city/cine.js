// リアルな光（画質「最高」と細かい設定で使う）:
// - 影の輪郭: 物に近い影はくっきり、離れるほどぼける（太陽の大きさの分のにじみ。PCSS）
// - 物の際の暗がり（AO）: 奥行きから、壁と地面の境目・車の下・軒下などのすき間を暗くする
// - 光の筋・空気のかすみ: 影の地図をたどって、日の当たっている空気だけを光らせる
// - 仕上げの色: 日なたは暖かく、日かげは青みがかった色へ寄せる
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// 影のシェーダーに「自然なぼけ」を足す。shadowRadius が 1.5 を超えるときだけ使う（値の 1 を引いた残り = 影の地図の幅に対する太陽のにじみ）
const SOFT = `
	float cineIGN( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
	vec2 cineDisk( float i, float n, float a ) { float r = sqrt( ( i + 0.5 ) / n ), t = i * 2.39996323 + a; return vec2( cos( t ), sin( t ) ) * r; }
	// となりの 4 画素で比べた結果をなめらかにつなぐ（ギザギザを出さない）
	float cineCmp( sampler2D m, vec2 uv, vec2 size, float z ) {
		vec2 p = uv * size - 0.5, f = fract( p ), b = ( floor( p ) + 0.5 ) / size, d = 1.0 / size;
		return mix( mix( texture2DCompare( m, b, z ), texture2DCompare( m, b + vec2( d.x, 0.0 ), z ), f.x ), mix( texture2DCompare( m, b + vec2( 0.0, d.y ), z ), texture2DCompare( m, b + d, z ), f.x ), f.y );
	}
	float cineShadow( sampler2D m, vec2 size, float k, vec3 c ) {
		float a = cineIGN( gl_FragCoord.xy ) * 6.2831853, tx = 1.0 / size.x, z = 0.0, n = 0.0, sr = max( k * 0.035, tx * 2.5 );
		for ( int i = 0; i < 10; i ++ ) {
			float d = unpackRGBAToDepth( texture2D( m, c.xy + cineDisk( float( i ), 10.0, a ) * sr ) );
			if ( d < c.z ) { z += d; n += 1.0; }
		}
		if ( n < 0.5 ) return 1.0;
		float r = clamp( ( c.z - z / n ) * k, tx * 0.9, sr ), s = 0.0;
		for ( int i = 0; i < 14; i ++ ) s += cineCmp( m, c.xy + cineDisk( float( i ), 14.0, a ) * r, size, c.z );
		s /= 14.0;
		// 影の地図の端は、なめらかに日なたへ
		vec2 e = smoothstep( vec2( 0.0 ), vec2( 0.06 ), c.xy ) * smoothstep( vec2( 0.0 ), vec2( 0.06 ), 1.0 - c.xy );
		return mix( 1.0, s, e.x * e.y );
	}
`;
// 材質が作られる（コンパイルされる）前に 1 回だけ呼ぶ
export function installSoftShadow() {
  const C = THREE.ShaderChunk, k = 'shadowmap_pars_fragment';
  if (C[k].includes('cineShadow')) return true;
  const a = /float getShadow\(/, b = /if \( frustumTest \) \{/;
  if (!a.test(C[k]) || !b.test(C[k])) return false;
  C[k] = C[k].replace(a, SOFT + '\n\tfloat getShadow(').replace(b, 'if ( frustumTest && shadowRadius > 1.5 ) shadow = cineShadow( shadowMap, shadowMapSize, shadowRadius - 1.0, shadowCoord.xyz );\n\t\telse if ( frustumTest ) {');
  return true;
}

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COMMON = `
varying vec2 vUv;
uniform sampler2D tD; uniform vec2 nf; uniform vec4 pj; // pj: 投影の x, y の倍率と、ずれ（店の画面で絵をずらすとき）
float lin(float d) { return 2.0 * nf.x * nf.y / (nf.y + nf.x - (d * 2.0 - 1.0) * (nf.y - nf.x)); }
float dep(vec2 uv) { ivec2 s = textureSize(tD, 0); return lin(texelFetch(tD, clamp(ivec2(uv * vec2(s)), ivec2(0), s - 1), 0).r); }
vec3 pos(vec2 uv, float w) { return vec3((uv * 2.0 - 1.0 + pj.zw) * w / pj.xy, -w); }
// 読んだ画素の真ん中の位置を返す（半分の大きさで描くと uv が画素の境目に乗るので、奥行きと位置がずれて筋になるのを防ぐ）
vec3 at(vec2 uv) { vec2 s = vec2(textureSize(tD, 0)), p = clamp(floor(uv * s + 0.01), vec2(0.0), s - 1.0); return pos((p + 0.5) / s, lin(texelFetch(tD, ivec2(p), 0).r)); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;
// 半分の大きさ: r = 際の暗がり、g = 日の当たる空気の量、b = 奥行き
const GATHER = `
#include <packing>
${COMMON}
uniform sampler2D tS; uniform mat4 sm, cw; uniform vec4 sp; uniform vec2 px;
void main() {
  vec3 P = at(vUv);
  float w = -P.z, ao = 1.0, air = 0.0;
  float a = ign(gl_FragCoord.xy);
#if AO_N > 0
  if (w < 160.0) {
    // 面の向き: 左右・上下それぞれ、奥行きの近いほうの隣から求める（輪郭で向きがくずれない）
    vec2 dx = vec2(px.x, 0.0), dy = vec2(0.0, px.y);
    vec3 r = at(vUv + dx) - P, l = P - at(vUv - dx);
    vec3 u = at(vUv + dy) - P, d = P - at(vUv - dy);
    vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    float R = 1.7, rs = min(R * pj.y * 0.5 / w, 0.22), sum = 0.0, asp = px.x / px.y;
    float th = a * 6.2831853;
    for (int i = 0; i < AO_N; i++) {
      float q = (float(i) + 0.5) / float(AO_N), t = float(i) * 2.39996323 + th;
      vec2 uv = vUv + vec2(cos(t) * asp, sin(t)) * rs * q * sqrt(q);
      if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
      vec3 v = at(uv) - P;
      float vv = dot(v, v), nv = dot(v, N) - 0.012 - w * 0.0012;
      float f = max(0.0, 1.0 - vv / (R * R));
      sum += f * max(nv, 0.0) / sqrt(vv + 0.0025);
    }
    ao = pow(clamp(1.0 - sum * 4.2 / float(AO_N), 0.0, 1.0), 1.25);
    ao = mix(ao, 1.0, smoothstep(90.0, 160.0, w));
  }
#endif
#if RAYS > 0
  if (sp.x > 0.0) {
    float len = min(length(P), sp.y); vec3 dir = normalize(P), o = (cw * vec4(0.0, 0.0, 0.0, 1.0)).xyz, D = mat3(cw) * dir;
    vec3 c0 = (sm * vec4(o, 1.0)).xyz, c1 = mat3(sm) * D * len;
    for (int i = 0; i < 20; i++) {
      float t = (float(i) + a) / 20.0; t *= t; // 手前を細かく
      vec3 c = c0 + c1 * t;
      float lit = 1.0;
      if (all(greaterThan(c, vec3(0.0))) && all(lessThan(c, vec3(1.0)))) lit = step(c.z - 0.0004, unpackRGBAToDepth(texture2D(tS, c.xy)));
      air += lit * sqrt(t) * 0.1 * exp(-max(D.y * len * t + sp.z, 0.0) / 25.0); // 2t dt。かすみは地面の近くだけ（見上げたとき空が白くならない）
    }
    air *= len;
  }
#endif
  gl_FragColor = vec4(ao, air, w, 1.0);
}`;
const BLUR = `
varying vec2 vUv; uniform sampler2D tA; uniform vec2 dir;
void main() {
  vec4 c = texture2D(tA, vUv); vec2 s = c.rg; float n = 1.0;
  for (int i = -3; i <= 3; i++) { if (i == 0) continue;
    vec4 q = texture2D(tA, vUv + dir * float(i));
    float k = exp(-float(i * i) * 0.12) * max(0.0, 1.0 - abs(q.b - c.b) / (0.12 + c.b * 0.03));
    s += q.rg * k; n += k; }
  gl_FragColor = vec4(s / n, c.b, 1.0);
}`;
const FINAL = `
${COMMON}
uniform sampler2D tC, tA; uniform vec2 px; uniform vec3 sunV, airCol; uniform vec4 look; uniform float expo;
void main() {
  vec4 src = texture2D(tC, vUv); vec3 c = src.rgb;
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
  c = clamp(c, 0.0, 64.0);
  float sky = 0.0;
#if USE_A > 0
  float w = dep(vUv); vec2 s = vec2(0.0); float n = 0.0;
  vec2 q = vUv / px - 0.5, f = fract(q), b = (floor(q) + 0.5) * px;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i & 1), float(i >> 1)); vec4 t = texture2D(tA, b + o * px);
    float k = (mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y) + 0.01) / (0.02 + abs(t.b - w) / (w * 0.05 + 0.05)); s += t.rg * k; n += k; }
  s /= n;
  // 日が直接当たって明るい所・自分で光る物は、暗がりを弱める（暗がりは空からの光だけにかかる）
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)) * expo;
  float ao = mix(s.x, 1.0, smoothstep(0.5, 2.2, lum) * 0.65);
  c *= mix(vec3(1.0), pow(vec3(ao), vec3(1.0, 0.96, 0.9)), look.y);
  float g = 0.55, cs = dot(normalize(pos(vUv, 1.0)), sunV);
  float ph = 0.45 + min((1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cs, 1.5) * 0.4, 1.6);
  sky = smoothstep(nf.y * 0.5, nf.y * 0.8, w); // 空は、空の絵のほうがもう光の散らばりを描いている
  c += airCol * (1.0 - exp(-s.y * look.z)) * ph * (1.0 - 0.6 * sky);
#endif
  // 仕上げの色: 暗い所は青み、明るい所は暖かく。色を少し濃く
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), h = smoothstep(0.05, 1.1, l * expo);
  vec3 g3 = max(mix(vec3(l), c, 1.1), 0.0) * mix(vec3(0.99, 1.0, 1.02), vec3(1.04, 1.0, 0.94), h);
  c = mix(c, g3, look.x * (1.0 - sky));
  gl_FragColor = vec4(c, src.a);
}`;

const V3 = THREE.Vector3;
export class CinePass extends Pass {
  constructor(camera, sun) {
    super();
    this.enabled = false; this.needsSwap = true;
    this.camera = camera; this.sun = sun; this.w = this.h = 2; this.a = this.b = null;
    this.ao = 0; this.rays = false; this.look = false; this.airK = 0; this.camH = 2; // camH: カメラの地面からの高さ
    const nf = { value: new THREE.Vector2(0.1, 3400) }, pj = { value: new THREE.Vector4() }, tD = { value: null }, px = { value: new THREE.Vector2() };
    const mk = (fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.gather = mk(GATHER, { tD, nf, pj, px, tS: { value: null }, sm: { value: new THREE.Matrix4() }, cw: { value: new THREE.Matrix4() }, sp: { value: new THREE.Vector4() } }, { AO_N: 12, RAYS: 1 });
    this.blur = mk(BLUR, { tA: { value: null }, dir: { value: new THREE.Vector2() } });
    this.final = mk(FINAL, { tD, nf, pj, px, tC: { value: null }, tA: { value: null }, sunV: { value: new V3() }, airCol: { value: new THREE.Color() }, look: { value: new THREE.Vector4() }, expo: { value: 1 } }, { USE_A: 1 });
    this.quad = new FullScreenQuad(this.gather);
  }
  get needDepth() { return this.ao > 0 || this.rays; }
  // look: 仕上げの色、ao: 0 なし / 1 / 2 細かい、rays: 光の筋
  // comp: ほかの仕上げ処理も使っているか。使っていない軽い画質では、色の仕上げのためだけに 1 枚増やさない
  set({ look, ao, rays }, comp = true) {
    this.look = !!look; this.ao = ao || 0; this.rays = !!rays; this.enabled = (this.look && comp) || this.needDepth;
    const D = (m, d) => { let ch = false; for (const k in d) if (m.defines[k] !== d[k]) { m.defines[k] = d[k]; ch = true; } if (ch) m.needsUpdate = true; };
    D(this.gather, { AO_N: this.ao === 0 ? 0 : this.ao > 1 ? 20 : 11, RAYS: this.rays ? 1 : 0 });
    D(this.final, { USE_A: this.needDepth ? 1 : 0 });
    if (this.needDepth && !this.a) {
      const o = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
      this.a = new THREE.WebGLRenderTarget(this.w, this.h, o); this.b = new THREE.WebGLRenderTarget(this.w, this.h, o);
    } else if (!this.needDepth && this.a) { this.a.dispose(); this.b.dispose(); this.a = this.b = null; }
  }
  setSize(w, h) { this.w = Math.max(2, Math.ceil(w / 2)); this.h = Math.max(2, Math.ceil(h / 2)); if (this.a) { this.a.setSize(this.w, this.h); this.b.setSize(this.w, this.h); } }
  render(renderer, writeBuffer, readBuffer) {
    const cam = this.camera, F = this.final.uniforms, e = cam.projectionMatrix.elements;
    F.tC.value = readBuffer.texture; F.expo.value = renderer.toneMappingExposure;
    if (this.needDepth) {
      const g = this.gather.uniforms, sh = this.sun.shadow, on = this.rays && this.sun.castShadow && sh.map && this.airK > 0;
      g.tD.value = readBuffer.depthTexture; g.nf.value.set(cam.near, cam.far); g.pj.value.set(e[0], e[5], e[8], e[9]); g.px.value.set(1 / this.w, 1 / this.h);
      g.tS.value = on ? sh.map.texture : null; g.sm.value.copy(sh.matrix); g.cw.value.copy(cam.matrixWorld); g.sp.value.set(on ? 1 : 0, 260, this.camH, 0);
      const draw = (m, t) => { this.quad.material = m; renderer.setRenderTarget(t); this.quad.render(renderer); };
      draw(this.gather, this.a);
      const B = this.blur.uniforms;
      B.tA.value = this.a.texture; B.dir.value.set(1 / this.w, 0); draw(this.blur, this.b);
      B.tA.value = this.b.texture; B.dir.value.set(0, 1 / this.h); draw(this.blur, this.a);
      F.tA.value = this.a.texture;
      F.sunV.value.copy(this.sun.position).sub(this.sun.target.position).normalize().transformDirection(cam.matrixWorldInverse);
      F.airCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    }
    F.look.value.set(this.look && !this.wet ? 1 : 0, this.ao ? 1 : 0, this.airK, 0);
    this.quad.material = this.final;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}
