// 車の改造（修理・塗装の店）: 性能（エンジン・ブレーキ・タイヤ・車高）と見た目（塗装の仕上げ・ネオン・スポイラー・窓）。
// car.mods = { e, b, t, h, n, s, w, f }（ふつうの車は null）。登録した車は CS.cars に一緒に保存し、オンラインでも送る（net.js / networld.js）
import * as THREE from 'three';

// mm・me・mr: 自分で決める PBR の MER（メタリック・発光・粗さ 0〜100）。-1 なら仕上げ（f）のまま
export const MOD_DEF = { e: 0, b: 0, t: 0, h: 0, n: -1, s: 0, w: 0, f: 0, mm: -1, me: -1, mr: -1 };
const ENG = [1, 1.18, 1.38, 1.62], BRK = [1, 1.25, 1.55], TIRE = [1, 1.08, 1.17], HEIGHT = { '-1': 0.62, 0: 1, 1: 1.5, 2: 2.2 };
export const NEONS = [0xff2a6a, 0x2af0ff, 0x7a3cff, 0x3cff6a, 0xffd23c, 0xff7a1a, 0xffffff];
// 値の範囲（オンラインで届いた値もここで直す）
const RANGE = { e: [0, 3], b: [0, 2], t: [0, 2], h: [-1, 2], s: [0, 2], w: [0, 3], f: [0, 3], mm: [-1, 100], me: [-1, 100], mr: [-1, 100] };

export function cleanMods(o) {
  if (!o || typeof o !== 'object') return null;
  const m = { ...MOD_DEF };
  for (const [k, [a, b]] of Object.entries(RANGE)) { const v = Number(o[k]); if (Number.isFinite(v)) m[k] = Math.max(a, Math.min(b, Math.round(v))); }
  if (m.mm < 0 || m.me < 0 || m.mr < 0) m.mm = m.me = m.mr = -1; // MER は 3 つそろって使う
  const n = Number(o.n); m.n = Number.isFinite(n) && n >= 0 && n <= 0xffffff ? Math.round(n) : -1;
  return isDefault(m) ? null : m;
}
export function isDefault(m) { return !m || Object.keys(MOD_DEF).every((k) => m[k] === MOD_DEF[k]); }
export function modsKey(m) { return m ? Object.keys(MOD_DEF).map((k) => m[k]).join(',') : ''; }

let neonTex = null;
function neonTexture() {
  if (neonTex) return neonTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  neonTex = new THREE.CanvasTexture(c);
  return neonTex;
}
const WIN = [null, { color: 0x030304, roughness: 0.35, metalness: 0.2 }, { color: 0xc9cdd2, roughness: 0.03, metalness: 1 }, { color: 0x2a5ad8, roughness: 0.05, metalness: 0.9 }];
const FIN = [{ roughness: 0.3, metalness: 0.5, clearcoat: 1 }, { roughness: 0.78, metalness: 0.05, clearcoat: 0 }, { roughness: 0.22, metalness: 0.92, clearcoat: 1 }, { roughness: 0.04, metalness: 1, clearcoat: 1 }];

// 塗装の仕上げ（修理のあとにも使う）
// mer: { m, e, r }（0〜1）を渡すとそれを使う（店のスライダーの見本）。発光は塗装の色で光る
export function applyFinish(car, mer = null) {
  const p = car.model && car.model.paint; if (!p) return;
  const M = car.mods, F = FIN[(M && M.f) || 0];
  if (!mer && M && M.mm >= 0) mer = { m: M.mm / 100, e: M.me / 100, r: M.mr / 100 };
  if (mer) {
    p.metalness = mer.m; p.roughness = Math.max(0.02, mer.r);
    if ('clearcoat' in p) { p.clearcoat = mer.r < 0.5 ? 1 : 0; p.clearcoatRoughness = 0.03 + mer.r * 0.1; }
    p.emissive.copy(p.color); p.emissiveIntensity = mer.e * 2.2;
  } else {
    p.roughness = F.roughness; p.metalness = F.metalness; if ('clearcoat' in p) { p.clearcoat = F.clearcoat; p.clearcoatRoughness = 0.03; }
    p.emissiveIntensity = 0;
  }
}
// 発光の色を塗装の色に合わせなおす（色を変えたあと・虹色チート）
export function syncGlow(car) { const p = car.model && car.model.paint; if (p && p.emissiveIntensity > 0) p.emissive.copy(p.color); }

// 塗装だけの乗り物（バイク・自転車）: 仕上げと MER だけを持つ
const PAINT_KEYS = ['f', 'mm', 'me', 'mr'];
export function applyMods(car, mods) {
  let m = cleanMods(mods);
  if (car.bike) {
    if (m) { const o = { ...MOD_DEF }; for (const k of PAINT_KEYS) o[k] = m[k]; m = isDefault(o) ? null : o; }
    car.mods = m; applyFinish(car); return;
  }
  car.mods = m;
  const M = m || MOD_DEF;
  // 性能（vehicle.js が使う）
  car.tuneE = ENG[M.e]; car.tuneB = BRK[M.b]; car.tuneG = TIRE[M.t];
  if (car.wheels) for (const w of car.wheels) { if (w.rest0 === undefined) w.rest0 = w.rest; w.rest = w.rest0 * HEIGHT[M.h]; }
  const model = car.model, grp = model && model.group;
  if (!grp) return;
  applyFinish(car);
  // 前に付けた部品を外す
  if (car._modParts) { for (const o of car._modParts) { grp.remove(o); if (o.geometry && o.userData.own) o.geometry.dispose(); if (o.material && o.userData.ownMat) o.material.dispose(); } }
  car._modParts = [];
  const S = model.shape, g = car.spec.geo;
  const add = (o) => { grp.add(o); car._modParts.push(o); return o; };
  // 窓
  if (!car._glass) { car._glass = []; grp.traverse((o) => { if (o.isMesh && Array.isArray(o.material)) o.material.forEach((mt, i) => { if (mt && mt.name !== 'modWin' && mt.metalness > 0.8 && mt.roughness < 0.1 && mt.color.getHex() === 0x0b1016) car._glass.push([o, i, mt]); }); }); }
  for (const [o, i, mt0] of car._glass) {
    const W = WIN[M.w];
    if (!W) { o.material[i] = mt0; continue; }
    if (!car._winMat) { car._winMat = mt0.clone(); car._winMat.name = 'modWin'; }
    car._winMat.color.setHex(W.color); car._winMat.roughness = W.roughness; car._winMat.metalness = W.metalness;
    o.material[i] = car._winMat;
  }
  // スポイラー（車体の色）
  if (M.s > 0 && S && S.zR !== undefined && g) {
    const big = M.s === 2, z = S.zR + (big ? 0.32 : 0.22), y0 = S.yt(z), hh = big ? 0.42 : 0.12, w = (g.W || 1.8) * (big ? 0.92 : 0.8);
    const wing = add(new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, big ? 0.38 : 0.26), model.paint)); wing.position.set(0, y0 + hh, z); wing.rotation.x = -0.08; wing.userData.own = true; wing.castShadow = true;
    for (const s of [1, -1]) { const st = add(new THREE.Mesh(new THREE.BoxGeometry(0.05, hh, 0.12), model.paint)); st.position.set(s * w * 0.32, y0 + hh / 2, z); st.userData.own = true; }
    if (big) for (const s of [1, -1]) { const ep = add(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.42), model.paint)); ep.position.set(s * w / 2, y0 + hh + 0.06, z); ep.userData.own = true; }
  }
  // ネオン（車の下の光。光源は使わない＝軽い）
  if (M.n >= 0 && g) {
    const w0 = car.wheels && car.wheels[0], gy = w0 ? w0.y - w0.rest * 0.55 + car.cgH - w0.R : 0;
    const mat = new THREE.MeshBasicMaterial({ map: neonTexture(), color: new THREE.Color(M.n).multiplyScalar(2.2), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const pl = add(new THREE.Mesh(new THREE.PlaneGeometry((g.W || 1.8) * 1.9, (g.L || 4.4) * 1.25), mat));
    pl.rotation.x = -Math.PI / 2; pl.position.set(0, gy + 0.04, (S ? (S.zF + S.zR) / 2 : 0)); pl.userData.own = true; pl.userData.ownMat = true; pl.renderOrder = 2;
  }
}
