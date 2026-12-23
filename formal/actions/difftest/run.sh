#!/usr/bin/env bash
# アクション列と actions の表をでたらめに作り、Lean の模型で実行して、共有のテスト表（actions/run.json と同じ形）で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <出力の表>
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 out=$3
work=$(mktemp -d)
.lake/build/bin/jsonui-action-model "$count" "$seed" > "$work/out.json"
python3 difftest/table.py "$work/out.json" > "$out"
echo "wrote $out ($count cases)"
