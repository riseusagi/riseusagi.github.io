// 車内ラジオ: 本物のラジオのように、曲は時計で進んでいる（車に乗っていなくても進む）。
// サイトを開いた時が 0 秒。1 分たってから乗れば 1 曲目の 1 分目から、1 曲目の長さより後に乗れば 2 曲目が流れている。最後まで行ったら最初から。
// 曲は assets/radio/ の AI で作られた 3 曲（じゅうゲーマース2 が選んだもの）。曲の追加・曲送りはなし。
// オン・オフは B キーかスマホの画面ボタン、音量は設定（localStorage）。スマホ（Tab）を開いているあいだも流れたまま。
// 音量は Web Audio のつまみで変える（iPhone・iPad は audio 要素の volume を無視するので）。ゲームの音とは別の AudioContext を、最初のタップ・キーで作る。
// オンラインでは参加者がホストの時計に合わせる（net.js の rt）ので、全員が同じ曲の同じところを聞く。
// 助手席の人は、運転している人のラジオがオン（net.js の ra）なら自分のパソコンで同じ曲を鳴らす。
const LS = 'gta-radio';
const SONGS = [
  { name: 'INMU KING（修正版）', f: 'inmu_king.mp3', dur: 242.65 },
  { name: 'おまえまだゲームしてるよ', f: 'omae_mada_game.mp3', dur: 175.99 },
  { name: 'やばいクレーマーのSUSURUTV', f: 'noukou_tonkotsu.mp3', dur: 154.96 },
].map((s) => ({ ...s, url: new URL(`./assets/radio/${s.f}`, import.meta.url).href }));
const TOTAL = SONGS.reduce((a, s) => a + s.dur, 0);

export class Radio {
  constructor(GM) {
    this.GM = GM;
    this.on = true; this.vol = 0.35;
    try { const s = JSON.parse(localStorage.getItem(LS) || 'null'); if (s) { this.on = s.on !== false; if (s.v === 2 && Number.isFinite(s.vol)) this.vol = s.vol; } } catch (e) { /* 壊れていたら最初から */ } // v2: 最初の音量を半分にした
    // 前の版の「自分の曲を入れる」ラジオの保存場所は使わないので片づける
    try { localStorage.removeItem('gta-radio-list'); if (window.indexedDB) indexedDB.deleteDatabase('gta-radio'); } catch (e) { /* なくてよい */ }
    this.epoch = Date.now(); // ラジオの時計の 0 秒（サイトを開いた時。オンラインではホストに合わせる）
    this.el = new Audio(); this.el.preload = 'auto';
    this.urls = new Map(); // 曲の番号 → blob の URL（読みこんだ曲は途中から再生しやすいように手元に置く）
    this.srcK = -1; this.fetchK = -1;
    this.fade = 0; this.listen = false; this.annK = -1;
    this.ac = null; this.g = null;
    const un = () => this.unlock();
    for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, un, { capture: true, passive: true });
  }
  // タップ・キーのときに AudioContext を作る・動かす（ブラウザは操作のときでないと音を出させない）
  unlock() {
    if (this.ac === null) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ac = false;
      if (AC) {
        try {
          const ac = new AC(), src = ac.createMediaElementSource(this.el);
          this.g = ac.createGain(); this.g.gain.value = 0;
          src.connect(this.g).connect(ac.destination);
          this.ac = ac;
        } catch (e) { this.ac = false; this.g = null; }
      }
    }
    if (this.ac && this.ac.state === 'suspended') this.ac.resume().catch(() => {});
  }
  save() { try { localStorage.setItem(LS, JSON.stringify({ v: 2, on: this.on, vol: this.vol })); } catch (e) { /* 容量いっぱい */ } }
  toggle() { this.on = !this.on; this.save(); this.GM.toast(this.on ? 'ラジオ オン' : 'ラジオ オフ', 1.5); }
  setVol(v) { this.vol = v; this.save(); }

  // ラジオの時計（秒）と、いま流れている曲・その何秒目か
  clock() { return (Date.now() - this.epoch) / 1000; }
  pos() {
    let t = this.clock() % TOTAL; if (t < 0) t += TOTAL;
    for (let k = 0; k < SONGS.length; k++) { if (t < SONGS[k].dur) return { k, off: t }; t -= SONGS[k].dur; }
    return { k: 0, off: 0 };
  }
  // 参加者: ホストの時計に合わせる（1 秒以上ずれたときだけ。届くまでの遅れは気にしない）
  syncTo(t) { if (Number.isFinite(t) && Math.abs(this.clock() - t) > 1) this.epoch = Date.now() - t * 1000; }

  blob(k) {
    if (!this.urls.has(k)) {
      const p = fetch(SONGS[k].url).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then((b) => URL.createObjectURL(b)).catch(() => SONGS[k].url);
      this.urls.set(k, p);
    }
    return this.urls.get(k);
  }
  load(k) {
    if (this.fetchK === k) return;
    this.fetchK = k;
    this.blob(k).then((u) => { if (this.fetchK !== k) return; this.fetchK = -1; this.el.src = u; this.srcK = k; });
  }

  // 毎フレーム（一時停止中も）。inCar: 車に乗っている（運転している、またはラジオがオンの人の車の助手席）
  update(dt, inCar, paused, gameVol) {
    const want = this.on && inCar && !paused;
    if (want && !this.listen) this.annK = -1; // 乗った・オンにした: 曲名を出す
    this.listen = want;
    if (want) {
      const { k, off } = this.pos(), d = SONGS[k].dur;
      if (off > d - 20) this.blob((k + 1) % SONGS.length); // 次の曲を先に読んでおく
      if (this.srcK !== k) { this.el.pause(); this.load(k); }
      else if (this.el.readyState >= 1) {
        if (Math.abs(this.el.currentTime - off) > 1.5 && off < d - 1) this.el.currentTime = off; // 時計とずれていたら合わせる
        if (this.el.paused && off < d - 0.3) { const p = this.el.play(); if (p && p.catch) p.catch(() => {}); }
        if (this.annK !== k && !this.el.paused) { this.annK = k; this.GM.toast(`♪ ${SONGS[k].name}`, 3); }
      }
      this.fade = Math.min(1, this.fade + dt * 3);
    } else {
      this.fade = Math.max(0, this.fade - dt * 4);
      if (this.fade === 0 && !this.el.paused) this.el.pause();
    }
    const v = Math.max(0, Math.min(1, this.fade * this.vol * gameVol));
    if (this.g && this.ac.state === 'running') { this.el.volume = 1; this.g.gain.value = v; }
    else this.el.volume = v; // Web Audio が使えない・まだ動いていない
  }
}
