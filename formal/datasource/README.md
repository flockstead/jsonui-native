# データソースの状態の移り変わりの模型（Lean 4）

仕様 11 節（読み込み）・11.2 節（ページ送り）・11.3 節（取得し直す間隔）・11.4 節（足していく値）を、
Lean 4 の 1 つの関数 `step`（状態と出来事から、次の状態と取得の開始・取り消しの指示を返す）として書き直したもの。
Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIDataModel/State.lean` | 模型。状態・出来事・`step`・`published`・`refreshDelay`・`page`・足していく値（11.4 節） |
| `JsonUIDataModel/Proofs.lean` | 証明した性質（下の表） |
| `JsonUIDataModel/Append.lean` | 値を足していく規則（続きのページのつなぎ方・`mode: "append"` の足し方と切り方）の証明 |
| `Main.lean` | 差分テストの表を作る実行ファイル。でたらめな宣言と出来事の列を作り、模型で各段の期待値を決める |
| `difftest/` | `run.sh <件数> <種> <出力> [足し方の表]` で `schema/samples/data/model-random.json` と `schema/samples/stream/append-model-random.json` を作り直す。`table.py`・`append.py` は整形 |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `inv_run` | どんな出来事の列のあとでも不変条件 `Inv` が成り立つ（`inv_init` と `inv_step` から） |
| `Inv` の中身 | 1 ページ目と続きの取得は同時に走らない／`loading` なら取得が走っている／続きの取得は表示中で `success` のときだけ／購読を止めた印は取得が無く `success` のときだけ／取得中は `loading` か `success` |
| `cancel_only_current` | 取り消しを出すのは今走っている取得だけ |
| `fetch_fresh` | 新しい取得の番号は、配ったどの番号より大きく、始めた取得として覚える |
| `inFlight_not_leaked`・`more_not_leaked` | 走っていた取得を黙って手放さない（覚えている・取り消した・その取得が終わった、のどれか） |
| `stale_ignored` | 今の番号でない結果は何も変えずに捨てる |
| `loadMore_once`・`start_twice` | `loadMore` が 2 回来ても 1 回だけ読む／`stop` を挟まない 2 回目の `start` は何も読まない |
| `hasMore_before_first_page`・`refresh_waits_quietly`・`backoff_le`・`lastID_mono` | 1 ページ目の前は続き無し／取得し直す待ちは表示中でほかの取得が無いときだけ／待つ秒数は間隔の 8 倍まで／番号は減らない |

足していく規則（`Append.lean`）：

| 定理 | 意味 |
| --- | --- |
| `cutChars_le`・`trimmed_arr_le` | 切ったあとは `limit` 個（文字列はコードポイント）まで |
| `cutChars_suffix`・`trimmed_arr_suffix` | 捨てるのは古い側だけで、残りは足した値の末尾そのまま |
| `cutChars_head` | 文字列を切ったら、先頭は結合文字（異体字セレクタ・ZWJ・肌の色を含む）にならない |
| `cutChars_keeps` | 切った所の末尾 `limit` 個から、先頭に続く結合文字のほかは何も捨てない |
| `cutChars_short`・`streamAppend_arrays`・`streamAppend_strings` | `limit` に収まるなら、今の値の後ろに届いた値をそのままつなぐ |
| `streamAppend_null`・`streamAppend_mismatch`・`joined_null`・`streamAppend_str_fresh` | `null` が届いたら値を変えない／型が合わなければ今の値を混ぜずに届いた値だけで作り直す（作り直しは必ず足せる） |
| `mergePage_items`・`mergePage_size` | 続きのページは「今の項目 + 新しい項目」（`prepend` は逆）で、項目の数は足し算（捨てない・重ねない） |
| `appendPage_invalid`・`hasMore_cap` | どちらかの項目が配列でなければ値を残して `invalid page`／項目が 10000 個に届いたら続きは読まない |

## 突き合わせ

`schema/samples/data/model-random.json`（300 件・約 5,500 段、種 20261208）は、模型が決めた期待値の表。形は `state.json` と同じで、
Swift・Kotlin のデータソースの表のテストがそのまま読む（`refreshDelay` は毎段、`page` は取得を始めた段に書く）。
出来事の番号は、今の取得・続きの取得・古い番号・まだ無い番号から選び、取り消した古い取得の結果も混ぜる。
ページ送りの半分の件は「表示 → 続きのある 1 ページ目」から始め、続きの取得が走っている間はその結果を多めに出す（続きのページの成功・失敗・`invalid page`・途中の `stop`・`reload` を通すため）。
値には日本語・絵文字・NFD の「か + U+3099」・異体字セレクタ・肌の色の修飾を入れ、足していく値の切り方も確かめる。

- Kotlin は 5000 件（約 9 万段）で模型と一致した。表だけで、Kotlin をわざと壊した 3 通り（止めた購読の印・
  値の無い購読の失敗の数・`stop` で続きを取り消さない）がどれも赤になる。
- 仕様の文のずれ：`received` の行は「次の `start` で購読し直す」と書いていたが、`manual` は購読し直さない
  （`start` の行と既存の表 `watch: a manual source is not subscribed again on start` のとおり。消えている間の `reloadOn` の変化・`refreshInterval` では読み直す）。文を直した。
- `schema/samples/stream/append-model-random.json`（300 件、種 20261208）は、足し方だけの表（形は `append.json` と同じ）。
  文字列には結合文字・異体字セレクタ・ZWJ・肌の色と、それぞれの範囲のすぐ外（U+02FF・U+0370・U+3098・U+309B・U+FE10・U+200C・U+1F400・U+E01F0 など）を多めに混ぜる。
  Kotlin は 5000 件で模型と一致し、ZWJ を結合文字から外した Kotlin は赤になる。
- 模型の外：配列の添字のパス（`items.0`）と小数の `refreshInterval`。表もキーだけのパスと整数の秒で作る。

## 回し方

```sh
cd formal/datasource
lake build                                            # 模型と証明を確かめる
difftest/run.sh 300 20261208 ../../schema/samples/data/model-random.json ../../schema/samples/stream/append-model-random.json
.lake/build/bin/jsonui-data-model scope 150 20261208 | python3 difftest/scope.py > ../../schema/samples/datascope/scope-model-random.json
```

先に Lean 4（`lean-toolchain` の版）を入れておく。

## ノードの data の見える範囲（Scope.lean）

仕様 11.1 節。両方のコアの `JsonUIDataScope` は、2 つの別の道で同じ答えを出す必要がある。名前からデータソースを引く
`target`（`reload`・`async` の `source` が使う）と、式から見える `data` を作る `overlay` である。食い違うと、
`${data.x}` で見える値と `reload` が取り直すデータソースが別のものになる。模型では名前を番号にし、正規等価は
「同じ代表に写す」関数 `nf` で表す（NFC と NFD、KELVIN SIGN と `K`）。

| 定理 | 意味 |
| --- | --- |
| `lookup_applyLayer` | 段を 1 つ重ねた後の引き方：段にあればその値、正規等価な名前があれば無し、どちらでもなければ前のまま |
| `overlay_matches_target` | どの段の重ね方・どの名前でも、`target` が指すもの（画面・ノード・隠された）と式から見える値が合う（各段の名前が互いに正規等価でなければ） |

`jsonui-data-model scope` は、K・KELVIN SIGN・é（NFC・NFD）・が（NFC・NFD）・全角ｋ・k・❤・❤️・cart・Cart から名前を選んで
段を 0〜3 つ重ねた 150 件を作り、`schema/samples/datascope/scope-model-random.json`（`scope.json` と同じ形）に書き出す。
両実装の `DataScopeTests` / `DataScopeTest` が `scope.json` と一緒に読む（12 の名前すべてについて、式の値と持ち主を比べる）。
Kotlin は一致し、正規等価な内側の名前で外側を隠すのをやめた Kotlin が、この表だけで赤になるのを見た。
