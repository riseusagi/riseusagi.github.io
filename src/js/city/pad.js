// コントローラー（Gamepad API の標準配置）。ボタンは今のキー・マウスの入力に読みかえ、スティックとトリガーは倒した量のまま渡す
// 使っている間だけ on（キー・マウス・画面に触れると戻る）。画面の案内もボタンの名前に変える
const DEAD = 0.18;
const [A, B, X, Y, LB, RB, LT, RT, BACK, START, L3, R3, UP, DOWN, LEFT, RIGHT] = Array.from({ length: 16 }, (_, i) => i);
const NAMES = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'ビュー', 'メニュー', 'L3', 'R3', '十字上', '十字下', '十字左', '十字右'],
  ps: ['×', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'クリエイト', 'オプション', 'L3', 'R3', '十字上', '十字下', '十字左', '十字右'],
  nin: ['A', 'B', 'X', 'Y', 'L', 'R', 'ZL', 'ZR', '－', '＋', 'L3', 'R3', '十字上', '十字下', '十字左', '十字右'],
};
// Joy-Con 1 本の横持ち（レールが上）。ブラウザは横向きに直して渡す: 0 下・1 右・2 左・3 上、4 SL、5 SR、6 ZL / 7 ZR、8 L / R、9 －/＋、10 スティック押し
// スティックが 1 本でボタンも足りないので、SL を押している間は別の割り当て（スティックは視点、4 つのボタンは十字）になる
const ONE = { L: ['◀', '▼', '▲', '▶', 'SL', 'SR', 'ZL', 'ZL', 'L', '－', 'スティック押し'], R: ['A', 'X', 'B', 'Y', 'SL', 'SR', 'ZR', 'ZR', 'R', '＋', 'スティック押し'] };
const LAY = {
  base: { 0: A, 1: B, 2: X, 3: Y, 5: RT, 7: LT, 8: BACK, 9: START, 10: L3 },
  car: { 0: A, 1: LT, 2: X, 3: Y, 5: RT, 7: RB, 8: LB, 9: START, 10: B },
  sl: { 0: DOWN, 1: RIGHT, 2: LEFT, 3: UP, 5: RB, 7: LB, 8: BACK, 9: START, 10: R3 },
  mech: { 0: A, 1: B, 2: X, 3: Y, 5: RT, 7: LT, 8: RB, 9: START, 10: L3 }, // SL＋L / R は下降
  menu: { 0: A, 1: B, 2: X, 3: Y, 4: LB, 5: RB, 7: RT, 8: LT, 9: START, 10: L3 },
};
// 右の Joy-Con は文字があるので、A ジャンプ・B しゃがむ・X 操作・Y 乗る に合わせる
LAY.slm = { ...LAY.sl, 5: RT, 7: LT, 8: LB }; // 機体は視点を動かしながら撃てるように
const layR = { mech: { ...LAY.mech, 1: X, 2: B }, base: { ...LAY.base, 1: X, 2: B }, menu: { ...LAY.menu, 1: X, 2: B } };
const hand = (g) => (/057e.*2006|joy-?con \(?l\)?(?!\w|\+|\/)/i.test(g.id) ? 'L' : /057e.*2007|joy-?con \(?r\)?(?!\w)/i.test(g.id) ? 'R' : '');
// 乗り物ごとの割り当て。h 押している間のキー、p 押した瞬間のキー、l / r マウスの左・右
const MAP = {
  foot: { [A]: { h: 'Space', p: 'Space' }, [B]: { h: 'KeyC', p: 'KeyC' }, [X]: { h: 'KeyE', p: ['KeyE', 'KeyR'] }, [Y]: { p: 'KeyF' }, [RT]: { l: 1 }, [LT]: { r: 1 }, [DOWN]: { p: 'KeyV' } },
  car: { [A]: { l: 1 }, [B]: { r: 1, h: 'KeyH' }, [X]: { h: 'KeyE', p: ['KeyE', 'KeyR'] }, [Y]: { p: 'KeyF' }, [RB]: { h: 'Space' }, [LB]: { h: 'ShiftLeft' }, [UP]: { p: 'KeyV' }, [R3]: { h: 'KeyC' }, [RIGHT]: { h: 'KeyJ' } },
  // MS: ZR 射撃・ZL サーベル・R 上昇・L 下降、ほかの武装は A（特別な装備）B（頭部バルカン）X（構えて撃つ 2 つ目の武器）
  mech: { [RT]: { l: 1 }, [LT]: { p: 'KeyE' }, [RB]: { h: 'Space' }, [LB]: { h: 'KeyC' }, [A]: { h: 'KeyR', p: 'KeyR' }, [B]: { h: 'KeyZ' }, [RIGHT]: { p: 'KeyX' }, [X]: { l: 1, r: 1 }, [Y]: { p: 'KeyF' }, [R3]: { r: 1 }, [UP]: { p: 'KeyV' }, [L3]: { h: 'ShiftLeft' } },
  raf: { [RT]: { l: 1 }, [LT]: { r: 1 }, [RB]: { h: 'Space' }, [LB]: { h: 'ShiftLeft' }, [Y]: { p: 'KeyF' }, [UP]: { p: 'KeyV' } },
  pass: { [Y]: { p: 'KeyF' } },
  free: { [A]: { h: 'Space' }, [B]: { h: 'KeyQ' }, [RB]: { h: 'ShiftLeft' } },
  photo: { [RT]: { l: 1 }, [A]: { l: 1 }, [LT]: { r: 1 }, [Y]: { p: 'KeyF' }, [B]: { p: 'KeyF' }, [LEFT]: { p: 'KeyA' }, [RIGHT]: { p: 'KeyD' } },
};
// 案内の文の読みかえ（数字はボタン）
const LS = '左スティック', RS = '右スティック';
const WORD = {
  foot: { 'W/S': LS, 'A/D': LS, 'A/D/S': LS, WASD: LS, Space: A, Shift: '倒しきると', 左クリック: RT, 右クリック: LT, マウス: RS, F: Y, E: X, R: X, C: B, Q: RB, G: LB, Tab: BACK },
  car: { 'W/S': [RT, LT], 'A/D': LS, 'A/D/S': LS, WASD: LS, 'Space/Shift': [RB, LB], Space: RB, Shift: LB, 左クリック: A, 右クリック: B, マウス: RS, W: RT, S: LT, F: Y, E: X, R: X, V: UP, B: LEFT, C: R3, H: B, Tab: BACK },
  mech: { 右クリックで構えて左クリック: X, WASD: LS, 'W/S': LS, 'A/D': LS, Space: RB, Shift: '倒しきると', 左クリック: RT, 右クリック: R3, マウス: RS, S: 'スティック下', F: Y, E: LT, R: A, Q: LB, C: LB, X: RIGHT, Z: B, V: UP, Tab: BACK },
};
WORD.raf = { ...WORD.mech, 右クリックで構えて左クリック: undefined, Shift: LB, 右クリック: LT }; WORD.pass = WORD.photo = WORD.free = WORD.foot;
const TOK = /右クリックで構えて左クリック|WASD|W\/S|A\/D\/S|A\/D|Space\/Shift|Space|Shift|左クリック|右クリック|マウス|Tab|(?<![\p{L}0-9\-.])[A-Z](?![A-Za-z0-9\-])/gu;
const LETTER = /^[A-Z]$/;

export class Pad {
  // api: { mode(): foot / car / mech / raf / pass / free / photo, started(), paused(), look(dx, dy)（ラジアン）, wheel, act, canWheel(), next(d), zoom(d), scoped(), radio(), shake(), pressed }
  constructor(GM, box, ui, api) {
    this.GM = GM; this.box = box; this.ui = ui; this.api = api;
    this.on = false; this.x = this.y = this.mag = 0; this.lt = this.rt = 0; this.keys = new Set(); this.l = this.r = false;
    this.was = []; this.block = new Set(); this.md = ''; this.style = 'xbox'; this.one = ''; this.lat = {}; this.rep = {}; this.sh = 0; this.told = false;
    const off = (e) => { if (this.on && e.isTrusted !== false) this.set(false); };
    addEventListener('keydown', off); box.addEventListener('pointerdown', off, true);
    let mv = 0; addEventListener('mousemove', (e) => { if (!this.on || e.isTrusted === false) return; mv += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0); if (mv > 60) { mv = 0; this.set(false); } });
    addEventListener('gamepaddisconnected', () => { if (this.on) { this.set(false); if (api.started() && !GM.paused) ui.pause(); ui.toast('コントローラーが外れた', 3); } });
  }
  set(on) {
    if (this.on === on) return; this.on = on; this.box.classList.toggle('pad', on);
    if (!on) { this.idle(); this.focus(null); if (this.api.wheel.padDown) { this.api.wheel.padDown = false; this.api.wheel.release(true); } if (this.api.act.padDown) { this.api.act.padDown = false; this.api.act.release(true); } }
    this.ui.relabel();
  }
  idle() { this.x = this.y = this.mag = this.lt = this.rt = 0; this.keys.clear(); this.l = this.r = false; }
  name(b) {
    if (!this.one) return (NAMES[this.style] || NAMES.xbox)[b];
    const T = ONE[this.one], f = (l) => { const k = Object.keys(l).find((i) => l[i] === b); return k === undefined ? null : T[k]; }, m = this.api.mode();
    return f(this.lays(this.nameLay || LAY[m === 'car' ? m : m === 'mech' || m === 'raf' ? 'mech' : 'base'])) || `SL＋${f((this.nameLay ? this.nameLay === LAY.mech : m === 'mech' || m === 'raf') ? LAY.slm : LAY.sl) || ''}`;
  }
  lays(l) { return this.one !== 'R' ? l : l === LAY.base ? layR.base : l === LAY.mech ? layR.mech : l === LAY.menu ? layR.menu : l; }
  // 決定・戻る: A と B。文字のない左の Joy-Con 1 本は、右のボタンが決定
  get ok() { return this.one === 'L' ? B : A; }
  get no() { return this.one === 'L' ? A : B; }
  // どのコントローラーかを見分ける（設定でボタンの表示を選んでいれば、そちら）
  detect(g, pair) {
    const f = this.GM.CS.opt.padSty, id = g.id, one = pair ? '' : hand(g);
    const s = one || pair ? 'nin' : f && f !== 'auto' ? f : /054c|dualsense|dualshock|playstation/i.test(id) || /^wireless controller/i.test(id) ? 'ps' : /057e|20d6|nintendo|switch|joy-?con|pro controller/i.test(id) ? 'nin' : 'xbox';
    if (s !== this.style || one !== this.one) { this.style = s; this.one = one; this.lat = {}; this.was = []; if (this.on) this.ui.relabel(); }
  }
  // 標準配置の 16 個のボタン（0〜1）とスティック 4 軸にそろえる
  read(g, pair, menu) {
    const raw = (p, i) => { const b = p.buttons[i]; return b ? (typeof b === 'object' ? Math.max(b.value || 0, b.pressed ? 1 : 0) : b) : 0; }, tr = (p, i) => { const b = p.buttons[i]; return b ? (typeof b === 'object' ? b.value || (b.pressed ? 1 : 0) : b) : 0; };
    const V = new Array(16).fill(0), ax = [0, 1, 2, 3].map((i) => g.axes[i] || 0);
    if (pair) { // 左右が別々に見えるブラウザ: 横持ち用に回された向きを戻して 1 つにする
      const [l, r] = pair, put = (p, m) => { for (const i in m) V[m[i]] = raw(p, +i); };
      put(l, { 0: LEFT, 1: DOWN, 2: UP, 3: RIGHT, 6: LT, 8: LB, 9: BACK, 10: L3 }); put(r, { 0: A, 1: X, 2: B, 3: Y, 7: RT, 8: RB, 9: START, 10: R3 });
      return { V, ax: [-(l.axes[1] || 0), l.axes[0] || 0, r.axes[1] || 0, -(r.axes[0] || 0)] };
    }
    if (this.one) {
      const md = this.api.mode(), sl = !menu && raw(g, 4) > 0.5, lay = this.lays(menu ? LAY.menu : sl ? (md === 'mech' || md === 'raf' ? LAY.slm : LAY.sl) : LAY[md === 'car' ? md : md === 'mech' || md === 'raf' ? 'mech' : 'base']);
      for (let i = 0; i < 11; i++) { // 押した時の割り当てのまま、離すまで変えない
        const v = i === 7 ? Math.max(raw(g, 6), raw(g, 7)) : i === 6 ? 0 : raw(g, i);
        if (v > 0.5) { if (this.lat[i] === undefined) this.lat[i] = lay[i] ?? -1; if (this.lat[i] >= 0) V[this.lat[i]] = 1; } else delete this.lat[i];
      }
      const look = !menu && (sl || md === 'photo' || (md === 'foot' && V[LT] > 0.5)); // 構えている間もスティックは視点
      return { V, ax: look ? [0, 0, ax[0], ax[1]] : [ax[0], ax[1], 0, 0] };
    }
    for (let i = 0; i < 16; i++) V[i] = i === LT || i === RT ? tr(g, i) : raw(g, i);
    if (g.mapping !== 'standard' && this.style === 'nin') { // 並べ直さないブラウザ: 12 と 13 はホームと撮影。十字は最後の軸に入る
      V[UP] = V[DOWN] = V[LEFT] = V[RIGHT] = 0; const h = g.axes.length >= 10 ? g.axes[9] : 9;
      if (h >= -1.05 && h <= 1.05) { const n = Math.round((h + 1) * 3.5); V[UP] = n === 7 || n <= 1 ? 1 : 0; V[RIGHT] = n >= 1 && n <= 3 ? 1 : 0; V[DOWN] = n >= 3 && n <= 5 ? 1 : 0; V[LEFT] = n >= 5 && n <= 7 ? 1 : 0; }
    }
    if (this.style === 'nin') { [V[A], V[B]] = [V[B], V[A]]; [V[X], V[Y]] = [V[Y], V[X]]; } // 任天堂は A と B・X と Y の場所が逆。場所ではなく、書いてある文字に合わせる
    return { V, ax };
  }
  // 案内の文を、いまの割り当てのボタン名に。soft: お知らせ・チャットも通る所なので、1 文字のキーは「F で」の形だけ
  text(t, soft) {
    if (!this.on || typeof t !== 'string') return t;
    const w = WORD[this.api.mode()] || WORD.foot, nm = (v) => (this.one && v === LS ? 'スティック' : this.one && v === RS ? 'SL＋スティック' : Array.isArray(v) ? v.map((b) => this.name(b)).join('/') : typeof v === 'number' ? this.name(v) : v);
    return t.replace(/Space で(、?)パラシュート/g, (_, c) => `${this.name(A)} で${c}パラシュート`).replace(TOK, (k, i, s) => {
      if (k.length > 9 && w[k] === undefined) return `${nm(w.右クリック)}で構えて${nm(w.左クリック)}`;
      if (w[k] === undefined || (soft && LETTER.test(k) && !/^ (で|を|キー|長押し)/.test(s.slice(i + 1)))) return k;
      if (/^(ビ|メ|十)/.test(s.slice(i - 1, i))) return k;
      return nm(w[k]);
    });
  }
  // 毎フレームの最初に呼ぶ（dt は本当の時間）
  poll(dt) {
    const L = navigator.getGamepads ? navigator.getGamepads() : []; let g = null;
    for (const p of L) if (p && p.connected && p.buttons.length >= 10 && (!g || p.timestamp > g.timestamp)) g = p;
    if (!g) { if (this.on) this.set(false); return; }
    const jl = [...L].find((p) => p && p.connected && hand(p) === 'L'), jr = [...L].find((p) => p && p.connected && hand(p) === 'R'), pair = hand(g) && jl && jr ? [jl, jr] : null;
    this.detect(g, pair);
    const menu = !this.api.started() || this.GM.paused, { V, ax } = this.read(g, pair, menu), FULL = this.style === 'nin' ? 0.85 : 0.94; // Joy-Con は端まで倒しても 1 に届かないことがある
    const st = (i) => { const x = ax[i], y = ax[i + 1], m = Math.hypot(x, y), k = m < DEAD ? 0 : Math.min(1, (m - DEAD) / (FULL - DEAD)) / m; return [x * k, y * k, m < DEAD ? 0 : Math.min(1, (m - DEAD) / (FULL - DEAD))]; };
    const ls = st(0), rs = st(2), val = (i) => V[i];
    const now = []; for (let i = 0; i < 16; i++) now[i] = val(i) > (i === LT || i === RT ? 0.25 : 0.5);
    if (document.hidden) { this.idle(); this.was = now; return; }
    if (!this.on && (ls[2] > 0.3 || rs[2] > 0.3 || now.some((v, i) => v && !this.was[i]))) {
      this.set(true); if (!this.told && this.api.started()) { this.told = true; this.ui.toast('コントローラーで操作中。ボタンの一覧はスマホの「設定」にあります', 4); }
    }
    if (!this.on) { this.was = now; return; }
    const md = menu ? 'menu' : this.api.mode();
    // 場面が変わったとき、押したままのボタンは離すまで効かせない（アクセルを踏んだまま降りて撃つ、など）
    if (md !== this.md) { this.md = md; for (let i = 0; i < 16; i++) if (now[i]) this.block.add(i); this.ui.relabel(); }
    for (const i of this.block) if (!now[i]) this.block.delete(i);
    const dn = (i) => now[i] && !this.block.has(i), hit = (i) => dn(i) && !this.was[i], up = (i) => !now[i] && this.was[i];
    this.idle();
    if (menu) { this.endWheels(true); this.menu(dt, ls, rs, dn, hit); this.was = now; return; }
    this.game(dt, md, ls, rs, dn, hit, up, val); this.was = now;
    // 振動: 画面の揺れが強まった瞬間
    const s = this.api.shake(), H = g.vibrationActuator;
    if (s > this.sh + 0.12 && H && H.playEffect && this.GM.CS.opt.padVib !== '0') H.playEffect('dual-rumble', { duration: 90 + Math.min(1, s) * 260, strongMagnitude: Math.min(1, s * 0.8), weakMagnitude: Math.min(1, s * 0.5) }).catch(() => {});
    this.sh = s;
  }
  endWheels(cancel) { for (const w of [this.api.wheel, this.api.act]) if (w.padDown) { w.padDown = false; w.release(cancel || !this.api.canWheel()); } }
  game(dt, md, ls, rs, dn, hit, up, val) {
    const api = this.api, M = MAP[md] || MAP.foot;
    this.x = ls[0]; this.y = -ls[1]; this.mag = ls[2];
    if (md === 'car') { const tr = (i) => (this.block.has(i) ? 0 : Math.max(0, (val(i) - 0.06) / 0.94)); this.rt = tr(RT); this.lt = tr(LT); this.x = Math.sign(ls[0]) * Math.abs(ls[0]) ** 1.4; }
    for (const i in M) {
      const m = M[i], b = +i; if (!dn(b)) continue;
      if (m.h) this.keys.add(m.h); if (m.l) this.l = true; if (m.r) this.r = true;
      if (m.p && hit(b)) for (const c of [].concat(m.p)) api.pressed.add(c);
    }
    if (hit(START)) { this.ui.pause(); return; }
    if (hit(BACK)) { this.ui.openPhone('map'); return; }
    if (md === 'foot') {
      const W = api.wheel, Q = api.act;
      if (hit(RB) && api.canWheel()) { this.endWheels(true); W.press(1); W.padDown = true; }
      if (hit(LB) && api.canWheel()) { this.endWheels(true); Q.press(1); Q.padDown = true; }
      if (up(RB) && W.padDown) { W.padDown = false; W.release(!api.canWheel()); }
      if (up(LB) && Q.padDown) { Q.padDown = false; Q.release(!api.canWheel()); }
      const O = W.open ? W : Q.open ? Q : null;
      if (O) { if (rs[2] > 0.5) { O.x = rs[0] * 90; O.y = rs[1] * 90; O.pick(); } this.l = this.r = false; return; }
      if (hit(LEFT)) api.next(-1); if (hit(RIGHT)) api.next(1);
      if (api.scoped() && (dn(UP) || dn(DOWN))) api.zoom((dn(UP) ? -1 : 1) * dt * 8);
    }
    if ((md === 'car' && hit(LEFT)) || (md === 'pass' && hit(LEFT))) api.radio();
    if ((md === 'photo' || md === 'car') && (dn(DOWN) || (md === 'photo' && dn(UP)))) api.zoom((dn(DOWN) ? 1 : -1) * dt * 8);
    // スティックが 1 本のときは、曲がった方へ視点もゆっくり回す
    if (this.one && !rs[2] && ls[2] && (md === 'foot' || md === 'mech' || md === 'raf')) api.look(ls[0] * dt * 1.1, 0);
    if (rs[2] > 0) { const k = rs[2] ** 0.9 * Number(this.GM.CS.opt.padSens ?? 1) * dt, inv = this.GM.CS.opt.padInv === '1' ? -1 : 1; api.look(rs[0] * k * 3.3, rs[1] * k * 2.3 * inv); }
  }

  // ------------------------------------------------------------ メニュー: 十字・左スティックで選び、決定・戻る
  root() { const v = (e) => e && !e.hidden; const b = this.box; return b.querySelector('.mbk') || [...b.querySelectorAll('.oc-panel')].find(v) || b.querySelector('.g3d-ov'); }
  items(R) { return [...R.querySelectorAll('button, input, select, summary, a[href], textarea')].filter((e) => !e.disabled && e.type !== 'hidden' && !e.closest('.oc-tabs') && !(e.tagName !== 'SUMMARY' && e.closest('details:not([open])')) && !e.matches('.oc-x, .mbk-x') && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'); }
  focus(e) {
    if (this.f && this.f !== e) this.f.classList.remove('pad-f');
    this.f = e; if (!e) return; e.classList.add('pad-f'); e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); this.mark(e);
  }
  mark(e) { const r = e.getBoundingClientRect(); this.at = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  menu(dt, ls, rs, dn, hit) {
    const R = this.root(); if (!R) { this.focus(null); return; }
    const ui = this.ui, map = ui.isOpen && ui.phoneTab === 'map' && ui.bigMapCv && ui.bigMapCv.isConnected ? ui.bigMapCv : null;
    // 画面が作りなおされたら、前に選んでいた場所のいちばん近くへ
    if (!this.f || !R.contains(this.f) || !this.f.getClientRects().length) {
      const L = this.items(R), same = this.rootEl === R && this.at && this.tab === ui.phoneTab; let b = null, bd = 1e18;
      if (same) for (const e of L) { const r = e.getBoundingClientRect(), d = (r.left + r.width / 2 - this.at.x) ** 2 + (r.top + r.height / 2 - this.at.y) ** 2; if (d < bd) { bd = d; b = e; } }
      this.rootEl = R; this.tab = ui.phoneTab; this.focus(b || (map ? null : L.find((e) => e.matches('.btn-primary, .oc-item')) || L[0]) || null);
    }
    if (hit(START) || hit(this.no) || hit(BACK)) {
      const f = document.activeElement; if (f && /INPUT|TEXTAREA/.test(f.tagName)) f.blur();
      const x = R.matches('.mbk') ? R.querySelector('.mbk-x') : null; if (x) x.click(); else if (ui.isOpen) ui.close(); else if (hit(START)) { const g = R.querySelector('.btn-primary'); if (g) g.click(); }
      this.focus(null); return;
    }
    const T = [...R.querySelectorAll('.oc-tabs button')], tn = hit(RB) ? 1 : hit(LB) ? -1 : 0;
    if (tn && T.length) { const i = T.findIndex((b) => b.classList.contains('on')); this.focus(null); this.at = null; T[(i + tn + T.length) % T.length].click(); return; }
    if (map) { // 地図: 左スティックで動かし、トリガーで拡大縮小、決定でまん中に目印
      const M = ui.bigMap, z = (dn(RT) ? 1 : 0) - (dn(LT) ? 1 : 0);
      if (ls[2] || z) { const v = 700 * dt * (map.width / Math.max(1, map.clientWidth)) / M.scale; M.cx -= ls[0] * v; M.cz += ls[1] * v; if (z) M.scale = Math.max(0.014, Math.min(2.4, M.scale * Math.exp(z * dt * 1.8))); ui.drawBig(); if (ls[2]) this.focus(null), this.at = null; }
      this.cross(map);
      if (!this.f && hit(this.ok)) { const p = this.GM.places, w = p.waypoint, near = w && Math.hypot(w.x - M.cx, w.z - M.cz) * M.scale < 14; p.waypoint = near ? null : { x: M.cx, z: M.cz, col: 0xff5ad8, r: 4, label: '目印' }; ui._pinT = performance.now(); p.aim(); ui.drawBig(); return; }
      if (hit(X)) { const f = this.GM.focusPos(); M.cx = f.x; M.cz = f.z; ui.drawBig(); }
    }
    if (rs[2]) { let e = this.f || R; while (e && e !== this.box && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; const S = e && e !== this.box ? e : [...R.querySelectorAll('*')].find((q) => q.scrollHeight > q.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(q).overflowY)); if (S) S.scrollTop += rs[1] * 1100 * dt; }
    // 押しっぱなしで送る
    const dir = (n, on) => { if (!on) { this.rep[n] = 0; return false; } const t = this.rep[n] || 0; this.rep[n] = t + dt; if (t === 0) return true; if (t + dt > 0.42) { this.rep[n] = 0.32; return true; } return false; };
    const sx = map ? 0 : ls[0], sy = map ? 0 : ls[1], dx = (dir('r', dn(RIGHT) || sx > 0.6) ? 1 : 0) - (dir('l', dn(LEFT) || sx < -0.6) ? 1 : 0), dy = (dir('d', dn(DOWN) || sy > 0.6) ? 1 : 0) - (dir('u', dn(UP) || sy < -0.6) ? 1 : 0);
    const f = this.f;
    if (dx && f && f.type === 'range') { if (dx > 0) f.stepUp(Math.max(1, Math.round((f.max - f.min) / (f.step || 1) / 25))); else f.stepDown(Math.max(1, Math.round((f.max - f.min) / (f.step || 1) / 25))); f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); return; }
    if (dx && f && f.tagName === 'SELECT') { f.selectedIndex = Math.max(0, Math.min(f.options.length - 1, f.selectedIndex + dx)); f.dispatchEvent(new Event('change', { bubbles: true })); return; }
    if (dx || dy) this.go(R, dx, dx ? 0 : dy);
    if (hit(this.ok) && this.f) { const e = this.f; this.mark(e); if (/^(text|search|number|)$/.test(e.type || '') && /INPUT|TEXTAREA/.test(e.tagName)) e.focus(); else if (e.type !== 'range') e.click(); }
  }
  // 向いた方のいちばん近い物へ
  go(R, dx, dy) {
    const L = this.items(R); if (!L.length) return; if (!this.f) { this.focus(L[0]); return; }
    const c = this.f.getBoundingClientRect(); let b = null, bd = 1e9;
    for (const e of L) {
      if (e === this.f) continue; const r = e.getBoundingClientRect();
      const gx = dx > 0 ? r.left - c.right : dx < 0 ? c.left - r.right : 0, gy = dy > 0 ? r.top - c.bottom : dy < 0 ? c.top - r.bottom : 0, main = dx ? gx : gy; if (main < -6) continue;
      const side = dx ? Math.max(0, r.top - c.bottom, c.top - r.bottom) : Math.max(0, r.left - c.right, c.left - r.right); if (dx && side > 0) continue; // 横は同じ段だけ
      const off = dx ? Math.abs(r.top + r.height / 2 - c.top - c.height / 2) : Math.abs(r.left - c.left), d = Math.max(0, main) + side * 2.5 + off * 0.12; if (d < bd) { bd = d; b = e; }
    }
    if (b) this.focus(b);
  }
  cross(cv) {
    const e = this.cr || (this.cr = Object.assign(document.createElement('i'), { className: 'oc-padx' })), h = cv.parentElement; if (e.parentElement !== h) h.appendChild(e);
    const r = cv.getBoundingClientRect(), o = h.getBoundingClientRect(); e.style.left = `${r.left - o.left + h.scrollLeft + r.width / 2}px`; e.style.top = `${r.top - o.top + h.scrollTop + r.height / 2}px`;
  }
  // 設定の画面に出す一覧
  table() {
    const row = (k, t) => `<tr><td>${k}</td><td>${t}</td></tr>`, one = this.one, LS = one ? 'スティック' : '左スティック', RS = one ? 'SL＋スティック' : '右スティック';
    let lay = LAY.base; const n = (b) => { this.nameLay = lay; const s = this.name(b); this.nameLay = null; return s; }, use = (l) => { lay = l; return ''; };
    return `${use(LAY.base)}${one ? '<p class="oc-note">Joy-Con 1 本の横持ち。SL を押している間、スティックは視点になります（構えている間は押さなくても視点）</p>' : ''}<h5>歩き</h5><table class="oc-keys">${row(LS, '移動（倒しきると走る）') + row(RS, '視点') + row(n(RT), '攻撃・撃つ') + row(n(LT), '構える') + row(n(A), 'ジャンプ・よじ登る・パラシュート') + row(n(B), 'しゃがむ・潜る') + row(n(X), '店に入るなどの操作、リロード') + row(n(Y), '乗る・降りる') + row(`${n(RB)} 長押し`, `武器の一覧（${RS}で選ぶ）。短く押すと次の武器`) + row(`${n(LB)} 長押し`, '動作の一覧。短く押すと前の動作') + row(`${n(LEFT)} / ${n(RIGHT)}`, '武器を変える')}</table>
      <h5>車・乗り物</h5><table class="oc-keys">${use(LAY.car)}${row(`${n(RT)} / ${n(LT)}`, 'アクセル / ブレーキ・バック') + row(LS, 'ハンドル') + row(n(RB), 'サイドブレーキ・上昇・跳ぶ') + row(n(LB), 'ニトロ・下降') + row(n(A), '砲撃など乗り物の攻撃') + row(n(B), 'クラクション') + row(n(X), '店に入る、車を起こす') + row(`${n(UP)} / ${n(LEFT)}`, '視点の切り替え / ラジオ') + row(n(R3), '後ろを見る') + row(n(Y), '降りる')}</table>
      <h5>モビルスーツ</h5><table class="oc-keys">${use(LAY.mech)}${row(LS, '移動（倒しきるとブースト）') + row(n(RT), 'ビームライフルなどの射撃') + row(n(LT), 'サーベルなどの格闘') + row(`${n(RB)} / ${n(LB)}`, '上昇 / 下降') + row(n(A), '特別な装備（ファンネルなど）') + row(n(B), '頭部バルカン') + row(n(RIGHT), '変形（変形が別にある機体）') + row(n(X), 'もう 1 つの武器（バズーカなど）') + row(n(R3), '構える') + row(n(UP), '視点の切り替え') + row(n(Y), '降りる')}</table>
      <h5>共通</h5><table class="oc-keys">${use(LAY.base)}${row(n(START), '一時停止') + row(n(BACK), 'スマホ') + use(LAY.menu) + row(`${n(this.ok)} / ${n(this.no)}`, 'メニューの決定 / 戻る') + row(`${n(LB)} / ${n(RB)}`, 'タブの切り替え')}</table>`;
  }
}
