#!/usr/bin/env bash
# list の items をでたらめに作り、Lean の模型で項目のキーを決めて、共有のテスト表（components/collections.json と同じ形）で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <出力の表>
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 out=$3
work=$(mktemp -d)
.lake/build/bin/jsonui-list-model "$count" "$seed" > "$work/out.json"
python3 difftest/table.py "$work/out.json" > "$out"
echo "wrote $out ($count cases)"
