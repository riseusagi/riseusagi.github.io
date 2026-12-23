// 車体のメッシュの軽量化とへこみ。
// へこんでいない車: 形に要る点だけの軽い形を、同じ車種のみんなで使い回す（1 台ごとの頂点データを持たない）。
// へこんだ車: その車だけの細かい網目に丸ごと切り替える。直すと軽い形に戻る
import * as THREE from 'three';

const TOL_P = 0.007, TOL_N = 0.16; // 軽い形で許すずれ（m）と、法線のずれ

// 格子の行（または列）から、間を直線でつないでもずれが小さいように残す物を選ぶ
function pick(n, must, lines, at, pos, nor) {
  const keep = [...new Set([0, n - 1, ...must])].sort((a, b) => a - b), out = [keep[0]];
  const err = (i, a, b) => {
    const t = (i - a) / (b - a); let e = 0;
    for (let l = 0; l < lines; l++) {
      const p = at(i, l) * 3, u = at(a, l) * 3, v = at(b, l) * 3;
      // 点と線分の距離（並びの間隔は均等とは限らない）
      const dx = pos[v] - pos[u], dy = pos[v + 1] - pos[u + 1], dz = pos[v + 2] - pos[u + 2], L2 = dx * dx + dy * dy + dz * dz;
      const s = L2 > 1e-9 ? Math.max(0, Math.min(1, ((pos[p] - pos[u]) * dx + (pos[p + 1] - pos[u + 1]) * dy + (pos[p + 2] - pos[u + 2]) * dz) / L2)) : t;
      const ep = Math.hypot(pos[p] - pos[u] - dx * s, pos[p + 1] - pos[u + 1] - dy * s, pos[p + 2] - pos[u + 2] - dz * s);
      let nx = nor[u] + (nor[v] - nor[u]) * s, ny = nor[u + 1] + (nor[v + 1] - nor[u + 1]) * s, nz = nor[u + 2] + (nor[v + 2] - nor[u + 2]) * s;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      const en = L2 > 1e-6 ? Math.hypot(nor[p] - nx, nor[p + 1] - ny, nor[p + 2] - nz) : 0;
      e = Math.max(e, ep / TOL_P, en / TOL_N);
    }
    return e;
  };
  const rec = (a, b) => {
    let w = 1, wi = -1;
    for (let i = a + 1; i < b; i++) { const e = err(i, a, b); if (e > w) { w = e; wi = i; } }
    if (wi > 0) { rec(a, wi); rec(wi, b); } else out.push(b);
  };
  for (let i = 0; i + 1 < keep.length; i++) rec(keep[i], keep[i + 1]);
  return out;
}

// hi: 細かい形（position・index・groups）。G: 格子 { R, C, at(行,列)→頂点, mat(行,列)→材質, keep 残す列 }
// caps: 端のふた [{ c 中心の頂点, row, flip }]
export function makeTemplate(hi, G, caps = []) {
  const pos = hi.attributes.position.array, nor = hi.attributes.normal.array, { R, C, at, mat } = G;
  const mr = [], mc = [...G.keep]; // 材質の変わり目も残す
  for (let s = 1; s < R - 1; s++) for (let k = 0; k < C - 1; k++) if (mat(s, k) !== mat(s - 1, k)) { mr.push(s); break; }
  for (let k = 1; k < C - 1; k++) for (let s = 0; s < R - 1; s++) if (mat(s, k) !== mat(s, k - 1)) { mc.push(k); break; }
  const rows = pick(R, mr, C, (i, l) => at(i, l), pos, nor), cols = pick(C, mc, R, (i, l) => at(l, i), pos, nor), out = [];
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < cols.length; j++) {
    const a = at(rows[i], cols[j]), b = at(rows[i], cols[j + 1]), c = at(rows[i + 1], cols[j + 1]), d = at(rows[i + 1], cols[j]);
    (out[mat(rows[i], cols[j])] ||= []).push(a, b, c, a, c, d);
  }
  for (const E of caps) for (let j = 0; j + 1 < cols.length; j++) {
    const a = at(E.row, cols[j]), b = at(E.row, cols[j + 1]);
    if (E.flip) out[0].push(E.c, b, a); else out[0].push(E.c, a, b);
  }
  // 使う点だけに詰める
  const map = new Map(), lp = [], ln = [], li = [], low = new THREE.BufferGeometry();
  out.forEach((W, m) => {
    low.addGroup(li.length, W.length, m);
    for (const v of W) {
      let q = map.get(v);
      if (q === undefined) { map.set(v, q = lp.length / 3); for (let e = 0; e < 3; e++) { lp.push(pos[v * 3 + e]); ln.push(nor[v * 3 + e]); } }
      li.push(q);
    }
  });
  low.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); low.setAttribute('normal', new THREE.Float32BufferAttribute(ln, 3)); low.setIndex(li);
  return { hi, low };
}

export function deformMesh(tpl, material) {
  const o = new THREE.Mesh(tpl.low, material);
  o.userData.tpl = tpl;
  return o;
}
// へこみ: モデル座標の点 p、へこむ方向 dir（モデル座標・単位）、量 amount(m)、半径 radius(m)
// へこみの中心は p にいちばん近い頂点（半径が小さくても必ずどこかがへこむ）。
// reach: ぶつかったときの届く距離。近い頂点まで離れているほど浅くする（0 なら amount のまま）
export function dentModel(model, p, dir, amount, radius = 0.35, reach = 0) {
  let best = 1e9, cx = 0, cy = 0, cz = 0;
  const arr = (mesh) => (mesh.userData.own ? mesh.geometry.attributes.position.array : mesh.userData.tpl.hi.attributes.position.array);
  for (const mesh of model.deform) {
    const a = arr(mesh), o = mesh.position;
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
    const U = mesh.userData, orig = U.tpl.hi.attributes.position.array, ox = mesh.position.x - cx, oy = mesh.position.y - cy, oz = mesh.position.z - cz;
    let a = arr(mesh), hit = false;
    for (let i = 0; i < a.length; i += 3) {
      const dx = a[i] + ox, dy = a[i + 1] + oy, dz = a[i + 2] + oz, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= radius * radius) continue;
      if (!U.own) { mesh.geometry = U.tpl.hi.clone(); U.own = true; a = arr(mesh); } // はじめてのへこみ: この車だけの細かい網目を持つ
      const f = 1 - Math.sqrt(d2) / radius, k = amount * f * f;
      let ex = a[i] + dir.x * k - orig[i], ey = a[i + 1] + dir.y * k - orig[i + 1], ez = a[i + 2] + dir.z * k - orig[i + 2];
      const el = Math.sqrt(ex * ex + ey * ey + ez * ez); // 元の位置から離れすぎない
      if (el > 0.32) { const s = 0.32 / el; ex *= s; ey *= s; ez *= s; }
      a[i] = orig[i] + ex; a[i + 1] = orig[i + 1] + ey; a[i + 2] = orig[i + 2] + ez;
      hit = true;
    }
    if (!hit) continue;
    mesh.geometry.attributes.position.needsUpdate = true; U.dirty = changed = true;
  }
  return changed;
}
// へこみのあとの法線
export function smoothDents(model) {
  for (const mesh of model.deform) if (mesh.userData.dirty) { mesh.geometry.computeVertexNormals(); mesh.userData.dirty = false; }
}
// 直す: みんなで使う軽い形に戻す
export function repairModel(model) {
  for (const mesh of model.deform) {
    const U = mesh.userData;
    if (U.own) { mesh.geometry.dispose(); mesh.geometry = U.tpl.low; }
    U.own = U.dirty = false;
  }
}
