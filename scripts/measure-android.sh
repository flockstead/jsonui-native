#!/usr/bin/env bash
# 見本のアプリで、画面を開く時間とスクロールの滑らかさを端末（エミュレータ）で測る（#18）。
#
# 使い方（リポジトリの直下で。macOS の bash 3.2 でも動く）:
#   scripts/measure-android.sh [-n 回数] [-s 端末のシリアル] [--no-build] [画面の URL ...]
#
# - 見本のアプリを benchmark のビルド（debuggable を外し、debug の鍵で署名したもの）で作って入れる。debuggable なビルドは
#   ベースラインプロファイルも機械語への変換も効かず、数倍遅く出る（docs/guide/performance.md）。
# - 画面ごとに、アプリを止めてから URL（jsonui-example://…。examples/shared/links.json）で開き、`am start -W` の TotalTime
#   （起動から最初の描画まで）を n 回測って、中央値・最小・最大を出す。
# - あわせて、見本のアプリのログから「中身まで」（ReportDrawn の Fully drawn）・部品の束の取得待ち・パースの時間を読み、
#   中身までから取得待ちを引いた「取得待ちを除く」（目標と比べる値）の中央値を出す。保存した版がある状態で測る（無い回と、
#   20 秒で中身まで出なかった回は数えず、標準エラーに回数を出す。新しい端末では先に一度アプリで画面を開いておく）。
# - 開いた後に上へ 10 回払い、`dumpsys gfxinfo` のフレームの数・遅れたフレームの割合・描く時間の 50/90/99 パーセンタイルを出す。
# - 結果は標準出力に表で出す（そのまま PR・Issue に貼れる）。
set -euo pipefail

PACKAGE=io.github.flockstead.jsonui.example
ACTIVITY=$PACKAGE/.MainActivity
RUNS=5
SERIAL=""
BUILD=1
SCREENS=()

while [ $# -gt 0 ]; do
  case "$1" in
    -n) RUNS="$2"; shift 2 ;;
    -s) SERIAL="$2"; shift 2 ;;
    --no-build) BUILD=0; shift ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) SCREENS+=("$1"); shift ;;
  esac
done
# 既定の画面: 長いランディングページ・旅のアプリの最初の画面・カタログのアプリ・アイコンのカタログ（目標と比べる画面）。
if [ ${#SCREENS[@]} -eq 0 ]; then
  SCREENS=("jsonui-example://catalog" "jsonui-example://catalog-icon")
fi

ADB="${ADB:-}"
if [ -z "$ADB" ]; then
  if command -v adb >/dev/null 2>&1; then ADB=$(command -v adb); else ADB="$HOME/Library/Android/sdk/platform-tools/adb"; fi
fi
if [ ! -x "$ADB" ]; then
  echo "adb が見つかりません（環境変数 ADB で場所を渡す）" >&2
  exit 1
fi
adb_() { if [ -n "$SERIAL" ]; then "$ADB" -s "$SERIAL" "$@"; else "$ADB" "$@"; fi; }

if [ "$BUILD" = 1 ]; then
  # 新しい worktree には kotlin/local.properties が無いので、SDK の場所を環境変数で渡す（macOS の既定の場所）。
  if [ -z "${ANDROID_HOME:-}" ] && [ ! -f kotlin/local.properties ]; then export ANDROID_HOME="$HOME/Library/Android/sdk"; fi
  (cd kotlin && ./gradlew -q :example-android:assembleBenchmark -Pjsonui.benchmark=true)
  APK=$(find examples/android/build/outputs/apk/benchmark -name '*.apk' | head -n 1)
  adb_ install -r -t "$APK" >/dev/null
fi

MODEL=$(adb_ shell getprop ro.product.model | tr -d '\r')
SDK=$(adb_ shell getprop ro.build.version.sdk | tr -d '\r')
SIZE=$(adb_ shell wm size | tr -d '\r' | sed 's/.*: //')
echo "端末: ${MODEL}（API ${SDK}、${SIZE}）、各 ${RUNS} 回、$(date '+%Y-%m-%d %H:%M')"
echo
echo "| 画面 | 開く時間の中央値（ms） | 最小 | 最大 | 中身まで（ms） | うち部品の束の取得待ち（ms） | 取得待ちを除く（ms） | パース（ms） | フレーム | 遅れたフレーム | 50% | 90% | 99% |"
echo "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"

# 画面の大きさから、払う位置を決める（下 3/4 から上 1/4 へ）。
W=$(echo "$SIZE" | cut -dx -f1); H=$(echo "$SIZE" | cut -dx -f2)
X=$((W / 2)); Y1=$((H * 3 / 4)); Y2=$((H / 4))

for url in "${SCREENS[@]}"; do
  times=()
  drawn=()
  library=()
  net=()
  parse=()
  missing=0
  for _ in $(seq 1 "$RUNS"); do
    adb_ shell am force-stop "$PACKAGE"
    sleep 1
    adb_ logcat -c || true
    t=$(adb_ shell am start -W -a android.intent.action.VIEW -d "$url" -n "$ACTIVITY" | tr -d '\r' | awk -F': ' '/TotalTime/ {print $2}')
    times+=("${t:-0}")
    # 部品の束をネットワークで取りに行くと数秒かかるので、中身を描くまで（最大 20 秒）待つ。
    log=""
    for _ in $(seq 1 20); do
      sleep 1
      log=$(adb_ logcat -d -s ActivityTaskManager JsonUIPerf | tr -d '\r' || true)
      echo "$log" | grep -q 'Fully drawn' && break
    done
    # 中身を描き終えた時間（見本のアプリが ReportDrawn で知らせた「Fully drawn …: +1s234ms」）。
    fd=$(echo "$log" | grep -o 'Fully drawn [^ ]*: +[0-9sm]*' | head -n 1 | sed 's/.*+//' \
      | awk '{ s=0; if (match($0,/[0-9]+s/)) { s=substr($0,RSTART,RLENGTH-1)*1000 } if (match($0,/[0-9]+ms/)) { s+=substr($0,RSTART,RLENGTH-2) } print s }' || true)
    # 見本のアプリが出す「screen=… cached=… library=<取得待ち> parse=<パース>」（PublishedScreens.kt）。最初に開いた画面の行を使う。
    perf=$(echo "$log" | grep -o 'cached=[01] library=[0-9]* parse=[0-9]*' | head -n 1 || true)
    cached=$(echo "$perf" | sed -n 's/.*cached=\([01]\).*/\1/p')
    lib=$(echo "$perf" | sed -n 's/.*library=\([0-9]*\).*/\1/p')
    par=$(echo "$perf" | sed -n 's/.*parse=\([0-9]*\).*/\1/p')
    # 中身まで出なかった回と、保存した版が無かった回（画面の取得待ちが混ざる）は数えない。
    if [ -n "$fd" ] && [ "$cached" = 1 ] && [ -n "$lib" ]; then
      drawn+=("$fd")
      library+=("$lib")
      parse+=("${par:-0}")
      net+=($((fd - lib)))
    else
      missing=$((missing + 1))
    fi
  done
  # 中央値（数えた回が無ければ ?）。
  med() { if [ "$#" -eq 0 ]; then echo '?'; else printf '%s\n' "$@" | sort -n | awk '{a[NR]=$1} END {print a[int((NR+1)/2)]}'; fi; }
  if [ "${#drawn[@]}" -eq 0 ]; then
    dmedian='?'; lmedian='?'; nmedian='?'; pmedian='?'
  else
    dmedian=$(med "${drawn[@]}")
    lmedian=$(med "${library[@]}")
    nmedian=$(med "${net[@]}")
    pmedian=$(med "${parse[@]}")
  fi
  if [ "$missing" -gt 0 ]; then
    echo "  $url: $missing / $RUNS 回は中身まで測れなかった（時間切れ・取得の失敗・保存した版が無い）。数えていない。" >&2
  fi
  sorted=$(printf '%s\n' "${times[@]}" | sort -n)
  median=$(echo "$sorted" | awk '{a[NR]=$1} END {print a[int((NR+1)/2)]}')
  min=$(echo "$sorted" | head -n 1)
  max=$(echo "$sorted" | tail -n 1)

  # 最後に開いた状態のまま、スクロールを測る。
  adb_ shell dumpsys gfxinfo "$PACKAGE" reset >/dev/null
  for _ in $(seq 1 10); do
    adb_ shell input swipe "$X" "$Y1" "$X" "$Y2" 150
    sleep 0.5
  done
  stats=$(adb_ shell dumpsys gfxinfo "$PACKAGE" | tr -d '\r')
  frames=$(echo "$stats" | awk -F': ' '/Total frames rendered/ {print $2; exit}')
  janky=$(echo "$stats" | awk -F': ' '/Janky frames:/ {print $2; exit}' | sed 's/^ *//')
  p50=$(echo "$stats" | awk -F': ' '/50th percentile/ {print $2; exit}')
  p90=$(echo "$stats" | awk -F': ' '/90th percentile/ {print $2; exit}')
  p99=$(echo "$stats" | awk -F': ' '/99th percentile/ {print $2; exit}')
  echo "| $url | $median | $min | $max | $dmedian | $lmedian | $nmedian | $pmedian | ${frames:-?} | ${janky:-?} | ${p50:-?} | ${p90:-?} | ${p99:-?} |"
done
