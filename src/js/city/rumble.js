// コントローラーの振動。大きいモーター（低い響き）と小さいモーター（細かい手ざわり）の 2 つを、起きたことごとの短い波と、続いている揺れ（エンジン・路面・ブースト）の重ね合わせで動かす
// 起きたことは、音を出す関数（audio・arms）に相乗りして拾う（音と振動がいつも合う。音を足すときはここに何も書かなくてよい）
import { clamp } from './noise.js';
import { WEAPONS } from './weapons.js';

const STEP = 0.05, DUR = 180; // 送る間隔（秒）・1 回の長さ（ミリ秒。次が届かなければ勝手に止まる）
const rnd = () => Math.random() * 2 - 1;

export class Rumble {
  constructor(GM, o) {
    this.GM = GM; this.o = o; this.ev = []; this.last = {}; this.t = 0; this.sent = 0; this.out = [0, 0]; this.new = false; this.demoT = 0; this.sh = 0; this.n1 = this.n2 = 0;
    this.steps = 0; this.vy = 0; this.hp = null; this.heart = 0; this.who = null; this.car = null; this.comp = []; this.idleT = 0; this.scr = 0; this.cv = 0; this.fx = {};
    const A = o.audio, W = o.arms, on = (T, k, fn) => { const f = T[k]; if (typeof f === 'function') T[k] = (...a) => { fn(...a); return f.apply(T, a); }; };
    // 距離で弱まる。自分の機体・車が出したものはそのまま
    const near = (p, r) => { const P = GM.P, m = P.mech; if (!p) return 1; if (m && m.pos.distanceTo(p) < 32) return 1; const d = GM.focusPos().distanceTo(p); return d > r * 5 ? 0 : 1 / (1 + (d / r) ** 2); };
    on(A, 'msStep', (p, g = 1) => { const k = near(p, 22) * g; this.hit('step', 0.34 * k, 0.1 * k, 0.085); this.hit('step2', 0.12 * k, 0, 0.16, 0.06); }); // 重い足音: 着いた衝撃と、少し遅れた地響き
    on(A, 'cannon', (p) => { const k = near(p, 12); this.hit('can', 0.85 * k, 0.6 * k, 0.13); this.hit('can2', 0.25 * k, 0.08 * k, 0.3, 0.1); });
    on(A, 'beam', (p) => { const k = near(p, 9); this.hit('beam', 0.3 * k, 0.55 * k, 0.1); });
    on(A, 'saber', (p) => { const k = near(p, 9); this.hit('sab', 0.12 * k, 0.38 * k, 0.15, 0, 0.05); });
    on(A, 'boost', (p, d = 0.9) => { const k = near(p, 9) * Math.min(1.3, d); this.hit('bst', 0.2 * k, 0.24 * k, 0.2, 0, 0.05); });
    on(A, 'servo', (p, g = 1) => { const k = near(p, 7) * Math.min(1.5, g); this.hit('srv', 0, 0.12 * k, 0.14, 0, 0.04); });
    on(A, 'dock', (p) => { const k = near(p, 9); this.hit('dock', 0.4 * k, 0.45 * k, 0.05); });
    on(A, 'explosion', (p) => { const k = near(p, 24); this.hit('exp', k, 0.7 * k, 0.16); this.hit('exp2', 0.4 * k, 0.12 * k, 0.45, 0.12); });
    on(A, 'collapse', (p, g = 1, d = 5) => { const k = near(p, 50) * Math.min(1.2, g); this.hit('col', 0.5 * k, 0.2 * k, d * 0.35, 0, 0.3, 0.6); });
    on(A, 'crash', (v, p) => { const k = near(p, 4) * clamp(v, 0, 1); this.hit('crs', k, 0.85 * k, 0.06 + 0.08 * k); if (k > 0.4) this.hit('crs2', 0.3 * k, 0.35 * k, 0.16, 0.09, 0, 0.7); });
    on(A, 'breakProp', (kind, p, v = 1) => { const k = near(p, 3.5) * clamp(v, 0, 1); this.hit('brk', 0.3 * k, 0.5 * k, 0.05); });
    on(A, 'splash', (p, v = 1) => { const k = near(p, 4); this.hit('spl', 0.25 * k, 0.28 * k, 0.16, 0, 0.03, 0.5); });
    on(A, 'shift', () => { this.hit('sft', 0.16, 0.12, 0.03); this.hit('sft2', 0.06, 0.1, 0.03, 0.08); });
    on(A, 'backfire', (p) => { const k = near(p, 4); this.hit('bkf', 0.2 * k, 0.3 * k, 0.035); });
    on(A, 'scrape', (l) => { this.scr = Math.max(this.scr, clamp(l, 0, 1)); });
    // 手に持つ銃: 反動の大きさで変える。弾倉の入れかえは音と同じ 3 拍
    on(W, 'playerFire', (w) => { const g = this.gun(w); this.hit('gun', g[0], g[1], g[2]); if (g[3]) this.hit('gun2', 0.1, 0.06, 0.1, 0.05); });
    on(W, 'click', () => this.hit('clk', 0, 0.16, 0.015));
    on(W, 'reloadSound', () => { this.hit('rl1', 0, 0.16, 0.02); this.hit('rl2', 0.06, 0.2, 0.03, 0.25); this.hit('rl3', 0.16, 0.26, 0.025, 0.5); });
    on(W, 'sound', (w, p) => { if (GM.P.mech && p && near(p, 1) === 1) this.hit('vul', 0.13, 0.34, 0.03); }); // 頭部バルカンなど
    on(GM, 'thud', (p, v = 4) => { const k = near(p, 2.5) * clamp(v / 8, 0.2, 1); this.hit('thd', 0.42 * k, 0.3 * k, 0.05); });
  }
  gun(w) {
    const W = WEAPONS[w], heavy = !!W && (!!W.pellets || !!W.scope);
    return heavy ? [0.85, 0.7, 0.085, 1] : W && W.auto ? [0.26, 0.46, 0.028, 0] : [0.4, 0.6, 0.042, 0];
  }
  // 波を 1 つ足す: 強さ（大・小）、消える速さ τ、遅れ、立ち上がり、ざらつき。続けて起きたら慣れて弱く、同じものは置きかえる
  hit(key, s, w, tau, delay = 0, rise = 0, rough = 0) {
    if (!(s > 0.012 || w > 0.012)) return;
    const l = this.last[key], k = l !== undefined && this.t - l < 0.22 ? 0.72 : 1; this.last[key] = this.t;
    const i = this.ev.findIndex((e) => e.key === key); if (i >= 0) { const e = this.ev[i], v = Math.exp(-Math.max(0, e.t) / e.tau); if (e.t >= 0 && e.s * v > s * k * 1.3 && e.w * v > w * k) return; this.ev.splice(i, 1); } // 遠くの小さい音で、近くの大きい揺れを消さない
    this.ev.push({ key, s: Math.min(1, s * k), w: Math.min(1, w * k), tau, t: -delay, rise, rough, on: false });
  }
  demo() { this.ev.length = 0; this.demoT = 1.1; for (let i = 0; i < 3; i++) this.hit('d' + i, 0.1, 0.25, 0.03, i * 0.12); this.hit('d4', 0.8, 0.6, 0.12, 0.5); }
  // 続いている揺れ [大, 小]
  flow(dt) {
    const GM = this.GM, P = GM.P, n1 = this.n1, n2 = this.n2; let s = 0, w = 0; const add = (a, b) => { s += a; w += b; };
    const who = P.mech || P.car || P; if (who !== this.who) { this.who = who; this.hp = null; this.comp = []; this.vy = 0; this.cv = 0; this.idleT = 0; }
    if (P.dead) return [0, 0];
    // 傷を受けた: 減った分だけ（人は体力の割合、機体も割合）
    const hp = P.mech ? P.mech.hp : P.hp; if (this.hp !== null && hp < this.hp - 0.01) { const r = clamp((this.hp - hp) / (P.mech ? 2500 : 40), 0.08, 1); this.hit('hurt', 0.25 + 0.6 * r, 0.2 + 0.5 * r, 0.05 + 0.1 * r); } this.hp = hp;
    if (P.mech) {
      const m = P.mech; if (m.boosting || m.bsT > 0) add(0.07 + 0.03 * n1, 0.1 + 0.05 * n2); // 噴射のうなり
      if (m.wire) add(0.1 + 0.04 * n1, 0.05); // ワイヤーの張り
    } else if (P.car) {
      const c = P.car, b = c.body, v = Math.max(0, c.speed || 0), vy = b.v.y, jolt = Math.abs(vy - this.cv) / Math.max(dt, 0.008); this.cv = vy;
      if (c.air) { const pw = clamp(v / 60, 0, 1), up = clamp((c.alt ?? 5) / 3, 0.3, 1); if (c.heli) add((0.07 + 0.05 * Math.sin(this.t * 32)) * up, 0.03 + 0.04 * pw); else if (c.jet) add(0.03 + 0.04 * pw, 0.05 + 0.1 * pw + 0.03 * n2); else add(0.02 * pw, 0.07 * pw * (1 + n2 * 0.5)); }
      else if (c.boat) { add(0.02 + 0.03 * clamp(v / 20, 0, 1), 0.03 + 0.04 * clamp(v / 20, 0, 1)); if (jolt > 9) this.hit('wave', clamp((jolt - 9) / 50, 0.04, 0.5), 0.1, 0.08); }
      else if (c.bike && !(c.wheels && c.wheels.length)) { const k = clamp(v / 9, 0, 1); add(0.015 * k, 0.05 * k * (1 + n2 * 0.6)); if (jolt > 14) this.hit('bump', clamp((jolt - 14) / 70, 0.05, 0.5), 0.2, 0.04); }
      else {
        const sp = c.spec || {}, lo = sp.idle || 800, hi = sp.redline || 6500, r = clamp(((c.rpm || lo) - lo) / (hi - lo), 0, 1), th = c.throttle || 0;
        this.idleT = v < 0.5 && th < 0.1 ? this.idleT + dt : 0; const id = clamp(1 - (this.idleT - 3) / 2, 0, 1); // 止まったままならアイドリングの揺れは消える
        add((0.03 * (1 - r) + 0.035 * th) * id, (0.02 + 0.1 * r * (0.35 + 0.65 * th)) * id); // 低い回転は大きいモーター、回すほど小さいモーターへ
        if (c.nosOn) add(0.14 + 0.05 * n1, 0.2 + 0.06 * n2);
        let bump = 0, slip = 0, soft = 0, N = 0; const W = c.wheels || [];
        for (let i = 0; i < W.length; i++) { const q = W[i], cm = q.comp || 0, d = this.comp[i] === undefined ? 0 : Math.abs(cm - this.comp[i]) / Math.max(dt, 0.008); this.comp[i] = cm; if (!q.contact) continue; N++; bump = Math.max(bump, d); if (q.surf >= 2) soft += 0.25; else slip = Math.max(slip, clamp(((q.slipV || 0) - 3) / 10, 0, 1)); }
        if (bump > 0.35) this.hit('bump', clamp((bump - 0.35) / 3.2, 0.03, 0.75), clamp((bump - 0.35) / 4.5, 0.03, 0.5), 0.045); // 段差・継ぎ目: サスペンションの縮む速さ
        if (N) { const k = clamp(v / 30, 0, 1); add(0.012 * k, 0.03 * k * (1 + n2 * 0.5)); if (soft) add(soft * clamp(v / 12, 0, 1) * (0.1 + 0.07 * n1), soft * clamp(v / 12, 0, 1) * (0.12 + 0.1 * n2)); } // 舗装はかすかに、草・土はごつごつ
        if (slip) add(0.05 * slip, slip * (0.16 + 0.1 * n2)); // タイヤのすべり
      }
      if (this.scr > 0.02) add(0.08 * this.scr * (1 + n1), this.scr * (0.25 + 0.15 * n2));
    } else {
      const v = P.vel ? Math.hypot(P.vel.x, P.vel.z) : 0, g = P.onGround && !P.swim;
      if (g && this.air && this.vy < -3.2) { const k = clamp((-this.vy - 3.2) / 11, 0.08, 1); this.hit('land', 0.75 * k, 0.45 * k, 0.05 + 0.05 * k); } // 着地: 落ちた速さで
      if (!g && P.vel) { this.vy = P.vel.y; if (!P.swim && !P.climb && (P.chute || P.vel.y < -12)) add(0.02, P.chute ? 0.05 * (1 + n2) : clamp((-P.vel.y - 12) / 40, 0, 1) * 0.16 * (1 + n2 * 0.4)); } // 風
      this.air = !g;
      if (g && v > 2.6) { this.steps += v * dt / (v > 4 ? 1.25 : 0.8); if (this.steps >= 1) { this.steps %= 1; const k = clamp(v / 7, 0.3, 1); this.hit('foot', 0.05 * k, 0.06 * k, 0.03); } } // 走る足: ごく軽く（歩きでは振動しない）
      const mx = P.maxHp || 100; if (P.hp > 0 && P.hp < mx * 0.25) { this.heart += dt; if (this.heart > 0.55 + P.hp / mx * 1.6) { this.heart = 0; this.hit('hb1', 0.2, 0.03, 0.05); this.hit('hb2', 0.13, 0.02, 0.05, 0.16); } } // 体力が少ない: 心臓の音
    }
    return [s, w];
  }
  tick(dt, pad) {
    this.t += dt; const g = Number(this.GM.CS.opt.padVib ?? 1), live = pad.live && g > 0, D = pad.devs; this.sent += dt; this.demoT -= dt;
    const sh = this.o.shake();
    if (!live && !(this.demoT > 0 && g > 0 && D)) { this.ev.length = 0; this.scr = 0; this.sh = sh; this.hp = null; this.stop(D); return; }
    this.n1 += (rnd() - this.n1) * Math.min(1, dt * 22); this.n2 += (rnd() - this.n2) * Math.min(1, dt * 45);
    let [s, w] = live ? this.flow(dt) : [0, 0]; this.scr *= Math.exp(-dt * 12);
    // 画面だけが揺れたとき（上の波がどれも出ていない）も少し
    if (live && sh > this.sh + 0.12 && !this.ev.some((e) => e.t < 0.12 && e.s > 0.15)) this.hit('shk', sh * 0.5, sh * 0.25, 0.1); this.sh = sh;
    s = 1 - clamp(s, 0, 1); w = 1 - clamp(w, 0, 1); let fresh = false;
    for (let i = this.ev.length - 1; i >= 0; i--) {
      const e = this.ev[i]; if (e.t >= 0) {
        if (!e.on) { e.on = true; if (e.s > 0.04 || e.w > 0.04) fresh = true; }
        const k = (e.rise ? Math.min(1, (e.t + 0.016) / e.rise) : 1) * Math.exp(-Math.max(0, e.t - e.rise) / e.tau) * (e.rough ? 1 + e.rough * 0.6 * this.n2 : 1);
        s *= 1 - clamp(e.s * k, 0, 1); w *= 1 - clamp(e.w * k, 0, 1); if (e.t > e.rise + e.tau * 5) { this.ev.splice(i, 1); continue; }
      }
      e.t += dt;
    }
    s = (1 - s) * g; w = (1 - w) * g;
    const fl = pad.style === 'nin' ? 0 : 0.05, f = (v) => (v < 0.012 ? 0 : Math.min(1, fl + v * (1 - fl))); s = f(s); w = f(w); // 回るおもりのモーター（Xbox など）は弱すぎると回らないので底上げ
    if (!s && !w) { this.stop(D); return; }
    this.new = this.new || fresh; const diff = Math.max(Math.abs(s - this.out[0]), Math.abs(w - this.out[1]));
    if ((this.new && this.sent > 0.012) || (this.sent >= STEP && (diff > 0.012 || this.sent > 0.12))) { this.new = false; this.sent = 0; this.out = [s, w]; this.send(D, s, w); }
  }
  send(D, s, w) { for (const g of D || []) { const H = g.vibrationActuator; if (!H || !H.playEffect) continue; try { const r = H.playEffect('dual-rumble', { startDelay: 0, duration: DUR, strongMagnitude: s, weakMagnitude: w }); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 使えない */ } } }
  stop(D) { if (!this.out[0] && !this.out[1]) return; this.out = [0, 0]; for (const g of D || []) { const H = g.vibrationActuator; if (H && H.reset) { try { const r = H.reset(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 使えない */ } } } }
}
