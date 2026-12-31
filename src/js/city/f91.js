// F91（全高 15.2m。チートコードだけで出る隠し機体）。形は f91model.js
// ジムと同じマウス視点の操作で、速い。左クリック: ビームライフル、右クリックで構えて左クリック: ヴェスバー、E: ビームサーベル
// 左腕のビームシールドは正面の攻撃を自動で防ぐ。R: 最大稼働（肩のフィンが開き、残像を出しながら速く動く）
import * as THREE from 'three';
import { groundInfo } from './world.js';
import { clamp } from './noise.js';
import { Mech, mechSwim, swimY, swimBubbles } from './mech.js';
import { aimAssist, leadAim } from './aimassist.js';
import { loadF91Asset, buildF91, setMaxLook, F91_H } from './f91model.js';

const V = THREE.Vector3;
const HP = 7000, GUARD = 10000, MAX_T = 25, MAX_CD = 25;
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _a = new V(), _b = new V(), _c = new V(), _d = new V(), _h = new V(), _m4 = new THREE.Matrix4(), _inv = new THREE.Matrix4();
const VX = 1.6;

// ヴェスバーの位置（k: 0 = 背中、1 = わきの下から前へ）。角度は骨の回転、位置はここ（オンラインの影も同じ式）
export function setVsbr(M, k) {
  for (const [n, s] of [['vsbrL', -1], ['vsbrR', 1]]) {
    const g = M.bones[n], p = g.userData.p0, w = Math.sin(k * Math.PI);
    g.position.set(p.x + s * (VX * k + w * 0.9), p.y - 2.2 * k, p.z - 0.3 * k + w * 0.5);
  }
}

// 残像: 今の姿をそのまま 1 つの形に写して置き、うすれて消える（描く回数は 1 体につき 2 回）
const LIFE = 0.85, NG = 8;
export class Echo {
  constructor(scene, M) {
    this.scene = scene; this.M = M; this.L = []; this.t = 0; this.i = 0; this.hist = []; this.lag = null;
    this.src = []; M.model.traverse((o) => { if (o.isMesh && o.geometry.index && o.material.map && !o.userData.noEcho) this.src.push(o); });
    this.mi = (o) => (o.material === M.finMat ? 1 : M.mats.indexOf(o.material)); // フィンは材質だけ別で、絵は 2 枚目と同じ
    this.src.sort((a, b) => this.mi(a) - this.mi(b));
  }
  make() {
    let nv = 0, ni = 0; for (const o of this.src) { nv += o.geometry.attributes.position.count; ni += o.geometry.index.count; }
    if (!this.uv) {
      this.uv = new Float32Array(nv * 2); this.ix = new Uint16Array(ni); this.gr = [[0, 0], [0, 0]]; let v = 0, i = 0;
      for (const o of this.src) {
        const u = o.geometry.attributes.uv, x = o.geometry.index, g = this.gr[this.mi(o)];
        if (!g[1]) g[0] = i; g[1] += x.count;
        for (let k = 0; k < u.count; k++) { this.uv[(v + k) * 2] = u.getX(k); this.uv[(v + k) * 2 + 1] = u.getY(k); }
        for (let k = 0; k < x.count; k++) this.ix[i + k] = x.getX(k) + v;
        v += u.count; i += x.count;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2)); g.setIndex(new THREE.BufferAttribute(this.ix, 1));
    this.gr.forEach((q, k) => g.addGroup(q[0], q[1], k));
    g.boundingSphere = new THREE.Sphere(new V(0, F91_H / 2, 0), 16);
    const mats = this.M.mats.map((m) => new THREE.MeshBasicMaterial({ map: m.map, color: 0xffe9b0, transparent: true, opacity: 0, side: THREE.FrontSide }));
    const mesh = new THREE.Mesh(g, mats); mesh.visible = false; mesh.renderOrder = 2; this.scene.add(mesh);
    return { mesh, mats, t: 9 };
  }
  snap(pos) {
    let e = this.L[this.i]; if (!e) e = this.L[this.i] = this.make();
    this.i = (this.i + 1) % NG;
    this.M.root.updateMatrixWorld(true);
    const P = e.mesh.geometry.attributes.position, A = P.array; let v = 0;
    _inv.makeTranslation(-pos.x, -pos.y, -pos.z);
    for (const o of this.src) {
      const s = o.geometry.attributes.position, ib = s.data ? s.data.array : s.array, st = s.data ? s.data.stride : 3; let vis = true;
      for (let q = o; q && vis; q = q.parent) vis = q.visible;
      const m = _m4.multiplyMatrices(_inv, o.matrixWorld).elements;
      for (let k = 0; k < s.count; k++, v += 3) {
        if (!vis) { A[v] = A[v + 1] = A[v + 2] = 0; continue; }
        const x = ib[k * st], y = ib[k * st + 1], z = ib[k * st + 2];
        A[v] = m[0] * x + m[4] * y + m[8] * z + m[12]; A[v + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; A[v + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      }
    }
    P.needsUpdate = true; e.mesh.position.copy(pos); e.mesh.visible = true; e.t = 0;
  }
  update(dt, on, pos) {
    this.t += dt;
    if (on) {
      const l = this.last;
      if (this.t > 0.1 && (!l || l.distanceToSquared(pos) > 2.2 * 2.2)) { this.t = 0; this.last = (l || new V()).copy(pos); this.snap(pos); }
      this.hist.push([0, pos.x, pos.y, pos.z]); for (const h of this.hist) h[0] += dt;
      while (this.hist.length > 1 && this.hist[1][0] > 0.7) this.hist.shift();
      const h = this.hist[0]; this.lag = (this.lag || new V()).set(h[1], h[2], h[3]);
    } else { this.lag = null; this.hist.length = 0; }
    for (const e of this.L) {
      if (!e || !e.mesh.visible) continue;
      e.t += dt; const k = 1 - e.t / LIFE; if (k <= 0) { e.mesh.visible = false; continue; }
      for (const m of e.mats) m.opacity = 0.62 * k;
    }
  }
  // だまされる先: 本体から離れた残像を 1 つ選ぶ（n で選び分ける）。止まっていて残像が近いときは null ＝ だませない
  decoy(pos, n) {
    if (!this.lag) return null;
    const C = this.L.filter((e) => e && e.mesh.visible && e.t > 0.2 && e.mesh.position.distanceToSquared(pos) > 100).map((e) => e.mesh.position);
    if (this.lag.distanceToSquared(pos) > 100) C.push(this.lag);
    return C.length ? C[Math.abs(Math.floor(n)) % C.length] : null;
  }
  dispose() { for (const e of this.L) { this.scene.remove(e.mesh); e.mesh.geometry.dispose(); for (const m of e.mats) m.dispose(); } this.L.length = 0; }
}

export function disposeF91(scene, M) { scene.remove(M.root); const s = new Set(); M.root.traverse((o) => { if (o.isMesh) s.add(o.material); }); for (const m of s) m.dispose(); } // 形とテクスチャは使い回す

export class F91 extends Mech {
  constructor(GM, x, z, y) {
    super(GM, x, z, true);
    this.isF91 = true; this.name = 'F91'; this.height = F91_H;
    this.pos.set(x, y ?? this.pos.y, z); this.vel = new V(); this.aimV = new V(x, this.pos.y + 9, z + 60);
    this.hp = this.maxHp = HP; this.empty = true; this.pilot = false;
    this.fireT = 0; this.vsT = 0; this.vsK = 0; this.heatK = 0; this.maxE = 1; this.maxOn = false; this.guard = 1; this.guardT = 0; this.guardOff = 0; this.boostE = 1; this.swing = 0; this.R = {}; this.finK = 0;
    loadF91Asset().then((a) => {
      if (this.gone) return;
      this.m = buildF91(a); GM.scene.add(this.m.root); this.echo = new Echo(GM.scene, this.m);
      this.ready = true; if (GM.seen) GM.seen('f91'); this.place();
    }).catch(() => { this.gone = true; GM.toast('F91 を読みこめなかった', 3); });
  }
  get lag() { return this.echo ? this.echo.lag : null; } // 最大稼働中: 敵とミサイルがねらう残像の位置
  decoy(n) { return this.echo ? this.echo.decoy(this.pos, n) : null; }
  rayHit(o, d, best) {
    if (!this.ready || this.dead) return -1;
    const px = this.pos.x - o.x, pz = this.pos.z - o.z, dxz = d.x * d.x + d.z * d.z; let hit = -1;
    for (const [y0, y1, r] of [[0, 7.5, 2.4], [7.5, 15.5, 3]]) {
      if (dxz < 1e-6) { if (px * px + pz * pz < r * r) { const t = ((d.y > 0 ? y0 : y1) + this.pos.y - o.y) / d.y; if (t > 0 && (hit < 0 || t < hit)) hit = t; } continue; }
      const t0 = (px * d.x + pz * d.z) / dxz, cx = d.x * t0 - px, cz = d.z * t0 - pz, q = r * r - cx * cx - cz * cz;
      if (q < 0) continue;
      const t = t0 - Math.sqrt(q / dxz), y = o.y + d.y * t - this.pos.y;
      if (t > 0 && t < best + 4 && y >= y0 && y <= y1 && (hit < 0 || t < hit)) hit = t;
    }
    return hit;
  }
  near(p, pad = 0) {
    if (!this.ready || this.dead) return false;
    const y = p.y - this.pos.y, dx = p.x - this.pos.x, dz = p.z - this.pos.z, r = (y < 7.5 ? 2.4 : 3.2) + pad;
    return y > -1 && y < 15.8 && dx * dx + dz * dz < r * r;
  }
  // 左腕のビームシールド: 正面（左右 75°）からの攻撃を防ぐ。防いだぶん弱り、使いきるとしばらく出せない
  blocks(dmg, at) {
    if (!this.pilot || !at || this.guardOff > 0 || dmg >= 99999) return false; // 切りかかっている間も左腕で防ぐ
    const x = at.x - this.pos.x, z = at.z - this.pos.z, l = Math.hypot(x, z); if (l < 0.6) return false;
    if ((x * Math.sin(this.yaw) + z * Math.cos(this.yaw)) / l < 0.26) return false;
    this.guard -= dmg / GUARD; this.guardT = 0.7;
    if (this.guard <= 0) { this.guard = 0; this.guardOff = 4; this.GM.toast('ビームシールドが切れた', 1.6); }
    const E = this.GM.effects;
    for (let k = 0; k < 22; k++) { const a = Math.random() * 6.283, s = 8 + Math.random() * 12; E.glow.emit(at.x, at.y, at.z, Math.cos(a) * s, Math.sin(a) * s, (Math.random() - 0.5) * 8, 0.3, 0.5, 0.1, 2.2, 5.5, 3.4, 1, 1.2, 0); }
    this.GM.audio.saber(at); this.GM.camShake(0.25);
    return true;
  }
  hurt(dmg, byPlayer, at) {
    if (this.dead || !this.ready || (this.pilot && byPlayer && !this.cpu) || this.blocks(dmg, at)) return;
    const GM = this.GM, E = GM.effects;
    if (this.pilot && dmg < 99999) dmg /= 3;
    this.hp -= dmg; this.flinch = Math.min(1, (this.flinch || 0) + dmg / 600);
    if (this.pilot) { GM.ui.hurt(clamp(dmg / 2000, 0.15, 0.6)); GM.camShake(clamp(dmg / 800, 0.3, 1.2)); }
    if (at) for (let k = 0; k < 10; k++) E.glow.emit(at.x, at.y, at.z, (Math.random() - 0.5) * 10, Math.random() * 6, (Math.random() - 0.5) * 10, 0.3 + Math.random() * 0.3, 0.12, 0.04, 6, 3.6, 1.4, 1, 1.5, -9.8);
    if (this.hp <= 0) {
      this.dead = true; this.state = 'fall'; this.fallT = 0; this.fallDir = Math.random() < 0.5 ? 1 : -1; this.maxOn = false; this.m.bones.saber.visible = false;
      if (this.pilot) GM.mechEject(true);
      GM.toast('F91 がこわれた！', 3);
    }
  }
  board() {
    const B = this.m.bones;
    this.pilot = true; this.empty = false; this.leave = false; this.state = 'walk'; this.pslash = null; this.fireT = 0; this.vel.set(0, 0, 0); this.boot = 1;
    B.saber.visible = false; B.beamgun.visible = true; this.GM.audio.servo(this.pos, 1.5); this.GM.audio.boost(this.pos, 0.8);
  }
  unboard() { this.pilot = false; this.empty = true; this.ctl = null; this.maxOn = false; this.pslash = null; if (this.m) { this.m.bones.saber.visible = false; this.m.bones.beamgun.visible = true; } }
  toggleMax() {
    const GM = this.GM;
    if (this.maxOn) { this.maxOn = false; return; }
    if (this.maxE < 0.99) { GM.toast(`最大稼働まで あと ${Math.ceil((1 - this.maxE) * MAX_CD)} 秒`, 1.4); return; }
    this.maxOn = true; this.boot = 1; GM.ui.big('最大稼働', '', '', 1.6); GM.audio.boost(this.pos, 1.8); GM.audio.servo(this.pos, 2); GM.camShake(0.5);
    for (let k = 0; k < 60; k++) { const a = k / 60 * 6.283; GM.effects.glow.emit(this.pos.x, this.pos.y + 11, this.pos.z, Math.cos(a) * 26, (Math.random() - 0.5) * 14, Math.sin(a) * 26, 0.5, 1.2, 0.2, 5, 3.6, 1.2, 1, 1.4, 0); }
  }
  // ---- 武器（どれも照準の先へまっすぐ）
  shot(bone, x, y, z, sp, o, n) {
    const GM = this.GM, mz = bone.localToWorld(new V(x, y, z)), d = (this.lock ? leadAim(this.lock, mz, _d, sp) : _d.copy(this.aimV)).sub(mz).normalize();
    const s = GM.police.addShell(mz, d.clone().multiplyScalar(sp), { from: this, beam: true, g: 0, byPlayer: true, snd: 'beam', life: 3, ...o });
    for (let k = 0; k < n; k++) GM.effects.glow.emit(mz.x, mz.y, mz.z, d.x * 12 + (Math.random() - 0.5) * 7, d.y * 12 + (Math.random() - 0.5) * 7, d.z * 12 + (Math.random() - 0.5) * 7, 0.18, 2.2, 0.4, 4.5, 1.4, 3.8, 1, 1.5, 0);
    GM.audio.beam(mz); return s;
  }
  rifle() { this.shot(this.m.bones.beamgun, 0.84, -5.9, -1.53, 260, { r: 7, dmg: 1200 }, 14); this.recoil = 1; this.GM.camShake(0.25); }
  vsbr() {
    for (const n of ['vsbrL', 'vsbrR']) { const s = this.shot(this.m.bones[n], 0, -7.6, 2.9, 420, { r: 10, dmg: 2800, pow: 1.6 }, 26); if (s && s.mesh) s.mesh.scale.set(2, 2, 2.4); }
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw); this.vel.x -= sy * 9; this.vel.z -= cy * 9; this.recoil = 1.4; this.GM.camShake(0.9);
  }
  // サーベルで踏みこむ相手: 正面 60m 以内でいちばん近い機体
  slashTarget() {
    const GM = this.GM, s = Math.sin(this.yaw), c = Math.cos(this.yaw); let best = null, bd = 60;
    for (const o of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) {
      if (o === this || o.dead || !o.ready || o.gone) continue;
      const x = o.pos.x - this.pos.x, z = o.pos.z - this.pos.z, d = Math.hypot(x, z);
      if (d < bd && x * s + z * c > d * 0.6 && Math.abs(o.pos.y + (o.isRaf ? 12 : 0) - this.pos.y) < 45) { bd = d; best = o; }
    }
    return best;
  }
  slashHit() {
    const GM = this.GM, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    _h.set(this.pos.x + s * 8, this.pos.y + 2, this.pos.z + c * 8);
    GM.boom(_h.clone(), 8, true); GM.camShake(0.8);
    for (let k = 0; k < 40; k++) GM.effects.glow.emit(_h.x, _h.y + 4, _h.z, (Math.random() - 0.5) * 24, Math.random() * 10, (Math.random() - 0.5) * 24, 0.3, 1.2, 0.3, 1.2, 5, 2, 1, 1.4, -6);
    for (const o of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) {
      if (o === this || o.dead || !o.ready) continue;
      const x = o.pos.x - this.pos.x, z = o.pos.z - this.pos.z, d = Math.hypot(x, z);
      if (d < (o.isRaf ? 24 : 17) && Math.abs(o.pos.y + (o.isRaf ? 20 : 8) - this.pos.y - 8) < (o.isRaf ? 26 : 15) && x * s + z * c > -2) {
        o.hurt(o.isRaf ? (this.maxOn ? 1300 : 1100) : this.maxOn ? 3200 : 2400, !this.cpu, _a.set(o.pos.x - s * 2, o.pos.y + 9, o.pos.z - c * 2).clone());
        if (o.isRaf) { this.vel.x = -x / (d || 1) * 85; this.vel.z = -z / (d || 1) * 85; } // 大きな機体には はじかれて離れる（もう一度踏みこむ）
      }
    }
  }
  thrust(g) { // 背中の 4 つのノズルと、ふくらはぎ
    const B = this.m.bones, E = this.GM.effects, q = this.maxOn ? [5, 3.4, 1.2] : [2.4, 3.6, 6];
    const jet = (b, x, y, z, dx, dy, dz, n, w) => {
      b.localToWorld(_a.set(x, y, z)); b.localToWorld(_b.set(x + dx, y + dy, z + dz)).sub(_a).normalize();
      for (let k = 0; k < n; k++) E.glow.emit(_a.x, _a.y, _a.z, _b.x * 26 + (Math.random() - 0.5) * 3 + this.vel.x * 0.6, _b.y * 26 + (Math.random() - 0.5) * 3 + this.vel.y * 0.6, _b.z * 26 + (Math.random() - 0.5) * 3 + this.vel.z * 0.6, 0.15 + Math.random() * 0.1, w, 0.3, q[0], q[1], q[2], 1, 1, 0);
    };
    for (const y of [1.6, 2.4, 3.2]) jet(B.body, (Math.random() - 0.5) * 1.1, y, 2.7, 0, -0.55, 1, Math.ceil(g * 1.5), 1.5);
    for (const n of ['bone4', 'bone5']) jet(B[n], 0, 0.6, 0.9, 0, -1, 0.7, 1, 0.8);
  }
  update(dt) {
    if (!this.ready) return;
    const GM = this.GM, C = this.pilot && this.ctl ? this.ctl : {}, B = this.m.bones, X = this.maxOn ? 1 : 0;
    this.t += dt;
    if (C.aim) this.aimV.copy(C.aim); else this.aimV.set(this.pos.x + Math.sin(this.yaw) * 60, this.pos.y + 11, this.pos.z + Math.cos(this.yaw) * 60);
    this.lock = C.fire && this.pilot && this.state === 'walk' ? aimAssist(this, 900, 11) : null; if (this.lock) this.aimV.copy(this.lock.p); // 撃つときだけ、照準の近くの相手へ合わせる
    if (C.max && this.pilot) this.toggleMax();
    if (this.maxOn) { this.maxE -= dt / MAX_T; if (this.maxE <= 0) { this.maxE = 0; this.maxOn = false; GM.toast('最大稼働 終了', 1.6); GM.audio.servo(this.pos, 1.5); } } else this.maxE = Math.min(1, this.maxE + dt / MAX_CD);
    this.guardT = Math.max(0, this.guardT - dt);
    if (this.guardOff > 0) { this.guardOff -= dt; if (this.guardOff <= 0) this.guard = 0.6; } else if (!this.guardT) this.guard = Math.min(1, this.guard + dt * 0.12);
    const fl = GM.mechFloor ? GM.mechFloor(this.pos.x, this.pos.z, 2.5, this.pos.y) : groundInfo(this.pos.x, this.pos.z, false).h;
    let air = this.pos.y > fl + 0.6, faceYaw = this.yaw, thrust = 0, lean = 0, roll = 0, crouch = 0, aim = 0, sa = 0, boost = false;
    if (this.state === 'drop') {
      const h = this.pos.y - fl; this.vel.set(0, -Math.max(6, Math.min(46, h * 0.9)), 0); this.pos.y += this.vel.y * dt; thrust = 1.6; crouch = h < 20 ? 0.35 : 0.1;
      if (this.pos.y <= fl) { this.pos.y = fl; this.vel.y = 0; this.state = 'walk'; this.dip = 0.6; this.dust(this.pos.x, this.pos.z, 60, 10); GM.audio.msStep(this.pos, 1.5); this.boot = 1; }
    } else if (this.state === 'fall') {
      this.fallT += dt; this.vel.y -= 18 * dt; this.vel.x *= 0.97; this.vel.z *= 0.97; this.pos.addScaledVector(this.vel, dt); if (this.pos.y < fl) { this.pos.y = fl; this.vel.set(0, 0, 0); }
      if (this.fallT < 6 && Math.random() < dt * 2.5) { _h.set(this.pos.x + (Math.random() - 0.5) * 6, this.pos.y + 3 + Math.random() * 9, this.pos.z + (Math.random() - 0.5) * 6); GM.effects.explode(_h, _a.set(0, 0, 0)); GM.audio.explosion(_h); }
      if (this.fallT > 2.1 && !this.boomed) { this.boomed = true; _h.set(this.pos.x, this.pos.y + 1, this.pos.z); GM.boom(_h.clone(), 12, false); this.dust(_h.x, _h.z, 60, 14); }
      if (this.fallT > 10) this.gone = true;
      crouch = clamp(this.fallT, 0, 1);
    } else {
      // ---- 動き: キビキビ。地上は歩き、Shift で一気に加速。空中で Shift を押している間は高さを保つ
      const mag = Math.min(1, Math.hypot(C.mx || 0, C.mz || 0)), sl = this.pslash != null;
      const swim = mechSwim(this, F91_H); if (swim) air = true;
      if (this.boostE < 0.02) this.over = true; else if (this.boostE > 0.25) this.over = false;
      boost = !!C.boost && mag > 0.1 && !sl && !(air && !swim && this.over); const fly = !!C.up && !this.over && !swim;
      const vm = (swim ? (boost ? 46 : 26) : boost ? 80 : air ? 30 : 13) * (1 + 0.6 * X), k = 1 - Math.exp(-(boost ? 4.2 : air ? 3.2 : 7) * (1 + 0.4 * X) * dt);
      const tx = mag > 0.1 ? C.mx / mag * vm * mag : 0, tz = mag > 0.1 ? C.mz / mag * vm * mag : 0;
      this.vel.x += (tx - this.vel.x) * k; this.vel.z += (tz - this.vel.z) * k;
      if (swim) { swimY(this, F91_H, C, 20, this.pilot ? -2 : -6, dt); swimBubbles(this, F91_H); } else if (fly) this.vel.y += (42 * (1 + 0.5 * X) - this.vel.y) * (1 - Math.exp(-4 * dt)); else if (boost && air) this.vel.y *= Math.exp(-5 * dt); else if (!C.down) this.vel.y = Math.max(-45, this.vel.y - 22 * dt);
      if (C.down && !fly && !swim) this.vel.y += (-clamp((this.pos.y - fl) * 1.6, 24, 110) - this.vel.y) * (1 - Math.exp(-7 * dt)); // 下降: 上から一気に降り、地面の近くでゆるめる
      if (this.pos.y > fl + 900 && this.vel.y > 0) this.vel.y *= Math.exp(-5 * dt);
      if (swim) { /* 泳ぐのにゲージは使わない */ } else if (fly || air) { if (!X) this.boostE = Math.max(0, this.boostE - dt * ((fly ? 0.1 : 0) + (mag > 0.1 && air ? (boost ? 0.04 : 0.02) : 0))); } else this.boostE = Math.min(1, this.boostE + dt * 0.5); // 空中の横移動も少し使う（ブースト 4%/秒・ふつう 2%/秒）。回復は着地している間だけ
      const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt, can = (x, z) => !GM.mechFloor || GM.mechFloor(x, z, 2.5, this.pos.y) < this.pos.y + 6;
      if (can(nx, nz) || !can(this.pos.x, this.pos.z)) { this.pos.x = nx; this.pos.z = nz; } else if (can(nx, this.pos.z)) { this.pos.x = nx; this.vel.z *= 0.3; } else if (can(this.pos.x, nz)) { this.pos.z = nz; this.vel.x *= 0.3; } else { this.vel.x *= -0.2; this.vel.z *= -0.2; }
      const f2 = GM.mechFloor ? GM.mechFloor(this.pos.x, this.pos.z, 2.5, this.pos.y) : fl, ny = this.pos.y + this.vel.y * dt;
      if (ny <= f2) {
        if (GM.wreck) GM.wreck.stomp({ x: this.pos.x, y: f2, z: this.pos.z }, -this.vel.y, 1);
        if (this.vel.y < -10) { this.dip = Math.min(0.8, -this.vel.y * 0.025); this.dust(this.pos.x, this.pos.z, 34, 8); GM.camShake(0.6); GM.audio.msStep(this.pos, 1.2); }
        this.pos.y = this.pos.y < f2 - 3 ? this.pos.y + (f2 - this.pos.y) * Math.min(1, dt * 10) : f2; this.vel.y = Math.max(0, this.vel.y);
      } else this.pos.y = ny;
      if (C.camYaw !== undefined) faceYaw = C.camYaw;
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw), vF = this.vel.x * s + this.vel.z * c, vL = this.vel.x * c - this.vel.z * s;
      this.speed = Math.hypot(this.vel.x, this.vel.z); this.walkV = air || boost ? 0 : Math.abs(vF) >= Math.abs(vL) * 0.7 ? Math.sign(vF || 1) * this.speed : this.speed;
      lean = -clamp(vF / 60, -0.8, 1) * (boost || air ? 0.42 : 0.08); roll = clamp(vL / 60, -1, 1) * (boost || air ? 0.4 : 0.05); // 進む側へ傾く（モデルは後ろ向きに入っているので、骨の z は左右が逆）
      thrust = this.empty || swim ? 0 : this.holdK > 0.3 ? 1.6 : fly ? 1.6 : boost ? 1.5 : air ? 0.4 : 0; crouch = this.empty ? 0.3 : boost ? 0.32 : air ? 0.25 : 0; if (this.holdK) crouch = Math.max(crouch, this.holdK * (0.15 + 0.85 * (this.squatK || 0)));
      if (boost) { this.bsT = (this.bsT || 0) - dt; if (this.bsT <= 0) { this.bsT = 0.9; GM.audio.boost(this.pos, 1); } if (!air && Math.random() < 0.5) this.dust(this.pos.x - s * 4, this.pos.z - c * 4, 2, 5); }
      else { this.bsT = 0; if (fly && Math.random() < dt * 2) GM.audio.boost(this.pos, 0.7); }
      // ---- 攻撃
      const vsWant = !!C.aiming && !sl;
      this.vsK = clamp(this.vsK + (vsWant ? dt * 4 : -dt * 3), 0, 1);
      this.aimHold = C.fire ? 0.9 : Math.max(0, (this.aimHold || 0) - dt); aim = vsWant ? 0 : this.aimHold > 0 ? 1 : 0;
      this.fireT -= dt; this.vsT -= dt;
      const on = Math.abs(wrapA(faceYaw - this.yaw)) < 0.35;
      if (C.fire && !sl && on) {
        if (vsWant) { if (this.vsK >= 1 && this.vsT <= 0) { this.vsT = X ? 0.75 : 1.25; this.fireT = 0.3; this.m.root.updateMatrixWorld(true); this.vsbr(); } }
        else if (this.fireT <= 0 && this.vsK < 0.3 && this.aimK > 0.7) { this.fireT = X ? 0.2 : 0.34; this.m.root.updateMatrixWorld(true); this.rifle(); }
      }
      if (C.slash && !sl) { this.pslash = 0; this.hitDone = false; this.slT = this.slashTarget(); this.swing ^= 1; B.saber.visible = true; B.beamgun.visible = false; GM.audio.saber(this.pos); GM.audio.boost(this.pos, 0.6); }
      if (this.pslash != null) {
        const t = (this.pslash += dt * (1 + 0.4 * X)); aim = 0;
        sa = t < 0.24 ? t / 0.24 : t < 0.36 ? 1 : t < 0.5 ? 1 - (t - 0.36) / 0.14 * 2 : -1 + clamp((t - 0.62) / 0.3, 0, 1);
        const T = this.slT && !this.slT.dead && !this.slT.gone ? this.slT : null;
        if (t > (T ? 0.05 : 0.2) && t < 0.5 && !this.hitDone) { // 相手がいれば、その動きに合わせて追いつくように踏みこむ
          const q = Math.min(1, dt * 14); thrust = 1.8;
          if (T) {
            const v = T.vel || (T.netProxy && T.netProxy.vel), x = T.pos.x - this.pos.x, z = T.pos.z - this.pos.z, d = Math.hypot(x, z) || 1, near = T.isRaf ? 15 : 9, sp = clamp((d - near) * 7, -10, 95), y = T.pos.y + (T.isRaf ? 12 : 0) - this.pos.y;
            this.vel.x += (x / d * sp + (v ? v.x : 0) - this.vel.x) * q; this.vel.z += (z / d * sp + (v ? v.z : 0) - this.vel.z) * q;
            if (air || y > 6) this.vel.y += (clamp(y * 4, -60, 60) + (v ? v.y : 0) - this.vel.y) * q;
            faceYaw = Math.atan2(x, z);
          } else { this.vel.x += (s * 48 - this.vel.x) * q; this.vel.z += (c * 48 - this.vel.z) * q; if (air) this.vel.y *= 0.9; }
        }
        if (t > 0.42 && !this.hitDone) { this.hitDone = true; this.slashHit(); }
        if (t > 0.95) { this.pslash = null; B.saber.visible = false; B.beamgun.visible = true; }
      }
      if (this.pilot && !air) for (const q of GM.allCars()) { // 足もとの車をふみつぶす
        if (q.exploded || Math.abs(q.body.pos.y - this.pos.y) > 4) continue;
        const x = q.body.pos.x - this.pos.x, z = q.body.pos.z - this.pos.z; if (x * x + z * z < 16) { GM.hurtCar(q, dt * 900, true); q.body.v.x += x * dt * 2; q.body.v.z += z * dt * 2; }
      }
    }
    const turn = wrapA(faceYaw - this.yaw); this.yaw = wrapA(this.yaw + turn * (1 - Math.exp(-13 * dt)));
    // ---- 足どり
    const vs = clamp(this.walkV || 0, -20, 20), p0 = this.ph;
    this.ph += vs / 6.4 * Math.PI * dt; this.walkK = (this.walkK || 0) + (clamp(Math.abs(vs) / 5, 0, 1) - (this.walkK || 0)) * (1 - Math.exp(-7 * dt));
    if (Math.floor(p0 / Math.PI) !== Math.floor(this.ph / Math.PI) && this.walkK > 0.3 && !air) { const f = Math.floor(this.ph / Math.PI) % 2 ? 1 : -1; _h.set(this.pos.x + Math.cos(this.yaw) * f * 2, this.pos.y, this.pos.z - Math.sin(this.yaw) * f * 2); this.dust(_h.x, _h.z, 8, 3); GM.audio.msStep(_h, 0.7); if (this.pilot) GM.camShake(0.2); }
    this.dip = Math.max(0, (this.dip || 0) - dt * 1.6); this.recoil = Math.max(0, (this.recoil || 0) - dt * 4); this.flinch = Math.max(0, (this.flinch || 0) - dt * 2.5); this.boot = Math.max(0, (this.boot || 0) - dt);
    this.aimK += (aim - this.aimK) * (1 - Math.exp(-14 * dt)); this.finK += (X - this.finK) * (1 - Math.exp(-8 * dt));
    this.poseF({ lean, roll, crouch: crouch + this.dip, air, boost, sa, slash: this.pslash != null }, dt);
    this.m.root.position.set(this.pos.x, this.pos.y - (air ? 0 : this.low), this.pos.z);
    const tl = this.state === 'fall' ? clamp((this.fallT - 0.5) / 1.3, 0, 1) : 0;
    this.m.root.rotation.set(tl * tl * 1.48 * (this.fallDir || 1), this.yaw, 0, 'YXZ');
    if (thrust > 0) { this.m.root.updateMatrixWorld(true); this.thrust(thrust); }
    if (this.maxOn) { // 放熱: フィンの先と頭から金色の粒
      const b = B[Math.random() < 0.5 ? 'finL1' : 'finR1']; b.getWorldPosition(_a);
      for (let k = 0; k < 2; k++) GM.effects.glow.emit(_a.x + (Math.random() - 0.5) * 5, _a.y + (Math.random() - 0.5) * 3, _a.z + (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 4, 0.5, 0.35, 0.05, 5, 3.4, 1, 1, 1.2, 0);
    }
    this.echo.update(dt, this.maxOn, this.pos);
  }
  // 目標の角度へ、骨ごとになめらかに寄せる
  poseF(Q, dt) {
    const B = this.m.bones, R = this.R, s = Math.sin(this.ph), c = Math.cos(this.ph), w = this.walkK || 0, a = this.aimK, cr = Q.crouch, vk = this.vsK, limp = this.state === 'fall' ? clamp(this.fallT, 0, 1) : 0;
    const put = (n, x, y = 0, z = 0, k = 16) => { const r = R[n] || (R[n] = [x, y, z]), e = 1 - Math.exp(-k * dt); r[0] += (x - r[0]) * e; r[1] += (y - r[1]) * e; r[2] += (z - r[2]) * e; B[n].rotation.set(r[0], r[1], r[2], 'ZYX'); };
    const g = Math.hypot(this.aimV.x - this.pos.x, this.aimV.z - this.pos.z), rel = wrapA(Math.atan2(this.aimV.x - this.pos.x, this.aimV.z - this.pos.z) - this.yaw);
    const pitch = g > 3 ? clamp(Math.atan2(this.aimV.y - this.pos.y - 11, g), -1.2, 1.2) : 0, look = this.pilot ? 1 : 0;
    // 足（+x で前へ）
    let low = 9;
    for (const [h, k, f, q, sk] of [['Lleg', 'Lknee', 'bone4', 1, 'skL'], ['Rleg', 'Rknee', 'bone5', -1, 'skR']]) {
      const ss = s * q, cc = c * q; let hx = 0.5 * ss * w + cr * 0.75, kx = -(0.1 + 0.75 * Math.max(0, cc)) * w - cr * 1.5, fx = -(hx + kx) * 0.9;
      if (Q.air || Q.boost) { hx = q > 0 ? 0.5 : -0.12; kx = q > 0 ? -0.95 : -0.55; if (Q.boost) { hx -= 0.3; } fx = -0.35; }
      if (Q.slash) { hx = q > 0 ? 0.75 : -0.5; kx = q > 0 ? -0.75 : -0.35; fx = Q.air ? -0.2 : -(hx + kx) * 0.8; }
      const z = q * (0.06 - 0.05 * vk); put(h, hx, 0, z); put(k, kx); put(f, fx, 0, -z);
      const r = R[h][0], t = r + R[k][0]; low = Math.min(low, 3 * (1 - Math.cos(r)) + 4.7 * (1 - Math.cos(t)));
      put(sk, Math.max(0, R[h][0]) * 0.75);
    }
    this.low = low;
    const by = clamp(rel, -0.6, 0.6) * Math.max(a, vk) + (Q.slash ? Q.sa * -0.5 : 0) - s * 0.08 * w, lean = Q.lean - 0.05 * w + this.flinch * 0.15 + limp * 0.4 + this.recoil * 0.06;
    put('waist', lean * 0.55, 0, Q.roll * 0.6, 9); put('body', lean * 0.45, by, Q.roll * 0.4, 12);
    put('head', clamp(pitch * 0.7 * look - lean * 0.9, -0.7, 0.7) + limp * 0.4, clamp(rel, -1, 1) * 0.85 * look - by, 0);
    const back = R.waist[0] + R.body[0];
    // 右腕: ライフル／サーベル
    let ax = 0.2 + 0.35 * s * w, az = 0.12, ex = 0.35 + (Q.boost ? 0.3 : 0), ay = 0;
    ax += (1.28 + pitch - back + this.recoil * 0.25 - ax) * a; ex += (0.25 - ex) * a; az *= 1 - a;
    if (vk > 0) { ax += (0.1 - ax) * vk * (1 - a); az += (0.5 - az) * vk * (1 - a); }
    let sx = -1.45, sz = 0;
    if (Q.slash) {
      const u = (Q.sa + 1) / 2; // 1 = ふりかぶり、0 = ふりぬき
      if (this.swing) { ax = 0.7 + u * 1.7; az = 0.1 + 0.35 * u; ex = 0.15 + 0.9 * u; sx = -2.85 + 0.65 * u; } // たて
      else { ax = 1.45; ay = 1.1 - 2.1 * u; az = 0.1; ex = 0.1 + 0.7 * u; sx = -3.1 - 0.7 * u; } // よこ
    }
    if (limp) { ax = 0.1; az = 0.3; ex = 0.1; }
    put('armR1', ax, ay, az, Q.slash ? 34 : 18); put('elbowR', ex, 0, 0, Q.slash ? 34 : 18); put('saber', sx, 0, sz, 40);
    // 左腕: 防ぐときは前へ。シールドは自動で前を向く
    const gd = this.guardT > 0 && !limp ? 1 : 0;
    put('armL1', gd ? 0.75 - back : (0.12 - 0.35 * s * w + a * 0.25) * (1 - vk) + 0.1, 0, gd ? 0.12 : -0.12 - 0.38 * vk, 22); put('elbowL', gd ? 1.2 : 0.4 + a * 0.5 - vk * 0.2, 0, 0, 22);
    const hk = this.holdK || 0;
    if (hk > 0.05 && !limp) { // 倒れるビルを両手で支える
      const ha = (1.35 + 1.4 * (this.holdUp || 0)) * hk - back, he = 0.25 + (this.squatK || 0) * 0.8;
      put('armR1', ha, 0, 0.12, 20); put('elbowR', he, 0, 0, 20); put('armL1', ha, 0, -0.12, 20); put('elbowL', he, 0, 0, 20); put('head', 0.45 * (this.holdUp || 0) * hk, 0, 0);
    }
    const sh = B.shield; sh.visible = !!gd; sh.rotation.set(-(back + R.armL1[0] + R.elbowL[0]), 0, 0, 'ZYX');
    // ヴェスバー・肩のフィン・横のスカート
    const vx = vk * (1.94 + pitch - back);
    B.vsbrL.rotation.set(vx, 0, 0, 'ZYX'); B.vsbrR.rotation.set(vx, 0, 0, 'ZYX'); setVsbr(this.m, vk);
    for (let i = 0; i < 3; i++) { const z = this.finK * (0.24 - 0.17 * i); put('finL' + i, 0, 0, z, 30); put('finR' + i, 0, 0, -z, 30); } // 下の羽ほど下へ開く
    setMaxLook(this.m, this.finK);
    put('shL', 0, 0, -0.35 * vk - 0.12 * this.finK); put('shR', 0, 0, 0.35 * vk + 0.12 * this.finK);
    put('sideL', 0, 0, -0.1 * cr - (Q.air ? 0.12 : 0)); put('sideR', 0, 0, 0.1 * cr + (Q.air ? 0.12 : 0));
  }
  dispose() { this.gone = true; this.ready = false; if (this.echo) { this.echo.dispose(); this.echo = null; } if (this.m) { disposeF91(this.GM.scene, this.m); this.m = null; } }
}
