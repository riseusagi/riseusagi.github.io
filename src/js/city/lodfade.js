// 近くの街（チャンク）と遠くの街（farcity.js・farland.js）の入れ替わり: 決まった幅の帯の中で、
// 画素ごとの細かい粒で少しずつ入れ替える。近くと遠くで同じ粒を逆に使うので、すき間も二重もできない
import * as THREE from 'three';

export const LOD = { uLod: { value: new THREE.Vector2(400, 520) } }; // x: 入れ替わり始め、y: 終わり（カメラからの水平距離 m）
let end = 0;
// limit: 近くの街を描く距離。miss: まだ読み込めていない街区までの距離（そこより手前で終わらせる）
// off: カメラと本人の離れ（街区は本人のまわりに読み込むので、そのぶん手前で終わらせる）
export function lodUpdate(limit, miss, off, dt) {
  const to = Math.max(60, Math.min(limit, miss) - Math.max(25, off + 8));
  end = !end || to < end ? to : Math.min(to, end + Math.max(60, (to - end) * 2) * dt);
  LOD.uLod.value.set(end - Math.max(40, end * 0.3), end);
  return end;
}

const FRAG = (far) => `{
  float lodN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (lodN ${far ? '>=' : '<'} smoothstep(uLod.x, uLod.y, length(vLodP - cameraPosition.xz))) discard;
}`;
export function lodPatch(sh, far) {
  sh.uniforms.uLod = LOD.uLod;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLodP;')
    .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 lodQ = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  lodQ = instanceMatrix * lodQ;
#endif
  vLodP = (modelMatrix * lodQ).xz; }`);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLodP; uniform vec2 uLod;')
    .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + FRAG(far));
}

// 帯にかかる街区だけに使う、同じ素材の「入れ替わりつき」。粒で画素を捨てる素材は描くのが少し重いので、近くの街区には使わない。
// 元の素材を親にした影なので、元の色や光り方を変えるとこちらも変わる
const made = new Map();
export function lodMat(m, far = false) {
  const k = far ? 'far' : 'near';
  let e = made.get(m); if (!e) made.set(m, e = {});
  if (e[k]) return e[k];
  const f = Object.create(m), id = new THREE.Material().id;
  Object.defineProperty(f, 'id', { value: id });
  Object.defineProperty(f, 'uuid', { value: THREE.MathUtils.generateUUID() });
  f.lodBase = m;
  f.onBeforeCompile = (sh, r) => { m.onBeforeCompile(sh, r); lodPatch(sh, far); };
  f.customProgramCacheKey = () => m.customProgramCacheKey() + '|lod' + k + (m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile ? '' : m.type);
  return (e[k] = f);
}
// 街区の素材を、入れ替わりつき（on）か元の素材に付け替える
export function lodGroup(grp, on) {
  grp.traverse((o) => { if (o.isMesh && o.material && !Array.isArray(o.material)) { const b = o.material.lodBase || o.material; o.material = on ? lodMat(b) : b; } });
}
