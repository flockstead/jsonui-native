# 見本の動画（コーヒーの面に広がる波紋。4 秒・640×360・繰り返すと切れ目なくつながる・音なし）と、その最初のコマの
# 画像（再生前に出す poster）を作り、src/demo/media.ts に base64 で書き出す。絵を変えるときだけ回す:
#   python3 tools/hosting/scripts/demo-videos.py
# ffmpeg（libx264）が要る。1 スレッド・bitexact で書くので、同じ ffmpeg なら何度回しても同じファイルになる。
import base64
import pathlib
import subprocess
import tempfile

SECONDS = 4
WIDTH, HEIGHT = 640, 360
# 波は 2 秒で 1 周（4 秒で 2 周なので、終わりから初めへ切れ目なくつながる）。明るさだけを動かし、色はコーヒーの茶色に固定する。
SOURCE = (
    f"color=c=black:s={WIDTH}x{HEIGHT}:r=24:d={SECONDS},format=yuv444p,"
    "geq=lum='clip(72+38*sin(hypot(X-W/2,Y-H/2)/14-2*PI*T/2)*exp(-hypot(X-W/2,Y-H/2)/400)+30*(1-Y/H),0,255)':cb='112':cr='142'"
)


def run(*args):
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args], check=True)


def main():
    with tempfile.TemporaryDirectory() as tmp:
        video = pathlib.Path(tmp) / "ripple.mp4"
        poster = pathlib.Path(tmp) / "ripple.jpg"
        run("-f", "lavfi", "-i", SOURCE, "-c:v", "libx264", "-preset", "veryslow", "-crf", "30", "-pix_fmt", "yuv420p",
            "-profile:v", "main", "-threads", "1", "-x264-params", "threads=1", "-movflags", "+faststart", "-an",
            "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:v", "+bitexact", str(video))
        run("-i", str(video), "-frames:v", "1", "-q:v", "4", "-fflags", "+bitexact", "-flags:v", "+bitexact", str(poster))
        files = {"ripple.mp4": ("video/mp4", video.read_bytes()), "ripple.jpg": ("image/jpeg", poster.read_bytes())}
    target = pathlib.Path(__file__).resolve().parent.parent / "src" / "demo" / "media.ts"
    lines = [
        "// 生成したファイル。手で直さない（scripts/demo-videos.py が書く）。",
        f"// 見本の動画（コーヒーの面に広がる波紋、{WIDTH}×{HEIGHT}・{SECONDS} 秒・繰り返し・音なし）と、その最初のコマの画像。",
        "",
        "/** 見本の動画・画像の名前 → 中身（base64）と種類。 */",
        "export const DEMO_MEDIA: Readonly<Record<string, { readonly type: string; readonly base64: string }>> = {",
        *[f'  "{name}": {{ type: "{kind}", base64: "{base64.b64encode(data).decode("ascii")}" }},' for name, (kind, data) in files.items()],
        "};",
        "",
    ]
    target.write_text("\n".join(lines))


main()
