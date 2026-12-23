#!/usr/bin/env bash
# slider の値の読み方と動かしたときに書く値にでたらめな入力を与え、Lean の模型で期待値を決めて、共有のテスト表の形で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <表>
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 out=$3
work=$(mktemp -d)
.lake/build/bin/jsonui-slider-model "$count" "$seed" > "$work/out.jsonl"
python3 difftest/table.py "$work/out.jsonl" "$out"
