#!/usr/bin/env bash
# 初めの state・今の state・保存した文字列をでたらめに作り、Lean の模型で期待値を決めて、共有のテスト表の形で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <出力の表>
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 out=$3
work=$(mktemp -d)
.lake/build/bin/jsonui-snapshot-model "$count" "$seed" > "$work/out.json"
python3 difftest/table.py "$work/out.json" > "$out"
echo "wrote $out ($(python3 -c 'import json,sys; print(len(json.load(open(sys.argv[1]))["cases"]))' "$out") rows)"
