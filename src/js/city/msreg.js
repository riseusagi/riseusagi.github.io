// MS の登録（修理の店で保存し、スマホから呼ぶ）。保存するのは機体の種類だけ: CS.ms = [{ k, n }]（n 1: 店で売れない機体。タダで出した物・ほかの人の物）
import { MS_INFO } from './msmodel.js';

const ETC = { gm: 'ジム', raf: 'ラフレシア', f91: 'F91' };
export const MECH_NAME = (k) => (MS_INFO[k] ? MS_INFO[k].name : ETC[k]);
export const mechKey = (m) => (m.isMs ? m.msk : m.isF91 ? 'f91' : m.isRaf ? 'raf' : 'gm');
export const mechH = (m) => (m.isRaf ? 37 : m.height || 18);
// ラフレシアは v: 2 の印がある物だけ有効（2027-01-01: 最後の敵が弱かったころに手に入れた分は無効にした）
export const RAF_V = 2;
export const regOf = (k) => (k === 'raf' ? { k, v: RAF_V } : { k });
export const cleanMsList = (L) => (Array.isArray(L) ? L.filter((o) => o && typeof o.k === 'string' && (Object.hasOwn(MS_INFO, o.k) || Object.hasOwn(ETC, o.k)) && !(MS_INFO[o.k] || {}).cheat && (o.k !== 'raf' || o.v === RAF_V)).slice(0, 12).map((o) => (o.n ? { ...regOf(o.k), n: 1 } : regOf(o.k))) : []);
