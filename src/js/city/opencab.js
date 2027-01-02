// 窓なしの車: ガラスの代わりに見える車内（床・座席・ハンドル・天井の裏）と、運転している人の座る場所
import * as THREE from 'three';
import { mergeParts } from './carmodel.js';

const V = THREE.Vector3, DARK = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.85, side: THREE.DoubleSide }), LINER = new THREE.MeshStandardMaterial({ color: 0x1d1e22, roughness: 0.95, side: THREE.BackSide });
export const HOLE = new THREE.MeshBasicMaterial({ visible: false }); // ガラスを外した所
export const isOpen = (c) => !!(c && c.mods && c.mods.w === 8 && c.spec.geo && c.spec.geo.yBelt && c.wheels && c.wheels.length === 4);
const SIDE = 1; // 運転席は左（+X が左。降りる側と同じ）
const roofY = (g, M) => g.yBelt + (g.roofH - g.yBelt) * (g.truck || g.rack || g.taxi ? 1 : M.rh / 100);
const seatZ = (g) => Math.max((g.zB + g.zC) / 2, g.zB - 0.45), seatX = (g) => SIDE * Math.max(0.24, g.W * 0.2);

export function cabin(M, g, S, gh) {
  const L = [], put = (geo, x, y, z, rx = 0) => L.push({ geo, matrix: new THREE.Matrix4().makeRotationX(rx).setPosition(x, y, z) }), top = roofY(g, M), h = top - g.yBelt, sz = seatZ(g), sx = seatX(g);
  // 床（車体の上の面をかくす）
  const N = 10, fl = new THREE.PlaneGeometry(1, 1, 6, N), p = fl.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) * 2, z = g.zD + 0.03 + (g.zA - g.zD - 0.06) * (p.getY(i) + 0.5); p.setXYZ(i, u * (S.hw(z) * 0.93 - 0.03), S.yt(z) + 0.02 * g.W * (1 - u * u * 0.7) + 0.012, z); }
  fl.computeVertexNormals(); put(fl, 0, 0, 0);
  put(new THREE.BoxGeometry(S.hw(g.zA - 0.35) * 1.55, 0.09, 0.22), 0, g.yBelt + 0.05, Math.max(g.zA - 0.4, sz + 0.5)); // ダッシュボード
  const H = Math.min(h - 0.08, 0.5);
  for (const z of [sz, ...(sz - g.zD > 1.45 && !g.truck && !g.pickup ? [sz - 0.85] : [])]) for (const s of [1, -1]) {
    put(new THREE.BoxGeometry(0.44, H * 0.72, 0.12), s * sx, g.yBelt + H * 0.36, z - 0.24, -0.12); put(new THREE.BoxGeometry(0.24, H * 0.26, 0.09), s * sx, g.yBelt + H * 0.86, z - 0.29, -0.12);
  }
  put(new THREE.TorusGeometry(0.16, 0.016, 6, 20), sx, g.yBelt + 0.12, sz + 0.42, -0.45);
  const o = new THREE.Mesh(mergeParts(L, false), DARK); o.castShadow = o.receiveShadow = true; o.userData.own = true; for (const e of L) e.geo.dispose();
  const ln = new THREE.Mesh(gh.geometry, [LINER, HOLE, LINER, LINER]); ln.scale.copy(gh.scale); ln.position.copy(gh.position); ln.onBeforeRender = () => { ln.geometry = gh.geometry; }; // へこんだら同じ形にする
  return [o, ln];
}
const _v = new V();
// 運転している人（ps）を座席に置く
export function sitIn(ps, car) {
  const g = car.spec.geo, b = car.body, gp = car.model.group.position, y = Math.min(roofY(g, car.mods) - 0.07, g.yBelt + 0.66) - 1.32;
  _v.copy(gp).addScaledVector(b.ax[0], seatX(g)).addScaledVector(b.ax[1], y).addScaledVector(b.ax[2], seatZ(g));
  ps.x = _v.x; ps.y = _v.y; ps.z = _v.z; ps.yaw = Math.atan2(b.ax[2].x, b.ax[2].z); ps.sit = 2; ps.bike = 0; ps.steer = car.input ? car.input.steer || 0 : 0;
  ps.speed = ps.air = ps.lie = ps.crouch = ps.gun = ps.aim = ps.chute = ps.swim = ps.climb = ps.ladder = ps._roll = 0; ps.em = '';
}
