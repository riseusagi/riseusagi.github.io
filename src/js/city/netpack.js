// 車と人の位置をまとめて小さなバイナリにする（ホスト → 参加者）。1 通は 1.1KB まで: 大きいと回線で分けられ、どれか 1 つ欠けると全部捨てられる
// 先頭: 種類 u8・車の数 u8・人の数 u8・空き・通し番号 u16・空き u16・時刻 ms u32。車 32 バイト・人 28 バイト
const HEAD = 12, CAR = 32, PED = 28, MAX = 1100;
const i16 = (v) => Math.max(-32767, Math.min(32767, Math.round(v))), i8 = (v) => Math.max(-127, Math.min(127, Math.round(v))), u8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
// cars: [番号, 印, x, y, z, 四元数 4, 速さ 3]　peds: networld.js の人の並び（16 個）
export function pack(cars, peds, seq, ms) {
  const out = []; let c = 0, p = 0;
  while (c < cars.length || p < peds.length) {
    let size = HEAD; const c0 = c, p0 = p;
    while (c < cars.length && size + CAR <= MAX) { c++; size += CAR; }
    while (p < peds.length && size + PED <= MAX) { p++; size += PED; }
    const b = new ArrayBuffer(size), d = new DataView(b); let o = HEAD;
    d.setUint8(0, 1); d.setUint8(1, c - c0); d.setUint8(2, p - p0); d.setUint16(4, seq & 65535); d.setUint32(8, ms >>> 0);
    for (let i = c0; i < c; i++, o += CAR) {
      const e = cars[i]; d.setUint32(o, e[0]); d.setUint16(o + 4, e[1]);
      for (let k = 0; k < 3; k++) d.setFloat32(o + 6 + k * 4, e[2 + k]);
      for (let k = 0; k < 4; k++) d.setInt16(o + 18 + k * 2, i16(e[5 + k] * 32767));
      for (let k = 0; k < 3; k++) d.setInt16(o + 26 + k * 2, i16(e[9 + k] * 50));
    }
    for (let i = p0; i < p; i++, o += PED) {
      const e = peds[i]; d.setUint32(o, e[0]);
      for (let k = 0; k < 3; k++) d.setFloat32(o + 4 + k * 4, e[1 + k]);
      d.setInt16(o + 16, i16(Math.atan2(Math.sin(e[4]), Math.cos(e[4])) * 10000)); d.setUint8(o + 18, u8(e[5] * 10));
      d.setUint8(o + 19, (e[7] < 0 ? 1 : 0) | (e[15] ? 2 : 0) | (e[14] & 3) << 2 | (e[9] & 15) << 4);
      [6, 8, 10, 11, 12, 13].forEach((k, j) => d.setInt8(o + 20 + j, i8(e[k] * 100)));
    }
    out.push(b);
  }
  return out;
}
export function unpack(b) {
  if (!(b instanceof ArrayBuffer) || b.byteLength < HEAD) return null;
  const d = new DataView(b), nc = d.getUint8(1), np = d.getUint8(2);
  if (d.getUint8(0) !== 1 || b.byteLength !== HEAD + nc * CAR + np * PED) return null;
  const m = { q: d.getUint16(4), T: d.getUint32(8), c: [], p: [] }; let o = HEAD;
  for (let i = 0; i < nc; i++, o += CAR) {
    const e = [d.getUint32(o), d.getUint16(o + 4)];
    for (let k = 0; k < 3; k++) e.push(d.getFloat32(o + 6 + k * 4));
    for (let k = 0; k < 4; k++) e.push(d.getInt16(o + 18 + k * 2) / 32767);
    for (let k = 0; k < 3; k++) e.push(d.getInt16(o + 26 + k * 2) / 50);
    if (e.every(Number.isFinite)) m.c.push(e);
  }
  for (let i = 0; i < np; i++, o += PED) {
    const f = d.getUint8(o + 19), v = [0, 1, 2, 3, 4, 5].map((j) => d.getInt8(o + 20 + j) / 100);
    const e = [d.getUint32(o), d.getFloat32(o + 4), d.getFloat32(o + 8), d.getFloat32(o + 12), d.getInt16(o + 16) / 10000, d.getUint8(o + 18) / 10, v[0], f & 1 ? -1 : 1, v[1], f >> 4, v[2], v[3], v[4], v[5], f >> 2 & 3, f & 2 ? 1 : 0];
    if (e.every(Number.isFinite)) m.p.push(e);
  }
  return m;
}
// 遅れて届いた古い知らせか（通し番号は 65536 で 1 周する）
export const older = (q, last) => { if (last === undefined) return false; const d = (q - last) & 65535; return d === 0 || d > 32768; };
// いつもより遅れて届いた分（秒）。送った時刻との差の最小を基準にする。位置の先読みに足して、届く間隔のばらつきによるカクつきを消す
export class Late {
  constructor() { this.m = new Map(); }
  of(id, T) {
    if (typeof T !== 'number' || !Number.isFinite(T)) return 0;
    const off = performance.now() - T, b = this.m.get(id), base = b === undefined || off < b || off - b > 5000 ? off : b + 0.05; // 少しずつゆるめて、時計のずれに付いていく
    this.m.set(id, base); return Math.max(0, Math.min(0.15, (off - base) / 1000));
  }
  drop(id) { this.m.delete(id); }
}
