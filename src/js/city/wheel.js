// 武器ホイール: 武器ボタン（PC は Q）を長押しすると画面中央に出るドーナツ形のメニュー。
// 押したままの指（マウス）を倒した向きのスロットが選ばれ、離すと持ちかえる。まん中のまま離すと何も変えない。短く押したときは、これまでどおり次の武器
import { WEAPONS, WEAPON_ORDER } from './weapons.js';

const HOLD = 180, DEAD = 16, REACH = 28; // 長押し(ms)・倒したとみなす距離・スティックの半径(px)
export const RO = 200, RI = 106, GAP = 3.2;
// 武器の形（横向き、120×48）。a: 本体、b: 暗い部品、c: 明るい線
const ART = {
  fist: { a: 'M40 16q0-5 5-5h7q4 0 5 3q2-4 7-4q5 0 6 4q2-3 6-3q5 0 6 5q2-2 5-1q4 1 4 6v11q0 10-11 11H56q-6 0-9-4l-9-11q-3-4 0-7q3-3 7 0l3 3V16z', b: 'M56 14v13h2.200V14zM69 14v13h2.200V14zM81 16v11h2.200V16z', c: 'M47 30h30' },
  pistol: { a: 'M34 12h52q3 0 3 3v8H62l-3 5h-9l-5 15q-1 2-3 2H31q-3 0-2-3l6-19h-2q-2 0-2-2v-6q0-3 3-3z', b: 'M52 24h8l-2 3h-7zM84 9h3v3h-3zM35 9h5v3h-5zM36 29l8 1-3 9-8-1z', c: 'M38 18h46M40 14v7M43 14v7M46 14v7' },
  smg: { a: 'M30 13h54v5h14v5H84v3H68v0l3 17q0 2-2 2h-8q-2 0-2-2l-1-16h-6l-4 13q-1 2-3 2h-7q-3 0-2-3l4-13h-9q-2 0-2-2V13z', b: 'M12 14h18v4H17v12h-5zM40 9h28v4H40zM60 30l8-1 2 12h-9z', c: 'M46 19h34M74 15v8M78 15v8' },
  shotgun: { a: 'M8 20l24-6h72v6H76v7H52l-4 0q-3 0-5 3l-3 4H28l4-8-20 9q-4 1-4-3z', b: 'M56 20h26v8H56zM102 11h3v3h-3zM44 27h9l-3 5h-8z', c: 'M36 17h66M60 22v4M64 22v4M68 22v4M72 22v4M76 22v4' },
  rifle: { a: 'M6 17l18-3h58v3h28v4H82v5H64l5 14q0 2-2 3l-7 1q-2 0-3-2l-6-16h-6l-4 12q-1 2-3 2h-7q-2 0-2-2l4-13h-9L8 31q-2 0-2-2z', b: 'M34 9h26v5H34zM78 12h3v3h-3zM100 13h3v5h-3zM58 27l5 0 5 13-7 1z', c: 'M30 18h48M66 22h14M10 21h12' },
  sniper: { a: 'M4 21l22-5h50v3h40v3H76v4H54l-3 0-5 7h-8l3-7H31L8 33q-3 0-3-2z', b: 'M32 6h34q3 0 3 3v2q0 3-3 3H32q-3 0-3-3V9q0-3 3-3zM40 14h4v3h-4zM56 14h4v3h-4zM112 17h5v7h-5zM56 26h9v8h-9zM84 23l-6 15h3l7-15zM90 23l4 15h3l-3-15z', c: 'M34 9h28M30 20h44' },
  rocket: { a: 'M6 14l8 3h70v10H14l-8 3zM84 15l10-1 14 8-14 8-10-1z', b: 'M38 27h8l-3 12q-1 2-3 2h-5q-2 0-1-3zM60 27h7l-2 9q0 2-2 2h-4q-2 0-2-2zM46 9h14v8H46z', c: 'M20 20h60M94 16v12' },
  homing: { a: 'M6 12h84q3 0 3 3v14q0 3-3 3H6zM93 15l8 0 9 7-9 7h-8z', b: 'M36 32h8l-3 9q-1 2-3 2h-5q-2 0-1-3zM58 32h7l-2 7q0 2-2 2h-4q-2 0-2-2zM42 4h22v8H42zM12 8h6v4h-6z', c: 'M12 17h76M12 27h76M48 8h10' },
};
const pt = (r, a) => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
export function sector(ri, ro, a0, a1) { // すき間が内がわと外がわで同じ太さになる扇形
  if (a1 - a0 > 6.28) return [ro, ri].map((r, i) => `M0 ${-r}A${r} ${r} 0 0 ${1 - i} 0 ${r}A${r} ${r} 0 0 ${1 - i} 0 ${-r}Z`).join(''); // 素手だけ: 1 周の輪
  const go = GAP / ro, gi = GAP / ri;
  return `M${pt(ro, a0 + go)}A${ro} ${ro} 0 0 1 ${pt(ro, a1 - go)}L${pt(ri, a1 - gi)}A${ri} ${ri} 0 0 0 ${pt(ri, a0 + gi)}Z`;
}
export const weaponArt = (w) => { const g = ART[w]; return `<path class="a" d="${g.a}"/><path class="b" d="${g.b}"/><path class="c" d="${g.c}"/>`; };

export class WeaponWheel {
  // api: { guns(): 弾数の表, clip(): 装填数の表, current(): 今の武器, set(w), next(dir) }
  constructor(box, api, touch) {
    this.box = box; this.api = api; this.touch = touch; this.open = false; this.t0 = 0; this.x = this.y = 0; this.sel = null; this.timer = 0;
    this.el = document.createElement('div'); this.el.className = 'oc-wheel'; this.el.hidden = true; box.appendChild(this.el);
  }
  // 押した。cx, cy: 押した場所（box の中の px。PC では無し）
  press(dir, cx, cy) {
    this.release(true); this.dir = dir; this.down = true; this.x = this.y = 0; this.cx = cx; this.cy = cy;
    this.timer = setTimeout(() => this.show(), HOLD);
  }
  move(dx, dy) { // 押してからの動き（足していく）
    if (!this.down) return;
    this.x += dx; this.y += dy;
    if (!this.open) { if (this.touch && Math.hypot(this.x, this.y) > DEAD * 1.4) this.show(); return; } // すぐ倒しても開く
    const d = Math.hypot(this.x, this.y); if (!this.touch && d > 90) { this.x *= 90 / d; this.y *= 90 / d; } // マウスは行きすぎない
    this.pick();
  }
  step(dir) { // 開いている間のマウスホイール: 持っている武器を順に選ぶ
    const L = this.list, n = L.length; const i = (L.indexOf(this.sel || this.api.current()) + dir + n) % n, a = i * Math.PI * 2 / n; this.x = Math.sin(a) * 60; this.y = -Math.cos(a) * 60; this.pick();
  }
  release(cancel = false) {
    clearTimeout(this.timer); if (!this.down) return;
    this.down = false;
    if (!this.open) { if (!cancel) this.api.next(this.dir); return; }
    this.open = false; this.el.classList.remove('in'); this.el.hidden = true;
    if (!cancel && this.sel) this.api.set(this.sel);
  }
  show() {
    if (!this.down || this.open) return;
    clearTimeout(this.timer); this.open = true;
    const G = this.own = { fist: 1, ...this.api.guns() }, C = this.api.clip(), cur = this.api.current();
    this.list = WEAPON_ORDER.filter((w) => w in G); // 持っている武器だけ。上から時計回りに等分
    const n = this.list.length, st = Math.PI * 2 / n, iw = n > 7 ? 82 : n > 5 ? 91 : 104;
    const slots = this.list.map((w, i) => {
      const W = WEAPONS[w], a = i * st, m = (RO + RI) / 2, x = Math.sin(a) * m, y = -Math.cos(a) * m, num = W.melee ? '∞' : `${C[w] ?? Math.min(W.mag, G[w])}<tspan class="r"> / ${Math.max(0, G[w] - (C[w] ?? Math.min(W.mag, G[w])))}</tspan>`;
      return `<g class="s${!W.melee && !G[w] ? ' dry' : ''}${w === cur ? ' cur' : ''}" data-w="${w}"><path class="bg" d="${sector(RI, RO, a - st / 2, a + st / 2)}"/><path class="rim" d="${sector(RO + 5, RO + 9, a - st / 2, a + st / 2)}"/>
        <svg x="${(x - iw / 2).toFixed(1)}" y="${(y - iw * 0.2 - 9).toFixed(1)}" width="${iw}" height="${iw * 0.4}" viewBox="0 0 120 48">${weaponArt(w)}</svg><text class="am" x="${x.toFixed(1)}" y="${(y + 25).toFixed(1)}">${num}</text></g>`;
    }).join('');
    const S = Math.min(470, this.box.clientHeight * 0.88, this.box.clientWidth * 0.94);
    this.el.innerHTML = `<svg class="ring" viewBox="-216 -216 432 432" style="width:${S}px;height:${S}px"><circle class="hub" r="${RI - 9}"/><circle class="tick" r="${RI - 5}"/>${slots}<path class="ptr" d="M0 ${-RI + 3}l9 12h-18z"/>
      <text class="nm" y="-34"></text><text class="no2" y="2"></text><g class="bars"></g><text class="tip" y="82"></text></svg>${this.touch && this.cx !== undefined ? `<i class="pad" style="left:${this.cx}px;top:${this.cy}px"><s></s></i>` : ''}`;
    this.g = [...this.el.querySelectorAll('.s')]; const q = (s) => this.el.querySelector(s); this.p = { ptr: q('.ptr'), nm: q('.nm'), am: q('.no2'), bars: q('.bars'), tip: q('.tip'), knob: q('.pad s') };
    this.sel = undefined; this.el.hidden = false; void this.el.offsetWidth; this.el.classList.add('in'); this.pick();
  }
  pick() {
    const d = Math.hypot(this.x, this.y), n = this.list.length, on = d > DEAD, a = Math.atan2(this.x, -this.y);
    if (this.p.knob) { const k = Math.min(1, REACH / Math.max(1, d)); this.p.knob.style.transform = `translate(${this.x * k}px,${this.y * k}px)`; }
    this.p.ptr.style.opacity = on ? 1 : 0; if (on) this.p.ptr.setAttribute('transform', `rotate(${(a * 180 / Math.PI).toFixed(1)})`);
    const w = on ? this.list[((Math.round(a / (Math.PI * 2 / n)) % n) + n) % n] : null;
    if (w === this.sel) return;
    this.sel = w; if (w && this.touch && navigator.vibrate) navigator.vibrate(6);
    for (const g of this.g) g.classList.toggle('on', g.dataset.w === w);
    this.info(w);
  }
  // まん中の文字（選んでいる物の説明）
  info(w) {
    const v = w || this.api.current(), W = WEAPONS[v], C = this.api.clip(), G = this.own;
    this.p.nm.textContent = W.name; this.p.nm.classList.toggle('long', W.name.length > 8); const cl = C[v] ?? Math.min(W.mag || 0, G[v] || 0);
    this.p.am.innerHTML = W.melee ? '近接' : `${cl}<tspan class="r"> / ${Math.max(0, G[v] - cl)}</tspan>`;
    // 威力・連射・射程（いちばん強い武器を 1 とした目安）
    const f = (x) => Math.max(0.06, Math.min(1, x)), dmg = W.rocket ? 1 : f(Math.sqrt((W.dmg * (W.pellets || 1)) / 190)), sp = f(Math.sqrt(0.075 / W.rate)), rg = W.melee ? 0.04 : f(Math.sqrt(W.range / 620));
    this.p.bars.innerHTML = [['威力', dmg], ['連射', sp], ['射程', rg]].map(([t, k], i) => `<text x="-50" y="${25 + i * 15}">${t}</text><rect x="-20" y="${18.500 + i * 15}" width="70" height="5" rx="2.500"/><rect class="v" x="-20" y="${18.500 + i * 15}" width="${(70 * k).toFixed(1)}" height="5" rx="2.500"/>`).join('');
    this.p.tip.textContent = v === this.api.current() ? '装備中' : '離して装備';
  }
}
