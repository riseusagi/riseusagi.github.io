// GTA（じゅうゲーマースとてもあほ）のオンラインモードの取り次ぎ（WebRTC のシグナリング）。Vercel Functions + Upstash Redis
//
// ゲームのやり取りはブラウザどうしの P2P（DataChannel）。ここは最初につなぐときの SDP を受け渡すだけ。
//   net:room:<code>  hash { h ホストのキーの SHA-256, name ホストの名前, n 人数, pub 一覧に出すか, t 作った時刻 }（10 分で消える。ホストが見に来るたびに延びる）
//   net:in:<code>    list  参加したい人の offer（JSON {g 参加ID, o SDP, name}）。ホストが取ったら消す
//   net:ans:<code>:<g> string ホストの answer（2 分で消える）
//   net:pub          zset  一覧に出す部屋（スコア = 最後にホストが見に来た時刻）。GTA 以外のゲームは net:pub:<ゲーム>
//   部屋の hash の g がゲームの種類（無ければ city = GTA）。別のゲームの部屋には入れない
// 合言葉（部屋コード）は 4 文字。Upstash の回数を減らすため、ホストの見回りは Lua 1 回にまとめる。
import { createHash, randomBytes } from "node:crypto";

const R_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const R_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ORIGINS = ["https://riseusagi.github.io", "http://localhost:5190", "http://127.0.0.1:5190"];
const ROOM_TTL = 600, ANS_TTL = 120, MAX_SDP = 12000, MAX_PEOPLE = 8;
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // まぎらわしい I O 0 1 を除く
const room = (c) => "net:room:" + c, inq = (c) => "net:in:" + c, ans = (c, g) => `net:ans:${c}:${g}`;
// ゲームの種類（city = GTA。ほかはあそぶページのオンラインゲーム）
const GAMES = new Set(["city", "machine", "bomb", "hayaoshi"]);
const gameOf = (g) => (GAMES.has(g) ? g : "city");
const pubKey = (g) => (g === "city" ? "net:pub" : "net:pub:" + g);
const sha = (s) => createHash("sha256").update(String(s)).digest("hex");
const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f<>&"'`]/g, "").trim().slice(0, n);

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

// ホストの見回り: キーを確かめ、来ている offer を取って消し、部屋の期限と人数・一覧の時刻を更新
const LUA_POLL = `
if redis.call('HGET', KEYS[1], 'h') ~= ARGV[1] then return -1 end
local L = redis.call('LRANGE', KEYS[2], 0, -1)
if #L > 0 then redis.call('DEL', KEYS[2]) end
redis.call('HSET', KEYS[1], 'n', ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
if redis.call('HGET', KEYS[1], 'pub') == '1' then redis.call('ZADD', KEYS[3], ARGV[4], ARGV[5]) end
return L`;
// 参加: 部屋があって満員でなければ offer を入れる
const LUA_JOIN = `
if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
if (redis.call('HGET', KEYS[1], 'g') or 'city') ~= ARGV[3] then return -4 end
if tonumber(redis.call('HGET', KEYS[1], 'n') or '1') >= tonumber(ARGV[2]) then return -2 end
if redis.call('LLEN', KEYS[2]) >= 6 then return -3 end
redis.call('RPUSH', KEYS[2], ARGV[1])
redis.call('EXPIRE', KEYS[2], 120)
return 1`;

function send(res, status, body) {
  res.status(status).setHeader("Cache-Control", "no-store").json(body);
}

export default async function handler(req, res) {
  const origin = req.headers.origin || "";
  if (ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return send(res, 405, { error: "method" });
  if (!R_URL || !R_TOKEN) return send(res, 500, { error: "no store" });
  try {
    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const code = clean(b.code, 4).toUpperCase();
    const now = Date.now();
    const game = gameOf(b.g), PUB = pubKey(game);
    switch (b.op) {
      case "host": {
        const token = randomBytes(16).toString("hex");
        for (let k = 0; k < 6; k++) {
          let c = ""; const rb = randomBytes(4);
          for (let i = 0; i < 4; i++) c += ABC[rb[i] % ABC.length];
          const ok = await redis(["HSETNX", room(c), "h", sha(token)]);
          if (!ok) continue;
          const pub = b.pub ? "1" : "0";
          await pipeline([["HSET", room(c), "name", clean(b.name, 16) || "だれか", "n", "1", "pub", pub, "t", String(now), "g", game], ["EXPIRE", room(c), ROOM_TTL], ...(b.pub ? [["ZADD", PUB, now, c]] : [])]);
          return send(res, 200, { code: c, token });
        }
        return send(res, 503, { error: "busy" });
      }
      case "poll": {
        if (code.length !== 4) return send(res, 400, { error: "code" });
        const n = Math.max(1, Math.min(MAX_PEOPLE, Number(b.n) | 0));
        const r = await redis(["EVAL", LUA_POLL, 3, room(code), inq(code), PUB, sha(b.token), n, ROOM_TTL, now, code]);
        if (r === -1) return send(res, 404, { error: "room" });
        return send(res, 200, { offers: (r || []).map((s) => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean) });
      }
      case "join": {
        if (code.length !== 4) return send(res, 400, { error: "code" });
        const o = String(b.offer || "");
        if (!o || o.length > MAX_SDP) return send(res, 400, { error: "sdp" });
        const g = randomBytes(6).toString("hex");
        const r = await redis(["EVAL", LUA_JOIN, 2, room(code), inq(code), JSON.stringify({ g, o, name: clean(b.name, 16) }), MAX_PEOPLE, game]);
        if (r === -1) return send(res, 404, { error: "room" });
        if (r === -2) return send(res, 409, { error: "full" });
        if (r === -3) return send(res, 429, { error: "busy" });
        if (r === -4) return send(res, 404, { error: "game" });
        return send(res, 200, { gid: g });
      }
      case "answer": {
        const a = String(b.sdp || ""), g = clean(b.gid, 12);
        if (code.length !== 4 || !g || !a || a.length > MAX_SDP) return send(res, 400, { error: "bad" });
        const h = await redis(["HGET", room(code), "h"]);
        if (h !== sha(b.token)) return send(res, 403, { error: "token" });
        await redis(["SET", ans(code, g), a, "EX", ANS_TTL]);
        return send(res, 200, { ok: true });
      }
      case "get": {
        const g = clean(b.gid, 12);
        if (code.length !== 4 || !g) return send(res, 400, { error: "bad" });
        const [a] = await pipeline([["GET", ans(code, g)], ["DEL", ans(code, g)]]);
        return send(res, 200, { sdp: a || null });
      }
      case "close": {
        if (code.length !== 4) return send(res, 400, { error: "code" });
        const h = await redis(["HGET", room(code), "h"]);
        if (h !== sha(b.token)) return send(res, 403, { error: "token" });
        await pipeline([["DEL", room(code)], ["DEL", inq(code)], ["ZREM", PUB, code]]);
        return send(res, 200, { ok: true });
      }
      case "list": {
        // 30 秒以内にホストが見に来た公開の部屋
        const codes = await redis(["ZRANGEBYSCORE", PUB, now - 30000, "+inf", "LIMIT", 0, 20]);
        await redis(["ZREMRANGEBYSCORE", PUB, "-inf", now - 60000]);
        if (!codes.length) return send(res, 200, { rooms: [] });
        const rows = await pipeline(codes.map((c) => ["HMGET", room(c), "name", "n"]));
        const rooms = codes.map((c, i) => ({ code: c, name: rows[i][0], n: Number(rows[i][1] || 1) })).filter((r) => r.name && r.n < MAX_PEOPLE);
        return send(res, 200, { rooms });
      }
    }
    return send(res, 400, { error: "op" });
  } catch (e) {
    return send(res, 500, { error: String(e.message || e).slice(0, 120) });
  }
}
