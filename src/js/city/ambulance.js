// 救急車: 近くで人が倒れると、サイレンを鳴らして駆けつけ、救急隊員 2 人が降りて手当てして生き返らせ、帰っていく
// 車は「カーゴ」（van）に白い塗装・赤い帯と十字・屋根の赤白の回転灯。プレイヤーが奪うこともできる
import * as THREE from 'three';
import { Vehicle } from './vehicle.js';
import { CARS } from './cars.js';
import { findPath, navDrive } from './police.js';
import { heightAt, roadQuery, lanePoint, laneOffset, G, ROADS, lineClass } from './world.js';
import { randomLook } from './human.js';

const _lp = { x: 0, z: 0, dx: 0, dz: 1 };
const _dir = new THREE.Vector3();
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const WHITE = 0xf2f3f1, RED = 0xd8161e;

export class Ambulance {
  constructor(GM) {
    this.GM = GM;
    this.list = [];   // 動いている救急車
    this.checkT = 3;  // 倒れた人をさがす間隔
    const em = (c, i) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.4 });
    this.mRed = new THREE.MeshStandardMaterial({ color: RED, roughness: 0.5 });
    this.mOn = [em(0xff1a24, 3.2), em(0xffffff, 2.6)];
    this.mOff = [em(0x5a0a0e, 0.2), em(0x8a8a8a, 0.1)];
    this.barGeo = new THREE.BoxGeometry(0.42, 0.14, 0.26);
    this.siren = null;
  }

  // 見た目（白い車体・赤い帯・十字・回転灯）
  livery(c) {
    const g = c.spec.geo, md = c.model;
    md.paint.color.setHex(WHITE); c.color = WHITE;
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); md.group.add(m); return m; };
    const len = g.zA - g.zD - 0.3, zc = (g.zA + g.zD) / 2 - 0.1;
    // 横の赤い帯
    const band = new THREE.BoxGeometry(0.02, 0.2, len);
    for (const s of [1, -1]) add(band, this.mRed, s * (g.W / 2 + 0.012), g.yBelt - 0.32, zc);
    // 横の十字
    const cv = new THREE.BoxGeometry(0.02, 0.62, 0.2), ch = new THREE.BoxGeometry(0.02, 0.2, 0.62);
    for (const s of [1, -1]) { const x = s * (g.W / 2 + 0.014), y = g.yBelt + 0.48, z = zc - 0.55; add(cv, this.mRed, x, y, z); add(ch, this.mRed, x, y, z); }
    // うしろの十字
    const bv = new THREE.BoxGeometry(0.18, 0.5, 0.02), bh = new THREE.BoxGeometry(0.5, 0.18, 0.02);
    add(bv, this.mRed, 0, g.yBelt + 0.35, -g.L / 2 - 0.015); add(bh, this.mRed, 0, g.yBelt + 0.35, -g.L / 2 - 0.015);
    // 屋根の回転灯（前に赤白、うしろに赤 2 つ）
    const y = g.roofH + 0.08;
    const lamps = [
      add(this.barGeo, this.mOff[0], 0.42, y, g.zA - 0.35), add(this.barGeo, this.mOff[1], -0.42, y, g.zA - 0.35),
      add(this.barGeo, this.mOff[0], 0.62, y, -g.L / 2 + 0.3), add(this.barGeo, this.mOff[0], -0.62, y, -g.L / 2 + 0.3),
    ];
    c.amb = { lamps, on: false, mode: 'go', path: null, pathT: 0, victim: null, medics: [], t: 0, stuckT: 0 };
  }
  setLamps(c, on, t) {
    const L = c.amb.lamps;
    if (!on) { L[0].material = this.mOff[0]; L[1].material = this.mOff[1]; L[2].material = this.mOff[0]; L[3].material = this.mOff[0]; return; }
    const a = Math.floor(t * 6) % 2 === 0, b = Math.floor(t * 9) % 2 === 0;
    L[0].material = a ? this.mOn[0] : this.mOff[0]; L[1].material = a ? this.mOff[1] : this.mOn[1];
    L[2].material = b ? this.mOn[0] : this.mOff[0]; L[3].material = b ? this.mOff[0] : this.mOn[0];
  }

  // 倒れた人のところへ 1 台出す
  dispatch(victim) {
    const GM = this.GM, fp = victim.pos, cam = GM.camera;
    for (let tries = 0; tries < 14; tries++) {
      const ang = Math.random() * Math.PI * 2, r = 110 + Math.random() * 90;
      const x = fp.x + Math.cos(ang) * r, z = fp.z + Math.sin(ang) * r;
      const rq = roadQuery(x, z, 25);
      if (!rq) continue;
      const fr = rq.s / G - Math.floor(rq.s / G);
      if (fr < 0.2 || fr > 0.8) continue;
      const dir = rq.tx * (fp.x - x) + rq.tz * (fp.z - z) >= 0 ? 1 : -1;
      lanePoint(rq.a, rq.i, rq.s, dir, ROADS[lineClass(rq.i)].lanes - 1, _lp);
      // 目の前には出さない
      const dd = Math.hypot(_lp.x - cam.position.x, _lp.z - cam.position.z);
      if (dd < 90) continue;
      let clear = true;
      for (const c of GM.allCars()) if ((c.body.pos.x - _lp.x) ** 2 + (c.body.pos.z - _lp.z) ** 2 < 14 * 14) { clear = false; break; }
      if (!clear) continue;
      const c = new Vehicle('van', CARS.van, { color: WHITE, scene: GM.scene, plateTex: GM.M.plateTex });
      c.spawn(_lp.x, heightAt(_lp.x, _lp.z), _lp.z, Math.atan2(_lp.dx, _lp.dz), 10);
      GM.world.add(c.body);
      c.assist.steer = false;
      this.livery(c);
      c.amb.victim = victim; c.amb.on = true;
      victim.ambTaken = true; victim.tag = victim.tag || 'victim'; // 運ばれるまで消さない
      this.list.push(c);
      return c;
    }
    return null;
  }
  remove(c) {
    const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1);
    for (const m of c.amb.medics) this.GM.peds.remove(m);
    if (c.amb.victim && c.amb.victim.tag === 'victim') c.amb.victim.tag = null;
    this.GM.world.remove(c.body); c.dispose();
  }
  // プレイヤーが乗った（救急車を奪った）
  detach(c) {
    const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1);
    const A = c.amb;
    for (const m of A.medics) { m.state = 'flee'; m.timer = 6; m.speed = 5; m.tag = null; m.threat.copy(this.GM.P.pos); }
    if (A.victim && A.victim.tag === 'victim') A.victim.tag = null;
    A.victim = null; A.medics = []; A.on = false;
    this.setLamps(c, false, 0);
    this.GM.traffic.adopt(c);
  }
  cars() { return this.list; }
  sirenCars() { return this.list.filter((c) => c.amb.on); }

  medicLook() {
    const l = randomLook();
    l.shirt = 0xeef0f0; l.pants = 0x24432f; l.shoes = 0x111111; l.jacket = false; l.sleeve = 0;
    if (l.hair === 3) l.hair = 0;
    return l;
  }

  update(dt) {
    const GM = this.GM, P = GM.P, fp = GM.focusPos();
    // 近くで倒れている人をさがす（同時に 2 台まで）
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 2;
      if (this.list.length < 2) {
        for (const p of GM.peds.list) {
          if (p.state !== 'dead' || p.ambTaken || p.role === 'cop' || p.role === 'gang' || p.role === 'medic' || p.deadT < 5) continue;
          if (Math.hypot(p.pos.x - fp.x, p.pos.z - fp.z) > 160) continue;
          if (this.dispatch(p)) break;
        }
      }
    }
    for (const c of [...this.list]) this.updateCar(c, dt, fp);
    this.updateAudio(dt);
    void P;
  }

  updateCar(c, dt, fp) {
    const GM = this.GM, A = c.amb, b = c.body;
    A.t += dt;
    if (c.exploded || b.ax[1].y < 0.3) {
      // こわれた・ひっくり返った: 隊員は逃げる
      A.deadT = (A.deadT || 0) + dt;
      if (A.on) { A.on = false; this.setLamps(c, false, 0); for (const m of A.medics) { m.state = 'flee'; m.timer = 6; m.speed = 5; m.tag = null; } A.medics = []; }
      if (A.deadT > 4) { const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1); if (A.victim && A.victim.tag === 'victim') A.victim.tag = null; GM.traffic.adopt(c); }
      return;
    }
    this.setLamps(c, A.on, A.t);
    c.lights = GM.night > 0.45;
    const d = b.pos.distanceTo(fp);
    if (d > 450) { this.remove(c); return; }
    const V = A.victim;
    const I = c.input;
    if (A.mode === 'go') {
      if (!V || !GM.peds.list.includes(V) || A.t > 150) { A.mode = 'leave'; A.on = false; if (V && V.tag === 'victim') V.tag = null; return; }
      const dv = Math.hypot(V.pos.x - b.pos.x, V.pos.z - b.pos.z);
      const R = this.route(c, V, dt);
      const dg = Math.hypot(R.goal.x - b.pos.x, R.goal.z - b.pos.z);
      // 着いた: 路肩の目的地のそば、または倒れた人のすぐ近く
      if (A.arrived || ((dg < 7 || dv < 11) && c.speed < 6)) {
        A.arrived = true;
        I.up = 0; I.down = c.vf > 0.5 ? 1 : 0; I.hand = c.speed < 1.5 ? 1 : 0; I.steer = 0;
        if (c.speed < 0.8) {
          A.mode = 'treat'; A.t2 = 0;
          for (const sd of [1, -1]) {
            const g = c.spec.geo, ax = b.ax[0], az = b.ax[2];
            const x = b.pos.x + ax.x * sd * (g.W / 2 + 0.6) - az.x * 1.6, z = b.pos.z + ax.z * sd * (g.W / 2 + 0.6) - az.z * 1.6;
            const m = GM.peds.add({ x, z, role: 'medic', state: 'goto', look: this.medicLook(), speed: 3.4, tag: 'medic', hp: 80,
              home: { x: V.pos.x + sd * 0.7, z: V.pos.z + 0.4 } });
            m.onArrive = (p) => { p.state = 'treat'; p.yaw = Math.atan2(V.pos.x - p.pos.x, V.pos.z - p.pos.z); };
            A.medics.push(m);
          }
        }
      } else this.drive(c, R, dt);
    } else if (A.mode === 'treat') {
      I.up = 0; I.down = 0; I.hand = 1; I.steer = 0;
      A.t2 += dt;
      const ok = A.medics.filter((m) => GM.peds.list.includes(m) && m.state !== 'dead' && m.state !== 'down' && m.state !== 'flee');
      if (!ok.length) { A.mode = 'leave'; A.on = false; return; }
      const treating = ok.filter((m) => m.state === 'treat');
      for (const m of treating) { m.person.crouch = 1; m.person.hands = 0.6 + Math.sin(A.t * 7 + m.pos.x) * 0.25; }
      if (treating.length) A.treatT = (A.treatT || 0) + dt;
      if (A.t2 > 25) A.treatT = 99; // 着けないときも打ち切る
      if (A.treatT > 6) {
        // 生き返った
        if (V && GM.peds.list.includes(V) && V.state === 'dead') {
          V.state = 'down'; V.timer = 1.2; V.hp = 50; V.deadT = 0;
          if (V.tag === 'victim') V.tag = null;
          GM.effects && GM.effects.glow && GM.effects.glow.emit(V.pos.x, V.pos.y + 0.5, V.pos.z, 0, 1.5, 0, 0.6, 1, 0.6, 0.8, 0.6, 1.4, 1, 0.8, 0);
        }
        for (const m of A.medics) {
          m.person.crouch = 0; m.person.hands = 0;
          m.state = 'goto'; m.home = new THREE.Vector3(b.pos.x - b.ax[2].x * 4.3, 0, b.pos.z - b.ax[2].z * 4.3); m.speed = 3.2;
          m.onArrive = (p) => { GM.peds.remove(p); A.medics = A.medics.filter((q) => q !== p); };
        }
        A.mode = 'back'; A.on = false;
      }
    } else if (A.mode === 'back') {
      I.up = 0; I.down = 0; I.hand = 1; I.steer = 0;
      A.medics = A.medics.filter((m) => GM.peds.list.includes(m));
      for (const m of A.medics) if (m.state === 'goto' && m.home) m.home.set(b.pos.x - b.ax[2].x * 4.3, 0, b.pos.z - b.ax[2].z * 4.3);
      A.t3 = (A.t3 || 0) + dt;
      if (!A.medics.length || A.t3 > 15) { for (const m of A.medics) GM.peds.remove(m); A.medics = []; A.mode = 'leave'; A.path = null; A.pathT = 0; }
    } else {
      // 帰る: 回転灯を消して、ふつうに走る車として流れに戻る（道の運転は交通 AI にまかせる）
      for (const m of A.medics) GM.peds.remove(m);
      A.medics = []; A.on = false; this.setLamps(c, false, 0);
      if (A.victim && A.victim.tag === 'victim') A.victim.tag = null;
      A.leaveT = (A.leaveT || 0) + dt;
      const onRoad = roadQuery(b.pos.x, b.pos.z, 5);
      if (onRoad || A.leaveT > 25) {
        const k = this.list.indexOf(c); if (k >= 0) this.list.splice(k, 1);
        GM.traffic.adoptDriving(c);
        return;
      }
      // 歩道などにいる: いちばん近い道へ出る
      A.pathT -= dt;
      if (A.pathT <= 0 || !A.path) {
        A.pathT = 3;
        const rq = roadQuery(b.pos.x, b.pos.z, 40);
        if (rq) { lanePoint(rq.a, rq.i, rq.s, rq.tx * b.ax[2].x + rq.tz * b.ax[2].z >= 0 ? 1 : -1, 0, _lp); A.path = [{ x: _lp.x, z: _lp.z }, { x: _lp.x + _lp.dx * 20, z: _lp.z + _lp.dz * 20 }]; }
      }
      if (A.path) navDrive(c, A.path, dt, { vmax: 6, avoid: GM.allCars(), strict: true });
    }
  }

  // ---------------------------------------------------------------- ルート思考（救急車だけ）
  // 目的地: 倒れた人にいちばん近い道の、その人の側の路肩（歩道には乗り上げない）
  goalFor(V) {
    const rq = roadQuery(V.pos.x, V.pos.z, 60);
    if (!rq) return { x: V.pos.x, z: V.pos.z };
    const lane = ROADS[lineClass(rq.i)].lanes - 1;
    let best = null, bd = Infinity;
    for (const dir of [1, -1]) {
      lanePoint(rq.a, rq.i, rq.s, dir, lane, _lp);
      const d = Math.hypot(_lp.x - V.pos.x, _lp.z - V.pos.z);
      if (d < bd) { bd = d; best = { x: _lp.x, z: _lp.z }; }
    }
    return best;
  }
  // 道すじを引く（今の向きの少し先から。出だしが逆向きなら切り返しが要る）
  plan(c, R) {
    const b = c.body, f = b.ax[2];
    const ah = Math.min(14, c.speed * 0.8);
    const sx = b.pos.x + f.x * ah, sz = b.pos.z + f.z * ah;
    const g0 = R.goal0 || (R.goal0 = { x: R.goal.x, z: R.goal.z });
    const pts = findPath(sx, sz, g0.x, g0.z, 5000, R.block);
    // 止まる所は、最後に走ってくる向きの車線の路肩（分離帯の向こうへは渡らない。隊員が歩いて渡る）
    if (pts.length > 1) {
      const a = pts[pts.length - 2], rq = roadQuery(g0.x, g0.z, 8);
      if (rq) {
        const dir = rq.tx * (g0.x - a.x) + rq.tz * (g0.z - a.z) >= 0 ? 1 : -1;
        lanePoint(rq.a, rq.i, rq.s, dir, ROADS[lineClass(rq.i)].lanes - 1, _lp);
        pts[pts.length - 1] = { x: _lp.x, z: _lp.z };
        R.goal = { x: _lp.x, z: _lp.z };
      }
    }
    R.pts = pts.length > 1 ? this.laneify(pts) : [{ x: sx, z: sz }, { x: R.goal.x, z: R.goal.z }];
    R.best = Infinity; R.bestT = 0; R.replanT = 14; R.uturn = null;
    // navDrive がまだ一度も呼ばれていなくても進み具合を持てるように
    if (!c.nav) c.nav = { i: 0, stuckT: 0, revT: 0, pts: null };
    c.nav.i = 0; c.nav.pts = R.pts; c.nav.revT = 0;
    // 出だしの向き（20m 先まで）
    const q = this.pointAt(R.pts, 0, 20, b.pos);
    const nx = q.x - b.pos.x, nz = q.z - b.pos.z, nl = Math.hypot(nx, nz) || 1;
    if ((nx * f.x + nz * f.z) / nl < -0.2) { R.uturn = { ph: 'f', t: 0, dx: nx / nl, dz: nz / nl }; R.why.u = (R.why.u || 0) + 1; }
    R.plans++;
  }
  // 道の真ん中の線 → 進む向きの車線へずらす（大通りの中央分離帯に乗り上げない）
  // 外側の車線を走るので、前の車は内側から追い越せる。交差点は入る車線 → 出る車線のカーブにする
  laneify(pts) {
    const out = [], RR = 9;
    const offAt = (x, z) => { const rq = roadQuery(x, z, 8); if (!rq) return 2; const c = lineClass(rq.i); return laneOffset(c, ROADS[c].lanes - 1); };
    const nrm = (x, z) => { const l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; };
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      if (k === pts.length - 1) { out.push(p); continue; }
      if (p.node) {
        const a = pts[k - 1] || p, b = pts[k + 1];
        let din = nrm(p.x - a.x, p.z - a.z);
        const dout = nrm(b.x - p.x, b.z - p.z);
        if (a === p) din = dout;
        const oi = offAt(a.x, a.z), oo = offAt(b.x, b.z);
        const ang = Math.acos(Math.max(-1, Math.min(1, din.x * dout.x + din.z * dout.z)));
        // 右側へのずれ（lanePoint と同じ向き）
        const ex = p.x - din.x * RR - din.z * oi, ez = p.z - din.z * RR + din.x * oi;
        const xx = p.x + dout.x * RR - dout.z * oo, xz = p.z + dout.z * RR + dout.x * oo;
        if (ang < 0.35) { out.push({ x: ex, z: ez }, { x: xx, z: xz }); continue; }
        // 2 本の車線の線が交わる所を制御点にした 2 次ベジェ
        const cx = p.x - din.z * oi - dout.z * oo, cz = p.z + din.x * oi + dout.x * oo;
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const u = 1 - t;
          out.push({ x: u * u * ex + 2 * u * t * cx + t * t * xx, z: u * u * ez + 2 * u * t * cz + t * t * xz, turn: ang });
        }
        continue;
      }
      // 交差点のすぐそばの点はカーブとかぶるので使わない
      const pn = pts[k - 1], nn = pts[k + 1];
      if ((pn && pn.node && Math.hypot(pn.x - p.x, pn.z - p.z) < RR + 2) || (nn && nn.node && Math.hypot(nn.x - p.x, nn.z - p.z) < RR + 2)) continue;
      const a = pts[Math.max(0, k - 1)], b = pts[k + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const rq = roadQuery(p.x, p.z, 6);
      if (!rq) { out.push(p); continue; }
      const dir = rq.tx * dx + rq.tz * dz >= 0 ? 1 : -1;
      lanePoint(rq.a, rq.i, rq.s, dir, ROADS[lineClass(rq.i)].lanes - 1, _lp);
      out.push({ x: _lp.x, z: _lp.z });
    }
    return out;
  }
  // 曲がる角の手前で落とす速さ（角度が大きいほどゆっくり）
  turnLimit(c, R, vmax) {
    const pts = R.pts, p = c.body.pos;
    let acc = 0, prev = p, v = vmax;
    for (let k = c.nav ? c.nav.i : 0; k < pts.length && acc < 80; k++) {
      const q = pts[k]; acc += Math.hypot(q.x - prev.x, q.z - prev.z); prev = q;
      if (q.turn) { const vc = q.turn > 1.2 ? 6.5 : q.turn > 0.7 ? 9 : 14; v = Math.min(v, Math.sqrt(vc * vc + 2 * 4.5 * Math.max(0, acc - 2))); }
    }
    return v;
  }
  pointAt(pts, i0, dist, from) {
    let acc = 0, prev = from;
    for (let k = i0; k < pts.length; k++) {
      const seg = Math.hypot(pts[k].x - prev.x, pts[k].z - prev.z);
      if (acc + seg >= dist) { const t = (dist - acc) / (seg || 1); return { x: prev.x + (pts[k].x - prev.x) * t, z: prev.z + (pts[k].z - prev.z) * t, k }; }
      acc += seg; prev = pts[k];
    }
    return { x: prev.x, z: prev.z, k: pts.length - 1 };
  }
  remaining(c, R) {
    const pts = R.pts, i = Math.min(c.nav ? c.nav.i : 0, pts.length - 1), p = c.body.pos;
    let d = Math.hypot(pts[i].x - p.x, pts[i].z - p.z);
    for (let k = i + 1; k < pts.length; k++) d += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
    return d;
  }
  // カメラから見えているか（見えていないときだけワープ・すべり移動する）
  seen(x, z, r = 260) {
    const cam = this.GM.camera, vx = x - cam.position.x, vz = z - cam.position.z, vl = Math.hypot(vx, vz);
    if (vl < 25) return true;
    if (vl > r) return false;
    cam.getWorldDirection(_dir);
    return (vx * _dir.x + vz * _dir.z) / vl > 0.35;
  }
  clearAt(c, x, z, r = 6) {
    for (const o of this.GM.allCars()) if (o !== c && o.body && (o.body.pos.x - x) ** 2 + (o.body.pos.z - z) ** 2 < r * r) return false;
    const P = this.GM.P; if (!P.car && (P.pos.x - x) ** 2 + (P.pos.z - z) ** 2 < r * r) return false;
    return true;
  }
  // 道すじの先へ置き直す（見られていないときだけ）
  warp(c, R, ahead) {
    const b = c.body, i0 = c.nav ? c.nav.i : 0;
    for (let d = ahead; d < ahead + 60; d += 6) {
      const q = this.pointAt(R.pts, i0, d, b.pos);
      if (this.seen(q.x, q.z) || !this.clearAt(c, q.x, q.z)) continue;
      const n = R.pts[Math.min(q.k + 1, R.pts.length - 1)], m = R.pts[q.k];
      let yx = n.x - q.x, yz = n.z - q.z; if (Math.hypot(yx, yz) < 0.5) { yx = m.x - (R.pts[q.k - 1] || b.pos).x; yz = m.z - (R.pts[q.k - 1] || b.pos).z; }
      c.spawn(q.x, heightAt(q.x, q.z), q.z, Math.atan2(yx, yz), Math.min(14, Math.max(6, c.speed)));
      if (c.nav) { c.nav.i = q.k; c.nav.revT = 0; c.nav.stuckT = 0; }
      R.best = Infinity; R.bestT = 0; R.uturn = null; R.warps++;
      return true;
    }
    return false;
  }
  route(c, V, dt) {
    const A = c.amb;
    let R = A.route;
    if (!R || R.victim !== V) { R = A.route = { victim: V, goal: this.goalFor(V), pts: null, plans: 0, warps: 0, tries: 0, block: new Set(), why: {} }; this.plan(c, R); }
    return R;
  }
  drive(c, R, dt) {
    const GM = this.GM, b = c.body, I = c.input, N = c.nav;
    // 道すじから外れた・しばらくたった → 引き直す
    R.replanT -= dt;
    if (N && N.pts === R.pts && N.i > 0) {
      const p0 = R.pts[N.i - 1], p1 = R.pts[N.i];
      const ux = p1.x - p0.x, uz = p1.z - p0.z, L2 = ux * ux + uz * uz || 1;
      const t = clamp01(((b.pos.x - p0.x) * ux + (b.pos.z - p0.z) * uz) / L2);
      const off = Math.hypot(p0.x + ux * t - b.pos.x, p0.z + uz * t - b.pos.z);
      if (off > 16) { R.replanT = 0; R.why.off = (R.why.off || 0) + 1; }
    }
    if (R.replanT <= 0 && !R.uturn) this.plan(c, R);
    const seen = this.seen(b.pos.x, b.pos.z);
    // 遠くで見られていない: 道すじに沿ってすべらせる（物理で詰まらない）
    const camD = Math.hypot(b.pos.x - GM.camera.position.x, b.pos.z - GM.camera.position.z);
    const rem = this.remaining(c, R);
    if (!seen && camD > 150 && rem > 50) {
      I.up = 0.3; I.down = 0; I.hand = 0; I.steer = 0;
      R.glide = (R.glide || 0) + dt * 18;
      if (R.glide > 9) { const g = R.glide; R.glide = 0; this.warp(c, R, g); }
      return;
    }
    R.glide = 0;
    // 切り返し（U ターン）: 前へ大きく切る → 詰まったらバックで逆に切る → 向きが合うまで
    if (R.uturn) {
      const U = R.uturn, f = b.ax[2], l = b.ax[0];
      const dot = U.dx * f.x + U.dz * f.z, side = U.dx * l.x + U.dz * l.z >= 0 ? 1 : -1;
      U.t += dt;
      if (dot > 0.75 || U.t > 14) { R.uturn = null; this.plan(c, R); return; }
      if (!seen && U.t > 3 && this.warp(c, R, 10)) return;
      if (U.ph === 'f') {
        I.up = 0.55; I.down = 0; I.hand = 0; I.steer = -side;
        U.pt = (U.pt || 0) + dt;
        if (U.pt > 1 && c.speed < 0.8 || U.pt > 3.2) { U.ph = 'r'; U.pt = 0; }
      } else {
        I.up = 0; I.down = 0.8; I.hand = 0; I.steer = side;
        U.pt += dt;
        if (U.pt > 1.6 || (U.pt > 0.6 && c.speed < 0.3)) { U.ph = 'f'; U.pt = 0; }
      }
      return;
    }
    // ふつうに走る（最後は目的地で止まるようにブレーキ）
    navDrive(c, R.pts, dt, { vmax: this.turnLimit(c, R, 24), brakeAt: 2, avoid: GM.allCars(), strict: true });
    // 進み具合の見張り: 6 秒で 4m も縮まらなければ詰まった
    if (rem < R.best - 4) { R.best = rem; R.bestT = 0; } else R.bestT += dt;
    // 倒れた人の近くで詰まった → そこで止めて隊員が歩いていく
    const V = R.victim, dv = Math.hypot(V.pos.x - b.pos.x, V.pos.z - b.pos.z);
    if (dv < 32 && R.bestT > 2.5) { c.amb.arrived = true; return; }
    if (R.bestT > 5) {
      R.bestT = 0; R.best = Infinity; R.tries++;
      if (!seen && this.warp(c, R, 18)) return;
      // 見られている: この先の交差点を通りにくいことにして、バックしてから別の道を引き直す
      const i0 = N ? N.i : 0;
      let acc = 0, prev = b.pos;
      for (let k = i0; k < R.pts.length && acc < 90; k++) {
        const p = R.pts[k]; acc += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p;
        if (p.node) { R.block.add(p.key); break; }
      }
      if (N) N.revT = 1.6;
      R.replanT = 1.7;
    }
  }

  // サイレン（ピーポー: 960Hz と 770Hz を 0.65 秒ずつ）
  updateAudio() {
    const A = this.GM.audio;
    if (!A.ctx || A.ctx.state !== 'running') return;
    if (!this.siren) {
      const ctx = A.ctx;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 960;
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 962;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
      const g = ctx.createGain(); g.gain.value = 0;
      const g2 = ctx.createGain(); g2.gain.value = 0.18;
      const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 12; pan.rolloffFactor = 1.1;
      o.connect(f); o2.connect(g2).connect(f); f.connect(g).connect(pan).connect(A.master);
      o.start(); o2.start();
      this.siren = { o, o2, g, pan };
    }
    const S = this.siren, t = A.ctx.currentTime, fp = this.GM.focusPos();
    let near = null, nd = 1e9;
    for (const c of this.list) { if (!c.amb.on) continue; const d = c.body.pos.distanceTo(fp); if (d < nd) { nd = d; near = c; } }
    if (near) {
      const p = near.body.pos;
      if (S.pan.positionX) { S.pan.positionX.value = p.x; S.pan.positionY.value = p.y + 1.5; S.pan.positionZ.value = p.z; } else S.pan.setPosition(p.x, p.y + 1.5, p.z);
      const fr = (t % 1.3) < 0.65 ? 960 : 770;
      S.o.frequency.setTargetAtTime(fr, t, 0.008); S.o2.frequency.setTargetAtTime(fr * 1.002, t, 0.008);
      S.g.gain.setTargetAtTime(0.1, t, 0.1);
    } else S.g.gain.setTargetAtTime(0, t, 0.2);
  }
}
