// 地図の航空写真（昼・夜）。街の 3D を真上からレンダーした画像を、見えている所だけ読み込んで並べる
// 画像は tools/aerial で作る（assets/map/<d|n>/<段>/<x>_<z>.avif）。段 0 = 800m 四方、1 段ごとに 4 倍の広さ
import { MAP_V, TILES, SEA } from './aerialidx.js';

const SIZE = [800, 3200, 12800, 76800], MPP = [1.4, 5, 20, 80];
const has = TILES.map((r) => ({ ...r, b: Uint8Array.from(atob(r.bits), (c) => c.charCodeAt(0)) }));
const exists = (l, x, z) => { const h = has[l], i = x - h.x0, j = z - h.z0; if (i < 0 || j < 0 || i >= h.w || j >= h.h) return false; const n = j * h.w + i; return (h.b[n >> 3] >> (n & 7) & 1) === 1; };

export class Aerial {
  constructor(low) {
    this.max = low ? 30 : 56; this.cache = new Map(); this.busy = 0; this.queue = []; this.onload = null; this.stamp = 0;
    this.base = new URL('./assets/map/', import.meta.url).href;
  }
  // 画像。まだなら読み込みを頼んで null
  get(n, l, x, z, want = true) {
    const k = n + l + '/' + x + '_' + z; let e = this.cache.get(k);
    if (e) { e.t = this.stamp; if (e.fail && performance.now() > e.fail) { e.fail = 0; this.queue.push(e); this.pump(); } return e.img; }
    if (!want) return null;
    e = { k, url: `${this.base}${n}/${l}/${x}_${z}.avif?v=${MAP_V}`, img: null, t: this.stamp, fail: 0, keep: l === 3 };
    this.cache.set(k, e); this.queue.push(e); this.pump();
    return null;
  }
  pump() {
    while (this.busy < 4 && this.queue.length) {
      const e = this.queue.pop(); // 新しく頼まれた物（今見えている所）から
      if (this.cache.get(e.k) !== e) continue;
      if (this.stamp - e.t > 40 && !e.keep) { this.cache.delete(e.k); continue; } // もう見えていない
      this.busy++;
      fetch(e.url).then((r) => { if (!r.ok) throw 0; return r.blob(); }).then((b) => createImageBitmap(b)).then((im) => {
        if (this.cache.get(e.k) !== e) im.close(); else { e.img = im; this.trim(); if (this.onload) this.onload(); }
      }, () => { e.fail = performance.now() + 8000; }).finally(() => { this.busy--; this.pump(); });
    }
  }
  trim() {
    if (this.cache.size <= this.max) return;
    const L = [...this.cache.values()].filter((e) => e.img && !e.keep && e.t < this.stamp).sort((a, b) => a.t - b.t);
    for (const e of L) { if (this.cache.size <= this.max) break; e.img.close(); this.cache.delete(e.k); }
  }
  // c は m 単位・x が右・z が下の座標。中心 (cx, cz) から R まで。いちばん粗い全体の画像がまだなら false
  draw(c, cx, cz, R, s, night) {
    this.stamp++;
    const n = night ? 'n' : 'd';
    if (!this.get(n, 3, 0, 0)) { if (!this.get(n === 'n' ? 'd' : 'n', 3, 0, 0, false)) return false; }
    let l = 0; while (l < 3 && MPP[l + 1] * s < 1.5) l++;
    c.fillStyle = SEA[n]; c.fillRect(cx - R * 1.5, cz - R * 1.5, R * 3, R * 3);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    const S = SIZE[l], e = 0.6 / s, H = SIZE[3] / 2;
    if (l === 3) { const im = this.get(n, 3, 0, 0); if (im) c.drawImage(im, -H, -H, H * 2, H * 2); return true; }
    for (let z = Math.floor((cz - R) / S); z <= Math.floor((cz + R) / S); z++) for (let x = Math.floor((cx - R) / S); x <= Math.floor((cx + R) / S); x++) {
      if (!exists(l, x, z)) continue;
      const px = x * S, pz = z * S, im = this.get(n, l, x, z);
      if (im) { c.drawImage(im, px, pz, S + e, S + e); continue; }
      // まだなら、読み込み済みの粗い画像を引き伸ばす
      let ok = false;
      for (let q = l + 1; q <= 3 && !ok; q++) {
        const Q = SIZE[q], qx = q === 3 ? 0 : Math.floor(px / Q), qz = q === 3 ? 0 : Math.floor(pz / Q), ox = q === 3 ? -H : qx * Q, oz = q === 3 ? -H : qz * Q;
        const big = this.get(n, q, qx, qz, q === l + 1 && (q === 3 || exists(q, qx, qz))); if (!big) continue;
        const f = big.width / Q; c.drawImage(big, (px - ox) * f, (pz - oz) * f, S * f, S * f, px, pz, S + e, S + e); ok = true;
      }
    }
    return true;
  }
}
