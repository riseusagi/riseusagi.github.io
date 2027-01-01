// モビルスーツのスラスターの炎。全機ぶんを 1 回の描画でまとめて描く（1 本 = 進む向きにそった帯 1 枚 ＋ 後ろから見たときの円 3 枚）
import * as THREE from 'three';

const MAX = 640, V = `
attribute vec4 iA, iB, iC; attribute vec2 iD; varying vec2 vU; varying vec4 vC; varying vec2 vD; varying float vF;
void main() {
  vec3 o = iA.xyz, d = iB.xyz, e = cameraPosition - o; float L = iA.w, W = iB.w, k = iD.x; vC = iC; vD = iD; vec3 p; vec3 w = normalize(e); float s = length(cross(d, w));
  if (k < 0.0) { float y = position.y + 0.5; vU = vec2(position.x * 2.0, y); vec3 c = cross(d, w); c /= max(length(c), 1e-4); p = o + d * L * (y * 1.06 - 0.06) + c * position.x * 2.0 * W; vF = smoothstep(0.05, 0.5, s); }
  else { vU = position.xy * 2.0; vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); p = o + d * L * k + (r * position.x + u * position.y) * 2.0 * W * (1.5 - k) ; vF = k > 0.01 ? 1.0 - smoothstep(0.35, 0.85, s) : 1.0; }
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`, F = `
uniform float uT; varying vec2 vU; varying vec4 vC; varying vec2 vD; varying float vF;
void main() {
  float P = vD.y, S = vC.a, fl = 0.88 + 0.12 * sin(uT * 71.0 + S * 9.0); vec3 c = vec3(0.0), T = vC.rgb;
  if (vD.x < 0.0) {
    float x = vU.x, y = clamp(vU.y, 0.0, 1.0), a = smoothstep(0.0, 0.06, y);
    // 青白いロングジェット: 細く長く、ひし形の光が並ぶ
      float w = mix(0.5, 0.1, pow(y, 0.7)), g = exp(-x * x / (w * w) * 2.2), q = exp(-x * x / (w * w) * 14.0), m = pow(0.5 + 0.5 * cos(y * 34.0 - 0.6), 6.0) * (1.0 - y);
      c = T * g * 1.5 * pow(1.0 - y, 1.1) + vec3(1.0) * q * (1.6 * pow(1.0 - y, 1.8) + 3.0 * m * exp(-x * x / (w * w) * 5.0));
    c *= a;
  } else {
    float r = length(vU), g = max(0.0, 1.0 - r), b = g * g;
    c = T * b * 0.9 + vec3(2.2) * pow(g, 5.0);
    c *= 0.75;
  }
  gl_FragColor = vec4(c * P * fl * vF, 1.0);
}`;
const LEN = 13, WID = 1.5; // 長さと太さ（高さ 18 m の機体で、噴射 1 のとき）
export class Flames {
  constructor(scene) {
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.attributes.position); this.n = 0;
    this.at = [['iA', 4], ['iB', 4], ['iC', 4], ['iD', 2]].map(([k, s]) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * s), s).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; }); g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 } }, vertexShader: V, fragmentShader: F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false; scene.add(this.mesh);
  }
  // o 噴き出し口、d 向き（長さ 1）、pw 噴射の強さ、z 機体の大きさの倍率、q 色
  add(o, d, pw, z, q, seed) {
    const l = LEN * z * (0.35 + 0.65 * pw) * (0.93 + Math.random() * 0.14), w = WID * z * (0.7 + 0.3 * pw), p = Math.min(1.15, 0.35 + pw * 0.6), [A, B, C, D] = this.at;
    for (const k of [-1, 0, 0.16, 0.36]) { const i = this.n; if (i >= MAX) return; this.n++; A.setXYZW(i, o.x, o.y, o.z, l); B.setXYZW(i, d.x, d.y, d.z, w); C.setXYZW(i, q[0] / 2.4, q[1] / 2.4, q[2] / 2.4, seed); D.setXY(i, k, k > 0 ? p * 0.6 : p); }
  }
  update(t) { // 1 コマぶんを送って、次のコマのために空にする
    const g = this.mesh.geometry; this.mat.uniforms.uT.value = t % 1000; g.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n) for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; } this.n = 0;
  }
}
// 炎にまじる光の粒
export function flameBits(E, o, d, v, z, pw) {
  const r = () => Math.random() - 0.5;
  if (Math.random() < 0.35 * pw) E.glow.emit(o.x + d.x * 2, o.y + d.y * 2, o.z + d.z * 2, d.x * 40 + r() * 8 + v.x * 0.5, d.y * 40 + r() * 8 + v.y * 0.5, d.z * 40 + r() * 8 + v.z * 0.5, 0.2, 0.8 * z, 0.2, 2.4, 3.6, 6, 1, 1, 0);
}
