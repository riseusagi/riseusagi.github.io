// 鉄道: 高架 3 本（セントラル線・ノース線・サウス線）と地下鉄 3 本（メトロ1〜3号線）。島の端（海岸の手前）まで走り、町ごとに駅がある。駅（ホーム・階段・地下の駅）と、中を歩ける電車
// 線路は幹線道路（a,i）の真上・真下を通る。s は道路に沿った座標
import { CAR_L, CAR_HW, FLOOR, DOORS, DOOR_HW, carGeo, farGeo, doorGeo, carMaterials } from './traincar.js';
import * as THREE from 'three';
import { G, lineCenter, lineSlope, roadHeight, urban, coastDist, cellInfo, ROADS, lineClass, CURB, smoothHeightAt, heightAt, floorHooks, groundHoles, walkBlocks, placeName, streetName } from './world.js';
import { makeStatic, shaped } from './chunks.js';
import { hash01, clamp, smooth } from './noise.js';
import { makePerson, randomLook, stepAnim } from './human.js';
import { SubStations } from './substation.js';
import { ElevStations } from './elevated.js';
import { planBends, planBores, railShift, boreAt, inBore } from './bores.js';
import { signTexture } from './signs.js';

const TAU = Math.PI * 2;
const CAR_GAP = 0.8, NCAR = 3, FAR = 150; // FAR: これより遠い電車は簡単な形で描く
const BOGIE = 7; // 車両のまん中から台車まで
const TRAIN_L = NCAR * CAR_L + (NCAR - 1) * CAR_GAP;
const TRACK = 2.2, PLAT0 = 3.75;
const SDT = 0.5; // 時刻表の刻み（秒）
const SEC = 400; // 見た目と当たり判定を作る区間の長さ
const CENTRAL = 'セントラル';

export const LINES = [
  { id: 0, name: 'セントラル線', a: 1, i: 0, elev: true, hub: true, col: [0.12, 0.62, 0.32], seat: [0.18, 0.45, 0.3], hex: '#2fb565' },
  { id: 1, name: 'メトロ1号線', a: 0, i: 0, elev: false, hub: true, col: [0.95, 0.5, 0.1], seat: [0.75, 0.25, 0.18], hex: '#ff8a1e' },
  { id: 2, name: 'ノース線', a: 1, i: -108, elev: true, col: [0.15, 0.45, 0.9], seat: [0.2, 0.3, 0.6], hex: '#2f7bff' },
  { id: 3, name: 'サウス線', a: 1, i: 120, elev: true, col: [0.85, 0.2, 0.3], seat: [0.55, 0.18, 0.22], hex: '#e8344f' },
  { id: 4, name: 'メトロ2号線', a: 0, i: -72, elev: false, col: [0.6, 0.3, 0.85], seat: [0.4, 0.22, 0.55], hex: '#a356f0' },
  { id: 5, name: 'メトロ3号線', a: 0, i: 108, elev: false, col: [0.1, 0.7, 0.8], seat: [0.12, 0.42, 0.5], hex: '#19b8cf' },
];
const SUBWAYS = () => LINES.filter((L) => !L.elev && L.ok);

// ---------------------------------------------------------------- 線の形
const _f = { x: 0, z: 0, tx: 0, tz: 1, rx: 1, rz: 0 };
export function frame(L, s, o = _f) {
  lineCenter(L.a, L.i, s, o);
  let sl;
  if (L.bend && L.bend.length) { const c = L.i * G + railShift(L, s); if (L.a === 0) o.x = c; else o.z = c; sl = (railShift(L, s + 0.75) - railShift(L, s - 0.75)) / 1.5; } // 山では道からはなれる
  else sl = lineSlope(L.a, L.i, s);
  const inv = 1 / Math.sqrt(1 + sl * sl);
  if (L.a === 0) { o.tx = sl * inv; o.tz = inv; } else { o.tx = inv; o.tz = sl * inv; }
  o.rx = -o.tz; o.rz = o.tx; // +s へ進むときの右
  return o;
}
function roadY(L, s) { const f = frame(L, s, {}); return roadHeight(f.x, f.z) + 0.03; }
// レールの上面の高さ（道路の高さをならして、高架なら上・地下なら下）
export function railY(L, s) {
  const k = Math.floor(s / 10), t = s / 10 - k;
  return railYk(L, k) * (1 - t) + railYk(L, k + 1) * t;
}
// 道に沿ったもとの高さ（前後 90m でならす）
function baseY(L, ss) {
  let sum = 0, w = 0;
  for (const d of [-90, -60, -30, 0, 30, 60, 90]) { const ww = 1 - Math.abs(d) / 120; sum += roadY(L, ss + d) * ww; w += ww; }
  const v = sum / w + (L.elev ? 9.5 : -13);
  return L.elev ? Math.max(v, roadY(L, ss) + 8.2) : v;
}
// 線路の高さ。坂は grade まで（高架は谷で高い橋に、地下は山で深くなる）、駅のあいだは水平
const FLAT = 50, REACH = 70, grade = (L) => (L.elev ? 0.085 : 0.12);
function needY(L, k) { // その場所だけで見た高さ（高架は道の上 8.2m、地下は道の下 8.5m を守る）
  let v = L.yn.get(k);
  if (v === undefined) { v = baseY(L, k * 10); if (!L.elev) v = Math.min(v, roadY(L, k * 10) - 8.5); L.yn.set(k, v); }
  return v;
}
function easeY(L, k) { // まわりの高い所（地下は低い所）から坂でつないだ高さ
  const g = L.elev ? 1 : -1, gr = grade(L); let v = needY(L, k) * g;
  for (let j = 1; j <= REACH; j++) v = Math.max(v, needY(L, k - j) * g - j * 10 * gr, needY(L, k + j) * g - j * 10 * gr);
  return v * g;
}
function stationY(L, S) {
  if (S.y === undefined) { const g = L.elev ? 1 : -1; let v = -1e9; for (let d = -FLAT; d <= FLAT; d += 10) v = Math.max(v, easeY(L, Math.round((S.s + d) / 10)) * g); S.y = v * g; }
  return S.y;
}
function railYk(L, k) {
  let v = L.yc.get(k);
  if (v === undefined) {
    const g = L.elev ? 1 : -1, gr = grade(L); v = easeY(L, k) * g;
    for (const S of L.st || []) { const d = Math.abs(k * 10 - S.s) - FLAT; if (d < 500) v = Math.max(v, stationY(L, S) * g - Math.max(0, d) * gr); }
    v *= g; L.yc.set(k, v);
  }
  return v;
}
// 線の両側の街区
export function sideCells(L, k) { return L.a === 1 ? [cellInfo(k, L.i - 1), cellInfo(k, L.i)] : [cellInfo(L.i - 1, k), cellInfo(L.i, k)]; }

const USED_NAMES = new Set();
function setupLine(L) {
  L.yc = new Map(); L.yn = new Map();
  // 海岸の手前まで進んで、そこまでで最後に町だったところが終点（町と町のあいだは駅なしで走る）
  const scan = (sg) => {
    let last = 0;
    for (let s = 0; Math.abs(s) < 24000; s += sg * 100) {
      const f = frame(L, s, {});
      if (coastDist(f.x, f.z) < 650) break;
      if (urban(f.x, f.z) > 0.27) last = s;
    }
    return last;
  };
  const sA = scan(-1), sB = scan(1);
  // 駅: 中央（2 つの線の乗りかえ駅）から外へ約 900m ごと。両側に歩道のある街区があるところ
  const k0 = Math.ceil(sA / G) + 1, k1 = Math.floor(sB / G) - 2;
  const valid = (k) => { if (k < k0 || k > k1) return false; const [c0, c1] = sideCells(L, k); return c0.block && c1.block && !c0.park && !c1.park && c0.type >= 1 && c1.type >= 1; };
  // 道の高低差。駅は水平なので、急な坂の街区はさける
  const rough = (k) => { let a = 1e9, b = -1e9; for (let d = -FLAT; d <= FLAT; d += 10) { const y = roadY(L, k * G + G / 2 + d); a = Math.min(a, y); b = Math.max(b, y); } return b - a; };
  let kc = null;
  for (let d = 0; d < 260 && kc === null; d++) for (const k of d ? [d, -d] : [0]) if (valid(k)) { kc = k; break; }
  const ks = [];
  if (kc !== null) {
    ks.push(kc);
    for (const sg of [1, -1]) {
      let k = kc;
      for (;;) {
        const step = 8 + Math.floor(hash01(k, L.id, 71) * 3);
        let nk = null;
        let best = 9; for (let d = 0; d < 6; d++) { const c = k + sg * (step + d); if (!valid(c)) continue; const r = rough(c); if (r < best) { best = r; nk = c; } if (r < 4) break; }
        if (nk === null) { if ((sg > 0 ? k + sg * step : k + sg * step) > k1 || k + sg * step < k0) break; k += sg * step; continue; }
        ks.push(nk); k = nk;
      }
    }
  }
  ks.sort((a, b) => a - b);
  const st = ks.map((k) => ({ s: k * G + G / 2, k }));
  const used = USED_NAMES;
  st.forEach((S, j) => {
    S.j = j;
    if (S.k === kc && L.hub) { S.name = CENTRAL; return; }
    // その地区の名前。もう使われていたら交差する通りの名前
    const f = frame(L, S.s, {});
    const pn = placeName(f.x, f.z).name.split('・')[0];
    const cands = [pn];
    for (const kk of [S.k + 1, S.k, S.k + 2, S.k - 1]) cands.push(streetName(1 - L.a, kk));
    let nm = cands.find((c) => !used.has(c));
    if (!nm) nm = pn + '・' + ['ノース', 'サウス', 'イースト', 'ウエスト'][S.j % 4];
    used.add(nm); S.name = nm;
  });
  L.st = st;
  L.s0 = st.length ? st[0].s - 140 : 0; L.s1 = st.length ? st[st.length - 1].s + 140 : 0;
  L.ok = st.length >= 2;
  if (L.elev && L.ok) { L.roadY = (s) => roadY(L, s); planBends(L); L.yc.clear(); L.yn.clear(); planBores(L, railY, frame); }
}

// 厚さ t のかたむいた板。yt: 上の面のまん中の高さ、kx・kz: 横・線路の向きに 1m 進むと下がる量
export function tiltStatic(f, o, ds, ho, hs, yt, t, kx, kz) {
  const e = Math.abs(kx) * ho + Math.abs(kz) * hs, s = ostatic(f, o, ds, ho, hs, yt - t - e, yt + e, { building: true });
  s.c.y = yt - t / 2; s.h[1] = t / 2 + e; s.tilt = { kx: -kx, kz, t }; return shaped(s);
}
export function ostatic(f, o, ds, ho, hs, y0, y1, extra) {
  const cx = f.x + f.rx * o + f.tx * ds, cz = f.z + f.rz * o + f.tz * ds;
  return makeStatic(cx, (y0 + y1) / 2, cz, ho, (y1 - y0) / 2, hs, Math.atan2(f.tx, f.tz), extra);
}

export function blockWalk(key, L, o, a, b, ho) { const f = frame(L, (a + b) / 2, {}); walkBlocks.set(key, { x: f.x + f.rx * o, z: f.z + f.rz * o, tx: f.tx, tz: f.tz, hs: (b - a) / 2, ho }); }
// 地下鉄の入口（歩道から階段でホームの横の通路へ）。片側に 1 つずつ
const STEP_RUN = 0.3;
export function entrances(L, S) {
  if (S.ent) return S.ent;
  const hw = ROADS[lineClass(L.i)].hw;
  S.ent = [-1, 1].map((sd) => {
    const oc = sd * (hw + 1.7), yp = railY(L, S.s + 17.5) + FLOOR, sBot = S.s + 19.5;
    const at = (q) => { const f = frame(L, q, {}); let h = -1e9; for (const d of [-0.8, 0, 0.8]) h = Math.max(h, heightAt(f.x + f.rx * (oc + d), f.z + f.rz * (oc + d))); return h; };
    let gy = at(sBot + 14.4);
    const n = Math.max(4, Math.round((gy - yp) / 0.25));
    const sTop = sBot + n * STEP_RUN;
    gy = at(sTop);
    return { sd, oc, hw: 1.2, yp, gy, n, rise: (gy - yp) / n, run: STEP_RUN, sBot, sTop, sOpen: sTop - 3.6, sEnd: S.s + 15.3, d0: S.s + 16, d1: S.s + 19 };
  });
  return S.ent;
}
export function stairFloor(e, s) {
  if (s >= e.sTop) return e.gy;
  if (s <= e.sBot) return e.yp;
  return e.gy - Math.ceil((e.sTop - s) / e.run - 1e-6) * e.rise;
}

// ---------------------------------------------------------------- 本体
export class Rail {
  constructor(GM) {
    this.GM = GM;
    const scene = GM.scene;
    this.uSelf = { value: 0.25 }; this.uWin = { value: 0 };
    this.subs = new SubStations(this, signTexture()); // 地下の駅とトンネルの見た目
    this.elev = new ElevStations(this, this.subs); // 高架の線路と駅の見た目
    const CM = carMaterials(LINES, this.uSelf, this.uWin); this.trainMat = CM.body; this.lampMat = CM.lamp;
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0x8fa4b4, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
    this.doorGeo = doorGeo();
    GM.P.isPlayer = true;
    this.sections = new Map();
    this.trains = [];
    this.clk = 0; this.base = null; // 運行の時計（秒）。base: オンラインのとき、実時間との差
    this.ride = null;   // { tr, k, lx, lz, lyaw, sit }
    this.under = null;  // { L, st }
    this.passengers = [];
    for (const L of LINES) {
      setupLine(L);
      if (!L.ok) continue;
      L.geo = [0, 1, 2].map((k) => ({ ...carGeo(L, k), far: farGeo(L, k) }));
      // 電車の本数: 1 往復にかかる時間から、どの駅でも 2 分おき（片道ずつ）に来るように決める。
      // 1 編成の 1 往復を先に走らせて記録し、その時間を n 等分した所に並べる（どれも同じ動きなので間隔はくずれない）
      // 位置は時計（this.clk）だけで決まるので、オンラインでは時計を合わせれば全員同じ所を走る
      const pro = { L, dir: 1, j: 0, s: L.st[0].s + TRAIN_L / 2, v: 0, state: 'run', t: 0, door: 0, next: 1 }, tab = [];
      for (let guard = 0; guard < 60000; guard++) {
        tab.push({ dir: pro.dir, j: pro.j, s: pro.s, v: pro.v, state: pro.state, t: pro.t, next: pro.next });
        const wasBack = pro.dir < 0;
        this.runTrain(pro, SDT);
        if (wasBack && pro.dir > 0) break; // 1 往復
      }
      L.tab = tab; const T = tab.length * SDT, n = Math.min(70, Math.max(2, Math.round(T / 120)));
      for (let t = 0; t < n; t++) { const tr = this.makeTrain(L, 1, 0, scene); tr.off = t / n * T; this.trains.push(tr); this.seek(tr); }
    }
    // 地下鉄の入口の穴（歩道を描かない）。街を作る前に登録する
    for (const L1 of SUBWAYS()) for (const S of L1.st) for (const e of entrances(L1, S)) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const q of [e.sOpen, e.sTop]) for (const o of [e.oc - e.hw - 0.01, e.oc + e.hw + 0.01]) {
        const f = frame(L1, q, {}), x = f.x + f.rx * o, z = f.z + f.rz * o;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      groundHoles.push({ x0, x1, z0, z1 });
      blockWalk(L1.id + ':' + S.k + ':' + e.sd, L1, e.oc, e.sOpen - 0.4, e.sTop + 0.4, e.hw + 0.15);
    }
    // 地下の床
    floorHooks.push((x, z, y) => this.underFloor(x, z, y));
  }

  makeTrain(L, dir, j, scene) {
    const tr = { L, dir, j, s: 0, v: 0, state: 'dwell', t: 0, door: 0, cars: [], vis: false, next: j };
    // 端の駅なら向きを内側に
    if (j === 0) tr.dir = 1; if (j === L.st.length - 1) tr.dir = -1;
    tr.s = L.st[j].s + tr.dir * TRAIN_L / 2;
    for (let k = 0; k < NCAR; k++) {
      const grp = new THREE.Group(), g = L.geo[k];
      const body = new THREE.Mesh(g.body, this.trainMat); body.castShadow = true; body.receiveShadow = true;
      const glass = new THREE.Mesh(g.glass, this.glassMat); glass.renderOrder = 3;
      const lamp = new THREE.Mesh(g.lamp, this.lampMat);
      const doors = new THREE.InstancedMesh(this.doorGeo, this.trainMat, DOORS.length * 2);
      doors.boundingSphere = new THREE.Sphere(new THREE.Vector3(-CAR_HW, FLOOR + 1, 0), 9);
      const far = new THREE.Mesh(g.far, this.trainMat); far.castShadow = true; far.receiveShadow = true; far.visible = false;
      grp.add(body, glass, lamp, doors, far);
      grp.visible = false; grp.matrixAutoUpdate = false; // 行列は update() で直に入れる（坂のせん断があるため）
      scene.add(grp);
      tr.cars.push({ grp, doors, far, close: [body, glass, doors], k, s: 0, x: 0, y: 0, z: 0, yaw: 0, gr: 0, pas: null });
    }
    this.setDoors(tr, 0, true);
    return tr;
  }
  setDoors(tr, f, force = false) {
    if (!force && Math.abs(f - tr.doorDrawn) < 0.002) return;
    tr.doorDrawn = f;
    const m = new THREE.Matrix4();
    for (const c of tr.cars) {
      let i = 0;
      for (const dz of DOORS) for (const sg of [-1, 1]) {
        m.makeTranslation(-CAR_HW + 0.035, FLOOR, dz + sg * (DOOR_HW / 2 + f * DOOR_HW * 0.95));
        c.doors.setMatrixAt(i++, m);
      }
      c.doors.instanceMatrix.needsUpdate = true;
    }
  }
  carCenterS(tr, k) { return tr.s - tr.dir * (CAR_L / 2 + k * (CAR_L + CAR_GAP)); }

  // ------------------------------------------------------------ 毎フレーム
  update(dt, camPos, night) {
    const GM = this.GM, P = GM.P;
    this.uSelf.value = 0.04 + night * 0.1; this.uWin.value = night * 0.75;
    // 電車の運行
    this.tick(dt);
    for (const tr of this.trains) this.seek(tr);
    // 地下にいるか（位置で決める。死んだり捕まったりして地上へ移っても自然に戻る）
    if (P.car || this.ride) this.under = null;
    else { const zn = this.zone(P.pos.x, P.pos.z, P.pos.y + 0.05); this.under = zn && zn.deep ? zn : null; }
    // 電車の位置と見た目
    const underView = !!this.under || !!(this.ride && !this.ride.tr.L.elev);
    for (const tr of this.trains) {
      const near = Math.abs(this.carCenterS(tr, 1) - (tr.L.a === 1 ? camPos.x : camPos.z)) < 1400 && Math.abs((tr.L.a === 1 ? camPos.z : camPos.x) - tr.L.i * G) < 1400;
      const show = !!(near && (tr.L.elev || underView));
      // 遠い電車は位置を計算しない（近くの判定に引っかからないよう遠くへ）
      if (!near) { for (const c of tr.cars) { c.x = c.z = 1e9; if (c.grp.visible) c.grp.visible = false; } continue; }
      for (const c of tr.cars) {
        const s = this.carCenterS(tr, c.k);
        const f = frame(tr.L, s, {});
        const o = tr.dir * TRACK;
        c.x = f.x + f.rx * o; c.z = f.z + f.rz * o; const h = tr.dir * BOGIE, yf = railY(tr.L, s + h), yb = railY(tr.L, s - h);
        c.y = (yf + yb) / 2; c.gr = (yf - yb) / (2 * BOGIE); // 前後の台車が線路にのる高さと、前へ 1m 進むごとの上がり（坂）
        c.yaw = Math.atan2(f.tx * tr.dir, f.tz * tr.dir);
        c.s = s;
        c.grp.position.set(c.x, c.y, c.z); // 描くのには使わない（行列は下で直に入れる）。hideCity がこの高さを見て、地下にいるとき頭上の物を隠す
        c.grp.visible = show;
        if (show) { const fr = Math.hypot(c.x - camPos.x, c.y - camPos.y, c.z - camPos.z) > FAR; if (fr !== c.far.visible) { c.far.visible = fr; for (const m of c.close) m.visible = !fr; } 
          // 坂では床をホームと同じ傾きにする。ドアや柱は垂直のまま（ホームも同じ作り）なので、どこでも床の高さがそろう
          const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
          c.grp.matrix.set(cs, 0, sn, c.x, 0, 1, c.gr, c.y, -sn, 0, cs, c.z, 0, 0, 0, 1); c.grp.updateMatrixWorld(true);
        }
      }
      if (show) this.setDoors(tr, tr.door);
    }
    // 区間（高架・駅・地下）の読み込み
    this.updateSections(camPos);
    this.elev.update(night);
    this.closed = underView && !(this.under && (this.under.e || this.under.kind === 'door')); // 地上がまったく見えない所
    this.subs.update(dt, camPos, underView, !this.closed);
    // 乗っている・地下にいる
    if (this.ride) this.rideTick(dt);
    else if (!P.car && !P.mech) this.footInteract(dt);
  }

  // 時計を進める。オンラインは実時間に合わせる（画面が裏にあった・重かった分も遅れない）。小さなずれは速さを 5% まで変えてなめらかに直す
  tick(dt) {
    const net = this.GM.net, now = performance.now() / 1000;
    if (!net || !net.on) { this.base = null; this.clk += dt; return; }
    if (this.base === null) this.base = this.clk + dt - now;
    const e = this.base + now - this.clk;
    this.clk += Math.abs(e - dt) > 1.5 ? e : dt + clamp(e - dt, -0.05 * dt, 0.05 * dt);
  }
  netClock() { return this.base === null ? this.clk : this.base + performance.now() / 1000; }
  // 参加者: ホストの時計に合わせる
  syncClock(t, snap) {
    const b = t - performance.now() / 1000;
    if (this.base === null || snap || Math.abs(b - this.base) > 1) this.base = b; else this.base += (b - this.base) * 0.3;
  }
  // 時計の時刻の位置へ（時刻表の間はなめらかにつなぐ）
  seek(tr) {
    const L = tr.L, N = L.tab.length, st = L.st, q = (((this.clk + tr.off) / SDT) % N + N) % N, i = Math.min(N - 1, Math.floor(q)), f = q - i, a = L.tab[i], b = L.tab[(i + 1) % N];
    const mine = this.ride && this.ride.tr === tr, was = tr.state;
    if (mine && a.dir !== tr.dir) { const r = this.ride; r.k = NCAR - 1 - r.k; r.lx = -r.lx; r.lz = -r.lz; r.lyaw += Math.PI; } // 折り返し
    tr.dir = a.dir; tr.j = a.j; tr.next = a.next; tr.state = a.state;
    if (a.state === 'dwell') {
      const t = tr.t = a.t + f * SDT, dwell = tr.j === 0 || tr.j === st.length - 1 ? 26 : 15;
      tr.s = a.s; tr.v = 0;
      tr.door = t < 1 ? 0 : t < 2.5 ? (t - 1) / 1.5 : t < dwell - 3.5 ? 1 : t < dwell - 2 ? 1 - (t - (dwell - 3.5)) / 1.5 : 0;
      if (mine && was === 'run') {
        const S = st[tr.j];
        this.GM.banner(`${S.name}`, `${L.name}　${S.name}駅に到着`, 'small');
        this.GM.beep(880); setTimeout(() => this.GM.beep(660), 180);
      }
      return;
    }
    tr.t = 0; tr.door = 0; tr.v = a.v + (b.v - a.v) * f;
    const m0 = a.v * a.dir * SDT, m1 = b.v * a.dir * SDT, d = b.s - a.s; // 位置と速さが両端で合う 3 次式
    tr.s = a.s + f * (m0 + f * ((3 * d - 2 * m0 - m1) + f * (m0 + m1 - 2 * d)));
  }

  // 時刻表を作るときの走らせ方（最初に 1 往復だけ）
  runTrain(tr, dt) {
    const L = tr.L, st = L.st;
    const vmax = L.elev ? 30 : 33, acc = 1.15, dec = 1.25; // 2026-12-15 に速く（元は 19/21 m/s）
    if (tr.state === 'dwell') {
      tr.t += dt;
      const term = tr.j === 0 || tr.j === st.length - 1;
      const dwell = term ? 26 : 15;
      tr.door = tr.t < 1 ? 0 : tr.t < 2.5 ? (tr.t - 1) / 1.5 : tr.t < dwell - 3.5 ? 1 : tr.t < dwell - 2 ? 1 - (tr.t - (dwell - 3.5)) / 1.5 : 0;
      if (tr.t >= dwell) {
        // 折り返し
        if ((tr.j === st.length - 1 && tr.dir > 0) || (tr.j === 0 && tr.dir < 0)) this.flip(tr);
        tr.next = tr.j + tr.dir;
        tr.state = 'run'; tr.t = 0; tr.door = 0;
      }
      return;
    }
    const tgt = st[tr.next].s + tr.dir * TRAIN_L / 2;
    const dist = (tgt - tr.s) * tr.dir;
    const vT = Math.min(vmax, Math.sqrt(Math.max(0, 2 * dec * (dist - 0.3))));
    tr.v += clamp(vT - tr.v, -dec * 2 * dt, acc * dt);
    if (tr.v < 0) tr.v = 0;
    tr.s += tr.dir * tr.v * dt;
    if (dist < 0.5 && tr.v < 0.6) {
      tr.s = tgt; tr.v = 0; tr.j = tr.next; tr.state = 'dwell'; tr.t = 0;
    }
  }
  flip(tr) {
    const S = tr.L.st[tr.j];
    tr.dir = -tr.dir;
    tr.s = S.s + tr.dir * TRAIN_L / 2;
  }

  // ------------------------------------------------------------ 区間
  updateSections(cam) {
    const want = new Set();
    for (const L of LINES) {
      if (!L.ok) continue;
      const sc = L.a === 1 ? cam.x : cam.z, oc = L.a === 1 ? cam.z : cam.x;
      if (Math.abs(oc - L.i * G) > 1600) continue;
      const r = L.elev ? 1300 : 700;
      const k0 = Math.floor(Math.max(L.s0, sc - r) / SEC), k1 = Math.floor(Math.min(L.s1, sc + r) / SEC);
      for (let k = k0; k <= k1; k++) want.add(L.id + ':' + k);
    }
    for (const [key, sec] of this.sections) if (!want.has(key)) { this.disposeSection(sec); this.sections.delete(key); }
    let built = 0;
    for (const key of want) {
      if (this.sections.has(key)) continue;
      if (built++ > 0) break; // 1 フレームに 1 区間
      const [li, ks] = key.split(':'), L = LINES[+li], k = +ks;
      this.sections.set(key, this.buildSection(L, k));
    }
    const underView = !!this.under || !!(this.ride && !this.ride.tr.L.elev);
    for (const sec of this.sections.values()) { if (sec.unders) for (const m of sec.unders) m.visible = underView; if (sec.near) for (const [m, s, r] of sec.near) { const d = Math.hypot((sec.L.a === 1 ? cam.x : cam.z) - s, (sec.L.a === 1 ? cam.z : cam.x) - sec.L.i * G); m.visible = r > 0 ? d < r : d >= -r; } }
  }
  addStatic(sec, s) {
    const ch = this.GM.chunks;
    const mx = (s.minX + s.maxX) / 2, mz = (s.minZ + s.maxZ) / 2;
    const key = ch.key(Math.floor(mx / G), Math.floor(mz / G));
    s.owner = sec;
    let l = ch.foreign.get(key); if (!l) ch.foreign.set(key, l = []);
    l.push(s); sec.keys.add(key);
  }
  disposeSection(sec) {
    const ch = this.GM.chunks;
    for (const k of sec.keys) { const l = ch.foreign.get(k); if (!l) continue; const r = l.filter((s) => s.owner !== sec); if (r.length) ch.foreign.set(k, r); else ch.foreign.delete(k); }
    for (const m of sec.meshes) { this.GM.scene.remove(m); m.geometry.dispose(); }
    this.subs.dispose(sec);
  }
  buildSection(L, k) {
    const sec = { L, k, keys: new Set(), meshes: [] };
    const s0 = Math.max(L.s0, k * SEC), s1 = Math.min(L.s1, (k + 1) * SEC);
    if (s1 > s0) { if (L.elev) this.elev.build(L, sec, s0, s1); else this.buildSub(L, sec, s0, s1); }
    return sec;
  }
  stationAt(L, s, r = 46) { for (const S of L.st) if (Math.abs(s - S.s) < r) return S; return null; }

  // 地下鉄: トンネル・地下の駅（見えるのは地下にいるときだけ）と地上の入口。見た目は substation.js
  buildSub(L, sec, s0, s1) {
    this.subs.build(L, sec, s0, s1);
    for (const S of L.st) if (S.s >= s0 && S.s < s1) { for (const e of entrances(L, S)) this.buildEntrance(L, S, e, sec); this.elev.kiosks(L, S, entrances(L, S), sec); }
  }
  // 入口: 階段まわりの当たり判定と、歩道の小屋
  buildEntrance(L, S, e, sec) {
    const F = (q) => frame(L, q, {}), { oc, sd, yp, gy } = e, hwS = e.hw;
    const pa = Math.min(sd * 7.9, oc - sd * hwS), pb = Math.max(sd * 7.9, oc - sd * hwS);
    for (const d of [e.d0 - 0.1, e.d1 + 0.1]) this.addStatic(sec, ostatic(F(d), (pa + pb) / 2, 0, (pb - pa) / 2, 0.1, yp - 0.3, yp + 2.4, { building: true }));
    // 地下の壁（外側はずっと、ホーム側は通路のところをあける）と天井
    const wall = (o, nrm, a, b) => { if (b - a > 0.05) this.addStatic(sec, ostatic(F((a + b) / 2), o + (nrm > 0 ? -0.1 : 0.1), 0, 0.1, (b - a) / 2 + 0.05, yp - 0.5, gy - 0.35, { building: true })); };
    const outer = oc + sd * hwS, inner = oc - sd * hwS;
    wall(outer, -sd, e.sEnd, e.sOpen); wall(inner, sd, e.sEnd, e.d0); wall(inner, sd, e.d1, e.sOpen);
    // 天井の当たり判定（ないとカメラが天井と地面のすき間に入り、穴に見えた）
    this.addStatic(sec, ostatic(F((e.sEnd + e.sOpen) / 2), oc, 0, hwS + 0.2, (e.sOpen - e.sEnd) / 2 + 0.1, gy - 0.5, gy - 0.3, { building: true }));
    this.addStatic(sec, ostatic(F(e.sEnd - 0.05), oc, 0, hwS + 0.1, 0.12, yp - 0.5, gy - 0.35, { building: true }));
    // 地上の小屋（横の壁・奥の壁）の当たり判定。見た目は elevated.js の kiosks。手前（+s）が入口
    const len = e.sTop - e.sOpen, fmid = F((e.sOpen + e.sTop) / 2);
    for (const ws of [-1, 1]) {
      this.addStatic(sec, ostatic(fmid, oc + ws * (hwS + 0.06), 0, 0.07, len / 2 + 0.05, yp - 0.5, gy + 2.95, { building: true }));
    }
    this.addStatic(sec, ostatic(F(e.sOpen - 0.08), oc, 0, hwS + 0.12, 0.1, gy - 0.4, gy + 2.95, { building: true }));
    // 人（市民）は入らない（プレイヤーと警官だけ通れる）
    this.addStatic(sec, ostatic(F(e.sTop + 0.15), oc, 0, hwS + 0.1, 0.12, gy - 0.3, gy + 2.0, { pedOnly: true }));
  }

  // ------------------------------------------------------------ 地下
  // 地下では見えない街（建物・道・海・地上の車）を描かない。描く直前にかくし、描いたあとで戻す（それぞれの表示の管理には触らない）
  hideCity(y) {
    if (!this.closed) return null;
    const out = [];
    for (const c of this.GM.scene.children) if (c.visible && (c.userData.city || (c.isGroup && c.position.y > y + 7))) { c.visible = false; out.push(c); }
    return out;
  }
  // 地下のどこにいるか（位置だけで決まる）。{ L, S, e（入口の階段にいる）, kind } か null
  zone(x, z, y) {
    if (y === undefined) return null;
    for (const L of SUBWAYS()) { const r = this.zoneL(L, x, z, y); if (r) return r; }
    return null;
  }
  zoneL(L, x, z, y) {
    const s = L.a === 0 ? z : x, cr = (L.a === 0 ? x : z) - L.i * G;
    if (Math.abs(cr) > 60 || s < L.s0 - 100 || s > L.s1 + 100) return null;
    const f = frame(L, s, {}), off = (x - f.x) * f.rx + (z - f.z) * f.rz;
    if (Math.abs(off) > 11.5) return null;
    const S = this.stationAt(L, s, 60);
    if (S) for (const e of entrances(L, S)) {
      if (Math.abs(off - e.oc) < e.hw + 0.1 && s > e.sEnd - 0.3 && s < e.sTop + 0.2) {
        if (s >= e.sOpen ? y < e.gy + 0.6 : y < e.gy - 0.6) return { L, S, e, kind: 'stair', floor: stairFloor(e, s), deep: y < e.gy - 1.0 };
        return null;
      }
      const lo = Math.min(e.sd * 7.9, e.oc - e.sd * e.hw), hi = Math.max(e.sd * 7.9, e.oc - e.sd * e.hw);
      if (off > lo && off < hi && s > e.d0 && s < e.d1 && y < e.yp + 3) return { L, S, e: null, kind: 'door', floor: e.yp, deep: true };
    }
    if (Math.abs(off) > 9) return null;
    const ry = railY(L, s);
    if (y > ry + 8) return null;
    return { L, S, e: null, kind: 'hall', floor: ry - 0.2, deep: true };
  }
  underFloor(x, z, y) {
    const zn = this.zone(x, z, y);
    return zn ? zn.floor : null;
  }
  // 外からの視点（視点切り替え）: 乗っている車両のまわりを回るカメラの中心と距離
  // 地下鉄はトンネルの中なので、最後の車両の後ろ（線路の上）に置いた追いかけるカメラ（cam）
  camTarget() {
    const tr = this.ride.tr, c = tr.cars[this.ride.k];
    if (tr.L.elev && !tr.cars.some((b) => boreAt(tr.L, b.s, 34))) return { x: c.x, y: c.y + 2.2, z: c.z, dist: 24 };
    let tail = tr.cars[0];
    for (const b of tr.cars) if ((b.s - tail.s) * tr.dir < 0) tail = b;
    const s = tail.s - tr.dir * (CAR_L / 2 + 10), f = frame(tr.L, s, {}), o = tr.dir * TRACK;
    return { x: tail.x, y: tail.y + 2.0, z: tail.z, cam: { x: f.x + f.rx * o, y: railY(tr.L, s) + 3.0, z: f.z + f.rz * o } };
  }
  // カメラを箱の中に（地下・車内）
  clampCam(p, head) {
    const b = this.ride ? null : inBore(head.x, head.z, head.y); // 山のトンネルの中
    if (b) { const f = frame(b.L, b.L.a === 1 ? p.x : p.z, {}), off = (p.x - f.x) * f.rx + (p.z - f.z) * f.rz, o2 = clamp(off, -4.4, 4.4); p.x += f.rx * (o2 - off); p.z += f.rz * (o2 - off); p.y = clamp(p.y, b.y + 0.2, b.y + 6.2); return true; }
    if (this.ride) {
      const c = this.ride.tr.cars[this.ride.k];
      const dx = p.x - c.x, dz = p.z - c.z, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
      let lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
      lx = clamp(lx, -CAR_HW + 0.25, CAR_HW - 0.25); lz = clamp(lz, -CAR_L / 2 + 0.3, CAR_L / 2 - 0.3);
      p.x = c.x + lx * cs + lz * sn; p.z = c.z - lx * sn + lz * cs;
      { const y = c.y + FLOOR + c.gr * lz; p.y = clamp(p.y, y + 0.4, y + 2.15); }
      return true;
    }
    if (this.under && this.under.e) {
      const e = this.under.e, L = this.under.L;
      const s = L.a === 0 ? p.z : p.x, f = frame(L, s, {});
      const off = (p.x - f.x) * f.rx + (p.z - f.z) * f.rz;
      const o2 = clamp(off, e.oc - e.hw + 0.4, e.oc + e.hw - 0.4), s2 = clamp(s, e.sEnd + 0.35, e.sTop + 6);
      p.x += f.rx * (o2 - off) + f.tx * (s2 - s); p.z += f.rz * (o2 - off) + f.tz * (s2 - s);
      p.y = Math.max(p.y, stairFloor(e, s2) + 0.4);
      if (s2 < e.sOpen + 0.3) p.y = Math.min(p.y, (s2 <= e.sBot ? e.yp + 2.65 : Math.min(e.yp + (s2 - e.sBot) / e.run * e.rise + 2.75, e.gy - 0.3)) - 0.25); // 天井は階段と同じかたむき
      return true;
    }
    if (this.under) {
      const L = this.under.L;
      const s = L.a === 0 ? p.z : p.x, f = frame(L, s, {});
      const S = this.stationAt(L, s, 44);
      const W = S ? 7.7 : 4.1, ry = railY(L, s), H = S ? FLOOR + 3.6 : 4.9;
      let off = (p.x - f.x) * f.rx + (p.z - f.z) * f.rz;
      const cl = clamp(off, -W, W);
      if (cl !== off) { p.x += f.rx * (cl - off); p.z += f.rz * (cl - off); off = cl; }
      p.y = clamp(p.y, ry + 0.3, ry + H);
      void head;
      return true;
    }
    return false;
  }

  // 歩いているとき: 電車との当たり・乗りこみ・地下の出入り
  footInteract(dt) {
    const GM = this.GM, P = GM.P;
    if (P.dead) return;
    for (const tr of this.trains) {
      for (const c of tr.cars) {
        const dx = P.pos.x - c.x, dz = P.pos.z - c.z;
        if (dx * dx + dz * dz > 225) continue;
        const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs, ly = P.pos.y - c.y - c.gr * lz;
        if (ly < -0.6 || ly > 3.9) continue;
        if (Math.abs(lz) > CAR_L / 2 + 0.2 || Math.abs(lx) > CAR_HW + 0.25) continue;
        // 開いたドアから入る
        const door = DOORS.find((d) => Math.abs(lz - d) < DOOR_HW - 0.1);
        if (door !== undefined && tr.door > 0.85 && lx < 0 && ly > FLOOR - 0.5) {
          this.ride = { tr, k: c.k, lx: Math.max(lx, -1.2), lz, lyaw: P.yaw - c.yaw, sit: false, seat: 0 };
          P.vel.set(0, 0, 0);
          GM.toast(`${tr.L.name}に乗った（${tr.dir > 0 ? '' : ''}${tr.L.st[tr.next === tr.j ? tr.j : tr.next].name}方面）`, 2.5);
          return;
        }
        // 外へ押し出す（走っている電車にぶつかったら飛ばされる）
        const out = lx < 0 ? -1 : 1, nx = out * (CAR_HW + 0.3) - lx;
        P.pos.x += nx * cs; P.pos.z += -nx * sn;
        if (tr.v > 3 && P.inv <= 0) {
          const fx = Math.sin(c.yaw) * tr.dir, fz = Math.cos(c.yaw) * tr.dir;
          GM.knockPlayer && GM.knockPlayer(new THREE.Vector3(fx + out * cs * 0.5, 0, fz - out * sn * 0.5), tr.v * 0.8, 2);
          GM.damagePlayer(tr.v * 6);
        }
      }
    }
    this.prompt = null;
  }

  // ------------------------------------------------------------ 車内
  // 入力（ワールドの向き dx,dz と大きさ）で車内を歩く。戻り値 true で乗車中
  rideStep(dt, dx, dz, mag, run, act) {
    const r = this.ride, GM = this.GM, P = GM.P;
    let tr = r.tr, c = tr.cars[r.k];
    const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    // ワールド → 車のローカル
    const lvx = dx * cs - dz * sn, lvz = dx * sn + dz * cs;
    if (mag > 0.05 && r.sit) r.sit = false;
    if (act) {
      if (r.sit) r.sit = false;
      else if (Math.abs(r.lx) > 0.55 && !DOORS.some((d) => Math.abs(r.lz - d) < DOOR_HW + 0.2)) { r.sit = true; r.seat = r.lx > 0 ? 1 : -1; }
    }
    const sp = (run ? 3.4 : 1.9) * mag;
    if (!r.sit) {
      r.lx += lvx * sp * dt; r.lz += lvz * sp * dt;
      if (mag > 0.05) r.lyaw = Math.atan2(lvx, lvz);
    } else {
      r.lx += (r.seat * 1.05 - r.lx) * Math.min(1, dt * 8);
      r.lyaw = r.seat > 0 ? -Math.PI / 2 : Math.PI / 2;
    }
    const inDoor = DOORS.find((d) => Math.abs(r.lz - d) < DOOR_HW - 0.12);
    const maxX = inDoor !== undefined ? 1.3 : 0.92, minX = inDoor !== undefined && tr.door > 0.85 ? -1.7 : -maxX;
    // 降りる（ホーム側のドアが開いているとき）
    if (inDoor !== undefined && tr.door > 0.85 && r.lx < -1.42) {
      const lx = -CAR_HW - 0.45, wx = c.x + lx * cs + r.lz * sn, wz = c.z - lx * sn + r.lz * cs;
      P.pos.set(wx, c.y + FLOOR + c.gr * r.lz + 0.05, wz); P.vel.set(0, 0, 0); P.yaw = r.lyaw + c.yaw; P.onGround = true;
      this.ride = null; this.prompt = null;
      GM.toast(`${tr.L.st[tr.j].name}駅で降りた`, 2);
      return false;
    }
    r.lx = clamp(r.lx, r.sit ? -1.1 : minX, r.sit ? 1.1 : maxX);
    // となりの車両へ（貫通路）
    if (r.lz > CAR_L / 2 - 0.35) {
      if (r.k > 0 && Math.abs(r.lx) < 0.5) { r.k--; r.lz -= CAR_L + CAR_GAP; } else r.lz = CAR_L / 2 - 0.35;
    } else if (r.lz < -CAR_L / 2 + 0.35) {
      if (r.k < NCAR - 1 && Math.abs(r.lx) < 0.5) { r.k++; r.lz += CAR_L + CAR_GAP; } else r.lz = -CAR_L / 2 + 0.35;
    }
    c = tr.cars[r.k];
    this.placeRider();
    void sp;
    return true;
  }
  placeRider() {
    const r = this.ride, P = this.GM.P, c = r.tr.cars[r.k];
    const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    P.pos.set(c.x + r.lx * cs + r.lz * sn, c.y + FLOOR + c.gr * r.lz, c.z - r.lx * sn + r.lz * cs);
    P.yaw = r.lyaw + c.yaw;
    P.vel.set(0, 0, 0); P.onGround = true;
    // 体の見た目も同じ所へ（電車が動いたあとにもう一度置くので、ずれるとガクガクして見えた）
    const ps = P.person; ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw;
  }
  // オンライン: 乗っている電車と車内の位置（ほかの人の画面で同じ車両の中に置く）
  netTag() { const r = this.ride, R = (v) => Math.round(v * 100) / 100; return r ? [this.trains.indexOf(r.tr), r.k, R(r.lx), R(r.lz), R(r.lyaw), r.sit ? 1 : 0, r.tr.dir] : null; }
  remotePlace(g, ps, pos) {
    if (!Array.isArray(g) || g.length !== 7 || !g.every(Number.isFinite)) return;
    const tr = this.trains[g[0]], m = tr && g[6] !== tr.dir ? -1 : 1, c = tr && tr.cars[m < 0 ? NCAR - 1 - g[1] : g[1]]; if (!c || c.x > 1e8) return; // m: 折り返しの向きがまだちがう
    this.pasPos(c, { lx: clamp(g[2], -1.8, 1.8) * m, lz: clamp(g[3], -CAR_L / 2, CAR_L / 2) * m }, ps);
    ps.yaw = c.yaw + g[4] + (m < 0 ? Math.PI : 0); ps.sit = g[5] ? 1 : 0; ps.speed = Math.min(ps.speed, 3.4); pos.set(ps.x, ps.y, ps.z);
  }
  rideTick() {
    const r = this.ride;
    if (!r) return;
    this.placeRider();
    const tr = r.tr, L = tr.L;
    const nx = tr.state === 'dwell' ? tr.j : tr.next;
    this.prompt = { text: tr.state === 'dwell' ? `${L.st[tr.j].name}駅　ドアが${tr.door > 0.5 ? '開いています' : '閉まります'}${r.sit ? '' : `　${this.GM.touch ? '「入る」' : 'E'}: 座る`}` : `次は ${L.st[nx].name}　${Math.round(tr.v * 3.6)} km/h${r.sit ? `　${this.GM.touch ? '「入る」' : 'E'}: 立つ` : `　${this.GM.touch ? '「入る」' : 'E'}: 座る`}`, go: null, ride: true };
  }

  // 乗客（近くの車両だけ）: crowd に追加
  // 乗客の今の位置（車両のローカル → ワールド）
  pasPos(c, p, out) {
    const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    out.x = c.x + p.lx * cs + p.lz * sn; out.z = c.z - p.lx * sn + p.lz * cs; out.y = c.y + FLOOR + c.gr * p.lz;
    return out;
  }
  // 乗客を殴る・撃つ: 倒れる（体力が尽きたら起きない）、同じ車両の人は手を上げる
  hurtPassenger(c, p, dmg, dir) {
    const GM = this.GM;
    if (p.dead) return 0;
    p.hp = (p.hp ?? 60) - dmg;
    p.sit = 0; p.phone = 0; p.hold = 0; p.hands = 0;
    if (dir) { p.lyaw = Math.atan2(-dir.x, -dir.z) - c.yaw; }
    const pos = this.pasPos(c, p, {});
    if (p.hp <= 0) { p.dead = true; p.downT = 1e9; GM.onPedKilled({ role: 'civ', pos: new THREE.Vector3(pos.x, pos.y, pos.z) }); }
    else { p.downT = 2.5 + Math.random() * 2; GM.onPedHurt({ role: 'civ', pos: new THREE.Vector3(pos.x, pos.y, pos.z) }, dmg); }
    for (const q of c.pas) if (q !== p && !q.dead) { q.scareT = 8 + Math.random() * 6; q.phone = 0; }
    return p.dead ? 2 : 1;
  }
  // 殴る: 目の前の乗客
  punchPassenger(pos, fx, fz, dmg) {
    const w = {};
    for (const tr of this.trains) for (const c of tr.cars) {
      if (!c.pas || !c.grp.visible || (c.x - pos.x) ** 2 + (c.z - pos.z) ** 2 > 400) continue;
      for (const p of c.pas) {
        if (p.dead) continue;
        this.pasPos(c, p, w);
        const dx = w.x - pos.x, dz = w.z - pos.z, d = Math.hypot(dx, dz);
        if (d > 1.6 || d < 0.01 || (dx * fx + dz * fz) / d < 0.4 || Math.abs(w.y - pos.y) > 1.3) continue;
        this.hurtPassenger(c, p, dmg, { x: fx, z: fz });
        return w;
      }
    }
    return null;
  }
  // 弾: 線分 o + d*t で当たる乗客（立っている人は円柱、座っている・倒れている人は低い円柱）
  rayPassengers(o, d, best, tmin) {
    let hit = null;
    const dxz = d.x * d.x + d.z * d.z, w = {};
    if (dxz < 1e-6) return null;
    for (const tr of this.trains) for (const c of tr.cars) {
      if (!c.pas || !c.grp.visible) continue;
      const qx = c.x - o.x, qz = c.z - o.z, al = (qx * d.x + qz * d.z) / Math.sqrt(dxz);
      if (al < -15 || al > best + 15) continue;
      for (const p of c.pas) {
        this.pasPos(c, p, w);
        const t0 = ((w.x - o.x) * d.x + (w.z - o.z) * d.z) / dxz;
        if (t0 < tmin || t0 > best + 1) continue;
        const cx = o.x + d.x * t0 - w.x, cz = o.z + d.z * t0 - w.z, h2 = cx * cx + cz * cz, rr = p.lie > 0.5 ? 0.7 : 0.33;
        if (h2 > rr * rr) continue;
        const t = t0 - Math.sqrt(rr * rr - h2) / Math.sqrt(dxz);
        const y = o.y + d.y * Math.max(t, t0 * 0.5 + t * 0.5) - w.y;
        const top = p.lie > 0.5 ? 0.6 : p.sit ? 1.4 : 1.85;
        if (y < -0.1 || y > top) continue;
        if (t < best && t > tmin) { best = t; hit = { kind: 'pas', t, obj: p, car: c, head: p.lie < 0.5 && y > top - 0.33 }; }
      }
    }
    return hit;
  }

  drawPassengers(crowd, camPos, dt = 1 / 60) {
    for (const tr of this.trains) for (const c of tr.cars) {
      if (!c.grp.visible) { continue; }
      const d2 = (c.x - camPos.x) ** 2 + (c.z - camPos.z) ** 2;
      if (d2 > 70 * 70) continue;
      if (!c.pas) {
        const rr = mulberry(hash01(tr.L.id, this.trains.indexOf(tr) * 7 + c.k, 91) * 1e9);
        c.pas = [];
        const n = 3 + Math.floor(rr() * 6);
        for (let i = 0; i < n; i++) {
          const p = makePerson(randomLook(rr));
          const sit = rr() < 0.75, side = rr() < 0.5 ? 1 : -1;
          const seg = [[-9.3, -7.4], [-5.6, -0.9], [0.9, 5.6], [7.4, 9.3]][Math.floor(rr() * 4)];
          p.lz = seg[0] + rr() * (seg[1] - seg[0]);
          p.lx = sit ? side * 1.05 : (rr() - 0.5) * 1.2;
          p.lyaw = sit ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : rr() * TAU;
          p.sit = sit ? 1 : 0; p.hands = 0; p.speed = 0;
          if (!sit && rr() < 0.5) p.hold = 1; else if (!sit && rr() < 0.6) p.phone = 1;
          c.pas.push(p);
        }
      }
      const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
      for (const p of c.pas) {
        p.x = c.x + p.lx * cs + p.lz * sn; p.z = c.z - p.lx * sn + p.lz * cs; p.y = c.y + FLOOR;
        p.yaw = p.lyaw + c.yaw;
        // 殴られた・撃たれた: 倒れて、しばらくすると起きる。まわりの人は手を上げてしゃがむ
        if (p.downT > 0) { p.downT -= dt; p.lie = Math.min(1, p.lie + dt * 3.5); p.lieDir = 1; }
        else if (p.lie > 0) p.lie = Math.max(0, p.lie - dt * 1.6);
        if (p.scareT > 0) { p.scareT -= dt; p.sit = 0; p.hands = Math.min(1, p.hands + dt * 4); p.crouch = Math.min(1, p.crouch + dt * 3); }
        else if (p.hands > 0 && !p.downT) { p.hands = Math.max(0, p.hands - dt * 2); p.crouch = Math.max(0, p.crouch - dt * 2); }
        stepAnim(p, 0);
        crowd.add(p);
      }
    }
  }
  // 地図用
  mapLines() { return LINES.filter((L) => L.ok); }
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
void smooth;
