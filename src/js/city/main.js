// じゅうゲーマースとてもあほ（略して GTA。タイトルだけのしゃれ）— 本体。無限に続くリアルな街を歩いて、どの車にも乗れて、仕事・店・警察・天気がある 3D オープンワールド
// 描画・空と昼夜と天気・カメラ・操作・物理ループ・衝突と爆発・プレイヤー（歩き/運転）・保存
import { RIDE, tickCond, readPa, writePa, gunOf, moveGuns, fireGuns, flushGuns } from './carfree.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Horizon } from './occlusion.js';
import { createMaterials, FOGU, MSFOG, LEAF } from './materials.js';
import { FarLand } from './farland.js';
import { FarCity } from './farcity.js';
import { FarWild } from './farwild.js';
import { LOD, lodUpdate, lodMat } from './lodfade.js';
import { SymbolTower } from './tower.js';
import { ATMO_GLSL, SUN_I, atmoJS } from './atmo.js';
import { installSSR, SSRPass, useDepth } from './ssr.js';
import { installSoftShadow, CinePass } from './cine.js';
import { CLOUD_GLSL, cloudTextures, cloudDefines, cloudShadeAt } from './clouds.js';
import { Sea, makeWaterMaterial, WaterUnder } from './sea.js';
import { SeaLife } from './sealife.js';
import { Splash } from './splash.js';
import { CarLOD } from './carlod.js';
import { Blinkers, playerBlink } from './blinker.js';
import { createPropGeos, createTreeGeos } from './props.js';
import { ChunkManager, topAtW } from './chunks.js';
import { Wreck } from './wreck.js';
import { World, boxBox } from './physics.js';
import { MechHit, msNear, msRay, msCarry } from './mshit.js';
import { hasVulcan } from './vulcan.js';
import { G, groundInfo, groundAt, smoothHeightAt, heightAt, roadQuery, lanePoint, segFrac, placeName, streetName, TYPE_NAME, SURF_MU, SEA_Y, coastDist, waterAt, floorAt } from './world.js';
import { Vehicle, nitroPush, nitroSweep, NITRO_V } from './vehicle.js';
import { CARS, SPORT_COLORS, CAR_COLORS } from './cars.js';
import { ladderAt, BODY as LAD_OUT } from './ladder.js';
import { RIDES } from './aircraft.js';
import { Ambulance } from './ambulance.js';
import { Traffic } from './traffic.js';
import { Effects, BREAK_SPEED } from './effects.js';
import { GameAudio } from './audio.js';
import { Radio } from './radio.js';
import { clamp, damp, smooth, lerp } from './noise.js';
import { Leisure } from './leisure.js';
import { Rail } from './rail.js';
import { inBore } from './bores.js';
import { Airways } from './airport.js';
import { Sharks } from './sharks.js';
import { Rides } from './rides.js';
import { Secrets } from './secrets.js';
import { Interiors, WALK_IN } from './interiors.js';
import { Net } from './net.js';
import { Toys } from './toys.js';
import { personFx } from './costumes.js';
import { isOpen, sitIn } from './opencab.js';
import { Crowd, makePerson, stepAnim, muzzleOf, SKINS } from './human.js';
import { ragFrom } from './ragdoll.js';
import { safeLook } from './networld.js';
import { Peds, moveHuman } from './actors.js';
import { Arms, WEAPONS, WEAPON_ORDER } from './weapons.js';
import { ActWheel, EMOTES } from './emotes.js';
import { Skate, DECKS } from './skate.js';
import { Achieve } from './achieve.js';
import { snowHere, SNOW_COLORS } from './snow.js';
import { GLIDE_COLORS } from './glide.js';
import { Photo } from './photo.js';
import { WeaponWheel } from './wheel.js';
import { Police } from './police.js';
import { Raf } from './raf.js';
import { F91 } from './f91.js';
import { SaberTrails } from './slash.js';
import { Flames } from './flames.js';
import { eyeUpd } from './eyes.js';
import { Ms, MS } from './ms7.js';
import { MS_INFO, msCredit } from './msmodel.js';
import { DomRide } from './domride.js';
import { MECH_NAME, mechKey, mechH, cleanMsList, resetMs, nameOf } from './msreg.js';
import { msSellPrice } from './mslot.js';
import { Mech } from './mech.js';
import { Places, shopAt, homePlace } from './places.js';
import { MsShops } from './msshop.js';
import { HeavyJobs } from './heavyjobs.js';
import { UI } from './ui.js';
import { Pad } from './pad.js';
import { Keybind } from './keybind.js';
import { Rumble } from './rumble.js';
import { applyMods, applyFinish, cleanMods, syncGlow, packMods } from './tuning.js';

const V = THREE.Vector3;
const FDT = 1 / 120;
const TAU = Math.PI * 2;
const MECH_REPAIR = 20; // ジムを降りて修理するときの速さ（耐久 / 秒。4200 なので空から満タンまで 3 分半）

async function boot() {
  if (!window.JG || !window.G3D) await new Promise((r) => addEventListener('DOMContentLoaded', r, { once: true }));
  const J = window.JG, S = J.S, G3 = window.G3D;
  const $ = (s, r = document) => r.querySelector(s);
  const touch = G3.touch;

  // ---------------------------------------------------------------- 保存
  const DEF_LOOK = { s: 1, w: 1.03, fem: false, skin: SKINS[1], hairC: 0x2a1d14, shirt: 0x2a3d66, pants: 0x1e2430, shoes: 0x1a1a1a, hair: 0, sleeve: 0, capC: 0x1e1e22, jacket: false };
  const CS = (S.city = Object.assign({ money: 0, jobs: 0 }, S.city || {}));
  if (CS.v !== 2) { CS.v = 2; CS.money = Math.max(500, CS.money || 0); CS.guns = {}; CS.armor = 0; CS.cars = []; CS.hour = 9; CS.at = null; delete CS.found; delete CS.stunts; delete CS.dayT; }
  delete CS.pk; delete CS.builds; CS.guns ||= {}; CS.cars ||= []; if (CS.ms) CS.ms = cleanMsList(CS.ms); let msGone = resetMs(CS); // 登録した MS のリセット（全員 1 回だけ）
  CS.look ||= { ...DEF_LOOK }; CS.maxHp ||= 100;
  // 画質はスマホと PC で別々に覚える（スマホは軽い設定から）
  const QK = touch ? 'qT' : 'quality';
  // 初めて遊ぶとき: 性能の低い PC（4 コア以下かメモリ 4GB 以下）は「低」から
  // 専用のグラフィックボードがない PC（CPU に内蔵の GPU）も低い画質から始める
  const iGPU = () => { try { const g = document.createElement('canvas').getContext('webgl'), e = g.getExtension('WEBGL_debug_renderer_info'), n = String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)); const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return /Intel(?!.*Arc\(TM\) [AB]\d)|Radeon\(TM\) (R\d )?Graphics|Vega \d+ Graphics|SwiftShader|Basic Render|llvmpipe/i.test(n); } catch { return false; } };
  const weakPC = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 || (!(CS.opt && CS.opt.quality) && iGPU());
  CS.opt = Object.assign({ quality: weakPC ? 'low' : 'mid', qT: 'low', density: 1, volume: 0.8, sens: 1, autoRes: '1', padSens: 1, padInv: '0', padVib: '1', padSty: 'auto', padMs: 'new', wreck: '0' }, CS.opt || {});
  const save = () => { CS.hour = GM.hour; const fp = GM.focusPos(); if (isFinite(fp.x)) CS.at = [Math.round(fp.x), Math.round(fp.z)]; CS.armor = Math.round(P.armor); J.save(); };

  // ---------------------------------------------------------------- 画面
  const card = $('#game');
  card.innerHTML = `<div class="g3d-box oc-box" id="box" tabindex="-1">
    <canvas class="g3d-cv" id="cv"></canvas>
    <div class="g3d-touch oc-touch" id="touch" hidden>
      <div class="g3d-zone" id="zone"></div>
      <div class="oc-look" id="look"></div>
      <div class="oc-tb">
        <button type="button" data-b="fire" data-m="foot">攻撃</button><button type="button" data-b="aim" data-m="foot">構え</button>
        <button type="button" data-b="jump" data-m="foot">ジャンプ</button><button type="button" data-b="wpn" data-m="foot">武器</button><button type="button" data-b="emo" data-m="foot">動作</button>
        <button type="button" data-b="flip" data-m="board">回す</button><button type="button" data-b="grab" data-m="board">つかむ</button>
        <button type="button" data-b="hand" data-m="car">サイド</button><button type="button" data-b="horn" data-m="car">♪</button><button type="button" data-b="nos" data-m="nos">ニトロ</button>
        <button type="button" data-b="cam" data-m="cam">視点</button><button type="button" data-b="radio" data-m="radio">ラジオ</button><button type="button" data-b="cannon" data-m="tank">砲撃</button>
        <button type="button" data-b="maxm" data-m="f91">最大稼働</button><button type="button" data-b="morph" data-m="msx">変形</button><button type="button" data-b="vul" data-m="vul">バルカン</button><button type="button" data-b="up" data-m="air">上昇</button><button type="button" data-b="down" data-m="air">下降</button>
        <button type="button" data-b="enter" class="big">乗る</button><button type="button" data-b="act" class="act" hidden>入る</button>
      </div>
      <div class="oc-steer"><button type="button" data-b="dl" aria-label="左">◀</button><button type="button" data-b="dr" aria-label="右">▶</button></div>
      <div class="oc-pedal"><button type="button" data-b="gas" class="gas">アクセル</button><button type="button" data-b="brake" class="brake">ブレーキ</button></div>
    </div>
    <button class="g3d-fs" type="button" id="fs" aria-label="全画面">⛶</button>
  </div>`;
  card.insertAdjacentHTML('afterend', `<p class="g3d-hint">歩く WASD · 走る Shift · ジャンプ Space（空中でもう一度押すと段差をよじ登る） · 車に乗る/降りる F · 攻撃 左クリック（戦車は砲撃） · 構える 右クリック · 武器 1〜7・マウスホイール・Q 長押し（一覧から選ぶ） · 店に入る/釣り E · 動作（踊る・スケボーなど） G 長押し · スマホ（地図・仕事） Tab · 一時停止 Esc · コントローラーにも対応（つないでボタンを押すと切り替わる。一覧はスマホの「設定」）</p>
  <section class="ct-info">
    <div class="sec-head"><div><h2>街のあそび方</h2></div></div>
    <ul class="howto">
      <li><b>自由に</b>どこまでも続く街を歩いても、どの車に乗ってもいい。止まっている車も、走っている車も F で奪える</li>
      <li><b>仕事</b>スマホ（Tab）から配達・レース・賞金首・タクシー・逃走。報酬の一部はサイトのコインにもなります</li>
      <li><b>電車</b>高架の「セントラル線」と地下鉄「メトロ1号線」が走っている。駅の階段をのぼってホームで待ち、ドアが開いたら歩いて乗りこむ。車内は歩けて、E で座る。V（スマホは「視点」）で外から電車を見る視点に切り替えられる。ドアが開いたらホーム側へ歩いて降りる。地下鉄の駅へは歩道の入口から階段を歩いて下りる</li>
      <li><b>空の旅</b>島の海ぞいの 4 か所と、中心の近くの 1 か所に空港がある（地図の ✈）。旅客機は時刻表どおりに島をひと回りしていて、ターミナル前のゲートに止まっている機体の階段を上がってドアから乗る。中を歩いて E で座る。V（スマホは「視点」）で機体の外から見る視点に切り替えられる。着いたらドアへ歩くと降りられる。飛んでいるあいだはドアの前で E を押すと飛び降りられる（パラシュートで降りる）</li>
      <li><b>沖</b>陸からかなり離れた海を泳いだりボートで進んだりすると、サメが寄ってくる。かまれる前に岸へ戻ろう</li>
      <li><b>ヘリ・バイク</b>ときどき屋上にヘリポートがあるビルがある（地図の H）。入口から入って中の階段で屋上へ上がり、F でヘリに乗る。Space 上昇・Shift 下降・W/S 前後・A/D 向き。歩道にはバイクと自転車（Shift でウィリー）。空で F を押すと飛び降りて、Space でパラシュート、もう一度押すと途中でしまえる（スマホは 上昇/下降・ジャンプ ボタン）</li>
      <li><b>オンライン</b>スマホ（Tab）の「オンライン」で部屋を作るか、友だちの部屋コード（4 文字）で入ると、最大 8 人で同じ街を走り回れる。街の車・人・警察もみんなの画面で同じ。撃ち合い・チャット・ボイスチャット（近くの人ほど大きく聞こえる。PC は T でミュート）もできる。ほかの人の車のそばで F（スマホは「乗る」）を押すと助手席に乗れる。部屋を作った人は「サーバー設定」で撃ち合い・警察・時間・天気・車や人の数・最大人数を変えたり、参加者を部屋から出したりできる</li>
      <li><b>水辺</b>海・湖・川では泳げる。岸につないである水上バイクやモーターボートにも F で乗れる。水の前で E を押すと釣り（ウキが沈んだら E）。魚は売れて、種類を集められる</li>
      <li><b>お店</b>銃・服・食事・修理と塗装・車屋・病院。地図のアイコンを目印に。ガンショップ・服屋・ダイナー・病院・セーフハウスは E で中に入れて、カウンターで買い物。銃を持ってダイナーや服屋に入ると強盗もできる（★★）</li>
      <li><b>改造・着せ替え</b>修理・塗装の店でエンジン・ブレーキ・タイヤ・車高・ネオン・外装・ホイール・模様・セッティングまで細かく改造できる。選ぶとすぐ車に見本が出て、決定するまでお金はかからない（登録した車は改造も覚える）。服屋では面白コスチュームや残像などのエフェクト、ボイスチャットの声の加工、好きな色の服、メガネ・帽子・上着・リュック、身長や体つきも変えられる。セーフハウスのクローゼットならただ</li>
      <li><b>手配度</b>人をおそったり警察の前で悪いことをすると ★ がつく。見つからずに逃げきるか、修理工場で塗り直すと消える</li>
      <li><b>救急車</b>近くで人が倒れると、サイレンを鳴らして救急車が来る。救急隊員が手当てして担架で運び、サイレンを鳴らして去っていく。救急車も奪える（★1）</li>
      <li><b>武器の持ちかえ</b>Q（スマホは「武器」ボタン）を長押しすると武器の一覧が出る。マウスか指を選びたい武器のほうへ倒し、離すと持ちかえる。PC はマウスホイールや数字キーでも変えられる</li>
      <li><b>動作</b>G（スマホは「動作」ボタン）を長押しすると、手を振る・踊る・座るなどの動作を選べる。短く押すと前に使った動作。動くと終わる。オンラインの友達にも見える</li>
      <li><b>スケボー</b>動作の一覧からいつでも乗れる。W でこぎ、Space をためて離すと跳ぶ。空中で板を回す・体を回す・つかむと技になり、柵やベンチ、花壇のふちに跳び乗ると滑る。技をつなぐほど点が増え、点はお金になる。転ぶと点は消える</li>
      <li><b>電動キックボード</b>歩道に停めてある立ち乗りの乗り物。F で乗れて、静かに街を走り回れる</li>
      <li><b>スキー・スノーボード</b>雪の積もった山が 6 つある（地図の ▲）。雪の上で動作の一覧を開くと、スキーとスノーボードが出る。斜面を滑り、跳んで回ると技になる</li>
      <li><b>ハンググライダー</b>山の斜面や屋上のふちで低いほうを向き、動作の一覧から選ぶと飛び立つ。飛び降りた途中からでも使える。斜面の上や上昇気流に入ると高く昇れる</li>
      <li><b>記念写真</b>動作の一覧から選ぶと、カメラが前へまわる。ポーズを選んで撮ると画像で保存できる。オンラインの友達も近くに並ぶと一緒に写る</li>
      <li><b>実績</b>いろいろな遊びの目標。達成するとお金やスケボーの絵柄がもらえる。スマホ（Tab）の「実績」で見られる</li>
      <li><b>梯子</b>一部のビルの、隣のビルとの隙間の壁に付いていて、屋上まで登れる。梯子に向かって歩くとつかまる（E でも可）。W / S（スマホはスティックの上下）で登り降り、Shift で速く、Space で手を離す。屋上の端では E で降りられる</li>
      <li><b>セントラルタワー</b>初期位置から大通りを東へ 600m ほど行った所に建つ、白い羽根がねじれた塔（地図の T）。真ん中のエレベーターで高さ 120m の展望台へ昇れる。展望台から先は梯子をつないで、高さ 246m の先端の足場まで登れる。地上から梯子だけで登ることもできる</li>
      <li><b>車内ラジオ</b>車に乗っているあいだ（車だけ）、ラジオの曲が順番に流れる（曲は飛ばせない）。B（スマホは「ラジオ」ボタン）でオン・オフ、音量は設定で。オンラインでは助手席の人にも聞こえる</li>
      <li><b>昼と夜・天気</b>時間がたつと夜になり、雨や霧の日もある。雨の日は道がすべる</li>
    </ul>
  </section>`);
  const box = $('#box'), cv = $('#cv');
  const hudMoney = $('#money'), hudFound = $('#found');
  // 隠しパッケージは廃止。上の欄は「終えた仕事」に使う（欄の文字は tools/build.py の HTML にある）
  if (hudFound && hudFound.previousElementSibling) hudFound.previousElementSibling.textContent = '終えた仕事';

  // ---------------------------------------------------------------- 描画の準備
  const QUALITY = {
    // lite: いちばん軽い。見える範囲・人・車・小物をしぼる
    lite: { farCity: 520, pr: 0.6, shadow: 0, shadowR: 30, radius: 200, bloom: false, msaa: 0, peds: 14, propVis: 70, treeHiR: 40, detailVis: 80, cars: 0.3, impD: 25, pedVis: 45, clouds: 0 },
    // propVis: 小物（街灯・消火栓など）を見せる距離、treeHiR: 細かい木の距離、detailVis: 植え込み・路面の線、shadowEvery: 影を何フレームごとに描くか（交互に重くなって歩くとガクガクするので今は使わない）、cars: 車の数の倍率
    min: { farCity: 800, pr: 0.75, shadow: 0, shadowR: 30, radius: 250, bloom: false, msaa: 0, peds: 30, propVis: 110, treeHiR: 80, detailVis: 140, cars: 0.55, impD: 40, pedVis: 60, clouds: 0 },
    low: { farCity: 1100, pr: 1, shadow: 1024, shadowR: 30, radius: 300, bloom: false, msaa: 0, peds: 45, propVis: 150, treeHiR: 130, detailVis: 200, cars: 0.8, impD: 55, pedVis: 90, clouds: 0 },
    mid: { farCity: 1600, pr: 1.25, shadow: 2048, shadowR: 55, radius: 460, bloom: true, msaa: 4, peds: 90, propVis: 220, treeHiR: 200, detailVis: 280, cars: 1, impD: 85, pedVis: 150, clouds: 1 },
    high: { farCity: 2200, pr: 1.75, shadow: 2048, shadowR: 70, radius: 620, bloom: true, msaa: 4, peds: 120, propVis: 270, treeHiR: 250, detailVis: 340, cars: 1, impD: 100, pedVis: 170, clouds: 2 },
  };
  // 画面の反射（SSR）と、リアルな光（cine.js: look 光の色合い / soft 影の輪郭 / ao 際の暗がり / rays 光の筋）。色合いは全部、ぼけは「中」から、暗がりと光の筋は「高」から。反射は「最高」だけ。細かい設定で 1 つずつ選べる
  for (const k in QUALITY) Object.assign(QUALITY[k], { ssr: 0, ssrWater: true, ssrRoad: true, ssrCar: true, ssrBldg: true, look: 1, soft: 0, ao: 0, rays: false });
  QUALITY.high.soft = 1; if (!touch) { QUALITY.mid.soft = 1; QUALITY.high.ao = 1; QUALITY.high.rays = true; }
  QUALITY.max = Object.assign({}, QUALITY.high, { look: 1, soft: 1, ao: 2, rays: true, ssr: 1, ssrBldg: false, shadow: 4096, shadowR: 110 }, touch ? { pr: 1.5, shadow: 2048, shadowR: 60, ao: 1, ssr: 0, clouds: 1, radius: 460, farCity: 1600 } : {});
  // 細かい設定（プリセットの上に上書きする項目。スマホと PC で別々）
  const QCK = touch ? 'qcT' : 'qc';
  // 重くて自動で下げたとき（opt.aq）は、選んである画質より優先する。設定で画質を選びなおすと消える
  const curQ = () => { if (CS.opt.aq && CS.opt.autoRes !== '0' && QUALITY[CS.opt.aq]) return QUALITY[CS.opt.aq]; const base = QUALITY[CS.opt[QK]] || QUALITY.mid, c = CS.opt[QCK]; return c && Object.keys(c).length ? Object.assign({}, base, c) : base; };
  let Q = curQ();
  globalThis.JG_LOWTEX = Q === QUALITY.lite || Q === QUALITY.min || Q === QUALITY.low; // 看板の絵を半分の大きさで読む（signs.js）
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: false, powerPreference: 'high-performance' });
  } catch (e) { G3.failed(box); return; }
  // グラフィックのメモリが足りなくなって画面が止まったとき: 次はいちばん軽い画質で始める
  cv.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); if (document.hidden) return;
    CS.opt.aq = 'lite'; CS.opt.autoRes = '1'; try { GM.save(); } catch { /* まだ始まっていない */ }
    const d = G3.overlay(box, '<div><h2>グラフィックのメモリが足りません</h2><p>開き直すと、いちばん軽い画質で始まります</p><button class="btn btn-primary" type="button">開き直す</button></div>'); d.style.zIndex = 60; d.querySelector('button').onclick = () => location.reload();
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // 発光（信号・ネオン・ランプなど）の色が白っぽくならないように: ACES は明るい部分を白へ寄せるので、
  // 明るくて鮮やかな色だけは「色合いと鮮やかさはそのまま、明るさだけ ACES と同じ」にする（ff0000 はちゃんと ff0000 に光る）
  if (!THREE.ShaderChunk.tonemapping_pars_fragment.includes('ACESFilmicToneMapping0')) {
    THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 ACESFilmicToneMapping( vec3 color ) {', 'vec3 ACESFilmicToneMapping0( vec3 color ) {') + `
vec3 ACESFilmicToneMapping( vec3 color ) {
	vec3 a = ACESFilmicToneMapping0( color );
	vec3 c = max( color, vec3( 0.0 ) ) * toneMappingExposure;
	float m = max( max( c.r, c.g ), c.b ), n = min( min( c.r, c.g ), c.b );
	if ( m < 1e-4 ) return a;
	float w = smoothstep( 0.5, 0.88, ( m - n ) / m ) * smoothstep( 0.9, 2.4, m );
	vec3 hp = c / m * max( max( a.r, a.g ), a.b );
	return mix( a, hp, w );
}
`;
  }
  installSSR(); installSoftShadow();
  // 描画プログラムは 1 度作ったら捨てない。three.js は使う素材が 1 つもなくなると捨てるので、目印の光・空の映り込み（2.5 秒ごと）・
  // 乗り物などが出るたびに作り直しになり、そのつど一瞬止まっていた。種類は限られるので、残してもメモリは増え続けない
  { const ps = renderer.info.programs; ps.push = function (p) { p.usedTimes++; return Array.prototype.push.call(this, p); }; }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  // 隠れている物（遠くの電車 660 両など）の位置は計算しない。見えるようになったフレームで計算される
  scene.updateMatrixWorld = function (force) {
    if (this.matrixAutoUpdate) this.updateMatrix();
    this.matrixWorld.copy(this.matrix); this.matrixWorldNeedsUpdate = false;
    for (const c of this.children) if (c.visible || force) {
      if (c.userData.still) { if (c.userData.still === c.children.length && !force) continue; c.userData.still = c.children.length || true; } // 動かない物（街の区画）は 1 回だけ
      c.updateMatrixWorld(true);
    }
  };
  scene.fog = new THREE.Fog(0xa0b4c8, 150, 600);
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 3400);
  const camFar0 = camera.far; // 建物の中では短くする（描く直前に決める）
  const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: Q.msaa });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const ssr = new SSRPass(composer, camera); composer.addPass(ssr);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0, 0.92); // 広がり方は下の bloomFactors で時間帯ごとに決める
  // ブルームの明るいところを取り出すときに、壊れた画素（NaN・無限大。強い反射が半精度の上限を超えたときなど）を消す。
  // そのままだとぼかしで画面の半分ほどが黒い四角になる（別の処理を足すと MSAA の画面をもう 1 枚使うので、ここに入れる）
  {
    const hm = bloom.materialHighPassFilter;
    const fs = hm.fragmentShader.replace(/texture2D\(\s*tDiffuse\s*,\s*vUv\s*\)/, 'safeTex(vUv)');
    if (fs !== hm.fragmentShader) {
      hm.fragmentShader = fs.replace(/void\s+main\s*\(\s*\)/, 'vec4 safeTex(vec2 uv){ vec4 c = texture2D(tDiffuse, uv); if (any(isnan(c)) || any(isinf(c))) return vec4(0.0); return clamp(c, 0.0, 64.0); }\nvoid main()')
        .replace(/gl_FragColor\s*=([^;]+);/, `gl_FragColor =$1;
float gm = clamp((texel.a - 3.0) / 30.0, 0.0, 1.0); // MER で光らせた物の印（carfree.js の GLOW_MARK）。どの色でも、発光の強さだけにじむ
if (gm > 0.0) { vec3 c = texel.rgb / max(max(texel.r, max(texel.g, texel.b)), 0.001); gl_FragColor.rgb = max(gl_FragColor.rgb, c * 1.7 * gm); gl_FragColor.a = 1.0; }`);
      hm.needsUpdate = true;
    }
  }
  const cine = new CinePass(camera, null); composer.addPass(cine);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------------------------------------------------------------- 空
  const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }';
  const SKY_FRAG = `
uniform vec3 uSun, uMoon, uZenith, uHorizon, uGround, uSunCol, uGlow, uCloudCol;
uniform float uNight, uTime, uCloud, uOver, uDeep;
varying vec3 vDir;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
#if CLOUD_Q > 0
#define ATMO_N 12
#else
#define ATMO_N 7
#endif
${ATMO_GLSL}
${CLOUD_GLSL}
void main(){
  vec3 d = normalize(vDir);
  float h = d.y, hb = max(h, 0.0);
  // 晴れ: 大気の散乱（atmo.js）。夜は暗い紺のグラデーションを足す。曇り・霧は灰色のグラデーションへ寄せる
  vec3 da = normalize(vec3(d.x, hb + 0.002, d.z)); // 地平線より下は地平線の色
  vec3 clear = atmo(da, uSun, 300.0) * ${SUN_I.toFixed(1)} + mix(vec3(0.016, 0.019, 0.03), vec3(0.003, 0.005, 0.012), pow(hb, 0.55)) * uNight;
  vec3 col = mix(clear, mix(uHorizon, uZenith, pow(hb, 0.55)), uOver);
  // 画面に出す空だけ、青を深くする（仕上げの明るさ調整 ACES で青が白っぽくなる分を、先に打ち消す）。地平線は霧の色とつながるのでそのまま。朝夕と夜、映り込み用の空は変えない
  float dk = uDeep * smoothstep(0.1, 0.4, uSun.y) * (1.0 - uOver) * smoothstep(0.0, 0.45, h);
  if (dk > 0.0) { float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(col, max(mix(vec3(l), col, 1.25), 0.0) * 0.66, dk); }
  if (h < 0.0) col = mix(col, uGround, smoothstep(0.0, 0.1, -h));
  float sd = max(dot(d, uSun), 0.0);
  col += uSunCol * (pow(sd, 8.0) * 0.12 + pow(sd, 90.0) * 0.45) * uOver * (1.0 - uCloud * 0.6); // 曇りのときの太陽のにじみ（晴れは大気が出す）
  col += uSunCol * smoothstep(0.99962, 0.99985, sd) * 40.0 * (1.0 - smoothstep(0.55, 0.9, uCloud));
  float md = max(dot(d, uMoon), 0.0);
  col += vec3(0.85, 0.9, 1.0) * (smoothstep(0.99975, 0.99992, md) * 3.0 + pow(md, 60.0) * 0.05) * uNight * (1.0 - uCloud * 0.8);
  if (uNight > 0.01 && h > 0.0) {
    vec3 p = d * 260.0; vec3 c = floor(p); float r = h31(c);
    if (r > 0.996) { float s = smoothstep(0.45, 0.0, length(fract(p) - 0.5)); col += vec3(s * (r - 0.996) * 600.0 * uNight * smoothstep(0.0, 0.2, h)) * (1.0 - uCloud); }
  }
#if CLOUD_Q > 0
  col = cloudMarch(col, d, sd);
#else
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.08) * 0.9 + vec2(uTime * 0.0035, uTime * 0.0012);
    float n = fbm(uv);
    float cov = smoothstep(1.0 - uCloud, 1.25 - uCloud, n) * smoothstep(0.0, 0.25, h);
    vec3 cc = uCloudCol * (0.72 + 0.45 * fbm(uv * 2.0 + 3.0)) + uSunCol * pow(sd, 6.0) * 0.25;
    col = mix(col, cc, cov * 0.92);
  }
#endif
  gl_FragColor = vec4(col, 1.0);
  // 仕上げの処理を全部切って画面へ直接描くときも、ほかの物と同じ明るさの調整をする（無いと空が濃すぎ、雲が真っ白につぶれる）
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
  const skyU = {
    uSun: { value: new V(0, 1, 0) }, uMoon: { value: new V(0, -1, 0) }, uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uCloudCol: { value: new THREE.Color() },
    uNight: { value: 0 }, uTime: { value: 0 }, uCloud: { value: 0.42 }, uOver: { value: 0 }, uDeep: { value: 1 },
    uWeather: { value: null }, uDetail: { value: null }, uCam: { value: new V() }, uWind: { value: new THREE.Vector2() },
  };
  { const ct = cloudTextures(); skyU.uWeather.value = ct.weatherTex; skyU.uDetail.value = ct.detailTex; }
  const skyMat = new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false, defines: cloudDefines(Q.clouds ?? 1) });
  let cloudShade = 0; // 今いる所が雲の影にどれだけ入っているか（太陽の光を弱める）
  const sky = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), skyMat);
  sky.scale.setScalar(100); sky.frustumCulled = false; sky.renderOrder = 999;
  sky.onBeforeRender = (r, sc, cam) => { skyU.uCam.value.copy(cam.position); skyU.uDeep.value = 1; };
  sky.userData.city = true; scene.add(sky);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(sky.geometry, skyMat); envSky.scale.setScalar(50); envScene.add(envSky); envSky.onBeforeRender = () => { skyU.uDeep.value = 0; };
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null, envHour = -99, envTimer = 0;

  const hemi = new THREE.HemisphereLight(0xbcd0e8, 0x4a4438, 0.8); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  scene.add(sun); scene.add(sun.target); cine.sun = sun;
  function setupShadow() {
    sun.shadow.mapSize.set(Q.shadow || 512, Q.shadow || 512);
    const c = sun.shadow.camera; c.left = -Q.shadowR; c.right = Q.shadowR; c.top = Q.shadowR; c.bottom = -Q.shadowR; c.near = 1; c.far = 600; c.updateProjectionMatrix();
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    // 1 を超えた分 = 太陽のにじみ（奥行き 599m × 傾き ÷ 影の地図の幅）。cine.js の自然なぼけ
    sun.shadow.radius = Q.soft ? 1 + 599 * 0.035 / (Q.shadowR * 2) : 1;
  }
  setupShadow();
  const headLight = new THREE.SpotLight(0xfff2dc, 0, 140, 0.48, 0.55, 1.6);
  scene.add(headLight); scene.add(headLight.target);

  // ---------------------------------------------------------------- 世界
  const M = createMaterials();
  const sea = new Sea(scene); let seaFar = null; // seaFar: 遠くの街を 2.6km より先まで描くときの、外側の海
  M.water = makeWaterMaterial(sea.uTime, M.night.uNight);
  let edgeToastT = 0;
  const PROPS = createPropGeos();
  const chunks = new ChunkManager(scene, M, { props: PROPS, trees: createTreeGeos() }, { radius: Q.radius, propVis: Q.propVis, treeHiR: Q.treeHiR, detailVis: Q.detailVis });
  chunks.shopOf = (cx, cz) => { const h = homePlace(); return h && h.cx === cx && h.cz === cz ? h : shopAt(cx, cz); };
  const farLand = new FarLand(scene, (x, z, ny, h, w) => chunks.groundColor(x, z, ny, h, w));
  const farWild = new FarWild(scene); // 遠くの田舎の道と森
  const farCity = new FarCity(scene, chunks, M.building); // 遠くの街（LOD）: 本物と同じ形・同じ外壁
  const carLod = new CarLOD(scene), blinkers = new Blinkers(scene); let blinkCar = null;
  const _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4(); // 前のフレームのカメラで、映らない遠くの車を描かない
  const world = new World({ ground: (x, z, y, n = true, nc) => groundAt(x, z, y, n, nc), queryStatics: (a, b, c, d, e, f, cb) => chunks.queryStatics(a, b, c, d, e, f, cb) });
  const audio = new GameAudio();
  audio.setVolume(CS.opt.volume);
  const effects = new Effects({ scene, M, props: PROPS, world, audio });
  const traffic = new Traffic({ scene, world, M, audio });
  traffic.density = CS.opt.density;
  const crowd = new Crowd(scene, 320);

  // ---------------------------------------------------------------- プレイヤー
  const P = {
    pos: new V(), vel: new V(), r: 0.3, onGround: true, yaw: 0,
    person: makePerson(CS.look), hp: CS.maxHp, maxHp: CS.maxHp, armor: CS.armor || 0,
    car: null, mech: null, ragT: 0, dead: false, inv: 0, freeze: 0, crouch: false,
    aim: false, aimT: 0, weapon: 'fist', clip: {}, reloadT: 0, fireCool: 0, punchHit: false,
    lastHurt: 99, shotCop: false, airVy: 0, climb: null,
  };
  P.person.look = CS.look;
  // 歩いている自分（交通 AI の前の障害物として。W がないと幅の判定が NaN になって無視されていた）
  const foot = { body: { pos: P.pos, v: P.vel }, spec: { geo: { L: 0.6, W: 0.7 } }, speed: 0, isFoot: true };

  const GM = {
    THREE, scene, camera, renderer, world, chunks, traffic, effects, audio, M, crowd, box, touch, J, CS, P,
    qKey: QK, qcKey: QCK, QUALITY, hour: CS.hour ?? 9, night: 0, day: 1, time: 0, paused: true, mouseLocked: false,
    weather: { kind: 'clear', rain: 0, fog: 0, cloud: 0.35, wet: 0, nextT: 120 + Math.random() * 200, target: { rain: 0, fog: 0, cloud: 0.35 } },
    aimRay: { o: new V(), d: new V() },
  };
  // 図鑑（modelbook.js）: ゲームの中で見た物を記録する
  GM.seen = (k) => { if (k) (CS.seen ||= {})[k] = 1; };
  const peds = (GM.peds = new Peds(GM));
  const arms = (GM.arms = new Arms(GM));
  const police = (GM.police = new Police(GM));
  const amb = (GM.amb = new Ambulance(GM));
  const places = (GM.places = new Places(GM)), msShops = new MsShops(GM); GM.heavy = new HeavyJobs(GM);
  GM.faceView = (yaw, pitch) => { camS.yaw = yaw; camS.pitch = pitch; camS.init = false; };
  const ui = (GM.ui = new UI(GM, box));
  const hasRadio = GM.hasRadio = (c) => !!c && !!CARS[c.type] && !c.spec.tank; // ラジオが付いているのは車だけ（バイク・自転車・戦車・船・空の乗り物には無い）
  const passRadio = () => { const r = P.pass && net.on ? net.remotes.get(P.pass.id) : null; return !!r && hasRadio(r.car); }; // 助手席に乗せてもらっている車に付いているか
  const radio = GM.radio = new Radio(GM); // 車内ラジオ（radio.js）

  GM.focusPos = () => (P.car ? P.car.body.pos : P.mech ? P.mech.pos : P.pos);
  // ジムの足もとの高さ（地形と建物の屋根。小物は無視）
  GM.mechFloor = (x, z, r = 2.5, y = null) => { // y: 今の高さ（倒れたビルの塊の上に立てる）
    let h = heightAt(x, z);
    if (y !== null && chunks.movers.length) h = Math.max(h, wreck.floorAt(x, z, y));
    chunks.queryStatics(x - r, -1e4, z - r, x + r, 1e4, z + r, (st) => { if (!st.building || st.maxY <= h || (st.deco && Math.min(st.h[0], st.h[2]) < 2 && !st.slope) || !inStatic(st, x, z, r)) return; const t = topAtW(st, x, z); if (t > h) h = t; }); // 斜めの建物（空港）は、囲む四角ではなく本当の向きの箱で見る
    return h;
  };
  GM.mechEject = (destroyed) => exitMech(true, destroyed);
  // 真下（±1m）の建物の上面で y より低いうちいちばん高いもの（屋上のヘリ用）。なければ -1e9
  GM.roofAt = (x, z, y) => {
    let h = -1e9;
    chunks.queryStatics(x - 1, -1e4, z - 1, x + 1, y, z + 1, (st) => { if (!st.building || st.maxY <= h || !inStatic(st, x, z, 1)) return; const t = topAtW(st, x, z); if (t <= y && t > h) h = t; });
    return h;
  };
  const msHit = GM.msHit = new MechHit(GM, world);
  const boats = (GM.boats = []);
  let rides = null; // ヘリ・バイク・自転車（rides.js）
  GM.allCars = () => { const L = traffic.cars.concat(police.cars, places.jobCars, boats, amb.list, rides ? rides.list : []); if (P.car && !L.includes(P.car)) L.push(P.car); return L; };
  const leisure = (GM.leisure = new Leisure(GM, world));
  const rail = (GM.rail = new Rail(GM));
  { let bm = null; chunks.bridgeMats = () => (bm ||= rail.elev.roadBridge()); } // 道路の橋のコンクリートと鋼
  const airways = (GM.airways = new Airways(GM)); // 空港と旅客機（airport.js）
  const sharks = (GM.sharks = new Sharks(GM)); // 沖のサメ（sharks.js）
  const sealife = (GM.sealife = new SeaLife(GM)), splash = (GM.splash = new Splash(GM)); // 海の中の景色・水しぶき
  rides = GM.rides = new Rides(GM, world, chunks);
  GM.touch = touch; // スマホ（ui.js の案内の出し分け）
  const tower = GM.tower = new SymbolTower(GM, scene, M.night.uNight); // 街のシンボルの塔
  const net = GM.net = new Net(GM); // オンラインモード（net.js）
  CS.netName ||= 'プレイヤー' + Math.floor(100 + Math.random() * 900);
  addEventListener('pagehide', () => net.leave(true));
  traffic.avoid = peds.avoid = (x, z, R) => net.on && net.world.nearRemote(x, z, R); // ほかの人の目の前には車・人を出さない
  GM.enterCar = (c) => enterCar(c);
  GM.enterMech = (m) => { if (!P.car && !P.mech) enterMech(m); };
  GM.lineClear = (ax, ay, az, bx, by, bz) => chunks.segmentHit(ax, ay, az, bx, by, bz) >= 0.999;
  GM.toast = (m, s) => ui.toast(m, s);
  const wreck = GM.wreck = new Wreck(GM, scene, M, chunks); // 建物が壊れる（wreck.js）
  wreck.warm(); wreck.onChange = (cx, cz, st) => farCity.record(cx, cz, st);

  GM.banner = (t, s, cls) => ui.big(t, s, cls);
  GM.save = save;
  const interiors = GM.interiors = new Interiors(GM); // 建物の中（店・セーフハウス）
  GM.camYaw = () => camS.yaw;
  GM.camYawSet = (y) => { camS.yaw = y; };
  GM.camSnap = () => { camS.init = false; };
  GM.knockPlayer = (d, sp, t) => knockPlayer(d, sp, t);
  // 倒れている間と起きた直後（ハメ防止）: 戦車・ジム・ヘリは撃たない。警官は倒れている間だけ撃たない
  GM.playerDown = (after = true) => !P.car && !P.mech && !P.dead && (P.ragT > 0 || (after && (P.upT || 0) > 0));
  GM.envDirty = () => { envTimer = 0; };
  GM.beep = (f) => { if (!audio.ctx || audio.ctx.state !== 'running') return; audio.tone(audio.sfx, audio.ctx.currentTime, 0.18, 'square', f, f, 0.08); };
  GM.thud = (pos, sp) => { if (!audio.ctx || audio.ctx.state !== 'running') return; const t = audio.ctx.currentTime, o = audio.out(pos); audio.tone(o, t, 0.18, 'sine', 120, 50, clamp(sp / 15, 0.2, 1)); audio.noiseBurst(o, t, 0.12, 'lowpass', 900, 200, 0.8, clamp(sp / 18, 0.15, 0.8)); };
  GM.crime = (pts, pos, kind) => police.crime(pts, pos, kind);
  GM.spend = (n) => { if (CS.money < n) { ui.toast('お金が足りない', 1.8); return false; } CS.money -= n; save(); return true; };
  GM.addMoney = (n) => { CS.money += n; if (GM.stat) GM.stat.earn = (GM.stat.earn || 0) + n; };
  GM.reward = (n, label, coins = 0) => {
    GM.addMoney(n); ui.toast(`+¥${n.toLocaleString()}　${label}`, 2.5);
    if (coins > 0) J.addCoins(coins, `GTA ${label}`);
    J.sfx.coin && J.sfx.coin();
    save();
  };
  GM.heal = (n) => { P.hp = Math.min(P.maxHp, P.hp + n); };
  GM.applyLook = () => { P.person.look = CS.look; if (net.on) net.out(net.hello(), true); }; // オンライン: 着がえたらみんなの画面も
  GM.pickup = (kind, amount) => {
    if (kind === 'cash') { CS.money += amount; ui.toast(`+¥${amount}`, 1.2); }
    else { const w = P.weapon !== 'fist' ? P.weapon : Object.keys(CS.guns)[0]; if (w) { CS.guns[w] += amount; ui.toast(`弾 +${amount}`, 1.2); } else { CS.money += 30; ui.toast('+¥30', 1.2); } }
    J.sfx.coin && J.sfx.coin();
  };
  GM.jobDone = (Jb, msg) => {
    const pay = Array.isArray(Jb.pay) ? Jb.pay[(Jb.place || 1) - 1] : Jb.pay || 0;
    GM.addMoney(pay);
    const coins = clamp(Math.round(pay / 50), 5, 80);
    J.addCoins(coins, `GTA ${Jb.name}`);
    CS.jobs++; J.setBest('cityJobs', CS.jobs);
    ui.big('成功', msg, 'ok', 3);
    J.sfx.win && J.sfx.win();
    save();
  };
  GM.onPedKilled = (p) => {
    if (p.role === 'cop') police.crime(6, p.pos, 'copkill');
    else if (p.role === 'civ') police.crime(1.6, p.pos, 'kill');
  };
  GM.onPedHurt = (p) => {
    if (p.role === 'cop') { police.crime(2, p.pos, 'copkill'); P.shotCop = true; }
    else if (p.role === 'civ') police.crime(0.4, p.pos, 'hit');
  };

  // ---------------------------------------------------------------- 体力
  GM.damagePlayer = (dmg, o = {}) => {
    if (P.mech) { if (!P.dead && dmg > 0 && !GM.cheats.god) P.mech.hurt(dmg, false); return; } // ジムに乗っているときはジムが受ける
    if (P.dead || P.inv > 0 || dmg <= 0 || GM.cheats.god) return;
    if (P.armor > 0) { const a = Math.min(P.armor, dmg * 0.7); P.armor -= a; dmg -= a; }
    P.hp -= dmg; P.lastHurt = 0;
    ui.hurt(clamp(dmg / 35, 0.15, 0.6));
    if (o.from && !P.car) { /* 当たった向きの表示は省略 */ }
    if (P.hp <= 0) wasted(o);
  };
  // 死んだ: 体は物理で崩れ落ち（ragdoll.js）、画面が白黒になって WASTED
  function wasted(o = {}) {
    if (P.dead) return;
    P.dead = true; P.hp = 0;
    // 乗り物の中で死んだ: 体は乗り物の勢いをほぼそのままもらって飛ぶ（速すぎると街の読みこみを追いこすので 40m/s まで）
    const carV = P.car ? P.car.body.v.clone().multiplyScalar(0.9).clampLength(0, 40) : P.mech && P.mech.vel ? P.mech.vel.clone().clampLength(0, 40) : null, fell = !P.onGround || !!carV;
    if (P.car) { exitCar(true); }
    if (P.mech) exitMech(true);
    if (carV) P.vel.copy(carV);
    // 崩れる体は人の見た目の位置から始まる。乗り物の中では見た目の位置が乗る前のままなので、いまの位置に合わせる
    // （合わせないと、車に乗った場所で倒れていた）
    { const ps = P.person; ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw; ps.sit = 0; ps.bike = 0; ps.chute = 0; ps.air = 0; ps.speed = 0; }
    P.ragT = 99;
    const push = new V();
    if (o.from) push.set(P.pos.x - o.from.x, 0, P.pos.z - o.from.z);
    if (push.lengthSq() < 1e-4) push.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); // 当たった向きがわからなければ後ろへ
    push.normalize().multiplyScalar(1.6 + Math.random() * 0.8);
    P.person.rag = {
      ready: false, vel: new V(P.vel.x, fell ? P.vel.y : Math.max(0, P.vel.y), P.vel.z), push, // 空中なら落ちている速さも残す
      ground: (x, z, y) => floorAt(x, z, y),
      query: (a, b, c, d, e, f, cb) => chunks.queryStatics(a, b, c, d, e, f, cb),
      bodies: (a, b, c, d, e, f, cb) => { for (const x of world.bodies) if (x.max.x > a && x.min.x < d && x.max.y > b && x.min.y < e && x.max.z > c && x.min.z < f) cb(x); },
    };
    P.vel.set(0, 0, 0);
    const cv = renderer.domElement; cv.style.transition = 'filter 1.4s'; cv.style.filter = 'grayscale(.92) brightness(.82) contrast(1.08)';
    setTimeout(() => { if (P.dead && P.person.rag) ui.big('WASTED', '病院へ運ばれます', 'wasted', 4.6); }, 900);
    if (places.job) places.endJob(false, null, true);
    setTimeout(() => respawn('hospital'), 5600);
  }
  // 倒れた体（ラグドール）は、生き返ったあとも 3 分その場に残る（いちばん新しい 8 人まで）。車などが当たれば動く
  // オンライン: 残すかどうかは倒れた本人の画面が決めて知らせる（'cp'）。そのあとは、いちばん近い人の画面が動かし、ほかの人はそれに合わせる
  const corpses = []; let corpseN = 0;
  const ragEnv = () => ({ ground: (x, z, y) => floorAt(x, z, y), query: (a, b, c, d, e, f, cb) => chunks.queryStatics(a, b, c, d, e, f, cb),
    bodies: (a, b, c, d, e, f, cb) => { for (const x of world.bodies) if (x.max.x > a && x.min.x < d && x.max.y > b && x.min.y < e && x.max.z > c && x.min.z < f) cb(x); } });
  const corpseMsg = (c) => { const P0 = c.ps.rag.p; c.k ||= net.id + ':' + (++corpseN); c.sent = P0.map((p) => p.clone()); return { t: 'cp', k: c.k, by: c.by || net.id, a: Math.round(c.t), l: c.ps.look, p: P0.flatMap((p) => [p.x, p.y, p.z]).map((v) => Math.round(v * 100) / 100) }; };
  const addCorpse = (c) => { corpses.push(c); if (corpses.length > 8) corpses.shift(); return c; };
  GM.leaveCorpse = (ps, r = null) => {
    const R = ps.rag;
    if (!R || !R.ready || (!r && GM.inside)) return;
    if (r && r.cpT !== undefined && GM.time - r.cpT < 4) return; // もう本人から届いている
    if (R.tgt) { R.tgt = null; R.p.forEach((p, i) => R.q[i].copy(p)); R.acc = 0; }
    let mv = 0; R.p.forEach((p, i) => { mv = Math.max(mv, p.distanceToSquared(R.q[i])); });
    if (!r && mv > 0.05 * 0.05) return; // まだ落ちている途中（空中）なら残さない
    const c = addCorpse({ ps: { ...ps, look: { ...ps.look }, rag: R, handM: null, chuteOff: null }, t: 0, k: null, by: r ? r.id : null, prov: r ? 2 : 0 });
    if (!r && net.on) net.out(corpseMsg(c), true);
  };
  GM.corpseList = () => corpses.filter((c) => !c.prov).map(corpseMsg);
  GM.clearCorpses = () => { corpses.length = 0; };
  GM.corpseIn = (m) => {
    if (typeof m.k !== 'string' || m.k.length > 60 || typeof m.by !== 'string' || !Array.isArray(m.p) || m.p.length !== 51 || !m.p.every(Number.isFinite)) return;
    const T = Array.from({ length: 17 }, (_, i) => new V(m.p[i * 3], m.p[i * 3 + 1], m.p[i * 3 + 2]));
    if (T.some((p) => p.distanceToSquared(T[0]) > 9)) return;
    let c = corpses.find((q) => q.k === m.k);
    if (c) { c.ps.rag.tgt = T; c.sent = null; c.heard = GM.time; return; }
    for (let i = corpses.length - 1; i >= 0; i--) if (corpses[i].prov && corpses[i].by === m.by) corpses.splice(i, 1);
    const r = net.remotes.get(m.by); if (r) r.cpT = GM.time;
    const ps = makePerson(safeLook(m.l)), age = clamp(Number(m.a) || 0, 0, 180); ps.x = T[0].x; ps.y = T[0].y; ps.z = T[0].z;
    ps.rag = ragFrom({ ready: true, acc: 0, ...ragEnv() }, T);
    addCorpse({ ps, t: age, k: m.k, by: m.by, prov: 0, heard: GM.time });
  };
  // この体を動かす係か（いちばん近い人）
  function corpseMine(p) {
    if (!net.on) return true;
    const f = GM.focusPos(), d = p.distanceToSquared(f);
    for (const r of net.remotes.values()) if (r.st && GM.time - r.seen < 3) { const e = p.distanceToSquared(r.pos); if (e < d || (e === d && r.id < net.id)) return false; }
    return true;
  }
  function drawCorpses(dt) {
    for (let i = corpses.length - 1; i >= 0; i--) {
      const c = corpses[i], R = c.ps.rag, p = R.p[0]; c.t += dt;
      if (c.t > 180 || (c.prov && (c.prov -= dt) <= 0)) { corpses.splice(i, 1); continue; } // 本人から届かなかった仮の体は消す
      if (net.on && !c.prov) {
        if (corpseMine(p) && !(GM.time - (c.heard ?? -9) < 1)) { // 係になった: 自分の画面の物理で動かし、動いたら知らせる
          if (R.tgt) { R.tgt = null; R.p.forEach((q, k) => R.q[k].copy(q)); R.acc = 0; }
          c.outT = (c.outT || 0) - dt;
          if (c.outT <= 0) { c.outT = 0.3; if (!c.sent) c.sent = R.p.map((q) => q.clone()); else if (R.p.some((q, k) => q.distanceToSquared(c.sent[k]) > 0.0064)) net.out(corpseMsg(c), true); }
        } else if (!R.tgt) R.tgt = R.p.map((q) => q.clone());
      } else if (!net.on && R.tgt) { R.tgt = null; R.p.forEach((q, k) => R.q[k].copy(q)); R.acc = 0; }
      if (p.distanceToSquared(camera.position) > 120 * 120) { if (R.tgt) R.p.forEach((q, k) => q.copy(R.tgt[k])); continue; } // 遠く: 描かず、動かさない（足もとの建物が無くなっても落ちない）
      stepAnim(c.ps, dt); crowd.add(c.ps);
    }
  }
  function clearDeathFx() { P.person.rag = null; const cv = renderer.domElement; cv.style.transition = ''; cv.style.filter = ''; }
  GM.busted = () => {
    if (P.dead || P.mech) return;
    P.dead = true;
    if (P.car) exitCar(false);
    P.person.hands = 1;
    // 武器と弾は全部取り上げ（すぐ保存: 釈放の前に読み込み直しても戻らない）
    const armed = Object.keys(CS.guns).length > 0;
    CS.guns = {}; P.clip = {}; P.weapon = 'fist'; P.reloadT = 0; save();
    ui.big('逮捕された', armed ? '武器は没収。罰金を払って釈放' : '罰金を払って釈放', 'fail', 4);
    if (places.job) places.endJob(false, null, true);
    setTimeout(() => respawn('jail'), 3600);
  };
  function nearestHospital() {
    const fp = GM.focusPos();
    let best = null, bd = Infinity;
    const ccx = Math.floor(fp.x / G), ccz = Math.floor(fp.z / G);
    for (let dz = -14; dz <= 14; dz++) for (let dx = -14; dx <= 14; dx++) {
      const s = shopAt(ccx + dx, ccz + dz);
      if (s && s.kind === 'hospital') { const d = Math.hypot(s.x - fp.x, s.z - fp.z); if (d < bd) { bd = d; best = s; } }
    }
    return best || homePlace();
  }
  function respawn(kind) {
    const fee = Math.min(CS.money, 50000, kind === 'jail' ? 500 + Math.round(CS.money * 0.04) : 300 + Math.round(CS.money * 0.02));
    CS.money -= fee;
    police.clear(null);
    if (kind !== 'jail') GM.leaveCorpse(P.person);
    const s = kind === 'jail' ? places.sidewalkSpot(120, 200) : nearestHospital();
    placePlayer(s.x + (s.fx || 0) * 1.4, s.z + (s.fz || 0) * 1.4);
    if (s.fx !== undefined) { P.yaw = Math.atan2(s.fx, s.fz); camS.yaw = P.yaw; camS.pitch = 0.15; }
    P.dead = false; P.ragT = 0; P.hp = P.maxHp; P.inv = 3; P.person.lie = 0; P.person.hands = 0; P.vel.set(0, 0, 0); clearDeathFx();
    ui.toast(kind === 'jail' ? `釈放された（罰金 ¥${fee.toLocaleString()}）` : `病院で治療を受けた（¥${fee.toLocaleString()}）`, 4);
    save();
  }
  function placePlayer(x, z) {
    if (P.mech) exitMech(true);
    if (GM.rail) { GM.rail.ride = null; GM.rail.under = null; }
    if (GM.airways) GM.airways.ride = null;
    P.ride = P.msr = null; // 車の屋根・モビルスーツに乗っていた（はねられて乗り上げた）なら離す。残すと次のフレームで元の車の上へ引き戻される
    P.pos.set(x, heightAt(x, z) + 0.05, z); P.vel.set(0, 0, 0);
    const t0 = performance.now();
    while (chunks.update(x, z, 30) > 0 && performance.now() - t0 < 800) { /* 生成 */ }
    camS.init = false;
  }
  // 初期位置（はじめて遊んだときに立つ場所）へ戻る
  GM.goStart = () => {
    if (police.level > 0) { ui.toast('手配中は初期位置に戻れない', 2); return false; }
    if (P.car) exitCar(false);
    const h = homePlace();
    let x = h ? h.x + (h.fx || 0) * 1.3 : 0, z = h ? h.z + (h.fz || 0) * 1.3 : 0;
    placePlayer(x, z);
    if (groundInfo(x, z, false).onRoad) { const s = places.sidewalkSpot(3, 20, { x, z }); placePlayer(s.x, s.z); }
    if (h) { P.yaw = Math.atan2(h.fx || 0, h.fz || 1); camS.yaw = P.yaw; }
    save(); ui.toast('初期位置に戻った', 2);
  };
  GM.unstuck = () => { if (P.car) exitCar(false); const s = places.sidewalkSpot(10, 40); placePlayer(s.x, s.z); };
  GM.sleep = () => {
    const was = GM.hour;
    GM.hour = 8; envTimer = 0; P.hp = P.maxHp;
    ui.big('おはよう', `${Math.floor(was)} 時 → 8 時`, 'ok', 2.5);
    save();
  };

  // ---------------------------------------------------------------- 車
  function applyCarAssist(c) { c.auto = true; c.assist.abs = true; c.assist.tcs = true; c.assist.steer = true; c.onShift = (d) => audio.shift(d); }
  function makeCar(type, color, x, z, yaw, speed = 0) {
    const spec = CARS[type];
    const v = new Vehicle(type, spec, { color, scene, plateTex: M.plateTex, darkRims: !!spec.geo.sporty });
    v.spawn(x, heightAt(x, z), z, yaw, speed);
    world.add(v.body);
    return v;
  }
  GM.repairCar = (c) => {
    c.repair(); c.exploded = false; c.burnT = 0;
    const p = c.model.paint; p.color.setHex(c.color); applyFinish(c);
    ui.toast('修理した', 1.5);
  };
  // 手持ちの武器を入れ替える（車に付けた・外したとき）
  GM.setGuns = (g) => {
    for (const k of Object.keys(CS.guns)) if (!(k in g)) { delete CS.guns[k]; delete P.clip[k]; if (P.weapon === k) { P.weapon = 'fist'; P.reloadT = 0; } }
    for (const k in g) { CS.guns[k] = g[k]; if (P.clip[k] !== undefined) P.clip[k] = Math.min(P.clip[k], g[k]); }
  };
  // 登録した車を手放す: 付けていた武器は外して手元に戻す（街に出ている同じ車からも外す）
  GM.dropReg = (o) => {
    const pa = o && o.mods && o.mods.pa; if (!pa || !readPa(pa).some(gunOf)) return;
    const r = moveGuns(CS.guns, pa, writePa(readPa(pa).filter((q) => !gunOf(q)))); if (!r) return;
    GM.setGuns(r.guns); o.mods = { ...o.mods, pa: r.pa }; for (const c of GM.allCars()) if (c.reg === o) applyMods(c, o.mods);
    ui.toast('付けていた武器を手元に戻した', 2.5);
  };
  GM.registerCar = (c) => {
    if (!c) return;
    if (c.boat || c.board || c.glider || (c.special && !c.bike)) { ui.toast(`${c.spec.name}は登録できない`, 2); return; } // バイク・自転車は登録できる
    if (CS.cars.length >= 8) { ui.toast('登録できるのは 8 台まで（スマホで手放せます）', 2.5); return; }
    const o = { type: c.type === 'taxi' ? 'sedan' : c.type, color: c.color };
    if (c.mods) o.mods = packMods(c.mods);
    CS.cars.push(o);
    c.owned = true; c.reg = o; // 改造・塗装したら登録の中身も変える（ui.js の garage）
    ui.toast(`${(CARS[c.type] || c.spec).name} を登録した`, 2); save();
  };
  // MS の修理・登録・呼び出し（店の画面は ui.js の msGarage）。登録は車とは別に 8 機まで
  GM.repairMech = (m, quiet) => { m.hp = m.maxHp = m.maxHp || 4200; m.healed = true; m.fnB = 0; if (m.isMs) { m.guardE = 1; m.guardOff = 0; m.shB = false; if (m.purged) m.spE = 1; } if (m.isF91) { m.guard = 1; m.guardOff = 0; } if (!quiet) ui.toast('修理した', 1.5); };
  GM.registerMech = (m) => {
    if ((MS_INFO[mechKey(m)] || {}).cheat) { ui.toast('この機体は登録できない', 2); return; }
    const L = CS.ms ||= [];
    if (L.length >= 12) { ui.toast('登録できるのは 12 機まで（スマホで手放せます）', 2.5); return; }
    const o = { k: mechKey(m) }; if (m.noSell) o.n = 1;
    L.push(o); m.reg = o; ui.toast(`${MECH_NAME(o.k)} を登録した`, 2); save();
  };
  GM.giftMech = (k) => { const L = CS.ms ||= []; if (L.some((o) => o.k === k)) return false; L.push({ k }); save(); return true; }; // ほうび（heavyjobs.js）。もう持っていれば増やさない。12 機の上限をこえても受け取れる
  GM.buyMech = (k, price) => { // 裏武器屋（ui.js の msShop）
    const L = CS.ms ||= []; if (L.length >= 12) { ui.toast('登録できるのは 12 機まで（スマホで手放せます）', 2.5); return false; }
    if (!GM.spend(price)) return false;
    const o = { k }; L.push(o); save(); msShops.deliver((x, z, yaw) => newMech(o, x, z, yaw)); ui.big('購入', `${MECH_NAME(k)}　スマホの「車」から呼べます`, 'ok', 3); return true;
  };
  // 裏武器屋で売れる機体: 登録した機体（どこにあっても）と、店の近く（120m）に止めてある登録していない機体（奪ったジムなど）
  GM.sellList = () => [
    ...(CS.ms || []).map((o) => ({ k: o.k, o, price: o.n ? 0 : msSellPrice(o.k) })),
    ...police.mechs.filter((m) => !m.isDom && m.ready && !m.dead && !m.gone && !m.rise && !m.netProxy && !m.pilot && m.empty && !m.reg && Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z) < 120).map((m) => ({ k: mechKey(m), m, price: m.noSell ? 0 : msSellPrice(mechKey(m)) })),
  ];
  GM.sellMech = (e) => {
    if (!e.price || (e.o ? !CS.ms.includes(e.o) : e.m.gone || e.m.dead || e.m.pilot)) return false;
    if (e.o) { CS.ms.splice(CS.ms.indexOf(e.o), 1); for (const m of police.mechs) if (m.reg === e.o && !m.netProxy) m.gone = true; } else e.m.gone = true;
    GM.reward(e.price, `${nameOf(e.o, MECH_NAME(e.k))} を売った`); return true;
  };
  const newMech = (o, x, z, yaw) => {
    const m = o.k === 'raf' ? new Raf(GM, x, z) : o.k === 'f91' ? new F91(GM, x, z) : o.k === 'gm' ? new Mech(GM, x, z) : o.k === 'dom' ? new DomRide(GM, x, z) : new Ms(GM, o.k, x, z);
    m.yaw = yaw; m.empty = true; m.healed = true; m.own = true; m.reg = o; m.noSell = !!o.n; police.mechs.push(m); return m;
  };
  GM.callMech = (i) => {
    const o = (CS.ms || [])[i]; if (!o) return;
    if (P.car || P.mech || P.pass || P.dead || GM.inside || rail.ride || rail.under || airways.ride) { ui.toast('外を歩いているときに呼べる', 2); return; }
    if (!GM.spend(1000)) return;
    for (const m of police.mechs) if (m.reg === o && !m.pilot) m.gone = true; // 前に呼んだ同じ機体は片づける
    const s = beside(o.k === 'raf' ? 26 : 18); newMech(o, s.x, s.z, s.yaw + Math.PI);
    const I = MS_INFO[o.k]; ui.big(nameOf(o, MECH_NAME(o.k)), I ? msCredit(I, GM.cheats.hml) : o.k === 'f91' ? '3D モデル: JUSTGAME（CC BY 4.0・改変）' : '', '', 3.5);
  };
  // 道の上の、見えにくい場所に車を出す
  function roadSpawnNear(minD, maxD) {
    const fp = GM.focusPos(), _lp = { x: 0, z: 0, dx: 0, dz: 0 };
    for (let k = 0; k < 30; k++) {
      const a = Math.random() * TAU, d = minD + Math.random() * (maxD - minD);
      const rq = roadQuery(fp.x + Math.cos(a) * d, fp.z + Math.sin(a) * d, 30);
      if (!rq) continue;
      const fr = segFrac(rq.a, rq.i, rq.s);
      if (fr < 0.18 || fr > 0.82) continue;
      lanePoint(rq.a, rq.i, rq.s, 1, 0, _lp);
      let clear = true;
      for (const c of GM.allCars()) if ((c.body.pos.x - _lp.x) ** 2 + (c.body.pos.z - _lp.z) ** 2 < 100) { clear = false; break; }
      if (clear) return { x: _lp.x, z: _lp.z, yaw: Math.atan2(_lp.dx, _lp.dz) };
    }
    return null;
  }
  GM.callCar = (i) => {
    const o = CS.cars[i]; if (!o) return;
    if (!GM.spend(200)) return;
    const sp = roadSpawnNear(30, 70);
    if (!sp) { CS.money += 200; ui.toast('近くに道がない', 2); return; }
    const ride = !!RIDES[o.type]; // バイク・自転車
    const c = ride ? rides.add(o.type, sp.x, sp.z, sp.yaw, { color: o.color }) : makeCar(o.type, o.color, sp.x, sp.z, sp.yaw, 0);
    c.owned = true; c.reg = o;
    if (ride) applyMods(c, o.mods); // バイク・自転車は塗装（仕上げ・MER）だけ
    else { if (o.mods) applyMods(c, o.mods); traffic.adopt(c); }
    places.waypoint = { x: sp.x, z: sp.z, col: 0x5aff8a, r: 3, label: nameOf(o, ride ? `自分の${RIDES[o.type].name}` : '自分の車') }; places.routeT = 0;
    ui.toast(`${nameOf(o, (CARS[o.type] || RIDES[o.type]).name)} を近くの道に届けた（地図の目印）`, 3);
  };
  GM.buyCar = (type, shop) => {
    const cols = CARS[type].geo.sporty ? [0xc4161c, 0xf2b705, 0x1b4fd1, 0x101214] : [0xe9e9e6, 0x15171a, 0x1c2f55, 0x7b1414];
    const color = cols[Math.floor(Math.random() * cols.length)];
    const reg = { type, color };
    CS.cars.push(reg);
    const rq = roadQuery(shop.x, shop.z, 20);
    const _lp = { x: 0, z: 0, dx: 0, dz: 0 };
    let x = shop.x - (shop.fx || 0) * 6, z = shop.z - (shop.fz || 0) * 6, yaw = 0;
    if (rq) { lanePoint(rq.a, rq.i, rq.s, 1, 0, _lp); x = _lp.x; z = _lp.z; yaw = Math.atan2(_lp.dx, _lp.dz); }
    const c = makeCar(type, color, x, z, yaw, 0);
    c.owned = true; c.reg = reg; traffic.adopt(c);
    ui.big('購入', `${CARS[type].name}　店の前の道に出しました`, 'ok', 3);
    save();
  };

  // 爆発
  function explodeCar(c, byPlayer) {
    if (c.bicycle) { // 自転車は燃えない: 吹き飛んで倒れるだけ
      c.burnT = 0; c.body.v.y += 5; if (c.body.sleeping) c.body.wake();
      if (c.occupied) c.crash(8); else c.fallT = 4;
      return;
    }
    c.exploded = true; c.health = 0; c.engineDead = true; c.lights = false;
    const p = c.body.pos.clone();
    effects.explode(p, c.body.v); audio.explosion(p);
    c.body.v.y += 5.5; c.body.w.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3);
    // 飛んでいる物が建物にぶつかった: 機体の大きさだけ壊れる
    if (c.boom && c.boomP && c.air) { const bp = c.boomP, dv = new V(bp.x - p.x, 0, bp.z - p.z).normalize(), by = c === P.car || byPlayer;
      const [R, L, pw] = c.type === 'liner' ? [15, 28, 1.6] : c.jet ? [9, 13, 1.3] : [7, 6, 1]; // 壊れる半径・めりこむ深さ・爆風
      if (wreck.raze(bp, R, { byPlayer: by, to: bp.clone().addScaledVector(dv, L), dmg: 1 })) {
        GM.boom(bp.clone(), clamp(R * 1.7, 12, 20), by, pw, { nobld: true }); // 建物の壁で大爆発
        for (let k = c.type === 'liner' ? 5 : 2; k > 0; k--) effects.explode(bp.clone().add(new V((Math.random() - 0.5) * R * 1.5, (Math.random() - 0.3) * R, (Math.random() - 0.5) * R * 1.5)), new V(-dv.x * 7, 3, -dv.z * 7));
      }
    } else if (c.air && !c.balloon) wreck.raze(p, c.type === 'liner' ? 9 : 5, { byPlayer, dmg: 1 }); // 建物のそばで爆発した
    if (!c.dented) c.dentBlast(p.clone().addScaledVector(c.body.ax[2], c.spec.geo.L), 1); // 自分から爆発: 前（エンジン）がへこむ
    const pm = c.model.paint; pm.color.setHex(0x1b1917); pm.roughness = 0.95; pm.metalness = 0.15; pm.clearcoat = 0; pm.emissiveIntensity = 0;
    for (const o of world.bodies) {
      if (o === c.body) continue;
      const d = o.pos.distanceTo(p);
      if (d > 13) continue;
      if (o.userData instanceof Vehicle) o.userData.dentBlast(p, (1 - d / 13) * 0.9);
      if (o.kinematic) continue;
      const f = 1 - d / 13;
      const dir = o.pos.clone().sub(p); dir.y = 0; dir.normalize(); dir.y = 0.6;
      o.v.addScaledVector(dir, f * 10 * Math.min(1, 1800 / o.mass));
      if (o.sleeping) o.wake();
      const ov = o.userData;
      if (ov instanceof Vehicle) { ov.health = Math.max(0, ov.health - f * 700 * (ov.spec.armor || 1)); if (ov.health <= 0) { ov.engineDead = true; ov.lastHitBy = byPlayer; } traffic.hit(ov, 12); }
    }
    chunks.queryStatics(p.x - 7, p.y - 3, p.z - 7, p.x + 7, p.y + 6, p.z + 7, (s) => {
      if (!s.breakable || s.dead) return;
      chunks.breakStatic(s);
      const dv = new V(s.c.x - p.x, 0, s.c.z - p.z).normalize().multiplyScalar(9);
      effects.spawnDebris(s, null, dv, s.c);
    });
    GM.blast(p, 12, byPlayer);
    if (net.on) net.sync.blastOut(p, 12, 'car');
    if (c === P.car) { exitCar(true); GM.damagePlayer(999); }
    camS.shake = Math.max(camS.shake, clamp(1.3 - p.distanceTo(camera.position) / 40, 0, 1.3));
    if (byPlayer) police.crime(c.cop ? 6 : 2.5, p, c.cop ? 'copcar' : 'boom');
  }
  GM.explodeCar = explodeCar;
  GM.blast = (p, r, byPlayer, pow = 1, pk = 1) => { // pk: 市民へのダメージの倍率
    peds.alarm(p, 70, 2);
    for (const pd of [...peds.list]) {
      const d = pd.pos.distanceTo(p); if (d > r) continue;
      const f = 1 - d / r, dir = new V(pd.pos.x - p.x, 0, pd.pos.z - p.z).normalize();
      peds.hurt(pd, f * 170 * pk, { byPlayer, dir, knock: 3 + f * 5 });
    }
    if (!P.car && !P.mech && !P.dead && P.inv <= 0) {
      const d = P.pos.distanceTo(p);
      // 倒れているところにまた爆発: もう一度ふっとばさず、ダメージも小さく（起きられないままハメられない）
      if (d < r) { const f = 1 - d / r; if (P.ragT > 0) GM.damagePlayer(f * 95 * 0.3 * pow); else { knockPlayer(new V(P.pos.x - p.x, 0, P.pos.z - p.z).normalize(), 3 + f * 6, 1.5 + f); GM.damagePlayer(f * 95 * pow); } }
    }
  };
  // 砲弾などの爆発（車は燃えない）。近くの車・人・壊れる物に効く
  const _zv = new V();
  // 点から機体の箱（胴体・翼）までの距離。飛行機は大きいので、中心からの距離では翼や機首に当たっても効かない
  GM.hullDist = (b, p) => {
    let best = Infinity;
    for (const s of b.shapes) {
      const x = p.x - s.wc.x, y = p.y - s.wc.y, z = p.z - s.wc.z; let q = 0;
      for (let k = 0; k < 3; k++) { const A = b.ax[k], e = Math.abs(x * A.x + y * A.y + z * A.z) - s.h[k]; if (e > 0) q += e * e; }
      if (q < best) best = q;
    }
    return Math.sqrt(best);
  };
  // 飛んでいる機体がモビルスーツ・ラフレシアの体にぶつかった（自分の画面の機体だけ。影は持ち主が決める）
  function craftVsMech(dt) {
    const L = net.on ? police.mechs.concat(net.sync.mechList()) : police.mechs;
    if (!L.length) return;
    for (const c of GM.allCars()) {
      if (!c.air || c.exploded || c.netProxy) continue;
      c.mechT = (c.mechT || 0) - dt; if (c.mechT > 0) continue;
      const b = c.body, pad = c.type === 'liner' ? 6 : c.jet ? 3 : 2;
      for (const m of L) {
        if (!m.ready || m.dead || m.gone) continue;
        const mv = m.vel || (m.netProxy && m.netProxy.vel) || _zv.set(0, 0, 0);
        const rx = b.v.x - mv.x, ry = b.v.y - mv.y, rz = b.v.z - mv.z, rel = Math.hypot(rx, ry, rz);
        if (rel < 6) continue;
        let hit = false;
        for (let k = 0; k < 3 && !hit; k++) hit = m.near(_hp.set(b.pos.x - rx * dt * k / 3, b.pos.y - ry * dt * k / 3, b.pos.z - rz * dt * k / 3), pad);
        if (!hit) continue;
        c.mechT = 0.3;
        if (rel > 16) { c.boomP = null; explodeCar(c, false); } // 建物にぶつかったときと同じ速さで爆発
        else {
          GM.hurtCar(c, (rel - 5) * 55, false); GM.thud(b.pos, rel);
          const x = b.pos.x - m.pos.x, z = b.pos.z - m.pos.z, l = Math.hypot(x, z) || 1; b.v.set(mv.x + x / l * 6, b.v.y, mv.z + z / l * 6);
        }
        break;
      }
    }
  }
  const _hp = new V();
  // pow: 威力の倍率（ドムのバズーカは 3）
  // opt: { shell, mech }（砲弾の爆発）・{ remote }（ほかの人の画面の爆発。効かせるのは自分のものだけ）・{ noFx }
  GM.boom = (p, r, byPlayer, pow = 1, opt = {}) => {
    if (net.on && !opt.remote) net.sync.boomOut(p, r, pow, opt); // オンライン: みんなの画面でも爆発する
    if (!opt.noFx) { effects.explode(p, _zv); audio.explosion(p); }
    if (!opt.remote && !opt.nobld) {
      const sh = opt.shell, k = r * pow;
      if (sh && sh.beam) wreck.pierce(p, sh.vel.clone().normalize(), sh.wide ? 6.5 : clamp(1.6 + k * 0.11, 2.2, 3.6), sh.wide ? 90 : 20 + k * 4.4, { byPlayer, dmg: (sh.dmg || 1300) / 1300 }); // ビームは風穴を開ける
      else wreck.raze(p, clamp(r * 0.5 * Math.sqrt(pow), 2.2, 7), { byPlayer, dmg: sh && sh.dmg ? sh.dmg / 1300 : undefined });
    } // 建物が壊れる（ほかの人の分は 'bw' で届く）
    const burn = opt.burn || (opt.shell && opt.shell.burn) || 0;
    for (const o of world.bodies) {
      let d = o.pos.distanceTo(p);
      if (o.userData && o.userData.air && d < r * 1.3 + 40) d = Math.min(d, GM.hullDist(o, p));
      if (opt.hitCar && o.userData === opt.hitCar) d = Math.min(d, opt.hd || 0); // ほかの人の画面で直撃した: 通信の遅れで離れていても効かせる
      if (o.userData instanceof Vehicle && !(opt.noFx && o.userData.exploded)) o.userData.dentBlast(p, burn && d < burn + 1.6 ? 1 : 1 - d / (r * 1.3)); // へこみは影の車にも
      if (o.kinematic) continue; // ほかの人の車（影）は持ち主の画面で動く
      if (burn && d < burn + 1.6 && o.userData instanceof Vehicle && !o.userData.exploded && !o.userData.boat) { explodeCar(o.userData, byPlayer); continue; } // ロケットの直撃
      if (d > r * 1.3) continue;
      const f = 1 - d / (r * 1.3);
      const dir = o.pos.clone().sub(p); dir.y = 0; dir.normalize(); dir.y = 0.7;
      o.v.addScaledVector(dir, f * 9 * Math.min(1, 1800 / o.mass));
      if (o.sleeping) o.wake();
      const ov = o.userData;
      if (ov instanceof Vehicle && !ov.exploded) { ov.health = Math.max(0, ov.health - f * 950 * pow * (ov.spec.blast || ov.spec.armor || 1)); if (ov.health <= 0) { ov.engineDead = true; if (byPlayer) ov.lastHitBy = true; } traffic.hit(ov, 12); }
    }
    const q = r * 0.6;
    chunks.queryStatics(p.x - q, p.y - 3, p.z - q, p.x + q, p.y + 5, p.z + q, (s) => {
      if (!s.breakable || s.dead) return;
      chunks.breakStatic(s);
      effects.spawnDebris(s, null, new V(s.c.x - p.x, 0, s.c.z - p.z).normalize().multiplyScalar(8), s.c);
    });
    GM.blast(p, r, byPlayer, pow, opt.pk ?? ((opt.shell && opt.shell.hand) || 1));
    camS.shake = Math.max(camS.shake, clamp(1.2 - p.distanceTo(camera.position) / 45, 0, 1.2));
  };
  // ---------------------------------------------------------------- チートコード（一時停止メニューから入力）
  GM.cheats = { god: false, ammo: false, jump: false, slow: false, feet: false, moon: false, nitro: 0, peace: false, fast: false, punch: false, rainbow: false, bakudan: false, boyon: false, fuwa: false, jet: false, teage: false, carjump: false, hml: false };
  // チートでしか出せないおもちゃ・乗り物（toys.js・funcars.js）
  const toys = GM.toys = new Toys(GM, {
    makeCar: (type, x, z, yaw) => { try { const c = makeCar(type, CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)], x, z, yaw, 0); traffic.adopt(c); return c; } catch { return null; } },
    key: (c) => !GM.paused && (keys.has(c) || pad.keys.has(c)),
    touch,
  });
  // チートで出す物: 向きはカメラの向き、位置はプレイヤーからカメラの向きへ d m
  const _vy = new V();
  GM.viewYaw = () => { if (frontView()) return camS.yaw; const d = camera.getWorldDirection(_vy); return Math.hypot(d.x, d.z) > 1e-4 ? Math.atan2(d.x, d.z) : camS.yaw; };
  const callMs = (k) => { // 1 機だけ: もう一度入れると、だれも乗っていないのを呼び直す
    if (P.car || P.mech || P.pass || P.dead) return '歩いているときに使う';
    for (const m of police.mechs) if (m.msk === k && !m.pilot) m.gone = true;
    const I = MS_INFO[k], s = beside(I.h > 30 ? I.h * 0.75 : 18), m = new Ms(GM, k, s.x, s.z); m.noSell = true; m.yaw = s.yaw + Math.PI;
    police.mechs.push(m); ui.big(I.name, msCredit(I, GM.cheats.hml), '', 3.5);
    return `${I.name} が降りてくる`;
  };
  const beside = (d) => {
    const yaw = GM.viewYaw(), fp = P.car ? P.car.body.pos : P.pos;
    return { x: fp.x + Math.sin(yaw) * d, z: fp.z + Math.cos(yaw) * d, yaw };
  };
  let repArm = 0; // RP(N)F だけ入れたとき: 次に入れるコードの回数
  const giveCar = (type, color) => {
    const s = beside(P.car ? 9 : 7);
    GM.seen(type);
    const c = makeCar(type, color, s.x, s.z, s.yaw, 0); c.owned = true; c.cheat = true; traffic.adopt(c); // cheat: オンラインでほかの人も乗れる
    return c;
  };
  // 島に隠してある物と NPC の飛行船（secrets.js）
  const secrets = GM.secrets = new Secrets(GM, {
    makeCar: (type, color, x, z, yaw) => { const c = makeCar(type, color, x, z, yaw, 0); c.cheat = true; traffic.adopt(c); return c; }, // cheat: オンラインでほかの人も乗れる
    onLauncher: (n) => { ui.big('ホーミングランチャー', `見つけた！　弾 +${n}${touch ? '' : '　8 キーで持ちかえ'}`, 'ok', 3.5); if (J.sfx.win) J.sfx.win(); save(); },
  });
  let quakeT = 0; // 地震の残り時間
  // ワールドリセット: 街の車・人・警察・壊れた物・置いた物・チートで出した車を片づける。ひとりは自由、オンラインはホストだけ
  const worldReset = () => {
    if (net.on && net.role !== 'host') return 'ワールドリセットはホストだけが使える';
    net.sync.worldReset();
    quakeT = 0;
    toys.cast('clear');
    if (net.on) net.out({ t: 'wr' }, true);
    return 'ワールドをリセットした';
  };
  const nitro = (K) => { const on = GM.cheats.nitro !== K; GM.cheats.nitro = on ? K : 0; return `乗り物の加速 ${K} 倍 ${on ? 'ON' : 'OFF'}`; }; // 別の倍率を入れると切りかわる
  let nitroCar = null;
  const toggle = (k, on, off) => { GM.cheats[k] = !GM.cheats[k]; return GM.cheats[k] ? on : off; };
  const CHEATS = {
    'GENKI': () => { P.hp = P.maxHp; P.armor = 100; if (P.car && !P.car.exploded) P.car.repair(); if (P.mech && !P.mech.dead) { P.mech.hp = P.mech.maxHp || 4200; return `体力と防弾ベストが満タン・${P.mech.name || 'ジム'}の耐久も満タン`; } return '体力と防弾ベストが満タン・車も修理'; },
    'MUTEKI': () => toggle('god', '無敵 ON', '無敵 OFF'),
    'FURIIKAMERA': () => {
      if (freeCam) { freeCam = null; return 'フリーカメラ OFF'; }
      const d = camera.getWorldDirection(new V());
      freeCam = { pos: camera.position.clone(), yaw: Math.atan2(d.x, d.z), pitch: clamp(-Math.asin(clamp(d.y, -1, 1)), -1.5, 1.5) };
      return touch ? 'フリーカメラ ON（スティックで移動・画面ドラッグで向き）' : 'フリーカメラ ON（WASD・マウスで向き・Space/E 上・Q 下・Shift 速く）';
    },
    'BUKIZENBU': () => {
      for (const w of WEAPON_ORDER) if (w !== 'fist') { CS.guns[w] = (CS.guns[w] || 0) + WEAPONS[w].mag * 10; P.clip[w] = WEAPONS[w].mag; }
      save(); return '銃ぜんぶ＋弾たっぷり';
    },
    'MUGENDAN': () => toggle('ammo', '弾が減らない ON', '弾が減らない OFF'),
    'RIRODONASHI': () => { const r = toggle('noreload', 'リロードなしで撃ち放題 ON', 'リロードなし OFF'); if (GM.cheats.noreload) P.reloadT = 0; return r; },
    'RENSHA': () => toggle('rapid', '連射（武器の待ち時間なし）ON', '連射 OFF'),
    'NIGEKIRI': () => { if (police.level === 0) return '手配されていない'; police.clear('手配が消えた'); return '手配を消した'; },
    'OIKAKETE': () => { police.setLevel(Math.min(5, police.level + 1)); return `手配 ★${police.level}`; },
    'SENSHA': () => {
      const c = giveCar('tank', 0x4d5636);
      c.tank = { fireT: 0, seeT: 0, sees: false, path: null, pathT: 0, recoil: 0, deadT: 0, paid: false };
      return '戦車が出てきた（F で乗る）';
    },
    'JIMUKITA': () => { if (police.zeon) return 'ドムが来ている間はジムは来ない'; if (police.mechMode) { police.spawnMech(); return 'ジムをもう 1 機呼んだ'; } police.startMechs(); return 'ジムを呼んだ（死ぬか捕まるまで★5）'; },
    'JETSTREAM': () => (police.zeon ? 'もう来ている' : police.callZeon() ? '黒い三連星を呼んだ（★5）' : '今は呼べない'),
    'HERI': () => { const s = beside(P.car ? 12 : 10); rides.add('heli', s.x, s.z, s.yaw); return 'ヘリが出てきた'; },
    'BAIKU': () => { const s = beside(P.car ? 6 : 3); rides.add('moto', s.x, s.z, s.yaw); return 'バイクが出てきた'; },
    'JITENSHA': () => { const s = beside(P.car ? 6 : 3); rides.add('bicycle', s.x, s.z, s.yaw); return '自転車が出てきた'; },
    'SUPERCAR': () => { giveCar('coupe', SPORT_COLORS[Math.floor(Math.random() * SPORT_COLORS.length)]); return 'スポーツカーが出てきた'; },
    'YORU': () => { GM.hour = 22; envTimer = 0; return '夜になった'; },
    'HIRU': () => { GM.hour = 12; envTimer = 0; return '昼になった'; },
    'AME': () => { setWeather('storm'); return '嵐になった'; },
    'HARE': () => { setWeather('clear'); return '晴れた'; },
    'OOJUMP': () => toggle('jump', '大ジャンプ ON', '大ジャンプ OFF'),
    'SLOWMO': () => toggle('slow', 'スローモーション ON', 'スローモーション OFF'),
    'HAYAASHI': () => toggle('feet', '足が速くなった ON', '足が速くなった OFF'),
    'TSUKI': () => toggle('moon', '月の重力 ON', '月の重力 OFF'),
    'SENTOUKI': () => { const s = beside(P.car ? 18 : 14); rides.add('jet', s.x, s.z, s.yaw, { color: [0x6f7a86, 0x3d4a3a, 0x2a3440, 0xd8dade][Math.floor(Math.random() * 4)] }); return '戦闘機が出てきた（F で乗る。道を走って離陸）'; },
    'SORAKARA': () => { // 空の上で、飛んでいる戦闘機に乗った状態から
      if (P.car || P.mech || P.pass || P.dead) return '歩いているときに使う';
      const yaw = GM.viewYaw(), x = P.pos.x + Math.sin(yaw) * 40, z = P.pos.z + Math.cos(yaw) * 40;
      const c = rides.add('jet', x, z, yaw, { y: heightAt(x, z) + 420, speed: 120, color: 0x6f7a86 }); c.thr = 0.75;
      enterCar(c); return '空から戦闘機スタート！';
    },
    'HIKOUSEN': () => { const s = beside(P.car ? 26 : 22); rides.add('blimp', s.x, s.z, s.yaw, { color: [0xc81e1e, 0x1f5fd0, 0xf0b400][Math.floor(Math.random() * 3)] }); return '飛行船が出てきた（F で乗る）'; },
    'KUUBAKU': () => { toys.cast('kuubaku', 130); return '空爆を呼んだ（カメラの向きの先へ）'; },
    'PENKI': () => {
      const c = P.car || nearestCar(); if (!c || c.netProxy || !c.model || !c.model.paint) return '近くに車がない';
      const col = new THREE.Color().setHSL(Math.random(), 0.75, 0.48).getHex();
      c.color = col; c.model.paint.color.setHex(col); syncGlow(c); return 'ペンキで塗り替えた';
    },
    'BATANKYU': () => { if (P.dead) return 'もうたおれている'; wasted({}); return 'ばたんきゅー'; }, // 自分をたおす
    'NITRO': () => nitro(3), 'NITRO6': () => nitro(6), 'NITRO10': () => nitro(10), 'NITRO100': () => nitro(100), 'NITRO1000': () => nitro(1000),
    'HEIWA': () => { const r = toggle('peace', '警察が来ない ON', '警察が来ない OFF'); if (GM.cheats.peace && police.level > 0) police.clear(null); return r; },
    'HAYAOKURI': () => toggle('fast', '時間が 10 倍で進む ON', '時間が 10 倍で進む OFF'),
    'IPPATSU': () => toggle('punch', 'パンチ一撃 ON', 'パンチ一撃 OFF'),
    'NIJIIRO': () => { const r = toggle('rainbow', '車が虹色 ON', '車が虹色 OFF'); if (!GM.cheats.rainbow && P.car && !P.car.exploded) { P.car.model.paint.color.setHex(P.car.color); syncGlow(P.car); } return r; },
    'DOKAN': () => {
      let n = 0;
      for (const c of GM.allCars()) {
        if (c === P.car || c.exploded || c.boat) continue;
        if (Math.hypot(c.body.pos.x - P.pos.x, c.body.pos.z - P.pos.z) < 70) { explodeCar(c, true); n++; }
      }
      // オンライン: ほかの人の車（自分の画面では影）は持ち主の画面で爆発させる（持ち主から爆発した印が返ってきて影も燃える）。
      // ほかの人が乗っている車は影ではないので巻きこまない
      if (net.on) for (const x of net.world.pc.values()) {
        const c = x.car; if (!c || c.exploded || (x.f & 16) || c.boat) continue;
        if (Math.hypot(c.body.pos.x - P.pos.x, c.body.pos.z - P.pos.z) < 70) { net.out({ t: 'ch', to: x.owner, from: net.id, n: x.n, dmg: 0, ex: 1 }, true); n++; }
      }
      return n ? `まわりの車 ${n} 台が爆発した` : '近くに車がない';
    },
    'WAAPU': () => {
      const w = places.waypoint;
      if (!w) return '先に地図（スマホ）で目印をつけて';
      if (P.car) exitCar(false);
      placePlayer(w.x, w.z);
      return '目印へワープした';
    },
    'KIRI': () => { setWeather('fog'); return '霧が出た'; },
    // ---- チートでしか出せない乗り物（funcars.js・aircraft.js の UFO）
    'EFUWAN': () => { giveCar('efuwan', [0xd0141e, 0x1f4fd0, 0xf0f0f0, 0x101418, 0x13a07a][Math.floor(Math.random() * 5)]); return 'フォーミュラカーが出てきた'; },
    'KOTATSU': () => { giveCar('kotatsu', [0xb0302a, 0x2f4a8b, 0x6a8a3a][Math.floor(Math.random() * 3)]); return 'こたつカーが出てきた'; },
    'YATAI': () => { giveCar('yatai', 0x1c2c5a); return '屋台カーが出てきた'; },
    'SHIBAKARI': () => { giveCar('shibakari', [0x2f8a2a, 0xe8c21a, 0xd04a1a][Math.floor(Math.random() * 3)]); return '乗用芝刈り機が出てきた'; },
    'KEITORA': () => { giveCar('keitora', [0xf2f2ee, 0xd8dade, 0x2f5a9a][Math.floor(Math.random() * 3)]); return '軽トラが出てきた'; },
    'BAGII': () => { giveCar('bagii', [0xff7a10, 0xe8d21a, 0x2fb0d0, 0xd0141e][Math.floor(Math.random() * 4)]); return 'バギーが出てきた'; },
    'PUROPERAKI': () => { const s = beside(P.car ? 14 : 11); rides.add('prop', s.x, s.z, s.yaw, { color: [0xd0141e, 0x1f5fd0, 0xf0b400, 0x2f8a4a][Math.floor(Math.random() * 4)] }); return 'プロペラ機が出てきた（F で乗る。道を走って離陸）'; },
    'RYOKAKUKI': () => { const s = beside(P.car ? 34 : 30); rides.add('liner', s.x, s.z, s.yaw, { color: [0x1f6fd0, 0xd0342c, 0x18a058, 0xf0a020][Math.floor(Math.random() * 4)] }); return '旅客機が出てきた（F で乗る。長い道か空港の滑走路で離陸）'; },
    'KIKYUU': () => { const s = beside(P.car ? 14 : 11); rides.add('balloon', s.x, s.z, s.yaw, { color: [0xd0141e, 0x1f5fd0, 0xf0b400, 0x8a2fd0][Math.floor(Math.random() * 4)] }); return '熱気球が出てきた（F で乗る）'; },
    'HOBAA': () => { const s = beside(P.car ? 10 : 8); rides.add('hover', s.x, s.z, s.yaw, { color: [0xe8c21a, 0xd04a1a, 0x1f5fd0][Math.floor(Math.random() * 3)] }); return 'ホバークラフトが出てきた（F で乗る。陸も海も走れる）'; },
    'KAATO': () => { giveCar('kart', SPORT_COLORS[Math.floor(Math.random() * SPORT_COLORS.length)]); return 'ゴーカートが出てきた'; },
    'OFURO': () => { giveCar('furo', 0xffffff); return 'お風呂カーが出てきた'; },
    'SOFA': () => { giveCar('sofa', [0x8a3b2a, 0x2f4a6b, 0x5a6b3a, 0xc9a26a][Math.floor(Math.random() * 4)]); return 'ソファカーが出てきた'; },
    'BASU': () => { giveCar('bus', [0x2f8f4e, 0x2a62c4, 0xe2a21a][Math.floor(Math.random() * 3)]); return 'バスが出てきた'; },
    'BURUDOOZAA': () => { giveCar('dozer', 0xf2b400); return 'ブルドーザーが出てきた（ブレードで押せる）'; },
    'SHOUBOUSHA': () => { giveCar('shoubou', 0xc81818); return touch ? '消防車が出てきた（砲撃ボタンで放水）' : '消防車が出てきた（左クリックで放水）'; },
    'RIMUJIN': () => { giveCar('limo', 0x0b0c0e); return 'リムジンが出てきた'; },
    'MONSUTAA': () => { giveCar('monster', SPORT_COLORS[Math.floor(Math.random() * SPORT_COLORS.length)]); return 'モンスタートラックが出てきた'; },
    'ROKETTO': () => { giveCar('rocket', 0xe0560f); return 'ロケットカーが出てきた（アクセルで噴射）'; },
    'TSUINROKETTO': () => { giveCar('rocket2', 0x14204a); return 'ツインロケットカーが出てきた（アクセルで噴射・空中でハンドル）'; },
    'OMEGANOVA': () => { giveCar('rocket5', 0x15151b); return touch ? 'オメガ・ノヴァが出てきた（ノヴァの 8 倍。「サイド」で浮く・「砲撃」でミサイル 4 発ずつ）' : 'オメガ・ノヴァが出てきた（ノヴァの 8 倍。Space で浮く・左クリックでミサイル 4 発ずつ）'; },
    'KYUUKYOKU': () => { giveCar('rocket4', 0xf4f1ea); return touch ? 'ノヴァ・インフィニティが出てきた（「サイド」で真上に浮く・「砲撃」で追いかけるミサイル）' : 'ノヴァ・インフィニティが出てきた（Space で真上に浮く・左クリックで追いかけるミサイル）'; },
    'GYARAKUSHII': () => { giveCar('rocket3', 0x1a0b2e); return touch ? 'ギャラクシーロケットが出てきた（速いときに「サイド」で飛ぶ・「砲撃」でミサイル）' : 'ギャラクシーロケットが出てきた（速いときに Space で飛ぶ・左クリックでミサイル）'; },
    'HAIPAA': () => { giveCar('hyper', SPORT_COLORS[Math.floor(Math.random() * SPORT_COLORS.length)]); return 'ハイパーカーが出てきた'; },
    'RAFURESHIA': () => { // ラフレシア（raf.js）。1 機だけ: もう一度入れると、だれも乗っていないのをここへ呼び直す
      if (P.car || P.mech || P.pass || P.dead) return '歩いているときに使う';
      for (const m of police.mechs) if (m.isRaf && !m.pilot) m.gone = true;
      const s = beside(26), m = new Raf(GM, s.x, s.z); m.noSell = true; m.yaw = s.yaw + Math.PI;
      police.mechs.push(m); ui.big('ラフレシア', '尾の先の下へ行って乗りこめ', '', 3.5);
      return 'ラフレシアが現れた';
    },
    'FORMULA91': () => { // F91（f91.js）。1 機だけ: もう一度入れると、だれも乗っていないのを呼び直す
      if (P.car || P.mech || P.pass || P.dead) return '歩いているときに使う';
      for (const m of police.mechs) if (m.isF91 && !m.pilot) m.gone = true;
      const s = beside(16), m = new F91(GM, s.x, s.z); m.noSell = true; m.yaw = s.yaw + Math.PI;
      police.mechs.push(m); ui.big('F91', '3D モデル: JUSTGAME（CC BY 4.0・改変）', '', 3.5);
      return 'F91 が降りてくる';
    },
    // 追加の 7 機（ms7.js）
    'RX93NU': () => callMs('nu'), 'MSN06S': () => callMs('sinanju'), 'RX105XI': () => callMs('xi'), 'GF13017NJ2': () => callMs('god'), 'MS07B3': () => callMs('gouf'), 'RX0FULLARMOR': () => callMs('fau'), 'MSM04': () => callMs('acguy'), 'MSZ006': () => callMs('zeta'), 'MA08': () => callMs('bigzam'), 'MRX009': () => callMs('psycho'),
    'HAIPAAMEGA': () => { const r = toggle('hml', `Ζガンダムにハイパー・メガ・ランチャーを装備 ON（${touch ? '構えて攻撃' : '右クリックで構えて左クリック'}）`, 'ハイパー・メガ・ランチャーを外した OFF'); if (GM.cheats.hml) ui.big('ハイパー・メガ・ランチャー', `3D モデル: ${MS_INFO.zeta.wp.by}（CC BY 4.0・改変）`, '', 3.5); return r; },
    'UFO': () => { const s = beside(P.car ? 14 : 12); rides.add('ufo', s.x, s.z, s.yaw); return touch ? 'UFO が出てきた（砲撃ボタンで牽引ビーム）' : 'UFO が出てきた（左クリックで牽引ビーム）'; },
    // ---- 置く物（目の前に。オンラインならみんなの画面にも）
    'JANPUDAI': () => { toys.cast('ramp', P.car ? 14 : 6); return 'ジャンプ台を置いた'; },
    'MEGAJANPU': () => { toys.cast('mega', P.car ? 18 : 8); return 'メガジャンプ台を置いた'; },
    'TORANPORIN': () => { toys.cast('tramp', 6); return 'トランポリンを置いた'; },
    'KASOKU': () => { toys.cast('boost', P.car ? 16 : 7); return '加速板を置いた（上を走ると一気に加速）'; },
    'TAIHOU': () => { toys.cast('cannon', 6); return '人間大砲を置いた（入ると飛んでいく。車も）'; },
    'SAIKORO': () => { toys.cast('dice', 8); return '巨大サイコロを置いた'; },
    'BOURINGU': () => { toys.cast('pins', 30); return 'ボウリングのピンを並べた（車でたおそう）'; },
    'DOMINO': () => { toys.cast('domino', 6); return 'ドミノを並べた（最初の 1 枚を押そう）'; },
    'TSUMIKI': () => { toys.cast('tower', 10); return '積み木を積んだ'; },
    'OMOCHAKESU': () => { toys.cast('clear'); return '置いた物と出来事を片づけた'; },
    // ---- 出来事
    'HANABI': () => { toys.cast('hanabi', 60); return GM.night > 0.45 ? '花火が上がった' : '花火が上がった（夜がきれい）'; },
    'INSEKI': () => { toys.cast('meteor'); return '隕石が降ってくる！'; },
    'TATSUMAKI': () => { toys.cast('tornado', 60); return '竜巻が来た！'; },
    'BURAKKUHOORU': () => { toys.cast('hole', 45); return 'ブラックホールが開いた！'; },
    'KURUMAAME': () => { toys.cast('carrain'); return '車が降ってくる！'; },
    'OKANEAME': () => { toys.cast('money'); return 'お金が降ってきた'; },
    // ---- モード
    'BAKUDAN': () => toggle('bakudan', '当たると爆発する弾 ON', '当たると爆発する弾 OFF'),
    'BOYON': () => toggle('boyon', 'はずむ車 ON', 'はずむ車 OFF'),
    'FUWAFUWA': () => toggle('fuwa', '車と物がふわふわ（重力 1/6）ON', '車と物のふわふわ OFF'),
    'JETTOPAKKU': () => toggle('jet', touch ? 'ジェットパック ON（ジャンプを押し続けると上がる）' : 'ジェットパック ON（Space を押し続けると上がる）', 'ジェットパック OFF'),
    'TEAGERO': () => toggle('teage', 'みんな手を上げた ON', '手を上げろ OFF'),
    'KURUMAJANPU': () => toggle('carjump', '車ジャンプ ON（運転中に J）', '車ジャンプ OFF'),
    'KUMORI': () => { setWeather('cloudy'); return 'くもった'; },
    // ---- 2026-12-18 追加
    'RISETTO': () => worldReset(),
    'WAARUDORISETTO': () => worldReset(),
    'KOSAME': () => { setWeather('rain'); return '雨が降ってきた'; },
    'ASA': () => { GM.hour = 6; envTimer = 0; return '朝になった'; },
    'YUUGATA': () => { GM.hour = 18; envTimer = 0; return '夕方になった'; },
    'TOKEITOMERU': () => toggle('clock', '時間が止まった ON', '時間が動きだした'),
    'HOSHIGO': () => { police.setLevel(5); return '手配 ★5'; },
    'JUUTAI': () => { const r = toggle('juutai', '車がいっぱい ON', '車がいっぱい OFF'); if (GM.cheats.juutai) GM.cheats.garagara = false; traffic.densK = GM.cheats.juutai ? 2.5 : 1; return r; },
    'GARAGARA': () => {
      const r = toggle('garagara', '道がガラガラ ON', '道がガラガラ OFF');
      if (GM.cheats.garagara) { GM.cheats.juutai = false; for (const c of [...traffic.cars]) if (c !== P.car && !c.owned && !c.keep && c.ai && (c.ai.state === 'drive' || c.ai.state === 'parked')) traffic.remove(c); }
      traffic.densK = GM.cheats.garagara ? 0 : 1;
      return r;
    },
    'HITOGOMI': () => { const r = toggle('hitogomi', '人がいっぱい ON', '人がいっぱい OFF'); if (GM.cheats.hitogomi) GM.cheats.mujin = false; peds.civK = GM.cheats.hitogomi ? 2.5 : 1; return r; },
    'MUJIN': () => {
      const r = toggle('mujin', '人がいない ON', '人がいない OFF');
      if (GM.cheats.mujin) { GM.cheats.hitogomi = false; for (const p of [...peds.list]) if (p.role === 'civ' && !p.tag) peds.remove(p); }
      peds.civK = GM.cheats.mujin ? 0 : 1;
      return r;
    },
    'SUKAIDAIBU': () => {
      if (P.car || P.mech) return '降りてから使って';
      P.pos.y = Math.max(P.pos.y, heightAt(P.pos.x, P.pos.z)) + 600; P.vel.set(0, 0, 0); P.onGround = false;
      return touch ? '上空 600m！ 「ジャンプ」でパラシュート' : '上空 600m！ Space でパラシュート';
    },
    'JISHIN': () => { quakeT = 12; return '地震だ！'; },
    'PATOKAA': () => { const c = giveCar('sedan', 0xf2f2f2); try { police.livery(c); } catch { /* 形が違う */ } return 'パトカーが出てきた'; },
    'TAKUSHII': () => { giveCar('taxi', 0xf2c21a); return 'タクシーが出てきた'; },
    'TORAKKU': () => { giveCar('truck', [0xd8d8d8, 0x2a62c4, 0xc84a2a][Math.floor(Math.random() * 3)]); return 'トラックが出てきた'; },
    'MASURU': () => { giveCar('muscle', SPORT_COLORS[Math.floor(Math.random() * SPORT_COLORS.length)]); return 'マッスルカーが出てきた'; },
    'PIKKUAPPU': () => { giveCar('pickup', [0x8a2a1e, 0x2f4a3b, 0x1d1f24][Math.floor(Math.random() * 3)]); return 'ピックアップが出てきた'; },
    'WAGON': () => { giveCar('van', 0xe8e8e8); return 'バンが出てきた'; },
    'YONKU': () => { giveCar('suv', [0x1d1f24, 0x6b6f75, 0x2f4a6b][Math.floor(Math.random() * 3)]); return 'SUV が出てきた'; },
  };
  const ONCE = new Set(['RX93NU', 'MSN06S', 'RX105XI', 'GF13017NJ2', 'MS07B3', 'RX0FULLARMOR', 'MSM04', 'MSZ006', 'MA08', 'MRX009', 'RISETTO', 'WAARUDORISETTO', 'RAFURESHIA', 'FORMULA91', 'OMOCHAKESU']); // 1 機だけのものと片づけ: 何回入れても 1 回と同じなので 1 回で済ませる
  GM.cheat = (raw) => {
    let code = String(raw || '').normalize('NFKC').toUpperCase().replace(/[\s　_-]/g, ''), n = 1;
    // RP(N)F: 続けて入れたコードを N 回入力したことにする。RP(N)F だけなら、次に入れるコードに効く
    const q = /^RP(\d+)F(.*)$/.exec(code);
    if (q) {
      n = Number(q[1]); code = q[2];
      if (n < 1 || n > 1000) return '回数は 1〜1,000 回まで';
      if (!code) { repArm = n; return `次に入れるコードを ${n.toLocaleString()} 回分入力する`; }
    } else if (repArm) n = repArm;
    const f = CHEATS[code];
    if (!f) return null;
    repArm = 0;
    if (net.on && net.role === 'guest' && !net.cfg.cheats) return 'この部屋ではチートコードを使えない（ホストの設定）';
    if (n === 1 || ONCE.has(code)) return f();
    // N 回分を、待たずにその場で全部実行する（回数が多いと画面が止まることがある）
    let r = null; for (let i = 0; i < n; i++) r = f();
    return r && `${r}（×${n.toLocaleString()}）`;
  };
  GM.camShake = (s) => { camS.shake = Math.max(camS.shake, s); };
  GM.segHit = (ax, ay, az, bx, by, bz) => chunks.segmentHit(ax, ay, az, bx, by, bz);
  GM.hurtCar = (c, dmg, byPlayer) => {
    if (c.exploded) return;
    dmg *= c.spec.armor || 1;
    c.health = Math.max(0, c.health - dmg);
    if (byPlayer) c.lastHitBy = true;
    if (c.health <= 0) c.engineDead = true;
    if (c.ai && c.ai.state === 'drive' && byPlayer) {
      traffic.hit(c, 4);
      if (Math.random() < 0.35 && c.speed < 6) driverFlees(c);
    }
  };
  function driverFlees(c) {
    const b = c.body, g = c.spec.geo;
    const x = b.pos.x + b.ax[0].x * (g.W / 2 + 0.7), z = b.pos.z + b.ax[0].z * (g.W / 2 + 0.7);
    const p = peds.add({ x, z });
    peds.scare(p, P.pos, 9); p.state = 'flee';
    c.ai.state = 'parked'; c.input.hand = 1;
  }

  // ---------------------------------------------------------------- 乗る・降りる
  // 操作の説明（乗っている間、画面の上に出したままにする）。ふつうの車は出さない
  function rideHelp() {
    const touch = tch(), m = P.mech, c = P.car;
    if (m) return m.isRaf ? (touch ? 'スティックで移動、なぞって向き。触手＝ぶつける、ビーム＝触手の先から撃つ、上昇・下降' : 'WASD 移動・マウスで向き・Space 上昇・Shift 下降・左クリック 触手をぶつける・右クリック 触手からビーム・V 視点・F 降りる')
      : m.isMs ? (touch ? MS[m.msk].sp : MS[m.msk].pc)
      : m.isF91 ? (touch ? 'スティックで移動（倒しきるとブースト）・上昇・下降・攻撃 ライフル・構えて攻撃 ヴェスバー・サーベル・最大稼働・バルカン' : 'WASD 移動・Shift ブースト・Space 上昇・Q 下降・左クリック ライフル・右クリックで構えて左クリック ヴェスバー・E サーベル（連打か長押しで 3 連撃）・R 最大稼働・Z 頭部バルカン・V 視点・F 降りる')
      : m.isDomP ? (touch ? 'スティックで移動（倒しきると加速。水の上も走れる）・上昇・攻撃でバズーカ・サーベル・目くらまし' : 'WASD 滑って移動（水の上も走れる）・Shift 加速・Space 上昇・左クリック バズーカ・E ヒート・サーベル（連打か長押しで 3 連撃）・R 拡散ビーム砲（目くらまし）・V 視点・F 降りる')
      : (touch ? 'スティックで移動（倒しきるとブースト）・上昇・攻撃でビームライフル・サーベル' : 'WASD 移動・Shift ブースト・Space 上昇・左クリック ビームライフル・右クリック 構える・E サーベル（連打か長押しで 3 連撃）・V 視点・F 降りる');
    if (!c || c.exploded) return '';
    if (c.boat) return `${c.spec.name}: ${touch ? 'ペダル' : 'W/S'} で進む・バック、${touch ? 'ハンドル' : 'A/D'} で曲がる`;
    if (c.spec.tank) return touch ? '戦車: アクセル/ブレーキで前後・◀▶ で向き・なぞって砲塔・「砲撃」で撃つ' : '戦車: W/S 前後・A/D 向き・マウスで砲塔・左クリック 砲撃';
    if (!c.special) return '';
    if (c.glider && pad.on) return 'ハンググライダー: スティック左右で曲がる・前に倒すと機首を下げて速く・後ろに倒すと機首を上げて遅く（高さをかせぐ）。斜面の上や上昇気流に入ると昇る。着地の前に後ろへ・F 空中で手を放す（Space でパラシュート）';
    if (c.glider) return touch ? 'ハンググライダー: ◀▶ で曲がる・アクセルで機首を下げて速く・ブレーキで機首を上げて遅く（高さをかせぐ）。斜面の上や上昇気流に入ると昇る。着地の前にブレーキ' : 'ハンググライダー: A/D 曲がる・W 機首を下げて速く・S 機首を上げて遅く（高さをかせぐ）。斜面の上や上昇気流に入ると昇る。着地の前に S・F 空中で手を放す（Space でパラシュート）';
    if (c.snowy) return `${c.spec.name}: ` + (touch ? '下り坂で自然に加速・アクセル 姿勢を低くして速く（平らな所では進む）・ブレーキ・◀▶ 曲がる（空中では回る）・「跳ぶ」を押して離すと跳ぶ・空中で「回す」宙返り・「つかむ」' : '下り坂で自然に加速・W 姿勢を低くして速く（平らな所では進む）・S ブレーキ・A/D 曲がる（空中では回る）・Space をためて離すと跳ぶ・空中で左クリック 宙返り（S と一緒で前宙）・右クリック つかむ');
    if (c.kick) return touch ? '電動キックボード: アクセル・ブレーキ・◀▶ ハンドル' : '電動キックボード: W アクセル・S ブレーキ・A/D ハンドル・Shift 少し速く';
    if (c.board) return touch ? 'スケボー: アクセルでこぐ・◀▶ 曲がる（空中では回る）・「跳ぶ」を押して離すと跳ぶ・空中で「回す」「つかむ」・柵やベンチのふちに跳び乗ると滑る' : 'スケボー: W こぐ・A/D 曲がる（空中では回る）・Space をためて離すと跳ぶ・空中で左クリック 板を回す（A/D/S と一緒で別の技）・右クリック つかむ（地上では前輪を上げる）・柵やベンチのふちに跳び乗ると滑る・F 降りる';
    const tip = c.hover ? (touch ? 'ホバークラフト: アクセル/ブレーキで前後・◀▶ で向き。陸の上も水の上も走れる' : 'ホバークラフト: W/S 前後・A/D 向き。陸の上も水の上も走れる（すべるので早めに曲がる）')
        : c.balloon ? (touch ? '熱気球: 上昇ボタンでバーナー・下降ボタンで降りる。前後と向きは少しだけ（ほぼ風まかせ）' : '熱気球: Space バーナー（上がる）・Shift 降りる・W/S・A/D は少しだけ（ほぼ風まかせ）')
        : c.jet && c.type !== 'jet' ? (touch ? `${c.spec.name}: アクセル/ブレーキでスロットル（離すとそのまま）・上昇/下降で機首・◀▶ で傾けて曲がる。道を走って ${Math.round(c.jp.liftV * 0.82)}m/s をこえたら上昇で離陸` : `${c.spec.name}: W/S スロットル（離すとそのまま）・Space/Shift 機首の上げ下げ・A/D 傾けて曲がる。道を走って ${Math.round(c.jp.liftV * 0.82)}m/s をこえたら Space で離陸`)
        : c.jet ? (touch ? '戦闘機: アクセル/ブレーキでスロットル（離すとそのまま）・上昇/下降で機首・◀▶ で傾けて曲がる・砲撃でミサイル。道を走って 55m/s をこえたら上昇で離陸'
        : '戦闘機: W/S スロットル（離すとそのまま・いちばん上で W 長押しはアフターバーナー）・Space/Shift 機首の上げ下げ・A/D 傾けて曲がる・左クリック ミサイル。道を走って 55m/s をこえたら Space で離陸')
        : c.blimp ? (touch ? '飛行船: 上昇/下降ボタン・アクセル/ブレーキで前後・◀▶ で向き（ゆっくり）' : '飛行船: Space 上昇・Shift 下降・W/S 前後・A/D 向き（ゆっくり。エンジンがかかると浮く）')
        : c.heli ? (touch ? `${c.ufo ? c.spec.name : 'ヘリ'}: 上昇/下降ボタン・アクセル/ブレーキで前後・◀▶ で向き（${c.ufo ? 'エンジン' : 'ローター'}が回りきると浮く）` : `${c.ufo ? c.spec.name : 'ヘリ'}: Space 上昇・Shift 下降・W/S 前後・A/D 向き（${c.ufo ? 'エンジン' : 'ローター'}が回りきると浮く）`)
        : c.bicycle ? (touch ? '自転車: アクセルでこぐ・ブレーキ・◀▶ ハンドル' : '自転車: W こぐ・S ブレーキ・A/D ハンドル・Shift 立ちこぎ')
        : (touch ? 'バイク: アクセル・ブレーキ・◀▶ ハンドル。ぶつかると投げ出される' : 'バイク: W アクセル・S ブレーキ・A/D ハンドル・Shift ウィリー。ぶつかると投げ出される');
    return (c.jet && pad.on ? tip.replace('Space/Shift 機首の上げ下げ・A/D 傾けて曲がる', 'スティック前 機首下げ・後ろ 機首上げ・左右 傾けて曲がる').replace('Space で離陸', 'スティックを後ろに倒して離陸') : tip) + (c.air ? (touch ? '。空中で「降りる」を長押しすると飛び降りる' : '。空中で F を押すと飛び降りる（Space でパラシュート）') : '');
  }
  function nearestCar() {
    let best = null, bd = 1e9;
    for (const c of GM.allCars()) {
      if (c.rival || c.exploded) continue;
      const b = c.body, dx = b.pos.x - P.pos.x, dz = b.pos.z - P.pos.z;
      // 車の箱からの距離
      const lx = Math.abs(dx * b.ax[0].x + dz * b.ax[0].z) - c.spec.geo.W / 2, lz = Math.abs(dx * b.ax[2].x + dz * b.ax[2].z) - c.spec.geo.L / 2;
      const d = Math.hypot(Math.max(0, lx), Math.max(0, lz));
      if (d < 2.2 && d < bd && Math.abs(b.pos.y - P.pos.y) < (c.air ? 4.5 : 2.5)) { bd = d; best = c; } // 飛行機は機体の中心が高い（旅客機は地面から 3m）
    }
    // オンライン: ほかの人の画面の車（乗るときは引き渡してもらう）
    if (net.on) { const nb = net.world.nearestProxyCar(P.pos); if (nb && nb.d < bd) best = nb.car; }
    return best;
  }
  // スケボー: 動作のホイールから出して、その場で乗る（降りると手に持つ＝消える）
  GM.skate = new Skate(GM, box); const ach = GM.ach = new Achieve(GM);
  function boardOut(kind = 'board') {
    const nm = kind === 'snow' ? 'スノーボード' : kind === 'ski' ? 'スキー' : 'スケボー';
    if (P.swim || !P.onGround || P.ragT > 0 || P.climb || interiors.cur || rail.ride || rail.under || airways.ride) { ui.toast(`ここでは${nm}に乗れない`, 1.8); return; }
    if (kind !== 'board' && !onSnow()) { ui.toast(`${nm}は雪の上で`, 1.8); return; }
    for (const c of [...rides.list]) if (c.board && c.mineB && c !== P.car) rides.remove(c);
    const c = rides.add(kind, P.pos.x, P.pos.z, P.yaw, { y: P.pos.y + 0.02, color: kind === 'board' ? CS.deck || DECKS[0].c : SNOW_COLORS[Math.floor(Math.random() * SNOW_COLORS.length)], speed: Math.min(6, Math.hypot(P.vel.x, P.vel.z)) });
    c.mineB = true; P.crouch = false; enterCar(c);
  }
  // 雪の上にいるか（地面に立っているときだけ）
  const onSnow = () => P.onGround && P.pos.y > 30 && P.pos.y - heightAt(P.pos.x, P.pos.z) < 0.6 && snowHere(P.pos.x, P.pos.z) > 0.3;
  // ホイールに出す道具。雪山ではスケボーの代わりにスキーとスノーボード
  const gearList = () => [...(onSnow() ? [{ id: 'snow', name: 'スノーボード', tip: '離して乗る' }, { id: 'ski', name: 'スキー', tip: '離して乗る' }] : [{ id: 'board', name: 'スケボー', tip: '離して乗る' }]), { id: 'glider', name: 'グライダー', tip: '離して飛ぶ' }, { id: 'photo', name: '記念写真', tip: '離して撮る' }];
  // ハンググライダー: 前が空いている高い所（屋上のふち・山の斜面）か、落ちている途中から
  function gliderOut() {
    if (P.swim || P.ragT > 0 || P.climb || interiors.cur || rail.ride || rail.under || airways.ride || P.chute) { ui.toast('ここでは飛べない', 1.8); return; }
    const yaw = P.onGround ? P.yaw : Math.atan2(P.vel.x, P.vel.z) || P.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), y = P.pos.y;
    let ok = false;
    if (P.onGround) {
      for (const [D, dr] of [[11, 1.9], [20, 2.8], [34, 4.4]]) { const x = P.pos.x + fx * D, z = P.pos.z + fz * D; ok = ok || chunks.segmentHit(P.pos.x, y + 1.9, P.pos.z, x, y + 1.3, z) >= 0.999 && heightAt(x, z) < y - dr && chunks.segmentHit(x, y + 1.3, z, x, y - dr, z) >= 0.999; }
      for (let i = 1; i < 5 && ok; i++) if (heightAt(P.pos.x + fx * i * 2, P.pos.z + fz * i * 2) > y + 0.6) ok = false;
    } else ok = y - GM.mechFloor(P.pos.x, P.pos.z) > 9;
    if (!ok) { ui.toast(P.onGround ? '山の斜面や屋上のふちで、低いほうを向いて使う' : '高さが足りない', 2.4); return; }
    const g = P.onGround, c = rides.add('glider', P.pos.x + fx * 0.8, P.pos.z + fz * 0.8, yaw, { y: y + (g ? 1.0 : 0), color: GLIDE_COLORS[Math.floor(Math.random() * GLIDE_COLORS.length)] });
    c.launch(P.pos.x + fx * 0.8, y + (g ? 1.0 : 0), P.pos.z + fz * 0.8, yaw, g ? 2.2 : Math.max(-14, P.vel.y), g ? 10.5 : Math.hypot(P.vel.x, P.vel.z)); P.crouch = false; enterCar(c); camState.yaw = yaw; camState.oy = 0; camState.op = 0;
  }
  const photo = GM.photo = new Photo(GM, box, touch, (id) => { P.em = id ? { id, t: 0, hp: P.hp } : null; }); photo.onClose = () => { camS.yaw = P.yaw; camS.pitch = 0.18; };
  function photoOut() {
    if (P.swim || !P.onGround || P.ragT > 0 || P.climb || rail.ride || airways.ride) { ui.toast('ここでは撮れない', 1.8); return; }
    P.vel.set(0, 0, 0); P.crouch = false; P.aim = false; P.touchAim = false; camS.yaw = P.yaw + Math.PI + 0.25; camS.pitch = 0.06; photo.open();
  }
  // 動作（エモート）
  let lastAct = 'wave';
  function useAct(id) {
    if (P.dead || P.freeze || P.car || P.mech || P.pass) return;
    lastAct = id;
    if (id === 'board' || id === 'snow' || id === 'ski') { P.em = null; boardOut(id); return; }
    if (id === 'glider') { P.em = null; gliderOut(); return; }
    if (id === 'photo') { photoOut(); return; }
    if (P.swim || !P.onGround || P.ragT > 0 || P.climb || rail.ride || airways.ride) { ui.toast('ここではできない', 1.5); return; }
    if (P.em && P.em.id === id && !EMOTES.find((e) => e.id === id).len) { P.em = null; return; } // 同じ動作をもう一度: やめる
    P.em = { id, t: 0, hp: P.hp }; P.crouch = false; P.aim = false; P.touchAim = false; (GM.stat.em ||= {})[id] = 1;
  }
  GM.useAct = useAct;
  function updateAct(dt) { // 動く・撃つ・けがをするとやめる
    const ps = P.person, e = P.em;
    if (e) {
      e.t += dt; const d = EMOTES.find((x) => x.id === e.id);
      const mv = !GM.paused && !freeCam && !photo.on && (pad.mag > 0.25 || (tch() ? !!stick && Math.hypot(stick.x, stick.y) > 0.25 : k('KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight')));
      if (mv || (d.len && e.t > d.len) || P.dead || P.ragT > 0 || P.car || P.mech || P.pass || P.swim || !P.onGround || P.aim || P.aimT > 0 || P.crouch || P.climb || P.hp < e.hp - 0.5 || rail.ride || airways.ride) P.em = null; else e.hp = P.hp;
    }
    ps.em = P.em ? P.em.id : ''; ps.emT = P.em ? P.em.t : 0;
  }
  function enterCar(c) {
    if (c.ai) {
      const st = c.ai.state;
      if ((st === 'drive' || st === 'stunned') && !c.owned) {
        // 運転手を引きずり出す
        const b = c.body, g = c.spec.geo;
        const p = peds.add({ x: b.pos.x + b.ax[0].x * (g.W / 2 + 0.8), z: b.pos.z + b.ax[0].z * (g.W / 2 + 0.8) });
        p.state = 'down'; p.timer = 1.5; p.vel.set(b.ax[0].x * 2, 1, b.ax[0].z * 2);
        police.crime(1, b.pos, 'jack');
        ui.toast('車を奪った！', 1.5);
      }
      traffic.detach(c);
    }
    if (c.cop) { police.detach(c); police.crime(2, c.body.pos, 'jack'); }
    if (c.amb && amb.list.includes(c)) { amb.detach(c); police.crime(1, c.body.pos, 'jack'); }
    if (c.spec.tank && !c.owned) { police.stoleTank(); ui.toast(touch ? '戦車を奪った！ 「砲撃」ボタンで撃つ' : '戦車を奪った！ 左クリックで砲撃（マウスで砲塔を回す）', 4); }
    const ji = places.jobCars.indexOf(c); if (ji >= 0) places.jobCars.splice(ji, 1);
    P.car = c; c.keep = false; GM.seen(c.type);
    applyCarAssist(c);
    c.input.up = 0; c.input.down = 0; c.input.hand = 0;
    P.aim = false; P.reloadT = 0;
    camState.init = false;
    if (c.type === 'taxi' && !places.job) ui.toast('タクシーの仕事: スマホ（Tab）→ 仕事 → タクシー', 3);
    if (c.special) {
      c.occupied = true;
      if (c.bike && c.fallT > 0) { const b = c.body, f = b.ax[2]; c.fallT = 0; c.spawn(b.pos.x, heightAt(b.pos.x, b.pos.z), b.pos.z, Math.atan2(f.x, f.z), 0); }
    }
    doorSound();
  }
  // 走っている車から飛び降りたときのけが: 90km/h を超えると急に重くなる（180km/h でほぼ助からない）
  const jumpOutDmg = (sp) => sp * 0.9 + Math.max(0, sp - 25) ** 2 * 0.15;
  GM.flushGuns = () => { if (P.car) flushGuns(P.car); };
  function exitCar(force) {
    const c = P.car; if (!c) return;
    flushGuns(c);
    if (c.bike) c.input.up = 0;
    const b = c.body, g = c.spec.geo;
    const fast = c.speed > (c.board ? 9.8 : 7) && !force;
    P.pos.set(b.pos.x + b.ax[0].x * (g.W / 2 + 0.55) + b.ax[2].x * 0.3, b.pos.y - c.cgH + 0.05, b.pos.z + b.ax[0].z * (g.W / 2 + 0.55) + b.ax[2].z * 0.3);
    // 運転席の横が壁・建物の中なら（激突して壁に押しつけられている）、反対側、それもだめなら車の上に出る
    {
      const y0 = b.pos.y + 0.4, blocked = (x, z) => chunks.segmentHit(b.pos.x, y0, b.pos.z, x, y0, z) < 0.999;
      if (blocked(P.pos.x, P.pos.z)) {
        const ox = b.pos.x - b.ax[0].x * (g.W / 2 + 0.55), oz = b.pos.z - b.ax[0].z * (g.W / 2 + 0.55);
        if (!blocked(ox, oz)) { P.pos.x = ox; P.pos.z = oz; }
        else { P.pos.x = b.pos.x; P.pos.z = b.pos.z; P.pos.y = b.pos.y + (g.roofH || 1.4) - c.cgH + 0.1; }
      }
    }
    P.pos.y = Math.max(P.pos.y, heightAt(P.pos.x, P.pos.z));
    if (c.special) c.occupied = false;
    // 飛んでいる: 飛び降りる（勢いはそのまま。Space でパラシュート）
    if (c.air && c.alt > 4 && !force) {
      P.car = null;
      P.pos.set(b.pos.x + b.ax[0].x * (g.W / 2 + 1.2), b.pos.y - 1.2, b.pos.z + b.ax[0].z * (g.W / 2 + 1.2));
      P.vel.copy(b.v).multiplyScalar(0.85); P.onGround = false; P.fling = true; P.yaw = Math.atan2(b.ax[2].x, b.ax[2].z);
      camS.yaw = P.yaw; camS.pitch = 0.3; camS.init = false;
      ui.toast(touch ? '飛び降りた！ 「ジャンプ」でパラシュート' : '飛び降りた！ Space でパラシュート', 3);
      doorSound();
      return;
    }
    if (c.glider) { // たたむ。空中で手を放したら、勢いのまま落ちる（Space でパラシュート）
      const air = !c.landed && !c.thrown && c.alt > 3, vx = b.v.x, vz = b.v.z, vy = c.vy; P.car = null; P.yaw = c.yaw; P.pos.set(b.pos.x, b.pos.y - c.cgH + (c.landed ? 0.05 : 0.2), b.pos.z); P.pos.y = Math.max(P.pos.y, heightAt(P.pos.x, P.pos.z));
      P.vel.set(vx, air ? vy : 0, vz); if (!air) P.vel.multiplyScalar(0.45); else P.fling = true; P.onGround = false; camS.yaw = P.yaw; camS.pitch = 0.18; camS.init = false; rides.remove(c);
      if (air && c.alt > 9) ui.toast(touch ? '手を放した！ 「ジャンプ」でパラシュート' : '手を放した！ Space でパラシュート', 3); return;
    }
    P.vel.copy(b.v).multiplyScalar(fast ? 1 : 0); P.vel.y = 0; // 速く走っていれば車の速さをそのまま引き継ぐ
    P.yaw = Math.atan2(b.ax[2].x, b.ax[2].z);
    P.car = null;
    if (c.cop && c.cop.mode === 'stolen') { c.cop.mode = 'stolen'; }
    if (!c.boat && !c.special) traffic.adopt(c);
    else if (c.board && !force && !fast) rides.remove(c); // 手に持つ
    else { c.input.lift = 0; c.input.wheelie = 0; c.input.up = 0; c.input.down = 0; c.input.steer = 0; }
    if (fast) { c.input.hand = 0; c.input.down = 0; const vx = P.vel.x, vz = P.vel.z; knockPlayer(new V(b.ax[0].x, 0, b.ax[0].z), 1, 1.6); P.vel.x += vx; P.vel.z += vz; P.vel.y = 2.2; P.onGround = false; P.fling = true; } // けがは地面に当たったときの速さで決まる
    camS.yaw = Math.atan2(b.ax[2].x, b.ax[2].z); camS.pitch = 0.18; camS.init = false;
    doorSound();
  }
  // ---- オンライン: ほかの人の車の助手席に乗る（運転はその人。自分は車に合わせて動くだけ）
  const PASS_MAX = 3;
  function nearestRemoteCar() {
    if (!net.on) return null;
    let best = null, bd = 5.5;
    for (const r of net.remotes.values()) {
      const c = r.car, s = r.st;
      if (!c || !s || !s.car || c.bike || GM.time - r.seen > 2) continue;
      let n = 0; for (const q of net.remotes.values()) if (q.st && q.st.pass === r.id) n++;
      if (n >= PASS_MAX) continue;
      const b = c.body, g = c.spec && c.spec.geo, L = g ? g.L / 2 : 2.2, W = g ? g.W / 2 : 1;
      // 車の箱からの距離
      const dx = P.pos.x - b.pos.x, dz = P.pos.z - b.pos.z, f = b.ax[2], l = b.ax[0];
      const a = Math.abs(dx * f.x + dz * f.z) - L, w = Math.abs(dx * l.x + dz * l.z) - W;
      const d = Math.hypot(Math.max(0, a), Math.max(0, w));
      if (d < bd && Math.abs(P.pos.y - b.pos.y) < 4) { bd = d; best = r; }
    }
    return best;
  }
  function passRemote() { const r = P.pass && net.on ? net.remotes.get(P.pass.id) : null; return r && r.car && r.st && r.st.car && !r.car.bike && GM.time - r.seen < 3 ? r : null; }
  GM.passCar = () => { const r = passRemote(); return r ? r.car : null; };
  function boardRemote(r) {
    P.pass = { id: r.id }; P.vel.set(0, 0, 0); P.aim = false; P.touchAim = false;
    camState.init = false; camState.oy = 0; camState.op = 0;
    doorSound();
    ui.toast(`${r.name} の車に乗った（${touch ? '「降りる」長押し' : 'F'} で降りる）`, 2.5);
  }
  function leavePass(msg) {
    const r = net.remotes.get(P.pass.id), c = r && r.car;
    P.pass = null;
    if (c) {
      const b = c.body, g = c.spec && c.spec.geo, side = (g ? g.W / 2 : 1) + 0.7;
      // 助手席（右）側に出る。飛んでいれば飛び降りる
      P.pos.set(b.pos.x - b.ax[0].x * side, b.pos.y, b.pos.z - b.ax[0].z * side);
      P.yaw = Math.atan2(b.ax[2].x, b.ax[2].z);
      const air = c.air && (c.alt || 0) > 4;
      if (air) { P.vel.copy(b.v).multiplyScalar(0.85); P.fling = true; ui.toast(touch ? '飛び降りた！ 「ジャンプ」でパラシュート' : '飛び降りた！ Space でパラシュート', 3); }
      else {
        P.pos.y = Math.max(P.pos.y - 0.4, heightAt(P.pos.x, P.pos.z));
        const sp = c.speed || 0;
        if (sp > 7) { // 走っている車から飛び降りる: 運転席と同じく転がって大けが
          P.vel.copy(b.v); P.vel.y = 0; // 車の速さをそのまま引き継ぐ
          const vx = P.vel.x, vz = P.vel.z; knockPlayer(new V(-b.ax[0].x, 0, -b.ax[0].z), 1, 1.6); P.vel.x += vx; P.vel.z += vz; P.vel.y = 2.2; P.fling = true; // けがは地面に当たったときの速さで決まる
        } else P.vel.set(0, 0, 0);
      }
      P.onGround = false;
      camS.yaw = P.yaw; camS.pitch = 0.18; camS.init = false;
    }
    doorSound();
    if (msg) ui.toast(msg, 2);
  }
  function updatePass(dt) {
    const r = passRemote();
    if (!r || P.dead) { leavePass(P.dead || !net.on ? null : '車から降ろされた'); return; }
    const b = r.car.body;
    P.pos.copy(b.pos); P.vel.copy(r.vel); P.onGround = true;
    P.person.lie = 0; P.inv = Math.max(0, P.inv - dt); P.lastHurt += dt;
    if (pressed.has('KeyF') && !P.freeze) leavePass(); // 速くても降りられる（そのぶん転がって大けが）
  }
  // ---- ジム（隠し要素）: 足もとで F を押すと乗っ取れる
  function nearestMech() {
    let best = null, bd = 9;
    for (const m of police.mechs) {
      if (m.isDom || !m.ready || m.dead || m.leave || m.pilot || m.state === 'drop' || m.state === 'fall') continue;
      const d = Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z) - (m.height > 30 ? m.height * 0.25 : 0); // 大きな機体は足のそばからでも乗れる
      if (d < bd && P.pos.y > m.pos.y - 3 && P.pos.y < m.pos.y + 6) { bd = d; best = m; }
    }
    // オンライン: ほかの人の画面のジム（乗るときは持ち主から渡してもらう）
    if (net.on) for (const m of net.sync.mechList()) {
      if ((m.isDom && !m.isDomP) || m.dead || m.pilot) continue; // 人が乗るドムは、ほかの人の物でも乗せてもらえる
      const d = Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z) - (m.isMs && m.height > 30 ? m.height * 0.25 : 0);
      if (d < bd && P.pos.y > m.pos.y - 3 && P.pos.y < m.pos.y + 6) { bd = d; best = m; }
    }
    return best;
  }
  // 修理できるジム: 乗り捨てた（だれも乗っていない）自分の画面のジムで、傷んでいるもの。足もと 9m 以内
  const shieldHurt = GM.shieldHurt = (m) => !!(m.isMs && m.S.guard && m.msk !== 'nu' && m.guardE < 1); // 減った盾は、修理でしか戻らない
  function repairableMech() {
    let best = null, bd = 9;
    for (const m of police.mechs) {
      if (m.isDom || !m.ready || m.dead || m.pilot || !m.empty || m.gone || m.netProxy || (m.hp >= (m.maxHp || 4200) && !m.fnB && !shieldHurt(m))) continue;
      const d = Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z);
      if (d < bd && P.pos.y > m.pos.y - 3 && P.pos.y < m.pos.y + 6) { bd = d; best = m; }
    }
    return best;
  }
  function enterMech(m) {
    if (m.netProxy) { if (net.sync.takeMech(m.netProxy)) ui.toast('乗りこんでいます…', 1.5); return; }
    camS.front = false;
    if (m.isRaf) {
      m.board(); P.mech = m;
      P.aim = false; P.touchAim = false; P.reloadT = 0; P.crouch = false; P.swim = false; P.ragT = 0; m.view = 0;
      camS.init = false; camS.yaw = m.yaw; camS.pitch = 0.2;
      doorSound();
      return;
    }
    if (m.isF91 || m.isMs || m.isDomP) {
      m.board(); P.mech = m;
      P.aim = false; P.touchAim = false; P.reloadT = 0; P.crouch = false; P.swim = false; P.ragT = 0;
      camS.init = false; camS.yaw = m.yaw; camS.pitch = 0.12;
      doorSound();
      return;
    }
    if (!m.empty) {
      // 乗っていた警官は逃げだす
      const p = peds.add({ x: m.pos.x + Math.cos(m.yaw) * 4, z: m.pos.z - Math.sin(m.yaw) * 4 });
      peds.scare(p, m.pos, 9); p.state = 'flee';
      ui.big('ジムを奪った', '', '', 3);
    }
    m.board(); P.mech = m;
    P.aim = false; P.reloadT = 0; P.crouch = false; P.swim = false; P.ragT = 0;
    camS.init = false; camS.yaw = m.yaw; camS.pitch = 0.12;
    if (!m.own) police.stoleMech(); // 登録して呼んだ自分の機体は、盗んだことにならない
    doorSound();
  }
  // 降りる場所: 右わきから順に、機体の外で、どの部品からも 2.2m 以上離れ、頭の上にも何もなく、建物にも当たらない所
  function mechExitSpot(m, out) {
    const o = new V(), d = new V(), all = police.mechs.filter((q) => q !== m && q.pos.distanceTo(m.pos) < 90).concat(m); let first = null;
    for (let r = 6; r < 60; r += 1.5) for (let k = 0; k < 12; k++) {
      const a = m.yaw + Math.PI / 2 + (k & 1 ? -1 : 1) * Math.ceil(k / 2) * Math.PI / 6, sx = Math.sin(a), sz = Math.cos(a), x = m.pos.x + sx * r, z = m.pos.z + sz * r, y = Math.max(heightAt(x, z), m.pos.y) + 0.1;
      let ok = true; for (const h of [0.35, 1, 1.7]) if (ok && all.some((q) => msNear(q, o.set(x, y + h, z), 2.2))) ok = false;
      if (!ok || msRay(m, o.set(x + sx * 40, y + 1, z + sz * 40), d.set(-sx, 0, -sz), 40) > 0 || all.some((q) => msRay(q, o.set(x, y + 1, z), d.set(0, 1, 0), 40) > 0)) continue; // 外から見通せる = 機体の中ではない
      if (!first) first = [x, y, z];
      chunks.queryStatics(x - 0.4, y + 0.4, z - 0.4, x + 0.4, y + 1.8, z + 0.4, (s) => { if (!s.dead) ok = false; });
      if (ok) return out.set(x, y, z);
    }
    if (first) return out.set(...first);
    const x = m.pos.x + Math.cos(m.yaw) * 4.5, z = m.pos.z - Math.sin(m.yaw) * 4.5; return out.set(x, Math.max(heightAt(x, z), m.pos.y) + 0.1, z);
  }
  function exitMech(force, destroyed) {
    const m = P.mech; if (!m) return;
    P.mech = null;
    if (destroyed) { m.pilot = false; m.ctl = null; } else m.unboard();
    mechExitSpot(m, P.pos); P.vel.set(0, 0, 0);
    P.yaw = m.yaw; camS.yaw = m.yaw; camS.pitch = 0.18; camS.init = false;
    if (destroyed && m.isRaf && !P.dead && !GM.cheats.god) { // ラフレシアは逃げられない: 爆発でパイロットも死ぬ（体は操縦席の高さから落ちる）
      P.pos.set(m.pos.x + Math.cos(m.yaw) * 19, m.pos.y + 32, m.pos.z - Math.sin(m.yaw) * 19); if (m.vel) P.vel.copy(m.vel).multiplyScalar(0.9).clampLength(0, 40); P.onGround = false; wasted();
    } else if (destroyed && !P.dead) { knockPlayer(new V(Math.cos(m.yaw), 0, -Math.sin(m.yaw)), 4, 1.6); GM.damagePlayer(25); }
    void force;
    doorSound();
  }
  let mechAlarmT = 0;
  function readMech(dt) {
    const m = P.mech, C = m.ctl || (m.ctl = { aim: new V() });
    const can = !P.freeze && !P.dead;
    let mx = 0, mz = 0, boost = false;
    if (can) {
      if (pad.mag) { mx = pad.x; mz = pad.y; boost = pad.mag > 0.92 || k('ShiftLeft'); }
      else if (tch() && stick) { mx = stick.x; mz = stick.y; boost = Math.hypot(mx, mz) > 0.86; }
      else { mz = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0); mx = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0); boost = k('ShiftLeft', 'ShiftRight'); }
    }
    const cy = camS.yaw;
    let dx = Math.sin(cy) * mz + -Math.cos(cy) * mx, dz = Math.cos(cy) * mz + Math.sin(cy) * mx;
    const dl = Math.hypot(dx, dz); if (dl > 1) { dx /= dl; dz /= dl; }
    C.mx = dx; C.mz = dz; C.boost = boost; C.camYaw = cy; C.camPitch = camS.pitch;
    C.up = can && (k('Space') || !!(tb.jump && tb.jump.on));
    C.fire = can && (ms.l || !!(tb.fire && tb.fire.on));
    C.aiming = can && (ms.r || (touch && !!P.touchAim));
    C.slash = can && pressed.has('KeyE') && !places.here; C.slashH = can && !places.here && (k('KeyE') || !!(tb.wpn && tb.wpn.on)); /* 押したまま: 連続で切る */ C.max = can && pressed.has('KeyR'); C.morph = can && pressed.has('KeyX'); C.vul = can && hasVulcan(m) && (k('KeyZ') || !!(tb.vul && tb.vul.on)); C.maxH = can && (k('KeyR') || !!(tb.maxm && tb.maxm.on));
    if (m.isRaf) {
      C.down = can && (k('ShiftLeft', 'ShiftRight') || !!(tb.wpn && tb.wpn.on));
      C.beam = can && (ms.r || !!(tb.aim && tb.aim.on)); C.aiming = C.beam;
    }
    // 視点: 後ろから →（ラフレシアだけ コックピット）→ 前から
    if (can && pressed.has('KeyV')) {
      if (camS.front) { camS.front = false; m.view = 0; } else if (m.isRaf && !m.view) m.view = 1; else { camS.front = true; m.view = 0; }
      camS.init = false; ui.toast(camS.front ? '視点: 前から' : m.view ? '視点: コックピット' : '視点: 後ろから', 1.2);
    }
    if (!m.isRaf) C.down = can && (k('KeyQ', 'KeyC') || !!(tb.down && tb.down.on));
    // 照準: 画面のまん中の先。建物・地面だけでなく、ジム・ドム・車・人・ヘリにも当てて、その点をねらう
    // （建物だけだと、敵を狙っても奥の 450m 先をねらってしまい、手のライフルから撃つビームが敵の横を抜けていた）
    const o = GM.aimRay.o, d = GM.aimRay.d;
    const h = arms.ray(o, d, 1500, m, m.isRaf ? (m.view || camS.front ? 14 : 34) : 6);
    C.aim.set(o.x + d.x * h.t, o.y + d.y * h.t, o.z + d.z * h.t);
    // 足もとの人は逃げる
    mechAlarmT -= dt;
    if (mechAlarmT <= 0) { mechAlarmT = 0.6; peds.alarm(m.pos, 45, 1); }
  }
  function doorSound() { if (!audio.ctx || audio.ctx.state !== 'running') return; const t = audio.ctx.currentTime; audio.noiseBurst(audio.sfx, t, 0.08, 'lowpass', 700, 200, 1, 0.35); audio.tone(audio.sfx, t, 0.08, 'sine', 160, 70, 0.3); }
  // 戦車・ジムの照準マーク: 戦車は砲弾の落ちる所（砲身の向き＋重力）、ジムは画面のまん中（ビームはまっすぐ照準の先へ）
  const _ta = new V(), _td = new V(), _tp = new V();
  GM.vehAim = { on: false, x: '50%', y: '50%', ready: true, aim: false };
  function tankAimPoint(c) {
    const M = c.model; M.group.updateMatrixWorld(true);
    const p = M.barrel.localToWorld(_ta.set(0, 0, M.muzzleZ)), d = M.barrel.getWorldDirection(_td);
    let x = p.x, y = p.y, z = p.z, vx = d.x * 95, vy = d.y * 95, vz = d.z * 95;
    const h = 0.06;
    for (let i = 0; i < 70; i++) {
      const nx = x + vx * h, ny = y + vy * h - 2 * h * h, nz = z + vz * h; vy -= 4 * h; // police.js の SHELL_V = 95, SHELL_G = 4
      const t = chunks.segmentHit(x, y, z, nx, ny, nz);
      if (t < 1) return _tp.set(x + (nx - x) * t, y + (ny - y) * t, z + (nz - z) * t);
      const g = heightAt(nx, nz);
      if (ny < g) return _tp.set(nx, g, nz);
      x = nx; y = ny; z = nz;
    }
    return _tp.set(x, y, z);
  }
  function updateVehAim() {
    const A = GM.vehAim;
    A.on = false; A.hide = !!(P.mech && camS.front); // 前からの視点: ねらう先はカメラの後ろなので、照準は出さない
    if (A.hide) return;
    if (P.dead || GM.paused || freeCam) return;
    if (P.mech) { A.on = true; A.x = '50%'; A.y = '50%'; A.ready = P.mech.fireT <= 0; A.aim = !!(P.mech.ctl && P.mech.ctl.aiming); return; }
    if (P.car && P.car.tank && !P.car.exploded) {
      const q = tankAimPoint(P.car).project(camera);
      if (q.z > 1 || Math.abs(q.x) > 1.2 || Math.abs(q.y) > 1.2) return;
      A.on = true; A.x = ((q.x + 1) * 50).toFixed(2) + '%'; A.y = ((1 - q.y) * 50).toFixed(2) + '%';
      A.ready = P.car.tank.fireT <= 0; A.aim = false;
    }
  }
  // 隠れて見えない物を描かない（occlusion.js）。影の範囲に入る物は影を落とすので残す
  const hz = new Horizon(), _sf = new THREE.Frustum(), _vf = new THREE.Frustum(), _sb = new THREE.Box3();
  let shadowKeep = false;
  function keepShadow(x0, x1, y0, y1, z0, z1) {
    if (!shadowKeep) return false;
    _sb.min.set(x0 - 10, y0 - 10, z0 - 10); _sb.max.set(x1 + 10, y1 + 10, z1 + 10);
    return _sf.intersectsBox(_sb);
  }
  function knockPlayer(dir, sp, t) {
    P.ragT = Math.max(P.ragT, t);
    P.vel.x = dir.x * sp; P.vel.z = dir.z * sp; P.vel.y = Math.max(P.vel.y, 1 + sp * 0.2);
    P.person.lieDir = 1; P.yaw = Math.atan2(-dir.x, -dir.z);
    P.aim = false;
  }

  // 小物を壊す
  world.onBreak = (s, body, sp) => {
    if (s.dead) return true;
    const need = BREAK_SPEED[s.kind] ?? 5;
    if (body.kind === 'vehicle') { if (sp < need) return false; }
    else if (body.kind === 'debris') { if (sp < need * 1.6 || body.mass < 80) return false; }
    else return false;
    let hit = false;
    for (const sh of body.shapes) if (boxBox(sh.wc, body.ax, sh.h, s.c, s.ax, s.h) > 0) { hit = true; break; }
    if (!hit) return false;
    chunks.breakStatic(s);
    const cp = new V(s.c.x, Math.min(s.c.y, body.pos.y), s.c.z);
    effects.spawnDebris(s, body, body.v.clone(), cp);
    return true;
  };
  // 交通にパトカーを混ぜる
  traffic.onSpawn = (c) => {
    const u = groundInfo(c.body.pos.x, c.body.pos.z, false).u;
    if (c.type === 'sedan' && Math.random() < (u > 0.5 ? 0.12 : 0.05)) police.livery(c);
  };

  // ---------------------------------------------------------------- 時刻・空・天気
  const _c1 = new THREE.Color();
  const _hz = [0, 0, 0], _ha = [0, 0, 0];
  const mixC = (out, a, b, t) => out.setRGB(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
  // 目の慣れ（自動露出）: 日なたから日かげ・屋根の下・地下へ入ると少しずつ明るく見える
  const eye = { v: 1, t: 0, tgt: 1 };
  let indoorK = 0;
  function eyeAdapt(dt, sd, dayF, nightF) {
    eye.t -= dt;
    if (eye.t <= 0) {
      eye.t = 0.2;
      const fp = GM.focusPos(), y = fp.y + 1.5;
      const sunHid = sd.y > 0.02 && !GM.lineClear(fp.x, y, fp.z, fp.x + sd.x * 90, y + sd.y * 90, fp.z + sd.z * 90);
      const roof = !GM.lineClear(fp.x, y, fp.z, fp.x, y + 45, fp.z);
      const under = !!(GM.rail && GM.rail.under), ride = !!(GM.rail && GM.rail.ride) || !!(GM.airways && GM.airways.ride);
      // 地下と電車の中は照明で明るいので、夜の持ち上げも目の慣れもほぼ使わない
      eye.tgt = under ? 1.08 / (1 + nightF * 0.4) : ride ? 1 / (1 + nightF * 0.4) : 1 + dayF * ((sunHid ? 0.35 : 0) + (roof ? 0.45 : 0)) + (1 - dayF) * (roof ? 0.3 : 0.08);
    }
    // 暗いところへは ゆっくり、明るいところへは すばやく慣れる
    eye.v = damp(eye.v, eye.tgt, eye.tgt > eye.v ? 1.2 : 2.5, dt);
    return eye.v;
  }
  const over0 = (ov, W) => clamp(smooth(0.45, 1, ov) * 0.9 + W.fog * 0.8, 0, 1);
  function updateSky(dt, realT) {
    const W = GM.weather;
    const th = (GM.hour - 6) / 24 * TAU;
    const sd = skyU.uSun.value.set(-Math.cos(th), Math.sin(th) * 0.92, 0.38).normalize();
    skyU.uMoon.value.set(Math.cos(th), -Math.sin(th) * 0.85, 0.3).normalize();
    const e = sd.y;
    const dayF = smooth(-0.12, 0.16, e), nightF = 1 - smooth(-0.1, 0.06, e);
    GM.day = dayF; GM.night = nightF;
    const ov = W.cloud; // 曇り具合
    const ss = Math.exp(-(((e - 0.02) / 0.11) ** 2)) * (1 - ov * 0.7);
    mixC(skyU.uZenith.value, [0.003, 0.005, 0.012], [0.16, 0.33, 0.72], dayF).lerp(_c1.setRGB(0.18, 0.2, 0.42), ss * 0.45).lerp(_c1.setRGB(0.36, 0.39, 0.43).multiplyScalar(0.15 + dayF * 0.85), smooth(0.45, 1, ov) * 0.85);
    mixC(skyU.uHorizon.value, [0.016, 0.019, 0.03], [0.6, 0.71, 0.84], dayF).lerp(_c1.setRGB(0.88, 0.56, 0.36), ss * 0.55).lerp(_c1.setRGB(0.55, 0.58, 0.61).multiplyScalar(0.08 + dayF * 0.92), smooth(0.45, 1, ov) * 0.8 + W.fog * 0.5);
    skyU.uGround.value.copy(skyU.uHorizon.value).multiplyScalar(0.35);
    const sunUp = smooth(-0.05, 0.05, e);
    mixC(skyU.uSunCol.value, [1, 0.95, 0.88], [1, 0.5, 0.22], ss).multiplyScalar(sunUp);
    skyU.uGlow.value.setRGB(1, 0.42, 0.14).multiplyScalar(ss * 1.1);
    mixC(skyU.uCloudCol.value, [0.02, 0.025, 0.035], [0.95, 0.95, 0.97], dayF).lerp(_c1.setRGB(1, 0.62, 0.45).multiplyScalar(Math.max(dayF, 0.3)), ss * 0.6).multiplyScalar(1 - smooth(0.5, 1, ov) * 0.45);
    skyU.uNight.value = nightF; skyU.uTime.value = realT; skyU.uCloud.value = 0.3 + ov * 0.65;
    skyU.uWind.value.x += dt * 7; skyU.uWind.value.y += dt * 2.6; // 雲は風でゆっくり流れる
    { const cs = Q.clouds && e > 0.02 ? cloudShadeAt(camera.position.x, camera.position.z, skyU.uWind.value, sd, skyU.uCloud.value) * (1 - smooth(0.6, 0.95, ov)) : 0;
      cloudShade = damp(cloudShade, cs, 0.8, dt); }
    // 霧の色 = 地平線の空の色（大気の計算を、太陽の方・反対・横の 3 方向で平均）。曇り・霧は灰色へ
    {
      const over = clamp(smooth(0.45, 1, ov) * 0.9 + W.fog * 0.8, 0, 1); skyU.uOver.value = over;
      const sx = sd.x, sz = sd.z, hl = Math.hypot(sx, sz) || 1, ax = sx / hl, az = sz / hl;
      _hz[0] = _hz[1] = _hz[2] = 0;
      for (const [x, z, w] of [[ax, az, 0.15], [-ax, -az, 0.35], [-az, ax, 0.25], [az, -ax, 0.25]]) {
        atmoJS(x * 0.9992, 0.04, z * 0.9992, sd.x, sd.y, sd.z, 300, _ha);
        for (let k = 0; k < 3; k++) _hz[k] += Math.min(_ha[k] * SUN_I, 1.6) * w;
      }
      _c1.setRGB(_hz[0] + 0.016 * nightF, _hz[1] + 0.019 * nightF, _hz[2] + 0.03 * nightF);
      scene.fog.color.copy(_c1).lerp(skyU.uHorizon.value, over);
      skyU.uGround.value.copy(scene.fog.color).multiplyScalar(0.35);
    }
    const R = Q.radius, FR = Math.max(R, Q.farCity || 0); // 遠くの街（箱）まで見えるように霧を遠くへ
    scene.fog.near = lerp(R * 0.22 + (FR - R) * 0.12, 12, W.fog) * (1 - W.rain * 0.4);
    scene.fog.far = lerp(FR * 0.96, 140, W.fog) * (1 - W.rain * 0.35);
    MSFOG.uMsK.value = Math.max(1, 3000 / FR); // モビルスーツ類は 3km 先まで（濃い霧・雨ではそのぶん短く）
    FOGU.uFarCap.value = lerp(0.4, 1, clamp(Math.max(W.fog * 1.3, W.rain * 0.75), 0, 1));
    const shade = 1 - smooth(0.4, 1, ov) * 0.75;
    if (e > -0.04) {
      sun.color.copy(skyU.uSunCol.value).multiplyScalar(1 / Math.max(0.001, sunUp)); sun.intensity = 3.1 * smooth(-0.03, 0.14, e) * shade * (1 - cloudShade * 0.7);
      sun.userData.dir = sd;
    } else {
      sun.color.setRGB(0.55, 0.65, 0.95); sun.intensity = 0.5 * nightF * smooth(0, 0.2, skyU.uMoon.value.y) * shade;
      sun.userData.dir = skyU.uMoon.value;
    }
    mixC(hemi.color, [0.21, 0.24, 0.33], [0.62, 0.67, 0.74], dayF);
    mixC(hemi.groundColor, [0.12, 0.115, 0.135], [0.42, 0.39, 0.33], dayF);
    hemi.intensity = 1.1 * (1 + (1 - shade) * 0.5);
    scene.environmentIntensity = 0.24 + 0.46 * dayF;
    // リアルな光: 日差しを強く暖かく、空からの光は弱く青く（日なたと日かげの差をはっきり）
    if (Q.look) {
      const k = dayF * (1 - over0(ov, W));
      sun.intensity *= 1 + (0.95 - 0.3 * smooth(0.55, 0.95, e)) * k; if (e > -0.04) { sun.color.g *= 1 - 0.13 * k; sun.color.b *= 1 - 0.38 * k; }
      hemi.color.lerp(_c1.setRGB(0.55, 0.62, 0.76), k * 0.7); hemi.groundColor.lerp(_c1.setRGB(0.6, 0.47, 0.33), k * 0.7);
      hemi.intensity *= 1 - 0.12 * k;
    }
    // 地下・電車の中: 外の光（太陽・空）を弱めて、車内の照明だけの明るさにする
    {
      const rl = GM.rail, tgt = GM.inside ? 1 : rl && (rl.under || (rl.ride && rl.ride.tr.cars[0].y < heightAt(P.pos.x, P.pos.z) - 3)) ? 1 : rl && rl.ride ? 0.6 : 0;
      indoorK = dt > 0 ? damp(indoorK, tgt, 3, dt) : tgt;
      if (indoorK > 0.001) {
        sun.intensity *= GM.inside ? 0 : 1 - indoorK * 0.8; // 店の中は日が入らない（壁のすき間から光がもれて見えるのを防ぐ）
        // 車内灯のような白い光（夜でも人が黒くならない）
        hemi.color.lerp(_c1.setRGB(0.66, 0.66, 0.63), indoorK); hemi.groundColor.lerp(_c1.setRGB(0.36, 0.34, 0.31), indoorK);
        hemi.intensity = lerp(hemi.intensity, 0.95, indoorK);
        scene.environmentIntensity = lerp(scene.environmentIntensity, 0.12, indoorK);
      }
    }
    renderer.toneMappingExposure = (1.0 + nightF * 0.4) * eyeAdapt(dt, sd, dayF, nightF);
    // 昼は、にじみを狭い範囲だけにする（広くすると、見上げたときに雲の白さが手前の人や木・ビルにかぶって画面が白くなる）
    bloom.strength = 0.26 + nightF * 0.16;
    { const f = bloom.compositeMaterial.uniforms.bloomFactors.value; f[0] = 0.56; f[1] = 0.58 - 0.13 * dayF; f[2] = 0.6 - 0.45 * dayF; f[3] = 0.62 - 0.59 * dayF; f[4] = 0.64 * (1 - dayF); }
    cine.camH = GM.inside ? 0 : Math.max(0, camera.position.y - heightAt(camera.position.x, camera.position.z));
    cine.airK = (0.00028 + 0.0009 * ss + 0.001 * W.fog) * (1 - indoorK) * dayF; // 光の筋の濃さ（朝夕は濃く）
    M.night.uNight.value = Math.max(nightF, smooth(0.6, 1, ov) * 0.35 * dayF);
    M.night.uLitFrac.value = 0.24 + 0.14 * nightF;
    M.bulb.emissiveIntensity = 9 * Math.max(nightF, smooth(0.7, 1, ov) * 0.4 + W.fog * 0.3);
    M.pool.opacity = M.poolWalk.opacity = 0.5 * nightF;
    effects.setLight(Math.max(dayF * (0.55 + 0.45 * shade), 0.08));
    // ぬれた道
    W.wet = damp(W.wet, W.rain > 0.15 ? 1 : 0, W.rain > 0.15 ? 0.12 : 0.03, dt);
    M.wet.value = W.wet;   // 道路の水たまり・ぬれたツヤは materials.js の roadWet（水は金属ではないので metalness は 0 のまま）
    M.walk.roughness = lerp(0.92, 0.4, W.wet); M.walk.color.setScalar(lerp(1, 0.68, W.wet));
    SURF_MU[0] = lerp(1, 0.76, W.wet); SURF_MU[1] = lerp(0.92, 0.72, W.wet); SURF_MU[2] = lerp(0.62, 0.5, W.wet);
    envTimer -= dt;
    if (envTimer <= 0 && (Math.abs(GM.hour - envHour) > 0.04 || !envRT || W.changed)) {
      envTimer = 2.5; envHour = GM.hour; W.changed = false;
      const old = envRT;
      envRT = pmrem.fromScene(envScene, 0, 0.1, 100);
      scene.environment = envRT.texture;
      if (old) old.dispose();
    }
  }
  function setWeather(k) { const q = KINDS.find((x) => x[0] === k); if (q) { GM.weather.target = { rain: q[2], fog: q[3], cloud: q[4] }; GM.weather.rain = q[2]; GM.weather.fog = q[3]; GM.weather.cloud = q[4]; GM.weather.kind = k; GM.weather.changed = true; } }
  GM.setWeather = setWeather; // オンラインのサーバー設定（天気を決める）
  const KINDS = [['clear', 45, 0, 0, 0.3], ['cloudy', 22, 0, 0, 0.75], ['rain', 20, 1, 0.12, 0.95], ['storm', 5, 1, 0.25, 1], ['fog', 8, 0, 1, 0.6]];
  function updateWeather(dt) {
    const W = GM.weather;
    W.nextT -= dt;
    if (W.nextT <= 0) {
      W.nextT = 180 + Math.random() * 300;
      let r = Math.random() * 100, k = KINDS[0];
      for (const q of KINDS) { r -= q[1]; if (r <= 0) { k = q; break; } }
      W.kind = k[0]; W.target = { rain: k[2], fog: k[3], cloud: k[4] };
      W.changed = true;
    }
    W.rain = damp(W.rain, W.target.rain, 0.08, dt);
    W.fog = damp(W.fog, W.target.fog, 0.06, dt);
    W.cloud = damp(W.cloud, W.target.cloud, 0.06, dt);
  }
  // 雨粒
  const RAIN_N = 2400;
  const rainGeo = new THREE.BufferGeometry();
  const rainPos = new Float32Array(RAIN_N * 6), rainOff = new Float32Array(RAIN_N * 3);
  for (let i = 0; i < RAIN_N; i++) { rainOff[i * 3] = (Math.random() - 0.5) * 50; rainOff[i * 3 + 1] = Math.random() * 26; rainOff[i * 3 + 2] = (Math.random() - 0.5) * 50; }
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3).setUsage(THREE.DynamicDrawUsage));
  const rainMat = new THREE.LineBasicMaterial({ color: 0xb8c4d4, transparent: true, opacity: 0, depthWrite: false });
  const rain = new THREE.LineSegments(rainGeo, rainMat); rain.frustumCulled = false; scene.add(rain);
  let rainSnd = null;
  function updateRain(dt) {
    const W = GM.weather, k = W.rain;
    // 建物の中・地下（地下鉄の駅・トンネル・地下を走る電車）では降らない
    const rl = GM.rail, cp0 = camera.position;
    const under = !!(rl && (rl.under || (rl.ride && !rl.ride.tr.L.elev))) || cp0.y < heightAt(cp0.x, cp0.z) - 2.5;
    rain.visible = k > 0.03 && !GM.inside && !under;
    if (audio.ctx && audio.ctx.state === 'running') {
      if (!rainSnd) {
        const s = audio.ctx.createBufferSource(); s.buffer = audio.white; s.loop = true;
        const f = audio.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.5;
        const g = audio.ctx.createGain(); g.gain.value = 0;
        s.connect(f).connect(g).connect(audio.master); s.start();
        rainSnd = g;
      }
      rainSnd.gain.setTargetAtTime(k * (under ? 0.015 : P.car ? 0.09 : GM.inside ? 0.04 : 0.16), audio.ctx.currentTime, 0.4);
    }
    if (!rain.visible) return;
    rainMat.opacity = 0.32 * k * (0.5 + GM.day * 0.5);
    const cp = camera.position, fall = 22 * dt;
    const wx = 1.5, wz = 0.6;
    for (let i = 0; i < RAIN_N; i++) {
      let y = rainOff[i * 3 + 1] - fall; if (y < 0) y += 26; rainOff[i * 3 + 1] = y;
      const x = cp.x + ((rainOff[i * 3] - cp.x * 0.0) % 50 + 75) % 50 - 25, z = cp.z + ((rainOff[i * 3 + 2]) % 50 + 75) % 50 - 25;
      const yy = cp.y - 8 + y;
      rainPos[i * 6] = x; rainPos[i * 6 + 1] = yy; rainPos[i * 6 + 2] = z;
      rainPos[i * 6 + 3] = x + wx * 0.03; rainPos[i * 6 + 4] = yy - 0.55; rainPos[i * 6 + 5] = z + wz * 0.03;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }

  // ---------------------------------------------------------------- 入力
  const wheel = GM.wheel = new WeaponWheel(box, { guns: () => CS.guns, clip: () => P.clip, current: () => P.weapon, set: (w) => setWeapon(w), next: (d) => cycleWeapon(d) }, touch);
  const actW = GM.actWheel = new ActWheel(box, { use: (id) => useAct(id), last: () => lastAct, gear: () => gearList(), now: () => (P.em ? P.em.id : '') }, touch); // 動作のホイール（emotes.js）
  const keys = new Set();
  const ms = { ml: false, mr: false, get l() { return this.ml || pad.l; }, set l(v) { this.ml = v; }, get r() { return this.mr || pad.r; }, set r(v) { this.mr = v; } };
  let started = false, visible = true;
  const tb = {}; // タッチのボタン
  const pressed = new Set(); // このフレームで押されたキー
  const active = () => started && visible && !GM.paused;
  const pad = GM.pad = new Pad(GM, box, ui, {
    pressed, wheel, act: actW, canWheel: () => canWheel(), next: (d) => cycleWeapon(d), started: () => started, scoped: () => !!GM.scoped,
    mode: () => (photo.on ? 'photo' : freeCam ? 'free' : P.pass ? 'pass' : P.car ? 'car' : P.mech ? (P.mech.isRaf ? 'raf' : 'mech') : 'foot'),
    radio: () => { if (hasRadio(P.car) || passRadio()) radio.toggle(); },
    zoom: (d) => { const f = Math.exp(d * 0.16); if (photo.on) photo.dist = clamp(photo.dist * f, 1.5, 14); else if (P.car) { camState.zoom *= f; if (camState.zoom > 2.2) camState.zoom = 0.6; } else if (GM.scoped) camS.scopeF = clamp(camS.scopeF * f, 4, 30); },
    look: (x, y) => {
      if (freeCam) { freeCam.yaw -= x; freeCam.pitch = clamp(freeCam.pitch + y, -1.5, 1.5); }
      else if (P.car || P.pass) { camState.oy -= x; camState.op = clamp(camState.op + y * 0.8, -2.2, 1.1); camState.idle = 0; }
      else { const a = GM.scoped ? camS.scopeF / 62 : P.aim ? 0.5 : 1; camS.yaw -= x * a; camS.pitch = clamp(camS.pitch + y * a, -1.55, 1.55); }
    },
  });
  const rum = GM.rum = new Rumble(GM, { audio, arms, shake: () => camS.shake }); // コントローラーの振動
  const kb = GM.kb = new Keybind(GM, ui, () => (photo.on ? 'photo' : freeCam ? 'free' : P.pass ? 'pass' : P.car ? 'car' : P.mech ? (P.mech.isRaf ? 'raf' : 'mech') : 'foot')); // キーボードの割り当て
  ui.relabel = () => { photo.keysText(pad); ui._pt = ui._ht = undefined; helpV = undefined; };
  addEventListener('keydown', (e) => {
    if (!started || !visible) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.code === 'Escape' && ui.isOpen) { ui.close(); return; }
    if ((e.code === 'Tab' || e.code === 'KeyM') && !e.repeat) { if (ui.isOpen) ui.close(); else { unlock(); ui.openPhone('map'); } return; }
    if (e.code === 'KeyT' && !e.repeat && net.voice.on) { net.voice.setMute(!net.voice.muted); GM.toast(net.voice.muted ? 'マイクをミュートした' : 'マイクを入れた', 1.5); return; } // ボイスチャット
    if (GM.paused) return;
    const code = kb.down(e.code); if (code !== e.code) e.preventDefault(); if (!code) return; // ここから先は元のキー名
    if (code === 'KeyB' && !e.repeat && (hasRadio(P.car) || passRadio())) { radio.toggle(); return; } // ラジオ オン・オフ（助手席では聞く・聞かない）
    if (code === 'KeyQ' && !e.repeat && canWheel()) wheel.press(-1); // 武器ホイール: 長押しで開く、短く押すと前の武器
    if (code === 'KeyG' && !e.repeat && canWheel()) { wheel.release(true); actW.press(1); } // 動作: 長押しで開く、短く押すと前に使った動作
    if (!e.repeat) pressed.add(code);
    keys.add(code);
  });
  addEventListener('keyup', (e) => { const code = kb.up(e.code); if (!code) return; keys.delete(code); if (code === 'KeyQ') wheel.release(!canWheel()); if (code === 'KeyG') actW.release(!canWheel()); });
  addEventListener('blur', () => { wheel.release(true); actW.release(true); keys.clear(); kb.held.clear(); ms.l = ms.r = false; });
  // マウスを固定する。Windows の Chrome は固定中にたまに飛んだ移動量（数百 px）を出して視点が急に別の向きへ飛ぶので、
  // OS の加速を通さない生の移動量（unadjustedMovement）で固定する。使えないブラウザはふつうに固定
  const plainLock = () => { try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 使えない */ } };
  const lockPointer = () => {
    if (touch || !started) return;
    try { const r = cv.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) r.catch((e) => { if (e && e.name === 'NotSupportedError') plainLock(); }); } catch (e) { plainLock(); }
  };
  const unlock = () => { if (document.pointerLockElement) document.exitPointerLock(); };
  GM.lockPointer = lockPointer;
  let lockT = 0, mAvg = 0; // 固定した時刻・ふだんの 1 回の移動量
  document.addEventListener('pointerlockchange', () => {
    GM.mouseLocked = document.pointerLockElement === cv; lockT = performance.now();
    if (!GM.mouseLocked && started && !GM.paused && !ui.isOpen) ui.pause();
  });
  cv.addEventListener('mousedown', (e) => {
    if (!started || GM.paused) return;
    if (!GM.mouseLocked && !touch) { lockPointer(); return; }
    if (e.button === 0) ms.l = true; if (e.button === 2) ms.r = true;
  });
  addEventListener('mouseup', (e) => { if (e.button === 0) ms.l = false; if (e.button === 2) ms.r = false; });
  box.addEventListener('contextmenu', (e) => e.preventDefault());
  // iOS: 連続タップ・ピンチで画面が拡大されないようにする（2 回目のタップは自分で click を出す）
  let lastTouchEnd = 0; const extra = new Set(); // extra: ほかの指を置いたまま触れた指（ブラウザは click を出さない）
  const extraEnd = (e) => { let hit = false; for (const t of e.changedTouches) if (extra.delete(t.identifier)) hit = true; return hit; };
  box.addEventListener('touchcancel', extraEnd);
  box.addEventListener('touchend', (e) => {
    const now = performance.now(), t = e.changedTouches[0];
    if (extraEnd(e)) { // スティックを倒したまま「スマホ」「全画面」などを押した
      if (e.cancelable) e.preventDefault();
      const b = e.target.closest && e.target.closest('button, [data-tab], input'), o = document.elementFromPoint(t.clientX, t.clientY);
      if (b && o && b.contains(o)) b.click();
    } else if (now - lastTouchEnd < 350 && e.cancelable) { // cancelable でない = スクロールの終わり
      e.preventDefault();
      const b = e.target.closest && e.target.closest('button, [data-tab], input');
      if (b && b.closest('.oc-panel, .g3d-ov, .oc-phone-btn, .g3d-fs')) b.click();
    }
    lastTouchEnd = now;
  }, { passive: false });
  box.addEventListener('touchstart', (e) => { if (e.touches.length > 1 && !e.target.closest('.oc-touch')) { e.preventDefault(); for (const t of e.changedTouches) extra.add(t.identifier); } }, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) box.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  addEventListener('mousemove', (e) => {
    if (!GM.mouseLocked || GM.paused) return;
    // 飛んだ値を捨てる: 固定した直後 0.1 秒と、ふだんよりけた外れに大きい 1 回（本当に速く振っても 1 回は 200 前後まで）
    const mx = e.movementX || 0, my = e.movementY || 0, m = Math.hypot(mx, my);
    if (performance.now() - lockT < 100) return;
    if (m > 300 && m > mAvg * 5 + 80) return;
    mAvg += (m - mAvg) * 0.2;
    if (wheel.open) { wheel.move(mx, my); return; }
    if (actW.open) { actW.move(mx, my); return; }
    const k = 0.0022 * CS.opt.sens;
    if (freeCam) { freeCam.yaw -= mx * k; freeCam.pitch = clamp(freeCam.pitch + my * k, -1.5, 1.5); }
    else if (P.car || P.pass) { camState.oy -= mx * k; camState.op = clamp(camState.op + my * k * 0.8, -2.2, 1.1); camState.idle = 0; }
    else { const a = GM.scoped ? camS.scopeF / 62 : P.aim ? 0.6 : 1; camS.yaw -= mx * k * a; camS.pitch = clamp(camS.pitch + my * k * a, -1.55, 1.55); } // 真上・真下まで（89°）
  });
  cv.addEventListener('wheel', (e) => {
    if (!started || GM.paused) return;
    e.preventDefault();
    if (photo.on) { photo.zoom(e.deltaY); return; }
    if (P.car) camState.zoom = clamp(camState.zoom * (e.deltaY > 0 ? 1.08 : 1 / 1.08), 0.6, 2.2);
    else if (GM.scoped) camS.scopeF = clamp(camS.scopeF * (e.deltaY > 0 ? 1.15 : 1 / 1.15), 4, 30); // スコープの倍率
    else if (wheel.open) wheel.step(e.deltaY > 0 ? 1 : -1);
    else if (actW.open) actW.step(e.deltaY > 0 ? 1 : -1);
    else cycleWeapon(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  // タッチ
  let stick = null, exitT = -1;
  const EXIT_HOLD = 0.5; // 秒
  if (touch) {
    const T = $('#touch', box);
    stick = G3.stick($('#zone', box), box);
    const look = $('#look', box);
    let lid = null, lx = 0, ly = 0;
    look.addEventListener('pointerdown', (e) => { lid = e.pointerId; lx = e.clientX; ly = e.clientY; look.setPointerCapture(e.pointerId); });
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== lid) return;
      const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY; lookBy(dx, dy);
    });
    const lookBy = (dx, dy) => {
      const k = 0.0055 * CS.opt.sens;
      if (freeCam) { freeCam.yaw -= dx * k; freeCam.pitch = clamp(freeCam.pitch + dy * k * 0.8, -1.5, 1.5); }
      else if (P.car || P.pass) { camState.oy -= dx * k; camState.op = clamp(camState.op + dy * k * 0.7, -2.2, 1.1); camState.idle = 0; }
      else { const a = GM.scoped ? camS.scopeF / 62 : 1; camS.yaw -= dx * k * a; camS.pitch = clamp(camS.pitch + dy * k * 0.8 * a, -1.55, 1.55); }
    };
    const endL = (e) => { if (e.pointerId === lid) lid = null; };
    look.addEventListener('pointerup', endL); look.addEventListener('pointercancel', endL);
    for (const b of T.querySelectorAll('[data-b]')) {
      const k = b.dataset.b;
      tb[k] = G3.hold(b, () => {
        if (k === 'fire') P.tapFire = !P.car && !P.mech; // 短く押しても必ず 1 発（重くて 1 コマの間に離しても撃つ）
        else if (k === 'enter') { if (P.car || P.mech || P.pass) exitT = 0; else pressed.add('KeyF'); } // 降りるのは長押し（誤って触れても降りない）
        else if (k === 'jump') pressed.add('Space');
        else if (k === 'wpn') { if (P.mech) pressed.add('KeyE'); else if (canWheel()) { const r = b.getBoundingClientRect(), o = box.getBoundingClientRect(); wheel.press(1, r.left - o.left + r.width / 2, r.top - o.top + r.height / 2); } }
        else if (k === 'emo') { if (canWheel()) { const r = b.getBoundingClientRect(), o = box.getBoundingClientRect(); actW.press(1, r.left - o.left + r.width / 2, r.top - o.top + r.height / 2); } }
        else if (k === 'flip') tb.flipN = (tb.flipN || 0) + 1;
        else if (k === 'act') pressed.add('KeyE');
        else if (k === 'cam') pressed.add('KeyV');
        else if (k === 'maxm') pressed.add('KeyR');
        else if (k === 'morph') pressed.add('KeyX');
        else if (k === 'aim') P.touchAim = !P.touchAim;
        else if (k === 'radio') radio.toggle();
      });
    }
    for (const bk of ['fire', 'aim', 'jump', 'down', 'wpn', 'vul', 'maxm', 'morph']) { // モビルスーツ: ボタンを押したまま指をすべらせると、視点も動く（撃ちながら狙える）
      const b = T.querySelector(`[data-b="${bk}"]`); let id = null, x = 0, y = 0, go = false;
      b.addEventListener('pointerdown', (e) => { id = e.pointerId; x = e.clientX; y = e.clientY; go = false; });
      b.addEventListener('pointermove', (e) => { if (e.pointerId !== id || !P.mech) return; const dx = e.clientX - x, dy = e.clientY - y; if (!go && Math.hypot(dx, dy) < 7) return; x = e.clientX; y = e.clientY; if (go) lookBy(dx, dy); go = true; });
      for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, (e) => { if (e.pointerId === id) id = null; });
    }
    for (const [bk, wheel] of [['wpn', GM.wheel], ['emo', actW]]) { // 武器・動作のボタン: 押したままの指をスティックのように倒して選ぶ
      const b = T.querySelector(`[data-b="${bk}"]`); let id = null, x = 0, y = 0;
      b.addEventListener('pointerdown', (e) => { id = e.pointerId; x = e.clientX; y = e.clientY; try { b.setPointerCapture(id); } catch { /* もう離れた */ } });
      b.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; wheel.move(e.clientX - x, e.clientY - y); x = e.clientX; y = e.clientY; });
      for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, (e) => { if (e.pointerId === id) { id = null; wheel.release(ev === 'pointercancel' || !canWheel()); } });
    }
    // 操作の部品に触れた = 画面は見えていて、上に何も重なっていない。それでも「止まっている」扱いなら解く
    T.addEventListener('pointerdown', () => {
      if (!started || document.hidden) return;
      visible = true; for (const w of [...pauseWhy]) if (!(w === 'panel' && ui.isOpen) && !(w === 'book' && GM._book)) GM.setPaused(false, w);
      if (P.freeze && !(places.job && places.job.stage === -1)) P.freeze = 0;
    }, true);
    tb.btns = T.querySelector('.oc-tb'); tb.root = T;
    tb.exit = (dt) => {
      const b = tb.enterEl || (tb.enterEl = T.querySelector('[data-b="enter"]')), riding = !!(P.car || P.mech || P.pass);
      b.classList.toggle('hold', riding);
      if (exitT >= 0) {
        if (!riding) exitT = -1;
        else if (!tb.enter.on) { exitT = -1; ui.toast('降りるときは「降りる」を長押し', 1.6); }
        else if ((exitT += dt) >= EXIT_HOLD) { exitT = -1; pressed.add('KeyF'); }
      }
      const v = exitT > 0 ? Math.min(1, exitT / EXIT_HOLD) : 0; if (tb.exitV !== v) { tb.exitV = v; b.style.setProperty('--h', v); }
    };
  }
  $('#fs', box).addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.requestFullscreen) box.requestFullscreen().catch(() => box.classList.toggle('g3d-max'));
    else box.classList.toggle('g3d-max');
  });
  const k = (...c) => c.some((x) => keys.has(x) || pad.keys.has(x));
  const tch = () => touch && !pad.on; // スマホでもコントローラーを使っている間は、キーと同じ読み方をする

  function canWheel() { return !photo.on && !P.car && !P.mech && !P.pass && !P.dead && !P.busted && !freeCam && !GM.paused; }
  function cycleWeapon(dir) {
    const own = WEAPON_ORDER.filter((w) => w === 'fist' || w in CS.guns);
    let i = own.indexOf(P.weapon);
    i = (i + dir + own.length) % own.length;
    setWeapon(own[i]);
  }
  function setWeapon(w) {
    if (w !== 'fist' && !(w in CS.guns)) { if (!WEAPONS[w].secret) ui.toast(`${WEAPONS[w].name} は持っていない（ガンショップで買える）`, 2); return; }
    if (P.weapon === w) return;
    P.weapon = w; P.reloadT = 0;
    if (w !== 'fist' && P.clip[w] === undefined) P.clip[w] = Math.min(WEAPONS[w].mag, CS.guns[w]);
  }

  // ---------------------------------------------------------------- カメラ
  const camS = { yaw: 0, pitch: 0.18, init: false, shake: 0, fov: 62, aimK: 0, recoil: 0, y: 0, scopeF: 14 };
  GM.scoped = false;
  let rideView = 0; // 電車・旅客機: 0 = 中から、1 = 外から（視点切り替え）
  const camState = { mode: 0, yaw: 0, oy: 0, op: 0, idle: 9, zoom: 1, init: false, y: 0 };
  const _f = new V(), _l = new V(), _d = new V(), _p = new V(), _r = new V();
  const _qy = new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), Math.PI), _qc = new THREE.Quaternion();
  function angDamp(a, b, rate, dt) { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * (1 - Math.exp(-rate * dt)); }
  function footCamera(dt) {
    if (photo.on) { GM.scoped = false; camS.y = P.pos.y; return photo.camera(camera, camS, dt); }
    // 電車・旅客機に乗っていて外からの視点: 車両・機体のまわりを回る
    const rv = rideView && (rail.ride || airways.ride) ? (rail.ride ? rail.camTarget() : airways.camTarget()) : null;
    if (rv && rv.cam) { camS.y = P.pos.y; camera.position.set(rv.cam.x, rv.cam.y, rv.cam.z); camera.lookAt(rv.x, rv.y, rv.z); return 62; } // 地下鉄（トンネルの中）
    if (rv) {
      const pitch = clamp(camS.pitch, -0.6, 1.3), yaw = camS.yaw;
      const c = _l.set(rv.x, rv.y, rv.z);
      _d.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      _p.copy(c).addScaledVector(_d, -rv.dist);
      const t = chunks.segmentHit(c.x, c.y, c.z, _p.x, _p.y, _p.z);
      if (t < 1) _p.lerpVectors(c, _p, Math.max(0.1, t - 0.5 / rv.dist));
      const gh = Math.max(heightAt(_p.x, _p.z), SEA_Y) + 1.0;
      if (_p.y < gh) _p.y = gh;
      camS.y = P.pos.y;
      camera.position.copy(_p);
      camera.lookAt(c);
      return 62;
    }
    const aimK = (camS.aimK = damp(camS.aimK, P.aim ? 1 : 0, 12, dt));
    if (!camS.init) { camS.init = true; camS.y = P.pos.y; }
    camS.y = damp(camS.y, P.pos.y, 14, dt);
    // スナイパーライフル: 構えるとスコープ（目の位置から・倍率はホイール）
    GM.scoped = P.aim && !!WEAPONS[P.weapon].scope && aimK > 0.55 && !P.dead;
    if (GM.scoped) {
      const pitch = clamp(camS.pitch - camS.recoil, -1.55, 1.55), yaw = camS.yaw; // 反動で真上を越えると視線が裏返る
      _d.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      const eye = _l.set(P.pos.x, camS.y + 1.62 - (P.crouch ? 0.42 : 0), P.pos.z).addScaledVector(_d, 0.25);
      camera.position.copy(eye);
      camera.lookAt(eye.x + _d.x * 20, eye.y + _d.y * 20, eye.z + _d.z * 20);
      camS.fov = camS.scopeF; // 寄せる動きはスコープの中では見せない
      return camS.scopeF;
    }
    const lie = P.person.lie;
    const yaw = camS.yaw, pitch = clamp(camS.pitch - camS.recoil, -1.55, 1.55), pp = Math.max(pitch, -0.85); // 反動で真上を越えると視線が裏返って後ろへ撃つ
    const head = _l.set(P.pos.x, camS.y + 1.58 - (P.crouch ? 0.42 : 0) - lie * 1.0, P.pos.z);
    _d.set(Math.sin(yaw) * Math.cos(pp), -Math.sin(pp), Math.cos(yaw) * Math.cos(pp));
    _r.set(-Math.cos(yaw), 0, Math.sin(yaw));
    const dist = lerp(3.4, 1.45, aimK) + lie * 1.5 + (P.dead ? 2.5 : 0);
    const side = lerp(0.42, 0.62, aimK);
    const pivot = _f.copy(head).addScaledVector(_r, side);
    _p.copy(pivot).addScaledVector(_d, -dist);
    const t = chunks.segmentHit(head.x, head.y, head.z, _p.x, _p.y, _p.z);
    if (t < 1) _p.lerpVectors(head, _p, Math.max(0.05, t - 0.25 / dist));
    if (!rail.clampCam(_p, head) && !airways.clampCam(_p)) {
      sinkCam(P.swim && P.waterK !== 5 && head.y < P.waterY - 0.25, P.waterY ?? -1e9, dt, 0.35);
      // 水面すれすれだと、画面の半分だけ水の中になって外が見えてしまう: 上か下のどちらかへ寄せる
      if (P.swim) { const cq = waterAt(_p.x, _p.z); if (cq && Math.abs(_p.y - cq.level + 0.05) < 0.27) _p.y = cq.level + (_p.y > cq.level - 0.12 ? 0.22 : -0.32); }
      const gh = heightAt(_p.x, _p.z) + 0.3;
      if (_p.y < gh) _p.y = gh;
    }
    camera.position.copy(_p);
    _d.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)); // 見る向きは本当の角度（真上まで）
    camera.lookAt(pivot.x + _d.x * 20, pivot.y + _d.y * 20, pivot.z + _d.z * 20);
    return 62 - aimK * 16;
  }
  // ラフレシア: 機体の上ごしに見る大きなカメラ。コックピット視点は緑のガラスの中から
  function rafCamera(m, dt) {
    const yaw = camS.yaw, pitch = camS.pitch;
    _d.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    if (m.view) {
      m.seat(_p, true); camera.position.copy(_p);
      camera.lookAt(_p.x + _d.x * 20, _p.y + _d.y * 20, _p.z + _d.z * 20);
      return 74;
    }
    if (!camS.init) { camS.init = true; camS.y = m.pos.y; }
    camS.y = damp(camS.y, m.pos.y, 10, dt);
    const pp = Math.max(pitch, -0.5), piv = _f.set(m.pos.x, camS.y + 42, m.pos.z), dist = 50;
    _r.set(Math.sin(yaw) * Math.cos(pp), -Math.sin(pp), Math.cos(yaw) * Math.cos(pp));
    _p.copy(piv).addScaledVector(_r, -dist);
    const t = chunks.segmentHit(piv.x, piv.y, piv.z, _p.x, _p.y, _p.z);
    if (t < 1) _p.lerpVectors(piv, _p, Math.max(0.25, t - 0.03));
    const gh = heightAt(_p.x, _p.z) + 1; if (_p.y < gh) _p.y = gh;
    camera.position.copy(_p);
    camera.lookAt(_p.x + _d.x * 20, _p.y + _d.y * 20, _p.z + _d.z * 20);
    return 66;
  }
  // モビルスーツを前から見る: 操作と撃つ向きは後ろからのときと同じで、カメラだけ正面へまわる
  function mechFrontCam(m, dt) {
    if (!camS.init) { camS.init = true; camS.y = m.pos.y; }
    camS.y = damp(camS.y, m.pos.y, m.isF91 || m.isMs ? 14 : 8, dt);
    const yaw = camS.yaw, p0 = clamp(camS.pitch, -0.35, 1.2), dist = m.isRaf ? 68 : m.isMs ? Math.max(27, m.height * 1.6) * (1 + 0.35 * (m.tfK || 0)) : 27;
    _l.set(m.pos.x, camS.y + (m.isRaf ? 22 : m.isF91 ? 8.5 : m.isMs ? m.height * 0.56 : 10), m.pos.z);
    const at = (pp) => { _p.set(_l.x + Math.sin(yaw) * Math.cos(pp) * dist, _l.y + Math.sin(pp) * dist, _l.z + Math.cos(yaw) * Math.cos(pp) * dist); return chunks.segmentHit(_l.x, _l.y, _l.z, _p.x, _p.y, _p.z); };
    // 目の前に建物があると寄りすぎるので、上へ逃げて見下ろす
    let up = 0; while (up < 1.2 && p0 + up < 1.35 && at(p0 + up) < 0.85) up += 0.2;
    camS.fup = damp(camS.fup || 0, up, 5, dt);
    const t = at(Math.min(1.4, p0 + camS.fup));
    if (t < 1) _p.lerpVectors(_l, _p, Math.max(0.3, t - 1 / dist));
    const gh = heightAt(_p.x, _p.z) + 1; if (_p.y < gh) _p.y = gh;
    camera.position.copy(_p); camera.lookAt(_l);
    return m.isRaf ? 66 : 60;
  }
  // ジムに乗っているとき: 肩ごしの高いカメラ（右クリックで寄る）
  // 照準（画面の中心）が機体に隠れないよう、カメラを横へずらす幅（m）。機体の右半分の幅＋ゆとり
  const CAM_SIDE = { gm: 5.2, dom: 6.4, f91: 5.7, acguy: 5.4, gouf: 7, god: 6.1, sinanju: 8.1, nu: 6.7, fau: 8.6, xi: 12.4, zeta: 5.4, bigzam: 29, psycho: 14 };
  function mechCamera(dt) {
    const m = P.mech;
    if (camS.front) return mechFrontCam(m, dt);
    if (m.isRaf) return rafCamera(m, dt);
    const aimK = (camS.aimK = damp(camS.aimK, ms.r || (touch && P.touchAim) ? 1 : 0, 8, dt));
    if (!camS.init) { camS.init = true; camS.y = m.pos.y; }
    camS.y = damp(camS.y, m.pos.y, m.isF91 || m.isMs ? 14 : 7, dt);
    const yaw = camS.yaw, pitch = camS.pitch, pp = Math.max(pitch, -0.6);
    const head = _l.set(m.pos.x, camS.y + (m.isF91 ? 13.5 : m.isMs ? m.height * 0.87 : 15.5), m.pos.z);
    _d.set(Math.sin(yaw) * Math.cos(pp), -Math.sin(pp), Math.cos(yaw) * Math.cos(pp));
    _r.set(-Math.cos(yaw), 0, Math.sin(yaw));
    const mz = m.isMs ? Math.max(1, m.height / 17) : 1, wk = m.tfK || 0, dist = lerp(30, 17, aimK) * mz * (1 + 0.1 * wk), wide = CAM_SIDE[mechKey(m)] || 5.2;
    // 縦長の画面では横へずらすと機体がはみ出すので、頭の上から見る。変形した機体も、翼の間（頭の上）から見る
    const over = camera.aspect < 1.05 ? 1 : wk, H = m.height || 17.8; let side = Math.max(wide * (1 + (mechKey(m) === 'sinanju' ? 0.55 : 0.3) * aimK), lerp(4, 8, aimK) * mz) * (1 - over); // 構えると腕と銃が内側へ出る
    head.y += over * H * (mechKey(m) === 'fau' ? 0.75 : 0.48) + (mechKey(m) === 'sinanju' ? 3.5 * aimK : 0); // シナンジュは銃が長い
    if (side > 0.1) { const w = chunks.segmentHit(head.x, head.y, head.z, head.x + _r.x * (side + 1), head.y, head.z + _r.z * (side + 1)); if (w < 1) side = Math.max(0, w * (side + 1) - 1); } // 横に建物があるときは、めりこまない所まで
    const pivot = _f.copy(head).addScaledVector(_r, side);
    _p.copy(pivot).addScaledVector(_d, -dist);
    const t = chunks.segmentHit(pivot.x, pivot.y, pivot.z, _p.x, _p.y, _p.z);
    if (t < 1) _p.lerpVectors(pivot, _p, Math.max(0.2, t - 1 / dist));
    sinkCam(m.swimming && m.pos.y + (m.height || 17) < m.wLvl, m.wLvl ?? -1e9, dt, 2);
    const gh = heightAt(_p.x, _p.z) + 1;
    if (_p.y < gh) _p.y = gh;
    camera.position.copy(_p);
    _d.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(pivot.x + _d.x * 20, pivot.y + _d.y * 20, pivot.z + _d.z * 20);
    return 64 - aimK * 14 + wk * clamp(m.speed / 230, 0, 1) * 12;
  }
  function carCamera(dt) {
    const car = P.car || GM.passCar(), g = car.spec.geo, grp = car.model.group, q = grp.quaternion;
    _f.set(0, 0, 1).applyQuaternion(q);
    let fov = 60 + clamp(car.speed * 0.22, 0, 16);
    if (camState.mode === 3) {
      _p.set(0, g.yCowl + 0.42, g.zB + 0.08).applyQuaternion(q).add(grp.position);
      camera.position.copy(_p);
      _qc.copy(q).multiply(_qy);
      if (k('KeyC')) _qc.multiply(_qy);
      camera.quaternion.copy(_qc);
      fov = 72 + clamp(car.speed * 0.15, 0, 12);
    } else {
      let hd = Math.atan2(_f.x, _f.z);
      const v = car.body.v;
      if (car.speed > 4 && car.vf > 0) { const vh = Math.atan2(v.x, v.z); let d = vh - hd; d = Math.atan2(Math.sin(d), Math.cos(d)); hd += d * 0.35; }
      if (!camState.init) { camState.yaw = hd; camState.init = true; camState.y = grp.position.y; }
      camState.yaw = angDamp(camState.yaw, hd, car.speed > 2 ? 5 : 2.5, dt);
      camState.idle += dt;
      // 上を見ている間（狙うとき）は視点を後ろへ戻さない
      if (camState.idle > 1.6 && !car.spec.tank && camState.op > -0.35) { camState.oy = angDamp(camState.oy, 0, 2.2, dt); camState.op = damp(camState.op, 0, 2.2, dt); }
      const front = camState.mode === 4, base = camState.yaw + camState.oy, yaw = base + (front !== k('KeyC') ? Math.PI : 0); // C: 反対側から見る
      const nearM = camState.mode === 1, highM = camState.mode === 2;
      const dist = (g.L * 0.62 + (highM ? 10.5 : nearM ? 2.4 : 4.3) + (car.glider ? 2.4 : 0)) * camState.zoom;
      const h = g.truck ? g.boxH : g.roofH;
      const jp = car.jet && !front && camState.idle > 1 ? Math.asin(clamp(_f.y, -1, 1)) * 0.85 : 0; // 戦闘機: 機首を上げ下げするとカメラも
      camState.jp = damp(camState.jp || 0, jp, 4, dt);
      const pitch = clamp((highM ? 0.62 : nearM ? 0.2 : 0.23) + camState.op - camState.jp, -1.55, 1.25), pp = Math.max(pitch, -0.3);
      camState.y = damp(camState.y, grp.position.y, 9, dt);
      _l.set(grp.position.x, camState.y + h * 0.75 + 0.75, grp.position.z);
      _d.set(Math.sin(yaw) * Math.cos(pp), -Math.sin(pp), Math.cos(yaw) * Math.cos(pp));
      _p.copy(_l).addScaledVector(_d, -dist);
      const t = chunks.segmentHit(_l.x, _l.y, _l.z, _p.x, _p.y, _p.z);
      if (t < 1) _p.lerpVectors(_l, _p, Math.max(0.06, t - 0.3 / dist));
      const gh = heightAt(_p.x, _p.z) + 0.45;
      if (_p.y < gh) _p.y = gh;
      camera.position.copy(_p);
      const ahead = (highM ? 6 : 4) * Math.min(1, camState.zoom);
      let tx = _l.x + Math.sin(yaw) * ahead, ty = _l.y - 0.1 + Math.tan(camState.jp || 0) * ahead, tz = _l.z + Math.cos(yaw) * ahead;
      // 上を見る: 見る先を車の前から「カメラから本当の角度の方向」へ移す（真上まで）
      const upK = smooth(-0.05, -0.6, pitch);
      if (upK > 0) {
        _d.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
        tx = lerp(tx, _p.x + _d.x * 30, upK); ty = lerp(ty, _p.y + _d.y * 30, upK); tz = lerp(tz, _p.z + _d.z * 30, upK);
      }
      camera.lookAt(tx, ty, tz);
      // 降りたときの向きを合わせておく
      camS.yaw = front ? base : yaw;
    }
    return fov;
  }
  const frontView = () => P.mech ? !!camS.front : !!(P.car || GM.passCar()) && camState.mode === 4;
  // 水の中にいる間は、カメラも水面の下へ（水の上に残ると、沈んだ自分が見えない）
  function sinkCam(on, lvl, dt, gap) {
    camS.sink = damp(camS.sink || 0, on ? 1 : 0, 7, dt);
    if (camS.sink > 0.02 && lvl > -1e8 && _p.y > lvl - gap) _p.y = lerp(_p.y, lvl - gap, camS.sink);
  }
  // 水の中: カメラが水面より下なら、青くかすませて空を隠し、水面を下から見た面を出す
  let under = null, wetK = false;
  function underwater() {
    const c = camera.position, w = waterAt(c.x, c.z), lvl = w ? w.level : 0, wet = !!w && c.y < lvl - 0.05 && c.y > heightAt(c.x, c.z) - 2 && !GM.inside;
    cine.wet = wet;
    if (wet !== wetK) { wetK = wet; sky.visible = !wet; scene.background = wet ? new THREE.Color() : null; if (!wet && under) under.mesh.visible = false; }
    if (!wet) return;
    if (!under) under = new WaterUnder(scene, sea.uTime);
    const deep = clamp((lvl - c.y) / 45, 0, 1), day = Math.max(w.kind === 5 ? 0.4 : 0, 0.05 + GM.day * 0.95), far = lerp(105, 80, deep);
    scene.fog.color.setRGB(lerp(0.03, 0.008, deep) * day, lerp(0.24, 0.11, deep) * day, lerp(0.32, 0.19, deep) * day);
    scene.fog.near = 1; scene.fog.far = far; FOGU.uFarCap.value = 1; MSFOG.uMsK.value = 1;
    cine.airK = 0; // 空気のかすみは水の中には足さない
    scene.background.copy(scene.fog.color); sun.intensity *= lerp(0.55, 0.25, deep); sun.color.multiply(_c1.setRGB(0.28, 0.85, 1)); hemi.intensity *= 0.6; hemi.color.multiply(_c1); hemi.groundColor.multiply(_c1); // 赤い光は水に吸われる
    under.show(c, lvl, scene.fog.color, day, far);
  }
  function updateCamera(dt) {
    let fov = P.car || GM.passCar() ? carCamera(dt) : P.mech ? mechCamera(dt) : footCamera(dt);
    camS.recoil = damp(camS.recoil, 0, 10, dt);
    camS.shake = Math.max(0, camS.shake - dt * 2.2);
    const sh = camS.shake * camS.shake * 0.18 + (P.car ? clamp((P.car.speed - 30) / 60, 0, 1) * 0.012 : 0);
    if (sh > 0) { camera.position.x += (Math.random() - 0.5) * sh; camera.position.y += (Math.random() - 0.5) * sh; camera.position.z += (Math.random() - 0.5) * sh; }
    if (freeCam) fov = flyCam(dt);
    camS.fov = damp(camS.fov, fov, 6, dt);
    if (Math.abs(camera.fov - camS.fov) > 0.01) { camera.fov = camS.fov; camera.updateProjectionMatrix(); }
    sky.position.copy(camera.position);
    camera.getWorldDirection(GM.aimRay.d); GM.aimRay.o.copy(camera.position);
    // 前からの視点: カメラの向きは後ろ向きなので、ねらう向きは機体の正面から作る
    if (!freeCam && frontView()) {
      const m = P.mech, a = camS.yaw, q = m ? camS.pitch : 0.15 + camState.op, b = m ? m.pos : (P.car || GM.passCar()).body.pos;
      GM.aimRay.d.set(Math.sin(a) * Math.cos(q), -Math.sin(q), Math.cos(a) * Math.cos(q));
      GM.aimRay.o.set(b.x, b.y + (m ? m.isRaf ? 34 : m.isF91 ? 13.5 : m.isMs ? m.height * 0.87 : 15.5 : 1.5), b.z);
    }
  }

  // フリーカメラ（チート FURIIKAMERA）: 自分はその場で止まり、カメラだけ飛ぶ。街を読みこんでいる範囲の中だけ
  let freeCam = null;
  function flyCam(dt) {
    const F = freeCam, yaw = F.yaw, pitch = F.pitch;
    _d.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    _r.set(-Math.cos(yaw), 0, Math.sin(yaw));
    let fw = 0, rt = 0, up = 0, fast = false;
    if (tch()) {
      if (stick) { fw = stick.y; rt = stick.x; fast = Math.hypot(stick.x, stick.y) > 0.92; }
      if (tb.gas && tb.gas.on) fw = 1; if (tb.brake && tb.brake.on) fw = -1;
      if (tb.dr && tb.dr.on) rt = 1; if (tb.dl && tb.dl.on) rt = -1;
    } else {
      fw = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0);
      rt = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
      up = (k('Space', 'KeyE') ? 1 : 0) - (k('KeyQ', 'ControlLeft') ? 1 : 0);
      fast = k('ShiftLeft', 'ShiftRight');
      if (pad.mag) { fw = pad.y; rt = pad.x; }
    }
    const sp = fast ? 70 : 16;
    F.pos.addScaledVector(_d, fw * sp * dt).addScaledVector(_r, rt * sp * dt);
    F.pos.y += up * sp * dt;
    // 当たり判定なし（壁も地面もすりぬける）。読みこんでいる街の外へだけは出ない
    const fp = GM.focusPos(), R = Q.radius * 0.8, dx = F.pos.x - fp.x, dz = F.pos.z - fp.z, dl = Math.hypot(dx, dz);
    if (dl > R) { F.pos.x = fp.x + dx / dl * R; F.pos.z = fp.z + dz / dl * R; }
    F.pos.y = clamp(F.pos.y, fp.y - 200, fp.y + 600);
    camera.position.copy(F.pos);
    camera.lookAt(F.pos.x + _d.x * 20, F.pos.y + _d.y * 20, F.pos.z + _d.z * 20);
    return 62;
  }

  // ---------------------------------------------------------------- 歩くプレイヤー
  const _m = new V(), _cd = new V();
  function updateFoot(dt, cars) {
    const ps = P.person;
    P.inv = Math.max(0, P.inv - dt);
    P.lastHurt += dt;
    // 体力は半分まで少しずつ戻る
    if (P.lastHurt > 6 && P.hp < P.maxHp * 0.5 && !P.dead) P.hp = Math.min(P.maxHp * 0.5, P.hp + dt * 2);
    let mx = 0, mz = 0, mag = 0, run = false;
    const can = !P.dead && P.ragT <= 0 && !P.freeze;
    if (can) {
      if (pad.mag) { mx = pad.x; mz = pad.y; mag = pad.mag; run = mag > 0.92; }
      else if (tch() && stick) { mx = stick.x; mz = stick.y; mag = Math.min(1, Math.hypot(mx, mz)); run = mag > 0.92; }
      else { mz = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0); mx = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0); mag = mx || mz ? 1 : 0; run = k('ShiftLeft', 'ShiftRight'); }
      if (pressed.has('KeyC')) P.crouch = !P.crouch;
    }
    const cy = camS.yaw;
    let dx = Math.sin(cy) * mz + -Math.cos(cy) * mx, dz = Math.cos(cy) * mz + Math.sin(cy) * mx;
    const dl = Math.hypot(dx, dz); if (dl > 0) { dx /= dl; dz /= dl; }
    // 電車の中
    const rideSys = rail.ride ? rail : airways.ride ? airways : null; // 電車・旅客機の中
    if (rideSys && pressed.has('KeyV')) { rideView = rideView ? 0 : 1; ui.toast(rideView ? '視点: 外から' : '視点: 中から', 1.2); }
    if (rideSys && rideSys.rideStep(dt, dx, dz, can ? mag : 0, run, can && pressed.has('KeyE'), can && (pressed.has('Space') || !!(touch && tb.jump && tb.jump.on)))) {
      P.swim = false; P.crouch = false;
      // 車内で倒されたとき: 立ったまま少しよろけるだけ。ここで時間を減らさないと、動けないまま降りられなくなる
      if (P.ragT > 0 && !P.dead) { P.ragT = Math.min(P.ragT, 0.8) - dt; if (P.ragT <= 0) { P.ragT = 0; P.inv = Math.max(P.inv, 1.2); } }
      P.upT = 0;
      const r = rideSys.ride;
      ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw;
      ps.sit = r.sit ? 1 : 0; ps.lie = 0; ps.air = 0; ps.crouch = 0;
      ps.speed = r.sit ? 0 : (run ? 3.4 : 1.9) * mag;
      const W = WEAPONS[P.weapon]; ps.gun = W.gun || 0;
      ps.aim = damp(ps.aim, (P.aim || P.aimT > 0) && !W.melee && !r.sit ? 1 : 0, 14, dt);
      ps.aimPitch = clamp(camS.pitch * 0.9, -1.4, 1.4);
      stepAnim(ps, dt);
      foot.speed = 0;
      return;
    }
    // よじ登り中: 決まった道すじで段の上へ（物理は止める）
    if (P.climb) { if (P.climb.lift ? liftStep(dt) : P.climb.lad ? ladderStep(dt, mz, mag, run) : climbStep(dt)) return; }
    // 梯子: 壁へ向かって歩くと自動でつかまる。E でも登る・降りる
    ladHint = null;
    if (can && !P.swim && !P.chute && !GM.cheats.jet && !interiors.cur && !rail.under) {
      const L = ladderAt(chunks, P.pos.x, P.pos.y, P.pos.z); if (!mag) P.ladFree = true;
      if (L) {
        ladHint = L;
        if (L.mode === 'up' && P.ladFree && mag > 0.3 && L.out < 0.85 && L.lat < 0.5 && dx * L.l.nx + dz * L.l.nz < -0.75 && P.vel.y < 3) { grabLadder(L, true); ladderStep(dt, mz, mag, run); return; }
      }
    } else P.ladFree = false;
    // 水: 地面より 1.25m 以上深い水の中だけ泳ぐ（橋の上・浅瀬・水の外では泳がない）
    const wq = waterAt(P.pos.x, P.pos.z);
    const wl = wq ? wq.level : -1e9;
    P.swim = !!wq && wl - heightAt(P.pos.x, P.pos.z) > 1.25 && P.pos.y < wl - 0.6 && !P.dead;
    if (P.swim) { P.crouch = false; P.waterY = wl; P.waterK = wq.kind; if (!P.swTip) { P.swTip = true; ui.toast(touch ? '泳ぐ: 下を向いて進むと潜る・ジャンプで上へ' : '泳ぐ: C か、下を向いて進むと潜る・Space で上へ', 3.5); } }
    let sp = P.swim ? (run ? 4.8 : 3) : P.crouch ? 1.7 : run ? 6.8 : touch || pad.mag ? 4.2 * clamp(mag / 0.8, 0.35, 1) : 4.0;
    if (GM.cheats.feet && !P.swim) sp *= 2.2;
    if (P.aim) sp = Math.min(sp, 2.4);
    if (run) P.crouch = false;
    const tvx = dx * sp * mag, tvz = dz * sp * mag;
    const kk = P.onGround ? 1 - Math.exp(-(mag > 0 ? 10 : 14) * dt) : 1 - Math.exp(-(GM.cheats.jet ? 5 : 1.5) * dt);
    if (P.fling && !P.onGround && !P.swim && !GM.cheats.jet) { // 乗り物から飛び出した: 勢いは空気抵抗でだけ少しずつ減る。入力は軽い向きの修正（勢いは止めない）
      const f = 1 / (1 + 0.0032 * Math.hypot(P.vel.x, P.vel.z) * dt); P.vel.x *= f; P.vel.z *= f;
      if (P.ragT <= 0 && !P.dead && !P.chute && mag > 0) { const a = Math.min(5 * dt, Math.max(0, sp * mag - P.vel.x * dx - P.vel.z * dz)); P.vel.x += dx * a; P.vel.z += dz * a; }
    } else if (P.ragT <= 0 && !P.dead) { P.vel.x += (tvx - P.vel.x) * kk; P.vel.z += (tvz - P.vel.z) * kk; }
    else if (P.onGround) { const f = 1 - Math.exp(-4 * dt); P.vel.x -= P.vel.x * f; P.vel.z -= P.vel.z * f; }
    // Space: 地面ではジャンプ。空中（ジャンプ中）にもう一度押すと、目の前に手の届く段差があればよじ登る
    const jumpKey = can && pressed.has('Space');
    let climbed = false;
    if (jumpKey && !P.onGround && !P.crouch && !P.swim && !P.chute && !GM.cheats.jet && P.vel.y > -7) {
      const L = findLedge(dx, dz, mag);
      if (L) { startClimb(L); climbed = true; }
    }
    if (!climbed && can && pressed.has('Space') && P.onGround && !P.crouch && !P.swim) { P.vel.y = GM.cheats.jump ? 15 : 4.8; P.onGround = false; }
    if (climbed) { if (climbStep(dt)) return; }
    // パラシュート: 高い所から落ちているとき Space で開く。開くと前へ滑空し、A/D で曲がる・W で速く降りる・S でゆっくり。もう一度 Space でしまう
    const gAlt = P.pos.y - Math.max(GM.mechFloor(P.pos.x, P.pos.z), wl);
    P.canChute = can && !GM.cheats.jet && !P.chute && !P.onGround && !P.swim && gAlt > 9 && P.vel.y < -3;
    if (P.chute && P.chuteT > 0.7 && jumpKey) { // もう一度押すとしまう（そのまま落ちる。高ければまた開ける）
      P.chute = false; P.canChute = false;
      if (audio.ctx && audio.ctx.state === 'running') audio.noiseBurst(audio.out(P.pos), audio.ctx.currentTime, 0.25, 'bandpass', 420, 800, 1.2, 0.35);
    } else if (P.canChute && pressed.has('Space')) { P.chute = true; P.chuteT = 0; if (audio.ctx && audio.ctx.state === 'running') audio.noiseBurst(audio.out(P.pos), audio.ctx.currentTime, 0.35, 'bandpass', 700, 300, 1.2, 0.5); }
    if (P.chute && (P.onGround || P.swim || P.ragT > 0 || P.dead)) P.chute = false;
    if (P.chute) {
      P.chuteT += dt;
      const o = clamp(P.chuteT / 0.7, 0, 1); // 開くまで
      const turn = can ? clamp((k('KeyD', 'ArrowRight') || (touch && stick && stick.x > 0.3) ? 1 : 0) - (k('KeyA', 'ArrowLeft') || (touch && stick && stick.x < -0.3) ? 1 : 0) + pad.x, -1, 1) : 0;
      const fwd = can ? clamp((k('KeyW', 'ArrowUp') || (touch && stick && stick.y > 0.3) ? 1 : 0) - (k('KeyS', 'ArrowDown') || (touch && stick && stick.y < -0.3) ? 1 : 0) + pad.y, -1, 1) : 0;
      P.yaw -= turn * 0.9 * dt; P.chuteTurn = damp(P.chuteTurn || 0, turn, 3, dt);
      const hs = 8.5 + fwd * 3, vy = -4.2 - fwd * 2.2;
      const kk2 = 1 - Math.exp(-2.5 * o * dt);
      P.vel.x += (Math.sin(P.yaw) * hs - P.vel.x) * kk2; P.vel.z += (Math.cos(P.yaw) * hs - P.vel.z) * kk2;
      P.vel.y += (vy - P.vel.y) * (1 - Math.exp(-3 * o * dt)) + 9.81 * dt * o; // 重力（moveHuman）を傘が打ち消す
    }
    // 向き（パラシュートは A/D で曲がる）
    if (P.chute) { /* 上で決めた */ } else if (P.aim || P.aimT > 0) P.yaw = angDamp(P.yaw, cy, 18, dt);
    else if (mag > 0 && can) P.yaw = angDamp(P.yaw, Math.atan2(dx, dz), 10, dt);
    if (GM.cheats.moon && !P.onGround && !P.swim) P.vel.y += 9.81 * 0.75 * dt; // 月の重力（地球の 1/4）
    if (GM.cheats.jet && can && !P.chute && P.ragT <= 0 && !P.dead) toys.jet(dt, k('Space') || !!(touch && tb.jump && tb.jump.on)); // ジェットパック
    // 泳ぐ: 何もしなければゆっくり浮く。下を向いて進む・C で潜り、Space で上がる（重力は moveHuman のぶんを打ち消す）
    let swimV = 0;
    if (P.swim) {
      const dep = wl - 1.25 - P.pos.y, q = camS.pitch, fwd = mag > 0.1 && can && dx * Math.sin(cy) + dz * Math.cos(cy) > 0.4;
      const up = can && (k('Space') || !!(touch && tb.jump && tb.jump.on)), dn = can && k('KeyC');
      let vy = dep < 0 ? dep * 3 : Math.min(0.6, dep * 2);
      if (up) vy = Math.min(3.2, dep * 3); else if (dn) vy = -3.2;
      else if (fwd && q > 0.4) vy = -sp * Math.sin(Math.min(1.4, q)); else if (fwd && dep > 0.3) vy = Math.min(dep * 3, sp * Math.sin(clamp(-q, 0, 1.4)));
      swimV = vy; P.vel.y += (vy - P.vel.y) * (1 - Math.exp(-4 * dt)) + 9.81 * dt;
    }
    const vyBefore = P.vel.y, vhBefore = Math.hypot(P.vel.x, P.vel.z);
    const sx0 = P.pos.x, sy0 = P.pos.y, sz0 = P.pos.z;
    const hit = moveHuman(chunks, P, dt, cars);
    // 潜ったままプールの壁に当たった: 地面の上へ飛び出さず、壁で止まる（水面まで上がればふちに上がれる）
    if (P.swim && wq.kind === 5 && wl - 1.25 - sy0 > 0.35 && P.pos.y - sy0 > 0.7) { P.pos.set(sx0, Math.max(sy0 + swimV * dt, heightAt(sx0, sz0)), sz0); P.vel.set(0, swimV, 0); }
    // 水は落下のけがを軽くする: 泳げる深さ（1.25m）なら無傷、浅瀬は深さのぶんだけ減る
    const wetD = wq && P.pos.y < wl ? wl - heightAt(P.pos.x, P.pos.z) : 0, hurtK = wetD >= 1.25 ? 0 : 1 - Math.max(0, wetD) / 1.25;
    // 乗り物から飛び降りた: 地面に着いたときの横の速さでけがをする（パラシュートで勢いを落としていれば無傷、水に落ちてもけがなし）
    if (P.fling && (P.onGround || P.swim || P.dead)) {
      P.fling = false;
      if (P.onGround && !P.swim && !P.dead && vhBefore > (P.chute ? 13 : 7)) {
        const d = jumpOutDmg(vhBefore); if (P.ragT < 1.2) { P.ragT = 1.2; P.person.lieDir = 1; P.aim = false; }
        if (hurtK > 0) GM.damagePlayer(d * hurtK); GM.thud(P.pos, Math.min(30, d * 0.3));
      }
    }
    if (P.swim) P.onGround = true;
    if (wq && wq.kind === 1) {
      const pcd = coastDist(P.pos.x, P.pos.z);
      if (pcd < -9000) {
        // 沖の見えない壁（ずっと遠く）。ふだんの行ける範囲の端は、1.5km 沖から出るサメ（sharks.js）
        const r = Math.hypot(P.pos.x, P.pos.z) || 1, ox = P.pos.x / r, oz = P.pos.z / r;
        const out = P.vel.x * ox + P.vel.z * oz;
        if (out > 0) { P.vel.x -= out * ox; P.vel.z -= out * oz; }
        P.pos.x -= ox * 2 * dt; P.pos.z -= oz * 2 * dt;
        const nowS = performance.now() / 1000; if (nowS - edgeToastT > 6) { edgeToastT = nowS; ui.toast('これより先の沖へは行けない', 2.5); }
      }
    }
    if (hit.car && hit.speed > 4.5 && !P.dead && P.inv <= 0) {
      const sp2 = hit.speed;
      knockPlayer(new V(hit.nx, 0, hit.nz), sp2 * 0.55, 1.6 + sp2 * 0.05);
      GM.damagePlayer((sp2 - 4) * 5.5);
      GM.thud(P.pos, sp2);
    }
    if (!hit.car && hit.ms && hit.speed > 6 && !P.dead && P.inv <= 0) { const s2 = Math.min(18, hit.speed); knockPlayer(new V(hit.nx, 0, hit.nz), s2 * 0.5, 1.5); GM.damagePlayer((s2 - 5) * 3); GM.thud(P.pos, s2); } // モビルスーツの足に蹴られた
    // 着地の衝撃
    if (P.onGround && !P.swim && hurtK > 0 && vyBefore < -10.5 && !(P.softT > 0)) { GM.damagePlayer((-vyBefore - 10.5) * 9 * hurtK); if (vyBefore * hurtK < -14) knockPlayer(new V(Math.sin(P.yaw), 0, Math.cos(P.yaw)), 0.5, 1.2); }
    if (P.pos.y < -200) { const s = places.sidewalkSpot(5, 30); placePlayer(s.x, s.z); }
    // 倒れている
    if (P.ragT > 0 && !P.dead) { P.ragT -= dt; if (P.ragT <= 0) { P.upT = 2.5; P.inv = Math.max(P.inv, 1.2); } } // 起きた直後は少しのあいだ無敵、戦車などは撃ってこない
    else if (P.upT > 0) P.upT -= dt;
    const lying = P.ragT > 0 || P.dead;
    ps.lie = clamp(ps.lie + (lying && !P.busted ? dt * 4 : -dt * 1.8), 0, 1);
    if (P.dead && ps.hands > 0) ps.lie = 0;
    // 見た目
    ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw;
    ps.sit = 0; ps.bike = 0; ps.chute = P.chute ? 1 : 0; ps._roll = P.chute ? (P.chuteTurn || 0) * 0.3 : 0;
    rides.drawCanopy(!!P.chute, P.pos.x, P.pos.y, P.pos.z, P.yaw, (P.chuteTurn || 0) * 0.35, dt);
    { const on = P.swim && !lying, hs = Math.hypot(P.vel.x, P.vel.z); ps.swim = on ? damp(Math.max(0.01, ps.swim || 0), clamp((hs + Math.abs(swimV) * 0.5 - 0.4) / 1.6, 0.01, 1), 5, dt) : 0; ps.swimP = damp(ps.swimP || 0, on && Math.abs(swimV) > 0.7 ? clamp(Math.atan2(-swimV, Math.max(0.6, hs)), -1.2, 1.2) : 0, 5, dt); }
    ps.speed = lying || P.swim ? 0 : Math.hypot(P.vel.x, P.vel.z);
    ps.air = P.onGround || lying || P.chute ? 0 : 1;
    ps.crouch = damp(ps.crouch, P.crouch && !lying ? 1 : 0, 10, dt);
    const W = WEAPONS[P.weapon];
    ps.gun = W.gun || 0;
    ps.aim = damp(ps.aim, (P.aim || P.aimT > 0) && !W.melee && P.reloadT <= 0 && !lying ? 1 : 0, 14, dt);
    ps.aimPitch = clamp(camS.pitch * 0.9, -1.4, 1.4);
    stepAnim(ps, dt);
    foot.speed = P.swim ? 0 : Math.hypot(P.vel.x, P.vel.z);
  }
  // ---------------------------------------------------------------- よじ登り
  // 目の前（10cm きざみで 0.9m 先まで）の段の上の高さを調べる。ひざ〜2.4m で、上に立てる広さと頭の上のすき間があれば登れる
  const inStatic = (s, x, z, m) => { const dx = x - s.c.x, dz = z - s.c.z; return Math.abs(dx * s.ax[0].x + dz * s.ax[0].z) < s.h[0] + m && Math.abs(dx * s.ax[2].x + dz * s.ax[2].z) < s.h[2] + m; };
  function findLedge(dx, dz, mag) {
    // 向き: 入力があればその向き、なければ体の向き
    const yaw = mag > 0 ? Math.atan2(dx, dz) : P.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), y0 = P.pos.y;
    for (let d = 0.35; d <= 0.95; d += 0.1) {
      const qx = P.pos.x + fx * d, qz = P.pos.z + fz * d;
      let top = -Infinity, tall = false;
      chunks.queryStatics(qx - 0.02, y0 + 0.45, qz - 0.02, qx + 0.02, y0 + 2.6, qz + 0.02, (s) => {
        if (s.pedOnly || !inStatic(s, qx, qz, 0)) return;
        const t = topAtW(s, qx, qz); if (t < y0 + 0.45) return;
        if (t > y0 + 2.45) tall = true; else if (t > top) top = t;
      });
      if (tall) return null;
      if (top < y0 + 0.5) continue;
      // 上がった先（段の角から 45cm 奥）: 足場がある・頭の上があいている
      const lx = qx + fx * 0.45, lz = qz + fz * 0.45;
      let ground = false, blocked = false, up = top; // up: 上がった先の高さ（ななめの屋根は少し上）
      chunks.queryStatics(lx - 0.35, top - 0.2, lz - 0.35, lx + 0.35, top + 1.8, lz + 0.35, (s) => {
        if (s.pedOnly) return;
        const t = topAtW(s, lx, lz);
        if (t <= top + (s.slope || s.tilt ? 0.6 : 0.12)) { if (t > top - 0.12 && inStatic(s, lx, lz, -0.05)) { ground = true; if (t > up) up = t; } return; }
        if (s.minY < top + 1.8 && inStatic(s, lx, lz, 0.3)) blocked = true;
      });
      if (!ground && Math.abs(floorAt(lx, lz, top + 0.3) - top) < 0.12) ground = true;
      if (!ground || blocked) return null;
      return { yaw, wx: qx - fx * 0.34, wz: qz - fz * 0.34, lx, lz, top: up };
    }
    return null;
  }
  // ---------------------------------------------------------------- 梯子（ladder.js）
  let ladHint = null;
  function grabLadder(h, auto) {
    const l = h.l; ladHint = null; if (P.em) P.em = null;
    P.climb = { lad: l, t: 0, from: P.pos.clone(), yaw0: P.yaw, y1: l.y1, down: h.mode === 'down', hold: auto ? 1 : 2, snd: 0 };
    P.vel.set(0, 0, 0); P.crouch = false; P.aim = false; P.touchAim = false;
  }
  function leaveLadder(push) {
    const l = P.climb.lad; P.climb = null; P.person.ladder = 0; P.ladFree = false;
    if (push) { P.vel.set(l.nx * 1.6, 1.5, l.nz * 1.6); P.onGround = false; }
  }
  // 1 フレーム進める。つかまっている間は true
  function ladderStep(dt, mz, mag, run) {
    const C = P.climb, l = C.lad, ps = P.person;
    if (P.dead || P.ragT > 0 || P.car || P.mech || P.pass) { P.climb = null; ps.ladder = 0; return false; }
    if (l.s.dead || l.y1 < C.y1 && P.pos.y > l.y1 - 0.6) { leaveLadder(false); P.onGround = false; return false; } // 建物が壊れて梯子も落ちた
    const cx = l.x + l.nx * LAD_OUT, cz = l.z + l.nz * LAD_OUT, yaw = Math.atan2(-l.nx, -l.nz), topY = l.y1 - 1.05;
    let v = 0;
    ps.sit = 0; ps.bike = 0; ps.chute = 0; ps.lie = 0; ps.air = 0; ps.crouch = 0; ps.speed = 0; ps.aim = 0; ps.climb = 0; ps.gun = 0;
    const turn = (k) => { let d = (yaw - C.yaw0) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; P.yaw = C.yaw0 + d * k; };
    if (C.down && C.t < 1.15) { // 屋上から: 端で後ろを向き、足から降りる
      C.t += dt; const t = C.t, ex = l.x - l.nx * 0.3, ez = l.z - l.nz * 0.3, a = smooth(0, 0.4, t), b = smooth(0.4, 0.8, t), c = smooth(0.55, 1.15, t);
      turn(a); P.pos.set(lerp(lerp(C.from.x, ex, a), cx, b), lerp(l.y1, topY, c), lerp(lerp(C.from.z, ez, a), cz, b));
      ps.ladder = t > 0.6 ? 1 : 0; ps.crouch = t > 0.6 ? 0 : a * 0.8; if (t < 0.4) ps.speed = 1.2;
    } else {
      if (!C.down && C.t < 1) { // 下・途中から: 梯子の前へ寄る
        C.t = Math.min(1, C.t + dt / 0.28); const k = smooth(0, 1, C.t); turn(k); P.pos.x = lerp(C.from.x, cx, k); P.pos.z = lerp(C.from.z, cz, k); P.pos.y = Math.max(P.pos.y, l.g);
      } else { P.pos.x = cx; P.pos.z = cz; P.yaw = yaw; }
      // 前へ＝登る、後ろ＝降りる（カメラの向きによらない）。つかんだ時のキーは、いちど離すまで「登る」（屋上から降りた時は「止まる」）
      if (!mag) C.hold = 0;
      const i = C.hold === 1 ? 1 : C.hold === 2 ? 0 : clamp(mz, -1, 1);
      v = i > 0.15 ? i * (run ? 4.4 : 2.5) : i < -0.15 ? i * (run ? 7.5 : 3) : 0;
      if (P.freeze) v = 0;
      P.pos.y += v * dt; ps.ladder = 1;
      if (P.pos.y <= l.g && v <= 0) { P.pos.y = l.g; if (v < 0) { leaveLadder(false); P.onGround = true; ps.ladder = 0; return false; } }
      if (P.pos.y >= topY) P.pos.y = topY;
      if (P.pos.y >= topY && v > 0 && (C.down || C.t >= 1)) { // 屋上へ上がる
        P.pos.y = topY; ps.ladder = 0; P.climb = null; P.ladFree = false; ladN(l);
        startClimb({ yaw, wx: cx, wz: cz, lx: l.x - l.nx * 0.75, lz: l.z - l.nz * 0.75, top: l.y1 });
        return climbStep(dt);
      }
      if (pressed.has('Space') && !P.freeze) { leaveLadder(true); return true; }
    }
    P.vel.set(0, v, 0); P.onGround = false; P.swim = false; P.airVy = 0;
    ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw; ps.ladY = P.pos.y - l.y0;
    // 段を踏む音
    const st = Math.floor(ps.ladY / 0.3); if (ps.ladder && st !== C.snd) { C.snd = st; if (audio.ctx && audio.ctx.state === 'running' && v > -5) audio.noiseBurst(audio.out(P.pos), audio.ctx.currentTime, 0.05, 'bandpass', 1500 + (st & 1) * 260, 900, 6, 0.16); }
    stepAnim(ps, dt); foot.speed = 0;
    return true;
  }
  // 塔のエレベーター（tower.js）。乗っている間は体を動かさず、かごと一緒に運ぶ
  function liftStep(dt) {
    const ps = P.person;
    if (P.dead || P.ragT > 0 || P.car || P.mech || P.pass || !tower.ride) {
      const a = tower.at; if (!P.dead && !tower.lift && !P.car && !P.mech && wreck.hangLift(P)) { P.climb = null; tower.ride = null; P.onGround = true; return false; } // かごごと落ちる
      if (!tower.lift && Math.abs(P.pos.x - a.x) < 1.6 && Math.abs(P.pos.z - a.z) < 1.6) { P.pos.z = a.z - 3.3; P.vel.set(0, 0, -1.5); P.onGround = false; } // 乗っている間に壊れた: 外へ放り出される
      P.climb = null; tower.ride = null; return false;
    }
    const st = tower.ride.st, on = tower.step(dt, P.pos), w = on && st !== 'go' && tower.ride.t < 0.9 && tower.ride.t > 0;
    if (st !== 'go') { let d = ((st === 'in' ? 0 : Math.PI) - P.yaw) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; P.yaw += d * Math.min(1, dt * 9); }
    P.vel.set(0, 0, 0); P.onGround = true; P.airVy = 0; P.swim = false;
    ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw; ps.sit = 0; ps.bike = 0; ps.chute = 0; ps.lie = 0; ps.air = 0; ps.crouch = 0; ps.climb = 0; ps.ladder = 0; ps.aim = 0; ps.speed = w ? 1.8 : 0;
    stepAnim(ps, dt); foot.speed = 0;
    if (!on) { P.climb = null; }
    return true;
  }
  const ladN = (l) => { const n = Math.max(1, Math.round(l.y1 - l.g)); GM.stat.ladM = (GM.stat.ladM || 0) + n; };
  function startClimb(L) {
    const h = L.top - P.pos.y;
    P.climb = { t: 0, dur: 0.7 + h * 0.3, sx: P.pos.x, sy: P.pos.y, sz: P.pos.z, wx: L.wx, wz: L.wz, lx: L.lx, lz: L.lz, top: L.top, h };
    P.yaw = L.yaw; P.vel.set(0, 0, 0); P.crouch = false; P.aim = false;
  }
  // 1 フレーム進める。登っている間は true（歩きの処理を飛ばす）
  function climbStep(dt) {
    const C = P.climb, ps = P.person;
    if (P.dead || P.ragT > 0 || P.car || P.mech) { P.climb = null; ps.climb = 0; return false; }
    C.t += dt;
    const c = Math.min(1, C.t / C.dur);
    const toWall = smooth(0, 0.18, c), up = smooth(0.06, 0.7, c), fw = smooth(0.52, 0.95, c);
    const bx = lerp(C.sx, C.wx, toWall), bz = lerp(C.sz, C.wz, toWall);
    P.pos.set(lerp(bx, C.lx, fw), lerp(C.sy, C.top, up), lerp(bz, C.lz, fw));
    P.vel.set(0, 0, 0); P.onGround = false; P.swim = false;
    ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw;
    ps.sit = 0; ps.bike = 0; ps.chute = 0; ps.lie = 0; ps.air = 0; ps.crouch = 0; ps.speed = 0; ps.aim = 0;
    ps.climb = Math.max(c, 0.001); ps.climbH = C.h;
    stepAnim(ps, dt);
    foot.speed = 0;
    if (c >= 1) { P.climb = null; ps.climb = 0; P.onGround = true; P.pos.y = C.top; }
    return true;
  }
  // パンチ一撃（チート）: 正面の乗り物・モビルスーツ・ヘリも 1 発でこわす
  function onePunch(fx, fz) {
    const find = (h, a, back, range, ok) => {
      const c = Math.cos(a), s = Math.sin(a), d = new V(fx * c + fz * s, 0, fz * c - fx * s);
      const o = new V(P.pos.x - d.x * back, P.pos.y + h, P.pos.z - d.z * back), x = arms.ray(o, d, range, P);
      return x.kind && ok(x) ? { ...x, at: o.addScaledVector(d, x.t) } : null;
    };
    const veh = (x) => x.kind === 'car' || x.kind === 'mech' || x.kind === 'heli' || (x.kind === 'npc' && x.sub !== 'ped');
    let hit = null;
    for (const h of [1.1, 0.6, 1.6]) for (const a of [0, 0.35, -0.35]) hit ||= find(h, a, 0, 2.4, veh);
    for (const a of [0, 0.5, -0.5]) hit ||= find(1.1, a, 2.5, 4.9, (x) => x.kind === 'mech'); // 足もとに入りこんでいるとき
    // オンライン: ほかの人が乗っている車。銃の当たり（中心からの球）では横から殴ると届かないので、車体の箱までの距離で見る
    if (!hit && net.on) for (const r of net.remotes.values()) {
      if (!r.st || !r.st.car || !r.car || r.st.pass || r.car.exploded) continue;
      const b = r.car.body, g = r.car.spec.geo, dx = P.pos.x + fx * 0.9 - b.pos.x, dz = P.pos.z + fz * 0.9 - b.pos.z;
      const lx = Math.abs(dx * b.ax[0].x + dz * b.ax[0].z) - g.W / 2, lz = Math.abs(dx * b.ax[2].x + dz * b.ax[2].z) - g.L / 2;
      if (Math.hypot(Math.max(0, lx), Math.max(0, lz)) > 0.9 || Math.abs(b.pos.y - P.pos.y - 0.6) > 2.5) continue;
      hit = { kind: 'remote', obj: r, at: new V(P.pos.x + fx, P.pos.y + 1.1, P.pos.z + fz) };
      break;
    }
    if (!hit) return;
    const o = hit.obj;
    P.inv = Math.max(P.inv, 1); // 目の前で爆発するので、殴った本人は巻きこまれない
    if (hit.kind === 'car') { if (o.exploded) return; if (o.boat) GM.hurtCar(o, 1e6, true); else explodeCar(o, true); }
    else if (hit.kind === 'mech') o.hurt(99999, true, hit.at);
    else if (hit.kind === 'heli') police.hurtHeli(99999, true);
    else if (hit.kind === 'remote') net.hit(o, 999, { car: true, melee: true, one: true });
    else if (hit.sub === 'car') net.out({ t: 'ch', to: o.owner, from: net.id, n: o.n, dmg: 300, ex: 1 }, true);
    else net.world.hurt(hit, 900, { x: fx, z: fz });
    GM.thud(hit.at, 15); GM.camShake(0.5); ui.hitMark(true);
  }
  // 攻撃
  function updateCombat(dt) {
    const W = WEAPONS[P.weapon];
    P.fireCool -= dt; P.aimT = Math.max(0, P.aimT - dt);
    P.person.punch = Math.max(0, P.person.punch - dt * 3); // 殴る動き（約 0.33 秒）
    const can = !P.dead && P.ragT <= 0 && !P.car && !P.freeze && !P.climb;
    P.aim = can && (ms.r || (touch && P.touchAim)) && !W.melee;
    const fire = can && !wheel.open && !actW.open && (ms.l || (tb.fire && tb.fire.on) || P.tapFire);
    P.tapFire = false;
    // 武器の切り替え
    for (let i = 0; i < WEAPON_ORDER.length; i++) if (pressed.has('Digit' + (i + 1))) setWeapon(WEAPON_ORDER[i]);
    if (wheel.down && !can) wheel.release(true);
    if (actW.down && !can) actW.release(true);
    // リロード（リロードなしのチート中はしない）
    if (GM.cheats.noreload) P.reloadT = 0;
    if (P.reloadT > 0) {
      P.reloadT -= dt;
      if (P.reloadT <= 0) { const have = CS.guns[P.weapon] || 0; P.clip[P.weapon] = Math.min(W.mag, have); }
      return;
    }
    if (can && !W.melee && pressed.has('KeyR') && (P.clip[P.weapon] || 0) < Math.min(W.mag, CS.guns[P.weapon] || 0)) { P.reloadT = W.reload; arms.reloadSound(); }
    if (!fire || P.fireCool > 0) { if (!ms.l) P.semi = false; return; }
    if (W.melee) {
      P.fireCool = GM.cheats.rapid ? 0.08 : W.rate; P.person.punch = 1; P.aimT = 0.4;
      setTimeout(() => {
        const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
        const pk = GM.cheats.punch, dmg = pk ? 999 : W.dmg + Math.random() * 6; // パンチ一撃（オンラインの相手にも）
        let hitL = false;
        for (const p of peds.list) {
          if (p.state === 'dead') continue;
          const dx = p.pos.x - P.pos.x, dz = p.pos.z - P.pos.z, d = Math.hypot(dx, dz);
          if (d > 1.6 || d < 0.01 || (dx * fx + dz * fz) / d < 0.4 || Math.abs(p.pos.y - P.pos.y) > 1.3) continue; // 上下にずれていれば届かない
          peds.hurt(p, dmg, { byPlayer: true, dir: _cd.set(fx, 0, fz), knock: pk ? 4 : p.hp < 30 ? 1.5 : 0 });
          GM.thud(p.pos, 6); hitL = true;
          break;
        }
        if (hitL) return;
        // 電車の乗客
        { const w = rail.punchPassenger(P.pos, fx, fz, dmg); if (w) { GM.thud(w, 6); return; } }
        // オンラインの相手・ほかの人の画面の人
        if (net.on && net.world.punch(P.pos, fx, fz, dmg)) { GM.thud(P.pos, 6); return; }
        if (net.on) for (const r of net.remotes.values()) {
          if (!r.st || r.st.car || r.st.pass) continue;
          const dx = r.pos.x - P.pos.x, dz = r.pos.z - P.pos.z, d = Math.hypot(dx, dz);
          if (d > 1.6 || d < 0.01 || (dx * fx + dz * fz) / d < 0.4 || Math.abs(r.pos.y - P.pos.y) > 1.3) continue;
          net.hit(r, dmg, { melee: true, one: pk }); GM.thud(r.pos, 6);
          return;
        }
        if (pk) onePunch(fx, fz);
      }, 140);
      return;
    }
    if (!W.auto && P.semi && !touch && !GM.cheats.rapid) return; // 連射チート: 単発の銃も押しっぱなしで撃てる
    P.semi = true;
    if (GM.cheats.noreload) { P.reloadT = 0; P.clip[P.weapon] = W.mag; } // リロードなし: 弾がなくてもいつも満タン
    const clip = P.clip[P.weapon] || 0;
    if (clip <= 0) {
      if ((CS.guns[P.weapon] || 0) > 0) { P.reloadT = W.reload; arms.reloadSound(); } else { arms.click(); P.fireCool = 0.3; ui.toast(W.secret ? '弾がない' : '弾がない（ガンショップで買える）', 1.5); }
      return;
    }
    if (!GM.cheats.ammo && !GM.cheats.noreload) { P.clip[P.weapon] = clip - 1; CS.guns[P.weapon] = Math.max(0, (CS.guns[P.weapon] || 0) - 1); }
    P.fireCool = GM.cheats.rapid ? (W.rocket ? 0.05 : 0) : W.rate; P.aimT = 0.8; // 連射: 毎フレーム撃てる（ロケットだけ重くならないよう 0.05 秒）
    // 体の向きが合うまでは少しずれる
    const muzzle = muzzleOf(P.person, W.gun >= 3 ? W.gun : W.gun === 2, _m);
    const spread = (P.aim ? 1 : W.hip ? W.hip / W.spread : 2.4) * (P.onGround ? 1 : 2) * (P.crouch ? 0.7 : 1) * (1 + Math.hypot(P.vel.x, P.vel.z) * (W.scope ? 0.5 : 0.12));
    if (W.rocket) { fireRocket(muzzle, spread, W.homing); return; }
    const r = arms.playerFire(P.weapon, muzzle, camera.position, GM.aimRay.d, spread, GM.scoped);
    camS.recoil += W.scope ? 0.05 : (W.gun === 2 ? 0.012 : 0.018) * (W.pellets ? 3 : 1);
    camS.yaw += (Math.random() - 0.5) * 0.006;
    if (r.hit) ui.hitMark(r.killed);
  }

  // 車に付けた武器（carfree.js の fireGuns）
  function carShoot(w, m, d) {
    const W = WEAPONS[w]; if (!W.rocket) { arms.carFire(w, m, d, P.car); return; }
    const p0 = m.clone(), dir = d.clone(), home = W.homing ? toys.novaTarget({ body: { pos: p0 }, far: 1500 }, dir) : null;
    police.addShell(p0, dir.clone().multiplyScalar(W.homing ? 170 : 62).add(W.homing ? _cd.set(0, 0, 0) : P.car.body.v), { from: P.car, byPlayer: true, rocket: true, g: W.homing ? 0 : 1.2, r: 7, dmg: 600, pow: 0.73, hand: 2 / 3, snd: 'cannon', life: W.homing ? 8 : 6, scale: 0.3, peds: true, home, turn: 7 });
    audio.cannon(p0); arms.muzzleFx(p0, dir); camS.shake = Math.max(camS.shake, 0.15); peds.alarm(p0, 70, 2); GM.crime(0, p0, 'gun');
  }

  // ロケットランチャー: 視線の先へ砲弾（police.addShell）を撃つ。人にも当たる
  // homing: 照準の近く（約 28° 以内・1500m）の車・飛行機・ヘリ・ジムを追いかける（戦闘機のミサイルと同じ選び方）
  function fireRocket(muzzle, spread, homing) {
    const cp = camera.position, cd = GM.aimRay.d;
    const toP = (P.pos.x - cp.x) * cd.x + (P.pos.y + 1.4 - cp.y) * cd.y + (P.pos.z - cp.z) * cd.z;
    const aim = arms.ray(cp, cd, 400, P, Math.max(0.5, toP + 0.4));
    const tgt = _cd.copy(cp).addScaledVector(cd, aim.t);
    const d = tgt.sub(muzzle).normalize(), s = 0.004 * spread;
    d.x += (Math.random() - 0.5) * 2 * s; d.y += (Math.random() - 0.5) * 2 * s; d.z += (Math.random() - 0.5) * 2 * s; d.normalize();
    const p0 = muzzle.clone().addScaledVector(d, 0.3);
    const home = homing ? toys.novaTarget({ body: { pos: muzzle }, far: 1500 }, cd) : null; // 戦闘機のミサイルと同じ（1500m・曲がる強さ 7・170m/s）
    if (homing) ui.toast(home ? 'ロックオン' : '目標なし（まっすぐ飛ぶ）', 0.8);
    police.addShell(p0, d.clone().multiplyScalar(homing ? 170 : 62), { byPlayer: true, rocket: true, g: homing ? 0 : 1.2, r: 7, dmg: 600, pow: 0.73, hand: 2 / 3, snd: 'cannon', life: homing ? 8 : 6, scale: 0.3, peds: true, home, turn: 7 }); // 威力は 2026-12-23 に 2/3 へ（900・1.1 から。直撃で車が必ず爆発するのもなくした＝乗用車は 2 発）
    audio.cannon(p0);
    // うしろの噴射（バックブラスト）と煙
    for (let k = 0; k < 14; k++) effects.smoke.emit(muzzle.x - d.x * 1.2, muzzle.y - d.y * 1.2, muzzle.z - d.z * 1.2, -d.x * (4 + Math.random() * 6) + (Math.random() - 0.5) * 2, (Math.random() - 0.3) * 1.5, -d.z * (4 + Math.random() * 6) + (Math.random() - 0.5) * 2, 1 + Math.random(), 0.4, 2.6, 0.72, 0.7, 0.66, 0.5, 1.4, 0.15);
    arms.muzzleFx(p0, d);
    camS.recoil += 0.07; camS.shake = Math.max(camS.shake, 0.25);
    peds.alarm(muzzle, 70, 2);
    GM.crime(0, muzzle, 'gun');
  }

  // ---------------------------------------------------------------- 運転
  const input = { up: 0, down: 0, steer: 0, hand: 0, horn: false };
  function readCar(dt) {
    const car = P.car;
    const py = pad.on ? Math.sign(pad.y) * clamp((Math.abs(pad.y) - 0.12) / 0.88, 0, 1) ** 1.4 : 0; // 飛行機の操縦桿: 前（+）で機首下げ、後ろで上げ。横に倒しただけの小さなずれは捨てる
    let up = 0, down = 0, tgt = 0, hand = 0;
    if (dbgDrive) { up = dbgDrive.up; down = dbgDrive.down; tgt = dbgDrive.steer; hand = dbgDrive.hand || 0; }
    else if (!P.freeze) {
      if (tch()) { up = tb.gas && tb.gas.on ? 1 : 0; down = tb.brake && tb.brake.on ? 1 : 0; tgt = (tb.dr && tb.dr.on ? 1 : 0) - (tb.dl && tb.dl.on ? 1 : 0); hand = tb.hand && tb.hand.on ? 1 : 0; input.horn = !!(tb.horn && tb.horn.on); }
      else { up = k('KeyW', 'ArrowUp') ? 1 : 0; down = k('KeyS', 'ArrowDown') ? 1 : 0; tgt = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0); hand = k('Space') ? 1 : 0; input.horn = k('KeyH'); if (pad.on) { up = Math.max(up, pad.rt); down = Math.max(down, pad.lt); if (pad.x) tgt = pad.x; if (car.glider) { up = Math.max(up, py); down = Math.max(down, -py); } } }
    } else if (GM.paused && !freeCam) {
      // オンラインでメニューを開いている間: 車は進む向きの反対へ軽くブレーキ、ほぼ止まったらサイドブレーキ（止まってもブレーキを踏み続けるとバックに入る）。ヘリはその場
      input.horn = false; input.up = input.down = 0;
      if (!car.air && !car.flying && !car.glider) {
        const v = car.vf || 0, rev = car.gear < 0;
        if (!rev && v > 1.5) input.down = down = 0.3; else if (rev && v < -1.5) input.up = up = 0.3; else hand = 1;
      }
    }
    else { hand = 1; input.horn = false; }
    const spd = car.speed;
    {
      // キーボードとタッチのボタンは同じ: 切り返しは速く、速いほどゆっくり切る
      const rate = car.jet ? 7 : tgt === 0 ? 6 : Math.sign(tgt) !== Math.sign(input.steer) && input.steer !== 0 ? 8 : 3.2 - Math.min(1.7, spd / 25);
      input.steer += clamp(tgt - input.steer, -rate * dt, rate * dt);
    }
    input.up = damp(input.up, up, up > input.up ? 7 : 12, dt);
    input.down = damp(input.down, down, 10, dt);
    if (!car.special && !car.boat && !car.air) playerBlink(car, dt, !P.freeze && k('Comma'), !P.freeze && k('Period'), tgt);
    const I = car.input;
    I.up = input.up > 0.02 ? input.up : 0; I.down = input.down > 0.02 ? input.down : 0; I.steer = input.steer; I.hand = hand;
    // ギャラクシーロケット: 速いときの Space（スマホは「サイド」）は上昇（翼で飛ぶ）
    const canLift = !P.freeze || !!dbgDrive; // サイドブレーキ代わりの hand で浮かない
    if (car.spec.rocket === 3) { car.lift = canLift && hand && (spd > 18 || !(car.wheels || []).some((w) => w.contact)) ? 1 : 0; if (car.lift) I.hand = 0; }
    else if (car.spec.rocket >= 4) { car.lift = canLift ? hand : 0; if (car.lift) I.hand = 0; } // ノヴァ・インフィニティ: いつでも Space で真上に上がる
    car.nosOn = !!car.nitroMax && I.up > 0.1 && (dbgDrive ? !!dbgDrive.nos : !P.freeze && (tch() ? !!(tb.nos && tb.nos.on) : k('ShiftLeft', 'ShiftRight')));
    if (car.special) {
      const fr = !P.freeze && !dbgDrive;
      I.lift = fr ? (tch() ? (tb.up && tb.up.on ? 1 : 0) - (tb.down && tb.down.on ? 1 : 0) : (k('Space') ? 1 : 0) - (k('ShiftLeft', 'ShiftRight') ? 1 : 0)) : (dbgDrive && dbgDrive.lift) || 0; // dbgDrive.lift: テスト用
      if (fr && car.jet && py && !tch()) I.lift = clamp(I.lift - py, -1, 1);
      I.wheelie = fr && !tch() && k('ShiftLeft', 'ShiftRight') ? 1 : 0;
      if (car.air) I.hand = 0;
      if (car.board) { // 板を回す・つかむ（スマホはボタン）
        const f = fr && (tch() ? tb.flipN || 0 : ms.l ? 1 : 0); if (tch()) I.flipN = f || 0; else { if (f && !car._ml) I.flipN = (I.flipN || 0) + 1; car._ml = f; }
        if (dbgDrive) { I.flipN = dbgDrive.flipN || 0; I.wheelie = dbgDrive.boost || 0; }
        I.grab = dbgDrive ? dbgDrive.grab || 0 : fr && (tch() ? tb.grab && tb.grab.on : ms.r) ? 1 : 0;
      }
    }
    if (pressed.has('KeyV')) { camState.mode = (camState.mode + 1) % 5; ui.toast(['視点: 遠め', '視点: 近め', '視点: 上から', '視点: 運転席', '視点: 前から'][camState.mode], 1.2); }
    if (car.boat) {
      // 陸に乗り上げた: R（スマホは少し待つ）で水に戻す
      car.beachT = car.wet < 0.05 && car.speed < 1.5 ? (car.beachT || 0) + dt : 0;
      if (car.beachT > 1.5 && !car.beachTold) { car.beachTold = true; ui.toast(touch ? '陸に乗り上げた（少し待つと水に戻る）' : '陸に乗り上げた。R で水に戻す', 2.5); }
      if ((pressed.has('KeyR') && car.beachT > 0.3) || car.beachT > 5) { if (car.toWater()) ui.toast('水に戻した', 1.2); car.beachT = 0; car.beachTold = false; }
    } else if (pressed.has('KeyR') && car.body.ax[1].y < 0.55 && car.speed < 3) {
      const f = car.body.ax[2]; car.spawn(car.body.pos.x, heightAt(car.body.pos.x, car.body.pos.z) + 0.3, car.body.pos.z, Math.atan2(f.x, f.z), 0); ui.toast('車を起こした', 1.2);
    }
    if (car.bicycle) input.horn = false; // 自転車・キックボード・スケボー・スキー・グライダーにはクラクションが無い
    if (input.horn && !car._honked) { car._honked = true; peds.alarm(car.body.pos, 8, 0.5); }
    if (!input.horn) car._honked = false;
  }

  // ---------------------------------------------------------------- 画面サイズ
  // 解像度の自動調整: 重いとき（1 秒の平均が 42fps 未満）は描く画素を減らし、軽くなったら戻す
  let dynRes = 1, fpsN = 0, fpsT = 0;
  let slowN = 0, playT = 1e12;
  function autoRes(rawDt) {
    if (CS.opt.autoRes === '0' || document.hidden || GM.paused) { fpsN = 0; fpsT = 0; return; }
    fpsN++; fpsT += rawDt;
    if (fpsT < 1.2) return;
    const fps = fpsN / fpsT; fpsN = 0; fpsT = 0;
    let n = dynRes; const lo = Math.max(0.5, 0.45 / Q.pr); // これより粗くすると見えない
    // 解像度を下げきっても重いままなら、画質を 1 段ずつ下げる（読み込み中や一瞬の重さでは下げない）
    if (performance.now() - playT > 12000 && fps < 26 && dynRes <= lo + 0.001) slowN++; else if (fps >= 30) slowN = 0;
    if (slowN >= 5) {
      slowN = 0; const L = ['max', 'high', 'mid', 'low', 'min', 'lite'], i = L.indexOf(CS.opt.aq || (QUALITY[CS.opt[QK]] ? CS.opt[QK] : 'mid')), to = L[i + 1];
      if (to) { CS.opt.aq = to; playT = performance.now() - 4000; GM.applyOpt(); GM.save(); ui.toast(`重いので画質を「${{ high: '高', mid: '中', low: '低', min: '最低', lite: '超軽量' }[to]}」に下げました（設定で戻せます）`, 4); return; }
    }
    if (fps < 42) n = Math.max(lo, dynRes - (fps < 28 ? 0.15 : 0.08));
    else if (fps > 56) n = Math.min(1, dynRes + 0.05);
    if (Math.abs(n - dynRes) > 0.001) { dynRes = n; if (boxW) resize(boxW, boxH); }
  }
  function resize(w, h) {
    const pr = Math.min(devicePixelRatio || 1, Q.pr) * (CS.opt.autoRes === '0' ? 1 : dynRes);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  let boxW = 0, boxH = 0;
  new ResizeObserver(() => { boxW = box.clientWidth; boxH = box.clientHeight; if (boxW && boxH) resize(boxW, boxH); }).observe(box);
  GM.applyOpt = () => {
    const O = CS.opt;
    Q = curQ(); GM.Q = Q;
    for (const t of [rt, composer.renderTarget1, composer.renderTarget2]) if (t.samples !== Q.msaa) { t.samples = Q.msaa; t.dispose(); } // 倍率が変わったら作り直す（そのままだと描けなくなる）
    bloom.enabled = Q.bloom;
    { // ビルの倒壊: 大きな粉じんが重なると GPU が追いつかず落ちるので、画質に合わせて減らす
      const D = { lite: [0.12, 3, 0.6, 130], min: [0.25, 5, 0.4, 300], low: [0.45, 8, 0.25, 700], mid: [0.8, 12, 0.18, 1600] }[Object.keys(QUALITY).find((k) => QUALITY[k].peds === Q.peds && QUALITY[k].pr === Q.pr) || CS.opt[QK]] || [1, 16, 0.15, 2600];
      wreck.setQ(touch ? Math.min(0.5, D[0]) : D[0], touch ? Math.min(9, D[1]) : D[1], D[2]); effects.smoke.cap = D[3];
    }
    LEAF.uLeaf.value = Q.look ? 1 : 0;
    cine.set(Q, !!(Q.bloom || Q.msaa || Q.ssr)); useDepth(composer, !!Q.ssr || cine.needDepth);
    ssr.set(Q.ssr || 0, [Q.ssrWater, Q.ssrRoad, Q.ssrCar, Q.ssrBldg]);
    { const cd = cloudDefines(Q.clouds ?? 1); if (skyMat.defines.CLOUD_Q !== cd.CLOUD_Q) { skyMat.defines = cd; skyMat.needsUpdate = true; } }
    farLand.setReach(Q.farCity > 2200 ? Q.farCity + 800 : 3000);
    if (Q.farCity > 2600 && !seaFar) seaFar = new Sea(scene, 75, sea); else if (!(Q.farCity > 2600) && seaFar) { seaFar.dispose(scene); seaFar = null; }
    chunks.radius = Q.radius; chunks.propVis = Q.propVis; chunks.treeHiR = Q.treeHiR; chunks.detailVis = Q.detailVis;
    peds.maxCiv = Math.round(Q.peds * O.density);
    traffic.density = O.density * Q.cars;
    renderer.shadowMap.type = Q.shadow >= 2048 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = !Q.shadowEvery;
    audio.setVolume(O.volume);
    setupShadow();
    if (boxW) resize(boxW, boxH);
  };
  GM.applyOpt();

  // ---------------------------------------------------------------- 一時停止
  const pauseWhy = new Set();
  GM.setPaused = (on, why) => {
    if (on) pauseWhy.add(why); else pauseWhy.delete(why);
    const was = GM.paused;
    GM.paused = pauseWhy.size > 0 || !started;
    if (GM.paused && !was) { keys.clear(); ms.l = ms.r = false; if (!net.on) audio.suspend(true); unlock(); }
    if (!GM.paused && was) { audio.suspend(false); last = performance.now(); }
  };
  G3.watchVisible(box, (v) => { visible = v; GM.setPaused(!v, 'hidden'); });

  // ---------------------------------------------------------------- メインループ
  let acc = 0, last = performance.now(), simTime = 0, realT = 0;
  let placeT = 0, placeKey = '', sigT = 0, saveT = 10, hudT = 0;
  const hitMap = new Map(), hits = [];
  const obstacles = [];
  let frameNo = 0, fzHold = null, helpV = null;
  function frame(now) {
    const touch = tch();
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000; last = now;
    if (!(dt > 0)) dt = 1 / 60;
    frameNo++;
    if (started) autoRes(dt);
    dt = Math.min(dt, 0.1);
    if (visible) { pad.poll(dt); rum.tick(dt, pad); }
    if (GM.cheats.slow && started) dt *= 0.4;
    if (started) { const dr = P.pass && net.on ? net.remotes.get(P.pass.id) : null; radio.update(dt, !P.dead && (hasRadio(P.car) || !!(dr && dr.st && dr.st.ra)), !visible || (GM.paused && !(ui.isOpen && ui.phoneTab)), CS.opt.volume); } // 助手席は運転している人のラジオがオンなら。スマホを開いていても流れたまま
    // 一時停止: ひとりのときは世界を止める。オンラインのときは止めない（メニュー・スマホを開いているあいだも世界は動き、
    // 自分は操作できないだけ。キーとクリックは GM.paused で受けつけない）
    const netRun = started && net.on;
    if (GM.paused && !netRun) { if (!started) { realT += dt; titleCam(dt); render(); } else { net.update(dt); if (GM.shopMe && !net.on) { crowd.begin(camera.position); if (!P.car) crowd.add(P.person); interiors.draw(crowd, dt); crowd.end(); } if (GM.shopCar || GM.shopMe || GM.shopMech) { if (Q.shadowEvery) renderer.shadowMap.needsUpdate = true; render(); } } return; } // スマホを開いていてもオンラインはつないだまま
    if (GM.paused && audio.userPaused) audio.suspend(false); // 一時停止中にオンラインを始めた
    realT += dt;
    if (!GM.cheats.clock) GM.hour = (GM.hour + dt / 60 * (GM.cheats.fast ? 10 : 1) * (net.on ? net.cfg.time : 1)) % 24; // オンラインはサーバー設定の時間の進み
    if (P.car) {
      if (GM.cheats.rainbow && !P.car.exploded && P.car.model.paint) { P.car.model.paint.color.setHSL((realT * 0.25) % 1, 0.85, 0.5); syncGlow(P.car); }
    }
    GM.time = simTime;
    updateWeather(dt);
    const night = GM.night > 0.45;
    const cars = GM.allCars();

    // 入力と人（フリーカメラ・オンラインで一時停止中は自分は動かない）
    if (fzHold !== null) { P.freeze = fzHold; fzHold = null; } // 前のフレームが途中でエラーになっても、操作できないままにしない
    if (photo.on) { // 記念写真: 向きはマウス・指、ポーズは A/D、左クリックで撮る
      if (GM.paused || P.dead || P.ragT > 0 || P.car || P.mech || P.swim || !P.onGround) photo.close();
      else {
        if (pressed.has('KeyA') || pressed.has('ArrowLeft')) photo.pose(-1); if (pressed.has('KeyD') || pressed.has('ArrowRight')) photo.pose(1);
        if (ms.l && !photo._l) photo.shoot = true; if (ms.r && !photo._r) photo.timer = 3; photo._l = ms.l; photo._r = ms.r;
        if (pressed.has('KeyF') || pressed.has('KeyG')) { photo.close(); pressed.delete('KeyF'); }
      }
    } else photo._l = photo._r = true;
    photo.update(dt);
    const noIn = !!freeCam || GM.paused || photo.on;
    if (noIn) { fzHold = P.freeze; P.freeze = 1; for (const c of ['KeyE', 'KeyF', 'KeyC', 'Space']) pressed.delete(c); }
    if (tb.exit) tb.exit(dt);
    if (P.pass) updatePass(dt);
    else if (P.car) {
      readCar(dt); P.car.lights = !P.car.exploded && night;
      if (P.car.tank) police.playerTank(P.car, dt, !P.freeze && !GM.paused && (ms.l || !!(tb.cannon && tb.cannon.on)));
      else if (P.car.ufo || P.car.spec.fire) toys.vehicleFire(P.car, dt, !P.freeze && !GM.paused && (ms.l || !!(tb.cannon && tb.cannon.on)));
      if (P.car._pc && !GM.paused && !P.car.exploded && !P.dead) fireGuns(P.car, dt, WEAPONS, GM.cheats, carShoot, (w) => { arms.click(); ui.toast(`${w.name}の弾が切れた`, 1.8); });
      if (pressed.has('KeyF') && !P.freeze) exitCar(false); // 速くても降りられる（そのぶん転がって大けが）
    } else if (P.mech) {
      readMech(dt);
      if (pressed.has('KeyF') && !P.freeze) exitMech(false);
    } else if (pressed.has('KeyF') && !P.climb && !P.dead && P.ragT <= 0 && !rail.ride && !rail.under && !airways.ride && !interiors.cur) { const rc = nearestRemoteCar(), m = rc ? null : nearestMech(), c = rc || m ? null : nearestCar(); if (rc) boardRemote(rc); else if (m) enterMech(m); else if (c && c.netProxy) { net.world.take(c.netProxy); ui.toast('乗りこんでいます…', 1); } else if (c) enterCar(c); }
    if (P.pass) { /* updatePass で車に合わせた */ }
    else if (P.mech) { P.pos.copy(P.mech.pos); P.vel.copy(P.mech.vel || P.vel); P.person.lie = 0; P.inv = Math.max(0, P.inv - dt); P.lastHurt += dt; }
    // オンライン: ホストから来る影の車・ほかの人の車にも押される（入れないと参加者は街の車をすり抜けていた）
    else if (!P.car) { updateFoot(dt, net.on ? cars.concat(net.cars()) : cars); updateCombat(dt); }
    else { P.pos.copy(P.car.body.pos); P.person.lie = 0; P.inv = Math.max(0, P.inv - dt); P.lastHurt += dt; }
    if (noIn) { P.freeze = fzHold; fzHold = null; }
    updateAct(dt); GM.skate.update(dt); ach.update(dt);
    // 店
    const inRail = !P.car && !P.mech && !P.pass && (!!rail.ride || !!rail.under || !!airways.ride);
    const onLad = P.climb && P.climb.lad, lh = !onLad && !P.climb && !P.car && !P.mech && !P.pass && !P.dead && !places.here ? ladHint : null;
    const lf = !P.climb && !P.car && !P.mech && !P.pass && !P.dead && P.onGround && !places.here ? tower.stop(P.pos) : -1;
    const rp = !P.car && !P.mech && !P.pass && !P.dead ? rail.prompt || airways.prompt || (lf >= 0 ? { text: `${touch ? (lf ? '「降りる」' : '「昇る」') : 'E'}: エレベーターで${lf ? '地上へ降りる' : '展望台へ昇る'}`, label: lf ? '降りる' : '昇る', lad: 1, go: () => { if (P.em) P.em = null; P.crouch = false; P.aim = false; P.touchAim = false; P.climb = { lift: 1 }; tower.begin(lf, P.pos, P.yaw); } } : lh ? { text: `${touch ? '「' + (lh.mode === 'up' ? '登る' : '降りる') + '」' : 'E'}: 梯子を${lh.mode === 'up' ? '登る' : '降りる'}`, label: lh.mode === 'up' ? '登る' : '降りる', lad: 1, go: () => grabLadder(lh, false) } : onLad ? { text: touch ? 'スティックの上下: 登る・降りる　「ジャンプ」: 手を離す' : 'W / S: 登る・降りる　Shift: 速く　Space: 手を離す', lad: 1 } : null) : null;
    // 車で入る店（修理・塗装、車屋）は乗ったまま。places.here が歩き／車を見分けている
    const here = inRail || P.pass || interiors.cur ? null : places.here;
    interiors.update(dt, net.on ? net.world.remotes() : null);
    const fish = !here && !P.dead && !inRail && !P.mech && !P.pass && (leisure.busy || !!leisure.fishSpot());
    // ジムの修理: 乗り捨てたジムの足もとで E（スマホは「修理」）を長押しすると、とてもゆっくり直る
    const rj = !P.car && !P.mech && !P.pass && !P.dead && !here && !fish && !inRail && !(rp && (rp.go || rp.ride)) ? repairableMech() : null;
    if (rj && (tch() ? !!(tb.act && tb.act.on) : k('KeyE'))) {
      const mx = rj.maxHp || 4200;
      rj.hp = Math.min(mx, rj.hp + MECH_REPAIR * dt); if (rj.hp >= mx) { rj.fnB = 0; if (rj.isMs) { rj.guardE = 1; rj.shB = false; } }
      rj.repT = (rj.repT || 0) - dt;
      if (rj.repT <= 0) {
        rj.repT = 0.12;
        const a = Math.random() * Math.PI * 2, y = rj.pos.y + 2 + Math.random() * 10;
        for (let k = 0; k < 4; k++) effects.glow.emit(rj.pos.x + Math.cos(a) * 2.6, y, rj.pos.z + Math.sin(a) * 2.6, (Math.random() - 0.5) * 5, Math.random() * 3, (Math.random() - 0.5) * 5, 0.25, 0.15, 0.05, 5, 3.6, 1.6, 1, 1.4, -9.8);
      }
    }
    const inAct = interiors.cur && interiors.near; // 建物の中: カウンター・出口など（スマホは「使う」「出る」ボタン）
    const showAct = (!!here || fish || (rp && (rp.go || rp.ride)) || !!rj || !!inAct) && !P.dead;
    const rcar = !P.car && !P.mech && !P.pass && !here && !leisure.busy && !inRail && !P.dead ? nearestRemoteCar() : null;
    const pr = P.pass ? passRemote() : null;
    const nm = !rcar && !P.car && !P.mech && !P.pass && !here && !leisure.busy && !inRail && !P.dead ? nearestMech() : null;
    const nc = !rcar && !P.car && !P.mech && !P.pass && !nm && !here && !leisure.busy && !inRail ? nearestCar() : null;
    const pm = P.mech;
    const air = P.car && P.car.air ? P.car : null;
    const airTxt = P.car && P.car.glider ? `高度 ${Math.max(0, Math.round(P.car.alt))}m　速さ ${Math.round(P.car.as * 3.6)}km/h　${P.car.vy > 0.4 ? '▲ 上昇' : P.car.vy < -3 ? '▼ 急降下' : '▼ 滑空'} ${Math.abs(P.car.vy).toFixed(1)}m/s${P.car.lift > 1.2 ? '　上昇気流' : ''}　${touch ? '「降りる」長押し' : 'F'}: 手を放す` : air ? `${air.spec.name}　高度 ${Math.max(0, Math.round(air.alt))}m　${air.heli && air.rotorK < 0.99 ? `${air.blimp || air.hover ? 'エンジン' : 'ローター'} ${Math.round(air.rotorK * 100)}%　` : ''}${air.jet ? `速さ ${Math.round(air.speed * 3.6)}km/h　スロットル ${Math.round(air.thr * 100)}%${air.ab > 0.5 ? '＋AB' : ''}　${air.airK < 0.7 ? `エンジン出力 ${Math.round(air.airK * 100)}%${air.airTop ? '（空気が薄く、これ以上は登れません）' : ''}　` : ''}` : ''}${touch ? '「降りる」長押し' : 'F'}: 降りる` : null;
    const chuteTxt = !P.car && !P.mech && (P.chute || P.canChute) ? `${touch ? '「ジャンプ」' : 'Space'}: パラシュートを${P.chute ? 'しまう' : '開く'}` : null;
    const inTxt = !P.dead && interiors.cur ? interiors.prompt(touch) : null;
    { const hv = P.dead ? null : P.mech || P.car; if (helpV !== hv || (hv && hv.exploded)) { helpV = hv; ui.help(hv ? rideHelp() : ''); } }
    if (interiors.cur && !P.dead) ui.prompt(inTxt); // 建物の中: 外の車・ジムなどは出さない
    else ui.prompt(P.dead ? null : pr ? `${pr.name} の${pr.car.spec && pr.car.spec.name ? pr.car.spec.name : '車'}（助手席）　${touch ? '「降りる」長押し' : 'F'}: 降りる` : airTxt || chuteTxt ? airTxt || chuteTxt : pm && here ? `${touch ? '「入る」' : 'E'}: 修理（${pm.name || 'ジム'} 耐久 ${Math.max(0, Math.ceil(pm.hp / (pm.maxHp || 4200) * 100))}%）　${touch ? '「降りる」長押し' : 'F'}: 降りる` : pm ? pm.isRaf ? `ラフレシア 耐久 ${Math.max(0, Math.ceil(pm.hp / pm.maxHp * 100))}%　高度 ${Math.max(0, Math.round(pm.pos.y - heightAt(pm.pos.x, pm.pos.z)))}m　${touch ? '「降りる」長押し' : 'F'}: 降りる` : pm.isMs ? `${pm.name} 耐久 ${Math.max(0, Math.ceil(pm.hp / pm.maxHp * 100))}%　${pm.status()}　${touch ? '「降りる」長押し' : 'F'}: 降りる` : pm.isF91 ? `F91 耐久 ${Math.max(0, Math.ceil(pm.hp / pm.maxHp * 100))}%　シールド ${pm.guardOff > 0 ? '×' : Math.round(pm.guard * 100) + '%'}　ブースト ${Math.round(pm.boostE * 100)}%　最大稼働 ${pm.maxOn ? '残り ' + Math.ceil(pm.maxE * 20) + ' 秒' : pm.maxE >= 0.99 ? 'OK' : Math.round(pm.maxE * 100) + '%'}　${touch ? '「降りる」長押し' : 'F'}: 降りる` : `ジム 耐久 ${Math.max(0, Math.round(pm.hp / (pm.maxHp || 4200) * 100))}%　ブースト ${Math.round((pm.boostE ?? 1) * 100)}%　${touch ? '「降りる」長押し' : 'F'}: 降りる` : rp && (rp.ride || !here) ? rp.text : here ? `${touch ? '「入る」' : 'E'}: ${here.name}${WALK_IN.has(here.kind) && !P.car ? 'に入る' : ''}` : leisure.busy ? `${touch ? '「釣り」' : 'E'}: ${leisure.label()}` : rcar ? `${touch ? '「乗る」' : 'F'}: ${rcar.name} の車に乗る（助手席）` : nm ? `${touch ? '「乗る」' : 'F'}: ${nm.name || 'ジム'}に乗る${rj === nm ? `　${touch ? '「修理」' : 'E'} 長押し: 修理（耐久 ${Math.floor(rj.hp / (rj.maxHp || 4200) * 100)}%）` : ''}` : rj ? `${touch ? '「修理」' : 'E'} 長押し: ${rj.name || 'ジム'}を修理（耐久 ${Math.floor(rj.hp / (rj.maxHp || 4200) * 100)}%）` : nc ? `${touch ? '「乗る」' : 'F'}: ${nc.boat ? `${nc.spec.name}に乗る` : '車に乗る'}${fish ? `　${touch ? '「釣り」' : 'E'}: 釣りをする` : ''}` : fish ? `${touch ? '「釣り」' : 'E'}: 釣りをする` : null);
    if (tb.btns) { tb.btns.classList.toggle('driving', !!P.car); tb.btns.classList.toggle('nohorn', !!(P.car && P.car.bicycle)); tb.btns.classList.toggle('radio', hasRadio(P.car) || !!passRadio()); { const bd = !!(P.car && P.car.board); if (tb.bdV !== bd) { tb.bdV = bd; tb.btns.classList.toggle('board', bd); tb.btns.querySelector('[data-b="hand"]').textContent = bd ? '跳ぶ' : 'サイド'; } } tb.btns.classList.toggle('nitro', !!(P.car && P.car.nitroMax)); tb.btns.classList.toggle('pass', !!P.pass); tb.btns.classList.toggle('tank', !!(P.car && (P.car.tank || P.car.ufo || P.car.spec.fire))); tb.btns.classList.toggle('air', !!(P.car && P.car.air)); tb.btns.classList.toggle('ride', !!(rail.ride || airways.ride)); tb.root.classList.toggle('driving', !!P.car); const a = tb.btns.querySelector('[data-b="act"]'); a.hidden = !showAct; a.textContent = inAct ? interiors.btnLabel() : rj && !here && !fish && !rp ? '修理' : rp && rp.ride ? (rp.label || (rail.ride && rail.ride.sit ? '立つ' : '座る')) : rp ? (rp.lad ? rp.label : '入る') : here ? '入る' : leisure.busy && leisure.F.state === 'bite' ? '引く！' : '釣り'; tb.btns.querySelector('[data-b="enter"]').textContent = P.car || P.mech || P.pass ? '降りる' : '乗る'; { const rf = !!(P.mech && P.mech.isRaf); tb.btns.classList.toggle('raf', rf); tb.btns.classList.toggle('mech', !!P.mech); tb.root.classList.toggle('mech', !!P.mech); tb.btns.querySelector('[data-b="aim"]').classList.toggle('lit', !!(P.mech && P.touchAim)); const S7 = P.mech && P.mech.isMs ? P.mech.S : null, f9 = !!(P.mech && P.mech.isF91); const dp = !!(P.mech && P.mech.isDomP); tb.btns.classList.toggle('f91', f9 || dp || !!(S7 && S7.r)); tb.btns.classList.toggle('msx', !!(S7 && S7.fl)); tb.btns.classList.toggle('vul', hasVulcan(P.mech)); tb.btns.classList.toggle('msd', f9 || !!(S7 && (S7.fly || S7.swim)) || !!(P.mech && P.mech.swimming)); if (f9 || dp || (S7 && S7.r)) tb.btns.querySelector('[data-b="maxm"]').textContent = dp ? '目くらまし' : f9 ? '最大稼働' : S7.rb || S7.r; tb.btns.querySelector('[data-b="wpn"]').textContent = rf ? '下降' : S7 && P.mech.wr ? '体当たり' : S7 && S7.claw ? '爪' : S7 && S7.kick ? '蹴る' : S7 && S7.fist ? '殴る' : S7 && !S7.fly ? '剣' : P.mech ? 'サーベル' : '武器'; tb.btns.querySelector('[data-b="fire"]').textContent = rf ? '触手' : '攻撃'; tb.btns.querySelector('[data-b="aim"]').textContent = rf ? 'ビーム' : '構え'; } tb.btns.querySelector('[data-b="jump"]').textContent = P.mech && !(P.mech.isMs && P.mech.S.jump) ? '上昇' : 'ジャンプ'; }
    if (rp && rp.go && pressed.has('KeyE')) { rp.go(); rail.prompt = null; }
    else if (interiors.cur && interiors.near && pressed.has('KeyE')) { if (interiors.near.act !== 'exit' && interiors.near.act !== 'tv' && interiors.near.act !== 'fridge') unlock(); interiors.act(); }
    else if (here && pressed.has('KeyE')) { if (WALK_IN.has(here.kind) && !P.car) interiors.enter(here); else { unlock(); ui.openShop(here); } }
    else if (fish && pressed.has('KeyE')) { unlock(); leisure.act(); }

    // 交通・パトカー
    const focus = P.car || foot;
    foot.noBlock = !!P.ride; // 車の屋根に乗っているときは前の邪魔にならない（乗っている車は止まらずに走る）
    obstacles.length = 0;
    for (const p of peds.list) if (p.onRoad && p.far < 120) obstacles.push(p.obst || (p.obst = { body: { pos: p.pos, v: p.vel }, spec: { geo: { L: 0.6, W: 0.6 } }, speed: 0 }));
    for (const c of police.cars) obstacles.push(c);
    for (const c of places.jobCars) obstacles.push(c);
    if (net.on) for (const c of net.cars()) obstacles.push(c);
    for (const m of police.mechs) if (m.ready && !m.dead && !m.isRaf && m.pos.y < heightAt(m.pos.x, m.pos.z) + 3) obstacles.push(m.obst || (m.obst = { isFoot: true, body: { pos: m.pos, v: m.vel || (m.vel0 = new V()) }, spec: { geo: { L: 6, W: 6 } }, speed: 0 })); // 足もとに車が突っこまない
    // オンラインはホストがサーバー: ホストはみんなのまわり（srvC）の車・人を出して動かし、参加者は自分では出さない
    const srvC = net.on && net.role === 'host' ? net.world.remotes().map((r) => r.pos) : null;
    traffic.srvGuest = peds.srvGuest = net.on && net.role === 'guest';
    // サーバー設定（ホスト）: 車・人の数、参加者のまわりを動かす広さ
    { const hc = net.on && net.role === 'host' ? net.cfg : null, ar = hc ? [0.7, 1, 1.4][hc.area] : 1;
      traffic.srvK = hc ? hc.cars : 1; peds.srvK = hc ? hc.peds : 1; traffic.srvArea = ar; chunks.srvR = Math.round(190 * ar); }
    if (srvC) for (const r of net.world.remotes()) if (!r.car && r.st && !r.st.car && !r.st.pass) obstacles.push(r.obst || (r.obst = { body: { pos: r.pos, v: r.vel }, spec: { geo: { L: 0.6, W: 0.6 } }, speed: 0 })); // 歩いているほかの人の前で止まる
    traffic.update(dt, focus, camera, simTime, night, obstacles, srvC);
    GM.flames ||= new Flames(scene);
    police.update(dt);
    msHit.update(dt); // モビルスーツの体の当たり（人・車）
    if (P.msr && !P.car && !P.mech && !P.pass && !P.dead) { msCarry(P); const ps = P.person; ps.x = P.pos.x; ps.y = P.pos.y; ps.z = P.pos.z; ps.yaw = P.yaw; } // 上に立っている人の見た目も、今の機体の位置へ
    toys.update(dt);
    // 地震（チート JISHIN）: 画面がゆれ、まわりの車・物がはねる
    if (quakeT > 0) {
      quakeT -= dt;
      const k = Math.min(1, quakeT / 3);
      GM.camShake(0.35 + 0.35 * k);
      for (const c of cars) {
        const b = c.body; if (c === P.car && c.air) continue;
        if ((b.pos.x - P.pos.x) ** 2 + (b.pos.z - P.pos.z) ** 2 > 200 * 200 || b.kinematic || c.netProxy) continue;
        if (Math.random() < dt * 3) { if (b.sleeping) { if (c.ghost) traffic.unghost(c); b.wake(); } b.v.x += (Math.random() - 0.5) * 3 * k; b.v.y += Math.random() * 2.5 * k; b.v.z += (Math.random() - 0.5) * 3 * k; }
      }
      if (!P.car && !P.mech && P.onGround && Math.random() < dt * 0.6 * k) knockPlayer(new V(Math.random() - 0.5, 0, Math.random() - 0.5).normalize(), 0.6, 1);
    }
    amb.update(dt);
    { const sc = amb.sirenCars(); if (sc.length) traffic.sirens = (traffic.sirens || []).concat(sc); }

    // 物理（固定刻み）
    const all = GM.allCars();
    acc += dt;
    let n = 0;
    hitMap.clear();
    // ニトロのチート: 乗っている物だけ。降りた・切ったら速さの上限を戻す
    const nK = GM.cheats.nitro, nC = nK && P.car && !P.car.ghost ? P.car : null;
    if (nitroCar && nitroCar !== nC) { nitroCar.body.vMax = nitroCar.spec.vMax; nitroCar.nitroK = 0; nitroCar._nsw = null; nitroCar = null; }
    if (nC) { nitroCar = nC; nC.nitroK = nK; nC.body.vMax = Math.max(nC.spec.vMax || 120, NITRO_V[nK]); }
    while (acc >= FDT && n < 8) {
      for (const c of all) c.step(FDT);
      if (nC) nitroPush(nC, FDT, nK);
      world.step(FDT);
      simTime += FDT;
      for (const c of all) {
        const b = c.body;
        const dv = c.handleImpact();
        if (dv > 0.5 || b.scrape > 0) {
          let h = hitMap.get(c);
          if (!h) { h = { car: c, dv: 0, p: new V(), scrape: 0, scrapeP: new V(), v: new V(), sp: 0, other: null }; hitMap.set(c, h); }
          if (dv > h.dv) { h.dv = dv; h.p.copy(b.impactP); h.other = b.impactOther; }
          const sc = b.scrape / b.mass * 120;
          if (sc > h.scrape) { h.scrape = sc; h.scrapeP.copy(b.scrapeP); }
          h.v.copy(b.v); h.sp = c.speed;
        }
      }
      acc -= FDT; n++;
    }
    if (n === 8) acc = 0;
    if (nC && n) nitroSweep(nC, GM);
    const alpha = acc / FDT;
    hits.length = 0;
    for (const h of hitMap.values()) {
      hits.push(h);
      const c = h.car;
      c.crashCool = Math.max(0, (c.crashCool || 0) - dt);
      if (h.dv > 1.8 && !(c.crashCool > 0)) {
        c.crashCool = 0.12;
        if (c.body.pos.distanceTo(camera.position) < 160) audio.crash((h.dv - 1.2) / 12, h.p, h.dv > 3);
        if (c === P.car) { camS.shake = Math.max(camS.shake, clamp(h.dv * 0.06, 0, 1)); if (h.dv > 9) GM.damagePlayer((h.dv - 9) * 2.5); }
        // 自車がほかの車にぶつかった
        if (c === P.car && h.other && h.other.userData instanceof Vehicle && h.dv > 3) {
          const o = h.other.userData;
          if (o.cop || police.cars.includes(o)) police.crime(1.2, c.body.pos, 'copcar');
          else police.crime(0.3, c.body.pos, 'crash');
        }
      }
      if (c.ai) traffic.hit(c, h.dv);
      if (c === P.car && h.sp > 2) audio.scrape(clamp((h.scrape - 0.8) / 6, 0, 1));
    }
    if (P.car && P.car.glider && P.car.landed) { GM.stat.glide = Math.max(GM.stat.glide || 0, P.car.dist || 0); exitCar(true); }
    // バイク・自転車から投げ出される
    if (P.car && P.car.bike && P.car.thrown) {
      const c = P.car, dv = c.thrown, b = c.body, sp = Math.max(c.speed, dv);
      c.thrown = 0; exitCar(true);
      P.pos.y = b.pos.y; P.vel.copy(b.v); knockPlayer(new V(b.ax[2].x, 0, b.ax[2].z), sp * 0.6 + 2, 2.2);
      GM.damagePlayer(Math.max(0, (sp - 5) * (c.glider ? 2 : c.bicycle ? 3 : 2.6)));
      ui.toast(c.glider ? '墜落した！' : `${c.spec.name}から投げ出された！`, 1.8);
    }
    craftVsMech(dt);
    for (const c of rides.list) if (c.boom && !c.exploded) explodeCar(c, false);
    // 水没: 本当に水の中（水面より下・そこの地面が水面より低い）のときだけ。エンジンが止まり水の抵抗で止まる
    for (const c of all) {
      if (c.exploded || c.ghost || c.boat) continue;
      const b = c.body;
      const q = waterAt(b.pos.x, b.pos.z);
      if (!q || b.pos.y > q.level - 0.35) continue;
      if (q.level - heightAt(b.pos.x, b.pos.z) < 0.6) continue;
      const f = Math.exp(-1.6 * dt); b.v.x *= f; b.v.z *= f; if (b.v.y < -1) b.v.y *= f;
      if (!c.drowned) { c.drowned = true; c.engineDead = true; if (c === P.car) ui.toast('車が水没した！ 降りて泳げ（F）', 3.5); }
      c.burnT = 0; if (c.health <= 0) c.health = 1;
    }
    // 炎上と爆発
    for (const c of all) {
      if (c.exploded) continue;
      if (c.health < 100) {
        c.health = Math.max(0, c.health - 5 * dt);
        if (c.health <= 0) {
          c.engineDead = true; c.burnT = (c.burnT || 0) + dt;
          if (c === P.car && c.burnT > 0.5 && !c.warned) { c.warned = true; ui.toast('火が出ている！ すぐ降りろ（F）', 3); }
          if (c.burnT > 6) explodeCar(c, !!c.lastHitBy);
        }
      }
    }

    // 世界の読み込み
    const fp = GM.focusPos();
    chunks.update(fp.x, fp.z, P.car && P.car.air ? 8 : 4, srvC);
    lodUpdate(chunks.radius, chunks.missD, Math.hypot(camera.position.x - fp.x, camera.position.z - fp.z), dt);
    farLand.update(camera.position.x, camera.position.z, LOD.uLod.value.x, 2);
    tower.update(dt, camera.position, P);
    farCity.update(camera.position.x, camera.position.z, LOD.uLod.value.x, Q.farCity || 0, Q.farCity > 2600 ? 4 : 3);
    farWild.update(camera.position.x, camera.position.z, LOD.uLod.value.x, Q.farCity || 0, Q.radius, 1.2);
    sea.update(dt, camera.position.x, camera.position.z); if (seaFar) seaFar.update(dt, camera.position.x, camera.position.z, 1);
    sigT -= dt; if (sigT <= 0) { sigT = 0.2; chunks.updateSignals(simTime, fp.x, fp.z); }

    // 人
    peds.update(dt, net.on ? all.concat(net.cars()) : all, srvC);
    places.update(dt); msShops.update(dt);
    leisure.update(dt);
    rides.update(dt);
    secrets.update(dt);
    net.update(dt);
    rail.update(dt, camera.position, GM.night);
    airways.update(dt, camera.position);
    sharks.update(dt);
    arms.update(dt);

    // 見た目（描かない遠くの車は動かさない: オンラインのホストが、ほかの人のまわりで動かしている車）
    { const hr2 = (chunks.radius + 120) ** 2, cp = camera.position; RIDE.car = P.car; for (const c of all) if (c === P.car || c.air || c.body.pos.distanceToSquared(cp) <= hr2) c.syncVisual(alpha, true); }
    updateCamera(dt);
    camera.updateMatrixWorld(); _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // 隠れて見えない物を描かない: 建物と地面で地平線を作り、チャンク・車・人を調べる（影を落とすかもしれない物は残す）
    const occOn = CS.opt.occ !== '0' && !inBore(camera.position.x, camera.position.z, camera.position.y, 4); // 山のトンネルの中では地面が隠す計算が合わない
    if (occOn) {
      // 画面に映る方角（下を向くほど左右に広がる。45 度より下を向いたら全方位）
      camera.getWorldDirection(_cd);
      const pit = Math.asin(Math.max(-1, Math.min(1, _cd.y))), vh = camera.fov * Math.PI / 360, hh = Math.atan(Math.tan(vh) * camera.aspect);
      const ca = Math.cos(Math.abs(pit) + vh), half = Math.abs(pit) > 0.8 || ca < 0.2 ? Math.PI : Math.min(Math.PI, Math.atan(Math.tan(hh) / ca) + 0.12);
      hz.begin(camera.position.x, camera.position.y, camera.position.z, Math.atan2(_cd.x, _cd.z), half);
      shadowKeep = sun.castShadow;
      if (shadowKeep) { const sc = sun.shadow.camera; _sf.setFromProjectionMatrix(_pv.multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse)); }
      chunks.cull(hz, camera.position.x, camera.position.z, keepShadow);
    } else { hz.on = false; chunks.uncull(); }
    carLod.begin(_frustum, camera.position); blinkers.begin(camera.position, realT);
    if (blinkCar !== P.car) { if (blinkCar) { blinkCar.blink = 0; blinkCar.bk = null; } blinkCar = P.car; }
    const hideR2 = (chunks.radius + 120) ** 2;
    for (const c of all) {
      const d2 = c.body.pos.distanceToSquared(camera.position);
      // 建物の陰に完全に隠れた車は描かない（自分の車・燃えている車は別）
      if (c.special && c !== P.car && d2 > (c.bike ? 240 * 240 : 1400 * 1400)) { c.setImpostor(true); continue; } // 遠くのバイク・自転車は描かない
      if (!c.air && c !== P.car && d2 > hideR2) { c.setImpostor(true); continue; } // オンラインのホスト: ほかの人のまわりで動かしている遠くの車は描かない
      if (occOn && c !== P.car && !c.exploded && d2 > 400 && !(c.mods && (c.mods.pa || c.mods.hp))) { // 部品が高く・遠くまで出ている車は調べない
        const q = c.body.pos, r = c.cullR || 3.5, lo = c.cullR ? 0.5 : 1.2, hi = c.heli ? 4 : c.cullR ? 3.2 : 4.5;
        if (hz.hidden(q.x - r, q.x + r, q.z - r, q.z + r, q.y - lo - r * 0.3, q.y + hi) && !keepShadow(q.x - r, q.x + r, q.y - lo, q.y + hi, q.z - r, q.z + r)) { c.setImpostor(true); continue; }
      }
      // 遠くの車はまとめて描く（パトカー・燃えた車・自分の車はいつもふつうのモデル）
      // impD: まとめて描きはじめる距離（画質ごと）。その手前 15m から細かい部品を外す
      const iD = Q.impD, imp = c !== P.car && !c.exploded && !c.cop && !c.boat && !c.special && !c.spec.tank && d2 > (c._imp ? (iD - 10) * (iD - 10) : iD * iD) && carLod.add(c);
      c.setImpostor(!!imp); blinkers.add(c, d2);
      if (!imp) {
        c.setLod(d2 > (iD - 15) * (iD - 15));
        // 影は車種ごとの軽い形でまとめて描く（自分の車・改造車・特別な乗り物は本物の形で）
        const px = c !== P.car && !c.exploded && !c.cop && !c.boat && !c.special && !c.spec.tank && !c.mods && carLod.shadow(c);
        c.setShadow(!px); if (!px) c.setTireShadow(d2 < 28 * 28);
      }
    }
    carLod.end(); blinkers.end();
    updateSky(dt, realT); underwater();
    updateRain(dt);
    crowd.begin(camera.position, Math.tan(31 * Math.PI / 180) / Math.tan(camera.fov * Math.PI / 360), Q.shadow ? Q.shadowR * 1.5 : 0, fp);
    if (!P.car && !P.mech && !P.pass) {
      if (!GM.scoped) crowd.add(P.person);
      // 死んでいる: カメラは崩れた体（骨盤）を追う
      const rg = P.person.rag;
      if (rg && rg.ready) { P.pos.x = rg.p[0].x; P.pos.z = rg.p[0].z; P.pos.y = rg.p[0].y - 0.12 - 0.83 * Math.max(0, 1 - rg.t / 0.6); P.vel.set(0, 0, 0); } // 高さも追う（立った姿勢の腰 → 倒れた腰へなめらかに）
    }
    else if (P.mech && P.mech.isRaf && !P.mech.view) { // ラフレシア: てっぺんの緑のガラスの中に座っている
      const ps = P.person; P.mech.seat(_p, false);
      ps.x = _p.x; ps.y = _p.y; ps.z = _p.z; ps.yaw = P.mech.yaw; ps.sit = 1; ps.speed = ps.air = ps.lie = ps.crouch = ps.gun = ps.aim = 0;
      stepAnim(ps, dt); crowd.add(ps); ps.sit = 0;
    }
    else if (P.car && P.car.bike) {
      const ps = P.person;
      P.car.riderPose(ps);
      stepAnim(ps, dt);
      crowd.add(ps);
    }
    else if (isOpen(P.car)) { if (camState.mode !== 3 || GM.paused) { sitIn(P.person, P.car); stepAnim(P.person, dt); crowd.add(P.person); } } // 窓なしの車: 運転席に見える
    else if (P.car && P.car.boat) {
      // ボートでは乗っている姿が見える
      const ps = P.person, b = P.car.body, g = P.car.spec.geo, gp = P.car.model.group.position;
      const sz = g.jet ? -0.3 : -0.5, sx = g.jet ? 0 : 0.45;
      ps.x = gp.x + b.ax[2].x * sz + b.ax[0].x * sx; ps.z = gp.z + b.ax[2].z * sz + b.ax[0].z * sx;
      ps.y = gp.y + b.ax[1].y * (g.hullH + (g.jet ? -0.02 : 0.04)); ps.yaw = Math.atan2(b.ax[2].x, b.ax[2].z);
      ps.sit = 1; ps.steer = P.car.input.steer; ps.speed = 0; ps.air = 0; ps.lie = 0; ps.crouch = 0; ps.gun = 0;
      ps.aim = leisure.busy ? 1 : 0; ps.aimPitch = -0.12;
      stepAnim(ps, dt);
      crowd.add(ps);
    }
    // 部品の数には上限があるので、ほかのプレイヤー・店員・倒れた体を先に描く（あとだと街の人で埋まって体が欠ける）
    net.draw(crowd, dt, camera, box);
    interiors.draw(crowd, dt); // 店員
    drawCorpses(dt);
    camera.getWorldDirection(_cd);
    if (!GM.inside) { // 店の中からは街の人・電車や飛行機の客は見えない
    for (const p of peds.list) {
      if (p.far > (p.tag === 'mark' ? 400 : Q.pedVis) || (photo.on && photo.hides(p.pos))) continue;
      const dx = p.pos.x - camera.position.x, dz = p.pos.z - camera.position.z;
      if (dx * _cd.x + dz * _cd.z < -6 && p.far > 12) continue;
      if (occOn && p.far > 15) { const q = p.pos; if (hz.hidden(q.x - 0.7, q.x + 0.7, q.z - 0.7, q.z + 0.7, q.y - 0.2, q.y + 2.1) && !keepShadow(q.x - 0.7, q.x + 0.7, q.y - 0.2, q.y + 2.1, q.z - 0.7, q.z + 0.7)) continue; }
      crowd.add(p.person);
    }
    rail.drawPassengers(crowd, camera.position, dt);
    airways.draw(crowd, camera.position);
    }
    crowd.end();
    // 影
    {
      const dir = sun.userData.dir || skyU.uSun.value;
      const tex = (Q.shadowR * 2) / (Q.shadow || 512);
      const cx = Math.round(fp.x / tex) * tex, cz = Math.round(fp.z / tex) * tex;
      sun.target.position.set(cx, fp.y, cz);
      sun.position.set(cx + dir.x * 300, fp.y + dir.y * 300, cz + dir.z * 300);
      sun.castShadow = sun.intensity > 0.05 && Q.shadow > 0;
      if (Q.shadowEvery) renderer.shadowMap.needsUpdate = (frameNo % Q.shadowEvery) === 0;
    }
    // ヘッドライト
    if (P.car) {
      const car = P.car, g = car.spec.geo, sh = car.model.shape, b = car.body;
      headLight.intensity = car.lights && !(g.gone >> 4 & 1) ? 520 : 0; headLight.color.setHex(car.mods && car.mods.hc >= 0 ? car.mods.hc : 0xfff2dc);
      if (car.lights) {
        const hp = g.pos && g.pos[4], y = g.yNose + 0.05 - car.cgH + (hp ? hp.y / 100 : 0), z = sh.zF - car.comZ + 0.2 + (hp ? hp.z / 100 : 0); // ライトを動かした車は、光もそこから出す
        let dy = -1.65 - g.yNose, dz = 21.8; if (hp) { const a = hp.rx * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); [dy, dz] = [dy * c - dz * s, dy * s + dz * c]; if (Math.abs(hp.ry) > 90) dz = -dz; }
        b.localToWorld(0, y, z, headLight.position); b.localToWorld(0, y + dy, z + dz, headLight.target.position);
      }
    } else headLight.intensity = 0;
    effects.setScale(renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360)));
    if (P.car && P.car.nosFire) { // ニトロの炎
      const b = P.car.body, f = b.ax[2], z = P.car.model.shape.zR - P.car.comZ - 0.15;
      for (const s of [1, -1]) { b.localToWorld(s * P.car.spec.geo.W * 0.24, 0.3 - P.car.cgH, z, _p); effects.glow.emit(_p.x, _p.y, _p.z, b.v.x - f.x * 9, b.v.y, b.v.z - f.z * 9, 0.12, 0.35, 0.06, ...(P.car.nosC ? [0.15 + P.car.nosC.r * 3.4, 0.15 + P.car.nosC.g * 3.4, 0.15 + P.car.nosC.b * 3.4] : [0.5, 1.3, 3.5]), 0.9, 1, 0); }
    }
    // 見た目のエフェクト（服屋で選ぶ。残像は human.js の Crowd が描く）
    if (!P.dead && !GM.scoped && (P.car ? P.car.bike : !P.mech && !P.pass)) personFx(P.person, dt, effects);
    if (net.on) for (const r of net.remotes.values()) if (r.st && !r.st.dead && !r.st.mech && !r.st.pass && (!r.st.car || (r.car && r.car.bike))) personFx(r.person, dt, effects);
    wreck.update(dt);
    sealife.update(dt, camera.position, skyU.uSun.value); splash.update(dt, all, camera.position);
    effects.update(dt, all, focus, camera.position, alpha, hits);
    GM.flames.update(GM.time || 0);
    for (const m of police.mechs) if (m.m && m.m.eye) eyeUpd(m.m, m.dead ? 0 : m.pilot && !m.cpu ? 1 : m.empty ? 0 : -1, dt); // 目の光
    (GM.trails ||= new SaberTrails(scene)).update(net.on ? police.mechs.concat(net.sync.mechList()) : police.mechs, dt);
    audio.update(dt, P.car, all, camera, input.horn && !!P.car);

    // 地名
    placeT -= dt;
    if (placeT <= 0) {
      placeT = 0.5;
      const pn = placeName(fp.x, fp.z);
      if (pn.key !== placeKey) { const first = placeKey === ''; placeKey = pn.key; if (!first) ui.area(pn.name, TYPE_NAME[pn.type]); }
      const rq = roadQuery(fp.x, fp.z, 10);
      ui.el.street.textContent = rq ? streetName(rq.a, rq.i) : pn.name;
    }
    updateVehAim();
    ui.update(dt);
    hudT -= dt;
    if (hudT <= 0) { hudT = 0.5; if (hudMoney) hudMoney.textContent = G3.fmt(CS.money); if (hudFound) hudFound.textContent = CS.jobs; }
    saveT -= dt; if (saveT <= 0) { saveT = 15; save(); }
    pressed.clear();
    render();
  }
  let dbgView = null; // 開発用の自由カメラ（localhost の __city.view から）
  let dbgDrive = null; // 開発用の運転入力
  // MS の店で最初に見る向き: 正面に近くて、建物にさえぎられない所
  GM.mechShopView = (m) => {
    const H = mechH(m), y = m.pos.y + H * 0.5, d = H * 1.75, w = { m, yaw: 0.45, pitch: 0.04, zoom: 1 }; let bs = -9;
    for (const p of [0.04, 0.3, 0.55, 0.8]) for (const a of [0.45, -0.45, 0, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3, 3.14]) {
      const c = Math.cos(p) * d, x = m.pos.x + Math.sin(m.yaw + a) * c, z = m.pos.z + Math.cos(m.yaw + a) * c, Y = y + Math.sin(p) * d;
      let s = -Math.abs(a) * 0.12 - p * 0.5; for (const h of [0.1, 0.5, 0.95]) s += Math.min(1, chunks.segmentHit(m.pos.x, m.pos.y + H * h, m.pos.z, x, Y, z)); // 足もと・胴・頭が見えるか
      if (s > bs) { bs = s; w.yaw = a; w.pitch = p; }
    }
    return w;
  };
  // 修理・改造の店: 車のまわりから見る（画面の車が店のパネルに隠れないように、絵をずらす）
  function shopView() {
    const w = renderer.domElement.width, h = renderer.domElement.height, me = GM.shopMe;
    if (me && ui.isOpen && !P.car) { // 服屋: 自分を正面から見る（ドラッグで回す）
      const ps = P.person, yaw = me.yaw + ps.yaw, port = h > w * 0.9, d = me.dist * (port ? 1.35 : 1);
      _l.set(ps.x, ps.y + 0.98, ps.z);
      _p.set(_l.x + Math.sin(yaw) * Math.cos(me.pitch) * d, _l.y + Math.sin(me.pitch) * d, _l.z + Math.cos(yaw) * Math.cos(me.pitch) * d);
      const t = chunks.segmentHit(_l.x, _l.y, _l.z, _p.x, _p.y, _p.z, 0.15); if (t < 1) _p.lerpVectors(_l, _p, Math.max(Math.min(0.35, 0.9 / d), t - 0.03));
      if (!GM.inside) _p.y = Math.max(_p.y, heightAt(_p.x, _p.z) + 0.2);
      camera.position.copy(_p); camera.lookAt(_l); if (camera.fov !== 45) camera.fov = 45;
      camera.setViewOffset(w, h, port ? 0 : w * 0.22, port ? h * 0.27 : 0, w, h); camera.updateMatrixWorld();
      return;
    }
    const Z = GM.shopMech;
    if (Z && ui.isOpen && P.mech === Z.m) { // MS: 全身が入るところから見る
      const m = Z.m, H = mechH(m), port = h > w * 0.9, yaw = m.yaw + Z.yaw, d = H * Z.zoom * (port ? 2.1 : 1.75);
      _l.set(m.pos.x, m.pos.y + H * 0.5, m.pos.z);
      _p.set(_l.x + Math.sin(yaw) * Math.cos(Z.pitch) * d, _l.y + Math.sin(Z.pitch) * d, _l.z + Math.cos(yaw) * Math.cos(Z.pitch) * d);
      const t = chunks.segmentHit(_l.x, _l.y, _l.z, _p.x, _p.y, _p.z); if (t < 1) _p.lerpVectors(_l, _p, Math.max(0.3, t - 0.05));
      _p.y = Math.max(_p.y, heightAt(_p.x, _p.z) + 0.6);
      camera.position.copy(_p); camera.lookAt(_l); if (camera.fov !== 45) camera.fov = 45;
      camera.setViewOffset(w, h, port ? 0 : w * 0.22, port ? h * 0.27 : 0, w, h); camera.updateMatrixWorld();
      return;
    }
    GM.shopMech = null;
    const C = GM.shopCar;
    if (!C || !ui.isOpen || P.car !== C.car) { GM.shopCar = null; if (camera.view && camera.view.enabled) camera.clearViewOffset(); return; }
    tickCond(C.car);
    const g = C.car.spec.geo, gp = C.car.model.group.position, yaw = C.yaw + Math.atan2(C.car.body.ax[2].x, C.car.body.ax[2].z), port = h > w * 0.9;
    const d = C.dist * (port ? 1.5 : 1.15) * Math.max(1, (port ? 0.75 : 1.5) * h / w);
    _l.set(gp.x, gp.y + (g.roofH || 1.2) * 0.45, gp.z);
    _p.set(_l.x + Math.sin(yaw) * Math.cos(C.pitch) * d, _l.y + Math.sin(C.pitch) * d, _l.z + Math.cos(yaw) * Math.cos(C.pitch) * d);
    const t = chunks.segmentHit(_l.x, _l.y, _l.z, _p.x, _p.y, _p.z); if (t < 1) _p.lerpVectors(_l, _p, Math.max(0.3, t - 0.05));
    _p.y = Math.max(_p.y, heightAt(_p.x, _p.z) + 0.25);
    camera.position.copy(_p); camera.lookAt(_l); if (camera.fov !== 50) camera.fov = 50;
    camera.setViewOffset(w, h, port ? 0 : w * 0.22, port ? h * 0.27 : 0, w, h); camera.updateMatrixWorld();
  }
  // いちばん近い描画距離: 0.1m のままだと奥行きの精度が足りず、遠くの建物の重なった面がちらつく（800m 先で約 40cm）。
  // 近くに何も無いときだけ遠ざける（空の上 1m、地上 0.3m）。壁ぎわ・車内・建物の中・電車の中は 0.1m のまま
  let nearHit = false;
  const nearHitCb = () => { nearHit = true; };
  function camNear() {
    if (GM.inside) return 0.1;
    const c = camera.position, fp = GM.focusPos(), hi = c.y - heightAt(c.x, c.z), k = hi > 14 ? 3 : 1;
    if (!GM.scoped && !dbgView && c.distanceToSquared(fp) < (hi > 14 ? 25 : 6.25)) return 0.1;
    nearHit = false; chunks.queryStatics(c.x - k, c.y - k, c.z - k, c.x + k, c.y + k, c.z + k, nearHitCb);
    return nearHit || rail.ride || rail.under || airways.ride ? 0.1 : hi > 14 ? 1 : 0.3;
  }
  function render() {
    if (dbgView) { camera.position.set(dbgView[0], dbgView[1], dbgView[2]); camera.lookAt(dbgView[3], dbgView[4], dbgView[5]); camera.updateMatrixWorld(); sky.position.copy(camera.position); }
    shopView();
    // 建物の中: 遠くは壁で見えないので、描く距離を短くして軽く
    { const f = GM.inside ? 90 : wetK ? 320 : Math.max(camFar0, (Q.farCity || 0) + 1200), n = camNear(); if (camera.far !== f || camera.near !== n) { camera.far = f; camera.near = n; camera.updateProjectionMatrix(); } }
    { // 小物: 見えている区画の分をまとめる（隠す前に）
      const sc = sun.shadow.camera;
      _vf.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      if (sun.castShadow) _sf.setFromProjectionMatrix(_pv.multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse));
      chunks.pool.pack(chunks.chunks, camera.position, _vf, sun.castShadow ? _sf : null);
    }
    const hid = started ? rail.hideCity(GM.focusPos().y) : null, sunI = sun.intensity, shA = renderer.shadowMap.autoUpdate; // 地下: 街と太陽の影を描かない
    if (hid) { sun.intensity = 0; renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false; }
    ssr.begin();
    if (Q.bloom || Q.msaa || Q.ssr || cine.enabled) composer.render(); else renderer.render(scene, camera);
    if (photo.shoot && photo.on) photo.capture(renderer.domElement); // 描いた直後だけ画像にできる
    if (hid) { for (const c of hid) c.visible = true; sun.intensity = sunI; renderer.shadowMap.autoUpdate = shA; }
  }
  function titleCam(dt) {
    // タイトル: 街の上をゆっくり回る
    const a = realT * 0.04, h = heightAt(P.pos.x, P.pos.z);
    const tr = Q.radius * 0.36, th = Q.radius * 0.27;
    _p.set(P.pos.x + Math.cos(a) * tr, h + th, P.pos.z + Math.sin(a) * tr);
    // ビルの中に入らないように、見る先から手前に寄せる
    const t = chunks.segmentHit(P.pos.x, h + 30, P.pos.z, _p.x, _p.y, _p.z);
    if (t < 1) _p.set(lerp(P.pos.x, _p.x, t * 0.92), lerp(h + 30, _p.y, t * 0.92), lerp(P.pos.z, _p.z, t * 0.92));
    camera.position.copy(_p);
    camera.lookAt(P.pos.x, h + 6, P.pos.z);
    sky.position.copy(camera.position);
    updateSky(dt, realT);
    const fp = P.pos; chunks.update(fp.x, fp.z, 6); lodUpdate(chunks.radius, chunks.missD, Math.hypot(camera.position.x - fp.x, camera.position.z - fp.z), dt); farLand.update(camera.position.x, camera.position.z, LOD.uLod.value.x, 4); farCity.update(camera.position.x, camera.position.z, LOD.uLod.value.x, Q.farCity || 0, 8); farWild.update(camera.position.x, camera.position.z, LOD.uLod.value.x, Q.farCity || 0, Q.radius, 4); sea.update(dt, camera.position.x, camera.position.z, 4); if (seaFar) seaFar.update(dt, camera.position.x, camera.position.z, 4);
    sun.target.position.set(fp.x, fp.y, fp.z);
    const dir = sun.userData.dir || skyU.uSun.value;
    sun.position.set(fp.x + dir.x * 300, fp.y + dir.y * 300, fp.z + dir.z * 300);
    crowd.begin(); crowd.end();
  }

  // ---------------------------------------------------------------- 開始
  {
    const h = homePlace();
    let x = h ? h.x + (h.fx || 0) * 1.3 : 0, z = h ? h.z + (h.fz || 0) * 1.3 : 0;
    if (CS.at && isFinite(CS.at[0]) && Math.hypot(CS.at[0], CS.at[1]) < 200000) { x = CS.at[0]; z = CS.at[1]; }
    P.pos.set(x, heightAt(x, z), z);
    const t0 = performance.now();
    while (chunks.update(x, z, 40) > 0 && performance.now() - t0 < 2200) { /* 生成 */ }
    // 歩道にいなければ近くの歩道へ
    const gi = groundInfo(x, z, false);
    if (gi.onRoad) { const s = places.sidewalkSpot(3, 20, { x, z }); P.pos.set(s.x, heightAt(s.x, s.z), s.z); }
    if (h && !CS.at) { P.yaw = Math.atan2(h.fx || 0, h.fz || 1); camS.yaw = P.yaw; }
  }
  updateSky(0, 0);
  const sec = (S.best && S.best.cityJobs) || 0;
  const title = () => G3.overlay(box, `<div class="oc-title">
      <p class="oc-kicker">JUU<b>G</b>AMERS <b>T</b>OTEMO <b>A</b>HO</p>
      <h2>じゅうゲーマース<br>とてもあほ</h2>
      <p class="oc-abbr">略して <b>GTA</b></p>
      <p>どこまでも続く街を、歩いても、どの車を奪って走ってもいい。仕事でかせいで、店で買って、警察から逃げきれ。</p>
      <ul><li>所持金 <b>¥${CS.money.toLocaleString()}</b></li><li>終えた仕事 <b>${CS.jobs}</b></li></ul>
      <button class="btn btn-primary" type="button" id="oc-go">スタート</button>
      <p class="oc-small">${touch ? '左で移動、右をなぞって視点。ボタンで攻撃・乗る' : 'クリックでマウス操作になります（Esc で解除）'} · Tab でスマホ${touch ? '' : ' · コントローラーでも遊べます'}</p>
    </div>`, 'game-start');
  title(); void sec;
  $('#oc-go', box).addEventListener('click', () => {
    G3.clear(box);
    started = true; playT = performance.now(); if (msGone > 0) { msGone = 0; save(); setTimeout(() => ui.toast('登録した MS がすべてリセットされました', 6), 2500); }
    if (touch) $('#touch', box).hidden = false;
    audio.init(); audio.setVolume(CS.opt.volume);
    // 音を全部作り直したとき: サイレン・雨の音も作り直す
    audio.onRebuild = () => { police.siren = null; amb.siren = null; rainSnd = null; audio.setVolume(CS.opt.volume); };
    police.initAudio();
    ui.show(true);
    GM.setPaused(false, 'title');
    camS.init = false;
    lockPointer();
    const pn = placeName(P.pos.x, P.pos.z); placeKey = pn.key;
    ui.area(pn.name, TYPE_NAME[pn.type]);
    const ph = touch ? '右上の 📱' : 'Tab';
    ui.toast(CS.jobs === 0 ? `まずは ${ph} のスマホから「仕事」へ。お金で武器や車が買える` : `おかえり。${ph} でスマホ`, 5);
  });
  // ほかの人に向けたデバッグ用
  window.__city = { renderer, composer, ssr, cine, sun, hemi, GM, P, rail, police, amb, peds, places, traffic, ui, arms, cam: camS, view: (v) => { dbgView = v; }, sea, chunks, drive: (d) => { dbgDrive = d; },
    testCar: (type, x, z, yaw, speed = 0) => { const c = makeCar(type, 0xffffff, x, z, yaw, speed); c.owned = true; traffic.adopt(c); enterCar(c); return c; }, setHour: (h) => { GM.hour = h; envTimer = 0; }, enter: (c) => { if (P.car) exitCar(false); enterCar(c); }, tp: (x, z) => placePlayer(x, z), weather: (k) => setWeather(k) };
  // タイトルのあいだに、これから出てくる物の描画プログラムを用意しておく（出た瞬間に作ると一瞬止まる）。
  // いま隠れている物も含めて場面全部と、あとから作られる物の見本（ヘリ・標準の素材の組み合わせ）
  setTimeout(() => {
    const g = new THREE.Group(), geo = new THREE.BoxGeometry(1, 1, 1), n = geo.attributes.position.count;
    const cg = geo.clone(); cg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    const add = (m, gg = geo, inst = 0) => { const o = inst ? new THREE.InstancedMesh(gg, m, 1) : new THREE.Mesh(gg, m); if (inst > 1) o.setColorAt(0, new THREE.Color(1, 1, 1)); g.add(o); };
    g.add(police.buildHeliModel().grp);
    const mats = [];
    for (const side of [THREE.FrontSide, THREE.DoubleSide]) for (const transparent of [false, true]) for (const vertexColors of [false, true]) {
      const m = new THREE.MeshStandardMaterial({ side, transparent, vertexColors }); mats.push(m);
      add(m, vertexColors ? cg : geo); add(m, vertexColors ? cg : geo, 1); add(m, vertexColors ? cg : geo, 2);
    }
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    for (const side of [THREE.FrontSide, THREE.DoubleSide]) for (const transparent of [false, true]) for (const map of [null, tex]) for (const vertexColors of [false, true]) {
      const m = new THREE.MeshBasicMaterial({ side, transparent, map, vertexColors }); mats.push(m); add(m, vertexColors ? cg : geo);
    }
    for (const o of [rail.subs, rail.elev]) for (const m of Object.values(o.materials())) if (m && m.isMaterial) add(m, m.vertexColors ? cg : geo); // 駅の素材（模様を描くのも、近づいたときではなくここで）
    for (const m of [M.road, M.roadMark, M.walk, M.ground, M.building, M.neon, M.water, M.foliage, M.foliageWild]) { add(lodMat(m), m.vertexColors ? cg : geo); if (m === M.foliage || m === M.foliageWild) add(lodMat(m), cg, 2); } add(lodMat(M.building, true), cg); // 遠くの街との入れ替わり
    const sp = new THREE.SpriteMaterial({ map: tex }); mats.push(sp); g.add(new THREE.Sprite(sp));
    const old = renderer.getRenderTarget();
    renderer.setRenderTarget(composer.readBuffer); // 描く先で色の出し方が変わるので、本番と同じ所に向けて作る
    try { renderer.compile(scene, camera); renderer.compile(g, camera, scene); } catch (e) { console.warn(e); }
    renderer.setRenderTarget(old);
    g.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh && o.geometry !== geo && o.geometry !== cg) o.geometry.dispose(); });
    for (const m of mats) m.dispose(); geo.dispose(); cg.dispose(); tex.dispose();
  }, 300);
  last = performance.now();
  requestAnimationFrame(frame);
}
boot();
