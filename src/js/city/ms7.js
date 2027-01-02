// 追加の MS 8 機（チートコードだけで出る隠し機体）: ν・シナンジュ・Ξ・ゴッド・グフカスタム・フルアーマー・ユニコーン・アッガイ・Ζ（可変機）
// 形は msmodel.js。操作は F91（f91.js）と同じマウス視点で、機体ごとの違いは下の MS 表と special() にある
import * as THREE from 'three';
import { groundInfo } from './world.js';
import { clamp } from './noise.js';
import { Mech, mechSwim, swimY, swimBubbles } from './mech.js';
import { aimAssist, leadAim, lockAlive } from './aimassist.js';
import { MS_INFO, loadMsAsset, buildMs, morphMs, morphXi, clawMs, shieldDock, fistPose, setShield } from './msmodel.js';
import { vulcan } from './vulcan.js';
import { COMBO_DMG, COMBO_IN, comboNext, comboStart, slashFlow, slashSa, springTo, sprung, swayPose } from './slash.js';
import { hasField, fieldFx } from './ifield.js';
import { heightAt } from './world.js';
import { FIN_HP } from './fins.js';
import { beamCut, blastCut, bulletMis, finMis } from './misl.js';
import { aimFin, buildFin, poseFin, restFin } from './finmodel.js';
import { flameBits } from './flames.js';
import { launchFins, moveFin } from './finmove.js';
import { clipPose, packClip, unpackClip } from './msclip.js';

const V = THREE.Vector3;
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _a = new V(), _b = new V(), _c = new V(), _d = new V(), _h = new V(), _u = new V(), _q = new THREE.Quaternion(), _m4 = new THREE.Matrix4(), _x = new V(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();
export const MS_KEYS = ['nu', 'sinanju', 'xi', 'god', 'gouf', 'fau', 'acguy', 'zeta', 'bigzam', 'psycho']; // 並びはオンラインの番号（10〜19）。変えない

// 武器: t 種類、arm 構える腕、phi 銃の元の向き（水平から上へ rad）、b/p 銃口（骨と骨の中の位置）
const RIFLE = (p, phi, o) => ({ t: 'beam', arm: 'R', phi, b: ['gun'], p: [p], sp: 280, r: 7, dmg: 1300, cd: 0.36, ...o });
export const MS = {
  nu: {
    hp: 8000, guard: 10000, walk: 13, boost: 76, air: 30, up: 40, fly: true, cap: 34000, jets: [['body', 1.3, 2, 3], ['body', -1.3, 2, 3]],
    main: RIFLE([2.2, -7.3, -4.6], -1.16), sub: { t: 'baz', arm: '', b: ['bazooka'], p: [[0, -5.6, 0]], sp: 170, r: 11, dmg: 3000, cd: 1.5, pow: 1.6 },
    saber: 2600, r: 'ファンネル', on: Infinity, cd: 18,
    pc: 'WASD 移動・Shift ブースト・Space 上昇・Q 下降・左クリック ライフル・右クリックで構えて左クリック バズーカ・E サーベル・R フィン・ファンネル（敵に照準を合わせて R でロックオンすると、その敵を撃ち続ける・何もない方へ R で解除してバリア・R 長押しで戻す）・Z 頭部バルカン・V 視点・F 降りる',
    sp: 'スティックで移動（倒しきるとブースト）・上昇・下降・攻撃 ライフル・構えて攻撃 バズーカ・サーベル・ファンネル（敵に照準を合わせて押すとロックオンして撃ち続ける・何もない方へ押すと解除してバリア・長押しで戻す）・バルカン',
  },
  sinanju: {
    hp: 7600, guard: 9000, walk: 14, boost: 98, air: 34, up: 46, fly: true, cap: 34000, agile: 1.3, jets: [['wingL', 0, 0.5, 3], ['wingR', 0, 0.5, 3], ['body', 0, 1.5, 3.5]],
    main: RIFLE([2.2, -14.2, -15.9], -0.82, { sp: 320, dmg: 1300, cd: 0.34 }), sub: RIFLE([2.2, -14.2, -15.9], -0.82, { sp: 440, r: 10, dmg: 3000, cd: 1.3, pow: 1.6, big: 1 }),
    saber: 2800, r: '高機動', on: 14, cd: 18,
    pc: 'WASD 移動・Shift ブースト・Space 上昇・Q 下降・左クリック ライフル・右クリックで構えて左クリック 高出力ビーム・E サーベル・R 高機動（しばらく速くなる）・V 視点・F 降りる',
    sp: 'スティックで移動（倒しきるとブースト）・上昇・下降・攻撃 ライフル・構えて攻撃 高出力ビーム・サーベル・高機動',
  },
  xi: {
    hp: 11000, guard: 12000, walk: 13, boost: 72, dash: 150, air: 32, up: 44, fly: true, cap: 52000, agile: 0.8, jets: [['wingL', 0, -0.5, 2], ['wingR', 0, -0.5, 2], ['body', 2, 1, 3], ['body', -2, 1, 3]],
    main: RIFLE([0.1, -8.3, -13.2], -0.53, { r: 8, dmg: 1700, cd: 0.46 }), sub: { t: 'beam', arm: '', b: ['armR1', 'armL1'], p: [[0, 3.5, -3.5], [0, 3.5, -3.5]], sp: 420, r: 10, dmg: 2000, cd: 1.4, pow: 1.5, big: 1 },
    saber: 2600, r: 'ファンネルミサイル', rb: 'ミサイル', on: 0, cd: 10, fl: 1.1, // fl 飛行形態への変形にかかる秒（X）
    wr: { jets: [['wingL', 0, -4.5, 4.5], ['wingR', 0, -4.5, 4.5], ['body', 0, 2.5, 4.5], ['body', 0, 0.8, 4]], free: true, slow: 60, sp: 130, fwd: 180, boost: 245, ram: 290, dmg: 4600 }, // free 飛行機のようにではなく、スティックで前後左右へ動く
    pc: 'WASD 移動・Shift ブースト（前へはとても速い）・Space 上昇・Q 下降・左クリック ライフル・右クリックで構えて左クリック 2 門の大型ビーム・E サーベル・R ファンネル・ミサイル（18 発が敵を追いかける）・X 変形（飛行形態: WASD で前後左右・Shift 最高速・Space 上昇・Q 下降・E 体当たり・もう一度 X で戻る）・Z 頭部バルカン・V 視点・F 降りる',
    sp: 'スティックで移動（倒しきるとブースト。前へはとても速い）・上昇・下降・攻撃 ライフル・構えて攻撃 大型ビーム・サーベル・ミサイル（18 発が敵を追いかける）・変形（飛行形態: スティックで前後左右・倒しきると最高速・上昇・下降・体当たり・もう一度 変形 で戻る）・バルカン',
  },
  god: {
    hp: 9000, walk: 17, boost: 78, air: 42, jump: 46, jumps: 2, cap: 40000, agile: 1.4, jets: [['body', 0.8, 1.5, 2.2], ['body', -0.8, 1.5, 2.2]],
    main: { t: 'punch', dmg: 1700 }, sub: { t: 'gat', arm: '', b: ['body'], p: [[1.1, 1.4, -2.2], [-1.1, 1.4, -2.2]], dmg: 55, cd: 0.075, range: 700, spread: 0.014 },
    saber: 3000, r: '必殺技', on: 0, cd: 10,
    pc: 'WASD 移動・Shift 高速走行・Space ジャンプ（空中でもう 1 回）・左クリック 連続格闘・右クリックで構えて左クリック マシンキャノン・E 剣・R 必殺技（右手に力をためて突っこむ。ビルも壊す）・Z 頭部バルカン・V 視点・F 降りる',
    sp: 'スティックで移動（倒しきると高速走行）・ジャンプ（空中でもう 1 回）・攻撃 連続格闘・構えて攻撃 マシンキャノン・剣・必殺技（ビルも壊す）・バルカン',
  },
  gouf: {
    hp: 7000, guard: 8000, walk: 12, boost: 46, air: 24, jump: 32, jumps: 1, cap: 30000, jets: [['body', 0.6, 1.4, 1.9], ['body', -0.6, 1.4, 1.9]], sword: true,
    main: { t: 'gat', arm: 'L', phi: -1.38, b: ['gat'], p: [[-3.3, -9.9, -2.9]], dmg: 85, cd: 0.07, range: 900, spread: 0.012 }, sub: { t: 'burst', arm: 'L', phi: -1.38, b: ['gat'], p: [[-1.6, -5, -2]], sp: 190, r: 6, dmg: 800, cd: 1.5, n: 3 },
    saber: 3000, r: 'ワイヤー', on: 0, cd: 0.7,
    pc: 'WASD 移動・Shift ダッシュ・Space ジャンプ・左クリック ガトリング・右クリックで構えて左クリック 3 連装砲・E 剣・R ワイヤー（ビルや機体に掛けて引き寄せる。W・A・D を押している間は弧を描いて振れる。もう一度か Space で外す）・V 視点・F 降りる',
    sp: 'スティックで移動（倒しきるとダッシュ）・ジャンプ・攻撃 ガトリング・構えて攻撃 3 連装砲・剣・ワイヤー（ビルや機体に掛けて引き寄せる。スティックを倒している間は弧を描いて振れる）',
  },
  fau: {
    hp: 10000, guard: 11000, walk: 11, boost: 60, air: 24, up: 32, fly: true, cap: 44000, agile: 0.75, jets: [['boostL', 1.6, -12.6, 13.2], ['boostR', -1.6, -12.6, 13.2], ['body', 0, 1, 3]],
    main: RIFLE([3.3, -10.6, -6.9], -1.11, { sp: 360, r: 9, dmg: 2600, cd: 0.95, pow: 1.5, big: 1 }), sub: { t: 'gat', arm: 'LR', phi: -1.15, b: ['armsR', 'armsL'], p: [[4.4, -8.8, -4.8], [-4.4, -8.8, -3.8]], dmg: 95, cd: 0.07, range: 900, spread: 0.016, beam: true },
    lite: { sub: RIFLE([3.3, -10.6, -6.9], -1.11, { sp: 420, r: 11, dmg: 3400, cd: 1.6, pow: 1.8, big: 1 }), boost: 100, up: 46, agile: 1.3 },
    saber: 2600, r: '一斉射撃', on: 0, cd: 45,
    pc: 'WASD 移動・Shift ブースト・Space 上昇・Q 下降・左クリック ビーム・マグナム・右クリックで構えて左クリック 両腕のガトリング・E サーベル・R 一斉射撃（撃ち切ると装備を捨てて速くなる）・Z 頭部バルカン・V 視点・F 降りる',
    sp: 'スティックで移動（倒しきるとブースト）・上昇・下降・攻撃 ビーム・マグナム・構えて攻撃 両腕のガトリング・サーベル・一斉射撃（撃ち切ると装備を捨てて速くなる）・バルカン',
  },
  acguy: {
    hp: 7000, walk: 11, boost: 38, air: 20, jump: 28, jumps: 1, swim: 34, cap: 30000, jets: [['body', 1.2, 1.5, 4], ['body', -1.2, 1.5, 4]], short: 0.75,
    main: { t: 'beam', arm: 'R', phi: -1.5, b: ['clawR'], p: [[1.9, -4.6, 0]], sp: 240, r: 7, dmg: 1200, cd: 0.45 }, sub: { t: 'gat', arm: '', b: ['head'], p: [[0.6, 1.4, -4], [-0.6, 1.4, -4]], dmg: 45, cd: 0.075, range: 600, spread: 0.018 },
    saber: 2600, claw: true,
    pc: 'WASD 移動・Shift ダッシュ・Space ジャンプ（水の中では上へ）・Q 水の中で下へ・左クリック 腕のビーム・右クリックで構えて左クリック 頭のバルカン・E 爪・V 視点・F 降りる',
    sp: 'スティックで移動（倒しきるとダッシュ）・ジャンプ（水の中では上へ）・下降（水の中で下へ）・攻撃 腕のビーム・構えて攻撃 バルカン・爪',
  },
  zeta: {
    hp: 7800, guard: 8000, walk: 14, boost: 92, air: 34, up: 46, fly: true, cap: 34000, agile: 1.25, jets: [['body', 1.4, 1.5, 3], ['body', -1.4, 1.5, 3]],
    main: RIFLE([0.6, -10.2, -1.74], -1.5, { sp: 320, dmg: 1300, cd: 0.32 }), sub: { t: 'beam', arm: '', b: ['hml'], p: [[0.55, 16.9, 0.6]], sp: 480, r: 11, dmg: 3600, cd: 1.7, pow: 1.8, big: 1 },
    saber: 2800, r: '変形', on: 0, cd: 1, tf: 1, // tf 変形にかかる秒
    wr: { // ウェイブライダー（撃つ所は機体の足もとを原点にした位置）
      main: { t: 'beam', arm: '', b: ['root'], p: [[0, 13.3, -14.2]], sp: 480, r: 7, dmg: 1300, cd: 0.32 }, sub: { t: 'beam', arm: '', b: ['root'], p: [[0, 8.4, -20.6]], sp: 620, r: 11, dmg: 3600, cd: 1.7, pow: 1.8, big: 1 },
      jets: [['root', 3.4, 14.6, 5], ['root', -3.4, 14.6, 5], ['root', 2.2, 10.8, 6.2], ['root', -2.2, 10.8, 6.2]], jet: 0.6, slow: 60, sp: 120, fwd: 170, boost: 230, ram: 285, dmg: 4200,
    },
    pc: 'WASD 移動・Shift ブースト・Space 上昇・Q 下降・左クリック ライフル・右クリック 構える・E サーベル・R 変形（ウェイブライダー: 見ている方へ飛ぶ・Shift 最高速・S 減速・E 体当たり・もう一度 R で戻る）・Z 頭部バルカン・V 視点・F 降りる',
    sp: 'スティックで移動（倒しきるとブースト）・上昇・下降・攻撃 ライフル・サーベル・変形（ウェイブライダー: 見ている方へ飛ぶ・スティックを倒しきると最高速・手前で減速・体当たり・もう一度 変形 で戻る）・バルカン',
  },
};

// 大型の 2 機（ビームは黄色・I フィールドつき）。mid: 敵がねらう高さ、ifield: I フィールドの半径（この中から撃たれたビームは防げない）
const FING = [-1.25, -0.7, -0.15, 0.4, 0.95].map((z) => [0, -3.7, z]), HAND = (s) => FING.map(() => 'hand' + s);
MS.bigzam = {
  hp: 24000, mid: 39, ifield: 32, walk: 11, boost: 40, air: 18, up: 22, fly: true, cap: 120000, agile: 0.4, calm: 0.3, jets: [['waist', 0, -8.5, -2.5], ['waist', 0, -8.5, 0], ['waist', 0, -8.5, 2.5]],
  main: { t: 'ring', sp: 260, r: 6, dmg: 1300, cd: 0.8 }, sub: { t: 'mega', cd: 7, dmg: 3000, sec: 2, wait: 0.55, range: 1500 }, noMelee: true, kick: 15000, // noMelee: サーベルや拳はなく、足の蹴りだけ
  pc: 'WASD 移動・Shift ブースト・Space 上昇・Q 下降・左クリック 周囲のメガ粒子砲（放射状に撃ち、1 門ずつ別の敵にロックオン）・右クリックで構えて左クリック 中央の大型メガ粒子砲（2 秒間の照射。照準を動かすと薙ぎ払う）・E 足で蹴る（大ダメージ）・V 視点・F 降りる（I フィールド: 離れた所からのビームを防ぐ）',
  sp: 'スティックで移動（倒しきるとブースト）・上昇・下降・蹴る（大ダメージ）・攻撃 周囲のメガ粒子砲（放射状に撃つ）・構えて攻撃 中央の大型メガ粒子砲（2 秒間の照射。照準を動かすと薙ぎ払う）（I フィールド: 離れた所からのビームを防ぐ）',
};
MS.psycho = {
  hp: 17000, mid: 24, ifield: 24, guard: 14000, walk: 12, boost: 50, air: 22, up: 28, fly: true, cap: 80000, agile: 0.6, calm: 0.7, jets: [['body', 2.9, 1.2, 5.6], ['body', -2.9, 1.2, 5.6]],
  main: { t: 'fing', arm: 'LR', phi: -1.5, b: [...HAND('R'), ...HAND('L')], p: [...FING, ...FING], sp: 300, r: 4.5, dmg: 420, cd: 0.9 },
  sub: { t: 'spread', b: ['body', 'body', 'waist'], p: [[0, 3.35, -5.9], [0, 1.25, -5.9], [0, 1, -5.6]], n: 4, sp: 280, r: 6, dmg: 850, cd: 2.2 },
  hb: { p: [0.5, 2.2, -2.2], dmg: 260, cd: 0.16, sp: 320 }, saber: 3600, fist: true, fl: 3.1,
  wr: { main: { t: 'spread', b: ['root', 'root', 'root'], p: [[0, 25.7, -7.5], [0, 23.6, -7.5], [0, 20.2, -7.5]], n: 2, sp: 300, r: 6, dmg: 850, cd: 0.9 }, jets: [['root', 2.9, 18.6, 6.4], ['root', -2.9, 18.6, 6.4]], free: true, slow: 40, sp: 70, fwd: 95, boost: 140, ram: 190, dmg: 5000 },
  pc: 'WASD 移動・Shift ブースト・Space 上昇・Q 下降・左クリック 両手の指のビーム砲 10 門・右クリックで構えて左クリック 腹の拡散メガ粒子砲 3 門・E 殴る・X 変形（モビルフォートレス: WASD で前後左右に飛ぶ・Shift 最高速・左クリック 拡散メガ粒子砲・E 体当たり・もう一度 X で戻る）・Z 頭部の小型ビーム砲・V 視点・F 降りる（I フィールド: 離れた所からのビームを防ぐ）',
  sp: 'スティックで移動（倒しきるとブースト）・上昇・下降・攻撃 両手の指のビーム砲 10 門・構えて攻撃 腹の拡散メガ粒子砲 3 門・殴る・変形（モビルフォートレス: スティックで前後左右に飛ぶ・攻撃 拡散メガ粒子砲・体当たり・もう一度 変形 で戻る）・バルカン 頭部の小型ビーム砲（I フィールド: 離れた所からのビームを防ぐ）',
};
MS.psycho.wr.sub = MS.psycho.wr.main;
MS.xi.wr.main = MS.xi.main; MS.xi.wr.sub = MS.xi.sub;
const M_LEN = (M, n) => M.clip.a.c[n][2] || 1;
export function disposeMs(scene, M) { scene.remove(M.root); if (M.ex) for (const o of M.ex) scene.remove(o); const s = new Set(); M.root.traverse((o) => { if (o.isMesh) s.add(o.material); }); for (const m of s) m.dispose(); } // 形と絵は使い回す

// 骨の回転だけでは表せない見た目（自分の画面でも、オンラインの影でも同じ式で動かす）
// x: [構え 0〜1, 特別な動き 0/1, …機体ごと]。座標は機体からの差（m）
// サイコガンダムの盾の合体: 音と、合わせ目から上下へ散る火花
export function dockFx(GM, M) {
  M.dock = false; M.root.updateMatrixWorld(true); const p = M.bones.shield.localToWorld(new V(-2.1, -0.8, 0)); GM.audio.dock(p);
  const f = M.bones.handL.localToWorld(new V(0, -3.6, 0)); for (let i = 0; i < 24; i++) GM.effects.glow.emit(f.x, f.y, f.z, (Math.random() - 0.5) * 34, (Math.random() - 0.5) * 34, (Math.random() - 0.5) * 34, 0.3, 0.8, 0.1, 6, 4, 1.4, 1, 1.5, 0); // 拳のぶつかる火花
  for (let i = 0; i < 46; i++) { const a = Math.random() * 6.283, r = 10 + Math.random() * 20; GM.effects.glow.emit(p.x + (Math.random() - 0.5) * 2, p.y, p.z + (Math.random() - 0.5) * 5, Math.cos(a) * r, (Math.random() - 0.5) * 12, Math.sin(a) * r, 0.3 + Math.random() * 0.3, 0.7, 0.1, 6, 3.6, 1, 1, 1.5, 9); }
}
export function applyMs(M, k, x, pos, dt, rt = dt) { // dt が負: 値をそのまま使う（自分の画面）。rt: 本当に過ぎた時間
  const B = M.bones; if (k !== 'nu' && M.sh.length) setShield(M, x[1] & 2); // こわれた盾
  if (k === 'zeta') { // 変形と、ウェイブライダーの傾き（まん中を軸にまわす）
    const t = clamp(x[2] || 0, 0, 1); M.tfv = dt < 0 ? t : clamp(t, (M.tfv || 0) - dt * 1.3, (M.tfv || 0) + dt * 1.3); morphMs(M, M.tfv);
    if (M.tfv > 0) { _a.set(0, WRC, 0).applyQuaternion(M.root.quaternion); M.root.position.x -= _a.x * M.tfv; M.root.position.z -= _a.z * M.tfv; }
    if (dt >= 0) clipPose(M, unpackClip(M, x, dt), dt);
  } else if (k === 'psycho') { // モビルフォートレスへの変形
    const t = clamp(x[2] || 0, 0, 1); M.tfv = dt < 0 ? t : clamp(t, (M.tfv || 0) - dt * 0.8, (M.tfv || 0) + dt * 0.5); if (!(M.tfv > 0) && M.tfo > 0 && !M.noSh) M.dock = true; M.tfo = M.tfv; morphMs(M, M.tfv); { // 盾の骨を、合体の前後だけ拳の前へ動かす
      const v = M.tfv, e = Math.abs(rt) || 0; if (M.dock) M.dkH = 0.25; else M.dkH = Math.max(0, (M.dkH || 0) - e); const u = clamp((0.22 - v) / 0.14, 0, 1), to = v > 0 ? u * u * (3 - 2 * u) : M.dkH > 0 ? 1 : 0;
      M.dkW = clamp(to, (M.dkW || 0) - e * (v > 0 ? 9 : 3.2), (M.dkW || 0) + e * 6); shieldDock(M, v, M.dkW * M.dkW * (3 - 2 * M.dkW)); } // dock: 盾が左腕で合体した瞬間
    if (M.tfv > 0) { _a.set(0, wrc(k), 0).applyQuaternion(M.root.quaternion); M.root.position.x -= _a.x * M.tfv; M.root.position.z -= _a.z * M.tfv; }
  } else if (k === 'bigzam') { // 中央のメガ粒子砲の光の柱: [太さ 0〜1, 向き 3, 長さ]
    const w = x.length >= 7 ? clamp(x[2], 0, 1) : 0;
    if (w > 0 && !M.mega) {
      const g = M.mega = new THREE.Group(), q = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), add = (r, c, o) => { const m = new THREE.Mesh(q, new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), toneMapped: false, fog: false, transparent: o < 1, opacity: o, depthWrite: o >= 1, blending: o < 1 ? THREE.AdditiveBlending : THREE.NormalBlending })); m.scale.set(r, r, 1); g.add(m); };
      add(1.5, [6, 5.2, 2.6], 1); add(2.3, [2.6, 1.7, 0.15], 0.55); add(3.4, [1.3, 0.75, 0.05], 0.3); (M.ex ||= []).push(g); M.root.parent.add(g);
    }
    if (M.mega) { M.mega.visible = w > 0; if (w > 0) { M.root.updateMatrixWorld(true); B.body.localToWorld(M.mega.position.set(...M.meta.gun)); const s = w * (0.92 + Math.random() * 0.16); M.mega.quaternion.setFromUnitVectors(FWD, _b.set(x[3], x[4], x[5]).normalize()); M.mega.scale.set(s, s, Math.max(1, x[6])); } }
  } else if (k === 'xi') { // 飛行形態への変形と傾き・前に張るバリア
    const t = clamp(x[2] || 0, 0, 1); M.tfv = dt < 0 ? t : clamp(t, (M.tfv || 0) - dt * 1.2, (M.tfv || 0) + dt * 1.2); morphXi(M, M.tfv);
    if (M.tfv > 0) { _a.set(0, WRC, 0).applyQuaternion(M.root.quaternion); M.root.position.x -= _a.x * M.tfv; M.root.position.z -= _a.z * M.tfv; }
    const o = M.tfv >= 1 ? clamp(x[3] || 0, 0, 1) : 0; B.bar.visible = o > 0.02; M.barX.opacity = o * 0.3;
  } else if (k === 'nu') {
    const g = B.bazooka, p = g.userData.p0, w = x[0]; g.position.set(p.x + (4 - p.x) * Math.min(1, w * 1.5), p.y + (4.7 - p.y) * w + Math.sin(w * Math.PI) * 2.5, p.z + (-3.3 - p.z) * w); // 背中から右肩へ
    B.gun.visible = w < 0.3 && !B.saber.visible; // かつぐ間はライフルをしまい、右手でバズーカを握る
    const n = x.length > 30 ? 6 : 0, brk = (x[1] | 0) >> 1; // ファンネル 6 基: 位置 3 ＋ 向き 3。brk: 壊れたもの（ビット）
    if (n && !M.fn) { M.fn = []; M.ex ||= []; for (let i = 0; i < 6; i++) { const f = buildFin(B.fn1, i); f.visible = false; M.root.parent.add(f); M.ex.push(f); M.fn.push(f); } }
    let wm = false; // 向きの長さ: 0 まだ背中、0.3 板のまま 〜 1 コの字
    if (M.fn) M.fn.forEach((f, i) => {
      const was = f.visible; f.visible = !!n && !(brk >> i & 1); if (!f.visible) return; if (!was) { if (!wm) { wm = true; M.root.updateMatrixWorld(true); } restFin(f, B['fn' + i]); } /* 出た瞬間は、必ず背中の向きから始める */ const o = 2 + i * 6, l = _u.set(x[o + 3], x[o + 4], x[o + 5]).length();
      if (l < 0.15) { if (!wm) { wm = true; M.root.updateMatrixWorld(true); } restFin(f, B['fn' + i]); return; }
      _a.set(pos.x + x[o], pos.y + x[o + 1], pos.z + x[o + 2]); if (dt < 0 || f.position.distanceToSquared(_a) > 90000) f.position.copy(_a); else f.position.lerp(_a, 1 - Math.exp(-24 * dt));
      const q = clamp((l - 0.31) / 0.67, 0, 1); poseFin(f, q); if (q > 0) aimFin(f, _u.normalize(), 1 - Math.exp(-28 * rt));
    });
    for (let i = 0; i < 6; i++) B['fn' + i].visible = !n && !(brk >> i & 1);
  } else if (k === 'acguy') { for (let i = 0; i < 2; i++) { const t = clamp(x[2 + i] || 0, 0, 1), c = M.claws[i].k; clawMs(M, i, dt < 0 ? t : clamp(t, c - dt * 4, c + dt * 12)); }
  } else if (k === 'gouf') {
    const on = x.length >= 5;
    if (on && !M.wire) { M.wire = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1, 6), new THREE.MeshStandardMaterial({ color: 0x0b0b0d, metalness: 0.3, roughness: 0.6 })); (M.ex ||= []).push(M.wire); M.root.parent.add(M.wire); }
    if (M.wire) { M.wire.visible = on; if (on) { M.root.updateMatrixWorld(true); B.elbowR.localToWorld(_a.set(0, -2, -0.8)); _b.set(pos.x + x[2], pos.y + x[3], pos.z + x[4]); const l = _a.distanceTo(_b); M.wire.position.lerpVectors(_a, _b, 0.5); M.wire.scale.y = l; M.wire.quaternion.setFromUnitVectors(UP, _b.sub(_a).normalize()); } }
  }
}
const WRC = 14, wrc = (k) => (k === 'psycho' ? 18 : WRC), FWD = new V(0, 0, 1);
const UP = new V(0, 1, 0);

// ロックオンの印（赤いかぎかっこ）
const newMark = () => {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 128; g.lineCap = 'round';
  for (const [col, w] of [['rgba(0,0,0,0.8)', 17], ['#ff1208', 10]]) { g.strokeStyle = col; g.lineWidth = w; for (let i = 0; i < 4; i++) { g.save(); g.translate(64, 64); g.rotate(i * Math.PI / 2); g.beginPath(); g.moveTo(-52, -26); g.lineTo(-52, -52); g.lineTo(-26, -52); g.stroke(); g.restore(); } }
  const T = new THREE.CanvasTexture(c); T.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: T, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, sizeAttenuation: false });
};
let MMAT = null; const markMat = () => MMAT || (MMAT = newMark()); // ビグ・ザムの印は共通の 1 枚
const markSize = ({ o }) => (o.isRaf ? 44 : o.isMs && o.S && o.S.mid ? o.height * 1.15 : o.isMech || o.isDom || o.isMs || o.isF91 ? 24 : 6); // 相手を囲む大きさ（遠くでも小さくなりすぎない）
export class Ms extends Mech {
  constructor(GM, k, x, z, y) {
    super(GM, x, z, true);
    this.isMs = true; this.msk = k; this.name = MS_INFO[k].name;
    const S = MS[k];
    this.pos.set(x, y ?? this.pos.y, z); this.vel = new V(); this.aimV = new V(x, this.pos.y + 9, z + 60);
    this.hp = this.maxHp = S.hp; this.empty = true; this.pilot = false;
    this.R = {}; this.aR = 0; this.aL = 0; this.subK = 0; this.fireT = 0; this.subT = 0; this.spE = 1; this.spOn = false; this.guardE = 1; this.guardT = 0; this.guardOff = 0; this.boostE = 1; this.jumpN = 0; this.gn = 0; this.combo = 0; this.jobs = []; this.deb = []; this.gatD = new Map(); this.wr = false; this.tfK = 0; this.wp = 0; this.wb = 0; this.wsp = 0; this.carry = 0; this.ram = null; this.ramT = 0; this.cw = [0, 0]; this.cwT = [0, 0];
    loadMsAsset(k).then((a) => {
      if (this.gone) return;
      this.m = buildMs(a); GM.scene.add(this.m.root); this.legs();
      this.ready = true; if (GM.seen) GM.seen('ms_' + k); this.place();
    }).catch(() => { this.gone = true; GM.toast(this.name + ' を読みこめなかった', 3); });
  }
  get height() { return MS_INFO[this.msk].h; }
  get ifield() { return MS[this.msk].ifield || 0; }
  inField(p) { const r = this.ifield, y = p.y - this.pos.y, x = p.x - this.pos.x, z = p.z - this.pos.z; return y > -8 && y < this.height + 12 && x * x + z * z < r * r; }
  field(p, v) { fieldFx(this, p, v); }
  get S() { return MS[this.msk]; }
  get lite() { return this.msk === 'fau' && this.purged; }
  get wrOn() { const M = this.m || (this.netProxy && this.netProxy.m); return !!(M && M.tf && M.tf.x > 0.5); } // ウェイブライダーの形か（オンラインの影でも）
  get hml() { return !!this.GM.cheats.hml; } // Ζ のハイパー・メガ・ランチャー（チートで装備）
  get W2() { return this.wr ? this.S.wr.sub : this.lite ? this.S.lite.sub : this.S.sub; }
  legs() { const B = this.m.bones; this.L1 = -B.Lknee.userData.p0.y; this.L2 = -B.bone4.userData.p0.y; }
  // ---- 当たり: 足と胴の 2 本の柱
  axis(i, out) { const M = this.m || this.netProxy.m; out.set(0, 0, 1).applyQuaternion(M.root.quaternion); return out.multiplyScalar(5 + i * 9).add(_h.set(this.pos.x, this.pos.y + wrc(this.msk), this.pos.z)); } // ウェイブライダーの当たり: 前後に並んだ 3 つの球
  spark(p, n, sp, c, sz = 0.5, life = 0.3) { const E = this.GM.effects; for (let k = 0; k < n; k++) E.glow.emit(p.x, p.y, p.z, (Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp, life, sz, 0.1, c[0], c[1], c[2], 1, 1.2, 0); }
  // 盾（正面）と、ν のファンネルのバリア（全方向）
  blocks(dmg, at) {
    if (!this.pilot || !at || dmg >= 99999) return false;
    if (this.fnOut && this.fnMode === 0 && this.barOK) {
      this.fnHp -= dmg; this.barT = 1.1; this.spark(at, 24, 26, [1.2, 5, 4]); this.GM.audio.saber(at);
      if (this.fnHp <= 0) { this.spOn = false; this.spE = 0; this.GM.toast('バリアが破られた', 1.6); }
      return true;
    }
    if (!this.S.guard || this.guardOff > 0 || this.shB || this.lite || this.tfK > 0) return false;
    const x = at.x - this.pos.x, z = at.z - this.pos.z, l = Math.hypot(x, z); if (l < 0.6) return false;
    if ((x * Math.sin(this.yaw) + z * Math.cos(this.yaw)) / l < 0.3) return false;
    this.guardE -= dmg / this.S.guard; this.guardT = 0.7;
    if (this.guardE <= 0) { this.guardE = 0; if (this.msk === 'nu') { this.guardOff = 4; this.GM.toast('盾で受けきれない！', 1.6); } else this.breakShield(at); }
    this.spark(at, 18, 22, [6, 4, 1.6], 0.4); this.GM.arms.ping(at, 1); this.GM.camShake(0.25);
    return true;
  }
  // 盾がこわれて飛んでいく。修理するまで戻らない（ν は元のまま: 少したつと戻る）
  breakShield(at) {
    const GM = this.GM; this.shB = true; this.guardT = 0.25; this.m.root.updateMatrixWorld(true);
    for (const o of this.m.sh) { // 見えている盾を、そのまま外れた部品にする
      let v = true; for (let q = o; q && q !== this.m.root; q = q.parent) if (!q.visible) v = false; if (!v) continue;
      const g = new THREE.Group(); o.matrixWorld.decompose(g.position, g.quaternion, g.scale); const m = new THREE.Mesh(o.geometry, o.material), c = new V(); m.castShadow = true; o.geometry.computeBoundingSphere(); c.copy(o.geometry.boundingSphere.center); m.position.copy(c).negate(); g.position.copy(c.applyMatrix4(o.matrixWorld)); g.add(m);
      const s = Math.sin(this.yaw), k = Math.cos(this.yaw); GM.scene.add(g); this.deb.push({ g, t: 0, v: new V(-s * 7 + k * 9 + this.vel.x * 0.5, 11, -k * 7 - s * 9 + this.vel.z * 0.5), w: new V((Math.random() - 0.5) * 3, Math.random() - 0.5, (Math.random() - 0.5) * 4) });
    }
    setShield(this.m, true); this.spark(at, 40, 34, [6, 4, 1.6], 0.7, 0.5); GM.audio.crash(1, this.pos); GM.audio.explosion(at); if (!this.cpu) { GM.camShake(0.8); GM.toast(this.msk === 'zeta' ? '盾がこわれた！ 体当たりはもうできない' : '盾がこわれた！', 2.4); }
  }
  hurt(dmg, byPlayer, at) {
    if (this.dead || !this.ready || (this.pilot && byPlayer && !this.cpu) || this.blocks(dmg, at)) return;
    const GM = this.GM, E = GM.effects;
    if (this.pilot && dmg < 99999) dmg /= 3;
    this.hp -= dmg; this.flinch = Math.min(1, (this.flinch || 0) + dmg / 600);
    if (this.pilot) { GM.ui.hurt(clamp(dmg / 2000, 0.15, 0.6)); GM.camShake(clamp(dmg / 800, 0.3, 1.2)); }
    if (at) for (let k = 0; k < 10; k++) E.glow.emit(at.x, at.y, at.z, (Math.random() - 0.5) * 10, Math.random() * 6, (Math.random() - 0.5) * 10, 0.3 + Math.random() * 0.3, 0.12, 0.04, 6, 3.6, 1.4, 1, 1.5, -9.8);
    if (this.hp <= 0) {
      this.dead = true; this.state = 'fall'; this.fallT = 0; this.fallDir = Math.random() < 0.5 ? 1 : -1; this.stopAll();
      if (this.pilot) GM.mechEject(true);
      GM.toast(this.name + ' がこわれた！', 3);
    }
  }
  // ファンネルが撃たれた。1 基ずつ壊れ、修理するまで戻らない
  get fnLeft() { let n = 6; for (let i = 0; i < 6; i++) if ((this.fnB || 0) >> i & 1) n--; return n; }
  finHurt(i, dmg, at) {
    const f = this.fnOut && this.fnOut[i], GM = this.GM; if (!f || !(dmg > 0) || (this.fnB || 0) >> i & 1) return;
    f.hp -= dmg; this.spark(at || f.p, 8, 12, [6, 3.6, 1.4], 0.3); if (f.hp > 0) return;
    this.fnB = (this.fnB || 0) | 1 << i; GM.effects.explode(f.p.clone(), new V()); GM.audio.explosion(f.p);
    const n = this.fnLeft; if (!n) { this.spOn = false; this.spE = 1; }
    if (this.pilot) GM.toast(n ? `ファンネルが落とされた（残り ${n} 基）` : 'ファンネルをすべて失った（修理で戻る）', 1.8);
  }
  stopAll() { this.spOn = false; this.fnOut = null; this.fnLock = null; if (this.mark) this.mark.visible = false; if (this.marks) for (const q of this.marks) q.visible = false; this.wire = null; this.gf = null; this.pslash = null; this.salvo = null; this.mega = null; this.wr = false; this.ram = null; this.jobs.length = 0; if (this.m) this.arms(false); }
  arms(on) { const B = this.m.bones; if (B.saber) { B.saber.visible = on; if (B.gun) B.gun.visible = !on; } }
  board() { this.pilot = true; this.empty = false; this.leave = false; this.state = 'walk'; this.fireT = this.subT = 0.2; this.vel.set(0, 0, 0); this.stopAll(); this.GM.audio.servo(this.pos, 1.5); this.GM.audio.boost(this.pos, 0.8); }
  unboard() { this.pilot = false; this.empty = true; this.ctl = null; this.stopAll(); }
  status() {
    const S = this.S, L = [];
    if (S.guard && !this.lite) L.push(`盾 ${this.shB ? 'なし' : this.guardOff > 0 ? '×' : Math.round(this.guardE * 100) + '%'}`);
    if (S.fly) L.push(`ブースト ${Math.round(this.boostE * 100)}%`);
    if (S.tf) L.push(this.wr ? `ウェイブライダー　${Math.round(this.vel.length() * 3.6)} km/h` : '変形 OK');
    else if (this.msk === 'bigzam') L.push(this.mega ? 'メガ粒子砲 照射中' : this.subT > 0 ? `メガ粒子砲 あと ${Math.ceil(this.subT)} 秒` : 'メガ粒子砲 OK', 'I フィールド');
    else if (S.fl && this.wr) L.push(`${this.msk === 'psycho' ? 'モビルフォートレス' : '飛行形態'}　${Math.round(this.vel.length() * 3.6)} km/h`);
    else if (this.msk === 'nu' && !this.fnLeft) L.push('ファンネル なし（修理で戻る）');
    else if (this.msk === 'nu' && this.spOn) L.push(`残り ${this.fnLeft} 基`, this.fnLock ? `ファンネル 攻撃中 ${Math.round(this.fnLock.pos.distanceTo(this.pos))}m` : this.fnLeft < 4 ? 'ファンネル バリアなし（4 基必要）' : `ファンネル バリア ${Math.round(this.fnHp / 90)}%`);
    else if (S.r) L.push(`${S.r} ${this.lite ? `装備が戻るまで ${Math.ceil((1 - this.spE) * S.cd)} 秒` : this.spOn ? `残り ${Math.ceil(this.spE * S.on)} 秒` : this.spE >= 0.99 ? 'OK' : `あと ${Math.ceil((1 - this.spE) * S.cd)} 秒`}`);
    return L.join('　');
  }
  // ---- 敵を探す（ミサイルとファンネル）: 照準の向きから ang 以内を、近い順に
  foes(far, ang) {
    if (this.cpu) { const t = this.cpu.lock(); return t ? [t] : []; }
    const GM = this.GM, net = GM.net && GM.net.on ? GM.net : null, L = [], d = _u.copy(this.aimV).sub(_c.copy(this.pos)).normalize(), cs = Math.cos(ang);
    const add = (o, p, up, v, w) => { const x = p.x - this.pos.x, y = p.y + up - this.pos.y - 9, z = p.z - this.pos.z, l = Math.hypot(x, y, z); if (l < far && l > 4 && (x * d.x + y * d.y + z * d.z) / l > cs) L.push({ o, pos: p, up, vel: v, s: l * w }); };
    for (const m of net ? GM.police.mechs.concat(net.sync.mechList()) : GM.police.mechs) if (m !== this && m.ready && !m.dead && !m.gone && !(m.empty && !m.netProxy)) add(m, m.pos, m.isRaf ? 22 : (m.isMs && m.S.mid) || 9, m.vel || (m.netProxy && m.netProxy.vel), 0.4);
    const H = GM.police.heli; if (H && !H.down) add(H, H.pos, 0, H.vel, 0.6);
    for (const c of GM.police.cars) if (!c.exploded) add(c, c.body.pos, 0.5, c.body.v, 1);
    if (net) for (const c of net.cars()) if (!c.exploded && c.netOwner) add(c, c.body.pos, 0.5, c.body.v, 0.5);
    return L.sort((a, b) => a.s - b.s);
  }
  hunt() { const L = this.foes(1200, Math.PI), M = L.filter((t) => t.o.isMech || t.o.isDom); return M.length ? M : L; } // ファンネル・ミサイルの相手: 全方向。モビルスーツがいればそちらだけ
  static alive(t) { const o = t && t.o; return !!o && !o.dead && !o.gone && !o.exploded && !o.down; }
  // ---- 武器
  muzzle(w, i, out) { return this.m.bones[w.b[i]].localToWorld(out.set(...w.p[i])); }
  flash(mz, d, n, c) { const E = this.GM.effects; for (let k = 0; k < n; k++) E.glow.emit(mz.x, mz.y, mz.z, d.x * 12 + (Math.random() - 0.5) * 7, d.y * 12 + (Math.random() - 0.5) * 7, d.z * 12 + (Math.random() - 0.5) * 7, 0.18, 2, 0.4, c[0], c[1], c[2], 1, 1.5, 0); }
  shell(mz, sp, o, dir) {
    const d = dir || (this.lock ? leadAim(this.lock, mz, _d, sp) : _d.copy(this.aimV)).sub(mz).normalize();
    this.flash(mz, d, o.big ? 24 : 12, o.yel ? [6, 4, 0.7] : o.beam ? [4.5, 1.4, 3.8] : [6, 3.4, 1.2]);
    const s = this.GM.police.addShell(mz.clone(), d.clone().multiplyScalar(sp), { from: this, g: 0, byPlayer: true, life: 3.2, ...o });
    if (o.big && s && s.mesh) s.mesh.scale.set(2, 2, 2.4);
    return s;
  }
  beam(w) { for (let i = 0; i < w.b.length; i++) this.shell(this.muzzle(w, i, new V()), w.sp, { beam: true, r: w.r, dmg: w.dmg, pow: w.pow, big: w.big, snd: 'beam' }); this.GM.audio.beam(this.pos); this.recoil = w.big ? 1.4 : 1; this.GM.camShake(w.big ? 0.7 : 0.25); if (w.big) this.kickBack(7); }
  // ---- ビグ・ザムとサイコガンダム（ビームは黄色）
  volley(fn) { const n = this.GM.net; if (n && n.on) n.sync.volley(fn); else fn(); this.GM.audio.beam(this.pos); }
  ybeam(mz, w, dir, sc = 1) { const s = this.shell(mz, w.sp, { beam: true, yel: true, r: w.r, dmg: w.dmg, snd: 'beam' }, dir); if (s && s.mesh) s.mesh.scale.set(sc, sc, sc); return s; }
  // 周囲の砲の狙い: 次に撃つ 13 門が、それぞれ自分の向いている方向（左右 30° まで）にいちばん近い相手を選ぶ。なるべく別々の相手に分かれる
  ringLock() {
    const B = this.m.bones.body, h = this.gn & 1, G = [], P = [], GM = this.GM, n = new Map(), got = new Map();
    this.m.meta.ring.forEach((g, i) => { if ((i & 1) !== h) return; const d = new V(g[3], 0, g[4]).transformDirection(B.matrixWorld); d.y = 0; G.push({ i, mz: B.localToWorld(new V(g[0], g[1], g[2])), d: d.normalize(), t: null }); });
    for (const t of this.foes(800, Math.PI).slice(0, 24)) {
      if (t.up === 9) t.up = (t.o.height || 18) * 0.62; /* 胴をねらう（低いと足の間を抜ける） */ const p = t.pos, y = p.y + t.up; if (!GM.lineClear(this.pos.x, this.pos.y + 41, this.pos.z, p.x, y + 0.5, p.z)) continue; // 建物のかげの相手は選ばない
      for (const g of G) { const x = p.x - g.mz.x, z = p.z - g.mz.z, l = Math.hypot(x, z), a = (x * g.d.x + z * g.d.z) / (l || 1); if (l > 5 && a > 0.866 && Math.abs(y - g.mz.y) < l * 1.6) P.push({ g, t, a: Math.acos(Math.min(1, a)) }); }
    }
    P.sort((a, b) => a.a - b.a);
    for (const e of P) if (!e.g.t && !n.has(e.t)) { e.g.t = e.t; n.set(e.t, 1); } // まず 1 門に 1 つずつ、別々の相手
    for (const g of G) if (!g.t) { let bs = 1e9; for (const e of P) if (e.g === g) { const q = e.a + (n.get(e.t) || 0) * 0.12; if (q < bs) { bs = q; g.t = e.t; } } if (g.t) n.set(g.t, n.get(g.t) + 1); } // 余った砲は、近い向きの相手に重ねる
    for (const g of G) if (g.t) got.set(g.t.o, g.t); this.ringT = got; return G;
  }
  // 周囲の砲: 1 門おきに、外へ向けて放射状に撃つ。相手のいない砲は、照準と同じ角度で上下に傾ける
  ringFire(w) {
    const G = this.ringLock(), D = Math.max(60, Math.hypot(this.aimV.x - this.pos.x, this.aimV.z - this.pos.z)), sl = clamp((this.aimV.y - this.pos.y - 40) / D, -0.7, 0.6); this.gn++;
    this.volley(() => { for (const { mz, d, t } of G) { if (t) d.copy(leadAim({ p: new V(t.pos.x, t.pos.y + t.up, t.pos.z), vel: t.vel }, mz, _c, w.sp)).sub(mz); else d.y = sl; this.ybeam(mz, w, d.normalize(), 1.5); } });
    this.GM.camShake(0.35);
  }
  // ロックオン中の相手すべてに印を出す（乗っている人の画面だけ）
  ringMarks(dt) {
    const on = this.S.main.t === 'ring' && this.pilot && !this.cpu && this.state === 'walk'; if (!on && !this.marks) return;
    this.rlT = (this.rlT || 0) - dt; if (on && this.rlT <= 0) { this.rlT = 0.15; this.m.root.updateMatrixWorld(true); this.ringLock(); }
    const L = this.marks ||= []; let k = 0;
    if (on) for (const t of this.ringT.values()) {
      if (!Ms.alive(t)) continue; let q = L[k]; if (!q) { q = L[k] = new THREE.Sprite(markMat()); q.renderOrder = 999; this.GM.scene.add(q); } k++;
      const d = Math.max(1, q.position.set(t.pos.x, t.pos.y + t.up, t.pos.z).distanceTo(this.GM.aimRay.o)); q.visible = true; q.scale.setScalar(clamp(markSize(t) / d, 0.04, 0.6));
    }
    for (; k < L.length; k++) L[k].visible = false;
  }
  // 指の 10 門。少しだけ散らす
  fingers(w) {
    const at = (this.lock ? leadAim(this.lock, this.muzzle(w, 0, _c), new V(), w.sp) : this.aimV).clone();
    this.volley(() => { for (let i = 0; i < w.b.length; i++) { const mz = this.muzzle(w, i, new V()), d = at.clone().sub(mz), k = Math.min(d.length() * 0.012, 4); d.x += (Math.random() - 0.5) * 2 * k; d.y += (Math.random() - 0.5) * 2 * k; d.z += (Math.random() - 0.5) * 2 * k; this.ybeam(mz, w, d.normalize()); } });
    this.recoil = 0.8; this.GM.camShake(0.35);
  }
  // 腹の拡散メガ粒子砲: 1 門につき 1 本はまっすぐ、残りは広がる
  scatter(w) {
    const at = (this.lock ? leadAim(this.lock, this.muzzle(w, 0, _c), new V(), w.sp) : this.aimV).clone();
    this.volley(() => { for (let i = 0; i < w.b.length; i++) for (let n = 0; n < w.n; n++) { const mz = this.muzzle(w, i, new V()), d = at.clone().sub(mz).normalize(); if (n) { const a = Math.random() * 6.283, r = 0.05 + Math.random() * 0.1; d.addScaledVector(_u.set(d.z, 0, -d.x).normalize(), Math.cos(a) * r); d.y += Math.sin(a) * r; d.normalize(); } this.ybeam(mz, w, d, 1.6); } });
    this.recoil = 1.4; this.GM.camShake(0.7); this.kickBack(4);
  }
  // 中央の大型メガ粒子砲: 少しためて 2 秒間照射する。照準を動かすと、少し遅れて光の柱がついてくる
  // メガ粒子砲のエイムアシスト: 照準の近くの相手を選び、とらえた相手は照準から 20° 離れるまで追い続ける（大きく照準を動かせば離れて、薙ぎ払える）
  megaLock(eye) {
    const q = this.mega, GM = this.GM, t = aimAssist(this, 1500, eye, true); if (t) return q.T = t;
    const k = q.T; if (!k || !lockAlive(this, k, 1500)) return q.T = null;
    k.p.set(k.pos.x, k.pos.y + k.up, k.pos.z); const o = GM.aimRay.o, d = GM.aimRay.d, e = _u.copy(k.p).sub(o).normalize();
    return e.dot(d) > 0.94 && GM.lineClear(this.pos.x, this.pos.y + eye + 5, this.pos.z, k.p.x, k.p.y + 0.5, k.p.z) ? k : (q.T = null);
  }
  megaRun(dt) {
    const q = this.mega, GM = this.GM, w = this.S.sub; if (!q) return; q.t += dt; if (!this.pilot || this.state !== 'walk' || q.t > w.wait + w.sec) { this.mega = null; return; }
    this.m.root.updateMatrixWorld(true); const mz = this.m.bones.body.localToWorld(new V(...this.m.meta.gun)), f = _c.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), to = _b.copy(this.aimV).sub(mz).normalize();
    if (to.x * f.x + to.z * f.z < 0.35) to.copy(q.d); // 横や後ろへは撃てない
    if (q.t < w.wait) { q.d.copy(to); for (let i = 0; i < 5; i++) { const a = Math.random() * 6.283, r = 7 * (1 - q.t / w.wait) + 1.5, e = _a.set(Math.cos(a) * f.z, Math.sin(a), -Math.cos(a) * f.x); GM.effects.glow.emit(mz.x + e.x * r + f.x * 2, mz.y + e.y * r, mz.z + e.z * r + f.z * 2, -e.x * r * 4, -e.y * r * 4, -e.z * r * 4, 0.22, 1.8, 0.3, 6, 4, 0.7, 1, 1, 0); } return; }
    if (!q.go) { q.go = true; GM.audio.cannon(mz); GM.camShake(1.2); }
    q.d.lerp(to, 1 - Math.exp(-(this.lock ? 7 : 3.5) * dt)).normalize(); const h = GM.arms.ray(mz, q.d, w.range, this, 1), p = mz.clone().addScaledVector(q.d, h.t); q.len = h.t; GM.camShake(0.35);
    // ビルは 120 m 先まで貫く。奥にいる機体にも当たる
    let o = h.kind === 'mech' ? h.obj : null, po = p; const thru = [];
    if (h.kind === 'world') {
      let end = h.t; while (end < h.t + 120) { const n = end + 15, x = mz.x + q.d.x * n, y = mz.y + q.d.y * n, z = mz.z + q.d.z * n; if (y < heightAt(x, z)) break; end = n; thru.push(new V(x, y, z)); }
      const L = GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs;
      for (const m of L) { if (m === this || !m.ready || m.dead || m.gone || !m.rayHit) continue; const t = m.rayHit(mz, q.d, end); if (t > 0 && t < end) { end = t; o = m; } }
      q.len = end; po = mz.clone().addScaledVector(q.d, end);
    }
    beamCut(GM, this, mz, po, dt, 6); if (h.kind) blastCut(GM, this, p, 16);
    this.flash(mz, q.d, 3, [6, 4, 0.7]); q.s = (q.s || 0) - dt; if (q.s <= 0) { q.s = 0.22; GM.audio.beam(mz); if (GM.net && GM.net.on) GM.net.shot('rifle', mz, p); }
    q.h = (q.h || 0) - dt; if (q.h > 0) return; q.h = 0.2; GM.crime(0, mz, 'gun');
    const bm = (at, mech) => GM.boom(at.clone(), 16, !this.cpu, 3, { shell: { beam: true, wide: true, vel: q.d.clone(), dmg: w.dmg, from: this, inF: mech ? [mech] : [] }, mech });
    if (h.kind && h.kind !== 'mech') bm(p, null);
    for (const v of thru) if (GM.wreck.sink.on && v.distanceTo(mz) < q.len) GM.wreck.sink.hit(v, 4, 1.2, { one: true, byPlayer: !this.cpu });
    if (o && hasField(o) && !o.inField(mz)) o.field(po.clone(), q.d.clone()); // I フィールドで散る
    else if (o) { bm(po, o); if (!o.netProxy) o.hurt(w.dmg, !this.cpu, po.clone()); }
    for (const c of GM.allCars()) { if (c.exploded || c.netProxy) continue; const x = c.body.pos.x - mz.x, y = c.body.pos.y - mz.y, z = c.body.pos.z - mz.z, l = x * q.d.x + y * q.d.y + z * q.d.z; if (l > 0 && l < q.len && x * x + y * y + z * z - l * l < 30) GM.hurtCar(c, 4000, !this.cpu); } // 光の柱に触れた車
  }
  // 頭部の小型ビーム砲 2 門（サイコガンダム）
  headBeam(dt, on) {
    const b = this.S.hb; if (!b) return; this.hbT = Math.max(-dt, (this.hbT || 0) - dt); if (!on || this.tfK > 0 || this.hbT > 0) return; this.hbT += b.cd;
    this.hbN = (this.hbN || 0) + 1; const mz = this.m.bones.head.localToWorld(new V(this.hbN & 1 ? b.p[0] : -b.p[0], b.p[1], b.p[2])), d = new V().copy(this.lock ? this.lock.p : this.aimV).sub(mz).normalize();
    if (d.x * Math.sin(this.yaw) + d.z * Math.cos(this.yaw) < 0.2) return; this.ybeam(mz, { sp: b.sp, r: 3, dmg: b.dmg }, d, 0.6); this.GM.audio.beam(mz);
  }
  rocket(mz, sp, o, dir) { this.GM.audio.cannon(mz); return this.shell(mz, sp, { rocket: true, snd: 'cannon', ...o }, dir); }
  kickBack(v) { this.vel.x -= Math.sin(this.yaw) * v; this.vel.z -= Math.cos(this.yaw) * v; }
  // 連射する実弾: 弾は飛ばさず、線で当たりを決める。機体への傷はまとめて 0.25 秒ごとに入れる
  gat(w) {
    const GM = this.GM, A = GM.arms, i = this.gn++ % w.b.length, mz = this.muzzle(w, i, _a), d = (this.lock ? _d.copy(this.lock.p) : _d.copy(this.aimV)).sub(mz).normalize();
    d.x += (Math.random() - 0.5) * 2 * w.spread; d.y += (Math.random() - 0.5) * 2 * w.spread; d.z += (Math.random() - 0.5) * 2 * w.spread; d.normalize();
    let h = A.ray(mz, d, w.range, this, 0.5); if (w.beam) beamCut(GM, this, mz, _b.copy(mz).addScaledVector(d, h.t), 0, 2.2); else { const mt = bulletMis(GM, this, mz, d, h.t, w.dmg); if (mt !== null) h = { kind: null, t: mt }; }
    const p = _b.copy(mz).addScaledVector(d, h.t);
    A.tracer(mz, p, 1); this.flash(mz, d, 3, w.beam ? [4.5, 1.4, 3.8] : [6, 3.4, 1.2]); GM.effects.glow.emit(p.x, p.y, p.z, 0, 2, 0, 0.12, 1.4, 0.2, 6, 3, 1, 1, 1, 0);
    if (h.kind === 'mech') { const q = this.gatD.get(h.obj) || { d: 0, p: new V() }; q.d += w.beam && hasField(h.obj) && !(h.obj.inField && h.obj.inField(mz)) ? 0 : w.dmg; q.p.copy(p); this.gatD.set(h.obj, q); if (this.gn % 3 === 0) A.ping(p, 0.6); }
    else if (h.kind) A.impact(h, p, d, w.dmg * 0.6, true);
    if (this.gn % 2 === 0) A.sound('rifle', mz, 0.8);
    if (this.gn % 4 === 0) { GM.crime(0, mz, 'gun'); if (GM.net && GM.net.on) GM.net.shot('rifle', mz, p); }
    this.recoil = Math.max(this.recoil || 0, 0.25);
  }
  gatFlush(dt) { this.gfT = (this.gfT || 0) - dt; if (this.gfT > 0 || !this.gatD.size) return; this.gfT = 0.25; for (const [o, q] of this.gatD) if (!o.dead && q.d) o.hurt(q.d, !this.cpu, q.p.clone()); this.gatD.clear(); }
  use(w) {
    if (w.t === 'beam') this.beam(w);
    else if (w.t === 'ring') this.ringFire(w);
    else if (w.t === 'fing') this.fingers(w);
    else if (w.t === 'spread') this.scatter(w);
    else if (w.t === 'mega') { this.mega = { t: 0, d: new V(Math.sin(this.yaw), 0, Math.cos(this.yaw)), len: 1 }; this.GM.audio.servo(this.pos, 2); }
    else if (w.t === 'gat') this.gat(w);
    else if (w.t === 'baz') { this.rocket(this.muzzle(w, 0, new V()), w.sp, { r: w.r, dmg: w.dmg, pow: w.pow }); this.recoil = 1.4; this.kickBack(6); this.GM.camShake(0.7); }
    else if (w.t === 'burst') for (let i = 0; i < w.n; i++) this.jobs.push([i * 0.12, () => { this.rocket(this.muzzle(w, 0, new V()), w.sp, { r: w.r, dmg: w.dmg, scale: 0.6 }); this.recoil = 0.8; }]);
  }
  missile(mz, dir, t, o) { const s = this.shell(mz, 95, { rocket: true, r: 6, dmg: 650, life: 7, turn: 4.5, scale: 0.6, home: t ? t.o : null, ...o }, dir); return s; }
  // ---- 格闘
  slashTarget(far = 60) {
    const GM = this.GM, s = Math.sin(this.yaw), c = Math.cos(this.yaw); let best = null, bd = far;
    for (const o of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) {
      if (o === this || o.dead || !o.ready || o.gone) continue;
      const x = o.pos.x - this.pos.x, z = o.pos.z - this.pos.z, d = Math.hypot(x, z);
      if (d < bd && x * s + z * c > d * 0.6 && Math.abs(o.pos.y + (o.isRaf ? 12 : 0) - this.pos.y) < 45) { bd = d; best = o; }
    }
    return best;
  }
  strike(dmg, r, raf) { // 目の前の相手に当てる
    const GM = this.GM, s = Math.sin(this.yaw), c = Math.cos(this.yaw), g = this.height / 18;
    _h.set(this.pos.x + s * 8 * g, this.pos.y + 2, this.pos.z + c * 8 * g);
    GM.boom(_h.clone(), r, true); GM.camShake(0.8);
    this.spark(_a.set(_h.x, _h.y + 5 * g, _h.z), 36, 26, this.S.claw || this.sw !== 'slash' ? [6, 4, 1.6] : [1.6, 5, 2.4], 1, 0.3);
    for (const o of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) {
      if (o === this || o.dead || !o.ready) continue;
      const x = o.pos.x - this.pos.x, z = o.pos.z - this.pos.z, d = Math.hypot(x, z);
      if (d < (o.isRaf ? 26 : 18) * Math.max(1, g) && Math.abs(o.pos.y + (o.isRaf ? 20 : 8) - this.pos.y - 8) < (o.isRaf ? 26 : 16) && x * s + z * c > -2) {
        this.hitStop = 0.1; GM.camShake(1.3);
        o.hurt(o.isRaf ? raf : dmg, !this.cpu, _a.set(o.pos.x - s * 2, o.pos.y + 9, o.pos.z - c * 2).clone());
        if (o.isRaf) { this.vel.x = -x / (d || 1) * 80; this.vel.z = -z / (d || 1) * 80; }
      }
    }
  }
  // ビグ・ザムの蹴り: 足の先が届く所だけ（前 40 m、左右 16 m）。当たると吹き飛ばす
  kickHit(dmg) {
    const GM = this.GM, s = Math.sin(this.yaw), c = Math.cos(this.yaw), p = _h.set(this.pos.x + s * 25 - c * 6, this.pos.y + 11, this.pos.z + c * 25 + s * 6).clone();
    GM.boom(p, 9, !this.cpu, 1.6, { nobld: true }); GM.wreck.raze(p, 7, { byPlayer: !this.cpu, dmg: 3.5 }); GM.audio.crash(1.2, p); GM.camShake(1.1); this.spark(p, 46, 34, [6, 4, 1.6], 1.4, 0.4);
    for (const o of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) {
      if (o === this || o.dead || !o.ready) continue;
      const x = o.pos.x - this.pos.x, z = o.pos.z - this.pos.z, f = x * s + z * c, w = Math.abs(x * c - z * s), y = o.pos.y - this.pos.y, big = o.isRaf || o.ifield ? 12 : 0;
      if (f < -2 || f > 40 + big || w > 16 + big || y < -24 - big || y > 26) continue;
      o.hurt(dmg, !this.cpu, new V(o.pos.x - s * 3, o.pos.y + 10, o.pos.z - c * 3));
      if (!o.netProxy && o.vel && !o.dead) { const k = big ? 20 : 55; o.vel.x += s * k; o.vel.z += c * k; o.vel.y += big ? 4 : 16; }
    }
  }
  startMelee(type, on) { // on: 連続攻撃の 2 回目から
    this.pslash = on ? COMBO_IN : 0; this.hitDone = false; this.sw = type; this.slT = this.slashTarget(this.S.kick ? 70 : type === 'slash' ? 60 : 45); comboStart(this, on); this.hitStop = 0;
    if (type === 'slash') { this.arms(true); this.GM.audio.saber(this.pos); } else this.GM.audio.servo(this.pos, 1.2);
    this.GM.audio.boost(this.pos, 0.5);
  }
  // ---- R の動き
  special() {
    const GM = this.GM, k = this.msk, S = this.S; if (!S.r) return;
    if (S.tf) { this.morph(); return; }
    if (k === 'gouf' && this.wire) { this.unhook(); return; }
    if (k === 'nu' && !this.fnLeft) { GM.toast('ファンネルが残っていない（修理で戻る）', 1.6); return; }
    if (k === 'nu' && this.spOn) { this.fnAim(); return; }
    if (this.spOn) { if (S.on) this.spOn = false; return; }
    if (this.lite) { GM.toast('装備はもう捨てた', 1.4); return; }
    if (this.spE < 0.99) { if (k !== 'gouf') GM.toast(`${S.r}まで あと ${Math.ceil((1 - this.spE) * S.cd)} 秒`, 1.4); return; }
    if (k === 'nu') { this.spOn = true; if (!(this.fnHp > 0)) this.fnHp = 9000; GM.audio.boost(this.pos, 1.2); GM.ui.big('フィン・ファンネル', '', '', 1.4); this.fnAim(true); }
    else if (k === 'sinanju') { this.spOn = true; GM.audio.boost(this.pos, 1.8); GM.camShake(0.5); this.spark(_a.set(this.pos.x, this.pos.y + 14, this.pos.z), 50, 50, [6, 0.8, 0.6], 1.2, 0.5); }
    else if (k === 'xi' || k === 'fau') { this.spE = 0; this.salvo = { t: 0, n: 0, f: k === 'xi' ? this.hunt() : this.foes(900, 0.9) }; GM.audio.servo(this.pos, 1.6); }
    else if (k === 'god') { this.spE = 0; this.gf = { t: 0 }; GM.audio.servo(this.pos, 2); GM.audio.boost(this.pos, 1.2); }
    else if (k === 'gouf') this.hook();
  }
  // ν: 照準の先の敵をロックオンする。何もない所なら解除してバリアへ（first: 飛ばした瞬間）
  fnAim(first) {
    const GM = this.GM, t = aimAssist(this, 1200, this.height * 0.72, true);
    if (t && this.fnLock && t.o === this.fnLock.o) return;
    if (t) { this.fnLock = t; this.fnScan = 0.3; GM.audio.servo(this.pos, 2); GM.toast('ロックオン', 1); if (this.fnOut) this.fnOut.forEach((f, i) => { f.t = Math.max(f.t, i * 0.12); }); }
    else if (this.fnLock) { this.fnLock = null; GM.toast('ロックオン解除（バリア）', 1.2); }
    else if (!first) GM.toast('目標なし（敵に照準を合わせよう）', 1.2);
  }
  // ロックオンの目印（自分の画面だけ）
  fnMark() {
    const t = this.spOn && this.pilot && !this.cpu ? this.fnLock : null; if (!t) { if (this.mark) this.mark.visible = false; return; }
    if (!this.mark) {
      this.mark = new THREE.Sprite(newMark()); this.mark.renderOrder = 999; this.GM.scene.add(this.mark);
    }
    const d = Math.max(1, this.mark.position.set(t.pos.x, t.pos.y + t.up, t.pos.z).distanceTo(this.GM.aimRay.o)), z = markSize(t);
    this.mark.visible = true; this.mark.scale.setScalar(clamp(z / d, 0.055, 0.6)); this.mark.material.rotation = Math.sin(this.t * 3) * 0.06;
  }
  // ---- 変形（Ζ）
  morph() {
    if (this.ram || (this.tfK > 0 && this.tfK < 1)) return;
    const GM = this.GM; this.wr = !this.wr; this.wrT = 0; this.pslash = null; this.arms(false); GM.audio.servo(this.pos, 1.6); GM.audio.boost(this.pos, 1.2);
    for (const t of [0.3, 0.62]) this.jobs.push([t, () => GM.audio.servo(this.pos, 1.2)]);
    if (this.wr) { this.wsp = Math.max(20, this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw)); this.wp = 0; this.wb = 0; } else this.carry = 1.8;
    this.jobs.push([0.95, () => { GM.audio.boost(this.pos, this.wr ? 1.8 : 0.8); if (this.wr) GM.camShake(0.3); }]);
  }
  // Ξ の飛行形態の飛び方: スティックの向きへ動き、離すとその場に止まる。高さは上昇・下降だけで変える
  hover(dt, C, fl) {
    const S = this.S.wr, s = Math.sin(this.yaw), c = Math.cos(this.yaw), m = Math.min(1, Math.hypot(C.mx || 0, C.mz || 0)), v = m > 0.1 ? (C.boost ? S.boost : S.fwd * m) / m : 0;
    const k = 1 - Math.exp(-(this.tfK < 1 ? 1.6 : m > 0.1 ? 2.2 : 2.8) * dt), e = 1 - Math.exp(-5 * dt); let vy = (C.up ? 75 : 0) - (C.down ? 75 : 0);
    this.vel.x += ((C.mx || 0) * v - this.vel.x) * k; this.vel.z += ((C.mz || 0) * v - this.vel.z) * k;
    let g = fl; for (const t of [0.25, 0.5, 0.9]) g = Math.max(g, groundInfo(this.pos.x + this.vel.x * t, this.pos.z + this.vel.z * t, false).h);
    vy = Math.max(vy, (g + 3 - this.pos.y) * 3); this.vel.y += (vy - this.vel.y) * (1 - Math.exp(-5 * dt));
    const vF = this.vel.x * s + this.vel.z * c, vL = this.vel.x * c - this.vel.z * s; this.wsp = Math.max(20, vF); // 体当たりは今の速さから始める
    this.wp += (clamp(-vF / S.boost * 0.16 + this.vel.y / 75 * 0.2, -0.4, 0.4) - this.wp) * e; this.wb += (clamp(-vL / S.boost * 0.75, -0.75, 0.75) - this.wb) * e; // 進む方へ体を傾ける
  }
  // ウェイブライダーの飛び方: 見ている方へ進む。地面と坂は自動でよける
  glide(dt, C, fl, faceYaw) {
    const GM = this.GM, S = this.S.wr, s = Math.sin(this.yaw), c = Math.cos(this.yaw), f = (C.mx || 0) * s + (C.mz || 0) * c, l = (C.mx || 0) * c - (C.mz || 0) * s, r = this.ram;
    let v = r ? S.ram : f < -0.3 ? S.slow : C.boost ? S.boost : f > 0.3 ? S.fwd : S.sp, tp = clamp(0.1 - (C.camPitch || 0), -1.2, 1.2);
    if (r) {
      r.t += dt; const T = r.T && !r.T.dead && !r.T.gone ? r.T : null; if (T) tp = clamp(Math.atan2(T.pos.y + (T.isRaf ? 20 : 9) - this.pos.y - WRC, Math.hypot(T.pos.x - this.pos.x, T.pos.z - this.pos.z)), -1, 1);
      const n = this.axis(1, new V()).addScaledVector(_d.set(s * Math.cos(this.wp), Math.sin(this.wp), c * Math.cos(this.wp)), 6);
      for (let i = 0; i < 5; i++) { const a = Math.random() * 6.283; GM.effects.glow.emit(n.x + Math.cos(a) * 3 * c, n.y + Math.sin(a) * 3, n.z - Math.cos(a) * 3 * s, this.vel.x * 0.75, this.vel.y * 0.75, this.vel.z * 0.75, 0.25, 2.4, 0.4, 5, 1.4, 3.6, 0.9, 1, 0); }
      for (const o of GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs) {
        if (o === this || o.dead || !o.ready || o.gone || r.h.has(o) || !(o.near(n, o.isRaf ? 8 : 7) || o.near(this.axis(0, _x), 7))) continue;
        r.h.add(o); GM.boom(n.clone(), 9, true, 1.4); o.hurt(S.dmg * (o.isRaf ? 0.5 : 1), !this.cpu, n.clone()); this.spark(n, 60, 50, [5, 1.6, 4], 1.4, 0.4); GM.camShake(1);
        if (o.isRaf) { this.vel.multiplyScalar(-0.5); this.wsp = 0; r.t = 9; }
      }
      if (r.t > (T && !r.h.size ? 2 : r.h.size ? 0.5 : 0.9)) this.ram = null;
    }
    this.wsp += (v - this.wsp) * (1 - Math.exp(-(r ? 6 : 1.7) * dt)); this.wp += (tp - this.wp) * (1 - Math.exp(-(r ? 8 : 3.2) * dt));
    const cp = Math.cos(this.wp) * this.wsp, k = 1 - Math.exp(-(this.tfK < 1 ? 2.5 : 6) * dt); let vy = Math.sin(this.wp) * this.wsp + (C.up ? 45 : 0) - (C.down ? 45 : 0);
    let g = fl; for (const t of [0.25, 0.5, 0.9]) g = Math.max(g, groundInfo(this.pos.x + this.vel.x * t, this.pos.z + this.vel.z * t, false).h);
    vy = Math.max(vy, (g + 3 - this.pos.y) * 3); // 低く飛ぶと地面すれすれで水平になる
    this.vel.x += (s * cp + c * l * 28 - this.vel.x) * k; this.vel.z += (c * cp - s * l * 28 - this.vel.z) * k; this.vel.y += (vy - this.vel.y) * k;
    this.wb += (clamp(-wrapA(faceYaw - this.yaw) * 2.6 - l * 0.45, -1.15, 1.15) - this.wb) * (1 - Math.exp(-5 * dt));
  }
  hook() {
    const GM = this.GM; this.m.root.updateMatrixWorld(true);
    const o = this.m.bones.elbowR.localToWorld(_a.set(0, -2, -0.8)), d = _d.copy(this.lock ? this.lock.p : this.aimV).sub(o).normalize(), h = GM.arms.ray(o, d, 220, this, 1);
    if (!h.kind || h.kind === 'ped') { GM.toast('ワイヤーが届かない（220m まで）', 1.4); return; }
    const p = o.clone().addScaledVector(d, h.t);
    this.spE = 0; this.wire = { p, t: 0, o: h.kind === 'mech' ? h.obj : null }; GM.audio.saber(this.pos); this.spark(p, 16, 14, [3, 4, 6], 0.4);
    if (this.wire.o) this.wire.o.hurt(900, !this.cpu, p.clone());
  }
  unhook() { if (!this.wire) return; const w = this.wire; this.wire = null; this.slip = 2.2; if (w.o) { const h = Math.hypot(this.vel.x, this.vel.z); if (h > 50) { this.vel.x *= 50 / h; this.vel.z *= 50 / h; } } if (!w.o && this.pos.y > w.p.y - 24) this.vel.y = Math.max(this.vel.y, 18); this.GM.audio.servo(this.pos, 1); }
  specials(dt, C) {
    const GM = this.GM, S = this.S, k = this.msk, B = this.m.bones;
    if (this.spOn) { this.spE -= dt / S.on; if (this.spE <= 0) { this.spE = 0; this.spOn = false; GM.toast(`${S.r} 終了`, 1.4); } } else if (S.r) this.spE = Math.min(1, this.spE + dt / S.cd);
    if (this.purged && this.spE >= 1) { this.purged = false; for (const n of ['pack', 'armsL', 'armsR']) B[n].visible = true; GM.toast('装備が戻った', 1.6); GM.audio.servo(this.pos, 1.6); this.spark(_a.set(this.pos.x, this.pos.y + 13, this.pos.z), 40, 30, [3, 5, 6], 1, 0.4); }
    // ミサイルの一斉発射（Ξ）・全身の火器（フルアーマー）
    if (this.salvo) {
      const q = this.salvo, fa = k === 'fau', N = fa ? 26 : 18; q.t += dt; this.m.root.updateMatrixWorld(true); if (Ms.alive(q.f[0])) this.aimV.set(q.f[0].pos.x, q.f[0].pos.y + q.f[0].up, q.f[0].pos.z);
      while (q.n < N && q.t > 0.25 + q.n * (fa ? 0.08 : 0.055)) {
        const i = q.n++, s = i % 2 ? 1 : -1, t = q.f.length ? q.f[i % Math.min(fa ? 8 : 3, q.f.length)] : null, mz = new V();
        if (fa) B.pack.localToWorld(mz.set(s * (3.5 + (i % 3)), 5 + (i % 5) * 0.8, 1.5)); else B[i % 4 < 2 ? (s > 0 ? 'Rknee' : 'Lknee') : 'body'].localToWorld(mz.set(i % 4 < 2 ? s * 1.6 : s * 2.4, i % 4 < 2 ? -2 : 1.5, i % 4 < 2 ? -1.5 : -2.5));
        if (!fa) { // Ξ: 横と上へ散らばって出て、そこから追いかける
          const a = i * 2.4, o = new V(Math.cos(a), Math.sin(a), 0).applyAxisAngle(UP, this.yaw), f = _d.copy(this.aimV).sub(mz).normalize().clone(), dir = f.clone().multiplyScalar(0.55).add(o).setY(0.25 + Math.abs(o.y) * 0.8).normalize();
          this.missile(mz, dir, Ms.alive(t) ? t : null, { life: 9, r: 7, fun: { o, d: f, at: mz.clone().addScaledVector(f, 260), seek: () => { const L = this.dead || this.gone || !this.m ? [] : this.hunt(); return L.length ? L[Math.floor(Math.random() * Math.min(3, L.length))].o : null; } } });
          if (i % 3 === 0) GM.audio.cannon(mz); continue;
        }
        const d = _d.copy(this.aimV).sub(mz).normalize(); d.x += (Math.random() - 0.5) * (t ? 0.9 : 0.12); d.y += t ? Math.random() * 0.6 : (Math.random() - 0.5) * 0.1; d.z += (Math.random() - 0.5) * (t ? 0.9 : 0.12); d.normalize();
        this.missile(mz, d, Ms.alive(t) ? t : null, fa ? { dmg: 700 } : null); if (i % 3 === 0) GM.audio.cannon(mz);
        if (fa && (i === 5 || i === 15)) { this.shell(B.pack.localToWorld(new V(i === 5 ? -4 : 4, 11.3, 4.3)), 170, { rocket: true, r: 12, dmg: 3000, pow: 1.8, snd: 'cannon' }); GM.camShake(0.8); }
      }
      if (fa) { q.g = (q.g || 0) - dt; if (q.g <= 0 && q.t > 0.35) { q.g = 0.06; this.gat(S.sub); } this.salvoAim = 1; }
      if (q.n >= N && q.t > (fa ? 2.5 : 1.3)) { this.salvo = null; if (fa) this.purge(); }
    } else this.salvoAim = 0;
    if (this.gf) this.finger(dt);
    // ν: ファンネル。ロックオンした相手を囲んで撃ち続け、ロックオンしていない間は集まってバリアを張る。時間の制限はない
    if (k === 'nu') {
      if (this.spOn) {
        if (!this.fnOut) { this.fnOut = launchFins(this, FIN_HP); this.fnAge = 0; }
        this.fnScan = (this.fnScan || 0) - dt; if (this.fnScan <= 0) { this.fnScan = 0.3; if (this.fnLock && !lockAlive(this, this.fnLock, 1600)) { const o = this.fnLock.o; this.fnLock = null; GM.toast(o.dead || o.exploded || o.down || o.state === 'dead' ? '目標を撃破' : '目標を見失った', 1.4); } }
        if (C.maxH) { this.fnHold = (this.fnHold || 0) + dt; if (this.fnHold > 0.6 && this.fnAge > 0.8) { this.spOn = false; this.fnHold = -9; GM.toast('フィン・ファンネルを戻した', 1.4); } } else this.fnHold = 0; // 長押しで背中へ戻す
        this.fnAge = (this.fnAge || 0) + dt; const K = this.fnLock, far = K && K.o.isRaf ? 17 : K && K.o.ifield ? K.o.ifield - 6 : 45; this.fnMode = K ? 1 : 0; // ラフレシアは I フィールドの内側へもぐりこんで撃つ
        const nf = this.fnLeft; let rk = 0;
        const home = (i, o) => (i < 4 ? B.barrier.localToWorld(o.copy(this.m.tetra[i])) : o.set(this.pos.x + Math.cos(this.yaw) * (i === 4 ? 10 : -10), this.pos.y + 13, this.pos.z - Math.sin(this.yaw) * (i === 4 ? 10 : -10))); // 守り: 4 基は四面体の頂点、残りの 2 基は機体の両わき
        this.fnOut.forEach((f, k6) => {
          if ((this.fnB || 0) >> k6 & 1) return; const i = rk++; f.j = i; // 残っているものだけで並びなおす
          const t = K, rdy = moveFin(this, f, k6, i, nf, t, far, home, this.fnAge, dt); f.t -= dt; if (f.k < 1) return;
          if (t) _c.set(t.pos.x, t.pos.y + t.up, t.pos.z).sub(f.p).normalize(); else if (i < 4) { _c.copy(f.p); _c.x -= this.pos.x; _c.y -= this.pos.y + 10; _c.z -= this.pos.z; _c.normalize(); } else _c.set(Math.sin(this.yaw), 0.2, Math.cos(this.yaw)).normalize();
          // 向かってくる Ξ のミサイルは、攻撃や守りの途中でも先に撃ち落とす
          if ((f.mt = (f.mt || 0) - dt) <= 0 && f.t < 0.5) { f.mt = 0.1; f.ms = finMis(GM, this, f); } if (f.ms && (f.ms.cut || !GM.police.shells.includes(f.ms))) f.ms = null;
          const ms = f.ms; if (ms) _c.copy(ms.pos).addScaledVector(ms.vel, f.p.distanceTo(ms.pos) / 600).sub(f.p).normalize();
          f.d.lerp(_c, 1 - Math.exp(-(6 + 20 * clamp((this.fnAge - f.kT) / 0.6, 0, 1)) * dt)).normalize(); /* 折れた直後は、ゆっくり狙いへ向く */
          if (ms && f.t < 0.3 && f.d.dot(_c) > 0.97) { f.t = 0.55 + Math.random() * 0.15; f.ms = null; const mz = f.p.clone().addScaledVector(_c, 7); this.shell(mz, 600, { beam: true, r: 3, dmg: 200, snd: 'beam', life: 0.4, cutR: 5 }, _c.clone()); GM.audio.beam(mz); }
          else if (rdy && !ms && f.t <= 0) { f.t = 1.1 + Math.random() * 0.4; const mz = f.p.clone().addScaledVector(f.d, 7); this.shell(mz, 260, { beam: true, r: 5, dmg: 480, snd: 'beam' }, _c.set(t.pos.x, t.pos.y + t.up, t.pos.z).addScaledVector(t.vel || ZERO, f.p.distanceTo(t.pos) / 260).sub(mz).normalize().clone()); GM.audio.beam(mz); }
          if (Math.random() < 0.3) GM.effects.glow.emit(f.p.x - f.d.x * 1.8, f.p.y - f.d.y * 1.8, f.p.z - f.d.z * 1.8, 0, 0, 0, 0.12, 0.8, 0.2, 2.4, 3.6, 6, 1, 1, 0);
        });
      } else { this.fnOut = null; this.fnLock = null; }
      this.fnMark(); if (this.fnHp > 0 && !(this.barT > 0)) this.fnHp = Math.min(9000, this.fnHp + 500 * dt); // 受けていない間、バリアの力は戻る
      this.barT = Math.max(0, (this.barT || 0) - dt); const g = B.barrier, in4 = !!this.fnOut && this.fnMode === 0 && this.fnLeft > 3 && this.fnOut.every((f, i) => (this.fnB || 0) >> i & 1 || !(f.j < 4) || f.p.distanceToSquared(g.localToWorld(_a.copy(this.m.tetra[f.j]))) < 100), on = in4 && this.barT > 0; this.barOK = in4; g.visible = on; if (on) { const f = Math.min(1, this.barT / 0.6); this.m.barMat.opacity = 0.05 * f + Math.max(0, this.barT - 0.5) * 0.4; this.m.barLine.opacity = 0.75 * f; } // 膜が見えるのは攻撃を受けたときだけ（防ぐ力はいつもある）
    }
    if (k === 'sinanju' && this.spOn && this.speed > 20) for (let i = 0; i < 4; i++) GM.effects.glow.emit(this.pos.x + (Math.random() - 0.5) * 6, this.pos.y + 3 + Math.random() * 18, this.pos.z + (Math.random() - 0.5) * 6, this.vel.x * 0.2, this.vel.y * 0.2, this.vel.z * 0.2, 0.55, 1.7, 0.2, 6, 0.6, 0.4, 0.8, 1, 0); // 赤い光の尾
    // 捨てた装備が落ちていく
    for (let i = this.deb.length - 1; i >= 0; i--) { const q = this.deb[i]; q.t += dt; q.v.y -= 20 * dt; q.g.position.addScaledVector(q.v, dt); const y = groundInfo(q.g.position.x, q.g.position.z, false).h + 2; if (q.g.position.y < y) { q.g.position.y = y; q.v.set(0, 0, 0); q.w.set(0, 0, 0); if (!q.n) { q.n = 1; this.dust(q.g.position.x, q.g.position.z, 14, 6); } } q.g.rotation.x += q.w.x * dt; q.g.rotation.z += q.w.z * dt; if (q.t > 7) { GM.scene.remove(q.g); this.deb.splice(i, 1); } }
    for (let i = this.jobs.length - 1; i >= 0; i--) { const j = this.jobs[i]; j[0] -= dt; if (j[0] <= 0) { this.jobs.splice(i, 1); this.m.root.updateMatrixWorld(true); j[1](); } }
    if (this.mega) this.megaRun(dt); this.ringMarks(dt); this.headBeam(dt, !!C.vul && this.pilot && this.state === 'walk' && !this.empty);
    this.gatFlush(dt); vulcan(this, dt, !!C.vul && this.pilot && this.state === 'walk' && !this.empty);
  }
  purge() { // 装備を切り離す
    const B = this.m.bones, GM = this.GM; this.purged = true; this.m.root.updateMatrixWorld(true);
    for (const n of ['armsL', 'armsR', 'boostL', 'boostR', 'pack']) {
      const g = new THREE.Group(); B[n].matrixWorld.decompose(g.position, g.quaternion, g.scale); for (const c of B[n].children) if (c.isMesh && c.visible) { const m = new THREE.Mesh(c.geometry, c.material); m.castShadow = true; g.add(m); }
      const s = n.endsWith('L') ? -1 : n.endsWith('R') ? 1 : 0, r = Math.cos(this.yaw), f = Math.sin(this.yaw), bk = s && n[0] === 'a' ? 0 : -12;
      GM.scene.add(g); this.deb.push({ g, t: 0, v: new V(-r * s * 11 + f * bk + this.vel.x * 0.5, 8, f * s * 11 + r * bk + this.vel.z * 0.5), w: new V(Math.random() - 0.5, 0, (Math.random() - 0.5) * 2) }); this.spark(g.position, 14, 24, [6, 4, 1.6], 0.6);
    }
    for (const n of ['pack', 'armsL', 'armsR']) B[n].visible = false;
    GM.audio.servo(this.pos, 2); GM.audio.boost(this.pos, 1.4); GM.ui.big('装備パージ', '', '', 1.4);
  }
  // ゴッド: 0.8 秒ためて、照準の向きへ突っこみ、当たった相手かビルを爆発させる
  finger(dt) {
    const GM = this.GM, q = this.gf, B = this.m.bones; q.t += dt; this.m.root.updateMatrixWorld(true);
    const p = B.handR.localToWorld(_h.set(0, -1.4, -0.5)).clone();
    B.orb.visible = q.t < 2.6; B.orb.scale.setScalar(clamp(q.t / 0.8, 0.1, 1) * (0.9 + Math.random() * 0.25));
    for (let i = 0; i < 4; i++) { const a = Math.random() * 6.283, r = q.go ? 2 : 6; GM.effects.glow.emit(p.x + Math.cos(a) * r, p.y + (Math.random() - 0.5) * r * 2, p.z + Math.sin(a) * r, -Math.cos(a) * r * 3, 0, -Math.sin(a) * r * 3, 0.3, 0.9, 0.2, 6, 2.6, 0.7, 1, 1.2, 0); }
    if (q.t < 0.8) { this.vel.x *= Math.exp(-5 * dt); this.vel.z *= Math.exp(-5 * dt); return; }
    if (!q.go) { q.go = true; q.T = this.slashTarget(120); q.d = _d.copy(q.T ? _a.set(q.T.pos.x, q.T.pos.y + (q.T.isRaf ? 12 : 0), q.T.pos.z).sub(this.pos) : _a.copy(this.aimV).sub(this.pos).setY(clamp(this.aimV.y - this.pos.y - 11, -40, 60) * 0.5)).normalize().clone(); GM.audio.boost(this.pos, 1.6); GM.camShake(0.8); }
    if (q.end) { this.vel.multiplyScalar(Math.exp(-8 * dt)); if (q.t > q.end + 0.45) { this.gf = null; B.orb.visible = false; } return; }
    if (q.T && !q.T.dead) q.d.lerp(_a.set(q.T.pos.x, q.T.pos.y + (q.T.isRaf ? 12 : 0), q.T.pos.z).sub(this.pos).normalize(), 1 - Math.exp(-8 * dt)).normalize();
    this.vel.copy(q.d).multiplyScalar(135);
    const e = _b.copy(p).addScaledVector(q.d, 7), L = GM.net && GM.net.on ? GM.police.mechs.concat(GM.net.sync.mechList()) : GM.police.mechs, m = L.find((o) => o !== this && o.ready && !o.dead && !o.gone && o.near(e, o.isRaf ? 8 : 5)), f = GM.segHit(this.pos.x, this.pos.y + 10, this.pos.z, e.x + q.d.x * 5, e.y, e.z + q.d.z * 5);
    if (m || f < 0.999 || q.t > 1.75) {
      q.end = q.t; const at = e.clone();
      if (m || f < 0.999) {
        GM.boom(at.clone(), 14, true, 2.6); if (f < 0.999 && GM.wreck) GM.wreck.pierce(at, q.d.clone(), 6.5, 45, { byPlayer: true, dmg: 2 });
        if (m) { m.hurt(m.isRaf ? 3000 : 7000, !this.cpu, at.clone()); if (m.isRaf) { this.vel.copy(q.d).multiplyScalar(-70); } }
        this.spark(at, 90, 70, [6, 3, 0.9], 1.8, 0.6); GM.camShake(1.2); this.dust(at.x, at.z, 20, 12);
      }
    }
  }
  jetsOn(g) {
    const B = this.m.bones, E = this.GM.effects, S = this.S, q = this.msk === 'sinanju' && this.spOn ? [6, 1.6, 1] : [2.4, 3.6, 6], z = this.height / 18;
    for (const [n, x, y, w] of this.wr ? S.wr.jets : S.jets) {
      if (!B[n] || (this.lite && n[0] === 'b' && n !== 'body')) continue;
      B[n].localToWorld(_a.set(x, y, w)); if (this.wr && B.root) _b.set(0, 0, 1).transformDirection(B.root.matrixWorld); else B[n].localToWorld(_b.set(x, y - 0.55, w + 1)).sub(_a).normalize(); // 変形中は機体の真後ろへ噴く
      const F = this.GM.flames; if (F) { F.add(_a, _b, g, z * (this.wr && S.wr.jet || 1), q, this.flS ||= Math.random() * 10); flameBits(E, _a, _b, this.vel, z, g); }
    }
  }
  // オンラインへ送る値（applyMs が読む）
  net() {
    const r = Math.round, L = [r((this.S.tf ? this.cv ? this.cv.sub : 0 : this.subK) * 100) / 100, (this.spOn ? 1 : 0) + (this.msk === 'nu' ? (this.fnB || 0) * 2 : this.shB ? 2 : 0)], q = this.pos;
    if (this.fnOut) for (const f of this.fnOut) { const e = f.k < 0 ? 0 : 0.3 + 0.7 * f.k; L.push(r((f.p.x - q.x) * 10) / 10, r((f.p.y - q.y) * 10) / 10, r((f.p.z - q.z) * 10) / 10, r(f.d.x * e * 100) / 100, r(f.d.y * e * 100) / 100, r(f.d.z * e * 100) / 100); }
    if (this.S.claw) L.push(r(this.cw[0] * 100) / 100, r(this.cw[1] * 100) / 100);
    if (this.S.fl) L.push(r(this.tfK * 100) / 100, r(clamp((this.vel.length() - 150) / 80, 0, 1) * 100) / 100);
    if (this.mega && this.mega.go) { const q = this.mega, w = this.S.sub, t = q.t - w.wait; L.push(r(clamp(Math.min(t / 0.12, (w.sec - t) / 0.25), 0.05, 1) * 100) / 100, r(q.d.x * 1000) / 1000, r(q.d.y * 1000) / 1000, r(q.d.z * 1000) / 1000, r(q.len)); }
    if (this.S.tf) { L.push(r(this.tfK * 100) / 100); packClip(this.m, this.cv, L); }
    if (this.wire) L.push(r((this.wire.p.x - q.x) * 10) / 10, r((this.wire.p.y - q.y) * 10) / 10, r((this.wire.p.z - q.z) * 10) / 10);
    return L;
  }
  update(dt) {
    if (!this.ready) return;
    const GM = this.GM, C = this.pilot && this.ctl ? this.ctl : {}, S = this.S, H = this.height, X = this.msk === 'sinanju' && this.spOn ? 1 : 0, ag = (this.lite ? S.lite.agile : S.agile || 1) * (1 + 0.4 * X);
    this.t += dt; const eye = H * 0.72;
    if (C.aim) this.aimV.copy(C.aim); else this.aimV.set(this.pos.x + Math.sin(this.yaw) * 60, this.pos.y + eye, this.pos.z + Math.cos(this.yaw) * 60);
    this.lock = (C.fire || C.vul || this.mega) && this.pilot && this.state === 'walk' ? (this.mega ? this.megaLock(eye) : aimAssist(this, 900, eye)) : null; /* メガ粒子砲は、ためている間と照射の 2 秒間ずっと、照準の近くの相手へ合わせ続ける */ if (this.lock) this.aimV.copy(this.lock.p);
    this.guardT = Math.max(0, this.guardT - dt); this.carry = Math.max(0, this.carry - dt); this.ramT = Math.max(0, this.ramT - dt);
    if (S.claw) for (let i = 0; i < 2; i++) { // 爪は攻撃する手だけ飛び出し、1 秒ほどでしまう
      if (this.pslash != null && this.sw === (i ? 'pR' : 'pL')) { if (!this.cw[i]) GM.audio.servo(this.pos, 1.8); this.cwT[i] = 0.7; } else this.cwT[i] = Math.max(0, this.cwT[i] - dt);
      this.cw[i] = clamp(this.cw[i] + (this.cwT[i] > 0 ? dt * 10 : -dt * 3), 0, 1);
    }
    if (S.tf || S.fl) this.tfK = clamp(this.tfK + (this.wr ? dt : -dt) / (S.tf || S.fl), 0, 1);
    if (this.guardOff > 0) { this.guardOff -= dt; if (this.guardOff <= 0) this.guardE = 0.6; } else if (!this.guardT && this.msk === 'nu') this.guardE = Math.min(1, this.guardE + dt * 0.1);
    const floor = (x, z) => (GM.mechFloor ? GM.mechFloor(x, z, 2.5, this.pos.y) : groundInfo(x, z, false).h), fl = floor(this.pos.x, this.pos.z);
    let air = this.pos.y > fl + 0.6, faceYaw = this.yaw, thrust = 0, lean = 0, roll = 0, crouch = 0, wantR = 0, wantL = 0, sa = 0, boost = false, swim = false;
    if (this.state === 'drop') {
      const h = this.pos.y - fl; this.vel.set(0, -Math.max(6, Math.min(46, h * 0.9)), 0); this.pos.y += this.vel.y * dt; thrust = 1.6; crouch = h < 20 ? 0.35 : 0.1;
      if (this.pos.y <= fl) { this.pos.y = fl; this.vel.y = 0; this.state = 'walk'; this.dip = 0.6; this.dust(this.pos.x, this.pos.z, 60, 10); GM.audio.msStep(this.pos, 1.6); }
    } else if (this.state === 'fall') {
      this.fallT += dt; this.vel.y -= 18 * dt; this.vel.x *= 0.97; this.vel.z *= 0.97; this.pos.addScaledVector(this.vel, dt); if (this.pos.y < fl) { this.pos.y = fl; this.vel.set(0, 0, 0); }
      if (this.fallT < 6 && Math.random() < dt * 2.5) { _h.set(this.pos.x + (Math.random() - 0.5) * 6, this.pos.y + 3 + Math.random() * H * 0.6, this.pos.z + (Math.random() - 0.5) * 6); GM.effects.explode(_h, _a.set(0, 0, 0)); GM.audio.explosion(_h); }
      if (this.fallT > 2.1 && !this.boomed) { this.boomed = true; _h.set(this.pos.x, this.pos.y + 1, this.pos.z); GM.boom(_h.clone(), 12, false); this.dust(_h.x, _h.z, 60, 14); }
      if (this.fallT > 10) this.gone = true;
      crouch = clamp(this.fallT, 0, 1);
    } else {
      const mag = Math.min(1, Math.hypot(C.mx || 0, C.mz || 0)), sl = this.pslash != null, W = this.wr, busy = sl || !!this.gf || !!this.ram || !!this.mega || (this.tfK > 0 && this.tfK < 1), s0 = Math.sin(this.yaw), c0 = Math.cos(this.yaw);
      if (this.boostE < 0.02) this.over = true; else if (this.boostE > 0.25) this.over = false;
      swim = mechSwim(this, H);
      boost = !!C.boost && mag > 0.1 && !busy && !(S.fly && air && !W && !swim && this.over); const fly = !!C.up && !!S.fly && !this.over && !W && !swim; if (this.tfK > 0) air = true;
      let vb = this.lite ? S.lite.boost : S.boost;
      if (S.dash && boost) vb += (S.dash - S.boost) * clamp(((C.mx * s0 + C.mz * c0) / mag - 0.6) / 0.35, 0, 1); // Ξ: まっすぐ前へはとても速い
      const vm = swim ? (S.swim || 26) * (boost ? 1.8 : 1) : (boost ? vb : air ? S.air : S.walk) * (1 + 0.5 * X) * (this.mega ? 0.35 : 1), rate = (S.dash && boost ? 2 : boost ? 4 : swim ? 2.5 : air ? (S.fly ? 3 : 1.6) : 7) * ag * (this.carry > 0 ? 0.25 : 1), k = 1 - Math.exp(-rate * dt);
      const tx = mag > 0.1 ? C.mx / mag * vm * mag : 0, tz = mag > 0.1 ? C.mz / mag * vm * mag : 0;
      if (C.camYaw !== undefined) faceYaw = C.camYaw;
      if (this.ram && this.ram.T && !this.ram.T.dead) faceYaw = Math.atan2(this.ram.T.pos.x - this.pos.x, this.ram.T.pos.z - this.pos.z);
      if (W) { if (S.wr.free && !this.ram) this.hover(dt, C, fl); else this.glide(dt, C, fl, faceYaw); if (swim) this.vel.multiplyScalar(Math.min(1, 75 / (this.vel.length() + 0.01))); } else if (!this.gf && !this.wire) { if (this.slip > 0) this.slip = air ? this.slip - dt : 0; const q = this.slip > 0 ? k * 0.15 : k; /* ワイヤーを外した直後は勢いが残る */ this.vel.x += (tx - this.vel.x) * q; this.vel.z += (tz - this.vel.z) * q; }
      const upP = !!C.up && !this.upH; this.upH = !!C.up;
      if (W) { /* glide() が決めた */ }
      else if (this.wire) { // ワイヤー: 掛けた所へ引かれる。壁に当たったら駆け上がる
        const w = this.wire; w.t += dt; if (w.o) { if (w.o.dead || w.o.gone) w.o = null; else w.p.set(w.o.pos.x, w.o.pos.y + 9, w.o.pos.z); }
        _a.set(w.p.x - this.pos.x, w.p.y - this.pos.y - H * 0.55, w.p.z - this.pos.z); const l = Math.max(0.1, _a.length()), hz = Math.hypot(_a.x, _a.z), v = this.vel; _a.divideScalar(l);
        // 速さではなく力で動かす: 巻き取る力・重さ・横への噴射。張ったワイヤーは伸びないので、横の勢いは掛けた所を中心に回る動きになる
        const cs = Math.sin(faceYaw), cc = Math.cos(faceYaw), mx = C.mx || 0, mz = C.mz || 0; let sd = clamp(mx * cc - mz * cs, -1, 1), fw = clamp(mx * cs + mz * cc, -1, 1);
        if (Math.abs(sd) < 0.2) { sd = 0; w.s = 0; } else if (!w.s) w.s = _a.x * cs + _a.z * cc < 0 ? -1 : 1; // 回り始めたときの左右を、押している間は保つ
        sd *= w.s || 0; w.sd = (w.sd || 0) + (Math.abs(sd) - (w.sd || 0)) * (1 - Math.exp(-5 * dt));
        // スイング: 空中で W・A・D を押している間。巻き取りをゆるめて、伸びないワイヤーで弧を描く。壁にぶつかったら、巻き取って登る動きへ戻る
        w.wall = this.wallT > 0 ? 0.7 : Math.max(0, (w.wall || 0) - dt); const up = w.p.y - fl, tg = this.cpu || !air || w.wall > 0 ? 0 : Math.max(Math.abs(sd), Math.max(0, fw)) * clamp((up - 25) / 20, 0, 1);
        w.sw = (w.sw || 0) + (tg - (w.sw || 0)) * (1 - Math.exp(-(tg > (w.sw || 0) ? 6 : w.wall > 0 ? 12 : 0.9) * dt)); const sw = w.sw, low = clamp(((w.L || l) - (up - H * 0.55 - 7)) / 12, 0, 1); // low: このまま振れると地面に当たる長さなら、その分を巻き取る
        const vr = v.x * _a.x + v.y * _a.y + v.z * _a.z, pull = 84 * Math.min(1, 0.25 + w.t * 1.6) * (1 - Math.max(0.75 * w.sd, sw * (1 - 0.7 * low))) * (1 + 0.5 * fw * (1 - w.sd) * (1 - sw)) * clamp(1 - vr / 190, 0, 1);
        v.addScaledVector(_a, pull * dt); v.y -= (17 + 17 * sw) * dt;
        if (sw > 0.02 && fw > 0) { const d = cs * _a.x + cc * _a.z, x = cs - _a.x * d, y = -_a.y * d, z = cc - _a.z * d, n = Math.hypot(x, y, z); if (n > 0.1) { const f = 34 * fw * sw * clamp(1 - (v.x * x + v.y * y + v.z * z) / n / 125, 0, 1) * clamp(1 - (this.pos.y + H * 0.55 - w.p.y + 15) / 15, 0, 1) * dt / n; v.x += x * f; v.y += y * f; v.z += z * f; } } // 前へこぐ
        if (sd && hz > 1) { const tx = _a.z * l / hz, tz = -_a.x * l / hz, vt = (v.x * tx + v.z * tz) * Math.sign(sd), f = 70 * sd * clamp(1 - vt / 135, 0, 1) * dt; v.x += tx * f; v.z += tz * f; }
        { const r = v.x * _a.x + v.y * _a.y + v.z * _a.z, e = Math.exp(-(0.12 + 5.5 * clamp(1 - l / 90, 0, 1)) * (1 - Math.max(w.sd, sw)) * dt); v.addScaledVector(_a, -r).multiplyScalar(e).addScaledVector(_a, r); } // 左右を離すと、近づくほど横の揺れが収まって、掛けた所へ届く
        v.multiplyScalar(Math.exp(-0.04 * dt)); w.L = Math.min(w.L || l, l);
        if (l >= w.L - 0.05) { const o = v.x * _a.x + v.y * _a.y + v.z * _a.z; if (o < 0) { const s0 = v.length(); v.addScaledVector(_a, -o); const s1 = v.length(); if (s1 > 3) v.multiplyScalar(Math.min(1.4, s0 / s1)); } } // 張った瞬間: 外へ向かう勢いを、弧に沿った勢いへ変える（速さは失わない）
        { const x = w.p.x - this.pos.x - v.x * dt, y = w.p.y - this.pos.y - H * 0.55 - v.y * dt, z = w.p.z - this.pos.z - v.z * dt, n = Math.hypot(x, y, z); if (n > w.L && dt > 0) { const e = Math.min(90, (n - w.L) / dt) / n; v.x += x * e; v.y += y * e; v.z += z * e; } } // 次の位置もワイヤーの長さの中に収める（伸びない）
        if (this.wallT > 0 && this.pos.y < w.p.y && sw < 0.5) v.y = Math.min(Math.max(v.y, 44), Math.max(v.y, 0) + 110 * dt);
        thrust = 0.8; if (upP && sw > 0.2) v.y += 14; /* 振れている途中で跳んで離れる */ if (upP || w.t > (this.cpu ? 6 : 14) || l < 9 || (w.o && hz < 14) || (this.wallT > 0 && this.pos.y > w.p.y - 3)) this.unhook();
      } else if (this.gf) { /* 必殺技の間は finger() が速さを決める */ if (this.gf.t < 0.8) this.vel.y *= Math.exp(-4 * dt); }
      else if (swim) swimY(this, H, C, S.swim ? 22 : 18, S.swim && this.pilot ? 0 : this.pilot ? -2 : -6, dt);
      else if (fly) this.vel.y += ((this.lite ? S.lite.up : S.up) * (1 + 0.4 * X) - this.vel.y) * (1 - Math.exp(-4 * dt));
      else if (S.jump && upP && (!air || this.jumpN < S.jumps)) { // ジャンプ
        this.jumpN = air ? Math.max(1, this.jumpN) + 1 : 1; this.vel.y = S.jump; air = true; this.pos.y += 0.7; this.dust(this.pos.x, this.pos.z, 26, 8); GM.audio.boost(this.pos, 0.7); GM.audio.msStep(this.pos, 1); this.jetT = 0.5;
      } else if (boost && air && S.fly) this.vel.y *= Math.exp(-5 * dt);
      else if (!C.down || !S.fly) this.vel.y = Math.max(-48, this.vel.y - (S.jump ? 34 - (C.up && this.vel.y > 0 ? 9 : 0) : 22) * dt); // 押し続けると少し高く跳ぶ
      if (C.down && S.fly && !fly && !W && !swim) this.vel.y += (-clamp((this.pos.y - fl) * 1.6, 24, 110) - this.vel.y) * (1 - Math.exp(-7 * dt));
      if (this.pos.y > fl + 900 && this.vel.y > 0) this.vel.y *= Math.exp(-5 * dt);
      if (S.fly && !swim) { if (fly || air) { if (!X && !(this.tfK > 0)) this.boostE = Math.max(0, this.boostE - dt * ((fly ? 0.1 : 0) + (mag > 0.1 && air ? (boost ? 0.04 : 0.02) : 0))); } else this.boostE = Math.min(1, this.boostE + dt * 0.5); } // 空中の横移動も少し使う。変形中は減らない
      const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt, can = (x, z) => floor(x, z) < this.pos.y + 6; this.wallT = Math.max(0, (this.wallT || 0) - dt);
      if (can(nx, nz) || !can(this.pos.x, this.pos.z)) { this.pos.x = nx; this.pos.z = nz; } else { this.wallT = 0.15; if (can(nx, this.pos.z)) { this.pos.x = nx; this.vel.z *= 0.3; } else if (can(this.pos.x, nz)) { this.pos.z = nz; this.vel.x *= 0.3; } else { this.vel.x *= -0.2; this.vel.z *= -0.2; } }
      const f2 = floor(this.pos.x, this.pos.z), ny = this.pos.y + this.vel.y * dt;
      if (ny <= f2) {
        if (GM.wreck) GM.wreck.stomp({ x: this.pos.x, y: f2, z: this.pos.z }, -this.vel.y, 1);
        if (this.vel.y < -10 && !swim) { this.dip = Math.min(0.8, -this.vel.y * 0.025); this.dust(this.pos.x, this.pos.z, 34, 8); GM.camShake(0.6); GM.audio.msStep(this.pos, 1.2); }
        this.pos.y = this.pos.y < f2 - 3 ? this.pos.y + (f2 - this.pos.y) * Math.min(1, dt * 10) : f2; this.vel.y = Math.max(0, this.vel.y); this.jumpN = 0;
      } else this.pos.y = ny;
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw), vF = this.vel.x * s + this.vel.z * c, vL = this.vel.x * c - this.vel.z * s;
      this.speed = Math.hypot(this.vel.x, this.vel.z); const run = boost && !S.fly && !air; // 飛ばない機体は、ダッシュ中も足で走る
      this.walkV = air || (boost && !run) || swim ? 0 : Math.abs(vF) >= Math.abs(vL) * 0.7 ? Math.sign(vF || 1) * this.speed : this.speed; this.run = run;
      const big = (boost && !run) || air || swim; lean = -clamp(vF / 60, -0.8, 1.6) * (big ? 0.42 : run ? 0.3 : 0.08); if (S.fl && !S.hb) lean += (-0.52 - lean) * this.tfK; if (S.calm) { lean *= S.calm; roll *= S.calm; } roll = clamp(vL / 60, -1, 1) * (big ? 0.4 : 0.05); if (swim) lean *= 2.2;
      this.jetT = Math.max(0, (this.jetT || 0) - dt);
      if (!this.empty) thrust = Math.max(thrust, this.holdK > 0.3 ? 1.6 : fly ? 1.6 : boost && (S.fly || air) ? 1.5 : run ? 0.8 : this.jetT > 0 ? 1.4 : this.gf && this.gf.go ? 2 : air && S.fly ? 0.4 : 0); if (swim) thrust = 0;
      crouch = this.empty ? 0.3 : run ? 0.12 : boost ? 0.32 : air ? 0.25 : 0; if (this.holdK) crouch = Math.max(crouch, this.holdK * (0.15 + 0.85 * (this.squatK || 0)));
      if (W) { thrust = this.ram || (C.boost && (!S.wr.free || mag > 0.1)) ? 2.6 : S.wr.free ? 0.7 + 0.9 * mag : 1.4; crouch = 0; }
      if (boost) { this.bsT = (this.bsT || 0) - dt; if (this.bsT <= 0) { this.bsT = 0.9; if (!swim) GM.audio.boost(this.pos, 1); } if (!air && Math.random() < 0.5) this.dust(this.pos.x - s * 4, this.pos.z - c * 4, 2, 5); }
      else { this.bsT = 0; if (fly && Math.random() < dt * 2) GM.audio.boost(this.pos, 0.7); }
      if (swim) swimBubbles(this, H); // 泡
      // ---- 攻撃
      const w2 = this.W2, noL = S.tf && !this.hml, sub = !!C.aiming && !busy && !noL, w = sub ? w2 : W ? S.wr.main : S.main;
      this.subK = clamp(this.subK + (sub ? dt * 4 : -dt * 3), 0, 1);
      this.aimHold = (C.fire || (C.aiming && noL)) && !busy ? 0.9 : Math.max(0, (this.aimHold || 0) - dt);
      if (C.max && this.pilot && !busy) this.special();
      if (C.morph && S.fl && this.pilot && !busy && !this.salvo) this.morph();
      const arm = this.salvoAim ? 'LR' : (sub || this.aimHold > 0) && !busy && w.arm ? w.arm : ''; this.phi = this.salvoAim ? w2.phi || -1.15 : w.phi || this.phi || -1; wantR = arm.includes('R') ? 1 : 0; wantL = arm.includes('L') ? 1 : 0;
      this.fireT -= dt; this.subT -= dt;
      const on = Math.abs(wrapA(faceYaw - this.yaw)) < (W ? 1.2 : 0.35), up = (w.arm || '').includes('R') ? this.aR : (w.arm || '') ? this.aL : 1;
      if (C.fire && !busy && on && !this.salvo) {
        if (w.t === 'punch') { const L = ['pR', 'pL', 'kick']; this.startMelee(L[this.combo++ % 3]); }
        else if (sub ? this.subT <= 0 && this.subK >= (w.arm || this.msk === 'nu' || (S.tf && !W) ? 0.95 : 0.4) && up > 0.7 : this.fireT <= 0 && up > 0.7) { if (sub) this.subT = Math.max(this.subT, -dt) + w.cd; else this.fireT = Math.max(this.fireT, -dt) + w.cd * (X ? 0.7 : 1); this.m.root.updateMatrixWorld(true); this.use(w); }
      }
      if (S.kick) { if (C.slash && !busy) this.startMelee('kick'); }
      else if (C.slash && !busy && W && this.msk === 'zeta' && this.shB) { if (this.ramT <= 0) { this.ramT = 1.5; if (!this.cpu) GM.toast('盾がないので体当たりできない', 1.5); } }
      else if (C.slash && !busy && W) { if (this.ramT <= 0) { this.ramT = 2.2; this.ram = { t: 0, h: new Set(), T: this.slashTarget(260) }; GM.audio.boost(this.pos, 2); GM.audio.saber(this.pos); GM.camShake(0.5); } }
      else if (C.slash && !busy) this.startMelee(S.claw || S.fist ? (this.combo++ % 2 ? 'pL' : 'pR') : 'slash');
      if (this.pslash != null) {
        const t = (this.pslash += dt * ((this.hitStop = Math.max(0, (this.hitStop || 0) - dt)) > 0 ? 0.06 : 1) * (this.sw === 'slash' ? 1 + 0.4 * X : S.kick ? 0.8 : S.fist ? 0.95 : S.claw ? 1.25 : 1.7)); wantR = wantL = 0;
        sa = this.sw === 'slash' ? slashSa(t) : t < 0.24 ? t / 0.24 : t < 0.36 ? 1 : t < 0.5 ? 1 - (t - 0.36) / 0.14 * 2 : -1 + clamp((t - 0.62) / 0.3, 0, 1);
        const T = this.slT && !this.slT.dead && !this.slT.gone ? this.slT : null;
        if (t > (T ? 0.05 : 0.2) && t < 0.5 && !this.hitDone) {
          const q = Math.min(1, dt * 14); thrust = Math.max(thrust, 1.6);
          if (T) {
            const v = T.vel || (T.netProxy && T.netProxy.vel), x = T.pos.x - this.pos.x, z = T.pos.z - this.pos.z, d = Math.hypot(x, z) || 1, near = S.kick ? 26 : (T.isRaf ? 15 : 8) + H * 0.08, sp = clamp((d - near) * 7, -10, S.kick ? 40 : 95), y = T.pos.y + (T.isRaf ? 12 : 0) - this.pos.y;
            this.vel.x += (x / d * sp + (v ? v.x : 0) - this.vel.x) * q; this.vel.z += (z / d * sp + (v ? v.z : 0) - this.vel.z) * q;
            if (S.fly ? air || y > 6 : y > 6 && y < 30) this.vel.y += (clamp(y * 4, -60, 60) + (v ? v.y : 0) - this.vel.y) * q;
            faceYaw = Math.atan2(x, z);
          } else { const sp = S.kick ? 14 : this.sw === 'slash' ? 48 : 30; this.vel.x += (s * sp - this.vel.x) * q; this.vel.z += (c * sp - this.vel.z) * q; if (air) this.vel.y *= 0.9; }
        }
        if (t > 0.42 && !this.hitDone) { this.hitDone = true; if (S.kick) this.kickHit(S.kick); else { const d = this.sw === 'slash' || S.claw || S.fist ? S.saber : S.main.dmg * (this.sw === 'kick' ? 1.4 : 1); this.strike(d * (X ? 1.25 : 1) * (this.sw === 'slash' ? COMBO_DMG[this.chain || 0] : 1), this.sw === 'slash' ? 8 : 6, d * 0.45); } }
        if (this.sw === 'slash' && comboNext(this, C, t)) this.startMelee('slash', true);
        else if (t > (this.sw === 'slash' ? 0.95 : 0.72)) { this.pslash = null; this.arms(false); }
      }
      if (this.pilot && !air) for (const q of GM.allCars()) { // 足もとの車をふみつぶす
        if (q.exploded || Math.abs(q.body.pos.y - this.pos.y) > 4) continue;
        let x = q.body.pos.x - this.pos.x, z = q.body.pos.z - this.pos.z; if (S.noMelee) { const c1 = Math.cos(this.yaw) * 12, s1 = Math.sin(this.yaw) * 12, g = x * c1 - z * s1 > 0 ? 1 : -1; x -= c1 * g; z += s1 * g; } if (x * x + z * z < (S.mid ? 40 : 18)) { GM.hurtCar(q, dt * 900, true); q.body.v.x += x * dt * 2; q.body.v.z += z * dt * 2; }
      }
    }
    this.specials(dt, C);
    if (!this.m) return;
    const turn = wrapA(faceYaw - this.yaw); this.yaw = wrapA(this.yaw + turn * (1 - Math.exp(-(this.wr ? (this.ram || S.wr.free ? (S.hb ? 4 : 8) : 3.4) : this.mega ? 1.6 : S.noMelee ? 3.5 : 9 + 4 * ag) * dt)));
    // ---- 足どり（歩幅は背の高さに合わせる）
    const vs = clamp(this.walkV || 0, -26, this.run ? 46 : 20), p0 = this.ph, st = 0.42 * H * (this.run ? 1.7 : 1) * (S.short || 1);
    this.ph += vs / st * Math.PI * dt; this.walkK = (this.walkK || 0) + (clamp(Math.abs(vs) / 5, 0, 1) - (this.walkK || 0)) * (1 - Math.exp(-7 * dt));
    if (Math.floor(p0 / Math.PI) !== Math.floor(this.ph / Math.PI) && this.walkK > 0.3 && !air) { const f = Math.floor(this.ph / Math.PI) % 2 ? 1 : -1; _h.set(this.pos.x + Math.cos(this.yaw) * f * 2, this.pos.y, this.pos.z - Math.sin(this.yaw) * f * 2); this.dust(_h.x, _h.z, 8, 3); GM.audio.msStep(_h, 0.7); if (this.pilot) GM.camShake(this.run ? 0.12 : 0.2); }
    this.dip = Math.max(0, (this.dip || 0) - dt * 1.6); this.recoil = Math.max(0, (this.recoil || 0) - dt * 4); this.flinch = Math.max(0, (this.flinch || 0) - dt * 2.5);
    this.aR += (wantR - this.aR) * (1 - Math.exp(-14 * dt)); this.aL += (wantL - this.aL) * (1 - Math.exp(-14 * dt));
    this.poseF({ lean, roll, crouch: crouch + this.dip, air: air || swim, boost: boost && !this.run, sa, m: this.pslash != null ? this.sw : '', swim }, dt);
    this.m.root.position.set(this.pos.x, this.pos.y - (air || swim ? 0 : this.low), this.pos.z);
    const tl = this.state === 'fall' ? clamp((this.fallT - 0.5) / 1.3, 0, 1) : 0;
    const tw = this.tfK; if (!this.wr) { this.wp *= Math.exp(-4 * dt); this.wb *= Math.exp(-4 * dt); }
    const ti = S.hb ? 0.3 : 1, wc = wrc(this.msk); this.m.root.rotation.set(tl * tl * 1.48 * (this.fallDir || 1) - this.wp * tw * ti, this.yaw, this.wb * tw * ti, 'YXZ');
    if (tw > 0) this.m.root.position.y += (wc - _a.set(0, wc, 0).applyQuaternion(this.m.root.quaternion).y) * tw;
    applyMs(this.m, this.msk, this.net(), this.pos, -1, dt); if (this.m.dock) { dockFx(this.GM, this.m); this.GM.camShake(0.6); }
    this.flK = (this.flK || 0) + (thrust - (this.flK || 0)) * (1 - Math.exp(-(thrust > (this.flK || 0) ? 22 : 9) * dt)); if (this.flK > 0.06) { this.m.root.updateMatrixWorld(true); this.jetsOn(this.flK); } // 炎は一気に噴き、少し残って消える
  }
  // 元のアニメーションを持つ機体（Ζ）: 動き方に合う動きを選び、足りない動きは msclip.js が足す
  poseC(Q, dt) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), vF = this.vel.x * s + this.vel.z * c, vL = this.vel.x * c - this.vel.z * s, sp = this.speed || 0, V = this.cv ||= { c: 'park', t: 0 };
    const side = sp > 3 && Math.abs(vL) > Math.abs(vF) * (this.cSide ? 0.55 : 0.8), back = vF < -2 && !side; this.cSide = side;
    if (Q.air) { this.cAir = (this.cAir || 0) + dt; this.cLand = 0; } else { if (this.cAir > 0.35) this.cLand = 0.12; this.cAir = 0; }
    const free = !this.pslash && !(this.subK > 0) && !(this.aR > 0.02), S = this.aR > 0.05 && !this.subK ? 'S' : '', q = side ? (vL > 0 ? '_l' : '_r') : '';
    let n = 'idle'; this.cT = (this.cT || 0) + dt; let t = this.cT;
    if (this.tfK >= 1) n = ''; else if (this.tfK > 0 && this.wr) { n = V.c; t = V.t; } // 変形し始め: その時の姿勢のまま、少しずつほどく（msclip.js）
    else if (this.state === 'fall' || (this.empty && !Q.air)) n = 'park';
    else if (Q.air) n = (Q.boost || sp > 24 ? (back ? 'bstb' : 'bst') : 'fly') + S + (Q.boost || sp > 6 ? q : '');
    else if (Q.boost) n = (back ? 'runb' : 'run') + S + q;
    else if (sp > 1.2) { n = (back ? 'back' : 'walk') + S + q; const f = this.ph / (Math.PI * 2) * (back ? -1 : 1); t = (f - Math.floor(f)) * M_LEN(this.m, n); }
    else if (this.cLand > 0 && free) { n = 'land'; t = this.cLand += dt; if (t > 2.5) this.cLand = 0; }
    else { n += S; }
    if (n !== 'land' && !Q.air) this.cLand = 0;
    const g = Math.hypot(this.aimV.x - this.pos.x, this.aimV.z - this.pos.z), rel = wrapA(Math.atan2(this.aimV.x - this.pos.x, this.aimV.z - this.pos.z) - this.yaw);
    V.c = n; V.t = t; V.aR = this.aR; V.sub = this.tfK > 0 && this.tfK < 1 ? this.subK * Math.max(0, 1 - this.tfK * 5) : this.tfK >= 1 && this.hml ? Math.max(this.subK, 0.1) : this.subK; V.pit = g > 3 ? clamp(Math.atan2(this.aimV.y - this.pos.y - this.height * 0.72, g), -1.2, 1.2) : 0; V.rel = clamp(rel, -1.2, 1.2); V.look = this.pilot && this.state !== 'fall' ? 1 : 0;
    V.m = this.tfK > 0 ? 0 : this.pslash != null ? 5 + (this.swing || 0) : this.holdK > 0.05 ? 4 : this.guardT > 0 && this.state !== 'fall' ? 3 : 0; V.sa = V.m === 4 ? this.holdUp || 0 : V.m > 4 ? this.pslash : Q.sa; /* 5〜8 サーベル（切り方）。sa は振り始めてからの時間 */ V.roll = Q.air || Q.boost ? Q.roll : 0;
    V.sq = V.m === 4 ? this.holdK * (0.15 + 0.85 * (this.squatK || 0)) : 0; V.limp = this.state === 'fall' ? clamp(this.fallT, 0, 1) : 0; V.hit = this.flinch || 0; V.kick = this.recoil || 0; V.air = Q.air ? 1 : 0;
    clipPose(this.m, V, dt); swayPose(this, dt, this.tfK > 0 || V.limp || this.holdK > 0.05 ? 0 : V.m > 4 ? 0.35 : 1, this.subK > 0.05 ? 0 : 1 - this.aR, Q.air); this.low = this.m.clip.low;
  }
  poseF(Q, dt) {
    if (this.m.clip) return this.poseC(Q, dt);
    const B = this.m.bones, R = this.R, S = this.S, s = Math.sin(this.ph), c = Math.cos(this.ph), w = this.walkK || 0, cr = Q.crouch, ru = this.run ? 1.5 : 1, sh = S.short || 1, limp = this.state === 'fall' ? clamp(this.fallT, 0, 1) : 0, aR = this.aR, aL = this.aL, fk = S.fl ? this.tfK : 0, z0 = S.hb ? Math.max(0, 1 - fk * 4) : 1; // サイコガンダム: 変形の始めに、関節をまっすぐへ戻す
    const soft = !(this.aR > 0.3 || this.aL > 0.3 || this.subK > 0.05 || this.holdK > 0.05 || this.tfK > 0 || this.gf || this.wire || limp); // 狙う・支える・変形の間は、ばねなしで正確に
    const put = (n, x, y = 0, z = 0, k = 16) => { if (!B[n]) return; const r = R[n] || (R[n] = [x, y, z]), e = 1 - Math.exp(-k * dt); if (soft && sprung(n)) springTo(r, x, y, z, k, dt); else { r[0] += (x - r[0]) * e; r[1] += (y - r[1]) * e; r[2] += (z - r[2]) * e; r[3] = r[4] = r[5] = 0; } B[n].rotation.set(r[0] * z0, r[1] * z0, r[2] * z0, 'ZYX'); };
    const g = Math.hypot(this.aimV.x - this.pos.x, this.aimV.z - this.pos.z), rel = wrapA(Math.atan2(this.aimV.x - this.pos.x, this.aimV.z - this.pos.z) - this.yaw);
    const pitch = g > 3 ? clamp(Math.atan2(this.aimV.y - this.pos.y - this.height * 0.72, g), -1.2, 1.2) : 0, look = this.pilot ? 1 : 0, sl = Q.m === 'slash', Z = sl ? slashFlow(this.sf ||= {}, this.swing, this.pslash || 0) : null, kick = Q.m === 'kick', u = (Q.sa + 1) / 2, gf = this.gf;
    let low = 9;
    for (const [h, k, f, q] of [['Lleg', 'Lknee', 'bone4', 1], ['Rleg', 'Rknee', 'bone5', -1]]) {
      const ss = s * q, cc = c * q; let hx = 0.46 * ru * sh * ss * w + cr * 0.75 * sh, kx = -(0.1 + 0.7 * ru * Math.max(0, cc)) * w * sh - cr * 1.5 * sh, fx = -(hx + kx) * 0.9;
      if (Q.air || Q.boost) { hx = q > 0 ? 0.5 * sh : -0.12; kx = q > 0 ? -0.95 * sh : -0.5; if (Q.boost) hx -= 0.3; fx = -0.35; }
      if (Q.swim) { const v = this.speed > 6 ? 0.35 : 0.12; hx = Math.sin(this.t * 5 + q) * v; kx = -0.3; fx = -0.5; }
      if (sl) { hx = q > 0 ? Z.lh : Z.rh; kx = q > 0 ? Z.lk : Z.rk; fx = Q.air ? -0.3 : -(hx + kx) * 0.8; }
      if (gf && gf.go) { hx = q > 0 ? 0.7 : -0.45; kx = q > 0 ? -0.75 : -0.35; fx = Q.air ? -0.2 : -(hx + kx) * 0.8; }
      if (gf && !gf.go) { hx = q > 0 ? 0.3 : -0.35; kx = -0.4; fx = -(hx + kx) * 0.9; }
      if (kick && q < 0) { hx = 1.75 - 1.5 * u; kx = -1.9 * u; fx = 0; if (S.kick) { hx = 1.05 - 1.5 * u; kx = -0.95 * u; fx = -0.25 + 0.5 * u; } } // ビグ・ザムは低く、ちょっと蹴る
      if (fk > 0) { hx += (-0.3 - hx) * fk; kx -= kx * fk; fx += (-0.95 - fx) * fk; } // 飛行形態: ひざを曲げず、足をまっすぐ後ろへ流して、つま先を伸ばす
      put(h, hx, 0, q * 0.02, kick ? 30 : 16); put(k, kx, 0, 0, kick ? 34 : 16); put(f, fx);
      if (kick && q < 0) continue;
      const r = R[h][0], t = r + R[k][0]; low = Math.min(low, this.L1 * (1 - Math.cos(r)) + this.L2 * (1 - Math.cos(t)));
    }
    this.low = low;
    const pR = Q.m === 'pR', pL = Q.m === 'pL', tw = sl ? Z.by : pR ? -0.5 * Q.sa : pL ? 0.5 * Q.sa : gf ? (gf.go ? 0.45 : -0.5) : 0;
    const by = clamp(rel, -0.6, 0.6) * Math.max(aR, aL, this.subK) + tw - s * 0.08 * w, lean = Q.lean - 0.05 * w + this.flinch * 0.15 + limp * 0.4 + (this.recoil || 0) * 0.06 + (kick ? S.kick ? -0.1 : 0.25 : 0) + (sl ? Z.lean : 0);
    const rl = Q.roll + (sl ? Z.roll : 0); put('waist', lean * 0.55, sl ? by * 0.35 : 0, rl * 0.6, sl ? 30 : 9); put('body', lean * 0.45, sl ? by * 0.65 : by, rl * 0.4, sl ? 34 : 12);
    const hl = this.msk === 'acguy' ? 0.45 : 1; put('head', S.noMelee ? 0 : clamp(pitch * 0.7 * look - lean * 0.9, -0.7, 0.7) * hl + limp * 0.4, (clamp(rel, -1, 1) * 0.85 * look - by) * hl, 0);
    const back = R.waist[0] + R.body[0], tot = pitch - (this.phi || -1) - back + (this.recoil || 0) * 0.12; // 腰と胴の傾きを引いて、銃口を照準の高さへ
    // 腕: 持ち上げる角度の合計が tot になるように、肩とひじに分ける
    const fast = sl ? 48 : Q.m ? 34 : 18, sw = 0.3 * ru * s * w, eb = 0.12 + (this.run ? 0.9 : 0) + (Q.boost ? 0.2 : 0);
    let ax = 0.05 + sw, ay = 0, az = 0.06, ex = eb, bx = 0.05 - sw, by2 = 0, bz = -0.06, fx = eb, sx = -1.45;
    if (fk > 0) { ax += (0.12 - ax) * fk; az += (0.2 - az) * fk; ex += (0.35 - ex) * fk; bx += (-0.1 - bx) * fk; bz += (-0.2 - bz) * fk; fx += (0.3 - fx) * fk; }
    ax += (tot * 0.62 - ax) * aR; ex += (tot * 0.38 - ex) * aR; az *= 1 - aR; bx += (tot * 0.62 - bx) * aL; fx += (tot * 0.38 - fx) * aL; bz *= 1 - aL;
    if (this.guardT > 0 && !limp && !aL) { bx = 0.75 - back; fx = 0.9; }
    if (sl) { ax = Z.ax; ay = Z.ay; az = Z.az; ex = Z.ex; sx = Z.sx; bx = Z.bx; bz = Z.bz; fx = Z.fx; }
    if (pR) { ax = 1.5 - back - 1.9 * u; ex = 0.05 + 2 * u; bx = 0.7; fx = 1.6; } if (pL) { bx = 1.5 - back - 1.9 * u; fx = 0.05 + 2 * u; ax = 0.7; ex = 1.6; } if (kick) { ax = 0.3; ex = 1.5; bx = 0.5; fx = 1.5; }
    if (gf) { if (gf.go) { ax = 1.55 - back; ex = 0.05; bx = -0.5; fx = 0.6; } else { ax = 0.9; az = 0.5; ex = 1.9; bx = 0.8; fx = 1.2; } }
    if (this.wire) { ax = 1.7 - back; ex = 0.1; }
    if (Q.swim && S.swim && !aR && !Q.m) { ax = 2.6; az = 0.15; ex = 0; bx = 2.6; bz = -0.15; fx = 0; if (this.speed < 6) { ax = bx = 0.5; } }
    if (limp) { ax = bx = 0.1; az = 0.3; bz = -0.3; ex = fx = 0.1; }
    const hk = this.holdK || 0; if (hk > 0.05 && !limp) { const ha = (1.35 + 1.4 * (this.holdUp || 0)) * hk - back, he = 0.25 + (this.squatK || 0) * 0.8; ax = bx = ha; az = 0.12; bz = -0.12; ex = fx = he; ay = 0; put('head', 0.45 * (this.holdUp || 0) * hk, 0, 0); } // 倒れるビルを両手で支える
    if (this.msk === 'nu' && this.subK > 0 && !sl && !limp && hk < 0.05) { const q = this.subK; ax += (0.09 - ax) * q; ay += (0.33 - ay) * q; az += (0.09 - az) * q; ex += (2.3 - ex) * q; } // バズーカの握り
    put('armR1', ax, ay, az, fast); put('elbowR', ex, 0, 0, fast); put('armL1', bx, by2, bz, fast); put('elbowL', fx, 0, 0, fast);
    if (S.sword) put('gun', sl ? sx + 1.45 : aR ? 0 : this.run ? 0.5 : 0, 0, 0, 40); else if (B.saber) put('saber', sx, 0, 0, 40);
    if (this.msk === 'nu') put('bazooka', this.subK * (Math.PI / 2 + pitch - back), 0, 0, 30);
    if (this.msk === 'fau') for (const [n, q] of [['boostL', -1], ['boostR', 1]]) put(n, Q.boost || Q.air ? 0.35 : 0, 0, q * 0.05, 6);
    if (B.xsL) { const n = 1 - fk; put('xsR', ax * n, ay * n, az * n, fast); put('xsL', bx * n, by2 * n, bz * n, fast); } // 肩アーマー: ふだんは腕といっしょに動き、飛行形態では水平のまま
    if (B.wingL && fk < 0.3) for (const [n, q] of [['wingL', -1], ['wingR', 1]]) put(n, this.msk === 'xi' && Q.boost && !fk ? 0.35 : 0, fk ? 0 : q * -(Q.air || Q.boost ? 0.22 : 0), 0, fk ? 14 : 6);
    if (S.hb) { // サイコガンダム: 盾が合体する瞬間に、胸の前で拳を突き合わせる
      const sp = this.m.tf.sp || 0.45, on = fk > 0 && fk < sp; if (fk >= sp) this.fsB = 1; else if (on) this.fsB = Math.min(1, (this.fsB || 0) + dt * 5); else { if (this.fsB === 1 && !this.fsH) this.fsH = 0.25; this.fsH = Math.max(0, (this.fsH || 0) - dt); if (!(this.fsH > 0)) this.fsB = Math.max(0, (this.fsB || 0) - dt * 3.2 - 1e-6); }
      if (this.fsB > 0 && fk < sp) { const e = clamp((sp - fk) / (sp - 0.2), 0, 1), g = clamp(fk / 0.06, 0, 1); fistPose(this.m, e * e * (3 - 2 * e), 0.15 + 3.4 * g * g, this.fsB); }
    }
    if (this.fnOut) put('barrier', 0, this.t * 0.25, 0, 99);
    swayPose(this, dt, this.tfK > 0 || limp || this.holdK > 0.05 ? 0 : S.kick || S.hb ? 0.5 : sl ? 0.35 : 1, this.gf || this.wire || this.subK > 0.05 ? 0 : 1 - Math.max(aR, aL), Q.air);
  }
  dispose() { if (this.marks) { for (const q of this.marks) this.GM.scene.remove(q); this.marks = null; } if (this.mark) { this.GM.scene.remove(this.mark); this.mark.material.map.dispose(); this.mark.material.dispose(); this.mark = null; } this.gone = true; this.ready = false; for (const q of this.deb) this.GM.scene.remove(q.g); this.deb.length = 0; if (this.m) { disposeMs(this.GM.scene, this.m); this.m = null; } }
}
const ZERO = new V();
