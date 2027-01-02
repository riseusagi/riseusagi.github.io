// 人のラグドール（Verlet 法の点＋長さの拘束）。死んだときに体が物理で崩れ落ちる
// 骨の番号は human.js の M（1 骨盤 2 胸 3 頭 4/5 左腕 6/7 右腕 8/9 左脚 10/11 右脚 12/13 足首）
import * as THREE from 'three';
import { topAt, botAt } from './chunks.js';

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3();
const _Yh = new THREE.Vector3(), _o = new THREE.Vector3();
// 点: 0 骨盤 1 首 2 頭 3 左肩 4 左ひじ 5 左手 6 右肩 7 右ひじ 8 右手 9 左股 10 左ひざ 11 左足首 12 左つま先 13 右股 14 右ひざ 15 右足首 16 右つま先
const RAD = [0.12, 0.1, 0.11, 0.07, 0.06, 0.05, 0.07, 0.06, 0.05, 0.08, 0.07, 0.06, 0.05, 0.08, 0.07, 0.06, 0.05];
const TORSO = [0, 1, 3, 6, 9, 13];
const LINKS = [[1, 2], [3, 4], [4, 5], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12], [10, 12], [13, 14], [14, 15], [15, 16], [14, 16]];
const SOFT = [[2, 3, 0.25], [2, 6, 0.25]]; // 頭が肩に対してぐにゃりと曲がりすぎない
const MIN = [[3, 5, 0.45], [6, 8, 0.45], [9, 11, 0.5], [13, 15, 0.5]]; // ひじ・ひざが逆に折りたたまれすぎない（元の長さの割合）
const APART = [[10, 14, 0.14], [11, 15, 0.12], [5, 0, 0.12], [8, 0, 0.12]]; // 重なりすぎない

// 今の姿勢（M）から点を作る。vel: 初速、push: 上半身に足す速度
export function initRag(R, M, s) {
  const loc = [[1, 0, 0, 0], [2, 0, 0.44 * s, 0], [3, 0, 0.1 * s, 0], [4, 0, 0, 0], [5, 0, 0, 0], [5, 0, -0.29 * s, 0], [6, 0, 0, 0], [7, 0, 0, 0], [7, 0, -0.29 * s, 0],
    [8, 0, 0, 0], [9, 0, 0, 0], [12, 0, 0, 0], [12, 0, -0.03 * s, 0.2], [10, 0, 0, 0], [11, 0, 0, 0], [13, 0, 0, 0], [13, 0, -0.03 * s, 0.2]];
  R.p = loc.map(([m, x, y, z]) => new THREE.Vector3(x, y, z).applyMatrix4(M[m]));
  const dt = 1 / 60, v = R.vel || _v.set(0, 0, 0), pu = R.push || _a.set(0, 0, 0);
  R.q = R.p.map((p, i) => {
    const up = i <= 8 ? 1 : i === 10 || i === 14 ? 0.3 : 0; // 上半身ほど強く押される。ひざは少し前へ（くずれる）
    return p.clone().sub(_o.copy(v).addScaledVector(pu, up).multiplyScalar(dt));
  });
  // ひざを前へ押してくずす
  _Z.subVectors(R.p[3], R.p[6]).cross(_Y.subVectors(R.p[1], R.p[0])).normalize();
  for (const k of [10, 14]) R.q[k].addScaledVector(_Z, -0.9 * dt);
  bind(R);
}
// 届いた 17 点から作る（ほかの人の画面で残った体）
export function ragFrom(R, P) { R.p = P.map((p) => p.clone()); R.q = P.map((p) => p.clone()); bind(R); R.t = 1; return R; }
function bind(R) {
  const C = [];
  for (let a = 0; a < TORSO.length; a++) for (let b = a + 1; b < TORSO.length; b++) C.push([TORSO[a], TORSO[b], 1]);
  for (const [a, b] of LINKS) C.push([a, b, 1]);
  for (const [a, b, k] of SOFT) C.push([a, b, k]);
  R.C = C.map(([a, b, k]) => [a, b, R.p[a].distanceTo(R.p[b]), k]);
  R.MIN = MIN.map(([a, b, f]) => {
    const mid = a === 3 || a === 6 ? a + 1 : a + 1;
    return [a, b, (R.p[a].distanceTo(R.p[mid]) + R.p[mid].distanceTo(R.p[b])) * f];
  });
  R.ready = true; R.t = 0; R.acc = 0;
}

function dist(R, a, b, L, k, mode) {
  const A = R.p[a], B = R.p[b];
  _v.subVectors(B, A);
  const d = _v.length() || 1e-6;
  if (mode === 1 && d >= L) return;
  if (mode === 2 && d >= L) return;
  const f = (d - L) / d * 0.5 * k;
  A.addScaledVector(_v, f); B.addScaledVector(_v, -f);
}

// 転がり: 体の厚み（地面に当たる所から体の中心までの高さ）と、回る速さの上限（1 秒あたりのラジアン）
const ROLL = 0.6, WMAX = 14, _om = new THREE.Vector3(), _tq = new THREE.Vector3(), _cm = new THREE.Vector3(); let _rl = 0;
// 空気抵抗（1m 進むごとに減る割合。人の終端速度 約 55m/s に合わせる）・地面とのこすれやすさ
const DRAG = 0.0032, MU = 1.1, _bv = new THREE.Vector3();
// 1 ステップ（固定 1/60 秒）
function step(R, dt) {
  const P = R.p, Q = R.q, g = 9.81 * dt * dt;
  // 体全体の動き。空気抵抗はこれに速さの 2 乗でかけ（遅いときはほとんど減らない）、手足のばたつきは別に少しずつ静める
  _bv.set(0, 0, 0); for (let i = 0; i < P.length; i++) { _bv.x += P[i].x - Q[i].x; _bv.y += P[i].y - Q[i].y; _bv.z += P[i].z - Q[i].z; }
  _bv.multiplyScalar(1 / P.length); const air = Math.max(0.9, 1 - DRAG * _bv.length());
  for (let i = 0; i < P.length; i++) {
    const p = P[i], q = Q[i], x = p.x - q.x - _bv.x, y = p.y - q.y - _bv.y, z = p.z - q.z - _bv.z;
    q.copy(p);
    p.x += _bv.x * air + x * 0.995; p.y += _bv.y * air + y * 0.995 - g; p.z += _bv.z * air + z * 0.995;
  }
  _bv.multiplyScalar(air); _bv.y -= g; // 関節の摩擦は、これに対してだけかける
  // 当たる箱（建物・柱など）を集める
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const S = R._S || (R._S = []); S.length = 0;
  if (R.query) R.query(x0 - 0.2, y0 - 0.5, z0 - 0.2, x1 + 0.2, y1 + 0.3, z1 + 0.2, (s) => { if (!s.pedOnly) S.push(s); });
  // 車など動く物の体（物理の箱）。死んだときに乗っていた車のように、はじめから体が中にある物は当たらない
  const B = R._B || (R._B = []); B.length = 0;
  if (R.bodies) R.bodies(x0 - 0.3, y0 - 0.3, z0 - 0.3, x1 + 0.3, y1 + 0.3, z1 + 0.3, (b) => {
    if (R.skip && R.skip.has(b)) { // 体がその箱から全部出たら、また当たる
      for (const p of P) if (insideBody(b, p, 0.15)) return;
      R.skip.delete(b);
    }
    B.push(b);
  });
  if (R.t === 0 && B.length) {
    for (let k = B.length - 1; k >= 0; k--) {
      let inside = false;
      for (const p of P) { if (insideBody(B[k], p, -0.15)) { inside = true; break; } }
      if (inside) { (R.skip || (R.skip = new Set())).add(B[k]); B.splice(k, 1); }
    }
  }
  spin(P, Q); _tq.set(0, 0, 0);
  for (let it = 0; it < 8; it++) {
    for (const c of R.C) dist(R, c[0], c[1], c[2], c[3], 0);
    for (const c of R.MIN) dist(R, c[0], c[1], c[2], 1, 1);
    for (const c of APART) dist(R, c[0], c[1], c[2], 1, 2);
    limits(P, Q);
    collide(R, S);
    if (B.length) collideBodies(R, B, dt);
  }
  // 地面の摩擦が体を回す（つんのめって転がる）。速さに見合うだけ回ると、それ以上は摩擦で止められない
  const tl = _tq.length();
  if (tl > 1e-6) {
    _tq.divideScalar(tl); _cm.set(0, 0, 0); for (const p of P) _cm.add(p); _cm.divideScalar(P.length);
    let I = 0; for (const p of P) I += _v.subVectors(p, _cm).cross(_tq).lengthSq() + 0.01;
    const w0 = _om.dot(_tq), w = Math.max(0, Math.min(tl / I, WMAX * dt - w0));
    for (let i = 0; i < P.length; i++) Q[i].sub(_v.subVectors(P[i], _cm).cross(_tq).multiplyScalar(-w));
  }
}
// 体全体の回る速さ（1 ステップあたりのラジアン）を _om へ
function spin(P, Q) {
  _cm.set(0, 0, 0); for (const p of P) _cm.add(p); _cm.divideScalar(P.length);
  _om.set(0, 0, 0); let I = 0;
  for (let i = 0; i < P.length; i++) { _v.subVectors(P[i], _cm); _o.subVectors(P[i], Q[i]).sub(_bv); I += _v.lengthSq(); _om.add(_v.cross(_o)); }
  _om.multiplyScalar(1.5 / (I || 1));
  _rl = ROLL * Math.max(0, Math.min(1, (Math.hypot(_bv.x, _bv.z) - 0.01) / 0.03)); // ほとんど止まったら（秒速 0.6m 以下）転がさない
}

// ---- 関節の可動域（広め）。胴の向き（TX 左・TY 上・TZ 前）を基準にする
const LIM = {
  neck: 1.2,                                  // 首: 胴の上向きから 70° まで
  hip: { fl: 2.2, ex: -0.75, ab: 1.35, ad: -0.5 }, // 股: 前へ 125°・後ろへ 43°・外へ 77°・内へ 29°
  sh: { in: -0.55, back: -0.8 },              // 肩: 胸の前を横切るのは 33° まで・真後ろへは 53° まで（上や横は自由）
};
const _d = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3(), _m = new THREE.Vector3(), _k = new THREE.Vector3();
// 可動域の直しは、1 回に動かす量をおさえ、摩擦で速さを落とす（無理な姿勢から一気に戻して体が飛んだり、ほかの制約と押し合って暴れたりしないように）
const MAXMOVE = 0.01, TAU = Math.PI * 2;
function nudge(P, Q, i, v, k) {
  const l = v.length() * k; if (l < 1e-6) return;
  const s = Math.min(k, MAXMOVE / (v.length() || 1));
  _m.copy(v).multiplyScalar(s); P[i].add(_m);
  // 関節の摩擦: 体全体の動きに対するずれだけを減らす（世界に対して減らすと、飛んでいる体が空中で失速する）
  _m.subVectors(P[i], Q[i]).lerp(_bv, 0.15); Q[i].subVectors(P[i], _m);
}
// 子の点を、関節からの向きを直した位置へ寄せる（長さは今のまま）
function aim(P, Q, j, c, x, y, z) {
  const L = P[c].distanceTo(P[j]);
  _t.copy(_X).multiplyScalar(x).addScaledVector(_Y, y).addScaledVector(_Z, z).normalize().multiplyScalar(L).add(P[j]).sub(P[c]);
  nudge(P, Q, c, _t, 0.5);
}
function limits(P, Q) {
  _Y.subVectors(P[1], P[0]).normalize();
  _X.subVectors(P[9], P[13]).add(_c.subVectors(P[3], P[6]));
  _X.addScaledVector(_Y, -_X.dot(_Y)).normalize();
  _Z.crossVectors(_X, _Y);
  // 首
  _d.subVectors(P[2], P[1]).normalize();
  const nc = Math.acos(Math.max(-1, Math.min(1, _d.dot(_Y))));
  if (nc > LIM.neck) {
    const x = _d.dot(_X), z = _d.dot(_Z), h = Math.hypot(x, z) || 1, s = Math.sin(LIM.neck);
    aim(P, Q, 1, 2, x / h * s, Math.cos(LIM.neck), z / h * s);
  }
  // 股（9 左・10 左ひざ / 13 右・14 右ひざ）。外向きは左脚 +X・右脚 −X
  for (const [h, k, side] of [[9, 10, 1], [13, 14, -1]]) {
    _d.subVectors(P[k], P[h]).normalize();
    const x = _d.dot(_X) * side, y = _d.dot(_Y), z = _d.dot(_Z);
    const ab = Math.asin(Math.max(-1, Math.min(1, x))), ab2 = Math.max(LIM.hip.ad, Math.min(LIM.hip.ab, ab));
    // 前後の角度は、脚が真横に近いと決まらない（少しの揺れで大きく変わる）ので、そのときは見ない
    let fl = Math.atan2(z, -y), fl2 = fl;
    if (Math.hypot(y, z) > 0.35) {
      // 範囲の外では、近いほうの端へ（真後ろ・真上の境目で反対の端へ跳ばない）
      if (fl > LIM.hip.fl || fl < LIM.hip.ex) { const dA = (fl - LIM.hip.fl + TAU) % TAU, dB = (LIM.hip.ex - fl + TAU) % TAU; fl2 = dA < dB ? LIM.hip.fl : LIM.hip.ex; }
    }
    if (fl2 !== fl || ab2 !== ab) { const r = Math.cos(ab2); aim(P, Q, h, k, Math.sin(ab2) * side, -Math.cos(fl2) * r, Math.sin(fl2) * r); }
  }
  // 肩（3 左肩・4 左ひじ / 6 右肩・7 右ひじ）
  for (const [sh, el, side] of [[3, 4, 1], [6, 7, -1]]) {
    _d.subVectors(P[el], P[sh]).normalize();
    let x = _d.dot(_X) * side, y = _d.dot(_Y), z = _d.dot(_Z);
    if (x >= LIM.sh.in && z >= LIM.sh.back) continue;
    x = Math.max(LIM.sh.in, x); z = Math.max(LIM.sh.back, z);
    aim(P, Q, sh, el, x * side, y, z);
  }
  // ひざは前にだけ曲がる（後ろに曲がったら前へ戻す）。ひじは肩でねじれるので向きは決めない（決めると体と押し合って暴れる）
  for (const [h, k, a] of [[9, 10, 11], [13, 14, 15]]) {
    _d.subVectors(P[a], P[h]); const l2 = _d.lengthSq() || 1e-6;
    _o.subVectors(P[k], P[h]); _o.addScaledVector(_d, -_o.dot(_d) / l2); // ひざの、股→足首の線からのずれ
    const fw = _o.dot(_Z);
    if (fw < 0) { _k.copy(_Z).multiplyScalar(-fw); nudge(P, Q, k, _k, 0.5); }
  }
}

// 点が体の箱のどれかの中か（m: 余白）
function insideBody(b, p, m) {
  const a = b.ax;
  for (const s of b.shapes) {
    const dx = p.x - s.wc.x, dy = p.y - s.wc.y, dz = p.z - s.wc.z;
    if (Math.abs(dx * a[0].x + dy * a[0].y + dz * a[0].z) < s.h[0] + m && Math.abs(dx * a[1].x + dy * a[1].y + dz * a[1].z) < s.h[1] + m && Math.abs(dx * a[2].x + dy * a[2].y + dz * a[2].z) < s.h[2] + m) return true;
  }
  return false;
}
// 車などの箱（向きのある 3D の箱）から点を押し出し、箱の動きをもらう（走ってきた車に押される・屋根に乗る）
const _n = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3();
function collideBodies(R, B, dt) {
  const P = R.p, Q = R.q;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], r = RAD[i];
    for (const b of B) {
      if (p.x < b.min.x - r || p.x > b.max.x + r || p.y < b.min.y - r || p.y > b.max.y + r || p.z < b.min.z - r || p.z > b.max.z + r) continue;
      const a = b.ax;
      for (const s of b.shapes) {
        const dx = p.x - s.wc.x, dy = p.y - s.wc.y, dz = p.z - s.wc.z;
        let best = Infinity, bk = -1, bs = 1;
        for (let k = 0; k < 3; k++) {
          const l = dx * a[k].x + dy * a[k].y + dz * a[k].z, pen = s.h[k] + r - Math.abs(l);
          if (pen <= 0) { bk = -2; break; }
          if (pen < best) { best = pen; bk = k; bs = l < 0 ? -1 : 1; }
        }
        if (bk < 0) continue;
        _n.copy(a[bk]).multiplyScalar(bs);
        p.addScaledVector(_n, best);
        // 箱のその点の速さ（並進＋回転）
        _w.set(p.x - b.pos.x, p.y - b.pos.y, p.z - b.pos.z);
        const vx = b.v.x + b.w.y * _w.z - b.w.z * _w.y, vy = b.v.y + b.w.z * _w.x - b.w.x * _w.z, vz = b.v.z + b.w.x * _w.y - b.w.y * _w.x;
        const q = Q[i];
        _u.set((p.x - q.x) / dt, (p.y - q.y) / dt, (p.z - q.z) / dt);
        const un = _u.x * _n.x + _u.y * _n.y + _u.z * _n.z, cn = vx * _n.x + vy * _n.y + vz * _n.z;
        if (un < cn) _u.addScaledVector(_n, cn - un); // 押される向きは箱の速さに追いつく
        // こすれる向きは箱の速さに寄せる（屋根に乗れば一緒に運ばれる）
        const k = 0.35;
        const tx = vx - cn * _n.x, ty = vy - cn * _n.y, tz = vz - cn * _n.z;
        const ut = un < cn ? cn : un;
        const ux = _u.x - ut * _n.x, uy = _u.y - ut * _n.y, uz = _u.z - ut * _n.z;
        _u.x += (tx - ux) * k; _u.y += (ty - uy) * k; _u.z += (tz - uz) * k;
        q.set(p.x - _u.x * dt, p.y - _u.y * dt, p.z - _u.z * dt);
      }
    }
  }
}

function collide(R, S) {
  const P = R.p, Q = R.q;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], r = RAD[i];
    // 地面・床
    const fl = R.ground(p.x, p.z, p.y + 0.4);
    let floor = fl;
    for (const s of S) {
      const a0 = s.ax[0], a2 = s.ax[2], dx = p.x - s.c.x, dz = p.z - s.c.z;
      const lx = dx * a0.x + dz * a0.z, lz = dx * a2.x + dz * a2.z, hx = s.h[0], hz = s.h[2];
      if (Math.abs(lx) > hx + r || Math.abs(lz) > hz + r) continue;
      const top = topAt(s, Math.max(-hx, Math.min(hx, lx)), Math.max(-hz, Math.min(hz, lz)));
      if (p.y - r > top || p.y + r < botAt(s, lx, lz)) continue;
      if (p.y > top - 0.35 || s.slope) { if (Math.abs(lx) < hx && Math.abs(lz) < hz && top > floor) floor = top; continue; } // 上に乗る
      // 横から押し出す
      const cx = Math.max(-hx, Math.min(hx, lx)), cz = Math.max(-hz, Math.min(hz, lz));
      let ex = lx - cx, ez = lz - cz, d2 = ex * ex + ez * ez, push;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); ex /= d; ez /= d; push = r - d; }
      else { const px = hx - Math.abs(lx), pz = hz - Math.abs(lz); if (px < pz) { ex = Math.sign(lx) || 1; ez = 0; push = px + r; } else { ex = 0; ez = Math.sign(lz) || 1; push = pz + r; } }
      p.x += (ex * a0.x + ez * a2.x) * push; p.z += (ex * a0.z + ez * a2.z) * push;
    }
    if (p.y < floor + r) {
      const up = floor + r - p.y; p.y = floor + r;
      // 地面のまさつ: 押しつける強さ（めりこみを直した量）に比例して止まる。速ければ滑って転がり、ほとんど止まったら動かない
      const q = Q[i], vx = p.x - q.x, vz = p.z - q.z;
      if (Math.hypot(vx, vz) < 0.004) { q.x = p.x - vx * 0.55; q.z = p.z - vz * 0.55; } else {
        // 地面とこすれる速さ = 進む速さ − 転がる分
        const tx = vx + _om.z * _rl, tz = vz - _om.x * _rl, t = Math.hypot(tx, tz) || 1e-6, k = Math.min(1, MU * up / t);
        q.x += tx * k; q.z += tz * k; _tq.x += tz * k * _rl; _tq.z -= tx * k * _rl;
      }
      if (q.y < p.y) q.y = p.y - (p.y - q.y) * 0.3;
    }
  }
}

export function stepRag(R, dt) {
  // オンライン: ほかの人の体は、持ち主の画面から届いた点へなめらかに寄せる
  if (R.tgt) { const k = 1 - Math.exp(-14 * dt); for (let i = 0; i < R.p.length; i++) R.p[i].lerp(R.tgt[i], k); R.t += dt; return; }
  R.acc = Math.min(R.acc + dt, 4 / 60);
  while (R.acc >= 1 / 60) { R.acc -= 1 / 60; step(R, 1 / 60); R.t += 1 / 60; }
}

// 点から骨の行列を作る
function frame(m, o, X, Y, Z) { m.makeBasis(X, Y, Z); m.setPosition(o); }
function limb(m, a, b, ref) {
  _Y.subVectors(a, b).normalize();
  _X.copy(ref).addScaledVector(_Y, -ref.dot(_Y));
  if (_X.lengthSq() < 1e-6) _X.set(1, 0, 0).addScaledVector(_Y, -_Y.x);
  _X.normalize(); _Z.crossVectors(_X, _Y);
  frame(m, a, _X, _Y, _Z);
}
const TX = new THREE.Vector3(), TY = new THREE.Vector3(), TZ = new THREE.Vector3();
export function ragBones(R, M, s) {
  const P = R.p;
  TY.subVectors(P[1], P[0]).normalize();
  TX.subVectors(P[9], P[13]).add(_a.subVectors(P[3], P[6]));
  TX.addScaledVector(TY, -TX.dot(TY)).normalize();
  TZ.crossVectors(TX, TY);
  frame(M[1], P[0], TX, TY, TZ);
  frame(M[2], _o.copy(P[0]).addScaledVector(TY, 0.1 * s), TX, TY, TZ);
  // 頭
  _Yh.subVectors(P[2], P[1]).normalize();
  _X.copy(TX).addScaledVector(_Yh, -TX.dot(_Yh)).normalize(); _Z.crossVectors(_X, _Yh);
  frame(M[3], _o.copy(P[2]).addScaledVector(_Yh, -0.1 * s), _X, _Yh, _Z);
  limb(M[4], P[3], P[4], TX); limb(M[5], P[4], P[5], TX);
  limb(M[6], P[6], P[7], TX); limb(M[7], P[7], P[8], TX);
  limb(M[8], P[9], P[10], TX); limb(M[9], P[10], P[11], TX);
  limb(M[10], P[13], P[14], TX); limb(M[11], P[14], P[15], TX);
  // 足首: つま先の向きを前（Z）に
  for (const [mi, k, a, t] of [[12, 10, 11, 12], [13, 14, 15, 16]]) {
    _Z.subVectors(P[t], P[a]).normalize();
    _Y.subVectors(P[k], P[a]); _Y.addScaledVector(_Z, -_Y.dot(_Z)).normalize();
    _X.crossVectors(_Y, _Z);
    frame(M[mi], P[a], _X, _Y, _Z);
  }
}
