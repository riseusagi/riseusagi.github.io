// 高架の線路と駅: 橋げた・橋脚・砂利の線路・防音壁、ホーム（屋根・柱・風よけ・ベンチ・駅名標・発車標・自販機）、歩道からの屋根つき階段
// 位置の書き方は substation.js と同じ（o 横・h レール面からの高さ・s 線に沿った位置。階段だけは実際の高さ）
import * as THREE from 'three';
import { MeshBuilder } from './meshbuilder.js';
import { hash01 } from './noise.js';
import { frame, railY, ostatic, tiltStatic, blockWalk } from './rail.js';
import { Pen, ART, CELL, drawStation, surface, noise } from './substation.js';
import { boreAt, bendAt, railShift, BLOCK } from './bores.js';
import { roadQuery, lineOffset, heightAt, smoothHeightAt, CURB, ROADS, lineClass } from './world.js';

const FL = 1.1, EDGE = 3.75, W = 7.3, TW = 4.7, DECK = 45, HALF = 40, LAMP_O = 5.6, LAMP_H = FL + 3.3;
const ROOF = [[3.35, FL + 3.85], [7.6, FL + 3.45]], G0 = 24.1, G1 = 26.3; // 屋根の線路側と外側 / 階段への出入り口
const STEEL = [0.6, 0.62, 0.64], DARK = [0.1, 0.105, 0.11], WHITE = [1, 1, 1], CREAM = [0.8, 0.79, 0.74], PALE = [0.8, 0.82, 0.82], CON = [0.92, 0.91, 0.88];
const ARCH = [[4.9, -0.3], [4.9, 2], ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => [4.9 * Math.cos(i * Math.PI / 10), 2 + 4.9 * Math.sin(i * Math.PI / 10)]), [-4.9, 2], [-4.9, -0.3]];
const roofH = (o) => ROOF[0][1] + (ROOF[1][1] - ROOF[0][1]) * (o - ROOF[0][0]) / (ROOF[1][0] - ROOF[0][0]);

function makeRib() { // 波板（1m に 4 山）
  const n = noise(256, 10, 361);
  return surface(256, 256, [1, 1], 5, (x, y, o) => { const t = (x % 64) / 64, h = Math.min(1, Math.max(0, 2.4 - Math.abs(t - 0.5) * 7)), k = 204 + (n(x, y * 0.3) - 0.5) * 26 + h * 14; o[0] = k; o[1] = k; o[2] = k - 3; o[3] = h; o[4] = 0.5; });
}
// 夜は屋根の下の照明で明るくする（昼は太陽と空の光だけ）。aL の種類: 0 ホーム・1 階段
function lampLit(mat, uNight) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLamp = uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aL;\nvarying vec4 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = aL;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLamp;\nvarying vec4 vL;').replace('#include <aomap_fragment>', `#include <aomap_fragment>
    if (vL.w > 15.) { // 山のトンネル: 入口から奥へ外の光が消え、壁の照明だけになる
      float q = smoothstep(16., 0., vL.z), th = vL.w - 20.;
      reflectedLight.directDiffuse *= q; reflectedLight.directSpecular *= q; reflectedLight.indirectDiffuse *= mix(.05, 1., q); reflectedLight.indirectSpecular *= mix(.02, 1., q);
      vec3 nw = inverseTransformDirection(normal, viewMatrix); vec2 nl = vec2(dot(nw, vec3(-cos(th), 0., sin(th))), nw.y); float e = 0.;
      for (int i = 0; i < 2; i++) { vec2 v = vec2(i == 0 ? -4.1 : 4.1, 4.4) - vL.xy; float d = max(length(v), .5); e += max(dot(nl, v / d), 0.) / (1. + d) + .12 / (1. + d); }
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .86, .62) * e * 1.25 * (.75 + .25 * cos(vL.z * .6283));
    } else if (uLamp > .01 && abs(vL.z) < 60.) {
      float kd = floor((vL.w + 5.) / 10.), th = vL.w - kd * 10.; bool st = kd > .5;
      vec3 nw = inverseTransformDirection(normal, viewMatrix); vec2 nl = vec2(dot(nw, vec3(-cos(th), 0., sin(th))), nw.y);
      vec2 v = vec2((st ? 0. : sign(vL.x) * ${LAMP_O.toFixed(2)}) - vL.x, (st ? 2.8 : ${LAMP_H.toFixed(2)}) - vL.y); float d = max(length(v), .4); v /= d;
      float end = st ? 1. : smoothstep(46., 34., abs(vL.z)), up = st ? 1. : smoothstep(-.6, .6, vL.y);
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .97, .9) * uLamp * end * up * (max(dot(nl, v), 0.) * 1.5 / (.6 + d) + .3 / (1.5 + d));
    }`);
  };
  mat.customProgramCacheKey = () => 'elevlit2';
  return mat;
}

const NAMES = ['conc', 'floor', 'track', 'tac', 'rib', 'tile', 'metal', 'paint', 'glass', 'glow', 'art', 'ads', 'own'], CAST = new Set(['conc', 'rib', 'paint', 'tile']);
export class ElevStations {
  constructor(rail, subs) { this.rail = rail; this.subs = subs; this.mats = null; this.uNight = { value: 0 }; }
  materials() {
    if (this.mats) return this.mats;
    const s = this.subs, M = s.materials(), S = (o) => lampLit(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, ...o }), this.uNight), T = (k, make) => s.skin(k, S, make);
    return this.mats = { conc: T('conc'), floor: T('floor'), track: T('track'), tac: T('tac'), tile: T('tile'), rib: T('rib', makeRib), metal: S({ roughness: 0.4, metalness: 0.45 }), paint: S({ roughness: 0.55 }), glass: this.rail.glassMat, glow: new THREE.MeshBasicMaterial({ vertexColors: true }), art: new THREE.MeshBasicMaterial({ map: M.art.map, vertexColors: true }), ads: new THREE.MeshBasicMaterial({ map: M.ads.map, vertexColors: true }) };
  }
  // 道路の橋の材質（街のかたまりごとに使うので、駅の照明の計算は入れない）
  roadBridge() { this.materials(); const S = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, ...o }); return { conc: this.subs.skin('conc', S), steel: S({ roughness: 0.55, metalness: 0.2 }) }; }
  set(f0) { const o = {}; for (const n of NAMES) { o[n] = new MeshBuilder({ color: true, extra: 'aL', extraSize: 4 }); o[n].ox = f0.x; o[n].oz = f0.z; } return o; }
  // range: カメラがこの距離より近いときだけ描く（0 = いつも）
  add(sec, B, f0, own, at, range, cast = true) {
    const M = this.materials();
    for (const n of NAMES) {
      const b = B[n]; if (b.empty) continue;
      const m = new THREE.Mesh(b.build(), n === 'own' ? own : M[n]); m.position.set(f0.x, 0, f0.z); m.updateMatrix(); m.matrixAutoUpdate = false; m.castShadow = cast && CAST.has(n); m.receiveShadow = true; m.userData.city = true;
      if (n === 'glass') m.renderOrder = 3;
      this.rail.GM.scene.add(m); sec.meshes.push(m); if (range) (sec.near ||= []).push([m, at, range]);
    }
  }
  // 断面の折れ線を a〜b に引きのばす（外向きは進む向きの左）
  prof(p, mb, P, a, b, col) {
    let t = 0;
    for (let i = 0; i + 1 < P.length; i++) { const [o0, h0] = P[i], [o1, h1] = P[i + 1], l = Math.hypot(o1 - o0, h1 - h0); p.face(mb, [[o0, h0, a], [o0, h0, b], [o1, h1, b], [o1, h1, a]], [-(h1 - h0) / l, (o1 - o0) / l, 0], col, [t, a, t, b, t + l, b, t + l, a]); t += l; }
  }
  build(L, sec, s0, s1) {
    const f0 = frame(L, (s0 + s1) / 2, {}), D = this.set(f0), pens = new Map(), pen = (S) => { let p = pens.get(S); if (!p) pens.set(S, p = new Pen(L, S.s)); return p; };
    for (let a = s0; a < s1 - 0.01; a += 5) {
      const b = Math.min(s1, a + 5), m = (a + b) / 2, S = L.st.reduce((x, y) => (Math.abs(y.s - m) < Math.abs(x.s - m) ? y : x)), wide = Math.abs(m - S.s) < DECK;
      const bore = boreAt(L, m); if (bore) { this.tube(L, D, sec, a, b, bore); continue; }
      this.deck(L, pen(S), D, sec, a, b, wide, wide && Math.abs(m - S.s) < HALF);
      for (let q = Math.ceil(a / 25) * 25; q < b; q += 25) if (((q % 100) + 100) % 100 !== 0) this.pier(L, pen(S), D, sec, q, wide ? W : TW); // 橋脚（交差点を避けて 25m ごと）
    }
    for (const r of L.bores || []) for (const e of [0, 1]) if (r[e] >= s0 && r[e] < s1) this.portal(L, D, sec, r, e);
    this.add(sec, D, f0, null, 0, 0);
    for (const S of L.st) if (S.s >= s0 && S.s < s1) {
      const own = new THREE.MeshBasicMaterial({ map: drawStation(L, S), vertexColors: true }); (sec.own ||= []).push(own);
      const fs = frame(L, S.s, {}), T = this.set(fs), F = this.set(fs);
      this.station(L, S, pen(S), T, F, sec); for (const sd of [-1, 1]) this.stairs(L, S, sd, T, F, sec);
      this.add(sec, T, fs, own, S.s, 0); this.add(sec, F, fs, own, S.s, 260, false);
    }
  }
  // 地下鉄の入口の小屋: 石の腰壁・ガラスと金属の枠・薄い屋根・案内の柱。駅ごとに 2 つまとめて作る（ガラスと細かい物は近くだけ、遠くはガラスの代わりに暗い板）
  kiosks(L, S, ents, sec) {
    const f0 = frame(L, S.s, {}), T = this.set(f0), F = this.set(f0), A = this.set(f0), at = ents[0].sTop, FR = [0.13, 0.14, 0.15], ST = [0.9, 0.89, 0.86];
    for (const e of ents) {
      const { oc, sd, gy, hw } = e, a = e.sOpen, b = e.sTop, w = hw + 0.13, m = (a + b) / 2, p = new Pen(L, m, oc, () => gy);
      for (const g of [-1, 1]) {
        const X = (u, v) => (g > 0 ? [oc + u, oc + v] : [oc - v, oc - u]);
        p.box(T.tile, ...X(hw + 0.005, w), gy, gy + 0.42, a, b, [0.34, 0.35, 0.37], 'lrf'); p.box(T.paint, ...X(hw - 0.02, w + 0.02), gy + 0.42, gy + 0.47, a, b, ST, 'tlrf');
        for (const s of [a + 0.05, m, b - 0.05]) p.box(T.paint, ...X(hw + 0.02, w - 0.01), gy + 0.47, gy + 2.7, s - 0.045, s + 0.045, FR, 'lrfk');
        p.box(F.metal, ...X(hw + 0.04, w - 0.03), gy + 1.5, gy + 1.54, a, b, STEEL, 'tblr'); p.box(F.paint, ...X(hw + 0.055, hw + 0.075), gy + 1.24, gy + 1.36, a, b, L.col, 'lr'); // 手すりの高さの桟と、ガラスの帯
        p.face(F.glass, [[oc + g * (hw + 0.065), gy + 0.47, a], [oc + g * (hw + 0.065), gy + 0.47, b], [oc + g * (hw + 0.065), gy + 2.7, b], [oc + g * (hw + 0.065), gy + 2.7, a]], [g, 0, 0], WHITE, [0, 0, 1, 0, 1, 1, 0, 1]);
        p.box(A.paint, ...X(hw + 0.05, hw + 0.08), gy + 0.47, gy + 2.7, a, b, [0.16, 0.2, 0.23], 'lr');
      }
      // 奥の壁（裏に路線図と時刻表）
      p.box(T.tile, oc - w, oc + w, gy, gy + 2.7, a - 0.16, a, [0.93, 0.92, 0.89], 'lrfk'); p.box(T.tile, oc - w - 0.01, oc + w + 0.01, gy, gy + 0.42, a - 0.17, a - 0.1, [0.34, 0.35, 0.37], 'lrk');
      p.box(F.metal, oc - 1.02, oc + 1.02, gy + 0.98, gy + 1.94, a - 0.2, a - 0.16, STEEL, 'tblrk'); p.art(F.art, 'k', [oc - 0.31, gy + 1.46, a - 0.205], 1.3, 0.65, ART.map, 0.95); p.art(F.art, 'k', [oc + 0.67, gy + 1.46, a - 0.205], 0.62, 0.62, ART.time, 0.95);
      // 屋根: 薄い板・ふちの帯・天井の照明
      const r0 = a - 0.42, r1 = b + 0.6, R = w + 0.27; p.box(T.paint, oc - R, oc + R, gy + 2.7, gy + 2.9, r0, r1, [0.2, 0.21, 0.225], 'tlrfk'); p.box(T.paint, oc - R - 0.012, oc + R + 0.012, gy + 2.735, gy + 2.785, r0 - 0.012, r1 + 0.012, L.col, 'lrfk'); p.box(T.paint, oc - R, oc + R, gy + 2.7, gy + 2.71, r0, r1, [0.78, 0.78, 0.76], 'b');
      p.box(T.paint, oc - R + 0.25, oc + R - 0.25, gy + 2.9, gy + 2.98, r0 + 0.25, r1 - 0.25, [0.32, 0.33, 0.34], 'tlrfk');
      for (const o of [-0.7, 0.7]) p.box(F.glow, oc + o - 0.05, oc + o + 0.05, gy + 2.69, gy + 2.695, a + 0.3, b + 0.2, [1.9, 1.85, 1.75], 'b');
      // 案内の柱（路線の色の板と駅名）
      const q = b + 1.6, c = oc + sd * 0.7; p.box(T.paint, c - 0.06, c + 0.06, gy, gy + 3.2, q - 0.06, q + 0.06, FR, 'lrfk'); p.box(T.paint, c - 0.16, c + 0.16, gy, gy + 0.1, q - 0.16, q + 0.16, [0.3, 0.3, 0.31], 'tlrfk'); p.box(T.paint, c - 0.62, c + 0.62, gy + 3.2, gy + 3.92, q - 0.07, q + 0.07, FR);
      for (const d of [1, -1]) p.box(T.glow, c - 0.58, c + 0.58, gy + 3.58, gy + 3.88, q - 0.075, q + 0.075, L.col.map((u) => u * 0.62), d > 0 ? 'f' : 'k');
    }
    this.add(sec, T, f0, null, 0, 0); this.add(sec, F, f0, null, at, 130, false); this.add(sec, A, f0, null, at, -130, false);
  }
  // 橋げたと線路
  deck(L, p, B, sec, a, b, wide, plat) {
    const w = wide ? W : TW, seg = (b - a) / 2 + 0.05, m = (a + b) / 2, fm = frame(L, m, {}), ym = railY(L, m), R = this.rail, stat = (o, ho, h0, h1, x) => R.addStatic(sec, ostatic(fm, o, 0, ho, seg, ym + h0, ym + h1, x || {}));
    const P = wide ? [[W, -0.2], [W, -0.55], [3.1, -0.85], [2.5, -1.7], [-2.5, -1.7], [-3.1, -0.85], [-W, -0.55], [-W, -0.2]] : [[TW, -0.2], [TW, -0.5], [2.9, -0.8], [2.4, -1.7], [-2.4, -1.7], [-2.9, -0.8], [-TW, -0.5], [-TW, -0.2]];
    this.prof(p, B.conc, P, a, b, CON);
    p.box(B.conc, -w, w, -0.3, -0.215, a, b, [0.8, 0.79, 0.76], 't');
    if (wide) for (const g of [-1, 1]) for (const [q, n] of [[a + 0.12, 1], [a - 0.12, -1]]) p.face(B.conc, [[g * 7.1, -0.56, q], [g * 3.05, -0.84, q], [g * 2.55, -1.6, q], [g * 3.4, -1.45, q]], [0, 0, n], CON, [7, 0, 3, 0, 2.5, 1, 3.4, 1]); // 張り出しを支えるリブ
    this.track(p, B, a, b);
    p.box(B.conc, -0.55, 0.55, -0.3, -0.06, a, b, [0.84, 0.83, 0.8], 'tlr'); // まん中の点検通路（ケーブルのふた）
    stat(0, w, -1.7, -0.2, { building: true });
    for (const sd of [-1, 1]) {
      const X = (u, v) => (sd > 0 ? [u, v] : [-v, -u]), inn = sd > 0 ? 'l' : 'r';
      if (plat) { // ホーム
        p.box(B.floor, ...X(EDGE + 0.32, W), 0, FL, a, b, WHITE, 't'); p.box(B.conc, ...X(EDGE, EDGE + 0.14), FL - 0.24, FL, a, b, [1.05, 1.05, 1.02], inn + 'tb'); p.box(B.paint, ...X(EDGE + 0.14, EDGE + 0.32), FL - 0.1, FL + 0.003, a, b, [0.15, 0.15, 0.16], 't');
        p.box(B.conc, ...X(EDGE + 0.4, EDGE + 0.5), -0.25, FL - 0.2, a, b, [0.7, 0.69, 0.66], inn); p.box(B.tac, ...X(4.6, 4.9), 0, FL + 0.006, a, b, WHITE, 't'); p.box(B.conc, ...X(W - 0.1, W), -0.2, FL, a, b, CON, sd > 0 ? 'r' : 'l');
        stat(sd * (EDGE + W) / 2, (W - EDGE) / 2, -0.2, FL); continue;
      }
      // 防音壁と手すり
      p.box(B.conc, ...X(w - 0.2, w), -0.2, 0.78, a, b, CON, 'lr'); p.box(B.conc, ...X(w - 0.25, w + 0.05), 0.78, 0.88, a, b, [1, 0.99, 0.96], 'tblr'); p.box(B.metal, ...X(w - 0.13, w - 0.07), 1.06, 1.12, a, b, STEEL, 'tlr');
      for (let q = a + 1.25; q < b; q += 2.5) p.box(B.metal, ...X(w - 0.13, w - 0.07), 0.88, 1.06, q - 0.03, q + 0.03, STEEL, 'lrfk'); p.box(B.conc, ...X(w - 0.3, w + 0.02), -0.5, 0.8, a - 0.12, a + 0.12, CON, 'lrfk');
      p.box(B.conc, ...X(3.6, 4.1), -0.2, 0.02, a, b, [0.78, 0.77, 0.74], 'tlr'); // ケーブルの溝
      stat(sd * (w - 0.125), 0.125, -0.2, 1.1, { barrier: true });
    }
  }
  track(p, B, a, b) {
    for (const t of [-2.2, 2.2]) {
      p.face(B.track, [[t - 1.3, -0.2, a], [t + 1.3, -0.2, a], [t + 1.3, -0.2, b], [t - 1.3, -0.2, b]], [0, 1, 0], [1.25, 1.22, 1.15], [0, a, 2.6, a, 2.6, b, 0, b]);
      for (const g of [-0.75, 0.75]) { p.box(B.paint, t + g - 0.035, t + g + 0.035, -0.19, -0.02, a, b, [0.24, 0.15, 0.1], 'lr'); p.box(B.metal, t + g - 0.037, t + g + 0.037, -0.05, 0, a, b, [0.7, 0.71, 0.72], 'tlr'); }
    }
  }
  // 道をななめにまたぐ所: 道の両わきに柱を立てた門型の橋脚。道の上でなければ false
  gate(L, p, B, sec, q) {
    const f = frame(L, q, {}), y = railY(L, q), rq = roadQuery(f.x, f.z, 14); if (!rq || rq.perp - rq.hw > 2) return false;
    if (rq.a !== L.a || rq.i !== L.i) return rq.perp - rq.hw < 1.2; // ほかの道の上には立てない
    const c = lineOffset(L.a, L.i, q) - railShift(L, q); if (Math.abs(c) < 0.25) return false; // 中央分離帯の真上
    const m = c * (L.a === 1 ? f.rz : f.rx), R = ROADS[lineClass(L.i)].hw + 1.4, lo = Math.min(m - R, -3.4), hi = Math.max(m + R, 3.4);
    p.box(B.conc, lo - 0.6, hi + 0.6, -3.1, -1.7, q - 0.75, q + 0.75, CON, 'blrfk');
    for (const o of [m - R, m + R]) {
      const x = f.x + f.rx * o, z = f.z + f.rz * o, g = heightAt(x, z) - 0.4; if (g - y > -3.4) continue;
      p.box(B.conc, o - 0.55, o + 0.55, g - y, -3.1, q - 0.55, q + 0.55, CON, 'lrfk'); p.box(B.conc, o - 0.75, o + 0.75, g - y, g - y + 0.9, q - 0.75, q + 0.75, [0.82, 0.81, 0.78], 'lrfkt');
      this.rail.addStatic(sec, ostatic(f, o, 0, 0.55, 0.55, g, y - 1.7, { building: true }));
    }
    return true;
  }
  // 山のトンネル: 馬てい形の壁・線路・照明
  tube(L, B, sec, a, b, r) {
    const p = new Pen(L, 0), f = frame(L, (a + b) / 2, {}), y = railY(L, (a + b) / 2), hs = (b - a) / 2 + 0.05; p.tun = r;
    this.prof(p, B.conc, ARCH, a, b, [0.86, 0.84, 0.79]); this.track(p, B, a, b); p.box(B.conc, -4.9, 4.9, -0.3, -0.215, a, b, [0.7, 0.69, 0.66], 't');
    for (const g of [-1, 1]) {
      p.box(B.conc, g > 0 ? 4.05 : -4.9, g > 0 ? 4.9 : -4.05, -0.2, 0.35, a, b, [0.8, 0.79, 0.76], g > 0 ? 'tl' : 'tr'); // 点検通路
      p.box(B.metal, g > 0 ? 4.78 : -4.86, g > 0 ? 4.86 : -4.78, 1.55, 1.75, a, b, [0.2, 0.2, 0.21], g > 0 ? 'tbl' : 'tbr'); // ケーブル
      if (Math.round((a - r[0]) / 5) % 2 === 0) p.box(B.glow, g > 0 ? 4.2 : -4.34, g > 0 ? 4.34 : -4.2, 4.3, 4.42, (a + b) / 2 - 0.6, (a + b) / 2 + 0.6, [1, 0.9, 0.68], 'tblrfk');
      this.rail.addStatic(sec, ostatic(f, g * 5.1, 0, 0.25, hs, y - 1, y + 5, { building: true }));
    }
    if (Math.floor(a / 15) !== Math.floor(b / 15)) p.box(B.conc, -4.88, 4.88, 6.6, 6.72, a, a + 0.12, [0.5, 0.49, 0.47], 'bfk'); // 継ぎ目
    this.rail.addStatic(sec, ostatic(f, 0, 0, 5, hs, y - 1.7, y - 0.2, {}));
  }
  // 坑門: 石積みふうの帯のあるコンクリートの正面・笠石・翼壁
  portal(L, B, sec, r, e) {
    const s = r[e], g = e ? 1 : -1, F = s - g * BLOCK[0], K = s - g * BLOCK[1], p = new Pen(L, L.st[0].s - 9999), n = [0, 0, g], TOP = 9, HWB = 8.6, col = [0.96, 0.95, 0.9], a = Math.min(F, K), b = Math.max(F, K), f = frame(L, (a + b) / 2, {}), y = railY(L, (a + b) / 2);
    // 正面: アーチの外側を台形で埋める
    for (let i = 0; i + 1 < ARCH.length; i++) {
      const A = ARCH[i], C = ARCH[i + 1], out = ([o, h]) => (h < 2.6 ? [Math.sign(o) * HWB, h] : [Math.sign(o || 1) * Math.min(HWB, Math.abs(o) * 2.2), TOP]);
      let P0 = out(A), P1 = out(C); if (A[0] * C[0] <= 0) { if (Math.abs(A[0]) < 0.01) P0 = [0, TOP]; if (Math.abs(C[0]) < 0.01) P1 = [0, TOP]; }
      p.face(B.conc, [[...A, F], [...C, F], [...P1, F], [...P0, F]], n, col, [A[0], A[1], C[0], C[1], P1[0], P1[1], P0[0], P0[1]]);
      // アーチの縁どり
      const w = 0.55, l0 = Math.hypot(A[0], A[1] - 2) || 1, l1 = Math.hypot(C[0], C[1] - 2) || 1, E = ([o, h], l) => (h < 2 ? [o + Math.sign(o) * w, h] : [o + o / l * w, h + (h - 2) / l * w]), q = F + g * 0.12;
      p.face(B.conc, [[...A, q], [...C, q], [...E(C, l1), q], [...E(A, l0), q]], n, i % 2 ? [0.74, 0.72, 0.68] : [0.82, 0.8, 0.75], [0, i, 0, i + 1, w, i + 1, w, i]);
      p.face(B.conc, [[...E(A, l0), F], [...E(C, l1), F], [...E(C, l1), q], [...E(A, l0), q]], [(A[0] + C[0]) / 12, 0.5, 0], [0.7, 0.69, 0.65], [0, 0, 1, 0, 1, 0.1, 0, 0.1]);
    }
    p.box(B.conc, -HWB - 0.25, HWB + 0.25, TOP, TOP + 0.45, a - (g < 0 ? 0.3 : 0), b + (g > 0 ? 0.3 : 0), [0.8, 0.79, 0.75], 'tblrfk'); // 笠石
    p.box(B.conc, -HWB, HWB, -0.6, TOP, a, b, col, 'lr');
    for (const q of [-7.2, 7.2]) p.box(B.conc, q - 0.55, q + 0.55, -0.5, TOP, Math.min(F, F + g * 0.35), Math.max(F, F + g * 0.35), [0.84, 0.83, 0.79], e ? 'lrf' : 'lrk'); // 柱型
    // 口の内側と線路
    p.tun = [r[0] + BLOCK[0], r[1] - BLOCK[0]]; const i0 = Math.min(F, s), i1 = Math.max(F, s); this.prof(p, B.conc, ARCH, i0, i1, [0.86, 0.84, 0.79]);
    for (const q of [-1, 1]) this.rail.addStatic(sec, ostatic(f, q * 6.8, 0, 1.85, (b - a) / 2, y - 1, y + TOP, { building: true }));
    this.rail.addStatic(sec, ostatic(f, 0, 0, HWB, (b - a) / 2, y + 7, y + TOP + 0.45, { building: true }));
  }
  pier(L, p, B, sec, q, w) {
    if (boreAt(L, q, 4)) return;
    if (bendAt(L, q) && this.gate(L, p, B, sec, q)) return;
    const f = frame(L, q, {}), y = railY(L, q), g = Math.min(smoothHeightAt(f.x, f.z, true), heightAt(f.x, f.z)) - 0.3, h = g - y, k = w - 0.6; if (h > -4.2) return; // 地面がすぐ下（切り通し）
    p.box(B.conc, -0.55, 0.55, h, -2.5, q - 0.7, q + 0.7, CON, 'lrfk'); p.box(B.conc, -0.8, 0.8, h, h + 0.62, q - 0.95, q + 0.95, [0.82, 0.81, 0.78], 'lrfkt');
    for (let i = 0; i < 4; i++) p.box(B.paint, -0.558, 0.558, h + 0.75 + i * 0.22, h + 0.97 + i * 0.22, q - 0.708, q + 0.708, i % 2 ? [0.07, 0.07, 0.075] : [0.85, 0.62, 0.05], 'lrfk'); // 注意の帯
    // 上に広がる受けばり
    const P = [[k, -1.7], [k, -2.05], [0.75, -2.95], [0.55, -3.5], [-0.55, -3.5], [-0.75, -2.95], [-k, -2.05], [-k, -1.7]]; this.prof(p, B.conc, P, q - 0.8, q + 0.8, CON);
    for (const n of [-1, 1]) for (const g2 of [-1, 1]) p.face(B.conc, [[0, -1.7, q + n * 0.8], [g2 * k, -1.7, q + n * 0.8], [g2 * k, -2.05, q + n * 0.8], [g2 * 0.75, -2.95, q + n * 0.8]], [0, 0, n], CON, [0, 0, k, 0, k, 0.35, 0.75, 1.25]);
    for (const n of [-1, 1]) p.face(B.conc, [[0, -1.7, q + n * 0.8], [0.75, -2.95, q + n * 0.8], [0, -3.5, q + n * 0.8], [-0.75, -2.95, q + n * 0.8]], [0, 0, n], CON, [0, 0, 0.75, 1.25, 0, 1.8, -0.75, 1.25]);
    p.box(B.paint, 0.55, 0.67, h + 0.6, -2.9, q - 0.06, q + 0.06, [0.42, 0.43, 0.44], 'rfk'); // 雨どい
    this.rail.addStatic(sec, ostatic(f, 0, 0, 0.55, 0.7, g, y - 1.7, { building: true }));
  }
  station(L, S, p, T, F, sec) {
    const R = this.rail, s = S.s, h = (k) => hash01(S.k, L.id, 500 + k), solid = (o, ds, ho, hs, h0, h1, x = {}) => { const f = frame(L, s + ds, {}), y = railY(L, s + ds); R.addStatic(sec, ostatic(f, o, 0, ho, hs, y + h0, y + h1, x)); };
    const post = L.col.map((q) => 0.1 + q * 0.32);
    for (const sd of [-1, 1]) {
      const i = sd > 0 ? 0 : 1, inn = sd > 0 ? 'l' : 'r', out = sd > 0 ? 'r' : 'l', X = (u, v) => (sd > 0 ? [u, v] : [-v, -u]), on = (d) => sd * (W - d);
      // 屋根: 波板・縁・たるき・もや・雨どい
      for (let ds = -39; ds < 39; ds += 6) {
        const a = s + ds, b = a + 6, [[o0, h0], [o1, h1]] = ROOF, nl = Math.hypot(o1 - o0, h0 - h1), nx = sd * (h0 - h1) / nl, ny = (o1 - o0) / nl;
        p.face(T.rib, [[sd * o0, h0 + 0.09, a], [sd * o1, h1 + 0.09, a], [sd * o1, h1 + 0.09, b], [sd * o0, h0 + 0.09, b]], [nx, ny, 0], [0.62, 0.68, 0.68], [a, 0, a, nl, b, nl, b, 0]);
        p.face(T.rib, [[sd * o0, h0, a], [sd * o1, h1, a], [sd * o1, h1, b], [sd * o0, h0, b]], [-nx, -ny, 0], [1.05, 1.05, 1.02], [a, 0, a, nl, b, nl, b, 0]);
        for (const q of [a + 1, a + 3, a + 5]) for (const n of [-1, 1]) p.face(T.paint, [[sd * o0, h0 - 0.16, q + n * 0.04], [sd * o1, h1 - 0.16, q + n * 0.04], [sd * o1, h1, q + n * 0.04], [sd * o0, h0, q + n * 0.04]], [0, 0, n], PALE, [0, 0, 1, 0, 1, 1, 0, 1]);
        p.box(F.glow, ...X(LAMP_O - 0.07, LAMP_O + 0.07), LAMP_H, LAMP_H + 0.07, a + 0.4, a + 2.8, WHITE, 'blrfk'); p.box(F.glow, ...X(LAMP_O - 0.07, LAMP_O + 0.07), LAMP_H, LAMP_H + 0.07, a + 3.2, a + 5.6, WHITE, 'blrfk');
      }
      p.box(T.paint, ...X(LAMP_O - 0.1, LAMP_O + 0.1), LAMP_H + 0.07, roofH(LAMP_O) - 0.1, s - 38.8, s + 38.8, PALE, 'blrfk');
      p.box(T.paint, ...X(ROOF[0][0] - 0.06, ROOF[0][0]), ROOF[0][1] - 0.2, ROOF[0][1] + 0.14, s - 39, s + 39, L.col, 'tblrfk'); p.box(T.metal, ...X(ROOF[1][0], ROOF[1][0] + 0.14), ROOF[1][1] - 0.1, ROOF[1][1] + 0.1, s - 39, s + 39, [0.5, 0.52, 0.53], 'tblrfk');
      p.box(T.paint, ...X(6.44, 6.6), roofH(6.5) - 0.34, roofH(6.5) - 0.02, s - 39, s + 39, PALE, 'blrfk');
      for (const n of [-1, 1]) p.face(T.paint, [[sd * ROOF[0][0], ROOF[0][1] - 0.18, s + n * 39], [sd * ROOF[1][0], ROOF[1][1] - 0.18, s + n * 39], [sd * ROOF[1][0], ROOF[1][1] + 0.12, s + n * 39], [sd * ROOF[0][0], ROOF[0][1] + 0.12, s + n * 39]], [0, 0, n], [0.7, 0.72, 0.72], [0, 0, 1, 0, 1, 1, 0, 1]);
      for (let ds = -32.5; ds < 39; ds += 13) { const [[o0, h0], [o1, h1]] = ROOF, f = frame(L, s + ds, {}), y = railY(L, s + ds), k = (h0 - h1) / (o1 - o0); R.addStatic(sec, tiltStatic(f, sd * (o0 + o1) / 2, 0, (o1 - o0) / 2, 6.5, y + (h0 + h1) / 2 + 0.09, 0.12, sd * k, -(railY(L, s + ds + 6.5) - railY(L, s + ds - 6.5)) / 13)); }
      // 柱: 鉄骨と斜めの腕
      for (const ds of [-36, -26, -16, -6, 4, 14, 22.6, 28, 37]) {
        const q = s + ds, o = 6.52; p.box(T.paint, ...X(o - 0.1, o + 0.1), FL, roofH(o) - 0.3, q - 0.02, q + 0.02, post, 'lrfk'); for (const g of [-0.09, 0.09]) p.box(T.paint, ...X(o - 0.11, o + 0.11), FL, roofH(o) - 0.3, q + g - 0.02, q + g + 0.02, post, 'lrfk'); p.box(T.paint, ...X(o - 0.18, o + 0.18), FL, FL + 0.06, q - 0.18, q + 0.18, DARK, 'tlrfk');
        for (const n of [-1, 1]) p.face(T.paint, [[sd * (o - 0.1), FL + 2.6, q + n * 0.03], [sd * (o - 0.1), FL + 2.85, q + n * 0.03], [sd * 4.1, roofH(4.1) - 0.14, q + n * 0.03], [sd * 4.35, roofH(4.35) - 0.3, q + n * 0.03]], [0, 0, n], post, [0, 0, 1, 0, 1, 1, 0, 1]);
        solid(sd * o, ds, 0.12, 0.12, FL, FL + 3.4); p.art(F.own, inn, [sd * (o - 0.118), FL + 2.0, q], 0.2, 0.05, CELL.col, 0.95);
      }
      // 外側: 腰の高さの板・支柱・風よけのガラス
      const fence = (a, b, glass) => {
        const A = s + a, Z = s + b; p.box(T.paint, ...X(W - 0.07, W), FL, FL + 1.08, A, Z, CREAM, 'lrfk'); p.box(T.paint, ...X(W - 0.075, W + 0.005), FL + 0.78, FL + 0.92, A, Z, L.col, 'lr'); p.box(T.paint, ...X(W - 0.085, W), FL, FL + 0.12, A, Z, [0.2, 0.2, 0.21], inn + 't'); p.box(T.metal, ...X(W - 0.1, W + 0.03), FL + 1.08, FL + 1.14, A, Z, STEEL, 'tblr');
        for (const q of [A, Z]) p.box(T.metal, ...X(W - 0.09, W + 0.02), FL, glass ? roofH(W) - 0.1 : FL + 1.14, q - 0.035, q + 0.035, STEEL, 'lrfk');
        if (glass) { p.box(T.glass, ...X(W - 0.05, W - 0.03), FL + 1.14, FL + 2.35, A, Z, WHITE, inn); p.box(T.metal, ...X(W - 0.08, W), FL + 2.35, FL + 2.41, A, Z, STEEL, 'tblr'); }
        solid(sd * (W - 0.04), (a + b) / 2, 0.06, (b - a) / 2, FL, FL + (glass ? 2.4 : 1.2), { barrier: true });
      };
      for (let ds = -40; ds < 40; ds += 2.5) { const g = Math.abs(ds + 1.25) < 32.5; if (ds === 22.5) fence(22.5, G0, true); else if (ds === 25) fence(G1, 27.5, true); else fence(ds, ds + 2.5, g); }
      // 駅名標・広告・路線図
      const board = (ds, w, hh, y, col) => { p.box(F.metal, ...X(W - 0.2, W - 0.1), y - hh / 2 - 0.05, y + hh / 2 + 0.05, s + ds - w / 2 - 0.05, s + ds + w / 2 + 0.05, col, 'tblrfk'); }, used = new Set(); let c0 = 0;
      for (const ds of [-28.75, -3.75, 31.25]) { board(ds, 3.2, 0.8, FL + 1.78, [0.6, 0.62, 0.64]); p.art(F.own, inn, [on(0.205), FL + 1.78, s + ds], 3.2, 0.8, CELL.name(i), 0.95); }
      for (const ds of [-21.25, -13.75, 3.75]) { let k; do k = Math.floor(h(i * 40 + c0++) * 24); while (used.has(k)); used.add(k); const c = k < 12 ? [(k % 2) * 1024, (k >> 1) * 341] : [(k % 4) * 1024, 2048 + ((k - 12) >> 2) * 341]; board(ds, 3.3, 1.1, FL + 1.72, [0.2, 0.21, 0.22]); p.art(F.ads, inn, [on(0.205), FL + 1.72, s + ds], 3.3, 1.1, [c[0] + 3, c[1] + 3, 1018, 335], 1, 4096, 4096); }
      board(11.25, 1.96, 0.98, FL + 1.7, [0.55, 0.57, 0.59]); p.art(F.art, inn, [on(0.205), FL + 1.7, s + 11.25 + sd * 0.5], 0.94, 0.94, ART.time, 0.9); p.art(F.art, inn, [on(0.205), FL + 1.94, s + 11.25 - sd * 0.5], 0.92, 0.46, ART.map, 0.9); p.art(F.art, inn, [on(0.205), FL + 1.46, s + 11.25 - sd * 0.5], 0.92, 0.46, ART.map, 0.9);
      p.box(T.metal, ...X(W, W + 0.1), FL - 0.02, FL + 1.16, s - 2.4, s + 2.4, [0.5, 0.52, 0.54], 'tblrfk'); p.art(T.own, out, [sd * (W + 0.105), FL + 0.57, s], 4.6, 1.12, CELL.gate, 1); // 道から見える駅の看板
      // 自動販売機・ごみ箱・ベンチ・乗車位置
      [['vendA', 17], ['vendB', 18.15]].forEach(([k, ds]) => { p.box(F.metal, ...X(W - 0.82, W - 0.1), FL, FL + 1.85, s + ds - 0.52, s + ds + 0.52, k === 'vendA' ? [0.55, 0.06, 0.08] : [0.06, 0.17, 0.42], 'tfk' + out); p.art(F.art, inn, [on(0.822), FL + 0.925, s + ds], 1.04, 1.85, ART[k], 0.95); solid(on(0.46), ds, 0.36, 0.52, FL, FL + 1.85); });
      p.box(F.metal, ...X(W - 0.52, W - 0.1), FL, FL + 0.9, s + 18.9, s + 19.9, [0.5, 0.52, 0.54], 'tfk'); p.art(F.art, inn, [on(0.522), FL + 0.45, s + 19.4], 1, 0.9, ART.bin, 0.75); solid(on(0.31), 19.4, 0.21, 0.5, FL, FL + 0.9);
      for (const ds of [-31, -11, 8]) {
        p.box(F.metal, ...X(W - 0.55, W - 0.47), FL + 0.33, FL + 0.39, s + ds - 1.3, s + ds + 1.3, STEEL); for (const d of [-1, 0, 1]) p.box(F.metal, ...X(W - 0.54, W - 0.48), FL, FL + 0.33, s + ds + d - 0.03, s + ds + d + 0.03, STEEL, 'lrfk');
        for (let q = 0; q < 5; q++) { const c = s + ds - 1.06 + q * 0.53; p.box(F.paint, ...X(W - 0.73, W - 0.27), FL + 0.39, FL + 0.44, c - 0.235, c + 0.235, L.seat, 'tblrfk'); p.box(F.paint, ...X(W - 0.29, W - 0.22), FL + 0.42, FL + 0.84, c - 0.225, c + 0.225, L.seat, 'tlrfk'); }
        solid(on(0.46), ds, 0.28, 1.32, FL, FL + 0.44);
      }
      for (const c of [-20.8, 0, 20.8]) for (const d of [-6.5, 0, 6.5]) p.art(F.art, 't', [sd * 5.3, FL + 0.006, s + c + d], 1.3, 0.62, ART.queue, 0.6);
      // つり下げの案内
      const hy = FL + 2.72, hang = (ds, w, hh, o = 5.6) => { p.box(F.paint, sd * o - w / 2 - 0.03, sd * o + w / 2 + 0.03, hy - hh / 2 - 0.03, hy + hh / 2 + 0.03, s + ds - 0.07, s + ds + 0.07, [0.07, 0.075, 0.08], 'tblrfk'); for (const q of [-1, 1]) { const x = o + q * w * 0.36; p.box(F.metal, ...X(x - 0.015, x + 0.015), hy + hh / 2, roofH(x) - 0.02, s + ds - 0.015, s + ds + 0.015, STEEL, 'lrfk'); } };
      for (const ds of [-20, 30]) { hang(ds, 2.5, 0.31); for (const [d, g] of [['f', 1], ['k', -1]]) p.art(F.own, d, [sd * 5.6, hy, s + ds + g * 0.072], 2.5, 0.31, CELL.plat(i), 1); }
      for (const [ds, d] of [[11, 'k'], [27, 'f'], [-14, 'k']]) { hang(ds, 1.5, 0.375, 6.2); p.art(F.own, d, [sd * 6.2, hy, s + ds + (d === 'f' ? 0.072 : -0.072)], 1.5, 0.375, CELL.exit(i), 1); }
      this.subs.board(L, S, sd, sec, [-9, 6], 5.55, hy, (ds) => hang(ds, 2.7, 0.45, 5.55), 0.945);
      // ホームの端: 柵と、線路へ下りる段
      for (const e of [-1, 1]) {
        const q = s + e * 39.4; for (const o of [4.0, 4.75, 5.5, 6.3, 7.1]) p.box(T.metal, sd * o - 0.025, sd * o + 0.025, FL, FL + 1.15, q - 0.025, q + 0.025, STEEL, 'lrfk'); for (const y of [0.35, 0.72, 1.1]) p.box(T.metal, ...X(5.45, 7.2), FL + y, FL + y + 0.045, q - 0.02, q + 0.02, STEEL, 'tblrfk'); p.box(T.metal, ...X(4.0, 4.78), FL + 1.1, FL + 1.145, q - 0.02, q + 0.02, STEEL, 'tblrfk');
        for (const d of [1, -1]) p.art(F.art, d > 0 ? 'f' : 'k', [sd * 6.3, FL + 0.78, q + d * 0.03], 0.9, 0.45, ART.no, 0.85); solid(sd * 6.33, e * 39.4, 0.88, 0.05, FL, FL + 1.15);
        p.box(T.conc, ...X(EDGE, W), -0.25, FL, s + e * HALF - 0.05, s + e * HALF + 0.05, CON, e > 0 ? 'f' : 'k');
        for (let k = 0; k < 3; k++) { const u = HALF + k * 0.32, y = FL - (k + 1) * 0.325; p.box(T.conc, ...X(4.0, 5.4), -0.21, y, s + Math.min(e * u, e * (u + 0.32)), s + Math.max(e * u, e * (u + 0.32)), [1, 0.99, 0.96], 'tlrfk'); solid(sd * 4.7, e * (u + 0.16), 0.7, 0.17, -0.21, y); }
        p.box(T.conc, ...X(TW, W), -0.2, 0.88, s + e * DECK - 0.1, s + e * DECK + 0.1, CON, 'tlrfk'); solid(sd * (TW + W) / 2, e * DECK, (W - TW) / 2, 0.12, -0.2, 1.1, { barrier: true }); // 幅が変わる所の壁
      }
      for (let ds = -35; ds <= 35; ds += 10) { p.box(F.paint, sd * 4.2 - 0.12, sd * 4.2 + 0.12, -0.82, -0.72, s + ds - 0.5, s + ds + 0.5, [0.4, 0.4, 0.4], 'lrfk'); p.box(F.glow, sd * 4.2 - 0.1, sd * 4.2 + 0.1, -0.83, -0.8, s + ds - 0.46, s + ds + 0.46, WHITE, 'b'); }
    }
  }
  // 歩道からの階段（solid の段・壁・踊り場の当たり判定もここ）
  stairs(L, S, sd, T, F, sec) {
    const R = this.rail, oc = sd * (ROADS[lineClass(L.i)].hw + 1.4), sw = 0.9, s2 = S.s + 24, s3 = S.s + 26.4, yT = railY(L, s2) + FL, gr = (q) => { const f = frame(L, q, {}); return smoothHeightAt(f.x + f.rx * oc, f.z + f.rz * oc) + CURB; };
    let yB = gr(S.s + 11); for (let k = 0; k < 8; k++) yB = gr(s2 - Math.ceil((yT - yB) / 0.24) * 0.3 - 0.2); // 坂では上り口の所の歩道の高さに合わせる
    const fb = frame(L, s2 - Math.ceil((yT - yB) / 0.24) * 0.3 - 1, {}), low = (a, b) => Math.min(yB, gr(a), gr((a + b) / 2), gr(b)) - 0.3; // low: 壁や柱の下の端（地面の中まで）
    const n = Math.ceil((yT - yB) / 0.24), rise = (yT - yB) / n, run = 0.3, s1 = s2 - n * run, line = (s) => (s <= s1 ? yB : s >= s2 ? yT : yB + (s - s1) / run * rise), p = new Pen(L, s1, oc, line), X = (u, v) => (sd > 0 ? [u, v] : [-v, -u]), i = sd > 0 ? 0 : 1, CANOPY = 2.95;
    const st = (s, o, ho, hs, y0, y1, x = {}) => R.addStatic(sec, ostatic(frame(L, s, {}), o, 0, ho, hs, y0, y1, x));
    for (let q = 0; q < n; q++) { const a = s1 + q * run, b = a + run, y = yB + (q + 1) * rise; p.box(T.floor, oc - sw, oc + sw, y - rise, y, a, b, [0.95, 0.94, 0.92], 't'); p.box(T.floor, oc - sw, oc + sw, y - rise, y, a, b, [0.72, 0.71, 0.7], 'k'); p.box(F.paint, oc - sw, oc + sw, y, y + 0.004, a + 0.01, a + 0.055, [0.78, 0.6, 0.12], 't'); st(a + run / 2, oc, sw, run / 2 + 0.01, low(a, b), y); }
    p.box(F.tac, oc - sw, oc + sw, yB, yB + 0.012, s1 - 0.36, s1 - 0.06, WHITE, 't'); p.box(F.tac, oc - sw, oc + sw, yT, yT + 0.008, s2 + 0.06, s2 + 0.36, WHITE, 't');
    // 横の壁・手すり・屋根（かたむきに沿わせる）
    const cut = [s1]; for (let q = s1 + 2.4; q < s2 - 0.5; q += 2.4) cut.push(q); cut.push(s2, s3);
    const post = L.col.map((q) => 0.1 + q * 0.32);
    for (let k = 0; k + 1 < cut.length; k++) {
      const a = cut[k], b = cut[k + 1], g0 = low(a, a), g1 = low(b, b), la = line(a), lb = line(b), flat = a >= s2 - 0.01, sl = (lb - la) / (b - a), nl = Math.hypot(1, sl);
      const quad = (mb, x, nx, y0, y1, col) => p.face(mb, [[x, la + y0, a], [x, lb + y0, b], [x, lb + y1, b], [x, la + y1, a]], [nx, 0, 0], col, [a, la + y0 - yB, b, lb + y0 - yB, b, lb + y1 - yB, a, la + y1 - yB]);
      for (const g of [-1, 1]) {
        if (flat && g === -sd) continue; // 踊り場のホーム側はあける
        const i0 = oc + g * sw, o1 = oc + g * (sw + 0.12);
        if (!flat) p.face(T.tile, [[o1, g0, a], [o1, g1, b], [o1, lb - 0.12, b], [o1, la - 0.12, a]], [g, 0, 0], [0.9, 0.89, 0.85], [a, g0 - yB, b, g1 - yB, b, lb - yB - 0.12, a, la - yB - 0.12]);
        quad(T.paint, o1 + g * 0.01, g, -0.4, 0.12, [0.3, 0.32, 0.34]); quad(T.paint, o1, g, 0.12, 1.02, CREAM); quad(T.paint, o1 + g * 0.005, g, 0.74, 0.88, L.col); quad(T.paint, i0, -g, 0, 1.02, CREAM); quad(T.paint, i0 - g * 0.005, -g, 0, 0.16, [0.2, 0.2, 0.21]);
        p.face(T.metal, [[i0, la + 1.02, a], [i0, lb + 1.02, b], [o1, lb + 1.02, b], [o1, la + 1.02, a]], [0, 1, 0], STEEL, [0, 0, 1, 0, 1, 1, 0, 1]);
        for (const y of [0.62, 0.86]) { quad(F.metal, i0 - g * 0.09, -g, y, y + 0.045, STEEL); p.face(F.metal, [[i0 - g * 0.09, la + y + 0.045, a], [i0 - g * 0.09, lb + y + 0.045, b], [i0 - g * 0.045, lb + y + 0.045, b], [i0 - g * 0.045, la + y + 0.045, a]], [0, 1, 0], STEEL, [0, 0, 1, 0, 1, 1, 0, 1]); }
        quad(T.glass, oc + g * (sw + 0.06), -g, 1.02, CANOPY - 0.35, WHITE);
        p.box(T.paint, oc + g * (sw + 0.06) - 0.045, oc + g * (sw + 0.06) + 0.045, la + 1.0, la + CANOPY, a, a + 0.09, post, 'lrfk');
        if (!flat) st((a + b) / 2, oc + g * (sw + 0.06), 0.08, (b - a) / 2 + 0.01, la - 0.5, lb + 2.5, { barrier: true });
      }
      const w0 = flat ? sd * (W + 0.05) : oc - sd * 1.2, w1 = oc + sd * 1.2, u = Math.min(w0, w1), v = Math.max(w0, w1), roof = (mb, y, up, col) => p.face(mb, [[u, la + y, a], [v, la + y, a], [v, lb + y, b], [u, lb + y, b]], [0, up / nl, -up * sl / nl], col, [u, a, v, a, v, b, u, b]);
      roof(T.rib, CANOPY + 0.09, 1, [0.62, 0.68, 0.68]); roof(T.rib, CANOPY, -1, [1.05, 1.05, 1.02]); for (const [x, g] of [[u, -1], [v, 1]]) if (!(flat && g === -sd)) quad(T.paint, x, g, CANOPY - 0.08, CANOPY + 0.12, L.col);
      R.addStatic(sec, tiltStatic(frame(L, (a + b) / 2, {}), (u + v) / 2, 0, (v - u) / 2, (b - a) / 2, (la + lb) / 2 + CANOPY + 0.09, 0.12, 0, -sl));
      const m = (a + b) / 2, y = (s) => line(s) + CANOPY - 0.05; p.face(F.glow, [[oc - 0.07, y(m - 0.6), m - 0.6], [oc + 0.07, y(m - 0.6), m - 0.6], [oc + 0.07, y(m + 0.6), m + 0.6], [oc - 0.07, y(m + 0.6), m + 0.6]], [0, -1, 0], WHITE, [0, 0, 1, 0, 1, 1, 0, 1]);
    }
    st(s1 - 0.14, oc, sw + 0.1, 0.1, yB - 0.4, yB + 2, { pedOnly: true }); blockWalk(L.id + ':' + S.k + ':' + sd, L, oc, s1 - 0.3, s3, sw + 0.14); // 歩いている人は上がらずに横を通る
    // 上り口の看板と門
    p.box(T.paint, oc - 1.2, oc + 1.2, yB + 2.3, yB + 3.07, s1 - 0.12, s1, [0.06, 0.12, 0.24], 'tlrkb'); p.art(T.own, 'k', [oc, yB + 2.69, s1 - 0.125], 2.4, 0.6, CELL.gate, 1);
    for (const g of [-1, 1]) p.box(T.paint, oc + g * (sw + 0.06) - 0.06, oc + g * (sw + 0.06) + 0.06, yB - 0.2, yB + 2.4, s1 - 0.12, s1, post, 'lrfk');
    // 踊り場
    const ia = W - 0.02, ob = Math.abs(oc) + sw, mid = sd * (ia + ob) / 2, hw = (ob - ia) / 2, inr = Math.abs(oc) - sw;
    p.box(T.floor, ...X(ia, ob), yT - 0.4, yT, s2, s3, WHITE, 't'); p.box(T.conc, ...X(ia, ob + 0.12), yT - 0.5, yT - 0.02, s2, s3 + 0.1, CON, 'blrfk'); p.box(T.tile, oc - sw - 0.12, oc + sw + 0.12, low(s2, s2), yT - 0.4, s2 - 0.02, s2 + 0.02, [0.9, 0.89, 0.85], 'f');
    p.box(T.conc, oc - 0.28, oc + 0.28, low(s2 + 1.2, s2 + 1.76) - 0.1, yT - 0.5, s2 + 1.2, s2 + 1.76, CON, 'lrfk'); st(s2 + 1.48, oc, 0.28, 0.28, low(s2 + 1.2, s2 + 1.76) - 0.1, yT - 0.4, { building: true });
    for (const [a, u, v] of [[s3, ia, ob + 0.12], [s2 - 0.1, ia, inr]]) if (v - u > 0.05) { p.box(T.paint, ...X(u, v), yT, yT + 1.02, a, a + 0.1, CREAM, 'tlrfk'); p.box(T.paint, ...X(u, v), yT + 0.74, yT + 0.88, a - 0.005, a + 0.105, L.col, 'fk'); p.box(T.glass, ...X(u, v), yT + 1.02, yT + CANOPY - 0.35, a + 0.04, a + 0.06, WHITE, 'k'); st(a + 0.05, sd * (u + v) / 2, (v - u) / 2, 0.1, yT - 0.3, yT + 2.4, { barrier: true }); }
    for (const n2 of [-1, 1]) p.box(T.paint, ...X(W + 0.05, Math.abs(oc) + 1.2), yT + CANOPY - 0.08, yT + CANOPY + 0.12, n2 > 0 ? s3 : s2 - 0.05, n2 > 0 ? s3 + 0.06 : s2, L.col, n2 > 0 ? 'f' : 'k');
    st((s2 + s3) / 2, mid, hw, 1.2, yT - 0.4, yT); st((s2 + s3) / 2, sd * (ob + 0.06), 0.1, 1.2, yT - 0.3, yT + 2.4, { barrier: true });
    for (const ds of [G0 + 0.12, G1 - 0.12]) { const q = S.s + ds; p.box(F.metal, ...X(W + 0.05, W + 0.75), yT, yT + 1.0, q - 0.09, q + 0.09, [0.72, 0.74, 0.76]); p.box(F.glow, ...X(W + 0.12, W + 0.34), yT + 1.0, yT + 1.012, q - 0.07, q + 0.07, [0.1, 0.45, 1.3], 't'); st(q, sd * (W + 0.4), 0.35, 0.09, yT, yT + 1.0); }
    p.art(F.own, sd > 0 ? 'l' : 'r', [sd * (W + 0.02), yT + 2.62, S.s + 25.2], 1.6, 0.4, CELL.exit(i), 1);
    S.stairs = S.stairs || []; if (S.stairs.length < 2) S.stairs.push({ sd, x: fb.x + fb.rx * oc, z: fb.z + fb.rz * oc });
  }
  update(night) { this.uNight.value = night; if (this.mats) this.mats.glow.color.setScalar(0.85 + night * 1.1); }
}
