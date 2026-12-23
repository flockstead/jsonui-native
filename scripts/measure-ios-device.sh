#!/usr/bin/env bash
# 見本のアプリで、画面を開く時間とスクロールの滑らかさを、Mac につないだ実機の iPhone で測る（#18・#1046。シミュレータは measure-ios.sh）。
#
# 使い方（リポジトリの直下で。macOS の bash 3.2 でも動く）:
#   JSONUI_TEAM=<開発チームの ID> scripts/measure-ios-device.sh [-n 回数] [-d 端末の UDID] [-t チーム ID] [--bundle-id <ID>] [--no-build] [--derived <置き場>] [画面 ...]
#
# 画面は `jsonui-example://…`（examples/shared/links.json）か `app:<公開したアプリの名前>`。既定は measure-ios.sh と同じ。
#
# - チーム ID はリポジトリに書かない。-t か環境変数 JSONUI_TEAM で渡す（Xcode → Settings → Accounts に、そのチームの Apple ID が要る）。
# - 端末は開発者モードをオンにして、ペアリングしておく。-d を省くと、つながっている実機（Reality が physical）の最初の 1 台を使う。
# - 見本のアプリを Release で実機向けにビルドし（署名は Xcode の自動。-allowProvisioningUpdates）、xcrun devicectl で入れる。
#   無料のチーム（Personal Team）でバンドル ID が他と重なるときは --bundle-id で変える。
# - 測り方は measure-ios.sh と同じ（Sources/MeasureMode.swift）：先に各画面を 1 回開いて温め、画面ごとに n 回、
#   アプリを止めてから環境変数で起動し、標準出力の `JSONUI_MEASURE {…}` の 1 行を読む。表は measure-ios-row.py で作る。
# - 初めて入れたときは、端末の 設定 → 一般 → VPN とデバイス管理 で開発者を信頼する（しないと起動できない）。
# - 端末の画面は測る間ずっと点けてロックを外しておく（ロック中は起動できない）。
set -euo pipefail

RUNS=5
DEVICE=""
TEAM=${JSONUI_TEAM:-}
BUNDLE_ID=""
BUILD=1
DERIVED=""
SCREENS=()
while [ $# -gt 0 ]; do
  case "$1" in
    -n) RUNS="$2"; shift 2 ;;
    -d) DEVICE="$2"; shift 2 ;;
    -t) TEAM="$2"; shift 2 ;;
    --bundle-id) BUNDLE_ID="$2"; shift 2 ;;
    --no-build) BUILD=0; shift ;;
    --derived) DERIVED="$2"; shift 2 ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
    *) SCREENS+=("$1"); shift ;;
  esac
done
if [ ${#SCREENS[@]} -eq 0 ]; then
  SCREENS=("app:catalog" "jsonui-example://catalog-icon")
fi

ROOT=$(cd "$(dirname "$0")/.." && pwd)
DERIVED=${DERIVED:-$ROOT/examples/ios/build/measure-device}
XCODEGEN=${XCODEGEN:-xcodegen}
APP=$DERIVED/Build/Products/Release-iphoneos/JsonUIExample.app
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT

if [ -z "$DEVICE" ]; then
  xcrun devicectl list devices --json-output "$OUT/devices.json" >/dev/null
  DEVICE=$(python3 - "$OUT/devices.json" <<'PY'
import json, sys
for d in json.load(open(sys.argv[1]))["result"]["devices"]:
    if d.get("hardwareProperties", {}).get("reality") == "physical":
        print(d["hardwareProperties"]["udid"]); break
PY
)
  if [ -z "$DEVICE" ]; then echo "つながっている実機が見つからない" >&2; exit 1; fi
fi

if [ "$BUILD" = 1 ]; then
  if [ -z "$TEAM" ]; then echo "チーム ID を -t か JSONUI_TEAM で渡す" >&2; exit 1; fi
  (cd "$ROOT/examples/ios" && "$XCODEGEN" generate -q)
  extra=()
  if [ -n "$BUNDLE_ID" ]; then extra+=("PRODUCT_BUNDLE_IDENTIFIER=$BUNDLE_ID"); fi
  xcodebuild -quiet -project "$ROOT/examples/ios/JsonUIExample.xcodeproj" -scheme JsonUIExample -configuration Release \
    -destination 'generic/platform=iOS' -derivedDataPath "$DERIVED" \
    -clonedSourcePackagesDirPath "$DERIVED/SourcePackages" -packageCachePath "$DERIVED/PackageCache" \
    -allowProvisioningUpdates DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Automatic ${extra[@]+"${extra[@]}"} build
  xcrun devicectl device install app --device "$DEVICE" "$APP" >/dev/null
fi
BUNDLE=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")

# 1 回起動して、結果の 1 行（JSON）を返す。60 秒で打ち切る。
measure_once() {
  local screen="$1" log="$OUT/run.log" env
  case "$screen" in
    app:*) env="{\"JSONUI_MEASURE_APP\":\"${screen#app:}\"}" ;;
    *) env="{\"JSONUI_MEASURE_URL\":\"$screen\"}" ;;
  esac
  : > "$log"
  xcrun devicectl device process launch --device "$DEVICE" --console --terminate-existing \
    --environment-variables "$env" "$BUNDLE" > "$log" 2>&1 &
  local pid=$! i=0
  while [ $i -lt 120 ]; do
    if grep -q '^JSONUI_MEASURE ' "$log"; then break; fi
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 0.5; i=$((i + 1))
  done
  # --console は アプリが終わるまで待つので、devicectl を止める（次の起動の --terminate-existing がアプリを止める）。
  kill -INT "$pid" >/dev/null 2>&1 || true
  wait "$pid" 2>/dev/null || true
  # 起動できなかったとき（開発者を信頼していない・ロック中など）は、devicectl のエラーを標準エラーに出す。
  if grep -q '^ERROR:' "$log"; then grep -E '^ERROR:|NSLocalizedFailureReason' "$log" | head -n 3 >&2; fi
  grep '^JSONUI_MEASURE ' "$log" | head -n 1 | sed 's/^JSONUI_MEASURE //' | tr -d '\r' || true
  sleep 1
}

for s in "${SCREENS[@]}"; do measure_once "$s" >/dev/null; done

for round in $(seq 1 "$RUNS"); do
  i=0
  for s in "${SCREENS[@]}"; do
    r=$(measure_once "$s")
    echo "[${round}] $s $r" >&2
    if [ -n "$r" ]; then echo "$r" >> "$OUT/r-$i"; fi
    i=$((i + 1))
  done
done

xcrun devicectl device info details --device "$DEVICE" --json-output "$OUT/info.json" >/dev/null
MODEL=$(python3 - "$OUT/info.json" <<'PY'
import json, sys
r = json.load(open(sys.argv[1]))["result"]
print(f'{r["deviceProperties"].get("marketingName", r["hardwareProperties"].get("marketingName", "?"))}（iOS {r["deviceProperties"]["osVersionNumber"]}）')
PY
) || MODEL="?"
echo "実機: ${MODEL}、Release、各 ${RUNS} 回の中央値、$(date '+%Y-%m-%d %H:%M')"
echo
echo "| 画面 | 最初のフレーム（ms） | 中身まで（ms） | 中身まで 最小〜最大 | うち部品の束の取得待ち（ms） | パース（ms） | フレーム | 遅れたフレーム | 落ちたフレーム | 引っかかり（ms/s） | 引っかかり 最小〜最大 | メインの CPU（ms） | 1 フレームあたり（ms） |"
echo "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"
i=0
for s in "${SCREENS[@]}"; do
  touch "$OUT/r-$i"
  python3 "$ROOT/scripts/measure-ios-row.py" "$s" "$OUT/r-$i"
  i=$((i + 1))
done
