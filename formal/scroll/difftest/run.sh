#!/usr/bin/env bash
# 節と端に届いたときの呼び出しの出来事をでたらめに作り、Lean の模型で期待値を決めて、共有のテスト表の形で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <節の表> <端の表>
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 spy=$3 end=$4
.lake/build/bin/jsonui-scroll-model spy "$count" "$seed" | python3 difftest/table.py spy > "$spy"
.lake/build/bin/jsonui-scroll-model end "$count" "$seed" | python3 difftest/table.py end > "$end"
echo "wrote $spy and $end ($count cases each)"
