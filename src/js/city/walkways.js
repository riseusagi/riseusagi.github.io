// 高さのある歩ける構造物: 歩道橋（広い道をまたぐ）と公園の展望台。
// 形は座標から決まる（読みこみに関係なく、床の高さ・道すじをいつでも出せる）。
// 床は world.js の floorHooks（人だけ）。橋げた・階段の下・柱・手すりは当たり箱（チャンクの statics）。
import { G, ROADS, CURB, cellInfo, smoothHeightAt, roadHeight, urban, lineOffset, groundHoles, pondAt, floorHooks } from './world.js';
import { hash01 } from './noise.js';
import { hwyNear } from './hwy.js';

const STEP = 0.55;              // 階段の傾き（高さ / 長さ）
const NO_LINES = new Set([0, -72, 108, -108, 120]); // 地下鉄の入口・高架の駅がある通りには作らない
const owned = new Map();        // セル → そのセルが持つ構造物
const near = new Map();         // セル → そのセルにかかる構造物（自分＋西・南の隣が持つもの）
const ckey = (cx, cz) => (cx + 1e6) * 2e6 + (cz + 1e6);
const sideH = (x, z) => smoothHeightAt(x, z) + CURB;

// 部品: flat { x0, x1, z0, z1, y } / ramp { x0, x1, z0, z1, ax: 'x'|'z', ya（小さい側の高さ）, yb（大きい側） }
function surf(p, x, z) {
  if (p.ramp) {
    const t = p.ax === 'x' ? (x - p.x0) / (p.x1 - p.x0) : (z - p.z0) / (p.z1 - p.z0);
    return p.ya + (p.yb - p.ya) * Math.min(1, Math.max(0, t));
  }
  return p.y;
}
const inside = (p, x, z, m = 0) => x > p.x0 - m && x < p.x1 + m && z > p.z0 - m && z < p.z1 + m;

// (u: 道を横切る向き, v: 道にそう向き) → 世界の x, z
function mapper(a) {
  return a === 0 ? (u, v) => [u, v] : (u, v) => [v, u];
}
function rectUV(a, u0, u1, v0, v1) {
  return a === 0 ? { x0: Math.min(u0, u1), x1: Math.max(u0, u1), z0: Math.min(v0, v1), z1: Math.max(v0, v1) }
    : { x0: Math.min(v0, v1), x1: Math.max(v0, v1), z0: Math.min(u0, u1), z1: Math.max(u0, u1) };
}

// ---------------------------------------------------------------- 歩道橋
// a=0: x = cx*G の道（セルの西の辺）、a=1: z = cz*G の道（南の辺）。持ち主は道の東（北）側のセル
function overpass(cx, cz, a, info) {
  const b = info.block;
  const cls = a === 0 ? b.cl.W : b.cl.S;
  const i = a === 0 ? cx : cz, k = a === 0 ? cz : cx;
  if (!(a === 0 ? b.W : b.S) || cls > 2 || NO_LINES.has(i)) return null;
  const prob = cls === 0 ? 0.5 : cls === 1 ? 0.38 : info.type === 3 ? 0.14 : 0;
  if (hash01(cx, cz, 930 + a) >= prob) return null;
  const nb = a === 0 ? cellInfo(cx - 1, cz) : cellInfo(cx, cz - 1);
  if (!nb.block || nb.type < 2 || !(a === 0 ? nb.block.E : nb.block.N)) return null;
  const vm = k * G + G / 2;
  for (const dv of [-25, 0, 25]) if (lineOffset(a, i, vm + dv) !== 0) return null;
  const hw = ROADS[cls].hw, uc = i * G, swE = b.sw, swW = nb.block.sw;
  const SW = 1.5; // 階段の幅
  const uE = uc + hw + swE - 0.95, uW = uc - hw - swW + 0.95;
  const M = mapper(a);
  const H = (u, v) => { const [x, z] = M(u, v); return sideH(x, z); };
  const [rx, rz] = M(uc, vm);
  if (hwyNear(rx, rz, 28)) return null; // 高速道路の下
  const Yd = Math.max(H(uE, vm), H(uW, vm), roadHeight(rx, rz) + 0.03) + 5.6;
  const dh = 1.25; // 橋げたの幅の半分
  const LE = (Yd - H(uE, vm + 11)) / STEP, LW = (Yd - H(uW, vm - 11)) / STEP;
  const gE = H(uE, vm + dh + LE), gW = H(uW, vm - dh - LW);
  const pieces = [];
  // 橋げた
  pieces.push({ ...rectUV(a, uW - SW / 2, uE + SW / 2, vm - dh, vm + dh), y: Yd });
  // 東（持ち主側）の階段: +v へ下りる。西の階段: -v へ下りる
  const rE = rectUV(a, uE - SW / 2, uE + SW / 2, vm + dh, vm + dh + LE);
  pieces.push({ ...rE, ramp: true, ax: a === 0 ? 'z' : 'x', ya: Yd, yb: gE });
  const rW = rectUV(a, uW - SW / 2, uW + SW / 2, vm - dh - LW, vm - dh);
  pieces.push({ ...rW, ramp: true, ax: a === 0 ? 'z' : 'x', ya: gW, yb: Yd });
  const P = (u, v, y) => { const [x, z] = M(u, v); return { x, z, y }; };
  // 道すじ: 東の下 → 東の上 → 橋の上 → 西の上 → 西の下（両はしは階段の少し外の地面）
  const spine = [P(uE, vm + dh + LE + 0.8, gE), P(uE, vm + dh + LE - 0.4, gE + 0.2), P(uE, vm + dh - 0.3, Yd), P(uE, vm, Yd), P(uW, vm, Yd), P(uW, vm - dh + 0.3, Yd), P(uW, vm - dh - LW + 0.4, gW + 0.2), P(uW, vm - dh - LW - 0.8, gW)];
  const w = { kind: 'bridge', a, cx, cz, uc, hw, uE, uW, vm, dh, SW, LE, LW, Yd, gE, gW, pieces, spine, ends: [0, spine.length - 1] };
  bbox(w);
  if (groundHoles.some((h) => h.x1 > w.x0 - 2 && h.x0 < w.x1 + 2 && h.z1 > w.z0 - 2 && h.z0 < w.z1 + 2)) return null;
  return w;
}

// ---------------------------------------------------------------- 公園の展望台
function lookout(cx, cz, info) {
  if (!info.park || hash01(cx, cz, 940) > 0.6) return null;
  const b = info.block, sw = b.sw;
  const ir = { x0: b.x0 + (b.W ? sw : 0) + 0.5, x1: b.x1 - (b.E ? sw : 0) - 0.5, z0: b.z0 + (b.S ? sw : 0) + 0.5, z1: b.z1 - (b.N ? sw : 0) - 0.5 };
  if (ir.x1 - ir.x0 < 40 || ir.z1 - ir.z0 < 40) return null;
  const pond = pondAt(cx, cz);
  // 池からいちばん遠い角（池がなければランダム）
  let best = null, bd = -1;
  const corners = [[ir.x0, ir.z0, 1, 1], [ir.x1, ir.z0, -1, 1], [ir.x0, ir.z1, 1, -1], [ir.x1, ir.z1, -1, -1]];
  corners.forEach((c, n) => { const d = pond ? Math.hypot(c[0] - pond.x, c[1] - pond.z) : hash01(cx, cz, 941 + n); if (d > bd) { bd = d; best = c; } });
  const [qx, qz, sx, sz] = best;
  const hs = 3.5, px = qx + sx * (hs + 3), pz = qz + sz * (hs + 3);
  const g = sideH(px, pz);
  const Y = g + 5.2;
  const pieces = [{ x0: px - hs, x1: px + hs, z0: pz - hs, z1: pz + hs, y: Y }];
  // 階段: 台の x 方向の辺（公園の内側）から、角と反対へ x にそって下りる。台の外側の端に寄せる
  const L = (Y - sideH(px + sx * (hs + 9), pz)) / STEP;
  const xa = px + sx * hs, xb = xa + sx * L;
  const zs0 = pz - sz * hs, zs1 = zs0 + sz * 1.5; // 角に近い側の 1.5m
  const gb = sideH(xb, (zs0 + zs1) / 2);
  pieces.push({ x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: Math.min(zs0, zs1), z1: Math.max(zs0, zs1), ramp: true, ax: 'x', ya: sx > 0 ? Y : gb, yb: sx > 0 ? gb : Y });
  const zm = (zs0 + zs1) / 2;
  const spine = [{ x: xb + sx * 0.8, z: zm, y: gb }, { x: xb - sx * 0.4, z: zm, y: gb + 0.2 }, { x: xa - sx * 0.3, z: zm, y: Y }, { x: px, z: pz, y: Y }];
  const w = { kind: 'lookout', cx, cz, px, pz, hs, sx, sz, Y, g, xa, xb, zs0, zs1, gb, L, pieces, spine, ends: [0] };
  bbox(w);
  return w;
}

function bbox(w) {
  w.x0 = Infinity; w.x1 = -Infinity; w.z0 = Infinity; w.z1 = -Infinity;
  for (const p of w.pieces) { w.x0 = Math.min(w.x0, p.x0); w.x1 = Math.max(w.x1, p.x1); w.z0 = Math.min(w.z0, p.z0); w.z1 = Math.max(w.z1, p.z1); }
}

export function ownedWalkways(cx, cz) {
  const key = ckey(cx, cz);
  let L = owned.get(key);
  if (L) return L;
  L = [];
  const info = cellInfo(cx, cz);
  if (info.block && info.type >= 2) {
    for (const a of [0, 1]) { const w = overpass(cx, cz, a, info); if (w) L.push(w); }
  }
  if (info.block) { const w = lookout(cx, cz, info); if (w) L.push(w); }
  if (owned.size > 20000) owned.clear();
  owned.set(key, L);
  return L;
}
function nearList(cx, cz) {
  const key = ckey(cx, cz);
  let L = near.get(key);
  if (L) return L;
  L = [...ownedWalkways(cx, cz), ...ownedWalkways(cx + 1, cz), ...ownedWalkways(cx, cz + 1)];
  if (near.size > 20000) near.clear();
  near.set(key, L);
  return L;
}
export function walkwaysAt(x, z) { return nearList(Math.floor(x / G), Math.floor(z / G)); }

// 小物・木を置かない所
export function walkwayBlocked(x, z, m = 1.2) {
  for (const w of walkwaysAt(x, z)) if (x > w.x0 - m && x < w.x1 + m && z > w.z0 - m && z < w.z1 + m) {
    for (const p of w.pieces) if (inside(p, x, z, m)) return true;
  }
  return false;
}

// 足もとの床: 部品の上（床から 0.6m 下まで）にいれば、その高さ
const HIT = { y: 0, w: null };
export function walkwayFloor(x, z, y) {
  let best = null;
  for (const w of walkwaysAt(x, z)) {
    if (x < w.x0 || x > w.x1 || z < w.z0 || z > w.z1) continue;
    for (const p of w.pieces) {
      if (!inside(p, x, z)) continue;
      const s = surf(p, x, z);
      if (y >= s - 0.6 && (best === null || s > best)) { best = s; HIT.w = w; }
    }
  }
  if (best !== null) HIT.y = best;
  return best;
}
// この点が構造物の上（床から ±0.9m）にあるか。あればその構造物
export function walkwayOn(x, z, y) {
  if (y === undefined) return null;
  for (const w of walkwaysAt(x, z)) {
    if (x < w.x0 || x > w.x1 || z < w.z0 || z > w.z1) continue;
    for (const p of w.pieces) if (inside(p, x, z) && Math.abs(y - surf(p, x, z)) < 0.9) return w;
  }
  return null;
}
floorHooks.push((x, z, y) => walkwayFloor(x, z, y));

// ---------------------------------------------------------------- 上り下りの道すじ（警官・救急隊員など）
// from（いまの位置）から to（目標）へ。構造物の上り下りが要るときだけ、次に向かう点を返す（{ x, z, on }）。要らなければ null
const STEPP = { x: 0, z: 0, on: false };
function spineParam(w, x, z) {
  let best = 0, bd = Infinity;
  const S = w.spine;
  for (let k = 0; k < S.length - 1; k++) {
    const ax = S[k].x, az = S[k].z, ex = S[k + 1].x - ax, ez = S[k + 1].z - az, ll = ex * ex + ez * ez || 1;
    let t = ((x - ax) * ex + (z - az) * ez) / ll; t = Math.min(1, Math.max(0, t));
    const dx = x - ax - ex * t, dz = z - az - ez * t, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = k + t; }
  }
  return best;
}
// 道すじの上で、param a から b へ向かうときの次の点
function along(w, a, b, out) {
  const S = w.spine;
  let k;
  if (b > a) { k = Math.floor(a + 1e-3) + 1; if (k > b) k = -1; }
  else { k = Math.ceil(a - 1e-3) - 1; if (k < b) k = -1; }
  if (k < 0 || k >= S.length) return false;
  out.x = S[k].x; out.z = S[k].z;
  return true;
}
export function walkwayStep(from, to) {
  const ty = to.y, wT = ty === undefined ? null : walkwayOn(to.x, to.z, ty);
  const wF = walkwayOn(from.x, from.z, from.y);
  if (!wT && !wF) return null;
  const S = (wT || wF).spine;
  if (wT && wF === wT) {
    const a = spineParam(wT, from.x, from.z), b = spineParam(wT, to.x, to.z);
    if (Math.abs(a - b) < 1 && Math.floor(a) === Math.floor(b)) return null; // 同じ区間: まっすぐ
    STEPP.on = true;
    return along(wT, a, b, STEPP) ? STEPP : null;
  }
  if (wF) {
    // 構造物から下りる（または別の構造物へ）: 目標にいちばん近い下り口へ
    const tgt = wT ? wT.spine[wT.ends[0]] : to;
    let bestE = wF.ends[0], bd = Infinity;
    for (const e of wF.ends) { const d = Math.hypot(wF.spine[e].x - tgt.x, wF.spine[e].z - tgt.z); if (d < bd) { bd = d; bestE = e; } }
    const a = spineParam(wF, from.x, from.z);
    STEPP.on = true;
    if (along(wF, a, bestE, STEPP)) return STEPP;
    STEPP.x = wF.spine[bestE].x; STEPP.z = wF.spine[bestE].z;
    return STEPP;
  }
  // 地面から上る: いちばん近い上り口へ。着いたら階段へ
  let bestE = wT.ends[0], bd = Infinity;
  for (const e of wT.ends) { const d = Math.hypot(S[e].x - from.x, S[e].z - from.z); if (d < bd) { bd = d; bestE = e; } }
  if (bd < 1.2) { const n = bestE === 0 ? 1 : bestE - 1; STEPP.x = S[n].x; STEPP.z = S[n].z; STEPP.on = true; return STEPP; }
  STEPP.x = S[bestE].x; STEPP.z = S[bestE].z; STEPP.on = false;
  return STEPP;
}
// 2 点が同じ高さの床にいるか（逮捕・殴る: 下の道から上の歩道橋には手が届かない）
export function sameLevel(ay, by, tol = 1.3) { return Math.abs(ay - by) < tol; }
