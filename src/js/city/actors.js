// 人: 当たり判定つきの移動、歩道を歩く人・逃げる人・警官・ギャング、落ちたお金
import { inBore } from './bores.js';
import * as THREE from 'three';
import { msCarry, msHuman, msStand, MSH } from './mshit.js';
import { G, cellInfo, heightAt, floorAt, groundInfo, nodeSignalized, signalState, walkBlocks } from './world.js';
import { clamp, damp } from './noise.js';
import { makePerson, randomLook, copLook, stepAnim } from './human.js';
import { topAt, botAt } from './chunks.js';
import { walkwayStep } from './walkways.js';

const V = THREE.Vector3;
const TAU = Math.PI * 2;
const _a = new V(), _b = new V(), _wsT = new V();
// ---------------------------------------------------------------- 目的地へ歩く道すじ（NPC）
// 目的地がある人（救急隊員・車へ戻る警官など）は、まっすぐ行けないとき 1m 格子の A* で建物や柵をよける
const NAV_R = 0.4, NAV_SPAN = 42, _nav = new V();
let navCars = []; // 止まっている車（よける）
function navBlocked(chunks, x, z, civ) {
  for (const o of navCars) {
    const dx = x - o.x, dz = z - o.z;
    if (Math.abs(dx * o.ax + dz * o.az) < o.hx + NAV_R && Math.abs(dx * o.fx + dz * o.fz) < o.hz + NAV_R) return true;
  }
  const y = heightAt(x, z);
  let hit = false;
  chunks.queryStatics(x - NAV_R, y + 0.45, z - NAV_R, x + NAV_R, y + 1.7, z + NAV_R, (s) => {
    if (hit || (s.pedOnly && !civ) || s.maxY - y < 0.5) return;
    const dx = x - s.c.x, dz = z - s.c.z;
    const lx = dx * s.ax[0].x + dz * s.ax[0].z, lz = dx * s.ax[2].x + dz * s.ax[2].z;
    if (Math.abs(lx) < s.h[0] + NAV_R && Math.abs(lz) < s.h[2] + NAV_R) hit = true;
  });
  return hit;
}
function navLineClear(chunks, x0, z0, x1, z1, civ) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.5);
  for (let i = 1; i < n; i++) { const t = i / n; if (navBlocked(chunks, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, civ)) return false; }
  return true;
}
// A*（8 方向）。遠い目的地は NAV_SPAN 先までの途中の点へ
function navPlan(chunks, x0, z0, tx, tz, civ) {
  let gx = tx, gz = tz;
  const D = Math.hypot(tx - x0, tz - z0);
  if (D > NAV_SPAN) { gx = x0 + (tx - x0) / D * NAV_SPAN; gz = z0 + (tz - z0) / D * NAV_SPAN; }
  const ox = Math.floor(Math.min(x0, gx)) - 14, oz = Math.floor(Math.min(z0, gz)) - 14;
  const W = Math.ceil(Math.abs(gx - x0)) + 29, H = Math.ceil(Math.abs(gz - z0)) + 29;
  const id = (i, j) => j * W + i;
  const blk = new Int8Array(W * H); // 0 未調査, 1 通れる, 2 通れない
  const isFree = (i, j) => { const k = id(i, j); if (!blk[k]) blk[k] = navBlocked(chunks, ox + i + 0.5, oz + j + 0.5, civ) ? 2 : 1; return blk[k] === 1; };
  const si = Math.floor(x0 - ox), sj = Math.floor(z0 - oz), ti = Math.floor(gx - ox), tj = Math.floor(gz - oz);
  const g = new Float32Array(W * H).fill(1e9), from = new Int32Array(W * H).fill(-1);
  const open = [];
  const push = (k, f) => { open.push([f, k]); let i = open.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (open[q][0] <= open[i][0]) break; [open[q], open[i]] = [open[i], open[q]]; i = q; } };
  const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < open.length && open[l][0] < open[m][0]) m = l; if (r < open.length && open[r][0] < open[m][0]) m = r; if (m === i) break; [open[m], open[i]] = [open[i], open[m]]; i = m; } } return top; };
  const hh = (i, j) => { const dx = Math.abs(i - ti), dz = Math.abs(j - tj); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  const s0 = id(si, sj); g[s0] = 0; push(s0, hh(si, sj));
  let best = s0, bestH = hh(si, sj), exp = 0;
  while (open.length && exp++ < 3500) {
    const [, k] = pop();
    const i = k % W, j = (k - i) / W;
    const hk = hh(i, j);
    if (hk < bestH) { bestH = hk; best = k; }
    if (hk < 1.5) { best = k; break; }
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H || !isFree(ni, nj)) continue;
      if (di && dj && (!isFree(i + di, j) || !isFree(i, j + dj))) continue; // 角をすりぬけない
      const nk = id(ni, nj), ng = g[k] + (di && dj ? 1.414 : 1);
      if (ng < g[nk]) { g[nk] = ng; from[nk] = k; push(nk, ng + hh(ni, nj)); }
    }
  }
  if (best === s0) return null;
  const cells = [];
  for (let k = best; k >= 0; k = from[k]) { const i = k % W, j = (k - i) / W; cells.push({ x: ox + i + 0.5, z: oz + j + 0.5 }); }
  cells.reverse();
  if (Math.hypot(gx - cells[cells.length - 1].x, gz - cells[cells.length - 1].z) < 1.5) cells.push({ x: gx, z: gz });
  // 見とおせる点まで飛ばしてまっすぐに（ひもを引く）
  const out = [];
  let a = { x: x0, z: z0 }, i = 0;
  while (i < cells.length - 1) {
    let j = Math.min(cells.length - 1, i + 24);
    while (j > i + 1 && !navLineClear(chunks, a.x, a.z, cells[j].x, cells[j].z, civ)) j--;
    out.push(cells[j]); a = cells[j]; i = j;
  }
  if (!out.length) out.push(cells[cells.length - 1]);
  return out;
}

const angTo = (a, b, k) => { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * k; };

// ---------------------------------------------------------------- 人の移動（建物・小物・車に当たる）
// h: { pos, vel, r, onGround }。cars: 近くの車。戻り値: 車にはねられたらその情報
const HIT = { car: null, speed: 0, nx: 0, nz: 0 };
// 傾いた車（横転・前のめり・裏返し）と人: 箱の向きのまま調べる。戻り値 = 乗れる面の高さ（なければ -Infinity）
const TL = [0, 0, 0], TD = [0, 0, 0];
function tippedCar(c, h, r, floor, y0) {
  const b = c.body, A = b.ax, p = h.pos, v = h.vel; let top = -Infinity;
  const loc = (sh, y) => { const x = p.x - sh.wc.x, q = y - sh.wc.y, z = p.z - sh.wc.z; for (let k = 0; k < 3; k++) TL[k] = x * A[k].x + q * A[k].y + z * A[k].z; };
  const shove = (nx, nz, d) => {
    p.x += nx * d; p.z += nz * d; const close = b.v.x * nx + b.v.z * nz; if (close > HIT.speed) { HIT.speed = close; HIT.car = c; HIT.nx = nx; HIT.nz = nz; }
    const vn = (v.x - b.v.x) * nx + (v.z - b.v.z) * nz; if (vn < 0) { v.x -= vn * nx; v.z -= vn * nz; }
  };
  for (const sh of b.shapes) {
    // 足もと: ひざの高さから真下へ
    const up = Math.max(p.y, y0) + 0.55; loc(sh, up); let t0 = -1e9, t1 = 1e9, ax = 0, out = false;
    for (let k = 0; k < 3 && !out; k++) {
      const d = -A[k].y, H = sh.h[k]; if (Math.abs(d) < 1e-6) { out = Math.abs(TL[k]) > H; continue; }
      const a = (-H - TL[k]) / d, e = (H - TL[k]) / d, n = Math.min(a, e); if (n > t0) { t0 = n; ax = k; } t1 = Math.min(t1, Math.max(a, e));
    }
    if (!out && t0 <= t1 && t0 > 0 && t0 < up - p.y + 0.5 && Math.abs(A[ax].y) > 0.8 && v.y <= 0.5) top = Math.max(top, up - t0);
    // 横: 体の 3 か所
    for (const q of [0.65, 1.1, 1.55]) {
      loc(sh, p.y + q); let d2 = 0; for (let k = 0; k < 3; k++) { const H = sh.h[k]; TD[k] = TL[k] - (TL[k] < -H ? -H : TL[k] > H ? H : TL[k]); d2 += TD[k] * TD[k]; }
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) {
        const nx = A[0].x * TD[0] + A[1].x * TD[1] + A[2].x * TD[2], nz = A[0].z * TD[0] + A[1].z * TD[1] + A[2].z * TD[2], d = Math.sqrt(d2), l = Math.hypot(nx, nz); if (l < d * 0.45) continue; // ほぼ真下・真上
        shove(nx / l, nz / l, Math.min(r, (r - d) * d / l));
      } else { // 中に入っている: いちばん近い横の面から出す
        let bk = -1, bd = 1e9, sg = 1; for (let k = 0; k < 3; k++) { const l = Math.hypot(A[k].x, A[k].z); if (l < 0.4) continue; const d = (sh.h[k] - Math.abs(TL[k])) / l; if (d < bd) { bd = d; bk = k; sg = Math.sign(TL[k]) || 1; } }
        if (bk >= 0) { const l = Math.hypot(A[bk].x, A[bk].z); shove(A[bk].x / l * sg, A[bk].z / l * sg, Math.min(0.6, bd + r)); }
      }
    }
  }
  return top;
}
export function moveHuman(chunks, h, dt, cars) {
  const p = h.pos, v = h.vel, r = h.r || 0.3;
  if (h.msr) msCarry(h); // モビルスーツの足などに乗っている
  // 車の屋根に乗っている: 車といっしょに動く（前のフレームの車からの相対位置を、いまの車に当てはめる）
  if (h.ride) {
    const R = h.ride, b = R.car.body;
    if (R.car.exploded || !cars || !cars.includes(R.car)) h.ride = null;
    else {
      const A0 = b.ax[0], A1 = b.ax[1], A2 = b.ax[2];
      p.x = b.pos.x + A0.x * R.lx + A1.x * R.ly + A2.x * R.lz;
      p.y = b.pos.y + A0.y * R.lx + A1.y * R.ly + A2.y * R.lz;
      p.z = b.pos.z + A0.z * R.lx + A1.z * R.ly + A2.z * R.lz;
      const yaw = Math.atan2(A2.x, A2.z);
      let dy = yaw - R.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      if (h.yaw !== undefined) h.yaw += dy;
      R.dyaw = dy;
    }
  }
  v.y -= 9.81 * dt;
  p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
  let floor = floorAt(p.x, p.z, p.y);
  const tf = floor, yb = p.y, y0 = yb - v.y * dt, look = h.look || (h.person && h.person.look), tall = 1.78 * ((look && look.s) || 1); let ceil = Infinity;
  chunks.queryStatics(p.x - r - 0.05, yb - 0.4, p.z - r - 0.05, p.x + r + 0.05, yb + Math.max(1.75, tall), p.z + r + 0.05, (s) => {
    if (s.pedOnly && (h.isPlayer || h.role === 'cop')) return; // 地下鉄の入口: 市民だけ止める
    const a0 = s.ax[0], a2 = s.ax[2];
    const dx = p.x - s.c.x, dz = p.z - s.c.z;
    const lx = dx * a0.x + dz * a0.z, lz = dx * a2.x + dz * a2.z;
    const hx = s.h[0], hz = s.h[2], cx = lx < -hx ? -hx : lx > hx ? hx : lx, cz = lz < -hz ? -hz : lz > hz ? hz : lz, top = topAt(s, cx, cz), bot = botAt(s, cx, cz), tilted = s.slope || s.tilt;
    if (yb + tall < bot - 0.3) return;
    if (top - yb < 0.5 || (tilted && y0 > top - 0.2)) { // ひざより低い: 乗れる
      if (Math.abs(lx) < hx + r * 0.5 && Math.abs(lz) < hz + r * 0.5 && top > floor) floor = top;
      return;
    }
    let ex = lx - cx, ez = lz - cz, d2 = ex * ex + ez * ez, push;
    if (d2 >= r * r) return;
    // 頭の上にある物（天井・ひさし）: 横へ押し出さず、頭を止める（横へ押すと部屋の外まで飛ばされていた）
    const under = bot - y0;
    if (under > Math.min(1.7, tall - 0.08) || (d2 < 1e-8 && under > 0.9)) { if (bot < ceil) ceil = bot; return; }
    if (d2 > 1e-8) { const d = Math.sqrt(d2); ex /= d; ez /= d; push = r - d; }
    else { const px = hx - Math.abs(lx), pz = hz - Math.abs(lz); if (px < pz) { ex = Math.sign(lx) || 1; ez = 0; push = px + r; } else { ex = 0; ez = Math.sign(lz) || 1; push = pz + r; } }
    const wx = ex * a0.x + ez * a2.x, wz = ex * a0.z + ez * a2.z;
    p.x += wx * push; p.z += wz * push;
    const vn = v.x * wx + v.z * wz; if (vn < 0) { v.x -= vn * wx; v.z -= vn * wz; }
  });
  if (v.y > 0 && p.y + tall > ceil) { p.y = Math.min(p.y, Math.max(ceil - tall, tf)); v.y = 0; }
  HIT.car = null; HIT.ms = null; HIT.speed = 0;
  let roofCar = null, roofTop = -Infinity;
  if (cars) for (const c of cars) {
    const b = c.body;
    const qx = p.x - b.pos.x, qz = p.z - b.pos.z;
    if (qx * qx + qz * qz > (c.hitR > 6 ? (c.hitR + 1) ** 2 : 49)) continue;
    const A0 = b.ax[0], A1 = b.ax[1], A2 = b.ax[2];
    if (A1.y < 0.9) { const t = tippedCar(c, h, r, floor, y0); if (t > floor) { floor = t; roofCar = c; roofTop = t; } continue; } // 横転・前のめり・裏返し
    for (const sh of b.shapes) {
      const ox = p.x - sh.wc.x, oy = p.y + 0.9 - sh.wc.y, oz = p.z - sh.wc.z;
      const ly = ox * A1.x + oy * A1.y + oz * A1.z;
      // 屋根の上に乗る（足が屋根の 35cm 下〜50cm 上: 立っている・少し浮いている・段差を上がるとき）
      if (ly > sh.h[1] + 0.55 && ly < sh.h[1] + 1.4 && v.y <= 0.5) {
        const lx0 = ox * A0.x + oy * A0.y + oz * A0.z, lz0 = ox * A2.x + oy * A2.y + oz * A2.z;
        if (Math.abs(lx0) < sh.h[0] && Math.abs(lz0) < sh.h[2]) { const top = sh.wc.y + sh.h[1] * Math.abs(A1.y); if (top > floor) { floor = top; roofCar = c; roofTop = top; } }
        continue;
      }
      if (Math.abs(ly) > sh.h[1] + 0.85) continue;
      // 車の水平な軸で 2D の押し出し
      let ax = A0.x, az = A0.z, bx = A2.x, bz = A2.z;
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; ax /= la; az /= la; bx /= lb; bz /= lb;
      const lx = ox * ax + oz * az, lz = ox * bx + oz * bz;
      const hx = sh.h[0], hz = sh.h[2];
      const cx = lx < -hx ? -hx : lx > hx ? hx : lx, cz = lz < -hz ? -hz : lz > hz ? hz : lz;
      let ex = lx - cx, ez = lz - cz, d2 = ex * ex + ez * ez, push;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); ex /= d; ez /= d; push = r - d; }
      else { const px = hx - Math.abs(lx), pz = hz - Math.abs(lz); if (px < pz) { ex = Math.sign(lx) || 1; ez = 0; push = px + r; } else { ex = 0; ez = Math.sign(lz) || 1; push = pz + r; } }
      const wx = ex * ax + ez * bx, wz = ex * az + ez * bz;
      p.x += wx * push; p.z += wz * push;
      // 車の速さ（人に向かう向き）。人が走ってぶつかった分は数えない（止まっている車に走りこんで倒れていた）
      const close = b.v.x * wx + b.v.z * wz;
      if (close > HIT.speed) { HIT.speed = close; HIT.car = c; HIT.nx = wx; HIT.nz = wz; }
      const vn = (v.x - b.v.x) * wx + (v.z - b.v.z) * wz; if (vn < 0) { v.x -= vn * wx; v.z -= vn * wz; }
    }
  }
  if (chunks.movers && (chunks.movers.length || h.twr)) floor = chunks.onHuman(h, dt, floor); else h.onMover = null; // 倒れるビル（wreck.js）
  { const f0 = floor; floor = msHuman(h, r, tall, floor, y0); if (floor > f0 || !MSH.e) roofCar = floor > f0 ? null : roofCar; else MSH.e = null; // モビルスーツ（mshit.js）
    if (MSH.sp > HIT.speed) { HIT.speed = MSH.sp; HIT.car = null; HIT.ms = MSH.m; HIT.nx = MSH.nx; HIT.nz = MSH.nz; }
    if (v.y > 0 && p.y + tall > MSH.ceil) { p.y = Math.min(p.y, Math.max(MSH.ceil - tall, tf)); v.y = 0; } }
  const snap = h.onGround ? 0.42 : 0.03;
  if (v.y <= 0 && p.y <= floor + snap) { p.y = floor; v.y = 0; h.onGround = true; }
  else h.onGround = false;
  if (p.y < floor - 1.5) { p.y = floor; v.y = 0; }
  // 屋根の上: 車からの相対位置を覚えておく。降りた・跳んだら車の勢いを引きつぐ
  if (h.onGround && roofCar && floor === roofTop && !roofCar.exploded) {
    const b = roofCar.body, A0 = b.ax[0], A1 = b.ax[1], A2 = b.ax[2];
    const dx = p.x - b.pos.x, dy = p.y - b.pos.y, dz = p.z - b.pos.z;
    if (!h.ride || h.ride.car !== roofCar) h.ride = { car: roofCar, lx: 0, ly: 0, lz: 0, yaw: 0, dyaw: 0 };
    const R = h.ride;
    R.lx = dx * A0.x + dy * A0.y + dz * A0.z; R.ly = dx * A1.x + dy * A1.y + dz * A1.z; R.lz = dx * A2.x + dy * A2.y + dz * A2.z;
    R.yaw = Math.atan2(A2.x, A2.z);
  } else if (h.ride) {
    const bv = h.ride.car.body.v;
    v.x += bv.x; v.z += bv.z; if (bv.y > 0) v.y += bv.y;
    h.ride = null;
  }
  msStand(h, h.onGround && !!MSH.e);
  // 急な山の斜面: 登れずにずり落ちる
  if (h.onGround && floor === tf) {
    const g = groundInfo(p.x, p.z, true);
    if (g.ny < 0.74 && !inBore(p.x, p.z, p.y, 1)) { // 鉄道トンネルの中は上の山の斜面を見ない
      const k = clamp((0.74 - g.ny) / 0.2, 0, 1), l = Math.hypot(g.nx, g.nz) || 1, dx = g.nx / l, dz = g.nz / l;
      const up = -(v.x * dx + v.z * dz);
      if (up > 0) { v.x += up * dx * k; v.z += up * dz * k; p.x += up * dx * k * dt; p.z += up * dz * k * dt; }
      p.x += dx * k * 3.5 * dt; p.z += dz * k * 3.5 * dt;
    }
  }
  return HIT;
}

// ---------------------------------------------------------------- 歩道の道のり（街区のまわり）
function routeFor(b) {
  const sw = b.sw;
  const X0 = b.x0 + sw * 0.5, X1 = b.x1 - sw * 0.5, Z0 = b.z0 + sw * 0.5, Z1 = b.z1 - sw * 0.5;
  return { b, C: [[X0, Z0], [X0, Z1], [X1, Z1], [X1, Z0]], has: [b.W, b.N, b.E, b.S], sw };
}
const INWARD = [[1, 0], [0, -1], [-1, 0], [0, 1]];
function routePoint(R, k, t, off, out) {
  const A = R.C[k], B = R.C[(k + 1) & 3];
  out.x = A[0] + (B[0] - A[0]) * t + INWARD[k][0] * off;
  out.z = A[1] + (B[1] - A[1]) * t + INWARD[k][1] * off;
  return out;
}
// 歩道をふさぐ物（駅の入口・階段）の横を通るときの、道の内がわへのずれ。じゃまがなければ off のまま
function passOff(R, k, t, d, off) {
  const A = R.C[k], B = R.C[(k + 1) & 3], dx = B[0] - A[0], dz = B[1] - A[1], l = Math.hypot(dx, dz) || 1, ux = dx / l * d, uz = dz / l * d, I = INWARD[k], x = A[0] + dx * t, z = A[1] + dz * t;
  for (const o of walkBlocks.values()) {
    const rx = o.x - x, rz = o.z - z; if (rx > 40 || rx < -40 || rz > 40 || rz < -40) continue;
    const al = rx * ux + rz * uz, la = rx * I[0] + rz * I[1], along = Math.abs(o.tx * ux + o.tz * uz) > 0.7, hl = along ? o.hs : o.ho, hw = along ? o.ho : o.hs;
    if (al < -hl - 0.8 || al > hl + 4.5 || la > hw + 3 || la < -hw - 3) continue;
    off = Math.max(off, la + hw + 0.45);
  }
  return off;
}
function sideLen(R, k) { const A = R.C[k], B = R.C[(k + 1) & 3]; return Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; }
// いまの場所にいちばん近い歩道
export function nearestRoute(x, z) {
  const c = cellInfo(Math.floor(x / G), Math.floor(z / G));
  if (!c.block || c.park) return null;
  const b = c.block;
  if (!(b.W || b.N || b.E || b.S)) return null;
  const R = routeFor(b);
  let best = null, bd = Infinity;
  for (let k = 0; k < 4; k++) {
    if (!R.has[k]) continue;
    const A = R.C[k], B = R.C[(k + 1) & 3];
    const dx = B[0] - A[0], dz = B[1] - A[1], L2 = dx * dx + dz * dz;
    const t = clamp(((x - A[0]) * dx + (z - A[1]) * dz) / L2, 0, 1);
    const px = A[0] + dx * t, pz = A[1] + dz * t, d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < bd) { bd = d; best = { R, k, t }; }
  }
  return best;
}

// 角から道路の向こうの歩道へ（dx,dz: 進む向き）。渡れなければ null
const _cx = { x: 0, z: 0 };
function crossTarget(R, cxp, czp, dx, dz) {
  const b = R.b;
  for (let st = 2; st <= 30; st += 1) {
    const x = cxp + dx * st, z = czp + dz * st;
    const c = cellInfo(Math.floor(x / G), Math.floor(z / G));
    if (!c.block) { if (c.park) return null; continue; }
    const nb = c.block;
    if (nb.x0 === b.x0 && nb.z0 === b.z0) continue;
    if (c.park || x < nb.x0 || x > nb.x1 || z < nb.z0 || z > nb.z1) continue;
    const nr = nearestRoute(x, z);
    if (!nr) return null;
    routePoint(nr.R, nr.k, nr.t, 0, _cx);
    const d = Math.hypot(_cx.x - cxp, _cx.z - czp);
    if (d < 4 || d > 32) return null;
    // ほぼまっすぐ渡れるときだけ
    if (Math.abs((_cx.x - cxp) * dz - (_cx.z - czp) * dx) > 4) return null;
    return { nr, x: _cx.x, z: _cx.z, d };
  }
  return null;
}

// ---------------------------------------------------------------- 人たち
export class Peds {
  constructor(GM) {
    this.GM = GM;
    this.list = [];
    this.drops = [];
    this.spawnT = 0;
    this.maxCiv = 30;
    const g = new THREE.BoxGeometry(0.22, 0.08, 0.12);
    this.cashMat = new THREE.MeshStandardMaterial({ color: 0x3fae5a, emissive: 0x1a6a2a, emissiveIntensity: 0.6, roughness: 0.6 });
    this.ammoMat = new THREE.MeshStandardMaterial({ color: 0xc9a23a, emissive: 0x6a4a10, emissiveIntensity: 0.6, roughness: 0.4, metalness: 0.5 });
    this.dropGeo = g;
  }

  // 新しい人
  add(o) {
    const look = o.look || (o.role === 'cop' ? copLook() : randomLook());
    if (o.role === 'gang') { look.shirt = o.boss ? 0x7a1420 : [0x1a1a1a, 0x5a1a22, 0x2a2a30][Math.floor(Math.random() * 3)]; look.pants = 0x1a1a1e; look.hair = Math.random() < 0.5 ? 3 : 2; look.capC = 0x8a1e22; }
    const pd = {
      person: makePerson(look), pos: new V(o.x, o.y ?? heightAt(o.x, o.z), o.z), vel: new V(), r: 0.3, onGround: true,
      hp: o.hp ?? (o.role === 'cop' ? 120 : o.role === 'gang' ? (o.boss ? 260 : 110) : 60),
      role: o.role || 'civ', state: o.state || 'walk', route: null, k: 0, t: 0, d: 1, off: 0,
      speed: o.speed ?? 1.15 + Math.random() * 0.45, timer: 0, threat: new V(), weapon: o.weapon || null, fireCool: 1 + Math.random(), clip: 0,
      car: o.car || null, boss: !!o.boss, home: o.home ? new V(o.home.x, 0, o.home.z) : null, far: 0, onRoad: false, roadT: 0,
      hitT: 0, deadT: 0, arrestT: 0, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0, react: Math.random() * 0.3, blind: Math.random() < 0.4, seeT: 0, sees: false, aggro: false, tag: o.tag || null,
      yaw: o.yaw ?? Math.random() * TAU,
    };
    pd.person.yaw = pd.yaw;
    if (pd.weapon) pd.person.gun = pd.weapon === 'pistol' ? 1 : 2;
    if (pd.role === 'civ' && !o.tag) {
      const r = Math.random();
      pd.jog = r < 0.07 && !o.speed;
      if (pd.jog) pd.speed = 2.7 + Math.random() * 0.7;
      pd.phoneHabit = !pd.jog && Math.random() < 0.38;
      pd.hasUmb = !pd.jog && Math.random() < 0.72;
      pd.phoneT = Math.random() * 10;
      pd.baseSpeed = pd.speed;
      if (!pd.jog && Math.random() < 0.3) pd.person.bag = [0xc9a271, 0x2a2a2e, 0xe8e2d4, 0x7a2a2a, 0x2a4a7a][Math.floor(Math.random() * 5)];
      pd.person.umbC = [0x1e2638, 0x2a2a2e, 0x8a1e22, 0x2a5a8a, 0xd8c04a, 0xe6e6ea, 0x3a6a3a][Math.floor(Math.random() * 7)];
    }
    if (o.route) { pd.route = o.route.R; pd.k = o.route.k; pd.t = o.route.t; pd.d = Math.random() < 0.5 ? 1 : -1; pd.off = (Math.random() - 0.5) * pd.route.sw * 0.5; }
    this.list.push(pd);
    return pd;
  }
  remove(pd) {
    const i = this.list.indexOf(pd); if (i >= 0) this.list.splice(i, 1);
    this.uncount(pd);
  }
  // パトカーの外にいる警官の数を減らす
  uncount(pd) { if (pd.role === 'cop' && pd.car && pd.car.cop && !pd.counted) { pd.counted = true; pd.car.cop.out = Math.max(0, pd.car.cop.out - 1); } }
  count(role) { let n = 0; for (const p of this.list) if (p.role === role && p.state !== 'dead') n++; return n; }

  // 歩道に人を出す
  trySpawn(px, pz, cam) {
    const GM = this.GM;
    for (let tries = 0; tries < 6; tries++) {
      const a = Math.random() * TAU, d = 40 + Math.random() * 110;
      const x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
      const nr = nearestRoute(x, z);
      if (!nr) continue;
      const q = routePoint(nr.R, nr.k, nr.t, passOff(nr.R, nr.k, nr.t, 1, 0), { x: 0, z: 0 });
      const dd = Math.hypot(q.x - px, q.z - pz);
      if (dd < 32) continue;
      if (this.avoid && this.avoid(q.x, q.z, 50)) continue; // オンラインのほかの人の目の前には出さない
      if (cam) { // 自分の目の前には出さない（ほかの人のまわりに出すときも）
        const dc = Math.hypot(q.x - cam.position.x, q.z - cam.position.z);
        if (dc < 32) continue;
        if (dc < 80) { cam.getWorldDirection(_a); if (((q.x - cam.position.x) * _a.x + (q.z - cam.position.z) * _a.z) / dc > 0.3) continue; }
      }
      return this.add({ x: q.x, z: q.z, route: nr });
    }
    void GM;
    return null;
  }

  // 立ち止まる（近くに歩いている人がいれば立ち話）
  toIdle(p) {
    p.state = 'idle'; p.timer = 3 + Math.random() * 7; p.mate = null;
    if (p.role !== 'civ' || p.jog) return;
    for (const q of this.list) {
      if (q === p || q.role !== 'civ' || q.state !== 'walk' || q.jog || q.tag) continue;
      if (Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) > 3.5) continue;
      p.timer = 10 + Math.random() * 14;
      q.state = 'idle'; q.timer = p.timer + Math.random() * 2; q.mate = p; p.mate = q;
      break;
    }
  }

  // 銃声・爆発など: 近くの人が逃げる
  alarm(pos, radius, fear = 1) {
    for (const p of this.list) {
      if (p.role !== 'civ' || p.state === 'dead' || p.state === 'down') continue;
      const d = Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z);
      if (d > radius) continue;
      if (p.state === 'fight' && fear < 1.5) continue;
      this.scare(p, pos, 7 + Math.random() * 6);
    }
  }
  scare(p, pos, t) {
    p.threat.copy(pos);
    if (p.state !== 'flee' && p.state !== 'cower' && Math.random() < 0.18) { p.state = 'cower'; p.timer = 2.5 + Math.random() * 3; return; }
    p.state = 'flee'; p.timer = t; p.speed = 5 + Math.random() * 1.4;
  }

  // ダメージ（dir: 飛ばす向き）
  hurt(p, dmg, { byPlayer = false, dir = null, knock = 0, head = false } = {}) {
    if (p.state === 'dead') return false;
    const GM = this.GM;
    p.hp -= dmg * (head ? 2.6 : 1);
    p.hitT = 0.25;
    if (p.hp <= 0) {
      p.state = 'dead'; p.deadT = 0; p.person.lie = Math.max(p.person.lie, 0.01); p.person.lieDir = Math.random() < 0.5 ? 1 : -1;
      p.person.aim = 0; p.person.hands = 0; p.person.crouch = 0;
      if (dir) { p.vel.x += dir.x * (2 + knock); p.vel.z += dir.z * (2 + knock); p.vel.y = Math.max(p.vel.y, 1 + knock * 0.3); p.person.lieDir = 1; p.person.yaw = Math.atan2(-dir.x, -dir.z); p.yaw = p.person.yaw; }
      // お金を落とす
      const r = Math.random();
      if (p.role === 'cop') { this.drop(p.pos, 40 + Math.floor(Math.random() * 60), 'cash'); this.drop(p.pos, 12, 'ammo'); }
      else if (p.role === 'gang') { this.drop(p.pos, (p.boss ? 400 : 60) + Math.floor(Math.random() * 120), 'cash'); if (Math.random() < 0.6) this.drop(p.pos, 20, 'ammo'); }
      else if (r < 0.7) this.drop(p.pos, 10 + Math.floor(Math.random() * 70), 'cash');
      this.uncount(p);
      if (byPlayer) GM.onPedKilled(p);
      this.alarm(p.pos, 30, 1.2);
      return true;
    }
    if (knock > 0 || (dmg > 20 && Math.random() < 0.3)) {
      p.state = 'down'; p.timer = 2 + Math.random() * 2; p.person.lieDir = 1;
      if (dir) { p.vel.x += dir.x * (1.5 + knock); p.vel.z += dir.z * (1.5 + knock); p.vel.y = Math.max(p.vel.y, 0.6 + knock * 0.3); p.person.yaw = Math.atan2(-dir.x, -dir.z); p.yaw = p.person.yaw; }
    } else if (p.role === 'civ') {
      if (byPlayer && dmg < 25 && Math.random() < 0.35 && !p.person.look.fem) { p.state = 'fight'; p.timer = 10; p.speed = 4.2; }
      else this.scare(p, byPlayer ? GM.P.pos : p.pos, 8);
    }
    if (byPlayer && (p.role === 'cop' || p.role === 'gang')) p.aggro = true;
    if (byPlayer) GM.onPedHurt(p, dmg);
    return false;
  }

  drop(pos, amount, kind) {
    const m = new THREE.Mesh(this.dropGeo, kind === 'ammo' ? this.ammoMat : this.cashMat);
    const x = pos.x + (Math.random() - 0.5) * 0.8, z = pos.z + (Math.random() - 0.5) * 0.8;
    m.position.set(x, heightAt(x, z) + 0.2, z);
    m.castShadow = true;
    this.GM.scene.add(m);
    this.drops.push({ m, amount, kind, t: 0 });
  }

  // 人どうしを少し離す
  separate() {
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.far > 50 || a.state === 'dead' || a.state === 'down') continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (b.far > 50 || b.state === 'dead' || b.state === 'down') continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
        if (d2 > 0.42 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = (0.65 - d) * 0.5;
        a.pos.x -= dx / d * push; a.pos.z -= dz / d * push; b.pos.x += dx / d * push; b.pos.z += dz / d * push;
      }
    }
  }

  // ------------------------------------------------------------ 毎フレーム
  // centers: オンラインのホストのとき、ほかの人の位置（{x, z}）。ホスト（サーバー）がみんなのまわりの人を出して動かす。
  // srvGuest: オンラインの参加者。人はホストが出すので自分では出さない
  update(dt, cars, centers = null) {
    const GM = this.GM, P = GM.P;
    const pp = P.car ? P.car.body.pos : P.pos;
    const C = centers && centers.length ? centers : null;
    // 出す・消す
    const wantAt = (x, z) => Math.round(this.maxCiv * (this.civK ?? 1) * (this.srvK ?? 1) * clamp((groundInfo(x, z, false).u - 0.25) / 0.55, 0.08, 1) * (GM.night > 0.6 ? 0.55 : 1) * (GM.weather.rain > 0.5 ? 0.6 : 1));
    this.spawnT -= dt;
    let total = 0;
    if (!this.srvGuest) {
      // 中心（自分・ほかの人）ごとに、まわり 150m の人数が目標より少ないところへ出す
      let best = null, need = 0;
      const one = (x, z, w, cam) => {
        total += w;
        let have = 0; for (const p of this.list) if (p.role === 'civ' && (p.pos.x - x) ** 2 + (p.pos.z - z) ** 2 < 150 * 150) have++;
        if (w - have > need) { need = w - have; best = { x, z, cam }; }
      };
      one(pp.x, pp.z, wantAt(pp.x, pp.z) - (this.netCount || 0), GM.camera); // オンライン: ほかの人の画面から来ている人の分だけ減らす
      if (C) for (const c of C) one(c.x, c.z, wantAt(c.x, c.z), GM.camera);
      if (this.spawnT <= 0 && best) { this.trySpawn(best.x, best.z, best.cam); this.spawnT = 0.05; }
    }
    for (const p of [...this.list]) {
      p.far = Math.hypot(p.pos.x - pp.x, p.pos.z - pp.z);
      let fa = p.far; if (C) for (const c of C) { const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z); if (d < fa) fa = d; }
      p.farAny = fa; // だれかからの距離（消す・動かし方を決める）。p.far は自分からの距離（描く・照準）
      if (p.tag) { if (p.far > 900) this.remove(p); continue; }
      if ((p.state === 'dead' && (p.deadT > 40 || fa > 120)) || fa > (p.role === 'civ' ? 190 : 320)) this.remove(p);
    }
    if (!this.srvGuest && this.count('civ') > total + 12) {
      let far = null; for (const p of this.list) if (p.role === 'civ' && p.farAny > 90 && (!far || p.farAny > far.farAny)) far = p;
      if (far) this.remove(far);
    }
    // 照準を向けられている人
    const aimRay = P.aim && !P.car && P.weapon !== 'fist' ? GM.aimRay : null;
    this.navBudget = 2; // 1 フレームに道すじを考える人数
    this._cars = cars;
    for (const p of this.list) this.think(p, dt, cars, aimRay);
    this.separate();
    // 落ちているお金
    for (const d of [...this.drops]) {
      d.t += dt;
      d.m.rotation.y += dt * 2;
      d.m.position.y += Math.sin(d.t * 3) * 0.002;
      const dx = d.m.position.x - pp.x, dz = d.m.position.z - pp.z, dist2 = dx * dx + dz * dz;
      if (dist2 < (P.car ? 6.5 : 1.4)) { GM.pickup(d.kind, d.amount, d.m.position); if (d.nk && GM.net) GM.net.sync.dropTaken(d); this.killDrop(d); }
      else if (d.t > 70 || dist2 > 250 * 250) this.killDrop(d);
    }
  }
  // 目的地があるとき: まっすぐ行けるならそのまま、行けなければ道すじを考えてその点へ
  routeTo(p, want, dt) {
    const tx = want.x, tz = want.z, d = Math.hypot(tx - p.pos.x, tz - p.pos.z);
    if (d < 2) { p.pnav = null; return want; }
    const civ = p.role === 'civ';
    // 近くの止まっている車（自分が乗る車へ行くときは除く）
    navCars = [];
    for (const c of this._cars || []) {
      const b = c.body;
      if (c.speed > 2 || c === p.car || Math.abs(b.pos.x - p.pos.x) > 50 || Math.abs(b.pos.z - p.pos.z) > 50) continue;
      if (Math.hypot(b.pos.x - tx, b.pos.z - tz) < 2) continue;
      const g = c.spec.geo;
      navCars.push({ x: b.pos.x, z: b.pos.z, ax: b.ax[0].x, az: b.ax[0].z, fx: b.ax[2].x, fz: b.ax[2].z, hx: g.W / 2, hz: g.L / 2 });
    }
    let R = p.pnav;
    if (!R) R = p.pnav = { pts: null, i: 0, tx, tz, chk: 0, best: 1e9, stuck: 0 };
    R.chk -= dt;
    const moved = Math.hypot(R.tx - tx, R.tz - tz) > 3;
    if (R.chk <= 0 || moved) {
      R.chk = 0.6 + Math.random() * 0.3;
      if (d < NAV_SPAN && navLineClear(this.GM.chunks, p.pos.x, p.pos.z, tx, tz, civ)) { R.pts = null; R.tx = tx; R.tz = tz; return want; }
      if ((!R.pts || moved || R.stuck > 2.5) && this.navBudget > 0) {
        this.navBudget--;
        R.pts = navPlan(this.GM.chunks, p.pos.x, p.pos.z, tx, tz, civ); R.i = 0; R.tx = tx; R.tz = tz; R.stuck = 0; R.best = 1e9;
      }
    }
    if (!R.pts) return want;
    let q = R.pts[R.i];
    while (q && Math.hypot(q.x - p.pos.x, q.z - p.pos.z) < 0.7 && R.i < R.pts.length - 1) q = R.pts[++R.i];
    if (!q) return want;
    // 進まなくなったら考え直す
    const dq = Math.hypot(q.x - p.pos.x, q.z - p.pos.z);
    if (dq < R.best - 0.3) { R.best = dq; R.stuck = 0; } else R.stuck += dt;
    if (R.i === R.pts.length - 1 && dq < 0.7) { R.pts = null; R.chk = 0; return want; } // 途中の点に着いた: 次を考える
    if (R.i !== R._li) { R._li = R.i; R.best = 1e9; }
    return _nav.set(q.x, 0, q.z);
  }
  killDrop(d) { this.GM.scene.remove(d.m); const i = this.drops.indexOf(d); if (i >= 0) this.drops.splice(i, 1); }

  think(p, dt, cars, aimRay) {
    const GM = this.GM, P = GM.P, ps = p.person;
    ps.punch = Math.max(0, ps.punch - dt * 3);
    p.hitT = Math.max(0, p.hitT - dt);
    // 遠い人はかんたんに
    const near = p.far < 70 || p.netNear; // netNear: オンラインのほかの人の近く
    let want = null, spd = 0; // 目標の向き（x,z）と速さ
    const tp = P.car ? P.car.body.pos : P.pos;
    switch (p.state) {
      case 'walk': {
        if (!p.route) { const nr = nearestRoute(p.pos.x, p.pos.z); if (nr) { p.route = nr.R; p.k = nr.k; p.t = nr.t; p.off = (Math.random() - 0.5) * nr.R.sw * 0.5; } else { p.state = 'idle'; p.timer = 30; break; } }
        const R = p.route, L = sideLen(R, p.k);
        p.t += p.d * p.speed * dt / L;
        if (p.t > 1 || p.t < 0) {
          // 角に着いた: ときどき道路を渡って向かいの街区へ
          const end = p.t > 1, A = R.C[p.k], B = R.C[(p.k + 1) & 3];
          let dx = B[0] - A[0], dz = B[1] - A[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          if (!end) { dx = -dx; dz = -dz; }
          const cp = end ? B : A;
          const ct = p.role === 'civ' && near && Math.random() < 0.45 ? crossTarget(R, cp[0], cp[1], dx, dz) : null;
          if (ct) {
            p.t = end ? 1 : 0;
            p.cross = { x: ct.x, z: ct.z, sx: cp[0], sz: cp[1], dx, dz, nr: ct.nr, cx: Math.round(cp[0] / G + dx * 0.3), cz: Math.round(cp[1] / G + dz * 0.3) };
            p.cross.sig = nodeSignalized(p.cross.cx, p.cross.cz);
            p.state = 'wait'; p.timer = 40;
          } else if (end) {
            const nk = (p.k + 1) & 3;
            if (R.has[nk]) { p.k = nk; p.t = 0; } else { p.d = -1; p.t = 1; }
            if (Math.random() < 0.1) this.toIdle(p);
          } else {
            const pk = (p.k + 3) & 3;
            if (R.has[pk]) { p.k = pk; p.t = 1; } else { p.d = 1; p.t = 0; }
          }
        }
        if (near) { // 物に引っかかって道のりだけ先へ進まないように。進めないときは引き返す
          const A = R.C[p.k], B = R.C[(p.k + 1) & 3], at = ((p.pos.x - A[0]) * (B[0] - A[0]) + (p.pos.z - A[1]) * (B[1] - A[1])) / (L * L);
          if ((p.t - at) * p.d * L > 1.5) { p.t = clamp(at + p.d * 1.5 / L, 0, 1); p.jamT = (p.jamT || 0) + dt; if (p.jamT > 2.5) { p.jamT = 0; p.d = -p.d; p.t = clamp(at, 0, 1); p.off = (Math.random() - 0.5) * R.sw * 0.5; } }
          else if (p.jamT) p.jamT = Math.max(0, p.jamT - dt * 2);
        }
        routePoint(R, p.k, clamp(p.t + p.d * 1.2 / L, 0, 1), passOff(R, p.k, clamp(p.t, 0, 1), p.d, p.off), _b);
        want = _b; spd = p.speed;
        // 車がこちらに来たらよける: ぶつかる 0.25〜0.55 秒前まで気にしない（4 割の人とスマホを見ている人は気づかない）。よけるのは横へ数歩
        if (!p.blind && !p.phoneOn) for (const c of cars) {
          if (c.speed < 4) continue;
          const b = c.body; const rx = p.pos.x - b.pos.x, rz = p.pos.z - b.pos.z;
          if (rx * rx + rz * rz > 900) continue;
          const along = (rx * b.v.x + rz * b.v.z) / c.speed;
          if (along < 1 || along > c.speed * (0.25 + (p.react || 0.15)) + 0.6) continue;
          const sd = (rx * b.v.z - rz * b.v.x) / c.speed;
          if (Math.abs(sd) > 1.3) continue;
          // 車の進む向きに対して横（自分がいる側）へ
          const sg = sd >= 0 ? 1 : -1;
          p.dodge = { x: (b.v.z / c.speed) * sg, z: (-b.v.x / c.speed) * sg };
          // 速い車がすぐそこ: 一部の人は驚いてしばらく逃げる
          if (c.speed > 16 && along < c.speed * 0.6 && Math.random() < 0.25) { p.state = 'flee'; p.threat.set(b.pos.x, 0, b.pos.z); p.timer = 1.5 + Math.random(); p.speed = 5; }
          else { p.state = 'dodge'; p.timer = 0.5 + Math.random() * 0.3; }
          break;
        }
        // 照準を向けられたら手を上げる
        if (aimRay && p.role === 'civ' && p.far < 22 && this.aimedAt(p, aimRay)) { p.state = 'hands'; p.timer = 1; }
        break;
      }
      case 'wait': { // 横断歩道の前で待つ
        const c = p.cross; if (!c) { p.state = 'walk'; break; }
        want = _b.set(c.sx + c.dx * 0.6, 0, c.sz + c.dz * 0.6); spd = 1.0;
        if (Math.hypot(want.x - p.pos.x, want.z - p.pos.z) < 0.5) { want = null; p.yaw = angTo(p.yaw, Math.atan2(c.dx, c.dz), 1 - Math.exp(-6 * dt)); }
        p.timer -= dt;
        let go;
        if (c.sig) {
          // 進む向きと同じ向きの車が青なら渡る（横切る車は赤）
          const ax = Math.abs(c.dz) > Math.abs(c.dx) ? 0 : 1;
          const tt = GM.time, st = signalState(c.cx, c.cz, tt, ax), st2 = signalState(c.cx, c.cz, tt + 5, ax);
          go = st === 0 && st2 === 0;
        } else {
          // 信号がない: 近づく車がいなければ
          go = true;
          for (const car of cars) {
            const b = car.body, rx = c.sx + c.dx * 6 - b.pos.x, rz = c.sz + c.dz * 6 - b.pos.z, dd = Math.hypot(rx, rz);
            if (dd < 9 || (dd < 45 && car.speed > 2 && (rx * b.v.x + rz * b.v.z) > 0)) { go = false; break; }
          }
        }
        if ((go && Math.random() < dt * 3) || p.timer <= 0) { p.state = 'cross'; p.timer = 25; }
        if (aimRay && p.far < 22 && this.aimedAt(p, aimRay)) { p.state = 'hands'; p.timer = 1; p.cross = null; }
        break;
      }
      case 'cross': {
        const c = p.cross; if (!c) { p.state = 'walk'; break; }
        want = _b.set(c.x, 0, c.z); spd = Math.max(p.speed, 1.35) * 1.1;
        p.timer -= dt;
        if (Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 0.9 || p.timer <= 0) {
          const nr = c.nr, A = nr.R.C[nr.k], B = nr.R.C[(nr.k + 1) & 3];
          const dot = (B[0] - A[0]) * c.dx + (B[1] - A[1]) * c.dz;
          p.route = nr.R; p.k = nr.k; p.t = nr.t; p.d = Math.abs(dot) > 1 ? Math.sign(dot) : (Math.random() < 0.5 ? 1 : -1);
          p.off = (Math.random() - 0.5) * nr.R.sw * 0.5;
          p.cross = null; p.state = 'walk';
        }
        // 車が突っこんでくる: 走って逃げる
        for (const car of cars) {
          if (car.speed < 6) continue;
          const b = car.body, rx = p.pos.x - b.pos.x, rz = p.pos.z - b.pos.z;
          const along = (rx * b.v.x + rz * b.v.z) / car.speed;
          if (along > 0 && along < car.speed * 0.9 + 3 && Math.abs((rx * b.v.z - rz * b.v.x) / car.speed) < 2) { spd = 5; break; }
        }
        break;
      }
      case 'idle':
        p.timer -= dt;
        if (p.timer <= 0) { p.state = 'walk'; p.mate = null; }
        else if (p.mate) {
          const m = p.mate;
          if (m.state !== 'idle' || m.mate !== p) p.mate = null;
          else p.yaw = angTo(p.yaw, Math.atan2(m.pos.x - p.pos.x, m.pos.z - p.pos.z), 1 - Math.exp(-5 * dt));
        }
        if (aimRay && p.role === 'civ' && p.far < 22 && this.aimedAt(p, aimRay)) { p.state = 'hands'; p.timer = 1; }
        break;
      case 'hands':
        ps.hands = Math.min(1, ps.hands + dt * 4);
        if (aimRay && this.aimedAt(p, aimRay)) p.timer = Math.min(p.timer + dt, 4); else p.timer -= dt * 2;
        if (p.timer > 3.5 || p.timer <= 0) { ps.hands = 0; this.scare(p, P.pos, 9); }
        p.yaw = Math.atan2(P.pos.x - p.pos.x, P.pos.z - p.pos.z);
        break;
      case 'cower':
        ps.crouch = Math.min(1, ps.crouch + dt * 4); ps.hands = Math.min(0.7, ps.hands + dt * 3);
        p.timer -= dt;
        if (p.timer <= 0) { ps.crouch = 0; ps.hands = 0; p.state = 'flee'; p.timer = 7; p.speed = 5.5; }
        break;
      case 'dodge': { // 車をよけて横へ（終わったら元の道に戻る）
        p.timer -= dt;
        const d = p.dodge || { x: 0, z: 0 };
        want = _b.set(p.pos.x + d.x * 3, 0, p.pos.z + d.z * 3); spd = 3.2;
        if (p.timer <= 0) p.state = 'walk';
        break;
      }
      case 'flee': {
        p.timer -= dt;
        _b.set(p.pos.x + (p.pos.x - p.threat.x), 0, p.pos.z + (p.pos.z - p.threat.z));
        // 逃げる向きに少しゆらぎ
        const a = Math.atan2(_b.x - p.pos.x, _b.z - p.pos.z) + Math.sin(p.timer * 1.3 + p.strafe) * 0.5;
        _b.set(p.pos.x + Math.sin(a) * 5, 0, p.pos.z + Math.cos(a) * 5);
        want = _b; spd = p.speed;
        if (p.timer <= 0) { p.state = 'walk'; p.route = null; p.speed = 1.15 + Math.random() * 0.45; }
        break;
      }
      case 'fight': {
        p.timer -= dt;
        const d = Math.hypot(tp.x - p.pos.x, tp.z - p.pos.z), dyF = Math.abs(tp.y - p.pos.y);
        if (P.car || P.mech || P.dead || p.timer <= 0) { p.state = 'walk'; p.route = null; p.speed = 1.3; break; }
        // 高さがちがう（歩道橋の上と下など）: 上り下りして近づく
        if (d > 1.1 || dyF > 1.2) { p._want = tp; want = tp; spd = 4; }
        else { p.yaw = Math.atan2(tp.x - p.pos.x, tp.z - p.pos.z); p.fireCool -= dt; if (p.fireCool <= 0) { p.fireCool = 0.9; ps.punch = 1; setTimeout(() => { if (p.state === 'fight' && Math.hypot(P.pos.x - p.pos.x, P.pos.z - p.pos.z) < 1.5 && Math.abs(P.pos.y - p.pos.y) < 1.3) GM.damagePlayer(5 + Math.random() * 4, { from: p.pos }); }, 160); } }
        break;
      }
      case 'down':
        p.timer -= dt;
        if (p.timer <= 0 && p.onGround) { p.state = p.role === 'civ' ? 'flee' : 'walk'; p.timer = 6; p.speed = 5; if (p.role === 'civ') p.threat.copy(tp); }
        break;
      case 'dead':
        p.deadT += dt;
        break;
      case 'mark': want = p.goal; spd = Math.hypot(p.goal.x - p.pos.x, p.goal.z - p.pos.z) < 0.6 ? 0 : p.speed; break; // 狙撃の仕事の標的（heavyjobs.js）
      case 'hail': // タクシーを待つ人
        ps.hands = 0.5 + Math.sin(performance.now() * 0.006) * 0.2;
        p.yaw = Math.atan2(tp.x - p.pos.x, tp.z - p.pos.z);
        break;
      case 'goto': // 指定の場所へ（車に戻るなど）
        if (p.home) { want = _b.set(p.home.x, 0, p.home.z); spd = p.speed; if (Math.hypot(p.home.x - p.pos.x, p.home.z - p.pos.z) < 1.4) { if (p.onArrive) p.onArrive(p); else p.state = 'idle'; } }
        break;
      case 'armed':
        this.armed(p, dt, tp);
        want = p._want; spd = p._spd;
        break;
      default: break;
    }
    // 日常の動き（スマホ・傘・立ち話・プレイヤーを見る）
    if (p.role === 'civ' && near) {
      const calm = p.state === 'walk' || p.state === 'idle' || p.state === 'wait' || p.state === 'cross';
      const rain = GM.weather.rain > 0.25;
      let ph = 0;
      if (p.phoneHabit && calm && p.state !== 'cross') {
        p.phoneT -= dt; if (p.phoneT <= 0) { p.phoneOn = !p.phoneOn; p.phoneT = p.phoneOn ? 6 + Math.random() * 14 : 8 + Math.random() * 18; }
        ph = (p.phoneOn || p.state === 'wait' || (p.state === 'idle' && !p.mate)) ? 1 : 0;
      }
      ps.phone = damp(ps.phone || 0, ph, 6, dt);
      ps.umb = damp(ps.umb || 0, rain && p.hasUmb && calm ? 1 : 0, 3, dt);
      ps.talk = damp(ps.talk || 0, p.state === 'idle' && p.mate ? 1 : 0, 3, dt);
      if (p.state === 'walk' && !p.jog) p.speed = p.baseSpeed * (ps.phone > 0.5 ? 0.8 : 1) * (rain && !p.hasUmb ? 1.7 : 1);
      // 近くを通るプレイヤーをちらっと見る
      let ly = 0;
      if (calm && !P.car && p.far < 5 && !ps.phone) {
        const a = Math.atan2(P.pos.x - p.pos.x, P.pos.z - p.pos.z) - p.yaw, da = Math.atan2(Math.sin(a), Math.cos(a));
        if (Math.abs(da) < 1.6) ly = clamp(da, -1, 1);
      }
      ps.lookY = damp(ps.lookY || 0, ly, 4, dt);
    } else if (p.role === 'civ') { ps.phone = 0; ps.umb = 0; ps.talk = 0; }
    if (p.state !== 'wait' && p.state !== 'cross' && p.cross && p.state !== 'walk') p.cross = null;
    // 降参のポーズを戻す
    if (p.state !== 'hands' && p.state !== 'cower' && p.state !== 'hail' && p.state !== 'treat') ps.hands = Math.max(0, ps.hands - dt * 3);
    if (p.state !== 'cower' && p.state !== 'treat') ps.crouch = Math.max(0, ps.crouch - dt * 3);
    // 倒れる・起きる
    const lying = p.state === 'down' || p.state === 'dead' || p.state === 'carried';
    ps.lie = clamp(ps.lie + (lying ? dt * 3.5 : -dt * 1.6), 0, 1);
    // 動き
    const ground = p.onGround;
    if (want && !lying && p.far < 120 && (p.state === 'goto' || (p._want && want === p._want))) {
      // 歩道橋・展望台の上り下り: 上にいる相手へは階段を通って行く
      const ws = p.state !== 'goto' ? walkwayStep(p.pos, want) : null;
      if (ws && ws.on) want = _wsT.set(ws.x, 0, ws.z);
      else want = this.routeTo(p, ws ? _wsT.set(ws.x, 0, ws.z) : want, dt);
    }
    if (want && !lying) {
      const dx = want.x - p.pos.x, dz = want.z - p.pos.z, l = Math.hypot(dx, dz);
      const tvx = l > 0.05 ? dx / l * spd : 0, tvz = l > 0.05 ? dz / l * spd : 0;
      const k = ground ? 1 - Math.exp(-10 * dt) : 1 - Math.exp(-1 * dt);
      p.vel.x += (tvx - p.vel.x) * k; p.vel.z += (tvz - p.vel.z) * k;
      if (l > 0.05 && spd > 0.2) p.yaw = angTo(p.yaw, Math.atan2(dx, dz), 1 - Math.exp(-8 * dt));
    } else if (ground) { const k = 1 - Math.exp(-(lying ? 3 : 12) * dt); p.vel.x -= p.vel.x * k; p.vel.z -= p.vel.z * k; }
    if (p.state === 'carry' || p.state === 'carried') {
      // 担架（救急車）: 位置は ambulance.js が決める
    } else if (near || !p.onGround || lying || p.vel.y !== 0) {
      const hit = moveHuman(GM.chunks, p, dt, p.far < 40 || p.netNear ? cars : null);
      if (hit.car && hit.speed > 3.2) this.runOver(p, hit);
      else if (hit.ms && hit.speed > 6 && p.state !== 'dead' && p.state !== 'down') { p.vel.x += hit.nx * 5; p.vel.z += hit.nz * 5; p.vel.y = 2.5; this.hurt(p, 20, { byPlayer: hit.ms === GM.P.mech, dir: _a.set(hit.nx, 0, hit.nz), knock: 0 }); if (p.state !== 'dead') { p.state = 'down'; p.timer = 3; } }
    } else {
      p.pos.x += p.vel.x * dt; p.pos.z += p.vel.z * dt;
      p.roadT -= dt; if (p.roadT <= 0) { p.roadT = 0.5 + Math.random() * 0.3; p.pos.y = heightAt(p.pos.x, p.pos.z); }
    }
    // 道路の上にいるか（車が止まるため）
    p.roadT -= dt;
    if (near && p.roadT <= 0) { p.roadT = 0.4 + Math.random() * 0.2; p.onRoad = groundInfo(p.pos.x, p.pos.z, false).onRoad; }
    // 見た目
    ps.x = p.pos.x; ps.y = p.pos.y; ps.z = p.pos.z; ps.yaw = p.yaw;
    ps.speed = lying ? 0 : Math.hypot(p.vel.x, p.vel.z);
    ps.air = p.onGround || lying ? 0 : 1;
    stepAnim(ps, dt);
  }

  // 車にはねられた
  runOver(p, hit) {
    if (p.state === 'dead' && p.vel.y > 0) return;
    const c = hit.car, sp = hit.speed;
    const dir = _a.set(hit.nx, 0, hit.nz);
    p.vel.x = c.body.v.x * 0.75 + hit.nx * sp * 0.25; p.vel.z = c.body.v.z * 0.75 + hit.nz * sp * 0.25; p.vel.y = 1.2 + sp * 0.12;
    const byPlayer = c === this.GM.P.car;
    this.GM.audio && this.GM.thud(p.pos, sp);
    if (p.state === 'dead') return;
    this.hurt(p, (sp - 2.5) * 11, { byPlayer, dir, knock: 0 });
    if (p.state !== 'dead') { p.state = 'down'; p.timer = 2.5 + Math.random() * 2; }
    if (byPlayer) this.GM.crime(p.state === 'dead' ? 0 : 0.6, p.pos, 'car');
    // 車も少しだけ減速
    c.body.v.multiplyScalar(0.985);
  }

  aimedAt(p, ray) {
    const ox = p.pos.x - ray.o.x, oz = p.pos.z - ray.o.z;
    const t = ox * ray.d.x + oz * ray.d.z;
    if (t < 0) return false;
    const px = ray.o.x + ray.d.x * t, pz = ray.o.z + ray.d.z * t;
    return (px - p.pos.x) ** 2 + (pz - p.pos.z) ** 2 < 1.2;
  }

  // ------------------------------------------------------------ 武器を持つ人（警官・ギャング）
  armed(p, dt, tp) {
    const GM = this.GM, P = GM.P, ps = p.person;
    p._want = null; p._spd = 0;
    const lvl = GM.police.level;
    const hostile = p.role === 'gang' ? (p.aggro || p.far < 38) : lvl > 0;
    const d = Math.hypot(tp.x - p.pos.x, tp.z - p.pos.z);
    // 見えるか（ときどき調べる）
    p.seeT -= dt;
    if (p.seeT <= 0) {
      p.seeT = 0.3 + Math.random() * 0.2;
      p.sees = d < 75 && !P.dead && GM.lineClear(p.pos.x, p.pos.y + 1.5, p.pos.z, tp.x, tp.y + 1.3, tp.z);
      if (p.sees && p.role === 'cop') GM.police.spotted();
    }
    if (!hostile) {
      ps.aim = Math.max(0, ps.aim - dt * 3);
      if (p.role === 'cop') {
        // 手配がとけた: 車に戻る
        if (p.car && !p.car.exploded && GM.police.cars.includes(p.car)) { p._want = p.car.body.pos; p._spd = 2.2; if (Math.hypot(p.car.body.pos.x - p.pos.x, p.car.body.pos.z - p.pos.z) < 3) { this.remove(p); GM.police.boarded(p); } }
        else if (p.far > 60) this.remove(p);
      }
      return;
    }
    p.yawT = Math.atan2(tp.x - p.pos.x, tp.z - p.pos.z);
    // 警官: 手配 1 で歩いていれば捕まえに来る
    const arrest = p.role === 'cop' && lvl <= 1 && !(P.aim && P.weapon !== 'fist') && !P.shotCop;
    if (arrest) {
      ps.aim = Math.max(0, ps.aim - dt * 3);
      if (P.car && P.car.speed > 3) {
        // 車で逃げた: 自分の車に戻る
        if (d > 25 && p.car && GM.police.cars.includes(p.car)) { p._want = p.car.body.pos; p._spd = 5; if (Math.hypot(p.car.body.pos.x - p.pos.x, p.car.body.pos.z - p.pos.z) < 3) { this.remove(p); GM.police.boarded(p); } return; }
      }
      // 逮捕は同じ高さの床にいるときだけ（歩道橋の上と下の道では捕まらない。上り下りして近づく）
      const dyA = Math.abs(tp.y - p.pos.y);
      if (d > 1.3 || dyA > 1.2) { p._want = tp; p._spd = d > 6 || dyA > 1.2 ? 5.6 : 3; }
      else { p.yaw = p.yawT; if (!P.car || P.car.speed < 1) { p.arrestT += dt; if (p.arrestT > 1.3) GM.busted(); } }
      if (d > 2 || dyA > 1.2) p.arrestT = Math.max(0, p.arrestT - dt);
      return;
    }
    // 撃ち合い
    const range = p.role === 'cop' ? 34 : 30;
    if (P.car && P.car.speed > 6 && d > 28 && p.role === 'cop' && p.car && GM.police.cars.includes(p.car)) {
      // 車で逃げた: 戻って追いかける
      p._want = p.car.body.pos; p._spd = 5.5; ps.aim = 0;
      if (Math.hypot(p.car.body.pos.x - p.pos.x, p.car.body.pos.z - p.pos.z) < 3) { this.remove(p); GM.police.boarded(p); }
      return;
    }
    if (!p.sees || d > range) {
      ps.aim = Math.max(0, ps.aim - dt * 2);
      p._want = tp; p._spd = 5.4;
      return;
    }
    // 見えている: 構えて撃つ。ときどき横に動く
    ps.aim = Math.min(1, ps.aim + dt * 4);
    ps.aimPitch = Math.atan2((tp.y + 1.1) - (p.pos.y + 1.4), d) * -1;
    p.yaw = angTo(p.yaw, p.yawT, 1 - Math.exp(-10 * dt));
    p.strafeT -= dt;
    if (p.strafeT <= 0) { p.strafeT = 1 + Math.random() * 2; p.strafe = Math.random() < 0.5 ? -1 : Math.random() < 0.5 ? 1 : 0; }
    const want = d > 18 ? 1 : d < 8 ? -1 : 0;
    const fx = Math.sin(p.yawT), fz = Math.cos(p.yawT);
    _b.set(p.pos.x + fx * want * 3 + fz * p.strafe * 3, 0, p.pos.z + fz * want * 3 - fx * p.strafe * 3);
    p._want = _b; p._spd = want === 0 && p.strafe === 0 ? 0 : 1.8;
    p.fireCool -= dt;
    if (p.fireCool <= 0 && ps.aim > 0.8 && !GM.playerDown(false)) {
      const w = p.weapon || 'pistol';
      const burst = w === 'smg' || w === 'rifle';
      p.fireCool = (w === 'pistol' ? 0.7 : w === 'shotgun' ? 1.3 : 0.16) * (0.8 + Math.random() * 0.6);
      if (burst) { p.clip = (p.clip || 0) + 1; if (p.clip > 5) { p.clip = 0; p.fireCool = 1.2 + Math.random(); } }
      GM.arms.npcFire(p, w);
    }
  }
}
