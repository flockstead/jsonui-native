#!/usr/bin/env bash
# 見出し・箇条書き・囲みなどの行をでたらめに並べ、Lean の模型でかたまりを決めて、共有のテスト表の形で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <出力の表> [文の中の件数 <文の中の表>]
#   （先に `lake build` で模型の実行ファイルを作っておく。記号を含む行は表に入れないので、件数より少なくなる）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 out=$3
work=$(mktemp -d)
.lake/build/bin/jsonui-markdown-model "$count" "$seed" > "$work/out.jsonl"
python3 difftest/table.py "$work/out.jsonl" > "$out"
if [ $# -ge 5 ]; then
  .lake/build/bin/jsonui-markdown-model inline "$4" "$seed" > "$work/inline.jsonl"
  python3 difftest/inline.py "$work/inline.jsonl" "$5"
fi
