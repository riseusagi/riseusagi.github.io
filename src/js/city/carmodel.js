// 車のモデルを断面のロフトで手続き生成（ボディ・キャビン・灯火・ホイール）と、衝突による凹み
import * as THREE from 'three';
import { clamp } from './noise.js';

const shared = {};
function sharedMats() {
  if (shared.glass) return shared;
  // ガラスは金属ではない（誘電体）: 正面はほとんど映らず、斜めほど強く映る。上にもう一層のクリアで二重の映りこみ
  shared.glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1016, roughness: 0.02, metalness: 0, ior: 1.5, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.4 });
  shared.trim = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.45, metalness: 0.2 });
  shared.under = new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: 0.9, metalness: 0 });
  shared.chrome = new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.12, metalness: 1 });
  shared.rubber = new THREE.MeshStandardMaterial({ color: 0x161718, roughness: 0.92, metalness: 0 });
  shared.rim = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.25, metalness: 0.95 });
  shared.rimDark = new THREE.MeshStandardMaterial({ color: 0x2a2c2f, roughness: 0.35, metalness: 0.9 });
  shared.disc = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.5, metalness: 0.8 });
  shared.caliper = new THREE.MeshStandardMaterial({ color: 0xa8121a, roughness: 0.4, metalness: 0.3 });
  shared.boxWhite = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.55, metalness: 0.1 });
  shared.bed = new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: 0.7, metalness: 0.1 });
  shared.barrel = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.4, metalness: 0.9, side: THREE.DoubleSide });
  // ホイールの細かい部品をまとめた 1 つ（色は頂点色）
  shared.wheelVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.9, side: THREE.DoubleSide });
  return shared;
}

// 軽量化: いくつもの形を 1 つにまとめる（描く回数を減らす）。list: { geo, matrix?, color? }
export function mergeParts(list, withColor) {
  const pos = [], nor = [], uv = [], col = [];
  const allUv = list.every((it) => it.geo.attributes.uv);
  for (const it of list) {
    const g = it.geo.index ? it.geo.toNonIndexed() : it.geo.clone();
    if (it.matrix) g.applyMatrix4(it.matrix);
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i));
      if (N) nor.push(N.getX(i), N.getY(i), N.getZ(i)); else nor.push(0, 1, 0);
      if (allUv) uv.push(U.getX(i), U.getY(i));
      if (withColor) col.push(it.color.r, it.color.g, it.color.b);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  if (allUv) out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (withColor) out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
const wheelDetailCache = new Map();
function wheelDetailGeo(key, W, rimMat, m) {
  let g = wheelDetailCache.get(key);
  if (g) return g;
  const list = [{ geo: W.barrel, color: m.barrel.color }, { geo: W.face, color: m.rimDark.color }];
  for (const sp of W.spokes) list.push({ geo: sp, color: rimMat.color });
  list.push({ geo: W.hub, color: rimMat.color }, { geo: W.lip, color: m.chrome.color }, { geo: W.disc, color: m.disc.color });
  g = mergeParts(list, true);
  wheelDetailCache.set(key, g);
  return g;
}

// 形状関数
export function carShape(g) {
  const zF = g.wb / 2 + g.ovF, zR = -(g.L - g.wb / 2 - g.ovF);
  const hw = (z) => {
    const f = clamp((z - (zF - g.rf)) / g.rf, 0, 1), r = clamp(((zR + g.rr) - z) / g.rr, 0, 1);
    return g.W / 2 * (1 - (1 - g.noseW) * (1 - Math.sqrt(1 - f * f))) * (1 - (1 - g.tailW) * (1 - Math.sqrt(1 - r * r)));
  };
  const yt = (z) => {
    let y;
    if (z >= g.zA) { const t = (zF - z) / (zF - g.zA); y = g.yNose + (g.yCowl - g.yNose) * (1 - (1 - t) * (1 - t)); }
    else if (z >= g.zD) { const t = (g.zA - z) / (g.zA - g.zD); y = g.yCowl + (g.yDeck - g.yCowl) * t; }
    else { const t = (g.zD - z) / (g.zD - zR); y = g.yDeck + (g.yTail - g.yDeck) * t * t; }
    const ef = clamp((z - (zF - 0.14)) / 0.14, 0, 1), er = clamp(((zR + 0.12) - z) / 0.12, 0, 1);
    return y - 0.07 * ef * ef - 0.06 * er * er;
  };
  const yb = (z) => {
    let y = g.clear;
    const f = clamp((z - (zF - g.rf * 1.3)) / (g.rf * 1.3), 0, 1), r = clamp(((zR + g.rr * 1.6 + 0.1) - z) / (g.rr * 1.6 + 0.1), 0, 1);
    y += 0.1 * f * f + 0.12 * r * r;
    const Ra = g.wheelR + 0.075;
    for (const zw of [g.wb / 2, -g.wb / 2]) {
      const dz = z - zw;
      if (Math.abs(dz) < Ra) y = Math.max(y, g.wheelR + Math.sqrt(Ra * Ra - dz * dz) * 0.97);
    }
    return Math.min(y, yt(z) - 0.06);
  };
  const ys = g.clear + (g.yBelt - g.clear) * 0.55;
  const side = (y) => {
    if (y >= ys) { const k = (y - ys) / Math.max(0.05, g.yBelt - ys); return 1 - 0.085 * k * k; }
    const k = (ys - y) / Math.max(0.05, ys - g.clear); return 1 - 0.07 * k * k;
  };
  const roof = (z) => {
    const ya = yt(g.zA);
    if (z >= g.zB) { const t = clamp((g.zA - z) / (g.zA - g.zB), 0, 1); return ya + (g.roofH - ya) * Math.pow(Math.sin(t * Math.PI / 2), 0.85); }
    if (z >= g.zC) return g.roofH + 0.015 * Math.sin(Math.PI * (g.zB - z) / (g.zB - g.zC));
    const yd = yt(g.zD); const t = clamp((g.zC - z) / (g.zC - g.zD), 0, 1);
    return g.roofH - (g.roofH - yd) * Math.pow(1 - Math.cos(t * Math.PI / 2), 0.9);
  };
  return { zF, zR, hw, yt, yb, side, roof };
}

function lowerBody(g, S) {
  const NS = 72; // へこみの細かさ（前後の輪の数）
  const zs = [];
  for (let k = 0; k < NS; k++) zs.push(S.zR + (S.zF - S.zR) * (0.5 - 0.5 * Math.cos(Math.PI * k / (NS - 1))));
  const rings = [];
  const crown = 0.022 * g.W;
  for (const z of zs) {
    const hw = S.hw(z), t = S.yt(z), b = S.yb(z);
    const L = [];
    L.push([0, b], [hw * 0.86, b], [hw * S.side(b + 0.03) * 0.985, b + 0.035]);
    const n = 7;
    for (let k = 0; k < n; k++) { const y = b + 0.07 + (t - 0.08 - b - 0.07) * k / (n - 1); L.push([hw * S.side(y), y]); }
    L.push([hw * S.side(t - 0.02) - 0.012, t - 0.012], [hw * S.side(t) * 0.955 - 0.02, t + crown * 0.25]);
    L.push([hw * 0.79, t + crown * 0.47], [hw * 0.62, t + crown * 0.7], [hw * 0.3, t + crown * 0.93], [hw * 0.14, t + crown * 0.985], [0, t + crown]);
    rings.push({ z, L });
  }
  const K = rings[0].L.length; // 左半分の点数（底中央..天井中央）
  const ringN = 2 * (K - 1);
  const pos = [], idx = [], groups = [];
  const pushRing = (z, L, sc = 1, cy = 0) => {
    for (let k = 0; k < K; k++) pos.push(L[k][0] * sc, cy + (L[k][1] - cy) * sc, z);
    for (let k = K - 2; k >= 1; k--) pos.push(-L[k][0] * sc, cy + (L[k][1] - cy) * sc, z);
  };
  // 端の丸め用リング
  const capF = [0.9, 0.7, 0.38], capR = [0.9, 0.7, 0.38];
  const all = [];
  const r0 = rings[0];
  const cy0 = (S.yb(r0.z) + S.yt(r0.z)) / 2;
  for (let k = capR.length - 1; k >= 0; k--) all.push({ z: r0.z - 0.02 * (k + 1), L: r0.L, sc: capR[k], cy: cy0 });
  for (const r of rings) all.push({ z: r.z, L: r.L, sc: 1, cy: 0 });
  const rl = rings[rings.length - 1];
  const cy1 = (S.yb(rl.z) + S.yt(rl.z)) / 2;
  for (let k = 0; k < capF.length; k++) all.push({ z: rl.z + 0.02 * (k + 1), L: rl.L, sc: capF[k], cy: cy1 });
  for (const r of all) pushRing(r.z, r.L, r.sc, r.cy);
  const paintIdx = [], underIdx = [];
  for (let s = 0; s < all.length - 1; s++) for (let k = 0; k < ringN; k++) {
    const a = s * ringN + k, b = s * ringN + (k + 1) % ringN, c = (s + 1) * ringN + (k + 1) % ringN, d = (s + 1) * ringN + k;
    const under = k < 2 || k >= ringN - 2;
    (under ? underIdx : paintIdx).push(a, b, c, a, c, d);
  }
  // 端のふた
  const ci = pos.length / 3;
  pos.push(0, cy0, all[0].z - 0.01);
  const cf = pos.length / 3;
  pos.push(0, cy1, all[all.length - 1].z + 0.01);
  const last = (all.length - 1) * ringN;
  for (let k = 0; k < ringN; k++) {
    paintIdx.push(ci, (k + 1) % ringN, k);
    paintIdx.push(cf, last + k, last + (k + 1) % ringN);
  }
  idx.push(...paintIdx); groups.push([0, paintIdx.length, 0]);
  idx.push(...underIdx); groups.push([paintIdx.length, underIdx.length, 1]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  for (const [s, c, m] of groups) geo.addGroup(s, c, m);
  geo.computeVertexNormals();
  return geo;
}

function greenhouse(g, S) {
  const NG = 40;
  const pos = [], groupsIdx = [[], [], []]; // 0 塗装 1 ガラス 2 黒
  const crownR = 0.03 * g.W;
  const zs = [];
  for (let k = 0; k < NG; k++) zs.push(g.zD + (g.zA - g.zD) * k / (NG - 1));
  for (const z of zs) {
    const yb = S.yt(z) - 0.012, yr = Math.max(yb, S.roof(z));
    const g0 = S.hw(z) * 0.935 - 0.012, g1 = g0 * g.tumble;
    const L = [[g0, yb], [g0 + (g1 - g0) * 0.5, yb + (yr - yb) * 0.5], [g1 + 0.012, yr - 0.045], [g1 - 0.03, yr - 0.004], [g1 * 0.5, yr + crownR * 0.75], [0, yr + crownR]];
    for (let k = 0; k < 6; k++) pos.push(L[k][0], L[k][1], z);
    for (let k = 4; k >= 0; k--) pos.push(-L[k][0], L[k][1], z);
  }
  const RN = 11;
  const bP = g.zB + (g.zC - g.zB) * 0.45;
  for (let s = 0; s < NG - 1; s++) {
    const zm = (zs[s] + zs[s + 1]) / 2;
    for (let k = 0; k < RN - 1; k++) {
      const seg = k < 5 ? k : 9 - k; // 0下側面 1上側面 2レール 3屋根外 4屋根中央
      let m;
      if (zm > g.zB) m = seg <= 1 ? 1 : seg === 2 ? 0 : 1;
      else if (zm > g.zC) {
        if (seg <= 1) m = Math.abs(zm - bP) < 0.055 ? 2 : 1; else m = 0;
        if (g.van && seg <= 1 && zm < g.glassZ) m = 0;
        if (g.truck && seg <= 1 && zm < g.zB - 0.6) m = 0;
      } else {
        if (seg >= 3) m = (g.van || g.truck) ? 0 : 1;
        else if (seg === 2) m = 0;
        else m = (zm > g.zD + (g.zC - g.zD) * 0.5 && !g.van) ? 1 : 0;
      }
      const a = s * RN + k, b = s * RN + k + 1, c = (s + 1) * RN + k + 1, d = (s + 1) * RN + k;
      groupsIdx[m].push(a, b, c, a, c, d);
    }
  }
  // 後端（ピックアップ・バン・トラックは垂直の後窓）
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const idx = [];
  let o = 0;
  groupsIdx.forEach((L, m) => { if (L.length) { idx.push(...L); geo.addGroup(o, L.length, m); o += L.length; } });
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

const wheelCache = new Map();
function wheelGeos(R, W, sporty) {
  const key = R + '_' + W + '_' + (sporty ? 1 : 0);
  if (wheelCache.has(key)) return wheelCache.get(key);
  const rr = R * (sporty ? 0.72 : 0.64);
  const prof = [[rr * 0.98, -W / 2], [R * 0.9, -W / 2], [R * 0.975, -W * 0.44], [R, -W * 0.28], [R, W * 0.28], [R * 0.975, W * 0.44], [R * 0.9, W / 2], [rr * 0.98, W / 2]];
  const tire = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 28).rotateZ(-Math.PI / 2);
  const parts = [];
  const barrel = new THREE.CylinderGeometry(rr, rr, W * 0.9, 24, 1, true).rotateZ(Math.PI / 2);
  parts.push(barrel);
  const face = new THREE.CylinderGeometry(rr * 0.99, rr * 0.99, 0.02, 24).rotateZ(Math.PI / 2).translate(W * 0.3, 0, 0);
  const n = sporty ? 10 : 5;
  const spokes = [];
  for (let k = 0; k < n; k++) {
    const sp = new THREE.BoxGeometry(0.035, sporty ? 0.03 : 0.06, rr * 0.82).translate(W * 0.36, 0, rr * 0.5).rotateX(k / n * Math.PI * 2);
    spokes.push(sp);
  }
  const hub = new THREE.CylinderGeometry(rr * 0.2, rr * 0.22, 0.06, 12).rotateZ(Math.PI / 2).translate(W * 0.37, 0, 0);
  const lip = new THREE.TorusGeometry(rr * 0.97, 0.012, 6, 28).rotateY(Math.PI / 2).translate(W * 0.42, 0, 0);
  const disc = new THREE.CylinderGeometry(rr * 0.78, rr * 0.78, 0.025, 20).rotateZ(Math.PI / 2).translate(W * 0.05, 0, 0);
  const caliper = new THREE.BoxGeometry(0.07, rr * 0.45, rr * 0.28).translate(W * 0.12, rr * 0.55, -rr * 0.2);
  const out = { tire, barrel, face, spokes, hub, lip, disc, caliper };
  wheelCache.set(key, out);
  return out;
}

export function buildCarModel(spec, color, opts = {}) {
  const g = spec.geo;
  const S = carShape(g);
  const m = sharedMats();
  const group = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xe8edf2, emissive: 0xfff4e0, emissiveIntensity: 0, roughness: 0.08, metalness: 0.6 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x5a0606, emissive: 0xff1208, emissiveIntensity: 0.0, roughness: 0.2, metalness: 0.2 });
  const revMat = new THREE.MeshStandardMaterial({ color: 0xbfc4c8, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.2 });

  const body = new THREE.Mesh(lowerBody(g, S), [paint, m.under]);
  body.castShadow = true; body.receiveShadow = true;
  group.add(body);
  const gh = new THREE.Mesh(greenhouse(g, S), [paint, m.glass, m.trim]);
  gh.castShadow = true; gh.receiveShadow = true;
  group.add(gh);
  const deform = [body, gh];
  const detail = []; // 遠くでは描かない細かい部品
  let keep = false;  // true のあいだに足した部品は遠くでも描く（ライト・荷台など）

  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, cast = false) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = cast; group.add(o);
    if (!keep) detail.push(o);
    return o;
  };
  const zF = S.zF, zR = S.zR;
  // ヘッドライト
  const hz = zF - Math.min(0.16, g.rf * 0.4);
  keep = true;
  for (const s of [1, -1]) {
    const x = s * S.hw(hz) * 0.66, y = S.yt(hz) - 0.075;
    const hl = add(new THREE.SphereGeometry(1, 16, 10), headMat, x, y, hz + 0.02, 0, s * 0.35, 0);
    hl.scale.set(g.W * 0.095, 0.055, 0.12);
  }
  keep = false;
  // テールランプ
  const tz = zR - 0.015;
  for (const s of [1, -1]) {
    const x = s * S.hw(tz + 0.05) * 0.68, y = S.yt(tz + 0.05) - (g.truck ? 0.5 : 0.11);
    keep = true; add(new THREE.BoxGeometry(g.W * 0.17, 0.085, 0.07), tailMat, x, y, tz, 0, -s * 0.12, 0); keep = false;
    add(new THREE.BoxGeometry(0.09, 0.06, 0.05), revMat, s * S.hw(tz + 0.05) * 0.4, y, tz + 0.005);
  }
  // グリル・開口部
  add(new THREE.BoxGeometry(g.W * 0.42, g.sporty ? 0.09 : 0.15, 0.08), m.trim, 0, S.yt(zF - 0.05) - 0.17, zF + 0.025);
  add(new THREE.BoxGeometry(g.W * 0.62, 0.09, 0.08), m.trim, 0, S.yb(zF) + 0.08, zF + 0.0);
  // ナンバープレート
  if (opts.plateTex) {
    const pm = new THREE.MeshStandardMaterial({ map: opts.plateTex, roughness: 0.4, metalness: 0.2 });
    pm.name = 'plate'; // tuning.js がナンバーの文字を変える
    add(new THREE.PlaneGeometry(0.34, 0.17), pm, 0, (S.yb(zF) + S.yt(zF)) / 2 - 0.02, zF + 0.072);
    add(new THREE.PlaneGeometry(0.34, 0.17), pm, 0, (S.yb(zR) + S.yt(zR)) / 2, zR - 0.072, 0, Math.PI, 0);
  }
  // ミラー
  for (const s of [1, -1]) {
    const z = g.zA - 0.18;
    add(new THREE.BoxGeometry(0.09, 0.1, 0.18), paint, s * (S.hw(z) * 0.94 + 0.08), S.yt(z) + 0.11, z, 0, s * 0.2, 0, true);
  }
  // マフラー
  for (const s of (g.sporty ? [1, -1, 0.75, -0.75] : [-1])) {
    add(new THREE.CylinderGeometry(0.04, 0.04, 0.16, 10), m.chrome, s * 0.36, S.yb(zR + 0.2) + 0.08, zR + 0.03, Math.PI / 2, 0, 0);
  }
  if (g.spoiler) {
    const sz = zR + 0.22, sy = S.yt(sz) + 0.09;
    add(new THREE.BoxGeometry(g.W * 0.82, 0.03, 0.22), g.scoop ? paint : m.trim, 0, sy, sz, -0.08, 0, 0, true);
    for (const s of [1, -1]) add(new THREE.BoxGeometry(0.03, 0.09, 0.08), m.trim, s * g.W * 0.3, sy - 0.05, sz);
  }
  if (g.scoop) add(new THREE.BoxGeometry(0.55, 0.07, 0.7), paint, 0, S.yt(g.zA + 0.7) + 0.02, g.zA + 0.7, -0.04, 0, 0, true);
  if (g.rack) for (const s of [1, -1]) add(new THREE.BoxGeometry(0.04, 0.04, (g.zB - g.zC) * 0.9), m.trim, s * S.hw(0) * g.tumble * 0.8, g.roofH + 0.06, (g.zB + g.zC) / 2);
  if (g.taxi) {
    const signMat = new THREE.MeshStandardMaterial({ color: 0xffe14a, emissive: 0xffc400, emissiveIntensity: 0.4, roughness: 0.4 });
    keep = true;
    add(new THREE.BoxGeometry(0.62, 0.18, 0.26), signMat, 0, g.roofH + 0.12, (g.zB + g.zC) / 2 + 0.1);
  }
  keep = false;
  if (g.pickup) {
    const z0 = g.zD - 0.12, len = z0 - (zR + 0.08);
    add(new THREE.BoxGeometry(S.hw(z0 - len / 2) * 1.78, 0.05, len), m.bed, 0, g.yDeck + 0.01, z0 - len / 2);
  }
  if (g.truck) {
    const z0 = g.boxZ, len = z0 - zR;
    keep = true;
    const bx = add(new THREE.BoxGeometry(g.W + 0.05, g.boxH - g.yBelt + 0.35, len, 8, 10, 16), m.boxWhite, 0, (g.boxH + g.yBelt - 0.35) / 2, z0 - len / 2, 0, 0, 0, true);
    bx.receiveShadow = true;
    deform.push(bx);
    keep = false;
  }

  // ホイール
  const W = wheelGeos(g.wheelR, g.wheelW, g.sporty);
  const rimMat = opts.darkRims ? m.rimDark : m.rim;
  const wheels = [];
  for (const [front, left] of [[1, 1], [1, -1], [0, 1], [0, -1]]) {
    const pivot = new THREE.Group();
    pivot.position.set(left * g.track / 2, g.wheelR, front ? g.wb / 2 : -g.wb / 2);
    const spin = new THREE.Group();
    if (left < 0) spin.scale.x = -1;
    const tire = new THREE.Mesh(W.tire, m.rubber); tire.castShadow = true;
    spin.add(tire);
    // リム・スポーク・ハブ・ディスクは 1 つにまとめる（1 輪 11〜16 個 → 1 個）
    const wd = new THREE.Mesh(wheelDetailGeo(g.wheelR + '_' + g.wheelW + '_' + (g.sporty ? 1 : 0) + '_' + (opts.darkRims ? 1 : 0), W, rimMat, m), m.wheelVC);
    spin.add(wd); detail.push(wd);
    pivot.add(spin);
    const cal = new THREE.Mesh(W.caliper, g.sporty ? m.caliper : m.disc);
    if (left < 0) cal.scale.x = -1;
    pivot.add(cal); detail.push(cal);
    group.add(pivot);
    wheels.push({ pivot, spin, rim: wd, cal });
  }

  // 車体についた小物（ライト・グリル・ミラー・ナンバーなど）を、材質と遠くで消すかどうかが同じものごとに 1 つにまとめる
  {
    const groups = new Map(), dset = new Set(detail);
    for (const o of [...group.children]) {
      if (!o.isMesh || deform.includes(o) || Array.isArray(o.material)) continue;
      const k = o.material.uuid + '|' + (dset.has(o) ? 'd' : 'k') + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0);
      let l = groups.get(k); if (!l) groups.set(k, l = []); l.push(o);
    }
    for (const l of groups.values()) {
      if (l.length < 2) continue;
      const list = l.map((o) => { o.updateMatrix(); return { geo: o.geometry, matrix: o.matrix }; });
      const mm = new THREE.Mesh(mergeParts(list, false), l[0].material);
      mm.castShadow = l[0].castShadow; mm.receiveShadow = l[0].receiveShadow; mm.userData.merged = true;
      const isD = dset.has(l[0]);
      for (const o of l) { group.remove(o); o.geometry.dispose(); if (isD) detail.splice(detail.indexOf(o), 1); }
      group.add(mm);
      if (isD) detail.push(mm);
    }
  }

  for (const d of deform) {
    const p = d.geometry.attributes.position;
    d.userData.orig = Float32Array.from(p.array);
  }
  return { group, wheels, paint, headMat, tailMat, revMat, deform, detail, shape: S };
}

// 凹み: モデル座標の点 p、凹む方向 dir（モデル座標・単位）、量 amount(m)、半径 radius(m)
// へこみの中心は p にいちばん近い頂点（半径が小さくても必ずどこかがへこむ）。
// reach: ぶつかったときの届く距離。近い頂点まで離れているほど浅くする（0 なら amount のまま）
export function dentModel(model, p, dir, amount, radius = 0.35, reach = 0) {
  let best = 1e9, cx = 0, cy = 0, cz = 0;
  for (const mesh of model.deform) {
    const a = mesh.geometry.attributes.position.array, o = mesh.position;
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i] + o.x, y = a[i + 1] + o.y, z = a[i + 2] + o.z, d2 = (x - p.x) ** 2 + (y - p.y) ** 2 + (z - p.z) ** 2;
      if (d2 < best) { best = d2; cx = x; cy = y; cz = z; }
    }
  }
  if (best > 1) return false; // 面から遠すぎる
  if (reach) {
    const d0 = Math.sqrt(best); if (d0 >= reach) return false;
    amount *= (1 - d0 / reach) ** 2;
  }
  let changed = false;
  for (const mesh of model.deform) {
    const pos = mesh.geometry.attributes.position, orig = mesh.userData.orig;
    // メッシュのローカル座標へ（ボディは原点、箱はずれている）
    const ox = mesh.position.x, oy = mesh.position.y, oz = mesh.position.z;
    let hit = false;
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) + ox - cx, dy = pos.getY(i) + oy - cy, dz = pos.getZ(i) + oz - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= radius * radius) continue;
      const f = 1 - Math.sqrt(d2) / radius;
      const k = amount * f * f;
      let nx = pos.getX(i) + dir.x * k, ny = pos.getY(i) + dir.y * k, nz = pos.getZ(i) + dir.z * k;
      // 元の位置から離れすぎない
      const ex = nx - orig[i * 3], ey = ny - orig[i * 3 + 1], ez = nz - orig[i * 3 + 2];
      const el = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (el > 0.32) { const s = 0.32 / el; nx = orig[i * 3] + ex * s; ny = orig[i * 3 + 1] + ey * s; nz = orig[i * 3 + 2] + ez * s; }
      pos.setXYZ(i, nx, ny, nz);
      hit = true;
    }
    if (hit) { pos.needsUpdate = true; mesh.userData.dirty = true; changed = true; }
  }
  return changed;
}
export function repairModel(model) {
  for (const mesh of model.deform) {
    const pos = mesh.geometry.attributes.position;
    pos.array.set(mesh.userData.orig); pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }
}
