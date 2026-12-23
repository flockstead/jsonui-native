#!/usr/bin/env bash
# textField の受け付けと datePicker の日付の決め方にでたらめな入力を与え、Lean の模型で期待値を決めて、共有のテスト表の形で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <表> [picker の件数 <options の表> <選択の表>]
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 out=$3
work=$(mktemp -d)
.lake/build/bin/jsonui-inputs-model "$count" "$seed" > "$work/out.jsonl"
python3 difftest/table.py "$work/out.jsonl" "$out"
if [ $# -ge 6 ]; then
  .lake/build/bin/jsonui-inputs-model picker "$4" "$seed" > "$work/picker.jsonl"
  python3 difftest/picker.py "$work/picker.jsonl" "$5" "$6"
fi
