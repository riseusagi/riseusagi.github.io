// 手続き生成テクスチャ（Canvas）: 道路アトラス・歩道・草地・建物ファサードアトラス・ナンバープレート・粒子
import * as THREE from 'three';
import { rng } from './noise.js';
import { ROADS } from './world.js';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function tex(c, { repeat = false, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// ピクセル単位のノイズ（明るさ）
function noiseOverlay(ctx, x, y, w, h, amp, seed = 1, colored = 0) {
  const r = rng(seed);
  const img = ctx.getImageData(x, y, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amp;
    const c = colored ? (r() - 0.5) * colored : 0;
    d[i] = Math.max(0, Math.min(255, d[i] + n + c));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n - c));
  }
  ctx.putImageData(img, x, y);
}

// ---------------------------------------------------------------- 法線マップ・ラフネスマップ
// 明るさ（0..255）を高さの元にする。canvas の y は下向き・テクスチャは flipY なので v は上向き
function lumOf(ctx, W, H) {
  const d = ctx.getImageData(0, 0, W, H).data, L = new Float32Array(W * H);
  for (let i = 0, j = 0; j < L.length; i += 4, j++) L[j] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
  return L;
}
// 半分の大きさに縮めた明るさ（2×2 の平均）
function halfLum(L, W, H) {
  const w = W >> 1, h = H >> 1, o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * 2 * W + x * 2; o[y * w + x] = (L[i] + L[i + 1] + L[i + W] + L[i + W + 1]) * 0.25; }
  return o;
}
// 高さ → タンジェント空間の法線マップ（OpenGL 式: 緑 = +v）。s は強さ（高さの差 1 で傾く量）
export function normalTex(hgt, W, H, s, { wrapX = true, wrapY = true, aniso = 8 } = {}) {
  const c = canvas(W, H), ctx = c.getContext('2d'), img = ctx.createImageData(W, H), d = img.data;
  const at = (x, y) => {
    x = wrapX ? (x + W) % W : Math.max(0, Math.min(W - 1, x));
    y = wrapY ? (y + H) % H : Math.max(0, Math.min(H - 1, y));
    return hgt[y * W + x];
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // Sobel
    const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1), l = at(x - 1, y), r = at(x + 1, y), bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
    const dx = (tr + 2 * r + br - tl - 2 * l - bl) * 0.125, dy = (bl + 2 * b + br - tl - 2 * t - tr) * 0.125;
    let nx = -dx * s, ny = dy * s; const k = 1 / Math.sqrt(nx * nx + ny * ny + 1);
    const i = (y * W + x) * 4;
    d[i] = (nx * k * 0.5 + 0.5) * 255; d[i + 1] = (ny * k * 0.5 + 0.5) * 255; d[i + 2] = (k * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tx = tex(c, { srgb: false, aniso });
  tx.wrapS = wrapX ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tx.wrapT = wrapY ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return tx;
}
// ラフネスなどのデータ画像（r,g,b を 0..1 で返す関数から）
function dataTex(W, H, fn, wrapX, wrapY) {
  const c = canvas(W, H), ctx = c.getContext('2d'), img = ctx.createImageData(W, H), d = img.data, o = [0, 0, 0];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    fn(x, y, o);
    const i = (y * W + x) * 4;
    d[i] = o[0] * 255; d[i + 1] = o[1] * 255; d[i + 2] = o[2] * 255; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tx = tex(c, { srgb: false });
  tx.wrapS = wrapX ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tx.wrapT = wrapY ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return tx;
}

// タイル可能なバリューノイズ（周期 p の格子）
function makeTileNoise(size, period, seed) {
  const r = rng(seed);
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = x / size * period, fy = y / size * period;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = g[(iy % period) * period + (ix % period)], b = g[(iy % period) * period + ((ix + 1) % period)];
    const c = g[((iy + 1) % period) * period + (ix % period)], d = g[((iy + 1) % period) * period + ((ix + 1) % period)];
    out[y * size + x] = (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
  }
  return out;
}

// ---------------------------------------------------------------- 道路アトラス
// 横方向に列を並べる。u はアトラス全体の 0..1、v は 12m で 1 周期
export const ROAD_COLS = {
  0: [0, 512], 1: [512, 832], 2: [832, 1152], 3: [1152, 1408],
  plain: [1408, 1664], zebra: [1664, 1920], stop: [1940, 2028],
};
export const ROAD_ATLAS_W = 2048, ROAD_V_M = 12;
export function roadU(col, f) { const c = ROAD_COLS[col]; return (c[0] + (c[1] - c[0]) * f) / ROAD_ATLAS_W; }

export function makeRoadAtlas() {
  const W = 2048, H = 1024;
  const c = canvas(W, H), ctx = c.getContext('2d');
  // アスファルト基調 + 骨材の粒
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const r = rng(7);
  const ln = makeTileNoise(256, 16, 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const lo = ln[((y >> 2) & 255) * 256 + ((x >> 2) & 255)];
    let v = 50 + lo * 14 + (r() - 0.5) * 22;
    if (r() < 0.035) v += 30 * r();
    d[i] = v; d[i + 1] = v + 1; d[i + 2] = v + 4; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const pxm = H / ROAD_V_M;
  // 補修跡・ひび
  for (let k = 0; k < 60; k++) {
    const x = r() * W, y = r() * (H - 200), w = 20 + r() * 120, h = 30 + r() * 160;
    const pv = r() < 0.5 ? 30 : 75; // 明るさは 1 回で決める（色ごとに決めると赤や紫の四角になる）
    ctx.fillStyle = `rgba(${pv},${pv},${pv + 3},0.25)`;
    ctx.fillRect(x, y, w, h);
  }
  ctx.strokeStyle = 'rgba(20,20,22,0.5)'; ctx.lineWidth = 1.2;
  for (let k = 0; k < 90; k++) {
    let x = r() * W, y = r() * H;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 40; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  const paint = (col, cls) => {
    const [x0, x1] = ROAD_COLS[col];
    const R = ROADS[cls], hw = R.hw;
    const X = (m) => x0 + (m + hw) / (2 * hw) * (x1 - x0);
    const pm = (x1 - x0) / (2 * hw);
    // 轍（わだち）
    for (let side = -1; side <= 1; side += 2) for (let l = 0; l < R.lanes; l++) {
      const cen = side * (R.median + R.laneW * (l + 0.5));
      for (const o of [-0.85, 0.85]) {
        const g = ctx.createLinearGradient(X(cen + o - 0.4), 0, X(cen + o + 0.4), 0);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(10,10,12,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(X(cen + o - 0.4), 0, (0.8) * pm, H);
      }
      ctx.fillStyle = 'rgba(15,14,12,0.12)'; ctx.fillRect(X(cen - 0.35), 0, 0.7 * pm, H);
    }
    const line = (m, w, color, dash) => {
      ctx.fillStyle = color;
      if (!dash) ctx.fillRect(X(m - w / 2), 0, w * pm, H);
      else ctx.fillRect(X(m - w / 2), H * 0.1, w * pm, dash * pxm);
    };
    const white = 'rgba(232,232,226,0.92)', yellow = 'rgba(226,178,40,0.95)';
    if (cls === 0) {
      line(-R.median + 0.12, 0.13, yellow); line(R.median - 0.12, 0.13, yellow);
      line(-(R.median + R.laneW), 0.13, white, 3); line(R.median + R.laneW, 0.13, white, 3);
      line(-(hw - R.edge + 0.1), 0.15, white); line(hw - R.edge + 0.1, 0.15, white);
    } else if (cls === 1) {
      line(-0.11, 0.11, yellow); line(0.11, 0.11, yellow);
      line(-(hw - R.edge + 0.1), 0.14, white); line(hw - R.edge + 0.1, 0.14, white);
    } else if (cls === 2) {
      line(0, 0.13, yellow, 3);
      line(-(hw - R.edge + 0.2), 0.12, white); line(hw - R.edge + 0.2, 0.12, white);
    } else {
      line(0, 0.12, 'rgba(226,178,40,0.8)', 2.5);
    }
    // 路肩側を少し明るく（砂ぼこり）
    for (const s of [-1, 1]) {
      const g = ctx.createLinearGradient(X(s * hw), 0, X(s * (hw - 0.6)), 0);
      g.addColorStop(0, 'rgba(120,115,105,0.25)'); g.addColorStop(1, 'rgba(120,115,105,0)');
      ctx.fillStyle = g; ctx.fillRect(Math.min(X(s * hw), X(s * (hw - 0.6))), 0, 0.6 * pm, H);
    }
  };
  paint(0, 0); paint(1, 1); paint(2, 2); paint(3, 3);
  // 横断歩道（縞は u 方向に繰り返し、v 0..1 で奥行き）
  {
    const [x0, x1] = ROAD_COLS.zebra; const n = 8, w = (x1 - x0) / n;
    ctx.fillStyle = 'rgba(235,235,230,0.93)';
    for (let k = 0; k < n; k++) ctx.fillRect(x0 + k * w + w * 0.22, 0, w * 0.56, H);
  }
  { const [x0, x1] = ROAD_COLS.stop; ctx.fillStyle = 'rgba(235,235,230,0.95)'; ctx.fillRect(x0, 0, x1 - x0, H); }
  const t = tex(c, { aniso: 12 });
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  // 凹凸: 骨材の粒・ひび・補修跡・わだちは明るさのまま（暗い＝低い）、白線は一段高く
  const L = lumOf(ctx, W, H), hg = new Float32Array(W * H);
  for (let i = 0; i < hg.length; i++) { const v = L[i]; hg[i] = (Math.min(v, 95) - 50) / 45 * 0.55 + (v > 140 ? 0.35 : 0); }
  t.userData.normal = normalTex(hg, W, H, 2.2, { wrapX: false, wrapY: true, aniso: 12 });
  // ツヤ（半分の大きさ）: g = ラフネス（アスファルト 0.85〜0.95、白線 0.55、暗いわだちは少しなめらか）、r = 水たまりのでき方（低周波）
  const Lh = halfLum(L, W, H), w2 = W >> 1, h2 = H >> 1;
  const pud = makeTileNoise(h2, 7, 77), pud2 = makeTileNoise(h2, 23, 78), gr = makeTileNoise(h2, 64, 79);
  t.userData.rough = dataTex(w2, h2, (x, y, o) => {
    const v = Lh[y * w2 + x], k = y * h2 + (x % h2);
    const paintK = Math.min(1, Math.max(0, (v - 120) / 60));
    const rut = Math.min(1, Math.max(0, (52 - v) / 14));
    o[1] = (0.9 + (gr[k] - 0.5) * 0.1 - rut * 0.12) * (1 - paintK) + 0.55 * paintK;
    o[0] = Math.min(1, pud[k] * 0.75 + pud2[k] * 0.25 + rut * 0.18);
    o[2] = 0;
  }, false, true);
  return t;
}

// ---------------------------------------------------------------- 歩道（3m 周期）
export function makeSidewalkTex() {
  const S = 512, c = canvas(S, S), ctx = c.getContext('2d');
  ctx.fillStyle = '#a9a7a1'; ctx.fillRect(0, 0, S, S);
  noiseOverlay(ctx, 0, 0, S, S, 26, 11, 4);
  const r = rng(12);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    ctx.fillStyle = `rgba(${90 + r() * 40},${90 + r() * 40},${85 + r() * 40},0.12)`;
    ctx.fillRect(i * 256, j * 256, 256, 256);
  }
  for (let k = 0; k < 18; k++) {
    ctx.fillStyle = 'rgba(40,40,38,0.08)';
    ctx.beginPath(); ctx.arc(r() * S, r() * S, 5 + r() * 25, 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(60,60,58,0.75)';
  for (const p of [0, 256]) { ctx.fillRect(p, 0, 3, S); ctx.fillRect(0, p, S, 3); }
  const t = tex(c, { repeat: true });
  // 目地は凹、板ごとの明るさの差は凹凸にしない（粒だけ）
  const L = lumOf(ctx, S, S);
  t.userData.normal = normalTex(L.map((v) => Math.min(v, 175) / 255), S, S, 3.2);
  return t;
}

// ---------------------------------------------------------------- 地面（色は頂点カラーで付ける）
export function makeGroundTex() {
  const S = 512, c = canvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const n1 = makeTileNoise(S, 8, 21), n2 = makeTileNoise(S, 32, 22);
  const r = rng(23);
  for (let i = 0; i < S * S; i++) {
    const v = 0.72 + n1[i] * 0.22 + n2[i] * 0.16 + (r() - 0.5) * 0.22;
    const g = Math.min(255, v * 205);
    d[i * 4] = g * 0.96; d[i * 4 + 1] = g; d[i * 4 + 2] = g * 0.9; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // 草の葉っぽい筋
  ctx.strokeStyle = 'rgba(255,255,240,0.10)'; ctx.lineWidth = 1;
  for (let k = 0; k < 2500; k++) {
    const x = r() * S, y = r() * S; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 5); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.10)';
  for (let k = 0; k < 2500; k++) {
    const x = r() * S, y = r() * S; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 5); ctx.stroke();
  }
  const t = tex(c, { repeat: true });
  const L = lumOf(ctx, S, S);
  t.userData.normal = normalTex(L.map((v) => v / 255), S, S, 2.4);
  return t;
}

// ---------------------------------------------------------------- 建物アトラス（4×4 タイル）
// 各タイル: wm×hm メートル, fl = タイル内の窓の段数（夜の点灯判定用）
export const TILE = {
  GLASS: { i: 0, wm: 12, hm: 16, fl: 4 },
  OFFICE: { i: 1, wm: 12, hm: 14, fl: 4 },
  BRICK: { i: 2, wm: 12, hm: 12, fl: 4 },
  STUCCO: { i: 3, wm: 12, hm: 12, fl: 4 },
  DARK: { i: 4, wm: 12, hm: 14, fl: 4 },
  WHITE: { i: 5, wm: 12, hm: 14, fl: 4 },
  SIDING: { i: 6, wm: 12, hm: 6, fl: 2 },
  SHOP: { i: 7, wm: 12, hm: 4.5, fl: 1 },
  ROOF: { i: 8, wm: 16, hm: 16, fl: 1 },
  SHINGLE: { i: 9, wm: 6, hm: 6, fl: 1 },
  CONCRETE: { i: 10, wm: 8, hm: 8, fl: 1 },
  METAL: { i: 11, wm: 6, hm: 6, fl: 1 },
  HBRICK: { i: 12, wm: 12, hm: 6, fl: 2 },
  WAREHOUSE: { i: 13, wm: 12, hm: 8, fl: 1 },
  MECH: { i: 14, wm: 4, hm: 4, fl: 1 },
  PARKING: { i: 15, wm: 12, hm: 12, fl: 4 },
};

export function makeBuildingAtlas() {
  const T = 512, N = 4, S = T * N;
  const ca = canvas(S, S), A = ca.getContext('2d');
  const cp = canvas(S, S), P = cp.getContext('2d');
  const r = rng(99);
  const props = (rough, metal, win = 0) => `rgb(${Math.round(win * 255)},${Math.round(rough * 255)},${Math.round(metal * 255)})`;
  const at = (idx, fn) => {
    const col = idx % N, row = Math.floor(idx / N);
    const ox = col * T, oy = (N - 1 - row) * T;
    A.save(); P.save();
    A.beginPath(); A.rect(ox, oy, T, T); A.clip();
    P.beginPath(); P.rect(ox, oy, T, T); P.clip();
    A.translate(ox, oy); P.translate(ox, oy);
    fn(ox, oy);
    A.restore(); P.restore();
  };
  const box = (x, y, w, h, color, pr) => { A.fillStyle = color; A.fillRect(x, y, w, h); if (pr) { P.fillStyle = pr; P.fillRect(x, y, w, h); } };
  const noisy = (ox, oy, amp, seed, colored = 0) => noiseOverlay(A, ox, oy, T, T, amp, seed, colored);

  // 0 ガラスカーテンウォール（4 ベイ × 4 階、1 セル 128px）
  at(0, (ox, oy) => {
    box(0, 0, T, T, '#3d4a55', props(0.3, 0.8));
    for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
      const x = bx * 128, y = fy * 128;
      const g = A.createLinearGradient(0, y, 0, y + 100);
      const tint = r() * 18;
      g.addColorStop(0, `rgb(${58 + tint},${82 + tint},${98 + tint})`); g.addColorStop(1, `rgb(${36 + tint},${52 + tint},${66 + tint})`);
      A.fillStyle = g; A.fillRect(x + 3, y + 3, 122, 98);
      P.fillStyle = props(0.05, 0.7, 1); P.fillRect(x + 3, y + 3, 122, 98);
      box(x + 62, y + 3, 4, 98, '#8b98a3', props(0.35, 0.9));
      box(x, y + 101, 128, 27, '#2c3640', props(0.4, 0.75));
      box(x, y, 3, 128, '#9aa6ae', props(0.35, 0.9));
    }
  });
  // 1 オフィス（帯窓）
  at(1, (ox, oy) => {
    box(0, 0, T, T, '#c8c2b6', props(0.85, 0));
    noisy(ox, oy, 14, 31);
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * 128 + 14;
      box(0, y, T, 76, '#26323c', props(0.06, 0.25, 1));
      for (let k = 0; k <= 8; k++) box(k * 64 - 2, y, 4, 76, '#6f7a80', props(0.4, 0.6));
      box(0, y + 76, T, 4, '#a8a296', props(0.7, 0));
    }
  });
  // 2 レンガ（窓 1 ベイ 1 つ）
  at(2, (ox, oy) => {
    box(0, 0, T, T, '#6e3b2c', props(0.92, 0));
    A.fillStyle = 'rgba(190,170,150,0.35)';
    for (let y = 0; y < T; y += 4) { A.fillRect(0, y, T, 1); const off = (y / 4) % 2 ? 0 : 5; for (let x = off; x < T; x += 10) A.fillRect(x, y, 1, 4); }
    noisy(ox, oy, 26, 32, 10);
    for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
      const x = bx * 128 + 36, y = fy * 128 + 28;
      box(x - 4, y - 8, 64, 8, '#b9b2a4', props(0.8, 0));
      box(x - 3, y, 62, 74, '#e9e5da', props(0.5, 0));
      box(x + 2, y + 4, 52, 66, '#1f2a33', props(0.04, 0, 1));
      box(x + 27, y + 4, 3, 66, '#e9e5da', props(0.5, 0));
      box(x + 2, y + 35, 52, 3, '#e9e5da', props(0.5, 0));
      box(x - 6, y + 74, 68, 7, '#b9b2a4', props(0.8, 0));
    }
  });
  // 3 スタッコ（ベージュ・バルコニー）
  at(3, (ox, oy) => {
    box(0, 0, T, T, '#d8c9a8', props(0.9, 0));
    noisy(ox, oy, 18, 33, 6);
    for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
      const x = bx * 128 + 26, y = fy * 128 + 22;
      box(x, y, 76, 84, '#5e5143', props(0.6, 0));
      box(x + 5, y + 5, 66, 79, '#22303a', props(0.04, 0, 1));
      box(x + 36, y + 5, 3, 79, '#5e5143', props(0.6, 0));
      if ((bx + fy) % 2 === 0) { box(x - 8, y + 58, 92, 4, '#3a3a3a', props(0.5, 0.8)); for (let k = 0; k < 12; k++) box(x - 8 + k * 8, y + 58, 2, 26, '#3a3a3a', props(0.5, 0.8)); box(x - 8, y + 84, 92, 6, '#b8aa8c', props(0.8, 0)); }
    }
  });
  // 4 ダーク（縦フィン）
  at(4, (ox, oy) => {
    box(0, 0, T, T, '#2c2e31', props(0.6, 0.3));
    noisy(ox, oy, 8, 34);
    for (let fy = 0; fy < 4; fy++) for (let k = 0; k < 8; k++) {
      const x = k * 64 + 10, y = fy * 128 + 10;
      box(x, y, 44, 104, '#1a242d', props(0.05, 0.6, 1));
    }
    for (let k = 0; k < 8; k++) box(k * 64 + 58, 0, 6, T, '#5b5f63', props(0.4, 0.7));
  });
  // 5 ホワイト（横長窓）
  at(5, (ox, oy) => {
    box(0, 0, T, T, '#e4e4e0', props(0.75, 0));
    noisy(ox, oy, 10, 35);
    for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
      const x = bx * 128 + 10, y = fy * 128 + 30;
      box(x, y, 108, 60, '#9a9a96', props(0.5, 0));
      box(x + 4, y + 4, 100, 52, '#202a33', props(0.04, 0.1, 1));
    }
  });
  // 6 住宅の下見板（2 階建て・白、頂点カラーで着色）
  at(6, (ox, oy) => {
    box(0, 0, T, T, '#efefea', props(0.8, 0));
    A.fillStyle = 'rgba(0,0,0,0.13)';
    for (let y = 0; y < T; y += 11) A.fillRect(0, y, T, 2);
    noisy(ox, oy, 10, 36);
    for (let fy = 0; fy < 2; fy++) for (let bx = 0; bx < 4; bx++) {
      if (fy === 1 && bx === 2) continue;
      const x = bx * 128 + 34, y = fy * 256 + 70;
      box(x - 18, y - 4, 14, 108, '#3b4d5e', props(0.7, 0));
      box(x + 64, y - 4, 14, 108, '#3b4d5e', props(0.7, 0));
      box(x - 4, y - 6, 68, 112, '#fafaf6', props(0.6, 0));
      box(x + 2, y, 56, 100, '#26323c', props(0.04, 0, 1));
      box(x + 28, y, 4, 100, '#fafaf6', props(0.6, 0));
      box(x + 2, y + 48, 56, 4, '#fafaf6', props(0.6, 0));
    }
  });
  // 7 路面店（1 階分）
  at(7, (ox, oy) => {
    const signs = ['#b8292f', '#1f5fa8', '#2b8a3e', '#d38b12', '#6b3fa0', '#222', '#c74a8b', '#0f7c80'];
    box(0, 0, T, T, '#5c5852', props(0.7, 0.2));
    for (let bx = 0; bx < 4; bx++) {
      const x = bx * 128;
      box(x + 4, 8, 120, 80, signs[Math.floor(r() * signs.length)], props(0.4, 0.1, 0.5));
      for (let k = 0; k < 7; k++) r(); // 以前の絵と乱数の並びをそろえる
      { // 店名
        const [a, b] = [['ミナト商店', 'MINATO STORE'], ['CAFE 灯', '自家焙煎コーヒー'], ['まるや', '雑貨・くらしの道具'], ['SALON k.', 'HAIR & MAKE']][bx];
        A.fillStyle = '#fff'; A.textAlign = 'center'; A.textBaseline = 'middle';
        A.font = '900 30px "Noto Sans JP","Hiragino Sans","Yu Gothic",sans-serif'; A.fillText(a, x + 64, 42, 104);
        A.font = '700 12px "Noto Sans JP","Hiragino Sans","Yu Gothic",sans-serif'; A.fillText(b, x + 64, 70, 104);
      }
      box(x + 8, 108, 112, 360, '#26303a', props(0.03, 0, 1));
      // ガラスの奥の棚と品物
      for (let s = 0; s < 4; s++) {
        const y = 236 + s * 58;
        for (let k = 0; k < 5; k++) { const h = 16 + ((k * 7 + s * 5 + bx * 3) % 5) * 5; A.fillStyle = `hsl(${(k * 67 + s * 41 + bx * 90) % 360},32%,${34 + (k * s) % 3 * 7}%)`; A.fillRect(x + 14 + k * 9, y - h, 7, h); }
        A.fillStyle = '#5a554c'; A.fillRect(x + 12, y, 48, 3);
      }
      A.fillStyle = 'rgba(255,255,255,0.06)'; A.fillRect(x + 14, 112, 40, 350);
      box(x + 62, 108, 4, 360, '#3c3c3c', props(0.4, 0.8));
      box(x + 72, 290, 3, 60, '#b9bcc0', props(0.3, 0.9)); // ドアの取っ手
      box(x + 84, 200, 28, 40, ['#f2ead6', '#e8e4da', '#dfe8ee', '#f4e0dc'][bx], props(0.8, 0)); // 貼り紙
      A.fillStyle = '#555'; for (let k = 0; k < 4; k++) A.fillRect(x + 88, 207 + k * 8, 20 - (k % 2) * 6, 3);
      box(x, 468, 128, 44, '#47433d', props(0.8, 0));
      box(x, 96, 128, 12, '#3c3c3c', props(0.4, 0.8));
      box(x, 0, 4, T, '#3c3c3c', props(0.4, 0.8));
    }
  });
  // 8 陸屋根
  at(8, (ox, oy) => {
    box(0, 0, T, T, '#7a7a76', props(0.95, 0));
    noisy(ox, oy, 30, 38);
    A.fillStyle = 'rgba(40,40,40,0.25)';
    for (let k = 0; k < 8; k++) A.fillRect(0, k * 64, T, 2);
    for (let k = 0; k < 20; k++) { A.fillStyle = `rgba(30,30,30,${0.05 + r() * 0.1})`; A.beginPath(); A.arc(r() * T, r() * T, 10 + r() * 40, 0, 7); A.fill(); }
  });
  // 9 瓦・シングル（頂点カラーで着色）
  at(9, (ox, oy) => {
    box(0, 0, T, T, '#8a8682', props(0.85, 0));
    for (let row = 0; row < 16; row++) {
      const y = row * 32;
      for (let k = -1; k < 17; k++) {
        const x = k * 32 + (row % 2) * 16;
        const v = 120 + r() * 50;
        A.fillStyle = `rgb(${v},${v * 0.97},${v * 0.94})`; A.fillRect(x + 1, y + 1, 30, 30);
        A.fillStyle = 'rgba(0,0,0,0.35)'; A.fillRect(x, y + 27, 32, 5);
      }
    }
    noisy(ox, oy, 16, 39);
  });
  // 10 コンクリート
  at(10, (ox, oy) => {
    box(0, 0, T, T, '#a5a29b', props(0.9, 0));
    noisy(ox, oy, 22, 40);
    A.fillStyle = 'rgba(50,50,50,0.35)';
    for (let k = 0; k <= 4; k++) { A.fillRect(k * 128, 0, 2, T); A.fillRect(0, k * 128, T, 2); }
    A.fillStyle = 'rgba(40,40,40,0.4)';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (const [a, b] of [[30, 30], [98, 30], [30, 98], [98, 98]]) { A.beginPath(); A.arc(i * 128 + a, j * 128 + b, 3, 0, 7); A.fill(); }
    for (let k = 0; k < 14; k++) { const g = A.createLinearGradient(0, 0, 0, T); const x = r() * T; g.addColorStop(0, 'rgba(60,55,50,0)'); g.addColorStop(1, 'rgba(60,55,50,0.18)'); A.fillStyle = g; A.fillRect(x, 0, 8 + r() * 20, T); }
  });
  // 11 金属の波板（頂点カラーで着色）
  at(11, (ox, oy) => {
    for (let x = 0; x < T; x += 2) { const v = 175 + 45 * Math.sin(x / 32 * Math.PI * 2); A.fillStyle = `rgb(${v},${v},${v})`; A.fillRect(x, 0, 2, T); }
    box(0, 0, 0, 0, '#000', null);
    P.fillStyle = props(0.45, 0.55); P.fillRect(0, 0, T, T);
    noisy(ox, oy, 12, 41);
  });
  // 12 住宅のレンガ（2 階分）
  at(12, (ox, oy) => {
    box(0, 0, T, T, '#8a5a44', props(0.92, 0));
    A.fillStyle = 'rgba(210,195,175,0.38)';
    for (let y = 0; y < T; y += 6) { A.fillRect(0, y, T, 1.4); const off = (y / 6) % 2 ? 0 : 8; for (let x = off; x < T; x += 16) A.fillRect(x, y, 1.4, 6); }
    noisy(ox, oy, 24, 42, 10);
    for (let fy = 0; fy < 2; fy++) for (let bx = 0; bx < 4; bx++) {
      if (bx === 1 && fy === 0) continue;
      const x = bx * 128 + 34, y = fy * 256 + 70;
      box(x - 5, y - 8, 70, 10, '#d8d0c0', props(0.7, 0));
      box(x - 3, y, 66, 104, '#f2efe8', props(0.6, 0));
      box(x + 3, y + 5, 54, 94, '#24303a', props(0.04, 0, 1));
      box(x + 28, y + 5, 4, 94, '#f2efe8', props(0.6, 0));
      box(x - 6, y + 104, 72, 8, '#d8d0c0', props(0.7, 0));
    }
  });
  // 13 倉庫
  at(13, (ox, oy) => {
    for (let x = 0; x < T; x += 2) { const v = 150 + 30 * Math.sin(x / 24 * Math.PI * 2); A.fillStyle = `rgb(${v},${v + 4},${v + 8})`; A.fillRect(x, 0, 2, T); }
    P.fillStyle = props(0.5, 0.5); P.fillRect(0, 0, T, T);
    box(0, 40, T, 70, '#2b3640', props(0.05, 0.15, 1));
    for (let k = 0; k < 16; k++) box(k * 32, 40, 3, 70, '#8a8f95', props(0.4, 0.7));
    box(0, 110, T, 6, '#6f747a', props(0.5, 0.6));
    noisy(ox, oy, 12, 43);
  });
  // 14 屋上設備（ルーバー）
  at(14, (ox, oy) => {
    box(0, 0, T, T, '#9a9c9e', props(0.55, 0.6));
    for (let y = 0; y < T; y += 16) { box(0, y, T, 8, '#6a6c6e', props(0.6, 0.6)); }
    noisy(ox, oy, 10, 44);
  });
  // 15 立体駐車場
  at(15, (ox, oy) => {
    box(0, 0, T, T, '#a9a59d', props(0.9, 0));
    noisy(ox, oy, 18, 45);
    for (let fy = 0; fy < 4; fy++) {
      const y = fy * 128 + 30;
      box(0, y, T, 70, '#1c1d1f', props(0.9, 0, 0.35));
      for (let k = 0; k < 4; k++) box(k * 128 + 60, y, 10, 70, '#a9a59d', props(0.9, 0));
    }
  });

  const albedo = tex(ca, { aniso: 8 });
  const pr = tex(cp, { srgb: false, aniso: 8 });
  // 凹凸（半分の大きさ）: 窓は奥へ凹ませる、壁の模様は明るさで（レンガは目地が明るいので逆に）
  const H2 = S >> 1;
  const sm = canvas(H2, H2), sx = sm.getContext('2d');
  sx.drawImage(ca, 0, 0, H2, H2);
  const La = lumOf(sx, H2, H2);
  sx.clearRect(0, 0, H2, H2); sx.drawImage(cp, 0, 0, H2, H2);
  const pd = sx.getImageData(0, 0, H2, H2).data;
  const hg = new Float32Array(H2 * H2), TH = H2 / N;
  for (let y = 0; y < H2; y++) for (let x = 0; x < H2; x++) {
    const col = Math.floor(x / TH), row = N - 1 - Math.floor(y / TH), idx = row * N + col;
    const sign = idx === 2 || idx === 12 ? -1 : 1;
    const i = y * H2 + x, win = pd[i * 4] / 255;
    hg[i] = sign * La[i] / 255 * 0.35 - win * 0.7;
  }
  const normal = normalTex(hg, H2, H2, 3, { wrapX: false, wrapY: false });
  return { albedo, props: pr, normal };
}

// ---------------------------------------------------------------- 小物
export function makePlateTex() {
  const c = canvas(256, 128), ctx = c.getContext('2d');
  ctx.fillStyle = '#f4f4ef'; ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#1d3a6e'; ctx.lineWidth = 8; ctx.strokeRect(6, 6, 244, 116);
  ctx.fillStyle = '#1d3a6e'; ctx.font = 'bold 22px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('INFINITE STATE', 128, 34);
  ctx.fillStyle = '#111'; ctx.font = 'bold 60px monospace'; ctx.fillText('8IN·F24', 128, 100);
  return tex(c);
}
// 丸い光（街灯の光だまり・火花）。キャンバスのグラデーションは使わない:
// iPhone の Safari は赤・緑・青を別々にずらして（ディザ）描くので、ほとんど透明な所で色の粒になる。1 画素ずつ計算して色は真っ白のまま
export function makeGlowTex() {
  const S = 128, c = canvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const st = [[0, 1], [0.25, 0.55], [0.6, 0.12], [1, 0]];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const rr = Math.min(1, Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) / (S / 2));
    let a = 0;
    for (let k = 1; k < st.length; k++) if (rr <= st[k][0]) { const [r0, a0] = st[k - 1], [r1, a1] = st[k]; a = a0 + (a1 - a0) * (rr - r0) / (r1 - r0); break; }
    const i = (y * S + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(a * 255);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); return t;
}
export function makeSmokeTex() {
  const S = 128, c = canvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const n = makeTileNoise(S, 6, 77), n2 = makeTileNoise(S, 14, 78);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x - S / 2) / (S / 2), dy = (y - S / 2) / (S / 2);
    const rr = Math.sqrt(dx * dx + dy * dy);
    let a = Math.max(0, 1 - rr); a = a * a * (0.55 + 0.45 * n[y * S + x]) * (0.7 + 0.3 * n2[y * S + x]);
    const i = (y * S + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.min(255, a * 330);
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}
