// マシンバトル: パーツの定義（three を使わない。大きさ・重さ・耐久・コスト・当たり判定・操作キー・設定）
// パーツのローカル座標: 原点がパーツの中心。+Y が「くっつけた面から外へ」の向き。
// 置くときは +Y を面の法線に合わせ、できるだけ +Z がマシンの前（+Z）を向くようにする。
// 当たり判定 col: { s:'box', h:[半分の大きさ], p:[位置], q:[回転] } / { s:'cyl', r, hh（半分の長さ、Y 軸）} / { s:'ball', r }
//   n: 'top' は関節の先がわ（別の物体になる）、'rotor' はタイヤ（回る別の物体）、sensor: true は弾だけ当たる
import { q4, DEG } from './m3.js';

const ROT_Z90 = q4.axis([0, 0, 1], Math.PI / 2);
const ROT_X90 = q4.axis([1, 0, 0], Math.PI / 2);
const box = (hx, hy, hz, p = [0, 0, 0], extra = {}) => ({ s: 'box', h: [hx, hy, hz], p, ...extra });
const r2 = (x) => Math.round(x * 100) / 100;
const vol = (p, ...k) => k.reduce((a, n) => a * p[n], 1);

// 操作キーの種類
const DRIVE_KEYS = [{ k: 'fwd', label: '前進', def: 'KeyW' }, { k: 'back', label: '後退', def: 'KeyS' }, { k: 'left', label: '左に曲がる', def: 'KeyA' }, { k: 'right', label: '右に曲がる', def: 'KeyD' }];
const JOINT_KEYS = [{ k: 'plus', label: '＋の向き', def: 'KeyQ' }, { k: 'minus', label: '－の向き', def: 'KeyE' }];
const FIRE_KEY = [{ k: 'fire', label: '発射', def: 'Mouse0' }];
// 関節の動き方
export const JOINT_MODES = [
  ['hold', '押している間だけ動く（離すとその場で止まる）'],
  ['servo', '押している間は＋/－の端へ、離すと 0 に戻る'],
  ['toggle', '押すたびに＋の端と－の端を切りかえ'],
  ['spin', '押している間まわり続ける（角度の制限なし）'],
  ['auto', 'ずっと＋と－の端を往復する'],
  ['loop', 'ずっとまわり続ける'],
  ['walk', '歩く: ＋キーの間（－で後ろへ）、－の端と＋の端を往復。右半分の関節は自動で半周ずれ、左右交互になる'],
  ['aim', '照準に向く: 先についた物の前（置いたときの前）が照準を向く。腰・肩・首に'],
];

// 武器の性能（sim.js が使う）
export const WEAPONS = {
  mg: { name: 'マシンガン', dmg: 9, cd: 0.09, speed: 170, spread: 1.4, range: 170, grav: 0.15, color: [1, 0.85, 0.4] },
  cannon: { name: 'キャノン', dmg: 95, cd: 1.5, speed: 95, spread: 0.3, range: 260, grav: 1, splash: 1.8, color: [1, 0.6, 0.2] },
  laser: { name: 'レーザー', dmg: 42, cd: 0.95, hitscan: true, range: 220, color: [0.3, 0.9, 1] },
  beam: { name: 'ビーム', dmg: 58, cd: 1.15, hitscan: true, range: 240, color: [1, 0.45, 0.75] },
  saber: { name: 'ビームサーベル', melee: true, dps: 190, reach: 0, color: [1, 0.4, 0.7] },
  missile: { name: 'ミサイル', dmg: 70, cd: 2.4, speed: 34, accel: 40, maxSpeed: 75, turn: 2.6, range: 300, splash: 2.2, homing: true, color: [1, 0.5, 0.3] },
  rocket: { name: 'ロケット', dmg: 80, cd: 1.1, speed: 60, accel: 30, maxSpeed: 110, spread: 0.6, range: 260, splash: 2.2, color: [1, 0.55, 0.25] },
  flamer: { name: '火炎放射', dmg: 4, cd: 0.05, speed: 26, spread: 7, range: 11, life: 0.42, flame: true, color: [1, 0.5, 0.1] },
  drill: { name: 'ドリル', melee: true, dps: 130, reach: 0.35, color: [0.9, 0.9, 1] },
  saw: { name: '丸ノコ', melee: true, dps: 105, reach: 0.25, color: [1, 0.9, 0.6] },
};

export const CATS = [
  ['body', '装甲・構造'], ['joint', '可動'], ['move', '足まわり'], ['fly', '飛行'], ['weapon', '武器'], ['util', '補助'], ['deco', '飾り'],
];

export const PARTS = {
  // ---------------------------------------------------------------- 装甲・構造
  core: {
    name: 'コア', cat: 'body', kind: 'core', desc: 'マシンの心臓。必ず 1 つ。こわれたら負け',
    box: () => [0.5, 0.5, 0.5], col: () => [box(0.5, 0.5, 0.5)],
    stats: () => ({ cost: 0, mass: 60, hp: 520 }),
  },
  block: {
    name: '装甲ブロック', cat: 'body', kind: 'struct', desc: '重くてかたい箱。大きさを自由に変えられる',
    P: { w: [0.25, 4, 0.25, 1, '幅'], h: [0.25, 4, 0.25, 1, '高さ'], d: [0.25, 4, 0.25, 1, '奥行き'] },
    box: (p) => [p.w / 2, p.h / 2, p.d / 2], col: (p) => [box(p.w / 2, p.h / 2, p.d / 2)],
    stats: (p) => { const v = vol(p, 'w', 'h', 'd'); return { cost: r2(2 + v * 5), mass: 20 + v * 70, hp: Math.round(70 + v * 230) }; },
  },
  frame: {
    name: 'フレーム', cat: 'body', kind: 'struct', desc: '軽い骨組み。安いけどもろい',
    P: { w: [0.25, 4, 0.25, 1, '幅'], h: [0.25, 4, 0.25, 1, '高さ'], d: [0.25, 4, 0.25, 1, '奥行き'] },
    box: (p) => [p.w / 2, p.h / 2, p.d / 2], col: (p) => [box(p.w / 2, p.h / 2, p.d / 2)],
    stats: (p) => { const v = vol(p, 'w', 'h', 'd'); return { cost: r2(1 + v * 1.5), mass: 8 + v * 22, hp: Math.round(35 + v * 70) }; },
  },
  panel: {
    name: 'パネル', cat: 'body', kind: 'struct', desc: '板の装甲。大きさと厚さを変えられる',
    P: { w: [0.25, 6, 0.25, 1, '幅'], d: [0.25, 6, 0.25, 1, '長さ'], t: [0.05, 0.5, 0.05, 0.15, '厚さ'] },
    box: (p) => [p.w / 2, p.t / 2, p.d / 2], col: (p) => [box(p.w / 2, p.t / 2, p.d / 2)],
    stats: (p) => { const a = p.w * p.d; return { cost: r2(0.5 + a * p.t * 8), mass: 3 + a * p.t * 90, hp: Math.round(25 + a * p.t * 520) }; },
  },
  wedge: {
    name: 'スロープ', cat: 'body', kind: 'struct', desc: '斜めの装甲（くさび形）',
    P: { w: [0.25, 4, 0.25, 1, '幅'], h: [0.25, 4, 0.25, 1, '高さ'], d: [0.25, 4, 0.25, 1, '奥行き'] },
    box: (p) => [p.w / 2, p.h / 2, p.d / 2],
    col: (p) => {
      // 斜面を薄い箱で近似（下の板＋斜めの板）
      const ang = Math.atan2(p.h, p.d), L = Math.hypot(p.h, p.d);
      return [box(p.w / 2, 0.05, p.d / 2, [0, -p.h / 2 + 0.05, 0]), box(p.w / 2, 0.06, L / 2, [0, 0, 0], { q: q4.axis([1, 0, 0], ang) }), box(p.w / 2, p.h / 2, 0.05, [0, 0, -p.d / 2 + 0.05])];
    },
    stats: (p) => { const v = vol(p, 'w', 'h', 'd') / 2; return { cost: r2(1.5 + v * 5), mass: 12 + v * 70, hp: Math.round(60 + v * 230) }; },
  },
  curve: {
    name: '曲面パネル', cat: 'body', kind: 'struct', desc: '曲がった板。半径と曲がる角度を変えられる',
    P: { r: [0.25, 4, 0.25, 1, '半径'], a: [15, 180, 15, 90, '角度', '°'], w: [0.25, 6, 0.25, 1, '幅'], t: [0.05, 0.5, 0.05, 0.15, '厚さ'] },
    // 円弧は X-Y 面（軸は Z）。弧の外がわの下端がくっつく面
    box: (p) => { const a = p.a * DEG, R = p.r; const sx = a >= Math.PI ? R : R * Math.sin(a / 2); const sy = (R - R * Math.cos(a / 2)) / 2 + p.t / 2; return [sx + p.t / 2, sy, p.w / 2]; },
    col: (p) => {
      const a = p.a * DEG, R = p.r, n = Math.max(2, Math.ceil(p.a / 20)), out = [];
      const hy = PARTS.curve.box(p)[1];
      for (let i = 0; i < n; i++) {
        const t0 = -a / 2 + (a * (i + 0.5)) / n, seg = (2 * R * Math.sin(a / (2 * n))) / 2;
        // 弧の中心は (0, R + ?)。弧の一番下が y=-hy に来るよう中心を置く
        const cy = -hy + p.t / 2 + R;
        out.push(box(seg + 0.01, p.t / 2, p.w / 2, [R * Math.sin(t0), cy - R * Math.cos(t0), 0], { q: q4.axis([0, 0, 1], t0) }));
      }
      return out;
    },
    stats: (p) => { const a = p.r * p.a * DEG * p.w; return { cost: r2(0.8 + a * p.t * 9), mass: 3 + a * p.t * 90, hp: Math.round(25 + a * p.t * 520) }; },
  },
  pillar: {
    name: '柱', cat: 'body', kind: 'struct', desc: '長さ・太さ・形を変えられる柱',
    P: { l: [0.25, 6, 0.25, 1, '長さ'], dia: [0.1, 1.5, 0.05, 0.3, '太さ'] },
    S: { shape: [['round', '丸'], ['square', '四角'], ['hex', '六角']] },
    box: (p) => [p.dia / 2, p.l / 2, p.dia / 2],
    col: (p) => [p.shape === 'square' ? box(p.dia / 2, p.l / 2, p.dia / 2) : { s: 'cyl', r: p.dia / 2, hh: p.l / 2 }],
    stats: (p) => { const v = p.dia * p.dia * p.l; return { cost: r2(0.5 + v * 4), mass: 3 + v * 60, hp: Math.round(25 + v * 260) }; },
  },
  dome: {
    name: 'ドーム', cat: 'body', kind: 'struct', desc: '半球の装甲',
    P: { r: [0.25, 2.5, 0.25, 0.5, '半径'] },
    box: (p) => [p.r, p.r / 2, p.r], col: (p) => [{ s: 'cyl', r: p.r * 0.95, hh: p.r / 2 }],
    stats: (p) => { const v = p.r ** 3 * 2; return { cost: r2(1 + v * 4), mass: 8 + v * 55, hp: Math.round(50 + v * 200) }; },
  },
  // ---------------------------------------------------------------- 可動（関節）
  hinge: {
    name: 'ヒンジ', cat: 'joint', kind: 'joint', jt: 'rev', axis: [1, 0, 0], desc: 'ひじ・ひざ・肩のように曲がる関節。光る線が軸（R/T で向きを変える）。下半分が土台、上半分の先についた物が動く',
    P: { size: [0.3, 1.5, 0.05, 1, '大きさ', '倍'] },
    box: (p) => [0.45 * p.size, 0.4 * p.size, 0.45 * p.size],
    nodes: (p) => ({ base: { c: [0, -0.2 * p.size, 0], h: [0.45 * p.size, 0.2 * p.size, 0.45 * p.size] }, top: { c: [0, 0.2 * p.size, 0], h: [0.45 * p.size, 0.2 * p.size, 0.45 * p.size] } }),
    col: (p) => [box(0.45 * p.size, 0.18 * p.size, 0.45 * p.size, [0, -0.2 * p.size, 0]), box(0.4 * p.size, 0.18 * p.size, 0.4 * p.size, [0, 0.2 * p.size, 0], { n: 'top' })],
    stats: (p) => ({ cost: r2(3 + 3 * p.size), mass: 18 * p.size ** 2, hp: Math.round(170 * (0.4 + 0.6 * p.size)) }),
    keys: JOINT_KEYS, O: { mode: 'hold', speed: 1, power: 1, min: -90, max: 90, phase: 0 },
  },
  turntable: {
    name: '回転台', cat: 'joint', kind: 'joint', jt: 'rev', axis: [0, 1, 0], desc: '面の向きを軸にまわる台。腰や首に（「照準に向く」にすると狙った方を向く）',
    P: { size: [0.3, 1.5, 0.05, 1, '大きさ', '倍'] },
    box: (p) => [0.5 * p.size, 0.25 * p.size, 0.5 * p.size],
    nodes: (p) => ({ base: { c: [0, -0.125 * p.size, 0], h: [0.5 * p.size, 0.125 * p.size, 0.5 * p.size] }, top: { c: [0, 0.125 * p.size, 0], h: [0.5 * p.size, 0.125 * p.size, 0.5 * p.size] } }),
    col: (p) => [{ s: 'cyl', r: 0.5 * p.size, hh: 0.11 * p.size, p: [0, -0.125 * p.size, 0] }, { s: 'cyl', r: 0.45 * p.size, hh: 0.11 * p.size, p: [0, 0.125 * p.size, 0], n: 'top' }],
    stats: (p) => ({ cost: r2(3 + 3 * p.size), mass: 18 * p.size ** 2, hp: Math.round(170 * (0.4 + 0.6 * p.size)) }),
    keys: JOINT_KEYS, O: { mode: 'hold', speed: 1, power: 1, min: -180, max: 180, phase: 0 },
  },
  piston: {
    name: 'ピストン', cat: 'joint', kind: 'joint', jt: 'pri', axis: [0, 1, 0], desc: '面の向きにのび縮みする',
    P: { stroke: [0.25, 3, 0.25, 1, 'のびる長さ'] },
    box: () => [0.35, 0.5, 0.35],
    nodes: () => ({ base: { c: [0, -0.25, 0], h: [0.35, 0.25, 0.35] }, top: { c: [0, 0.35, 0], h: [0.35, 0.15, 0.35] } }),
    col: () => [box(0.33, 0.24, 0.33, [0, -0.25, 0]), box(0.35, 0.1, 0.35, [0, 0.4, 0], { n: 'top' }), { s: 'cyl', r: 0.12, hh: 0.2, p: [0, 0.15, 0], n: 'top' }],
    stats: (p) => ({ cost: r2(5 + p.stroke * 1.5), mass: 15 + p.stroke * 4, hp: 150 }),
    keys: [{ k: 'plus', label: 'のばす', def: 'KeyF' }, { k: 'minus', label: 'ちぢめる', def: 'KeyG' }], O: { mode: 'servo', speed: 1, power: 1 },
  },
  // ---------------------------------------------------------------- 足まわり
  wheel: {
    name: 'タイヤ', cat: 'move', kind: 'wheel', desc: '横の面につける。前後キーで走り、左右キーで曲がる（前後のタイヤは向きも変わる）',
    P: { r: [0.25, 1.5, 0.05, 0.5, '半径'], w: [0.15, 1, 0.05, 0.35, '幅'] },
    box: (p) => [p.r, p.w / 2 + 0.06, p.r],
    nodes: (p) => ({ base: { c: [0, -p.w / 2 - 0.03, 0], h: [0.18, 0.03, 0.18] } }),
    col: (p) => [box(0.18, 0.03, 0.18, [0, -p.w / 2 - 0.03, 0]), { s: 'cyl', r: p.r, hh: p.w / 2, p: [0, 0.03, 0], sensor: true }],
    stats: (p) => ({ cost: r2(2 + p.r * p.w * 8), mass: 6 + p.r * p.r * p.w * 60, hp: Math.round(60 + p.r * p.w * 260) }),
    keys: DRIVE_KEYS, O: { speed: 1, power: 1, inv: false, steer: true },
  },
  tread: {
    name: 'キャタピラ', cat: 'move', kind: 'tread', desc: '横の面につける。地面をしっかりつかむ。長さを変えられる',
    P: { l: [1, 6, 0.5, 2, '長さ'], hgt: [0.5, 1.5, 0.25, 0.75, '高さ'] },
    box: (p) => [p.hgt / 2, 0.25, p.l / 2],
    col: (p) => [box(p.hgt / 2, 0.24, p.l / 2, [0, 0, 0], { fric: 0.05 })],
    stats: (p) => ({ cost: r2(3 + p.l * 2), mass: 20 + p.l * 22, hp: Math.round(90 + p.l * 70) }),
    keys: DRIVE_KEYS, O: { speed: 1, power: 1, inv: false },
  },
  leg: {
    name: '脚', cat: 'move', kind: 'leg', desc: 'つけるだけで歩く脚。下か横の面につける。段差に強い。「人型」はひざが前に曲がり、足が真下に来る（モビルスーツに）',
    P: { len: [1, 4, 0.25, 1.5, '長さ'], th: [0.6, 2, 0.1, 1, '太さ', '倍'] },
    S: { style: [['bird', '逆関節'], ['human', '人型']] },
    box: (p) => [0.3 * p.th, 0.2, 0.3 * p.th],
    col: (p) => [box(0.3 * p.th, 0.2, 0.3 * p.th), { s: 'cyl', r: 0.16 * p.th, hh: p.len * 0.42, p: [0, p.len * 0.5, 0], sensor: true }],
    stats: (p) => ({ cost: r2(5 + p.len * 2 * (0.6 + 0.4 * p.th)), mass: 22 + p.len * 10 * p.th, hp: Math.round((110 + p.len * 30) * (0.5 + 0.5 * p.th)) }),
    keys: DRIVE_KEYS, O: { speed: 1, power: 1 },
  },
  hover: {
    name: 'ホバー', cat: 'move', kind: 'hover', desc: '下の面につけると浮かんで滑るように走る',
    box: () => [0.45, 0.15, 0.45], col: () => [box(0.45, 0.15, 0.45)],
    stats: () => ({ cost: 6, mass: 12, hp: 80 }),
    keys: DRIVE_KEYS, O: { speed: 1, power: 1, height: 1.2 },
  },
  // ---------------------------------------------------------------- 飛行
  thruster: {
    name: 'スラスター', cat: 'fly', kind: 'thruster', desc: '噴射口と反対の向きに押す。下につけてジャンプ、後ろにつけてダッシュ',
    P: { size: [0.5, 2, 0.25, 1, '大きさ'] },
    box: (p) => [0.3 * p.size, 0.45 * p.size, 0.3 * p.size], col: (p) => [{ s: 'cyl', r: 0.3 * p.size, hh: 0.45 * p.size }],
    stats: (p) => ({ cost: r2(4 * p.size), mass: 8 * p.size, hp: Math.round(70 * p.size) }),
    keys: [{ k: 'on', label: '噴射', def: 'Space' }], O: { power: 1, always: false },
  },
  prop: {
    name: 'プロペラ', cat: 'fly', kind: 'prop', desc: '面の外の向きへ引っぱる。上につけるとヘリ',
    P: { r: [0.4, 2.5, 0.1, 1, '半径'] },
    box: (p) => [p.r, 0.2, p.r], col: (p) => [{ s: 'cyl', r: 0.2, hh: 0.2 }, { s: 'cyl', r: p.r, hh: 0.05, p: [0, 0.12, 0], sensor: true }],
    stats: (p) => ({ cost: r2(3 + p.r * 2.5), mass: 6 + p.r * 5, hp: Math.round(60 + p.r * 20) }),
    keys: [{ k: 'on', label: '回す', def: 'Space' }], O: { power: 1, always: false },
  },
  wing: {
    name: '翼', cat: 'fly', kind: 'wing', desc: '速く進むと揚力が出る。横の面につける（上につけると尾翼）',
    P: { span: [0.5, 6, 0.25, 2, '長さ'], chord: [0.5, 3, 0.25, 1, '幅'] },
    box: (p) => [0.06, p.span / 2, p.chord / 2], col: (p) => [box(0.06, p.span / 2, p.chord / 2)],
    stats: (p) => { const a = p.span * p.chord; return { cost: r2(1 + a), mass: 3 + a * 5, hp: Math.round(30 + a * 25) }; },
  },
  flap: {
    name: '可動翼', cat: 'fly', kind: 'wing', flap: true, desc: 'キーで角度が変わる翼。飛行機の操縦に',
    P: { span: [0.5, 4, 0.25, 1, '長さ'], chord: [0.25, 2, 0.25, 0.75, '幅'] },
    box: (p) => [0.06, p.span / 2, p.chord / 2], col: (p) => [box(0.06, p.span / 2, p.chord / 2)],
    stats: (p) => { const a = p.span * p.chord; return { cost: r2(2 + a), mass: 3 + a * 5, hp: Math.round(30 + a * 25) }; },
    keys: [{ k: 'plus', label: '上げる', def: 'KeyW' }, { k: 'minus', label: '下げる', def: 'KeyS' }], O: { angle: 25, inv: false },
  },
  gyro: {
    name: 'ジャイロ', cat: 'fly', kind: 'gyro', desc: 'マシンを水平に保とうとする。左右キーで向きを変えられる。「照準の方へ体を向ける」で、狙った方へ自動で向く（人型に）',
    box: () => [0.4, 0.3, 0.4], col: () => [box(0.4, 0.3, 0.4)],
    stats: () => ({ cost: 5, mass: 14, hp: 70 }),
    keys: [{ k: 'left', label: '左を向く', def: 'KeyA' }, { k: 'right', label: '右を向く', def: 'KeyD' }], O: { power: 1, face: false },
  },
  // ---------------------------------------------------------------- 武器（砲塔は照準へ向く・固定はついた向き +Z へ）
  t_mg: { name: '砲塔マシンガン', cat: 'weapon', kind: 'weapon', w: 'mg', turret: true, desc: '照準へ向いて連射',
    box: () => [0.42, 0.35, 0.42], col: () => [box(0.42, 0.35, 0.42)], stats: () => ({ cost: 7, mass: 16, hp: 90 }), keys: FIRE_KEY, muzzle: [0, 0.18, 0.75] },
  t_cannon: { name: '砲塔キャノン', cat: 'weapon', kind: 'weapon', w: 'cannon', turret: true, desc: '照準へ向いて重い砲弾。爆発する',
    box: () => [0.55, 0.42, 0.55], col: () => [box(0.55, 0.42, 0.55)], stats: () => ({ cost: 12, mass: 34, hp: 150 }), keys: FIRE_KEY, muzzle: [0, 0.2, 1.3] },
  t_laser: { name: '砲塔レーザー', cat: 'weapon', kind: 'weapon', w: 'laser', turret: true, desc: '照準へ一瞬で届くビーム',
    box: () => [0.42, 0.38, 0.42], col: () => [box(0.42, 0.38, 0.42)], stats: () => ({ cost: 11, mass: 18, hp: 90 }), keys: FIRE_KEY, muzzle: [0, 0.2, 0.9] },
  t_missile: { name: 'ミサイルポッド', cat: 'weapon', kind: 'weapon', w: 'missile', turret: true, desc: '照準の近くの敵を追いかける',
    box: () => [0.5, 0.4, 0.5], col: () => [box(0.5, 0.4, 0.5)], stats: () => ({ cost: 12, mass: 24, hp: 110 }), keys: FIRE_KEY, muzzle: [0, 0.3, 0.5] },
  f_mg: { name: '固定ガン', cat: 'weapon', kind: 'weapon', w: 'mg', desc: 'ついた向きにまっすぐ連射',
    box: () => [0.22, 0.22, 0.6], col: () => [box(0.22, 0.22, 0.6)], stats: () => ({ cost: 4, mass: 9, hp: 70 }), keys: FIRE_KEY, muzzle: [0, 0, 0.65] },
  f_beam: { name: 'ビームライフル', cat: 'weapon', kind: 'weapon', w: 'beam', desc: 'ついた向きに一瞬で届くビーム。腕や「照準に向く」関節の先に',
    box: () => [0.16, 0.22, 0.85], col: () => [box(0.16, 0.22, 0.85)], stats: () => ({ cost: 10, mass: 14, hp: 90 }), keys: FIRE_KEY, muzzle: [0, 0.04, 0.9] },
  saber: { name: 'ビームサーベル', cat: 'weapon', kind: 'weapon', w: 'saber', desc: 'キーを押す間、光の刃が出る。ふれた敵のパーツを焼き切る',
    P: { len: [0.8, 3, 0.1, 1.6, '刃の長さ'] },
    box: () => [0.09, 0.09, 0.22], col: () => [box(0.09, 0.09, 0.22)],
    stats: (p) => ({ cost: r2(6 + p.len * 2), mass: 5, hp: 70 }), keys: FIRE_KEY, O: { always: false } },
  f_cannon: { name: '固定キャノン', cat: 'weapon', kind: 'weapon', w: 'cannon', desc: 'ついた向きに重い砲弾',
    box: () => [0.32, 0.32, 0.9], col: () => [box(0.32, 0.32, 0.9)], stats: () => ({ cost: 8, mass: 26, hp: 130 }), keys: FIRE_KEY, muzzle: [0, 0, 0.95] },
  rocket: { name: 'ロケットランチャー', cat: 'weapon', kind: 'weapon', w: 'rocket', desc: 'ついた向きにロケット弾',
    box: () => [0.35, 0.3, 0.6], col: () => [box(0.35, 0.3, 0.6)], stats: () => ({ cost: 8, mass: 18, hp: 100 }), keys: FIRE_KEY, muzzle: [0, 0, 0.65] },
  flamer: { name: '火炎放射器', cat: 'weapon', kind: 'weapon', w: 'flamer', desc: '近くを焼きはらう',
    box: () => [0.25, 0.25, 0.55], col: () => [box(0.25, 0.25, 0.55)], stats: () => ({ cost: 7, mass: 12, hp: 90 }), keys: FIRE_KEY, muzzle: [0, 0, 0.6] },
  drill: { name: 'ドリル', cat: 'weapon', kind: 'weapon', w: 'drill', desc: '先に当てた敵のパーツをけずる（つっこんで使う）',
    P: { len: [0.5, 2.5, 0.25, 1, '長さ'] },
    box: (p) => [0.3, 0.3, p.len / 2], col: (p) => [box(0.3, 0.3, p.len / 2)],
    stats: (p) => ({ cost: r2(5 + p.len * 2), mass: 14 + p.len * 8, hp: Math.round(120 + p.len * 40) }), keys: FIRE_KEY, O: { always: true } },
  saw: { name: '丸ノコ', cat: 'weapon', kind: 'weapon', w: 'saw', desc: '回る刃。ふれた敵のパーツをけずる',
    P: { r: [0.3, 1.5, 0.1, 0.6, '半径'] },
    box: (p) => [0.12, p.r, p.r], col: (p) => [{ s: 'cyl', r: p.r, hh: 0.05, q: ROT_Z90 }],
    stats: (p) => ({ cost: r2(4 + p.r * 4), mass: 8 + p.r * 10, hp: Math.round(90 + p.r * 60) }), keys: FIRE_KEY, O: { always: true } },
  // ---------------------------------------------------------------- 補助
  shield: { name: 'シールド発生器', cat: 'util', kind: 'shield', desc: '生きている間、受けるダメージを 3 割へらす（2 つで 4.5 割まで）',
    box: () => [0.4, 0.4, 0.4], col: () => [box(0.4, 0.4, 0.4)], stats: () => ({ cost: 10, mass: 20, hp: 110 }) },
  repair: { name: '修理ユニット', cat: 'util', kind: 'repair', desc: 'こわれかけのパーツを少しずつ直す（なくなったパーツは戻らない）',
    box: () => [0.4, 0.3, 0.4], col: () => [box(0.4, 0.3, 0.4)], stats: () => ({ cost: 9, mass: 16, hp: 100 }) },
  // ---------------------------------------------------------------- 飾り
  light: { name: 'ライト', cat: 'deco', kind: 'struct', desc: '光るランプ', P: { r: [0.1, 0.6, 0.05, 0.2, '大きさ'] },
    box: (p) => [p.r, p.r / 2, p.r], col: (p) => [box(p.r, p.r / 2, p.r)], stats: () => ({ cost: 0.5, mass: 1, hp: 20 }) },
  antenna: { name: 'アンテナ', cat: 'deco', kind: 'struct', desc: '細い棒', P: { l: [0.3, 3, 0.1, 1, '長さ'] },
    box: (p) => [0.04, p.l / 2, 0.04], col: (p) => [box(0.04, p.l / 2, 0.04)], stats: () => ({ cost: 0.3, mass: 0.5, hp: 15 }) },
  canopy: { name: 'キャノピー', cat: 'deco', kind: 'struct', desc: 'ガラスの操縦席', P: { r: [0.3, 1.5, 0.1, 0.5, '大きさ'] },
    box: (p) => [p.r * 0.8, p.r * 0.5, p.r * 1.2], col: (p) => [box(p.r * 0.75, p.r * 0.45, p.r * 1.1)], stats: () => ({ cost: 1, mass: 4, hp: 40 }) },
};
for (const [id, d] of Object.entries(PARTS)) d.id = id;

// 値の決まった設定を入れる
export function paramsOf(part) {
  const d = PARTS[part.t], o = {};
  for (const [k, v] of Object.entries(d.P || {})) { const x = part.p && Number.isFinite(part.p[k]) ? part.p[k] : v[3]; o[k] = Math.min(v[1], Math.max(v[0], x)); }
  for (const [k, v] of Object.entries(d.S || {})) { const x = part.p && part.p[k]; o[k] = v.some((e) => e[0] === x) ? x : v[0][0]; }
  return o;
}
export function optsOf(part) {
  const d = PARTS[part.t];
  return { ...(d.O || {}), ...(part.o || {}) };
}
export function keysOf(part) {
  const d = PARTS[part.t], o = {};
  for (const k of d.keys || []) o[k.k] = part.k && typeof part.k[k.k] === 'string' ? part.k[k.k] : k.def;
  return o;
}
export const statsOf = (part) => PARTS[part.t].stats(paramsOf(part));

// キーの表示名
export function keyName(code) {
  if (!code) return 'なし';
  if (code === 'Mouse0') return '左クリック';
  if (code === 'Mouse2') return '右クリック';
  if (code === 'Mouse1') return 'ホイール押し';
  if (code === 'Space') return 'スペース';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Arrow')) return { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[code];
  return { ShiftLeft: '左Shift', ShiftRight: '右Shift', ControlLeft: '左Ctrl', ControlRight: '右Ctrl', AltLeft: '左Alt', Tab: 'Tab', CapsLock: 'CapsLock', Enter: 'Enter' }[code] || code;
}

// 色（塗装）
export const PAINT = ['#c8ccd4', '#6c727c', '#2f343c', '#1b1e24', '#c23a32', '#e07a28', '#e6c03a', '#5a8f3c', '#2f6f6a', '#2d5fae', '#28366e', '#6d3f9a', '#b8a27a', '#7a5a3a', '#e9e4da', '#d24f8a'];

// 設計図のかたち: { v:1, name, parts:[{ t, x:[x,y,z], q:[x,y,z,w], c(色), p(数値), o(設定), k(キー) }] }
export function newBlueprint(name = '新しいマシン') {
  return { v: 1, name, parts: [{ t: 'core', x: [0, 0.5, 0], q: [0, 0, 0, 1], c: 1 }] };
}
export function cleanBlueprint(bp) {
  if (!bp || typeof bp !== 'object' || !Array.isArray(bp.parts)) return null;
  const num = (x, d = 0) => (Number.isFinite(x) ? x : d);
  const parts = [];
  let core = 0;
  for (const p of bp.parts.slice(0, 600)) {
    if (!p || !PARTS[p.t]) continue;
    if (p.t === 'core' && core++) continue;
    const x = Array.isArray(p.x) ? p.x.slice(0, 3).map((v) => Math.max(-30, Math.min(30, num(v)))) : [0, 0, 0];
    let q = Array.isArray(p.q) && p.q.length === 4 ? p.q.map((v) => num(v)) : [0, 0, 0, 1];
    q = q4.norm(q);
    const o = { t: p.t, x, q, c: Math.max(0, Math.min(PAINT.length - 1, num(p.c, 0) | 0)) };
    if (p.p && typeof p.p === 'object') { o.p = {}; for (const k of Object.keys(PARTS[p.t].P || {}).concat(Object.keys(PARTS[p.t].S || {}))) if (k in p.p) o.p[k] = p.p[k]; o.p = paramsOf(o); }
    if (p.o && typeof p.o === 'object') { o.o = {}; for (const k of Object.keys(PARTS[p.t].O || {})) if (k in p.o && ['number', 'boolean', 'string'].includes(typeof p.o[k])) o.o[k] = p.o[k]; }
    if (p.k && typeof p.k === 'object') { o.k = {}; for (const k of PARTS[p.t].keys || []) if (typeof p.k[k.k] === 'string') o.k[k.k] = p.k[k.k].slice(0, 20); }
    parts.push(o);
  }
  if (!core) parts.unshift({ t: 'core', x: [0, 0.5, 0], q: [0, 0, 0, 1], c: 1 });
  return { v: 1, name: String(bp.name || 'マシン').replace(/[\u0000-\u001f<>&"'`]/g, '').slice(0, 24) || 'マシン', parts };
}
export function costOf(bp) { return bp.parts.reduce((a, p) => a + statsOf(p).cost, 0); }

// 当たり判定の箱（くっつき判定用）: マシン空間の { c, h, q }
export function nodesOf(part) {
  const d = PARTS[part.t], p = paramsOf(part);
  const T = (n) => ({ c: [part.x[0] + q4.rot(part.q, n.c)[0], part.x[1] + q4.rot(part.q, n.c)[1], part.x[2] + q4.rot(part.q, n.c)[2]], h: n.h, q: part.q });
  if (d.nodes) { const n = d.nodes(p); return { base: T(n.base), top: n.top ? T(n.top) : null }; }
  return { base: T({ c: [0, 0, 0], h: d.box(p) }), top: null };
}
export { ROT_Z90, ROT_X90 };
