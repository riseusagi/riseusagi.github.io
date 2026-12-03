"""YouTube チャンネルの動画一覧を取ってきて site/data/videos.json に保存する。

- 一覧は yt-dlp の flat 取得（動画・ショート・ライブ の3タブ）
- 新しい動画だけ 1本ずつ詳細（説明文・投稿日・高評価数）を取りに行く。前回分は videos.json から再利用
- yt-dlp が失敗したとき（GitHub Actions で弾かれた等）は RSS フィードで新着だけ補う

使い方: python tools/fetch_videos.py [--refresh-details]
保存先: data/videos.json、アイコンとバナーは src/assets/
"""
import json
import os
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

HANDLE = "@jjjjjjjuuuuuuugames"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "videos.json")
ASSETS = os.path.join(ROOT, "src", "assets")
TABS = [("videos", "video"), ("shorts", "short"), ("streams", "live")]


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def load_old():
    try:
        with open(OUT, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"channel": {}, "videos": []}


def ydl(opts=None):
    import yt_dlp

    base = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "ignore_no_formats_error": True,
        "extractor_args": {"youtube": {"lang": ["ja"]}},
        "http_headers": {"Accept-Language": "ja-JP,ja;q=0.9"},
    }
    base.update(opts or {})
    return yt_dlp.YoutubeDL(base)


def pick_thumb(thumbs, prefer):
    for t in thumbs or []:
        if t.get("id") == prefer:
            return t.get("url")
    return None


def fetch_lists():
    """3タブの flat 一覧。戻り値: (channel dict, [entry...])"""
    channel = {}
    entries = []
    with ydl({"extract_flat": "in_playlist"}) as y:
        for tab, kind in TABS:
            url = f"https://www.youtube.com/{HANDLE}/{tab}"
            try:
                info = y.extract_info(url, download=False)
            except Exception as e:  # タブが無いチャンネルもある
                log(f"[{tab}] 取得失敗: {e}")
                continue
            if not channel:
                thumbs = info.get("thumbnails") or []
                channel = {
                    "name": info.get("channel") or info.get("uploader"),
                    "id": info.get("channel_id"),
                    "handle": info.get("uploader_id") or HANDLE,
                    "url": f"https://www.youtube.com/{HANDLE}",
                    "description": info.get("description") or "",
                    "subscribers": info.get("channel_follower_count"),
                    "avatar": pick_thumb(thumbs, "avatar_uncropped"),
                    "banner": pick_thumb(thumbs, "banner_uncropped"),
                }
            for i, e in enumerate(info.get("entries") or []):
                if not e or not e.get("id"):
                    continue
                entries.append(
                    {
                        "id": e["id"],
                        "type": kind,
                        "title": e.get("title"),
                        "duration": e.get("duration"),
                        "views": e.get("view_count"),
                        "live_status": e.get("live_status"),
                        "tab_index": i,
                    }
                )
            log(f"[{tab}] {len(info.get('entries') or [])} 本")
    if channel and channel.get("subscribers") is None:
        # 日本語ページだと「登録者数 501人」を数値にできないので英語ページで取り直す
        try:
            with ydl({"extract_flat": "in_playlist", "playlistend": 1, "extractor_args": {}, "http_headers": {}}) as y:
                info = y.extract_info(f"https://www.youtube.com/{HANDLE}/videos", download=False)
            channel["subscribers"] = info.get("channel_follower_count")
        except Exception as e:
            log("登録者数の取得失敗:", e)
    return channel, entries


def fetch_detail(vid):
    with ydl() as y:
        info = y.extract_info(f"https://www.youtube.com/watch?v={vid}", download=False)
    ts = info.get("timestamp") or info.get("release_timestamp")
    date = None
    if ts:
        date = datetime.fromtimestamp(ts, timezone.utc).isoformat()
    elif info.get("upload_date"):
        d = info["upload_date"]
        date = f"{d[:4]}-{d[4:6]}-{d[6:]}T00:00:00+00:00"
    return {
        "title": info.get("title"),
        "description": info.get("description") or "",
        "date": date,
        "duration": info.get("duration"),
        "views": info.get("view_count"),
        "likes": info.get("like_count"),
        "tags": (info.get("tags") or [])[:15],
        "width": info.get("width"),
        "height": info.get("height"),
        "embed": info.get("playable_in_embed"),
        "thumbs": thumb_variants(vid),
    }


def url_ok(url):
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status == 200
    except Exception:
        return False


def thumb_variants(vid):
    """高画質(maxres)と縦長(oar)のサムネイルがあるか。無い動画が混じるので調べておく"""
    return {
        "max": url_ok(f"https://i.ytimg.com/vi/{vid}/maxresdefault.jpg"),
        "oar": url_ok(f"https://i.ytimg.com/vi/{vid}/oardefault.jpg"),
    }


def save_image(url, name):
    """アイコン・バナーを src/assets に保存（OGP 画像にも使うので自前で持つ）"""
    if not url:
        return
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read()
    os.makedirs(ASSETS, exist_ok=True)
    with open(os.path.join(ASSETS, name), "wb") as f:
        f.write(body)


def fetch_rss(channel_id):
    """RSS（新着15本）。yt-dlp が使えないときの保険"""
    url = f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        root = ET.fromstring(r.read())
    ns = {
        "a": "http://www.w3.org/2005/Atom",
        "yt": "http://www.youtube.com/xml/schemas/2015",
        "m": "http://search.yahoo.com/mrss/",
    }
    out = []
    for ent in root.findall("a:entry", ns):
        vid = ent.findtext("yt:videoId", namespaces=ns)
        link = ent.find("a:link", ns)
        href = link.get("href") if link is not None else ""
        stats = ent.find("m:group/m:community/m:statistics", ns)
        out.append(
            {
                "id": vid,
                "type": "short" if "/shorts/" in href else "video",
                "title": ent.findtext("a:title", namespaces=ns),
                "date": ent.findtext("a:published", namespaces=ns),
                "description": ent.findtext("m:group/m:description", namespaces=ns) or "",
                "views": int(stats.get("views")) if stats is not None and stats.get("views") else None,
            }
        )
    return out


def main():
    refresh = "--refresh-details" in sys.argv
    old = load_old()
    cache = {v["id"]: v for v in old.get("videos", [])}
    channel = dict(old.get("channel") or {})

    try:
        ch, entries = fetch_lists()
        if not entries:
            raise RuntimeError("一覧が空")
        channel.update({k: v for k, v in ch.items() if v not in (None, "")})
        ok_list = True
    except Exception as e:
        log("yt-dlp の一覧取得に失敗 → RSS で新着だけ補います:", e)
        entries, ok_list = [], False

    videos = []
    if ok_list:
        seen = set()
        for e in entries:
            if e["id"] in seen:
                continue
            seen.add(e["id"])
            # ライブ配信予定・配信中は外す（終わったアーカイブだけ載せる）
            if e.get("live_status") in ("is_upcoming", "is_live"):
                continue
            v = dict(cache.get(e["id"], {}))
            v.update({k: val for k, val in e.items() if val is not None and k not in ("tab_index", "live_status")})
            # 埋め込み不可の動画は毎回確認し直す（スタジオで許可されたら自動で埋め込みに切り替わる）
            need = refresh or not v.get("date") or "description" not in v or "thumbs" not in v or v.get("embed") is False
            if need:
                try:
                    d = fetch_detail(e["id"])
                    v.update({k: val for k, val in d.items() if val is not None})
                    log("  詳細:", e["id"], d.get("title"))
                    time.sleep(0.5)
                except Exception as ex:
                    log("  詳細取得失敗:", e["id"], ex)
            videos.append(v)
    else:
        videos = list(cache.values())

    # RSS で日付の穴埋め・新着の追加
    if channel.get("id"):
        try:
            rss = fetch_rss(channel["id"])
            by_id = {v["id"]: v for v in videos}
            for r in rss:
                if r["id"] in by_id:
                    v = by_id[r["id"]]
                    if not v.get("date"):
                        v["date"] = r["date"]
                    if r.get("views") is not None and not ok_list:
                        v["views"] = r["views"]
                else:
                    videos.append(r)
                    log("  RSS から追加:", r["id"], r["title"])
        except Exception as e:
            log("RSS 取得失敗:", e)

    for key, name, size in (("avatar", "avatar.jpg", "=s512-c-k-c0x00ffffff-no-rj"), ("banner", "banner.jpg", "=w2560-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj")):
        url = channel.get(key)
        if url:
            try:
                save_image(url.split("=")[0] + size, name)
            except Exception as e:
                log(f"{name} 取得失敗:", e)

    videos.sort(key=lambda v: v.get("date") or "", reverse=True)
    data = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "channel": channel,
        "videos": videos,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    log(f"保存: {OUT} ({len(videos)} 本)")


if __name__ == "__main__":
    main()
