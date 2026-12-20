// マシンバトル: 見た目（場面・ステージ・マシン・破片・弾や爆発の効果）
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildPart, mats, boxGeo } from './look.js';
import { analyze, structure, fkPoses } from './sim.js';
import { PARTS, WEAPONS, paramsOf } from './partdefs.js';
import { q4, v3, rng } from './m3.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const setPose = (o, P) => { o.position.set(P.p[0], P.p[1], P.p[2]); o.quaternion.set(P.q[0], P.q[1], P.q[2], P.q[3]); };

// ---------------------------------------------------------------- 場面
export function setupScene(renderer) {
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  pm.dispose();
  const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x51473c, 0.55);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -45; sc.right = sc.top = 45; sc.near = 1; sc.far = 260;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(hemi, sun, sun.target);
  const sunDir = new THREE.Vector3(0.45, 0.8, 0.32).normalize();
  return {
    scene, sun, hemi,
    follow(p) { sun.target.position.copy(p); sun.position.copy(p).addScaledVector(sunDir, 120); },
  };
}

// 空（上から下へのグラデーション）
function skyDome(top, horizon) {
  const g = new THREE.SphereGeometry(1500, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, hor: { value: new THREE.Color(horizon) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 hor; varying vec3 vP; void main(){ float t = clamp(vP.y*1.6+0.05,0.0,1.0); gl_FragColor = vec4(mix(hor, top, pow(t,0.7)),1.0); }',
  });
  const s = new THREE.Mesh(g, m);
  s.userData.sky = true;
  s.renderOrder = -1;
  s.frustumCulled = false;
  return s;
}

// ---------------------------------------------------------------- ステージの質感
function tex(size, draw, rep = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  t.anisotropy = 8;
  return t;
}
function noise(g, S, base, amt, seed = 1) {
  const R = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < 30; k++) {
    const x = R() * S, y = R() * S, r = 10 + R() * S * 0.25;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(0,0,0,${0.03 + R() * 0.06})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  }
}
let SM = null;
function stageMats() {
  if (SM) return SM;
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05, ...o });
  const floorT = tex(512, (g, S) => {
    noise(g, S, '#62666d', 22, 3);
    g.strokeStyle = 'rgba(30,32,36,0.55)'; g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, (i * S) / 4); g.lineTo(S, (i * S) / 4); g.stroke(); g.beginPath(); g.moveTo((i * S) / 4, 0); g.lineTo((i * S) / 4, S); g.stroke(); }
    g.fillStyle = 'rgba(230,190,40,0.55)'; g.fillRect(0, S * 0.495, S, S * 0.012);
  }, 1 / 16);
  const wallT = tex(256, (g, S) => {
    noise(g, S, '#7b7f86', 20, 5);
    g.fillStyle = 'rgba(0,0,0,0.25)'; for (let i = 0; i < 4; i++) g.fillRect((i * S) / 4, 0, 3, S);
    for (let i = -8; i < 8; i++) { g.fillStyle = i % 2 ? '#1b1b1b' : '#e2b528'; g.beginPath(); g.moveTo(i * 32, S); g.lineTo(i * 32 + 32, S); g.lineTo(i * 32 + 64, S - 32); g.lineTo(i * 32 + 32, S - 32); g.fill(); }
  }, 1 / 8);
  const metalT = tex(256, (g, S) => {
    noise(g, S, '#4b5059', 16, 7);
    g.strokeStyle = 'rgba(10,12,16,0.7)'; g.lineWidth = 3; g.strokeRect(3, 3, S - 6, S - 6);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let y = 16; y < S; y += 22) for (let x = 16 + ((y / 22) % 2) * 11; x < S; x += 22) { g.beginPath(); g.ellipse(x, y, 7, 3, 0.6, 0, Math.PI * 2); g.fill(); }
  }, 1 / 4);
  const rampT = tex(256, (g, S) => {
    noise(g, S, '#3f434a', 14, 9);
    for (let i = -4; i < 8; i++) { g.fillStyle = '#d9a821'; g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64 + 32, 0); g.lineTo(i * 64 + 32 + S, S); g.lineTo(i * 64 + S, S); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.25)'; for (let y = 0; y < S; y += 16) g.fillRect(0, y, S, 3);
  }, 1 / 4);
  const concT = tex(256, (g, S) => { noise(g, S, '#9a9890', 26, 11); g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2; g.strokeRect(2, 2, S - 4, S - 4); }, 1 / 3);
  const bldT = tex(512, (g, S) => {
    noise(g, S, '#7d7a74', 18, 13);
    for (let fy = 0; fy < 4; fy++) for (let fx = 0; fx < 4; fx++) {
      const x = fx * S / 4 + 14, y = fy * S / 4 + 22, w = S / 4 - 28, h = S / 4 - 50;
      g.fillStyle = '#1d2630'; g.fillRect(x, y, w, h);
      const gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, 'rgba(160,190,220,0.35)'); gr.addColorStop(1, 'rgba(40,60,80,0.1)');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      g.fillStyle = '#5a5751'; g.fillRect(x - 4, y + h, w + 8, 6); g.fillRect(x + w / 2 - 2, y, 4, h);
    }
  }, 1 / 16);
  const grateT = tex(128, (g, S) => {
    g.fillStyle = '#2b2f35'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#7a828c';
    for (let i = 0; i < 8; i++) { g.fillRect(0, i * 16, S, 4); g.fillRect(i * 16, 0, 3, S); }
  }, 1);
  const rockT = tex(256, (g, S) => noise(g, S, '#7c6a55', 40, 17), 1 / 3);
  const sandT = tex(512, (g, S) => {
    noise(g, S, '#ffffff', 34, 19);
    const R = rng(23);
    g.strokeStyle = 'rgba(0,0,0,0.06)'; g.lineWidth = 2;
    for (let i = 0; i < 40; i++) { const y = R() * S; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(S * 0.3, y + 8, S * 0.6, y - 8, S, y); g.stroke(); }
  }, 1 / 12);
  const cont = (base, seed) => tex(256, (g, S) => {
    noise(g, S, base, 18, seed);
    for (let x = 0; x < S; x += 12) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, 3, S); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 5, 0, 2, S); }
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, S, 8); g.fillRect(0, S - 8, S, 8);
  }, 1 / 2.6);
  const platT = tex(256, (g, S) => {
    noise(g, S, '#9aa3ad', 14, 29);
    g.strokeStyle = 'rgba(20,24,30,0.55)'; g.lineWidth = 3;
    g.strokeRect(4, 4, S - 8, S - 8); g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke();
    g.fillStyle = 'rgba(30,34,40,0.6)'; for (const [x, y] of [[20, 20], [S - 20, 20], [20, S - 20], [S - 20, S - 20]]) { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
  }, 1 / 4);
  SM = {
    floor: std({ map: floorT, roughness: 0.92 }),
    wall: std({ map: wallT }),
    metal: std({ map: metalT, metalness: 0.6, roughness: 0.5 }),
    ramp: std({ map: rampT, metalness: 0.4, roughness: 0.6 }),
    concrete: std({ map: concT }),
    building: std({ map: bldT }),
    grate: std({ map: grateT, metalness: 0.6, roughness: 0.5 }),
    rock: std({ map: rockT, flatShading: true, roughness: 0.95 }),
    sand: std({ map: sandT, vertexColors: true, roughness: 0.97 }),
    skyplat: std({ map: platT, metalness: 0.5, roughness: 0.45 }),
    container0: std({ map: cont('#a8392c', 31), metalness: 0.3, roughness: 0.6 }),
    container1: std({ map: cont('#2c5b98', 32), metalness: 0.3, roughness: 0.6 }),
    container2: std({ map: cont('#3d7d45', 33), metalness: 0.3, roughness: 0.6 }),
    container3: std({ map: cont('#c47a26', 34), metalness: 0.3, roughness: 0.6 }),
    outer: std({ color: 0x6e6a62, roughness: 1 }),
  };
  return SM;
}

// ---------------------------------------------------------------- ステージ
export function buildStage(S) {
  const M = stageMats(), g = new THREE.Group();
  const skyTop = { arena: '#4d7cb8', waste: '#6d8fb3', factory: '#5b6b7e', sky: '#3c7fd0' }[S.id] || '#5a7fb0';
  g.add(skyDome(skyTop, S.sky));
  for (const b of S.boxes) {
    const w = b.h[0] * 2, h = b.h[1] * 2, d = b.h[2] * 2;
    let geo;
    if (b.m === 'rock') {
      geo = new THREE.BoxGeometry(w, h, d, 3, 2, 3);
      const p = geo.attributes.position, R = rng(Math.round(b.c[0] * 31 + b.c[2] * 17));
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const k = 0.86 + R() * 0.16;
        p.setXYZ(i, x * k, y * (0.9 + R() * 0.12), z * k);
      }
      geo.computeVertexNormals();
    } else geo = boxGeo(w, h, d);
    const mesh = new THREE.Mesh(geo, M[b.m] || M.concrete);
    mesh.position.set(...b.c);
    if (b.q) mesh.quaternion.set(...b.q);
    mesh.castShadow = b.m !== 'floor';
    mesh.receiveShadow = true;
    g.add(mesh);
    if (b.m === 'skyplat') {
      // 光るふち＋下の岩
      const gl = mats().glowCyan;
      for (const [sx, sz, lx, lz] of [[0, 1, w, 0.12], [0, -1, w, 0.12], [1, 0, 0.12, d], [-1, 0, 0.12, d]]) {
        const e = new THREE.Mesh(new THREE.BoxGeometry(lx, 0.08, lz), gl);
        e.position.set(b.c[0] + sx * (w / 2 - 0.06), b.c[1] + h / 2 + 0.03, b.c[2] + sz * (d / 2 - 0.06));
        g.add(e);
      }
      const under = new THREE.Mesh(new THREE.ConeGeometry(Math.min(w, d) * 0.55, Math.min(w, d) * 0.9, 7, 1), M.rock);
      under.rotation.x = Math.PI;
      under.position.set(b.c[0], b.c[1] - h / 2 - Math.min(w, d) * 0.45, b.c[2]);
      under.castShadow = true;
      g.add(under);
    }
  }
  if (S.hf) {
    const { n: N, size, h } = S.hf;
    const geo = new THREE.PlaneGeometry(size, size, N, N);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let iy = 0; iy <= N; iy++) for (let ix = 0; ix <= N; ix++) {
      const k = iy * (N + 1) + ix;
      p.setY(k, h[ix * (N + 1) + iy]);
    }
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal;
    const sand = new THREE.Color('#c9a273'), dark = new THREE.Color('#8a6a4c'), rock = new THREE.Color('#6e5d4e'), c = new THREE.Color();
    for (let k = 0; k < p.count; k++) {
      const ny = nrm.getY(k), y = p.getY(k);
      c.copy(sand).lerp(dark, Math.min(1, Math.max(0, -y / 6))).lerp(rock, Math.min(1, Math.max(0, (0.93 - ny) * 4)));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // UV を m 単位に
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * size, uv.getY(k) * size);
    const m = new THREE.Mesh(geo, M.sand);
    m.receiveShadow = true;
    g.add(m);
    const out = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), M.sand);
    out.geometry.rotateX(-Math.PI / 2);
    const oc = new Float32Array(out.geometry.attributes.position.count * 3).fill(0.75);
    out.geometry.setAttribute('color', new THREE.BufferAttribute(oc, 3));
    out.position.y = 24;
    g.add(out);
  } else if (S.id === 'sky') {
    // ずっと下の雲の海
    const ct = tex(512, (gg, SS) => {
      gg.fillStyle = '#ffffff'; gg.fillRect(0, 0, SS, SS);
      const R = rng(41);
      for (let i = 0; i < 160; i++) { const x = R() * SS, y = R() * SS, r = 20 + R() * 60; const gr = gg.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(170,190,215,0.35)'); gr.addColorStop(1, 'rgba(170,190,215,0)'); gg.fillStyle = gr; gg.fillRect(0, 0, SS, SS); }
    }, 1 / 120);
    const cl = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshBasicMaterial({ map: ct, fog: true }));
    cl.geometry.rotateX(-Math.PI / 2);
    const uv = cl.geometry.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 4000, uv.getY(k) * 4000);
    cl.position.y = -90;
    g.add(cl);
  } else {
    const out = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), M.outer);
    out.geometry.rotateX(-Math.PI / 2);
    out.position.y = -0.02;
    out.receiveShadow = true;
    g.add(out);
    // 外の遠い山なみ
    const R = rng(51);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + R() * 0.2, r = 420 + R() * 200, hh = 40 + R() * 90;
      const mt = new THREE.Mesh(new THREE.ConeGeometry(80 + R() * 90, hh, 6), M.outer);
      mt.position.set(Math.cos(a) * r, hh / 2 - 2, Math.sin(a) * r);
      g.add(mt);
    }
  }
  return g;
}

// ---------------------------------------------------------------- 粒（火花・炎・煙）
const PV = `attribute float size; attribute vec4 col; varying vec4 vC; uniform float scale;
void main(){ vC = col; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`;
const PF = `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0; if (r > 1.0) discard; float a = (1.0 - r * r); gl_FragColor = vec4(vC.rgb, vC.a * a); }`;
class Particles {
  constructor(n, additive) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.grow = new Float32Array(n); this.base = new Float32Array(n * 4); this.drag = new Float32Array(n); this.grav = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('col', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ vertexShader: PV, fragmentShader: PF, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { scale: { value: 400 } } });
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false;
    this.g = g;
  }
  add(p, v, life, size, grow, r, gg, b, a, drag = 0, grav = 0) {
    const i = this.i; this.i = (this.i + 1) % this.n;
    this.pos.set(p, i * 3); this.vel.set(v, i * 3);
    this.life[i] = this.max[i] = life; this.size[i] = size; this.grow[i] = grow;
    this.base[i * 4] = r; this.base[i * 4 + 1] = gg; this.base[i * 4 + 2] = b; this.base[i * 4 + 3] = a;
    this.drag[i] = drag; this.grav[i] = grav;
  }
  update(dt) {
    const { pos, vel, life, max, col, base, size, grow, drag, grav } = this;
    for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) { if (col[i * 4 + 3]) col[i * 4 + 3] = 0; continue; }
      life[i] -= dt;
      const k = Math.max(0, life[i] / max[i]);
      const dr = Math.max(0, 1 - drag[i] * dt);
      vel[i * 3] *= dr; vel[i * 3 + 1] = vel[i * 3 + 1] * dr - grav[i] * dt; vel[i * 3 + 2] *= dr;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      size[i] += grow[i] * dt;
      col[i * 4] = base[i * 4]; col[i * 4 + 1] = base[i * 4 + 1]; col[i * 4 + 2] = base[i * 4 + 2]; col[i * 4 + 3] = base[i * 4 + 3] * (k < 0.7 ? k / 0.7 : 1);
    }
    this.g.attributes.position.needsUpdate = this.g.attributes.col.needsUpdate = this.g.attributes.size.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- 効果
export class FX {
  constructor(scene) {
    this.scene = scene;
    this.fire = new Particles(2600, true);
    this.smoke = new Particles(1800, false);
    scene.add(this.fire.pts, this.smoke.pts);
    this.proj = [];      // 飛んでいる弾の見た目
    this.tracked = new Map(); // ミサイル・ロケット（ホストから位置が来る）
    this.beams = [];
    this.flashes = [];
    this.lights = Array.from({ length: 4 }, () => { const l = new THREE.PointLight(0xffa050, 0, 18, 2); scene.add(l); return { l, t: 0 }; });
    this.li = 0;
    this.shake = 0;
    this.camPos = new THREE.Vector3();
    const Mt = mats();
    this.geo = { tracer: new THREE.CylinderGeometry(0.035, 0.035, 1, 5), shell: new THREE.SphereGeometry(0.16, 8, 6), missile: new THREE.CylinderGeometry(0.09, 0.09, 0.9, 8), ring: new THREE.RingGeometry(0.8, 1, 32), ball: new THREE.SphereGeometry(1, 16, 12) };
    this.geo.tracer.rotateX(Math.PI / 2); this.geo.missile.rotateX(Math.PI / 2);
    this.mat = {
      tracer: new THREE.MeshBasicMaterial({ color: 0xffd27a, blending: THREE.AdditiveBlending, transparent: true }),
      shell: new THREE.MeshBasicMaterial({ color: 0xffb060 }),
      missile: Mt.steel,
      beam: new THREE.MeshBasicMaterial({ color: 0x7fe8ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
      beamCore: new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
      ball: new THREE.MeshBasicMaterial({ color: 0xffa040, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
      ring: new THREE.MeshBasicMaterial({ color: 0xffe0b0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    };
  }
  light(p, color, power, t) {
    const L = this.lights[this.li]; this.li = (this.li + 1) % this.lights.length;
    L.l.position.set(...p); L.l.color.setHex(color); L.l.intensity = power; L.t = t; L.max = t; L.power = power;
  }
  near(p, r) { return this.camPos.distanceTo(_v.set(...p)) < r; }
  // ---- 出来事から
  shot(e) {
    const W = WEAPONS[e.w];
    if (!W) return;
    // 銃口の火
    const d = v3.norm(e.v);
    for (let i = 0; i < (e.w === 'cannon' ? 10 : e.w === 'flamer' ? 0 : 3); i++) this.fire.add(v3.add(e.p, v3.mul(d, 0.1 + Math.random() * 0.3)), v3.add(v3.mul(d, 6 + Math.random() * 8), [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3]), 0.08, e.w === 'cannon' ? 1.4 : 0.6, 2, 1, 0.75, 0.35, 1, 6);
    if (e.w === 'cannon') { for (let i = 0; i < 8; i++) this.smoke.add(e.p, v3.add(v3.mul(d, 4 * Math.random()), [(Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2]), 1.4, 0.8, 1.4, 0.55, 0.55, 0.55, 0.45, 1.5, -0.3); this.light(e.p, 0xffb060, 30, 0.1); }
    if (e.w === 'flamer') {
      for (let i = 0; i < 6; i++) this.fire.add(e.p, v3.add(v3.mul(e.v, 0.8 + Math.random() * 0.4), [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3]), 0.45, 0.5, 4, 1, 0.5 + Math.random() * 0.3, 0.15, 0.9, 1.2, -2);
      return;
    }
    if (W.homing || W.accel) return; // 位置はホストから
    const mesh = new THREE.Mesh(e.w === 'cannon' ? this.geo.shell : this.geo.tracer, e.w === 'cannon' ? this.mat.shell : this.mat.tracer);
    if (e.w !== 'cannon') mesh.scale.set(1, 1, 2.6);
    this.scene.add(mesh);
    this.proj.push({ w: e.w, W, p: e.p.slice(), v: e.v.slice(), mesh, life: W.range / W.speed + 0.3 });
  }
  beam(e) {
    const a = new THREE.Vector3(...e.a), b = new THREE.Vector3(...e.b), L = a.distanceTo(b);
    const pink = e.w === 'beam';
    const mk = (r, m) => { const g = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 8, 1, true), m.clone()); if (pink && m === this.mat.beam) g.material.color.setHex(0xff5aa8); g.geometry.rotateX(Math.PI / 2); g.position.copy(a).add(b).multiplyScalar(0.5); g.lookAt(b); this.scene.add(g); return g; };
    this.beams.push({ m: [mk(pink ? 0.2 : 0.16, this.mat.beam), mk(pink ? 0.07 : 0.05, this.mat.beamCore)], t: 0.22, max: 0.22 });
    for (let i = 0; i < 12; i++) this.fire.add(e.b, [(Math.random() - 0.5) * 8, Math.random() * 6, (Math.random() - 0.5) * 8], 0.35, 0.35, 0, pink ? 1 : 0.5, pink ? 0.45 : 0.9, pink ? 0.75 : 1, 1, 2, 9);
    this.light(e.b, pink ? 0xff5aa8 : 0x7fe8ff, 25, 0.15);
  }
  spark(e) {
    this.killProj(e.p, e.w);
    const n = e.w === 'drill' || e.w === 'saw' ? 5 : 9;
    for (let i = 0; i < n; i++) this.fire.add(e.p, [(Math.random() - 0.5) * 9, Math.random() * 7, (Math.random() - 0.5) * 9], 0.25 + Math.random() * 0.2, 0.18 + Math.random() * 0.15, 0, 1, 0.75, 0.35, 1, 1, 12);
    this.smoke.add(e.p, [0, 0.6, 0], 0.7, 0.4, 1.2, 0.5, 0.5, 0.5, 0.35, 1, 0);
  }
  boom(p, r, big) {
    this.killProj(p, null);
    const s = r * (big ? 1.6 : 1);
    for (let i = 0; i < 26 * (big ? 2 : 1); i++) {
      const d = v3.norm([Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5]);
      this.fire.add(p, v3.mul(d, (3 + Math.random() * 7) * s), 0.35 + Math.random() * 0.35, 1.1 * s, 2.5 * s, 1, 0.55 + Math.random() * 0.25, 0.2, 1, 3.5, -1);
    }
    for (let i = 0; i < 16 * (big ? 2 : 1); i++) {
      const d = v3.norm([Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5]);
      this.smoke.add(p, v3.mul(d, (1 + Math.random() * 3) * s), 2 + Math.random() * 1.5, 1.2 * s, 1.8 * s, 0.22, 0.21, 0.2, 0.55, 1.2, -0.6);
    }
    for (let i = 0; i < 14; i++) this.fire.add(p, [(Math.random() - 0.5) * 18, Math.random() * 14, (Math.random() - 0.5) * 18], 0.6 + Math.random() * 0.5, 0.2, 0, 1, 0.8, 0.4, 1, 0.5, 14);
    const ball = new THREE.Mesh(this.geo.ball, this.mat.ball.clone());
    ball.position.set(...p); ball.scale.setScalar(0.3 * s);
    const ring = new THREE.Mesh(this.geo.ring, this.mat.ring.clone());
    ring.position.set(...p); ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(0.3 * s);
    this.scene.add(ball, ring);
    this.flashes.push({ ball, ring, t: 0, max: 0.45, s });
    this.light(p, 0xff9040, big ? 80 : 45, 0.35);
    const d = this.camPos.distanceTo(_v.set(...p));
    this.shake = Math.max(this.shake, (big ? 1.2 : 0.6) * Math.max(0, 1 - d / 60));
  }
  smokeAt(p, dark = 0.18, k = 1) { this.smoke.add(p, [(Math.random() - 0.5) * 0.6, 1.4 + Math.random(), (Math.random() - 0.5) * 0.6], 1.6, 0.5 * k, 1.4 * k, dark, dark, dark, 0.5, 0.6, -0.4); }
  flameAt(p) { this.fire.add(p, [(Math.random() - 0.5) * 0.8, 1.5 + Math.random() * 1.5, (Math.random() - 0.5) * 0.8], 0.35, 0.5, -0.6, 1, 0.5, 0.15, 0.9, 1, -1); }
  killProj(p, w) {
    let best = -1, bd = 7;
    for (let i = 0; i < this.proj.length; i++) {
      const s = this.proj[i];
      if (w && s.w !== w) continue;
      const d = v3.dist(s.p, p);
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) { this.scene.remove(this.proj[best].mesh); this.proj.splice(best, 1); }
  }
  // ホストから来る誘導弾・ロケットの位置
  syncTracked(list) {
    const seen = new Set();
    for (const [id, w, x, y, z, vx, vy, vz] of list || []) {
      seen.add(id);
      let t = this.tracked.get(id);
      if (!t) {
        const mesh = new THREE.Mesh(this.geo.missile, this.mat.missile);
        this.scene.add(mesh);
        t = { mesh, p: [x, y, z], v: [vx, vy, vz], w };
        this.tracked.set(id, t);
      }
      t.p = [x, y, z]; t.v = [vx, vy, vz]; t.age = 0;
    }
    for (const [id, t] of this.tracked) if (!seen.has(id)) { this.scene.remove(t.mesh); this.tracked.delete(id); }
  }
  update(dt, cam) {
    this.camPos.copy(cam.position);
    for (let i = this.proj.length - 1; i >= 0; i--) {
      const s = this.proj[i];
      s.life -= dt;
      if (s.W.grav) s.v[1] -= 9.81 * s.W.grav * dt;
      s.p = v3.add(s.p, v3.mul(s.v, dt));
      s.mesh.position.set(...s.p);
      s.mesh.lookAt(_v.set(s.p[0] + s.v[0], s.p[1] + s.v[1], s.p[2] + s.v[2]));
      if (s.w === 'cannon' && Math.random() < 0.5) this.smoke.add(s.p, [0, 0.2, 0], 0.5, 0.25, 0.6, 0.7, 0.7, 0.7, 0.3, 0, 0);
      if (s.life <= 0) { this.scene.remove(s.mesh); this.proj.splice(i, 1); }
    }
    for (const t of this.tracked.values()) {
      t.age = (t.age || 0) + dt;
      t.p = v3.add(t.p, v3.mul(t.v, dt));
      t.mesh.position.set(...t.p);
      t.mesh.lookAt(_v.set(t.p[0] + t.v[0], t.p[1] + t.v[1], t.p[2] + t.v[2]));
      const back = v3.sub(t.p, v3.mul(v3.norm(t.v), 0.5));
      this.fire.add(back, v3.mul(t.v, -0.1), 0.12, 0.5, -1, 1, 0.6, 0.25, 1, 0, 0);
      this.smoke.add(back, [(Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4], 1.1, 0.35, 1.1, 0.75, 0.75, 0.75, 0.35, 0.5, 0);
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.t -= dt;
      const k = Math.max(0, b.t / b.max);
      for (const m of b.m) { m.material.opacity = k; m.scale.x = m.scale.y = 0.4 + k * 0.6; }
      if (b.t <= 0) { for (const m of b.m) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } this.beams.splice(i, 1); }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      const k = f.t / f.max;
      f.ball.scale.setScalar(f.s * (0.3 + k * 1.6)); f.ball.material.opacity = Math.max(0, 1 - k) * 0.9;
      f.ring.scale.setScalar(f.s * (0.3 + k * 4.5)); f.ring.material.opacity = Math.max(0, 1 - k) * 0.6;
      if (k >= 1) { this.scene.remove(f.ball, f.ring); f.ball.material.dispose(); f.ring.material.dispose(); this.flashes.splice(i, 1); }
    }
    for (const L of this.lights) { if (L.t > 0) { L.t -= dt; L.l.intensity = L.power * Math.max(0, L.t / L.max); } else L.l.intensity = 0; }
    this.fire.update(dt); this.smoke.update(dt);
    const h = innerHeight || 800;
    this.fire.mat.uniforms.scale.value = this.smoke.mat.uniforms.scale.value = h * 0.9;
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }
}

// ---------------------------------------------------------------- マシン
export class MachineView {
  constructor(bp, info = {}) {
    this.bp = bp;
    this.an = analyze(bp);
    this.st = structure(bp, this.an);
    this.group = new THREE.Group();
    this.group.userData.mid = info.id ?? 0;
    this.groups = new Map();
    this.parts = [];
    this.info = info;
    const segOfPart = (pi, side) => this.an.segOf[this.an.nodes.findIndex((n) => n.pi === pi && n.side === side)];
    const grp = (k) => { if (!this.groups.has(k)) { const g = new THREE.Group(); this.groups.set(k, g); this.group.add(g); } return this.groups.get(k); };
    bp.parts.forEach((p, pi) => {
      if (this.an.floating.has(pi)) { this.parts.push(null); return; }
      const b = buildPart(p);
      const P = { pi, p, d: PARTS[p.t], ...b, dead: false, f: 1, seg: segOfPart(pi, 'base') };
      setPose(b.root, { p: p.x, q: p.q });
      grp(P.seg).add(b.root);
      if (b.top) {
        P.topSeg = segOfPart(pi, 'top');
        setPose(b.top, { p: p.x, q: p.q });
        grp(P.topSeg).add(b.top);
      }
      this.parts.push(P);
    });
    // 名札
    if (info.label) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      g.font = '700 30px "Chakra Petch", "Dela Gothic One", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.strokeText(info.label, 128, 32);
      g.fillStyle = info.labelColor || '#ffffff'; g.fillText(info.label, 128, 32);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
      this.tag.scale.set(3.2, 0.8, 1);
      this.tag.renderOrder = 10;
      let top = 0; for (const p of bp.parts) top = Math.max(top, p.x[1]);
      this.tagY = top + 1.6;
    }
    this.alive = false;
    this.group.visible = false;
    this.t = 0;
  }
  reset() {
    for (const P of this.parts) if (P) { P.dead = false; P.f = 1; P.root.visible = true; if (P.top) P.top.visible = true; }
  }
  kill(pi) {
    const P = this.parts[pi];
    if (!P) return;
    P.dead = true; P.root.visible = false; if (P.top) P.top.visible = false;
  }
  // ms: sim.state() のマシン 1 つ
  apply(ms, dt, fx, scene) {
    this.t += dt;
    if (!ms || !ms.alive) { this.group.visible = false; if (this.tag) this.tag.visible = false; this.alive = false; return; }
    this.alive = true;
    this.group.visible = true;
    const jv = new Map(ms.j);
    const poses = fkPoses(this.an.root, ms.root, this.st.tree, jv);
    for (const [k, g] of this.groups) {
      const P = poses.get(k);
      if (P) { g.visible = true; setPose(g, P); } else g.visible = false;
    }
    if (this.tag) {
      if (!this.tag.parent) scene.add(this.tag);
      this.tag.visible = true;
      this.tag.position.set(ms.root.p[0], ms.root.p[1] + this.tagY, ms.root.p[2]);
    }
    const act = new Set(ms.act);
    const fwd = q4.rot(ms.root.q, [0, 0, 1]);
    const speed = ms.v ? v3.dot(ms.v, fwd) : 0;
    const wheels = new Map((ms.w || []).map((w) => [w[0], w]));
    this.group.updateMatrixWorld(true);
    for (const P of this.parts) {
      if (!P || P.dead) continue;
      const a = P.anim, on = act.has(P.pi);
      if (a.wheel) {
        const w = wheels.get(P.pi);
        if (w) {
          const qi = q4.inv(P.p.q);
          const up = q4.rot(qi, [0, 1, 0]);
          const off = 0.3 - w[2];
          a.wheel.piv.position.set(up[0] * off, 0.03 + up[1] * off, up[2] * off);
          a.wheel.steer.quaternion.setFromAxisAngle(_v.set(up[0], up[1], up[2]), w[3]);
          const axle = Math.abs(P.p.x[0]) >= 0 ? q4.rot(P.p.q, [0, 1, 0]) : [1, 0, 0];
          const sgn = Math.abs(axle[0]) >= Math.abs(axle[2]) ? -Math.sign(axle[0]) : -Math.sign(axle[2]);
          a.wheel.spin.rotation.y = w[1] * sgn;
        }
      }
      if (a.tread) {
        a.tread.map.offset.y -= speed * dt * 0.6;
        for (const wh of a.tread.wheels) wh.rotation.y += 0;
      }
      if (a.flame) {
        a.flame.visible = on;
        if (on) { const s = 0.8 + Math.random() * 0.4; a.flame.scale.set(1, s, 1); }
      }
      if (a.prop) a.prop.rotation.y += dt * (on ? 40 : 1.5);
      if (a.hover) { a.hover.material.opacity = 0.22 + Math.sin(this.t * 9 + P.pi) * 0.08; }
      if (a.gyro) { a.gyro[0].rotation.y += dt * 3; a.gyro[1].rotation.x += dt * 5; }
      if (a.spinZ) a.spinZ.rotation.z += dt * (on ? 22 : 0);
      if (a.spinX) a.spinX.rotation.x += dt * (on ? 26 : 0);
      if (a.flap) {
        const k = P.key || {};
        void k;
      }
      if (a.leg) this.leg(P, speed, dt);
      if (a.blade) { a.blade.visible = on; if (on) a.blade.children[1].scale.set(0.9 + Math.random() * 0.25, 1, 0.9 + Math.random() * 0.25); }
      if (a.turret && ms.aim) {
        // 照準の向きを、このパーツのローカルで
        P.root.getWorldPosition(_v); P.root.getWorldQuaternion(_q);
        _v2.set(ms.aim[0], ms.aim[1], ms.aim[2]).sub(_v).applyQuaternion(_q.invert());
        const yaw = Math.atan2(_v2.x, _v2.z), pitch = -Math.atan2(_v2.y - 0.2, Math.hypot(_v2.x, _v2.z));
        a.turret.yaw.rotation.y = yaw;
        a.turret.pitch.rotation.x = Math.max(-1.2, Math.min(0.35, pitch));
      }
      if (P.f < 0.4 && fx && Math.random() < dt * (P.f < 0.2 ? 14 : 6)) {
        P.root.getWorldPosition(_v);
        fx.smokeAt([_v.x, _v.y + 0.3, _v.z], 0.15, 0.8);
        if (P.f < 0.2 && Math.random() < 0.5) fx.flameAt([_v.x, _v.y + 0.2, _v.z]);
      }
    }
  }
  leg(P, speed, dt) {
    const L = P.anim.leg, len = P.p.p ? paramsOf(P.p).len : 1.5;
    void len;
    const moving = Math.abs(speed) > 0.3;
    L.phase += dt * (moving ? Math.min(12, 2 + Math.abs(speed) * 2.2) * Math.sign(speed) : 0);
    const off = (Math.sign(P.p.x[0] || 1) * Math.sign(P.p.x[2] || 1) > 0 ? 0 : Math.PI);
    const ph = L.phase + off;
    const stride = moving ? Math.min(0.6, 0.15 + Math.abs(speed) * 0.08) : 0;
    const D = (L.a + L.b) * 0.82;
    const fz = Math.sin(ph) * stride, fy = D - (moving ? Math.max(0, Math.cos(ph)) * 0.35 : 0);
    // 2 本の骨の IK（ローカル YZ 面、X まわりに曲げる）
    const dist = Math.min(L.a + L.b - 0.01, Math.hypot(fy, fz));
    const base = Math.atan2(fz, fy);
    const cosA = (L.a * L.a + dist * dist - L.b * L.b) / (2 * L.a * dist);
    const A = Math.acos(Math.max(-1, Math.min(1, cosA)));
    const cosK = (L.a * L.a + L.b * L.b - dist * dist) / (2 * L.a * L.b);
    const K = Math.PI - Math.acos(Math.max(-1, Math.min(1, cosK)));
    // X まわりに +θ で +Y が -Z 側へ。ひざは後ろ（-Z）に出す
    if (L.hum) {
      // 人型: ひざは前（+Z）に出す
      L.thigh.rotation.x = -(base - A);
      L.shin.rotation.x = -K;
      L.foot.rotation.x = base - A + K;
    } else {
      L.thigh.rotation.x = -(base + A);
      L.shin.rotation.x = K;
      L.foot.rotation.x = base + A - K;
    }
  }
  dispose(scene) {
    scene.remove(this.group);
    if (this.tag) { scene.remove(this.tag); this.tag.material.map.dispose(); this.tag.material.dispose(); }
  }
}

// ---------------------------------------------------------------- 破片
export class DebrisView {
  constructor(bp, parts, pose) {
    this.group = new THREE.Group();
    for (const pi of parts) {
      const p = bp.parts[pi];
      if (!p) continue;
      const b = buildPart(p);
      setPose(b.root, { p: p.x, q: p.q });
      this.group.add(b.root);
      if (b.top) { setPose(b.top, { p: p.x, q: p.q }); this.group.add(b.top); }
      // こげた色に
      b.root.traverse((o) => { if (o.isMesh && o.material && o.material.color && !o.material.emissive?.getHex?.()) { o.material = o.material.clone(); o.material.color.multiplyScalar(0.45); } });
    }
    setPose(this.group, pose);
    this.t = 0;
    this.burn = 2.5 + Math.random() * 2;
    this.target = pose;
  }
}
