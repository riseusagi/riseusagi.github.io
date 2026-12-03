"""動画から「見どころシーン」の候補を探して、静止画と字幕を書き出す（カード作り用）。

1. 自動字幕 (ja-orig) と軽い音声だけを取得
2. 音声の大きさ（叫び・笑い）が跳ね上がった瞬間と、字幕の盛り上がりワードから候補時刻を選ぶ
3. その時刻の映像を 720p から1枚ずつ切り出す
4. work/scenes/candidates.json と、動画ごとの一覧画像 (sheet_*.jpg) を作る

使い方: python tools/scenes.py [動画ID ...]   （省略時は data/videos.json の全動画）
出力は work/ 以下（git には入れない）。選んだシーンは data/scenes.json に書き、
python tools/scenes.py --frames で ft 秒の静止画を高画質で切り出し、
python tools/scenes.py --export でカード画像 src/cards/ を作る（crop / blur で腕や名前を外す）。
"""
import json
import math
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(ROOT, "work", "scenes")
DATA = os.path.join(ROOT, "data")
VIDEO_DIR = os.environ.get("SCENES_VIDEO_DIR", r"D:\ytsite_work")  # 動画の一時保存先（大きいので D: に）
YTDLP = [sys.executable, "-m", "yt_dlp", "--no-warnings", "-q"]
HYPE = re.compile(r"やば|ヤバ|うわ|え[？?!！]|えっ|まじ|マジ|笑|ｗ|w{2,}|死|最強|すご|すげ|きた|キタ|は[？?]|なんで|助けて|うそ|嘘|おい|ちょっと待|待って|やった|勝っ|負け|こわ|怖|ぎゃ|ああ+|おお+|！{2,}|!{2,}")


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)


def fetch_media(vid):
    d = os.path.join(WORK, vid)
    os.makedirs(d, exist_ok=True)
    url = f"https://www.youtube.com/watch?v={vid}"
    if not any(f.endswith(".json3") for f in os.listdir(d)):
        run(YTDLP + ["--skip-download", "--write-auto-subs", "--sub-langs", "ja-orig,ja", "--sub-format", "json3",
                     "-o", os.path.join(d, "sub.%(ext)s"), url])
    audio = os.path.join(d, "audio.m4a")
    if not os.path.exists(audio):
        run(YTDLP + ["-f", "139/140/worstaudio", "-o", audio, url])
    return d


def fetch_video(vid, dur):
    """ネット越しの切り出しは 1 枚 2 分かかるので、動画ごと落としてから手元で切り出す"""
    os.makedirs(VIDEO_DIR, exist_ok=True)
    out = os.path.join(VIDEO_DIR, f"{vid}.mp4")
    if not os.path.exists(out):
        h = 480 if dur > 900 else 720
        run(YTDLP + ["-f", f"bv*[height<={h}][ext=mp4]/bv*[height<={h}]/best[height<={h}]", "-o", out,
                     f"https://www.youtube.com/watch?v={vid}"])
    return out if os.path.exists(out) else None


def load_subs(d):
    """[(start秒, end秒, テキスト)]"""
    names = sorted(f for f in os.listdir(d) if f.endswith(".json3"))
    names.sort(key=lambda f: 0 if "ja-orig" in f else 1)
    if not names:
        return []
    with open(os.path.join(d, names[0]), encoding="utf-8") as f:
        j = json.load(f)
    out = []
    for ev in j.get("events", []):
        segs = ev.get("segs")
        if not segs:
            continue
        text = "".join(s.get("utf8", "") for s in segs).replace("\n", " ").strip()
        if not text:
            continue
        st = ev.get("tStartMs", 0) / 1000
        out.append((st, st + ev.get("dDurationMs", 0) / 1000, text))
    return out


def loudness(d):
    """0.1 秒ごとの瞬間ラウドネス (LUFS)"""
    cache = os.path.join(d, "loud.json")
    if os.path.exists(cache):
        with open(cache) as f:
            return json.load(f)
    audio = os.path.join(d, "audio.m4a")
    p = run(["ffmpeg", "-hide_banner", "-nostats", "-i", audio, "-af", "ebur128=metadata=1,ametadata=print:key=lavfi.r128.M",
             "-f", "null", "-"])
    vals, t = [], None
    for line in p.stderr.splitlines():
        m = re.search(r"pts_time:([\d.]+)", line)
        if m:
            t = float(m.group(1))
            continue
        m = re.search(r"lavfi\.r128\.M=(-?[\d.]+|-inf)", line)
        if m and t is not None:
            v = m.group(1)
            vals.append((round(t, 2), -70.0 if v == "-inf" else max(-70.0, float(v))))
    with open(cache, "w") as f:
        json.dump(vals, f)
    return vals


def pick_times(vals, subs, dur, n):
    if not vals:
        return []
    # 1 秒ごとにまとめる
    sec = {}
    for t, v in vals:
        k = int(t)
        sec[k] = max(sec.get(k, -70), v)
    keys = sorted(sec)
    arr = [sec[k] for k in keys]
    srt = sorted(arr)
    med = srt[len(srt) // 2]
    mad = sorted(abs(a - med) for a in arr)[len(arr) // 2] or 1.0
    score = {}
    for i, k in enumerate(keys):
        # 直前 8 秒より急に大きくなったところ（叫び・笑い）を強く評価
        prev = arr[max(0, i - 8):i] or [arr[i]]
        jump = arr[i] - (sum(prev) / len(prev))
        score[k] = (arr[i] - med) / mad + max(0, jump) / 3
    for st, en, text in subs:
        hits = len(HYPE.findall(text))
        if hits:
            for k in range(int(st), int(en) + 1):
                if k in score:
                    score[k] += 1.5 * hits
    # 最初と最後の数秒（あいさつ・エンド画面）は避ける
    margin = 3 if dur < 70 else 25
    cand = [k for k in keys if margin <= k <= dur - margin] or keys
    gap = max(4, dur / (n * 2.2))
    chosen = []
    for k in sorted(cand, key=lambda k: -score[k]):
        if all(abs(k - c) >= gap for c in chosen):
            chosen.append(k)
        if len(chosen) >= n:
            break
    return sorted(chosen), score


def caption_near(subs, t, before=5, after=4):
    return " / ".join(text for st, en, text in subs if en >= t - before and st <= t + after)[:160]


def grab(url, t, out):
    if os.path.exists(out):
        return True
    p = run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{t:.2f}", "-i", url,
             "-frames:v", "1", "-q:v", "3", out], timeout=120)
    return os.path.exists(out)


def count_for(dur, typ):
    if typ == "short" or dur <= 60:
        return 3
    if dur <= 900:
        return 6
    return int(min(12, 5 + dur / 900))


def sheet(vid, items):
    from PIL import Image, ImageDraw, ImageFont
    W, H, cols = 360, 203, 4
    rows = math.ceil(len(items) / cols)
    img = Image.new("RGB", (cols * W, rows * (H + 22)), (10, 10, 20))
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/meiryob.ttc", 16)
    except Exception:
        font = ImageFont.load_default()
    for i, it in enumerate(items):
        try:
            im = Image.open(it["frame"]).convert("RGB")
        except Exception:
            continue
        im.thumbnail((W, H))
        x, y = (i % cols) * W, (i // cols) * (H + 22)
        img.paste(im, (x + (W - im.width) // 2, y + 22 + (H - im.height) // 2))
        d.text((x + 4, y + 2), f"#{it['key']}  {it['t']:.0f}s  score {it['score']:.1f}", fill=(255, 220, 120), font=font)
    out = os.path.join(WORK, f"sheet_{vid}.jpg")
    img.save(out, quality=85)
    return out


def process(v):
    vid, dur, typ = v["id"], v.get("duration") or 0, v["type"]
    d = fetch_media(vid)
    subs = load_subs(d)
    vals = loudness(d)
    n = count_for(dur, typ)
    times, score = pick_times(vals, subs, dur, n) if vals else ([], {})
    url = fetch_video(vid, dur) if times else None
    items = []
    for i, t in enumerate(times):
        tt = t + 0.4
        out = os.path.join(d, f"f_{int(t):05d}.jpg")
        if url and grab(url, tt, out):
            items.append({"key": f"{vid}:{i}", "video": vid, "t": round(tt, 1), "score": round(score.get(t, 0), 2),
                          "caption": caption_near(subs, t), "frame": out})
    if items:
        sheet(vid, items)
    return items


def hls_url(vid):
    """高画質の映像 (HLS) の URL。ffmpeg -ss で 1 枚数秒で切り出せる"""
    p = run(YTDLP + ["-g", "-f", "bv*[protocol^=m3u8][height<=1280][width<=1920]/bv*[protocol^=m3u8]",
                     f"https://www.youtube.com/watch?v={vid}"])
    lines = p.stdout.strip().splitlines()
    return lines[0] if lines else None


def frame_path(s):
    return os.path.join("work", "scenes", s["video"], f'h_{int(round(s["ft"] * 10)):06d}.jpg').replace("\\", "/")


def frames():
    """data/scenes.json の各シーンについて、ft 秒の静止画を高画質で切り出す（まだ無いものだけ）"""
    path = os.path.join(DATA, "scenes.json")
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    by = {}
    for s in doc["scenes"]:
        s.setdefault("ft", s["t"])
        s["frame"] = frame_path(s)
        if not os.path.exists(os.path.join(ROOT, s["frame"])):
            by.setdefault(s["video"], []).append(s)

    def work(vid):
        url = hls_url(vid)
        if not url:
            return vid, 0
        os.makedirs(os.path.join(WORK, vid), exist_ok=True)
        return vid, sum(grab(url, s["ft"], os.path.join(ROOT, s["frame"])) for s in by[vid])

    with ThreadPoolExecutor(4) as ex:
        for vid, n in ex.map(work, list(by)):
            print(f"{vid}: {n}/{len(by[vid])} 枚", flush=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)


def fit(im, box, vertical):
    """box (0〜1 の割合 [x0, y0, x1, y1]) で切り抜き、16:9（縦は 9:16）になるよう中心から詰める"""
    w, h = im.size
    x0, y0, x1, y1 = box or (0, 0, 1, 1)
    x0, x1, y0, y1 = x0 * w, x1 * w, y0 * h, y1 * h
    want = 9 / 16 if vertical else 16 / 9
    if (x1 - x0) / (y1 - y0) > want:
        nw, cx = (y1 - y0) * want, (x0 + x1) / 2
        x0, x1 = cx - nw / 2, cx + nw / 2
    else:
        nh, cy = (x1 - x0) / want, (y0 + y1) / 2
        y0, y1 = cy - nh / 2, cy + nh / 2
    return im.crop((round(x0), round(y0), round(x1), round(y1)))


def pixelate(im, box):
    """名前などが映っている所をモザイクにする"""
    from PIL import Image
    w, h = im.size
    b = (round(box[0] * w), round(box[1] * h), round(box[2] * w), round(box[3] * h))
    part = im.crop(b)
    small = part.resize((max(1, part.width // 14), max(1, part.height // 14)), Image.BILINEAR)
    im.paste(small.resize(part.size, Image.NEAREST), b)


def export():
    """data/scenes.json で選んだシーンの静止画を、カード用に切り抜き・縮小して src/cards/ に書き出す。
    crop: [x0, y0, x1, y1] … 映したくない所（腕・名前・配信の枠）を外して切り抜く
    blur: [[x0, y0, x1, y1], ...] … その範囲をモザイクに"""
    from PIL import Image
    with open(os.path.join(DATA, "scenes.json"), encoding="utf-8") as f:
        scenes = json.load(f)["scenes"]
    out_dir = os.path.join(ROOT, "src", "cards")
    os.makedirs(out_dir, exist_ok=True)
    keep = set()
    for s in scenes:
        im = Image.open(os.path.join(ROOT, s["frame"])).convert("RGB")
        vertical = im.height > im.width
        for b in s.get("blur", []):
            pixelate(im, b)
        im = fit(im, s.get("crop"), vertical)
        # 横長は 640x360、縦長（ショート）は 432x768 に
        size = (432, 768) if vertical else (640, 360)
        if im.size != size:
            im = im.resize(size, Image.LANCZOS)
        name = s["id"] + ".jpg"
        im.save(os.path.join(out_dir, name), quality=80, optimize=True, progressive=True)
        keep.add(name)
    for f in os.listdir(out_dir):
        if f not in keep:
            os.remove(os.path.join(out_dir, f))
    total = sum(os.path.getsize(os.path.join(out_dir, f)) for f in keep)
    print(f"カード画像 {len(keep)} 枚 → {out_dir}  ({total / 1e6:.1f} MB)")


def main():
    if "--frames" in sys.argv:
        return frames()
    if "--export" in sys.argv:
        return export()
    with open(os.path.join(DATA, "videos.json"), encoding="utf-8") as f:
        vids = json.load(f)["videos"]
    want = [a for a in sys.argv[1:] if not a.startswith("--")]
    if want:
        vids = [v for v in vids if v["id"] in want]
    os.makedirs(WORK, exist_ok=True)
    allc = []
    with ThreadPoolExecutor(4) as ex:
        for v, items in zip(vids, ex.map(process, vids)):
            print(f"{v['id']} {v['type']:5s} {int(v.get('duration') or 0):5d}s -> {len(items)} 候補  {v['title'][:30]}", flush=True)
            allc += items
    path = os.path.join(WORK, "candidates.json")
    old = []
    if want and os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            old = [c for c in json.load(f) if c["video"] not in want]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(old + allc, f, ensure_ascii=False, indent=1)
    print("候補", len(old + allc), "件 →", path)


if __name__ == "__main__":
    main()
