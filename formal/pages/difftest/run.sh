#!/usr/bin/env bash
# pager・swipeCards の番号の決め方にでたらめな入力を与え、Lean の模型で期待値を決めて、共有のテスト表の形で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <pager の表> <swipeCards の表>
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 inputs=$3 swipe=$4
work=$(mktemp -d)
.lake/build/bin/jsonui-pages-model "$count" "$seed" > "$work/out.jsonl"
python3 difftest/table.py "$work/out.jsonl" "$inputs" "$swipe"
