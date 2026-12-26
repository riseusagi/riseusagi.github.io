// ラフレシアの最期: てっぺんの操縦席が白熱して噴き上がり、白い光の輪がふくらみ、触手が四方八方へのたうつ。
// しばらく空中でこらえたあと、大きな閃光とともに落ちていく（自分の機体にも、オンラインの影にも使う）
import * as THREE from 'three';
import { heightAt } from './world.js';

const V = THREE.Vector3;
export const HOLD = 3.8; // 空中でこらえる秒数
const _p = new V(), _h = new V(), _u = new V(), _w = new V(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new V();
const R = (n) => (Math.random() - 0.5) * 2 * n;

// ふちだけ光る玉（光の輪）
const haloMat = () => new THREE.ShaderMaterial({
  uniforms: { a: { value: 0 } }, transparent: true, depthWrite: false,
  vertexShader: 'varying vec3 n; varying vec3 v; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalize(normalMatrix * normal); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
  fragmentShader: 'varying vec3 n; varying vec3 v; uniform float a; void main(){ float c = clamp(abs(dot(normalize(n), normalize(v))), 0.0, 1.0); float r = 1.0 - c; float k = pow(r, 2.6) * 1.15 * smoothstep(0.0, 0.16, c) + pow(r, 1.2) * 0.12; gl_FragColor = vec4(vec3(1.7, 1.6, 1.38), clamp(k * a, 0.0, 1.0)); }',
});

export class RafDoom {
  constructor(GM, M, T) {
    this.GM = GM; this.M = M; this.T = T; this.t = 0; this.acc = 0; this.big = false;
    M.dome.visible = false; // 操縦席は吹き飛んだ
    for (const k of ['flat', 'petal', 'trunk']) M.mats[k].emissive.setHex(0xff5030); // 爆発の光に照らされる
    this.geo = new THREE.SphereGeometry(1, 48, 32);
    this.halo = [0, 1].map(() => { const m = new THREE.Mesh(this.geo, haloMat()); m.visible = false; m.renderOrder = 4; GM.scene.add(m); return m; });
    // 飛び散る装甲のかけら
    const g = new THREE.TetrahedronGeometry(1); g.scale(1, 0.3, 0.7);
    this.bits = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.3 }), 36);
    this.bits.frustumCulled = false; this.B = [];
    const c = new THREE.Color(); this.head(_h);
    for (let i = 0; i < 36; i++) {
      const a = Math.random() * 6.283, e = 0.1 + Math.random() * 1.3, sp = 14 + Math.random() * 26;
      this.B.push({ p: _h.clone().add(_u.set(R(2), R(1), R(2))), v: new V(Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp), r: new V(R(9), R(9), R(9)), s: 0.35 + Math.random() * 0.9 });
      this.bits.setColorAt(i, c.setHex(i % 4 ? 0xa80f38 : 0x4a2c78));
    }
    GM.scene.add(this.bits);
    // 触手ごとの、のたうつ向き（まわり全体へまんべんなく）
    this.F = T.L.map((_, i) => { const y = 0.75 - 1.6 * (i + 0.5) / T.L.length, a = i * 2.39996, q = Math.sqrt(Math.max(0, 1 - y * y)); return { u: new V(Math.cos(a) * q, y, Math.sin(a) * q), l: 24 + ((i * 7) % 11) * 2, ax: new V(R(1), R(1), R(1)).normalize() }; });
    GM.audio.explosion(_h); this.flash(_h, 1);
  }
  head(out) { this.M.root.updateMatrixWorld(true); return this.M.root.localToWorld(out.set(0, this.M.seatY, 0)); }
  // 一瞬の閃光と火花
  flash(p, k) {
    const G = this.GM.effects.glow;
    for (let i = 0; i < 26 * k; i++) G.emit(p.x + R(3 * k), p.y + R(3 * k), p.z + R(3 * k), R(9), R(9), R(9), 0.35 + Math.random() * 0.35, 9 * k, 3, 6, 4.8, 3.2, 1, 1.5, 0);
    for (let i = 0; i < 120 * k; i++) { _u.set(R(1), R(1), R(1)).normalize().multiplyScalar(14 + Math.random() * 34); G.emit(p.x, p.y, p.z, _u.x, _u.y, _u.z, 0.8 + Math.random() * 1.2, 0.5, 0.12, 7, 3.4, 0.9, 1, 0.7, -8); }
    this.GM.camShake(Math.max(0, 1.2 - p.distanceTo(this.GM.camera.position) / 220));
  }
  // tips: 触手の先も動かす（影の機体は持ち主から届く位置を使う）
  flail(dt, tips) {
    const k = 1 - Math.exp(-6 * dt), t = this.t;
    this.T.L.forEach((T, i) => {
      const f = this.F[i], w = t * 2.1 + i * 1.9;
      if (tips) {
        _p.subVectors(T.root, this.M.root.position).setY(0).normalize().multiplyScalar(0.45).add(f.u).normalize();
        _w.copy(T.root).addScaledVector(_p, f.l * Math.min(1, 0.45 + t * 1.4)); _w.x += Math.sin(w) * 7; _w.y += Math.sin(w * 0.8 + 1) * 7; _w.z += Math.cos(w * 1.1) * 7;
        T.st = 0; T.shell = null; T.tip.lerp(_w, k); T.vel.set(0, 0, 0);
        const g = heightAt(T.tip.x, T.tip.z) + 0.6; if (T.tip.y < g) T.tip.y = g;
      }
      // 先は横へ丸まる
      _u.subVectors(T.tip, T.root).normalize(); _w.crossVectors(_u, f.ax).applyAxisAngle(_u, Math.sin(w * 0.6) * 1.8).addScaledVector(_u, -0.25).normalize();
      T.dir.lerp(_w, k); if (T.dir.lengthSq() < 0.01) T.dir.copy(_w); T.dir.normalize();
    });
  }
  update(dt) {
    this.t += dt; const t = this.t, h = this.head(_h), fx = this.GM.effects, G = fx.glow, far = h.distanceTo(this.GM.camera.position) > 1200;
    if (!this.big && t > HOLD) { // 最後の大きな閃光。ここから落ちる
      this.big = true; this.flash(h, 2); this.GM.audio.explosion(h);
      for (let i = 0; i < 3; i++) fx.explode(_p.set(h.x + R(9), h.y - 4 - i * 6, h.z + R(9)), _w.set(0, 0, 0));
    }
    for (const k of ['flat', 'petal', 'trunk']) this.M.mats[k].emissiveIntensity = (t < HOLD ? 0.16 : 0.1) * (0.75 + 0.25 * Math.sin(t * 31) * Math.sin(t * 17));
    const ring = (m, s, r0, r1, life) => {
      const q = s / life; m.visible = q >= 0 && q < 1; if (!m.visible) return;
      m.position.copy(h); m.position.y += 4; m.scale.setScalar(r0 + (r1 - r0) * (1 - Math.exp(-3.2 * s))); m.material.uniforms.a.value = Math.min(1, s * 8) * (1 - q * q * q);
    };
    ring(this.halo[0], t, 3, 17, HOLD + 0.3); ring(this.halo[1], t - HOLD, 8, 46, 1.6);
    // 噴き上がる炎: 根もとは白熱、上へ行くほど黄色から赤へ
    if (!far) {
      const pw = t < HOLD ? 1 : Math.max(0.25, 1 - (t - HOLD) * 0.4);
      this.acc = Math.min(24, this.acc + dt * 240 * pw);
      while (this.acc >= 1) {
        this.acc--;
        const a = Math.random() * 6.283, r = Math.random() * 6, x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r, k = Math.random();
        if (k < 0.3) G.emit(x, h.y + R(1.5), z, R(3), 3 + Math.random() * 6, R(3), 0.35 + Math.random() * 0.3, 11, 5, 6, 5, 3.6, 0.8, 1, 0);
        else if (k < 0.72) G.emit(x, h.y + 1, z, Math.cos(a) * r * 2.4 + R(3), 18 + Math.random() * 26, Math.sin(a) * r * 2.4 + R(3), 0.45 + Math.random() * 0.55, 8, 1.6, 6, 2.2 + Math.random() * 1.6, 0.35, 0.8, 0.8, 0);
        else if (k < 0.86) fx.smoke.emit(x, h.y + 1, z, Math.cos(a) * r * 1.8 + R(3), 16 + Math.random() * 22, Math.sin(a) * r * 1.8 + R(3), 0.5 + Math.random() * 0.5, 7, 3, 3.2, 0.9 + Math.random() * 0.9, 0.1, 0.9, 0.8, 0); // 明るい空の前でも炎の色が見えるように、重ねて隠す粒も混ぜる
        else G.emit(x, h.y, z, Math.cos(a) * 16 + R(8), 6 + Math.random() * 24, Math.sin(a) * 16 + R(8), 1 + Math.random(), 0.8, 0.2, 7, 3, 0.7, 1, 0.5, -10);
      }
    }
    this.bits.visible = !far && t < 6;
    if (this.bits.visible) {
      this.B.forEach((b, i) => {
        b.v.y -= 12 * dt; b.p.addScaledVector(b.v, dt); const g = heightAt(b.p.x, b.p.z) + 0.2; if (b.p.y < g) { b.p.y = g; b.v.set(0, 0, 0); b.r.multiplyScalar(0); }
        this.bits.setMatrixAt(i, _m.compose(b.p, _q.setFromEuler(_e.set(b.r.x * t, b.r.y * t, b.r.z * t)), _s.setScalar(b.s * Math.min(1, (6 - t) * 2))));
      });
      this.bits.instanceMatrix.needsUpdate = true;
    }
  }
  dispose() {
    for (const m of this.halo) { this.GM.scene.remove(m); m.material.dispose(); } this.geo.dispose();
    this.GM.scene.remove(this.bits); this.bits.geometry.dispose(); this.bits.material.dispose(); this.bits.dispose();
  }
}
