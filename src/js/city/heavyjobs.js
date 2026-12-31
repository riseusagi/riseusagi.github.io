// とても難しいが報酬の大きい仕事（places.js の仕事として動く）: 現金輸送車・要人の護送・巨大兵器の迎撃・一発だけの狙撃
import * as THREE from 'three';
import { heightAt, roadQuery, lanePoint } from './world.js';
import { findPath, navDrive } from './police.js';
import { Vehicle } from './vehicle.js';
import { CARS } from './cars.js';
import { randomLook } from './human.js';
import { clamp } from './noise.js';
import { spawnCpu, CPU_ORDER } from './mscpu.js';

const V = THREE.Vector3, TAU = Math.PI * 2, R = Math.random;
const _lp = { x: 0, z: 0, dx: 0, dz: 0 }, _v = new V();
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const yen = (n) => '¥' + n.toLocaleString('ja-JP');
export const HEAVY = {
  convoy: { name: '現金輸送車の強奪', pay: 600000, desc: '護衛つきの輸送車を止めて奪い、★★★★★ の中を受け渡し場所まで運ぶ' },
  escort: { name: '要人の護送', pay: 500000, desc: '要人を車に乗せて長い道のりを運ぶ。武装した車が次々に襲ってくる（車が必要）' },
  siege: { name: '巨大兵器の連続迎撃', pay: 1000000, desc: '4 回に分けて降りてくる敵のモビルスーツ、計 10 機を 8 分以内に全滅させる。そのあとは強敵が 1 機ずつ現れ、たおすたびに報酬が 50 万円ずつ増えて全回復する。最後の 1 機をたおすと、その機体が手に入る' },
  snipe: { name: '一発だけの狙撃', pay: 300000, desc: '屋上から、人混みを歩く標的を狙う。弾は 1 発、時間は 45 秒' },
};
// 道の上の場所（向きは to の方、なければ道なり）
function roadNear(GM, at, min, max, to) {
  for (let i = 0; i < 40; i++) {
    const a = R() * TAU, d = min + R() * (max - min), x = at.x + Math.cos(a) * d, z = at.z + Math.sin(a) * d, q = roadQuery(x, z, 30); if (!q) continue;
    const dir = to ? (q.tx * (to.x - x) + q.tz * (to.z - z) >= 0 ? 1 : -1) : R() < 0.5 ? 1 : -1;
    lanePoint(q.a, q.i, q.s, dir, 0, _lp); const d2 = dist(_lp, at); if (d2 < min * 0.7) continue;
    if (GM.allCars().some((c) => dist(c.body.pos, _lp) < 9)) continue;
    return { x: _lp.x, z: _lp.z, yaw: Math.atan2(_lp.dx, _lp.dz) };
  }
  return null;
}
const pathLen = (p) => { let l = 0; for (let i = 1; i < p.length; i++) l += dist(p[i], p[i - 1]); return l; };

export class HeavyJobs {
  constructor(GM) {
    this.GM = GM; const C = GM.CS;
    if (C.sb) { if (C.sb.n) C.guns.sniper = C.sb.n; else delete C.guns.sniper; delete C.sb; } // 狙撃の途中で閉じた: 元の弾数に戻す
  }
  start(kind) {
    const H = HEAVY[kind], J = { kind, heavy: true, name: H.name, pay: H.pay, t: 0, stage: 0, timer: 0, target: null };
    return this[kind](J) === false ? null : J;
  }
  info(J, s) { if (J.info !== s) { J.info = s; this.GM.ui.jobInfo(J); } }
  win(J, s) { this.GM.places.endJob(true, `${s} ${yen(J.pay)}`); }
  lose(s) { this.GM.places.endJob(false, s); }
  car(type, s, color, speed = 0) {
    const GM = this.GM, c = new Vehicle(type, CARS[type], { color, scene: GM.scene, plateTex: GM.M.plateTex, darkRims: true });
    c.spawn(s.x, heightAt(s.x, s.z), s.z, s.yaw, speed); GM.world.add(c.body); c.keep = true; c.assist.steer = false; c.fT = 1 + R(); GM.places.jobCars.push(c); return c;
  }
  scrap(c) { const L = this.GM.places.jobCars, i = L.indexOf(c); if (i < 0) return; L.splice(i, 1); this.GM.world.remove(c.body); c.dispose(); }
  stop(c) { c.input.up = 0; c.input.down = c.speed > 1 ? 1 : 0; c.input.hand = 1; c.input.steer = 0; }
  // 車の窓から撃つ
  gun(c, dt, range) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos(), b = c.body.pos; if ((c.fT -= dt) > 0) return;
    const d = dist(b, fp); if (d > range || P.dead || GM.playerDown() || !GM.lineClear(b.x, b.y + 1.7, b.z, fp.x, fp.y + 1.2, fp.z)) { c.fT = 0.4; return; }
    c.fN = (c.fN || 0) + 1; c.fT = c.fN % 7 ? 0.13 : 1.3 + R();
    GM.arms.npcFire({ pos: _v.set(b.x, b.y + 0.4, b.z), yaw: Math.atan2(fp.x - b.x, fp.z - b.z), role: 'gang' }, 'smg');
  }
  // 相手の車を追う
  chase(c, dt, to, vmax) {
    const b = c.body.pos, d = dist(b, to); c.pT = (c.pT || 0) - dt;
    if (d < 45) c.pp = [{ x: to.x, z: to.z }]; else if (c.pT <= 0 || !c.pp || c.pp.length < 2) { c.pT = 1.6 + R() * 0.6; c.pp = findPath(b.x, b.z, to.x, to.z, 2500); }
    c.input.hand = 0; if (c.pp && c.pp.length) navDrive(c, c.pp, dt, { vmax: d < 14 ? Math.max(5, vmax * 0.6) : vmax, avoid: this.GM.traffic.cars });
  }

  // ------------------------------------------------------------ 現金輸送車
  convoy(J) {
    const GM = this.GM, s = roadNear(GM, GM.focusPos(), 300, 420); if (!s) { GM.toast('ここでは始められない（街の中へ）', 2.5); return false; }
    J.route = this.tour(s); if (J.route.length < 4) { GM.toast('ここでは始められない（街の中へ）', 2.5); return false; }
    const q = J.route[1], yaw = Math.atan2(q.x - s.x, q.z - s.z), fx = Math.sin(yaw), fz = Math.cos(yaw), at = (d) => ({ x: s.x + fx * d, z: s.z + fz * d, yaw });
    J.truck = this.car('truck', at(0), 0x24382e, 6); J.guard = [this.car('suv', at(14), 0x101214, 6), this.car('suv', at(-14), 0x101214, 6), this.car('suv', at(-26), 0x101214, 6)];
    J.timer = 420; J.info = '輸送車に追いつき、撃つかぶつけて止めよう（壊しすぎると爆発する）';
    J.upd = (dt) => this.convoyStep(J, dt); return true;
  }
  tour(s) { // 街の中を回る道すじ
    const L = []; let a = s;
    for (let i = 0; i < 4; i++) { const g = R() * TAU, b = { x: s.x + Math.cos(g) * 700, z: s.z + Math.sin(g) * 700 }, p = findPath(a.x, a.z, b.x, b.z, 3000); if (p.length < 2) continue; L.push(...p); a = p[p.length - 1]; }
    return L;
  }
  convoyStep(J, dt) {
    const GM = this.GM, P = GM.P, T = J.truck, b = T.body.pos, fp = GM.focusPos(), mine = P.car === T;
    if (T.exploded) return this.lose('輸送車が爆発した');
    // 装甲: 傷みにくい
    if (T.health < T.hq) T.health = T.hq - (T.hq - T.health) * (J.stage ? 0.16 : 0.35); T.hq = T.health;
    J.timer -= dt; if (J.timer <= 0) return this.lose(J.stage === 2 ? '時間切れ' : '輸送車に逃げられた');
    const hp = Math.ceil(T.health / 10), d = dist(b, fp);
    if (J.stage === 0) {
      J.target = { x: b.x, z: b.z, col: 0xff8a3a, r: 5, label: '現金輸送車' };
      if (!J.hot && (T.health < 990 || J.guard.some((c) => c.health < 990) || d < 16)) { J.hot = true; GM.toast('気づかれた！ 護衛が撃ってくる', 2.5); }
      if (mine) { J.stage = 1; }
      else if (T.health < 520 || (J.hot && T.speed < 0.8 && (J.stT = (J.stT || 0) + dt) > 7)) {
        J.stage = 1; T.health = T.hq = Math.max(T.health, 650); T.engineDead = false; GM.banner('輸送車が止まった', '護衛を退けて乗りこめ', 'ok');
      } else { if (T.speed > 0.8) J.stT = 0; navDrive(T, J.route, dt, { vmax: J.hot ? 23 : 13, avoid: GM.traffic.cars }); if (T.nav && T.nav.i >= J.route.length - 2) { J.route = this.tour(b); T.nav = null; } }
      this.info(J, `輸送車を止めよう　装甲 ${clamp(Math.round((T.health - 520) / 4.8), 0, 100)}%`);
    } else if (J.stage === 1) {
      if (mine) {
        const to = GM.places.sidewalkSpot(1700, 2400, b), p = findPath(b.x, b.z, to.x, to.z, 6000), rq = roadQuery(to.x, to.z, 40);
        if (rq) { lanePoint(rq.a, rq.i, rq.s, 1, 0, _lp); to.x = _lp.x; to.z = _lp.z; }
        J.stage = 2; J.timer = Math.round(Math.max(pathLen(p), dist(b, to)) / 11 + 75); J.to = { x: to.x, z: to.z, col: 0x5aff8a, r: 7, label: '受け渡し場所' }; J.target = J.to;
        T.health = T.hq = Math.max(T.health, 850); GM.police.setLevel(5); GM.banner('強奪成功', '★★★★★　受け渡し場所へ運べ', 'fail'); GM.places.aim();
      } else { this.stop(T); J.target = { x: b.x, z: b.z, col: 0x5aff8a, r: 4, label: '輸送車' }; this.info(J, '輸送車を奪おう'); if (d > 350) return this.lose('輸送車から離れすぎた'); }
    } else {
      J.target = mine ? J.to : { x: b.x, z: b.z, col: 0x5aff8a, r: 4, label: '輸送車' };
      this.info(J, mine ? `受け渡し場所へ　輸送車 ${hp}%` : '輸送車に戻ろう');
      if (!mine && d > 300) return this.lose('輸送車から離れすぎた');
      if (mine && dist(b, J.to) < 9 && T.speed < 3) return this.win(J, '現金を届けた');
    }
    // 護衛
    for (const c of J.guard) {
      if (c.exploded || c === P.car || !GM.places.jobCars.includes(c)) continue;
      if (J.stage === 2) { if (dist(c.body.pos, fp) > 260) { this.scrap(c); continue; } this.chase(c, dt, fp, 26); this.gun(c, dt, 45); continue; }
      const gd = dist(c.body.pos, b);
      if (J.stage === 1 && gd < 30) {
        this.stop(c);
        if (!c.out && c.speed < 2) { c.out = true; for (const k of [1, -1]) { const p = GM.peds.add({ role: 'gang', state: 'armed', x: c.body.pos.x + c.body.ax[0].x * k * 1.7, z: c.body.pos.z + c.body.ax[0].z * k * 1.7, weapon: k > 0 ? 'rifle' : 'smg', hp: 160, tag: 'guard', speed: 5 }); p.aggro = true; (J.gang ||= []).push(p); } }
      } else { this.chase(c, dt, J.hot && J.stage === 0 && d < 70 ? fp : b, J.hot ? 27 : 15); if (J.hot && !c.out) this.gun(c, dt, 50); }
    }
  }

  // ------------------------------------------------------------ 要人の護送
  canCarry(c) { return !!c && !!CARS[c.type] && !c.bike && !c.boat && !c.air && !c.board; }
  escort(J) {
    const s = this.GM.places.sidewalkSpot(130, 280), p = this.GM.peds.add({ x: s.x, z: s.z, state: 'hail', tag: 'fare', look: { ...randomLook(), fem: false, hair: 0, shirt: 0x15171c, pants: 0x15171c, jacket: true } });
    J.fare = p; J.vip = 100; J.foe = []; J.left = 14; J.next = 9;
    J.target = { x: s.x, z: s.z, col: 0x8ad0ff, r: 3, label: '要人' }; J.info = '丈夫な車で要人を迎えに行こう';
    J.upd = (dt) => this.escortStep(J, dt); return true;
  }
  escortStep(J, dt) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos(), c = P.car, ok = this.canCarry(c);
    if (J.stage === 0) {
      if (!GM.peds.list.includes(J.fare) || J.fare.state === 'dead') return this.lose('要人が倒れた');
      if (dist(J.target, fp) < 9) {
        if (!ok) { this.info(J, '要人を乗せられる車で来よう'); return; }
        if (c.speed < 2) {
          GM.peds.remove(J.fare); J.fare = null; let to = null, L = 0;
          for (let i = 0; i < 8 && L < 2600; i++) { const q = GM.places.sidewalkSpot(2100, 2900), p = findPath(fp.x, fp.z, q.x, q.z, 7000), l = pathLen(p); if (l > L) { L = l; to = q; } }
          if (!to) { to = GM.places.sidewalkSpot(2100, 2900); L = 3000; }
          J.stage = 1; J.timer = Math.round(L / 12 + 60); J.target = { x: to.x, z: to.z, col: 0x8ad0ff, r: 5, label: '目的地' }; J.car = c; J.ch = c.health;
          GM.banner('護送開始', '止まらずに目的地へ', ''); GM.places.aim();
        }
      }
      return;
    }
    J.timer -= dt; if (J.timer <= 0) return this.lose('時間切れ');
    if (J.car && J.car.exploded) return this.lose('要人が倒れた');
    if (!ok) { J.off = (J.off || 0) + dt; this.info(J, `要人を車に乗せよう（あと ${Math.ceil(15 - J.off)} 秒）`); if (J.off > 15) return this.lose('要人とはぐれた'); }
    else {
      J.off = 0; if (J.car !== c) { J.car = c; J.ch = c.health; }
      if (c.health < J.ch) J.vip -= (J.ch - c.health) * 0.07; J.ch = c.health;
      if (J.vip <= 0) return this.lose('要人が倒れた');
      this.info(J, `要人の体力 ${Math.ceil(J.vip)}%　襲撃 残り ${J.left + J.foe.filter((o) => !o.exploded).length} 台`);
      if (dist(J.target, fp) < 10 && c.speed < 3) return this.win(J, '要人を送り届けた');
    }
    const live = J.foe.filter((o) => !o.exploded).length; J.next -= dt;
    if (J.left > 0 && J.next <= 0 && live < (J.left > 9 ? 2 : J.left > 4 ? 3 : 4)) {
      const s = roadNear(GM, fp, 90, 160, fp); J.next = 6 + R() * 5;
      if (s) { J.left--; J.foe.push(this.car(['suv', 'muscle', 'coupe'][J.left % 3], s, [0x1a1a1e, 0x4a1216, 0x2a2a30][J.left % 3], 12)); }
    }
    for (const o of [...J.foe]) {
      const d = dist(o.body.pos, fp);
      if (o === P.car) { J.foe.splice(J.foe.indexOf(o), 1); continue; }
      if (d > 330) { J.foe.splice(J.foe.indexOf(o), 1); if (!o.exploded) J.left++; this.scrap(o); continue; } // 引き離した分はまた来る
      if (!o.exploded) { this.chase(o, dt, fp, 36); this.gun(o, dt, 42); }
    }
  }

  // ------------------------------------------------------------ 巨大兵器の連続迎撃
  siege(J) {
    const GM = this.GM; if (GM.police.mechMode || GM.police.zeon) { GM.toast('モビルスーツに追われている間は始められない', 2.5); return false; }
    J.timer = 480; J.wave = 0; J.next = 5; J.ms = []; J.info = '空から来る。迎え撃つ準備をしよう';
    J.upd = (dt) => this.siegeStep(J, dt); J.end = () => { if (J.foe && !J.foe.dead) J.foe.gone = true; for (const m of J.ms) if (!m.dead && !m.cpu && !m.pilot && !m.empty) { m.wave = false; m.leave = true; } }; return true;
  }
  siegeStep(J, dt) {
    if (J.sure) return this.duelStep(J, dt);
    const GM = this.GM, N = [1, 2, 3, 4], HP = [4200, 4200, 5000, 5800], fp = GM.focusPos();
    J.timer -= dt; if (J.timer <= 0) return this.lose('時間切れ');
    const L = J.ms.filter((m) => !m.dead && !m.gone && !m.pilot && !m.empty);
    if (!L.length) {
      J.target = null;
      if (J.wave >= 4) { J.sure = true; J.ph = 0; J.next = 12; J.timer = 0; GM.banner('100 万円 確定', 'ここからは強敵が 1 機ずつ来る。たおすたびに +50 万円と全回復', 'ok'); return; }
      if ((J.next -= dt) <= 0) {
        const n = N[J.wave]; GM.police.waveHp = HP[J.wave]; GM.police.waveL = J.ms; J.wave++; J.next = 6;
        for (let i = 0; i < n; i++) GM.police.spawnMech();
        GM.police.waveHp = 0; GM.banner(`第 ${J.wave} 波`, `敵のモビルスーツ ${n} 機`, 'fail');
      } else this.info(J, `第 ${J.wave + 1} 波まで ${Math.ceil(J.next)} 秒`);
      return;
    }
    let b = L[0]; for (const m of L) if (dist(m.pos, fp) < dist(b.pos, fp)) b = m;
    J.target = { x: b.pos.x, z: b.pos.z, col: 0xff4a4a, r: 8, label: '敵' };
    this.info(J, `第 ${J.wave} 波 / 4　残り ${L.length} 機`);
  }

  // 強敵を倒すたびに全回復: 自分の体力、乗っている機体・車、降りているときは近くの自分の機体
  healAll(J) {
    const GM = this.GM, P = GM.P; if (P.dead) return;
    P.hp = P.maxHp; if (P.car && !P.car.exploded) P.car.repair();
    for (const m of GM.police.mechs) if (!m.dead && !m.gone && !m.netProxy && !m.cpu && !J.ms.includes(m) && (m === P.mech || (m.reg && Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z) < 300))) GM.repairMech(m, true);
  }

  // 4 波のあと: プレイヤーのように戦う機体が 1 機ずつ来る（mscpu.js）。ここから先は、負けても時間切れでも、それまでの報酬がもらえる（places.js の endJob）
  duelStep(J, dt) {
    const GM = this.GM, N = CPU_ORDER.length, m = J.foe;
    if (m && (m.dead || m.gone)) {
      J.foe = null; J.target = null; if (!m.dead) { J.next = 3; return; } // 読みこめなかったとき: 同じ相手をもう一度
      J.ph++; J.pay += 500000; J.timer = 0; J.next = 15; this.healAll(J); GM.banner(`${m.name} 撃破`, `全回復　報酬 ${yen(J.pay)}`, 'ok');
      if (J.ph >= N) return this.win(J, GM.giftMech('raf') ? 'ラフレシアを手に入れた（スマホの「車」から呼べる）' : '強敵をすべて撃破した');
      return;
    }
    if (!m) {
      if ((J.next -= dt) > 0) { this.info(J, `フェーズ ${J.ph + 1} / ${N} まで ${Math.ceil(J.next)} 秒　確定 ${yen(J.pay)}`); return; }
      const fp = GM.focusPos(); let x = fp.x + 150, z = fp.z;
      for (let i = 0; i < 24; i++) { const a = R() * TAU, d = 130 + R() * 70, X = fp.x + Math.cos(a) * d, Z = fp.z + Math.sin(a) * d; x = X; z = Z; if (GM.mechFloor(X, Z, 6) - heightAt(X, Z) < 1.5) break; } // ビルのない所へ降りる
      J.foe = spawnCpu(GM, CPU_ORDER[J.ph], x, z, 0.25 + 0.75 * J.ph / (N - 1)); J.ms.push(J.foe); J.timer = J.foe.isRaf ? 480 : 300; GM.banner(J.foe.isRaf ? '最終フェーズ' : `フェーズ ${J.ph + 1}`, J.foe.name, 'fail');
      return;
    }
    if ((J.timer -= dt) <= 0) return this.lose('時間切れ');
    J.target = { x: m.pos.x, z: m.pos.z, col: 0xff4a4a, r: 8, label: m.name };
    this.info(J, `フェーズ ${J.ph + 1} / ${N}　${m.name} 耐久 ${Math.max(1, Math.ceil(m.hp / m.maxHp * 100))}%　確定 ${yen(J.pay)}`);
  }

  // ------------------------------------------------------------ 一発だけの狙撃
  snipe(J) {
    const s = this.GM.places.sidewalkSpot(200, 420); J.at = s; J.target = { x: s.x, z: s.z, col: 0xc08aff, r: 4, label: '狙撃場所のビル' }; J.try = 0;
    J.info = '目印の場所へ。着いたらビルの屋上に上がる'; J.upd = (dt) => this.snipeStep(J, dt); J.end = () => this.snipeEnd(J); return true;
  }
  // 屋上と、そこから見える標的の通り道を探す
  perch(J) {
    const GM = this.GM, A = GM.P.pos, B = []; let best = null;
    GM.chunks.queryStatics(A.x - 90, -1e4, A.z - 90, A.x + 90, 1e4, A.z + 90, (s) => { if (s.building && !s.deco && !s.slope && !s.tilt && !s.steel && !s.dead && s.h[0] > 4 && s.h[2] > 4) { const h = s.maxY - heightAt(s.c.x, s.c.z); if (h > 16 && h < 90) B.push(s); } });
    for (let k = 0; k < 26 && !(best && best.n >= 7); k++) {
      const T = GM.places.sidewalkSpot(110, 190, A), al = T.fx ? [0, 1] : [1, 0], E = [-16, 16].map((d) => ({ x: T.x + al[0] * d, z: T.z + al[1] * d }));
      for (const s of B) {
        let dx = T.x - s.c.x, dz = T.z - s.c.z; const d = Math.hypot(dx, dz); if (d < 90 || d > 230) continue; dx /= d; dz /= d;
        const a = Math.abs(dx * s.ax[0].x + dz * s.ax[0].z), b = Math.abs(dx * s.ax[2].x + dz * s.ax[2].z), t = Math.min(s.h[0] / (a || 1e-6), s.h[2] / (b || 1e-6)) - 0.7, x = s.c.x + dx * t, z = s.c.z + dz * t;
        if (Math.abs(GM.mechFloor(x, z, 0.4) - s.maxY) > 0.3) continue;
        let n = 0; for (let i = 0; i <= 8; i++) { const X = E[0].x + (E[1].x - E[0].x) * i / 8, Z = E[0].z + (E[1].z - E[0].z) * i / 8; if (GM.lineClear(x, s.maxY + 1.55, z, X, heightAt(X, Z) + 1.2, Z)) n++; }
        if (n >= 6 && (!best || n > best.n)) best = { n, x, y: s.maxY, z, T, E };
      }
    }
    return best;
  }
  snipeStep(J, dt) {
    const GM = this.GM, P = GM.P, C = GM.CS;
    if (J.stage === 0) {
      if (dist(J.at, GM.focusPos()) > 4.5) return;
      if (P.car || P.mech || P.pass) { this.info(J, '乗り物から降りよう'); return; }
      if (P.climb || !P.onGround || P.ragT > 0 || (J.wT = (J.wT || 0) - dt) > 0) return; J.wT = 0.5;
      const q = this.perch(J);
      if (!q) { if (++J.try < 3) return; J.try = 0; const s = GM.places.sidewalkSpot(80, 200); J.at = s; J.target = { x: s.x, z: s.z, col: 0xc08aff, r: 4, label: '狙撃場所のビル' }; GM.toast('ここからは狙えない。別のビルへ', 2.5); GM.places.aim(); return; }
      J.stage = 1; J.timer = 45; J.target = null; J.bk = { n: C.guns.sniper || 0, c: P.clip.sniper, w: P.weapon }; C.sb = { n: J.bk.n }; C.guns.sniper = 1; P.clip.sniper = 1; P.weapon = 'sniper'; P.reloadT = 0; P.fireCool = 0.5;
      P.pos.set(q.x, q.y + 0.05, q.z); P.vel.set(0, 0, 0); P.yaw = Math.atan2(q.T.x - q.x, q.T.z - q.z); GM.faceView(P.yaw, Math.atan2(q.y + 1.5 - heightAt(q.T.x, q.T.z), dist(q, q.T)));
      // 標的と、よく似た人たち（1 か所だけちがう）
      const me = { fem: false, hair: 2, capC: 0xc01820, shirt: 0xf2f2f2, pants: 0x15171c, jacket: false, sleeve: 1, glass: 0 }, alt = [{}, { capC: 0x1f4fa8 }, { shirt: 0x15171c }, { pants: 0xc8b48a }, { shirt: 0xc01820 }, { hair: 0 }, { capC: 0xe8e8e8 }];
      J.men = alt.map((o, i) => { const k = R(), e = q.E, w = (R() - 0.5) * 1.6, off = q.T.fx ? [w, 0] : [0, w], at = (f) => ({ x: e[0].x + (e[1].x - e[0].x) * f + off[0], z: e[0].z + (e[1].z - e[0].z) * f + off[1] }), s = at(k);
        const p = GM.peds.add({ x: s.x, z: s.z, state: 'mark', tag: 'mark', look: { ...randomLook(), ...me, ...o }, speed: i ? 1.1 + R() * 0.7 : 1.9 }); p.at = at; p.goal = at(R()); p.gT = 0; return p; });
      J.info = '標的: 赤い帽子・白い服・黒いズボン（全部そろった 1 人だけ）'; GM.ui.jobInfo(J); GM.banner('弾は 1 発', '赤い帽子・白い服・黒いズボンの人物を撃て', '');
      return;
    }
    const M = J.men[0];
    for (const p of J.men) if (p.state === 'mark') { if ((p.gT -= dt) <= 0 && dist(p.pos, p.goal) < 0.8) { p.goal = p.at(R()); p.gT = R() < 0.5 ? 0 : 0.6 + R() * 1.2; } }
    if (J.shot !== undefined) { if (M.state === 'dead') return this.win(J, '標的をしとめた'); if ((J.shot -= dt) <= 0) return this.lose('外した'); return; }
    if (J.men.some((p, i) => i && p.state === 'dead')) return this.lose('別の人を撃ってしまった');
    if (M.state === 'dead') return this.win(J, '標的をしとめた');
    if (P.weapon !== 'sniper') { P.weapon = 'sniper'; P.reloadT = 0; P.fireCool = 0.3; J.fc = 1; }
    if ((P.clip.sniper || 0) < 1 || (P.fireCool > (J.fc ?? 1) + 0.5)) { J.shot = 0.5; return; } J.fc = P.fireCool;
    J.timer -= dt; if (J.timer <= 0) this.lose('標的が去った');
  }
  snipeEnd(J) {
    const GM = this.GM, P = GM.P, C = GM.CS; if (J.stage !== 1) return;
    if (P.dead && !(P.weapon in C.guns)) { delete C.guns.sniper; } // 逮捕されたときは没収のまま
    else { if (J.bk.n) { C.guns.sniper = J.bk.n; P.clip.sniper = J.bk.c; } else { delete C.guns.sniper; delete P.clip.sniper; } P.weapon = J.bk.w in C.guns ? J.bk.w : 'fist'; }
    delete C.sb; for (const p of J.men) { p.tag = null; if (p.state === 'mark') GM.peds.scare(p, p.pos, 8); }
    setTimeout(() => { if (P.dead || P.car || P.mech || GM.places.job || P.pos.y < heightAt(P.pos.x, P.pos.z) + 8) return; P.pos.set(J.at.x, heightAt(J.at.x, J.at.z) + 0.1, J.at.z); P.vel.set(0, 0, 0); }, 2600); // 屋上から降ろす
  }
}
