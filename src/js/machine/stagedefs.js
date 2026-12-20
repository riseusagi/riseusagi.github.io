// マシンバトル: ステージ 4 つの形（three を使わない。当たり判定と見た目の両方がこれを使う）
// boxes: { c:[中心], h:[半分の大きさ], q?:[回転], m:'材質' }  hf: 高さの格子（荒野）
import { q4, rng, DEG } from './m3.js';

export const STAGES = [
  { id: 'arena', name: '闘技場', desc: '壁と柱だけのシンプルなアリーナ' },
  { id: 'waste', name: '荒野', desc: '丘・坂・岩のある起伏の大地' },
  { id: 'factory', name: '工場', desc: '建物と高い通路。隠れたり上から狙ったり' },
  { id: 'sky', name: '空中', desc: '浮かんだ足場。落ちたら負け' },
];

const B = (c, h, m = 'concrete', q) => ({ c, h, m, ...(q ? { q } : {}) });
const ring = (n, r, y = 0, a0 = 0) => Array.from({ length: n }, (_, i) => { const a = a0 + (i / n) * Math.PI * 2; return { p: [Math.cos(a) * r, y, Math.sin(a) * r], yaw: -a - Math.PI / 2 }; });

export function makeStage(id, seed = 1) {
  const R = rng(seed * 7919 + 13);
  const S = { id, boxes: [], hf: null, killY: -30, spawns: [], size: 160, sky: '#9fb4c8', fog: [80, 380], groundY: (x, z) => 0 };
  if (id === 'arena') {
    S.boxes.push(B([0, -1, 0], [80, 1, 80], 'floor'));
    for (const s of [-1, 1]) { S.boxes.push(B([s * 80, 4, 0], [1, 5, 81], 'wall')); S.boxes.push(B([0, 4, s * 80], [81, 5, 1], 'wall')); }
    for (const p of ring(6, 30, 0, Math.PI / 6)) S.boxes.push(B([p.p[0], 4, p.p[2]], [2, 4, 2], 'metal'));
    for (const p of ring(8, 50, 0, 0)) S.boxes.push(B([p.p[0], 0.7, p.p[2]], [3, 0.7, 0.5], 'concrete', q4.axis([0, 1, 0], -Math.atan2(p.p[2], p.p[0]) + Math.PI / 2)));
    // 坂（台へ上がる）
    S.boxes.push(B([0, 1.5, 0], [9, 1.5, 9], 'metal'));
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2, q = q4.mul(q4.axis([0, 1, 0], a), q4.axis([1, 0, 0], 12 * DEG));
      const d = q4.rot(q4.axis([0, 1, 0], a), [0, 0, 15.4]);
      S.boxes.push(B([d[0], 1.1, d[2]], [4, 0.35, 7], 'ramp', q));
    }
    S.spawns = ring(8, 62);
    S.groundY = (x, z) => (Math.abs(x) < 9 && Math.abs(z) < 9 ? 3 : 0);
  } else if (id === 'waste') {
    const N = 64, size = 300, h = new Float32Array((N + 1) * (N + 1));
    // なめらかな乱数の山（いくつかの山の和）
    const hills = Array.from({ length: 26 }, () => ({ x: (R() - 0.5) * size, z: (R() - 0.5) * size, r: 15 + R() * 45, a: (R() < 0.3 ? -1 : 1) * (2 + R() * 9) }));
    const H = (x, z) => {
      let y = 0;
      for (const k of hills) { const d2 = ((x - k.x) ** 2 + (z - k.z) ** 2) / (k.r * k.r); y += k.a * Math.exp(-d2 * 1.6); }
      const e = Math.max(Math.abs(x), Math.abs(z)) / (size / 2); // 外がわは崖
      if (e > 0.86) y += ((e - 0.86) / 0.14) ** 2 * 30;
      return y;
    };
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = -size / 2 + (i / N) * size, z = -size / 2 + (j / N) * size;
      h[i * (N + 1) + j] = H(x, z); // i が X、j が Z（Rapier の高さの格子は列ごと: heights[i*(n+1)+j] の i が X）
    }
    S.hf = { n: N, size, h };
    S.groundY = (x, z) => {
      const fx = ((x + size / 2) / size) * N, fz = ((z + size / 2) / size) * N;
      const i = Math.max(0, Math.min(N - 1, Math.floor(fx))), j = Math.max(0, Math.min(N - 1, Math.floor(fz)));
      const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j));
      const g = (a, b) => h[a * (N + 1) + b];
      // Rapier の三角形の分け方にそろえず、平均でよい（出す高さを決めるだけ）
      return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
    };
    for (let k = 0; k < 34; k++) {
      const x = (R() - 0.5) * size * 0.8, z = (R() - 0.5) * size * 0.8;
      if (Math.hypot(x, z) > 70 && Math.hypot(x, z) < 100) continue; // 出る場所の近くはあける
      const s = 1.5 + R() * 4;
      S.boxes.push(B([x, S.groundY(x, z) + s * 0.4, z], [s * (0.7 + R() * 0.6), s * (0.5 + R() * 0.5), s * (0.7 + R() * 0.6)], 'rock', q4.norm([R() - 0.5, R() - 0.5, R() - 0.5, 1.5])));
    }
    S.spawns = ring(8, 85).map((s) => ({ ...s, p: [s.p[0], S.groundY(s.p[0], s.p[2]), s.p[2]] }));
    S.size = size; S.sky = '#d8b98e'; S.fog = [90, 330];
  } else if (id === 'factory') {
    S.boxes.push(B([0, -1, 0], [95, 1, 95], 'floor'));
    for (const s of [-1, 1]) { S.boxes.push(B([s * 95, 6, 0], [1, 7, 96], 'wall')); S.boxes.push(B([0, 6, s * 95], [96, 7, 1], 'wall')); }
    // 建物（3×3 の街区。まん中は広場）
    const tops = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      if (!i && !j) continue;
      const w = 10 + R() * 8, d = 10 + R() * 8, hh = 6 + R() * 10;
      const c = [i * 52 + (R() - 0.5) * 6, hh / 2, j * 52 + (R() - 0.5) * 6];
      S.boxes.push(B(c, [w / 2, hh / 2, d / 2], 'building'));
      tops.push({ c, w, d, hh });
    }
    // 屋上どうしをつなぐ通路と、地面からの坂
    for (let k = 0; k < tops.length; k++) {
      const a = tops[k], b = tops[(k + 1) % tops.length];
      const y = Math.min(a.hh, b.hh) - 0.3, dx = b.c[0] - a.c[0], dz = b.c[2] - a.c[2], L = Math.hypot(dx, dz);
      if (L > 60) continue;
      S.boxes.push(B([(a.c[0] + b.c[0]) / 2, y, (a.c[2] + b.c[2]) / 2], [2.6, 0.3, L / 2], 'grate', q4.axis([0, 1, 0], Math.atan2(dx, dz))));
    }
    for (const t of tops.filter((_, k) => k % 2 === 0)) {
      const len = t.hh / Math.sin(18 * DEG), dir = Math.sign(t.c[0]) || 1;
      const ang = 18 * DEG, cx = t.c[0] - dir * (t.w / 2 + Math.cos(ang) * len / 2), cy = t.hh / 2 - 0.2;
      S.boxes.push(B([cx, cy, t.c[2]], [len / 2, 0.35, 3], 'ramp', q4.axis([0, 0, 1], dir * ang)));
    }
    for (let k = 0; k < 22; k++) {
      const x = (R() - 0.5) * 170, z = (R() - 0.5) * 170;
      if (tops.some((t) => Math.abs(x - t.c[0]) < t.w / 2 + 6 && Math.abs(z - t.c[2]) < t.d / 2 + 6) || Math.hypot(x, z) > 60 && Math.hypot(x, z) < 72) continue;
      const stack = R() < 0.3 ? 2 : 1;
      for (let s = 0; s < stack; s++) S.boxes.push(B([x, 1.3 + s * 2.6, z], [1.25, 1.3, 3.1], 'container' + (k % 4), q4.axis([0, 1, 0], (R() < 0.5 ? 0 : Math.PI / 2) + (R() - 0.5) * 0.3)));
    }
    S.spawns = ring(8, 66, 0, Math.PI / 8);
    S.sky = '#8e9aa8'; S.fog = [70, 300];
  } else if (id === 'sky') {
    S.boxes.push(B([0, -1.5, 0], [22, 1.5, 22], 'skyplat'));
    const plats = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, r = 58, y = [0, 6, -4, 10, 2, -6, 8, -2][i];
      const c = [Math.cos(a) * r, y - 1.25, Math.sin(a) * r];
      S.boxes.push(B(c, [10, 1.25, 10], 'skyplat'));
      plats.push(c);
    }
    // 橋（中央と、となりどうし）
    const bridge = (a, b, w) => {
      const top = (p) => [p[0], p[1] + (p === a || p === b ? 1.25 : 0), p[2]];
      const A = top(a), Bp = top(b), dx = Bp[0] - A[0], dy = Bp[1] - A[1], dz = Bp[2] - A[2], L = Math.hypot(dx, dz);
      const q = q4.mul(q4.axis([0, 1, 0], Math.atan2(dx, dz)), q4.axis([1, 0, 0], -Math.atan2(dy, L)));
      S.boxes.push(B([(A[0] + Bp[0]) / 2, (A[1] + Bp[1]) / 2 - 0.3, (A[2] + Bp[2]) / 2], [w, 0.3, Math.hypot(L, dy) / 2], 'grate', q));
    };
    for (let i = 0; i < 8; i += 2) bridge([0, -1.25, 0], plats[i], 2.5);
    for (let i = 0; i < 8; i++) if (i % 2) bridge(plats[i], plats[(i + 1) % 8], 2);
    for (let k = 0; k < 14; k++) { const a = R() * Math.PI * 2, r = 25 + R() * 60; S.boxes.push(B([Math.cos(a) * r, -18 + R() * 30, Math.sin(a) * r], [1 + R() * 3, 1 + R() * 2, 1 + R() * 3], 'rock', q4.norm([R() - 0.5, R() - 0.5, R() - 0.5, 1]))); }
    S.spawns = plats.map((c) => ({ p: [c[0], c[1] + 1.25, c[2]], yaw: -Math.atan2(c[2], c[0]) - Math.PI / 2 }));
    S.killY = -40; S.sky = '#7fb2e6'; S.fog = [120, 520];
  }
  return S;
}
