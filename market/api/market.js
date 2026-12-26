// じゅうゲーマース2。公式サイトのカードマーケット API（Vercel Functions + Upstash Redis）
//
// コインとカードは各自のブラウザ（localStorage）に保存したまま。サーバーが持つのは
//   - 出品中のカード            mk:open  (hash  出品ID → JSON {c カード, p 値段, s 出品者ハッシュ, i 表示ID, t 出品時刻})
//   - 出品者ごとの出品数        mk:cnt   (hash  出品者ハッシュ → 数)
//   - 受け取り箱                mk:in:<出品者ハッシュ> (hash  受け取りID → JSON)
//     売れた（sold）、買った（buy）、取り下げ・期限切れで戻った（return）。ブラウザが受け取って反映したら ack で消す
// だけ。買う・取り下げは Lua で「まだ同じ出品があれば消して受け取り箱に入れる」を一度にやるので、
// 同じ出品を 2 人が同時に買っても片方だけが成功する。
//
// 本人確認はブラウザが作る秘密のキー（32 桁の 16 進）。サーバーにはその SHA-256 だけを置く。
import { createHash, randomBytes } from "node:crypto";

const R_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const R_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ORIGINS = ["https://riseusagi.github.io", "http://localhost:5190", "http://127.0.0.1:5190"];
const CARDS_URL = "https://riseusagi.github.io/cards.json";
// 最低価格はどのカードも 1（マーケットで買ったカードではレア度のコインは出ないので、安くても抜け道にならない）
const MIN_PRICE = 1;
const RARITIES = ["N", "R", "SR", "SSR", "UR", "LEGEND"];
const MAX_PRICE = 999999999;
const PER_SELLER = 20; // 1 人が同時に出品できる数
const TOTAL = 3000; // 全体の出品数の上限
const TTL = 7 * 24 * 3600 * 1000; // 出品の期限（過ぎたら出品者に戻す）
const INBOX_TTL = 90 * 24 * 3600; // 受け取り箱は最後の書き込みから 90 日で消える
const OPEN = "mk:open", CNT = "mk:cnt", inbox = (h) => "mk:in:" + h;

async function redis(cmd) {
  const r = await fetch(R_URL, { method: "POST", headers: { Authorization: `Bearer ${R_TOKEN}` }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error("redis: " + j.error);
  return j.result;
}
async function pipeline(cmds) {
  if (!cmds.length) return [];
  const r = await fetch(R_URL + "/pipeline", { method: "POST", headers: { Authorization: `Bearer ${R_TOKEN}` }, body: JSON.stringify(cmds) });
  const j = await r.json();
  for (const x of j) if (x.error) throw new Error("redis: " + x.error);
  return j.map((x) => x.result);
}

// 出品する（出品者ごとの数と全体の数の上限つき）
const LUA_LIST = `
if redis.call('HLEN', KEYS[1]) >= tonumber(ARGV[5]) then return -2 end
if tonumber(redis.call('HGET', KEYS[2], ARGV[3]) or '0') >= tonumber(ARGV[4]) then return -1 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('HINCRBY', KEYS[2], ARGV[3], 1)
return 1`;
// 出品を取る（買う・取り下げ・期限切れ）。読んだときと同じ中身がまだあれば消して、受け取り箱に入れる
const LUA_TAKE = `
if redis.call('HGET', KEYS[1], ARGV[1]) ~= ARGV[2] then return 0 end
redis.call('HDEL', KEYS[1], ARGV[1])
if redis.call('HINCRBY', KEYS[2], ARGV[3], -1) <= 0 then redis.call('HDEL', KEYS[2], ARGV[3]) end
redis.call('HSET', KEYS[3], ARGV[4], ARGV[5])
redis.call('EXPIRE', KEYS[3], ARGV[8])
if ARGV[6] ~= '' then
  redis.call('HSET', KEYS[4], ARGV[6], ARGV[7])
  redis.call('EXPIRE', KEYS[4], ARGV[8])
end
return 1`;
// to: 受け取り箱 [{h 出品者ハッシュ, f 受け取りID, v 中身}]（1 つか 2 つ）
async function take(id, raw, seller, to) {
  const [a, b] = to;
  const keys = [OPEN, CNT, inbox(a.h), inbox((b || a).h)];
  const args = [id, raw, seller, a.f, JSON.stringify(a.v), b ? b.f : "", b ? JSON.stringify(b.v) : "", String(INBOX_TTL)];
  return (await redis(["EVAL", LUA_TAKE, "4", ...keys, ...args])) === 1;
}

// カードの一覧は公開サイトの cards.json を正とする（10 分キャッシュ）
let cardsCache = { at: 0, by: null };
async function cardsBy() {
  if (cardsCache.by && Date.now() - cardsCache.at < 600000) return cardsCache.by;
  try {
    const j = await (await fetch(CARDS_URL, { cache: "no-store" })).json();
    cardsCache = { at: Date.now(), by: Object.fromEntries(j.cards.map((c) => [c.id, c])) };
  } catch (e) {
    if (!cardsCache.by) throw e;
  }
  return cardsCache.by;
}
// 動画のカードと LEGEND だけ（LEGEND 以外の隠しカードは出品できない）
const tradable = (c) => c && RARITIES.includes(c.rarity) && (c.id === "sp-legend" || (!c.hidden && c.kind !== "special"));

const sha = (s) => createHash("sha256").update(s).digest("hex");
const newId = () => Date.now().toString(36) + randomBytes(3).toString("hex");

// 出品をすべて読む。期限切れは出品者の受け取り箱に戻す
async function readOpen() {
  const flat = (await redis(["HGETALL", OPEN])) || [];
  const now = Date.now(), out = [];
  for (let i = 0; i < flat.length; i += 2) {
    const id = flat[i], raw = flat[i + 1];
    let l;
    try { l = JSON.parse(raw); } catch { continue; }
    if (now - l.t > TTL) {
      await take(id, raw, l.s, [{ h: l.s, f: "x:" + id, v: { t: "return", why: "expire", c: l.c, p: l.p, at: now } }]).catch(() => {});
      continue;
    }
    out.push({ id, raw, ...l });
  }
  return out;
}
const pub = (l) => ({ id: l.id, c: l.c, p: l.p, i: l.i, t: l.t });

function send(res, status, body) {
  res.status(status).setHeader("Cache-Control", "no-store").json(body);
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (!R_URL || !R_TOKEN) return send(res, 503, { error: "not_ready" });

  try {
    if (req.method === "GET") {
      const list = await readOpen();
      return send(res, 200, { now: Date.now(), ttl: TTL, listings: list.map(pub) });
    }
    if (req.method !== "POST") return send(res, 405, { error: "method" });

    // 書き込みは IP ごとに 1 分 60 回まで（IP はハッシュにして 2 分で消える）
    const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim();
    const rl = "mk:rl:" + sha(ip).slice(0, 16) + ":" + Math.floor(Date.now() / 60000);
    const [n] = await pipeline([["INCR", rl], ["EXPIRE", rl, "120"]]);
    if (n > 60) return send(res, 429, { error: "slow_down" });

    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (!/^[0-9a-f]{32}$/.test(b.key || "")) return send(res, 400, { error: "bad_key" });
    const me = sha(b.key), sid = me.slice(0, 6);

    if (b.a === "sync") {
      const ack = (Array.isArray(b.ack) ? b.ack : []).filter((f) => typeof f === "string" && f.length < 40).slice(0, 200);
      if (ack.length) await redis(["HDEL", inbox(me), ...ack]);
      const [flat, open] = await Promise.all([redis(["HGETALL", inbox(me)]), readOpen()]);
      const box = [];
      for (let i = 0; i < (flat || []).length; i += 2) {
        try { box.push({ f: flat[i], ...JSON.parse(flat[i + 1]) }); } catch { /* 壊れた行は無視 */ }
      }
      return send(res, 200, { sid, inbox: box, mine: open.filter((l) => l.s === me).map(pub), limit: PER_SELLER });
    }

    if (b.a === "list") {
      const card = (await cardsBy())[b.card];
      if (!tradable(card)) return send(res, 400, { error: "bad_card" });
      const p = Number(b.price);
      if (!Number.isInteger(p) || p < MIN_PRICE || p > MAX_PRICE) return send(res, 400, { error: "bad_price", min: MIN_PRICE, max: MAX_PRICE });
      const id = newId();
      const l = { c: card.id, p, s: me, i: sid, t: Date.now() };
      const r = await redis(["EVAL", LUA_LIST, "2", OPEN, CNT, id, JSON.stringify(l), me, String(PER_SELLER), String(TOTAL)]);
      if (r === -1) return send(res, 409, { error: "too_many", limit: PER_SELLER });
      if (r === -2) return send(res, 409, { error: "market_full" });
      return send(res, 200, { ok: true, listing: pub({ id, ...l }) });
    }

    if (b.a === "buy" || b.a === "cancel") {
      const id = String(b.id || "");
      const raw = id && (await redis(["HGET", OPEN, id]));
      if (!raw) return send(res, 409, { error: "gone" });
      const l = JSON.parse(raw);
      const now = Date.now();
      if (b.a === "cancel") {
        if (l.s !== me) return send(res, 403, { error: "not_yours" });
        const e = { t: "return", why: "cancel", c: l.c, p: l.p, at: now };
        if (!(await take(id, raw, l.s, [{ h: me, f: "r:" + id, v: e }]))) return send(res, 409, { error: "gone" });
        return send(res, 200, { ok: true, entry: { f: "r:" + id, ...e } });
      }
      if (l.s === me) return send(res, 400, { error: "own" });
      if (now - l.t > TTL) return send(res, 409, { error: "gone" });
      if (Number(b.price) !== l.p) return send(res, 409, { error: "price", p: l.p });
      const sold = { t: "sold", c: l.c, p: l.p, at: now };
      const got = { t: "buy", c: l.c, p: l.p, at: now };
      if (!(await take(id, raw, l.s, [{ h: l.s, f: "s:" + id, v: sold }, { h: me, f: "b:" + id, v: got }]))) {
        return send(res, 409, { error: "gone" });
      }
      return send(res, 200, { ok: true, entry: { f: "b:" + id, ...got } });
    }

    return send(res, 400, { error: "bad_action" });
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: "server" });
  }
}
