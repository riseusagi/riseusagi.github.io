// MS の登録（修理の店で保存し、スマホから呼ぶ）。保存するのは機体の種類だけ: CS.ms = [{ k, n }]（n 1: 店で売れない機体。タダで出した物・ほかの人の物）
import { MS_INFO } from './msmodel.js';

const ETC = { gm: 'ジム', dom: 'ドム', raf: 'ラフレシア', f91: 'F91' };
export const MECH_NAME = (k) => (MS_INFO[k] ? MS_INFO[k].name : ETC[k]);
export const mechKey = (m) => (m.isMs ? m.msk : m.isF91 ? 'f91' : m.isRaf ? 'raf' : m.isDomP ? 'dom' : 'gm');
export const mechH = (m) => (m.isRaf ? 37 : m.height || 18);
// 一時無効にしていたラフレシアの登録を戻す（2027-01-01）。S.rafOld: 無効にした数。12 機の上限に入らない分は残しておき、空きができたら戻す
// 元の登録が売れる物だったかは残っていないので、売れない機体（n: 1）として戻す
export const backRaf = (S) => { let n = 0; if (!(S.rafOld > 0)) return n; const L = S.ms ||= []; while (S.rafOld > 0 && L.length < 12) { L.push({ k: 'raf', n: 1 }); S.rafOld--; n++; } if (!(S.rafOld > 0)) delete S.rafOld; return n; };
export const cleanMsList = (L) => (Array.isArray(L) ? L.filter((o) => o && typeof o.k === 'string' && (Object.hasOwn(MS_INFO, o.k) || Object.hasOwn(ETC, o.k)) && !(MS_INFO[o.k] || {}).cheat).slice(0, 12).map((o) => (o.n ? { k: o.k, n: 1 } : { k: o.k })) : []);
