// 強い CPU が操縦するモビルスーツ（巨大兵器の連続迎撃の追加フェーズ）。
// 機体はプレイヤーが乗るものと同じクラス（ms7.js・f91.js）で、性能も同じ。ここはプレイヤーの代わりに操作入力（m.ctl）を出すだけ
import * as THREE from 'three';
import { Ms, MS } from './ms7.js';
import { F91 } from './f91.js';
import { Raf, BOSS } from './raf.js';
import { clamp, lerp } from './noise.js';
import { finPick } from './fins.js';
import { hasField } from './ifield.js';

const V = THREE.Vector3, R = Math.random, _e = new V(), _q = new V(), _p = new V();
// 出てくる順（だんだん強くなる）
export const CPU_ORDER = ['acguy', 'gouf', 'zeta', 'god', 'sinanju', 'nu', 'xi', 'fau', 'f91', 'raf'];
// near〜far: 保ちたい間合い、sub: 右クリックの武器を使う割合と届く距離、sl: 格闘に行く距離
const STYLE = {
  acguy: { near: 60, far: 150, sub: 0.35, subR: 260, sl: 50 }, gouf: { near: 45, far: 130, sub: 0.3, subR: 260, sl: 58 },
  zeta: { near: 110, far: 260, sub: 0, subR: 0, sl: 52 }, f91: { near: 90, far: 230, sub: 0.45, subR: 600, sl: 55 },
  god: { near: 12, far: 40, sub: 0.75, subR: 500, sl: 56 }, sinanju: { near: 80, far: 220, sub: 0.4, subR: 600, sl: 56 },
  nu: { near: 120, far: 280, sub: 0.35, subR: 320, sl: 52 }, xi: { near: 140, far: 320, sub: 0.4, subR: 700, sl: 50 }, fau: { near: 120, far: 280, sub: 0.5, subR: 420, sl: 48 },
  raf: { near: 70, far: 170 },
};
// 相手が I フィールドつき（ラフレシア・ビグ・ザム・サイコガンダム）のとき、外からでも効く武器: main 左クリックが実弾、sub 右クリックが実弾。ない機体はビームだけなので、中へ飛びこんで戦う
const SOLID = { acguy: 'sub', gouf: 'main', god: 'sub', nu: 'sub' };
// 機体から見える GM: プレイヤーだけの演出（画面の揺れ・お知らせ・手配度・降車）を切り、弾と爆発を「敵のもの」にする
function sandbox(GM, me) {
  const no = () => {}, g = Object.create(GM), arms = Object.create(GM.arms), po = Object.create(GM.police), wr = GM.wreck ? Object.create(GM.wreck) : GM.wreck;
  arms.impact = (h, p, d, dmg) => GM.arms.impact(h, p, d, dmg, false);
  po.addShell = (p, v, o) => GM.police.addShell(p, v, { ...o, byPlayer: false });
  if (wr) { wr.pierce = (a, d, r, l, o) => GM.wreck.pierce(a, d, r, l, { ...o, byPlayer: false }); wr.stomp = (...a) => GM.wreck.stomp(...a); }
  const set = (o) => { for (const k in o) Object.defineProperty(g, k, { value: o[k], writable: true, configurable: true, enumerable: true }); };
  set({ arms, police: po, wreck: wr, ui: { hurt: no, big: no, toast: no }, toast: no, camShake: no, crime: no, reward: no, seen: no, cheats: {},
    boom: (p, r, by, pow, o) => GM.boom(p, r, false, pow, o), hurtCar: (c, d) => GM.hurtCar(c, d, false),
    mechEject: () => { me.m.pilot = false; me.m.ctl = null; } });
  return g;
}
export function spawnCpu(GM, k, x, z, lv) { // lv: 強さ 0〜1（ねらいの正確さ・反応の速さ・攻めの激しさ）
  const me = {}, g = sandbox(GM, me), m = me.m = k === 'raf' ? new Raf(g, x, z, Raf.floor(GM, x, z) + 110) : k === 'f91' ? new F91(g, x, z) : new Ms(g, k, x, z);
  m.cpu = new Cpu(GM, m, k, lv); m.wave = true; m.empty = false; m.noSell = true; if (m.isRaf) { m.boss = true; m.hp = BOSS.hp; } m.maxHp = m.hp;
  const up = m.update.bind(m);
  m.update = (dt) => {
    if (!m.ready) return;
    if (!m.cpu.on) { m.cpu.on = true; m.board(); if (!m.isRaf) m.state = 'drop'; }
    if (m.pilot && !m.dead) m.cpu.step(dt);
    up(dt);
  };
  GM.police.mechs.push(m); return m;
}

export class Cpu {
  constructor(GM, m, k, lv) {
    this.GM = GM; this.m = m; this.k = k; this.lv = lv; this.S = STYLE[k]; this.on = false; this.t = 0;
    this.side = R() < 0.5 ? 1 : -1; this.mvT = 0; this.losT = 0; this.los = false; this.dodge = 0; this.dir = 1; this.fT = 1; this.firing = false; this.sub = false; this.slT = 2; this.spT = 2.5; this.tfT = 6; this.stuck = 0; this.hop = 0; this.err = new V(); this.erT = 0; this.seen = new Set(); this.alt = 0; this.rest = false; this.last = new V(); this.tp = new V();
  }
  // 相手: 乗っている機体か車、なければ本人
  target() {
    const P = this.GM.P, o = P.mech || P.car || P; if (P.dead) return null;
    return { o, pos: o.body ? o.body.pos : o.pos, up: P.mech ? (P.mech.isRaf ? 24 : (P.mech.height || 17) * 0.55) : 1, vel: o.body ? o.body.v : o.vel };
  }
  // aimassist.js から呼ばれる。腕前の分だけずれた所をねらう
  // main: 本体だけをねらう（ν のファンネルの相手を選ぶとき）
  lock(main) {
    if (!main && this.finOK()) { const f = this.fin; return { o: f, pos: f.pos, up: 0, vel: f.vel, p: f.pos.clone().addScaledVector(this.err, 0.6) }; }
    const t = this.los && this.target(); if (!t) return null; const dc = t.o.decoy && R() < 0.5 ? t.o.decoy(R() * 99) : null; if (dc) { t.pos = dc.clone(); t.vel = null; } t.p = new V(t.pos.x, t.pos.y + t.up, t.pos.z).add(this.err); return t;
  }
  // プレイヤーの ν のファンネルを、ときどきねらう（自分が攻められているときは多め）
  finOK() { return !!this.fin && !this.fin.dead; }
  pickFin(dt) {
    if ((this.fnT = (this.fnT || 0) - dt) > 0) return; this.fnT = 1 + R();
    const m = this.m, o = this.GM.P.mech; this.fin = o && o.fnOut ? finPick(this.GM, m, m.isRaf ? 30 : (m.height || 17) * 0.75, 500, o.fnLock && o.fnLock.o === m ? 0.65 : 0.35) : null;
  }
  // 自分に向かってくる弾があるか（あれば、よける向き）
  threat() {
    const m = this.m, c = _p.set(m.pos.x, m.pos.y + 9, m.pos.z);
    for (const s of this.GM.police.shells) {
      if (s.from === m || !(s.byPlayer || s.ghost) || this.seen.has(s)) continue;
      _q.copy(c).sub(s.pos); const sp = s.vel.length() || 1, al = _q.dot(s.vel) / sp; if (al < 0 || al / sp > 0.95) continue;
      if (_q.lengthSq() - al * al > 14 * 14) continue;
      this.seen.add(s); if (this.seen.size > 60) this.seen.clear();
      if (R() < lerp(0.3, 0.8, this.lv)) return s;
    }
    return null;
  }
  // ラフレシア: 浮いたまま間合いを取り、遠くではビーム、近くでは触手。ときどき一気に詰める
  stepRaf(dt, C, T) {
    const m = this.m, GM = this.GM, tp = this.tp.set(T.pos.x, T.pos.y + T.up, T.pos.z), dx = T.pos.x - m.pos.x, dz = T.pos.z - m.pos.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    if ((this.losT -= dt) <= 0) { this.losT = 0.2; this.los = GM.lineClear(m.pos.x, m.pos.y + 30, m.pos.z, tp.x, tp.y + 3, tp.z); }
    if ((this.erT -= dt) <= 0) { this.erT = 0.35 + R() * 0.4; const r = (m.boss ? 1 : 2.5) * clamp(d / 150, 0.4, 2); this.err.set((R() - 0.5) * 2 * r, (R() - 0.5) * r, (R() - 0.5) * 2 * r); }
    const F = hasField(T.o) ? T.o : null, beamOK = !F || this.finOK() || F.inField(_q.set(m.pos.x, m.pos.y + 26, m.pos.z)), near = F ? 30 : this.S.near, far = F ? 75 : this.S.far; // I フィールドつきの相手には、触手が届く所まで詰める
    C.beam = false; C.camYaw = Math.atan2(dx, dz); C.aim.copy(this.finOK() ? this.fin.pos : tp).add(this.err);
    if ((this.mvT -= dt) <= 0) { this.mvT = 1.2 + R() * 2; if (R() < 0.5) this.side *= -1; this.rush = R() < 0.35; this.alt = 4 + R() * 26; }
    const f = !this.los || d > far ? 1 : this.rush ? (d > (F ? 14 : 35) ? 1 : 0) : d < near ? -0.7 : 0, l = this.side * (this.los ? 0.7 : 0.4);
    const x = ux * f + uz * l, z = uz * f - ux * l, n = Math.max(1, Math.hypot(x, z)); C.mx = x / n; C.mz = z / n;
    const y = T.pos.y + this.alt + (this.los ? 0 : 35) - m.pos.y; if (y > 4) C.up = true; else if (y < -4) C.down = true;
    if ((this.fT -= dt) <= 0) { this.firing = !this.firing; this.fT = this.firing ? (m.boss ? 3 + R() * 2 : 1.6 + R() * 1.4) : (m.boss ? 0.5 + R() * 0.5 : 0.8 + R() * 0.8); } // 撃つ区切りの合間が攻めどき
    if (this.firing && this.los) { if (d < 95) { C.fire = true; if (beamOK && (m.rage || F)) C.beam = true; } else if (beamOK) C.beam = true; } // 激しくなると、近くでも触手とビームを同時に使う
  }
  step(dt) {
    const m = this.m, GM = this.GM, C = m.ctl ||= { aim: new V() }, lv = this.lv, D = MS[this.k], T = this.target(); let S = this.S; this.t += dt;
    C.up = C.down = C.boost = C.fire = C.aiming = C.slash = C.max = C.maxH = C.morph = C.vul = false; C.mx = C.mz = 0; C.camYaw = m.yaw; C.camPitch = 0; C.aim.set(m.pos.x + Math.sin(m.yaw) * 60, m.pos.y + 12, m.pos.z + Math.cos(m.yaw) * 60);
    if (!T || m.state !== 'walk') return;
    this.pickFin(dt);
    if (m.isRaf) return this.stepRaf(dt, C, T);
    const fly = !D || D.fly, H = m.height || 17, tp = this.tp.set(T.pos.x, T.pos.y + T.up, T.pos.z), dx = T.pos.x - m.pos.x, dz = T.pos.z - m.pos.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d, dy = T.pos.y - m.pos.y, wr = !!m.wr;
    if ((this.losT -= dt) <= 0) { this.losT = 0.2; const e = _e.set(m.pos.x, m.pos.y + H * 0.75, m.pos.z); this.los = GM.lineClear(e.x, e.y, e.z, tp.x, tp.y + (T.o.isMech ? 3 : 0.5), tp.z); }
    if ((this.erT -= dt) <= 0) { this.erT = 0.35 + R() * 0.4; const r = lerp(8, 1.6, lv) * clamp(d / 150, 0.3, 2); this.err.set((R() - 0.5) * 2 * r, (R() - 0.5) * r, (R() - 0.5) * 2 * r); }
    C.camYaw = Math.atan2(dx, dz); C.camPitch = -Math.atan2(tp.y - m.pos.y - H * 0.75, d); C.aim.copy(tp).add(this.err);
    // ---- I フィールドつきの相手: 外からのビームは効かないので、中へ飛びこむ（dive）→ 離れて実弾やバルカン、をくり返す
    const F = hasField(T.o) ? T.o : null, FR = F ? F.ifield || 20 : 0, solid = SOLID[this.k], inF = !F || F.inField(_q.set(m.pos.x, m.pos.y + H * 0.65, m.pos.z));
    if (F) {
      if (!this.dive || inF) this.dvT = (this.dvT || 0) - dt; // 飛びこむ間は、中に入ってから時間を数える
      if (this.dvT <= 0) { this.dive = !this.dive; this.dvT = this.dive ? lerp(2.2, 4.5, lv) + R() : (solid ? 4 + R() * 3 : lerp(3.2, 1.4, lv) + R()); }
      S = this.dive ? { ...S, near: 9, far: FR - 9 } : { ...S, near: FR + 22, far: Math.max(FR + 80, solid ? S.far : 0), subR: Math.max(S.subR, 340) };
    } else this.dive = false;
    const beamOK = inF || this.finOK(); // ビームが通るか（ν のファンネルには、いつでも効く）
    // ---- 動き: 間合いを保ちながら横へ。隠れられたら回りこむ
    if ((this.mvT -= dt) <= 0) { this.mvT = 0.7 + R() * 1.5; if (R() < 0.55) this.side *= -1; this.dash = R() < lerp(0.35, 0.8, lv); this.alt = fly ? (R() < 0.45 ? 0 : R() * lerp(14, 45, lv)) : 0; this.hop = !fly && R() < 0.4 ? 0.4 : 0; }
    let f = d > S.far || !this.los ? 1 : d < S.near ? -0.9 : 0, l = d > S.far * 2 ? 0.25 : this.los ? 1 : 0.6; if (this.k === 'god' && d > S.near) f = 1;
    if (this.dive) { if (d > S.far) l = 0.25; if (fly) this.alt = Math.max(0, T.up - H * 0.6); } // 相手の胴の高さで飛びこむ
    l *= this.side; let boost = this.dash || d > S.far * 1.4 || (this.dive && !inF);
    // ---- よける
    if (this.dodge <= 0) { const s = this.threat(); if (s) { this.dodge = 0.35 + R() * 0.25; this.dir = (s.vel.z * (m.pos.x - s.pos.x) - s.vel.x * (m.pos.z - s.pos.z)) >= 0 ? 1 : -1; this.dv = [s.vel.z, -s.vel.x]; const n = Math.hypot(...this.dv) || 1; this.dv[0] /= n; this.dv[1] /= n; this.hop = fly ? 0 : 0.3; this.dUp = R() < 0.5; } }
    let mx = ux * f + uz * l, mz = uz * f - ux * l;
    if (this.dodge > 0) { this.dodge -= dt; mx = this.dv[0] * this.dir; mz = this.dv[1] * this.dir; boost = true; if (fly && this.dUp) C.up = true; }
    const n = Math.hypot(mx, mz) || 1; C.mx = mx / n; C.mz = mz / n; C.boost = boost;
    // 壁に引っかかったら上がって越える
    const mv = Math.hypot(m.pos.x - this.last.x, m.pos.z - this.last.z) / Math.max(dt, 1e-3); this.last.copy(m.pos); this.stuck = mv < 4 && m.pslash == null && !m.gf ? this.stuck + dt : Math.max(0, this.stuck - dt * 1.5);
    if (this.stuck > 0.5) { C.up = fly || this.t % 0.7 < 0.35; if (this.stuck > 2) { this.side *= -1; this.stuck = 0.6; } }
    // ---- 高さ。ブーストが減ったら降りて回復する
    if (fly) {
      if (m.boostE < 0.15) this.rest = true; else if (m.boostE > 0.75) this.rest = false;
      if (!wr) { if (this.rest && this.stuck < 0.5) { C.up = false; C.down = true; } else if (dy + this.alt > 6 || (!this.los && d < S.far * 1.5)) C.up = true; else if (dy + this.alt < -12) C.down = true; }
    } else { if (this.hop > 0) { this.hop -= dt; C.up = true; } else if (dy > 14 && this.los) C.up = this.t % 0.9 < 0.5; }
    // ---- 変形（Ζ・Ξ）: 遠いときに使って近づく
    const tf = this.k === 'zeta' || this.k === 'xi'; this.tfT -= dt;
    if (tf && this.tfT <= 0 && !m.ram) {
      if (!wr && (d > S.far * 1.6 || (R() < (F ? 0.6 : 0.25) && d > S.near)) && m.pslash == null && !m.salvo) { this.tfT = 7 + R() * 5; if (this.k === 'zeta') C.max = true; else C.morph = true; }
      else if (wr) { this.tfT = 9 + R() * 8; if (this.k === 'zeta') C.max = true; else C.morph = true; } else this.tfT = 1;
    }
    if (wr && this.k === 'zeta') { C.boost = d > 200; if (d < 90 && !m.ram) { C.camYaw = m.yaw + this.side * 0.9; C.camPitch = -0.3; } } // 通りすぎたら大きく回る
    // ---- 撃つ: 区切って撃ち、合間に武器を持ちかえる
    this.fT -= dt;
    if (this.fT <= 0) { this.firing = !this.firing; if (this.firing) { this.sub = S.sub > 0 && d < S.subR && R() < S.sub; this.fT = lerp(0.9, 2.2, lv) * (0.7 + R() * 0.6) + (this.sub ? 0.6 : 0); } else this.fT = lerp(1.3, 0.3, lv) * (0.6 + R() * 0.8); }
    if (F && !beamOK && solid === 'sub') this.sub = d < S.subR; // 外からは実弾だけ
    const mainOK = this.k === 'god' ? d < 45 : beamOK || solid === 'main', subOK = beamOK || !!solid, gatOnly = !T.o.isMech && !T.o.body; // 歩いている相手には、爆発する弾だけ使う
    if (this.los && this.firing && d < 800) { const sub = this.sub && subOK && !gatOnly && !wr; C.aiming = sub || (this.k === 'god' && !mainOK && !gatOnly); C.fire = mainOK || C.aiming; C.vul = !!F && !beamOK && !solid && d < 420; }
    // ---- 格闘
    if ((this.slT -= dt) <= 0 && this.los && Math.abs(dy) < 40) {
      if (wr ? d < 230 && d > 60 : d < S.sl) { C.slash = true; this.slT = lerp(3.4, 1.3, lv) * (0.7 + R() * 0.6) + (wr ? 2 : 0); }
    }
    // ---- 必殺技
    if ((this.spT -= dt) <= 0 && this.los && m.pslash == null && !wr) {
      this.spT = 0.5; const k = this.k, ok = m.spE >= 0.99, hp = m.hp / m.maxHp;
      if (k === 'f91') { if (!m.maxOn && m.maxE >= 0.99 && hp < 0.85) C.max = true; }
      else if (k === 'nu') { if (m.spOn ? !m.fnLock : ok) { C.max = true; this.spT = 1; } }
      else if (k === 'sinanju') { if (!m.spOn && ok && (hp < 0.9 || this.dive)) C.max = true; }
      else if (k === 'god') { if (ok && d < 130 && d > 9) { C.max = true; this.spT = 3; } }
      else if (k === 'gouf') { if (ok && !m.wire && d > 60 && d < 200) { C.max = true; this.spT = lerp(8, 4, lv); } }
      else if (k === 'xi' || k === 'fau') { if (ok && !m.lite && d < 600) { C.max = true; this.spT = 4 + R() * 4; } }
    }
  }
}
