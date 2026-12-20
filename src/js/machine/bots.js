// マシンバトル: CPU（シミュレーションを動かしている画面だけで考える）
import { WEAPONS } from './partdefs.js';
import { v3, q4 } from './m3.js';

const PREF = { mg: 20, flamer: 7, laser: 50, cannon: 38, missile: 45, rocket: 32, drill: 0, saw: 0, beam: 50, saber: 4 };

export class Bot {
  constructor(sim, id, skill = 0.5) {
    this.sim = sim; this.id = id; this.skill = skill;
    this.t = 0; this.next = 0; this.target = null; this.retarget = 0;
    this.strafe = Math.random() < 0.5 ? 1 : -1; this.strafeT = 2 + Math.random() * 3;
    this.stuck = 0; this.unstick = 0; this.aim = null; this.aimErr = [0, 0, 0];
    this.keys = new Set();
  }
  caps(m) {
    const c = { fwd: new Set(), back: new Set(), left: new Set(), right: new Set(), fire: new Set(), fixed: false, turret: false, jump: new Set(), pref: 999, range: 0, speed: 120 };
    let n = 0;
    for (const P of m.parts) {
      if (!P.alive) continue;
      const d = P.d, k = P.key, o = P.opt;
      if (['wheel', 'tread', 'leg', 'hover'].includes(d.kind)) {
        const inv = !!o.inv;
        if (k.fwd) c[inv ? 'back' : 'fwd'].add(k.fwd);
        if (k.back) c[inv ? 'fwd' : 'back'].add(k.back);
        if (k.left) c[inv ? 'right' : 'left'].add(k.left);
        if (k.right) c[inv ? 'left' : 'right'].add(k.right);
      } else if (d.kind === 'weapon') {
        const W = WEAPONS[d.w];
        if (k.fire && !o.always) c.fire.add(k.fire);
        if (!d.turret) c.fixed = true; else c.turret = true;
        c.pref = Math.min(c.pref, PREF[d.w] ?? 25);
        c.range = Math.max(c.range, W.melee ? 3 : W.range * 0.85);
        if (W.speed) c.speed = Math.min(c.speed, W.speed);
        n++;
      } else if (d.kind === 'gyro') {
        if (k.left) c.left.add(k.left);
        if (k.right) c.right.add(k.right);
      } else if (d.kind === 'joint' && o.mode === 'walk') {
        if (k.plus) c.fwd.add(k.plus);
        if (k.minus) c.back.add(k.minus);
      } else if (d.kind === 'joint' && o.mode === 'aim') {
        c.aimJ = true;
      } else if (d.kind === 'thruster' && k.on) {
        // 噴射口が下を向いていればジャンプ
        const dir = q4.rot(P.p.q, [0, 1, 0]);
        if (dir[1] < -0.5) c.jump.add(k.on);
      }
    }
    if (!n) c.pref = 15;
    return c;
  }
  think(dt) {
    const sim = this.sim, m = sim.machines.get(this.id);
    this.keys.clear();
    if (!m || !m.alive) { this.target = null; return { keys: this.keys, aim: null }; }
    this.t += dt;
    const c = this.cap && this.capT > this.t ? this.cap : (this.cap = this.caps(m), this.capT = this.t + 2, this.cap);
    const pose = sim.pose(m.root.body);
    const pos = pose.p, fwd = q4.rot(pose.q, [0, 0, 1]);
    // ねらう相手
    this.retarget -= dt;
    let T = this.target && sim.machines.get(this.target);
    if (!T || !T.alive || this.retarget <= 0) {
      let best = null, bd = Infinity;
      for (const o of sim.machines.values()) {
        if (!sim.enemyOf(m, o)) continue;
        const d = v3.dist(pos, A3(o.root.body.translation())) * (o.id === this.target ? 0.75 : 1);
        if (d < bd) { bd = d; best = o; }
      }
      T = best; this.target = best ? best.id : null; this.retarget = 1.5;
    }
    let goal;
    let dist = 0, tp = null;
    if (T) {
      tp = A3(T.root.body.worldCom()); // 重心をねらう（人型は原点が足もとにある）
      dist = v3.dist(pos, tp);
      const to = v3.norm([tp[0] - pos[0], 0, tp[2] - pos[2]]);
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafe = -this.strafe; this.strafeT = 2 + Math.random() * 4; }
      const side = [to[2] * this.strafe, 0, -to[0] * this.strafe];
      if (dist > c.pref + 10) goal = to;
      else if (c.pref > 4 && dist < c.pref - 8) goal = v3.norm(v3.add(v3.mul(to, -0.6), side));
      else goal = c.pref <= 4 ? to : v3.norm(v3.add(v3.mul(to, 0.25), side));
    } else {
      // 相手がいない: ゆっくり真ん中へ
      goal = v3.norm([-pos[0], 0, -pos[2]]);
      if (v3.len([pos[0], 0, pos[2]]) < 15) goal = null;
    }
    // 先に地面がない（空中ステージ・崖）なら引き返す
    const v = m.root.body.linvel(), sp = Math.hypot(v.x, v.z);
    const probe = (dir, L) => !!sim.ray(v3.add(pos, v3.add(v3.mul(dir, L), [0, 2, 0])), [0, -1, 0], 14, m);
    const f0 = v3.norm([fwd[0], 0, fwd[2]]);
    let edge = !probe(f0, 6);
    if (sp > 2 && !probe(v3.norm([v.x, 0, v.z]), 4 + sp * 0.4)) edge = true;
    if (goal && !probe(goal, 6)) edge = true;
    let brake = false;
    if (edge) { goal = v3.norm([-pos[0], 0, -pos[2]]); brake = !probe(f0, 3.5); }
    // 引っかかったとき
    if (this.unstick > 0) {
      this.unstick -= dt;
      for (const k of c.back) this.keys.add(k);
      for (const k of (this.strafe > 0 ? c.left : c.right)) this.keys.add(k);
      if (this.unstick > 0.6) for (const k of c.jump) this.keys.add(k);
    } else if (goal) {
      const f2 = v3.norm([fwd[0], 0, fwd[2]]);
      const cross = f2[2] * goal[0] - f2[0] * goal[2], dot = v3.dot(f2, goal);
      const ang = Math.atan2(cross, dot);
      if (ang > 0.18) for (const k of c.left) this.keys.add(k);
      if (ang < -0.18) for (const k of c.right) this.keys.add(k);
      if (brake) for (const k of c.back) this.keys.add(k);
      else if (Math.abs(ang) < 1.3) for (const k of c.fwd) this.keys.add(k);
      if (c.fwd.size && Math.abs(ang) < 1.3) {
        this.stuck = sp < 0.6 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
        if (this.stuck > 1.6) { this.stuck = 0; this.unstick = 1.2; this.strafe = -this.strafe; }
      }
    }
    // ねらい
    let aim = null;
    if (T) {
      const tv = T.root.body.linvel();
      const lead = Math.min(2, dist / c.speed) * (0.4 + this.skill * 0.6);
      this.next -= dt;
      if (this.next <= 0) {
        const e = (1 - this.skill) * (1.5 + dist * 0.05);
        this.aimErr = [(Math.random() - 0.5) * e, (Math.random() - 0.5) * e * 0.6, (Math.random() - 0.5) * e];
        this.next = 0.35 + (1 - this.skill) * 0.5;
      }
      const want = v3.add(v3.add(tp, [tv.x * lead, 0.2 + tv.y * lead * 0.5, tv.z * lead]), this.aimErr);
      this.aim = this.aim ? v3.lerp(this.aim, want, Math.min(1, dt * (2 + this.skill * 6))) : want;
      aim = this.aim;
      // 撃つ
      if (dist < c.range) {
        let ok = true;
        if (c.fixed && !c.turret) {
          // 横の向きだけで比べる（重心と足もとの高さの差で外れないように）
          const to = v3.norm([tp[0] - pos[0], 0, tp[2] - pos[2]]), f2 = v3.norm([fwd[0], 0, fwd[2]]);
          ok = v3.dot(f2, to) > 0.93;
        }
        if (ok && Math.random() < 0.5 + this.skill * 0.5) for (const k of c.fire) this.keys.add(k);
      }
    }
    return { keys: this.keys, aim };
  }
}
const A3 = (o) => [o.x, o.y, o.z];
