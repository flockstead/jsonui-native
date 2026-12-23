# 名前付きのスタイルを重ねる規則の模型（Lean 4）

名前付きのスタイル（仕様 15.1 節）と組み込みの既定のスタイル（15.2 節）を、評価済みの `props` に重ねる規則を、
Lean 4 の 1 つの関数 `expand` として書き直したもの。Swift の `JsonUIStyle.expand`・Kotlin の `expandStyles` と同じ順で重ねる。
Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIStylesModel/Styles.lean` | 模型と証明 |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/theme/styles-model-random.json` を作り直す。`table.py` は整形 |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `get_put_same`・`get_put_other`・`get_erase_other` | キーごとに重ねる（ほかのキーの値を変えない） |
| `expand_untouched` | 参照でない `props.style` で、先に重ねるスタイルも無ければ、`props` はそのまま（報告もしない） |
| `not_ref_plain`・`not_ref_empty` | `@style/` で始まらない文字列・空の配列は参照ではない（アプリのコンポーネントの `style` の意味を変えない） |
| `capRefs_spec`・`refs_le` | 使う名前は 32 個まで。報告するのは 32 個を超えたときだけで、そのときちょうど 32 個を使う |
| `nodeStep_other`・`nodeSteps_keep` | ノードに書いていないキーは、スタイルの値のまま |
| `nodeSteps_win` | ノードに `null` でない値を書いたキー（`style` 以外）は、どのスタイルより勝つ |

## 突き合わせ

`schema/samples/theme/styles-model-random.json`（400 件、種 20261208）は、模型が決めた期待値の表。
でたらめなテーマ（名前付きのスタイルと `defaults`。`null` の `defaults`・空の配列を含む）、`type`、ノードの `props`
（参照の文字列・配列・`null` 入りの配列・参照でない配列・31〜40 個の名前・無い名前・大文字小文字違い・NFD・異体字セレクタなし・空の名前、
面の見た目のキー・`typography`・`null` の値）を混ぜる。iOS と Android の組み込みの既定で期待値が違う行は `expectIOS`・`expectAndroid` の組。
今の `StyleTests`（Swift）・`StyleTest`（Kotlin）が `theme/` の表を全部読むので、テストのコードは変えていない。

- Kotlin は 4000 件で模型と一致した。面の見た目から `material` を外した Kotlin と、ノードの `null` をいつも捨てる Kotlin は赤になる。
- 実装との食い違いは無かった。
- 模型の外：値の中身の読み方（色・長さのトークンなど。12 節の表が受け持つ）と、テーマの JSON の誤りの報告（`theme.json` の表）。

## 回し方

```sh
cd formal/styles
lake build                                            # 模型と証明を確かめる
difftest/run.sh 400 20261208 ../../schema/samples/theme/styles-model-random.json
```

先に Lean 4（`lean-toolchain` の版）を入れておく。
