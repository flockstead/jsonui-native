#!/usr/bin/env bash
# 画面の読み込みの出来事をでたらめに作り、Lean の模型で期待値を決めて、共有のテスト表の形で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <表>
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 out=$3
.lake/build/bin/jsonui-screen-model load "$count" "$seed" | python3 difftest/table.py > "$out"
echo "wrote $out ($count cases)"
