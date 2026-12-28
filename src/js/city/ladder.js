// ビルの外壁の梯子。道路の側ではなく、ビルとビルの隙間の壁に付く。地面から屋上まで登れる。
// 形は 3m ごとの部品 2 種類だけで、proppool.js が種類ごとに 1 回で描く。壁より外に当たり判定は無い（登るのは main.js の ladderStep）
import * as THREE from 'three';
import { mergeColored } from './meshbuilder.js';
import { smoothHeightAt, CURB, G } from './world.js';
import { clamp } from './noise.js';

export const RUNG = 0.3, OUT = 0.22, BODY = 0.6; // 段の間隔・壁から段まで・壁から登る人の体まで
const SEG = 3, RAIL = 0.23;
const h1 = (x, z, k) => { const s = Math.sin(Math.round(x * 10) * 12.9898 + Math.round(z * 10) * 78.233 + k * 37.719) * 43758.5453; return s - Math.floor(s); };
export const ladderRoll = (x, z, k) => h1(x, z, k);

// 部品（+Z が壁の外。原点は壁の面・部品の下の端）
export function ladderGeos() {
  const C = 0x9aa1a6, D = 0x858c92, box = (w, h, d, x, y, z, c = C) => ({ geo: new THREE.BoxGeometry(w, h, d).translate(x, y, z), color: c });
  const base = [];
  for (const s of [-1, 1]) { base.push(box(0.03, SEG, 0.065, s * RAIL, SEG / 2, OUT)); for (const y of [0.75, 2.25]) { base.push(box(0.025, 0.05, OUT, s * RAIL, y, OUT / 2, D)); base.push(box(0.09, 0.12, 0.012, s * RAIL, y, 0.006, D)); } }
  for (let i = 0; i < SEG / RUNG - 0.5; i++) base.push(box(RAIL * 2, 0.028, 0.028, 0, RUNG * (i + 0.5), OUT));
  // 屋上の端: 縦の棒だけ少し上へ出す（安全柵・手すりは付けない）
  const top = [-1, 1].map((q) => box(0.03, 0.22, 0.065, q * RAIL, 0.11, OUT));
  return { base: mergeColored(base), top: mergeColored(top) };
}

// fp（傾いていない建物の箱）の壁のうち side 側に梯子を付ける。side: [nx, nz]。t: 壁に沿った位置 −1..1、y0: 足もとの高さ（なければ地面）
export function wallLadder(fp, side, t, y0, y1, st, blocked) {
  const [nx, nz] = side, half = nx ? fp.hz : fp.hx;
  if (half < 1.5) return null;
  for (let k = 0; k < 5; k++) {
    const u = clamp(t + [0, 0.25, -0.25, 0.5, -0.5][k], -0.8, 0.8) * (half - 0.7);
    const x = fp.x + (nx ? nx * fp.hx : u), z = fp.z + (nz ? nz * fp.hz : u);
    if (blocked && blocked(x - nx * 0.8, z - nz * 0.8)) continue; // 登った先に屋上の設備がある
    const g = y0 ?? smoothHeightAt(x + nx * BODY, z + nz * BODY) + CURB;
    const n = Math.floor((y1 - g - 0.2) / RUNG); if (n < 10) return null;
    return { x, z, nx, nz, g, y0: y1 - n * RUNG, y1, yaw: Math.atan2(nx, nz), s: st };
  }
  return null;
}
// 屋上の設備（deco）が (x, z) の近くにあるか
export const decoNear = (list, from, y) => (x, z) => { for (let i = from; i < list.length; i++) { const s = list[i]; if (s.deco && s.maxY > y + 0.1 && s.minY < y + 1.8 && x > s.minX - 0.6 && x < s.maxX + 0.6 && z > s.minZ - 0.6 && z < s.maxZ + 0.6) return true; } return false; };

// 部品のならび（buildProps から）
export function ladderParts(ls) {
  const o = { base: [], top: [] };
  for (const l of ls || []) {
    if (l.s.dead) continue;
    const put = (k, y) => o[k].push({ x: l.x, y, z: l.z, yaw: l.yaw });
    let y = l.y1 - SEG;
    for (; y > l.y0 + 0.01; y -= SEG) put('base', y);
    put('base', l.y0); // いちばん下は、段の位置をそろえて重ねる
    put('top', l.y1);
  }
  return o;
}

// (x, y, z) の人が使える梯子。mode: 'up' 下・途中から登る / 'down' 屋上から降りる
export function ladderAt(chunks, x, y, z) {
  const ch = chunks.get(Math.floor(x / G), Math.floor(z / G)); if (!ch || !ch.ladders) return null;
  for (const l of ch.ladders) {
    if (l.s.dead) continue;
    const dx = x - l.x, dz = z - l.z, out = dx * l.nx + dz * l.nz, lat = Math.abs(dx * l.nz - dz * l.nx);
    if (lat > 0.7) continue;
    if (out > 0.1 && out < 1.25 && y > l.g - 0.6 && y < l.y1 - 1.1) return { l, mode: 'up', out, lat };
    if (out > -1.5 && out < 0.35 && Math.abs(y - l.y1) < 0.4) return { l, mode: 'down', out, lat };
  }
  return null;
}
