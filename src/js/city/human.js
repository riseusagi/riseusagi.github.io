// 人の見た目と動き: 部品（頭・胴・手足…）ごとの InstancedMesh にまとめて、骨の行列を手続きで計算する
// 人の向き: +Z が前、+X が左（three.js の慣習）。足もと = (x, y, z)
import { emotePose } from './emotes.js';
import * as THREE from 'three';
import { clamp, lerp, smooth } from './noise.js';
import { initRag, stepRag, ragBones } from './ragdoll.js';
import { wearDef, HAIR_NAMES, GLASS_NAMES, LONG_HAIR } from './wear.js';
import { COSTUMES, costumeGeo, costumeMat, dress, jawY, holeK, AKU_TOP, isGhost, LEGGED, legCloth } from './costumes.js';

const TAU = Math.PI * 2;
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const _l = new THREE.Matrix4(), _w = new THREE.Matrix4();
const IDQ = new THREE.Quaternion();
const M = Array.from({ length: 24 }, () => new THREE.Matrix4());
const _c = new THREE.Color(), _gc = new THREE.Color();

// 肌・髪・服の色
export const SKINS = [0xf1d0b5, 0xe8bc98, 0xd9a47c, 0xc68a62, 0xa8704c, 0x8a5636, 0x6a3f28, 0xf6dcc6];
export const HAIRS = [0x1a1410, 0x2a1d14, 0x3e2a1c, 0x5a3c22, 0x8a6a42, 0xb08a58, 0xd8c08a, 0x6a6a6a, 0xc8c8c8, 0x7a2a1a];
export const SHIRTS = [0xf2f2f2, 0x1e1e22, 0x2a3d66, 0x8a1e22, 0x3d6b4a, 0xc9a66b, 0x6b6b70, 0x9fb7d6, 0xd8705a, 0x4a3a5a, 0xe2c84a, 0x5a7a8a, 0xb4b4ac, 0x2a5a8a];
export const PANTS = [0x1e2430, 0x2a3346, 0x3a3a3e, 0x55504a, 0x1a1a1c, 0x6a5a44, 0x2e3e5a, 0x8a8478, 0x443830];
export const SHOES = [0x1a1a1a, 0x3a2a1e, 0xe8e8e8, 0x5a4a3a, 0x2a2a34];
const pick = (a, r) => a[Math.floor(r() * a.length)];

export function randomLook(r = Math.random) {
  const fem = r() < 0.5;
  return {
    s: (fem ? 0.93 : 0.99) + r() * 0.09,
    w: (fem ? 0.9 : 1) + r() * 0.12,
    fem,
    skin: pick(SKINS, r), hairC: pick(HAIRS, r), shirt: pick(SHIRTS, r), pants: pick(PANTS, r), shoes: pick(SHOES, r),
    hair: fem ? (r() < 0.75 ? 1 : 0) : (r() < 0.12 ? 2 : r() < 0.2 ? 3 : 0),
    sleeve: r() < 0.55 ? 1 : 0,
    capC: pick([0x1e1e22, 0x8a1e22, 0x2a3d66, 0xe8e8e8, 0x3d6b4a], r),
    jacket: r() < 0.3,
    // 小物（ときどき）
    glass: r() < 0.14 ? 1 + Math.floor(r() * 4) : 0,
    hat: r() < 0.07 ? (r() < 0.6 ? 1 : 2) : 0, hatC: pick([0x2a2a30, 0x6a2a2a, 0x2a3d66, 0xc9a66b, 0xe8e8e8], r),
    jk: r() < 0.18 ? 1 : 0, jkC: pick([0x1e1e22, 0x3a3a40, 0x4a3a2a, 0x2a3d66, 0x5a6a4a, 0x8a1e22], r),
    pack: r() < 0.1 ? 1 : 0, packC: pick([0x2a4a8a, 0x1e1e22, 0x8a1e22, 0x3d6b4a], r),
  };
}
export function copLook() {
  return { s: 1.0, w: 1.06, fem: false, skin: pick(SKINS, Math.random), hairC: 0x1a1410, shirt: 0x1d2a44, pants: 0x161c2a, shoes: 0x111111, hair: 3, sleeve: 1, capC: 0x141b2c, jacket: false, cop: true };
}

// 新しい人（見た目＋動きの状態）
export function makePerson(look) {
  return {
    look, x: 0, y: 0, z: 0, yaw: 0,
    ph: Math.random() * TAU, speed: 0, lie: 0, lieDir: 1, aim: 0, aimPitch: 0, punch: 0, sit: 0, hands: 0, crouch: 0, air: 0,
    gun: 0, // 0 なし 1 ピストル 2 長い銃
    hp: 100, visible: true,
  };
}

// 歩調（1 秒に何歩）: 実際の人の目安。歩き 1.3m/s → 1.8 歩/s（歩幅 0.73m）、走り 5m/s → 3.2 歩/s（1.6m）、全力 8m/s → 3.6 歩/s
const RUN0 = 2.4, RUN1 = 4.6;
// ほぼ止まっているときは足の運びも止める（0.3m/s 未満は歩幅 一定で歩調を落とす）
function cadence(sp) { return lerp(1.0 + 0.6 * Math.min(sp, 2.6), 2.55 + 0.13 * sp, smooth(RUN0, RUN1, sp)) * clamp(sp / 0.3, 0, 1); }
// 歩く・走るの位相を進める（1 歩 = π、左右で 2π）
// 両手を決めた位置（足もとから見た x・y・z）へ届かせる。r はハンドルを切った角度
const _hh = [0, 0, 0], _rl = [0, 0, 0], _rr = [0, 0, 0], _rt = new THREE.Vector3(), _ri = new THREE.Matrix4();
function reach(root, ch, H, dx, r, w, s) {
  _ri.copy(ch).invert().multiply(root);
  for (const sd of [1, -1]) {
    const x = sd * H[0]; _rt.set(x * Math.cos(r) + dx, H[1] + (sd < 0 && H[3] ? H[3] : 0), H[2] - x * Math.sin(r)).applyMatrix4(_ri); _rt.x -= sd * 0.185 * w; _rt.y -= 0.41 * s; _rt.z += 0.005;
    const a = 0.29 * s, b = 0.31 * s, d = clamp(_rt.length(), 0.12, (a + b) * 0.995), el = -Math.acos(clamp((d * d - a * a - b * b) / (2 * a * b), -1, 1)), up = _rt.y > 0.05, r2 = Math.hypot(_rt.x, _rt.y);
    const o = sd > 0 ? _rl : _rr; o[1] = up ? Math.atan2(-_rt.x, _rt.y) : Math.atan2(_rt.x, -_rt.y); o[0] = Math.atan2(-b * Math.sin(el), a + b * Math.cos(el)) - Math.atan2(_rt.z, up ? -r2 : r2); o[2] = el;
  }
}
const lieNow = (p) => p.lie > 0 || p.sit || p.bike || p.swim > 0 || p.climb > 0 || p.chute || p.ladder;
export function stepAnim(p, dt) {
  p.ph = (p.ph + cadence(p.speed) * dt * Math.PI) % (TAU * 100);
}
const _ft = [{}, {}];
// 片足の足首の位置と足の角度（g: 0 = かかとが着く → duty で離れる → 1）。pitch は + でつま先が下
function footAt(g, G, o) {
  const { duty, zf, travel, lift, hs, toe, rise, run, sp, s } = G;
  if (g < duty) {
    const u = g / duty;
    o.st = 1; o.u = u; o.z = zf - travel * u; o.lift = 0;
    o.pitch = u < 0.15 ? hs * (1 - u / 0.15) : u > rise ? toe * smooth(rise, 1, u) : 0;
  } else {
    const u = (g - duty) / (1 - duty);
    o.st = 0; o.u = u;
    o.z = zf - travel + travel * smooth(0, 1, Math.pow(u, lerp(1, 1.4, run)));
    // 振り出し: 走ると早いうちにかかとが高く上がる
    o.lift = lift * Math.pow(Math.sin(Math.PI * Math.pow(u, lerp(0.8, 0.6, run))), 1.3);
    const mid = -0.12 * clamp(sp, 0, 1);
    o.pitch = u < 0.45 ? lerp(toe, mid, smooth(0, 0.45, u)) : lerp(mid, hs, smooth(0.45, 1, u));
  }
  // つま先・かかとを支点に回るぶん足首が上がる
  o.y = G.a0 + o.lift + (o.pitch > 0 ? 0.13 * s * Math.sin(o.pitch) : 0.06 * s * Math.sin(-o.pitch));
  return o;
}

// ---------------------------------------------------------------- 描画
// 手足の形（関節の位置を中心にした丸い端・先が細くなる・筋肉のふくらみ）。上端 y=0 が関節、下端 y=-len が次の関節
function limbGeo(r0, r1, len, bulge, at = 0.35, seg = 12, N = 6, M = 10) {
  const pts = [];
  for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r1, -len + Math.sin(a) * r1)); }
  for (let i = M - 1; i >= 1; i--) {
    const t = i / M;
    const r = r0 + (r1 - r0) * t + bulge * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, t / (2 * at) ))), 1.4) * (t < 2 * at ? 1 : 0)
      + bulge * 0.35 * Math.sin(Math.PI * t);
    pts.push(new THREE.Vector2(r, -len * t));
  }
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r0, Math.sin(a) * r0)); }
  pts[0].x = 0; pts[pts.length - 1].x = 0;
  return new THREE.LatheGeometry(pts, seg);
}

// 遠くの人と影に使う 1 つの形: 6 角の丸い棒。部品の大きさに合わせて伸ばす（1 部品 36 面）
const BLOB = new THREE.LatheGeometry([[0, -1], [0.44, -0.84], [0.52, 0], [0.44, 0.84], [0, 1]].map((p) => new THREE.Vector2(...p)), 6);
const FAR = 42; // これより遠い人は全身を BLOB だけで描く（1 回の描画で全員）

export class Crowd {
  constructor(scene, max = 110) {
    this.max = max; this.scene = scene; this.cos = new Map(); this.cmat = new Map(); this.ghosts = []; this.gim = new Map(); this._rec = null;
    const mat = (rough, metal = 0) => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough, metalness: metal });
    const skin = mat(0.62), cloth = mat(0.88), hairM = mat(0.7), shoe = mat(0.55), gunM = mat(0.45, 0.6);
    const cap = (r, h, rs = 12) => new THREE.CapsuleGeometry(r, h, 4, rs);
    const sph = (ws, hs) => new THREE.SphereGeometry(1, ws, hs);
    const shoeG = new THREE.CapsuleGeometry(0.5, 1, 4, 10); shoeG.rotateX(Math.PI / 2);
    const gunG = new THREE.BoxGeometry(1, 1, 1);
    // lo: 離れた人に使う簡単な形（三角形が 1/4 くらい）
    const P = (name, geo, m, per = 1, shadow = true, lo = null) => {
      const im = new THREE.InstancedMesh(geo, m, max * per);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, _c.set(0xffffff));
      im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.userData.sh = shadow; im.castShadow = shadow && (this._own !== false || name === 'umb'); im.receiveShadow = true; // 影は下の sh がまとめて落とす（傘だけは本物の形）
      im.frustumCulled = false;
      im.count = 0;
      scene.add(im);
      if (name) this[name] = im;
      this.parts.push(im);
      if (lo) im.userData.lo = P(null, lo, m, per, shadow);
      // fit: BLOB をこの部品の大きさに合わせる位置と倍率
      if (name !== 'umb') { geo.computeBoundingBox(); const b = geo.boundingBox, f = im.userData.fit = { c: b.getCenter(new THREE.Vector3()), s: b.getSize(new THREE.Vector3()) }; f.s.y /= 2; if (lo) im.userData.lo.userData.fit = f; }
      return im;
    };
    this.parts = []; this.addPart = P; this.worn = new Map();
    // far: 遠くの人（全部品まとめて）、sh: 人の影（画面には出さず、影の地図にだけ描く）
    const blob = (m, n) => { const im = new THREE.InstancedMesh(BLOB, m, n); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.count = 0; im.visible = false; scene.add(im); return im; };
    this.far = blob(mat(0.8), max * 20); this.far.setColorAt(0, _c.set(0xffffff)); this.far.instanceColor.setUsage(THREE.DynamicDrawUsage); this.far.receiveShadow = true;
    const sh = this.sh = blob(skin, max * 20); sh.castShadow = true; this.shN = 0;
    sh.onBeforeShadow = () => { sh.count = this.shN; }; sh.onAfterShadow = () => { sh.count = 0; };
    P('head', sph(16, 12), skin, 1, true, sph(9, 6));
    const capLo = (r, h) => new THREE.CapsuleGeometry(r, h, 2, 8);
    // もともとの髪型（ショート・ロング・キャップ）はこの形のまま変えない（じゅうゲーマース2 の指定）
    P('hair', new THREE.SphereGeometry(1, 16, 10, 0, TAU, 0, Math.PI * 0.56), hairM, 1, true, new THREE.SphereGeometry(1, 9, 5, 0, TAU, 0, Math.PI * 0.56));
    P('hairLong', cap(0.5, 1, 10), hairM, 1, true, capLo(0.5, 1));
    P('neck', new THREE.CylinderGeometry(1, 1, 1, 10), skin);
    P('torso', cap(0.5, 1, 14), cloth, 1, true, capLo(0.5, 1));
    P('pelvis', cap(0.5, 1, 12), cloth, 1, true, capLo(0.5, 1));
    const upperG = limbGeo(0.053, 0.043, 0.29, 0.009, 0.4), limb = (...a) => [limbGeo(...a), limbGeo(...a, 7, 2, 4)], upperLo = limbGeo(0.053, 0.043, 0.29, 0.009, 0.4, 7, 2, 4);
    const L2 = (name, m, ...a) => { const [h, l] = limb(...a); P(name, h, m, 2, true, l); };
    P('upper', upperG, cloth, 2, true, upperLo);
    P('upperS', upperG, skin, 2, true, upperLo); // 半そでの腕（肌の質感）
    // 半そで: 肩の丸い部分まですっぽり覆う（腕の肌色が肩からはみ出さないように）
    L2('sleeve', cloth, 0.062, 0.057, 0.12, 0.004, 0.4);
    L2('fore', skin, 0.043, 0.03, 0.235, 0.009, 0.25);
    P('hand', sph(8, 6), skin, 2, true, sph(5, 4));
    L2('thigh', cloth, 0.082, 0.056, 0.44, 0.012, 0.3);
    L2('shin', cloth, 0.056, 0.037, 0.42, 0.015, 0.28);
    const shoeLo = new THREE.CapsuleGeometry(0.5, 1, 2, 6); shoeLo.rotateX(Math.PI / 2);
    P('shoe', shoeG, shoe, 2, true, shoeLo);
    const capTop = new THREE.CylinderGeometry(1, 1, 1, 14); capTop.translate(0, 0.5, 0); P('capT', capTop, cloth);
    const brim = new THREE.CylinderGeometry(1, 1, 1, 14, 1, false, -Math.PI / 2, Math.PI); brim.scale(1, 1, 1.4); P('capB', brim, cloth);
    P('jkArm', upperG, cloth, 2, true, upperLo);
    P('gun', gunG, gunM, 3, false); // 銃は 1 人 3 個まで（スナイパーのスコープ・ロケットの筒）
    // 小物（スマホ・紙袋・傘の柄）と傘
    P('item', gunG, mat(0.7), 3, false);
    const umbG = new THREE.ConeGeometry(1, 0.34, 14, 1, false); umbG.translate(0, 0.17, 0);
    P('umb', umbG, cloth, 1, true);
    this.n = {};
    this.handR = new THREE.Matrix4();
    this.ox = 0; this.oy = 0; this.oz = 0;
  }
  // o: 描く原点（カメラの近く）。行列は原点からの位置で持つ（島の端のような遠い所でも float32 の丸めでガタガタしない）
  // zoom: 望遠の倍率（スコープでは遠くの人も細かい形で描く）
  // shR: 影を描く広さ（at のまわり）。0 なら人の影をまとめない
  begin(o, zoom = 1, shR = 0, at = null) {
    this._lod3 = (FAR * Math.max(1, zoom)) ** 2; this._shR2 = shR * shR; this._at = at; this.far.count = 0; this.shN = 0; this._far = this._shOn = false;
    const own = !(shR > 0); if (own !== this._own) { this._own = own; for (const im of this.parts) if (im.userData.sh && im.userData.fit) im.castShadow = own; }
    this._rec = null; this._cam = o || null; this._lod2 = (17 * Math.max(1, zoom)) ** 2; this._lo = false;
    if (o) { this.ox = Math.round(o.x / 16) * 16; this.oy = Math.round(o.y / 16) * 16; this.oz = Math.round(o.z / 16) * 16; }
    for (const im of this.parts) { im.count = 0; im.position.set(this.ox, this.oy, this.oz); }
    for (const im of [this.far, this.sh]) im.position.set(this.ox, this.oy, this.oz);
  }
  end() {
    this._wet = 0; this.drawGhosts();
    this.far.visible = this.far.count > 0; this.sh.visible = this.shN > 0;
    for (const [im, n] of [[this.far, this.far.count], [this.sh, this.shN]]) if (n) {
      const a = im.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, n * 16); a.needsUpdate = true;
      if (im.instanceColor) { const c = im.instanceColor; c.clearUpdateRanges(); c.addUpdateRange(0, n * 3); c.needsUpdate = true; }
    }
    // 使った分だけ GPU に送る。0 個の部品は描かない
    for (const im of this.parts) {
      im.visible = im.count > 0;
      if (!im.count) continue;
      const a = im.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, im.count * 16); a.needsUpdate = true;
      if (im.instanceColor) { const c = im.instanceColor; c.clearUpdateRanges(); c.addUpdateRange(0, im.count * 3); c.needsUpdate = true; }
    }
  }
  // ぬれた服と髪は暗く、少し青く（肌はそのまま）
  tone(col) { _c.setHex(col); const w = this._wet; if (w > 0 && col !== this._skin) { _c.r *= 1 - 0.56 * w; _c.g *= 1 - 0.52 * w; _c.b *= 1 - 0.46 * w; } return _c; }
  put(im, m, ox, oy, oz, sx, sy, sz, col) {
    const f = im.userData.fit;
    if (f && (this._far || (this._shOn && im.userData.sh))) {
      _l.compose(_v.set(ox + sx * f.c.x, oy + sy * f.c.y, oz + sz * f.c.z), IDQ, _s.set(sx * f.s.x, sy * f.s.y, sz * f.s.z));
      _w.multiplyMatrices(m, _l);
      const e = _w.elements; e[12] -= this.ox; e[13] -= this.oy; e[14] -= this.oz;
      if (this._shOn && im.userData.sh && this.shN < this.sh.instanceMatrix.count) this.sh.setMatrixAt(this.shN++, _w);
      if (this._far) { const F = this.far; if (F.count < F.instanceMatrix.count) { F.setMatrixAt(F.count, _w); F.setColorAt(F.count++, this.tone(col)); } return; }
    }
    if (this._lo && im.userData.lo) im = im.userData.lo;
    if (im.count >= im.instanceMatrix.count) return;
    _l.compose(_v.set(ox, oy, oz), IDQ, _s.set(sx, sy, sz));
    _w.multiplyMatrices(m, _l);
    const e = _w.elements; e[12] -= this.ox; e[13] -= this.oy; e[14] -= this.oz;
    im.setMatrixAt(im.count, _w);
    im.setColorAt(im.count, this.tone(col));
    im.count++;
    if (this._rec) this._rec.push(im, _w.clone(), col);
  }
  // 服屋の髪型・小物（wear.js）。使ったときに作る
  wear(k) {
    let im = this.worn.get(k); if (im) return im;
    const D = wearDef(k); im = this.addPart(null, D.geo, D.mat, 1, D.shadow, D.lo);
    for (const m of [im, im.userData.lo]) if (m) m.position.set(this.ox, this.oy, this.oz);
    this.worn.set(k, im); return im;
  }
  // ---- コスチューム（costumes.js の部品の表）。使う形だけ、使ったときに作る
  cosMesh(g, m) {
    const k = g + m; let im = this.cos.get(k); if (im) return im;
    let mt = this.cmat.get(m); if (!mt) this.cmat.set(m, mt = costumeMat(m));
    const n = Math.min(16, this.max) * 26; let geo = costumeGeo(g), depth = null; // 同時に着て見えるのは 16 人ぶん
    if (LEGGED.has(g)) { // 脚に合わせて曲がる布
      geo = geo.clone(); geo.setAttribute('leg', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage));
      mt = mt.clone(); mt.side = THREE.DoubleSide; mt.onBeforeCompile = legCloth;
      depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }); depth.onBeforeCompile = legCloth;
    }
    im = new THREE.InstancedMesh(geo, mt, n); if (depth) im.customDepthMaterial = depth;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.setColorAt(0, _c.set(0xffffff)); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
    im.castShadow = m !== 'g'; im.receiveShadow = true; im.frustumCulled = false; im.count = 0; im.position.set(this.ox, this.oy, this.oz);
    this.scene.add(im); this.parts.push(im); this.cos.set(k, im);
    return im;
  }
  costume(C, p, s, w) {
    for (const P of C.parts) {
      const col = P.c < 0 ? p.look.skin : P.c;
      if (P.f === 1 && p.sit && !p.bike) continue;
      const im = this.cosMesh(P.g, P.m); if (im.count >= im.instanceMatrix.count) continue;
      _w.copy(M[P.b]).scale(_s.set(P.b === 3 ? 1 : w, s, P.b === 3 ? 1 : w));
      if (P.f === 1) { // マント: 付け根から、速いほど後ろへなびく
        const t = p._cape = (p._cape ?? 0) + ((0.1 + Math.min(p.sit ? 6 : p.speed || 0, 9) * 0.11 + (p.air > 0 ? 0.5 : 0)) - (p._cape ?? 0)) * 0.06;
        _l.makeRotationX(t + Math.sin(performance.now() * 0.006) * 0.03 * Math.min(1, t * 2)); _l.setPosition(P.p[0], P.p[1], P.p[2]); _w.multiply(_l); _w.scale(_s.set(P.s[0], P.s[1], P.s[2]));
      } else { if (P.f === 3) { const k = holeK(p.mouth); _l.makeScale(1, k, 1); _l.setPosition(0, AKU_TOP * (1 - k), 0); _w.multiply(_l); } else if (P.f === 2) _w.multiply(_l.makeTranslation(0, jawY(p.mouth), 0)); _w.multiply(P.mtx); }
      const e = _w.elements; e[12] -= this.ox; e[13] -= this.oy; e[14] -= this.oz;
      const lg = im.geometry.attributes.leg; let la = null;
      if (lg) { const q = M[1].elements, ang = (H) => { const h = H.elements; return Math.atan2(h[4] * q[8] + h[5] * q[9] + h[6] * q[10], h[4] * q[4] + h[5] * q[5] + h[6] * q[6]); }; la = [ang(M[8]), ang(M[10])]; lg.setXY(im.count, la[0], la[1]); lg.needsUpdate = true; }
      im.setMatrixAt(im.count, _w); im.setColorAt(im.count, _c.setHex(col)); im.count++;
      if (this._rec) { const m = _w.clone(); m.leg = la; this._rec.push(im, m, col); }
    }
  }
  // ---- 残像: 0.2 秒ごとに今の姿をそのまま写して置く。1.1 秒かけて消える
  ghostStart(p, fx) {
    const t = performance.now() * 0.001;
    if (t - (p._gT || 0) < 0.2 || (p._gX !== undefined && (p.x - p._gX) ** 2 + (p.y - p._gY) ** 2 + (p.z - p._gZ) ** 2 < 0.04)) return; // 止まっているあいだは重ねない
    p._gT = t; p._gX = p.x; p._gY = p.y; p._gZ = p.z;
    const g = { t, fx, x: this.ox, y: this.oy, z: this.oz, h: (t * 0.45) % 1, it: [] };
    this.ghosts.push(g); if (this.ghosts.length > 40) this.ghosts.shift();
    this._rec = g.it;
  }
  ghostMesh(im) {
    let g = this.gim.get(im); if (g) return g;
    const geo = new THREE.BufferGeometry(); geo.index = im.geometry.index; for (const k of ['position', 'normal', 'uv', 'color']) if (im.geometry.attributes[k]) geo.setAttribute(k, im.geometry.attributes[k]);
    const n = [...this.cos.values()].includes(im) ? im.instanceMatrix.count : Math.max(48, Math.min(40, this.max) * Math.ceil(im.instanceMatrix.count / Math.max(1, this.max))), al = new THREE.InstancedBufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage); geo.setAttribute('ga', al);
    if (!this.gmat) {
      this.gmat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, transparent: true, side: THREE.FrontSide });
      this.gmat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float ga; varying float vGa;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGa = ga;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGa;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vGa;');
      };
    }
    let gm = this.gmat; if (im.material.map || im.material.vertexColors) { gm = this.gmat.clone(); gm.onBeforeCompile = this.gmat.onBeforeCompile; gm.map = im.material.map; gm.vertexColors = im.material.vertexColors; }
    if (im.geometry.attributes.leg) { const base = this.gmat.onBeforeCompile; geo.setAttribute('leg', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage)); gm = this.gmat.clone(); gm.onBeforeCompile = (sh) => { base(sh); legCloth(sh); }; } // 絵や色の付いた部品は残像にも同じ絵
    g = new THREE.InstancedMesh(geo, gm, n); g.setColorAt(0, _c.set(0xffffff)); g.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.instanceColor.setUsage(THREE.DynamicDrawUsage);
    g.frustumCulled = false; g.castShadow = false; g.receiveShadow = false; g.count = 0; g.renderOrder = 3; this.scene.add(g); this.gim.set(im, g);
    return g;
  }
  drawGhosts() {
    const t = performance.now() * 0.001;
    for (const g of this.gim.values()) { g.count = 0; g.position.set(this.ox, this.oy, this.oz); }
    while (this.ghosts.length && t - this.ghosts[0].t > 1.1) this.ghosts.shift();
    for (const gh of this.ghosts) {
      const a = 0.62 * (1 - (t - gh.t) / 1.1), dx = gh.x - this.ox, dy = gh.y - this.oy, dz = gh.z - this.oz;
      if (a <= 0 || t - gh.t < 0.06) continue; // 出たばかりは本人と重なる
      for (let i = 0; i < gh.it.length; i += 3) {
        const g = this.ghostMesh(gh.it[i]); if (g.count >= g.instanceMatrix.count) continue;
        _w.copy(gh.it[i + 1]); _w.elements[12] += dx; _w.elements[13] += dy; _w.elements[14] += dz;
        g.setMatrixAt(g.count, _w);
        const la = gh.it[i + 1].leg; if (la) { const at = g.geometry.attributes.leg; at.setXY(g.count, la[0], la[1]); at.needsUpdate = true; }
        _c.setHex(gh.it[i + 2]); if (gh.fx === 2) _c.lerp(_gc.setHSL(gh.h, 1, 0.55), 0.8);
        g.setColorAt(g.count, _c); g.geometry.attributes.ga.setX(g.count, a); g.count++;
      }
    }
    for (const g of this.gim.values()) { g.visible = g.count > 0; if (g.visible) { g.instanceMatrix.needsUpdate = true; g.instanceColor.needsUpdate = true; g.geometry.attributes.ga.needsUpdate = true; } }
  }

  // 1 人分の部品を書き込む。base を渡すと（車の座席など）その行列の中に置く
  add(p, base = null) {
    {
      const c = this._cam, e = base && base.elements, x = e ? e[12] : p.x, y = e ? e[13] : p.y, z = e ? e[14] : p.z;
      const d2 = c ? (x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 : 0, a = this._at;
      this._lo = d2 > this._lod2; this._far = d2 > this._lod3 && !p.look.cos;
      this._shOn = this._shR2 > 0 && !!a && (x - a.x) ** 2 + (z - a.z) ** 2 < this._shR2;
    }
    const L = p.look.cos ? dress(p.look) : p.look, s = L.s, w = L.w; this._wet = p.wet > 0.02 ? p.wet : 0; this._skin = L.skin;
    this._rec = null; if ((!base || p.bike) && !p.rag && !(p.lie > 0) && isGhost(p.look.fx)) this.ghostStart(p, p.look.fx);
    const sp = p.speed, run = smooth(RUN0, RUN1, sp), moving = clamp(sp / 1.1, 0, 1), walk = 1 - run;
    const ph = p.ph, g0 = ((ph / TAU) % 1 + 1) % 1; // 左足の周期（0 = 左のかかとが着く）
    // 時間（曲がるときの傾き・着地のため）
    const now = performance.now() * 0.001, dtA = clamp(now - (p._at || now), 0, 0.1); p._at = now;
    if (!base && dtA > 0) {
      let dy = p.yaw - (p._yaw ?? p.yaw); dy = ((dy + Math.PI) % TAU + TAU) % TAU - Math.PI; p._yaw = p.yaw;
      const tgt = clamp(-(dy / dtA) * sp * 0.04, -0.28, 0.28) * (p.air > 0 ? 0 : 1);
      p._roll = (p._roll || 0) + (tgt - (p._roll || 0)) * Math.min(1, dtA * 7);
    }
    if (p.air > 0) p._air = 1; else if (p._air) { p._air = 0; p._land = 1; }
    p._land = Math.max(0, (p._land || 0) - dtA * 3.2);
    // ---- 足の運び（足首の目標 → 2 本の骨の IK でひざを曲げる。接地中の足は地面に止まる） ----
    const l1 = 0.44 * s, l2 = 0.42 * s, LEG = l1 + l2, a0 = 0.045 * s;
    const cd = cadence(sp), stepL = cd > 1e-4 ? sp / cd : 0, fk = clamp(sp / 1.1, 0, 1);
    const duty = lerp(0.62, 0.36, run);
    const travel = Math.max(0, stepL * 2 * duty * lerp(1, 0.75, run) - 0.2 * s * fk);
    const Gt = {
      duty, travel, zf: travel * lerp(0.5, 0.38, run), run, sp, s, a0,
      lift: lerp(0.11, 0.3, run) * s * fk + smooth(4.6, 8, sp) * 0.14 * s,
      hs: lerp(-0.3, -0.06, run) * fk, toe: lerp(0.6, 0.8, run) * fk, rise: lerp(0.55, 0.35, run),
    };
    const fL = footAt(g0, Gt, _ft[0]), fR = footAt((g0 + 0.5) % 1, Gt, _ft[1]);
    // 立ち止まり: 片足に体重をのせ、もう片方は少し前でゆるめる（ゆっくり入れかわる）
    const idle = 1 - smooth(0.05, 0.5, sp);
    if (idle > 0 && !p.sit) {
      // 体重をのせる足は 20 秒くらいでゆっくり入れかわる（-1 左 … +1 右）
      if (p._seed === undefined) p._seed = Math.random() * 100;
      const side = clamp(Math.sin(now * 0.3 + p._seed) * 3, -1, 1);
      for (const [f, k] of [[fR, Math.max(0, side)], [fL, Math.max(0, -side)]]) { f.z += 0.09 * s * idle * k; f.y += 0.012 * idle * k; f.pitch -= 0.06 * idle * k; }
      fL.z -= 0.02 * idle * Math.max(0, side); fR.z -= 0.02 * idle * Math.max(0, -side);
      p._idleSide = side;
    }
    // 腰の高さ: 歩きは接地した脚の真ん中で一番高く、走りは空中で一番高い
    const gm = (((g0 - duty * 0.5) % 0.5) + 0.5) % 0.5 * 2;
    let hipH = a0 + LEG * lerp(0.993, 0.95, run) + walk * 0.02 * s * (Math.cos(gm * TAU) - 1) * fk - run * 0.035 * s * Math.cos(gm * TAU);
    for (const f of _ft) if (f.st) hipH = Math.min(hipH, f.y + Math.sqrt(Math.max(0, (LEG * 0.997) ** 2 - f.z * f.z)));
    if (idle > 0) hipH -= 0.012 * s * idle;
    let lean = lerp(0.03, 0.15, run) * moving + smooth(4.6, 8, sp) * 0.08, bob = 0;
    // しゃがむ: 腰を落として前かがみ（足は運べる）
    if (p.crouch > 0) { const k = p.crouch; hipH -= 0.33 * s * k; lean += 0.32 * k; fL.z += 0.1 * k * idle; fR.z -= 0.08 * k * idle; }
    // 着地: ひざで受ける
    const land = p._land > 0 ? Math.sin(Math.PI * (1 - p._land)) : 0;
    hipH -= land * 0.11 * s; lean += land * 0.15;
    // 横ゆれ（体重がのった足の上へ）と骨盤のひねり
    const sway = walk * 0.022 * s * Math.cos((g0 - duty * 0.5) * TAU) * fk + (idle > 0 ? 0.018 * s * idle * (p._idleSide ?? 0) : 0);
    const pyaw = -lerp(0.1, 0.16, run) * Math.cos(g0 * TAU) * fk;
    // 2 本の骨の IK（前後の面）。戻り値 [股, ひざ]
    const ik = (f) => {
      const dz = f.z, dy = f.y - hipH;
      let D = Math.hypot(dz, dy); D = clamp(D, 0.3 * LEG, LEG * 0.999);
      const al = Math.atan2(dz, -dy);
      const be = Math.acos(clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1));
      const ga = Math.acos(clamp((l1 * l1 + l2 * l2 - D * D) / (2 * l1 * l2), -1, 1));
      return [-(al + be) - lean, Math.PI - ga];
    };
    // エモート（emotes.js）: 足と腰はここで、腕などはあとで重ねる
    let E = null, ek = 0;
    if (p.em || p._emK > 0) {
      const chg = p.em && p._emL !== p.em && p._emK > 0; // 別の動作へ: 前の姿勢をいちど戻してから
      if (p.em && !chg) { p._emL = p.em; p._emT = p.emT || 0; } else p._emT = (p._emT || 0) + dtA;
      p._emK = clamp((p._emK || 0) + (p.em && !chg ? dtA : -dtA) * (p._emL === 'sit' || p._emL === 'lie' ? 2.8 : chg ? 9 : 6), 0, 1);
      ek = p.rag || lieNow(p) || base ? 0 : smooth(0, 1, p._emK); if (ek > 0) E = emotePose(p._emL, p._emT);
    }
    if (E) { hipH -= E.dy * s * ek; lean = lerp(lean, E.lean, ek); fL.z += E.fl[0] * s * ek; fL.y += E.fl[1] * s * ek; fR.z += E.fr[0] * s * ek; fR.y += E.fr[1] * s * ek; }
    // スケボー（skate.js）: 横向きに立ち、足を前後に開いてひざを曲げる
    const K = p.bike === 3 ? p.sk : null; let legAb = 0;
    if (K) {
      legAb = 0.36; lean = 0.12 + K.c * 0.42; hipH = a0 + LEG * (0.9 - 0.36 * K.c - 0.16 * K.air); fL.z = fR.z = 0; const d = hipH - (hipH - a0) / Math.cos(legAb);
      fL.y = fR.y = d; fL.pitch = fR.pitch = 0; fR.y += K.push > 0 ? -0.1 * s * K.push : 0;
      if (K.m) { // 1 スキー（前向きで両足をそろえる）・2 電動キックボード（片足を前に）・3 ハンググライダー（体をのばす）
        legAb = K.m === 1 ? 0.045 : 0.02; const c = K.c; hipH = a0 + LEG * (K.m === 1 ? 0.95 - 0.36 * c - 0.1 * K.air : K.m === 2 ? 0.965 - 0.06 * c : 0.995); lean = K.m === 1 ? 0.2 + c * 0.85 : K.m === 2 ? 0.09 : 0; fL.y = fR.y = a0;
        if (K.m === 1) fL.z = fR.z = 0.05 + 0.1 * c; if (K.m === 2) { fL.z = 0.13; fR.z = -0.15; }
      }
    }
    // 梯子（ladder: 1、ladY: 梯子の下からの高さ）: 左右の手足をかわるがわる次の段へ。段は 0.3m おき、1 回りで 2 段
    let Ld = 0, hL = 0, hR = 0;
    if (p.ladder) {
      const st = (o) => { const f = ((p.ladY || 0) / 0.6 + o) % 1, u = f < 0 ? f + 1 : f; return u < 0.66 ? [-u * 0.6, 0] : [-0.396 + 0.396 * smooth(0, 1, (u - 0.66) / 0.34), Math.sin((u - 0.66) / 0.34 * Math.PI)]; };
      const a = st(0), b = st(0.5); Ld = 1; lean = 0.06; bob = 0; hipH = a0 + LEG * 0.965;
      // 右手と左足、左手と右足が組で動く
      hL = 1.665 + a[0]; hR = 1.665 + b[0]; fR.y = a0 + 0.465 + a[0]; fR.z = 0.27 - a[1] * 0.09; fL.y = a0 + 0.465 + b[0]; fL.z = 0.27 - b[1] * 0.09; fL.pitch = fR.pitch = 0;
    }
    let [hipL, kneeL] = ik(fL), [hipR, kneeR] = ik(fR);
    let footL = fL.pitch, footR = fR.pitch, footFlat = 1;
    // ---- 腕: 反対の脚と逆に振る。走るとひじを曲げて前寄りに ----
    const ca = Math.cos(g0 * TAU), armK = clamp(sp / 1.3, 0, 1);
    const AA = lerp(0.28, 0.72, run) * armK;
    let shL = AA * ca - run * 0.18 * armK, shR = -AA * ca - run * 0.18 * armK;
    let abL = lerp(0.09, 0.15, run * armK), abR = -abL;
    let elL = -(0.14 + lerp(0.12, 1.3, run) * armK + lerp(0.2, 0.35, run) * armK * Math.max(0, -ca));
    let elR = -(0.14 + lerp(0.12, 1.3, run) * armK + lerp(0.2, 0.35, run) * armK * Math.max(0, ca));
    if (idle > 0) { abL += 0.02 * idle; abR -= 0.02 * idle; }
    let headP = 0, headY = 0, twist = 0;
    // 息づかい
    const breath = Math.sin(now * 2.1 + (p._seed || 0)) * 0.006;
    // 空中（ジャンプ）
    if (p.air > 0) { kneeL = 0.9; kneeR = 0.4; hipL = -0.5; hipR = 0.2; shL = -0.8; shR = -0.6; abL = 0.4; abR = -0.4; footFlat = 0; footL = footR = 0.35; hipH = a0 + LEG * 0.993 + 0.05; }
    // 座る（車）
    if (p.sit) {
      hipL = hipR = -1.45; kneeL = kneeR = 1.45; lean = -0.12; bob = 0; footFlat = 0; footL = footR = 0.1; hipH = 0.9 * s;
      shL = shR = -0.95; abL = 0.12; abR = -0.12; elL = elR = -0.55;
      if (p.steer) { shL -= p.steer * 0.25; shR += p.steer * 0.25; }
      if (p.bike === 1) {
        // バイク: 前かがみでハンドル、足はステップ
        hipL = hipR = -1.25; kneeL = kneeR = 1.95; lean = 0.42; footL = footR = 0.35;
        shL = shR = -1.2 - (p.steer || 0) * 0.1; abL = 0.22; abR = -0.22; elL = elR = -0.3;
      } else if (p.bike === 2) {
        // 自転車: ペダルをこぐ（左右は半周ずれる）
        const q = Math.sin(p.pedal || 0);
        hipL = -1.05 - 0.32 * q; hipR = -1.05 + 0.32 * q; kneeL = 1.07 + 0.53 * q; kneeR = 1.07 - 0.53 * q;
        lean = 0.3; footL = footR = 0.2; shL = shR = -1.1; abL = 0.15; abR = -0.15; elL = elR = -0.25;
      }
    }
    // パラシュート: 両手を上げてひもを持ち、足はぶら下がる
    if (p.chute) {
      shL = shR = -2.75; abL = 0.32; abR = -0.32; elL = elR = -0.25;
      hipL = -0.12; hipR = -0.25; kneeL = 0.22; kneeR = 0.35; footFlat = 0; footL = footR = 0.4; lean = 0;
    }
    // よじ登り（climb: 0→1）: 段の角に両手をかけ、体を引き上げ、左ひざをのせて立ち上がる
    if (p.climb > 0) {
      const c = p.climb, H = p.climbH || 1.5;
      const k = 1 - smooth(0.8, 1, c); // 最後はふつうの立ち姿へ
      const rise = smooth(0.06, 0.7, c), fw = smooth(0.52, 0.95, c);
      // 手: 段の角（体の前・段の上）を肩から見た向き。届くときはひじを曲げる
      const f = 0.4 * s * (1 - fw) + 0.12 * s, dv = H * (1 - rise) - 1.42 * s + 0.03, LA = 0.62 * s;
      const th = Math.atan2(f, -dv), dist = Math.hypot(f, dv);
      const bend = dist < LA ? Math.acos(clamp(dist / LA, 0, 1)) * 2 : 0;
      const sh = -th + bend * 0.5, el = -bend;
      const hk = k * smooth(0, 0.12, c);
      shL = lerp(shL, sh, hk); shR = lerp(shR, sh, hk); abL = lerp(abL, 0.22, hk); abR = lerp(abR, -0.22, hk); elL = lerp(elL, el, hk); elR = lerp(elR, el, hk);
      // 脚: 右はぶら下がり、左ひざを高く上げて段にのせる
      const lk = smooth(0.18, 0.48, c) * (1 - smooth(0.72, 0.95, c)), rk = smooth(0.04, 0.25, c) * (1 - smooth(0.78, 1, c));
      hipL = lerp(hipL, -1.85, lk); kneeL = lerp(kneeL, 2.15, lk);
      hipR = lerp(hipR, 0.12, rk); kneeR = lerp(kneeR, 0.45, rk);
      if (lk > 0.05 || rk > 0.05) { footFlat = 0; footL = lerp(footL, 0.3, lk); footR = lerp(footR, 0.5, rk); }
      lean = lerp(lean, 0.55, smooth(0.25, 0.6, c) * (1 - smooth(0.72, 0.97, c)));
      headP -= 0.35 * (1 - smooth(0.12, 0.45, c));
      bob = 0;
    }
    if (p.lookY) headY += p.lookY * 0.9;
    // スマホを見る
    if (p.phone > 0 && !p.aim && !p.sit) { const k = p.phone; shR = lerp(shR, -0.5, k); abR = lerp(abR, 0.32, k); elR = lerp(elR, -1.8, k); headP += 0.38 * k; }
    // 立ち話の身ぶり
    if (p.talk > 0 && !p.phone) { const k = p.talk, tt = performance.now() * 0.001 + p.ph; shR = lerp(shR, -0.45 + Math.sin(tt * 2.6) * 0.22, k); elR = lerp(elR, -1.25 + Math.sin(tt * 3.7) * 0.3, k); headY += Math.sin(tt * 0.9) * 0.15 * k; }
    // 傘をさす（左手）
    if (p.umb > 0) { const k = p.umb; shL = lerp(shL, -1.2, k); abL = lerp(abL, 0.12, k); elL = lerp(elL, -1.5, k); }
    // 両手を上げる（降参）
    if (p.hands > 0) { shL = shR = lerp(shL, -3.0, p.hands); abL = lerp(abL, 0.35, p.hands); abR = lerp(abR, -0.35, p.hands); elL = elR = lerp(elL, -0.4, p.hands); }
    // 構える
    if (p.aim > 0) {
      // aimPitch は負 = 上（カメラと同じ）。肩は −π/2 が前、−π が真上
      const k = p.aim, pitch = p.aimPitch;
      shR = lerp(shR, -Math.PI / 2 + pitch, k); abR = lerp(abR, -0.05, k); elR = lerp(elR, 0, k);
      if (p.gun >= 2) { shL = lerp(shL, -Math.PI / 2 + pitch + 0.25, k); abL = lerp(abL, -0.55, k); elL = lerp(elL, -0.6, k); twist = lerp(0, 0.35, k); }
      else { shL = lerp(shL, -Math.PI / 2 + pitch + 0.15, k); abL = lerp(abL, -0.45, k); elL = lerp(elL, -0.35, k); }
      headP = -pitch * 0.6 * k;
    }
    // パンチ: 両こぶしをあごの前に構え、右をまっすぐ突き出して戻す（肩を入れて体ごと前へ）
    if (p.punch > 0) {
      const t = 1 - Math.min(1, p.punch);
      const gw = Math.min(1, p.punch * 5); // 構え（最後に下ろす）
      const ext = t < 0.3 ? smooth(0, 0.3, t) : t < 0.5 ? 1 : 1 - smooth(0.5, 1, t);
      shL = lerp(shL, -0.75, gw); abL = lerp(abL, 0.2, gw); elL = lerp(elL, -2.15, gw);
      shR = lerp(shR, lerp(-0.6, -1.52, ext), gw); abR = lerp(abR, lerp(-0.2, 0.1, ext), gw); elR = lerp(elR, lerp(-2.1, -0.08, ext), gw);
      twist = 0.42 * ext * gw; lean += 0.1 * ext * gw; headP += 0.08 * gw;
    }
    // 泳ぐ（swim: 0 立ち泳ぎ 〜 1 前へ進む、swimP: 体の上下の向き）
    const sw = p.swim > 0 && !p.sit && !p.bike && !base && !(p.lie > 0) ? p.swim : 0, swK = sw > 0 ? smooth(0.02, 1, sw) : 0;
    if (sw > 0) {
      // 動きの進み具合は少しずつ足す（時刻 × 速さで求めると、速さが変わったときに腕が高速で回ってしまう）
      const sd = clamp(now - (p._swN ?? now), 0, 0.1), S = p._sw || (p._sw = { t: 0, l: 0, r: 0, w: 0 }); p._swN = now;
      S.t = (S.t + sd * (3.2 + swK * 1.6)) % (TAU * 100);
      S.w = clamp(S.w + (sw > 0.35 ? sd : -sd) * 2.2, 0, 1); // 立ち泳ぎ → クロールへ、約 0.45 秒でつなぐ
      // 腕ごとの角度。右腕は少し速く回して半周ずれへ追いつかせ、止まるときは近いほうの向きへ戻す（どちらも回る速さに上限）
      const wrap = (v) => v - TAU * Math.round(v / TAU);
      if (sw > 0.35) {
        const v = 4.6 * S.w; let lag = (S.l + Math.PI - S.r + 0.4) % TAU; if (lag < 0) lag += TAU; lag -= 0.4;
        S.l = wrap(S.l + v * sd); S.r = wrap(S.r + (v + clamp(lag * 4, -2, 2.2) * S.w) * sd);
      } else { S.l -= clamp(S.l * 5, -5, 5) * sd; S.r -= clamp(S.r * 5, -5, 5) * sd; }
      const tt = S.t, kk = Math.sin(tt * 2), w1 = smooth(0, 1, S.w);
      if (!(p.aim > 0.3)) { // クロール: 腕を交互に回す（水の上を通って前へ出し、水の中を後ろへかく）
        const sway = Math.sin(tt) * 0.25 * (1 - w1); shL = -0.7 + sway + S.l; shR = -0.7 - sway + S.r;
        abL = lerp(0.75 + Math.sin(tt) * 0.3, 0.12, w1); abR = -abL; elL = elR = lerp(-0.5, -0.3, w1);
      }
      hipL = lerp(-0.35 + kk * 0.3, kk * 0.3, swK); hipR = lerp(-0.35 - kk * 0.3, -kk * 0.3, swK);
      kneeL = lerp(0.7 - kk * 0.3, 0.2 - kk * 0.18, swK); kneeR = lerp(0.7 + kk * 0.3, 0.2 + kk * 0.18, swK);
      footFlat = 0; footL = footR = lerp(0.5, 1.1, swK); lean = 0; bob = Math.sin(now * 1.7) * 0.03; twist = Math.sin(tt) * 0.2 * swK; headP -= 0.75 * swK; hipH = a0 + LEG * 0.99;
    }
    // 倒れる（lie: 0 立つ → 1 寝る）
    const lie = p.lie;
    if (lie > 0) {
      const k = smooth(0, 1, lie);
      abL = lerp(abL, 1.1, k); abR = lerp(abR, -1.3, k); shL = lerp(shL, -0.3, k); shR = lerp(shR, 0.2, k);
      elL = lerp(elL, -0.5, k); elR = lerp(elR, -0.2, k);
      hipL = lerp(hipL, -0.15, k); hipR = lerp(hipR, 0.1, k); kneeL = lerp(kneeL, 0.35, k); kneeR = lerp(kneeR, 0.1, k);
      lean = lerp(lean, 0, k); bob = 0; footFlat = 1 - k;
    }
    let twL = 0, twR = 0, bodyRy = 0, bodyRoll = 0, up = 0, rot = 0, eLie = 0, pushAb = 0;
    if (E) {
      const m = (a, b) => lerp(a, b, ek);
      shL = m(shL, E.shL); shR = m(shR, E.shR); abL = m(abL, E.abL); abR = m(abR, E.abR); elL = m(elL, E.elL); elR = m(elR, E.elR); twL = E.twL * ek; twR = E.twR * ek;
      headP = m(headP, E.hp); headY = m(headY, E.hy); twist = m(twist, E.tw); bodyRy = E.ry * (E.ry > 1 && ek < 1 ? 1 : ek); bodyRoll = E.roll * ek; up = E.up * s * ek; rot = E.rot; eLie = E.lie * ek;
      if (E.legs) { const g = E.legs; hipL = m(hipL, g[0]); kneeL = m(kneeL, g[1]); hipR = m(hipR, g[2]); kneeR = m(kneeR, g[3]); footL = m(footL, g[4]); footR = m(footR, g[4]); footFlat = 1 - ek; }
      if (E.sit) hipH = m(hipH, 0.12 * s);
    }
    if (K) { // 腕を広げてつり合いを取る。つかむときは板へ手を伸ばす
      const a = K.air, g = K.grab, w = Math.sin(now * 2.3 + K.l * 3) * 0.05; shL = -0.25 - a * 0.2; shR = -0.1 - a * 0.25; abL = 0.62 + a * 0.55 + w; abR = -0.55 - a * 0.6 + w; elL = -0.45; elR = -0.55;
      shR = lerp(shR, -0.75, g); abR = lerp(abR, -0.12, g); elR = lerp(elR, -0.05, g); headY = K.look * 1.15; twist = K.look * 0.32; headP = -0.12 - K.c * 0.2; pushAb = K.push * 0.34; footFlat = 1;
      if (K.m) { twist = headY = 0; headP = K.m === 1 ? -0.1 - K.c * 0.5 : K.m === 2 ? 0 : -0.85; if (K.m === 3) { footFlat = 0; footL = footR = 1.05; hipL = hipR = 0.06; kneeL = kneeR = 0.05; } }
    }
    // ---- 骨 ----
    const root = M[0];
    if (base) root.copy(base); else root.identity();
    if (K && K.q && !base) _q.copy(K.q); else { _e.set(0, base ? 0 : p.yaw, base || lie > 0 ? 0 : (p._roll || 0), 'YXZ'); _q.setFromEuler(_e); }
    root.multiply(_l.compose(_v.set(base ? 0 : p.x, base ? 0 : p.y, base ? 0 : p.z), _q, _s.set(1, 1, 1)));
    if (E && (up || rot || bodyRy || bodyRoll || eLie)) {
      if (eLie) { _e.set(-eLie * Math.PI / 2, 0, 0, 'XYZ'); _q.setFromEuler(_e); root.multiply(_l.compose(_v.set(0, eLie * 0.12, eLie * 0.85 * s), _q, _s.set(1, 1, 1))); }
      const h = 0.95 * s; _e.set(rot, bodyRy, bodyRoll, 'YXZ'); _q.setFromEuler(_e);
      root.multiply(_l.compose(_v.set(0, h + up, 0), _q, _s.set(1, 1, 1))).multiply(_l.makeTranslation(0, -h, 0));
    }
    if (sw > 0) { // 胸のあたりを中心に、前へ倒す
      _e.set(swK * 1.38 + (p.swimP || 0) * swK, 0, 0, 'XYZ'); _q.setFromEuler(_e);
      root.multiply(_l.compose(_v.set(0, 1.1 * s, 0), _q, _s.set(1, 1, 1))).multiply(_l.makeTranslation(0, -1.1 * s, 0));
    }
    if (lie > 0) {
      const k = smooth(0, 1, lie), th = -k * Math.PI / 2 * p.lieDir;
      _e.set(th, 0, 0, 'XYZ'); _q.setFromEuler(_e);
      root.multiply(_l.compose(_v.set(0, k * 0.13, 0), _q, _s.set(1, 1, 1)));
    }
    const sitDrop = p.sit ? -0.42 * s : 0;
    // 骨盤（腰の関節の 0.03 上）
    const pel = M[1], pY = p.sit || p.lie > 0 ? 0 : pyaw;
    _e.set(lean, twist * 0.3 + pY, 0, 'YXZ'); _q.setFromEuler(_e);
    pel.multiplyMatrices(root, _l.compose(_v.set(p.sit || K ? 0 : E ? lerp(sway, E.sw * s, ek) : sway, hipH + 0.03 + bob + sitDrop, 0), _q, _s.set(1, 1, 1)));
    // 胸（骨盤のひねりと逆へ）
    const ch = M[2];
    _e.set(lean * 0.4 + breath, twist - pY * 1.7, 0, 'YXZ'); _q.setFromEuler(_e);
    ch.multiplyMatrices(pel, _l.compose(_v.set(0, 0.1 * s, 0), _q, _s.set(1, 1, 1)));
    // 頭
    const hd = M[3];
    _e.set(headP - lean * 0.6, headY - twist * 0.6, 0, 'YXZ'); _q.setFromEuler(_e);
    hd.multiplyMatrices(ch, _l.compose(_v.set(0, 0.5 * s, 0.01), _q, _s.set(1, 1, 1)));
    // 腕
    const arm = (side, sh, ab, el, mi, tw = 0) => {
      const S0 = M[mi], E0 = M[mi + 1];
      _e.set(sh, tw, ab, 'ZXY'); _q.setFromEuler(_e);
      S0.multiplyMatrices(ch, _l.compose(_v.set(side * (0.185 * w), 0.41 * s, -0.005), _q, _s.set(1, 1, 1)));
      _e.set(el, 0, 0, 'XYZ'); _q.setFromEuler(_e);
      E0.multiplyMatrices(S0, _l.compose(_v.set(0, -0.29 * s, 0), _q, _s.set(1, 1, 1)));
    };
    if (K && K.m === 1) { // スキー: 手は棒の握りへ（snow.js の poles と同じ位置）
      const c = K.c, t = clamp((c - 0.28) / 0.34, 0, 1), H = _hh; H[0] = 0.34 - 0.08 * t; H[1] = 0.94 - 0.26 * c; H[2] = 0.36 + 0.16 * t; reach(root, ch, H, 0, 0, w, s); [shL, abL, elL] = _rl; [shR, abR, elR] = _rr;
    } else if (Ld) { const H = _hh; H[0] = 0.2; H[1] = hL; H[2] = 0.38; H[3] = hR - hL; reach(root, ch, H, 0, 0, w, s); H[3] = 0; [shL, abL, elL] = _rl; [shR, abR, elR] = _rr;
    } else if (K && K.h && K.m > 1) { reach(root, ch, K.h, K.hx, K.hr || 0, w, s); [shL, abL, elL] = _rl; [shR, abR, elR] = _rr; }
    arm(1, shL, abL, elL, 4, twL);
    arm(-1, shR, abR, elR, 6, twR);
    // 脚
    const leg = (side, hp, kn, ft, mi, ai) => {
      const H0 = M[mi], K0 = M[mi + 1], A0 = M[ai];
      const la = legAb ? legAb + (side < 0 ? pushAb : 0) : p.lie > 0 || eLie > 0.5 ? 0.12 : 0.02;
      _e.set(hp, 0, side * la, 'ZXY'); _q.setFromEuler(_e);
      H0.multiplyMatrices(pel, _l.compose(_v.set(side * 0.092 * w, -0.03, 0), _q, _s.set(1, 1, 1)));
      _e.set(kn, 0, 0, 'XYZ'); _q.setFromEuler(_e);
      K0.multiplyMatrices(H0, _l.compose(_v.set(0, -0.44 * s, 0), _q, _s.set(1, 1, 1)));
      // 足首: 地面にいるときは足の角度を世界の向きで決める（すねの傾きを打ち消す）
      const an = footFlat > 0 ? lerp(ft, ft - (hp + lean) - kn, footFlat) : ft;
      _e.set(an, 0, legAb ? -side * la : 0, 'XYZ'); _q.setFromEuler(_e);
      A0.multiplyMatrices(K0, _l.compose(_v.set(0, -0.42 * s, 0), _q, _s.set(1, 1, 1)));
    };
    leg(1, hipL, kneeL, footL, 8, 12);
    leg(-1, hipR, kneeR, footR, 10, 13);
    // ラグドール（死んだとき）: 今の姿勢から物理で崩れ落ちる
    if (p.rag && !base) { if (!p.rag.ready) initRag(p.rag, M, s); else stepRag(p.rag, dtA); ragBones(p.rag, M, s); }
    // ---- 部品 ----
    const shirt = L.shirt, pants = L.pants, skin = L.skin;
    this.put(this.pelvis, pel, 0, 0.0, 0, 0.33 * w, 0.12 * s, 0.21 * w, pants);
    this.put(this.torso, ch, 0, 0.22 * s, 0, (L.fem ? 0.33 : 0.37) * w, 0.2 * s, (L.fem ? 0.2 : 0.22) * w, shirt);
    this.put(this.neck, ch, 0, 0.44 * s, 0.005, 0.048, 0.09 * s, 0.05, skin);
    if (!(p.look.cos && COSTUMES[p.look.cos] && COSTUMES[p.look.cos].nohead)) this.put(this.head, hd, 0, 0.1 * s, 0, 0.093, 0.118 * s, 0.105, skin);
    // 髪・帽子・メガネ・上着・リュック（形は wear.js）
    const hat = L.hat | 0, hair = L.hair | 0, hy = 0.1 * s, tail = () => { if (LONG_HAIR.has(hair)) this.put(this.hairLong, hd, 0, 0.0, -0.07, 0.19, 0.12 * s, 0.07, L.hairC); };
    if (hat === 1) { this.put(this.wear('knit'), hd, 0, hy, 0, 1, s, 1, L.hatC ?? 0x2a2a30); tail(); }
    else if (hat === 2) {
      if (hair !== 2) this.put(this.wear('under'), hd, 0, hy, 0, 1, s, 1, L.hairC);
      tail(); this.put(this.wear('hat'), hd, 0, hy, 0, 1, s, 1, L.hatC ?? 0x2a2a30);
    } else if (hat === 3) this.put(this.wear('helmet'), hd, 0, hy, 0, 1, s, 1, L.hatC ?? 0xd8262a);
    else if (hair === 3) { this.put(this.capT, hd, 0, 0.13 * s, -0.004, 0.105, 0.085, 0.112, L.capC); this.put(this.capB, hd, 0, 0.135 * s, 0.07, 0.105, 0.012, 0.09, L.capC); }
    else if (hair < 2) { this.put(this.hair, hd, 0, 0.106 * s, -0.012, 0.102, 0.13 * s, 0.116, L.hairC); if (hair === 1) this.put(this.hairLong, hd, 0, 0.0, -0.07, 0.19, 0.12 * s, 0.07, L.hairC); }
    else if (hair !== 2 && HAIR_NAMES[hair]) this.put(this.wear('h' + hair), hd, 0, hy, 0, 1, s, 1, L.hairC);
    const gl = L.glass | 0;
    if (gl && GLASS_NAMES[gl]) { this.put(this.wear('f' + gl), hd, 0, hy, 0, 1, s, 1, gl > 2 ? 0xc9a24a : 0x17171a); if (!this._lo || gl === 2 || gl === 4) this.put(this.wear('l' + gl), hd, 0, hy, 0, 1, s, 1, gl === 2 ? 0x14161a : gl === 4 ? 0x5a4632 : 0xcfe2ee); }
    if (L.jk) {
      this.put(this.wear('jacket'), ch, 0, 0, 0, (L.fem ? 0.9 : 1) * w, s, (L.fem ? 0.93 : 1) * w, L.jkC ?? 0x2a2a30);
    }
    if (L.pack) this.put(this.wear('pack'), ch, 0, 0, 0, w, s, w, L.packC ?? 0x2a4a8a);
    const jc = L.jk ? L.jkC ?? 0x2a2a30 : 0, armCol = L.sleeve ? shirt : skin;
    const af = L.fem ? 0.88 : 1;
    for (const [mi] of [[4], [6]]) {
      if (L.jk) { // 上着の長いそで（肩・ひじ・手首まで）
        this.put(this.jkArm, M[mi], 0, 0, 0, af * 1.24, s * 1.01, af * 1.24, jc); this.put(this.fore, M[mi + 1], 0, 0.004, 0, af * 1.21, s, af * 1.21, jc);
        this.put(this.hand, M[mi + 1], 0, -0.29 * s, 0.005, 0.042, 0.07, 0.03, skin); continue;
      }
      this.put(L.sleeve ? this.upper : this.upperS, M[mi], 0, 0, 0, af, s, af, armCol);
      if (!L.sleeve) this.put(this.sleeve, M[mi], 0, 0, 0, af, s, af, shirt); // 半そで
      this.put(this.fore, M[mi + 1], 0, 0, 0, af, s, af, armCol);
      this.put(this.hand, M[mi + 1], 0, -0.29 * s, 0.005, 0.042, 0.07, 0.03, skin);
    }
    for (const mi of [8, 10]) {
      this.put(this.thigh, M[mi], 0, 0, 0, w, s, w, pants);
      this.put(this.shin, M[mi + 1], 0, 0, 0, 1, s, 1, pants);
      this.put(this.shoe, M[mi === 8 ? 12 : 13], 0, -0.03 * s, 0.04, 0.105, 0.075, 0.18, L.shoes);
    }
    if (p.look.cos && COSTUMES[p.look.cos]) this.costume(COSTUMES[p.look.cos], p, s, w);
    // 手の銃
    if (p.gun === 4) {
      // ロケットランチャー: 肩にのせる太い筒（オリーブ色）と、先の弾頭
      this.put(this.gun, M[7], 0, -0.29 * s - 0.05, 0.1, 0.13, 1.05, 0.13, 0x46502f);
      this.put(this.gun, M[7], 0, -0.29 * s - 0.62, 0.1, 0.09, 0.14, 0.09, 0x6a6e5a);
      this.put(this.gun, M[7], 0, -0.31 * s, -0.04, 0.035, 0.05, 0.11, 0x1c1c1e);
    } else if (p.gun) {
      const long = p.gun >= 2, sn = p.gun === 3;
      // 銃身は腕の向き（手の -Y）にそって前へ。握りは手から -Z（構えたとき下）
      this.put(this.gun, M[7], 0, -0.29 * s - (sn ? 0.2 : long ? 0.12 : 0.07), 0.03, 0.04, sn ? 1.0 : long ? 0.75 : 0.19, 0.075, sn ? 0x2a2d24 : 0x1c1c1e);
      this.put(this.gun, M[7], 0, -0.31 * s, -0.04, 0.035, 0.05, 0.11, 0x1c1c1e);
      if (sn) this.put(this.gun, M[7], 0, -0.29 * s - 0.1, 0.11, 0.045, 0.3, 0.045, 0x111113); // スコープ
    }
    // 小物
    if (p.phone > 0.5 && !p.aim && !p.sit) this.put(this.item, M[7], 0, -0.31 * s, 0.035, 0.075, 0.15, 0.022, 0x111116);
    if (p.bag && !p.umb) this.put(this.item, M[5], 0, -0.46 * s, 0, 0.11, 0.26, 0.3, p.bag);
    if (p.umb > 0.5) {
      this.put(this.item, ch, 0.13 * w, 0.62 * s + 0.1, 0.16, 0.02, 1.05, 0.02, 0x222226);
      this.put(this.umb, ch, 0.12 * w, 0.62 * s + 0.32, 0.12, 0.6, 1, 0.6, p.umbC || 0x222a44);
    }
    this._rec = null;
    this.handR.copy(M[7]);
    // パラシュートのひもの根元（両手のまん中。人の位置からのずれ）。rides.js の Canopy が使う
    if (p.chute && !base) {
      _v.set(0, -0.29 * s, 0).applyMatrix4(M[5]); const ax = _v.x, ay = _v.y, az = _v.z;
      _v.set(0, -0.29 * s, 0).applyMatrix4(M[7]);
      (p.chuteOff || (p.chuteOff = new THREE.Vector3())).set((ax + _v.x) / 2 - p.x, (ay + _v.y) / 2 - p.y, (az + _v.z) / 2 - p.z);
    }
    (p.handM || (p.handM = new THREE.Matrix4())).copy(M[7]);
    return M[3];
  }
}

// 銃口の位置（右手の先）
export function muzzleOf(person, long, out) {
  if (!person.handM) return out.set(person.x, person.y + 1.35, person.z);
  return out.set(0, long === 3 ? -1.0 : long === 4 ? -0.75 : long ? -0.78 : -0.46, long === 4 ? 0.1 : 0.03).applyMatrix4(person.handM);
}
