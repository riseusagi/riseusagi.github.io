// 隠れて見えない物を描かない（オクルージョンカリング）。
// カメラから見た「地平線」を方角ごとに作る: 近くの建物（当たり箱）と地面（チャンクを 25m 角に分けた最低の高さ）が
// どの方角・どの高さ（傾き）まで隠すか。チャンク・車・人の箱がすべての方角で後ろに完全に隠れていれば描かない。
// どの計算も「見えるかもしれない」側に寄せてある（隠れていると言うのは確実なときだけ）。
const N = 1024, TAU = Math.PI * 2, BW = TAU / N;

export class Horizon {
  constructor() {
    this.top = new Float32Array(N); this.bot = new Float32Array(N); this.dist = new Float32Array(N);
    this.on = false; this.cx = 0; this.cy = 0; this.cz = 0;
    this.stats = { occ: 0, tested: 0, hidden: 0 };
    this._a = new Float32Array(4); this._d = new Float32Array(4);
  }
  // yaw: カメラの向き、half: 画面に映る方角の半分の幅（それより外は調べない。π ならすべて）
  begin(cx, cy, cz, yaw = 0, half = Math.PI) {
    this.top.fill(-1e9); this.bot.fill(1e9); this.dist.fill(1e9);
    this.cx = cx; this.cy = cy; this.cz = cz; this.on = true; this.yaw = yaw; this.half = half;
    this.stats.occ = 0; this.stats.tested = 0; this.stats.hidden = 0;
  }
  // 中心 (x, z)・半径 r の円がまるごと画面に映る方角の外か（大まかに先に省く）
  outside(x, z, r) {
    if (this.half >= Math.PI) return false;
    const dx = x - this.cx, dz = z - this.cz, d = Math.sqrt(dx * dx + dz * dz);
    if (d <= r * 1.05) return false;
    let a = Math.atan2(dx, dz) - this.yaw; a -= TAU * Math.round(a / TAU);
    return Math.abs(a) > this.half + Math.min(1.5708, r / d * 1.5708); // asin(x) ≦ x·π/2
  }
  // 4 隅（xz）から方角の範囲と、いちばん近い・遠い距離。カメラが中にいれば null
  span(xs, zs) {
    const cx = this.cx, cz = this.cz, A = this._a, D = this._d;
    let mx = 0, mz = 0;
    for (let k = 0; k < 4; k++) { mx += xs[k]; mz += zs[k]; }
    const ref = Math.atan2(mx / 4 - cx, mz / 4 - cz);
    let a0 = Infinity, a1 = -Infinity, dmax = 0;
    for (let k = 0; k < 4; k++) {
      const dx = xs[k] - cx, dz = zs[k] - cz;
      let a = Math.atan2(dx, dz) - ref;
      a = a - TAU * Math.round(a / TAU);
      A[k] = a; D[k] = Math.sqrt(dx * dx + dz * dz);
      if (a < a0) a0 = a; if (a > a1) a1 = a;
      if (D[k] > dmax) dmax = D[k];
    }
    if (a1 - a0 > Math.PI * 0.95) return null; // カメラが中（またはすぐそば）
    // いちばん近い距離: 4 辺への距離の最小（凸な四角形の外にいるとき）
    let dmin = Infinity;
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) & 3, ax = xs[k] - cx, az = zs[k] - cz, ex = xs[j] - xs[k], ez = zs[j] - zs[k];
      const l2 = ex * ex + ez * ez || 1e-9;
      let t = -(ax * ex + az * ez) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + ex * t, qz = az + ez * t, d = qx * qx + qz * qz;
      if (d < dmin) dmin = d;
    }
    dmin = Math.sqrt(dmin);
    a0 += ref; a1 += ref;
    // 画面に映る方角だけに切りつめる（まったく映らなければ null）
    if (this.half < Math.PI) {
      const yU = this.yaw + TAU * Math.round(((a0 + a1) / 2 - this.yaw) / TAU);
      if (a0 < yU - this.half) a0 = yU - this.half;
      if (a1 > yU + this.half) a1 = yU + this.half;
      if (a1 <= a0) { SP.out = true; return SP; }
    }
    SP.out = false; SP.a0 = a0; SP.a1 = a1; SP.dmin = dmin; SP.dmax = dmax;
    return SP;
  }
  // 隠す物（四角柱）。xs/zs は 4 隅、y0〜y1 の高さ。ground なら下は無限
  addOcc(xs, zs, y0, y1, ground) {
    const s = this.span(xs, zs);
    if (!s || s.out || s.dmin < 1.5) return;
    const cy = this.cy;
    const t = y1 > cy ? (y1 - cy) / s.dmax : (y1 - cy) / s.dmin;
    const b = ground ? -1e9 : y0 < cy ? (y0 - cy) / s.dmax : (y0 - cy) / s.dmin;
    if (t <= b) return;
    const d = s.dmax;
    // 範囲にまるごと入っている方角のマスだけ
    let i0 = Math.ceil(s.a0 / BW), i1 = Math.floor(s.a1 / BW) - 1;
    if (i1 < i0) return;
    this.stats.occ++;
    const T = this.top, B = this.bot, Dd = this.dist;
    for (let i = i0; i <= i1; i++) {
      const k = ((i % N) + N) % N;
      const et = T[k], eb = B[k], ed = Dd[k];
      if (et < eb) { T[k] = t; B[k] = b; Dd[k] = d; continue; } // 空
      if (b <= et && t >= eb) { // 重なる → つなげる（遠いほうの距離）
        if (d <= ed && t >= et && b <= eb) { T[k] = t; B[k] = b; Dd[k] = d; }
        else if (!(ed <= d && et >= t && eb <= b)) { T[k] = t > et ? t : et; B[k] = b < eb ? b : eb; Dd[k] = d > ed ? d : ed; }
      } else if (t > et) { T[k] = t; B[k] = b; Dd[k] = d; } // 離れている → 高いほう
    }
  }
  // 軸にそった箱が完全に隠れているか
  hidden(x0, x1, z0, z1, y0, y1) {
    if (!this.on) return false;
    if (this.outside((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) * 0.71)) return false; // 画面の外は調べない
    this.stats.tested++;
    XS[0] = x0; XS[1] = x1; XS[2] = x1; XS[3] = x0; ZS[0] = z0; ZS[1] = z0; ZS[2] = z1; ZS[3] = z1;
    const s = this.span(XS, ZS);
    if (!s || s.out) return false; // 画面の外（描くかどうかはふつうの視野の判定にまかせる）
    const cy = this.cy, near = s.dmin;
    if (near < 4) return false;
    const ot = y1 > cy ? (y1 - cy) / near : (y1 - cy) / s.dmax;
    const ob = y0 < cy ? (y0 - cy) / near : (y0 - cy) / s.dmax;
    const i0 = Math.floor(s.a0 / BW), i1 = Math.floor(s.a1 / BW);
    const T = this.top, B = this.bot, Dd = this.dist;
    for (let i = i0; i <= i1; i++) {
      const k = ((i % N) + N) % N;
      if (!(Dd[k] <= near && T[k] >= ot && B[k] <= ob)) return false;
    }
    this.stats.hidden++;
    return true;
  }
}
const SP = { a0: 0, a1: 0, dmin: 0, dmax: 0, out: false };
const XS = new Float32Array(4), ZS = new Float32Array(4);
