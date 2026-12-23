# 部品の展開の模型（Lean 4）

仕様 1.6 節（画面の中で使い回す部品 `components` と部品の束 `JsonUIComponentLibrary`）の、読むときの展開を Lean 4 で書き直したもの。
Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIComponentsModel/Expand.lean` | 模型。定義の中身を 1 回だけ確かめる・使う所に展開する・展開の上限（循環・入れ子 8 段・展開 1000 回・ノード 10000 個・深さ 512 段）・束の部品の探し方・outline の行 |
| `JsonUIComponentsModel/Proofs.lean` | 証明した性質（下の表） |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/parse/components-model-random.json` を作り直す。`table.py` は整形 |

ノードは種類・子・スロット・（部品を使うなら）書いた引数の名前だけを持つ。id・props・イベント・`visible` などは模型の外（手書きの表 `components.json`）。

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `parse_inv` | どんなノード・どんな部品の表でも、読んでいる間ずっと「展開した回数は 1000 回まで、展開している部品は 8 段まで」が成り立つ（部品が自分を使う・互いに使う JSON でも膨らみ続けない） |
| `expansionLimit_false`・`pushed_inv`・`pres_tryPush` | 展開を始めるのは、循環でなく、入れ子が 8 段未満、展開が 1000 回未満のときだけ |
| `pres_allowsDepth`・`pres_countNode` | 木の深さ・ノードの数の判定は、展開の上限を変えない |
| `definition_in_library`・`definition_screen_first` | 束の部品の中では束の中だけから探す。それ以外では画面の `components` を束の同じ名前より先に使う |

`parse` は残りの手数（`fuel`）で止まる形で書き、上の性質はどの手数でも成り立つ形で示した（実行ファイルは 100000 で回す）。

## 突き合わせ

`schema/samples/parse/components-model-random.json`（150 件、種 20261208）は、模型が決めた期待値の表。形は `component-library.json` と同じで、
Swift・Kotlin の共有の表のテスト（`SharedTableTests`・`SharedTableTest` の parse の表）がそのまま読む。outline が 120 行を超える件は行の数だけを比べる。

- 使う数を掛け算で増やす部品（展開 1000 回・ノード 10000 個に届く）、深い入れ子の部品を 7〜9 段つなぐ部品（入れ子 8 段・深さ 512 段に届く）、循環、
  知らない名前・宣言に無い引数・中身のルートが部品・中身の無い部品・`list` の `template`・スロット（`footer`・`header`）、空の名前・日本語の名前を混ぜる。
  3 割の件は部品の束を作り、画面と同じ名前の部品も入れる（深い・掛け算の部品を束に移す件もある）。
- Kotlin は 2000 件で模型と一致した。手書きの `components.json` を外しても、ノードの数・木の深さの上限を 1 ずらした Kotlin はどちらも赤になる。
- 食い違い：なし。

## 回し方

```sh
cd formal/components
lake build                                            # 模型と証明を確かめる
difftest/run.sh 150 20261208 ../../schema/samples/parse/components-model-random.json
```

先に Lean 4（`lean-toolchain` の版）を入れておく。
