// マシンバトル: パーツの見た目（メカっぽいリアル寄り: 金属・パネル線・ボルト・光る部分）
// buildPart(part) は「パーツのローカル座標」の Object3D を返す（+Y がくっつけた面の外向き）
import * as THREE from 'three';
import { PARTS, PAINT, paramsOf } from './partdefs.js';
import { DEG } from './m3.js';

// ---------------------------------------------------------------- 質感（キャンバスで作る）
function canvasTex(size, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
// 1m ごとのパネル線・ボルト・うすい汚れ
function panelDraw(g, S, dark = false) {
  g.fillStyle = dark ? '#5a5a5a' : '#e6e6e6';
  g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  // 汚れのむら
  for (let k = 0; k < 18; k++) {
    const x = Math.random() * S, y = Math.random() * S, r = 20 + Math.random() * 70;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(60,55,50,0.10)'); gr.addColorStop(1, 'rgba(60,55,50,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  }
  // パネルの継ぎ目（外周と、まん中に 1 本）
  g.strokeStyle = 'rgba(20,22,26,0.75)'; g.lineWidth = 3;
  g.strokeRect(5, 5, S - 10, S - 10);
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
  g.strokeRect(8, 8, S - 16, S - 16);
  g.strokeStyle = 'rgba(20,22,26,0.5)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(S * 0.5, 5); g.lineTo(S * 0.5, S * 0.38); g.moveTo(S * 0.5, S * 0.62); g.lineTo(S * 0.5, S - 5); g.stroke();
  // ボルト
  const bolt = (x, y) => {
    g.fillStyle = 'rgba(30,32,36,0.8)'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(x - 1.2, y - 1.2, 2.2, 0, Math.PI * 2); g.fill();
  };
  for (const [x, y] of [[18, 18], [S - 18, 18], [18, S - 18], [S - 18, S - 18], [S * 0.5, 18], [S * 0.5, S - 18]]) bolt(x, y);
  // 小さな注意書きの帯
  g.fillStyle = 'rgba(20,22,26,0.35)'; g.fillRect(S * 0.62, S * 0.7, S * 0.22, 6);
}
function treadDraw(g, S) {
  g.fillStyle = '#202022'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 8; i++) {
    const y = (i / 8) * S;
    g.fillStyle = '#3a3a3e'; g.fillRect(4, y + 3, S - 8, S / 8 - 8);
    g.fillStyle = '#121214'; g.fillRect(S * 0.45, y + 3, S * 0.1, S / 8 - 8);
  }
}
function gridDraw(g, S) {
  g.fillStyle = '#c9cdd2'; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#7d848c'; g.lineWidth = 3;
  for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(0, (i / 8) * S); g.lineTo(S, (i / 8) * S); g.stroke(); g.beginPath(); g.moveTo((i / 8) * S, 0); g.lineTo((i / 8) * S, S); g.stroke(); }
}

let M = null;
export function mats() {
  if (M) return M;
  const panel = canvasTex(256, (g, S) => panelDraw(g, S));
  const panelDark = canvasTex(256, (g, S) => panelDraw(g, S, true));
  const bump = canvasTex(256, (g, S) => panelDraw(g, S)); bump.colorSpace = THREE.NoColorSpace;
  const tread = canvasTex(128, treadDraw);
  const grate = canvasTex(128, gridDraw);
  M = {
    panel, bump, tread, grate,
    paint: PAINT.map((c) => new THREE.MeshStandardMaterial({ color: c, map: panel, bumpMap: bump, bumpScale: 0.6, metalness: 0.55, roughness: 0.42 })),
    dark: new THREE.MeshStandardMaterial({ color: 0x3a3f47, map: panelDark, metalness: 0.75, roughness: 0.38 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xa9b1ba, metalness: 0.92, roughness: 0.22 }),
    gun: new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.85, roughness: 0.3 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x18181a, map: tread, metalness: 0, roughness: 0.92 }),
    rubberPlain: new THREE.MeshStandardMaterial({ color: 0x1b1b1d, metalness: 0, roughness: 0.9 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x86c8ff, metalness: 0, roughness: 0.04, transmission: 0, transparent: true, opacity: 0.42, clearcoat: 1 }),
    glowCyan: new THREE.MeshStandardMaterial({ color: 0x0a2a33, emissive: 0x38e1ff, emissiveIntensity: 2.2 }),
    glowOrange: new THREE.MeshStandardMaterial({ color: 0x331a05, emissive: 0xff8a2a, emissiveIntensity: 2.2 }),
    glowRed: new THREE.MeshStandardMaterial({ color: 0x330505, emissive: 0xff3a2a, emissiveIntensity: 2.4 }),
    glowGreen: new THREE.MeshStandardMaterial({ color: 0x05330a, emissive: 0x3aff7a, emissiveIntensity: 2.2 }),
    glowPink: new THREE.MeshStandardMaterial({ color: 0x33051a, emissive: 0xff5aa8, emissiveIntensity: 2.4 }),
    saberCore: new THREE.MeshBasicMaterial({ color: 0xfff0f8 }),
    saberGlow: new THREE.MeshBasicMaterial({ color: 0xff3d9a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    glowWhite: new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xfff2d0, emissiveIntensity: 3 }),
    flame: new THREE.MeshBasicMaterial({ color: 0xffa24a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    flameBlue: new THREE.MeshBasicMaterial({ color: 0x6ad0ff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
    hoverGlow: new THREE.MeshBasicMaterial({ color: 0x4ae0ff, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    flash: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    ghostOk: new THREE.MeshBasicMaterial({ color: 0x5ae0ff, transparent: true, opacity: 0.38, depthWrite: false }),
    ghostNg: new THREE.MeshBasicMaterial({ color: 0xff4a4a, transparent: true, opacity: 0.38, depthWrite: false }),
    select: new THREE.MeshBasicMaterial({ color: 0xffd23a, wireframe: true, transparent: true, opacity: 0.8 }),
  };
  return M;
}

// ---------------------------------------------------------------- 形
// 箱（面ごとに UV を大きさに合わせる → パネル線が 1m ごと）
export function boxGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]); }
  return g;
}
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };
const cyl = (r, h, seg = 20, r2 = r) => new THREE.CylinderGeometry(r2, r, h, seg);
// 面取りした箱（角が光る）
function bevelBox(w, h, d, b, mat) {
  const g = new THREE.Group();
  b = Math.min(b, w / 4, h / 4, d / 4);
  g.add(mesh(boxGeo(w, h - 2 * b, d - 2 * b), mat), mesh(boxGeo(w - 2 * b, h, d - 2 * b), mat), mesh(boxGeo(w - 2 * b, h - 2 * b, d), mat));
  return g;
}
function wedgeGeo(w, h, d) {
  const s = new THREE.Shape();
  s.moveTo(-d / 2, -h / 2); s.lineTo(d / 2, -h / 2); s.lineTo(-d / 2, h / 2); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); g.translate(w / 2, 0, 0);
  return g;
}
function arcGeo(R, a, w, t, hy) {
  const s = new THREE.Shape(), n = Math.max(6, Math.ceil(a / 6)), A = a * DEG, cy = -hy + t / 2 + R;
  const pt = (r, th) => [r * Math.sin(th), cy - r * Math.cos(th)];
  for (let i = 0; i <= n; i++) { const [x, y] = pt(R + t / 2, -A / 2 + (A * i) / n); i ? s.lineTo(x, y) : s.moveTo(x, y); }
  for (let i = n; i >= 0; i--) { const [x, y] = pt(R - t / 2, -A / 2 + (A * i) / n); s.lineTo(x, y); }
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: n });
  g.translate(0, 0, -w / 2);
  return g;
}
function stadiumGeo(l, hgt, width) { // キャタピラ: Z 方向に長い角丸（X が高さ、Y が幅）
  const r = hgt / 2, s = new THREE.Shape();
  s.moveTo(-l / 2 + r, -r); s.lineTo(l / 2 - r, -r); s.absarc(l / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(-l / 2 + r, r); s.absarc(-l / 2 + r, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false, curveSegments: 10 });
  // 形の x → Z、y → X、押し出し → Y
  const m = new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, -width / 2, 1, 0, 0, 0, 0, 0, 0, 1);
  g.applyMatrix4(m);
  return g;
}
function airfoilGeo(span, chord, th) {
  const s = new THREE.Shape();
  const n = 14;
  for (let i = 0; i <= n; i++) { const u = i / n, z = chord / 2 - u * chord, x = th * 2.4 * Math.sqrt(Math.max(0, u)) * (1 - u); i ? s.lineTo(z, x) : s.moveTo(z, x); }
  for (let i = n; i >= 0; i--) { const u = i / n, z = chord / 2 - u * chord, x = -th * 1.2 * Math.sqrt(Math.max(0, u)) * (1 - u); s.lineTo(z, x); }
  const g = new THREE.ExtrudeGeometry(s, { depth: span, bevelEnabled: false });
  // 形の x → Z、y → X、押し出し → Y
  g.applyMatrix4(new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, -span / 2, 1, 0, 0, 0, 0, 0, 0, 1));
  return g;
}

// ---------------------------------------------------------------- パーツ
// 戻り値: { root（土台がわ）, top（関節の先がわ・なければ null）, anim: {...} }
export function buildPart(part) {
  const Mt = mats(), d = PARTS[part.t], p = paramsOf(part);
  const paint = Mt.paint[part.c ?? 0] || Mt.paint[0];
  const root = new THREE.Group();
  let top = null;
  const anim = {};
  const add = (o, parent = root) => { parent.add(o); return o; };
  switch (part.t) {
    case 'core': {
      add(bevelBox(1, 1, 1, 0.07, paint));
      add(mesh(boxGeo(0.62, 0.62, 0.04), Mt.dark, 0, 0, 0.5));
      add(mesh(cyl(0.16, 0.06, 24), Mt.glowCyan, 0, 0, 0.53)).rotation.x = Math.PI / 2;
      add(mesh(boxGeo(0.7, 0.05, 0.7), Mt.dark, 0, 0.5, 0));
      add(mesh(new THREE.TorusGeometry(0.22, 0.025, 8, 28), Mt.glowCyan, 0, 0.53, 0)).rotation.x = Math.PI / 2;
      for (const s of [-1, 1]) add(mesh(boxGeo(0.04, 0.5, 0.5), Mt.dark, s * 0.5, 0, 0));
      anim.core = true;
      break;
    }
    case 'block': add(bevelBox(p.w, p.h, p.d, 0.04, paint)); break;
    case 'frame': {
      const t = Math.min(0.1, p.w / 5, p.h / 5, p.d / 5), w = p.w / 2 - t / 2, h = p.h / 2 - t / 2, dd = p.d / 2 - t / 2;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        add(mesh(boxGeo(t, t, p.d), Mt.dark, sx * w, sy * h, 0));
        add(mesh(boxGeo(p.w, t, t), Mt.dark, 0, sx * h, sy * dd));
        add(mesh(boxGeo(t, p.h, t), Mt.dark, sx * w, 0, sy * dd));
      }
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) add(mesh(boxGeo(t * 1.5, t * 1.5, t * 1.5), paint, sx * w, sy * h, sz * dd));
      // 斜めの補強（横の面）
      for (const sx of [-1, 1]) { const L = Math.hypot(p.h, p.d) - t; const b = add(mesh(boxGeo(t * 0.6, t * 0.6, L), Mt.steel, sx * w, 0, 0)); b.rotation.x = Math.atan2(p.h, p.d); }
      break;
    }
    case 'panel': add(bevelBox(p.w, p.t, p.d, Math.min(0.03, p.t / 3), paint)); break;
    case 'wedge': add(mesh(wedgeGeo(p.w, p.h, p.d), paint)); break;
    case 'curve': add(mesh(arcGeo(p.r, p.a, p.w, p.t, PARTS.curve.box(p)[1]), paint)); break;
    case 'pillar': {
      if (p.shape === 'square') add(mesh(boxGeo(p.dia, p.l, p.dia), paint));
      else add(mesh(cyl(p.dia / 2, p.l, p.shape === 'hex' ? 6 : 22), paint));
      for (const s of [-1, 1]) add(mesh(p.shape === 'square' ? boxGeo(p.dia * 1.12, 0.05, p.dia * 1.12) : cyl(p.dia * 0.56, 0.05, p.shape === 'hex' ? 6 : 22), Mt.dark, 0, s * (p.l / 2 - 0.025), 0));
      break;
    }
    case 'dome': {
      add(mesh(new THREE.SphereGeometry(p.r, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), paint, 0, -p.r / 2, 0));
      add(mesh(cyl(p.r * 1.02, 0.05, 28), Mt.dark, 0, -p.r / 2 + 0.025, 0));
      break;
    }
    case 'canopy': {
      const g = add(mesh(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), Mt.glass, 0, -p.r * 0.5, 0));
      g.scale.set(p.r * 0.8, p.r, p.r * 1.2); g.castShadow = false;
      add(mesh(new THREE.TorusGeometry(1, 0.04 / p.r, 6, 28), Mt.dark, 0, -p.r * 0.5, 0)).scale.set(p.r * 0.8, p.r * 1.2, 1);
      root.children[1].rotation.x = Math.PI / 2;
      add(mesh(boxGeo(0.05, p.r * 0.9, p.r * 0.05), Mt.dark, 0, -p.r * 0.05, 0)).rotation.x = 0;
      break;
    }
    case 'light': {
      add(mesh(boxGeo(p.r * 2, p.r * 0.6, p.r * 2), Mt.dark, 0, -p.r * 0.2, 0));
      add(mesh(cyl(p.r * 0.75, p.r * 0.4, 18), Mt.glowWhite, 0, p.r * 0.25, 0));
      anim.light = true;
      break;
    }
    case 'antenna': {
      add(mesh(cyl(0.025, p.l, 8), Mt.steel));
      add(mesh(new THREE.SphereGeometry(0.05, 10, 8), Mt.glowRed, 0, p.l / 2, 0));
      add(mesh(cyl(0.06, 0.08, 10), Mt.dark, 0, -p.l / 2 + 0.04, 0));
      break;
    }
    // ---------------- 関節
    case 'hinge': {
      add(mesh(boxGeo(0.9, 0.22, 0.9), Mt.dark, 0, -0.29, 0));
      for (const x of [-0.32, 0.32]) add(mesh(boxGeo(0.16, 0.32, 0.5), Mt.dark, x, -0.12, 0));
      add(mesh(cyl(0.13, 0.95, 16), Mt.steel)).rotation.z = Math.PI / 2;
      top = new THREE.Group();
      top.add(mesh(boxGeo(0.8, 0.2, 0.8), paint, 0, 0.3, 0));
      top.add(mesh(boxGeo(0.46, 0.32, 0.42), paint, 0, 0.12, 0));
      top.add(mesh(cyl(0.05, 0.98, 10), Mt.glowCyan)).rotation.z = Math.PI / 2;
      break;
    }
    case 'turntable': {
      add(mesh(cyl(0.5, 0.22, 32), Mt.dark, 0, -0.125, 0));
      top = new THREE.Group();
      top.add(mesh(cyl(0.45, 0.22, 32), paint, 0, 0.125, 0));
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, b = mesh(boxGeo(0.08, 0.24, 0.12), Mt.dark, Math.cos(a) * 0.42, 0.125, Math.sin(a) * 0.42); b.rotation.y = -a; top.add(b); }
      top.add(mesh(new THREE.TorusGeometry(0.47, 0.015, 6, 40), Mt.glowCyan, 0, 0.01, 0)).rotation.x = Math.PI / 2;
      break;
    }
    case 'piston': {
      add(mesh(boxGeo(0.66, 0.48, 0.66), Mt.dark, 0, -0.25, 0));
      add(mesh(cyl(0.24, 0.1, 20), Mt.steel, 0, 0.03, 0));
      top = new THREE.Group();
      top.add(mesh(boxGeo(0.7, 0.2, 0.7), paint, 0, 0.4, 0));
      const rod = mesh(cyl(0.11, 1, 16), Mt.steel, 0, 0.15, 0);
      rod.scale.y = 0.3; top.add(rod);
      anim.rod = rod;
      break;
    }
    // ---------------- 足まわり
    case 'wheel': {
      add(mesh(boxGeo(0.36, 0.06, 0.36), Mt.dark, 0, -p.w / 2 - 0.03, 0));
      const piv = new THREE.Group(); piv.position.y = 0.03; add(piv);
      const steer = new THREE.Group(); piv.add(steer);
      const spin = new THREE.Group(); steer.add(spin);
      spin.add(mesh(cyl(p.r, p.w, 28), Mt.rubber));
      spin.children[0].geometry.attributes.uv.array.forEach((_, i, a) => { if (i % 2 === 0) a[i] *= Math.round(p.r * 8); });
      spin.add(mesh(cyl(p.r * 0.62, p.w + 0.02, 20), paint));
      spin.add(mesh(cyl(p.r * 0.2, p.w + 0.06, 6), Mt.steel));
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; spin.add(mesh(boxGeo(p.r * 0.12, p.w + 0.04, p.r * 0.12), Mt.dark, Math.cos(a) * p.r * 0.42, 0, Math.sin(a) * p.r * 0.42)); }
      anim.wheel = { piv, steer, spin };
      break;
    }
    case 'tread': {
      const belt = add(mesh(stadiumGeo(p.l, p.hgt, 0.5), Mt.rubber));
      belt.material = Mt.rubber.clone(); belt.material.map = Mt.tread.clone(); belt.material.map.needsUpdate = true;
      belt.material.map.repeat.set(1, p.l * 1.2);
      add(mesh(boxGeo(p.hgt * 0.6, 0.06, p.l - p.hgt * 0.6), paint, 0, 0.27, 0));
      const n = Math.max(2, Math.round(p.l / 0.9));
      const wheels = [];
      for (let i = 0; i < n; i++) { const z = -p.l / 2 + p.hgt / 2 + (i / (n - 1)) * (p.l - p.hgt); const w = mesh(cyl(p.hgt * 0.36, 0.52, 14), Mt.dark, 0, 0, z); wheels.push(w); add(w); }
      anim.tread = { map: belt.material.map, wheels, l: p.l };
      break;
    }
    case 'leg': {
      const T = p.th, hum = p.style === 'human';
      add(bevelBox(0.6 * T, 0.4, 0.6 * T, 0.05, paint));
      const hip = new THREE.Group(); hip.position.y = 0.2; add(hip);
      const thigh = new THREE.Group(); hip.add(thigh);
      const a = p.len * 0.5, b = p.len * 0.55;
      if (hum) {
        // 人型: 太もも・ひざ当て・すね（装甲）・足首・足
        thigh.add(bevelBox(0.3 * T, a * 0.92, 0.34 * T, 0.03, paint)).position.y = a / 2;
        thigh.add(mesh(cyl(0.13 * T, 0.42 * T, 14), Mt.steel)).rotation.z = Math.PI / 2;
        const shin = new THREE.Group(); shin.position.y = a; thigh.add(shin);
        shin.add(mesh(cyl(0.15 * T, 0.36 * T, 14), Mt.dark)).rotation.z = Math.PI / 2;
        shin.add(bevelBox(0.24 * T, 0.2, 0.14 * T, 0.03, paint)).position.set(0, 0.05, 0.16 * T);
        shin.add(bevelBox(0.34 * T, b * 0.9, 0.38 * T, 0.04, paint)).position.y = b * 0.52;
        shin.add(mesh(boxGeo(0.36 * T, b * 0.25, 0.06), Mt.dark, 0, b * 0.75, -0.2 * T));
        const foot = new THREE.Group(); foot.position.y = b; shin.add(foot);
        foot.add(mesh(cyl(0.1 * T, 0.3 * T, 10), Mt.dark)).rotation.z = Math.PI / 2;
        foot.add(bevelBox(0.36 * T, 0.14, 0.62 * T, 0.03, paint)).position.set(0, 0.07, 0.08 * T);
        foot.add(mesh(boxGeo(0.3 * T, 0.06, 0.2 * T), Mt.dark, 0, 0.14, 0.3 * T));
        anim.leg = { hip, thigh, shin, foot, a, b, phase: 0, hum };
      } else {
        thigh.add(mesh(boxGeo(0.26 * T, a, 0.3 * T), paint, 0, a / 2, 0));
        thigh.add(mesh(cyl(0.12 * T, 0.4 * T, 12), Mt.steel, 0, 0, 0)).rotation.z = Math.PI / 2;
        const shin = new THREE.Group(); shin.position.y = a; thigh.add(shin);
        shin.add(mesh(cyl(0.14 * T, 0.36 * T, 12), Mt.dark)).rotation.z = Math.PI / 2;
        shin.add(mesh(boxGeo(0.2 * T, b, 0.22 * T), Mt.dark, 0, b / 2, 0));
        shin.add(mesh(cyl(0.06 * T, b * 0.8, 8), Mt.steel, 0.12 * T, b / 2, 0));
        const foot = new THREE.Group(); foot.position.y = b; shin.add(foot);
        foot.add(mesh(boxGeo(0.36 * T, 0.12, 0.5 * T), paint, 0, 0.06, 0.04));
        anim.leg = { hip, thigh, shin, foot, a, b, phase: 0 };
      }
      break;
    }
    case 'hover': {
      add(mesh(cyl(0.45, 0.2, 28), Mt.dark, 0, -0.05, 0));
      add(mesh(new THREE.TorusGeometry(0.33, 0.04, 8, 32), Mt.glowCyan, 0, 0.08, 0)).rotation.x = Math.PI / 2;
      add(mesh(cyl(0.2, 0.06, 20), Mt.steel, 0, 0.1, 0));
      const glow = mesh(cyl(0.38, 1.0, 24, 0.12), Mt.hoverGlow, 0, 0.6, 0); glow.castShadow = false; glow.receiveShadow = false; add(glow);
      anim.hover = glow;
      break;
    }
    // ---------------- 飛行
    case 'thruster': {
      const s = p.size;
      add(mesh(cyl(0.3 * s, 0.5 * s, 18), paint, 0, -0.2 * s, 0));
      add(mesh(cyl(0.3 * s, 0.4 * s, 18, 0.2 * s), Mt.gun, 0, 0.25 * s, 0));
      add(mesh(new THREE.TorusGeometry(0.29 * s, 0.03 * s, 6, 20), Mt.glowOrange, 0, 0.44 * s, 0)).rotation.x = Math.PI / 2;
      const fl = new THREE.Group(); fl.position.y = 0.45 * s; add(fl);
      const f1 = mesh(new THREE.ConeGeometry(0.24 * s, 1.4 * s, 14, 1, true), Mt.flame, 0, 0.7 * s, 0); f1.rotation.x = Math.PI; f1.castShadow = false;
      const f2 = mesh(new THREE.ConeGeometry(0.14 * s, 0.8 * s, 12, 1, true), Mt.flameBlue, 0, 0.4 * s, 0); f2.rotation.x = Math.PI; f2.castShadow = false;
      fl.add(f1, f2); fl.visible = false;
      anim.flame = fl;
      break;
    }
    case 'prop': {
      add(mesh(cyl(0.2, 0.3, 16), Mt.dark, 0, -0.05, 0));
      const spin = new THREE.Group(); spin.position.y = 0.12; add(spin);
      spin.add(mesh(new THREE.ConeGeometry(0.14, 0.25, 14), paint, 0, 0.1, 0));
      for (let i = 0; i < 3; i++) { const bl = mesh(boxGeo(p.r * 0.9, 0.03, 0.2), Mt.gun, 0, 0, 0); bl.geometry.translate(p.r * 0.5, 0, 0); bl.rotation.y = (i / 3) * Math.PI * 2; bl.rotation.x = 0.25; spin.add(bl); }
      anim.prop = spin;
      break;
    }
    case 'wing': case 'flap': {
      const piv = new THREE.Group(); add(piv);
      piv.add(mesh(airfoilGeo(p.span, p.chord, 0.06), paint));
      piv.add(mesh(boxGeo(0.02, p.span * 0.98, 0.05), Mt.dark, 0.07, 0, -p.chord * 0.3));
      if (part.t === 'flap') { piv.children[0].material = paint; anim.flap = piv; }
      add(mesh(boxGeo(0.16, 0.06, p.chord * 0.6), Mt.dark, 0, -p.span / 2 + 0.03, 0));
      break;
    }
    case 'gyro': {
      add(mesh(boxGeo(0.8, 0.2, 0.8), Mt.dark, 0, -0.2, 0));
      const g1 = new THREE.Group(); g1.position.y = 0.1; add(g1);
      g1.add(mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 30), paint));
      const g2 = new THREE.Group(); g1.add(g2);
      g2.add(mesh(new THREE.TorusGeometry(0.22, 0.03, 8, 26), Mt.steel)).rotation.y = Math.PI / 2;
      g2.add(mesh(new THREE.SphereGeometry(0.1, 14, 10), Mt.glowCyan));
      anim.gyro = [g1, g2];
      break;
    }
    // ---------------- 武器
    case 't_mg': case 't_cannon': case 't_laser': case 't_missile': {
      const big = part.t === 't_cannon' ? 1.25 : part.t === 't_missile' ? 1.15 : 1;
      add(mesh(cyl(0.42 * big, 0.16, 24), Mt.dark, 0, -0.27 * big, 0));
      const yaw = new THREE.Group(); yaw.position.y = -0.1 * big; add(yaw);
      yaw.add(mesh(cyl(0.36 * big, 0.14, 20), Mt.gun, 0, 0, 0));
      const pitch = new THREE.Group(); pitch.position.y = PARTS[part.t].muzzle[1] + 0.1 * big; yaw.add(pitch);
      for (const s of [-1, 1]) yaw.add(mesh(boxGeo(0.08, 0.42 * big, 0.4 * big), paint, s * 0.3 * big, 0.2 * big, 0));
      if (part.t === 't_mg') {
        pitch.add(mesh(boxGeo(0.44, 0.3, 0.55), paint, 0, 0, 0));
        for (const s of [-1, 1]) { const b = mesh(cyl(0.045, 0.7, 10), Mt.gun, s * 0.1, 0, 0.55); b.rotation.x = Math.PI / 2; pitch.add(b); }
        pitch.add(mesh(boxGeo(0.18, 0.18, 0.3), Mt.dark, 0.3, -0.04, -0.05));
      } else if (part.t === 't_cannon') {
        pitch.add(mesh(boxGeo(0.62, 0.42, 0.75), paint, 0, 0, 0));
        const b = mesh(cyl(0.1, 1.25, 16), Mt.gun, 0, 0, 0.9); b.rotation.x = Math.PI / 2; pitch.add(b);
        const mb = mesh(cyl(0.15, 0.22, 16), Mt.dark, 0, 0, 1.45); mb.rotation.x = Math.PI / 2; pitch.add(mb);
        pitch.add(mesh(boxGeo(0.5, 0.08, 0.5), Mt.dark, 0, 0.25, -0.1));
      } else if (part.t === 't_laser') {
        pitch.add(mesh(boxGeo(0.4, 0.32, 0.5), paint, 0, 0, 0));
        const b = mesh(cyl(0.09, 0.8, 14), Mt.steel, 0, 0, 0.55); b.rotation.x = Math.PI / 2; pitch.add(b);
        for (let i = 0; i < 3; i++) { const r = mesh(new THREE.TorusGeometry(0.12, 0.025, 6, 16), Mt.glowCyan, 0, 0, 0.35 + i * 0.18); pitch.add(r); }
        const lens = mesh(cyl(0.07, 0.04, 14), Mt.glowCyan, 0, 0, 0.96); lens.rotation.x = Math.PI / 2; pitch.add(lens);
      } else {
        pitch.add(mesh(boxGeo(0.8, 0.5, 0.7), paint, 0, 0, 0));
        for (let i = 0; i < 6; i++) { const x = -0.24 + (i % 3) * 0.24, y = i < 3 ? 0.1 : -0.12; const h = mesh(cyl(0.08, 0.04, 12), Mt.glowRed, x, y, 0.36); h.rotation.x = Math.PI / 2; pitch.add(h); }
      }
      anim.turret = { yaw, pitch };
      break;
    }
    case 'f_mg': {
      add(bevelBox(0.44, 0.44, 0.7, 0.04, paint)).position.z = -0.2;
      const b = add(mesh(cyl(0.05, 0.6, 10), Mt.gun, 0, 0.05, 0.35)); b.rotation.x = Math.PI / 2;
      add(mesh(boxGeo(0.12, 0.12, 0.22), Mt.dark, 0.18, 0.15, -0.2));
      break;
    }
    case 'f_beam': {
      add(bevelBox(0.3, 0.36, 0.9, 0.03, paint)).position.set(0, 0, -0.35);
      add(mesh(boxGeo(0.12, 0.26, 0.16), Mt.dark, 0, -0.26, -0.45)).rotation.x = -0.25;
      const b = add(mesh(cyl(0.06, 0.8, 12), Mt.gun, 0, 0.04, 0.45)); b.rotation.x = Math.PI / 2;
      add(mesh(boxGeo(0.1, 0.12, 0.32), Mt.dark, 0, 0.23, -0.3));
      add(mesh(cyl(0.045, 0.08, 10), Mt.glowPink, 0, 0.23, -0.12)).rotation.x = Math.PI / 2;
      break;
    }
    case 'saber': {
      add(mesh(cyl(0.07, 0.4, 12), Mt.steel, 0, 0, 0)).rotation.x = Math.PI / 2;
      add(mesh(cyl(0.085, 0.06, 12), Mt.dark, 0, 0, 0.16)).rotation.x = Math.PI / 2;
      const blade = new THREE.Group(); blade.position.z = 0.22; add(blade);
      const core = mesh(cyl(0.05, p.len, 10), Mt.saberCore, 0, 0, p.len / 2); core.rotation.x = Math.PI / 2; core.castShadow = false; blade.add(core);
      const glow = mesh(cyl(0.12, p.len + 0.1, 12), Mt.saberGlow, 0, 0, p.len / 2); glow.rotation.x = Math.PI / 2; glow.castShadow = false; glow.receiveShadow = false; blade.add(glow);
      blade.visible = false;
      anim.blade = blade;
      break;
    }
    case 'f_cannon': {
      add(bevelBox(0.64, 0.64, 1, 0.05, paint)).position.z = -0.4;
      const b = add(mesh(cyl(0.12, 1, 16), Mt.gun, 0, 0, 0.45)); b.rotation.x = Math.PI / 2;
      const mb = add(mesh(cyl(0.17, 0.18, 16), Mt.dark, 0, 0, 0.88)); mb.rotation.x = Math.PI / 2;
      break;
    }
    case 'rocket': {
      add(mesh(boxGeo(0.7, 0.6, 1.2), paint));
      for (let i = 0; i < 4; i++) { const h = add(mesh(cyl(0.11, 0.04, 12), Mt.dark, -0.16 + (i % 2) * 0.32, i < 2 ? 0.13 : -0.13, 0.61)); h.rotation.x = Math.PI / 2; }
      for (let i = 0; i < 4; i++) { const h = add(mesh(new THREE.ConeGeometry(0.07, 0.12, 10), Mt.glowRed, -0.16 + (i % 2) * 0.32, i < 2 ? 0.13 : -0.13, 0.55)); h.rotation.x = Math.PI / 2; }
      break;
    }
    case 'flamer': {
      const t = add(mesh(cyl(0.22, 0.6, 16), paint, 0, 0, -0.2)); t.rotation.x = Math.PI / 2;
      const n = add(mesh(cyl(0.06, 0.55, 10, 0.1), Mt.gun, 0, 0.05, 0.3)); n.rotation.x = Math.PI / 2;
      add(mesh(new THREE.SphereGeometry(0.04, 8, 6), Mt.glowOrange, 0, 0.05, 0.58));
      break;
    }
    case 'drill': {
      add(mesh(boxGeo(0.6, 0.6, 0.3), paint, 0, 0, -p.len / 2 + 0.15));
      const spin = new THREE.Group(); spin.position.z = -p.len / 2 + 0.3; add(spin);
      const c = mesh(new THREE.ConeGeometry(0.27, p.len - 0.3, 18, 6), Mt.steel, 0, 0, (p.len - 0.3) / 2); c.rotation.x = Math.PI / 2; spin.add(c);
      for (let i = 0; i < 3; i++) { const r = mesh(new THREE.TorusGeometry(0.2 - i * 0.05, 0.025, 6, 16), Mt.gun, 0, 0, 0.15 + i * (p.len - 0.3) * 0.25); spin.add(r); }
      anim.spinZ = spin;
      break;
    }
    case 'saw': {
      add(mesh(boxGeo(0.24, 0.3, 0.3), Mt.dark));
      const spin = new THREE.Group(); add(spin);
      const disc = mesh(cyl(p.r, 0.05, 36), Mt.steel); disc.rotation.z = Math.PI / 2; spin.add(disc);
      const n = Math.round(p.r * 26);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; const t2 = mesh(boxGeo(0.06, 0.1, 0.08), Mt.gun, 0, Math.cos(a) * p.r, Math.sin(a) * p.r); t2.rotation.x = -a; spin.add(t2); }
      spin.add(mesh(cyl(0.1, 0.12, 12), paint)).rotation.z = Math.PI / 2;
      anim.spinX = spin;
      break;
    }
    case 'shield': {
      add(mesh(boxGeo(0.8, 0.3, 0.8), Mt.dark, 0, -0.25, 0));
      add(mesh(new THREE.SphereGeometry(0.28, 20, 14), Mt.glowCyan, 0, 0.12, 0));
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; const r = mesh(boxGeo(0.08, 0.5, 0.08), paint, Math.cos(a) * 0.32, 0.05, Math.sin(a) * 0.32); add(r); }
      anim.shield = true;
      break;
    }
    case 'repair': {
      add(bevelBox(0.8, 0.5, 0.8, 0.04, paint)).position.y = -0.05;
      add(mesh(boxGeo(0.4, 0.04, 0.12), Mt.glowGreen, 0, 0.22, 0));
      add(mesh(boxGeo(0.12, 0.04, 0.4), Mt.glowGreen, 0, 0.22, 0));
      break;
    }
    default: add(mesh(boxGeo(...d.box(p).map((x) => x * 2)), paint));
  }
  if ((part.t === 'hinge' || part.t === 'turntable') && p.size !== 1) {
    // 関節は形をそのまま拡大縮小（top は物理で動くので、子の大きさで合わせる）
    for (const g of [root, top]) if (g) for (const c of g.children) { c.position.multiplyScalar(p.size); c.scale.multiplyScalar(p.size); }
  }
  root.traverse((o) => { o.userData.part = true; });
  if (top) top.traverse((o) => { o.userData.part = true; });
  return { root, top, anim };
}
