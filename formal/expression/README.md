# 式の評価の模型（Lean 4）

仕様 `docs/spec/schema-v1.md` の 3 節（`${}` の埋め込み）・4 節（数値の文字列表現）・5 節（式言語）を、Lean 4 で書き直した模型。
模型を正解として、でたらめに作った式で Swift・Kotlin・`tools/editor` の見本の評価器と突き合わせる（差分テスト）。
模型そのものの性質（比べる演算子は真偽値を返す、`&&` の短絡、`toggle` の働きなど）は `SduiModel/Proofs.lean` で証明している。

| ファイル | 中身 |
| --- | --- |
| `SduiModel/Value.lean` | 値と `==`（数値の等しさは IEEE 754 をビットで書いたもの）・真偽・UTF-16 の順 |
| `SduiModel/Syntax.lean` | 字句と構文（優先順位） |
| `SduiModel/Eval.lean` | 評価（全域関数。訪れたノード数の上限つき）と配列の関数 |
| `SduiModel/Template.lean` | `${}` の埋め込みと、JavaScript の `Number#toString` と同じ数値の文字列化 |
| `SduiModel/Proofs.lean` | 証明した性質 |
| `Main.lean` | 差分テストの実行ファイル（JSON の入力を読み、模型の結果を 1 行ずつ出す） |
| `difftest/` | 式をでたらめに作る `gen.py`、模型の結果を共有の表にする `table.py`、まとめて回す `run.sh` |

模型が持たないもの: 大文字小文字（`lowercase`・`uppercase`）・`t`・`matches`・整形と時刻の関数・構文解析の再帰の上限・配列の関数の要素数の上限・`+` でつなぐ文字列の長さの上限。差分テストはこれらを作らない。

## 回し方

Lean 4.33.0（`lean-toolchain`）を入れて（elan か conda-forge の `lean4`）:

```sh
cd formal/expression
lake build                                   # 模型と証明を確かめ、差分テストの実行ファイルを作る
difftest/run.sh 5000 20261208 ../../schema/samples/expressions/model-random.json   # 共有の表を作り直す
```

`schema/samples/expressions/model-random.json` は、Swift・Kotlin の共有の表のテスト（`SharedTableTests`・`SharedTableTest`）と、
`tools/editor` の見本の評価器のテスト（`tools/editor/test/sample.test.ts`。見本が持たない配列の関数の行は飛ばす）がそのまま読む。
模型・生成器・仕様を変えたら、表を作り直して同じ PR に入れる。

## 見つかったこと（2026-12）

- 仕様 5.1 は「`.` の直後の数字だけの並び」と書いていたが、3 つの実装はどれも `.` の後の空白を許し（`state. n` は `state.n`）、
  `1.a`・`1.5.0` を「数のメンバー」として読んでいた。実装に合わせて仕様に書き足した。
- NaN（アプリの値から入りうる）の `==` は仕様に書いていなかった（実装は 3 つとも IEEE 754 どおり、NaN はどれとも等しくない）。
  そのため `toggle([NaN], NaN)` は消さずに 2 つにする（`Proofs.lean` の `toggle_nan_duplicates`）。仕様に書き足した。

## 描き直す範囲：式が読むキー（Reads.lean）

仕様 2.2 節の「描き直す範囲」のうち、式が `state`（`data`）のどのすぐ下のキーを読むかの判定（実装は `SduiStateReads`）。
`state.<キー>`・`state['<キー>']` はそのキー、`state` を丸ごと・`state[式]` で引く式は全部（`all`）、構文エラー・長すぎる・深すぎる式は読まない。

| 定理 | 意味 |
| --- | --- |
| `eval_reads`・`evalArgs_reads` | 読むキーの値が同じなら、`state` のほかの所がどう違っても、式の値・報告・数え上げはまったく同じ。読むキーが変わらなかったノードを描き直さなくても、見た目は画面ごと描き直したときと同じ |

`schema/samples/screen/reads-model-random.json`（600 の埋め込み、100 画面）は模型が決めた表で、形は `state-reads.json` の `nodes`・`dataNodes` と同じ。
Swift の `StateReadsTests`・Kotlin の `StateReadsTest` が読む。埋め込みは式の差分テストと同じ作り方（`difftest/gen.py`）。
Kotlin は 600 件と、別の種の 6000 件で一致した。表のキーを 1 つ足すと Kotlin のテストが赤になるのを見た。

証明に入れていないこと：変わったかの比べ方は式の `==` なので、`0` と `-0` のように `==` では同じでも中身の違う値に変わったときは描き直さない。
そのとき式の値が `==` の意味で同じになることは、浮動小数の性質に頼るので証明していない（`-0` を埋め込むと `0` と書くこと、`/` の 0 割りが `null` になることで、見た目は変わらない）。

```sh
cd formal/expression
lake build
python3 difftest/reads.py gen 600 20261208 > /tmp/in.json
.lake/build/bin/sdui-model reads /tmp/in.json > /tmp/out.txt
python3 difftest/reads.py table /tmp/in.json /tmp/out.txt > ../../schema/samples/screen/reads-model-random.json
```

