// モデル図鑑（スマホの「図鑑」タブから開く）。ゲームで使っている 3D モデルを回して見て、性能や説明を読める。
// 画面と操作は g3d.js の G3D.modelBook。ここでは中身（モデルの作り方・説明・見つけたかどうか）を決める。
// 見つけたもの: CS.seen（GM.seen で記録）。街にいつもあるものは最初から見られる。
// ジム・ドムとチートでしか出ない乗り物は、ゲームの中で見る（出す・乗る）までは「？？？」
import * as THREE from 'three';
import { CARS } from './cars.js';
import { buildCarModel } from './carmodel.js';
import { RIDES } from './aircraft.js';
import { BOATS } from './boat.js';
import { buildAirliner } from './airport.js';
import { loadMechAsset, buildMech, Mech } from './mech.js';
import { loadF91Asset, buildF91 } from './f91model.js';
import { MS_INFO, loadMsAsset, buildMs } from './msmodel.js';
import { MS_KEYS } from './ms7.js';
import { loadDomAsset, buildDom, Dom } from './dom.js';
import { Crowd, makePerson, randomLook, copLook } from './human.js';
import { LINES } from './rail.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const dl = (rows) => `<dl>${rows.filter(Boolean).map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
const ul = (a) => `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
const p = (t) => `<p>${esc(t)}</p>`;
const CREDIT = '<p class="mbk-sub">モデリング：じゅうゲーマース2</p>'; // ジム・ドムのモデルの作者
const kg = (m) => (m >= 10000 ? `${(m / 1000).toFixed(m >= 100000 ? 0 : 1)} t` : `${m.toLocaleString('ja-JP')} kg`);

// エンジンの性能（トルクの表 [[回転数, Nm]] から最大出力と最大トルク）
function engine(spec) {
  const tq = spec.torque;
  if (!Array.isArray(tq) || !tq.length || !Array.isArray(tq[0])) return null;
  let ps = 0, nm = 0, at = 0;
  for (const [rpm, t] of tq) { const w = (t * rpm * Math.PI * 2) / 60 / 735.5; if (w > ps) { ps = w; at = rpm; } nm = Math.max(nm, t); }
  return { ps: Math.round(ps / 5) * 5, nm: Math.round(nm), at };
}
const DRIVE = ['後輪駆動', '前輪駆動', '四輪駆動'];
function carRows(spec) {
  const e = engine(spec);
  return [
    ['重さ', kg(spec.mass)],
    e && ['最大出力', `${e.ps.toLocaleString('ja-JP')} ps`],
    e && ['最大トルク', `${e.nm.toLocaleString('ja-JP')} Nm`],
    spec.redline && ['回転の上限', `${spec.redline.toLocaleString('ja-JP')} rpm`],
    spec.gears && ['ギア', `${spec.gears.length} 速`],
    spec.drive != null && !spec.tank && ['駆動方式', DRIVE[spec.drive] || '—'],
    spec.geo && ['全長 × 全幅', `${spec.geo.L.toFixed(1)} × ${spec.geo.W.toFixed(1)} m`],
  ];
}

// 説明（ゲームの中で読める情報だけ。隠し要素の出し方は書かない）
const CAR_TEXT = {
  coupe: '軽量で速い 2 ドアのスポーツカー。コーナリングも得意で、街で一番人気の車。',
  sedan: '標準的な 4 ドアセダン。癖が無く運転しやすい。パトカーのベース車両でもある。',
  hatch: '小型のハッチバック。ターボ付きで、見た目以上に良く走る。',
  suv: '大型の四輪駆動 SUV。坂道や砂浜でも力強く進む。',
  muscle: '大排気量のマッスルカー。アクセルを踏み過ぎると後輪が滑り出す。',
  pickup: '荷台付きのピックアップトラック。重量級で力強い。',
  van: '荷物運搬用のバン。救急車のベース車両でもある。',
  truck: '箱型のトラック。車重があり、停止距離が長い。',
  taxi: '街を走るタクシー。乗車するとタクシーの仕事が出来る。',
};
const RIDE_TEXT = {
  heli: ['ヘリポートのあるビルの屋上に置かれた小型ヘリ。空中で静止したり、低速で移動したり出来る。', ['上昇・下降', '機体を傾けて前後左右に移動']],
  moto: ['歩道に停めてあるバイク。速く、小回りが利く。', ['ウィリー出来るほどの加速力']],
  bicycle: ['歩道に停めてある自転車。静かで、漕いだ分だけ進む。', ['エンジン音が無い']],
  board: ['動作の一覧からいつでも乗れるスケボー。跳んで回って、柵やベンチのふちを滑れる。板の絵柄は実績で増える。', ['技をつなぐと点が増える', 'どこでも出せる']],
  kick: ['歩道に停めてある立ち乗りの電動キックボード。小さな車輪で静かに走る。', ['電気モーターで静か', '小回りが利く']],
  snow: ['雪山で動作の一覧から出せるスノーボード。斜面を滑り、跳んで宙返りや回転の技が出来る。', ['姿勢を低くすると速い', '技をつなぐと点が増える']],
  ski: ['雪山で動作の一覧から出せるスキー。両手のストックで平らな所も進める。', ['ハの字にして止まる', '宙返りの技が出来る']],
  glider: ['山の斜面や屋上のふちから飛び立つハンググライダー。速さと高さを交換しながら滑空する。', ['上昇気流で高く昇れる', '飛び降りた途中からでも使える']],
  ufo: ['銀色の円盤。宙に浮き、何処へでも飛んで行ける。', ['牽引ビームで車や人を吸い上げる']],
  jet: ['高速の戦闘機。滑走して離陸し、空中戦が出来る。', ['追尾ミサイル', 'スロットルは離しても維持']],
  blimp: ['空にゆっくりと浮かぶ大型の飛行船。', ['高高度を低速で飛行']],
  prop: ['小型のプロペラ機。戦闘機より低速で扱い易い。', ['滑走路が無くても道路から離陸可能']],
  balloon: ['ゴンドラ付きの熱気球。風に流されながら上昇・下降する。', ['バーナーで上昇']],
  hover: ['空気のクッションで浮上して走るホバークラフト。陸上も水上も進める。', ['水上もそのまま走行可能']],
};
const BOAT_TEXT = {
  jetski: '海辺に置かれた水上バイク。軽量で、波の上でよく跳ねる。',
  motorboat: '海辺に置かれたモーターボート。波を切って進む。',
};

export function openModelBook(GM) {
  const G3D = window.G3D, CS = GM.CS;
  if (!G3D || !G3D.modelBook || GM._book) return;
  const seen = CS.seen || {};
  const items = [];
  const has = (k) => !!seen[k];
  const add = (o) => items.push(o);
  const carModel = (spec, color) => (spec.buildModel ? spec.buildModel(color) : buildCarModel(spec, color, { plateTex: GM.M.plateTex, darkRims: !!(spec.geo && spec.geo.sporty) })).group;
  const spin = (m) => (m && m.wheels ? m : null);

  // ---- 車（街を走っている）
  const CAR_COL = { coupe: 0xc81e1e, sedan: 0x2b4f8a, hatch: 0xf0b400, suv: 0x2b2f36, muscle: 0x1f9a4a, pickup: 0x8a5a2a, van: 0xe8e8e4, truck: 0xd8d8d4, taxi: 0xf2c200 };
  for (const k of ['coupe', 'sedan', 'hatch', 'suv', 'muscle', 'pickup', 'van', 'truck', 'taxi']) {
    const s = CARS[k];
    add({ id: k, cat: 'car', name: s.name, sub: s.desc, info: p(CAR_TEXT[k] || '') + dl(carRows(s)), build: () => carModel(s, CAR_COL[k]) });
  }
  // ---- 特別な車（警察・救急・戦車）
  add({
    id: 'patrol', cat: 'special', name: 'パトカー', sub: 'メリディアンがもと',
    info: p('街を巡回する警察車両。追跡中は屋根の警光灯が光る。') + dl(carRows(CARS.sedan)),
    build: () => {
      const model = buildCarModel(CARS.sedan, 0x0d0f14, { plateTex: GM.M.plateTex });
      GM.police.livery({ spec: CARS.sedan, model });
      return model.group;
    },
  });
  add({
    id: 'ambulance', cat: 'special', name: '救急車', sub: 'カーゴがもと',
    info: p('倒れた人の元へサイレンを鳴らして駆け付ける。救急隊員が降りて手当てをする。') + dl(carRows(CARS.van)),
    build: () => {
      const model = buildCarModel(CARS.van, 0xf2f2f2, { plateTex: GM.M.plateTex });
      GM.amb.livery({ spec: CARS.van, model });
      return model.group;
    },
  });
  add({
    id: 'tank', cat: 'special', name: CARS.tank.name, sub: CARS.tank.desc, locked: !has('tank'), lockText: 'まだ見ていません',
    info: p('分厚い装甲の戦車。砲塔を旋回させて主砲を撃てる。車に衝突しても止まらない。') + dl([['重さ', kg(CARS.tank.mass)], ['武器', '主砲']]),
    build: () => CARS.tank.buildModel(0x4d5636).group,
  });
  // ---- チートでしか出ない車（出したことがある物だけ）
  const FUN_COL = [0xd0141e, 0x1f5fd0, 0xf0b400, 0x18a058, 0x8a2fd0, 0xe86a1a];
  Object.keys(CARS).filter((k) => CARS[k].fun).forEach((k, i) => {
    const s = CARS[k];
    add({ id: k, cat: 'fun', name: s.name, sub: s.desc, locked: !has(k), lockText: 'まだ見ていません', info: p(s.desc) + dl(carRows(s)), build: () => carModel(s, FUN_COL[i % FUN_COL.length]) });
  });
  // ---- 空の乗り物・バイク
  const RIDE_COL = { heli: 0xf2f2f0, moto: 0xc81e1e, bicycle: 0x2a7aff, kick: 0x19c2a0, snow: 0xff4d2e, ski: 0x1fa8ff, glider: 0xff4b2b, board: 0xe63a2e, ufo: 0xb9c1ca, jet: 0x6f7a86, blimp: 0xc81e1e, prop: 0xd0141e, balloon: 0x8a2fd0, hover: 0xe8c21a };
  const COMMON_RIDES = { heli: 1, moto: 1, bicycle: 1, board: 1, kick: 1, snow: 1, ski: 1, glider: 1 };
  for (const k of ['moto', 'bicycle', 'kick', 'board', 'snow', 'ski', 'glider', 'heli', 'ufo', 'jet', 'prop', 'blimp', 'balloon', 'hover']) {
    const s = RIDES[k], [txt, feat] = RIDE_TEXT[k];
    const lock = !COMMON_RIDES[k] && !has(k);
    add({
      id: 'r_' + k, cat: ['moto', 'bicycle', 'kick', 'board', 'snow', 'ski'].includes(k) ? 'bike' : 'air', name: s.name, sub: k === 'heli' ? 'ヘリポートの屋上' : k === 'board' || k === 'glider' ? '動作の一覧' : k === 'snow' || k === 'ski' ? '雪山' : k === 'moto' || k === 'bicycle' || k === 'kick' ? '歩道' : '空の乗り物',
      locked: lock, lockText: 'まだ見ていません',
      info: p(txt) + dl([['重さ', kg(s.mass)]]) + `<h5>とくちょう</h5>${ul(feat)}`,
      build: () => s.buildModel(RIDE_COL[k]).group,
    });
  }
  add({
    id: 'airliner', cat: 'air', name: '旅客機', sub: '空港を結ぶ定期便',
    info: p('島の空港同士を結ぶ大型旅客機。空港で搭乗すると、別の空港まで空の旅が出来る。尾翼の色は出発した空港の色。') + dl([['重さ', kg(RIDES.liner.mass)], ['乗り方', '空港の搭乗口']]),
    build: () => buildAirliner(0x1f6fd0, {}).group,
  });
  // ---- 水の乗り物
  for (const k of Object.keys(BOATS)) {
    const s = BOATS[k];
    add({ id: 'b_' + k, cat: 'water', name: s.name, sub: '海辺', info: p(BOAT_TEXT[k] || '海辺に置かれた船。') + dl([['重さ', s.mass ? kg(s.mass) : '—']]), build: () => s.buildModel(k === 'jetski' ? 0xd0141e : 0xf2f2f0).group });
  }
  // ---- 電車（路線ごとの色）
  for (const L of LINES) {
    if (!L.ok || !L.geo || !GM.rail) continue;
    add({
      id: 'train' + L.id, cat: 'train', name: L.name, sub: L.elev ? '高架の電車' : '地下鉄',
      info: p(L.elev ? '街の上を走る高架鉄道。駅で待てば 2 分間隔で来る。' : '地下を走る地下鉄。入口の階段から駅へ降りられる。') + dl([['線の色', L.hex], ['走る所', L.elev ? '高架' : '地下']]),
      build: () => {
        const g = new THREE.Group();
        const tr = GM.rail.makeTrain(L, 1, 0, g);
        tr.cars.forEach((c, i) => { if (i) g.remove(c.grp); });
        tr.cars[0].grp.visible = true;
        return g;
      },
    });
  }
  // ---- 人（1 人だけの Crowd で描く。毎フレーム書きこむ）
  const person = (look) => {
    let crowd = null, me = null;
    return {
      fit: { r: 1.15, cy: 0.9 },
      build: () => { const g = new THREE.Group(); crowd = new Crowd(g, 1); me = makePerson(look); me.yaw = 0; me.ph = 0; return g; },
      tick: () => { if (!crowd) return; crowd.begin(); crowd.add(me); crowd.end(); },
    };
  };
  add({ id: 'me', cat: 'people', name: 'あなた', sub: '主人公', info: p('この街で暮らす主人公。服や髪型は服屋か自宅のクローゼットで変えられる。') + dl([['体力', `${CS.maxHp || 100}`], ['所持品', '武器・お金・車']]), ...person(CS.look) });
  add({ id: 'citizen', cat: 'people', name: '市民', sub: '街を歩く人', info: p('街を歩く人々。服・髪型・体格は一人一人違う。信号を守って横断歩道を渡る。') + `<h5>とくちょう</h5>${ul(['開く度に見た目が変わる', '雨の日は傘を差す人もいる'])}`, ...person(randomLook()) });
  add({ id: 'cop', cat: 'people', name: '警官', sub: '警察', info: p('紺の制服の警官。罪を犯すと追い掛けて来る。手配度が上がる程、数が増える。'), ...person(copLook()) });
  if (GM.amb && GM.amb.medicLook) add({ id: 'medic', cat: 'people', name: '救急隊員', sub: '救急車で来る', info: p('救急車で駆け付け、倒れた人の手当てをする。'), ...person(GM.amb.medicLook()) });
  // ---- 生き物
  if (GM.sharks) {
    let sk = null;
    add({
      id: 'shark', cat: 'animal', name: 'サメ', sub: '沖の海',
      info: p('陸から遠く離れた沖に出ると周囲を回り始め、やがて襲って来る。ボートに乗っていても油断出来ない。') + dl([['出る所', '陸から遠い沖']]),
      build: () => { sk = GM.sharks.make(); return sk.g; },
      tick: (g, t) => { if (sk && sk.tail) sk.tail.rotation.y = Math.sin(t * 5) * 0.35; },
    });
  }
  // ---- モビルスーツ（ゲームの中で見るまで見られない）
  add({
    id: 'gym', cat: 'ms', name: 'ジム', sub: 'モビルスーツ', locked: !has('gym'), lockText: 'まだ見ていません',
    info: CREDIT + p('白と赤の量産型モビルスーツ。全高 18 m。盾を構え、ビームライフルで射撃して来る。接近するとビームサーベルで斬り掛かる。') + dl([['全高', '18 m'], ['動き', '歩行・ブースト飛行']]) + `<h5>武器</h5>${ul(['ビームライフル', 'ビームサーベル', '盾'])}`,
    build: async () => {
      const m = buildMech(await loadMechAsset());
      if (m.bones.saber) m.bones.saber.visible = false;
      if (m.bones.beamgun) m.bones.beamgun.visible = true;
      // ゲームと同じ立ち姿（Mech の pose を、止まって前を向いた状態で何度か回してばねを落ち着かせる）
      const f = Object.assign(Object.create(Mech.prototype), { m, ph: 0, aimK: 0, recoil: 0, flinch: 0, pos: new THREE.Vector3(), yaw: 0, sp: {}, sv: {} });
      const Q = { walk: 0, crouch: 0, lean: 0, slashArm: 0, saber: false, limp: 0, roll: 0, thrust: 0 }, fp = new THREE.Vector3(0, 0, 200);
      for (let i = 0; i < 90; i++) f.pose(Q, fp, 0);
      return m.root;
    },
  });
  add({
    id: 'dom', cat: 'ms', name: 'ドム', sub: 'モビルスーツ', locked: !has('dom'), lockText: 'まだ見ていません',
    info: CREDIT + p('黒と紫の重モビルスーツ。全高 18.6 m。脚部のスカートからジェットを噴射して地面を滑るように走り、水上も進む。3 機（ガイア・マッシュ・オルテガ）で連携し、縦一列に並んで突撃して来る。') + dl([['全高', '18.6 m'], ['動き', 'ホバー走行・跳躍']]) + `<h5>武器</h5>${ul(['ジャイアント・バズ', 'ヒート・サーベル', '胸部の拡散ビーム砲（目眩まし）'])}`,
    build: async () => {
      const m = buildDom(await loadDomAsset());
      // ゲームと同じ中腰の構え（Dom の pose を止まった状態で回す）
      const f = Object.assign(Object.create(Dom.prototype), {
        m, pos: new THREE.Vector3(), vel: new THREE.Vector3(), acc: new THREE.Vector3(), yaw: 0, aimAt: null, aimK: 0, flinch: 0, sp: {}, sv: {}, t: 0, eyeX: 0,
        boot: 0, sweep: null, recoil: 0, drawT: -1, saber: false, heat: 0, la: { lp: 0.3, ly: 0, lz: 1.25, el: -Math.PI / 2 }, bd: new THREE.Vector3(-0.15, 0.55, -0.82).normalize(),
      });
      for (let i = 0; i < 90; i++) { f.t += 1 / 60; f.pose(1 / 60); }
      try { f.aimWeapons(); } catch (e) { /* 向きはそのまま */ }
      return m.root;
    },
  });

  if (has('f91')) add({ // 図鑑にも、見るまでは出さない
    id: 'f91', cat: 'ms', name: 'F91', sub: 'モビルスーツ', locked: false,
    info: '<p class="mbk-sub">モデリング：<a href="https://sketchfab.com/3d-models/f91-gundam-76de079c2d5e4c569884df89e6af63d1" target="_blank" rel="noopener">F91 Gundam</a>（JUSTGAME）／ <a href="https://creativecommons.org/licenses/by/4.0/deed.ja" target="_blank" rel="noopener">CC BY 4.0</a>・関節の追加などの改変あり</p>' + p('白と青の小型モビルスーツ。全高 15.2 m。軽くて素早く、左腕のビームシールドで正面の攻撃を防ぐ。背中の 2 門のヴェスバーを脇の下から前へ向けて撃つ。最大稼働に入ると肩のフィンが開き、残像を残しながら動き、相手の誘導や照準を狂わせる。') + dl([['全高', '15.2 m'], ['動き', '歩行・ブースト飛行']]) + `<h5>武器</h5>${ul(['ビームライフル', 'ヴェスバー 2 門', 'ビームサーベル', 'ビームシールド', '頭部バルカン'])}`,
    build: async () => buildF91(await loadF91Asset()).root,
  });

  // 追加の 8 機（ms7.js）。図鑑にも、見るまでは出さない
  const MSD = {
    nu: ['白と黒のモビルスーツ。背中の 6 基のフィン・ファンネルを飛ばし、ロックオンした敵を囲んで撃ち続ける。ロックオンしていない間はファンネルが機体を囲み、攻撃を受けるとバリアで防ぐ。', '歩行・ブースト飛行', ['ビームライフル', 'バズーカ', 'ビームサーベル', 'フィン・ファンネル 6 基', '頭部バルカン']],
    sinanju: ['赤い高速機。大きな翼の推進器で素早く向きを変えながら飛ぶ。高機動に入ると赤い光の尾を引いて、さらに速くなる。', '歩行・ブースト飛行', ['ビームライフル', '高出力ビーム', 'ビームサーベル', '盾']],
    xi: ['全高 26 m の大型機。肩の装甲を開き、背中の翼を広げる飛行形態に変形すると、とても速く飛べる。敵を 1 発ずつ追いかけるファンネル・ミサイルを、全身から一斉に撃つ。', '歩行・ブースト飛行・変形', ['ビームライフル', '肩の大型ビーム 2 門', 'ファンネル・ミサイル 18 発', 'ビームサーベル', '頭部バルカン']],
    god: ['格闘が得意な機体。地上を高速で走り、大きく跳ぶ。右手に力をためて突っこむ必殺技は、ビルも壊す。', '高速走行・ジャンプ', ['拳と蹴り', 'マシンキャノン', 'ビームソード', '必殺技', '頭部バルカン']],
    gouf: ['青い地上戦用の機体。ワイヤーをビルや敵に掛けて、自分の体を引き寄せて動く。', '歩行・ダッシュ・ジャンプ・ワイヤー', ['ガトリング', '3 連装砲', 'ヒート・ソード', 'ワイヤー']],
    fau: ['全身に火器と推進剤のタンクを積んだ重い機体。一斉射撃で撃ち切ると装備を捨てて、身軽になる。', '歩行・ブースト飛行', ['ビーム・マグナム', '両腕のガトリング', 'ミサイルとバズーカの一斉射撃', 'ビームサーベル', '頭部バルカン']],
    zeta: ['変形する白と青の機体。約 1 秒でウェイブライダーになり、見ている方へ高速で飛ぶ。飛びながらでも変形できる。', '歩行・ブースト飛行・変形して高速飛行', ['ビームライフル', 'ビームサーベル', '体当たり（ウェイブライダー）', '盾', '頭部バルカン']],
    bigzam: ['全高 59.6 m の巨大なモビルアーマー。中央の大型メガ粒子砲を 2 秒間照射し、胴のまわりの 26 門からはビームを放射状に撃つ。I フィールドで、離れた所からのビームを防ぐ。', '歩行・ブースト飛行', ['大型メガ粒子砲', '周囲のメガ粒子砲 26 門', '足の蹴り', 'I フィールド']],
    psycho: ['全高 40 m の大型機。手足と盾が動いて、空を飛ぶモビルフォートレスに変形する。I フィールドで、離れた所からのビームを防ぐ。', '歩行・ブースト飛行・変形', ['腹の拡散メガ粒子砲 3 門', '指のビーム砲 10 門', '頭部の小型ビーム砲 2 門', '拳', '盾', 'I フィールド']],
    acguy: ['水の中が得意な機体。地上では歩きとジャンプで動き、海や湖では速く泳ぐ。', '歩行・ダッシュ・ジャンプ・潜水', ['腕のビーム', '頭のバルカン', '収納式の爪']],
  };
  for (const k of MS_KEYS) if (has('ms_' + k)) { const I = MS_INFO[k], [t, mv, w] = MSD[k]; add({
    id: 'ms_' + k, cat: 'ms', name: I.name, sub: k === 'bigzam' ? 'モビルアーマー' : 'モビルスーツ', locked: false,
    info: (I.from ? `<p class="mbk-sub">モデリング：${esc(I.by)}（${I.from}）・関節の追加や色の変更などの改変あり</p>` : `<p class="mbk-sub">${I.wp && !GM.cheats.hml ? `モデリング：${esc(I.by)}・関節の追加や軽量化などの改変あり</p>` : `${I.wp ? `モデリング：${esc(I.by)}</p><p class="mbk-sub">${I.wp.n}:${esc(I.wp.by)}（<a href="${I.wp.url}" target="_blank" rel="noopener">元のモデル</a>）` : `モデリング：<a href="${I.url}" target="_blank" rel="noopener">元のモデル</a>（${esc(I.by)}）`}／ <a href="https://creativecommons.org/licenses/by/4.0/deed.ja" target="_blank" rel="noopener">CC BY 4.0</a>・関節の追加や軽量化などの改変あり</p>`}`) + p(t) + dl([['全高', `${I.h} m`], ['動き', mv]]) + `<h5>武器</h5>${ul(w)}`,
    build: async () => buildMs(await loadMsAsset(k)).root,
  }); }

  const cats = [
    { id: 'car', name: '車' }, { id: 'special', name: '特別な車' }, { id: 'fun', name: '珍しい車' },
    { id: 'bike', name: 'バイク・自転車' }, { id: 'air', name: '空の乗り物' }, { id: 'water', name: '水の乗り物' }, { id: 'train', name: '電車' },
    { id: 'people', name: '人' }, { id: 'animal', name: '生き物' }, { id: 'ms', name: 'モビルスーツ' },
  ];
  GM.setPaused(true, 'book');
  if (document.pointerLockElement) document.exitPointerLock();
  GM._book = G3D.modelBook({
    THREE, box: GM.box, title: '街の図鑑', cats, items,
    onClose: () => { GM._book = null; GM.setPaused(false, 'book'); },
  });
}

// 見つけた数（スマホのタブに出す）
export function bookCount(GM) {
  const s = GM.CS.seen || {};
  const lockable = ['tank', 'gym', 'dom', 'ufo', 'jet', 'prop', 'blimp', 'balloon', 'hover', ...Object.keys(CARS).filter((k) => CARS[k].fun)];
  return { found: lockable.filter((k) => s[k]).length, all: lockable.length };
}
