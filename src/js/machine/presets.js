// マシンバトル: 最初から入っているマシン（ガレージの見本・CPU が使う）
import { q4 } from './m3.js';
import { cleanBlueprint } from './partdefs.js';

const I = [0, 0, 0, 1];
const L = q4.axis([0, 0, 1], -Math.PI / 2);  // +Y を左（+X）へ
const Rr = q4.axis([0, 0, 1], Math.PI / 2);  // +Y を右（-X）へ
const DN = q4.axis([1, 0, 0], Math.PI);      // +Y を下へ
const BK = q4.axis([1, 0, 0], -Math.PI / 2); // +Y を後ろ（-Z）へ
const FW = q4.axis([1, 0, 0], Math.PI / 2);  // +Y を前（+Z）へ
const DZ = q4.axis([0, 0, 1], Math.PI);      // +Y を下へ（前は前のまま。人型の脚のひざを前に）
const P = (t, x, q = I, extra = {}) => ({ t, x, q, ...extra });
const blk = (x, w, h, d, c = 0, t = 'block') => P(t, x, I, { p: { w, h, d }, c });
const wheels = (zs, xHalf, y, r = 0.5, w = 0.35, c = 3) => zs.flatMap((z) => [P('wheel', [xHalf + w / 2 + 0.06, y, z], L, { p: { r, w }, c }), P('wheel', [-xHalf - w / 2 - 0.06, y, z], Rr, { p: { r, w }, c })]);

function scout() {
  return { name: 'スカウト', parts: [
    P('core', [0, 0.9, 0], I, { c: 9 }),
    blk([0, 0.9, 1.25], 1.5, 0.75, 1.5, 9), blk([0, 0.9, -1.25], 1.5, 0.75, 1.5, 9),
    blk([0, 0.9, 0.0], 1.5, 0.5, 1, 1, 'frame'),
    P('wedge', [0, 1.6, 1.25], I, { p: { w: 1.5, h: 0.5, d: 1.5 }, c: 9 }),
    P('panel', [0, 1.4, -1.25], I, { p: { w: 1.5, d: 1.5, t: 0.1 }, c: 2 }),
    ...wheels([1.4, -1.4], 0.75, 0.55, 0.55, 0.35),
    P('t_mg', [0, 1.75, -1.25], I, { c: 2 }),
    P('light', [0.5, 0.9, 2.05], FW, { p: { r: 0.15 }, c: 6 }), P('light', [-0.5, 0.9, 2.05], FW, { p: { r: 0.15 }, c: 6 }),
    P('antenna', [0.6, 1.95, -1.8], I, { p: { l: 1.4 }, c: 3 }),
  ] };
}
function tank() {
  return { name: 'タンク', parts: [
    P('core', [0, 1.1, 0], I, { c: 7 }),
    blk([0, 1.1, 1.5], 2.5, 1, 2, 7), blk([0, 1.1, -1.5], 2.5, 1, 2, 7), blk([0.75, 1.1, 0], 1, 1, 1, 7), blk([-0.75, 1.1, 0], 1, 1, 1, 7),
    P('wedge', [0, 1.1, 2.75], FW, { p: { w: 2.5, h: 0.5, d: 1 }, c: 7 }),
    P('tread', [1.5, 1.0, 0], L, { p: { l: 5, hgt: 1 }, c: 3 }), P('tread', [-1.5, 1.0, 0], Rr, { p: { l: 5, hgt: 1 }, c: 3 }),
    P('t_cannon', [0, 2.02, 0.3], I, { c: 7 }),
    P('t_mg', [0.8, 1.95, -1.6], I, { c: 2 }),
    P('panel', [0, 1.65, -2.1], I, { p: { w: 2.5, d: 0.75, t: 0.1 }, c: 2 }),
  ] };
}
function hoverMissile() {
  return { name: 'ホバーミサイル', parts: [
    P('core', [0, 0.75, 0], I, { c: 11 }),
    blk([0, 0.75, 1.25], 2, 0.5, 1.5, 11), blk([0, 0.75, -1.25], 2, 0.5, 1.5, 11), blk([0.75, 0.75, 0], 0.5, 0.5, 1, 11), blk([-0.75, 0.75, 0], 0.5, 0.5, 1, 11),
    ...[[0.55, 1.3], [-0.55, 1.3], [0.55, -1.3], [-0.55, -1.3]].map(([x, z]) => P('hover', [x, 0.35, z], DN, { c: 2 })),
    P('t_missile', [0.55, 1.4, -1.2], I, { c: 2 }), P('t_missile', [-0.55, 1.4, -1.2], I, { c: 2 }),
    P('curve', [0, 1.3, 1.25], I, { p: { r: 1.2, a: 90, w: 1.5, t: 0.1 }, c: 11 }),
    P('gyro', [0, 1.55, 0], I, { c: 2 }),
  ] };
}
function walker() {
  return { name: 'ウォーカー', parts: [
    P('core', [0, 2.25, 0], I, { c: 5 }),
    blk([0, 1.75, 0], 2.5, 0.5, 2.5, 5),
    ...[[0.95, 0.95], [-0.95, 0.95], [0.95, -0.95], [-0.95, -0.95]].map(([x, z]) => P('leg', [x, 1.3, z], DN, { p: { len: 1.5 }, c: 2 })),
    P('t_cannon', [0, 3.17, 0], I, { c: 5 }),
    P('f_mg', [0.95, 2.22, 0.9], I, { c: 2 }), P('f_mg', [-0.95, 2.22, 0.9], I, { c: 2 }),
    P('gyro', [0.95, 2.3, -0.8], I, { c: 2 }),
    P('dome', [0, 2.25, 1.05], FW, { p: { r: 0.5 }, c: 5 }),
  ] };
}
// 人型: 人型の脚＋肩の回転台（照準に向く）＋ビームライフル・ビームサーベル。ジャイロで照準の方へ体を向ける
function soldier() {
  const arm = (sx) => {
    const q = sx > 0 ? L : Rr;
    return [
      P('turntable', [sx * 0.64, 3.89, 0], q, { p: { size: 0.6 }, o: { mode: 'aim', min: -80, max: 80 }, c: 4 }),
      blk([sx * 0.98, 3.39, 0], 0.4, 1.4, 0.5, 6),
      blk([sx * 0.98, 4.23, 0], 0.5, 0.3, 0.6, 0),
    ];
  };
  return { name: 'ソルジャー', parts: [
    blk([0, 3, 0], 1.2, 0.5, 0.75, 6),
    P('leg', [0.36, 2.56, 0], DZ, { p: { len: 2.5, th: 1, style: 'human' }, c: 0 }),
    P('leg', [-0.36, 2.56, 0], DZ, { p: { len: 2.5, th: 1, style: 'human' }, c: 0 }),
    P('core', [0, 3.74, 0], I, { c: 0 }),
    blk([0, 3.85, 0.59], 0.8, 0.7, 0.2, 6),
    P('gyro', [0, 4.53, -0.1], I, { o: { power: 1.5, face: true }, c: 4 }),
    blk([0, 5.07, 0.05], 0.5, 0.5, 0.5, 0),
    P('light', [0, 5.12, 0.365], FW, { p: { r: 0.15 }, c: 0 }),
    P('antenna', [0, 5.81, 0.05], I, { p: { l: 1 }, c: 4 }),
    ...arm(1), ...arm(-1),
    P('f_beam', [1.39, 3.04, 0.45], L, { c: 4 }),
    P('saber', [-0.98, 2.61, 0], DZ, { p: { len: 1.6 }, k: { fire: 'KeyF' }, c: 4 }),
  ] };
}
function bulldozer() {
  return { name: 'ブルドーザー', parts: [
    P('core', [0, 1, 0], I, { c: 6 }),
    blk([0, 1, 1.25], 2, 1, 1.5, 6), blk([0, 1, -1.25], 2, 1, 1.5, 6), blk([0.75, 1, 0], 0.5, 1, 1, 6), blk([-0.75, 1, 0], 0.5, 1, 1, 6),
    P('tread', [1.25, 0.9, 0], L, { p: { l: 4, hgt: 1 }, c: 3 }), P('tread', [-1.25, 0.9, 0], Rr, { p: { l: 4, hgt: 1 }, c: 3 }),
    P('saw', [0.6, 1, 2.12], FW, { p: { r: 0.8 }, c: 1 }), P('saw', [-0.6, 1, 2.12], FW, { p: { r: 0.8 }, c: 1 }),
    P('drill', [0, 1, 2.5], I, { p: { len: 1.5 }, c: 1 }),
    P('t_mg', [0, 1.85, -1.2], I, { c: 2 }),
    P('shield', [0, 1.9, 0.3], I, { c: 2 }),
  ] };
}
function sniper() {
  return { name: 'レーザースナイパー', parts: [
    P('core', [0, 0.9, 0], I, { c: 13 }),
    blk([0, 0.9, 1.5], 1.5, 0.75, 2, 13), blk([0, 0.9, -1.5], 1.5, 0.75, 2, 13),
    ...wheels([1.8, -1.8], 0.75, 0.6, 0.6, 0.4),
    P('t_laser', [0.4, 1.66, -1.5], I, { c: 2 }), P('t_laser', [-0.4, 1.66, -1.5], I, { c: 2 }),
    P('repair', [0, 1.6, 1.2], I, { c: 2 }),
    P('pillar', [0, 1.7, 0], I, { p: { l: 0.6, dia: 0.2, shape: 'hex' }, c: 2 }),
  ] };
}
function juggernaut() {
  return { name: 'ジャガーノート', parts: [
    P('core', [0, 1.4, 0], I, { c: 4 }),
    blk([0, 1.4, 1.75], 3, 1.5, 2.5, 3), blk([0, 1.4, -1.75], 3, 1.5, 2.5, 3), blk([1, 1.4, 0], 1, 1.5, 1, 3), blk([-1, 1.4, 0], 1, 1.5, 1, 3),
    P('tread', [1.75, 1.2, 0], L, { p: { l: 6, hgt: 1.5 }, c: 3 }), P('tread', [-1.75, 1.2, 0], Rr, { p: { l: 6, hgt: 1.5 }, c: 3 }),
    P('t_cannon', [0.8, 2.57, 1.4], I, { c: 4 }), P('t_cannon', [-0.8, 2.57, 1.4], I, { c: 4 }),
    P('t_missile', [0, 2.55, -1.5], I, { c: 4 }),
    P('shield', [0.9, 2.55, -1.6], I, { c: 2 }), P('shield', [-0.9, 2.55, -1.6], I, { c: 2 }),
    P('panel', [0, 1.4, 3.05], FW, { p: { w: 3, d: 1.5, t: 0.3 }, c: 3 }),
    P('t_mg', [0, 2.5, 0.2], I, { c: 2 }),
  ] };
}
function plane() {
  return { name: 'プロペラ機', parts: [
    P('core', [0, 0.9, 0], I, { c: 0 }),
    blk([0, 0.9, 1], 1, 1, 1, 0), blk([0, 0.9, -1.25], 1, 1, 1.5, 0), blk([0, 0.9, -2.5], 0.5, 0.5, 1, 0),
    P('prop', [0, 0.9, 1.7], FW, { p: { r: 1.1 }, o: { always: false }, k: { on: 'KeyW' }, c: 2 }),
    P('wing', [1.56, 0.9, 0], L, { p: { span: 2.1, chord: 1.2 }, c: 0 }), P('wing', [-1.56, 0.9, 0], Rr, { p: { span: 2.1, chord: 1.2 }, c: 0 }),
    P('flap', [0.75, 0.9, -2.75], L, { p: { span: 1, chord: 0.5 }, k: { plus: 'KeyS', minus: 'KeyW' }, c: 4 }),
    P('flap', [-0.75, 0.9, -2.75], Rr, { p: { span: 1, chord: 0.5 }, k: { plus: 'KeyS', minus: 'KeyW' }, c: 4 }),
    P('flap', [0, 1.65, -2.75], I, { p: { span: 1, chord: 0.5 }, k: { plus: 'KeyA', minus: 'KeyD' }, c: 4 }),
    ...wheels([0.9], 0.5, 0.45, 0.4, 0.25), P('pillar', [0, 0.45, -2.5], I, { p: { l: 0.4, dia: 0.2 }, c: 3 }),
    P('f_mg', [0.5, 0.62, 1], DN, { c: 2 }),
    P('canopy', [0, 1.62, 0.2], I, { p: { r: 0.5 }, c: 1 }),
  ] };
}

export const PRESETS = [scout, tank, hoverMissile, walker, soldier, bulldozer, sniper, juggernaut, plane].map((f) => cleanBlueprint({ v: 1, ...f() }));
// CPU が使うマシン（飛行機は使わない）と、連戦の順番
export const BOT_MACHINES = PRESETS.filter((b) => b.name !== 'プロペラ機');
export const LADDER = [
  { name: '初陣', bots: ['スカウト'], skill: 0.25, stage: 'arena' },
  { name: '荒野の追跡者', bots: ['スカウト', 'スカウト'], skill: 0.3, stage: 'waste' },
  { name: '鉄の行進', bots: ['ウォーカー', 'ソルジャー'], skill: 0.4, stage: 'factory' },
  { name: '浮遊する狙撃手', bots: ['レーザースナイパー', 'ホバーミサイル'], skill: 0.45, stage: 'sky' },
  { name: '解体屋', bots: ['ブルドーザー', 'スカウト'], skill: 0.5, stage: 'arena' },
  { name: '砲火の谷', bots: ['タンク', 'ホバーミサイル'], skill: 0.55, stage: 'waste' },
  { name: '工場の主', bots: ['タンク', 'ウォーカー', 'スカウト'], skill: 0.65, stage: 'factory' },
  { name: '空の決闘', bots: ['レーザースナイパー', 'レーザースナイパー', 'ホバーミサイル'], skill: 0.7, stage: 'sky' },
  { name: '総力戦', bots: ['タンク', 'ブルドーザー', 'ウォーカー', 'ホバーミサイル'], skill: 0.8, stage: 'arena' },
  { name: '最終兵器', bots: ['ジャガーノート', 'スカウト', 'スカウト'], skill: 0.9, stage: 'factory' },
];
export const presetByName = (n) => PRESETS.find((b) => b.name === n);
