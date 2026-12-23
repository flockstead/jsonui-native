# 見本の動く画像（紙吹雪。透過のアニメーション WebP と GIF）を作り、src/demo/images.ts に base64 で書き出す。
# 乱数の種を固定しているので、何度回しても同じ画像になる。絵を変えるときだけ回す:
#   python3 tools/hosting/scripts/demo-images.py
# Pillow（WebP 付き）が要る。配信の Worker は D1 も静的ファイルも使わずに返せるよう、画像をコードに埋め込む。
import base64
import io
import math
import pathlib
import random

from PIL import Image, ImageDraw

WIDTH, HEIGHT, PIECES, FRAMES, FRAME_MS = 320, 200, 36, 24, 60
COLORS = [(242, 95, 92), (255, 224, 102), (36, 123, 160), (112, 193, 179), (178, 120, 224), (255, 160, 64)]


def frames():
    rnd = random.Random(339)
    pieces = [
        dict(
            x=rnd.uniform(0, WIDTH), y=rnd.uniform(0, HEIGHT), w=rnd.uniform(5, 9), h=rnd.uniform(9, 14),
            sway=rnd.uniform(6, 16), phase=rnd.uniform(0, 2 * math.pi),
            spin=rnd.choice([1, 2]) * rnd.choice([-1, 1]), fall=rnd.choice([1, 2]), color=rnd.choice(COLORS),
        )
        for _ in range(PIECES)
    ]
    result = []
    for frame in range(FRAMES):
        # 1 周で落ちる量・揺れ・回転がどれも整数周になるので、最後のコマから最初のコマへ切れ目なくつながる。
        t = frame / FRAMES
        image = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
        draw = ImageDraw.Draw(image)
        for p in pieces:
            y = (p["y"] + p["fall"] * HEIGHT * t) % HEIGHT
            x = p["x"] + p["sway"] * math.sin(2 * math.pi * t + p["phase"])
            turn = 2 * math.pi * t * p["spin"] + p["phase"]
            half_w, half_h = (abs(math.cos(turn)) * p["w"] + 1) / 2, p["h"] / 2
            angle = p["phase"]
            corners = []
            for dx, dy in [(-half_w, -half_h), (half_w, -half_h), (half_w, half_h), (-half_w, half_h)]:
                corners.append((x + dx * math.cos(angle) - dy * math.sin(angle), y + dx * math.sin(angle) + dy * math.cos(angle)))
            # 下の端から出た紙は上の端から入る（上下につないで描く）
            for shift in (-HEIGHT, 0, HEIGHT):
                draw.polygon([(cx, cy + shift) for cx, cy in corners], fill=p["color"] + (255,))
        result.append(image)
    return result


def encode(images, kind):
    out = io.BytesIO()
    if kind == "webp":
        images[0].save(out, "WEBP", save_all=True, append_images=images[1:], duration=FRAME_MS, loop=0,
                       lossless=True, quality=100, method=6, minimize_size=True)
    else:
        images[0].save(out, "GIF", save_all=True, append_images=images[1:], duration=FRAME_MS, loop=0, disposal=2)
    return base64.b64encode(out.getvalue()).decode("ascii")


def main():
    images = frames()
    target = pathlib.Path(__file__).resolve().parent.parent / "src" / "demo" / "images.ts"
    lines = [
        "// 生成したファイル。手で直さない（scripts/demo-images.py が書く）。",
        "// 見本の動く画像（紙吹雪、" + f"{WIDTH}×{HEIGHT}・{FRAMES} コマ・1 コマ {FRAME_MS} ms・繰り返し）。",
        "",
        "/** 見本の画像の名前 → 中身（base64）と種類。 */",
        "export const DEMO_IMAGES: Readonly<Record<string, { readonly type: string; readonly base64: string }>> = {",
        f'  "confetti.webp": {{ type: "image/webp", base64: "{encode(images, "webp")}" }},',
        f'  "confetti.gif": {{ type: "image/gif", base64: "{encode(images, "gif")}" }},',
        "};",
        "",
    ]
    target.write_text("\n".join(lines))


main()
