// 水の動き: 飛びこんだ水しぶき・水面に広がる輪・泳いだ跡の泡・水の中の気泡・上がったあとのしずくと、ぬれた服（human.js が p.wet を見て暗くする）
// 自分・オンラインの相手・近くの車・乗っている機体が対象。輪は 1 回の描画、しぶきは今ある粒（effects.smoke）を使う
import * as THREE from 'three';
import { waterAt } from './world.js';
import { clamp } from './noise.js';

const N = 64, _m = new THREE.Matrix4();
export class Splash {
  constructor(GM) {
    this.GM = GM; this.r = []; this.st = new WeakMap(); this.f = 0;
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); g.setAttribute('ra', this.a = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uL: { value: 1 } },
      vertexShader: 'attribute vec2 ra; varying vec2 vP, vA; void main() { vP = position.xz; vA = ra; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vP, vA; uniform float uL;
void main() { // vA.x: 進み 0〜1、vA.y: 濃さ
  float d = length(vP), an = atan(vP.y, vP.x), w = mix(0.05, 0.022, vA.x), k = d + 0.012 * sin(an * 5.0 + vA.y * 40.0) + 0.008 * sin(an * 11.0), a = exp(-pow((k - 0.94) / w, 2.0)) + 0.6 * exp(-pow((k - 0.78) / w, 2.0)) + 0.35 * exp(-pow((k - 0.63) / w, 2.0)) + 0.18 * exp(-pow((k - 0.5) / w, 2.0));
  a *= 0.65 + 0.35 * sin(an * 3.0 + vA.y * 17.0);
  gl_FragColor = vec4(vec3(0.86, 0.95, 0.97) * uL, a * vA.y * (1.0 - vA.x) * (1.0 - vA.x) * step(d, 1.0)); if (gl_FragColor.a < 0.004) discard; }` });
    this.mesh = new THREE.InstancedMesh(g, m, N); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.visible = false; this.mesh.count = 0; GM.scene.add(this.mesh);
  }
  ripple(x, y, z, size, life, a) { if (this.r.length >= N) this.r.shift(); this.r.push({ x, y, z, size, life, a, t: 0 }); }
  // p: 強さ 0〜1（人の飛びこみ 0.2〜0.6、車や機体 1）、s: 広がり(m)
  burst(x, y, z, p, s = 0.6) {
    const S = this.GM.effects.smoke, n = Math.round(26 + 60 * p), R = () => Math.random() - 0.5;
    for (let i = 0; i < n; i++) { // 王冠のように外へ開く粒
      const a = Math.random() * 6.283, o = s * (0.4 + Math.random() * 0.6), v = 0.8 + Math.random() * 1.6 * (0.5 + p), up = (1.8 + Math.random() * 4.6) * (0.45 + p * 0.95);
      S.emit(x + Math.cos(a) * o, y + 0.05, z + Math.sin(a) * o, Math.cos(a) * v, up, Math.sin(a) * v, 0.5 + p * 0.7 + Math.random() * 0.35, 0.09 + p * 0.1, 0.13 + p * 0.3 * s, 0.97, 1, 1, 1, 0.4, -9.5, 0.01);
    }
    for (let i = 0; i < 9 + p * 16; i++) S.emit(x + R() * s * 1.4, y + 0.12, z + R() * s * 1.4, R() * 1.6, 1.2 + Math.random() * 5 * p, R() * 1.6, 0.8 + p * 0.6, 0.3 * s + 0.15, (0.9 + p) * (0.5 + s * 0.6), 0.96, 1, 1, 0.6, 1.4, -4, 0.02); // 白い霧の柱
    for (let i = 0; i < 10 + p * 22; i++) { const a = Math.random() * 6.283, o = s * Math.random() * 1.5; S.emit(x + Math.cos(a) * o, y + 0.04, z + Math.sin(a) * o, Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5, 1.6 + Math.random() * 1.4, 0.12 + s * 0.15, (0.4 + p * 0.5) * (0.6 + s * 0.6), 0.92, 0.97, 0.98, 0.32, 1.2, 0, 0.08); } // 水面に残る泡
    for (let i = 0; i < 3; i++) this.ripple(x, y, z, (1.6 + p * 3.4) * (0.6 + s) * (1 + i * 0.4), 1.5 + i * 0.6 + p, 0.6 - i * 0.14);
    if (this.GM.audio.splash) this.GM.audio.splash({ x, y, z }, clamp(0.25 + p * 0.8, 0, 1));
  }
  bubbles(x, y, z, n, spread = 0.12) { const S = this.GM.effects.smoke, R = () => (Math.random() - 0.5) * 2 * spread; for (let i = 0; i < n; i++) S.emit(x + R(), y + R(), z + R(), R() * 2, 0.7 + Math.random() * 0.7, R() * 2, 0.8 + Math.random() * 0.8, 0.03, 0.05 + Math.random() * 0.07, 0.85, 1, 1, 0.6, 0.6, 0.5, 0.05); }
  // 人。ps: 見た目（Person）、x, y, z: 足もと
  body(ps, x, y, z, dt, cam) {
    let s = this.st.get(ps); if (!s) this.st.set(ps, s = { in: false, x, y, z, rt: 0, bt: 1, vy: 0, first: true });
    if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > 90 * 90) { s.first = true; ps.wet = Math.max(0, (ps.wet || 0) - dt / 45); return; }
    const w = waterAt(x, z), lvl = w ? w.level : -1e9, d = lvl - y, vx = (x - s.x) / dt, vz = (z - s.z) / dt, vy = (y - s.y) / dt, sp = Math.hypot(vx, vz), jump = s.first || sp > 60 || Math.abs(vy) > 90; // 瞬間移動
    const inW = d > 0.12, S = this.GM.effects.smoke;
    if (inW && !s.in && !jump && Math.min(vy, s.vy) < -2) this.burst(x, lvl, z, clamp(-Math.min(vy, s.vy) / 16, 0.12, 0.8));
    if (inW) {
      ps.wet = Math.max(ps.wet || 0, clamp(d / 1.3, 0, 1)); s.rt -= dt * (0.5 + Math.min(sp, 5)); s.drip = 6;
      const head = y + 1.55 < lvl - 0.25, surf = d < 2;
      if (surf && !jump && s.rt <= 0) { s.rt = 1.1; this.ripple(x, lvl, z, sp > 0.5 ? 1.5 : 1.1, sp > 0.5 ? 1.7 : 2.2, sp > 0.5 ? 0.3 : 0.2); }
      if (surf && !jump && sp > 1.4 && Math.random() < dt * (d > 1 ? 26 : 14)) { // ばた足・水をける足
        const back = d > 1 ? 0.8 : 0, ux = vx / sp, uz = vz / sp, q = Math.random() - 0.5;
        S.emit(x - ux * back + q * 0.4, lvl + 0.04, z - uz * back - q * 0.4, -ux * 0.4 + q, 0.8 + Math.random() * 1.3, -uz * 0.4 - q, 0.55, 0.06, 0.24, 0.92, 0.97, 0.98, 0.6, 0.6, -6, 0.03);
        S.emit(x - ux * (back + 0.3) + q * 0.5, lvl + 0.03, z - uz * (back + 0.3) - q * 0.5, 0, 0.02, 0, 1.6, 0.15, 0.75, 0.9, 0.96, 0.97, 0.2, 1, 0, 0.1);
      }
      if (head) { s.bt -= dt; if (s.bt <= 0) { s.bt = 1.6 + Math.random() * 1.4; const a = ps.yaw || 0, p = ps.swim > 0.5 ? 0.9 : 0.15; this.bubbles(x + Math.sin(a) * p, y + (ps.swim > 0.5 ? 1.1 : 1.6), z + Math.cos(a) * p, 7); } if (sp > 2.5 && Math.random() < dt * 9) this.bubbles(x, y + 0.9, z, 1, 0.35); }
    } else {
      if (ps.wet > 0) ps.wet = Math.max(0, ps.wet - dt / 45);
      if (s.drip > 0) { s.drip -= dt; if (Math.random() < dt * s.drip * 3) S.emit(x + (Math.random() - 0.5) * 0.4, y + 0.4 + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.4, 0, -0.4, 0, 0.35, 0.025, 0.035, 0.85, 0.93, 0.97, 0.8, 0.2, -9, 0); }
    }
    s.in = inW; s.x = x; s.y = y; s.z = z; s.vy = jump ? 0 : vy; s.first = false;
  }
  // 車・機体: 水に落ちた瞬間の大きなしぶき
  thing(o, x, y, z, vy, size, cam) {
    if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > 220 * 220) return;
    let s = this.st.get(o); const w = waterAt(x, z), inW = !!w && y < w.level;
    if (!s) this.st.set(o, s = { in: inW });
    if (inW && !s.in && vy < -2.5) { this.burst(x, w.level, z, clamp(-vy / 12, 0.45, 1), size); if (size > 3) for (let k = 0; k < 6; k++) { const a = k * 1.047; this.burst(x + Math.cos(a) * size * 0.7, w.level, z + Math.sin(a) * size * 0.7, 0.7, size * 0.4); } }
    s.in = inW;
  }
  update(dt, cars, cam) {
    if (!(dt > 0)) return;
    const GM = this.GM, P = GM.P; this.f++;
    if (!P.car && !P.mech && !P.pass) this.body(P.person, P.pos.x, P.pos.y, P.pos.z, dt, cam); else P.person.wet = Math.max(0, (P.person.wet || 0) - dt / 45);
    const net = GM.net; if (net && net.on) for (const r of net.remotes.values()) if (r.st && r.person && !r.st.car && !r.st.mech && !r.st.pass) this.body(r.person, r.pos.x, r.pos.y, r.pos.z, dt, cam);
    if (P.mech && P.mech.vel) this.thing(P.mech, P.mech.pos.x, P.mech.pos.y, P.mech.pos.z, P.mech.vel.y, 4, cam);
    for (let i = this.f & 1; i < cars.length; i += 2) { const c = cars[i], b = c.body; if (b && !c.boat) this.thing(c, b.pos.x, b.pos.y - 0.3, b.pos.z, b.v.y, 1.6, cam); }
    // 輪
    const M = this.mesh; let n = 0; const ox = Math.round(cam.x / 16) * 16, oz = Math.round(cam.z / 16) * 16; M.position.set(ox, 0, oz);
    for (let i = this.r.length - 1; i >= 0; i--) { const q = this.r[i]; q.t += dt; if (q.t >= q.life) this.r.splice(i, 1); }
    for (const q of this.r) { const t = q.t / q.life, s = q.size * (0.12 + 0.88 * (1 - (1 - t) * (1 - t))); _m.makeScale(s, 1, s); _m.setPosition(q.x - ox, q.y + 0.035, q.z - oz); M.setMatrixAt(n, _m); this.a.setXY(n, t, q.a); n++; }
    M.count = n; M.visible = n > 0; if (n) { M.instanceMatrix.needsUpdate = true; this.a.needsUpdate = true; M.material.uniforms.uL.value = 0.1 + 0.9 * GM.day; }
  }
}
