// 裏武器屋: 看板と、買ったときだけ開く駐車場の床。機体は店頭に並べず、地下から昇ってくる
// 床は開くまで駐車場そのもの（境目なし）。開くときは同じアスファルトの板に入れかわり、40cm 沈んでから左右へ引きこまれる
import * as THREE from 'three';
import { MS_SHOPS, MS_LOTS, HATCH as H } from './mslot.js';
import { smoothHeightAt, CURB } from './world.js';
import { clamp } from './noise.js';

const SHOW = 420, DEEP = 34, SINK = 0.4, TS = 1.5, TO = 2.6, TU = 8.5; // 沈む・開く・昇る秒数
const ease = (k) => k * k * (3 - 2 * k);
// 駐車場の面と同じ高さ（districts.js の asphalt と同じ 12m 以内の四角に分けて結ぶ）
function lotGrid(L) {
  const [xa, za, xb, zb] = L.lot, nx = Math.max(1, Math.ceil((xb - xa) / 12)), nz = Math.max(1, Math.ceil((zb - za) / 12)), sx = (xb - xa) / nx, sz = (zb - za) / nz, C = new Map();
  const g = (i, j) => { const k = i * 100 + j; let h = C.get(k); if (h === undefined) C.set(k, h = smoothHeightAt(xa + sx * i, za + sz * j) + CURB + 0.03); return h; };
  const h = (x, z) => { const fx = clamp((x - xa) / sx, 0, nx), fz = clamp((z - za) / sz, 0, nz), i = Math.min(nx - 1, Math.floor(fx)), j = Math.min(nz - 1, Math.floor(fz)), u = fx - i, v = fz - j, a = g(i, j), b = g(i + 1, j), c = g(i + 1, j + 1), d = g(i, j + 1);
    return u >= v ? a + (b - a) * u + (c - b) * v : a + (c - d) * u + (d - a) * v; }; // 三角形の対角線も同じ
  const cuts = (a, b, o, s) => { const r = [a, b]; for (let k = Math.ceil((a - o) / s); o + k * s < b; k++) if (o + k * s > a + 0.01) r.push(o + k * s); for (let v = a + 2; v < b - 0.5; v += 2) r.push(v); return r.sort((p, q) => p - q).filter((v, i, A) => !i || v - A[i - 1] > 0.01); };
  return { h, xs: (a, b) => cuts(a, b, xa, sx), zs: (a, b) => cuts(a, b, za, sz), u: (mid, x) => { const i = Math.floor((mid - xa) / sx); return L.u[0] + (L.u[1] - L.u[0]) * clamp((x - xa) / sx - i, 0, 1); } };
}
export class MsShops {
  constructor(GM) { this.GM = GM; this.t = 0; this.on = new Map(); this.job = null; }
  board() {
    if (this.sg) return this.sg;
    const c = document.createElement('canvas'); c.width = 1024; c.height = 208; const g = c.getContext('2d');
    g.fillStyle = '#0c0e13'; g.fillRect(0, 0, 1024, 208); g.fillStyle = '#b3261e'; g.fillRect(0, 0, 1024, 10); g.fillRect(0, 198, 1024, 10);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#f4efe4'; g.font = '900 150px "Noto Sans JP", sans-serif'; g.fillText('裏武器屋', 512, 108, 960);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return (this.sg = { geo: new THREE.PlaneGeometry(16, 3.25), mat: new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.6 }) });
  }
  // アスファルトの板（x0〜x1）。move(滑らせる量, 上げ下げ): 穴のふちより外へは出さず、地面の傾きにそわせる
  slab(G, x0, x1, z0, z1, mat, side) {
    const X = G.xs(x0, x1), Z = G.zs(z0, z1), P = [], U = [];
    for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) for (const [a, b] of [[0, 0], [1, 1], [1, 0], [0, 0], [0, 1], [1, 1]]) { P.push(X[i + a], 0, Z[j + b]); U.push(G.u((X[i] + X[i + 1]) / 2, X[i + a]), Z[j + b] / 12); }
    const geo = new THREE.BufferGeometry(), pos = new THREE.Float32BufferAttribute(P, 3), base = Float32Array.from(P); geo.setAttribute('position', pos); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.frustumCulled = false; m.renderOrder = -2;
    m.userData.move = (sh, dy) => { for (let i = 0; i < pos.count; i++) { const z = base[i * 3 + 2]; let x = base[i * 3] + sh * side; if (side < 0) x = Math.max(x, x0); else if (side > 0) x = Math.min(x, x1); pos.setXYZ(i, x, G.h(x, z) + dy, z); } pos.needsUpdate = true; };
    m.userData.move(0, 0); geo.computeVertexNormals(); return m;
  }
  open(L) { // 床が開くときだけ作る
    const [x, z] = L.hatch, G = lotGrid(L), g = new THREE.Group(), road = this.GM.M.road, y = G.h(x, z), std = (c, e) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0.2, emissive: e, side: THREE.DoubleSide });
    const mats = [std(0x3a3e45, 0x0c0e12), new THREE.MeshBasicMaterial({ color: 0xffb648 }), new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -40 })];
    const doors = [-1, 1].map((k) => this.slab(G, k < 0 ? x - H : x, k < 0 ? x : x + H, z - H, z + H, road, k)), lift = this.slab(G, x - H, x + H, z - H, z + H, road, 0);
    // 壁（上の辺は地面にそう）
    const P = [], wall = (ax, az, bx, bz, ya, yb, d) => P.push(ax, ya, az, bx, yb, bz, bx, y - d, bz, ax, ya, az, bx, y - d, bz, ax, y - d, az), xs = G.xs(x - H, x + H), zs = G.zs(z - H, z + H);
    for (const k of [-1, 1]) { for (let i = 1; i < xs.length; i++) wall(xs[i - 1], z + k * H, xs[i], z + k * H, G.h(xs[i - 1], z + k * H), G.h(xs[i], z + k * H), DEEP + 1); for (let i = 1; i < zs.length; i++) wall(x + k * H, zs[i - 1], x + k * H, zs[i], G.h(x + k * H, zs[i - 1]), G.h(x + k * H, zs[i]), DEEP + 1); }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); wg.computeVertexNormals(); const w = new THREE.Mesh(wg, mats[0]); w.receiveShadow = true;
    const box = new THREE.BoxGeometry(1, 1, 1), all = [...doors, lift, w];
    for (const k of [-1, 1]) for (let i = 0; i < 4; i++) for (const a of [0, 1]) { const o = new THREE.Mesh(box, mats[1]); o.position.set(x + (a ? 0 : k * (H - 0.05)), y - 5 - i * 7, z + (a ? k * (H - 0.05) : 0)); o.scale.set(a ? H * 1.6 : 0.1, 0.25, a ? 0.1 : H * 1.6); all.push(o); }
    // 地面に穴は開けない: 地下を先に描き、見えないふたで上の地面を描かせない
    const cap = this.slab(G, x - H, x + H, z - H, z + H, mats[2], 0); cap.userData.move(0, 0.01); for (const o of all) { o.renderOrder = -2; g.add(o); } cap.renderOrder = -1; g.add(cap);
    this.GM.scene.add(g);
    return { x, y, z, doors, lift, end: () => { this.GM.scene.remove(g); g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); for (const m of mats) m.dispose(); } };
  }
  // 買った機体を、いちばん近い店の地下から出す。make(x, z, yaw) が機体を作って返す
  deliver(make) {
    const GM = this.GM, p = GM.P.pos; let k = null; for (const [n, o] of this.on) if (Math.hypot(o.L.hatch[0] - p.x, o.L.hatch[1] - p.z) < 130) k = n;
    if (!k) return false;
    if (this.job) this.finish();
    const L = this.on.get(k).L, q = this.open(L), { x, y, z } = q, inside = (o, r) => Math.abs(o.x - x) < r && Math.abs(o.z - z) < r;
    for (const m of GM.police.mechs) if (m.own && m.empty && !m.pilot && inside(m.pos, H + 4)) m.gone = true; // 前に買った機体が乗ったまま
    for (const c of GM.allCars()) if (inside(c.body.pos, H + 2)) { const dx = c.body.pos.x - x, dz = c.body.pos.z - z, l = Math.hypot(dx, dz) || 1; c.body.v.set(dx / l * 14, 5, dz / l * 14); }
    const m = make(x, z, L.yaw + Math.PI); /* 店の前にいる人の方を向く */ m.pos.set(x, y - DEEP, z); m.state = 'walk';
    const J = this.job = { k, q, m, t: 0, s: 0, off: 0 };
    m.rise = (dt) => { // 昇る間も、駐機中と同じ立ち方にする: 地上に立っているものとして姿勢を計算し、高さだけ台に合わせる
      if (!m.ready) return; const h = m.pos.y; m.pos.set(x, y, z); m.update(dt);
      J.off = m.m.root.position.y - y; m.pos.set(x, h, z); m.m.root.position.y = h + J.off;
    };
    GM.faceView(Math.atan2(x - p.x, z - p.z), -0.1); return true;
  }
  layer(m, k) { if (m.m) m.m.root.traverse((o) => { if (o.isMesh) o.renderOrder = k; }); }
  finish() { const { m, q } = this.job; this.job = null; m.pos.y = q.y; m.rise = null; m.state = 'walk'; this.layer(m, 0); q.end(); } // 台は駐車場とぴったり同じ高さで止まるので、消しても見た目は変わらない
  step(dt) {
    const J = this.job, GM = this.GM, { q, m } = J, { x, y, z } = q, A = GM.audio;
    if (m.gone || m.dead || !this.on.has(J.k)) return this.finish();
    if (J.t < TS + TO || m.ready) J.t += dt; // 形を読みこむまでは開いたまま待つ
    if ((J.s -= dt) <= 0 && J.t < TS + TO + TU) { J.s = 0.8; A.servo(q, J.t < TS + TO ? 2.2 : 1.6); GM.camShake(0.12); }
    const s = ease(clamp(J.t / TS, 0, 1)), o = ease(clamp((J.t - TS) / TO, 0, 1)), k = ease(clamp((J.t - TS - TO) / TU, 0, 1)), h = -DEEP * (1 - k);
    if (o < 1 || !J.op) { for (const d of q.doors) { d.userData.move(o * H, -SINK * s); d.visible = o < 1; } J.op = o >= 1; }
    q.lift.position.y = h; m.pos.set(x, y + h, z);
    if (m.ready) { if (!J.lay) { J.lay = true; this.layer(m, -2); } m.m.root.position.y = m.pos.y + J.off; }
    const P = GM.P; if (!P.car && !P.mech && P.pos.y < y + 6) { const dx = P.pos.x - x, dz = P.pos.z - z, r = H + 0.6; if (Math.abs(dx) < r && Math.abs(dz) < r) { if (Math.abs(dx) > Math.abs(dz)) P.pos.x = x + Math.sign(dx) * r; else P.pos.z = z + Math.sign(dz) * r; } } // 穴の上に立たせない
    if (k >= 1) { this.finish(); A.servo(q, 2.4); GM.camShake(0.3); }
  }
  update(dt) {
    if (this.job) this.step(dt);
    if ((this.t -= dt) > 0) return; this.t = 0.5;
    const GM = this.GM, p = GM.camera.position;
    for (const s of MS_SHOPS) {
      const k = s.c.join(','), L = MS_LOTS.get(k), near = !!L && !!GM.chunks.get(...s.c) && Math.hypot(L.sign[0] - p.x, L.sign[2] - p.z) < SHOW, q = this.on.get(k);
      if (near && !q) { const S = this.board(), m = new THREE.Mesh(S.geo, S.mat); m.position.set(...L.sign); m.rotation.y = L.yaw; GM.scene.add(m); this.on.set(k, { L, m }); } else if (!near && q) { GM.scene.remove(q.m); this.on.delete(k); }
    }
    if (this.sg) this.sg.mat.emissiveIntensity = 0.15 + GM.night * 0.75;
  }
}
