// 武器: 素手・ピストル・SMG・ショットガン・ライフル・スナイパーライフル・ロケットランチャー・ホーミングランチャー。当たり判定（人・車・建物・地面）、弾道・発砲炎・音
import * as THREE from 'three';
import { heightAt, floorAt } from './world.js';
import { clamp } from './noise.js';
import { finRay } from './fins.js';

const V = THREE.Vector3;
export const WEAPONS = {
  fist: { name: '素手', melee: true, dmg: 14, rate: 0.42 },
  pistol: { name: 'ピストル', dmg: 26, rate: 0.24, spread: 0.011, mag: 12, reload: 1.3, range: 95, price: 800, ammo: [24, 80], gun: 1, snd: [3200, 0.16, 1] },
  smg: { name: 'サブマシンガン', dmg: 15, rate: 0.075, spread: 0.028, mag: 30, reload: 1.7, range: 70, price: 2600, ammo: [60, 160], gun: 2, auto: true, snd: [4200, 0.11, 0.75] },
  shotgun: { name: 'ショットガン', dmg: 12, pellets: 8, rate: 0.85, spread: 0.075, mag: 6, reload: 2.3, range: 38, price: 3600, ammo: [12, 140], gun: 2, snd: [1800, 0.32, 1.35] },
  rifle: { name: 'ライフル', dmg: 31, rate: 0.11, spread: 0.012, mag: 30, reload: 1.9, range: 170, price: 7200, ammo: [60, 260], gun: 2, auto: true, snd: [3800, 0.18, 1.1] },
  // 構えるとスコープ（一人称・ホイールで倍率）。構えずに撃つと大きくずれる（hip）
  sniper: { name: 'スナイパーライフル', dmg: 150, rate: 1.25, spread: 0.0012, hip: 0.05, mag: 5, reload: 2.6, range: 600, price: 15000, ammo: [10, 500], gun: 3, scope: true, snd: [2600, 0.32, 1.7] },
  // 砲弾（police.addShell）を撃つ。直撃した車は爆発する
  rocket: { name: 'ロケットランチャー', dmg: 0, rate: 1.4, spread: 0.004, mag: 1, reload: 2.6, range: 400, price: 30000, ammo: [3, 2400], gun: 4, rocket: true, snd: [900, 0.45, 1.5] },
  // 照準の近くの車・飛行機・ヘリ・ジムを追いかける（toys.novaTarget で選ぶ）。店では売らない（secret。島のどこかに隠してある: secrets.js）
  homing: { name: 'ホーミングランチャー', dmg: 0, rate: 1.6, spread: 0.004, mag: 1, reload: 2.8, range: 1500, secret: true, gun: 4, rocket: true, homing: true, snd: [900, 0.45, 1.5] },
};
export const WEAPON_ORDER = ['fist', 'pistol', 'smg', 'shotgun', 'rifle', 'sniper', 'rocket', 'homing'];

const _o = new V(), _d = new V(), _p = new V(), _q = new V(), _m = new V(), _n = new V();
const MAXT = 96;

export class Arms {
  constructor(GM) {
    this.GM = GM;
    // 弾道（細い線）
    const g = new THREE.BufferGeometry();
    this.tPos = new Float32Array(MAXT * 6); this.tCol = new Float32Array(MAXT * 6); this.tLife = new Float32Array(MAXT);
    g.setAttribute('position', new THREE.BufferAttribute(this.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.tCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracers = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.tracers.frustumCulled = false; this.tracers.renderOrder = 4;
    GM.scene.add(this.tracers);
    this.ti = 0;
    // 発砲炎の光
    this.flash = new THREE.PointLight(0xffb060, 0, 9, 2);
    GM.scene.add(this.flash);
    this.flashT = 0;
    this.hits = [];
  }

  // ------------------------------------------------------------ 当たり判定
  // 線分 o + d*t (0..range) で最初に当たるもの
  ray(o, d, range, ignore = null, tmin = 0) {
    const GM = this.GM;
    let best = range, hit = { kind: null, t: range, obj: null, head: false };
    // 建物
    const f = GM.chunks.segmentHit(o.x, o.y, o.z, o.x + d.x * range, o.y + d.y * range, o.z + d.z * range, 0, true);
    if (f < 1) { best = f * range; hit = { kind: 'world', t: best, obj: null }; }
    // 地面（坂や丘も、弾の道にそって調べる）
    if (o.y < heightAt(o.x, o.z) - 1.2) {
      // 地下（地下鉄）では地下の床
      if (d.y < -0.002) {
        const gh = (x, z) => floorAt(x, z, o.y);
        let t = (o.y - gh(o.x, o.z)) / -d.y;
        for (let k = 0; k < 2 && t < best; k++) t = (o.y - gh(o.x + d.x * t, o.z + d.z * t)) / -d.y;
        if (t > tmin && t < best) { best = t; hit = { kind: 'ground', t, obj: null }; }
      }
    } else if (d.y < 0.5) {
      const above = (t) => o.y + d.y * t - heightAt(o.x + d.x * t, o.z + d.z * t);
      let a = Math.max(0, tmin), c = above(a);
      while (c > 0 && a < best) {
        const b = Math.min(best, a + clamp(c * 0.8, 1, 12)), cb = above(b);
        if (cb <= 0) {
          let lo = a, hi = b;
          for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (above(m) > 0) lo = m; else hi = m; }
          best = hi; hit = { kind: 'ground', t: hi, obj: null };
          break;
        }
        a = b; c = cb;
      }
    }
    // 人
    const dxz = d.x * d.x + d.z * d.z;
    const people = GM.peds.list;
    for (let i = -1; i < people.length; i++) {
      const p = i < 0 ? (GM.P.car || GM.P.mech || GM.P.dead ? null : GM.P) : people[i];
      if (!p || p === ignore || (i >= 0 && p.state === 'dead' && p.person.lie > 0.9)) continue;
      const px = p.pos.x, pz = p.pos.z;
      const lying = i >= 0 && p.person.lie > 0.5;
      if (dxz < 1e-6) continue;
      const t0 = ((px - o.x) * d.x + (pz - o.z) * d.z) / dxz;
      if (t0 < tmin || t0 > best + 1) continue;
      const cx = o.x + d.x * t0 - px, cz = o.z + d.z * t0 - pz, h2 = cx * cx + cz * cz;
      const r = lying ? 0.7 : 0.33;
      if (h2 > r * r) continue;
      const t = t0 - Math.sqrt(r * r - h2) / Math.sqrt(dxz);
      const y = o.y + d.y * Math.max(t, t0 * 0.5 + t * 0.5) - p.pos.y;
      if (lying ? (y < -0.1 || y > 0.6) : (y < 0 || y > 1.85)) continue;
      if (t < best && t > tmin) { best = t; hit = { kind: i < 0 ? 'player' : 'ped', t, obj: p, head: !lying && y > 1.52 }; }
    }
    // 車
    for (const c of GM.allCars()) {
      if (c === ignore || c === this.skip) continue;
      const b = c.body;
      const qx = b.pos.x - o.x, qy = b.pos.y - o.y, qz = b.pos.z - o.z;
      const along = qx * d.x + qy * d.y + qz * d.z;
      const R = Math.max(4, c.cullR || 0, c.hitR || 0); // 大きな飛行機は中心から遠い所にも当たる
      if (along < -R - 1 || along > best + R + 1) continue;
      const perp2 = qx * qx + qy * qy + qz * qz - along * along;
      if (perp2 > R * R) continue;
      for (const sh of b.shapes) {
        let t0 = -Infinity, t1 = Infinity;
        const ox = o.x - sh.wc.x, oy = o.y - sh.wc.y, oz = o.z - sh.wc.z;
        let ok = true;
        for (let k = 0; k < 3; k++) {
          const A = b.ax[k];
          const oo = ox * A.x + oy * A.y + oz * A.z, dd = d.x * A.x + d.y * A.y + d.z * A.z, h = sh.h[k];
          if (Math.abs(dd) < 1e-9) { if (oo < -h || oo > h) { ok = false; break; } continue; }
          let ta = (-h - oo) / dd, tb = (h - oo) / dd;
          if (ta > tb) { const tt = ta; ta = tb; tb = tt; }
          if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
          if (t0 > t1) { ok = false; break; }
        }
        if (ok && t0 > tmin && t0 < best) { best = t0; hit = { kind: 'car', t: t0, obj: c }; }
      }
    }
    // ヘリ
    const H = GM.police.heli;
    if (H && !H.down) {
      const qx = H.pos.x - o.x, qy = H.pos.y - o.y, qz = H.pos.z - o.z;
      const along = qx * d.x + qy * d.y + qz * d.z;
      if (along > tmin && along < best) {
        const perp2 = qx * qx + qy * qy + qz * qz - along * along;
        if (perp2 < 2.6 * 2.6) { best = along - Math.sqrt(2.6 * 2.6 - perp2); hit = { kind: 'heli', t: best, obj: H }; }
      }
    }
    // ジム
    for (const MK of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) { if (MK === ignore) continue; const t = MK.rayHit(o, d, best); if (t > tmin && t < best) { best = t; hit = { kind: 'mech', t, obj: MK }; } }
    // ν のファンネル（自分のものは除く）
    { const q = finRay(GM, !ignore || ignore === GM.P ? GM.P.mech || ignore : ignore, o, d, best); if (q && q.t > tmin) { best = q.t; hit = { kind: 'fin', t: best, obj: q.obj }; } }
    // 電車の乗客
    if (GM.rail) { const hp = GM.rail.rayPassengers(o, d, best, tmin); if (hp) { best = hp.t; hit = hp; } }
    // オンラインの相手
    if (GM.net && GM.net.on) { const h2 = GM.net.rayHit(o, d, best, tmin); if (h2) { best = h2.t; hit = h2; } }
    hit.t = best;
    return hit;
  }

  // ------------------------------------------------------------ プレイヤーの発砲
  // scoped: スコープ。目の位置から赤い点へまっすぐ飛ぶ（銃口は目より低く、手前の物に引っかかるので使わない。ばらつきもなし）
  playerFire(w, muzzle, camPos, camDir, spreadMul, scoped = false) {
    const GM = this.GM, W = WEAPONS[w];
    const n = W.pellets || 1;
    // 照準点: カメラの視線で最初に当たる場所（プレイヤーより手前は無視）
    const toPlayer = (GM.P.pos.x - camPos.x) * camDir.x + (GM.P.pos.y + 1.4 - camPos.y) * camDir.y + (GM.P.pos.z - camPos.z) * camDir.z;
    const aim = scoped ? { t: W.range } : this.ray(camPos, camDir, W.range + 10, GM.P, Math.max(0.5, toPlayer + 0.4));
    _q.copy(camPos).addScaledVector(camDir, aim.t);
    let hitAny = false, killed = false;
    for (let k = 0; k < n; k++) {
      const from = scoped ? camPos : muzzle;
      _d.subVectors(_q, from).normalize();
      const s = scoped ? 0 : W.spread * spreadMul;
      _d.x += (Math.random() - 0.5) * 2 * s; _d.y += (Math.random() - 0.5) * 2 * s; _d.z += (Math.random() - 0.5) * 2 * s;
      _d.normalize();
      const h = this.ray(from, _d, W.range, GM.P, 0.05);
      _p.copy(from).addScaledVector(_d, h.t);
      this.tracer(muzzle, _p, k === 0 ? 1 : 0.5);
      const r = this.impact(h, _p, _d, W.dmg, true);
      if (r) { hitAny = true; if (r === 2) killed = true; }
      if (k === 0 && GM.cheats && GM.cheats.bakudan && h.kind && h.t > 6 && h.t < W.range - 0.5) GM.boom(_p.clone(), 5, true, 0.6); // チート: 当たると爆発する弾
    }
    this.muzzleFx(muzzle, camDir);
    this.sound(w, muzzle, 1);
    if (GM.net && GM.net.on) GM.net.shot(w, muzzle, _p);
    GM.peds.alarm(muzzle, 48, 1);
    GM.crime(0, muzzle, 'gun');
    return { hit: hitAny, killed };
  }

  // 車に付けた武器（carfree.js の fireGuns）。銃口の向きへまっすぐ飛ぶ。自分の車には当たらない
  carFire(w, muzzle, dir, car) {
    const GM = this.GM, W = WEAPONS[w], n = W.pellets || 1; this.skip = car;
    for (let k = 0; k < n; k++) {
      _d.copy(dir); const s = W.spread; _d.x += (Math.random() - 0.5) * 2 * s; _d.y += (Math.random() - 0.5) * 2 * s; _d.z += (Math.random() - 0.5) * 2 * s; _d.normalize();
      const h = this.ray(muzzle, _d, W.range, GM.P, 0.02); _p.copy(muzzle).addScaledVector(_d, h.t);
      this.tracer(muzzle, _p, k === 0 ? 1 : 0.5); this.impact(h, _p, _d, W.dmg, true);
    }
    this.skip = null; this.muzzleFx(muzzle, dir); this.sound(w, muzzle, 1);
    if (GM.net && GM.net.on) GM.net.shot(w, muzzle, _p);
    GM.peds.alarm(muzzle, 48, 1); GM.crime(0, muzzle, 'gun');
  }

  // 当たった先の処理。戻り値: 0 なし 1 命中 2 たおした
  impact(h, point, dir, dmg, byPlayer) {
    const GM = this.GM, E = GM.effects;
    if (!h.kind) return 0;
    if (h.kind === 'ped') {
      const p = h.obj;
      const dead = GM.peds.hurt(p, dmg * (0.85 + Math.random() * 0.3), { byPlayer, dir: _n.set(dir.x, 0, dir.z).normalize(), knock: dmg > 25 ? 1.5 : 0, head: h.head });
      E.smoke.emit(point.x, point.y, point.z, dir.x * 1.5, 0.6, dir.z * 1.5, 0.5, 0.15, 0.6, 0.45, 0.42, 0.4, 0.35, 1.5, 0);
      if (byPlayer && p.role === 'cop') GM.P.shotCop = true;
      return dead ? 2 : 1;
    }
    if (h.kind === 'fin') { h.obj.hurt(dmg * 0.6, byPlayer, point); this.ping(point, 0.8); return 1; }
    if (h.kind === 'pas') { // 電車の乗客
      const r = GM.rail.hurtPassenger(h.car, h.obj, dmg * (h.head ? 2.6 : 1), _n.set(dir.x, 0, dir.z).normalize());
      E.smoke.emit(point.x, point.y, point.z, dir.x * 1.5, 0.6, dir.z * 1.5, 0.5, 0.15, 0.6, 0.45, 0.42, 0.4, 0.35, 1.5, 0);
      return r;
    }
    if (h.kind === 'npc') { // オンライン: ほかの人の画面の人・車・ヘリ
      if (byPlayer) GM.net.world.hurt(h, dmg, dir);
      if (h.sub === 'ped') E.smoke.emit(point.x, point.y, point.z, dir.x * 1.5, 0.6, dir.z * 1.5, 0.5, 0.15, 0.6, 0.45, 0.42, 0.4, 0.35, 1.5, 0); else this.ping(point, 1);
      return 1;
    }
    if (h.kind === 'remote') {
      if (byPlayer) GM.net.hit(h.obj, dmg, { head: h.head, car: h.car });
      if (h.car) this.ping(point, 1); else E.smoke.emit(point.x, point.y, point.z, dir.x * 1.5, 0.6, dir.z * 1.5, 0.5, 0.15, 0.6, 0.45, 0.42, 0.4, 0.35, 1.5, 0);
      return 1;
    }
    if (h.kind === 'player') { GM.damagePlayer(dmg, { from: point.clone().addScaledVector(dir, -5) }); return 1; }
    if (h.kind === 'car') {
      const c = h.obj;
      GM.hurtCar(c, dmg * 1.6, byPlayer);
      for (let k = 0; k < 6; k++) E.glow.emit(point.x, point.y, point.z, -dir.x * 3 + (Math.random() - 0.5) * 4, Math.random() * 3, -dir.z * 3 + (Math.random() - 0.5) * 4, 0.2 + Math.random() * 0.2, 0.05, 0.02, 6, 3.6, 1.4, 1, 1.5, -9.8);
      this.ping(point, 1);
      if (byPlayer && c.cop) GM.crime(0.8, point, 'copcar');
      return 1;
    }
    if (h.kind === 'mech') { if (byPlayer) h.obj.hurt(dmg * 0.12, true, point); this.ping(point, 0.8); return 1; }
    if (h.kind === 'heli') { GM.police.hurtHeli(dmg, byPlayer); this.ping(point, 0.8); return 1; }
    // 建物・地面: ほこりと火花
    for (let k = 0; k < 4; k++) E.glow.emit(point.x, point.y, point.z, -dir.x * 2 + (Math.random() - 0.5) * 3, Math.random() * 2.5, -dir.z * 2 + (Math.random() - 0.5) * 3, 0.15 + Math.random() * 0.15, 0.04, 0.02, 6, 3.4, 1.2, 1, 1.5, -9.8);
    E.smoke.emit(point.x - dir.x * 0.1, point.y - dir.y * 0.1, point.z - dir.z * 0.1, -dir.x * 0.6, 0.3, -dir.z * 0.6, 0.9, 0.15, 0.9, 0.62, 0.6, 0.56, 0.4, 1.5, 0);
    return 0;
  }

  // ------------------------------------------------------------ NPC の発砲
  npcFire(p, w) {
    const GM = this.GM, P = GM.P, W = WEAPONS[w] || WEAPONS.pistol;
    const tgt = P.car ? P.car.body.pos : P.pos;
    _m.set(p.pos.x + Math.sin(p.yaw) * 0.45 - Math.cos(p.yaw) * 0.18, p.pos.y + 1.38, p.pos.z + Math.cos(p.yaw) * 0.45 + Math.sin(p.yaw) * 0.18);
    _q.set(tgt.x, tgt.y + (P.car ? 0.7 : 1.1), tgt.z);
    const d = _m.distanceTo(_q);
    // 命中率: 距離・動き・しゃがみ
    const mv = P.car ? P.car.speed : Math.hypot(P.vel.x, P.vel.z);
    let acc = (p.role === 'cop' ? 0.5 : 0.36) * clamp(1.25 - d / 45, 0.1, 1) * clamp(1.15 - mv / 14, 0.25, 1);
    if (P.ragT > 0) acc *= 0.6;
    const n = W.pellets ? 4 : 1;
    for (let k = 0; k < n; k++) {
      const miss = Math.random() > acc;
      _d.subVectors(_q, _m).normalize();
      const s = miss ? 0.045 + Math.random() * 0.05 : 0.004;
      _d.x += (Math.random() - 0.5) * 2 * s; _d.y += (Math.random() - 0.5) * s + (miss ? 0.02 : 0); _d.z += (Math.random() - 0.5) * 2 * s;
      _d.normalize();
      const h = this.ray(_m, _d, Math.min(W.range, 90), p, 0.1);
      _p.copy(_m).addScaledVector(_d, h.t);
      this.tracer(_m, _p, 0.7);
      if (h.kind === 'player' || (h.kind === 'car' && h.obj === P.car)) {
        if (h.kind === 'car') { GM.hurtCar(P.car, W.dmg * 1.3, false); if (Math.random() < 0.25) GM.damagePlayer(W.dmg * 0.35, { from: _m }); this.ping(_p, 1); }
        else GM.damagePlayer(W.dmg * (p.role === 'cop' ? 0.55 : 0.5), { from: _m });
      } else if (h.kind === 'ped' && h.obj.role === 'civ') this.impact(h, _p, _d, W.dmg * 0.6, false);
      else if (h.kind === 'world' || h.kind === 'ground') this.impact(h, _p, _d, 0, false);
      else if (h.kind === 'car') GM.hurtCar(h.obj, W.dmg * 0.8, false);
    }
    this.muzzleFx(_m, _d);
    this.sound(w, _m, 0.8);
    if (GM.net && GM.net.on) GM.net.shot(w, _m, _p);
    GM.peds.alarm(_m, 40, 1);
  }

  // ------------------------------------------------------------ 見た目
  tracer(a, b, bright) {
    const i = this.ti; this.ti = (this.ti + 1) % MAXT;
    const P = this.tPos;
    // 銃口から少し先から始める
    P[i * 6] = a.x + (b.x - a.x) * 0.02; P[i * 6 + 1] = a.y + (b.y - a.y) * 0.02; P[i * 6 + 2] = a.z + (b.z - a.z) * 0.02;
    P[i * 6 + 3] = b.x; P[i * 6 + 4] = b.y; P[i * 6 + 5] = b.z;
    this.tLife[i] = 0.07 * bright + 0.02;
  }
  muzzleFx(p, d) {
    const E = this.GM.effects;
    for (let k = 0; k < 5; k++) E.glow.emit(p.x + d.x * 0.15, p.y + d.y * 0.15, p.z + d.z * 0.15, d.x * (3 + Math.random() * 5) + (Math.random() - 0.5), d.y * 4 + (Math.random() - 0.5), d.z * (3 + Math.random() * 5) + (Math.random() - 0.5), 0.035 + Math.random() * 0.03, 0.22, 0.08, 6, 3.2, 1.2, 1, 1, 0);
    E.smoke.emit(p.x + d.x * 0.3, p.y, p.z + d.z * 0.3, d.x * 0.8, 0.3, d.z * 0.8, 0.7, 0.1, 0.6, 0.7, 0.7, 0.7, 0.18, 1, 0.2);
    this.flash.position.copy(p).addScaledVector(d, 0.3);
    this.flash.intensity = 30; this.flashT = 0.05;
  }
  ping(p, vol) {
    const A = this.GM.audio;
    if (!A.ctx || A.ctx.state !== 'running') return;
    const t = A.ctx.currentTime, o = A.out(p);
    A.metal(o, t, 0.12 * vol, 2.2 + Math.random(), 0.25);
  }
  sound(w, pos, vol) {
    const A = this.GM.audio;
    if (!A.ctx || A.ctx.state !== 'running') return;
    const W = WEAPONS[w] || WEAPONS.pistol, [f, dur, g] = W.snd;
    const t = A.ctx.currentTime, o = A.out(pos);
    A.noiseBurst(o, t, dur, 'lowpass', f * (0.9 + Math.random() * 0.2), 260, 0.9, 1.1 * g * vol);
    A.tone(o, t, 0.12, 'sine', 130 * g, 40, 0.9 * g * vol);
    A.noiseBurst(o, t, 0.03, 'highpass', 5000, 3000, 0.7, 0.5 * vol);
    // 街のこだま
    A.noiseBurst(o, t + 0.09 + Math.random() * 0.04, dur * 2.2, 'bandpass', 900, 260, 0.7, 0.16 * g * vol);
    A.noiseBurst(o, t + 0.24 + Math.random() * 0.08, dur * 3, 'lowpass', 700, 160, 0.6, 0.08 * g * vol);
  }
  click() {
    const A = this.GM.audio;
    if (!A.ctx || A.ctx.state !== 'running') return;
    const t = A.ctx.currentTime;
    A.tone(A.sfx, t, 0.03, 'square', 1800, 900, 0.06);
  }
  reloadSound() {
    const A = this.GM.audio;
    if (!A.ctx || A.ctx.state !== 'running') return;
    const t = A.ctx.currentTime;
    A.tone(A.sfx, t, 0.05, 'square', 600, 300, 0.05);
    A.noiseBurst(A.sfx, t + 0.25, 0.06, 'bandpass', 2500, 1800, 2, 0.12);
    A.tone(A.sfx, t + 0.5, 0.04, 'square', 900, 500, 0.06);
  }

  update(dt) {
    const P = this.tPos, C = this.tCol, L = this.tLife;
    for (let i = 0; i < MAXT; i++) {
      if (L[i] > 0) L[i] -= dt;
      const a = Math.max(0, L[i]) / 0.09;
      const r = 1 * a, g = 0.82 * a, b = 0.5 * a;
      C[i * 6] = r * 0.25; C[i * 6 + 1] = g * 0.25; C[i * 6 + 2] = b * 0.25; C[i * 6 + 3] = r; C[i * 6 + 4] = g; C[i * 6 + 5] = b;
      if (L[i] <= 0) { P[i * 6 + 3] = P[i * 6]; P[i * 6 + 4] = P[i * 6 + 1]; P[i * 6 + 5] = P[i * 6 + 2]; }
    }
    this.tracers.geometry.attributes.position.needsUpdate = true;
    this.tracers.geometry.attributes.color.needsUpdate = true;
    this.flashT -= dt;
    if (this.flashT <= 0) this.flash.intensity = 0;
  }
}
