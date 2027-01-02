// 画面: HUD（お金・体力・手配度・時計・ミニマップ・武器・速度・仕事）、スマホ（地図・仕事・車・設定）、店の画面
import { HAIR_NAMES, GLASS_NAMES } from './wear.js';
import { COSTUMES, EFFECTS } from './costumes.js';
import { VOICE_FX, safeVfx } from './voicefx.js';
import { FISH_KINDS } from './leisure.js';
import { frame as railFrame } from './rail.js';
import { G, ROADS, lineClass, segExists, nodeS, lineCenter, wildAt, smoothHeightAt, coastDist, waterAt, BEACH_W, RIVERS, SKI } from './world.js';

// 地図の山（未開拓地）の色。マスごとにキャッシュ
const terrCache = new Map();
function terrColor(x, z) {
  const k = x + ',' + z;
  let v = terrCache.get(k);
  if (v !== undefined) return v;
  const cd = coastDist(x, z);
  const q = waterAt(x, z);
  const w = cd < 1300 ? 0 : wildAt(x, z);
  if (cd < -15) v = 'rgba(28,78,110,0.95)';
  else if (q && q.kind !== 3) v = 'rgba(40,96,124,0.95)';
  else if (cd < BEACH_W) v = 'rgba(206,186,132,0.85)';
  else if (w < 0.06) v = null;
  else {
    const h = smoothHeightAt(x, z);
    const a = Math.min(0.75, w * 1.4);
    v = h > 165 ? `rgba(225,230,236,${a})` : h > 115 ? `rgba(120,110,80,${a})` : h > 60 ? `rgba(46,84,50,${a})` : `rgba(38,70,44,${a})`;
  }
  if (terrCache.size > 60000) terrCache.clear();
  terrCache.set(k, v);
  return v;
}
import { Aerial } from './aerial.js';
import { SHOPS, shopAt, homePlace } from './places.js';
import { WEAPONS, WEAPON_ORDER } from './weapons.js';
import { CARS, PLAYER_CARS, CAR_COLORS, SPORT_COLORS } from './cars.js';
import { RIDES } from './aircraft.js';
import { SKINS, HAIRS, SHIRTS, PANTS, SHOES } from './human.js';
import { tunable, canShape } from './carshape.js';
import { moveGuns } from './carfree.js';
import { freeHtml, freeBind, posHtml, posBind, pickCar } from './garagefree.js';
import { applyMods, applyFinish, MOD_DEF, SHOP, PAINT_ROWS, FINISH_ROW, modCost, randomLook, packMods, cleanPlate, stance, settle } from './tuning.js';
import { MECH_NAME, mechKey, nameOf, cleanName } from './msreg.js';
import { msShopOf } from './mslot.js';
import { MapSearch, QUICK } from './mapsearch.js';
import { MS_INFO, msCredit } from './msmodel.js';
import { HEAVY } from './heavyjobs.js';
import { openModelBook, bookCount } from './modelbook.js';

const ROAD_COL = ['#d7dbe2', '#b3bac4', '#8a929d', '#68707b'];
const _p = { x: 0, z: 0 };
const yen = (n) => '¥' + Math.round(n).toLocaleString('ja-JP');
export const CAR_PRICE = { coupe: 42000, muscle: 36000, suv: 18000, sedan: 9000, hatch: 7000, pickup: 12000, van: 8000, truck: 15000 };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const CHEAT_FORM = '<form class="oc-cheat"><input type="text" name="c" placeholder="チートコード" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" aria-label="チートコード"><button type="submit">入力</button></form><p class="oc-cheat-msg" aria-live="polite"></p>';

export class UI {
  constructor(GM, box) {
    this.GM = GM; this.box = box;
    box.insertAdjacentHTML('beforeend', `
<div class="oc-scope" hidden><b></b></div>
<div class="oc-hud" hidden>
  <div class="oc-tl"><b class="oc-money">¥0</b><div class="oc-bars"><i class="oc-hp"><s></s></i><i class="oc-ar"><s></s></i></div></div>
  <div class="oc-tr"><div class="oc-clock"><b>12:00</b><span></span></div><div class="oc-stars"><i>★</i><i>★</i><i>★</i><i>★</i><i>★</i></div></div>
  <div class="oc-bl"><canvas class="oc-map" width="220" height="220"></canvas><div class="oc-street"></div></div>
  <div class="oc-br"><div class="oc-wpn"><b></b><span></span></div><div class="oc-spd" hidden><b>0</b><span>km/h</span><i><s></s></i><i class="oc-nos" hidden><s></s></i></div></div>
  <div class="oc-job" hidden><b></b><span></span><em></em></div>
  <div class="oc-help" hidden></div>
  <div class="oc-prompt" hidden></div>
  <div class="oc-toast"></div>
  <div class="oc-cross" hidden><i></i></div>
  <div class="oc-area"><b></b><span></span></div>
  <div class="oc-song"><b></b><span></span></div>
  <div class="oc-hurt"></div>
  <button class="oc-phone-btn" type="button" aria-label="スマホ">📱</button>
</div>
<div class="oc-big"><b></b><span></span></div>
<div class="oc-panel" hidden></div>`);
    const q = (s) => box.querySelector(s);
    this.el = {
      hud: q('.oc-hud'), money: q('.oc-money'), hp: q('.oc-hp s'), ar: q('.oc-ar s'), arWrap: q('.oc-ar'),
      clock: q('.oc-clock b'), wx: q('.oc-clock span'), stars: q('.oc-stars'), map: q('.oc-map'), street: q('.oc-street'),
      wpn: q('.oc-wpn'), wpnName: q('.oc-wpn b'), wpnAmmo: q('.oc-wpn span'), spd: q('.oc-spd'), spdN: q('.oc-spd b'), dmg: q('.oc-spd i s'), nos: q('.oc-nos'), nosBar: q('.oc-nos s'),
      job: q('.oc-job'), jobName: q('.oc-job b'), jobInfo: q('.oc-job span'), jobT: q('.oc-job em'),
      prompt: q('.oc-prompt'), toast: q('.oc-toast'), cross: q('.oc-cross'), scope: q('.oc-scope'), area: q('.oc-area'), hurt: q('.oc-hurt'),
      big: q('.oc-big'), panel: q('.oc-panel'), phoneBtn: q('.oc-phone-btn'),
      song: q('.oc-song'), help: q('.oc-help'),
    };
    this.map = this.el.map.getContext('2d');
    this.mapT = 0; this.toastT = 0; this.areaT = 0; this.songT = 0; this.bigT = 0; this.hurtA = 0; this.flashA = 0;
    // 目くらまし（ドムの拡散ビーム砲）: 画面が白くなる
    this.el.flash = document.createElement('div'); this.el.flash.className = 'oc-flash'; this.el.hurt.parentNode.insertBefore(this.el.flash, this.el.hurt);
    this.el.phoneBtn.addEventListener('click', () => this.openPhone('map'));
    this.aerial = new Aerial(GM.touch || matchMedia('(pointer: coarse)').matches);
    this.aerial.onload = () => { if (this.bigMapCv && !this._bigRaf) this._bigRaf = requestAnimationFrame(() => { this._bigRaf = 0; this.drawBig(); }); };
    this.bigMap = { mode: 'auto', scale: 0.32, cx: 0, cz: 0, drag: null };
  }
  show(on) { this.el.hud.hidden = !on; }

  // ------------------------------------------------------------ 小さな表示
  toast(msg, sec = 2.5) { this.el.toast.textContent = this.GM.pad ? this.GM.pad.text(msg, true) : msg; this.el.toast.classList.add('on'); this.toastT = sec; }
  // ラジオの曲名（乗った時・曲が変わった時。地名と同じ出方）
  song(name) { this.el.song.querySelector('b').textContent = name; this.el.song.querySelector('span').textContent = '♪ ラジオ'; this.el.song.classList.add('on'); this.songT = 4; }
  area(name, sub) { this.el.area.querySelector('b').textContent = name; this.el.area.querySelector('span').textContent = sub || ''; this.el.area.classList.add('on'); this.areaT = 4; }
  big(title, sub, cls = '', sec = 2.4) {
    const e = this.el.big; e.className = 'oc-big on ' + cls;
    e.querySelector('b').textContent = title; e.querySelector('span').textContent = sub || '';
    this.bigT = sec;
  }
  // 乗り物の操作説明（乗っている間ずっと）。仕事の欄と知らせは、この下へずらす
  help(t) {
    const e = this.el.help, h = this.el.hud; if (this._ht === t) return; this._ht = t; e.hidden = !t; e.textContent = (this.GM.pad ? this.GM.pad.text(t) : t) || '';
    if (!this._hro && window.ResizeObserver) { this._hro = new ResizeObserver(() => h.style.setProperty('--help-b', e.hidden ? '0px' : `${e.offsetTop + e.offsetHeight}px`)); this._hro.observe(e); }
  }
  prompt(t) { if (this._pt === t) return; this._pt = t; this.el.prompt.hidden = !t; if (t) this.el.prompt.textContent = this.GM.pad ? this.GM.pad.text(t) : t; }
  stars(n, up) {
    const S = this.el.stars.children;
    for (let i = 0; i < 5; i++) S[i].classList.toggle('on', i < n);
    if (up) { this.el.stars.classList.remove('up'); void this.el.stars.offsetWidth; this.el.stars.classList.add('up'); }
  }
  starsBlink(on) { this.el.stars.classList.toggle('blink', on); }
  hurt(k) { this.hurtA = Math.min(1, this.hurtA + k); }
  flash(k) { this.flashA = Math.max(this.flashA, k * 1.6); }
  hitMark(kill) { const c = this.el.cross; c.classList.remove('hit', 'kill'); void c.offsetWidth; c.classList.add(kill ? 'kill' : 'hit'); }
  jobStart(J) { this.el.job.hidden = false; this.jobInfo(J); }
  jobInfo(J) { this.el.jobName.textContent = J.name; this.el.jobInfo.textContent = J.info || ''; }
  jobEnd() { this.el.job.hidden = true; }

  // ------------------------------------------------------------ 毎フレーム
  // 変わったときだけ画面へ書く（同じ値でも書くと、ブラウザが並べ直しの計算をする）
  txt(el, v) { v = String(v); if (el._t !== v) { el._t = v; el.textContent = v; } }
  sty(el, k, v) { const c = el._s || (el._s = {}); if (c[k] !== v) { c[k] = v; el.style[k] = v; } }
  update(dt) {
    const GM = this.GM, P = GM.P, CS = GM.CS, e = this.el;
    const money = yen(CS.money);
    if (e.money.textContent !== money) e.money.textContent = money;
    this.sty(e.hp, 'width', Math.round(Math.max(0, P.hp) * 10) / 10 + '%');
    this.sty(e.ar, 'width', P.armor + '%'); e.arWrap.hidden = P.armor <= 0;
    const h = Math.floor(GM.hour), m = Math.floor((GM.hour - h) * 60);
    const ck = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    if (e.clock.textContent !== ck) e.clock.textContent = ck;
    const wx = GM.weather.rain > 0.3 ? '雨' : GM.weather.fog > 0.4 ? '霧' : GM.weather.cloud > 0.62 ? 'くもり' : (GM.night > 0.5 ? '夜' : '晴れ');
    if (e.wx.textContent !== wx) e.wx.textContent = wx;
    // 武器・速度
    if (P.car) {
      e.wpn.hidden = true; e.spd.hidden = false;
      this.txt(e.spdN, Math.round(P.car.speed * 3.6));
      e.nos.hidden = !P.car.nitroMax; if (P.car.nitroMax) this.sty(e.nosBar, 'width', Math.round(P.car.nitro * 1000) / 10 + '%');
      this.sty(e.dmg, 'width', Math.max(0, P.car.health / 10) + '%');
      this.sty(e.dmg, 'background', P.car.health > 450 ? '#7fd46b' : P.car.health > 200 ? '#f2b33d' : '#ff4a4a');
    } else {
      e.wpn.hidden = false; e.spd.hidden = true;
      const W = WEAPONS[P.weapon];
      this.txt(e.wpnName, W.name);
      this.txt(e.wpnAmmo, W.melee ? '' : P.reloadT > 0 ? 'リロード中…' : `${P.clip[P.weapon] || 0} / ${Math.max(0, (CS.guns[P.weapon] || 0) - (P.clip[P.weapon] || 0))}`);
    }
    if (e.scope.hidden === !!GM.scoped) { e.scope.hidden = !GM.scoped; e.hud.classList.toggle('scoped', !!GM.scoped); } // スナイパーのスコープ
    const va = GM.vehAim;
    if (va && va.on) {
      // 戦車・ジム: 大きめの照準。撃てないあいだ（装填中）は薄く
      e.cross.hidden = false; e.cross.style.left = va.x; e.cross.style.top = va.y;
      e.cross.classList.add('veh'); e.cross.classList.toggle('wait', !va.ready); e.cross.classList.toggle('aim', va.aim);
    } else {
      if (e.cross.classList.contains('veh')) { e.cross.classList.remove('veh', 'wait'); e.cross.style.left = ''; e.cross.style.top = ''; }
      e.cross.hidden = !!GM.scoped || !!(va && va.hide) || !(!P.car && !P.dead && (P.aim || (P.weapon !== 'fist' && (GM.mouseLocked || GM.pad.on))));
      e.cross.classList.toggle('aim', P.aim);
    }
    // 仕事の時計
    const J = GM.places.job;
    if (J) {
      let t = '';
      if (J.timer > 0 && (J.kind !== 'taxi' || J.stage === 1) && J.kind !== 'race') { const s = Math.ceil(J.timer); t = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
      else if (J.kind === 'race' && J.stage >= 0) { const s = J.t; t = `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; }
      else if (J.target) { const fp = GM.focusPos(); t = Math.round(Math.hypot(J.target.x - fp.x, J.target.z - fp.z)) + ' m'; }
      this.txt(e.jobT, t); e.jobT.classList.toggle('low', J.timer > 0 && J.timer < 15 && J.kind !== 'race');
    }
    // 消える表示
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) e.toast.classList.remove('on');
    if (this.areaT > 0 && (this.areaT -= dt) <= 0) e.area.classList.remove('on');
    if (this.songT > 0 && (this.songT -= dt) <= 0) e.song.classList.remove('on');
    if (this.bigT > 0 && (this.bigT -= dt) <= 0) e.big.classList.remove('on');
    this.hurtA = Math.max(0, this.hurtA - dt * 1.5);
    if (this.flashA > 0 || this._fl) { this.flashA = Math.max(0, this.flashA - dt * 0.75); this._fl = this.flashA > 0; e.flash.style.opacity = Math.min(1, this.flashA).toFixed(2); }
    const low = P.hp < 30 && !P.dead ? 0.35 + Math.sin(performance.now() * 0.006) * 0.15 : 0;
    this.sty(e.hurt, 'opacity', Math.max(this.hurtA, low).toFixed(2));
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = 1 / 12; this.drawMini(); }
  }

  // ------------------------------------------------------------ 地図
  terrain(c, cx0, cz0, R) {
    let st = R > 4000 ? 400 : R > 1500 ? 200 : R > 700 ? 100 : R > 300 ? 50 : 25;
    st = Math.max(st, Math.ceil(R / 70 / 25) * 25);
    const i0 = Math.floor((cx0 - R) / st), i1 = Math.ceil((cx0 + R) / st), j0 = Math.floor((cz0 - R) / st), j1 = Math.ceil((cz0 + R) / st);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const col = terrColor(i * st + st / 2, j * st + st / 2);
      if (col) { c.fillStyle = col; c.fillRect(i * st, j * st, st + 0.5, st + 0.5); }
    }
  }
  // 川（折れ線）
  rivers(c, cx0, cz0, R, s) {
    c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = 'rgba(40,96,124,0.95)';
    for (const rv of RIVERS) {
      const P = rv.pts;
      for (let i = 0; i < P.length - 1; i += 2) {
        const p = P[i], q = P[Math.min(i + 2, P.length - 1)];
        if (Math.abs(p.x - cx0) > R + 200 || Math.abs(p.z - cz0) > R + 200) continue;
        c.lineWidth = Math.max(p.hw * 2, 2 / s);
        c.beginPath(); c.moveTo(p.x, p.z); c.lineTo(q.x, q.z); c.stroke();
      }
    }
  }
  roads(c, cx0, cz0, R, s, minCls = 3) {
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (let pass = 0; pass < 2; pass++) for (let a = 0; a < 2; a++) {
      const along = a === 0 ? cz0 : cx0, cross = a === 0 ? cx0 : cz0;
      const i0 = Math.floor((cross - R) / G) - 5, i1 = Math.ceil((cross + R) / G) + 5; // 田園の道は格子から 450m ほどずれる
      const k0 = Math.floor((along - R) / G) - 3, k1 = Math.floor((along + R) / G) + 3;
      for (let i = i0; i <= i1; i++) {
        const cls = lineClass(i);
        if (cls > minCls) continue;
        if ((pass === 0) !== (cls <= 1)) continue;
        // 引いて見るときは細く薄く（地形が見えるように）
        const far = s < 0.035;
        c.strokeStyle = far ? 'rgba(215,219,226,0.55)' : ROAD_COL[cls];
        c.lineWidth = Math.max(ROADS[cls].hw * 2, (cls <= 1 ? (far ? 1.6 : 3.2) : 2.2) / s);
        c.beginPath();
        let open = false;
        for (let k = k0; k <= k1; k++) {
          if (!segExists(a, i, k)) { open = false; continue; }
          const n = cls <= 1 ? 6 : 1, s0 = nodeS(a, i, k), s1 = nodeS(a, i, k + 1);
          for (let j = open ? 1 : 0; j <= n; j++) {
            lineCenter(a, i, s0 + (s1 - s0) * j / n, _p);
            if (j === 0) c.moveTo(_p.x, _p.z); else c.lineTo(_p.x, _p.z);
          }
          open = true;
        }
        c.stroke();
      }
    }
  }
  // 鉄道（高架は実線、地下鉄は点線）と駅
  railMap(c, cx0, cz0, R, s) {
    const rail = this.GM.rail; if (!rail) return;
    const f = {};
    for (const L of rail.mapLines()) {
      c.save();
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = L.hex; c.lineWidth = Math.max(4, 3.5 / s);
      if (!L.elev) c.setLineDash([12 / s, 8 / s]);
      c.beginPath();
      // 線の形は 1 度だけ計算し、地図に入る所だけ描く（全長 45km を毎回描くと地図のたびに引っかかる）
      let mp = L._mp;
      if (!mp || mp.s0 !== L.s0 || mp.s1 !== L.s1) {
        mp = L._mp = { s0: L.s0, s1: L.s1, x: [], z: [], d: [], st: L.st.map((S) => { railFrame(L, S.s, f); return [f.x, f.z]; }) };
        let d = 0;
        for (let q = L.s0; q <= L.s1 + 1; q += 50) { railFrame(L, q, f); const n = mp.x.length; if (n) d += Math.hypot(f.x - mp.x[n - 1], f.z - mp.z[n - 1]); mp.x.push(f.x); mp.z.push(f.z); mp.d.push(d); }
      }
      const RR = R + 80, inR = (i) => Math.abs(mp.x[i] - cx0) < RR && Math.abs(mp.z[i] - cz0) < RR;
      let open = false;
      const flush = () => { if (open) { c.stroke(); open = false; } };
      for (let i = 1; i < mp.x.length; i++) {
        if (!inR(i) && !inR(i - 1)) { flush(); continue; }
        if (!open) { c.beginPath(); c.lineDashOffset = mp.d[i - 1]; c.moveTo(mp.x[i - 1], mp.z[i - 1]); open = true; }
        c.lineTo(mp.x[i], mp.z[i]);
      }
      flush();
      c.restore();
      for (let j = 0; j < L.st.length; j++) {
        const S = L.st[j]; f.x = mp.st[j][0]; f.z = mp.st[j][1];
        if (Math.abs(f.x - cx0) > R + 100 || Math.abs(f.z - cz0) > R + 100) continue;
        this.blip(c, f.x, f.z, L.hex, s > 0.2 ? 8 : 6, s, '駅');
        if (s > 0.08 && s < 0.6) {
          c.save(); c.translate(f.x, f.z); c.rotate(-this._rot || 0); c.scale(1 / s, 1 / s);
          c.font = '700 12px "Noto Sans JP", sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
          c.strokeStyle = 'rgba(0,0,0,0.8)'; c.lineWidth = 3; c.strokeText(S.name, 11, 0); c.fillStyle = '#fff'; c.fillText(S.name, 11, 0);
          c.restore();
        }
      }
    }
  }
  blip(c, x, z, col, r, s, text) {
    c.save(); c.translate(x, z); c.rotate(-this._rot || 0); c.scale(1 / s, 1 / s);
    c.fillStyle = col; c.strokeStyle = 'rgba(0,0,0,0.75)'; c.lineWidth = 2;
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); c.stroke();
    if (text) { c.fillStyle = '#111'; c.font = `700 ${Math.round(r * 1.25)}px "Noto Sans JP", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 0, 0.5); }
    c.restore();
  }
  // 地図で置いた目印: 針の先がその場所に刺さるピン。k は置いた直後の落ちる動き（0 〜 1）
  pin(c, x, z, col, s, k = 1, big = 1) {
    const u = (1 - k) * (1 - k) * 26, q = k < 1 ? 1 + 0.25 * Math.sin(k * Math.PI) : 1;
    c.save(); c.translate(x, z); c.rotate(-this._rot || 0); c.scale(big / s, big / s);
    c.fillStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.ellipse(0, 0, 5 * k + 1, 2.2 * k + 0.5, 0, 0, Math.PI * 2); c.fill();
    c.translate(0, -u); c.scale(1 / q, q); c.strokeStyle = 'rgba(0,0,0,0.8)'; c.lineWidth = 2; c.lineJoin = 'round'; c.fillStyle = col;
    c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(-3, -9, -10, -13, -10, -21); c.arc(0, -21, 10, Math.PI, 0); c.bezierCurveTo(10, -13, 3, -9, 0, 0); c.closePath(); c.stroke(); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(0, -21, 4, 0, Math.PI * 2); c.fill(); c.restore();
  }
  // 検索で出た候補: 一覧と同じ番号の大きな印。一覧を出している間は、ほかの印と写真を暗くして目立たせる
  marks(c, s, W, H) {
    const F = this.found, B = this.bigMap; if (!F || !F.length) return;
    const k = W / (this.bigMapCv.clientWidth || W), u = Math.min(1, (performance.now() - this._foundT) / 700), pop = 1 + 0.5 * Math.sin(u * Math.PI) * (1 - u);
    if (this.foundDim) { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = 'rgba(5,9,18,0.5)'; c.fillRect(0, 0, W, H); c.restore(); }
    for (let i = F.length - 1; i >= -1; i--) { // 近い候補ほど上に。指している候補はいちばん上に大きく
      const j = i < 0 ? this.foundHot : i, o = F[j]; if (!o || (i >= 0 && j === this.foundHot)) continue;
      if (Math.abs(o.x - B.cx) * s > W || Math.abs(o.z - B.cz) * s > H) continue;
      const q = k * pop * (i < 0 ? 1.35 : 1) / s;
      c.save(); c.translate(o.x, o.z); c.rotate(-this._rot || 0); c.scale(q, q);
      c.fillStyle = 'rgba(255,225,74,0.28)'; c.beginPath(); c.arc(0, 0, 21, 0, Math.PI * 2); c.fill();
      if (u < 1) { c.strokeStyle = `rgba(255,225,74,${1 - u})`; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 16 + u * 30, 0, Math.PI * 2); c.stroke(); }
      c.fillStyle = '#0a0e16'; c.beginPath(); c.arc(0, 0, 15.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ffe14a'; c.beginPath(); c.arc(0, 0, 14, 0, Math.PI * 2); c.fill();
      c.fillStyle = o.col; c.beginPath(); c.arc(0, 0, 10.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#111'; c.font = `900 ${j < 9 ? 15 : 12}px "Noto Sans JP", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(j + 1, 0, 0.8); c.restore();
    }
    const wp = this.GM.places.waypoint; if (wp && F.some((o) => o.x === wp.x && o.z === wp.z)) this.pin(c, wp.x, wp.z, '#ff5ad8', s, 1, 1.4 * k); // 選んだ候補には目印の針を重ねる
  }
  overlays(c, s, near) {
    const GM = this.GM, P = GM.P, pl = GM.places;
    // GPS の道すじ
    const RJ = pl.job && pl.job.kind === 'race' && pl.job.pts ? pl.job : null;
    if (RJ) { // レース: ゴールまでのコース全体。次のチェックポイントまでは濃く、その先はうすい水色（案内の線は出さない）
      const fp = GM.focusPos(), N = RJ.pts, e = RJ.cp[RJ.ci] ?? N.length - 1, b0 = RJ.ci ? RJ.cp[RJ.ci - 1] : 0; let n = b0, bd = 1e9;
      for (let i = b0; i <= e; i++) { const d = (N[i].x - fp.x) ** 2 + (N[i].z - fp.z) ** 2; if (d < bd) { bd = d; n = i; } }
      c.lineJoin = c.lineCap = 'round';
      const ln = (i0, i1, col, me) => { c.beginPath(); if (me) c.moveTo(fp.x, fp.z); else c.moveTo(N[i0].x, N[i0].z); for (let i = me ? Math.min(i0 + 1, i1) : i0; i <= i1; i++) c.lineTo(N[i].x, N[i].z); c.strokeStyle = 'rgba(10,14,22,0.85)'; c.lineWidth = 8 / s; c.stroke(); c.strokeStyle = col; c.lineWidth = 5 / s; c.stroke(); };
      if (e < N.length - 1) ln(e, N.length - 1, '#5fd0ff'); ln(n, e, '#c48aff', true);
    } else if (pl.route && pl.route.length) {
      c.strokeStyle = pl.target && pl.target.col === 0xb06aff ? '#c48aff' : pl.waypoint && pl.target === pl.waypoint ? '#ff5ad8' : '#ffd24a';
      c.lineJoin = 'round'; c.globalAlpha = 0.9;
      c.beginPath(); const fp = GM.focusPos(); c.moveTo(fp.x, fp.z); for (const q of pl.route) c.lineTo(q.x, q.z); const rc = c.strokeStyle; c.strokeStyle = 'rgba(10,14,22,0.85)'; c.lineWidth = 8 / s; c.stroke(); c.strokeStyle = rc; c.lineWidth = 5 / s; c.stroke(); c.globalAlpha = 1; // 写真の上でも見えるように黒い縁
    }
    // 店
    for (const sh of near) this.blip(c, sh.x, sh.z, sh.col, 8, s, sh.icon);
    // 警察・敵
    const fl = Math.floor(performance.now() / 180) % 2;
    for (const car of GM.police.cars) this.blip(c, car.body.pos.x, car.body.pos.z, fl ? '#ff3a4a' : '#3a6aff', 4.5, s);
    for (const p of GM.peds.list) {
      if (p.state === 'dead') continue;
      if (p.role === 'cop') this.blip(c, p.pos.x, p.pos.z, fl ? '#ff3a4a' : '#3a6aff', 3, s);
      else if (p.role === 'gang') this.blip(c, p.pos.x, p.pos.z, p.boss ? '#ff2020' : '#ff7a7a', p.boss ? 5 : 3.2, s);
      else if (p.tag === 'fare') this.blip(c, p.pos.x, p.pos.z, '#ffd24a', 4.5, s);
    }
    for (const m of GM.police.mechs) if (!m.dead) this.blip(c, m.pos.x, m.pos.z, m.isDom ? '#a35cff' : '#ff5ad2', 7, s);
    if (GM.police.heli) this.blip(c, GM.police.heli.pos.x, GM.police.heli.pos.z, '#ffffff', 5, s);
    // 空港・航路・旅客機（airport.js）
    if (GM.airways) GM.airways.mapDraw(c, s, (x, z, col, r, t) => this.blip(c, x, z, col, r, s, t), this._photo);
    // 止まっているヘリ（屋上）
    if (GM.rides) for (const r of GM.rides.list) if (r.air && r !== P.car && !r.exploded && !r.hidden && !r.npc) this.blip(c, r.body.pos.x, r.body.pos.z, '#7fe8ff', 7.5, s, 'H');
    // 雪山（スキー・スノーボード）
    if (GM.tower) this.blip(c, GM.tower.at.x, GM.tower.at.z, '#4fe0e8', 8, s, 'T'); // 街の塔
    for (const p of SKI) this.blip(c, p[0], p[1], '#e8f4ff', 8, s, '▲');
    for (const car of pl.jobCars) this.blip(c, car.body.pos.x, car.body.pos.z, '#c48aff', 4, s);
    // オンラインのほかの人
    if (GM.net && GM.net.on) for (const r of GM.net.remotes.values()) if (r.st) this.blip(c, r.pos.x, r.pos.z, '#5dff8a', 5.5, s);
    // 目的地
    const t = pl.target;
    const t2 = pl.job && pl.job.target2; if (t2) { c.beginPath(); c.arc(t2.x, t2.z, 5.5 / s, 0, 7); c.fillStyle = '#5fd0ff'; c.fill(); c.lineWidth = 2 / s; c.strokeStyle = '#fff'; c.stroke(); } // レース: 次の次のチェックポイント
    const w = pl.waypoint; if (w) this.pin(c, w.x, w.z, '#' + w.col.toString(16).padStart(6, '0'), s, Math.min(1, (performance.now() - (this._pinT || -1e4)) / 180), this._rot === Math.PI ? Math.min(2, devicePixelRatio || 1) : 1);
    if (t && t !== w) this.blip(c, t.x, t.z, t.col === 0xff4a4a ? '#ff4a4a' : t.col === 0xb06aff ? '#c48aff' : '#ffd24a', 6.5, s);
    void P;
  }
  isNight() { const h = this.GM.hour; return h < 5.8 || h > 18.2; }
  // 地図の下地: 街を真上からレンダーした画像（aerial.js）。まだ読み込めていないあいだと、読み込めないときは線の地図
  ground(c, x, z, R, s, minCls, night) {
    this._photo = this.aerial.draw(c, x, z, R, s, night);
    if (this._photo) return;
    this.terrain(c, x, z, R); this.rivers(c, x, z, R, s); this.roads(c, x, z, R, s, minCls);
  }
  drawMini() {
    const GM = this.GM, c = this.map, W = 220, H = 220, P = GM.P;
    const s = GM.P.car ? 0.36 + 0.24 * Math.max(0, 1 - GM.P.car.speed / 30) : 0.75;
    const fp = GM.focusPos();
    const hd = GM.camYaw();
    this._rot = Math.PI + hd;
    c.clearRect(0, 0, W, H);
    c.save();
    c.beginPath(); c.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = 'rgba(16,22,30,0.82)'; c.fillRect(0, 0, W, H);
    c.translate(W / 2, H / 2 + 24);
    c.rotate(Math.PI + hd);
    c.scale(s, s);
    c.translate(-fp.x, -fp.z);
    const R = 170 / s;
    this.ground(c, fp.x, fp.z, R, s, 3, this.isNight());
    this.railMap(c, fp.x, fp.z, R, s);
    this.overlays(c, s, GM.places.near);
    c.restore();
    // 自分
    c.save(); c.translate(W / 2, H / 2 + 24);
    const myYaw = P.car ? Math.atan2(P.car.body.ax[2].x, P.car.body.ax[2].z) : P.yaw;
    c.rotate(-(myYaw - hd));
    c.fillStyle = '#ffffff'; c.strokeStyle = '#ff5a46'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, -9); c.lineTo(6.5, 7); c.lineTo(0, 3.5); c.lineTo(-6.5, 7); c.closePath(); c.fill(); c.stroke();
    c.restore();
    // 北
    c.save(); c.translate(W / 2, H / 2 + 24); c.rotate(Math.PI + hd);
    c.translate(0, 92); c.rotate(-(Math.PI + hd));
    c.fillStyle = '#ff5a46'; c.font = '700 14px "Chakra Petch", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('N', 0, 0);
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2; c.beginPath(); c.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); c.stroke();
  }

  // ------------------------------------------------------------ パネル（スマホ・店）
  open(html, cls = '') {
    const GM = this.GM, e = this.el.panel;
    this.unpreview();
    this.phoneTab = null;
    e.className = 'oc-panel ' + cls; e.hidden = false;
    e.innerHTML = `<div class="oc-card">${html}<button type="button" class="oc-x" aria-label="閉じる">×</button></div>`;
    e.querySelector('.oc-x').onclick = () => this.close();
    GM.setPaused(true, 'panel');
    return e;
  }
  // 店で見本を出したまま（決定しないで）閉じたら元に戻す
  unpreview() { const f = this._revert; this._revert = null; if (f) f(); }
  close() { this.unpreview(); this.phoneTab = null; this.el.panel.hidden = true; this.el.panel.innerHTML = ''; this.GM.setPaused(false, 'panel'); this.bigMapCv = null; }
  get isOpen() { return !this.el.panel.hidden; }

  openPhone(tab = 'map') {
    const tabs = [['map', '地図'], ['jobs', '仕事'], ['cars', '車'], ['ach', '実績'], ['book', '図鑑'], ['net', 'オンライン'], ['opt', '設定']];
    const e = this.open(`<div class="oc-tabs">${tabs.map(([k, t]) => `<button type="button" data-tab="${k}" class="${k === tab ? 'on' : ''}">${t}</button>`).join('')}</div><div class="oc-body"></div>`, 'phone');
    this.phoneTab = tab;
    e.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => this.openPhone(b.dataset.tab); });
    const body = e.querySelector('.oc-body');
    if (tab === 'map') this.mapTab(body);
    else if (tab === 'jobs') this.jobsTab(body);
    else if (tab === 'cars') this.carsTab(body);
    else if (tab === 'net') this.netTab(body);
    else if (tab === 'book') this.bookTab(body);
    else if (tab === 'ach') { const y = this._achY || 0; this.GM.ach.tab(body, () => { this._achY = body.scrollTop || e.scrollTop; this.openPhone('ach'); }); body.scrollTop = y; this._achY = 0; }
    else this.optTab(body);
  }

  // 図鑑（modelbook.js）: 街で見た車・乗り物・人などの 3D モデルと説明
  bookTab(body) {
    const n = bookCount(this.GM);
    body.innerHTML = `<p class="oc-note">街で見た車・乗り物・人などを 3D で回転させて見られます。性能や解説も読めます</p>
      <p class="oc-note">珍しい物の発見数 ${n.found} / ${n.all}</p>
      <div class="oc-row"><button type="button" data-book>図鑑を開く</button></div>`;
    body.querySelector('[data-book]').onclick = () => { this.close(); openModelBook(this.GM); };
  }

  // サーバー設定（net.js の cfg）。ホストは変えられる、参加者は見るだけ
  srvCfgHtml(N, esc) {
    const c = N.cfg, host = N.role === 'host';
    const ROWS = [
      ['pvp', '撃ち合い', [[true, 'あり'], [false, 'なし（プレイヤーどうしは当たらない）']]],
      ['police', '警察', [[true, '来る'], [false, '来ない']]],
      ['cheats', '参加者のチートコード', [[true, '使える'], [false, '使えない']]],
      ['time', '時間の進み', [[0, '止める'], [0.5, 'ゆっくり'], [1, 'ふつう'], [3, '3 倍'], [10, '10 倍']]],
      ['weather', '天気', [['auto', '自動で変わる'], ['clear', '晴れ'], ['cloudy', 'くもり'], ['rain', '雨'], ['storm', '嵐'], ['fog', '霧']]],
      ['wreck', '建物の崩れ方', [['sink', '沈み込む（軽い）'], ['phys', '物理演算（重い）']]],
      ['area', '参加者のまわりを動かす広さ', [[0, 'せまい（軽い）'], [1, 'ふつう'], [2, '広い（重い）']]],
      ['max', '最大人数', [2, 3, 4, 5, 6, 7, 8].map((n) => [n, `${n} 人`])],
    ];
    const val = (v) => (v === true ? '1' : v === false ? '0' : String(v));
    const row = ([k, label, opts]) => {
      const cur = opts.find((o) => o[0] === c[k]);
      return `<label class="oc-cfgrow"><span>${label}</span>${host
        ? `<select data-cfg="${k}" data-keep="1">${opts.map(([v, t]) => `<option value="${esc(val(v))}"${v === c[k] ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`
        : `<b>${esc(cur ? cur[1] : '')}</b>`}</label>`;
    };
    const range = (k, label) => `<label class="oc-cfgrow"><span>${label}</span>${host
      ? `<input type="range" min="0" max="3" step="0.25" value="${c[k]}" data-cfg="${k}" data-keep="1"><output>${c[k]} 倍</output>`
      : `<b>${c[k]} 倍</b>`}</label>`;
    return `<details class="oc-srv"${host ? ' open' : ''}><summary>サーバー設定${host ? '（ホストのあなたが変えられる）' : '（ホストが決める）'}</summary>
      ${ROWS.slice(0, 6).map(row).join('')}${range('cars', '車の数')}${range('peds', '人の数')}${ROWS.slice(6).map(row).join('')}
      ${host ? '<p class="oc-note">車・人の数と広さは、ホストの PC の重さに効く。設定は次に部屋を作るときも使われる</p>' : ''}
    </details>`;
  }
  // オンライン（net.js）: 部屋を作る・部屋コードで入る・公開の部屋の一覧・チャット
  netTab(body) {
    const GM = this.GM, N = GM.net, CS = GM.CS, VC = N.voice, touch = !!GM.touch;
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const again = () => { if (this.isOpen && this.phoneTab === 'net') { const a = document.activeElement; if (a && a.dataset && a.dataset.keep) return; this.openPhone('net'); } };
    N.onChange = again;
    const people = N.on ? [`<li><b>${esc(N.name())}</b>（あなた${N.role === 'host' ? '・ホスト' : ''}）</li>`, ...[...N.remotes.values()].map((r) => `<li>${esc(r.name)}${r.st && r.st.vo ? ' 🎤' : ''}${N.role === 'host' ? ` <button type="button" class="oc-kick" data-kick="${esc(r.id)}">部屋から出す</button>` : ''}</li>`)].join('') : '';
    body.innerHTML = `<div class="oc-net">
      <label class="oc-netname">名前 <input type="text" maxlength="16" data-name data-keep="1" value="${esc(CS.netName || '')}"></label>
      ${N.on ? `
        <div class="oc-cur">${esc(N.status)} <button type="button" data-leave>抜ける</button></div>
        ${N.role === 'host' ? `<p class="oc-netcode">部屋コード <b>${esc(N.code)}</b></p><p class="oc-note">友だちに教えると、オンラインのタブから入れる（最大 ${N.cfg.max} 人）</p>` : ''}
        <ul class="oc-netppl">${people}</ul>
        ${this.srvCfgHtml(N, esc)}
        <div class="oc-voice">
          <div class="oc-row"><button type="button" data-vc>${VC.on ? 'ボイスチャットをやめる' : '🎤 ボイスチャットを始める'}</button>${VC.on ? `<button type="button" data-vm>${VC.muted ? 'ミュートを解除' : 'ミュート'}</button>` : ''}</div>
          <label class="oc-vrow"><input type="checkbox" data-vn ${CS.voiceNear !== false ? 'checked' : ''}> 近くの人ほど大きく聞こえる</label>
          <label class="oc-vrow">声の音量 <input type="range" min="0" max="2" step="0.1" value="${Number(CS.voiceVol ?? 1)}" data-vv data-keep="1"></label>
          <p class="oc-note" data-vmsg>${VC.on ? `マイクが入っています${touch ? '' : '（T でミュート）'}。ヘッドホンだと声が響きにくい。声のエフェクトは服屋か自宅のクローゼットの「ボイス」で変えられます` : '話すにはマイクを使う。聞くだけならそのままで聞こえる'}</p>
        </div>
        <div class="oc-netlog">${N.log.slice(-12).map((t) => `<div>${esc(t)}</div>`).join('')}</div>
        <form class="oc-netchat" data-chat><input type="text" maxlength="80" placeholder="チャット" data-keep="1"><button type="submit">送る</button></form>`
      : `
        <div class="oc-row"><button type="button" data-host="1">部屋を作る（一覧に出す）</button><button type="button" data-host="0">部屋を作る（コードを知る人だけ）</button></div>
        <form class="oc-netjoin" data-join><input type="text" maxlength="4" placeholder="部屋コード（4 文字）" data-keep="1" autocapitalize="characters"><button type="submit">入る</button></form>
        <p class="oc-note" data-msg>${esc(N.status || '')}</p>
        <div class="oc-netrooms" data-rooms><p class="oc-note">公開の部屋を探しています…</p></div>
        <p class="oc-note">いっしょに遊べるのは、人・乗り物の動きと撃ち合い・チャット・ボイスチャット。街の車・人・警察・時刻・天気もみんなの画面で同じ（部屋を作った人の画面が動かす）。つながるのはブラウザどうしの直接通信で、回線の種類によってはつながらないことがある</p>`}
    </div>`;
    const nm = body.querySelector('[data-name]');
    nm.onchange = () => { const v = nm.value.replace(/[\u0000-\u001f<>&"'`]/g, '').trim().slice(0, 16); if (v) { CS.netName = v; GM.save(); } };
    const msg = (t) => { const m = body.querySelector('[data-msg]'); if (m) m.textContent = t; };
    // サーバー設定（ホストだけ変えられる）
    body.querySelectorAll('[data-cfg]').forEach((el) => {
      el.onchange = () => {
        const k = el.dataset.cfg, def = N.cfg[k];
        const v = typeof def === 'boolean' ? el.value === '1' : typeof def === 'number' ? Number(el.value) : el.value;
        N.setCfg(k, v);
        if (el.type !== 'range') this.openPhone('net');
      };
      if (el.type === 'range') el.oninput = () => { const o = el.parentElement.querySelector('output'); if (o) o.textContent = `${Number(el.value)} 倍`; };
    });
    body.querySelectorAll('[data-kick]').forEach((b) => { b.onclick = () => { N.kick(b.dataset.kick); setTimeout(() => this.openPhone('net'), 500); }; });
    // ボイスチャット（voice.js）
    const vc = body.querySelector('[data-vc]');
    if (vc) vc.onclick = () => {
      if (VC.on) { VC.stop(); this.openPhone('net'); return; }
      const vm = body.querySelector('[data-vmsg]'); if (vm) vm.textContent = 'マイクを準備しています…';
      VC.start().then(() => this.openPhone('net'), (er) => { const m2 = body.querySelector('[data-vmsg]'); if (m2) m2.textContent = er.message || 'マイクを使えなかった'; });
    };
    const vmb = body.querySelector('[data-vm]'); if (vmb) vmb.onclick = () => { VC.setMute(!VC.muted); this.openPhone('net'); };
    const vn = body.querySelector('[data-vn]'); if (vn) vn.onchange = () => { CS.voiceNear = vn.checked; GM.save(); };
    const vv = body.querySelector('[data-vv]'); if (vv) { vv.oninput = () => { CS.voiceVol = Number(vv.value); }; vv.onchange = () => { CS.voiceVol = Number(vv.value); GM.save(); }; }
    const lv = body.querySelector('[data-leave]'); if (lv) lv.onclick = () => { N.leave(); this.openPhone('net'); };
    body.querySelectorAll('[data-host]').forEach((b) => { b.onclick = () => { msg('部屋を作っています…'); N.host(b.dataset.host === '1').then(() => this.openPhone('net'), () => msg('部屋を作れなかった（あとでもう一度）')); }; });
    const jf = body.querySelector('[data-join]');
    if (jf) jf.onsubmit = (e) => { e.preventDefault(); const c = jf.querySelector('input').value; msg('つないでいます…'); N.join(c).then(() => this.openPhone('net'), (er) => { N.status = ''; msg(er.message || 'つなげなかった'); }); };
    const cf = body.querySelector('[data-chat]');
    if (cf) { const ip = cf.querySelector('input'); cf.onsubmit = (e) => { e.preventDefault(); N.chat(ip.value); ip.value = ''; this.openPhone('net'); setTimeout(() => { const i2 = this.el.panel.querySelector('[data-chat] input'); if (i2) i2.focus(); }, 0); }; }
    const lg = body.querySelector('.oc-netlog'); if (lg) lg.scrollTop = lg.scrollHeight;
    const rm = body.querySelector('[data-rooms]');
    if (rm) N.list().then((rs) => {
      if (!rm.isConnected) return;
      rm.innerHTML = rs.length ? `<div class="oc-list">${rs.map((r) => `<button type="button" class="oc-item" data-room="${esc(r.code)}"><b>${esc(r.name)} の部屋</b><span>${esc(r.code)}・${r.n} 人</span></button>`).join('')}</div>` : '<p class="oc-note">いま公開の部屋はない。部屋を作って友だちを呼ぼう</p>';
      rm.querySelectorAll('[data-room]').forEach((b) => { b.onclick = () => { msg('つないでいます…'); N.join(b.dataset.room).then(() => this.openPhone('net'), (er) => { N.status = ''; msg(er.message || 'つなげなかった'); }); }; });
    }, () => { if (rm.isConnected) rm.innerHTML = '<p class="oc-note">部屋の一覧を読めなかった</p>'; });
  }
  mapTab(body) {
    const GM = this.GM, B = this.bigMap, fp = GM.focusPos();
    B.cx = fp.x; B.cz = fp.z; this.found = null; this.foundHot = -1;
    body.innerHTML = `<div class="oc-mapwrap"><form class="oc-find"><input type="search" name="q" placeholder="検索（ダイナー、武器屋、駅、地名など）" autocomplete="off" spellcheck="false" maxlength="30" aria-label="地図を検索"><div class="oc-found" hidden></div></form><div class="oc-mapbox"><canvas class="oc-bigmap"></canvas>
      <div class="oc-mapbar"><button type="button" data-z="1">＋</button><button type="button" data-z="-1">－</button><button type="button" data-c>自分</button><button type="button" data-n></button><button type="button" data-w>目印を消す</button></div>
      <div class="oc-legend">${Object.values(SHOPS).map((s) => `<span><i style="background:${s.col}">${s.icon}</i>${s.name}</span>`).join('')}</div>
      <p class="oc-maphint">地図を押すとすぐに目印が刺さります。ドラッグで移動</p></div></div>`;
    this.mapFind(body);
    const cv = body.querySelector('canvas');
    this.bigMapCv = cv;
    const fit = () => { const r = cv.getBoundingClientRect(); cv.width = Math.round(r.width * Math.min(2, devicePixelRatio || 1)); cv.height = Math.round(r.height * Math.min(2, devicePixelRatio || 1)); this.drawBig(); };
    requestAnimationFrame(fit);
    body.querySelector('[data-z="1"]').onclick = () => { B.scale = Math.min(2.4, B.scale * 1.5); this.drawBig(); };
    body.querySelector('[data-z="-1"]').onclick = () => { B.scale = Math.max(0.014, B.scale / 1.5); this.drawBig(); };
    body.querySelector('[data-c]').onclick = () => { const f = GM.focusPos(); B.cx = f.x; B.cz = f.z; this.drawBig(); };
    // 昼の写真と夜の写真（自動はゲームの時刻に合わせる）
    const nb = body.querySelector('[data-n]'), MODE = { auto: '昼夜: 自動', day: '昼の写真', night: '夜の写真' }, nl = () => { nb.textContent = MODE[B.mode]; }; nl();
    nb.onclick = () => { B.mode = { auto: 'day', day: 'night', night: 'auto' }[B.mode]; nl(); this.drawBig(); };
    body.querySelector('[data-w]').onclick = () => { GM.places.waypoint = null; GM.places.aim(); this.drawBig(); };
    cv.addEventListener('wheel', (ev) => { ev.preventDefault(); B.scale = Math.max(0.014, Math.min(2.4, B.scale * (ev.deltaY > 0 ? 1 / 1.2 : 1.2))); this.drawBig(); }, { passive: false });
    // 目印は押した瞬間に刺す。そのまま地図を動かしたら（ドラッグ）、前の目印に戻す
    let down = null, moved = false;
    const undo = () => { if (down && !moved) { moved = true; GM.places.waypoint = down.old; } };
    const drop = () => { if (cv.isConnected && performance.now() - this._pinT < 230) { this.drawBig(); requestAnimationFrame(drop); } };
    cv.addEventListener('pointerdown', (ev) => {
      if (ev.button) return;
      if (down) { undo(); down = null; this.drawBig(); return; } // 2 本目の指
      const r = cv.getBoundingClientRect(), k = cv.width / r.width, px = (ev.clientX - r.left) * k, py = (ev.clientY - r.top) * k;
      down = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, cx: B.cx, cz: B.cz, old: GM.places.waypoint, tol: ev.pointerType === 'mouse' ? 5 : 14 }; moved = false; try { cv.setPointerCapture(ev.pointerId); } catch { /* もう離れた */ }
      GM.places.waypoint = { x: B.cx - (px - cv.width / 2) / B.scale, z: B.cz - (py - cv.height / 2) / B.scale, col: 0xff5ad8, r: 4, label: '目印' };
      const rr = 20 * k / B.scale, hit = (this.found || []).filter((o) => Math.hypot(o.x - GM.places.waypoint.x, o.z - GM.places.waypoint.z) < rr).sort((a, b) => Math.hypot(a.x - GM.places.waypoint.x, a.z - GM.places.waypoint.z) - Math.hypot(b.x - GM.places.waypoint.x, b.z - GM.places.waypoint.z))[0];
      if (hit) Object.assign(GM.places.waypoint, { x: hit.x, z: hit.z, label: hit.name }); // 検索の印を押したら、その場所にぴったり刺す
      this._pinT = performance.now(); drop();
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!down || ev.pointerId !== down.id) return;
      const k = (cv.width / cv.getBoundingClientRect().width) / B.scale;
      const dx = ev.clientX - down.x, dy = ev.clientY - down.y;
      if (!moved && Math.hypot(dx, dy) <= down.tol) return; // 指の少しのぶれは動かしたことにしない
      undo();
      // 地図は北が上: 画面右 = -x（西が右にならないよう x を反転）
      B.cx = down.cx + dx * k; B.cz = down.cz + dy * k;
      this.drawBig();
    });
    const up = (ev) => {
      if (!down || ev.pointerId !== down.id) return;
      if (ev.type === 'pointercancel') undo();
      down = null; GM.places.aim(); this.drawBig(); // 道すじもすぐに出す
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  // 検索欄: 選ぶと目印を刺して、そこを地図に出す
  mapFind(body) {
    const GM = this.GM, B = this.bigMap, S = (this.finder ||= new MapSearch(GM)), form = body.querySelector('.oc-find'), inp = form.elements.q, box = form.querySelector('.oc-found'); let L = [], t = 0;
    const go = (o) => { if (!o) return; GM.places.waypoint = { x: o.x, z: o.z, col: 0xff5ad8, r: 4, label: o.name }; B.cx = o.x; B.cz = o.z; B.scale = Math.max(B.scale, 0.35); hide(); GM.places.aim(); this.drawBig(); };
    const km = (d) => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);
    const hide = () => { box.hidden = true; this.foundDim = false; this.foundHot = -1; inp.blur(); };
    const pop = () => { if (!inp.isConnected) return; this.drawBig(); if (performance.now() - this._foundT < 720) requestAnimationFrame(pop); };
    // 自分と近い候補（最大 5 つ。飛びぬけて遠いものは除く）が、一覧に隠れない所に入るように地図を合わせる
    const fit = () => {
      const cv = this.bigMapCv; if (!cv || !L.length) return; const r = cv.getBoundingClientRect(), k = cv.width / r.width, f = GM.focusPos(), D = L.map((o) => o.d).sort((a, b) => a - b), lim = Math.max(1200, D[0] * 2.5);
      const P = [f, ...L.filter((o) => o.d <= lim).sort((a, b) => a.d - b.d).slice(0, 5)], X = P.map((o) => o.x), Z = P.map((o) => o.z), x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z);
      const top = Math.max(0, Math.min(box.getBoundingClientRect().bottom - r.top, r.height - 90)), h = r.height - top, m = Math.min(30, h * 0.2);
      B.scale = Math.max(0.014, Math.min(0.6, (r.width - m * 2) * k / Math.max(1, x1 - x0), (h - m * 2) * k / Math.max(1, z1 - z0)));
      B.cx = (x0 + x1) / 2; B.cz = (z0 + z1) / 2 + top / 2 * k / B.scale;
    };
    const show = () => {
      const q = inp.value.trim(); box.hidden = false; box.scrollTop = 0; this.foundHot = -1; this.found = null; this.foundDim = false; box.style.maxHeight = '';
      if (!q) { this.drawBig(); box.innerHTML = `<div class="oc-quick">${QUICK.map((c, i) => `<button type="button" data-q="${i}"><i style="background:${c.col}">${c.icon}</i>${c.name}</button>`).join('')}</div>`; box.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { inp.value = QUICK[b.dataset.q].name; show(); }; }); return; }
      L = S.find(q); this.found = L; this.foundDim = L.length > 0; this._foundT = performance.now();
      if (this.bigMapCv) box.style.maxHeight = Math.max(118, Math.round(this.bigMapCv.clientHeight * 0.5)) + 'px'; // 下に地図が見えるように
      box.innerHTML = L.map((o, i) => `<button type="button" class="oc-hit" data-i="${i}"><u>${i + 1}</u><i style="background:${o.col}">${o.icon}</i><b>${esc(o.name)}</b><span>${esc(o.sub)}</span><em>${o.dir} ${km(o.d)}</em></button>`).join('') || `<p class="oc-note">${S.names ? '見つかりません' : '地名を読みこみ中…'}</p>`;
      box.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => go(L[b.dataset.i]); b.onpointerenter = b.onfocus = () => { this.foundHot = Number(b.dataset.i); this.drawBig(); }; });
      fit(); pop();
    };
    const load = () => { if (!inp.isConnected) return; if (S.index()) { if (inp.value.trim() && !box.hidden) show(); } else setTimeout(load, 16); };
    inp.onfocus = () => { show(); if (!S.names) load(); };
    inp.oninput = () => { clearTimeout(t); t = setTimeout(show, 140); };
    inp.onkeydown = (e) => { if (e.key === 'Escape') { hide(); this.drawBig(); } };
    form.onsubmit = (e) => { e.preventDefault(); clearTimeout(t); show(); if (inp.value.trim()) go(L[0]); };
    body.querySelector('.oc-bigmap').addEventListener('pointerdown', hide, true);
  }
  drawBig() {
    const cv = this.bigMapCv; if (!cv) return;
    const GM = this.GM, B = this.bigMap, c = cv.getContext('2d'), W = cv.width, H = cv.height, s = B.scale;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#121a22'; c.fillRect(0, 0, W, H);
    c.save();
    c.translate(W / 2, H / 2);
    c.rotate(Math.PI); // 北（+z）が上
    c.scale(s, s);
    c.translate(-B.cx, -B.cz);
    this._rot = Math.PI;
    const R = Math.max(W, H) / s * 0.75;
    this.ground(c, B.cx, B.cz, R, s, s < 0.035 ? 0 : s < 0.12 ? 1 : s < 0.22 ? 2 : 3, B.mode === 'auto' ? this.isNight() : B.mode === 'night');
    this.railMap(c, B.cx, B.cz, R, s);
    // 店（画面内）
    const list = [];
    const ccx = Math.floor(B.cx / G), ccz = Math.floor(B.cz / G), rr = Math.min(24, Math.ceil(R / G));
    if (s > 0.1) for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) { const sh = shopAt(ccx + dx, ccz + dz); if (sh) list.push(sh); }
    const home = homePlace(); if (home) list.push(home);
    this.overlays(c, s, list);
    this.marks(c, s, W, H); cv.parentNode.classList.toggle('finding', !!(this.found && this.found.length)); // 候補が隠れないよう、検索中は凡例を出さない
    // 自分
    const fp = GM.focusPos();
    this.blip(c, fp.x, fp.z, '#ffffff', 7, s, '●');
    c.restore();
  }

  jobsTab(body) {
    const GM = this.GM, J = GM.places.job;
    const jobs = [
      ['delivery', '配達', '荷物を受け取って、時間内に届ける。歩きでも車でも'],
      ['race', 'ストリートレース', '公道で 3 台と競争。1 位は ¥3,000（車が必要）'],
      ['bounty', '賞金首', '武器を持ったギャングのボスをたおす。¥2,500（★ がつく）'],
      ['taxi', 'タクシー', 'タクシーでお客さんを運ぶ。何人でも続けられる'],
      ['heat', '逃走', 'いきなり ★★★。警察から逃げきれば ¥4,000'],
    ];
    body.innerHTML = `${J ? `<div class="oc-cur">いまの仕事: <b>${J.name}</b> <button type="button" data-cancel>やめる</button></div>` : ''}
      <div class="oc-list">${jobs.map(([k, n, d]) => `<button type="button" class="oc-item" data-job="${k}"><b>${n}</b><span>${d}</span></button>`).join('')}</div>
      <h4>高難度　<small>とても難しいが、報酬が大きい</small></h4><div class="oc-list">${Object.entries(HEAVY).map(([k, h]) => `<button type="button" class="oc-item" data-job="${k}"><b>${h.name}　${yen(h.pay)}</b><span>${h.desc}</span></button>`).join('')}</div>
      <p class="oc-note">終わった仕事 ${GM.CS.jobs} 件。報酬の一部はサイトのコインにもなります</p>
      <div class="oc-row"><button type="button" data-jg-exchange="yen" data-jg-to="coin">両替（お金 ⇄ コイン・アリーナのソウル）</button></div>
      <p class="oc-note">釣った魚 ${GM.CS.fish ? GM.CS.fish.n : 0} 匹（${GM.CS.fish ? Object.keys(GM.CS.fish.best).length : 0}/${FISH_KINDS.length} 種類）。水の前で E（スマホは「釣り」）</p>`;
    body.querySelectorAll('[data-job]').forEach((b) => { b.onclick = () => { this.close(); GM.places.startJob(b.dataset.job); }; });
    const cb = body.querySelector('[data-cancel]'); if (cb) cb.onclick = () => { GM.places.endJob(false, 'やめた'); this.openPhone('jobs'); };
  }
  carsTab(body) {
    const GM = this.GM, CS = GM.CS, P = GM.P;
    body.innerHTML = `<p class="oc-note">登録した車は、どこにいても呼べます（¥200）。車屋で買うか、セーフハウス・修理工場で乗っている車を登録できます</p>
      <div class="oc-list">${CS.cars.map((c, i) => `<div class="oc-item row"><i class="sw" style="background:#${c.color.toString(16).padStart(6, '0')}"></i><b data-rn="c${i}">${esc(nameOf(c, CARS[c.type]?.name || RIDES[c.type]?.name || c.type))}</b><button type="button" class="ghost" data-rnb="c${i}">名前</button><button type="button" data-call="${i}">呼ぶ</button><button type="button" class="ghost" data-del="${i}">手放す</button></div>`).join('') || '<p class="oc-note">まだ車がありません</p>'}</div>
      ${(CS.ms || []).length ? `<h4>モビルスーツ　<small>1 回 ${yen(1000)}</small></h4><div class="oc-list">${CS.ms.map((o, i) => `<div class="oc-item row"><i class="sw" style="background:#5a6fff"></i><b data-rn="m${i}">${esc(nameOf(o, MECH_NAME(o.k)))}</b><button type="button" class="ghost" data-rnb="m${i}">名前</button><button type="button" data-mcall="${i}">呼ぶ</button><button type="button" class="ghost" data-mdel="${i}">手放す</button></div>`).join('')}</div>` : ''}`;
    // 名前を変える: その場で文字の欄に替える。空にすると元の名前
    body.querySelectorAll('[data-rnb]').forEach((b) => { b.onclick = () => {
      const id = b.dataset.rnb, o = (id[0] === 'c' ? CS.cars : CS.ms)[Number(id.slice(1))], t = body.querySelector(`[data-rn="${id}"]`); if (!o || !t) return;
      if (t.firstElementChild) { t.firstElementChild.blur(); return; }
      const org = o.nm || '', ip = document.createElement('input'); ip.className = 'oc-gtext'; ip.type = 'text'; ip.maxLength = 16; ip.value = org; ip.placeholder = id[0] === 'c' ? (CARS[o.type] || RIDES[o.type] || {}).name || '' : MECH_NAME(o.k); ip.autocomplete = 'off';
      t.replaceChildren(ip); ip.focus(); b.onpointerdown = (ev) => ev.preventDefault(); b.textContent = '決定';
      const end = () => { ip.onblur = null; const n = cleanName(ip.value); if (n) o.nm = n; else delete o.nm; if (n !== org) GM.save(); if (body.contains(ip)) this.openPhone('cars'); };
      ip.onblur = end; ip.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter' && !ev.isComposing) ip.blur(); };
    }; });
    body.querySelectorAll('[data-mcall]').forEach((b) => { b.onclick = () => { this.close(); GM.callMech(Number(b.dataset.mcall)); }; });
    body.querySelectorAll('[data-mdel]').forEach((b) => { b.onclick = () => { const [o] = CS.ms.splice(Number(b.dataset.mdel), 1); for (const m of GM.police.mechs) if (m.reg === o) m.reg = null; GM.save(); this.openPhone('cars'); }; });
    body.querySelectorAll('[data-call]').forEach((b) => { b.onclick = () => { this.close(); GM.callCar(Number(b.dataset.call)); }; });
    body.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { GM.dropReg(CS.cars.splice(Number(b.dataset.del), 1)[0]); GM.save(); this.openPhone('cars'); }; });
  }
  optTab(body) {
    const GM = this.GM, O = GM.CS.opt;
    const seg = (key, list) => `<div class="oc-seg" data-k="${key}">${list.map(([v, t]) => `<button type="button" data-v="${v}" class="${String(O[key]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    // 画質: プリセット（最低〜高）と、その上に上書きする細かい項目
    const QC = O[GM.qcKey] || {}, aq = O.autoRes !== '0' && O.aq, custom = !aq && Object.keys(QC).length > 0, Q = GM.Q;
    const preset = `<div class="oc-seg" data-preset>${[['lite', '超軽量'], ['min', '最低'], ['low', '低'], ['mid', '中'], ['high', '高'], ['max', '最高']].map(([v, t]) => `<button type="button" data-v="${v}" class="${(aq ? aq === v : !custom && O[GM.qKey] === v) ? 'on' : ''}">${t}</button>`).join('')}${custom ? '<button type="button" class="on" disabled>カスタム</button>' : ''}</div>`;
    const QI = [
      ['pr', '解像度', [[0.5, '50%'], [0.6, '60%'], [0.75, '75%'], [1, '100%'], [1.25, '125%'], [1.5, '150%'], [2, '200%']]],
      ['shadow', '影', [[0, 'なし'], [1024, '低'], [2048, '中'], [4096, '高']]],
      ['shadowR', '影を描く範囲', [[30, '30m'], [45, '45m'], [60, '60m'], [80, '80m'], [110, '110m']]],
      ['soft', '影の輪郭', [[0, '標準'], [1, '自然なぼけ']]],
      ['look', '光の色合い', [[0, '標準'], [1, 'リアル']]],
      ['ao', '物の際の暗がり', [[0, 'なし'], [1, 'あり'], [2, 'あり（細かい）']]],
      ['rays', '光の筋・空気のかすみ', [[false, 'なし'], [true, 'あり']]],
      ['radius', '街を描く距離', [[200, '200m'], [250, '250m'], [300, '300m'], [460, '460m'], [620, '620m'], [800, '800m']]],
      ['farCity', '遠景の描画距離', [[0, 'なし'], [520, '520m'], [800, '800m'], [1100, '1.1km'], [1600, '1.6km'], [2200, '2.2km'], [2600, '2.6km'], [3500, '3.5km'], ...(GM.touch ? [] : [[5000, '5km'], [7000, '7km（重い）']])]],
      ['msaa', 'アンチエイリアス', [[0, 'なし'], [2, '2x'], [4, '4x']]],
      ['bloom', '光のにじみ', [[false, 'なし'], [true, 'あり']]],
      ['ssr', '画面の反射（SSR）', [[0, 'なし'], [1, 'あり'], [2, 'あり（細かい）']]],
      ...(Q.ssr ? [['ssrWater', '└ 水面'], ['ssrRoad', '└ ぬれた道'], ['ssrCar', '└ 車'], ['ssrBldg', '└ 建物・その他']].map(([k, t]) => [k, t, [[false, 'なし'], [true, 'あり']]]) : []),
      ['clouds', '雲', [[0, '平ら'], [1, '立体'], [2, '立体（細かい）']]],
      ['propVis', '小物（街灯など）', [[110, '110m'], [150, '150m'], [220, '220m'], [270, '270m']]],
      ['treeHiR', '細かい木', [[80, '80m'], [130, '130m'], [200, '200m'], [250, '250m']]],
      ['detailVis', '植え込み・路面の線', [[140, '140m'], [200, '200m'], [280, '280m'], [340, '340m']]],
      ['pedVis', '人を描く距離', [[60, '60m'], [90, '90m'], [150, '150m'], [170, '170m']]],
      ['peds', '歩く人の数', [[14, '14'], [30, '30'], [45, '45'], [90, '90'], [120, '120']]],
      ['cars', '車の数', [[0.3, '最少'], [0.55, '少'], [0.8, '中'], [1, '多']]],
      ['impD', '遠くの車をまとめる距離', [[25, '25m'], [40, '40m'], [55, '55m'], [85, '85m'], [100, '100m']]],
    ];
    const qrow = ([k, t, list]) => `<div class="oc-qrow"><span>${t}</span><div class="oc-seg" data-qc="${k}">${list.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(Q[k] ?? (k === 'shadowEvery' ? 0 : '')) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    body.innerHTML = `<h4>画質（プリセット）</h4>${preset}
      <details class="oc-qd"${custom || this.qdOpen ? ' open' : ''}><summary>細かい設定</summary>${QI.map(qrow).join('')}${custom ? '<div class="oc-row"><button type="button" data-qreset>プリセットに戻す</button></div>' : ''}</details>
      ${aq ? '<p class="oc-note">重かったので自動で下げています。選びなおすと戻ります</p>' : ''}<h4>重いとき解像度と画質を自動で下げる</h4>${seg('autoRes', [['1', '下げる'], ['0', '下げない']])}
      <h4>建物や山に隠れた物を描かない</h4>${seg('occ', [['1', '描かない'], ['0', '描く']])}
      <h4>建物の崩れ方</h4>${seg('wreck', [['0', '沈み込む（軽い）'], ['1', '物理演算（重い）']])}<p class="oc-note">沈み込む: ダメージがたまると一気に崩れる。オンラインでは、部屋のホストが「サーバー設定」で選んだ方になる</p>
      <h4>人と車の数</h4>${seg('density', [['0.5', '少ない'], ['1', 'ふつう'], ['1.4', '多い']])}
      <h4>音量</h4><input type="range" min="0" max="100" value="${Math.round(O.volume * 100)}" data-vol>
      <h4>車内ラジオの音量</h4><input type="range" min="0" max="100" value="${Math.round(GM.radio.vol * 100)}" data-rvol>
      <h4>視点の感度</h4><input type="range" min="20" max="250" value="${Math.round(O.sens * 100)}" data-sens>
      <h4>コントローラーの視点の感度</h4><input type="range" min="30" max="250" value="${Math.round((O.padSens ?? 1) * 100)}" data-psens>
      <h4>コントローラーの視点の上下</h4>${seg('padInv', [['0', 'ふつう'], ['1', '逆にする']])}
      <h4>コントローラーのボタンの表示</h4>${seg('padSty', [['auto', '自動'], ['xbox', 'Xbox'], ['ps', 'PlayStation'], ['nin', '任天堂']])}
      <h4>コントローラーの振動</h4>${seg('padVib', [['0', 'なし'], ['0.5', '弱い'], ['1', 'ふつう'], ['1.5', '強い']])}
      <h4>チートコード</h4>${CHEAT_FORM}
      <h4>操作と割り当て（キーボード・コントローラー）</h4>
      <table class="oc-keys"><tr><td>マウス</td><td>視点。左クリック 攻撃・撃つ、右クリック 構える</td></tr><tr><td>1〜7 / マウスホイール</td><td>武器を変える（スナイパーのスコープ中は倍率）</td></tr>
      <tr><td>Tab / M</td><td>スマホ（地図・仕事）</td></tr><tr><td>Esc</td><td>一時停止</td></tr></table>
      <details class="oc-qd oc-padk" data-kbd><summary>キーボードの操作と割り当て（キーを変えられる）</summary><div data-kbt></div></details>
      <details class="oc-qd oc-padk"><summary>コントローラーの操作と割り当て（ボタンを変えられる）</summary><div data-padt></div></details>
      <div class="oc-row"><button type="button" data-unstuck>近くの歩道に戻る</button><button type="button" data-start${GM.police.level > 0 ? ' class="off" title="手配中は使えない"' : ''}>初期位置に戻る${GM.police.level > 0 ? '（手配中は不可）' : ''}</button><button type="button" data-time>時間を進める（+3 時間）</button></div>`;
    body.querySelector('[data-preset]').querySelectorAll('button[data-v]').forEach((b) => { b.onclick = () => { O[GM.qKey] = b.dataset.v; delete O[GM.qcKey]; delete O.aq; GM.applyOpt(); GM.save(); this.openPhone('opt'); }; });
    const qd = body.querySelector('.oc-qd'); qd.ontoggle = () => { this.qdOpen = qd.open; };
    body.querySelectorAll('[data-qc]').forEach((sg) => sg.querySelectorAll('button').forEach((b) => { b.onclick = () => {
      const k = sg.dataset.qc, v = b.dataset.v, val = v === 'true' ? true : v === 'false' ? false : Number(v);
      if (O.aq) { O[GM.qKey] = O.aq; delete O.aq; delete O[GM.qcKey]; }
      const c = O[GM.qcKey] || (O[GM.qcKey] = {});
      if (GM.QUALITY[O[GM.qKey]] && GM.QUALITY[O[GM.qKey]][k] === val) delete c[k]; else c[k] = val; // プリセットと同じなら上書きしない
      if (!Object.keys(c).length) delete O[GM.qcKey];
      this.qdOpen = true; GM.applyOpt(); GM.save(); this.openPhone('opt');
    }; }));
    const qr = body.querySelector('[data-qreset]'); if (qr) qr.onclick = () => { delete O[GM.qcKey]; GM.applyOpt(); GM.save(); this.openPhone('opt'); };
    body.querySelectorAll('.oc-seg[data-k]').forEach((sg) => sg.querySelectorAll('button').forEach((b) => { b.onclick = () => { const k = sg.dataset.k; O[k] = k === 'density' ? Number(b.dataset.v) : b.dataset.v; if (k === 'padVib') GM.rum.demo(); GM.applyOpt(); GM.save(); this.openPhone('opt'); }; }));
    body.querySelector('[data-vol]').oninput = (ev) => { O.volume = Number(ev.target.value) / 100; GM.applyOpt(); GM.save(); };
    body.querySelector('[data-rvol]').oninput = (ev) => GM.radio.setVol(Number(ev.target.value) / 100);
    GM.pad.mount(body.querySelector('[data-padt]'));
    GM.kb.mount(body.querySelector('[data-kbt]'));
    body.querySelector('[data-psens]').oninput = (ev) => { O.padSens = Number(ev.target.value) / 100; GM.save(); };
    body.querySelector('[data-sens]').oninput = (ev) => { O.sens = Number(ev.target.value) / 100; GM.save(); };
    this.bindCheat(body);
    body.querySelector('[data-unstuck]').onclick = () => { this.close(); GM.unstuck(); };
    body.querySelector('[data-start]').onclick = () => { if (GM.police.level > 0) { GM.toast('手配中は初期位置に戻れない', 2); return; } this.close(); GM.goStart(); };
    body.querySelector('[data-time]').onclick = () => { GM.hour = (GM.hour + 3) % 24; GM.envDirty(); this.close(); };
  }

  // ------------------------------------------------------------ 店
  openShop(s) {
    const GM = this.GM;
    if (s.kind === 'gun') this.gunShop();
    else if (s.kind === 'cloth') this.clothShop();
    else if (s.kind === 'food') this.simpleShop('ダイナー', 'ハンバーガーからステーキまで。体力が回復します', [
      ['ハンバーガー', 60, '体力 +30', () => GM.heal(30)], ['ステーキ定食', 180, '体力 +70', () => GM.heal(70)], ['フルコース', 420, '体力 全回復＋最大値 +10（150 まで）', () => { GM.CS.maxHp = Math.min(150, (GM.CS.maxHp || 100) + 10); GM.P.maxHp = GM.CS.maxHp; GM.heal(999); }]]);
    else if (s.kind === 'hospital') this.simpleShop('病院', '傷の手当て', [['治療', 200, '体力 全回復', () => GM.heal(999)]]);
    else if (s.kind === 'garage') { if (GM.P.mech) this.msGarage(); else this.garage(); }
    else if (s.kind === 'dealer') this.dealer(s);
    else if (s.kind === 'ms') this.msShop(s);
    else if (s.kind === 'home') this.home();
    if (s.kind === 'food' || s.kind === 'cloth') this.robButton(s);
  }
  // 銃を持っていれば、お店のレジのお金を奪える（★★ がつく。しばらくそのお店は警戒している）
  robButton(s) {
    const GM = this.GM, P = GM.P, W = WEAPONS[P.weapon], e = this.el.panel;
    if (!W || !W.gun || !(P.weapon in GM.CS.guns)) return;
    const key = `${s.cx},${s.cz}`, robbed = GM.robbed || (GM.robbed = new Map());
    const left = (robbed.get(key) || 0) - GM.time;
    const card = e.querySelector('.oc-card'); if (!card) return;
    card.insertAdjacentHTML('beforeend', `<div class="oc-rob" style="margin-top:12px"><button type="button" class="oc-item" style="width:100%;background:rgba(255,70,70,.16);cursor:pointer" data-rob ${left > 0 ? 'disabled' : ''}><b>強盗する</b><span>${left > 0 ? `店員が警戒している（あと ${Math.ceil(left / 60)} 分）` : 'レジのお金を奪う。★★ がつく'}</span></button></div>`);
    const b = card.querySelector('[data-rob]');
    if (left <= 0) b.onclick = () => {
      const pay = Math.round((250 + Math.random() * 650 + GM.CS.jobs * 4) / 10) * 10;
      robbed.set(key, GM.time + 240);
      this.close();
      GM.police.setLevel(Math.max(GM.police.level, 2));
      GM.police.lastPos.copy(GM.focusPos());
      GM.peds.alarm(GM.focusPos(), 25, 1);
      GM.CS.money += pay; GM.save();
      GM.banner('強盗', `レジから ¥${pay.toLocaleString()} 奪った。逃げろ！`, 'fail');
    };
  }
  simpleShop(title, lead, items) {
    const GM = this.GM;
    const e = this.open(`<h3>${title}</h3><p class="oc-note">${lead}</p><div class="oc-list">${items.map(([n, p, d], i) => `<button type="button" class="oc-item buy" data-i="${i}"><b>${n}</b><span>${d}</span><em>${yen(p)}</em></button>`).join('')}</div><p class="oc-wallet">所持金 ${yen(GM.CS.money)}</p>`, 'shop');
    e.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { const [n, p, , fn] = items[Number(b.dataset.i)]; if (GM.spend(p)) { fn(); GM.toast(n, 1.5); this.simpleShop(title, lead, items); } }; });
  }
  gunShop() {
    const GM = this.GM, CS = GM.CS, P = GM.P;
    const rows = WEAPON_ORDER.filter((k) => k !== 'fist' && !WEAPONS[k].secret).map((k) => {
      const W = WEAPONS[k], own = k in CS.guns;
      return `<div class="oc-item row"><b>${W.name}</b><span>${own ? `弾 ${CS.guns[k]}` : `${W.rocket ? '爆発' : `威力 ${W.dmg}${W.pellets ? '×' + W.pellets : ''}`} · 装弾 ${W.mag}${W.scope ? ' · スコープ' : ''}`}</span>
        ${own ? `<button type="button" data-ammo="${k}">弾 +${W.ammo[0]}　${yen(W.ammo[1])}</button>` : `<button type="button" data-buy="${k}">買う　${yen(W.price)}</button>`}</div>`;
    }).join('');
    const e = this.open(`<h3>ガンショップ</h3><p class="oc-note">武器と弾。持っている武器は ${GM.touch ? '「武器」ボタン（長押しで一覧）' : '1〜7 キー・マウスホイール・Q 長押し'}で持ちかえ</p><div class="oc-list">${rows}
      <div class="oc-item row"><b>防弾ベスト</b><span>アーマー ${Math.round(P.armor)} / 100</span><button type="button" data-armor>着る　${yen(1500)}</button></div></div><p class="oc-wallet">所持金 ${yen(CS.money)}</p>`, 'shop');
    e.querySelectorAll('[data-buy]').forEach((b) => { b.onclick = () => { const k = b.dataset.buy, W = WEAPONS[k]; if (GM.spend(W.price)) { CS.guns[k] = W.mag * 3; P.weapon = k; P.clip[k] = W.mag; GM.save(); GM.toast(`${W.name} を買った`, 1.5); this.gunShop(); } }; });
    e.querySelectorAll('[data-ammo]').forEach((b) => { b.onclick = () => { const k = b.dataset.ammo, W = WEAPONS[k]; if (GM.spend(W.ammo[1])) { CS.guns[k] = Math.min(9999, (CS.guns[k] || 0) + W.ammo[0]); GM.save(); this.gunShop(); } }; });
    e.querySelector('[data-armor]').onclick = () => { if (P.armor < 100 && GM.spend(1500)) { P.armor = 100; CS.armor = 100; GM.save(); this.gunShop(); } };
  }
  // 服屋（free: 家のクローゼットはただ）
  clothShop(free, tab) {
    const GM = this.GM, L = GM.CS.look, price = free ? 0 : 150;
    tab = tab || this._cTab || 'color'; this._cTab = tab;
    const hex = (c) => '#' + ((c >>> 0) & 0xffffff).toString(16).padStart(6, '0');
    const pal = (key, list) => `<div class="oc-pal" data-k="${key}">${list.map((c) => `<button type="button" data-c="${c}" style="background:${hex(c)}" class="${L[key] === c ? 'on' : ''}"></button>`).join('')}<input type="color" data-k="${key}" value="${hex(L[key] ?? 0x333333)}" title="好きな色"></div>`;
    const seg = (key, opts) => `<div class="oc-seg" data-sk="${key}">${opts.map(([v, t]) => `<button type="button" data-v="${v}" class="${(L[key] | 0) === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const tabs = `<div class="oc-tabs oc-gtabs"${this.box.clientHeight < 560 ? '' : ' style="flex-wrap:wrap;overflow:visible"'}>${[['color', '服の色'], ['hair', '髪・体'], ['acc', '小物'], ['cos', 'コスチューム'], ['fx', 'エフェクト'], ['voice', 'ボイス']].map(([k, t]) => `<button type="button" data-ct="${k}" class="${tab === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const ACC = [0x1e1e22, 0xe8e8e8, 0x8a1e22, 0x2a3d66, 0x3d6b4a, 0xc9a66b, 0xe2c84a, 0xff7ad0];
    let body = '';
    if (tab === 'color') body = `<h4>シャツ</h4>${pal('shirt', SHIRTS)}<h4>ズボン</h4>${pal('pants', PANTS)}<h4>くつ</h4>${pal('shoes', SHOES)}
      <h4>そで</h4>${seg('sleeve', [[1, '長そで'], [0, '半そで']])}`;
    else if (tab === 'hair') body = `<h4>髪型</h4>${seg('hair', HAIR_NAMES.map((t, i) => [i, t]))}
      <h4>髪の色</h4>${pal('hairC', HAIRS)}${L.hair === 3 ? `<h4>キャップの色</h4>${pal('capC', ACC)}` : ''}<h4>肌</h4>${pal('skin', SKINS)}
      <h4>体つき</h4>${seg('fem', [[0, 'がっしり'], [1, 'ほっそり']])}
      <h4>身長</h4><input type="range" data-r="s" min="0.85" max="1.15" step="0.01" value="${L.s}">
      <h4>体のはば</h4><input type="range" data-r="w" min="0.85" max="1.2" step="0.01" value="${L.w}">`;
    else if (tab === 'cos') body = `<h4>面白コスチューム${free ? '' : `<small>1 着 ${yen(1000)}</small>`}</h4>${seg('cos', COSTUMES.map((c, i) => [i, c ? c.name : '着ない']))}<p class="oc-note">着ているあいだ、髪や小物は隠れます。「着ない」でいつもの服に戻ります</p>`;
    else if (tab === 'fx') body = `<h4>エフェクト${free ? '' : `<small>${yen(1000)}</small>`}</h4>${seg('fx', EFFECTS.map((t, i) => [i, t]))}<p class="oc-note">残像は、動いているあいだ 0.2 秒ごとに止まった姿が残ります。炎の足跡も動いているときだけ出ます</p>`;
    else if (tab === 'voice') {
      const V = safeVfx(GM.CS.vfx), b = (k, t) => `<button type="button" data-vk="${k}" class="${V.k === k ? 'on' : ''}">${t}</button>`;
      body = `<p class="oc-note">ボイスチャットで相手に届く声が変わります。お金はかかりません</p>
      <div class="oc-row"><button type="button" data-vtry>🎤 試し聞き（3 秒録音）</button></div><p class="oc-note" data-vsay></p>
      <h4>声の高さ<small data-vpo>${V.p > 0 ? '+' : ''}${V.p}</small></h4><input type="range" data-vp min="-12" max="12" step="1" value="${V.p}">
      <h4>エフェクトの強さ<small data-vwo>${V.w}%</small></h4><input type="range" data-vw min="10" max="100" step="5" value="${V.w}" ${V.k ? '' : 'disabled'}>
      <h4>エフェクト</h4><div class="oc-seg">${b('', 'なし')}</div>${VOICE_FX.map(([t, F]) => `<h4>${t}</h4><div class="oc-seg">${F.map(([k, n]) => b(k, n)).join('')}</div>`).join('')}`;
    } else body = `<h4>メガネ</h4>${seg('glass', GLASS_NAMES.map((t, i) => [i, t]))}
      <h4>帽子</h4>${seg('hat', [[0, 'なし'], [1, 'ニット帽'], [2, 'ハット'], [3, 'ヘルメット']])}${L.hat ? pal('hatC', ACC) : ''}
      <h4>上着</h4>${seg('jk', [[0, 'なし'], [1, 'ジャケット']])}${L.jk ? pal('jkC', ACC) : ''}
      <h4>リュック</h4>${seg('pack', [[0, 'なし'], [1, 'あり']])}${L.pack ? pal('packC', ACC) : ''}`;
    const old = this.el.panel.querySelector('.oc-gbody'), keepY = old && !this.el.panel.hidden && this._cY === tab ? old.scrollTop : 0, tabX = (this.el.panel.querySelector('.oc-gtabs') || {}).scrollLeft || 0; this._cY = tab;
    const e = this.open(`<h3>${free ? 'クローゼット' : '服屋'}</h3><p class="oc-note">${free ? '自分の家なので着がえはただ' : `着がえは 1 回 ${yen(price)}。右の四角で好きな色も選べます`}</p>${tabs}<div class="oc-gbody">${body}</div>
      ${free ? '' : `<p class="oc-wallet">所持金 ${yen(GM.CS.money)}</p>`}`, 'shop garage' + (this.box.clientHeight > this.box.clientWidth * 0.9 ? ' port' : '') + (this.box.clientHeight < 560 ? ' low' : ''));
    e.querySelector('.oc-gbody').scrollTop = keepY; e.querySelector('.oc-gtabs').scrollLeft = tabX;
    { const g = e.querySelector('.oc-gtabs'), o = g.querySelector('.on'); if (o && (o.offsetLeft + o.offsetWidth > g.scrollLeft + g.clientWidth + g.offsetLeft || o.offsetLeft - g.offsetLeft < g.scrollLeft)) g.scrollLeft = o.offsetLeft - g.offsetLeft - 20; } // 選んだタブが見えるように
    // 着た姿を見ながら選ぶ: 外側をドラッグで回す、ホイール・2 本指で寄る
    const me = GM.shopMe = this._me || { yaw: 0.35, pitch: 0.08, dist: 3.1 }; this._me = me;
    this._revert = () => { GM.shopMe = null; };
    const pts = new Map(); let pd = 0;
    const zoom = (k) => { me.dist = Math.max(1.3, Math.min(5, me.dist * k)); };
    e.onpointerdown = (ev) => { if (ev.target !== e) return; pts.set(ev.pointerId, [ev.clientX, ev.clientY]); pd = 0; try { e.setPointerCapture(ev.pointerId); } catch { /* もう離れた */ } };
    e.onpointermove = (ev) => {
      const o = pts.get(ev.pointerId); if (!o) return;
      if (pts.size === 1) { me.yaw -= (ev.clientX - o[0]) * 0.009; me.pitch = Math.max(-0.25, Math.min(1.2, me.pitch + (ev.clientY - o[1]) * 0.006)); }
      o[0] = ev.clientX; o[1] = ev.clientY;
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd) zoom(pd / d); pd = d; }
    };
    e.onpointerup = e.onpointercancel = (ev) => { pts.delete(ev.pointerId); pd = 0; };
    e.onwheel = (ev) => { if (ev.target === e) { ev.preventDefault(); zoom(ev.deltaY > 0 ? 1.1 : 1 / 1.1); } };
    const change = (fn, cost = price) => { if (!cost || GM.spend(cost)) { fn(); GM.applyLook(); GM.save(); this.clothShop(free); } };
    if (tab === 'voice') { // 声のエフェクト（voicefx.js）
      const VC = GM.net.voice, set = (o) => { GM.CS.vfx = safeVfx({ ...safeVfx(GM.CS.vfx), ...o }); GM.save(); VC.setFx(); }, say = (t) => { const m = this.el.panel.querySelector('[data-vsay]'); if (m) m.textContent = t; };
      e.querySelectorAll('[data-vk]').forEach((b) => { b.onclick = () => { set({ k: b.dataset.vk }); this.clothShop(free, 'voice'); }; });
      const vp = e.querySelector('[data-vp]'), vw = e.querySelector('[data-vw]');
      vp.oninput = () => { e.querySelector('[data-vpo]').textContent = (vp.value > 0 ? '+' : '') + vp.value; }; vp.onchange = () => set({ p: Number(vp.value) });
      vw.oninput = () => { e.querySelector('[data-vwo]').textContent = vw.value + '%'; }; vw.onchange = () => set({ w: Number(vw.value) });
      e.querySelector('[data-vtry]').onclick = () => VC.tryFx(say);
    }
    e.querySelectorAll('[data-ct]').forEach((b) => { b.onclick = () => this.clothShop(free, b.dataset.ct); });
    e.querySelectorAll('.oc-pal').forEach((pl) => pl.querySelectorAll('button').forEach((b) => { b.onclick = () => change(() => { L[pl.dataset.k] = Number(b.dataset.c); }); }));
    e.querySelectorAll('.oc-pal input[type="color"]').forEach((ip) => { ip.onchange = () => change(() => { L[ip.dataset.k] = parseInt(ip.value.slice(1), 16); }); });
    e.querySelectorAll('[data-sk]').forEach((sg) => sg.querySelectorAll('button').forEach((b) => { b.onclick = () => { const k = sg.dataset.sk, v = Number(b.dataset.v); if ((L[k] | 0) === v) return; change(() => { L[k] = k === 'fem' ? !!v : v; }, free || !v ? (k === 'cos' || k === 'fx' ? 0 : price) : k === 'cos' || k === 'fx' ? 1000 : price); }; }));
    e.querySelectorAll('[data-r]').forEach((ip) => { ip.onchange = () => change(() => { L[ip.dataset.r] = Number(ip.value); }); });
  }
  // 修理・塗装・改造の店。選んだ物はすぐ車に出る見本（下書き）で、「決定」で初めてお金を払って改造に入る
  garage(tab) {
    const GM = this.GM, P = GM.P, car = P.car;
    if (!car) { this.close(); return; }
    if (!this._gd) GM.flushGuns(); // 撃って減った弾を先に書き戻す
    const canMod = tunable(car.spec) && !car.boat && !car.heli && !car.tank && !car.bike && !car.air; // ふつうの車と、ロケットカー・ツイン
    const canFin = canMod || !!car.bike; // 仕上げ・MER はバイク・自転車も
    const TABS = [['fix', '修理・登録'], ['paint', '塗装'], ...(canMod ? [...(canShape(car) ? [['form', '車体の形']] : []), ['body', '外装'], ...(canShape(car) ? [['pos', 'ライトなどの位置']] : []), ['free', '自由パーツ'], ['stk', 'ステッカー'], ['wheel', 'ホイール'], ['light', '光・窓・音'], ['perf', '性能'], ['setup', 'セッティング']] : [])];
    tab = tab || this._gTab || 'fix'; if (!TABS.some((t) => t[0] === tab)) tab = 'fix';
    const old = this.el.panel.querySelector('.oc-gbody'), keepY = old && !this.el.panel.hidden && this._gTab === tab ? old.scrollTop : 0, tabX = (this.el.panel.querySelector('.oc-gtabs') || {}).scrollLeft || 0;
    this._gTab = tab;
    // 下書き。開き直し・タブの切り替えでは続ける
    let D = this._gd;
    if (!D || D.car !== car) D = this._gd = { car, base: { ...(car.mods || MOD_DEF) }, color0: car.color, m: { ...(car.mods || MOD_DEF) }, color: car.color };
    this._revert = null;
    const M = D.m, fix = Math.round(((1000 - car.health) / 1000) * 900 / 10) * 10 + 100, wanted = GM.police.level > 0;
    const hex = (c) => '#' + ((c >>> 0) & 0xffffff).toString(16).padStart(6, '0');
    const cols = car.spec.geo.sporty ? SPORT_COLORS : [0xc4161c, 0x1b4fd1, ...CAR_COLORS.slice(0, 12)];
    const PAL = [0xffffff, 0x111214, 0xc4161c, 0xff7a1a, 0xffd23c, 0x3cff6a, 0x2af0ff, 0x1b4fd1, 0x7a3cff, 0xff2a6a, 0xd8b13c];
    const tag = (R, v) => (D.base[R.k] !== v && v !== MOD_DEF[R.k] ? yen(R.c || R.p || 0) : '');
    const row = (R) => {
      if (R.if && !R.if(M, car.spec.geo)) return '';
      if (R.hd) return `<h4>${R.hd}</h4>`;
      const v = M[R.k];
      if (R.bits) return canShape(car) ? `<h4>${R.t}</h4><p class="oc-note">押すと外れます。もう一度押すと付きます（無料）。ヘッドライトを外すと、夜に前を照らせません</p><div class="oc-seg" data-mb="${R.k}">${R.bits.filter((b) => !b[2] || b[2](car.spec.geo, car.spec)).map(([i, t]) => `<button type="button" data-v="${i}" class="${v >> i & 1 ? '' : 'on'}">${t}</button>`).join('')}</div>` : '';
      if (R.o) return `<h4>${R.t}</h4><div class="oc-seg" data-mk="${R.k}">${R.o.map(([x, t, pr]) => `<button type="button" data-v="${x}" class="${v === x ? 'on' : ''}">${t}${pr && D.base[R.k] !== x ? `<em>${yen(pr)}</em>` : ''}</button>`).join('')}</div>`;
      if (R.r) return `<label class="oc-vrow oc-trow"><span>${R.t}</span><input type="range" min="${R.r[0]}" max="${R.r[1]}" step="${R.r[2]}" value="${v}" data-mr="${R.k}" data-u="${R.u}"><output>${v}${R.u}</output></label>`;
      if (R.text) return `<h4>${R.t}${`<small>${yen(R.text)}</small>`}</h4><input class="oc-gtext" type="text" maxlength="8" data-mt="${R.k}" value="${esc(v)}" placeholder="元のまま" autocomplete="off">`;
      return `<h4>${R.t}${R.c ? `<small>${yen(R.c)}</small>` : ''}</h4><div class="oc-pal" data-mc="${R.k}">${R.off ? `<button type="button" class="oc-off ${v < 0 ? 'on' : ''}" data-c="-1">${R.off}</button>` : ''}${(R.pal || PAL).map((c) => `<button type="button" data-c="${c}" style="background:${hex(c)}" class="${v === c ? 'on' : ''}"></button>`).join('')}<input type="color" value="${hex(v >= 0 ? v : 0xff2a6a)}" title="好きな色"></div>`;
    };
    const pp = car.model.paint;
    let body = '';
    if (tab === 'fix') body = `<div class="oc-list"><button type="button" class="oc-item buy" data-fix><b>修理</b><span>へこみも直す</span><em>${yen(fix)}</em></button>
      ${wanted ? `<button type="button" class="oc-item buy hot" data-spray><b>塗り直して手配を消す</b><span>見つかっていないときだけ（★${GM.police.level}）</span><em>${yen(600 + GM.police.level * 400)}</em></button>` : ''}
      <button type="button" class="oc-item buy" data-reg><b>${car.reg ? '登録済み' : 'この車を登録'}</b><span>${car.reg ? '改造・塗装も覚えています' : 'スマホからいつでも呼べる（最大 8 台）。改造も一緒に覚える'}</span><em>${yen(0)}</em></button>
      ${canMod ? `<button type="button" class="oc-item" data-rand><b>おまかせ改造</b><span>見た目を適当に組み合わせる。気に入るまで何度でも（決定するまで無料）</span></button>
      <button type="button" class="oc-item" data-stock><b>全部ノーマルに戻す</b><span>改造をすべて外す（色はそのまま）</span></button>` : ''}</div>${car.reg ? this.regNameHtml(car.reg, (CARS[car.type] || car.spec).name) : ''}${canMod ? '' : `<p class="oc-note">${car.bike ? 'バイク・自転車は塗装（色・仕上げ・MER）だけ変えられます' : 'この乗り物は改造できません'}</p>`}`;
    else if (tab === 'paint') {
      const mer = M.mm >= 0 ? [M.mm, M.me, M.mr] : [Math.round(pp.metalness * 100), 0, Math.round(pp.roughness * 100)];
      body = `<h4>車体の色<small>${yen(500)}</small></h4><div class="oc-pal" data-body>${cols.map((c) => `<button type="button" data-c="${c}" style="background:${hex(c)}" class="${D.color === c ? 'on' : ''}"></button>`).join('')}<input type="color" value="${hex(D.color)}" title="好きな色"></div>
      ${canFin ? row(FINISH_ROW) : ''}${canMod ? PAINT_ROWS.map(row).join('') : ''}
      ${canFin ? `<h4>質感を自分で決める（MER）<small>${yen(1500)}</small></h4>${[['mm', 'M メタリック'], ['me', 'E 発光'], ['mr', 'R 粗さ']].map(([k, t], i) => `<label class="oc-vrow oc-trow"><span>${t}</span><input type="range" min="0" max="100" value="${mer[i]}" data-mer="${k}"><output>${mer[i]}</output></label>`).join('')}
      ${M.mm >= 0 ? '<div class="oc-row"><button type="button" data-meroff>仕上げに戻す</button></div>' : ''}` : ''}`;
    } else if (tab === 'pos') body = posHtml(M, D.st || (D.st = {}), car);
    else if (tab === 'free' || tab === 'stk') { D.st ||= {}; D.st.guns = GM.CS.guns; D.st.pa0 = D.base.pa; body = freeHtml(tab, M, D.st, car); }
    else body = `${SHOP[tab].map(row).join('')}${tab === 'setup' ? `<div class="oc-row"><button type="button" data-setdef>標準に戻す</button></div><p class="oc-note">セッティングは無料です</p>` : ''}${tab === 'form' ? '<p class="oc-note">引きのばすのではなく、新しい寸法で車体を作り直します。当たり判定も一緒に変わります。自由パーツとステッカーの場所はそのままです</p>' : ''}${tab === 'perf' ? `<p class="oc-note">ニトロは運転中に Shift（スマホは「ニトロ」）を押している間、加速します</p>` : ''}`;
    const e = this.open(`<h3>修理・塗装・改造</h3><p class="oc-note">${esc(CARS[car.type]?.name || car.spec.name || '')}　状態 ${Math.round(car.health / 10)}%</p><div class="oc-tabs oc-gtabs">${TABS.map(([k, t]) => `<button type="button" data-gt="${k}" class="${tab === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div class="oc-gbody">${body}</div><div class="oc-gfoot"><button type="button" class="ok" data-ok></button><button type="button" data-undo>取り消す</button><span class="oc-wallet">${yen(GM.CS.money)}</span></div>`, 'shop garage' + (this.box.clientHeight > this.box.clientWidth * 0.9 ? ' port' : '') + (this.box.clientHeight < 560 ? ' low' : ''));
    const q = (s) => e.querySelector(s), all = (s) => e.querySelectorAll(s);
    q('.oc-gbody').scrollTop = keepY; q('.oc-gtabs').scrollLeft = tabX;
    if (!GM.shopCar) GM.shopCar = { car, yaw: 0.65, pitch: 0.2, dist: car.spec.geo.L * 1.5 + 1.2 };
    // ---- 見本を車に出す・やめる
    const show = (m, color) => {
      const st = car.wheels && !car.bike ? stance(car) : null;
      if (car.color !== color) { car.color = color; car.model.paint.color.setHex(color); }
      if (canFin) applyMods(car, m); else applyFinish(car);
      settle(car, st);
      if (GM.paused) car.syncVisual(1);
      GM.shopDirty = true;
    };
    const cancel = () => { this._revert = null; if (this._gd === D) this._gd = null; show(D.base, D.color0); };
    this._revert = () => { cancel(); GM.shopCar = null; };
    const cost = () => { const c = modCost(D.base, M); return D.color !== D.color0 ? { n: c.n + 1, yen: c.yen + 500 } : c; };
    const foot = () => { const c = cost(), b = q('[data-ok]'); b.textContent = c.n ? `決定 ${yen(c.yen)}` : '変更なし'; b.disabled = !c.n; q('[data-undo]').disabled = !c.n; };
    let raf = 0;
    const live = () => { foot(); if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (this._gd === D) show(M, D.color); }); };
    const redo = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } if (this._gd === D) show(M, D.color); this.garage(); };
    foot();
    all('[data-gt]').forEach((b) => { b.onclick = () => this.garage(b.dataset.gt); });
    q('[data-ok]').onclick = () => {
      const c = cost(), G2 = D.base.pa !== M.pa ? moveGuns(GM.CS.guns, D.base.pa, M.pa) : null; if (!c.n) return;
      if (D.base.pa !== M.pa && !G2) { GM.toast('付けようとした武器を、もう持っていない', 2.5); return; }
      if (!GM.spend(c.yen)) return;
      if (G2) { M.pa = G2.pa; GM.setGuns(G2.guns); }
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      show(M, D.color);
      if (D.color !== D.color0) car.paintOrig = { color: D.color };
      if (car.reg) { car.reg.color = car.color; if (car.mods) car.reg.mods = packMods(car.mods); else delete car.reg.mods; for (const o of GM.allCars()) if (o !== car && o.reg === car.reg && !o.gone) applyMods(o, car.mods); } // 同じ登録の車がほかに出ていれば、そちらも同じにする（武器が増えないように）
      this._gd = null; GM.save(); GM.toast('改造した', 1.5); if (GM.audio && GM.audio.ui) GM.audio.ui();
      this.garage();
    };
    q('[data-undo]').onclick = () => { cancel(); this.garage(); };
    // ---- 修理・登録（下書きは入れない）
    if (q('[data-fix]')) q('[data-fix]').onclick = () => { if (GM.spend(fix)) { GM.repairCar(car); this.garage(); } };
    const sp = q('[data-spray]');
    if (sp) sp.onclick = () => { if (GM.police.mechMode || (GM.police.zeon && !GM.police.zeon.leaving)) { GM.toast('モビルスーツに追われているあいだは消せない', 2); return; } if (GM.police.unseenT < 1.5) { GM.toast('警察に見られている！', 2); return; } if (GM.spend(600 + GM.police.level * 400)) { GM.police.clear('塗り直した。手配が消えた'); GM.repairCar(car); this.close(); } };
    if (q('[data-reg]')) q('[data-reg]').onclick = () => { if (!car.reg) { cancel(); GM.registerCar(car); } this.garage(); };
    this.regNameBind(e, car.reg);
    if (q('[data-rand]')) q('[data-rand]').onclick = () => { const r = randomLook(M); D.m = r.mods; D.color = r.color; show(D.m, D.color); this.garage(); };
    if (q('[data-stock]')) q('[data-stock]').onclick = () => { D.m = { ...MOD_DEF }; show(D.m, D.color); this.garage(); };
    if (q('[data-setdef]')) q('[data-setdef]').onclick = () => { for (const R of SHOP.setup) M[R.k] = MOD_DEF[R.k]; redo(); };
    // ---- 選ぶ
    all('[data-mk] button').forEach((b) => { b.onclick = () => { const k = b.parentNode.dataset.mk; M[k] = Number(b.dataset.v); if (k === 'f') M.mm = M.me = M.mr = -1; redo(); }; }); // 仕上げを選んだら MER はやめる
    all('[data-mb] button').forEach((b) => { b.onclick = () => { M[b.parentNode.dataset.mb] ^= 1 << Number(b.dataset.v); redo(); }; }); // 元から付いている物を外す・戻す
    all('[data-mr]').forEach((i) => { i.oninput = () => { M[i.dataset.mr] = Number(i.value); i.nextElementSibling.textContent = i.value + i.dataset.u; live(); }; });
    all('[data-mc]').forEach((p) => {
      p.querySelectorAll('button').forEach((b) => { b.onclick = () => { M[p.dataset.mc] = Number(b.dataset.c); redo(); }; });
      const ip = p.querySelector('input'), set = () => { M[p.dataset.mc] = parseInt(ip.value.slice(1), 16); };
      ip.oninput = () => { set(); live(); }; ip.onchange = () => { set(); redo(); };
    });
    if (tab === 'free' || tab === 'stk') { freeBind(e, tab, M, D.st, car, live, redo, () => !!GM.shopCar && GM.shopCar.car === car && this._gTab === tab); if (D.st.top) { D.st.top = false; q('.oc-gbody').scrollTop = 0; } }
    if (tab === 'pos') posBind(e, M, D.st, car, live, redo, () => !!GM.shopCar && this._gTab === 'pos');
    const bp = q('[data-body]');
    if (bp) {
      bp.querySelectorAll('button').forEach((b) => { b.onclick = () => { D.color = Number(b.dataset.c); redo(); }; });
      const ip = bp.querySelector('input'); ip.oninput = () => { D.color = parseInt(ip.value.slice(1), 16); live(); }; ip.onchange = () => redo();
    }
    const tx = q('[data-mt]'); if (tx) tx.oninput = () => { if (tx.composing) return; M.pl = cleanPlate(tx.value); live(); };
    all('[data-mer]').forEach((i) => { i.oninput = () => { i.nextElementSibling.textContent = i.value; all('[data-mer]').forEach((o) => { M[o.dataset.mer] = Number(o.value); }); live(); }; });
    if (q('[data-meroff]')) q('[data-meroff]').onclick = () => { M.mm = M.me = M.mr = -1; redo(); };
    // ---- 車のまわりを見る: 外側をドラッグで回す、ホイール・2 本指で寄る
    const pts = new Map(); let pd = 0, tap = null;
    e.onpointerdown = (ev) => { if (ev.target !== e) return; pts.set(ev.pointerId, [ev.clientX, ev.clientY]); tap = pts.size === 1 ? [ev.clientX, ev.clientY] : null; pd = 0; try { e.setPointerCapture(ev.pointerId); } catch { /* もう離れた */ } };
    e.onpointermove = (ev) => {
      const o = pts.get(ev.pointerId), C = GM.shopCar; if (!o || !C) return;
      if (pts.size === 1) { C.yaw -= (ev.clientX - o[0]) * 0.008; C.pitch = Math.max(-0.05, Math.min(1.3, C.pitch + (ev.clientY - o[1]) * 0.006)); }
      o[0] = ev.clientX; o[1] = ev.clientY;
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd) zoom(pd / d); pd = d; }
    };
    const zoom = (k) => { const C = GM.shopCar, L = car.spec.geo.L; if (C) C.dist = Math.max(L * 0.75, Math.min(L * 3, C.dist * k)); };
    e.onpointerup = e.onpointercancel = (ev) => {
      pts.delete(ev.pointerId); pd = 0; const t = tap, pk = (tab === 'free' || tab === 'stk' || tab === 'pos') && D.st && D.st.pick; tap = null;
      if (t && pk && ev.type === 'pointerup' && Math.hypot(ev.clientX - t[0], ev.clientY - t[1]) < 7) { const h = pickCar(car, GM.camera, this.box.querySelector('canvas'), ev.clientX, ev.clientY, tab === 'stk'); if (h) pk(h[0], h[1], h[2]); } // 車をタップ: 選んでいる物をそこへ
    };
    e.onwheel = (ev) => { if (ev.target === e) { ev.preventDefault(); zoom(ev.deltaY > 0 ? 1.1 : 1 / 1.1); } };
  }
  // 登録名の欄（車・MS）
  regNameHtml(o, def) { return `<h4>登録名</h4><input class="oc-gtext" type="text" maxlength="16" data-rname value="${esc(o.nm || '')}" placeholder="${esc(def)}" autocomplete="off">`; }
  regNameBind(e, o) { const ip = e.querySelector('[data-rname]'); if (!ip || !o) return; ip.onchange = () => { const n = cleanName(ip.value); if (n) o.nm = n; else delete o.nm; ip.value = n; this.GM.save(); this.toast(n ? `登録名を「${n}」にした` : '登録名を元に戻した', 1.5); }; }
  // MS の修理・登録
  msGarage() {
    const GM = this.GM, m = GM.P.mech;
    if (!m || m.dead || !m.m) { this.close(); return; }
    const k = mechKey(m), mx = m.maxHp || 4200, hurt = Math.max(0, 1 - m.hp / mx), fix = hurt > 0.001 || m.purged || m.fnB || GM.shieldHurt(m) ? 500 + Math.round(hurt * 450) * 10 : 0;
    const wanted = GM.police.level > 0 && (GM.police.mechMode || GM.police.zeon);
    this._revert = null; // 開き直しても、見ている向きはそのまま
    const e = this.open(`<h3>MS の修理・登録</h3><p class="oc-note">${MECH_NAME(k)}　耐久 ${Math.ceil((1 - hurt) * 100)}%</p>
      <div class="oc-gbody"><div class="oc-list"><button type="button" class="oc-item buy" data-fix ${fix && !wanted ? '' : 'disabled'}><b>修理</b><span>${wanted ? 'モビルスーツに追われているあいだは直せない' : fix ? '耐久を全回復。シールドや装備も元に戻す' : '傷んでいるところはない'}</span><em>${yen(fix)}</em></button>
      <button type="button" class="oc-item buy" data-reg ${m.reg ? 'disabled' : ''}><b>${m.reg ? '登録済み' : 'この機体を登録'}</b><span>${m.reg ? 'スマホの「車」から呼べます' : 'スマホの「車」からいつでも呼べる（最大 12 機）'}</span><em>${yen(0)}</em></button></div>${m.reg ? this.regNameHtml(m.reg, MECH_NAME(k)) : ''}</div>
      <div class="oc-gfoot"><span class="oc-wallet">${yen(GM.CS.money)}</span></div>`, 'shop garage' + (this.box.clientHeight > this.box.clientWidth * 0.9 ? ' port' : '') + (this.box.clientHeight < 560 ? ' low' : ''));
    if (!GM.shopMech) GM.shopMech = GM.mechShopView(m);
    this._revert = () => { GM.shopMech = null; };
    e.querySelector('[data-fix]').onclick = () => { if (GM.P.mech === m && !m.dead && GM.spend(fix)) { GM.repairMech(m); GM.save(); this.msGarage(); } };
    e.querySelector('[data-reg]').onclick = () => { if (!m.reg) GM.registerMech(m); this.msGarage(); };
    this.regNameBind(e, m.reg);
    // 機体のまわりを見る: 外側をドラッグで回す、ホイール・2 本指で寄る
    const pts = new Map(); let pd = 0;
    const zoom = (f) => { const C = GM.shopMech; if (C) C.zoom = Math.max(0.45, Math.min(1.5, C.zoom * f)); };
    e.onpointerdown = (ev) => { if (ev.target !== e) return; pts.set(ev.pointerId, [ev.clientX, ev.clientY]); pd = 0; try { e.setPointerCapture(ev.pointerId); } catch { /* もう離れた */ } };
    e.onpointermove = (ev) => {
      const o = pts.get(ev.pointerId), C = GM.shopMech; if (!o || !C) return;
      if (pts.size === 1) { C.yaw -= (ev.clientX - o[0]) * 0.008; C.pitch = Math.max(-0.3, Math.min(1.3, C.pitch + (ev.clientY - o[1]) * 0.006)); }
      o[0] = ev.clientX; o[1] = ev.clientY;
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd) zoom(pd / d); pd = d; }
    };
    e.onpointerup = e.onpointercancel = (ev) => { pts.delete(ev.pointerId); pd = 0; };
    e.onwheel = (ev) => { if (ev.target === e) { ev.preventDefault(); zoom(ev.deltaY > 0 ? 1.1 : 1 / 1.1); } };
  }
  // 裏武器屋
  msShop(s) {
    const GM = this.GM, L = msShopOf(s.cx, s.cz); if (!L) return; const S = GM.sellList(), own = (k) => (GM.CS.ms || []).some((o) => o.k === k);
    const e = this.open(`<h3>裏武器屋</h3><p class="oc-note">買った機体は店の地下から出てきます。登録もされ、スマホの「車」からいつでも呼べます。品ぞろえは店ごとに違います</p><div class="oc-list">${L.ms.map(([k, p]) => `<button type="button" class="oc-item buy" data-t="${k}" ${own(k) ? 'disabled' : ''}><b>${MECH_NAME(k)}</b><span>${own(k) ? '購入済み　' : ''}${MS_INFO[k] ? msCredit(MS_INFO[k], GM.cheats.hml) : k === 'f91' ? '3D モデル: JUSTGAME（CC BY 4.0・改変）' : ''}</span><em>${yen(p)}</em></button>`).join('')}</div><h4>機体を売る　<small>売り値の半額で買い取り</small></h4><p class="oc-note">登録した機体はどこにあっても売れます。登録していない機体は、店の近くに止めれば売れます</p><div class="oc-list">${S.map((o, i) => `<div class="oc-item row"><i class="sw" style="background:#5a6fff"></i><b>${esc(nameOf(o.o, MECH_NAME(o.k)))}　<small>${o.o ? '登録済み' : '店の近くにある機体'}</small></b><button type="button" data-sell="${i}" ${o.price ? '' : 'disabled'}>${o.price ? `${yen(o.price)} で売る` : '買い取り不可'}</button></div>`).join('') || '<p class="oc-note">売れる機体がありません</p>'}</div><p class="oc-wallet">所持金 ${yen(GM.CS.money)}</p>`, 'shop');
    e.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { const [k, p] = L.ms.find((o) => o[0] === b.dataset.t); if (!own(k) && GM.buyMech(k, p)) this.close(); }; });
    // 押しまちがえないよう、もう一度押したら売る
    e.querySelectorAll('[data-sell]').forEach((b) => { b.onclick = () => { if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = '本当に売る？'; return; } GM.sellMech(S[b.dataset.sell]); this.msShop(s); }; });
  }
  dealer(s) {
    const GM = this.GM;
    const e = this.open(`<h3>車屋</h3><p class="oc-note">買った車は店の前に出て、登録されます（スマホから呼べる）</p><div class="oc-list">${PLAYER_CARS.map((t) => `<button type="button" class="oc-item buy" data-t="${t}"><b>${CARS[t].name}</b><span>${CARS[t].desc}</span><em>${yen(CAR_PRICE[t] || 10000)}</em></button>`).join('')}</div><p class="oc-wallet">所持金 ${yen(GM.CS.money)}</p>`, 'shop');
    e.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { const t = b.dataset.t; if (GM.spend(CAR_PRICE[t] || 10000)) { this.close(); GM.buyCar(t, s); } }; });
  }
  home() {
    const GM = this.GM;
    const e = this.open(`<h3>セーフハウス</h3><p class="oc-note">ここは自分の家。ゲームは自動で保存されます</p><div class="oc-list">
      <button type="button" class="oc-item" data-sleep><b>寝る</b><span>朝まで休んで体力を全回復</span></button>
      ${GM.P.car ? '<button type="button" class="oc-item" data-reg><b>乗っている車を登録</b><span>スマホから呼べるようになる</span></button>' : ''}</div>`, 'shop');
    e.querySelector('[data-sleep]').onclick = () => { if (GM.police.level > 0) { GM.toast('追われているときは眠れない', 2); return; } this.close(); GM.sleep(); };
    const r = e.querySelector('[data-reg]'); if (r) r.onclick = () => { GM.registerCar(GM.P.car); this.close(); };
  }

  // ------------------------------------------------------------ 一時停止・タイトル
  pause() {
    const GM = this.GM;
    const e = this.open(`<h3>一時停止</h3><div class="oc-list"><button type="button" class="oc-item" data-go><b>つづける</b></button><button type="button" class="oc-item" data-ph><b>スマホを開く</b><span>地図・仕事・車・設定</span></button></div>
      ${CHEAT_FORM}`, 'pause');
    e.querySelector('[data-go]').onclick = () => { this.close(); GM.lockPointer(); };
    e.querySelector('[data-ph]').onclick = () => this.openPhone('map');
    this.bindCheat(e);
  }
  // チートコード欄（一時停止とスマホの設定の両方）
  bindCheat(e) {
    const GM = this.GM, f = e.querySelector('.oc-cheat'), msg = e.querySelector('.oc-cheat-msg');
    f.onsubmit = (ev) => {
      ev.preventDefault();
      const r = GM.cheat(f.c.value);
      msg.textContent = r ? `チート: ${r}` : 'そのコードはない';
      msg.classList.toggle('ng', !r);
      if (r) { f.c.value = ''; GM.audio.shift && GM.audio.shift(1); }
      f.c.blur(); // スマホのキーボードを閉じる
    };
  }
}
