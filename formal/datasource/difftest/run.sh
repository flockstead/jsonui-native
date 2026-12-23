#!/usr/bin/env bash
# データソースの宣言と出来事の列をでたらめに作り、Lean の模型で期待値を決めて、共有のテスト表の形で書き出す。
# 使い方: difftest/run.sh <件数> <乱数の種> <出力の表> [足し方の表]
#   （先に `lake build` で模型の実行ファイルを作っておく）
set -euo pipefail
cd "$(dirname "$0")/.."
count=$1 seed=$2 out=$3
work=$(mktemp -d)
.lake/build/bin/jsonui-data-model "$count" "$seed" > "$work/out.json"
python3 difftest/table.py "$work/out.json" > "$out"
echo "wrote $out ($count cases)"
# mode が append の足し方だけの表（4 つ目の引数を渡したとき。件数と種は同じものを使う）
if [ $# -ge 4 ]; then
  .lake/build/bin/jsonui-data-model append "$count" "$seed" > "$work/append.json"
  python3 difftest/append.py "$work/append.json" > "$4"
  echo "wrote $4 ($count cases)"
fi
