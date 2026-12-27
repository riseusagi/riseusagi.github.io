// 遠くの山（未開拓地）を見せる低解像度の地形。チャンクが読み込まれていない外側だけに描く
import * as THREE from 'three';
import { smoothHeightAt, wildAt, waterAt, coastDist, airSink } from './world.js';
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
      // 三角形の並び。チャンクが描いている内側（穴）のマスは並べない（trim）
      const ia = new THREE.BufferAttribute(new Uint16Array(N * N * 6), 1).setUsage(THREE.DynamicDrawUsage);
      g.setIndex(ia);
      this.fillIndex(g, Infinity, 0, 0, 0, 0);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), HALF * 1.6);
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false; m.visible = false; m.matrixAutoUpdate = false; m.renderOrder = 1; // チャンクのあとに描く
      m.receiveShadow = false; m.castShadow = false;
      m.userData.city = true; scene.add(m);
      return { g, m, H: new Float32Array((N + 3) * (N + 3)), cx: 0, cz: 0 };
    });
    this.cur = -1; this.job = null;
  }
  // 穴（カメラから r 以内）にまるごと入るマスを除いて三角形を並べる。gx, gz: この地形の中心、px, pz: カメラ
  fillIndex(g, r, gx, gz, px, pz) {
    const a = g.index.array, r2 = (r - 2) * (r - 2);
    let n = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (r2 < 1e12) {
        const x0 = gx - HALF + i * ST - px, x1 = x0 + ST, z0 = gz - HALF + j * ST - pz, z1 = z0 + ST;
        const fx = Math.max(x0 * x0, x1 * x1), fz = Math.max(z0 * z0, z1 * z1);
        if (fx + fz < r2) continue; // いちばん遠い角まで穴の中
      }
      const k = j * (N + 1) + i;
      a[n++] = k; a[n++] = k + N + 1; a[n++] = k + N + 2; a[n++] = k; a[n++] = k + N + 2; a[n++] = k + 1;
    }
    g.index.clearUpdateRanges(); g.index.addUpdateRange(0, n); g.index.needsUpdate = true;
    g.setDrawRange(0, n);
  }
  // 中心を 400m 単位で追いかけ、離れたら裏で作り直す。1 フレームに budget ms まで
  update(px, pz, holeR, budget = 2.5) {
    this.uHole.value = Math.max(0, holeR);
    // 見せている地形の穴の中の三角形を外す（カメラが 30m 動くか、穴の大きさが変わったら並べ直す）
    const Cb = this.cur >= 0 ? this.bufs[this.cur] : null;
    if (Cb && (Cb.tr === undefined || Math.hypot(px - Cb.tx, pz - Cb.tz) > 30 || Math.abs(holeR - Cb.tr) > 10)) {
      Cb.tx = px; Cb.tz = pz; Cb.tr = holeR;
      this.fillIndex(Cb.g, holeR - 30, Cb.cx, Cb.cz, px, pz);
    }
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
        for (let i = 0; i < W; i++) { const x = x0 + (i - 1) * ST, z = z0 + (j - 1) * ST; b.H[j * W + i] = smoothHeightAt(x, z) + airSink(x, z); } // 空港の土地は空港の見た目の下へ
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
          b.tx = px; b.tz = pz; b.tr = holeR; this.fillIndex(b.g, holeR - 30, J.cx, J.cz, px, pz); b.m.visible = true; // 見せる前に穴を並べ直す
          if (this.cur >= 0 && this.cur !== J.bi) this.bufs[this.cur].m.visible = false;
          this.cur = J.bi; this.job = null;
          break;
        }
      }
    }
  }
}
