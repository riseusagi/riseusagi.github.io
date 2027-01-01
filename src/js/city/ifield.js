// I フィールド（ラフレシア・ビグ・ザム・サイコガンダム）: 外から撃たれたビームは効かない。中（柱の形）から撃てば効く。実弾と格闘は防げない
import * as THREE from 'three';
const V = THREE.Vector3;
export const hasField = (m) => !!m && (!!m.isRaf || !!m.ifield);
// 外から来たビームが、機体の手前で散って消える
export function fieldFx(m, p, v) {
  const E = m.GM.effects, n = new V(p.x - m.pos.x, 0, p.z - m.pos.z).normalize(), u = new V(-n.z, 0, n.x), d = v.clone().normalize();
  for (let k = 0; k < 26; k++) {
    const a = k / 26 * 6.2832, c = Math.cos(a), s = Math.sin(a), sp = 13 + Math.random() * 5;
    E.glow.emit(p.x, p.y, p.z, u.x * c * sp + n.x * 2, s * sp, u.z * c * sp + n.z * 2, 0.28, 0.9, 0.3, 2.6, 1.2, 5.2, 1, 1, 0);
  }
  for (let k = 0; k < 10; k++) E.glow.emit(p.x, p.y, p.z, -d.x * 8 + (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, -d.z * 8 + (Math.random() - 0.5) * 22, 0.35, 0.5, 0.1, 4.5, 1.6, 4.2, 1, 1.4, 0);
  const now = performance.now(); if (now - (m.ifSnd || 0) > 90) { m.ifSnd = now; m.GM.audio.saber(p); }
}
