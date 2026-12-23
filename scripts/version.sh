#!/bin/sh
# ライブラリの版を Swift と Kotlin でそろえる（#23）。
#
#   scripts/version.sh            今の版を出す（3 か所がそろっていなければ失敗する）
#   scripts/version.sh 0.2.0      3 か所を書き換える
#
# 版を持つ場所: Swift の SduiNative.version、Kotlin の SduiNative.VERSION、kotlin/gradle.properties の VERSION_NAME。
# 両方のテスト（SduiNativeTests・SduiTest）も、版がそろっているかを確かめる（形の正規表現はこのスクリプトと同じ）。
set -eu
cd "$(dirname "$0")/.."

SWIFT=swift/Sources/SduiNative/SduiNative.swift
KOTLIN=kotlin/sdui-json-native-core/src/main/kotlin/io/github/flockstead/sdui/core/SduiNative.kt
GRADLE=kotlin/gradle.properties

swift_version() { sed -n 's/^ *public static let version = "\(.*\)"$/\1/p' "$SWIFT"; }
kotlin_version() { sed -n 's/^ *public const val VERSION: String = "\(.*\)"$/\1/p' "$KOTLIN"; }
gradle_version() { sed -n 's/^VERSION_NAME=\(.*\)$/\1/p' "$GRADLE"; }

# 3 か所がそろっていれば版を出す。そろっていなければ失敗する。
check_versions() {
  s=$(swift_version); k=$(kotlin_version); g=$(gradle_version)
  if [ -z "$s" ] || [ "$s" != "$k" ] || [ "$s" != "$g" ]; then
    echo "版がそろっていません: Swift=$s Kotlin=$k gradle.properties=$g" >&2
    return 1
  fi
  echo "$s"
}

if [ $# -eq 0 ]; then
  check_versions
  exit $?
fi

new=$1
# SemVer（前置きの v は付けない。プレリリースは -alpha.1 などを許す。ビルドのメタデータは使わない）。
if ! printf '%s\n' "$new" | grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$'; then
  echo "SemVer の形ではありません: ${new}（例: 0.2.0、1.0.0-beta.1）" >&2
  exit 1
fi

# 書き換える前に、3 か所が見つかることを確かめる（形が変わっていたら何も書かない）。
[ -n "$(swift_version)" ] && [ -n "$(kotlin_version)" ] && [ -n "$(gradle_version)" ] || {
  echo "版の行が見つかりません（${SWIFT}・${KOTLIN}・${GRADLE} の形を確かめてください）" >&2
  exit 1
}
sed -i.bak "s/^\( *public static let version = \)\".*\"$/\1\"$new\"/" "$SWIFT"
sed -i.bak "s/^\( *public const val VERSION: String = \)\".*\"$/\1\"$new\"/" "$KOTLIN"
sed -i.bak "s/^VERSION_NAME=.*$/VERSION_NAME=$new/" "$GRADLE"
rm -f "$SWIFT.bak" "$KOTLIN.bak" "$GRADLE.bak"
check_versions
