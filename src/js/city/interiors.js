// 建物の中: ガンショップ・服屋・ダイナー・病院・セーフハウスに歩いて入れる。
// 部屋は店の真上の空（y = IN_Y）に作る。街の読みこみ・オンラインの位置はそのまま使えて、ほかの人も同じ部屋に入れる。
// 部屋の箱は 1 つの InstancedMesh（1 回で描く）、当たりは chunks の foreign。入っていない部屋は作らない。
import * as THREE from 'three';
import { G } from './world.js';
import { makeStatic } from './chunks.js';
import { makePerson, stepAnim, randomLook } from './human.js';
import { heightAt } from './world.js';
import { shopAt, homePlace } from './places.js';

export const IN_Y = 1500;
export const WALK_IN = new Set(['gun', 'cloth', 'food', 'hospital', 'home']);
const H = 3.6, T = 0.25; // 天井の高さ・壁の厚さ
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const roomKey = (s) => (s.kind === 'home' ? 'home' : `${s.cx},${s.cz}`);

// 部屋ごとの中身。b(x, y, z, w, h, d, 色, 当たる, 光る) はローカル（x: 左右、z: 入口 0 → 奥、y: 床 0 → 上）
const ROOMS = {
  gun: { w: 14, d: 11, floor: 0x3b3630, wall: 0x5d5850, build(b, R) {
    b(0, 0, 8.2, 10, 1.05, 0.8, 0x2a2420, 1); b(0, 1.05, 8.2, 10.2, 0.06, 0.9, 0x7a6a58, 0);           // カウンター
    for (let i = -2; i <= 2; i++) { b(i * 2.4, 1.6, 10.7, 2, 1.6, 0.12, 0x3a3e44, 0); for (let j = 0; j < 3; j++) b(i * 2.4, 1.85 + j * 0.45, 10.62, 1.5, 0.08, 0.08, 0x141416, 0); } // 銃の棚
    for (const s of [1, -1]) { b(s * 6.4, 0, 4, 0.9, 1.9, 5, 0x34302a, 1); for (let j = 0; j < 4; j++) b(s * 6.4, 0.5 + j * 0.42, 4, 0.92, 0.05, 4.6, 0x6a5a48, 0); } // 弾の棚
    b(0, 0.01, 4, 4, 0.02, 3, 0x6a1e1e, 0); // マット
    R.clerk = [0, 9.3]; R.spot('counter', 0, 7.2, 1.8, '買い物（ガンショップ）');
  } },
  cloth: { w: 16, d: 12, floor: 0xd8cfc2, wall: 0xf0e8e0, build(b, R) {
    const cols = [0xd8705a, 0x2a3d66, 0xe2c84a, 0x3d6b4a, 0xff7ad0, 0x1e1e22, 0x9fb7d6, 0xc9a66b];
    for (const s of [1, -1]) for (let r = 0; r < 3; r++) {
      const z = 2.5 + r * 2.6, x = s * 5.2;
      b(x, 1.5, z, 0.05, 0.05, 2.2, 0x888888, 0); b(x, 0, z - 1.05, 0.05, 1.5, 0.05, 0x888888, 0); b(x, 0, z + 1.05, 0.05, 1.5, 0.05, 0x888888, 0);
      for (let i = 0; i < 6; i++) b(x, 0.75, z - 0.85 + i * 0.34, 0.5, 0.72, 0.06, cols[(i + r * 3 + (s > 0 ? 1 : 4)) % cols.length], 0);
      b(x, 0, z, 0.7, 1.5, 2.3, 0, 1, 1); // 当たり（見えない）
    }
    b(-7.85, 0.3, 9.5, 0.05, 2.2, 1.2, 0xdfe8f0, 0, 0, 1); // 鏡
    b(0, 0, 10, 4, 1, 0.8, 0x6a4a32, 1); b(0, 1, 10, 4.1, 0.05, 0.9, 0xeeeeee, 0); // レジ
    b(0, 0.01, 5, 3, 0.02, 3, 0xc8304a, 0); // 敷物
    R.clerk = [0, 10.9]; R.spot('counter', 0, 9, 1.8, '着がえる（服屋）');
  } },
  food: { w: 16, d: 12, floor: 0xe8e2d4, wall: 0xb8343a, build(b, R) {
    b(0, 0, 9.4, 12, 1.05, 0.8, 0xe8e8e8, 1); b(0, 1.05, 9.4, 12.2, 0.06, 0.95, 0xc0c4c8, 0); // カウンター
    for (let i = -2; i <= 2; i++) { b(i * 2.3, 0, 8.4, 0.45, 0.75, 0.45, 0xc8304a, 0); }      // いす
    b(0, 1.3, 11.6, 10, 0.9, 0.5, 0x9aa0a6, 0); b(0, 2.6, 11.7, 8, 0.6, 0.2, 0x5a4a2a, 0, 0, 1); // 厨房・メニュー
    for (const [x, z] of [[-5, 3], [5, 3], [-5, 6], [5, 6]]) {
      b(x, 0, z, 1.6, 0.76, 1.2, 0xf2f2ee, 1);
      for (const s of [1, -1]) b(x, 0, z + s * 1.1, 1.6, 0.5, 0.5, 0xc8304a, 0), b(x, 0.5, z + s * 1.3, 1.6, 0.6, 0.12, 0xc8304a, 0);
    }
    R.clerk = [0, 10.6]; R.spot('counter', 0, 8.3, 1.8, '注文する（ダイナー）');
  } },
  hospital: { w: 16, d: 12, floor: 0xdfe6ea, wall: 0xf4f6f8, build(b, R) {
    b(0, 0, 8.5, 5, 1.05, 0.9, 0x9ab4c4, 1); b(0, 1.05, 8.5, 5.1, 0.05, 1, 0xffffff, 0); // 受付
    for (const s of [1, -1]) for (let i = 0; i < 3; i++) {
      const z = 2 + i * 3, x = s * 6.2;
      b(x, 0, z, 2, 0.6, 1.1, 0xe8eef2, 1); b(x + s * 0.75, 0.6, z, 0.45, 0.12, 0.9, 0xffffff, 0); // ベッド・まくら
      b(x - s * 1.25, 0, z, 0.05, 2.3, 1.4, 0x8ac8d8, 0); // カーテン
    }
    b(0, 2.6, 11.85, 1.2, 0.4, 0.1, 0xff4a5a, 0, 0, 1); b(0, 2.6, 11.84, 0.4, 1.2, 0.1, 0xff4a5a, 0, 0, 1); // 赤い十字
    R.clerk = [0, 9.6]; R.spot('counter', 0, 7.3, 1.8, '治療を受ける（病院）');
  } },
  home: { w: 14, d: 12, floor: 0x7a5a3e, wall: 0xe8dcc8, build(b, R) {
    b(-4.5, 0, 9.5, 3, 0.55, 3.6, 0xf0f0f0, 1); b(-4.5, 0.55, 10.7, 2.8, 0.15, 0.8, 0xffffff, 0); b(-4.5, 0.55, 8.6, 3, 0.1, 1.9, 0x3a6aa8, 0); b(-4.5, 0, 11.4, 3.2, 1.2, 0.2, 0x5a3a24, 0); // ベッド
    b(4.2, 0, 4, 3.6, 0.5, 1.2, 0x3a4a5e, 1); b(4.2, 0.5, 4.5, 3.6, 0.6, 0.3, 0x3a4a5e, 0); // ソファ
    b(4.2, 0, 1.6, 1.8, 0.45, 0.8, 0x6a4a32, 1);                                                    // テーブル
    b(4.2, 0.9, 11.6, 3.2, 1.8, 0.1, 0x101012, 0); R.tv = b(4.2, 0.95, 11.53, 3, 1.62, 0.04, 0x1a2a3a, 0, 0, 1); // テレビ
    b(4.2, 0, 11.4, 3.4, 0.6, 0.6, 0x3a2a1e, 1);
    b(6.4, 0, 8, 1, 2.2, 2, 0x6a4a32, 1);   // クローゼット
    b(-6.3, 0, 3, 1, 2, 1, 0xd8dee4, 1);    // 冷蔵庫
    b(0, 0.01, 5.5, 5, 0.02, 4, 0x8a3a3a, 0); // 敷物
    b(-6.3, 0, 6.5, 0.6, 0.6, 0.6, 0x6a4a32, 0); b(-6.3, 0.6, 6.5, 0.7, 1, 0.7, 0x3d8a4a, 0); // 観葉植物
    R.spot('bed', -4.5, 7.2, 1.6, '寝る（朝まで休んで全回復）');
    R.spot('tv', 4.2, 6, 1.6, 'テレビをつける・消す');
    R.spot('closet', 5.3, 8, 1.4, 'クローゼットで着がえる（ただ）');
    R.spot('fridge', -5.2, 3, 1.3, '冷蔵庫（体力 +25）');
  } },
};

export class Interiors {
  constructor(GM) {
    this.GM = GM;
    this.rooms = new Map(); // キー → 部屋
    this.cur = null;        // 自分がいる部屋
    this.near = null;       // 近くの「E で〜」
    this.kickT = 0; this.fridgeT = 0;
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
    this.lit = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  }

  // ---------------------------------------------------------------- 部屋を作る・消す
  room(s) {
    const key = roomKey(s);
    let R = this.rooms.get(key);
    if (R) return R;
    const D = ROOMS[s.kind]; if (!D) return null;
    const GM = this.GM, ch = GM.chunks;
    // 入口（店の前）から建物の奥へ
    let fwdx = -(s.fx || 0), fwdz = -(s.fz || 0);
    const fl = Math.hypot(fwdx, fwdz); if (fl < 1e-6) { fwdx = 0; fwdz = 1; } else { fwdx /= fl; fwdz /= fl; }
    const yaw = Math.atan2(fwdx, fwdz), rx = fwdz, rz = -fwdx;
    const ox = s.x + fwdx * 1.2, oz = s.z + fwdz * 1.2;
    R = { key, s, yaw, ox, oz, fwdx, fwdz, rx, rz, w: D.w, d: D.d, statics: [], keys: new Set(), spots: [], clerk: null, tv: null, tvOn: false, unused: 0 };
    const solid = [], plain = [], glow = [];
    const b = (x, y, z, w, h, d, col, hit, invis, glowing) => {
      const e = { x, y, z, w, h, d, col };
      if (hit) solid.push(e);
      if (!invis) (glowing ? glow : plain).push(e);
      return e;
    };
    // 床・天井・壁（入口の壁は扉のところをあける。扉は当たる＝外へは E で出る）
    const W = D.w, Dd = D.d, dw = 2.2, dh = 2.7;
    b(0, -0.3, Dd / 2, W + 2 * T, 0.3, Dd + 2 * T, D.floor, 1);
    b(0, H, Dd / 2, W + 2 * T, 0.3, Dd + 2 * T, 0xf4f2ee, 1);
    for (const sx of [1, -1]) b(sx * (W / 2 + T / 2), 0, Dd / 2, T, H, Dd + 2 * T, D.wall, 1);
    b(0, 0, Dd + T / 2, W, H, T, D.wall, 1);
    const side = (W - dw) / 2;
    for (const sx of [1, -1]) b(sx * (dw / 2 + side / 2), 0, -T / 2, side, H, T, D.wall, 1);
    b(0, dh, -T / 2, dw, H - dh, T, D.wall, 1);
    b(0, 0, -T / 2 - 0.02, dw, dh, 0.08, 0x4a3424, 1); // 扉
    b(0, dh + 0.2, 0.05, 0.9, 0.28, 0.04, 0x2adf6a, 0, 0, 1); // 出口の緑の灯り
    // 天井の照明
    for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) b(sx * W / 4, H - 0.06, Dd * (i + 0.5) / 3, 1.6, 0.05, 0.6, 0xfff6e4, 0, 0, 1);
    R.spot = (act, x, z, r, label) => R.spots.push({ act, x, z, r, label });
    R.spot('exit', 0, 1.1, 1.3, '外に出る');
    D.build(b, R);
    if (R.clerk) b(R.clerk[0], 0, R.clerk[1], 0.6, 1.85, 0.5, 0, 1, 1); // 店員の当たり（カメラが体に入って透けるのも防ぐ）
    // 見た目
    const mk = (list, mat) => {
      if (!list.length) return null;
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, list.length);
      list.forEach((e, i) => {
        this.local(R, e.x, IN_Y + e.y + e.h / 2, e.z, _p);
        _q.setFromAxisAngle(_s.set(0, 1, 0), yaw);
        _m.compose(_p, _q, _s.set(e.w, e.h, e.d)); im.setMatrixAt(i, _m);
        im.setColorAt(i, _c.setHex(e.col));
        e.i = i; e.im = im;
      });
      im.castShadow = mat === this.mat; im.receiveShadow = mat === this.mat;
      im.computeBoundingSphere();
      GM.scene.add(im);
      return im;
    };
    R.ims = [mk(plain, this.mat), mk(glow, this.lit)].filter(Boolean);
    // 当たり
    for (const e of solid) {
      this.local(R, e.x, IN_Y + e.y + e.h / 2, e.z, _p);
      const st = makeStatic(_p.x, _p.y, _p.z, e.w / 2, e.h / 2, e.d / 2, yaw, { building: true, friction: 0.5, room: true });
      st.owner = R;
      const k = ch.key(Math.floor(_p.x / G), Math.floor(_p.z / G));
      let l = ch.foreign.get(k); if (!l) ch.foreign.set(k, l = []);
      l.push(st); R.keys.add(k); R.statics.push(st);
    }
    // 店員
    if (R.clerk) {
      const L = randomLook(Math.random), p = makePerson(L); p.look = L;
      this.local(R, R.clerk[0], IN_Y, R.clerk[1], _p);
      p.x = _p.x; p.y = _p.y; p.z = _p.z; p.yaw = yaw + Math.PI; p.speed = 0;
      R.clerkP = p;
    }
    this.rooms.set(key, R);
    return R;
  }
  drop(R) {
    const GM = this.GM, ch = GM.chunks;
    for (const im of R.ims) { GM.scene.remove(im); im.geometry.dispose(); im.dispose(); }
    for (const k of R.keys) { const l = ch.foreign.get(k); if (!l) continue; const r = l.filter((st) => st.owner !== R); if (r.length) ch.foreign.set(k, r); else ch.foreign.delete(k); }
    this.rooms.delete(R.key);
  }
  // ローカル（部屋）→ ワールド
  local(R, x, y, z, out) { return out.set(R.ox + R.rx * x + R.fwdx * z, y, R.oz + R.rz * x + R.fwdz * z); }
  toLocal(R, x, z) { const dx = x - R.ox, dz = z - R.oz; return [dx * R.rx + dz * R.rz, dx * R.fwdx + dz * R.fwdz]; }

  // ---------------------------------------------------------------- 入る・出る
  enter(s) {
    const GM = this.GM, P = GM.P;
    if (P.car || P.mech || P.pass || P.dead) return false;
    if (GM.police.level > 0) { GM.toast('追われているときは入れない', 2); return false; }
    const R = this.room(s); if (!R) return false;
    this.cur = R; this.kickT = 0;
    this.local(R, 0, IN_Y + 0.02, 2.2, P.pos);
    P.vel.set(0, 0, 0); P.onGround = true; P.yaw = R.yaw; P.chute = false;
    GM.camYawSet(R.yaw); GM.camSnap && GM.camSnap();
    GM.inside = true;
    GM.toast(`${s.name}に入った`, 1.5);
    return true;
  }
  exit(msg) {
    const GM = this.GM, P = GM.P, R = this.cur; if (!R) return;
    this.cur = null; GM.inside = false;
    const s = R.s, h = heightAt(s.x, s.z);
    P.pos.set(s.x + (s.fx || 0) * 1.6, h + 0.05, s.z + (s.fz || 0) * 1.6);
    P.vel.set(0, 0, 0); P.onGround = true; P.yaw = Math.atan2(s.fx || 0, s.fz || 0);
    GM.camYawSet(P.yaw); GM.camSnap && GM.camSnap();
    if (msg) GM.toast(msg, 2.5);
  }
  act() {
    const GM = this.GM, R = this.cur, sp = this.near; if (!R || !sp) return;
    if (sp.act === 'exit') { this.exit(); return; }
    if (sp.act === 'counter' && R.s.kind === 'cloth') { const P = GM.P, ps = P.person; this.local(R, 0, P.pos.y, 7.5, P.pos); P.vel.set(0, 0, 0); ps.x = P.pos.x; ps.z = P.pos.z; ps.speed = 0; P.yaw = ps.yaw = R.yaw + Math.PI; } // 着せかえは部屋の側から見る（店員をさえぎらない）
    if (sp.act === 'counter') { GM.ui.openShop(R.s); return; }
    if (sp.act === 'bed') { if (GM.police.level > 0) { GM.toast('追われているときは眠れない', 2); return; } GM.sleep(); return; }
    if (sp.act === 'closet') { GM.ui.clothShop(true); return; }
    if (sp.act === 'fridge') { if (this.fridgeT > 0) { GM.toast('冷蔵庫はからっぽ。少し待とう', 1.5); return; } this.fridgeT = 30; GM.heal(25); GM.toast('冷蔵庫の物を食べた（体力 +25）', 1.5); return; }
    if (sp.act === 'tv') { R.tvOn = !R.tvOn; if (!R.tvOn && R.tv) { R.tv.im.setColorAt(R.tv.i, _c.setHex(0x1a2a3a)); R.tv.im.instanceColor.needsUpdate = true; } }
  }
  // 「E: 〜」の文
  btnLabel() { return this.near && this.near.act === 'exit' ? '出る' : '使う'; } // スマホのボタンの文字
  prompt(touch) { return this.near ? `${touch ? `「${this.btnLabel()}」` : 'E'}: ${this.near.label}` : null; }

  // ---------------------------------------------------------------- 毎フレーム
  // remotes: オンラインのほかの人（中にいる人の部屋も作る）
  update(dt, remotes) {
    const GM = this.GM, P = GM.P, R = this.cur;
    this.fridgeT = Math.max(0, this.fridgeT - dt);
    this.near = null;
    if (R) {
      if (P.car || P.mech || P.pass || P.pos.y < IN_Y - 6) { this.cur = null; GM.inside = false; }
      else if (!P.dead) {
        let [lx, lz] = this.toLocal(R, P.pos.x, P.pos.z);
        // 念のため: 壁や天井を抜けてしまったら部屋の中へ戻す
        if (Math.abs(lx) > R.w / 2 || lz < 0 || lz > R.d || P.pos.y > IN_Y + H - 0.5) {
          lx = Math.max(0.4 - R.w / 2, Math.min(R.w / 2 - 0.4, lx)); lz = Math.max(0.4, Math.min(R.d - 0.4, lz));
          this.local(R, lx, Math.min(P.pos.y, IN_Y + H - 1.9), lz, P.pos); if (P.vel.y > 0) P.vel.y = 0;
        }
        let best = 1e9;
        for (const sp of R.spots) { const d = Math.hypot(lx - sp.x, lz - sp.z); if (d < sp.r && d < best) { best = d; this.near = sp; } }
        // 追われたまま中にいると、警察が踏みこんでくる
        if (GM.police.level > 0) { this.kickT += dt; if (this.kickT > 8) this.exit('警察が踏みこんできた！'); } else this.kickT = 0;
      }
      if (R.tvOn && R.tv) { R.tv.im.setColorAt(R.tv.i, _c.setHSL((GM.time * 0.35) % 1, 0.6, 0.35 + Math.sin(GM.time * 7) * 0.08)); R.tv.im.instanceColor.needsUpdate = true; }
    }
    // ほかの人が中にいる部屋（オンライン）。だれもいない部屋は 5 秒で片づける
    const used = new Set(); if (this.cur) used.add(this.cur.key);
    if (remotes) for (const r of remotes) {
      const s = r.st; if (!s || !Array.isArray(s.in) || s.in.length !== 3) continue;
      const sp = this.shopFrom(s.in); if (!sp) continue;
      const Rr = this.room(sp); if (Rr) used.add(Rr.key);
    }
    for (const Rm of [...this.rooms.values()]) { if (used.has(Rm.key)) Rm.unused = 0; else if ((Rm.unused += dt) > 5) this.drop(Rm); }
  }
  // オンラインで送る「どの部屋にいるか」
  netTag() { const R = this.cur; return R ? [R.s.kind === 'home' ? 1 : 0, R.s.cx | 0, R.s.cz | 0] : null; }
  shopFrom(a) {
    if (!a.every((v) => Number.isInteger(v))) return null;
    const GM = this.GM;
    const s = a[0] === 1 ? homePlace() : shopAt(a[1], a[2]);
    return s && WALK_IN.has(s.kind) ? s : null;
  }
  // 店員を描く
  draw(crowd, dt) {
    for (const R of this.rooms.values()) if (R.clerkP) { const p = R.clerkP; p.speed = 0; stepAnim(p, dt); crowd.add(p); }
  }
}
