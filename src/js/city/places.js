// 街の場所（店・修理工場・車屋・病院・セーフハウス）、仕事（配達・レース・賞金首・タクシー・逃走）
import * as THREE from 'three';
import { G, cellInfo, heightAt, roadQuery, lanePoint, segExists, segAt, nodeS, lineCenter, lineClass, ROADS } from './world.js';
import { hash01, rng, clamp } from './noise.js';
import { findPath, nodeXZ } from './police.js';
import { Vehicle } from './vehicle.js';
import { CARS, SPORT_COLORS } from './cars.js';
import { msShopOf } from './mslot.js';
import { raceLine, along, matchCar, raceDrive } from './race.js';
import { HEAVY } from './heavyjobs.js';

const V = THREE.Vector3;
const TAU = Math.PI * 2;
const _lp = { x: 0, z: 0, dx: 0, dz: 0 };

export const SHOPS = {
  gun: { name: 'ガンショップ', icon: '銃', col: '#ff6a3a' },
  cloth: { name: '服屋', icon: '服', col: '#ff7ad0' },
  food: { name: 'ダイナー', icon: '食', col: '#ffc83a' },
  garage: { name: '修理・塗装', icon: '修', col: '#4aa8ff', car: true },
  dealer: { name: '車屋', icon: '車', col: '#5aff8a' },
  hospital: { name: '病院', icon: '病', col: '#ff5a6a' },
  ms: { name: '裏武器屋', icon: '裏', col: '#b48aff' },
  home: { name: 'セーフハウス', icon: '家', col: '#a4ffcf' },
};

// 街区のどの辺に面するか（道路のある辺の中央）
function sidePoint(b, k, inset) {
  const sw = b.sw;
  const mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2;
  // k: 0=W 1=N 2=E 3=S。inset: 街区の端から内側へ（負なら道路側）
  if (k === 0) return { x: b.x0 + inset, z: mz, fx: -1, fz: 0 };
  if (k === 1) return { x: mx, z: b.z1 - inset, fx: 0, fz: 1 };
  if (k === 2) return { x: b.x1 - inset, z: mz, fx: 1, fz: 0 };
  void sw;
  return { x: mx, z: b.z0 + inset, fx: 0, fz: -1 };
}
// 裏武器屋: 歩道ではなく、駐車場の奥の建物の前（districts.js の msshop と同じ寸法）
function msFront(b, k) {
  const f = 'WNES'[k], r = 'ESWN'[k], D = k % 2 ? b.z1 - b.z0 : b.x1 - b.x0, i = (s) => (b['c' + s] ? b.sw : 0);
  return i(f) + (D - i(f) - i(r)) * 0.8 - 5 - 3.2;
}
const shopCache = new Map();
export function shopAt(cx, cz) {
  const key = cx * 100003 + cz;
  if (shopCache.has(key)) return shopCache.get(key);
  let r = null;
  const c = cellInfo(cx, cz);
  if (c.block && !c.park) {
    const b = c.block, h = hash01(cx, cz, 555);
    let kind = null;
    if (c.type === 3) kind = h < 0.03 ? 'gun' : h < 0.065 ? 'cloth' : h < 0.115 ? 'food' : h < 0.135 ? 'dealer' : h < 0.16 ? 'garage' : h < 0.175 ? 'hospital' : null;
    else if (c.type === 2) kind = h < 0.025 ? 'gun' : h < 0.05 ? 'cloth' : h < 0.095 ? 'food' : h < 0.135 ? 'garage' : h < 0.155 ? 'dealer' : h < 0.17 ? 'hospital' : null;
    else if (c.type === 1) kind = h < 0.03 ? 'food' : h < 0.055 ? 'garage' : h < 0.065 ? 'gun' : null;
    let sides = [b.W, b.N, b.E, b.S].map((v, k) => (v ? k : -1)).filter((k) => k >= 0);
    if (msShopOf(cx, cz)) { kind = 'ms'; const o = [3, 1, 0, 2].filter((k) => sides.includes(k)), w = (k) => b.cl['WNES'[k]]; o.sort((p, q) => w(p) - w(q)); sides = o.slice(0, 1); } // 展示場の正面（districts.js と同じ選び方）
    if (kind && sides.length) {
      const k = sides[Math.floor(hash01(cx, cz, 556) * sides.length)];
      const car = SHOPS[kind].car;
      const p = sidePoint(b, k, car ? -2.3 : kind === 'ms' ? msFront(b, k) : b.sw - 0.7);
      r = { kind, cx, cz, x: p.x, z: p.z, fx: p.fx, fz: p.fz, k, ...SHOPS[kind] };
    }
  }
  if (shopCache.size > 20000) shopCache.clear();
  shopCache.set(key, r);
  return r;
}
// セーフハウス: 原点近くの街区
let HOME = null;
export function homePlace() {
  if (HOME) return HOME;
  for (let r = 1; r < 12 && !HOME; r++) for (let dz = -r; dz <= r && !HOME; dz++) for (let dx = -r; dx <= r && !HOME; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const c = cellInfo(dx, dz);
    if (!c.block || c.park || c.type < 1 || shopAt(dx, dz)) continue;
    const b = c.block;
    const k = b.N ? 1 : b.S ? 3 : b.E ? 2 : b.W ? 0 : -1;
    if (k < 0) continue;
    const p = sidePoint(b, k, b.sw - 0.7);
    HOME = { kind: 'home', cx: dx, cz: dz, x: p.x, z: p.z, fx: p.fx, fz: p.fz, k, ...SHOPS.home };
  }
  return HOME;
}


// ---------------------------------------------------------------- 目印（光の輪・アイコン・柱）
function iconTex(text, col) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(8,10,18,0.82)'; g.beginPath(); g.arc(64, 64, 58, 0, TAU); g.fill();
  g.lineWidth = 7; g.strokeStyle = col; g.stroke();
  g.fillStyle = '#fff'; g.font = '700 60px "Noto Sans JP", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function beamTex() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 128;
  const g = c.getContext('2d');
  // グラデーションは 1 画素ずつ（iPhone の Safari のディザで色の粒が出ないように）
  const img = g.createImageData(4, 128), d = img.data;
  for (let y = 0; y < 128; y++) {
    const f = y / 127, a = f < 0.7 ? f / 0.7 * 0.35 : 0.35 + (f - 0.7) / 0.3 * 0.55;
    for (let x = 0; x < 4; x++) { const i = (y * 4 + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(a * 255); }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

export class Places {
  constructor(GM) {
    this.GM = GM;
    this.near = [];          // 近くの店
    this.markers = new Map(); // key → Object3D
    this.scanT = 0;
    this.icons = {};
    this.beamT = beamTex();
    this.ringGeo = new THREE.RingGeometry(0.75, 1.0, 40); this.ringGeo.rotateX(-Math.PI / 2);
    this.cylGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true); this.cylGeo.translate(0, 0.5, 0);
    this.job = null;
    this.jobCars = [];
    this.target = null;      // GPS の目的地 {x,z,label}
    this.waypoint = null;    // 地図で置いた目印
    this.route = null; this.routeT = 0;
    this.tBeam = this.beam(0xffd24a, 2.6, 70); this.tBeam.visible = false; GM.scene.add(this.tBeam);
    this.tRing = new THREE.Mesh(new THREE.RingGeometry(3.4, 4, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.tRing.visible = false; GM.scene.add(this.tRing);
    this.cps = []; // レースのチェックポイントの柱
  }
  icon(kind) {
    if (!this.icons[kind]) { const s = SHOPS[kind] || { icon: kind, col: '#ffd24a' }; this.icons[kind] = new THREE.SpriteMaterial({ map: iconTex(s.icon, s.col), depthWrite: false, fog: false }); }
    return this.icons[kind];
  }
  beam(col, r, h) {
    const m = new THREE.Mesh(this.cylGeo, new THREE.MeshBasicMaterial({ color: col, map: this.beamT, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    m.scale.set(r, h, r);
    return m;
  }
  makeMarker(s) {
    const grp = new THREE.Group();
    const col = new THREE.Color(s.col);
    const big = s.car ? 2.2 : 1;
    const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.scale.setScalar(big); ring.position.y = 0.06; grp.add(ring);
    const bm = this.beam(col, 0.95 * big, 1.6); grp.add(bm);
    const sp = new THREE.Sprite(this.icon(s.kind)); sp.scale.setScalar(1.1); sp.position.y = 2.7; grp.add(sp);
    grp.position.set(s.x, heightAt(s.x, s.z), s.z);
    grp.userData.sp = sp; grp.userData.bm = bm;
    this.GM.scene.add(grp);
    return grp;
  }

  // ------------------------------------------------------------ 毎フレーム
  update(dt) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos();
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.8;
      const list = [];
      const ccx = Math.floor(fp.x / G), ccz = Math.floor(fp.z / G);
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) { const s = shopAt(ccx + dx, ccz + dz); if (s) list.push(s); }
      const h = homePlace(); if (h) list.push(h);
      this.near = list;
      // 目印: 近いものだけ作る
      const keep = new Set();
      for (const s of list) {
        const k = s.kind + s.cx + ',' + s.cz;
        if (Math.hypot(s.x - fp.x, s.z - fp.z) > 170) continue;
        keep.add(k);
        if (!this.markers.has(k)) this.markers.set(k, this.makeMarker(s));
      }
      for (const [k, m] of this.markers) if (!keep.has(k)) { GM.scene.remove(m); m.children.forEach((o) => { if (!o.isSprite) o.material.dispose(); }); this.markers.delete(k); }
    }
    const t = performance.now() / 1000;
    // アイコン: 近いと小さく消え、遠いと見やすく大きく。中に立ったら光の柱は消す
    const cam = GM.camera.position;
    for (const m of this.markers.values()) {
      const sp = m.userData.sp, dc = Math.hypot(m.position.x - cam.x, m.position.z - cam.z);
      const k = clamp((dc - 3) / 7, 0, 1);
      sp.visible = k > 0.02;
      sp.scale.setScalar(1.1 * k * clamp(dc / 30, 1, 3.2));
      sp.position.y = 2.7 + Math.sin(t * 2) * 0.12 + (dc > 30 ? (dc - 30) * 0.03 : 0);
      m.userData.bm.visible = Math.hypot(m.position.x - fp.x, m.position.z - fp.z) > 1.6;
    }
    // いま入れる店
    this.here = null;
    if (!P.dead && P.ragT <= 0) {
      for (const s of this.near) {
        const d = Math.hypot(s.x - fp.x, s.z - fp.z);
        if (s.car ? (P.car && d < 4.2 && P.car.speed < 3) : (!P.car && d < 1.6)) { this.here = s; break; }
      }
      // 修理・塗装は MS に乗ったままでも（地面の近くで、ほぼ止まっているとき）
      if (!this.here && P.mech && P.mech.pilot && !P.mech.dead && fp.y - heightAt(fp.x, fp.z) < 9) { const v = P.mech.vel; if (!v || v.x * v.x + v.z * v.z < 36) for (const s of this.near) if (s.kind === 'garage' && Math.hypot(s.x - fp.x, s.z - fp.z) < 15) { this.here = s; break; } }
      // 車屋は歩きでも車でも
      if (!this.here && P.car) for (const s of this.near) if (s.kind === 'dealer' && Math.hypot(s.x - fp.x, s.z - fp.z) < 5 && P.car.speed < 2) { this.here = s; break; }
    }
    this.updateJob(dt);
    // GPS
    const tg = this.job && this.job.target ? this.job.target : this.waypoint;
    this.target = tg;
    if (tg) {
      this.routeT -= dt;
      if (this.routeT <= 0) this.aim(tg);
      const h = heightAt(tg.x, tg.z);
      this.tBeam.visible = true; this.tBeam.position.set(tg.x, h, tg.z); this.tBeam.material.color.set(tg.col || 0xffd24a);
      this.tRing.visible = true; this.tRing.position.set(tg.x, h + 0.08, tg.z); this.tRing.material.color.set(tg.col || 0xffd24a);
      const r = tg.r || 4; this.tRing.scale.setScalar(r / 4);
      if (this.waypoint && tg === this.waypoint && Math.hypot(tg.x - fp.x, tg.z - fp.z) < 12) { this.waypoint = null; GM.toast('目的地に着いた', 1.5); }
    } else { this.tBeam.visible = false; this.tRing.visible = false; this.route = null; }
  }
  // 行き先と道すじを今すぐ決め直す（地図を開いて止まっている間も使う）
  aim(tg = this.job && this.job.target ? this.job.target : this.waypoint) {
    const fp = this.GM.focusPos(); this.target = tg; this.routeT = this.GM.P.car ? 1.5 : 3;
    this.route = tg && Math.hypot(tg.x - fp.x, tg.z - fp.z) > 25 ? findPath(fp.x, fp.z, tg.x, tg.z, 3500) : null;
  }

  // ------------------------------------------------------------ 仕事
  sidewalkSpot(minD, maxD, from) {
    const fp = from || this.GM.focusPos();
    for (let tries = 0; tries < 40; tries++) {
      const a = Math.random() * TAU, d = minD + Math.random() * (maxD - minD);
      const x = fp.x + Math.cos(a) * d, z = fp.z + Math.sin(a) * d;
      const c = cellInfo(Math.floor(x / G), Math.floor(z / G));
      if (!c.block || c.park) continue;
      const b = c.block;
      const sides = [b.W, b.N, b.E, b.S].map((v, k) => (v ? k : -1)).filter((k) => k >= 0);
      if (!sides.length) continue;
      const k = sides[Math.floor(Math.random() * sides.length)];
      const p = sidePoint(b, k, b.sw * 0.55);
      const along = (Math.random() - 0.5) * 0.6;
      if (k === 0 || k === 2) p.z += along * (b.z1 - b.z0); else p.x += along * (b.x1 - b.x0);
      return p;
    }
    return { x: fp.x + 200, z: fp.z };
  }
  pathLen(pts, fp) { let L = 0, px = fp.x, pz = fp.z; for (const q of pts) { L += Math.hypot(q.x - px, q.z - pz); px = q.x; pz = q.z; } return L; }

  startJob(kind) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos();
    if (this.job) this.endJob(false, null, true);
    if (kind === 'race' && !P.car) { GM.toast('レースは車に乗ってから', 2.5); return false; }
    if (kind === 'taxi' && (!P.car || P.car.type !== 'taxi')) { GM.toast('タクシー（黄色い車）に乗ってから', 2.5); return false; }
    let J = { kind, t: 0, stage: 0, timer: 0, target: null };
    if (HEAVY[kind]) { J = GM.heavy.start(kind); if (!J) return false; }
    else if (kind === 'delivery') {
      J.name = '配達';
      const a = this.sidewalkSpot(120, 260);
      J.target = { x: a.x, z: a.z, col: 0xffd24a, r: 2.5, label: '荷物を受け取る' };
      J.info = '荷物を受け取りに行こう';
    } else if (kind === 'taxi') {
      J.name = 'タクシー'; J.fares = 0;
      this.nextFare(J);
    } else if (kind === 'bounty') {
      J.name = '賞金首';
      const a = this.sidewalkSpot(320, 600);
      J.spot = a; J.target = { x: a.x, z: a.z, col: 0xff4a4a, r: 8, label: '賞金首' };
      J.info = '賞金首のいる場所へ。仲間も武器を持っている';
      J.pay = 2500;
    } else if (kind === 'heat') {
      J.name = '逃走'; J.timer = 200; J.pay = 4000;
      GM.police.setLevel(3);
      J.info = '警察から逃げきろう（★ を消す）';
    } else if (kind === 'race') {
      if (!this.setupRace(J)) { GM.toast('ここではレースを始められない（広い道へ）', 2.5); return false; }
    }
    this.job = J;
    GM.ui.jobStart(J);
    void fp;
    return true;
  }
  nextFare(J) {
    const a = this.sidewalkSpot(110, 240);
    const p = this.GM.peds.add({ x: a.x, z: a.z, state: 'hail', tag: 'fare' });
    p.yaw = Math.atan2(-a.fx, -a.fz);
    J.fare = p; J.stage = 0;
    J.target = { x: a.x, z: a.z, col: 0xffd24a, r: 3, label: 'お客さん' };
    J.info = '手をあげているお客さんを迎えに行こう'; J.timer = 0;
    this.GM.ui.jobInfo(J);
  }
  endJob(ok, msg, silent) {
    const GM = this.GM, J = this.job;
    if (!J) return;
    this.job = null;
    if (J.fare && GM.peds.list.includes(J.fare)) { J.fare.tag = null; J.fare.state = 'walk'; }
    if (J.gang) for (const p of J.gang) { p.tag = null; }
    if (J.end) J.end();
    if (J.kind === 'race') GM.traffic.setCourse(null);
    for (const c of this.jobCars) { c.keep = false; if (c.exploded) GM.traffic.adopt(c); else GM.traffic.adoptDriving(c); }
    this.jobCars = [];
    for (const m of this.cps) GM.scene.remove(m);
    this.cps = [];
    if (P_frozen(GM)) GM.P.freeze = 0;
    GM.ui.jobEnd();
    if (J.sure && !ok) { if (silent) { GM.reward(J.pay, `${J.name}の報酬`); return; } ok = true; msg = `${msg || J.name}　報酬 ¥${J.pay.toLocaleString()}`; } // 報酬が確定したあと（heavyjobs.js の連続迎撃）
    if (silent) return;
    if (ok) GM.jobDone(J, msg);
    else GM.banner('失敗', msg || J.name, 'fail');
  }

  // チェックポイントの柱: 次（n = 0）は濃い紫、次の次（1）は細い水色、その先は隠す。ゴールは白
  cpLook(m, n, goal) {
    m.visible = n < 2; m.material.color.set(goal ? 0xffffff : n ? 0x5fd0ff : 0xb06aff); m.material.opacity = n ? 0.6 : 1; m.material.depthTest = !n; m.renderOrder = n ? 5 : 0; /* 次の次は、曲がり角の先でも建物ごしに見える */ m.scale.set(n ? 3.4 : 5, n ? 60 : 45, n ? 3.4 : 5); // 次の次は遠いので、少し高くして見つけやすく
  }
  // レース: 道の交差点をたどってコースを作る
  setupRace(J) {
    const GM = this.GM, car = GM.P.car, b = car.body, f = b.ax[2];
    const rq0 = roadQuery(b.pos.x, b.pos.z, 6);
    if (!rq0) return false;
    const rq = { ...rq0 }; // 使い回しの入れ物なので写しておく
    const dir = rq.tx * f.x + rq.tz * f.z >= 0 ? 1 : -1;
    const k = segAt(rq.a, rq.i, rq.s);
    // 最初の交差点（前方）
    let node = rq.a === 0 ? [rq.i, dir > 0 ? k + 1 : k] : [dir > 0 ? k + 1 : k, rq.i];
    let heading = rq.a === 0 ? [0, dir] : [dir, 0];
    const nodes = [node];
    const seen = new Set([node[0] * 100000 + node[1]]);
    const R = Math.random;
    while (nodes.length < 16) {
      const [cx, cz] = node;
      const opts = [];
      const add = (nx, nz, ok, a, i) => { if (ok && !seen.has(nx * 100000 + nz)) opts.push({ n: [nx, nz], h: [nx - cx, nz - cz], cls: lineClass(i) }); };
      add(cx, cz + 1, segExists(0, cx, cz), 0, cx); add(cx, cz - 1, segExists(0, cx, cz - 1), 0, cx);
      add(cx + 1, cz, segExists(1, cz, cx), 1, cz); add(cx - 1, cz, segExists(1, cz, cx - 1), 1, cz);
      if (!opts.length) break;
      // まっすぐ・広い道を好む
      const w = opts.map((o) => (o.h[0] === heading[0] && o.h[1] === heading[1] ? 3 : 1) * (o.cls <= 1 ? 1.6 : 1));
      let r = R() * w.reduce((a, c) => a + c, 0), pick = opts[0];
      for (let j = 0; j < opts.length; j++) { r -= w[j]; if (r <= 0) { pick = opts[j]; break; } }
      node = pick.n; heading = pick.h; nodes.push(node); seen.add(node[0] * 100000 + node[1]);
    }
    if (nodes.length < 8) return false;
    // コースの点（交差点の間を細かく）
    const pts = [];
    const start = { x: b.pos.x, z: b.pos.z };
    const n0 = nodeXZ(nodes[0][0], nodes[0][1]);
    const seg0 = Math.hypot(n0.x - start.x, n0.z - start.z);
    for (let s = 10; s < seg0 - 5; s += 10) pts.push({ x: start.x + (n0.x - start.x) * s / seg0, z: start.z + (n0.z - start.z) * s / seg0 });
    const cpIdx = [];
    for (let j = 0; j < nodes.length; j++) {
      const q = nodeXZ(nodes[j][0], nodes[j][1]);
      if (j > 0) {
        const [px, pz] = nodes[j - 1], [qx, qz] = nodes[j], a = px === qx ? 0 : 1, i = a === 0 ? px : pz; // 道の曲がりに沿わせる
        const s0 = nodeS(a, i, a === 0 ? pz : px), s1 = nodeS(a, i, a === 0 ? qz : qx), d = Math.sign(s1 - s0), L = Math.abs(s1 - s0);
        for (let s = 12; s < L - 6; s += 12) pts.push(lineCenter(a, i, s0 + d * s, {}));
      }
      pts.push({ x: q.x, z: q.z });
      if (j % 2 === 1 || j === nodes.length - 1) cpIdx.push(pts.length - 1);
    }
    J.name = 'ストリートレース'; J.pts = pts; J.cp = cpIdx; J.ci = 0; J.stage = -1; J.timer = 3.5; J.pay = [3000, 1200, 500, 0];
    // コースから街の車をどける（traffic.js）
    const ek = new Set([rq.a + ',' + rq.i + ',' + k]), nk = new Set(nodes.map((n) => n[0] + ',' + n[1]));
    nk.add(rq.a === 0 ? rq.i + ',' + (dir > 0 ? k : k + 1) : (dir > 0 ? k : k + 1) + ',' + rq.i); // スタートの後ろの交差点も
    for (let j = 1; j < nodes.length; j++) { const [px, pz] = nodes[j - 1], [qx, qz] = nodes[j]; ek.add(px === qx ? '0,' + px + ',' + Math.min(pz, qz) : '1,' + pz + ',' + Math.min(px, qx)); }
    GM.traffic.setCourse({ edges: ek, nodes: nk }, car);
    J.info = 'スタートまで…';
    // チェックポイントの柱
    for (let j = 0; j < cpIdx.length; j++) {
      const q = pts[cpIdx[j]];
      const m = this.beam(j === cpIdx.length - 1 ? 0xffffff : 0xb06aff, 5, 45);
      m.position.set(q.x, heightAt(q.x, q.z), q.z);
      this.cpLook(m, j, j === cpIdx.length - 1);
      GM.scene.add(m); this.cps.push(m);
    }
    // 走行ラインと、柱の位置の道のり
    J.line = raceLine({ a: rq.a, i: rq.i, s: rq.s, dir }, nodes); J.cpS = []; J.ms = 0; { let s = 0; for (const i of cpIdx) { s = along(J.line, pts[i].x, pts[i].z, s, 0, 420).s; J.cpS.push(s); } } J.goalS = J.cpS[J.cpS.length - 1] - 14;
    // ライバル（後ろに並ぶ）
    const types = ['coupe', 'muscle', 'hatch'];
    J.rivals = [];
    for (let j = 0; j < 3; j++) {
      const back = 9 + j * 8, q = J.line.P[Math.max(0, Math.round((45 - back) / 3))], o = j % 2 ? Math.min(1.2, q.rt) : -Math.min(1.2, q.lt), x = q.x - q.dz * o, z = q.z + q.dx * o; // ラインの上に少し左右へずらして並べる
      const t = types[j];
      const c = new Vehicle(t, CARS[t], { color: SPORT_COLORS[(j * 3 + 1) % SPORT_COLORS.length], scene: GM.scene, plateTex: GM.M.plateTex, darkRims: true });
      c.spawn(x, heightAt(x, z), z, Math.atan2(q.dx, q.dz), 0);
      GM.world.add(c.body);
      c.keep = true; c.assist.steer = false; matchCar(c, car, j); c.rival.s = along(J.line, x, z, 45 - back, 30, 30).s;
      this.jobCars.push(c); J.rivals.push(c);
    }
    GM.P.freeze = 1;
    J.target = null;
    return true;
  }

  updateJob(dt) {
    const GM = this.GM, P = GM.P, J = this.job;
    if (!J) return;
    const fp = GM.focusPos();
    J.t += dt;
    const near = (q, r) => Math.hypot(q.x - fp.x, q.z - fp.z) < r;
    if (J.upd) J.upd(dt);
    else if (J.kind === 'delivery') {
      if (J.stage === 0 && near(J.target, 2.6) && (!P.car || P.car.speed < 4)) {
        const b = this.sidewalkSpot(500, 1000, J.target);
        const path = findPath(J.target.x, J.target.z, b.x, b.z, 5000);
        const L = this.pathLen(path, J.target);
        J.stage = 1; J.timer = Math.round(L / 10.5 + 30); J.pay = Math.round((250 + L * 0.7) / 10) * 10;
        J.target = { x: b.x, z: b.z, col: 0xffd24a, r: 2.5, label: '届け先' };
        J.info = `届け先へ（報酬 ¥${J.pay.toLocaleString()}）`;
        GM.toast('荷物を受け取った！ 時間内に届けよう', 2.5); GM.ui.jobInfo(J);
      } else if (J.stage === 1) {
        J.timer -= dt;
        if (near(J.target, 2.8) && (!P.car || P.car.speed < 4)) this.endJob(true, `配達完了 ¥${J.pay.toLocaleString()}`);
        else if (J.timer <= 0) this.endJob(false, '時間切れ');
      }
    } else if (J.kind === 'taxi') {
      if (!P.car || P.car.type !== 'taxi') { if (J.stage === 1) { this.endJob(false, 'お客さんを降ろしてしまった'); } else { this.endJob(false, null, true); GM.toast(`タクシーの仕事を終えた（${J.fares} 人）`, 2.5); } return; }
      if (J.stage === 0) {
        if (!GM.peds.list.includes(J.fare) || J.fare.state !== 'hail') { this.nextFare(J); return; }
        if (near(J.target, 9) && P.car.speed < 2) {
          GM.peds.remove(J.fare); J.fare = null;
          const b = this.sidewalkSpot(300, 900);
          const path = findPath(fp.x, fp.z, b.x, b.z, 5000);
          const L = this.pathLen(path, fp);
          J.stage = 1; J.timer = Math.round(L / 9 + 25); J.L = L;
          J.target = { x: b.x, z: b.z, col: 0xffd24a, r: 3, label: '行き先' };
          J.info = 'お客さんを行き先へ';
          GM.toast('お客さんが乗った', 2); GM.ui.jobInfo(J);
        }
      } else {
        J.timer -= dt;
        if (near(J.target, 10) && P.car.speed < 2) {
          const pay = Math.round((120 + J.L * 0.45 + Math.max(0, J.timer) * 6) / 10) * 10;
          J.fares++;
          GM.reward(pay, `運賃（${J.fares} 人目）`, Math.max(5, Math.round(pay / 60)));
          GM.CS.jobs++; GM.J.setBest('cityJobs', GM.CS.jobs);
          this.nextFare(J);
        } else if (J.timer <= -30) { GM.toast('お客さんが怒って降りた…', 2.5); this.nextFare(J); }
      }
    } else if (J.kind === 'bounty') {
      if (!J.gang && near(J.spot, 140)) {
        J.gang = [];
        const n = 3 + Math.floor(Math.random() * 2);
        for (let k = 0; k < n; k++) {
          const a = k / n * TAU;
          const boss = k === 0;
          const p = GM.peds.add({ role: 'gang', state: 'armed', x: J.spot.x + Math.cos(a) * (boss ? 0 : 3), z: J.spot.z + Math.sin(a) * (boss ? 0 : 3), weapon: boss ? 'smg' : ['pistol', 'shotgun', 'pistol', 'smg'][k % 4], boss, tag: 'bounty', speed: 4.5 });
          J.gang.push(p);
        }
        J.boss = J.gang[0];
        J.info = '赤い服の賞金首をたおそう';
        GM.ui.jobInfo(J);
      }
      if (J.boss) {
        J.target = { x: J.boss.pos.x, z: J.boss.pos.z, col: 0xff4a4a, r: 2, label: '賞金首' };
        if (J.boss.state === 'dead') { GM.police.addHeat(5); this.endJob(true, `賞金首をたおした ¥${J.pay.toLocaleString()}`); }
      }
    } else if (J.kind === 'heat') {
      J.timer -= dt;
      if (GM.police.level === 0) this.endJob(true, `逃げきった ¥${J.pay.toLocaleString()}`);
      else if (J.timer <= 0) this.endJob(false, '逃げきれなかった');
    } else if (J.kind === 'race') this.updateRace(J, dt);
  }
  updateRace(J, dt) {
    const GM = this.GM, P = GM.P;
    if (J.stage === -1) {
      J.timer -= dt;
      const n = Math.ceil(J.timer - 0.5);
      if (n !== J.cd && n >= 0) { J.cd = n; GM.banner(n > 0 ? String(n) : 'GO!', n > 0 ? 'ストリートレース' : '', 'count'); GM.beep(n > 0 ? 600 : 1200); }
      for (const c of J.rivals) { c.input.up = 0; c.input.down = 1; c.input.hand = 1; }
      if (J.timer <= 0.5) { J.stage = 0; GM.P.freeze = 0; J.t = 0; J.info = ''; }
      return;
    }
    if (!P.car) { this.endJob(false, '車を降りてしまった'); return; }
    const pts = J.pts;
    // プレイヤーのチェックポイント
    const cq = pts[J.cp[J.ci]];
    const fp = GM.focusPos();
    if (Math.hypot(cq.x - fp.x, cq.z - fp.z) < 17) {
      this.cps[J.ci].visible = false;
      J.ci++;
      GM.beep(900);
      if (J.ci >= J.cp.length) {
        const place = 1 + J.rivals.filter((c) => c.rival.done).length;
        const pay = J.pay[place - 1];
        J.place = place;
        if (pay > 0) this.endJob(true, `${place} 位 ¥${pay.toLocaleString()}`); else this.endJob(false, `${place} 位（賞金なし）`);
        return;
      }
      for (let j = J.ci; j < Math.min(J.ci + 2, J.cp.length); j++) this.cpLook(this.cps[j], j - J.ci, j === J.cp.length - 1);
    }
    // 自分の道のり: 通った柱と次の柱のあいだで、ラインに沿って測る（直線距離だと、曲がり角で順位がずれる）
    { const lo = J.ci ? J.cpS[J.ci - 1] - 15 : 0, hi = J.cpS[J.ci]; J.ms = clamp(along(J.line, fp.x, fp.z, lo, 0, hi - lo).s, lo, hi); }
    // ライバル
    const racers = [...J.rivals, P.car];
    for (const c of J.rivals) {
      if (c.rival.done) { c.input.up = 0; c.input.down = 1; continue; }
      raceDrive(c, J.line, dt, J.ms, racers);
      if (c.rival.s >= J.goalS) c.rival.done = true;
    }
    // 順位
    let place = 1; for (const c of J.rivals) if (c.rival.done || c.rival.s > J.ms) place++;
    J.info = `${place} 位 / 4　チェックポイント ${J.ci} / ${J.cp.length}`;
    J.target = { x: cq.x, z: cq.z, col: 0xb06aff, r: 6, label: 'チェックポイント' };
    const c2 = pts[J.cp[J.ci + 1]]; J.target2 = c2 ? { x: c2.x, z: c2.z, col: 0x5fd0ff } : null; // 次の次（地図の印）
    GM.ui.jobInfo(J);
  }
}
function P_frozen(GM) { return GM.P.freeze > 0; }
export { ROADS, lanePoint, clamp };
