// 作る・置く（G キー / スマホは「作る」）: ジャンプ台・坂・階段・ブロック・壁・台・柱を好きな場所に置ける。
// 見た目は全部 1 つの InstancedMesh（箱）にまとめて 1 回で描く（軽い）。
// 当たり: 箱は chunks の foreign（道の壁と同じしくみ。車・人・カメラ・弾が止まる）。斜面と台の上面は world.js の groundHooks（車輪）・floorHooks（人）。
// オンライン: 置く bp・消す bd・まとめて bl（ホストが新しい人に送る）。ホストか一人のときはセーブに残す（CS.builds）
import * as THREE from 'three';
import { G, groundHooks, floorHooks, groundInfo, heightAt } from './world.js';
import { makeStatic } from './chunks.js';

const V = THREE.Vector3;
const TAU = Math.PI * 2;
const CELL = 16, MAX = 400, MAX_BOX = 4096;
export const BUILD_COLORS = [0xf08a1c, 0xeeeeea, 0x3a3d44, 0xd8262a, 0x2a6df0, 0x3cbf5a, 0xf2c72c, 0xff7ad0, 0x8a5a32];

// 斜面（ジャンプ台・坂）: 前（+Z）へ上がる。w 幅・L 長さ（水平）・ang 角度
function slopeShape(w, L, ang, steps) {
  const sl = Math.tan(ang), H = L * sl, t = 0.4, len = L / Math.cos(ang);
  const boxes = [];
  if (steps) { // 階段: 段の箱を積む（見た目）。登るのは斜面
    const n = steps, run = L / n, rise = H / n;
    for (let i = 0; i < n; i++) boxes.push([0, rise * (i + 1) / 2, run * i + run / 2, w / 2, rise * (i + 1) / 2, run / 2, 0, 0]);
  } else {
    boxes.push([0, L / 2 * sl - t / 2 / Math.cos(ang), L / 2, w / 2, t / 2, len / 2, -ang, 0]);
    boxes.push([0, H / 2, L - 0.2, w / 2, H / 2, 0.2, 0, 1]); // うしろの壁（当たる）
    for (const s of [1, -1]) boxes.push([s * (w / 2 - 0.25), H * 0.3, L * 0.6, 0.2, H * 0.3, 0.2, 0, 0]); // 支え
  }
  if (steps) boxes[boxes.length - 1][7] = 1;
  return { boxes, slope: { w, L, sl }, size: L };
}
// 箱（上に乗れる）: w 幅・h 高さ・d 奥行き
function boxShape(w, h, d) { return { boxes: [[0, h / 2, 0, w / 2, h / 2, d / 2, 0, 1]], top: { w, d, h }, size: Math.max(w, d) }; }
export const KINDS = [
  { k: 'ramp', name: 'ジャンプ台', ...slopeShape(4, 8, 0.3) },
  { k: 'big', name: '大ジャンプ台', ...slopeShape(6, 16, 0.42) },
  { k: 'slope', name: '坂道', ...slopeShape(6, 18, 0.16) },
  { k: 'stairs', name: '階段', ...slopeShape(2.6, 4.2, 0.55, 8) },
  { k: 'block', name: 'ブロック', ...boxShape(2, 2, 2) },
  { k: 'wall', name: '壁', ...boxShape(6, 3, 0.5) },
  { k: 'deck', name: '台', ...boxShape(6, 1, 6) },
  { k: 'tower', name: '高い台', ...boxShape(6, 4, 6) },
  { k: 'plank', name: '細い板', ...boxShape(3, 0.4, 12) },
  { k: 'pillar', name: '柱', ...boxShape(1, 6, 1) },
];
const KIND = new Map(KINDS.map((x) => [x.k, x]));
const num = (v) => typeof v === 'number' && Number.isFinite(v);

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new V(), _s = new V(), _c = new THREE.Color();

export class Builder {
  constructor(GM) {
    this.GM = GM;
    this.items = new Map(); // id → { id, k, x, y, z, yaw, c, statics, surfs, keys }
    this.grid = new Map();  // 面の場所（16m ごと）→ 面
    this.serial = 0; this.mine = []; // 自分が置いた順（Z で取り消し）
    this.on = false; this.sel = 0; this.rot = 0; this.col = 0; this.lmb = false; this.rmb = false;
    this.dirty = false;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.05 }), MAX_BOX);
    this.im.count = 0; this.im.castShadow = true; this.im.receiveShadow = true; this.im.visible = false;
    this.im.setColorAt(0, _c.set(0xffffff));
    GM.scene.add(this.im);
    // 置く前の見本（半透明）
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false });
    this.ghost = new THREE.Group(); this.ghost.visible = false; GM.scene.add(this.ghost); this.ghostK = '';
    // 面: 車輪（groundHooks）と人（floorHooks）
    const GI = { h: 0, surf: 1, onRoad: false, roadM: 99, u: 0, wild: 0, nx: 0, ny: 1, nz: 0 };
    groundHooks.push((x, z, y, normal) => {
      if (!this.items.size) return null;
      const s = this.surfAt(x, z, y, true);
      if (!s) return null;
      const g = groundInfo(x, z, false);
      if (g.h >= s.h) return null;
      GI.h = s.h; GI.u = g.u;
      if (normal) { GI.nx = s.nx; GI.ny = s.ny; GI.nz = s.nz; } else { GI.nx = 0; GI.ny = 1; GI.nz = 0; }
      return GI;
    });
    floorHooks.push((x, z, y) => { if (!this.items.size) return null; const s = this.surfAt(x, z, y, false); return s && s.h > heightAt(x, z) ? s.h : null; });
    this.load();
  }

  // ---------------------------------------------------------------- 面
  surfAt(x, z, y, wheel) {
    const l = this.grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
    if (!l) return null;
    let best = null;
    for (const s of l) {
      const dx = x - s.x, dz = z - s.z;
      const lz = dx * s.fx + dz * s.fz, lx = dx * s.fz - dz * s.fx;
      if (Math.abs(lx) > s.w / 2 || lz < -s.back || lz > s.L) continue;
      const h = s.h0 + Math.max(0, lz) * s.sl;
      const below = s.sl > 0 ? (wheel ? 2.5 : 0.8) : (wheel ? 0.1 : 0.45);
      if (y !== undefined && y < h - below) continue;
      if (!best || h > best.h) { best = s; s.h = h; }
    }
    return best ? { h: best.h, nx: best.nx, ny: best.ny, nz: best.nz } : null;
  }
  // (x, z) のいちばん上の高さ（地面・置いた物）。積むときに使う
  topAt(x, z) {
    let h = heightAt(x, z);
    const s = this.surfAt(x, z, undefined, false); if (s && s.h > h) h = s.h;
    return h;
  }
  addSurf(it, x, z, yaw, w, L, h0, sl, back) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw), il = 1 / Math.hypot(sl, 1);
    const s = { x, z, fx, fz, w, L, h0, sl, back, nx: -sl * fx * il, ny: il, nz: -sl * fz * il, h: 0 };
    // 面がかかるマス（16m）すべてに入れる
    const R = Math.hypot(w / 2, Math.max(L, back)) + 1;
    for (let cz = Math.floor((z - R) / CELL); cz <= Math.floor((z + R) / CELL); cz++) for (let cx = Math.floor((x - R) / CELL); cx <= Math.floor((x + R) / CELL); cx++) {
      const k = cx * 100003 + cz; let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(s); it.cells.push(k);
    }
    it.surfs.push(s);
  }

  // ---------------------------------------------------------------- 置く・消す
  add(id, k, x, y, z, yaw, c) {
    const K = KIND.get(k);
    if (!K || this.items.has(id) || this.items.size >= MAX) return null;
    const it = { id, k, x, y, z, yaw, c: c >>> 0 & 0xffffff, statics: [], surfs: [], cells: [], keys: new Set() };
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx;
    const ch = this.GM.chunks;
    for (const b of K.boxes) {
      if (!b[7]) continue;
      const wx = x + rx * b[0] + fx * b[2], wz = z + rz * b[0] + fz * b[2];
      const s = makeStatic(wx, y + b[1], wz, b[3], b[4], b[5], yaw, { building: true, friction: 0.5, built: true });
      s.owner = it;
      const key = ch.key(Math.floor(wx / G), Math.floor(wz / G));
      let l = ch.foreign.get(key); if (!l) ch.foreign.set(key, l = []);
      l.push(s); it.keys.add(key); it.statics.push(s);
    }
    if (K.slope) this.addSurf(it, x, z, yaw, K.slope.w, K.slope.L, y, K.slope.sl, 0);
    if (K.top) this.addSurf(it, x - fx * K.top.d / 2, z - fz * K.top.d / 2, yaw, K.top.w, K.top.d, y + K.top.h, 0, 0);
    this.items.set(id, it);
    this.dirty = true;
    return it;
  }
  remove(id) {
    const it = this.items.get(id); if (!it) return false;
    const ch = this.GM.chunks;
    for (const key of it.keys) { const l = ch.foreign.get(key); if (!l) continue; const r = l.filter((s) => s.owner !== it); if (r.length) ch.foreign.set(key, r); else ch.foreign.delete(key); }
    for (const k of it.cells) { const l = this.grid.get(k); if (!l) continue; const r = l.filter((s) => !it.surfs.includes(s)); if (r.length) this.grid.set(k, r); else this.grid.delete(k); }
    this.items.delete(id);
    const i = this.mine.indexOf(id); if (i >= 0) this.mine.splice(i, 1);
    this.dirty = true;
    return true;
  }
  clear() { for (const id of [...this.items.keys()]) this.remove(id); this.mine.length = 0; }
  // 見た目を作り直す（変わったときだけ）
  rebuild() {
    this.dirty = false;
    const im = this.im; let n = 0;
    for (const it of this.items.values()) {
      const K = KIND.get(it.k), fx = Math.sin(it.yaw), fz = Math.cos(it.yaw), rx = fz, rz = -fx;
      for (const b of K.boxes) {
        if (n >= MAX_BOX) break;
        _p.set(it.x + rx * b[0] + fx * b[2], it.y + b[1], it.z + rz * b[0] + fz * b[2]);
        _q.setFromEuler(_e.set(b[6], it.yaw, 0, 'YXZ'));
        _m.compose(_p, _q, _s.set(b[3] * 2, b[4] * 2, b[5] * 2));
        im.setMatrixAt(n, _m);
        // 斜面の甲板は少し明るく、支えは暗く
        im.setColorAt(n, _c.setHex(it.c).multiplyScalar(b[6] ? 1 : b[7] ? 0.92 : 0.7));
        n++;
      }
    }
    im.count = n; im.visible = n > 0;
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    if (n) im.computeBoundingSphere();
  }

  // ---------------------------------------------------------------- セーブ
  canSave() { const net = this.GM.net; return !net || !net.on || net.role === 'host'; }
  save() {
    if (!this.canSave()) return;
    const CS = this.GM.CS;
    CS.builds = [...this.items.values()].map((it) => [it.k, r2(it.x), r2(it.y), r2(it.z), Math.round(it.yaw * 1000) / 1000, it.c]);
    this.GM.save && this.GM.save();
  }
  load() {
    const L = this.GM.CS.builds;
    if (!Array.isArray(L)) return;
    for (const a of L) if (Array.isArray(a) && KIND.has(a[0]) && [1, 2, 3, 4, 5].every((i) => num(a[i]))) this.add('L:' + (++this.serial), a[0], a[1], a[2], a[3], a[4], a[5]);
  }

  // ---------------------------------------------------------------- オンライン
  myId() { const net = this.GM.net; return (net && net.on ? net.id : 'L') + ':' + (++this.serial); }
  allowed() {
    const net = this.GM.net;
    return !net || !net.on || net.role === 'host' || net.cfg.build !== false;
  }
  netIn(m) {
    const net = this.GM.net;
    const fromHost = net.role === 'host' ? m.from === net.id : m.from === net.hostId;
    if (m.t === 'bl') { // ホストの世界の置いた物（参加した直後）
      if (net.role !== 'guest' || !Array.isArray(m.L)) return;
      for (const a of m.L) if (Array.isArray(a) && typeof a[0] === 'string' && KIND.has(a[1]) && [2, 3, 4, 5, 6].every((i) => num(a[i]))) this.add(a[0].slice(0, 40), a[1], a[2], a[3], a[4], a[5], a[6]);
      return;
    }
    if (!fromHost && net.cfg.build === false) return; // ホストが参加者の建築を止めている
    if (m.t === 'bp' && typeof m.id === 'string' && KIND.has(m.k) && Array.isArray(m.p) && m.p.length === 3 && m.p.every(num) && num(m.yaw) && num(m.c)) {
      if (this.add(m.id.slice(0, 40), m.k, m.p[0], m.p[1], m.p[2], m.yaw, m.c)) this.save();
    } else if (m.t === 'bd' && typeof m.id === 'string') {
      if (m.id === '*') { if (fromHost) { this.clear(); this.save(); } } else if (this.remove(m.id)) this.save();
    }
  }
  // ホスト: 新しく来た人へ
  welcome(peer) {
    const net = this.GM.net, L = [...this.items.values()].map((it) => [it.id, it.k, r2(it.x), r2(it.y), r2(it.z), Math.round(it.yaw * 1000) / 1000, it.c]);
    for (let i = 0; i < L.length; i += 100) net.sendTo(peer, { t: 'bl', L: L.slice(i, i + 100) }, true);
  }
  // 参加したとき: 自分の世界の物を片づける（ホストの物が届く）／抜けたとき: 自分のセーブに戻す
  resetForGuest() { this.clear(); }
  restoreLocal() { this.clear(); this.load(); }

  // ---------------------------------------------------------------- 建築モード
  toggle(on = !this.on) {
    const GM = this.GM;
    if (on && (GM.P.car || GM.P.mech || GM.P.pass || GM.P.dead)) { GM.toast('歩いているときだけ作れる', 1.5); return; }
    if (on && GM.inside) { GM.toast('建物の中では作れない', 1.5); return; }
    if (on && !this.allowed()) { GM.toast('ホストが参加者の建築を止めている', 2); return; }
    this.on = on;
    this.ghost.visible = on;
    GM.ui.buildBar(on ? this : null);
    if (on) GM.toast(GM.touch ? '作るモード: 下のボタンで選んで「置く」' : '作るモード: 1〜0 / ホイールで選ぶ・クリックで置く・R 回す・X 消す・Z 取り消し・G で終わる', 5);
  }
  pick(i) { this.sel = ((i % KINDS.length) + KINDS.length) % KINDS.length; this.GM.ui.buildBar(this); }
  turn(d) { this.rot = (this.rot + d * Math.PI / 4 + TAU) % TAU; }
  color(d) { this.col = (this.col + d + BUILD_COLORS.length) % BUILD_COLORS.length; this.GM.ui.buildBar(this); }
  // 置く場所（プレイヤーからカメラの向きへ）
  spot() {
    const GM = this.GM, K = KINDS[this.sel], yaw0 = GM.viewYaw(), P = GM.P;
    const d = (K.slope ? 3 : K.size / 2 + 2.5);
    const x = P.pos.x + Math.sin(yaw0) * d, z = P.pos.z + Math.cos(yaw0) * d;
    return { x, z, y: this.topAt(x, z) - (K.slope ? 0.05 : 0), yaw: yaw0 + this.rot };
  }
  place() {
    const GM = this.GM, K = KINDS[this.sel], s = this.spot(), net = GM.net;
    if (this.items.size >= MAX) { GM.toast(`置けるのは ${MAX} 個まで（X で消せる）`, 2); return; }
    if (!this.allowed()) { GM.toast('ホストが参加者の建築を止めている', 2); return; }
    const id = this.myId(), c = BUILD_COLORS[this.col];
    if (!this.add(id, K.k, s.x, s.y, s.z, s.yaw, c)) return;
    this.mine.push(id);
    this.save();
    GM.thud && GM.thud(new V(s.x, s.y, s.z), 3);
    if (net && net.on) net.out({ t: 'bp', from: net.id, id, k: K.k, p: [r2(s.x), r2(s.y), r2(s.z)], yaw: Math.round(s.yaw * 1000) / 1000, c }, true);
  }
  // 見本の近くの物を消す
  erase(id) {
    const GM = this.GM, net = GM.net;
    if (!id) {
      const s = this.spot(); let best = 4.5 * 4.5;
      for (const it of this.items.values()) {
        const K = KIND.get(it.k), cx = it.x + Math.sin(it.yaw) * (K.slope ? K.slope.L / 2 : 0), cz = it.z + Math.cos(it.yaw) * (K.slope ? K.slope.L / 2 : 0);
        const d = (cx - s.x) ** 2 + (cz - s.z) ** 2 - (K.size / 2) ** 2; if (d < best) { best = d; id = it.id; }
      }
    }
    if (!id || !this.remove(id)) { GM.toast('近くに消せる物がない', 1.2); return; }
    this.save();
    if (net && net.on) net.out({ t: 'bd', from: net.id, id }, true);
  }
  undo() { const id = this.mine[this.mine.length - 1]; if (id) this.erase(id); else this.GM.toast('取り消す物がない', 1.2); }
  clearAll() {
    const GM = this.GM, net = GM.net;
    if (net && net.on && net.role !== 'host') { GM.toast('全部消せるのはホストだけ', 2); return; }
    this.clear(); this.save();
    if (net && net.on) net.out({ t: 'bd', from: net.id, id: '*' }, true);
    GM.toast('置いた物を全部消した', 1.5);
  }

  // 毎フレーム。I: { pressed, lmb, rmb, wheel }（main.js）
  update(dt, I) {
    if (this.dirty) this.rebuild();
    const GM = this.GM, P = GM.P;
    if (this.on && (P.car || P.mech || P.pass || P.dead)) this.toggle(false);
    if (!this.on) return;
    if (I) {
      const pr = I.pressed;
      for (let i = 0; i < 10; i++) if (pr.has('Digit' + ((i + 1) % 10))) this.pick(i);
      if (I.wheel) this.pick(this.sel + I.wheel);
      if (pr.has('KeyR')) this.turn(pr.has('ShiftLeft') ? -1 : 1);
      if (pr.has('KeyK')) this.color(1);
      if (pr.has('KeyX')) this.erase();
      if (pr.has('KeyZ')) this.undo();
      if (I.lmb && !this.lmb) this.place();
      if (I.rmb && !this.rmb) this.erase();
      this.lmb = I.lmb; this.rmb = I.rmb;
    }
    // 見本
    const K = KINDS[this.sel];
    if (this.ghostK !== K.k) {
      this.ghostK = K.k;
      for (const m of [...this.ghost.children]) { this.ghost.remove(m); m.geometry.dispose(); }
      for (const b of K.boxes) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(b[3] * 2, b[4] * 2, b[5] * 2), this.ghostMat);
        m.position.set(b[0], b[1], b[2]); m.rotation.x = b[6]; this.ghost.add(m);
      }
    }
    const s = this.spot();
    this.ghost.position.set(s.x, s.y, s.z); this.ghost.rotation.y = s.yaw;
    this.ghostMat.color.setHex(BUILD_COLORS[this.col]);
    this.ghostMat.opacity = 0.32 + Math.sin(GM.time * 5) * 0.08;
  }
}
function r2(v) { return Math.round(v * 100) / 100; }
