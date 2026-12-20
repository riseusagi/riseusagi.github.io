// マシンバトル: 入口（メニュー・保存・CPU 連戦・フリーバトル・オンラインの部屋）
import * as THREE from 'three';
import { Garage } from './garage.js';
import { Battle, MODES } from './battle.js';
import { STAGES } from './stagedefs.js';
import { BOT_MACHINES, LADDER, presetByName } from './presets.js';
import { cleanBlueprint, costOf, newBlueprint } from './partdefs.js';
import { buildPart } from './look.js';
import { setupScene } from './view.js';

const RAPIER_URL = 'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.21.0/dist/rapier.mjs';
const J = window.JG, G3 = window.G3D, NR = window.NetRoom;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'jg2-mb';
const SLOTS = 128;
export const CAPS = [['s', '小', 60], ['m', '中', 120], ['l', '大', 250], ['u', '無制限', Infinity]];
const capOf = (id) => (CAPS.find((c) => c[0] === id) || CAPS[1])[2];
const SKILLS = [[0.25, '弱い'], [0.5, 'ふつう'], [0.8, '強い']];
const TIMES = [3, 5, 8];

// ---------------------------------------------------------------- 保存
// 設定は jg2-mb、マシンはスロットごとに jg2-mb-s<番号>（全部まとめると容量があふれやすい）
const slotKey = (i) => `${KEY}-s${i}`;
function loadStore() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch { s = null; }
  if (!s || typeof s !== 'object') s = {};
  const slots = Array(SLOTS).fill(null);
  if (Array.isArray(s.slots)) {
    // 前の形（8 スロットをまとめて保存）から移す
    s.slots.forEach((b, i) => { if (b && i < SLOTS && !localStorage.getItem(slotKey(i))) { slots[i] = cleanBlueprint(b); try { localStorage.setItem(slotKey(i), JSON.stringify(slots[i])); } catch { /* 入らなければそのまま */ } } });
    delete s.slots;
    // 移し終えたら古いまとめ保存を消す（次に開いたとき上書きしないように）
    try { localStorage.setItem(KEY, JSON.stringify({ cur: s.cur | 0, ladder: s.ladder, free: s.free })); } catch { /* 無視 */ }
  }
  for (let i = 0; i < SLOTS; i++) {
    if (slots[i]) continue;
    const raw = localStorage.getItem(slotKey(i));
    if (raw) { try { slots[i] = cleanBlueprint(JSON.parse(raw)); } catch { slots[i] = null; } }
  }
  s.slots = slots;
  s.cur = Math.max(0, Math.min(SLOTS - 1, s.cur | 0));
  s.free = Object.assign({ mode: 'ffa', stage: 'arena', cpu: 3, skill: 0.5, cap: 'm', time: 5 }, s.free || {});
  if (typeof s.ladder !== 'number') s.ladder = -1;
  return s;
}
const ST = loadStore();
let warnedFull = false;
function saveStore() {
  try { localStorage.setItem(KEY, JSON.stringify({ cur: ST.cur, ladder: ST.ladder, free: ST.free })); } catch { /* 設定は小さいので無視 */ }
}
function saveSlot(i) {
  try {
    if (ST.slots[i]) localStorage.setItem(slotKey(i), JSON.stringify(ST.slots[i]));
    else localStorage.removeItem(slotKey(i));
    warnedFull = false;
  } catch {
    if (!warnedFull && J && J.notify) J.notify('保存する場所がいっぱいで、マシンを保存できませんでした。使っていないスロットを消すか、ファイルに保存してください', 'bad', 6000);
    warnedFull = true;
  }
}
const myBp = () => ST.slots[ST.cur] || newBlueprint();
const slotInfo = (i) => { const b = ST.slots[i]; return b ? `コスト ${Math.round(costOf(b))} · ${b.parts.length} パーツ` : '空き'; };

// ---------------------------------------------------------------- 画面の準備
const card = document.querySelector('#game');
card.innerHTML = `<div class="g3d-box mb-box" id="box" tabindex="-1">
  <canvas class="g3d-cv" id="cv"></canvas>
  <button class="g3d-fs" id="fs" type="button" aria-label="全画面">⛶</button>
</div>
<p class="g3d-hint">全画面（右上のボタン）がおすすめです。マウスで視点、キーはパーツごとにガレージで決められます。</p>`;
const box = card.querySelector('#box'), canvas = card.querySelector('#cv');
const app = { box, canvas, renderer: null, R: null };
let screen = null, menuView = null, running = true, last = performance.now();

box.querySelector('#fs').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (box.requestFullscreen) box.requestFullscreen().catch(() => box.classList.toggle('g3d-max'));
  else box.classList.toggle('g3d-max');
});

let THREEok = true;
try {
  app.renderer = G3.renderer(THREE, canvas);
} catch { THREEok = false; }
if (!THREEok) G3.failed(box, 'この端末では 3D を表示できませんでした');

function size() {
  const w = box.clientWidth, h = box.clientHeight;
  if (!w || !h || !app.renderer) return;
  app.renderer.setSize(w, h, false);
  if (screen && screen.resize) screen.resize(w, h);
  if (menuView) menuView.resize(w, h);
}
new ResizeObserver(size).observe(box);
G3.watchVisible(box, (v) => { running = v; last = performance.now(); });

let Rp = null;
function rapier() {
  if (!Rp) Rp = import(RAPIER_URL).then(async (m) => { const R = m.default || m; await R.init(); app.R = R; return R; }).catch((e) => { Rp = null; throw e; });
  return Rp;
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!running || !app.renderer) return;
  if (screen) screen.frame(dt);
  else if (menuView) menuView.frame(dt);
}
requestAnimationFrame(loop);

// ---------------------------------------------------------------- メニューの背景（今のマシンがまわる）
class Showroom {
  constructor() {
    const S = setupScene(app.renderer);
    this.S = S; this.scene = S.scene;
    this.scene.background = new THREE.Color('#0c0f16');
    this.scene.fog = new THREE.Fog('#0c0f16', 18, 60);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(6, 6.3, 0.4, 64), new THREE.MeshStandardMaterial({ color: 0x1d222c, metalness: 0.7, roughness: 0.35 }));
    floor.position.y = -0.2; floor.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(6.05, 0.05, 8, 96), new THREE.MeshBasicMaterial({ color: 0x3a6cff }));
    ring.rotation.x = Math.PI / 2;
    this.turn = new THREE.Group();
    this.scene.add(floor, ring, this.turn);
    const spot = new THREE.SpotLight(0x9ab8ff, 60, 40, 0.6, 0.6);
    spot.position.set(-6, 9, -4);
    this.scene.add(spot);
    this.S.follow(new THREE.Vector3());
    this.set(myBp());
    size();
  }
  set(bp) {
    for (const c of [...this.turn.children]) this.turn.remove(c);
    if (!bp) return;
    const g = new THREE.Group();
    let minY = 0, r = 1;
    for (const p of bp.parts) {
      const b = buildPart(p);
      const q = new THREE.Group(); q.position.set(...p.x); q.quaternion.set(...p.q);
      q.add(b.root); if (b.top) q.add(b.top);
      g.add(q);
      minY = Math.min(minY, p.x[1] - 0.6); r = Math.max(r, Math.hypot(...p.x) + 1);
    }
    const bb = new THREE.Box3().setFromObject(g);
    g.position.y = -bb.min.y;
    this.turn.add(g);
    this.r = Math.max(2.5, bb.getSize(new THREE.Vector3()).length() * 0.6);
  }
  frame(dt) {
    this.turn.rotation.y += dt * 0.35;
    const r = this.r || 4;
    this.camera.position.set(r * 1.9, r * 0.9, r * 1.9);
    this.camera.lookAt(0, r * 0.35, 0);
    app.renderer.render(this.scene, this.camera);
  }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  dispose() { this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); if (this.scene.environment) this.scene.environment.dispose(); }
}

// ---------------------------------------------------------------- 画面の切りかえ
function clearScreen() {
  if (screen && screen.dispose) screen.dispose();
  screen = null;
  G3.clear(box);
  box.querySelectorAll('.mb-layer').forEach((e) => e.remove());
}
function ov(html, cls = 'mb-menu') {
  const el = G3.overlay(box, html, 'game-start ' + cls);
  return el;
}

function showMenu(note) {
  clearScreen();
  if (!menuView) menuView = new Showroom();
  menuView.set(myBp());
  size();
  const bp = myBp();
  const el = ov(`<div class="mb-home">
    <div class="mb-logo"><small>MACHINE BATTLE</small><h2>マシンバトル</h2><p>パーツを自由に組み立てて、自分だけのマシンで戦おう</p></div>
    ${note ? `<p class="mb-note">${note}</p>` : ''}
    <div class="mb-slot">
      <button type="button" class="mb-arrow" data-m="prev" aria-label="前のスロット">◀</button>
      <button type="button" class="mb-slotc" data-m="slots" title="スロットの一覧"><span>スロット ${ST.cur + 1} / ${SLOTS} ▾</span><b>${ST.slots[ST.cur] ? esc(bp.name) : '空き'}</b><em>${ST.slots[ST.cur] ? slotInfo(ST.cur) : 'ガレージで新しく作れます'}</em></button>
      <button type="button" class="mb-arrow" data-m="next" aria-label="次のスロット">▶</button>
    </div>
    <div class="mb-col">
      <button type="button" class="btn btn-gold mb-big" data-m="garage">ガレージで組み立てる</button>
      <div class="mb-row3">
        <button type="button" class="btn btn-primary" data-m="ladder">CPU 連戦</button>
        <button type="button" class="btn btn-primary" data-m="free">フリーバトル</button>
        <button type="button" class="btn btn-primary" data-m="online">オンライン対戦</button>
      </div>
    </div>
  </div>`);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    const m = b.dataset.m;
    if (m === 'prev' || m === 'next') { ST.cur = (ST.cur + (m === 'next' ? 1 : SLOTS - 1)) % SLOTS; saveStore(); showMenu(); }
    else if (m === 'slots') slotList();
    else if (m === 'garage') openGarage();
    else if (m === 'ladder') ladderMenu();
    else if (m === 'free') freeMenu();
    else if (m === 'online') online();
  });
}

// スロットの一覧（選ぶ・コピー・消す）
function slotList(page) {
  const PER = 32, pages = Math.ceil(SLOTS / PER);
  page = page ?? Math.floor(ST.cur / PER);
  const from = page * PER;
  const el = ov(`<div class="mb-panel mb-slots"><h2>スロット</h2>
    <div class="mb-seg mb-pages">${Array.from({ length: pages }, (_, i) => `<button type="button" data-s="page" data-v="${i}" class="${i === page ? 'on' : ''}">${i * PER + 1}〜${Math.min(SLOTS, (i + 1) * PER)}</button>`).join('')}</div>
    <div class="mb-slotgrid">${Array.from({ length: Math.min(PER, SLOTS - from) }, (_, k) => {
      const i = from + k, b = ST.slots[i];
      return `<button type="button" data-s="pick" data-v="${i}" class="${i === ST.cur ? 'on' : ''}${b ? '' : ' empty'}"><span>${i + 1}</span><b>${b ? esc(b.name) : '空き'}</b><em>${b ? slotInfo(i) : '新しく作れます'}</em></button>`;
    }).join('')}</div>
    <div class="mb-row3">
      <button type="button" class="btn btn-ghost" data-s="copy"${ST.slots[ST.cur] ? '' : ' disabled'}>選んでいるマシンを空きにコピー</button>
      <button type="button" class="btn btn-ghost" data-s="del"${ST.slots[ST.cur] ? '' : ' disabled'}>選んでいるマシンを消す</button>
      <button type="button" class="btn btn-primary" data-s="back">決定</button>
    </div></div>`);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-s]');
    if (!b || b.disabled) return;
    const k = b.dataset.s;
    if (k === 'page') return slotList(+b.dataset.v);
    if (k === 'pick') { ST.cur = +b.dataset.v; saveStore(); if (menuView) menuView.set(myBp()); return slotList(page); }
    if (k === 'copy') {
      const to = ST.slots.findIndex((x) => !x);
      if (to < 0) { if (J && J.notify) J.notify('空きスロットがありません', 'bad'); return; }
      ST.slots[to] = cleanBlueprint({ ...ST.slots[ST.cur], name: (ST.slots[ST.cur].name + ' のコピー').slice(0, 24) });
      saveSlot(to); ST.cur = to; saveStore(); if (menuView) menuView.set(myBp());
      return slotList(Math.floor(to / PER));
    }
    if (k === 'del') {
      if (!confirm(`スロット ${ST.cur + 1}「${ST.slots[ST.cur].name}」を消しますか？（元に戻せません）`)) return;
      ST.slots[ST.cur] = null; saveSlot(ST.cur); if (menuView) menuView.set(myBp());
      return slotList(page);
    }
    showMenu();
  });
}

function needMachine() {
  if (ST.slots[ST.cur]) return true;
  showMenu('このスロットは空きです。ガレージでマシンを作ってください');
  return false;
}

// ---------------------------------------------------------------- ガレージ
function openGarage(opts = {}) {
  clearScreen();
  if (menuView) { menuView.dispose(); menuView = null; }
  const bp = ST.slots[ST.cur] || newBlueprint();
  if (!ST.slots[ST.cur]) { ST.slots[ST.cur] = bp; saveSlot(ST.cur); }
  screen = new Garage(app, bp, {
    cap: opts.cap,
    save: (b) => { if (b) { ST.slots[ST.cur] = b; saveSlot(ST.cur); } },
    onExit: () => showMenu(),
    onTest: (b) => testDrive(b),
  });
  size();
}
async function testDrive(bp) {
  const me = { id: 'me', name: NR.myName(), team: 0, bp: cleanBlueprint(bp), bot: null };
  const dummy = { id: 'dummy', name: '的', team: 1, bp: presetByName('タンク'), bot: null };
  await startBattle({ mode: 'test', stage: 'arena', seed: 1, time: 0, players: [me, dummy], me: 'me' }, null);
}

// ---------------------------------------------------------------- 対戦を始める
async function startBattle(cfg, net) {
  clearScreen();
  if (menuView) { menuView.dispose(); menuView = null; }
  if (!net || net.isHost) {
    const load = ov('<div><h2>読みこみ中…</h2><p>物理エンジンを準備しています</p></div>');
    try { await rapier(); } catch {
      load.remove();
      showMenu('物理エンジンを読みこめませんでした。通信を確かめて、もう一度ためしてください');
      return;
    }
    load.remove();
  }
  screen = new Battle(app, cfg, net, {
    onQuit: () => { if (cfg.mode === 'test') { screen = null; openGarage(); } else { if (net) net.leave(true); screen = null; showMenu(); } },
    onEnd: (res, coins) => endInfo(cfg, net, res, coins),
    onEndAction: (a) => endAction(cfg, net, a),
    onLobby: () => { if (screen) screen.dispose(); screen = null; openLobby(LOBBY); },
  });
  size();
}
function endInfo(cfg, net, res, coins) {
  let note = '', buttons = '';
  if (cfg.mode === 'ladder') {
    const i = cfg.ladder;
    if (res.win) {
      const first = i > ST.ladder;
      coins = first ? 30 + i * 10 : 5;
      if (first) { ST.ladder = i; saveStore(); const le = document.getElementById('ladder'); if (le) le.textContent = String(i + 1); }
      note = first ? `ステージ ${i + 1} を初めてクリア！` : '';
      buttons = (i + 1 < LADDER.length ? '<button type="button" class="btn btn-gold" data-end="next">次のステージへ</button>' : '<p class="mb-note">全ステージ制覇！</p>') + '<button type="button" class="btn btn-primary" data-end="again">もう一度</button>';
    } else buttons = '<button type="button" class="btn btn-gold" data-end="again">再挑戦</button>';
    buttons += '<button type="button" class="btn btn-ghost" data-end="menu">メニューへ</button>';
  } else if (net) {
    buttons = net.isHost ? '<button type="button" class="btn btn-gold" data-end="lobby">この部屋でもう一度</button><button type="button" class="btn btn-ghost" data-end="leave">部屋から抜ける</button>'
      : '<p class="nr-dim">ホストが次の対戦を始めるのを待てます</p><button type="button" class="btn btn-ghost" data-end="leave">部屋から抜ける</button>';
  } else buttons = '<button type="button" class="btn btn-gold" data-end="again">もう一度</button><button type="button" class="btn btn-ghost" data-end="menu">メニューへ</button>';
  if (coins > 0 && J) J.addCoins(coins, 'マシンバトル');
  if (coins > 0) note += `${note ? '<br>' : ''}+${coins} コイン`;
  return { note, buttons };
}
function endAction(cfg, net, a) {
  screen = null;
  if (a === 'again') startBattle(cfg.mode === 'ladder' ? ladderCfg(cfg.ladder) : { ...cfg, seed: (Math.random() * 1e6) | 0, players: cfg.players.map((p) => (p.id === 'me' ? { ...p, bp: myBp() } : p)) }, null);
  else if (a === 'next') startBattle(ladderCfg(cfg.ladder + 1), null);
  else if (a === 'lobby' && net) { net.broadcast({ t: 'lobby' }, true); openLobby(LOBBY); }
  else if (a === 'leave' && net) { net.leave(true); showMenu(); }
  else showMenu();
}

// ---------------------------------------------------------------- CPU 連戦
function ladderCfg(i) {
  const L = LADDER[i];
  const me = { id: 'me', name: NR.myName(), team: 0, bp: myBp(), bot: null };
  const bots = L.bots.map((n, k) => ({ id: 'cpu' + k, name: n, team: 1, bp: presetByName(n), bot: L.skill }));
  return { mode: 'ladder', stage: L.stage, seed: i + 1, time: 0, players: [me, ...bots], me: 'me', ladder: i, ladderName: `STAGE ${i + 1}  ${L.name}` };
}
function ladderMenu() {
  if (!needMachine()) return;
  const el = ov(`<div class="mb-panel"><h2>CPU 連戦</h2><p>ステージの CPU を全部たおすとクリア。やられたらやり直し（復活なし）</p>
    <div class="mb-ladder">${LADDER.map((L, i) => {
      const open = i <= ST.ladder + 1, done = i <= ST.ladder;
      return `<button type="button" data-l="${i}"${open ? '' : ' disabled'} class="${done ? 'done' : ''}"><span>STAGE ${i + 1}</span><b>${open ? esc(L.name) : '？？？'}</b><em>${open ? `${STAGES.find((s) => s.id === L.stage).name} · CPU ${L.bots.length} 機` : 'まえのステージをクリア'}</em>${done ? '<i>CLEAR</i>' : ''}</button>`;
    }).join('')}</div>
    <button type="button" class="btn btn-ghost" data-l="back">もどる</button></div>`);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-l]');
    if (!b || b.disabled) return;
    if (b.dataset.l === 'back') return showMenu();
    startBattle(ladderCfg(+b.dataset.l), null);
  });
}

// ---------------------------------------------------------------- フリーバトル
function pickBots(n, cap, skill) {
  let pool = BOT_MACHINES.filter((b) => costOf(b) <= cap);
  if (!pool.length) pool = [BOT_MACHINES.slice().sort((a, b) => costOf(a) - costOf(b))[0]];
  const used = new Map();
  return Array.from({ length: n }, (_, i) => {
    const bp = pool[Math.floor(Math.random() * pool.length)];
    const k = (used.get(bp.name) || 0) + 1; used.set(bp.name, k);
    return { id: 'cpu' + i, name: k > 1 ? `${bp.name}${k}` : bp.name, bp, bot: skill };
  });
}
function freeMenu() {
  if (!needMachine()) return;
  const F = ST.free;
  const seg = (key, opts) => `<div class="mb-seg">${opts.map(([v, n]) => `<button type="button" data-f="${key}" data-v="${v}" class="${String(F[key]) === String(v) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  const cost = costOf(myBp()), cap = capOf(F.cap);
  const el = ov(`<div class="mb-panel"><h2>フリーバトル</h2>
    <div class="mb-form">
      <label>ルール</label>${seg('mode', [['ffa', '乱戦'], ['team', 'チーム戦'], ['duel', '1対1']])}
      <label>ステージ</label>${seg('stage', [...STAGES.map((s) => [s.id, s.name]), ['random', 'ランダム']])}
      ${F.mode !== 'duel' ? `<label>CPU の数</label>${seg('cpu', [1, 2, 3, 4, 5, 6, 7].map((n) => [n, n]))}` : ''}
      <label>CPU の強さ</label>${seg('skill', SKILLS)}
      <label>コスト上限</label>${seg('cap', CAPS.map(([id, n, c]) => [id, isFinite(c) ? `${n} ${c}` : n]))}
      ${F.mode !== 'duel' ? `<label>時間</label>${seg('time', TIMES.map((t) => [t, t + ' 分']))}` : ''}
    </div>
    <p class="${cost > cap ? 'mb-err' : 'nr-dim'}">あなたのマシン「${esc(myBp().name)}」 コスト ${Math.round(cost)}${cost > cap ? ' — コスト上限をこえています' : ''}</p>
    <div class="mb-row3"><button type="button" class="btn btn-gold" data-f="go"${cost > cap ? ' disabled' : ''}>スタート</button><button type="button" class="btn btn-ghost" data-f="back">もどる</button></div></div>`);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b || b.disabled) return;
    const k = b.dataset.f;
    if (k === 'back') return showMenu();
    if (k === 'go') {
      const stage = F.stage === 'random' ? STAGES[Math.floor(Math.random() * STAGES.length)].id : F.stage;
      const n = F.mode === 'duel' ? 1 : F.cpu;
      const bots = pickBots(n, cap, F.skill);
      const me = { id: 'me', name: NR.myName(), team: 0, bp: myBp(), bot: null };
      bots.forEach((b2, i) => { b2.team = i % 2 ? 0 : 1; });
      startBattle({ mode: F.mode, stage, seed: (Math.random() * 1e6) | 0, time: F.mode === 'duel' ? 0 : F.time * 60, goal: F.mode === 'team' ? 15 : F.mode === 'duel' ? 3 : 10, players: [me, ...bots], me: 'me' }, null);
      return;
    }
    const v = b.dataset.v;
    F[k] = ['cpu', 'skill', 'time'].includes(k) ? +v : v;
    saveStore();
    freeMenu();
  });
}

// ---------------------------------------------------------------- オンライン
let LOBBY = null;
function online() {
  if (!needMachine()) return;
  if (!NR) { showMenu('オンラインの準備ができませんでした'); return; }
  const room = new NR.Room('machine', 8);
  LOBBY = { room, cfg: { mode: 'ffa', stage: 'arena', cap: 'm', cpu: 2, time: 5 }, bps: new Map(), votes: new Map(), sent: false };
  openLobby(LOBBY);
}
function lobbyBroadcast(L) {
  const room = L.room;
  if (!room.isHost) return;
  L.bps.set(room.id, myBp());
  const info = [...L.bps].map(([id, bp]) => [id, bp.name, Math.round(costOf(bp))]);
  room.broadcast({ t: 'cfg', c: L.cfg, info, votes: [...L.votes] }, true);
  L.info = info;
}
function sendBp(L) {
  const room = L.room;
  if (!room.on) return;
  if (room.isHost) { lobbyBroadcast(L); return; }
  room.send({ t: 'bp', bp: myBp() }, true);
  L.sent = true;
}
function lobbyMsg(L, from, m) {
  const room = L.room;
  if (room.isHost) {
    if (m.t === '_join') { lobbyBroadcast(L); return; }
    if (m.t === 'bp') { const bp = cleanBlueprint(m.bp); if (bp) { L.bps.set(from, bp); lobbyBroadcast(L); L.ctl && L.ctl.render(); } return; }
    if (m.t === 'vote' && STAGES.some((s) => s.id === m.s)) { L.votes.set(from, m.s); lobbyBroadcast(L); L.ctl && L.ctl.render(); }
    return;
  }
  if (m.t === 'cfg' && m.c) {
    L.cfg = m.c; L.info = m.info || []; L.votes = new Map(m.votes || []);
    if (!L.sent) sendBp(L);
    L.ctl && L.ctl.render();
  } else if (m.t === 'start' && m.cfg && Array.isArray(m.players)) {
    const players = m.players.map((p) => ({ ...p, bp: cleanBlueprint(p.bp) })).filter((p) => p.bp);
    if (L.ctl) L.ctl.close();
    startBattle({ ...m.cfg, players, me: room.id }, room);
  }
}
function lobbyExtra(L) {
  const room = L.room, c = L.cfg, host = room.isHost;
  const sel = (key, opts) => host
    ? `<select data-mbc="${key}">${opts.map(([v, n]) => `<option value="${v}"${String(c[key]) === String(v) ? ' selected' : ''}>${n}</option>`).join('')}</select>`
    : `<b>${esc((opts.find(([v]) => String(v) === String(c[key])) || ['', '-'])[1])}</b>`;
  const humans = room.players.size;
  const cost = costOf(myBp()), cap = capOf(c.cap);
  const votes = STAGES.map((s) => [s, [...L.votes.values()].filter((v) => v === s.id).length]);
  const info = new Map((L.info || []).map(([id, n, k]) => [id, [n, k]]));
  return `<div class="mb-lset">
    <div class="mb-lrow"><span>ルール</span>${sel('mode', [['ffa', '乱戦'], ['team', 'チーム戦'], ['duel', '1対1（2 人まで）']])}</div>
    <div class="mb-lrow"><span>ステージ</span>${sel('stage', [...STAGES.map((s) => [s.id, s.name]), ['random', 'ランダム'], ['vote', 'みんなで投票']])}</div>
    <div class="mb-lrow"><span>コスト上限</span>${sel('cap', CAPS.map(([id, n, v]) => [id, isFinite(v) ? `${n}（${v}）` : n]))}</div>
    ${c.mode !== 'duel' ? `<div class="mb-lrow"><span>CPU</span>${sel('cpu', Array.from({ length: Math.max(1, 9 - humans) }, (_, i) => [i, i ? `${i} 機` : 'なし']))}</div>
    <div class="mb-lrow"><span>時間</span>${sel('time', TIMES.map((t) => [t, t + ' 分']))}</div>` : ''}
    ${c.stage === 'vote' ? `<div class="mb-vote">${votes.map(([s, n]) => `<button type="button" data-mb="vote" data-s="${s.id}" class="${L.votes.get(room.id) === s.id ? 'on' : ''}">${s.name} <b>${n}</b></button>`).join('')}</div>` : ''}
    <div class="mb-lme"><span>あなたのマシン</span><select data-mbslot aria-label="使うマシン">${ST.slots.map((b, i) => (b ? `<option value="${i}"${i === ST.cur ? ' selected' : ''}>${i + 1}. ${esc(b.name)}（${Math.round(costOf(b))}）</option>` : '')).join('')}</select><em class="${cost > cap ? 'mb-err' : ''}">コスト ${Math.round(cost)}${cost > cap ? '（上限オーバー）' : ''}</em><button type="button" data-mb="file">ファイルを読む</button></div>
    ${info.size ? `<div class="mb-linfo">${[...room.players.values()].map((p) => { const x = info.get(p.id); return `<span>${esc(p.name)}: ${x ? `${esc(x[0])}（${x[1]}${x[1] > cap ? ' オーバー' : ''}）` : '準備中'}</span>`; }).join('')}</div>` : ''}
    ${L.err ? `<p class="mb-err">${esc(L.err)}</p>` : ''}
  </div>`;
}
function openLobby(L) {
  clearScreen();
  if (!menuView) menuView = new Showroom();
  menuView.set(myBp());
  const room = L.room;
  room.onMsg = (from, m) => lobbyMsg(L, from, m);
  room.onLeave = (id) => { L.bps.delete(id); L.votes.delete(id); if (room.isHost) lobbyBroadcast(L); L.ctl && L.ctl.render(); };
  room.onClose = (why) => { if (L.ctl) L.ctl.close(); showMenu(esc(why || '部屋から外れました')); };
  L.ctl = NR.lobby(box, {
    room, title: 'マシンバトル オンライン',
    lead: '部屋を作るか、コードで入ってください。あいた席は CPU が入ります',
    soloLabel: 'メニューにもどる', minPlayers: 1,
    onSolo: () => { room.leave(true); showMenu(); },
    onStart: () => hostStart(L),
    extra: () => lobbyExtra(L),
  });
  const el = box.querySelector('.nr-ov');
  el.classList.add('mb-lobby');
  el.addEventListener('change', (e) => {
    const ms = e.target.closest('[data-mbslot]');
    if (ms) { ST.cur = +ms.value; saveStore(); if (menuView) menuView.set(myBp()); sendBp(L); L.ctl.render(); return; }
    const s = e.target.closest('[data-mbc]');
    if (!s || !room.isHost) return;
    const k = s.dataset.mbc;
    L.cfg[k] = ['cpu', 'time'].includes(k) ? +s.value : s.value;
    L.err = '';
    lobbyBroadcast(L); L.ctl.render();
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mb]');
    if (!b) return;
    const k = b.dataset.mb;
    if (k === 'vote') {
      L.votes.set(room.id, b.dataset.s);
      if (room.isHost) lobbyBroadcast(L); else room.send({ t: 'vote', s: b.dataset.s }, true);
      L.ctl.render();
    } else if (k === 'file') {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = () => {
        const f = inp.files[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = () => {
          let bp = null; try { bp = cleanBlueprint(JSON.parse(rd.result)); } catch { bp = null; }
          if (!bp) { L.err = 'マシンのファイルではありませんでした'; L.ctl.render(); return; }
          let slot = ST.slots.findIndex((x) => !x);
          if (slot < 0) slot = ST.cur;
          ST.slots[slot] = bp; ST.cur = slot; saveSlot(slot); saveStore();
          menuView && menuView.set(bp); L.err = ''; sendBp(L); L.ctl.render();
        };
        rd.readAsText(f);
      };
      inp.click();
    }
  });
  // 部屋を作った・入ったときに設計図を送る（render のたびに確かめる）
  const orig = room.onChange;
  room.onChange = () => { if (orig) orig(); if (room.on && room.isHost && !L.hosted) { L.hosted = true; lobbyBroadcast(L); } };
  if (room.on) sendBp(L);
}
function hostStart(L) {
  const room = L.room, c = L.cfg, cap = capOf(c.cap);
  L.bps.set(room.id, myBp());
  const humans = [...room.players.values()];
  const errs = [];
  if (c.mode === 'duel' && humans.length > 2) errs.push('1対1 は 2 人までです');
  for (const p of humans) { const bp = L.bps.get(p.id); if (bp && costOf(bp) > cap) errs.push(`${p.name} のマシンがコスト上限をこえています`); }
  if (errs.length) { L.err = errs.join(' / '); openLobby(L); return; }
  const players = humans.map((p, i) => ({ id: p.id, name: p.name, team: i % 2, bp: L.bps.get(p.id) || newBlueprint(), bot: null }));
  const nBots = c.mode === 'duel' ? Math.max(0, 2 - players.length) : Math.min(c.cpu, 8 - players.length);
  pickBots(nBots, cap, 0.5).forEach((b, i) => { b.team = (players.length + i) % 2; b.id = 'cpu' + i; players.push(b); });
  let stage = c.stage;
  if (stage === 'random') stage = STAGES[Math.floor(Math.random() * STAGES.length)].id;
  if (stage === 'vote') {
    const n = STAGES.map((s) => [s.id, [...L.votes.values()].filter((v) => v === s.id).length]);
    const top = Math.max(...n.map((x) => x[1]));
    const best = n.filter((x) => x[1] === top);
    stage = best[Math.floor(Math.random() * best.length)][0];
  }
  const cfg = { mode: c.mode, stage, seed: (Math.random() * 1e6) | 0, time: c.mode === 'duel' ? 0 : c.time * 60, goal: c.mode === 'team' ? 15 : c.mode === 'duel' ? 3 : 10 };
  room.lock();
  room.broadcast({ t: 'start', cfg, players }, true);
  startBattle({ ...cfg, players, me: room.id }, room);
}

const ladEl = document.getElementById('ladder');
if (ladEl) ladEl.textContent = String(ST.ladder + 1);
if (THREEok) showMenu();
void MODES;
