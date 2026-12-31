// チートでしか出せない「おもちゃ」: 置く物（ジャンプ台・トランポリン・加速板・人間大砲・巨大サイコロ・ボウリング・ドミノ・積み木）、
// 出来事（花火・隕石・竜巻・ブラックホール・車の雨・お金の雨）、モード（爆発する弾・はずむ車・ふわふわ・ジェットパック・手を上げろ・車ジャンプ）、
// 乗り物の特別な操作（消防車の放水・UFO の牽引ビーム・ロケットカーの噴射）。
// ジャンプ台などの面は world.js の groundHooks（車・物）と floorHooks（人）に足すので、車輪も人もその上を走れる。
// オンライン: 置く物・出来事はみんなの画面で同じ場所に出す（cx）。爆発・車・落とし物・砲弾は netsync.js がもともと配る
import * as THREE from 'three';
import { groundHooks, floorHooks, groundInfo, heightAt } from './world.js';
import { Body } from './physics.js';
import { clamp } from './noise.js';
import { RIDES } from './aircraft.js';

const V = THREE.Vector3;
const TAU = Math.PI * 2;
const _v = new V(), _w = new V(), _d = new V(), _col = new THREE.Color();
// 決まった乱数（オンラインで同じ形にする）
function rng(seed) { let s = (seed >>> 0) || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
const boxInertia = (m, x, y, z) => new V(m / 3 * (y * y + z * z), m / 3 * (x * x + z * z), m / 3 * (x * x + y * y));
const COLORS = [[3, 0.4, 0.3], [0.4, 2.6, 0.6], [0.5, 1, 3.2], [3, 2.4, 0.3], [2.6, 0.5, 2.8], [0.4, 2.6, 2.8], [3, 3, 3], [3, 1.2, 0.2]];

const MAX_EV = { hanabi: 8, tornado: 3, hole: 3, kuubaku: 3, carrain: 1, money: 4 }, ROCKS = 14; // 同時に起こす出来事の数・1 秒に降らせる隕石の数（画面が重いときは減らして、あとに回す）
export class Toys {
  constructor(GM, ctx) {
    this.GM = GM; this.ctx = ctx;
    this.objs = [];     // 置いた物
    this.events = []; this.wait = []; this.rocks = 0; this.rockT = 1;   // 出来事
    this.surfs = [];    // 面（ジャンプ台・トランポリン）
    this.falling = [];  // 空から落ちてくるお金
    this.serial = 0;
    const GI = { h: 0, surf: 1, onRoad: false, roadM: 99, u: 0, wild: 0, nx: 0, ny: 1, nz: 0 };
    groundHooks.push((x, z, y, normal) => {
      const s = this.surfAt(x, z, y, 2.5);
      if (!s) return null;
      const g = groundInfo(x, z, false);
      if (g.h >= s.h) return null;
      GI.h = s.h; GI.u = g.u;
      if (normal) { GI.nx = s.nx; GI.ny = s.ny; GI.nz = s.nz; } else { GI.nx = 0; GI.ny = 1; GI.nz = 0; }
      return GI;
    });
    floorHooks.push((x, z, y) => { const s = this.surfAt(x, z, y, 0.8); return s && s.h > heightAt(x, z) ? s.h : null; });
    this.mats = {
      ramp: new THREE.MeshStandardMaterial({ color: 0xf08a1c, roughness: 0.6, metalness: 0.2 }),
      stripe: new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.5 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x7c828a, roughness: 0.35, metalness: 0.8 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.85 }),
      blue: new THREE.MeshStandardMaterial({ color: 0x2a6df0, roughness: 0.5 }),
      boost: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.2, 3), toneMapped: false }),
      white: new THREE.MeshStandardMaterial({ color: 0xfafaf7, roughness: 0.35 }),
      red: new THREE.MeshStandardMaterial({ color: 0xd8262a, roughness: 0.45 }),
      wood: new THREE.MeshStandardMaterial({ color: 0xb98a52, roughness: 0.8 }),
      hole: new THREE.MeshBasicMaterial({ color: 0x000000 }),
      ring: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.3, 0.4), toneMapped: false, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      meteor: new THREE.MeshStandardMaterial({ color: 0x3a2a22, roughness: 0.95, emissive: 0xff5a10, emissiveIntensity: 0.8 }),
      twister: new THREE.MeshBasicMaterial({ color: 0x9a9690, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }),
    };
  }

  // ---------------------------------------------------------------- 面
  surfAt(x, z, y, below) {
    for (const s of this.surfs) {
      const dx = x - s.x, dz = z - s.z;
      if (dx * dx + dz * dz > s.r2) continue;
      const lz = dx * s.fx + dz * s.fz, lx = dx * s.fz - dz * s.fx;
      if (Math.abs(lx) > s.w / 2 || lz < -s.back || lz > s.L) continue;
      const h = s.h0 + Math.max(0, lz) * s.slope;
      if (y !== undefined && y < h - below) continue;
      return { h, nx: s.nx, ny: s.ny, nz: s.nz };
    }
    return null;
  }
  addSurf(x, z, yaw, w, L, h0, slope, back = 0) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw), il = 1 / Math.hypot(slope, 1);
    const s = { x, z, fx, fz, w, L, h0, slope, back, r2: (L + back + w) ** 2, nx: -slope * fx * il, ny: il, nz: -slope * fz * il };
    this.surfs.push(s);
    return s;
  }

  // ---------------------------------------------------------------- 置く物
  place(o) {
    this.objs.push(o);
    // 多すぎると重いので古い物から片づける（動く箱は合わせて 120 個まで）
    const nb = () => this.objs.reduce((n, x) => n + (x.bodies ? x.bodies.length : 0), 0);
    while (this.objs.length > 40 || (this.objs.length > 1 && nb() > 120)) this.removeObj(this.objs[0]);
    return o;
  }
  removeObj(o) {
    const GM = this.GM;
    if (o.grp) GM.scene.remove(o.grp);
    for (const b of o.bodies || []) GM.world.remove(b.body);
    for (const b of o.bodies || []) GM.scene.remove(b.mesh);
    if (o.surf) { const i = this.surfs.indexOf(o.surf); if (i >= 0) this.surfs.splice(i, 1); }
    const i = this.objs.indexOf(o); if (i >= 0) this.objs.splice(i, 1);
  }
  clear() { this.wait.length = 0; this.rocks = 0; while (this.objs.length) this.removeObj(this.objs[0]); for (const e of this.events) if (e.end) e.end(true); this.events.length = 0; }
  mesh(parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  }
  group(x, y, z, yaw) { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw; this.GM.scene.add(g); return g; }

  // ジャンプ台（大きさ k: 1 ふつう・2 メガ）
  ramp(x, z, yaw, mega) {
    const w = mega ? 9 : 5, L = mega ? 42 : 10, ang = mega ? 0.44 : 0.3, slope = Math.tan(ang);
    const h0 = heightAt(x, z) - 0.05;
    const g = this.group(x, h0, z, yaw), M = this.mats;
    const t = 0.5, len = L / Math.cos(ang);
    const deck = this.mesh(g, new THREE.BoxGeometry(w, t, len), M.ramp, 0, L / 2 * slope - t / 2 / Math.cos(ang), L / 2, -ang);
    for (let i = 0; i < (mega ? 9 : 3); i++) this.mesh(deck, new THREE.BoxGeometry(w * 0.7, 0.02, 0.5), M.stripe, 0, t / 2 + 0.01, -len / 2 + (i + 0.7) * len / (mega ? 9.5 : 3.6));
    // 支え
    const n = mega ? 7 : 1;
    for (let i = 1; i <= n; i++) {
      const lz = L * i / n - 0.6, hh = lz * slope;
      for (const s of [1, -1]) this.mesh(g, new THREE.BoxGeometry(0.35, hh, 0.35), M.steel, s * (w / 2 - 0.3), hh / 2, lz);
      if (mega) this.mesh(g, new THREE.BoxGeometry(w - 0.4, 0.25, 0.25), M.steel, 0, hh * 0.5, lz);
    }
    if (mega) for (const s of [1, -1]) this.mesh(g, new THREE.BoxGeometry(0.12, 1.1, len), M.stripe, s * (w / 2 + 0.06), L / 2 * slope + 0.3, L / 2, -ang); // 手すり
    const surf = this.addSurf(x, z, yaw, w, L, h0, slope);
    return this.place({ kind: 'ramp', grp: g, surf });
  }
  // トランポリン（乗ると高く跳ねる。車も）
  trampoline(x, z, yaw) {
    const h0 = heightAt(x, z), top = h0 + 0.9, R = 3.6, g = this.group(x, h0, z, yaw), M = this.mats;
    this.mesh(g, new THREE.CylinderGeometry(R, R, 0.06, 36), M.dark, 0, 0.88, 0);
    this.mesh(g, new THREE.TorusGeometry(R + 0.15, 0.18, 8, 40), M.blue, 0, 0.9, 0, Math.PI / 2);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; this.mesh(g, new THREE.CylinderGeometry(0.07, 0.07, 0.9, 6), M.steel, Math.cos(a) * (R + 0.1), 0.45, Math.sin(a) * (R + 0.1)); }
    const surf = this.addSurf(x - Math.sin(yaw) * R, z - Math.cos(yaw) * R, yaw, R * 2, R * 2, top, 0);
    return this.place({ kind: 'tramp', grp: g, surf, x, z, top, R, cool: 0 });
  }
  // 加速板（上を通った車が一気に加速）
  booster(x, z, yaw) {
    const h0 = heightAt(x, z), g = this.group(x, h0 + 0.03, z, yaw), M = this.mats;
    this.mesh(g, new THREE.BoxGeometry(4, 0.06, 8), M.dark, 0, 0, 0);
    for (let i = 0; i < 4; i++) for (const s of [1, -1]) this.mesh(g, new THREE.BoxGeometry(1.7, 0.03, 0.35), M.boost, s * 0.75, 0.04, -2.6 + i * 1.7, 0, s * 0.6);
    return this.place({ kind: 'boost', grp: g, x, z, fx: Math.sin(yaw), fz: Math.cos(yaw), cool: new Map() });
  }
  // 人間大砲（入ると空へ飛ばされる。車も）
  cannon(x, z, yaw) {
    const h0 = heightAt(x, z), g = this.group(x, h0, z, yaw), M = this.mats;
    const ang = 0.85;
    this.mesh(g, new THREE.BoxGeometry(2.6, 0.9, 3.2), M.red, 0, 0.45, 0);
    for (const s of [1, -1]) this.mesh(g, new THREE.CylinderGeometry(0.9, 0.9, 0.3, 20), M.dark, s * 1.45, 0.9, 0, 0, 0, Math.PI / 2);
    const barrel = new THREE.Group(); barrel.position.set(0, 1.2, -0.4); barrel.rotation.x = -ang; g.add(barrel);
    this.mesh(barrel, new THREE.CylinderGeometry(0.9, 1.05, 5, 24).translate(0, 2.5, 0), M.blue, 0, 0, 0);
    this.mesh(barrel, new THREE.TorusGeometry(0.95, 0.12, 8, 24), M.stripe, 0, 5, 0, Math.PI / 2);
    this.mesh(barrel, new THREE.CircleGeometry(0.85, 20), M.hole, 0, 5.02, 0, -Math.PI / 2);
    const dir = new V(0, Math.sin(ang), Math.cos(ang)).applyAxisAngle(new V(0, 1, 0), yaw);
    const mz = new V(0, 1.2 + Math.cos(ang) * 5, -0.4 + Math.sin(ang) * 5).applyAxisAngle(new V(0, 1, 0), yaw).add(new V(x, h0, z));
    return this.place({ kind: 'cannon', grp: g, x, z, h0, dir, mz, cool: 0 });
  }
  // 動く箱（サイコロ・ピン・ドミノ・積み木）
  dyn(o, x, y, z, yaw, hx, hy, hz, mass, mesh, opt = {}) {
    const GM = this.GM;
    const body = new Body({ mass, shapes: [{ c: new V(0, 0, 0), h: new V(hx, hy, hz) }], inertia: boxInertia(mass, hx, hy, hz), friction: opt.mu ?? 0.6, restitution: opt.e ?? 0.15, canSleep: true, kind: 'prop' });
    body.setPose(new V(x, y, z), new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), yaw));
    GM.world.add(body);
    if (opt.sleep) { body.sleeping = true; }
    GM.scene.add(mesh);
    (o.bodies || (o.bodies = [])).push({ body, mesh });
    return body;
  }
  dice(x, z, yaw) {
    const o = { kind: 'dice' }, s = 1.6, M = this.mats;
    const m = new THREE.Mesh(new THREE.BoxGeometry(s * 2, s * 2, s * 2), M.white); m.castShadow = m.receiveShadow = true;
    const pip = new THREE.CylinderGeometry(0.28, 0.28, 0.06, 14);
    const face = (n, ax, sign) => {
      const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[n];
      for (const [a, b] of P) {
        const d = new THREE.Mesh(pip, n === 1 ? M.red : M.dark);
        const u = a * 0.75, v = b * 0.75;
        if (ax === 'y') { d.position.set(u, sign * s, v); }
        else if (ax === 'x') { d.position.set(sign * s, u, v); d.rotation.z = Math.PI / 2; }
        else { d.position.set(u, v, sign * s); d.rotation.x = Math.PI / 2; }
        m.add(d);
      }
    };
    face(1, 'y', 1); face(6, 'y', -1); face(2, 'x', 1); face(5, 'x', -1); face(3, 'z', 1); face(4, 'z', -1);
    this.dyn(o, x, heightAt(x, z) + s + 0.4, z, yaw, s, s, s, 900, m, { e: 0.35 });
    return this.place(o);
  }
  pins(x, z, yaw) {
    const o = { kind: 'pins' }, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx;
    const geo = new THREE.CylinderGeometry(0.16, 0.3, 2.2, 12), M = this.mats;
    let k = 0;
    for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) {
      const off = (i - row / 2) * 1.4, d = row * 1.25;
      const px = x + fx * d + rx * off, pz = z + fz * d + rz * off;
      const m = new THREE.Mesh(geo, M.white); m.castShadow = true;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.215, 0.14, 12), M.red); band.position.y = 0.55; m.add(band);
      this.dyn(o, px, heightAt(px, pz) + 1.12, pz, 0, 0.26, 1.1, 0.26, 45, m, { e: 0.3, sleep: true }); k++;
    }
    return this.place(o);
  }
  domino(x, z, yaw, seed) {
    const o = { kind: 'domino' }, r = rng(seed), M = this.mats;
    const geo = new THREE.BoxGeometry(1.8, 3.2, 0.4);
    let a = yaw, px = x, pz = z;
    const bend = (r() - 0.5) * 0.12;
    for (let i = 0; i < 32; i++) {
      const col = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(i / 32, 0.75, 0.5), roughness: 0.5 });
      const m = new THREE.Mesh(geo, col); m.castShadow = m.receiveShadow = true;
      this.dyn(o, px, heightAt(px, pz) + 1.61, pz, a, 0.9, 1.6, 0.2, 220, m, { e: 0.05, mu: 0.5, sleep: true });
      a += bend * Math.sin(i * 0.25); px += Math.sin(a) * 1.9; pz += Math.cos(a) * 1.9;
    }
    return this.place(o);
  }
  tower(x, z, yaw) {
    const o = { kind: 'tower' }, s = 0.7, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx, M = this.mats;
    const geo = new THREE.BoxGeometry(s * 2, s * 2, s * 2), y0 = heightAt(x, z);
    for (let lv = 0; lv < 5; lv++) {
      const n = 6 - lv;
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * s * 2.02;
        const px = x + rx * off, pz = z + rz * off;
        const m = new THREE.Mesh(geo, lv % 2 ? M.wood : M.ramp); m.castShadow = m.receiveShadow = true;
        this.dyn(o, px, y0 + s + lv * s * 2.0 + 0.01, pz, yaw, s, s, s, 60, m, { mu: 0.7, e: 0.05, sleep: true });
      }
    }
    void fx; void fz;
    return this.place(o);
  }

  // ---------------------------------------------------------------- 出来事
  // 花火（遠くの空に 25 秒）
  fireworks(x, z, seed) {
    const r = rng(seed), GM = this.GM;
    const shells = [];
    const e = { t: 0, next: 0, dur: 25, update: (dt) => {
      e.t += dt; e.next -= dt;
      if (e.t < e.dur && e.next <= 0) {
        e.next = 0.35 + r() * 0.5;
        const a = r() * TAU, d = 30 + r() * 70;
        shells.push({ p: new V(x + Math.cos(a) * d, heightAt(x, z) + 2, z + Math.sin(a) * d), v: new V((r() - 0.5) * 6, 48 + r() * 22, (r() - 0.5) * 6), t: 0, fuse: 1.6 + r() * 0.7, c: COLORS[Math.floor(r() * COLORS.length)], c2: COLORS[Math.floor(r() * COLORS.length)], kind: Math.floor(r() * 3) });
      }
      const fx = GM.effects;
      for (let i = shells.length - 1; i >= 0; i--) {
        const s = shells[i]; s.t += dt; s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt);
        fx.glow.emit(s.p.x, s.p.y, s.p.z, 0, -2, 0, 0.35, 0.6, 0.1, 3, 2, 1, 0.8, 1, 0);
        if (s.t >= s.fuse) {
          shells.splice(i, 1);
          const n = 70;
          for (let k = 0; k < n; k++) {
            const u = r() * 2 - 1, ph = r() * TAU, q = Math.sqrt(1 - u * u), sp = s.kind === 1 ? 26 : 16 + r() * 8;
            const c = k % 2 && s.kind === 2 ? s.c2 : s.c;
            fx.glow.emit(s.p.x, s.p.y, s.p.z, q * Math.cos(ph) * sp, u * sp, q * Math.sin(ph) * sp, 1.6 + r() * 0.6, 1.6, 0.3, c[0], c[1], c[2], 1, 1.3, -3);
          }
          if (s.p.distanceTo(GM.camera.position) < 600) GM.audio.cannon(s.p);
        }
      }
      return e.t < e.dur || shells.length > 0;
    } };
    this.events.push(e);
  }
  // 隕石（20 秒。まわりに落ちて爆発。砲弾のしくみで飛ばす＝オンラインでも見える）
  rock() {
    const GM = this.GM, r = Math.random, fp = GM.focusPos();
    const a = r() * TAU, d = 30 + r() * 150, tx = fp.x + Math.cos(a) * d, tz = fp.z + Math.sin(a) * d, ty = heightAt(tx, tz);
    const from = new V(tx + (r() - 0.5) * 200, ty + 260, tz + (r() - 0.5) * 200);
    const v = new V(tx, ty, tz).sub(from).normalize().multiplyScalar(140);
    GM.police.addShell(from, v, { g: 0, r: 10, dmg: 1200, byPlayer: false, meteor: true, pow: 1.4, snd: '', life: 6 });
  }
  meteors(x, z, seed) {
    const r = rng(seed);
    const e = { t: 0, next: 0, update: (dt) => {
      e.t += dt; e.next -= dt;
      if (e.next <= 0 && e.t < 20) {
        e.next = 0.5 + r() * 0.6;
        this.rocks++;
      }
      return e.t < 20;
    } };
    void x; void z;
    this.events.push(e);
  }
  // 空爆: 戦闘機が低く飛んできて、(x, z) のまわりの通り道に爆弾を 12 発落とす。爆弾は呼んだ人の画面だけ（弾と爆発はオンラインで配られる）
  airstrike(x, z, yaw, remote) {
    const GM = this.GM, M = RIDES.jet.buildModel(0x55606c), grp = M.group;
    grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    for (const f of M.flames) { f.visible = true; f.scale.set(1.15, 1.15, 3.6); }
    M.flameMat.opacity = 0.85; M.flameMat.color.setRGB(2, 1.1, 1.1); M.gear.visible = false;
    grp.quaternion.setFromAxisAngle(_v.set(0, 1, 0), yaw);
    const fx = Math.sin(yaw), fz = Math.cos(yaw), alt = heightAt(x, z) + 110, sp = 150;
    GM.scene.add(grp);
    let along = -800, dropped = 0, heard = false;
    const e = { update: (dt) => {
      along += sp * dt;
      const px = x + fx * along, pz = z + fz * along;
      grp.position.set(px, alt + Math.sin(along * 0.004) * 4, pz);
      if (!heard && along > -360) { heard = true; GM.audio.boost(grp.position, 3); }
      // 横へ 25m/s・下へ 8m/s で落とす（4 秒で 100m 先に落ちる）→ 落ちる所が (x, z) の前後 90m に並ぶ
      while (!remote && dropped < 12 && along >= -190 + dropped * 15) {
        dropped++;
        GM.police.addShell(new V(px, alt - 1.6, pz), new V(fx * 25, -8, fz * 25), { g: 9.8, r: 9, dmg: 950, byPlayer: true, rocket: true, snd: '', life: 12, pow: 1.2 });
      }
      return along < 900;
    }, end: () => { GM.scene.remove(grp); grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); } };
    this.events.push(e);
  }
  // 竜巻（40 秒。決まった道すじで動き、近くの車・物・人を巻き上げる）
  tornado(x, z, seed) {
    const r = rng(seed), GM = this.GM, M = this.mats;
    const g = new THREE.Group(); GM.scene.add(g);
    const parts = [];
    for (let i = 0; i < 14; i++) {
      const y = i * 6, rad = 3 + i * 1.6;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rad + 1.6, rad, 6.2, 20, 1, true), M.twister); m.position.y = y + 3; g.add(m); parts.push(m);
    }
    const p0 = r() * TAU, p1 = r() * TAU;
    const pos = new V();
    const at = (t) => pos.set(x + Math.sin(t * 0.13 + p0) * 45 + Math.sin(t * 0.31) * 12, 0, z + Math.cos(t * 0.11 + p1) * 45);
    const e = { t: 0, update: (dt) => {
      e.t += dt;
      at(e.t); pos.y = heightAt(pos.x, pos.z);
      const grow = clamp(e.t / 3, 0, 1) * clamp((40 - e.t) / 3, 0, 1);
      g.position.copy(pos); g.scale.set(grow, grow, grow);
      parts.forEach((m, i) => { m.rotation.y += dt * (3 + i * 0.25); m.position.x = Math.sin(e.t * 2 + i * 0.5) * i * 0.35; });
      const fx = GM.effects;
      for (let k = 0; k < 4; k++) { const a = r() * TAU, rr = 2 + r() * 8; fx.smoke.emit(pos.x + Math.cos(a) * rr, pos.y + r() * 4, pos.z + Math.sin(a) * rr, -Math.sin(a) * 18, 8 + r() * 10, Math.cos(a) * 18, 2.2, 2, 6, 0.55, 0.52, 0.48, 0.5 * grow, 0.4, 0); }
      if (grow < 0.2) return e.t < 40;
      // 巻き上げる（自分の画面のものだけ。ほかの人の物は持ち主の画面で同じ竜巻が動かす）
      for (const b of GM.world.bodies) {
        if (b.kinematic) continue;
        const dx = b.pos.x - pos.x, dz = b.pos.z - pos.z, d = Math.hypot(dx, dz);
        if (d > 26 || b.pos.y - pos.y > 90) continue;
        const f = (1 - d / 26) * grow, ux = dx / (d || 1), uz = dz / (d || 1);
        b.v.x += (-uz * 30 - ux * 9) * f * dt; b.v.z += (ux * 30 - uz * 9) * f * dt; b.v.y += (b.pos.y - pos.y < 55 ? 22 : 4) * f * dt;
        b.w.y += 3 * f * dt;
        if (b.sleeping) b.wake();
      }
      for (const p of GM.peds.list) {
        if (p.state === 'dead') continue;
        const d = Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z);
        if (d < 10 && Math.random() < dt * 2) GM.peds.hurt(p, 4, { byPlayer: false, dir: _d.set(p.pos.x - pos.x, 0, p.pos.z - pos.z).normalize(), knock: 4 });
      }
      const P = GM.P;
      if (!P.car && !P.dead) {
        const d = Math.hypot(P.pos.x - pos.x, P.pos.z - pos.z);
        if (d < 12) { const f = (1 - d / 12) * grow; P.vel.y = Math.max(P.vel.y, 10 * f); P.vel.x += -(P.pos.z - pos.z) / (d || 1) * 20 * f * dt; P.vel.z += (P.pos.x - pos.x) / (d || 1) * 20 * f * dt; P.onGround = false; P.softT = 6; }
      }
      return e.t < 40;
    }, end: () => { GM.scene.remove(g); g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); } };
    this.events.push(e);
  }
  // ブラックホール（14 秒。まわりの物を吸いこみ、最後に吐き出す。建物は近い所から順にはがれて吸いこまれ、支えを失えば崩れる）
  blackhole(x, z, remote) {
    const GM = this.GM, M = this.mats;
    const c = new V(x, heightAt(x, z) + 26, z);
    const g = new THREE.Group(); g.position.copy(c); GM.scene.add(g);
    const core = new THREE.Mesh(new THREE.SphereGeometry(4, 24, 16), M.hole); g.add(core);
    const disk = new THREE.Mesh(new THREE.RingGeometry(5, 13, 48), M.ring); disk.rotation.x = Math.PI / 2 - 0.35; g.add(disk);
    const disk2 = new THREE.Mesh(new THREE.RingGeometry(4.2, 6, 48), M.ring); disk2.rotation.x = -0.2; g.add(disk2);
    // はがれた壁のかけら（渦を巻きながら穴へ落ちる）
    const N = 140, im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), M.rubble || (M.rubble = new THREE.MeshStandardMaterial({ color: 0xb4aea4, roughness: 0.95 })), N), bits = [], O = new THREE.Object3D();
    im.count = 0; im.frustumCulled = false; im.castShadow = false; GM.scene.add(im); let tear = 0;
    const rip = (reach) => { // 穴から見て最初に当たる壁を 1 か所はがす
      const a = Math.random() * TAU, y = -0.95 + Math.random() * 1.35, h = Math.sqrt(Math.max(0, 1 - y * y));
      const q = new V(c.x + Math.cos(a) * h * reach, c.y + y * reach, c.z + Math.sin(a) * h * reach), t = GM.segHit(c.x, c.y, c.z, q.x, q.y, q.z, 0);
      if (!(t < 0.999)) return false;
      q.lerpVectors(c, q, Math.max(0, t)); if (q.y < heightAt(q.x, q.z) + 0.8) return false; // 地面
      const R = 6 - 2.5 * clamp(q.distanceTo(c) / 60, 0, 1);
      if (!remote && !GM.wreck.raze(q, R, { byPlayer: false, quiet: true })) return false; // ほかの人の画面には wreck が同じ壊れ方を送る
      for (let i = 0; i < 9 && bits.length < N; i++) bits.push({ p: new V(q.x + (Math.random() - 0.5) * R, q.y + (Math.random() - 0.5) * R, q.z + (Math.random() - 0.5) * R), v: new V((Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6), s: 0.4 + Math.random() * 1.3, a: Math.random() * 6, w: (Math.random() - 0.5) * 8 });
      return true;
    };
    const e = { t: 0, update: (dt) => {
      e.t += dt;
      const k = clamp(e.t / 2, 0, 1);
      g.scale.setScalar(0.2 + 0.8 * k);
      disk.rotation.z += dt * 2.5; disk2.rotation.z -= dt * 4;
      const fx = GM.effects;
      for (let i = 0; i < 6; i++) { const a = Math.random() * TAU, rr = 14 + Math.random() * 20; fx.glow.emit(c.x + Math.cos(a) * rr, c.y + (Math.random() - 0.5) * 4, c.z + Math.sin(a) * rr, -Math.cos(a) * rr * 0.9 - Math.sin(a) * 10, 0, -Math.sin(a) * rr * 0.9 + Math.cos(a) * 10, 1, 0.8, 0.1, 3, 1.4, 0.5, 0.8, 0.2, 0); }
      for (const b of GM.world.bodies) {
        if (b.kinematic) continue;
        _v.subVectors(c, b.pos); const d = _v.length();
        if (d > 130 || d < 0.1) continue;
        const f = Math.min(40, 2600 / (d * d + 40)) * k; if (b.sleeping && f < 2) continue; // 遠くに停まっている車は、摩擦に負けて動かないので起こさない（軽量化）
        b.v.addScaledVector(_v.multiplyScalar(1 / d), f * dt * 3);
        if (d < 7) b.v.multiplyScalar(0.9);
        if (b.sleeping) b.wake();
      }
      if (e.t > 1.5 && e.t < 13 && dt > 0 && (tear -= dt) <= 0 && GM.wreck.falls.length + GM.wreck.wait.size < 6) { // 落ちている塊が多いあいだは休む（軽量化）
        tear = 0.24; const reach = 16 + 44 * clamp((e.t - 1.5) / 9, 0, 1); for (let i = 0; i < 5; i++) if (rip(reach)) break; }
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i]; _v.subVectors(c, b.p); const d = _v.length() || 1; _v.multiplyScalar(1 / d);
        if (d < 4) { bits.splice(i, 1); continue; }
        b.v.addScaledVector(_v, 45 * dt); b.v.x += -_v.z * 14 * dt; b.v.z += _v.x * 14 * dt; b.v.multiplyScalar(Math.exp(-0.9 * dt)); // 横へも引いて渦にする
        b.p.addScaledVector(b.v, dt); b.a += b.w * dt;
      }
      bits.forEach((b, i) => { O.position.copy(b.p); O.rotation.set(b.a, b.a * 0.7, 0); O.scale.set(b.s, b.s * 0.7, b.s * 0.9).multiplyScalar(clamp(b.p.distanceTo(c) / 12, 0.2, 1)); O.updateMatrix(); im.setMatrixAt(i, O.matrix); });
      im.count = bits.length; im.instanceMatrix.needsUpdate = true;
      const P = GM.P;
      if (!P.car && !P.dead) {
        _v.subVectors(c, P.pos); const d = _v.length();
        if (d < 70) { P.vel.addScaledVector(_v.normalize(), (1 - d / 70) * 30 * dt); P.onGround = false; P.softT = 6; }
      }
      if (e.t >= 14) {
        if (!remote) GM.boom(c.clone(), 18, false, 1.2);
        for (const b of GM.world.bodies) { if (b.kinematic) continue; _v.subVectors(b.pos, c); const d = _v.length(); if (d < 60) { b.v.addScaledVector(_v.normalize(), 35 * (1 - d / 60)); if (b.sleeping) b.wake(); } }
        return false;
      }
      return true;
    }, end: () => { GM.scene.remove(g, im); im.geometry.dispose(); im.dispose(); g.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); } };
    this.events.push(e);
  }
  // 車の雨（まわりの空から車が降ってくる）
  carRain() {
    const GM = this.GM, fp = GM.focusPos(), types = ['sedan', 'hatch', 'suv', 'coupe', 'muscle', 'pickup', 'van', 'taxi', 'kart', 'furo', 'sofa'];
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * TAU, d = 14 + Math.random() * 55, x = fp.x + Math.cos(a) * d, z = fp.z + Math.sin(a) * d;
      const c = this.ctx.makeCar(types[Math.floor(Math.random() * types.length)], x, z, Math.random() * TAU);
      if (!c) continue;
      const b = c.body;
      b.setPose(new V(x, heightAt(x, z) + 35 + Math.random() * 50, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 3, Math.random() * 6, Math.random() * 3)));
      b.v.set(0, -5, 0); b.w.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3);
    }
  }
  // お金の雨
  moneyRain() {
    const GM = this.GM, fp = GM.focusPos();
    let n = 0;
    const e = { t: 0, next: 0, update: (dt) => {
      e.t += dt; e.next -= dt;
      if (e.next <= 0 && n < 36) {
        e.next = 0.15; n++;
        const a = Math.random() * TAU, d = Math.random() * 16, x = fp.x + Math.cos(a) * d, z = fp.z + Math.sin(a) * d;
        GM.peds.drop(new V(x, heightAt(x, z), z), [100, 200, 500, 1000, 2000][Math.floor(Math.random() * 5)], 'cash');
        const dr = GM.peds.drops[GM.peds.drops.length - 1];
        if (dr) { const y = dr.m.position.y; dr.m.position.y += 25 + Math.random() * 15; this.falling.push({ m: dr.m, y, vy: 0 }); }
      }
      return n < 36;
    } };
    this.events.push(e);
  }

  // ---------------------------------------------------------------- 毎フレーム
  update(dt) {
    const GM = this.GM, P = GM.P, C = GM.cheats;
    if (P.softT > 0) P.softT -= dt;
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i];
      let go = false;
      try { go = e.update(dt); } catch (err) { console.warn(err); }
      if (!go) { if (e.end) e.end(); this.events.splice(i, 1); }
    }
    if (this.wait.length) for (const code in MAX_EV) if (this.events.filter((e) => e.kind === code).length < MAX_EV[code]) { const i = this.wait.findIndex((w) => w[0] === code); if (i >= 0) this.run(...this.wait.splice(i, 1)[0]); }
    this.rockT = Math.min(1, this.rockT + Math.min(dt * ROCKS, 0.3) * clamp((0.05 - dt) / 0.025, 0.12, 1)); if (this.rocks > 0 && this.rockT >= 1) { this.rockT -= 1; this.rocks--; this.rock(); }
    // 落ちてくるお金
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i]; f.vy -= 9.8 * dt; f.m.position.y += f.vy * dt;
      if (f.m.position.y <= f.y || !f.m.parent) { f.m.position.y = f.y; this.falling.splice(i, 1); }
    }
    // 動く箱の見た目
    for (const o of this.objs) if (o.bodies) for (const { body, mesh } of o.bodies) { mesh.position.copy(body.pos); mesh.quaternion.copy(body.q); }
    const cars = GM.allCars();
    for (const o of this.objs) {
      if (o.kind === 'tramp') {
        o.cool -= dt;
        if (!P.car && !P.dead && P.vel.y <= 0.5 && Math.hypot(P.pos.x - o.x, P.pos.z - o.z) < o.R && Math.abs(P.pos.y - o.top) < 0.35) {
          P.vel.y = C.jump ? 30 : 19; P.onGround = false; P.softT = 8; GM.beep(520); setTimeout(() => GM.beep(780), 90);
        }
        for (const b of GM.world.bodies) {
          if (b.kinematic || b.v.y > 2 || Math.hypot(b.pos.x - o.x, b.pos.z - o.z) > o.R || b.min.y - o.top > 0.6 || b.pos.y < o.top - 1) continue;
          b.v.y = 15; if (b.sleeping) b.wake(); GM.beep(420);
        }
      } else if (o.kind === 'boost') {
        for (const c of cars) {
          const b = c.body, dx = b.pos.x - o.x, dz = b.pos.z - o.z;
          const lz = dx * o.fx + dz * o.fz, lx = dx * o.fz - dz * o.fx;
          if (Math.abs(lz) > 4.5 || Math.abs(lx) > 2.5 || b.pos.y - heightAt(b.pos.x, b.pos.z) > 3) continue;
          const t = o.cool.get(c) || 0; if (GM.time - t < 1) continue;
          o.cool.set(c, GM.time);
          const along = b.v.x * o.fx + b.v.z * o.fz, want = Math.max(along + 25, 55);
          b.v.x += o.fx * (want - along); b.v.z += o.fz * (want - along);
          GM.audio.boost(b.pos, 0.8);
          if (c === P.car) GM.camShake(0.5);
        }
      } else if (o.kind === 'cannon') {
        o.cool -= dt;
        if (o.cool > 0) continue;
        const shoot = (set) => { o.cool = 2; set(); GM.audio.cannon(o.mz); GM.effects.explode(o.mz, o.dir.clone().multiplyScalar(5)); GM.camShake(0.6); };
        if (!P.car && !P.dead && Math.hypot(P.pos.x - o.x, P.pos.z - o.z) < 2 && P.pos.y < o.h0 + 2.5) {
          shoot(() => { P.pos.copy(o.mz); P.vel.copy(o.dir).multiplyScalar(C.jump ? 55 : 40); P.onGround = false; P.softT = 12; });
          GM.toast(this.ctx.touch ? '空中で「パラシュート」を開こう' : '空中で Space でパラシュート', 3);
          continue;
        }
        for (const c of cars) {
          const b = c.body;
          if (Math.hypot(b.pos.x - o.x, b.pos.z - o.z) > 2.6 || b.pos.y > o.h0 + 4) continue;
          shoot(() => { b.setPose(o.mz.clone().addScaledVector(o.dir, 2), b.q); b.v.copy(o.dir).multiplyScalar(36); b.w.set(0, 0, 0); if (b.sleeping) b.wake(); });
          break;
        }
      }
    }
    // モード
    if (C.boyon) for (const c of cars) { const b = c.body; if (b._e0 === undefined) b._e0 = b.restitution; b.restitution = 0.9; }
    else if (this._boyon) for (const c of cars) { const b = c.body; if (b._e0 !== undefined) { b.restitution = b._e0; delete b._e0; } }
    this._boyon = C.boyon;
    GM.world.gravK = C.fuwa ? 0.18 : 1;
    if (C.teage) for (const p of GM.peds.list) if ((p.state === 'walk' || p.state === 'wait' || p.state === 'cross' || p.state === 'hands' || p.state === 'idle') && (p.pos.x - P.pos.x) ** 2 + (p.pos.z - P.pos.z) ** 2 < 120 * 120) { p.state = 'hands'; p.timer = 1; }
    // 乗っている乗り物
    const c = P.car;
    if (c && !c.exploded) {
      if (c.spec.rocket) {
        const S = c.spec, lv = S.rocket === true ? 1 : S.rocket, b = c.body, f = b.ax[2];
        const on = c.throttle > 0.3 && !c.engineDead && !((c.input.down || 0) > 0.1 && !((c.input.up || 0) > 0.1)); // バック・ブレーキ中は噴かない
        const sp = b.v.length(), fade = S.rocketV ? clamp(1 - sp / S.rocketV, 0, 1) : 1;
        c.rocketOn = on ? c.throttle : 0; // オンライン: ほかの人の画面にも炎を出す（net.js）
        this.rocketFx(c, on ? c.throttle : 0, dt);
        if (on) b.v.addScaledVector(f, (S.rocketT || 11) * c.throttle * fade * dt);
        if (lv >= 4) {
          if (lv >= 5) this.omegaSweep(c, sp);
          // 音速（340 m/s = 1224 km/h）の手前 300 m/s をこえた: 衝撃波（オメガは マッハ 1〜8 ごと）
          const mach = lv >= 5 ? Math.floor(sp / 340) : 0;
          if (lv >= 5 && mach > (c.mach || 0)) { c.mach = mach; c.boomed = false; }
          else if (lv >= 5 && sp < (c.mach || 0) * 340 - 60) c.mach = Math.floor(sp / 340);
          if (sp > 300 && !c.boomed) {
            c.boomed = true;
            GM.camShake(0.7); GM.audio.explosion && GM.audio.explosion(b.pos);
            for (let k = 0; k < 40; k++) { const a = (k / 40) * Math.PI * 2; GM.effects.glow.emit(b.pos.x, b.pos.y + 0.8, b.pos.z, Math.cos(a) * 40 + b.v.x * 0.3, Math.sin(a) * 40 * Math.abs(f.x) + (Math.random() - 0.5) * 4, Math.sin(a) * 40 * Math.abs(f.z) + b.v.z * 0.3, 0.5, 2, 4, 2.5, 2.5, 3, 0.7, 1, 0); }
            GM.toast && GM.toast(lv >= 5 && c.mach >= 2 ? `マッハ ${c.mach}！` : '音速の壁をこえた！', 1.5);
          } else if (sp < 260) c.boomed = false;
          this.novaRam(c, dt);
        }
        if (lv >= 2) this.rocketAir(c, dt, lv, sp);
      }
      if (C.carjump && this.ctx.key('KeyJ') && !this.jumpHeld) {
        const b = c.body; if (c.air ? c.alt < 1.5 : (c.wheels || []).some((w) => w.contact)) { b.v.y += 10; b.w.x += (Math.random() - 0.5) * 0.4; GM.audio.boost(b.pos, 0.5); }
      }
      this.jumpHeld = !!(c && this.ctx.key('KeyJ'));
    }
    // UFO のビーム（離したら消える）
    for (const r of GM.rides ? GM.rides.list : []) if (r.ufo && r !== c && r.beamOn > 0) r.beamOn = Math.max(0, r.beamOn - dt * 3);
    // ほかの人（オンライン）の UFO・ロケットの炎はそのまま
  }
  // ロケットの炎と光の粒（見た目だけ）。thr: 0 で消える。ほかの人の車（net.js / networld.js）にも使う
  rocketFx(c, thr, dt) {
    const GM = this.GM, S = c.spec, lv = S.rocket === true ? 1 : S.rocket, b = c.body, f = b.ax[2], M = c.model;
    const sp = b.v.length(), fade = S.rocketV ? clamp(1 - sp / S.rocketV, 0, 1) : 1, on = thr > 0.05;
    const fls = M.flames || (M.flame ? [M.flame] : []);
    for (const fl of fls) {
      if (!on) fl.scale.setScalar(0.01);
      else if (lv > 1) fl.scale.set(1, 1, (0.85 + Math.random() * 0.3) * (0.5 + 0.6 * thr * Math.max(0.35, fade))); // 速くなると炎は短く
      else fl.scale.setScalar(0.8 + Math.random() * 0.4);
    }
    if (on && b.pos.distanceToSquared(GM.camera.position) < 400 * 400) {
      for (let i = 0; i < fls.length; i++) {
        fls[i].getWorldPosition(_w);
        // emit(位置, 速さ, 寿命, 大きさ 始め→終わり, 色 rgb, 不透明度)
        if (lv >= 4) { _col.setHSL((GM.time * 0.6 + i * 0.12) % 1, 1, 0.55); GM.effects.glow.emit(_w.x - f.x * 2.2, _w.y, _w.z - f.z * 2.2, -f.x * 30 + b.v.x, (Math.random() - 0.5) * 2, -f.z * 30 + b.v.z, 0.3, 1.2, 0.3, _col.r * 4, _col.g * 4, _col.b * 4, 0.9, 1, 0); }
        else if (lv === 3) GM.effects.glow.emit(_w.x - f.x * 2, _w.y, _w.z - f.z * 2, -f.x * 26 + b.v.x, (Math.random() - 0.5) * 2, -f.z * 26 + b.v.z, 0.25, 1.1, 0.25, 2.6, 0.6, 3.5, 0.9, 1, 0);
        else if (lv === 2) GM.effects.glow.emit(_w.x - f.x * 1.8, _w.y, _w.z - f.z * 1.8, -f.x * 22 + b.v.x, (Math.random() - 0.5) * 2, -f.z * 22 + b.v.z, 0.25, 1, 0.2, 0.5, 1.4, 3.5, 0.9, 1, 0);
        else GM.effects.glow.emit(_w.x - f.x * 1.5, _w.y, _w.z - f.z * 1.5, -f.x * 20 + b.v.x, (Math.random() - 0.5) * 2, -f.z * 20 + b.v.z, 0.25, 1, 0.2, 3, 1.3, 0.3, 0.9, 1, 0);
      }
      if (fls.length && Math.random() < 0.3) GM.effects.smoke.emit(_w.x - f.x * 3, _w.y, _w.z - f.z * 3, -f.x * 6, 1, -f.z * 6, 1.6, 0.6, 3, 0.5, 0.5, 0.52, 0.4, 0.6, 0.3);
    }
    if (lv >= 4) {
      if (M.flameMat) M.flameMat.color.setHSL((GM.time * 0.6) % 1, 1, 0.55).multiplyScalar(4);
      if (M.halo) M.halo.rotation.z += dt * 2;
    }
  }
  // ロケットカーの上位版: 空中で向きを変える（2）、翼で飛ぶ（3: c.lift で上昇、ブレーキで機首を下げる）
  rocketAir(c, dt, lv, sp) {
    const GM = this.GM, b = c.body, f = b.ax[2], L = b.ax[0], I = c.input, gk = GM.world.gravK ?? 1;
    const ground = (c.wheels || []).some((w) => w.contact);
    const lift = lv >= 3 && c.lift > 0 && !c.engineDead;
    // 飛び立つ: 速いときに上昇を押すと持ち上がる（4 は止まっていても真上に上がる）
    if (lift && lv >= 4) { const m = lv >= 5 ? 8 : 1; b.v.y += (9.81 * gk + 12 * m) * dt; if (b.v.y > 40 * m) b.v.y = 40 * m; if (b.sleeping) b.wake(); }
    else if (lift && sp > 22) { b.v.y += (9.81 * gk + 9) * dt * clamp((sp - 22) / 18, 0, 1); if (b.sleeping) b.wake(); }
    if (ground && !lift) { c.airT = 0; c.flying = false; return; }
    c.airT = (c.airT || 0) + dt;
    c.flying = lv >= 3 && (lift || c.airT > 0.3);
    if (c.airT < 0.15 && !lift) return; // 段差で少し浮いただけ
    const st = I.steer || 0, dn = I.down || 0;
    const pitch = Math.asin(clamp(f.y, -1, 1)), bank = Math.asin(clamp(L.y, -1, 1));
    let pT, yawR, bT, k;
    if (lv >= 3) {
      // 飛行: 上昇で機首を上げる・ブレーキで下げる。旋回は傾けて曲がる
      // 4 以上: 横の速さがゆっくりのときはその場で浮く（ヘリのよう）。真上に上がっている速さは数えない
      const hs = lv >= 4 ? Math.hypot(b.v.x, b.v.z) : sp, hov = lv >= 4 && hs < 25;
      pT = hov ? 0 : lift ? 0.32 : dn > 0.1 ? -0.45 * dn : -0.03; // はなすと水平（少しずつ下がる）
      yawR = -st * (hov ? 1.6 : 1.1); bT = hov ? 0 : st * 0.55; k = 4;
      // 翼: 速いほど重さを支える（滑空）。向いている方へ速度を寄せる
      const wl = clamp((hs - 18) / 40, 0, 1);
      if (lv >= 4 && !lift) {
        // 浮く: 重さをぜんぶ支える。ブレーキで下がる。ゆっくりのときは横の動きを止める
        b.v.y += 9.81 * gk * (dn > 0.1 ? 1 - 0.7 * dn : 1) * dt;
        if (dn <= 0.1) b.v.y *= 1 - 1.5 * dt;
        else if (hov && GM.world.ground) {
          // ブレーキで下りる: 下りる速さに上限。地面が近いとゆっくり（ふわっと着く）
          const al = b.pos.y - GM.world.ground(b.pos.x, b.pos.z, b.pos.y + 2).h;
          const vmin = al < 25 ? -4 - al * 0.4 : lv >= 5 ? -60 : -25;
          if (b.v.y < vmin) b.v.y += (vmin - b.v.y) * Math.min(1, 4 * dt);
        }
        if (hov && c.throttle < 0.3) { b.v.x *= 1 - 1.2 * dt; b.v.z *= 1 - 1.2 * dt; }
      } else if (!lift) b.v.y += 9.81 * gk * 0.85 * wl * dt;
      const vk = 1 - Math.exp(-1.6 * wl * dt), s0 = b.v.length();
      b.v.lerp(_v.copy(f).multiplyScalar(s0), vk);
      if (dn > 0.1 && !lift) b.v.multiplyScalar(1 - 0.15 * dn * dt);
    } else {
      // 空中で向きを変える・水平に戻して車輪から着く
      pT = clamp(pitch, -0.12, 0.12) * 0.5; yawR = -st * 1.4; bT = 0; k = 3;
    }
    _w.set(0, yawR, 0).addScaledVector(L, -(pT - pitch) * k).addScaledVector(f, (bT - bank) * k);
    b.w.lerp(_w, 1 - Math.exp(-5 * dt));
    if (b.sleeping) b.wake();
  }
  // 追いかけるミサイルの目標: 前（照準の向き）の 450m 以内で、向きのずれが小さく近いもの。ジム・ドム・警察を先に
  novaTarget(c, dir) {
    const GM = this.GM, b = c.body;
    let best = null, bs = Infinity;
    const far = c.far || (c.air ? 1500 : 450); // 飛行機から撃つときは遠くまで
    const look = (o, pos, w) => {
      const dx = pos.x - b.pos.x, dy = pos.y - b.pos.y, dz = pos.z - b.pos.z, d = Math.hypot(dx, dy, dz);
      if (d < 8 || d > far) return;
      const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
      if (cos < 0.88) return;
      const sc = d * (2 - cos) * w;
      if (sc < bs) { bs = sc; best = o; }
    };
    for (const m of GM.police.mechs) if (m.ready && !m.dead && !m.gone && m !== GM.P.mech) look(m, m.pos, 0.4);
    for (const x of GM.police.cars) if (!x.exploded && x !== c) look(x, x.body.pos, 0.7);
    for (const x of GM.allCars()) if (!x.exploded && x !== c && !x.cop) look(x, x.body.pos, 1);
    // 警察のヘリ
    const H = GM.police.heli; if (H && !H.down) look(H, H.pos, 0.5);
    // オンライン: ほかのプレイヤーが乗っている飛行機・車（見た目の影）と、ほかの人の画面の警察のヘリ。当たると爆発の知らせで持ち主の画面でも壊れる
    const net = GM.net && GM.net.on ? GM.net : null;
    if (net) {
      for (const r of net.remotes.values()) {
        if (r.car && !r.car.exploded) look(r.car, r.car.body.pos, r.car.air ? 0.35 : 0.6);
        else if (r.st && !r.st.car && !r.st.pass && !r.st.dead && GM.time - r.seen < 3) look(r, r.pos, 0.5); // 歩いているプレイヤー
      }
      if (net.world) for (const x of net.world.ph.values()) if (!x.down) look(x, x.pos, 0.5);
    }
    return best;
  }
  // オメガ・ノヴァ: 1 フレームに 40m 以上進むので、建物・地面をすり抜けないように線で確かめる
  omegaSweep(c, sp) {
    const GM = this.GM, b = c.body, p = c._swp || (c._swp = new V().copy(b.pos));
    if (sp > 40 && GM.segHit) {
      const f = GM.segHit(p.x, p.y + 0.6, p.z, b.pos.x, b.pos.y + 0.6, b.pos.z);
      if (f < 0.999) {
        b.pos.lerpVectors(p, b.pos, Math.max(0, f - 0.04));
        const hit = b.pos.clone();
        b.v.multiplyScalar(0.05); b.w.multiplyScalar(0.2);
        b.updateDerived && b.updateDerived();
        GM.camShake(1); GM.blast && GM.blast(hit, 14, true);
        GM.effects.explosion && GM.effects.explosion(hit);
      }
    }
    if (GM.world.ground) { const gh = GM.world.ground(b.pos.x, b.pos.z, b.pos.y + 50).h; if (b.pos.y < gh + 0.3 && sp > 40) { b.pos.y = gh + 0.6; if (b.v.y < 0) b.v.y = 0; b.updateDerived && b.updateDerived(); } }
    p.copy(b.pos);
  }
  // 体当たり（ノヴァ・インフィニティ）: ぶつかった車・物を吹き飛ばす
  novaRam(c, dt) {
    const GM = this.GM, b = c.body, R = c.spec.geo.L * 0.5 + 2;
    for (const o of GM.world.bodies) {
      if (o === b || o.kinematic || o.mass > 30000) continue;
      const dx = o.pos.x - b.pos.x, dy = o.pos.y - b.pos.y, dz = o.pos.z - b.pos.z;
      if (dx * dx + dy * dy + dz * dz > R * R) continue;
      const rv = (b.v.x - o.v.x) * dx + (b.v.y - o.v.y) * dy + (b.v.z - o.v.z) * dz;
      if (rv <= 0) continue; // 近づいていない
      const d = Math.hypot(dx, dy, dz) || 1, rel = rv / d;
      if (rel < 6 || (o._ramT && GM.time - o._ramT < 0.6)) continue;
      o._ramT = GM.time;
      const k = Math.min(rel * 1.4, 90) * (c.spec.rocket >= 5 ? 3 : 1);
      o.v.x += dx / d * k; o.v.z += dz / d * k; o.v.y += 6 + k * 0.35;
      o.w.x += (Math.random() - 0.5) * 6; o.w.z += (Math.random() - 0.5) * 6;
      if (o.sleeping) o.wake();
      const ov = GM.allCars().find((x) => x.body === o);
      if (ov) { if (ov.ghost) GM.traffic.unghost(ov); GM.hurtCar && GM.hurtCar(ov, rel * 25, true); }
      GM.camShake(0.25);
      for (let q = 0; q < 10; q++) GM.effects.glow.emit(b.pos.x + dx / 2, b.pos.y + dy / 2 + 0.6, b.pos.z + dz / 2, (Math.random() - 0.5) * 14, Math.random() * 8, (Math.random() - 0.5) * 14, 0.35, 1.4, 0.2, 3, 2.6, 1, 0.9, 1, 0);
    }
  }
  // 乗り物の攻撃ボタン（消防車・UFO・ロケットカーのミサイル）
  vehicleFire(c, dt, fire) {
    const GM = this.GM;
    if (c.spec.fire === 'missile' || c.spec.fire === 'homing' || c.spec.fire === 'omega') {
      const omega = c.spec.fire === 'omega', homing = omega || c.spec.fire === 'homing';
      c.misT = (c.misT || 0) - dt;
      if (!fire || c.misT > 0 || c.exploded) return;
      c.misT = homing ? 0.16 : 0.28; c.misSide = -(c.misSide || 1);
      const b = c.body, f = b.ax[2], g = c.spec.geo;
      // 向き: カメラの向き（前を向いているとき）、うしろ向きなら車の前
      const dir = _d.copy(GM.aimRay.d);
      if (dir.dot(f) < 0.35) dir.copy(f);
      dir.normalize();
      const o = _w.copy(b.pos).addScaledVector(b.ax[0], c.misSide * 0.62).addScaledVector(b.ax[1], g.roofH - c.cgH + 0.15).addScaledVector(f, 1.4);
      const home = homing ? this.novaTarget(c, dir) : null;
      // オメガ: 4 発ずつ（少し広げて）・1 発 2 倍 = ノヴァの 8 倍
      for (let q = 0; q < (omega ? 4 : 1); q++) {
        const dq = omega ? dir.clone().add(_d.set((q % 2 ? 1 : -1) * 0.06, (q < 2 ? 1 : -1) * 0.04, 0).applyQuaternion(c.body.q)).normalize() : dir;
        GM.police.addShell(o.clone(), dq.clone().multiplyScalar(homing ? 170 : 150).add(b.v), { from: c, byPlayer: true, g: 0, r: omega ? 12 : homing ? 9 : 8, dmg: omega ? 2200 : homing ? 1100 : 800, rocket: true, snd: 'cannon', life: 5, home, turn: omega ? 7 : 5 });
      }
      for (let k = 0; k < 6; k++) GM.effects.glow.emit(o.x, o.y, o.z, (Math.random() - 0.5) * 4 - dir.x * 8 + b.v.x, (Math.random() - 0.5) * 4 + b.v.y, (Math.random() - 0.5) * 4 - dir.z * 8 + b.v.z, 0.2, 1, 0.5, 2, 1.1, 0.25, 0.9, 1, 0);
      return;
    }
    if (c.ufo) {
      c.beamOn = clamp((c.beamOn || 0) + (fire ? 3 : -3) * dt, 0, 1);
      if (c.beamOn < 0.3) return;
      const u = c.body.pos, uv = c.body.v;
      for (const b of GM.world.bodies) {
        if (b === c.body || b.kinematic) continue;
        const dy = u.y - b.pos.y; if (dy < 2 || dy > 60) continue;
        const R = 4 + dy * 0.12, dx = b.pos.x - u.x, dz = b.pos.z - u.z;
        if (dx * dx + dz * dz > R * R) continue;
        const ty = u.y - 7 - (b.mass > 3000 ? 2 : 0), k = 1 - Math.exp(-2.5 * dt);
        b.v.x += (uv.x - dx * 1.2 - b.v.x) * k; b.v.z += (uv.z - dz * 1.2 - b.v.z) * k; b.v.y += ((ty - b.pos.y) * 1.4 + uv.y - b.v.y) * k + 9.81 * dt * (GM.world.gravK ?? 1);
        b.w.multiplyScalar(0.98); b.w.y += 0.6 * dt;
        if (b.sleeping) b.wake();
      }
      for (const p of GM.peds.list) {
        if (p.state === 'dead') continue;
        const dx = p.pos.x - u.x, dz = p.pos.z - u.z, dy = u.y - p.pos.y;
        if (dy > 2 && dy < 60 && dx * dx + dz * dz < (4 + dy * 0.12) ** 2 && Math.random() < dt) GM.peds.scare(p, u, 9);
      }
      return;
    }
    if (c.spec.fire === 'water') {
      const M = c.model, b = c.body, d = GM.aimRay.d;
      // 放水銃をカメラの向きへ
      const inv = b.q.clone().invert(), ld = _v.copy(d).applyQuaternion(inv);
      M.gun.rotation.y += (Math.atan2(ld.x, ld.z) - M.gun.rotation.y) * (1 - Math.exp(-8 * dt));
      M.nozzle.rotation.x = clamp(-Math.asin(clamp(ld.y, -1, 1)) - 0.08, -0.6, 0.3);
      M.beacon.emissiveIntensity = (GM.time * 3) % 1 < 0.5 ? 4 : 0.2;
      if (!fire) return;
      M.nozzle.updateMatrixWorld(true);
      const o = M.nozzle.localToWorld(_w.set(0, 0, 1.3));
      const dir = new V(0, 0, 1).transformDirection(M.nozzle.matrixWorld);
      dir.y += 0.04; dir.normalize();
      const fx = GM.effects;
      for (let k = 0; k < 7; k++) fx.smoke.emit(o.x, o.y, o.z, dir.x * 34 + (Math.random() - 0.5) * 3 + b.v.x, dir.y * 34 + (Math.random() - 0.5) * 3 + b.v.y, dir.z * 34 + (Math.random() - 0.5) * 3 + b.v.z, 1.1, 0.25, 1.6, 0.75, 0.88, 1, 0.75, 0.4, -9.8);
      // 当たったものを押す（車・物）・人は転ぶ
      for (const ob of GM.world.bodies) {
        if (ob === b || ob.kinematic) continue;
        _v.subVectors(ob.pos, o); const t = _v.dot(dir);
        if (t < 1 || t > 38) continue;
        const drop = 0.5 * 9.8 * (t / 34) ** 2;
        _d.copy(o).addScaledVector(dir, t); _d.y -= drop;
        if (_d.distanceToSquared(ob.pos) > (2.2 + t * 0.05) ** 2) continue;
        ob.v.addScaledVector(dir, 90000 / ob.mass * dt); if (ob.sleeping) ob.wake();
      }
      for (const p of GM.peds.list) {
        if (p.state === 'dead' || p.person.lie > 0.5) continue;
        _v.subVectors(p.pos, o); const t = _v.dot(dir);
        if (t < 1 || t > 38) continue;
        _d.copy(o).addScaledVector(dir, t); _d.y -= 0.5 * 9.8 * (t / 34) ** 2;
        if ((_d.x - p.pos.x) ** 2 + (_d.z - p.pos.z) ** 2 > 2.2 || Math.abs(_d.y - p.pos.y - 1) > 2) continue;
        GM.peds.hurt(p, 0.3, { byPlayer: false, dir: _v.set(dir.x, 0, dir.z).normalize(), knock: 3 });
      }
    }
  }
  // ジェットパック（歩いているとき Space を押し続けると上がる）
  jet(dt, hold) {
    const P = this.GM.P;
    P.softT = Math.max(P.softT || 0, 0.5);
    if (!hold || P.swim) return;
    P.vel.y = Math.min(P.vel.y + 24 * dt, 14); P.onGround = false;
    const fx = this.GM.effects, yaw = P.yaw;
    const bx = P.pos.x - Math.sin(yaw) * 0.3, bz = P.pos.z - Math.cos(yaw) * 0.3;
    for (const s of [1, -1]) fx.glow.emit(bx + Math.cos(yaw) * 0.18 * s, P.pos.y + 0.9, bz - Math.sin(yaw) * 0.18 * s, (Math.random() - 0.5), -9, (Math.random() - 0.5), 0.22, 0.5, 0.1, 3, 1.4, 0.4, 0.9, 1, 0);
    if (Math.random() < 0.3) fx.smoke.emit(bx, P.pos.y + 0.4, bz, 0, -4, 0, 1.2, 0.4, 1.8, 0.6, 0.6, 0.62, 0.35, 0.8, 0.2);
  }

  // ---------------------------------------------------------------- 置く・起こす（チート・オンライン）
  // at: { x, z, yaw, s }。remote: ほかの人のチート（爆発・車・お金は持ち主が配るので、ここでは見た目と自分の物への効き目だけ）
  run(code, at, remote) {
    const cap = MAX_EV[code]; // 重い出来事は同時に起こす数を区切り、残りは順番に起こす
    if (cap && this.events.filter((e) => e.kind === code).length >= cap) { this.wait.push([code, at, remote]); return true; }
    const n = this.events.length, ok = this.start(code, at, remote);
    for (let i = n; i < this.events.length; i++) this.events[i].kind = code;
    return ok;
  }
  start(code, at, remote) {
    const { x, z, yaw, s } = at;
    switch (code) {
      case 'ramp': this.ramp(x, z, yaw, false); break;
      case 'mega': this.ramp(x, z, yaw, true); break;
      case 'tramp': this.trampoline(x, z, yaw); break;
      case 'boost': this.booster(x, z, yaw); break;
      case 'cannon': this.cannon(x, z, yaw); break;
      case 'dice': this.dice(x, z, yaw); break;
      case 'pins': this.pins(x, z, yaw); break;
      case 'domino': this.domino(x, z, yaw, s); break;
      case 'tower': this.tower(x, z, yaw); break;
      case 'hanabi': this.fireworks(x, z, s); break;
      case 'tornado': this.tornado(x, z, s); break;
      case 'hole': this.blackhole(x, z, remote); break;
      case 'clear': this.clear(); break;
      case 'meteor': if (!remote) this.meteors(x, z, s); break;
      case 'kuubaku': this.airstrike(x, z, yaw, remote); break;
      case 'carrain': if (!remote) { this.carRain(); const e = { t: 0, update: (dt) => (e.t += dt) < 2.5 }; this.events.push(e); } break;
      case 'money': if (!remote) this.moneyRain(); break;
      default: return false;
    }
    return true;
  }
  // 自分がチートで起こす（オンラインならみんなへ）
  cast(code, d = 9) {
    const GM = this.GM, P = GM.P;
    const yaw = GM.viewYaw ? GM.viewYaw() : P.car ? Math.atan2(P.car.body.ax[2].x, P.car.body.ax[2].z) : P.yaw; // 向きはカメラの向き
    const fp = P.car ? P.car.body.pos : P.pos; // 位置はプレイヤー基準
    const [u, w] = GM.repAt(d < 15 ? 8 : 26); d += w; // N 回分の入力（RP(N)F）では、重ならないようにずらす
    const at = { x: Math.round((fp.x + Math.sin(yaw) * d + Math.cos(yaw) * u) * 100) / 100, z: Math.round((fp.z + Math.cos(yaw) * d - Math.sin(yaw) * u) * 100) / 100, yaw: Math.round(yaw * 1000) / 1000, s: (Math.random() * 2147483646 + 1) | 0 };
    this.run(code, at, false);
    if (GM.net && GM.net.on) GM.net.out({ t: 'cx', id: GM.net.id, c: code, ...at }, true);
  }
}
