#!/usr/bin/env bash
# setState の書き込みの列をでたらめに作り、Lean の模型で期待値を決めて、共有のテスト表（actions/run.json と同じ形）で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <出力の表>
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 out=$3
work=$(mktemp -d)
python3 difftest/gen.py "$count" "$seed" > "$work/in.json"
.lake/build/bin/jsonui-state-model "$work/in.json" > "$work/out.txt"
python3 difftest/table.py "$work/in.json" "$work/out.txt" > "$out"
echo "wrote $out ($count cases)"
