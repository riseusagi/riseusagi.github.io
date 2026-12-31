// 街の小物と木の共有ジオメトリ
import * as THREE from 'three';
import { mergeColored } from './meshbuilder.js';
import { rng } from './noise.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
function M4(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}

function blobCrown(r, cy, n, seed, detail, colors) {
  const R = rng(seed);
  const parts = [];
  for (let k = 0; k < n; k++) {
    let g = new THREE.IcosahedronGeometry(1, detail);
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    g = mergeVertices(g);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i);
      const f = 1 + (Math.sin(_v.x * 5.1 + seed + k) * Math.cos(_v.y * 4.3 - k) * Math.sin(_v.z * 3.7 + k * 2)) * 0.16;
      pos.setXYZ(i, _v.x * f, _v.y * f, _v.z * f);
    }
    g.computeVertexNormals();
    const a = (k / n) * Math.PI * 2 + R();
    const rr = k === 0 ? 0 : r * 0.55;
    const s = r * (k === 0 ? 1 : 0.62 + R() * 0.25);
    parts.push({
      geo: g, color: colors[k % colors.length],
      matrix: M4(Math.cos(a) * rr, cy + (k === 0 ? 0 : (R() - 0.3) * r * 0.6), Math.sin(a) * rr, R(), R(), R(), s, s * 0.85, s),
      jitter: (i, y) => 0.75 + 0.35 * Math.min(1, Math.max(0, (y - cy + r) / (2 * r))),
    });
  }
  return parts;
}

export function createPropGeos() {
  const P = {};
  // 街灯（腕は +X 方向）
  P.lamp = {
    geo: mergeColored([
      { geo: new THREE.CylinderGeometry(0.08, 0.13, 8, 8).translate(0, 4, 0), color: 0x41464b },
      { geo: new THREE.CylinderGeometry(0.2, 0.25, 0.55, 8).translate(0, 0.27, 0), color: 0x2f3337 },
      { geo: new THREE.BoxGeometry(2.3, 0.09, 0.09), matrix: M4(1.1, 7.86, 0, 0, 0, -0.05), color: 0x41464b },
      { geo: new THREE.BoxGeometry(0.78, 0.17, 0.38), matrix: M4(2.25, 7.83, 0), color: 0x2b2f33 },
    ]),
    bulb: new THREE.BoxGeometry(0.62, 0.05, 0.28).translate(2.25, 7.72, 0),
    half: [0.15, 4, 0.15], cy: 4, mass: 170,
  };
  // 信号機（腕は +X、灯器は -Z を向く）
  P.signal = {
    geo: mergeColored([
      { geo: new THREE.CylinderGeometry(0.12, 0.16, 6.2, 8).translate(0, 3.1, 0), color: 0x3a3e42 },
      { geo: new THREE.CylinderGeometry(0.06, 0.08, 6.3, 6), matrix: M4(3.15, 6.0, 0, 0, 0, Math.PI / 2), color: 0x3a3e42 },
      { geo: new THREE.BoxGeometry(0.4, 1.15, 0.3), matrix: M4(6.0, 5.55, 0), color: 0x1b1d1f },
      { geo: new THREE.BoxGeometry(0.62, 1.4, 0.04), matrix: M4(6.0, 5.55, 0.16), color: 0x101112 },
      ...[0, 1, 2].map((k) => ({ geo: new THREE.BoxGeometry(0.3, 0.05, 0.16), matrix: M4(6.0, 5.95 - k * 0.37 + 0.15, -0.2), color: 0x1b1d1f })),
    ]),
    half: [0.17, 3.1, 0.17], cy: 3.1, mass: 320,
  };
  const lensGeo = (y) => new THREE.CylinderGeometry(0.115, 0.115, 0.04, 14).rotateX(Math.PI / 2).translate(6.0, y, -0.16);
  P.lensR = lensGeo(5.92); P.lensY = lensGeo(5.55); P.lensG = lensGeo(5.18);
  // 歩行者信号: 灯器（-Z を向く。車の信号の柱につける）と、赤い立つ人・青い歩く人の形の灯。角に柱がない三差路には低い柱を立てる
  P.pedPole = {
    geo: mergeColored([{ geo: new THREE.CylinderGeometry(0.06, 0.08, 3.1, 8).translate(0, 1.55, 0), color: 0x3a3e42 }]),
    half: [0.09, 1.55, 0.09], cy: 1.55, mass: 90,
  };
  P.pedBox = mergeColored([
    { geo: new THREE.BoxGeometry(0.36, 0.74, 0.16), matrix: M4(0, 2.7, -0.3), color: 0x1b1d1f },
    { geo: new THREE.BoxGeometry(0.07, 0.07, 0.24), matrix: M4(0, 2.94, -0.12), color: 0x3a3e42 }, { geo: new THREE.BoxGeometry(0.07, 0.07, 0.24), matrix: M4(0, 2.46, -0.12), color: 0x3a3e42 },
    ...[3.06, 2.7].map((y) => ({ geo: new THREE.BoxGeometry(0.36, 0.025, 0.12), matrix: M4(0, y, -0.43), color: 0x1b1d1f })),
  ]);
  const figure = (y, L) => mergeColored([{ geo: new THREE.CircleGeometry(0.036, 10).rotateY(Math.PI), matrix: M4(0, y + 0.105, -0.386), color: 0xffffff },
    ...L.map(([x, dy, w, h, r]) => ({ geo: new THREE.PlaneGeometry(w, h).rotateY(Math.PI), matrix: M4(x, y + dy, -0.386, 0, 0, r), color: 0xffffff }))]);
  P.pedR = figure(2.87, [[0, 0.01, 0.075, 0.11, 0], [-0.055, 0.005, 0.022, 0.11, 0], [0.055, 0.005, 0.022, 0.11, 0], [-0.02, -0.09, 0.03, 0.11, 0], [0.02, -0.09, 0.03, 0.11, 0]]);
  P.pedG = figure(2.51, [[0, 0.01, 0.06, 0.11, 0], [-0.055, 0.015, 0.022, 0.1, -0.6], [0.055, 0.015, 0.022, 0.1, 0.6], [-0.035, -0.085, 0.03, 0.12, -0.5], [0.035, -0.085, 0.03, 0.12, 0.5]]);
  // 消火栓
  P.hydrant = {
    geo: mergeColored([
      { geo: new THREE.CylinderGeometry(0.14, 0.17, 0.62, 10).translate(0, 0.31, 0), color: 0xb3261e },
      { geo: new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.62, 0), color: 0xb3261e },
      { geo: new THREE.CylinderGeometry(0.06, 0.06, 0.44, 8), matrix: M4(0, 0.45, 0, 0, 0, Math.PI / 2), color: 0xc8c8c8 },
    ]),
    half: [0.2, 0.38, 0.2], cy: 0.38, mass: 110,
  };
  P.trash = {
    geo: mergeColored([
      { geo: new THREE.CylinderGeometry(0.3, 0.27, 0.95, 12).translate(0, 0.48, 0), color: 0x2f4a3a },
      { geo: new THREE.CylinderGeometry(0.33, 0.33, 0.08, 12).translate(0, 0.98, 0), color: 0x1f2f26 },
    ]),
    half: [0.31, 0.5, 0.31], cy: 0.5, mass: 35,
  };
  P.bench = {
    geo: mergeColored([
      { geo: new THREE.BoxGeometry(1.8, 0.06, 0.45), matrix: M4(0, 0.46, 0), color: 0x7a5232 },
      { geo: new THREE.BoxGeometry(1.8, 0.4, 0.05), matrix: M4(0, 0.75, -0.22, -0.15), color: 0x7a5232 },
      { geo: new THREE.BoxGeometry(0.06, 0.46, 0.45), matrix: M4(-0.8, 0.23, 0), color: 0x2a2a2a },
      { geo: new THREE.BoxGeometry(0.06, 0.46, 0.45), matrix: M4(0.8, 0.23, 0), color: 0x2a2a2a },
    ]),
    half: [0.9, 0.5, 0.27], cy: 0.5, mass: 60,
  };
  P.mailbox = {
    geo: mergeColored([
      { geo: new THREE.BoxGeometry(0.08, 1.0, 0.08).translate(0, 0.5, 0), color: 0x5a4632 },
      { geo: new THREE.BoxGeometry(0.24, 0.24, 0.5), matrix: M4(0, 1.1, 0), color: 0x2c3e66 },
    ]),
    half: [0.14, 0.62, 0.26], cy: 0.62, mass: 25,
  };
  P.pole = {
    geo: mergeColored([
      { geo: new THREE.CylinderGeometry(0.12, 0.17, 10, 7).translate(0, 5, 0), color: 0x5b4632 },
      { geo: new THREE.BoxGeometry(2.0, 0.12, 0.12), matrix: M4(0, 9.3, 0), color: 0x4a3828 },
      ...[-0.85, -0.3, 0.3, 0.85].map((x) => ({ geo: new THREE.CylinderGeometry(0.04, 0.05, 0.2, 6).translate(x, 9.47, 0), color: 0x9fb4b8 })),
    ]),
    half: [0.16, 5, 0.16], cy: 5, mass: 380,
  };
  P.cone = {
    geo: mergeColored([
      { geo: new THREE.ConeGeometry(0.17, 0.62, 12).translate(0, 0.35, 0), color: 0xe8581b },
      { geo: new THREE.BoxGeometry(0.4, 0.04, 0.4).translate(0, 0.02, 0), color: 0x222222 },
    ]),
    half: [0.2, 0.33, 0.2], cy: 0.33, mass: 4,
  };
  // 街路樹（細い・折れる）
  {
    const crown = blobCrown(1.5, 4.0, 3, 5, 1, [0x4c7a32, 0x5b8a3a, 0x3f6a2a]);
    P.streetTree = {
      geo: mergeColored([{ geo: new THREE.CylinderGeometry(0.1, 0.15, 3.4, 6).translate(0, 1.7, 0), color: 0x5a4a3a }, ...crown]),
      half: [0.18, 1.7, 0.18], cy: 1.7, mass: 260, foliage: true,
    };
  }
  return P;
}

// 森の木（高精細と遠景用）
export function createTreeGeos() {
  const T = {};
  const decHi = (seed) => mergeColored([
    { geo: new THREE.CylinderGeometry(0.16, 0.3, 4.2, 6).translate(0, 2.1, 0), color: 0x4e3f30 },
    ...blobCrown(2.4, 5.6, 4, seed, 1, [0x3f6a2c, 0x4d7a34, 0x56823a, 0x355e26]),
  ]);
  const decLo = () => mergeColored([
    { geo: new THREE.CylinderGeometry(0.2, 0.3, 4.2, 4).translate(0, 2.1, 0), color: 0x4e3f30 },
    { geo: new THREE.IcosahedronGeometry(1, 0), matrix: M4(0, 5.7, 0, 0, 0, 0, 2.9, 2.5, 2.9), color: 0x45712f },
  ]);
  const conHi = (seed) => {
    const R = rng(seed);
    const parts = [{ geo: new THREE.CylinderGeometry(0.12, 0.25, 3, 6).translate(0, 1.5, 0), color: 0x4a3a2c }];
    for (let k = 0; k < 4; k++) {
      const r = 2.3 - k * 0.48, y = 2.6 + k * 1.75;
      const g = new THREE.ConeGeometry(r, 2.9 - k * 0.3, 9, 1);
      parts.push({ geo: g, matrix: M4(0, y + 1.4, 0, 0, R() * 3, 0), color: k % 2 ? 0x2b4f2c : 0x30562f, jitter: (i, yy) => 0.7 + 0.35 * ((yy - y) / 3 + 0.5) });
    }
    return mergeColored(parts);
  };
  const conLo = () => mergeColored([
    { geo: new THREE.CylinderGeometry(0.15, 0.25, 3, 3).translate(0, 1.5, 0), color: 0x4a3a2c },
    { geo: new THREE.ConeGeometry(2.3, 8.5, 5, 1).translate(0, 6.7, 0), color: 0x2d522e },
  ]);
  T.dec = [decHi(11), decHi(29)];
  T.decLo = decLo();
  T.con = [conHi(3), conHi(17)];
  T.conLo = conLo();
  T.bush = mergeColored(blobCrown(1.0, 0.6, 3, 41, 1, [0x46702f, 0x3b6228]));
  return T;
}
