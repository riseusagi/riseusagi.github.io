// MS の登録（修理の店で保存し、スマホから呼ぶ）。保存するのは機体の種類だけ: CS.ms = [{ k, n }]（n 1: 店で売れない機体。タダで出した物・ほかの人の物）
import { MS_INFO } from './msmodel.js';

const ETC = { gm: 'ジム', dom: 'ドム', raf: 'ラフレシア', f91: 'F91' };
export const MECH_NAME = (k) => (MS_INFO[k] ? MS_INFO[k].name : ETC[k]);
export const mechKey = (m) => (m.isMs ? m.msk : m.isF91 ? 'f91' : m.isRaf ? 'raf' : m.isDomP ? 'dom' : 'gm');
export const mechH = (m) => (m.isRaf ? 37 : m.height || 18);
// 登録した MS のリセット（2027-01-02、全員 1 回だけ。全機体）。外した数は S.msGone に控える。リセットのあとに手に入れた機体は消えない
export const resetMs = (S) => { if (S.msR) return 0; const n = (S.ms || []).length; S.ms = []; delete S.rafOld; delete S.rafGone; S.rafR = S.msR = 1; if (n) S.msGone = n; return n; };
// 登録した車・MS に付けた名前（nm、16 文字まで）。なければ元の名前
export const cleanName = (s) => (typeof s === 'string' ? Array.from(s.replace(/[\u0000-\u001f<>&"']/g, '')).slice(0, 16).join('').trim() : '');
export const nameOf = (o, def) => (o && cleanName(o.nm)) || def;
export const cleanMsList = (L) => (Array.isArray(L) ? L.filter((o) => o && typeof o.k === 'string' && (Object.hasOwn(MS_INFO, o.k) || Object.hasOwn(ETC, o.k)) && !(MS_INFO[o.k] || {}).cheat).slice(0, 12).map((o) => { const r = { k: o.k }, nm = cleanName(o.nm); if (o.n) r.n = 1; if (nm) r.nm = nm; return r; }) : []);
