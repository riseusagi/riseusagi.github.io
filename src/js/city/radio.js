// 車内ラジオ: 車に乗っているあいだ、assets/radio/ の曲が順番に流れる（最後まで行ったら最初から）。
// 曲は AI で作られた 3 曲（じゅうゲーマース2 が選んだもの）。曲の追加・曲送りはなし（飛ばせない。終わったら次へ進むだけ）。
// 降りると止まって、乗るとつづきから。オン・オフは B キーかスマホの画面ボタン、音量は設定。どの曲か・音量・オンオフは localStorage。
// オンラインでは助手席の人にも聞こえる（音は WebRTC のラジオ専用の通り道で送る。voice.js）。
const LS = 'gta-radio';
const SONGS = [
  { name: 'INMU KING（修正版）', f: 'inmu_king.mp3' },
  { name: 'おまえまだゲームしてるよ', f: 'omae_mada_game.mp3' },
  { name: 'こちらが のうこうとんこつ豚無双さんの', f: 'noukou_tonkotsu.mp3' },
].map((s) => ({ ...s, url: new URL(`./assets/radio/${s.f}`, import.meta.url).href }));

export class Radio {
  constructor(GM) {
    this.GM = GM;
    this.i = 0; this.on = true; this.vol = 0.7;
    try { const s = JSON.parse(localStorage.getItem(LS) || 'null'); if (s) { this.i = (s.i | 0) % SONGS.length; this.on = s.on !== false; this.vol = Number.isFinite(s.vol) ? s.vol : 0.7; } } catch (e) { /* 壊れていたら最初から */ }
    // 前の版の「自分の曲を入れる」ラジオの保存場所は使わないので片づける
    try { localStorage.removeItem('gta-radio-list'); if (window.indexedDB) indexedDB.deleteDatabase('gta-radio'); } catch (e) { /* なくてよい */ }
    this.el = new Audio(); this.el.preload = 'auto';
    this.el.onended = () => this.next();
    this.loaded = -1;
    this.fade = 0; this.wasIn = false; this.announce = false;
    this.ac = null; this.track = null; // 送る音（自分の AudioContext → MediaStream）
    this.inEl = null; this.inTrack = null; this.inName = ''; // 助手席で聞いている、運転している人のラジオ
  }
  get cur() { return SONGS[this.i]; }
  save() { try { localStorage.setItem(LS, JSON.stringify({ i: this.i, on: this.on, vol: this.vol })); } catch (e) { /* 容量いっぱい */ } }
  next() { this.i = (this.i + 1) % SONGS.length; this.loaded = -1; this.announce = true; this.save(); }
  toggle() { this.on = !this.on; this.save(); this.GM.toast(this.on ? 'ラジオ オン' : 'ラジオ オフ', 1.5); }
  setVol(v) { this.vol = v; this.save(); }

  // 再生を Web Audio に通して、自分のスピーカーと、助手席の人へ送る音の 2 つに分ける（ゲームの音とは別の AudioContext。作り直されないように）
  graph() {
    if (this.ac !== null) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ac = false;
    if (!AC) return;
    try {
      const ac = new AC(), src = ac.createMediaElementSource(this.el);
      this.gL = ac.createGain(); this.gS = ac.createGain(); this.gL.gain.value = 0; this.gS.gain.value = 0;
      src.connect(this.gL).connect(ac.destination);
      if (ac.createMediaStreamDestination) { const d = ac.createMediaStreamDestination(); src.connect(this.gS).connect(d); this.track = d.stream.getAudioTracks()[0] || null; }
      this.ac = ac;
    } catch (e) { this.ac = false; }
  }
  // 自分の車でラジオが鳴っている（オンラインで送る曲名。鳴っていなければ空）
  get airing() { return this.wasIn && this.on && !this.el.paused && this.fade > 0.05 ? this.cur.name.slice(0, 48) : ''; }
  // 助手席: 運転している人のラジオを聞く（track なしで止める）
  hear(track, name, who) {
    if (track !== this.inTrack) {
      this.inTrack = track;
      if (!this.inEl) this.inEl = new Audio();
      this.inEl.srcObject = track ? new MediaStream([track]) : null;
      if (track) { const p = this.inEl.play(); if (p && p.catch) p.catch(() => {}); }
      else this.inName = '';
    }
    if (track && name && name !== this.inName) { this.inName = name; if (this.on) this.GM.toast(`♪ ${name}${who ? `（${who} の車のラジオ）` : ''}`, 3); }
  }

  // 毎フレーム（一時停止中も）。inCar: 自分が運転している
  update(dt, inCar, paused, gameVol) {
    const want = this.on && inCar && !paused;
    if (inCar && !this.wasIn) this.announce = true;
    this.wasIn = inCar;
    if (want) {
      if (this.loaded !== this.i) { this.loaded = this.i; this.el.src = this.cur.url; }
      if (this.el.paused && this.el.readyState >= 2) {
        const p = this.el.play(); if (p && p.catch) p.catch(() => {});
      }
      if (this.announce && !this.el.paused) { this.announce = false; this.GM.toast(`♪ ${this.cur.name}`, 3); }
      this.fade = Math.min(1, this.fade + dt * 3);
    } else {
      this.fade = Math.max(0, this.fade - dt * 4);
      if (this.fade === 0 && !this.el.paused) this.el.pause();
    }
    if (want || this.fade > 0) this.graph();
    const v = Math.max(0, Math.min(1, this.fade * this.vol * gameVol));
    if (this.ac) {
      if (this.ac.state === 'suspended' && want) this.ac.resume().catch(() => {});
      this.el.volume = 1; this.gL.gain.value = v; this.gS.gain.value = inCar ? this.fade : 0;
    } else this.el.volume = v;
    if (this.inEl) this.inEl.volume = this.inTrack && this.on ? Math.max(0, Math.min(1, this.vol * gameVol * (paused ? 0.4 : 1))) : 0;
  }
}
