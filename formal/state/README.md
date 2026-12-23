# setState の書き込みの模型（Lean 4）

仕様 7 節（正規等価なキー）と 9 節（`setState` と、書いた後の `state` の上限）のうち、パスへの書き込みと上限の判定を
Lean 4 で書き直したもの。実装は `JsonValue.setting`・`JsonUIStateLimits`・`JsonUIActionRunner` の `setState`（Kotlin も同じ名前）。
`${}` の評価は扱わず、書く値は決まったものとする（表を作るときだけ、`"${state.x}"` を書く直前の値の写しとして扱う）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIStateModel/Write.lean` | 模型。値 `V`、書き込み `set`、完全一致の読み出し `get`、書き込みと同じ引き方の `getC`、大きさ `size`、上限の判定 `write` |
| `JsonUIStateModel/Proofs.lean` | 証明した性質（下の表） |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/actions/setstate-model-random.json` を作り直す |

正規等価は関数 `canon` で表し、証明は `canon` によらない（どんな同一視でも成り立つ）。表は NFC と NFD の「が」、`K` と KELVIN SIGN だけを使う。

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `set_getC` | 書けたら、書き込みと同じ引き方（正規等価なキーを同じとみなす）で、書いた値が読み戻せる |
| `setF_keeps_keys`・`setF_appends` | 正規等価なキーがあれば、キーの綴りは変わらない（NFD のパスで NFC のキーの値に書く）。無ければ書いた綴りで足す |
| `set_wf` | 正規等価なキーを 2 つ持たないオブジェクトは、書いた後も 2 つ持たない |
| `set_other` | 書いたパスと分かれるパスの値は変わらない |
| `set_shrinks` | すでにある値を、深さ・値の数・文字列の長さのどれも大きくない値で置き換えると、`state` 全体のどれも大きくならない |
| `write_fits` | 上限に収まった `state` は、書いた後も上限に収まる |
| `write_segments` | 区切りが 256 を超えるパスには書かない |
| `write_new_path` | 上限を超えた `state` でも、まだ無いパスへの書き込みで上限の外の `state` は作らない |
| `write_over_limit` | 上限を超えた `state` で、上限に収まる前の値を置き換えると、上限に収まるか、`state` 全体が大きくならない |
| `run_stops` | 失敗した書き込みは `state` を変えず、列はそこで止まる |
| `over_limit_can_grow` | 前の値そのものが上限を超えていれば大きさを比べないので、`state` 全体の値の数が増えることがある（下の「見つかったこと」） |

## 突き合わせ

`schema/samples/actions/setstate-model-random.json`（300 件、種 20261208）は模型が決めた期待値の表で、形は `run.json` と同じ。
`actions/` の表は全部、Swift の `ActionTableTests`・Kotlin の `ActionTableTest` が読む。
深さ 512 段の境目は、長いパス（途中のオブジェクト）と深い配列の値で作る。表のファイルも 512 段を超えると読めないので、
深い値を書いた後は同じ列で小さい値に書き戻す。初めから上限を超えた `state` は表に置けない（100 万字の文字列などになる）ので、
`StateLimitsTests`・`StateLimitsTest` が確かめる。
Kotlin は 300 件と、別の種の 4000 件で一致した。Kotlin の深さの上限を 513 に変えるとテストが赤になるのを見た。

## 見つかったこと

仕様 9 節は「上限を超えた `state` では、深さ・値の数・文字列の長さのどれもそれより大きくない値で置き換える書き込みだけを通す」
と書いていたが、両実装は前の値そのものが上限を超えていれば比べずに通す（`over_limit_can_grow`）。書く値は上限に収まり、
置き換えた後の値は上限に収まるので次からは比べる（同じ場所で積み上げることはできない）。片付けやすさを取って実装に合わせ、
仕様の文を直した。
