#!/usr/bin/env bash
# 見本のアプリで、画面を開く時間とスクロールの滑らかさを iOS シミュレータで測る（#18。Android は measure-android.sh）。
#
# 使い方（リポジトリの直下で。macOS の bash 3.2 でも動く。CI では手動実行の only=ios-measure が scripts/ci-ios-measure.sh から回す）:
#   scripts/measure-ios.sh [-n 回数] [-d シミュレータの UDID] [--no-build] [--keep] [--compare <ref>] [--derived <置き場>] [画面 ...]
#
# 画面は `jsonui-example://…`（examples/shared/links.json）か `app:<公開したアプリの名前>`。
#
# - 見本のアプリを Release でシミュレータ向けにビルドし、測る専用のシミュレータ（iPhone 17・iOS 27.2）を作って入れる
#   （-d で既にあるシミュレータを選べる）。先に各画面を 1 回開いて、保存した版（PublishedCache）を温める。
# - 画面ごとに n 回、アプリを止めてから環境変数（JSONUI_MEASURE_URL・JSONUI_MEASURE_APP。Sources/MeasureMode.swift）で起動し、
#   プロセスの起動から「最初のフレーム」と「公開画面の中身を初めて描いたフレーム」までの時間を測る。
# - 中身を描いた 2 秒後に、いちばん大きい縦のスクロールを表示のリンクで 10 回払うように動かし、フレームの数・遅れたフレーム
#   （間隔が 1.5 フレームを超えたもの）の割合・メインスレッドの CPU 時間（払っている間の合計と、1 フレームあたり）を出す。
#   指で払うのとは違い、慣性の計算は入らない（描き直しと部品の作り直しの重さを見る）。
# - 結果は中央値を Markdown の表で標準出力に出す。終わったら、作ったシミュレータは止めて消す（--keep で残す）。
# - --compare <ref>（例 origin/main）で、その版も別の置き場（git worktree）でビルドし、別のバンドル ID（末尾 .base）で並べて入れて、
#   1 巡ごとに交互に測る（シミュレータの値は Mac の負荷で ±10 ms/s ほど揺れるので、同じ負荷で比べる。#1046）。表は版ごとに行を出す。
# - --derived でビルドの置き場（既定 examples/ios/build/measure）を、環境変数 XCODEGEN で xcodegen の場所を変えられる（CI 用）。
set -euo pipefail

RUNS=5
UDID=""
BUILD=1
KEEP=0
COMPARE=""
DERIVED=""
SCREENS=()
while [ $# -gt 0 ]; do
  case "$1" in
    -n) RUNS="$2"; shift 2 ;;
    -d) UDID="$2"; shift 2 ;;
    --no-build) BUILD=0; shift ;;
    --keep) KEEP=1; shift ;;
    --compare) COMPARE="$2"; shift 2 ;;
    --derived) DERIVED="$2"; shift 2 ;;
    -h|--help) sed -n '2,21p' "$0"; exit 0 ;;
    *) SCREENS+=("$1"); shift ;;
  esac
done
if [ ${#SCREENS[@]} -eq 0 ]; then
  SCREENS=("app:catalog" "jsonui-example://catalog-icon")
fi

ROOT=$(cd "$(dirname "$0")/.." && pwd)
DERIVED=${DERIVED:-$ROOT/examples/ios/build/measure}
XCODEGEN=${XCODEGEN:-xcodegen}
APP_REL=Build/Products/Release-iphonesimulator/JsonUIExample.app

# $1 のソース（リポジトリの直下）を、$2 の置き場で Release のシミュレータ向けにビルドする。
build_app() {
  (cd "$1/examples/ios" && "$XCODEGEN" generate -q)
  xcodebuild -quiet -project "$1/examples/ios/JsonUIExample.xcodeproj" -scheme JsonUIExample -configuration Release \
    -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath "$2" \
    -clonedSourcePackagesDirPath "$2/SourcePackages" -packageCachePath "$2/PackageCache" \
    CODE_SIGNING_ALLOWED=NO build
}

APP=$DERIVED/head/$APP_REL
BASE_APP=$DERIVED/base/$APP_REL
WORKTREE=$DERIVED/base-src
if [ "$BUILD" = 1 ]; then
  build_app "$ROOT" "$DERIVED/head"
  if [ -n "$COMPARE" ]; then
    git -C "$ROOT" worktree remove --force "$WORKTREE" >/dev/null 2>&1 || rm -rf "$WORKTREE"
    git -C "$ROOT" worktree add --detach "$WORKTREE" "$COMPARE" >/dev/null
    build_app "$WORKTREE" "$DERIVED/base"
    git -C "$ROOT" worktree remove --force "$WORKTREE" >/dev/null 2>&1 || true
  fi
fi
BUNDLE=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")
VERSIONS=("head")
if [ -n "$COMPARE" ]; then
  # 比べる版は別のバンドル ID で並べて入れる（入れ直さずに交互に起動できるように。署名しないビルドなので Info.plist を書き換えてよい）。
  /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier ${BUNDLE}.base" "$BASE_APP/Info.plist"
  VERSIONS=("base" "head")
fi
bundle_of() { if [ "$1" = base ]; then echo "${BUNDLE}.base"; else echo "$BUNDLE"; fi; }

CREATED=0
if [ -z "$UDID" ]; then
  UDID=$(xcrun simctl create "JsonUI measure${GITHUB_RUN_ID:+ CI ${GITHUB_RUN_ID}}" "iPhone 17" "com.apple.CoreSimulator.SimRuntime.iOS-27-2")
  CREATED=1
fi
OUT=$(mktemp -d)
cleanup() {
  if [ "$CREATED" = 1 ] && [ "$KEEP" = 0 ]; then
    xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
    xcrun simctl delete "$UDID" >/dev/null 2>&1 || true
  fi
  rm -rf "$OUT"
}
trap cleanup EXIT
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl install "$UDID" "$APP"
if [ -n "$COMPARE" ]; then xcrun simctl install "$UDID" "$BASE_APP"; fi

# 1 回起動して、結果の 1 行（JSON）を返す。60 秒で打ち切る。$1 は画面、$2 はバンドル ID。
measure_once() {
  local screen="$1" bundle="$2" log="$OUT/run.log"
  xcrun simctl terminate "$UDID" "$bundle" >/dev/null 2>&1 || true
  sleep 1
  : > "$log"
  case "$screen" in
    app:*) SIMCTL_CHILD_JSONUI_MEASURE_APP="${screen#app:}" xcrun simctl launch --console-pty "$UDID" "$bundle" > "$log" 2>&1 & ;;
    *) SIMCTL_CHILD_JSONUI_MEASURE_URL="$screen" xcrun simctl launch --console-pty "$UDID" "$bundle" > "$log" 2>&1 & ;;
  esac
  local pid=$! i=0
  while [ $i -lt 120 ]; do
    if grep -q '^JSONUI_MEASURE ' "$log"; then break; fi
    sleep 0.5; i=$((i + 1))
  done
  xcrun simctl terminate "$UDID" "$bundle" >/dev/null 2>&1 || true
  kill "$pid" >/dev/null 2>&1 || true
  wait "$pid" 2>/dev/null || true
  grep '^JSONUI_MEASURE ' "$log" | head -n 1 | sed 's/^JSONUI_MEASURE //' | tr -d '\r' || true
}

for v in "${VERSIONS[@]}"; do
  for s in "${SCREENS[@]}"; do measure_once "$s" "$(bundle_of "$v")" >/dev/null; done
done

LOAD_BEFORE=$(uptime | sed 's/.*load average[s]*: *//')
# 1 巡ごとに、版を交互に・画面を順に 1 回ずつ測る（比べる版と同じ負荷で測るため）。
for round in $(seq 1 "$RUNS"); do
  for v in "${VERSIONS[@]}"; do
    i=0
    for s in "${SCREENS[@]}"; do
      r=$(measure_once "$s" "$(bundle_of "$v")")
      echo "[${round}] $v $s $r" >&2
      if [ -n "$r" ]; then echo "$r" >> "$OUT/$v-$i"; fi
      i=$((i + 1))
    done
  done
done
LOAD_AFTER=$(uptime | sed 's/.*load average[s]*: *//')

if [ -n "$COMPARE" ]; then
  how="この版と ${COMPARE} を交互に各 ${RUNS} 回の中央値"
else
  how="各 ${RUNS} 回の中央値"
fi
echo "シミュレータ: iPhone 17（iOS 27.2）、Release、${how}、$(date '+%Y-%m-%d %H:%M')、負荷の平均 ${LOAD_BEFORE} → ${LOAD_AFTER}"
echo
echo "| 画面 | 最初のフレーム（ms） | 中身まで（ms） | 中身まで 最小〜最大 | うち部品の束の取得待ち（ms） | パース（ms） | フレーム | 遅れたフレーム | 落ちたフレーム | 引っかかり（ms/s） | 引っかかり 最小〜最大 | メインの CPU（ms） | 1 フレームあたり（ms） |"
echo "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"
i=0
for s in "${SCREENS[@]}"; do
  for v in "${VERSIONS[@]}"; do
    label="$s"
    if [ -n "$COMPARE" ] && [ "$v" = base ]; then label="${s}（${COMPARE}）"; fi
    if [ -n "$COMPARE" ] && [ "$v" = head ]; then label="${s}（この版）"; fi
    touch "$OUT/$v-$i"
    python3 "$ROOT/scripts/measure-ios-row.py" "$label" "$OUT/$v-$i"
  done
  i=$((i + 1))
done
