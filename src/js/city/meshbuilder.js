// 頂点配列を直接積み上げて BufferGeometry を作る小さなヘルパー
import * as THREE from 'three';

export class MeshBuilder {
  constructor({ color = false, extra = null, extraSize = 4 } = {}) {
    this.p = []; this.n = []; this.uv = [];
    this.c = color ? [] : null;
    this.extraName = extra; this.extraSize = extraSize; this.e = extra ? [] : null;
    this.idx = [];
    this.count = 0;
    this.col = [1, 1, 1];
    this.ex = [0, 0, 0, 0];
    this.ox = 0; this.oz = 0; // ワールド座標から引く原点（チャンクのローカル座標化）
  }
  v(x, y, z, nx, ny, nz, u, w) {
    this.p.push(x - this.ox, y, z - this.oz); this.n.push(nx, ny, nz); this.uv.push(u, w);
    if (this.c) this.c.push(this.col[0], this.col[1], this.col[2]);
    if (this.e) for (let k = 0; k < this.extraSize; k++) this.e.push(this.ex[k]);
    return this.count++;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
  // 4 点の平面（法線 n 向きが表になるよう巻きを自動調整）。uvs = [u0,v0,u1,v1,u2,v2,u3,v3]
  face(P0, P1, P2, P3, nx, ny, nz, uvs) {
    const a = this.v(P0[0], P0[1], P0[2], nx, ny, nz, uvs[0], uvs[1]);
    const b = this.v(P1[0], P1[1], P1[2], nx, ny, nz, uvs[2], uvs[3]);
    const c = this.v(P2[0], P2[1], P2[2], nx, ny, nz, uvs[4], uvs[5]);
    const d = this.v(P3[0], P3[1], P3[2], nx, ny, nz, uvs[6], uvs[7]);
    const ux = P1[0] - P0[0], uy = P1[1] - P0[1], uz = P1[2] - P0[2];
    const vx = P2[0] - P0[0], vy = P2[1] - P0[1], vz = P2[2] - P0[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz >= 0) this.quad(a, b, c, d); else this.quad(a, d, c, b);
  }
  triFace(P0, P1, P2, nx, ny, nz, uvs) {
    const a = this.v(P0[0], P0[1], P0[2], nx, ny, nz, uvs[0], uvs[1]);
    const b = this.v(P1[0], P1[1], P1[2], nx, ny, nz, uvs[2], uvs[3]);
    const c = this.v(P2[0], P2[1], P2[2], nx, ny, nz, uvs[4], uvs[5]);
    const ux = P1[0] - P0[0], uy = P1[1] - P0[1], uz = P1[2] - P0[2];
    const vx = P2[0] - P0[0], vy = P2[1] - P0[1], vz = P2[2] - P0[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz >= 0) this.tri(a, b, c); else this.tri(a, c, b);
  }
  get empty() { return this.count === 0; }
  build(computeNormals = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.e) g.setAttribute(this.extraName, new THREE.Float32BufferAttribute(this.e, this.extraSize));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    if (computeNormals) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// 既存ジオメトリを頂点カラー付きで結合する（小物・木用）
export function mergeColored(parts) {
  let nv = 0, ni = 0;
  for (const { geo } of parts) { nv += geo.attributes.position.count; ni += geo.index ? geo.index.count : geo.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3();
  for (const { geo, color, matrix, jitter } of parts) {
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv;
    m.copy(matrix || new THREE.Matrix4()); nm.getNormalMatrix(m);
    const c = new THREE.Color(color);
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k).applyMatrix4(m);
      pos[(ov + k) * 3] = v.x; pos[(ov + k) * 3 + 1] = v.y; pos[(ov + k) * 3 + 2] = v.z;
      v.fromBufferAttribute(N, k).applyMatrix3(nm).normalize();
      nor[(ov + k) * 3] = v.x; nor[(ov + k) * 3 + 1] = v.y; nor[(ov + k) * 3 + 2] = v.z;
      const j = jitter ? jitter(k, pos[(ov + k) * 3 + 1]) : 1;
      col[(ov + k) * 3] = c.r * j; col[(ov + k) * 3 + 1] = c.g * j; col[(ov + k) * 3 + 2] = c.b * j;
      if (U) { uv[(ov + k) * 2] = U.getX(k); uv[(ov + k) * 2 + 1] = U.getY(k); }
    }
    if (geo.index) for (let k = 0; k < geo.index.count; k++) idx[oi + k] = geo.index.getX(k) + ov;
    else for (let k = 0; k < P.count; k++) idx[oi + k] = ov + k;
    ov += P.count; oi += geo.index ? geo.index.count : P.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}
