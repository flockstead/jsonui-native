# list の項目のキーの模型（Lean 4）

仕様 14.1 節の「項目のキー」（実装は `JsonUIList` の項目の解釈。`grid` も同じ）を Lean 4 で書き直したもの。
キーは `k:<値>` / `i:<添字>` の形で持ち、表に書き出すときに文字列にする。

| ファイル | 中身 |
| --- | --- |
| `JsonUIListModel/Keys.lean` | 模型（`keys`・`issues`）と証明 |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/components/list-keys-model-random.json` を作り直す |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `keys_nodup` | どんな items でも、キーは重ならない（LazyColumn・ForEach は同じキーが 2 つあると落ちる・崩れる） |
| `keys_length` | 項目と同じ数のキーができる |
| `go_all_found` | キーの値が全部引けて重ならなければ、どの項目も自分の値の `k:` になる（添字に落ちない） |
| `dupGo_false`・`dupGo_true_iff` | 「重なった」の報告は、ある項目の値がそれより前の項目の値と同じときだけ出る |
| `issues_at_most_two` | 報告は多くて 2 件（「引けない」と「重なった」がそれぞれ 1 回だけ） |

`k:` と `i:` は頭が違い、`i:` の後ろは添字なので、文字列にしても重ならない（文字列にした後の重なりは証明に入れていない）。

## 突き合わせ

`schema/samples/components/list-keys-model-random.json`（300 件、種 20261208）は模型が決めた期待値の表で、読み方は `collections.json` と同じ。
`components/` の表は全部、Swift の `ComponentTests`・Kotlin の `ComponentTest` が読む。
値は、文字列（NFC と NFD の「が」・結合文字で始まるもの・`"1"`・`"i:0"`・空）・数値（1・0・-0・1.5・10）・引けない値（`id` の無い項目・`null`・bool・配列・オブジェクト・オブジェクトでない項目）から選ぶ。
Kotlin は 300 件と、別の種の 5000 件で一致した。表のキーを 1 つ書き換えると Kotlin のテストが赤になるのを見た。
