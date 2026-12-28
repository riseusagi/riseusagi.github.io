// 実績: 遊んでいるあいだの出来事を数え（CS.st）、目標に届いたら知らせてお金とスケボーの絵柄を渡す（CS.ach に達成した印）。
// 0.5 秒に 1 回だけ、今の状態を見て数える（毎フレームは何もしない）。画面はスマホの「実績」タブ
import { heightAt, waterAt } from './world.js';
import { WHEEL_EMOTES as EMOTES, EMOTE_N } from './emotes.js';
import { DECKS, drawDeck } from './skate.js';

const n = (o) => (o ? Object.keys(o).length : 0);
// [番号の名前, 名前, 説明, 目標, 今の値, 賞金, 絵柄（DECKS の番号）, 隠し]
const A = (id, cat, name, desc, need, val, pay, deck = 0, secret = false, unit = '') => ({ id, cat, name, desc, need, val, pay, deck, secret, unit });
export const ACH = [
  A('job1', '仕事とお金', '初仕事', '仕事を 1 回終える', 1, (S, C) => C.jobs, 300),
  A('job10', '仕事とお金', '働き者', '仕事を 10 回終える', 10, (S, C) => C.jobs, 1500),
  A('job50', '仕事とお金', '街の仕事人', '仕事を 50 回終える', 50, (S, C) => C.jobs, 8000, 6),
  A('earn1', '仕事とお金', '稼ぎはじめ', '仕事や釣りなどで合計 ¥10,000 稼ぐ', 10000, (S) => S.earn, 500, 0, false, '¥'),
  A('earn2', '仕事とお金', '大金持ち', '仕事や釣りなどで合計 ¥300,000 稼ぐ', 300000, (S) => S.earn, 10000, 0, false, '¥'),
  A('car5', '乗り物', '試乗会', '違う乗り物に 5 種類乗る', 5, (S) => n(S.rode), 500),
  A('car20', '乗り物', '乗り物通', '違う乗り物に 20 種類乗る', 20, (S) => n(S.rode), 5000),
  A('sp200', '乗り物', '風になる', '乗り物で時速 200km を出す', 200, (S) => S.kmh, 1000, 0, false, 'km/h'),
  A('sp300', '乗り物', '限界の向こう', '陸の乗り物で時速 300km を出す', 300, (S) => S.kmh, 4000, 5, false, 'km/h'),
  A('jump', '乗り物', '空飛ぶ車', '車で 2 秒以上空中にいる', 2, (S) => S.carAir, 1500, 0, false, '秒'),
  A('drive', '乗り物', '長距離ドライバー', '乗り物で合計 50km 走る', 50, (S) => (S.drive || 0) / 1000, 3000, 0, false, 'km'),
  A('mod', '乗り物', '自分だけの一台', '改造した車に乗る', 1, (S) => S.mod, 500),
  A('heli', '乗り物', '上から見る街', '空の乗り物で高さ 300m まで上がる', 300, (S) => S.alt, 1500, 0, false, 'm'),
  A('train', '街めぐり', '出発進行', '電車に乗る', 1, (S) => S.train, 300),
  A('plane', '街めぐり', '空の旅', '旅客機に乗る', 1, (S) => S.plane, 800),
  A('walk', '街めぐり', '散歩好き', '合計 5km 歩く', 5, (S) => (S.walk || 0) / 1000, 1500, 0, false, 'km'),
  A('roof', '街めぐり', '高い所が好き', '自分の足で、地面から 60m の高さに立つ', 60, (S) => S.high, 1500, 0, false, 'm'),
  A('chute', '街めぐり', 'ふわり', 'パラシュートを開く', 1, (S) => S.chute, 500),
  A('swim', '街めぐり', '泳ぎの達人', '合計 500m 泳ぐ', 500, (S) => S.swim, 1200, 2, false, 'm'),
  A('deep', '街めぐり', '海の底へ', '水深 15m まで潜る', 15, (S) => S.deep, 1500, 0, false, 'm'),
  A('fish1', '街めぐり', '最初の一匹', '魚を釣る', 1, (S, C) => C.fish && C.fish.n, 300),
  A('fish10', '街めぐり', '釣り名人', '魚を 10 種類釣る', 10, (S, C) => C.fish && n(C.fish.best), 5000),
  A('star3', '警察', 'お尋ね者', '手配度を ★3 にする', 3, (S) => S.star, 500, 0, false, '★'),
  A('esc3', '警察', '逃げるが勝ち', '★3 以上から逃げきる', 1, (S) => S.esc3, 2500),
  A('esc5', '警察', '伝説の逃亡者', '★5 から逃げきる', 1, (S) => S.esc5, 10000, 3),
  A('em1', '動作と仲間', 'ごあいさつ', '動作のホイールから手を振る', 1, (S) => S.em && S.em.wave, 200),
  A('emAll', '動作と仲間', '表現者', `動作を全部（${EMOTES.length} 種類）使う`, EMOTES.length, (S) => n(S.em), 1500, 4),
  A('net', '動作と仲間', '一緒に遊ぼう', 'オンラインで友達と同じ街に入る', 1, (S) => S.net, 1000),
  A('dance', '動作と仲間', '息ぴったり', 'オンラインで、近くの友達と同時に踊る', 1, (S) => S.dance, 2000),
  A('photo', '動作と仲間', 'はい、チーズ', '記念写真を撮る', 1, (S) => S.photo, 300),
  A('glide', '山と空', '鳥になる', 'ハンググライダーで続けて 1km 飛ぶ', 1000, (S) => S.glide, 2500, 0, false, 'm'),
  A('snow', '山と空', '雪山の人', '雪の上を合計 3km 滑る', 3, (S) => (S.snowM || 0) / 1000, 2500, 0, false, 'km'),
  A('bflip', '山と空', '空中一回転', 'スキーかスノーボードで宙返りを決める', 1, (S) => S.tr && ((S.tr['バックフリップ'] || 0) + (S.tr['フロントフリップ'] || 0)), 1500),
  A('sk1', 'スケボー', '初オーリー', 'スケボーで技を 1 つ決める', 1, (S) => S.trN, 300, 1),
  A('skKind', 'スケボー', '技の引き出し', '技を 8 種類決める', 8, (S) => n(S.tr), 2000),
  A('sk500', 'スケボー', '見せ場', '1 回のコンボで 1,000 点を取る', 1000, (S) => S.skBest, 1000, 0, false, '点'),
  A('sk3000', 'スケボー', '街のスター', '1 回のコンボで 5,000 点を取る', 5000, (S) => S.skBest, 4000, 0, false, '点'),
  A('sk10000', 'スケボー', '重力知らず', '1 回のコンボで 20,000 点を取る', 20000, (S) => S.skBest, 12000, 0, false, '点'),
  A('grind', 'スケボー', '滑りっぱなし', '1 回のグラインドで 15m 滑る', 15, (S) => S.grind, 1500, 0, false, 'm'),
  A('s1', '？？？', '隠された翼', '隠してある乗り物に乗る', 1, (S) => S.hid, 5000, 0, true),
  A('s2', '？？？', '巨人の目線', 'モビルスーツに乗る', 1, (S) => S.ms, 5000, 0, true),
];
const DANCE = new Set(['step', 'robot', 'groove'].map((k) => EMOTE_N[k]));
const HID = new Set(['ufo', 'jet']);

export class Achieve {
  constructor(GM) {
    this.GM = GM; this.t = 1; this.lx = null; this.lv = 0; this.queue = []; this.qT = 0; this.fly = 0;
    const CS = GM.CS; CS.st ||= {}; CS.ach ||= {}; GM.stat = CS.st;
    this.first = !CS.achV; // 前から遊んでいる人: 初回はまとめて知らせる
  }
  max(k, v) { const S = this.GM.stat; if (v > (S[k] || 0)) S[k] = Math.round(v * 10) / 10; }
  addTo(k, v) { const S = this.GM.stat; S[k] = Math.round(((S[k] || 0) + v) * 10) / 10; }
  decks() { const C = this.GM.CS; return DECKS.filter((d, i) => i === 0 || ACH.some((a) => a.deck === i && C.ach[a.id])); }
  update(dt) {
    // 車のジャンプだけは毎フレーム見る（0.5 秒ごとでは測れない）
    const GM = this.GM, P = GM.P, S = GM.stat, c = P.car;
    if (c && c.wheels && c.wheels.length && !c.special && !c.boat && !c.exploded) { if (c.wheels.some((w) => w.contact) || c.speed < 3) { if (this.fly > 0.6 && !c.exploded) this.max('carAir', this.fly); this.fly = 0; } else if (!(c.spec && c.spec.rocket)) this.fly += dt; } else this.fly = 0;
    if (this.queue.length) { this.qT -= dt; if (this.qT <= 0) { this.qT = 3.4; this.show(this.queue.shift()); } }
    this.t -= dt; if (this.t > 0) return; this.t = 0.5;
    const p = GM.focusPos(), moved = this.lx ? Math.hypot(p.x - this.lx.x, p.z - this.lx.z) : 0, ok = moved < 80 && !P.dead; (this.lx ||= { x: 0, z: 0 }).x = p.x; this.lx.z = p.z;
    const ride = !!(GM.rail && GM.rail.ride), plane = !!(GM.airways && GM.airways.ride), ind = !!(GM.interiors && GM.interiors.cur);
    if (ride) S.train = 1; if (plane) S.plane = 1;
    if (P.mech) S.ms = 1;
    else if (c) {
      (S.rode ||= {})[c.type] = 1; if (HID.has(c.type)) S.hid = 1; if (c.mods && n(c.mods)) S.mod = 1;
      if (ok) this.addTo('drive', moved); if (!c.air && !c.boat && !c.exploded) this.max('kmh', c.speed * 3.6); if (c.air) this.max('alt', c.alt);
    } else if (!P.pass && !ride && !plane && !ind) {
      if (P.swim) { if (ok) this.addTo('swim', moved); const w = waterAt(p.x, p.z); if (w) this.max('deep', w.level - P.pos.y - 1); }
      else if (P.onGround && ok) { if (moved < 12) this.addTo('walk', moved); this.max('high', P.pos.y - heightAt(p.x, p.z)); }
      if (P.chute) S.chute = 1;
    }
    const L = GM.police ? GM.police.level : 0; this.max('star', L);
    if (L > 0) this.lv = Math.max(this.lv, L); else if (this.lv) { if (!P.dead && !P.busted) { if (this.lv >= 3) S.esc3 = 1; if (this.lv >= 5) S.esc5 = 1; } this.lv = 0; }
    if (P.dead || P.busted) this.lv = 0;
    const N = GM.net;
    if (N && N.on && N.count > 1) { S.net = 1; if (P.em && DANCE.has(EMOTE_N[P.em.id])) for (const r of N.remotes.values()) if (r.st && r.st.em && DANCE.has(r.st.em[0]) && r.pos.distanceTo(P.pos) < 8) S.dance = 1; }
    this.check();
  }
  check() {
    const C = this.GM.CS, S = this.GM.stat, got = [];
    for (const a of ACH) if (!C.ach[a.id] && (a.val(S, C) || 0) >= a.need) { C.ach[a.id] = 1; got.push(a); }
    if (this.first) { this.first = false; C.achV = 1; if (got.length > 2) { let sum = 0; for (const a of got) sum += a.pay; this.GM.addMoney(sum); this.GM.toast(`実績が始まりました。これまでの記録で ${got.length} 個達成（+¥${sum.toLocaleString()}）`, 5); return; } }
    for (const a of got) { this.GM.addMoney(a.pay); this.queue.push(a); }
    if (got.length) this.GM.save();
  }
  show(a) {
    if (!this.el) { this.el = document.createElement('div'); this.el.className = 'oc-ach'; this.GM.box.appendChild(this.el); }
    this.el.innerHTML = `<i>${CUP}</i><span><small>実績を達成</small><b>${a.name}</b><em>+¥${a.pay.toLocaleString()}${a.deck ? `　絵柄「${DECKS[a.deck].name}」` : ''}</em></span>`;
    this.el.classList.remove('on'); void this.el.offsetWidth; this.el.classList.add('on');
    const J = this.GM.J; if (J && J.sfx && J.sfx.win) J.sfx.win();
  }
  // スマホの「実績」タブ
  tab(body, again) {
    const C = this.GM.CS, S = this.GM.stat, done = ACH.filter((a) => C.ach[a.id]).length, own = new Set(this.decks()), cur = C.deck || DECKS[0].c, f = (v, u) => (u === '¥' ? '¥' : '') + (v < 100 ? Math.floor(v * 10) / 10 : Math.floor(v)).toLocaleString() + (u && u !== '¥' ? u : '');
    const cats = [...new Set(ACH.map((a) => a.cat))];
    body.innerHTML = `<div class="oc-achtop"><b>${done}<small> / ${ACH.length}</small></b><i><s style="width:${done / ACH.length * 100}%"></s></i></div>
      <h4>スケボーの絵柄</h4><div class="oc-decks">${DECKS.map((d, i) => { const o = own.has(d), a = ACH.find((x) => x.deck === i); return `<button type="button" data-deck="${i}" class="${d.c === cur ? 'on' : ''}" ${o ? '' : 'disabled'}><span></span><b>${d.name}</b>${o ? '' : `<small>「${a.name}」で入手</small>`}</button>`; }).join('')}</div>
      ${cats.map((k) => `<h4>${k}</h4><div class="oc-achs">${ACH.filter((a) => a.cat === k).map((a) => { const ok = !!C.ach[a.id], hid = a.secret && !ok, v = Math.min(a.need, a.val(S, C) || 0); return `<div class="${ok ? 'ok' : ''}"><i>${CUP}</i><span><b>${hid ? '？？？' : a.name}</b><small>${hid ? '達成すると分かる' : a.desc}</small>${ok || hid || a.need <= 1 ? '' : `<u><s style="width:${v / a.need * 100}%"></s></u>`}</span><em>${ok ? '達成' : hid ? '' : a.need > 1 ? `${f(v, a.unit)} / ${f(a.need, a.unit)}` : ''}<small>¥${a.pay.toLocaleString()}</small></em></div>`; }).join('')}</div>`).join('')}`;
    body.querySelectorAll('[data-deck]').forEach((b) => { const d = DECKS[Number(b.dataset.deck)]; b.querySelector('span').appendChild(drawDeck(d)); b.onclick = () => { C.deck = d.c; this.GM.save(); again(); }; });
  }
}
const CUP = '<svg viewBox="0 0 24 24"><path d="M6 3h12v2h3v3a4 4 0 0 1-4 4 5 5 0 0 1-4 3v3h4v3H7v-3h4v-3a5 5 0 0 1-4-3 4 4 0 0 1-4-4V5h3zm0 4H5v1a2 2 0 0 0 1 1.700zm12 0v2.700A2 2 0 0 0 19 8V7z"/></svg>';
