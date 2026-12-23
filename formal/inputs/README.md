# 文字の入力・日付の範囲・picker の選択の模型（Lean 4）

`textField` が打たれた文字を受け付けるか・表示を戻すか・`bind` の値に表示を合わせるか（仕様 13.1 節）と、
`datePicker` の日付の読み方・選べる範囲・開くときの日・選んだ日を書くか、`picker` の `options` の読み方・選んでいる選択肢・選んだときに書くか（13.1 節）を、Lean 4 の関数として書き直したもの。
Swift・Kotlin の `JsonUIComponent.TextField`（`edit`・`accept`・`syncsDisplay`）・`JsonUIComponent.DatePicker`（`pickableRange`・`openingDay`・`clamp`・`select`）・`JsonUIDate` と同じ名前。
Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。文字はコードポイントの列で持ち、正規化しない（実装も同じ）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIInputsModel/TextField.lean` | 文字の受け付けの模型と証明。欄の値・表示・変換中の移り変わり（`step`）も |
| `JsonUIInputsModel/DatePicker.lean` | 日付の模型と証明 |
| `JsonUIInputsModel/Picker.lean` | picker の模型と証明（数値は 1/4 刻み、`-0` は印だけ持つ） |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <表> [picker の件数 <options の表> <選択の表>]` で表を作り直す。`table.py`・`picker.py` は整形 |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `edit_within` | 値が `maxLength` に収まっていれば、受け付けた入力も収まる（打って上限を超えない） |
| `edit_shorter` | 今より短くなる入力は、上限があっても受け付ける（すでに上限を超えた値も消せる） |
| `edit_some` | 書くのは打たれた入力そのもので、今の値と違うときだけ（途中で切らない） |
| `accept_composing` | 変換中は表示を戻さない（未確定の文字を壊さない） |
| `accept_exclusive` | 書くか表示を戻すかのどちらか一方だけ |
| `step_ok`・`run_ok` | どんな打ち方・書き方の列のあとでも、変換中でなければ表示は値と同じ（打った文字が消える・古い値が出たままにならない） |
| `range_nonempty` | 選べる範囲はどんな `min`・`max` でも空でない（部品を開ける） |
| `fit_in`・`opening_in_range` | 開くときの日は、選べる範囲の中 |
| `clamp_in` | `min ≤ max` なら、書く日はその間 |
| `select_changes` | 書くのは今の値と違う日だけで、書く日は範囲に収めた日 |
| `parse_distinct` | 読んだ選択肢の値は、どの 2 つも式の `==` で等しくない（`bind` の値に当たる選択肢は高々 1 つ） |
| `parse_scalar`・`parse_length` | 読んだ選択肢の値は文字列・数値・bool だけで、1000 個まで |
| `select_then_selected` | 選んで書いた値を読み直すと、選んだ選択肢を選んでいることになる（印がずれない） |
| `select_same`・`select_changes` | 選んでいるものを選び直しても書かない。書くなら必ず今の値と違う（`onChange` が空振りしない） |
| `select_outside` | 範囲の外の添字では書かない |
| `feb29` | 2 月 29 日はうるう年（4 で割り切れ 100 で割り切れないか、400 で割り切れる年）だけにある |

## 突き合わせ

模型が期待値を決めた表は `schema/samples/inputs/fields-model-random.json`（種 20261208、1000 件。形は `values.json` と同じで、
`InputTests`・`InputTest` が `inputs/` を全部読む）。

ASCII・ひらがな・結合の濁点（U+3099）・絵文字（UTF-16 では 2 つ）・異体字セレクタ・全角を混ぜた文字列、`maxLength` 0〜7 と無し、
暦の両端（0001-01-01・1582-10-14〜16・9999-12-31）・うるう日・暦に無い日（月 0・13、日 0・32、平年の 2 月 29 日）・崩れた文字列
（全角の数字・絵文字・区切りの違い・長さ違い）・文字列でない値を混ぜる。

- picker の表は `components/picker-model-random.json`（`options` の読み方、形は `components/inputs.json` と同じ）と `inputs/picker-model-random.json`（`selected`・`select`）、各 500 件。0 と `-0`、NFC と NFD の「が」、`"1"` と `1`、`true` と `1`、上限の前後（999〜1002 個）、読めない要素・`label` を混ぜる。`0` と `-0` を別の値とみなした・選んでいる選択肢を後ろから探した Kotlin は、手の表を外しても模型の表だけで赤になる。
- Kotlin は 2 万件で模型と一致した。上限の判定の `>=` を `>` にした・うるう年の 400 年の規則を落とした・`max` が最初の日より前のときの範囲を変えた Kotlin は赤になる。
- 実装との食い違いは無かった。
- 模型の外：`display`（書式と言語）、`bind` の値の読み方（`text`）、IME とレンダラのつなぎ。
