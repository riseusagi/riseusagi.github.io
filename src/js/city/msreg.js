// MS の登録（修理の店で保存し、スマホから呼ぶ）。保存するのは機体の種類だけ: CS.ms = [{ k, n }]（n 1: 店で売れない機体。タダで出した物・ほかの人の物）
import { MS_INFO } from './msmodel.js';

const ETC = { gm: 'ジム', raf: 'ラフレシア', f91: 'F91' };
export const MECH_NAME = (k) => (MS_INFO[k] ? MS_INFO[k].name : ETC[k]);
export const mechKey = (m) => (m.isMs ? m.msk : m.isF91 ? 'f91' : m.isRaf ? 'raf' : 'gm');
export const mechH = (m) => (m.isRaf ? 37 : m.height || 18);
export const cleanMsList = (L) => (Array.isArray(L) ? L.filter((o) => o && typeof o.k === 'string' && (Object.hasOwn(MS_INFO, o.k) || Object.hasOwn(ETC, o.k))).slice(0, 12).map((o) => (o.n ? { k: o.k, n: 1 } : { k: o.k })) : []);
