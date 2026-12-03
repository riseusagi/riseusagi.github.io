"""SNS 共有用の画像 src/assets/og.jpg (1200x630) を作る。アイコンやバナーを変えたときに手元で実行する。

使い方: python tools/make_og.py <DotGothic16-Regular.ttf のパス>
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(ROOT, "src", "assets")
W, H = 1200, 630


def main():
    font_path = sys.argv[1]
    with open(os.path.join(ROOT, "data", "videos.json"), encoding="utf-8") as f:
        ch = json.load(f)["channel"]

    # 背景: バナーを敷いて暗く
    ban = Image.open(os.path.join(A, "banner.jpg")).convert("RGB")
    s = max(W / ban.width, H / ban.height) * 1.0
    ban = ban.resize((int(ban.width * s), int(ban.height * s)), Image.LANCZOS)
    x0 = (ban.width - W) // 2
    y0 = int((ban.height - H) * 0.45)
    bg = ban.crop((x0, y0, x0 + W, y0 + H)).filter(ImageFilter.GaussianBlur(3))
    shade = Image.new("RGB", (W, H), (5, 6, 13))
    img = Image.blend(bg, shade, 0.55)

    # 左側を暗くするグラデーションと、青い光
    grad = Image.new("L", (W, 1))
    for x in range(W):
        grad.putpixel((x, 0), int(235 * max(0.0, 1 - x / (W * 0.85))))
    img.paste(shade, (0, 0), grad.resize((W, H)))
    glow = Image.new("RGB", (W, H), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((40, 135, 400, 495), fill=(51, 71, 255))
    glow = glow.filter(ImageFilter.GaussianBlur(90))
    img = Image.composite(glow, img, glow.convert("L").point(lambda v: int(v * 0.55)))

    # アイコン（角丸）
    av = Image.open(os.path.join(A, "avatar.jpg")).convert("RGB").resize((260, 260), Image.LANCZOS)
    mask = Image.new("L", (260, 260), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 259, 259), radius=56, fill=255)
    img.paste(av, (90, 185), mask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((90, 185, 349, 444), radius=56, outline=(111, 127, 255), width=3)

    # 文字
    f_big = ImageFont.truetype(font_path, 78)
    f_mid = ImageFont.truetype(font_path, 30)
    f_small = ImageFont.truetype(font_path, 26)
    tx = 410
    d.text((tx, 200), "OFFICIAL SITE", font=f_small, fill=(255, 168, 58))
    # 名前（青い光をにじませる）
    name = ch.get("name", "")
    halo = Image.new("RGB", (W, H), (0, 0, 0))
    ImageDraw.Draw(halo).text((tx, 245), name, font=f_big, fill=(70, 95, 255))
    halo = halo.filter(ImageFilter.GaussianBlur(14))
    img = Image.composite(halo, img, halo.convert("L").point(lambda v: min(255, int(v * 1.6))))
    d = ImageDraw.Draw(img)
    d.text((tx, 245), name, font=f_big, fill=(240, 243, 255))
    d.text((tx, 350), ch.get("handle", ""), font=f_mid, fill=(150, 160, 205))
    d.text((tx, 400), "動画・ショート・配信アーカイブ 見放題", font=f_mid, fill=(220, 226, 255))

    img.save(os.path.join(A, "og.jpg"), quality=88, optimize=True, progressive=True)
    print("保存:", os.path.join(A, "og.jpg"))


if __name__ == "__main__":
    main()
