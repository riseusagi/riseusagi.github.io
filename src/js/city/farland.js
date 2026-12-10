// 遠くの山（未開拓地）を見せる低解像度の地形。チャンクが読み込まれていない外側だけに描く
import * as THREE from 'three';
import { smoothHeightAt, wildAt, waterAt, coastDist } from './world.js';
import { wildFog } from './materials.js';

const N = 100, HALF = 3000, ST = (HALF * 2) / N;

export class FarLand {
  constructor(scene, colorFn) {
    this.colorFn = colorFn;
    const nv = (N + 1) * (N + 1);
    this.uHole = { value: 400 };
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    wildFog(mat, true, (sh) => {
      sh.uniforms.uHole = this.uHole;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFarW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFarW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFarW; uniform float uHole;')
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (length(vFarW.xz - cameraPosition.xz) < uHole) discard;');
    });
    this.mat = mat;
    // 2 枚を交互に作り直す（作っている途中のものは見せない）
    this.bufs = [0, 1].map(() => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      g.setAttribute('wild', new THREE.BufferAttribute(new Float32Array(nv), 1));
      const idx = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i;
        idx.push(a, a + N + 1, a + N + 2, a, a + N + 2, a + 1);
      }
      g.setIndex(idx);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), HALF * 1.6);
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false; m.visible = false; m.matrixAutoUpdate = false;
      m.receiveShadow = false; m.castShadow = false;
      scene.add(m);
      return { g, m, H: new Float32Array((N + 3) * (N + 3)), cx: 0, cz: 0 };
    });
    this.cur = -1; this.job = null;
  }
  // 中心を 400m 単位で追いかけ、離れたら裏で作り直す。1 フレームに budget ms まで
  update(px, pz, holeR, budget = 2.5) {
    this.uHole.value = Math.max(0, holeR);
    const cx = Math.round(px / 400) * 400, cz = Math.round(pz / 400) * 400;
    const C = this.cur >= 0 ? this.bufs[this.cur] : null;
    if (!this.job && (!C || C.cx !== cx || C.cz !== cz)) {
      const bi = this.cur === 0 ? 1 : 0;
      this.job = { b: this.bufs[bi], bi, cx, cz, row: 0, phase: 0 };
      this.job.b.cx = cx; this.job.b.cz = cz;
    }
    if (!this.job) return;
    const t0 = performance.now(), J = this.job, b = J.b, W = N + 3;
    const x0 = J.cx - HALF, z0 = J.cz - HALF;
    while (performance.now() - t0 < budget) {
      if (J.phase === 0) {
        // 高さ（法線用に 1 マス外側まで）
        const j = J.row;
        for (let i = 0; i < W; i++) b.H[j * W + i] = smoothHeightAt(x0 + (i - 1) * ST, z0 + (j - 1) * ST);
        if (++J.row >= W) { J.phase = 1; J.row = 0; }
      } else {
        const j = J.row, P = b.g.attributes.position.array, Nn = b.g.attributes.normal.array, Cc = b.g.attributes.color.array, Ww = b.g.attributes.wild.array;
        for (let i = 0; i <= N; i++) {
          const k = j * (N + 1) + i, x = x0 + i * ST, z = z0 + j * ST;
          const h = b.H[(j + 1) * W + i + 1];
          const hx = b.H[(j + 1) * W + i + 2] - b.H[(j + 1) * W + i], hz = b.H[(j + 2) * W + i + 1] - b.H[j * W + i + 1];
          const il = 1 / Math.sqrt(hx * hx + 4 * ST * ST + hz * hz);
          const nx = -hx * il, ny = 2 * ST * il, nz = -hz * il;
          const w = wildAt(x, z);
          // 湖・川は水面の高さで水の色に（海は Sea が描く）
          const q = waterAt(x, z);
          const wet = q && q.kind !== 1 && h < q.level;
          const hh = wet ? q.level : h;
          // 内側（チャンクと重なるところ）は少し沈めてはみ出さないようにする
          P[k * 3] = x - J.cx; P[k * 3 + 1] = hh - 2.5; P[k * 3 + 2] = z - J.cz;
          Nn[k * 3] = wet ? 0 : nx; Nn[k * 3 + 1] = wet ? 1 : ny; Nn[k * 3 + 2] = wet ? 0 : nz;
          const c = wet ? [0.1, 0.22, 0.25] : this.colorFn(x, z, ny, h, Math.max(w, 0.09));
          Cc[k * 3] = c[0]; Cc[k * 3 + 1] = c[1]; Cc[k * 3 + 2] = c[2];
          // 海岸の近くも描く（海との間にすき間ができないように）
          Ww[k] = Math.max(Math.min(1, w * 2.5), coastDist(x, z) < 1600 ? 0.5 : 0);
        }
        if (++J.row > N) {
          for (const n of ['position', 'normal', 'color', 'wild']) b.g.attributes[n].needsUpdate = true;
          b.m.matrix.makeTranslation(J.cx, 0, J.cz); b.m.matrixWorld.copy(b.m.matrix);
          b.m.visible = true;
          if (this.cur >= 0 && this.cur !== J.bi) this.bufs[this.cur].m.visible = false;
          this.cur = J.bi; this.job = null;
          break;
        }
      }
    }
  }
}
